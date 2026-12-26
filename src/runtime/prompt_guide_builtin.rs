//! AI 游戏提示词开发规范内置正本：
//! 系统提炼自《果冻海屿》初版 / V1 标本 / V2 原创跃升三代演进与 8+ 轮双总监（Carbon + Claude Opus 5.5）审修实战，
//! 包含 8 大章节、32 条硬核规律、3 套即拷高分模板、12 项发稿自检清单及 AI 可读 Markdown 导出器。

use crate::model::{
    PromptChecklistItem, PromptGuideChapter, PromptGuideDoc, PromptGuideRule, PromptGuideTemplate,
    PromptRulePriority, PromptTargetSection,
};

pub const PROMPT_GUIDE_SPEC_VERSION: &str = "v1.0";
pub const PROMPT_GUIDE_UPDATED_DATE: &str = "2026-12-26";

pub fn builtin_chapters() -> Vec<PromptGuideChapter> {
    vec![
        PromptGuideChapter {
            id: "ch1-structure".to_string(),
            index_label: "01".to_string(),
            title: "五块结构与双总监分工".to_string(),
            subtitle: "先定提示词骨架与消费边界，绝不把所有诉求塞进一坨长文".to_string(),
            principle: "职责隔离决定执行精度：玩法与工程给技术总监，视觉与 HUD 给美术总监，声景由主控帧级对齐。".to_string(),
        },
        PromptGuideChapter {
            id: "ch2-composition".to_string(),
            index_label: "02".to_string(),
            title: "量化空间锚点与构图铁律".to_string(),
            subtitle: "具体比例、坐标留白与相机参数，永远比空洞形容词更值钱".to_string(),
            principle: "形容词会被模型自由脑补成平庸均值；硬比例、机位仰角与安全边距能直接锁死 50% 的高级感。".to_string(),
        },
        PromptGuideChapter {
            id: "ch3-antipatterns".to_string(),
            index_label: "03".to_string(),
            title: "视觉反模式红线清单".to_string(),
            subtitle: "提前点名禁止 AI 最爱走的塑料偷懒捷径，效果胜过十句赞美".to_string(),
            principle: "不写“严禁什么”，大模型一定会默认选几何最省事、质感最像廉价玩具的实现路径。".to_string(),
        },
        PromptGuideChapter {
            id: "ch4-color-light".to_string(),
            index_label: "04".to_string(),
            title: "色板配比、显示空间与光影不变式".to_string(),
            subtitle: "用精确 Hex、面积占比、绕过 ToneMapping 与保 Alpha 混合根治发灰发脏".to_string(),
            principle: "高级感来自克制色板、精准明暗层级与正确的颜色空间管线，绝非盲目堆亮度和高饱和。".to_string(),
        },
        PromptGuideChapter {
            id: "ch5-physics-pacing".to_string(),
            index_label: "05".to_string(),
            title: "物理光学边界与情绪收放节奏".to_string(),
            subtitle: "把固定步长、黏性阻尼、掠射封顶与可逆时间轴写进提示词".to_string(),
            principle: "好看不仅是静态截帧：动态稳定不炸面、静息极克制而高潮极具破坏张力、演完能完全复原才叫耐看。".to_string(),
        },
        PromptGuideChapter {
            id: "ch6-ux-assets".to_string(),
            index_label: "06".to_string(),
            title: "交互防冲突、直觉 HUD 与资产收口".to_string(),
            subtitle: "镜头与点击互斥、滑块顺应直觉、三主题可读、封面缩略图一眼吸睛".to_string(),
            principle: "细节穿帮会瞬间打破沉浸感：抢镜头、滑块反向、暂停失灵或卡片裁切都会直接拉低作品档次。".to_string(),
        },
        PromptGuideChapter {
            id: "ch7-engineering".to_string(),
            index_label: "07".to_string(),
            title: "离线纯 Web 与 60+ FPS 高帧率底线".to_string(),
            subtitle: "将零外链、零重编译常驻光源、PSO 预热与零 GC 写进 05 技术工程块".to_string(),
            principle: "掉帧与首次大事件卡顿会毁掉一切美术投入；必须在提示词里把渲染预算与架构护栏一次定死。".to_string(),
        },
        PromptGuideChapter {
            id: "ch8-verification".to_string(),
            index_label: "08".to_string(),
            title: "双总监多视角看图验收与复盘闭环".to_string(),
            subtitle: "把验收机位清单前置写入提示词，以真实截屏驱动多轮收敛".to_string(),
            principle: "永远不靠想象验收画面：写清 6+ 必验机位与量化判定线，让 Carbon 管逻辑性能、Claude Opus 5.5 管画面审美。".to_string(),
        },
    ]
}

#[allow(clippy::too_many_arguments)]
fn rule(
    id: &str,
    chapter_id: &str,
    code: &str,
    title: &str,
    priority: PromptRulePriority,
    target_section: PromptTargetSection,
    summary: &str,
    bad_prompt: &str,
    good_prompt: &str,
    why_it_works: &str,
    case_evidence: &str,
    copy_snippet: &str,
    tags: &[&str],
) -> PromptGuideRule {
    PromptGuideRule {
        id: id.to_string(),
        chapter_id: chapter_id.to_string(),
        code: code.to_string(),
        title: title.to_string(),
        priority,
        target_section,
        summary: summary.to_string(),
        bad_prompt: bad_prompt.to_string(),
        good_prompt: good_prompt.to_string(),
        why_it_works: why_it_works.to_string(),
        case_evidence: case_evidence.to_string(),
        copy_snippet: copy_snippet.to_string(),
        tags: tags.iter().map(|s| (*s).to_string()).collect(),
        builtin: true,
        updated_at: 0,
    }
}

