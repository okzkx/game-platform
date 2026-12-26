# 施工计划：AI 提示词游戏开发规范页与经验沉淀闭环

本计划用于把步骤 7 多轮实战沉淀的「高质量 AI 游戏提示词编写规律」正式落地为 `game-platform · 游戏创意中心` 的独立「提示词规范」专页与双宿知识接口，为后续步骤 8～14 及所有新游戏创意提供统一、离线、可检索、可复制且可持续追加经验的开发标准，明确不碰既有内置游戏本体与云端联网接口。

> 状态：**⬜ 已立案待开工（2026-12-26）** ｜ 归属：[步骤 15：AI 提示词游戏开发规范页与经验沉淀闭环](README.md) ｜ 编号：步骤 `15`（分段 `15.1`～`15.3`）

---

## 一、当前现状核实

1. **顶栏主视图与项目内流程现状**：
   - 主视图枚举当前包含 `Workbench`、`Design`（兼容旧偏好自动映射到工作台 `prompts` 页签）、`Manage`、`Hall`、`Monitor`，属实（出处：`src/model/prefs.rs`、`ui/src/types.ts`、`ui/src/App.tsx`）。
   - 顶栏中部导航当前展示 3 个主视图页签（`项目工作台`、`游戏大厅`、`运行与战绩`），40px 高度下宽度余量充足，增加第 4 个 `提示词规范` 页签不会造成 `100%` 或 `130%` 缩放拥挤，属实（出处：`ui/src/components/TopBar.tsx`、`ui/src/styles/shell.css`）。
   - 快捷键 `Ctrl+1`～`Ctrl+4` 分别对应项目工作台、02 提示词工坊、游戏大厅、运行与战绩，空闲键位 `Ctrl+5` 可平滑分配给「提示词规范」，同时接入 `Ctrl+K` 全局检索与 `Ctrl+/` 快捷键速查表，属实（出处：`ui/src/App.tsx`、`ui/src/shortcuts.ts`、`ui/src/components/PaletteModal.tsx`、`ui/src/components/ShortcutsModal.tsx`）。
2. **提示词技巧与工作流现状**：
   - `02 提示词工坊` 内目前仅有一个紧凑的「6 步反推技巧」折叠抽屉，信息容量有限，缺少体系化的分章规律、好坏写法对照、量化参数红线、即拷反模式/验收模板，也无法沉淀跨项目的通用自定义规范，属实（出处：`ui/src/designPresets.ts`、`ui/src/components/project/ProjectPromptsTab.tsx`）。
   - 平台已具备成熟的纯 Rust 原子持久化与 `.bak` 自愈工具（`atomic_write_utf8`、`read_json_with_bak_recovery`）、Tauri 薄命令转发（`src-tauri/src/commands/mod.rs`、`src-tauri/src/lib.rs`）及 SEP-1865 MCP 双宿工具分发（`src/mcp/tools.rs`、`ui/src/mcp/mcpGameTransport.ts`），可直接复用零破坏扩展，属实（出处：`src/storage/atomic.rs`、`src/storage/registry.rs`、`src/mcp/tools.rs`、`src-tauri/src/lib.rs`）。
3. **实战经验正本已完整可溯**：
   - 步骤 7《果冻海屿》历经初版（`7.1`～`7.4`）、V1 博物标本（`7.7`～`7.10`）与 V2 原创跃升（`7.11`～`7.14`）三代实战及 8+ 轮双总监审修，完整沉淀了 8 大类 32 条可量化、可验证的提示词规律（量化比例、视觉反模式红线、Hex/显示空间/Alpha 不变式、流体黏性/掠射角/可逆复眠物理边界、高密度生态与收放节奏、分区交互/直觉 HUD/响应式封面、离线 60+ FPS 工程护栏与双总监多机位验收闭环），属实（出处：`.agents/steps/7-果冻海屿IslandJelly/反推设计提示词：果冻海屿V2精进规范.md`、`7.10` 与 `7.14` 段 README）。

