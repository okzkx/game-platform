import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  handleGameSdkMessage,
  isGpSdkMessage,
  postHostCommandToIframe,
} from '../sdk/gameBridge';
import { touchLruAndEvict } from '../sdk/lru';
import type { GamePlatformTransport } from '../transport';
import { isPlayableGame, type ActiveGameInstance, type GameEntry, type ThemeId } from '../types';
import {
  IconArrowLeft,
  IconCamera,
  IconFullscreen,
  IconMute,
  IconPause,
  IconPlay,
  IconRefresh,
  IconStop,
  IconVolume,
} from './Icons';

export interface GameStageHostHandle {
  launchOrFocus: (game: GameEntry) => void;
  pauseGame: (gameId: string) => void;
  resumeGame: (gameId: string) => void;
  closeGame: (gameId: string) => void;
  closeBackgroundGames: (exceptId?: string | null) => void;
  closeAll: () => void;
}

interface StageSlot {
  game: GameEntry;
  nonce: number;
  status: 'playing' | 'paused';
  fps: number;
  frameMs: number;
  drawCalls?: number;
  startedAt: number;
  lastActiveAt: number;
  muted: boolean;
  volume: number;
  sdkReady: boolean;
}

interface GameStageHostViewProps {
  activeGameId: string | null;
  visible: boolean;
  themeId: ThemeId;
  keepaliveLimit: number;
  autoPauseOnSwitch: boolean;
  defaultVolume: number;
  defaultMuted: boolean;
  showFpsOverlay: boolean;
  immersive: boolean;
  transport: GamePlatformTransport;
  onActiveInstancesChange: (map: Record<string, ActiveGameInstance>) => void;
  onBackToDetail: () => void;
  onToggleImmersive: () => void;
  onSaveChanged: (gameId: string) => void;
  onRegistryUpdated: () => void;
  onScreenshotSaved?: () => void;
  onNotify: (msg: string, tone?: 'info' | 'ok' | 'error') => void;
}

