//! 纯 Web 游戏运行时支持：离线底座资源、`games/` 动态资产清册同步、模板脚手架、安全 `game-asset` 路由与内存流 SDK 垫片注入。

pub mod asset_server;
pub mod builtin_sync;
pub mod embedded;
pub mod loopback_server;
pub mod prompt_guide_builtin;
pub mod template;

pub use asset_server::{
    AssetResponse, mime_for_path, prepare_game_html_memory_stream, resolve_game_asset_request,
};
pub use builtin_sync::{
    read_builtin_design_seed, read_builtin_design_seed_from, read_builtin_readme,
    read_builtin_readme_asset, read_builtin_readme_asset_from, read_builtin_readme_from,
    sync_builtin_games_into_registry, sync_builtin_games_into_registry_from,
};
pub use embedded::{load_builtin_game_file_in, resolve_builtin_games_dir};
pub use loopback_server::LoopbackAssetServer;
pub use prompt_guide_builtin::{build_prompt_guide_doc, render_prompt_guide_markdown};
pub use template::scaffold_threejs_game_template;
