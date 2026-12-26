//! 单款纯 Web 游戏工程文件只读清点器（严格零写入、防路径穿越、防符号链接越界）。

use std::fs;
use std::path::Path;

use crate::model::{GameEntry, GameFileCategory, GameFileEntry, GameFilesListing, GameSourceKind};
use crate::runtime::embedded::{
    list_builtin_game_file_entries_in, resolve_builtin_games_dir,
};
use crate::storage::atomic::validate_path_within_dir;
use crate::storage::readme::image_mime_from_path;

pub const MAX_LISTED_GAME_FILES: usize = 500;
const MAX_WALK_DEPTH: usize = 8;

const SKIP_DIRS: &[&str] = &[
    ".git",
    "node_modules",
    "target",
    ".vite",
    ".vscode",
    ".idea",
    "__pycache__",
];

/// 按游戏来源安全清点单款项目的代码、美术资产与文档文件清单（严格只读，绝不写入任何文件）。
pub fn list_game_project_files(game: &GameEntry) -> GameFilesListing {
    let dir = resolve_builtin_games_dir(None, None);
    list_game_project_files_with_games_dir(game, dir.as_deref())
}

/// 在显式指定 `games/` 资产目录的上下文中安全清点单款项目文件清单。
pub fn list_game_project_files_with_games_dir(
    game: &GameEntry,
    games_dir: Option<&Path>,
) -> GameFilesListing {
    let entry_norm = normalize_rel_path(&game.entry_file);
    match game.source_kind {
        GameSourceKind::Builtin => {
            let raw = list_builtin_game_file_entries_in(games_dir, &game.root_path);
            let truncated = raw.len() >= MAX_LISTED_GAME_FILES;
            let files: Vec<GameFileEntry> = raw
                .into_iter()
                .take(MAX_LISTED_GAME_FILES)
                .map(|(rel, size)| build_file_entry(&rel, size, &entry_norm))
                .collect();
            finalize_listing(game, !files.is_empty(), truncated, files)
        }
        GameSourceKind::LocalDir => list_local_dir_files(game, &entry_norm),
        GameSourceKind::LocalHtml => list_local_html_files(game, &entry_norm),
        GameSourceKind::WebUrl | GameSourceKind::DesignOnly => GameFilesListing {
            game_id: game.id.clone(),
            source_kind: game.source_kind,
            root_path: game.root_path.clone(),
            entry_file: game.entry_file.clone(),
            readable: false,
            total_files: 0,
            total_bytes: 0,
            truncated: false,
            files: Vec::new(),
        },
    }
}

fn list_local_dir_files(game: &GameEntry, entry_norm: &str) -> GameFilesListing {
    let base = Path::new(&game.root_path);
    if !base.is_dir() {
        return finalize_listing(game, false, false, Vec::new());
    }
    let Ok(base_canon) = fs::canonicalize(base) else {
        return finalize_listing(game, false, false, Vec::new());
    };

    let mut raw: Vec<(String, u64)> = Vec::new();
    let mut truncated = false;
    walk_local_dir_safe(&base_canon, &base_canon, 0, &mut raw, &mut truncated);
    raw.sort_by(|a, b| a.0.cmp(&b.0));

    let files: Vec<GameFileEntry> = raw
        .into_iter()
        .map(|(rel, size)| build_file_entry(&rel, size, entry_norm))
        .collect();
    finalize_listing(game, true, truncated, files)
}

