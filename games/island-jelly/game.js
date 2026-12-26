// L4 应用编排根：组装棚拍舞台、软体果冻、64×64 浅水、微缩生态、分区交互、毛玻璃 HUD、治愈声景与 GP_GAME_SDK v1

import { createAudioEngine } from './src/audio.js';
import { createFlavorController } from './src/flavors.js';
import { createHud } from './src/hud.js';
import { createInteraction } from './src/interaction.js';
import { createIslandWorld } from './src/islandWorld.js';
import { createJellySystem } from './src/jellyPhysics.js';
import { createLagoonWater } from './src/lagoonWater.js';
import { createStage } from './src/stage.js';

const STORAGE_KEY = 'gp_island_jelly_v1';
const sdk = window.GamePlatform;

const flavors = createFlavorController();
const audio = createAudioEngine();

let localMuted = false;
let platformMuted = Boolean(sdk?.isMuted?.());
let platformVolume = typeof sdk?.getRawVolume === 'function' ? sdk.getRawVolume() : 0.75;
let bestScore = 0;
let lastSubmittedScore = 0;
let lastSubmitAt = 0;
let pendingSubmitTimer = 0;
let saveDebounceTimer = 0;
let userEditedConfig = false;

let paused = false;
let rafId = 0;
let lastTime = performance.now();
let telemetryAcc = 0;
let telemetryFrames = 0;
let warmupFramesLeft = 4;

let interaction = null;

function flushSaveState() {
  if (saveDebounceTimer) {
    window.clearTimeout(saveDebounceTimer);
    saveDebounceTimer = 0;
  }
  const payload = {
    v: 1,
    flavorId: flavors.params.flavorId,
    firmness: flavors.params.firmness,
    damping: flavors.params.damping,
    tideLevel: flavors.params.tideLevel,
    clarity: flavors.params.clarity,
    localMuted,
    bestScore,
  };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {}
  sdk?.saveState?.(payload)?.catch?.(() => {});
}

// 400ms 防抖写入风味与 4 项滑块参数（退出或暂停前强制同步刷盘）
function scheduleSaveState() {
  if (saveDebounceTimer) window.clearTimeout(saveDebounceTimer);
  saveDebounceTimer = window.setTimeout(flushSaveState, 400);
}

// 4 秒节流上报治愈互动高分，切后台或退出前强制刷出未提交新高分
function submitScoreNow(force = false) {
  if (!interaction) return;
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
  if (cur > bestScore) {
    bestScore = cur;
    scheduleSaveState();
  }
  const st = interaction.getScoreState();
  sdk?.submitScore?.(cur, `${flavors.current.id} · 投椰 ${st.plunges}`, {
    flavorId: flavors.params.flavorId,
    plunges: st.plunges,
    crabs: st.crabs,
    wobbles: st.wobbles,
  })?.catch?.(() => {});
}

const hud = createHud(document, flavors.params, {
  onFlavorSelect(id) {
    audio.unlock();
    userEditedConfig = true;
    flavors.setFlavor(id, false);
    hud.syncParams(flavors.params);
    jelly.addImpulse(0.95, -0.72, -0.5);
    audio.playWobble(0.55);
    scheduleSaveState();
  },
  onParamChange(key, value) {
    audio.unlock();
    userEditedConfig = true;
    flavors.setParam(key, value);
    if (key === 'tideLevel') {
      lagoon.setTideLevel(flavors.params.tideLevel);
    }
    scheduleSaveState();
  },
  onToggleThrow() {
    audio.unlock();
    const next = !interaction.getThrowMode();
    interaction.setThrowMode(next);
    hud.setThrowActive(next);
    if (next) {
      interaction.throwRandomFromView();
    }
  },
  onShake() {
    audio.unlock();
    jelly.triggerShake(1.15);
    stage.orbitCamera.addShake(0.068);
    audio.playWobble(1.05);
  },
  onToggleMute() {
    audio.unlock();
    userEditedConfig = true;
    // 平台顶栏已静音时保持本地非静音，避免平台解除静音后游戏依然无声
    localMuted = platformMuted ? false : !localMuted;
    syncAudioSettings();
    scheduleSaveState();
  },
  onResetView() {
    audio.unlock();
    stage.orbitCamera.resetView();
  },
});

const stage = createStage(hud.getCanvasContainer());
const jelly = createJellySystem(stage.scene);
const lagoon = createLagoonWater(stage.scene, jelly);
const world = createIslandWorld(stage.scene, jelly, lagoon);

interaction = createInteraction(stage.renderer.domElement, stage, jelly, lagoon, world, {
  onFirstInteract() {
    audio.unlock();
    hud.scheduleHintFade();
  },
  onWobble(energy) {
    audio.unlock();
    audio.playWobble(energy);
  },
  onWaterStir(speedNorm) {
    audio.unlock();
    audio.updateWaterStir(speedNorm);
  },
  onPlop(intensity) {
    audio.unlock();
    audio.playPlop(intensity);
  },
  onCrab() {
    audio.unlock();
    audio.playCrabClick();
  },
  onPalm(dropped) {
    audio.unlock();
    audio.playWobble(dropped ? 0.65 : 0.35);
  },
  onLighthouse(on) {
    audio.unlock();
    audio.playChime(on);
  },
  onScoreChange(sc) {
    hud.updateScore(sc.total);
    submitScoreNow(false);
  },
});

function syncAudioSettings() {
  audio.setAudioState({ platformMuted, localMuted, platformVolume });
  hud.setMuted(audio.isEffectivelyMuted());
}

function syncFlavorVisuals() {
  stage.applyFlavorVisuals(flavors.current);
  jelly.applyFlavor(flavors.current);
  hud.applyVisualTheme(flavors.current);
}

