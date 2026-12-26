import React, { useEffect, useState } from 'react';
import { buildIdeaBriefTemplate, countChars } from '../../designPresets';
import type { GamePlatformTransport } from '../../transport';
import {
  isPlayableGame,
  sourceKindLabel,
  type GameEntry,
} from '../../types';
import {
  IconCheck,
  IconCopy,
  IconDesign,
  IconPlus,
  IconSpark,
} from '../Icons';
import { MarkdownViewer } from '../MarkdownViewer';

interface ProjectIdeaTabProps {
  game: GameEntry;
  ideaBrief: string;
  loaded: boolean;
  isDirty: boolean;
  saveState: 'idle' | 'saving' | 'saved' | 'error';
  transport: GamePlatformTransport;
  onChangeIdeaBrief: (next: string) => void;
  onSaveNow: () => void;
  onCopyText: (text: string, label: string) => void;
  onOpenCreateIdea: () => void;
  onGoToPrompts: () => void;
  onNotify: (msg: string, tone?: 'info' | 'ok' | 'error') => void;
}

export const ProjectIdeaTab: React.FC<ProjectIdeaTabProps> = ({
  game,
  ideaBrief,
  loaded,
  isDirty,
  saveState,
  transport,
  onChangeIdeaBrief,
  onSaveNow,
  onCopyText,
  onOpenCreateIdea,
  onGoToPrompts,
  onNotify,
}) => {
  const hasIdea = ideaBrief.trim().length > 0;
  // 默认预览优先：有内容默认进预览态，空白则自动展开编辑方便马上记录灵感
  const [mode, setMode] = useState<'preview' | 'edit'>(() => (hasIdea ? 'preview' : 'edit'));
  const [modeSyncedForGame, setModeSyncedForGame] = useState<string | null>(null);

  useEffect(() => {
    if (!loaded) return;
    if (modeSyncedForGame === game.id) return;
    setMode(ideaBrief.trim().length > 0 ? 'preview' : 'edit');
    setModeSyncedForGame(game.id);
  }, [loaded, game.id, ideaBrief, modeSyncedForGame]);

  const chars = countChars(ideaBrief);
  const playable = isPlayableGame(game);

  return (
    <div className="gp-pane-scroll gp-scroll-col gp-proj-tab-scroll">
      <section className="gp-card gp-proj-idea-card" aria-label="01 创意先行">
        <div className="gp-design-sec-head">
          <div className="gp-design-sec-title-wrap">
            <span className="gp-design-sec-index gp-mono">01</span>
            <div className="gp-design-sec-titles">
              <div className="gp-design-sec-title-line">
                <h3>创意先行 · 核心灵感与标杆定位</h3>
                <span className="gp-design-owner-tag">
                  {playable ? '已落地可玩' : '构想孵化中'}
                </span>
              </div>
              <p>
                先用几段大白话定住「一句话灵感、参考标杆气质、灵魂记忆点与待验证纠偏红线」，再流转到 02 提示词工坊拆成 5 块开发规格。
              </p>
            </div>
          </div>

          <div className="gp-design-sec-tools">
            <span className="gp-pill gp-mono">{chars} 字</span>
            <button
              type="button"
              className="gp-btn gp-btn-sm gp-btn-subtle"
              onClick={onOpenCreateIdea}
              title="从零新建一条纯创意项目"
            >
              <IconPlus size={11} />
              <span>新建创意项目</span>
            </button>

            <button
              type="button"
              className={`gp-btn gp-btn-sm ${mode === 'edit' ? 'gp-btn-accent-soft' : ''}`}
              disabled={!loaded}
              onClick={() => setMode((m) => (m === 'preview' ? 'edit' : 'preview'))}
            >
              <span>{mode === 'preview' ? '编辑创意' : '完成预览'}</span>
            </button>

            {!hasIdea && (
              <button
                type="button"
                className="gp-btn gp-btn-sm gp-btn-subtle"
                disabled={!loaded}
                onClick={() => {
                  onChangeIdeaBrief(buildIdeaBriefTemplate(game.name));
                  setMode('edit');
                  onNotify('已填入「创意先行」结构化模板', 'ok');
                }}
              >
                <IconSpark size={11} />
                <span>填入模板</span>
              </button>
            )}

            <button
              type="button"
              className="gp-btn gp-btn-sm"
              disabled={!hasIdea}
              onClick={() => onCopyText(ideaBrief, '01 创意先行简报')}
            >
              <IconCopy size={11} />
              <span>复制</span>
            </button>

            <button
              type="button"
              className={`gp-btn gp-btn-sm ${isDirty ? 'gp-btn-primary' : ''}`}
              disabled={!loaded || saveState === 'saving'}
              onClick={onSaveNow}
              title="立即保存 (Ctrl+S)"
            >
              <IconCheck size={11} />
              <span>{saveState === 'saving' ? '保存中...' : isDirty ? '保存' : '已保存'}</span>
            </button>
          </div>
        </div>

        <div className="gp-proj-idea-body">
          {mode === 'edit' ? (
            <textarea
              className="gp-textarea gp-proj-idea-textarea"
              aria-label="创意先行简报"
              placeholder={
                '用大白话记录这款游戏最打动你的灵感……\n\n建议包含：\n1. 一句话核心灵感\n2. 标杆对照与核心气质（严禁照抄源码，只提取气质）\n3. 2～3 个灵魂记忆点与需要规避的塑料感反模式'
              }
              value={ideaBrief}
              disabled={!loaded}
              spellCheck={false}
              onChange={(e) => onChangeIdeaBrief(e.target.value)}
            />
          ) : hasIdea ? (
            <div className="gp-proj-md-reading">
              <MarkdownViewer
                gameId={game.id}
                content={ideaBrief}
                transport={transport}
                onNotify={onNotify}
              />
            </div>
          ) : (
            <div className="gp-design-preview-empty">
              <p>《{game.name}》还没有填写「创意先行」简报。</p>
              <div style={{ display: 'inline-flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="gp-btn gp-btn-sm gp-btn-primary"
                  onClick={() => setMode('edit')}
                >
                  开始撰写灵感
                </button>
                <button
                  type="button"
                  className="gp-btn gp-btn-sm"
                  onClick={() => {
                    onChangeIdeaBrief(buildIdeaBriefTemplate(game.name));
                    setMode('edit');
                    onNotify('已填入「创意先行」模板', 'ok');
                  }}
                >
                  <IconSpark size={11} />
                  <span>一键填入模板</span>
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="gp-proj-idea-foot">
          <div className="gp-proj-meta-chips">
            <span className="gp-pill">{sourceKindLabel(game.sourceKind)}</span>
            <span className="gp-pill">{game.category}</span>
            {game.tags.slice(0, 6).map((tag) => (
              <span key={tag} className="gp-pill">
                {tag}
              </span>
            ))}
          </div>

          <button
            type="button"
            className="gp-btn gp-btn-primary"
            onClick={onGoToPrompts}
          >
            <IconDesign size={12} />
            <span>下一步：02 提示词工坊 →</span>
          </button>
        </div>
      </section>
    </div>
  );
};
