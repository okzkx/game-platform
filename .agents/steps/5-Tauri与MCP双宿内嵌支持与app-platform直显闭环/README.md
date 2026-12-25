---
schema: agy-steps/v1
kind: step
id: 5
title: Tauri与MCP双宿内嵌支持与app-platform直显闭环
milestone: M5
status: completed
status_label: 全段收官
summary: 为 game-platform 补齐 SEP-1865 纯 Rust MCP 服务端、本机 127.0.0.1 回环 Three.js 资源服、前端双宿 postMessage 桥接与单文件 UI 构建，实现无缝内嵌进 app-platform 右侧原生直显并兼容 Antigravity 插件
updated_at: "2026-12-25"
docs:
  plans:
    - title: 施工计划：Tauri与MCP双宿内嵌支持与app-platform直显闭环
      path: 施工计划：Tauri与MCP双宿内嵌支持与app-platform直显闭环.md
---

# 步骤 5：Tauri 与 MCP 双宿内嵌支持与 app-platform 直显闭环

> 状态：**✅ 全段收官（2026-12-25）** ｜ 对应[执行路线图](../学习目标实现步骤.md)

让 `game-platform · 游戏创意中心` 既保留原有独立桌面客户端 `game-platform.exe`，又能遵循 **SEP-1865 MCP App** 协议直接被 `app-platform` 自动探测并升级为「Tauri / MCP 右侧直显」，在宿主工作台右侧无缝打开游戏大厅、档案与 Three.js 3D 小游戏，同时自动同步暖纸 / 深色 / 羊皮纸三套主题，并天然兼容 Antigravity Global 插件。

## 计划

### 为什么要做这一步

1. **融入 `app-platform` 统一桌面工作台**：用户日常在 `app-platform` 集中管理与直显多个自研工具，接入 SEP-1865 MCP 后点击即可在右侧原生铺开 `game-platform`（零双标题栏套娃、零额外 200 MB WebView2 进程、保活秒切），需要大屏畅玩时仍可一键「另开独立窗」。
2. **解决纯 Web / Three.js 游戏的双宿资源承载差异**：独立版通过 Tauri 自定义协议 `game-asset://` 提供共享 Three.js 模块与本地游戏目录；内嵌进 `app-platform`（`mcp-embed.localhost`）时外层宿主没有注册 `game-asset://`，因此需要一套复用同一纯 Rust 资源路由与安全校验的 `127.0.0.1` 随机端口回环 HTTP 服务，确保所有内置与本地 Three.js 3D 游戏在内嵌态同样零 CORS、零侵入流畅运行。

### 总体打算怎么干

