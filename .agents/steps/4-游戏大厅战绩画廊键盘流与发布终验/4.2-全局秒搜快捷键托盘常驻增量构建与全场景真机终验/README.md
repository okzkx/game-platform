---
schema: agy-steps/v1
kind: segment
id: "4.2"
step: 4
title: 全局秒搜快捷键托盘常驻增量构建与全场景真机终验
status: completed
status_label: 收官
summary: 实现 Ctrl+K 全局秒搜启动器、访问历史栈、快捷键速查表、可选系统托盘常驻、SHA-256 增量 Release 构建脚本、完备项目文档，并完成全场景真机多视角审图与 3D 运行连拍终验
plan_doc: ../施工计划：游戏大厅战绩画廊与真机终验交付.md
---

# 4.2 全局秒搜、快捷键、托盘常驻、增量构建与全场景真机终验

> 状态：**✅ 收官（2026-12-24）** ｜ 上级：[步骤 4：游戏大厅、战绩画廊、键盘流与发布终验](../README.md)

## 计划

补齐最后一层桌面效率与交付工程能力（全局秒搜、历史导航、快捷键速查、可选托盘常驻、内容指纹增量构建与完备文档），并在真实编译出的 Release `game-platform.exe` 上完成覆盖所有核心场景的视觉、3D 动态连拍与关闭终验。

### 打算怎么做

1. 实现 `Ctrl+K` 全局模糊检索启动器（`PaletteModal`）、`Alt+←`/`Alt+→` 访问历史栈、`Ctrl+1/2/3` 视图直切、`Ctrl+/` 快捷键速查弹窗（`ShortcutsModal`）及快捷键冲突单测。
2. 在 `src-tauri` 接入可选系统托盘常驻（受设置面板 `minimizeToTray` 控制，右键提供显示主窗、活跃状态、快捷启动与彻底退出清理）。
3. 落地 SHA-256 内容指纹增量构建脚本 `scripts/build-release.ps1`（支持 `-Force` / `-CheckOnly` 与被锁 `.exe` 同盘安全避让更名），补全根目录 `README.md` 与 `AGENTS.md`。
4. 跑通全仓静态检查、单测、增量 Release 构建，启动真实 `target/release/game-platform.exe` 完成暖纸大厅、游戏档案页、3D Three.js 游戏实跑连拍（校验帧哈希互异）、`130%` 缩放、深色模式、设置面板审图与 `WM_CLOSE` 3 秒退出终验。

### 明确不碰什么

- 不引入外置拓展清单中的未立案需求（如 `.zip` 自动安装、手柄映射或录制视频）。
- 临时截屏与隔离状态目录一律落 `%TEMP%`，验完即删、绝不入库。

## 结果

本段已于 2026-12-24 全量终验通过并收官：
- 落地全局键盘流：`Ctrl+K` 全局秒搜启动器（支持模糊检索游戏/合集/平台动作，支持 `Enter` 打开档案与 `Shift+Enter` 直开舞台）、`Alt+←/→` 访问历史栈、`Ctrl+/` 快捷键速查表与无冲突单测；
- 在 Tauri 薄壳接入可选系统托盘常驻（受设置面板 `minimizeToTray` 控制，托盘左键恢复主窗，右键快捷开玩精选/置顶游戏或彻底退出）；
- 落地 SHA-256 内容指纹增量构建脚本 `scripts/build-release.ps1`（实测二次校验 `ui=命中缓存 | desktop=命中缓存`；仅改动单款内置游戏脚本时自动跳过未改前端、仅增量重编桌面包），产出单文件 `target/release/game-platform.exe`（11.08 MB），并补齐根目录 `README.md` 与 `AGENTS.md`；
- 真机全场景终验：对真实 `target/release/game-platform.exe` 执行 DPI 感知 `EnumWindows` + `PrintWindow` 逐张目视审图，覆盖暖纸游戏大厅、详情档案页、深色模式 `130%` 原生缩放 + 设置面板及全部 4 款内置 Three.js 3D 小游戏实跑画面；捕获并当场修复《重力迷宫滚球》方向光阴影笔误（`dir.shadowMap -> dir.shadow`）、大厅卡片徽标遮字与 3D 浮层模糊；复核《霓虹轨道冲刺》（DC 34）与《重力迷宫滚球》（DC 15）连续两帧像素 SHA-256 哈希互异证实 3D 渲染流畅运转，全部 10 次启动发送 `WM_CLOSE` 均在 `30–72 ms` 内以 `ExitCode=0` 干净退出；
- 自动化门禁全绿：`check:arch`、`tsc --noEmit`、`vitest`（5 文件 11 项全绿）、`cargo clippy --workspace --all-targets -- -D warnings` 零警告、`cargo test --workspace`（18/18 全绿）。

## 任务与记录

| 编号 | 打算做什么 | 结果 | 记录 |
|---|---|---|---|
| 4.2.1 | 实现 `Ctrl+K` 全局模糊检索启动器、`Alt+←/→` 访问历史栈、`Ctrl+/` 快捷键速查弹窗及单测 | 已完成：落地 shortcuts 注册表、PaletteModal、ShortcutsModal、历史栈与 11 项前端测试全绿 | `1e210a1` |
| 4.2.2 | 接入可选系统托盘常驻与安全退出策略，落地 `scripts/build-release.ps1` 内容指纹增量构建脚本及 `README.md`/`AGENTS.md` | 已完成：打通托盘常驻与快捷开玩事件、SHA-256 增量构建脚本及完整根目录文档 | `24c3682` |
| 4.2.3 | 执行全仓门禁、增量 Release 打包与全场景真机多视角审图、Three.js 3D 游戏动态连拍及 `WM_CLOSE` 退出终验 | 已完成：Release 11.08 MB 增量缓存实测命中、4 款内置 3D 游戏实机审图与双帧动态校验全部通过，修复真机发现的迷宫光影笔误与大厅卡片细节，WM_CLOSE 均 <75ms ExitCode=0 | `4cd4102` |

## 详细材料

- [施工计划：游戏大厅战绩画廊与真机终验交付](../施工计划：游戏大厅战绩画廊与真机终验交付.md)
- [步骤 4 README](../README.md)
