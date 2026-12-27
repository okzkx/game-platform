/**
 * 《霓虹轨道冲刺 V2》L3 主协调入口：
 * - 组装渲染管线、曲轨、28 部件梭艇、5 类障碍池、VFX 池、128 BPM Synthwave 声景与全息 HUD
 * - 启动首帧前一次性 PSO 预热（compileWarmup），主循环钳位 dt <= 0.033 + 1/120s 固定子步
 * - 全量接入 window.GamePlatform (GP_GAME_SDK v1)，支持暂停态三主题/涂装单帧重绘与 pagehide 全释放
 */

import * as THREE from 'three';
import {
  CAM_BASE_FOV,
  CAM_BASE_Y,
  CAM_BASE_Z,
  CAM_LOOK_AHEAD_Z,
  CAM_OVERDRIVE_FOV,
  CRAFTS,
  ENTITY_KIND,
  FIXED_DT,
  MAX_FRAME_DT,
  MAX_SUBSTEPS,
  computeZoneBlend,
  migrateSaveState,
} from './src/constants.js';
import { createAudioEngine } from './src/audioEngine.js';
import { createCraftRig } from './src/craftMesh.js';
import { installDebugHook } from './src/debugHook.js';
import { createHudController } from './src/hudController.js';
import { createObstacleVisuals } from './src/obstacleMeshes.js';
import { createStageRenderer } from './src/renderer.js';
import {
  createInputQueue,
  createRunnerState,
  resetRunnerState,
  stepRunnerSubstep,
} from './src/runnerPhysics.js';
import { createTrackSystem } from './src/trackAndSky.js';
import { sampleTrackBend, trackLocalToWorld } from './src/trackMath.js';
import { createVfxPool } from './src/vfxPool.js';
import {
  clearEntityPool,
  createEntityPool,
  createWaveDirector,
  ensureWavesAhead,
} from './src/waveDirector.js';

const sdk = typeof window !== 'undefined' ? window.GamePlatform : null;

const container = document.getElementById('canvas-wrap');
const stage = createStageRenderer(container);
const maxAniso = stage.renderer.capabilities.getMaxAnisotropy();
const trackSys = createTrackSystem(stage.scene, maxAniso);
const craftRig = createCraftRig(stage.scene, 'interceptor');
const obstacleVis = createObstacleVisuals(stage.scene);
const vfxPool = createVfxPool(stage.scene);
const audio = createAudioEngine();

const entityPool = createEntityPool(192);
const waveDir = createWaveDirector(20261227);
const physState = createRunnerState('interceptor');
const inputQueue = createInputQueue();
const eventBuf = [];

let saveData = migrateSaveState(null);
let currentTheme = sdk?.getTheme?.() || 'dark';
let paused = Boolean(sdk?.isPaused?.());
let manualCraftSelected = false;
let lastZoneDisplayIdx = 0;
let cameraTransition = 0; // 0 = 机库后 3/4 剪影视角, 1 = 追尾竞速视角
let camRoll = 0;
let smashFlash = 0;
let camOverride = null;
let animFrameId = 0;
let lastFrameMs = performance.now();
let accumDt = 0;
let visualTime = 0;
let disposed = false;

// 遥测采样窗口（暂停时停发，遵循 C06 frameMs 键名）
let telFrames = 0;
let telElapsed = 0;

// 热循环复用向量与空域混合对象（零 GC）
const _leftTip = new THREE.Vector3();
const _rightTip = new THREE.Vector3();
const _bendZero = {};
const _bendLook = {};
const _vfxWorld = { x: 0, y: 0, z: 0 };
const _zoneBlend = { fromIdx: 0, toIdx: 0, t: 0, displayIdx: 0 };

