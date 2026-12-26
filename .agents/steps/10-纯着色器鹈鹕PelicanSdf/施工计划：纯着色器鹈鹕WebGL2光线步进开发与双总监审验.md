# 施工计划：纯着色器鹈鹕 WebGL2 光线步进开发与双总监审验

把游戏设计页里已按步骤 15《AI 游戏提示词开发规范 v1.0》（8 章 32 条 + 12/12 发稿自检）全面升级的《纯着色器鹈鹕（PelicanSdf）》构想，按技术总监 `Gemini Carbon (High)` 与美术总监 `Claude Opus 5.5` 双把关及 4 段独立可验节奏，做成仓库内置、100% 离线 60 FPS 可玩的纯 Web 原生 WebGL2 艺术品；仅最小微调一条内置单测断言兼容原生 WebGL2，不改平台主壳业务或 UI。

> 状态：**⬜ 已立案待开工（2026-12-26 按步骤 15 提示词规范全面升级）** ｜ 所属步骤：[步骤 10：纯着色器鹈鹕（PelicanSdf）](README.md) ｜ 对应设计构想 ID：`design_769e636dc9655c79` ｜ 产出目录：`games/pelican-sdf/`

## 一、当前现状核实

1. **`00 创意先行 + 提示词心法 + 01~05 五块提示词` 已按步骤 15 规范升级落盘**：本机 `%LOCALAPPDATA%\game-platform\designs\design_769e636dc9655c79.json` 已通过 MCP `game_save_design` 原子保存完整 7 字段设计正本，全面补齐量化比例/镜头、题材专属视觉反模式红线、精确 Hex 色板与显示空间/Alpha 保护不变式、固定子步/常驻光源/PSO 预热及 8 视角验收矩阵，12/12 发稿自检清零——属实（出处：`C:\Users\zkx\AppData\Local\game-platform\designs\design_769e636dc9655c79.json`、`docs/ai-game-prompt-spec.md`）。
2. **平台离线内嵌与单项目零分裂合体底座已就绪**：在仓库 `games/pelican-sdf/` 下放入规范的 `index.html`、`game.json`（声明 `"designOriginId": "design_769e636dc9655c79"`）、响应式 `cover.svg`（`viewBox="0 0 800 500"`）、`README.md`、完整 `design.json` 及源码后，`build.rs` 自动收集编译期离线包，`src/runtime/builtin_sync.rs` 与合体引擎自动将既有构想无损合体为唯一单项目卡片（保留原提示词、收藏、合集与成绩，零双卡分裂）——属实（出处：`build.rs`、`src/runtime/builtin_sync.rs`、`src/service/reconcile.rs`）。
3. **离线渲染边界与工程护栏已核清**：本作品不映射 `three`，直接由原生 WebGL2 上下文（`{ antialias: false, preserveDrawingBuffer: true, powerPreference: "high-performance" }`）与自适应渲染分辨率缩放（`0.75–1.5 DPR`）驱动；因 `src/runtime/builtin_sync.rs` 现有单测对全部内置游戏断言含 `three.module.min.js`，须在 `10.1` 最小放宽该单测使原生 WebGL2 作品改验 `gp-sdk.js`。——属实（出处：`src/runtime/asset_server.rs`、`src/runtime/builtin_sync.rs`、`docs/ai-game-prompt-spec.md`）。
4. **纯 Web 架构守护与 SDK 契约**：`scripts/check-arch.mjs` 拦截 `games/**` 任何 Tauri 耦合；入口 HTML 由平台纯内存注入 `/__shared__/sdk/gp-sdk.js` 挂载 `window.GamePlatform`——属实（出处：`scripts/check-arch.mjs`、`shared/gp-sdk.js`）。
5. **开工前动态规范同步**：开工 `10.1` 时须先经 `game_get_prompt_guide` 读取最新内置 8 章 32 条规范及用户自沉淀补充规则，收官 `10.4` 后把本作品新踩的视觉/物理坑经 `game_upsert_prompt_rule` 沉淀回平台「提示词规范」（`R8.4`）。
6. **待施工时实测确认项**：128 步 SDF 光线步进叠加四面体法线、软半影阴影与 5 步 AO 在桌面 WebView2 下的自适应 DPR 平衡、包围球剪枝实测收益与 `NaN` 零黑点表现——**施工时实测确认**。

