/**
 * L3 选车台、倒计时信号灯、四角竞速 HUD、离线路径缓存小地图、8 人冲线榜与窄屏触控交互层
 * 职责边界：集中缓存全部 DOM 引用与脏检查，拖拽旋镜与按钮严格互斥，零热循环 DOM 抖动。
 */
import { clamp } from './mathSpline.js';
import { KART_ARCHETYPES } from './kartFactory.js';

const RANK_SUFFIX = ['th', 'st', 'nd', 'rd', 'th', 'th', 'th', 'th', 'th'];

/** 6 种道具定制矢量图标 */
const ITEM_SVGS = {
  mushroom: `<svg viewBox="0 0 36 36" width="32" height="32"><path d="M5 19C5 10 11 5 18 5s13 5 13 14z" fill="#e8392f" stroke="#7d1612" stroke-width="2"/><circle cx="13" cy="12" r="3" fill="#fff"/><circle cx="23" cy="12" r="3" fill="#fff"/><rect x="12" y="19" width="12" height="11" rx="4" fill="#f5e3c2" stroke="#8a6d45" stroke-width="2"/><circle cx="15.5" cy="24" r="1.4" fill="#222"/><circle cx="20.5" cy="24" r="1.4" fill="#222"/></svg>`,
  green_shell: `<svg viewBox="0 0 36 36" width="32" height="32"><ellipse cx="18" cy="23" rx="13" ry="6" fill="#f3e3c2" stroke="#6c5938" stroke-width="2"/><path d="M6 22C6 12 11 7 18 7s12 5 12 15z" fill="#2fbf4a" stroke="#186628" stroke-width="2"/><path d="M12 15l6-4 6 4-2 6h-8z" fill="#52e06e" opacity="0.7"/></svg>`,
  red_shell: `<svg viewBox="0 0 36 36" width="32" height="32"><ellipse cx="18" cy="23" rx="13" ry="6" fill="#f7ebd2" stroke="#7c201b" stroke-width="2"/><path d="M6 22C6 12 11 7 18 7s12 5 12 15z" fill="#e82e26" stroke="#7c1410" stroke-width="2"/><path d="M12 15l6-4 6 4-2 6h-8z" fill="#ff6b62" opacity="0.82"/><ellipse cx="13" cy="12" rx="3" ry="1.6" fill="#fff" opacity="0.7"/></svg>`,
  banana: `<svg viewBox="0 0 36 36" width="32" height="32"><path d="M18 7c1 6 7 14 12 17-4 3-9 2-12-2-3 4-8 5-12 2 5-3 11-11 12-17z" fill="#f7d23a" stroke="#8a6510" stroke-width="2" stroke-linejoin="round"/><rect x="16" y="4" width="4" height="5" rx="1.5" fill="#6b4a22"/></svg>`,
  star: `<svg viewBox="0 0 36 36" width="32" height="32"><polygon points="18,4 22,13 32,14 24.5,20.5 26.8,30.5 18,25.5 9.2,30.5 11.5,20.5 4,14 14,13" fill="#ffd84a" stroke="#b8760a" stroke-width="2" stroke-linejoin="round"/><circle cx="15" cy="17.5" r="1.6" fill="#222"/><circle cx="21" cy="17.5" r="1.6" fill="#222"/></svg>`,
  lightning: `<svg viewBox="0 0 36 36" width="32" height="32"><polygon points="21,4 9,20 17,20 14,32 27,15 19,15" fill="#ffe44d" stroke="#c27808" stroke-width="2" stroke-linejoin="round"/></svg>`,
};

