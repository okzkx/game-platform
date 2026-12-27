/**
 * 重力迷宫滚球主调度入口：1/120s 固定步长、左/右键互斥输入、平台 SDK 存档迁移与遥测生命周期。
 */

import * as THREE from 'three';
import {
  FIXED_DT,
  MARBLE_PRESETS,
  MAX_FRAME_DT,
  createDefaultSaveState,
  migrateSaveState,
} from './src/constants.js';
import { createWoodPbrTextures } from './src/woodPbrTextures.js';
import { createLabyrinthRenderer } from './src/renderer.js';
import { createGimbalBoxMesh } from './src/gimbalBoxMesh.js';
import { createLevelBuilder } from './src/levelBuilder.js';
import { LEVELS } from './src/levelsData.js';
import {
  createSimState,
  resetLevelState,
  stepMarbleSubstep,
} from './src/marblePhysics.js';
import { createHudController } from './src/hudController.js';
import { createAudioEngine } from './src/audioEngine.js';
import { attachDebugHook } from './src/debugHook.js';

const LOCAL_SAVE_KEY = 'gp_tilt_labyrinth_v2_save';
const sdk = window.GamePlatform || null;

const stageEl = document.getElementById('stage');
const pbr = createWoodPbrTextures();
const rendererCtrl = createLabyrinthRenderer(stageEl);
const gimbal = createGimbalBoxMesh(rendererCtrl.scene, pbr);
const levelBuilder = createLevelBuilder(gimbal.innerBoardGroup, pbr);
const audio = createAudioEngine();

let saveData = loadLocalSaveFallback();
let totalScore = saveData.bestScore || 0;
let userTouchedMarble = false;
let hasUserInteracted = false;
let currentTheme = 'light';
let isMuted = false;
let isPaused = false;
let hidePauseOverlay = false;
let disposed = false;

// 提升主循环状态至模块顶层避免闭包冗余分配
let rafId = 0;
let lastPerf = 0;
let accum = 0;
let telemetryAccum = 0;
let telemetryFrames = 0;
let winCardTimer = 0;
let pendingWinSummary = null;

// 多路互斥输入态：键盘、左键倾板拖拽、右键视角微调、窄屏虚拟盘与调试覆盖
const keysDown = new Set();
const dragTilt = { active: false, pointerId: null, startX: 0, startY: 0, x: 0, z: 0 };
const inspectDrag = { active: false, pointerId: null, lastX: 0, lastY: 0 };
const touchTilt = { x: 0, z: 0 };
let debugTiltOverride = null;

const sim = createSimState(Math.max(0, Math.min(LEVELS.length - 1, (saveData.lastLevel || 1) - 1)));
const tmpPortalWorld = new THREE.Vector3();

function loadLocalSaveFallback() {
  try {
    const raw = window.localStorage.getItem(LOCAL_SAVE_KEY);
    if (raw) return migrateSaveState(JSON.parse(raw), LEVELS.length);
  } catch {
    // 忽略沙盒存储限制
  }
  return createDefaultSaveState();
}

function persistSave() {
  try {
    window.localStorage.setItem(LOCAL_SAVE_KEY, JSON.stringify(saveData));
  } catch {
    // 忽略
  }
  if (sdk && typeof sdk.saveState === 'function') {
    Promise.resolve(sdk.saveState(saveData)).catch(() => {});
  }
}

function mergeIncomingSave(raw) {
  const incoming = migrateSaveState(raw, LEVELS.length);
  const mergedStars = { ...incoming.starsByLevel };
  for (const [k, v] of Object.entries(saveData.starsByLevel)) {
    mergedStars[k] = Math.max(Number(mergedStars[k] || 0), Number(v || 0));
  }
  const mergedTime = { ...incoming.bestTimeByLevel };
  for (const [k, v] of Object.entries(saveData.bestTimeByLevel)) {
    const inc = Number(mergedTime[k]);
    mergedTime[k] = Number.isFinite(inc) && inc > 0 ? Math.min(inc, Number(v)) : Number(v);
  }
  const mergedUnlocked = Math.max(saveData.unlockedLevel, incoming.unlockedLevel);
  const hasExplicitIncomingMarble = Boolean(
    raw && typeof raw === 'object' && typeof raw.marbleId === 'string' && MARBLE_PRESETS[raw.marbleId],
  );
  const chosenLast = incoming.unlockedLevel >= saveData.unlockedLevel
    ? (incoming.lastLevel || saveData.lastLevel)
    : saveData.lastLevel;

  saveData = {
    version: 2,
    unlockedLevel: mergedUnlocked,
    bestScore: Math.max(saveData.bestScore, incoming.bestScore),
    lastLevel: Math.max(1, Math.min(mergedUnlocked, chosenLast)),
    marbleId: (!userTouchedMarble && hasExplicitIncomingMarble) ? incoming.marbleId : saveData.marbleId,
    starsByLevel: mergedStars,
    bestTimeByLevel: mergedTime,
  };
  totalScore = Math.max(totalScore, saveData.bestScore);
  gimbal.setMarbleMaterial(saveData.marbleId);
  hud.setMarbleActive(saveData.marbleId);
  hud.refreshStars(sim.levelIdx, saveData);
}