function smootherstep(x) {
  const t = Math.max(0, Math.min(1, x));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function getObstacleDebrisColor(kind) {
  if (kind === ENTITY_KIND.PILLAR) return '#ff2a55';
  if (kind === ENTITY_KIND.GATE) return '#ff9f1c';
  if (kind === ENTITY_KIND.BEAM) return '#e040fb';
  if (kind === ENTITY_KIND.DRONE) return '#ff385c';
  return '#22d3ee';
}

function persistSave() {
  if (!sdk?.saveState) return;
  sdk.saveState({ ...saveData }).catch(() => {});
}

function selectCraft(craftId, shouldPersist = true) {
  if (!CRAFTS[craftId]) return;
  physState.craftId = craftId;
  saveData.selectedCraft = craftId;
  craftRig.setCraftVariant(craftId);
  vfxPool.setRibbonColor(CRAFTS[craftId].ribbonHex);
  hud.setSelectedCraft(craftId);
  // 换机时重新铺平翼尖条带，防切换瞬间产生跳变线段
  craftRig.update(physState, physState.distance, visualTime, stage.lights.thrusterLight);
  craftRig.getWingTipWorldPositions(_leftTip, _rightTip);
  vfxPool.resetRibbons(_leftTip, _rightTip);
  if (shouldPersist) persistSave();
  if (paused) syncAndRender(false, 0);
}

function startRun(mode = 'playing', craftId = physState.craftId, keepPaused = false) {
  audio.unlock();
  resetRunnerState(physState, craftId, mode);
  clearEntityPool(entityPool);
  waveDir.reset(mode === 'playing' ? ((Date.now() & 0xfffffff) ^ 0x51a7c3) : 20261227);
  lastZoneDisplayIdx = 0;
  accumDt = 0;

  if (mode === 'playing') {
    ensureWavesAhead(waveDir, entityPool, physState.distance, physState.speed, physState.simTime);
  }
  craftRig.setCraftVariant(physState.craftId);
  hud.setSelectedCraft(physState.craftId);
  vfxPool.setRibbonColor(CRAFTS[physState.craftId].ribbonHex);
  craftRig.update(physState, physState.distance, visualTime, stage.lights.thrusterLight);
  craftRig.getWingTipWorldPositions(_leftTip, _rightTip);
  vfxPool.clearAll(_leftTip, _rightTip);

  hud.clearTransientUi();
  hud.setMode(mode);
  hud.syncTelemetry(physState, 0, saveData.bestScore);
  smashFlash = 0;
  stage.setSmashFlash(0);
  if (paused && !keepPaused) {
    setPaused(false);
  }
}

function setPaused(nextPaused) {
  paused = Boolean(nextPaused);
  audio.setPaused(paused);
  hud.setPaused(paused && physState.mode === 'playing');
  if (paused) {
    telFrames = 0;
    telElapsed = 0;
    syncAndRender(false, 0);
  } else {
    lastFrameMs = performance.now();
  }
}

function applyTheme(theme) {
  currentTheme = theme || 'dark';
  hud.applyTheme(currentTheme);
  // 暂停定格期间切主题立即零推进单帧刷新（R6.2）
  if (paused) syncAndRender(false, 0);
}

const hud = createHudController({
  onSelectCraft: (id) => {
    audio.unlock();
    manualCraftSelected = true;
    selectCraft(id, true);
    audio.triggerSfx('laneSwitch');
  },
  onLaunch: () => {
    if (physState.mode !== 'playing') startRun('playing');
  },
  onToggleMute: () => {
    audio.unlock();
    const nextMuted = !audio.isMuted();
    audio.setMutedAndVolume(nextMuted, audio.getRawVolume());
    hud.setAudioMuted(nextMuted);
  },
  onTogglePause: () => {
    if (physState.mode === 'playing') setPaused(!paused);
  },
  onRestart: () => {
    startRun('playing');
  },
  onBackToHangar: () => {
    startRun('hangar');
  },
  onLaneDelta: (delta) => {
    audio.unlock();
    if (physState.mode === 'hangar') {
      startRun('playing');
    }
    if (physState.mode === 'playing' && !paused) {
      inputQueue.laneDelta = Math.max(-2, Math.min(2, inputQueue.laneDelta + delta));
    }
  },
  onJump: () => {
    audio.unlock();
    if (physState.mode === 'hangar') {
      startRun('playing');
      return;
    }
    if (physState.mode === 'playing' && !paused) {
      inputQueue.jumpPressed = true;
    }
  },
  onSlam: () => {
    audio.unlock();
    if (physState.mode === 'playing' && !paused) {
      inputQueue.slamPressed = true;
    }
  },
  onOverdrive: () => {
    audio.unlock();
    if (physState.mode === 'playing' && !paused) {
      inputQueue.overdrivePressed = true;
    }
  },
  onCanvasTap: () => {
    audio.unlock();
    if (physState.mode === 'hangar') {
      startRun('playing');
    }
  },
});

function handleEvents(events) {
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    switch (ev.type) {
      case 'laneSwitch':
        audio.triggerSfx('laneSwitch');
        break;
      case 'jump':
        audio.triggerSfx('jump');
        break;
      case 'rampLaunch':
        audio.triggerSfx('rampLaunch');
        hud.showFloatingTag('slam', `ORBIT LAUNCH +${Math.round(ev.pts || 100)}`);
        break;
      case 'slamStart':
        audio.triggerSfx('slamStart');
        break;
      case 'slamImpact':
        audio.triggerSfx('slamImpact');
        vfxPool.emitSlamWave(ev.x, physState.distance);
        break;
      case 'slamBreak':
        trackLocalToWorld(ev.x, ev.y, ev.z, physState.distance, _vfxWorld);
        vfxPool.emitSmashDebris(_vfxWorld, '#ff9f1c', 22);
        hud.showFloatingTag('slam', `SLAM BREAK +${Math.round(ev.pts)}`);
        break;
      case 'nearMiss':
        audio.triggerSfx('nearMiss');
        trackLocalToWorld(ev.x, ev.y, ev.z, physState.distance, _vfxWorld);
        vfxPool.emitNearMissArc(_vfxWorld, ev.arcDirX, ev.arcDirY);
        hud.showFloatingTag('nearmiss', `NEAR MISS +${Math.round(ev.pts)}`);
        break;
      case 'collectCrystal':
        audio.triggerSfx('collectCrystal', ev.combo);
        trackLocalToWorld(ev.x, ev.y, ev.z, physState.distance, _vfxWorld);
        vfxPool.emitSmashDebris(_vfxWorld, '#facc15', 6);
        break;
      case 'collectShield':
        audio.triggerSfx('collectShield');
        hud.showFloatingTag('slam', 'SHIELD ONLINE');
        break;
      case 'collectMagnet':
        audio.triggerSfx('collectMagnet');
        hud.showFloatingTag('slam', 'MAGNET 8.0s');
        break;
      case 'overdriveStart':
        audio.triggerSfx('overdriveStart');
        stage.lights.burstLight.intensity = 38.0;
        hud.showFloatingTag('overdrive', 'OVERDRIVE · 6.0s 2X');
        break;
      case 'overdriveSmash':
        audio.triggerSfx('overdriveSmash');
        trackLocalToWorld(ev.x, ev.y, ev.z, physState.distance, _vfxWorld);
        vfxPool.emitSmashDebris(_vfxWorld, getObstacleDebrisColor(ev.kind), 24);
        stage.lights.burstLight.intensity = Math.max(stage.lights.burstLight.intensity, 24.0);
        smashFlash = 0.85;
        break;
      case 'shieldBreak':
        audio.triggerSfx('shieldBreak');
        trackLocalToWorld(ev.x, ev.y, ev.z, physState.distance, _vfxWorld);
        vfxPool.emitSmashDebris(_vfxWorld, '#22d3ee', 32);
        hud.showFloatingTag('slam', 'SHIELD DEFLECT');
        break;
      case 'crash':
        audio.triggerSfx('crash');
        trackLocalToWorld(ev.x, ev.y, ev.z, physState.distance, _vfxWorld);
        vfxPool.emitSmashDebris(_vfxWorld, '#ff2a55', 42);
        finalizeGameOver();
        break;
      default:
        break;
    }
  }
}