/** 将毫秒格式化为 mm:ss.cc */
export function formatLapMs(ms) {
  if (!ms || ms <= 0 || !Number.isFinite(ms)) return '--:--.--';
  const totalCs = Math.floor(ms / 10);
  const cs = totalCs % 100;
  const totalSec = Math.floor(totalCs / 100);
  const sec = totalSec % 60;
  const min = Math.floor(totalSec / 60);
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

/** 创建完整游戏 HUD 控制器 */
export function createRaceHud(callbacks) {
  const htmlEl = document.documentElement;
  const canvasWrap = document.getElementById('canvas-wrap');
  const showcaseEl = document.getElementById('showcase-overlay');
  const countdownEl = document.getElementById('countdown-banner');
  const raceHudEl = document.getElementById('race-hud');
  const pauseEl = document.getElementById('pause-overlay');
  const finishEl = document.getElementById('finish-overlay');
  const flashEl = document.getElementById('lightning-flash');
  const vignetteEl = document.getElementById('speed-vignette');

  // 选车台 DOM
  const trackBtns = Array.from(document.querySelectorAll('.track-pill'));
  const trackRecordEl = document.getElementById('track-record');
  const kartNameEl = document.getElementById('garage-kart-name');
  const kartTagEl = document.getElementById('garage-kart-tag');
  const kartDotsEl = document.getElementById('kart-dots');
  const btnPrevKart = document.getElementById('btn-kart-prev');
  const btnNextKart = document.getElementById('btn-kart-next');
  const btnStartRace = document.getElementById('btn-start-race');
  const btnShowcaseAudio = document.getElementById('btn-showcase-audio');
  const statEls = {
    topSpeed: [document.getElementById('stat-topSpeed'), document.getElementById('stat-topSpeed-val')],
    accel: [document.getElementById('stat-accel'), document.getElementById('stat-accel-val')],
    drift: [document.getElementById('stat-drift'), document.getElementById('stat-drift-val')],
    handling: [document.getElementById('stat-handling'), document.getElementById('stat-handling-val')],
  };

  // 倒计时 DOM
  const lamps = [
    document.getElementById('lamp-1'),
    document.getElementById('lamp-2'),
    document.getElementById('lamp-3'),
  ];
  const countdownTextEl = document.getElementById('countdown-text');
  const countdownTipEl = document.getElementById('countdown-tip');

  // 赛中 HUD DOM
  const hudLapEl = document.getElementById('hud-lap');
  const hudTimeEl = document.getElementById('hud-time');
  const hudBestEl = document.getElementById('hud-best');
  const hudItemSlot = document.getElementById('hud-item-slot');
  const hudItemIcon = document.getElementById('hud-item-icon');
  const hudItemName = document.getElementById('hud-item-name');
  const hudToast = document.getElementById('hud-toast');
  const hudRankEl = document.getElementById('hud-rank');
  const hudRankNum = document.getElementById('hud-rank-num');
  const hudRankSuf = document.getElementById('hud-rank-suf');
  const hudSpeedEl = document.getElementById('hud-speed');
  const hudSpeedArc = document.getElementById('hud-speed-arc');
  const hudDriftFill = document.getElementById('hud-drift-fill');
  const hudDriftLabel = document.getElementById('hud-drift-label');
  const btnHudAudio = document.getElementById('btn-hud-audio');
  const btnHudCam = document.getElementById('btn-hud-cam');
  const btnHudPause = document.getElementById('btn-hud-pause');
  const minimapCanvas = document.getElementById('minimap-canvas');
  const minimapCtx = minimapCanvas.getContext('2d');

  // 暂停与结算弹窗 DOM
  const btnResume = document.getElementById('btn-resume');
  const btnPauseCam = document.getElementById('btn-pause-cam');
  const btnPauseRestart = document.getElementById('btn-pause-restart');
  const btnPauseGarage = document.getElementById('btn-pause-garage');
  const finishHeadlineEl = document.getElementById('finish-headline');
  const finishScoreEl = document.getElementById('finish-score');
  const finishTableEl = document.getElementById('finish-table');
  const btnFinishAgain = document.getElementById('btn-finish-again');
  const btnFinishSwitch = document.getElementById('btn-finish-switch');

  // 初始化 4 辆车型圆点切换栏
  const dotBtns = [];
  kartDotsEl.innerHTML = '';
  for (let i = 0; i < KART_ARCHETYPES.length; i++) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'kart-dot-btn';
    b.setAttribute('aria-label', KART_ARCHETYPES[i].name);
    b.addEventListener('click', () => callbacks.onSelectKart(i));
    kartDotsEl.appendChild(b);
    dotBtns.push(b);
  }

  // 按钮绑定（与画布旋镜严格互斥，按钮点击绝不触发旋镜）
  trackBtns.forEach((btn) => {
    btn.addEventListener('click', () => callbacks.onSelectTrack(btn.dataset.track || 'palm_cove'));
  });
  btnPrevKart.addEventListener('click', () => callbacks.onCycleKart(-1));
  btnNextKart.addEventListener('click', () => callbacks.onCycleKart(1));
  btnStartRace.addEventListener('click', () => callbacks.onStartRace());
  btnShowcaseAudio.addEventListener('click', () => callbacks.onToggleAudio());
  btnHudAudio.addEventListener('click', (e) => {
    e.currentTarget.blur();
    callbacks.onToggleAudio();
  });
  btnHudCam.addEventListener('click', (e) => {
    e.currentTarget.blur();
    callbacks.onCycleCamera();
  });
  btnHudPause.addEventListener('click', (e) => {
    e.currentTarget.blur();
    callbacks.onTogglePause();
  });
  btnResume.addEventListener('click', () => callbacks.onTogglePause());
  btnPauseCam.addEventListener('click', () => callbacks.onCycleCamera());
  btnPauseRestart.addEventListener('click', () => callbacks.onRestartRace());
  btnPauseGarage.addEventListener('click', () => callbacks.onReturnGarage());
  btnFinishAgain.addEventListener('click', () => callbacks.onRestartRace());
  btnFinishSwitch.addEventListener('click', () => callbacks.onReturnGarage());

  // 3D 选车台画布专属水平拖拽旋镜（仅监听 #canvas-wrap，绝不与卡片按钮冲突）
  let draggingGarage = false;
  let lastDragX = 0;
  const onCanvasDown = (e) => {
    if (htmlEl.dataset.mode !== 'showcase') return;
    draggingGarage = true;
    lastDragX = e.clientX;
    canvasWrap.setPointerCapture?.(e.pointerId);
  };
  const onCanvasMove = (e) => {
    if (!draggingGarage) return;
    const dx = e.clientX - lastDragX;
    lastDragX = e.clientX;
    callbacks.onDragGarage?.(dx * 0.011);
  };
  const onCanvasUp = () => {
    draggingGarage = false;
  };
  canvasWrap.addEventListener('pointerdown', onCanvasDown);
  canvasWrap.addEventListener('pointermove', onCanvasMove);
  canvasWrap.addEventListener('pointerup', onCanvasUp);
  canvasWrap.addEventListener('pointercancel', onCanvasUp);

  // 窄屏触控虚拟键状态：区分局内自动巡航(activeTouch)与当前实时按压(pressing)，避免跨局倒计时必失速
  const touchState = { left: false, right: false, drift: false, activeTouch: false, pressing: false };
  const touchBtns = Array.from(document.querySelectorAll('.touch-btn'));
  touchBtns.forEach((btn) => {
    const key = btn.dataset.key;
    const setDown = (down) => {
      if (down) touchState.activeTouch = true;
      btn.classList.toggle('active', down);
      if (key === 'item') {
        if (down) callbacks.onUseItem?.();
      } else if (key in touchState) {
        touchState[key] = down;
      }
      touchState.pressing = touchState.left || touchState.right || touchState.drift;
    };
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      setDown(true);
    });
    btn.addEventListener('pointerup', () => setDown(false));
    btn.addEventListener('pointercancel', () => setDown(false));
    btn.addEventListener('pointerleave', () => setDown(false));
  });

  function clearTouchPressing() {
    touchState.left = false;
    touchState.right = false;
    touchState.drift = false;
    touchState.pressing = false;
    touchBtns.forEach((b) => b.classList.remove('active'));
  }

  // 小地图赛道路径离线缓存（仅切赛道时重建一次，热循环只重绘 8 个圆点）
  let minimapTrackId = '';
  let minimapPts = [];
  let minimapScale = 1;
  let minimapOffX = 80;
  let minimapOffY = 80;

  function cacheMinimapTrack(track) {
    if (minimapTrackId === track.id) return;
    minimapTrackId = track.id;
    const { minX, maxX, minZ, maxZ } = track.bounds;
    const spanX = Math.max(1, maxX - minX);
    const spanZ = Math.max(1, maxZ - minZ);
    const pad = 18;
    const avail = 160 - pad * 2;
    minimapScale = Math.min(avail / spanX, avail / spanZ);
    minimapOffX = 80 - ((minX + maxX) * 0.5) * minimapScale;
    minimapOffY = 80 - ((minZ + maxZ) * 0.5) * minimapScale;

    minimapPts = [];
    const frames = track.frames;
    for (let i = 0; i < frames.segments; i += 4) {
      const p = frames.points[i];
      minimapPts.push([p.x * minimapScale + minimapOffX, p.z * minimapScale + minimapOffY]);
    }
  }

  let toastTimer = 0;
  let lastRankShown = 1;
  let rankPopTimer = 0;
  let lastLapStr = '';
  let lastSpeedInt = -1;
  let lastItemKey = '';

  function showToast(text, durationSec = 1.9) {
    hudToast.textContent = text;
    hudToast.hidden = false;
    toastTimer = durationSec;
  }

  function clearToast() {
    toastTimer = 0;
    hudToast.hidden = true;
  }

  /** 切换顶层界面模式：showcase | countdown | racing | podium */
  function setMode(mode) {
    htmlEl.dataset.mode = mode;
    clearTouchPressing();
    clearToast();
    showcaseEl.hidden = mode !== 'showcase';
    countdownEl.hidden = mode !== 'countdown';
    raceHudEl.hidden = mode !== 'racing' && mode !== 'countdown';
    // 倒计时期间隐藏顶部道具槽，杜绝红绿灯舱遮挡道具栏
    hudItemSlot.hidden = mode === 'countdown';
    finishEl.hidden = mode !== 'podium';
    if (mode !== 'racing') {
      pauseEl.hidden = true;
    }
  }

  function setPausedUI(paused) {
    pauseEl.hidden = !paused;
  }

  function setThemeUI(theme) {
    const valid = theme === 'dark' || theme === 'warm_beige' ? theme : 'light';
    htmlEl.dataset.theme = valid;
  }

  function setAudioUI(muted) {
    const glyph = muted ? '🔇' : '🔊';
    btnShowcaseAudio.textContent = glyph;
    btnHudAudio.textContent = glyph;
  }

  function syncGarage(trackId, archIndex, bestLapMs) {
    trackBtns.forEach((btn) => {
      const active = btn.dataset.track === trackId;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    trackRecordEl.textContent = `最佳单圈：${formatLapMs(bestLapMs)}`;

    const arch = KART_ARCHETYPES[archIndex] || KART_ARCHETYPES[0];
    kartNameEl.textContent = arch.name;
    kartTagEl.textContent = arch.tagline;
    dotBtns.forEach((b, i) => b.classList.toggle('active', i === archIndex));

    for (const key of ['topSpeed', 'accel', 'drift', 'handling']) {
      const val = arch.stats[key];
      statEls[key][0].style.width = `${val * 10}%`;
      statEls[key][1].textContent = String(val);
    }
  }

  function syncCountdown(t, rocketState) {
    // 3/2/1 严格依次点亮 1 -> 2 -> 3 盏红灯，GO 时三灯齐绿
    if (t < 1.0) {
      lamps[0].className = 'lamp red';
      lamps[1].className = 'lamp';
      lamps[2].className = 'lamp';
      countdownTextEl.textContent = '3';
      countdownTipEl.textContent = '等待 2 熄灭瞬间踩油门触发黄金火箭起步';
    } else if (t < 1.85) {
      lamps[0].className = 'lamp red';
      lamps[1].className = 'lamp red';
      lamps[2].className = 'lamp';
      countdownTextEl.textContent = '2';
      countdownTipEl.textContent = rocketState === 'fault' ? '⚠ 油门过早！快松开防冒烟失速' : '准备——2 结束瞬间按下油门！';
    } else if (t < 2.95) {
      lamps[0].className = 'lamp red';
      lamps[1].className = 'lamp red';
      lamps[2].className = 'lamp red';
      countdownTextEl.textContent = '1';
      countdownTipEl.textContent = rocketState === 'armed' ? '🔥 火箭起步窗口已锁定！' : '就是现在！按住油门！';
    } else {
      lamps[0].className = 'lamp green';
      lamps[1].className = 'lamp green';
      lamps[2].className = 'lamp green';
      countdownTextEl.textContent = 'GO!';
      countdownTipEl.textContent = '全速冲刺！';
    }
  }

  function syncRaceHud(dt, physics, track, itemSystem, bestRecordMs) {
    const karts = physics.karts;
    const p = karts[0];

    if (toastTimer > 0) {
      toastTimer = Math.max(0, toastTimer - dt);
      if (toastTimer === 0) hudToast.hidden = true;
    }

    // 圈数、实时计时与最佳单圈
    const lapDisplay = `${Math.min(3, p.completedLaps + 1)} / 3`;
    if (lapDisplay !== lastLapStr) {
      lastLapStr = lapDisplay;
      hudLapEl.textContent = lapDisplay;
    }
    hudTimeEl.textContent = formatLapMs(physics.getRaceElapsedMs());
    const showBest = p.bestLapMs > 0 && (!bestRecordMs || p.bestLapMs < bestRecordMs) ? p.bestLapMs : bestRecordMs;
    hudBestEl.textContent = `BEST ${formatLapMs(showBest)}`;

    // 道具轮盘与当前道具槽（采用定制矢量图标）
    const itemId = p.rouletteTimer > 0 ? p.roulettePreviewItem : p.heldItem;
    const itemKey = `${p.rouletteTimer > 0 ? 'r' : 's'}_${itemId || 'none'}`;
    if (itemKey !== lastItemKey) {
      lastItemKey = itemKey;
      const meta = itemId ? itemSystem.getItemMeta(itemId) : null;
      hudItemIcon.innerHTML = itemId && ITEM_SVGS[itemId] ? ITEM_SVGS[itemId] : '?';
      hudItemName.textContent = meta ? (p.rouletteTimer > 0 ? '抽取中' : meta.name) : '空槽';
      hudItemSlot.classList.toggle('rolling', p.rouletteTimer > 0);
      hudItemSlot.classList.toggle('ready', Boolean(p.heldItem && p.rouletteTimer <= 0));
    }

    // 速度表（u/s -> 街机表显 KM/H）与 240° 弧形进度条
    const kmh = Math.round(Math.max(0, p.forwardSpeed * 3.6));
    if (kmh !== lastSpeedInt) {
      lastSpeedInt = kmh;
      hudSpeedEl.textContent = String(kmh);
      const frac = clamp(kmh / 245, 0, 1);
      hudSpeedArc.style.strokeDashoffset = String((245 * (1 - frac)).toFixed(1));
    }

    // 左低右高三段漂移蓄力槽
    const driftFrac = p.isDrifting ? clamp(p.driftChargeSec / 3.2, 0, 1) : 0;
    hudDriftFill.style.width = `${(driftFrac * 100).toFixed(1)}%`;
    hudDriftLabel.textContent =
      p.driftTier === 3 ? 'ULTRA' : p.driftTier === 2 ? 'SUPER' : p.driftTier === 1 ? 'MINI' : 'DRIFT';

    // 动效名次徽章（变动时弹性放大）
    if (p.rank !== lastRankShown) {
      lastRankShown = p.rank;
      rankPopTimer = 0.28;
      hudRankEl.classList.add('pop');
      hudRankEl.dataset.rank = String(p.rank);
      hudRankNum.textContent = String(p.rank);
      hudRankSuf.textContent = RANK_SUFFIX[p.rank] || 'th';
    }
    if (rankPopTimer > 0) {
      rankPopTimer = Math.max(0, rankPopTimer - dt);
      if (rankPopTimer === 0) hudRankEl.classList.remove('pop');
    }

    // 闪电白闪与冲刺速度边缘光晕
    flashEl.style.opacity = String(itemSystem.getLightningFlashAlpha().toFixed(3));
    const speedGlow = p.boostTimer > 0 || p.starTimer > 0 ? 0.92 : clamp((kmh - 165) / 55, 0, 0.45);
    vignetteEl.style.opacity = String(speedGlow.toFixed(2));

    // 小地图实时重绘
    cacheMinimapTrack(track);
    minimapCtx.clearRect(0, 0, 160, 160);
    const isDark = htmlEl.dataset.theme === 'dark';
    minimapCtx.lineWidth = 7;
    minimapCtx.lineCap = 'round';
    minimapCtx.lineJoin = 'round';
    minimapCtx.strokeStyle = isDark ? 'rgba(232,236,243,0.22)' : 'rgba(43,42,36,0.22)';
    minimapCtx.beginPath();
    for (let i = 0; i < minimapPts.length; i++) {
      const [x, y] = minimapPts[i];
      if (i === 0) minimapCtx.moveTo(x, y);
      else minimapCtx.lineTo(x, y);
    }
    minimapCtx.closePath();
    minimapCtx.stroke();

    minimapCtx.lineWidth = 2.2;
    minimapCtx.strokeStyle = isDark ? '#8fe9ff' : '#39404b';
    minimapCtx.stroke();

    // 绘制 7 名对手与玩家高亮标记（直接使用预缓存十六进制色串，零每帧字符串拼接）
    for (let i = karts.length - 1; i >= 0; i--) {
      const k = karts[i];
      const mx = k.pos.x * minimapScale + minimapOffX;
      const my = k.pos.z * minimapScale + minimapOffY;
      const arch = KART_ARCHETYPES[k.archetypeIndex];
      const hex = k.liveryVariant === 1 ? arch.aiAlt.hex : arch.primary.hex;
      minimapCtx.beginPath();
      minimapCtx.arc(mx, my, k.isPlayer ? 5.6 : 3.6, 0, Math.PI * 2);
      minimapCtx.fillStyle = k.isPlayer ? '#e0433e' : hex;
      minimapCtx.fill();
      if (k.isPlayer) {
        minimapCtx.lineWidth = 2;
        minimapCtx.strokeStyle = '#ffffff';
        minimapCtx.stroke();
      }
    }
  }

  /** 弹出 8 人完赛彩带榜单（严格按完赛状态/用时/进度排序并分配唯一 1..8 名次，绝不重牌跳号） */
  function showFinishBoard(karts, score) {
    const sorted = [...karts].sort((a, b) => {
      if (a.finished !== b.finished) return a.finished ? -1 : 1;
      if (a.finished && b.finished) return a.finishTimeMs - b.finishTimeMs;
      return b.raceProgress - a.raceProgress;
    });
    const playerIdx = sorted.findIndex((k) => k.isPlayer);
    const playerRank = playerIdx >= 0 ? playerIdx + 1 : 1;
    finishHeadlineEl.textContent = `第 ${playerRank} 名冲线！`;
    finishScoreEl.textContent = `综合得分 ${score}`;
    finishTableEl.innerHTML = '';

    for (let idx = 0; idx < sorted.length; idx++) {
      const k = sorted[idx];
      const displayRank = idx + 1;
      const li = document.createElement('li');
      li.className = `finish-row${k.isPlayer ? ' player' : ''}`;
      const medal = displayRank === 1 ? '🥇' : displayRank === 2 ? '🥈' : displayRank === 3 ? '🥉' : `#${displayRank}`;
      const pct = Math.min(99, Math.max(1, Math.round((Math.max(0, k.raceProgress) / 3) * 100)));
      const timeLabel = k.finished ? formatLapMs(k.finishTimeMs) : `竞速中 · ${pct}%`;
      li.innerHTML = `<span class="finish-pos">${medal}</span><span>${k.name}</span><span class="finish-time">${timeLabel}</span>`;
      finishTableEl.appendChild(li);
    }
    setMode('podium');
  }

  function dispose() {
    canvasWrap.removeEventListener('pointerdown', onCanvasDown);
    canvasWrap.removeEventListener('pointermove', onCanvasMove);
    canvasWrap.removeEventListener('pointerup', onCanvasUp);
    canvasWrap.removeEventListener('pointercancel', onCanvasUp);
  }

  return {
    touchState,
    setMode,
    setPausedUI,
    setThemeUI,
    setAudioUI,
    syncGarage,
    syncCountdown,
    syncRaceHud,
    showToast,
    clearToast,
    showFinishBoard,
    dispose,
  };
}