pub fn builtin_rules() -> Vec<PromptGuideRule> {
    vec![
        // ==================== 第 01 章：五块结构与双总监分工 ====================
        rule(
            "r1-1",
            "ch1-structure",
            "R1.1",
            "严格按「00 创意 + 01～05 五块」分治，严禁一坨长文混写",
            PromptRulePriority::Must,
            PromptTargetSection::All,
            "把游戏拆成 00 创意先行、01 玩法、02 美术资产、03 UI/HUD、04 音频声景、05 技术与平台工程六个独立板块，每块只管自己的问题，杜绝互相挤占注意力。",
            "帮我做一个超精致的 3D 果冻小岛游戏，要有海浪、棕榈树、灯塔、小螃蟹、音效、漂亮 UI，还要 60 帧离线能玩。",
            "00 创意锁定“暖纸微缩树脂标本+沉睡巨蟹”记忆点；01 只写物理、交互与状态机；02 只写比例、色板、光影、材质与模型结构；03 只写版式、控件与三主题；04 只写 6 路 WebAudio 配方；05 只写离线栈、零 GC 与 SDK。",
            "大模型处理超长混合提示词时会严重丢失中段细节（Lost in the Middle）；分块后每个子任务都能精准提取对应规范，遗漏率大幅下降。",
            "步骤 6.3 将平台从 2 块升级为 5 块核心提示词后，步骤 7 在 UI 对比度、6 路声景与 SDK 钩子上不再出现“顾画面忘音效”的漏项。",
            "## 提示词分块红线\n- 严格按 00 创意 / 01 玩法 / 02 美术 / 03 UI/HUD / 04 声景 / 05 技术工程 六块拆分；\n- 严禁把平台工程限制混入玩法描述，也严禁把具体 Hex 色板漏在创意简报里。",
            &["结构", "五块模板", "防遗漏"],
        ),
        rule(
            "r1-2",
            "ch1-structure",
            "R1.2",
            "按「双总监消费边界」定制每块语言粒度",
            PromptRulePriority::Must,
            PromptTargetSection::All,
            "01 玩法与 05 工程面向技术总监（Carbon），强调数学公式、数据结构与边界条件；02 美术与 03 UI/HUD 面向美术总监（Claude Opus 5.5），强调比例、色板、材质与构图层级。",
            "画面要写实一点、物理要丝滑一点、代码架构清晰一点。",
            "给技术总监写明“144×144 高度场 + 1/120s 固定子步 + CFL 上限 + 4 级金字塔 Bloom 保 Alpha”；给美术总监写明“宽:厚=2.6:1、暖亚麻背景 #fcf8ef→#e6dbc6、静息高饱和点缀 ≤3.5%”。",
            "不同审查角色关注完全不同的信号：技术审查看确定性约束与不变量，美术审查看视觉层级、色彩关系与形体比例。",
            "步骤 7.11 先行并行产出 Carbon《技术设计蓝图》与 Claude Opus 5.5《美术设计指导书》，两份文档精准互补、一次性定稳整个 V2 重构底座。",
            "- 技术消费块（01+05）：写清公式、步长、状态机迁移、对象池规模与显存释放；\n- 美术消费块（02+03）：写清比例锚点、Hex 色板占比、材质配方、光影层级与 HUD 安全留白。",
            &["双总监", "Carbon", "Opus"],
        ),
        rule(
            "r1-3",
            "ch1-structure",
            "R1.3",
            "标杆反推只提炼“第一性原理规格”，严禁照搬外部源码或文案",
            PromptRulePriority::Must,
            PromptTargetSection::Idea,
            "参考优秀作品时，只允许把视觉惊艳点反推为几何比例、光学方程、构图层次与交互状态机规格，严禁拷贝外部代码、坐标表或原版文案。",
            "参考 XXX 开源仓库，把它的水体 shader、生物坐标数组和介绍文案直接搬过来改个名字。",
            "总结其惊艳根因（如“无外罩透明水壁 + 极细实体水晶边圈 + 底部悬浮软影 + 7 层深水尖灭剖面”），写成纯原理定量提示词，由双总监从零原创编码与撰写诗意中文文案。",
            "硬抄代码既违反原创底线又会引入架构耦合与不可控 Bug；反推成原理规范后，同等美学方法可以直接迁移到卡丁车、锦鲤池、空战等全新题材。",
            "《果冻海屿》V2 仅凭《反推设计提示词 V2》从零原创编码，经 Carbon 原创性审计通过，在视觉上反而超越原版并稳定跑满 240 FPS。",
            "## 原创反推底线\n- 严禁拷贝、改写或参照任何外部仓库源码、硬编码坐标阵列与原版文案；\n- 所有参考灵感一律翻译为第一性原理的比例、光学公式与状态机规格，独立原创实现。",
            &["原创", "反推提示词", "可迁移"],
        ),
        rule(
            "r1-4",
            "ch1-structure",
            "R1.4",
            "锁定“前 30 秒必记住的唯一灵魂奇观”，次要元素全部让路",
            PromptRulePriority::Quality,
            PromptTargetSection::Idea,
            "每款好游戏都有 1～2 个一眼难忘的灵魂瞬间（如整座山是沉睡巨蟹背甲、单火把破黑、轮地零打滑 IK 踩踏），提示词必须把 70% 的精细度预算倾注在这里。",
            "我们要做 15 种地形、20 种天气、50 个成就、30 种动物，每个都做得很精致。",
            "聚焦 1 个核心奇观（8 秒巨蟹破土掀山 + 栈桥物理炸飞落水真起波 + 全池浑浊可逆回澄）与 1 个高频爽点（触水双环蕾丝涟漪 + 整块果冻 Q 弹回弹），其余元素全部做减法服务主体。",
            "平均用力会让 AI 把所有部件都做成粗糙低模；明确主次预算分配后，焦点主体能获得高细分曲面、物空间着色与专属演出。",
            "《果冻海屿》V2 将巨蟹背甲提升至 56×36 高细分曲面 + 物空间 FBM 斑驳 + 眨眼张望柄眼，立刻建立起博物馆级视觉记忆点。",
            "## 核心记忆点预算分配\n- 明确写出玩家前 30 秒内一定会记住的 1 个视觉奇观与 1 个核心交互爽点；\n- 高细分几何与多阶段演出优先倾斜给核心主角，背景装饰保持低饱和克制。",
            &["记忆点", "做减法", "优先级"],
        ),

        // ==================== 第 02 章：量化空间锚点与构图铁律 ====================
        rule(
            "r2-1",
            "ch2-composition",
            "R2.1",
            "用硬尺寸与比例锁死主体体量，绝不只写“厚实、精致、大气”",
            PromptRulePriority::Must,
            PromptTargetSection::Art,
            "对关键体块、主角、前景与留白给出精确比例范围（如块体宽:厚 `2.6:1`、深水净深 `≥55%`、Boss 宽占画面 `34%–40%`、开阔水域 `65%–70%`）。",
            "做一个厚实通透的小岛果冻块，里面有一只威武的大螃蟹和许多可爱的小生物。",
            "切片水平宽:垂直总厚 ≈ 2.60:1，左前深水柱净深占总高 ≥55%，开阔水域占总面积 65%–70%；巨蟹站立包络宽占切片 34%–40%，单只潮间带小生物占画幅 ≤0.3%。",
            "大模型对“厚实/巨大”没有统一尺度标尺，V1 未写比例导致切片被做成 7.2×2.2 扁薄饼干、巨蟹缩在山里毫无气势。",
            "《果冻海屿》V1→V2 仅靠把 7.2×2.2 扁切片改成 2.60:1 厚块并锁死巨蟹 37.6% 包络宽，第一眼立体标本感瞬间质变。",
            "## 量化比例锚点\n- 主体宽:厚比 = 【2.6:1】；纵深透明区占总高 ≥【55%】；\n- 核心主角包络宽占主舞台【34%–40%】；主留白区占比【65%–70%】。",
            &["比例", "量化", "体量"],
        ),
        rule(
            "r2-2",
            "ch2-composition",
            "R2.2",
            "先锁相机类型、仰角与焦距，再开始描述任何模型",
            PromptRulePriority::Must,
            PromptTargetSection::Art,
            "在 02 美术开篇第一段就写死 `OrthographicCamera` 还是 `PerspectiveCamera`、FOV/视锥尺寸、俯仰角、方位角与缩放上下限。",
            "用 3D 镜头展示整个场景，玩家可以自由旋转缩放观察细节。",
            "采用正交微距等距相机（OrthographicCamera），默认 45° 方位 + 32° 俯角，俯仰限位 14°–74° 防穿底，缩放范围兼顾完整悬浮切片与生物微距特写。",
            "相机决定透视畸变、空间压缩感与材质受光角度：微缩模型误用 75° 广角会显廉价变形，竞速飞船误用正交会彻底失去速度纵深。",
            "《果冻海屿》从初版透视切到 V1/V2 正交微距相机后，建筑微缩摄影感立竿见影；而《猎鹰九号》明确锁死对数深度透视相机以防高空 Z-fighting。",
            "## 相机与镜头规范\n- 相机类型：【OrthographicCamera / PerspectiveCamera (FOV 52°)】；\n- 默认机位：方位角【45°】、俯角【32°】，明确俯仰限位与最近/最远缩放边界。",
            &["相机", "正交", "透视", "构图"],
        ),
        rule(
            "r2-3",
            "ch2-composition",
            "R2.3",
            "显式声明画面重心偏移、HUD 安全间距与窄屏兜底策略",
            PromptRulePriority::Must,
            PromptTargetSection::UiHud,
            "把 3D 主体投影区与浮卡 HUD 的避让关系量化写入提示词（如主体居中偏左、右卡宽 252px 且与主体保持 ≥40px 呼吸距、圆月避开卡片、竖屏 412×844 按宽缩放零裁切）。",
            "右侧放一个半透明控制面板，手机端自动适配一下。",
            "宽屏下切片中心轻微左移，右侧磨砂浮卡固定宽 252px 且与切片外缘留 ≥40px 空白，夜空圆月锚定在浮卡左侧；窄屏（≤640px）自动按水平视宽兜底居中，控制条收折为底部单行抽屉。",
            "不写空间避让，HUD 必然压住主角边缘或圆月/灯塔，窄屏下 3D 主体会直接左右裁出画外。",
            "步骤 7.14 美术总监初审即发现宽屏圆月擦边浮卡与窄屏折叠态缺快捷入口，按坐标锚点修正后 1600×900 与 412×844 双双一次通过。",
            "## 画面重心与 HUD 安全边距\n- 3D 主体避开右侧【252px】控制浮卡并保留 ≥【40px】视觉呼吸带；\n- 背景关键天体/地标锚定在非 HUD 遮挡区；窄屏按水平宽度兜底缩放，零左右裁切。",
            &["构图", "安全边距", "响应式"],
        ),
        rule(
            "r2-4",
            "ch2-composition",
            "R2.4",
            "用“高密焦点 + 大片留白”制造密度梯度，拒绝均匀平铺",
            PromptRulePriority::Quality,
            PromptTargetSection::Art,
            "对植被、微粒子、碎石、海带给出明确数量级（600+ 草叶、120+ 气泡、40+ 海带）且集中在焦点区，同时在开阔水域或天空保持 65%–70% 干净留白。",
            "岛上放一些草、几棵树和几块石头，水里加点鱼和泡泡。",
            "岛顶密铺 760 根分山帽/外坡双组的风摆草叶（InstancedMesh）、48 株海底海带、92 颗幂律聚簇气泡与 3 座分级潮池；左侧开阔深水区保持 65%–70% 纯净通透留白以承托焦散与光柱。",
            "AI 默认每个装饰只放 5～15 个导致“秃头廉价感”；而漫山遍野乱堆又会糊成噪点。只有疏密反差才能同时拥有丰富细节与画廊级呼吸感。",
            "《果冻海屿》草叶从 220 根提升到 760 根并配合开阔浅深水留白后，岛顶毛茸茸质感与水面澄澈感形成极佳对比。",
            "## 密度梯度与留白锚点\n- 焦点区高密度细节数量级：【草叶 600+ / 气泡 100+ / 碎石卵石 60+】（强制 InstancedMesh 批处理）；\n- 留白区占比【65%–70%】，用于承托水体光学、光柱、焦散或主体剪影。",
            &["密度梯度", "留白", "InstancedMesh"],
        ),

        // ==================== 第 03 章：视觉反模式红线清单 ====================
        rule(
            "r3-1",
            "ch3-antipatterns",
            "R3.1",
            "正面点名禁止“五大几何偷懒捷径”",
            PromptRulePriority::Pitfall,
            PromptTargetSection::Art,
            "在 02 美术开篇直接列出禁止清单：严禁薄饼浅切片、严禁厚实心不透明外罩、严禁无坑假掀帽、严禁平板片充当棕榈/树叶、严禁单方块敷衍载具与生物。",
            "希望小岛精致可爱、棕榈树柔美、山帽可以掀起来露出大螃蟹。",
            "明确禁止清单：① 禁薄饼切片；② 禁厚实心磨砂外罩遮挡水下；③ 禁无坑假掀帽（山底必须真挖深暗岩坑，山帽须带粗糙三层岩土侧断面与凹凸底面）；④ 禁硬直平板树叶（须弧形主叶轴 + 多对细长羽丝）；⑤ 禁基础几何盒子直拼生物与船体。",
            "否定式红线能直接剪枝掉大模型最省 token 的默认代码模板，迫使模型使用 Lathe/Tube/挤出与真正剖面几何。",
            "《果冻海屿》初版曾掉入“外包厚塑料盒”陷阱，V1 掉入“无坑假掀草帽”陷阱；写入显式禁止清单后 V2 一次性彻底根治。",
            "## 明确美学反模式（严禁触犯）\n- 严禁扁薄切片、严禁厚实心外罩遮挡内部通透世界；\n- 严禁无坑假掀盖（抬起后必须露出真实深坑与带法线的岩土断面/底面）；\n- 严禁硬板片充当枝叶、严禁未雕塑的纯基础方块直拼主角与载具。",
            &["反模式", "几何红线", "禁偷懒"],
        ),
        rule(
            "r3-2",
            "ch3-antipatterns",
            "R3.2",
            "杜绝“实心白球气泡”与“规则贴纸斑纹”，改用程序化空心环与物空间 3D FBM",
            PromptRulePriority::Pitfall,
            PromptTargetSection::Art,
            "水下气泡禁止用实心白球（改用带透明中心与双高光点的空心圆环贴图 + 大小幂律聚簇）；生物背甲/岩石纹理禁止贴规则阵列圆片（改用物空间 3D FBM + 抖动 Worley 噪点）。",
            "水里加一些白色小圆球当气泡，大螃蟹背上贴一些浅色小圆点花纹。",
            "气泡采用 Canvas 程序化空心高光圆环 Sprite 贴图、幂律尺寸分布并成簇慢升；巨蟹背甲使用单一高清漆果冻材质注入物空间 3D FBM 有机斑驳、抖动 Worley 浅斑与腹底暗影，严禁贴附机械网格圆片。",
            "实心白球在透明水中像“撒了一把泡沫塑料豆”；规则贴片像“廉价塑料玩具印花”，两者都会瞬间摧毁真实质感。",
            "《果冻海屿》V1 的 36 颗白球气泡和机械蟹斑在复盘时被一眼挑出；V2 替换为 92 颗空心环聚簇气泡与物空间 FBM 有机斑驳后被 Opus 5.5 盛赞“博物标本级”。",
            "## 材质与粒子反模式红线\n- 气泡/光尘严禁实心不透明圆球，须用程序化空心高光环或指数柔晕贴图 + 幂律聚簇；\n- 生物甲壳/岩层斑纹严禁规则阵列贴片，须在片元使用物空间 3D FBM / 抖动 Worley 连续生成。",
            &["气泡", "FBM", "去玩具感"],
        ),
        rule(
            "r3-3",
            "ch3-antipatterns",
            "R3.3",
            "WebGL 高通透材质严禁滥用昂贵 `transmission`，改用“清漆 + 柔绒 + 虹彩 + 菲涅耳”配方",
            PromptRulePriority::Pitfall,
            PromptTargetSection::Art,
            "在 Three.js / WebView2 场景中避免对多物体开启 `MeshPhysicalMaterial.transmission`（会触发全场景二次重绘拖垮帧率），改用高通透 `clearcoat + sheen + iridescence + opacity + 菲涅耳边缘提亮` 配方。",
            "给果冻块和 8 种海洋生物全部开启 transmission: 0.95 和 ior: 1.45 做出玻璃果冻感。",
            "禁止对大量生物与水体开启高开销 `transmission` 二次渲染；统一使用低开销高颜值果冻配方（`clearcoat: 0.85–1.0`、`clearcoatRoughness: 0.08–0.15`、`sheen` 柔绒、`iridescence` 微虹彩、半透 `opacity` 与自定义菲涅耳冷亮边缘）。",
            "Three.js 的 `transmission` 会创建额外全屏 RenderTarget 重绘所有不透明物体，叠加自定义后期与多实例时极易让集显/WebView2 从 240 FPS 暴跌至 25 FPS。",
            "《果冻海屿》V2 全套 8 类果冻生物与水晶微边圈采用清漆+虹彩+菲涅耳配方，晶莹 Q 弹且桌面实测稳跑 240 FPS（DrawCall 仅 218）。",
            "## 低开销通透果冻材质配方\n- 严禁对多物体开启高开销 `MeshPhysicalMaterial.transmission`；\n- 改用 `clearcoat + sheen + iridescence + 半透 opacity + 菲涅耳边亮 + 离线 PMREM 环境反射` 兼顾通透质感与 60+ FPS。",
            &["材质", "清漆", "性能优化"],
        ),
        rule(
            "r3-4",
            "ch3-antipatterns",
            "R3.4",
            "显式写入“法线外翻、镜像绕序与零穿模连接”几何不变量",
            PromptRulePriority::Pitfall,
            PromptTargetSection::Tech,
            "对镜像部件（左右螯/左右翼）、自定义剖面（断崖/山帽底面）与机械连接（轮地滚动 `v = ω·R`、2-Bone 解析 IK 脚踏）写出明确的绕序与贴合约束。",
            "把左边的大钳子 scale.x = -1 复制到右边，山帽底下补一块封闭网格。",
            "凡合批前存在负行列式镜像矩阵的几何体，必须自动翻转三角形绕序并重算法线，严禁背面剔除破洞；山帽三层岩土侧壁法线严格朝外、底面法线朝下；轮地耦合严格满足 `v = ω·R` 且脚蹼经解析 IK 锁死踏板零悬空。",
            "负缩放合并几何与手写三角带绕序写反，是程序化 3D 最隐蔽也最致命的破洞/变黑元凶，肉眼一眼穿帮。",
            "步骤 7.10 与 7.14 均在 Carbon/Opus 审查中抓出并彻底修复了镜像大螯背面剔除与山帽三层岩土断面外法线/底面朝下绕序问题。",
            "## 几何法线与物理连接不变量\n- 合批含负缩放镜像几何时，必须检测矩阵行列式 `< 0` 并自动翻转三角形绕序；\n- 自定义剖面/底面必须验证法线朝外朝下；机械/角色连接严格满足解析 IK 与 `v = ω·R` 零打滑。",
            &["法线", "绕序", "零穿模"],
        ),

        // ==================== 第 04 章：色板配比、显示空间与光影不变式 ====================
        rule(
            "r4-1",
            "ch4-color-light",
            "R4.1",
            "色板必须落到「具体 Hex + 面积占比 + 空间三段渐变」",
            PromptRulePriority::Must,
            PromptTargetSection::Art,
            "给出底色/主体/点缀的精确 Hex 值与 60-30-10（或静息高饱和点缀 `≤3.5%`）占比，对水深、天空与背景给出明确三段色标。",
            "整体用温暖清新的莫兰迪色系，海水浅蓝到深蓝渐变，晚上变成星空蓝。",
            "暖纸背景三段渐变 `#fcf8ef → #f2ebdd → #e6dbc6`；星夜背景 `#1c2639 → #101726 → #080d16`；水体深度透射浅滩 `#5cc4ba` → 中海 `#11808c` → 深海 `#074659`；静息态全画面高饱和点缀色面积严格 `≤3.5%`。",
            "莫兰迪色与高饱和撞色只差 10% 饱和度：没有精确 Hex 和面积上限，AI 极易把草地和海水调成刺眼荧光绿或廉价亮青色。",
            "《果冻海屿》锁死三段暖纸背景与浅中深青碧水色标，并将静息高饱和点缀压在 3.5% 以内，日夜切换既通透又耐看。",
            "## 色板与面积占比规范\n- 背景三段渐变：日间 `#fcf8ef → #f2ebdd → #e6dbc6` / 夜间 `#1c2639 → #101726 → #080d16`；\n- 主体层次色标明确给出浅/中/深三段 Hex；静息态高饱和点缀面积严格 `≤3.5%`。",
            &["色板", "Hex", "面积占比"],
        ),
        rule(
            "r4-2",
            "ch4-color-light",
            "R4.2",
            "亮色/暖纸背景必须声明“显示空间直出，绕过 ToneMapping”",
            PromptRulePriority::Must,
            PromptTargetSection::Art,
            "使用 `ACESFilmicToneMapping` 渲染 3D 主体时，画面背景（暖纸宣纸、明信片天空、星月夜空）必须在后期最终 Pass 的显示空间直接合成，严禁先画进 HDR 缓冲再被 ACES 压灰。",
            "把 scene.background 设成 #f8f4d8，同时开启 ACESFilmicToneMapping 让画面更有电影感。",
            "3D 主体渲染到透明背景浮点/半浮点 RenderTarget 并做 ACES ToneMapping；暖亚麻纸径向渐变与星月夜空在最终合成 Pass 中以显示空间直出并与前景按严格 Alpha 叠加，彻底杜绝背景压灰发泥。",
            "ACES Filmic 会把接近 `1.0` 的浅暖白色压缩滚降到 `0.78` 左右，使清澈的暖纸背景发灰发脏，这是 WebGL 暖纸风作品最常见的隐性杀手。",
            "步骤 7.7 起确立「显示空间背景直出」机制后，《果冻海屿》背景与平台暖纸画布浑然一体，再未出现灰蒙蒙的脏底色。",
            "## 显示空间背景防压灰规则\n- 3D 场景渲染至透明背景缓冲并走 `ACESFilmicToneMapping`；\n- 浅色暖纸/渐变天空/圆月星空背景必须在最终合成 Pass 显示空间直出，严禁走 ACES 被压灰。",
            &["ToneMapping", "显示空间", "暖纸防灰"],
        ),
        rule(
            "r4-3",
            "ch4-color-light",
            "R4.3",
            "强制声明“Alpha 通道保护不变式”，加色光效只加 RGB 不染 Alpha",
            PromptRulePriority::Must,
            PromptTargetSection::Tech,
            "凡叠加在透明背景 RenderTarget 之上的加色效果（焦散、丁达尔光柱、灯具光晕、萤火虫、金字塔 Bloom），必须显式配置自定义混合 `blendSrcAlpha = Zero, blendDstAlpha = One`。",
            "海底焦散、水下光柱和灯塔光束直接用 THREE.AdditiveBlending 叠加上去。",
            "所有加色发光层（独立焦散、丁达尔光柱、双锥光束、灯具 Sprite、萤火虫）及多级金字塔 Bloom 升采样，均使用 `CustomBlending`（RGB 为 `SrcAlpha + One`，Alpha 通道固定 `Zero + One`），确保仅累加亮度、绝不污染前景 Alpha 导致背景透出矩形色块。",
            "默认 `AdditiveBlending` 会同步累加目标 Alpha，把透明背景区域染出半透明亮斑或发光方框，且在移轴/背景合成时出现严重脏边。",
            "步骤 7.8 与 7.11 落实保 Alpha 自定义混合后，独立加色焦散、双锥光束、52 只萤火虫与 4 级金字塔泛光在暖纸与星夜下均实现零脏边丝滑发光。",
            "## Alpha 通道保护不变式\n- 透明背景渲染管线中，一切加色光效（焦散/光柱/光晕/萤火虫/Bloom）严禁使用默认 Additive 污染 Alpha；\n- 强制设置 `blendSrcAlpha = ZeroFactor, blendDstAlpha = OneFactor` 仅累加 RGB 发光。",
            &["Alpha", "混合模式", "Bloom", "焦散"],
        ),
        rule(
            "r4-4",
            "ch4-color-light",
            "R4.4",
            "昼夜双态分开定调：白昼关多余泛光，入夜给足暗部托底与双晕主光源",
            PromptRulePriority::Quality,
            PromptTargetSection::Art,
            "明确规定白昼关闭灯塔/提灯/船灯自发光与多余泛光以免发白糊焦；入夜除了深蓝星空，还必须给暗基座/暗轮廓加冷蓝月光底晕托出剪影，配双晕圆月与呼吸微光。",
            "夜晚把太阳光调暗、变蓝，把灯塔和船灯打开就行。",
            "白昼（dayNight > 0.65）完全关闭灯具泛光与光束，保持清澈透亮；入夜切换冷蓝月光底晕/轮廓光把暗基岩从深蓝夜空托离出来，灯塔旋转双锥柔光束、双晕圆月（实芯+宽指数大气晕）、52 只异步明灭萤火虫与克制水下微荧光分层点亮。",
            "单纯拉低日光只会让夜间场景变成“一团黑糊糊的剪影”，而白昼开着发光灯珠会让清澈画面沾上脏白雾晕。",
            "步骤 7.14 美术总监三轮审修中，关闭白昼灯塔泛光 + 加强夜间圆月双晕、灯塔双锥光束与冷蓝托底光，使夜景瞬间达到画册级通透层次。",
            "## 昼夜分层布光规范\n- 白昼：关闭全部灯具自发光、光束与夜间萤火虫，防止浅色画面泛白糊焦；\n- 夜晚：配置冷蓝月光托底/轮廓光分离暗基座与夜空，点亮双晕天体、旋转体积光束与异步微光粒子。",
            &["昼夜布光", "夜景托底", "层次感"],
        ),

        // ==================== 第 05 章：物理光学边界与情绪收放节奏 ====================
        rule(
            "r5-1",
            "ch5-physics-pacing",
            "R5.1",
            "波动/流体/弹簧必须写明“固定子步 + CFL 上限 + 拉普拉斯黏性阻尼”",
            PromptRulePriority::Must,
            PromptTargetSection::Tech,
            "任何实时 2D 高度场水面或弹性网格，必须在提示词里锁死固定步长（如 `1/120s`）、波速 CFL 稳定上限及拉普拉斯速度黏性阻尼，杜绝高刷屏或高频激发炸出棋盘噪面。",
            "实现一个 144×144 实时波动方程水面，每帧按 dt 更新波高让涟漪很灵敏。",
            "水面采用 `144×144` 高度场 + `1/120s` 固定时间步累加器 + 严格满足 Jury/CFL 稳定性条件 + 拉普拉斯速度黏性阻尼（Nyquist 模态衰减 `|z| < 0.72`），从根源消除棋盘高频驻波与揉皱锡箔噪面。",
            "变步长 `dt` 与零黏性波动方程在低角/夜景高光下极易激发 Nyquist 网格级锯齿高频，使清澈水面瞬间变成“揉皱的银色锡箔或雪地”。",
            "步骤 7.14 经 Opus 5.5 指出低角/夜景碎面发白后，Carbon 推导出 `1/120s` + 拉普拉斯黏性阻尼（Nyquist `|z| ≈ 0.693 < 1`），一举根治且零掉帧。",
            "## 流体与弹簧数值稳定红线\n- 实时波动/物理网格必须采用固定子步（如 `1/120s`）+ 严格 CFL 上限 + 拉普拉斯速度黏性阻尼；\n- 严禁直接把未钳位变步长 `dt` 喂给显式二阶差分方程，杜绝高频棋盘碎面炸裂。",
            &["流体稳定", "CFL", "防高频噪面"],
        ),
        rule(
            "r5-2",
            "ch5-physics-pacing",
            "R5.2",
            "低掠射角菲涅耳设封顶上限，白沫/拖尾严禁帧率相关累加",
            PromptRulePriority::Pitfall,
            PromptTargetSection::Art,
            "在低俯角视角对水体菲涅耳反射设硬上限（如 `≤0.48–0.55`）并按掠射角压低微浪法线；高能白沫由波高/斜率阈值与时间指数衰减驱动，绝不按每帧无条件累加。",
            "用 Schlick 菲涅耳公式算全反射，浪越大每帧给白沫纹理加一点亮度。",
            "低掠射角菲涅耳封顶 `≤0.52`，并在掠射角平滑衰减高频微浪法线防止侧面泛白；白沫仅在高阈值岸线与真实浪峰门控处显现，采用时间基准指数衰减而非按帧累加，60Hz 与 240Hz 表现完全一致。",
            "在 240Hz 高刷屏上，按帧累加白沫或无封顶菲涅耳会把整个水面刷成荧光白雪；低角掠射不压法线会让整片水面发灰发白。",
            "步骤 7.14 实机在 240 FPS 环境下验证发现低角泛白与高刷白沫过亮问题，施加菲涅耳封顶与时间基准门控后低角切面晶莹澄澈。",
            "## 光学封顶与高刷一致性规范\n- 低掠射角菲涅耳反射设置上限（如 `≤0.52`）并随掠射角压低微浪法线，杜绝侧面泛白；\n- 白沫、拖尾、震动衰减一律基于 `dt` 指数衰减与浪幅门控，确保 60Hz/144Hz/240Hz 视觉完全一致。",
            &["菲涅耳", "高刷适配", "白沫门控"],
        ),
        rule(
            "r5-3",
            "ch5-physics-pacing",
            "R5.3",
            "设计“静息极克制（收）→ 高潮强反差（放）”的情绪色温与破坏张力",
            PromptRulePriority::Quality,
            PromptTargetSection::Gameplay,
            "静息态严格压低饱和度与动效躁动；大事件高潮时通过体量、饱和色、真实物理破坏（碎片落水真起波）、饱和浑水（忌去饱和变灰泥）与次声轰鸣一次性释放冲击力。",
            "点击唤醒按钮后，大螃蟹升起来，海水稍微变灰一点，周围冒一点烟。",
            "静息态高饱和色 `≤3.5%` 宁静通透；唤醒时 8 秒分阶段释放：37% 宽珊瑚橘红巨蟹破土露真坑 + 38 件栈桥木件真实抛飞且每块落水激起真实波纹 + 260 泥沙柔雾微尘 + 饱和橄榄褐绿浑水（切忌褪色成死灰）+ 镜头微震与 6 路次声木裂水花声效。",
            "视觉冲击力来源于对比度（静 vs 动、澄澈 vs 浑浊、雅致莫兰迪 vs 饱满珊瑚红），浑水若仅做去饱和会显得像渲染出 Bug 的灰泥。",
            "《果冻海屿》V2 经 Opus 5.5 指导把浑水从灰泥调为饱和橄榄褐绿，配合炸桥碎片落水真起波，唤醒瞬间极具电影张力。",
            "## 情绪收放与高潮对比设计\n- 静息态守住克制通透；高潮大事件按多阶段时间轴同步联动几何破坏、真实落水起波、粒子雾尘、色彩对比切换与镜头/声景反馈；\n- 浑浊/战损色调须保持有色相的饱和层次（如橄榄褐绿/暖琥珀烟），严禁简单去饱和成死灰。",
            &["情绪节奏", "对比反差", "破坏演出"],
        ),
        rule(
            "r5-4",
            "ch5-physics-pacing",
            "R5.4",
            "大事件必须写清“任意时刻平滑可逆 + 规定秒数完全回澄”硬标准",
            PromptRulePriority::Must,
            PromptTargetSection::Gameplay,
            "所有展开/变形/破土/天气切换状态机，必须声明中途反向点击时平滑混合零跳变，并给出复原后的量化回归验收标准（如复眠 5 秒内通过 `calmWaves` 与 uniform 归零，同机位与开屏像素 ΔE < 3）。",
            "再点一次按钮把大螃蟹藏回去，让场景恢复正常。",
            "唤醒（8 秒）与复眠（5 秒）支持任意进度无缝反向切换（以 `wakeCurveBlend` 平滑过渡严禁单帧高度跳变，复醒时同步重碎栈桥与惊飞海鸥）；复眠过程主动执行 `calmWaves` 阻尼泄能并归零浊度/碎屑，5 秒后同机位与开屏基准像素 ΔE < 3。",
            "只复位模型坐标而不泄放水面能量与残留着色器状态，会导致复原后水面残留鬼影噪波或浑浊底色，测试一眼穿帮。",
            "步骤 7.14 新增同机位开屏 vs 复眠 5 秒对照截帧，结合 Carbon 的 `wakeCurveBlend` 与 `calmWaves` 达成像素级无痕回澄。",
            "## 状态机可逆与完全复原标准\n- 演出状态机须支持任意时刻平滑反转（插值过渡零高度跳变、联动道具同步复位/重触发）；\n- 明确复原秒数与同机位回澄判定（主动泄放波场能量并归零临时特效 uniform，确保复原后与基准帧 ΔE < 3）。",
            &["状态机", "可逆性", "同机位对照"],
        ),

        // ==================== 第 06 章：交互防冲突、直觉 HUD 与资产收口 ====================
        rule(
            "r6-1",
            "ch6-ux-assets",
            "R6.1",
            "分区指针交互必须严格互斥，绝不让“操作物体”与“旋转镜头”打架",
            PromptRulePriority::Must,
            PromptTargetSection::Gameplay,
            "明确写出射线拾取优先级表：拖拽可交互水面/物体时立即锁止轨道相机旋转、松手立即解锁；单击与双击区分位移阈值防误触；选中聚焦目标配清晰视觉锚环（如暖白呼吸环）。",
            "支持鼠标拖动旋转相机、拖动水面起波纹、点击小动物看介绍、双击让小动物弹跳。",
            "指针按下做分层射线判定：① 命中方块内水面→立刻锁镜划水起双环涟漪，松手解锁；② 命中空白或陆地→阻尼 360° 旋镜；③ 小位移单击命中生物→平滑跟拍放大 + 贴地暖白呼吸聚焦环 + 左下博物小卡；④ 双击→全员软弹。互不抢焦点。",
            "射线交互和轨道相机同时响应是 Web 3D 沙盒头号手感灾难——想划水却把岛转飞，想点小鱼却触发拖镜。",
            "步骤 7.2 与 7.12 严格实行分层射线锁定与暖白聚焦呼吸环，桌面端划水、旋镜、点选跟拍与双击全部零误触。",
            "## 分区射线交互互斥契约\n- 明确指针按下命中不同区域时的互斥优先级：交互区锁止轨道相机、空白区自由旋镜、单击与双击区分拖动位移阈值；\n- 点选聚焦目标需配克制清晰的视觉指示环（如暖白微呼吸环）并支持 Esc/点空白优雅退出。",
            &["交互互斥", "轨道相机", "聚焦环"],
        ),
        rule(
            "r6-2",
            "ch6-ux-assets",
            "R6.2",
            "控件方向顺应直觉、存档变更带版本迁移，且暂停态仍须响应外观调节",
            PromptRulePriority::Pitfall,
            PromptTargetSection::UiHud,
            "滑块必须符合直觉（如昼夜左暗 `0` → 右亮 `100` 配渐变轨），改字段语义时写版本号迁移防旧存档把深/浅色闪回；暂停定格期间调光、换肤与显隐开关仍必须即时生效。",
            "加一个昼夜滑块和暂停按钮，并把滑块状态存进存档。",
            "昼夜滑块严格左暗（`0` 午夜）→ 右亮（`100` 晴日，默认 `88`）并附暗蓝→暖金渐变轨道；存档带 `schemaVersion` 自动迁移旧值且深色宿主主题启动时防旧浅色存档覆盖闪回；暂停定格仅冻结物理/生物模拟，调光、三主题换肤与物种显隐实时刷新。",
            "反向滑块让人困惑；旧存档覆盖宿主深色主题会造成刺眼白屏闪回；暂停时直接跳过 `render()` 会让用户以为滑块和换肤坏掉了。",
            "步骤 7.13 与 7.14 在 Carbon 审修中修通了 `applyTheme` 同步快照防闪回与 `lightingState.update(dt, simDt)` 暂停态实时渲染。",
            "## 控件直觉、存档迁移与暂停响应规范\n- 数值滑块严格左弱/暗 → 右强/亮，关键滑块配语义色带；存档结构带版本号迁移并防覆盖宿主当前深浅主题；\n- 暂停定格仅冻结模拟步长 `simDt = 0`，相机微调、光照/主题切换与显隐开关须持续响应重绘。",
            &["直觉控件", "存档迁移", "暂停态"],
        ),
        rule(
            "r6-3",
            "ch6-ux-assets",
            "R6.3",
            "开屏第一帧即 3D 高光，编辑风 HUD 兼顾三主题对比度与窄屏单手操作",
            PromptRulePriority::Quality,
            PromptTargetSection::UiHud,
            "严禁开屏弹纯黑全屏菜单遮挡 3D 舞台；采用轻透磨砂浮卡、大留白排版、3 秒淡隐操作提示，兼容暖纸/深色/羊皮纸三主题对比度，窄屏底部折叠条保留高频主动作快捷按钮。",
            "做一个开始界面弹窗点“开始游戏”再进画面，右下角放一堆带边框的炫酷按钮。",
            "开屏第一帧即鲜活 3D 主世界，左上极简衬线铭牌、底部 3 秒柔和淡隐操作提示条、右侧 252px 轻透磨砂浮卡（随暖纸/深色/羊皮纸自动切换暖墨字或象牙字）；窄屏（≤640px）折叠为紧凑底条并保留「展开控制」与核心「唤醒」直达钮。",
            "平台内嵌和桌面窗口里，厚重遮挡弹窗会让第一眼吸引力归零；三主题切换时写死白字或黑字会直接看不清文字。",
            "《果冻海屿》V2 在 Opus 5.5 建议下补充暖纸物种小卡、3 秒淡隐磨砂提示与窄屏折叠条唤醒快捷钮，宽窄屏与三主题全部清晰克制。",
            "## 编辑风 HUD 与三主题适配规范\n- 开屏第一帧即实时渲染活跃 3D 主场景，严禁不透明全屏开场菜单遮挡主体；\n- 所有浮卡与小卡联动平台 `light`/`dark`/`warm_beige` 三主题文字对比度；窄屏收折为底抽屉并在折叠态保留核心快捷按钮。",
            &["编辑风HUD", "开屏高光", "三主题"],
        ),
        rule(
            "r6-4",
            "ch6-ux-assets",
            "R6.4",
            "封面 SVG 必须无裁切响应式（400×250 缩略图一眼可辨）+ 文案定好原创人设语态",
            PromptRulePriority::Pitfall,
            PromptTargetSection::Art,
            "游戏封面 `cover.svg` 严禁写死固定 `width`/`height` 像素导致卡片裁切，必须用 `viewBox` + `preserveAspectRatio=\"xMidYMid meet\"` 并在 `400×250` 缩略图下主体清晰；文案须规定统一且 100% 原创的叙事语态。",
            "生成一个漂亮的游戏封面 SVG，再给每种小动物写几句百科简介。",
            "封面 `cover.svg` 严格仅用 `viewBox=\"0 0 800 500\"` + `preserveAspectRatio=\"xMidYMid meet\"`（禁硬编码像素宽高），以核心视觉焦点占画面中心 60% 以上确保 `400×250` 缩略图下双钳/主体一眼可辨；所有博物观察小卡采用统一俏皮诗意童话观察体且 100% 原创。",
            "在游戏大厅网格中，封面常以 400×250 甚至更小尺寸渲染：细节过碎或写死 SVG 宽高会导致裁剪变形、糊成一团。",
            "步骤 7.14 R2 美术审查专门把 `cover.svg` 放进 400×250 缩略图检验，移除硬编码尺寸并放大厚块与破土巨蟹焦点后 R3 一次放行。",
            "## 封面 SVG 与原创文案规范\n- `cover.svg` 严禁写死像素宽高，须用 `viewBox` + `preserveAspectRatio=\"xMidYMid meet\"`，确保在 `400×250` 大厅缩略图下核心焦点清晰不裁切；\n- 为 UI 提示与收集/博物文案明确人设语态（如诗意博物体/硬核航天遥测体），100% 原创不搬运。",
            &["封面SVG", "缩略图", "原创文案"],
        ),

        // ==================== 第 07 章：离线纯 Web 与 60+ FPS 高帧率底线 ====================
        rule(
            "r7-1",
            "ch7-engineering",
            "R7.1",
            "在 05 技术块写死“100% 离线、零 CDN、零 `three/addons/`、零 Tauri 耦合”",
            PromptRulePriority::Must,
            PromptTargetSection::Tech,
            "明确列出 Three.js 仅通过 `importmap` 映射 `/__shared__/three/three.module.min.js`，轨道相机、离线 `PMREMGenerator` 棚拍灯箱与多级金字塔 Bloom 均用纯 Three.js 轻量自写，严禁出现 `@tauri-apps/*`。",
            "用 Three.js 做一个 3D 游戏，引入 OrbitControls 和 UnrealBloomPass。",
            "100% 离线纯 Web，仅映射 `\"three\": \"/__shared__/three/three.module.min.js\"`（零 CDN、零 `three/addons/`、零 `@tauri-apps/*` 与 `__TAURI_INTERNALS__`）；轨道相机、程序化暖棚拍 PMREM 与 4 级金字塔柔和 Bloom 全由纯 Three.js 自写。",
            "AI 习惯默认从 unpkg/esm.sh 拉 `three/addons/`，在离线桌面端和 MCP 内嵌环境下会直接白屏报错，并触发 `check:arch` 架构红线拦截。",
            "全仓 `scripts/check-arch.mjs` 与《果冻海屿》自写 4 级金字塔 Bloom/正交轨道相机证明：纯核心自写不仅 100% 离线秒开，体积和可控性也完胜 addons。",
            "## 离线纯 Web 零耦合红线\n- 通过 `importmap` 复用 `/__shared__/three/three.module.min.js`（r175 核心），严禁任何外网 CDN 与 `three/addons/` 导入；\n- 轨道相机、离线 PMREM 反射与多级后期全部纯核心轻量自写；严禁出现 `@tauri-apps/*` 或 `__TAURI_INTERNALS__`。",
            &["离线", "零addons", "架构红线"],
        ),
        rule(
            "r7-2",
            "ch7-engineering",
            "R7.2",
            "常驻全光源零重编译 + 启动 PSO 全预热，消除首次大事件掉帧卡顿",
            PromptRulePriority::Must,
            PromptTargetSection::Tech,
            "所有主灯、环境灯、灯塔/提灯/船灯与 Boss 暗光自始至终常驻场景仅调强度色温；首帧加载时对隐藏态大 Boss、粒子、断面、阴影与后期管线执行一次性 PSO 预编译。",
            "唤醒大螃蟹和入夜的时候，再动态创建点光源、泥沙粒子和巨蟹网格加进场景。",
            "全部光源常驻永不隐藏的根节点（仅动态调 intensity/color 杜绝 Shader 重编译）；首帧前在极简遮罩下对隐藏态巨蟹、山帽断面、双锥光束、泥雾碎片、阴影与多级 Bloom 执行一次 `renderer.compile` 全量 PSO 预热。",
            "WebGL2/ANGLE 在首次增减光源数量或首次渲染复杂着色器时会触发主线程同步着色器编译，直接卡死 300–1200ms，彻底毁掉大事件爽感。",
            "《果冻海屿》落盘 8 盏常驻光源 + 启动全管线 PSO 预热后，首次点击「唤醒岛蟹」帧率全程锁定 240 FPS（帧耗时 4.2 ms），零掉帧尖刺。",
            "## 零重编译与 PSO 预热护栏\n- 全部动态光源常驻场景根节点，仅动态改强度与色温，严禁运行时增删光源触发全场景 Shader 重编译；\n- 首帧前一次性预热所有延迟显现角色、粒子、阴影与后期 Pass 着色器管线，保证首次高潮零卡顿。",
            &["PSO预热", "常驻光源", "零卡顿"],
        ),
        rule(
            "r7-3",
            "ch7-engineering",
            "R7.3",
            "热循环零 GC、`InstancedMesh` 合批、隔帧阴影与完整显存 `dispose()`",
            PromptRulePriority::Must,
            PromptTargetSection::Tech,
            "大规模草木/粒子/碎片强制使用 `InstancedMesh` 与定长 TypedArray 对象池；`requestAnimationFrame` 热循环禁止 `new Vector3/Color` 与频繁写未变化的 DOM；阴影隔帧刷新 + 自适应 DPR；页面卸载完整释放含灯光阴影。",
            "每帧遍历所有草叶和粒子更新位置，把实时数值更新到页面 DOM 上。",
            "600+ 草叶/海带/卵石/碎石用 `InstancedMesh`，250+ 泥雾与水花用预分配对象池；热循环复用模块级临时向量零 GC 并缓存 DOM 文本防重排；阴影贴图每 2 帧刷新 + 自适应 DPR（1.0–1.6）；`dispose()` 完整释放几何/材质/纹理/RenderTarget/`sunLight.dispose()` 与监听器。",
            "高帧率下每帧分配临时对象会触发频繁 GC 抖动，未释放的阴影 RenderTarget 与监听会在平台多游戏切换保活时造成显存泄漏。",
            "步骤 7.14 Carbon 审计补全 `sunLight.dispose()`、`getBoatInfo` 单例复用与自动潮汐 DOM 缓存，使 144×144 流体+4 级 Bloom+760 草叶稳定跑在 240 FPS / DC 218。",
            "## 热循环性能与显存治理红线\n- 大量重复体用 `InstancedMesh` 与定长对象池，热循环零 `new` 分配且缓存 DOM 避免无效重排；\n- 阴影隔帧更新 + 自适应 DPR + 钳位 `dt <= 0.033`；卸载时完整 `dispose()` 几何、材质、纹理、RT、光源与音频上下文。",
            &["零GC", "合批", "显存释放"],
        ),
        rule(
            "r7-4",
            "ch7-engineering",
            "R7.4",
            "`GP_GAME_SDK v1` 全钩子判空闭环 + `preserveDrawingBuffer: true`",
            PromptRulePriority::Must,
            PromptTargetSection::Tech,
            "明确要求渲染器开启 `preserveDrawingBuffer: true` 支持截图画廊，全量判空接入 `window.GamePlatform?.` 的暂停/恢复/重开/音频/主题/存档/高分/遥测钩子，并保留 `F11` 给平台沉浸全屏。",
            "做完后接一下平台存档和排行榜就行。",
            "WebGLRenderer 开启 `{ antialias: true, preserveDrawingBuffer: true }`；全量 `window.GamePlatform?.` 判空（脱离平台自动回退 `localStorage`），完整闭环 `onPause`（停 `rAF`/挂起音频/落盘）、`onResume`、`onRestart`、`onAudioChange`、`onThemeChange`、`saveState/loadState`、`submitScore` 与 `reportTelemetry({ fps, frameMs, drawCalls })`；保留 `F11` 全屏。",
            "漏掉 `preserveDrawingBuffer: true` 会让平台截图画廊截出纯黑 PNG；漏掉 `onPause` 会让后台保活游戏持续吃满 GPU。",
            "平台 5 款内置 3D 游戏全部通过该闭环实现后台零空耗秒切、实时 FPS/DrawCall 监控、截图画廊与三主题联动。",
            "## GP_GAME_SDK v1 接入必检项\n- 开启 `preserveDrawingBuffer: true` 支持平台截图画廊；\n- 判空接全 `onPause`/`onResume`/`onRestart`/`onAudioChange`/`onThemeChange`/`saveState`/`loadState`/`submitScore`/`reportTelemetry`，留出 `F11` 给平台全屏。",
            &["GP_GAME_SDK", "截图", "保活暂停"],
        ),

        // ==================== 第 08 章：双总监多视角看图验收与复盘闭环 ====================
        rule(
            "r8-1",
            "ch8-verification",
            "R8.1",
            "把“6+ 多机位验收截帧清单”直接写进提示词，用验收倒逼设计",
            PromptRulePriority::Must,
            PromptTargetSection::Tech,
            "在提示词末尾前置定义本游戏必采的验收机位（首屏基准、低角/正侧检视、近景特写、夜景/切换氛围、高潮中段、同机位复原对照、窄屏折叠与展开、400×250 封面缩略图）。",
            "开发完成后截一张首屏图确认能正常运行即可。",
            "必采验收矩阵：① 晴日默认首屏；② 低角/正侧结构检视；③ 近景材质/交互特写；④ 夜景或第二氛围；⑤ 核心高潮中段与峰值态；⑥ 同机位复原对照帧；⑦ 窄屏 412×844 折叠与展开；⑧ 800×500 与 400×250 封面缩略图。",
            "只看默认首屏会放过 80% 的真实视觉硬伤——低角泛白、夜景死黑、复原残影、窄屏遮挡与缩略图裁切只有多机位才能彻底暴露。",
            "步骤 7.14 靠 14 组多机位实跑对比图，精准揪出了低角高频锡箔、复眠残波、山帽断面法线反向与 400×250 封面裁切 4 项高危问题。",
            "## 多机位实跑验收矩阵（写入提示词末尾）\n- 必采 8 类成图：首屏基准、低角/正侧结构检视、近景材质特写、夜景/副氛围、高潮中段与峰值、同机位复原对照、窄屏折叠/展开、400×250 封面缩略图。",
            &["验收清单", "多机位", "防盲区"],
        ),
        rule(
            "r8-2",
            "ch8-verification",
            "R8.2",
            "技术总监（Carbon）六维代码与性能闭环：零 P0/P1、零 GC、零告警",
            PromptRulePriority::Must,
            PromptTargetSection::Tech,
            "完成编码后必须派发 `Gemini Carbon (High)` 独立只读子 Agent 按六维标准（没 Bug、没遗漏、最简不冗余、分层分明、内聚解耦、规范当前态中文注释）审查，叠加数值稳定与零 GC 审计，修通复审。",
            "跑通没有红字报错就可以直接合并发布了。",
            "由 `Gemini Carbon (High)` 执行独立只读六维审查 + 数值稳定性/显存释放/原创性核查，全部 P0–P3 逐项修复并补跑复审直至明确「通过」，严禁静默降级替换非 Carbon 模型。",
            "很多致命隐疾（异步存档竞态、中途反转跳变、暂停态不刷新、显存泄漏、热循环 GC）在短期点几下时不会立刻报错，却会被独立高思考审查一网打尽。",
            "步骤 7.14 Carbon 两轮审查揪出深色启动竞态、WAKING↔SETTLING 高度跳变、暂停调光失灵与 `sunLight.dispose()` 遗漏，全部闭合后一次通过。",
            "## 技术总监闭环要求\n- 交付前必经 `Gemini Carbon (High)` 独立六维代码、数值稳定性、零 GC 与显存释放审查；\n- 所有 P0/P1 与高价值 P2 闭环修复并复审通过后再入库。",
            &["Carbon", "代码审查", "六维标准"],
        ),
        rule(
            "r8-3",
            "ch8-verification",
            "R8.3",
            "美术总监（Claude Opus 5.5）真机看图多轮精修，严禁无图盲审",
            PromptRulePriority::Must,
            PromptTargetSection::Art,
            "把真实渲染采集的多视角高清图交给扮演美术总监的 `Claude Opus 5.5`，按颜色、光影、透视、画面效果、美术风格、设计感六维严苛审图，按 P0→P3 逐轮修复并重拍复审，直至零 P0/P1/P2。",
            "让 AI 读一遍 Shader 和颜色代码，评估一下画面好不好看。",
            "严格禁止无图盲审：每次视觉改动后重新渲染全套对比截图送审 Claude Opus 5.5，逐项压榨体量、材质通透度、夜景层次、HUD 呼吸感与缩略图可读性，通常 2～3 轮即可跃升至画册级。",
            "代码里的数字与屏幕上的真实像素观感往往天差地别——只有直接盯着真实渲染像素逐轮修正，才能稳定做出真正“好看”的作品。",
            "《果冻海屿》V2 经 Claude Opus 5.5 三轮 14 图严苛审修，清零全部 1 项 P0、5 项 P1、9 项 P2 视觉瑕疵，最终画面与体验均获明确放行。",
            "## 美术总监看图闭环要求\n- 严禁无图盲审！必须交付真实多机位截图给 `Claude Opus 5.5` 做六维视觉审查；\n- 按 P0→P3 修复光照/材质/几何/HUD/封面后重拍复验，直至零 P0/P1/P2 正式通过。",
            &["Opus", "看图审核", "视觉收敛"],
        ),
        rule(
            "r8-4",
            "ch8-verification",
            "R8.4",
            "每做完一款游戏，立刻把新踩的视觉/物理坑沉淀进本规范页",
            PromptRulePriority::Quality,
            PromptTargetSection::All,
            "把后续步骤 8～14（竞速赛道平行传输、2-Bone 解析 IK、纯 GLSL SDF、锦鲤 Boids、赛璐璐描边、对数深度航天、单火把 Chiaroscuro）中发现的新规律，随时通过本页「新增经验规则」沉淀为团队资产。",
            "每次做完一款新游戏就把复盘留在聊天记录里，下一款又重新踩一遍同样的坑。",
            "每款游戏终验后花 3 分钟，将本轮最值钱的 1～3 条正反提示词对照与案例实证写入本页「自定义补充规则」（自动原子持久化并同步给 MCP AI 助手），让规范库越用越强。",
            "不同题材会暴露不同专属坑点（如样条赛道翻转、高空 Z-fighting、背面膨胀描边断线）；持续沉淀能让后续新游戏的首轮出图质量节节攀升。",
            "本页面本身就是步骤 7 三代实战经验的体系化沉淀起点，已原生支持私有目录原子保存与 MCP 读取，持续服务步骤 8～14 与全部自研创意。",
            "## 复盘反哺机制\n- 每完成一款游戏双总监终验，提炼 1～3 条新踩坑的正反提示词对比写入「提示词规范」自沉淀规则库；\n- 下一次 `/game-dev` 自动消费最新内置 + 自沉淀规范，持续抬高首轮成图基线。",
            &["经验沉淀", "持续演进", "复用"],
        ),
    ]
}

