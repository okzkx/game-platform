---
schema: agy-steps/v1
kind: segment
id: "9.3"
step: 9
title: 明信片 HUD、海岸声景与 SDK 闭环
status: completed
status_label: 收官
summary: 落地温暖海风明信片 HUD（≥40px 留白、暂停态实时刷新、`412×844` 窄屏适配）、WebAudio 海岸与机械声景、启动 PSO 预热、`viewBox="0 0 800 500"` 响应式封面、`designOriginId` 零分裂合体与 SDK 闭环
---

# 9.3 明信片 HUD、海岸声景与 SDK 闭环

> 状态：**✅ 收官**（2026-12-27）｜ 上级：[步骤 9：鹈鹕海岸骑行大冒险（Pelican Pedal）](../README.md)

## 计划

落地温暖海风明信片 HUD（≥40px 留白、暂停态实时刷新、`412×844` 窄屏适配）、WebAudio 海岸与机械声景、启动 PSO 预热、`viewBox="0 0 800 500"` 响应式封面、`designOriginId` 零分裂合体与 SDK 闭环。

### 打算怎么做

1. **小步 `9.3.1`**：实现开屏第一帧即海岸骑行的温暖海风明信片 HUD（距主体留 `≥40px` 安全间距）：左上得分/喉囊 `0/3` 可视化/连击，右上实时 `km/h`、4 机位、左暗右亮语义 4 时段切换与自动驾驶开关，顶部文明绅士金星/海鸥交警浮条，底部按键指引；确保**暂停定格期间**切 4 机位/4 时段/自由 Orbit 环视与三主题仍实时刷新，且 `412×844` 窄屏自动折叠底部条零裁切。
2. **小步 `9.3.2`**：合成 WebAudio 海岸与单车声景（FM 金属双响车铃、滑行后轮飞轮咔哒棘轮、刹车胶皮、接鱼啊呜咕咚打嗝、交警急哨、海浪海鸥 + `DynamicsCompressorNode` 限幅）；补齐启动一次性 PSO 预热、隔帧阴影、自适应 DPR、`pagehide` 全释放、响应式 `cover.svg`（`viewBox="0 0 800 500"` 禁固定 px）、`README.md`、完整 `00+01~05` `design.json`、`game.json`（含 `"designOriginId": "design_610fa4092a445201"`）与 `GP_GAME_SDK v1` 全钩子。

### 明确不碰什么

- 正式 Carbon 六维审核与 Claude Opus 5.5 八视角审图归 `9.4`。

## 结果

已完成温暖海风明信片 HUD（≥40px 主体安全间距、喉囊 `0/3` 银/金鱼槽、左暗右亮 4 时段与 4 机位、暂停定格期间切机位/时段/自由 Orbit 实时刷新、`412×844` 窄屏折叠触控）、纯 WebAudio 海岸与单车声景（FM 双响黄铜铃、轮速同步飞轮棘轮咔哒、接鱼吞咽打嗝、海鸥交警急哨、海浪海鸥与限幅器）、启动 PSO 预热、`pagehide` 全资源释放、响应式 `viewBox="0 0 800 500"` `cover.svg`、`README.md`、`design.json` 与 `GP_GAME_SDK v1` 全闭环，`builtin_sync` 单测全绿。

## 任务与记录

| 编号 | 打算做什么 | 结果 |
|---|---|---|
| 9.3.1 | 实现温暖海风明信片 HUD、暂停态实时刷帧与 `412×844` 窄屏折叠触控条。 | 已落地 `src/postcardHud.js`，脏检查更新零抖动，全部控件带 `data-hud-interactive` 与 Orbit 拖拽严格隔离。 |
| 9.3.2 | 合成 WebAudio 海岸与单车声景，补齐 PSO 预热、全释放、响应式 `cover.svg`、`README.md`、`design.json`、`designOriginId` 与 `GP_GAME_SDK v1` 闭环。 | 已落地 `src/audioEngine.js`、`src/autotestHook.js`、`cover.svg`、`README.md`、`design.json` 及完整 `game.js`，`node --check`、`check:arch` 与 `builtin_sync` 单测全绿。 |

## 详细材料

- [施工计划：鹈鹕海岸骑行大冒险开发与双总监审验](../施工计划：鹈鹕海岸骑行大冒险开发与双总监审验.md)
- [步骤 9 总览](../README.md)
- [AI 游戏提示词开发规范 v1.0（8 章 32 条）](../../../../docs/ai-game-prompt-spec.md)
