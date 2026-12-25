//! `game-platform-mcp.exe` 纯 Rust 无头 SEP-1865 MCP Server 独立入口（零 Tauri / WebView 依赖）。

use game_platform::cli::{CliOptions, format_self_check_report, resolve_data_dir};
use game_platform::mcp::run_stdio_server;

fn main() {
    let opts = CliOptions::parse_from(std::env::args());

    if opts.show_version {
        println!(
            "game-platform-mcp · 游戏创意中心 MCP 服务端 v{}",
            env!("CARGO_PKG_VERSION")
        );
        return;
    }

    if opts.self_check {
        let dir = resolve_data_dir(opts.state_dir.as_deref());
        println!("{}", format_self_check_report(&opts, dir.as_deref()));
        return;
    }

    if let Err(err) = run_stdio_server(&opts) {
        eprintln!("[game-platform-mcp] 启动或运行异常：{err:#}");
        std::process::exit(1);
    }
}
