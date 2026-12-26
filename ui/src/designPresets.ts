import type { GameDesignPrompts } from './types';

export type PromptFieldKey =
  | 'gameplayPrompt'
  | 'artAssetPrompt'
  | 'uiHudPrompt'
  | 'audioSoundscapePrompt'
  | 'techPlatformPrompt';

export interface ReverseTechniqueTip {
  step: string;
  title: string;
  detail: string;
}

/** 可复用于全部新创意的「6 步高质量反推与编排提示词」技巧指南 */
export const PROMPT_REVERSE_TECHNIQUES: readonly ReverseTechniqueTip[] = [
  {
    step: '01',
    title: '先锁相机与舞台底色，再谈模型',
    detail:
      '正交 vs 透视、焦距、机位仰角、背景是否绕过 ToneMapping（显示空间合成），直接决定 50% 的第一眼高级感。',
  },
  {
    step: '02',
    title: '先写「明确禁止项（反模式）」，堵死塑料味',
    detail:
      '把大模型最容易偷懒的画法写进红线（例如严禁厚外罩塑料壳、严禁硬板棕榈叶、严禁平直机械色带或方块充当载具）。',
  },
  {
    step: '03',
    title: '给低饱和区间与材质明暗关系，不写空洞形容词',
    detail:
      '少写“精美、高级”，直接给出色板区间、水深透射衰减、湿沙反光差、边缘高光厚度与后期 Pass 组合。',
  },
  {
    step: '04',
    title: '把「核心记忆点」拆成可验证的分阶段状态机',
    detail:
      '把戏剧高潮拆清时间节拍、联动破坏项与逆向恢复动作，避免 AI 只做成生硬的位移开关。',
  },
  {
    step: '05',
    title: '把视觉高级感翻译成离线可落地的工程模块',
    detail:
      '在零 CDN、零 three/addons/ 约束下，提前在 05 块列清自写后期、自写轨道相机及零重编译/隔帧阴影/自适应 DPR 性能护栏。',
  },
  {
    step: '06',
    title: '只沉淀规格与算法思路，严禁照抄外部源码',
    detail:
      '让技术总监与美术总监只消费纯提示词与平台工程红线独立实现，反复对照截图精修，跑通可复制的生产链路。',
  },
] as const;

export function buildIdeaBriefTemplate(gameName: string): string {
  return [
    '## 一句话核心灵感',
    `用一句最有画面感的话描述《${gameName}》最迷人的核心玩法与视觉记忆点。`,
    '',
    '## 标杆对照与风格定位',
    '- **参考标杆**：列出 1～2 个气质或交互标杆（仅做设计对标，不抄源码）。',
    '- **核心气质**：例如日本博物树脂微缩标本 / 宫崎骏手绘海岸 / 暖纸建筑模型。',
    '- **灵魂记忆点**：列出玩家第一眼与前 30 秒一定会记住的 2～3 个瞬间。',
    '',
    '## 关键纠偏与待验证点',
    '- 明确禁止的反模式（避免 AI 跑偏成塑料玩具感）；',
    '- 需要实机验证的帧率、交互手感或着色器难点。',
  ].join('\n');
}

export type TechTemplateId = 'threejs_offline' | 'webgl2_sdf';

export interface PromptQuickPreset {
  id: TechTemplateId;
  label: string;
  description: string;
  build: (gameName: string) => string;
}

export interface PromptSectionMeta {
  key: PromptFieldKey;
  indexLabel: string;
  shortLabel: string;
  title: string;
  ownerLabel: string;
  subtitle: string;
  placeholder: string;
  template: (gameName: string) => string;
  quickPresets?: readonly PromptQuickPreset[];
}

