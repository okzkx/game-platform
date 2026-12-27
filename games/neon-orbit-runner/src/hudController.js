/**
 * 《霓虹轨道冲刺 V2》L3 赛博全息 HUD 控制器：
 * - DOM 节点全量缓存、脏值比对写入（热循环零 DOM 抖动）
 * - 开屏 3 机库选机胶囊与画布触控手势严格互斥（R6.1）
 * - 支持三主题联动、暂停轻提示、非遮挡动态弹字与 412×844 窄屏触控条
 */

import { OVERDRIVE_DURATION, ZONES } from './constants.js';

export function createHudController(callbacks) {
  const hudRoot = document.getElementById('hud-root');
  const zoneChip = document.getElementById('zone-chip');
  const scoreEl = document.getElementById('hud-score');
  const comboEl = document.getElementById('hud-combo');
  const bestEl = document.getElementById('hud-best');
  const nearEl = document.getElementById('hud-nearmiss');
  const speedEl = document.getElementById('hud-speed');
  const distEl = document.getElementById('hud-dist');
  const shieldBuff = document.getElementById('buff-shield');
  const magnetBuff = document.getElementById('buff-magnet');
  const magnetSecEl = document.getElementById('buff-magnet-sec');

  const odPanel = document.getElementById('overdrive-panel');
  const odLabel = document.getElementById('od-label');
  const odFill = document.getElementById('od-fill');
  const odHint = document.getElementById('od-hint');

  const zoneBanner = document.getElementById('zone-banner');
  const floatFeed = document.getElementById('float-feed');

  const hangarLayer = document.getElementById('hangar-layer');
  const craftButtons = Array.from(document.querySelectorAll('.craft-card'));
  const launchBtn = document.getElementById('btn-launch');
  const audioBtn = document.getElementById('btn-audio');
  const pauseBtn = document.getElementById('btn-pause');
  const restartBtn = document.getElementById('btn-restart');
  const pausePill = document.getElementById('pause-pill');
  const resumeBtn = document.getElementById('btn-resume');

  const summaryLayer = document.getElementById('summary-layer');
  const sumRecord = document.getElementById('sum-record');
  const sumScore = document.getElementById('sum-score');
  const sumDist = document.getElementById('sum-dist');
  const sumCombo = document.getElementById('sum-combo');
  const sumNear = document.getElementById('sum-nearmiss');
  const sumSmashed = document.getElementById('sum-smashed');
  const retryBtn = document.getElementById('btn-retry');
  const hangarBtn = document.getElementById('btn-hangar');

  const touchLeft = document.getElementById('touch-left');
  const touchRight = document.getElementById('touch-right');
  const touchJump = document.getElementById('touch-jump');
  const touchSlam = document.getElementById('touch-slam');
  const touchOd = document.getElementById('touch-od');
  const canvasWrap = document.getElementById('canvas-wrap');

  // 缓存上次写入值，防止每帧重复触发 DOM 布局
  const cache = {
    score: -1,
    combo: -1,
    best: -1,
    near: -1,
    speed: -1,
    dist: -1,
    zoneIdx: -1,
    shield: null,
    magnetShown: null,
    magnetTxt: '',
    odPct: -1,
    odState: '',
    odLabelTxt: '',
  };

  let bannerTimer = null;
  const cleanups = [];
  const bind = (el, evt, fn, opts) => {
    if (!el) return;
    el.addEventListener(evt, fn, opts);
    cleanups.push(() => el.removeEventListener(evt, fn, opts));
  };

  for (const btn of craftButtons) {
    bind(btn, 'click', (e) => {
      e.stopPropagation();
      const id = btn.dataset.craft;
      if (id) callbacks.onSelectCraft?.(id);
    });
  }

  bind(launchBtn, 'click', (e) => { e.stopPropagation(); callbacks.onLaunch?.(); });
  bind(audioBtn, 'click', (e) => { e.stopPropagation(); callbacks.onToggleMute?.(); });
  bind(pauseBtn, 'click', (e) => { e.stopPropagation(); callbacks.onTogglePause?.(); });
  bind(restartBtn, 'click', (e) => { e.stopPropagation(); callbacks.onRestart?.(); });
  bind(resumeBtn, 'click', (e) => { e.stopPropagation(); callbacks.onTogglePause?.(); });
  bind(retryBtn, 'click', (e) => { e.stopPropagation(); callbacks.onRestart?.(); });
  bind(hangarBtn, 'click', (e) => { e.stopPropagation(); callbacks.onBackToHangar?.(); });

  // 窄屏触控条按钮（pointerdown 零延迟触发）
  bind(touchLeft, 'pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); callbacks.onLaneDelta?.(-1); });
  bind(touchRight, 'pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); callbacks.onLaneDelta?.(1); });
  bind(touchJump, 'pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); callbacks.onJump?.(); });
  bind(touchSlam, 'pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); callbacks.onSlam?.(); });
  bind(touchOd, 'pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); callbacks.onOverdrive?.(); });

  // 画布手势滑动（与浮卡按钮严格互斥，开屏点画布直接出击）
  let swipeStartX = 0;
  let swipeStartY = 0;
  let swipeActive = false;

  bind(canvasWrap, 'pointerdown', (e) => {
    if (e.button === 2) {
      callbacks.onOverdrive?.();
      return;
    }
    swipeStartX = e.clientX;
    swipeStartY = e.clientY;
    swipeActive = true;
    callbacks.onCanvasTap?.();
  });

  bind(canvasWrap, 'pointermove', (e) => {
    if (!swipeActive) return;
    const dx = e.clientX - swipeStartX;
    const dy = e.clientY - swipeStartY;
    if (Math.abs(dx) > 36 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      callbacks.onLaneDelta?.(dx > 0 ? 1 : -1);
      swipeActive = false;
    } else if (dy < -36 && Math.abs(dy) > Math.abs(dx) * 1.2) {
      callbacks.onJump?.();
      swipeActive = false;
    } else if (dy > 38 && Math.abs(dy) > Math.abs(dx) * 1.2) {
      callbacks.onSlam?.();
      swipeActive = false;
    }
  });

  bind(canvasWrap, 'pointerup', () => { swipeActive = false; });
  bind(canvasWrap, 'pointercancel', () => { swipeActive = false; });
  bind(canvasWrap, 'contextmenu', (e) => { e.preventDefault(); });

  function setSelectedCraft(craftId) {
    for (const btn of craftButtons) {
      const isSel = btn.dataset.craft === craftId;
      btn.classList.toggle('active', isSel);
      btn.setAttribute('aria-checked', String(isSel));
    }
  }

  function setMode(mode, summaryData = null) {
    hudRoot.dataset.mode = mode;
    hangarLayer.hidden = mode !== 'hangar';
    summaryLayer.hidden = mode !== 'gameover';
    if (mode === 'gameover' && summaryData) {
      sumScore.textContent = Math.floor(summaryData.score).toLocaleString('en-US');
      sumDist.textContent = `${Math.floor(summaryData.distance)} m`;
      sumCombo.textContent = `x${summaryData.maxCombo}`;
      sumNear.textContent = String(summaryData.nearMissCount);
      sumSmashed.textContent = String(summaryData.smashedCount);
      sumRecord.hidden = !summaryData.isNewRecord;
    }
  }

  function setPaused(paused) {
    pausePill.hidden = !paused;
    pauseBtn.textContent = paused ? '▶' : '⏸';
  }

  function setAudioMuted(muted) {
    audioBtn.textContent = muted ? '🔇' : '🔊';
  }

  function applyTheme(theme) {
    document.documentElement.dataset.gpTheme = theme || 'dark';
  }

  function clearTransientUi() {
    if (bannerTimer) {
      window.clearTimeout(bannerTimer);
      bannerTimer = null;
    }
    zoneBanner.classList.remove('show');
    if (floatFeed) floatFeed.innerHTML = '';
  }

  function showZoneBanner(zoneIdx) {
    const z = ZONES[zoneIdx] || ZONES[0];
    zoneBanner.textContent = `ENTERING ${z.code} · ${z.cnName}`;
    zoneBanner.classList.add('show');
    if (bannerTimer) window.clearTimeout(bannerTimer);
    bannerTimer = window.setTimeout(() => {
      zoneBanner.classList.remove('show');
    }, 2400);
  }

  function showFloatingTag(kind, text) {
    if (!floatFeed) return;
    while (floatFeed.childElementCount >= 2) {
      floatFeed.removeChild(floatFeed.firstElementChild);
    }
    const el = document.createElement('div');
    el.className = `float-tag ${kind}`;
    el.textContent = text;
    floatFeed.appendChild(el);
    window.setTimeout(() => {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 980);
  }

  function syncTelemetry(physState, zoneIdx, bestScore) {
    const sc = Math.floor(physState.score);
    if (sc !== cache.score) {
      cache.score = sc;
      scoreEl.textContent = sc.toLocaleString('en-US');
    }

    if (physState.combo !== cache.combo) {
      cache.combo = physState.combo;
      comboEl.textContent = `x${physState.combo}`;
      comboEl.classList.remove('pop');
      void comboEl.offsetWidth;
      comboEl.classList.add('pop');
    }

    const bestShown = Math.max(bestScore, sc);
    if (bestShown !== cache.best) {
      cache.best = bestShown;
      bestEl.textContent = bestShown.toLocaleString('en-US');
    }

    if (physState.nearMissCount !== cache.near) {
      cache.near = physState.nearMissCount;
      nearEl.textContent = String(physState.nearMissCount);
    }

    if (zoneIdx !== cache.zoneIdx) {
      cache.zoneIdx = zoneIdx;
      const z = ZONES[zoneIdx] || ZONES[0];
      zoneChip.textContent = `${z.code} · ${z.name}`;
    }

    const kmh = Math.round(physState.speed * 10);
    if (kmh !== cache.speed) {
      cache.speed = kmh;
      speedEl.innerHTML = `${kmh} <small>KM/H</small>`;
    }

    const distInt = Math.floor(physState.distance);
    if (distInt !== cache.dist) {
      cache.dist = distInt;
      distEl.innerHTML = `${distInt} <small>M</small>`;
    }

    if (physState.shieldActive !== cache.shield) {
      cache.shield = physState.shieldActive;
      shieldBuff.hidden = !physState.shieldActive;
    }

    const magOn = physState.magnetTimer > 0.05;
    if (magOn !== cache.magnetShown) {
      cache.magnetShown = magOn;
      magnetBuff.hidden = !magOn;
    }
    if (magOn) {
      const mTxt = `${physState.magnetTimer.toFixed(1)}s`;
      if (mTxt !== cache.magnetTxt) {
        cache.magnetTxt = mTxt;
        magnetSecEl.textContent = mTxt;
      }
    }

    // 超光速过载槽（左低右高充能 / 激活期剩余时间平滑回落，带文本脏值比对）
    let pct = 0;
    let odState = 'charging';
    let labelTxt = '';
    if (physState.overdriveActive) {
      const rem = Math.max(0, OVERDRIVE_DURATION - physState.overdriveElapsed);
      pct = Math.round((rem / OVERDRIVE_DURATION) * 100);
      odState = 'active';
      labelTxt = `${rem.toFixed(1)}s`;
    } else {
      pct = Math.round(physState.overdriveCharge * 100);
      odState = pct >= 100 ? 'ready' : 'charging';
      labelTxt = `${pct}%`;
    }

    if (labelTxt !== cache.odLabelTxt) {
      cache.odLabelTxt = labelTxt;
      odLabel.textContent = labelTxt;
    }

    if (pct !== cache.odPct) {
      cache.odPct = pct;
      odFill.style.width = `${pct}%`;
    }

    if (odState !== cache.odState) {
      cache.odState = odState;
      odPanel.classList.toggle('ready', odState === 'ready');
      odPanel.classList.toggle('active', odState === 'active');
      touchOd.classList.toggle('ready', odState === 'ready');
      if (odState === 'ready') {
        odHint.textContent = 'SHIFT / 右键 · 立即点燃超光速过载！';
      } else if (odState === 'active') {
        odHint.textContent = 'OVERDRIVE · 撞碎一切障碍 2x 倍率';
      } else {
        odHint.textContent = '擦身闪避 · 拾晶蓄能';
      }
    }
  }

  function dispose() {
    if (bannerTimer) window.clearTimeout(bannerTimer);
    for (const off of cleanups) off();
  }

  return {
    setSelectedCraft,
    setMode,
    setPaused,
    setAudioMuted,
    applyTheme,
    clearTransientUi,
    showZoneBanner,
    showFloatingTag,
    syncTelemetry,
    dispose,
  };
}
