import React, { useEffect, useState } from 'react';
import type { GamePlatformTransport } from '../../transport';
import {
  formatPlayDuration,
  formatScore,
  type GameEntry,
  type GameSaveEnvelope,
} from '../../types';
import { IconTrophy } from '../Icons';
import { ScreenshotGallery } from '../ScreenshotGallery';

interface ProjectRecordsTabProps {
  game: GameEntry;
  dataDir: string;
  saveVersion: number;
  screenshotVersion: number;
  transport: GamePlatformTransport;
  onNotify: (msg: string, tone?: 'info' | 'ok' | 'error') => void;
}

function formatTs(ts?: number | null): string {
  if (!ts) return '—';
  const d = new Date(ts * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const ProjectRecordsTab: React.FC<ProjectRecordsTabProps> = ({
  game,
  dataDir,
  saveVersion,
  screenshotVersion,
  transport,
  onNotify,
}) => {
  const [saveEnv, setSaveEnv] = useState<GameSaveEnvelope | null>(null);
  const [confirmClearSave, setConfirmClearSave] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setConfirmClearSave(false);
    void transport
      .getGameSave(game.id)
      .then((env) => {
        if (!cancelled) setSaveEnv(env);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [game.id, saveVersion, transport]);

  const hasSavedState = saveEnv !== null && saveEnv.state !== null && saveEnv.state !== undefined;

  const handleClearSave = async () => {
    try {
      const next = await transport.clearGameState(game.id);
      setSaveEnv(next);
      setConfirmClearSave(false);
      onNotify(`已清空「${game.name}」的本地进度存档（高分榜已保留）`, 'ok');
    } catch (e) {
      onNotify(`清空存档失败：${e instanceof Error ? e.message : String(e)}`, 'error');
    }
  };

  return (
    <div className="gp-pane-scroll gp-scroll-col gp-proj-tab-scroll">
      {/* 项目专属游玩态势 KPI */}
      <section className="gp-card" aria-label="项目战绩总览">
        <div className="gp-kpi-grid">
          <div className="gp-kpi-card">
            <span className="gp-kpi-label">个人最高分</span>
            <strong className="gp-kpi-value gp-mono">{formatScore(game.bestScore)}</strong>
          </div>
          <div className="gp-kpi-card">
            <span className="gp-kpi-label">累计游玩时长</span>
            <strong className="gp-kpi-value gp-mono">
              {formatPlayDuration(game.totalPlaySeconds)}
            </strong>
          </div>
          <div className="gp-kpi-card">
            <span className="gp-kpi-label">启动次数</span>
            <strong className="gp-kpi-value gp-mono">{game.playCount}</strong>
          </div>
          <div className="gp-kpi-card">
            <span className="gp-kpi-label">最近游玩</span>
            <strong className="gp-kpi-value gp-mono" style={{ fontSize: 13.5, paddingTop: 5 }}>
              {formatTs(game.lastPlayedAt)}
            </strong>
          </div>
        </div>
      </section>

      {/* 高分榜与进度存档 JSON 检视 */}
      <div className="gp-detail-columns">
        <section className="gp-card" aria-label="本项目历史高分榜">
          <div className="gp-card-head">
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <IconTrophy size={14} />
              <h3>本项目历史高分榜</h3>
            </div>
            <span className="gp-pill gp-mono">
              {saveEnv?.highScores.length ?? 0} 条记录
            </span>
          </div>

          {!saveEnv || saveEnv.highScores.length === 0 ? (
            <div className="gp-empty-inline">
              暂无历史得分记录，前往「04 运行游玩」开玩一局即可自动上榜。
            </div>
          ) : (
            <ol className="gp-score-list">
              {saveEnv.highScores.map((rec, i) => (
                <li key={rec.id} className={`gp-score-row ${i === 0 ? 'is-top' : ''}`}>
                  <span className="gp-score-rank gp-mono">#{i + 1}</span>
                  <span className="gp-score-val gp-mono">{formatScore(rec.score)}</span>
                  <span className="gp-score-label">{rec.label || '标准模式'}</span>
                  <span className="gp-score-time gp-mono">{formatTs(rec.achievedAt)}</span>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="gp-card" aria-label="本地进度存档槽">
          <div className="gp-card-head">
            <h3>本地进度存档槽</h3>
            <span className={`gp-pill ${hasSavedState ? 'is-ok' : ''}`}>
              {hasSavedState ? '已有存档' : '空槽'}
            </span>
          </div>
          {hasSavedState ? (
            <>
              <div className="gp-settings-hint">
                最近同步：<span className="gp-mono">{formatTs(saveEnv?.updatedAt)}</span>
              </div>
              <pre className="gp-save-preview gp-mono">
                {JSON.stringify(saveEnv?.state, null, 2)}
              </pre>
              {confirmClearSave ? (
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="gp-btn gp-btn-sm gp-btn-danger"
                    onClick={() => void handleClearSave()}
                  >
                    确认清空进度
                  </button>
                  <button
                    type="button"
                    className="gp-btn gp-btn-sm"
                    onClick={() => setConfirmClearSave(false)}
                  >
                    取消
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="gp-btn gp-btn-sm gp-btn-subtle"
                  onClick={() => setConfirmClearSave(true)}
                >
                  清空进度存档
                </button>
              )}
            </>
          ) : (
            <div className="gp-empty-inline">
              该项目尚未写入进度存档（存档统一隔离保存于平台私有目录，清理浏览器缓存不丢失）。
            </div>
          )}
        </section>
      </div>

      {/* 按当前 gameId 严格筛选的项目专属截图画廊 */}
      <ScreenshotGallery
        transport={transport}
        dataDir={dataDir}
        refreshToken={screenshotVersion}
        fixedGameId={game.id}
        title="本项目截图画廊"
        onNotify={onNotify}
      />
    </div>
  );
};
