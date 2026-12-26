---
schema: agy-steps/v1
kind: segment
id: "15.1"
step: 15
title: 纯Rust提示词规范底座与双宿接口
status: planned
status_label: 待开工
summary: 落地纯 Rust 8 章 32 条高质量游戏提示词规范内置正本、自定义规则原子持久化（.bak 自愈）、Markdown 导出器、Tauri/MCP 双宿接口及 docs 与 game-dev Skill 规范联动，为 15.2 前端专页与后续 AI 游戏开发铺好底座，不触碰前端页面
---

# 15.1 纯 Rust 提示词规范底座与双宿接口

> 状态：**⬜ 待开工**（2026-12-26 已立案）｜ 上级：[步骤 15：AI 提示词游戏开发规范页与经验沉淀闭环](../README.md)

## 计划

把经过步骤 7 三代实战与多轮双总监审修提炼出的 8 章 32 条 AI 游戏提示词规律，建成纯 Rust 核心的权威数据模型与原子持久化能力，并通过 Tauri 薄命令与 SEP-1865 MCP 工具双宿对外开放，同时同步静态参考文档与 `game-dev` Skill，让后续开发既能在页面查看，也能由 AI 直接读取调用；本段不修改前端 UI 组件。

### 打算怎么做

1. **小步 `15.1.1`**：扩展 `MainView::PromptGuide`，新建纯 Rust `src/model/prompt_guide.rs`、`src/runtime/prompt_guide_builtin.rs`（完整 8 章 32 条规范、正反例对照、案例实证、3 套即拷模板、12 项发稿自检清单与 Markdown 导出）及 `src/storage/prompt_guide.rs`（`prompt-guide-custom.json` 原子写入与 `.bak` 损坏自愈），在 `GamePlatformService` 提供完整读写导出接口并补齐 Rust 单元测试。
2. **小步 `15.1.2`**：在 `src-tauri/src/commands/mod.rs`、`src-tauri/src/lib.rs` 注册 Tauri 薄命令，在 `src/mcp/tools.rs` 与 `src/mcp/server.rs` 接通 4 项 MCP 工具及往返集成测试，同步落地 `docs/ai-game-prompt-spec.md` 与 `.agents/skills/game-dev/SKILL.md` 规范联动。

### 明确不碰什么

- 纯 Rust `src/` 绝不引入任何 `tauri::*` 依赖；
- 自定义规则绝不写入用户导入的游戏目录，统一隔离落盘至平台私有状态目录；
- 本段不修改 `ui/src/` 前端页面与样式。

## 结果

尚未开工（2026-12-26 已立案）。

## 任务与记录

| 编号 | 打算做什么 | 结果 |
|---|---|---|
| 15.1.1 | 纯 Rust `MainView::PromptGuide`、8 章 32 条规范内置正本、3 套即拷模板、12 项自检清单、`prompt-guide-custom.json` 原子存储与 `GamePlatformService` 业务方法及单测 | 尚未开工 |
| 15.1.2 | Tauri 薄命令转发、SEP-1865 MCP 4 项工具与 stdio 集成测试、`docs/ai-game-prompt-spec.md` 与 `.agents/skills/game-dev/SKILL.md` 同步联动 | 尚未开工 |

## 详细材料

- [施工计划：AI 提示词游戏开发规范页与经验沉淀闭环](../施工计划：AI提示词游戏开发规范页与经验沉淀闭环.md)
- [步骤 15 总览](../README.md)
