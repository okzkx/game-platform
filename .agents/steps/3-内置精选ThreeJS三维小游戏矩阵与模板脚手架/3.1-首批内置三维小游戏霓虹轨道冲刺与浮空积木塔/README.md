---
schema: agy-steps/v1
kind: segment
id: "3.1"
step: 3
title: 首批内置三维小游戏霓虹轨道冲刺与浮空积木塔
status: completed
status_label: 收官
summary: 实现内置游戏编译期离线内嵌与自动清册同步，交付《霓虹轨道冲刺》与《浮空积木塔》两款纯 Web Three.js 3D 小游戏及完整元数据/封面/README
plan_doc: ../施工计划：四款内置ThreeJS小游戏与模板脚手架.md
---

# 3.1 首批内置三维小游戏：霓虹轨道冲刺与浮空积木塔

> 状态：**✅ 收官（2026-12-24 已验收）** ｜ 上级：[步骤 3：内置精选 Three.js 三维小游戏矩阵与模板脚手架](../README.md)

## 计划

把内置游戏的开发期直读 + 发布期编译内嵌机制打通，并交付首批两款高完成度、纯 Web Three.js 3D 小游戏（动作跑酷 + 暖色艺术堆叠），让平台打开即有精彩 3D 游玩体验。

### 打算怎么做

1. 落地内置游戏编译期打包（`build.rs` 扫描 `games/` 与离线 `three.module.min.js` 生成内嵌索引，dev 模式优先直读磁盘热改）及首次启动自动同步内置游戏进清册（保留用户收藏与战绩）。
2. 开发《霓虹轨道冲刺（`neon-orbit-runner`）》：完整 Three.js 3D 光轨跑酷、三车道切换与跳跃、障碍物与能量晶石、粒子拖尾、WebAudio 合成音效、HUD 与 `GP_GAME_SDK` 存档/高分/暂停/静音/遥测接入，配 `game.json`、SVG 封面与 `README.md`。
3. 开发《浮空积木塔（`sky-stacker-3d`）》：暖色调等距 3D 节奏堆叠、精准裁切与坠落方块物理、完美对齐连击特效与相机平滑攀升、WebAudio 和弦递进音效与完整 SDK 接入，配 `game.json`、SVG 封面与 `README.md`。
4. 补齐纯 Rust 内置资源与清册同步单测，跑通回归验证。

### 明确不碰什么

- 不使用外网 CDN，不引入大体积外部版权资源。
- 暂不开发后两款内置游戏与模板导出向导（归 `3.2`）。

## 结果

已于 2026-12-24 完成全部 3 个小步骤并通过整段回归：落地内置游戏清册自动同步与内置 README/封面直读器（严格保留用户收藏与历史成绩）；交付首批两款 100% 纯 Web Three.js 离线 3D 小游戏《霓虹轨道冲刺（`neon-orbit-runner`）》与《浮空积木塔（`sky-stacker-3d`）》，均配齐矢量 SVG 封面、中文 `README.md`、WebAudio 程序化音效与完整 `GP_GAME_SDK v1` 接入。`node --check`、`check:arch`、`cargo clippy` 零警告与 `cargo test -p game-platform`（17/17）全绿。

## 任务与记录

| 编号 | 打算做什么 | 结果 | 记录 |
|---|---|---|---|
| 3.1.1 | 实现 `build.rs` 内置游戏与离线 `three` 双源打包机制及清册自动同步（保留用户收藏与统计），补齐单测 | 已完成：内置游戏清册自动同步与内置 README/封面加载器落地，保留用户收藏与成绩 | `bf52158` |
| 3.1.2 | 开发内置 Three.js 3D 小游戏《霓虹轨道冲刺（Neon Orbit Runner）》并配齐封面、README 与 SDK 全接入 | 已完成：赛博三车道 3D 光轨跑酷、晶石 5 倍连击、护盾与 WebAudio 音效全落地 | `16ffa87` |
| 3.1.3 | 开发内置 Three.js 3D 小游戏《浮空积木塔（Sky Stacker 3D）》并配齐封面、README 与 SDK 全接入，完成整段回归 | 已完成：暖色调等距 3D 精准裁切堆叠、完美光环与主题联动全落地，17 项 Rust 单测全绿 | `ab97940` |

## 详细材料

- [施工计划：四款内置ThreeJS小游戏与模板脚手架](../施工计划：四款内置ThreeJS小游戏与模板脚手架.md)
- [步骤 3 README](../README.md)
