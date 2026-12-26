/**
 * L4 超级卡丁车大奖赛（Turbo Kart Rush）应用主编排入口
 * 职责边界：组装全链路模块、管理赛事状态机、固定子步推进、WebAudio 声景、存档版本迁移与 GP_GAME_SDK v1 全闭环。
 */
import * as THREE from 'three';
import { createProceduralTextures } from './src/proceduralTextures.js';
import { createStageAndPost } from './src/stageAndPost.js';
import { createTrackWorld } from './src/trackBuilder.js';
import { createKartPhysics, FIXED_DT, KART_COUNT } from './src/kartPhysics.js';
import { createKartGarage, KART_ARCHETYPES } from './src/kartFactory.js';
import { createVfxPools } from './src/vfxPools.js';
import { createItemSystem } from './src/itemSystem.js';
import { createAiController } from './src/aiController.js';
import { createRaceHud } from './src/raceHud.js';
import { createAudioEngine } from './src/audioEngine.js';
import { installAutotestHook } from './src/autotestHook.js';

const STORAGE_KEY = 'gp_turbo_kart_rush_v1';
const SAVE_SCHEMA_VERSION = 1;

const sdk = typeof window !== 'undefined' ? window.GamePlatform : null;
const container = document.getElementById('canvas-wrap');

const stage = createStageAndPost(container);
const texBundle = createProceduralTextures(stage.renderer.capabilities.getMaxAnisotropy());
const trackWorld = createTrackWorld(texBundle.textures);
const garage = createKartGarage(texBundle.textures);
const vfx = createVfxPools(texBundle.textures);
const items = createItemSystem(texBundle.textures);
const physics = createKartPhysics();
const ai = createAiController();
const audio = createAudioEngine();

stage.scene.add(trackWorld.group);
stage.scene.add(garage.raceGroup);
stage.scene.add(garage.showcaseGroup);
stage.scene.add(vfx.group);
stage.scene.add(items.group);

let hostTheme = sdk?.getTheme?.() || 'light';
let mode = 'showcase'; // 'showcase' | 'countdown' | 'racing' | 'podium'
let activeTrackId = hostTheme === 'dark' ? 'neon_skyline' : 'palm_cove';
let selectedArchIdx = 0;
let camViewIndex = 0;
let userPaused = false;
let hostPaused = Boolean(sdk?.isPaused?.());
let localMuted = false;
let hostMuted = Boolean(sdk?.isMuted?.());
let hostVolume = typeof sdk?.getRawVolume === 'function' ? sdk.getRawVolume() : 0.75;
let countdownTimer = 0;
let lastCountdownBeep = -1;
let garageYaw = -2.42; // 首帧以 3/4 英雄前视角展示车头、面罩与鲨鳍，背景为开阔海湾与实景 AI 车群
let snapCamNext = true;
let shake = 0;
let elapsed = 0;
let autotestInputOverride = null;
let podiumConfettiAccum = 0;
let bestLapByTrack = { palm_cove: 0, neon_skyline: 0 };
let bestRaceScore = 0;
let saveDebounceTimer = 0;
let telemetryAccum = 0;
let telemetryFrames = 0;

const showcaseAnchor = new THREE.Vector3();
const tmpT = new THREE.Vector3();
const tmpN = new THREE.Vector3();
const tmpR = new THREE.Vector3();

function isPausedNow() {
  return userPaused || hostPaused;
}

function syncAudioBus() {
  const effectiveMuted = localMuted || hostMuted;
  audio.setAudioState({ muted: effectiveMuted, volume: hostVolume });
  hud.setAudioUI(effectiveMuted);
}

