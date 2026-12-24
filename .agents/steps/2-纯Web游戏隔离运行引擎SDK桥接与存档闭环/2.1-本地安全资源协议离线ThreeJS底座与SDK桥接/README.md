---
schema: agy-steps/v1
kind: segment
id: "2.1"
step: 2
title: 本地安全资源协议离线ThreeJS底座与SDK桥接
status: completed
status_label: 收官
summary: 实现纯 Rust game-asset 安全资源协议、离线共享 Three.js 模块与纯内存 GP_GAME_SDK v1 垫片，打通游戏存档、高分榜、游玩时长与 Canvas 截图持久化服务
plan_doc: ../施工计划：纯Web游戏隔离协议与ThreeJS舞台底座.md
---

# 2.1 本地安全资源协议、离线 Three.js 底座与 SDK 桥接

> 状态：**✅ 收官（2026-12-24 已验收）** ｜ 上级：[步骤 2：纯 Web 游戏隔离运行引擎、SDK 桥接与存档闭环](../README.md)

## 计划

建立纯 Web / Three.js 游戏在桌面端无 CORS、零外网、高安全隔离运行的底层协议与 SDK 桥接服务，把存档、高分榜、时长统计与截图落盘全部沉淀到纯 Rust 核心库。

### 打算怎么做

1. 在纯 Rust 核心实现资源路由与安全解析模块（`src/runtime/asset_server.rs`），支持完整 Web/3D MIME 类型、严格目录越界拦截与共享静态资源（离线 `three.module.min.js` 与 `gp-sdk.js`），并在 `src-tauri` 注册 `game-asset` 自定义 URI 协议。
2. 编写轻量无依赖的 `gp-sdk.js`（`GP_GAME_SDK v1`）：向游戏提供 `window.GamePlatform`（`ready` / `submitScore` / `saveState` / `loadState` / `onCommand` / `reportTelemetry` / `captureScreenshot`），同时对未接入 SDK 的普通 Three.js 网页自动提供被动 FPS 采样与 `<canvas>` 截图兜底；在协议内存流中隔离 `__TAURI_INTERNALS__` 并自动注入该脚本。
3. 在纯 Rust 核心实现独立游戏存档读写、排行榜排序落盘、游玩时长累加与 PNG 截图落盘（含移入系统回收站删除能力），并暴露对应 Tauri 薄命令。
4. 编写前端 `ui/src/sdk/gameBridge.ts`（协议校验与双向派发）及覆盖 Rust/前端的完整单元测试。

### 明确不碰什么

- 不修改任何用户本地游戏目录的磁盘文件。
- 不编写 4 款内置正式 3D 游戏（归步骤 3）。
- 绝不在协议响应里泄露外层 `__TAURI_INTERNALS__`。

## 结果

已于 2026-12-24 完成全部 3 个小步骤并通过整段回归：落地根 `build.rs` 编译期打包离线共享 Three.js（`three.module.min.js` + `three.core.min.js`）与 `shared/gp-sdk.js`；纯 Rust 层实现 `game-asset` 安全本地资源路由（3D/Web MIME 表、`../` 403 越界拦截与内存流 `__TAURI_INTERNALS__` 隔离 + SDK 幂等注入）；实现前端 `GP_GAME_SDK v1` 双向桥接器与 PNG 游戏截图原子落盘/系统回收站删除。`check:arch`、`tsc`、Vitest（6/6）、`cargo clippy` 零警告与 `cargo test --workspace`（16/16）全绿。

## 任务与记录

| 编号 | 打算做什么 | 结果 | 记录 |
|---|---|---|---|
| 2.1.1 | 实现纯 Rust `asset_server`（安全路径映射、3D/Web MIME 表、离线 `three.module.min.js` 同步与内存 HTML 垫片注入）及 Tauri `game-asset` 协议注册 | 已完成：`build.rs` 双源离线打包与 `game-asset` 协议全落地，越界 403 与离线 Three.js 读取实测通过 | `044c61d` |
| 2.1.2 | 实现纯 Web `gp-sdk.js`（`window.GamePlatform` API、被动 FPS 采样、静音与 Canvas 截图兜底）与前端 `gameBridge.ts` 协议桥接及单测 | 已完成：前端 `GP_GAME_SDK v1` 信封校验与存档/得分双向桥接单测全绿 | `1ed2458` |
| 2.1.3 | 实现纯 Rust 游戏存档、排行榜、游玩时长统计与 PNG 截图落盘/回收站删除服务及 Tauri 薄命令，补齐单元测试 | 已完成：PNG 校验落盘、索引与 `trash` 回收站安全删除及舞台 URL 路由全落地 | `a57a608` |

## 详细材料

- [施工计划：纯Web游戏隔离协议与ThreeJS舞台底座](../施工计划：纯Web游戏隔离协议与ThreeJS舞台底座.md)
- [步骤 2 README](../README.md)
