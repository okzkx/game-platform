# game-platform · 游戏创意中心

`game-platform`（副标题：**游戏创意中心**）是一款基于 **Tauri v2 + 纯 Rust 业务核心 + React/TypeScript** 的桌面端**纯 Web（Three.js）小游戏聚合平台**。界面与工程分层全面参考 `app-platform` 与 `projects-mgr` 的暖纸浮卡无边框工作台范式，支持离线开箱即玩的 4 款精选 Three.js 3D 小游戏、任意本地 Three.js 目录 / 单文件 HTML / 在线开发服 URL 智能聚合、独立存档排行榜、多实例保活秒切与一键新建 Three.js 模板。

---

## 核心特性

1. **4 款内置离线 Three.js 3D 小游戏（零外网依赖、开箱即玩）**
   - **《霓虹轨道冲刺（Neon Orbit Runner）》**：三轨道赛博空间高速跑酷、跳跃、晶体连击倍率与护盾冲刺。
   - **《浮空积木塔（Sky Stacker 3D）》**：暖纸美学等距视角节奏叠塔，实时切块、碎块物理坠落、完美落点金环与五声音阶 WebAudio 合成音效。
   - **《星际棱镜弹球（Prism Breaker 3D）》**：3D 立体晶体球场、键鼠挡板操控、动态球体点光源、双血砖块、宽板与多球掉落道具。
   - **《重力迷宫滚球（Tilt Labyrinth 3D）》**：胡桃木与黄铜立体倾转物理迷宫，5 关递进机关，支持 `saveState` 自动存档续关。

2. **纯 Rust `game-asset://` 隔离协议与 `GP_GAME_SDK v1` 双向桥接**
   - 彻底消除 `file://` 下 ES Module / GLSL / GLTF 的 CORS 报错，内置编译期离线打包的 Three.js（`/__shared__/three/three.module.min.js` 与 `three.core.min.js`）。
   - 纯内存响应流自动隔离 `__TAURI_INTERNALS__` 并幂等注入 `gp-sdk.js`（**绝不修改任何用户磁盘源码**），支持独立存档槽、前 20 条高分榜、实时 FPS 监测、画布一键截图与主题联动。
   - 右侧多 `<iframe>` 隐藏保活秒切：切走游戏或视图时自动向后台 WebGL 发送暂停信号，超出保活上限自动按 LRU 释放最久实例显存。

3. **顺手的收藏、战绩画廊与日常桌面键盘流**
   - **四大主视图**：游玩工作台（安全 Markdown README 档案页 + 3D 舞台与 `F11` 沉浸全屏）、游戏大厅（4 项 KPI、最近游玩、封面网格与自定义游单合集）、运行与战绩（活跃 WebGL 显存监控、全库高分排行与支持灯箱预览和回收站删除的截图画廊）、游戏库管理中心（批量归类与自定义分类）。
   - **一键新建 Three.js 游戏模板**：在导入弹窗「新建 Three.js 模板」标签选择空目录即可生成可直接运行的纯 Web Three.js 样板工程并自动入库。
   - **暖纸三主题 + 原生缩放 + 键盘流**：暖纸浅色 / 深色模式 / 米黄羊皮纸三套主题、WebView2 `80%–150%` 锐利原生缩放、`Ctrl+K` 全局模糊检索、`Alt+←/→` 访问历史栈、`Ctrl+1/2/3` 视图直切、`Ctrl+,` 设置面板、`Ctrl+/` 快捷键速查与可选系统托盘常驻。

4. **SEP-1865 MCP 双宿内嵌（原生直显进 `app-platform` 与 Antigravity）**
   - 根目录内置 `mcp_config.json` 与 `plugin.json`，配套纯 Rust 无头 stdio 服务端 `game-platform-mcp.exe` 与本机 `127.0.0.1:0` 回环 Three.js 资源服，直接复用同一套清册、存档、高分榜与截图（默认与独立版互通 `%LOCALAPPDATA%\game-platform\`）。
   - 在 `app-platform` 导入本目录后自动识别为 **「Tauri / MCP 右侧直显」**，隐藏冗余标题栏控制键并实时联动宿主三套主题，内置与本地 3D 游戏均可在右侧画布直接畅玩，需要大屏时仍可一键「另开独立窗」。

---

## 快速开始与常用命令

### 环境要求

- Windows 10 / 11（内置 WebView2 Runtime）
- Rust `1.88+`（Edition 2024）与 Node.js `20+`

### 开发与测试

```powershell
# 安装前端依赖（含离线 Three.js 运行时）
npm install

# 启动本地开发模式（Vite 锁定 127.0.0.1:1428 + Tauri 桌面窗）
npm run tauri:dev

# 全套质量检查与自动化测试
npm run check:arch                                       # 纯 Rust 零 tauri 耦合、纯 Web 游戏隔离与权限校验
npm run typecheck                                        # TypeScript 严格类型检查
npm run test                                             # Vitest 前端单元与流程测试
cargo clippy --workspace --all-targets -- -D warnings    # Rust 静态零警告检查
cargo test --workspace                                   # 纯 Rust 核心、协议安全、内置同步与模板单测
```

### 内容指纹增量 Release 构建（桌面端 + MCP 服务端双宿同步）

```powershell
# 增量构建（同步产出 dist-mcp/index.html、game-platform-mcp.exe 与 game-platform.exe；未改动时命中 SHA-256 缓存秒级跳过）
npm run build:release

# 单独构建 SEP-1865 单文件 MCP 前端
npm run build:mcp

# 仅检查缓存命中状态
npm run build:release:check

# 强制全量重编
npm run build:release:force
```

编译产物位于 `target\release\game-platform.exe`（独立桌面端）与 `target\release\game-platform-mcp.exe`（SEP-1865 MCP 服务端）。支持 `--state-dir <隔离目录>`、`--view=<workbench|hall|monitor|manage>`、`--play=<游戏ID或目录名>`、`--open-settings` 与 `--self-check` 命令行参数；默认私有数据隔离保存在 `%LOCALAPPDATA%\game-platform\`。

---

## 架构与文档

- **分层红线与工程约定**：见 [AGENTS.md](AGENTS.md)。
- **纯 Web Three.js 小游戏最小接入指南**：见 [docs/threejs-game-sdk-guide.md](docs/threejs-game-sdk-guide.md)。
- **开发路线图与全步骤实测归档**：见 [.agents/steps/学习目标实现步骤.md](.agents/steps/学习目标实现步骤.md)。
