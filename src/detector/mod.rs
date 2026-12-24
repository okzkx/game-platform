//! 纯 Web（Three.js / WebGL / HTML5）小游戏智能探测引擎（严格只读、绝不写入用户游戏目录）。

use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};

use anyhow::{Context, Result, bail};

use crate::model::{DetectedGameCandidate, GameManifest, GameSourceKind};
use crate::storage::atomic::{normalize_path_str, validate_path_within_dir};
use crate::storage::readme::has_readme_in_dir;

const SKIP_DIRS: &[&str] = &[
    "node_modules",
    ".git",
    "target",
    ".agents",
    ".vscode",
    ".idea",
    "__pycache__",
];

const COVER_CANDIDATES: &[&str] = &[
    "cover.svg",
    "cover.png",
    "cover.webp",
    "cover.jpg",
    "cover.jpeg",
    "thumbnail.svg",
    "thumbnail.png",
    "preview.png",
    "assets/cover.svg",
    "assets/cover.png",
];

const MAX_SNIFF_BYTES: u64 = 128 * 1024;

/// 探测单个本地目录或单文件 `.html` 是否为纯 Web / Three.js 小游戏。
pub fn detect_web_game_path(raw_path: &Path) -> Result<DetectedGameCandidate> {
    if !raw_path.exists() {
        bail!("路径不存在：{}", raw_path.display());
    }

    if raw_path.is_file() {
        return detect_single_html_file(raw_path);
    }

    if raw_path.is_dir() {
        return detect_directory_game(raw_path);
    }

    bail!("不支持的路径类型：{}", raw_path.display());
}

/// 验证并构造在线/本地开发服纯 Web 游戏候选。
pub fn detect_web_game_url(raw_url: &str, custom_name: Option<&str>) -> Result<DetectedGameCandidate> {
    let trimmed = raw_url.trim();
    let lower = trimmed.to_ascii_lowercase();
    if !(lower.starts_with("http://") || lower.starts_with("https://")) {
        bail!("仅支持 http:// 或 https:// 开头的纯 Web 游戏地址");
    }
    let without_scheme = if lower.starts_with("https://") {
        &trimmed[8..]
    } else {
        &trimmed[7..]
    };
    let host_part = without_scheme.split('/').next().unwrap_or("").trim();
    if host_part.is_empty() || host_part.contains(' ') {
        bail!("URL 地址格式无效：{trimmed}");
    }

    let name = custom_name
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| format!("Web 游戏 ({host_part})"));

    let is_local_dev = host_part.starts_with("localhost")
        || host_part.starts_with("127.0.0.1")
        || host_part.starts_with("[::1]");

    Ok(DetectedGameCandidate {
        name,
        subtitle: if is_local_dev {
            "本地开发服热重载调试".to_string()
        } else {
            "在线纯 Web 小游戏".to_string()
        },
        description: format!("通过浏览器引擎直接加载的纯 Web 小游戏地址：{trimmed}"),
        source_kind: GameSourceKind::WebUrl,
        category: if is_local_dev {
            "自研本地".to_string()
        } else {
            "3D 创意".to_string()
        },
        tags: if is_local_dev {
            vec!["开发服".to_string(), "Web".to_string()]
        } else {
            vec!["在线 Web".to_string()]
        },
        engine_tags: vec!["Web URL".to_string()],
        root_path: trimmed.to_string(),
        entry_file: trimmed.to_string(),
        cover_path: None,
        has_manifest: false,
        has_readme: false,
        author: host_part.to_string(),
        version: "live".to_string(),
        accent_color: "#0c6b9a".to_string(),
        controls: Vec::new(),
        warnings: Vec::new(),
    })
}

/// 扫描父目录的一级子项（子目录或独立 `.html` 文件），批量发现可聚合的纯 Web / Three.js 游戏。
pub fn scan_parent_dir_for_games(parent_dir: &Path) -> Result<Vec<DetectedGameCandidate>> {
    if !parent_dir.is_dir() {
        bail!("父目录不存在或不是文件夹：{}", parent_dir.display());
    }

    let mut results = Vec::new();
    let entries = fs::read_dir(parent_dir)
        .with_context(|| format!("读取目录失败：{}", parent_dir.display()))?;

    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') || SKIP_DIRS.iter().any(|s| s.eq_ignore_ascii_case(&name)) {
            continue;
        }
        if path.is_dir() {
            if let Ok(candidate) = detect_directory_game(&path) {
                results.push(candidate);
            }
        } else if path.is_file()
            && is_html_file(&path)
            && let Ok(candidate) = detect_single_html_file(&path)
        {
            results.push(candidate);
        }
    }

    results.sort_by_key(|a| a.name.to_lowercase());
    Ok(results)
}

