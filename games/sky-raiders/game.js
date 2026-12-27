/**
 * L4 柴油朋克空战王牌（Sky Raiders）完整主编排入口
 * 职责边界：统筹 3D 海湾机库黄铜齿轮转台、Wave 1–3 与《利维坦号》Boss 空战循环、结算态持续演播爆炸、
 * 启动全父链 PSO 预热、GP_GAME_SDK v1 完整契约（三参 submitScore / frameMs 遥测 / 宿主状态优先同步）与全量释放。
 */
import * as THREE from 'three';
import { clamp, FIXED_DT, MAX_FRAME_DT } from './src/skyMath.js';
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
const HANGAR_ORIGIN = new THREE.Vector3(0, 38, -28);

const canvas = document.getElementById('game-canvas');
const cloudMistEl = document.getElementById('cloud-mist');
const hudLayer = document.getElementById('hud-layer');
const sdk = window.GamePlatform || null;

// 初始化 L0–L3 模块（统一共享 celUniforms 实现三段赛璐璐、黄昏暖橙轮廓光与地平雾同步）
const stage = createStageAtmosphere(canvas);
const world = createArchipelagoWorld(stage.celUniforms);
const factory = createAircraftFactory(stage.celUniforms);
const flight = createFlightController();
const vfx = createVfxAndWeapons(stage.celUniforms);
const boss = createLeviathanBoss(stage.celUniforms);
const combat = createCombatDirector(factory, boss);
const audio = createSkyAudio();

stage.scene.add(world.group, vfx.group, combat.group, boss.root);

const hangarTurntable = factory.createHangarTurntable();
hangarTurntable.position.copy(HANGAR_ORIGIN).add(new THREE.Vector3(0, -1.65, 0));
stage.scene.add(hangarTurntable);

const playerPlanes = {};
for (let i = 0; i < PLANE_CONFIGS.length; i++) {
  const cfg = PLANE_CONFIGS[i];
  const plane = factory.createPlayerAircraft(cfg.id);
  plane.root.visible = i === 0;
  stage.scene.add(plane.root);
  playerPlanes[cfg.id] = plane;
}

let mode = 'hangar'; // 'hangar' | 'flight' | 'victory' | 'defeat'
let activePlaneId = 'kestrel';
let activePlane = playerPlanes[activePlaneId];
let atmosphereMode = 'day';
let currentTheme = 'light';
let hostThemeReceived = Boolean(document.documentElement.dataset.gpTheme);
let paused = false;
let bestScore = 0;
let bestCombo = 1;
let bossDefeatedEver = false;
let lastDrawCalls = 0;
let cameraOverride = null;

// 机库默认前侧 3/4 偏侧仰视，桨盘偏置右侧清晰露出猩红机身、座舱与双翼涂装，背景为澄澈晴空
let hangarAzimuth = 2.08;
let hangarElevation = 0.08;
let hangarDragging = false;
let hangarDragX = 0;
let hangarDragY = 0;

const extraColliders = [boss.hullCollider];

// 键鼠输入状态（切换模式/按下键盘/离屏/失焦时均清零鼠标残留偏移，确保松手临界阻尼回正）
const keys = new Set();
let mouseFire = false;
let mouseRoll = 0;
let mousePitch = 0;
let mouseSteerActive = false;

function clearMouseSteer() {
  mouseSteerActive = false;
  mouseRoll = 0;
  mousePitch = 0;
  mouseFire = false;
}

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
  if (paused) syncAndRender(0.016);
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
  if (paused) syncAndRender(0.016);
}

function positionPlaneInHangar() {
  activePlane.root.position.copy(HANGAR_ORIGIN);
  activePlane.root.rotation.set(0.04, (hangarAzimuth - 2.08) * 0.25, 0, 'YXZ');
}

function enterHangar(planeId = activePlaneId) {
  mode = 'hangar';
  paused = false;
  cameraOverride = null;
  clearMouseSteer();
  hud.resetTouchInput();
  hud.setPaused(false);
  audio.setPaused(false);
  stage.clearFlashes();
  vfx.reset(6);
  combat.reset(vfx);
  hangarTurntable.visible = true;
  hud.clearTransientOverlays();
  selectPlane(planeId, false);
  positionPlaneInHangar();
  hud.setMode('hangar');
  if (cloudMistEl) cloudMistEl.style.opacity = '0';
}

