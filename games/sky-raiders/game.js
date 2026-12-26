/**
 * L4 柴油朋克空战王牌（Sky Raiders）完整主编排入口
 * 职责边界：统筹 3D 海湾机库选机台、Wave 1–3 与《利维坦号》Boss 空战循环、暂停态实时刷新、
 * 启动 PSO 预热、GP_GAME_SDK v1 全部生命周期钩子（宿主主题优先防竞态）与 pagehide 全量显存释放。
 */
import * as THREE from 'three';
import { clamp, FIXED_DT, MAX_FRAME_DT } from './src/skyMath.js';
import { createToonGradientTexture } from './src/nprPipeline.js';
import { createStageAtmosphere } from './src/stageAtmosphere.js';
import { createArchipelagoWorld } from './src/archipelagoWorld.js';
import { createAircraftFactory, PLANE_CONFIGS } from './src/aircraftFactory.js';
import { createFlightController } from './src/flightController.js';
import { createVfxAndWeapons } from './src/vfxAndWeapons.js';
import { createLeviathanBoss } from './src/leviathanBoss.js';
import { createCombatDirector } from './src/combatDirector.js';
import { createBrassHud } from './src/brassHud.js';
import { createSkyAudio } from './src/skyAudio.js';
import { installAutotestHook } from './src/autotestHook.js';

const SAVE_VERSION = 1;
const HANGAR_ORIGIN = new THREE.Vector3(0, 34, 22);

const canvas = document.getElementById('game-canvas');
const cloudMistEl = document.getElementById('cloud-mist');
const hudLayer = document.getElementById('hud-layer');
const sdk = window.GamePlatform || null;

// 初始化 L0–L3 模块
const gradientTex = createToonGradientTexture();
const stage = createStageAtmosphere(canvas);
const world = createArchipelagoWorld(gradientTex);
const factory = createAircraftFactory(gradientTex);
const flight = createFlightController();
const vfx = createVfxAndWeapons(gradientTex);
const boss = createLeviathanBoss(gradientTex);
const combat = createCombatDirector(factory, boss);
const audio = createSkyAudio();

stage.scene.add(world.group, vfx.group, combat.group, boss.root);

// 3D 海湾机库黄铜刻度转台（悬立灯塔海湾上方，远景直面地中海晴空与石拱门）
const hangarTurntable = factory.createHangarTurntable();
hangarTurntable.position.copy(HANGAR_ORIGIN).add(new THREE.Vector3(0, -1.65, 0));
stage.scene.add(hangarTurntable);

// 预先实例化全部 3 架玩家战机供机库零延迟切换与启动 PSO 预热
const playerPlanes = {};
for (let i = 0; i < PLANE_CONFIGS.length; i++) {
  const cfg = PLANE_CONFIGS[i];
  const plane = factory.createPlayerAircraft(cfg.id);
  plane.root.visible = i === 0;
  stage.scene.add(plane.root);
  playerPlanes[cfg.id] = plane;
}

// 运行态状态
let mode = 'hangar'; // 'hangar' | 'flight' | 'victory' | 'defeat'
let activePlaneId = 'kestrel';
let activePlane = playerPlanes[activePlaneId];
let atmosphereMode = 'day'; // 'day' | 'dusk'
let currentTheme = 'light';
let hostThemeReceived = false;
let paused = false;
let bestScore = 0;
let bestCombo = 1;
let bossDefeatedEver = false;
let lastDrawCalls = 0;
let cameraOverride = null;

// 机库轨道环视角度（与按钮严格互斥，暂停定格时亦可自由拖转预览）
let hangarAzimuth = 0.62;
let hangarElevation = 0.34;
let hangarDragging = false;
let hangarDragX = 0;
let hangarDragY = 0;

const extraColliders = [boss.hullCollider];