function restartCurrentLevel() {
  rendererCtrl.resetInspectOffset();
  loadLevel(sim.levelIdx, false);
  if (isPaused) renderSingleFrame(true);
}

function advanceNextLevel() {
  const nextIdx = (sim.levelIdx + 1) % LEVELS.length;
  loadLevel(nextIdx, false);
  if (isPaused) renderSingleFrame(true);
}

const hud = createHudController({
  onSelectLevel: (idx) => {
    if (idx + 1 > saveData.unlockedLevel) return;
    hasUserInteracted = true;
    audio.unlock();
    loadLevel(idx, false);
    if (isPaused) renderSingleFrame(true);
  },
  onSelectMarble: (mid) => {
    hasUserInteracted = true;
    audio.unlock();
    userTouchedMarble = true;
    applyMarble(mid, true);
    if (isPaused) renderSingleFrame(true);
  },
  onToggleMute: () => {
    audio.unlock();
    setMuted(!isMuted);
  },
  onTogglePause: () => {
    audio.unlock();
    setPaused(!isPaused, false);
  },
  onResume: () => {
    audio.unlock();
    setPaused(false, false);
  },
  onResetLevel: () => {
    hasUserInteracted = true;
    audio.unlock();
    restartCurrentLevel();
  },
  onNextLevel: () => {
    hasUserInteracted = true;
    audio.unlock();
    advanceNextLevel();
  },
  onTouchTilt: (tx, tz) => {
    if (tx !== 0 || tz !== 0) hasUserInteracted = true;
    audio.unlock();
    touchTilt.x = tx;
    touchTilt.z = tz;
  },
});

function resetInputs() {
  keysDown.clear();
  dragTilt.active = false;
  dragTilt.pointerId = null;
  dragTilt.x = 0;
  dragTilt.z = 0;
  if (inspectDrag.active) {
    inspectDrag.active = false;
    inspectDrag.pointerId = null;
    rendererCtrl.resetInspectOffset();
  }
  touchTilt.x = 0;
  touchTilt.z = 0;
  hud.resetTouchInput();
}

function getCombinedTiltInput() {
  if (debugTiltOverride) return debugTiltOverride;
  let kx = 0;
  let kz = 0;
  if (keysDown.has('KeyW') || keysDown.has('ArrowUp')) kx -= 1;
  if (keysDown.has('KeyS') || keysDown.has('ArrowDown')) kx += 1;
  if (keysDown.has('KeyA') || keysDown.has('ArrowLeft')) kz += 1;
  if (keysDown.has('KeyD') || keysDown.has('ArrowRight')) kz -= 1;
  if (kx !== 0 && kz !== 0) {
    const inv = Math.SQRT1_2;
    kx *= inv;
    kz *= inv;
  }
  const tiltX = Math.max(-1, Math.min(1, kx + dragTilt.x + touchTilt.x));
  const tiltZ = Math.max(-1, Math.min(1, kz + dragTilt.z + touchTilt.z));
  return { tiltX, tiltZ };
}

function applyMarble(marbleId, shouldPersist = true) {
  const validId = MARBLE_PRESETS[marbleId] ? marbleId : 'chrome';
  saveData.marbleId = validId;
  gimbal.setMarbleMaterial(validId);
  hud.setMarbleActive(validId);
  if (shouldPersist) persistSave();
}

function applyTheme(themeId) {
  currentTheme = themeId === 'dark' || themeId === 'warm_beige' ? themeId : 'light';
  rendererCtrl.applyTheme(currentTheme);
  hud.setTheme(currentTheme);
  if (isPaused) renderSingleFrame(true);
}