fn detect_single_html_file(file_path: &Path) -> Result<DetectedGameCandidate> {
    if !is_html_file(file_path) {
        bail!(
            "仅支持导入纯 Web 游戏目录或 .html / .htm 单文件：{}",
            file_path.display()
        );
    }

    let parent = file_path
        .parent()
        .context("无法解析 HTML 文件所在目录")?;
    let entry_file = file_path
        .file_name()
        .and_then(|n| n.to_str())
        .context("无法解析 HTML 文件名")?
        .to_string();

    let html_text = read_bounded_utf8(file_path, MAX_SNIFF_BYTES);
    let title = extract_html_title(&html_text).unwrap_or_else(|| {
        file_path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("未命名 Web 小游戏")
            .to_string()
    });

    let engine_tags = sniff_engine_tags(&html_text, None, &[]);
    let mut tags = vec!["单文件 HTML".to_string()];
    if engine_tags.iter().any(|t| t == "Three.js") {
        tags.push("Three.js".to_string());
    }

    Ok(DetectedGameCandidate {
        name: title,
        subtitle: "单文件纯 Web 小游戏".to_string(),
        description: format!("从本地单文件导入的纯 Web 小游戏（{entry_file}）"),
        source_kind: GameSourceKind::LocalHtml,
        category: "自研本地".to_string(),
        tags,
        engine_tags,
        root_path: normalize_path_str(parent),
        entry_file,
        cover_path: find_cover_in_dir(parent, None),
        has_manifest: false,
        has_readme: has_readme_in_dir(parent),
        author: "本地导入".to_string(),
        version: "1.0.0".to_string(),
        accent_color: "#1b568e".to_string(),
        controls: Vec::new(),
        warnings: Vec::new(),
    })
}