fn walk_local_dir_safe(
    base_canon: &Path,
    dir: &Path,
    depth: usize,
    out: &mut Vec<(String, u64)>,
    truncated: &mut bool,
) {
    if depth > MAX_WALK_DEPTH {
        *truncated = true;
        return;
    }
    let Ok(read) = fs::read_dir(dir) else {
        return;
    };
    for entry in read.flatten() {
        if out.len() >= MAX_LISTED_GAME_FILES {
            *truncated = true;
            break;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if SKIP_DIRS.iter().any(|s| s.eq_ignore_ascii_case(&name)) {
            continue;
        }
        let path = entry.path();
        // 严格防越界与防符号链接跳出基准目录
        let Ok(safe) = validate_path_within_dir(base_canon, &path) else {
            continue;
        };
        if safe.is_dir() {
            walk_local_dir_safe(base_canon, &safe, depth + 1, out, truncated);
        } else if safe.is_file()
            && let Ok(rel) = safe.strip_prefix(base_canon)
        {
            let rel_posix = normalize_rel_path(&rel.to_string_lossy());
            let size = fs::metadata(&safe).map(|m| m.len()).unwrap_or(0);
            out.push((rel_posix, size));
        }
    }
}

fn list_local_html_files(game: &GameEntry, entry_norm: &str) -> GameFilesListing {
    let base = Path::new(&game.root_path);
    if !base.is_dir() {
        return finalize_listing(game, false, false, Vec::new());
    }
    let mut files = Vec::new();
    let mut seen = Vec::new();

    // 单文件 HTML 只列入口本身与显式封面，避免枚举桌面/下载目录的无关文件
    let mut push_if_safe = |rel_raw: &str| {
        let rel = normalize_rel_path(rel_raw);
        if rel.is_empty() || seen.iter().any(|s: &String| s.eq_ignore_ascii_case(&rel)) {
            return;
        }
        if let Ok(safe) = validate_path_within_dir(base, Path::new(&rel))
            && safe.is_file()
        {
            let size = fs::metadata(&safe).map(|m| m.len()).unwrap_or(0);
            seen.push(rel.clone());
            files.push(build_file_entry(&rel, size, entry_norm));
        }
    };

    push_if_safe(&game.entry_file);
    if let Some(cover) = game.cover_path.as_deref() {
        push_if_safe(cover);
    }

    let readable = !files.is_empty();
    finalize_listing(game, readable, false, files)
}

fn finalize_listing(
    game: &GameEntry,
    readable: bool,
    truncated: bool,
    files: Vec<GameFileEntry>,
) -> GameFilesListing {
    let total_files = files.len();
    let total_bytes = files.iter().map(|f| f.size_bytes).sum();
    GameFilesListing {
        game_id: game.id.clone(),
        source_kind: game.source_kind,
        root_path: game.root_path.clone(),
        entry_file: game.entry_file.clone(),
        readable,
        total_files,
        total_bytes,
        truncated,
        files,
    }
}

fn build_file_entry(rel_path: &str, size_bytes: u64, entry_norm: &str) -> GameFileEntry {
    let norm = normalize_rel_path(rel_path);
    let p = Path::new(&norm);
    let name = p
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or(&norm)
        .to_string();
    let is_image = image_mime_from_path(p).is_some();
    let category = classify_game_file(&norm, &name, is_image);
    let is_entry = !entry_norm.is_empty() && norm.eq_ignore_ascii_case(entry_norm);
    GameFileEntry {
        rel_path: norm,
        name,
        category,
        size_bytes,
        is_entry,
        is_image,
    }
}

fn normalize_rel_path(raw: &str) -> String {
    raw.trim()
        .replace('\\', "/")
        .trim_start_matches("./")
        .trim_start_matches('/')
        .to_string()
}

pub fn classify_game_file(rel_path: &str, file_name: &str, is_image: bool) -> GameFileCategory {
    if is_image {
        return GameFileCategory::Art;
    }
    let lower_name = file_name.to_ascii_lowercase();
    if lower_name.starts_with("readme")
        || lower_name.starts_with("license")
        || lower_name.starts_with("changelog")
    {
        return GameFileCategory::Doc;
    }
    let ext = Path::new(rel_path)
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    match ext.as_str() {
        "md" | "markdown" | "mdx" | "txt" | "rst" | "pdf" => GameFileCategory::Doc,
        "glb" | "gltf" | "obj" | "mtl" | "fbx" | "hdr" | "exr" | "ktx2" | "mp3" | "wav"
        | "ogg" | "flac" | "woff" | "woff2" | "ttf" | "otf" => GameFileCategory::Art,
        "html" | "htm" | "css" | "scss" | "less" | "js" | "mjs" | "cjs" | "ts" | "tsx"
        | "jsx" | "json" | "glsl" | "vert" | "frag" | "wgsl" | "wasm" | "map" => {
            GameFileCategory::Code
        }
        _ => GameFileCategory::Other,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn lists_local_dir_files_with_categories_and_skips_ignored_dirs() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path().join("demo-island");
        fs::create_dir_all(root.join("src")).unwrap();
        fs::create_dir_all(root.join("assets")).unwrap();
        fs::create_dir_all(root.join("node_modules/pkg")).unwrap();
        fs::create_dir_all(root.join(".git")).unwrap();

        fs::write(root.join("index.html"), "<html></html>").unwrap();
        fs::write(root.join("src/water.js"), "export const x = 1;").unwrap();
        fs::write(root.join("assets/cover.svg"), "<svg/>").unwrap();
        fs::write(root.join("README.md"), "# Demo").unwrap();
        fs::write(root.join("node_modules/pkg/index.js"), "ignored").unwrap();
        fs::write(root.join(".git/HEAD"), "ref: refs/heads/main").unwrap();

        let entry = GameEntry {
            id: "demo-1".to_string(),
            source_kind: GameSourceKind::LocalDir,
            root_path: root.to_string_lossy().to_string(),
            entry_file: "index.html".to_string(),
            ..Default::default()
        };

        let listing = list_game_project_files(&entry);
        assert!(listing.readable);
        assert!(!listing.truncated);
        assert_eq!(listing.total_files, 4);
        assert!(listing.files.iter().any(|f| f.rel_path == "index.html" && f.is_entry && f.category == GameFileCategory::Code));
        assert!(listing.files.iter().any(|f| f.rel_path == "src/water.js" && f.category == GameFileCategory::Code));
        assert!(listing.files.iter().any(|f| f.rel_path == "assets/cover.svg" && f.category == GameFileCategory::Art && f.is_image));
        assert!(listing.files.iter().any(|f| f.rel_path == "README.md" && f.category == GameFileCategory::Doc));
        assert!(!listing.files.iter().any(|f| f.rel_path.contains("node_modules") || f.rel_path.contains(".git")));
    }

    #[test]
    fn blocks_traversal_in_local_html_and_lists_builtin_files() {
        let tmp = TempDir::new().unwrap();
        let game_dir = tmp.path().join("single");
        fs::create_dir_all(&game_dir).unwrap();
        fs::write(game_dir.join("play.html"), "<html>ok</html>").unwrap();
        fs::write(game_dir.join("unrelated.txt"), "do not list").unwrap();
        fs::write(tmp.path().join("secret.svg"), "<svg/>").unwrap();

        let html_entry = GameEntry {
            id: "html-1".to_string(),
            source_kind: GameSourceKind::LocalHtml,
            root_path: game_dir.to_string_lossy().to_string(),
            entry_file: "play.html".to_string(),
            cover_path: Some("../secret.svg".to_string()),
            ..Default::default()
        };
        let listing = list_game_project_files(&html_entry);
        assert!(listing.readable);
        assert_eq!(listing.total_files, 1);
        assert_eq!(listing.files[0].rel_path, "play.html");
        assert!(listing.files[0].is_entry);

        let builtin_entry = GameEntry {
            id: "island-jelly".to_string(),
            source_kind: GameSourceKind::Builtin,
            root_path: "island-jelly".to_string(),
            entry_file: "index.html".to_string(),
            ..Default::default()
        };
        let builtin_listing = list_game_project_files(&builtin_entry);
        assert!(builtin_listing.readable);
        assert!(builtin_listing.files.iter().any(|f| f.rel_path == "index.html" && f.is_entry));
        assert!(builtin_listing.files.iter().any(|f| f.rel_path == "cover.svg" && f.is_image));
        assert!(builtin_listing.files.iter().any(|f| f.rel_path == "README.md" && f.category == GameFileCategory::Doc));
    }
}
