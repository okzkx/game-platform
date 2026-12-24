//! 游戏目录 README 文档、封面图与同目录本地图片只读安全读取器（零写入、强越界防护、UTF-8 边界截断）。

use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use anyhow::{Context, Result, bail};
use base64::Engine as _;

use crate::model::{GameReadmeAssetDto, GameReadmeDto};
use crate::storage::atomic::{normalize_path_str, validate_path_within_dir};

pub const MAX_README_BYTES: usize = 512 * 1024;
pub const MAX_IMAGE_ASSET_BYTES: usize = 4 * 1024 * 1024;

pub fn read_game_readme(root_path: &Path) -> GameReadmeDto {
    let Some(base_dir) = resolve_base_dir(root_path) else {
        return GameReadmeDto::default();
    };
    let Some(found) = find_best_readme_in_dir(&base_dir) else {
        return GameReadmeDto::default();
    };
    load_readme_file(&found)
}

pub fn has_readme_in_dir(dir: &Path) -> bool {
    find_best_readme_in_dir(dir).is_some()
}

/// 将游戏目录内安全的相对图片转为 `data:<mime>;base64,...`。
pub fn read_game_image_asset(root_path: &Path, relative_src: &str) -> Result<GameReadmeAssetDto> {
    let trimmed = relative_src.trim();
    if trimmed.is_empty() {
        return Ok(GameReadmeAssetDto::default());
    }
    let lower = trimmed.to_ascii_lowercase();
    if lower.starts_with("http://")
        || lower.starts_with("https://")
        || lower.starts_with("data:")
        || lower.starts_with("javascript:")
        || lower.starts_with("vbscript:")
        || lower.starts_with("mailto:")
        || lower.starts_with("file:")
    {
        bail!("安全拦截：不允许通过本地图片接口加载外部协议地址");
    }

    let clean_raw = trimmed
        .split('#')
        .next()
        .unwrap_or("")
        .split('?')
        .next()
        .unwrap_or("")
        .trim();
    let decoded = percent_decode_utf8(clean_raw);
    let rel_clean = decoded.trim_start_matches("./").trim_start_matches(".\\");
    if rel_clean.is_empty() {
        return Ok(GameReadmeAssetDto::default());
    }
    let rel_path = Path::new(rel_clean);
    if rel_path.is_absolute()
        || rel_clean.starts_with('/')
        || rel_clean.starts_with('\\')
        || (rel_clean.len() >= 2 && rel_clean.as_bytes()[1] == b':')
    {
        bail!("安全拦截：仅允许读取游戏目录内的相对路径图片");
    }

    let Some(mime) = image_mime_from_path(rel_path) else {
        bail!("不支持的图片格式：{rel_clean}");
    };

    let Some(base_dir) = resolve_base_dir(root_path) else {
        return Ok(GameReadmeAssetDto::default());
    };
    let target = validate_path_within_dir(&base_dir, rel_path)?;
    if !target.is_file() {
        return Ok(GameReadmeAssetDto::default());
    }

    let meta = fs::metadata(&target)
        .with_context(|| format!("读取图片元数据失败：{}", target.display()))?;
    if meta.len() as usize > MAX_IMAGE_ASSET_BYTES {
        bail!("图片体积超过上限（最大 4 MB）：{}", target.display());
    }

    let bytes =
        fs::read(&target).with_context(|| format!("读取图片文件失败：{}", target.display()))?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
    Ok(GameReadmeAssetDto {
        found: true,
        mime: mime.to_string(),
        data_url: format!("data:{mime};base64,{b64}"),
    })
}

pub fn bytes_to_data_url(mime: &str, bytes: &[u8]) -> String {
    let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
    format!("data:{mime};base64,{b64}")
}

fn resolve_base_dir(raw: &Path) -> Option<PathBuf> {
    if raw.as_os_str().is_empty() {
        return None;
    }
    if raw.is_dir() {
        return Some(raw.to_path_buf());
    }
    if raw.is_file() {
        return raw.parent().map(Path::to_path_buf);
    }
    None
}

fn find_best_readme_in_dir(dir: &Path) -> Option<PathBuf> {
    let entries = fs::read_dir(dir).ok()?;
    let mut best: Option<(u32, String, PathBuf)> = None;

    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Some(name) = entry.file_name().to_str().map(str::to_string) else {
            continue;
        };
        let score = readme_priority(&name);
        if score == 0 {
            continue;
        }
        let lower_name = name.to_ascii_lowercase();
        let replace = match &best {
            None => true,
            Some((best_score, best_name, _)) => {
                score > *best_score || (score == *best_score && lower_name < *best_name)
            }
        };
        if replace {
            best = Some((score, lower_name, path));
        }
    }

    best.map(|(_, _, p)| p)
}

