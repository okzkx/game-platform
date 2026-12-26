//! 纯 Rust stdio JSON-RPC 2.0 MCP Server 主循环（严格只写合法 JSON-RPC 到 `stdout`，伴生回环资源服，零 `tauri::*` 耦合）。

use std::io::{self, BufRead, BufReader, Write};

use anyhow::Result;
use serde_json::{Value, json};

use crate::cli::{CliOptions, resolve_data_dir};
use crate::logging::{self, LogLevel};
use crate::mcp::protocol::{
    APP_RESOURCE_MIME, APP_RESOURCE_URI, ERR_INTERNAL, ERR_INVALID_PARAMS, ERR_METHOD_NOT_FOUND,
    ERR_PARSE, JsonRpcRequest, JsonRpcResponse, McpServerConfig, resolve_and_read_app_html,
};
use crate::mcp::tools;
use crate::runtime::LoopbackAssetServer;
use crate::service::GamePlatformService;

/// 以纯 Rust stdio 模式运行 MCP Server，并伴生 `127.0.0.1:0` 回环 Three.js 资源服务器，直到 `stdin` EOF 优雅退出。
pub fn run_stdio_server(opts: &CliOptions) -> Result<()> {
    let data_dir = resolve_data_dir(opts.state_dir.as_deref());
    logging::init_logging(data_dir.as_deref(), LogLevel::Info);
    logging::info("mcp", "game-platform 纯 Rust stdio MCP Server 启动");

    let svc = GamePlatformService::new(opts)?;
    let mut asset_server = LoopbackAssetServer::start(svc.clone())?;
    let asset_base_url = asset_server.base_url();
    let cfg = McpServerConfig::from_cli_options(opts);

    // 运行日志仅写 stderr（app-platform 自动汇入 MCP 日志抽屉），严禁污染 stdout 协议流
    eprintln!(
        "[game-platform-mcp] ready v{} | data={} | games={} | assets={}",
        env!("CARGO_PKG_VERSION"),
        svc.data_dir().display(),
        svc.games_dir()
            .as_ref()
            .map(|p| p.display().to_string())
            .unwrap_or_else(|| "<unresolved>".to_string()),
        asset_base_url
    );

    let stdin = io::stdin();
    let stdout = io::stdout();
    let reader = BufReader::new(stdin.lock());
    let writer = stdout.lock();
    let loop_res = serve_stdio_loop(reader, writer, &svc, Some(&asset_base_url), &cfg);

    asset_server.shutdown();
    logging::info("mcp", "game-platform MCP Server 已收到 EOF，优雅退出");
    loop_res
}

/// 可独立单测的纯内存/管道 JSON-RPC 2.0 消息循环（同时兼容换行分隔 JSON 与 `Content-Length` 帧）。
pub fn serve_stdio_loop<R: BufRead, W: Write>(
    mut reader: R,
    mut writer: W,
    svc: &GamePlatformService,
    asset_base_url: Option<&str>,
    cfg: &McpServerConfig,
) -> Result<()> {
    loop {
        let Some(raw) = read_next_raw_message(&mut reader)? else {
            break;
        };

        let req: JsonRpcRequest = match serde_json::from_str(&raw) {
            Ok(parsed) => parsed,
            Err(err) => {
                let resp = JsonRpcResponse::err(
                    Value::Null,
                    ERR_PARSE,
                    format!("JSON-RPC 解析失败：{err}"),
                );
                write_response(&mut writer, &resp)?;
                continue;
            }
        };

        // JSON-RPC 通知（无 id）按规范不回包
        let Some(id) = req.id.clone() else {
            continue;
        };

        let resp = handle_request(
            id,
            &req.method,
            req.params.as_ref(),
            svc,
            asset_base_url,
            cfg,
        );
        write_response(&mut writer, &resp)?;
    }
    Ok(())
}

