//! SEP-1865 MCP Tools 目录声明与分派器：
//! 将 `GamePlatformService` 全部业务能力及 `open_game_platform` 入口 1:1 暴露给内嵌前端与宿主。

use serde::Serialize;
use serde_json::{Value, json};

use crate::mcp::protocol::APP_RESOURCE_URI;
use crate::model::{
    CustomPromptRuleInput, GameCollection, GameDesignPrompts, GameEntry, GamePreferences,
};
use crate::service::GamePlatformService;

fn ok_data<T: Serialize>(data: &T) -> Result<Value, String> {
    let val = serde_json::to_value(data).map_err(|e| format!("序列化返回结果失败：{e}"))?;
    let text = serde_json::to_string(&val).map_err(|e| format!("编码返回 JSON 失败：{e}"))?;
    Ok(json!({
        "content": [{ "type": "text", "text": text }],
        "structuredContent": { "data": val }
    }))
}

fn ok_unit() -> Result<Value, String> {
    Ok(json!({
        "content": [{ "type": "text", "text": "null" }],
        "structuredContent": { "data": null }
    }))
}

fn get_arg<'a>(args: &'a Value, primary: &str, alias: Option<&str>) -> Option<&'a Value> {
    args.get(primary).or_else(|| alias.and_then(|a| args.get(a)))
}

fn req_str(args: &Value, primary: &str, alias: Option<&str>) -> Result<String, String> {
    get_arg(args, primary, alias)
        .and_then(Value::as_str)
        .map(ToString::to_string)
        .ok_or_else(|| format!("缺少必需字符串参数：{primary}"))
}

fn opt_str(args: &Value, primary: &str, alias: Option<&str>) -> Option<String> {
    get_arg(args, primary, alias)
        .and_then(Value::as_str)
        .map(ToString::to_string)
}

fn req_bool(args: &Value, primary: &str, alias: Option<&str>) -> Result<bool, String> {
    get_arg(args, primary, alias)
        .and_then(Value::as_bool)
        .ok_or_else(|| format!("缺少必需布尔参数：{primary}"))
}

fn req_u64(args: &Value, primary: &str, alias: Option<&str>) -> Result<u64, String> {
    get_arg(args, primary, alias)
        .and_then(Value::as_u64)
        .ok_or_else(|| format!("缺少必需整数参数：{primary}"))
}

fn req_i64(args: &Value, primary: &str, alias: Option<&str>) -> Result<i64, String> {
    get_arg(args, primary, alias)
        .and_then(Value::as_i64)
        .ok_or_else(|| format!("缺少必需整数参数：{primary}"))
}

fn req_string_vec(args: &Value, primary: &str) -> Result<Vec<String>, String> {
    let arr = args
        .get(primary)
        .and_then(Value::as_array)
        .ok_or_else(|| format!("缺少必需字符串数组参数：{primary}"))?;
    Ok(arr
        .iter()
        .filter_map(Value::as_str)
        .map(ToString::to_string)
        .collect())
}

fn req_deser<T: serde::de::DeserializeOwned>(args: &Value, key: &str) -> Result<T, String> {
    let raw = args
        .get(key)
        .cloned()
        .ok_or_else(|| format!("缺少必需对象参数：{key}"))?;
    serde_json::from_value(raw).map_err(|e| format!("参数 {key} 格式不合法：{e}"))
}

fn tool_def(name: &str, description: &str, properties: Value, required: &[&str]) -> Value {
    json!({
        "name": name,
        "description": description,
        "inputSchema": {
            "type": "object",
            "properties": properties,
            "required": required
        }
    })
}

