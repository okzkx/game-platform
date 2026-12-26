//! 命令行参数解析与基础自检报告（支持 `--state-dir` 测试隔离、`--games-dir` 资产目录覆盖、`--version`、`--self-check`、`--open-settings` 与 `--play=<id>`）。

use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct CliOptions {
    pub state_dir: Option<PathBuf>,
    pub games_dir: Option<PathBuf>,
    pub plugin_root: Option<PathBuf>,
    pub app_html: Option<PathBuf>,
    pub show_version: bool,
    pub self_check: bool,
    pub open_settings: bool,
    pub auto_play_game_id: Option<String>,
    pub initial_view: Option<String>,
}

impl CliOptions {
    pub fn parse_from<I, S>(args: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: AsRef<str>,
    {
        let mut opts = Self::default();
        let mut iter = args.into_iter().skip(1);
        while let Some(arg) = iter.next() {
            let s = arg.as_ref();
            if s == "--version" || s == "-V" {
                opts.show_version = true;
            } else if s == "--self-check" {
                opts.self_check = true;
            } else if s == "--open-settings" {
                opts.open_settings = true;
            } else if let Some(val) = s
                .strip_prefix("--state-dir=")
                .or_else(|| s.strip_prefix("--data-dir="))
                .or_else(|| s.strip_prefix("--data_dir="))
            {
                if !val.trim().is_empty() {
                    opts.state_dir = Some(PathBuf::from(val.trim()));
                }
            } else if (s == "--state-dir" || s == "--data-dir" || s == "--data_dir")
                && let Some(next) = iter.next()
            {
                let v = next.as_ref().trim();
                if !v.is_empty() {
                    opts.state_dir = Some(PathBuf::from(v));
                }
            } else if let Some(val) = s.strip_prefix("--games-dir=") {
                if !val.trim().is_empty() {
                    opts.games_dir = Some(PathBuf::from(val.trim()));
                }
            } else if s == "--games-dir"
                && let Some(next) = iter.next()
            {
                let v = next.as_ref().trim();
                if !v.is_empty() {
                    opts.games_dir = Some(PathBuf::from(v));
                }
            } else if let Some(val) = s.strip_prefix("--plugin-root=") {
                if !val.trim().is_empty() {
                    opts.plugin_root = Some(PathBuf::from(val.trim()));
                }
            } else if s == "--plugin-root"
                && let Some(next) = iter.next()
            {
                let v = next.as_ref().trim();
                if !v.is_empty() {
                    opts.plugin_root = Some(PathBuf::from(v));
                }
            } else if let Some(val) = s.strip_prefix("--app-html=") {
                if !val.trim().is_empty() {
                    opts.app_html = Some(PathBuf::from(val.trim()));
                }
            } else if s == "--app-html"
                && let Some(next) = iter.next()
            {
                let v = next.as_ref().trim();
                if !v.is_empty() {
                    opts.app_html = Some(PathBuf::from(v));
                }
            } else if let Some(val) = s.strip_prefix("--play=") {
                if !val.trim().is_empty() {
                    opts.auto_play_game_id = Some(val.trim().to_string());
                }
            } else if let Some(val) = s.strip_prefix("--view=")
                && !val.trim().is_empty()
            {
                opts.initial_view = Some(val.trim().to_string());
            }
        }
        opts
    }
}

/// 在 Windows `windows_subsystem = "windows"` 模式下，命令行参数模式临时附着父控制台以便输出文字。
pub fn attach_parent_console_if_needed() {
    #[cfg(target_os = "windows")]
    {
        use windows::Win32::System::Console::{ATTACH_PARENT_PROCESS, AttachConsole};
        unsafe {
            let _ = AttachConsole(ATTACH_PARENT_PROCESS);
        }
    }
}

pub fn resolve_data_dir(override_dir: Option<&Path>) -> Option<PathBuf> {
    if let Some(dir) = override_dir {
        return Some(dir.to_path_buf());
    }
    dirs::data_local_dir().map(|d| d.join("game-platform"))
}

pub fn format_self_check_report(opts: &CliOptions, data_dir: Option<&Path>) -> String {
    let games_dir = crate::runtime::embedded::resolve_builtin_games_dir(
        opts.games_dir.as_deref(),
        opts.plugin_root.as_deref(),
    );
    format!(
        "game-platform · 游戏创意中心 v{}\nstate_dir: {}\noverride: {}\ngames_dir: {}\nstatus: ok",
        env!("CARGO_PKG_VERSION"),
        data_dir
            .map(|p| p.display().to_string())
            .unwrap_or_else(|| "<unresolved>".to_string()),
        opts.state_dir
            .as_ref()
            .map(|p| p.display().to_string())
            .unwrap_or_else(|| "<default>".to_string()),
        games_dir
            .as_ref()
            .map(|p| p.display().to_string())
            .unwrap_or_else(|| "<unresolved>".to_string()),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_cli_flags_and_options() {
        let opts = CliOptions::parse_from([
            "game-platform.exe",
            "--state-dir",
            r"C:\Temp\gp-test",
            "--games-dir",
            r"C:\Temp\gp-games",
            "--self-check",
            "--play=neon-orbit-runner",
            "--view=hall",
        ]);
        assert_eq!(opts.state_dir, Some(PathBuf::from(r"C:\Temp\gp-test")));
        assert_eq!(opts.games_dir, Some(PathBuf::from(r"C:\Temp\gp-games")));
        assert!(opts.self_check);
        assert_eq!(opts.auto_play_game_id.as_deref(), Some("neon-orbit-runner"));
        assert_eq!(opts.initial_view.as_deref(), Some("hall"));
        assert!(!opts.show_version);
    }
}
