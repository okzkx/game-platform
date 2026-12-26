---
name: game-dev
description: 在 game-platform 项目中指定某款游戏的提示词（来自「游戏设计」页、设计构想 ID/名称、本地设计文档或直接文本）开展端到端纯 Web 3D 小游戏开发，由技术总监（Gemini Carbon 最高思考等级）负责架构设计与 /code-review 审核、美术总监（Claude Opus 5.5）负责美术指导与 /art-review 看图审核，并由主 Agent 落地编码、真机截屏复验与平台原位关联。当用户要求按某个游戏提示词开发/制作一款小游戏时使用；仅做纯代码审核用 code-review，仅做美术审图用 art-review，仅做平台主壳功能迭代用 step-work。
---

# 游戏提示词双总监驱动开发（game-dev）

面向 `game-platform · 游戏创意中心` 的项目级纯 Web（Three.js / WebGL2）小游戏开发工作流：以「**技术总监（Carbon）+ 美术总监（Claude Opus 5.5）前置联合设计 → 主 Agent 离线纯 Web 实现与实跑采图 → `/code-review` + `/art-review` 双总监独立审核与自动修复闭环 → 平台入库或原位关联**」为主线，保证产出的每一款游戏既结构稳健、可离线 60 FPS 流畅运行，又具备出色视觉完成度与设计感。

**必读上下文（开工前按需读取）**：
- 仓库架构红线：[AGENTS.md](../../../AGENTS.md)
- AI 游戏提示词开发规范正本：[ai-game-prompt-spec.md](../../../docs/ai-game-prompt-spec.md)（开工前同时建议经 `game-platform-mcp.exe` 调用 `game_get_prompt_guide` / `game_export_prompt_guide_markdown` 纳入用户自沉淀补充规则）
- 纯 Web 游戏与 SDK 接入规范：[threejs-game-sdk-guide.md](../../../docs/threejs-game-sdk-guide.md) 与 [gp-sdk.js](../../../shared/gp-sdk.js)
- 双总监审核权威细则（审核阶段必读，不在此重复抄录）：`C:\Users\zkx\.agents\skills\code-review\SKILL.md` 与 `C:\Users\zkx\.agents\skills\art-review\SKILL.md`

## 输入、目标定位与默认策略

- **提示词来源（四选一）**：
  1. **游戏名称或 ID**（如 `/game-dev 果冻海屿`、`/game-dev design_57002e46a3d782fe`）：优先通过 `target\release\game-platform-mcp.exe` 调用 `game_list_registry` + `game_get_design` 读取该条目的 **5 块核心提示词**（`01 玩法提示词`、`02 美术资产提示词`、`03 界面与交互（UI / HUD）`、`04 音频与声景`、`05 技术与平台工程`；若未构建 MCP 二进制，直接只读解析 `%LOCALAPPDATA%\game-platform\registry.json` 与 `designs\<id>.json`，或内置 `games\<slug>\design.json`）。
  2. **本地文件路径**：直接读取指定的 `design.json` 或 Markdown 提示词文档。
  3. **对话内联提示词**：直接使用用户给出的玩法与美术描述。
  4. **未指定目标**：列出 `%LOCALAPPDATA%\game-platform\registry.json` 中现有的全部 `design_only`（设计构想）条目供用户选择后开工。
