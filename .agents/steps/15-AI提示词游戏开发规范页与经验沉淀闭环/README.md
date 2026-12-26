---
schema: agy-steps/v1
kind: step
id: 15
title: AI提示词游戏开发规范页与经验沉淀闭环
milestone: M15
status: completed
status_label: 全段收官
summary: 系统提炼多轮 3D 小游戏实战总结出的 8 章 32 条高质量提示词编写规律与反模式红线，在游戏创意中心新增独立「提示词规范」专页（双宿可用、支持自定义规则原子沉淀与一键复制模板），并同步接入 /game-dev 成为后续 AI 游戏开发的统一规范
updated_at: "2026-12-26"
docs:
  plans:
    - title: 施工计划：AI 提示词游戏开发规范页与经验沉淀闭环
      path: 施工计划：AI提示词游戏开发规范页与经验沉淀闭环.md
---

# 步骤 15：AI 提示词游戏开发规范页与经验沉淀闭环

> 状态：**✅ 全段收官（2026-12-26）** ｜ 对应[执行路线图](../学习目标实现步骤.md)

经过步骤 7《果冻海屿》初版、V1 博物标本版到 V2 原创视觉跃升三代演进与多轮双总监（Carbon + Claude Opus 5.5）严苛审修，我们已经摸清“怎样写提示词，才能稳定产出画面惊艳、高帧率、零穿帮的纯 Web 3D 小游戏”的成体系硬规律。本步骤在 `game-platform · 游戏创意中心` 新增独立的「提示词规范」专页，并同步沉淀纯 Rust/MCP 双宿知识接口与开发规范文档，让后续步骤 8～14 及所有新创意都能直接复用并持续追加经验。

## 计划

### 为什么要做这一步

1. **把多轮踩坑换来的“好看游戏提示词规律”固化成可复用标准**：实测证明，空洞的形容词（“通透、精致、高级”）必然导致 AI 做出薄饼切片、塑料硬壳、高频锡箔噪面与生硬贴片；必须用**量化比例锚点、明确反模式红线清单、精确 Hex 与显示空间/Alpha 不变式、物理光学数值边界、情绪收放节奏与多机位验收基准**才能一次逼近成品级效果。
2. **在平台内给出随时可查、可搜、可一键复制、可持续补充的专属页面**：把分散在步骤文档和会话记忆里的实战经验，收拢到游戏创意中心顶栏直达的暖纸编辑风「提示词规范」专页中，并与「02 提示词工坊」打通跳转；同时允许记录后续开发中新踩的坑与新规律，原子落盘到平台私有目录。
3. **打通“人看 + AI 读”双通道**：通过纯 Rust 核心与 SEP-1865 MCP 工具同时向桌面界面和 AI Agent 暴露同一份规范正文与自定义规则，并同步到 `docs/ai-game-prompt-spec.md` 与 `.agents/skills/game-dev/SKILL.md`，让后续 `/game-dev` 自动按规范生成和审查提示词。

### 总体打算怎么干

1. **`15.1` 纯 Rust 提示词规范知识底座、自定义规则持久化与双宿接口**：在纯 Rust 核心层建立 `PromptGuide` 数据模型、8 章 32 条实战规律内置正本（附正反提示词对照、案例实证、3 套即拷模板与 12 项发稿自检清单）、私有目录 `prompt-guide-custom.json` 原子持久化（含 `.bak` 自愈）及 Markdown 导出器，同步暴露 Tauri 薄命令、SEP-1865 MCP 工具、`docs/ai-game-prompt-spec.md` 与 `.agents/skills/game-dev/SKILL.md`。
2. **`15.2` 游戏创意中心「提示词规范」专页、双宿前端通信与工坊双向联动**：在前端接通 `TauriGameTransport` / `McpGameTransport` / `MockGameTransport`，于顶栏新增「提示词规范」主视图入口（配套 `Ctrl+5`、`Ctrl+K`、快捷键速查与「02 提示词工坊」直达按钮），打造暖纸/深色/羊皮纸三主题一致的阅读、检索、好坏对照、即拷模板、交互自检清单与自定义规则增删改页面，补齐 Vitest 集成测试。
3. **`15.3` 双总监独立审修、全仓门禁、双宿构建与桌面真机终验**：执行 `Gemini Carbon (High)` `/code-review` 代码架构审查与 `Claude Opus 5.5` `/art-review` 多视角真机 UI 审图精修，跑通全部 5 项仓库门禁、双宿增量 Release 构建及 `game-platform.exe` 独立桌面端实机闭环终验。

### 明确不碰什么（红线）

- 严格遵守 `AGENTS.md` 四层解耦红线：纯 Rust 核心 `src/` 严禁引入 `tauri::*`；前端除 `transport.ts` 与 `host/tauriHostBridge.ts` 外严禁导入 `@tauri-apps/*`；`dist-mcp/index.html` 保持零 Tauri 残留。
- 严格遵守零侵入红线：自定义补充规则仅原子写入平台私有目录 `%LOCALAPPDATA%\game-platform\prompt-guide-custom.json`，绝不向用户本地游戏目录写入任何文件。
- 不接入外部云端大模型 API 或联网拉取提示词库，保持 100% 离线可用；不改动既有 5 款内置游戏代码与步骤 8～14 未开工目录。

