import {
  promptRulePriorityLabel,
  promptTargetSectionLabel,
  type PromptGuideDoc,
  type PromptGuideRule,
} from './types';

/** 合法内置章节 ID 集合（与纯 Rust 核心保持一致）。 */
export const MOCK_PROMPT_CHAPTER_IDS = new Set([
  'ch1-structure',
  'ch2-composition',
  'ch3-antipatterns',
  'ch4-color-light',
  'ch5-physics-pacing',
  'ch6-ux-assets',
  'ch7-engineering',
  'ch8-verification',
]);

/** 浏览器预览与单元测试专用的离线提示词规范回退数据（桌面 Tauri 与 MCP 模式直接由纯 Rust 核心提供完整 8 章 32 条正本）。 */
export function createMockPromptGuideBase(): Omit<PromptGuideDoc, 'customRules'> {
  return {
    version: 'v1.0',
    updatedAt: '2026-12-26',
    sourceSummary:
      '系统提炼自《果冻海屿》初版 / V1 博物标本 / V2 原创跃升三代演进与 8+ 轮双总监（Carbon + Claude\u00A0Opus\u00A05.5）审修实战，作为 game-platform 后续全部 AI 提示词游戏开发的统一规范。',
    chapters: [
      {
        id: 'ch1-structure',
        indexLabel: '01',
        title: '五块结构与双总监分工',
        subtitle: '先定提示词骨架与消费边界，绝不把所有诉求塞进一坨长文',
        principle: '职责隔离决定执行精度：玩法与工程给技术总监，视觉与 HUD 给美术总监。',
      },
      {
        id: 'ch2-composition',
        indexLabel: '02',
        title: '量化空间锚点与构图铁律',
        subtitle: '具体比例、坐标留白与相机参数，永远比空洞形容词更值钱',
        principle: '硬比例、机位仰角与安全边距能直接锁死 50% 的高级感。',
      },
      {
        id: 'ch3-antipatterns',
        indexLabel: '03',
        title: '视觉反模式红线清单',
        subtitle: '提前点名禁止 AI 最爱走的塑料偷懒捷径，效果胜过十句赞美',
        principle: '不写“严禁什么”，大模型一定会默认选几何最省事、质感最像廉价玩具的路径。',
      },
      {
        id: 'ch4-color-light',
        indexLabel: '04',
        title: '色板配比、显示空间与光影不变式',
        subtitle: '精确 Hex、绕过 ToneMapping 与保 Alpha 混合根治发灰发脏',
        principle: '高级感来自克制色板、精准明暗层级与正确的颜色空间管线。',
      },
      {
        id: 'ch5-physics-pacing',
        indexLabel: '05',
        title: '物理光学边界与情绪收放节奏',
        subtitle: '把固定步长、黏性阻尼、掠射封顶与可逆时间轴写进提示词',
        principle: '动态稳定不炸面、静息克制高潮震撼、演完能完全复原才叫耐看。',
      },
      {
        id: 'ch6-ux-assets',
        indexLabel: '06',
        title: '交互防冲突、直觉 HUD 与资产收口',
        subtitle: '镜头与点击互斥、滑块顺应直觉、三主题可读、封面缩略图一眼吸睛',
        principle: '细节穿帮会瞬间打破沉浸感，必须在提示词里提前锁死。',
      },
      {
        id: 'ch7-engineering',
        indexLabel: '07',
        title: '离线纯 Web 与 60+ FPS 高帧率底线',
        subtitle: '零外链、零重编译常驻光源、PSO 预热与零 GC 写进 05 工程块',
        principle: '掉帧与首次大事件卡顿会毁掉一切美术投入。',
      },
      {
        id: 'ch8-verification',
        indexLabel: '08',
        title: '双总监多视角看图验收与复盘闭环',
        subtitle: '把验收机位清单前置写入提示词，以真实截屏驱动多轮收敛',
        principle: '永远不靠想象验收画面：写清 6+ 必验机位与量化判定线。',
      },
    ],
    builtinRules: [
      {
        id: 'r1-1',
        chapterId: 'ch1-structure',
        code: 'R1.1',
        title: '严格按「00 创意 + 01～05 五块」分治，严禁一坨长文混写',
        priority: 'must',
        targetSection: 'all',
        summary: '将创意、玩法、美术、UI/HUD、声景与技术工程拆成六个独立板块，避免中段细节丢失。',
        badPrompt: '帮我做一个超精致的 3D 果冻小岛游戏，要有海浪、棕榈树、音效、漂亮 UI，还要 60 帧。',
        goodPrompt: '00 锁核心记忆点；01 写物理状态机；02 写比例色板光影；03 写 HUD 排版；04 写 WebAudio；05 写离线与 SDK。',
        whyItWorks: '分块隔离让技术和美术总监只消费精准约束，大幅降低遗漏率。',
        caseEvidence: '步骤 6.3 升级为 5 块核心提示词后，步骤 7 在声景、UI 与 SDK 上再无漏项。',
        copySnippet: '严格按 00 创意 / 01 玩法 / 02 美术 / 03 UI / 04 声景 / 05 工程六块拆分，绝不混写。',
        tags: ['结构', '五块模板'],
        builtin: true,
        updatedAt: 0,
      },
      {
        id: 'r2-1',
        chapterId: 'ch2-composition',
        code: 'R2.1',
        title: '用硬尺寸与比例锁死主体体量，绝不只写“厚实、精致”',
        priority: 'must',
        targetSection: 'art',
        summary: '对核心体块、纵深、主角与留白给出精确比例范围，如宽:厚 2.6:1、深水净深 ≥55%。',
        badPrompt: '做一个厚实通透的小岛果冻块，里面有一只威武的大螃蟹。',
        goodPrompt: '切片水平宽:垂直总厚 ≈ 2.60:1，深水柱净深 ≥55%，巨蟹包络宽占切片 34%–40%，开阔留白 65%–70%。',
        whyItWorks: '量化比例直接消除大模型对“厚实/巨大”的随意脑补。',
        caseEvidence: '《果冻海屿》从 7.2×2.2 扁切片升级为 2.6:1 厚块后，标本感瞬间质变。',
        copySnippet: '主体宽:厚 = 2.6:1，深水净深 ≥55%，核心主角包络宽占画面 34%–40%，留白 65%–70%。',
        tags: ['比例', '量化'],
        builtin: true,
        updatedAt: 0,
      },
      {
        id: 'r3-1',
        chapterId: 'ch3-antipatterns',
        code: 'R3.1',
        title: '正面点名禁止“五大几何偷懒捷径”',
        priority: 'pitfall',
        targetSection: 'art',
        summary: '显式禁止薄饼切片、厚实心外罩、无坑假掀帽、硬板枝叶与单方块直拼载具/主角。',
        badPrompt: '希望小岛精致可爱、棕榈树柔美、山帽可以掀起来露出大螃蟹。',
        goodPrompt: '严禁薄饼切片、严禁厚不透明外罩、严禁无坑假掀帽（须真挖坑+岩土断面底面）、严禁硬板树叶与方块直拼。',
        whyItWorks: '否定式禁令能直接剪枝掉大模型最省事的廉价几何模板。',
        caseEvidence: '《果冻海屿》V2 写入显式禁止清单后一次性根治外罩塑料盒与假掀帽问题。',
        copySnippet: '严禁扁薄切片、厚实心外罩、无坑假掀盖、硬板枝叶及未雕塑的基础方块直拼主角。',
        tags: ['反模式', '禁偷懒'],
        builtin: true,
        updatedAt: 0,
      },
      {
        id: 'r4-2',
        chapterId: 'ch4-color-light',
        code: 'R4.2',
        title: '亮色/暖纸背景必须声明“显示空间直出，绕过 ToneMapping”',
        priority: 'must',
        targetSection: 'art',
        summary: '3D 主体走 ACESFilmicToneMapping 时，浅色暖纸或渐变背景必须在最终合成 Pass 显示空间直出。',
        badPrompt: '把 scene.background 设成 #f8f4d8，同时开启 ACESFilmicToneMapping。',
        goodPrompt: '3D 渲染到透明缓冲并做 ACES；暖纸 `#fcf8ef→#e6dbc6` 在最终合成 Pass 显示空间直出，彻底防压灰。',
        whyItWorks: 'ACES 会把接近 1.0 的浅暖白色滚降压成 0.78 泥灰色。',
        caseEvidence: '步骤 7.7 确立显示空间直出后，《果冻海屿》底色与平台暖纸浑然一体。',
        copySnippet: '亮色暖纸/天空背景必须在最终合成 Pass 显示空间直出，严禁走 ACES ToneMapping 被压灰。',
        tags: ['ToneMapping', '显示空间'],
        builtin: true,
        updatedAt: 0,
      },
      {
        id: 'r5-1',
        chapterId: 'ch5-physics-pacing',
        code: 'R5.1',
        title: '波动/流体/弹簧必须写明“固定子步 + CFL 上限 + 拉普拉斯黏性阻尼”',
        priority: 'must',
        targetSection: 'tech',
        summary: '实时高度场水面必须锁死固定子步（如 1/120s）与拉普拉斯黏性阻尼，根治高频棋盘锡箔噪面。',
        badPrompt: '实现一个 144×144 实时波动水面，每帧按 dt 更新。',
        goodPrompt: '144×144 高度场 + 1/120s 固定子步 + CFL 稳定上限 + 拉普拉斯黏性阻尼（Nyquist |z| < 0.72）。',
        whyItWorks: '变步长与零黏性会激发网格级高频驻波，让低角/夜景水面发白像揉皱锡箔。',
        caseEvidence: '步骤 7.14 落地 1/120s 黏性阻尼彻底根治低角与夜景碎面泛白。',
        copySnippet: '实时流体/波动强制固定子步（1/120s）+ CFL 上限 + 拉普拉斯速度黏性阻尼。',
        tags: ['流体稳定', 'CFL'],
        builtin: true,
        updatedAt: 0,
      },
      {
        id: 'r6-1',
        chapterId: 'ch6-ux-assets',
        code: 'R6.1',
        title: '分区指针交互必须严格互斥，绝不让“操作物体”与“旋转镜头”打架',
        priority: 'must',
        targetSection: 'gameplay',
        summary: '划水/拖拽交互物时立刻锁止轨道相机，拖空白旋镜，单击聚焦配暖白呼吸环，互不抢焦点。',
        badPrompt: '支持拖动旋转相机、拖动水面起波纹和点击生物。',
        goodPrompt: '指针按下分层射线判定：命中方块水面立刻锁镜划水，命中空白/陆地阻尼旋镜，小位移单击跟拍+聚焦呼吸环。',
        whyItWorks: '避免想划水却把场景转飞的手感灾难。',
        caseEvidence: '步骤 7.2 与 7.12 分层射线锁镜实现零误触手感。',
        copySnippet: '明确指针命中交互区立即锁止轨道相机、空白区自由旋镜、单击与双击区分拖动位移阈值。',
        tags: ['交互互斥', '轨道相机'],
        builtin: true,
        updatedAt: 0,
      },
      {
        id: 'r7-2',
        chapterId: 'ch7-engineering',
        code: 'R7.2',
        title: '常驻全光源零重编译 + 启动 PSO 全预热，消除首次大事件卡顿',
        priority: 'must',
        targetSection: 'tech',
        summary: '所有光源常驻根节点仅调强度色温，首帧前一次性预编译隐藏态大 Boss、粒子与后期管线。',
        badPrompt: '触发大事件时动态创建点光源、粒子和大 Boss 加进场景。',
        goodPrompt: '全部光源常驻零重编译，首帧前对隐藏态 Boss、断面、粒子与多级 Bloom 执行全量 PSO 预热。',
        whyItWorks: '消除 ANGLE/WebGL2 运行时同步编译着色器导致的 300–1200ms 卡顿尖刺。',
        caseEvidence: '《果冻海屿》首次唤醒巨蟹全程锁定 240 FPS（4.2 ms）。',
        copySnippet: '全部动态光源常驻场景仅调强度色温；首帧前一次性预热全部隐藏态角色、粒子与后期管线。',
        tags: ['PSO预热', '零卡顿'],
        builtin: true,
        updatedAt: 0,
      },
      {
        id: 'r8-3',
        chapterId: 'ch8-verification',
        code: 'R8.3',
        title: '美术总监（Claude Opus 5.5）真机看图多轮精修，严禁无图盲审',
        priority: 'quality',
        targetSection: 'art',
        summary: '以 6+ 真实多机位高清截图交由美术总监按六维严苛审修，按 P0→P3 逐轮重拍收敛。',
        badPrompt: '读一遍 Shader 代码判断画面够不够好看。',
        goodPrompt: '采集首屏、低角、特写、夜景、高潮、同机位复原、窄屏与 400×250 封面图送审 Claude Opus 5.5，多轮收敛至零 P0/P1/P2。',
        whyItWorks: '代码数值与真实屏幕像素观感存在巨大鸿沟，必须盯图逐轮校准。',
        caseEvidence: '《果冻海屿》V2 经三轮 14 图看图审修清零全部 P0/P1/P2 视觉瑕疵。',
        copySnippet: '严禁无图盲审：必采 8 类多机位真机成图交由 Claude Opus 5.5 多轮看图收敛至零 P0/P1/P2。',
        tags: ['Opus', '看图审核'],
        builtin: true,
        updatedAt: 0,
      },
    ],
    templates: [
      {
        id: 'tpl-5block-skeleton',
        title: '5 块高分游戏提示词标准骨架（新项目起稿直接套用）',
        badge: '全套起稿',
        targetSection: 'all',
        description: '内置核心记忆点、量化比例、反模式红线、显示空间/Alpha 不变式、物理边界、离线 60+ FPS 与多机位验收清单。',
        content:
          '# 《游戏名称》高质量 AI 开发提示词骨架\n\n## 00. 创意先行\n- 一句话核心画面与前 30 秒灵魂记忆点\n\n## 02. 美术资产\n- 先锁相机与硬尺寸比例\n- 明确视觉反模式红线\n- 显示空间背景直出 + Alpha 保护',
      },
      {
        id: 'tpl-antipattern-block',
        title: '3D 视觉反模式红线块（直接粘贴进「02 美术资产」）',
        badge: '反模式护栏',
        targetSection: 'art',
        description: '浓缩最高频的 10 条 AI 塑料感与光学翻车禁令，直接贴进 02 美术提示词即可显著抬升首轮出图下限。',
        content:
          '## 明确视觉反模式红线（严禁触犯）\n1. 禁薄饼切片与厚塑料外罩\n2. 禁无坑假掀帽与硬板枝叶\n3. 禁实心白球气泡与规则贴纸斑纹\n4. 禁背景走 ACES 压灰与加色污染 Alpha',
      },
      {
        id: 'tpl-verification-block',
        title: '双总监多视角量化验收块（直接粘贴进「05 技术工程」）',
        badge: '验收闭环',
        targetSection: 'tech',
        description: '把 Carbon 六维代码/性能审计与 Claude Opus 5.5 多机位看图精修标准前置写死。',
        content:
          '## 双总监多视角量化验收闭环\n- 必采 8 组对比成图：首屏、低角、特写、夜景、高潮双帧、同机位复原、窄屏、400×250 封面缩略图。',
      },
    ],
    checklist: [
      {
        id: 'chk-01',
        indexLabel: '01',
        title: '五块职责已拆清，且锁定唯一核心记忆点',
        detail: '00 创意与 01～05 五块边界清晰，未混写。',
        targetSection: 'all',
      },
      {
        id: 'chk-02',
        indexLabel: '02',
        title: '相机类型、俯仰角与硬尺寸比例已量化锁死',
        detail: '已明确正交/透视、宽厚比与主角占比。',
        targetSection: 'art',
      },
      {
        id: 'chk-03',
        indexLabel: '03',
        title: '至少写明 4 条针对本题材的「视觉反模式红线」',
        detail: '正面禁止薄饼切片、厚塑料外罩、无坑假盖、实心白球气泡等偷懒路径。',
        targetSection: 'art',
      },
      {
        id: 'chk-04',
        indexLabel: '04',
        title: '已声明显示空间背景防灰与 Alpha 通道保护不变式',
        detail: '亮色背景绕过 ACES；全部加色层固定 blendSrcAlpha = Zero, blendDstAlpha = One。',
        targetSection: 'tech',
      },
    ],
  };
}

