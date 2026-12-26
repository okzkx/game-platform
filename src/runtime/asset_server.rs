//! 纯 Rust `game-asset` 安全本地资源路由器（零 `tauri::*` 耦合）：
//! - 提供 `/__shared__/three/three.module.min.js`、`three.core.min.js` 与 `/__shared__/sdk/gp-sdk.js`；
//! - 提供 `/game/<game_id>/<rel_path>`：支持内置游戏双源与本地导入游戏强越界防护读取；
//! - 仅在内存响应流中为 HTML 入口隔离 `__TAURI_INTERNALS__` 并注入 `GP_GAME_SDK v1`，绝不写用户磁盘。

use std::fs;
use std::path::Path;

use crate::model::GameSourceKind;
use crate::runtime::embedded::{
    load_builtin_game_file, load_shared_gp_sdk, load_shared_three_core, load_shared_three_module,
};
use crate::service::GamePlatformService;
use crate::storage::atomic::validate_path_within_dir;

#[derive(Debug, Clone)]
pub struct AssetResponse {
    pub status: u16,
    pub content_type: &'static str,
    pub body: Vec<u8>,
}

impl AssetResponse {
    fn ok(content_type: &'static str, body: Vec<u8>) -> Self {
        Self {
            status: 200,
            content_type,
            body,
        }
    }

    fn text(status: u16, msg: impl Into<String>) -> Self {
        Self {
            status,
            content_type: "text/plain; charset=utf-8",
            body: msg.into().into_bytes(),
        }
    }
}

pub fn resolve_game_asset_request(svc: &GamePlatformService, raw_uri_path: &str) -> AssetResponse {
    let without_query = raw_uri_path.split('?').next().unwrap_or("");
    let decoded = percent_decode(without_query);
    let trimmed = decoded.trim_start_matches('/');

    // 1. 离线共享资源路由（Three.js ES Module + GP_GAME_SDK）
    if let Some(shared_rel) = trimmed.strip_prefix("__shared__/") {
        return match shared_rel {
            "three/three.module.min.js" => {
                let body = load_shared_three_module();
                if body.is_empty() {
                    AssetResponse::text(404, "共享 Three.js 模块未就绪")
                } else {
                    AssetResponse::ok("application/javascript; charset=utf-8", body)
                }
            }
            "three/three.core.min.js" => {
                let body = load_shared_three_core();
                if body.is_empty() {
                    AssetResponse::text(404, "共享 Three.js Core 模块未就绪")
                } else {
                    AssetResponse::ok("application/javascript; charset=utf-8", body)
                }
            }
            "sdk/gp-sdk.js" => {
                let body = load_shared_gp_sdk();
                if body.is_empty() {
                    AssetResponse::text(404, "GP_GAME_SDK 垫片未就绪")
                } else {
                    AssetResponse::ok("application/javascript; charset=utf-8", body)
                }
            }
            _ => AssetResponse::text(404, format!("未知共享资源：{shared_rel}")),
        };
    }

    // 2. 游戏资源路由：/game/<game_id>/<rel_path...>
    let Some(rest) = trimmed.strip_prefix("game/") else {
        return AssetResponse::text(404, format!("无效资源路径：{trimmed}"));
    };
    let mut parts = rest.splitn(2, '/');
    let game_id = parts.next().unwrap_or("").trim();
    let rel_raw = parts.next().unwrap_or("").trim_start_matches('/');
    if game_id.is_empty() {
        return AssetResponse::text(400, "缺少 game_id");
    }

    let Ok(game) = svc.get_game(game_id) else {
        return AssetResponse::text(404, format!("未找到游戏：{game_id}"));
    };

    let rel_path = if rel_raw.is_empty() {
        game.entry_file.as_str()
    } else {
        rel_raw
    };

    // 基础穿越预拦截
    if rel_path.contains("..")
        || rel_path.starts_with('/')
        || rel_path.starts_with('\\')
        || (rel_path.len() >= 2 && rel_path.as_bytes()[1] == b':')
    {
        return AssetResponse::text(403, "安全拦截：禁止越界访问游戏目录以外的文件");
    }

    let raw_bytes = match game.source_kind {
        GameSourceKind::Builtin => match load_builtin_game_file(&game.root_path, rel_path) {
            Some(b) => b,
            None => return AssetResponse::text(404, format!("内置游戏资源不存在：{rel_path}")),
        },
        GameSourceKind::LocalDir | GameSourceKind::LocalHtml => {
            let base = Path::new(&game.root_path);
            let safe = match validate_path_within_dir(base, Path::new(rel_path)) {
                Ok(p) => p,
                Err(_) => return AssetResponse::text(403, "安全拦截：目标路径越出游戏目录边界"),
            };
            if !safe.is_file() {
                return AssetResponse::text(404, format!("本地游戏文件不存在：{rel_path}"));
            }
            match fs::read(&safe) {
                Ok(b) => b,
                Err(e) => return AssetResponse::text(500, format!("读取本地游戏文件失败：{e}")),
            }
        }
        GameSourceKind::WebUrl => {
            return AssetResponse::text(400, "WebUrl 类型游戏应直接加载远端地址");
        }
        GameSourceKind::DesignOnly => {
            return AssetResponse::text(404, "该条目为纯提示词设计构想，尚未关联可运行游戏本体");
        }
    };

    let mime = mime_for_path(Path::new(rel_path));
    if mime.starts_with("text/html") {
        let html = String::from_utf8_lossy(&raw_bytes);
        let prepared = prepare_game_html_memory_stream(&html, &game.id);
        return AssetResponse::ok(mime, prepared.into_bytes());
    }

    AssetResponse::ok(mime, raw_bytes)
}

