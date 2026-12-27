---
schema: agy-steps/v1
kind: segment
id: "17.3"
step: 17
title: 星际光学 HUD、晶体声景、PSO 与 SDK 闭环
status: completed
status_label: 收官
summary: 打造开屏零阻塞光学精密 HUD（含 Boss 血条、多道具倒计时、暂停态刷新与窄屏滑控）、五声音阶晶体木琴声景、启动 PSO 预热、响应式 cover.svg、2.0.0 元数据与 SDK 全闭环
---

# 17.3 星际光学 HUD、晶体声景、PSO 与 SDK 闭环

> 状态：**✅ 收官**（2026-12-27）｜ 上级：[步骤 17：星际棱镜弹球次世代重制（Prism Breaker 3D V2）](../README.md)

## 计划

把 `17.2` 跑通的星际弹球内核包装为完整可交付准成品：补全精密光学 HUD、五声音阶玻璃木琴声景、启动 PSO 预热、`pagehide` 显存释放、响应式 `cover.svg` 与 `GP_GAME_SDK v1` 全部钩子，为 `17.4` 终审做好准备。

### 打算怎么做

1. **小步 `17.3.1`**：打造开屏零黑屏悬浮标语与四角光学 HUD（距球台外缘留 `≥40px` 呼吸带，覆盖分数/连击、波次与 Boss 双层血条、护盾生命晶格、多道具倒计时条、猛击充能环与战报结算卡）；支持暂停定格期间三主题与音量即时刷新，及 `412×844` 窄屏完整球台与底滑控/猛击键零裁切。
2. **小步 `17.3.2`**：合成全离线 WebAudio 晶体折射五声交响、机关/猛击/激光/Boss 解体音效与轻量电子星际底拍（挂 `DynamicsCompressorNode` 限幅与同帧连撞节流）；补齐启动一次性 PSO 预热、自适应 DPR、`pagehide` 全 `dispose()`、响应式 `cover.svg`（`viewBox="0 0 800 500"`）、`game.json`（`version: "2.0.0"`）/`README.md` 与 `GP_GAME_SDK v1` 全闭环。

### 明确不碰什么

- 正式 Carbon 六维审核与 Claude Opus 5.5 八视角审图留归 `17.4`。

## 结果

本段全部 2 个小步均已落地并通过语法、架构零耦合与 Rust 内置游戏同步单测：已完整交付开屏零阻塞四角精密光学 HUD、Boss 四段护盾+核心双层血条、窄屏 `412×844` 触控滑动槽、五声音阶玻璃木琴并发限幅声景、启动 PSO 预热主循环、`window.__PB_DEBUG__` 八视角调试挂钩、响应式 `viewBox="0 0 800 500"` `cover.svg`、`game.json`（`v2.0.0` 保留原 ID）与 `GP_GAME_SDK v1` 全闭环。

## 任务与记录

| 编号 | 打算做什么 | 结果 |
|---|---|---|
| 17.3.1 | 实现开屏零阻塞光学 HUD、Boss 双层血条、多道具倒计时、暂停态刷新、战报结算与 `412×844` 窄屏触控零溢出 | ✅ 完成（`f9715fc`）：完成 `index.html`、`style.css` 与 `src/hudController.js`（DOM 脏值缓存、按钮/滑槽防误触隔离、三主题适配与窄屏触控栏） |
| 17.3.2 | 合成五声音阶晶体声景与并发限幅链路，补齐启动 PSO 预热、`pagehide` 全释放、响应式 `cover.svg`、`game.json`（`2.0.0`）/`README.md` 与 SDK 全闭环 | ✅ 完成（`6e8892d`）：完成 `audioEngine.js`、`debugHook.js`、`game.js`、9 层光学 `cover.svg`、`game.json v2.0.0` 与 `README.md`，通过 `node --check`、`check:arch` 与 `cargo test --lib builtin_sync`（2/2） |

## 详细材料

- [施工计划：星际棱镜弹球次世代重制与双总监审验](../施工计划：星际棱镜弹球次世代重制与双总监审验.md)
- [次世代设计提示词：星际棱镜弹球 V2 规范](../次世代设计提示词：星际棱镜弹球V2规范.md)
- [步骤 17 总览](../README.md)
