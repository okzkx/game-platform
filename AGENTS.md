# game-platform · 游戏创意中心 工程约束与架构红线

本项目为 **Rust + Tauri v2 + React/TypeScript** 桌面端纯 Web（Three.js）小游戏聚合平台。任何功能新增、重构或调试均须遵守以下约束：

## 1. 严格的四层解耦边界（由 `npm run check:arch` 守护）

- **纯 Rust 业务核心（`src/`）**：严禁引入任何 `tauri`、`tauri_plugin_*` 依赖或 `tauri::*` 符号。所有游戏清册、探测、原子持久化、安全资源协议解析、本机回环资源服、SEP-1865 MCP 服务端（`src/mcp/` + `src/bin/game-platform-mcp.rs`）、截图管理、内置游戏同步与模板脚手架均须保持与桌面框架解耦且可独立 `cargo test`。
- **Tauri v2 薄壳（`src-tauri/`）**：仅负责组装 `GamePlatformService`、注册 `game-asset` 协议、管理窗口边界/原生缩放/系统托盘与薄命令转发，不堆积业务规则。
- **前端通信收口（`ui/src/`）**：除 `ui/src/transport.ts` 与 `ui/src/host/tauriHostBridge.ts` 外，任何 React 组件与模块严禁直接导入 `@tauri-apps/*`；MCP 单文件入口（`ui/src/mcp-main.tsx` → `dist-mcp/index.html`）须保持零 `@tauri-apps/*` 与零 `__TAURI_INTERNALS__` 残留。
- **纯 Web 游戏隔离（`games/**`）**：全部平台试玩及模板小游戏必须保持 100% 纯 Web，严禁出现 `@tauri-apps/*` 或 `__TAURI_INTERNALS__`；共享 Three.js 离线模块统一通过 `/__shared__/three/three.module.min.js` 加载。`games/**` 作为同仓动态资产在运行时直接读盘加载（支持 `--games-dir` / `GAME_PLATFORM_GAMES_DIR` / `--plugin-root` 与可执行文件向上寻址），严禁在 `build.rs` 中编译期嵌入，确保游戏迭代与平台构建彻底解耦。

## 2. 零侵入与安全底线

- **私有数据隔离**：清册、存档、高分榜、偏好与截图统一写入 `%LOCALAPPDATA%\game-platform\`（可通过 `--state-dir` 覆盖），严禁向用户导入的本地游戏目录写入任何文件。
- **安全删除语义**：从清册移除游戏绝不删除磁盘源码目录；删除截图一律使用 `trash` crate 移入系统回收站，绝不静默硬删。
- **路径穿越与协议隔离**：`game-asset` 协议及 README 附件读取必须经 `canonicalize` + `starts_with` 校验拦截 `../` 越界访问；HTML 响应仅在内存中隔离 `__TAURI_INTERNALS__` 并幂等注入 `gp-sdk.js`。

## 3. UI 暖纸质感与窗口体验规范

- 全部业务样式限定在 `.gp-root` 命名空间，默认暖纸浅色（`#f8f4d8` 画布 / `#fcfcf3` 浮卡 / `#f2eccd` 顶栏），同步支持深色与米黄羊皮纸。
- 无边框自定义集成标题栏（`decorations: false` + `shadow: true`），`capabilities/default.json` 必须具备拖拽、最小化、最大化、全屏、关闭、销毁、缩放与文件对话框权限。
- 纵向 Flex 滚动区严格保持直接子项 `flex-shrink: 0`；原生 WebView 缩放（`80%–150%`）仅在偏好加载完毕后下发，避免启动闪烁。

## 4. 仓库与提交规范

- 本仓库已采用外置 `.git` 分离模式（指向 `F:\okzkx\GitDir\game-platform.git`），工作目录保持干净；提交改动须先跑通 `npm run check:arch`、`npm run typecheck`、`npm run test`、`cargo clippy --workspace --all-targets -- -D warnings` 与 `cargo test --workspace`。
- 开发路线图与分步文档严格遵循 `agy-steps/v1` 单路径规范，统一位于 `.agents/steps/`。