// 装配 L3 黄铜航空 HUD
const hud = createBrassHud(hudLayer, {
  onSelectPlane: (planeId) => {
    audio.unlock();
    selectPlane(planeId, true);
  },
  onLaunch: () => {
    audio.unlock();
    startFlight(activePlaneId, 1);
  },
  onRestart: () => {
    audio.unlock();
    startFlight(activePlaneId, 1);
  },
  onReturnHangar: () => {
    audio.unlock();
    enterHangar(activePlaneId);
  },
  onToggleAtmosphere: () => {
    audio.unlock();
    const nextAtmo = atmosphereMode === 'day' ? 'dusk' : 'day';
    setThemeAndAtmosphere(nextAtmo === 'dusk' ? 'dark' : 'light', nextAtmo, false);
  },
  onToggleMute: () => {
    audio.unlock();
    audio.setMuted(!audio.isMuted());
    hud.setAudioMuted(audio.isMuted());
  },
  onTogglePause: () => {
    setPausedState(!paused);
  },
  onTouchBarrelRoll: () => {
    audio.unlock();
    tryBarrelRoll(0);
  },
  onTouchMissile: () => {
    audio.unlock();
    tryLaunchMissile();
  },
});

function setThemeAndAtmosphere(theme, atmo, immediate = false) {
  currentTheme = theme === 'dark' || theme === 'warm_beige' ? theme : 'light';
  atmosphereMode = atmo || (currentTheme === 'dark' ? 'dusk' : 'day');
  hud.setTheme(currentTheme);
  hud.setAtmosphereLabel(atmosphereMode);
  stage.setAtmosphere(atmosphereMode, immediate);
  if (paused) syncAndRender(0.016, true);
}

function selectPlane(planeId, persist = false) {
  if (!playerPlanes[planeId]) return;
  activePlane.root.visible = false;
  activePlane.setHighlighted(false);
  activePlaneId = planeId;
  activePlane = playerPlanes[activePlaneId];
  activePlane.root.visible = true;
  if (mode === 'hangar') {
    activePlane.setHighlighted(true);
    positionPlaneInHangar();
  }
  hud.setSelectedPlane(activePlaneId);
  if (persist) persistProfile();
  if (paused) syncAndRender(0.016, true);
}

function positionPlaneInHangar() {
  activePlane.root.position.copy(HANGAR_ORIGIN);
  activePlane.root.rotation.set(0.05, hangarAzimuth * 0.25, 0, 'YXZ');
}

function enterHangar(planeId = activePlaneId) {
  mode = 'hangar';
  paused = false;
  cameraOverride = null;
  hud.setPaused(false);
  audio.setPaused(false);
  stage.clearFlashes();
  vfx.reset(6);
  combat.reset(vfx);
  hangarTurntable.visible = true;
  selectPlane(planeId, false);
  positionPlaneInHangar();
  hud.setMode('hangar');
  if (cloudMistEl) cloudMistEl.style.opacity = '0';
}

function startFlight(planeId = activePlaneId, startWave = 1) {
  mode = 'flight';
  paused = false;
  cameraOverride = null;
  hud.setPaused(false);
  audio.setPaused(false);
  hangarTurntable.visible = false;
  selectPlane(planeId, true);
  activePlane.setHighlighted(false);
  stage.clearFlashes();
  world.resetGateCooldowns();
  flight.reset(activePlane.config);
  vfx.reset(activePlane.config.maxMissiles);
  combat.reset(vfx);
  combat.spawnWave(startWave, flight.state.pos, vfx, handleGameEvent);
  hud.setMode('flight');
  if (cloudMistEl) cloudMistEl.style.opacity = '0';
}

function setPausedState(nextPaused) {
  paused = Boolean(nextPaused);
  hud.setPaused(paused);
  audio.setPaused(paused);
  if (paused) syncAndRender(0.016, true);
}

function persistProfile() {
  if (!sdk?.saveState) return;
  sdk.saveState({
    version: SAVE_VERSION,
    planeId: activePlaneId,
    bestScore,
    bestCombo,
    bossDefeatedEver,
  });
}

function finishMatch(isVictory) {
  if (mode !== 'flight') return;
  mode = isVictory ? 'victory' : 'defeat';
  const finalScore = combat.state.score;
  if (finalScore > bestScore) bestScore = finalScore;
  if (combat.state.maxCombo > bestCombo) bestCombo = combat.state.maxCombo;
  if (isVictory) bossDefeatedEver = true;

  persistProfile();
  if (sdk?.submitScore) {
    sdk.submitScore({
      score: finalScore,
      wave: combat.state.wave,
      kills: combat.state.kills,
      maxCombo: combat.state.maxCombo,
      bossDefeated: isVictory,
      planeId: activePlaneId,
    });
  }
  hud.showDebrief(isVictory, {
    score: finalScore,
    bestScore,
    kills: combat.state.kills,
    maxCombo: combat.state.maxCombo,
  });
}

