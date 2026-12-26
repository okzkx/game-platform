/**
 * L3 温暖海风明信片 HUD 交互与脏检查同步层
 * 职责边界：集中缓存全部 DOM 节点并按脏值更新，所有交互控件均挂 data-hud-interactive 与自由轨道拖拽严格互斥。
 */

export function createPostcardHud(callbacks) {
  const el = {
    score: document.getElementById('hud-score'),
    combo: document.getElementById('hud-combo'),
    fishSlots: Array.from(document.querySelectorAll('#hud-fish-slots .fish-slot')),
    pouchText: document.getElementById('hud-pouch-text'),
    dist: document.getElementById('hud-dist'),
    eventBanner: document.getElementById('hud-event'),
    speed: document.getElementById('hud-speed'),
    btnAutopilot: document.getElementById('btn-autopilot'),
    autopilotLabel: document.getElementById('autopilot-label'),
    camBtns: Array.from(document.querySelectorAll('[data-cam]')),
    moodBtns: Array.from(document.querySelectorAll('[data-mood]')),
    btnBell: document.getElementById('btn-bell'),
    btnAudio: document.getElementById('btn-audio'),
    btnPause: document.getElementById('btn-pause'),
    btnReset: document.getElementById('btn-reset'),
    pausePill: document.getElementById('hud-pause-pill'),
    btnResume: document.getElementById('btn-resume'),
    touchKeys: Array.from(document.querySelectorAll('#hud-touch-pad .touch-key')),
  };

  const touchState = { left: false, right: false, brake: false, catchFish: false };
  const last = {
    score: -1,
    combo: -1,
    pouchMask: -1,
    distM: -1,
    fishCaught: -1,
    speedKmh: -1,
    autopilot: null,
  };

  let bannerTimer = 0;

  // 绑定按钮交互（所有事件均位于 data-hud-interactive 容器内，不穿透至 Orbit 控制器）
  el.btnAutopilot?.addEventListener('click', () => callbacks.onToggleAutopilot?.());
  el.btnBell?.addEventListener('click', () => callbacks.onBell?.());
  el.btnAudio?.addEventListener('click', () => callbacks.onToggleAudio?.());
  el.btnPause?.addEventListener('click', () => callbacks.onTogglePause?.());
  el.btnResume?.addEventListener('click', () => callbacks.onTogglePause?.());
  el.btnReset?.addEventListener('click', () => callbacks.onReset?.());

  for (const btn of el.camBtns) {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-cam') || 0);
      callbacks.onSelectCamera?.(idx);
    });
  }
  for (const btn of el.moodBtns) {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-mood') || 2);
      callbacks.onSelectMood?.(idx);
    });
  }

  for (const tk of el.touchKeys) {
    const act = tk.getAttribute('data-act');
    const setDown = (down, e) => {
      e.preventDefault();
      if (act === 'bell') {
        if (down) callbacks.onBell?.();
        return;
      }
      if (act === 'catch') {
        touchState.catchFish = down;
        if (down) callbacks.onCatch?.();
      } else if (act === 'left') {
        touchState.left = down;
      } else if (act === 'right') {
        touchState.right = down;
      } else if (act === 'brake') {
        touchState.brake = down;
      }
      tk.classList.toggle('active', down);
    };
    tk.addEventListener('pointerdown', (e) => setDown(true, e));
    tk.addEventListener('pointerup', (e) => setDown(false, e));
    tk.addEventListener('pointercancel', (e) => setDown(false, e));
    tk.addEventListener('pointerleave', (e) => setDown(false, e));
  }

  function setThemeUI(theme) {
    document.documentElement.setAttribute('data-theme', theme || 'light');
  }

  function setCameraUI(camIdx) {
    for (const btn of el.camBtns) {
      const active = Number(btn.getAttribute('data-cam')) === camIdx;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    }
  }

  function setMoodUI(moodIdx) {
    for (const btn of el.moodBtns) {
      const active = Number(btn.getAttribute('data-mood')) === moodIdx;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    }
  }

  function setAudioUI(muted) {
    if (el.btnAudio) el.btnAudio.textContent = muted ? '🔇' : '🔊';
  }

  function setPausedUI(paused) {
    if (el.pausePill) el.pausePill.hidden = !paused;
    if (el.btnPause) el.btnPause.textContent = paused ? '▶' : '⏸';
  }

  function showEventBanner(text, variant = 'teal', durationSec = 2.6) {
    if (!el.eventBanner) return;
    el.eventBanner.textContent = text;
    el.eventBanner.className = `event-banner${variant === 'gold' ? ' gold' : variant === 'warn' ? ' warn' : ''}`;
    el.eventBanner.hidden = false;
    bannerTimer = durationSec;
  }

  function clearEventBanner() {
    bannerTimer = 0;
    if (el.eventBanner) el.eventBanner.hidden = true;
  }

  function sync(dt, state) {
    if (bannerTimer > 0 && dt > 0) {
      bannerTimer = Math.max(0, bannerTimer - dt);
      if (bannerTimer === 0 && el.eventBanner) el.eventBanner.hidden = true;
    }

    if (state.score !== last.score) {
      last.score = state.score;
      if (el.score) el.score.textContent = String(state.score);
    }

    if (state.combo !== last.combo) {
      last.combo = state.combo;
      if (el.combo) {
        el.combo.hidden = state.combo < 2;
        el.combo.textContent = `×${state.combo}`;
      }
    }

    const pouchMask =
      (state.pouchFishCount << 3) |
      (state.pouchFishGolden[0] ? 1 : 0) |
      (state.pouchFishGolden[1] ? 2 : 0) |
      (state.pouchFishGolden[2] ? 4 : 0);
    if (pouchMask !== last.pouchMask) {
      last.pouchMask = pouchMask;
      for (let i = 0; i < el.fishSlots.length; i++) {
        const filled = i < state.pouchFishCount;
        const golden = filled && state.pouchFishGolden[i];
        el.fishSlots[i].classList.toggle('filled', filled && !golden);
        el.fishSlots[i].classList.toggle('golden', golden);
      }
      if (el.pouchText) el.pouchText.textContent = `${Math.min(3, state.pouchFishCount)}/3`;
    }

    const distM = Math.floor(state.worldDist);
    if (distM !== last.distM || state.totalFishCaught !== last.fishCaught) {
      last.distM = distM;
      last.fishCaught = state.totalFishCaught;
      if (el.dist) el.dist.textContent = `${distM} m · 捕鱼 ${state.totalFishCaught}`;
    }

    const spd = Math.round(state.speedKmh);
    if (spd !== last.speedKmh) {
      last.speedKmh = spd;
      if (el.speed) el.speed.textContent = String(spd);
    }

    if (state.autopilot !== last.autopilot) {
      last.autopilot = state.autopilot;
      el.btnAutopilot?.classList.toggle('active', state.autopilot);
      if (el.autopilotLabel) el.autopilotLabel.textContent = state.autopilot ? '演示巡航' : '手动骑行';
    }
  }

  function dispose() {
    touchState.left = false;
    touchState.right = false;
    touchState.brake = false;
    touchState.catchFish = false;
  }

  return {
    touchState,
    setThemeUI,
    setCameraUI,
    setMoodUI,
    setAudioUI,
    setPausedUI,
    showEventBanner,
    clearEventBanner,
    sync,
    dispose,
  };
}