export function buildThreeJsOfflineTechTemplate(gameName: string): string {
  return [
    `## 渲染栈与离线限制（game-platform · Three.js 离线标准）`,
    `- **100% 纯 Web 离线交付**：《${gameName}》全部资源与程序化逻辑自包含（推荐目录包含 \`index.html\`、\`style.css\`、\`game.js\`、\`game.json\`、\`cover.svg\`、\`README.md\`），严禁请求外网 CDN，严禁耦合桌面端宿主私有 API 或内部注入对象。`,
    `- **复用平台离线 Three.js r175**：在 \`index.html\` 的 \`<head>\` 通过 \`importmap\` 映射 \`"three": "/__shared__/three/three.module.min.js"\`。平台离线包仅提供 Three.js 核心、不含 \`three/addons/\`，轨道相机（OrbitControls）、离线 IBL（\`PMREMGenerator\` + 程序化棚拍灯箱）与圆角立方体等须用纯 Three.js 轻量自写；严禁使用 \`sRGBEncoding\` / \`Geometry\` 等废弃 API。`,
    '',
    '## 架构、性能与防翻车护栏',
    '- **固定步长与稳定性**：渲染器开启 `WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })`，像素比 `Math.min(window.devicePixelRatio || 1, 2)`，物理步长强制钳位 `dt = Math.min(rawDt, 0.033)`，杜绝切屏回切炸飞。',
    '- **显存与帧率预算**：高频粒子、弹幕与动态碎片使用对象池或 `InstancedMesh`，销毁对象释放几何体与材质，稳定 60 FPS；若存在射线拾取与轨道相机，命中交互物时临时锁定相机拖拽、松手恢复。',
    '- **零占位直出**：禁止任何 `// TODO` 或伪代码省略，确保浏览器控制台零 `ReferenceError` / `TypeError` / WebGL 着色器错误。',
    '',
    '## GP_GAME_SDK v1 接入明细',
    '- 使用 `window.GamePlatform` 并全量判空 `?.`（脱离平台可独立运行，本地存档回退 `localStorage`）：',
    '  - `onPause` / `onResume`：后台保活时冻结模拟步长并挂起 `AudioContext`，切回无缝继续；',
    '  - `onRestart`：响应平台顶部控制条一键重开；',
    '  - `onAudioChange(({ muted, volume }) => ...)`：同步平台静音与主音量；',
    '  - `onThemeChange` / `getTheme()`：响应平台 `light`（暖纸）/ `dark`（深色）/ `warm_beige`（羊皮纸）主题；',
    '  - `saveState` / `loadState` 与 `submitScore(score, label, meta)`：持久化偏好/进度并上报高分榜；',
    '  - `reportTelemetry({ fps, frameMs, drawCalls })`：定时上报性能遥测；`F11` 保留给平台沉浸全屏。',
  ].join('\n');
}

export function buildWebGl2SdfTechTemplate(gameName: string): string {
  return [
    `## 渲染栈与零库约束（game-platform · 原生 WebGL2 纯着色器）`,
    `- **零 Three.js、零三角形网格**：《${gameName}》仅调用浏览器原生 WebGL2 API（GLSL \`#version 300 es\`）渲染单个覆盖全屏的三角形，严禁引入 Three.js 或任何外网脚本/图片/模型，严禁耦合桌面端宿主私有 API。`,
    '- **上下文与高清截图**：获取 WebGL2 上下文开启 `{ antialias: false, preserveDrawingBuffer: true }`，精准匹配 `Math.min(window.devicePixelRatio || 1, 2)` 与窗口自适应缩放。',
    '',
    '## 光线步进性能与防翻车护栏',
    '- 内置最大步进次数（如 128 步）、精确表面阈值（`0.0008`）与包围球提前剪枝（Bounding Sphere Early-Out），兼顾 360° 特写精度与 60 FPS 稳帧。',
    '- 严格通过着色器编译/链接日志检查，零 `// TODO` 占位符，确保首次打开即呈现完整 3D SDF 画面。',
    '',
    '## GP_GAME_SDK v1 接入明细',
    '- 使用 `window.GamePlatform?.` 判空接入：`onPause` / `onResume` 后台停绘零 GPU 空耗、`onRestart` 复位默认机位与参数、`onThemeChange` 同步调试 HUD 明暗对比、`saveState / loadState` 记忆渲染模式与机位偏好、`reportTelemetry({ fps, frameMs })` 上报实时帧率；`F11` 留给平台全屏。',
  ].join('\n');
}

export const TECH_PLATFORM_PRESETS: readonly PromptQuickPreset[] = [
  {
    id: 'threejs_offline',
    label: 'Three.js 离线标准',
    description: '共享 Three.js r175 核心、无 addons 自写与 GP_GAME_SDK v1 全钩子',
    build: buildThreeJsOfflineTechTemplate,
  },
  {
    id: 'webgl2_sdf',
    label: 'WebGL2 纯着色器',
    description: '零 Three.js 原生 WebGL2 `#version 300 es` 光线步进与 SDK 接入',
    build: buildWebGl2SdfTechTemplate,
  },
] as const;

