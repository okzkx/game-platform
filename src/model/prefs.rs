//! 用户界面偏好、主题、原生缩放、游玩体验与多屏安全窗口边界模型。

use serde::{Deserialize, Serialize};

pub const MIN_UI_ZOOM: f64 = 0.8;
pub const MAX_UI_ZOOM: f64 = 1.5;
pub const DEFAULT_UI_ZOOM: f64 = 1.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum ThemeId {
    #[default]
    Light,
    Dark,
    WarmBeige,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum MainView {
    #[default]
    Workbench,
    /// 历史独立设计视图枚举，保留以 100% 兼容旧版 `preferences.json` 与 CLI/MCP 入参，加载时自动映射至单项目工作台的 `prompts` 页签。
    Design,
    Manage,
    Hall,
    Monitor,
    /// AI 游戏提示词开发规范与实战经验沉淀专页。
    PromptGuide,
}

/// 单项目工作台内部五页全生命周期流程页签。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum ProjectTab {
    Idea,
    Prompts,
    #[default]
    Dev,
    Play,
    Records,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum SidebarFilter {
    #[default]
    All,
    Active,
    Favorite,
    Builtin,
    Local,
    WebUrl,
    DesignOnly,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum SidebarSort {
    #[default]
    Default,
    ActiveFirst,
    Recent,
    PlayTime,
    NameAsc,
}

/// 平台偏好设置（`preferences.json`，带 `default` 保证向前平滑兼容）。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct GamePreferences {
    pub theme: ThemeId,
    pub ui_zoom: f64,
    pub sidebar_width: f32,
    pub sidebar_collapsed: bool,
    pub window_x: Option<f32>,
    pub window_y: Option<f32>,
    pub window_width: f32,
    pub window_height: f32,
    pub maximized: bool,
    pub active_view: MainView,
    /// 单项目五页工作台当前停留的流程页签（`idea | prompts | dev | play | records`）
    pub active_project_tab: ProjectTab,
    pub selected_game_id: Option<String>,
    pub sidebar_filter: SidebarFilter,
    pub sidebar_sort: SidebarSort,
    /// 点击左侧游戏是否直接进入 3D 舞台（默认 false：先看 README 档案介绍页，点按钮开玩）
    pub click_direct_play: bool,
    /// 切换其他游戏或视图时是否自动暂停后台游戏循环省 GPU/CPU
    pub auto_pause_on_switch: bool,
    /// 右侧 WebGL 隐藏保活实例 LRU 上限（1..=8，默认 3）
    pub webgl_keepalive_limit: usize,
    /// 游戏默认主音量（0.0..=1.0）
    pub default_volume: f32,
    /// 游戏默认静音
    pub default_muted: bool,
    /// 舞台控制条默认显示实时 FPS/帧耗时
    pub show_fps_overlay: bool,
    /// 关闭按钮最小化到托盘常驻
    pub minimize_to_tray: bool,
}

impl Default for GamePreferences {
    fn default() -> Self {
        Self {
            theme: ThemeId::Light,
            ui_zoom: DEFAULT_UI_ZOOM,
            sidebar_width: 292.0,
            sidebar_collapsed: false,
            window_x: None,
            window_y: None,
            window_width: 1320.0,
            window_height: 840.0,
            maximized: false,
            active_view: MainView::Workbench,
            active_project_tab: ProjectTab::Dev,
            selected_game_id: None,
            sidebar_filter: SidebarFilter::All,
            sidebar_sort: SidebarSort::Default,
            click_direct_play: false,
            auto_pause_on_switch: true,
            webgl_keepalive_limit: 3,
            default_volume: 0.75,
            default_muted: false,
            show_fps_overlay: true,
            minimize_to_tray: false,
        }
    }
}

/// 将缩放比例钳位到 80%–150% 并保留两位小数，非法 NaN/Inf 自动回退 1.0。
pub fn clamp_ui_zoom(zoom: f64) -> f64 {
    if !zoom.is_finite() {
        return DEFAULT_UI_ZOOM;
    }
    ((zoom.clamp(MIN_UI_ZOOM, MAX_UI_ZOOM)) * 100.0).round() / 100.0
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct DisplayRect {
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SafeWindowBounds {
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
}

/// 校正多屏拔插后的窗口坐标与尺寸，确保窗口始终落在可见显示器内。
pub fn sanitize_window_bounds(
    prefs: &GamePreferences,
    displays: &[DisplayRect],
) -> SafeWindowBounds {
    let default_w = prefs.window_width.clamp(880.0, 2560.0);
    let default_h = prefs.window_height.clamp(560.0, 1600.0);

    let Some(primary) = displays.first().copied() else {
        return SafeWindowBounds {
            x: prefs.window_x.unwrap_or(100.0).max(0.0),
            y: prefs.window_y.unwrap_or(80.0).max(0.0),
            width: default_w,
            height: default_h,
        };
    };

    let width = default_w.min(primary.width.max(880.0));
    let height = default_h.min(primary.height.max(560.0));

    if let (Some(sx), Some(sy)) = (prefs.window_x, prefs.window_y) {
        let on_some_display = displays.iter().any(|d| {
            let overlap_x = (sx + width).min(d.x + d.width) - sx.max(d.x);
            let overlap_y = (sy + height).min(d.y + d.height) - sy.max(d.y);
            overlap_x >= 160.0 && overlap_y >= 120.0
        });
        if on_some_display {
            return SafeWindowBounds {
                x: sx,
                y: sy,
                width,
                height,
            };
        }
    }

    SafeWindowBounds {
        x: primary.x + ((primary.width - width) * 0.5).max(0.0),
        y: primary.y + ((primary.height - height) * 0.5).max(0.0),
        width,
        height,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clamps_zoom_and_defaults_safely() {
        assert_eq!(clamp_ui_zoom(0.5), 0.8);
        assert_eq!(clamp_ui_zoom(1.30001), 1.3);
        assert_eq!(clamp_ui_zoom(2.5), 1.5);
        assert_eq!(clamp_ui_zoom(f64::NAN), 1.0);
        let prefs = GamePreferences::default();
        assert_eq!(prefs.theme, ThemeId::Light);
        assert_eq!(prefs.webgl_keepalive_limit, 3);
        assert!(!prefs.click_direct_play);
        assert!(prefs.auto_pause_on_switch);
    }

    #[test]
    fn centers_window_when_saved_coords_offscreen() {
        let prefs = GamePreferences {
            window_x: Some(5000.0),
            window_y: Some(3000.0),
            window_width: 1200.0,
            window_height: 800.0,
            ..Default::default()
        };
        let displays = [DisplayRect {
            x: 0.0,
            y: 0.0,
            width: 1920.0,
            height: 1080.0,
        }];
        let safe = sanitize_window_bounds(&prefs, &displays);
        assert_eq!(safe.width, 1200.0);
        assert_eq!(safe.height, 800.0);
        assert!((safe.x - 360.0).abs() < 1.0);
        assert!((safe.y - 140.0).abs() < 1.0);
    }
}