function setMuted(m) {
  isMuted = Boolean(m);
  audio.setMuted(isMuted);
  hud.setMutedState(isMuted);
}

function loadLevel(idx, skipPersist = false) {
  const targetIdx = Math.max(0, Math.min(LEVELS.length - 1, Math.floor(idx)));
  resetInputs();
  pendingWinSummary = null;
  winCardTimer = 0;
  hud.hideWinCard();
  resetLevelState(sim, targetIdx);
  levelBuilder.buildLevel(sim.level);

  saveData.lastLevel = sim.level.id;
  if (!skipPersist) persistSave();

  syncVisualScene(0, true);
  hud.sync(sim, saveData, totalScore, true);
  hud.refreshStars(sim.levelIdx, saveData);
}

function handleSimEvents(events) {
  const preset = MARBLE_PRESETS[gimbal.getMarbleId()] || MARBLE_PRESETS.chrome;
  for (let i = 0; i < events.length; i += 1) {
    const ev = events[i];
    if (ev.type === 'wall') {
      audio.playWallHit(ev.impact, preset.hitBright);
    } else if (ev.type === 'bumper') {
      audio.playBumperHit(ev.impact);
    } else if (ev.type === 'pad') {
      audio.playPadAndGate();
    } else if (ev.type === 'turnstile') {
      audio.playTurnstileTick(ev.impact);
    } else if (ev.type === 'fall') {
      audio.playFall(ev.kind);
    } else if (ev.type === 'coin') {
      audio.playCoin();
    } else if (ev.type === 'key') {
      audio.playKey(ev.portalUnlocked);
    } else if (ev.type === 'win') {
      handleLevelWin(ev.summary);
    }
  }
}

function handleLevelWin(summary) {
  pendingWinSummary = summary;
  winCardTimer = 0;
  audio.playWin(summary.stars);

  const lvlKey = String(sim.level.id);
  const prevStars = Number(saveData.starsByLevel[lvlKey] || 0);
  if (summary.stars > prevStars) saveData.starsByLevel[lvlKey] = summary.stars;

  const prevBest = Number(saveData.bestTimeByLevel[lvlKey]);
  if (!Number.isFinite(prevBest) || prevBest <= 0 || summary.timeSec < prevBest) {
    saveData.bestTimeByLevel[lvlKey] = summary.timeSec;
  }

  if (sim.level.id < LEVELS.length) {
    saveData.unlockedLevel = Math.max(saveData.unlockedLevel, sim.level.id + 1);
  }
  totalScore += summary.levelScore;
  if (totalScore > saveData.bestScore) saveData.bestScore = totalScore;

  hud.refreshStars(sim.levelIdx, saveData);
  persistSave();

  if (sdk && typeof sdk.submitScore === 'function') {
    const starTotal = Object.values(saveData.starsByLevel).reduce((a, b) => a + Number(b || 0), 0);
    Promise.resolve(
      sdk.submitScore(totalScore, `LV${sim.level.id} ${summary.stars}★ · 总${starTotal}★`, {
        level: sim.level.id,
        stars: summary.stars,
        timeSec: summary.timeSec,
        falls: summary.falls,
        coins: summary.coinsCollected,
      }),
    ).catch(() => {});
  }
}

function syncVisualScene(dt = 0, immediateHud = false) {
  rendererCtrl.updateCamera(dt);
  gimbal.sync(sim);
  levelBuilder.sync(sim, sim.timeSec, rendererCtrl.camera, rendererCtrl.isDarkTheme());
  levelBuilder.getPortalWorldPos(tmpPortalWorld);
  rendererCtrl.setPortalLightPosition(tmpPortalWorld.x, tmpPortalWorld.y + 0.85, tmpPortalWorld.z, sim.portalUnlocked);
  hud.sync(sim, saveData, totalScore, immediateHud);
}

function renderSingleFrame(forceShadow = true) {
  syncVisualScene(0, true);
  rendererCtrl.renderFrame({ frameMs: 16, forceShadow });
}

function stopLoop() {
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
}

function startLoop() {
  if (disposed || isPaused || rafId) return;
  lastPerf = performance.now();
  accum = 0;
  rafId = requestAnimationFrame(tick);
}

