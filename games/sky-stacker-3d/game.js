/**
 * 浮空积木塔主入口：1/120s 固定子步循环、交互与巡礼相机隔离、PSO 预热与 GP_GAME_SDK v1 闭环。
 */

import {
  BLOCK_HEIGHT,
  FIXED_DT,
  MAX_FRAME_DT,
  PALETTES,
  createDefaultSaveState,
  migrateSaveState,
} from './src/constants.js';
import { createAtmosphereState, evaluateAtmosphere } from './src/skyAtmosphere.js';
import { createStageRenderer } from './src/renderer.js';
import { createTowerBuilder } from './src/towerBuilder.js';
import { createVfxAndEnv } from './src/vfxAndEnv.js';
import {
  computeShowcaseBounds,
  createStackWorld,
  dropActiveSlab,
  recolorWorldLayers,
  resetStackRun,
  stepStackSubstep,
} from './src/stackSim.js';
import { createHudController } from './src/hudController.js';
import { createAudioEngine } from './src/audioEngine.js';
import { installDebugHook } from './src/debugHook.js';

const LOCAL_SAVE_KEY = 'gp_sky_stacker_v2_save';
const sdk = window.GamePlatform || null;

// 循环控制变量置顶，避免初始化或回调访问时触发 TDZ
let rafId = 0;
let lastPerf = performance.now();
let accum = 0;
let paused = false;
let disposed = false;
let currentTheme = 'light';
let visualAltitude = 0;
let saveData = createDefaultSaveState();
let userTouchedPrefs = false;

let fpsFrames = 0;
let fpsTimeMs = 0;
let currentFps = 60;
let lastFrameMs = 16.6;
let telemetryAccum = 0;

// 交互拖拽状态（仅 gameover 360° 巡礼态激活）
let pointerDragging = false;
let dragButton = 0;
let lastPointerX = 0;
let lastPointerY = 0;
let activePointerId = null;

const stageEl = document.getElementById('stage');
const stage = createStageRenderer(stageEl);
const tower = createTowerBuilder(stage.scene);
const vfx = createVfxAndEnv(stage.scene);
const audio = createAudioEngine();
const world = createStackWorld(saveData.paletteId);
const atmo = createAtmosphereState();

/** 合并本地与宿主异步存档，绝不覆盖更高历史战绩或玩家已手动修改的偏好 */
function mergeSaveState(incoming, { preservePrefs = false } = {}) {
  if (!incoming || typeof incoming !== 'object') return;
  const clean = migrateSaveState(incoming);
  const hasPalette = typeof incoming.paletteId === 'string' && Boolean(PALETTES[incoming.paletteId]);
  const hasGuide = typeof incoming.showGuide === 'boolean';
  saveData = {
    version: 2,
    bestLayers: Math.max(saveData.bestLayers, clean.bestLayers),
    bestScore: Math.max(saveData.bestScore, clean.bestScore),
    bestStreak: Math.max(saveData.bestStreak, clean.bestStreak),
    paletteId: (!preservePrefs && hasPalette) ? clean.paletteId : saveData.paletteId,
    showGuide: (!preservePrefs && hasGuide) ? clean.showGuide : saveData.showGuide,
  };
}

function readLocalFallback() {
  try {
    const raw = window.localStorage?.getItem(LOCAL_SAVE_KEY);
    if (raw) mergeSaveState(JSON.parse(raw), { preservePrefs: false });
  } catch {
    // 忽略沙盒存储不可用
  }
}

function persistSaveState() {
  const payload = {
    version: 2,
    bestLayers: saveData.bestLayers,
    bestScore: saveData.bestScore,
    bestStreak: saveData.bestStreak,
    paletteId: saveData.paletteId,
    showGuide: saveData.showGuide,
  };
  try {
    window.localStorage?.setItem(LOCAL_SAVE_KEY, JSON.stringify(payload));
  } catch {
    // 忽略沙盒存储限制
  }
  try {
    Promise.resolve(sdk?.saveState?.(payload)).catch(() => {});
  } catch {
    // 忽略非宿主环境
  }
}

function resetPointerDrag() {
  if (activePointerId !== null) {
    try {
      stageEl.releasePointerCapture(activePointerId);
    } catch {
      // 忽略已释放的指针捕获
    }
  }
  pointerDragging = false;
  activePointerId = null;
}