## 二、四段拆解与验收标准

### 10.1 双总监设计与原生 WebGL2 光线步进底座

- **一句话目标**：先核对步骤 15 提示词规范与 12 项自检清单，由双总监定稿 GLSL 架构；落地零外部库原生 WebGL2 单三角形管线、360° 轨道相机（FOV 38°）、9 项 SDF 原语与 128 步包围球提前剪枝，并最小兼容内置单测。
- **交付内容**：
  - `10.1.1`：经 `game_get_prompt_guide` 拉取最新规范并按 12 项自检复核 `00+01~05` 提示词，并行产出双总监设计方案；建 `games/pelican-sdf/` 骨架（零 Three.js），实现原生 WebGL2 `#version 300 es` 全屏单三角形着色器编译/链接零告警检查器、自适应 DPR（`0.75–1.5` 保 60 FPS）、`FOV = 38°` 360° 拖拽/滚轮/方向键/`+-` 轨道相机（雕塑占画幅宽 `48%–56%` 偏左留白 `≥60%`）；同步最小微调 `src/runtime/builtin_sync.rs` 单测兼容原生 WebGL2 内置作品。
  - `10.1.2`：在 Fragment Shader 实现完整 9 项 SDF 原语与操作符库（`sdSphere`/`sdCapsule`/`sdTorus`/`sdEllipsoid`/`sdRoundedCone`/`sdBox`/`smin`/`opRot2D`/`opPolarRepeat`）、最大 128 步与 `0.0008` 阈值 Sphere Tracing、**包围球提前剪枝（Bounding Sphere Early-Out）** 及安全数值钳位（杜绝 `NaN` 像素）。
- **过关判定线（草案）**：零 Three.js 与零三角网格、`node --check`、`check:arch` 与 `cargo test --workspace` 全绿；GLSL 零编译告警，360° 拖拽缩放丝滑 60 FPS。
- **明确不碰什么**：暂不堆积精细多材质光照、四视效调试面板与双总监终审（归后续段）。

### 10.2 纯数学车鸟 SDF 雕塑与着色器解析 IK 光照

- **一句话目标**：在 Fragment Shader 内以硬并集/克制 `smin` 分治雕刻多材质 ID 自行车与鹈鹕、GLSL 钳位解析 IK 与 `v = ω * R` 滚动海岸，落地四面体法线、软半影阴影、5 步 AO、喙囊 SSS、日落/深暮双氛围与 ACES+Gamma。
- **交付内容**：
  - `10.2.1`：以纯数学 SDF 雕刻前后双轮（轮径 `0.44`、哑光橡胶胎/抛光银圈/极坐标 12 根随 `uTime` 滚动辐条/花鼓）、硬并集精确同轴交汇的湖水绿钻石车架、车座车把曲柄（半径 `0.16`）与水平踏板，以及克制 `smin` 融合的乳白鹈鹕（弹性大喉囊、高光双眼、扶把双翼）、着色器内带 `clamp(-0.999, 0.999)` 保护的余弦定理 2-Bone 解析 IK 腿蹼与 `v = ω * R` 滚动海岸地面。
  - `10.2.2`：实现四面体差分法（Tetrahedron）精确法线、5 类材质 ID（湖水绿清漆/哑光橡胶/抛光镀铬/绒感羽毛/暖橘红 `#ff6b2b` 喙囊 SSS）、主夕阳光+冷蓝天空漫反+地面暖反弹+菲涅耳轮廓光、SDF 软半影阴影、5 步 AO、黄金夕阳与 `dark` 主题深暮蓝紫双氛围散射及平衡曝光的 ACES + `1/2.2` Gamma（固定 `alpha = 1.0` 保帧缓冲纯净）。
- **过关判定线（草案）**：从左、右、正、背与脚踏特写 360° 观察车架交汇严丝合缝无糊边、脚蹼锁死踏板零穿模、车轮与海岸严格满足 `v = ω * R`，软阴影、喙囊 SSS 与日落/深暮双氛围通透无 `NaN` 黑点。
- **明确不碰什么**：暂不做右下角极客调试胶囊、SDK 偏好存档与双总监终审（归 `10.3`、`10.4`）。

