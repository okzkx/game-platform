---
schema: agy-steps/v1
kind: segment
id: "7.4"
step: 7
title: 双总监审核修复与双宿真机终验
status: completed
status_label: 收官
summary: 在隔离环境中实跑采集多视角成图与动态连拍，完整跑通 Carbon 五维代码审核与 Claude Opus 5.5 六维看图审核修复闭环，并完成全仓门禁、双宿构建与真机终验
---

# 7.4 双总监审核修复与双宿真机终验

> 状态：**✅ 收官**（2026-12-26 已合入 `step/7`）｜ 上级：[步骤 7：果冻海屿（Island Jelly）](../README.md)

## 计划

在隔离环境中实跑采集多视角成图与动态连拍，完整跑通 Carbon 五维代码审核与 Claude Opus 5.5 六维看图审核修复闭环，并完成全仓门禁、双宿构建与真机终验。

### 打算怎么做

1. **小步 `7.4.1`**：隔离 `--state-dir` 实跑采集至少 3 张真机运行成图（暖纸画廊首屏、揉捏/波纹 ≥1.5s 双帧连拍、深夜蓝眼泪与封面预览），执行 `Gemini Carbon (High)` `/code-review` 五维审核、自动修复并完成必要收口复审。
2. **小步 `7.4.2`**：执行 `Claude Opus 5.5` `/art-review` 六维看图审核与光影/材质/折射调优并重新截屏复审；跑通 `node --check`、`check:arch`、`cargo clippy`、`cargo test`、`scripts/build-release.ps1` 及独立桌面版真机终验。

### 明确不碰什么

- 绝不无图盲审美术或静默替换 Carbon 模型；不修改其余 7 款未开工游戏目录。

## 结果

已完成双总监独立审修闭环、WebView2 合批性能调优与全仓双宿真机终验（`0ca7eea`）：
- **技术总监（Gemini Carbon High）两轮 `/code-review` 终审通过**：修复多点触控与失焦指针锁死、消除划水视差并打通外壁抛投形变波、补全全部 `InstancedMesh`/纹理/光源 `dispose()`、修复 `onAudioChange` 静音互锁与 `beforeunload` 存档落盘、清理 `userEditedConfig` 异步覆盖竞态及 L1/L3 DOM 边界、引入风味切换 `dirty` 标记，复审六维全部通过。
- **美术总监（Claude Opus 5.5 High）五轮实跑看图审核终审通过**：基于 1440×900 真实 WebGL2 截屏覆盖全部 5 套风味、揉捏连拍与 480×280 封面，完成糖果透射清透度、四壁三层地质剖面与独立高对比分界条、果冻透射队列后渲染的 6 条风味互补霓虹小鱼、深夜蓝眼泪灯塔俯射暖金光束与落点光斑、柔和双层水纹环及 `cover.svg` 精绘，终审六维全部通过。
- **全仓门禁、双宿构建与真机终验全绿**：`node --check`（9 文件）、`check:arch`、`tsc --noEmit`、`vitest`（14/14）、`cargo clippy --workspace --all-targets -- -D warnings` 零警告、`cargo test --workspace`（23/23）与 `scripts/build-release.ps1` 全绿，产出 `game-platform.exe`（11.51 MB）、`game-platform-mcp.exe`（3.1 MB）与 `dist-mcp/index.html`（649.2 KB）。新增零依赖静态几何合批 `mergeStaticGeometries` 与预热跳帧后，隔离 `--state-dir` 实跑 `game-platform.exe --play=island-jelly` 稳跑 **240 FPS（4.2 ms · DC 178）**，1.8s 连拍双帧像素哈希互异（`C2C536EB325D4DA6` vs `E4CBFF5DF6002051`），发送 `WM_CLOSE` 于 45 ms 内 `ExitCode=0` 干净退出。

## 任务与记录

| 编号 | 打算做什么 | 结果 |
|---|---|---|
| 7.4.1 | 隔离 `--state-dir` 实跑采集至少 3 张真机运行成图（暖纸画廊首屏、揉捏/波纹 ≥1.5s 双帧连拍、深夜蓝眼泪与封面预览），执行 `Gemini Carbon (High)` `/code-review` 五维审核、自动修复并完成必要收口复审 | 已完成（`0ca7eea`）：采集全部 5 套风味、动态连拍与封面实跑截图，完成 Carbon 两轮代码审查与全部 P1/P2/P3 修复并获「通过」 |
| 7.4.2 | 执行 `Claude Opus 5.5` `/art-review` 六维看图审核与光影/材质/折射调优并重新截屏复审；跑通 `node --check`、`check:arch`、`cargo clippy`、`cargo test`、`scripts/build-release.ps1` 及独立桌面版真机终验 | 已完成（`0ca7eea`）：Claude Opus 5.5 五轮看图复审获「通过」；静态合批将 DrawCall 由 286 压降至 178，全仓门禁、双宿构建与 240 FPS 独立桌面版真机连拍 + `WM_CLOSE`（45 ms）全部通过 |

## 详细材料

- [施工计划：果冻海屿 3D 微缩沙盒开发与双总监审验](../施工计划：果冻海屿3D微缩沙盒开发与双总监审验.md)
- [步骤 7 总览](../README.md)