const hud = createHudController({
  onSelectPalette: (pid) => {
    userTouchedPrefs = true;
    setPalette(pid, true);
  },
  onToggleGuide: () => {
    userTouchedPrefs = true;
    setGuide(!saveData.showGuide);
  },
  onToggleMute: () => {
    audio.unlock();
    audio.setMuted(!audio.isMuted());
    hud.setMutedState(audio.isMuted());
  },
  onTogglePause: () => {
    if (world.phase !== 'gameover' || paused) setPaused(!paused, false);
  },
  onResume: () => setPaused(false, false),
  onRestart: () => restartGame(),
  onTogglePureView: () => setPureView(!hud.isPureView()),
});

/** 同步全管线状态并执行单帧渲染（暂停态改色带/主题/辅线时可静态重绘） */
function syncAndRender(dt, forceShadow = false) {
  const targetAlt = world.layersCount;
  if (dt > 0) {
    visualAltitude += (targetAlt - visualAltitude) * (1 - Math.exp(-dt * 4.5));
  } else {
    visualAltitude = targetAlt;
  }

  evaluateAtmosphere(visualAltitude, currentTheme, world.feverFactor, atmo);

  const topLayer = world.layers[world.layers.length - 1];
  const warmLightY = topLayer ? topLayer.y : 1.0;

  stage.syncCameraAndLights(dt, atmo, world.shakeY, warmLightY, world.feverFactor);
  tower.sync(world, atmo, world.timeSec);
  vfx.update(dt, world, atmo, stage.getFocusY(), stage.camera);
  hud.sync(world, atmo, saveData.bestLayers);
  audio.syncAmbience(visualAltitude, world.feverFactor, world.phase === 'playing');

  stage.renderFrame({
    timeSec: world.timeSec,
    frameMs: lastFrameMs,
    forceShadow,
  });
}

function setPalette(pid, shouldPersist = false) {
  if (!PALETTES[pid]) return;
  saveData.paletteId = pid;
  recolorWorldLayers(world, pid);
  tower.setPalette(pid, world);
  hud.setPaletteActive(pid);
  if (shouldPersist) persistSaveState();
  if (paused) syncAndRender(0, true);
}

function setTheme(themeId) {
  currentTheme = themeId || 'light';
  hud.setTheme(currentTheme);
  if (paused) syncAndRender(0, true);
}

function setGuide(on) {
  saveData.showGuide = Boolean(on);
  tower.setGuideVisible(saveData.showGuide);
  hud.setGuideState(saveData.showGuide);
  persistSaveState();
  if (paused) syncAndRender(0, true);
}

function setPureView(on) {
  hud.setPureView(Boolean(on));
  if (paused) syncAndRender(0, false);
}

