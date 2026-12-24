//! Tauri v2 桌面薄壳库入口：组装纯 Rust 业务服务、恢复多屏安全窗口边界与原生缩放、暴露薄命令转发。

mod commands;

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use game_platform::cli::CliOptions;
use game_platform::logging;
use game_platform::model::{DisplayRect, clamp_ui_zoom, sanitize_window_bounds};
use game_platform::service::GamePlatformService;
use tauri::{LogicalPosition, LogicalSize, Manager, WindowEvent};

pub struct AppState {
    pub service: GamePlatformService,
    pub force_quit: Arc<AtomicBool>,
}

#[tauri::command]
fn set_ui_zoom(app: tauri::AppHandle, zoom: f64) -> Result<f64, String> {
    let clamped = clamp_ui_zoom(zoom);
    if let Some(win) = app.get_webview_window("main") {
        win.set_zoom(clamped)
            .map_err(|e| format!("设置原生界面缩放失败：{e}"))?;
    }
    Ok(clamped)
}

#[tauri::command]
fn force_close_window(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<(), String> {
    state.force_quit.store(true, Ordering::SeqCst);
    if let Some(win) = app.get_webview_window("main") {
        win.destroy().map_err(|e| format!("关闭窗口失败：{e}"))?;
    }
    Ok(())
}

pub fn run(opts: CliOptions) {
    let service = GamePlatformService::new(&opts).expect("初始化 game-platform 核心业务服务失败");
    let force_quit = Arc::new(AtomicBool::new(false));
    let svc_for_setup = service.clone();

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState {
            service,
            force_quit,
        })
        .register_uri_scheme_protocol("game-asset", |ctx, request| {
            let state = ctx.app_handle().state::<AppState>();
            let resp = game_platform::runtime::resolve_game_asset_request(
                &state.service,
                request.uri().path(),
            );
            tauri::http::Response::builder()
                .status(resp.status)
                .header("Content-Type", resp.content_type)
                .header("Cache-Control", "no-store")
                .header("Access-Control-Allow-Origin", "*")
                .body(resp.body)
                .unwrap_or_else(|_| tauri::http::Response::new(Vec::new()))
        })
        .setup(move |app| {
            if let Some(window) = app.get_webview_window("main") {
                restore_window_bounds(&window, &svc_for_setup);
                let _ = window.show();

                let svc_ev = svc_for_setup.clone();
                let win_ev = window.clone();
                window.on_window_event(move |event| match event {
                    WindowEvent::CloseRequested { .. }
                    | WindowEvent::Moved(_)
                    | WindowEvent::Resized(_) => {
                        persist_window_bounds(&win_ev, &svc_ev);
                    }
                    _ => {}
                });
            }
            logging::info("tauri", "game-platform · 游戏创意中心 桌面工作台就绪");
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            set_ui_zoom,
            force_close_window,
            commands::game_bootstrap,
            commands::game_list_registry,
            commands::game_detect_path,
            commands::game_detect_url,
            commands::game_scan_parent_dir,
            commands::game_add_from_path,
            commands::game_add_from_url,
            commands::game_add_batch,
            commands::game_update,
            commands::game_remove,
            commands::game_toggle_pin,
            commands::game_toggle_favorite,
            commands::game_add_category,
            commands::collection_upsert,
            commands::collection_remove,
            commands::game_get_readme,
            commands::game_read_readme_asset,
            commands::game_get_preferences,
            commands::game_save_preferences,
            commands::game_get_save,
            commands::game_save_state,
            commands::game_clear_state,
            commands::game_submit_score,
            commands::game_record_play_session,
            commands::game_open_in_explorer,
            commands::game_save_screenshot,
            commands::game_list_screenshots,
            commands::game_read_screenshot,
            commands::game_delete_screenshot,
            commands::game_create_template,
        ])
        .run(tauri::generate_context!())
        .expect("运行 game-platform Tauri 应用失败");
}

fn restore_window_bounds(window: &tauri::WebviewWindow, svc: &GamePlatformService) {
    let Ok(saved) = svc.get_preferences() else {
        return;
    };
    let displays: Vec<DisplayRect> = window
        .available_monitors()
        .unwrap_or_default()
        .into_iter()
        .map(|m| {
            let scale = m.scale_factor().max(0.5);
            let pos = m.position();
            let size = m.size();
            DisplayRect {
                x: (pos.x as f64 / scale) as f32,
                y: (pos.y as f64 / scale) as f32,
                width: (size.width as f64 / scale) as f32,
                height: (size.height as f64 / scale) as f32,
            }
        })
        .collect();

    let safe = sanitize_window_bounds(&saved, &displays);
    let _ = window.set_size(LogicalSize::new(
        f64::from(safe.width),
        f64::from(safe.height),
    ));
    let _ = window.set_position(LogicalPosition::new(
        f64::from(safe.x),
        f64::from(safe.y),
    ));
    if saved.maximized {
        let _ = window.maximize();
    }
    let clamped_zoom = clamp_ui_zoom(saved.ui_zoom);
    if (clamped_zoom - 1.0).abs() > f64::EPSILON {
        let _ = window.set_zoom(clamped_zoom);
    }
}

fn persist_window_bounds(window: &tauri::WebviewWindow, svc: &GamePlatformService) {
    if window.is_minimized().unwrap_or(false) {
        return;
    }
    let Ok(mut prefs) = svc.get_preferences() else {
        return;
    };
    let scale = window.scale_factor().unwrap_or(1.0).max(0.5);
    let maximized = window.is_maximized().unwrap_or(false);
    prefs.maximized = maximized;
    if !maximized {
        if let Ok(pos) = window.outer_position() {
            prefs.window_x = Some((pos.x as f64 / scale) as f32);
            prefs.window_y = Some((pos.y as f64 / scale) as f32);
        }
        if let Ok(size) = window.inner_size() {
            let w = (size.width as f64 / scale) as f32;
            let h = (size.height as f64 / scale) as f32;
            if w >= 400.0 && h >= 300.0 {
                prefs.window_width = w;
                prefs.window_height = h;
            }
        }
    }
    let _ = svc.save_preferences(prefs);
}
