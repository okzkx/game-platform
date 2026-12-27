---
schema: agy-steps/v1
kind: segment
id: "12.4"
step: 12
title: 双总监审核修复与双宿真机终验
status: completed
status_label: 收官
summary: 隔离实跑采集 8 视角高清成图（机库、穿拱门双帧、战机墨线特写、飞弹爆炸、飞艇 Boss 激战与黄昏深色氛围），完成 Carbon 六维与 Claude Opus 5.5 双终审（零 P0/P1/P2）、双宿真机终验及经验沉淀
---

# 12.4 双总监审核修复与双宿真机终验

> 状态：**✅ 收官**（2026-12-27 完成双总监三轮审修、全仓五项门禁与真机桌面端终验）｜ 上级：[步骤 12：柴油朋克空战王牌（Sky Raiders）](../README.md)

## 计划

隔离实跑采集 8 视角高清成图（机库、穿拱门双帧、战机墨线特写、飞弹爆炸、飞艇 Boss 激战与黄昏深色氛围），完成 Carbon 六维与 Claude Opus 5.5 双终审（零 P0/P1/P2）、双宿真机终验及经验沉淀。

### 打算怎么做

1. **小步 `12.4.1`**：隔离 `--state-dir` 实跑采集全部 **8 视角高清成图**（1 开屏 3D 机库选机台、2 晴空穿飞海蚀拱门空战双帧连拍验像素哈希互异、3 三战机近景赛璐璐与墨线桨盘特写、4 红外锁定导弹与漫画爆炸瞬间、5 80 单位《利维坦号》Boss 多部位冒烟激战、6 深色主题黄昏红霞空战、7 窄屏 `412×844` 触控 HUD 与 Boss 血条、8 `400×250` `cover.svg` 缩略图），执行 `Gemini Carbon (High)` `/code-review` **六维审核**（含对象池零 GC/描边绕序/显存/原创审计）修复与复审。
2. **小步 `12.4.2`**：执行 `Claude Opus 5.5` `/art-review` 六维看图审核与赛璐璐色阶/分层墨线/爆炸层次精修并复拍复审至零 P0/P1/P2；跑通全仓 5 项门禁、`scripts/build-release.ps1` 与独立桌面版 `game-platform.exe` 单项目零分裂及 `WM_CLOSE` 3 秒退出终验；将 NPR 空战经验经 `game_upsert_prompt_rule` 沉淀回平台「提示词规范」（`R8.4`）。

### 明确不碰什么

- 绝不无图盲审或静默替换 Carbon；不修改平台主壳与其他游戏。

## 结果

已完成 `12.4.1` 与 `12.4.2` 全部验收闭环（`4de1d07`）：
- **技术总监（`Gemini Carbon (High)`）两轮六维代码审修清零**：修复 `game.json` `GameManifest` 契约字段、翼尖拉烟防尖刺与近镜淡出、`GP_GAME_SDK v1` 三参 `submitScore` 与 `frameMs` 遥测、WASD/鼠标操控互斥、全父链 PSO 预热、结算态持续演播、倒置炮塔 yaw、`ShaderMaterial` 片元无条件直传 `instanceColor` 恢复四色残骸与热循环零堆分配，终审零 P0/P1。
- **美术总监（`Claude Opus 5.5 High`）三轮 11 图看图审修终验通过（`✅ 通过`，零 P0/P1，并追加收口全部残余 P2 视觉打磨）**：交付自研三段硬切赛璐璐着色器（冷蓝阴影/硬切玩家暖白分离边/水平沉积砂岩带/暖橄榄黄昏草皮）、追尾可见黄铜桨盘金弧与半透明桨叶、屏幕空间 1:1 正圆低位硬切三环夕阳与紫靛天顶、单帧三段硬切动漫火球与 3 时序连拍、正向雪茄《利维坦号》/14 道紧贴黄铜肋环/实体 X 尾翼/外扩全包六边菲涅耳护盾泡、深柚木黄铜齿圈机库转盘、硬切断续碎金海面及统一品牌大间距双翼封面 `cover.svg`。
- **双宿原位对账与真机实跑全绿**：经隔离 `--state-dir` MCP 验证单项目零分裂合体（`matchedCount: 1`、`id: "sky-raiders"`、`designOriginId: "design_f477043616faef98"`、5/5 提示词完整）；实跑 `game-platform.exe --play=sky-raiders` 录得 `240 FPS · 4.2 ms · DC 44`，`1668×1060` 双帧 SHA-256 互异（`FF97048ECBC65396` vs `344CC170B0B1CCAA`），`WM_CLOSE` `85ms` 干净退出（`ExitCode=0`）；动态读盘热加载无需重编 Rust Release。
- **全仓五项门禁与 R8.4 经验沉淀**：`check:arch`、`tsc --noEmit`、`vitest 19/19`、`cargo clippy (x86_64) 0 warnings`、`cargo test (x86_64) 33/33` 全绿；经 `game_upsert_prompt_rule` 沉淀跨题材经验规则 `C05` 与 `C06`。

## 任务与记录

| 编号 | 打算做什么 | 结果 |
|---|---|---|
| 12.4.1 | 隔离实跑采集 8 视角（扩展至 11 帧含爆炸 3 时序连拍）高清成图，执行 `Gemini Carbon (High)` 六维 `/code-review` 修复与复审。 | 已完成（`4de1d07`）：全视角零控制台报错、穿拱门双帧哈希互异、窄屏 `412×844` 零溢出；Carbon 两轮复审销项全部 `2 P0 + 3 P1 + 2 P2 + 1 P3` 并补齐 `ShaderMaterial` `instanceColor` 片元直传与重复释放清理，实现零 P0/P1/P2。 |
| 12.4.2 | 执行 `Claude Opus 5.5` 六维 `/art-review` 多轮审修复拍，跑通全仓 5 项门禁、真机桌面单项目零分裂实跑与 `R8.4` 规则沉淀。 | 已完成（`4de1d07`）：`Claude Opus 5.5 High` 三轮 11 图看图复审通过（零 P0/P1）并完成残余 P2 精修；真机 `game-platform.exe` 稳跑 `240 FPS · 4.2 ms · DC 44`、单项目零分裂、双帧互异、`WM_CLOSE 85ms` 退出；5 项门禁全绿，沉淀规则 `C05`、`C06`。 |

## 详细材料

- [施工计划：柴油朋克空战王牌 3D 空战开发与双总监审验](../施工计划：柴油朋克空战王牌3D空战开发与双总监审验.md)
- [步骤 12 总览](../README.md)
- [AI 游戏提示词开发规范 v1.0（8 章 32 条）](../../../../docs/ai-game-prompt-spec.md)