function handleDropEvents(events) {
  for (let i = 0; i < events.length; i += 1) {
    const ev = events[i];
    if (ev.type === 'miss') {
      audio.playDebrisDrop(ev.massRatio);
      audio.playGameOverChord();

      const improved = world.layersCount > saveData.bestLayers
        || world.score > saveData.bestScore
        || world.maxStreak > saveData.bestStreak;
      saveData.bestLayers = Math.max(saveData.bestLayers, world.layersCount);
      saveData.bestScore = Math.max(saveData.bestScore, world.score);
      saveData.bestStreak = Math.max(saveData.bestStreak, world.maxStreak);
      if (improved || world.layersCount > 0) {
        persistSaveState();
      }
      if (world.score > 0) {
        try {
          Promise.resolve(sdk?.submitScore?.(world.score, `${world.layersCount} 层 · ${atmo.zoneLabel}`, {
            layers: world.layersCount,
            maxStreak: world.maxStreak,
            paletteId: world.paletteId,
          })).catch(() => {});
        } catch {
          // 忽略非宿主环境
        }
      }

      const bounds = computeShowcaseBounds(world);
      stage.enterShowcaseMode(bounds, false);
      hud.clearCallout();
      continue;
    }

    if (ev.type === 'drop') {
      if (ev.tier === 'PERFECT') {
        audio.playPerfectDrop(ev.harmonyHeat, ev.streak);
        vfx.spawnPerfectHalos(ev.x, ev.y, ev.z, ev.w, ev.d, ev.feverActive);
        vfx.spawnCeramicDust(ev.x, ev.y, ev.z, ev.w, ev.d, ev.feverActive ? 22 : 14, ev.feverActive);
        if (ev.widened) {
          audio.playWidenArpeggio();
          vfx.spawnWidenHalo(ev.x, ev.y, ev.z, ev.w, ev.d);
          hud.showCallout(`WIDTH RESTORED · ×${ev.streak}`, 'perfect');
        } else if (ev.isMonument && ev.monumentLit) {
          hud.showCallout(`MONUMENT · ${ev.layerIdx}F`, 'monument');
        } else if (!ev.feverActive) {
          hud.showCallout(`PERFECT ×${ev.streak}`, 'perfect');
        } else {
          hud.clearCallout();
        }
      } else if (ev.tier === 'GREAT') {
        audio.playGreatDrop(ev.harmonyHeat);
        audio.playDebrisDrop(ev.cutMassRatio);
        vfx.spawnCeramicDust(ev.x, ev.y, ev.z, ev.w, ev.d, 10, false);
        if (ev.isMonument && ev.monumentLit) {
          hud.showCallout(`MONUMENT ${ev.layerIdx}F · GREAT`, 'monument');
        } else {
          hud.showCallout('GREAT', 'perfect');
        }
      } else {
        audio.playNormalDrop(ev.layerIdx);
        audio.playDebrisDrop(ev.cutMassRatio);
        vfx.spawnCeramicDust(ev.x, ev.y, ev.z, ev.w, ev.d, 10, false);
      }

      if (ev.isMonument) {
        audio.playMilestoneChime(ev.monumentLit);
      }

      if (world.layersCount > saveData.bestLayers) {
        saveData.bestLayers = world.layersCount;
        saveData.bestScore = Math.max(saveData.bestScore, world.score);
        saveData.bestStreak = Math.max(saveData.bestStreak, world.maxStreak);
        persistSaveState();
      }
      stage.setPlayFocus(ev.y, false);
    }
  }
}

function triggerDrop() {
  if (paused || world.phase === 'gameover') return;
  audio.unlock();
  const events = [];
  dropActiveSlab(world, events);
  handleDropEvents(events);
}

function restartGame() {
  audio.unlock();
  resetPointerDrag();
  resetStackRun(world, saveData.paletteId);
  visualAltitude = 0;
  stage.setCameraOverride(null);
  vfx.clearTransient();
  tower.rebuildFromWorld(world);
  stage.setPlayFocus(BLOCK_HEIGHT, true);
  hud.clearCallout();
  hud.setPureView(false);
  if (paused) {
    setPaused(false, false);
  }
  syncAndRender(0, true);
}

function setPaused(nextPaused, hideOverlay = false) {
  const target = Boolean(nextPaused);
  if (target === paused && !hideOverlay) {
    hud.setPausedState(paused, hideOverlay);
    return;
  }
  paused = target;
  resetPointerDrag();
  audio.setPaused(paused);
  hud.setPausedState(paused, hideOverlay);

  if (paused) {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    persistSaveState();
    syncAndRender(0, true);
  } else if (!disposed && !rafId) {
    lastPerf = performance.now();
    accum = 0;
    rafId = requestAnimationFrame(frameLoop);
  }
}

function stepFixed(steps = 1) {
  const n = Math.max(1, Math.floor(steps));
  for (let i = 0; i < n; i += 1) {
    stepStackSubstep(world, FIXED_DT, stage.getFocusY(), stage.getOrthoHalfH());
  }
  syncAndRender(FIXED_DT * n, false);
}

