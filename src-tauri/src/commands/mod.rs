//! Tauri v2 薄命令转发层：全部业务逻辑委托给 `game_platform::service::GamePlatformService`。

use game_platform::model::{
    AddGameResult, BatchAddGamesResult, BootstrapPayload, CustomPromptRuleInput,
    DetectedGameCandidate, GameCollection, GameDesignDoc, GameDesignPrompts, GameEntry,
    GameFilesListing, GamePreferences, GameReadmeAssetDto, GameReadmeDto, GameRegistryData,
    GameSaveEnvelope, PromptGuideDoc, ScreenshotEntry,
};
use tauri::State;

use crate::AppState;

#[tauri::command]
pub async fn game_bootstrap(state: State<'_, AppState>) -> Result<BootstrapPayload, String> {
    let svc = state.service.clone();
    tauri::async_runtime::spawn_blocking(move || svc.bootstrap())
        .await
        .map_err(|e| format!("初始化任务异常：{e}"))?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn game_list_registry(state: State<'_, AppState>) -> Result<GameRegistryData, String> {
    state.service.list_registry().map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn game_detect_path(
    state: State<'_, AppState>,
    path: String,
) -> Result<DetectedGameCandidate, String> {
    let svc = state.service.clone();
    tauri::async_runtime::spawn_blocking(move || svc.detect_single_path(&path))
        .await
        .map_err(|e| format!("探测游戏任务异常：{e}"))?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn game_detect_url(
    state: State<'_, AppState>,
    url: String,
    custom_name: Option<String>,
) -> Result<DetectedGameCandidate, String> {
    let svc = state.service.clone();
    tauri::async_runtime::spawn_blocking(move || svc.detect_url(&url, custom_name.as_deref()))
        .await
        .map_err(|e| format!("URL 探测异常：{e}"))?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn game_scan_parent_dir(
    state: State<'_, AppState>,
    parent_dir: String,
) -> Result<Vec<DetectedGameCandidate>, String> {
    let svc = state.service.clone();
    tauri::async_runtime::spawn_blocking(move || svc.scan_parent_dir(&parent_dir))
        .await
        .map_err(|e| format!("批量扫描目录异常：{e}"))?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn game_add_from_path(
    state: State<'_, AppState>,
    path: String,
    custom_name: Option<String>,
    category: Option<String>,
) -> Result<AddGameResult, String> {
    let svc = state.service.clone();
    tauri::async_runtime::spawn_blocking(move || svc.add_game_from_path(&path, custom_name, category))
        .await
        .map_err(|e| format!("导入本地游戏异常：{e}"))?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn game_add_from_url(
    state: State<'_, AppState>,
    url: String,
    custom_name: Option<String>,
    category: Option<String>,
) -> Result<AddGameResult, String> {
    let svc = state.service.clone();
    tauri::async_runtime::spawn_blocking(move || svc.add_game_from_url(&url, custom_name, category))
        .await
        .map_err(|e| format!("添加 Web 游戏异常：{e}"))?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn game_add_batch(
    state: State<'_, AppState>,
    paths: Vec<String>,
    category: Option<String>,
) -> Result<BatchAddGamesResult, String> {
    let svc = state.service.clone();
    tauri::async_runtime::spawn_blocking(move || svc.add_games_batch(paths, category))
        .await
        .map_err(|e| format!("批量导入游戏异常：{e}"))?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn game_update(
    state: State<'_, AppState>,
    entry: GameEntry,
) -> Result<GameRegistryData, String> {
    let svc = state.service.clone();
    tauri::async_runtime::spawn_blocking(move || svc.update_game(entry))
        .await
        .map_err(|e| format!("更新游戏信息异常：{e}"))?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn game_remove(state: State<'_, AppState>, game_id: String) -> Result<GameRegistryData, String> {
    state.service.remove_game(&game_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn game_toggle_pin(
    state: State<'_, AppState>,
    game_id: String,
) -> Result<GameRegistryData, String> {
    state.service.toggle_pin(&game_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn game_toggle_favorite(
    state: State<'_, AppState>,
    game_id: String,
) -> Result<GameRegistryData, String> {
    state
        .service
        .toggle_favorite(&game_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn game_add_category(
    state: State<'_, AppState>,
    category_name: String,
) -> Result<GameRegistryData, String> {
    state
        .service
        .add_category(&category_name)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn collection_upsert(
    state: State<'_, AppState>,
    collection: GameCollection,
) -> Result<GameRegistryData, String> {
    state
        .service
        .upsert_collection(collection)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn collection_remove(
    state: State<'_, AppState>,
    collection_id: String,
) -> Result<GameRegistryData, String> {
    state
        .service
        .remove_collection(&collection_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn game_get_readme(
    state: State<'_, AppState>,
    game_id: String,
) -> Result<GameReadmeDto, String> {
    let svc = state.service.clone();
    tauri::async_runtime::spawn_blocking(move || svc.get_game_readme(&game_id))
        .await
        .map_err(|e| format!("读取 README 异常：{e}"))?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn game_read_readme_asset(
    state: State<'_, AppState>,
    game_id: String,
    relative_src: String,
) -> Result<GameReadmeAssetDto, String> {
    let svc = state.service.clone();
    tauri::async_runtime::spawn_blocking(move || svc.read_game_readme_asset(&game_id, &relative_src))
        .await
        .map_err(|e| format!("读取 README 图片异常：{e}"))?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn game_get_preferences(state: State<'_, AppState>) -> Result<GamePreferences, String> {
    state.service.get_preferences().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn game_save_preferences(
    state: State<'_, AppState>,
    prefs: GamePreferences,
) -> Result<GamePreferences, String> {
    state
        .service
        .save_preferences(prefs)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn game_get_save(
    state: State<'_, AppState>,
    game_id: String,
) -> Result<GameSaveEnvelope, String> {
    state
        .service
        .get_game_save(&game_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn game_save_state(
    state: State<'_, AppState>,
    game_id: String,
    data: serde_json::Value,
) -> Result<GameSaveEnvelope, String> {
    state
        .service
        .save_game_state(&game_id, data)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn game_clear_state(
    state: State<'_, AppState>,
    game_id: String,
) -> Result<GameSaveEnvelope, String> {
    state
        .service
        .clear_game_state(&game_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn game_submit_score(
    state: State<'_, AppState>,
    game_id: String,
    score: i64,
    label: Option<String>,
    meta: Option<serde_json::Value>,
) -> Result<GameSaveEnvelope, String> {
    state
        .service
        .submit_score(
            &game_id,
            score,
            label.unwrap_or_default(),
            meta.unwrap_or(serde_json::Value::Null),
        )
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn game_record_play_session(
    state: State<'_, AppState>,
    game_id: String,
    added_seconds: u64,
    increment_count: bool,
) -> Result<GameRegistryData, String> {
    state
        .service
        .record_play_session(&game_id, added_seconds, increment_count)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn game_open_in_explorer(
    state: State<'_, AppState>,
    path: String,
) -> Result<(), String> {
    let svc = state.service.clone();
    tauri::async_runtime::spawn_blocking(move || svc.open_in_explorer(&path))
        .await
        .map_err(|e| format!("打开目录任务异常：{e}"))?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn game_save_screenshot(
    state: State<'_, AppState>,
    game_id: String,
    data_url: String,
) -> Result<ScreenshotEntry, String> {
    let svc = state.service.clone();
    tauri::async_runtime::spawn_blocking(move || svc.save_screenshot(&game_id, &data_url))
        .await
        .map_err(|e| format!("保存截图任务异常：{e}"))?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn game_list_screenshots(
    state: State<'_, AppState>,
) -> Result<Vec<ScreenshotEntry>, String> {
    let svc = state.service.clone();
    tauri::async_runtime::spawn_blocking(move || svc.list_screenshots())
        .await
        .map_err(|e| format!("列出截图任务异常：{e}"))?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn game_read_screenshot(
    state: State<'_, AppState>,
    file_name: String,
) -> Result<String, String> {
    let svc = state.service.clone();
    tauri::async_runtime::spawn_blocking(move || svc.read_screenshot_data_url(&file_name))
        .await
        .map_err(|e| format!("读取截图任务异常：{e}"))?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn game_delete_screenshot(
    state: State<'_, AppState>,
    screenshot_id: String,
) -> Result<Vec<ScreenshotEntry>, String> {
    let svc = state.service.clone();
    tauri::async_runtime::spawn_blocking(move || svc.delete_screenshot(&screenshot_id))
        .await
        .map_err(|e| format!("移入回收站任务异常：{e}"))?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn game_create_template(
    state: State<'_, AppState>,
    parent_dir: String,
    game_name: String,
    slug: Option<String>,
) -> Result<AddGameResult, String> {
    let svc = state.service.clone();
    tauri::async_runtime::spawn_blocking(move || {
        svc.create_game_template(&parent_dir, &game_name, slug)
    })
    .await
    .map_err(|e| format!("生成游戏模板任务异常：{e}"))?
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn game_get_design(
    state: State<'_, AppState>,
    game_id: String,
) -> Result<GameDesignDoc, String> {
    let svc = state.service.clone();
    tauri::async_runtime::spawn_blocking(move || svc.get_game_design(&game_id))
        .await
        .map_err(|e| format!("读取游戏设计档案异常：{e}"))?
        .map_err(|e| e.to_string())
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn game_save_design(
    state: State<'_, AppState>,
    game_id: String,
    idea_brief: Option<String>,
    prompt_technique_notes: Option<String>,
    gameplay_prompt: Option<String>,
    art_asset_prompt: Option<String>,
    ui_hud_prompt: Option<String>,
    audio_soundscape_prompt: Option<String>,
    tech_platform_prompt: Option<String>,
) -> Result<GameDesignDoc, String> {
    let svc = state.service.clone();
    let prompts = GameDesignPrompts {
        idea_brief: idea_brief.unwrap_or_default(),
        prompt_technique_notes: prompt_technique_notes.unwrap_or_default(),
        gameplay_prompt: gameplay_prompt.unwrap_or_default(),
        art_asset_prompt: art_asset_prompt.unwrap_or_default(),
        ui_hud_prompt: ui_hud_prompt.unwrap_or_default(),
        audio_soundscape_prompt: audio_soundscape_prompt.unwrap_or_default(),
        tech_platform_prompt: tech_platform_prompt.unwrap_or_default(),
    };
    tauri::async_runtime::spawn_blocking(move || svc.save_game_design(&game_id, prompts))
        .await
        .map_err(|e| format!("保存游戏设计档案异常：{e}"))?
        .map_err(|e| e.to_string())
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn game_create_design_idea(
    state: State<'_, AppState>,
    name: String,
    subtitle: Option<String>,
    category: Option<String>,
    idea_brief: Option<String>,
    prompt_technique_notes: Option<String>,
    gameplay_prompt: Option<String>,
    art_asset_prompt: Option<String>,
    ui_hud_prompt: Option<String>,
    audio_soundscape_prompt: Option<String>,
    tech_platform_prompt: Option<String>,
) -> Result<AddGameResult, String> {
    let svc = state.service.clone();
    let prompts = GameDesignPrompts {
        idea_brief: idea_brief.unwrap_or_default(),
        prompt_technique_notes: prompt_technique_notes.unwrap_or_default(),
        gameplay_prompt: gameplay_prompt.unwrap_or_default(),
        art_asset_prompt: art_asset_prompt.unwrap_or_default(),
        ui_hud_prompt: ui_hud_prompt.unwrap_or_default(),
        audio_soundscape_prompt: audio_soundscape_prompt.unwrap_or_default(),
        tech_platform_prompt: tech_platform_prompt.unwrap_or_default(),
    };
    tauri::async_runtime::spawn_blocking(move || {
        svc.create_design_idea(name, subtitle, category, prompts)
    })
    .await
    .map_err(|e| format!("新建纯提示词灵感设计异常：{e}"))?
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn game_link_design_source(
    state: State<'_, AppState>,
    game_id: String,
    target: String,
) -> Result<AddGameResult, String> {
    let svc = state.service.clone();
    tauri::async_runtime::spawn_blocking(move || svc.link_design_source(&game_id, &target))
        .await
        .map_err(|e| format!("关联游戏本体异常：{e}"))?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn game_list_files(
    state: State<'_, AppState>,
    game_id: String,
) -> Result<GameFilesListing, String> {
    let svc = state.service.clone();
    tauri::async_runtime::spawn_blocking(move || svc.list_game_files(&game_id))
        .await
        .map_err(|e| format!("读取游戏文件清单异常：{e}"))?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn game_merge_design_idea(
    state: State<'_, AppState>,
    idea_game_id: String,
    target_game_id: String,
) -> Result<AddGameResult, String> {
    let svc = state.service.clone();
    tauri::async_runtime::spawn_blocking(move || {
        svc.merge_design_idea_into_game(&idea_game_id, &target_game_id)
    })
    .await
    .map_err(|e| format!("合体创意构想异常：{e}"))?
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn game_get_prompt_guide(state: State<'_, AppState>) -> Result<PromptGuideDoc, String> {
    let svc = state.service.clone();
    tauri::async_runtime::spawn_blocking(move || svc.get_prompt_guide())
        .await
        .map_err(|e| format!("读取提示词规范异常：{e}"))?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn game_upsert_prompt_rule(
    state: State<'_, AppState>,
    rule: CustomPromptRuleInput,
) -> Result<PromptGuideDoc, String> {
    let svc = state.service.clone();
    tauri::async_runtime::spawn_blocking(move || svc.upsert_custom_prompt_rule(rule))
        .await
        .map_err(|e| format!("保存自定义提示词规范异常：{e}"))?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn game_delete_prompt_rule(
    state: State<'_, AppState>,
    rule_id: String,
) -> Result<PromptGuideDoc, String> {
    let svc = state.service.clone();
    tauri::async_runtime::spawn_blocking(move || svc.delete_custom_prompt_rule(&rule_id))
        .await
        .map_err(|e| format!("删除自定义提示词规范异常：{e}"))?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn game_export_prompt_guide_markdown(
    state: State<'_, AppState>,
) -> Result<String, String> {
    let svc = state.service.clone();
    tauri::async_runtime::spawn_blocking(move || svc.export_prompt_guide_markdown())
        .await
        .map_err(|e| format!("导出提示词规范 Markdown 异常：{e}"))?
        .map_err(|e| e.to_string())
}
