# 纯 Web Three.js 小游戏最小接入指南（GP_GAME_SDK v1）

`game-platform · 游戏创意中心` 面向所有纯 Web / Three.js 小游戏提供**零侵入、零 CORS、离线可用**的桌面承载能力。任何包含 `index.html`（或构建产物 `dist/index.html`）的本地文件夹，甚至单个 `.html` 文件，都可以直接拖进平台立即游玩。

---

## 一、最小目录结构（零配置也能跑）

```text
my-3d-game/
├─ index.html      # 必需：游戏入口
├─ game.js         # 你的 Three.js 场景与逻辑
├─ style.css       # 可选样式
├─ game.json       # 可选：自定义名称、分类、封面、按键提示
├─ cover.svg       # 可选：列表与大厅封面图（支持 svg/png/jpg/webp）
└─ README.md       # 可选：详情档案页自动渲染的介绍与攻略
```

---

## 二、复用平台离线内置 Three.js（免联网、免打包）

平台通过自定义本地协议 `game-asset://` 在同源路径下直接提供离线打包的 Three.js ES Module（`three.module.min.js` + `three.core.min.js`）。在你的 `index.html` 的 `<head>` 中加入标准 `importmap` 即可零外网秒启动：

```html
<script type="importmap">
  {
    "imports": {
      "three": "/__shared__/three/three.module.min.js"
    }
  }
</script>
<script type="module" src="./game.js"></script>
```

> 若你的项目使用 Vite / Rollup 打包自带 `three`，同样完全兼容，直接导入 `dist/` 或项目根目录即可。

---

## 三、推荐 `game.json` 清单格式

```json
{
  "name": "我的 3D 创意小游戏",
  "subtitle": "一句话介绍核心玩法",
  "category": "3D 创意",
  "tags": ["Three.js", "休闲"],
  "entry": "index.html",
  "cover": "cover.svg",
  "author": "你的名字",
  "version": "1.0.0",
  "accentColor": "#1b568e",
  "engine": "Three.js",
  "controls": [
    { "key": "WASD", "action": "移动角色" },
    { "key": "Space", "action": "跳跃 / 互动" }
  ]
}
```

---

## 四、可选增强：`window.GamePlatform`（`GP_GAME_SDK v1`）

平台在加载本地游戏入口 HTML 时会自动在内存响应流中注入极轻量垫片（绝不修改你的磁盘源码），挂载只读对象 `window.GamePlatform`。即使脱离平台单独用浏览器打开，只要加 `?.` 判空即可平滑降级：

| 接口 | 作用 |
|---|---|
| `GamePlatform.submitScore(score, label?, meta?)` | 提交本局成绩至平台本地高分榜（自动排序保留前 20 名） |
| `GamePlatform.saveState(obj)` / `await GamePlatform.loadState()` | 读写平台隔离目录中的独立 JSON 进度存档（清缓存不丢失） |
| `GamePlatform.onPause(cb)` / `onResume(cb)` | 响应平台切走后台自动暂停与切回恢复，大幅节省 GPU/CPU |
| `GamePlatform.onRestart(cb)` | 响应平台顶沿控制条「重开一局」按钮 |
| `GamePlatform.onAudioChange(({ muted, volume }) => ...)` | 响应平台控制条静音与默认音量设置 |
| `GamePlatform.onThemeChange((theme) => ...)` | 随平台在 `light` / `dark` / `warm_beige` 间实时同步背景氛围 |
| `GamePlatform.reportTelemetry({ fps, frameMs, drawCalls })` | 向平台舞台控制条与「运行与战绩」总台上报实时渲染指标 |

> **截图提示**：初始化 `THREE.WebGLRenderer` 时建议加上 `{ antialias: true, preserveDrawingBuffer: true }`，即可支持平台顶沿控制条一键截取高清 PNG 保存进「截图画廊」。
