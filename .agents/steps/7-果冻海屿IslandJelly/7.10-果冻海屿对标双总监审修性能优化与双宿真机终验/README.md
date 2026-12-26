---
schema: agy-steps/v1
kind: segment
id: "7.10"
step: 7
title: 果冻海屿对标双总监审修、性能优化与双宿真机终验
status: completed
status_label: 收官
summary: 完成 12 视角 WebGL2 隔离采集、Carbon 六维代码与性能 3 轮终审通过、Claude Opus 5.5 对标博物标本 3 轮看图终审通过、全仓前后端与 Rust 门禁全绿、双宿增量 Release 构建以及独立桌面版《果冻海屿》单卡五页全链路与 240 FPS 实机终验
---

# 7.10 果冻海屿对标双总监审修、性能优化与双宿真机终验

> 状态：**✅ 收官**（2026-12-26 已验收）｜ 上级：[步骤 7：果冻海屿（Island Jelly）](../README.md)

## 计划

在隔离环境中实跑采集全套 6 大核心视角与唤醒动态连拍高清成图，完整跑通技术总监 Carbon（代码质量 + 零卡顿性能优化）与美术总监 Claude Opus 5.5（逐项对标博物树脂标本质感看图精修）双审核闭环，最终在新的「单项目五页工作台」中完成全仓门禁、双宿增量 Release 构建与独立桌面版 `game-platform.exe` 端到端真机终验。

### 打算怎么做

1. **小步 `7.10.1`**：隔离实跑采集全套核心视角与近景特写高清成图；执行 `Gemini Carbon (High)` `/code-review` 六维审查与性能合批优化（常驻全光源、全管线首帧预热、真实单帧 DrawCall 遥测、大规模 `InstancedMesh` 合批、负缩放镜像绕序修复与热循环零 GC 分配），并执行 `Claude Opus 5.5` `/art-review` 六维对标看图多轮精修，直至双总监均复审通过。
2. **小步 `7.10.2`**：修复 `design.json` 校验细节，跑通 `node --check`、`npm run check:arch`、`npm run typecheck`、`npm run test`、`cargo clippy --workspace --all-targets -- -D warnings`、`cargo test --workspace` 与 `scripts/build-release.ps1` 双宿构建，并在独立桌面版 `game-platform.exe` 端到端实测《果冻海屿》单卡无损合体、五页流转、240 FPS 实时双帧像素哈希互异与 `WM_CLOSE` 退出终验。

### 明确不碰什么

- 绝不无图盲审美术或静默替换 Carbon；绝不触碰其余 7 款未开工游戏目录。

## 结果

本段已全面达标收官：

- **技术总监（`Gemini Carbon (High)`）3 轮六维审查通过**：零残余 P0/P1/P2/P3 问题。落实 `mergeColorGeometries` UV 保留与负行列式绕序自动翻转、左右大螯共用几何防背面剔除、休眠隐藏巨蟹与全管线首帧 PSO 预热（含巨蟹、碎土、夜间 20 枚萤火虫与 3-Pass 后期）、生态/棕榈/灯塔/光柱大规模合批、热循环零对象分配、深色主题异步存档防覆盖、`disposeAll()` 全资源释放与规范当前态中文注释。
- **美术总监（`Claude Opus 5.5 High`）3 轮真机看图审核通过**：逐张实审 11 张最新成图（含午夜岸线荧光近景、巨蟹正面眼柄珠眼口器近景、白昼拖水涟漪瞬间、移动端 420px 与封面），零 P0/P1/P2 问题。彻底消除午夜水面泛青条纹与白色眼球观感，重塑立起珊瑚眼柄与深棕釉面珠眼、贴合前唇口器、右大螯安全边界、暖金沙赭浊度、细腻玄武岩剖面与清晰白昼水彩泡沫涟漪。
- **全仓门禁与双宿 Release 构建全绿**：全部 13 份 `.js` 零语法错、10 份内置 `*.json` 解析全通、`npm run check:arch`（构建前后均通过）、`tsc --noEmit` 零报错、`vitest` 7 文件 16/16 通过、`cargo clippy --workspace --all-targets -- -D warnings` 零告警、`cargo test --workspace` 28/28 通过；双宿产出 `dist-mcp/index.html`（675 KB）、`game-platform-mcp.exe`（3.38 MB）、`game-platform.exe`（11.81 MB）。
- **独立桌面版真机五页全链路终验通过**：隔离 `--state-dir` 注入历史分裂构想 `design_57002e46a3d782fe` 后启动，确认自动无损合体为左侧唯一《果冻海屿》卡片（完整保留收藏、高分 `688`、存档槽与合集映射）；DPI 感知 `PrintWindow` 逐页核验 `01 创意先行`、`02 提示词工坊`（默认预览优先 5/5 块 9142 字）、`03 AI 开发`（19 文件清点 + 封面）、`04 运行游玩`（实机稳跑 `240 FPS · 4.2 ms`，双帧 SHA-256 像素哈希互异 `26E93A35F1` ≠ `8681BF9480`，自动潮汐水位由 `81` 自然回落至 `57`）、`05 数据记录`；全场景 `WM_CLOSE` 均在 `63–105 ms` 内以 `ExitCode = 0` 干净退出且零残留进程。

## 任务与记录

| 编号 | 打算做什么 | 结果 |
|---|---|---|
| 7.10.1 | 实跑采集 12 视角（含 3 组近景特写）高清成图，完成 Carbon 六维代码与性能合批优化（3 轮终审通过）及 Claude Opus 5.5 博物标本看图多轮精修（3 轮终审通过） | 已完成，WebGL2 实测 216–240 FPS、首醒峰值 `8.2 ms`、0 报错 0 警告，双总监均给出 `通过`（`ca3645c`） |
| 7.10.2 | 修复内置 `design.json` 转义细节，跑通全仓前后端与 Rust 门禁、双宿增量 Release 构建，以及独立桌面版单卡合体五页全链路 + 240 FPS 双帧连拍 + `WM_CLOSE` 终验 | 已完成，全仓门禁（28 Rust / 16 Vitest / clippy / arch）与双宿 Release 全绿，桌面真机 5 页实跑与 `WM_CLOSE ExitCode=0` 验收通过（`3190900`） |

## 详细材料

- [反推设计提示词：果冻海屿 Tidepool Jelly 复刻规范](../反推设计提示词：果冻海屿TidepoolJelly复刻规范.md)
- [施工计划：果冻海屿对标 Tidepool Jelly 提示词复刻升级](../施工计划：果冻海屿对标TidepoolJelly提示词复刻升级.md)
- [步骤 7 总览](../README.md)