function finalizeGameOver() {
  const finalScore = Math.floor(physState.score);
  const finalDist = Math.floor(physState.distance);
  const isNewRecord = finalScore > saveData.bestScore;

  saveData.bestScore = Math.max(saveData.bestScore, finalScore);
  saveData.bestDistance = Math.max(saveData.bestDistance, finalDist);
  saveData.totalCrystals += physState.crystalsCollected;
  saveData.bestNearMisses = Math.max(saveData.bestNearMisses, physState.nearMissCount);
  saveData.bestCombo = Math.max(saveData.bestCombo, physState.maxCombo);
  persistSave();

  // C06：GP_GAME_SDK submitScore 严格传三参 (score, label, meta)
  if (sdk?.submitScore && finalScore > 0) {
    sdk.submitScore(finalScore, `${finalDist}m · x${physState.maxCombo}`, {
      distance: finalDist,
      maxCombo: physState.maxCombo,
      nearMissCount: physState.nearMissCount,
      smashedCount: physState.smashedCount,
      craft: physState.craftId,
    }).catch(() => {});
  }

  hud.setMode('gameover', {
    score: finalScore,
    distance: finalDist,
    maxCombo: physState.maxCombo,
    nearMissCount: physState.nearMissCount,
    smashedCount: physState.smashedCount,
    isNewRecord,
  });
}

