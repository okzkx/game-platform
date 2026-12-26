import React, { useState } from 'react';
import {
  DESIGN_SECTIONS,
  PROMPT_FIELD_KEYS,
  PROMPT_REVERSE_TECHNIQUES,
  buildCombinedDesignMarkdown,
  countChars,
  countFilledSections,
  countTotalDesignChars,
  type PromptFieldKey,
  type PromptSectionMeta,
} from '../../designPresets';
import type { GamePlatformTransport } from '../../transport';
import {
  designSourceLabel,
  type GameDesignPrompts,
  type GameDesignSource,
  type GameEntry,
} from '../../types';
import {
  IconBook,
  IconCheck,
  IconCopy,
  IconSpark,
} from '../Icons';
import { MarkdownViewer } from '../MarkdownViewer';

type DesignLayoutMode = 'all' | PromptFieldKey;
type SectionViewMode = 'edit' | 'preview';

interface ProjectPromptsTabProps {
  game: GameEntry;
  draft: GameDesignPrompts;
  loaded: boolean;
  loadError: string | null;
  source: GameDesignSource;
  updatedAt: number;
  isDirty: boolean;
  saveState: 'idle' | 'saving' | 'saved' | 'error';
  saveError: string | null;
  transport: GamePlatformTransport;
  onChangeField: (field: keyof GameDesignPrompts, next: string) => void;
  onSaveNow: () => void;
  onReload: () => void;
  onCopyText: (text: string, label: string, copiedKey: string) => void;
  copiedKey: string | null;
  onGoToDev: () => void;
  onOpenPromptGuide?: () => void;
  onNotify: (msg: string, tone?: 'info' | 'ok' | 'error') => void;
}