export const GameStageHostView = forwardRef<GameStageHostHandle, GameStageHostViewProps>(
  (
    {
      activeGameId,
      visible,
      themeId,
      keepaliveLimit,
      autoPauseOnSwitch,
      defaultVolume,
      defaultMuted,
      showFpsOverlay,
      immersive,
      transport,
      onActiveInstancesChange,
      onBackToDetail,
      onToggleImmersive,
      onSaveChanged,
      onRegistryUpdated,
      onScreenshotSaved,
      onNotify,
    },
    ref,
  ) => {
    const [slots, setSlots] = useState<Record<string, StageSlot>>({});
    const [lruOrder, setLruOrder] = useState<string[]>([]);
    const [stripHidden, setStripHidden] = useState(false);

    const iframeRefs = useRef<Map<string, HTMLIFrameElement>>(new Map());
    const slotsRef = useRef(slots);
    slotsRef.current = slots;

    const themeRef = useRef(themeId);
    themeRef.current = themeId;

    // 同步向外上报活跃/保活实例快照
    useEffect(() => {
      const summary: Record<string, ActiveGameInstance> = {};
      for (const [id, s] of Object.entries(slots)) {
        summary[id] = {
          gameId: id,
          gameName: s.game.name,
          status: s.status,
          fps: s.fps,
          frameMs: s.frameMs,
          drawCalls: s.drawCalls,
          startedAt: s.startedAt,
          lastActiveAt: s.lastActiveAt,
          muted: s.muted,
          volume: s.volume,
        };
      }
      onActiveInstancesChange(summary);
    }, [slots, onActiveInstancesChange]);

    // 主题变化实时广播给所有已挂载游戏
    useEffect(() => {
      for (const iframe of iframeRefs.current.values()) {
        postHostCommandToIframe(iframe, { type: 'theme', value: themeId });
      }
    }, [themeId]);

    // 切走游戏或切走视图时自动暂停后台 WebGL 循环；切回时自动恢复
    useEffect(() => {
      if (!autoPauseOnSwitch) return;
      setSlots((prev) => {
        let changed = false;
        const next: Record<string, StageSlot> = { ...prev };
        for (const [id, s] of Object.entries(prev)) {
          const shouldBeActive = visible && id === activeGameId;
          if (!shouldBeActive && s.status === 'playing') {
            postHostCommandToIframe(iframeRefs.current.get(id), { type: 'pause' });
            next[id] = { ...s, status: 'paused' };
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }, [visible, activeGameId, autoPauseOnSwitch]);

    // 当前活跃游戏切回可见时自动聚焦 iframe 方便键盘操控
    useEffect(() => {
      if (!visible || !activeGameId) return;
      const iframe = iframeRefs.current.get(activeGameId);
      if (iframe) {
        window.setTimeout(() => {
          try {
            iframe.focus();
            iframe.contentWindow?.focus();
          } catch {
            // 忽略跨域焦点异常
          }
        }, 50);
      }
    }, [visible, activeGameId]);

    // 每 10 秒统计当前游玩中的时长并刷回纯 Rust 清册
    useEffect(() => {
      if (!visible || !activeGameId) return;
      const timer = window.setInterval(() => {
        const cur = slotsRef.current[activeGameId];
        if (cur && cur.status === 'playing') {
          void transport
            .recordPlaySession(activeGameId, 10, false)
            .then(() => onRegistryUpdated())
            .catch(() => {});
        }
      }, 10000);
      return () => window.clearInterval(timer);
    }, [visible, activeGameId, transport, onRegistryUpdated]);

    // 监听来自所有隔离 iframe 的 GP_GAME_SDK v1 双向消息
    useEffect(() => {
      const onMessage = (event: MessageEvent) => {
        if (!isGpSdkMessage(event.data)) return;
        const msg = event.data;
        const srcWin = event.source as Window | null;

        void handleGameSdkMessage(msg, srcWin, transport, {
          onReady: (gid) => {
            const slot = slotsRef.current[gid];
            const iframe = iframeRefs.current.get(gid);
            if (iframe && slot) {
              postHostCommandToIframe(iframe, { type: 'theme', value: themeRef.current });
              postHostCommandToIframe(iframe, { type: 'volume', value: slot.volume });
              postHostCommandToIframe(iframe, { type: 'mute', value: slot.muted });
              if (slot.status === 'paused') {
                postHostCommandToIframe(iframe, { type: 'pause' });
              }
            }
            setSlots((prev) => {
              const cur = prev[gid];
              if (!cur) return prev;
              return { ...prev, [gid]: { ...cur, sdkReady: true } };
            });
          },
          onTelemetry: (gid, data) => {
            setSlots((prev) => {
              const cur = prev[gid];
              if (!cur) return prev;
              return {
                ...prev,
                [gid]: {
                  ...cur,
                  fps: typeof data.fps === 'number' ? Math.round(data.fps) : cur.fps,
                  frameMs: typeof data.frameMs === 'number' ? data.frameMs : cur.frameMs,
                  drawCalls: typeof data.drawCalls === 'number' ? data.drawCalls : cur.drawCalls,
                },
              };
            });
          },
          onScoreSubmitted: (gid, env) => {
            onSaveChanged(gid);
            onRegistryUpdated();
            const top = env.highScores[0]?.score;
            if (typeof top === 'number') {
              onNotify(`新成绩已记录！当前最高分：${top.toLocaleString('zh-CN')}`, 'ok');
            }
          },
          onStateSaved: (gid) => {
            onSaveChanged(gid);
          },
          onScreenshotDataUrl: (gid, dataUrl) => {
            if (!dataUrl) {
              onNotify('未能读取到游戏画布图像（游戏可能未启用 preserveDrawingBuffer）', 'error');
              return;
            }
            void transport
              .saveScreenshot(gid, dataUrl)
              .then((entry) => {
                onScreenshotSaved?.();
                onNotify(`已保存截图：${entry.fileName}`, 'ok');
              })
              .catch((e) => {
                onNotify(`保存截图失败：${e instanceof Error ? e.message : String(e)}`, 'error');
              });
          },
          onHotkey: (_gid, key) => {
            if (key === 'F11') onToggleImmersive();
          },
        });
      };

      window.addEventListener('message', onMessage);
      return () => window.removeEventListener('message', onMessage);
    }, [transport, onSaveChanged, onRegistryUpdated, onScreenshotSaved, onNotify, onToggleImmersive]);

    // 保活上限调低时立即按 LRU 回收多余后台实例
    useEffect(() => {
      if (lruOrder.length <= keepaliveLimit) return;
      const anchor = activeGameId ?? lruOrder[lruOrder.length - 1];
      if (!anchor) return;
      const { nextOrder, evicted } = touchLruAndEvict(lruOrder, anchor, keepaliveLimit, activeGameId);
      if (evicted.length === 0) return;
      setLruOrder(nextOrder);
      setSlots((prev) => {
        const next = { ...prev };
        for (const id of evicted) {
          delete next[id];
          iframeRefs.current.delete(id);
        }
        return next;
      });
    }, [keepaliveLimit, lruOrder, activeGameId]);

    const launchOrFocus = useCallback(
      (game: GameEntry) => {
        if (!isPlayableGame(game)) return;
        const now = Math.floor(Date.now() / 1000);
        const already = slotsRef.current[game.id];

        const { nextOrder, evicted } = touchLruAndEvict(
          lruOrder,
          game.id,
          keepaliveLimit,
          game.id,
        );
        setLruOrder(nextOrder);

        if (evicted.length > 0) {
          const names = evicted.map((id) => slotsRef.current[id]?.game.name ?? id).join('、');
          onNotify(`超出保活上限（${keepaliveLimit}），已自动释放后台实例：${names}`, 'info');
        }

        setSlots((prev) => {
          const next: Record<string, StageSlot> = { ...prev };
          for (const evId of evicted) {
            delete next[evId];
            iframeRefs.current.delete(evId);
          }
          if (already) {
            postHostCommandToIframe(iframeRefs.current.get(game.id), { type: 'resume' });
            next[game.id] = {
              ...already,
              game,
              status: 'playing',
              lastActiveAt: now,
            };
          } else {
            next[game.id] = {
              game,
              nonce: 1,
              status: 'playing',
              fps: 60,
              frameMs: 16.7,
              startedAt: now,
              lastActiveAt: now,
              muted: defaultMuted,
              volume: defaultVolume,
              sdkReady: false,
            };
            void transport
              .recordPlaySession(game.id, 0, true)
              .then(() => onRegistryUpdated())
              .catch(() => {});
          }
          return next;
        });
      },
      [lruOrder, keepaliveLimit, defaultMuted, defaultVolume, transport, onRegistryUpdated, onNotify],
    );

    const pauseGame = useCallback((gameId: string) => {
      postHostCommandToIframe(iframeRefs.current.get(gameId), { type: 'pause' });
      setSlots((prev) => {
        const cur = prev[gameId];
        if (!cur) return prev;
        return { ...prev, [gameId]: { ...cur, status: 'paused' } };
      });
    }, []);

    const resumeGame = useCallback((gameId: string) => {
      postHostCommandToIframe(iframeRefs.current.get(gameId), { type: 'resume' });
      setSlots((prev) => {
        const cur = prev[gameId];
        if (!cur) return prev;
        return {
          ...prev,
          [gameId]: { ...cur, status: 'playing', lastActiveAt: Math.floor(Date.now() / 1000) },
        };
      });
      const iframe = iframeRefs.current.get(gameId);
      try {
        iframe?.focus();
        iframe?.contentWindow?.focus();
      } catch {
        // 忽略
      }
    }, []);

    const closeGame = useCallback((gameId: string) => {
      iframeRefs.current.delete(gameId);
      setSlots((prev) => {
        if (!prev[gameId]) return prev;
        const next = { ...prev };
        delete next[gameId];
        return next;
      });
      setLruOrder((prev) => prev.filter((id) => id !== gameId));
    }, []);

    const closeBackgroundGames = useCallback((exceptId?: string | null) => {
      setSlots((prev) => {
        const next: Record<string, StageSlot> = {};
        for (const [id, s] of Object.entries(prev)) {
          if (exceptId && id === exceptId) {
            next[id] = s;
          } else {
            iframeRefs.current.delete(id);
          }
        }
        return next;
      });
      setLruOrder((prev) => (exceptId ? prev.filter((id) => id === exceptId) : []));
    }, []);

    const closeAll = useCallback(() => {
      iframeRefs.current.clear();
      setSlots({});
      setLruOrder([]);
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        launchOrFocus,
        pauseGame,
        resumeGame,
        closeGame,
        closeBackgroundGames,
        closeAll,
      }),
      [launchOrFocus, pauseGame, resumeGame, closeGame, closeBackgroundGames, closeAll],
    );

    const activeSlot = activeGameId ? slots[activeGameId] ?? null : null;

    const handleToggleMute = () => {
      if (!activeSlot) return;
      const nextMuted = !activeSlot.muted;
      postHostCommandToIframe(iframeRefs.current.get(activeSlot.game.id), {
        type: 'mute',
        value: nextMuted,
      });
      setSlots((prev) => ({
        ...prev,
        [activeSlot.game.id]: { ...activeSlot, muted: nextMuted },
      }));
    };

    const handleRestart = () => {
      if (!activeSlot) return;
      const gid = activeSlot.game.id;
      if (activeSlot.sdkReady) {
        postHostCommandToIframe(iframeRefs.current.get(gid), { type: 'restart' });
        resumeGame(gid);
      } else {
        setSlots((prev) => ({
          ...prev,
          [gid]: { ...activeSlot, nonce: activeSlot.nonce + 1, status: 'playing' },
        }));
      }
      onNotify(`已重开「${activeSlot.game.name}」`, 'info');
    };

    const handleScreenshot = () => {
      if (!activeSlot) return;
      postHostCommandToIframe(iframeRefs.current.get(activeSlot.game.id), {
        type: 'captureScreenshot',
      });
    };

    return (
      <div className={`gp-stage-host ${!visible ? 'is-hidden' : ''}`} aria-label="3D 游戏舞台">
        {activeSlot && !stripHidden && (
          <div className="gp-stage-bar">
            <div className="gp-stage-bar-left">
              <button
                type="button"
                className="gp-btn gp-btn-sm gp-btn-subtle"
                onClick={onBackToDetail}
                title="返回游戏档案页（后台保活暂停）"
              >
                <IconArrowLeft size={12} />
                <span>返回档案</span>
              </button>

              <span className="gp-stage-title">{activeSlot.game.name}</span>

              {showFpsOverlay && (
                <span
                  className={`gp-stage-fps gp-mono ${activeSlot.status === 'paused' ? 'is-paused' : ''}`}
                >
                  {activeSlot.status === 'playing'
                    ? `${activeSlot.fps || 60} FPS · ${activeSlot.frameMs.toFixed(1)} ms${
                        activeSlot.drawCalls !== undefined ? ` · DC ${activeSlot.drawCalls}` : ''
                      }`
                    : '已暂停保活'}
                </span>
              )}
            </div>

            <div className="gp-stage-bar-right">
              <button
                type="button"
                className="gp-btn gp-btn-sm"
                onClick={() =>
                  activeSlot.status === 'playing'
                    ? pauseGame(activeSlot.game.id)
                    : resumeGame(activeSlot.game.id)
                }
                title={activeSlot.status === 'playing' ? '暂停游戏循环' : '继续游玩'}
              >
                {activeSlot.status === 'playing' ? <IconPause size={11} /> : <IconPlay size={11} />}
                <span>{activeSlot.status === 'playing' ? '暂停' : '继续'}</span>
              </button>

              <button
                type="button"
                className="gp-icon-btn"
                onClick={handleToggleMute}
                title={activeSlot.muted ? '取消静音' : '静音'}
                aria-label={activeSlot.muted ? '取消静音' : '静音'}
              >
                {activeSlot.muted ? <IconMute size={13} /> : <IconVolume size={13} />}
              </button>

              <button
                type="button"
                className="gp-icon-btn"
                onClick={handleScreenshot}
                title="截取当前 3D 画面保存到截图画廊"
                aria-label="截取游戏画面"
              >
                <IconCamera size={13} />
              </button>

              <button
                type="button"
                className="gp-icon-btn"
                onClick={handleRestart}
                title="重新开始一局"
                aria-label="重开一局"
              >
                <IconRefresh size={13} />
              </button>

              <button
                type="button"
                className={`gp-icon-btn ${immersive ? 'is-active' : ''}`}
                onClick={onToggleImmersive}
                title={immersive ? '退出沉浸全屏 (F11 / Esc)' : '进入沉浸全屏 (F11)'}
                aria-label="切换沉浸全屏"
              >
                <IconFullscreen size={13} />
              </button>

              <button
                type="button"
                className="gp-btn gp-btn-sm gp-btn-subtle"
                onClick={() => setStripHidden(true)}
                title="收起顶沿控制条"
              >
                收起条
              </button>

              <button
                type="button"
                className="gp-btn gp-btn-sm gp-btn-danger"
                onClick={() => {
                  const id = activeSlot.game.id;
                  closeGame(id);
                  onBackToDetail();
                }}
                title="彻底关闭游戏并释放 WebGL 显存"
              >
                <IconStop size={11} />
                <span>关闭</span>
              </button>
            </div>
          </div>
        )}

        {activeSlot && stripHidden && (
          <button
            type="button"
            className="gp-btn gp-btn-sm gp-stage-floating-toggle"
            onClick={() => setStripHidden(false)}
          >
            展开控制条{immersive ? ' (F11 退出全屏)' : ''}
          </button>
        )}

        <div className="gp-stage-canvas-wrap">
          {Object.values(slots).map((slot) => {
            const isActive = visible && slot.game.id === activeGameId;
            const url = transport.getGameStageUrl(slot.game, slot.nonce);
            return (
              <div
                key={`${slot.game.id}-${slot.nonce}`}
                className={`gp-stage-frame-slot ${isActive ? 'is-visible' : ''}`}
              >
                <iframe
                  ref={(el) => {
                    if (el) iframeRefs.current.set(slot.game.id, el);
                    else iframeRefs.current.delete(slot.game.id);
                  }}
                  className="gp-stage-iframe"
                  title={`${slot.game.name} (Three.js Pure Web)`}
                  src={url}
                  sandbox="allow-scripts allow-same-origin allow-pointer-lock allow-forms allow-modals allow-popups"
                  allow="autoplay; fullscreen; gamepad"
                />

                {isActive && slot.status === 'paused' && (
                  <div className="gp-stage-paused-veil">
                    <strong style={{ fontSize: 16 }}>游戏已暂停保活</strong>
                    <span style={{ fontSize: 12.5, opacity: 0.82 }}>
                      后台 WebGL 渲染已暂停以节省显存与电量
                    </span>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        type="button"
                        className="gp-btn gp-btn-primary"
                        onClick={() => resumeGame(slot.game.id)}
                      >
                        <IconPlay size={12} />
                        <span>继续游玩</span>
                      </button>
                      <button type="button" className="gp-btn" onClick={onBackToDetail}>
                        返回档案页
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  },
);

GameStageHostView.displayName = 'GameStageHostView';
