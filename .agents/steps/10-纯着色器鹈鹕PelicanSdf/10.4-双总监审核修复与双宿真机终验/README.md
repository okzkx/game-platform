---
schema: agy-steps/v1
kind: segment
id: "10.4"
step: 10
title: 双总监审核修复与双宿真机终验
status: planned
status_label: 待开工
summary: 隔离实跑采集 8 视角高清成图（3/4 双帧、正侧 IK、脚踏/鸟喙特写与法线/等高线/热力图），完成 Carbon 六维代码与 GLSL 审修、Claude Opus 5.5 看图精修至零 P0/P1/P2、双宿真机终验及新规律沉淀
---

# 10.4 双总监审核修复与双宿真机终验

> 状态：**⬜ 待开工**（2026-12-26 按步骤 15 提示词规范升级）｜ 上级：[步骤 10：纯着色器鹈鹕（PelicanSdf）](../README.md)

## 计划

隔离实跑采集 8 视角高清成图（3/4 双帧、正侧 IK、脚踏/鸟喙特写与法线/等高线/热力图），完成 Carbon 六维代码与 GLSL 审修、Claude Opus 5.5 看图精修至零 P0/P1/P2、双宿真机终验及新规律沉淀。

### 打算怎么做

1. **小步 `10.4.1`**：隔离 `--state-dir` 实跑采集全部 **8 视角高清成图**（1 3/4 成片双帧连拍验像素哈希互异、2 正右侧基准角验 `v = ω*R` 与车架交汇、3 脚踏 IK 特写、4 鸟喙 SSS 特写、5 法线视图、6 SDF 等高线切片、7 步进热力图验包围球剪枝 + 窄屏 `412×844`、8 `400×250` `cover.svg` 缩略图），执行 `Gemini Carbon (High)` `/code-review` **六维审核**（含 GLSL `NaN`/步进精度/显存释放/原创审计）修复与复审。
2. **小步 `10.4.2`**：执行 `Claude Opus 5.5` `/art-review` 六维看图审核与雕塑比例/SSS/双氛围夕阳色调调优并复拍复审至零 P0/P1/P2；跑通全仓 5 项门禁（含 `builtin_sync` 新单测）、`scripts/build-release.ps1` 与独立桌面版 `game-platform.exe` 单项目零分裂及 `WM_CLOSE` 3 秒退出终验；将纯 Shader 经验经 `game_upsert_prompt_rule` 沉淀回平台「提示词规范」（`R8.4`）。

### 明确不碰什么

- 绝不引入任何网格或 Three.js；绝不无图盲审或静默替换 Carbon。

## 结果

尚未开工（2026-12-26 已按步骤 15 提示词规范升级立案）。

## 任务与记录

| 编号 | 打算做什么 | 结果 |
|---|---|---|
| 10.4.1 | 隔离 `--state-dir` 实跑采集全部 **8 视角高清成图**（1 3/4 成片双帧连拍验像素哈希互异、2 正右侧基准角验 `v = ω*R` 与车架交汇、3 脚踏 IK 特写、4 鸟喙 SSS 特写、5 法线视图、6 SDF 等高线切片、7 步进热力图验包围球剪枝 + 窄屏 `412×844`、8 `400×250` `cover.svg` 缩略图），执行 `Gemini Carbon (High)` `/code-review` **六维审核**（含 GLSL `NaN`/步进精度/显存释放/原创审计）修复与复审。 | 尚未开工 |
| 10.4.2 | 执行 `Claude Opus 5.5` `/art-review` 六维看图审核与雕塑比例/SSS/双氛围夕阳色调调优并复拍复审至零 P0/P1/P2；跑通全仓 5 项门禁（含 `builtin_sync` 新单测）、`scripts/build-release.ps1` 与独立桌面版 `game-platform.exe` 单项目零分裂及 `WM_CLOSE` 3 秒退出终验；将纯 Shader 经验经 `game_upsert_prompt_rule` 沉淀回平台「提示词规范」（`R8.4`）。 | 尚未开工 |

## 详细材料

- [施工计划：纯着色器鹈鹕 WebGL2 光线步进开发与双总监审验](../施工计划：纯着色器鹈鹕WebGL2光线步进开发与双总监审验.md)
- [步骤 10 总览](../README.md)
- [AI 游戏提示词开发规范 v1.0（8 章 32 条）](../../../../docs/ai-game-prompt-spec.md)