function formatSavedTime(ts: number): string {
  if (!ts) return '未保存过';
  const d = new Date(ts * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function computeDefaultSectionModes(
  prompts: GameDesignPrompts,
): Record<PromptFieldKey, SectionViewMode> {
  return {
    gameplayPrompt: prompts.gameplayPrompt.trim().length > 0 ? 'preview' : 'edit',
    artAssetPrompt: prompts.artAssetPrompt.trim().length > 0 ? 'preview' : 'edit',
    uiHudPrompt: prompts.uiHudPrompt.trim().length > 0 ? 'preview' : 'edit',
    audioSoundscapePrompt: prompts.audioSoundscapePrompt.trim().length > 0 ? 'preview' : 'edit',
    techPlatformPrompt: prompts.techPlatformPrompt.trim().length > 0 ? 'preview' : 'edit',
  };
}

interface PreviewFirstPromptCardProps {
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

const PreviewFirstPromptCard: React.FC<PreviewFirstPromptCardProps> = ({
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
      className={`gp-card gp-design-section-card ${isWide ? 'is-wide' : ''} ${
        mode === 'preview' ? 'is-preview-mode' : ''
      }`}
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
              aria-selected={mode === 'preview'}
              className={`gp-design-mode-tab ${mode === 'preview' ? 'is-active' : ''}`}
              onClick={() => onChangeMode('preview')}
            >
              预览
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'edit'}
              className={`gp-design-mode-tab ${mode === 'edit' ? 'is-active' : ''}`}
              onClick={() => onChangeMode('edit')}
            >
              编辑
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

export const ProjectPromptsTab: React.FC<ProjectPromptsTabProps> = ({
  game,
  draft,
  loaded,
  loadError,
  source,
  updatedAt,
  isDirty,
  saveState,
  saveError,
  transport,
  onChangeField,
  onSaveNow,
  onReload,
  onCopyText,
  copiedKey,
  onGoToDev,
  onOpenPromptGuide,
  onNotify,
}) => {
  const [layoutMode, setLayoutMode] = useState<DesignLayoutMode>('all');
  const [sectionModes, setSectionModes] = useState<Record<PromptFieldKey, SectionViewMode>>(() =>
    loaded
      ? computeDefaultSectionModes(draft)
      : {
          gameplayPrompt: 'preview',
          artAssetPrompt: 'preview',
          uiHudPrompt: 'preview',
          audioSoundscapePrompt: 'preview',
          techPlatformPrompt: 'preview',
        },
  );
  const [syncedGameId, setSyncedGameId] = useState<string | null>(() => (loaded ? game.id : null));
  const [tipsDrawerOpen, setTipsDrawerOpen] = useState(false);

  // 严格默认预览优先：加载就绪的首帧即同步锁定各块默认模式（有内容预览、空块编辑），彻底消除首帧输入框闪烁
  if (loaded && syncedGameId !== game.id) {
    setSyncedGameId(game.id);
    setSectionModes(computeDefaultSectionModes(draft));
  }

  const setAllModes = (mode: SectionViewMode) => {
    setSectionModes({
      gameplayPrompt: mode,
      artAssetPrompt: mode,
      uiHudPrompt: mode,
      audioSoundscapePrompt: mode,
      techPlatformPrompt: mode,
    });
  };

  const filledCount = countFilledSections(draft);
  const totalChars = countTotalDesignChars(draft);
  const allPreview = PROMPT_FIELD_KEYS.every((k) => sectionModes[k] === 'preview');
  const allEdit = PROMPT_FIELD_KEYS.every((k) => sectionModes[k] === 'edit');

  const visibleSections =
    layoutMode === 'all'
      ? DESIGN_SECTIONS
      : DESIGN_SECTIONS.filter((s) => s.key === layoutMode);

  const handleCopyAll = () => {
    if (filledCount === 0 && !draft.ideaBrief.trim()) {
      onNotify('当前提示词均为空', 'info');
      return;
    }
    const combined = buildCombinedDesignMarkdown(game.name, draft);
    onCopyText(combined, `《${game.name}》全部设计提示词`, 'all');
  };

  return (
    <div className="gp-pane-scroll gp-scroll-col gp-design-page">
      {/* 提示词工坊操作条：默认预览为主 + 全页预览/编辑切换 + 6 步反推技巧抽屉 */}
      <section className="gp-card gp-proj-prompts-bar">
        <div className="gp-proj-prompts-top">
          <div className="gp-detail-badges">
            <span className={`gp-pill gp-mono ${filledCount === DESIGN_SECTIONS.length ? 'is-ok' : ''}`}>
              已完成 {filledCount}/{DESIGN_SECTIONS.length} 块
            </span>
            <span className={`gp-pill ${source === 'saved' ? 'is-ok' : ''}`}>
              {designSourceLabel(source)}
            </span>
            <span className="gp-pill gp-mono">合计 {totalChars} 字</span>
            <span className="gp-settings-hint gp-mono">
              最近保存：{formatSavedTime(updatedAt)}
            </span>
            {saveState === 'saving' && <span className="gp-pill is-warn">保存中...</span>}
            {saveState !== 'saving' && isDirty && (
              <span className="gp-pill is-warn">未保存修改</span>
            )}
          </div>

          <div className="gp-design-hero-actions">
            {onOpenPromptGuide && (
              <button
                type="button"
                className="gp-btn gp-btn-sm gp-btn-subtle"
                onClick={onOpenPromptGuide}
                title="打开平台「提示词规范」专页查阅 8 章 32 条实战规律与反模式红线 (Ctrl+5)"
              >
                <IconBook size={11} />
                <span>提示词规范</span>
              </button>
            )}

            <button
              type="button"
              className={`gp-btn gp-btn-sm ${tipsDrawerOpen ? 'gp-btn-accent-soft' : 'gp-btn-subtle'}`}
              onClick={() => setTipsDrawerOpen((v) => !v)}
              aria-expanded={tipsDrawerOpen}
            >
              <IconSpark size={11} />
              <span>6 步反推技巧</span>
            </button>

            <div className="gp-design-mode-tabs" role="group" aria-label="全部板块视图模式">
              <button
                type="button"
                className={`gp-design-mode-tab ${allPreview ? 'is-active' : ''}`}
                onClick={() => setAllModes('preview')}
              >
                全部预览
              </button>
              <button
                type="button"
                className={`gp-design-mode-tab ${allEdit ? 'is-active' : ''}`}
                onClick={() => setAllModes('edit')}
              >
                全部编辑
              </button>
            </div>

            <button
              type="button"
              className={`gp-btn gp-btn-sm ${copiedKey === 'all' ? 'gp-btn-accent-soft' : ''}`}
              disabled={!loaded || (totalChars === 0 && !draft.ideaBrief.trim())}
              onClick={handleCopyAll}
              title="将创意简报与 5 块核心提示词合并为完整 Markdown 复制"
            >
              {copiedKey === 'all' ? <IconCheck size={11} /> : <IconCopy size={11} />}
              <span>{copiedKey === 'all' ? '已复制全部' : '复制全部'}</span>
            </button>

            <button
              type="button"
              className={`gp-btn gp-btn-sm ${isDirty || saveState === 'error' ? 'gp-btn-primary' : ''}`}
              disabled={!loaded || Boolean(loadError) || saveState === 'saving'}
              onClick={onSaveNow}
              title="立即保存当前设计提示词 (Ctrl+S)"
            >
              <IconCheck size={11} />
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

            <button type="button" className="gp-btn gp-btn-sm gp-btn-subtle" onClick={onGoToDev}>
              <span>03 AI 开发 →</span>
            </button>
          </div>
        </div>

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
            默认以 Markdown 预览呈现 · 点击单块「编辑」即可修改 ·{' '}
            <span className="gp-kbd">Ctrl + S</span> 立即落盘
          </span>
        </div>

        {/* 可折叠「6 步高质量反推与编排技巧」指引抽屉 + 项目专属技巧备注 */}
        {tipsDrawerOpen && (
          <div className="gp-technique-drawer" aria-label="6 步反推与编排技巧指引">
            <div className="gp-technique-grid">
              {PROMPT_REVERSE_TECHNIQUES.map((tip) => (
                <div key={tip.step} className="gp-technique-item">
                  <div className="gp-technique-head">
                    <span className="gp-design-sec-index gp-mono">{tip.step}</span>
                    <strong>{tip.title}</strong>
                  </div>
                  <p>{tip.detail}</p>
                </div>
              ))}
            </div>
            <div className="gp-field" style={{ marginTop: 4 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <label htmlFor="gp-prompt-tech-notes">本项目反推与编排技巧备注（可选，随设计稿自动保存）</label>
                {onOpenPromptGuide && (
                  <button
                    type="button"
                    className="gp-btn gp-btn-sm gp-btn-accent-soft"
                    onClick={onOpenPromptGuide}
                  >
                    <IconBook size={11} />
                    <span>查阅完整 8 章 32 条「提示词规范」→</span>
                  </button>
                )}
              </div>
              <textarea
                id="gp-prompt-tech-notes"
                className="gp-textarea"
                rows={2}
                placeholder="记录针对本项目的特殊视觉纠偏要点、参考镜头参数或提示词迭代经验……"
                value={draft.promptTechniqueNotes}
                disabled={!loaded}
                onChange={(e) => onChangeField('promptTechniqueNotes', e.target.value)}
              />
            </div>
          </div>
        )}

        {saveError && (
          <div className="gp-design-inline-err">
            保存失败（未丢失当前输入）：{saveError}
          </div>
        )}
      </section>

      {loadError ? (
        <section className="gp-card">
          <div className="gp-empty-inline" style={{ padding: 24 }}>
            <p style={{ margin: '0 0 10px' }}>读取「{game.name}」的设计提示词失败：{loadError}</p>
            <button type="button" className="gp-btn gp-btn-primary" onClick={onReload}>
              重新加载
            </button>
          </div>
        </section>
      ) : (
        <div className={`gp-design-grid ${layoutMode !== 'all' ? 'is-focus' : ''}`}>
          {visibleSections.map((section) => (
            <PreviewFirstPromptCard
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
              onChangeValue={(next) => onChangeField(section.key, next)}
              onCopy={() =>
                onCopyText(draft[section.key], `${section.indexLabel} · ${section.title}`, section.key)
              }
              onApplyText={(text, label) => {
                onChangeField(section.key, text);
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
