---
schema: agy-steps/v1
kind: segment
id: "9.4"
step: 9
title: 双总监审核修复与双宿真机终验
status: completed
status_label: 收官
summary: 完成 8 视角真机截屏、Gemini Carbon 六维代码复审通过、Claude Opus 5.5 看图精修至零 P0/P1/P2 通过、全仓 5 项门禁、独立桌面端零分裂验证及 2 条跨游戏规范沉淀
---

# 9.4 双总监审核修复与双宿真机终验

> 状态：**✅ 收官（2026-12-27 完成）** ｜ 上级：[步骤 9：鹈鹕海岸骑行大冒险（Pelican Pedal）](../README.md)

## 计划

隔离实跑采集 8 视角高清成图（含正侧红辐条双帧与红绿灯撑地特写），完成 Carbon 六维代码审修与 Claude Opus 5.5 看图精修至零 P0/P1/P2、全仓门禁双宿真机终验及新规律沉淀。

### 打算怎么做

1. **小步 `9.4.1`**：隔离 `--state-dir` 实跑采集全部 **8 视角高清成图**（1 追尾黄金落日开屏、2 正侧评测红彩辐条+IK 双帧连拍验无打滑与像素哈希互异、3 红绿灯左倾 `9°` 左脚贴地撑车特写、4 张嘴接飞鱼鼓喉囊瞬间、5 星河夜骑车灯路灯、6 电影低角逆光拍 Verlet 围巾、7 窄屏 `412×844` 折叠 HUD、8 `400×250` `cover.svg` 缩略图），执行 `Gemini Carbon (High)` `/code-review` **六维审核**（含 IK/Verlet 数值稳定、零 GC、显存与原创审计）修复与复审。
2. **小步 `9.4.2`**：执行 `Claude Opus 5.5` `/art-review` 六维看图审核与海岸色板/比例/水体光影调优并复拍复审至零 P0/P1/P2；跑通全仓 5 项门禁、`scripts/build-release.ps1` 与独立桌面版 `game-platform.exe` 单项目零分裂及 `WM_CLOSE` 3 秒退出终验；将新踩坑经验经 `game_upsert_prompt_rule` 沉淀回平台「提示词规范」（`R8.4`）。

### 明确不碰什么

- 绝不无图盲审或静默替换 Carbon；不修改平台主壳与其他游戏。

## 结果

已完成全部 8 视角高清实跑采图、技术总监（`Gemini Carbon (High)`）六维代码审核与复审（结论 `通过`，修复 `game.json` `controls` 结构与 `oakTex.offset.y` 正负号等 2 项 P0 及全量 P1–P3）、美术总监（`Claude Opus 5.5 (High)`）多轮看图精修终审（结论 `✅ 通过`，零 P0/P1/P2：含向前软边车灯光锥、正侧 90° 红辐条双帧对比、56° 大张嘴+暗红口腔+水滴皮囊+弯月柔鳍锦鲤、黑框大眼与双反向 S 弧线飘带围巾、9% 屏宽弯月竖向碎光柱与柔边路灯光斑）、全仓 5 项门禁（`check:arch`、`tsc`、`19/19 vitest`、`cargo clippy -D warnings`、`33/33 cargo test`）、独立桌面版 `game-platform.exe` 隔离真机单项目零分裂合体（`matchedCount: 1`、5 块提示词完整保留、双帧哈希互异、`WM_CLOSE` 84ms `ExitCode=0`）并经 `game_upsert_prompt_rule` 沉淀 2 条跨游戏规律回平台提示词规范。

## 任务与记录

| 编号 | 打算做什么 | 结果 |
|---|---|---|
| 9.4.1 | 隔离 `--state-dir` 实跑采集全部 **8 视角高清成图**，执行 `Gemini Carbon (High)` `/code-review` **六维审核**修复与复审。 | 已完成 8 视角零报错采图与 Carbon 六维复审 `通过`（修复 `game.json` `controls` 与木栈道滚动 UV 方向 2 项 P0、累计接鱼/主题握手/暂停公告板/全树 PSO 预热 2 项 P1 及零 GC/注释/左脚 ZYX 欧拉序）。 |
| 9.4.2 | 执行 `Claude Opus 5.5` `/art-review` 六维看图审核与调优复审至零 P0/P1/P2；跑通全仓 5 项门禁、`build-release`、独立桌面版终验及规范沉淀。 | 已完成 Claude Opus 5.5 终审 `✅ 通过`（零 P0/P1/P2），全仓 5 项门禁全绿，独立桌面版零分裂合体与 `WM_CLOSE` 84ms 退出通过，并经 MCP 沉淀 2 条新规则至自定义提示词规范。 |

## 详细材料

- [施工计划：鹈鹕海岸骑行大冒险开发与双总监审验](../施工计划：鹈鹕海岸骑行大冒险开发与双总监审验.md)
- [步骤 9 总览](../README.md)
- [AI 游戏提示词开发规范 v1.0（8 章 32 条）](../../../../docs/ai-game-prompt-spec.md)
