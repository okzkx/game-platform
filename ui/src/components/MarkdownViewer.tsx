import React, { useEffect, useMemo, useRef } from 'react';
import { renderMarkdownSafe } from '../markdown';
import type { GamePlatformTransport } from '../transport';

interface MarkdownViewerProps {
  gameId: string;
  content: string;
  isPlainText?: boolean;
  transport: GamePlatformTransport;
  onNotify?: (msg: string, tone?: 'info' | 'ok' | 'error') => void;
}

export const MarkdownViewer: React.FC<MarkdownViewerProps> = ({
  gameId,
  content,
  isPlainText = false,
  transport,
  onNotify,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);

  const rendered = useMemo(() => {
    if (isPlainText) {
      return { html: '', codeBlocks: [] as string[], localImages: [] as string[] };
    }
    return renderMarkdownSafe(content);
  }, [content, isPlainText]);

  useEffect(() => {
    if (isPlainText || rendered.localImages.length === 0) return;
    let cancelled = false;
    for (const relSrc of rendered.localImages) {
      void transport
        .readGameReadmeAsset(gameId, relSrc)
        .then((asset) => {
          if (cancelled || !containerRef.current) return;
          const imgs = containerRef.current.querySelectorAll<HTMLImageElement>('img[data-local-img]');
          for (const img of imgs) {
            if (img.getAttribute('data-local-img') !== relSrc) continue;
            img.classList.remove('is-loading');
            if (asset.found && asset.dataUrl) {
              img.src = asset.dataUrl;
            } else {
              img.classList.add('is-missing');
            }
          }
        })
        .catch(() => {
          if (cancelled || !containerRef.current) return;
          const imgs = containerRef.current.querySelectorAll<HTMLImageElement>('img[data-local-img]');
          for (const img of imgs) {
            if (img.getAttribute('data-local-img') !== relSrc) continue;
            img.classList.remove('is-loading');
            img.classList.add('is-missing');
          }
        });
    }
    return () => {
      cancelled = true;
    };
  }, [gameId, isPlainText, rendered, transport]);

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    const copyBtn = target.closest<HTMLButtonElement>('button[data-copy-idx]');
    if (copyBtn) {
      e.preventDefault();
      const idx = Number(copyBtn.getAttribute('data-copy-idx'));
      const snippet = rendered.codeBlocks[idx];
      if (typeof snippet === 'string' && navigator.clipboard?.writeText) {
        void navigator.clipboard
          .writeText(snippet)
          .then(() => {
            copyBtn.textContent = '已复制';
            window.setTimeout(() => {
              if (copyBtn.textContent === '已复制') copyBtn.textContent = '复制';
            }, 1400);
            onNotify?.('已复制代码片段', 'ok');
          })
          .catch(() => {});
      }
      return;
    }
    const anchor = target.closest<HTMLAnchorElement>('a.gp-md-anchor-link');
    if (anchor) {
      e.preventDefault();
      const rawId = (anchor.getAttribute('href') || '').replace(/^#/, '');
      if (rawId && containerRef.current) {
        const heading = Array.from(
          containerRef.current.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6'),
        ).find((el) => el.id === rawId);
        heading?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  };

  if (isPlainText) {
    return (
      <pre className="gp-md-plain gp-mono" aria-label="README 纯文本介绍">
        {content}
      </pre>
    );
  }

  return (
    <div
      ref={containerRef}
      className="gp-md"
      aria-label="游戏 README 介绍"
      onClick={handleClick}
      dangerouslySetInnerHTML={{ __html: rendered.html }}
    />
  );
};
