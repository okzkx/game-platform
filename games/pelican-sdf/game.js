/**
 * L4 纯着色器鹈鹕（PelicanSdf）完整主编排入口（100% 原生 WebGL2，零 Three.js）
 * 职责边界：组装单三角形 WebGL2 管线、360° 轨道相机、极客毛玻璃 HUD、可选轻声景、
 * 暂停定格按需重绘、存档版本保护、GP_GAME_SDK v1 后台停绘零空耗闭环与完整显存释放。
 */
import {
  KINEMATICS,
  SCHEMA_VERSION,
  STORAGE_KEY,
  clamp,
} from './src/kinematicsConfig.js';
import { buildFragmentShaderSource } from './src/shaders/glslMainFragment.js';
import { createWebglPipeline } from './src/webglPipeline.js';
import { createOrbitCamera } from './src/orbitCamera.js';
import { createHudController } from './src/hudController.js';
import { createSoundscape } from './src/soundscape.js';
import { installAutotestHook } from './src/autotestHook.js';

const sdk = typeof window !== 'undefined' ? window.GamePlatform : null;
const canvas = document.getElementById('gl-canvas');
const errorBanner = document.getElementById('error-banner');

let pipeline = null;
let orbit = null;
let hud = null;
const sound = createSoundscape();

let rafId = 0;
let wheelPhase = 0.45;
let speedMult = 1.0;
let debugMode = 0;
let hostTheme = sdk?.getTheme?.() || 'light';
let darkThemeCur = hostTheme === 'dark' ? 1.0 : 0.0;
let darkThemeTgt = darkThemeCur;
let userPaused = false;
let hostPaused = Boolean(sdk?.isPaused?.());
let needsRedraw = true;
let saveDebounce = 0;
let lastNow = performance.now();

let fpsAccumSec = 0;
let fpsFrames = 0;
let teleAccumSec = 0;
let teleFrames = 0;
let lastFps = 60;

function showFatalError(err) {
  if (!errorBanner) return;
  errorBanner.textContent = String(err?.message || err);
  errorBanner.hidden = false;
}