function setPaused(nextPaused, silentOverlay = false) {
  const next = Boolean(nextPaused);
  const nextHide = Boolean(silentOverlay);
  if (next === isPaused && nextHide === hidePauseOverlay) return;
  isPaused = next;
  hidePauseOverlay = nextHide;
  audio.setPaused(isPaused);
  hud.setPausedState(isPaused, hidePauseOverlay);
  if (isPaused) {
    resetInputs();
    stopLoop();
    renderSingleFrame(true);
  } else {
    startLoop();
  }
}

function stepSubsteps(count, inputOverride = null) {
  const evs = [];
  const inp = inputOverride || getCombinedTiltInput();
  for (let i = 0; i < count; i += 1) {
    stepMarbleSubstep(sim, inp, FIXED_DT, evs);
  }
  handleSimEvents(evs);
  syncVisualScene(count * FIXED_DT, false);
}

function tick(nowPerf) {
  rafId = 0;
  if (disposed || isPaused) return;

  const rawDt = Math.max(0, (nowPerf - lastPerf) / 1000);
  lastPerf = nowPerf;
  const frameDt = Math.min(rawDt, MAX_FRAME_DT);
  accum = Math.min(accum + frameDt, MAX_FRAME_DT * 2);

  const input = getCombinedTiltInput();
  const events = [];
  while (accum >= FIXED_DT) {
    stepMarbleSubstep(sim, input, FIXED_DT, events);
    accum -= FIXED_DT;
  }
  if (events.length > 0) handleSimEvents(events);

  // 延迟 0.52s 弹出三星结算浮卡，让玩家完整欣赏滚球吸入翡翠星盘动画
  if (pendingWinSummary && sim.status === 'won') {
    winCardTimer += frameDt;
    if (winCardTimer >= 0.52) {
      const s = pendingWinSummary;
      pendingWinSummary = null;
      hud.showWinCard(s, sim.level, sim.levelIdx >= LEVELS.length - 1);
    }
  }

  const speed = Math.hypot(sim.ball.vx, sim.ball.vz);
  audio.updateRoll(speed, sim.onBridge, sim.status === 'playing');

  syncVisualScene(frameDt, false);
  rendererCtrl.renderFrame({ frameMs: rawDt * 1000, forceShadow: false });

  // 每 0.5s 向宿主上报真实帧率、帧耗时与 DrawCall（C06）
  telemetryAccum += rawDt;
  telemetryFrames += 1;
  if (telemetryAccum >= 0.5) {
    if (sdk && typeof sdk.reportTelemetry === 'function') {
      const avgMs = (telemetryAccum / Math.max(1, telemetryFrames)) * 1000;
      const fps = Math.round(1000 / Math.max(1, avgMs));
      sdk.reportTelemetry({
        fps,
        frameMs: Number(avgMs.toFixed(1)),
        drawCalls: rendererCtrl.getDrawCalls(),
      });
    }
    telemetryAccum = 0;
    telemetryFrames = 0;
  }

  if (!disposed && !isPaused) {
    rafId = requestAnimationFrame(tick);
  }
}

// --- 指针输入：左键拖拽倾板 vs 右键微调检视视角严格互斥（松手柔和回中 + 和弦键校验）---
function onStagePointerDown(e) {
  if (e.target.closest('[data-hud-interactive="true"]')) return;
  hasUserInteracted = true;
  audio.unlock();

  if (e.button === 2) {
    dragTilt.active = false;
    dragTilt.pointerId = null;
    dragTilt.x = 0;
    dragTilt.z = 0;
    inspectDrag.active = true;
    inspectDrag.pointerId = e.pointerId;
    inspectDrag.lastX = e.clientX;
    inspectDrag.lastY = e.clientY;
    try { stageEl.setPointerCapture(e.pointerId); } catch { /* 忽略 */ }
    return;
  }

  if (e.button === 0 && !inspectDrag.active) {
    dragTilt.active = true;
    dragTilt.pointerId = e.pointerId;
    dragTilt.startX = e.clientX;
    dragTilt.startY = e.clientY;
    dragTilt.x = 0;
    dragTilt.z = 0;
    try { stageEl.setPointerCapture(e.pointerId); } catch { /* 忽略 */ }
  }
}

