/* game-platform · GP_GAME_SDK v1（纯 Web 隔离桥接垫片，零外部依赖、零 Tauri 耦合） */
(function () {
  if (typeof window === 'undefined' || window.GamePlatform) return;

  const CHANNEL = 'gp-sdk/v1';
  const gameId =
    typeof window.__GP_GAME_ID__ === 'string' && window.__GP_GAME_ID__.length > 0
      ? window.__GP_GAME_ID__
      : 'unknown';

  let paused = false;
  let muted = false;
  let volume = 0.75;
  let theme = 'light';
  let seq = 1;
  let lastCustomTelemetryAt = 0;

  const pending = new Map();
  const commandListeners = new Set();
  const readyMeta = { sdkVersion: '1.0.0' };

  function post(type, payload, reqId) {
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage(
          { __gp: CHANNEL, gameId, type, reqId: reqId ?? null, payload: payload ?? null },
          '*',
        );
      }
    } catch {
      // 忽略独立浏览器打开无父窗口场景
    }
  }

  function request(type, payload, timeoutMs = 5000) {
    if (!window.parent || window.parent === window) {
      return Promise.resolve(null);
    }
    const reqId = `req_${seq++}_${Date.now()}`;
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => {
        pending.delete(reqId);
        reject(new Error(`GP_GAME_SDK 请求超时: ${type}`));
      }, timeoutMs);
      pending.set(reqId, { resolve, reject, timer });
      post(type, payload, reqId);
    });
  }

  function captureLargestCanvasPng() {
    try {
      const canvases = Array.from(document.querySelectorAll('canvas'));
      if (canvases.length === 0) return null;
      canvases.sort((a, b) => b.width * b.height - a.width * a.height);
      const target = canvases[0];
      if (!target || target.width === 0 || target.height === 0) return null;
      return target.toDataURL('image/png');
    } catch {
      return null;
    }
  }

  function emitCommand(cmd) {
    if (cmd.type === 'pause') paused = true;
    if (cmd.type === 'resume') paused = false;
    if (cmd.type === 'mute') muted = Boolean(cmd.value);
    if (cmd.type === 'volume' && typeof cmd.value === 'number') {
      volume = Math.max(0, Math.min(1, cmd.value));
      if (volume === 0) muted = true;
    }
    if (cmd.type === 'theme' && typeof cmd.value === 'string') {
      theme = cmd.value;
      document.documentElement.dataset.gpTheme = theme;
    }
    if (cmd.type === 'captureScreenshot') {
      const dataUrl = captureLargestCanvasPng();
      post('screenshotResult', { dataUrl }, cmd.reqId);
      return;
    }
    for (const fn of commandListeners) {
      try {
        fn(cmd);
      } catch {
        // 隔离单个监听器异常
      }
    }
  }

  window.addEventListener('message', (event) => {
    const data = event.data;
    if (!data || data.__gp !== CHANNEL) return;
    if (data.type === 'rpcResponse' && data.reqId && pending.has(data.reqId)) {
      const item = pending.get(data.reqId);
      pending.delete(data.reqId);
      window.clearTimeout(item.timer);
      if (data.error) item.reject(new Error(String(data.error)));
      else item.resolve(data.payload ?? null);
      return;
    }
    if (data.type === 'hostCommand' && data.payload) {
      emitCommand({ ...data.payload, reqId: data.reqId });
    }
  });

  // 在游戏获得焦点时仍将 F11 转发给平台切换沉浸全屏
  window.addEventListener('keydown', (e) => {
    if (e.key === 'F11') {
      e.preventDefault();
      post('hotkey', { key: 'F11' });
    }
  });

  // 被动 rAF FPS 采样（若游戏未手动 reportTelemetry，自动每 600ms 上报帧率与帧耗时）
  let frames = 0;
  let lastTick = performance.now();
  function sampleFrame(now) {
    if (!paused) {
      frames += 1;
      const elapsed = now - lastTick;
      if (elapsed >= 600) {
        if (now - lastCustomTelemetryAt > 1200) {
          const fps = Math.round((frames * 1000) / elapsed);
          const frameMs = Math.round((elapsed / Math.max(1, frames)) * 10) / 10;
          post('telemetry', { fps, frameMs });
        }
        frames = 0;
        lastTick = now;
      }
    } else {
      frames = 0;
      lastTick = now;
    }
    window.requestAnimationFrame(sampleFrame);
  }
  window.requestAnimationFrame(sampleFrame);

  const sdk = {
    version: '1.0.0',
    gameId,
    isPaused: () => paused,
    isMuted: () => muted,
    getVolume: () => (muted ? 0 : volume),
    getRawVolume: () => volume,
    getTheme: () => theme,

    ready(info) {
      post('ready', { ...readyMeta, ...(info || {}) });
    },

    reportTelemetry(data) {
      lastCustomTelemetryAt = performance.now();
      post('telemetry', data || {});
    },

    submitScore(score, label, meta) {
      const numeric = Math.round(Number(score) || 0);
      return request('submitScore', {
        score: numeric,
        label: typeof label === 'string' ? label : '',
        meta: meta ?? null,
      });
    },

    saveState(state) {
      return request('saveState', { state: state ?? null });
    },

    loadState() {
      return request('loadState', null);
    },

    captureScreenshot() {
      const dataUrl = captureLargestCanvasPng();
      if (!dataUrl) return Promise.resolve(null);
      return request('saveScreenshot', { dataUrl });
    },

    onCommand(listener) {
      if (typeof listener !== 'function') return () => {};
      commandListeners.add(listener);
      return () => commandListeners.delete(listener);
    },

    onPause(fn) {
      return sdk.onCommand((c) => c.type === 'pause' && fn());
    },
    onResume(fn) {
      return sdk.onCommand((c) => c.type === 'resume' && fn());
    },
    onRestart(fn) {
      return sdk.onCommand((c) => c.type === 'restart' && fn());
    },
    onAudioChange(fn) {
      return sdk.onCommand((c) => {
        if (c.type === 'mute' || c.type === 'volume') {
          fn({ muted, volume: muted ? 0 : volume, rawVolume: volume });
        }
      });
    },
    onThemeChange(fn) {
      return sdk.onCommand((c) => c.type === 'theme' && fn(theme));
    },
  };

  Object.defineProperty(window, 'GamePlatform', {
    value: sdk,
    writable: false,
    configurable: false,
  });

  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', () => sdk.ready({ auto: true }), { once: true });
  } else {
    sdk.ready({ auto: true });
  }
})();
