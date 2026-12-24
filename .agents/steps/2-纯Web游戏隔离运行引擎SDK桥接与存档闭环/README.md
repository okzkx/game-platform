---
schema: agy-steps/v1
kind: step
id: 2
title: 纯Web游戏隔离运行引擎SDK桥接与存档闭环
milestone: M2
status: completed
status_label: 全段收官
summary: 落地纯 Rust game-asset 本地安全资源协议、离线共享 Three.js 底座与纯内存流 GP_GAME_SDK v1 桥接，打通游戏详情档案页、右侧 3D 游戏舞台、多游戏保活秒切、LRU 显存回收与本地/URL 游戏导入闭环
updated_at: "2026-12-24"
docs:
  plans:
    - title: 施工计划：纯Web游戏隔离协议与ThreeJS舞台底座
      path: 施工计划：纯Web游戏隔离协议与ThreeJS舞台底座.md
---

# 步骤 2：纯 Web 游戏隔离运行引擎、SDK 桥接与存档闭环

> 状态：**✅ 全段收官（2026-12-24 已验收）** ｜ 对应[执行路线图](../学习目标实现步骤.md)

本步骤打通纯 Web / Three.js 小游戏的核心运行时底座：通过 Tauri 自定义协议 `game-asset://` 彻底解决本地 ES Module、纹理与模型的 CORS 限制；在不修改用户磁盘源码的前提下，经内存流注入轻量 `GP_GAME_SDK v1` 垫片打通独立存档、高分榜、实时 FPS 监测、暂停/静音控制与 Canvas 截图；同时落地「游戏详情档案页 ↔ 右侧即玩 3D 舞台」、多游戏隐藏保活秒切（LRU 显存上限治理）、沉浸全屏及本地目录/单文件 `.html`/开发服 URL 导入。

## 计划

### 为什么要做这一步

1. **纯 Web / Three.js 游戏在本地直接开 `file://` 会撞 CORS 墙**：现代 Three.js 普遍基于 `<script type="module">`、Import Map、`fetch` 加载纹理/模型与 WebAudio。如果只靠简单 `file://` 或拼装单文件，外部本地 Three.js 项目根本跑不起来；用 Tauri 自定义安全协议 `game-asset://` 既能做到完整同源 HTTP 语义，又不用占本机随机端口。
2. **让「聚合」升级为「真正好用的游戏平台」**：光能打开网页不够，还要有独立防丢存档、高分排行、实时帧率与时长统计、切走自动暂停不空转 GPU、超过上限自动释放 WebGL 上下文以及一键沉浸全屏和截图留念。

### 总体打算怎么干

1. **本地安全资源协议、离线 Three.js 底座与 SDK 桥接（`2.1`）**：在纯 Rust 层实现资源路由、准确 MIME 映射与离线共享库 `/__shared__/three/three.module.min.js` + `/__shared__/sdk/gp-sdk.js` 服务逻辑，在 `src-tauri` 注册 `game-asset` 协议并在 HTML 内存流中隔离 `__TAURI_INTERNALS__`、注入 `gp-sdk.js`；补齐存档读写、高分榜记录、游玩时长累计与 PNG 截图落盘的纯 Rust 原子服务与 Tauri 命令。
2. **右侧游戏舞台、详情档案页、多实例保活与沉浸全屏（`2.2`）**：实现游戏详情档案页（默认入口：封面、安全 Markdown README、最高分榜、游玩时长与存档管理）与右侧隔离 `<iframe>` 3D 游戏舞台（极薄可自动收起控制条：实时 FPS、暂停/继续、静音/音量、截图、重开、保活返回详情、沉浸全屏 `F11`、关闭释放）；实现多游戏隐藏保活秒切 + 切出自动暂停 + LRU 回收上限，以及「导入本地目录 / 单文件 HTML / 开发服 URL / 拖拽导入」弹窗闭环。

### 明确不碰什么（红线）

- 本步骤不开发 4 款内置正式 3D 小游戏（仅用轻量自动化测试探针页验证链路，正式 4 款游戏归步骤 3）。
- 绝不修改用户本地导入游戏目录下的任何源码文件；SDK 垫片与隔离脚本仅在内存响应流注入。
- 绝不在游戏中暴露外层 Tauri IPC（`__TAURI_INTERNALS__` 必须被彻底隔离）。

## 结果

已于 2026-12-24 完成 `2.1` 与 `2.2` 全段目标并合并收官：落地纯 Rust `game-asset` 本地安全资源协议、离线共享 Three.js 双模块与内存流 `GP_GAME_SDK v1` 桥接（严格隔离 `__TAURI_INTERNALS__` 且零磁盘写入）；交付安全 Markdown 游戏档案详情页、右侧 3D 游戏隔离舞台、多游戏暂停保活与 LRU 显存回收、沉浸全屏（`F11`）、PNG 截图回收站安全删除与三合一/拖拽导入闭环。全仓 `check:arch`、`tsc`、Vitest（8/8）、`vite build`、`cargo clippy` 零警告与 `cargo test --workspace`（16/16）全绿通过。

## 施工顺序

| 段 | 文件夹 | 计划做什么 | 实际结果 | 状态 |
|---|---|---|---|---|
| 2.1 | [2.1-本地安全资源协议离线ThreeJS底座与SDK桥接](2.1-本地安全资源协议离线ThreeJS底座与SDK桥接/README.md) | 实现 `game-asset` 安全协议、离线共享 `three` 与纯内存 `GP_GAME_SDK v1` 垫片注入，落地独立存档、高分榜、游玩时长与截图落盘 Rust 服务 | 已收官：`game-asset` 协议、离线 Three.js 双模块、SDK 桥接与截图落盘全落地，Clippy 零警告、16 Rust + 6 Vitest 单测全绿 | ✅ 收官 |
| 2.2 | [2.2-右侧游戏舞台详情档案页多实例保活与沉浸全屏](2.2-右侧游戏舞台详情档案页多实例保活与沉浸全屏/README.md) | 实现游戏详情 README 档案页、右侧 3D 游戏舞台、极薄控制条、多游戏暂停保活秒切与 LRU 回收、沉浸全屏及本地/URL/拖拽导入弹窗 | 已收官：详情档案页、隔离 3D 舞台、LRU 暂停保活、沉浸全屏与三合一/拖拽导入全落地，8 项前端测试 + 16 项 Rust 测试全绿 | ✅ 收官 |

## 详细材料

- [施工计划：纯Web游戏隔离协议与ThreeJS舞台底座](施工计划：纯Web游戏隔离协议与ThreeJS舞台底座.md)
- [2.1 本地安全资源协议、离线 Three.js 底座与 SDK 桥接](2.1-本地安全资源协议离线ThreeJS底座与SDK桥接/README.md)
- [2.2 右侧游戏舞台、详情档案页、多实例保活与沉浸全屏](2.2-右侧游戏舞台详情档案页多实例保活与沉浸全屏/README.md)
