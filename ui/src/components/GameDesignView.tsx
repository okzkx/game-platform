import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  DESIGN_SECTIONS,
  arePromptsEqual,
  buildCombinedDesignMarkdown,
  countChars,
  countFilledSections,
  countTotalDesignChars,
  type PromptFieldKey,
  type PromptSectionMeta,
} from '../designPresets';
import type { HostBridge } from '../host/types';
import type { GamePlatformTransport } from '../transport';
import {
  EMPTY_DESIGN_PROMPTS,
  designSourceLabel,
  isPlayableGame,
  sourceKindLabel,
  type GameDesignPrompts,
  type GameDesignSource,
  type GameEntry,
  type GameRegistryData,
} from '../types';
import {
  IconArrowLeft,
  IconCheck,
  IconCopy,
  IconCube,
  IconDesign,
  IconFolder,
  IconLink,
  IconPlay,
  IconPlus,
  IconSpark,
  IconTrash,
  IconX,
} from './Icons';
import { MarkdownViewer } from './MarkdownViewer';

type DesignLayoutMode = 'all' | PromptFieldKey;
type SectionViewMode = 'edit' | 'preview';

interface GameDesignViewProps {
  game: GameEntry;
  transport: GamePlatformTransport;
  hostBridge: HostBridge;
  onPlay: (game: GameEntry) => void;
  onBackToDetail: () => void;
  onOpenCreateDesign: () => void;
  onEditGame: (game: GameEntry) => void;
  onRemoveGame: (game: GameEntry) => Promise<void>;
  onRegistryUpdated: (registry: GameRegistryData) => void;
  onNotify: (msg: string, tone?: 'info' | 'ok' | 'error') => void;
}

