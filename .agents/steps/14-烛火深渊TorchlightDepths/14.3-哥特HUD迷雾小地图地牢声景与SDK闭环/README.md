---
schema: agy-steps/v1
kind: segment
id: "14.3"
step: 14
title: 哥特 HUD、迷雾小地图、地牢声景与 SDK 闭环
status: completed
status_label: 收官
summary: 补齐暗黑哥特金边 HUD（≥40px 留白、暂停态刷新、`412×844` 窄屏适配、像素风战争迷雾小地图与 AI 不阻塞三选一浮卡）、地牢声景、启动 PSO 预热、响应式 `cover.svg`、`designOriginId` 零分裂合体与 SDK 闭环
---

# 14.3 哥特 HUD、迷雾小地图、地牢声景与 SDK 闭环

> 状态：**✅ 收官（2026-12-27 完成）** ｜ 上级：[步骤 14：烛火深渊（Torchlight Depths）](../README.md)

## 计划

补齐暗黑哥特金边 HUD（≥40px 留白、暂停态刷新、`412×844` 窄屏适配、像素风战争迷雾小地图与 AI 不阻塞三选一浮卡）、地牢声景、启动 PSO 预热、响应式 `cover.svg`、`designOriginId` 零分裂合体与 SDK 闭环。

### 打算怎么做

1. **小步 `14.3.1`**：实现开屏 0 阻塞即实况的暗黑哥特金边 HUD（四角距中央战斗区留 `≥40px` 安全留白）：左上红心血条/左低右高蓝金耐力/火把爆燃冷却/药水数，顶部 `DEPTH`/击杀/金币与呼吸态 `✦ AUTO-PLAY · 按任意键接管` / `⚔ MANUAL CONTROL` 胶囊，右上实时战争迷雾像素小地图与快捷图标，及三选一强化浮卡（`1/2/3` 快选、AI 模式短停自动决策不阻塞演示）；支持**暂停态**切三主题/音效刷新与 `412×844` 窄屏底部触控键零裁切。
2. **小步 `14.3.2`**：合成 WebAudio 地牢声景（持续火把噼啪与空旷石室幽风底噪、铁剑挥风与击骨咔嚓、史莱姆黏液噗叽、翻滚踏石、地刺预警摩擦、火盆燃起、宝箱金色竖琴和弦与下潜低沉石门回响 + `DynamicsCompressorNode` 限幅）；补齐启动一次性 PSO 预热（3 怪物/剑气/爆燃环/紫球/传送光柱）、自适应 DPR、`pagehide` 全释放、响应式 `cover.svg`（`viewBox="0 0 800 500"` 禁固定 px）、`README.md`、完整 `00+01~05` `design.json`、`game.json`（含 `"designOriginId": "design_aadbd5d2a240cd91"`）与 `GP_GAME_SDK v1` 全钩子。

### 明确不碰什么

- 正式 Carbon 六维审核与 Claude Opus 5.5 八视角审图归 `14.4`。

## 结果

已完成暗黑哥特金边 HUD（`style.css` + `gothicHud.js`，支持 `dark` / `light` / `warm_beige` 三主题、暂停态刷新、16 槽浮动伤害数字池、战争迷雾像素小地图、AI 不阻塞三选一浮卡与 `412×844` 窄屏触控操纵带）、零外部音频 WebAudio 地牢声景（`dungeonAudio.js` + `DynamicsCompressorNode` 限幅）、8 视角自动化验图钩子（`autotestHook.js`）、主入口编排（`game.js`，含全父链 PSO 预热、`GP_GAME_SDK v1` 闭环与 `pagehide` 全释放）、响应式 `cover.svg`（仅 `viewBox="0 0 800 500"` 无固定宽高）、`game.json`（含 `designOriginId: design_aadbd5d2a240cd91`）、完整 5 块 `design.json` 与 `README.md`。全部 11 份 JS 语法、`JSON`/`SVG` 规则与 `npm run check:arch` 全部通过。

## 任务与记录

| 编号 | 打算做什么 | 结果 |
|---|---|---|
| 14.3.1 | 实现开屏 0 阻塞即实况的暗黑哥特金边 HUD（四角距中央战斗区留 `≥40px` 安全留白）：左上红心血条/左低右高蓝金耐力/火把爆燃冷却/药水数，顶部 `DEPTH`/击杀/金币与呼吸态 `✦ AUTO-PLAY · 按任意键接管` / `⚔ MANUAL CONTROL` 胶囊，右上实时战争迷雾像素小地图与快捷图标，及三选一强化浮卡（`1/2/3` 快选、AI 模式短停自动决策不阻塞演示）；支持**暂停态**切三主题/音效刷新与 `412×844` 窄屏底部触控键零裁切。 | 已完成（`8dfa6ea`）：落地 `style.css` 与 `src/gothicHud.js`，包含双线金边尖拱花饰、三主题 >=4.5:1 色板、像素战争迷雾小地图、16 槽浮动伤害字池、三选一浮卡与 412×844 底部触控摇杆按键。 |
| 14.3.2 | 合成 WebAudio 地牢声景（持续火把噼啪与空旷石室幽风底噪、铁剑挥风与击骨咔嚓、史莱姆黏液噗叽、翻滚踏石、地刺预警摩擦、火盆燃起、宝箱金色竖琴和弦与下潜低沉石门回响 + `DynamicsCompressorNode` 限幅）；补齐启动一次性 PSO 预热（3 怪物/剑气/爆燃环/紫球/传送光柱）、自适应 DPR、`pagehide` 全释放、响应式 `cover.svg`（`viewBox="0 0 800 500"` 禁固定 px）、`README.md`、完整 `00+01~05` `design.json`、`game.json`（含 `"designOriginId": "design_aadbd5d2a240cd91"`）与 `GP_GAME_SDK v1` 全钩子。 | 已完成（`1e7715d`）：落地 `dungeonAudio.js`、`autotestHook.js`、`game.js`、`game.json`、`design.json`、`cover.svg` 与 `README.md`，通过全量 `node --check`、响应式 SVG 校验与 `npm run check:arch`。 |

## 详细材料

- [施工计划：烛火深渊暗黑肉鸽地牢开发与双总监审验](../施工计划：烛火深渊暗黑肉鸽地牢开发与双总监审验.md)
- [步骤 14 总览](../README.md)
- [AI 游戏提示词开发规范 v1.0（8 章 32 条）](../../../../docs/ai-game-prompt-spec.md)