function applyLoadedState(saved) {
  if (!saved || typeof saved !== 'object') return;
  if (Number.isFinite(Number(saved.bestScore))) {
    bestScore = Math.max(bestScore, Math.round(Number(saved.bestScore)));
  }
  // 若异步读档返回前玩家已手动调参，仅保留最高分记录，不回滚用户刚做的改动
  if (userEditedConfig) return;

  if (typeof saved.flavorId === 'string') {
    flavors.setFlavor(saved.flavorId, true);
  }
  if (saved.firmness !== undefined) flavors.setParam('firmness', saved.firmness);
  if (saved.damping !== undefined) flavors.setParam('damping', saved.damping);
  if (saved.tideLevel !== undefined) flavors.setParam('tideLevel', saved.tideLevel);
  if (saved.clarity !== undefined) flavors.setParam('clarity', saved.clarity);
  if (typeof saved.localMuted === 'boolean') localMuted = saved.localMuted;

  lagoon.setTideLevel(flavors.params.tideLevel);
  syncFlavorVisuals();
  hud.syncParams(flavors.params);
  syncAudioSettings();
}

window.addEventListener('pointerdown', () => audio.unlock(), { passive: true });
window.addEventListener('keydown', (e) => {
  if (e.key === 'F11') return;
  audio.unlock();
});

if (sdk?.getTheme) {
  flavors.applyPlatformTheme(sdk.getTheme(), true);
  flavors.update(10);
}
syncFlavorVisuals();
lagoon.setTideLevel(flavors.params.tideLevel);
hud.syncParams(flavors.params);
syncAudioSettings();

(async function hydrateSave() {
  let loaded = null;
  try {
    const res = await sdk?.loadState?.();
    if (res && typeof res === 'object') {
      loaded = res.state && typeof res.state === 'object' ? res.state : res;
    }
  } catch {}
  if (!loaded) {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) loaded = JSON.parse(raw);
    } catch {}
  }
  if (loaded) {
    applyLoadedState(loaded);
  }
})();

// 开屏轻颤迎宾，首帧呈现生动弹性与海浪微光
jelly.triggerShake(0.42);

function frame(now) {
  if (paused) return;
  rafId = window.requestAnimationFrame(frame);

  const rawDt = Math.max((now - lastTime) * 0.001, 0);
  const dt = Math.min(rawDt, 0.033);
  lastTime = now;

  // 仅在风味或清澈度过渡期间同步舞台、果冻材质与 DOM 主题变量，静止态零冗余开销
  if (flavors.update(Math.min(rawDt, 0.25))) {
    syncFlavorVisuals();
  }
  jelly.update(dt, flavors.params.firmness, flavors.params.damping);
  interaction.update(dt, jelly.state);
  lagoon.update(dt, jelly.state, flavors.current);
  world.update(dt, jelly.state, interaction.getFloatingObstacles(), flavors.current);
  audio.update(dt);
  stage.orbitCamera.update(dt);

  stage.renderer.render(stage.scene, stage.camera);

  // 跳过首几帧着色器编译热身耗时，避免把冷启动编译卡顿误报为正常帧率
  if (warmupFramesLeft > 0) {
    warmupFramesLeft -= 1;
    telemetryAcc = 0;
    telemetryFrames = 0;
  } else {
    telemetryAcc += rawDt;
    telemetryFrames += 1;
    if (telemetryAcc >= 1.0) {
      const fps = Math.round(telemetryFrames / telemetryAcc);
      const frameMs = Math.round((telemetryAcc * 10000) / Math.max(1, telemetryFrames)) / 10;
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

window.addEventListener('resize', () => stage.resize());

sdk?.onPause?.(() => {
  paused = true;
  interaction.cancelActiveDrag();
  submitScoreNow(true);
  if (saveDebounceTimer) flushSaveState();
  audio.suspend();
  if (rafId) {
    window.cancelAnimationFrame(rafId);
    rafId = 0;
  }
});

sdk?.onResume?.(() => {
  if (!paused) return;
  paused = false;
  audio.resume();
  lastTime = performance.now();
  rafId = window.requestAnimationFrame(frame);
});

sdk?.onAudioChange?.(({ muted, rawVolume, volume }) => {
  const nextMuted = Boolean(muted);
  if (platformMuted && !nextMuted) {
    localMuted = false;
  }
  platformMuted = nextMuted;
  if (typeof rawVolume === 'number') platformVolume = rawVolume;
  else if (typeof volume === 'number') platformVolume = volume;
  syncAudioSettings();
});

sdk?.onThemeChange?.((theme) => {
  flavors.applyPlatformTheme(theme, true);
  hud.syncParams(flavors.params);
});

sdk?.onRestart?.(() => {
  submitScoreNow(true);
  if (pendingSubmitTimer) {
    window.clearTimeout(pendingSubmitTimer);
    pendingSubmitTimer = 0;
  }
  lastSubmittedScore = 0;
  jelly.reset();
  lagoon.reset();
  world.reset();
  interaction.reset();
  interaction.setThrowMode(false);
  hud.setThrowActive(false);
  stage.orbitCamera.resetView();
  hud.updateScore(0);
});

window.addEventListener('beforeunload', () => {
  submitScoreNow(true);
  if (saveDebounceTimer) flushSaveState();
  if (pendingSubmitTimer) window.clearTimeout(pendingSubmitTimer);
  audio.dispose();
  hud.dispose();
  interaction.dispose();
  world.dispose();
  lagoon.dispose();
  jelly.dispose();
  stage.dispose();
});

rafId = window.requestAnimationFrame(frame);
