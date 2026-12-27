/**
 * 精密光学 HUD 控制器：DOM 脏值缓存、按钮事件隔离与窄屏双向一致触控滑动映射。
 */

import {
  ARENA_HALF_W,
  CAPSULE_TYPES,
  PULSE_COOLDOWN,
} from './constants.js';

const BUFF_KEYS = [
  { key: 'wide', cfg: CAPSULE_TYPES.WIDE },
  { key: 'magnet', cfg: CAPSULE_TYPES.MAGNET },
  { key: 'laser', cfg: CAPSULE_TYPES.LASER },
  { key: 'pierce', cfg: CAPSULE_TYPES.PIERCE },
  { key: 'slow', cfg: CAPSULE_TYPES.SLOW },
];

export function createHudController(callbacks) {
  const el = {
    titleBanner: document.getElementById('titleBanner'),
    score: document.getElementById('hudScore'),
    combo: document.getElementById('hudCombo'),
    progress: document.getElementById('hudProgress'),
    best: document.getElementById('hudBest'),
    waveNum: document.getElementById('hudWaveNum'),
    waveName: document.getElementById('hudWaveName'),
    bossWrap: document.getElementById('bossBarWrap'),
    bossTitle: document.getElementById('bossTitle'),
    bossHpText: document.getElementById('bossHpText'),
    bossCoreFill: document.getElementById('bossCoreFill'),
    bossBlades: [
      document.getElementById('bossBlade0'),
      document.getElementById('bossBlade1'),
      document.getElementById('bossBlade2'),
      document.getElementById('bossBlade3'),
    ],
    lives: Array.from(document.querySelectorAll('#livesRow .life-diamond')),
    buffList: document.getElementById('buffList'),
    pulseStatus: document.getElementById('pulseStatus'),
    pulseFill: document.getElementById('pulseFill'),
    waveToast: document.getElementById('waveToast'),
    waveToastTitle: document.getElementById('waveToastTitle'),
    waveToastSub: document.getElementById('waveToastSub'),
    pauseBadge: document.getElementById('pauseBadge'),
    resultModal: document.getElementById('resultModal'),
    resScore: document.getElementById('resScore'),
    resWave: document.getElementById('resWave'),
    resCombo: document.getElementById('resCombo'),
    resBosses: document.getElementById('resBosses'),
    resRecord: document.getElementById('resRecord'),
    btnMute: document.getElementById('btnMute'),
    btnPause: document.getElementById('btnPause'),
    btnRestart: document.getElementById('btnRestart'),
    btnResume: document.getElementById('btnResume'),
    btnPlayAgain: document.getElementById('btnPlayAgain'),
    touchSlideTrack: document.getElementById('touchSlideTrack'),
    touchThumb: document.getElementById('touchThumb'),
    btnTouchAction: document.getElementById('btnTouchAction'),
  };

  // 预创建 5 行可复用胶囊倒计时条目 DOM（零热循环 DOM 创建）
  const buffRows = [];
  for (let i = 0; i < BUFF_KEYS.length; i += 1) {
    const item = BUFF_KEYS[i];
    const row = document.createElement('div');
    row.className = 'buff-item hidden';
    const top = document.createElement('div');
    top.className = 'buff-row-top';
    const nameSpan = document.createElement('span');
    nameSpan.textContent = item.cfg.label;
    nameSpan.style.color = item.cfg.color;
    const timeSpan = document.createElement('span');
    timeSpan.style.color = '#e2e8f0';
    top.append(nameSpan, timeSpan);
    const track = document.createElement('div');
    track.className = 'buff-track';
    const fill = document.createElement('div');
    fill.className = 'buff-fill';
    fill.style.background = item.cfg.color;
    track.appendChild(fill);
    row.append(top, track);
    el.buffList.appendChild(row);
    buffRows.push({ key: item.key, maxDur: item.cfg.duration, row, timeSpan, fill });
  }

  // 所有 HUD 交互按钮阻止冒泡，防止误触发画布发球或能量猛击（R6.1）
  const stopEvt = (e) => e.stopPropagation();
  const bindBtn = (node, handler) => {
    if (!node) return;
    node.addEventListener('pointerdown', stopEvt);
    node.addEventListener('click', (e) => {
      e.stopPropagation();
      handler();
    });
  };

  bindBtn(el.btnMute, () => callbacks.onToggleMute?.());
  bindBtn(el.btnPause, () => callbacks.onTogglePause?.());
  bindBtn(el.btnRestart, () => callbacks.onRestart?.());
  bindBtn(el.btnResume, () => callbacks.onTogglePause?.());
  bindBtn(el.btnPlayAgain, () => callbacks.onRestart?.());
  bindBtn(el.btnTouchAction, () => callbacks.onAction?.());

  // 窄屏底部高精度触控滑动槽（按实时 maxPadX 双向一致映射，滑块百分比钳位至 12%-88% 零跳变）
  let touchPointerId = null;
  let lastMaxPadX = ARENA_HALF_W - 1.6;
  function setThumbPercent(ratio01) {
    const clampedPct = 12 + Math.max(0, Math.min(1, ratio01)) * 76;
    el.touchThumb.style.left = `${clampedPct.toFixed(1)}%`;
  }
  function updateTouchTrack(clientX) {
    const rect = el.touchSlideTrack.getBoundingClientRect();
    if (rect.width <= 1) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const normX = (ratio - 0.5) * 2;
    setThumbPercent(ratio);
    callbacks.onTouchSlide?.(normX * lastMaxPadX);
  }

  const onSlideDown = (e) => {
    e.stopPropagation();
    touchPointerId = e.pointerId;
    el.touchSlideTrack.setPointerCapture?.(e.pointerId);
    updateTouchTrack(e.clientX);
  };
  const onSlideMove = (e) => {
    if (touchPointerId !== e.pointerId) return;
    e.stopPropagation();
    updateTouchTrack(e.clientX);
  };
  const onSlideUp = (e) => {
    if (touchPointerId !== e.pointerId) return;
    e.stopPropagation();
    touchPointerId = null;
  };
  el.touchSlideTrack.addEventListener('pointerdown', onSlideDown);
  el.touchSlideTrack.addEventListener('pointermove', onSlideMove);
  el.touchSlideTrack.addEventListener('pointerup', onSlideUp);
  el.touchSlideTrack.addEventListener('pointercancel', onSlideUp);

  let toastTimer = 0;
  const cache = {
    score: -1,
    comboMult: -1,
    lives: -1,
    wave: -1,
    waveName: '',
    bricksText: '',
    best: -1,
    phase: '',
    paused: false,
    muted: false,
    bossVisible: false,
  };

  function showWaveToast(wave, name, gainedLife) {
    const wNum = String(wave).padStart(2, '0');
    el.waveToastTitle.textContent = `WAVE ${wNum} · ${name}`;
    el.waveToastSub.textContent = gainedLife ? '+1 SHIELD RESTORED' : 'STAR CHART ENGAGED';
    el.waveToast.classList.remove('hidden');
    toastTimer = 2.1;
  }

  function clearToast() {
    toastTimer = 0;
    el.waveToast.classList.add('hidden');
  }

  function setMuted(muted) {
    if (cache.muted === muted) return;
    cache.muted = muted;
    el.btnMute.textContent = muted ? '🔇' : '🔊';
  }

  function setPaused(paused, hideOverlay = false) {
    cache.paused = paused;
    el.btnPause.textContent = paused ? '▶' : '❚❚';
    el.pauseBadge.classList.toggle('hidden', !paused || hideOverlay);
  }

  function sync(world, bestScore, dt = 0) {
    if (toastTimer > 0) {
      toastTimer = Math.max(0, toastTimer - dt);
      if (toastTimer === 0) el.waveToast.classList.add('hidden');
    }

    // 标题开屏铭牌：一旦进入 playing / gameover 立即淡出隐藏
    const showTitle = world.phase === 'title';
    el.titleBanner.classList.toggle('hidden', !showTitle);

    if (cache.score !== world.score) {
      cache.score = world.score;
      el.score.textContent = String(Math.floor(world.score)).padStart(6, '0');
    }

    if (cache.comboMult !== world.comboMult) {
      cache.comboMult = world.comboMult;
      el.combo.textContent = `x${world.comboMult}`;
      el.combo.classList.toggle('hot', world.comboMult >= 4);
    }

    const cleared = Math.max(0, world.waveBricksTotal - world.waveBricksAlive);
    const progText = `BRICKS ${String(cleared).padStart(2, '0')}/${String(world.waveBricksTotal).padStart(2, '0')}`;
    if (cache.bricksText !== progText) {
      cache.bricksText = progText;
      el.progress.textContent = progText;
    }

    const displayBest = Math.max(bestScore, world.score);
    if (cache.best !== displayBest) {
      cache.best = displayBest;
      el.best.textContent = `BEST ${displayBest}`;
    }

    if (cache.wave !== world.wave || cache.waveName !== world.waveName) {
      cache.wave = world.wave;
      cache.waveName = world.waveName;
      el.waveNum.textContent = `WAVE ${String(world.wave).padStart(2, '0')}`;
      el.waveName.textContent = world.waveName;
    }

    if (cache.lives !== world.lives) {
      cache.lives = world.lives;
      for (let i = 0; i < el.lives.length; i += 1) {
        el.lives[i].classList.toggle('filled', i < world.lives);
      }
    }

    // Boss 双层光学血条（外层 4 段青色护盾 + 内层金红核心）
    const boss = world.boss;
    const bossVis = Boolean(boss && boss.active);
    if (cache.bossVisible !== bossVis) {
      cache.bossVisible = bossVis;
      el.bossWrap.classList.toggle('hidden', !bossVis);
    }
    if (bossVis) {
      el.bossTitle.textContent = boss.tier >= 2 ? 'DUAL SENTINEL MK-II' : 'PRISM SENTINEL MK-I';
      el.bossHpText.textContent = `${boss.coreHp} / ${boss.coreMaxHp}`;
      el.bossCoreFill.style.width = `${Math.max(0, Math.min(100, (boss.coreHp / Math.max(1, boss.coreMaxHp)) * 100)).toFixed(1)}%`;
      for (let i = 0; i < 4; i += 1) {
        const bl = boss.blades[i];
        const pct = bl ? Math.max(0, Math.min(100, (bl.hp / Math.max(1, bl.maxHp)) * 100)) : 0;
        el.bossBlades[i].style.width = `${pct.toFixed(1)}%`;
      }
    }

    // 左下生效胶囊倒计时条
    for (let i = 0; i < buffRows.length; i += 1) {
      const r = buffRows[i];
      const rem = world.buffs[r.key] || 0;
      if (rem > 0.02) {
        r.row.classList.remove('hidden');
        r.timeSpan.textContent = `${rem.toFixed(1)}s`;
        r.fill.style.width = `${Math.max(0, Math.min(100, (rem / r.maxDur) * 100)).toFixed(1)}%`;
      } else {
        r.row.classList.add('hidden');
      }
    }

    // 左低右高能量猛击充能进度
    const cdRatio = 1.0 - Math.max(0, Math.min(1, world.paddle.pulseCooldown / PULSE_COOLDOWN));
    el.pulseFill.style.width = `${(cdRatio * 100).toFixed(1)}%`;
    const isReady = cdRatio >= 0.995;
    el.pulseStatus.textContent = isReady ? 'READY' : `${world.paddle.pulseCooldown.toFixed(1)}s`;
    el.pulseStatus.classList.toggle('ready', isReady);

    // 同步触控滑块位置与动作键文案（使用与拖拽相同的 maxPadX 区间防松手跳变）
    lastMaxPadX = Math.max(1.0, ARENA_HALF_W - world.paddle.halfWidth);
    const padRatio = Math.max(0, Math.min(1, (world.paddle.x / lastMaxPadX) * 0.5 + 0.5));
    if (touchPointerId === null) {
      setThumbPercent(padRatio);
    }
    const hasAttached = world.balls.some((b) => b.active && b.attached);
    el.btnTouchAction.textContent = hasAttached ? '发 球' : (isReady ? '能量猛击' : '充能中');

    // 局末战报结算浮卡
    if (cache.phase !== world.phase) {
      cache.phase = world.phase;
      const isOver = world.phase === 'gameover';
      el.resultModal.classList.toggle('hidden', !isOver);
      if (isOver) {
        el.resScore.textContent = String(world.score);
        el.resWave.textContent = `WAVE ${String(world.wave).padStart(2, '0')}`;
        el.resCombo.textContent = `x${world.maxCombo}`;
        el.resBosses.textContent = String(world.bossesDefeated);
        el.resRecord.textContent = `BEST SCORE · ${Math.max(bestScore, world.score)}`;
      }
    }
  }

  function dispose() {
    el.touchSlideTrack.removeEventListener('pointerdown', onSlideDown);
    el.touchSlideTrack.removeEventListener('pointermove', onSlideMove);
    el.touchSlideTrack.removeEventListener('pointerup', onSlideUp);
    el.touchSlideTrack.removeEventListener('pointercancel', onSlideUp);
  }

  return {
    sync,
    showWaveToast,
    clearToast,
    setMuted,
    setPaused,
    dispose,
  };
}
