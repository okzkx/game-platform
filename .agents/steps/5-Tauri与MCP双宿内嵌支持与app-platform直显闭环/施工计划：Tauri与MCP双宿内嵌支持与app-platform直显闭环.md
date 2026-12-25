# 施工计划：Tauri 与 MCP 双宿内嵌支持与 app-platform 直显闭环

为 `game-platform · 游戏创意中心` 补齐 SEP-1865 MCP App 服务端、本机回环 Three.js 资源服、前端双宿桥接与单文件打包，使其可直接内嵌在 `app-platform` 右侧原生直显并畅玩全部 Three.js 3D 小游戏；本计划严格限定在 `game-platform` 仓内落地，不改动 `app-platform` 源码，不破坏纯 Rust 零 `tauri::*` 边界。

> 状态：**⬜ 待开工** ｜ 归属：步骤 5（`M5`） ｜ 编号：新大步骤 `5`（分段 `5.1`、`5.2`） ｜ 日期：`2026-12-25`

## 一、当前现状核实

1. **纯 Rust 业务层与安全资源路由器已完全解耦**：
   - `GamePlatformService`（`src/service/mod.rs`）与 `resolve_game_asset_request`（`src/runtime/asset_server.rs`）全部位于根 crate，零 `tauri::*` 依赖，属实（出处：`scripts/check-arch.mjs`、`Cargo.toml`）。
   - 编译期构建脚本 `build.rs` 已将离线共享 Three.js r175（`three.module.min.js` + `three.core.min.js`）、`shared/gp-sdk.js` 与 `games/**` 全部 4 款内置 3D 游戏打包进根 crate，属实（出处：`build.rs`）。
2. **前端跨端通信与主题体系已高度对齐 `app-platform`**：
   - 前端所有后端调用已收口于 `GamePlatformTransport` 接口（`ui/src/transport.ts`），窗口与对话框已收口于 `HostBridge` 接口（`ui/src/host/types.ts`、`ui/src/host/tauriHostBridge.ts`），组件层零直接 `@tauri-apps/*` 导入，属实（出处：`scripts/check-arch.mjs`）。
   - `ui/src/styles/theme.css` 已使用 `--color-background-primary/secondary/tertiary`、`--color-text-*`、`--bg-rail`、`--bg-topbar` 与暖纸色板，天然命中 `app-platform` 的多表面主题识别规则 `hasNativeWarmPaperMultiSurface`，属实（出处：`ui/src/styles/theme.css`、`F:\okzkx\app-platform\ui\src\mcp\hostContext.ts`）。
3. **当前缺失项（内嵌进 `app-platform` 的卡点）**：
   - 根目录缺少 `mcp_config.json`，`app-platform` 当前只能将 `game-platform` 识别为未接入 MCP 的 `TauriSource`（仅支持独立窗口拉起），无法右侧直显，属实（出处：`F:\okzkx\app-platform\src\detector\tauri_detect.rs`）。
   - 独立版通过 Tauri 自定义协议 `http://game-asset.localhost/...` 加载游戏，而 `app-platform` 宿主 `mcp-embed` 仅提供单文件 HTML 载体，没有 `game-asset://` 协议；需要在 MCP 服务端伴生 `127.0.0.1:0` 回环 HTTP 资源服并把基址返回给内嵌前端。
   - 前端缺少 `McpGameTransport`、`McpHostBridge` 与 `vite-plugin-singlefile` 单文件打包配置；增量构建脚本 `scripts/build-release.ps1` 尚未联动构建 `dist-mcp/index.html` 与 `game-platform-mcp.exe`。

## 二、分段拆解与验收标准

### 分段 5.1：纯 Rust MCP 服务端与回环资源引擎