pub fn builtin_templates() -> Vec<PromptGuideTemplate> {
    vec![
        PromptGuideTemplate {
            id: "tpl-5block-skeleton".to_string(),
            title: "5 块高分游戏提示词标准骨架（新项目起稿直接套用）".to_string(),
            badge: "全套起稿".to_string(),
            target_section: PromptTargetSection::All,
            description: "内置核心记忆点、量化比例、反模式红线、显示空间/Alpha 不变式、物理边界、离线 60+ FPS 与多机位验收清单，可直接粘贴到「02 提示词工坊」逐块填空。".to_string(),
            content: r#"# 《游戏名称》高质量 AI 开发提示词骨架

## 00. 创意先行（灵魂奇观与美学定调）
- **一句话核心画面**：【用一句画面感极强的话写清主角、舞台与核心爽点】
- **前 30 秒灵魂记忆点**：① 【视觉奇观】；② 【最高频交互爽点】
- **视觉定位**：【如：日系博物微缩摄影 / 宫崎骏手绘海岸 / 单火把 Chiaroscuro 暗黑地牢】
- **原创红线**：仅沉淀原理规格，严禁照搬任何外部仓库源码或原版文案。

## 01. 玩法提示词（面向技术总监）
- **核心循环与操控**：【明确操作键位、手感想象与爽感反馈】
- **物理/数学不变量**：【固定步长 `dt <= 0.033`；波场/弹簧写明子步与黏性阻尼；机械/角色写明解析 IK 或 `v = ω·R`】
- **分区交互互斥**：【拖交互区锁镜 / 拖空白旋镜 / 单击聚焦 / 双击联动，互不抢焦点】
- **大事件时间轴与可逆性**：【分阶段百分比节奏 + 任意时刻平滑反转无跳变 + 规定秒数完全复原】

## 02. 美术资产提示词（面向美术总监）
- **相机先定调**：【正交/透视、默认方位角与俯角、俯仰/缩放限位、窄屏按宽兜底】
- **量化比例锚点**：【主体宽:厚比、纵深占比、主角占画幅百分比、留白区占比 `65%–70%`】
- **精确色板与面积占比**：
  - 背景三段渐变（显示空间直出，严禁走 ACES 压灰）：日间 `#... → #... → #...` / 夜间 `#... → #... → #...`；
  - 主体浅/中/深三色标 + 静息高饱和点缀 `≤3.5%`。
- **明确视觉反模式（严禁触犯）**：
  - 严禁【扁薄体块 / 厚不透明外罩 / 无坑假掀盖 / 硬板枝叶 / 方块直拼主角】；
  - 严禁【实心白球粒子 / 规则贴纸斑纹 / 滥用昂贵 `transmission`】。
- **光影材质与封面**：离线 `PMREMGenerator` 暖棚拍反射、`clearcoat + sheen + iridescence + 菲涅耳` 低开销质感、白昼关灯具泛光/入夜加冷蓝托底光；`cover.svg` 仅用 `viewBox` + `preserveAspectRatio="xMidYMid meet"` 确保 `400×250` 缩略图清晰。

## 03. 界面与交互（UI / HUD）
- 开屏第一帧即活跃 3D 主场景（严禁全黑全屏弹窗遮挡）；
- 浮卡宽度【如 252px】且与 3D 主体留 `≥40px` 呼吸距；滑块严格左暗/弱 → 右亮/强；
- 适配平台 `light`/`dark`/`warm_beige` 三主题文字对比度；窄屏 `412×844` 收折底抽屉并保留核心快捷按钮；暂停定格期间调光/换肤/显隐即时生效。

## 04. 音频与声景（纯 Web Audio 程序化合成）
- 列出 4～6 路程序化声景（环境底噪、核心操作 SFX、与物理/动画帧级同步的大事件音效）；
- 首次交互惰性解锁 `AudioContext`，主总线串联 `DynamicsCompressorNode` 防爆音，严格联动平台静音与主音量。

## 05. 技术与平台工程（离线 60+ FPS 与多机位验收）
- 100% 离线纯 Web Three.js r175（`importmap` 映射 `/__shared__/three/three.module.min.js`，零 CDN、零 `three/addons/`、零 Tauri 耦合）；
- 常驻全光源零重编译 + 启动全管线 PSO 预热 + `InstancedMesh`/对象池零 GC + 隔帧阴影 + 自适应 DPR + 完整 `dispose()`；
- 透明背景所有加色层强制 `blendSrcAlpha = Zero, blendDstAlpha = One`；
- 接入 `window.GamePlatform?.` 全钩子并开启 `preserveDrawingBuffer: true`；
- **必采 8 视角验收清单**：首屏基准、低角/正侧结构检视、近景材质特写、夜景/副氛围、高潮中段与峰值、同机位复原对照、窄屏折叠/展开、`400×250` 封面缩略图。"#.to_string(),
        },
        PromptGuideTemplate {
            id: "tpl-antipattern-block".to_string(),
            title: "3D 视觉反模式红线块（直接粘贴进「02 美术资产」）".to_string(),
            badge: "反模式护栏".to_string(),
            target_section: PromptTargetSection::Art,
            description: "浓缩实战中最高频的 10 条 AI 塑料感与光学翻车禁令，贴进任何 3D 游戏的 02 美术提示词即可显著抬升首轮出图下限。".to_string(),
            content: r#"## 明确视觉反模式红线（严禁触犯）
1. **禁形容词敷衍体量**：所有核心体块与主角必须遵循明确宽厚比与画幅占比，严禁做成扁薄切片或缩成一团的小模型。
2. **禁厚实心塑料外罩与无坑假盖**：通透介质严禁用厚磨砂不透明壳遮挡内部；任何可掀/可裂结构下方必须真挖深坑并带外法线断面与底面。
3. **禁硬板枝叶与方块直拼**：植物须弯弧主轴+多对羽丝，主角与载具须曲线放样/多部件雕塑，严禁基础几何体生硬拼凑。
4. **禁实心白球粒子与机械网格贴斑**：水下气泡/星尘须用空心高光环或指数柔晕贴图+幂律聚簇；生物斑纹/岩层须用物空间 3D FBM 与抖动 Worley 连续着色。
5. **禁滥用高开销 `transmission`**：通透软体改用 `clearcoat + sheen + iridescence + opacity + 菲涅耳边亮 + 离线 PMREM 反射`，兼顾质感与 60+ FPS。
6. **禁背景走 ACES ToneMapping 压灰**：浅色暖纸/渐变天空/圆月星空必须在最终合成 Pass 的显示空间直出。
7. **禁加色特效污染 Alpha 通道**：焦散、光柱、光晕、萤火虫与金字塔 Bloom 升采样强制 `blendSrcAlpha = Zero, blendDstAlpha = One`。
8. **禁低角掠射泛白与高刷白沫雪崩**：低角菲涅耳设封顶上限（`≤0.52`）并压低微浪法线；白沫基于浪幅门控与 `dt` 指数衰减，严禁按帧累加。
9. **禁白昼亮灯珠、禁夜景死黑一片**：白昼关闭灯具自发光与光束；入夜必配冷蓝托底/轮廓光分离暗基座与夜空。
10. **禁死像素封面 SVG**：`cover.svg` 仅使用 `viewBox` + `preserveAspectRatio="xMidYMid meet"`，确保 `400×250` 缩略图下焦点无裁切且一眼可辨。"#.to_string(),
        },
        PromptGuideTemplate {
            id: "tpl-verification-block".to_string(),
            title: "双总监多视角量化验收块（直接粘贴进「05 技术工程」）".to_string(),
            badge: "验收闭环".to_string(),
            target_section: PromptTargetSection::Tech,
            description: "把 Carbon 六维代码/性能审计与 Claude Opus 5.5 多机位看图精修标准前置写死，避免交付半成品。".to_string(),
            content: r#"## 双总监多视角量化验收闭环（前置验收契约）
- **实跑必采 8 组对比成图（严禁无图盲审）**：
  1. 默认首屏基准图（核验构图重心、主体比例、暖纸防灰与 HUD 留白）；
  2. 低角 / 正侧结构检视图（核验切面纵深、低角防泛白、轮地/IK 零穿模与法线无破洞）；
  3. 近景材质与交互特写图（核验清漆高光、物空间纹理、焦点呼吸环与小卡排版）；
  4. 夜景 / 第二氛围成图（核验暗部托底光、双晕天体、多级柔光 Bloom 与灯具辉光）；
  5. 核心高潮中段与峰值连拍双帧（核验物理破坏、动态变化与双帧像素哈希互异）；
  6. 同机位复原对照帧（核验状态机完全回澄，与开屏基准像素 ΔE < 3）；
  7. 窄屏 `412×844` 折叠态与展开态双图（核验按宽兜底零裁切与折叠态快捷入口）；
  8. 封面 `cover.svg` 全尺寸与 `400×250` 大厅缩略图（核验焦点醒目无裁切）。
- **技术总监（`Gemini Carbon (High)`）放行标准**：六维代码审查零 P0/P1、波动/物理数值稳定、热循环零 GC、常驻光源零重编译、首帧 PSO 全预热、`dispose()` 全释放、全仓 5 项门禁全绿。
- **美术总监（`Claude Opus 5.5`）放行标准**：基于上述实跑高清成图六维看图多轮修通至零 P0/P1/P2，稳跑 60+ FPS（桌面实机无卡顿）且 `WM_CLOSE` 3 秒内干净退出。"#.to_string(),
        },
    ]
}

