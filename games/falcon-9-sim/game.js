/**
 * L4 猎鹰九号发射与回收（Falcon 9 Sim）顶层主编排入口
 * 职责边界：协调固定 1/120s 物理子步与 1×/2×/4× 倍速、5 导演机位与自由轨道交互互斥、
 * 暂停定格期间的按需重绘、启动全父链 PSO 预热、GP_GAME_SDK v1 全钩子闭环与 pagehide 全显存释放。
 */
import { FIXED_DT, MAX_FRAME_DT, clamp } from './src/f9Constants.js';
import { createStageRenderer } from './src/stageRenderer.js';
import { createEarthAndSites } from './src/earthAndSites.js';
import { createFalcon9Vehicle } from './src/falcon9Vehicle.js';
import { createPlumeAndVfx } from './src/plumeAndVfx.js';
import { createFlightDynamics } from './src/flightDynamics.js';
import { createDirectorCameras } from './src/directorCameras.js';
import { createTelemetryHud } from './src/telemetryHud.js';
import { createSpaceAudio } from './src/spaceAudio.js';
import { installAutotestHook } from './src/autotestHook.js';

const rootEl = document.getElementById('game-root');
const canvasEl = document.getElementById('game-canvas');
const hudEl = document.getElementById('hud-layer');

const stage = createStageRenderer(canvasEl);
const sites = createEarthAndSites(stage.scene, stage.renderer);
const vehicle = createFalcon9Vehicle(stage.scene, stage.renderer);
const vfx = createPlumeAndVfx(stage.scene, vehicle);
const dynamics = createFlightDynamics();
const cameras = createDirectorCameras();
const audio = createSpaceAudio();

// 持久化状态与运行时交互态
let timeScale = 1;
let userPaused = false;
let hostPaused = false;
let scoreSubmittedForRun = false;
let recoveriesCount = 0;
let bestPrecisionScore = 0;
let preferredCamId = 1;
let currentTheme = 'light';
let simClockSec = 0;
let subAccum = 0;
let pausedRedrawFrames = 0;
let rafId = 0;
let lastNow = performance.now();
let telemetryAccumMs = 0;
let telemetryFrames = 0;

const engineWorldPos = { x: 0, y: 0, z: 0 };
const keysHeld = new Set();

function isEffectivelyPaused() {
  return userPaused || hostPaused;
}

function requestPausedRedraw(frames = 8) {
  pausedRedrawFrames = Math.max(pausedRedrawFrames, frames);
}

function persistUserState() {
  const gp = window.GamePlatform;
  if (!gp || typeof gp.saveState !== 'function') return;
  gp.saveState({
    version: 1,
    recoveries: recoveriesCount,
    bestScore: bestPrecisionScore,
    preferredCamId,
  }).catch(() => {});
}

function applyTheme(themeName) {
  const valid = themeName === 'dark' || themeName === 'warm_beige' ? themeName : 'light';
  currentTheme = valid;
  rootEl.dataset.theme = valid;
  requestPausedRedraw(2);
}

function handleSeekTime(targetT) {
  scoreSubmittedForRun = false;
  const snap = dynamics.seekToTime(targetT);
  const origin64 = cameras.update(snap, 0.016, simClockSec, isEffectivelyPaused());
  cameras.snapImmediate();
  const originSnapped = cameras.update(snap, 0.016, simClockSec, isEffectivelyPaused());
  sites.update(snap, originSnapped, simClockSec);
  vehicle.update(snap, originSnapped);
  vfx.rebuildForSnapshot(snap, originSnapped, simClockSec);
  audio.syncOnSeek(snap, cameras.getActiveCameraId());
  if (origin64) requestPausedRedraw(3);
}

function handleRelaunch() {
  scoreSubmittedForRun = false;
  subAccum = 0;
  dynamics.reset();
  const snap = dynamics.getSnapshot();
  cameras.snapImmediate();
  const origin64 = cameras.update(snap, 0.016, simClockSec, isEffectivelyPaused());
  sites.update(snap, origin64, simClockSec);
  vehicle.update(snap, origin64);
  vfx.rebuildForSnapshot(snap, origin64, simClockSec);
  audio.syncOnSeek(snap, cameras.getActiveCameraId());
  requestPausedRedraw(3);
}

