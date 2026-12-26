---
schema: agy-steps/v1
kind: segment
id: "6.3"
step: 6
title: 五块核心提示词双宿底座与UI升级
status: planned
status_label: 待开工
summary: 把游戏设计档案从 2 块平滑升级为 5 块核心提示词（玩法、美术、UI/HUD、音频声景、技术工程），打通纯 Rust、Tauri、MCP、前端工作台、内置种子与 game-dev 技能并完成双宿构建与真机审图
---

# 6.3 五块核心提示词双宿底座与 UI 升级

> 状态：**⬜ 待开工**（2026-12-26 已立案）｜ 上级：[步骤 6：游戏设计档案页与提示词工坊](../README.md)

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

尚未开工（2026-12-26 已立案）。

## 任务与记录

| 编号 | 打算做什么 | 结果 |
|---|---|---|
| 6.3.1 | 升级纯 Rust `GameDesignDoc` 为 5 块核心提示词（向后兼容旧 2 块 JSON），打通存储/服务/Tauri/MCP 双宿接口、4 款内置游戏 `design.json`、模板脚手架与 Rust 测试 | 尚未开工 |
| 6.3.2 | 升级前端双宿传输、`GameDesignView` 5 块全览/专注工作台（含一键套用 Three.js/WebGL2 工程模板与完成度指示）、`ImportGameModal`、三主题样式、Vitest 测试与 `.agents/skills/game-dev/SKILL.md` | 尚未开工 |
| 6.3.3 | 跑通全仓门禁与双宿 Release 构建，实跑 `game-platform.exe` 完成暖纸/深色/`130%` 缩放三视角审图与优雅退出验收 | 尚未开工 |

## 详细材料

- [施工计划：五块核心提示词升级与八款游戏全量补齐查漏](../施工计划：五块核心提示词升级与八款游戏全量补齐查漏.md)
- [步骤 6 总览](../README.md)
