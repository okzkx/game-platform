import React, { useMemo, useState } from 'react';
import {
  formatPlayDuration,
  formatScore,
  isPlayableGame,
  sourceKindLabel,
  type ActiveGameInstance,
  type GameCollection,
  type GameEntry,
} from '../types';
import {
  IconBook,
  IconCube,
  IconDesign,
  IconPlay,
  IconPlus,
  IconSearch,
  IconStar,
  IconStarFilled,
  IconTrophy,
} from './Icons';

type SourceFilter = 'all' | 'builtin' | 'local' | 'web_url' | 'design_only' | 'favorite';

interface HallViewProps {
  games: GameEntry[];
  categories: string[];
  collections: GameCollection[];
  activeInstances: Record<string, ActiveGameInstance>;
  onPlayGame: (game: GameEntry) => void;
  onInspectGame: (game: GameEntry) => void;
  onOpenDesign: (game: GameEntry) => void;
  onToggleFavorite: (gameId: string) => void;
  onOpenImport: () => void;
  onOpenCreateDesign: () => void;
  onCreateCollection: () => void;
  onEditCollection: (collection: GameCollection) => void;
}

export const HallView: React.FC<HallViewProps> = ({
  games,
  categories,
  collections,
  activeInstances,
  onPlayGame,
  onInspectGame,
  onOpenDesign,
  onToggleFavorite,
  onOpenImport,
  onOpenCreateDesign,
  onCreateCollection,
  onEditCollection,
}) => {
  const [query, setQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [collectionFilter, setCollectionFilter] = useState<string>('all');

  const kpis = useMemo(() => {
    let builtinCount = 0;
    let totalPlaySeconds = 0;
    let totalPlayCount = 0;
    let scoredCount = 0;
    let favoriteCount = 0;
    for (const g of games) {
      if (g.sourceKind === 'builtin') builtinCount += 1;
      totalPlaySeconds += g.totalPlaySeconds;
      totalPlayCount += g.playCount;
      if (typeof g.bestScore === 'number') scoredCount += 1;
      if (g.favorite) favoriteCount += 1;
    }
    let playingCount = 0;
    let pausedCount = 0;
    for (const inst of Object.values(activeInstances)) {
      if (inst.status === 'playing') playingCount += 1;
      else pausedCount += 1;
    }
    return {
      totalGames: games.length,
      builtinCount,
      externalCount: games.length - builtinCount,
      playingCount,
      pausedCount,
      totalPlaySeconds,
      totalPlayCount,
      scoredCount,
      favoriteCount,
    };
  }, [games, activeInstances]);

  const recentGames = useMemo(() => {
    const playable = games.filter(isPlayableGame);
    const played = playable
      .filter((g) => (g.lastPlayedAt ?? 0) > 0)
      .sort((a, b) => (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0))
      .slice(0, 4);
    if (played.length > 0) return { isRecent: true, list: played };
    return {
      isRecent: false,
      list: playable.filter((g) => g.sourceKind === 'builtin').slice(0, 4),
    };
  }, [games]);

  const activeCollection = useMemo(
    () => collections.find((c) => c.id === collectionFilter) ?? null,
    [collections, collectionFilter],
  );

  const filteredGames = useMemo(() => {
    const q = query.trim().toLowerCase();
    return games.filter((g) => {
      if (activeCollection && !activeCollection.gameIds.includes(g.id)) {
        return false;
      }
      if (categoryFilter !== 'all' && g.category !== categoryFilter) {
        return false;
      }
      if (sourceFilter === 'builtin' && g.sourceKind !== 'builtin') return false;
      if (
        sourceFilter === 'local' &&
        g.sourceKind !== 'local_dir' &&
        g.sourceKind !== 'local_html'
      ) {
        return false;
      }
      if (sourceFilter === 'web_url' && g.sourceKind !== 'web_url') return false;
      if (sourceFilter === 'design_only' && g.sourceKind !== 'design_only') return false;
      if (sourceFilter === 'favorite' && !g.favorite) return false;

      if (!q) return true;
      return (
        g.name.toLowerCase().includes(q) ||
        g.subtitle.toLowerCase().includes(q) ||
        g.category.toLowerCase().includes(q) ||
        g.tags.some((t) => t.toLowerCase().includes(q)) ||
        g.engineTags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [games, activeCollection, categoryFilter, sourceFilter, query]);

  const usedCategories = useMemo(() => {
    const set = new Set<string>(categories);
    for (const g of games) {
      if (g.category) set.add(g.category);
    }
    return Array.from(set);
  }, [categories, games]);

  return (
    <div className="gp-pane-scroll gp-scroll-col">
      {/* 顶层大厅总览卡 + 4 项全局态势 KPI */}
      <section className="gp-hero-card">
        <div className="gp-hero-top">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
              <span className="gp-pill is-accent">
                <IconCube size={11} />
                <span>游戏大厅</span>
              </span>
              <span className="gp-pill">游戏创意中心</span>
            </div>
            <h1 className="gp-hero-title">探索与收藏 · Three.js 纯 Web 游乐场</h1>
            <p className="gp-hero-sub">
              统一聚合平台离线精选 3D 小游戏、本地 Three.js 作品与在线 Web 实验页，按分类与游单合集顺手开玩。
            </p>
          </div>
          <div style={{ display: 'inline-flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="gp-btn" onClick={onOpenCreateDesign}>
              <IconDesign size={12} />
              <span>记录灵感</span>
            </button>
            <button type="button" className="gp-btn" onClick={onCreateCollection}>
              <IconPlus size={12} />
              <span>新建合集</span>
            </button>
            <button type="button" className="gp-btn gp-btn-primary" onClick={onOpenImport}>
              <IconPlus size={12} />
              <span>导入 / 新建游戏</span>
            </button>
          </div>
        </div>

        <div className="gp-kpi-grid">
          <div className="gp-kpi-card">
            <span className="gp-kpi-label">收录纯 Web 游戏</span>
            <strong className="gp-kpi-value gp-mono">{kpis.totalGames}</strong>
            <span className="gp-kpi-sub">
              内置 {kpis.builtinCount} · 自研/导入 {kpis.externalCount}
            </span>
          </div>
          <div className="gp-kpi-card">
            <span className="gp-kpi-label">活跃 / 保活 WebGL</span>
            <strong className="gp-kpi-value gp-mono">
              {kpis.playingCount} / {kpis.pausedCount}
            </strong>
            <span className="gp-kpi-sub">后台暂停零空耗 · 切回秒续</span>
          </div>
          <div className="gp-kpi-card">
            <span className="gp-kpi-label">累计游玩时长</span>
            <strong className="gp-kpi-value gp-mono">
              {formatPlayDuration(kpis.totalPlaySeconds)}
            </strong>
            <span className="gp-kpi-sub">累计开局 {kpis.totalPlayCount} 次</span>
          </div>
          <div className="gp-kpi-card">
            <span className="gp-kpi-label">已创纪录 / 收藏</span>
            <strong className="gp-kpi-value gp-mono">
              {kpis.scoredCount} / {kpis.favoriteCount}
            </strong>
            <span className="gp-kpi-sub">游单合集 {collections.length} 个</span>
          </div>
        </div>
      </section>

      {/* 最近游玩 / 精选快速启航横向条 */}
      {recentGames.list.length > 0 && (
        <section className="gp-card">
          <div className="gp-card-head">
            <h3>{recentGames.isRecent ? '最近游玩 · 秒速续玩' : '离线精选 · 开箱即玩'}</h3>
            <span className="gp-settings-hint">
              {recentGames.isRecent
                ? '按最近一次开玩时间倒序排列'
                : '4 款零外网依赖 Three.js 3D 小游戏均已随平台就绪'}
            </span>
          </div>
          <div className="gp-recent-strip">
            {recentGames.list.map((g) => {
              const inst = activeInstances[g.id];
              return (
                <div
                  key={g.id}
                  className="gp-recent-item"
                  onClick={() => onPlayGame(g)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onPlayGame(g);
                    }
                  }}
                >
                  <div
                    className="gp-recent-thumb"
                    style={{
                      background: `linear-gradient(135deg, ${g.accentColor}26, ${g.accentColor}0e)`,
                    }}
                  >
                    {g.coverDataUrl ? (
                      <img src={g.coverDataUrl} alt={g.name} />
                    ) : (
                      <IconCube size={18} />
                    )}
                  </div>
                  <div className="gp-recent-meta">
                    <div className="gp-recent-name">{g.name}</div>
                    <div className="gp-recent-sub">
                      {inst ? (
                        <span className={`gp-inline-rt ${inst.status === 'playing' ? 'is-ok' : 'is-warn'}`}>
                          {inst.status === 'playing' ? `运行中 ${inst.fps} FPS` : '后台保活'}
                        </span>
                      ) : (
                        <span>
                          {g.category}
                          {typeof g.bestScore === 'number'
                            ? ` · 最高 ${formatScore(g.bestScore)}`
                            : ''}
                        </span>
                      )}
                    </div>
                  </div>
                  <span className="gp-recent-play-tag">
                    <IconPlay size={11} />
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 游戏合集（游单）与多维筛选栏 */}
      <section className="gp-card">
        <div className="gp-hall-toolbar">
          <div className="gp-hall-collections" role="tablist" aria-label="游戏合集筛选">
            <button
              type="button"
              role="tab"
              aria-selected={collectionFilter === 'all'}
              className={`gp-chip ${collectionFilter === 'all' ? 'is-active' : ''}`}
              onClick={() => setCollectionFilter('all')}
            >
              全部游戏 <span className="gp-chip-num gp-mono">{games.length}</span>
            </button>
            {collections.map((col) => {
              const active = collectionFilter === col.id;
              return (
                <div key={col.id} className="gp-col-pill-wrap">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`gp-chip ${active ? 'is-active' : ''}`}
                    onClick={() => setCollectionFilter(col.id)}
                    title={col.description || col.name}
                  >
                    <span>{col.name}</span>
                    <span className="gp-chip-num gp-mono">{col.gameIds.length}</span>
                  </button>
                  <button
                    type="button"
                    className="gp-col-edit-btn"
                    onClick={() => onEditCollection(col)}
                    title={`编辑合集「${col.name}」`}
                    aria-label={`编辑合集 ${col.name}`}
                  >
                    ✎
                  </button>
                </div>
              );
            })}
            <button
              type="button"
              className="gp-btn gp-btn-sm gp-btn-subtle"
              onClick={onCreateCollection}
            >
              <IconPlus size={11} />
              <span>新建合集</span>
            </button>
          </div>

          <div className="gp-hall-filters">
            <div className="gp-search-box" style={{ minWidth: 200, flex: '1 1 200px' }}>
              <IconSearch size={12} />
              <input
                type="text"
                placeholder="筛选名称、标签或引擎..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>

            <div className="gp-hall-source-chips">
              {(
                [
                  ['all', '全部来源'],
                  ['builtin', '内置 3D'],
                  ['local', '本地导入'],
                  ['web_url', '在线 URL'],
                  ['design_only', '设计构想'],
                  ['favorite', '收藏'],
                ] as [SourceFilter, string][]
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={`gp-chip ${sourceFilter === id ? 'is-active' : ''}`}
                  onClick={() => setSourceFilter(id)}
                >
                  {label}
                </button>
              ))}
            </div>

            <select
              className="gp-select"
              style={{ width: 'auto', minWidth: 120 }}
              aria-label="按分类筛选"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
            >
              <option value="all">全部分类</option>
              {usedCategories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>

        {activeCollection && activeCollection.description && (
          <div className="gp-col-banner">
            <strong>{activeCollection.name}</strong>
            <span>{activeCollection.description}</span>
          </div>
        )}

        {/* 卡片网格 */}
        {filteredGames.length === 0 ? (
          <div className="gp-empty-inline" style={{ padding: '28px 16px' }}>
            当前筛选条件下暂无游戏。可清空搜索条件，或点击右上角导入你的纯 Web / Three.js 小游戏。
          </div>
        ) : (
          <div className="gp-hall-grid">
            {filteredGames.map((game) => {
              const inst = activeInstances[game.id];
              const playable = isPlayableGame(game);
              return (
                <article key={game.id} className="gp-hall-card">
                  <div
                    className="gp-hall-cover"
                    style={{
                      background: `linear-gradient(135deg, ${game.accentColor}26, ${game.accentColor}0e)`,
                    }}
                    onClick={() => (playable ? onPlayGame(game) : onOpenDesign(game))}
                  >
                    {game.coverDataUrl ? (
                      <img src={game.coverDataUrl} alt={game.name} />
                    ) : (
                      <div className="gp-detail-cover-fallback">
                        {playable ? <IconCube size={28} /> : <IconDesign size={28} />}
                        <span>{game.name}</span>
                      </div>
                    )}

                    <div className="gp-hall-cover-top">
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        {inst && (
                          <span
                            className={`gp-hall-status-pill gp-mono ${
                              inst.status === 'playing' ? 'is-ok' : 'is-warn'
                            }`}
                          >
                            {inst.status === 'playing' ? `${inst.fps} FPS` : '保活'}
                          </span>
                        )}
                        <button
                          type="button"
                          className={`gp-hall-fav-btn ${game.favorite ? 'is-fav' : ''}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleFavorite(game.id);
                          }}
                          title={game.favorite ? '取消收藏' : '加入收藏'}
                          aria-label={game.favorite ? '取消收藏' : '加入收藏'}
                        >
                          {game.favorite ? <IconStarFilled size={12} /> : <IconStar size={12} />}
                        </button>
                      </div>
                    </div>

                    <span className="gp-hall-badge gp-hall-badge-bl">
                      {sourceKindLabel(game.sourceKind)}
                    </span>

                    <div className="gp-hall-cover-play">
                      <span className="gp-btn gp-btn-sm gp-btn-primary">
                        {playable ? <IconPlay size={11} /> : <IconDesign size={11} />}
                        <span>{playable ? (inst ? '切回续玩' : '立即开玩') : '编辑设计'}</span>
                      </span>
                    </div>
                  </div>

                  <div className="gp-hall-card-body">
                    <div className="gp-hall-card-title-row">
                      <h4 className="gp-hall-card-title" title={game.name}>
                        {game.name}
                      </h4>
                      <span className="gp-pill">{game.category}</span>
                    </div>
                    <p className="gp-hall-card-sub" title={game.subtitle || game.description}>
                      {game.subtitle || game.description || '纯 Web / Three.js 小游戏'}
                    </p>

                    <div className="gp-hall-card-tags">
                      {game.engineTags.slice(0, 2).map((tag) => (
                        <span key={`eng-${tag}`} className="gp-pill is-accent">
                          {tag}
                        </span>
                      ))}
                      {game.tags
                        .filter(
                          (tag) =>
                            !game.engineTags.some(
                              (et) => et.toLowerCase() === tag.toLowerCase(),
                            ),
                        )
                        .slice(0, 2)
                        .map((tag) => (
                          <span key={`tag-${tag}`} className="gp-pill">
                            {tag}
                          </span>
                        ))}
                    </div>

                    <div className="gp-hall-card-foot">
                      <div className="gp-hall-stats-mini gp-mono">
                        {playable ? (
                          <>
                            <span title="个人最高分">
                              <IconTrophy size={11} /> {formatScore(game.bestScore)}
                            </span>
                            <span title="累计游玩时长">{formatPlayDuration(game.totalPlaySeconds)}</span>
                          </>
                        ) : (
                          <span>纯提示词 · 待制作</span>
                        )}
                      </div>
                      <div className="gp-hall-card-btns">
                        {playable ? (
                          <>
                            <button
                              type="button"
                              className="gp-btn gp-btn-sm gp-btn-subtle"
                              onClick={() => onInspectGame(game)}
                            >
                              <IconBook size={11} />
                              <span>档案</span>
                            </button>
                            <button
                              type="button"
                              className="gp-btn gp-btn-sm gp-btn-subtle"
                              onClick={() => onOpenDesign(game)}
                            >
                              <IconDesign size={11} />
                              <span>设计</span>
                            </button>
                            <button
                              type="button"
                              className="gp-btn gp-btn-sm"
                              onClick={() => onPlayGame(game)}
                            >
                              <IconPlay size={10} />
                              <span>开玩</span>
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="gp-btn gp-btn-sm"
                            onClick={() => onOpenDesign(game)}
                          >
                            <IconDesign size={11} />
                            <span>进入设计</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