pub fn builtin_checklist() -> Vec<PromptChecklistItem> {
    vec![
        PromptChecklistItem {
            id: "chk-01".to_string(),
            index_label: "01".to_string(),
            title: "五块职责已拆清，且锁定唯一核心记忆点".to_string(),
            detail: "00 创意与 01～05 五块边界清晰，未混写；已写清前 30 秒必记住的 1 个奇观与 1 个高频爽点。".to_string(),
            target_section: PromptTargetSection::All,
        },
        PromptChecklistItem {
            id: "chk-02".to_string(),
            index_label: "02".to_string(),
            title: "相机类型、俯仰角与硬尺寸比例已量化锁死".to_string(),
            detail: "已明确正交或透视相机、宽厚比/净深比、核心主角占画幅百分比与 65%–70% 留白比例。".to_string(),
            target_section: PromptTargetSection::Art,
        },
        PromptChecklistItem {
            id: "chk-03".to_string(),
            index_label: "03".to_string(),
            title: "至少写明 4 条针对本题材的「视觉反模式红线」".to_string(),
            detail: "正面禁止薄饼切片、厚塑料外罩、无坑假盖、实心白球气泡、机械贴斑或方块拼载具等偷懒捷径。".to_string(),
            target_section: PromptTargetSection::Art,
        },
        PromptChecklistItem {
            id: "chk-04".to_string(),
            index_label: "04".to_string(),
            title: "色板给出精确 Hex、面积占比与三段渐变".to_string(),
            detail: "已写明主/辅/点缀 Hex（静息高饱和 ≤3.5%）与日夜/深浅三段色标，不靠空泛形容词。".to_string(),
            target_section: PromptTargetSection::Art,
        },
        PromptChecklistItem {
            id: "chk-05".to_string(),
            index_label: "05".to_string(),
            title: "已声明显示空间背景防灰与 Alpha 通道保护不变式".to_string(),
            detail: "亮色/渐变背景绕过 ACES ToneMapping 直出；全部加色层与 Bloom 升采样固定 `blendSrcAlpha = Zero, blendDstAlpha = One`。".to_string(),
            target_section: PromptTargetSection::Tech,
        },
        PromptChecklistItem {
            id: "chk-06".to_string(),
            index_label: "06".to_string(),
            title: "昼夜/多氛围已分开定调（白昼去泛光、入夜有托底）".to_string(),
            detail: "白昼关闭灯具自发光避免泛白；入夜明确冷蓝托底光/轮廓光与柔光辉光层次。".to_string(),
            target_section: PromptTargetSection::Art,
        },
        PromptChecklistItem {
            id: "chk-07".to_string(),
            index_label: "07".to_string(),
            title: "波动/物理写明固定步长、黏性阻尼与低角光学封顶".to_string(),
            detail: "防止变步长引发高频棋盘碎面，杜绝低掠射泛白与 240Hz 高刷屏白沫雪崩。".to_string(),
            target_section: PromptTargetSection::Tech,
        },
        PromptChecklistItem {
            id: "chk-08".to_string(),
            index_label: "08".to_string(),
            title: "大事件时间轴具备任意时刻可逆与完全回澄标准".to_string(),
            detail: "写清各阶段联动破坏、反转平滑无跳变、复原泄能归零与同机位 ΔE < 3 回归判定。".to_string(),
            target_section: PromptTargetSection::Gameplay,
        },
        PromptChecklistItem {
            id: "chk-09".to_string(),
            index_label: "09".to_string(),
            title: "分区射线交互互斥、滑块直觉方向与暂停态响应已约定".to_string(),
            detail: "交互区锁镜不与轨道相机打架；昼夜/强弱左暗右亮带存档迁移；暂停定格仍响应调光换肤。".to_string(),
            target_section: PromptTargetSection::UiHud,
        },
        PromptChecklistItem {
            id: "chk-10".to_string(),
            index_label: "10".to_string(),
            title: "开屏第一帧即高光、HUD 避让留白且窄屏零裁切".to_string(),
            detail: "无全黑弹窗挡屏；宽屏留 ≥40px 呼吸距；窄屏 412×844 按宽兜底并保留折叠态主按钮；三主题对比度达标。".to_string(),
            target_section: PromptTargetSection::UiHud,
        },
        PromptChecklistItem {
            id: "chk-11".to_string(),
            index_label: "11".to_string(),
            title: "离线纯 Web、常驻全光源、PSO 预热、零 GC 与 SDK 全闭环".to_string(),
            detail: "零 CDN/addons/Tauri 耦合，开启 `preserveDrawingBuffer: true`，接齐 `GP_GAME_SDK v1` 与 6 路限幅 WebAudio。".to_string(),
            target_section: PromptTargetSection::Tech,
        },
        PromptChecklistItem {
            id: "chk-12".to_string(),
            index_label: "12".to_string(),
            title: "已写入 6+ 多机位验收截图清单与响应式 `cover.svg` 规范".to_string(),
            detail: "前置约定多视角实跑图驱动 Carbon + Claude Opus 5.5 双闭环，并校验 `400×250` 封面缩略图无裁切。".to_string(),
            target_section: PromptTargetSection::All,
        },
    ]
}