function startFlight(planeId = activePlaneId, startWave = 1) {
  mode = 'flight';
  paused = false;
  cameraOverride = null;
  clearMouseSteer();
  hud.resetTouchInput();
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
  hud.clearTransientOverlays();
  combat.spawnWave(startWave, flight.state.pos, vfx, handleGameEvent);
  hud.setMode('flight');
  if (cloudMistEl) cloudMistEl.style.opacity = '0';
}

function setPausedState(nextPaused) {
  paused = Boolean(nextPaused);
  if (paused) {
    clearMouseSteer();
    hud.resetTouchInput();
  }
  hud.setPaused(paused);
  audio.setPaused(paused);
  if (paused) syncAndRender(0.016);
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
  clearMouseSteer();
  hud.resetTouchInput();
  const finalScore = combat.state.score;
  if (finalScore > bestScore) bestScore = finalScore;
  if (combat.state.maxCombo > bestCombo) bestCombo = combat.state.maxCombo;
  if (isVictory) bossDefeatedEver = true;

  persistProfile();
  if (sdk?.submitScore) {
    const label = isVictory
      ? `击毁利维坦号 · ${activePlane.config.name}`
      : `Wave ${combat.state.wave} · ${activePlane.config.name}`;
    sdk.submitScore(finalScore, label, {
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
  } else if (type === 'player_hit' || type === 'scrape_rock') {
    audio.playHitImpact();
  } else if (type === 'enemy_missile_alert') {
    audio.playMissileWarning();
  } else if (type === 'wave_banner') {
    hud.showBanner(payload?.title || '', 2.8);
  } else if (type === 'score_pop') {
    hud.showScorePop(`${payload.label} +${payload.points}`, 1.25);
  } else if (type === 'boss_shield_down') {
    hud.showBanner('主舰桥护盾碎裂 · 全力直捣核心！', 3.2);
  } else if (type === 'victory') {
    finishMatch(true);
  }
}

function tryBarrelRoll(dirHint) {
  if (mode !== 'flight' || paused) return;
  if (flight.triggerBarrelRoll(dirHint)) {
    vfx.breakEnemyMissileLocks();
    audio.playBarrelRoll();
  }
}

function tryLaunchMissile() {
  if (mode !== 'flight' || paused) return;
  // 严格门控：仅红框 LOCKED 时启用比例导引，未锁红直线盲射
  const lockedPrimary = combat.state.locked ? combat.state.lockTarget : null;
  vfx.firePlayerMissileVolley(
    flight.state,
    activePlane.config,
    lockedPrimary,
    combat.state.locked ? combat.state.secondaryTargets : [],
    handleGameEvent,
  );
}

window.addEventListener('keydown', (e) => {
  if (e.key === 'F11') return;
  audio.unlock();
  keys.add(e.code);

  // 按下键盘方向操控即解除鼠标指向残留，保证松开 WASD 严格临界阻尼回平
  if (
    e.code === 'KeyW' || e.code === 'KeyA' || e.code === 'KeyS' || e.code === 'KeyD' ||
    e.code === 'ArrowUp' || e.code === 'ArrowDown' || e.code === 'ArrowLeft' || e.code === 'ArrowRight'
  ) {
    mouseSteerActive = false;
    mouseRoll = 0;
    mousePitch = 0;
  }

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

window.addEventListener('blur', () => {
  keys.clear();
  clearMouseSteer();
  hud.resetTouchInput();
});

canvas.addEventListener('pointerleave', () => {
  if (mode === 'flight') clearMouseSteer();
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
  if (e.target && e.target.closest && e.target.closest('[data-hud-interactive]')) {
    if (mode === 'flight') {
      mouseSteerActive = false;
      mouseRoll = 0;
      mousePitch = 0;
    }
    return;
  }
  if (mode === 'hangar' && hangarDragging) {
    const dx = e.clientX - hangarDragX;
    const dy = e.clientY - hangarDragY;
    hangarDragX = e.clientX;
    hangarDragY = e.clientY;
    hangarAzimuth -= dx * 0.0085;
    hangarElevation = clamp(hangarElevation + dy * 0.0055, 0.06, 0.85);
    if (paused) syncAndRender(0.016);
    return;
  }
  if (mode === 'flight' && !paused && e.pointerType === 'mouse') {
    const nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
    const ny = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
    const inDeadzone = Math.abs(nx) < 0.1 && Math.abs(ny) < 0.1;
    mouseSteerActive = !inDeadzone;
    mouseRoll = Math.abs(nx) < 0.1 ? 0 : clamp(nx * 1.15, -1, 1);
    mousePitch = Math.abs(ny) < 0.1 ? 0 : clamp(-ny * 1.15, -1, 1);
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
  if (paused) syncAndRender(0.016);
}
window.addEventListener('resize', resizeAll);
resizeAll();

// 启动一次性全管线 PSO 预热（含机库选中黄铜描边与全部隐藏父链下的 3 类敌机 + Boss 6 破坏态）
playerPlanes.kestrel.setHighlighted(true);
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
playerPlanes.kestrel.setHighlighted(false);

// GP_GAME_SDK v1 全生命周期闭环与初始宿主状态同步
const initTheme = sdk?.getTheme?.() || document.documentElement.dataset.gpTheme || 'light';
setThemeAndAtmosphere(initTheme, initTheme === 'dark' ? 'dusk' : 'day', true);
if (sdk?.isMuted?.()) {
  audio.setMuted(true);
  hud.setAudioMuted(true);
}
if (typeof sdk?.getRawVolume?.() === 'number') {
  audio.setVolume(sdk.getRawVolume());
}

if (sdk) {
  sdk.onPause?.(() => setPausedState(true));
  sdk.onResume?.(() => setPausedState(false));
  sdk.onRestart?.(() => startFlight(activePlaneId, 1));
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

enterHangar('kestrel');
if (sdk?.isPaused?.()) setPausedState(true);

const _wingL = new THREE.Vector3();
const _wingR = new THREE.Vector3();
const _exhaustPos = new THREE.Vector3();
const _input = { roll: 0, pitch: 0, boost: false, brake: false };
const _dayRibbon = [1.0, 0.957, 0.878]; // #FFF4E0
const _duskRibbon = [1.0, 0.753, 0.541]; // #FFC08A
const _hudTargets = [];
const _hudData = {
  flightState: flight.state,
  gunState: vfx.gunState,
  combatState: combat.state,
  bossStatus: null,
  targets: _hudTargets,
  incomingMissile: false,
  camera: stage.camera,
  viewW: 1280,
  viewH: 720,
};

let lastTime = performance.now();
let accum = 0;
let elapsed = 0;
let exhaustSmokeAccum = 0;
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
  // 胜负结算态继续演播爆炸火球/黑烟/碎片，避免弹窗后方死帧悬停
  if (mode === 'victory' || mode === 'defeat') {
    vfx.stepFixed(fixedDt, null);
    return;
  }
  if (mode !== 'flight') return;

  const stepDt = fixedDt * combat.state.timeScale;
  const hitStopped = combat.stepFixed(stepDt, flight, world, vfx, stage, handleGameEvent);
  if (!hitStopped) {
    flight.stepFixed(stepDt, _input, world, extraColliders, handleGameEvent);
    const firing = mouseFire || keys.has('KeyJ') || hud.touchState.fire;
    vfx.tryFirePlayerGun(stepDt, firing, flight.state, activePlane.config, handleGameEvent);

    // 仅在加力或大坡度机动时拉出细锥形翼尖涡流带（晴空 #FFF4E0 / 黄昏 #FFC08A）
    const highLoad = flight.state.isBoosting || Math.abs(flight.state.roll) > 0.22 || flight.state.barrelTimer > 0;
    if (highLoad) {
      const tips = activePlane.config.wingTips;
      _wingL.set(tips[0][0], tips[0][1], tips[0][2]).applyQuaternion(flight.state.quat).add(flight.state.pos);
      _wingR.set(tips[1][0], tips[1][1], tips[1][2]).applyQuaternion(flight.state.quat).add(flight.state.pos);
      const col = atmosphereMode === 'dusk' ? _duskRibbon : _dayRibbon;
      const width = flight.state.isBoosting ? 0.11 : 0.082;
      vfx.pushRibbonSample(0, stepDt, _wingL.x, _wingL.y, _wingL.z, flight.state.right.x, flight.state.right.y, flight.state.right.z, col, width, 0.46);
      vfx.pushRibbonSample(1, stepDt, _wingR.x, _wingR.y, _wingR.z, flight.state.right.x, flight.state.right.y, flight.state.right.z, col, width, 0.46);
    }

    // 柴油加力时自机头两侧排气管轻吐少量暖棕烟团
    if (flight.state.isBoosting) {
      exhaustSmokeAccum += stepDt;
      if (exhaustSmokeAccum >= 0.075) {
        exhaustSmokeAccum -= 0.075;
        _exhaustPos.set(0.55 * (Math.random() < 0.5 ? -1 : 1), 0.02, -0.85).applyQuaternion(flight.state.quat).add(flight.state.pos);
        vfx.spawnSmoke(_exhaustPos.x, _exhaustPos.y, _exhaustPos.z, -flight.state.forward.x * 6, 1.2, -flight.state.forward.z * 6, 0.28, 0.85, 0.55, '#7a6350');
      }
    }

    if (flight.state.hp <= 0) {
      activePlane.root.visible = false;
      vfx.spawnExplosion(flight.state.pos, 1.8, stage, handleGameEvent);
      finishMatch(false);
    }
  }
}

function syncAndRender(renderDt, immediateCam = false) {
  const scaledDt = renderDt * (mode === 'flight' ? combat.state.timeScale : 1.0);
  if (mode === 'hangar') {
    if (!hangarDragging && !paused) hangarAzimuth += renderDt * 0.2;
    activePlane.root.position.copy(HANGAR_ORIGIN);
    activePlane.root.rotation.set(0.04, (hangarAzimuth - 2.08) * 0.25, 0.025 * Math.sin(elapsed * 1.4), 'YXZ');
    activePlane.updateVisuals(renderDt, elapsed, 0.35, 0, 0, 0);

    const aspect = stage.camera.aspect || 1.777;
    const dist = aspect < 0.85 ? 11.2 : 8.6;
    const camX = HANGAR_ORIGIN.x + Math.sin(hangarAzimuth) * Math.cos(hangarElevation) * dist;
    const camY = HANGAR_ORIGIN.y + Math.sin(hangarElevation) * dist - 0.15;
    const camZ = HANGAR_ORIGIN.z + Math.cos(hangarAzimuth) * Math.cos(hangarElevation) * dist;
    stage.camera.fov = 44;
    stage.camera.updateProjectionMatrix();
    stage.camera.position.set(camX, camY, camZ);
    // 机库镜头微仰对准机身上沿，使猩红双翼机背景落入晴空与海面
    stage.camera.lookAt(HANGAR_ORIGIN.x, HANGAR_ORIGIN.y + 0.62, HANGAR_ORIGIN.z);
  } else {
    if (!cameraOverride) {
      if (mode === 'flight') {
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
      }
      flight.syncCamera(stage.camera, renderDt, elapsed, immediateCam);
    } else {
      stage.camera.fov = cameraOverride.fov;
      stage.camera.updateProjectionMatrix();
      stage.camera.position.copy(cameraOverride.pos);
      stage.camera.lookAt(cameraOverride.look);
    }
    combat.syncVisuals(scaledDt, elapsed);
    vfx.syncVisuals(elapsed, stage.camera, mode === 'flight' ? flight.state : null);

    if (cloudMistEl) {
      cloudMistEl.style.opacity = mode === 'flight' ? String(world.sampleCloudMist(flight.state.pos).toFixed(3)) : '0';
    }

    if (mode === 'flight') {
      combat.gatherLockableTargets(_hudTargets);
      _hudData.bossStatus = boss.getHudStatus();
      _hudData.incomingMissile = vfx.hasIncomingEnemyMissile();
      _hudData.viewW = window.innerWidth;
      _hudData.viewH = window.innerHeight;
      hud.updateFlightHud(renderDt, _hudData);
    }
  }

  stage.update(renderDt, elapsed);
  world.update(scaledDt, stage.getDuskMix());
  audio.updateEngine(mode === 'flight' && !paused, flight.state.throttle01, flight.state.boostBlend, flight.state.pitch);
  lastDrawCalls = stage.render();
}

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

  if (mode === 'flight') sampleFlightInput();
  if (mode === 'flight' || mode === 'victory' || mode === 'defeat') {
    accum += frameDt;
    while (accum >= FIXED_DT) {
      accum -= FIXED_DT;
      stepSimulationFixed(FIXED_DT);
    }
  }

  syncAndRender(frameDt, false);
  stage.adjustDpr(rawMs);

  fpsFrames += 1;
  fpsAccumMs += rawMs;
  if (fpsAccumMs >= 500) {
    const fps = Math.round((fpsFrames * 1000) / Math.max(1, fpsAccumMs));
    const frameMs = +(fpsAccumMs / Math.max(1, fpsFrames)).toFixed(1);
    sdk?.reportTelemetry?.({ fps, frameMs, drawCalls: lastDrawCalls });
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
});
