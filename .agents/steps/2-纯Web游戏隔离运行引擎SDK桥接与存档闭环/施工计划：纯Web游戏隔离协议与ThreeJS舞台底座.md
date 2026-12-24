# 施工计划：纯Web游戏隔离协议与ThreeJS舞台底座

打通本地与在线纯 Web（Three.js）小游戏的零 CORS 安全加载、统一 `GP_GAME_SDK v1` 存档与高分榜桥接、游戏详情档案页与多实例保活 3D 舞台，为步骤 3 内置 4 款 Three.js 小游戏与用户自研导入铺平高质量运行底座。

> 状态：**⬜ 待开工（2026-12-24 已立案）** ｜ 归属：[步骤 2](README.md) ｜ 路线图：[学习目标实现步骤](../学习目标实现步骤.md)

## 一、当前现状核实与技术关键点

1. **前置依赖（待 `1.1`–`1.2` 落地后核实）**：步骤 1 将提供纯 Rust 原子清册/存档/偏好存储、路径安全校验器与暖纸无边框主壳，本步骤直接在其上扩展资源协议服务、舞台容器与导入弹窗。
2. **WebView2 自定义协议实测经验（属实，来源 `F:\okzkx\app-platform\src-tauri\src\lib.rs`）**：
   - Tauri v2 在 Windows WebView2 中注册自定义协议 `game-asset` 后，前端 `<iframe>` 通过 `http://game-asset.localhost/game/<id>/<entry>` 加载即可拥有独立源隔离与完整同源 ES Module / `fetch` / WebGL2 能力。
   - Windows WebView2 会向外层创建的所有子 `<iframe>` 注入且冻结 `window.__TAURI_INTERNALS__`；必须在 HTML 内存响应流中将 `__TAURI_INTERNALS__` 隔离重命名为未定义别名，防止外部网页误探或接触外层 Tauri IPC。
3. **离线 Three.js 共享策略（施工时实测确认版本号与打包体积）**：
   - 通过 npm 安装标准 `three` 包，在构建前复制标准 ES Module 产物 `three.module.min.js` 作为平台离线共享资源，挂在 `/__shared__/three/three.module.min.js`。
   - 内置游戏和用户模板只需写标准 `<script type="importmap">{"imports":{"three":"/__shared__/three/three.module.min.js"}}</script>` 即可零外网秒启动；同时任何自带 `three` 依赖或使用 Vite 打包出来的本地游戏也完全按原样加载，互不干扰。

## 二、分段拆解与验收标准

### `2.1` 本地安全资源协议、离线 Three.js 底座与 SDK 桥接

- **目标**：让平台能安全、离线、零 CORS 地提供任意本地 Web/Three.js 游戏资源，并用极轻量纯内存垫片打通 `GP_GAME_SDK v1` 的存档、排行榜、控制命令与 FPS 遥测。
- **交付内容**：
  - 纯 Rust 资源解析器（`src/runtime/asset_server.rs`）：根据 `game_id` 与相对路径解析内置资源或本地导入目录文件，做严格路径规范化防穿越检查，映射完整 Web/3D MIME（`html`/`js`/`mjs`/`css`/`json`/`wasm`/`glb`/`gltf`/`png`/`jpg`/`webp`/`svg`/`mp3`/`ogg`/`wav`/`woff2`）；
  - 离线共享资源路由：`/__shared__/three/three.module.min.js` 与 `/__shared__/sdk/gp-sdk.js`；
  - 纯内存 HTML 垫片注入：仅对入口 HTML 替换 `__TAURI_INTERNALS__` 并在 `</head>` 前注入 `<script src="/__shared__/sdk/gp-sdk.js"></script>`（若已有则不重复注入），绝不写入用户磁盘；
  - `GP_GAME_SDK v1` 前端与游戏侧双向 `postMessage` 协议：`ready`、`telemetry`（含被动 `requestAnimationFrame` FPS 自动采样兜底）、`submitScore`、`saveState` / `loadState`、`captureScreenshot`（Canvas `toDataURL` 兜底）、以及宿主下发 `pause` / `resume` / `restart` / `mute` / `volume` / `theme`；
  - 纯 Rust 存档、排行榜（自动排序去重保留前 20 条）、游玩时长累计与 PNG 截图保存（落盘至 `%LOCALAPPDATA%\game-platform\screenshots\`）服务与 Tauri 薄命令。
- **过关判定线**：纯 Rust 单测覆盖路径穿越拦截、各类 3D MIME 映射、HTML 垫片防重复注入、存档与高分榜原子落盘；前端协议桥接单测全绿；`cargo clippy` 零警告。
- **明确不碰**：不把 4 款正式 3D 游戏塞进本段（归步骤 3）。

### `2.2` 右侧游戏舞台、详情档案页、多实例保活与沉浸全屏

- **目标**：交付顺滑的「游戏档案详情页 ↔ 右侧 3D 舞台」体验、多游戏后台暂停保活秒切与完整的本地/URL/拖拽导入流程。
- **交付内容**：
  - **游戏详情档案页**：封面视觉卡、技术标签（`Three.js` / `WebGL` / `内置` / `本地导入`）、安全 Markdown `README.md` 与操作键位说明（支持安全加载本地相对路径图片）、个人最高分榜、游玩时长统计、存档状态查看/一键清空、编辑元数据/分组/收藏与醒目「▶ 立即开玩」主按钮；
  - **右侧 3D 游戏舞台**：隔离 `<iframe>` 铺满右侧，顶部极薄可收起控制条（游戏名、实时 FPS/帧耗时徽章、暂停/继续、静音/音量条、一键截图留念、重开一局、保活返回介绍页、沉浸全屏 `F11`、关闭释放实例）；
  - **多游戏隐藏保活与 LRU 显存治理**：维护活跃游戏 `iframe` 池，切换其他游戏或返回介绍页时自动下发 `pause` 指令停止后台 `requestAnimationFrame` 空转，切回秒续不丢进度；超过设置面板中的 `webglKeepaliveLimit`（默认 3）自动卸载最久未活跃实例释放显存，左侧栏 3px 状态竖条同步显示「运行中（绿）/ 后台保活（琥珀）」；
  - **导入游戏弹窗与窗口拖拽导入**：支持「选择本地游戏目录」「选择单个 `.html` 文件」「扫描父目录批量导入」「登记本地开发服/在线 Web URL」，支持直接将文件夹或 `.html` 拖进主窗口触发智能探测与一键入库。
- **过关判定线**：Vitest 单测覆盖舞台保活 LRU 淘汰、导入探测与详情/舞台切换；实机导入一个临时 Three.js 探针目录可正常渲染 README、启动、暂停、截图与回收实例；`check:arch`、`typecheck`、`vitest`、`cargo test` 与 Release 构建全绿。
- **明确不碰**：本段暂不实现完整「游戏大厅」合集网格与「截图画廊」独立页面（归步骤 4.1）。