function onStagePointerMove(e) {
  if (inspectDrag.active && e.pointerId === inspectDrag.pointerId) {
    if (e.pointerType === 'mouse' && (e.buttons & 2) === 0) {
      inspectDrag.active = false;
      inspectDrag.pointerId = null;
      rendererCtrl.resetInspectOffset();
      if (isPaused) renderSingleFrame(false);
      return;
    }
    const dx = e.clientX - inspectDrag.lastX;
    const dy = e.clientY - inspectDrag.lastY;
    inspectDrag.lastX = e.clientX;
    inspectDrag.lastY = e.clientY;
    rendererCtrl.addInspectOffset(dx, dy);
    if (isPaused) renderSingleFrame(false);
    return;
  }
  if (dragTilt.active && e.pointerId === dragTilt.pointerId) {
    if (e.pointerType === 'mouse' && ((e.buttons & 1) === 0 || (e.buttons & 2) !== 0)) {
      dragTilt.active = false;
      dragTilt.pointerId = null;
      dragTilt.x = 0;
      dragTilt.z = 0;
      return;
    }
    const span = Math.max(85, Math.min(stageEl.clientWidth, stageEl.clientHeight) * 0.22);
    const dx = Math.max(-1, Math.min(1, (e.clientX - dragTilt.startX) / span));
    const dy = Math.max(-1, Math.min(1, (e.clientY - dragTilt.startY) / span));
    // 右拖让球向右滚 (+X -> tiltZ < 0)；下拖让球向下滚 (+Z -> tiltX > 0)
    dragTilt.z = -dx;
    dragTilt.x = dy;
  }
}

function onStagePointerUp(e) {
  if (inspectDrag.active && e.pointerId === inspectDrag.pointerId) {
    inspectDrag.active = false;
    inspectDrag.pointerId = null;
    rendererCtrl.resetInspectOffset();
    if (isPaused) renderSingleFrame(false);
  }
  if (dragTilt.active && e.pointerId === dragTilt.pointerId) {
    dragTilt.active = false;
    dragTilt.pointerId = null;
    dragTilt.x = 0;
    dragTilt.z = 0;
  }
}

function onContextMenu(e) {
  e.preventDefault();
}

function onKeyDown(e) {
  if (e.code === 'F11') return; // 全屏热键透传宿主
  if (e.ctrlKey || e.altKey || e.metaKey) return;

  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
    e.preventDefault();
  }
  hasUserInteracted = true;
  audio.unlock();

  if (e.code === 'KeyP' || e.code === 'Escape') {
    setPaused(!isPaused, false);
    return;
  }
  if (e.code === 'KeyM') {
    setMuted(!isMuted);
    return;
  }
  if (e.code === 'KeyR') {
    restartCurrentLevel();
    return;
  }
  if ((e.code === 'Enter' || e.code === 'Space') && sim.status === 'won') {
    advanceNextLevel();
    return;
  }
  if (e.code.startsWith('Digit') && e.code.length === 6) {
    const num = Number(e.code.charAt(5));
    if (num >= 1 && num <= LEVELS.length && num <= saveData.unlockedLevel) {
      loadLevel(num - 1, false);
      if (isPaused) renderSingleFrame(true);
      return;
    }
  }
  keysDown.add(e.code);
}

function onKeyUp(e) {
  keysDown.delete(e.code);
}

function onResize() {
  rendererCtrl.resize(stageEl.clientWidth || window.innerWidth, stageEl.clientHeight || window.innerHeight);
  if (isPaused) renderSingleFrame(false);
}

function onWindowBlur() {
  resetInputs();
}

function onVisibilityChange() {
  if (document.hidden) {
    resetInputs();
    audio.updateRoll(0, false, false);
  }
}

stageEl.addEventListener('pointerdown', onStagePointerDown);
stageEl.addEventListener('pointermove', onStagePointerMove);
stageEl.addEventListener('pointerup', onStagePointerUp);
stageEl.addEventListener('pointercancel', onStagePointerUp);
stageEl.addEventListener('contextmenu', onContextMenu);
window.addEventListener('keydown', onKeyDown);
window.addEventListener('keyup', onKeyUp);
window.addEventListener('resize', onResize);
window.addEventListener('blur', onWindowBlur);
document.addEventListener('visibilitychange', onVisibilityChange);

