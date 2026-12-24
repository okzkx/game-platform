import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { GameSidebar } from './components/GameSidebar';
import { IconCube, IconGamepad, IconPlus } from './components/Icons';
import { SettingsPanel, type SettingsSection } from './components/SettingsPanel';
import { StatusBar } from './components/StatusBar';
import { TopBar } from './components/TopBar';
import { defaultHostBridge } from './host/tauriHostBridge';
import type { HostBridge } from './host/types';
import { defaultTransport, type GamePlatformTransport } from './transport';
import {
  DEFAULT_PREFERENCES,
  DEFAULT_UI_ZOOM,
  UI_ZOOM_STEP,
  clampUiZoom,
  formatPlayDuration,
  formatScore,
  sourceKindLabel,
  type ActiveGameInstance,
  type GameEntry,
  type GamePreferences,
  type GameRegistryData,
  type MainView,
} from './types';

interface AppProps {
  transport?: GamePlatformTransport;
  hostBridge?: HostBridge;
}

export const App: React.FC<AppProps> = ({
  transport = defaultTransport,
  hostBridge = defaultHostBridge,
}) => {
  const [registry, setRegistry] = useState<GameRegistryData>({
    version: 1,
    categories: [],
    games: [],
    collections: [],
  });
  const [prefs, setPrefs] = useState<GamePreferences>(DEFAULT_PREFERENCES);
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  const [version, setVersion] = useState('0.1.0');
  const [dataDir, setDataDir] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [windowMaximized, setWindowMaximized] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('all');
  const [activeInstances] = useState<Record<string, ActiveGameInstance>>({});
  const [toast, setToast] = useState<{ msg: string; tone: 'info' | 'ok' | 'error' } | null>(null);

  const notify = useCallback((msg: string, tone: 'info' | 'ok' | 'error' = 'info') => {
    setToast({ msg, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(t);
  }, [toast]);

  const bootstrap = useCallback(async () => {
    setRefreshing(true);
    try {
      const payload = await transport.bootstrap();
      setRegistry(payload.registry);
      setDataDir(payload.dataDir);
      setVersion(payload.version);
      setPrefs(payload.preferences);
      setPrefsLoaded(true);
      if (payload.openSettingsOnBoot) {
        setSettingsSection('all');
        setSettingsOpen(true);
      }
      if (payload.recoveredFromBackup) {
        notify('检测到清册损坏，已自动从 .bak 备份自愈恢复', 'info');
      }
    } catch (e) {
      notify(`加载平台数据失败：${e instanceof Error ? e.message : String(e)}`, 'error');
    } finally {
      setRefreshing(false);
    }
  }, [transport, notify]);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    document.documentElement.dataset.theme = prefs.theme;
    document.documentElement.style.colorScheme = prefs.theme === 'dark' ? 'dark' : 'light';
  }, [prefs.theme]);

  // 严格门控在 prefsLoaded 后同步原生缩放，杜绝启动阶段闪回 100%
  useEffect(() => {
    if (!prefsLoaded || !hostBridge.canZoomUi) return;
    void hostBridge.setUiZoom(clampUiZoom(prefs.uiZoom));
  }, [prefsLoaded, prefs.uiZoom, hostBridge]);

  useEffect(() => {
    if (!hostBridge.canControlWindow) return;
    return hostBridge.subscribeWindowMaximized(setWindowMaximized);
  }, [hostBridge]);

  const updatePrefs = useCallback(
    (patch: Partial<GamePreferences>) => {
      setPrefs((prev) => {
        const next: GamePreferences = {
          ...prev,
          ...patch,
          uiZoom: clampUiZoom(patch.uiZoom ?? prev.uiZoom),
        };
        void transport.savePreferences(next).catch(() => {});
        return next;
      });
    },
    [transport],
  );

  // 全局基础快捷键（Ctrl+, 设置 / Ctrl+B 侧栏 / Ctrl+1-3 视图 / Ctrl+=-0 与 Ctrl+滚轮缩放 / Esc 关闭弹窗）
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && settingsOpen) {
        e.preventDefault();
        setSettingsOpen(false);
        return;
      }

      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;

      if (e.key === ',') {
        e.preventDefault();
        setSettingsOpen((v) => !v);
        return;
      }
      if (e.key.toLowerCase() === 'b' && !e.shiftKey) {
        e.preventDefault();
        updatePrefs({ sidebarCollapsed: !prefs.sidebarCollapsed });
        return;
      }
      if (e.key === '1') {
        e.preventDefault();
        updatePrefs({ activeView: 'workbench' });
        return;
      }
      if (e.key === '2') {
        e.preventDefault();
        updatePrefs({ activeView: 'hall' });
        return;
      }
      if (e.key === '3') {
        e.preventDefault();
        updatePrefs({ activeView: 'monitor' });
        return;
      }

      if (hostBridge.canZoomUi) {
        if (e.key === '=' || e.key === '+' || e.code === 'NumpadAdd') {
          e.preventDefault();
          updatePrefs({ uiZoom: clampUiZoom(prefs.uiZoom + UI_ZOOM_STEP) });
        } else if (e.key === '-' || e.code === 'NumpadSubtract') {
          e.preventDefault();
          updatePrefs({ uiZoom: clampUiZoom(prefs.uiZoom - UI_ZOOM_STEP) });
        } else if (e.key === '0' || e.code === 'Numpad0') {
          e.preventDefault();
          updatePrefs({ uiZoom: DEFAULT_UI_ZOOM });
        }
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey) || !hostBridge.canZoomUi) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? UI_ZOOM_STEP : -UI_ZOOM_STEP;
      updatePrefs({ uiZoom: clampUiZoom(prefs.uiZoom + delta) });
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('wheel', onWheel);
    };
  }, [settingsOpen, prefs.sidebarCollapsed, prefs.uiZoom, hostBridge.canZoomUi, updatePrefs]);

  const selectedGame: GameEntry | null = useMemo(() => {
    if (prefs.activeView === 'manage') return null;
    return registry.games.find((g) => g.id === prefs.selectedGameId) ?? null;
  }, [registry.games, prefs.selectedGameId, prefs.activeView]);

  const stats = useMemo(() => {
    let playingCount = 0;
    let pausedCount = 0;
    for (const inst of Object.values(activeInstances)) {
      if (inst.status === 'playing') playingCount += 1;
      else pausedCount += 1;
    }
    const totalPlaySeconds = registry.games.reduce((acc, g) => acc + g.totalPlaySeconds, 0);
    return { playingCount, pausedCount, totalPlaySeconds };
  }, [activeInstances, registry.games]);

  const handleSelectView = (view: MainView) => {
    updatePrefs({ activeView: view });
  };

  const handleSelectManage = () => {
    updatePrefs({ activeView: 'manage', selectedGameId: null });
  };

  const handleSelectGame = (gameId: string) => {
    updatePrefs({ activeView: 'workbench', selectedGameId: gameId });
  };

  const handleTogglePin = async (gameId: string) => {
    const next = await transport.togglePin(gameId);
    setRegistry(next);
  };

  const handleToggleFavorite = async (gameId: string) => {
    const next = await transport.toggleFavorite(gameId);
    setRegistry(next);
  };

  const openSettings = (sec: SettingsSection = 'all') => {
    setSettingsSection(sec);
    setSettingsOpen(true);
  };

  return (
    <div className="gp-root" data-theme={prefs.theme}>
      <TopBar
        sidebarCollapsed={prefs.sidebarCollapsed}
        activeGame={selectedGame}
        activeView={prefs.activeView}
        refreshing={refreshing}
        settingsOpen={settingsOpen}
        showWindowControls={hostBridge.canControlWindow}
        windowMaximized={windowMaximized}
        onToggleSidebar={() => updatePrefs({ sidebarCollapsed: !prefs.sidebarCollapsed })}
        onSelectView={handleSelectView}
        onRefresh={() => void bootstrap()}
        onOpenAddModal={() => notify('导入游戏弹窗将在步骤 2.2 接通', 'info')}
        onToggleSettings={() => {
          setSettingsSection('all');
          setSettingsOpen((v) => !v);
        }}
        onMinimizeWindow={() => void hostBridge.minimizeWindow()}
        onToggleMaximizeWindow={() => void hostBridge.toggleMaximizeWindow()}
        onCloseWindow={() => void hostBridge.closeWindow()}
      />

      <div className="gp-body">
        {!prefs.sidebarCollapsed && (
          <GameSidebar
            width={prefs.sidebarWidth}
            games={registry.games}
            selectedGameId={prefs.selectedGameId ?? null}
            manageActive={prefs.activeView === 'manage'}
            filter={prefs.sidebarFilter}
            sort={prefs.sidebarSort}
            activeInstances={activeInstances}
            onResizeWidth={(w) => setPrefs((p) => ({ ...p, sidebarWidth: w }))}
            onResizeCommit={(w) => updatePrefs({ sidebarWidth: w })}
            onChangeFilter={(sidebarFilter) => updatePrefs({ sidebarFilter })}
            onChangeSort={(sidebarSort) => updatePrefs({ sidebarSort })}
            onSelectManage={handleSelectManage}
            onSelectGame={handleSelectGame}
            onTogglePin={(id) => void handleTogglePin(id)}
            onToggleFavorite={(id) => void handleToggleFavorite(id)}
            onOpenAddModal={() => notify('导入游戏弹窗将在步骤 2.2 接通', 'info')}
          />
        )}

        <main className="gp-main">
          <div className="gp-pane-scroll gp-scroll-col">
            <section className="gp-hero-card">
              <div className="gp-hero-top">
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                    <span className="gp-pill is-accent">
                      <IconCube size={11} />
                      <span>Three.js 纯 Web 聚合</span>
                    </span>
                    <span className="gp-pill">游戏创意中心</span>
                  </div>
                  <h1 className="gp-hero-title">
                    {selectedGame
                      ? selectedGame.name
                      : prefs.activeView === 'hall'
                        ? '游戏大厅 · 发现与收藏'
                        : prefs.activeView === 'monitor'
                          ? '运行与战绩 · 实时控制塔'
                          : prefs.activeView === 'manage'
                            ? '游戏库管理中心'
                            : 'game-platform · 游戏创意中心'}
                  </h1>
                  <p className="gp-hero-sub">
                    {selectedGame
                      ? `${selectedGame.subtitle || selectedGame.description} · 来源：${sourceKindLabel(selectedGame.sourceKind)} · 最高分：${formatScore(selectedGame.bestScore)}`
                      : '基于 Tauri v2 + 纯 Rust 核心打造的纯 Web（Three.js）小游戏桌面聚合平台。支持离线 3D 小游戏即开即玩、本地目录/单文件 HTML 与开发服 URL 聚合、独立存档排行及多实例保活秒切。'}
                  </p>
                </div>
                <button
                  type="button"
                  className="gp-btn gp-btn-primary"
                  onClick={() => notify('导入游戏弹窗将在步骤 2.2 接通', 'info')}
                >
                  <IconPlus size={12} />
                  <span>导入 Three.js 游戏</span>
                </button>
              </div>

              <div className="gp-kpi-grid">
                <div className="gp-kpi-card">
                  <span className="gp-kpi-label">已收录纯 Web 游戏</span>
                  <strong className="gp-kpi-value gp-mono">{registry.games.length}</strong>
                </div>
                <div className="gp-kpi-card">
                  <span className="gp-kpi-label">当前运行 / 后台保活</span>
                  <strong className="gp-kpi-value gp-mono">
                    {stats.playingCount} / {stats.pausedCount}
                  </strong>
                </div>
                <div className="gp-kpi-card">
                  <span className="gp-kpi-label">累计游玩时长</span>
                  <strong className="gp-kpi-value gp-mono">
                    {formatPlayDuration(stats.totalPlaySeconds)}
                  </strong>
                </div>
                <div className="gp-kpi-card">
                  <span className="gp-kpi-label">当前视图</span>
                  <strong className="gp-kpi-value" style={{ fontSize: 15, paddingTop: 4 }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <IconGamepad size={14} />
                      <span>
                        {prefs.activeView === 'workbench'
                          ? '游玩工作台'
                          : prefs.activeView === 'hall'
                            ? '游戏大厅'
                            : prefs.activeView === 'monitor'
                              ? '运行与战绩'
                              : '游戏库管理'}
                      </span>
                    </span>
                  </strong>
                </div>
              </div>
            </section>
          </div>
        </main>
      </div>

      <StatusBar
        totalGames={registry.games.length}
        playingCount={stats.playingCount}
        pausedCount={stats.pausedCount}
        totalPlaySeconds={stats.totalPlaySeconds}
        theme={prefs.theme}
        uiZoom={prefs.uiZoom}
        dataDir={dataDir}
        onOpenAppearanceSettings={() => openSettings('appearance')}
      />

      {settingsOpen && (
        <SettingsPanel
          prefs={prefs}
          dataDir={dataDir}
          version={version}
          canZoomUi={hostBridge.canZoomUi}
          initialSection={settingsSection}
          onUpdatePrefs={updatePrefs}
          onOpenDataDir={() => {
            if (dataDir) {
              void transport
                .openInExplorer(dataDir)
                .catch((e) =>
                  notify(`打开私有目录失败：${e instanceof Error ? e.message : String(e)}`, 'error'),
                );
            }
          }}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {toast && (
        <div className={`gp-toast is-${toast.tone}`} role="status">
          {toast.msg}
        </div>
      )}
    </div>
  );
};