export const DESIGN_SECTIONS: readonly PromptSectionMeta[] = [
  {
    key: 'gameplayPrompt',
    indexLabel: '01',
    shortLabel: '玩法',
    title: '玩法提示词',
    ownerLabel: '技术总监',
    subtitle: '核心循环、操控手感、物理数学机制、AI 行为、关卡节奏与计分正反馈',
    placeholder:
      '在这里记录核心玩法与机制提示词（不再需要混塞 UI 排版、音频或平台工程红线）……\n\n例如：\n- 核心循环：一局 2 分钟的 3D 动作 / 竞速 / 沙盒体验\n- 操控手感与物理公式：键鼠/触控响应、碰撞/弹簧/IK 数学规则\n- 难度推进与正反馈：连击、道具、AI 行为、计分与存档目标',
    template: (gameName) =>
      `## 核心玩法定位\n为《${gameName}》设计清晰紧凑的核心循环、即时正反馈与爽感体验。\n\n## 操控手感与核心机制\n- **主操控键位**：明确移动/动作/交互键位、防冲突规则与容错手感。\n- **核心物理与机制**：列出关键物理/数学规则与 2～3 个推动局势变化的机关、道具或 AI。\n- **节奏与难度**：明确波次/关卡递进、连击倍率与 Game Juice（顿帧、震屏、FOV、弹性形变）。\n\n## 计分与成长目标\n- 明确得分构成、成就/进度目标与失败重开闭环。`,
  },
  {
    key: 'artAssetPrompt',
    indexLabel: '02',
    shortLabel: '美术资产',
    title: '美术资产提示词',
    ownerLabel: '美术总监',
    subtitle: '视觉风格、色板材质、3D 程序化模型结构、光影氛围、特效粒子与封面规范',
    placeholder:
      '在这里记录视觉风格、材质光影与 3D 程序化资产规范……\n\n例如：\n- 整体风格：暖纸微缩画廊 / 宫崎骏海岸 / 赛璐璐漫渲 / 单火把暗黑明暗\n- 色板与光照：ACES 色调映射、离线 PMREM 棚拍灯箱、三点布光与平台三主题氛围\n- 3D 资产与特效：多部件程序化模型、离屏 Canvas 纹理、粒子与 cover.svg 构图',
    template: (gameName) =>
      `## 整体视觉风格\n为《${gameName}》设定统一的美术主题、镜头构图与空间景深层次。\n\n## 色板、光照与材质定义\n- **色彩体系**：明确主色、环境底色与前景高辨识度交互色（并说明暖纸/深色/羊皮纸三主题下的氛围切换）。\n- **光影与材质**：配置 \`ACESFilmicToneMapping\`、\`SRGBColorSpace\`、离线 \`PMREMGenerator\` 环境反射与清晰粗糙度/金属度层次，拒绝塑料感与死黑。\n\n## 3D 程序化资产、特效与封面\n- **核心主角与场景**：多部件程序化精致拼装（禁止单盒敷衍）+ 二次动态细节。\n- **特效与封面**：粒子反馈规范与 \`cover.svg\`（480×280）视觉构图。`,
  },
  {
    key: 'uiHudPrompt',
    indexLabel: '03',
    shortLabel: 'UI / HUD',
    title: '界面与交互（UI / HUD）',
    ownerLabel: '美术总监',
    subtitle: '开屏页面流、选车/选机/参数面板、局内 HUD 信息层级、触控适配与三主题对比度',
    placeholder:
      '在这里记录界面流程、HUD 排版与交互视觉规范……\n\n例如：\n- 开屏第一帧即高光：禁止纯黑全屏菜单挡住 3D 主世界，使用轻透毛玻璃悬浮标题\n- 局内 HUD 布局：左上得分/血条、左下小地图、右下速度表/调试胶囊、底部按键提示\n- 交互与适配：手机触控虚拟键、结算榜单弹窗与平台暖纸/深色/羊皮纸三主题对比度',
    template: (gameName) =>
      `## 状态机页面流（开屏第一帧即高光）\n- **标题开屏**：直接渲染活跃 3D 主场景，以轻透毛玻璃卡片悬浮展示《${gameName}》标题与快捷操作，严禁纯黑全屏菜单遮挡画面。\n- **暂停与结算**：提供清晰的数据汇总与一键重开按钮。\n\n## 局内 HUD 信息布局\n- **主态势区**：列出顶部/四角关键读数（分数、血量/耐力、速度、小地图或参数折叠卡）。\n- **操作指引**：提供可渐隐或轻巧停驻的按键提示条与快捷按钮（视角/静音/重置）。\n\n## 交互与三主题对比度规范\n- 响应窗口缩放与桌面/触控交互，确保在平台暖纸浅色、深色模式与米黄羊皮纸下均清晰可读。`,
  },
  {
    key: 'audioSoundscapePrompt',
    indexLabel: '04',
    shortLabel: '音频声景',
    title: '音频与声景',
    ownerLabel: '主控统筹',
    subtitle: '环境底噪与 BGM 风格、动作 SFX 与物理/动画帧级同步、Web Audio 限幅解锁护栏',
    placeholder:
      '在这里记录纯 Web Audio API 程序化声景与音效配方……\n\n例如：\n- 环境底噪与 BGM：海浪白噪、细雨沙沙、电子节拍 BGM、终圈提速或无敌变奏\n- 核心动作 SFX 与同步：引擎随车速变频、竹筒敲石帧级同步、果冻晃动能量映射滑音\n- 音频护栏：首次点击/按键解锁 AudioContext、DynamicsCompressorNode 防爆音、联动平台静音与音量',
    template: (gameName) =>
      `## 环境底噪与 BGM 风格\n- 为《${gameName}》设计克制耐听的纯 Web Audio 环境声场或节奏 BGM（支持关键阶段变奏或氛围联动）。\n\n## 核心动作 SFX 与物理/动画同步\n- 列出核心交互、碰撞、蓄力、得分与结算的程序化合成配方（振荡器、滤波噪声、频率包络）及与画面/物理量的实时映射关系。\n\n## 音频工程护栏\n- 首次 \`pointerdown\` / \`keydown\` 安全解锁 \`AudioContext\`；主输出接入 \`DynamicsCompressorNode\` 防爆音；完整响应平台顶部控制条静音开关与主音量滑块。`,
  },
  {
    key: 'techPlatformPrompt',
    indexLabel: '05',
    shortLabel: '技术工程',
    title: '技术与平台工程',
    ownerLabel: '技术总监',
    subtitle: '离线渲染栈、无 addons 自写清单、性能与防翻车红线、GP_GAME_SDK 接入与验收标准',
    placeholder:
      '在这里记录技术架构、离线限制与平台 SDK 接入标准（可直接点击右上角一键套用 Three.js 或 WebGL2 平台模板）……',
    template: buildThreeJsOfflineTechTemplate,
    quickPresets: TECH_PLATFORM_PRESETS,
  },
] as const;

