/**
 * L3 极简和风毛玻璃 HUD 控制器（纯 DOM 模块，零 three 依赖）
 * 职责边界：管理四重天气切换、三互动工具切换、纯净屏保显隐、暂停定格提示与三主题视觉同步，缓存 DOM 引用避免热循环重绘。
 */

const WEATHER_IDS = ['sunlit_zen', 'morning_mist', 'lantern_dusk', 'rainy_night'];

export function createZenHud(callbacks) {
  const dockEl = document.getElementById('zen-dock');
  const restoreBtn = document.getElementById('btn-restore-ui');
  const pauseBanner = document.getElementById('hud-pause-banner');
  const statsEl = document.getElementById('hud-stats');
  const audioBtn = document.getElementById('btn-audio');
  const pauseBtn = document.getElementById('btn-pause');
  const resetCamBtn = document.getElementById('btn-reset-cam');
  const pureBtn = document.getElementById('btn-pure');
  const resumeBtn = document.getElementById('btn-resume');

  const weatherBtns = Array.from(document.querySelectorAll('[data-weather]'));
  const toolBtns = Array.from(document.querySelectorAll('[data-tool]'));

  let lastFeeds = -1;
  let lastLanterns = -1;
  let lastWeatherIdx = -1;
  let lastTool = '';
  let lastPure = null;
  let lastMuted = null;
  let lastPaused = null;

  const listeners = [];
  function bind(el, type, fn) {
    if (!el) return;
    el.addEventListener(type, fn);
    listeners.push({ el, type, fn });
  }

  for (const btn of weatherBtns) {
    bind(btn, 'click', () => {
      const idx = Number(btn.dataset.weather);
      if (Number.isFinite(idx) && callbacks.onWeatherSelect) {
        callbacks.onWeatherSelect(idx);
      }
    });
  }

  for (const btn of toolBtns) {
    bind(btn, 'click', () => {
      const toolId = btn.dataset.tool || 'feed';
      if (callbacks.onToolSelect) callbacks.onToolSelect(toolId);
    });
  }

  bind(audioBtn, 'click', () => callbacks.onToggleAudio && callbacks.onToggleAudio());
  bind(pauseBtn, 'click', () => callbacks.onTogglePause && callbacks.onTogglePause());
  bind(resumeBtn, 'click', () => callbacks.onTogglePause && callbacks.onTogglePause());
  bind(resetCamBtn, 'click', () => callbacks.onResetCamera && callbacks.onResetCamera());
  bind(pureBtn, 'click', () => callbacks.onTogglePure && callbacks.onTogglePure(true));
  bind(restoreBtn, 'click', () => callbacks.onTogglePure && callbacks.onTogglePure(false));

  function setWeatherUI(idx) {
    if (idx === lastWeatherIdx) return;
    lastWeatherIdx = idx;
    document.documentElement.dataset.weather = WEATHER_IDS[idx] || WEATHER_IDS[0];
    for (const btn of weatherBtns) {
      const active = Number(btn.dataset.weather) === idx;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    }
  }

  function setToolUI(toolId) {
    if (toolId === lastTool) return;
    lastTool = toolId;
    for (const btn of toolBtns) {
      const active = btn.dataset.tool === toolId;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    }
  }

  function setPureModeUI(hidden) {
    const flag = Boolean(hidden);
    if (flag === lastPure) return;
    lastPure = flag;
    if (dockEl) dockEl.classList.toggle('is-hidden', flag);
    if (restoreBtn) restoreBtn.hidden = !flag;
  }

  function setAudioUI(muted) {
    const flag = Boolean(muted);
    if (flag === lastMuted) return;
    lastMuted = flag;
    if (audioBtn) {
      audioBtn.textContent = flag ? '🔇' : '🔊';
      audioBtn.classList.toggle('active', flag);
      audioBtn.title = flag ? '已静音 · 点击恢复 (M)' : '音效开关 (M)';
    }
  }

  function setPausedUI(paused, hideBanner = false) {
    const flag = Boolean(paused);
    const showBanner = flag && !hideBanner;
    if (flag !== lastPaused) {
      lastPaused = flag;
      if (pauseBtn) {
        pauseBtn.textContent = flag ? '▶' : '⏸';
        pauseBtn.classList.toggle('active', flag);
      }
    }
    if (pauseBanner) {
      pauseBanner.hidden = !showBanner;
    }
  }

  function setThemeUI(theme) {
    if (typeof theme === 'string' && theme.length > 0) {
      document.documentElement.dataset.theme = theme;
    }
  }

  function syncStats(feeds, lanterns) {
    if (feeds === lastFeeds && lanterns === lastLanterns) return;
    lastFeeds = feeds;
    lastLanterns = lanterns;
    if (statsEl) {
      statsEl.textContent = `投喂 ${feeds} · 水灯 ${lanterns}`;
    }
  }

  function dispose() {
    for (const item of listeners) {
      item.el.removeEventListener(item.type, item.fn);
    }
    listeners.length = 0;
  }

  return {
    setWeatherUI,
    setToolUI,
    setPureModeUI,
    setAudioUI,
    setPausedUI,
    setThemeUI,
    syncStats,
    dispose,
  };
}