1. **纯 Rust 回环资源引擎与 MCP 服务端（`5.1`）**：在纯 Rust 核心库新增仅绑定 `127.0.0.1:0` 的轻量回环 HTTP 资源服务器（直接复用 `resolve_game_asset_request` 全部路由、越界拦截、离线 Three.js r175 与内存 `gp-sdk.js` 注入）；补齐 `src/mcp/` 与 `game-platform-mcp.exe` 二进制实现完整 SEP-1865 stdio JSON-RPC 2.0 协议与全部 28 项业务 Tools（在 `game_bootstrap` 返回 `assetBaseUrl`），并在根目录放置 `mcp_config.json` 与 `plugin.json`（默认与独立版共享 `%LOCALAPPDATA%\game-platform\` 清册、存档、高分榜与截图，支持 `--state-dir` 测试隔离）。
2. **前端双宿桥接、单文件打包与 `app-platform` 实机内嵌验收（`5.2`）**：在前端补齐零额外运行时依赖的 SEP-1865 `postMessage` 客户端、`McpGameTransport` 与 `McpHostBridge`（内嵌态自动隐藏窗口三键与手动缩放、跟随宿主实时三主题切换、通过 `assetBaseUrl` 加载全部 Three.js 3D 游戏）；配齐 `vite-plugin-singlefile` 单文件构建并扩展 `scripts/build-release.ps1` 同步增量产出单文件 MCP 前端、`game-platform-mcp.exe` 与 `game-platform.exe`；最后拉起真实 `app-platform.exe` 完成自动探测、右侧直显、暖纸/深色联动、3D 小游戏动态连拍及独立 `game-platform.exe` 零回归终验。

### 明确不碰什么（红线）

- 绝不破坏纯 Rust 核心（`src/` 与根 `Cargo.toml`）零 `tauri::*` 耦合边界，`npm run check:arch` 全程必须零报错。
- 绝不修改外部仓库 `F:\okzkx\app-platform` 的任何源码或配置；实机验收仅通过 `--state-dir` 临时隔离目录只读运行其现有 Release 二进制。
- 绝不向用户导入的本地游戏目录写入任何私有文件；内置与模板小游戏继续保持 100% 纯 Web 零宿主耦合。

## 结果

步骤 5 已于 2026-12-25 全段验收通过并收官合入主干：
- 交付纯 Rust 本机回环 HTTP 资源服务器（`src/runtime/loopback_server.rs`，严格监听 `127.0.0.1:0`，直接复用 `resolve_game_asset_request` 全部路由、离线 Three.js r175、内存流 `gp-sdk.js` 注入与 403 越界防护）与纯 Rust SEP-1865 stdio MCP 服务端（`src/mcp/` + `target/release/game-platform-mcp.exe`，`2.73 MB`），暴露 31 项 MCP 工具并经 `game_bootstrap.assetBaseUrl` 下发回环资源基址。
- 交付根目录 `mcp_config.json` 与 `plugin.json`，原生支持 `app-platform` 的默认原生数据互通（与独立 `game-platform.exe` 共享 `%LOCALAPPDATA%\game-platform\` 清册、存档、高分与截图）与可选沙箱隔离模式。
- 交付零外部运行时依赖的前端 SEP-1865 `postMessage` 客户端、`McpGameTransport`、`McpHostBridge`、零 `@tauri-apps/*` 残留的单文件入口（`dist-mcp/index.html`，`603.6 KB`）与四目标 SHA-256 增量 Release 构建脚本（`scripts/build-release.ps1`），同步完善 `scripts/check-arch.mjs`、`README.md` 与 `AGENTS.md`。
- 全仓质量门禁全绿（`check:arch`、`tsc --noEmit`、`vitest` 6 文件 12/12、`cargo clippy --workspace --all-targets -- -D warnings` 零警告、`cargo test --workspace` 21/21）；真实 `app-platform.exe` 实机内嵌验收通过重新探测、暖纸与深色双主题融合、与独立版存档/最高分（`722`）互通、内嵌 60 FPS / DC 34《霓虹轨道冲刺》双帧哈希动态渲染及 `WM_CLOSE` 100ms 零残留退出，独立 `game-platform.exe` 复验零回归。

## 施工顺序

| 段 | 文件夹 | 计划做什么 | 实际结果 | 状态 |
|---|---|---|---|---|
| 5.1 | [5.1-纯Rust-MCP服务端与回环资源引擎](5.1-纯Rust-MCP服务端与回环资源引擎/README.md) | 落地 `127.0.0.1:0` 纯 Rust 回环资源服、SEP-1865 stdio MCP 服务端与 `game-platform-mcp.exe` 二进制及 `mcp_config.json` / `plugin.json` | 已收官：回环资源服与 SEP-1865 MCP 服务端上线，21/21 Rust 单测与真实 `.exe` stdio+HTTP 冒烟全绿 | ✅ 收官 |
| 5.2 | [5.2-前端MCP双宿桥接单文件构建与app-platform实机内嵌验收](5.2-前端MCP双宿桥接单文件构建与app-platform实机内嵌验收/README.md) | 落地前端 SEP-1865 双宿传输与主题桥接、单文件构建、增量构建脚本联动、`README`/`AGENTS` 更新及真实 `app-platform.exe` 内嵌 3D 渲染实机终验 | 已收官：前端零 Tauri 单文件构建、四目标增量打包及真实 `app-platform.exe` 暖纸/深色直显与 60 FPS 3D 连拍全通过 | ✅ 收官 |

## 详细材料

- [施工计划：Tauri与MCP双宿内嵌支持与app-platform直显闭环](施工计划：Tauri与MCP双宿内嵌支持与app-platform直显闭环.md)
- [5.1 纯 Rust MCP 服务端与回环资源引擎](5.1-纯Rust-MCP服务端与回环资源引擎/README.md)
- [5.2 前端 MCP 双宿桥接、单文件构建与 app-platform 实机内嵌验收](5.2-前端MCP双宿桥接单文件构建与app-platform实机内嵌验收/README.md)
