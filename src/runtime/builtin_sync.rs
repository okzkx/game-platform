//! 内置 Three.js 小游戏清册自动同步器（新增或升级时自动同步元数据与封面，严格保留用户收藏/置顶/战绩）。

use std::path::Path;

use chrono::Utc;

use crate::model::{
    GameEntry, GameManifest, GameReadmeAssetDto, GameReadmeDto, GameRegistryData, GameSourceKind,
};
use crate::runtime::embedded::{list_builtin_game_slugs, load_builtin_game_file};
use crate::storage::readme::{bytes_to_data_url, image_mime_from_path};

pub fn sync_builtin_games_into_registry(reg: &mut GameRegistryData) -> bool {
    let slugs = list_builtin_game_slugs();
    let mut changed = false;
    let now = Utc::now().timestamp();

    for (idx, slug) in slugs.iter().enumerate() {
        let Some(raw) = load_builtin_game_file(slug, "game.json") else {
            continue;
        };
        let text = String::from_utf8_lossy(&raw);
        let clean = text.trim_start_matches('\u{feff}');
        let Ok(manifest) = serde_json::from_str::<GameManifest>(clean) else {
            continue;
        };

        let id = manifest
            .id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(slug)
            .to_string();

        let cover_rel = manifest
            .cover
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .or_else(|| {
                load_builtin_game_file(slug, "cover.svg").map(|_| "cover.svg".to_string())
            });

        let cover_data_url = cover_rel.as_deref().and_then(|rel| {
            let mime = image_mime_from_path(Path::new(rel))?;
            let bytes = load_builtin_game_file(slug, rel)?;
            Some(bytes_to_data_url(mime, &bytes))
        });

        let name = manifest
            .name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(slug)
            .to_string();
        let subtitle = manifest.subtitle.unwrap_or_default();
        let description = manifest.description.unwrap_or_default();
        let category = manifest
            .category
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("3D 创意")
            .to_string();
        let entry_file = manifest
            .entry
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("index.html")
            .to_string();
        let author = manifest
            .author
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("游戏创意中心")
            .to_string();
        let version = manifest
            .version
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("1.0.0")
            .to_string();
        let accent_color = manifest
            .accent_color
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("#1b568e")
            .to_string();
        let engine_tags = vec![
            manifest.engine.unwrap_or_else(|| "Three.js".to_string()),
            "WebGL".to_string(),
            "ES Module".to_string(),
        ];

        if !reg.categories.iter().any(|c| c == &category) {
            reg.categories.push(category.clone());
            changed = true;
        }

        if let Some(existing) = reg.games.iter_mut().find(|g| g.id == id) {
            if existing.cover_data_url != cover_data_url
                || existing.version != version
                || existing.controls != manifest.controls
                || existing.subtitle != subtitle
            {
                existing.subtitle = subtitle;
                existing.description = description;
                existing.entry_file = entry_file;
                existing.cover_path = cover_rel;
                existing.cover_data_url = cover_data_url;
                existing.controls = manifest.controls;
                existing.version = version;
                existing.accent_color = accent_color;
                existing.engine_tags = engine_tags;
                changed = true;
            }
        } else {
            reg.games.push(GameEntry {
                id,
                name,
                subtitle,
                description,
                source_kind: GameSourceKind::Builtin,
                category,
                tags: manifest.tags,
                engine_tags,
                root_path: slug.clone(),
                entry_file,
                cover_path: cover_rel,
                cover_data_url,
                author,
                version,
                accent_color,
                controls: manifest.controls,
                pinned: false,
                favorite: false,
                added_at: now + idx as i64,
                last_played_at: None,
                play_count: 0,
                total_play_seconds: 0,
                best_score: None,
            });
            changed = true;
        }
    }

    changed
}

pub fn read_builtin_readme(slug: &str) -> GameReadmeDto {
    let Some(bytes) = load_builtin_game_file(slug, "README.md") else {
        return GameReadmeDto::default();
    };
    let text = String::from_utf8_lossy(&bytes);
    let content = text.strip_prefix('\u{feff}').unwrap_or(&text).to_string();
    GameReadmeDto {
        found: true,
        file_name: Some("README.md".to_string()),
        file_path: Some(format!("games/{slug}/README.md")),
        content,
        truncated: false,
        modified_at: None,
        is_plain_text: false,
    }
}

pub fn read_builtin_readme_asset(slug: &str, relative_src: &str) -> GameReadmeAssetDto {
    let clean = relative_src
        .trim()
        .split('#')
        .next()
        .unwrap_or("")
        .split('?')
        .next()
        .unwrap_or("")
        .trim_start_matches("./")
        .trim_start_matches(".\\");
    if clean.is_empty() || clean.contains("..") {
        return GameReadmeAssetDto::default();
    }
    let Some(mime) = image_mime_from_path(Path::new(clean)) else {
        return GameReadmeAssetDto::default();
    };
    let Some(bytes) = load_builtin_game_file(slug, clean) else {
        return GameReadmeAssetDto::default();
    };
    GameReadmeAssetDto {
        found: true,
        mime: mime.to_string(),
        data_url: bytes_to_data_url(mime, &bytes),
    }
}
