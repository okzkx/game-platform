import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CollectionModal } from './components/CollectionModal';
import { EditGameModal } from './components/EditGameModal';
import { GameSidebar } from './components/GameSidebar';
import {
  GameStageHostView,
  type GameStageHostHandle,
} from './components/GameStageHostView';
import { HallView } from './components/HallView';
import { IconCube, IconDesign, IconGamepad, IconPlus } from './components/Icons';
import { ImportGameModal, type ImportTab } from './components/ImportGameModal';
import { ManageLibraryView } from './components/ManageLibraryView';
import { MonitorStatsView } from './components/MonitorStatsView';
import { PaletteModal } from './components/PaletteModal';
import { PromptGuideView } from './components/PromptGuideView';
import { ProjectWorkbenchView } from './components/ProjectWorkbenchView';
import { ProjectRecordsTab } from './components/project/ProjectRecordsTab';
import { ScreenshotGallery } from './components/ScreenshotGallery';
import { SettingsPanel, type SettingsSection } from './components/SettingsPanel';
import { ShortcutsModal } from './components/ShortcutsModal';
import { StatusBar } from './components/StatusBar';
import { TopBar } from './components/TopBar';
import type { HostBridge } from './host/types';
import type { GamePlatformTransport } from './transport';
import {
  DEFAULT_PREFERENCES,
  DEFAULT_UI_ZOOM,
  UI_ZOOM_STEP,
  clampUiZoom,
  formatPlayDuration,
  isPlayableGame,
  type ActiveGameInstance,
  type GameCollection,
  type GameEntry,
  type GamePreferences,
  type GameRegistryData,
  type MainView,
  type ProjectTab,
  type ThemeId,
} from './types';

interface AppProps {
  transport: GamePlatformTransport;
  hostBridge: HostBridge;
}

