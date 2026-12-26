---
schema: agy-steps/v1
kind: segment
id: "7.4"
step: 7
title: 双总监审核修复与双宿真机终验
status: planned
status_label: 待开工
summary: 在隔离环境中实跑采集多视角成图与动态连拍，完整跑通 Carbon 五维代码审核与 Claude Opus 5.5 六维看图审核修复闭环，并完成全仓门禁、双宿构建与真机终验
---

# 7.4 双总监审核修复与双宿真机终验

> 状态：**⬜ 待开工**（2026-12-26 已立案）｜ 上级：[步骤 7：果冻海屿（Island Jelly）](../README.md)

## 计划

在隔离环境中实跑采集多视角成图与动态连拍，完整跑通 Carbon 五维代码审核与 Claude Opus 5.5 六维看图审核修复闭环，并完成全仓门禁、双宿构建与真机终验。

### 打算怎么做

1. **小步 `7.4.1`**：隔离 `--state-dir` 实跑采集至少 3 张真机运行成图（暖纸画廊首屏、揉捏/波纹 ≥1.5s 双帧连拍、深夜蓝眼泪与封面预览），执行 `Gemini Carbon (High)` `/code-review` 五维审核、自动修复并完成必要收口复审。
2. **小步 `7.4.2`**：执行 `Claude Opus 5.5` `/art-review` 六维看图审核与光影/材质/折射调优并重新截屏复审；跑通 `node --check`、`check:arch`、`cargo clippy`、`cargo test`、`scripts/build-release.ps1` 及独立桌面版真机终验。

### 明确不碰什么

- 绝不无图盲审美术或静默替换 Carbon 模型；不修改其余 7 款未开工游戏目录。

## 结果

尚未开工（2026-12-26 已立案）。

## 任务与记录

| 编号 | 打算做什么 | 结果 |
|---|---|---|
| 7.4.1 | 隔离 `--state-dir` 实跑采集至少 3 张真机运行成图（暖纸画廊首屏、揉捏/波纹 ≥1.5s 双帧连拍、深夜蓝眼泪与封面预览），执行 `Gemini Carbon (High)` `/code-review` 五维审核、自动修复并完成必要收口复审 | 尚未开工 |
| 7.4.2 | 执行 `Claude Opus 5.5` `/art-review` 六维看图审核与光影/材质/折射调优并重新截屏复审；跑通 `node --check`、`check:arch`、`cargo clippy`、`cargo test`、`scripts/build-release.ps1` 及独立桌面版真机终验 | 尚未开工 |

## 详细材料

- [施工计划：果冻海屿 3D 微缩沙盒开发与双总监审验](../施工计划：果冻海屿3D微缩沙盒开发与双总监审验.md)
- [步骤 7 总览](../README.md)