function updateCamera(dt) {
  const cam = stage.camera;
  if (camOverride) {
    cam.fov = camOverride.fov ?? CAM_BASE_FOV;
    cam.position.set(camOverride.pos[0], camOverride.pos[1], camOverride.pos[2]);
    cam.up.set(0, 1, 0);
    cam.lookAt(camOverride.lookAt[0], camOverride.lookAt[1], camOverride.lookAt[2]);
    cam.updateProjectionMatrix();
    return;
  }

  // 开屏机库→追尾竞速 0.3s smootherstep 过渡（dt === 0 暂停重绘时不推进）
  const targetTrans = physState.mode === 'hangar' ? 0 : 1;
  if (dt > 0) {
    const stepRate = dt / 0.32;
    if (cameraTransition < targetTrans) cameraTransition = Math.min(1, cameraTransition + stepRate);
    else if (cameraTransition > targetTrans) cameraTransition = Math.max(0, cameraTransition - stepRate);
  }
  const blend = smootherstep(cameraTransition);

  sampleTrackBend(0, physState.distance, _bendZero);
  sampleTrackBend(CAM_LOOK_AHEAD_Z, physState.distance, _bendLook);

  // 追尾竞速机位（FOV 62°→80° 过载平顺拉宽；竖屏窄视口抬高相机并下压视点，确保喷口高于底部面板）
  const od = physState.overdriveMix;
  const isPortrait = cam.aspect < 0.85;
  const chaseFov = THREE.MathUtils.lerp(CAM_BASE_FOV, CAM_OVERDRIVE_FOV, od) + (isPortrait ? 6.0 : 0.0);
  const chaseX = physState.x * 0.62;
  const chaseY = CAM_BASE_Y + physState.hoverY * 0.34 - od * 0.25 + (isPortrait ? 0.65 : 0.0);
  const chaseZ = CAM_BASE_Z + od * 0.45 + (isPortrait ? 1.15 : 0.0);

  // 开屏机库低机位后 3/4 剪影视角（梭艇稳压在 1:1 落日正前方）
  const hangarFov = 56;
  const hangarX = physState.x * 0.45 + 2.35 + Math.sin(visualTime * 0.45) * 0.35;
  const hangarY = 1.65;
  const hangarZ = 5.45;

  const shake = physState.shakeIntensity;
  const sx = shake > 0.002 ? Math.sin(visualTime * 71.0) * shake * 0.42 : 0;
  const sy = shake > 0.002 ? Math.cos(visualTime * 89.0) * shake * 0.34 : 0;

  cam.fov = THREE.MathUtils.lerp(hangarFov, chaseFov, blend);
  cam.position.set(
    THREE.MathUtils.lerp(hangarX, chaseX, blend) + sx,
    THREE.MathUtils.lerp(hangarY, chaseY, blend) + sy,
    THREE.MathUtils.lerp(hangarZ, chaseZ, blend),
  );

  // C01：镜头随轨道内倾与切道压弯做指数阻尼顺倾（暂停重绘 dt===0 时保持定格）
  if (dt > 0) {
    const targetRoll = (0.45 * _bendZero.bankAngle - 0.16 * physState.steerRoll) * blend;
    camRoll += (targetRoll - camRoll) * (1 - Math.exp(-dt * 7.5));
  }
  cam.up.set(Math.sin(camRoll), Math.cos(camRoll), 0);

  const lookX = THREE.MathUtils.lerp(physState.x * 0.35, physState.x * 0.38 + _bendLook.dx * 0.55, blend);
  const lookY = THREE.MathUtils.lerp(1.05, 1.2 + _bendLook.dy * 0.45 + physState.hoverY * 0.2 - (isPortrait ? 0.95 : 0.0), blend);
  const lookZ = THREE.MathUtils.lerp(-16.0, CAM_LOOK_AHEAD_Z, blend);
  cam.lookAt(lookX, lookY, lookZ);
  cam.updateProjectionMatrix();
}