export const App: React.FC<AppProps> = ({ transport, hostBridge }) => {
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
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importInitialTab, setImportInitialTab] = useState<ImportTab>('local');
  const [editingGame, setEditingGame] = useState<GameEntry | null>(null);
  const [collectionModalState, setCollectionModalState] = useState<{
    open: boolean;
    collection: GameCollection | null;
  }>({ open: false, collection: null });
  const [stageGameId, setStageGameId] = useState<string | null>(null);
  const [immersive, setImmersive] = useState(false);
  const [saveVersion, setSaveVersion] = useState(0);
  const [screenshotVersion, setScreenshotVersion] = useState(0);
  const [activeInstances, setActiveInstances] = useState<Record<string, ActiveGameInstance>>({});
  const [hostTheme, setHostTheme] = useState<ThemeId | null>(
    () => hostBridge.getHostTheme?.() ?? null,
  );
  const [toast, setToast] = useState<{ msg: string; tone: 'info' | 'ok' | 'error' } | null>(null);

  // 访问历史栈（Alt+← / Alt+→）
  const [navHistory, setNavHistory] = useState<{ view: MainView; gameId: string | null }[]>([]);
  const [navIndex, setNavIndex] = useState(-1);
  const navSkipPushRef = useRef(false);
  const bootAppliedRef = useRef(false);

  const stageRef = useRef<GameStageHostHandle>(null);

  const notify = useCallback((msg: string, tone: 'info' | 'ok' | 'error' = 'info') => {
    setToast({ msg, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(t);
  }, [toast]);

  const refreshRegistry = useCallback(async () => {
    try {
      const reg = await transport.listRegistry();
      setRegistry(reg);
    } catch {
      // 忽略静默刷新异常
    }
  }, [transport]);

  const bootstrap = useCallback(async () => {
    setRefreshing(true);
    try {
      const payload = await transport.bootstrap();
      setRegistry(payload.registry);
      setDataDir(payload.dataDir);
      setVersion(payload.version);
      const isInitialBoot = !bootAppliedRef.current;
      bootAppliedRef.current = true;

      let nextPrefs: GamePreferences = {
        ...DEFAULT_PREFERENCES,
        ...payload.preferences,
      };
      if (nextPrefs.activeView === 'design') {
        nextPrefs = { ...nextPrefs, activeView: 'workbench', activeProjectTab: 'prompts' };
      }
      if (
        isInitialBoot &&
        payload.initialView &&
        ['workbench', 'design', 'manage', 'hall', 'monitor', 'prompt_guide'].includes(
          payload.initialView,
        )
      ) {
        if (payload.initialView === 'design') {
          nextPrefs = { ...nextPrefs, activeView: 'workbench', activeProjectTab: 'prompts' };
        } else {
          nextPrefs = { ...nextPrefs, activeView: payload.initialView as MainView };
        }
      }
      if (
        !nextPrefs.selectedGameId &&
        payload.registry.games.length > 0 &&
        nextPrefs.activeView !== 'manage'
      ) {
        nextPrefs = { ...nextPrefs, selectedGameId: payload.registry.games[0].id };
      }
      setPrefs((prev) =>
        isInitialBoot
          ? nextPrefs
          : {
              ...prev,
              selectedGameId:
                prev.selectedGameId &&
                payload.registry.games.some((g) => g.id === prev.selectedGameId)
                  ? prev.selectedGameId
                  : (payload.registry.games[0]?.id ?? null),
            },
      );
      setPrefsLoaded(true);

      if (isInitialBoot && payload.openSettingsOnBoot) {
        setSettingsSection('all');
        setSettingsOpen(true);
      }
      if (isInitialBoot && payload.autoPlayGameId) {
        const target = payload.registry.games.find(
          (g) =>
            g.id === payload.autoPlayGameId ||
            (g.rootPath.length > 0 && g.rootPath === payload.autoPlayGameId),
        );
        if (target) {
          if (isPlayableGame(target)) {
            setPrefs((p) => ({
              ...p,
              activeView: 'workbench',
              activeProjectTab: 'play',
              selectedGameId: target.id,
            }));
            window.setTimeout(() => {
              stageRef.current?.launchOrFocus(target);
              setStageGameId(target.id);
            }, 80);
          } else {
            setPrefs((p) => ({
              ...p,
              activeView: 'workbench',
              activeProjectTab: 'prompts',
              selectedGameId: target.id,
            }));
          }
        }
      }
      if (isInitialBoot && payload.recoveredFromBackup) {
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
    if (!hostBridge.subscribeHostTheme) return;
    return hostBridge.subscribeHostTheme(setHostTheme);
  }, [hostBridge]);

  const effectiveTheme: ThemeId = hostBridge.canToggleTheme
    ? prefs.theme
    : (hostTheme ?? prefs.theme);

  useEffect(() => {
    document.documentElement.dataset.theme = effectiveTheme;
    document.documentElement.style.colorScheme = effectiveTheme === 'dark' ? 'dark' : 'light';
  }, [effectiveTheme]);

  useEffect(() => {
    if (!prefsLoaded || !hostBridge.canZoomUi) return;
    void hostBridge.setUiZoom(clampUiZoom(prefs.uiZoom));
  }, [prefsLoaded, prefs.uiZoom, hostBridge]);

  useEffect(() => {
    if (!hostBridge.canControlWindow) return;
    return hostBridge.subscribeWindowMaximized(setWindowMaximized);
  }, [hostBridge]);

  // 拖拽文件夹或 .html 到主窗口直接智能导入
  useEffect(() => {
    if (!hostBridge.canControlWindow) return;
    return hostBridge.subscribeFileDrop((paths) => {
      if (paths.length === 0) return;
      void transport
        .addGamesBatch(paths, null)
        .then((res) => {
          setRegistry(res.registry);
          if (res.addedCount > 0) {
            notify(`拖拽导入成功：新增 ${res.addedCount} 款纯 Web 小游戏`, 'ok');
          } else if (res.skippedCount > 0) {
            notify('拖入的游戏已存在于清册中', 'info');
          } else if (res.failed.length > 0) {
            notify(`拖入未能识别：${res.failed[0]}`, 'error');
          }
        })
        .catch((e) => notify(`拖拽导入失败：${e instanceof Error ? e.message : String(e)}`, 'error'));
    });
  }, [hostBridge, transport, notify]);

  // 托盘右键快捷开玩某款游戏
  useEffect(() => {
    if (!hostBridge.canControlWindow || !hostBridge.subscribeTrayPlayGame) return;
    return hostBridge.subscribeTrayPlayGame((gameId) => {
      const target = registry.games.find((g) => g.id === gameId);
      if (!target || !isPlayableGame(target)) return;
      setPrefs((prev) => {
        const next: GamePreferences = {
          ...prev,
          activeView: 'workbench',
          activeProjectTab: 'play',
          selectedGameId: target.id,
        };
        void transport.savePreferences(next).catch(() => {});
        return next;
      });
      stageRef.current?.launchOrFocus(target);
      setStageGameId(target.id);
    });
  }, [hostBridge, registry.games, transport]);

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

  const toggleImmersive = useCallback(() => {
    setImmersive((prev) => {
      const next = !prev;
      void hostBridge.setFullscreen(next);
      return next;
    });
  }, [hostBridge]);

  // 自动记录主视图与所选游戏的访问历史栈
  useEffect(() => {
    if (!prefsLoaded) return;
    if (navSkipPushRef.current) {
      navSkipPushRef.current = false;
      return;
    }
    const snap = { view: prefs.activeView, gameId: prefs.selectedGameId ?? null };
    setNavHistory((prev) => {
      const base = navIndex >= 0 ? prev.slice(0, navIndex + 1) : prev;
      const last = base[base.length - 1];
      if (last && last.view === snap.view && last.gameId === snap.gameId) {
        return prev;
      }
      const next = [...base, snap].slice(-40);
      setNavIndex(next.length - 1);
      return next;
    });
  }, [prefsLoaded, prefs.activeView, prefs.selectedGameId, navIndex]);

  const canGoBack = navIndex > 0;
  const canGoForward = navIndex >= 0 && navIndex < navHistory.length - 1;

  const handleGoBack = useCallback(() => {
    if (navIndex <= 0) return;
    const target = navHistory[navIndex - 1];
    if (!target) return;
    navSkipPushRef.current = true;
    setNavIndex(navIndex - 1);
    setStageGameId(null);
    updatePrefs({ activeView: target.view, selectedGameId: target.gameId });
  }, [navHistory, navIndex, updatePrefs]);

  const handleGoForward = useCallback(() => {
    if (navIndex < 0 || navIndex >= navHistory.length - 1) return;
    const target = navHistory[navIndex + 1];
    if (!target) return;
    navSkipPushRef.current = true;
    setNavIndex(navIndex + 1);
    setStageGameId(null);
    updatePrefs({ activeView: target.view, selectedGameId: target.gameId });
  }, [navHistory, navIndex, updatePrefs]);

  const handleSelectView = useCallback(
    (view: MainView) => {
      if (immersive) toggleImmersive();
      if (view === 'design') {
        const targetId = prefs.selectedGameId || registry.games[0]?.id || null;
        setStageGameId(null);
        updatePrefs({
          activeView: 'workbench',
          activeProjectTab: 'prompts',
          selectedGameId: targetId,
        });
        return;
      }
      if (view === 'workbench' && !prefs.selectedGameId && registry.games.length > 0) {
        updatePrefs({ activeView: 'workbench', selectedGameId: registry.games[0].id });
      } else {
        updatePrefs({ activeView: view });
      }
    },
    [immersive, toggleImmersive, prefs.selectedGameId, registry.games, updatePrefs],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          handleGoBack();
          return;
        }
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          handleGoForward();
          return;
        }
      }

      if (e.key === 'F11' && stageGameId && prefs.activeView === 'workbench') {
        e.preventDefault();
        toggleImmersive();
        return;
      }
      if (e.key === 'Escape') {
        if (immersive) {
          e.preventDefault();
          toggleImmersive();
          return;
        }
        if (paletteOpen) {
          e.preventDefault();
          setPaletteOpen(false);
          return;
        }
        if (shortcutsOpen) {
          e.preventDefault();
          setShortcutsOpen(false);
          return;
        }
        if (collectionModalState.open) {
          e.preventDefault();
          setCollectionModalState({ open: false, collection: null });
          return;
        }
        if (importOpen) {
          e.preventDefault();
          setImportOpen(false);
          return;
        }
        if (editingGame) {
          e.preventDefault();
          setEditingGame(null);
          return;
        }
        if (settingsOpen) {
          e.preventDefault();
          setSettingsOpen(false);
          return;
        }
      }

      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;

      if (e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }
      if (e.key === '/' || e.key === '?') {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        return;
      }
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
        handleSelectView('workbench');
        return;
      }
      if (e.key === '2') {
        e.preventDefault();
        handleSelectView('design');
        return;
      }
      if (e.key === '3') {
        e.preventDefault();
        handleSelectView('hall');
        return;
      }
      if (e.key === '4') {
        e.preventDefault();
        handleSelectView('monitor');
        return;
      }
      if (e.key === '5') {
        e.preventDefault();
        handleSelectView('prompt_guide');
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
  }, [
    settingsOpen,
    paletteOpen,
    shortcutsOpen,
    importOpen,
    collectionModalState.open,
    editingGame,
    immersive,
    stageGameId,
    prefs.activeView,
    prefs.sidebarCollapsed,
    prefs.uiZoom,
    hostBridge.canZoomUi,
    updatePrefs,
    toggleImmersive,
    handleGoBack,
    handleGoForward,
    handleSelectView,
  ]);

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

  const handleLaunchGame = useCallback(
    (game: GameEntry) => {
      if (!isPlayableGame(game)) {
        setStageGameId(null);
        updatePrefs({
          activeView: 'workbench',
          activeProjectTab: 'prompts',
          selectedGameId: game.id,
        });
        return;
      }
      updatePrefs({
        activeView: 'workbench',
        activeProjectTab: 'play',
        selectedGameId: game.id,
      });
      stageRef.current?.launchOrFocus(game);
      setStageGameId(game.id);
    },
    [updatePrefs],
  );

  const handleOpenDesign = useCallback(
    (game: GameEntry) => {
      if (immersive) toggleImmersive();
      setStageGameId(null);
      updatePrefs({
        activeView: 'workbench',
        activeProjectTab: 'prompts',
        selectedGameId: game.id,
      });
    },
    [immersive, toggleImmersive, updatePrefs],
  );

  const handleInspectGame = useCallback(
    (game: GameEntry) => {
      setStageGameId(null);
      updatePrefs({
        activeView: 'workbench',
        activeProjectTab: isPlayableGame(game) ? 'dev' : 'idea',
        selectedGameId: game.id,
      });
    },
    [updatePrefs],
  );

  const handleSelectProjectTab = useCallback(
    (tab: ProjectTab) => {
      if (immersive && tab !== 'play') toggleImmersive();
      if (tab !== 'play') {
        setStageGameId(null);
      }
      updatePrefs({ activeView: 'workbench', activeProjectTab: tab });
    },
    [immersive, toggleImmersive, updatePrefs],
  );

  const handleOpenCreateDesign = useCallback(() => {
    setImportInitialTab('design');
    setImportOpen(true);
  }, []);

  const handleSelectManage = () => {
    if (immersive) toggleImmersive();
    setStageGameId(null);
    updatePrefs({ activeView: 'manage', selectedGameId: null });
  };

  const handleSelectGame = (gameId: string) => {
    const target = registry.games.find((g) => g.id === gameId);
    if (!target) return;
    if (!isPlayableGame(target)) {
      setStageGameId(null);
      const nextTab: ProjectTab =
        prefs.activeProjectTab === 'idea' || prefs.activeProjectTab === 'prompts' || prefs.activeProjectTab === 'dev'
          ? prefs.activeProjectTab
          : 'prompts';
      updatePrefs({ activeView: 'workbench', activeProjectTab: nextTab, selectedGameId: gameId });
      return;
    }
    if (prefs.clickDirectPlay) {
      handleLaunchGame(target);
      return;
    }
    const nextTab: ProjectTab =
      prefs.activeView === 'workbench' && prefs.activeProjectTab !== 'play'
        ? prefs.activeProjectTab
        : 'dev';
    setStageGameId(null);
    updatePrefs({ activeView: 'workbench', activeProjectTab: nextTab, selectedGameId: gameId });
  };

  const handleCloseInstance = (gameId: string) => {
    stageRef.current?.closeGame(gameId);
    if (stageGameId === gameId) {
      setStageGameId(null);
      if (immersive) toggleImmersive();
    }
    notify('已关闭游戏实例并释放 WebGL 显存', 'info');
  };

  const handleRemoveGame = async (game: GameEntry) => {
    stageRef.current?.closeGame(game.id);
    if (stageGameId === game.id) setStageGameId(null);
    const next = await transport.removeGame(game.id);
    setRegistry(next);
    if (prefs.selectedGameId === game.id) {
      updatePrefs({ selectedGameId: next.games[0]?.id ?? null });
    }
    notify(`已从清册移出「${game.name}」（未删除原磁盘文件）`, 'ok');
  };

  const stageVisible =
    prefs.activeView === 'workbench' &&
    prefs.activeProjectTab === 'play' &&
    stageGameId !== null &&
    selectedGame?.id === stageGameId;

  return (
    <div
      className={`gp-root ${immersive ? 'is-immersive' : ''} ${
        hostBridge.hostKind === 'mcp' ? 'is-embedded' : ''
      }`}
      data-theme={effectiveTheme}
    >
      <TopBar
        sidebarCollapsed={prefs.sidebarCollapsed}
        activeGame={selectedGame}
        activeView={prefs.activeView}
        refreshing={refreshing}
        settingsOpen={settingsOpen}
        showWindowControls={hostBridge.canControlWindow}
        windowMaximized={windowMaximized}
        canGoBack={canGoBack}
        canGoForward={canGoForward}
        onGoBack={handleGoBack}
        onGoForward={handleGoForward}
        onToggleSidebar={() => updatePrefs({ sidebarCollapsed: !prefs.sidebarCollapsed })}
        onSelectView={handleSelectView}
        onRefresh={() => void bootstrap()}
        onOpenAddModal={() => {
          setImportInitialTab('local');
          setImportOpen(true);
        }}
        onOpenPalette={() => setPaletteOpen(true)}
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
            onQuickPlay={(id) => {
              const g = registry.games.find((x) => x.id === id);
              if (g) handleLaunchGame(g);
            }}
            onQuickCloseInstance={handleCloseInstance}
            onTogglePin={(id) => void transport.togglePin(id).then(setRegistry)}
            onToggleFavorite={(id) => void transport.toggleFavorite(id).then(setRegistry)}
            onOpenAddModal={() => {
              setImportInitialTab('local');
              setImportOpen(true);
            }}
          />
        )}

        <main className="gp-main">
          {/* 单项目五页工作台（头部与五页流程栏常驻，04 运行游玩时将下方空间让给常驻 3D 舞台） */}
          {(prefs.activeView === 'workbench' || prefs.activeView === 'design') && selectedGame && (
            <ProjectWorkbenchView
              key={selectedGame.id}
              game={selectedGame}
              allGames={registry.games}
              activeTab={prefs.activeView === 'design' ? 'prompts' : prefs.activeProjectTab}
              activeInstance={activeInstances[selectedGame.id]}
              stageActiveForThisGame={stageVisible}
              immersive={immersive}
              transport={transport}
              hostBridge={hostBridge}
              onSelectTab={handleSelectProjectTab}
              onPlay={handleLaunchGame}
              onCloseInstance={handleCloseInstance}
              onTogglePin={(id) => void transport.togglePin(id).then(setRegistry)}
              onToggleFavorite={(id) => void transport.toggleFavorite(id).then(setRegistry)}
              onEditGame={setEditingGame}
              onRemoveGame={handleRemoveGame}
              onOpenCreateIdea={handleOpenCreateDesign}
              onOpenTemplateModal={() => {
                setImportInitialTab('template');
                setImportOpen(true);
              }}
              onOpenPromptGuide={() => handleSelectView('prompt_guide')}
              onRegistryUpdated={(nextReg, nextSelectedId) => {
                setRegistry(nextReg);
                if (nextSelectedId && nextSelectedId !== selectedGame.id) {
                  setStageGameId(null);
                  updatePrefs({ selectedGameId: nextSelectedId });
                }
              }}
              onOpenFolder={(p) =>
                void transport
                  .openInExplorer(p)
                  .catch((e) =>
                    notify(`打开目录失败：${e instanceof Error ? e.message : String(e)}`, 'error'),
                  )
              }
              onNotify={notify}
              renderRecordsTab={() => (
                <ProjectRecordsTab
                  game={selectedGame}
                  dataDir={dataDir}
                  saveVersion={saveVersion}
                  screenshotVersion={screenshotVersion}
                  transport={transport}
                  onNotify={notify}
                />
              )}
            />
          )}

          {/* 3D 游戏隔离舞台始终常驻挂载以支持多实例保活秒切 */}
          <GameStageHostView
            ref={stageRef}
            activeGameId={stageGameId}
            visible={stageVisible}
            themeId={effectiveTheme}
            keepaliveLimit={prefs.webglKeepaliveLimit}
            autoPauseOnSwitch={prefs.autoPauseOnSwitch}
            defaultVolume={prefs.defaultVolume}
            defaultMuted={prefs.defaultMuted}
            showFpsOverlay={prefs.showFpsOverlay}
            immersive={immersive}
            transport={transport}
            onActiveInstancesChange={setActiveInstances}
            onBackToDetail={() => {
              if (immersive) toggleImmersive();
              setStageGameId(null);
              updatePrefs({ activeView: 'workbench', activeProjectTab: 'dev' });
            }}
            onToggleImmersive={toggleImmersive}
            onSaveChanged={() => setSaveVersion((v) => v + 1)}
            onRegistryUpdated={() => void refreshRegistry()}
            onScreenshotSaved={() => setScreenshotVersion((v) => v + 1)}
            onNotify={notify}
          />

          {!stageVisible &&
            (prefs.activeView === 'workbench' || prefs.activeView === 'design') &&
            !selectedGame && (
              <div className="gp-pane-scroll gp-scroll-col">
                <section className="gp-hero-card">
                  <div className="gp-hero-top">
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                        <span className="gp-pill is-accent">
                          <IconCube size={11} />
                          <span>单项目五页工作流</span>
                        </span>
                        <span className="gp-pill">游戏创意中心</span>
                      </div>
                      <h1 className="gp-hero-title">game-platform · 游戏创意中心</h1>
                      <p className="gp-hero-sub">
                        同一款游戏在左侧只保留唯一项目卡片，右侧贯通「01 创意先行 → 02 预览优先提示词工坊 → 03 AI 开发 → 04 运行游玩 → 05 数据记录」完整生产闭环。
                      </p>
                    </div>
                    <div style={{ display: 'inline-flex', gap: 8, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="gp-btn"
                        onClick={handleOpenCreateDesign}
                      >
                        <IconDesign size={12} />
                        <span>新建创意项目</span>
                      </button>
                      <button
                        type="button"
                        className="gp-btn gp-btn-primary"
                        onClick={() => {
                          setImportInitialTab('local');
                          setImportOpen(true);
                        }}
                      >
                        <IconPlus size={12} />
                        <span>导入 Three.js 游戏</span>
                      </button>
                    </div>
                  </div>

                  <div className="gp-kpi-grid">
                    <div className="gp-kpi-card">
                      <span className="gp-kpi-label">已收录游戏项目</span>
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
                          <span>项目工作台</span>
                        </span>
                      </strong>
                    </div>
                  </div>
                </section>
              </div>
            )}

          {!stageVisible && prefs.activeView === 'hall' && (
            <HallView
              games={registry.games}
              categories={registry.categories}
              collections={registry.collections}
              activeInstances={activeInstances}
              onPlayGame={handleLaunchGame}
              onInspectGame={handleInspectGame}
              onOpenDesign={handleOpenDesign}
              onToggleFavorite={(id) => void transport.toggleFavorite(id).then(setRegistry)}
              onOpenImport={() => {
                setImportInitialTab('local');
                setImportOpen(true);
              }}
              onOpenCreateDesign={handleOpenCreateDesign}
              onCreateCollection={() => setCollectionModalState({ open: true, collection: null })}
              onEditCollection={(col) => setCollectionModalState({ open: true, collection: col })}
            />
          )}

          {!stageVisible && prefs.activeView === 'monitor' && (
            <MonitorStatsView
              games={registry.games}
              activeInstances={activeInstances}
              keepaliveLimit={prefs.webglKeepaliveLimit}
              onFocusGame={handleLaunchGame}
              onInspectGame={handleInspectGame}
              onOpenDesign={handleOpenDesign}
              onPauseGame={(id) => stageRef.current?.pauseGame(id)}
              onResumeGame={(id) => stageRef.current?.resumeGame(id)}
              onCloseGame={handleCloseInstance}
              onCloseBackgroundGames={() => {
                stageRef.current?.closeBackgroundGames(stageGameId);
                notify('已释放全部后台保活 WebGL 实例', 'ok');
              }}
              onCloseAllGames={() => {
                stageRef.current?.closeAll();
                setStageGameId(null);
                notify('已关闭全部活跃游戏实例并释放显存', 'info');
              }}
              gallerySection={
                <ScreenshotGallery
                  transport={transport}
                  dataDir={dataDir}
                  refreshToken={screenshotVersion}
                  onNotify={notify}
                />
              }
            />
          )}

          {!stageVisible && prefs.activeView === 'prompt_guide' && (() => {
            const guideTargetGame = selectedGame ?? registry.games[0] ?? null;
            return (
              <PromptGuideView
                transport={transport}
                activeGame={guideTargetGame}
                onBackToPrompts={
                  guideTargetGame ? () => handleOpenDesign(guideTargetGame) : undefined
                }
                onNotify={notify}
              />
            );
          })()}

          {!stageVisible && prefs.activeView === 'manage' && (
            <ManageLibraryView
              games={registry.games}
              categories={registry.categories}
              onPlayGame={handleLaunchGame}
              onInspectGame={handleInspectGame}
              onOpenDesign={handleOpenDesign}
              onEditGame={setEditingGame}
              onUpdateGame={async (updated) => {
                const next = await transport.updateGame(updated);
                setRegistry(next);
              }}
              onRemoveGame={handleRemoveGame}
              onTogglePin={(id) => void transport.togglePin(id).then(setRegistry)}
              onToggleFavorite={(id) => void transport.toggleFavorite(id).then(setRegistry)}
              onAddCategory={async (name) => {
                const next = await transport.addCategory(name);
                setRegistry(next);
                notify(`已添加分类「${name}」`, 'ok');
              }}
              onOpenFolder={(p) =>
                void transport
                  .openInExplorer(p)
                  .catch((e) => notify(`打开目录失败：${e instanceof Error ? e.message : String(e)}`, 'error'))
              }
              onOpenImport={() => {
                setImportInitialTab('local');
                setImportOpen(true);
              }}
              onOpenTemplate={() => {
                setImportInitialTab('template');
                setImportOpen(true);
              }}
              onOpenCreateDesign={handleOpenCreateDesign}
            />
          )}
        </main>
      </div>

      <StatusBar
        totalGames={registry.games.length}
        playingCount={stats.playingCount}
        pausedCount={stats.pausedCount}
        totalPlaySeconds={stats.totalPlaySeconds}
        theme={effectiveTheme}
        uiZoom={prefs.uiZoom}
        dataDir={dataDir}
        hostKind={hostBridge.hostKind}
        canZoomUi={hostBridge.canZoomUi}
        onOpenAppearanceSettings={() => {
          setSettingsSection(hostBridge.canToggleTheme ? 'appearance' : 'gameplay');
          setSettingsOpen(true);
        }}
      />

      {settingsOpen && (
        <SettingsPanel
          prefs={{ ...prefs, theme: effectiveTheme }}
          dataDir={dataDir}
          version={version}
          canZoomUi={hostBridge.canZoomUi}
          canToggleTheme={hostBridge.canToggleTheme}
          canControlWindow={hostBridge.canControlWindow}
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
          onOpenShortcuts={() => {
            setSettingsOpen(false);
            setShortcutsOpen(true);
          }}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {paletteOpen && (
        <PaletteModal
          games={registry.games}
          collections={registry.collections}
          activeInstances={activeInstances}
          clickDirectPlay={prefs.clickDirectPlay}
          onInspectGame={handleInspectGame}
          onPlayGame={handleLaunchGame}
          onOpenDesign={handleOpenDesign}
          onSelectView={handleSelectView}
          onOpenManage={handleSelectManage}
          onOpenImport={() => {
            setImportInitialTab('local');
            setImportOpen(true);
          }}
          onOpenTemplate={() => {
            setImportInitialTab('template');
            setImportOpen(true);
          }}
          onOpenCreateDesign={handleOpenCreateDesign}
          onOpenCreateCollection={() =>
            setCollectionModalState({ open: true, collection: null })
          }
          onOpenSettings={() => {
            setSettingsSection('all');
            setSettingsOpen(true);
          }}
          onOpenShortcuts={() => setShortcutsOpen(true)}
          onSwitchTheme={(theme) => {
            if (!hostBridge.canToggleTheme) {
              notify('当前处于 MCP 内嵌模式，界面主题跟随宿主平台实时同步', 'info');
              return;
            }
            updatePrefs({ theme });
          }}
          onCloseBackgroundGames={() => {
            stageRef.current?.closeBackgroundGames(stageGameId);
            notify('已释放全部后台保活 WebGL 实例', 'ok');
          }}
          onClose={() => setPaletteOpen(false)}
        />
      )}

      {shortcutsOpen && <ShortcutsModal onClose={() => setShortcutsOpen(false)} />}

      {importOpen && (
        <ImportGameModal
          categories={registry.categories}
          transport={transport}
          hostBridge={hostBridge}
          initialTab={importInitialTab}
          onImported={(nextReg, focusId, targetView) => {
            setRegistry(nextReg);
            if (focusId) {
              setStageGameId(null);
              if (targetView === 'design') {
                updatePrefs({
                  activeView: 'workbench',
                  activeProjectTab: 'prompts',
                  selectedGameId: focusId,
                });
              } else {
                updatePrefs({
                  activeView: targetView ?? 'workbench',
                  activeProjectTab: 'dev',
                  selectedGameId: focusId,
                });
              }
            }
          }}
          onNotify={notify}
          onClose={() => setImportOpen(false)}
        />
      )}

      {collectionModalState.open && (
        <CollectionModal
          collection={collectionModalState.collection}
          games={registry.games}
          onSave={async (col) => {
            const next = await transport.upsertCollection(col);
            setRegistry(next);
            notify(`已保存游戏合集「${col.name}」`, 'ok');
          }}
          onDelete={async (colId) => {
            const next = await transport.removeCollection(colId);
            setRegistry(next);
            notify('已删除该游戏合集', 'info');
          }}
          onClose={() => setCollectionModalState({ open: false, collection: null })}
        />
      )}

      {editingGame && (
        <EditGameModal
          game={editingGame}
          categories={registry.categories}
          onSave={async (updated) => {
            const next = await transport.updateGame(updated);
            setRegistry(next);
            notify(`已更新「${updated.name}」档案`, 'ok');
          }}
          onClose={() => setEditingGame(null)}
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
