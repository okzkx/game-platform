//! 平台 `games/` 创意试玩资产清册动态同步器（新增或更新时自动同步元数据与封面，严格保留用户收藏/置顶/战绩）。

use std::path::Path;

use chrono::Utc;

use crate::model::{
    GameDesignDoc, GameDesignSource, GameEntry, GameManifest, GameReadmeAssetDto, GameReadmeDto,
    GameRegistryData, GameSourceKind,
};
use crate::runtime::embedded::{
    list_builtin_game_slugs_in, load_builtin_game_file_in, resolve_builtin_games_dir,
};
use crate::storage::design::parse_design_seed_bytes;
use crate::storage::readme::{bytes_to_data_url, image_mime_from_path};

pub fn sync_builtin_games_into_registry(reg: &mut GameRegistryData) -> bool {
    let dir = resolve_builtin_games_dir(None, None);
    sync_builtin_games_into_registry_from(reg, dir.as_deref())
}

pub fn sync_builtin_games_into_registry_from(
    reg: &mut GameRegistryData,
    games_dir: Option<&Path>,
) -> bool {
    let slugs = list_builtin_game_slugs_in(games_dir);
    let mut changed = false;
    let now = Utc::now().timestamp();

    for (idx, slug) in slugs.iter().enumerate() {
        let Some(raw) = load_builtin_game_file_in(games_dir, slug, "game.json") else {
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
                load_builtin_game_file_in(games_dir, slug, "cover.svg")
                    .map(|_| "cover.svg".to_string())
            });

        let cover_data_url = cover_rel.as_deref().and_then(|rel| {
            let mime = image_mime_from_path(Path::new(rel))?;
            let bytes = load_builtin_game_file_in(games_dir, slug, rel)?;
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

        let design_origin_id = manifest
            .design_origin_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);

        if !reg.categories.iter().any(|c| c == &category) {
            reg.categories.push(category.clone());
            changed = true;
        }

        if let Some(existing) = reg.games.iter_mut().find(|g| g.id == id) {
            if existing.cover_data_url != cover_data_url
                || existing.version != version
                || existing.controls != manifest.controls
                || existing.subtitle != subtitle
                || existing.description != description
                || existing.entry_file != entry_file
                || existing.accent_color != accent_color
                || existing.engine_tags != engine_tags
                || (design_origin_id.is_some() && existing.design_origin_id != design_origin_id)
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
                if design_origin_id.is_some() {
                    existing.design_origin_id = design_origin_id;
                }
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
                design_origin_id,
            });
            changed = true;
        }
    }

    changed
}

pub fn read_builtin_design_seed(slug: &str, game_id: &str) -> Option<GameDesignDoc> {
    let dir = resolve_builtin_games_dir(None, None);
    read_builtin_design_seed_from(dir.as_deref(), slug, game_id)
}

pub fn read_builtin_design_seed_from(
    games_dir: Option<&Path>,
    slug: &str,
    game_id: &str,
) -> Option<GameDesignDoc> {
    let bytes = load_builtin_game_file_in(games_dir, slug, "design.json")?;
    parse_design_seed_bytes(game_id, &bytes, GameDesignSource::BuiltinSeed)
}

pub fn read_builtin_readme(slug: &str) -> GameReadmeDto {
    let dir = resolve_builtin_games_dir(None, None);
    read_builtin_readme_from(dir.as_deref(), slug)
}

