import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  DESIGN_SECTIONS,
  arePromptsEqual,
  countFilledSections,
} from '../designPresets';
import type { HostBridge } from '../host/types';
import type { GamePlatformTransport } from '../transport';
import {
  EMPTY_DESIGN_PROMPTS,
  formatScore,
  isPlayableGame,
  sourceKindLabel,
  type ActiveGameInstance,
  type GameDesignPrompts,
  type GameDesignSource,
  type GameEntry,
  type GameRegistryData,
  type ProjectTab,
} from '../types';
import {
  IconActivity,
  IconCheck,
  IconCube,
  IconDesign,
  IconGamepad,
  IconPin,
  IconPinFilled,
  IconPlay,
  IconPlus,
  IconSpark,
  IconStar,
  IconStarFilled,
  IconStop,
  IconTrash,
} from './Icons';
import { ProjectDevTab } from './project/ProjectDevTab';
import { ProjectIdeaTab } from './project/ProjectIdeaTab';
import { ProjectPromptsTab } from './project/ProjectPromptsTab';

interface ProjectWorkbenchViewProps {
  game: GameEntry;
  allGames: GameEntry[];
  activeTab: ProjectTab;
  activeInstance?: ActiveGameInstance;
  stageActiveForThisGame: boolean;
  immersive: boolean;
  transport: GamePlatformTransport;
  hostBridge: HostBridge;
  onSelectTab: (tab: ProjectTab) => void;
  onPlay: (game: GameEntry) => void;
  onCloseInstance: (gameId: string) => void;
  onTogglePin: (gameId: string) => void;
  onToggleFavorite: (gameId: string) => void;
  onEditGame: (game: GameEntry) => void;
  onRemoveGame: (game: GameEntry) => Promise<void>;
  onOpenCreateIdea: () => void;
  onOpenTemplateModal: () => void;
  onOpenPromptGuide?: () => void;
  onRegistryUpdated: (registry: GameRegistryData, nextSelectedId?: string) => void;
  onOpenFolder?: (path: string) => void;
  onNotify: (msg: string, tone?: 'info' | 'ok' | 'error') => void;
  renderRecordsTab?: () => React.ReactNode;
}

async function copyToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // 回退至 execCommand
    }
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

