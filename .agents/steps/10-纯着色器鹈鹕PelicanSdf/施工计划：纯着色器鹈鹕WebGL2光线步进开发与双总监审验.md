# 施工计划：纯着色器鹈鹕 WebGL2 光线步进开发与双总监审验

把游戏设计页里记录的《纯着色器鹈鹕（PelicanSdf）》纯数学图形学构想，按技术总监 Carbon 与美术总监 Claude Opus 5.5 双审闭环，做成零 Three.js、零三角形网格的原生 WebGL2 纯 GLSL 有向距离场光线步进交互艺术；除按实核微调一条内置测试断言以兼容纯 WebGL2 内置作品外，不改动平台业务与前端主壳。

> 状态：**⬜ 已立案待开工（2026-12-26）** ｜ 所属步骤：[步骤 10：纯着色器鹈鹕（PelicanSdf）](README.md) ｜ 对应设计构想 ID：`design_769e636dc9655c79` ｜ 产出目录：`games/pelican-sdf/`

## 一、当前现状核实

1. **提示词正本已就位**：本机 `%LOCALAPPDATA%\game-platform\designs\design_769e636dc9655c79.json` 已明确禁用 Three.js 与任何三角形网格，采用原生 WebGL2 `#version 300 es`、GLSL SDF 原语库、着色器内 2-Bone 解析 IK、软阴影/AO 与 4 种渲染调试模式——属实（出处：`C:\Users\zkx\AppData\Local\game-platform\designs\design_769e636dc9655c79.json`）。
2. **资源路由与元数据天然支持纯 WebGL2**：`src/runtime/asset_server.rs` 仅在入口 HTML 内存注入 `gp-sdk.js` 而不会强行注入 Three.js，且已映射 `.glsl`/`.vert`/`.frag` MIME；`src/runtime/builtin_sync.rs` 第 88-92 行会直接读取 `game.json` 的 `engine` 字段（可设为 `"WebGL2 / GLSL SDF"`）——属实（出处：`src/runtime/asset_server.rs`、`src/runtime/builtin_sync.rs`）。
3. **关键防踩坑发现（已实地核实）**：`src/runtime/builtin_sync.rs` 第 237 行的单元测试 `syncs_builtin_threejs_games_with_cover_readme_and_asset_serving` 目前对所有 `Builtin` 游戏一刀切地断言 `html.contains("/__shared__/three/three.module.min.js")`——属实（出处：`src/runtime/builtin_sync.rs#L229-L239`）。本作品禁止引入 Three.js，因此 `10.1` 落盘 `games/pelican-sdf/` 时，须同步将该条单测微调为“仅对引擎包含 Three.js 的内置游戏断言共享 Three.js 引用，原生 WebGL2 游戏断言 `gp-sdk.js` 注入”，保持 `cargo test --workspace` 全绿。
4. **待施工时实测确认项**：复杂角色+单车多材质 SDF 在 128 步上限与 5 步 AO + 软半影阴影组合下，于 Windows WebView2（ANGLE D3D11）中的编译耗时与 60 FPS 实际帧率（必要时结合局部包围盒/包围球剪枝优化）——**施工时实测确认**。

## 二、分段拆解与验收标准

### 10.1 双总监设计与纯 GLSL 有向距离场光线步进底座

- **一句话目标**：先让技术总监 Carbon 和美术总监 Claude Opus 5.5 敲定纯 GLSL SDF 数学公式、包围球剪枝结构与骑车鹈鹕三维比例，再搭起零外部库原生 WebGL2 全屏三角形渲染器、360° 轨道相机和基础车/鸟 SDF 场景，并顺手让内置单测兼容纯 WebGL2 游戏，为 `10.2` 精修解析 IK、光影材质与四视效调试台打底；本段不做完整光照材质和四模式调试台。
- **交付内容**：
  - `10.1.1`：**双总监联合方案 + 原生 WebGL2 底座与内置单测纯 WebGL2 兼容**——并行产出 Carbon《技术设计蓝图》与 Claude Opus 5.5《美术设计指导书》；创建 `games/pelican-sdf/` 工程骨架（`index.html`、`style.css`、`game.js`、`game.json`、`design.json`），实现零外部库原生 WebGL2 `#version 300 es` 全屏单三角形渲染循环（`{ antialias: false, preserveDrawingBuffer: true }`、`Math.min(dpr, 2)`、完整着色器编译/链接错误可视化自检）、360° 球坐标轨道拖拽与滚轮/双指缩放相机及键盘方向键/`+/-`/`Space` 暂停控制；同步微调 `src/runtime/builtin_sync.rs` 单测断言兼容非 Three.js 内置作品。
  - `10.1.2`：**完整 GLSL SDF 原语库与自行车/鹈鹕基础数学雕塑**——手写 `sdSphere`/`sdCapsule`/`sdTorus`/`sdEllipsoid`/`sdRoundedCone`/`sdBox`/`smin`/`opRot2D`/`opPolarRepeat`，完成包围球提前剪枝（Bounding Sphere Early-Out，128 步上限、`0.0008` 表面阈值），雕刻出双轮（外胎+银圈+`opPolarRepeat` 12 辐条+花鼓）、钻石车架、车把车座、曲柄脚踏，以及 `smin` 有机融合的鹈鹕躯干/脖颈/头颅/长喙/垂坠喉囊/弧形双翼与滚动海岸木栈道平面。
