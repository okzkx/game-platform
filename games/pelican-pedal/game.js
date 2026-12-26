/**
 * L4 鹈鹕海岸骑行大冒险（Pelican Pedal）完整主编排入口
 * 职责边界：组装 L0–L3 全部模块、固定 1/120s 子步推进、暂停态实时刷帧、存档版本与宿主主题保护、GP_GAME_SDK v1 全闭环与完整显存释放。
 */
import { FIXED_DT } from './src/mathKinematics.js';
import { createOrbitController } from './src/orbitController.js';
import { createStageAndPost } from './src/stageAndPost.js';
import { createBicycleRig } from './src/bicycleRig.js';
import { createPelicanRig } from './src/pelicanRig.js';
import { createCoastWorld } from './src/coastWorld.js';
import { createGameplayDirector } from './src/gameplayDirector.js';
import { createPostcardHud } from './src/postcardHud.js';
import { createAudioEngine } from './src/audioEngine.js';
import { installAutotestHook } from './src/autotestHook.js';

const STORAGE_KEY = 'gp_pelican_pedal_v2';
const SAVE_VERSION = 2;

const sdk = typeof window !== 'undefined' ? window.GamePlatform : null;
const container = document.getElementById('canvas-wrap');

let dirtyRender = true;
const orbitCtrl = createOrbitController(container, () => {
  dirtyRender = true;
});
const stage = createStageAndPost(container, orbitCtrl);
const bicycle = createBicycleRig();
const pelican = createPelicanRig();
const coast = createCoastWorld(stage.renderer.capabilities.getMaxAnisotropy());
const director = createGameplayDirector();
const audio = createAudioEngine();

bicycle.tiltGroup.add(pelican.root);
stage.scene.add(coast.group);
stage.scene.add(bicycle.root);
pelican.resetPose(bicycle.tiltGroup);

/** 按宿主主题映射默认时段：深色→星河夜骑(0)、暖米→黄金落日(2)、浅色→黄金落日高光(2) */
function defaultMoodForTheme(theme) {
  if (theme === 'dark') return 0;
  return 2;
}

let hostTheme = sdk?.getTheme?.() || 'light';
let camMode = 0;
let moodIdx = defaultMoodForTheme(hostTheme);
let userPaused = false;
let hostPaused = Boolean(sdk?.isPaused?.());
let localMuted = false;
let hostMuted = Boolean(sdk?.isMuted?.());
let hostVolume = typeof sdk?.getRawVolume === 'function' ? sdk.getRawVolume() : 0.75;

let bestScore = 0;
let bestDistM = 0;
let lifetimeFish = 0;
let sessionFishAdded = 0;
let lastSavedRaw = null;
let lastSubmittedScore = 0;
let saveDebounce = 0;
let scoreSubmitCooldown = 0;
let telemetryAccum = 0;
let telemetryFrames = 0;
let snapCamNext = true;

function isPausedNow() {
  return userPaused || hostPaused;
}

function syncAudioBus() {
  const effectiveMuted = localMuted || hostMuted;
  audio.setAudioState({ muted: effectiveMuted, volume: hostVolume });
  hud.setAudioUI(effectiveMuted);
}

function buildSavePayload() {
  const st = director.state;
  bestScore = Math.max(bestScore, st.score);
  bestDistM = Math.max(bestDistM, Math.floor(st.worldDist));
  return {
    v: SAVE_VERSION,
    bestScore,
    bestDistM,
    totalFish: lifetimeFish,
    moodIdx,
    savedTheme: hostTheme,
    localMuted,
  };
}

function flushSaveState() {
  if (saveDebounce) {
    window.clearTimeout(saveDebounce);
    saveDebounce = 0;
  }
  const payload = buildSavePayload();
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // 隐私模式安全忽略
  }
  sdk?.saveState?.(payload)?.catch?.(() => {});
}

