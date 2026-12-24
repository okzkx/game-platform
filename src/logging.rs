//! 轻量级应用内部运行日志记录器（落盘至私有数据目录 `logs/game-platform.log`）。

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

use chrono::Local;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum LogLevel {
    Debug,
    Info,
    Warn,
    Error,
}

impl LogLevel {
    fn as_str(self) -> &'static str {
        match self {
            Self::Debug => "DEBUG",
            Self::Info => "INFO",
            Self::Warn => "WARN",
            Self::Error => "ERROR",
        }
    }
}

struct LoggerState {
    min_level: LogLevel,
    file_path: Option<PathBuf>,
}

static LOGGER: OnceLock<Mutex<LoggerState>> = OnceLock::new();

fn state() -> &'static Mutex<LoggerState> {
    LOGGER.get_or_init(|| {
        Mutex::new(LoggerState {
            min_level: LogLevel::Info,
            file_path: None,
        })
    })
}

pub fn init_logging(data_dir: Option<&Path>, min_level: LogLevel) {
    let file_path = data_dir.and_then(|dir| {
        let logs_dir = dir.join("logs");
        fs::create_dir_all(&logs_dir).ok()?;
        Some(logs_dir.join("game-platform.log"))
    });
    if let Ok(mut guard) = state().lock() {
        guard.min_level = min_level;
        guard.file_path = file_path;
    }
}

pub fn log(level: LogLevel, module: &str, msg: impl AsRef<str>) {
    let guard = match state().lock() {
        Ok(g) => g,
        Err(_) => return,
    };
    if level < guard.min_level {
        return;
    }
    let line = format!(
        "[{}][{}][{}] {}\n",
        Local::now().format("%Y-%m-%d %H:%M:%S"),
        level.as_str(),
        module,
        msg.as_ref()
    );
    if let Some(ref path) = guard.file_path
        && let Ok(mut f) = OpenOptions::new().create(true).append(true).open(path)
    {
        let _ = f.write_all(line.as_bytes());
    }
}

pub fn info(module: &str, msg: impl AsRef<str>) {
    log(LogLevel::Info, module, msg);
}

pub fn warn(module: &str, msg: impl AsRef<str>) {
    log(LogLevel::Warn, module, msg);
}

pub fn error(module: &str, msg: impl AsRef<str>) {
    log(LogLevel::Error, module, msg);
}