/// 仅在内存流中处理游戏入口 HTML（零修改磁盘源码）：
/// 1. 隔离外层 WebView2 注入的 `__TAURI_INTERNALS__`，严防游戏接触宿主 IPC；
/// 2. 幂等注入 `window.__GP_GAME_ID__` 与 `/__shared__/sdk/gp-sdk.js` 垫片脚本。
pub fn prepare_game_html_memory_stream(html: &str, game_id: &str) -> String {
    let isolated = html.replace("__TAURI_INTERNALS__", "__GP_ISOLATED_TAURI_INTERNALS__");
    if isolated.contains("data-gp-sdk=\"v1\"") {
        return isolated;
    }

    let safe_id_json = serde_json::to_string(game_id).unwrap_or_else(|_| "\"unknown\"".to_string());
    let snippet = format!(
        "<script data-gp-sdk=\"v1\">window.__GP_GAME_ID__={safe_id_json};</script><script src=\"/__shared__/sdk/gp-sdk.js\"></script>"
    );

    if let Some(pos) = find_ascii_case_insensitive(&isolated, "<head>") {
        let insert_at = pos + "<head>".len();
        let mut out = String::with_capacity(isolated.len() + snippet.len());
        out.push_str(&isolated[..insert_at]);
        out.push_str(&snippet);
        out.push_str(&isolated[insert_at..]);
        return out;
    }

    if let Some(pos) = find_ascii_case_insensitive(&isolated, "</head>") {
        let mut out = String::with_capacity(isolated.len() + snippet.len());
        out.push_str(&isolated[..pos]);
        out.push_str(&snippet);
        out.push_str(&isolated[pos..]);
        return out;
    }

    format!("{snippet}{isolated}")
}

/// 完备 Web + Three.js 3D 资产 MIME 映射表。
pub fn mime_for_path(path: &Path) -> &'static str {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    match ext.as_str() {
        "html" | "htm" => "text/html; charset=utf-8",
        "js" | "mjs" => "application/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" | "map" => "application/json; charset=utf-8",
        "wasm" => "application/wasm",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "ico" => "image/x-icon",
        "glb" => "model/gltf-binary",
        "gltf" => "model/gltf+json",
        "obj" | "mtl" | "glsl" | "vert" | "frag" | "wgsl" | "txt" | "md" => {
            "text/plain; charset=utf-8"
        }
        "mp3" => "audio/mpeg",
        "ogg" => "audio/ogg",
        "wav" => "audio/wav",
        "webm" => "video/webm",
        "mp4" => "video/mp4",
        "woff2" => "font/woff2",
        "woff" => "font/woff",
        "ttf" => "font/ttf",
        _ => "application/octet-stream",
    }
}

