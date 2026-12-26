/**
 * L3 极客毛玻璃调试台控制层（零外部库）
 * 职责边界：缓存 HUD DOM 引用、阻断事件穿透至画布轨道、同步 4 视效/4 机位/转速滑块/暂停/声音/FPS 与三主题状态。
 */
import { clamp } from './kinematicsConfig.js';

export function createHudController(callbacks) {
  const el = {
    capsule: document.getElementById('hud-capsule'),
    viewBtns: Array.from(document.querySelectorAll('[data-view]')),
    presetBtns: Array.from(document.querySelectorAll('[data-preset]')),
    btnPause: document.getElementById('btn-pause'),
    speedSlider: document.getElementById('speed-slider'),
    speedVal: document.getElementById('speed-val'),
    fpsPill: document.getElementById('hud-fps'),
    btnAudio: document.getElementById('btn-audio'),
    btnReset: document.getElementById('btn-reset'),
    heatmapLegend: document.getElementById('heatmap-legend'),
  };

  // 防止胶囊区指针与滚轮穿透至 WebGL 画布触发误拖拽/误缩放
  const stopEvent = (e) => e.stopPropagation();
  const hudZones = Array.from(document.querySelectorAll('[data-hud-interactive]'));
  for (const zone of hudZones) {
    zone.addEventListener('pointerdown', stopEvent);
    zone.addEventListener('wheel', stopEvent, { passive: true });
  }

  for (const btn of el.viewBtns) {
    btn.addEventListener('click', () => {
      const idx = clamp(Number(btn.getAttribute('data-view') || 0), 0, 3);
      callbacks.onSelectView?.(idx);
    });
  }

  for (const btn of el.presetBtns) {
    btn.addEventListener('click', () => {
      const idx = clamp(Number(btn.getAttribute('data-preset') || 0), 0, 3);
      callbacks.onSelectPreset?.(idx);
    });
  }

  el.btnPause?.addEventListener('click', () => callbacks.onTogglePause?.());
  el.btnAudio?.addEventListener('click', () => callbacks.onToggleAudio?.());
  el.btnReset?.addEventListener('click', () => callbacks.onReset?.());

  el.speedSlider?.addEventListener('input', () => {
    const val = clamp(Number(el.speedSlider.value), 0, 2.5);
    callbacks.onSpeedChange?.(val);
  });

  let lastFpsText = '';

  function setThemeUI(theme) {
    document.documentElement.setAttribute('data-theme', theme || 'light');
  }

  function setViewUI(viewIdx) {
    for (const btn of el.viewBtns) {
      const active = Number(btn.getAttribute('data-view')) === viewIdx;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    }
    if (el.heatmapLegend) {
      el.heatmapLegend.hidden = viewIdx !== 3;
    }
  }

  function setPresetUI(presetIdx) {
    for (const btn of el.presetBtns) {
      const active = Number(btn.getAttribute('data-preset')) === presetIdx;
      btn.classList.toggle('active', active);
    }
  }

  function setSpeedUI(speedMult) {
    const clamped = clamp(speedMult, 0, 2.5);
    if (el.speedSlider && Math.abs(Number(el.speedSlider.value) - clamped) > 0.001) {
      el.speedSlider.value = clamped.toFixed(2);
    }
    if (el.speedVal) {
      el.speedVal.textContent = clamped < 0.01 ? '定格 0×' : `${clamped.toFixed(2)}×`;
    }
  }

  function setPausedUI(paused) {
    if (el.btnPause) {
      el.btnPause.textContent = paused ? '▶' : '⏸';
      el.btnPause.classList.toggle('active', paused);
    }
  }

  function setAudioUI(enabled) {
    if (el.btnAudio) {
      el.btnAudio.textContent = enabled ? '🔊' : '🔇';
      el.btnAudio.classList.toggle('active', enabled);
    }
  }

  function setFpsText(fps) {
    const txt = `${Math.max(1, Math.round(fps))} FPS`;
    if (txt !== lastFpsText) {
      lastFpsText = txt;
      if (el.fpsPill) el.fpsPill.textContent = txt;
    }
  }

  function dispose() {
    for (const zone of hudZones) {
      zone.removeEventListener('pointerdown', stopEvent);
      zone.removeEventListener('wheel', stopEvent);
    }
  }

  return {
    setThemeUI,
    setViewUI,
    setPresetUI,
    setSpeedUI,
    setPausedUI,
    setAudioUI,
    setFpsText,
    dispose,
  };
}