- **一句话目标**：在纯 Rust 核心库内打通 `127.0.0.1:0` 回环 Three.js 资源服、完整 SEP-1865 stdio JSON-RPC 2.0 MCP 服务和 `game-platform-mcp.exe`，并备妥 `mcp_config.json` 与 `plugin.json`，让 `app-platform` 能直接拉起握手并获取资源。
- **交付内容**：
  - `5.1.1` 纯 Rust 回环 HTTP 资源服（`src/runtime/loopback_server.rs`）：使用标准库 `TcpListener` 绑定 `127.0.0.1:0`（随机空闲端口，零外部网络 crate 依赖），并发处理 GET/HEAD/OPTIONS 请求并直接路由到现有 `resolve_game_asset_request`，输出规范 `Content-Type`、`Content-Length`、`Cache-Control: no-store` 与 CORS 头，提供优雅退出句柄与完整 HTTP 单元测试（共享 Three.js、HTML SDK 注入、403 越界拦截）。
  - `5.1.2` 纯 Rust SEP-1865 MCP 服务端与双宿配置（`src/mcp/mod.rs`、`src/mcp/protocol.rs`、`src/mcp/tools.rs`、`src/mcp/server.rs`、`src/bin/game-platform-mcp.rs`、`mcp_config.json`、`plugin.json`、`build.rs` 同步可选内嵌 `dist-mcp/index.html`）：
    - 实现 `initialize`、`notifications/initialized`、`ping`、`resources/list`（`ui://game-platform/app.html`，`text/html;profile=mcp-app`）、`resources/read`、`tools/list`、`tools/call`（完整覆盖 28 个业务方法，外加面向 AI 宿主的入口工具 `open_game_platform`）。
    - `BootstrapPayload` 增加可选字段 `asset_base_url`（Tauri 桌面版为 `None`，MCP 服务版填入 `http://127.0.0.1:<port>`）；`mcp_config.json` 默认让 `game-platform-mcp.exe` 读写与独立版一致的 `%LOCALAPPDATA%\game-platform\` 数据，确保清册、存档、高分榜与截图互通，同时支持 `--state-dir` 与 `--app-html` 显式覆盖。
    - 严禁向 `stdout` 打印任何非 JSON-RPC 日志，所有启动与运行日志走 `stderr`（便于 `app-platform` 汇入 MCP 日志抽屉）。
- **过关判定线草案**：
  - `npm run check:arch` 通过（确认 `src/` 仍零 `tauri::*`）。
  - `cargo clippy --workspace --all-targets -- -D warnings` 零警告。
  - `cargo test --workspace` 全绿，包含回环 HTTP 服务器真实 TCP 请求测试与 MCP stdio 循环端到端握手/资源/工具/错误隔离测试。
- **明确不碰什么**：本段暂不改前端组件交互与增量构建打包（归 `5.2`）。

### 分段 5.2：前端 MCP 双宿桥接、单文件构建与 app-platform 实机内嵌验收

- **一句话目标**：打通前端 SEP-1865 双宿传输、宿主三主题实时同步与单文件打包，升级增量构建脚本同时产出双宿二进制，并用真实 `app-platform.exe` 实机内嵌跑通暖纸/深色切换与 Three.js 3D 小游戏动态渲染终验。
- **交付内容**：
  - `5.2.1` 前端 SEP-1865 双宿桥接与单文件打包：
    - 新增 `ui/src/mcp/sep1865Client.ts`（轻量零依赖 JSON-RPC 2.0 `postMessage` 客户端，处理 `ui/initialize`、`tools/call`、`ui/open-link` 与 `ui/notifications/host-context-changed`）、`McpGameTransport`（扩展 `ui/src/transport.ts` 按运行环境自动选择 `TauriGameTransport` / `McpGameTransport` / `MockGameTransport`，MCP 态基于 `bootstrap().assetBaseUrl` 拼接 `getGameStageUrl`）与 `McpHostBridge`（`ui/src/host/mcpHostBridge.ts`，自动识别内嵌态隐藏窗口控制三键与手动缩放、同步宿主三主题色板变量与 `data-theme`）。
    - 优化 `App.tsx`、`SettingsPanel.tsx` 与 `StatusBar.tsx` 在内嵌态的细节表现（不展示无效的托盘/原生缩放与独立主题开关，提示「由宿主统一管理主题与缩放」；`ImportGameModal` 无原生文件弹窗时平滑使用路径输入）。
    - 引入 `vite-plugin-singlefile` 并新增 `vite.mcp.config.ts` 与 `npm run build:mcp`，产出单文件 `dist-mcp/index.html`（体积远小于 10 MiB）并由 `build.rs` 编译期嵌入 `game-platform-mcp.exe`（同时优先支持从 `${PLUGIN_ROOT}/dist-mcp/index.html` 热读取）。
    - 补充前端 Vitest 单元测试覆盖 `sep1865Client` 握手/主题切换/工具调用与 `McpGameTransport` 游戏舞台 URL 拼接。
  - `5.2.2` 增量构建脚本与文档同步：
    - 扩展 `scripts/build-release.ps1` 增加 `mcp_ui` 与 `mcp_server` 内容指纹缓存与锁定避让（`game-platform-mcp.exe`），一条 `npm run build:release` 同时产出 `dist-mcp/index.html`、`target/release/game-platform-mcp.exe` 与 `target/release/game-platform.exe`。
    - 同步更新根目录 `README.md` 与 `AGENTS.md`，记录双宿内嵌说明与 `build:mcp` 命令。
  - `5.2.3` 全量回归与真实 `app-platform.exe` 内嵌实机验收：
    - 跑通 `npm run check:arch`、`npm run typecheck`、`npm run test`、`npm run build:mcp`、`cargo clippy --workspace --all-targets -- -D warnings`、`cargo test --workspace` 与 `npm run build:release`（含二次命中缓存自检）。
    - 实机验收 ①：以隔离 `--state-dir %TEMP%\ap-gp-verify` 启动 `F:\okzkx\app-platform\target\release\app-platform.exe`，预置导入 `F:\okzkx\game-platform`（验证自动探测为 `TauriMcp`），实机点击进入「右侧直显」，使用 DPI 感知 `EnumWindows` + `PrintWindow` 截屏并用读图工具核验暖纸内嵌主界面（无双顶栏套娃、左侧栏与右侧大厅完整）、深色模式同步联动，以及在 `app-platform` 内嵌窗口中实跑内置 Three.js 3D 小游戏（双帧间隔截屏验证像素哈希变化确认 3D 画面连续渲染）；发 `WM_CLOSE` 确认 3 秒内退出且 `game-platform-mcp.exe` 零残留。
    - 实机验收 ②：独立启动 `target/release/game-platform.exe` 复验主壳与 `WM_CLOSE` 零回归，验完彻底清理 `%TEMP%` 临时文件。
- **过关判定线草案**：
  - 全仓静态检查、前后端单测与双宿增量构建 100% 全绿；`dist-mcp/index.html` 体积 `< 2 MiB`。
  - 真实 `app-platform.exe` 内嵌审图与 3D 动态连拍全部实看通过，关闭后 `game-platform-mcp.exe` 无残留进程。
- **明确不碰什么**：不修改 `F:\okzkx\app-platform` 任何文件；不新增重型第三方 Rust HTTP 框架（保持编译轻快）。
