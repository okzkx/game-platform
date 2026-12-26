//! 一键生成纯 Web Three.js 小游戏起点工程模板（严禁覆盖非空目录）。

use std::fs;
use std::path::{Path, PathBuf};

use anyhow::{Context, Result, bail};

use crate::storage::atomic::{atomic_write_utf8, sanitize_id_filename};

pub fn scaffold_threejs_game_template(
    parent_dir: &Path,
    game_name: &str,
    slug_opt: Option<&str>,
) -> Result<PathBuf> {
    let trimmed_name = game_name.trim();
    if trimmed_name.is_empty() {
        bail!("游戏名称不能为空");
    }
    if !parent_dir.is_dir() {
        bail!("目标父目录不存在：{}", parent_dir.display());
    }

    let raw_slug = slug_opt
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(trimmed_name);
    let slug = sanitize_id_filename(&raw_slug.to_ascii_lowercase());
    let target_dir = parent_dir.join(&slug);

    if target_dir.exists() {
        let non_empty = fs::read_dir(&target_dir)
            .map(|mut rd| rd.next().is_some())
            .unwrap_or(true);
        if non_empty {
            bail!(
                "目标目录已存在且非空，为保护已有源码已取消生成：{}",
                target_dir.display()
            );
        }
    } else {
        fs::create_dir_all(&target_dir)
            .with_context(|| format!("创建模板目录失败：{}", target_dir.display()))?;
    }

    let manifest = serde_json::json!({
        "name": trimmed_name,
        "subtitle": "基于 Three.js + GP_GAME_SDK v1 的自定义 3D 小游戏模板",
        "description": format!("由 game-platform · 游戏创意中心 生成的纯 Web Three.js 起点工程（{trimmed_name}）。"),
        "category": "自研本地",
        "tags": ["Three.js", "自研模板", "3D"],
        "entry": "index.html",
        "cover": "cover.svg",
        "author": "我的创意工坊",
        "version": "0.1.0",
        "accentColor": "#1b568e",
        "engine": "Three.js",
        "controls": [
            { "key": "鼠标点击", "action": "点击 3D 魔方加分" },
            { "key": "Space", "action": "切换旋转速度" },
            { "key": "R", "action": "重开计数" }
        ]
    });

    atomic_write_utf8(
        &target_dir.join("game.json"),
        &(serde_json::to_string_pretty(&manifest)? + "\n"),
    )?;

    let cover_svg = format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 280">
  <rect width="480" height="280" fill="#f5eed2"/>
  <g transform="translate(240,148)">
    <polygon points="0,-64 56,-32 0,0 -56,-32" fill="#387ebd"/>
    <polygon points="-56,-32 0,0 0,64 -56,32" fill="#1b568e"/>
    <polygon points="56,-32 56,32 0,64 0,0" fill="#133e6b"/>
  </g>
  <text x="24" y="38" fill="#2c2a24" font-family="sans-serif" font-size="18" font-weight="700">{}</text>
  <text x="24" y="58" fill="#5a574d" font-family="sans-serif" font-size="11.5">THREE.JS STARTER TEMPLATE</text>
</svg>
"##,
        escape_xml(trimmed_name)
    );
    atomic_write_utf8(&target_dir.join("cover.svg"), &cover_svg)?;

    let readme_md = format!(
        "# {trimmed_name}\n\n这是一个由 **game-platform · 游戏创意中心** 自动生成的纯 Web Three.js 3D 小游戏起点工程。\n\n## 快速修改\n\n- 直接编辑 `game.js` 即可修改 3D 场景与玩法，无需安装任何打包工具或外网依赖。\n- `index.html` 通过 `importmap` 自动复用平台离线内置的 `three`（`/__shared__/three/three.module.min.js`）。\n- 已内置 `window.GamePlatform` 调用示范：自动接入高分榜、存档、暂停/恢复与实时 FPS 上报。\n"
    );
    atomic_write_utf8(&target_dir.join("README.md"), &readme_md)?;

    let design_json = serde_json::json!({
        "gameplayPrompt": format!(
            "## 核心玩法目标\n- 为《{trimmed_name}》设计一局 1–3 分钟的高爽感 3D 小游戏循环。\n\n## 操控与反馈\n- 明确主操作键位（鼠标/键盘）与即时命中反馈。\n- 设计递增难度曲线、连击倍率与失败重开节奏。"
        ),
        "artAssetPrompt": format!(
            "## 整体美术风格\n- 为《{trimmed_name}》设定统一的 3D 视觉主题、主辅色板与明暗对比。\n\n## 3D 资产与材质清单\n- 主角/可交互物体：简洁程序化几何体 + PBR 粗糙度/金属度层次。\n- 场景与灯光：环境光 + 主方向光 + 点缀自发光，兼顾 60 FPS 流畅度与辨识度。"
        ),
        "uiHudPrompt": format!(
            "## 页面流与局内 HUD\n- 开屏第一帧直接渲染活跃 3D 场景，悬浮轻量标题与操作指引。\n- 左上角展示《{trimmed_name}》实时得分与状态，局末弹轻量结算与一键重开按钮；适配暖纸/深色/羊皮纸三主题对比度。"
        ),
        "audioSoundscapePrompt": "## 音频与声景设计\n- 纯 Web Audio API 程序化合成交互点击音、连击递增音阶与结算和弦。\n- 首次交互解锁 `AudioContext`，主链路挂 `DynamicsCompressorNode` 防爆音，联动平台顶部静音与主音量。",
        "techPlatformPrompt": "## 技术与平台工程（game-platform · Three.js 离线标准）\n- 100% 离线纯 Web，严禁外网 CDN、`@tauri-apps/*` 与 `__TAURI_INTERNALS__`。\n- 通过 `importmap` 映射 `\"three\": \"/__shared__/three/three.module.min.js\"`（仅核心包，无 `three/addons/`）。\n- 固定最大步长 `dt <= 0.033`，`WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })`。\n- 接入 `window.GamePlatform`（`?.` 判空）：`onPause/onResume/onRestart/onAudioChange/onThemeChange`、`saveState/loadState`、`submitScore` 与 `reportTelemetry`，`F11` 留给平台全屏。"
    });
    atomic_write_utf8(
        &target_dir.join("design.json"),
        &(serde_json::to_string_pretty(&design_json)? + "\n"),
    )?;

    let index_html = format!(
        r#"<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>{}</title>
    <script type="importmap">
      {{
        "imports": {{
          "three": "/__shared__/three/three.module.min.js"
        }}
      }}
    </script>
    <link rel="stylesheet" href="./style.css" />
  </head>
  <body>
    <div id="hud">
      <strong id="title">{}</strong>
      <span>得分：<b id="score">0</b>（点击旋转体加分，按 S 提交高分）</span>
    </div>
    <script type="module" src="./game.js"></script>
  </body>
</html>
"#,
        escape_xml(trimmed_name),
        escape_xml(trimmed_name)
    );
    atomic_write_utf8(&target_dir.join("index.html"), &index_html)?;

    let style_css = r#"* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { width: 100%; height: 100%; overflow: hidden; background: #141926; color: #f8fafc; font-family: system-ui, sans-serif; }
