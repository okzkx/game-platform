---
schema: agy-steps/v1
kind: segment
id: "1.1"
step: 1
title: 纯Rust核心底座游戏清册与纯Web探测引擎
status: planned
status_label: 待开工
summary: 搭建双成员 Cargo Workspace 与 React/Vite 工程骨架、私有目录原子清册与存档偏好模型、纯 Web/Three.js 游戏自动探测引擎及路径安全校验器，为工作台主壳和后续游戏运行引擎打稳零耦合底座
plan_doc: ../施工计划：小游戏聚合平台总体架构与首期底座.md
---

# 1.1 纯 Rust 核心底座、游戏清册与纯 Web 探测引擎

> 状态：**⬜ 待开工（2026-12-24 已立案）** ｜ 上级：[步骤 1：工程底座、游戏清册与暖纸无边框工作台主壳](../README.md)

## 计划

把 `game-platform` 的双成员 Rust Workspace、前端 Vite 工程与架构红线守卫一次搭稳，在零 `tauri::*` 耦合的纯 Rust 核心库中落地游戏清册、偏好、存档/战绩原子存储与纯 Web/Three.js 目录探测，并补齐第一批单元测试与 Tauri 薄转发命令。

### 打算怎么做

1. 初始化根目录纯 Rust crate `game-platform`、`src-tauri` Tauri v2 薄壳、应用图标与 `ui/` React 19 + TS + Vite + Vitest 工程（固定开发端口 `127.0.0.1:1428`），落地 `scripts/check-arch.mjs` 守卫零耦合与窗口/缩放权限红线。
2. 定义统一领域模型（`GameEntry`、`GameSourceKind`、`GameCollection`、`GamePreferences`、`GameSaveData`、`ScoreRecord`、`GameStats`、`WindowBounds`）并在 `%LOCALAPPDATA%\game-platform\`（支持 `--state-dir`）实现临时文件原子落盘与 `.bak` 损坏自愈。
3. 实现纯 Web / Three.js 智能探测引擎与安全路径校验器：识别目录内的 `game.json`、`index.html`、`dist/index.html`、单文件 `.html`、封面图与 `README.md`，自动提取 `Three.js`/`WebGL`/`Canvas`/`ES Module` 标签并支持父目录批量扫描，严禁向用户目录写入任何文件。
4. 实现核心服务门面 `GamePlatformService`、首批 Tauri 薄转发命令与完整纯 Rust 单元测试，确保 `check:arch`、`cargo clippy` 零警告与 `cargo test` 全绿。

### 明确不碰什么

- 不实现完整暖纸主壳 UI、无边框集成标题栏与设置面板（归 `1.2`）。
- 不注册 `game-asset` 协议或加载真实 WebGL 游戏（归 `2.1`–`2.2`）。
- 绝不在纯 Rust 核心层引入 `tauri::*`，绝不向用户本地游戏目录写入私有文件。

## 结果

尚未开工（2026-12-24 已立案）。

## 任务与记录

| 编号 | 打算做什么 | 结果 | 记录 |
|---|---|---|---|
| 1.1.1 | 搭建双成员 Cargo Workspace + `ui/` React/TS/Vite 工程骨架、生成暖纸墨蓝应用图标并落地 `scripts/check-arch.mjs` 架构红线检查 | 尚未开工 | - |
| 1.1.2 | 实现游戏清册、合集、偏好、存档与战绩领域模型及 `%LOCALAPPDATA%\game-platform\` 原子落盘与 `.bak` 损坏自愈 | 尚未开工 | - |
| 1.1.3 | 实现纯 Web/Three.js 游戏探测引擎（目录/`game.json`/单文件 `.html`/父目录批量扫描）与路径规范化越界拦截 | 尚未开工 | - |
| 1.1.4 | 落地 `GamePlatformService` 门面、首批 Tauri 薄转发命令与纯 Rust 单元测试（零警告通过 `clippy` 与 `cargo test`） | 尚未开工 | - |

## 详细材料

- [施工计划：小游戏聚合平台总体架构与首期底座](../施工计划：小游戏聚合平台总体架构与首期底座.md)
- [步骤 1 README](../README.md)
