import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  formatPlayDuration,
  formatScore,
  isPlayableGame,
  type ActiveGameInstance,
  type GameEntry,
  type SidebarFilter,
  type SidebarSort,
} from '../types';
import {
  IconCheck,
  IconManage,
  IconPin,
  IconPinFilled,
  IconPlay,
  IconPlus,
  IconSearch,
  IconSort,
  IconStar,
  IconStarFilled,
  IconStop,
  IconX,
} from './Icons';

interface GameSidebarProps {
  width: number;
  games: GameEntry[];
  selectedGameId: string | null;
  manageActive?: boolean;
  filter: SidebarFilter;
  sort: SidebarSort;
  activeInstances: Record<string, ActiveGameInstance>;
  onResizeWidth: (width: number) => void;
  onResizeCommit: (width: number) => void;
  onChangeFilter: (filter: SidebarFilter) => void;
  onChangeSort: (sort: SidebarSort) => void;
  onSelectManage?: () => void;
  onSelectGame: (gameId: string) => void;
  onQuickPlay?: (gameId: string) => void;
  onQuickCloseInstance?: (gameId: string) => void;
  onTogglePin: (gameId: string) => void;
  onToggleFavorite: (gameId: string) => void;
  onOpenAddModal: () => void;
}

const FILTER_OPTIONS: { id: SidebarFilter; label: string; tone?: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'active', label: '运行中', tone: 'has-running' },
  { id: 'favorite', label: '收藏', tone: 'has-fav' },
  { id: 'builtin', label: '内置 3D', tone: 'has-builtin' },
  { id: 'local', label: '本地导入' },
  { id: 'design_only', label: '构想', tone: 'has-design' },
];

const SORT_OPTIONS: { id: SidebarSort; label: string }[] = [
  { id: 'default', label: '默认排序' },
  { id: 'active_first', label: '运行优先' },
  { id: 'recent', label: '最近游玩' },
  { id: 'play_time', label: '游玩时长' },
  { id: 'name_asc', label: '名称 A-Z' },
];

function shortSourceTag(kind: GameEntry['sourceKind']): string {
  switch (kind) {
    case 'builtin':
      return '3D 内置';
    case 'local_dir':
      return '本地目录';
    case 'local_html':
      return '单文件';
    case 'web_url':
      return 'URL';
    case 'design_only':
      return '设计构想';
  }
}

