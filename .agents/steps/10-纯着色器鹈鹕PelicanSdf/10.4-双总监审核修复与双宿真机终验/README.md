---
schema: agy-steps/v1
kind: segment
id: "10.4"
step: 10
title: 双总监审核修复与双宿真机终验
status: planned
status_label: 待开工
summary: 实跑采集 3/4 经典角、脚踏 IK 特写、法线/等高线/热力图调试模式及连拍双帧，完成 Carbon 代码与 GLSL 审核修复、Claude Opus 5.5 看图审美调优与双宿真机终验
---

# 10.4 双总监审核修复与双宿真机终验

> 状态：**⬜ 待开工**（2026-12-26 已立案）｜ 上级：[步骤 10：纯着色器鹈鹕（PelicanSdf）](../README.md)

## 计划

实跑采集 3/4 经典角、脚踏 IK 特写、法线/等高线/热力图调试模式及连拍双帧，完成 Carbon 代码与 GLSL 审核修复、Claude Opus 5.5 看图审美调优与双宿真机终验。

### 打算怎么做

1. **小步 `10.4.1`**：隔离 `--state-dir` 实跑采集 3/4 成片双帧连拍（像素哈希互异）、正侧/脚踏 IK 特写与法线/等高线/热力图调试成图，执行 `Gemini Carbon (High)` `/code-review`（含 GLSL 步进精度与显存安全）审核修复与必要复审。
2. **小步 `10.4.2`**：执行 `Claude Opus 5.5` `/art-review` 六维看图审核与雕塑比例/SSS/夕阳色调调优并复拍复审；跑通全仓门禁、`scripts/build-release.ps1` 与独立桌面版真机终验。

### 明确不碰什么

- 绝不引入任何网格或 Three.js；绝不无图盲审或跳过 Carbon。

## 结果

尚未开工（2026-12-26 已立案）。

## 任务与记录

| 编号 | 打算做什么 | 结果 |
|---|---|---|
| 10.4.1 | 隔离 `--state-dir` 实跑采集 3/4 成片双帧连拍（像素哈希互异）、正侧/脚踏 IK 特写与法线/等高线/热力图调试成图，执行 `Gemini Carbon (High)` `/code-review`（含 GLSL 步进精度与显存安全）审核修复与必要复审 | 尚未开工 |
| 10.4.2 | 执行 `Claude Opus 5.5` `/art-review` 六维看图审核与雕塑比例/SSS/夕阳色调调优并复拍复审；跑通全仓门禁、`scripts/build-release.ps1` 与独立桌面版真机终验 | 尚未开工 |

## 详细材料

- [施工计划：纯着色器鹈鹕 WebGL2 光线步进开发与双总监审验](../施工计划：纯着色器鹈鹕WebGL2光线步进开发与双总监审验.md)
- [步骤 10 总览](../README.md)