function syncAndRender(resetRibbonsFlag = false, frameDt = 0) {
  computeZoneBlend(physState.distance, _zoneBlend);
  if (physState.mode === 'playing' && _zoneBlend.displayIdx !== lastZoneDisplayIdx) {
    lastZoneDisplayIdx = _zoneBlend.displayIdx;
    hud.showZoneBanner(lastZoneDisplayIdx);
  }

  stage.updateAtmosphere(_zoneBlend, physState.overdriveMix, visualTime, currentTheme);
  stage.lights.burstLight.position.set(physState.x, 1.45 + physState.hoverY, -2.0);
  if (frameDt > 0) {
    stage.lights.burstLight.intensity *= Math.exp(-frameDt * 6.0);
    if (stage.lights.burstLight.intensity < 0.002) stage.lights.burstLight.intensity = 0.001;
    smashFlash *= Math.exp(-frameDt * 18.0);
    if (smashFlash < 0.005) smashFlash = 0;
  }
  stage.setSmashFlash(smashFlash);

  trackSys.update(physState.distance, _zoneBlend, physState.overdriveMix, visualTime);
  craftRig.update(physState, physState.distance, visualTime, stage.lights.thrusterLight);
  obstacleVis.syncFromPool(entityPool, physState.distance, visualTime);

  updateCamera(frameDt);

  craftRig.getWingTipWorldPositions(_leftTip, _rightTip);
  if (resetRibbonsFlag) {
    vfxPool.resetRibbons(_leftTip, _rightTip);
  } else if (frameDt > 0) {
    vfxPool.update(
      frameDt,
      _leftTip,
      _rightTip,
      physState.distance,
      physState.speed,
      physState.overdriveMix,
      stage.camera.position,
      visualTime,
    );
  }

  stage.renderFrame();
  hud.syncTelemetry(physState, _zoneBlend.displayIdx, saveData.bestScore);
}

/** 确定性固定子步快进：逐子步推进物理、相机、翼尖条带与粒子，避免大步长冲毁条带寿命 */
function stepFixed(substeps) {
  for (let i = 0; i < substeps; i++) {
    eventBuf.length = 0;
    stepRunnerSubstep(physState, inputQueue, entityPool, FIXED_DT, eventBuf);
    if (physState.mode === 'playing') {
      ensureWavesAhead(waveDir, entityPool, physState.distance, physState.speed, physState.simTime);
    }
    if (eventBuf.length > 0) handleEvents(eventBuf);
    visualTime += FIXED_DT;
    stage.lights.burstLight.intensity *= Math.exp(-FIXED_DT * 6.0);
    if (stage.lights.burstLight.intensity < 0.002) stage.lights.burstLight.intensity = 0.001;
    craftRig.update(physState, physState.distance, visualTime, stage.lights.thrusterLight);
    updateCamera(FIXED_DT);
    craftRig.getWingTipWorldPositions(_leftTip, _rightTip);
    vfxPool.update(
      FIXED_DT,
      _leftTip,
      _rightTip,
      physState.distance,
      physState.speed,
      physState.overdriveMix,
      stage.camera.position,
      visualTime,
    );
  }
  syncAndRender(false, 0);
}

