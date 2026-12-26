//! 创意构想与内置/本地可玩本体无损合体引擎：
//! 彻底根治「创意构想卡片」与「可玩游戏本体卡片」双卡分裂问题，保留最高分、存档、收藏/置顶、合集与创意/提示词。

use std::collections::HashSet;
use std::path::Path;

use anyhow::{Context, Result, bail};

use crate::logging;
use crate::model::{
    GameDesignDoc, GameDesignPrompts, GameEntry, GamePreferences, GameRegistryData, GameSourceKind,
};
use crate::runtime::read_builtin_design_seed_from;
use crate::storage::design::read_local_game_design_seed;
use crate::storage::registry::RegistryStore;
use crate::storage::screenshots::remap_screenshots_game_id;

/// 提取用于构想与本体自动匹配的多形态规范化键（支持中英双语括号拆解与 slug 归一化）。
pub fn extract_name_match_keys(name: &str, slug_opt: Option<&str>) -> Vec<String> {
    let mut keys: Vec<String> = Vec::new();
    let mut push_key = |raw: &str| {
        let norm = normalize_match_token(raw);
        if is_reliable_match_key(&norm) && !keys.iter().any(|k| k == &norm) {
            keys.push(norm);
        }
    };

    push_key(name);

    // 拆解中英文括号（如 `果冻海屿（Island Jelly）`、`纯着色器鹈鹕(PelicanSdf)`）
    for (open, close) in [('（', '）'), ('(', ')')] {
        if let Some(start) = name.find(open) {
            let before = &name[..start];
            push_key(before);
            let after_open = &name[start + open.len_utf8()..];
            if let Some(end) = after_open.find(close) {
                push_key(&after_open[..end]);
            }
        }
    }

    if let Some(slug) = slug_opt {
        push_key(slug);
    }

    keys
}

fn normalize_match_token(raw: &str) -> String {
    raw.chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(|c| c.to_lowercase())
        .collect()
}

/// 避免过短的通用前缀误匹配：含非 ASCII 字符至少 2 个字，纯 ASCII 至少 4 个字符。
fn is_reliable_match_key(token: &str) -> bool {
    let char_count = token.chars().count();
    if token.is_ascii() {
        char_count >= 4
    } else {
        char_count >= 2
    }
}

/// 启动时自动协调：将与已内置游戏对应的历史 `DesignOnly` 构想原位无损合体进对应内置项目。
/// 返回 `(registry_changed, prefs_changed)`；重复启动天然幂等。
pub fn reconcile_design_ideas_with_builtins(
    reg: &mut GameRegistryData,
    prefs: &mut GamePreferences,
    store: &RegistryStore,
    games_dir: Option<&Path>,
) -> Result<(bool, bool)> {
    let mut pairs: Vec<(String, String)> = Vec::new();
    let mut claimed_ideas: HashSet<String> = HashSet::new();

    let builtins: Vec<GameEntry> = reg
        .games
        .iter()
        .filter(|g| g.source_kind == GameSourceKind::Builtin)
        .cloned()
        .collect();

    // 第一轮：按 manifest/entry 显式声明的 `designOriginId` 精确匹配
    for builtin in &builtins {
        let Some(origin_id) = builtin
            .design_origin_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            continue;
        };
        if let Some(idea) = reg.games.iter().find(|g| {
            g.source_kind == GameSourceKind::DesignOnly
                && g.id == origin_id
                && !claimed_ideas.contains(&g.id)
        }) {
            claimed_ideas.insert(idea.id.clone());
            pairs.push((idea.id.clone(), builtin.id.clone()));
        }
    }

    // 第二轮：按中英文规范化名称与内置 slug 自动兜底匹配
    for builtin in &builtins {
        if pairs.iter().any(|(_, target_id)| target_id == &builtin.id) {
            continue;
        }
        let mut builtin_keys = extract_name_match_keys(&builtin.name, Some(&builtin.id));
        for k in extract_name_match_keys(&builtin.root_path, None) {
            if !builtin_keys.iter().any(|existing| existing == &k) {
                builtin_keys.push(k);
            }
        }
        if builtin_keys.is_empty() {
            continue;
        }

        let matched_idea = reg.games.iter().find(|g| {
            if g.source_kind != GameSourceKind::DesignOnly || claimed_ideas.contains(&g.id) {
                return false;
            }
            let idea_keys = extract_name_match_keys(&g.name, None);
            idea_keys.iter().any(|ik| builtin_keys.iter().any(|bk| bk == ik))
        });

        if let Some(idea) = matched_idea {
            claimed_ideas.insert(idea.id.clone());
            pairs.push((idea.id.clone(), builtin.id.clone()));
        }
    }

    if pairs.is_empty() {
        return Ok((false, false));
    }

    let mut reg_changed = false;
    let mut prefs_changed = false;
    for (idea_id, target_id) in pairs {
        let merged = merge_idea_into_target_inner(
            reg,
            Some(prefs),
            store,
            games_dir,
            &idea_id,
            &target_id,
        )?;
        reg_changed = true;
        if merged.prefs_updated {
            prefs_changed = true;
        }
        logging::info(
            "reconcile",
            format!("已自动将创意构想 {idea_id} 无损合体至内置项目 {target_id}"),
        );
    }

    Ok((reg_changed, prefs_changed))
}

