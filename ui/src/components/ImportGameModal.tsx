import React, { useState } from 'react';
import type { HostBridge } from '../host/types';
import type { GamePlatformTransport } from '../transport';
import {
  sourceKindLabel,
  type DetectedGameCandidate,
  type GameRegistryData,
} from '../types';
import { IconFolder, IconPlus, IconSearch, IconX } from './Icons';

export type ImportTab = 'local' | 'batch' | 'url' | 'template';

interface ImportGameModalProps {
  categories: string[];
  transport: GamePlatformTransport;
  hostBridge: HostBridge;
  initialTab?: ImportTab;
  onImported: (registry: GameRegistryData, focusGameId?: string) => void;
  onNotify: (msg: string, tone?: 'info' | 'ok' | 'error') => void;
  onClose: () => void;
}

export const ImportGameModal: React.FC<ImportGameModalProps> = ({
  categories,
  transport,
  hostBridge,
  initialTab = 'local',
  onImported,
  onNotify,
  onClose,
}) => {
  const [tab, setTab] = useState<ImportTab>(initialTab);
  const [pathInput, setPathInput] = useState('');
  const [customName, setCustomName] = useState('');
  const [category, setCategory] = useState(categories[0] || '自研本地');
  const [candidate, setCandidate] = useState<DetectedGameCandidate | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 批量扫描
  const [batchDir, setBatchDir] = useState('');
  const [batchCandidates, setBatchCandidates] = useState<DetectedGameCandidate[]>([]);
  const [checkedPaths, setCheckedPaths] = useState<Set<string>>(new Set());

  // 在线 / 开发服 URL
  const [urlInput, setUrlInput] = useState('');
  const [urlName, setUrlName] = useState('');

  // 新建 Three.js 模板
  const [tplParentDir, setTplParentDir] = useState('');
  const [tplName, setTplName] = useState('');
  const [tplSlug, setTplSlug] = useState('');

  const runDetectPath = async (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    setBusy(true);
    setError(null);
    try {
      const det = await transport.detectPath(trimmed);
      setCandidate(det);
      setCustomName(det.name);
      setCategory(det.category || '自研本地');
    } catch (e) {
      setCandidate(null);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handlePickDir = async () => {
    const chosen = await hostBridge.pickDirectory('选择纯 Web / Three.js 游戏目录');
    if (chosen) {
      setPathInput(chosen);
      await runDetectPath(chosen);
    }
  };

  const handlePickHtml = async () => {
    const chosen = await hostBridge.pickHtmlFile('选择单文件 HTML 小游戏');
    if (chosen) {
      setPathInput(chosen);
      await runDetectPath(chosen);
    }
  };

  const handleAddLocal = async () => {
    const trimmed = pathInput.trim();
    if (!trimmed) return;
    setBusy(true);
    setError(null);
    try {
      const res = await transport.addGameFromPath(
        trimmed,
        customName.trim() || null,
        category || null,
      );
      onImported(res.registry, res.game.id);
      onNotify(
        res.deduplicated
          ? `「${res.game.name}」已在清册中，已为你定位`
          : `已成功导入纯 Web 游戏「${res.game.name}」`,
        'ok',
      );
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleScanParent = async (dirOverride?: string) => {
    const dir = (dirOverride ?? batchDir).trim();
    if (!dir) return;
    setBusy(true);
    setError(null);
    try {
      const found = await transport.scanParentDir(dir);
      setBatchCandidates(found);
      setCheckedPaths(new Set(found.map((c) => (c.sourceKind === 'local_html' ? `${c.rootPath}\\${c.entryFile}` : c.rootPath))));
      if (found.length === 0) {
        setError('该父目录一级子项中未发现纯 Web / HTML 小游戏');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleImportBatch = async () => {
    const paths = Array.from(checkedPaths);
    if (paths.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const res = await transport.addGamesBatch(paths, category || null);
      onImported(res.registry);
      onNotify(`批量导入完成：新增 ${res.addedCount} 款，跳过重复 ${res.skippedCount} 款`, 'ok');
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleAddUrl = async () => {
    const trimmed = urlInput.trim();
    if (!trimmed) return;
    setBusy(true);
    setError(null);
    try {
      const res = await transport.addGameFromUrl(
        trimmed,
        urlName.trim() || null,
        category || null,
      );
      onImported(res.registry, res.game.id);
      onNotify(`已登记 Web 游戏「${res.game.name}」`, 'ok');
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleCreateTemplate = async () => {
    if (!tplParentDir.trim() || !tplName.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await transport.createGameTemplate(
        tplParentDir.trim(),
        tplName.trim(),
        tplSlug.trim() || null,
      );
      onImported(res.registry, res.game.id);
      onNotify(`已生成 Three.js 游戏模板「${res.game.name}」并自动入库！`, 'ok');
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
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
        aria-label="导入纯 Web 小游戏"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="gp-modal-head">
          <h3>导入纯 Web / Three.js 小游戏</h3>
          <button type="button" className="gp-icon-btn" onClick={onClose} aria-label="关闭导入弹窗">
            <IconX size={13} />
          </button>
        </div>

        <div className="gp-settings-tabs" role="tablist" aria-label="导入方式">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'local'}
            className={`gp-settings-tab ${tab === 'local' ? 'is-active' : ''}`}
            onClick={() => {
              setTab('local');
              setError(null);
            }}
          >
            本地目录 / 单文件 HTML
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'batch'}
            className={`gp-settings-tab ${tab === 'batch' ? 'is-active' : ''}`}
            onClick={() => {
              setTab('batch');
              setError(null);
            }}
          >
            扫描父目录批量导入
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'url'}
            className={`gp-settings-tab ${tab === 'url' ? 'is-active' : ''}`}
            onClick={() => {
              setTab('url');
              setError(null);
            }}
          >
            开发服 / 在线 URL
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'template'}
            className={`gp-settings-tab ${tab === 'template' ? 'is-active' : ''}`}
            onClick={() => {
              setTab('template');
              setError(null);
            }}
          >
            新建 Three.js 模板
          </button>
        </div>

        <div className="gp-modal-body gp-scroll-col">
          {tab === 'local' && (
            <>
              <div className="gp-field">
                <label htmlFor="gp-import-path">游戏目录或单文件 `.html` 路径</label>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    id="gp-import-path"
                    className="gp-input gp-mono"
                    value={pathInput}
                    onChange={(e) => setPathInput(e.target.value)}
                    placeholder="例如 F:\my-three-game 或 C:\games\demo.html"
                  />
                  {hostBridge.canPickFiles && (
                    <>
                      <button type="button" className="gp-btn" onClick={() => void handlePickDir()}>
                        <IconFolder size={12} />
                        <span>选目录</span>
                      </button>
                      <button type="button" className="gp-btn gp-btn-subtle" onClick={() => void handlePickHtml()}>
                        <span>选 HTML</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="gp-btn"
                    disabled={busy || !pathInput.trim()}
                    onClick={() => void runDetectPath(pathInput)}
                  >
                    <IconSearch size={12} />
                    <span>探测</span>
                  </button>
                </div>
                <span className="gp-settings-hint">
                  也支持直接把游戏文件夹或 `.html` 拖进主窗口自动导入；全程只读，绝不往你的游戏目录写文件。
                </span>
              </div>

              {candidate && (
                <div className="gp-settings-card" style={{ padding: 11 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span className="gp-pill is-ok">探测成功</span>
                    <span className="gp-pill is-accent">{sourceKindLabel(candidate.sourceKind)}</span>
                    {candidate.engineTags.map((t) => (
                      <span key={t} className="gp-pill">
                        {t}
                      </span>
                    ))}
                    {candidate.hasManifest && <span className="gp-pill">game.json</span>}
                    {candidate.hasReadme && <span className="gp-pill">README</span>}
                  </div>
                  <div className="gp-settings-hint gp-mono">
                    入口：{candidate.entryFile}
                  </div>
                </div>
              )}

              <div className="gp-form-grid-2">
                <div className="gp-field">
                  <label htmlFor="gp-import-name">显示名称（留空自动识别）</label>
                  <input
                    id="gp-import-name"
                    className="gp-input"
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                    placeholder="自动从 game.json 或标题读取"
                  />
                </div>
                <div className="gp-field">
                  <label htmlFor="gp-import-cat">归属分类</label>
                  <select
                    id="gp-import-cat"
                    className="gp-select"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                  >
                    {Array.from(new Set([...categories, '自研本地', '3D 创意'])).map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </>
          )}

          {tab === 'batch' && (
            <>
              <div className="gp-field">
                <label htmlFor="gp-batch-dir">存放多个小游戏的父目录</label>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    id="gp-batch-dir"
                    className="gp-input gp-mono"
                    value={batchDir}
                    onChange={(e) => setBatchDir(e.target.value)}
                    placeholder="选择包含多个纯 Web 小游戏子目录的文件夹"
                  />
                  {hostBridge.canPickFiles && (
                    <button
                      type="button"
                      className="gp-btn"
                      onClick={async () => {
                        const chosen = await hostBridge.pickDirectory('选择批量扫描父目录');
                        if (chosen) {
                          setBatchDir(chosen);
                          await handleScanParent(chosen);
                        }
                      }}
                    >
                      <IconFolder size={12} />
                      <span>选目录</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="gp-btn"
                    disabled={busy || !batchDir.trim()}
                    onClick={() => void handleScanParent()}
                  >
                    扫描
                  </button>
                </div>
              </div>

              {batchCandidates.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div className="gp-settings-hint">
                    已发现 {batchCandidates.length} 款纯 Web 小游戏（勾选后一键批量入库）：
                  </div>
                  {batchCandidates.map((c) => {
                    const key =
                      c.sourceKind === 'local_html' ? `${c.rootPath}\\${c.entryFile}` : c.rootPath;
                    const checked = checkedPaths.has(key);
                    return (
                      <label
                        key={key}
                        className="gp-settings-toggle-row"
                        style={{
                          padding: '7px 10px',
                          borderRadius: 7,
                          border: '1px solid var(--border-subtle)',
                          background: 'var(--bg-canvas)',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            setCheckedPaths((prev) => {
                              const next = new Set(prev);
                              if (next.has(key)) next.delete(key);
                              else next.add(key);
                              return next;
                            });
                          }}
                        />
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontWeight: 600, fontSize: 12.5 }}>{c.name}</div>
                          <div className="gp-settings-hint gp-mono">
                            {c.entryFile} · {c.engineTags.join(' / ')}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {tab === 'url' && (
            <>
              <div className="gp-field">
                <label htmlFor="gp-url-input">纯 Web 游戏地址（支持本地 Vite 开发服或在线网页）</label>
                <input
                  id="gp-url-input"
                  className="gp-input gp-mono"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="例如 http://localhost:5173"
                />
              </div>
              <div className="gp-form-grid-2">
                <div className="gp-field">
                  <label htmlFor="gp-url-name">显示名称</label>
                  <input
                    id="gp-url-name"
                    className="gp-input"
                    value={urlName}
                    onChange={(e) => setUrlName(e.target.value)}
                    placeholder="例如 我的 Three.js 实验项目"
                  />
                </div>
                <div className="gp-field">
                  <label htmlFor="gp-url-cat">归属分类</label>
                  <select
                    id="gp-url-cat"
                    className="gp-select"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                  >
                    {Array.from(new Set([...categories, '自研本地', '3D 创意'])).map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </>
          )}

          {tab === 'template' && (
            <>
              <div className="gp-field">
                <label htmlFor="gp-tpl-dir">生成位置（父文件夹）</label>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    id="gp-tpl-dir"
                    className="gp-input gp-mono"
                    value={tplParentDir}
                    onChange={(e) => setTplParentDir(e.target.value)}
                    placeholder="例如 F:\my-games"
                  />
                  {hostBridge.canPickFiles && (
                    <button
                      type="button"
                      className="gp-btn"
                      onClick={async () => {
                        const chosen = await hostBridge.pickDirectory('选择新建游戏模板的父文件夹');
                        if (chosen) setTplParentDir(chosen);
                      }}
                    >
                      <IconFolder size={12} />
                      <span>选目录</span>
                    </button>
                  )}
                </div>
              </div>
              <div className="gp-form-grid-2">
                <div className="gp-field">
                  <label htmlFor="gp-tpl-name">新游戏名称</label>
                  <input
                    id="gp-tpl-name"
                    className="gp-input"
                    value={tplName}
                    onChange={(e) => setTplName(e.target.value)}
                    placeholder="例如 星际旋转魔方"
                  />
                </div>
                <div className="gp-field">
                  <label htmlFor="gp-tpl-slug">目录英文标识（可选）</label>
                  <input
                    id="gp-tpl-slug"
                    className="gp-input gp-mono"
                    value={tplSlug}
                    onChange={(e) => setTplSlug(e.target.value)}
                    placeholder="例如 star-cube-demo"
                  />
                </div>
              </div>
              <span className="gp-settings-hint">
                一键生成包含 `game.json`、`index.html`、`game.js`、`cover.svg` 与 `README.md` 的离线可运行 Three.js 3D 模板并直接加入平台，绝不覆盖非空目录。
              </span>
            </>
          )}

          {error && (
            <div
              style={{
                padding: '8px 10px',
                borderRadius: 6,
                background: 'var(--st-danger-bg)',
                color: 'var(--st-danger)',
                fontSize: 12,
              }}
            >
              {error}
            </div>
          )}

          <div className="gp-modal-foot">
            <button type="button" className="gp-btn gp-btn-subtle" onClick={onClose}>
              取消
            </button>
            {tab === 'local' && (
              <button
                type="button"
                className="gp-btn gp-btn-primary"
                disabled={busy || !pathInput.trim()}
                onClick={() => void handleAddLocal()}
              >
                <IconPlus size={12} />
                <span>{busy ? '导入中...' : '确认导入'}</span>
              </button>
            )}
            {tab === 'batch' && (
              <button
                type="button"
                className="gp-btn gp-btn-primary"
                disabled={busy || checkedPaths.size === 0}
                onClick={() => void handleImportBatch()}
              >
                <IconPlus size={12} />
                <span>导入已选 ({checkedPaths.size})</span>
              </button>
            )}
            {tab === 'url' && (
              <button
                type="button"
                className="gp-btn gp-btn-primary"
                disabled={busy || !urlInput.trim()}
                onClick={() => void handleAddUrl()}
              >
                <IconPlus size={12} />
                <span>添加 Web 游戏</span>
              </button>
            )}
            {tab === 'template' && (
              <button
                type="button"
                className="gp-btn gp-btn-primary"
                disabled={busy || !tplParentDir.trim() || !tplName.trim()}
                onClick={() => void handleCreateTemplate()}
              >
                <IconPlus size={12} />
                <span>{busy ? '生成中...' : '生成模板并入库'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
