import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { GamePlatformTransport } from '../transport';
import type { ScreenshotEntry } from '../types';
import { IconCamera, IconFolder, IconRefresh, IconTrash, IconX } from './Icons';

interface ScreenshotGalleryProps {
  transport: GamePlatformTransport;
  dataDir: string;
  refreshToken: number;
  fixedGameId?: string;
  title?: string;
  onNotify: (msg: string, tone?: 'info' | 'ok' | 'error') => void;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

function formatShotTime(ts: number): string {
  const d = new Date(ts * 1000);
  const y = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const da = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${mo}-${da} ${hh}:${mi}`;
}

export const ScreenshotGallery: React.FC<ScreenshotGalleryProps> = ({
  transport,
  dataDir,
  refreshToken,
  fixedGameId,
  title,
  onNotify,
}) => {
  const [items, setItems] = useState<ScreenshotEntry[]>([]);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [gameFilter, setGameFilter] = useState<string>('all');
  const [loading, setLoading] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [lightboxEntry, setLightboxEntry] = useState<ScreenshotEntry | null>(null);

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const list = await transport.listScreenshots();
      setItems(list);
    } catch (e) {
      onNotify(`读取截图画廊失败：${e instanceof Error ? e.message : String(e)}`, 'error');
    } finally {
      setLoading(false);
    }
  }, [transport, onNotify]);

  useEffect(() => {
    void loadList();
  }, [loadList, refreshToken]);

  useEffect(() => {
    let cancelled = false;
    const missing = items.filter((s) => !(s.fileName in thumbs));
    if (missing.length === 0) return;

    void (async () => {
      for (const shot of missing) {
        if (cancelled) return;
        try {
          const url = await transport.readScreenshotDataUrl(shot.fileName);
          if (!cancelled && url) {
            setThumbs((prev) => ({ ...prev, [shot.fileName]: url }));
          }
        } catch {
          // 忽略单张坏图读取失败
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [items, thumbs, transport]);

  useEffect(() => {
    if (!lightboxEntry) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setLightboxEntry(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [lightboxEntry]);

  const gameOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of items) {
      if (!map.has(s.gameId)) map.set(s.gameId, s.gameName);
    }
    return Array.from(map.entries());
  }, [items]);

  const visibleItems = useMemo(() => {
    if (fixedGameId) {
      return items.filter((s) => s.gameId === fixedGameId);
    }
    if (gameFilter === 'all') return items;
    return items.filter((s) => s.gameId === gameFilter);
  }, [items, gameFilter, fixedGameId]);

  const handleOpenFolder = () => {
    const dir = dataDir ? `${dataDir.replace(/[\\/]+$/, '')}\\screenshots` : '';
    if (!dir) return;
    void transport
      .openInExplorer(dir)
      .catch((e) => onNotify(`打开截图目录失败：${e instanceof Error ? e.message : String(e)}`, 'error'));
  };

  const handleDelete = async (shot: ScreenshotEntry) => {
    try {
      const next = await transport.deleteScreenshot(shot.id);
      setItems(next);
      setConfirmDeleteId(null);
      if (lightboxEntry?.id === shot.id) setLightboxEntry(null);
      onNotify(`已将截图「${shot.fileName}」安全移入系统回收站`, 'ok');
    } catch (e) {
      onNotify(`移入回收站失败：${e instanceof Error ? e.message : String(e)}`, 'error');
    }
  };

  return (
    <section className="gp-card" aria-label={title ?? (fixedGameId ? '本项目截图画廊' : '游戏截图画廊')}>
      <div className="gp-card-head">
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <IconCamera size={14} />
          <h3>
            {title ?? (fixedGameId ? '本项目截图画廊' : '游戏截图画廊')}（
            {fixedGameId ? visibleItems.length : items.length}）
          </h3>
        </div>

        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {!fixedGameId && gameOptions.length > 1 && (
            <select
              className="gp-select"
              style={{ width: 'auto', minWidth: 130, padding: '4px 8px' }}
              aria-label="按游戏筛选截图"
              value={gameFilter}
              onChange={(e) => setGameFilter(e.target.value)}
            >
              <option value="all">全部游戏截图</option>
              {gameOptions.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          )}
          {dataDir && (
            <button type="button" className="gp-btn gp-btn-sm" onClick={handleOpenFolder}>
              <IconFolder size={12} />
              <span>打开截图目录</span>
            </button>
          )}
          <button
            type="button"
            className="gp-icon-btn"
            onClick={() => void loadList()}
            disabled={loading}
            title="刷新截图画廊"
            aria-label="刷新截图画廊"
          >
            <IconRefresh size={12} />
          </button>
        </div>
      </div>

      {visibleItems.length === 0 ? (
        <div className="gp-empty-inline" style={{ padding: '22px 14px' }}>
          {fixedGameId
            ? '本项目暂无截图。在「04 运行游玩」舞台点击右上角相机按钮即可将高光 3D 瞬间自动珍藏于此。'
            : '暂无游戏截图。游玩任意 Three.js 小游戏时，点击舞台控制条右上角相机按钮即可将高光 3D 瞬间自动珍藏于此。'}
        </div>
      ) : (
        <div className="gp-gallery-grid">
          {visibleItems.map((shot) => {
            const src = thumbs[shot.fileName];
            const confirming = confirmDeleteId === shot.id;
            return (
              <figure key={shot.id} className="gp-shot-card">
                <button
                  type="button"
                  className="gp-shot-thumb"
                  onClick={() => setLightboxEntry(shot)}
                  title="点击放大查看高清原图"
                >
                  {src ? (
                    <img src={src} alt={`${shot.gameName} 截图`} />
                  ) : (
                    <span className="gp-settings-hint">加载缩略图...</span>
                  )}
                </button>
                <figcaption className="gp-shot-meta">
                  <div className="gp-shot-info">
                    <strong title={shot.gameName}>{shot.gameName}</strong>
                    <span className="gp-mono">
                      {formatShotTime(shot.createdAt)} · {formatBytes(shot.sizeBytes)}
                    </span>
                  </div>
                  <div className="gp-shot-actions">
                    {confirming ? (
                      <>
                        <button
                          type="button"
                          className="gp-btn gp-btn-sm gp-btn-danger"
                          onClick={() => void handleDelete(shot)}
                        >
                          移入回收站
                        </button>
                        <button
                          type="button"
                          className="gp-btn gp-btn-sm"
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          取消
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="gp-icon-btn"
                        onClick={() => setConfirmDeleteId(shot.id)}
                        title="移入系统回收站（绝不静默硬删）"
                        aria-label={`删除截图 ${shot.fileName}`}
                      >
                        <IconTrash size={12} />
                      </button>
                    )}
                  </div>
                </figcaption>
              </figure>
            );
          })}
        </div>
      )}

      {/* 截图高清灯箱预览：打开时屏蔽 Ctrl+滚轮 触发整窗缩放 */}
      {lightboxEntry && (
        <div
          className="gp-lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="截图灯箱预览"
          onClick={() => setLightboxEntry(null)}
          onWheel={(e) => {
            if (e.ctrlKey || e.metaKey) {
              e.preventDefault();
              e.stopPropagation();
            }
          }}
        >
          <div className="gp-lightbox-card" onClick={(e) => e.stopPropagation()}>
            <div className="gp-lightbox-head">
              <div>
                <strong>{lightboxEntry.gameName}</strong>
                <span className="gp-mono" style={{ marginLeft: 10, fontSize: 11.5, opacity: 0.78 }}>
                  {lightboxEntry.fileName} · {formatShotTime(lightboxEntry.createdAt)} ·{' '}
                  {formatBytes(lightboxEntry.sizeBytes)}
                </span>
              </div>
              <div style={{ display: 'inline-flex', gap: 6 }}>
                <button
                  type="button"
                  className="gp-btn gp-btn-sm gp-btn-danger"
                  onClick={() => void handleDelete(lightboxEntry)}
                >
                  <IconTrash size={12} />
                  <span>移入回收站</span>
                </button>
                <button
                  type="button"
                  className="gp-icon-btn"
                  onClick={() => setLightboxEntry(null)}
                  aria-label="关闭灯箱"
                >
                  <IconX size={13} />
                </button>
              </div>
            </div>
            <div className="gp-lightbox-stage">
              {thumbs[lightboxEntry.fileName] ? (
                <img
                  src={thumbs[lightboxEntry.fileName]}
                  alt={`${lightboxEntry.gameName} 高清预览`}
                />
              ) : (
                <span className="gp-settings-hint">正在载入原图...</span>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
