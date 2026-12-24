import type { GamePlatformTransport } from '../transport';
import type { GameSaveEnvelope, ThemeId } from '../types';

export const GP_SDK_CHANNEL = 'gp-sdk/v1';

export interface GpSdkMessage {
  __gp: typeof GP_SDK_CHANNEL;
  gameId: string;
  type: string;
  reqId?: string | null;
  payload?: unknown;
}

export interface GpTelemetryPayload {
  fps?: number;
  frameMs?: number;
  drawCalls?: number;
  entities?: number;
}

export type HostToGameCommand =
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'restart' }
  | { type: 'mute'; value: boolean }
  | { type: 'volume'; value: number }
  | { type: 'theme'; value: ThemeId }
  | { type: 'captureScreenshot' };

export function isGpSdkMessage(data: unknown): data is GpSdkMessage {
  if (!data || typeof data !== 'object') return false;
  const obj = data as Record<string, unknown>;
  return (
    obj.__gp === GP_SDK_CHANNEL &&
    typeof obj.gameId === 'string' &&
    typeof obj.type === 'string'
  );
}

export function postHostCommandToIframe(
  iframe: HTMLIFrameElement | null | undefined,
  command: HostToGameCommand,
  reqId?: string,
): boolean {
  const win = iframe?.contentWindow;
  if (!win) return false;
  try {
    win.postMessage(
      {
        __gp: GP_SDK_CHANNEL,
        type: 'hostCommand',
        reqId: reqId ?? null,
        payload: command,
      },
      '*',
    );
    return true;
  } catch {
    return false;
  }
}

export function postRpcResponseToWindow(
  target: Window | null | undefined,
  reqId: string | null | undefined,
  payload: unknown,
  error?: string,
): void {
  if (!target || !reqId) return;
  try {
    target.postMessage(
      {
        __gp: GP_SDK_CHANNEL,
        type: 'rpcResponse',
        reqId,
        payload: error ? null : payload,
        error: error ?? null,
      },
      '*',
    );
  } catch {
    // 忽略窗口已销毁
  }
}

export interface GameBridgeCallbacks {
  onReady?: (gameId: string) => void;
  onTelemetry?: (gameId: string, data: GpTelemetryPayload) => void;
  onScoreSubmitted?: (gameId: string, save: GameSaveEnvelope) => void;
  onStateSaved?: (gameId: string, save: GameSaveEnvelope) => void;
  onScreenshotDataUrl?: (gameId: string, dataUrl: string | null, reqId?: string | null) => void;
  onHotkey?: (gameId: string, key: string) => void;
}

/**
 * 统一分发来自隔离 `<iframe>` 游戏的 `GP_GAME_SDK v1` 消息，将存档与得分安全转发给纯 Rust 传输层。
 */
export async function handleGameSdkMessage(
  msg: GpSdkMessage,
  sourceWindow: Window | null,
  transport: GamePlatformTransport,
  callbacks: GameBridgeCallbacks = {},
): Promise<void> {
  const { gameId, type, reqId, payload } = msg;

  switch (type) {
    case 'ready': {
      callbacks.onReady?.(gameId);
      return;
    }

    case 'telemetry': {
      const data = (payload && typeof payload === 'object' ? payload : {}) as GpTelemetryPayload;
      callbacks.onTelemetry?.(gameId, data);
      return;
    }

    case 'hotkey': {
      const key =
        payload && typeof payload === 'object' && typeof (payload as Record<string, unknown>).key === 'string'
          ? String((payload as Record<string, unknown>).key)
          : '';
      if (key) callbacks.onHotkey?.(gameId, key);
      return;
    }

    case 'screenshotResult': {
      const dataUrl =
        payload && typeof payload === 'object' && typeof (payload as Record<string, unknown>).dataUrl === 'string'
          ? String((payload as Record<string, unknown>).dataUrl)
          : null;
      callbacks.onScreenshotDataUrl?.(gameId, dataUrl, reqId);
      return;
    }

    case 'saveScreenshot': {
      const dataUrl =
        payload && typeof payload === 'object' && typeof (payload as Record<string, unknown>).dataUrl === 'string'
          ? String((payload as Record<string, unknown>).dataUrl)
          : null;
      callbacks.onScreenshotDataUrl?.(gameId, dataUrl, reqId);
      postRpcResponseToWindow(sourceWindow, reqId, { ok: Boolean(dataUrl) });
      return;
    }

    case 'submitScore': {
      try {
        const obj = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
        const score = Math.round(Number(obj.score) || 0);
        const label = typeof obj.label === 'string' ? obj.label : '';
        const meta = obj.meta ?? null;
        const env = await transport.submitScore(gameId, score, label, meta);
        callbacks.onScoreSubmitted?.(gameId, env);
        postRpcResponseToWindow(sourceWindow, reqId, env);
      } catch (e) {
        postRpcResponseToWindow(
          sourceWindow,
          reqId,
          null,
          e instanceof Error ? e.message : String(e),
        );
      }
      return;
    }

    case 'saveState': {
      try {
        const obj = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
        const env = await transport.saveGameState(gameId, obj.state ?? null);
        callbacks.onStateSaved?.(gameId, env);
        postRpcResponseToWindow(sourceWindow, reqId, env);
      } catch (e) {
        postRpcResponseToWindow(
          sourceWindow,
          reqId,
          null,
          e instanceof Error ? e.message : String(e),
        );
      }
      return;
    }

    case 'loadState': {
      try {
        const env = await transport.getGameSave(gameId);
        postRpcResponseToWindow(sourceWindow, reqId, env.state ?? null);
      } catch (e) {
        postRpcResponseToWindow(
          sourceWindow,
          reqId,
          null,
          e instanceof Error ? e.message : String(e),
        );
      }
      return;
    }

    default:
      return;
  }
}