/// 组装完整提示词规范文档（内置权威正本 + 用户私有自沉淀规则）。
pub fn build_prompt_guide_doc(custom_rules: Vec<PromptGuideRule>) -> PromptGuideDoc {
    PromptGuideDoc {
        version: PROMPT_GUIDE_SPEC_VERSION.to_string(),
        updated_at: PROMPT_GUIDE_UPDATED_DATE.to_string(),
        source_summary: "系统提炼自《果冻海屿》初版 / V1 博物标本 / V2 原创跃升三代演进与 8+ 轮双总监（Carbon + Claude Opus 5.5）审修实战，作为 game-platform 后续全部 AI 提示词游戏开发的统一规范。".to_string(),
        chapters: builtin_chapters(),
        builtin_rules: builtin_rules(),
        custom_rules,
        templates: builtin_templates(),
        checklist: builtin_checklist(),
    }
}

/// 将完整规范（含全部内置规律、用户自定义补充规则、模板与发稿自检清单）导出为 AI 与人工均可直接消费的 Markdown 文本。
pub fn render_prompt_guide_markdown(doc: &PromptGuideDoc) -> String {
    let mut out = String::with_capacity(16 * 1024);
    out.push_str("# game-platform · AI 游戏提示词开发规范（Prompt Playbook）\n\n");
    out.push_str(&format!(
        "> 版本：`{}` ｜ 更新日期：`{}` ｜ 共 {} 章 · {} 条内置实战规律 · {} 条自沉淀补充规则\n\n",
        doc.version,
        doc.updated_at,
        doc.chapters.len(),
        doc.builtin_rules.len(),
        doc.custom_rules.len()
    ));
    out.push_str(&doc.source_summary);
    out.push_str("\n\n---\n\n");

    for ch in &doc.chapters {
        out.push_str(&format!("## 第 {} 章 · {}\n\n", ch.index_label, ch.title));
        out.push_str(&format!("> **核心心法**：{}\n\n", ch.principle));

        for r in doc
            .builtin_rules
            .iter()
            .chain(doc.custom_rules.iter())
            .filter(|item| item.chapter_id == ch.id)
        {
            let origin_tag = if r.builtin { "" } else { " · 自沉淀" };
            out.push_str(&format!(
                "### {} {} 〔{} · {}{}〕\n\n",
                r.code,
                r.title,
                r.priority.label(),
                r.target_section.label(),
                origin_tag
            ));
            out.push_str(&format!("- **规律要点**：{}\n", r.summary));
            if !r.bad_prompt.trim().is_empty() {
                out.push_str(&format!("- **❌ 踩坑写法**：{}\n", r.bad_prompt));
            }
            if !r.good_prompt.trim().is_empty() {
                out.push_str(&format!("- **✅ 高分写法**：{}\n", r.good_prompt));
            }
            if !r.why_it_works.trim().is_empty() {
                out.push_str(&format!("- **底层原因**：{}\n", r.why_it_works));
            }
            if !r.case_evidence.trim().is_empty() {
                out.push_str(&format!("- **实战印证**：{}\n", r.case_evidence));
            }
            out.push('\n');
        }
    }

    let orphan_custom: Vec<&PromptGuideRule> = doc
        .custom_rules
        .iter()
        .filter(|r| !doc.chapters.iter().any(|ch| ch.id == r.chapter_id))
        .collect();
    if !orphan_custom.is_empty() {
        out.push_str("## 补充章节 · 团队自沉淀经验\n\n");
        for r in orphan_custom {
            out.push_str(&format!(
                "### {} {} 〔{} · {}〕\n\n",
                r.code,
                r.title,
                r.priority.label(),
                r.target_section.label()
            ));
            out.push_str(&format!("- **规律要点**：{}\n", r.summary));
            if !r.bad_prompt.trim().is_empty() {
                out.push_str(&format!("- **❌ 踩坑写法**：{}\n", r.bad_prompt));
            }
            if !r.good_prompt.trim().is_empty() {
                out.push_str(&format!("- **✅ 高分写法**：{}\n", r.good_prompt));
            }
            out.push('\n');
        }
    }

    out.push_str("## 附录 A · 提示词发稿前 12 项必检清单\n\n");
    for item in &doc.checklist {
        out.push_str(&format!(
            "- [ ] **{} · {}**（{}）：{}\n",
            item.index_label,
            item.title,
            item.target_section.label(),
            item.detail
        ));
    }

    out.push_str("\n## 附录 B · 即拷标准模板块\n\n");
    for tpl in &doc.templates {
        out.push_str(&format!("### {}（{}）\n\n", tpl.title, tpl.badge));
        out.push_str(&tpl.content);
        out.push_str("\n\n");
    }

    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn builtin_prompt_guide_is_complete_unique_and_exportable() {
        let doc = build_prompt_guide_doc(Vec::new());
        assert_eq!(doc.chapters.len(), 8);
        assert_eq!(doc.builtin_rules.len(), 32);
        assert_eq!(doc.templates.len(), 3);
        assert_eq!(doc.checklist.len(), 12);

        let chapter_ids: HashSet<&str> = doc.chapters.iter().map(|c| c.id.as_str()).collect();
        let mut rule_ids = HashSet::new();
        for r in &doc.builtin_rules {
            assert!(chapter_ids.contains(r.chapter_id.as_str()), "无效章节：{}", r.chapter_id);
            assert!(rule_ids.insert(r.id.as_str()), "重复规则 ID：{}", r.id);
            assert!(!r.title.trim().is_empty());
            assert!(!r.summary.trim().is_empty());
            assert!(!r.bad_prompt.trim().is_empty());
            assert!(!r.good_prompt.trim().is_empty());
            assert!(!r.why_it_works.trim().is_empty());
            assert!(!r.case_evidence.trim().is_empty());
            assert!(!r.copy_snippet.trim().is_empty());
            assert!(r.builtin);
        }

        let md = render_prompt_guide_markdown(&doc);
        assert!(md.contains("第 01 章"));
        assert!(md.contains("第 08 章"));
        assert!(md.contains("R5.1"));
        assert!(md.contains("附录 A · 提示词发稿前 12 项必检清单"));
        assert!(md.contains("附录 B · 即拷标准模板块"));
    }
}
