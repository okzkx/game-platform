---
schema: agy-steps/v1
kind: step
id: 10
title: 纯着色器鹈鹕（PelicanSdf）
milestone: M10
status: planned
status_label: 已立案待开工
summary: 按双总监（Carbon 技术 + Claude Opus 5.5 美术）流程打造零 Three.js、零三角形网格的原生 WebGL2 纯 GLSL 有向距离场光线步进 3D 交互艺术《纯着色器鹈鹕》，落地完整 SDF 原语与着色器内解析 IK、软阴影/AO、四渲染调试模式与双总监审验
updated_at: "2026-12-26"
docs:
  plans:
    - title: 施工计划：纯着色器鹈鹕WebGL2光线步进开发与双总监审验
      path: 施工计划：纯着色器鹈鹕WebGL2光线步进开发与双总监审验.md
---

# 步骤 10：纯着色器鹈鹕（PelicanSdf）

> 状态：**⬜ 已立案待开工（2026-12-26）** ｜ 对应[执行路线图](../学习目标实现步骤.md)

本步骤承接游戏设计构想「纯着色器鹈鹕（PelicanSdf）」（原记录 ID：`design_769e636dc9655c79`），按 `game-dev` 双总监工作流在仓库 `games/pelican-sdf/` 打造一款**禁用 Three.js 与任何三角形网格**的原生 WebGL2（`#version 300 es`）纯数学极限图形学交互艺术：仅绘制一个全屏大三角形，用 Fragment Shader 有向距离场（SDF）光线步进实时雕刻 360° 零穿模骑车鹈鹕、GLSL 内置 2-Bone 解析 IK 踩踏、软半影阴影与 4 种图形学调试视图，并顺手让平台内置测试兼容纯 WebGL2 零外部库作品。

## 计划

### 为什么要做这一步

1. **展示平台「纯 Web 隔离引擎」超越 Three.js 的极限兼容性**：证明 `game-platform` 不仅能丝滑跑 Three.js，同样能零门槛、零依赖、满帧 60 FPS 承载纯原生 WebGL2 Shader 艺术品并无缝对接 `GP_GAME_SDK v1` 暂停/遥测/截图/存档。
2. **与步骤 9 形成「传统网格 3D vs 纯数学 SDF」硬核双子星**：同一经典骑车鹈鹕意象分别用 Three.js 网格与纯 GLSL 有向距离场诠释，玩家可随时切换成片、法线、距离场等高线与步进热力图，360° 拉近细看解析 IK 贴合踏板的数学美感。

### 总体打算怎么干

1. **双总监前置设计、WebGL2 单测兼容与纯 GLSL SDF 光线步进底座（`10.1`）**：并行产出 Carbon《技术设计蓝图》与 Claude Opus 5.5《美术设计指导书》；落地零外部库的原生 WebGL2 全屏三角形渲染器、360° 球坐标轨道缩放相机与完整 GLSL SDF 原语/操作符库（`sdSphere`/`sdCapsule`/`sdTorus`/`sdEllipsoid`/`sdRoundedCone`/`sdBox`/`smin`/`opRot2D`/`opPolarRepeat`），雕刻精密多材质 ID 自行车与有机 `smin` 融合鹈鹕雏形、包围球提前剪枝（128 步上限、`0.0008` 阈值）及滚动海岸栈道平面；同步微调 `src/runtime/builtin_sync.rs` 单测使内置测试兼容非 Three.js 的原生 WebGL2 作品。
2. **着色器内解析 IK、电影级光照/四视效调试台与双总监审验（`10.2`）**：在 GLSL 中补全余弦定理 2-Bone 解析 IK（脚蹼严丝合缝贴合旋转踏板、轮速与栈道线速严格满足 `v = ω * R`）、四面体差分法线、SDF 软半影阴影、5 步快速 AO、材质分层（清漆/橡胶/镀铬/绒羽/喙囊 SSS）与落日大气散射 + ACES；落地右下角毛玻璃调试胶囊（4 种渲染模式 + 4 个快捷机位 + 转速慢放滑块 + 实时 FPS）、`cover.svg`/`README.md` 与 `GP_GAME_SDK v1` 闭环；最后实跑采图并完成 Carbon + Claude Opus 5.5 双审核修复及双宿终验。

### 明确不碰什么（红线）

- **严禁引入 Three.js 或任何第三方 JS/图形库**，严禁构建任何三角形 3D 网格（只允许单个全屏裁剪空间三角形）。
- 绝不在游戏中出现 `@tauri-apps/*` 或 `__TAURI_INTERNALS__`；平台侧仅允许按实核结果最小微调 `src/runtime/builtin_sync.rs` 的一条单测断言，不改动平台业务或主壳 UI。
- 严格保障零 GLSL 编译错误与 60 FPS 流畅步进（开启 `preserveDrawingBuffer: true` 与 `Math.min(dpr, 2)`）。

## 结果

尚未开工（2026-12-26 已立案）。

## 施工顺序

| 段 | 文件夹 | 计划做什么 | 实际结果 | 状态 |
|---|---|---|---|---|
| 10.1 | [10.1-双总监设计与纯GLSL有向距离场光线步进底座](10.1-双总监设计与纯GLSL有向距离场光线步进底座/README.md) | 并行完成 Carbon 技术设计与 Claude Opus 5.5 美术指导；落地零外部库原生 WebGL2 渲染器、360° 轨道相机、全套 GLSL SDF 原语与自行车/鹈鹕数学雕塑底座，并微调内置单测兼容纯 WebGL2 | 尚未开工 | ⬜ 待开工 |
| 10.2 | [10.2-解析IK着色四视效调试台与双总监审验](10.2-解析IK着色四视效调试台与双总监审验/README.md) | 在 GLSL 中补齐 2-Bone 解析 IK、电影级软阴影/AO/SSS 材质光照与 4 种可视化调试模式（成片/法线/等高线/热力图）、4 机位毛玻璃调试台及 SDK 闭环，完成 Carbon + Claude Opus 5.5 双审与真机终验 | 尚未开工 | ⬜ 待开工 |

## 详细材料

- [施工计划：纯着色器鹈鹕 WebGL2 光线步进开发与双总监审验](施工计划：纯着色器鹈鹕WebGL2光线步进开发与双总监审验.md)
- [10.1 双总监设计与纯 GLSL 有向距离场光线步进底座](10.1-双总监设计与纯GLSL有向距离场光线步进底座/README.md)
- [10.2 解析 IK 着色、四视效调试台与双总监审验](10.2-解析IK着色四视效调试台与双总监审验/README.md)
- [游戏提示词双总监驱动开发规范](../../skills/game-dev/SKILL.md)