export const GameSidebar: React.FC<GameSidebarProps> = ({
  width,
  games,
  selectedGameId,
  manageActive = false,
  filter,
  sort,
  activeInstances,
  onResizeWidth,
  onResizeCommit,
  onChangeFilter,
  onChangeSort,
  onSelectManage,
  onSelectGame,
  onQuickPlay,
  onQuickCloseInstance,
  onTogglePin,
  onToggleFavorite,
  onOpenAddModal,
}) => {
  const [query, setQuery] = useState('');
  const [dragging, setDragging] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const startXRef = useRef(0);
  const startWidthRef = useRef(width);
  const sortWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!sortOpen) return;
    const onDocDown = (e: MouseEvent) => {
      if (sortWrapRef.current && !sortWrapRef.current.contains(e.target as Node)) {
        setSortOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, [sortOpen]);

  const counts = useMemo(() => {
    let active = 0;
    let playing = 0;
    let paused = 0;
    let favorite = 0;
    let builtin = 0;
    let local = 0;
    let design_only = 0;
    let totalPlaySeconds = 0;

    for (const g of games) {
      const inst = activeInstances[g.id];
      if (inst) {
        active += 1;
        if (inst.status === 'playing') playing += 1;
        else paused += 1;
      }
      if (g.favorite) favorite += 1;
      if (g.sourceKind === 'builtin') builtin += 1;
      if (g.sourceKind === 'local_dir' || g.sourceKind === 'local_html') local += 1;
      if (g.sourceKind === 'design_only') design_only += 1;
      totalPlaySeconds += g.totalPlaySeconds;
    }

    return {
      all: games.length,
      active,
      playing,
      paused,
      favorite,
      builtin,
      local,
      design_only,
      totalPlaySeconds,
    };
  }, [games, activeInstances]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = games.filter((g) => {
      const inst = activeInstances[g.id];
      if (filter === 'active' && !inst) return false;
      if (filter === 'favorite' && !g.favorite) return false;
      if (filter === 'builtin' && g.sourceKind !== 'builtin') return false;
      if (filter === 'local' && g.sourceKind !== 'local_dir' && g.sourceKind !== 'local_html') {
        return false;
      }
      if (filter === 'web_url' && g.sourceKind !== 'web_url') return false;
      if (filter === 'design_only' && g.sourceKind !== 'design_only') return false;
      if (!q) return true;
      return (
        g.name.toLowerCase().includes(q) ||
        g.subtitle.toLowerCase().includes(q) ||
        g.category.toLowerCase().includes(q) ||
        g.tags.some((t) => t.toLowerCase().includes(q)) ||
        g.engineTags.some((t) => t.toLowerCase().includes(q))
      );
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (sort === 'active_first') {
        const ra = activeInstances[a.id] ? 0 : 1;
        const rb = activeInstances[b.id] ? 0 : 1;
        if (ra !== rb) return ra - rb;
      }
      if (sort === 'recent') {
        return (b.lastPlayedAt ?? b.addedAt) - (a.lastPlayedAt ?? a.addedAt);
      }
      if (sort === 'play_time') {
        return b.totalPlaySeconds - a.totalPlaySeconds;
      }
      if (sort === 'name_asc') {
        return a.name.localeCompare(b.name, 'zh-CN');
      }
      return a.addedAt - b.addedAt;
    });
    return sorted;
  }, [games, filter, sort, query, activeInstances]);

  const handleMouseDownResize = (e: React.MouseEvent) => {
    e.preventDefault();
    setDragging(true);
    startXRef.current = e.clientX;
    startWidthRef.current = width;
    let latest = width;

    const onMove = (ev: MouseEvent) => {
      latest = Math.max(
        220,
        Math.min(520, startWidthRef.current + (ev.clientX - startXRef.current)),
      );
      onResizeWidth(latest);
    };
    const onUp = () => {
      setDragging(false);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      onResizeCommit(latest);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <>
      <aside className="gp-sidebar" style={{ width }} aria-label="游戏监控库">
        <div className="gp-sb-header">
          <div className="gp-sb-title-wrap">
            <span className="gp-sb-title">游戏库</span>
            <span className="gp-sb-count gp-mono">{games.length}</span>
          </div>
          <div className="gp-sb-actions">
            <button
              type="button"
              className="gp-icon-btn gp-sb-icon-btn"
              onClick={onOpenAddModal}
              title="导入本地 Three.js 小游戏或 Web URL"
              aria-label="快捷导入游戏"
            >
              <IconPlus size={12} />
            </button>
            <div className="gp-sort-wrap" ref={sortWrapRef}>
              <button
                type="button"
                className={`gp-icon-btn gp-sb-icon-btn ${sortOpen || sort !== 'default' ? 'is-active' : ''}`}
                onClick={() => setSortOpen((v) => !v)}
                title={`排序方式：${SORT_OPTIONS.find((s) => s.id === sort)?.label ?? '默认排序'}`}
                aria-label="排序方式"
                aria-expanded={sortOpen}
              >
                <IconSort size={12} />
              </button>
              {sortOpen && (
                <div className="gp-sort-menu" role="menu" aria-label="游戏排序">
                  <div className="gp-sort-menu-label">排序方式</div>
                  {SORT_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={sort === opt.id}
                      className={`gp-sort-item ${sort === opt.id ? 'is-active' : ''}`}
                      onClick={() => {
                        onChangeSort(opt.id);
                        setSortOpen(false);
                      }}
                    >
                      <span>{opt.label}</span>
                      {sort === opt.id && <IconCheck size={11} />}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* 左侧最顶部固定「游戏库管理」入口：不选游戏即可直接管理全库 */}
        {onSelectManage && (
          <div className="gp-sb-top-nav">
            <button
              type="button"
              className={`gp-sb-manage-entry ${manageActive ? 'is-active' : ''}`}
              aria-current={manageActive ? 'page' : undefined}
              onClick={onSelectManage}
              title="不选择具体游戏，直接进入游戏库管理中心"
            >
              <span className="gp-sb-manage-ico" aria-hidden="true">
                <IconManage size={14} />
              </span>
              <span className="gp-sb-manage-text">
                <strong>游戏库管理</strong>
                <span>全库分类 · 导入与模板</span>
              </span>
              <span className="gp-sb-manage-count gp-mono">{games.length}</span>
            </button>
          </div>
        )}

        <div className="gp-sidebar-head">
          <div className="gp-search-box">
            <IconSearch size={12} className="gp-search-ico" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索游戏名、标签或分类..."
              aria-label="筛选游戏"
            />
            {query && (
              <button
                type="button"
                className="gp-icon-btn gp-sb-clear-btn"
                onClick={() => setQuery('')}
                aria-label="清空搜索"
              >
                <IconX size={11} />
              </button>
            )}
          </div>

          <div className="gp-filter-row" role="group" aria-label="游戏筛选">
            {FILTER_OPTIONS.map((opt) => {
              const num = counts[opt.id as keyof typeof counts] as number;
              return (
                <button
                  key={opt.id}
                  type="button"
                  className={`gp-chip ${filter === opt.id ? 'is-active' : ''} ${opt.tone ?? ''}`}
                  onClick={() => onChangeFilter(opt.id)}
                >
                  <span>{opt.label}</span>
                  <span className="gp-chip-num gp-mono">{num}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="gp-sidebar-list" role="listbox" aria-label="游戏列表">
          {filtered.length === 0 ? (
            <div className="gp-sb-empty">
              <span>{games.length === 0 ? '游戏库暂无收录项目' : '当前筛选条件下没有匹配游戏'}</span>
              {games.length === 0 && (
                <button type="button" className="gp-btn gp-btn-sm" onClick={onOpenAddModal}>
                  <IconPlus size={12} />
                  <span>导入第一个纯 Web 小游戏</span>
                </button>
              )}
            </div>
          ) : (
            filtered.map((game) => {
              const inst = activeInstances[game.id];
              const isSelected = !manageActive && selectedGameId === game.id;
              const statusClass = inst
                ? inst.status === 'playing'
                  ? 'st-playing'
                  : 'st-paused'
                : '';

              return (
                <div
                  key={game.id}
                  role="option"
                  tabIndex={0}
                  aria-selected={isSelected}
                  data-health={inst ? inst.status : 'idle'}
                  className={`gp-game-card ${statusClass} ${isSelected ? 'is-selected' : ''}`}
                  onClick={() => onSelectGame(game.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectGame(game.id);
                    }
                  }}
                >
                  <div className="gp-game-card-top">
                    <span
                      className={`gp-pc-dot ${
                        inst ? (inst.status === 'playing' ? 'is-playing' : 'is-paused') : ''
                      }`}
                    />
                    <span
                      className="gp-game-thumb"
                      style={{
                        borderColor: `color-mix(in srgb, ${game.accentColor || '#1b568e'} 40%, var(--border))`,
                      }}
                    >
                      {game.coverDataUrl ? (
                        <img src={game.coverDataUrl} alt="" />
                      ) : (
                        <span>{game.name.slice(0, 1).toUpperCase()}</span>
                      )}
                    </span>
                    {game.pinned && (
                      <span className="gp-pc-pin-mark" title="已置顶">
                        <IconPinFilled size={10} />
                      </span>
                    )}
                    <span className="gp-game-title" title={game.name}>
                      {game.name}
                    </span>
                    <span className="gp-pc-right-kind">{shortSourceTag(game.sourceKind)}</span>

                    <div
                      className="gp-card-actions"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {onQuickPlay && isPlayableGame(game) && (
                        <button
                          type="button"
                          className="gp-pc-act-btn"
                          title="立即开玩"
                          aria-label={`游玩 ${game.name}`}
                          onClick={() => onQuickPlay(game.id)}
                        >
                          <IconPlay size={11} />
                        </button>
                      )}
                      {inst && onQuickCloseInstance && (
                        <button
                          type="button"
                          className="gp-pc-act-btn is-danger"
                          title="关闭并释放 WebGL 实例"
                          aria-label={`关闭 ${game.name}`}
                          onClick={() => onQuickCloseInstance(game.id)}
                        >
                          <IconStop size={10} />
                        </button>
                      )}
                      <button
                        type="button"
                        className={`gp-pc-act-btn ${game.favorite ? 'is-fav' : ''}`}
                        title={game.favorite ? '取消收藏' : '加入收藏'}
                        aria-label={`收藏 ${game.name}`}
                        onClick={() => onToggleFavorite(game.id)}
                      >
                        {game.favorite ? <IconStarFilled size={11} /> : <IconStar size={11} />}
                      </button>
                      <button
                        type="button"
                        className={`gp-pc-act-btn ${game.pinned ? 'is-pinned' : ''}`}
                        title={game.pinned ? '取消置顶' : '置顶'}
                        aria-label={`置顶 ${game.name}`}
                        onClick={() => onTogglePin(game.id)}
                      >
                        {game.pinned ? <IconPinFilled size={11} /> : <IconPin size={11} />}
                      </button>
                    </div>
                  </div>

                  <div className="gp-game-sub-row">
                    <span className="gp-game-sub">
                      {inst ? (
                        <span className={`gp-inline-rt ${inst.status === 'playing' ? 'is-ok' : 'is-warn'}`}>
                          {inst.status === 'playing' ? `游玩中 · ${inst.fps || 60} FPS` : '后台保活暂停'}
                        </span>
                      ) : (
                        <>
                          <span>{game.category}</span>
                          {!isPlayableGame(game) ? (
                            <span> · 纯提示词</span>
                          ) : (
                            game.bestScore !== null &&
                            game.bestScore !== undefined && (
                              <span className="gp-mono"> · 最高 {formatScore(game.bestScore)}</span>
                            )
                          )}
                        </>
                      )}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="gp-sb-footer gp-mono">
          <span>运行 {counts.playing}</span>
          <span>·</span>
          <span>保活 {counts.paused}</span>
          <span>·</span>
          <span>累计 {formatPlayDuration(counts.totalPlaySeconds)}</span>
        </div>
      </aside>

      <div
        className={`gp-resizer ${dragging ? 'is-dragging' : ''}`}
        onMouseDown={handleMouseDownResize}
        role="separator"
        aria-orientation="vertical"
        aria-label="调整左侧游戏栏宽度"
      />
    </>
  );
};
