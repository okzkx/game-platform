import React, { useEffect, useState } from 'react';
import {
  DEFAULT_PREFERENCES,
  DEFAULT_UI_ZOOM,
  MAX_UI_ZOOM,
  MIN_UI_ZOOM,
  UI_ZOOM_PRESETS,
  UI_ZOOM_STEP,
  clampUiZoom,
  type GamePreferences,
  type SidebarSort,
  type ThemeId,
} from '../types';
import { IconFolder, IconSettings, IconX } from './Icons';

export type SettingsSection = 'all' | 'appearance' | 'gameplay' | 'window' | 'system';

interface SettingsPanelProps {
  prefs: GamePreferences;
  dataDir: string;
  version?: string;
  canZoomUi: boolean;
  canToggleTheme?: boolean;
  canControlWindow?: boolean;
  initialSection?: SettingsSection;
  onUpdatePrefs: (patch: Partial<GamePreferences>) => void;
  onOpenDataDir?: () => void;
  onOpenShortcuts?: () => void;
  onClose: () => void;
}

const SECTION_TABS: { id: SettingsSection; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'appearance', label: '外观与缩放' },
  { id: 'gameplay', label: '游玩与舞台' },
  { id: 'window', label: '窗口与托盘' },
  { id: 'system', label: '数据与快捷' },
];

