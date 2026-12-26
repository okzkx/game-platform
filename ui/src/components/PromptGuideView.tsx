/** AI 游戏提示词开发规范专页：展示 8 章 32 条实战规律、好坏对照矩阵、12 项发稿自检清单、3 套即拷模板与私有目录自沉淀管理。 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { copyTextToClipboard } from '../clipboard';
import type { GamePlatformTransport } from '../transport';
import {
  promptRulePriorityLabel,
  promptTargetSectionLabel,
  type CustomPromptRuleInput,
  type GameEntry,
  type PromptGuideChapter,
  type PromptGuideDoc,
  type PromptGuideRule,
  type PromptRulePriority,
  type PromptTargetSection,
} from '../types';
import {
  IconBook,
  IconCheck,
  IconCopy,
  IconDesign,
  IconPlus,
  IconSearch,
  IconSpark,
  IconTrash,
  IconX,
} from './Icons';
import { PromptRuleModal } from './PromptRuleModal';

type GuideSubView = 'chapters' | 'compare' | 'templates';
type SectionFilter = 'all_sections' | 'custom_only' | PromptTargetSection;
type PriorityFilter = 'all' | PromptRulePriority;

interface PromptGuideViewProps {
  transport: GamePlatformTransport;
  activeGame: GameEntry | null;
  onBackToPrompts?: () => void;
  onNotify: (msg: string, tone?: 'info' | 'ok' | 'error') => void;
}

const CHECKLIST_STORAGE_KEY = 'gp:prompt-guide:checklist:v1';

const SECTION_FILTERS: readonly { id: SectionFilter; label: string }[] = [
  { id: 'all_sections', label: '全部' },
  { id: 'idea', label: '00 创意' },
  { id: 'gameplay', label: '01 玩法' },
  { id: 'art', label: '02 美术' },
  { id: 'ui_hud', label: '03 UI' },
  { id: 'audio', label: '04 声景' },
  { id: 'tech', label: '05 工程' },
  { id: 'all', label: '全局' },
  { id: 'custom_only', label: '自沉淀' },
];

const PRIORITY_FILTERS: readonly { id: PriorityFilter; label: string }[] = [
  { id: 'all', label: '全级别' },
  { id: 'must', label: '硬红线' },
  { id: 'pitfall', label: '反模式' },
  { id: 'quality', label: '核心提质' },
];

/** 从本地存储安全读取发稿前自检清单勾选记录。 */
function loadCheckedIds(): Record<string, boolean> {
  try {
    const raw = window.localStorage.getItem(CHECKLIST_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

/** 根据规则约束级别返回对应的胶囊色系类名。 */
function priorityToneClass(priority: PromptRulePriority): string {
  if (priority === 'must') return 'is-must';
  if (priority === 'pitfall') return 'is-pitfall';
  return 'is-quality';
}

/** 将含反引号的代码片段安全渲染为行内 `<code>` 元素，避免纯文本中出现生硬反引号。 */
function renderInlineCode(text: string): React.ReactNode {
  if (!text.includes('`')) return text;
  const parts = text.split(/(`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.length >= 2 && part.startsWith('`') && part.endsWith('`')) {
      return (
        <code key={idx} className="gp-pg-inline-code gp-mono">
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

/** 拼装单章规则的可粘贴 Markdown 摘要。 */
function buildChapterCopyMarkdown(chapter: PromptGuideChapter, rules: PromptGuideRule[]): string {
  const lines: string[] = [
    `## 第 ${chapter.indexLabel} 章 · ${chapter.title}`,
    `> ${chapter.principle}`,
    '',
  ];
  for (const r of rules) {
    lines.push(
      `### ${r.code} ${r.title} 〔${promptRulePriorityLabel(r.priority)} · ${promptTargetSectionLabel(r.targetSection)}〕`,
      r.copySnippet || `- ${r.summary}`,
      '',
    );
  }
  return lines.join('\n').trim();
}

export const PromptGuideView: React.FC<PromptGuideViewProps> = ({
  transport,
  activeGame,
  onBackToPrompts,
  onNotify,
}) => {
  const [doc, setDoc] = useState<PromptGuideDoc | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [subView, setSubView] = useState<GuideSubView>('chapters');
  const [selectedChapterId, setSelectedChapterId] = useState<string>('all');
  const [sectionFilter, setSectionFilter] = useState<SectionFilter>('all_sections');
  const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>('all');
  const [query, setQuery] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [ruleModalState, setRuleModalState] = useState<{
    open: boolean;
    editing: PromptGuideRule | null;
  }>({ open: false, editing: null });
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [checkedMap, setCheckedMap] = useState<Record<string, boolean>>(() => loadCheckedIds());

  const mountedRef = useRef(true);
  const mutationSeqRef = useRef(0);
  const copyTimerRef = useRef<number | null>(null);

  /** 拉取完整提示词规范，通过序号比对防止迟到的旧读覆盖最新写操作结果。 */
  const loadGuide = useCallback(async () => {
    const seqAtStart = mutationSeqRef.current;
    setLoading(true);
    setLoadError(null);
    try {
      const data = await transport.getPromptGuide();
      if (!mountedRef.current || mutationSeqRef.current !== seqAtStart) return;
      setDoc(data);
    } catch (e) {
      if (!mountedRef.current || mutationSeqRef.current !== seqAtStart) return;
      setLoadError(e instanceof Error ? e.message : String(e));
    } finally {
      if (mountedRef.current && mutationSeqRef.current === seqAtStart) {
        setLoading(false);
      }
    }
  }, [transport]);

  useEffect(() => {
    mountedRef.current = true;
    void loadGuide();
    return () => {
      mountedRef.current = false;
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, [loadGuide]);

  const markCopied = useCallback((key: string) => {
    if (!mountedRef.current) return;
    setCopiedKey(key);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      if (mountedRef.current) setCopiedKey(null);
    }, 1600);
  }, []);

  const handleCopy = useCallback(
    async (text: string, label: string, key: string) => {
      if (!text.trim()) return;
      const ok = await copyTextToClipboard(text);
      if (!mountedRef.current) return;
      if (ok) {
        markCopied(key);
        onNotify(`已复制「${label}」到剪贴板`, 'ok');
      } else {
        onNotify('复制失败，请手动选中复制', 'error');
      }
    },
    [markCopied, onNotify],
  );

  const handleCopyFullSpec = async () => {
    try {
      const md = await transport.exportPromptGuideMarkdown();
      if (!mountedRef.current) return;
      await handleCopy(md, '完整 AI 游戏提示词开发规范（Markdown）', 'full-spec');
    } catch (e) {
      if (!mountedRef.current) return;
      onNotify(`导出规范失败：${e instanceof Error ? e.message : String(e)}`, 'error');
    }
  };

  const handleCopyAntiPatterns = async () => {
    const antiTpl = doc?.templates.find((t) => t.id === 'tpl-antipattern-block');
    if (!antiTpl) return;
    await handleCopy(antiTpl.content, '3D 视觉反模式红线块', 'anti-block');
  };

  const handleSaveCustomRule = async (input: CustomPromptRuleInput) => {
    const nextSeq = ++mutationSeqRef.current;
    const next = await transport.upsertCustomPromptRule(input);
    if (!mountedRef.current || mutationSeqRef.current !== nextSeq) return;
    setDoc(next);
    setLoading(false);
    setLoadError(null);
    onNotify(
      input.id ? `已更新自沉淀规则「${input.title}」` : `已将「${input.title}」沉淀进规范库`,
      'ok',
    );
  };

  const handleDeleteCustomRule = async (rule: PromptGuideRule) => {
    if (deletingId) return;
    setDeletingId(rule.id);
    const nextSeq = ++mutationSeqRef.current;
    try {
      const next = await transport.deleteCustomPromptRule(rule.id);
      if (!mountedRef.current || mutationSeqRef.current !== nextSeq) return;
      setDoc(next);
      setConfirmDeleteId(null);
      onNotify(`已删除自沉淀规则「${rule.title}」`, 'info');
    } catch (e) {
      if (!mountedRef.current) return;
      onNotify(`删除失败：${e instanceof Error ? e.message : String(e)}`, 'error');
    } finally {
      if (mountedRef.current) setDeletingId(null);
    }
  };

  const updateCheckedMap = useCallback(
    (updater: Record<string, boolean> | ((prev: Record<string, boolean>) => Record<string, boolean>)) => {
      setCheckedMap((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        try {
          window.localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // 忽略私有存储受限环境
        }
        return next;
      });
    },
    [],
  );

  const allRules = useMemo<PromptGuideRule[]>(() => {
    if (!doc) return [];
    return [...doc.builtinRules, ...doc.customRules];
  }, [doc]);

  const filteredRules = useMemo<PromptGuideRule[]>(() => {
    const q = query.trim().toLowerCase();
    return allRules.filter((r) => {
      if (sectionFilter === 'custom_only') {
        if (r.builtin) return false;
      } else if (sectionFilter !== 'all_sections' && r.targetSection !== sectionFilter) {
        return false;
      }
      if (priorityFilter !== 'all' && r.priority !== priorityFilter) {
        return false;
      }
      if (!q) return true;
      const hay = [
        r.code,
        r.title,
        r.summary,
        r.badPrompt,
        r.goodPrompt,
        r.whyItWorks,
        r.caseEvidence,
        r.tags.join(' '),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [allRules, sectionFilter, priorityFilter, query]);

  const chapterMatchCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of filteredRules) {
      map.set(r.chapterId, (map.get(r.chapterId) ?? 0) + 1);
    }
    return map;
  }, [filteredRules]);

  const visibleChapters = useMemo<PromptGuideChapter[]>(() => {
    if (!doc) return [];
    if (selectedChapterId === 'all') {
      return doc.chapters.filter((ch) => (chapterMatchCounts.get(ch.id) ?? 0) > 0);
    }
    return doc.chapters.filter((ch) => ch.id === selectedChapterId);
  }, [doc, selectedChapterId, chapterMatchCounts]);

  const chapterRulesMap = useMemo(() => {
    const map = new Map<string, PromptGuideRule[]>();
    for (const r of filteredRules) {
      const list = map.get(r.chapterId);
      if (list) list.push(r);
      else map.set(r.chapterId, [r]);
    }
    return map;
  }, [filteredRules]);

  const hasActiveFilter =
    sectionFilter !== 'all_sections' ||
    priorityFilter !== 'all' ||
    query.trim().length > 0 ||
    selectedChapterId !== 'all';

  const resetFilters = () => {
    setSectionFilter('all_sections');
    setPriorityFilter('all');
    setQuery('');
    setSelectedChapterId('all');
  };

  const checklistItems = doc?.checklist ?? [];
  const checkedCount = checklistItems.filter((item) => checkedMap[item.id]).length;
  const checklistPct =
    checklistItems.length > 0 ? Math.round((checkedCount / checklistItems.length) * 100) : 0;

  if (loading && !doc) {
    return (
      <div className="gp-pane-scroll gp-scroll-col">
        <section className="gp-card">
          <div className="gp-empty-inline">正在装载 AI 游戏提示词开发规范库……</div>
        </section>
      </div>
    );
  }

  if (loadError || !doc) {
    return (
      <div className="gp-pane-scroll gp-scroll-col">
        <section className="gp-card">
          <div className="gp-empty-inline" style={{ padding: 24 }}>
            <p style={{ margin: '0 0 10px' }}>读取提示词规范失败：{loadError || '未知错误'}</p>
            <button type="button" className="gp-btn gp-btn-primary" onClick={() => void loadGuide()}>
              重新加载
            </button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="gp-pg-page gp-scroll-col">
      {/* 顶部编辑风头卡（随页面自然滚出，不侵占高倍缩放正文可视高度） */}
      <section className="gp-card gp-pg-hero">
        <div className="gp-pg-hero-top">
          <div className="gp-pg-hero-copy">
            <div className="gp-detail-badges">
              <span className="gp-pill is-accent">
                <IconBook size={11} />
                <span>
                  AI 游戏提示词开发规范 · <span className="gp-mono">{doc.version}</span>
                </span>
              </span>
              <span className="gp-pill">
                <span className="gp-mono">{doc.chapters.length}</span> 章 ·{' '}
                <span className="gp-mono">{doc.builtinRules.length}</span> 条实战规律
              </span>
              <span className={`gp-pill ${doc.customRules.length > 0 ? 'is-ok' : ''}`}>
                自沉淀 <span className="gp-mono">{doc.customRules.length}</span> 条
              </span>
              <span className="gp-pg-meta-date">
                更新 <span className="gp-mono">{doc.updatedAt}</span>
              </span>
            </div>
            <h1 className="gp-pg-title">怎样写提示词，才能做出一款好看的游戏</h1>
            <p className="gp-pg-subtitle">{doc.sourceSummary}</p>
          </div>

          <div className="gp-pg-hero-actions">
            <button
              type="button"
              className={`gp-btn ${copiedKey === 'full-spec' ? 'gp-btn-accent-soft' : 'gp-btn-primary'}`}
              onClick={() => void handleCopyFullSpec()}
              title="复制完整 Markdown 规范（含内置 32 条与全部自沉淀规则），可直接粘贴给 AI 参考"
            >
              {copiedKey === 'full-spec' ? <IconCheck size={12} /> : <IconCopy size={12} />}
              <span>{copiedKey === 'full-spec' ? '已复制完整规范' : '复制完整 AI 规范'}</span>
            </button>

            <button
              type="button"
              className={`gp-btn ${copiedKey === 'anti-block' ? 'gp-btn-accent-soft' : ''}`}
              onClick={() => void handleCopyAntiPatterns()}
              title="一键复制 10 条高频 3D 视觉反模式红线，直接贴进项目的 02 美术资产"
            >
              {copiedKey === 'anti-block' ? <IconCheck size={12} /> : <IconSpark size={12} />}
              <span>{copiedKey === 'anti-block' ? '已复制反模式块' : '复制反模式红线'}</span>
            </button>

            <button
              type="button"
              className="gp-btn"
              onClick={() => setRuleModalState({ open: true, editing: null })}
            >
              <IconPlus size={12} />
              <span>新增经验规则</span>
            </button>

            {activeGame && onBackToPrompts && (
              <button
                type="button"
                className="gp-btn gp-btn-subtle"
                onClick={onBackToPrompts}
                title={`前往《${activeGame.name}》的 02 提示词工坊`}
              >
                <IconDesign size={12} />
                <span>返回「{activeGame.name}」工坊</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* 紧凑吸顶工具栏：仅保留模式切换、检索框与单行横滚筛选胶囊，高倍缩放下零跳变零占屏 */}
      <div className="gp-card gp-pg-sticky-bar">
        <div className="gp-pg-toolbar">
          <div className="gp-design-layout-tabs" role="tablist" aria-label="提示词规范浏览模式">
            <button
              type="button"
              role="tab"
              aria-selected={subView === 'chapters'}
              className={`gp-design-layout-tab ${subView === 'chapters' ? 'is-active' : ''}`}
              onClick={() => setSubView('chapters')}
            >
              规范正文（按章阅读）
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subView === 'compare'}
              className={`gp-design-layout-tab ${subView === 'compare' ? 'is-active' : ''}`}
              onClick={() => setSubView('compare')}
            >
              好坏提示词对照表
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subView === 'templates'}
              className={`gp-design-layout-tab ${subView === 'templates' ? 'is-active' : ''}`}
              onClick={() => setSubView('templates')}
            >
              即拷模板与发稿自检（<span className="gp-mono">{checkedCount}/{checklistItems.length}</span>）
            </button>
          </div>

          {subView !== 'templates' && (
            <div className="gp-pg-search-wrap">
              <IconSearch size={13} />
              <input
                type="text"
                className="gp-pg-search-input"
                aria-label="搜索提示词规范"
                placeholder="搜关键词、反模式或案例（焦散 / 菲涅耳 / 气泡 / 封面）..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {query && (
                <button
                  type="button"
                  className="gp-icon-btn"
                  style={{ width: 20, height: 20 }}
                  onClick={() => setQuery('')}
                  aria-label="清空搜索"
                >
                  <IconX size={11} />
                </button>
              )}
            </div>
          )}
        </div>

        {subView !== 'templates' && (
          <div className="gp-pg-filter-row">
            <div className="gp-pg-filter-scroll">
              <div className="gp-pg-filter-group" role="group" aria-label="按目标板块筛选">
                {SECTION_FILTERS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={sectionFilter === f.id}
                    className={`gp-pg-chip ${sectionFilter === f.id ? 'is-active' : ''}`}
                    onClick={() => setSectionFilter(f.id)}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <span className="gp-pg-filter-sep" aria-hidden="true" />

              <div className="gp-pg-filter-group" role="group" aria-label="按约束级别筛选">
                {PRIORITY_FILTERS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={priorityFilter === p.id}
                    className={`gp-pg-chip ${priorityFilter === p.id ? 'is-active' : ''}`}
                    onClick={() => setPriorityFilter(p.id)}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 固定单槽位计数/重置控件：激活筛选时就地切换，绝不造成行折与页面跳动 */}
            <div className="gp-pg-filter-status">
              {hasActiveFilter ? (
                <button
                  type="button"
                  className="gp-pg-reset-pill"
                  onClick={resetFilters}
                  title="清空当前搜索与筛选条件"
                >
                  <span>
                    命中 <span className="gp-mono">{filteredRules.length}/{allRules.length}</span> · 重置筛选
                  </span>
                </button>
              ) : (
                <span className="gp-pg-count-label">
                  命中 <span className="gp-mono">{filteredRules.length}/{allRules.length}</span> 条
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 模式 1：按章分栏阅读（左侧吸顶两行目录 + 右侧无横溢规则流） */}
      {subView === 'chapters' && (
        <div className="gp-pg-split">
          <aside className="gp-card gp-pg-toc" aria-label="规范章节目录">
            <div className="gp-pg-toc-head">
              <span>章节目录</span>
              <span className="gp-pill">
                <span className="gp-mono">{doc.chapters.length}</span> 章
              </span>
            </div>
            <div className="gp-pg-toc-list gp-scroll-col">
              <button
                type="button"
                aria-current={selectedChapterId === 'all' ? 'page' : undefined}
                className={`gp-pg-toc-item ${selectedChapterId === 'all' ? 'is-active' : ''}`}
                onClick={() => setSelectedChapterId('all')}
              >
                <span className="gp-pg-toc-idx gp-mono">ALL</span>
                <span className="gp-pg-toc-name">全部章节总览</span>
                <span className="gp-pg-toc-count gp-mono">{filteredRules.length}</span>
              </button>
              {doc.chapters.map((ch) => {
                const count = chapterMatchCounts.get(ch.id) ?? 0;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    aria-current={selectedChapterId === ch.id ? 'page' : undefined}
                    className={`gp-pg-toc-item ${selectedChapterId === ch.id ? 'is-active' : ''} ${
                      count === 0 ? 'is-dim' : ''
                    }`}
                    title={`${ch.indexLabel} · ${ch.title}`}
                    onClick={() => setSelectedChapterId(ch.id)}
                  >
                    <span className="gp-pg-toc-idx gp-mono">{ch.indexLabel}</span>
                    <span className="gp-pg-toc-name">{ch.title}</span>
                    <span className="gp-pg-toc-count gp-mono">{count}</span>
                  </button>
                );
              })}
            </div>
          </aside>

          <div className="gp-pg-stream">
            {visibleChapters.length === 0 ? (
              <section className="gp-card">
                <div className="gp-empty-inline" style={{ padding: 28 }}>
                  <p style={{ margin: '0 0 10px' }}>当前筛选条件下没有匹配的提示词规律。</p>
                  <button type="button" className="gp-btn gp-btn-primary" onClick={resetFilters}>
                    恢复显示全部规律
                  </button>
                </div>
              </section>
            ) : (
              visibleChapters.map((ch) => {
                const rules = chapterRulesMap.get(ch.id) ?? [];
                const chCopyKey = `ch:${ch.id}`;
                return (
                  <section key={ch.id} className="gp-pg-chapter-block" aria-label={ch.title}>
                    <header className="gp-card gp-pg-chapter-head">
                      <div className="gp-pg-chapter-head-top">
                        <div className="gp-pg-chapter-title-row">
                          <span className="gp-design-sec-index gp-mono">{ch.indexLabel}</span>
                          <div style={{ minWidth: 0 }}>
                            <h2>{ch.title}</h2>
                            <p>{ch.subtitle}</p>
                          </div>
                        </div>
                        <button
                          type="button"
                          className={`gp-btn gp-btn-sm ${copiedKey === chCopyKey ? 'gp-btn-accent-soft' : ''}`}
                          disabled={rules.length === 0}
                          onClick={() =>
                            void handleCopy(
                              buildChapterCopyMarkdown(ch, rules),
                              `第 ${ch.indexLabel} 章 · ${ch.title}`,
                              chCopyKey,
                            )
                          }
                        >
                          {copiedKey === chCopyKey ? <IconCheck size={11} /> : <IconCopy size={11} />}
                          <span>{copiedKey === chCopyKey ? '已复制本章' : '复制本章规律'}</span>
                        </button>
                      </div>
                      <div className="gp-pg-principle">
                        <strong>核心心法</strong>
                        <span>{ch.principle}</span>
                      </div>
                    </header>

                    {rules.length === 0 ? (
                      <div className="gp-card gp-empty-inline">
                        本章在当前筛选条件下无匹配规则，可清空搜索或点右上角「新增经验规则」补充。
                      </div>
                    ) : (
                      <div className="gp-pg-rule-list">
                        {rules.map((r) => {
                          const ruleCopyKey = `rule:${r.id}`;
                          const isDeletingThis = deletingId === r.id;
                          return (
                            <article key={r.id} className="gp-card gp-pg-rule-card">
                              <div className="gp-pg-rule-head">
                                <div className="gp-pg-rule-badges">
                                  <span className="gp-pg-rule-code gp-mono">{r.code}</span>
                                  <span className={`gp-pg-priority ${priorityToneClass(r.priority)}`}>
                                    {promptRulePriorityLabel(r.priority)}
                                  </span>
                                  <span className="gp-pill">
                                    {promptTargetSectionLabel(r.targetSection)}
                                  </span>
                                  {!r.builtin && <span className="gp-pill is-ok">自沉淀</span>}
                                </div>

                                <div className="gp-pg-rule-actions">
                                  <button
                                    type="button"
                                    className={`gp-btn gp-btn-sm ${
                                      copiedKey === ruleCopyKey ? 'gp-btn-accent-soft' : ''
                                    }`}
                                    onClick={() =>
                                      void handleCopy(
                                        r.copySnippet || r.goodPrompt || r.summary,
                                        `${r.code} 提示词片段`,
                                        ruleCopyKey,
                                      )
                                    }
                                    title="复制可直接粘贴进项目提示词工坊的约束片段"
                                  >
                                    {copiedKey === ruleCopyKey ? (
                                      <IconCheck size={11} />
                                    ) : (
                                      <IconCopy size={11} />
                                    )}
                                    <span>{copiedKey === ruleCopyKey ? '已复制' : '复制片段'}</span>
                                  </button>

                                  {!r.builtin && (
                                    <>
                                      <button
                                        type="button"
                                        className="gp-btn gp-btn-sm"
                                        disabled={isDeletingThis}
                                        onClick={() =>
                                          setRuleModalState({ open: true, editing: r })
                                        }
                                      >
                                        编辑
                                      </button>
                                      {confirmDeleteId === r.id ? (
                                        <span style={{ display: 'inline-flex', gap: 4 }}>
                                          <button
                                            type="button"
                                            className="gp-btn gp-btn-sm gp-btn-danger"
                                            disabled={isDeletingThis}
                                            onClick={() => void handleDeleteCustomRule(r)}
                                          >
                                            {isDeletingThis ? '删除中...' : '确认删除'}
                                          </button>
                                          <button
                                            type="button"
                                            className="gp-btn gp-btn-sm"
                                            disabled={isDeletingThis}
                                            onClick={() => setConfirmDeleteId(null)}
                                          >
                                            取消
                                          </button>
                                        </span>
                                      ) : (
                                        <button
                                          type="button"
                                          className="gp-icon-btn"
                                          aria-label={`删除 ${r.title}`}
                                          title="删除该自沉淀规则"
                                          disabled={Boolean(deletingId)}
                                          onClick={() => setConfirmDeleteId(r.id)}
                                        >
                                          <IconTrash size={12} />
                                        </button>
                                      )}
                                    </>
                                  )}
                                </div>
                              </div>

                              <h3 className="gp-pg-rule-title">{renderInlineCode(r.title)}</h3>

                              <p className="gp-pg-rule-summary">{renderInlineCode(r.summary)}</p>

                              {(r.badPrompt || r.goodPrompt) && (
                                <div className="gp-pg-diff-grid">
                                  <div className="gp-pg-diff-box is-bad">
                                    <div className="gp-pg-diff-label">✕ 踩坑写法（模糊 / 偷懒）</div>
                                    <p>{renderInlineCode(r.badPrompt || '（未填写反例）')}</p>
                                  </div>
                                  <div className="gp-pg-diff-box is-good">
                                    <div className="gp-pg-diff-label">✓ 高分写法（量化 / 可验收）</div>
                                    <p>{renderInlineCode(r.goodPrompt || '（未填写正例）')}</p>
                                  </div>
                                </div>
                              )}

                              {(r.whyItWorks || r.caseEvidence || r.tags.length > 0) && (
                                <div className="gp-pg-meta-foot">
                                  {r.whyItWorks && (
                                    <div className="gp-pg-meta-line">
                                      <strong>底层原因：</strong>
                                      <span>{renderInlineCode(r.whyItWorks)}</span>
                                    </div>
                                  )}
                                  {r.caseEvidence && (
                                    <div className="gp-pg-meta-line">
                                      <strong>实战印证：</strong>
                                      <span>{renderInlineCode(r.caseEvidence)}</span>
                                    </div>
                                  )}
                                  {r.tags.length > 0 && (
                                    <div className="gp-pg-tag-row">
                                      {r.tags.map((tag) => (
                                        <button
                                          key={tag}
                                          type="button"
                                          className="gp-pg-tag"
                                          onClick={() => setQuery(tag)}
                                          title={`按标签「${tag}」筛选`}
                                        >
                                          #{tag}
                                        </button>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              )}
                            </article>
                          );
                        })}
                      </div>
                    )}
                  </section>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* 模式 2：好坏提示词速查对照矩阵 */}
      {subView === 'compare' && (
        <div className="gp-pg-compare-wrap">
          {filteredRules.length === 0 ? (
            <section className="gp-card">
              <div className="gp-empty-inline" style={{ padding: 28 }}>
                <p style={{ margin: '0 0 10px' }}>没有匹配的好坏写法对照记录。</p>
                <button type="button" className="gp-btn gp-btn-primary" onClick={resetFilters}>
                  重置筛选
                </button>
              </div>
            </section>
          ) : (
            <section className="gp-card gp-pg-table-card">
              <table className="gp-pg-compare-table">
                <thead>
                  <tr>
                    <th style={{ width: '24%' }}>规律与落点</th>
                    <th style={{ width: '32%' }}>✕ 踩坑模糊写法（容易跑偏）</th>
                    <th style={{ width: '36%' }}>✓ 高分量化写法（直接照抄）</th>
                    <th style={{ width: '88px' }}>复制</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRules.map((r) => {
                    const key = `cmp:${r.id}`;
                    return (
                      <tr key={r.id}>
                        <td>
                          <div className="gp-pg-cmp-title-cell">
                            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center' }}>
                              <span className="gp-pg-rule-code gp-mono">{r.code}</span>
                              <span className={`gp-pg-priority ${priorityToneClass(r.priority)}`}>
                                {promptRulePriorityLabel(r.priority)}
                              </span>
                              {!r.builtin && <span className="gp-pill is-ok">自沉淀</span>}
                            </div>
                            <strong>{renderInlineCode(r.title)}</strong>
                            <span className="gp-settings-hint">
                              {promptTargetSectionLabel(r.targetSection)}
                            </span>
                          </div>
                        </td>
                        <td className="gp-pg-cmp-bad">{renderInlineCode(r.badPrompt || '—')}</td>
                        <td className="gp-pg-cmp-good">
                          {renderInlineCode(r.goodPrompt || r.summary)}
                        </td>
                        <td>
                          <button
                            type="button"
                            className={`gp-btn gp-btn-sm ${copiedKey === key ? 'gp-btn-accent-soft' : ''}`}
                            onClick={() =>
                              void handleCopy(
                                r.copySnippet || r.goodPrompt || r.summary,
                                `${r.code} 提示词片段`,
                                key,
                              )
                            }
                          >
                            {copiedKey === key ? <IconCheck size={11} /> : <IconCopy size={11} />}
                            <span>{copiedKey === key ? '已复制' : '片段'}</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          )}
        </div>
      )}

      {/* 模式 3：12 项发稿前自检清单 + 3 套即拷高分模板块 */}
      {subView === 'templates' && (
        <div className="gp-pg-templates-wrap">
          <section className="gp-card gp-pg-checklist-card">
            <div className="gp-pg-checklist-head">
              <div>
                <h2>提示词发稿前 12 项自检清单</h2>
                <p className="gp-settings-hint" style={{ margin: '2px 0 0' }}>
                  开工派发双总监前逐项核对，避免因为提示词盲区白白返工 3～5 轮。
                </p>
              </div>
              <div className="gp-pg-checklist-actions">
                <span className={`gp-pill ${checkedCount > 0 ? 'is-ok' : ''}`}>
                  完成度{' '}
                  <span className="gp-mono">
                    {checkedCount}/{checklistItems.length}（{checklistPct}%）
                  </span>
                </span>
                <button
                  type="button"
                  className="gp-btn gp-btn-sm gp-btn-subtle"
                  onClick={() => {
                    const all: Record<string, boolean> = {};
                    for (const it of checklistItems) all[it.id] = true;
                    updateCheckedMap(all);
                  }}
                >
                  全部勾选
                </button>
                <button
                  type="button"
                  className="gp-btn gp-btn-sm gp-btn-subtle"
                  onClick={() => updateCheckedMap({})}
                >
                  清空重置
                </button>
                <button
                  type="button"
                  className={`gp-btn gp-btn-sm ${copiedKey === 'chk-unchecked' ? 'gp-btn-accent-soft' : ''}`}
                  onClick={() => {
                    const missing = checklistItems.filter((it) => !checkedMap[it.id]);
                    if (missing.length === 0) {
                      onNotify('全部 12 项自检均已勾选通过！', 'ok');
                      return;
                    }
                    const text = [
                      '## 待补齐的提示词自检项',
                      ...missing.map(
                        (m) =>
                          `- [ ] **${m.indexLabel} · ${m.title}**（${promptTargetSectionLabel(m.targetSection)}）：${m.detail}`,
                      ),
                    ].join('\n');
                    void handleCopy(text, `待补齐的 ${missing.length} 项自检提醒`, 'chk-unchecked');
                  }}
                >
                  <IconCopy size={11} />
                  <span>复制未勾选项</span>
                </button>
              </div>
            </div>

            <div className="gp-pg-progress-track" aria-hidden="true">
              <div className="gp-pg-progress-fill" style={{ width: `${checklistPct}%` }} />
            </div>

            <div className="gp-pg-checklist-grid">
              {checklistItems.map((item) => {
                const checked = Boolean(checkedMap[item.id]);
                return (
                  <label
                    key={item.id}
                    className={`gp-pg-check-item ${checked ? 'is-checked' : ''}`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        const nextChecked = e.target.checked;
                        updateCheckedMap((prev) => ({ ...prev, [item.id]: nextChecked }));
                      }}
                    />
                    <div className="gp-pg-check-body">
                      <div className="gp-pg-check-meta">
                        <span className="gp-pg-rule-code gp-mono">{item.indexLabel}</span>
                        <span className="gp-pill">{promptTargetSectionLabel(item.targetSection)}</span>
                      </div>
                      <strong className="gp-pg-check-title">{renderInlineCode(item.title)}</strong>
                      <p>{renderInlineCode(item.detail)}</p>
                    </div>
                  </label>
                );
              })}
            </div>
          </section>

          <section className="gp-pg-tpl-grid">
            {doc.templates.map((tpl) => {
              const key = `tpl:${tpl.id}`;
              return (
                <article key={tpl.id} className="gp-card gp-pg-tpl-card">
                  <div className="gp-pg-tpl-head">
                    <div style={{ minWidth: 0, flex: '1 1 320px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                        <span className="gp-pill is-accent">{tpl.badge}</span>
                        <span className="gp-pill">{promptTargetSectionLabel(tpl.targetSection)}</span>
                      </div>
                      <h3>{tpl.title}</h3>
                      <p className="gp-settings-hint" style={{ margin: '3px 0 0' }}>
                        {tpl.description}
                      </p>
                    </div>
                    <button
                      type="button"
                      className={`gp-btn ${copiedKey === key ? 'gp-btn-accent-soft' : 'gp-btn-primary'}`}
                      onClick={() => void handleCopy(tpl.content, tpl.title, key)}
                    >
                      {copiedKey === key ? <IconCheck size={12} /> : <IconCopy size={12} />}
                      <span>{copiedKey === key ? '已复制模板' : '一键复制模板'}</span>
                    </button>
                  </div>
                  <pre className="gp-pg-tpl-pre gp-mono">{tpl.content}</pre>
                </article>
              );
            })}
          </section>
        </div>
      )}

      {ruleModalState.open && (
        <PromptRuleModal
          chapters={doc.chapters}
          editingRule={ruleModalState.editing}
          defaultChapterId={selectedChapterId !== 'all' ? selectedChapterId : undefined}
          onSave={handleSaveCustomRule}
          onClose={() => setRuleModalState({ open: false, editing: null })}
        />
      )}
    </div>
  );
};
