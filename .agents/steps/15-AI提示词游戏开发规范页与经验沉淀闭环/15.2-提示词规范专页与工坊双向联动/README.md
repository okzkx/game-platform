---
schema: agy-steps/v1
kind: segment
id: "15.2"
step: 15
title: 提示词规范专页与工坊双向联动
status: completed
status_label: 收官
summary: 接通前端 Tauri/MCP/Mock 三传输实现，在顶栏新增「提示词规范」专页入口并与 02 提示词工坊双向联动，完成分章阅读、好坏提示词对照、即拷模板、发稿自检清单与自定义经验规则管理界面及 Vitest 测试，不做最终 Release 构建
---

# 15.2 提示词规范专页与工坊双向联动

> 状态：**✅ 收官**（2026-12-26 已验收）｜ 上级：[步骤 15：AI 提示词游戏开发规范页与经验沉淀闭环](../README.md)

## 计划

基于 `15.1` 的双宿接口，在游戏创意中心打造一个清晰耐读、真正好用的暖纸编辑风「提示词规范」专页，让写提示词时可以随时检索规律、对照正反写法、一键复制模板、勾选发稿前自检清单，并随时补充新学到的实战规则；同时打通与「02 提示词工坊」的双向跳转。本段不做 Release 打包与双总监终审。

### 打算怎么做

1. **小步 `15.2.1`**：更新 `ui/src/types.ts`、`ui/src/transport.ts`、`ui/src/mcp/mcpGameTransport.ts`（含离线一致回退数据），在 `TopBar.tsx`、`App.tsx`、`shortcuts.ts`、`PaletteModal.tsx` 接入「提示词规范」主视图与 `Ctrl+5` / `Ctrl+K` / `--view=prompt_guide`，并在 `ProjectPromptsTab.tsx` 新增直达「提示词规范」按钮。
2. **小步 `15.2.2`**：落地 `PromptGuideView.tsx`、`PromptRuleModal.tsx` 与 `.gp-root` 三主题暖纸/深色/羊皮纸样式（粘性章节目录、检索筛选、正文/好坏对照/模板与 12 项自检清单三子视图、一键复制、自定义规则增删改），并补齐 Vitest 组件与主壳集成单测。

### 明确不碰什么

- 前端组件严禁直接导入 `@tauri-apps/*`，全部收口在 `transport.ts`；
- MCP 单文件产物 `dist-mcp/index.html` 严禁残留任何 Tauri 符号；
- 纵向滚动容器内直接子项保持 `flex-shrink: 0`，严禁压扁裁切。

## 结果

本段已全部落地并通过前后端类型、单测与双宿单文件构建验收：

- **双宿前端传输与导航联动（`6b72262`）**：在 `ui/src/types.ts`、`ui/src/transport.ts`、`ui/src/mcp/mcpGameTransport.ts` 完成 Tauri/MCP/Mock 三传输接入，顶栏新增第 4 个主视图页签「提示词规范」，同步接入 `Ctrl+5`、`Ctrl+K` 全局检索、`--view=prompt_guide` 启动参数，以及「02 提示词工坊」与「提示词规范」的双向一键直达。
- **暖纸编辑风「提示词规范」专页与自沉淀管理（`16f226f`）**：新增 `PromptGuideView.tsx`、`PromptRuleModal.tsx` 与 `clipboard.ts`，提供「规范正文（左目录+右规则流）」「好坏提示词对照表」「12 项发稿自检清单与 3 套即拷高分模板」三子视图、关键词与板块/级别多维筛选、一键复制单条/整章/反模式红线/完整 AI Markdown 规范，以及自定义规则原子增删改；在 `shell.css` 落地 `.gp-root` 三主题暖纸/深色/羊皮纸样式。
- **验收证据**：`tsc --noEmit` 零报错、`vitest` 8 文件 18/18 通过、`vite build` 与 `vite build:mcp`（`dist-mcp/index.html` 732 KB）均一次通过、`npm run check:arch` 零违规（单文件包零 Tauri 残留）。

## 任务与记录

| 编号 | 打算做什么 | 结果 |
|---|---|---|
| 15.2.1 | 前端模型、Tauri/MCP/Mock 三传输接通、顶栏「提示词规范」主视图、`Ctrl+5`/`Ctrl+K` 快捷键与 `02 提示词工坊` 双向直达入口 | ✅ 完成（`6b72262`）：双宿传输、顶栏入口、快捷键与工坊直达全通，16 项单测与 `tsc` 全绿 |
| 15.2.2 | `PromptGuideView` 与 `PromptRuleModal`（分章阅读/好坏对照/模板与发稿自检清单/自定义规则管理）、暖纸三主题样式及 Vitest 全量单测 | ✅ 完成（`16f226f`）：三子视图专页、自定义规则弹窗与三主题样式落地，18 项 Vitest、双 Vite 构建与 `check:arch` 全绿 |

## 详细材料

- [施工计划：AI 提示词游戏开发规范页与经验沉淀闭环](../施工计划：AI提示词游戏开发规范页与经验沉淀闭环.md)
- [步骤 15 总览](../README.md)
