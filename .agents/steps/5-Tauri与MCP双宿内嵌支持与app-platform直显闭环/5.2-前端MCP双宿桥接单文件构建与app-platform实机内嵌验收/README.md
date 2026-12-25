---
schema: agy-steps/v1
kind: segment
id: "5.2"
step: 5
title: 前端MCP双宿桥接单文件构建与app-platform实机内嵌验收
status: planned
status_label: 待开工
summary: 实现前端零额外依赖 SEP-1865 postMessage 桥接与三主题实时联动、vite-plugin-singlefile 单文件打包、双宿增量 Release 构建，并在真实 app-platform.exe 中完成右侧直显与 3D 小游戏动态连拍终验；不修改 app-platform 仓库任何文件
---

# 5.2 前端 MCP 双宿桥接、单文件构建与 app-platform 实机内嵌验收

> 状态：**⬜ 待开工**（2026-12-25 已立案）｜ 上级：[步骤 5：Tauri 与 MCP 双宿内嵌支持与 app-platform 直显闭环](../README.md)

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

尚未开工（2026-12-25 已立案）。

## 任务与记录

| 编号 | 打算做什么 | 结果 |
|---|---|---|
| 5.2.1 | 实现前端 SEP-1865 `postMessage` 客户端、`McpGameTransport`、`McpHostBridge`、三主题实时同步、`vite-plugin-singlefile` 单文件构建与 Vitest 单测 | 尚未开工 |
| 5.2.2 | 升级 `scripts/build-release.ps1` 双宿内容指纹增量构建（`dist-mcp` + `game-platform-mcp.exe` + `game-platform.exe`）并同步 `README.md` / `AGENTS.md` | 尚未开工 |
| 5.2.3 | 执行全仓质量门禁、真实 `app-platform.exe` 右侧直显 + Three.js 3D 动态连拍审图、MCP 退出零残留核验及独立 `game-platform.exe` 零回归验收 | 尚未开工 |

## 详细材料

- [施工计划：Tauri与MCP双宿内嵌支持与app-platform直显闭环](../施工计划：Tauri与MCP双宿内嵌支持与app-platform直显闭环.md)
- [步骤 5 总览](../README.md)
