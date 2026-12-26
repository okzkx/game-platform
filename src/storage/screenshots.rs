//! 游戏截图 PNG 落盘、安全索引与系统回收站删除管理（严禁硬删，严防路径穿越）。

use std::fs;
use std::path::Path;

use anyhow::{Context, Result, bail};
use base64::Engine as _;
use chrono::Utc;
use serde::{Deserialize, Serialize};

use crate::model::ScreenshotEntry;
use crate::storage::atomic::{
    atomic_write_utf8, move_file_to_trash, normalize_path_str, read_json_with_bak_recovery,
    sanitize_id_filename, validate_path_within_dir,
};

const MAX_SCREENSHOT_BYTES: usize = 12 * 1024 * 1024;
const PNG_MAGIC: [u8; 8] = [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct ScreenshotIndex {
    items: Vec<ScreenshotEntry>,
}

fn index_path(dir: &Path) -> std::path::PathBuf {
    dir.join("index.json")
}

/// 将前端或游戏回传的 `data:image/png;base64,...` 校验并原子落盘至私有 `screenshots/` 目录。
pub fn save_screenshot_png(
    screenshots_dir: &Path,
    game_id: &str,
    game_name: &str,
    data_url: &str,
) -> Result<ScreenshotEntry> {
    let trimmed = data_url.trim();
    let b64 = trimmed
        .strip_prefix("data:image/png;base64,")
        .context("截图格式仅支持 data:image/png;base64, 编码")?;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(b64)
        .context("解码 PNG Base64 数据失败")?;

    if bytes.len() < PNG_MAGIC.len() || bytes[..8] != PNG_MAGIC {
        bail!("无效的 PNG 文件头，已拒绝落盘");
    }
    if bytes.len() > MAX_SCREENSHOT_BYTES {
        bail!("截图文件超过上限（最大 12 MB）");
    }

    fs::create_dir_all(screenshots_dir)
        .with_context(|| format!("创建截图目录失败：{}", screenshots_dir.display()))?;

    let now = Utc::now();
    let ts = now.timestamp();
    let millis = now.timestamp_subsec_millis();
    let safe_game = sanitize_id_filename(game_id);
    let id = format!("shot_{safe_game}_{ts}_{millis}");
    let file_name = format!("{id}.png");
    let target = validate_path_within_dir(screenshots_dir, Path::new(&file_name))?;

    fs::write(&target, &bytes)
        .with_context(|| format!("写入截图文件失败：{}", target.display()))?;

    let entry = ScreenshotEntry {
        id,
        game_id: game_id.to_string(),
        game_name: game_name.to_string(),
        file_name,
        file_path: normalize_path_str(&target),
        created_at: ts,
        size_bytes: bytes.len() as u64,
    };

    let mut idx = read_json_with_bak_recovery::<ScreenshotIndex>(&index_path(screenshots_dir))?.data;
    idx.items.insert(0, entry.clone());
    let json = serde_json::to_string_pretty(&idx).context("序列化截图索引失败")?;
    atomic_write_utf8(&index_path(screenshots_dir), &(json + "\n"))?;

    Ok(entry)
}

pub fn list_screenshots(screenshots_dir: &Path) -> Result<Vec<ScreenshotEntry>> {
    if !screenshots_dir.is_dir() {
        return Ok(Vec::new());
    }
    let idx = read_json_with_bak_recovery::<ScreenshotIndex>(&index_path(screenshots_dir))?.data;
    let mut items: Vec<ScreenshotEntry> = idx
        .items
        .into_iter()
        .filter(|it| Path::new(&it.file_path).is_file())
        .collect();
    items.sort_by_key(|a| std::cmp::Reverse(a.created_at));
    Ok(items)
}

pub fn read_screenshot_data_url(screenshots_dir: &Path, file_name: &str) -> Result<String> {
    let target = validate_path_within_dir(screenshots_dir, Path::new(file_name.trim()))?;
    if !target.is_file() {
        bail!("截图文件不存在：{file_name}");
    }
    let bytes =
        fs::read(&target).with_context(|| format!("读取截图文件失败：{}", target.display()))?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
    Ok(format!("data:image/png;base64,{b64}"))
}

/// 将截图索引中归属 `old_game_id` 的记录无损重指向 `new_game_id`（用于构想与游戏本体合体）。
pub fn remap_screenshots_game_id(
    screenshots_dir: &Path,
    old_game_id: &str,
    new_game_id: &str,
    new_game_name: &str,
) -> Result<bool> {
    let idx_file = index_path(screenshots_dir);
    if !idx_file.is_file() {
        return Ok(false);
    }
    let mut idx = read_json_with_bak_recovery::<ScreenshotIndex>(&idx_file)?.data;
    let mut changed = false;
    for item in &mut idx.items {
        if item.game_id == old_game_id {
            item.game_id = new_game_id.to_string();
            item.game_name = new_game_name.to_string();
            changed = true;
        }
    }
    if changed {
        let json = serde_json::to_string_pretty(&idx).context("序列化截图索引失败")?;
        atomic_write_utf8(&idx_file, &(json + "\n"))?;
    }
    Ok(changed)
}

/// 将截图文件安全移入系统回收站并从索引移除（严禁硬删）。
pub fn delete_screenshot_to_trash(
    screenshots_dir: &Path,
    screenshot_id: &str,
) -> Result<Vec<ScreenshotEntry>> {
    let mut idx = read_json_with_bak_recovery::<ScreenshotIndex>(&index_path(screenshots_dir))?.data;
    if let Some(pos) = idx.items.iter().position(|x| x.id == screenshot_id) {
        let removed = idx.items.remove(pos);
        let rel = Path::new(&removed.file_name);
        let _ = move_file_to_trash(screenshots_dir, rel);
        let json = serde_json::to_string_pretty(&idx).context("序列化截图索引失败")?;
        atomic_write_utf8(&index_path(screenshots_dir), &(json + "\n"))?;
    }
    list_screenshots(screenshots_dir)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn saves_reads_and_validates_png_screenshots() {
        let tmp = TempDir::new().unwrap();
        let shots_dir = tmp.path().join("screenshots");
        let fake_png = [0x89u8, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x01];
        let data_url = format!(
            "data:image/png;base64,{}",
            base64::engine::general_purpose::STANDARD.encode(fake_png)
        );

        let entry = save_screenshot_png(&shots_dir, "neon-orbit", "霓虹轨道", &data_url).unwrap();
        assert_eq!(entry.game_name, "霓虹轨道");
        assert!(Path::new(&entry.file_path).is_file());

        let list = list_screenshots(&shots_dir).unwrap();
        assert_eq!(list.len(), 1);

        let loaded = read_screenshot_data_url(&shots_dir, &entry.file_name).unwrap();
        assert_eq!(loaded, data_url);

        // 非法文件头与越界必须拒绝
        assert!(
            save_screenshot_png(&shots_dir, "x", "x", "data:image/png;base64,AAAA").is_err()
        );
        assert!(read_screenshot_data_url(&shots_dir, "../secret.png").is_err());
    }
}