/** 将离线回退规范文档拼装为 Markdown 文本，用于 Mock 传输下的导出验证。 */
export function renderMockPromptGuideMarkdown(doc: PromptGuideDoc): string {
  const lines: string[] = [
    '# game-platform · AI 游戏提示词开发规范（Prompt Playbook）',
    '',
    `> 版本：\`${doc.version}\` ｜ 共 ${doc.chapters.length} 章 · ${doc.builtinRules.length} 条内置规律 · ${doc.customRules.length} 条自沉淀规则`,
    '',
  ];
  const allRules: PromptGuideRule[] = [...doc.builtinRules, ...doc.customRules];
  for (const ch of doc.chapters) {
    lines.push(`## 第 ${ch.indexLabel} 章 · ${ch.title}`, '', `> ${ch.principle}`, '');
    for (const r of allRules.filter((item) => item.chapterId === ch.id)) {
      lines.push(
        `### ${r.code} ${r.title} 〔${promptRulePriorityLabel(r.priority)} · ${promptTargetSectionLabel(r.targetSection)}〕`,
        `- **规律要点**：${r.summary}`,
      );
      if (r.badPrompt) lines.push(`- **❌ 踩坑写法**：${r.badPrompt}`);
      if (r.goodPrompt) lines.push(`- **✅ 高分写法**：${r.goodPrompt}`);
      lines.push('');
    }
  }
  return lines.join('\n');
}
