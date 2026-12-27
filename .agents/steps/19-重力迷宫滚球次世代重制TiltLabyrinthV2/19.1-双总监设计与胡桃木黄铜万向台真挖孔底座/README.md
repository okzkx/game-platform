---
schema: agy-steps/v1
kind: segment
id: "19.1"
step: 19
title: 双总监设计与胡桃木黄铜万向台、真挖孔底座
status: completed
status_label: 收官
summary: 落盘重力迷宫滚球 V2 提示词正本至 design.json 并完成双总监前置设计，落地联动双轴黄铜旋钮胡桃木万向箱、离屏黑胡桃 PBR 纹理、真挖孔凹陷陷阱井、离线 PMREM 与 3 材质真滚动滚珠底座
---

# 19.1 双总监设计与胡桃木黄铜万向台、真挖孔底座

> 状态：**✅ 收官**（2026-12-27）｜ 上级：[步骤 19：重力迷宫滚球次世代重制（Tilt Labyrinth 3D V2）](../README.md)

## 计划

将 V2 提示词正本落盘 `games/tilt-labyrinth-3d/design.json` 并并行完成双总监联合定稿，先立稳胡桃木 × 黄铜双轴精密万向仪外箱、真挖孔物理陷阱井与高光金属滚珠渲染底座，为 `19.2` 高精度物理与 6 大机械机关铺路。

### 打算怎么做

1. **小步 `19.1.1`**：经 `game_get_prompt_guide` 复核规范，将 [次世代设计提示词：重力迷宫滚球 V2 规范](../次世代设计提示词：重力迷宫滚球V2规范.md) 落盘 `games/tilt-labyrinth-3d/design.json`；并行派发 `Gemini Carbon (High)` 与 `Claude Opus 5.5` 产出技术蓝图与美术指导；建好 `games/tilt-labyrinth-3d/src/` 模块骨架，落地显示空间防灰暖纸/深夜台灯书桌背景、离线 `PMREMGenerator` 书桌棚拍、常驻三主题书桌灯光与隔帧 `PCFSoftShadowMap` 软阴影、以及克制 Alpha 安全 Bloom。
2. **小步 `19.1.2`**：精雕胡桃木燕尾榫外箱、四角拉丝黄铜护片埋头螺丝与**左右两枚随倾角同步旋转的滚花黄铜旋钮**；生成高分辨率黑胡桃/浅橡木年轮、Sobel 法线与粗糙度 PBR 贴图；用 `THREE.Shape` 带 `holes` 实现**真正挖孔立体凹陷陷阱井**（深暗井筒 + 古铜倒角套环，禁表面贴假洞 `R3.1`），并落地 3 材质真滚动滚珠（铬钢/黄铜/黑曜石）与多层反转黄铜翡翠星盘门。

### 明确不碰什么

- 暂不实现完整 6 大机械机关、8 关解谜、气泡水平仪 HUD 与连续滚珠音频（归 `19.2`、`19.3`）。

## 结果

已完成 `19.1` 全部两个小步的 V2 设计规范落盘、双总监前置联合设计与三维渲染工艺底座搭建（`714e2de`、`20cdad2`）：

1. **双总监联合蓝图与显示空间书桌渲染底座（`design.json`、`src/constants.js`、`src/woodPbrTextures.js`、`src/renderer.js`）**：将完整 V2 提示词正本以纯 7 键写入 `games/tilt-labyrinth-3d/design.json`；并行收获技术总监 `Gemini Carbon (High)` 分层/真挖孔/物理蓝图与美术总监 `Claude Opus 5.5 High` 六维工艺美术指导；落地离屏北美黑胡桃与浅橡木年轮/Sobel 法线/粗糙度贴图、拉丝黄铜、48×12 菱形滚花法线、三材质带滚动标记滚珠贴图、`LABYRINTH NO.01` 铭牌、翡翠漩涡与柔接触暗影；落地显示空间三主题防灰书桌终合成、离线台灯棚拍 PMREM、常驻五光源、2048 隔帧软阴影与窄屏竖向安全区自适应相机。
2. **胡桃木万向箱、真挖孔底板与六大机关雕塑（`src/gimbalBoxMesh.js`、`src/levelBuilder.js`）**：精雕黑胡桃燕尾榫外箱（四角 5 枚胡桃/橡木交替榫齿 + 拉丝黄铜 L 型角护片与 8 枚一字埋头螺丝）、右侧/前侧同步 `×8` 滚花黄铜旋钮与内黄铜方管万向悬框、3 材质可切真滚动滚珠及贴板柔影；用 `THREE.Shape + holes` 实现真正挖孔立体橡木底板（严格 `sy = -hz` 对齐与顶盖法线校验）、3 件套古铜套环深暗陷阱井、倒角胡桃挡墙、6 大机械机关雕塑、3 环反转翡翠星盘与切关 `disposeLevel()` 显存隔离池，全部通过 `node --check` 与 `npm run check:arch`。

## 任务与记录

| 编号 | 打算做什么 | 结果 |
|---|---|---|
| 19.1.1 | 复核规范并落盘 V2 `design.json`，并行产出双总监方案；搭建 `src/` 模块骨架、显示空间书桌背景、离线 PMREM、常驻三主题灯光与隔帧软阴影 | 已完成双总监前置联合设计，并落地 `design.json`、`constants.js`、`woodPbrTextures.js`、`renderer.js`（`714e2de`） |
| 19.1.2 | 精雕胡桃木外箱与联动双轴黄铜滚花旋钮、离屏胡桃木 PBR 纹理、真正挖孔凹陷物理陷阱井、3 材质滚珠与翡翠星盘传送门 | 已落地 `gimbalBoxMesh.js` 与 `levelBuilder.js`，通过 `node --check` 与 `check:arch`（`20cdad2`） |

## 详细材料

- [施工计划：重力迷宫滚球次世代重制与双总监审验](../施工计划：重力迷宫滚球次世代重制与双总监审验.md)
- [次世代设计提示词：重力迷宫滚球 V2 规范](../次世代设计提示词：重力迷宫滚球V2规范.md)
- [步骤 19 总览](../README.md)