function scheduleSaveState() {
  if (saveDebounce) window.clearTimeout(saveDebounce);
  saveDebounce = window.setTimeout(flushSaveState, 600);
}

/** 带版本与宿主主题保护的存档恢复，避免浅色主题存档在深色宿主下刺眼覆盖星河夜骑 */
function hydrateSavedState(raw) {
  if (!raw || typeof raw !== 'object') return;
  lastSavedRaw = raw;
  if (Number(raw.bestScore) > bestScore) bestScore = Number(raw.bestScore);
  if (Number(raw.bestDistM) > bestDistM) bestDistM = Number(raw.bestDistM);
  if (Number(raw.totalFish) >= 0) {
    lifetimeFish = Math.max(lifetimeFish, Number(raw.totalFish) + sessionFishAdded);
  }
  if (typeof raw.localMuted === 'boolean') localMuted = raw.localMuted;

  const sameTheme = raw.v === SAVE_VERSION && raw.savedTheme === hostTheme;
  if (sameTheme && Number.isInteger(raw.moodIdx) && raw.moodIdx >= 0 && raw.moodIdx <= 3) {
    moodIdx = raw.moodIdx;
  }
}

function submitScoreIfImproved(force = false) {
  const st = director.state;
  if (st.score <= 0) return;
  if (!force && (st.score <= lastSubmittedScore || scoreSubmitCooldown > 0)) return;
  lastSubmittedScore = st.score;
  scoreSubmitCooldown = 4.0;
  sdk?.submitScore?.(st.score, '海岸捕鱼与文明骑行', {
    distanceM: Math.floor(st.worldDist),
    fishCaught: st.totalFishCaught,
    politeStops: st.politeStops,
  })?.catch?.(() => {});
}

function renderNow(dt, snap = false) {
  const st = director.state;
  const shouldSnap = snap || snapCamNext;
  // 先更新相机四元数与投影矩阵，保证暂停态切机位时路灯光晕与金星公告板朝向严格对齐当前镜头
  stage.updateCamera(dt, camMode, st.laneX, Math.min(1, st.speed / 9.5), shouldSnap);
  snapCamNext = false;
  bicycle.sync(st, stage.curMood.lampEmissive);
  const rimStr = camMode === 2 ? 1.18 : stage.curMood.nightFactor > 0.5 ? 0.62 : moodIdx === 3 ? 0.16 : 0.48;
  pelican.syncVisuals(st, bicycle, stage.curMood.rimColor, rimStr);
  const nearestLamps = coast.sync(st, stage.curMood, stage.camera);
  stage.updateDynamicLights(st.laneX, st.yawY, nearestLamps);
  hud.sync(dt, st);
  stage.renderFrame(dt, st.elapsed, shouldSnap);
}

const hud = createPostcardHud({
  onToggleAutopilot() {
    audio.unlock();
    director.setAutopilot(!director.state.autopilot);
    hud.showEventBanner(director.state.autopilot ? '🚴 已开启演示自动巡航' : '🎮 已切换手动骑行', 'teal', 1.8);
    if (isPausedNow()) dirtyRender = true;
  },
  onSelectCamera(idx) {
    audio.unlock();
    camMode = idx;
    hud.setCameraUI(camMode);
    if (isPausedNow()) {
      snapCamNext = true;
      dirtyRender = true;
    }
  },
  onSelectMood(idx) {
    audio.unlock();
    moodIdx = idx;
    stage.setMoodTarget(moodIdx, isPausedNow());
    hud.setMoodUI(moodIdx);
    scheduleSaveState();
    if (isPausedNow()) dirtyRender = true;
  },
  onBell() {
    audio.unlock();
    director.triggerBell();
  },
  onCatch() {
    audio.unlock();
    director.triggerBeakCatch();
  },
  onToggleAudio() {
    audio.unlock();
    localMuted = !localMuted;
    syncAudioBus();
    scheduleSaveState();
  },
  onTogglePause() {
    audio.unlock();
    userPaused = !userPaused;
    hud.setPausedUI(userPaused);
    if (isPausedNow()) {
      audio.suspend();
      dirtyRender = true;
    } else {
      lastNow = performance.now();
      audio.resume();
    }
  },
  onReset() {
    audio.unlock();
    submitScoreIfImproved(true);
    userPaused = false;
    hud.setPausedUI(false);
    lastNow = performance.now();
    if (!hostPaused) audio.resume();
    director.resetRun(true);
    pelican.resetPose(bicycle.tiltGroup);
    hud.clearEventBanner();
    snapCamNext = true;
    dirtyRender = true;
    flushSaveState();
  },
});