fn detect_directory_game(dir: &Path) -> Result<DetectedGameCandidate> {
    let manifest_path = dir.join("game.json");
    let mut warnings = Vec::new();
    let manifest: Option<GameManifest> = if manifest_path.is_file() {
        match fs::read_to_string(&manifest_path) {
            Ok(raw) => {
                let clean = raw.trim_start_matches('\u{feff}');
                match serde_json::from_str::<GameManifest>(clean) {
                    Ok(m) => Some(m),
                    Err(e) => {
                        warnings.push(format!("game.json 解析失败，已回退自动探测：{e}"));
                        None
                    }
                }
            }
            Err(_) => None,
        }
    } else {
        None
    };

    let entry_rel = resolve_entry_html(dir, manifest.as_ref().and_then(|m| m.entry.as_deref()))?;
    let entry_abs = validate_path_within_dir(dir, Path::new(&entry_rel))?;
    let entry_html = read_bounded_utf8(&entry_abs, MAX_SNIFF_BYTES);

    let pkg_text = dir
        .join("package.json")
        .is_file()
        .then(|| read_bounded_utf8(&dir.join("package.json"), MAX_SNIFF_BYTES));

    let js_samples = collect_top_js_samples(dir, entry_abs.parent().unwrap_or(dir));
    let mut engine_tags = sniff_engine_tags(&entry_html, pkg_text.as_deref(), &js_samples);
    if let Some(eng) = manifest.as_ref().and_then(|m| m.engine.as_deref()) {
        let trimmed = eng.trim();
        if !trimmed.is_empty() && !engine_tags.iter().any(|t| t.eq_ignore_ascii_case(trimmed)) {
            engine_tags.insert(0, trimmed.to_string());
        }
    }

    let folder_name = dir
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("未命名游戏")
        .to_string();

    let name = manifest
        .as_ref()
        .and_then(|m| m.name.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .or_else(|| extract_html_title(&entry_html))
        .unwrap_or(folder_name);

    let subtitle = manifest
        .as_ref()
        .and_then(|m| m.subtitle.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| {
            if engine_tags.iter().any(|t| t == "Three.js") {
                "本地 Three.js 3D 小游戏".to_string()
            } else {
                "本地纯 Web 小游戏".to_string()
            }
        });

    let description = manifest
        .as_ref()
        .and_then(|m| m.description.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| format!("本地目录纯 Web 小游戏，入口文件：{entry_rel}"));

    let category = manifest
        .as_ref()
        .and_then(|m| m.category.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| "自研本地".to_string());

    let mut tags = manifest
        .as_ref()
        .map(|m| m.tags.clone())
        .unwrap_or_default();
    if tags.is_empty() && engine_tags.iter().any(|t| t == "Three.js") {
        tags.push("Three.js".to_string());
    }

    let cover_path = find_cover_in_dir(dir, manifest.as_ref().and_then(|m| m.cover.as_deref()));
    let author = manifest
        .as_ref()
        .and_then(|m| m.author.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("本地自研")
        .to_string();
    let version = manifest
        .as_ref()
        .and_then(|m| m.version.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("1.0.0")
        .to_string();
    let accent_color = manifest
        .as_ref()
        .and_then(|m| m.accent_color.as_deref())
        .map(str::trim)
        .filter(|s| s.starts_with('#') && (s.len() == 4 || s.len() == 7))
        .unwrap_or("#1b568e")
        .to_string();
    let controls = manifest
        .as_ref()
        .map(|m| m.controls.clone())
        .unwrap_or_default();

    Ok(DetectedGameCandidate {
        name,
        subtitle,
        description,
        source_kind: GameSourceKind::LocalDir,
        category,
        tags,
        engine_tags,
        root_path: normalize_path_str(dir),
        entry_file: entry_rel.replace('\\', "/"),
        cover_path,
        has_manifest: manifest.is_some(),
        has_readme: has_readme_in_dir(dir),
        author,
        version,
        accent_color,
        controls,
        warnings,
    })
}

fn resolve_entry_html(dir: &Path, manifest_entry: Option<&str>) -> Result<String> {
    if let Some(custom) = manifest_entry.map(str::trim).filter(|s| !s.is_empty()) {
        let p = validate_path_within_dir(dir, Path::new(custom))?;
        if p.is_file() {
            return Ok(custom.replace('\\', "/"));
        }
    }

    for rel in ["index.html", "dist/index.html", "build/index.html", "public/index.html"] {
        if dir.join(rel).is_file() {
            return Ok(rel.to_string());
        }
    }

    if let Ok(entries) = fs::read_dir(dir) {
        let mut htmls: Vec<String> = entries
            .flatten()
            .filter_map(|e| {
                let p = e.path();
                if p.is_file() && is_html_file(&p) {
                    e.file_name().to_str().map(str::to_string)
                } else {
                    None
                }
            })
            .collect();
        htmls.sort();
        if let Some(first) = htmls.into_iter().next() {
            return Ok(first);
        }
    }

    bail!(
        "目录中未找到纯 Web 入口文件（index.html / dist/index.html / *.html）：{}",
        dir.display()
    );
}

fn find_cover_in_dir(dir: &Path, manifest_cover: Option<&str>) -> Option<String> {
    if let Some(custom) = manifest_cover.map(str::trim).filter(|s| !s.is_empty())
        && let Ok(p) = validate_path_within_dir(dir, Path::new(custom))
        && p.is_file()
    {
        return Some(custom.replace('\\', "/"));
    }
    for rel in COVER_CANDIDATES {
        if dir.join(rel).is_file() {
            return Some((*rel).to_string());
        }
    }
    None
}

fn is_html_file(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("html") || ext.eq_ignore_ascii_case("htm"))
}

fn read_bounded_utf8(path: &Path, limit: u64) -> String {
    let Ok(mut f) = File::open(path) else {
        return String::new();
    };
    let mut buf = Vec::new();
    let _ = f.by_ref().take(limit).read_to_end(&mut buf);
    String::from_utf8_lossy(&buf).into_owned()
}

fn collect_top_js_samples(dir: &Path, entry_dir: &Path) -> Vec<String> {
    let mut dirs_to_check: Vec<PathBuf> = vec![entry_dir.to_path_buf()];
    if entry_dir != dir {
        dirs_to_check.push(dir.to_path_buf());
    }
    if dir.join("src").is_dir() {
        dirs_to_check.push(dir.join("src"));
    }

    let mut samples = Vec::new();
    for d in dirs_to_check {
        let Ok(entries) = fs::read_dir(&d) else {
            continue;
        };
        for entry in entries.flatten() {
            if samples.len() >= 4 {
                return samples;
            }
            let p = entry.path();
            if p.is_file()
                && let Some(ext) = p.extension().and_then(|e| e.to_str())
                && matches!(
                    ext.to_ascii_lowercase().as_str(),
                    "js" | "mjs" | "ts" | "tsx"
                )
            {
                samples.push(read_bounded_utf8(&p, 32 * 1024));
            }
        }
    }
    samples
}

fn sniff_engine_tags(html: &str, package_json: Option<&str>, js_samples: &[String]) -> Vec<String> {
    let mut combined = String::with_capacity(html.len() + 1024);
    combined.push_str(html);
    if let Some(pkg) = package_json {
        combined.push('\n');
        combined.push_str(pkg);
    }
    for s in js_samples {
        combined.push('\n');
        combined.push_str(s);
    }
    let lower = combined.to_ascii_lowercase();

    let mut tags = Vec::new();
    let has_three = lower.contains("three.module")
        || lower.contains("\"three\"")
        || lower.contains("'three'")
        || lower.contains("three.webglrenderer")
        || lower.contains("webglrenderer")
        || lower.contains("perspectivecamera")
        || lower.contains("@react-three");
    if has_three {
        tags.push("Three.js".to_string());
    }

    if has_three || lower.contains("webgl2") || lower.contains("webgl") {
        tags.push("WebGL".to_string());
    } else if lower.contains("<canvas") || lower.contains("getcontext('2d'") || lower.contains("getcontext(\"2d\"") {
        tags.push("Canvas 2D".to_string());
    }

    if lower.contains("type=\"module\"") || lower.contains("type='module'") || lower.contains("importmap") {
        tags.push("ES Module".to_string());
    }
    if lower.contains("audiocontext") || lower.contains("webkitaudiocontext") {
        tags.push("WebAudio".to_string());
    }
    if tags.is_empty() {
        tags.push("HTML5".to_string());
    }
    tags
}

fn extract_html_title(html: &str) -> Option<String> {
    let lower = html.to_ascii_lowercase();
    let start = lower.find("<title")?;
    let after_open = lower[start..].find('>')? + start + 1;
    let end = lower[after_open..].find("</title>")? + after_open;
    let title = html[after_open..end].trim();
    if title.is_empty() {
        None
    } else {
        Some(title.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn detects_threejs_manifest_directory_read_only() {
        let tmp = TempDir::new().unwrap();
        let dir = tmp.path().join("cyber-runner");
        fs::create_dir_all(&dir).unwrap();
        fs::write(
            dir.join("game.json"),
            r#"{"name":"赛博冲刺","category":"动作跑酷","tags":["跑酷","3D"],"cover":"cover.svg"}"#,
        )
        .unwrap();
        fs::write(
            dir.join("index.html"),
            r#"<!doctype html><title>Fallback</title><script type="module" src="./game.js"></script>"#,
        )
        .unwrap();
        fs::write(
            dir.join("game.js"),
            r#"import * as THREE from 'three'; const r = new THREE.WebGLRenderer();"#,
        )
        .unwrap();
        fs::write(dir.join("cover.svg"), "<svg></svg>").unwrap();
        fs::write(dir.join("README.md"), "# 赛博冲刺").unwrap();

        let count_before = fs::read_dir(&dir).unwrap().count();
        let cand = detect_web_game_path(&dir).unwrap();
        let count_after = fs::read_dir(&dir).unwrap().count();

        assert_eq!(count_before, count_after);
        assert_eq!(cand.name, "赛博冲刺");
        assert_eq!(cand.source_kind, GameSourceKind::LocalDir);
        assert_eq!(cand.entry_file, "index.html");
        assert!(cand.has_manifest);
        assert!(cand.has_readme);
        assert_eq!(cand.cover_path.as_deref(), Some("cover.svg"));
        assert!(cand.engine_tags.iter().any(|t| t == "Three.js"));
        assert!(cand.engine_tags.iter().any(|t| t == "ES Module"));
    }

    #[test]
    fn detects_vite_dist_single_html_and_batch_parent() {
        let tmp = TempDir::new().unwrap();
        let vite_game = tmp.path().join("vite-cube");
        fs::create_dir_all(vite_game.join("dist")).unwrap();
        fs::write(
            vite_game.join("dist").join("index.html"),
            "<title>立方体世界</title><canvas></canvas>",
        )
        .unwrap();

        let single = tmp.path().join("mini-pong.html");
        fs::write(&single, "<title>极简乒乓</title><canvas></canvas>").unwrap();

        let ignored = tmp.path().join("node_modules");
        fs::create_dir_all(&ignored).unwrap();
        fs::write(ignored.join("index.html"), "<title>Ignored</title>").unwrap();

        let batch = scan_parent_dir_for_games(tmp.path()).unwrap();
        assert_eq!(batch.len(), 2);
        assert!(batch.iter().any(|c| c.name == "立方体世界" && c.entry_file == "dist/index.html"));
        assert!(batch.iter().any(|c| c.name == "极简乒乓" && c.source_kind == GameSourceKind::LocalHtml));
    }

    #[test]
    fn validates_web_game_urls() {
        let ok = detect_web_game_url("http://localhost:5173/demo", Some("开发服测试")).unwrap();
        assert_eq!(ok.source_kind, GameSourceKind::WebUrl);
        assert_eq!(ok.name, "开发服测试");
        assert!(detect_web_game_url("javascript:alert(1)", None).is_err());
        assert!(detect_web_game_url("file:///C:/game.html", None).is_err());
    }
}
