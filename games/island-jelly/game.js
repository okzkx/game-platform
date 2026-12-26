// L4 应用编排根：组装正交微距舞台、4 级金字塔后期、七层尖灭地层、无罩透明水体、分区交互、编辑风 HUD、声景与 GP_GAME_SDK v1

import { createAudioEngine } from './src/audio.js';
import { createEcosystem } from './src/ecosystem.js';
import { createGiantCrab } from './src/giantCrab.js';
import { createHud } from './src/hud.js';
import { createInteraction } from './src/interaction.js';
import { createIslandProps } from './src/islandProps.js';
import { createJellySpring } from './src/jellySpring.js';
import { createLightingState } from './src/lightingState.js';
import { createProceduralAssets } from './src/proceduralAssets.js';
import { createStageAndPost } from './src/stageAndPost.js';
import { createTerrainAndStrata } from './src/terrainStrata.js';
import { createWaterSystem } from './src/waterSystem.js';

const STORAGE_KEY = 'gp_tidepool_jelly_v3';
const LEGACY_STORAGE_KEY = 'gp_tidepool_jelly_v2';
const sdk = window.GamePlatform;

const lightingState = createLightingState();
const jellySpring = createJellySpring();
const proceduralAssets = createProceduralAssets();
const audio = createAudioEngine();

const canvasWrap = document.getElementById('canvas-wrap');
const stage = createStageAndPost(canvasWrap);
const terrain = createTerrainAndStrata(jellySpring, proceduralAssets);
const water = createWaterSystem(jellySpring, terrain, proceduralAssets);
const islandProps = createIslandProps({
  jellySpring,
  terrain,
  stage,
  proceduralAssets,
  onWoodSplash: (mass, speed) => {
    audio.playWoodSplash?.(mass, speed);
  },
});
const ecosystem = createEcosystem({ jellySpring, islandProps, proceduralAssets });
const giantCrab = createGiantCrab({
  jellySpring,
  terrain,
  islandProps,
  lightingState,
  stage,
  proceduralAssets,
  onStateChange: (awake) => {
    hud.setWakeStateUI(awake);
  },
  onMilestone: (kind) => {
    if (kind === 'rumble') {
      audio.playCrabRumble?.();
      interaction.addWakeAchievement(120);
    } else if (kind === 'shatter') {
      audio.playWoodShatter?.();
      audio.playSeagullCry?.(true);
    } else if (kind === 'settle') {
      audio.playCrabSettle?.();
    }
  },
});

stage.scene.add(terrain.group);
stage.scene.add(giantCrab.group);
stage.scene.add(islandProps.baseGroup);
stage.scene.add(ecosystem.group);
stage.scene.add(water.group);

let localMuted = false;
let platformMuted = Boolean(sdk?.isMuted?.());
let platformVolume = typeof sdk?.getRawVolume === 'function' ? sdk.getRawVolume() : 0.75;
let hostPaused = false;
let userPaused = false;
let rafId = 0;
let lastTime = performance.now();
let elapsedSec = 0;
let telemetryAcc = 0;
let telemetryFrames = 0;
let warmupFramesLeft = 4;
let userEditedBeforeHydrate = false;
let bestScore = 0;
let lastSubmittedScore = 0;
let lastSubmitAt = 0;
let pendingSubmitTimer = 0;
let saveDebounceTimer = 0;
let hintFadeTimer = 0;

/** 同步平台静音、游戏内静音、面板暂停态与音量至声景引擎和音效图标 */
function syncEffectiveAudio() {
  const muted = localMuted || platformMuted;
  audio.setAudioState({ platformMuted, localMuted, platformVolume, userPaused });
  hud.setAudioMutedUI(muted);
}

/** 将当前滑块、物种开关、静音状态与发现进度落盘至本地缓存与平台存档 */
function flushSaveState() {
  if (saveDebounceTimer) {
    window.clearTimeout(saveDebounceTimer);
    saveDebounceTimer = 0;
  }
  const s = lightingState.settings;
  const payload = {
    v: 3,
    themeId: lightingState.snapshot.themeId,
    tideHeight: s.tideHeight,
    autoTide: s.autoTide,
    waveStrength: s.waveStrength,
    waterClarity: s.waterClarity,
    jellySoftness: s.jellySoftness,
    dayNight: s.dayNight,
    species: { ...s.species },
    discoveredSpecies: interaction.getScoreState().discovered,
    localMuted,
    bestScore,
  };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {}
  sdk?.saveState?.(payload)?.catch?.(() => {});
}

