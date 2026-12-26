//! 平台底座离线资源与 `games/**` 创意试玩资产动态读盘访问器：
//! - 离线 Three.js 核心、`gp-sdk.js` 与 MCP 单文件界面仍保留编译期内嵌，确保底座零外网；
//! - `games/**` 全部游戏包改为运行时动态读盘（支持 `--games-dir`、`GAME_PLATFORM_GAMES_DIR`、`--plugin-root`、
//!   可执行文件向上寻址、工作目录与源码仓回退），改游戏热生效、免重编平台。

use std::fs;
use std::path::{Path, PathBuf};

use crate::storage::atomic::validate_path_within_dir;

include!(concat!(env!("OUT_DIR"), "/embedded_assets.rs"));

/// 支持显式指定游戏资产目录的环境变量名。
pub const ENV_GAMES_DIR: &str = "GAME_PLATFORM_GAMES_DIR";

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

/// 按优先级解析平台同仓/随包 `games/` 资产根目录：
/// 1. 显式 CLI 参数 `--games-dir`（显式指定时严格生效，不做静默回退）；
/// 2. 环境变量 `GAME_PLATFORM_GAMES_DIR`；
/// 3. `--plugin-root` 下的 `games/`；
/// 4. 当前可执行文件向上 5 级祖先中的 `games/` 或 `resources/games/`；
/// 5. 当前工作目录下的 `games/`；
/// 6. 编译期记录的工程根目录 `CARGO_MANIFEST_DIR/games`。
pub fn resolve_builtin_games_dir(
    explicit_games_dir: Option<&Path>,
    plugin_root: Option<&Path>,
) -> Option<PathBuf> {
    if let Some(dir) = explicit_games_dir {
        return Some(dir.to_path_buf());
    }
    if let Ok(env_val) = std::env::var(ENV_GAMES_DIR) {
        let trimmed = env_val.trim();
        if !trimmed.is_empty() {
            return Some(PathBuf::from(trimmed));
        }
    }
    if let Some(root) = plugin_root {
        let candidate = root.join("games");
        if candidate.is_dir() {
            return Some(candidate);
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        for ancestor in exe.ancestors().skip(1).take(5) {
            let direct = ancestor.join("games");
            if direct.is_dir() {
                return Some(direct);
            }
            let bundled = ancestor.join("resources").join("games");
            if bundled.is_dir() {
                return Some(bundled);
            }
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        let candidate = cwd.join("games");
        if candidate.is_dir() {
            return Some(candidate);
        }
    }
    let manifest_candidate = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("games");
    if manifest_candidate.is_dir() {
        return Some(manifest_candidate);
    }
    None
}

fn sanitize_builtin_slug(slug: &str) -> Option<&str> {
    let clean = slug.trim().trim_matches('/');
    if clean.is_empty()
        || clean == "."
        || clean == ".."
        || clean.contains("..")
        || clean.contains('/')
        || clean.contains('\\')
        || clean.contains(':')
    {
        return None;
    }
    Some(clean)
}

/// 在指定 `games_dir` 下防越界读取单个内置创意试玩游戏的相对文件。
pub fn load_builtin_game_file_in(
    games_dir: Option<&Path>,
    slug: &str,
    rel_path: &str,
) -> Option<Vec<u8>> {
    let clean_slug = sanitize_builtin_slug(slug)?;
    let clean_rel = rel_path.trim_start_matches('/').replace('\\', "/");
    if clean_rel.is_empty()
        || clean_rel.contains("..")
        || clean_rel.starts_with('/')
        || (clean_rel.len() >= 2 && clean_rel.as_bytes()[1] == b':')
    {
        return None;
    }

    let root = games_dir?;
    if !root.is_dir() {
        return None;
    }
    let base = validate_path_within_dir(root, Path::new(clean_slug)).ok()?;
    if !base.is_dir() {
        return None;
    }
    let safe = validate_path_within_dir(&base, Path::new(&clean_rel)).ok()?;
    if !safe.is_file() {
        return None;
    }
    fs::read(safe).ok()
}

/// 默认路径下读取平台 `games/<slug>/<rel_path>` 文件。
pub fn load_builtin_game_file(slug: &str, rel_path: &str) -> Option<Vec<u8>> {
    let dir = resolve_builtin_games_dir(None, None)?;
    load_builtin_game_file_in(Some(&dir), slug, rel_path)
}

/// 在指定 `games_dir` 下动态扫描全部含 `game.json` 的创意试玩目录 slug。
pub fn list_builtin_game_slugs_in(games_dir: Option<&Path>) -> Vec<String> {
    let Some(root) = games_dir else {
        return Vec::new();
    };
    if !root.is_dir() {
        return Vec::new();
    }
    let mut slugs: Vec<String> = Vec::new();
    if let Ok(entries) = fs::read_dir(root) {
        for entry in entries.flatten() {
            let Some(name) = entry.file_name().to_str().map(ToString::to_string) else {
                continue;
            };
            if sanitize_builtin_slug(&name).is_none() {
                continue;
            }
            let Ok(safe_dir) = validate_path_within_dir(root, Path::new(&name)) else {
                continue;
            };
            if safe_dir.is_dir() && safe_dir.join("game.json").is_file() {
                slugs.push(name);
            }
        }
    }
    slugs.sort();
    slugs
}

/// 默认路径下扫描全部含 `game.json` 的平台游戏 slug。
pub fn list_builtin_game_slugs() -> Vec<String> {
    let dir = resolve_builtin_games_dir(None, None);
    list_builtin_game_slugs_in(dir.as_deref())
}

/// 在指定 `games_dir` 下防越界列出单款创意试玩游戏的全部相对文件及字节数。
pub fn list_builtin_game_file_entries_in(
    games_dir: Option<&Path>,
    slug: &str,
) -> Vec<(String, u64)> {
    let Some(clean_slug) = sanitize_builtin_slug(slug) else {
        return Vec::new();
    };
    let Some(root) = games_dir else {
        return Vec::new();
    };
    if !root.is_dir() {
        return Vec::new();
    }
    let Ok(base) = validate_path_within_dir(root, Path::new(clean_slug)) else {
        return Vec::new();
    };
    if !base.is_dir() {
        return Vec::new();
    }
    let base_canon = fs::canonicalize(&base).unwrap_or(base);
    let mut out = Vec::new();
    collect_disk_builtin_files(&base_canon, &base_canon, 0, &mut out);
    out.sort_by(|a, b| a.0.cmp(&b.0));
    out
}

/// 默认路径下列出单款平台游戏的全部相对文件及字节数。
pub fn list_builtin_game_file_entries(slug: &str) -> Vec<(String, u64)> {
    let dir = resolve_builtin_games_dir(None, None);
    list_builtin_game_file_entries_in(dir.as_deref(), slug)
}

fn collect_disk_builtin_files(
    base_canon: &Path,
    dir: &Path,
    depth: usize,
    out: &mut Vec<(String, u64)>,
) {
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
        if matches!(
            name.as_str(),
            ".git" | "node_modules" | "target" | ".vite" | ".vscode" | ".idea" | "__pycache__"
        ) {
            continue;
        }
        let Ok(safe) = validate_path_within_dir(base_canon, &path) else {
            continue;
        };
        if safe.is_dir() {
            collect_disk_builtin_files(base_canon, &safe, depth + 1, out);
        } else if safe.is_file()
            && let Ok(rel) = safe.strip_prefix(base_canon)
        {
            let size = fs::metadata(&safe).map(|m| m.len()).unwrap_or(0);
            out.push((rel.to_string_lossy().replace('\\', "/"), size));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn loads_dynamic_games_from_custom_dir_and_blocks_traversal() {
        let tmp = TempDir::new().unwrap();
        let games_root = tmp.path().join("games");
        let demo = games_root.join("spark-test");
        fs::create_dir_all(demo.join("src")).unwrap();
        fs::write(demo.join("game.json"), r#"{"name":"Spark"}"#).unwrap();
        fs::write(demo.join("src/main.js"), "console.log('v1');").unwrap();
        fs::write(tmp.path().join("secret.txt"), "top-secret").unwrap();

        assert_eq!(
            list_builtin_game_slugs_in(Some(&games_root)),
            vec!["spark-test".to_string()]
        );

        let v1 = load_builtin_game_file_in(Some(&games_root), "spark-test", "src/main.js").unwrap();
        assert_eq!(String::from_utf8_lossy(&v1), "console.log('v1');");

        // 直接改写磁盘文件后即时读到最新版本（零重编热生效）
        fs::write(demo.join("src/main.js"), "console.log('v2');").unwrap();
        let v2 = load_builtin_game_file_in(Some(&games_root), "spark-test", "src/main.js").unwrap();
        assert_eq!(String::from_utf8_lossy(&v2), "console.log('v2');");

        // 越界 slug 或相对路径一律拦截
        assert!(load_builtin_game_file_in(Some(&games_root), "..", "secret.txt").is_none());
        assert!(
            load_builtin_game_file_in(Some(&games_root), "spark-test", "../../secret.txt")
                .is_none()
        );
    }
}