function handleSelectCamera(camId) {
  preferredCamId = cameras.setActiveCamera(camId);
  persistUserState();
  requestPausedRedraw(4);
}

const hud = createTelemetryHud(hudEl, {
  onSelectCamera: (camId) => {
    audio.ensureUnlocked();
    handleSelectCamera(camId);
  },
  onSelectSpeed: (spd) => {
    audio.ensureUnlocked();
    timeScale = spd === 2 || spd === 4 ? spd : 1;
    requestPausedRedraw(2);
  },
  onTogglePause: () => {
    audio.ensureUnlocked();
    userPaused = !userPaused;
    audio.setPaused(isEffectivelyPaused());
    requestPausedRedraw(2);
  },
  onToggleManual: () => {
    audio.ensureUnlocked();
    dynamics.setManualMode(!dynamics.isManualMode());
    requestPausedRedraw(2);
  },
  onSeekTime: (targetT) => {
    audio.ensureUnlocked();
    handleSeekTime(targetT);
  },
  onRelaunch: () => {
    audio.ensureUnlocked();
    userPaused = false;
    audio.setPaused(isEffectivelyPaused());
    handleRelaunch();
  },
  onToggleMute: () => {
    audio.ensureUnlocked();
    audio.setAudioOptions({ muted: !audio.isMuted() });
    requestPausedRedraw(2);
  },
});

// ==================== 画布 5 号自由轨道交互（与 HUD 控件严格互斥） ====================
let orbitPointerId = null;
let lastPointerX = 0;
let lastPointerY = 0;

canvasEl.addEventListener('pointerdown', (e) => {
  if (e.target && e.target.closest && e.target.closest('[data-hud-interactive="true"]')) return;
  audio.ensureUnlocked();
  // 任意视角拖动画布自动切入 5 号自由轨道环绕，顺滑检视 360° 箭体与发射场
  if (cameras.getActiveCameraId() !== 5) {
    handleSelectCamera(5);
  }
  orbitPointerId = e.pointerId;
  lastPointerX = e.clientX;
  lastPointerY = e.clientY;
  canvasEl.setPointerCapture(e.pointerId);
  canvasEl.classList.add('is-dragging');
});

canvasEl.addEventListener('pointermove', (e) => {
  if (orbitPointerId !== e.pointerId) return;
  const dx = e.clientX - lastPointerX;
  const dy = e.clientY - lastPointerY;
  lastPointerX = e.clientX;
  lastPointerY = e.clientY;
  cameras.dragOrbit(dx, dy);
  requestPausedRedraw(14);
});

const endOrbitDrag = (e) => {
  if (orbitPointerId !== e.pointerId) return;
  orbitPointerId = null;
  canvasEl.classList.remove('is-dragging');
  if (canvasEl.hasPointerCapture(e.pointerId)) {
    canvasEl.releasePointerCapture(e.pointerId);
  }
};
canvasEl.addEventListener('pointerup', endOrbitDrag);
canvasEl.addEventListener('pointercancel', endOrbitDrag);

canvasEl.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    if (cameras.getActiveCameraId() !== 5) {
      handleSelectCamera(5);
    }
    cameras.zoomOrbit(e.deltaY);
    requestPausedRedraw(14);
  },
  { passive: false },
);

// ==================== 键盘快捷键与手动着陆微调（保留 F11 给平台沉浸全屏） ====================
function syncManualKeysToDynamics() {
  const ix = (keysHeld.has('KeyD') || keysHeld.has('ArrowRight') ? 1 : 0) - (keysHeld.has('KeyA') || keysHeld.has('ArrowLeft') ? 1 : 0);
  const iz = (keysHeld.has('KeyS') || keysHeld.has('ArrowDown') ? 1 : 0) - (keysHeld.has('KeyW') || keysHeld.has('ArrowUp') ? 1 : 0);
  const th = (keysHeld.has('ShiftLeft') || keysHeld.has('ShiftRight') ? 1 : 0) - (keysHeld.has('ControlLeft') || keysHeld.has('ControlRight') ? 1 : 0);
  dynamics.setManualInput(ix, iz, th);
}