/** 防抖调度状态持久化，避免滑块高频拖动触发过多写盘 */
function scheduleSaveState() {
  if (saveDebounceTimer) window.clearTimeout(saveDebounceTimer);
  saveDebounceTimer = window.setTimeout(flushSaveState, 420);
}

/** 按 4 秒节流上报博物潮汐探索成就分，停留在后台或卸载时立即强刷 */
function submitScoreNow(force = false) {
  const cur = interaction.getScoreState().total;
  if (cur <= 0 || cur <= lastSubmittedScore) return;
  const now = performance.now();
  if (!force && now - lastSubmitAt < 4000) {
    if (!pendingSubmitTimer) {
      pendingSubmitTimer = window.setTimeout(() => {
        pendingSubmitTimer = 0;
        submitScoreNow(true);
      }, 4100 - (now - lastSubmitAt));
    }
    return;
  }
  lastSubmittedScore = cur;
  lastSubmitAt = now;
  bestScore = Math.max(bestScore, cur);
  sdk?.submitScore?.(cur, '博物潮汐探索', {
    discovered: interaction.getScoreState().discovered.length,
  })?.catch?.(() => {});
}

const hud = createHud({
  lightingState,
  onSliderChange: (key, val) => {
    userEditedBeforeHydrate = true;
    if (key === 'dayNight') {
      lightingState.setDayNightSlider(val, false);
    } else if (key === 'tideHeight') {
      lightingState.settings.tideHeight = val;
      lightingState.settings.autoTide = false;
      hud.syncFromState();
    } else {
      lightingState.settings[key] = val;
    }
    scheduleSaveState();
  },
  onAutoTideChange: (checked) => {
    userEditedBeforeHydrate = true;
    lightingState.settings.autoTide = checked;
    scheduleSaveState();
  },
  onToggleSpecies: (id) => {
    userEditedBeforeHydrate = true;
    lightingState.settings.species[id] = !lightingState.settings.species[id];
    hud.syncFromState();
    scheduleSaveState();
  },
  onTogglePause: () => {
    userPaused = !userPaused;
    hud.setPausedUI(userPaused);
    syncEffectiveAudio();
  },
  onReset: () => {
    resetAll();
  },
  onRandomize: () => {
    const seed = Math.floor(Math.random() * 999999) + 1;
    ecosystem.randomize(seed);
    islandProps.randomizeVariants?.(seed);
    jellySpring.addVerticalBounce(-0.45);
    water.disturb(-1.35, 1.45, 0.085, 6, true);
    audio.playChime?.(true);
  },
  onToggleAudio: () => {
    audio.unlock();
    const nextMuted = !(localMuted || platformMuted);
    localMuted = nextMuted;
    if (!nextMuted) platformMuted = false;
    syncEffectiveAudio();
    scheduleSaveState();
  },
  onToggleWake: () => {
    audio.unlock();
    giantCrab.toggleWake(water);
  },
  onCloseSpeciesCard: () => {
    stage.clearFocus();
  },
  onPanelCollapseChange: (expanded) => {
    stage.setPanelExpanded(expanded);
  },
});

const interaction = createInteraction({
  domElement: stage.renderer.domElement,
  stage,
  jellySpring,
  waterSystem: water,
  lightingState,
  onPickSpecies: (ray) => {
    const hit = ecosystem.pickSpecies(ray) || giantCrab.pickCrab?.(ray);
    if (hit) {
      hud.showSpeciesCard(hit);
      if (typeof hit.getWorldPos === 'function') {
        stage.focusOnTarget(hit);
      } else {
        stage.focusOnWorldPoint(hit.worldPos, hit.zoom || 2.1);
      }
      audio.playChime?.(true);
    }
    return hit;
  },
  onClearSpecies: () => {
    hud.hideSpeciesCard();
    stage.clearFocus();
  },
  onDoubleTapSquish: (x, z) => {
    ecosystem.triggerGlobalSquish(x, z);
    audio.playDoubleTapChord?.();
  },
  onWaterDragSfx: (intensity) => {
    audio.updateWaterStir?.(intensity);
  },
  onWaterTapSfx: () => {
    audio.playPlop?.(0.65);
  },
  onJellyBounceSfx: (intensity) => {
    audio.playWobble?.(intensity);
  },
  onScoreChanged: () => {
    submitScoreNow(false);
  },
  onFirstUserGesture: () => {
    audio.unlock();
    if (!hintFadeTimer) {
      hintFadeTimer = window.setTimeout(() => hud.fadeBottomHint(), 3000);
    }
  },
});