---

## 二、分段拆解与验收标准

### 段 `15.1`：纯 Rust 提示词规范底座与双宿接口

- **一句话目标**：在纯 Rust 核心建立权威内置规范正本与自定义补充规则原子存储，打通 Tauri 与 SEP-1865 MCP 双宿接口，并同步文档与 `/game-dev` Skill。
- **交付内容**：
  1. `15.1.1` 纯 Rust 模型、内置规范库与私有原子存储：
     - 扩展 `MainView::PromptGuide`（`src/model/prefs.rs`），新增 `src/model/prompt_guide.rs` 定义章节、内置规则（含优先级、目标提示词板块、核心规律、反例/正例对比、原理与案例实证、即拷提示词片段）、即拷模板、发稿前自检清单及用户自定义规则结构；
     - 新增 `src/runtime/prompt_guide_builtin.rs` 收纳完整 8 章 32 条实战规律、3 套即拷模板（5 块高分提示词骨架 / 3D 视觉反模式红线块 / 双总监多机位验收基准块）、12 项发稿自检清单以及完整 Markdown 规范拼装器；
     - 新增 `src/storage/prompt_guide.rs` 实现私有目录 `%LOCALAPPDATA%\game-platform\prompt-guide-custom.json` 原子读写与 `.bak` 损坏自愈，在 `GamePlatformService` 提供 `get_prompt_guide`、`upsert_custom_prompt_rule`、`delete_custom_prompt_rule`、`export_prompt_guide_markdown` 及完整单测。
  2. `15.1.2` Tauri/MCP 双宿接口与项目规范联动：
     - 在 `src-tauri/src/commands/mod.rs`、`src-tauri/src/lib.rs` 暴露对应薄命令转发；
     - 在 `src/mcp/tools.rs` 暴露 `game_get_prompt_guide`、`game_upsert_prompt_rule`、`game_delete_prompt_rule`、`game_export_prompt_guide_markdown`，扩展 `open_game_platform` 支持 `initialView: "prompt_guide"`，在 `src/mcp/server.rs` 补齐 MCP 往返单测；
     - 生成项目级权威静态参考 `docs/ai-game-prompt-spec.md`，并更新 `.agents/skills/game-dev/SKILL.md` 必读上下文与前置设计检查，确保后续 AI 开发天然遵照本规范。
- **独立验收（判定线草案）**：
  - `npm run check:arch` 零违规（纯 Rust `src/` 零 `tauri::*`）；
  - `cargo clippy --workspace --all-targets -- -D warnings` 零告警；
  - `cargo test --workspace` 全绿（覆盖内置 8 章 32 条完整性、自定义规则增删改、`.bak` 损坏自愈、Markdown 导出及 MCP stdio 工具往返）。
- **明确不碰什么**：本段不改动前端 React 页面与 CSS 样式（留给 `15.2`）。

### 段 `15.2`：提示词规范专页与工坊双向联动

