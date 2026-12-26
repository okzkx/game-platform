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
  { id: 'all_sections', label: '全部板块' },
  { id: 'idea', label: '00 创意' },
  { id: 'gameplay', label: '01 玩法' },
  { id: 'art', label: '02 美术' },
  { id: 'ui_hud', label: '03 UI/HUD' },
  { id: 'audio', label: '04 声景' },
  { id: 'tech', label: '05 工程' },
  { id: 'all', label: '全局通用' },
  { id: 'custom_only', label: '仅自沉淀' },
];

const PRIORITY_FILTERS: readonly { id: PriorityFilter; label: string }[] = [
  { id: 'all', label: '全部级别' },
  { id: 'must', label: '硬红线' },
  { id: 'pitfall', label: '反模式避坑' },
  { id: 'quality', label: '核心提质' },
];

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

function priorityToneClass(priority: PromptRulePriority): string {
  if (priority === 'must') return 'is-must';
  if (priority === 'pitfall') return 'is-pitfall';
  return 'is-quality';
}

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
  const [checkedMap, setCheckedMap] = useState<Record<string, boolean>>(() => loadCheckedIds());

  const copyTimerRef = useRef<number | null>(null);

  const loadGuide = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await transport.getPromptGuide();
      setDoc(data);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [transport]);

  useEffect(() => {
    void loadGuide();
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, [loadGuide]);

  const markCopied = useCallback((key: string) => {
    setCopiedKey(key);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopiedKey(null), 1600);
  }, []);

  const handleCopy = useCallback(
    async (text: string, label: string, key: string) => {
      if (!text.trim()) return;
      const ok = await copyTextToClipboard(text);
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
      await handleCopy(md, '完整 AI 游戏提示词开发规范（Markdown）', 'full-spec');
    } catch (e) {
      onNotify(`导出规范失败：${e instanceof Error ? e.message : String(e)}`, 'error');
    }
  };

  const handleCopyAntiPatterns = async () => {
    const antiTpl = doc?.templates.find((t) => t.id === 'tpl-antipattern-block');
    if (!antiTpl) return;
    await handleCopy(antiTpl.content, '3D 视觉反模式红线块', 'anti-block');
  };

  const handleSaveCustomRule = async (input: CustomPromptRuleInput) => {
    const next = await transport.upsertCustomPromptRule(input);
    setDoc(next);
    onNotify(
      input.id ? `已更新自沉淀规则「${input.title}」` : `已将「${input.title}」沉淀进规范库`,
      'ok',
    );
  };

  const handleDeleteCustomRule = async (rule: PromptGuideRule) => {
    try {
      const next = await transport.deleteCustomPromptRule(rule.id);
      setDoc(next);
      setConfirmDeleteId(null);
      onNotify(`已删除自沉淀规则「${rule.title}」`, 'info');
    } catch (e) {
      onNotify(`删除失败：${e instanceof Error ? e.message : String(e)}`, 'error');
    }
  };

  const updateCheckedMap = (next: Record<string, boolean>) => {
    setCheckedMap(next);
    try {
      window.localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // 忽略私有存储受限环境
    }
  };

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
    sectionFilter !== 'all_sections' || priorityFilter !== 'all' || query.trim().length > 0;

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
    <div className="gp-pg-page">
      {/* 顶部暖纸编辑风头卡：定位、统计与高频一键动作 */}
      <section className="gp-card gp-pg-hero">
        <div className="gp-pg-hero-top">
          <div className="gp-pg-hero-copy">
            <div className="gp-detail-badges">
              <span className="gp-pill is-accent">
                <IconBook size={11} />
                <span>AI 游戏提示词开发规范 · {doc.version}</span>
              </span>
              <span className="gp-pill gp-mono">
                {doc.chapters.length} 章 · {doc.builtinRules.length} 条实战规律
              </span>
              <span className={`gp-pill gp-mono ${doc.customRules.length > 0 ? 'is-ok' : ''}`}>
                自沉淀 {doc.customRules.length} 条
              </span>
              <span className="gp-pill gp-mono">更新 {doc.updatedAt}</span>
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
                title={`返回《${activeGame.name}》的 02 提示词工坊`}
              >
                <IconDesign size={12} />
                <span>返回「{activeGame.name}」工坊</span>
              </button>
            )}
          </div>
        </div>

        {/* 模式切换 + 检索 + 维度筛选条 */}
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
              即拷模板与发稿自检（{checkedCount}/{checklistItems.length}）
            </button>
          </div>

          {subView !== 'templates' && (
            <div className="gp-pg-search-wrap">
              <IconSearch size={13} />
              <input
                type="text"
                className="gp-pg-search-input"
                aria-label="搜索提示词规范"
                placeholder="搜关键词、反模式或案例（如 焦散 / 菲涅耳 / 气泡 / 封面 / 黏性）..."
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
            <div className="gp-pg-filter-group" role="group" aria-label="按目标板块筛选">
              {SECTION_FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={`gp-pg-chip ${sectionFilter === f.id ? 'is-active' : ''}`}
                  onClick={() => setSectionFilter(f.id)}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="gp-pg-filter-right">
              <div className="gp-pg-filter-group" role="group" aria-label="按约束级别筛选">
                {PRIORITY_FILTERS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className={`gp-pg-chip ${priorityFilter === p.id ? 'is-active' : ''}`}
                    onClick={() => setPriorityFilter(p.id)}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <span className="gp-settings-hint gp-mono">
                命中 {filteredRules.length}/{allRules.length} 条
              </span>
              {hasActiveFilter && (
                <button type="button" className="gp-btn gp-btn-sm gp-btn-subtle" onClick={resetFilters}>
                  重置筛选
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {/* 模式 1：按章分栏阅读（左侧章节目录 + 右侧精编规则卡） */}
      {subView === 'chapters' && (
        <div className="gp-pg-split">
          <aside className="gp-card gp-pg-toc" aria-label="规范章节目录">
            <div className="gp-pg-toc-head">
              <span>章节目录</span>
              <span className="gp-pill gp-mono">{doc.chapters.length} 章</span>
            </div>
            <div className="gp-pg-toc-list gp-scroll-col">
              <button
                type="button"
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
                    className={`gp-pg-toc-item ${selectedChapterId === ch.id ? 'is-active' : ''} ${
                      count === 0 ? 'is-dim' : ''
                    }`}
                    onClick={() => setSelectedChapterId(ch.id)}
                  >
                    <span className="gp-pg-toc-idx gp-mono">{ch.indexLabel}</span>
                    <span className="gp-pg-toc-name" title={ch.title}>
                      {ch.title}
                    </span>
                    <span className="gp-pg-toc-count gp-mono">{count}</span>
                  </button>
                );
              })}
            </div>
          </aside>

          <div className="gp-pg-stream gp-scroll-col">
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
                          <div>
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
                          return (
                            <article key={r.id} className="gp-card gp-pg-rule-card">
                              <div className="gp-pg-rule-head">
                                <div className="gp-pg-rule-title-wrap">
                                  <span className="gp-pg-rule-code gp-mono">{r.code}</span>
                                  <span className={`gp-pg-priority ${priorityToneClass(r.priority)}`}>
                                    {promptRulePriorityLabel(r.priority)}
                                  </span>
                                  <span className="gp-pill">
                                    {promptTargetSectionLabel(r.targetSection)}
                                  </span>
                                  {!r.builtin && <span className="gp-pill is-ok">自沉淀</span>}
                                  <h3>{r.title}</h3>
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
                                        className="gp-btn gp-btn-sm gp-btn-subtle"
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
                                            onClick={() => void handleDeleteCustomRule(r)}
                                          >
                                            确认删除
                                          </button>
                                          <button
                                            type="button"
                                            className="gp-btn gp-btn-sm"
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
                                          onClick={() => setConfirmDeleteId(r.id)}
                                        >
                                          <IconTrash size={12} />
                                        </button>
                                      )}
                                    </>
                                  )}
                                </div>
                              </div>

                              <p className="gp-pg-rule-summary">{r.summary}</p>

                              {(r.badPrompt || r.goodPrompt) && (
                                <div className="gp-pg-diff-grid">
                                  <div className="gp-pg-diff-box is-bad">
                                    <div className="gp-pg-diff-label">✕ 踩坑写法（模糊 / 偷懒）</div>
                                    <p>{r.badPrompt || '（未填写反例）'}</p>
                                  </div>
                                  <div className="gp-pg-diff-box is-good">
                                    <div className="gp-pg-diff-label">✓ 高分写法（量化 / 可验收）</div>
                                    <p>{r.goodPrompt || '（未填写正例）'}</p>
                                  </div>
                                </div>
                              )}

                              {(r.whyItWorks || r.caseEvidence || r.tags.length > 0) && (
                                <div className="gp-pg-meta-foot">
                                  {r.whyItWorks && (
                                    <div className="gp-pg-meta-line">
                                      <strong>底层原因：</strong>
                                      <span>{r.whyItWorks}</span>
                                    </div>
                                  )}
                                  {r.caseEvidence && (
                                    <div className="gp-pg-meta-line">
                                      <strong>实战印证：</strong>
                                      <span>{r.caseEvidence}</span>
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
        <div className="gp-pg-compare-scroll gp-scroll-col">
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
                    <th style={{ width: '22%' }}>规律与落点</th>
                    <th style={{ width: '34%' }}>✕ 踩坑模糊写法（容易跑偏）</th>
                    <th style={{ width: '36%' }}>✓ 高分量化写法（直接照抄）</th>
                    <th style={{ width: '8%' }}>复制</th>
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
                            </div>
                            <strong>{r.title}</strong>
                            <span className="gp-settings-hint">
                              {promptTargetSectionLabel(r.targetSection)}
                            </span>
                          </div>
                        </td>
                        <td className="gp-pg-cmp-bad">{r.badPrompt || '—'}</td>
                        <td className="gp-pg-cmp-good">{r.goodPrompt || r.summary}</td>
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
        <div className="gp-pg-templates-scroll gp-scroll-col">
          <section className="gp-card gp-pg-checklist-card">
            <div className="gp-pg-checklist-head">
              <div>
                <h2>提示词发稿前 12 项自检清单</h2>
                <p className="gp-settings-hint" style={{ margin: '2px 0 0' }}>
                  开工派发双总监前逐项核对，避免因为提示词盲区白白返工 3～5 轮。
                </p>
              </div>
              <div className="gp-pg-checklist-actions">
                <span className={`gp-pill gp-mono ${checkedCount === checklistItems.length && checklistItems.length > 0 ? 'is-ok' : 'is-accent'}`}>
                  完成度 {checkedCount}/{checklistItems.length}（{checklistPct}%）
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
                      onChange={(e) =>
                        updateCheckedMap({ ...checkedMap, [item.id]: e.target.checked })
                      }
                    />
                    <div className="gp-pg-check-body">
                      <div className="gp-pg-check-top">
                        <span className="gp-pg-rule-code gp-mono">{item.indexLabel}</span>
                        <strong>{item.title}</strong>
                        <span className="gp-pill">{promptTargetSectionLabel(item.targetSection)}</span>
                      </div>
                      <p>{item.detail}</p>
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
                    <div>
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
