/**
 * 手作工坊 HUD 控制器：1-8 关三星选择、3 材质滚珠速切、76px 机械气泡水平仪与竖屏虚拟倾板盘。
 */

import { MARBLE_ORDER, MARBLE_PRESETS, MAX_TILT_RAD } from './constants.js';
import { LEVELS } from './levelsData.js';

/** 创建手作工坊 HUD 控制器并确保全部按钮点击后即时失焦不截断键盘操控（C11） */
export function createHudController(callbacks = {}) {
  const els = {
    body: document.body,
    levelBadge: document.getElementById('levelBadge'),
    levelName: document.getElementById('levelName'),
    coinChip: document.getElementById('coinChip'),
    keyChip: document.getElementById('keyChip'),
    levelStrip: document.getElementById('levelStrip'),
    timerVal: document.getElementById('timerVal'),
    fallsVal: document.getElementById('fallsVal'),
    scoreVal: document.getElementById('scoreVal'),
    marblePicker: document.getElementById('marblePicker'),
    btnMute: document.getElementById('btnMute'),
    btnPause: document.getElementById('btnPause'),
    btnReset: document.getElementById('btnReset'),
    spiritBubble: document.getElementById('spiritBubble'),
    tiltReadout: document.getElementById('tiltReadout'),
    touchPad: document.getElementById('touchPad'),
    touchKnob: document.getElementById('touchKnob'),
    btnTouchReset: document.getElementById('btnTouchReset'),
    winBackdrop: document.getElementById('winBackdrop'),
    winCard: document.getElementById('winCard'),
    winEyebrow: document.getElementById('winEyebrow'),
    winTitle: document.getElementById('winTitle'),
    winStars: document.getElementById('winStars'),
    chkTime: document.getElementById('chkTime'),
    chkFalls: document.getElementById('chkFalls'),
    chkCoins: document.getElementById('chkCoins'),
    winTimeVal: document.getElementById('winTimeVal'),
    winScoreVal: document.getElementById('winScoreVal'),
    btnReplay: document.getElementById('btnReplay'),
    btnNextLevel: document.getElementById('btnNextLevel'),
    pauseCard: document.getElementById('pauseCard'),
    btnResume: document.getElementById('btnResume'),
  };

  const bindClick = (el, fn) => {
    if (!el) return;
    el.addEventListener('click', (e) => {
      e.currentTarget.blur();
      fn?.();
    });
  };

  bindClick(els.btnMute, callbacks.onToggleMute);
  bindClick(els.btnPause, callbacks.onTogglePause);
  bindClick(els.btnReset, callbacks.onResetLevel);
  bindClick(els.btnTouchReset, callbacks.onResetLevel);
  bindClick(els.btnReplay, callbacks.onResetLevel);
  bindClick(els.btnNextLevel, callbacks.onNextLevel);
  bindClick(els.btnResume, callbacks.onResume);

  // 构建 3 枚质地滚珠速切圆点
  const marbleBtns = new Map();
  els.marblePicker.innerHTML = '';
  for (const mid of MARBLE_ORDER) {
    const preset = MARBLE_PRESETS[mid];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'marble-dot';
    btn.title = `滚珠材质：${preset.name}`;
    btn.style.background = mid === 'obsidian'
      ? 'radial-gradient(circle at 35% 30%, #4d7e6f 0%, #1c222d 62%, #0c0e14 100%)'
      : `radial-gradient(circle at 35% 30%, #ffffff 0%, ${preset.swatch} 55%, #665845 100%)`;
    bindClick(btn, () => callbacks.onSelectMarble?.(mid));
    els.marblePicker.appendChild(btn);
    marbleBtns.set(mid, btn);
  }

  // 构建 1-8 关三星选择胶囊
  const levelBtns = [];
  els.levelStrip.innerHTML = '';
  for (let i = 0; i < LEVELS.length; i += 1) {
    const lvl = LEVELS[i];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'lvl-btn';
    btn.title = `第 ${lvl.id} 关 · ${lvl.name}`;
    const numSpan = document.createElement('span');
    numSpan.className = 'lvl-num';
    numSpan.textContent = String(lvl.id);
    const starsSpan = document.createElement('span');
    starsSpan.className = 'lvl-stars';
    starsSpan.innerHTML = '<span>★</span><span>★</span><span>★</span>';
    btn.append(numSpan, starsSpan);
    bindClick(btn, () => callbacks.onSelectLevel?.(i));
    els.levelStrip.appendChild(btn);
    levelBtns.push({ btn, starEls: Array.from(starsSpan.children) });
  }

  // 窄屏虚拟双轴倾板盘指针控制
  let touchActiveId = null;

  function updateTouchFromEvent(e) {
    const rect = els.touchPad.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const maxR = Math.max(20, rect.width * 0.38);
    let dx = (e.clientX - cx) / maxR;
    let dy = (e.clientY - cy) / maxR;
    const mag = Math.hypot(dx, dy);
    if (mag > 1) {
      dx /= mag;
      dy /= mag;
    }
    // 右推倾板让球向右滚 (+X -> tiltZ < 0)；下推让球向下滚 (+Z -> tiltX > 0)
    els.touchKnob.style.transform = `translate(${(dx * 30).toFixed(1)}px, ${(dy * 30).toFixed(1)}px)`;
    callbacks.onTouchTilt?.(dy, -dx);
  }

  function releaseTouchPad() {
    touchActiveId = null;
    els.touchKnob.style.transform = 'translate(0px, 0px)';
    callbacks.onTouchTilt?.(0, 0);
  }

  els.touchPad.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    touchActiveId = e.pointerId;
    try {
      els.touchPad.setPointerCapture(e.pointerId);
    } catch {
      // 忽略
    }
    updateTouchFromEvent(e);
  });
  els.touchPad.addEventListener('pointermove', (e) => {
    if (e.pointerId !== touchActiveId) return;
    e.stopPropagation();
    updateTouchFromEvent(e);
  });
  els.touchPad.addEventListener('pointerup', (e) => {
    if (e.pointerId !== touchActiveId) return;
    e.stopPropagation();
    releaseTouchPad();
  });
  els.touchPad.addEventListener('pointercancel', releaseTouchPad);

  // 气泡水平仪内部平滑坐标（气泡始终漂向木盒抬高一侧）
  let bubbleX = 0;
  let bubbleY = 0;
  let lastLevelIdx = -1;
  let lastUnlocked = -1;
  let lastCoinsKey = '';
  let lastKeysKey = '';
  let lastFalls = -1;
  let lastScore = -1;
  let lastTimerStr = '';
  let lastTiltStr = '';

  function syncLevelStrip(activeIdx, unlockedLevel, starsByLevel) {
    for (let i = 0; i < levelBtns.length; i += 1) {
      const { btn, starEls } = levelBtns[i];
      btn.classList.toggle('active', i === activeIdx);
      btn.disabled = i + 1 > unlockedLevel;
      const st = Number(starsByLevel[String(i + 1)] || 0);
      for (let s = 0; s < 3; s += 1) {
        starEls[s].classList.toggle('on', s < st);
      }
    }
  }

  /** 按帧同步关卡状态、计时、收集图标与 76px 拉丝黄铜气泡水平仪 */
  function sync(sim, saveData, totalScore, immediate = false) {
    const lvl = sim.level;
    if (sim.levelIdx !== lastLevelIdx || saveData.unlockedLevel !== lastUnlocked) {
      lastLevelIdx = sim.levelIdx;
      lastUnlocked = saveData.unlockedLevel;
      els.levelBadge.textContent = `LV ${String(lvl.id).padStart(2, '0')}`;
      els.levelName.textContent = lvl.name;
      syncLevelStrip(sim.levelIdx, saveData.unlockedLevel, saveData.starsByLevel);
    }

    let cGot = 0;
    for (let i = 0; i < sim.coins.length; i += 1) {
      if (sim.coins[i].collected) cGot += 1;
    }
    const cKey = `${cGot}/${sim.coins.length}`;
    if (cKey !== lastCoinsKey) {
      lastCoinsKey = cKey;
      els.coinChip.textContent = `● ${cKey}`;
    }

    const kTotal = sim.keys.length;
    if (kTotal > 0) {
      let kGot = 0;
      for (let i = 0; i < kTotal; i += 1) {
        if (sim.keys[i].collected) kGot += 1;
      }
      const kKey = `${kGot}/${kTotal}`;
      els.keyChip.classList.remove('hidden');
      if (kKey !== lastKeysKey) {
        lastKeysKey = kKey;
        els.keyChip.textContent = `◆ ${kKey}`;
      }
    } else {
      els.keyChip.classList.add('hidden');
    }

    const tStr = `${sim.levelTime.toFixed(1)}s`;
    if (tStr !== lastTimerStr) {
      lastTimerStr = tStr;
      els.timerVal.textContent = tStr;
    }
    if (sim.falls !== lastFalls) {
      lastFalls = sim.falls;
      els.fallsVal.textContent = String(sim.falls);
    }
    if (totalScore !== lastScore) {
      lastScore = totalScore;
      els.scoreVal.textContent = String(totalScore);
    }

    // 76px 机械气泡水平仪：正 tiltZ 右抬高 -> 气泡右漂(+X)；正 tiltX 后抬高 -> 气泡上漂(-Y)
    const normX = Math.max(-1, Math.min(1, sim.tiltZ / MAX_TILT_RAD));
    const normY = Math.max(-1, Math.min(1, -sim.tiltX / MAX_TILT_RAD));
    const targetBx = normX * 22.0;
    const targetBy = normY * 22.0;
    if (immediate) {
      bubbleX = targetBx;
      bubbleY = targetBy;
    } else {
      bubbleX += (targetBx - bubbleX) * 0.24;
      bubbleY += (targetBy - bubbleY) * 0.24;
    }
    els.spiritBubble.style.transform = `translate(${bubbleX.toFixed(1)}px, ${bubbleY.toFixed(1)}px)`;

    const degX = (sim.tiltX * 180 / Math.PI).toFixed(1);
    const degZ = (sim.tiltZ * 180 / Math.PI).toFixed(1);
    const tiltStr = `${degX}° · ${degZ}°`;
    if (tiltStr !== lastTiltStr) {
      lastTiltStr = tiltStr;
      els.tiltReadout.textContent = tiltStr;
    }
  }

  function showWinCard(summary, levelDef, isLastLevel) {
    els.winEyebrow.textContent = `WORKSHOP CLEAR · LV ${String(levelDef.id).padStart(2, '0')}`;
    els.winTitle.textContent = `${levelDef.name} · 过关`;
    const starNodes = els.winStars.children;
    for (let i = 0; i < starNodes.length; i += 1) {
      starNodes[i].classList.toggle('lit', i < summary.stars);
    }
    els.chkTime.textContent = `限时 ≤${summary.parTime}s`;
    els.chkTime.classList.toggle('done', summary.timeOk);
    els.chkFalls.textContent = summary.zeroFalls ? '零坠洞' : `坠洞 ${summary.falls} 次`;
    els.chkFalls.classList.toggle('done', summary.zeroFalls);
    els.chkCoins.textContent = `晶币 ${summary.coinsCollected}/${summary.coinsTotal}`;
    els.chkCoins.classList.toggle('done', summary.allCoins);
    els.winTimeVal.textContent = `${summary.timeSec.toFixed(1)}s`;
    els.winScoreVal.textContent = `+${summary.levelScore}`;
    els.btnNextLevel.textContent = isLastLevel ? '重返第 1 关 (Enter)' : '下一关 (Enter)';
    els.winBackdrop?.classList.remove('hidden');
    els.winCard.classList.remove('hidden');
    els.body.classList.add('win-open');
  }

  function hideWinCard() {
    els.winBackdrop?.classList.add('hidden');
    els.winCard.classList.add('hidden');
    els.body.classList.remove('win-open');
  }

  function refreshStars(activeIdx, saveData) {
    syncLevelStrip(activeIdx, saveData.unlockedLevel, saveData.starsByLevel);
  }

  function setMarbleActive(marbleId) {
    for (const [id, btn] of marbleBtns.entries()) {
      btn.classList.toggle('active', id === marbleId);
    }
  }

  function setMutedState(muted) {
    els.btnMute.setAttribute('aria-pressed', muted ? 'true' : 'false');
    els.btnMute.classList.toggle('muted', Boolean(muted));
  }

  function setPausedState(paused, hideOverlay = false) {
    els.btnPause.setAttribute('aria-pressed', paused ? 'true' : 'false');
    els.pauseCard.classList.toggle('hidden', !(paused && !hideOverlay));
  }

  function setTheme(themeId) {
    els.body.dataset.theme = themeId || 'light';
  }

  function resetTouchInput() {
    releaseTouchPad();
  }

  return {
    sync,
    showWinCard,
    hideWinCard,
    refreshStars,
    setMarbleActive,
    setMutedState,
    setPausedState,
    setTheme,
    resetTouchInput,
  };
}