function frameLoop(now) {
  if (paused || disposed) {
    rafId = 0;
    return;
  }
  const rawMs = Math.max(0.5, now - lastPerf);
  lastPerf = now;
  lastFrameMs = rawMs;

  const dt = Math.min(MAX_FRAME_DT, rawMs * 0.001);
  accum += dt;
  const focusY = stage.getFocusY();
  const halfH = stage.getOrthoHalfH();
  let substeps = 0;
  while (accum >= FIXED_DT && substeps < 6) {
    stepStackSubstep(world, FIXED_DT, focusY, halfH);
    accum -= FIXED_DT;
    substeps += 1;
  }

  syncAndRender(dt, false);

  fpsFrames += 1;
  fpsTimeMs += rawMs;
  telemetryAccum += dt;
  if (telemetryAccum >= 0.5) {
    if (fpsTimeMs > 0) currentFps = Math.round((fpsFrames * 1000) / fpsTimeMs);
    fpsFrames = 0;
    fpsTimeMs = 0;
    telemetryAccum = 0;
    try {
      sdk?.reportTelemetry?.({
        fps: currentFps,
        frameMs: Number(lastFrameMs.toFixed(2)),
        drawCalls: stage.getDrawCalls(),
      });
    } catch {
      // 忽略非宿主环境
    }
  }

  rafId = requestAnimationFrame(frameLoop);
}

// --- 指针、滚轮与键盘事件（严格与 HUD 交互按钮隔离）---
function isHudEvent(e) {
  return Boolean(e.target && typeof e.target.closest === 'function' && e.target.closest('[data-hud-interactive]'));
}

stageEl.addEventListener('pointerdown', (e) => {
  if (isHudEvent(e)) return;
  audio.unlock();
  if (world.phase === 'gameover') {
    pointerDragging = true;
    dragButton = e.button;
    activePointerId = e.pointerId;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;
    try {
      stageEl.setPointerCapture(e.pointerId);
    } catch {
      // 忽略非捕获环境
    }
    return;
  }
  if (e.button === 0) {
    triggerDrop();
  }
});

stageEl.addEventListener('pointermove', (e) => {
  if (!pointerDragging || world.phase !== 'gameover' || e.pointerId !== activePointerId) return;
  const dx = e.clientX - lastPointerX;
  const dy = e.clientY - lastPointerY;
  lastPointerX = e.clientX;
  lastPointerY = e.clientY;
  if (dragButton === 2 || e.shiftKey) {
    stage.panShowcaseY(dy);
  } else {
    stage.orbitBy(dx, dy);
  }
  if (paused) syncAndRender(0, false);
});

function releaseDrag(e) {
  if (e.pointerId !== activePointerId) return;
  resetPointerDrag();
}

stageEl.addEventListener('pointerup', releaseDrag);
stageEl.addEventListener('pointercancel', releaseDrag);
stageEl.addEventListener('contextmenu', (e) => {
  if (world.phase === 'gameover') e.preventDefault();
});

stageEl.addEventListener('wheel', (e) => {
  if (world.phase !== 'gameover') return;
  e.preventDefault();
  if (e.shiftKey) {
    stage.panShowcaseY(e.deltaY * 0.35);
  } else {
    stage.zoomBy(e.deltaY);
  }
  if (paused) syncAndRender(0, false);
}, { passive: false });

window.addEventListener('keydown', (e) => {
  if (e.key === 'F11') return; // 保留给平台沉浸全屏
  if (e.repeat) return;
  const code = e.code;
  if (code === 'Space') {
    e.preventDefault();
    if (document.activeElement && document.activeElement.tagName === 'BUTTON') {
      document.activeElement.blur();
    }
    if (paused) {
      setPaused(false, false);
    } else if (world.phase !== 'gameover') {
      triggerDrop();
    }
  } else if (code === 'Enter') {
    if (document.activeElement && document.activeElement.tagName === 'BUTTON') return;
    e.preventDefault();
    if (paused) {
      setPaused(false, false);
    } else if (world.phase !== 'gameover') {
      triggerDrop();
    }
  } else if (code === 'KeyR') {
    e.preventDefault();
    restartGame();
  } else if (code === 'KeyP' || code === 'Escape') {
    if (world.phase !== 'gameover' || paused) {
      e.preventDefault();
      setPaused(!paused, false);
    }
  } else if (code === 'KeyM') {
    e.preventDefault();
    audio.unlock();
    audio.setMuted(!audio.isMuted());
    hud.setMutedState(audio.isMuted());
  } else if (code === 'KeyG') {
    e.preventDefault();
    userTouchedPrefs = true;
    setGuide(!saveData.showGuide);
  } else if (code === 'KeyH' && world.phase === 'gameover') {
    e.preventDefault();
    setPureView(!hud.isPureView());
  }
});

