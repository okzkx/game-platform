#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use game_platform::cli::{
    CliOptions, attach_parent_console_if_needed, format_self_check_report, resolve_data_dir,
};
use game_platform::logging::{LogLevel, init_logging};

fn main() {
    let opts = CliOptions::parse_from(std::env::args());
    let data_dir = resolve_data_dir(opts.state_dir.as_deref());

    if opts.show_version {
        attach_parent_console_if_needed();
        println!("game-platform {}", env!("CARGO_PKG_VERSION"));
        return;
    }
    if opts.self_check {
        attach_parent_console_if_needed();
        println!("{}", format_self_check_report(&opts, data_dir.as_deref()));
        return;
    }

    init_logging(data_dir.as_deref(), LogLevel::Info);
    game_platform_desktop_lib::run(opts);
}
