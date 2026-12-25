//! SEP-1865 纯 Rust stdio MCP Server 模块（支持在 `app-platform` 与 Antigravity 中原生右侧直显，零 `tauri::*` 耦合）。

pub mod protocol;
pub mod server;
pub mod tools;

pub use protocol::{APP_RESOURCE_MIME, APP_RESOURCE_URI, McpServerConfig};
pub use server::{run_stdio_server, serve_stdio_loop};