/** 构造规范存档负载（带 schema 版本与宿主主题记录，防旧档覆盖深色推荐赛道） */
function buildSavePayload() {
  return {
    v: SAVE_SCHEMA_VERSION,
    selectedKartId: KART_ARCHETYPES[selectedArchIdx]?.id || 'blaze_shark',
    selectedTrackId: activeTrackId,
    themeIdAtSave: hostTheme,
    localMuted,
    bestLapMs: {
      palm_cove: bestLapByTrack.palm_cove || 0,
      neon_skyline: bestLapByTrack.neon_skyline || 0,
    },
    bestRaceScore,
  };
}

function flushSaveState() {
  if (saveDebounceTimer) {
    window.clearTimeout(saveDebounceTimer);
    saveDebounceTimer = 0;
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
  if (saveDebounceTimer) window.clearTimeout(saveDebounceTimer);
  saveDebounceTimer = window.setTimeout(flushSaveState, 450);
}

/** 归一化读取存档并执行版本/宿主主题保护迁移 */
function hydrateSavedState(raw) {
  if (!raw || typeof raw !== 'object') return;
  const lapObj = raw.bestLapMs && typeof raw.bestLapMs === 'object' ? raw.bestLapMs : {};
  if (Number(lapObj.palm_cove) > 0) bestLapByTrack.palm_cove = Number(lapObj.palm_cove);
  if (Number(lapObj.neon_skyline) > 0) bestLapByTrack.neon_skyline = Number(lapObj.neon_skyline);
  if (Number(raw.bestRaceScore) > bestRaceScore) bestRaceScore = Number(raw.bestRaceScore);
  if (typeof raw.localMuted === 'boolean') localMuted = raw.localMuted;

  if (typeof raw.selectedKartId === 'string') {
    const idx = KART_ARCHETYPES.findIndex((a) => a.id === raw.selectedKartId);
    if (idx >= 0) selectedArchIdx = idx;
  }

  // 仅当存档版本一致且记录时宿主主题与当前一致时恢复赛道，避免浅色旧档强覆盖深色夜环默认推荐
  const sameTheme = raw.v === SAVE_SCHEMA_VERSION && raw.themeIdAtSave === hostTheme;
  if (sameTheme && (raw.selectedTrackId === 'palm_cove' || raw.selectedTrackId === 'neon_skyline')) {
    activeTrackId = raw.selectedTrackId;
  }
}

const hud = createRaceHud({
  onSelectTrack(trackId) {
    audio.unlock();
    activeTrackId = trackId === 'neon_skyline' ? 'neon_skyline' : 'palm_cove';
    applyTrackPreview();
    scheduleSaveState();
  },
  onSelectKart(idx) {
    audio.unlock();
    selectedArchIdx = ((idx % KART_ARCHETYPES.length) + KART_ARCHETYPES.length) % KART_ARCHETYPES.length;
    hud.syncGarage(activeTrackId, selectedArchIdx, bestLapByTrack[activeTrackId]);
    scheduleSaveState();
  },
  onCycleKart(delta) {
    audio.unlock();
    selectedArchIdx = (selectedArchIdx + delta + KART_ARCHETYPES.length) % KART_ARCHETYPES.length;
    hud.syncGarage(activeTrackId, selectedArchIdx, bestLapByTrack[activeTrackId]);
    scheduleSaveState();
  },
  onDragGarage(deltaYaw) {
    garageYaw += deltaYaw;
  },
  onStartRace() {
    audio.unlock();
    beginRaceCountdown();
  },
  onToggleAudio() {
    audio.unlock();
    localMuted = !localMuted;
    syncAudioBus();
    scheduleSaveState();
    if (isPausedNow()) renderSingleFrame(true);
  },
  onCycleCamera() {
    camViewIndex = (camViewIndex + 1) % 3;
    if (isPausedNow()) renderSingleFrame(true);
  },
  onTogglePause() {
    if (mode !== 'racing') return;
    userPaused = !userPaused;
    hud.setPausedUI(userPaused);
    if (isPausedNow()) {
      audio.suspend();
      renderSingleFrame(true);
    } else {
      audio.resume();
    }
  },
  onRestartRace() {
    audio.unlock();
    userPaused = false;
    hud.setPausedUI(false);
    beginRaceCountdown();
  },
  onReturnGarage() {
    userPaused = false;
    hud.setPausedUI(false);
    enterShowcase();
  },
  onUseItem() {
    audio.unlock();
    if (mode === 'racing' && !isPausedNow()) {
      items.tryUseItem(0, physics, trackWorld, vfx);
    }
  },
});

function updateShowcaseAnchor() {
  // 选车台放置于开阔海岸弯道观海高台（完全避开看台背面，背景为碧海、棕榈与飞驰 AI 车阵）
  trackWorld.sampleFrameAtS(0.24, showcaseAnchor, tmpT, tmpN, tmpR);
  showcaseAnchor.addScaledVector(tmpR, -13.5);
  showcaseAnchor.y += 1.6;
}

function applyTrackPreview() {
  trackWorld.setActiveTrack(activeTrackId);
  stage.setTrackMood(activeTrackId);
  updateShowcaseAnchor();
  const roster = garage.buildRosterForSelection(selectedArchIdx);
  garage.applyRosterVisuals(roster);
  physics.resetGrid(trackWorld, roster);
  items.resetForTrack(trackWorld);
  ai.reset();
  vfx.clearAll();
  hud.syncGarage(activeTrackId, selectedArchIdx, bestLapByTrack[activeTrackId]);
  snapCamNext = true;
}

function enterShowcase() {
  mode = 'showcase';
  userPaused = false;
  autotestInputOverride = null;
  garage.showcaseGroup.visible = true;
  applyTrackPreview();
  hud.setMode('showcase');
  hud.setPausedUI(false);
}

function prepareRaceCommon(trackId) {
  activeTrackId = trackId || activeTrackId;
  autotestInputOverride = null;
  garage.showcaseGroup.visible = false;
  trackWorld.setActiveTrack(activeTrackId);
  stage.setTrackMood(activeTrackId);
  const roster = garage.buildRosterForSelection(selectedArchIdx);
  garage.applyRosterVisuals(roster);
  physics.resetGrid(trackWorld, roster);
  items.resetForTrack(trackWorld);
  ai.reset();
  vfx.clearAll();
  snapCamNext = true;
}

function beginRaceCountdown() {
  mode = 'countdown';
  userPaused = false;
  countdownTimer = 0;
  lastCountdownBeep = -1;
  prepareRaceCommon(activeTrackId);
  hud.setMode('countdown');
  hud.setPausedUI(false);
  hud.syncCountdown(0, 'none');
}

function startDirectRacing(trackId) {
  mode = 'racing';
  userPaused = false;
  prepareRaceCommon(trackId);
  hud.setMode('racing');
  hud.setPausedUI(false);
}

function computeCompositeScore(player) {
  const rankPts = [5000, 3800, 3000, 2300, 1800, 1400, 1100, 800][player.rank - 1] || 800;
  const timeBonus = Math.max(0, Math.round((210000 - player.finishTimeMs) * 0.02));
  return rankPts + timeBonus;
}

function renderSingleFrame(snap = false) {
  const isNight = stage.isNightMode();
  garage.syncRaceKarts(physics.karts, elapsed, isNight);
  if (mode === 'showcase') {
    garage.syncShowcase(selectedArchIdx, showcaseAnchor, elapsed, isNight);
    stage.updateDynamicLights(showcaseAnchor, tmpT, trackWorld.getNearestLightAnchors(showcaseAnchor), false);
    stage.updateCamera(0.016, {
      mode: 'showcase',
      pos: showcaseAnchor,
      forward: tmpT,
      right: tmpR,
      up: tmpN,
      garageYaw,
      elapsed,
      snap: snap || snapCamNext,
    });
  } else {
    const p = physics.karts[0];
    stage.updateDynamicLights(p.pos, p.forward, trackWorld.getNearestLightAnchors(p.pos), p.inTunnel);
    stage.updateCamera(0.016, {
      mode: mode === 'countdown' ? 'countdown' : mode === 'podium' ? 'podium' : 'racing',
      camViewIndex,
      pos: p.pos,
      forward: p.forward,
      right: p.right,
      up: p.normal,
      speedRatio: Math.min(1, Math.max(0, p.forwardSpeed / 56)),
      isBoosting: p.boostTimer > 0 || p.starTimer > 0,
      isAirborne: p.isAirborne,
      driftDir: p.driftDir,
      driftActive: p.isDrifting,
      countdownT: countdownTimer,
      shake: 0,
      elapsed,
      snap: snap || snapCamNext,
    });
    if (mode === 'racing' || mode === 'countdown') {
      hud.syncRaceHud(0, physics, trackWorld.getActiveTrack(), items, bestLapByTrack[activeTrackId]);
    }
  }
  snapCamNext = false;
  stage.renderFrame(0, elapsed, true);
}

// 1. 恢复本地缓存与平台异步存档，再执行一次全管线 PSO 预热
try {
  const cached = localStorage.getItem(STORAGE_KEY);
  if (cached) hydrateSavedState(JSON.parse(cached));
} catch {
  // 忽略解析异常
}
hud.setThemeUI(hostTheme);
syncAudioBus();
enterShowcase();

stage.warmupPipeline([
  ...trackWorld.warmupObjects,
  ...garage.warmupObjects,
  ...vfx.warmupObjects,
  ...items.warmupObjects,
]);
renderSingleFrame(true);

// 异步回读平台隔离存档并安全合并（不覆盖当前宿主深色推荐赛道）
sdk?.loadState?.()?.then?.((saved) => {
  if (!saved) return;
  hydrateSavedState(saved);
  syncAudioBus();
  if (mode === 'showcase') {
    applyTrackPreview();
    if (isPausedNow()) renderSingleFrame(true);
  }
})?.catch?.(() => {});

// 2. 接入 GP_GAME_SDK v1 全生命周期钩子（放行 F11 给平台沉浸全屏）
const sdkUnsubs = [];
if (sdk) {
  sdkUnsubs.push(
    sdk.onPause(() => {
      hostPaused = true;
      keys.clear();
      audio.suspend();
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
      beginRaceCountdown();
      if (isPausedNow()) renderSingleFrame(true);
    }),
  );
  sdkUnsubs.push(
    sdk.onAudioChange(({ muted, rawVolume }) => {
      hostMuted = Boolean(muted);
      if (typeof rawVolume === 'number') hostVolume = rawVolume;
      syncAudioBus();
      if (isPausedNow()) renderSingleFrame(true);
    }),
  );
  sdkUnsubs.push(
    sdk.onThemeChange((nextTheme) => {
      hostTheme = nextTheme || 'light';
      hud.setThemeUI(hostTheme);
      if (mode === 'showcase') {
        activeTrackId = hostTheme === 'dark' ? 'neon_skyline' : 'palm_cove';
        applyTrackPreview();
      }
      if (isPausedNow()) renderSingleFrame(true);
    }),
  );
}

// 3. 键盘与鼠标输入（放行 F11；竞速/倒计时拦截 Space 与方向键默认行为防误触聚焦按钮）
const keys = new Set();
const PREVENT_CODES = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
const onKeyDown = (e) => {
  if (e.key === 'F11') return;
  if ((mode === 'racing' || mode === 'countdown') && PREVENT_CODES.has(e.code)) {
    e.preventDefault();
  }
  audio.unlock();
  keys.add(e.code);
  if (e.code === 'KeyP' || e.code === 'Escape') {
    if (mode === 'racing') {
      userPaused = !userPaused;
      if (userPaused) keys.clear();
      hud.setPausedUI(userPaused);
      if (isPausedNow()) {
        audio.suspend();
        renderSingleFrame(true);
      } else {
        audio.resume();
      }
    }
  } else if (e.code === 'KeyC') {
    camViewIndex = (camViewIndex + 1) % 3;
    if (isPausedNow()) renderSingleFrame(true);
  } else if (e.code === 'KeyR' && mode === 'racing' && !isPausedNow()) {
    physics.triggerRespawn(0, trackWorld);
  } else if ((e.code === 'KeyE' || e.code === 'KeyF' || e.code === 'KeyJ') && mode === 'racing' && !isPausedNow()) {
    items.tryUseItem(0, physics, trackWorld, vfx);
  }
};
const onKeyUp = (e) => keys.delete(e.code);
const onWindowBlur = () => keys.clear();
const onCanvasMouseDown = (e) => {
  audio.unlock();
  if (e.button === 0 && mode === 'racing' && !isPausedNow()) {
    items.tryUseItem(0, physics, trackWorld, vfx);
  }
};
window.addEventListener('keydown', onKeyDown);
window.addEventListener('keyup', onKeyUp);
window.addEventListener('blur', onWindowBlur);
container.addEventListener('mousedown', onCanvasMouseDown);

const inputs = Array.from({ length: KART_COUNT }, () => ({
  steer: 0,
  throttle: 0,
  brake: 0,
  drift: false,
  useItem: false,
}));

function executeFixedStep(stepDt, simElapsed, includePlayerAuto, raceRunning) {
  ai.computeInputs(stepDt, physics, trackWorld, items.getActiveBananas(), inputs, includePlayerAuto);
  for (let i = includePlayerAuto ? 0 : 1; i < KART_COUNT; i++) {
    if (inputs[i].useItem) {
      items.tryUseItem(i, physics, trackWorld, vfx);
      inputs[i].useItem = false;
    }
  }
  physics.stepFixed(stepDt, trackWorld, inputs, raceRunning);
  items.stepFixed(stepDt, simElapsed, physics, trackWorld, vfx);
}

// 4. 仅当 ?autotest=1 时挂载隔离的 8 视角验图挂钩
if (new URLSearchParams(location.search).get('autotest') === '1') {
  installAutotestHook({
    physics,
    trackWorld,
    garage,
    items,
    vfx,
    ai,
    stage,
    hud,
    inputs,
    enterShowcase,
    beginRaceCountdown,
    startDirectRacing,
    getMode: () => mode,
    setCountdownT: (t) => {
      countdownTimer = t;
    },
    setRuntime(opts) {
      if (opts.trackId) activeTrackId = opts.trackId;
      if (typeof opts.archIdx === 'number') selectedArchIdx = opts.archIdx;
      if (typeof opts.camViewIndex === 'number') camViewIndex = opts.camViewIndex;
      if (typeof opts.garageYaw === 'number') garageYaw = opts.garageYaw;
      if (typeof opts.paused === 'boolean') userPaused = opts.paused;
      if ('inputOverride' in opts) autotestInputOverride = opts.inputOverride || null;
      if (opts.theme) {
        hostTheme = opts.theme;
        hud.setThemeUI(opts.theme);
      }
    },
    stepSim(stepCount, includePlayerAuto) {
      for (let i = 0; i < stepCount; i++) {
        executeFixedStep(FIXED_DT, elapsed + i * FIXED_DT, includePlayerAuto, !includePlayerAuto);
        vfx.update(FIXED_DT, elapsed + i * FIXED_DT, physics.karts, stage.camera);
      }
    },
    triggerPodiumPreview() {
      mode = 'podium';
      hud.showFinishBoard(physics.karts, computeCompositeScore(physics.karts[0]));
    },
    renderNow(snap) {
      renderSingleFrame(snap);
    },
  });
}

let acc = 0;
let lastNow = performance.now();

function onResize() {
  stage.resize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
  if (isPausedNow()) renderSingleFrame(true);
}
window.addEventListener('resize', onResize);

let rafId = 0;
function tick(now) {
  rafId = window.requestAnimationFrame(tick);
  const dt = Math.min(0.033, Math.max(0.001, (now - lastNow) / 1000));
  lastNow = now;
  if (isPausedNow()) return;

  elapsed += dt;
  telemetryAccum += dt;
  telemetryFrames += 1;
  if (telemetryAccum >= 0.75) {
    const fps = Math.round(telemetryFrames / telemetryAccum);
    const frameMs = Math.round((telemetryAccum * 1000 / Math.max(1, telemetryFrames)) * 10) / 10;
    sdk?.reportTelemetry?.({ fps, frameMs, drawCalls: stage.renderer.info.render.calls });
    telemetryAccum = 0;
    telemetryFrames = 0;
  }

  if (mode === 'showcase') {
    garageYaw += dt * 0.25;
    acc += dt;
    let steps = 0;
    while (acc >= FIXED_DT && steps < 4) {
      executeFixedStep(FIXED_DT, elapsed, true, false);
      acc -= FIXED_DT;
      steps++;
    }
    if (steps >= 4) acc = 0;
    physics.drainEvents(() => {});
    items.drainEvents(() => {});

    audio.updateEngineAndBgm(dt, { activeRace: false });
    garage.syncRaceKarts(physics.karts, elapsed, stage.isNightMode());
    garage.syncShowcase(selectedArchIdx, showcaseAnchor, elapsed, stage.isNightMode());
    trackWorld.updateDynamicTrack(dt, elapsed);
    vfx.update(dt, elapsed, physics.karts, stage.camera);

    stage.updateDynamicLights(showcaseAnchor, tmpT, trackWorld.getNearestLightAnchors(showcaseAnchor), false);
    stage.updateCamera(dt, {
      mode: 'showcase',
      pos: showcaseAnchor,
      forward: tmpT,
      right: tmpR,
      up: tmpN,
      garageYaw,
      elapsed,
      snap: snapCamNext,
    });
    snapCamNext = false;
    stage.renderFrame(dt, elapsed);
    return;
  }

  if (mode === 'countdown') {
    countdownTimer += dt;
    const beepIdx = Math.min(3, Math.floor(countdownTimer));
    if (beepIdx !== lastCountdownBeep) {
      lastCountdownBeep = beepIdx;
      audio.playSfx('countdown', beepIdx);
    }
    // 倒计时仅读取实时按键或实时触控按压态，绝不因上局触控标记导致倒计时全程死按油门失速
    const throttlePressed = keys.has('KeyW') || keys.has('ArrowUp') || hud.touchState.pressing;
    physics.stepCountdown(dt, countdownTimer, throttlePressed);
    hud.syncCountdown(countdownTimer, physics.karts[0].rocketState);

    if (countdownTimer >= 3.0) {
      mode = 'racing';
      hud.setMode('racing');
      physics.triggerRaceLaunch();
    }
    audio.updateEngineAndBgm(dt, {
      activeRace: true,
      speedRatio: throttlePressed ? 0.45 : 0.12,
      isNight: stage.isNightMode(),
    });
    garage.syncRaceKarts(physics.karts, elapsed, stage.isNightMode());
    trackWorld.updateDynamicTrack(dt, elapsed);
    const p = physics.karts[0];
    stage.updateDynamicLights(p.pos, p.forward, trackWorld.getNearestLightAnchors(p.pos), p.inTunnel);
    stage.updateCamera(dt, {
      mode: 'countdown',
      pos: p.pos,
      forward: p.forward,
      right: p.right,
      up: p.normal,
      countdownT: countdownTimer,
      elapsed,
      snap: snapCamNext,
    });
    snapCamNext = false;
    hud.syncRaceHud(dt, physics, trackWorld.getActiveTrack(), items, bestLapByTrack[activeTrackId]);
    stage.renderFrame(dt, elapsed);
    return;
  }

  const isPodium = mode === 'podium';
  if (!isPodium) {
    if (autotestInputOverride) {
      inputs[0].throttle = autotestInputOverride.throttle ?? 1;
      inputs[0].brake = autotestInputOverride.brake ?? 0;
      inputs[0].steer = autotestInputOverride.steer ?? 0;
      inputs[0].drift = Boolean(autotestInputOverride.drift);
    } else {
      const touchAutoGas = hud.touchState.activeTouch ? 1 : 0;
      inputs[0].throttle = keys.has('KeyW') || keys.has('ArrowUp') || touchAutoGas ? 1 : 0;
      inputs[0].brake = keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0;
      inputs[0].steer =
        (keys.has('KeyD') || keys.has('ArrowRight') || hud.touchState.right ? 1 : 0) -
        (keys.has('KeyA') || keys.has('ArrowLeft') || hud.touchState.left ? 1 : 0);
      inputs[0].drift = keys.has('Space') || keys.has('ShiftLeft') || keys.has('ShiftRight') || hud.touchState.drift;
    }
  }

  const simDt = isPodium ? dt * 0.45 : dt;
  acc += simDt;
  let steps = 0;
  while (acc >= FIXED_DT && steps < 4) {
    executeFixedStep(FIXED_DT, elapsed, isPodium, !isPodium);
    acc -= FIXED_DT;
    steps++;
  }
  if (steps >= 4) acc = 0;

  physics.drainEvents((ev) => {
    if (ev.kartIndex !== 0) return;
    if (ev.type === 'hop') audio.playSfx('hop');
    else if (ev.type === 'drift_tier') audio.playSfx('drift_tier', ev.value);
    else if (ev.type === 'rocket_start') {
      shake = Math.max(shake, 0.85);
      audio.playSfx('rocket_start');
      hud.showToast('🚀 黄金火箭起步！');
    } else if (ev.type === 'rocket_stall') {
      audio.playSfx('stall');
      hud.showToast('💨 起步过早冒烟失速！');
    } else if (ev.type === 'boost_trigger' || ev.type === 'boost_pad' || ev.type === 'trick_land') {
      shake = Math.max(shake, ev.value >= 3 ? 0.9 : 0.48);
      audio.playSfx('boost');
      if (ev.type === 'boost_trigger' && ev.value === 3) hud.showToast('💜 ULTRA 紫火超级冲刺！');
    } else if (ev.type === 'slipstream_boost') {
      audio.playSfx('boost');
      hud.showToast('🌪 尾流吸力超车爆发！');
    } else if (ev.type === 'banana_hit') {
      shake = Math.max(shake, 0.6);
      audio.playSfx('banana_hit');
    } else if (ev.type === 'shell_hit') {
      shake = Math.max(shake, 0.78);
      audio.playSfx('shell_hit');
    } else if (ev.type === 'lightning_hit') {
      shake = Math.max(shake, 0.85);
      audio.playSfx('lightning');
    } else if (ev.type === 'lap' && ev.value === 3) {
      audio.playSfx('lap_final');
      hud.showToast('🏁 FINAL LAP · 决胜最后一圈！', 2.4);
    } else if (ev.type === 'finish' && mode === 'racing') {
      mode = 'podium';
      const p = physics.karts[0];
      const score = computeCompositeScore(p);
      if (score > bestRaceScore) bestRaceScore = score;
      if (p.bestLapMs > 0 && (!bestLapByTrack[activeTrackId] || p.bestLapMs < bestLapByTrack[activeTrackId])) {
        bestLapByTrack[activeTrackId] = p.bestLapMs;
      }
      audio.playSfx('finish');
      vfx.emitConfetti(p.pos, 96);
      hud.showFinishBoard(physics.karts, score);
      flushSaveState();
      sdk?.submitScore?.(score, `${trackWorld.getActiveTrack().name} · 第 ${p.rank} 名`, {
        track: activeTrackId,
        rank: p.rank,
        finishTimeMs: Math.round(p.finishTimeMs),
      })?.catch?.(() => {});
    }
  });

  items.drainEvents((ev) => {
    if (ev.kartIndex === 0) {
      if (ev.type === 'box_pickup') audio.playSfx('box_pickup');
      else if (ev.type === 'item_ready') audio.playSfx('item_ready');
      else if (ev.type === 'use_item') {
        if (ev.itemId === 'star') {
          audio.playSfx('star');
          hud.showToast('⭐ 无敌星星暴走 6 秒！');
        } else if (ev.itemId === 'lightning') {
          audio.playSfx('lightning');
          hud.showToast('⚡ 全图闪电！前方对手全员迷你化！');
        } else if (ev.itemId === 'green_shell' || ev.itemId === 'red_shell') {
          audio.playSfx('shell_launch');
        }
      }
    } else if (ev.type === 'use_item' && ev.itemId === 'lightning') {
      audio.playSfx('lightning');
    }
  });

  // 冲线领奖台彩带按固定时间步长触发，保证 60Hz 与 240Hz 喷洒密度一致
  if (isPodium) {
    podiumConfettiAccum += dt;
    if (podiumConfettiAccum >= 0.22) {
      podiumConfettiAccum %= 0.22;
      vfx.emitConfetti(physics.karts[0].pos, 26);
    }
  } else {
    podiumConfettiAccum = 0;
  }
  shake = Math.max(0, shake - dt * 2.4);

  const player = physics.karts[0];
  audio.updateEngineAndBgm(dt, {
    activeRace: !isPodium,
    speedRatio: Math.min(1, Math.max(0, player.forwardSpeed / 56)),
    isAirborne: player.isAirborne,
    isDrifting: player.isDrifting,
    driftTier: player.driftTier,
    isBoosting: player.boostTimer > 0,
    isShrunk: player.shrinkTimer > 0,
    isStar: player.starTimer > 0,
    isFinalLap: player.completedLaps >= 2,
    isNight: stage.isNightMode(),
  });

  garage.syncRaceKarts(physics.karts, elapsed, stage.isNightMode());
  trackWorld.updateDynamicTrack(dt, elapsed);
  vfx.update(dt, elapsed, physics.karts, stage.camera);

  stage.updateDynamicLights(player.pos, player.forward, trackWorld.getNearestLightAnchors(player.pos), player.inTunnel);
  stage.updateCamera(dt, {
    mode: isPodium ? 'podium' : 'racing',
    camViewIndex,
    pos: player.pos,
    forward: player.forward,
    right: player.right,
    up: player.normal,
    speedRatio: Math.min(1, Math.max(0, player.forwardSpeed / 56)),
    isBoosting: player.boostTimer > 0 || player.starTimer > 0,
    isAirborne: player.isAirborne,
    driftDir: player.driftDir,
    driftActive: player.isDrifting,
    shake,
    elapsed,
    snap: snapCamNext,
  });
  snapCamNext = false;

  if (!isPodium) {
    hud.syncRaceHud(dt, physics, trackWorld.getActiveTrack(), items, bestLapByTrack[activeTrackId]);
  }
  stage.renderFrame(dt, elapsed);
}
rafId = window.requestAnimationFrame(tick);

window.addEventListener('pagehide', () => {
  flushSaveState();
  window.cancelAnimationFrame(rafId);
  window.removeEventListener('resize', onResize);
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('keyup', onKeyUp);
  window.removeEventListener('blur', onWindowBlur);
  container.removeEventListener('mousedown', onCanvasMouseDown);
  for (const unsub of sdkUnsubs) {
    try { unsub(); } catch {}
  }
  audio.dispose();
  hud.dispose();
  items.dispose();
  garage.dispose();
  vfx.dispose();
  trackWorld.dispose();
  texBundle.dispose();
  stage.dispose();
});
