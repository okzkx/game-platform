/**
 * 烛火深渊（Torchlight Depths）主入口编排器
 * 职责边界：组装渲染舞台、程序化地牢网格、角色与特效池、纯逻辑仿真、哥特 HUD、WebAudio 声景与 GP_GAME_SDK v1，
 * 负责启动一次性 PSO 预热、输入互斥路由（F11 留给平台全屏）、切层资源重建、持久化战绩与 pagehide 全量显存释放。
 */
import * as THREE from 'three';
import { MAX_FRAME_DT, clamp } from './src/tdConstants.js';
import { createDungeonRenderer } from './src/dungeonRenderer.js';
import { createDungeonWorldMesh } from './src/dungeonWorldMesh.js';
import { createActorsAndVfx } from './src/actorsAndVfx.js';
import { createDungeonSim } from './src/dungeonSim.js';
import { createGothicHud } from './src/gothicHud.js';
import { createDungeonAudio } from './src/dungeonAudio.js';
import { attachAutotestHook } from './src/autotestHook.js';

const rootEl = document.getElementById('game-root');
const canvasEl = document.getElementById('game-canvas');
const hudEl = document.getElementById('hud-layer');
const sdk = window.GamePlatform;

// ==================== 1. 初始化 L1–L3 核心模块 ====================
const rendererCtx = createDungeonRenderer(canvasEl);
const worldMesh = createDungeonWorldMesh(rendererCtx.scene, rendererCtx.renderer, rendererCtx.heroTorchUniforms);
const actors = createActorsAndVfx(rendererCtx.scene, rendererCtx.heroTorchUniforms);
const sim = createDungeonSim({ seed: 0x54443236, initialDepth: 1 });
const audio = createDungeonAudio();

let isPaused = false;
let animTime = 0;
let bestDepthSaved = 1;
let totalKillsCareer = 0;
let bestScoreSaved = 0;
let stateLoaded = false;
let pendingSaveAfterLoad = false;
let userChangedModeLock = false;

function syncFloorAndResetVfx() {
  worldMesh.rebuildFloor(sim.state.floor);
  actors.resetTransientVfx();
  hud.clearDamageNumbers();
  rendererCtx.snapCamera();
}

function handleRestart() {
  audio.unlock();
  sim.restartRun();
  syncFloorAndResetVfx();
  hud.setOpeningBannerVisible(false);
}

const hud = createGothicHud(rootEl, hudEl, {
  onToggleModeLock: () => {
    audio.unlock();
    userChangedModeLock = true;
    sim.cycleModeLock();
    persistProgress();
  },
  onToggleMute: () => {
    audio.unlock();
    const nextMuted = !audio.isMuted();
    audio.setMuted(nextMuted);
    hud.setAudioState(nextMuted);
  },
  onRestart: handleRestart,
  onPickUpgrade: (idx) => {
    // 统一经由帧输入队列消费，保证鼠标/触控点卡同样触发强化音效、+30 HP 飘字与 0ms 手动夺权
    audio.unlock();
    pendingActions.pickUpgradeIdx = idx;
  },
});

// 初始建层 + 尺寸同步 + 启动一次性全父链 PSO 预热（消除首战掉帧）
rendererCtx.resize(rootEl.clientWidth || window.innerWidth, rootEl.clientHeight || window.innerHeight);
worldMesh.rebuildFloor(sim.state.floor);
rendererCtx.updateCameraAndLights(sim.state, 0.016, 0);
worldMesh.syncDynamicWorld(sim.state, 0);
actors.syncFromSim(sim.state, [], 0, 0);
rendererCtx.warmupPipeline([...worldMesh.getWarmupNodes(), ...actors.warmupNodes]);

// ==================== 2. 输入状态与画布/HUD 严格互斥路由 ====================
const keysDown = new Set();
const pendingActions = {
  attack: false,
  dash: false,
  burst: false,
  potion: false,
  pickUpgradeIdx: -1,
};
let mouseDownLeft = false;
let hasPointerAim = false;
const pointerNdc = new THREE.Vector2(0, 0);
const raycaster = new THREE.Raycaster();
const aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.85);
const aimHit = new THREE.Vector3();

function isHudInteractiveTarget(target) {
  return Boolean(target && typeof target.closest === 'function' && target.closest('[data-hud-interactive="true"]'));
}

function updatePointerAim(clientX, clientY) {
  const rect = canvasEl.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  hasPointerAim = true;
}

function computeMouseAimAngle() {
  if (!hasPointerAim) return null;
  raycaster.setFromCamera(pointerNdc, rendererCtx.camera);
  if (!raycaster.ray.intersectPlane(aimPlane, aimHit)) return null;
  const dx = aimHit.x - sim.state.hero.x;
  const dz = aimHit.z - sim.state.hero.z;
  if (dx * dx + dz * dz < 0.04) return null;
  return Math.atan2(dx, dz);
}