pub fn read_builtin_readme_from(games_dir: Option<&Path>, slug: &str) -> GameReadmeDto {
    let Some(bytes) = load_builtin_game_file_in(games_dir, slug, "README.md") else {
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
    let dir = resolve_builtin_games_dir(None, None);
    read_builtin_readme_asset_from(dir.as_deref(), slug, relative_src)
}

pub fn read_builtin_readme_asset_from(
    games_dir: Option<&Path>,
    slug: &str,
    relative_src: &str,
) -> GameReadmeAssetDto {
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
    let Some(bytes) = load_builtin_game_file_in(games_dir, slug, clean) else {
        return GameReadmeAssetDto::default();
    };
    GameReadmeAssetDto {
        found: true,
        mime: mime.to_string(),
        data_url: bytes_to_data_url(mime, &bytes),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use crate::cli::CliOptions;
    use crate::runtime::resolve_game_asset_request;
    use crate::service::GamePlatformService;
    use tempfile::TempDir;

    #[test]
    fn syncs_builtin_threejs_games_with_cover_readme_and_asset_serving() {
        let tmp = TempDir::new().unwrap();
        let opts = CliOptions {
            state_dir: Some(tmp.path().to_path_buf()),
            ..Default::default()
        };
        let svc = GamePlatformService::new(&opts).unwrap();
        let reg = svc.list_registry().unwrap();

        assert!(reg.games.iter().any(|g| g.id == "neon-orbit-runner"));
        assert!(reg.games.iter().any(|g| g.id == "sky-stacker-3d"));
        assert!(reg.games.iter().any(|g| g.id == "prism-breaker-3d"));
        assert!(reg.games.iter().any(|g| g.id == "tilt-labyrinth-3d"));

        for g in reg.games.iter().filter(|g| g.source_kind == GameSourceKind::Builtin) {
            assert!(g.cover_data_url.as_deref().unwrap_or("").starts_with("data:image/svg+xml;base64,"));
            let readme = svc.get_game_readme(&g.id).unwrap();
            assert!(readme.found && !readme.content.is_empty());

            let resp = resolve_game_asset_request(&svc, &format!("/game/{}/index.html", g.id));
            assert_eq!(resp.status, 200);
            let html = String::from_utf8_lossy(&resp.body);
            assert!(html.contains("/__shared__/sdk/gp-sdk.js"));
            let uses_three = g
                .engine_tags
                .iter()
                .any(|t| t.to_ascii_lowercase().contains("three"));
            if uses_three {
                assert!(html.contains("/__shared__/three/three.module.min.js"));
            } else {
                assert!(!html.contains("/__shared__/three/three.module.min.js"));
            }
        }
    }

    #[test]
    fn hot_reloads_game_assets_and_discovers_new_games_on_bootstrap_without_restart() {
        let state_tmp = TempDir::new().unwrap();
        let games_tmp = TempDir::new().unwrap();

        let alpha = games_tmp.path().join("alpha-demo");
        fs::create_dir_all(&alpha).unwrap();
        fs::write(
            alpha.join("game.json"),
            r#"{"id":"alpha-demo","name":"Alpha 试玩","subtitle":"初代版本","version":"1.0.0"}"#,
        )
        .unwrap();
        fs::write(alpha.join("index.html"), "<html><head></head><body>A</body></html>").unwrap();
        fs::write(alpha.join("game.js"), "export const ver = 'v1';").unwrap();

        let opts = CliOptions {
            state_dir: Some(state_tmp.path().to_path_buf()),
            games_dir: Some(games_tmp.path().to_path_buf()),
            ..Default::default()
        };
        let svc = GamePlatformService::new(&opts).unwrap();

        // 1. 初始加载仅含 alpha-demo
        let reg1 = svc.list_registry().unwrap();
        assert_eq!(reg1.games.len(), 1);
        assert_eq!(reg1.games[0].version, "1.0.0");
        let js1 = resolve_game_asset_request(&svc, "/game/alpha-demo/game.js");
        assert_eq!(js1.status, 200);
        assert_eq!(String::from_utf8_lossy(&js1.body), "export const ver = 'v1';");

        // 2. 不重启服务：直接热改 game.js 立即生效，修改 game.json 与新增 beta-demo 在 bootstrap() 刷新时热同步
        fs::write(alpha.join("game.js"), "export const ver = 'v2-hot';").unwrap();
        let js2 = resolve_game_asset_request(&svc, "/game/alpha-demo/game.js");
        assert_eq!(js2.status, 200);
        assert_eq!(String::from_utf8_lossy(&js2.body), "export const ver = 'v2-hot';");

        fs::write(
            alpha.join("game.json"),
            r#"{"id":"alpha-demo","name":"Alpha 试玩","subtitle":"热更新副标题","version":"1.1.0"}"#,
        )
        .unwrap();
        let beta = games_tmp.path().join("beta-demo");
        fs::create_dir_all(&beta).unwrap();
        fs::write(
            beta.join("game.json"),
            r#"{"id":"beta-demo","name":"Beta 试玩","version":"0.1.0"}"#,
        )
        .unwrap();
        fs::write(beta.join("index.html"), "<html><head></head><body>B</body></html>").unwrap();

        let payload = svc.bootstrap().unwrap();
        assert_eq!(payload.registry.games.len(), 2);
        let alpha_after = payload
            .registry
            .games
            .iter()
            .find(|g| g.id == "alpha-demo")
            .unwrap();
        assert_eq!(alpha_after.version, "1.1.0");
        assert_eq!(alpha_after.subtitle, "热更新副标题");
        assert!(payload.registry.games.iter().any(|g| g.id == "beta-demo"));
    }
}
