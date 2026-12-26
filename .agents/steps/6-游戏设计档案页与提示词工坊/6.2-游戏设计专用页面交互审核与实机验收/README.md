---
schema: agy-steps/v1
kind: segment
id: "6.2"
step: 6
title: 游戏设计专用页面交互审核与实机验收
status: completed
status_label: 收官
summary: 打通前端 Tauri/MCP 双宿设计读写、顶栏与档案页直达入口及「1. 玩法提示词 / 2. 美术资产提示词」专用设计页，完成 Carbon 最高思考等级五维代码审核修复、双宿构建与独立桌面版多视角实机审图验收
---

# 6.2 游戏设计专用页面交互审核与实机验收

> 状态：**✅ 收官**（2026-12-26）｜ 上级：[步骤 6：游戏设计档案页与提示词工坊](../README.md)

## 计划

在 `6.1` 后端接口基础上，实现面向单款游戏的独立「游戏设计」专门页面（清晰分为「1. 玩法提示词」与「2. 美术资产提示词」两块），打通双宿前端传输、全局导航与快捷键，并执行 Carbon 五维深度代码审核修复、全仓门禁、双宿构建与真机多视角审图验收；本段不修改 `app-platform` 仓库，也不在界面塞入两块之外的多余模块。

### 打算怎么做

1. **双宿传输与导航入口打通（`6.2.1`）**：扩展 `ui/src/types.ts`（含 `GameSourceKind = ... | 'design_only'`、`SidebarFilter` 与 `isPlayableGame` 守卫）、`ui/src/transport.ts`（Tauri + Mock）与 `ui/src/mcp/mcpGameTransport.ts`；在顶栏新增「游戏设计」主视图 Tab，在游戏档案页新增「游戏设计」直达按钮；支持点击纯提示词灵感直达设计页并在左侧栏/大厅/管理页/秒搜中优雅区分可玩游戏与纯设计构想；联动 `Ctrl+1/2/3/4`、`Ctrl+K` 与访问历史栈。
2. **专用「游戏设计」页面、灵感新建/后续关联与三主题样式、前端单测（`6.2.2`）**：实现 `GameDesignView`（含声明式双块配置与复用 `PromptSectionCard`），支持「双栏对照 / 专注：玩法 / 专注：美术」切换、编辑与安全 Markdown 预览切换、字数统计、单块/合并一键复制、空态结构化框架填充、防抖自动保存 + `Ctrl+S` 立即保存 + 切游戏防丢落盘；支持随时「+ 新建灵感设计」（无需游戏本体）与纯构想条目后期「关联游戏本体」（原位升级为可玩游戏并保留全部提示词），并在导入弹窗同步增加「记录灵感设计」入口；补齐暖纸/深色/羊皮纸样式与 Vitest 集成/单测。
3. **Carbon 五维审核、全仓构建与真机终验（`6.2.3`）**：派发 `Gemini Carbon (High)` 独立只读子 Agent 执行五维审核并自动修复验证；跑通全部前端/Rust 门禁与双宿 `scripts/build-release.ps1` 构建；以隔离 `--state-dir` 实跑 `target/release/game-platform.exe` 完成暖纸、深色、`130%` 缩放三视角审图与 `WM_CLOSE` 优雅退出验证。

### 明确不碰什么

- 严禁除 `transport.ts` 与 `host/tauriHostBridge.ts` 外的任何前端文件导入 `@tauri-apps/*`，确保 `dist-mcp/index.html` 零 Tauri 残留。
- 纵向滚动区直接子项严格保持 `flex-shrink: 0`，不破坏既有暖纸无边框标题栏与游戏舞台保活行为。

## 结果

分段 `6.2` 已于 2026-12-26 验收通过并收官：
- 打通前端 Tauri / MCP / Mock 三套双宿传输（`game_get_design` / `game_save_design` / `game_create_design_idea` / `game_link_design_source`），并在顶栏、档案页、左侧栏、游戏大厅、管理中心、运行与战绩及 `Ctrl+K` 秒搜 / `Ctrl+1~4` / `Ctrl+S` 快捷键全链路贯通「游戏设计」主视图与 `design_only` 纯灵感构想隔离。
- 交付独立「游戏设计」提示词专页（`ui/src/components/GameDesignView.tsx`），以声明式双块结构呈现「01 玩法提示词」与「02 美术资产提示词」，支持双块同屏/单块专注切换、编辑与 XSS 安全 Markdown 预览、一键单块与合并复制、空态结构化框架填充、防抖自动保存 + `Ctrl+S` + 串行卸载防丢落盘，以及无需游戏本体的「新建灵感」与后期「原位关联游戏本体」。
- 经过 `Gemini Carbon (High)` 独立只读子 Agent 两轮五维深度审核（首轮修复 2×P1、2×P2、1×P3 后收口复审五维全通过、零残余问题）；全仓静态检查、前后端单测（Vitest 6 文件 14/14、Rust 23/23）、双宿 Release 构建（`game-platform.exe` 11.27 MB、`game-platform-mcp.exe` 2.84 MB、`dist-mcp/index.html` 637 KB，二次缓存 4/4 命中）、MCP stdio 实机管道冒烟及独立 `game-platform.exe` 暖纸/深色/`130%` 缩放三视角审图与 `WM_CLOSE` 退出全通过。

## 任务与记录

| 编号 | 打算做什么 | 结果 |
|---|---|---|
| 6.2.1 | 扩展前端类型与 Tauri/MCP/Mock 传输层，打通顶栏「游戏设计」主视图、档案页直达入口、左侧栏联动与 `Ctrl+1~4` / `Ctrl+K` 快捷键 | ✅ 已验收（`3a7bf69`）：前端设计类型、`isPlayableGame` 守卫、双宿 4 项接口、图标与快捷键定义就绪，12/12 前端单测全绿 |
| 6.2.2 | 实现 `GameDesignView` 专用游戏设计页（玩法提示词 + 美术资产提示词双块编辑/预览/复制/框架/自动保存、纯提示词灵感新建与原位关联）、三主题样式与前端测试 | ✅ 已验收（`cfa60d0`）：专用设计页与全视图导航贯通，双宿构建零 Tauri 残留，13/13 前端单测全绿 |
| 6.2.3 | 执行 `Gemini Carbon (High)` 五维代码审核与自动修复复验、全仓门禁、双宿增量构建及 `game-platform.exe` 多视角实机审图验收 | ✅ 已验收（`ccfa5e4`）：落地全部 5 项 Carbon 审核修复并通过收口复审（五维全通过），14/14 前端单测 + 23/23 Rust 单测 + 双宿构建 + 三视角实机审图全绿 |

## 详细材料

- [施工计划：游戏设计档案页与提示词工坊](../施工计划：游戏设计档案页与提示词工坊.md)
- [步骤 6 总览](../README.md)
