import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { HostBridge } from '../host/types';
import type { GamePlatformTransport } from '../transport';
import {
  designSourceLabel,
  isPlayableGame,
  sourceKindLabel,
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

type PromptFieldKey = 'gameplayPrompt' | 'artAssetPrompt';
type DesignLayoutMode = 'split' | PromptFieldKey;
type SectionViewMode = 'edit' | 'preview';

interface PromptSectionMeta {
  key: PromptFieldKey;
  indexLabel: string;
  title: string;
  subtitle: string;
  placeholder: string;
  template: (gameName: string) => string;
}

const DESIGN_SECTIONS: readonly PromptSectionMeta[] = [
  {
    key: 'gameplayPrompt',
    indexLabel: '01',
    title: '玩法提示词',
    subtitle: '核心循环、操控手感、关卡节奏、计分规则与正反馈机制',
    placeholder:
      '在这里记录给 AI 或自己参考的玩法设计提示词，支持 Markdown 标题与列表……\n\n例如：\n- 核心循环：一局 2 分钟的 3D 动作/解谜体验\n- 操控方式：键盘 / 鼠标交互与即时反馈\n- 难度推进与高分激励：连击倍率、道具与存档节点',
    template: (gameName) =>
      `## 核心玩法定位\n为《${gameName}》设计清晰紧凑的单局核心循环与即时正反馈。\n\n## 操控手感与核心机制\n- **主操控键位**：明确移动/动作/交互键位及容错手感。\n- **核心机制与变数**：列出 2～3 个推动局势变化的障碍、机关或道具。\n- **难度与节奏**：随时间或关卡递增挑战，始终保留可预判的操作空间。\n\n## 计分、音效与存档\n- 明确得分与连击倍率规则，局末接入高分榜与关键进度存档。`,
  },
  {
    key: 'artAssetPrompt',
    indexLabel: '02',
    title: '美术资产提示词',
    subtitle: '视觉风格、配色材质、3D 模型几何、光影氛围与 UI 资产规范',
    placeholder:
      '在这里记录视觉与美术资产生成提示词，支持 Markdown……\n\n例如：\n- 整体风格：低多边形手账木质 / 复古赛博光轨 / 极简暖纸等距 3D\n- 主辅色板与材质：粗糙度、金属度、自发光对比\n- 3D 资产清单：主角模型、场景模块、特效粒子、镜头与光照',
    template: (gameName) =>
      `## 整体视觉风格\n为《${gameName}》设定统一的美术主题、镜头视角与空间景深层次。\n\n## 色板与材质定义\n- **主色与环境底色**：区分背景氛围色与前景高辨识度交互元素。\n- **材质质感**：明确哑光漫反射、金属高光或自发光点缀的比例。\n\n## 3D 资产与特效清单\n- **主角与关键道具**：轮廓一眼可辨的轻量程序化几何或低模资产。\n- **场景与光照**：环境光 + 主方向光 + 柔和阴影，兼顾 60 FPS 流畅渲染。`,
  },
] as const;

interface PromptDraft {
  gameplayPrompt: string;
  artAssetPrompt: string;
}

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

function countChars(text: string): number {
  return text.replace(/\s/g, '').length;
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

interface PromptSectionCardProps {
  section: PromptSectionMeta;
  gameId: string;
  gameName: string;
  value: string;
  disabled: boolean;
  mode: SectionViewMode;
  copied: boolean;
  onChangeMode: (mode: SectionViewMode) => void;
  onChangeValue: (next: string) => void;
  onCopy: () => void;
  onInsertTemplate: () => void;
  transport: GamePlatformTransport;
  onNotify: (msg: string, tone?: 'info' | 'ok' | 'error') => void;
}

const PromptSectionCard: React.FC<PromptSectionCardProps> = ({
  section,
  gameId,
  gameName,
  value,
  disabled,
  mode,
  copied,
  onChangeMode,
  onChangeValue,
  onCopy,
  onInsertTemplate,
  transport,
  onNotify,
}) => {
  const isEmpty = value.trim().length === 0;
  const chars = countChars(value);

  return (
    <section className="gp-card gp-design-section-card" aria-label={`${section.title}板块`}>
      <div className="gp-design-sec-head">
        <div className="gp-design-sec-title-wrap">
          <span className="gp-design-sec-index gp-mono">{section.indexLabel}</span>
          <div className="gp-design-sec-titles">
            <h3>{section.title}</h3>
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

          {isEmpty && (
            <button
              type="button"
              className="gp-btn gp-btn-sm gp-btn-subtle"
              disabled={disabled}
              onClick={onInsertTemplate}
              title={`为《${gameName}》填入${section.title}结构框架`}
            >
              <IconSpark size={11} />
              <span>填入框架</span>
            </button>
          )}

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
            <div style={{ display: 'inline-flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
              <button
                type="button"
                className="gp-btn gp-btn-sm gp-btn-primary"
                disabled={disabled}
                onClick={() => onChangeMode('edit')}
              >
                开始撰写
              </button>
              <button
                type="button"
                className="gp-btn gp-btn-sm"
                disabled={disabled}
                onClick={() => {
                  onInsertTemplate();
                  onChangeMode('edit');
                }}
              >
                <IconSpark size={11} />
                <span>填入结构化框架</span>
              </button>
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
  const [draft, setDraft] = useState<PromptDraft>({ gameplayPrompt: '', artAssetPrompt: '' });
  const [saved, setSaved] = useState<PromptDraft>({ gameplayPrompt: '', artAssetPrompt: '' });
  const [source, setSource] = useState<GameDesignSource>('empty');
  const [updatedAt, setUpdatedAt] = useState(0);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [layoutMode, setLayoutMode] = useState<DesignLayoutMode>('split');
  const [sectionModes, setSectionModes] = useState<Record<PromptFieldKey, SectionViewMode>>({
    gameplayPrompt: 'edit',
    artAssetPrompt: 'edit',
  });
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
    draft: { gameplayPrompt: '', artAssetPrompt: '' },
    saved: { gameplayPrompt: '', artAssetPrompt: '' },
  });

  const playable = isPlayableGame(game);
  const isDirty =
    loaded &&
    !loadError &&
    (draft.gameplayPrompt !== saved.gameplayPrompt ||
      draft.artAssetPrompt !== saved.artAssetPrompt);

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
      const initial: PromptDraft = {
        gameplayPrompt: doc.gameplayPrompt ?? '',
        artAssetPrompt: doc.artAssetPrompt ?? '',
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
        (snap.draft.gameplayPrompt !== snap.saved.gameplayPrompt ||
          snap.draft.artAssetPrompt !== snap.saved.artAssetPrompt);
      if (dirtyOnUnmount) {
        const finalSave = () => {
          void transport
            .saveGameDesign(snap.gameId, snap.draft.gameplayPrompt, snap.draft.artAssetPrompt)
            .catch(() => {});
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
      const dirtyNow =
        snap.draft.gameplayPrompt !== snap.saved.gameplayPrompt ||
        snap.draft.artAssetPrompt !== snap.saved.artAssetPrompt;
      if (!dirtyNow) {
        if (manualFeedback) {
          onNotify('当前设计提示词已是最新保存状态', 'info');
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

      const payload = { ...snap.draft };
      const req = transport.saveGameDesign(
        snap.gameId,
        payload.gameplayPrompt,
        payload.artAssetPrompt,
      );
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
            onNotify(`已保存「${game.name}」的游戏设计提示词`, 'ok');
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
  }, [isDirty, draft.gameplayPrompt, draft.artAssetPrompt, flushSave]);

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
      onNotify(`已复制「${section.title}」到剪贴板`, 'ok');
    } else {
      onNotify('复制失败，请手动选中文本复制', 'error');
    }
  };

  const handleCopyAll = async () => {
    const gp = draft.gameplayPrompt.trim();
    const art = draft.artAssetPrompt.trim();
    if (!gp && !art) {
      onNotify('玩法提示词与美术资产提示词目前均为空', 'info');
      return;
    }
    const combined = [
      `# ${game.name} · 游戏设计`,
      '',
      '## 1. 玩法提示词',
      '',
      gp || '（尚未填写）',
      '',
      '## 2. 美术资产提示词',
      '',
      art || '（尚未填写）',
      '',
    ].join('\n');
    const ok = await copyToClipboard(combined);
    if (ok) {
      markCopied('all');
      onNotify(`已合并复制「${game.name}」的全部设计提示词`, 'ok');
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
      onNotify(`已将游戏本体原位关联至「${res.game.name}」，原有提示词已完整保留`, 'ok');
    } catch (err) {
      setLinkError(err instanceof Error ? err.message : String(err));
    } finally {
      setLinkBusy(false);
    }
  };

  const visibleSections =
    layoutMode === 'split'
      ? DESIGN_SECTIONS
      : DESIGN_SECTIONS.filter((s) => s.key === layoutMode);

  const totalChars = countChars(draft.gameplayPrompt) + countChars(draft.artAssetPrompt);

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
                    ? '集中沉淀该游戏的玩法提示词与美术资产提示词，随时复制用于 AI 迭代。'
                    : '纯提示词灵感构想——先记录玩法与美术资产提示词，后续做好游戏可随时原位关联。')}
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
              title="将玩法提示词与美术资产提示词合并为完整 Markdown 复制"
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

        {/* 布局与板块切换栏：默认双栏同时展示两块，也可切到任一块全宽专注撰写 */}
        <div className="gp-design-bar">
          <div className="gp-design-layout-tabs" role="tablist" aria-label="设计板块视图切换">
            <button
              type="button"
              role="tab"
              aria-selected={layoutMode === 'split'}
              className={`gp-design-layout-tab ${layoutMode === 'split' ? 'is-active' : ''}`}
              onClick={() => setLayoutMode('split')}
            >
              双块同屏（2）
            </button>
            {DESIGN_SECTIONS.map((sec) => (
              <button
                key={sec.key}
                type="button"
                role="tab"
                aria-selected={layoutMode === sec.key}
                className={`gp-design-layout-tab ${layoutMode === sec.key ? 'is-active' : ''}`}
                onClick={() => setLayoutMode(sec.key)}
              >
                {sec.indexLabel} · {sec.title}
              </button>
            ))}
          </div>

          <span className="gp-settings-hint">
            支持自动保存与 <span className="gp-kbd">Ctrl + S</span> 手动落盘；私有目录独立隔离保存，绝不改动原游戏源码。
          </span>
        </div>

        {/* 纯提示词构想：展开原位关联本地目录 / HTML / URL 表单 */}
        {!playable && linkOpen && (
          <form className="gp-design-link-box" onSubmit={(e) => void handleLinkSource(e)}>
            <div className="gp-design-link-head">
              <div>
                <strong>制作完成后原位关联游戏本体</strong>
                <span className="gp-settings-hint" style={{ marginLeft: 8 }}>
                  支持本地目录、单文件 `.html` 或开发服 URL；关联后完整保留你的全部玩法与美术资产提示词。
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
        <div className={`gp-design-grid ${layoutMode !== 'split' ? 'is-focus' : ''}`}>
          {visibleSections.map((section) => (
            <PromptSectionCard
              key={section.key}
              section={section}
              gameId={game.id}
              gameName={game.name}
              value={draft[section.key]}
              disabled={!loaded}
              mode={sectionModes[section.key]}
              copied={copiedKey === section.key}
              onChangeMode={(mode) =>
                setSectionModes((prev) => ({ ...prev, [section.key]: mode }))
              }
              onChangeValue={(next) =>
                setDraft((prev) => ({ ...prev, [section.key]: next }))
              }
              onCopy={() => void handleCopySection(section)}
              onInsertTemplate={() =>
                setDraft((prev) => ({
                  ...prev,
                  [section.key]: section.template(game.name),
                }))
              }
              transport={transport}
              onNotify={onNotify}
            />
          ))}
        </div>
      )}
    </div>
  );
};
