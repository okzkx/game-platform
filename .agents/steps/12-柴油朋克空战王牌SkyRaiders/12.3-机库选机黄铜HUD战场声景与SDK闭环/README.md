---
schema: agy-steps/v1
kind: segment
id: "12.3"
step: 12
title: 机库选机、黄铜 HUD、战场声景与 SDK 闭环
status: completed
status_label: 收官
summary: 补齐开屏即高光 3D 机库选机台与黄铜航空仪表 HUD（≥40px 留白、暂停态刷新、`412×844` 窄屏适配）、战场声景、启动 PSO 预热、响应式 `cover.svg`、`designOriginId` 零分裂合体与 SDK 闭环
---

# 12.3 机库选机、黄铜 HUD、战场声景与 SDK 闭环

> 状态：**✅ 收官（2026-12-27）** ｜ 上级：[步骤 12：柴油朋克空战王牌（Sky Raiders）](../README.md)

## 计划

补齐开屏即高光 3D 机库选机台与黄铜航空仪表 HUD（≥40px 留白、暂停态刷新、`412×844` 窄屏适配）、战场声景、启动 PSO 预热、响应式 `cover.svg`、`designOriginId` 零分裂合体与 SDK 闭环。

### 打算怎么做

1. **小步 `12.3.1`**：实现开屏第一帧即高光的黄铜海湾 3D 机库旋转选机台（旋镜与选机按钮严格互斥）、局内复古黄铜仪表 HUD（四角留 `≥40px` 呼吸带不挡准星：动态准星/锁定红框/边缘敌机红箭头、左下空速高度血量、右下机炮过热/左低右高加力能量/飞弹槽、顶部波次分数 Combo `×2–×8` 与 `ACE SHOT! +500`、Boss 大血条与部位计数），支持**暂停定格期间**切主题/机库选机刷新与 `412×844` 窄屏精简触控键零重叠。
2. **小步 `12.3.2`**：合成 WebAudio 战场声景（油门俯冲变频螺旋桨轰鸣、金属机炮、锁敌滴滴与导弹呼啸、Flak 闷雷、层次爆炸与飞艇出场深沉铜管汽笛 + `DynamicsCompressorNode` 限幅）；补齐启动一次性 PSO 预热（3 战机/敌机/Boss 6 破坏态/Flak/爆炸残骸）、隔帧阴影、自适应 DPR、`pagehide` 全释放、响应式 `cover.svg`（`viewBox="0 0 800 500"` 禁固定 px）、`README.md`、完整 `00+01~05` `design.json`、`game.json`（含 `"designOriginId": "design_f477043616faef98"`）与 `GP_GAME_SDK v1` 全钩子。

### 明确不碰什么

- 正式 Carbon 六维审核与 Claude Opus 5.5 八视角审图归 `12.4`。

## 结果

本段已全面完成 3D 机库、黄铜航空 HUD、WebAudio 声景、封面元数据与 SDK 闭环（`6b50678`、`d417634`），全量 `node --check` 与 `npm run check:arch` 通过：
- **机库与黄铜 HUD（`6b50678`）**：完善 `style.css` 与新增 `brassHud.js`，落地三主题黄铜铆钉面板、开屏 3D 机库选机卡片与旋镜严格互斥（`data-hud-interactive`）、四角 `≥40px` 呼吸带局内仪表、实时投影红外锁定框与边缘红箭头、Boss 大血条与 `412×844` 窄屏虚拟摇杆触控键。
- **声景、PSO、封面与 SDK（`d417634`）**：新增 `skyAudio.js`（全套空战合成音效与《利维坦号》深沉铜管汽笛 + `DynamicsCompressorNode` 限幅）、`autotestHook.js`（8 视角只读验收挂钩）、完善 `game.js`（开屏 3D 机库环视、启动 PSO 预热、暂停态刷新、`GP_GAME_SDK v1` 全钩子与 `pagehide` 全释放），并补齐响应式 `cover.svg`、`game.json`（`"designOriginId": "design_f477043616faef98"`）、`design.json` 与 `README.md`。

## 任务与记录

| 编号 | 打算做什么 | 结果 |
|---|---|---|
| 12.3.1 | 落地开屏 3D 机库选机台、局内复古黄铜航空仪表 HUD、Boss 血条与 `412×844` 窄屏触控适配 | 已完善 `style.css` 与新增 `brassHud.js`，语法与架构校验通过（`6b50678`） |
| 12.3.2 | 合成 WebAudio 空战声景，补齐 PSO 预热、8 视角验收挂钩、响应式 `cover.svg`、`game.json`/`design.json`、`README.md` 与 `GP_GAME_SDK v1` | 已落地 `skyAudio.js`、`autotestHook.js`、`game.js`、`cover.svg`、`game.json`、`design.json` 与 `README.md`，语法与架构校验通过（`d417634`） |

## 详细材料

- [施工计划：柴油朋克空战王牌 3D 空战开发与双总监审验](../施工计划：柴油朋克空战王牌3D空战开发与双总监审验.md)
- [步骤 12 总览](../README.md)
- [AI 游戏提示词开发规范 v1.0（8 章 32 条）](../../../../docs/ai-game-prompt-spec.md)
