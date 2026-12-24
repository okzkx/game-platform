//! 纯 Web 游戏运行时支持：离线嵌入资源、安全 `game-asset` 路由与内存流 SDK 垫片注入。

pub mod asset_server;
pub mod embedded;

pub use asset_server::{
    AssetResponse, mime_for_path, prepare_game_html_memory_stream, resolve_game_asset_request,
};