const onKeyDown = (e) => {
  // F11 完整让给平台沉浸全屏，绝不拦截
  if (e.code === 'F11') return;
  audio.unlock();

  if (e.code === 'F1') {
    e.preventDefault();
    hud.toggleHintVisible();
    return;
  }
  if (e.code === 'Tab') {
    e.preventDefault();
    userChangedModeLock = true;
    sim.cycleModeLock();
    persistProgress();
    return;
  }
  if (e.code === 'KeyR' && !e.ctrlKey && !e.metaKey) {
    handleRestart();
    return;
  }
  if (sim.state.pendingUpgradeChoices) {
    if (e.code === 'Digit1') pendingActions.pickUpgradeIdx = 0;
    else if (e.code === 'Digit2') pendingActions.pickUpgradeIdx = 1;
    else if (e.code === 'Digit3') pendingActions.pickUpgradeIdx = 2;
  }
  if (e.code === 'KeyJ') pendingActions.attack = true;
  if (e.code === 'Space') {
    e.preventDefault();
    pendingActions.dash = true;
  }
  if (e.code === 'KeyK') pendingActions.burst = true;
  if (e.code === 'KeyQ') pendingActions.potion = true;

  if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
    e.preventDefault();
  }
  keysDown.add(e.code);
};

const onKeyUp = (e) => {
  keysDown.delete(e.code);
};

const onWindowBlur = () => {
  keysDown.clear();
  mouseDownLeft = false;
};

const onPointerDown = (e) => {
  audio.unlock();
  if (isHudInteractiveTarget(e.target)) return;
  updatePointerAim(e.clientX, e.clientY);
  if (e.button === 0) {
    mouseDownLeft = true;
    pendingActions.attack = true;
  } else if (e.button === 2) {
    pendingActions.burst = true;
  }
};

const onPointerMove = (e) => {
  if (isHudInteractiveTarget(e.target)) return;
  updatePointerAim(e.clientX, e.clientY);
};

const onPointerUp = (e) => {
  if (e.button === 0) mouseDownLeft = false;
};

const onContextMenu = (e) => {
  if (!isHudInteractiveTarget(e.target)) {
    e.preventDefault();
  }
};

const onResize = () => {
  rendererCtx.resize(rootEl.clientWidth || window.innerWidth, rootEl.clientHeight || window.innerHeight);
};

window.addEventListener('keydown', onKeyDown);
window.addEventListener('keyup', onKeyUp);
window.addEventListener('blur', onWindowBlur);
canvasEl.addEventListener('pointerdown', onPointerDown);
window.addEventListener('pointermove', onPointerMove);
window.addEventListener('pointerup', onPointerUp);
canvasEl.addEventListener('contextmenu', onContextMenu);
window.addEventListener('resize', onResize);

function collectManualInput() {
  const touch = hud.consumeTouchInput();

  let screenX = 0;
  let screenY = 0;
  if (keysDown.has('KeyD') || keysDown.has('ArrowRight')) screenX += 1;
  if (keysDown.has('KeyA') || keysDown.has('ArrowLeft')) screenX -= 1;
  if (keysDown.has('KeyS') || keysDown.has('ArrowDown')) screenY += 1;
  if (keysDown.has('KeyW') || keysDown.has('ArrowUp')) screenY -= 1;

  // 将屏幕 WASD 方向旋转 45° 对齐斜对角等距相机平面（W=西北、D=东北）
  let moveX = touch.moveX;
  let moveZ = touch.moveZ;
  if (screenX !== 0 || screenY !== 0) {
    const c45 = Math.SQRT1_2;
    moveX = (screenX + screenY) * c45;
    moveZ = (screenY - screenX) * c45;
  }

  const attack = pendingActions.attack || mouseDownLeft || touch.attack;
  const dash = pendingActions.dash || touch.dash;
  const burst = pendingActions.burst || touch.burst;
  const potion = pendingActions.potion || touch.potion;
  const pickUpgradeIdx = pendingActions.pickUpgradeIdx;

  pendingActions.attack = false;
  pendingActions.dash = false;
  pendingActions.burst = false;
  pendingActions.potion = false;
  pendingActions.pickUpgradeIdx = -1;

  const hasAny =
    Math.abs(moveX) > 0.05 ||
    Math.abs(moveZ) > 0.05 ||
    attack ||
    dash ||
    burst ||
    potion ||
    pickUpgradeIdx >= 0;

  if (!hasAny) return null;

  const mouseAim = computeMouseAimAngle();
  let aimAngle = sim.state.hero.facing;
  if (mouseAim !== null && (mouseDownLeft || attack || burst)) {
    aimAngle = mouseAim;
  } else if (Math.abs(moveX) > 0.05 || Math.abs(moveZ) > 0.05) {
    aimAngle = Math.atan2(moveX, moveZ);
  } else if (mouseAim !== null) {
    aimAngle = mouseAim;
  }

  return { moveX, moveZ, aimAngle, attack, dash, burst, potion, pickUpgradeIdx };
}