/// 声明全部对外暴露的 MCP Tools（含带 `_meta.ui.resourceUri` 的入口工具）。
pub fn list_tools() -> Vec<Value> {
    vec![
        json!({
            "name": "open_game_platform",
            "description": "打开 game-platform · 游戏创意中心交互式工作台（支持 Three.js 纯 Web 3D 小游戏离线游玩、本地目录聚合、独立存档排行与截图画廊）",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "initialView": { "type": "string", "description": "可选初始视图：workbench | design | hall | monitor | prompt_guide | manage" },
                    "gameId": { "type": "string", "description": "可选直达游玩的游戏 ID" }
                }
            },
            "_meta": {
                "ui": {
                    "resourceUri": APP_RESOURCE_URI,
                    "visibility": ["model", "app"]
                }
            }
        }),
        tool_def("game_bootstrap", "获取游戏平台一次性启动载荷（清册、偏好、版本与回环资源基址）", json!({}), &[]),
        tool_def("game_list_registry", "列出完整游戏清册、分类与游单合集", json!({}), &[]),
        tool_def("game_detect_path", "只读探测本地游戏目录或单文件 HTML", json!({ "path": { "type": "string" } }), &["path"]),
        tool_def("game_detect_url", "探测在线或本地开发服 Web 游戏 URL", json!({ "url": { "type": "string" }, "customName": { "type": "string" } }), &["url"]),
        tool_def("game_scan_parent_dir", "批量扫描父目录下的纯 Web / Three.js 小游戏", json!({ "parentDir": { "type": "string" } }), &["parentDir"]),
        tool_def("game_add_from_path", "将本地纯 Web 游戏目录或 HTML 导入清册", json!({ "path": { "type": "string" }, "customName": { "type": "string" }, "category": { "type": "string" } }), &["path"]),
        tool_def("game_add_from_url", "将 Web URL 小游戏添加到清册", json!({ "url": { "type": "string" }, "customName": { "type": "string" }, "category": { "type": "string" } }), &["url"]),
        tool_def("game_add_batch", "批量导入多个本地纯 Web 游戏目录", json!({ "paths": { "type": "array", "items": { "type": "string" } }, "category": { "type": "string" } }), &["paths"]),
        tool_def("game_update", "更新清册中的游戏档案信息", json!({ "entry": { "type": "object" } }), &["entry"]),
        tool_def("game_remove", "仅从清册移除游戏记录（绝不删除磁盘源码）", json!({ "gameId": { "type": "string" } }), &["gameId"]),
        tool_def("game_toggle_pin", "切换游戏置顶状态", json!({ "gameId": { "type": "string" } }), &["gameId"]),
        tool_def("game_toggle_favorite", "切换游戏收藏状态", json!({ "gameId": { "type": "string" } }), &["gameId"]),
        tool_def("game_add_category", "新增游戏分类", json!({ "categoryName": { "type": "string" } }), &["categoryName"]),
        tool_def("collection_upsert", "新建或更新游戏合集/游单", json!({ "collection": { "type": "object" } }), &["collection"]),
        tool_def("collection_remove", "删除指定游戏合集", json!({ "collectionId": { "type": "string" } }), &["collectionId"]),
        tool_def("game_get_readme", "读取游戏目录或内置游戏的 README 文档", json!({ "gameId": { "type": "string" } }), &["gameId"]),
        tool_def("game_read_readme_asset", "安全读取游戏 README 相对图片附件", json!({ "gameId": { "type": "string" }, "relativeSrc": { "type": "string" } }), &["gameId", "relativeSrc"]),
        tool_def("game_get_preferences", "读取平台偏好设置", json!({}), &[]),
        tool_def("game_save_preferences", "保存平台偏好设置", json!({ "prefs": { "type": "object" } }), &["prefs"]),
        tool_def("game_get_save", "读取指定游戏的独立存档与高分榜", json!({ "gameId": { "type": "string" } }), &["gameId"]),
        tool_def("game_save_state", "保存指定游戏的独立存档 JSON", json!({ "gameId": { "type": "string" }, "data": {} }), &["gameId"]),
        tool_def("game_clear_state", "清空指定游戏的存档槽", json!({ "gameId": { "type": "string" } }), &["gameId"]),
        tool_def("game_submit_score", "提交新成绩至游戏高分榜并同步清册最高分", json!({ "gameId": { "type": "string" }, "score": { "type": "integer" }, "label": { "type": "string" }, "meta": {} }), &["gameId", "score"]),
        tool_def("game_record_play_session", "累计记录游玩时长与次数", json!({ "gameId": { "type": "string" }, "addedSeconds": { "type": "integer" }, "incrementCount": { "type": "boolean" } }), &["gameId", "addedSeconds", "incrementCount"]),
        tool_def("game_open_in_explorer", "在系统文件资源管理器打开目标路径", json!({ "path": { "type": "string" } }), &["path"]),
        tool_def("game_save_screenshot", "保存游戏画布 PNG 截图至私有截图画廊", json!({ "gameId": { "type": "string" }, "dataUrl": { "type": "string" } }), &["gameId", "dataUrl"]),
        tool_def("game_list_screenshots", "列出游戏截图画廊记录", json!({}), &[]),
        tool_def("game_read_screenshot", "读取指定截图文件的 DataURL", json!({ "fileName": { "type": "string" } }), &["fileName"]),
        tool_def("game_delete_screenshot", "安全删除截图（移入系统回收站）", json!({ "screenshotId": { "type": "string" } }), &["screenshotId"]),
        tool_def("game_create_template", "一键生成 Three.js 纯 Web 小游戏模板工程并导入清册", json!({ "parentDir": { "type": "string" }, "gameName": { "type": "string" }, "slug": { "type": "string" } }), &["parentDir", "gameName"]),
        tool_def("game_get_design", "读取指定游戏的创意先行简报、编排技巧备注与 5 块核心设计提示词档案", json!({ "gameId": { "type": "string" } }), &["gameId"]),
        tool_def("game_save_design", "保存指定游戏的创意简报、编排技巧备注与 5 块核心设计提示词至私有目录（全部正文段可选）", json!({ "gameId": { "type": "string" }, "ideaBrief": { "type": "string" }, "promptTechniqueNotes": { "type": "string" }, "gameplayPrompt": { "type": "string" }, "artAssetPrompt": { "type": "string" }, "uiHudPrompt": { "type": "string" }, "audioSoundscapePrompt": { "type": "string" }, "techPlatformPrompt": { "type": "string" } }), &["gameId"]),
        tool_def("game_create_design_idea", "无需游戏本体直接新建纯提示词游戏灵感构想（支持预填创意简报与全部 5 块核心提示词）", json!({ "name": { "type": "string" }, "subtitle": { "type": "string" }, "category": { "type": "string" }, "ideaBrief": { "type": "string" }, "promptTechniqueNotes": { "type": "string" }, "gameplayPrompt": { "type": "string" }, "artAssetPrompt": { "type": "string" }, "uiHudPrompt": { "type": "string" }, "audioSoundscapePrompt": { "type": "string" }, "techPlatformPrompt": { "type": "string" } }), &["name"]),
        tool_def("game_link_design_source", "将制作完成的本地目录、HTML、URL 或 builtin:<slug> 原位关联到既有纯提示词构想条目", json!({ "gameId": { "type": "string" }, "target": { "type": "string" } }), &["gameId", "target"]),
        tool_def("game_list_files", "只读且防越界地清点单款项目的代码、美术资产与文档文件清单", json!({ "gameId": { "type": "string" } }), &["gameId"]),
        tool_def("game_merge_design_idea", "将纯提示词构想无损合体进指定可运行游戏本体（保留最高分/存档/收藏/合集与创意提示词）", json!({ "ideaGameId": { "type": "string" }, "targetGameId": { "type": "string" } }), &["ideaGameId", "targetGameId"]),
        tool_def("game_get_prompt_guide", "读取完整「AI 游戏提示词开发规范」（内置 8 章 32 条实战规律、正反对比、3 套即拷模板、12 项自检清单与用户自沉淀补充规则）", json!({}), &[]),
        tool_def(
            "game_upsert_prompt_rule",
            "新增或更新一条用户自沉淀的 AI 游戏提示词开发经验规则（原子落盘至私有目录）",
            json!({
                "rule": {
                    "type": "object",
                    "description": "自沉淀提示词规范条目（同时兼容 camelCase 与 snake_case 字段名）",
                    "properties": {
                        "id": { "type": "string", "description": "可选：编辑已有自定义规则时传入其 ID，新增时留空" },
                        "chapterId": {
                            "type": "string",
                            "enum": [
                                "ch1-structure",
                                "ch2-composition",
                                "ch3-antipatterns",
                                "ch4-color-light",
                                "ch5-physics-pacing",
                                "ch6-ux-assets",
                                "ch7-engineering",
                                "ch8-verification"
                            ],
                            "description": "归属规范章节 ID（默认 ch8-verification）"
                        },
                        "title": { "type": "string", "description": "规则标题（必填，≤160 字）" },
                        "priority": { "type": "string", "enum": ["must", "pitfall", "quality"], "description": "约束级别：must（硬红线）| pitfall（反模式避坑）| quality（核心提质）" },
                        "targetSection": { "type": "string", "enum": ["all", "idea", "gameplay", "art", "ui_hud", "audio", "tech"], "description": "适用提示词板块" },
                        "summary": { "type": "string", "description": "核心规律要点（必填，≤4000 字）" },
                        "badPrompt": { "type": "string", "description": "反例：模糊或易跑偏的踩坑写法" },
                        "goodPrompt": { "type": "string", "description": "正例：量化、明确边界的高分写法" },
                        "whyItWorks": { "type": "string", "description": "底层原因说明" },
                        "caseEvidence": { "type": "string", "description": "实战案例印证来源" },
                        "copySnippet": { "type": "string", "description": "一键复制片段（留空自动生成）" },
                        "tags": { "type": "array", "items": { "type": "string" }, "description": "关键词标签（自动去重，最多 8 个）" }
                    },
                    "required": ["title", "summary"]
                }
            }),
            &["rule"],
        ),
        tool_def("game_delete_prompt_rule", "删除指定 ID 的自定义提示词开发经验规则", json!({ "ruleId": { "type": "string" } }), &["ruleId"]),
        tool_def("game_export_prompt_guide_markdown", "导出合并了内置正本与自沉淀补充规则的完整 Markdown 规范文本，供 AI 提示词游戏开发直接参考", json!({}), &[]),
    ]
}

