---
schema: agy-steps/v1
kind: segment
id: "8.3"
step: 8
title: 选车台、赛事 HUD、赛车声景与 SDK 闭环
status: completed
status_label: 收官
summary: 补齐开屏即高光 3D 选车台与赛事 HUD（≥40px 留白、暂停态刷新、`412×844` 窄屏适配）、多谐波引擎/BGM 声景、启动 PSO 预热、`viewBox="0 0 800 500"` 响应式封面、`designOriginId` 零分裂合体与 SDK 闭环
---

# 8.3 选车台、赛事 HUD、赛车声景与 SDK 闭环

> 状态：**✅ 收官**（2026-12-26）｜ 上级：[步骤 8：超级卡丁车大奖赛（Turbo Kart Rush）](../README.md)

## 计划

补齐开屏即高光 3D 选车台与赛事 HUD（≥40px 留白、暂停态刷新、`412×844` 窄屏适配）、多谐波引擎/BGM 声景、启动 PSO 预热、`viewBox="0 0 800 500"` 响应式封面、`designOriginId` 零分裂合体与 SDK 闭环。

### 打算怎么做

1. **小步 `8.3.1`**：构建开屏第一帧即高光的 AI 演示主标题、双赛道切换与 4 辆卡丁车 3D 旋转选车台（旋镜拖拽与按钮严格互斥、4 维属性条）、发车格倒计时镜头、赛中 HUD（四角留 `≥40px` 呼吸带、左下小地图、顶部道具轮盘、右下弧形速度表/左低右高漂移槽/弹性名次徽章）、8 人彩带冲线榜，并保证暂停定格期间切视角/主题仍实时刷新且 `412×844` 窄屏零裁切。
2. **小步 `8.3.2`**：合成多谐波变速引擎（含闪电变尖）、漂移胎噪与三级升调提示、道具撞击/雷击音效与电子/热带节拍 BGM（FINAL LAP +12% / 无敌星变奏 + `DynamicsCompressorNode` 限幅）；补齐启动一次性 PSO 预热、隔帧阴影、自适应 DPR、`pagehide` 全释放、响应式 `cover.svg`（`viewBox="0 0 800 500"` 禁固定 px）、`README.md`、完整 `00+01~05` `design.json`、`game.json`（含 `"designOriginId": "design_d6576973087d5bcd"`）与 `GP_GAME_SDK v1` 全钩子。

### 明确不碰什么

- 正式 Carbon 六维审核与 Claude Opus 5.5 八视角审图留待 `8.4` 独立执行。

## 结果

已完成选车台、赛事 HUD、赛车动态声景、启动 PSO 预热、响应式封面、`designOriginId` 零分裂合体与 `GP_GAME_SDK v1` 全闭环收官：建成开屏 AI 航拍 + 360° 拖拽选车台与 4 维属性条、3-2-1-GO 交通灯、四角 `≥40px` 留白赛中 HUD（含离线路径缓存小地图与 `412×844` 窄屏触控）、8 人冲线榜与暂停态即时刷新；落地 WebAudio 多谐波引擎（含闪电变尖）、三段升调提示音与 `FINAL LAP +12%`/无敌星变奏 BGM；补齐 `cover.svg`（`viewBox="0 0 800 500"`）、`README.md`、`design.json`、`autotestHook.js` 与 `pagehide` 全释放。`node --check`、`npm run check:arch` 与 Rust `builtin_sync` 单测全部通过。

## 任务与记录

| 编号 | 打算做什么 | 结果 |
|---|---|---|
| 8.3.1 | 构建开屏第一帧即高光的 AI 演示主标题、双赛道切换与 4 辆卡丁车 3D 旋转选车台（旋镜拖拽与按钮严格互斥、4 维属性条）、发车格倒计时镜头、赛中 HUD（四角留 `≥40px` 呼吸带、左下小地图、顶部道具轮盘、右下弧形速度表/左低右高漂移槽/弹性名次徽章）、8 人彩带冲线榜，并保证暂停定格期间切视角/主题仍实时刷新且 `412×844` 窄屏零裁切。 | ✅ 已完成（`53bd0c1`）：落地 `src/raceHud.js` 与完整赛事状态机，无头 Edge 1280×760 选车台与 412×844 窄屏实跑零裁切零报错 |
| 8.3.2 | 合成多谐波变速引擎（含闪电变尖）、漂移胎噪与三级升调提示、道具撞击/雷击音效与电子/热带节拍 BGM（FINAL LAP +12% / 无敌星变奏 + `DynamicsCompressorNode` 限幅）；补齐启动一次性 PSO 预热、隔帧阴影、自适应 DPR、`pagehide` 全释放、响应式 `cover.svg`（`viewBox="0 0 800 500"` 禁固定 px）、`README.md`、完整 `00+01~05` `design.json`、`game.json`（含 `"designOriginId": "design_d6576973087d5bcd"`）与 `GP_GAME_SDK v1` 全钩子。 | ✅ 已完成（`2f2bcb1`）：落地 `src/audioEngine.js`、`src/autotestHook.js`、响应式 `cover.svg`、`README.md`、`design.json` 与 `GP_GAME_SDK v1` 全闭环，Rust `builtin_sync` 自动收录测试全绿 |

## 详细材料

- [施工计划：超级卡丁车大奖赛 3D 竞速开发与双总监审验](../施工计划：超级卡丁车大奖赛3D竞速开发与双总监审验.md)
- [步骤 8 总览](../README.md)
- [AI 游戏提示词开发规范 v1.0（8 章 32 条）](../../../../docs/ai-game-prompt-spec.md)
