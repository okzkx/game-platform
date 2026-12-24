//! Tauri v2 桌面薄壳库入口。

use game_platform::cli::CliOptions;
use game_platform::logging;
use tauri::Manager;

pub fn run(_opts: CliOptions) {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.show();
            }
            logging::info("tauri", "game-platform · 游戏创意中心 骨架启动");
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("运行 game-platform Tauri 应用失败");
}