export const PROMPT_FIELD_KEYS: readonly PromptFieldKey[] = DESIGN_SECTIONS.map((s) => s.key);

export function arePromptsEqual(a: GameDesignPrompts, b: GameDesignPrompts): boolean {
  return (
    a.ideaBrief === b.ideaBrief &&
    a.promptTechniqueNotes === b.promptTechniqueNotes &&
    PROMPT_FIELD_KEYS.every((k) => a[k] === b[k])
  );
}

export function countChars(text: string): number {
  return text.replace(/\s/g, '').length;
}

export function countFilledSections(prompts: GameDesignPrompts): number {
  return PROMPT_FIELD_KEYS.filter((k) => prompts[k].trim().length > 0).length;
}

export function countTotalDesignChars(prompts: GameDesignPrompts): number {
  return PROMPT_FIELD_KEYS.reduce((sum, k) => sum + countChars(prompts[k]), 0);
}

export function buildCombinedDesignMarkdown(gameName: string, prompts: GameDesignPrompts): string {
  const parts: string[] = [`# ${gameName} · 游戏设计`, ''];
  if (prompts.ideaBrief.trim()) {
    parts.push('## 00. 创意先行', '', prompts.ideaBrief.trim(), '');
  }
  for (const sec of DESIGN_SECTIONS) {
    parts.push(`## ${sec.indexLabel}. ${sec.title}`, '', prompts[sec.key].trim() || '（尚未填写）', '');
  }
  return parts.join('\n');
}
