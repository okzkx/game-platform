---
schema: agy-steps/v1
kind: segment
id: "10.1"
step: 10
title: 双总监设计与纯GLSL有向距离场光线步进底座
status: planned
status_label: 待开工
summary: 先由 Carbon 与 Claude Opus 5.5 定稿 SDF 数学架构与雕塑比例，再落地零外部库原生 WebGL2 渲染器、360° 轨道相机、全套 GLSL SDF 原语与自行车/鹈鹕基础数学雕塑，并微调内置单测兼容纯 WebGL2，为 10.2 解析 IK 与四视效铺路；本段不做软阴影、调试台与终审
---

# 10.1 双总监设计与纯 GLSL 有向距离场光线步进底座

> 状态：**⬜ 待开工**（2026-12-26 已立案）｜ 上级：[步骤 10：纯着色器鹈鹕（PelicanSdf）](../README.md)

## 计划

先由技术总监 Carbon 与美术总监 Claude Opus 5.5 敲定《纯着色器鹈鹕》的纯 GLSL SDF 数学分层、包围球剪枝预算与 360° 雕塑比例，再搭建零 Three.js、零三角形网格的原生 WebGL2 渲染底座、全向轨道缩放相机与核心车/鸟 SDF 场景，并顺手微调 `src/runtime/builtin_sync.rs` 单测以兼容非 Three.js 内置游戏，为 `10.2` 补齐着色器内解析 IK、电影级光照与四模式调试台铺路；本段不做完整光照和调试胶囊。

### 打算怎么做

1. **双总监设计定稿 + 原生 WebGL2 全屏三角形底座与内置单测兼容（`10.1.1`）**：并行产出 Carbon 技术蓝图与 Claude Opus 5.5 美术指导书；创建 `games/pelican-sdf/` 骨架与 `design.json`，落地原生 WebGL2 `#version 300 es` 单三角形渲染器（开启 `preserveDrawingBuffer: true` 与着色器错误自检）、360° 球坐标轨道缩放相机与键鼠/触控响应；微调 `src/runtime/builtin_sync.rs` 单测使其按引擎区分 Three.js 与纯 WebGL2 断言。
2. **手写完整 GLSL SDF 原语库与自行车/鹈鹕基础雕塑（`10.1.2`）**：实现 `sdSphere`/`sdCapsule`/`sdTorus`/`sdEllipsoid`/`sdRoundedCone`/`sdBox`/`smin`/`opRot2D`/`opPolarRepeat` 与包围球提前剪枝（128 步上限、`0.0008` 阈值），雕刻多材质 ID 自行车（外胎/轮圈/12 旋转辐条/花鼓/钻石车架/弯把车座/曲柄踏板）、`smin` 平滑融合鹈鹕雏形与滚动海岸地面，完成零 GLSL 报错离线实跑冒烟。

### 明确不碰什么

- 严禁引入 Three.js、外网 CDN 或任何三角形网格；除 `src/runtime/builtin_sync.rs` 单测断言外不修改平台业务与前端代码。
- 暂不做着色器内解析 IK 精修、软阴影/AO/SSS、四视效调试台与正式双审（归 `10.2`）。

## 结果

尚未开工（2026-12-26 已立案）。

## 任务与记录

| 编号 | 打算做什么 | 结果 |
|---|---|---|
| 10.1.1 | 并行完成 Carbon 技术设计与 Claude Opus 5.5 美术指导，落地零外部库原生 WebGL2 单三角形渲染器与 360° 轨道相机，并微调 `src/runtime/builtin_sync.rs` 单测兼容原生 WebGL2 | 尚未开工 |
| 10.1.2 | 手写全套 GLSL SDF 原语/操作符与包围球提前剪枝，雕刻精密自行车与有机 `smin` 融合鹈鹕基础数学雕塑并跑通离线零报错渲染 | 尚未开工 |

## 详细材料

- [施工计划：纯着色器鹈鹕 WebGL2 光线步进开发与双总监审验](../施工计划：纯着色器鹈鹕WebGL2光线步进开发与双总监审验.md)
- [步骤 10 总览](../README.md)
