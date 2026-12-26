---
schema: agy-steps/v1
kind: segment
id: "10.1"
step: 10
title: 双总监设计与原生 WebGL2 光线步进底座
status: planned
status_label: 待开工
summary: 先核对步骤 15 提示词规范与 12 项自检清单，由双总监定稿 GLSL 架构；落地零外部库原生 WebGL2 单三角形管线、360° 轨道相机（FOV 38°）、9 项 SDF 原语与 128 步包围球提前剪枝，并最小兼容内置单测
---

# 10.1 双总监设计与原生 WebGL2 光线步进底座

> 状态：**⬜ 待开工**（2026-12-26 按步骤 15 提示词规范升级）｜ 上级：[步骤 10：纯着色器鹈鹕（PelicanSdf）](../README.md)

## 计划

先核对步骤 15 提示词规范与 12 项自检清单，由双总监定稿 GLSL 架构；落地零外部库原生 WebGL2 单三角形管线、360° 轨道相机（FOV 38°）、9 项 SDF 原语与 128 步包围球提前剪枝，并最小兼容内置单测。

### 打算怎么做

1. **小步 `10.1.1`**：经 `game_get_prompt_guide` 拉取最新规范并按 12 项自检复核 `00+01~05` 提示词，并行产出双总监设计方案；建 `games/pelican-sdf/` 骨架（零 Three.js），实现原生 WebGL2 `#version 300 es` 全屏单三角形着色器编译/链接零告警检查器、自适应 DPR（`0.75–1.5` 保 60 FPS）、`FOV = 38°` 360° 拖拽/滚轮/方向键/`+-` 轨道相机（雕塑占画幅宽 `48%–56%` 偏左留白 `≥60%`）；同步最小微调 `src/runtime/builtin_sync.rs` 单测兼容原生 WebGL2 内置作品。
2. **小步 `10.1.2`**：在 Fragment Shader 实现完整 9 项 SDF 原语与操作符库（`sdSphere`/`sdCapsule`/`sdTorus`/`sdEllipsoid`/`sdRoundedCone`/`sdBox`/`smin`/`opRot2D`/`opPolarRepeat`）、最大 128 步与 `0.0008` 阈值 Sphere Tracing、**包围球提前剪枝（Bounding Sphere Early-Out）** 及安全数值钳位（杜绝 `NaN` 像素）。

### 明确不碰什么

- 暂不堆积精细多材质光照、四视效调试面板与双总监终审（归后续段）。

## 结果

尚未开工（2026-12-26 已按步骤 15 提示词规范升级立案）。

## 任务与记录

| 编号 | 打算做什么 | 结果 |
|---|---|---|
| 10.1.1 | 经 `game_get_prompt_guide` 拉取最新规范并按 12 项自检复核 `00+01~05` 提示词，并行产出双总监设计方案；建 `games/pelican-sdf/` 骨架（零 Three.js），实现原生 WebGL2 `#version 300 es` 全屏单三角形着色器编译/链接零告警检查器、自适应 DPR（`0.75–1.5` 保 60 FPS）、`FOV = 38°` 360° 拖拽/滚轮/方向键/`+-` 轨道相机（雕塑占画幅宽 `48%–56%` 偏左留白 `≥60%`）；同步最小微调 `src/runtime/builtin_sync.rs` 单测兼容原生 WebGL2 内置作品。 | 尚未开工 |
| 10.1.2 | 在 Fragment Shader 实现完整 9 项 SDF 原语与操作符库（`sdSphere`/`sdCapsule`/`sdTorus`/`sdEllipsoid`/`sdRoundedCone`/`sdBox`/`smin`/`opRot2D`/`opPolarRepeat`）、最大 128 步与 `0.0008` 阈值 Sphere Tracing、**包围球提前剪枝（Bounding Sphere Early-Out）** 及安全数值钳位（杜绝 `NaN` 像素）。 | 尚未开工 |

## 详细材料

- [施工计划：纯着色器鹈鹕 WebGL2 光线步进开发与双总监审验](../施工计划：纯着色器鹈鹕WebGL2光线步进开发与双总监审验.md)
- [步骤 10 总览](../README.md)
- [AI 游戏提示词开发规范 v1.0（8 章 32 条）](../../../../docs/ai-game-prompt-spec.md)