/// 分派单次 `tools/call` 到纯 Rust `GamePlatformService`。
pub fn dispatch_tool_call(
    svc: &GamePlatformService,
    asset_base_url: Option<&str>,
    name: &str,
    args: &Value,
) -> Result<Value, String> {
    match name {
        "open_game_platform" => {
            let reg = svc.list_registry().map_err(|e| e.to_string())?;
            let requested_view = opt_str(args, "initialView", Some("initial_view"))
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            let game_id = opt_str(args, "gameId", Some("game_id"))
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            if requested_view.is_some() || game_id.is_some() {
                svc.set_pending_launch(requested_view.clone(), game_id.clone());
            }
            let initial_view = requested_view.unwrap_or_else(|| "hall".to_string());
            Ok(json!({
                "content": [{
                    "type": "text",
                    "text": format!("已打开 game-platform · 游戏创意中心（当前收录 {} 款纯 Web Three.js 小游戏）。", reg.games.len())
                }],
                "structuredContent": {
                    "initialView": initial_view,
                    "gameId": game_id,
                    "totalGames": reg.games.len(),
                    "assetBaseUrl": asset_base_url
                }
            }))
        }
        "game_bootstrap" => {
            let mut payload = svc.bootstrap().map_err(|e| e.to_string())?;
            payload.asset_base_url = asset_base_url.map(ToString::to_string);
            ok_data(&payload)
        }
        "game_list_registry" => {
            let data = svc.list_registry().map_err(|e| e.to_string())?;
            ok_data(&data)
        }
        "game_detect_path" => {
            let path = req_str(args, "path", None)?;
            let data = svc.detect_single_path(&path).map_err(|e| e.to_string())?;
            ok_data(&data)
        }
        "game_detect_url" => {
            let url = req_str(args, "url", None)?;
            let custom = opt_str(args, "customName", Some("custom_name"));
            let data = svc
                .detect_url(&url, custom.as_deref())
                .map_err(|e| e.to_string())?;
            ok_data(&data)
        }
        "game_scan_parent_dir" => {
            let dir = req_str(args, "parentDir", Some("parent_dir"))?;
            let data = svc.scan_parent_dir(&dir).map_err(|e| e.to_string())?;
            ok_data(&data)
        }
        "game_add_from_path" => {
            let path = req_str(args, "path", None)?;
            let custom = opt_str(args, "customName", Some("custom_name"));
            let category = opt_str(args, "category", None);
            let data = svc
                .add_game_from_path(&path, custom, category)
                .map_err(|e| e.to_string())?;
            ok_data(&data)
        }
        "game_add_from_url" => {
            let url = req_str(args, "url", None)?;
            let custom = opt_str(args, "customName", Some("custom_name"));
            let category = opt_str(args, "category", None);
            let data = svc
                .add_game_from_url(&url, custom, category)
                .map_err(|e| e.to_string())?;
            ok_data(&data)
        }
        "game_add_batch" => {
            let paths = req_string_vec(args, "paths")?;
            let category = opt_str(args, "category", None);
            let data = svc
                .add_games_batch(paths, category)
                .map_err(|e| e.to_string())?;
            ok_data(&data)
        }
        "game_update" => {
            let entry: GameEntry = req_deser(args, "entry")?;
            let data = svc.update_game(entry).map_err(|e| e.to_string())?;
            ok_data(&data)
        }
        "game_remove" => {
            let game_id = req_str(args, "gameId", Some("game_id"))?;
            let data = svc.remove_game(&game_id).map_err(|e| e.to_string())?;
            ok_data(&data)
        }
        "game_toggle_pin" => {
            let game_id = req_str(args, "gameId", Some("game_id"))?;
            let data = svc.toggle_pin(&game_id).map_err(|e| e.to_string())?;
            ok_data(&data)
        }
        "game_toggle_favorite" => {
            let game_id = req_str(args, "gameId", Some("game_id"))?;
            let data = svc.toggle_favorite(&game_id).map_err(|e| e.to_string())?;
            ok_data(&data)
        }
        "game_add_category" => {
            let cat = req_str(args, "categoryName", Some("category_name"))?;
            let data = svc.add_category(&cat).map_err(|e| e.to_string())?;
            ok_data(&data)
        }
        "collection_upsert" => {
            let collection: GameCollection = req_deser(args, "collection")?;
            let data = svc
                .upsert_collection(collection)
                .map_err(|e| e.to_string())?;
            ok_data(&data)
        }
        "collection_remove" => {
            let col_id = req_str(args, "collectionId", Some("collection_id"))?;
            let data = svc.remove_collection(&col_id).map_err(|e| e.to_string())?;
            ok_data(&data)
        }
        "game_get_readme" => {
            let game_id = req_str(args, "gameId", Some("game_id"))?;
            let data = svc.get_game_readme(&game_id).map_err(|e| e.to_string())?;
            ok_data(&data)
        }
        "game_read_readme_asset" => {
            let game_id = req_str(args, "gameId", Some("game_id"))?;
            let rel = req_str(args, "relativeSrc", Some("relative_src"))?;
            let data = svc
                .read_game_readme_asset(&game_id, &rel)
                .map_err(|e| e.to_string())?;
            ok_data(&data)
        }
        "game_get_preferences" => {
            let data = svc.get_preferences().map_err(|e| e.to_string())?;
            ok_data(&data)
        }
        "game_save_preferences" => {
            let prefs: GamePreferences = req_deser(args, "prefs")?;
            let data = svc.save_preferences(prefs).map_err(|e| e.to_string())?;
            ok_data(&data)
        }
        "game_get_save" => {
            let game_id = req_str(args, "gameId", Some("game_id"))?;
            let data = svc.get_game_save(&game_id).map_err(|e| e.to_string())?;
            ok_data(&data)
        }
        "game_save_state" => {
            let game_id = req_str(args, "gameId", Some("game_id"))?;
            let state = args.get("data").cloned().unwrap_or(Value::Null);
            let data = svc
                .save_game_state(&game_id, state)
                .map_err(|e| e.to_string())?;
            ok_data(&data)
        }
        "game_clear_state" => {
            let game_id = req_str(args, "gameId", Some("game_id"))?;
            let data = svc.clear_game_state(&game_id).map_err(|e| e.to_string())?;
            ok_data(&data)
        }
        "game_submit_score" => {
            let game_id = req_str(args, "gameId", Some("game_id"))?;
            let score = req_i64(args, "score", None)?;
            let label = opt_str(args, "label", None).unwrap_or_default();
            let meta = args.get("meta").cloned().unwrap_or(Value::Null);
            let data = svc
                .submit_score(&game_id, score, label, meta)
                .map_err(|e| e.to_string())?;
            ok_data(&data)
        }
        "game_record_play_session" => {
            let game_id = req_str(args, "gameId", Some("game_id"))?;
            let added_seconds = req_u64(args, "addedSeconds", Some("added_seconds"))?;
            let increment_count = req_bool(args, "incrementCount", Some("increment_count"))?;
            let data = svc
                .record_play_session(&game_id, added_seconds, increment_count)
                .map_err(|e| e.to_string())?;
            ok_data(&data)
        }
        "game_open_in_explorer" => {
            let path = req_str(args, "path", None)?;
            svc.open_in_explorer(&path).map_err(|e| e.to_string())?;
            ok_unit()
        }
        "game_save_screenshot" => {
            let game_id = req_str(args, "gameId", Some("game_id"))?;
            let data_url = req_str(args, "dataUrl", Some("data_url"))?;
            let data = svc
                .save_screenshot(&game_id, &data_url)
                .map_err(|e| e.to_string())?;
            ok_data(&data)
        }
        "game_list_screenshots" => {
            let data = svc.list_screenshots().map_err(|e| e.to_string())?;
            ok_data(&data)
        }
        "game_read_screenshot" => {
            let file_name = req_str(args, "fileName", Some("file_name"))?;
            let data = svc
                .read_screenshot_data_url(&file_name)
                .map_err(|e| e.to_string())?;
            ok_data(&data)
        }
        "game_delete_screenshot" => {
            let shot_id = req_str(args, "screenshotId", Some("screenshot_id"))?;
            let data = svc
                .delete_screenshot(&shot_id)
                .map_err(|e| e.to_string())?;
            ok_data(&data)
        }
        "game_create_template" => {
            let parent_dir = req_str(args, "parentDir", Some("parent_dir"))?;
            let game_name = req_str(args, "gameName", Some("game_name"))?;
            let slug = opt_str(args, "slug", None);
            let data = svc
                .create_game_template(&parent_dir, &game_name, slug)
                .map_err(|e| e.to_string())?;
            ok_data(&data)
        }
        "game_get_design" => {
            let game_id = req_str(args, "gameId", Some("game_id"))?;
            let data = svc.get_game_design(&game_id).map_err(|e| e.to_string())?;
            ok_data(&data)
        }
        "game_save_design" => {
            let game_id = req_str(args, "gameId", Some("game_id"))?;
            let gameplay_prompt =
                opt_str(args, "gameplayPrompt", Some("gameplay_prompt")).unwrap_or_default();
            let art_asset_prompt =
                opt_str(args, "artAssetPrompt", Some("art_asset_prompt")).unwrap_or_default();
            let ui_hud_prompt =
                opt_str(args, "uiHudPrompt", Some("ui_hud_prompt")).unwrap_or_default();
            let audio_soundscape_prompt =
                opt_str(args, "audioSoundscapePrompt", Some("audio_soundscape_prompt"))
                    .unwrap_or_default();
            let tech_platform_prompt =
                opt_str(args, "techPlatformPrompt", Some("tech_platform_prompt"))
                    .unwrap_or_default();
            let data = svc
                .save_game_design(
                    &game_id,
                    GameDesignPrompts {
                        idea_brief: opt_str(args, "ideaBrief", Some("idea_brief"))
                            .unwrap_or_default(),
                        prompt_technique_notes: opt_str(
                            args,
                            "promptTechniqueNotes",
                            Some("prompt_technique_notes"),
                        )
                        .unwrap_or_default(),
                        gameplay_prompt,
                        art_asset_prompt,
                        ui_hud_prompt,
                        audio_soundscape_prompt,
                        tech_platform_prompt,
                    },
                )
                .map_err(|e| e.to_string())?;
            ok_data(&data)
        }
        "game_create_design_idea" => {
            let name = req_str(args, "name", None)?;
            let subtitle = opt_str(args, "subtitle", None);
            let category = opt_str(args, "category", None);
            let prompts = GameDesignPrompts {
                idea_brief: opt_str(args, "ideaBrief", Some("idea_brief")).unwrap_or_default(),
                prompt_technique_notes: opt_str(
                    args,
                    "promptTechniqueNotes",
                    Some("prompt_technique_notes"),
                )
                .unwrap_or_default(),
                gameplay_prompt: opt_str(args, "gameplayPrompt", Some("gameplay_prompt"))
                    .unwrap_or_default(),
                art_asset_prompt: opt_str(args, "artAssetPrompt", Some("art_asset_prompt"))
                    .unwrap_or_default(),
                ui_hud_prompt: opt_str(args, "uiHudPrompt", Some("ui_hud_prompt"))
                    .unwrap_or_default(),
                audio_soundscape_prompt: opt_str(
                    args,
                    "audioSoundscapePrompt",
                    Some("audio_soundscape_prompt"),
                )
                .unwrap_or_default(),
                tech_platform_prompt: opt_str(
                    args,
                    "techPlatformPrompt",
                    Some("tech_platform_prompt"),
                )
                .unwrap_or_default(),
            };
            let data = svc
                .create_design_idea(name, subtitle, category, prompts)
                .map_err(|e| e.to_string())?;
            ok_data(&data)
        }
        "game_link_design_source" => {
            let game_id = req_str(args, "gameId", Some("game_id"))?;
            let target = req_str(args, "target", None)?;
            let data = svc
                .link_design_source(&game_id, &target)
                .map_err(|e| e.to_string())?;
            ok_data(&data)
        }
        "game_list_files" => {
            let game_id = req_str(args, "gameId", Some("game_id"))?;
            let data = svc.list_game_files(&game_id).map_err(|e| e.to_string())?;
            ok_data(&data)
        }
        "game_merge_design_idea" => {
            let idea_game_id = req_str(args, "ideaGameId", Some("idea_game_id"))?;
            let target_game_id = req_str(args, "targetGameId", Some("target_game_id"))?;
            let data = svc
                .merge_design_idea_into_game(&idea_game_id, &target_game_id)
                .map_err(|e| e.to_string())?;
            ok_data(&data)
        }
        "game_get_prompt_guide" => {
            let data = svc.get_prompt_guide().map_err(|e| e.to_string())?;
            ok_data(&data)
        }
        "game_upsert_prompt_rule" => {
            let rule: CustomPromptRuleInput = req_deser(args, "rule")?;
            let data = svc
                .upsert_custom_prompt_rule(rule)
                .map_err(|e| e.to_string())?;
            ok_data(&data)
        }
        "game_delete_prompt_rule" => {
            let rule_id = req_str(args, "ruleId", Some("rule_id"))?;
            let data = svc
                .delete_custom_prompt_rule(&rule_id)
                .map_err(|e| e.to_string())?;
            ok_data(&data)
        }
        "game_export_prompt_guide_markdown" => {
            let data = svc
                .export_prompt_guide_markdown()
                .map_err(|e| e.to_string())?;
            ok_data(&data)
        }
        other => Err(format!("未知的 game-platform MCP 工具：{other}")),
    }
}