function formatSavedTime(ts: number): string {
  if (!ts) return '未保存过';
  const d = new Date(ts * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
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

function createInitialSectionModes(): Record<PromptFieldKey, SectionViewMode> {
  return {
    gameplayPrompt: 'edit',
    artAssetPrompt: 'edit',
    uiHudPrompt: 'edit',
    audioSoundscapePrompt: 'edit',
    techPlatformPrompt: 'edit',
  };
}

interface PromptSectionCardProps {
  section: PromptSectionMeta;
  gameId: string;
  gameName: string;
  value: string;
  disabled: boolean;
  isWide: boolean;
  mode: SectionViewMode;
  copied: boolean;
  onChangeMode: (mode: SectionViewMode) => void;
  onChangeValue: (next: string) => void;
  onCopy: () => void;
  onApplyText: (text: string, label: string) => void;
  transport: GamePlatformTransport;
  onNotify: (msg: string, tone?: 'info' | 'ok' | 'error') => void;
}

const PromptSectionCard: React.FC<PromptSectionCardProps> = ({
  section,
  gameId,
  gameName,
  value,
  disabled,
  isWide,
  mode,
  copied,
  onChangeMode,
  onChangeValue,
  onCopy,
  onApplyText,
  transport,
  onNotify,
}) => {
  const isEmpty = value.trim().length === 0;
  const chars = countChars(value);

  return (
    <section
      className={`gp-card gp-design-section-card ${isWide ? 'is-wide' : ''}`}
      aria-label={`${section.title}板块`}
    >
      <div className="gp-design-sec-head">
        <div className="gp-design-sec-title-wrap">
          <span className="gp-design-sec-index gp-mono">{section.indexLabel}</span>
          <div className="gp-design-sec-titles">
            <div className="gp-design-sec-title-line">
              <h3>{section.title}</h3>
              <span className="gp-design-owner-tag">{section.ownerLabel}</span>
            </div>
            <p>{section.subtitle}</p>
          </div>
        </div>

        <div className="gp-design-sec-tools">
          <span className="gp-pill gp-mono" title="非空白字数">
            {chars} 字
          </span>

          <div className="gp-design-mode-tabs" role="tablist" aria-label={`${section.title}模式`}>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'edit'}
              className={`gp-design-mode-tab ${mode === 'edit' ? 'is-active' : ''}`}
              onClick={() => onChangeMode('edit')}
            >
              编辑
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'preview'}
              className={`gp-design-mode-tab ${mode === 'preview' ? 'is-active' : ''}`}
              onClick={() => onChangeMode('preview')}
            >
              预览
            </button>
          </div>

          {isEmpty && section.quickPresets && section.quickPresets.length > 0 ? (
            section.quickPresets.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className="gp-btn gp-btn-sm gp-btn-subtle"
                disabled={disabled}
                onClick={() => onApplyText(preset.build(gameName), preset.label)}
                title={preset.description}
              >
                <IconSpark size={11} />
                <span>套用 {preset.label}</span>
              </button>
            ))
          ) : isEmpty ? (
            <button
              type="button"
              className="gp-btn gp-btn-sm gp-btn-subtle"
              disabled={disabled}
              onClick={() => onApplyText(section.template(gameName), `${section.title}框架`)}
              title={`为《${gameName}》填入${section.title}结构框架`}
            >
              <IconSpark size={11} />
              <span>填入框架</span>
            </button>
          ) : null}

          <button
            type="button"
            className={`gp-btn gp-btn-sm ${copied ? 'gp-btn-accent-soft' : ''}`}
            disabled={isEmpty}
            onClick={onCopy}
            title={`复制${section.title}`}
          >
            {copied ? <IconCheck size={11} /> : <IconCopy size={11} />}
            <span>{copied ? '已复制' : '复制'}</span>
          </button>
        </div>
      </div>

      <div className="gp-design-sec-body">
        {mode === 'edit' ? (
          <textarea
            className="gp-textarea gp-design-textarea"
            aria-label={section.title}
            placeholder={section.placeholder}
            value={value}
            disabled={disabled}
            spellCheck={false}
            onChange={(e) => onChangeValue(e.target.value)}
          />
        ) : isEmpty ? (
          <div className="gp-design-preview-empty">
            <p>「{section.title}」当前还没有内容。</p>
            <div
              style={{
                display: 'inline-flex',
                gap: 8,
                flexWrap: 'wrap',
                justifyContent: 'center',
              }}
            >
              <button
                type="button"
                className="gp-btn gp-btn-sm gp-btn-primary"
                disabled={disabled}
                onClick={() => onChangeMode('edit')}
              >
                开始撰写
              </button>
              {section.quickPresets && section.quickPresets.length > 0 ? (
                section.quickPresets.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className="gp-btn gp-btn-sm"
                    disabled={disabled}
                    onClick={() => {
                      onApplyText(preset.build(gameName), preset.label);
                      onChangeMode('edit');
                    }}
                  >
                    <IconSpark size={11} />
                    <span>套用 {preset.label}</span>
                  </button>
                ))
              ) : (
                <button
                  type="button"
                  className="gp-btn gp-btn-sm"
                  disabled={disabled}
                  onClick={() => {
                    onApplyText(section.template(gameName), `${section.title}框架`);
                    onChangeMode('edit');
                  }}
                >
                  <IconSpark size={11} />
                  <span>填入结构化框架</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="gp-design-preview-scroll">
            <MarkdownViewer
              gameId={gameId}
              content={value}
              transport={transport}
              onNotify={onNotify}
            />
          </div>
        )}
      </div>
    </section>
  );
};