function handleGameEvent(type, payload) {
  if (type === 'gun_fire') {
    audio.playGunShot(payload?.heat || 0);
  } else if (type === 'lock_tick') {
    audio.playLockTick(Boolean(payload?.locked));
  } else if (type === 'missile_launch') {
    audio.playMissileLaunch();
  } else if (type === 'flak_burst') {
    audio.playFlakBoom();
  } else if (type === 'explosion') {
    audio.playExplosion(payload?.scale || 1.0);
  } else if (type === 'pickup') {
    audio.playChime(false);
  } else if (type === 'arch_pass') {
    audio.playChime(true);
    combat.addScore(300, 'ARCH FLY-THROUGH!', payload?.pos, handleGameEvent);
  } else if (type === 'boss_horn') {
    audio.playBossHorn();
  } else if (type === 'wave_banner') {
    hud.showBanner(payload?.title || '', 3.0);
  } else if (type === 'score_pop') {
    hud.showScorePop(`${payload.label} +${payload.points}`, 1.25);
  } else if (type === 'boss_shield_down') {
    hud.showBanner('主舰桥护盾碎裂 · 全力直捣核心！', 3.2);
  } else if (type === 'victory') {
    finishMatch(true);
  }
}

// 键盘与指针输入路由（严格隔离 [data-hud-interactive]）
const keys = new Set();
let mouseFire = false;
let mouseRoll = 0;
let mousePitch = 0;
let mouseSteerActive = false;

function tryBarrelRoll(dirHint) {
  if (mode !== 'flight' || paused) return;
  if (flight.triggerBarrelRoll(dirHint)) {
    vfx.breakEnemyMissileLocks();
    audio.playBarrelRoll();
  }
}

function tryLaunchMissile() {
  if (mode !== 'flight' || paused) return;
  vfx.firePlayerMissileVolley(
    flight.state,
    activePlane.config,
    combat.state.lockTarget,
    combat.state.secondaryTargets,
    handleGameEvent,
  );
}

window.addEventListener('keydown', (e) => {
  if (e.key === 'F11') return;
  audio.unlock();
  keys.add(e.code);

  if (e.code === 'Escape' || e.code === 'KeyP') {
    if (mode === 'flight') setPausedState(!paused);
    return;
  }
  if (mode === 'hangar') {
    if (e.code === 'Digit1') selectPlane('kestrel', true);
    else if (e.code === 'Digit2') selectPlane('anvil', true);
    else if (e.code === 'Digit3') selectPlane('swallow', true);
    else if (e.code === 'Enter' || e.code === 'Space') {
      startFlight(activePlaneId, 1);
      e.preventDefault();
    }
    return;
  }
  if (mode === 'flight' && !paused) {
    if (e.code === 'Space') {
      const dir = keys.has('KeyD') || keys.has('ArrowRight') ? 1 : keys.has('KeyA') || keys.has('ArrowLeft') ? -1 : 0;
      tryBarrelRoll(dir);
      e.preventDefault();
    } else if (e.code === 'KeyK') {
      tryLaunchMissile();
    }
  }
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
});

canvas.addEventListener('pointerdown', (e) => {
  if (e.target && e.target.closest && e.target.closest('[data-hud-interactive]')) return;
  audio.unlock();
  if (mode === 'hangar') {
    hangarDragging = true;
    hangarDragX = e.clientX;
    hangarDragY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
    return;
  }
  if (mode === 'flight' && !paused) {
    if (e.button === 0) mouseFire = true;
    if (e.button === 2) tryLaunchMissile();
  }
});

