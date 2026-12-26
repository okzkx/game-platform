---
schema: agy-steps/v1
kind: segment
id: "10.3"
step: 10
title: 四视效极客调试台、轻声景与 SDK 闭环
status: planned
status_label: 待开工
summary: 实现 4 种图形学可视化渲染模式与 4 个快捷检视机位、踩踏转速滑块与实时 FPS 的毛玻璃调试胶囊，补齐克制可选微交互音效、`cover.svg`/`README.md`/`design.json` 与 `GP_GAME_SDK v1` 后台停绘零空耗闭环
---

# 10.3 四视效极客调试台、轻声景与 SDK 闭环

> 状态：**⬜ 待开工**（2026-12-26 已立案）｜ 上级：[步骤 10：纯着色器鹈鹕（PelicanSdf）](../README.md)

## 计划

实现 4 种图形学可视化渲染模式与 4 个快捷检视机位、踩踏转速滑块与实时 FPS 的毛玻璃调试胶囊，补齐克制可选微交互音效、`cover.svg`/`README.md`/`design.json` 与 `GP_GAME_SDK v1` 后台停绘零空耗闭环。

### 打算怎么做

1. **小步 `10.3.1`**：在着色器与右下角毛玻璃胶囊落地 4 种渲染视图（`Final` / `Normals` / `SDF Isolines` / `Step Heatmap`）、4 快捷机位（`3/4 经典角` / `正右侧基准角` / `脚踏特写` / `鸟喙特写`）、实时 FPS、`Space` 暂停与踩踏转速滑块，并适配平台三主题对比度。
2. **小步 `10.3.2`**：补齐克制默认静音 + 可选轻交互微音效（切视图点击音与可选轻柔链条/海风，限幅并联动平台音量）、`cover.svg`、`README.md`、5 块 `design.json` 与 `GP_GAME_SDK v1` 全钩子（`onPause/onResume` 停绘零 GPU 空耗、`saveState/loadState` 与 `reportTelemetry`）。

### 明确不碰什么

- 正式 Carbon 与 Claude Opus 5.5 双审核修复归 `10.4`。

## 结果

尚未开工（2026-12-26 已立案）。

## 任务与记录

| 编号 | 打算做什么 | 结果 |
|---|---|---|
| 10.3.1 | 在着色器与右下角毛玻璃胶囊落地 4 种渲染视图（`Final` / `Normals` / `SDF Isolines` / `Step Heatmap`）、4 快捷机位（`3/4 经典角` / `正右侧基准角` / `脚踏特写` / `鸟喙特写`）、实时 FPS、`Space` 暂停与踩踏转速滑块，并适配平台三主题对比度 | 尚未开工 |
| 10.3.2 | 补齐克制默认静音 + 可选轻交互微音效（切视图点击音与可选轻柔链条/海风，限幅并联动平台音量）、`cover.svg`、`README.md`、5 块 `design.json` 与 `GP_GAME_SDK v1` 全钩子（`onPause/onResume` 停绘零 GPU 空耗、`saveState/loadState` 与 `reportTelemetry`） | 尚未开工 |

## 详细材料

- [施工计划：纯着色器鹈鹕 WebGL2 光线步进开发与双总监审验](../施工计划：纯着色器鹈鹕WebGL2光线步进开发与双总监审验.md)
- [步骤 10 总览](../README.md)
