//! 离线共享 Three.js 模块、`gp-sdk.js` 与内置游戏编译期嵌入资源访问器（支持 dev 模式直读磁盘热改）。

use std::fs;
use std::path::{Path, PathBuf};

use crate::storage::atomic::validate_path_within_dir;

include!(concat!(env!("OUT_DIR"), "/embedded_assets.rs"));

fn dev_workspace_root() -> Option<PathBuf> {
    if cfg!(debug_assertions) {
        let p = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
        if p.is_dir() {
            return Some(p);
        }
    }
    None
}

pub fn load_shared_three_module() -> Vec<u8> {
    if let Some(root) = dev_workspace_root() {
        let p = root.join("node_modules/three/build/three.module.min.js");
        if let Ok(bytes) = fs::read(p) {
            return bytes;
        }
    }
    EMBEDDED_THREE_MODULE_JS.to_vec()
}

pub fn load_shared_three_core() -> Vec<u8> {
    if let Some(root) = dev_workspace_root() {
        let p = root.join("node_modules/three/build/three.core.min.js");
        if let Ok(bytes) = fs::read(p) {
            return bytes;
        }
    }
    EMBEDDED_THREE_CORE_JS.to_vec()
}

pub fn load_shared_gp_sdk() -> Vec<u8> {
    if let Some(root) = dev_workspace_root() {
        let p = root.join("shared/gp-sdk.js");
        if let Ok(bytes) = fs::read(p) {
            return bytes;
        }
    }
    EMBEDDED_GP_SDK_JS.to_vec()
}

pub fn load_embedded_mcp_app_html() -> &'static [u8] {
    EMBEDDED_MCP_APP_HTML
}

/// 读取内置游戏目录内的相对文件：dev 模式优先直读磁盘 `games/<slug>/<rel>`，否则读取编译期内嵌字节。
pub fn load_builtin_game_file(slug: &str, rel_path: &str) -> Option<Vec<u8>> {
    let clean_rel = rel_path.trim_start_matches('/').replace('\\', "/");
    if clean_rel.is_empty() || clean_rel.contains("..") {
        return None;
    }

    if let Some(root) = dev_workspace_root() {
        let base = root.join("games").join(slug);
        if base.is_dir()
            && let Ok(safe) = validate_path_within_dir(&base, Path::new(&clean_rel))
            && safe.is_file()
            && let Ok(bytes) = fs::read(safe)
        {
            return Some(bytes);
        }
    }

    let key = format!("{slug}/{clean_rel}");
    EMBEDDED_BUILTIN_FILES
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case(&key))
        .map(|(_, bytes)| (*bytes).to_vec())
}

/// 列出所有已内置游戏的 slug（即 `games/<slug>/game.json`）。
pub fn list_builtin_game_slugs() -> Vec<String> {
    let mut slugs: Vec<String> = Vec::new();
    if let Some(root) = dev_workspace_root() {
        let games_dir = root.join("games");
        if let Ok(entries) = fs::read_dir(games_dir) {
            for entry in entries.flatten() {
                let p = entry.path();
                if p.is_dir()
                    && p.join("game.json").is_file()
                    && let Some(name) = entry.file_name().to_str()
                {
                    slugs.push(name.to_string());
                }
            }
        }
    }
    for (k, _) in EMBEDDED_BUILTIN_FILES {
        if let Some(slug) = k.strip_suffix("/game.json")
            && !slug.contains('/')
            && !slugs.iter().any(|s| s == slug)
        {
            slugs.push(slug.to_string());
        }
    }
    slugs.sort();
    slugs
}

/// 列出单个内置游戏目录的全部相对文件路径及字节数（dev 模式优先读磁盘热改，否则读编译期内嵌资源）。
pub fn list_builtin_game_file_entries(slug: &str) -> Vec<(String, u64)> {
    let clean_slug = slug.trim().trim_matches('/');
    if clean_slug.is_empty() || clean_slug.contains("..") || clean_slug.contains('\\') {
        return Vec::new();
    }

    if let Some(root) = dev_workspace_root() {
        let base = root.join("games").join(clean_slug);
        if base.is_dir() {
            let mut out = Vec::new();
            collect_dev_builtin_files(&base, &base, 0, &mut out);
            out.sort_by(|a, b| a.0.cmp(&b.0));
            return out;
        }
    }

    let prefix = format!("{clean_slug}/");
    let mut out: Vec<(String, u64)> = EMBEDDED_BUILTIN_FILES
        .iter()
        .filter_map(|(k, bytes)| {
            k.strip_prefix(&prefix)
                .map(|rel| (rel.to_string(), bytes.len() as u64))
        })
        .collect();
    out.sort_by(|a, b| a.0.cmp(&b.0));
    out
}

fn collect_dev_builtin_files(base: &Path, dir: &Path, depth: usize, out: &mut Vec<(String, u64)>) {
    if depth > 8 || out.len() >= 500 {
        return;
    }
    let Ok(read) = fs::read_dir(dir) else {
        return;
    };
    for entry in read.flatten() {
        if out.len() >= 500 {
            break;
        }
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if name == ".git" || name == "node_modules" || name == "target" {
            continue;
        }
        let Ok(safe) = validate_path_within_dir(base, &path) else {
            continue;
        };
        if safe.is_dir() {
            collect_dev_builtin_files(base, &safe, depth + 1, out);
        } else if safe.is_file()
            && let Ok(rel) = safe.strip_prefix(fs::canonicalize(base).unwrap_or_else(|_| base.to_path_buf()))
        {
            let size = fs::metadata(&safe).map(|m| m.len()).unwrap_or(0);
            out.push((rel.to_string_lossy().replace('\\', "/"), size));
        }
    }
}