fn find_ascii_case_insensitive(haystack: &str, needle: &str) -> Option<usize> {
    haystack
        .to_ascii_lowercase()
        .find(&needle.to_ascii_lowercase())
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%'
            && i + 2 < bytes.len()
            && let (Some(hi), Some(lo)) = (hex(bytes[i + 1]), hex(bytes[i + 2]))
        {
            out.push((hi << 4) | lo);
            i += 3;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8(out).unwrap_or_else(|_| input.to_string())
}

fn hex(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::cli::CliOptions;
    use tempfile::TempDir;

    #[test]
    fn maps_threejs_3d_and_web_mime_types() {
        assert_eq!(mime_for_path(Path::new("game.mjs")), "application/javascript; charset=utf-8");
        assert_eq!(mime_for_path(Path::new("ship.glb")), "model/gltf-binary");
        assert_eq!(mime_for_path(Path::new("scene.gltf")), "model/gltf+json");
        assert_eq!(mime_for_path(Path::new("physics.wasm")), "application/wasm");
        assert_eq!(mime_for_path(Path::new("cover.svg")), "image/svg+xml");
    }

    #[test]
    fn injects_sdk_and_isolates_tauri_internals_idempotently() {
        let html = "<!doctype html><html><head><title>T</title></head><body>window.__TAURI_INTERNALS__</body></html>";
        let once = prepare_game_html_memory_stream(html, "demo-1");
        assert!(!once.contains("__TAURI_INTERNALS__"));
        assert!(once.contains("__GP_ISOLATED_TAURI_INTERNALS__"));
        assert!(once.contains("window.__GP_GAME_ID__=\"demo-1\""));
        assert!(once.contains("/__shared__/sdk/gp-sdk.js"));

        let twice = prepare_game_html_memory_stream(&once, "demo-1");
        assert_eq!(once, twice);
    }

    #[test]
    fn serves_shared_threejs_local_game_and_blocks_traversal() {
        let state_dir = TempDir::new().unwrap();
        let game_root = TempDir::new().unwrap();
        let sample = game_root.path().join("my-3d");
        fs::create_dir_all(&sample).unwrap();
        fs::write(sample.join("index.html"), "<html><head></head><body>OK</body></html>").unwrap();
        fs::write(sample.join("main.js"), "export const ok = true;").unwrap();
        fs::write(game_root.path().join("secret.txt"), "top-secret").unwrap();

        let opts = CliOptions {
            state_dir: Some(state_dir.path().to_path_buf()),
            ..Default::default()
        };
        let svc = GamePlatformService::new(&opts).unwrap();
        let added = svc
            .add_game_from_path(&sample.to_string_lossy(), None, None)
            .unwrap();

        // 共享 Three.js 离线模块可读且非空
        let three_mod = resolve_game_asset_request(&svc, "/__shared__/three/three.module.min.js");
        assert_eq!(three_mod.status, 200);
        assert!(three_mod.body.len() > 100_000);

        let three_core = resolve_game_asset_request(&svc, "/__shared__/three/three.core.min.js");
        assert_eq!(three_core.status, 200);
        assert!(three_core.body.len() > 100_000);

        let sdk = resolve_game_asset_request(&svc, "/__shared__/sdk/gp-sdk.js");
        assert_eq!(sdk.status, 200);
        assert!(String::from_utf8_lossy(&sdk.body).contains("GamePlatform"));

        // 入口 HTML 自动注入 SDK 垫片
        let html_resp = resolve_game_asset_request(&svc, &format!("/game/{}/index.html", added.game.id));
        assert_eq!(html_resp.status, 200);
        let html_body = String::from_utf8_lossy(&html_resp.body);
        assert!(html_body.contains("/__shared__/sdk/gp-sdk.js"));

        // JS 模块正确返回 MIME
        let js_resp = resolve_game_asset_request(&svc, &format!("/game/{}/main.js", added.game.id));
        assert_eq!(js_resp.status, 200);
        assert_eq!(js_resp.content_type, "application/javascript; charset=utf-8");

        // 路径穿越被 403 拦截
        let trav = resolve_game_asset_request(&svc, &format!("/game/{}/../secret.txt", added.game.id));
        assert_eq!(trav.status, 403);
    }
}