pub struct MergeOutcome {
    pub target: GameEntry,
    pub prefs_updated: bool,
}

/// 将单条 `DesignOnly` 构想无损合入指定可运行游戏条目（保留高分/存档/收藏/置顶/合集/截图与创意提示词，移除重复构想卡）。
pub fn merge_idea_into_target_inner(
    reg: &mut GameRegistryData,
    prefs: Option<&mut GamePreferences>,
    store: &RegistryStore,
    games_dir: Option<&Path>,
    idea_game_id: &str,
    target_game_id: &str,
) -> Result<MergeOutcome> {
    if idea_game_id == target_game_id {
        bail!("构想条目与目标游戏不能为同一项：{idea_game_id}");
    }

    let idea = reg
        .games
        .iter()
        .find(|g| g.id == idea_game_id)
        .cloned()
        .with_context(|| format!("未找到创意构想条目：{idea_game_id}"))?;
    if idea.source_kind != GameSourceKind::DesignOnly {
        bail!("「{}」已是可运行游戏本体，无法作为纯构想合体", idea.name);
    }

    let target_snapshot = reg
        .games
        .iter()
        .find(|g| g.id == target_game_id)
        .cloned()
        .with_context(|| format!("未找到目标游戏：{target_game_id}"))?;
    if target_snapshot.source_kind == GameSourceKind::DesignOnly {
        bail!("目标条目「{}」尚未关联可运行本体，无法合体", target_snapshot.name);
    }

    // 1. 无损合并设计档案（创意简报、反推技巧备注与 5 块提示词；不硬删原构想设计文件）
    merge_design_docs(store, games_dir, &idea.id, &target_snapshot)?;

    // 2. 无损合并存档与高分榜（若源构想存在记录）
    let merged_top_score = store.merge_game_saves(&idea.id, &target_snapshot.id)?;

    // 3. 重指向截图归属
    let _ = remap_screenshots_game_id(
        &store.screenshots_dir(),
        &idea.id,
        &target_snapshot.id,
        &target_snapshot.name,
    );

    // 4. 合并清册元数据（收藏、置顶、游玩时长/次数、最高分、标签、合集与原构想追溯 ID）
    let updated_target = {
        let target = reg
            .games
            .iter_mut()
            .find(|g| g.id == target_game_id)
            .with_context(|| format!("未找到目标游戏：{target_game_id}"))?;

        target.pinned = target.pinned || idea.pinned;
        target.favorite = target.favorite || idea.favorite;
        target.play_count = target.play_count.saturating_add(idea.play_count);
        target.total_play_seconds = target.total_play_seconds.saturating_add(idea.total_play_seconds);
        target.best_score = max_opt(max_opt(target.best_score, idea.best_score), merged_top_score);
        target.last_played_at = max_opt(target.last_played_at, idea.last_played_at);
        if idea.added_at > 0 && (target.added_at == 0 || idea.added_at < target.added_at) {
            target.added_at = idea.added_at;
        }
        if target.design_origin_id.is_none() {
            target.design_origin_id = Some(idea.id.clone());
        }
        if target.subtitle.trim().is_empty() && !idea.subtitle.trim().is_empty() {
            target.subtitle = idea.subtitle.clone();
        }
        for tag in &idea.tags {
            let trimmed = tag.trim();
            if trimmed.is_empty() || trimmed == "灵感构想" {
                continue;
            }
            if !target.tags.iter().any(|t| t == trimmed) {
                target.tags.push(trimmed.to_string());
            }
        }
        target.clone()
    };

    // 5. 迁移所有合集中的 game_id 并去重
    for col in &mut reg.collections {
        let mut had_idea = false;
        for id in &mut col.game_ids {
            if id == idea_game_id {
                *id = target_game_id.to_string();
                had_idea = true;
            }
        }
        if had_idea {
            let mut seen = HashSet::new();
            col.game_ids.retain(|id| seen.insert(id.clone()));
        }
    }

    // 6. 移除重复的纯构想条目
    reg.games.retain(|g| g.id != idea_game_id);

    // 7. 若当前选中项正好是刚合体的构想，自动无缝切到目标本体
    let mut prefs_updated = false;
    if let Some(p) = prefs
        && p.selected_game_id.as_deref() == Some(idea_game_id)
    {
        p.selected_game_id = Some(target_game_id.to_string());
        prefs_updated = true;
    }

    Ok(MergeOutcome {
        target: updated_target,
        prefs_updated,
    })
}

