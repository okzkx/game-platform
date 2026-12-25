//! 纯 Rust 本机回环 HTTP 游戏资源服务器（零外部网络 crate、零 `tauri::*` 耦合）：
//! - 严格仅绑定 `127.0.0.1:0`（系统分配随机空闲端口），仅供本机内嵌 MCP 前端 iframe 加载游戏与共享 Three.js 模块；
//! - 直接复用 `resolve_game_asset_request`，完整保留 `canonicalize` 路径穿越 403 防护、离线 Three.js r175
//!   （`/__shared__/three/*`）与纯内存流 `GP_GAME_SDK v1` 注入；
//! - 支持并发 GET / HEAD / OPTIONS 请求与优雅零延迟关闭。

use std::io::{BufRead, BufReader, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread::{self, JoinHandle};
use std::time::Duration;

use anyhow::{Context, Result};

use crate::logging;
use crate::runtime::asset_server::resolve_game_asset_request;
use crate::service::GamePlatformService;

const MAX_HEADER_BYTES: usize = 64 * 1024;
const SOCKET_IO_TIMEOUT: Duration = Duration::from_secs(5);

/// 伴随 MCP 服务端运行的本机回环 HTTP 游戏资源服务器。
pub struct LoopbackAssetServer {
    addr: SocketAddr,
    shutdown: Arc<AtomicBool>,
    join_handle: Option<JoinHandle<()>>,
}

impl LoopbackAssetServer {
    /// 启动仅绑定 `127.0.0.1:0` 的回环资源服务器，立即可用。
    pub fn start(service: GamePlatformService) -> Result<Self> {
        let listener =
            TcpListener::bind("127.0.0.1:0").context("绑定本机回环 127.0.0.1:0 失败")?;
        let addr = listener
            .local_addr()
            .context("读取回环资源服务器监听端口失败")?;
        let shutdown = Arc::new(AtomicBool::new(false));
        let shutdown_bg = Arc::clone(&shutdown);

        let join_handle = thread::Builder::new()
            .name("gp-loopback-assets".to_string())
            .spawn(move || {
                accept_loop(listener, service, shutdown_bg);
            })
            .context("创建回环资源服务器监听线程失败")?;

        logging::info(
            "loopback",
            format!("纯 Rust 回环资源服已启动：http://{addr}"),
        );

        Ok(Self {
            addr,
            shutdown,
            join_handle: Some(join_handle),
        })
    }

    pub fn addr(&self) -> SocketAddr {
        self.addr
    }

    pub fn port(&self) -> u16 {
        self.addr.port()
    }

    pub fn base_url(&self) -> String {
        format!("http://127.0.0.1:{}", self.addr.port())
    }

    /// 立即通知监听线程退出并唤醒阻塞中的 `accept()`。
    pub fn shutdown(&mut self) {
        if self.shutdown.swap(true, Ordering::SeqCst) {
            return;
        }
        // 主动向本机监听口发一次空连接以立即唤醒阻塞中的 accept()
        let _ = TcpStream::connect_timeout(&self.addr, Duration::from_millis(200));
        if let Some(handle) = self.join_handle.take() {
            let _ = handle.join();
        }
    }
}

impl Drop for LoopbackAssetServer {
    fn drop(&mut self) {
        self.shutdown();
    }
}

fn accept_loop(listener: TcpListener, service: GamePlatformService, shutdown: Arc<AtomicBool>) {
    for incoming in listener.incoming() {
        if shutdown.load(Ordering::SeqCst) {
            break;
        }
        let Ok(stream) = incoming else {
            if shutdown.load(Ordering::SeqCst) {
                break;
            }
            continue;
        };
        let svc = service.clone();
        let _ = thread::spawn(move || {
            handle_client_connection(stream, &svc);
        });
    }
}

fn handle_client_connection(mut stream: TcpStream, svc: &GamePlatformService) {
    let _ = stream.set_read_timeout(Some(SOCKET_IO_TIMEOUT));
    let _ = stream.set_write_timeout(Some(SOCKET_IO_TIMEOUT));

    let Ok(cloned) = stream.try_clone() else {
        return;
    };
    let mut reader = BufReader::new(cloned);

    let mut request_line = String::new();
    match reader.read_line(&mut request_line) {
        Ok(0) | Err(_) => return,
        Ok(_) => {}
    }

    // 消耗剩余 HTTP 请求头直到空行，并限制总头大小防止内存滥用
    let mut header_bytes = request_line.len();
    let mut line = String::new();
    loop {
        line.clear();
        match reader.read_line(&mut line) {
            Ok(0) | Err(_) => break,
            Ok(n) => {
                header_bytes += n;
                if header_bytes > MAX_HEADER_BYTES {
                    let _ = write_http_response(
                        &mut stream,
                        431,
                        "text/plain; charset=utf-8",
                        b"Request Header Fields Too Large",
                        false,
                    );
                    return;
                }
                if line == "\r\n" || line == "\n" {
                    break;
                }
            }
        }
    }

    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let raw_target = parts.next().unwrap_or("/");

    if method.eq_ignore_ascii_case("OPTIONS") {
        let _ = write_http_response(&mut stream, 204, "text/plain; charset=utf-8", &[], false);
        return;
    }

    let is_head = method.eq_ignore_ascii_case("HEAD");
    if !method.eq_ignore_ascii_case("GET") && !is_head {
        let _ = write_http_response(
            &mut stream,
            405,
            "text/plain; charset=utf-8",
            b"Method Not Allowed",
            is_head,
        );
        return;
    }

    let path = normalize_request_target(raw_target);
    if path == "/__health" {
        let _ = write_http_response(
            &mut stream,
            200,
            "text/plain; charset=utf-8",
            b"game-platform-asset-server ok",
            is_head,
        );
        return;
    }

    let resp = resolve_game_asset_request(svc, path);
    let _ = write_http_response(&mut stream, resp.status, resp.content_type, &resp.body, is_head);
}

fn normalize_request_target(raw: &str) -> &str {
    // 兼容极少数代理/客户端发出的绝对 URI 形式（http://127.0.0.1:xxxx/path）
    if let Some(after_scheme) = raw.strip_prefix("http://").or_else(|| raw.strip_prefix("https://")) {
        if let Some(slash) = after_scheme.find('/') {
            return &after_scheme[slash..];
        }
        return "/";
    }
    if raw.is_empty() { "/" } else { raw }
}

fn status_reason(status: u16) -> &'static str {
    match status {
        200 => "OK",
        204 => "No Content",
        400 => "Bad Request",
        403 => "Forbidden",
        404 => "Not Found",
        405 => "Method Not Allowed",
        431 => "Request Header Fields Too Large",
        500 => "Internal Server Error",
        _ => "OK",
    }
}

