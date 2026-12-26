//! 游戏设计提示词只读种子加载器（支持内置与本地游戏目录可选 `design.json`，严格只读与越界防护）。

use std::fs::File;
use std::io::Read;
use std::path::Path;

use crate::model::{GameDesignDoc, GameDesignSource};
use crate::storage::atomic::validate_path_within_dir;

pub const MAX_DESIGN_SEED_BYTES: usize = 512 * 1024;

/// 解析只读 `design.json` 种子字节；若创意简报、技巧备注与 5 块核心提示词均为空白或 JSON 非法则返回 `None`。
pub fn parse_design_seed_bytes(
    game_id: &str,
    raw: &[u8],
    source: GameDesignSource,
) -> Option<GameDesignDoc> {
    if raw.is_empty() || raw.len() > MAX_DESIGN_SEED_BYTES {
        return None;
    }
    let text = std::str::from_utf8(raw).ok()?;
    let clean = text.trim_start_matches('\u{feff}');
    let mut doc: GameDesignDoc = serde_json::from_str(clean).ok()?;
    if doc.is_all_empty() {
        return None;
    }
    doc.game_id = game_id.to_string();
    doc.updated_at = 0;
    doc.source = source;
    Some(doc)
}

/// 从本地游戏目录只读加载可选 `design.json`（仅目录来源使用，经路径越界校验，绝不回写用户目录）。
pub fn read_local_game_design_seed(root_dir: &Path, game_id: &str) -> Option<GameDesignDoc> {
    if !root_dir.is_dir() {
        return None;
    }
    let target = validate_path_within_dir(root_dir, Path::new("design.json")).ok()?;
    if !target.is_file() {
        return None;
    }
    let mut file = File::open(&target).ok()?;
    let mut buf = Vec::new();
    let limit = (MAX_DESIGN_SEED_BYTES + 1) as u64;
    file.by_ref().take(limit).read_to_end(&mut buf).ok()?;
    if buf.len() > MAX_DESIGN_SEED_BYTES {
        return None;
    }
    parse_design_seed_bytes(game_id, &buf, GameDesignSource::LocalSeed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::TempDir;

    #[test]
    fn reads_local_design_seed_with_bom_and_rejects_empty_or_invalid() {
        let tmp = TempDir::new().unwrap();
        let game_dir = tmp.path().join("my-game");
        fs::create_dir_all(&game_dir).unwrap();

        assert!(read_local_game_design_seed(&game_dir, "g1").is_none());

        fs::write(
            game_dir.join("design.json"),
            "\u{feff}{\"gameplayPrompt\":\"核心循环\",\"artAssetPrompt\":\"低多边形暖色调\",\"uiHudPrompt\":\"极简 HUD\",\"audioSoundscapePrompt\":\"轻柔声景\",\"techPlatformPrompt\":\"Three.js 离线标准\"}",
        )
        .unwrap();
        let doc = read_local_game_design_seed(&game_dir, "g1").unwrap();
        assert_eq!(doc.game_id, "g1");
        assert_eq!(doc.gameplay_prompt, "核心循环");
        assert_eq!(doc.art_asset_prompt, "低多边形暖色调");
        assert_eq!(doc.ui_hud_prompt, "极简 HUD");
        assert_eq!(doc.audio_soundscape_prompt, "轻柔声景");
        assert_eq!(doc.tech_platform_prompt, "Three.js 离线标准");
        assert_eq!(doc.source, GameDesignSource::LocalSeed);
        assert_eq!(doc.updated_at, 0);

        // 仅填新增的 00 创意简报同样视为有效种子
        fs::write(
            game_dir.join("design.json"),
            r#"{"ideaBrief":"一句话微缩树脂果冻岛灵感","promptTechniqueNotes":"先锁正交相机"}"#,
        )
        .unwrap();
        let idea_only = read_local_game_design_seed(&game_dir, "g1").unwrap();
        assert_eq!(idea_only.idea_brief, "一句话微缩树脂果冻岛灵感");
        assert_eq!(idea_only.prompt_technique_notes, "先锁正交相机");
        assert!(idea_only.is_all_prompts_empty());

        // 仅填新增的 05 技术与平台工程块同样视为有效种子
        fs::write(
            game_dir.join("design.json"),
            r#"{"techPlatformPrompt":"原生 WebGL2 纯着色器"}"#,
        )
        .unwrap();
        let tech_only = read_local_game_design_seed(&game_dir, "g1").unwrap();
        assert!(tech_only.gameplay_prompt.is_empty());
        assert_eq!(tech_only.tech_platform_prompt, "原生 WebGL2 纯着色器");

        // 全空白内容视为无有效种子
        fs::write(
            game_dir.join("design.json"),
            r#"{"gameplayPrompt":"   ","artAssetPrompt":"","uiHudPrompt":"  ","audioSoundscapePrompt":"","techPlatformPrompt":"\n"}"#,
        )
        .unwrap();
        assert!(read_local_game_design_seed(&game_dir, "g1").is_none());

        // 损坏 JSON 静默回退 None，不阻塞打开页面
        fs::write(game_dir.join("design.json"), "{broken").unwrap();
        assert!(read_local_game_design_seed(&game_dir, "g1").is_none());
    }
}