canvas.addEventListener('pointermove', (e) => {
  if (mode === 'hangar' && hangarDragging) {
    const dx = e.clientX - hangarDragX;
    const dy = e.clientY - hangarDragY;
    hangarDragX = e.clientX;
    hangarDragY = e.clientY;
    hangarAzimuth -= dx * 0.0085;
    hangarElevation = clamp(hangarElevation + dy * 0.0055, 0.08, 0.92);
    if (paused) syncAndRender(0.016, true);
    return;
  }
  if (mode === 'flight' && !paused && e.pointerType === 'mouse') {
    mouseSteerActive = true;
    const nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
    const ny = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
    mouseRoll = Math.abs(nx) < 0.09 ? 0 : clamp(nx * 1.15, -1, 1);
    mousePitch = Math.abs(ny) < 0.09 ? 0 : clamp(-ny * 1.15, -1, 1);
  }
});

const stopPointer = (e) => {
  if (hangarDragging) {
    hangarDragging = false;
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
  }
  if (e.button === 0) mouseFire = false;
};
window.addEventListener('pointerup', stopPointer);
window.addEventListener('pointercancel', stopPointer);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

function resizeAll() {
  stage.resize(window.innerWidth, window.innerHeight);
  if (paused) syncAndRender(0.016, true);
}
window.addEventListener('resize', resizeAll);
resizeAll();

// 启动一次性全管线 PSO 预热（3 战机 + 3 类敌机 + Boss 6 破坏态 + 全部对象池）
stage.warmupPipeline([
  ...world.warmupObjects,
  ...vfx.warmupObjects,
  ...combat.warmupObjects,
  ...boss.warmupObjects,
  hangarTurntable,
  playerPlanes.kestrel.root,
  playerPlanes.anvil.root,
  playerPlanes.swallow.root,
]);

// GP_GAME_SDK v1 全生命周期闭环接入
if (sdk) {
  sdk.onPause?.(() => setPausedState(true));
  sdk.onResume?.(() => setPausedState(false));
  sdk.onRestart?.(() => {
    if (mode === 'hangar') startFlight(activePlaneId, 1);
    else startFlight(activePlaneId, 1);
  });
  sdk.onAudioChange?.((cfg) => {
    if (!cfg) return;
    if (typeof cfg.muted === 'boolean') {
      audio.setMuted(cfg.muted);
      hud.setAudioMuted(cfg.muted);
    }
    if (typeof cfg.volume === 'number') {
      audio.setVolume(cfg.volume);
    }
  });
  sdk.onThemeChange?.((theme) => {
    hostThemeReceived = true;
    const t = theme === 'dark' || theme === 'warm_beige' ? theme : 'light';
    setThemeAndAtmosphere(t, t === 'dark' ? 'dusk' : 'day', false);
  });

  // 读取历史战绩与偏好战机（宿主主题优先，不覆盖已生效主题）
  Promise.resolve(sdk.loadState?.())
    .then((saved) => {
      if (!saved || typeof saved !== 'object') return;
      if (typeof saved.bestScore === 'number') bestScore = Math.max(bestScore, saved.bestScore);
      if (typeof saved.bestCombo === 'number') bestCombo = Math.max(bestCombo, saved.bestCombo);
      if (typeof saved.bossDefeatedEver === 'boolean') bossDefeatedEver = saved.bossDefeatedEver;
      if (typeof saved.planeId === 'string' && playerPlanes[saved.planeId] && mode === 'hangar') {
        selectPlane(saved.planeId, false);
      }
      if (!hostThemeReceived && saved.theme) {
        setThemeAndAtmosphere(saved.theme, saved.theme === 'dark' ? 'dusk' : 'day', true);
      }
    })
    .catch(() => {});
}

// 默认开屏即 3D 机库选机高光舞台
setThemeAndAtmosphere('light', 'day', true);
enterHangar('kestrel');

const _wingL = new THREE.Vector3();
const _wingR = new THREE.Vector3();
const _sunDir = new THREE.Vector3();
const _input = { roll: 0, pitch: 0, boost: false, brake: false };
const _whiteRibbon = [0.99, 0.98, 0.93];
const _goldRibbon = [1.0, 0.86, 0.42];
const _hudTargets = [];

let lastTime = performance.now();
let accum = 0;
let elapsed = 0;
let fpsFrames = 0;
let fpsAccumMs = 0;
let rafId = 0;