### 10.3 四视效极客调试台、轻声景与 SDK 闭环

- **一句话目标**：落地 4 渲染视图与 4 快捷机位极客胶囊（≥40px 留白、左慢右快转速滑块、暂停定格期间拖拽与切视图仍实时重绘、`412×844` 窄屏适配）、可选轻声景、响应式 `cover.svg`、`designOriginId` 合体与后台停绘零空耗 SDK 闭环。
- **交付内容**：
  - `10.3.1`：在着色器与右下角毛玻璃胶囊（距中央雕塑留 `≥40px` 呼吸带且与画布拖拽严格互斥）落地 4 种渲染视图（`Final` / `Normals` / `SDF Isolines` / `Step Heatmap`）、4 快捷机位（`3/4 经典角` / `正右侧基准角` / `脚踏特写` / `鸟喙特写`，平滑可逆）、实时 FPS、`Space` 暂停与左慢/定格 `0×` → 右快 `2.5×` 踩踏转速滑块；确保**暂停定格期间**拖拽 360° 轨道、切视图与切机位仍实时重绘，并适配三主题与 `412×844` 窄屏底部折叠条。
  - `10.3.2`：补齐克制默认静音 + 可选轻交互微音效（切视图点击音与轻柔链条/海风 + `DynamicsCompressorNode` 限幅）、`pagehide` 完整释放 VAO/Buffer/Shader/Program/AudioContext、响应式 `cover.svg`（`viewBox="0 0 800 500"` 禁固定 px）、`README.md`、完整 `00+01~05` `design.json`、`game.json`（含 `"designOriginId": "design_769e636dc9655c79"`）与 `GP_GAME_SDK v1` 全钩子（`onPause` 停跑 `rAF` 零 GPU 空耗）。
- **过关判定线（草案）**：4 种调试视图与 4 机位丝滑切换，暂停定格下可 360° 拖拽与逐帧检视 IK 脚踏，后台保活停绘零 GPU 空耗，单项目零分裂合体生效，视图与转速偏好持久化正常。
- **明确不碰什么**：正式 Carbon 六维审核与 Claude Opus 5.5 八视角审图归 `10.4`。

### 10.4 双总监审核修复与双宿真机终验

- **一句话目标**：隔离实跑采集 8 视角高清成图（3/4 双帧、正侧 IK、脚踏/鸟喙特写与法线/等高线/热力图），完成 Carbon 六维代码与 GLSL 审修、Claude Opus 5.5 看图精修至零 P0/P1/P2、双宿真机终验及新规律沉淀。
- **交付内容**：
  - `10.4.1`：隔离 `--state-dir` 实跑采集全部 **8 视角高清成图**（1 3/4 成片双帧连拍验像素哈希互异、2 正右侧基准角验 `v = ω*R` 与车架交汇、3 脚踏 IK 特写、4 鸟喙 SSS 特写、5 法线视图、6 SDF 等高线切片、7 步进热力图验包围球剪枝 + 窄屏 `412×844`、8 `400×250` `cover.svg` 缩略图），执行 `Gemini Carbon (High)` `/code-review` **六维审核**（含 GLSL `NaN`/步进精度/显存释放/原创审计）修复与复审。
  - `10.4.2`：执行 `Claude Opus 5.5` `/art-review` 六维看图审核与雕塑比例/SSS/双氛围夕阳色调调优并复拍复审至零 P0/P1/P2；跑通全仓 5 项门禁（含 `builtin_sync` 新单测）、`scripts/build-release.ps1` 与独立桌面版 `game-platform.exe` 单项目零分裂及 `WM_CLOSE` 3 秒退出终验；将纯 Shader 经验经 `game_upsert_prompt_rule` 沉淀回平台「提示词规范」（`R8.4`）。
- **过关判定线（草案）**：零 Three.js、零 GLSL 编译告警、Carbon 六维与 Claude Opus 5.5 复审双通过（零 P0/P1/P2）；全仓门禁、双宿构建、单项目零分裂与动态连拍全绿、`WM_CLOSE` 3 秒内 `ExitCode=0` 退出。
- **明确不碰什么**：绝不引入任何网格或 Three.js；绝不无图盲审或静默替换 Carbon。
