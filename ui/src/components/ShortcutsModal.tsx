import React from 'react';
import { PLATFORM_SHORTCUTS } from '../shortcuts';
import { IconX } from './Icons';

interface ShortcutsModalProps {
  onClose: () => void;
}

const GROUPS = ['导航与检索', '视图与布局', '3D 舞台与外观'] as const;

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ onClose }) => {
  return (
    <div className="gp-modal-backdrop" onClick={onClose}>
      <div
        className="gp-modal-box"
        role="dialog"
        aria-modal="true"
        aria-label="快捷键速查表"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="gp-modal-head">
          <h3>快捷键速查表 · game-platform</h3>
          <button type="button" className="gp-icon-btn" onClick={onClose} aria-label="关闭速查表">
            <IconX size={13} />
          </button>
        </div>

        <div className="gp-modal-body gp-scroll-col">
          {GROUPS.map((group) => {
            const list = PLATFORM_SHORTCUTS.filter((s) => s.group === group);
            return (
              <section key={group} className="gp-shortcut-group">
                <h4>{group}</h4>
                <div className="gp-shortcut-list">
                  {list.map((s) => (
                    <div key={s.id} className="gp-shortcut-row">
                      <span>{s.description}</span>
                      <span className="gp-kbd">{s.combo}</span>
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </div>

        <div className="gp-modal-foot" style={{ padding: '10px 16px' }}>
          <button type="button" className="gp-btn gp-btn-sm gp-btn-subtle" onClick={onClose}>
            知道了 Esc
          </button>
        </div>
      </div>
    </div>
  );
};