// 1. 恢复本地缓存与平台存档并执行启动一次性 PSO 预热
try {
  const cached = localStorage.getItem(STORAGE_KEY);
  if (cached) hydrateSavedState(JSON.parse(cached));
} catch {
  // 忽略解析异常
}
hud.setThemeUI(hostTheme);
hud.setCameraUI(camMode);
hud.setMoodUI(moodIdx);
hud.setPausedUI(userPaused);
syncAudioBus();
stage.setMoodTarget(moodIdx, true);

// 开屏先推进一小段让围巾呈迎风舒展高光态，首帧即海岸黄金骑行
for (let i = 0; i < 40; i++) {
  director.stepFixed(FIXED_DT, { throttle: 0.72, brake: 0, steer: 0, catchFish: false }, false);
  pelican.stepFixedPhysics(FIXED_DT, director.state, bicycle.tiltGroup);
}
stage.warmupPipeline([bicycle.root, ...coast.warmupObjects]);
renderNow(0.016, true);

sdk?.ready?.({ title: '鹈鹕海岸骑行大冒险', version: '1.0.0' });
sdk?.loadState?.()?.then?.((saved) => {
  if (!saved) return;
  hydrateSavedState(saved);
  stage.setMoodTarget(moodIdx, isPausedNow());
  hud.setMoodUI(moodIdx);
  syncAudioBus();
  if (isPausedNow()) dirtyRender = true;
})?.catch?.(() => {});

// 2. GP_GAME_SDK v1 全生命周期钩子（放行 F11）
const sdkUnsubs = [];
if (sdk) {
  sdkUnsubs.push(
    sdk.onPause(() => {
      hostPaused = true;
      keys.clear();
      audio.suspend();
      submitScoreIfImproved(true);
      flushSaveState();
    }),
  );
  sdkUnsubs.push(
    sdk.onResume(() => {
      hostPaused = false;
      lastNow = performance.now();
      if (!userPaused) audio.resume();
    }),
  );
  sdkUnsubs.push(
    sdk.onRestart(() => {
      userPaused = false;
      hud.setPausedUI(false);
      director.resetRun(true);
      pelican.resetPose(bicycle.tiltGroup);
      hud.clearEventBanner();
      snapCamNext = true;
      dirtyRender = true;
    }),
  );
  sdkUnsubs.push(
    sdk.onAudioChange(({ muted, rawVolume, volume }) => {
      hostMuted = Boolean(muted);
      const nextVol = typeof rawVolume === 'number' ? rawVolume : volume;
      if (typeof nextVol === 'number') hostVolume = nextVol;
      syncAudioBus();
    }),
  );
  sdkUnsubs.push(
    sdk.onThemeChange((nextTheme) => {
      hostTheme = nextTheme || 'light';
      hud.setThemeUI(hostTheme);
      const savedMatchesTheme =
        lastSavedRaw?.v === SAVE_VERSION &&
        lastSavedRaw.savedTheme === hostTheme &&
        Number.isInteger(lastSavedRaw.moodIdx) &&
        lastSavedRaw.moodIdx >= 0 &&
        lastSavedRaw.moodIdx <= 3;
      moodIdx = savedMatchesTheme ? lastSavedRaw.moodIdx : defaultMoodForTheme(hostTheme);
      stage.setMoodTarget(moodIdx, isPausedNow());
      hud.setMoodUI(moodIdx);
      if (isPausedNow()) dirtyRender = true;
    }),
  );
}