- **过关判定线（草案）**：
  - 零 Three.js 引用、`node --check` 与 `npm run check:arch` 全绿、`cargo test --workspace` 全绿；
  - 实跑零 GLSL 编译错误，360° 拖拽与缩放下骑车鹈鹕与双轮清晰成形无裂面，车轮按 `uTime` 连续前滚。
- **明确不碰什么**：绝不引入 Three.js 或任何三角网格；除 `src/runtime/builtin_sync.rs` 单测断言外不改任何 Rust/前端主壳源码；暂不做软阴影/AO/四视效调试胶囊与双审（归 `10.2`）。

### 10.2 解析 IK 着色、四视效调试台与双总监审验

- **一句话目标**：在 Fragment Shader 中跑通余弦定理 2-Bone 解析 IK 踩踏、电影级软半影阴影/AO/SSS 材质与落日大气散射，补齐 4 种图形学调试模式、4 快捷机位毛玻璃调试台与 `GP_GAME_SDK v1` 闭环，经实跑采图与 Carbon + Claude Opus 5.5 双审修复交付零瑕疵着色器艺术品；本段不额外引入音频或关卡系统。
- **交付内容**：
  - `10.2.1`：**GLSL 解析 IK、电影级光照材质、四视效调试台与 SDK 闭环**——在着色器内完成左右髋→膝→踝→橘红脚蹼 2-Bone 解析 IK（严丝合缝贴合 180° 旋转踏板）与地面无滑动 `v = ω * R` 严格同步；落地四面体差分精确法线、多材质 ID 分层（清漆车架、哑光橡胶胎、镜面镀铬、绒感羽毛、次表面透光 SSS 暖橘喙囊）、主夕阳方向光+天空漫射+地面反弹+菲涅耳轮廓光、SDF 软半影阴影、5 步快速 AO、黄金夕阳大气散射与 ACES + Gamma 校正；实现右下角极简毛玻璃调试胶囊（4 渲染模式：`Final` / `Normals` / `Isolines` / `Step Heatmap`；4 快捷机位：`3/4 经典角`/`正右侧基准角`/`脚踏 IK 特写`/`鸟喙特写`；实时 FPS 与踩踏转速慢放滑块）、`cover.svg`/`README.md` 及 `GP_GAME_SDK v1` 全部钩子（后台暂停立即停 rAF 零 GPU 空耗、视图/转速/机位存档、主题联动 HUD 对比度）。
  - `10.2.2`：**多视角与四视效实跑采图、Carbon + Claude Opus 5.5 双总监审核修复与真机终验**——隔离 `--state-dir` 实跑采集 3/4 成片连拍（双帧像素哈希互异）、脚踏 IK 特写、SDF 等高线/热力图视图与封面图；执行 `/code-review`（Carbon 五维审核 GLSL 数学精度/性能/资源释放与修复复审）与 `/art-review`（Claude Opus 5.5 六维看图审核造型比例/SSS 质感/夕阳氛围与调优复验）；全仓门禁与双宿 Release 构建真机终验通过。
- **过关判定线（草案）**：
  - 360° 任意角度及脚踏 IK 特写慢放零穿模、4 种可视化模式与 4 个机位切换丝滑无报错，稳定 60 FPS；
  - Carbon 终审与 Claude Opus 5.5 看图复审全通过，全仓门禁、真机动态连拍与 `WM_CLOSE` 3 秒内退出全绿。
- **明确不碰什么**：绝不偷偷改用 Three.js 或三角形网格，绝不无图盲审美术或静默替换 Carbon；不改动平台主壳 UI。
