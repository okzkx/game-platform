import React, { useState } from 'react';
import type { GameEntry } from '../types';
import { IconX } from './Icons';

interface EditGameModalProps {
  game: GameEntry;
  categories: string[];
  onSave: (updated: GameEntry) => Promise<void>;
  onClose: () => void;
}

export const EditGameModal: React.FC<EditGameModalProps> = ({
  game,
  categories,
  onSave,
  onClose,
}) => {
  const [name, setName] = useState(game.name);
  const [subtitle, setSubtitle] = useState(game.subtitle);
  const [description, setDescription] = useState(game.description);
  const [category, setCategory] = useState(game.category);
  const [tagsText, setTagsText] = useState(game.tags.join(', '));
  const [author, setAuthor] = useState(game.author);
  const [accentColor, setAccentColor] = useState(game.accentColor || '#1b568e');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      const tags = tagsText
        .split(/[,，\s]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      await onSave({
        ...game,
        name: name.trim(),
        subtitle: subtitle.trim(),
        description: description.trim(),
        category: category.trim() || '3D 创意',
        tags,
        author: author.trim(),
        accentColor,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="gp-modal-backdrop" onClick={onClose}>
      <div
        className="gp-modal-box"
        role="dialog"
        aria-modal="true"
        aria-label="编辑游戏档案"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="gp-modal-head">
          <h3>编辑游戏档案 · {game.name}</h3>
          <button type="button" className="gp-icon-btn" onClick={onClose} aria-label="关闭弹窗">
            <IconX size={13} />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="gp-modal-body gp-scroll-col">
          <div className="gp-field">
            <label htmlFor="gp-edit-name">游戏名称</label>
            <input
              id="gp-edit-name"
              className="gp-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>

          <div className="gp-field">
            <label htmlFor="gp-edit-sub">一句话副标题</label>
            <input
              id="gp-edit-sub"
              className="gp-input"
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
            />
          </div>

          <div className="gp-form-grid-2">
            <div className="gp-field">
              <label htmlFor="gp-edit-cat">分类</label>
              <select
                id="gp-edit-cat"
                className="gp-select"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                {Array.from(new Set([...categories, category])).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="gp-field">
              <label htmlFor="gp-edit-author">作者</label>
              <input
                id="gp-edit-author"
                className="gp-input"
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
              />
            </div>
          </div>

          <div className="gp-form-grid-2">
            <div className="gp-field">
              <label htmlFor="gp-edit-tags">标签（逗号分隔）</label>
              <input
                id="gp-edit-tags"
                className="gp-input"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="Three.js, 跑酷, 3D"
              />
            </div>
            <div className="gp-field">
              <label htmlFor="gp-edit-accent">主题色点缀</label>
              <input
                id="gp-edit-accent"
                type="color"
                className="gp-input"
                style={{ height: 32, padding: 2 }}
                value={accentColor}
                onChange={(e) => setAccentColor(e.target.value)}
              />
            </div>
          </div>

          <div className="gp-field">
            <label htmlFor="gp-edit-desc">简介说明</label>
            <textarea
              id="gp-edit-desc"
              className="gp-textarea"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="gp-modal-foot">
            <button type="button" className="gp-btn gp-btn-subtle" onClick={onClose}>
              取消
            </button>
            <button type="submit" className="gp-btn gp-btn-primary" disabled={saving}>
              {saving ? '保存中...' : '保存修改'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
