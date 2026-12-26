---
schema: agy-steps/v1
kind: segment
id: "7.5"
step: 7
title: 单项目零分裂合体与五页全生命周期后端底座
status: completed
status_label: 收官
summary: 扩展纯 Rust 项目模型支持「创意先行」与只读项目文件清单，落地构想与内置/本地本体自动无损合体引擎根治果冻岛（及后续 08～14）双卡分裂，并同步接通 Tauri 与 MCP 双宿接口，为 7.6 前端五页工作台铺路
---

# 7.5 单项目零分裂合体与五页全生命周期后端底座

> 状态：**✅ 收官**（2026-12-26 已验收合入 `step/7`）｜ 上级：[步骤 7：果冻海屿（Island Jelly）](../README.md)

## 计划

从纯 Rust 核心层彻底解决「创意构想卡片」与「内置/本地可玩游戏卡片」分裂成两条项目的问题，补齐「创意先行 → 提示词工坊 → AI 开发（代码/美术/文档）→ 运行游玩 → 数据记录」五页工作流所需的后端数据模型、自动合体与只读文件清点能力，并同步透传给 Tauri 桌面端与 SEP-1865 MCP 双宿；为 `7.6` 前端五页工作台重构提供稳固后端底座。

### 打算怎么做

1. **小步 `7.5.1`**：向后兼容扩展纯 Rust 数据模型与私有存储——`GameDesignDoc` 新增 `ideaBrief`（创意先行简报）与 `promptTechniqueNotes`（提示词反推/编排技巧备注）；`GameManifest` 新增可选 `designOriginId`；`GamePreferences` 新增 `activeProjectTab`（`idea | prompts | dev | play | records`，兼容旧 `MainView::Design`）；实现严格只读且防路径穿越的 `list_game_files(game_id)`（支持内置游戏与本地目录，返回代码/美术/文档分类清单，绝不写入用户目录）。
2. **小步 `7.5.2`**：实现构想与本体自动无损合体引擎——升级 `sync_builtin_games_into_registry` 与启动协调器，按 `designOriginId` 精确匹配 + 规范化中英文名兜底匹配，自动将既有 `DesignOnly` 构想（如 `design_57002e46a3d782fe`）原位合体进对应内置项目（`island-jelly`），无损保留最高分、游玩时长、存档、收藏/置顶、合集归属与创意/提示词并移除重复构想卡；增强 `link_design_source` 与新增 `merge_design_idea_into_game`，同步接通 Tauri 薄命令与 SEP-1865 MCP 工具并补齐完整纯 Rust 单元测试。

### 明确不碰什么

- 严守 `AGENTS.md` 四层解耦：纯 Rust `src/` 绝不引入 `tauri::*`；绝不向本地游戏目录写入文件；本段不重构前端 UI 页面（归 `7.6`），不改 `games/island-jelly/` 3D 渲染代码（归 `7.7`～`7.10`）。

## 结果

已完成单项目全生命周期后端底座与自动无损合体引擎并通过全量 Rust 门禁验收：
- 纯 Rust 模型向后兼容扩展了 `ideaBrief`、`promptTechniqueNotes`、`designOriginId` 与五页流程偏好 `activeProjectTab`（自动平滑兼容旧 `MainView::Design`），并落地严格只读、防路径穿越与防符号链接越界的 `list_game_files` 清点模块；
- 落地 `reconcile_design_ideas_with_builtins`（按 `designOriginId` 精确匹配 + 中英双语名与 slug 兜底）与显式 `merge_design_idea_into_game`，启动时自动将分裂的纯构想条目无损合入可运行本体，完整保留最高分、存档、收藏/置顶、合集、截图与创意提示词且重复启动幂等；
- Tauri 薄命令与 SEP-1865 MCP 工具已全部同步接通，`cargo test --workspace`（28 项全绿）、`cargo clippy --workspace --all-targets -- -D warnings`（零警告）与 `npm run check:arch` 全部通过。

## 任务与记录

| 编号 | 打算做什么 | 结果 |
|---|---|---|
| 7.5.1 | 扩展 `GameDesignDoc`（新增 `ideaBrief` / 技巧备注）、`GameManifest`（`designOriginId`）、`GamePreferences`（`activeProjectTab`）及只读防越界 `list_game_files` | 已完成模型/偏好向后兼容扩展与防越界只读文件清点，25 项单测与 `clippy`/`check:arch` 全绿（`df29493`） |
| 7.5.2 | 实现构想与内置/本地本体自动无损合体引擎（解决果冻岛及未来 08～14 分裂）、同步 Tauri/MCP 双宿接口并跑通纯 Rust 单测与 `clippy` | 已完成启动自动无损合体、`merge_design_idea_into_game`、`builtin:<slug>` 关联及双宿接口同步，28 项单测与 `clippy`/`check:arch` 全绿（`ec8c29a`） |

## 详细材料

- [施工计划：果冻海屿对标 Tidepool Jelly 提示词复刻升级](../施工计划：果冻海屿对标TidepoolJelly提示词复刻升级.md)
- [步骤 7 总览](../README.md)
