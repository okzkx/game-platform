---
schema: agy-steps/v1
kind: segment
id: "5.2"
step: 5
title: 前端MCP双宿桥接单文件构建与app-platform实机内嵌验收
status: completed
status_label: 收官
summary: 实现前端零额外依赖 SEP-1865 postMessage 桥接与三主题实时联动、vite-plugin-singlefile 单文件打包、双宿增量 Release 构建，并在真实 app-platform.exe 中完成右侧直显与 3D 小游戏动态连拍终验；不修改 app-platform 仓库任何文件
---

# 5.2 前端 MCP 双宿桥接、单文件构建与 app-platform 实机内嵌验收

> 状态：**✅ 收官**（2026-12-25）｜ 上级：[步骤 5：Tauri 与 MCP 双宿内嵌支持与 app-platform 直显闭环](../README.md)

## 计划

在前端补齐 SEP-1865 双宿传输层、宿主主题联动与单文件构建，将增量 Release 构建脚本升级为双宿同步打包，最后在真实 `app-platform.exe` 窗口内实机验证右侧直显与内置 Three.js 3D 小游戏流畅运行；全过程不改动 `app-platform` 仓内任何代码。

### 打算怎么做

1. **前端 MCP 双宿桥接与单文件打包（`5.2.1`）**：新增 `ui/src/mcp/sep1865Client.ts`、`McpGameTransport`（扩展 `ui/src/transport.ts`，自动基于 `bootstrap().assetBaseUrl` 拼装游戏舞台地址）与 `ui/src/host/mcpHostBridge.ts`（内嵌态隐藏窗口控制三键与手动缩放、跟随宿主同步暖纸/深色/羊皮纸色板）；微调 `App.tsx`、`SettingsPanel.tsx`、`StatusBar.tsx` 内嵌态呈现；配齐 `vite-plugin-singlefile` 与 `vite.mcp.config.ts`（`npm run build:mcp` 输出 `dist-mcp/index.html`）并补全前端 Vitest 单测。
2. **双宿增量构建与文档收口（`5.2.2`）**：扩展 `scripts/build-release.ps1` 联动增量构建 `dist-mcp/index.html`、`game-platform-mcp.exe` 与 `game-platform.exe`（均带 SHA-256 指纹缓存与锁定避让）；更新 `README.md` 与 `AGENTS.md` 并复核 `npm run check:arch`。
3. **全仓回归与 `app-platform` 真机内嵌验收（`5.2.3`）**：跑通前后端全部自动化检查与双宿构建；以临时隔离 `--state-dir` 启动 `F:\okzkx\app-platform\target\release\app-platform.exe` 实测探测并右侧直显 `game-platform`，DPI 感知 `PrintWindow` 截屏实看暖纸/深色双主题与内置 3D 小游戏双帧动态变化、核验 `WM_CLOSE` 退出后 `game-platform-mcp.exe` 零残留，并复验独立 `game-platform.exe` 零回归。

### 明确不碰什么

- 不修改 `F:\okzkx\app-platform` 仓内任何源码、配置或数据。
- 不把临时验证目录或截屏留进 Git 仓库。

## 结果

分段 `5.2` 已于 2026-12-25 验收通过并收官：
- 落地零外部运行时依赖的前端 SEP-1865 `postMessage` 客户端（`ui/src/mcp/sep1865Client.ts`）、`McpGameTransport`（`ui/src/mcp/mcpGameTransport.ts`）与 `McpHostBridge`（`ui/src/host/mcpHostBridge.ts`），内嵌态自动隐藏窗口三键、手动缩放与托盘项，实时同步暖纸 / 深色 / 羊皮纸三主题变量，游戏舞台自动指向后端 `127.0.0.1` 回环资源服。
- 新增零 `@tauri-apps/*` 残留的单文件入口（`ui/mcp-app.html` + `ui/src/mcp-main.tsx` + `vite.mcp.config.ts`），`npm run build:mcp` 产出 `dist-mcp/index.html`（`603.6 KB`，`hasTauri=False`、`multiSurfaceWarmPaper=True`）。
- 升级 `scripts/build-release.ps1` 为四目标 SHA-256 增量构建（`ui` / `mcp_ui` / `mcp_server` / `desktop`），同步产出 `dist-mcp/index.html`（`603.6 KB`）、`target/release/game-platform-mcp.exe`（`2.73 MB`）与 `target/release/game-platform.exe`（`11.08 MB`），二次自检四项全命中缓存；更新 `scripts/check-arch.mjs`、`README.md` 与 `AGENTS.md`。
- 全仓自动化门禁全绿：`check:arch`、`tsc --noEmit`、`vitest`（6 文件 12 项）、`cargo clippy --workspace --all-targets -- -D warnings` 零警告、`cargo test --workspace`（21/21）。
- 真实 `app-platform.exe`（v0.1.0，`--state-dir` 临时隔离）实机内嵌验收全部实看通过：
  - 点击「重新探测」识别为 `Tauri / MCP 内嵌`，点击「右侧直显」拉起 `game-platform-mcp.exe`（仅占 ~18–20 MB 内存）；
  - 暖纸与深色双主题视觉完美融合、无双顶栏套娃、成功互通读取独立版 `%LOCALAPPDATA%\game-platform\` 下的真实最高分（`722`）与存档；
  - 在 `app-platform` 右侧直显画布内点击「立即开玩」成功运行内置 Three.js 3D 游戏《霓虹轨道冲刺》（`60 FPS · 16.7 ms · DC 34`），双帧间隔 1.5s 连拍 SHA-256 像素哈希互异（`822117BB0D44` vs `7F1A39FEB824`）；
  - 发送 `WM_CLOSE` 在 `100–107 ms` 内 `ExitCode=0` 退出且 `game-platform-mcp.exe` 零残留；独立 `game-platform.exe` 复验 `51 ms` `ExitCode=0` 零回归。

## 任务与记录

| 编号 | 打算做什么 | 结果 |
|---|---|---|
| 5.2.1 | 实现前端 SEP-1865 `postMessage` 客户端、`McpGameTransport`、`McpHostBridge`、三主题实时同步、`vite-plugin-singlefile` 单文件构建与 Vitest 单测 | ✅ 已验收（`275b408`）：6 文件 12 项前端单测全绿，`dist-mcp/index.html` 603.6 KB 零 Tauri 残留且命中暖纸多表面识别 |
| 5.2.2 | 升级 `scripts/build-release.ps1` 双宿内容指纹增量构建（`dist-mcp` + `game-platform-mcp.exe` + `game-platform.exe`）并同步 `README.md` / `AGENTS.md` | ✅ 已验收（`5bd7290`）：四目标 SHA-256 增量构建与二次缓存命中通过，`check:arch` 增加 `mcp_config.json` 与单文件零 Tauri 守护 |
| 5.2.3 | 执行全仓质量门禁、真实 `app-platform.exe` 右侧直显 + Three.js 3D 动态连拍审图、MCP 退出零残留核验及独立 `game-platform.exe` 零回归验收 | ✅ 已实机验收：暖纸/深色双宿直显、独立版存档/高分互通、`60 FPS / DC 34` 内嵌 3D 双帧哈希动态变化、`WM_CLOSE` 零残留与独立版零回归全部通过 |

## 详细材料

- [施工计划：Tauri与MCP双宿内嵌支持与app-platform直显闭环](../施工计划：Tauri与MCP双宿内嵌支持与app-platform直显闭环.md)
- [步骤 5 总览](../README.md)
