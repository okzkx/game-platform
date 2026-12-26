import React, { useMemo, useState } from 'react';
import {
  formatPlayDuration,
  formatScore,
  isPlayableGame,
  sourceKindLabel,
  type ActiveGameInstance,
  type GameEntry,
} from '../types';
import {
  IconActivity,
  IconBook,
  IconCube,
  IconDesign,
  IconPause,
  IconPlay,
  IconStop,
  IconTrophy,
} from './Icons';

type StatsSortKey = 'best_score' | 'play_time' | 'play_count' | 'recent';

interface MonitorStatsViewProps {
  games: GameEntry[];
  activeInstances: Record<string, ActiveGameInstance>;
  keepaliveLimit: number;
  onFocusGame: (game: GameEntry) => void;
  onInspectGame: (game: GameEntry) => void;
  onOpenDesign: (game: GameEntry) => void;
  onPauseGame: (gameId: string) => void;
  onResumeGame: (gameId: string) => void;
  onCloseGame: (gameId: string) => void;
  onCloseBackgroundGames: () => void;
  onCloseAllGames: () => void;
  gallerySection?: React.ReactNode;
}

function formatDateTime(ts?: number | null): string {
  if (!ts) return '尚未游玩';
  const d = new Date(ts * 1000);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${mi}`;
}

export const MonitorStatsView: React.FC<MonitorStatsViewProps> = ({
  games,
  activeInstances,
  keepaliveLimit,
  onFocusGame,
  onInspectGame,
  onOpenDesign,
  onPauseGame,
  onResumeGame,
  onCloseGame,
  onCloseBackgroundGames,
  onCloseAllGames,
  gallerySection,
}) => {
  const [sortBy, setSortBy] = useState<StatsSortKey>('best_score');

  const gameById = useMemo(() => {
    const map = new Map<string, GameEntry>();
    for (const g of games) map.set(g.id, g);
    return map;
  }, [games]);

  const instanceList = useMemo(() => {
    return Object.values(activeInstances).sort((a, b) => {
      if (a.status !== b.status) return a.status === 'playing' ? -1 : 1;
      return b.lastActiveAt - a.lastActiveAt;
    });
  }, [activeInstances]);

  const playableGames = useMemo(() => games.filter(isPlayableGame), [games]);

  const summary = useMemo(() => {
    let playing = 0;
    let paused = 0;
    for (const inst of instanceList) {
      if (inst.status === 'playing') playing += 1;
      else paused += 1;
    }
    let totalPlaySeconds = 0;
    let totalPlayCount = 0;
    let scoredGames = 0;
    for (const g of games) {
      totalPlaySeconds += g.totalPlaySeconds;
      totalPlayCount += g.playCount;
      if (typeof g.bestScore === 'number') scoredGames += 1;
    }
    return { playing, paused, totalPlaySeconds, totalPlayCount, scoredGames };
  }, [instanceList, games]);

  const rankedGames = useMemo(() => {
    const list = [...games];
    list.sort((a, b) => {
      if (sortBy === 'best_score') {
        const sa = a.bestScore ?? -1;
        const sb = b.bestScore ?? -1;
        if (sa !== sb) return sb - sa;
        return b.totalPlaySeconds - a.totalPlaySeconds;
      }
      if (sortBy === 'play_time') {
        if (a.totalPlaySeconds !== b.totalPlaySeconds) {
          return b.totalPlaySeconds - a.totalPlaySeconds;
        }
        return b.playCount - a.playCount;
      }
      if (sortBy === 'play_count') {
        if (a.playCount !== b.playCount) return b.playCount - a.playCount;
        return b.totalPlaySeconds - a.totalPlaySeconds;
      }
      return (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0);
    });
    return list;
  }, [games, sortBy]);

  return (
    <div className="gp-pane-scroll gp-scroll-col">
      {/* 顶部运行与战绩总览卡 */}
      <section className="gp-hero-card">
        <div className="gp-hero-top">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
              <span className="gp-pill is-accent">
                <IconActivity size={11} />
                <span>运行与战绩</span>
              </span>
              <span className="gp-pill">WebGL 显存治理</span>
            </div>
            <h1 className="gp-hero-title">活跃实例监控、个人战绩与高光截图</h1>
            <p className="gp-hero-sub">
              实时观测挂载中的 Three.js WebGL 实例帧率与保活占用，支持一键释放后台显存、复盘全库游玩排行并浏览游戏截图画廊。
            </p>
          </div>

          <div style={{ display: 'inline-flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="gp-btn"
              disabled={summary.paused === 0}
              onClick={onCloseBackgroundGames}
              title="关闭所有处于后台暂停保活状态的 WebGL 实例"
            >
              <IconStop size={11} />
              <span>释放后台实例 ({summary.paused})</span>
            </button>
            <button
              type="button"
              className="gp-btn gp-btn-danger"
              disabled={instanceList.length === 0}
              onClick={onCloseAllGames}
            >
              <IconStop size={11} />
              <span>全部关闭</span>
            </button>
          </div>
        </div>

        <div className="gp-kpi-grid">
          <div className="gp-kpi-card">
            <span className="gp-kpi-label">活跃 / 保活 WebGL</span>
            <strong className="gp-kpi-value gp-mono">
              {summary.playing} / {summary.paused}
            </strong>
            <span className="gp-kpi-sub">LRU 保活上限：{keepaliveLimit} 个实例</span>
          </div>
          <div className="gp-kpi-card">
            <span className="gp-kpi-label">全库累计游玩时长</span>
            <strong className="gp-kpi-value gp-mono">
              {formatPlayDuration(summary.totalPlaySeconds)}
            </strong>
            <span className="gp-kpi-sub">由 SDK 每 10 秒自动汇总</span>
          </div>
          <div className="gp-kpi-card">
            <span className="gp-kpi-label">全库累计开局</span>
            <strong className="gp-kpi-value gp-mono">{summary.totalPlayCount}</strong>
            <span className="gp-kpi-sub">共收录 {games.length} 款纯 Web 游戏</span>
          </div>
          <div className="gp-kpi-card">
            <span className="gp-kpi-label">已入榜游戏数</span>
            <strong className="gp-kpi-value gp-mono">
              {summary.scoredGames} / {games.length}
            </strong>
            <span className="gp-kpi-sub">每款独立保存前 20 条最高分</span>
          </div>
        </div>
      </section>

      {/* 活跃与后台保活 WebGL 实例实时管控 */}
      <section className="gp-card" aria-label="活跃 WebGL 实例监控">
        <div className="gp-card-head">
          <h3>活跃与后台保活 WebGL 实例（{instanceList.length} / {keepaliveLimit}）</h3>
          <span className="gp-settings-hint">
            切走舞台后后台实例自动暂停渲染循环，关闭后立即卸载 iframe 释放显存
          </span>
        </div>

        {instanceList.length === 0 ? (
          <div className="gp-monitor-empty">
            <p>当前没有运行中或后台保活的 WebGL 游戏实例，显存占用为零。</p>
            {playableGames.length > 0 && (
              <div className="gp-monitor-quick-row">
                {playableGames.slice(0, 4).map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    className="gp-btn gp-btn-sm"
                    onClick={() => onFocusGame(g)}
                  >
                    <IconPlay size={10} />
                    <span>开玩 {g.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="gp-instance-list">
            {instanceList.map((inst) => {
              const entry = gameById.get(inst.gameId);
              const isPlaying = inst.status === 'playing';
              return (
                <div
                  key={inst.gameId}
                  className={`gp-instance-row ${isPlaying ? 'is-playing' : 'is-paused'}`}
                >
                  <div className="gp-instance-main">
                    <span className={`gp-pc-dot ${isPlaying ? 'is-playing' : 'is-paused'}`} />
                    <div className="gp-instance-info">
                      <div className="gp-instance-title-line">
                        <strong>{inst.gameName}</strong>
                        <span
                          className={`gp-pill ${isPlaying ? 'is-ok' : 'is-warn'}`}
                        >
                          {isPlaying ? '运行中' : '后台保活暂停'}
                        </span>
                        {entry && <span className="gp-pill">{entry.category}</span>}
                      </div>
                      <div className="gp-instance-metrics gp-mono">
                        <span>
                          {isPlaying
                            ? `${inst.fps} FPS · ${inst.frameMs.toFixed(1)} ms`
                            : '渲染循环已暂停'}
                        </span>
                        {inst.drawCalls !== undefined && <span>DC {inst.drawCalls}</span>}
                        <span>
                          音频：{inst.muted ? '静音' : `${Math.round(inst.volume * 100)}%`}
                        </span>
                        <span>启动于 {formatDateTime(inst.startedAt)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="gp-instance-actions">
                    {entry && (
                      <button
                        type="button"
                        className="gp-btn gp-btn-sm gp-btn-primary"
                        onClick={() => onFocusGame(entry)}
                      >
                        <IconPlay size={10} />
                        <span>切回舞台</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="gp-btn gp-btn-sm"
                      onClick={() =>
                        isPlaying ? onPauseGame(inst.gameId) : onResumeGame(inst.gameId)
                      }
                    >
                      {isPlaying ? <IconPause size={10} /> : <IconPlay size={10} />}
                      <span>{isPlaying ? '暂停' : '继续'}</span>
                    </button>
                    <button
                      type="button"
                      className="gp-btn gp-btn-sm gp-btn-danger"
                      onClick={() => onCloseGame(inst.gameId)}
                    >
                      <IconStop size={10} />
                      <span>释放显存</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 全库战绩与最高分排行总表 */}
      <section className="gp-card" aria-label="全库战绩与最高分排行">
        <div className="gp-card-head">
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <IconTrophy size={14} />
            <h3>全库战绩与高分总榜</h3>
          </div>
          <div className="gp-hall-source-chips" role="tablist" aria-label="排行排序方式">
            {(
              [
                ['best_score', '最高分'],
                ['play_time', '游玩时长'],
                ['play_count', '开局次数'],
                ['recent', '最近游玩'],
              ] as [StatsSortKey, string][]
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={sortBy === k}
                className={`gp-chip ${sortBy === k ? 'is-active' : ''}`}
                onClick={() => setSortBy(k)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {rankedGames.length === 0 ? (
          <div className="gp-empty-inline">暂未收录任何游戏</div>
        ) : (
          <div className="gp-table-wrap">
            <table className="gp-stats-table">
              <thead>
                <tr>
                  <th style={{ width: 42 }}>#</th>
                  <th>游戏</th>
                  <th>分类 / 来源</th>
                  <th>最高分</th>
                  <th>游玩时长</th>
                  <th>开局</th>
                  <th>最近游玩</th>
                  <th style={{ textAlign: 'right' }}>操作</th>
                </tr>
              </thead>
              <tbody>
                {rankedGames.map((g, idx) => {
                  const inst = activeInstances[g.id];
                  return (
                    <tr key={g.id}>
                      <td className="gp-mono gp-rank-cell">{idx + 1}</td>
                      <td>
                        <div className="gp-stats-game-cell">
                          <span
                            className="gp-game-thumb"
                            style={{
                              background: `linear-gradient(135deg, ${g.accentColor}26, ${g.accentColor}0e)`,
                            }}
                          >
                            {g.coverDataUrl ? (
                              <img src={g.coverDataUrl} alt="" />
                            ) : (
                              <IconCube size={11} />
                            )}
                          </span>
                          <div className="gp-stats-game-names">
                            <strong>{g.name}</strong>
                            {inst && (
                              <span
                                className={`gp-inline-rt ${
                                  inst.status === 'playing' ? 'is-ok' : 'is-warn'
                                }`}
                              >
                                {inst.status === 'playing' ? `${inst.fps} FPS` : '保活中'}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className="gp-pill">{g.category}</span>{' '}
                        <span className="gp-settings-hint">{sourceKindLabel(g.sourceKind)}</span>
                      </td>
                      <td className="gp-mono gp-stats-score">{formatScore(g.bestScore)}</td>
                      <td className="gp-mono">{formatPlayDuration(g.totalPlaySeconds)}</td>
                      <td className="gp-mono">{g.playCount} 次</td>
                      <td className="gp-mono gp-settings-hint">
                        {formatDateTime(g.lastPlayedAt)}
                      </td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', gap: 5 }}>
                          {isPlayableGame(g) ? (
                            <>
                              <button
                                type="button"
                                className="gp-btn gp-btn-sm gp-btn-subtle"
                                onClick={() => onInspectGame(g)}
                              >
                                <IconBook size={11} />
                                <span>档案</span>
                              </button>
                              <button
                                type="button"
                                className="gp-btn gp-btn-sm"
                                onClick={() => onFocusGame(g)}
                              >
                                <IconPlay size={10} />
                                <span>开玩</span>
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="gp-btn gp-btn-sm gp-btn-subtle"
                              onClick={() => onOpenDesign(g)}
                            >
                              <IconDesign size={11} />
                              <span>设计</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 游戏截图画廊插槽 */}
      {gallerySection}
    </div>
  );
};