fn merge_design_docs(
    store: &RegistryStore,
    games_dir: Option<&Path>,
    idea_game_id: &str,
    target: &GameEntry,
) -> Result<()> {
    let idea_saved = store.load_saved_game_design(idea_game_id)?;
    let Some(idea_doc) = idea_saved else {
        return Ok(());
    };
    if idea_doc.is_all_empty() {
        return Ok(());
    }

    let target_saved = store.load_saved_game_design(&target.id)?;
    let target_seed = match target.source_kind {
        GameSourceKind::Builtin => {
            read_builtin_design_seed_from(games_dir, &target.root_path, &target.id)
        }
        GameSourceKind::LocalDir => read_local_game_design_seed(Path::new(&target.root_path), &target.id),
        _ => None,
    };

    let pick = |extract: fn(&GameDesignDoc) -> &str| -> String {
        if let Some(ts) = target_saved.as_ref() {
            let v = extract(ts);
            if !v.trim().is_empty() {
                return v.to_string();
            }
        }
        let iv = extract(&idea_doc);
        if !iv.trim().is_empty() {
            return iv.to_string();
        }
        if let Some(seed) = target_seed.as_ref() {
            let sv = extract(seed);
            if !sv.trim().is_empty() {
                return sv.to_string();
            }
        }
        String::new()
    };

    let merged = GameDesignPrompts {
        idea_brief: pick(|d| &d.idea_brief),
        prompt_technique_notes: pick(|d| &d.prompt_technique_notes),
        gameplay_prompt: pick(|d| &d.gameplay_prompt),
        art_asset_prompt: pick(|d| &d.art_asset_prompt),
        ui_hud_prompt: pick(|d| &d.ui_hud_prompt),
        audio_soundscape_prompt: pick(|d| &d.audio_soundscape_prompt),
        tech_platform_prompt: pick(|d| &d.tech_platform_prompt),
    };

    if !merged.is_all_empty() {
        store.save_game_design(&target.id, merged)?;
    }
    Ok(())
}