function buildSavePayload() {
  return {
    v: SCHEMA_VERSION,
    debugMode,
    speedMult: +speedMult.toFixed(2),
    presetIdx: Math.max(0, orbit ? orbit.getActivePreset() : 0),
    soundEnabled: sound.isUserEnabled(),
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
  saveDebounce = window.setTimeout(flushSaveState, 450);
}

function hydrateSavedState(raw) {
  if (!raw || typeof raw !== 'object' || raw.v !== SCHEMA_VERSION) return;
  if (Number.isInteger(raw.debugMode) && raw.debugMode >= 0 && raw.debugMode <= 3) {
    debugMode = raw.debugMode;
  }
  if (typeof raw.speedMult === 'number' && Number.isFinite(raw.speedMult)) {
    speedMult = clamp(raw.speedMult, KINEMATICS.MIN_SPEED, KINEMATICS.MAX_SPEED);
  }
  if (Number.isInteger(raw.presetIdx) && raw.presetIdx >= 0 && raw.presetIdx <= 3 && orbit) {
    orbit.selectPreset(raw.presetIdx, true);
  }
  if (typeof raw.soundEnabled === 'boolean') {
    sound.setUserEnabled(raw.soundEnabled, false);
  }
}

function syncAllHud() {
  if (!hud) return;
  hud.setThemeUI(hostTheme);
  hud.setViewUI(debugMode);
  hud.setPresetUI(orbit ? orbit.getActivePreset() : 0);
  hud.setSpeedUI(speedMult);
  hud.setPausedUI(userPaused);
  hud.setAudioUI(sound.isUserEnabled());
}

function renderOnce(dt, snap = false) {
  if (!pipeline || !orbit) return false;
  const metrics = pipeline.getMetrics();
  const aspect = metrics.cssWidth / Math.max(1, metrics.cssHeight);
  const cam = orbit.step(dt, aspect, snap);

  if (snap || dt <= 0) {
    darkThemeCur = darkThemeTgt;
  } else {
    const a = 1 - Math.exp(-8.0 * dt);
    darkThemeCur += (darkThemeTgt - darkThemeCur) * a;
  }
  const themeTransition = Math.abs(darkThemeTgt - darkThemeCur) > 0.002;

  pipeline.render({
    camPos: cam.camPos,
    camRight: cam.camRight,
    camUp: cam.camUp,
    camFwd: cam.camFwd,
    tanHalfFov: cam.tanHalfFov,
    principalShiftX: cam.principalShiftX,
    wheelPhase,
    debugMode,
    darkTheme: darkThemeCur,
  });
  return cam.inTransition || themeTransition;
}

function scheduleLoopIfActive() {
  if (!hostPaused && !rafId) {
    lastNow = performance.now();
    rafId = window.requestAnimationFrame(tick);
  }
}

function tick(now) {
  if (hostPaused) {
    rafId = 0;
    return;
  }
  rafId = window.requestAnimationFrame(tick);

  const rawMs = now - lastNow;
  const dt = Math.min(0.033, Math.max(0.001, rawMs / 1000));
  lastNow = now;

  const animating = !userPaused && speedMult > 0.001;
  if (animating) {
    wheelPhase += speedMult * KINEMATICS.BASE_WHEEL_OMEGA * dt;
    needsRedraw = true;
  }

  sound.update(dt, speedMult, userPaused || hostPaused);

  // 暂停定格期间仅在拖拽、缩放、切视图、切机位或切主题时按需重绘，绝不死图且零空转浪费
  if (needsRedraw) {
    const t0 = performance.now();
    const stillMoving = renderOnce(dt, false);
    const drawMs = performance.now() - t0;
    if (animating) {
      pipeline.reportFrameTiming(Math.max(rawMs, drawMs), now);
    }
    needsRedraw = animating || stillMoving;

    fpsAccumSec += dt;
    fpsFrames += 1;
    if (fpsAccumSec >= 0.45) {
      lastFps = Math.round(fpsFrames / fpsAccumSec);
      hud?.setFpsText(lastFps);
      fpsAccumSec = 0;
      fpsFrames = 0;
    }

    teleAccumSec += dt;
    teleFrames += 1;
    if (teleAccumSec >= 0.55) {
      const fps = Math.round(teleFrames / teleAccumSec);
      const frameMs = Math.round(((teleAccumSec * 1000) / Math.max(1, teleFrames)) * 10) / 10;
      sdk?.reportTelemetry?.({ fps, frameMs, drawCalls: 1 });
      teleAccumSec = 0;
      teleFrames = 0;
    }
  }
}

try {
  const fragSrc = buildFragmentShaderSource();
  pipeline = createWebglPipeline(canvas, fragSrc);

  orbit = createOrbitCamera(canvas, () => {
    needsRedraw = true;
    hud?.setPresetUI(orbit.getActivePreset());
  });

  hud = createHudController({
    onSelectView(idx) {
      debugMode = idx;
      hud.setViewUI(debugMode);
      sound.playClick(760 + idx * 90);
      needsRedraw = true;
      scheduleSaveState();
    },
    onSelectPreset(idx) {
      const active = orbit.selectPreset(idx, false);
      hud.setPresetUI(active);
      sound.playClick(640 + idx * 75);
      needsRedraw = true;
      scheduleSaveState();
    },
    onTogglePause() {
      userPaused = !userPaused;
      hud.setPausedUI(userPaused);
      sound.playClick(userPaused ? 520 : 880);
      needsRedraw = true;
    },
    onSpeedChange(val) {
      speedMult = clamp(val, KINEMATICS.MIN_SPEED, KINEMATICS.MAX_SPEED);
      if (speedMult > 0.01 && userPaused) {
        userPaused = false;
        hud.setPausedUI(false);
      }
      hud.setSpeedUI(speedMult);
      needsRedraw = true;
      scheduleSaveState();
    },
    onToggleAudio() {
      const next = !sound.isUserEnabled();
      sound.setUserEnabled(next);
      hud.setAudioUI(next);
      if (next) sound.playClick(920);
      scheduleSaveState();
    },
    onReset() {
      debugMode = 0;
      speedMult = 1.0;
      userPaused = false;
      orbit.selectPreset(0, false);
      syncAllHud();
      sound.playClick(680);
      needsRedraw = true;
      scheduleSaveState();
    },
  });

  // 同步宿主初始音量与本地缓存偏好
  const initVol = typeof sdk?.getRawVolume === 'function' ? sdk.getRawVolume() : 0.7;
  sound.setHostAudio({ muted: Boolean(sdk?.isMuted?.()), volume: initVol });

  try {
    const cached = localStorage.getItem(STORAGE_KEY);
    if (cached) hydrateSavedState(JSON.parse(cached));
  } catch {
    // 忽略损坏本地存储
  }
  syncAllHud();
  renderOnce(0.016, true);

  sdk?.ready?.({ title: '纯着色器鹈鹕', version: '1.0.0' });
  sdk?.loadState?.()?.then?.((saved) => {
    if (!saved) return;
    hydrateSavedState(saved);
    syncAllHud();
    needsRedraw = true;
    if (hostPaused) renderOnce(0, true);
  })?.catch?.(() => {});

  const sdkUnsubs = [];
  if (sdk) {
    sdkUnsubs.push(
      sdk.onPause(() => {
        hostPaused = true;
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
        sound.suspend();
        flushSaveState();
      }),
    );
    sdkUnsubs.push(
      sdk.onResume(() => {
        hostPaused = false;
        needsRedraw = true;
        sound.resume();
        scheduleLoopIfActive();
      }),
    );
    sdkUnsubs.push(
      sdk.onRestart(() => {
        debugMode = 0;
        speedMult = 1.0;
        userPaused = false;
        wheelPhase = 0.45;
        orbit.selectPreset(0, true);
        syncAllHud();
        needsRedraw = true;
        scheduleSaveState();
        renderOnce(0, true);
      }),
    );
    sdkUnsubs.push(
      sdk.onAudioChange(({ muted, rawVolume, volume }) => {
        const nextVol = typeof rawVolume === 'number' ? rawVolume : volume;
        sound.setHostAudio({ muted: Boolean(muted), volume: nextVol });
      }),
    );
    sdkUnsubs.push(
      sdk.onThemeChange((nextTheme) => {
        hostTheme = nextTheme || 'light';
        darkThemeTgt = hostTheme === 'dark' ? 1.0 : 0.0;
        hud.setThemeUI(hostTheme);
        needsRedraw = true;
        if (hostPaused) renderOnce(0, true);
      }),
    );
  }

  const onResize = () => {
    pipeline.resize(canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight);
    needsRedraw = true;
    renderOnce(0, true);
  };
  window.addEventListener('resize', onResize);

  const onUserGesture = () => {
    if (!hostPaused && sound.isUserEnabled()) {
      sound.unlock();
    }
  };
  window.addEventListener('pointerdown', onUserGesture, { passive: true });

  const onKeyDown = (e) => {
    if (e.key === 'F11') return;
    if (hostPaused) return;
    if (sound.isUserEnabled()) sound.unlock();
    if (e.code === 'Space') {
      e.preventDefault();
      userPaused = !userPaused;
      hud.setPausedUI(userPaused);
      sound.playClick(userPaused ? 520 : 880);
      needsRedraw = true;
    } else if (e.code === 'ArrowLeft') {
      e.preventDefault();
      orbit.nudge(0.09, 0, 0);
    } else if (e.code === 'ArrowRight') {
      e.preventDefault();
      orbit.nudge(-0.09, 0, 0);
    } else if (e.code === 'ArrowUp') {
      e.preventDefault();
      orbit.nudge(0, 0.06, 0);
    } else if (e.code === 'ArrowDown') {
      e.preventDefault();
      orbit.nudge(0, -0.06, 0);
    } else if (e.key === '+' || e.key === '=') {
      orbit.nudge(0, 0, -0.25);
    } else if (e.key === '-' || e.key === '_') {
      orbit.nudge(0, 0, 0.25);
    } else if (e.code >= 'Digit1' && e.code <= 'Digit4') {
      debugMode = clamp(Number(e.code.slice(5)) - 1, 0, 3);
      hud.setViewUI(debugMode);
      sound.playClick(760 + debugMode * 90);
      needsRedraw = true;
      scheduleSaveState();
    } else if (e.code === 'KeyR') {
      orbit.selectPreset(0, false);
      hud.setPresetUI(0);
      needsRedraw = true;
    }
  };
  window.addEventListener('keydown', onKeyDown);

  if (new URLSearchParams(location.search).get('autotest') === '1') {
    pipeline.setFixedScaleForCapture(1.0);
    installAutotestHook({
      setRuntime(opts) {
        if (typeof opts.presetIdx === 'number') orbit.selectPreset(opts.presetIdx, true);
        if (typeof opts.debugMode === 'number') debugMode = clamp(Math.round(opts.debugMode), 0, 3);
        if (typeof opts.speedMult === 'number') speedMult = opts.speedMult;
        if (typeof opts.paused === 'boolean') userPaused = opts.paused;
        if (typeof opts.wheelPhase === 'number') wheelPhase = opts.wheelPhase;
        if (opts.theme) {
          hostTheme = opts.theme;
          darkThemeTgt = hostTheme === 'dark' ? 1.0 : 0.0;
          darkThemeCur = darkThemeTgt;
        }
        syncAllHud();
        needsRedraw = true;
      },
      advancePhase(deltaRad) {
        wheelPhase += deltaRad;
        needsRedraw = true;
      },
      renderImmediate() {
        renderOnce(0, true);
      },
      getSnapshot() {
        const m = pipeline.getMetrics();
        const camAngles = orbit.getAnglesDeg();
        return {
          wheelPhase: +wheelPhase.toFixed(4),
          groundScrollX: +(wheelPhase * KINEMATICS.WHEEL_RADIUS).toFixed(4),
          debugMode,
          speedMult,
          paused: userPaused,
          theme: hostTheme,
          width: m.width,
          height: m.height,
          fps: lastFps,
          ...camAngles,
        };
      },
    });
  }

  scheduleLoopIfActive();

  window.addEventListener('pagehide', () => {
    flushSaveState();
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    window.removeEventListener('resize', onResize);
    window.removeEventListener('pointerdown', onUserGesture);
    window.removeEventListener('keydown', onKeyDown);
    for (const unsub of sdkUnsubs) {
      try {
        unsub();
      } catch {
        // 忽略退订异常
      }
    }
    sound.dispose();
    hud?.dispose();
    orbit?.dispose();
    pipeline?.dispose();
  });
} catch (err) {
  showFatalError(err);
  console.error(err);
}