const THEME_CARDS: {
  id: ThemeId;
  label: string;
  desc: string;
  topbar: string;
  canvas: string;
  rail: string;
  card: string;
  border: string;
  accent: string;
  text: string;
}[] = [
  {
    id: 'light',
    label: '暖纸浅色',
    desc: '暖米画布配象牙白浮卡',
    topbar: '#f2eccd',
    canvas: '#f8f4d8',
    rail: '#f4efd2',
    card: '#fcfcf3',
    border: '#ddd6b8',
    accent: '#1b568e',
    text: '#2c2a24',
  },
  {
    id: 'dark',
    label: '深色模式',
    desc: '低眩光炭黑工作台',
    topbar: '#16191f',
    canvas: '#121418',
    rail: '#16191f',
    card: '#1d2129',
    border: '#282d38',
    accent: '#6ea0ff',
    text: '#ebedf2',
  },
  {
    id: 'warm_beige',
    label: '米黄羊皮纸',
    desc: '温润纸面柔和对比',
    topbar: '#f2ead6',
    canvas: '#fbf8ee',
    rail: '#f5efe0',
    card: '#fdf9ed',
    border: '#e1d6b8',
    accent: '#1e6a9e',
    text: '#252017',
  },
];

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
  prefs,
  dataDir,
  version,
  canZoomUi,
  canToggleTheme = true,
  canControlWindow = true,
  initialSection = 'all',
  onUpdatePrefs,
  onOpenDataDir,
  onOpenShortcuts,
  onClose,
}) => {
  const [section, setSection] = useState<SettingsSection>(initialSection);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  const safeZoom = clampUiZoom(prefs.uiZoom);
  const zoomPercent = Math.round(safeZoom * 100);
  const volumePercent = Math.round(prefs.defaultVolume * 100);
  const show = (target: Exclude<SettingsSection, 'all'>) => section === 'all' || section === target;

  const handleResetDefaults = () => {
    onUpdatePrefs({
      theme: DEFAULT_PREFERENCES.theme,
      uiZoom: DEFAULT_PREFERENCES.uiZoom,
      sidebarWidth: DEFAULT_PREFERENCES.sidebarWidth,
      sidebarCollapsed: DEFAULT_PREFERENCES.sidebarCollapsed,
      sidebarSort: DEFAULT_PREFERENCES.sidebarSort,
      clickDirectPlay: DEFAULT_PREFERENCES.clickDirectPlay,
      autoPauseOnSwitch: DEFAULT_PREFERENCES.autoPauseOnSwitch,
      webglKeepaliveLimit: DEFAULT_PREFERENCES.webglKeepaliveLimit,
      defaultVolume: DEFAULT_PREFERENCES.defaultVolume,
      defaultMuted: DEFAULT_PREFERENCES.defaultMuted,
      showFpsOverlay: DEFAULT_PREFERENCES.showFpsOverlay,
      minimizeToTray: DEFAULT_PREFERENCES.minimizeToTray,
    });
    setConfirmReset(false);
  };

  return (
    <div className="gp-settings-backdrop" onClick={onClose}>
      <aside
        className="gp-settings-panel"
        role="dialog"
        aria-modal="true"
        aria-label="设置面板"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="gp-settings-head">
          <div className="gp-settings-title-wrap">
            <span className="gp-settings-title-icon">
              <IconSettings size={14} />
            </span>
            <div>
              <h3>设置面板</h3>
              <p>集中管理暖纸主题、原生缩放、Three.js 舞台与游玩偏好，修改即刻生效</p>
            </div>
          </div>
          <button
            type="button"
            className="gp-icon-btn"
            onClick={onClose}
            title="关闭设置面板 (ESC / Ctrl+,)"
            aria-label="关闭设置面板"
          >
            <IconX size={13} />
          </button>
        </div>

        <div className="gp-settings-tabs" role="tablist" aria-label="设置分类">
          {SECTION_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={section === tab.id}
              className={`gp-settings-tab ${section === tab.id ? 'is-active' : ''}`}
              onClick={() => setSection(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="gp-settings-body gp-scroll-col">
          {show('appearance') && (
            <section className="gp-settings-section" aria-label="外观与缩放">
              <div className="gp-settings-sec-head">
                <h4>外观与缩放</h4>
                <span>左侧工作区与运行中 3D 舞台实时联动</span>
              </div>

              <div className="gp-settings-card">
                <div className="gp-settings-subhead">
                  <span>界面主题</span>
                  <span className="gp-settings-hint">
                    {canToggleTheme
                      ? '暖纸 / 深色 / 羊皮纸三套色板'
                      : '内嵌模式自动同步宿主主题（暖纸 / 深色 / 羊皮纸）'}
                  </span>
                </div>
                <div className="gp-theme-card-grid" role="radiogroup" aria-label="界面主题">
                  {THEME_CARDS.map((card) => {
                    const active = prefs.theme === card.id;
                    return (
                      <button
                        key={card.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        disabled={!canToggleTheme}
                        className={`gp-theme-card ${active ? 'is-active' : ''}`}
                        onClick={() => canToggleTheme && onUpdatePrefs({ theme: card.id })}
                      >
                        <div
                          className="gp-theme-preview"
                          style={{ background: card.canvas, borderColor: card.border }}
                          aria-hidden="true"
                        >
                          <div
                            className="gp-theme-preview-top"
                            style={{ background: card.topbar, borderBottomColor: card.border }}
                          >
                            <span className="gp-theme-preview-dot" style={{ background: card.accent }} />
                            <span
                              className="gp-theme-preview-bar"
                              style={{ background: card.text, opacity: 0.32 }}
                            />
                          </div>
                          <div className="gp-theme-preview-body">
                            <div
                              className="gp-theme-preview-rail"
                              style={{ background: card.rail, borderRightColor: card.border }}
                            >
                              <span
                                className="gp-theme-preview-pill"
                                style={{ background: card.accent, opacity: 0.85 }}
                              />
                              <span className="gp-theme-preview-line" style={{ background: card.border }} />
                            </div>
                            <div className="gp-theme-preview-main">
                              <div
                                className="gp-theme-preview-card"
                                style={{ background: card.card, borderColor: card.border }}
                              >
                                <span
                                  className="gp-theme-preview-textline"
                                  style={{ background: card.text, opacity: 0.72, width: '68%' }}
                                />
                                <span
                                  className="gp-theme-preview-textline"
                                  style={{ background: card.text, opacity: 0.34, width: '90%' }}
                                />
                                <span
                                  className="gp-theme-preview-textline"
                                  style={{ background: card.accent, opacity: 0.82, width: '44%' }}
                                />
                              </div>
                            </div>
                          </div>
                        </div>
                        <div className="gp-theme-card-meta">
                          <strong>{card.label}</strong>
                          <span>{card.desc}</span>
                        </div>
                        {active && <span className="gp-theme-card-check">✓</span>}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="gp-settings-card">
                <div className="gp-settings-zoom-head">
                  <div>
                    <div className="gp-settings-label">原生界面缩放</div>
                    <div className="gp-settings-hint">
                      {canZoomUi
                        ? '基于 WebView2 原生缩放，字体锐利无模糊，支持 80%–150%'
                        : canToggleTheme
                          ? '当前为纯浏览器预览模式，打包桌面端后启用原生 WebView 缩放'
                          : '当前处于 MCP 内嵌模式，界面缩放由宿主平台（app-platform）统一控制'}
                    </div>
                  </div>
                  <span className={`gp-settings-zoom-badge gp-mono ${zoomPercent !== 100 ? 'is-custom' : ''}`}>
                    {zoomPercent}%
                  </span>
                </div>

                {canZoomUi && (
                  <>
                    <div className="gp-settings-zoom-bar" role="group" aria-label="原生界面缩放步进">
                      <button
                        type="button"
                        className="gp-btn gp-btn-sm"
                        disabled={safeZoom <= MIN_UI_ZOOM}
                        onClick={() => onUpdatePrefs({ uiZoom: clampUiZoom(safeZoom - UI_ZOOM_STEP) })}
                        aria-label="缩小界面"
                      >
                        − 缩小
                      </button>
                      <button
                        type="button"
                        className="gp-btn gp-btn-sm"
                        disabled={safeZoom >= MAX_UI_ZOOM}
                        onClick={() => onUpdatePrefs({ uiZoom: clampUiZoom(safeZoom + UI_ZOOM_STEP) })}
                        aria-label="放大界面"
                      >
                        + 放大
                      </button>
                      <button
                        type="button"
                        className="gp-btn gp-btn-sm gp-btn-subtle"
                        disabled={zoomPercent === 100}
                        onClick={() => onUpdatePrefs({ uiZoom: DEFAULT_UI_ZOOM })}
                        style={{ marginLeft: 'auto' }}
                      >
                        还原 100%
                      </button>
                    </div>

                    <div className="gp-zoom-preset-grid" role="radiogroup" aria-label="缩放预设比例">
                      {UI_ZOOM_PRESETS.map((preset) => {
                        const pct = Math.round(preset * 100);
                        const active = pct === zoomPercent;
                        return (
                          <button
                            key={pct}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            className={`gp-zoom-preset-btn gp-mono ${active ? 'is-active' : ''}`}
                            onClick={() => onUpdatePrefs({ uiZoom: preset })}
                          >
                            {pct}%
                          </button>
                        );
                      })}
                    </div>

                    <div className="gp-settings-hint">
                      快捷操作：<span className="gp-kbd">Ctrl + =</span> 放大、
                      <span className="gp-kbd">Ctrl + -</span> 缩小、
                      <span className="gp-kbd">Ctrl + 0</span> 还原，或按住 Ctrl 滚动滚轮。
                    </div>
                  </>
                )}
              </div>
            </section>
          )}

          {show('gameplay') && (
            <section className="gp-settings-section" aria-label="游玩与舞台">
              <div className="gp-settings-sec-head">
                <h4>游玩与 Three.js 舞台</h4>
                <span>控制游戏打开方式、音频默认音量与 WebGL 显存治理</span>
              </div>

              <div className="gp-settings-card">
                <label className="gp-settings-toggle-row">
                  <input
                    type="checkbox"
                    checked={prefs.clickDirectPlay}
                    onChange={(e) => onUpdatePrefs({ clickDirectPlay: e.target.checked })}
                  />
                  <div>
                    <div className="gp-settings-label">点击左侧游戏直接进入 3D 舞台</div>
                    <div className="gp-settings-hint">
                      默认关闭（先打开游戏档案与 README 介绍页，点击「立即开玩」再初始化 WebGL）
                    </div>
                  </div>
                </label>

                <div className="gp-settings-divider" />

                <label className="gp-settings-toggle-row">
                  <input
                    type="checkbox"
                    checked={prefs.autoPauseOnSwitch}
                    onChange={(e) => onUpdatePrefs({ autoPauseOnSwitch: e.target.checked })}
                  />
                  <div>
                    <div className="gp-settings-label">切走游戏或视图时自动暂停后台渲染</div>
                    <div className="gp-settings-hint">
                      强烈推荐开启：向后台保活的 Three.js 游戏发送 pause 信号，大幅节省 GPU 与电量
                    </div>
                  </div>
                </label>

                <div className="gp-settings-divider" />

                <label className="gp-settings-toggle-row">
                  <input
                    type="checkbox"
                    checked={prefs.showFpsOverlay}
                    onChange={(e) => onUpdatePrefs({ showFpsOverlay: e.target.checked })}
                  />
                  <div>
                    <div className="gp-settings-label">舞台控制条显示实时 FPS 与帧耗时</div>
                    <div className="gp-settings-hint">
                      实时呈现游戏帧率与 DrawCalls，便于自研 Three.js 小游戏性能调优
                    </div>
                  </div>
                </label>

                <div className="gp-settings-divider" />

                <div className="gp-settings-row">
                  <div className="gp-settings-row-text">
                    <label htmlFor="gp-setting-keepalive" className="gp-settings-label">
                      WebGL 后台保活上限（LRU）
                    </label>
                    <div className="gp-settings-hint">
                      超出上限自动卸载最久未玩实例释放显存（1–8，推荐 3）
                    </div>
                  </div>
                  <div className="gp-stepper-box">
                    <button
                      type="button"
                      className="gp-btn gp-btn-sm"
                      disabled={prefs.webglKeepaliveLimit <= 1}
                      onClick={() =>
                        onUpdatePrefs({
                          webglKeepaliveLimit: Math.max(1, prefs.webglKeepaliveLimit - 1),
                        })
                      }
                      aria-label="减少保活上限"
                    >
                      −
                    </button>
                    <input
                      id="gp-setting-keepalive"
                      type="number"
                      className="gp-input gp-mono"
                      style={{ width: 54, textAlign: 'center', padding: '4px 6px' }}
                      min={1}
                      max={8}
                      value={prefs.webglKeepaliveLimit}
                      onChange={(e) =>
                        onUpdatePrefs({
                          webglKeepaliveLimit: Math.max(
                            1,
                            Math.min(8, Number(e.target.value) || 3),
                          ),
                        })
                      }
                    />
                    <button
                      type="button"
                      className="gp-btn gp-btn-sm"
                      disabled={prefs.webglKeepaliveLimit >= 8}
                      onClick={() =>
                        onUpdatePrefs({
                          webglKeepaliveLimit: Math.min(8, prefs.webglKeepaliveLimit + 1),
                        })
                      }
                      aria-label="增加保活上限"
                    >
                      +
                    </button>
                  </div>
                </div>

                <div className="gp-settings-divider" />

                <div className="gp-field">
                  <div className="gp-settings-subhead">
                    <label htmlFor="gp-setting-volume">默认游戏音量</label>
                    <span className="gp-mono">{prefs.defaultMuted ? '已静音' : `${volumePercent}%`}</span>
                  </div>
                  <input
                    id="gp-setting-volume"
                    type="range"
                    min={0}
                    max={100}
                    value={volumePercent}
                    onChange={(e) =>
                      onUpdatePrefs({
                        defaultVolume: Number(e.target.value) / 100,
                        defaultMuted: Number(e.target.value) === 0,
                      })
                    }
                  />
                </div>
              </div>
            </section>
          )}

          {show('window') && (
            <section className="gp-settings-section" aria-label="窗口与托盘">
              <div className="gp-settings-sec-head">
                <h4>窗口、布局与托盘</h4>
                <span>管理左侧游戏栏宽度、排序与系统托盘行为</span>
              </div>

              <div className="gp-settings-card">
                <div className="gp-settings-row">
                  <div className="gp-settings-row-text">
                    <div className="gp-settings-label">左侧游戏监控栏</div>
                    <div className="gp-settings-hint">
                      当前宽度 <span className="gp-mono">{Math.round(prefs.sidebarWidth)} px</span>，可拖拽分割线或按 Ctrl+B 折叠
                    </div>
                  </div>
                  <div style={{ display: 'inline-flex', gap: 6, flexShrink: 0 }}>
                    <button
                      type="button"
                      className="gp-btn gp-btn-sm"
                      onClick={() => onUpdatePrefs({ sidebarCollapsed: !prefs.sidebarCollapsed })}
                    >
                      {prefs.sidebarCollapsed ? '展开侧栏' : '收起侧栏'}
                    </button>
                    <button
                      type="button"
                      className="gp-btn gp-btn-sm gp-btn-subtle"
                      disabled={
                        !prefs.sidebarCollapsed &&
                        Math.round(prefs.sidebarWidth) === DEFAULT_PREFERENCES.sidebarWidth
                      }
                      onClick={() =>
                        onUpdatePrefs({
                          sidebarCollapsed: false,
                          sidebarWidth: DEFAULT_PREFERENCES.sidebarWidth,
                        })
                      }
                    >
                      重置宽度
                    </button>
                  </div>
                </div>

                <div className="gp-settings-divider" />

                <div className="gp-field">
                  <label htmlFor="gp-setting-sidebar-sort">左侧游戏默认排序</label>
                  <select
                    id="gp-setting-sidebar-sort"
                    className="gp-select"
                    value={prefs.sidebarSort}
                    onChange={(e) => onUpdatePrefs({ sidebarSort: e.target.value as SidebarSort })}
                  >
                    <option value="default">默认排序（置顶优先 + 添加顺序）</option>
                    <option value="active_first">运行优先（活跃/保活游戏排最前）</option>
                    <option value="recent">最近游玩（按最后游玩时间倒序）</option>
                    <option value="play_time">游玩时长（累计时长降序）</option>
                    <option value="name_asc">名称 A-Z</option>
                  </select>
                </div>

                {canControlWindow && (
                  <>
                    <div className="gp-settings-divider" />

                    <label className="gp-settings-toggle-row">
                      <input
                        type="checkbox"
                        checked={prefs.minimizeToTray}
                        onChange={(e) => onUpdatePrefs({ minimizeToTray: e.target.checked })}
                      />
                      <div>
                        <div className="gp-settings-label">关闭按钮最小化到系统托盘常驻</div>
                        <div className="gp-settings-hint">
                          开启后点右上角关闭键隐入系统托盘，右键托盘图标可一键恢复或彻底退出
                        </div>
                      </div>
                    </label>
                  </>
                )}
              </div>
            </section>
          )}

          {show('system') && (
            <section className="gp-settings-section" aria-label="数据与快捷">
              <div className="gp-settings-sec-head">
                <h4>私有数据与快捷工具</h4>
                <span>零侵入隔离 · 版本 {version ? `v${version}` : 'v0.1.0'}</span>
              </div>

              <div className="gp-settings-card">
                <div className="gp-field">
                  <div className="gp-settings-subhead">
                    <label>私有状态隔离目录</label>
                    {onOpenDataDir && dataDir && (
                      <button type="button" className="gp-btn gp-btn-sm" onClick={onOpenDataDir}>
                        <IconFolder size={12} />
                        <span>打开目录</span>
                      </button>
                    )}
                  </div>
                  <div className="gp-settings-path-box gp-mono">
                    {dataDir || '%LOCALAPPDATA%\\game-platform'}
                  </div>
                  <span className="gp-settings-hint">
                    游戏清册、独立存档、高分榜与截图画廊统一保存在此目录，绝不向外部导入的游戏文件夹写入文件。
                  </span>
                </div>

                {onOpenShortcuts && (
                  <>
                    <div className="gp-settings-divider" />
                    <div className="gp-settings-row">
                      <div className="gp-settings-row-text">
                        <div className="gp-settings-label">快捷键速查表</div>
                        <div className="gp-settings-hint">
                          查看全局检索、视图切换、缩放、全屏与设置面板全部快捷键
                        </div>
                      </div>
                      <button type="button" className="gp-btn gp-btn-sm" onClick={onOpenShortcuts}>
                        查看 Ctrl+/
                      </button>
                    </div>
                  </>
                )}

                <div className="gp-settings-divider" />

                <div className="gp-settings-row">
                  <div className="gp-settings-row-text">
                    <div className="gp-settings-label">恢复默认外观与偏好</div>
                    <div className="gp-settings-hint">
                      仅重置主题、缩放与游玩偏好，绝不删除任何游戏清册、存档与高分记录
                    </div>
                  </div>
                  {confirmReset ? (
                    <div style={{ display: 'inline-flex', gap: 6, flexShrink: 0 }}>
                      <button
                        type="button"
                        className="gp-btn gp-btn-sm gp-btn-danger"
                        onClick={handleResetDefaults}
                      >
                        确认恢复默认
                      </button>
                      <button
                        type="button"
                        className="gp-btn gp-btn-sm"
                        onClick={() => setConfirmReset(false)}
                      >
                        取消
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="gp-btn gp-btn-sm"
                      onClick={() => setConfirmReset(true)}
                    >
                      恢复默认
                    </button>
                  )}
                </div>
              </div>
            </section>
          )}
        </div>

        <div className="gp-settings-foot">
          <span className="gp-settings-hint">
            所有配置自动原子保存 · <span className="gp-kbd">Ctrl + ,</span> 随时开关
          </span>
          <button type="button" className="gp-btn gp-btn-subtle gp-btn-sm" onClick={onClose}>
            完成 Esc
          </button>
        </div>
      </aside>
    </div>
  );
};
