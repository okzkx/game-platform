import React, { useEffect, useMemo, useState } from 'react';
import type { HostBridge } from '../../host/types';
import type { GamePlatformTransport } from '../../transport';
import {
  formatFileSize,
  isPlayableGame,
  sourceKindLabel,
  type GameEntry,
  type GameFilesListing,
  type GameReadmeDto,
  type GameRegistryData,
} from '../../types';
import {
  IconBook,
  IconCube,
  IconFolder,
  IconLink,
  IconPlay,
  IconPlus,
  IconSpark,
} from '../Icons';
import { MarkdownViewer } from '../MarkdownViewer';

interface ProjectDevTabProps {
  game: GameEntry;
  allGames: GameEntry[];
  transport: GamePlatformTransport;
  hostBridge: HostBridge;
  onPlay: (game: GameEntry) => void;
  onOpenTemplateModal: () => void;
  onRegistryUpdated: (registry: GameRegistryData, nextSelectedId?: string) => void;
  onBeforeLinkOrMerge: () => Promise<void>;
  onOpenFolder?: (path: string) => void;
  onNotify: (msg: string, tone?: 'info' | 'ok' | 'error') => void;
}

export const ProjectDevTab: React.FC<ProjectDevTabProps> = ({
  game,
  allGames,
  transport,
  hostBridge,
  onPlay,
  onOpenTemplateModal,
  onRegistryUpdated,
  onBeforeLinkOrMerge,
  onOpenFolder,
  onNotify,
}) => {
  const [listing, setListing] = useState<GameFilesListing | null>(null);
  const [readme, setReadme] = useState<GameReadmeDto | null>(null);
  const [artPreviews, setArtPreviews] = useState<Record<string, string>>({});
  const [linkTarget, setLinkTarget] = useState('');
  const [mergeTargetId, setMergeTargetId] = useState('');
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);

  const playable = isPlayableGame(game);

  useEffect(() => {
    let cancelled = false;
    setListing(null);
    setReadme(null);
    setArtPreviews({});
    setLinkError(null);

    void transport
      .listGameFiles(game.id)
      .then((res) => {
        if (!cancelled) setListing(res);
      })
      .catch(() => {
        if (!cancelled) {
          setListing({
            gameId: game.id,
            sourceKind: game.sourceKind,
            rootPath: game.rootPath,
            entryFile: game.entryFile,
            readable: false,
            totalFiles: 0,
            totalBytes: 0,
            truncated: false,
            files: [],
          });
        }
      });

    void transport
      .getGameReadme(game.id)
      .then((dto) => {
        if (!cancelled) setReadme(dto);
      })
      .catch(() => {
        if (!cancelled) {
          setReadme({ found: false, content: '', truncated: false, isPlainText: false });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [game.id, game.sourceKind, game.rootPath, transport]);

  const codeFiles = useMemo(
    () =>
      (listing?.files ?? []).filter(
        (f) => f.category === 'code' || f.category === 'other',
      ),
    [listing],
  );
  const artFiles = useMemo(
    () => (listing?.files ?? []).filter((f) => f.category === 'art'),
    [listing],
  );
  const docFiles = useMemo(
    () => (listing?.files ?? []).filter((f) => f.category === 'doc'),
    [listing],
  );

  // 为项目内发现的图片资产只读加载内联预览（最多前 8 张防过载）
  useEffect(() => {
    let cancelled = false;
    const imageFiles = artFiles.filter((f) => f.isImage).slice(0, 8);
    if (imageFiles.length === 0) return;

    void (async () => {
      for (const file of imageFiles) {
        if (cancelled) return;
        try {
          const asset = await transport.readGameReadmeAsset(game.id, file.relPath);
          if (!cancelled && asset.found && asset.dataUrl) {
            setArtPreviews((prev) => ({ ...prev, [file.relPath]: asset.dataUrl }));
          }
        } catch {
          // 忽略单个图片读取失败
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [game.id, artFiles, transport]);

  const mergeCandidates = useMemo(
    () => allGames.filter((g) => g.id !== game.id && isPlayableGame(g)),
    [allGames, game.id],
  );

  const handleLinkSource = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = linkTarget.trim();
    if (!trimmed) return;
    setLinkBusy(true);
    setLinkError(null);
    try {
      await onBeforeLinkOrMerge();
      const res = await transport.linkDesignSource(game.id, trimmed);
      onRegistryUpdated(res.registry, res.game.id);
      setLinkTarget('');
      onNotify(`已将游戏本体原位关联至「${res.game.name}」，创意与 5 块提示词完整保留`, 'ok');
    } catch (err) {
      setLinkError(err instanceof Error ? err.message : String(err));
    } finally {
      setLinkBusy(false);
    }
  };

  const handleMergeIntoExisting = async () => {
    if (!mergeTargetId) return;
    setLinkBusy(true);
    setLinkError(null);
    try {
      await onBeforeLinkOrMerge();
      const res = await transport.mergeDesignIdea(game.id, mergeTargetId);
      onRegistryUpdated(res.registry, res.game.id);
      setMergeTargetId('');
      onNotify(`已将创意构想无损合体至「${res.game.name}」，不再出现双卡分裂`, 'ok');
    } catch (err) {
      setLinkError(err instanceof Error ? err.message : String(err));
    } finally {
      setLinkBusy(false);
    }
  };

  return (
    <div className="gp-pane-scroll gp-scroll-col gp-proj-tab-scroll">
      {/* 顶部工程态势与原位关联/合体操作条 */}
      <section className="gp-card gp-proj-dev-head">
        <div className="gp-proj-prompts-top">
          <div className="gp-detail-badges">
            <span className="gp-pill is-accent">{sourceKindLabel(game.sourceKind)}</span>
            {game.engineTags.map((tag) => (
              <span key={tag} className="gp-pill">
                {tag}
              </span>
            ))}
            {listing?.readable && (
              <span className="gp-pill gp-mono is-ok">
                {listing.totalFiles} 个文件 · {formatFileSize(listing.totalBytes)}
              </span>
            )}
            {game.designOriginId && (
              <span className="gp-pill gp-mono" title="已从历史设计构想无损合体">
                源自 {game.designOriginId}
              </span>
            )}
          </div>

          <div className="gp-design-hero-actions">
            {(game.sourceKind === 'local_dir' || game.sourceKind === 'local_html') &&
              onOpenFolder && (
                <button
                  type="button"
                  className="gp-btn gp-btn-sm"
                  onClick={() => onOpenFolder(game.rootPath)}
                >
                  <IconFolder size={12} />
                  <span>打开源码目录</span>
                </button>
              )}

            <button
              type="button"
              className="gp-btn gp-btn-sm gp-btn-subtle"
              onClick={onOpenTemplateModal}
            >
              <IconPlus size={12} />
              <span>新建 Three.js 模板</span>
            </button>

            {playable && (
              <button
                type="button"
                className="gp-btn gp-btn-sm gp-btn-primary"
                onClick={() => onPlay(game)}
              >
                <IconPlay size={12} />
                <span>进入 04 运行游玩</span>
              </button>
            )}
          </div>
        </div>

        <div className="gp-settings-hint gp-mono">
          {playable
            ? `入口：${
                game.sourceKind === 'builtin'
                  ? `games/${game.rootPath}/${game.entryFile}`
                  : game.sourceKind === 'web_url'
                    ? game.entryFile
                    : `${game.rootPath} (${game.entryFile})`
              } · 严格只读展示，绝不改写游戏目录`
            : '当前项目尚处于「纯构想」阶段：完成 AI 开发后，在下方填入本地游戏目录 / HTML / URL 或直接合体至已有项目，即可解锁「04 运行游玩」。'}
        </div>

        {/* 纯构想态：原位关联本地目录/HTML/URL 或 无损合体到已有项目 */}
        {!playable && (
          <div className="gp-design-link-box">
            <form onSubmit={(e) => void handleLinkSource(e)} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="gp-design-link-head">
                <strong>原位关联可运行游戏本体</strong>
                <span className="gp-settings-hint">保留全部创意简报与 5 块提示词</span>
              </div>
              <div className="gp-design-link-row">
                <input
                  type="text"
                  className="gp-input gp-mono"
                  aria-label="关联游戏路径或 URL"
                  placeholder="例如 D:\Games\my-three-game、C:\demo\game.html、http://localhost:5173 或 builtin:island-jelly"
                  value={linkTarget}
                  onChange={(e) => setLinkTarget(e.target.value)}
                />
                {hostBridge.canPickFiles && (
                  <>
                    <button
                      type="button"
                      className="gp-btn"
                      onClick={async () => {
                        const chosen = await hostBridge.pickDirectory('选择已制作完成的游戏目录');
                        if (chosen) setLinkTarget(chosen);
                      }}
                    >
                      <IconFolder size={12} />
                      <span>选目录</span>
                    </button>
                    <button
                      type="button"
                      className="gp-btn gp-btn-subtle"
                      onClick={async () => {
                        const chosen = await hostBridge.pickHtmlFile('选择单文件 HTML 游戏');
                        if (chosen) setLinkTarget(chosen);
                      }}
                    >
                      <span>选 HTML</span>
                    </button>
                  </>
                )}
                <button
                  type="submit"
                  className="gp-btn gp-btn-primary"
                  disabled={linkBusy || !linkTarget.trim()}
                >
                  <IconLink size={12} />
                  <span>{linkBusy ? '关联中...' : '确认关联'}</span>
                </button>
              </div>
            </form>

            {mergeCandidates.length > 0 && (
              <div className="gp-design-link-row" style={{ paddingTop: 6, borderTop: '1px solid var(--border-subtle)' }}>
                <span className="gp-settings-hint" style={{ fontWeight: 600 }}>
                  或无损合体到已有可玩项目：
                </span>
                <select
                  className="gp-select"
                  style={{ width: 'auto', minWidth: 220 }}
                  aria-label="选择要合体的目标项目"
                  value={mergeTargetId}
                  onChange={(e) => setMergeTargetId(e.target.value)}
                >
                  <option value="">请选择目标项目...</option>
                  {mergeCandidates.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}（{sourceKindLabel(c.sourceKind)}）
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="gp-btn"
                  disabled={linkBusy || !mergeTargetId}
                  onClick={() => void handleMergeIntoExisting()}
                >
                  <IconSpark size={12} />
                  <span>无损合体</span>
                </button>
              </div>
            )}

            {linkError && <div className="gp-design-inline-err">{linkError}</div>}
          </div>
        )}
      </section>

      {/* 代码 / 美术 / 文档三栏一体工程视图 */}
      <div className="gp-dev-tri-grid">
        {/* 1. 代码工程栏 */}
        <section className="gp-card gp-dev-col-card" aria-label="代码工程文件">
          <div className="gp-card-head">
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <IconCube size={14} />
              <h3>代码工程</h3>
            </div>
            <span className="gp-pill gp-mono">{codeFiles.length} 个</span>
          </div>

          {!listing ? (
            <div className="gp-empty-inline">正在只读清点工程文件...</div>
          ) : !listing.readable ? (
            <div className="gp-empty-inline">
              {playable
                ? '当前为在线 Web URL 来源，无本地代码目录可列举。'
                : '尚未关联代码本体；上方关联本地目录、HTML 或合体内置项目后，此处自动展示完整代码清单。'}
            </div>
          ) : codeFiles.length === 0 ? (
            <div className="gp-empty-inline">目录中未发现代码文件。</div>
          ) : (
            <ul className="gp-dev-file-list">
              {codeFiles.map((file) => (
                <li key={file.relPath} className="gp-dev-file-row">
                  <div className="gp-dev-file-name gp-mono" title={file.relPath}>
                    <span>{file.relPath}</span>
                    {file.isEntry && <span className="gp-pill is-accent">入口</span>}
                  </div>
                  <span className="gp-dev-file-size gp-mono">
                    {formatFileSize(file.sizeBytes)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {listing?.truncated && (
            <span className="gp-settings-hint">已达到单次展示上限（500 个文件）。</span>
          )}
        </section>

        {/* 2. 美术资产栏 */}
        <section className="gp-card gp-dev-col-card" aria-label="美术资产预览">
          <div className="gp-card-head">
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <IconSpark size={14} />
              <h3>美术资产</h3>
            </div>
            <span className="gp-pill gp-mono">{artFiles.length} 个</span>
          </div>

          <div
            className="gp-dev-cover-preview"
            style={{
              borderColor: `color-mix(in srgb, ${game.accentColor || '#1b568e'} 36%, var(--border))`,
              background: `linear-gradient(135deg, color-mix(in srgb, ${game.accentColor || '#1b568e'} 16%, var(--bg-canvas)), var(--bg-elevated))`,
            }}
          >
            {game.coverDataUrl ? (
              <img src={game.coverDataUrl} alt={`${game.name} 封面`} />
            ) : (
              <div className="gp-detail-cover-fallback">
                <IconCube size={26} />
                <span>{playable ? '暂无封面图' : '等待生成封面'}</span>
              </div>
            )}
          </div>

          {artFiles.length > 0 ? (
            <div className="gp-dev-art-list">
              {artFiles.map((file) => (
                <div key={file.relPath} className="gp-dev-art-item">
                  {file.isImage && artPreviews[file.relPath] ? (
                    <img
                      src={artPreviews[file.relPath]}
                      alt={file.name}
                      className="gp-dev-art-thumb"
                    />
                  ) : (
                    <span className="gp-dev-art-thumb is-placeholder gp-mono">
                      {file.name.split('.').pop()?.toUpperCase() || 'ART'}
                    </span>
                  )}
                  <div className="gp-dev-art-meta">
                    <span className="gp-mono" title={file.relPath}>
                      {file.relPath}
                    </span>
                    <span className="gp-settings-hint gp-mono">
                      {formatFileSize(file.sizeBytes)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="gp-empty-inline">
              {playable ? '当前项目以纯程序化 3D 几何/着色器驱动，未附带额外外部图片文件。' : '尚未关联美术资产目录。'}
            </div>
          )}
        </section>

        {/* 3. 文档与操作说明栏 */}
        <section className="gp-card gp-dev-col-card gp-dev-doc-card" aria-label="开发文档与说明">
          <div className="gp-card-head">
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <IconBook size={14} />
              <h3>开发文档与操作</h3>
            </div>
            <span className="gp-pill gp-mono">
              {readme?.found ? readme.fileName ?? 'README.md' : `${docFiles.length} 个文档`}
            </span>
          </div>

          {game.controls.length > 0 && (
            <div className="gp-controls-strip">
              <span className="gp-controls-label">操作键位：</span>
              {game.controls.map((c, idx) => (
                <span key={`${c.key}-${idx}`} className="gp-control-chip">
                  <span className="gp-kbd">{c.key}</span>
                  <span>{c.action}</span>
                </span>
              ))}
            </div>
          )}

          {docFiles.length > 0 && (
            <div className="gp-dev-doc-chips">
              {docFiles.map((f) => (
                <span key={f.relPath} className="gp-pill gp-mono">
                  {f.relPath} ({formatFileSize(f.sizeBytes)})
                </span>
              ))}
            </div>
          )}

          {readme?.found ? (
            <div className="gp-dev-readme-box">
              <MarkdownViewer
                gameId={game.id}
                content={readme.content}
                isPlainText={readme.isPlainText}
                transport={transport}
                onNotify={onNotify}
              />
            </div>
          ) : (
            <div className="gp-empty-inline">
              {game.description ||
                '当前项目暂无 README.md，可在游戏根目录新增 README.md 记录玩法说明与开发文档。'}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
