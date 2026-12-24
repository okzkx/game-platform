import React from 'react';
import { formatPlayDuration, themeLabel, type ThemeId } from '../types';

interface StatusBarProps {
  totalGames: number;
  playingCount: number;
  pausedCount: number;
  totalPlaySeconds: number;
  theme: ThemeId;
  uiZoom: number;
  dataDir: string;
  onOpenAppearanceSettings?: () => void;
}

export const StatusBar: React.FC<StatusBarProps> = ({
  totalGames,
  playingCount,
  pausedCount,
  totalPlaySeconds,
  theme,
  uiZoom,
  dataDir,
  onOpenAppearanceSettings,
}) => {
  return (
    <footer className="gp-statusbar">
      <div className="gp-status-group">
        <span>
          <span className="gp-dot" />
          收录 <strong className="gp-mono">{totalGames}</strong> 款纯 Web 游戏
        </span>
        <span>
          <span className={`gp-dot ${playingCount > 0 ? 'is-ok' : ''}`} />
          运行中 <strong className="gp-mono">{playingCount}</strong>
        </span>
        <span>
          <span className={`gp-dot ${pausedCount > 0 ? 'is-warn' : ''}`} />
          后台保活 <strong className="gp-mono">{pausedCount}</strong>
        </span>
        {totalPlaySeconds > 0 && (
          <span className="gp-mono">累计游玩 {formatPlayDuration(totalPlaySeconds)}</span>
        )}
      </div>

      <div className="gp-status-group gp-mono" style={{ fontSize: 11, color: 'var(--fg-secondary)' }}>
        <span title={dataDir} style={{ color: 'var(--fg-muted)' }}>
          游戏创意中心 · 私有隔离
        </span>
        {onOpenAppearanceSettings ? (
          <button
            type="button"
            className="gp-status-btn gp-mono"
            onClick={onOpenAppearanceSettings}
            title="点击打开设置面板调整主题与原生缩放 (Ctrl+,)"
            aria-label="外观与缩放设置"
          >
            <span>主题: {themeLabel(theme)}</span>
            <span>·</span>
            <span>缩放 {Math.round(uiZoom * 100)}%</span>
          </button>
        ) : (
          <span>
            主题: {themeLabel(theme)} · 缩放 {Math.round(uiZoom * 100)}%
          </span>
        )}
      </div>
    </footer>
  );
};