// 3. 键盘与窗口事件（严格放行 F11 给平台沉浸全屏）
const keys = new Set();
const PREVENT_CODES = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
const onKeyDown = (e) => {
  if (e.key === 'F11') return;
  if (PREVENT_CODES.has(e.code)) e.preventDefault();
  audio.unlock();
  keys.add(e.code);

  if (e.code === 'KeyC') {
    camMode = (camMode + 1) % 4;
    hud.setCameraUI(camMode);
    if (isPausedNow()) {
      snapCamNext = true;
      dirtyRender = true;
    }
  } else if (e.code === 'KeyB') {
    director.triggerBell();
  } else if (e.code === 'Space') {
    director.triggerBeakCatch();
  } else if (e.code === 'KeyP' || e.code === 'Escape') {
    userPaused = !userPaused;
    if (userPaused) keys.clear();
    hud.setPausedUI(userPaused);
    if (isPausedNow()) {
      audio.suspend();
      dirtyRender = true;
    } else {
      lastNow = performance.now();
      audio.resume();
    }
  } else if (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3' || e.code === 'Digit4') {
    moodIdx = Number(e.code.slice(5)) - 1;
    stage.setMoodTarget(moodIdx, isPausedNow());
    hud.setMoodUI(moodIdx);
    scheduleSaveState();
    if (isPausedNow()) dirtyRender = true;
  }
};
const onKeyUp = (e) => keys.delete(e.code);
const onBlur = () => keys.clear();
const onResize = () => {
  stage.resize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
  dirtyRender = true;
};

window.addEventListener('keydown', onKeyDown);
window.addEventListener('keyup', onKeyUp);
window.addEventListener('blur', onBlur);
window.addEventListener('resize', onResize);

// 4. 仅当 ?autotest=1 时挂载隔离的 8 视角验图挂钩
if (new URLSearchParams(location.search).get('autotest') === '1') {
  installAutotestHook({
    director,
    pelican,
    bicycle,
    stage,
    hud,
    orbitCtrl,
    renderNow,
    setRuntime(opts) {
      if (typeof opts.camMode === 'number') {
        camMode = opts.camMode;
        hud.setCameraUI(camMode);
      }
      if (typeof opts.moodIdx === 'number') {
        moodIdx = opts.moodIdx;
        stage.setMoodTarget(moodIdx, true);
        hud.setMoodUI(moodIdx);
      }
      if (typeof opts.paused === 'boolean') {
        userPaused = opts.paused;
        hud.setPausedUI(opts.hidePausePill ? false : userPaused);
      }
      if (opts.theme) {
        hostTheme = opts.theme;
        hud.setThemeUI(hostTheme);
      }
      snapCamNext = true;
    },
  });
}

const input = { throttle: 0, brake: 0, steer: 0, catchFish: false };
let acc = 0;
let lastNow = performance.now();
let rafId = 0;