fn write_http_response(
    stream: &mut TcpStream,
    status: u16,
    content_type: &str,
    body: &[u8],
    head_only: bool,
) -> std::io::Result<()> {
    let reason = status_reason(status);
    let header = format!(
        "HTTP/1.1 {status} {reason}\r\n\
         Content-Type: {content_type}\r\n\
         Content-Length: {}\r\n\
         Cache-Control: no-store\r\n\
         Access-Control-Allow-Origin: *\r\n\
         Access-Control-Allow-Methods: GET, HEAD, OPTIONS\r\n\
         Access-Control-Allow-Headers: *\r\n\
         X-Content-Type-Options: nosniff\r\n\
         Connection: close\r\n\
         \r\n",
        body.len()
    );
    stream.write_all(header.as_bytes())?;
    if !head_only && !body.is_empty() {
        stream.write_all(body)?;
    }
    stream.flush()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;
    use tempfile::TempDir;

    use crate::cli::CliOptions;

    fn send_raw_http(addr: SocketAddr, req: &str) -> (u16, String, Vec<u8>) {
        let mut s = TcpStream::connect(addr).unwrap();
        s.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
        s.write_all(req.as_bytes()).unwrap();
        s.flush().unwrap();

        let mut buf = Vec::new();
        s.read_to_end(&mut buf).unwrap();
        let split_pos = buf
            .windows(4)
            .position(|w| w == b"\r\n\r\n")
            .expect("缺少 HTTP 头分隔符");
        let head = String::from_utf8_lossy(&buf[..split_pos]).to_string();
        let body = buf[split_pos + 4..].to_vec();
        let status = head
            .lines()
            .next()
            .and_then(|l| l.split_whitespace().nth(1))
            .and_then(|c| c.parse::<u16>().ok())
            .unwrap_or(0);
        (status, head, body)
    }

    #[test]
    fn serves_shared_threejs_builtin_game_cors_and_blocks_traversal_over_tcp() {
        let state_tmp = TempDir::new().unwrap();
        let opts = CliOptions {
            state_dir: Some(state_tmp.path().to_path_buf()),
            ..Default::default()
        };
        let svc = GamePlatformService::new(&opts).unwrap();
        let reg = svc.list_registry().unwrap();
        assert!(reg.games.len() >= 2);
        let first_id = reg.games[0].id.clone();
        let second_id = reg.games[1].id.clone();
        let mut server = LoopbackAssetServer::start(svc).unwrap();
        let addr = server.addr();
        assert_eq!(addr.ip().to_string(), "127.0.0.1");
        assert!(server.port() > 0);

        // 1. 健康检查
        let (st, head, body) =
            send_raw_http(addr, "GET /__health HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n");
        assert_eq!(st, 200);
        assert!(head.contains("Access-Control-Allow-Origin: *"));
        assert_eq!(String::from_utf8_lossy(&body), "game-platform-asset-server ok");

        // 2. 离线共享 Three.js r175 主模块 + Core 模块
        let (st_mod, head_mod, body_mod) = send_raw_http(
            addr,
            "GET /__shared__/three/three.module.min.js HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n",
        );
        assert_eq!(st_mod, 200);
        assert!(head_mod.contains("application/javascript"));
        assert!(body_mod.len() > 100_000);

        let (st_core, _, body_core) = send_raw_http(
            addr,
            "GET /__shared__/three/three.core.min.js HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n",
        );
        assert_eq!(st_core, 200);
        assert!(body_core.len() > 100_000);

        // 3. 内置 Three.js 3D 游戏 HTML 入口（带 query 与内存流 SDK 注入）
        let (st_html, head_html, body_html) = send_raw_http(
            addr,
            &format!("GET /game/{first_id}/index.html?v=7 HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n"),
        );
        assert_eq!(st_html, 200);
        assert!(head_html.contains("text/html"));
        let html_str = String::from_utf8_lossy(&body_html);
        assert!(html_str.contains("/__shared__/sdk/gp-sdk.js"));
        assert!(html_str.contains(&first_id));

        // 4. HEAD 与 OPTIONS 预检
        let (st_head, _, body_head) = send_raw_http(
            addr,
            "HEAD /__shared__/sdk/gp-sdk.js HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n",
        );
        assert_eq!(st_head, 200);
        assert!(body_head.is_empty());

        let (st_opt, head_opt, _) = send_raw_http(
            addr,
            &format!("OPTIONS /game/{first_id}/index.html HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n"),
        );
        assert_eq!(st_opt, 204);
        assert!(head_opt.contains("Access-Control-Allow-Methods"));

        // 5. 路径穿越越界拦截 403
        let (st_403, _, _) = send_raw_http(
            addr,
            &format!("GET /game/{first_id}/../../Cargo.toml HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n"),
        );
        assert_eq!(st_403, 403);

        // 6. 多并发请求（模拟 WebView2 同时拉取 Three.js ES 模块与游戏资产）
        let handles: Vec<_> = (0..8)
            .map(|i| {
                let target_game = second_id.clone();
                thread::spawn(move || {
                    let path = if i % 2 == 0 {
                        "/__shared__/sdk/gp-sdk.js".to_string()
                    } else {
                        format!("/game/{target_game}/game.js")
                    };
                    let req = format!("GET {path} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n");
                    let (st, _, body) = send_raw_http(addr, &req);
                    (st, body.len())
                })
            })
            .collect();
        for h in handles {
            let (st, len) = h.join().unwrap();
            assert_eq!(st, 200);
            assert!(len > 100);
        }

        server.shutdown();
    }
}