// ==================== 3. GP_GAME_SDK v1 存档、排行榜、三主题与遥测闭环 ====================
function persistProgress() {
  const st = sim.state;
  bestDepthSaved = Math.max(bestDepthSaved, st.maxDepthReached, st.depth);
  bestScoreSaved = Math.max(bestScoreSaved, st.score);
  if (sdk && !stateLoaded) {
    // 异步 loadState 尚未返回前暂缓落盘，杜绝初始默认值覆写清空玩家历史存档
    pendingSaveAfterLoad = true;
    return;
  }
  try {
    const req = sdk?.saveState?.({
      bestDepth: bestDepthSaved,
      bestScore: bestScoreSaved,
      totalKillsCareer,
      modeLock: st.modeLock,
    });
    if (req && typeof req.catch === 'function') req.catch(() => {});
  } catch {
    /* 独立浏览器离线无 SDK 时静默跳过 */
  }
}

function submitRunScore(label) {
  const st = sim.state;
  if (st.score <= 0) return;
  try {
    const req = sdk?.submitScore?.(st.score, label || `第 ${st.depth} 层 · ${st.totalKills} 杀`, {
      depth: st.depth,
      kills: st.totalKills,
      gold: st.gold,
      braziers: st.braziersLitTotal,
    });
    if (req && typeof req.catch === 'function') req.catch(() => {});
  } catch {
    /* 忽略离线无宿主 */
  }
}

if (sdk) {
  // 异步恢复历史存档并与本局已推进进度做无损合并
  Promise.resolve()
    .then(() => sdk.loadState?.())
    .then((saved) => {
      if (saved && typeof saved === 'object') {
        if (typeof saved.bestDepth === 'number') bestDepthSaved = Math.max(bestDepthSaved, saved.bestDepth);
        if (typeof saved.bestScore === 'number') bestScoreSaved = Math.max(bestScoreSaved, saved.bestScore);
        if (typeof saved.totalKillsCareer === 'number') {
          totalKillsCareer += Math.max(0, saved.totalKillsCareer);
        }
        if (
          !userChangedModeLock &&
          (saved.modeLock === 'auto' || saved.modeLock === 'manual' || saved.modeLock === 'dynamic')
        ) {
          sim.state.modeLock = saved.modeLock;
          sim.state.mode = saved.modeLock === 'manual' ? 'manual' : 'auto';
        }
      }
    })
    .catch(() => {})
    .finally(() => {
      stateLoaded = true;
      if (pendingSaveAfterLoad) {
        pendingSaveAfterLoad = false;
        persistProgress();
      }
    });

  sdk.onPause?.(() => {
    isPaused = true;
    audio.setPaused(true);
    telemetryAccum = 0;
    telemetryFrames = 0;
    telemetryMsSum = 0;
    persistProgress();
  });
  sdk.onResume?.(() => {
    isPaused = false;
    audio.setPaused(false);
    telemetryAccum = 0;
    telemetryFrames = 0;
    telemetryMsSum = 0;
    lastFrameTs = performance.now();
  });
  sdk.onRestart?.(() => {
    handleRestart();
  });
  sdk.onAudioChange?.((payload) => {
    if (!payload) return;
    // 静音时优先读 rawVolume，防止 payload.volume=0 覆盖主音量导致局内解除静音后无声
    const rawVol = typeof payload.rawVolume === 'number' ? payload.rawVolume : payload.volume;
    if (typeof rawVol === 'number' && (!payload.muted || typeof payload.rawVolume === 'number')) {
      audio.setMasterVolume(rawVol);
    }
    if (typeof payload.muted === 'boolean') {
      audio.setMuted(payload.muted);
      hud.setAudioState(payload.muted);
    }
  });
  sdk.onThemeChange?.((theme) => {
    // 暂停定格期间切换平台三主题仍即时刷新 HUD 配色
    const t = typeof theme === 'string' ? theme : theme?.theme;
    hud.setTheme(t);
  });

  // 同步宿主在注册监听前可能已下发的初始主题、音量与暂停状态快照
  const hostTheme = document.documentElement.dataset.gpTheme;
  if (hostTheme) hud.setTheme(hostTheme);
  if (typeof sdk.getRawVolume === 'function') {
    const v = sdk.getRawVolume();
    if (typeof v === 'number') audio.setMasterVolume(v);
  }
  if (typeof sdk.isMuted === 'function') {
    const m = Boolean(sdk.isMuted());
    audio.setMuted(m);
    hud.setAudioState(m);
  }
  if (typeof sdk.isPaused === 'function' && sdk.isPaused()) {
    isPaused = true;
    audio.setPaused(true);
  }
  sdk.ready?.();
} else {
  stateLoaded = true;
}