## 结果

本步骤全部 3 个分段（`15.1`～`15.3`）均已验收收官并汇入 `step/15`（合并提交 `3fca8de`、`2f20bcc`、`148cf38`），双总监独立审核（`Gemini Carbon (High)` 两轮通过、`Claude Opus 5.5 (High)` 四轮零 P0/P1/P2 通过）、全仓 5 项权威门禁、双宿 Release 构建及 `game-platform.exe` 真机三主题高倍缩放与重启持久化终验全绿：

- **`15.1`（已收官）**：纯 Rust 8 章 32 条提示词规范正本、私有目录 `prompt-guide-custom.json`（含 `.bak` 自愈）原子持久化、Tauri/MCP 双宿 4 项接口、`docs/ai-game-prompt-spec.md` 与 `.agents/skills/game-dev/SKILL.md` 规范联动全部落地，`check:arch`、`clippy` 零告警与 31 项 Rust 单测全绿。
- **`15.2`（已收官）**：前端双宿传输、顶栏第 4 主视图「提示词规范」、`Ctrl+5`/`Ctrl+K` 与 `02 提示词工坊` 双向直达、`PromptGuideView`（分章阅读 / 好坏对照 / 12 项发稿自检与 3 套即拷模板 / 自沉淀规则增删改）与 `.gp-root` 三主题样式落地，`tsc`、18 项 Vitest、双 Vite 打包与 `check:arch` 全绿。
- **`15.3`（已收官）**：技术总监 `Gemini Carbon (High)` 两轮六维审修与美术总监 `Claude Opus 5.5 (High)` 四轮看图审修双双通过（0 P0 / 0 P1 / 0 P2），全仓 5 项门禁（19 项 Vitest、31 项 Rust 测试、`clippy` 零告警、`typecheck`、`check:arch`）、双宿增量 Release 构建与 `game-platform.exe` 三主题三档缩放、冷重启 33 条持久化及 `WM_CLOSE` 0.5 秒退出终验全部绿灯（`ffd2278`）。

## 施工顺序

| 段 | 文件夹 | 计划做什么 | 实际结果 | 状态 |
|---|---|---|---|---|
| 15.1 | [15.1-纯Rust提示词规范底座与双宿接口](15.1-纯Rust提示词规范底座与双宿接口/README.md) | 落地纯 Rust 8 章 32 条规范正本模型、自定义规则 `.bak` 原子存储、Markdown 导出、`MainView::PromptGuide`、Tauri/MCP 双宿接口及 `docs/ai-game-prompt-spec.md` + `game-dev` Skill 规范联动 | 已落地纯 Rust 8 章 32 条底座、`.bak` 原子存储、Tauri/MCP 双宿接口与 Skill 同步，31 项 Rust 单测与 `clippy`/`check:arch` 全绿（`86becb6`、`8459f10`） | ✅ 收官 |
| 15.2 | [15.2-提示词规范专页与工坊双向联动](15.2-提示词规范专页与工坊双向联动/README.md) | 接通双宿前端传输，新增顶栏「提示词规范」视图与 `02 提示词工坊` 双向跳转，落地分章阅读、好坏提示词对照、即拷模板、发稿自检清单、自定义规则管理、三主题暖纸样式与 Vitest 单测 | 已落地双宿传输、顶栏专页、三子视图与自沉淀弹窗及工坊双向直达，18 项 Vitest、双 Vite 构建与 `check:arch` 全绿（`6b72262`、`16f226f`） | ✅ 收官 |
| 15.3 | [15.3-双总监审修全仓门禁与双宿真机终验](15.3-双总监审修全仓门禁与双宿真机终验/README.md) | 执行 Carbon 六维代码审修与 Claude Opus 5.5 真机多视角 UI 看图审修，跑通全仓 5 项门禁、双宿增量 Release 构建与独立桌面 `game-platform.exe` 端到端实跑及 `WM_CLOSE` 终验 | Carbon 两轮与 Claude Opus 5.5 四轮双终审通过（零 P0/P1/P2），全仓 5 项门禁、双宿 Release 构建与独立桌面冷重启持久化/`WM_CLOSE` 终验全绿（`ffd2278`） | ✅ 收官 |

## 详细材料

- [施工计划：AI 提示词游戏开发规范页与经验沉淀闭环](施工计划：AI提示词游戏开发规范页与经验沉淀闭环.md)
- [15.1 纯 Rust 提示词规范底座与双宿接口](15.1-纯Rust提示词规范底座与双宿接口/README.md)
- [15.2 提示词规范专页与工坊双向联动](15.2-提示词规范专页与工坊双向联动/README.md)
- [15.3 双总监审修、全仓门禁与双宿真机终验](15.3-双总监审修全仓门禁与双宿真机终验/README.md)
- [游戏提示词双总监驱动开发规范](../../skills/game-dev/SKILL.md)
