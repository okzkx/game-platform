# 施工计划：纯着色器鹈鹕 WebGL2 光线步进开发与双总监审验

把游戏设计页里已按 5 块核心提示词查漏补齐的《纯着色器鹈鹕（PelicanSdf）》构想，按技术总监 Carbon 与美术总监 Claude Opus 5.5 双把关及 4 段独立可验节奏，做成仓库内置、100% 离线 60 FPS 可玩的纯 Web 作品；仅最小微调一条内置单测断言以兼容原生 WebGL2，不改平台主壳业务或 UI。

> 状态：**⬜ 已立案待开工（2026-12-26 按四段细化重排）** ｜ 所属步骤：[步骤 10：纯着色器鹈鹕（PelicanSdf）](README.md) ｜ 对应设计构想 ID：`design_769e636dc9655c79` ｜ 产出目录：`games/pelican-sdf/`

## 一、当前现状核实

1. **5 块核心提示词正本已查漏补齐落盘**：本机 `%LOCALAPPDATA%\game-platform\designs\design_769e636dc9655c79.json` 已完整保存「01 玩法提示词 / 02 美术资产提示词 / 03 界面与交互（UI / HUD）/ 04 音频与声景 / 05 技术与平台工程」全部 5 块，并与原版提示词逐项核对零缺漏——属实（出处：`C:\Users\zkx\AppData\Local\game-platform\designs\design_769e636dc9655c79.json`、`步骤 6.4` 核对表）。
2. **平台离线内嵌与自动同步底座已就绪**：在仓库 `games/pelican-sdf/` 下放入规范的 `index.html`、`game.json`、`cover.svg`、`README.md`、5 块 `design.json` 及源码后，`build.rs` 自动收集编译期离线包，`src/runtime/builtin_sync.rs` 自动同步进游戏库并回读 5 块设计种子——属实（出处：`build.rs`、`src/runtime/builtin_sync.rs`、`scripts/build-release.ps1`）。
3. **离线渲染边界与平台约束已核清**：本作品不映射 `three`，直接由原生 WebGL2 上下文（`{ antialias: false, preserveDrawingBuffer: true }`）驱动；因 `src/runtime/builtin_sync.rs` 现有单测对全部内置游戏断言含 `three.module.min.js`，须在 `10.1` 最小放宽该单测使原生 WebGL2 作品改验 `gp-sdk.js`。——属实（出处：`src/runtime/asset_server.rs`、`src/runtime/builtin_sync.rs`）。
4. **纯 Web 架构守护与 SDK 契约**：`scripts/check-arch.mjs` 拦截 `games/**` 任何 Tauri 耦合；入口 HTML 由平台纯内存注入 `/__shared__/sdk/gp-sdk.js` 挂载 `window.GamePlatform`——属实（出处：`scripts/check-arch.mjs`、`shared/gp-sdk.js`）。
5. **与既有纯提示词草稿衔接**：`games/pelican-sdf/` 内置入库并自带完整 5 块 `design.json` 后，清册自动同步出可玩内置卡片，收官时提示用户按需移出旧 `design_769e636dc9655c79` 纯构想重复卡片。
6. **待施工时实测确认项**：128 步 SDF 光线步进叠加四面体法线、软半影阴影与 5 步 AO 在桌面 WebView2 2x DPR 下的实际帧率与包围球剪枝收益——**施工时实测确认**。

## 二、四段拆解与验收标准

### 10.1 双总监设计与原生 WebGL2 光线步进底座

- **一句话目标**：由双总监按 5 块提示词定稿 GLSL 架构，落地零外部库原生 WebGL2 全屏大三角形渲染器、360° 轨道缩放相机、9 项 SDF 原语库与包围球提前剪枝核心循环，并微调内置单测兼容纯 WebGL2。
- **交付内容**：
  - `10.1.1`：按 5 块提示词并行产出双总监设计方案；建 `games/pelican-sdf/` 骨架（零 Three.js），实现原生 WebGL2 `#version 300 es` 全屏单三角形着色器编译/链接检查器、DPR 上限 2 自适应与 360° 拖拽/滚轮/方向键/`+-` 轨道相机；同步最小微调 `src/runtime/builtin_sync.rs` 单测兼容原生 WebGL2 内置作品。
  - `10.1.2`：在 Fragment Shader 实现完整 SDF 原语与操作符库（`sdSphere`/`sdCapsule`/`sdTorus`/`sdEllipsoid`/`sdRoundedCone`/`sdBox`/`smin`/`opRot2D`/`opPolarRepeat`）、最大 128 步与 `0.0008` 阈值 Sphere Tracing 及包围球提前剪枝（Bounding Sphere Early-Out）。