// ==================== 4. 视觉同步、自动化钩子与主循环 ====================
function syncVisuals(dt) {
  animTime += dt;
  const w = rootEl.clientWidth || window.innerWidth;
  const h = rootEl.clientHeight || window.innerHeight;
  rendererCtx.updateCameraAndLights(sim.state, dt, animTime);
  worldMesh.syncDynamicWorld(sim.state, animTime);
  actors.syncFromSim(sim.state, sim.state.events, dt, animTime);
  hud.update(sim.state, rendererCtx.camera, w, h, dt, animTime);
}

attachAutotestHook({
  sim,
  rendererCtx,
  worldMesh,
  actors,
  hud,
  syncVisuals,
  setPaused: (p) => {
    isPaused = Boolean(p);
    audio.setPaused(isPaused);
  },
  getPaused: () => isPaused,
});

let rafId = 0;
let lastFrameTs = performance.now();
let telemetryAccum = 0;
let telemetryFrames = 0;
let telemetryMsSum = 0;
let disposed = false;

function loop(now) {
  if (disposed) return;
  rafId = requestAnimationFrame(loop);

  const rawFrameMs = Math.max(0.5, now - lastFrameTs);
  lastFrameTs = now;
  const dt = clamp(rawFrameMs / 1000, 0, MAX_FRAME_DT);

  if (!isPaused) {
    const manualInput = collectManualInput();
    const prevDepth = sim.state.depth;
    const prevKills = sim.state.totalKills;
    sim.step(dt, manualInput);

    if (sim.state.totalKills > prevKills) {
      totalKillsCareer += sim.state.totalKills - prevKills;
    }

    const floorChanged =
      sim.state.depth !== prevDepth || sim.state.events.some((ev) => ev.type === 'floorChanged');
    if (floorChanged) {
      syncFloorAndResetVfx();
      persistProgress();
      if (sim.state.depth > prevDepth) {
        submitRunScore(`抵达第 ${sim.state.depth} 层 · ${sim.state.totalKills} 杀`);
      }
    }

    if (sim.state.events.some((ev) => ev.type === 'heroDefeat')) {
      persistProgress();
      submitRunScore(`止步第 ${sim.state.depth} 层 · ${sim.state.totalKills} 杀`);
    }

    audio.updateAmbient(dt);
    audio.handleEvents(sim.state.events);
    syncVisuals(dt);
    rendererCtx.renderFrame(rawFrameMs);

    // 仅在活跃运行态上报真实帧率遥测，暂停态立即停止上报
    telemetryAccum += rawFrameMs;
    telemetryFrames += 1;
    telemetryMsSum += rawFrameMs;
    if (telemetryAccum >= 650) {
      const avgMs = telemetryMsSum / Math.max(1, telemetryFrames);
      const fps = Math.round(1000 / Math.max(1, avgMs));
      try {
        sdk?.reportTelemetry?.({
          fps,
          frameMs: Number(avgMs.toFixed(1)),
          drawCalls: rendererCtx.getDrawCalls(),
        });
      } catch {
        /* 忽略离线无宿主 */
      }
      telemetryAccum = 0;
      telemetryFrames = 0;
      telemetryMsSum = 0;
    }
  }
}

// 立即渲染首帧（零阻塞开屏即活）
syncVisuals(0.016);
rendererCtx.renderFrame(16.6);
rafId = requestAnimationFrame(loop);

// ==================== 5. pagehide 彻底释放全部显存、定时器与事件监听 ====================
function cleanupAll() {
  if (disposed) return;
  disposed = true;
  cancelAnimationFrame(rafId);
  persistProgress();
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('keyup', onKeyUp);
  window.removeEventListener('blur', onWindowBlur);
  canvasEl.removeEventListener('pointerdown', onPointerDown);
  window.removeEventListener('pointermove', onPointerMove);
  window.removeEventListener('pointerup', onPointerUp);
  canvasEl.removeEventListener('contextmenu', onContextMenu);
  window.removeEventListener('resize', onResize);
  audio.dispose();
  hud.dispose();
  actors.dispose();
  worldMesh.dispose();
  rendererCtx.dispose();
}

window.addEventListener('pagehide', cleanupAll);
window.addEventListener('beforeunload', cleanupAll);
