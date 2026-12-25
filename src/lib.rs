//! `game-platform` 纯 Rust 核心业务库（严禁引入 `tauri::*` 依赖）。

pub mod cli;
pub mod detector;
pub mod logging;
pub mod mcp;
pub mod model;
pub mod runtime;
pub mod service;
pub mod storage;