- **过关判定线（草案）**：零 Three.js 与零三角网格、`node --check`、`check:arch` 与 `cargo test --workspace` 全绿；GLSL 零编译报错，360° 拖拽缩放丝滑 60 FPS。
- **明确不碰什么**：暂不堆积精细多材质光照、四视效调试面板与双总监终审（归后续段）。

### 10.2 纯数学车鸟 SDF 雕塑与着色器解析 IK 光照

- **一句话目标**：在 Fragment Shader 内雕刻多材质 ID 自行车与 `smin` 融合鹈鹕、内置余弦定理 2-Bone 解析 IK 踩踏与 `v = ω * R` 滚动海岸平面，并落地四面体法线、SDF 软半影阴影、5 步 AO、喙囊 SSS 与 ACES 色调映射。
- **交付内容**：
  - `10.2.1`：以纯数学 SDF 雕刻前后双轮（橡胶胎/银圈/极坐标 12 根随 `uTime` 滚动辐条/花鼓）、精确交汇钻石车架、车座车把曲柄踏板、`smin` 有机融合鹈鹕（含弹性颤动大喉囊、立体高光眼、扶把双翼）、着色器内余弦定理 2-Bone 解析 IK 腿蹼与 `v = ω * R` 滚动海岸地面。
  - `10.2.2`：实现四面体差分法（Tetrahedron）法线、多材质 ID（清漆/哑光橡胶/抛光镀铬/绒感羽毛/喙囊次表面透光 SSS）、主夕阳光+天空漫反+地面反弹+菲涅耳轮廓光、SDF 软半影阴影、5 步 AO、黄金夕阳大气散射与 ACES + `1/2.2` Gamma。
- **过关判定线（草案）**：从左、右、正、背与脚踏特写 360° 观察车架交汇严丝合缝、脚蹼锁死踏板零穿模、车轮与海岸地面严格满足 `v = ω * R`，软阴影与夕阳色调通透惊艳。
- **明确不碰什么**：暂不做右下角极客调试胶囊、SDK 偏好存档与双总监终审（归 `10.3`、`10.4`）。

### 10.3 四视效极客调试台、轻声景与 SDK 闭环

- **一句话目标**：实现 4 种图形学可视化渲染模式与 4 个快捷检视机位、踩踏转速滑块与实时 FPS 的毛玻璃调试胶囊，补齐克制可选微交互音效、`cover.svg`/`README.md`/`design.json` 与 `GP_GAME_SDK v1` 后台停绘零空耗闭环。
- **交付内容**：
  - `10.3.1`：在着色器与右下角毛玻璃胶囊落地 4 种渲染视图（`Final` / `Normals` / `SDF Isolines` / `Step Heatmap`）、4 快捷机位（`3/4 经典角` / `正右侧基准角` / `脚踏特写` / `鸟喙特写`）、实时 FPS、`Space` 暂停与踩踏转速滑块，并适配平台三主题对比度。
  - `10.3.2`：补齐克制默认静音 + 可选轻交互微音效（切视图点击音与可选轻柔链条/海风，限幅并联动平台音量）、`cover.svg`、`README.md`、5 块 `design.json` 与 `GP_GAME_SDK v1` 全钩子（`onPause/onResume` 停绘零 GPU 空耗、`saveState/loadState` 与 `reportTelemetry`）。
- **过关判定线（草案）**：4 种调试视图与 4 机位丝滑切换，慢放/定格下可清晰逐帧检视 IK 脚踏，后台保活停绘零 GPU 空耗，视图与转速偏好持久化正常。
- **明确不碰什么**：正式 Carbon 与 Claude Opus 5.5 双审核修复归 `10.4`。

### 10.4 双总监审核修复与双宿真机终验

- **一句话目标**：实跑采集 3/4 经典角、脚踏 IK 特写、法线/等高线/热力图调试模式及连拍双帧，完成 Carbon 代码与 GLSL 审核修复、Claude Opus 5.5 看图审美调优与双宿真机终验。
- **交付内容**：
  - `10.4.1`：隔离 `--state-dir` 实跑采集 3/4 成片双帧连拍（像素哈希互异）、正侧/脚踏 IK 特写与法线/等高线/热力图调试成图，执行 `Gemini Carbon (High)` `/code-review`（含 GLSL 步进精度与显存安全）审核修复与必要复审。
  - `10.4.2`：执行 `Claude Opus 5.5` `/art-review` 六维看图审核与雕塑比例/SSS/夕阳色调调优并复拍复审；跑通全仓门禁、`scripts/build-release.ps1` 与独立桌面版真机终验。
- **过关判定线（草案）**：零 Three.js、零 GLSL 编译告警、双总监复审均通过；全仓门禁（含 `builtin_sync` 新单测）、双宿构建与动态连拍全绿、`WM_CLOSE` 3 秒退出。
- **明确不碰什么**：绝不引入任何网格或 Three.js；绝不无图盲审或跳过 Carbon。
