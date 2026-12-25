---
schema: agy-steps/v1
kind: segment
id: "5.1"
step: 5
title: 纯Rust-MCP服务端与回环资源引擎
status: completed
status_label: 收官
summary: 落地仅监听 127.0.0.1:0 的纯 Rust 回环 Three.js 资源服务器、完整 SEP-1865 stdio MCP 服务端二进制 game-platform-mcp.exe 及 mcp_config.json，为 5.2 前端双宿桥接与 app-platform 内嵌铺平后端通路；本段不改前端 UI 与增量打包脚本
---

# 5.1 纯 Rust MCP 服务端与回环资源引擎

> 状态：**✅ 收官**（2026-12-25）｜ 上级：[步骤 5：Tauri 与 MCP 双宿内嵌支持与 app-platform 直显闭环](../README.md)

## 计划

在纯 Rust 业务核心层落地本机 `127.0.0.1:0` 回环 HTTP 资源服务与标准 SEP-1865 stdio MCP 服务端 `game-platform-mcp.exe`，并配齐根目录 `mcp_config.json` 与 `plugin.json`，让 `app-platform` 能自动识别为「Tauri / MCP 右侧直显」并完成握手与资源拉取；本段聚焦纯 Rust 后端与协议闭环，不修改前端组件与增量构建脚本（归 `5.2`）。

### 打算怎么做

1. **回环 HTTP 资源引擎（`5.1.1`）**：新增 `src/runtime/loopback_server.rs`，基于标准库 `TcpListener` 绑定 `127.0.0.1:0`，将每个 HTTP GET/HEAD/OPTIONS 请求直接转交现有 `resolve_game_asset_request`，保留离线 Three.js r175、内存 `gp-sdk.js` 注入与 403 路径穿越防护，补齐真 TCP 并发请求与安全拦截单测。
2. **SEP-1865 MCP 服务端与配置（`5.1.2`）**：新增 `src/mcp/` 与 `src/bin/game-platform-mcp.rs`，实现完整 stdio JSON-RPC 2.0 协议（`initialize` / `ping` / `resources/list` / `resources/read` / `tools/list` / `tools/call`）覆盖全部 28 个业务工具，并在 `game_bootstrap` 中携带 `assetBaseUrl`；在 `build.rs` 中增加 `dist-mcp/index.html` 可选编译期内嵌；根目录放置 `mcp_config.json`（默认与独立版共享 `%LOCALAPPDATA%\game-platform\`）与 `plugin.json`。

### 明确不碰什么

- 不引入任何 `tauri::*` 依赖到根 crate `src/`；不引入重型异步 HTTP 运行时依赖（如 `tokio`/`axum`），保持纯标准库轻量快速编译。
- 不改动 `ui/src/**` 前端逻辑与 `scripts/build-release.ps1`（留到 `5.2`）。

## 结果

分段 `5.1` 已于 2026-12-25 验收通过并收官：
- 新增纯 Rust 零外部网络依赖的本机回环 HTTP 资源服务器（`src/runtime/loopback_server.rs`），严格绑定 `127.0.0.1:0`，直接复用 `resolve_game_asset_request` 全部路由、离线 Three.js r175、内存流 `GP_GAME_SDK v1` 注入与 403 越界防护。
- 新增纯 Rust SEP-1865 stdio MCP 服务端（`src/mcp/` + `src/bin/game-platform-mcp.rs`），暴露 31 项 MCP 工具（28 项完整业务能力 + `open_game_platform` 入口）与 `ui://game-platform/app.html` 资源；启动自动伴生回环资源服并通过 `game_bootstrap.assetBaseUrl` 下发；根目录放置 `mcp_config.json` 与 `plugin.json`（默认与独立版互通 `%LOCALAPPDATA%\game-platform\`）。
- 验收实测：`npm run check:arch` 通过、`cargo clippy --workspace --all-targets -- -D warnings` 零警告、`cargo test --workspace` 21/21 全绿；实跑 `target/debug/game-platform-mcp.exe` 真实 stdio 管道完成握手、`resources/read`、`game_bootstrap`、真实 TCP 拉取 336085 字节 Three.js 主模块及 EOF `ExitCode=0` 优雅退出。

## 任务与记录

| 编号 | 打算做什么 | 结果 |
|---|---|---|
| 5.1.1 | 实现纯 Rust `127.0.0.1:0` 回环 Three.js 资源服务器并复用 `resolve_game_asset_request`（含真实 TCP 并发、MIME、SDK 注入与 403 越界拦截单测） | ✅ 已验收（`efbd651`）：纯标准库 `TcpListener` 回环服务上线，支持并发 GET/HEAD/OPTIONS、CORS 与 403 防护，19/19 Rust 单测全绿 |
| 5.1.2 | 实现纯 Rust SEP-1865 stdio MCP 服务端（`src/mcp/` + `game-platform-mcp.exe`）、`BootstrapPayload.asset_base_url`、`build.rs` 单文件内嵌与 `mcp_config.json` / `plugin.json` | ✅ 已验收（`1b07616`）：31 项工具与 stdio 主循环全通，21/21 Rust 单测与真实 `.exe` stdio+HTTP 冒烟均通过且 EOF 退出码 0 |

## 详细材料

- [施工计划：Tauri与MCP双宿内嵌支持与app-platform直显闭环](../施工计划：Tauri与MCP双宿内嵌支持与app-platform直显闭环.md)
- [步骤 5 总览](../README.md)
