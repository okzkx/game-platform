import React, { useEffect, useState } from 'react';
import type { GamePlatformTransport } from '../transport';
import {
  formatPlayDuration,
  formatScore,
  isPlayableGame,
  sourceKindLabel,
  type ActiveGameInstance,
  type GameEntry,
  type GameReadmeDto,
  type GameSaveEnvelope,
} from '../types';
import {
  IconBook,
  IconCube,
  IconDesign,
  IconFolder,
  IconPin,
  IconPinFilled,
  IconPlay,
  IconStar,
  IconStarFilled,
  IconStop,
  IconTrash,
  IconTrophy,
} from './Icons';
import { MarkdownViewer } from './MarkdownViewer';

interface GameDetailViewProps {
  game: GameEntry;
  activeInstance?: ActiveGameInstance;
  transport: GamePlatformTransport;
  saveVersion?: number;
  onPlay: (game: GameEntry) => void;
  onOpenDesign: (game: GameEntry) => void;
  onCloseInstance?: (gameId: string) => void;
  onTogglePin: (gameId: string) => void;
  onToggleFavorite: (gameId: string) => void;
  onEdit: (game: GameEntry) => void;
  onRemove: (game: GameEntry) => void;
  onOpenFolder?: (path: string) => void;
  onNotify: (msg: string, tone?: 'info' | 'ok' | 'error') => void;
}