canvas { display: block; width: 100%; height: 100%; }
#hud {
  position: fixed; top: 14px; left: 16px; padding: 8px 14px; border-radius: 10px;
  background: rgba(15, 23, 42, 0.78); border: 1px solid rgba(148, 163, 184, 0.3);
  display: flex; gap: 12px; align-items: baseline; font-size: 13px; pointer-events: none;
}
"#;
    atomic_write_utf8(&target_dir.join("style.css"), style_css)?;

    let game_js = r#"import * as THREE from 'three';

const sdk = window.GamePlatform;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x141926);

const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 100);
camera.position.set(0, 1.5, 5);

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);

scene.add(new THREE.AmbientLight(0xffffff, 0.7));
const light = new THREE.DirectionalLight(0x7dd3fc, 1.5);
light.position.set(4, 6, 5);
scene.add(light);

const mesh = new THREE.Mesh(
  new THREE.IcosahedronGeometry(1.35, 0),
  new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.25, metalness: 0.45, flatShading: true }),
);
scene.add(mesh);

let score = 0;
let fast = false;
let paused = false;
const scoreEl = document.getElementById('score');

function updateScore(val) {
  score = val;
  scoreEl.textContent = String(score);
}

window.addEventListener('pointerdown', () => {
  if (paused) return;
  updateScore(score + 10);
  mesh.scale.setScalar(1.18);
  sdk?.saveState({ score }).catch(() => {});
});

window.addEventListener('keydown', (e) => {
  if (e.code === 'Space') fast = !fast;
  if (e.code === 'KeyS') sdk?.submitScore(score, '模板演示').catch(() => {});
  if (e.code === 'KeyR') updateScore(0);
});

sdk?.loadState().then((s) => {
  if (s && typeof s.score === 'number') updateScore(s.score);
}).catch(() => {});
sdk?.onPause(() => { paused = true; });
sdk?.onResume(() => { paused = false; });
sdk?.onRestart(() => updateScore(0));

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

function animate() {
  requestAnimationFrame(animate);
  if (paused) return;
  const spd = fast ? 0.032 : 0.012;
  mesh.rotation.x += spd;
  mesh.rotation.y += spd * 1.3;
  mesh.scale.lerp(new THREE.Vector3(1, 1, 1), 0.12);
  renderer.render(scene, camera);
}
animate();
"#;
    atomic_write_utf8(&target_dir.join("game.js"), game_js)?;

    Ok(target_dir)
}

fn escape_xml(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::detector::detect_web_game_path;
    use tempfile::TempDir;

    #[test]
    fn scaffolds_detectable_threejs_game_and_refuses_non_empty_overwrite() {
        let tmp = TempDir::new().unwrap();
        let created =
            scaffold_threejs_game_template(tmp.path(), "星际立方实验室", Some("star-cube-lab"))
                .unwrap();
        assert!(created.join("index.html").is_file());
        assert!(created.join("game.json").is_file());
        assert!(created.join("game.js").is_file());

        let detected = detect_web_game_path(&created).unwrap();
        assert_eq!(detected.name, "星际立方实验室");
        assert!(detected.has_manifest);
        assert!(detected.has_readme);
        assert!(detected.engine_tags.iter().any(|t| t == "Three.js"));

        // 二次覆盖非空目录必须拒绝
        assert!(
            scaffold_threejs_game_template(tmp.path(), "星际立方实验室", Some("star-cube-lab"))
                .is_err()
        );
    }
}