// 键盘绑定（保留 F11 给平台沉浸全屏，不吞系统组合键）
function onKeyDown(e) {
  if (e.key === 'F11') return;
  audio.unlock();

  if (e.code === 'KeyM') {
    const nextMuted = !audio.isMuted();
    audio.setMutedAndVolume(nextMuted, audio.getRawVolume());
    hud.setAudioMuted(nextMuted);
    return;
  }
  if (e.code === 'KeyP' || e.code === 'Escape') {
    if (physState.mode === 'playing') setPaused(!paused);
    return;
  }
  if (e.code === 'KeyR') {
    if (physState.mode !== 'hangar') startRun('playing');
    return;
  }

  if (physState.mode === 'hangar') {
    if (e.code === 'Digit1') { manualCraftSelected = true; selectCraft('interceptor', true); return; }
    if (e.code === 'Digit2') { manualCraftSelected = true; selectCraft('striker', true); return; }
    if (e.code === 'Digit3') { manualCraftSelected = true; selectCraft('phantom', true); return; }
    if (e.code === 'Space' || e.code === 'Enter' || e.code === 'ArrowUp' || e.code === 'KeyW') {
      e.preventDefault();
      startRun('playing');
    }
    return;
  }

  if (physState.mode === 'gameover') {
    if (e.code === 'Space' || e.code === 'Enter') {
      e.preventDefault();
      startRun('playing');
    }
    return;
  }

  if (paused) return;

  if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
    e.preventDefault();
    inputQueue.laneDelta = Math.max(-2, inputQueue.laneDelta - 1);
  } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
    e.preventDefault();
    inputQueue.laneDelta = Math.min(2, inputQueue.laneDelta + 1);
  } else if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
    e.preventDefault();
    inputQueue.jumpPressed = true;
  } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
    e.preventDefault();
    inputQueue.slamPressed = true;
  } else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyE') {
    e.preventDefault();
    inputQueue.overdrivePressed = true;
  }
}

function onResize() {
  stage.resize();
  if (paused) syncAndRender(false, 0);
}

window.addEventListener('keydown', onKeyDown);
window.addEventListener('resize', onResize);

// GP_GAME_SDK v1 全部生命周期钩子接入（使用 ?. 判空兼容独立浏览器）
const sdkCleanups = [];
if (sdk) {
  sdkCleanups.push(sdk.onPause(() => setPaused(true)));
  sdkCleanups.push(sdk.onResume(() => setPaused(false)));
  sdkCleanups.push(sdk.onRestart(() => startRun('playing')));
  sdkCleanups.push(sdk.onAudioChange(({ muted, rawVolume }) => {
    audio.setMutedAndVolume(muted, rawVolume);
    hud.setAudioMuted(muted);
  }));
  sdkCleanups.push(sdk.onThemeChange((theme) => applyTheme(theme)));

  // 初始同步音频/主题与异步合并存档（绝不覆盖当前局内进度）
  audio.setMutedAndVolume(sdk.isMuted(), sdk.getRawVolume?.() ?? sdk.getVolume());
  hud.setAudioMuted(sdk.isMuted());
  applyTheme(sdk.getTheme());

  sdk.loadState?.().then((loaded) => {
    if (!loaded || disposed) return;
    const migrated = migrateSaveState(loaded);
    saveData.bestScore = Math.max(saveData.bestScore, migrated.bestScore);
    saveData.bestDistance = Math.max(saveData.bestDistance, migrated.bestDistance);
    saveData.totalCrystals = Math.max(saveData.totalCrystals, migrated.totalCrystals);
    saveData.bestNearMisses = Math.max(saveData.bestNearMisses, migrated.bestNearMisses);
    saveData.bestCombo = Math.max(saveData.bestCombo, migrated.bestCombo);
    // 仅在玩家尚未手动选机且仍处于机库态时套用存档涂装
    if (!manualCraftSelected && physState.mode === 'hangar' && CRAFTS[migrated.selectedCraft]) {
      selectCraft(migrated.selectedCraft, false);
    }
    hud.syncTelemetry(physState, lastZoneDisplayIdx, saveData.bestScore);
  }).catch(() => {});
}

