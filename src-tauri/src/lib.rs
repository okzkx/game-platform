//! Tauri v2 桌面薄壳库入口：组装纯 Rust 业务服务、恢复多屏安全窗口边界与原生缩放、暴露薄命令转发。

mod commands;

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use game_platform::cli::CliOptions;
use game_platform::logging;
use game_platform::model::{DisplayRect, GameSourceKind, clamp_ui_zoom, sanitize_window_bounds};
use game_platform::service::GamePlatformService;
use tauri::menu::{MenuBuilder, MenuItemBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, LogicalPosition, LogicalSize, Manager, WindowEvent};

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
    let fq_for_setup = Arc::clone(&force_quit);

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
            setup_system_tray(app.handle(), &svc_for_setup, Arc::clone(&fq_for_setup));

            if let Some(window) = app.get_webview_window("main") {
                restore_window_bounds(&window, &svc_for_setup);
                let _ = window.show();

                let svc_ev = svc_for_setup.clone();
                let win_ev = window.clone();
                let fq_ev = Arc::clone(&fq_for_setup);
                window.on_window_event(move |event| match event {
                    WindowEvent::CloseRequested { api, .. } => {
                        let to_tray = !fq_ev.load(Ordering::SeqCst)
                            && svc_ev
                                .get_preferences()
                                .map(|p| p.minimize_to_tray)
                                .unwrap_or(false);
                        if to_tray {
                            api.prevent_close();
                            let _ = win_ev.hide();
                        } else {
                            persist_window_bounds(&win_ev, &svc_ev);
                        }
                    }
                    WindowEvent::Moved(_) | WindowEvent::Resized(_) => {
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
            commands::game_get_design,
            commands::game_save_design,
            commands::game_create_design_idea,
            commands::game_link_design_source,
            commands::game_list_files,
            commands::game_merge_design_idea,
            commands::game_get_prompt_guide,
            commands::game_upsert_prompt_rule,
            commands::game_delete_prompt_rule,
            commands::game_export_prompt_guide_markdown,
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

fn show_and_focus_main(app: &tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

fn setup_system_tray(
    app: &tauri::AppHandle,
    svc: &GamePlatformService,
    force_quit: Arc<AtomicBool>,
) {
    let mut builder = MenuBuilder::new(app);
    if let Ok(show_item) = MenuItemBuilder::with_id("tray_show", "显示主窗口").build(app) {
        builder = builder.item(&show_item);
    }

    if let Ok(reg) = svc.list_registry() {
        if let Ok(status_item) = MenuItemBuilder::with_id(
            "tray_status",
            format!("游戏创意中心 · 已收录 {} 款纯 Web 游戏", reg.games.len()),
        )
        .enabled(false)
        .build(app)
        {
            builder = builder.item(&status_item);
        }

        // 优先展示置顶的可玩游戏，否则取前 4 款精选可玩游戏快捷开玩（排除纯提示词设计构想）
        let playable: Vec<_> = reg
            .games
            .into_iter()
            .filter(|g| g.source_kind != GameSourceKind::DesignOnly)
            .collect();
        let mut quick: Vec<_> = playable.iter().filter(|g| g.pinned).take(5).cloned().collect();
        if quick.is_empty() {
            quick = playable.into_iter().take(4).collect();
        }
        if !quick.is_empty() {
            builder = builder.separator();
            for game in quick {
                let id = format!("tray_play::{}", game.id);
                let label = format!("快捷开玩：{}", game.name);
                if let Ok(item) = MenuItemBuilder::with_id(id, label).build(app) {
                    builder = builder.item(&item);
                }
            }
        }
    }

    builder = builder.separator();
    if let Ok(quit_item) = MenuItemBuilder::with_id("tray_quit", "彻底退出").build(app) {
        builder = builder.item(&quit_item);
    }

    let Ok(menu) = builder.build() else {
        return;
    };

    let mut tray_builder = TrayIconBuilder::with_id("main-tray")
        .menu(&menu)
        .tooltip("game-platform · 游戏创意中心")
        .show_menu_on_left_click(false);

    if let Some(icon) = app.default_window_icon().cloned() {
        tray_builder = tray_builder.icon(icon);
    }

    let svc_menu = svc.clone();
    let fq_menu = Arc::clone(&force_quit);
    let _ = tray_builder
        .on_tray_icon_event(move |tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_and_focus_main(tray.app_handle());
            }
        })
        .on_menu_event(move |app_handle, event| {
            let id = event.id().as_ref();
            if id == "tray_show" {
                show_and_focus_main(app_handle);
            } else if id == "tray_quit" {
                fq_menu.store(true, Ordering::SeqCst);
                if let Some(win) = app_handle.get_webview_window("main") {
                    persist_window_bounds(&win, &svc_menu);
                }
                app_handle.exit(0);
            } else if let Some(game_id) = id.strip_prefix("tray_play::") {
                show_and_focus_main(app_handle);
                let _ = app_handle.emit("gp://tray-play-game", game_id.to_string());
            }
        })
        .build(app);
}