fn read_next_raw_message<R: BufRead>(reader: &mut R) -> Result<Option<String>> {
    let mut line = String::new();
    loop {
        line.clear();
        let n = reader.read_line(&mut line)?;
        if n == 0 {
            return Ok(None);
        }
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Some(len_str) = trimmed
            .strip_prefix("Content-Length:")
            .or_else(|| trimmed.strip_prefix("content-length:"))
            && let Ok(content_len) = len_str.trim().parse::<usize>()
        {
            loop {
                line.clear();
                let hn = reader.read_line(&mut line)?;
                if hn == 0 || line.trim().is_empty() {
                    break;
                }
            }
            let mut body = vec![0u8; content_len];
            reader.read_exact(&mut body)?;
            return Ok(Some(String::from_utf8_lossy(&body).into_owned()));
        }
        return Ok(Some(trimmed.to_string()));
    }
}

fn write_response<W: Write>(writer: &mut W, resp: &JsonRpcResponse) -> Result<()> {
    let serialized = serde_json::to_string(resp)?;
    writer.write_all(serialized.as_bytes())?;
    writer.write_all(b"\n")?;
    writer.flush()?;
    Ok(())
}

fn handle_request(
    id: Value,
    method: &str,
    params: Option<&Value>,
    svc: &GamePlatformService,
    asset_base_url: Option<&str>,
    cfg: &McpServerConfig,
) -> JsonRpcResponse {
    match method {
        "initialize" => {
            let proto = params
                .and_then(|p| p.get("protocolVersion"))
                .and_then(Value::as_str)
                .filter(|s| !s.trim().is_empty())
                .unwrap_or("2025-03-26");
            JsonRpcResponse::ok(
                id,
                json!({
                    "protocolVersion": proto,
                    "capabilities": {
                        "tools": { "listChanged": false },
                        "resources": { "subscribe": false, "listChanged": false }
                    },
                    "serverInfo": {
                        "name": "game-platform",
                        "version": env!("CARGO_PKG_VERSION")
                    }
                }),
            )
        }
        "ping" => JsonRpcResponse::ok(id, json!({})),
        "resources/list" => JsonRpcResponse::ok(
            id,
            json!({
                "resources": [{
                    "uri": APP_RESOURCE_URI,
                    "name": "game-platform · 游戏创意中心",
                    "description": "Self-contained interactive Three.js & Pure Web mini-game workbench for app-platform and Antigravity MCP Apps.",
                    "mimeType": APP_RESOURCE_MIME,
                    "_meta": {
                        "ui": { "prefersBorder": false }
                    }
                }]
            }),
        ),
        "resources/read" => {
            let uri = params
                .and_then(|p| p.get("uri"))
                .and_then(Value::as_str)
                .unwrap_or_default();
            if uri != APP_RESOURCE_URI {
                return JsonRpcResponse::err(
                    id,
                    ERR_INVALID_PARAMS,
                    format!("未知的资源 URI：{uri}"),
                );
            }
            match resolve_and_read_app_html(cfg) {
                Ok(html) => JsonRpcResponse::ok(
                    id,
                    json!({
                        "contents": [{
                            "uri": APP_RESOURCE_URI,
                            "mimeType": APP_RESOURCE_MIME,
                            "text": html,
                            "_meta": {
                                "ui": { "prefersBorder": false }
                            }
                        }]
                    }),
                ),
                Err(err) => JsonRpcResponse::err(id, ERR_INTERNAL, err.to_string()),
            }
        }
        "tools/list" => JsonRpcResponse::ok(id, json!({ "tools": tools::list_tools() })),
        "tools/call" => {
            let Some(name) = params
                .and_then(|p| p.get("name"))
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
            else {
                return JsonRpcResponse::err(id, ERR_INVALID_PARAMS, "tools/call 缺少工具名 name");
            };
            let empty_obj = json!({});
            let arguments = params
                .and_then(|p| p.get("arguments"))
                .unwrap_or(&empty_obj);
            match tools::dispatch_tool_call(svc, asset_base_url, name, arguments) {
                Ok(result) => JsonRpcResponse::ok(id, result),
                Err(msg) => JsonRpcResponse::ok(
                    id,
                    json!({
                        "isError": true,
                        "content": [{ "type": "text", "text": msg }],
                        "structuredContent": { "error": msg }
                    }),
                ),
            }
        }
        other => JsonRpcResponse::err(
            id,
            ERR_METHOD_NOT_FOUND,
            format!("不支持的 MCP 方法：{other}"),
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::io::Cursor;
    use tempfile::TempDir;

    #[test]
    fn stdio_loop_handles_handshake_resources_bootstrap_asset_url_and_tools() {
        let tmp = TempDir::new().unwrap();
        let html_file = tmp.path().join("index.html");
        fs::write(&html_file, "<!doctype html><html><body>GP_SINGLEFILE_OK</body></html>").unwrap();

        let opts = CliOptions {
            state_dir: Some(tmp.path().join("state")),
            ..Default::default()
        };
        let svc = GamePlatformService::new(&opts).unwrap();
        let cfg = McpServerConfig {
            plugin_root: None,
            app_html_override: Some(html_file),
        };

        let first_game_id = svc.list_registry().unwrap().games[0].id.clone();

        let input = [
            r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26"}}"#,
            r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#,
            "",
            r#"{"jsonrpc":"2.0","id":2,"method":"ping"}"#,
            r#"{"jsonrpc":"2.0","id":3,"method":"resources/list"}"#,
            r#"{"jsonrpc":"2.0","id":4,"method":"resources/read","params":{"uri":"ui://game-platform/app.html"}}"#,
            r#"{"jsonrpc":"2.0","id":5,"method":"tools/list"}"#,
            r#"{"jsonrpc":"2.0","id":6,"method":"tools/call","params":{"name":"game_bootstrap","arguments":{}}}"#,
            &format!(
                r#"{{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{{"name":"game_submit_score","arguments":{{"gameId":"{first_game_id}","score":9527,"label":"MCP测试"}}}}}}"#
            ),
            r#"{"jsonrpc":"2.0","id":8,"method":"tools/call","params":{"name":"open_game_platform","arguments":{"initialView":"hall"}}}"#,
            r#"{"jsonrpc":"2.0","id":9,"method":"tools/call","params":{"name":"nonexistent_tool","arguments":{}}}"#,
            r#"{"jsonrpc":"2.0","id":10,"method":"resources/read","params":{"uri":"ui://invalid"}}"#,
            &format!(
                r#"{{"jsonrpc":"2.0","id":11,"method":"tools/call","params":{{"name":"game_get_design","arguments":{{"gameId":"{first_game_id}"}}}}}}"#
            ),
            r#"{"jsonrpc":"2.0","id":12,"method":"tools/call","params":{"name":"game_create_design_idea","arguments":{"name":"MCP灵感测试","ideaBrief":"MCP创意先行","gameplayPrompt":"MCP玩法","artAssetPrompt":"MCP美术","uiHudPrompt":"MCP界面","audioSoundscapePrompt":"MCP声景","techPlatformPrompt":"MCP工程"}}}"#,
            &format!(
                r#"{{"jsonrpc":"2.0","id":13,"method":"tools/call","params":{{"name":"game_save_design","arguments":{{"gameId":"{first_game_id}","ideaBrief":"P0创意","promptTechniqueNotes":"P0技巧","gameplayPrompt":"P1","artAssetPrompt":"P2","uiHudPrompt":"P3","audioSoundscapePrompt":"P4","techPlatformPrompt":"P5"}}}}}}"#
            ),
            &format!(
                r#"{{"jsonrpc":"2.0","id":14,"method":"tools/call","params":{{"name":"game_list_files","arguments":{{"gameId":"{first_game_id}"}}}}}}"#
            ),
        ]
        .join("\n")
            + "\n";

        let mut output = Vec::new();
        serve_stdio_loop(
            Cursor::new(input.as_bytes()),
            &mut output,
            &svc,
            Some("http://127.0.0.1:45678"),
            &cfg,
        )
        .unwrap();

        let out_str = String::from_utf8(output).unwrap();
        let lines: Vec<Value> = out_str
            .lines()
            .map(|l| serde_json::from_str(l).unwrap())
            .collect();

        // 通知与空行不回包，共 14 条精准 JSON-RPC 响应
        assert_eq!(lines.len(), 14);
        assert_eq!(lines[0]["result"]["serverInfo"]["name"], "game-platform");
        assert_eq!(lines[1]["id"], 2);
        assert_eq!(lines[2]["result"]["resources"][0]["uri"], APP_RESOURCE_URI);
        assert_eq!(
            lines[2]["result"]["resources"][0]["mimeType"],
            APP_RESOURCE_MIME
        );
        assert!(
            lines[3]["result"]["contents"][0]["text"]
                .as_str()
                .unwrap()
                .contains("GP_SINGLEFILE_OK")
        );
        assert!(lines[4]["result"]["tools"].as_array().unwrap().len() >= 30);
        assert_eq!(
            lines[5]["result"]["structuredContent"]["data"]["assetBaseUrl"],
            "http://127.0.0.1:45678"
        );
        assert!(
            lines[5]["result"]["structuredContent"]["data"]["registry"]["games"]
                .as_array()
                .unwrap()
                .len()
                >= 4
        );
        assert_eq!(
            lines[6]["result"]["structuredContent"]["data"]["highScores"][0]["score"],
            9527
        );
        assert_eq!(lines[7]["result"]["structuredContent"]["initialView"], "hall");
        assert_eq!(lines[8]["result"]["isError"], true);
        assert_eq!(lines[9]["error"]["code"], ERR_INVALID_PARAMS);
        assert_eq!(
            lines[10]["result"]["structuredContent"]["data"]["source"],
            "builtin_seed"
        );
        assert_eq!(
            lines[11]["result"]["structuredContent"]["data"]["game"]["sourceKind"],
            "design_only"
        );
        assert_eq!(
            lines[12]["result"]["structuredContent"]["data"]["ideaBrief"],
            "P0创意"
        );
        assert_eq!(
            lines[12]["result"]["structuredContent"]["data"]["promptTechniqueNotes"],
            "P0技巧"
        );
        assert_eq!(
            lines[12]["result"]["structuredContent"]["data"]["uiHudPrompt"],
            "P3"
        );
        assert_eq!(
            lines[12]["result"]["structuredContent"]["data"]["audioSoundscapePrompt"],
            "P4"
        );
        assert_eq!(
            lines[12]["result"]["structuredContent"]["data"]["techPlatformPrompt"],
            "P5"
        );
        assert_eq!(
            lines[13]["result"]["structuredContent"]["data"]["readable"],
            true
        );
        assert!(
            lines[13]["result"]["structuredContent"]["data"]["totalFiles"]
                .as_u64()
                .unwrap_or(0)
                >= 3
        );

        // 通过 MCP 验证 game_merge_design_idea 无损合体往返
        let created_idea_id = lines[11]["result"]["structuredContent"]["data"]["game"]["id"]
            .as_str()
            .unwrap()
            .to_string();
        let merge_input = format!(
            "{{\"jsonrpc\":\"2.0\",\"id\":15,\"method\":\"tools/call\",\"params\":{{\"name\":\"game_merge_design_idea\",\"arguments\":{{\"ideaGameId\":\"{created_idea_id}\",\"targetGameId\":\"{first_game_id}\"}}}}}}\n"
        );
        let mut merge_out = Vec::new();
        serve_stdio_loop(
            Cursor::new(merge_input.as_bytes()),
            &mut merge_out,
            &svc,
            Some("http://127.0.0.1:45678"),
            &cfg,
        )
        .unwrap();
        let merge_resp: Value =
            serde_json::from_str(String::from_utf8(merge_out).unwrap().trim()).unwrap();
        assert_eq!(
            merge_resp["result"]["structuredContent"]["data"]["game"]["id"],
            first_game_id
        );
        assert_eq!(
            merge_resp["result"]["structuredContent"]["data"]["deduplicated"],
            true
        );

        // 通过 MCP 验证 open_game_platform(initialView=prompt_guide) -> game_bootstrap 直达、
        // snake_case 别名新增、Markdown 导出与删除完整闭环
        let guide_input = [
            r#"{"jsonrpc":"2.0","id":16,"method":"tools/call","params":{"name":"open_game_platform","arguments":{"initialView":"prompt_guide"}}}"#,
            r#"{"jsonrpc":"2.0","id":17,"method":"tools/call","params":{"name":"game_bootstrap","arguments":{}}}"#,
            r#"{"jsonrpc":"2.0","id":18,"method":"tools/call","params":{"name":"game_get_prompt_guide","arguments":{}}}"#,
            r#"{"jsonrpc":"2.0","id":19,"method":"tools/call","params":{"name":"game_upsert_prompt_rule","arguments":{"rule":{"chapter_id":"ch4-color-light","title":"暗黑单火把场景须保留微弱生态定位光","priority":"quality","target_section":"art","summary":"虚空黑场景中给敌眼/机关/宝箱保留低饱和微光避免纯黑迷路。","bad_prompt":"除火把外全部设为纯黑","good_prompt":"敌眼/机关保留 15% 低饱和微光便于暗处辨位"}}}}"#,
            r#"{"jsonrpc":"2.0","id":20,"method":"tools/call","params":{"name":"game_export_prompt_guide_markdown","arguments":{}}}"#,
        ]
        .join("\n")
            + "\n";
        let mut guide_out = Vec::new();
        serve_stdio_loop(
            Cursor::new(guide_input.as_bytes()),
            &mut guide_out,
            &svc,
            Some("http://127.0.0.1:45678"),
            &cfg,
        )
        .unwrap();
        let guide_lines: Vec<Value> = String::from_utf8(guide_out)
            .unwrap()
            .lines()
            .map(|l| serde_json::from_str(l).unwrap())
            .collect();
        assert_eq!(guide_lines.len(), 5);
        assert_eq!(
            guide_lines[0]["result"]["structuredContent"]["initialView"],
            "prompt_guide"
        );
        assert_eq!(
            guide_lines[1]["result"]["structuredContent"]["data"]["initialView"],
            "prompt_guide"
        );
        assert_eq!(
            guide_lines[2]["result"]["structuredContent"]["data"]["builtinRules"]
                .as_array()
                .unwrap()
                .len(),
            32
        );
        let created_rule = &guide_lines[3]["result"]["structuredContent"]["data"]["customRules"][0];
        assert_eq!(created_rule["chapterId"], "ch4-color-light");
        assert_eq!(created_rule["targetSection"], "art");
        assert_eq!(created_rule["badPrompt"], "除火把外全部设为纯黑");
        let created_rule_id = created_rule["id"].as_str().unwrap().to_string();
        assert!(
            guide_lines[4]["result"]["structuredContent"]["data"]
                .as_str()
                .unwrap()
                .contains("暗黑单火把场景须保留微弱生态定位光")
        );

        let del_input = format!(
            "{{\"jsonrpc\":\"2.0\",\"id\":21,\"method\":\"tools/call\",\"params\":{{\"name\":\"game_delete_prompt_rule\",\"arguments\":{{\"ruleId\":\"{created_rule_id}\"}}}}}}\n"
        );
        let mut del_out = Vec::new();
        serve_stdio_loop(
            Cursor::new(del_input.as_bytes()),
            &mut del_out,
            &svc,
            Some("http://127.0.0.1:45678"),
            &cfg,
        )
        .unwrap();
        let del_resp: Value =
            serde_json::from_str(String::from_utf8(del_out).unwrap().trim()).unwrap();
        assert!(
            del_resp["result"]["structuredContent"]["data"]["customRules"]
                .as_array()
                .unwrap()
                .is_empty()
        );
    }
}