// 挂载 8 视角双总监验收调试挂钩
installDebugHook({
  state: physState,
  pool: entityPool,
  waveDir,
  vfx: vfxPool,
  craft: craftRig,
  hud,
  syncAndRender,
  stepFixed,
  setPaused,
  setTheme: applyTheme,
  snapCamera: (mode) => {
    cameraTransition = mode === 'hangar' ? 0 : 1;
    camRoll = 0;
  },
  syncZoneCursor: (idx) => { lastZoneDisplayIdx = idx; },
  triggerSmashFlash: (val) => { smashFlash = val; stage.setSmashFlash(val); },
  setCameraOverride: (ov) => { camOverride = ov; },
  resetRun: (craftId, mode) => startRun(mode, craftId, true),
  getSnapshot: () => ({
    mode: physState.mode,
    zoneIdx: computeZoneBlend(physState.distance, _zoneBlend).displayIdx,
    craftId: physState.craftId,
    distance: Math.round(physState.distance * 10) / 10,
    speedKmh: Math.round(physState.speed * 10),
    fov: Math.round(stage.camera.fov * 10) / 10,
    overdriveMix: Math.round(physState.overdriveMix * 1000) / 1000,
    laneX: Math.round(physState.x * 100) / 100,
    hoverY: Math.round(physState.hoverY * 100) / 100,
    score: Math.floor(physState.score),
    combo: physState.combo,
    nearMissCount: physState.nearMissCount,
    drawCalls: stage.getDrawCalls(),
  }),
});

// 启动一次性 PSO 预热（3 涂装、5 障碍、护盾、尾焰、VFX 与 4 级 Bloom 终合成）
craftRig.update(physState, 0, 0, stage.lights.thrusterLight);
craftRig.getWingTipWorldPositions(_leftTip, _rightTip);
vfxPool.resetRibbons(_leftTip, _rightTip);
stage.compileWarmup([
  ...trackSys.warmupTargets,
  ...craftRig.warmupTargets,
  ...obstacleVis.warmupTargets,
  ...vfxPool.warmupTargets,
]);
syncAndRender(true, FIXED_DT);

// 主渲染循环（钳位 dt <= 0.033，固定 1/120s 物理子步）
function tick(now) {
  if (disposed) return;
  animFrameId = window.requestAnimationFrame(tick);

  const rawDtMs = now - lastFrameMs;
  lastFrameMs = now;
  if (paused) return;

  const dt = Math.min(MAX_FRAME_DT, Math.max(0.0005, rawDtMs / 1000));
  stage.reportFrameMs(rawDtMs);

  accumDt += dt;
  let steps = 0;
  while (accumDt >= FIXED_DT && steps < MAX_SUBSTEPS) {
    eventBuf.length = 0;
    stepRunnerSubstep(physState, inputQueue, entityPool, FIXED_DT, eventBuf);
    if (physState.mode === 'playing') {
      ensureWavesAhead(waveDir, entityPool, physState.distance, physState.speed, physState.simTime);
    }
    if (eventBuf.length > 0) handleEvents(eventBuf);
    accumDt -= FIXED_DT;
    visualTime += FIXED_DT;
    steps += 1;
  }
  if (steps === MAX_SUBSTEPS && accumDt > FIXED_DT) {
    accumDt = 0;
  }

  computeZoneBlend(physState.distance, _zoneBlend);
  audio.updateLoop(
    physState.speedNorm,
    physState.hoverY,
    _zoneBlend.displayIdx,
    physState.overdriveMix,
    physState.mode,
    dt,
  );
  syncAndRender(false, dt);

  // C06：每 600ms 上报 { fps, frameMs, drawCalls }，暂停期间不发
  telFrames += 1;
  telElapsed += rawDtMs;
  if (telElapsed >= 600) {
    const fps = Math.round((telFrames * 1000) / telElapsed);
    const frameMs = Math.round((telElapsed / Math.max(1, telFrames)) * 10) / 10;
    sdk?.reportTelemetry?.({ fps, frameMs, drawCalls: stage.getDrawCalls() });
    telFrames = 0;
    telElapsed = 0;
  }
}

animFrameId = window.requestAnimationFrame(tick);

// pagehide 全量显存、音频与监听器清理（零泄漏）
function disposeAll() {
  if (disposed) return;
  disposed = true;
  if (animFrameId) window.cancelAnimationFrame(animFrameId);
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('resize', onResize);
  for (const off of sdkCleanups) {
    if (typeof off === 'function') off();
  }
  hud.dispose();
  audio.dispose();
  vfxPool.dispose();
  obstacleVis.dispose();
  craftRig.dispose();
  trackSys.dispose();
  stage.dispose();
}

window.addEventListener('pagehide', disposeAll, { once: true });
