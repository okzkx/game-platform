---
schema: agy-steps/v1
kind: segment
id: "6.1"
step: 6
title: 纯Rust游戏设计持久化与双宿接口
status: completed
status_label: 收官
summary: 落地纯 Rust 游戏设计提示词模型、私有目录 designs/<game_id>.json 原子存储与内置/本地只读预设种子，并同步暴露 Tauri 命令与 SEP-1865 MCP 工具，为 6.2 前端设计专页打牢后端底座；本段不改前端页面与样式
---

# 6.1 纯 Rust 游戏设计持久化与双宿接口

> 状态：**✅ 收官**（2026-12-26）｜ 上级：[步骤 6：游戏设计档案页与提示词工坊](../README.md)

## 计划

在纯 Rust 业务核心层建立单款游戏的「游戏设计」持久化能力（首期记录「玩法提示词」与「美术资产提示词」两块），支持私有目录原子落盘与 `.bak` 自动自愈、内置 4 款 Three.js 游戏及新模板的只读预设种子，并将读取与保存接口同步暴露给 Tauri 薄壳和 SEP-1865 MCP 服务端；本段只做后端与内置种子数据，不改动前端页面与交互（归 `6.2`）。

### 打算怎么做

1. **设计模型、原子存储与内置/模板种子（`6.1.1`）**：新增 `GameDesignSource`、`GameDesignDoc`、`GameSourceKind::DesignOnly`（纯提示词设计构想）、`SidebarFilter::DesignOnly` 与 `MainView::Design`；在 `asset_server.rs` 中对纯设计构想安全拦截返回 404；在 `RegistryStore` 增加 `designs/<safe_id>.json` 原子读写与 `.bak` 自愈；实现内置 `games/<slug>/design.json` 与本地目录只读 `design.json` 的安全种子回退；为 4 款内置 3D 游戏补齐真实示范 `design.json`，并在模板脚手架附带默认 `design.json`。
2. **业务服务、灵感创建/原位关联、双宿接口与 Rust 全量测试（`6.1.2`）**：在 `GamePlatformService` 增加带清册校验与串行写锁的 `get_game_design` / `save_game_design`、无游戏本体直接记录灵感的 `create_design_idea` 以及后续制作完成后原位绑定本地目录/URL 的 `link_design_source`；在 `src-tauri` 注册薄命令（并在托盘快捷开玩过滤掉纯设计构想）且在 `src/mcp/tools.rs` 同步注册对应 4 项 MCP 工具；补齐完整单元测试。

### 明确不碰什么

- 绝不向用户导入的本地游戏目录写入任何文件；用户修改的设计稿统一存在平台私有目录 `designs/`。
- 绝不在根 crate `src/` 引入任何 `tauri::*` 依赖；不改 `ui/src/**` 前端组件。

## 结果

分段 `6.1` 已于 2026-12-26 验收通过并收官：
- 在纯 Rust 核心落地 `GameDesignDoc`（玩法提示词 + 美术资产提示词）、`GameDesignSource`、`GameSourceKind::DesignOnly`（支持无游戏本体直接记录灵感）、`SidebarFilter::DesignOnly` 与 `MainView::Design`，并在资源协议中对纯设计构想安全返回 404。
- 落地私有目录 `designs/<safe_id>.json` 原子持久化与 `.bak` 损坏自动自愈、内置 4 款 Three.js 游戏与模板脚手架的只读 `design.json` 预设种子，以及 `GamePlatformService` 串行写锁、灵感新建 `create_design_idea` 与后期原位绑定本体 `link_design_source`。
- 在 Tauri 薄命令（含托盘过滤纯设计构想）与 SEP-1865 MCP 工具层 1:1 暴露全部 4 项新能力；`npm run check:arch` 通过、`cargo clippy --workspace --all-targets -- -D warnings` 零警告、`cargo test --workspace` 23/23 全绿。

## 任务与记录

| 编号 | 打算做什么 | 结果 |
|---|---|---|
| 6.1.1 | 新增 `GameDesignDoc` / `MainView::Design`、`designs/<id>.json` 原子存储与 `.bak` 自愈、只读种子加载及 4 款内置 3D 游戏与模板 `design.json` | ✅ 已验收（`cbfc365`）：模型、纯提示词构想枚举、私有原子存储与 `.bak` 自愈、只读种子加载与 4 款内置 `design.json` 全部就绪，22/22 单测全绿 |
| 6.1.2 | 在 `GamePlatformService`、Tauri 命令层与 SEP-1865 MCP 工具层接入 `game_get_design` / `game_save_design` / `game_create_design_idea` / `game_link_design_source` 并补齐完整 Rust 单测 | ✅ 已验收（`8f57518`）：4 项双宿接口、托盘过滤与并发写锁闭环落地，23/23 Rust 单测与 MCP stdio 集成测试全绿 |

## 详细材料

- [施工计划：游戏设计档案页与提示词工坊](../施工计划：游戏设计档案页与提示词工坊.md)
- [步骤 6 总览](../README.md)