// --- 同步宿主 GP_GAME_SDK v1 初始状态与订阅（严格读 rawVolume 避免静音清零 C11）---
const sdkUnsubs = [];
if (sdk) {
  if (typeof sdk.getTheme === 'function') applyTheme(sdk.getTheme());
  if (typeof sdk.getRawVolume === 'function') audio.setVolume(sdk.getRawVolume());
  else if (typeof sdk.getVolume === 'function') audio.setVolume(sdk.getVolume());
  if (typeof sdk.isMuted === 'function') setMuted(sdk.isMuted());

  if (typeof sdk.onThemeChange === 'function') {
    const u = sdk.onThemeChange((t) => applyTheme(t));
    if (typeof u === 'function') sdkUnsubs.push(u);
  }
  if (typeof sdk.onAudioChange === 'function') {
    const u = sdk.onAudioChange((info) => {
      if (!info || typeof info !== 'object') return;
      const rawVol = typeof info.rawVolume === 'number' ? info.rawVolume : info.volume;
      if (typeof rawVol === 'number' && Number.isFinite(rawVol)) audio.setVolume(rawVol);
      if (typeof info.muted === 'boolean') setMuted(info.muted);
    });
    if (typeof u === 'function') sdkUnsubs.push(u);
  }
  if (typeof sdk.onPause === 'function') {
    const u = sdk.onPause(() => setPaused(true, false));
    if (typeof u === 'function') sdkUnsubs.push(u);
  }
  if (typeof sdk.onResume === 'function') {
    const u = sdk.onResume(() => setPaused(false, false));
    if (typeof u === 'function') sdkUnsubs.push(u);
  }
  if (typeof sdk.onRestart === 'function') {
    const u = sdk.onRestart(() => {
      restartCurrentLevel();
      if (isPaused) setPaused(false, false);
    });
    if (typeof u === 'function') sdkUnsubs.push(u);
  }
  if (typeof sdk.loadState === 'function') {
    Promise.resolve(sdk.loadState()).then((raw) => {
      if (disposed || !raw) return;
      mergeIncomingSave(raw);
      const targetIdx = Math.max(0, Math.min(LEVELS.length - 1, (saveData.lastLevel || 1) - 1));
      if (!hasUserInteracted && targetIdx !== sim.levelIdx) {
        loadLevel(targetIdx, true);
      } else {
        hud.refreshStars(sim.levelIdx, saveData);
      }
      if (isPaused) renderSingleFrame(true);
    }).catch(() => {});
  }
}

// 初始关卡构建与一次性启动 PSO 预热（C10）
applyMarble(saveData.marbleId, false);
loadLevel(sim.levelIdx, true);
rendererCtrl.compileWarmup(() => {
  const r1 = gimbal.getWarmupHook();
  const r2 = levelBuilder.getWarmupHook();
  return () => {
    r1();
    r2();
  };
});
renderSingleFrame(true);

// 安装确定性验收调试钩子
const detachDebug = attachDebugHook({
  getSim: () => sim,
  getSaveData: () => saveData,
  getRendererCtrl: () => rendererCtrl,
  loadLevel,
  setMarble: (id) => applyMarble(id, false),
  setTheme: (t) => applyTheme(t),
  setPaused: (p, hide) => setPaused(p, hide),
  setDebugTilt: (v) => { debugTiltOverride = v; },
  stepSubsteps,
  showWinOverlay: (summary) => hud.showWinCard(summary, sim.level, sim.levelIdx >= LEVELS.length - 1),
  hideWinOverlay: () => hud.hideWinCard(),
  renderSingleFrame,
});

if (sdk && typeof sdk.isPaused === 'function' && sdk.isPaused()) {
  setPaused(true, false);
} else {
  startLoop();
}

function disposeAll() {
  if (disposed) return;
  disposed = true;
  stopLoop();
  detachDebug();
  for (let i = 0; i < sdkUnsubs.length; i += 1) {
    try { sdkUnsubs[i](); } catch { /* 忽略 */ }
  }
  stageEl.removeEventListener('pointerdown', onStagePointerDown);
  stageEl.removeEventListener('pointermove', onStagePointerMove);
  stageEl.removeEventListener('pointerup', onStagePointerUp);
  stageEl.removeEventListener('pointercancel', onStagePointerUp);
  stageEl.removeEventListener('contextmenu', onContextMenu);
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('keyup', onKeyUp);
  window.removeEventListener('resize', onResize);
  window.removeEventListener('blur', onWindowBlur);
  document.removeEventListener('visibilitychange', onVisibilityChange);

  audio.dispose();
  levelBuilder.dispose();
  gimbal.dispose();
  pbr.dispose();
  rendererCtrl.dispose();
}

window.addEventListener('pagehide', disposeAll, { once: true });
