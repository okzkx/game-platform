//! 游戏清册、偏好设置与独立游戏存档原子仓库。

use std::path::{Path, PathBuf};

use anyhow::{Context, Result};
use chrono::Utc;

use crate::model::{
    GamePreferences, GameRegistryData, GameSaveEnvelope, ScoreRecord, clamp_ui_zoom,
    default_categories,
};
use crate::storage::atomic::{
    LoadOutcome, atomic_write_utf8, read_json_with_bak_recovery, sanitize_id_filename,
};

pub const MAX_HIGH_SCORES: usize = 20;

#[derive(Debug, Clone)]
pub struct RegistryStore {
    data_dir: PathBuf,
}

impl RegistryStore {
    pub fn new(data_dir: PathBuf) -> Self {
        Self { data_dir }
    }

    pub fn data_dir(&self) -> &Path {
        &self.data_dir
    }

    pub fn registry_path(&self) -> PathBuf {
        self.data_dir.join("registry.json")
    }

    pub fn preferences_path(&self) -> PathBuf {
        self.data_dir.join("preferences.json")
    }

    pub fn saves_dir(&self) -> PathBuf {
        self.data_dir.join("saves")
    }

    pub fn screenshots_dir(&self) -> PathBuf {
        self.data_dir.join("screenshots")
    }

    pub fn save_path_for(&self, game_id: &str) -> PathBuf {
        let safe = sanitize_id_filename(game_id);
        self.saves_dir().join(format!("{safe}.json"))
    }

    pub fn load_registry(&self) -> Result<LoadOutcome<GameRegistryData>> {
        let mut outcome: LoadOutcome<GameRegistryData> =
            read_json_with_bak_recovery(&self.registry_path())?;
        if outcome.data.categories.is_empty() {
            outcome.data.categories = default_categories();
        }
        Ok(outcome)
    }

    pub fn save_registry(&self, data: &GameRegistryData) -> Result<()> {
        let json = serde_json::to_string_pretty(data).context("序列化游戏清册失败")?;
        atomic_write_utf8(&self.registry_path(), &(json + "\n"))
    }

    pub fn load_preferences(&self) -> Result<GamePreferences> {
        let outcome: LoadOutcome<GamePreferences> =
            read_json_with_bak_recovery(&self.preferences_path())?;
        let mut prefs = outcome.data;
        prefs.ui_zoom = clamp_ui_zoom(prefs.ui_zoom);
        prefs.webgl_keepalive_limit = prefs.webgl_keepalive_limit.clamp(1, 8);
        prefs.default_volume = prefs.default_volume.clamp(0.0, 1.0);
        prefs.sidebar_width = prefs.sidebar_width.clamp(220.0, 520.0);
        Ok(prefs)
    }

    pub fn save_preferences(&self, prefs: &GamePreferences) -> Result<GamePreferences> {
        let mut clean = prefs.clone();
        clean.ui_zoom = clamp_ui_zoom(clean.ui_zoom);
        clean.webgl_keepalive_limit = clean.webgl_keepalive_limit.clamp(1, 8);
        clean.default_volume = clean.default_volume.clamp(0.0, 1.0);
        clean.sidebar_width = clean.sidebar_width.clamp(220.0, 520.0);
        let json = serde_json::to_string_pretty(&clean).context("序列化偏好设置失败")?;
        atomic_write_utf8(&self.preferences_path(), &(json + "\n"))?;
        Ok(clean)
    }

    pub fn load_game_save(&self, game_id: &str) -> Result<GameSaveEnvelope> {
        let path = self.save_path_for(game_id);
        let outcome: LoadOutcome<GameSaveEnvelope> = read_json_with_bak_recovery(&path)?;
        let mut env = outcome.data;
        if env.game_id.is_empty() {
            env.game_id = game_id.to_string();
        }
        Ok(env)
    }

    pub fn save_game_state(
        &self,
        game_id: &str,
        state: serde_json::Value,
    ) -> Result<GameSaveEnvelope> {
        let mut env = self.load_game_save(game_id)?;
        env.game_id = game_id.to_string();
        env.updated_at = Utc::now().timestamp();
        env.state = state;
        self.write_save_envelope(&env)?;
        Ok(env)
    }

    pub fn clear_game_state(&self, game_id: &str) -> Result<GameSaveEnvelope> {
        let mut env = self.load_game_save(game_id)?;
        env.game_id = game_id.to_string();
        env.updated_at = Utc::now().timestamp();
        env.state = serde_json::Value::Null;
        self.write_save_envelope(&env)?;
        Ok(env)
    }

    pub fn submit_score(
        &self,
        game_id: &str,
        score: i64,
        label: String,
        meta: serde_json::Value,
    ) -> Result<GameSaveEnvelope> {
        let mut env = self.load_game_save(game_id)?;
        let now = Utc::now().timestamp();
        env.game_id = game_id.to_string();
        env.updated_at = now;
        let rec_id = format!("sc_{now}_{}", env.high_scores.len());
        env.high_scores.push(ScoreRecord {
            id: rec_id,
            score,
            label,
            meta,
            achieved_at: now,
        });
        env.high_scores
            .sort_by(|a, b| b.score.cmp(&a.score).then_with(|| b.achieved_at.cmp(&a.achieved_at)));
        env.high_scores.truncate(MAX_HIGH_SCORES);
        self.write_save_envelope(&env)?;
        Ok(env)
    }

    fn write_save_envelope(&self, env: &GameSaveEnvelope) -> Result<()> {
        let path = self.save_path_for(&env.game_id);
        let json = serde_json::to_string_pretty(env).context("序列化游戏存档失败")?;
        atomic_write_utf8(&path, &(json + "\n"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{GameEntry, GameSourceKind};
    use tempfile::TempDir;

    #[test]
    fn persists_registry_preferences_and_high_scores() {
        let tmp = TempDir::new().unwrap();
        let store = RegistryStore::new(tmp.path().to_path_buf());

        let mut reg = store.load_registry().unwrap().data;
        assert!(!reg.categories.is_empty());
        reg.games.push(GameEntry {
            id: "demo-1".to_string(),
            name: "霓虹测试".to_string(),
            source_kind: GameSourceKind::Builtin,
            ..Default::default()
        });
        store.save_registry(&reg).unwrap();

        let reloaded = store.load_registry().unwrap().data;
        assert_eq!(reloaded.games.len(), 1);
        assert_eq!(reloaded.games[0].name, "霓虹测试");

        let saved_prefs = store
            .save_preferences(&GamePreferences {
                ui_zoom: 1.9,
                webgl_keepalive_limit: 99,
                default_volume: 1.5,
                ..Default::default()
            })
            .unwrap();
        assert_eq!(saved_prefs.ui_zoom, 1.5);
        assert_eq!(saved_prefs.webgl_keepalive_limit, 8);
        assert_eq!(saved_prefs.default_volume, 1.0);

        store
            .submit_score("demo-1", 1200, "普通".to_string(), serde_json::json!({"wave": 3}))
            .unwrap();
        let env = store
            .submit_score("demo-1", 4500, "困难".to_string(), serde_json::json!({"wave": 9}))
            .unwrap();
        assert_eq!(env.high_scores.len(), 2);
        assert_eq!(env.high_scores[0].score, 4500);

        let with_state = store
            .save_game_state("demo-1", serde_json::json!({"level": 4}))
            .unwrap();
        assert_eq!(with_state.state["level"], 4);
    }
}