function formatTs(ts?: number | null): string {
  if (!ts) return '—';
  const d = new Date(ts * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const GameDetailView: React.FC<GameDetailViewProps> = ({
  game,
  activeInstance,
  transport,
  saveVersion = 0,
  onPlay,
  onOpenDesign,
  onCloseInstance,
  onTogglePin,
  onToggleFavorite,
  onEdit,
  onRemove,
  onOpenFolder,
  onNotify,
}) => {
  const [readme, setReadme] = useState<GameReadmeDto | null>(null);
  const [saveEnv, setSaveEnv] = useState<GameSaveEnvelope | null>(null);
  const [confirmClearSave, setConfirmClearSave] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setReadme(null);
    setConfirmClearSave(false);
    void transport
      .getGameReadme(game.id)
      .then((dto) => {
        if (!cancelled) setReadme(dto);
      })
      .catch(() => {
        if (!cancelled) {
          setReadme({ found: false, content: '', truncated: false, isPlainText: false });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [game.id, transport]);

  useEffect(() => {
    let cancelled = false;
    void transport
      .getGameSave(game.id)
      .then((env) => {
        if (!cancelled) setSaveEnv(env);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [game.id, saveVersion, transport]);

  const hasSavedState = saveEnv !== null && saveEnv.state !== null && saveEnv.state !== undefined;

  const handleClearSave = async () => {
    try {
      const next = await transport.clearGameState(game.id);
      setSaveEnv(next);
      setConfirmClearSave(false);
      onNotify(`已清空「${game.name}」的本地进度存档（高分榜已保留）`, 'ok');
    } catch (e) {
      onNotify(`清空存档失败：${e instanceof Error ? e.message : String(e)}`, 'error');
    }
  };

  return (
    <div className="gp-pane-scroll gp-scroll-col">
      {/* 游戏档案头卡 */}
      <section className="gp-hero-card gp-detail-hero">
        <div className="gp-detail-head-grid">
          <div
            className="gp-detail-cover"
            style={{
              borderColor: `color-mix(in srgb, ${game.accentColor || '#1b568e'} 36%, var(--border))`,
              background: `linear-gradient(135deg, color-mix(in srgb, ${game.accentColor || '#1b568e'} 16%, var(--bg-canvas)), var(--bg-elevated))`,
            }}
          >
            {game.coverDataUrl ? (
              <img src={game.coverDataUrl} alt={`${game.name} 封面`} />
            ) : (
              <div className="gp-detail-cover-fallback">
                <IconCube size={34} />
                <span>{game.name}</span>
              </div>
            )}
          </div>

          <div className="gp-detail-meta">
            <div className="gp-detail-badges">
              <span className="gp-pill is-accent">{sourceKindLabel(game.sourceKind)}</span>
              <span className="gp-pill">{game.category}</span>
              {game.engineTags.map((tag) => (
                <span key={tag} className="gp-pill">
                  {tag}
                </span>
              ))}
              {activeInstance && (
                <span className={`gp-pill ${activeInstance.status === 'playing' ? 'is-ok' : 'is-warn'}`}>
                  {activeInstance.status === 'playing'
                    ? `运行中 · ${activeInstance.fps || 60} FPS`
                    : '后台保活暂停中'}
                </span>
              )}
            </div>

            <h1 className="gp-hero-title">{game.name}</h1>
            <p className="gp-hero-sub">{game.subtitle || game.description}</p>

            <div className="gp-detail-actions">
              {isPlayableGame(game) ? (
                <>
                  <button
                    type="button"
                    className="gp-btn gp-btn-primary"
                    style={{ height: 32, padding: '0 14px', fontSize: 12.5 }}
                    onClick={() => onPlay(game)}
                  >
                    <IconPlay size={13} />
                    <span>{activeInstance ? '返回 3D 游戏舞台' : '立即开玩'}</span>
                  </button>

                  <button
                    type="button"
                    className="gp-btn"
                    style={{ height: 32, padding: '0 12px', fontSize: 12.5 }}
                    onClick={() => onOpenDesign(game)}
                  >
                    <IconDesign size={13} />
                    <span>游戏设计</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="gp-btn gp-btn-primary"
                  style={{ height: 32, padding: '0 14px', fontSize: 12.5 }}
                  onClick={() => onOpenDesign(game)}
                >
                  <IconDesign size={13} />
                  <span>进入游戏设计</span>
                </button>
              )}

              {activeInstance && onCloseInstance && (
                <button
                  type="button"
                  className="gp-btn gp-btn-danger"
                  onClick={() => onCloseInstance(game.id)}
                >
                  <IconStop size={12} />
                  <span>关闭释放显存</span>
                </button>
              )}

              <button
                type="button"
                className={`gp-btn ${game.favorite ? 'gp-btn-accent-soft' : ''}`}
                onClick={() => onToggleFavorite(game.id)}
              >
                {game.favorite ? <IconStarFilled size={12} /> : <IconStar size={12} />}
                <span>{game.favorite ? '已收藏' : '收藏'}</span>
              </button>

              <button
                type="button"
                className={`gp-btn ${game.pinned ? 'gp-btn-accent-soft' : ''}`}
                onClick={() => onTogglePin(game.id)}
              >
                {game.pinned ? <IconPinFilled size={12} /> : <IconPin size={12} />}
                <span>{game.pinned ? '已置顶' : '置顶'}</span>
              </button>

              <button type="button" className="gp-btn gp-btn-subtle" onClick={() => onEdit(game)}>
                编辑档案
              </button>

              {(game.sourceKind === 'local_dir' || game.sourceKind === 'local_html') &&
                onOpenFolder && (
                  <button
                    type="button"
                    className="gp-btn gp-btn-subtle"
                    onClick={() => onOpenFolder(game.rootPath)}
                  >
                    <IconFolder size={12} />
                    <span>打开目录</span>
                  </button>
                )}

              {game.sourceKind !== 'builtin' && (
                <button
                  type="button"
                  className="gp-btn gp-btn-subtle"
                  title="仅从清册移出，不删除本地磁盘文件"
                  onClick={() => onRemove(game)}
                >
                  <IconTrash size={12} />
                  <span>移出清册</span>
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="gp-kpi-grid">
          <div className="gp-kpi-card">
            <span className="gp-kpi-label">个人最高分</span>
            <strong className="gp-kpi-value gp-mono">{formatScore(game.bestScore)}</strong>
          </div>
          <div className="gp-kpi-card">
            <span className="gp-kpi-label">累计游玩时长</span>
            <strong className="gp-kpi-value gp-mono">
              {formatPlayDuration(game.totalPlaySeconds)}
            </strong>
          </div>
          <div className="gp-kpi-card">
            <span className="gp-kpi-label">启动次数</span>
            <strong className="gp-kpi-value gp-mono">{game.playCount}</strong>
          </div>
          <div className="gp-kpi-card">
            <span className="gp-kpi-label">最近游玩</span>
            <strong className="gp-kpi-value gp-mono" style={{ fontSize: 13.5, paddingTop: 5 }}>
              {formatTs(game.lastPlayedAt)}
            </strong>
          </div>
        </div>

        {game.controls.length > 0 && (
          <div className="gp-controls-strip">
            <span className="gp-controls-label">按键操作：</span>
            {game.controls.map((c, idx) => (
              <span key={`${c.key}-${idx}`} className="gp-control-chip">
                <span className="gp-kbd">{c.key}</span>
                <span>{c.action}</span>
              </span>
            ))}
          </div>
        )}
      </section>

      {/* 下方双栏：左侧 README 介绍，右侧排行榜与本地存档 */}
      <div className="gp-detail-columns">
        <section className="gp-card gp-detail-readme-card">
          <div className="gp-card-head">
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <IconBook size={14} />
              <h3>游戏介绍与玩法说明</h3>
            </div>
            <span className="gp-pill gp-mono">
              {readme?.found ? readme.fileName ?? 'README.md' : `v${game.version}`}
            </span>
          </div>

          {readme?.found ? (
            <MarkdownViewer
              gameId={game.id}
              content={readme.content}
              isPlainText={readme.isPlainText}
              transport={transport}
              onNotify={onNotify}
            />
          ) : (
            <div className="gp-md">
              <p>
                {game.description ||
                  (isPlayableGame(game)
                    ? '纯 Web（Three.js）小游戏，点击上方「立即开玩」在右侧隔离 3D 舞台中畅玩。'
                    : '纯提示词游戏设计构想，点击上方「进入游戏设计」记录 5 块核心开发提示词（玩法 / 美术 / UI / 音频 / 技术工程），制作完成后可原位关联游戏本体。')}
              </p>
              {isPlayableGame(game) && (
                <p className="gp-settings-hint gp-mono">
                  入口：{game.sourceKind === 'builtin' ? `games/${game.rootPath}/${game.entryFile}` : `${game.rootPath} (${game.entryFile})`}
                </p>
              )}
            </div>
          )}
        </section>

        <div className="gp-detail-side-col">
          <section className="gp-card">
            <div className="gp-card-head">
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <IconTrophy size={14} />
                <h3>本地高分榜</h3>
              </div>
              <span className="gp-pill gp-mono">
                {saveEnv?.highScores.length ?? 0} 条记录
              </span>
            </div>

            {!saveEnv || saveEnv.highScores.length === 0 ? (
              <div className="gp-empty-inline">
                暂无历史得分记录，开玩一局即可自动上榜。
              </div>
            ) : (
              <ol className="gp-score-list">
                {saveEnv.highScores.slice(0, 10).map((rec, i) => (
                  <li key={rec.id} className={`gp-score-row ${i === 0 ? 'is-top' : ''}`}>
                    <span className="gp-score-rank gp-mono">#{i + 1}</span>
                    <span className="gp-score-val gp-mono">{formatScore(rec.score)}</span>
                    <span className="gp-score-label">{rec.label || '标准模式'}</span>
                    <span className="gp-score-time gp-mono">{formatTs(rec.achievedAt)}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section className="gp-card">
            <div className="gp-card-head">
              <h3>独立进度存档</h3>
              <span className={`gp-pill ${hasSavedState ? 'is-ok' : ''}`}>
                {hasSavedState ? '已有存档' : '空槽'}
              </span>
            </div>
            {hasSavedState ? (
              <>
                <div className="gp-settings-hint">
                  最近同步：<span className="gp-mono">{formatTs(saveEnv?.updatedAt)}</span>
                </div>
                <pre className="gp-save-preview gp-mono">
                  {JSON.stringify(saveEnv?.state, null, 2)}
                </pre>
                {confirmClearSave ? (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="gp-btn gp-btn-sm gp-btn-danger"
                      onClick={() => void handleClearSave()}
                    >
                      确认清空进度
                    </button>
                    <button
                      type="button"
                      className="gp-btn gp-btn-sm"
                      onClick={() => setConfirmClearSave(false)}
                    >
                      取消
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="gp-btn gp-btn-sm gp-btn-subtle"
                    onClick={() => setConfirmClearSave(true)}
                  >
                    清空进度存档
                  </button>
                )}
              </>
            ) : (
              <div className="gp-empty-inline">
                该游戏尚未写入关卡进度存档（存档统一隔离保存在平台私有目录，清缓存不丢失）。
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
