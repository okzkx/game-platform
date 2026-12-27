---
schema: agy-steps/v1
kind: segment
id: "16.3"
step: 16
title: 赛博全息 HUD、合成波声景、PSO 与 SDK 闭环
status: completed
status_label: 收官
summary: 打造开屏零阻塞机库与四角留白赛博全息 HUD（含暂停态刷新与窄屏手势）、128 BPM 动态 Synthwave 声景、启动 PSO 预热、响应式 cover.svg、2.0.0 元数据与 GP_GAME_SDK v1 全闭环
---

# 16.3 赛博全息 HUD、合成波声景、PSO 与 SDK 闭环

> 状态：**✅ 收官**（2026-12-27）｜ 上级：[步骤 16：霓虹轨道冲刺次世代重制（Neon Orbit Runner V2）](../README.md)

## 计划

把 `16.2` 跑通的核心玩法包装成具备完整视听质感、窄屏兼容与平台深集成的准成品：补全全息 HUD、128 BPM 动态电音声景、启动 PSO 预热、`pagehide` 显存清理、响应式封面与 `GP_GAME_SDK v1` 全部钩子，为 `16.4` 双总监终审提供完整交付包。

### 打算怎么做

1. **小步 `16.3.1`**：打造开屏零黑屏悬浮 3 机库栏与局内四角赛博全息 HUD（距中央磁轨留 `≥40px` 呼吸带，覆盖得分/连击/空域、左低右高过载槽、航速里程、护盾/磁吸倒计时、擦身/砸地轻弹字与结算浮卡），支持暂停定格期间三主题与音量即时刷新，并落地 `412×844` 窄屏滑控/过载触控条零溢出。
2. **小步 `16.3.2`**：合成全离线 128 BPM 动态 Synthwave 律动与涡轮/擦身/砸地/拾晶/破盾 SFX（挂 `DynamicsCompressorNode` 限幅）；补齐启动一次性 PSO 预热、自适应 DPR、`pagehide` 全 `dispose()`、响应式 `cover.svg`（`viewBox="0 0 800 500"`）、`game.json`（`version: "2.0.0"`）/`README.md` 与 `GP_GAME_SDK v1` 全闭环（三参 `submitScore`、带版本迁移 `saveState`、`frameMs` 遥测）。

### 明确不碰什么

- 正式 Carbon 六维审核与 Claude Opus 5.5 八视角看图精修留归 `16.4`。

## 结果

本段已全部完成验收并收官（`c5a309a`、`fe0933b`）：

- **赛博全息 HUD 与窄屏触控**：落地 `index.html`、`style.css`、`src/hudController.js`，实现开屏零黑屏悬浮三机库、四角 `≥40px` 呼吸带全息 HUD（DOM 全缓存脏值更新）、三主题联动、暂停轻提示与 `412×844` 窄屏底部五键触控条及画布滑动手势。
- **动态 Synthwave 声景、PSO 与 SDK 闭环**：落地 `src/audioEngine.js`（128 BPM 贝斯/琶音/鼓组 + 扫频涡轮 + 全套 SFX + `DynamicsCompressorNode`）、`game.js`（首帧前一次性 PSO 预热、`GP_GAME_SDK v1` 全闭环、暂停态三主题单帧重绘与 `pagehide` 全释放）、`src/debugHook.js`（8 视角确定性验收挂钩）、响应式 `cover.svg`（`viewBox="0 0 800 500"`）、`game.json`（`2.0.0` 保留原 ID）与 `README.md`。
- **验收通过**：全部 JS 模块 `node --check`、`game.json`/`cover.svg` 规范断言、`npm run check:arch` 与 `cargo test --lib builtin_sync`（2/2）全绿。

## 任务与记录

| 编号 | 打算做什么 | 结果 |
|---|---|---|
| 16.3.1 | 实现开屏悬浮 3 机库与四角留白赛博全息 HUD、暂停态三主题即时刷新、结算对比卡与 `412×844` 窄屏触控滑控零裁切 | 已落地 `index.html`/`style.css`/`src/hudController.js` 并通过语法与架构红线检查（`c5a309a`） |
| 16.3.2 | 合成 128 BPM 动态 Synthwave 与涡轮动作声景（带限幅），补齐启动 PSO 预热、`pagehide` 全释放、响应式 `cover.svg`、`game.json`（`2.0.0`）/`README.md` 与 SDK 全闭环 | 已落地 `audioEngine.js`/`debugHook.js`/`game.js`/`cover.svg`/`game.json`/`README.md`，`builtin_sync` 2/2 全绿（`fe0933b`） |

## 详细材料

- [施工计划：霓虹轨道冲刺次世代重制与双总监审验](../施工计划：霓虹轨道冲刺次世代重制与双总监审验.md)
- [次世代设计提示词：霓虹轨道冲刺 V2 规范](../次世代设计提示词：霓虹轨道冲刺V2规范.md)
- [步骤 16 总览](../README.md)
