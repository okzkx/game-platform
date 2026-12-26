---
schema: agy-steps/v1
kind: segment
id: "15.3"
step: 15
title: 双总监审修全仓门禁与双宿真机终验
status: completed
status_label: 收官
summary: 执行技术总监 Carbon 六维代码审修与美术总监 Claude Opus 5.5 桌面多视角看图 UI 审修，跑通全仓 5 项门禁、双宿增量 Release 构建与独立桌面端 game-platform.exe 真机全链路终验
---

# 15.3 双总监审修、全仓门禁与双宿真机终验

> 状态：**✅ 收官（2026-12-26）** ｜ 上级：[步骤 15：AI 提示词游戏开发规范页与经验沉淀闭环](../README.md)

## 计划

对 `15.1`～`15.2` 交付的新页面与双宿能力执行完整的高标准质量收敛闭环：技术总监 `Gemini Carbon (High)` 负责架构与代码六维审查，美术总监 `Claude Opus 5.5` 基于真实桌面端截图审查暖纸/深色/`130%` 缩放视觉质感与版式呼吸感，随后跑通全仓 5 项门禁、双宿增量 Release 构建与 `game-platform.exe` 独立实机端到端验收；严禁无图盲审或静默替换总监模型。

### 打算怎么做

1. **小步 `15.3.1`**：执行 `Gemini Carbon (High)` `/code-review` 审查全部新增与改动源码并落实修复复审；启动真实 `game-platform.exe` 采集暖纸 100%、暖纸 130% 缩放、深色模式、好坏对照视图、模板自检视图与 `02 提示词工坊` 联动多视角高清成图，交由 `Claude Opus 5.5` `/art-review` 看图审修并复验通过。
2. **小步 `15.3.2`**：跑通 `npm run check:arch`、`npm run typecheck`、`npm run test`、`cargo clippy --workspace --all-targets -- -D warnings`、`cargo test --workspace` 与 `scripts/build-release.ps1` 双宿构建，在隔离 `--state-dir` 实跑 `target/release/game-platform.exe` 验证「提示词规范」全功能、自定义规则重启持久化及 `WM_CLOSE` 3 秒内 `ExitCode = 0` 干净退出。

### 明确不碰什么

- 严禁无图盲审 UI 或静默降级替换 Carbon 模型；
- 严禁触碰用户真实 `%LOCALAPPDATA%\game-platform\` 目录或修改步骤 8～14 游戏目录；
- 临时截图与临时验证目录严禁提交入库。

## 结果

本段已全面完成双总监独立审修、全仓 5 项权威门禁、双宿增量 Release 构建与独立桌面端真机全链路终验，全部零遗留缺陷通过（提交 `ffd2278`）：

1. **技术总监 `Gemini Carbon (High)` 两轮六维代码审修闭环通过（零遗留）**：
   - 消除 `storage -> runtime` 反向依赖（将章节白名单、归一化与保留内置 ID 判定下沉至 `src/model/prompt_guide.rs`），补齐 UTF-8 字符长度上限、内置 ID 冲突拦截、标签去重、磁盘加载清洗与 `snake_case` 兼容别名；
   - 补全 `GamePlatformService` 一次性 `pending_launch` 消费机制，打通 MCP `open_game_platform(initialView: "prompt_guide")` 至 `game_bootstrap` 透传，并完善 `game_upsert_prompt_rule.rule` JSON Schema 与 stdio 集成测试；
   - 加固前端 `PromptRuleModal` 顶层焦点、中文输入法组合态 Escape 防误关、保存中关闭保护与标签去重；为 `PromptGuideView` 补齐卸载/并发竞态保护、双删锁、无障碍 `aria-pressed`/`aria-current`、函数式勾选更新与行内代码等宽高亮；修复 `App.tsx` 刷新重置视图问题并清理重复剪贴板工具，同时同步 `.agents/skills/game-dev/SKILL.md` 六维规范。
2. **美术总监 `Claude Opus 5.5 (High)` 四轮看图审修闭环通过（0 P0 / 0 P1 / 0 P2）**：
   - 重构外层滚动 + 吸顶工具栏，消除 `100%` / `130%` / `150%` 三档缩放下横向溢出（`pageOverflowX = 0`、`heroActionsRightOverflow = -17px`）与原生筛选栏滚动条；
   - 将规则卡片标题抽离为独立全宽行，根治 130% 缩放下标题与徽章抢行折断；修正 Hero 专有名词断词与 130% 悬挂竖线；拉齐自检清单两行标题基线并优化踩坑/高分对比主次及三主题（暖纸浅色 / 深色 / 米黄羊皮纸）色彩对比度。
3. **全仓 5 项权威门禁 + 双宿 Release 构建 + 真机闭环终验全绿**：
   - `npm run typecheck` 通过、`npm run test` 8 文件 19/19 通过、`cargo clippy --workspace --all-targets -- -D warnings` 零告警、`cargo test --workspace` 31/31 通过、`npm run check:arch` 通过；
   - `scripts/build-release.ps1` 成功产出 `dist-mcp/index.html`（720 KB，零 Tauri 残留）、`target/release/game-platform-mcp.exe`（3.81 MB）与 `target/release/game-platform.exe`（12.28 MB）；
   - 隔离 `--state-dir` 实跑 `game-platform.exe` 实测三主题 × 三档缩放、发稿自检 4/12（33%）交互、与 `02 提示词工坊` 往返跳转、新增自定义规则冷重启后稳定持久化为 33 条，以及两次 `WM_CLOSE` 分别于 `534ms` / `484ms` 内 `ExitCode = 0` 干净退出。

## 任务与记录

| 编号 | 打算做什么 | 结果 |
|---|---|---|
| 15.3.1 | `Gemini Carbon (High)` 六维代码审修与 `Claude Opus 5.5` 桌面多视角真机 UI 看图审修闭环 | 已完成：Carbon 两轮六维审核通过（0 遗留），Claude Opus 5.5 四轮看图审核通过（0 P0 / 0 P1 / 0 P2），分层加固与三主题高倍缩放排版全部落地（`ffd2278`） |
| 15.3.2 | 全仓 5 项权威门禁、双宿增量 Release 构建与独立桌面 `game-platform.exe` 端到端实跑及 `WM_CLOSE` 终验 | 已完成：`typecheck`、19 项 Vitest、`clippy` 零告警、31 项 Rust 测试、`check:arch`、双宿 Release 构建及独立桌面端冷重启 33 条持久化与 `WM_CLOSE < 0.6s ExitCode=0` 全部实测通过（`ffd2278`） |

## 详细材料

- [施工计划：AI 提示词游戏开发规范页与经验沉淀闭环](../施工计划：AI提示词游戏开发规范页与经验沉淀闭环.md)
- [步骤 15 总览](../README.md)