stage.orbit.onAutoClearFocus = () => {
  hud.hideSpeciesCard();
};

/** 将本地或平台异步读取的存档回填至状态（深色主题启动时不因旧浅色存档闪回白昼） */
function applySavedData(data) {
  if (!data || typeof data !== 'object') return;
  if (typeof data.bestScore === 'number') bestScore = Math.max(bestScore, data.bestScore);
  interaction.hydrateDiscovered(data.discoveredSpecies);
  if (userEditedBeforeHydrate) return;

  const s = lightingState.settings;
  if (typeof data.tideHeight === 'number') s.tideHeight = data.tideHeight;
  if (typeof data.autoTide === 'boolean') s.autoTide = data.autoTide;
  if (typeof data.waveStrength === 'number') s.waveStrength = data.waveStrength;
  if (typeof data.waterClarity === 'number') s.waterClarity = data.waterClarity;
  if (typeof data.jellySoftness === 'number') s.jellySoftness = data.jellySoftness;
  if (typeof data.dayNight === 'number') {
    const rawDn = data.dayNight;
    // 兼容早期存储的反向昼夜刻度（0-100 左亮右暗）自动平滑映射为左暗右亮刻度
    const migratedDn = !data.v || data.v < 3
      ? (rawDn >= 26 && rawDn <= 34 ? 88 : Math.max(0, Math.min(100, 100 - rawDn)))
      : Math.max(0, Math.min(100, rawDn));
    const curTheme = lightingState.snapshot.themeId;
    const darkConflict = curTheme === 'dark' && migratedDn >= 38;
    const themeMismatch = typeof data.themeId === 'string' && data.themeId !== curTheme;
    if (!darkConflict && !themeMismatch) {
      lightingState.setDayNightSlider(migratedDn, true);
    }
  }
  if (data.species && typeof data.species === 'object') {
    for (const k of Object.keys(s.species)) {
      if (typeof data.species[k] === 'boolean') s.species[k] = data.species[k];
    }
  }
  if (typeof data.localMuted === 'boolean') localMuted = data.localMuted;
  hud.syncFromState();
  syncEffectiveAudio();
}

/** 优先同步恢复 localStorage 缓存，再异步与平台持久化存档对齐 */
function hydrateState() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY) || window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (raw) applySavedData(JSON.parse(raw));
  } catch {}
  sdk?.loadState?.()?.then?.((res) => {
    if (res && typeof res === 'object') applySavedData(res);
  })?.catch?.(() => {});
}

/** 重置全部沙盒参数、水波、巨蟹姿态、相机聚焦与探索分 */
function resetAll() {
  lightingState.reset();
  jellySpring.reset();
  water.reset();
  terrain.reset();
  giantCrab.reset();
  islandProps.reset();
  stage.resetCamera();
  hud.hideSpeciesCard();
  userPaused = false;
  hud.setPausedUI(false);
  hud.syncFromState();
  syncEffectiveAudio();
  interaction.resetScore();
  scheduleSaveState();
}

// 接入平台三主题联动与 GP_GAME_SDK v1 全生命周期钩子
const initialTheme = sdk?.getTheme?.();
if (initialTheme) lightingState.applyTheme(initialTheme, true);
hud.syncFromState();
syncEffectiveAudio();
hydrateState();

sdk?.onThemeChange?.((theme) => {
  lightingState.applyTheme(theme, false);
  hud.syncFromState();
});

sdk?.onAudioChange?.(({ muted, volume }) => {
  platformMuted = Boolean(muted);
  if (typeof volume === 'number') platformVolume = volume;
  if (!platformMuted && localMuted) localMuted = false;
  syncEffectiveAudio();
});

sdk?.onPause?.(() => {
  hostPaused = true;
  interaction.cancelDrag();
  if (rafId) {
    window.cancelAnimationFrame(rafId);
    rafId = 0;
  }
  audio.suspend?.();
  flushSaveState();
  submitScoreNow(true);
});

sdk?.onResume?.(() => {
  hostPaused = false;
  lastTime = performance.now();
  audio.resume?.();
  syncEffectiveAudio();
  if (!rafId) rafId = window.requestAnimationFrame(tick);
});

