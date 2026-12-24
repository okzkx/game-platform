import React, { useMemo, useState } from 'react';
import { sourceKindLabel, type GameCollection, type GameEntry } from '../types';
import { IconCheck, IconSearch, IconTrash, IconX } from './Icons';

interface CollectionModalProps {
  collection: GameCollection | null;
  games: GameEntry[];
  onSave: (col: GameCollection) => Promise<void>;
  onDelete?: (collectionId: string) => Promise<void>;
  onClose: () => void;
}

export const CollectionModal: React.FC<CollectionModalProps> = ({
  collection,
  games,
  onSave,
  onDelete,
  onClose,
}) => {
  const isEdit = Boolean(collection);
  const [name, setName] = useState(collection?.name ?? '');
  const [description, setDescription] = useState(collection?.description ?? '');
  const [selectedIds, setSelectedIds] = useState<string[]>(collection?.gameIds ?? []);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filteredGames = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return games;
    return games.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        g.category.toLowerCase().includes(q) ||
        g.tags.some((t) => t.toLowerCase().includes(q)),
    );
  }, [games, query]);

  const toggleGame = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('请填写合集名称');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSave({
        id: collection?.id ?? `col_${Date.now()}`,
        name: trimmed,
        description: description.trim(),
        gameIds: selectedIds,
        createdAt: collection?.createdAt ?? Math.floor(Date.now() / 1000),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!collection || !onDelete) return;
    setBusy(true);
    setError(null);
    try {
      await onDelete(collection.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="gp-modal-backdrop" onClick={onClose}>
      <div
        className="gp-modal-box"
        role="dialog"
        aria-modal="true"
        aria-label={isEdit ? '编辑游戏合集' : '新建游戏合集'}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="gp-modal-head">
          <h3>{isEdit ? `编辑游戏合集 · ${collection?.name}` : '新建游戏合集（游单）'}</h3>
          <button type="button" className="gp-icon-btn" onClick={onClose} aria-label="关闭弹窗">
            <IconX size={13} />
          </button>
        </div>

        <form className="gp-modal-body gp-scroll-col" onSubmit={(e) => void handleSubmit(e)}>
          <div className="gp-field">
            <label htmlFor="gp-col-name">合集名称</label>
            <input
              id="gp-col-name"
              className="gp-input"
              placeholder="例如：午休摸鱼 3D、高分冲榜、自研原型库"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
            />
          </div>

          <div className="gp-field">
            <label htmlFor="gp-col-desc">合集简介（可选）</label>
            <input
              id="gp-col-desc"
              className="gp-input"
              placeholder="一句话说明这个合集的游玩主题或挑选标准"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="gp-field">
            <div className="gp-settings-subhead">
              <label>挑选收录游戏（已选 {selectedIds.length} / {games.length}）</label>
              {selectedIds.length > 0 && (
                <button
                  type="button"
                  className="gp-btn gp-btn-sm gp-btn-subtle"
                  onClick={() => setSelectedIds([])}
                >
                  清空已选
                </button>
              )}
            </div>

            <div className="gp-search-box" style={{ marginBottom: 4 }}>
              <IconSearch size={12} />
              <input
                type="text"
                placeholder="筛选要加入的游戏..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>

            <div className="gp-col-picker-list">
              {filteredGames.length === 0 ? (
                <div className="gp-empty-inline">没有匹配的游戏</div>
              ) : (
                filteredGames.map((g) => {
                  const checked = selectedIds.includes(g.id);
                  return (
                    <button
                      key={g.id}
                      type="button"
                      className={`gp-col-picker-item ${checked ? 'is-selected' : ''}`}
                      onClick={() => toggleGame(g.id)}
                    >
                      <span className={`gp-col-check ${checked ? 'is-checked' : ''}`}>
                        {checked && <IconCheck size={10} />}
                      </span>
                      <span
                        className="gp-col-swatch"
                        style={{ background: g.accentColor || '#1b568e' }}
                      />
                      <span className="gp-col-picker-name">{g.name}</span>
                      <span className="gp-pill">{g.category}</span>
                      <span className="gp-col-picker-kind">{sourceKindLabel(g.sourceKind)}</span>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {error && <div className="gp-form-error">{error}</div>}

          <div className="gp-modal-foot" style={{ justifyContent: 'space-between' }}>
            <div>
              {isEdit && onDelete && (
                confirmDelete ? (
                  <div style={{ display: 'inline-flex', gap: 6 }}>
                    <button
                      type="button"
                      className="gp-btn gp-btn-sm gp-btn-danger"
                      disabled={busy}
                      onClick={() => void handleDelete()}
                    >
                      确认删除合集
                    </button>
                    <button
                      type="button"
                      className="gp-btn gp-btn-sm"
                      onClick={() => setConfirmDelete(false)}
                    >
                      取消
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="gp-btn gp-btn-sm gp-btn-danger"
                    onClick={() => setConfirmDelete(true)}
                  >
                    <IconTrash size={12} />
                    <span>删除合集</span>
                  </button>
                )
              )}
            </div>
            <div style={{ display: 'inline-flex', gap: 8 }}>
              <button type="button" className="gp-btn" onClick={onClose}>
                取消
              </button>
              <button type="submit" className="gp-btn gp-btn-primary" disabled={busy}>
                {busy ? '保存中...' : isEdit ? '保存合集修改' : '创建合集'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