function tick(now) {
  rafId = window.requestAnimationFrame(tick);
  const dt = Math.min(0.033, Math.max(0.001, (now - lastNow) / 1000));
  lastNow = now;

  // 暂停定格期间依然响应 4 机位、4 时段、Orbit 拖拽缩放与主题切变，立即重绘单帧
  if (isPausedNow()) {
    if (dirtyRender) {
      dirtyRender = false;
      stage.updateMood(1, true);
      renderNow(0, true);
    }
    return;
  }

  telemetryAccum += dt;
  telemetryFrames += 1;
  if (telemetryAccum >= 0.8) {
    const fps = Math.round(telemetryFrames / telemetryAccum);
    const frameMs = Math.round((telemetryAccum * 1000 / Math.max(1, telemetryFrames)) * 10) / 10;
    sdk?.reportTelemetry?.({ fps, frameMs, drawCalls: stage.renderer.info.render.calls });
    telemetryAccum = 0;
    telemetryFrames = 0;
  }
  if (scoreSubmitCooldown > 0) scoreSubmitCooldown = Math.max(0, scoreSubmitCooldown - dt);

  const ts = hud.touchState;
  input.throttle = keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0;
  input.brake = keys.has('KeyS') || keys.has('ArrowDown') || ts.brake ? 1 : 0;
  input.steer =
    (keys.has('KeyD') || keys.has('ArrowRight') || ts.right ? 1 : 0) -
    (keys.has('KeyA') || keys.has('ArrowLeft') || ts.left ? 1 : 0);
  input.catchFish = keys.has('Space') || ts.catchFish;

  acc += dt;
  let steps = 0;
  while (acc >= FIXED_DT && steps < 4) {
    director.stepFixed(FIXED_DT, input, true);
    pelican.stepFixedPhysics(FIXED_DT, director.state, bicycle.tiltGroup);
    acc -= FIXED_DT;
    steps++;
  }
  if (steps >= 4) acc = 0;

  director.drainEvents((ev) => {
    if (ev.type === 'bell_ring') {
      audio.playBrassBell();
    } else if (ev.type === 'freewheel_click') {
      audio.playFreewheelClick(ev.payload?.speed);
    } else if (ev.type === 'fish_caught') {
      lifetimeFish += 1;
      sessionFishAdded += 1;
      pelican.pulsePouch(3.4);
      audio.playFishCatch(ev.payload?.golden);
      hud.showEventBanner(
        ev.payload?.golden ? `✨ 黄金锦鲤 +${ev.payload.points}！` : `🐟 接住银鱼 +${ev.payload.points}`,
        ev.payload?.golden ? 'gold' : 'teal',
        1.8,
      );
      scheduleSaveState();
      submitScoreIfImproved(false);
    } else if (ev.type === 'pouch_gulp') {
      pelican.pulsePouch(-2.2);
      audio.playGulpAndBurp();
      hud.showEventBanner('😋 咕咚吞咽满囊！鱼篓 +1 · +200 分', 'gold', 2.4);
      scheduleSaveState();
      submitScoreIfImproved(false);
    } else if (ev.type === 'gull_startled') {
      audio.playGullCry();
      hud.showEventBanner(`🔔 惊飞海鸥 ×${ev.payload.count} +${ev.payload.points}`, 'teal', 1.8);
    } else if (ev.type === 'ball_bump') {
      audio.playBallBump();
      hud.showEventBanner('🏖 擦碰沙滩球！微减速避让', 'warn', 1.6);
    } else if (ev.type === 'polite_stop') {
      audio.playPoliteChime();
      hud.showEventBanner('🌟 文明绅士鹈鹕 +150 分！', 'gold', 2.8);
      scheduleSaveState();
      submitScoreIfImproved(false);
    } else if (ev.type === 'red_light_violation') {
      audio.playCopWhistle();
      hud.showEventBanner('🚨 哔哔！海鸥交警：请礼让过街小螃蟹！', 'warn', 2.8);
    }
  });

  audio.updateAmbient(dt, director.state);
  stage.updateMood(dt);
  renderNow(dt, false);
}
rafId = window.requestAnimationFrame(tick);

window.addEventListener('pagehide', () => {
  submitScoreIfImproved(true);
  flushSaveState();
  window.cancelAnimationFrame(rafId);
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('keyup', onKeyUp);
  window.removeEventListener('blur', onBlur);
  window.removeEventListener('resize', onResize);
  for (const unsub of sdkUnsubs) {
    try { unsub(); } catch {}
  }
  audio.dispose();
  hud.dispose();
  orbitCtrl.dispose();
  pelican.dispose();
  bicycle.dispose();
  coast.dispose();
  stage.dispose();
});
