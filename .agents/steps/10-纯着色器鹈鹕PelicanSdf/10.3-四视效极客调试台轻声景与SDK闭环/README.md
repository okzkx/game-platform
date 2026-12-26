---
schema: agy-steps/v1
kind: segment
id: "10.3"
step: 10
title: 四视效极客调试台、轻声景与 SDK 闭环
status: planned
status_label: 待开工
summary: 落地 4 渲染视图与 4 快捷机位极客胶囊（≥40px 留白、左慢右快转速滑块、暂停定格期间拖拽与切视图仍实时重绘、`412×844` 窄屏适配）、可选轻声景、响应式 `cover.svg`、`designOriginId` 合体与后台停绘零空耗 SDK 闭环
---

# 10.3 四视效极客调试台、轻声景与 SDK 闭环

> 状态：**⬜ 待开工**（2026-12-26 按步骤 15 提示词规范升级）｜ 上级：[步骤 10：纯着色器鹈鹕（PelicanSdf）](../README.md)

## 计划

落地 4 渲染视图与 4 快捷机位极客胶囊（≥40px 留白、左慢右快转速滑块、暂停定格期间拖拽与切视图仍实时重绘、`412×844` 窄屏适配）、可选轻声景、响应式 `cover.svg`、`designOriginId` 合体与后台停绘零空耗 SDK 闭环。

### 打算怎么做

1. **小步 `10.3.1`**：在着色器与右下角毛玻璃胶囊（距中央雕塑留 `≥40px` 呼吸带且与画布拖拽严格互斥）落地 4 种渲染视图（`Final` / `Normals` / `SDF Isolines` / `Step Heatmap`）、4 快捷机位（`3/4 经典角` / `正右侧基准角` / `脚踏特写` / `鸟喙特写`，平滑可逆）、实时 FPS、`Space` 暂停与左慢/定格 `0×` → 右快 `2.5×` 踩踏转速滑块；确保**暂停定格期间**拖拽 360° 轨道、切视图与切机位仍实时重绘，并适配三主题与 `412×844` 窄屏底部折叠条。
2. **小步 `10.3.2`**：补齐克制默认静音 + 可选轻交互微音效（切视图点击音与轻柔链条/海风 + `DynamicsCompressorNode` 限幅）、`pagehide` 完整释放 VAO/Buffer/Shader/Program/AudioContext、响应式 `cover.svg`（`viewBox="0 0 800 500"` 禁固定 px）、`README.md`、完整 `00+01~05` `design.json`、`game.json`（含 `"designOriginId": "design_769e636dc9655c79"`）与 `GP_GAME_SDK v1` 全钩子（`onPause` 停跑 `rAF` 零 GPU 空耗）。

### 明确不碰什么

- 正式 Carbon 六维审核与 Claude Opus 5.5 八视角审图归 `10.4`。

## 结果

尚未开工（2026-12-26 已按步骤 15 提示词规范升级立案）。

## 任务与记录

| 编号 | 打算做什么 | 结果 |
|---|---|---|
| 10.3.1 | 在着色器与右下角毛玻璃胶囊（距中央雕塑留 `≥40px` 呼吸带且与画布拖拽严格互斥）落地 4 种渲染视图（`Final` / `Normals` / `SDF Isolines` / `Step Heatmap`）、4 快捷机位（`3/4 经典角` / `正右侧基准角` / `脚踏特写` / `鸟喙特写`，平滑可逆）、实时 FPS、`Space` 暂停与左慢/定格 `0×` → 右快 `2.5×` 踩踏转速滑块；确保**暂停定格期间**拖拽 360° 轨道、切视图与切机位仍实时重绘，并适配三主题与 `412×844` 窄屏底部折叠条。 | 尚未开工 |
| 10.3.2 | 补齐克制默认静音 + 可选轻交互微音效（切视图点击音与轻柔链条/海风 + `DynamicsCompressorNode` 限幅）、`pagehide` 完整释放 VAO/Buffer/Shader/Program/AudioContext、响应式 `cover.svg`（`viewBox="0 0 800 500"` 禁固定 px）、`README.md`、完整 `00+01~05` `design.json`、`game.json`（含 `"designOriginId": "design_769e636dc9655c79"`）与 `GP_GAME_SDK v1` 全钩子（`onPause` 停跑 `rAF` 零 GPU 空耗）。 | 尚未开工 |

## 详细材料

- [施工计划：纯着色器鹈鹕 WebGL2 光线步进开发与双总监审验](../施工计划：纯着色器鹈鹕WebGL2光线步进开发与双总监审验.md)
- [步骤 10 总览](../README.md)
- [AI 游戏提示词开发规范 v1.0（8 章 32 条）](../../../../docs/ai-game-prompt-spec.md)
