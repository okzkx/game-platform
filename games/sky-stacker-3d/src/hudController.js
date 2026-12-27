/**
 * 杂志手账编辑风 HUD 控制器：大字衬线层数、天幕明暗反色、四色带胶囊与巡礼纯享模式。
 */

import { PALETTES, PALETTE_ORDER } from './constants.js';

/** 创建 DOM HUD 控制器并绑定色带、辅线、暂停、静音、重开与纯享视图回调 */
export function createHudController(callbacks = {}) {
  const els = {
    body: document.body,
    scoreVal: document.getElementById('scoreVal'),
    bestVal: document.getElementById('bestVal'),
    streakPill: document.getElementById('streakPill'),
    streakVal: document.getElementById('streakVal'),
    titleBlock: document.getElementById('titleBlock'),
    playCounter: document.getElementById('playCounter'),
    layerNum: document.getElementById('layerNum'),
    altitudeTag: document.getElementById('altitudeTag'),
    calloutSlot: document.getElementById('calloutSlot'),
    feverRibbon: document.getElementById('feverRibbon'),
    paletteDock: document.getElementById('paletteDock'),
    showcaseBar: document.getElementById('showcaseBar'),
    goLayers: document.getElementById('goLayers'),
    goScore: document.getElementById('goScore'),
    goStreak: document.getElementById('goStreak'),
    goZone: document.getElementById('goZone'),
    pauseOverlay: document.getElementById('pauseOverlay'),
    btnGuide: document.getElementById('btnGuide'),
    btnMute: document.getElementById('btnMute'),
    btnPause: document.getElementById('btnPause'),
    btnRestart: document.getElementById('btnRestart'),
    btnPureView: document.getElementById('btnPureView'),
    pureLabel: document.getElementById('pureLabel'),
    btnPlayAgain: document.getElementById('btnPlayAgain'),
    btnResume: document.getElementById('btnResume'),
  };

  // 构建 4 套艺术建筑色带切换胶囊
  const paletteButtons = new Map();
  els.paletteDock.innerHTML = '';
  for (const pid of PALETTE_ORDER) {
    const pal = PALETTES[pid];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'palette-chip';
    btn.dataset.palette = pid;
    const dot = document.createElement('span');
    dot.className = 'palette-swatch';
    dot.style.background = pal.swatch;
    const txt = document.createElement('span');
    txt.textContent = pal.name;
    btn.append(dot, txt);
    btn.addEventListener('click', () => {
      if (typeof callbacks.onSelectPalette === 'function') callbacks.onSelectPalette(pid);
    });
    els.paletteDock.appendChild(btn);
    paletteButtons.set(pid, btn);
  }

  let bumpTimer = 0;
  let lastLayers = -1;
  let lastScore = -1;
  let lastBest = -1;
  let lastStreak = -1;
  let lastZoneLabel = '';
  let lastPhase = '';
  let lastDarkInk = null;
  let lastFever = false;
  let isPaused = false;
  let hidePauseOverlay = false;
  let pureView = false;

  els.btnGuide.addEventListener('click', () => callbacks.onToggleGuide?.());
  els.btnMute.addEventListener('click', () => callbacks.onToggleMute?.());
  els.btnPause.addEventListener('click', () => callbacks.onTogglePause?.());
  els.btnRestart.addEventListener('click', () => callbacks.onRestart?.());
  els.btnPlayAgain.addEventListener('click', () => callbacks.onRestart?.());
  els.btnResume.addEventListener('click', () => callbacks.onResume?.());
  els.btnPureView.addEventListener('click', () => callbacks.onTogglePureView?.());

  function updateVisibility(phase) {
    els.body.dataset.phase = phase;
    const isTitle = phase === 'title';
    const isPlaying = phase === 'playing';
    const isGameOver = phase === 'gameover';

    els.titleBlock.classList.toggle('hidden', !isTitle);
    els.playCounter.classList.toggle('hidden', isTitle);
    els.showcaseBar.classList.toggle('hidden', !isGameOver);
    els.btnPureView.classList.toggle('hidden', !isGameOver);
    // 局内隐藏底部色带栏保极简大留白；开屏、暂停与巡礼态随时可实时预览切换
    const showPalette = isTitle || isGameOver || isPaused;
    els.paletteDock.classList.toggle('hidden', !showPalette);
    els.pauseOverlay.classList.toggle('hidden', !(isPaused && !hidePauseOverlay && !isGameOver));
  }

  /** 同步每帧 HUD 数值、海拔区段、天幕明暗自动反色与黄金共鸣丝带 */
  function sync(world, atmo, bestLayers) {
    if (world.phase !== lastPhase) {
      lastPhase = world.phase;
      updateVisibility(world.phase);
      if (world.phase === 'gameover') {
        els.goLayers.textContent = String(world.layersCount);
        els.goScore.textContent = String(world.score);
        els.goStreak.textContent = String(world.maxStreak);
        els.goZone.textContent = atmo.zoneLabel;
      }
    }

    if (world.layersCount !== lastLayers) {
      const grew = lastLayers >= 0 && world.layersCount > lastLayers;
      lastLayers = world.layersCount;
      els.layerNum.textContent = String(world.layersCount);
      if (grew) {
        els.layerNum.classList.add('bump');
        clearTimeout(bumpTimer);
        bumpTimer = setTimeout(() => els.layerNum.classList.remove('bump'), 150);
      }
    }

    if (world.score !== lastScore) {
      lastScore = world.score;
      els.scoreVal.textContent = String(world.score);
    }

    if (bestLayers !== lastBest) {
      lastBest = bestLayers;
      els.bestVal.textContent = String(bestLayers);
    }

    if (world.perfectStreak !== lastStreak) {
      lastStreak = world.perfectStreak;
      const showStreak = world.phase === 'playing' && world.perfectStreak >= 2;
      els.streakPill.classList.toggle('hidden', !showStreak);
      if (showStreak) {
        els.streakVal.textContent = `PERFECT ×${world.perfectStreak}`;
      }
    }

    if (atmo.zoneLabel !== lastZoneLabel) {
      lastZoneLabel = atmo.zoneLabel;
      els.altitudeTag.textContent = `ALTITUDE · ${atmo.zoneLabel}`;
      if (world.phase === 'gameover') els.goZone.textContent = atmo.zoneLabel;
    }

    if (atmo.darkInk !== lastDarkInk) {
      lastDarkInk = atmo.darkInk;
      els.body.dataset.ink = atmo.darkInk ? 'dark' : 'light';
    }

    const feverVisible = world.phase === 'playing' && world.feverFactor > 0.12;
    if (feverVisible !== lastFever) {
      lastFever = feverVisible;
      els.feverRibbon.classList.toggle('hidden', !feverVisible);
    }
  }

  /** 弹出顶部偏上轻柔精度/里程碑反馈（绝不遮挡当前滑行切面） */
  function showCallout(text, variant = 'perfect') {
    els.calloutSlot.innerHTML = '';
    const badge = document.createElement('span');
    badge.className = `callout-badge ${variant}`;
    badge.textContent = text;
    els.calloutSlot.appendChild(badge);
  }

  function clearCallout() {
    els.calloutSlot.innerHTML = '';
  }

  function setPaletteActive(paletteId) {
    for (const [pid, btn] of paletteButtons.entries()) {
      btn.classList.toggle('active', pid === paletteId);
    }
  }

  function setGuideState(on) {
    els.btnGuide.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  function setMutedState(muted) {
    els.btnMute.setAttribute('aria-pressed', muted ? 'true' : 'false');
    els.btnMute.classList.toggle('muted', Boolean(muted));
  }

  function setPausedState(paused, hideOverlay = false) {
    isPaused = Boolean(paused);
    hidePauseOverlay = Boolean(hideOverlay);
    els.btnPause.setAttribute('aria-pressed', isPaused ? 'true' : 'false');
    updateVisibility(lastPhase || 'title');
  }

  function setPureView(on) {
    pureView = Boolean(on);
    els.body.classList.toggle('pure-view', pureView);
    els.btnPureView.setAttribute('aria-pressed', pureView ? 'true' : 'false');
    els.pureLabel.textContent = pureView ? '恢复界面' : '纯享隐藏';
  }

  function setTheme(themeId) {
    els.body.dataset.theme = themeId || 'light';
  }

  function dispose() {
    clearTimeout(bumpTimer);
  }

  return {
    sync,
    showCallout,
    clearCallout,
    setPaletteActive,
    setGuideState,
    setMutedState,
    setPausedState,
    setPureView,
    setTheme,
    isPureView: () => pureView,
    dispose,
  };
}