- **一句话目标**：在游戏创意中心落地暖纸编辑风独立「提示词规范」专页，支持双宿（Tauri + MCP）运行、全文检索筛选、好坏对照、一键复制模板、发稿自检清单与自定义经验沉淀，并与「02 提示词工坊」双向直达。
- **交付内容**：
  1. `15.2.1` 前端类型、双宿传输与主壳导航集成：
     - 更新 `ui/src/types.ts`、`ui/src/transport.ts`（`TauriGameTransport` + `MockGameTransport` 内置一致离线回退数据）、`ui/src/mcp/mcpGameTransport.ts`；
     - 更新 `TopBar.tsx` 新增「提示词规范」第 4 个主视图页签，更新 `App.tsx`（含 `--view=prompt_guide` 启动直达与 `Ctrl+5` 快捷键）、`shortcuts.ts`、`PaletteModal.tsx`；
     - 在 `ProjectPromptsTab.tsx` 操作条及 6 步反推技巧抽屉内新增「完整提示词规范」直达入口，支持从项目工坊与规范专页双向丝滑往返。
  2. `15.2.2` 「提示词规范」专页 UI、暖纸三主题样式与前端测试：
     - 新建 `ui/src/components/PromptGuideView.tsx` 与 `ui/src/components/PromptRuleModal.tsx`，实现：紧凑概览头（8 章 / 32 条 / 自沉淀计数 + 一键复制完整 AI 规范 / 复制反模式红线块 / 新增经验规则 / 返回项目工坊）、实时关键词检索 + 目标板块与级别筛选胶囊、三模式切换（「规范正文（左侧粘性章节目录 + 右侧卡片流）」「好坏提示词对照表」「即拷模板与 12 项发稿自检清单」）、单条/整章复制、自定义规则新增/编辑/删除（持久化落盘）；
     - 在 `ui/src/styles/shell.css` 中按 `.gp-root` 命名空间编写暖纸/深色/羊皮纸三主题一致样式，严格保证纵向滚动子项 `flex-shrink: 0` 与 `130%` 缩放零挤压截断；
     - 新增 `ui/src/components/PromptGuideView.test.tsx` 并在 `ui/src/App.test.tsx` 增加端到端视图跳转、检索筛选、自沉淀规则与工坊联动单测。
- **独立验收（判定线草案）**：
  - `npm run check:arch`、`npm run typecheck`、`npm run test`、`npm run build`、`npm run build:mcp` 全部一次通过，且 `dist-mcp/index.html` 零 `@tauri-apps/*` 与零 `__TAURI_INTERNALS__` 残留。
- **明确不碰什么**：本段不做最终 Release 打包与双总监审修终验（留给 `15.3`）。

### 段 `15.3`：双总监审修、全仓门禁与双宿真机终验

- **一句话目标**：以最高工程与视觉标准完成代码与界面双审核修复，产出最新双宿 Release 产物并在独立桌面端 `game-platform.exe` 实机全链路验收。
- **交付内容**：
  1. `15.3.1` 双总监独立审修（`Gemini Carbon (High)` `/code-review` + `Claude Opus 5.5` `/art-review`）：
     - 派发 `Gemini Carbon (High)` 审查步骤 15 全部 Rust/TS 改动，落实全部有效修复并复审通过；
     - 构建并实跑 `game-platform.exe`，采集暖纸 100%、暖纸 130% 缩放、深色模式、好坏对照视图、模板自检视图与 `02 提示词工坊` 联动多视角高清截图，交由 `Claude Opus 5.5` 看图审核并落实排版/对比度/信息密度精修直至通过。
  2. `15.3.2` 全仓 5 项门禁、双宿增量 Release 构建与独立桌面端真机终验：
     - 跑通 `npm run check:arch`、`npm run typecheck`、`npm run test`、`cargo clippy --workspace --all-targets -- -D warnings`、`cargo test --workspace`；
     - 运行 `scripts/build-release.ps1` 更新 `game-platform.exe`、`game-platform-mcp.exe` 与 `dist-mcp/index.html`；
     - 隔离 `--state-dir` 实跑 `target/release/game-platform.exe`，验证「提示词规范」页面展示、筛选、好坏对照、模板复制、自定义规则新增持久化重启回读、与 `02 提示词工坊` 双向跳转，并验证 `WM_CLOSE` 3 秒内以 `ExitCode = 0` 干净退出。
- **独立验收（判定线草案）**：
  - Carbon 与 Claude Opus 5.5 双审核通过（零 P0/P1）；全仓 5 项门禁与双宿 Release 构建全绿；真机桌面端全流程验收与 `WM_CLOSE` 干净退出全绿。
- **明确不碰什么**：严禁无图盲审 UI 或静默替换 Carbon 模型；绝不触碰用户真实 `%LOCALAPPDATA%\game-platform\` 生产数据（实测一律用独立临时 `--state-dir`）。