function sampleFlightInput() {
  let r = 0;
  let p = 0;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) r -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) r += 1;
  if (keys.has('KeyW') || keys.has('ArrowUp')) p += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) p -= 1;

  if (r === 0 && p === 0 && (Math.abs(hud.touchState.roll) > 0.02 || Math.abs(hud.touchState.pitch) > 0.02)) {
    r = hud.touchState.roll;
    p = hud.touchState.pitch;
  } else if (r === 0 && p === 0 && mouseSteerActive) {
    r = mouseRoll;
    p = mousePitch;
  }

  _input.roll = clamp(r, -1, 1);
  _input.pitch = clamp(p, -1, 1);
  _input.boost = keys.has('ShiftLeft') || keys.has('ShiftRight') || hud.touchState.boost;
  _input.brake = keys.has('ControlLeft') || keys.has('ControlRight');
}

function stepSimulationFixed(fixedDt) {
  if (mode !== 'flight') return;
  const stepDt = fixedDt * combat.state.timeScale;
  const hitStopped = combat.stepFixed(stepDt, flight, world, vfx, stage, handleGameEvent);
  if (!hitStopped) {
    flight.stepFixed(stepDt, _input, world, extraColliders, handleGameEvent);
    const firing = mouseFire || keys.has('KeyJ') || hud.touchState.fire;
    vfx.tryFirePlayerGun(stepDt, firing, flight.state, activePlane.config, handleGameEvent);

    const tips = activePlane.config.wingTips;
    _wingL.set(tips[0][0], tips[0][1], tips[0][2]).applyQuaternion(flight.state.quat).add(flight.state.pos);
    _wingR.set(tips[1][0], tips[1][1], tips[1][2]).applyQuaternion(flight.state.quat).add(flight.state.pos);
    const col = flight.state.isBoosting ? _goldRibbon : _whiteRibbon;
    const width = flight.state.isBoosting ? 0.34 : 0.2;
    vfx.pushRibbonSample(0, stepDt, _wingL.x, _wingL.y, _wingL.z, flight.state.right.x, flight.state.right.y, flight.state.right.z, col, width, 0.9);
    vfx.pushRibbonSample(1, stepDt, _wingR.x, _wingR.y, _wingR.z, flight.state.right.x, flight.state.right.y, flight.state.right.z, col, width, 0.9);

    if (flight.state.hp <= 0) {
      vfx.spawnExplosion(flight.state.pos, 1.8, stage, handleGameEvent);
      finishMatch(false);
    }
  }
}