sdk?.onRestart?.(() => {
  resetAll();
});

function onWindowResize() {
  stage.resize();
}

function onWindowKeyDown(e) {
  if (e.key === 'Escape') {
    hud.hideSpeciesCard();
    stage.clearFocus();
  }
}

/** 释放定时器、全局事件监听、WebAudio 上下文与全部 WebGL 显存资源 */
function disposeAll() {
  flushSaveState();
  submitScoreNow(true);
  if (rafId) {
    window.cancelAnimationFrame(rafId);
    rafId = 0;
  }
  if (pendingSubmitTimer) window.clearTimeout(pendingSubmitTimer);
  if (saveDebounceTimer) window.clearTimeout(saveDebounceTimer);
  if (hintFadeTimer) window.clearTimeout(hintFadeTimer);
  window.removeEventListener('resize', onWindowResize);
  window.removeEventListener('keydown', onWindowKeyDown);
  window.removeEventListener('pagehide', disposeAll);
  interaction.dispose();
  hud.dispose();
  ecosystem.dispose();
  islandProps.dispose();
  giantCrab.dispose();
  water.dispose();
  terrain.dispose();
  jellySpring.dispose();
  proceduralAssets.dispose();
  audio.dispose();
  stage.dispose();
}

window.addEventListener('resize', onWindowResize);
window.addEventListener('keydown', onWindowKeyDown);
window.addEventListener('pagehide', disposeAll);

// 首帧前完成全管线着色器与阴影 PSO 预热（含隐藏巨蟹、泥沙碎土、水体粒子与 4 级金字塔后期）
const initSnap = lightingState.update(0.016);
terrain.update(0.016, initSnap, 0);
water.step(0.016, initSnap, 0, stage.orbit.zoom, stage.getCurrentDpr());
giantCrab.update(0.016, initSnap, water, 0);
islandProps.update(0.016, initSnap, water, 0);
ecosystem.update(0.016, initSnap, water, 0);
stage.warmupPipeline([
  ...giantCrab.warmupObjects,
  ...islandProps.warmupObjects,
  ...(water.warmupObjects || []),
]);

/** 主渲染与物理步进循环（钳位 dt<=33ms，后台暂停立即停跑 rAF） */
function tick(now) {
  if (hostPaused) {
    rafId = 0;
    return;
  }
  rafId = window.requestAnimationFrame(tick);

  const rawDt = (now - lastTime) * 0.001;
  lastTime = now;
  const dt = Math.min(Math.max(rawDt, 0), 0.033);
  const simDt = userPaused ? 0 : dt;
  elapsedSec += simDt;

  const snap = lightingState.update(dt, simDt);
  jellySpring.setSoftness(snap.softness);
  if (simDt > 0) {
    jellySpring.step(simDt, elapsedSec);
    terrain.update(simDt, snap, elapsedSec);
    water.step(simDt, snap, elapsedSec, stage.orbit.zoom, stage.getCurrentDpr());
    giantCrab.update(simDt, snap, water, elapsedSec);
    islandProps.update(simDt, snap, water, elapsedSec);
    ecosystem.update(simDt, snap, water, elapsedSec);
    audio.update?.(simDt, snap);
  } else {
    // 暂停定格期间仍实时响应昼夜、主题、水体清澈度与物种显隐切换
    terrain.update(0, snap, elapsedSec);
    water.syncPausedVisuals?.(snap, elapsedSec);
    islandProps.syncVisibility?.(snap);
    ecosystem.syncVisibility?.(snap);
  }
  hud.syncDynamicReadouts(snap);

  stage.renderFrame(
    dt,
    snap,
    elapsedSec,
    jellySpring.state.energy > 0.02 || giantCrab.getState() === 'WAKING' || giantCrab.getState() === 'SETTLING',
  );

  if (warmupFramesLeft > 0) {
    warmupFramesLeft -= 1;
  } else {
    telemetryAcc += dt;
    telemetryFrames += 1;
    if (telemetryAcc >= 1.0) {
      const fps = Math.round(telemetryFrames / telemetryAcc);
      const frameMs = Math.round((telemetryAcc / telemetryFrames) * 10000) / 10;
      sdk?.reportTelemetry?.({
        fps,
        frameMs,
        drawCalls: stage.renderer.info.render.calls,
      });
      telemetryAcc = 0;
      telemetryFrames = 0;
    }
  }
}

rafId = window.requestAnimationFrame(tick);