window.addEventListener('blur', () => {
  resetPointerDrag();
});

window.addEventListener('resize', () => {
  stage.resize(window.innerWidth, window.innerHeight);
  syncAndRender(0, true);
});

/** 释放渲染管线、塔身几何材质、实例池、音频上下文与 HUD 定时器 */
function disposeAll() {
  if (disposed) return;
  disposed = true;
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
  persistSaveState();
  hud.dispose();
  audio.dispose();
  vfx.dispose();
  tower.dispose();
  stage.dispose();
}

window.addEventListener('pagehide', disposeAll);

// --- 接入 GP_GAME_SDK v1 全部生命周期回调（优先读 rawVolume 避免宿主静音覆写原始音量）---
if (sdk) {
  const initTheme = sdk.getTheme?.();
  if (typeof initTheme === 'string' && initTheme) currentTheme = initTheme;
  const initRawVol = sdk.getRawVolume?.();
  if (typeof initRawVol === 'number') audio.setVolume(initRawVol);
  if (typeof sdk.isMuted?.() === 'boolean') audio.setMuted(Boolean(sdk.isMuted()));

  sdk.onPause?.(() => setPaused(true, false));
  sdk.onResume?.(() => setPaused(false, false));
  sdk.onRestart?.(() => restartGame());
  sdk.onAudioChange?.((info) => {
    if (!info) return;
    const rawVol = typeof info.rawVolume === 'number'
      ? info.rawVolume
      : (!info.muted && typeof info.volume === 'number' ? info.volume : null);
    if (typeof rawVol === 'number') {
      audio.setVolume(rawVol);
    }
    if (typeof info.muted === 'boolean') {
      audio.setMuted(info.muted);
      hud.setMutedState(info.muted);
    }
  });
  sdk.onThemeChange?.((theme) => {
    const id = typeof theme === 'string' ? theme : theme?.theme;
    if (id) setTheme(id);
  });
}

// --- 初始化装载、一次性 PSO 预热与启动 ---
readLocalFallback();
recolorWorldLayers(world, saveData.paletteId);
tower.rebuildFromWorld(world);
tower.setGuideVisible(saveData.showGuide);
hud.setPaletteActive(saveData.paletteId);
hud.setGuideState(saveData.showGuide);
hud.setMutedState(audio.isMuted());
hud.setTheme(currentTheme);

stage.setPlayFocus(BLOCK_HEIGHT, true);
evaluateAtmosphere(0, currentTheme, 0, atmo);
stage.syncCameraAndLights(0, atmo, 0, BLOCK_HEIGHT, 0);
tower.sync(world, atmo, 0);
vfx.update(0, world, atmo, stage.getFocusY(), stage.camera);

// 首帧前一次性编译主场景、飞檐纪念层、对齐线、全部着色实例池（C10）与 Bloom 管线
stage.compileWarmup(() => {
  const restoreTower = tower.getWarmupHook();
  const restoreVfx = vfx.getWarmupHook();
  return () => {
    restoreTower();
    restoreVfx();
  };
});

syncAndRender(0, true);

installDebugHook({
  world,
  stage,
  tower,
  vfx,
  hud,
  setPalette,
  setTheme,
  setGuide,
  setPureView,
  setPaused,
  triggerDrop,
  restartGame,
  stepFixed,
  syncAndRender,
  getFps: () => currentFps,
});

// 异步合并宿主持久存档（非破坏性合并历史最高纪录，不覆写用户本轮刚切换的偏好）
if (sdk?.loadState) {
  Promise.resolve(sdk.loadState())
    .then((loaded) => {
      if (!loaded || disposed) return;
      mergeSaveState(loaded, { preservePrefs: userTouchedPrefs });
      setPalette(saveData.paletteId, false);
      tower.setGuideVisible(saveData.showGuide);
      hud.setGuideState(saveData.showGuide);
      hud.sync(world, atmo, saveData.bestLayers);
      if (paused) syncAndRender(0, true);
    })
    .catch(() => {});
}

if (sdk?.isPaused?.()) {
  setPaused(true, false);
} else {
  lastPerf = performance.now();
  rafId = requestAnimationFrame(frameLoop);
}
