---
schema: agy-steps/v1
kind: segment
id: "13.3"
step: 13
title: 直播风遥测、五机位、航天声景与 SDK 闭环
status: completed
status_label: 收官
summary: 落地 SpaceX 直播风遥测 HUD（≥40px 留白、暂停态可切 5 导演机位与跳段刷新、`412×844` 窄屏适配）、随海拔低通衰减航天声场、启动 PSO 预热、响应式 `cover.svg`、`designOriginId` 零分裂合体与 SDK 闭环
---

# 13.3 直播风遥测、五机位、航天声景与 SDK 闭环

> 状态：**✅ 收官**（2026-12-27 完成直播风遥测、五导演机位、海拔衰减声场、PSO 预热与 SDK/合体闭环）｜ 上级：[步骤 13：猎鹰九号发射与回收（Falcon 9 Sim）](../README.md)

## 计划

落地 SpaceX 直播风遥测 HUD（≥40px 留白、暂停态可切 5 导演机位与跳段刷新、`412×844` 窄屏适配）、随海拔低通衰减航天声场、启动 PSO 预热、响应式 `cover.svg`、`designOriginId` 零分裂合体与 SDK 闭环。

### 打算怎么做

1. **小步 `13.3.1`**：构建开屏第一帧即 LC-39A 直播现场的 SpaceX 遥测 HUD（四周距中心箭体留 `≥40px` 呼吸带）：左下双弧实时速度（`km/h`）与高度（`km`）表、过载 `G`/左低右高一二级燃料/俯仰/动压，底部 7 阶段可跳进度条（`IGNITION→LANDING`）与 `T-/T+` 计时器、倍速重发按钮，右上 5 导演机位（`1–5` 键含工程俯瞰地球弧线与一级回收画中画，5 号轨道与遥测严格互斥）及着陆精度结算卡；确保**暂停定格期间**切机位/环视/跳段/切主题仍即时刷新，且 `412×844` 窄屏精简零裁切。
2. **小步 `13.3.2`**：合成 WebAudio 航天声场（低频隆隆火箭白噪+次低音共振随距离与海拔大气密度低通衰减至太空静谧、倒计时哔音、夹具爆破、RCS 氮气“嗤——嗤——”短喷、时间轴跳段滤波器同步无爆音与着陆欢呼和弦 + `DynamicsCompressorNode` 限幅）；补齐启动一次性 PSO 预热、隔帧阴影、自适应 DPR、`pagehide` 全释放、响应式 `cover.svg`（`viewBox="0 0 800 500"` 禁固定 px）、`README.md`、完整 `00+01~05` `design.json`、`game.json`（含 `"designOriginId": "design_bb7fae3d0ca9c0c9"`）与 `GP_GAME_SDK v1` 全钩子。

### 明确不碰什么

- 正式 Carbon 六维审核与 Claude Opus 5.5 八视角审图归 `13.4`。

## 结果

已完成 `13.3.1`（`58d94d1`）与 `13.3.2`（`8bbc595`）：
- 落地 `src/directorCameras.js`（5 导演机位 + 二级 Layer 2 3D 画中画 + 纯自写自由轨道 + Float64 浮动原点）与 `src/telemetryHud.js`（SVG 双弧速度/高度表、G 值/动压/语义燃料条、独立 `pointerId` 捕获的 7 阶段可拖拽时间线、三主题着陆结算卡及 `412×844` 窄屏适配）。
- 落地 `src/spaceAudio.js`（随海拔大气密度低通衰减至太空静谧 + 限幅器 + 跳段 20ms 无爆音同步）、完整 `game.js`（全父链 PSO 预热、暂停态按需刷新、`GP_GAME_SDK v1` 三参 `submitScore`/`frameMs` 遥测/存档与 `pagehide` 全释放）、`src/autotestHook.js`、响应式 `cover.svg`、`game.json`（含 `"designOriginId": "design_bb7fae3d0ca9c0c9"`）、`design.json` 与 `README.md`，语法与 `check:arch` 全绿。

## 任务与记录

| 编号 | 打算做什么 | 结果 |
|---|---|---|
| 13.3.1 | 构建开屏第一帧即 LC-39A 直播现场的 SpaceX 遥测 HUD（四周距中心箭体留 `≥40px` 呼吸带）：左下双弧实时速度（`km/h`）与高度（`km`）表、过载 `G`/左低右高一二级燃料/俯仰/动压，底部 7 阶段可跳进度条（`IGNITION→LANDING`）与 `T-/T+` 计时器、倍速重发按钮，右上 5 导演机位（`1–5` 键含工程俯瞰地球弧线与一级回收画中画，5 号轨道与遥测严格互斥）及着陆精度结算卡；确保**暂停定格期间**切机位/环视/跳段/切主题仍即时刷新，且 `412×844` 窄屏精简零裁切。 | 已完成（`58d94d1`）：5 导演机位（含二级 Layer 2 画中画）与 SpaceX 直播遥测 HUD、拖拽时间线互斥及窄屏折叠布局全部落地。 |
| 13.3.2 | 合成 WebAudio 航天声场（低频隆隆火箭白噪+次低音共振随距离与海拔大气密度低通衰减至太空静谧、倒计时哔音、夹具爆破、RCS 氮气“嗤——嗤——”短喷、时间轴跳段滤波器同步无爆音与着陆欢呼和弦 + `DynamicsCompressorNode` 限幅）；补齐启动一次性 PSO 预热、隔帧阴影、自适应 DPR、`pagehide` 全释放、响应式 `cover.svg`（`viewBox="0 0 800 500"` 禁固定 px）、`README.md`、完整 `00+01~05` `design.json`、`game.json`（含 `"designOriginId": "design_bb7fae3d0ca9c0c9"`）与 `GP_GAME_SDK v1` 全钩子。 | 已完成（`8bbc595`）：海拔低通衰减航天声场、全父链 PSO 预热、8 视角验收挂钩、响应式封面、`designOriginId` 合体配置与 SDK 全钩子落地通过校验。 |

## 详细材料

- [施工计划：猎鹰九号发射与回收航天仿真开发与双总监审验](../施工计划：猎鹰九号发射与回收航天仿真开发与双总监审验.md)
- [步骤 13 总览](../README.md)
- [AI 游戏提示词开发规范 v1.0（8 章 32 条）](../../../../docs/ai-game-prompt-spec.md)
