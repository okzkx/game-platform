---
schema: agy-steps/v1
kind: segment
id: "15.3"
step: 15
title: 双总监审修全仓门禁与双宿真机终验
status: planned
status_label: 待开工
summary: 执行技术总监 Carbon 六维代码审修与美术总监 Claude Opus 5.5 桌面多视角看图 UI 审修，跑通全仓 5 项门禁、双宿增量 Release 构建与独立桌面端 game-platform.exe 真机全链路终验
---

# 15.3 双总监审修、全仓门禁与双宿真机终验

> 状态：**⬜ 待开工**（2026-12-26 已立案）｜ 上级：[步骤 15：AI 提示词游戏开发规范页与经验沉淀闭环](../README.md)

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

尚未开工（2026-12-26 已立案）。

## 任务与记录

| 编号 | 打算做什么 | 结果 |
|---|---|---|
| 15.3.1 | `Gemini Carbon (High)` 六维代码审修与 `Claude Opus 5.5` 桌面多视角真机 UI 看图审修闭环 | 尚未开工 |
| 15.3.2 | 全仓 5 项权威门禁、双宿增量 Release 构建与独立桌面 `game-platform.exe` 端到端实跑及 `WM_CLOSE` 终验 | 尚未开工 |

## 详细材料

- [施工计划：AI 提示词游戏开发规范页与经验沉淀闭环](../施工计划：AI提示词游戏开发规范页与经验沉淀闭环.md)
- [步骤 15 总览](../README.md)
