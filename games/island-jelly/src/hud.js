// L3 纯 DOM 界面层：负责画布容器定位、主题 CSS 变量同步、5 风味色点、4 滑块、4 动作键与操作提示

import { FLAVOR_LIST, FLAVORS, PARAM_BOUNDS } from './flavors.js';

function pct(val, min = 0, max = 1) {
  return `${Math.round(((val - min) / Math.max(1e-4, max - min)) * 100)}%`;
}

// 创建果冻海屿右侧毛玻璃参数面板与左上角操作提示控制器（零 Three.js 耦合）
export function createHud(doc, initialParams, handlers = {}) {
  const canvasWrap = doc.getElementById('canvas-wrap');
  const panel = doc.getElementById('studio-panel');
  const collapseBtn = doc.getElementById('btn-collapse');
  const collapseIcon = doc.getElementById('collapse-icon');
  const flavorNameEl = doc.getElementById('flavor-name');
  const swatchRow = doc.getElementById('swatch-row');

  const sliderFirmness = doc.getElementById('slider-firmness');
  const sliderDamping = doc.getElementById('slider-damping');
  const sliderTide = doc.getElementById('slider-tide');
  const sliderClarity = doc.getElementById('slider-clarity');

  const valFirmness = doc.getElementById('val-firmness');
  const valDamping = doc.getElementById('val-damping');
  const valTide = doc.getElementById('val-tide');
  const valClarity = doc.getElementById('val-clarity');

  const btnThrow = doc.getElementById('btn-throw');
  const btnShake = doc.getElementById('btn-shake');
  const btnMute = doc.getElementById('btn-mute');
  const btnResetView = doc.getElementById('btn-reset-view');

  const scoreEl = doc.getElementById('score-val');
  const hintLine = doc.getElementById('hint-line');
  const hintToggle = doc.getElementById('btn-hint-toggle');

  const swatchButtons = new Map();
  let hintAutoFadeTimer = 0;

  // 阻止面板内指针与滚轮事件冒泡到 3D 画布，杜绝拖滑块时误转视角
  const stopBubble = (e) => e.stopPropagation();
  panel.addEventListener('pointerdown', stopBubble);
  panel.addEventListener('wheel', stopBubble, { passive: true });
  hintToggle?.addEventListener('pointerdown', stopBubble);

  for (const preset of FLAVOR_LIST) {
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = 'swatch-btn';
    btn.dataset.flavor = preset.id;
    btn.title = preset.name;
    btn.setAttribute('aria-label', preset.name);
    btn.style.setProperty('--swatch-color', preset.swatch);
    btn.style.setProperty('--swatch-ring', preset.swatchRing);
    btn.addEventListener('click', () => {
      handlers.onFlavorSelect?.(preset.id);
    });
    swatchRow.appendChild(btn);
    swatchButtons.set(preset.id, btn);
  }

  function setCollapsed(collapsed) {
    panel.classList.toggle('is-collapsed', collapsed);
    collapseIcon.textContent = collapsed ? '+' : '−';
  }

  // 窄屏默认折叠面板与操作提示条，仍可通过 ? 按钮与展开按钮随时呼出
  if (window.innerWidth < 560) {
    setCollapsed(true);
  }
  if (window.innerWidth <= 640) {
    hintLine?.classList.add('is-hidden');
  }

  collapseBtn.addEventListener('click', () => {
    setCollapsed(!panel.classList.contains('is-collapsed'));
  });

  hintToggle?.addEventListener('click', () => {
    if (hintAutoFadeTimer) {
      window.clearTimeout(hintAutoFadeTimer);
      hintAutoFadeTimer = 0;
    }
    hintLine?.classList.toggle('is-hidden');
  });

  sliderFirmness.addEventListener('input', () => {
    const v = Number(sliderFirmness.value);
    valFirmness.textContent = pct(v, 0, 1);
    handlers.onParamChange?.('firmness', v);
  });

  sliderDamping.addEventListener('input', () => {
    const v = Number(sliderDamping.value);
    valDamping.textContent = pct(v, 0, 1);
    handlers.onParamChange?.('damping', v);
  });

  sliderTide.addEventListener('input', () => {
    const v = Number(sliderTide.value);
    const [min, max] = PARAM_BOUNDS.tideLevel;
    valTide.textContent = pct(v, min, max);
    handlers.onParamChange?.('tideLevel', v);
  });

  sliderClarity.addEventListener('input', () => {
    const v = Number(sliderClarity.value);
    valClarity.textContent = pct(v, 0, 1);
    handlers.onParamChange?.('clarity', v);
  });

  btnThrow.addEventListener('click', () => handlers.onToggleThrow?.());
  btnShake.addEventListener('click', () => handlers.onShake?.());
  btnMute.addEventListener('click', () => handlers.onToggleMute?.());
  btnResetView.addEventListener('click', () => handlers.onResetView?.());

  function applyVisualTheme(flavorCurrent) {
    const root = doc.documentElement;
    root.style.setProperty('--bg-center', `#${flavorCurrent.bgCenter.getHexString()}`);
    root.style.setProperty('--bg-edge', `#${flavorCurrent.bgEdge.getHexString()}`);
    root.style.setProperty('--accent', flavorCurrent.swatch);
    root.dataset.jellyDark = flavorCurrent.isDark ? 'true' : 'false';
  }

  function syncParams(params) {
    const preset = FLAVORS[params.flavorId] || FLAVORS.lagoon;
    flavorNameEl.textContent = preset.name;
    for (const [id, btn] of swatchButtons.entries()) {
      btn.classList.toggle('is-active', id === preset.id);
      btn.setAttribute('aria-checked', id === preset.id ? 'true' : 'false');
    }

    sliderFirmness.value = String(params.firmness);
    valFirmness.textContent = pct(params.firmness, 0, 1);

    sliderDamping.value = String(params.damping);
    valDamping.textContent = pct(params.damping, 0, 1);

    const [tMin, tMax] = PARAM_BOUNDS.tideLevel;
    sliderTide.value = String(params.tideLevel);
    valTide.textContent = pct(params.tideLevel, tMin, tMax);

    sliderClarity.value = String(params.clarity);
    valClarity.textContent = pct(params.clarity, 0, 1);
  }

  function setThrowActive(active) {
    btnThrow.classList.toggle('is-active', Boolean(active));
    btnThrow.textContent = active ? '🥥 投掷中' : '🥥 投掷椰子';
  }

  function setMuted(muted) {
    btnMute.classList.toggle('is-active', !muted);
    btnMute.textContent = muted ? '🔇 已静音' : '🔊 音效开';
  }

  function updateScore(total) {
    scoreEl.textContent = String(Math.max(0, Math.round(total)));
  }

  function scheduleHintFade() {
    if (!hintLine || hintAutoFadeTimer || hintLine.classList.contains('is-hidden')) return;
    hintAutoFadeTimer = window.setTimeout(() => {
      hintLine.classList.add('is-hidden');
      hintAutoFadeTimer = 0;
    }, 4000);
  }

  syncParams(initialParams);

  return {
    getCanvasContainer: () => canvasWrap,
    applyVisualTheme,
    syncParams,
    setThrowActive,
    setMuted,
    updateScore,
    scheduleHintFade,
    dispose() {
      if (hintAutoFadeTimer) window.clearTimeout(hintAutoFadeTimer);
      panel.removeEventListener('pointerdown', stopBubble);
      panel.removeEventListener('wheel', stopBubble);
      hintToggle?.removeEventListener('pointerdown', stopBubble);
    },
  };
}