window.addEventListener('keydown', (e) => {
  if (e.key === 'F11') return; // 严禁拦截平台全屏键
  audio.ensureUnlocked();
  keysHeld.add(e.code);
  syncManualKeysToDynamics();

  if (e.repeat) return;
  if (e.code >= 'Digit1' && e.code <= 'Digit5') {
    handleSelectCamera(Number(e.code.slice(5)));
  } else if (e.code === 'Space') {
    e.preventDefault();
    userPaused = !userPaused;
    audio.setPaused(isEffectivelyPaused());
    requestPausedRedraw(2);
  } else if (e.code === 'KeyR') {
    handleRelaunch();
  } else if (e.code === 'KeyM') {
    dynamics.setManualMode(!dynamics.isManualMode());
    requestPausedRedraw(2);
  }
});

window.addEventListener('keyup', (e) => {
  keysHeld.delete(e.code);
  syncManualKeysToDynamics();
});

// ==================== 窗口缩放、单步推进与主渲染管线 ====================
function handleResize() {
  const w = rootEl.clientWidth || window.innerWidth || 1280;
  const h = rootEl.clientHeight || window.innerHeight || 720;
  stage.resize(w, h);
  cameras.setAspect(w, h);
  requestPausedRedraw(3);
}

function stepSimulationFixed(dtSec) {
  subAccum += dtSec;
  let guard = 0;
  while (subAccum >= FIXED_DT && guard < 36) {
    dynamics.stepSubstep();
    subAccum -= FIXED_DT;
    guard += 1;
  }
  simClockSec += dtSec;
}

function renderImmediate(dtRender, frameMsSample = 16.6) {
  const snap = dynamics.getSnapshot();
  const paused = isEffectivelyPaused();
  const origin64 = cameras.update(snap, dtRender, simClockSec, paused);

  sites.update(snap, origin64, simClockSec);
  vehicle.update(snap, origin64);
  vfx.syncVisuals(snap, origin64, simClockSec, paused ? 0 : dtRender);
  vehicle.getEngineWorldPos(snap, engineWorldPos);
  stage.updateLighting(snap, origin64, engineWorldPos, snap.s1Throttle, cameras.getActiveCameraId(), simClockSec);

  const { width, height } = stage.getSize();
  const pipConfig = cameras.getPipConfig(snap, width, height);
  stage.renderFrame(cameras.mainCamera, pipConfig, frameMsSample);

  // 着陆成功首次上报 GP_GAME_SDK 三参 submitScore 与持久化回收计数
  if (snap.landed && !scoreSubmittedForRun) {
    scoreSubmittedForRun = true;
    recoveriesCount += 1;
    const sc = snap.landingResult.precisionScore;
    if (sc > bestPrecisionScore) bestPrecisionScore = sc;
    persistUserState();
    const gp = window.GamePlatform;
    if (gp && typeof gp.submitScore === 'function') {
      const label = `${snap.landingResult.grade} · 偏心 ${snap.landingResult.offsetMeters.toFixed(2)}m`;
      gp.submitScore(sc, label, {
        offsetMeters: snap.landingResult.offsetMeters,
        touchdownSpeedMs: snap.landingResult.touchdownSpeedMs,
        fuelRemainingPct: snap.landingResult.fuelRemainingPct,
        manualUsed: snap.landingResult.manualUsed,
      }).catch(() => {});
    }
  }

  hud.update(snap, {
    camId: cameras.getActiveCameraId(),
    timeScale,
    paused,
    manualMode: dynamics.isManualMode(),
    muted: audio.isMuted(),
    pipEnabled: pipConfig.enabled,
    recoveries: recoveriesCount,
    bestScore: bestPrecisionScore,
  });
  audio.update(snap, cameras.getActiveCameraId());
}

