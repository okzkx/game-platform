import React, { useEffect, useState } from 'react';
import {
  promptRulePriorityLabel,
  promptTargetSectionLabel,
  type CustomPromptRuleInput,
  type PromptGuideChapter,
  type PromptGuideRule,
  type PromptRulePriority,
  type PromptTargetSection,
} from '../types';
import { IconCheck, IconX } from './Icons';

interface PromptRuleModalProps {
  chapters: PromptGuideChapter[];
  editingRule: PromptGuideRule | null;
  defaultChapterId?: string;
  onSave: (input: CustomPromptRuleInput) => Promise<void>;
  onClose: () => void;
}

const PRIORITIES: readonly PromptRulePriority[] = ['must', 'pitfall', 'quality'];
const TARGET_SECTIONS: readonly PromptTargetSection[] = [
  'all',
  'idea',
  'gameplay',
  'art',
  'ui_hud',
  'audio',
  'tech',
];

export const PromptRuleModal: React.FC<PromptRuleModalProps> = ({
  chapters,
  editingRule,
  defaultChapterId,
  onSave,
  onClose,
}) => {
  const [chapterId, setChapterId] = useState(
    editingRule?.chapterId || defaultChapterId || chapters[0]?.id || 'ch8-verification',
  );
  const [title, setTitle] = useState(editingRule?.title ?? '');
  const [priority, setPriority] = useState<PromptRulePriority>(editingRule?.priority ?? 'pitfall');
  const [targetSection, setTargetSection] = useState<PromptTargetSection>(
    editingRule?.targetSection ?? 'art',
  );
  const [summary, setSummary] = useState(editingRule?.summary ?? '');
  const [badPrompt, setBadPrompt] = useState(editingRule?.badPrompt ?? '');
  const [goodPrompt, setGoodPrompt] = useState(editingRule?.goodPrompt ?? '');
  const [whyItWorks, setWhyItWorks] = useState(editingRule?.whyItWorks ?? '');
  const [caseEvidence, setCaseEvidence] = useState(editingRule?.caseEvidence ?? '');
  const [copySnippet, setCopySnippet] = useState(editingRule?.copySnippet ?? '');
  const [tagsText, setTagsText] = useState((editingRule?.tags ?? []).join('，'));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('请填写规则标题');
      return;
    }
    if (!summary.trim()) {
      setError('请填写规律要点');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const tags = tagsText
        .split(/[,，、\s]+/)
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 8);
      await onSave({
        id: editingRule?.id ?? null,
        chapterId,
        title: title.trim(),
        priority,
        targetSection,
        summary: summary.trim(),
        badPrompt: badPrompt.trim(),
        goodPrompt: goodPrompt.trim(),
        whyItWorks: whyItWorks.trim(),
        caseEvidence: caseEvidence.trim(),
        copySnippet: copySnippet.trim(),
        tags,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="gp-modal-backdrop" onClick={onClose}>
      <div
        className="gp-modal-box gp-pg-modal"
        role="dialog"
        aria-modal="true"
        aria-label={editingRule ? '编辑自沉淀提示词规范' : '新增自沉淀提示词规范'}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="gp-modal-head">
          <h3>{editingRule ? `编辑自沉淀规则 · ${editingRule.code}` : '沉淀新的提示词开发规律'}</h3>
          <button type="button" className="gp-icon-btn" onClick={onClose} aria-label="关闭弹窗">
            <IconX size={13} />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="gp-pg-modal-form">
          <div className="gp-modal-body gp-scroll-col">
            <p className="gp-settings-hint" style={{ margin: 0 }}>
              规则将原子保存至平台私有目录（支持 `.bak` 自愈），并在下一次 `/game-dev` 时通过 MCP 规范导出同步生效。
            </p>

            <div className="gp-pg-form-row-3">
              <div className="gp-field">
                <label htmlFor="gp-pr-chapter">归属章节</label>
                <select
                  id="gp-pr-chapter"
                  className="gp-select"
                  value={chapterId}
                  onChange={(e) => setChapterId(e.target.value)}
                >
                  {chapters.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      {ch.indexLabel} · {ch.title}
                    </option>
                  ))}
                </select>
              </div>

              <div className="gp-field">
                <label htmlFor="gp-pr-priority">约束级别</label>
                <select
                  id="gp-pr-priority"
                  className="gp-select"
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as PromptRulePriority)}
                >
                  {PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {promptRulePriorityLabel(p)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="gp-field">
                <label htmlFor="gp-pr-section">适用提示词板块</label>
                <select
                  id="gp-pr-section"
                  className="gp-select"
                  value={targetSection}
                  onChange={(e) => setTargetSection(e.target.value as PromptTargetSection)}
                >
                  {TARGET_SECTIONS.map((s) => (
                    <option key={s} value={s}>
                      {promptTargetSectionLabel(s)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="gp-field">
              <label htmlFor="gp-pr-title">规则标题（必填）</label>
              <input
                id="gp-pr-title"
                type="text"
                className="gp-input"
                placeholder="例如：立体闭环赛道必须采用平行传输标架，禁止默认 Frenet 翻转"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                autoFocus
              />
            </div>

            <div className="gp-field">
              <label htmlFor="gp-pr-summary">核心规律要点（必填）</label>
              <textarea
                id="gp-pr-summary"
                className="gp-textarea"
                rows={2}
                placeholder="用一两句大白话讲清这条规律要求怎么写、解决什么核心问题……"
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
              />
            </div>

            <div className="gp-pg-form-row-2">
              <div className="gp-field">
                <label htmlFor="gp-pr-bad">❌ 踩坑写法（反例，可选）</label>
                <textarea
                  id="gp-pr-bad"
                  className="gp-textarea"
                  rows={2}
                  placeholder="模糊或让 AI 偷懒跑偏的写法……"
                  value={badPrompt}
                  onChange={(e) => setBadPrompt(e.target.value)}
                />
              </div>

              <div className="gp-field">
                <label htmlFor="gp-pr-good">✅ 高分写法（正例，可选）</label>
                <textarea
                  id="gp-pr-good"
                  className="gp-textarea"
                  rows={2}
                  placeholder="量化、明确边界、可直接验收的高分写法……"
                  value={goodPrompt}
                  onChange={(e) => setGoodPrompt(e.target.value)}
                />
              </div>
            </div>

            <div className="gp-pg-form-row-2">
              <div className="gp-field">
                <label htmlFor="gp-pr-why">底层原因（可选）</label>
                <input
                  id="gp-pr-why"
                  type="text"
                  className="gp-input"
                  placeholder="为什么这样写有效？"
                  value={whyItWorks}
                  onChange={(e) => setWhyItWorks(e.target.value)}
                />
              </div>

              <div className="gp-field">
                <label htmlFor="gp-pr-evidence">实战印证来源（可选）</label>
                <input
                  id="gp-pr-evidence"
                  type="text"
                  className="gp-input"
                  placeholder="例如：步骤 8 卡丁车赛道 R1 看图审修"
                  value={caseEvidence}
                  onChange={(e) => setCaseEvidence(e.target.value)}
                />
              </div>
            </div>

            <div className="gp-field">
              <label htmlFor="gp-pr-snippet">一键复制提示词片段（留空将自动由标题与高分写法生成）</label>
              <textarea
                id="gp-pr-snippet"
                className="gp-textarea gp-mono"
                rows={2}
                placeholder="可直接粘贴进项目「02 提示词工坊」的精炼约束句……"
                value={copySnippet}
                onChange={(e) => setCopySnippet(e.target.value)}
              />
            </div>

            <div className="gp-field">
              <label htmlFor="gp-pr-tags">关键词标签（用逗号分隔，最多 8 个）</label>
              <input
                id="gp-pr-tags"
                type="text"
                className="gp-input"
                placeholder="例如：赛道，平行传输，防翻转"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
              />
            </div>

            {error && <div className="gp-design-inline-err">{error}</div>}
          </div>

          <div className="gp-modal-foot" style={{ padding: '10px 16px' }}>
            <button type="button" className="gp-btn" onClick={onClose} disabled={saving}>
              取消
            </button>
            <button type="submit" className="gp-btn gp-btn-primary" disabled={saving}>
              <IconCheck size={12} />
              <span>{saving ? '保存中...' : editingRule ? '保存修订' : '写入规范库'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