fn max_opt(a: Option<i64>, b: Option<i64>) -> Option<i64> {
    match (a, b) {
        (Some(x), Some(y)) => Some(x.max(y)),
        (x, y) => x.or(y),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::cli::CliOptions;
    use crate::model::{GameCollection, GameDesignSource};
    use crate::service::GamePlatformService;
    use tempfile::TempDir;

    #[test]
    fn extracts_bilingual_name_and_slug_keys_reliably() {
        let idea_keys = extract_name_match_keys("果冻海屿（Island Jelly）", None);
        let builtin_keys = extract_name_match_keys("果冻海屿", Some("island-jelly"));
        assert!(idea_keys.iter().any(|k| builtin_keys.contains(k)));
        assert!(idea_keys.contains(&"果冻海屿".to_string()));
        assert!(idea_keys.contains(&"islandjelly".to_string()));

        let sdf_idea = extract_name_match_keys("纯着色器鹈鹕（PelicanSdf）", None);
        let sdf_builtin = extract_name_match_keys("纯着色器鹈鹕", Some("pelican-sdf"));
        assert!(sdf_idea.iter().any(|k| sdf_builtin.contains(k)));

        let unrelated = extract_name_match_keys("暗影星门（Shadow Gate）", None);
        assert!(!unrelated.iter().any(|k| builtin_keys.contains(k)));
    }

    #[test]
    fn auto_reconciles_design_only_idea_with_builtin_losslessly_and_idempotently() {
        let state_dir = TempDir::new().unwrap();
        let store = RegistryStore::new(state_dir.path().to_path_buf());

        // 模拟用户已存在分裂的「果冻海屿（Island Jelly）· 设计构想」与「果冻海屿 · 内置（最高 639）」两条记录
        let mut reg = GameRegistryData::default();
        reg.games.push(GameEntry {
            id: "design_57002e46a3d782fe".to_string(),
            name: "果冻海屿（Island Jelly）".to_string(),
            source_kind: GameSourceKind::DesignOnly,
            favorite: true,
            pinned: true,
            tags: vec!["灵感构想".to_string(), "治愈微缩".to_string()],
            added_at: 1000,
            ..Default::default()
        });
        reg.games.push(GameEntry {
            id: "island-jelly".to_string(),
            name: "果冻海屿".to_string(),
            source_kind: GameSourceKind::Builtin,
            root_path: "island-jelly".to_string(),
            entry_file: "index.html".to_string(),
            play_count: 4,
            total_play_seconds: 320,
            best_score: Some(639),
            added_at: 2000,
            ..Default::default()
        });
        reg.collections.push(GameCollection {
            id: "col_fav".to_string(),
            name: "2026 创意清单".to_string(),
            description: "待制作与已上线".to_string(),
            game_ids: vec![
                "design_57002e46a3d782fe".to_string(),
                "island-jelly".to_string(),
            ],
            created_at: 1000,
        });
        store.save_registry(&reg).unwrap();

        // 构想保存了用户的创意简报与 5 块提示词，且偏好正停留在构想上
        store
            .save_game_design(
                "design_57002e46a3d782fe",
                GameDesignPrompts {
                    idea_brief: "我的博物树脂果冻海屿创意简报".to_string(),
                    prompt_technique_notes: "正交相机 + 无外罩水体".to_string(),
                    gameplay_prompt: "用户自定义果冻玩法提示词".to_string(),
                    art_asset_prompt: "用户自定义果冻美术提示词".to_string(),
                    ui_hud_prompt: "用户自定义杂志编辑 HUD".to_string(),
                    audio_soundscape_prompt: "用户自定义治愈声景".to_string(),
                    tech_platform_prompt: "用户自定义离线工程".to_string(),
                },
            )
            .unwrap();
        store
            .save_preferences(&GamePreferences {
                selected_game_id: Some("design_57002e46a3d782fe".to_string()),
                ..Default::default()
            })
            .unwrap();

        // 首次启动：自动合体为唯一 `island-jelly` 条目
        let opts = CliOptions {
            state_dir: Some(state_dir.path().to_path_buf()),
            ..Default::default()
        };
        let svc = GamePlatformService::new(&opts).unwrap();
        let after = svc.list_registry().unwrap();
        assert!(!after.games.iter().any(|g| g.id == "design_57002e46a3d782fe"));
        assert_eq!(
            after.games.iter().filter(|g| g.name.contains("果冻海屿")).count(),
            1
        );

        let jelly = after.games.iter().find(|g| g.id == "island-jelly").unwrap();
        assert_eq!(jelly.source_kind, GameSourceKind::Builtin);
        assert_eq!(jelly.best_score, Some(639));
        assert_eq!(jelly.play_count, 4);
        assert_eq!(jelly.total_play_seconds, 320);
        assert!(jelly.favorite);
        assert!(jelly.pinned);
        assert_eq!(
            jelly.design_origin_id.as_deref(),
            Some("design_57002e46a3d782fe")
        );
        assert!(jelly.tags.iter().any(|t| t == "治愈微缩"));
        assert!(!jelly.tags.iter().any(|t| t == "灵感构想"));

        // 合集已无损重指向并去重
        let col = after.collections.iter().find(|c| c.id == "col_fav").unwrap();
        assert_eq!(col.game_ids, vec!["island-jelly".to_string()]);

        // 偏好选中项无缝切到 `island-jelly`
        let prefs = svc.get_preferences().unwrap();
        assert_eq!(prefs.selected_game_id.as_deref(), Some("island-jelly"));

        // 创意与 5 块提示词全部无损迁入 `island-jelly`
        let doc = svc.get_game_design("island-jelly").unwrap();
        assert_eq!(doc.source, GameDesignSource::Saved);
        assert_eq!(doc.idea_brief, "我的博物树脂果冻海屿创意简报");
        assert_eq!(doc.prompt_technique_notes, "正交相机 + 无外罩水体");
        assert_eq!(doc.gameplay_prompt, "用户自定义果冻玩法提示词");

        // 二次重启保持完全幂等
        let svc2 = GamePlatformService::new(&opts).unwrap();
        let after2 = svc2.list_registry().unwrap();
        assert_eq!(after2.games.len(), after.games.len());
        assert_eq!(
            svc2.get_game_design("island-jelly").unwrap().idea_brief,
            "我的博物树脂果冻海屿创意简报"
        );
    }

    #[test]
    fn explicit_merge_and_builtin_link_preserve_scores_and_design() {
        let state_dir = TempDir::new().unwrap();
        let opts = CliOptions {
            state_dir: Some(state_dir.path().to_path_buf()),
            ..Default::default()
        };
        let svc = GamePlatformService::new(&opts).unwrap();

        let idea = svc
            .create_design_idea(
                "自定义构想-轨道".to_string(),
                Some("准备合体到内置游戏".to_string()),
                None,
                GameDesignPrompts {
                    idea_brief: "高能极速轨道创意".to_string(),
                    prompt_technique_notes: String::new(),
                    gameplay_prompt: "三道切换极速冲刺".to_string(),
                    ..Default::default()
                },
            )
            .unwrap();
        svc.toggle_favorite(&idea.game.id).unwrap();
        svc.submit_score(
            "neon-orbit-runner",
            5200,
            "极速".to_string(),
            serde_json::json!({}),
        )
        .unwrap();

        // 通过 `builtin:<slug>` 原位关联直接触发无损合体
        let merged = svc
            .link_design_source(&idea.game.id, "builtin:neon-orbit-runner")
            .unwrap();
        assert_eq!(merged.game.id, "neon-orbit-runner");
        assert!(merged.game.favorite);
        assert_eq!(merged.game.best_score, Some(5200));
        assert!(!merged.registry.games.iter().any(|g| g.id == idea.game.id));

        let doc = svc.get_game_design("neon-orbit-runner").unwrap();
        assert_eq!(doc.idea_brief, "高能极速轨道创意");
        assert_eq!(doc.gameplay_prompt, "三道切换极速冲刺");
        // 构想未填的其余 4 块从内置种子自动补全，绝不丢失内置种子内容
        assert!(!doc.art_asset_prompt.trim().is_empty());
        assert!(!doc.tech_platform_prompt.trim().is_empty());
    }
}