- **产出落位默认规则**：
  - **来源为 `design_only` 且未指定 `builtin`（默认外置自研模式）**：优先落盘至用户指定 `out=<目录>`，未指定时默认落至 `%LOCALAPPDATA%\game-platform\custom-games\<slug>\`（不污染主仓工作树）；验收后调用 `game_link_design_source` **原位关联**到原设计构想，保留原 `game_id`、全部提示词、收藏、置顶与合集。
  - **显式指定 `builtin` 或改造既有内置游戏**：落盘至仓库 `games\<slug>\`（同步写入 `design.json`），平台运行时直接动态读盘热加载（点击刷新或重开画布即生效），**无需重新编译 Rust 二进制或执行 `scripts/build-release.ps1`**。
- **平台硬约束（所有产出统一遵守）**：
  - 100% 纯 Web 零外网 CDN：Three.js 游戏通过 `<script type="importmap">` 映射 `"three": "/__shared__/three/three.module.min.js"`；因共享离线包仅含 Three.js 核心不含 `three/addons/`，轨道相机、离线 IBL（`PMREMGenerator` + 程序化棚拍盒）与特殊几何体均用纯 Three.js 自写；原生 WebGL2/SDF 作品保持零外部库。
  - 严禁在游戏代码中出现 `@tauri-apps/*` 或 `__TAURI_INTERNALS__`；`WebGLRenderer` / WebGL2 上下文须开启 `preserveDrawingBuffer: true` 以支持截图画廊。
  - 完整接入 `window.GamePlatform`（`GP_GAME_SDK v1`，使用 `?.` 判空兼容独立浏览器）：`onPause`、`onResume`、`onRestart`、`onAudioChange`、`onThemeChange`、`saveState` / `loadState`、`submitScore`、`reportTelemetry`，`F11` 留给平台沉浸全屏。

## 执行步骤

### 1. 装载提示词与平台上下文

1. 按上方输入规则读取目标游戏的完整 **5 块核心提示词**（`gameplayPrompt`、`artAssetPrompt`、`uiHudPrompt`、`audioSoundscapePrompt`、`techPlatformPrompt`），并读取 `AGENTS.md`、`docs/ai-game-prompt-spec.md`（优先同步拉取 MCP `game_get_prompt_guide` 中的最新自沉淀规则）与 `docs/threejs-game-sdk-guide.md`。
2. 对照 `docs/ai-game-prompt-spec.md` 的 12 项发稿自检清单快速核验目标提示词是否存在关键盲区（量化比例、视觉反模式红线、显示空间背景与 Alpha 保护、数值稳定阻尼、多机位验收矩阵），如有缺漏先在设计蓝图阶段补齐明确口径。
3. 确定目标英文 `slug`、产出目录与交付模式（外置原位关联 / `builtin` 内置），核查目标目录不存在非空意外覆盖。

### 2. 前置双总监联合设计（并行派发，只读出方案）

在写任何游戏业务代码之前，**并行派发**两位只读总监子 Agent，按 5 块核心提示词精准分工产出书面设计方案（两子 Agent 全程只读、防递归）：

1. **技术总监 — Carbon SubAgent（代码与架构设计）**
   - 调用 `invoke_subagent`：`TypeName: "research"`、`Role: "Technical Director (Carbon)"`、`Model: "Gemini Carbon (High)"`、`Workspace: "inherit"`（不可用或报错时立即停止并向用户说明，不静默换用非 Carbon 模型）。
   - 主消费提示词块：**`01 玩法提示词` + `05 技术与平台工程`**（同步附带 `02/03/04` 摘要、`AGENTS.md`、`docs/threejs-game-sdk-guide.md`、`shared/gp-sdk.js` 契约与目标目录）。
   - 要求输出《技术设计蓝图》：
     - 清晰的纯 ES Module 文件拆分与高内聚职责边界（如 `index.html`、`style.css`、`game.js` 及按复杂度拆分的物理/场景/音效/HUD 模块）；
     - 物理/数学核心公式与防翻车契约（固定步长 `dt <= 0.033`、对象池与显存释放、射线交互与自写轨道相机冲突隔离、WebAudio 首次交互解锁与限幅防爆音）；
     - 离线替代清单（确认零外链 CDN、零 `three/addons/` 依赖）与 `GP_GAME_SDK v1` 钩子逐项落点；
     - 性能预算（60 FPS / DrawCall 控制）与关键验收用例。

2. **美术总监 — Claude Opus 5.5（美术与视觉设计）**
   - 严格沿用 `art-review` 的三段模型路由：优先原生 `Claude Opus 5.5 (High)` 只读子 Agent；若枚举未暴露则通过本机已登录的 `agy --model claude-opus-5-5-high --mode plan --disable-slash-commands --print-timeout 300s -p <提示词>` 只读无头直连（提示词明确要求仅输出中文设计指导、不写文件、不建计划文档）；两通道均不可用时回退 `Model: "inherit"`（`Role: "Art Director"`）并在最终汇报如实注明实际模型与降级原因。
   - 主消费提示词块：**`02 美术资产提示词` + `03 界面与交互（UI / HUD）`**（同步附带 `01` 玩法核心意象、平台三主题色板以及纯程序化零外部贴图/模型约束）。
   - 要求输出《美术设计指导书》：
     - 色彩体系（主色/辅色/点缀色 HEX 比例、素描明暗层级、平台三主题切换氛围策略）；
     - 光影与材质配方（离线 `PMREMGenerator` 棚拍灯箱方案、主/辅/轮廓光方向色温、柔和阴影范围、PBR/Toon/SDF 质感与防塑料感规范）；
     - 核心主角、场景、道具的程序化多部件几何拼装方案与视觉锚点（拒绝简陋单盒敷衍，明确二次动态细节与特效节制规则）；
     - 镜头焦段构图、轻量化 HUD 视觉层级及响应式 `cover.svg`（仅用 `viewBox="0 0 800 500"` + `preserveAspectRatio="xMidYMid meet"`，禁写死像素宽高，确保 `400×250` 缩略图核心焦点清晰无裁切）。

3. **主 Agent 拍板融合（统筹 `04 音频与声景` 及跨板块对齐）**：收齐两份设计方案后，补齐 `04 音频与声景` 的 Web Audio 合成与动作帧同步落点，对性能预算与画面复杂度冲突点做最小折中，形成可执行施工清单；若存在需用户裁定的大方向分歧先请示，否则直接进入编码。

### 3. 主 Agent 编码实现与实跑截屏采图

1. 严格按融合后的设计与 `game-platform` 规范写出完整文件：`index.html`、`style.css`、`game.js`（及设计拆分模块）、`game.json`、`cover.svg`、`README.md`（`builtin` 模式同步写 `design.json`），零 `// TODO`、零省略、零控制台语法错误。
2. 基础静态预检：
   - 对所有生成的 `.js` / `.mjs` 执行 `node --check` 确认无语法错误；
   - `builtin` 模式或涉及仓库文件时执行 `npm run check:arch`。
3. **真实运行渲染与多视角截屏采图（为美术总监提供真实成图）**：
   - 优先使用隔离临时目录 `--state-dir %TEMP%\gp-gamedev-<slug>`：若 `target\release\game-platform.exe` 与 `game-platform-mcp.exe` 已就绪，先经 MCP 临时注册该游戏目录，再拉起 `game-platform.exe --state-dir <临时目录> --play=<game_id>`，通过 DPI 感知 `EnumWindows`（过滤 `w >= 600 && h >= 400`）+ `PrintWindow(PW_RENDERFULLCONTENT)` 采集真实画面，随后发送 `WM_CLOSE` 确认 3 秒内退出；
   - 若本机尚未编译 Release 二进制，可临时起本机 `127.0.0.1` 静态服务（映射 `/__shared__/three/` 至 `node_modules/three/build/`、`/__shared__/sdk/gp-sdk.js` 至 `shared/gp-sdk.js`）并用无头浏览器/Playwright 截屏并捕获控制台报错，验完立刻停服。
   - **必采至少 3 张真实运行成图**（统一落在会话临时目录，绝不入库）：
     1. 首屏开场/主舞台画面（确认开屏即高光、无白屏/黑屏、HUD 干净可读）；
     2. 实玩互动帧（间隔 ≥1.5s 双帧连拍，核对两帧像素哈希互异确认 3D 连续渲染非死帧）；
     3. 深色/切换氛围或特写角度图 + `cover.svg` 渲染预览图。

### 4. 双总监独立审核与自动修复闭环（`/code-review` + `/art-review`）

1. **技术总监代码审核（遵循 `code-review` Skill）**：
   - 派发 `Gemini Carbon (High)` 独立只读子 Agent（`TypeName: "research"`、`Role: "Carbon Code Reviewer"`、`Workspace: "inherit"`）对本次游戏全部源码执行六维审核（没 Bug、没遗漏、最简不冗余、分层分明、内聚解耦、规范当前态中文注释），重点加审：
     - 离线 `/__shared__/three/three.module.min.js` 加载与零 `three/addons/` 外链、零 `@tauri-apps/*` 耦合；
     - 物理步长钳位、对象池与显存释放、射线交互与轨道相机隔离、`GP_GAME_SDK v1` 全部钩子闭环与无控制台异常风险。
   - 主 Agent 逐条甄别并自动修复确认属实的 `P0–P3` 问题；若修复含 `P0/P1` 或跨模块重构，补做 1 轮 `Gemini Carbon (High)` 收口复审。

2. **美术总监视觉审核（遵循 `art-review` Skill）**：
   - 将第 3 步采集的真实运行成图（绝对路径）与第 2 步《美术设计指导书》交由扮演美术总监的 `Claude Opus 5.5` 只读子 Agent（沿用 `art-review` 三段路由）执行六维看图审核（颜色、光影、透视、画面效果、美术风格、设计感）。
   - **严禁无图盲审**；主 Agent 按 `P0 → P3` 自动落实 Shader、光照、色板、材质、几何体、镜头、粒子与 HUD/`cover.svg` 修复，并**重新渲染截屏复验**；若修复了 `P0/P1` 硬伤或重打光/调色，补做 1 轮美术总监看图复审。

3. **交叉收敛校验**：若美术修复改动了 JS/Shader 代码，修复后复跑 `node --check`、控制台零报错实跑校验与必要代码复查，确保最终版本在代码与视觉上同时收口通过。

### 5. 接入平台、清理现场与交付汇报

1. **接入 `game-platform`**：
   - 外置原位关联模式（源于 `design_only`）：通过 `target\release\game-platform-mcp.exe` 调用 `game_link_design_source(gameId, <产出目录>)`，再调用 `game_get_design(gameId)` 回读确认原有全部 5 块核心提示词完整保留；
   - 外置新建模式（来自文件/内联提示词）：调用 `game_add_from_path(<产出目录>)` 并 `game_save_design` 同步记录全部 5 块核心提示词；
   - `builtin` 内置模式：运行 `npm run check:arch` 确认纯 Web 零耦合红线通过；因 `games/**` 已改为运行时动态资产目录，改游戏或新增游戏均**无需**重编 Rust / `scripts/build-release.ps1`，在平台点击刷新/重开画布即可直接热加载验收（默认不自动 `git commit` 或推送，除非用户要求）。
2. **清理临时文件**：删除临时 `--state-dir`、临时无头提示文件与临时截图，确保仓库与工作区整洁。
3. **复盘沉淀新规律（可选推荐）**：若本轮双总监审修中发现跨题材可复用的新视觉反模式或物理/工程规律，可通过 `game_upsert_prompt_rule`（或在平台「提示词规范」专页）沉淀为自沉淀规则，持续抬高后续作品首轮成图基线。
4. **大白话交付汇报**：列明游戏产出目录与平台入库/原位关联状态、核心玩法与美术实现亮点、技术总监 Carbon 审核结论与修复项、美术总监 Claude Opus 5.5（或如实注明的实际模型）审核结论与修复项，以及实跑帧率/连拍验收证据。

## 失败与降级处理

- **Carbon 模型不可用 / 配额耗尽**：立即停止并向用户说明，不静默换用非 Carbon 模型冒充技术总监；待用户拍板是否改用当前模型继续。
- **Claude Opus 5.5 通道不可用**：按 `art-review` 规则自动依次尝试原生枚举 → 本机 `agy` 无头通道 → 回退 `Model: "inherit"`，并在报告显眼位置如实标注实际使用模型与降级原因；若所有通道均不支持读图，立即停止报告错误，绝不无图盲审。
- **运行白屏 / 着色器编译报错 / 死帧（双帧哈希相同）**：定位并修通后再进入 `/art-review`，不将崩溃或黑屏截图送审。
- **原位关联冲突**（目标目录已作为另一条目存在清册中）：不覆盖已有记录，向用户报告冲突条目并提供更换目录或合并方案。
