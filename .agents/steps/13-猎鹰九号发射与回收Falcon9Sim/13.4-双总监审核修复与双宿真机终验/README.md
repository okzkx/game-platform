---
schema: agy-steps/v1
kind: segment
id: "13.4"
step: 13
title: 双总监审核修复与双宿真机终验
status: completed
status_label: 收官
summary: 隔离实跑采集 8 视角高清成图（发射台、点火双帧、Max-Q 云锥、工程相机地球弧线、180° RCS 翻转与 ASDS 落靶特写），完成 Carbon 六维与 Claude Opus 5.5 双终审（零 P0/P1/P2）、双宿真机终验及经验沉淀
---

# 13.4 双总监审核修复与双宿真机终验

> 状态：**✅ 收官**（2026-12-27 完成双总监审修、全仓门禁、真机实跑与 `C07` 规范沉淀）｜ 上级：[步骤 13：猎鹰九号发射与回收（Falcon 9 Sim）](../README.md)

## 计划

隔离实跑采集 8 视角高清成图（发射台、点火双帧、Max-Q 云锥、工程相机地球弧线、180° RCS 翻转与 ASDS 落靶特写），完成 Carbon 六维与 Claude Opus 5.5 双终审（零 P0/P1/P2）、双宿真机终验及经验沉淀。

### 打算怎么做

1. **小步 `13.4.1`**：隔离 `--state-dir` 实跑采集全部 **8 视角高清成图**（1 LC-39A 蓄势开屏、2 T-0 点火水冷白雾/马赫环/暖橙光照塔双帧连拍验像素哈希互异、3 Max-Q 凝结云锥特写、4 3 号工程相机俯瞰蔚蓝地球弧线+MECO 分离验零 Z-fighting、5 一级 180° RCS 翻转与格栅舵展开、6 ASDS 展腿稳落 `X` 靶心与结算卡、7 窄屏 `412×844` 遥测 HUD、8 `400×250` `cover.svg` 缩略图），执行 `Gemini Carbon (High)` `/code-review` **六维审核**（含对数深度/子步精度/跳段确定性/显存/原创审计）修复与复审。
2. **小步 `13.4.2`**：执行 `Claude Opus 5.5` `/art-review` 六维看图审核与尾焰层次/大气散射/直播 HUD 视觉质感精修并复拍复审至零 P0/P1/P2；跑通全仓 5 项门禁、`scripts/build-release.ps1` 与独立桌面版 `game-platform.exe` 单项目零分裂及 `WM_CLOSE` 3 秒退出终验；将大尺度航天经验经 `game_upsert_prompt_rule` 沉淀回平台「提示词规范」（`R8.4`）。

### 明确不碰什么

- 绝不无图盲审或静默替换 Carbon；不修改平台主壳与其他游戏。

## 结果

本段已按双总监审修与真机闭环验收收官（核心修复提交 `98973d4`）：
- **8 视角实跑采图与零报错验证**：在 Chrome ANGLE D3D11 WebGL2 真机环境完成全部 10 张必验截图（含 `T+2.75s/3.39s` 双帧 SHA-256 互异、Max-Q 轴对称肩部凝结云环、`T+34.30s` 一二级与深钴蓝地球极薄蓝边对角同框、`T+41.8s` 4 片外展钛合金格栅舵与定向冷气 RCS + 二级 120 km 地球 PiP、ASDS 触板 6 束外撇火舌与 0.00m 偏心 0.97m/s 落靶、412×844 窄屏与 400×250 封面），全程 `errorCount = 0`、DrawCall `62–134`。
- **技术总监（Gemini Carbon High）两轮复审 + 交叉复查通过**：闭环 51 维检查点磁带消跳段残影、手动侧风微调、共享 `evalAsdsPose` 着陆波浪共姿、Pass 4 二级 120 km 海拔回调、全 `track()` 显存释放与 `...rcsJetMeshes` PSO 预热，最终零 P0/P1/P2/P3 通过。
- **美术总监（Claude Opus 5.5 High）多轮看图审修最终通过**：逐轮收口移除前景遮挡红白塔、统一 LC-39A 工业灰钢构、根治线性 HDR RP-1 煤油橙金尾焰与近喷口马赫激波结、视图空间 `Nv·V` 锁死 `<2%` 极薄大气蓝边、能量守恒安全解预乘消除地平线 1px 白线、着陆尾焰含垂荡直触甲板 X 中心并外撇 6 束橙金火舌、ASDS 去霓虹还原哑光白漆涂装与船舷海沫环，终审结论 `通过`（零 P0/P1/P2）。
- **全仓 5 项门禁、真机桌面实跑与 `R8.4` 沉淀**：`npm run check:arch`、`npm run typecheck`、`npm run test`（8 文件 19 项）、`cargo clippy --workspace --all-targets -- -D warnings` 与 `cargo test --workspace`（33 项）全绿；隔离 `--state-dir` MCP 验证 `design_bb7fae3d0ca9c0c9` 与 `falcon-9-sim` 单项目零分裂合体（`matchedCount=1`、`5/5` 提示词完整保留）；桌面 `game-platform.exe --play=falcon-9-sim` 实测 `1668×1060` 真机双帧连拍像素哈希互异（`240 FPS · 4.2 ms · DC 105`），`WM_CLOSE` 在 `188 ms` 内 `ExitCode=0` 退出；已通过 `game_upsert_prompt_rule` 沉淀跨题材通用规则 `C07`。

## 任务与记录

| 编号 | 打算做什么 | 结果 |
|---|---|---|
| 13.4.1 | 隔离 `--state-dir` 实跑采集全部 **8 视角高清成图**（1 LC-39A 蓄势开屏、2 T-0 点火水冷白雾/马赫环/暖橙光照塔双帧连拍验像素哈希互异、3 Max-Q 凝结云锥特写、4 3 号工程相机俯瞰蔚蓝地球弧线+MECO 分离验零 Z-fighting、5 一级 180° RCS 翻转与格栅舵展开、6 ASDS 展腿稳落 `X` 靶心与结算卡、7 窄屏 `412×844` 遥测 HUD、8 `400×250` `cover.svg` 缩略图），执行 `Gemini Carbon (High)` `/code-review` **六维审核**（含对数深度/子步精度/跳段确定性/显存/原创审计）修复与复审。 | 完成 10 张真机 WebGL2 截帧采图（双帧互异、零报错）与 Carbon 两轮六维复审+交叉复查全通过，零残留问题（`98973d4`） |
| 13.4.2 | 执行 `Claude Opus 5.5` `/art-review` 六维看图审核与尾焰层次/大气散射/直播 HUD 视觉质感精修并复拍复审至零 P0/P1/P2；跑通全仓 5 项门禁、`scripts/build-release.ps1` 与独立桌面版 `game-platform.exe` 单项目零分裂及 `WM_CLOSE` 3 秒退出终验；将大尺度航天经验经 `game_upsert_prompt_rule` 沉淀回平台「提示词规范」（`R8.4`）。 | Claude Opus 5.5 High 看图复审最终 `通过`（零 P0/P1/P2）；全仓 5 门禁、MCP 零分裂合体（`5/5`）、桌面 `game-platform.exe` 双帧连拍与 `188 ms` 退出全绿，已沉淀 `C07` 规则（`98973d4`） |

## 详细材料

- [施工计划：猎鹰九号发射与回收航天仿真开发与双总监审验](../施工计划：猎鹰九号发射与回收航天仿真开发与双总监审验.md)
- [步骤 13 总览](../README.md)
- [AI 游戏提示词开发规范 v1.0（8 章 32 条）](../../../../docs/ai-game-prompt-spec.md)