export const GameDesignView: React.FC<GameDesignViewProps> = ({
  game,
  transport,
  hostBridge,
  onPlay,
  onBackToDetail,
  onOpenCreateDesign,
  onEditGame,
  onRemoveGame,
  onRegistryUpdated,
  onNotify,
}) => {
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState<GameDesignPrompts>({ ...EMPTY_DESIGN_PROMPTS });
  const [saved, setSaved] = useState<GameDesignPrompts>({ ...EMPTY_DESIGN_PROMPTS });
  const [source, setSource] = useState<GameDesignSource>('empty');
  const [updatedAt, setUpdatedAt] = useState(0);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [layoutMode, setLayoutMode] = useState<DesignLayoutMode>('all');
  const [sectionModes, setSectionModes] = useState<Record<PromptFieldKey, SectionViewMode>>(
    createInitialSectionModes,
  );
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // 纯提示词构想：后期原位关联游戏本体 + 移除确认
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkTarget, setLinkTarget] = useState('');
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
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
      // 切换游戏或离开设计页前自动补齐未落盘修改，避免丢失输入；若已有保存请求在飞，串行排队避免乱序覆盖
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
          onNotify('当前 5 块核心设计提示词已是最新保存状态', 'info');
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
            onNotify(`已保存「${game.name}」的 5 块核心游戏设计提示词`, 'ok');
          }
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (mountedRef.current) {
          setSaveState('error');
          setSaveError(msg);
          onNotify(`保存游戏设计失败：${msg}`, 'error');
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

  // Ctrl+S / Cmd+S 立即保存当前游戏设计（浮层弹窗/设置面板打开时不穿透）
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        !e.altKey &&
        e.key.toLowerCase() === 's'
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
  }, [flushSave]);

  const markCopied = (key: string) => {
    setCopiedKey(key);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedKey(null);
    }, 1600);
  };

  const handleCopySection = async (section: PromptSectionMeta) => {
    const content = draft[section.key];
    if (!content.trim()) return;
    const ok = await copyToClipboard(content);
    if (ok) {
      markCopied(section.key);
      onNotify(`已复制「${section.indexLabel} · ${section.title}」到剪贴板`, 'ok');
    } else {
      onNotify('复制失败，请手动选中文本复制', 'error');
    }
  };

  const handleCopyAll = async () => {
    const filled = countFilledSections(draft);
    if (filled === 0) {
      onNotify('5 块核心提示词目前均为空', 'info');
      return;
    }
    const combined = buildCombinedDesignMarkdown(game.name, draft);
    const ok = await copyToClipboard(combined);
    if (ok) {
      markCopied('all');
      onNotify(`已合并复制「${game.name}」的全部 5 块核心设计提示词`, 'ok');
    } else {
      onNotify('复制失败，请手动选中文本复制', 'error');
    }
  };

  const handleLinkSource = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = linkTarget.trim();
    if (!trimmed) return;
    setLinkBusy(true);
    setLinkError(null);
    try {
      await flushSave(false);
      const res = await transport.linkDesignSource(game.id, trimmed);
      onRegistryUpdated(res.registry);
      setLinkOpen(false);
      setLinkTarget('');
      await loadDesign();
      onNotify(`已将游戏本体原位关联至「${res.game.name}」，全部 5 块提示词已完整保留`, 'ok');
    } catch (err) {
      setLinkError(err instanceof Error ? err.message : String(err));
    } finally {
      setLinkBusy(false);
    }
  };

  const visibleSections =
    layoutMode === 'all'
      ? DESIGN_SECTIONS
      : DESIGN_SECTIONS.filter((s) => s.key === layoutMode);

  const filledCount = countFilledSections(draft);
  const totalChars = countTotalDesignChars(draft);

  return (
    <div className="gp-pane-scroll gp-scroll-col gp-design-page">
      {/* 顶部游戏设计档案上下文头卡 */}
      <section className="gp-card gp-design-hero">
        <div className="gp-design-hero-top">
          <div className="gp-design-hero-left">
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
                <IconCube size={20} />
              ) : (
                <IconDesign size={20} />
              )}
            </div>

            <div className="gp-design-title-block">
              <div className="gp-detail-badges">
                <span className="gp-pill is-accent">
                  <IconDesign size={11} />
                  <span>游戏设计</span>
                </span>
                <span className={`gp-pill ${playable ? '' : 'is-warn'}`}>
                  {sourceKindLabel(game.sourceKind)}
                </span>
                <span className="gp-pill">{game.category}</span>
                <span className={`gp-pill gp-mono ${filledCount === DESIGN_SECTIONS.length ? 'is-ok' : ''}`}>
                  已完成 {filledCount}/{DESIGN_SECTIONS.length} 块
                </span>
                <span className={`gp-pill ${source === 'saved' ? 'is-ok' : ''}`}>
                  {designSourceLabel(source)}
                </span>
                {saveState === 'saving' && <span className="gp-pill is-warn">保存中...</span>}
                {saveState !== 'saving' && isDirty && (
                  <span className="gp-pill is-warn">未保存修改</span>
                )}
                {saveState === 'error' && (
                  <span className="gp-pill" style={{ color: 'var(--st-danger)' }}>
                    保存失败
                  </span>
                )}
              </div>

              <h1 className="gp-design-title">{game.name}</h1>
              <p className="gp-design-sub">
                {game.subtitle ||
                  (playable
                    ? '按 5 块核心结构沉淀玩法、美术、UI/HUD、音频声景与技术工程提示词，直供双总监开发。'
                    : '纯提示词灵感构想——先完整记录 5 块核心开发提示词，后续做好游戏可随时原位关联。')}
                <span className="gp-design-meta-sep">·</span>
                <span className="gp-mono">
                  合计 {totalChars} 字 · 最近保存：{formatSavedTime(updatedAt)}
                </span>
              </p>
            </div>
          </div>

          <div className="gp-design-hero-actions">
            <button
              type="button"
              className="gp-btn gp-btn-subtle"
              onClick={onOpenCreateDesign}
              title="无需游戏本体，直接新建一条纯提示词灵感设计"
            >
              <IconPlus size={12} />
              <span>新建灵感</span>
            </button>

            <button
              type="button"
              className={`gp-btn ${copiedKey === 'all' ? 'gp-btn-accent-soft' : ''}`}
              disabled={!loaded || totalChars === 0}
              onClick={() => void handleCopyAll()}
              title="将 5 块核心提示词合并为完整 Markdown 复制"
            >
              {copiedKey === 'all' ? <IconCheck size={12} /> : <IconCopy size={12} />}
              <span>{copiedKey === 'all' ? '已复制全部' : '复制全部'}</span>
            </button>

            <button
              type="button"
              className={`gp-btn ${isDirty || saveState === 'error' ? 'gp-btn-primary' : ''}`}
              disabled={!loaded || Boolean(loadError) || saveState === 'saving'}
              onClick={() => void flushSave(true)}
              title="立即保存当前设计提示词 (Ctrl+S)"
            >
              <IconCheck size={12} />
              <span>
                {saveState === 'saving'
                  ? '保存中...'
                  : saveState === 'error'
                    ? '重试保存'
                    : isDirty
                      ? '保存设计'
                      : '已保存'}
              </span>
            </button>

            {playable ? (
              <>
                <button type="button" className="gp-btn gp-btn-subtle" onClick={onBackToDetail}>
                  <IconArrowLeft size={12} />
                  <span>返回档案</span>
                </button>
                <button
                  type="button"
                  className="gp-btn gp-btn-primary"
                  onClick={() => onPlay(game)}
                >
                  <IconPlay size={12} />
                  <span>立即开玩</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className={`gp-btn ${linkOpen ? 'gp-btn-accent-soft' : ''}`}
                  onClick={() => {
                    setLinkOpen((v) => !v);
                    setLinkError(null);
                  }}
                  title="做好游戏后，把本地目录、HTML 文件或开发服 URL 原位关联到此灵感"
                >
                  <IconLink size={12} />
                  <span>关联游戏本体</span>
                </button>
                <button
                  type="button"
                  className="gp-btn gp-btn-subtle"
                  onClick={() => onEditGame(game)}
                >
                  编辑信息
                </button>
                {confirmRemove ? (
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
                    title="从清册移出该灵感条目"
                    aria-label={`移出 ${game.name}`}
                    onClick={() => setConfirmRemove(true)}
                  >
                    <IconTrash size={13} />
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {/* 布局与 5 块切换栏：默认对称 2+2+1 全览五块，也可单块全宽专注撰写 */}
        <div className="gp-design-bar">
          <div className="gp-design-layout-tabs" role="tablist" aria-label="设计板块视图切换">
            <button
              type="button"
              role="tab"
              aria-selected={layoutMode === 'all'}
              className={`gp-design-layout-tab ${layoutMode === 'all' ? 'is-active' : ''}`}
              onClick={() => setLayoutMode('all')}
            >
              全览（{DESIGN_SECTIONS.length}）
            </button>
            {DESIGN_SECTIONS.map((sec) => {
              const hasContent = draft[sec.key].trim().length > 0;
              return (
                <button
                  key={sec.key}
                  type="button"
                  role="tab"
                  aria-selected={layoutMode === sec.key}
                  className={`gp-design-layout-tab ${layoutMode === sec.key ? 'is-active' : ''}`}
                  onClick={() => setLayoutMode(sec.key)}
                  title={`${sec.indexLabel} · ${sec.title}（${sec.ownerLabel}）`}
                >
                  <span
                    className={`gp-design-tab-dot ${hasContent ? 'is-filled' : ''}`}
                    aria-hidden="true"
                  />
                  <span>
                    {sec.indexLabel} {sec.shortLabel}
                  </span>
                </button>
              );
            })}
          </div>

          <span className="gp-settings-hint">
            自动保存 + <span className="gp-kbd">Ctrl + S</span> 立即落盘 · 私有目录隔离保存，绝不改游戏源码
          </span>
        </div>

        {/* 纯提示词构想：展开原位关联本地目录 / HTML / URL 表单 */}
        {!playable && linkOpen && (
          <form className="gp-design-link-box" onSubmit={(e) => void handleLinkSource(e)}>
            <div className="gp-design-link-head">
              <div>
                <strong>制作完成后原位关联游戏本体</strong>
                <span className="gp-settings-hint" style={{ marginLeft: 8 }}>
                  支持本地目录、单文件 `.html` 或开发服 URL；关联后完整保留你的全部 5 块核心提示词。
                </span>
              </div>
              <button
                type="button"
                className="gp-icon-btn"
                aria-label="收起关联面板"
                onClick={() => setLinkOpen(false)}
              >
                <IconX size={12} />
              </button>
            </div>

            <div className="gp-design-link-row">
              <input
                type="text"
                className="gp-input gp-mono"
                aria-label="关联游戏路径或 URL"
                placeholder="例如 D:\Games\my-three-game、C:\demo\game.html 或 http://localhost:5173"
                value={linkTarget}
                onChange={(e) => setLinkTarget(e.target.value)}
              />
              {hostBridge.canPickFiles && (
                <>
                  <button
                    type="button"
                    className="gp-btn"
                    onClick={async () => {
                      const chosen = await hostBridge.pickDirectory('选择已制作完成的游戏目录');
                      if (chosen) setLinkTarget(chosen);
                    }}
                  >
                    <IconFolder size={12} />
                    <span>选目录</span>
                  </button>
                  <button
                    type="button"
                    className="gp-btn gp-btn-subtle"
                    onClick={async () => {
                      const chosen = await hostBridge.pickHtmlFile('选择单文件 HTML 游戏');
                      if (chosen) setLinkTarget(chosen);
                    }}
                  >
                    <span>选 HTML</span>
                  </button>
                </>
              )}
              <button
                type="submit"
                className="gp-btn gp-btn-primary"
                disabled={linkBusy || !linkTarget.trim()}
              >
                <IconLink size={12} />
                <span>{linkBusy ? '关联中...' : '确认关联'}</span>
              </button>
            </div>
            {linkError && <div className="gp-design-inline-err">{linkError}</div>}
          </form>
        )}

        {saveError && (
          <div className="gp-design-inline-err">
            保存失败（未丢失当前输入）：{saveError}
          </div>
        )}
      </section>

      {/* 读取异常显式提示与重试 */}
      {loadError ? (
        <section className="gp-card">
          <div className="gp-empty-inline" style={{ padding: 24 }}>
            <p style={{ margin: '0 0 10px' }}>读取「{game.name}」的游戏设计失败：{loadError}</p>
            <button type="button" className="gp-btn gp-btn-primary" onClick={() => void loadDesign()}>
              重新加载
            </button>
          </div>
        </section>
      ) : (
        <div className={`gp-design-grid ${layoutMode !== 'all' ? 'is-focus' : ''}`}>
          {visibleSections.map((section) => (
            <PromptSectionCard
              key={section.key}
              section={section}
              gameId={game.id}
              gameName={game.name}
              value={draft[section.key]}
              disabled={!loaded}
              isWide={layoutMode === 'all' && section.key === 'techPlatformPrompt'}
              mode={sectionModes[section.key]}
              copied={copiedKey === section.key}
              onChangeMode={(mode) =>
                setSectionModes((prev) => ({ ...prev, [section.key]: mode }))
              }
              onChangeValue={(next) =>
                setDraft((prev) => ({ ...prev, [section.key]: next }))
              }
              onCopy={() => void handleCopySection(section)}
              onApplyText={(text, label) => {
                setDraft((prev) => ({
                  ...prev,
                  [section.key]: text,
                }));
                onNotify(`已填入「${label}」`, 'ok');
              }}
              transport={transport}
              onNotify={onNotify}
            />
          ))}
        </div>
      )}
    </div>
  );
};