function syncAndRender(renderDt, forceShadow = false) {
  const scaledDt = renderDt * (mode === 'flight' ? combat.state.timeScale : 1.0);
  if (mode === 'hangar') {
    if (!hangarDragging && !paused) hangarAzimuth += renderDt * 0.22;
    activePlane.root.position.copy(HANGAR_ORIGIN);
    activePlane.root.rotation.set(0.05, hangarAzimuth * 0.28, 0.03 * Math.sin(elapsed * 1.4), 'YXZ');
    activePlane.updateVisuals(renderDt, elapsed, 0.35, 0, 0, 0);

    const aspect = stage.camera.aspect || 1.777;
    const dist = aspect < 0.85 ? 11.4 : 8.6;
    const camX = HANGAR_ORIGIN.x + Math.sin(hangarAzimuth) * Math.cos(hangarElevation) * dist;
    const camY = HANGAR_ORIGIN.y + Math.sin(hangarElevation) * dist + 0.5;
    const camZ = HANGAR_ORIGIN.z + Math.cos(hangarAzimuth) * Math.cos(hangarElevation) * dist;
    stage.camera.fov = 44;
    stage.camera.updateProjectionMatrix();
    stage.camera.position.set(camX, camY, camZ);
    stage.camera.lookAt(HANGAR_ORIGIN.x, HANGAR_ORIGIN.y + 0.15, HANGAR_ORIGIN.z);
    stage.update(renderDt, HANGAR_ORIGIN);
  } else {
    if (!cameraOverride) {
      activePlane.root.position.copy(flight.state.pos);
      activePlane.root.quaternion.copy(flight.state.quat);
      activePlane.updateVisuals(
        scaledDt,
        elapsed,
        flight.state.throttle01,
        flight.state.boostBlend,
        flight.state.lastRollInput,
        flight.state.lastPitchInput,
      );
      flight.syncCamera(stage.camera, renderDt, elapsed, forceShadow);
      stage.update(renderDt, flight.state.pos);
    } else {
      stage.camera.fov = cameraOverride.fov;
      stage.camera.updateProjectionMatrix();
      stage.camera.position.copy(cameraOverride.pos);
      stage.camera.lookAt(cameraOverride.look);
      stage.update(renderDt, cameraOverride.look);
    }
    combat.syncVisuals(scaledDt, elapsed);
    vfx.syncVisuals(elapsed, stage.camera, flight.state);

    if (cloudMistEl) {
      cloudMistEl.style.opacity = String(world.sampleCloudMist(flight.state.pos).toFixed(3));
    }

    if (mode === 'flight') {
      combat.gatherLockableTargets(_hudTargets);
      hud.updateFlightHud(renderDt, {
        flightState: flight.state,
        gunState: vfx.gunState,
        combatState: combat.state,
        bossStatus: boss.getHudStatus(),
        targets: _hudTargets,
        incomingMissile: vfx.hasIncomingEnemyMissile(),
        camera: stage.camera,
        viewW: window.innerWidth,
        viewH: window.innerHeight,
      });
    }
  }

  stage.getSunDirection(_sunDir);
  world.update(scaledDt, elapsed, stage.getDuskMix(), _sunDir);
  audio.updateEngine(mode === 'flight' && !paused, flight.state.throttle01, flight.state.boostBlend, flight.state.pitch);
  lastDrawCalls = stage.render(forceShadow);
}

// 仅在 URL 含 ?autotest=1 时挂载只读 8 视角验收挂钩
if (new URLSearchParams(window.location.search).get('autotest') === '1') {
  installAutotestHook({
    stage,
    world,
    flight,
    vfx,
    combat,
    boss,
    hud,
    playerPlanes,
    setThemeAndAtmosphere,
    enterHangar,
    startFlight,
    setHangarOrbit: (az, el) => {
      hangarAzimuth = az;
      hangarElevation = el;
    },
    setCameraOverride: (ov) => {
      cameraOverride = ov;
    },
    getMode: () => mode,
    getActivePlane: () => activePlane,
    getAtmosphere: () => atmosphereMode,
    getLastDrawCalls: () => lastDrawCalls,
    stepSimulationFixed,
    syncAndRender,
  });
}

function tick(now) {
  rafId = requestAnimationFrame(tick);
  const rawMs = now - lastTime;
  lastTime = now;

  if (paused) return;

  const frameDt = Math.min(MAX_FRAME_DT, Math.max(0.001, rawMs * 0.001));
  elapsed += frameDt * (mode === 'flight' ? combat.state.timeScale : 1.0);

  if (mode === 'flight') {
    sampleFlightInput();
    accum += frameDt;
    while (accum >= FIXED_DT) {
      accum -= FIXED_DT;
      stepSimulationFixed(FIXED_DT);
    }
  }

  syncAndRender(frameDt, false);
  stage.adjustDpr(rawMs);

  // 向平台定期上报真实 FPS、帧耗时与真实全帧 DrawCall
  fpsFrames += 1;
  fpsAccumMs += rawMs;
  if (fpsAccumMs >= 500) {
    const fps = Math.round((fpsFrames * 1000) / Math.max(1, fpsAccumMs));
    const frameTimeMs = +(fpsAccumMs / Math.max(1, fpsFrames)).toFixed(1);
    sdk?.reportTelemetry?.({ fps, frameTimeMs, drawCalls: lastDrawCalls });
    fpsFrames = 0;
    fpsAccumMs = 0;
  }
}

rafId = requestAnimationFrame(tick);

window.addEventListener('pagehide', () => {
  cancelAnimationFrame(rafId);
  audio.dispose();
  world.dispose();
  factory.dispose();
  vfx.dispose();
  boss.dispose();
  stage.dispose();
  gradientTex.dispose();
});