fn readme_priority(file_name: &str) -> u32 {
    let lower = file_name.to_ascii_lowercase();
    match lower.as_str() {
        "readme.md" => 100,
        "readme.zh-cn.md" | "readme.zh.md" | "readme_zh.md" | "readme_cn.md" | "readme-zh.md" => {
            95
        }
        "readme.markdown" | "readme.mdx" => 90,
        "readme.txt" | "readme" => 70,
        _ => {
            if !lower.starts_with("readme") {
                return 0;
            }
            if lower.ends_with(".md") || lower.ends_with(".markdown") || lower.ends_with(".mdx") {
                85
            } else if lower.ends_with(".txt") {
                60
            } else {
                0
            }
        }
    }
}

fn load_readme_file(path: &Path) -> GameReadmeDto {
    let Ok(mut file) = File::open(path) else {
        return GameReadmeDto::default();
    };
    let mut buf = Vec::new();
    let limit = (MAX_README_BYTES + 1) as u64;
    if file.by_ref().take(limit).read_to_end(&mut buf).is_err() {
        return GameReadmeDto::default();
    }

    let truncated = buf.len() > MAX_README_BYTES;
    if truncated {
        buf.truncate(MAX_README_BYTES);
        trim_incomplete_utf8_tail(&mut buf);
    }

    let raw_text = String::from_utf8_lossy(&buf);
    let content = raw_text
        .strip_prefix('\u{feff}')
        .unwrap_or(&raw_text)
        .to_string();

    let modified_at = fs::metadata(path)
        .ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs() as i64);

    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .map(str::to_string);
    let lower_ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    let is_plain_text = !matches!(lower_ext.as_str(), "md" | "markdown" | "mdx");

    GameReadmeDto {
        found: true,
        file_name,
        file_path: Some(normalize_path_str(path)),
        content,
        truncated,
        modified_at,
        is_plain_text,
    }
}

fn trim_incomplete_utf8_tail(buf: &mut Vec<u8>) {
    let len = buf.len();
    if len == 0 {
        return;
    }
    let mut start = len - 1;
    let mut back = 0;
    while back < 3 && start > 0 && (buf[start] & 0xC0) == 0x80 {
        start -= 1;
        back += 1;
    }
    if let Err(err) = std::str::from_utf8(&buf[start..])
        && err.error_len().is_none()
    {
        buf.truncate(start);
    }
}

pub fn image_mime_from_path(path: &Path) -> Option<&'static str> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    match ext.as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "webp" => Some("image/webp"),
        "gif" => Some("image/gif"),
        "svg" => Some("image/svg+xml"),
        "ico" => Some("image/x-icon"),
        "bmp" => Some("image/bmp"),
        _ => None,
    }
}

fn percent_decode_utf8(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%'
            && i + 2 < bytes.len()
            && let (Some(hi), Some(lo)) = (hex_val(bytes[i + 1]), hex_val(bytes[i + 2]))
        {
            out.push((hi << 4) | lo);
            i += 3;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8(out).unwrap_or_else(|_| input.to_string())
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn loads_readme_and_blocks_asset_traversal() {
        let tmp = TempDir::new().unwrap();
        let game_dir = tmp.path().join("my-three-game");
        fs::create_dir_all(game_dir.join("img")).unwrap();
        fs::write(game_dir.join("README.md"), "\u{feff}# 3D 演示\n\n按键说明").unwrap();
        let svg = b"<svg xmlns='http://www.w3.org/2000/svg' width='16' height='16'></svg>";
        fs::write(game_dir.join("img").join("shot.svg"), svg).unwrap();
        fs::write(tmp.path().join("outside.svg"), svg).unwrap();

        let readme = read_game_readme(&game_dir);
        assert!(readme.found);
        assert_eq!(readme.content, "# 3D 演示\n\n按键说明");

        let ok = read_game_image_asset(&game_dir, "./img/shot.svg").unwrap();
        assert!(ok.found);
        assert_eq!(ok.mime, "image/svg+xml");

        assert!(read_game_image_asset(&game_dir, "../outside.svg").is_err());
        assert!(read_game_image_asset(&game_dir, "https://example.com/a.png").is_err());
    }
}
