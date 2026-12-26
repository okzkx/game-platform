---
schema: agy-steps/v1
kind: segment
id: "6.3"
step: 6
title: 五块核心提示词双宿底座与UI升级
status: completed
status_label: 收官
summary: 把游戏设计档案从 2 块平滑升级为 5 块核心提示词（玩法、美术、UI/HUD、音频声景、技术工程），打通纯 Rust、Tauri、MCP、前端工作台、内置种子与 game-dev 技能并完成双宿构建与真机审图
---

# 6.3 五块核心提示词双宿底座与 UI 升级

> 状态：**✅ 收官**（2026-12-26）｜ 上级：[步骤 6：游戏设计档案页与提示词工坊](../README.md)

## 计划

将「游戏设计」提示词工坊从原有 2 块扩展为 **5 块核心提示词**（`01 玩法提示词`、`02 美术资产提示词`、`03 界面与交互（UI / HUD）`、`04 音频与声景`、`05 技术与平台工程`），为下一段 `6.4` 重填 8 款爆火游戏提示词及后续步骤 7～14 双总监开发铺平零混塞底座；本段不提前修改用户私有目录中的 8 款活体数据，也不引入进阶 06/07 块。

### 打算怎么做

1. **纯 Rust 5 块数据模型、双宿接口与内置种子升级（`6.3.1`）**：扩展 `GameDesignDoc` 新增 `ui_hud_prompt`、`audio_soundscape_prompt`、`tech_platform_prompt`（向后兼容旧 2 块 JSON），升级 `design.rs` 种子非空判定、`RegistryStore`、`GamePlatformService`、Tauri 命令与 SEP-1865 MCP 工具；同步把 4 款内置 3D 游戏 `design.json` 与模板脚手架升级为 5 块示范提示词并补全 Rust 单测与 MCP 集成测试。
2. **前端 5 块设计工坊 UI、双宿传输与 `game-dev` 技能联动（`6.3.2`）**：更新 `types.ts`、`transport.ts`、`mcpGameTransport.ts` 与全站文案；重构 `GameDesignView` 为 5 块全览（对称 `2 + 2 + 1 满宽底卡` 网格）与单块专注切换，加入完成度胶囊（`N/5`）、双总监角色徽章、5 块合并复制与 `05 技术与平台工程` 一键套用「Three.js 离线标准 / 原生 WebGL2 纯着色器」模板；同步升级 `ImportGameModal` 新建灵感面板、CSS 样式、Vitest 测试与 `.agents/skills/game-dev/SKILL.md` 双总监 5 块提示词消费映射。
3. **全仓门禁、双宿增量 Release 构建与独立桌面真机审图（`6.3.3`）**：跑通全仓前端与 Rust 门禁及 `scripts/build-release.ps1` 双宿打包，以隔离临时目录实跑 `target/release/game-platform.exe` 核验暖纸、深色、`130%` 缩放多视角 5 块设计页排版并验证 `WM_CLOSE` 正常退出。

### 明确不碰什么

- 严禁破坏旧版仅含 2 块字段的 `design.json` 与私有存档 JSON 兼容性。
- 严禁破坏四层解耦红线：纯 Rust 核心零 `tauri::*`，前端组件零 `@tauri-apps/*`，`dist-mcp/index.html` 零 Tauri 残留。

## 结果

分段 `6.3` 已于 2026-12-26 验收通过并收官：
- 完成纯 Rust `GameDesignDoc` 与 `GameDesignPrompts` 5 块核心提示词扩展（新增 `ui_hud_prompt`、`audio_soundscape_prompt`、`tech_platform_prompt`），所有字段均带 `default` 100% 向后兼容旧版 2 块持久化 JSON 与只读种子；同步打通原子存储、`.bak` 自愈、服务层、Tauri 命令、SEP-1865 MCP 工具，并将 4 款内置 3D 小游戏与新建模板 `design.json` 全部升级为 5 块示范稿。
- 完成前端双宿传输、`GameDesignView` 5 块工坊 UI（对称 `2+2+1` 满宽底卡全览网格 + 单块专注 Tab 与绿色填写指示点 + `已完成 N/5 块` 胶囊 + 双总监消费角色标签 + 5 块合并复制 + `05 技术与平台工程` 一键套用「Three.js 离线标准 / 原生 WebGL2 纯着色器」模板）、`ImportGameModal` 新建灵感面板同步升级，以及 `.agents/skills/game-dev/SKILL.md` 双总监 5 块提示词消费映射。
- 全仓门禁全绿：`npm run check:arch`（含 `dist-mcp/index.html` 零 Tauri 残留）、`npm run typecheck`、`npm run test`（6 文件 14/14）、`cargo clippy --workspace --all-targets -- -D warnings` 零警告、`cargo test --workspace`（23/23）；双宿增量 Release 构建产出最新 `game-platform.exe`（11.3 MB）、`game-platform-mcp.exe`（2.89 MB）与 `dist-mcp/index.html`（649.2 KB）；MCP stdio 5 块读写冒烟与独立桌面版暖纸 100%、深色 100%、暖纸 130% 缩放多视角全分辨率（`2405×1519`）实机审图及 `WM_CLOSE` 优雅退出（`ExitCode=0`）全部通过。

## 任务与记录

| 编号 | 打算做什么 | 结果 |
|---|---|---|
| 6.3.1 | 升级纯 Rust `GameDesignDoc` 为 5 块核心提示词（向后兼容旧 2 块 JSON），打通存储/服务/Tauri/MCP 双宿接口、4 款内置游戏 `design.json`、模板脚手架与 Rust 测试 | ✅ 已验收（`0367913`）：纯 Rust 5 块模型、双宿接口、4 款内置种子与模板全部落位，`check:arch`、`clippy` 零警告与 23/23 Rust 单测全绿 |
| 6.3.2 | 升级前端双宿传输、`GameDesignView` 5 块全览/专注工作台（含一键套用 Three.js/WebGL2 工程模板与完成度指示）、`ImportGameModal`、三主题样式、Vitest 测试与 `.agents/skills/game-dev/SKILL.md` | ✅ 已验收（`fa1c00f`）：前端 5 块对称全览/专注工坊、一键平台工程模板、双宿传输与 `game-dev` 技能全就位，`typecheck`、14/14 Vitest 与双宿构建及零 Tauri 校验全绿 |
| 6.3.3 | 跑通全仓门禁与双宿 Release 构建，实跑 `game-platform.exe` 完成暖纸/深色/`130%` 缩放三视角审图与优雅退出验收 | ✅ 已验收（本段收官验证）：双宿 Release 产物构建就绪，MCP stdio 5 块读写与桌面版 100%/深色/130% 全分辨率实机审图零挤压裁切且 `WM_CLOSE` `ExitCode=0` |

## 详细材料

- [施工计划：五块核心提示词升级与八款游戏全量补齐查漏](../施工计划：五块核心提示词升级与八款游戏全量补齐查漏.md)
- [步骤 6 总览](../README.md)
