import React, { useMemo, useState } from 'react';
import {
  formatPlayDuration,
  isPlayableGame,
  sourceKindLabel,
  type GameEntry,
} from '../types';
import {
  IconBook,
  IconCheck,
  IconCube,
  IconDesign,
  IconFolder,
  IconManage,
  IconPin,
  IconPinFilled,
  IconPlay,
  IconPlus,
  IconSearch,
  IconStar,
  IconStarFilled,
  IconTrash,
} from './Icons';

interface ManageLibraryViewProps {
  games: GameEntry[];
  categories: string[];
  onPlayGame: (game: GameEntry) => void;
  onInspectGame: (game: GameEntry) => void;
  onOpenDesign: (game: GameEntry) => void;
  onEditGame: (game: GameEntry) => void;
  onUpdateGame: (game: GameEntry) => Promise<void>;
  onRemoveGame: (game: GameEntry) => Promise<void>;
  onTogglePin: (gameId: string) => void;
  onToggleFavorite: (gameId: string) => void;
  onAddCategory: (categoryName: string) => Promise<void>;
  onOpenFolder: (path: string) => void;
  onOpenImport: () => void;
  onOpenTemplate: () => void;
  onOpenCreateDesign: () => void;
}

export const ManageLibraryView: React.FC<ManageLibraryViewProps> = ({
  games,
  categories,
  onPlayGame,
  onInspectGame,
  onOpenDesign,
  onEditGame,
  onUpdateGame,
  onRemoveGame,
  onTogglePin,
  onToggleFavorite,
  onAddCategory,
  onOpenFolder,
  onOpenImport,
  onOpenTemplate,
  onOpenCreateDesign,
}) => {
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchCategory, setBatchCategory] = useState(categories[0] || '自研本地');
  const [newCategoryName, setNewCategoryName] = useState('');
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const allCategories = useMemo(() => {
    const set = new Set<string>(categories);
    for (const g of games) {
      if (g.category) set.add(g.category);
    }
    return Array.from(set);
  }, [categories, games]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return games.filter((g) => {
      if (categoryFilter !== 'all' && g.category !== categoryFilter) return false;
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
      if (!q) return true;
      return (
        g.name.toLowerCase().includes(q) ||
        g.category.toLowerCase().includes(q) ||
        g.rootPath.toLowerCase().includes(q) ||
        g.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [games, categoryFilter, sourceFilter, query]);

  const toggleSelected = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const toggleSelectAllVisible = () => {
    const visibleIds = filtered.map((g) => g.id);
    const allSelected =
      visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newCategoryName.trim();
    if (!trimmed) return;
    setBusy(true);
    try {
      await onAddCategory(trimmed);
      setNewCategoryName('');
      setBatchCategory(trimmed);
    } finally {
      setBusy(false);
    }
  };

  const handleBatchMoveCategory = async () => {
    if (selectedIds.length === 0 || !batchCategory) return;
    setBusy(true);
    try {
      for (const id of selectedIds) {
        const g = games.find((x) => x.id === id);
        if (g && g.category !== batchCategory) {
          await onUpdateGame({ ...g, category: batchCategory });
        }
      }
      setSelectedIds([]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="gp-pane-scroll gp-scroll-col">
      <section className="gp-hero-card">
        <div className="gp-hero-top">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
              <span className="gp-pill is-accent">
                <IconManage size={11} />
                <span>游戏库管理</span>
              </span>
              <span className="gp-pill">零侵入清册维护</span>
            </div>
            <h1 className="gp-hero-title">全库分类归档、批量整理与模板孵化</h1>
            <p className="gp-hero-sub">
              集中维护已收录的内置 3D、本地 Three.js 目录与在线 Web 游戏；移除操作仅从清册移出，绝不删除你的本地源码目录。
            </p>
          </div>
          <div style={{ display: 'inline-flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="gp-btn" onClick={onOpenCreateDesign}>
              <IconDesign size={12} />
              <span>记录灵感设计</span>
            </button>
            <button type="button" className="gp-btn" onClick={onOpenTemplate}>
              <IconCube size={12} />
              <span>新建 Three.js 模板</span>
            </button>
            <button type="button" className="gp-btn gp-btn-primary" onClick={onOpenImport}>
              <IconPlus size={12} />
              <span>导入游戏</span>
            </button>
          </div>
        </div>

        {/* 快速新建分类 */}
        <form className="gp-manage-cat-bar" onSubmit={(e) => void handleAddCategory(e)}>
          <div className="gp-manage-cat-chips">
            <span className="gp-settings-hint" style={{ marginRight: 2 }}>
              现有分类：
            </span>
            {allCategories.map((c) => (
              <button
                key={c}
                type="button"
                className={`gp-chip ${categoryFilter === c ? 'is-active' : ''}`}
                onClick={() => setCategoryFilter((cur) => (cur === c ? 'all' : c))}
              >
                {c}
              </button>
            ))}
          </div>
          <div className="gp-manage-cat-add">
            <input
              type="text"
              className="gp-input"
              style={{ width: 150, padding: '4px 8px' }}
              placeholder="新增自定义分类..."
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
            />
            <button
              type="submit"
              className="gp-btn gp-btn-sm"
              disabled={busy || !newCategoryName.trim()}
            >
              添加分类
            </button>
          </div>
        </form>
      </section>

      <section className="gp-card">
        <div className="gp-hall-filters">
          <div className="gp-search-box" style={{ minWidth: 220, flex: '1 1 220px' }}>
            <IconSearch size={12} />
            <input
              type="text"
              placeholder="按名称、路径、分类或标签检索..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          <div className="gp-hall-source-chips">
            {(
              [
                ['all', '全部'],
                ['builtin', '内置 3D'],
                ['local', '本地目录/HTML'],
                ['web_url', '在线 URL'],
                ['design_only', '设计构想'],
              ] as [string, string][]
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
            aria-label="筛选分类"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
          >
            <option value="all">全部分类</option>
            {allCategories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        {/* 批量归类操作条 */}
        {selectedIds.length > 0 && (
          <div className="gp-batch-bar">
            <span>
              已勾选 <strong className="gp-mono">{selectedIds.length}</strong> 款游戏
            </span>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <select
                className="gp-select"
                style={{ width: 'auto', minWidth: 124, padding: '4px 8px' }}
                aria-label="批量目标分类"
                value={batchCategory}
                onChange={(e) => setBatchCategory(e.target.value)}
              >
                {allCategories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="gp-btn gp-btn-sm gp-btn-primary"
                disabled={busy}
                onClick={() => void handleBatchMoveCategory()}
              >
                批量移入该分类
              </button>
              <button
                type="button"
                className="gp-btn gp-btn-sm gp-btn-subtle"
                onClick={() => setSelectedIds([])}
              >
                取消勾选
              </button>
            </div>
          </div>
        )}

        {filtered.length === 0 ? (
          <div className="gp-empty-inline" style={{ padding: '24px 12px' }}>
            当前筛选条件下暂无匹配游戏
          </div>
        ) : (
          <div className="gp-table-wrap">
            <table className="gp-stats-table">
              <thead>
                <tr>
                  <th style={{ width: 32 }}>
                    <button
                      type="button"
                      className={`gp-col-check ${
                        filtered.length > 0 && filtered.every((g) => selectedIds.includes(g.id))
                          ? 'is-checked'
                          : ''
                      }`}
                      onClick={toggleSelectAllVisible}
                      aria-label="全选或取消全选当前列表"
                    >
                      {filtered.length > 0 && filtered.every((g) => selectedIds.includes(g.id)) && (
                        <IconCheck size={10} />
                      )}
                    </button>
                  </th>
                  <th>游戏名称与路径</th>
                  <th>来源</th>
                  <th style={{ width: 142 }}>所属分类</th>
                  <th>时长</th>
                  <th style={{ textAlign: 'right' }}>操作</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((g) => {
                  const checked = selectedIds.includes(g.id);
                  const isLocal = g.sourceKind === 'local_dir' || g.sourceKind === 'local_html';
                  const playable = isPlayableGame(g);
                  const confirming = confirmRemoveId === g.id;
                  return (
                    <tr key={g.id}>
                      <td>
                        <button
                          type="button"
                          className={`gp-col-check ${checked ? 'is-checked' : ''}`}
                          onClick={() => toggleSelected(g.id)}
                          aria-label={`选择 ${g.name}`}
                        >
                          {checked && <IconCheck size={10} />}
                        </button>
                      </td>
                      <td>
                        <div className="gp-manage-name-cell">
                          <span
                            className="gp-col-swatch"
                            style={{ background: g.accentColor || '#1b568e' }}
                          />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 600 }}>{g.name}</div>
                            <div className="gp-manage-path gp-mono" title={g.rootPath}>
                              {g.sourceKind === 'builtin'
                                ? `内置打包 · ${g.rootPath}`
                                : g.sourceKind === 'design_only'
                                  ? '纯提示词构想 · 尚未关联游戏本体'
                                  : g.rootPath}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className="gp-pill">{sourceKindLabel(g.sourceKind)}</span>
                      </td>
                      <td>
                        <select
                          className="gp-select"
                          style={{ padding: '4px 7px', fontSize: 12 }}
                          aria-label={`${g.name} 分类`}
                          value={g.category}
                          onChange={(e) =>
                            void onUpdateGame({ ...g, category: e.target.value })
                          }
                        >
                          {allCategories.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="gp-mono">{formatPlayDuration(g.totalPlaySeconds)}</td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <button
                            type="button"
                            className={`gp-icon-btn ${g.pinned ? 'is-active' : ''}`}
                            onClick={() => onTogglePin(g.id)}
                            title={g.pinned ? '取消置顶' : '置顶'}
                            aria-label={`置顶 ${g.name}`}
                          >
                            {g.pinned ? <IconPinFilled size={12} /> : <IconPin size={12} />}
                          </button>
                          <button
                            type="button"
                            className="gp-icon-btn"
                            onClick={() => onToggleFavorite(g.id)}
                            title={g.favorite ? '取消收藏' : '收藏'}
                            aria-label={`收藏 ${g.name}`}
                            style={g.favorite ? { color: 'var(--st-warn)' } : undefined}
                          >
                            {g.favorite ? <IconStarFilled size={12} /> : <IconStar size={12} />}
                          </button>
                          {playable && (
                            <button
                              type="button"
                              className="gp-btn gp-btn-sm gp-btn-subtle"
                              onClick={() => onInspectGame(g)}
                            >
                              <IconBook size={11} />
                              <span>档案</span>
                            </button>
                          )}
                          <button
                            type="button"
                            className="gp-btn gp-btn-sm gp-btn-subtle"
                            onClick={() => onOpenDesign(g)}
                          >
                            <IconDesign size={11} />
                            <span>设计</span>
                          </button>
                          {playable && (
                            <button
                              type="button"
                              className="gp-btn gp-btn-sm"
                              onClick={() => onPlayGame(g)}
                            >
                              <IconPlay size={10} />
                              <span>开玩</span>
                            </button>
                          )}
                          <button
                            type="button"
                            className="gp-btn gp-btn-sm"
                            onClick={() => onEditGame(g)}
                          >
                            编辑
                          </button>
                          {isLocal && (
                            <button
                              type="button"
                              className="gp-icon-btn"
                              onClick={() => onOpenFolder(g.rootPath)}
                              title="在资源管理器打开"
                              aria-label={`打开 ${g.name} 所在目录`}
                            >
                              <IconFolder size={12} />
                            </button>
                          )}
                          {g.sourceKind !== 'builtin' &&
                            (confirming ? (
                              <>
                                <button
                                  type="button"
                                  className="gp-btn gp-btn-sm gp-btn-danger"
                                  onClick={() => {
                                    setConfirmRemoveId(null);
                                    void onRemoveGame(g);
                                  }}
                                >
                                  确认移出
                                </button>
                                <button
                                  type="button"
                                  className="gp-btn gp-btn-sm"
                                  onClick={() => setConfirmRemoveId(null)}
                                >
                                  取消
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                className="gp-icon-btn"
                                onClick={() => setConfirmRemoveId(g.id)}
                                title="从清册移出（绝不删除本地源码文件）"
                                aria-label={`从清册移出 ${g.name}`}
                              >
                                <IconTrash size={12} />
                              </button>
                            ))}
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
    </div>
  );
};
