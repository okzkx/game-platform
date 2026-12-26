---
schema: agy-steps/v1
kind: segment
id: "10.3"
step: 10
title: 四视效极客调试台、轻声景与 SDK 闭环
status: completed
status_label: 收官
summary: 已完成 4 视效与 4 快捷机位毛玻璃调试胶囊（暂停定格仍实时重绘、412×844 窄屏折叠）、默认静音可选轻声景、响应式 cover.svg、designOriginId 单项目合体与 GP_GAME_SDK v1 后台停绘闭环
---

# 10.3 四视效极客调试台、轻声景与 SDK 闭环

> 状态：**✅ 收官（2026-12-27 完成）** ｜ 上级：[步骤 10：纯着色器鹈鹕（PelicanSdf）](../README.md)

## 计划

落地 4 渲染视图与 4 快捷机位极客胶囊（≥40px 留白、左慢右快转速滑块、暂停定格期间拖拽与切视图仍实时重绘、`412×844` 窄屏适配）、可选轻声景、响应式 `cover.svg`、`designOriginId` 合体与后台停绘零空耗 SDK 闭环。

### 打算怎么做

1. **小步 `10.3.1`**：在着色器与右下角毛玻璃胶囊（距中央雕塑留 `≥40px` 呼吸带且与画布拖拽严格互斥）落地 4 种渲染视图（`Final` / `Normals` / `SDF Isolines` / `Step Heatmap`）、4 快捷机位（`3/4 经典角` / `正右侧基准角` / `脚踏特写` / `鸟喙特写`，平滑可逆）、实时 FPS、`Space` 暂停与左慢/定格 `0×` → 右快 `2.5×` 踩踏转速滑块；确保**暂停定格期间**拖拽 360° 轨道、切视图与切机位仍实时重绘，并适配三主题与 `412×844` 窄屏底部折叠条。
2. **小步 `10.3.2`**：补齐克制默认静音 + 可选轻交互微音效（切视图点击音与轻柔链条/海风 + `DynamicsCompressorNode` 限幅）、`pagehide` 完整释放 VAO/Buffer/Shader/Program/AudioContext、响应式 `cover.svg`（`viewBox="0 0 800 500"` 禁固定 px）、`README.md`、完整 `00+01~05` `design.json`、`game.json`（含 `"designOriginId": "design_769e636dc9655c79"`）与 `GP_GAME_SDK v1` 全钩子（`onPause` 停跑 `rAF` 零 GPU 空耗）。

### 明确不碰什么

- 正式 Carbon 六维审核与 Claude Opus 5.5 八视角审图归 `10.4`。

## 结果

已完成全部极客调试控制台、克制声景、响应式封面与 `GP_GAME_SDK v1` 平台全闭环：
- 落地 `src/hudController.js`（4 视图、4 机位、左慢/定格 `0×` → 右快 `2.5×` 转速滑块、实时 FPS、三主题清晰对比度与 `412×844` 底部单卡折叠，事件阻断与画布拖拽严格互斥）、`src/soundscape.js`（默认静音 + 首次交互解锁 `AudioContext` + `DynamicsCompressorNode` 限幅 + 切视图点击音与轻柔海风/链条律动）与 `src/autotestHook.js`（`?autotest=1` 8 视角验收挂钩）；
- 完整接入 `GP_GAME_SDK v1`（`onPause` 立即 `cancelAnimationFrame` 零 GPU 空耗并挂起音频、`onResume` / `onRestart` / `onAudioChange` / `onThemeChange` / `saveState` / `reportTelemetry({ drawCalls: 1 })`、放行 `F11`、`pagehide` 销毁全部 WebGL2 与音频资源）；
- 补齐 `game.json`（含 `"designOriginId": "design_769e636dc9655c79"` 与结构化 `controls`）、响应式 `cover.svg`（仅 `viewBox="0 0 800 500" preserveAspectRatio="xMidYMid meet"`）、`README.md` 与 `design.json`，`check:arch` 与 `builtin_sync` 单测全部通过。

## 任务与记录

| 编号 | 打算做什么 | 结果 |
|---|---|---|
| 10.3.1 | 落地 4 渲染视图与 4 快捷机位毛玻璃胶囊、左慢右快转速滑块、暂停定格按需重绘、三主题与 `412×844` 窄屏适配。 | 已在 `hudController.js`、`style.css` 与 `game.js` 完整落地并验证交互互斥与暂停重绘。 |
| 10.3.2 | 补齐默认静音可选轻声景、`pagehide` 显存释放、响应式 `cover.svg`、`README.md`、`design.json`、`game.json`（含 `designOriginId`）与 `GP_GAME_SDK v1` 后台停绘闭环。 | 全部资产、声明文件与 SDK 生命周期闭环落位，`check:arch` 与 `builtin_sync` 单测通过。 |

## 详细材料

- [施工计划：纯着色器鹈鹕 WebGL2 光线步进开发与双总监审验](../施工计划：纯着色器鹈鹕WebGL2光线步进开发与双总监审验.md)
- [步骤 10 总览](../README.md)
- [AI 游戏提示词开发规范 v1.0（8 章 32 条）](../../../../docs/ai-game-prompt-spec.md)
