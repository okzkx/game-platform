---
schema: agy-steps/v1
kind: segment
id: "16.1"
step: 16
title: 双总监设计与曲轨磁浮渲染超导底座
status: completed
status_label: 收官
summary: 落盘霓虹轨道冲刺 V2 提示词正本至 design.json 并完成双总监前置联合设计，落地微弧磁浮三车道、显示空间 1:1 正圆落日星穹、离线 PMREM + 3～4 级 Alpha 安全 Bloom 与 24+ 部件精雕梭艇
---

# 16.1 双总监设计与曲轨磁浮渲染超导底座

> 状态：**✅ 收官**（2026-12-27）｜ 上级：[步骤 16：霓虹轨道冲刺次世代重制（Neon Orbit Runner V2）](../README.md)

## 计划

把 V2 提示词正本写入 `games/neon-orbit-runner/design.json`，并行完成技术总监与美术总监设计方案，先立稳次世代磁浮跑酷的曲轨渲染管线、1:1 正圆落日星穹与 24+ 部件精雕梭艇底座，为 `16.2` 丰富动作玩法铺路；本段暂不塞入全套障碍波次与合成波 BGM。

### 打算怎么做

1. **小步 `16.1.1`**：经 `game_get_prompt_guide` 复核内置 32 条与 `C01–C08` 规范，将 [次世代设计提示词：霓虹轨道冲刺 V2 规范](../次世代设计提示词：霓虹轨道冲刺V2规范.md) 原样落盘 `games/neon-orbit-runner/design.json`；并行派发 `Gemini Carbon (High)` 与 `Claude Opus 5.5` 产出技术蓝图与美术指导；建好 `games/neon-orbit-runner/src/` 模块骨架、显示空间直出星海与屏幕正圆硬切扫描线落日（`C05`）、离线 `PMREMGenerator` 赛博棚拍盒、3～4 级 Alpha 安全金字塔柔和 Bloom 与常驻三空域光照（零重编译）。
2. **小步 `16.1.2`**：实现微弧俯仰超导磁浮三车道与 `InstancedMesh` 霓虹光拱/轨道巨构剪影（离屏碳纤微反光板面与双侧磁浮导流轨，弯道曲率侧倾对齐 `C01`）；精雕 24+ 部件反重力星际梭艇（3 涂装：冰刃/赤隼/幻影，含透明清漆座舱、可动尾翼、真线性 RGB `FrontSide` 离子尾焰 `C07`、首点铺平防尖刺翼尖流光条带 `C06` 与正面纯菲涅耳保色护盾椭球 `C02`）。

### 明确不碰什么

- 暂不实现 5 类障碍生成、砸地/擦身/6 秒过载玩法循环、全息 HUD 与动态 Synthwave 音频（归 `16.2`、`16.3`）。

## 结果

本段已全部完成验收并收官（`7459dd0`、`f20511c`）：

- **双总监前置联合设计**：V2 提示词正本原样落盘 `games/neon-orbit-runner/design.json`；技术总监 `Gemini Carbon (High)` 输出四层 DAG 架构、CPU/GLSL 预取模同源曲线与 300 波保解蓝图；美术总监 `Claude Opus 5.5 High` 输出三空域精确色板、PMREM 灯盒、常驻 5 光源及 3K 碳纤轨面配方。
- **渲染与 3D 资产底座**：落地 `src/constants.js`、`src/trackMath.js`、`src/renderer.js`、`src/trackAndSky.js`、`src/craftMesh.js`、`src/vfxPool.js`——涵盖离线 PMREM、4 级可分离高斯金字塔 Bloom、显示空间防灰星海与 C05 屏幕 1:1 硬切三环正圆扫描线落日、C07 解预乘与真线性 FrontSide 双离子尾焰、28 部件 3 涂装精雕梭艇（C02 纯菲涅耳护盾）及 C06 首点铺平防尖刺翼尖流光条带。
- **验收通过**：全部 6 个模块 `node --check`、0~100km 曲率内倾同号回归、初代存档升迁与 `npm run check:arch` 全部通过。

## 任务与记录

| 编号 | 打算做什么 | 结果 |
|---|---|---|
| 16.1.1 | 复核规范并落盘 V2 `design.json`，并行产出双总监设计蓝图与美术指导；搭建 `src/` 模块骨架、显示空间 1:1 正圆落日星穹、离线 PMREM、3～4 级 Alpha 安全金字塔 Bloom 与常驻三空域光源 | 已落盘 V2 `design.json` 并完成双总监设计，落地 `constants.js`/`trackMath.js`/`renderer.js` 及同源数学验证通过（`7459dd0`） |
| 16.1.2 | 实现微弧碳纤磁浮三车道与 `InstancedMesh` 霓虹光拱/巨构剪影，精雕 24+ 部件 3 涂装反重力梭艇、真线性 `FrontSide` 尾焰、防尖刺翼尖条带与正面纯菲涅耳护盾 | 已落地 `trackAndSky.js`/`craftMesh.js`/`vfxPool.js`（28 部件 3 涂装梭艇 + 碳纤曲轨 + 零尖刺 VFX 池），语法与架构红线全绿（`f20511c`） |

## 详细材料

- [施工计划：霓虹轨道冲刺次世代重制与双总监审验](../施工计划：霓虹轨道冲刺次世代重制与双总监审验.md)
- [次世代设计提示词：霓虹轨道冲刺 V2 规范](../次世代设计提示词：霓虹轨道冲刺V2规范.md)
- [步骤 16 总览](../README.md)