export const ProjectWorkbenchView: React.FC<ProjectWorkbenchViewProps> = ({
  game,
  allGames,
  activeTab,
  activeInstance,
  stageActiveForThisGame,
  immersive,
  transport,
  hostBridge,
  onSelectTab,
  onPlay,
  onCloseInstance,
  onTogglePin,
  onToggleFavorite,
  onEditGame,
  onRemoveGame,
  onOpenCreateIdea,
  onOpenTemplateModal,
  onOpenPromptGuide,
  onRegistryUpdated,
  onOpenFolder,
  onNotify,
  renderRecordsTab,
}) => {
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState<GameDesignPrompts>({ ...EMPTY_DESIGN_PROMPTS });
  const [saved, setSaved] = useState<GameDesignPrompts>({ ...EMPTY_DESIGN_PROMPTS });
  const [source, setSource] = useState<GameDesignSource>('empty');
  const [updatedAt, setUpdatedAt] = useState(0);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const mountedRef = useRef(true);
  const debounceTimerRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const saveInFlightRef = useRef(false);
  const inFlightPromiseRef = useRef<Promise<unknown> | null>(null);
  const pendingResaveRef = useRef(false);
  const skipAutoSaveRef = useRef(false);
  const latestRef = useRef({
    gameId: game.id,
    loaded: false,
    loadError: null as string | null,
    draft: { ...EMPTY_DESIGN_PROMPTS },
    saved: { ...EMPTY_DESIGN_PROMPTS },
  });

  const playable = isPlayableGame(game);
  const isDirty = loaded && !loadError && !arePromptsEqual(draft, saved);

  latestRef.current = {
    gameId: game.id,
    loaded,
    loadError,
    draft,
    saved,
  };

  const loadDesign = useCallback(async () => {
    setLoaded(false);
    setLoadError(null);
    setSaveState('idle');
    setSaveError(null);
    try {
      const doc = await transport.getGameDesign(game.id);
      if (!mountedRef.current) return;
      const initial: GameDesignPrompts = {
        ideaBrief: doc.ideaBrief ?? '',
        promptTechniqueNotes: doc.promptTechniqueNotes ?? '',
        gameplayPrompt: doc.gameplayPrompt ?? '',
        artAssetPrompt: doc.artAssetPrompt ?? '',
        uiHudPrompt: doc.uiHudPrompt ?? '',
        audioSoundscapePrompt: doc.audioSoundscapePrompt ?? '',
        techPlatformPrompt: doc.techPlatformPrompt ?? '',
      };
      setDraft(initial);
      setSaved(initial);
      setSource(doc.source ?? 'empty');
      setUpdatedAt(doc.updatedAt ?? 0);
      setLoaded(true);
    } catch (e) {
      if (!mountedRef.current) return;
      setLoadError(e instanceof Error ? e.message : String(e));
    }
  }, [game.id, transport]);

  useEffect(() => {
    mountedRef.current = true;
    void loadDesign();
    return () => {
      mountedRef.current = false;
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
      const snap = latestRef.current;
      const dirtyOnUnmount =
        !skipAutoSaveRef.current &&
        snap.loaded &&
        !snap.loadError &&
        !arePromptsEqual(snap.draft, snap.saved);
      if (dirtyOnUnmount) {
        const finalSave = () => {
          void transport.saveGameDesign(snap.gameId, { ...snap.draft }).catch(() => {});
        };
        if (inFlightPromiseRef.current) {
          void inFlightPromiseRef.current.finally(finalSave);
        } else {
          finalSave();
        }
      }
    };
  }, [loadDesign, transport]);

  const flushSave = useCallback(
    async (manualFeedback: boolean) => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      const snap = latestRef.current;
      if (skipAutoSaveRef.current || !snap.loaded || snap.loadError) return;
      if (arePromptsEqual(snap.draft, snap.saved)) {
        if (manualFeedback) {
          onNotify('当前创意与 5 块核心提示词已是最新保存状态', 'info');
        }
        return;
      }
      if (saveInFlightRef.current) {
        pendingResaveRef.current = true;
        return;
      }

      saveInFlightRef.current = true;
      if (mountedRef.current) {
        setSaveState('saving');
        setSaveError(null);
      }

      const payload: GameDesignPrompts = { ...snap.draft };
      const req = transport.saveGameDesign(snap.gameId, payload);
      inFlightPromiseRef.current = req;
      try {
        const doc = await req;
        if (mountedRef.current) {
          setSaved(payload);
          setSource(doc.source);
          setUpdatedAt(doc.updatedAt);
          setSaveState('saved');
          setSaveError(null);
          if (manualFeedback) {
            onNotify(`已保存「${game.name}」的创意与提示词档案`, 'ok');
          }
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (mountedRef.current) {
          setSaveState('error');
          setSaveError(msg);
          onNotify(`保存设计档案失败：${msg}`, 'error');
        }
      } finally {
        saveInFlightRef.current = false;
        inFlightPromiseRef.current = null;
        if (pendingResaveRef.current && mountedRef.current && !skipAutoSaveRef.current) {
          pendingResaveRef.current = false;
          void flushSave(false);
        }
      }
    },
    [game.name, onNotify, transport],
  );

  // 输入停止 1.2 秒后自动防抖保存
  useEffect(() => {
    if (!isDirty || skipAutoSaveRef.current) return;
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      void flushSave(false);
    }, 1200);
    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, [isDirty, draft, flushSave]);

  // Ctrl+S / Cmd+S 在创意页或提示词页立即保存
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        !e.altKey &&
        e.key.toLowerCase() === 's' &&
        (activeTab === 'idea' || activeTab === 'prompts')
      ) {
        if (document.querySelector('.gp-modal-backdrop, .gp-settings-backdrop')) {
          return;
        }
        e.preventDefault();
        void flushSave(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab, flushSave]);

  const handleCopyText = async (text: string, label: string, key = 'copy') => {
    if (!text.trim()) return;
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedKey(key);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedKey(null), 1600);
      onNotify(`已复制「${label}」到剪贴板`, 'ok');
    } else {
      onNotify('复制失败，请手动选中文本复制', 'error');
    }
  };

  const handleFieldChange = (field: keyof GameDesignPrompts, next: string) => {
    setDraft((prev) => ({ ...prev, [field]: next }));
  };

  const filledPrompts = countFilledSections(draft);
  const hasIdea = draft.ideaBrief.trim().length > 0;

  // 若当前处于沉浸全屏游玩态，头部与五页条自动退让给 100% 3D 舞台
  if (immersive && stageActiveForThisGame) {
    return null;
  }

  return (
    <div className={`gp-proj-shell ${stageActiveForThisGame ? 'is-stage-below' : ''}`}>
      {/* 紧凑项目头部 + 同项目内五页全生命周期流程栏 */}
      <header className="gp-proj-header">
        <div className="gp-proj-header-top">
          <div className="gp-proj-identity">
            <div
              className="gp-design-thumb"
              style={{
                borderColor: `color-mix(in srgb, ${game.accentColor || '#1b568e'} 38%, var(--border))`,
                background: `linear-gradient(135deg, color-mix(in srgb, ${game.accentColor || '#1b568e'} 18%, var(--bg-canvas)), var(--bg-elevated))`,
              }}
            >
              {game.coverDataUrl ? (
                <img src={game.coverDataUrl} alt={`${game.name} 封面`} />
              ) : playable ? (
                <IconCube size={19} />
              ) : (
                <IconDesign size={19} />
              )}
            </div>

            <div className="gp-proj-title-wrap">
              <div className="gp-proj-title-row">
                <h1 className="gp-proj-title">{game.name}</h1>
                <span className={`gp-pill ${playable ? 'is-accent' : 'is-warn'}`}>
                  {sourceKindLabel(game.sourceKind)}
                </span>
                <span className="gp-pill">{game.category}</span>
                {activeInstance && (
                  <span
                    className={`gp-pill ${
                      activeInstance.status === 'playing' ? 'is-ok' : 'is-warn'
                    }`}
                  >
                    {activeInstance.status === 'playing'
                      ? `运行中 · ${activeInstance.fps || 60} FPS`
                      : '后台保活暂停'}
                  </span>
                )}
              </div>
              <p className="gp-proj-subtitle">
                {game.subtitle ||
                  game.description ||
                  '同一项目内贯通创意、提示词、AI 开发、运行游玩与数据记录。'}
              </p>
            </div>
          </div>

          <div className="gp-proj-actions">
            {playable ? (
              <button
                type="button"
                className="gp-btn gp-btn-primary"
                onClick={() => onPlay(game)}
              >
                <IconPlay size={12} />
                <span>{activeInstance ? '返回 3D 游戏舞台' : '立即开玩'}</span>
              </button>
            ) : (
              <button
                type="button"
                className="gp-btn gp-btn-primary"
                onClick={() => onSelectTab('dev')}
              >
                <IconSpark size={12} />
                <span>关联游戏本体</span>
              </button>
            )}

            {activeInstance && (
              <button
                type="button"
                className="gp-btn gp-btn-sm gp-btn-danger"
                onClick={() => onCloseInstance(game.id)}
              >
                <IconStop size={11} />
                <span>关闭释放显存</span>
              </button>
            )}

            <button
              type="button"
              className={`gp-icon-btn ${game.favorite ? 'is-active' : ''}`}
              title={game.favorite ? '取消收藏' : '收藏项目'}
              aria-label={game.favorite ? '已收藏' : '收藏'}
              onClick={() => onToggleFavorite(game.id)}
            >
              {game.favorite ? <IconStarFilled size={13} /> : <IconStar size={13} />}
            </button>

            <button
              type="button"
              className={`gp-icon-btn ${game.pinned ? 'is-active' : ''}`}
              title={game.pinned ? '取消置顶' : '置顶项目'}
              aria-label={game.pinned ? '已置顶' : '置顶'}
              onClick={() => onTogglePin(game.id)}
            >
              {game.pinned ? <IconPinFilled size={13} /> : <IconPin size={13} />}
            </button>

            <button
              type="button"
              className="gp-btn gp-btn-sm gp-btn-subtle"
              onClick={() => onEditGame(game)}
            >
              编辑信息
            </button>

            {game.sourceKind !== 'builtin' &&
              (confirmRemove ? (
                <div style={{ display: 'inline-flex', gap: 4 }}>
                  <button
                    type="button"
                    className="gp-btn gp-btn-sm gp-btn-danger"
                    onClick={() => {
                      setConfirmRemove(false);
                      skipAutoSaveRef.current = true;
                      if (debounceTimerRef.current !== null) {
                        window.clearTimeout(debounceTimerRef.current);
                        debounceTimerRef.current = null;
                      }
                      void onRemoveGame(game).catch((err) => {
                        skipAutoSaveRef.current = false;
                        onNotify(
                          `移出失败：${err instanceof Error ? err.message : String(err)}`,
                          'error',
                        );
                      });
                    }}
                  >
                    确认移出
                  </button>
                  <button
                    type="button"
                    className="gp-btn gp-btn-sm"
                    onClick={() => setConfirmRemove(false)}
                  >
                    取消
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="gp-icon-btn"
                  title="仅从清册移出（绝不删除磁盘源码）"
                  aria-label={`移出 ${game.name}`}
                  onClick={() => setConfirmRemove(true)}
                >
                  <IconTrash size={13} />
                </button>
              ))}
          </div>
        </div>

        {/* 五页全生命周期流程页签栏 */}
        <nav className="gp-proj-flow-bar" role="tablist" aria-label="单项目五页流程">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'idea'}
            className={`gp-proj-flow-tab ${activeTab === 'idea' ? 'is-active' : ''}`}
            onClick={() => onSelectTab('idea')}
          >
            <span className="gp-proj-step-num gp-mono">01</span>
            <span>创意先行</span>
            <span className={`gp-design-tab-dot ${hasIdea ? 'is-filled' : ''}`} aria-hidden="true" />
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'prompts'}
            className={`gp-proj-flow-tab ${activeTab === 'prompts' ? 'is-active' : ''}`}
            onClick={() => onSelectTab('prompts')}
          >
            <span className="gp-proj-step-num gp-mono">02</span>
            <span>提示词工坊</span>
            <span className={`gp-proj-tab-badge gp-mono ${filledPrompts === DESIGN_SECTIONS.length ? 'is-ok' : ''}`}>
              {filledPrompts}/{DESIGN_SECTIONS.length}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'dev'}
            className={`gp-proj-flow-tab ${activeTab === 'dev' ? 'is-active' : ''}`}
            onClick={() => onSelectTab('dev')}
          >
            <span className="gp-proj-step-num gp-mono">03</span>
            <span>AI 开发</span>
            <span className={`gp-proj-tab-badge ${playable ? 'is-ok' : ''}`}>
              {playable ? '已就绪' : '待关联'}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'play'}
            className={`gp-proj-flow-tab ${activeTab === 'play' ? 'is-active' : ''}`}
            onClick={() => {
              if (playable) {
                onPlay(game);
              } else {
                onSelectTab('play');
              }
            }}
          >
            <span className="gp-proj-step-num gp-mono">04</span>
            <span>运行游玩</span>
            <span
              className={`gp-proj-tab-badge gp-mono ${
                activeInstance?.status === 'playing' ? 'is-ok' : ''
              }`}
            >
              {activeInstance
                ? activeInstance.status === 'playing'
                  ? `${activeInstance.fps || 60} FPS`
                  : '保活'
                : playable
                  ? '3D'
                  : '待开发'}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'records'}
            className={`gp-proj-flow-tab ${activeTab === 'records' ? 'is-active' : ''}`}
            onClick={() => onSelectTab('records')}
          >
            <span className="gp-proj-step-num gp-mono">05</span>
            <span>数据记录</span>
            <span className="gp-proj-tab-badge gp-mono">
              {game.bestScore != null ? formatScore(game.bestScore) : '记录'}
            </span>
          </button>
        </nav>
      </header>

      {/* 当 04 运行游玩且 3D 舞台正激活展示时，下方空间交给常驻挂载的 GameStageHostView */}
      {!stageActiveForThisGame && (
        <div className="gp-proj-body">
          {activeTab === 'idea' && (
            <ProjectIdeaTab
              game={game}
              ideaBrief={draft.ideaBrief}
              loaded={loaded}
              isDirty={isDirty}
              saveState={saveState}
              transport={transport}
              onChangeIdeaBrief={(next) => handleFieldChange('ideaBrief', next)}
              onSaveNow={() => void flushSave(true)}
              onCopyText={(text, label) => void handleCopyText(text, label, 'idea')}
              onOpenCreateIdea={onOpenCreateIdea}
              onGoToPrompts={() => onSelectTab('prompts')}
              onNotify={onNotify}
            />
          )}

          {activeTab === 'prompts' && (
            <ProjectPromptsTab
              game={game}
              draft={draft}
              loaded={loaded}
              loadError={loadError}
              source={source}
              updatedAt={updatedAt}
              isDirty={isDirty}
              saveState={saveState}
              saveError={saveError}
              transport={transport}
              onChangeField={handleFieldChange}
              onSaveNow={() => void flushSave(true)}
              onReload={() => void loadDesign()}
              onCopyText={(text, label, key) => void handleCopyText(text, label, key)}
              copiedKey={copiedKey}
              onGoToDev={() => onSelectTab('dev')}
              onOpenPromptGuide={onOpenPromptGuide}
              onNotify={onNotify}
            />
          )}

          {activeTab === 'dev' && (
            <ProjectDevTab
              game={game}
              allGames={allGames}
              transport={transport}
              hostBridge={hostBridge}
              onPlay={onPlay}
              onOpenTemplateModal={onOpenTemplateModal}
              onRegistryUpdated={onRegistryUpdated}
              onBeforeLinkOrMerge={async () => {
                await flushSave(false);
              }}
              onOpenFolder={onOpenFolder}
              onNotify={onNotify}
            />
          )}

          {activeTab === 'play' && (
            <div className="gp-pane-scroll gp-scroll-col gp-proj-tab-scroll">
              {playable ? (
                <section className="gp-card gp-proj-play-gate">
                  <div className="gp-proj-play-cover">
                    {game.coverDataUrl ? (
                      <img src={game.coverDataUrl} alt={`${game.name} 封面`} />
                    ) : (
                      <IconGamepad size={34} />
                    )}
                  </div>
                  <h2>{game.name}</h2>
                  <p className="gp-hero-sub">
                    {game.subtitle || '点击下方按钮在隔离纯 Web 3D 舞台中立即启动运行。'}
                  </p>
                  <button
                    type="button"
                    className="gp-btn gp-btn-primary"
                    style={{ height: 36, padding: '0 18px', fontSize: 13 }}
                    onClick={() => onPlay(game)}
                  >
                    <IconPlay size={13} />
                    <span>{activeInstance ? '返回 3D 游戏舞台' : '启动 3D 游戏舞台'}</span>
                  </button>
                </section>
              ) : (
                <section className="gp-card gp-proj-play-gate">
                  <span className="gp-pill is-warn">尚未关联可运行代码本体</span>
                  <h2>《{game.name}》还在创意与设计孵化阶段</h2>
                  <p className="gp-hero-sub">
                    按顺序沉淀创意简报与 5 块提示词，完成 AI 开发后在「03 AI 开发」原位关联目录或合体至内置项目，即可在此直接运行游玩。
                  </p>
                  <div className="gp-proj-stage-checklist">
                    <button
                      type="button"
                      className="gp-btn"
                      onClick={() => onSelectTab('idea')}
                    >
                      <IconCheck size={12} />
                      <span>01 创意先行（{hasIdea ? '已填写' : '待完善'}）</span>
                    </button>
                    <button
                      type="button"
                      className="gp-btn"
                      onClick={() => onSelectTab('prompts')}
                    >
                      <IconDesign size={12} />
                      <span>
                        02 提示词工坊（{filledPrompts}/{DESIGN_SECTIONS.length}）
                      </span>
                    </button>
                    <button
                      type="button"
                      className="gp-btn gp-btn-primary"
                      onClick={() => onSelectTab('dev')}
                    >
                      <IconPlus size={12} />
                      <span>前往 03 AI 开发关联本体</span>
                    </button>
                  </div>
                </section>
              )}
            </div>
          )}

          {activeTab === 'records' &&
            (renderRecordsTab ? (
              renderRecordsTab()
            ) : (
              <div className="gp-pane-scroll gp-scroll-col gp-proj-tab-scroll">
                <section className="gp-card">
                  <div className="gp-card-head">
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <IconActivity size={14} />
                      <h3>项目数据记录</h3>
                    </div>
                  </div>
                  <div className="gp-empty-inline">正在准备项目数据记录面板...</div>
                </section>
              </div>
            ))}
        </div>
      )}
    </div>
  );
};