// ==================== GP_GAME_SDK v1 全钩子接入与启动 PSO 预热 ====================
const gp = window.GamePlatform;
const unsubs = [];
if (gp) {
  applyTheme(gp.getTheme?.() || 'light');
  audio.setAudioOptions({ muted: gp.isMuted?.() ?? false, volume: gp.getRawVolume?.() ?? 0.75 });
  unsubs.push(
    gp.onPause?.(() => {
      hostPaused = true;
      audio.setPaused(true);
    }),
    gp.onResume?.(() => {
      hostPaused = false;
      lastNow = performance.now();
      audio.setPaused(isEffectivelyPaused());
      requestPausedRedraw(2);
    }),
    gp.onRestart?.(() => {
      userPaused = false;
      audio.setPaused(isEffectivelyPaused());
      handleRelaunch();
    }),
    gp.onAudioChange?.((info) => {
      audio.setAudioOptions({ muted: info.muted, volume: info.rawVolume ?? info.volume });
      requestPausedRedraw(2);
    }),
    gp.onThemeChange?.((theme) => {
      applyTheme(theme);
    }),
  );
  gp.loadState?.()
    .then((saved) => {
      if (!saved || typeof saved !== 'object') return;
      if (typeof saved.recoveries === 'number') recoveriesCount = Math.max(0, Math.floor(saved.recoveries));
      if (typeof saved.bestScore === 'number') bestPrecisionScore = Math.max(0, Math.floor(saved.bestScore));
      if (typeof saved.preferredCamId === 'number') {
        preferredCamId = cameras.setActiveCamera(saved.preferredCamId);
        requestPausedRedraw(2);
      }
    })
    .catch(() => {});
}

handleResize();
window.addEventListener('resize', handleResize);

// 全父链 PSO 一次性预热，消除点火/云锥/分离/着陆首帧卡顿
stage.warmupPipeline(cameras.mainCamera, cameras.pipCamera, [
  ...sites.warmupNodes,
  ...vehicle.warmupNodes,
  ...vfx.warmupNodes,
]);
handleRelaunch();
renderImmediate(0.016, 16.6);

// 仅在 ?autotest=1 时挂载只读 8 视角验收挂钩
if (new URLSearchParams(window.location.search).get('autotest') === '1') {
  installAutotestHook({
    stepSimulationFixed,
    renderImmediate,
    seekToTime: handleSeekTime,
    setCamera: (id) => cameras.setActiveCamera(id),
    setCameraOverride: (ov) => cameras.setCameraOverride(ov),
    setHudHidden: (hidden) => hud.setHidden(hidden),
    setManualMode: (en) => dynamics.setManualMode(en),
    setPaused: (p) => {
      userPaused = Boolean(p);
      audio.setPaused(isEffectivelyPaused());
    },
    setTheme: applyTheme,
    getPhysicsSnapshot: () => dynamics.getSnapshot(),
    getActiveCameraId: () => cameras.getActiveCameraId(),
    getDrawCalls: () => stage.getDrawCalls(),
  });
}

// ==================== 主循环（固定子步 + 暂停态按需刷新 + 600ms 遥测上报） ====================
function tick(now) {
  rafId = window.requestAnimationFrame(tick);
  const rawMs = Math.max(0.1, now - lastNow);
  const dt = clamp(rawMs * 0.001, 0.001, MAX_FRAME_DT);
  lastNow = now;

  if (!isEffectivelyPaused()) {
    stepSimulationFixed(dt * timeScale);
    renderImmediate(dt, rawMs);

    telemetryAccumMs += rawMs;
    telemetryFrames += 1;
    if (telemetryAccumMs >= 600) {
      const fps = Math.round((telemetryFrames * 1000) / telemetryAccumMs);
      const frameMs = Math.round((telemetryAccumMs / Math.max(1, telemetryFrames)) * 10) / 10;
      window.GamePlatform?.reportTelemetry?.({
        fps,
        frameMs,
        drawCalls: stage.getDrawCalls(),
      });
      telemetryAccumMs = 0;
      telemetryFrames = 0;
    }
  } else if (pausedRedrawFrames > 0) {
    pausedRedrawFrames -= 1;
    renderImmediate(0.016, 16.6);
  }
}

rafId = window.requestAnimationFrame(tick);

window.addEventListener('pagehide', () => {
  window.cancelAnimationFrame(rafId);
  window.removeEventListener('resize', handleResize);
  for (const fn of unsubs) {
    if (typeof fn === 'function') fn();
  }
  hud.dispose();
  audio.dispose();
  vfx.dispose();
  vehicle.dispose();
  sites.dispose();
  stage.dispose();
});
