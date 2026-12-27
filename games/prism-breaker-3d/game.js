/**
 * 星际棱镜弹球主控入口：组装物理、渲染、声景与 HUD，驱动 1/120s 固定子步循环与 GP_GAME_SDK 闭环。
 */

import {
  FIXED_DT,
  MAX_FRAME_DT,
  LINEAR_COLORS,
  BRICK_KIND,
  PADDLE_Y,
  PADDLE_Z,
  createDefaultSaveState,
  migrateSaveState,
} from './src/constants.js';
import { createStageRenderer } from './src/renderer.js';
import { createArenaTable } from './src/arenaTable.js';
import { createBricksAndBoss } from './src/bricksAndBoss.js';
import { createPaddleAndBalls } from './src/paddleAndBalls.js';
import { createVfxPool } from './src/vfxPool.js';
import { createAudioEngine } from './src/audioEngine.js';
import { createHudController } from './src/hudController.js';
import {
  createWorldState,
  applyWaveSpec,
  stepWorldSubstep,
  computeAimPreview,
  isWaveCleared,
  completeWaveBonus,
} from './src/physicsCcd.js';
import { buildWaveSpec, stepBossKinematics } from './src/waveCharts.js';
import { installDebugHook } from './src/debugHook.js';

const sdk = window.GamePlatform;
const stageContainer = document.getElementById('stage');

const stage = createStageRenderer(stageContainer);
const arena = createArenaTable(stage.scene);
const bricksAndBoss = createBricksAndBoss(stage.scene);
const paddleAndBalls = createPaddleAndBalls(stage.scene);
const vfx = createVfxPool(stage.scene);
const audio = createAudioEngine();

const LOCAL_SAVE_KEY = 'gp_prism_breaker_save_v2';
const world = createWorldState(Date.now() & 0xfffffff);
let saveData = createDefaultSaveState();
let persistedRunBricks = 0;
let persistedRunBosses = 0;
let paused = false;
let disposed = false;
let scoreSubmitted = false;
let rafId = 0;
let lastPerf = performance.now();
let accum = 0;
let fpsFrames = 0;
let fpsAccumMs = 0;

const input = {
  targetX: null,
  moveDir: 0,
  actionPressed: false,
  leftHeld: false,
  rightHeld: false,
};

const aimOut = { p0x: 0, p0z: 0, p1x: 0, p1z: 0, p2x: 0, p2z: 0 };
const eventBuf = [];

function countActiveBalls() {
  let n = 0;
  for (let i = 0; i < world.balls.length; i += 1) {
    if (world.balls[i].active) n += 1;
  }
  return n;
}

/** 增量累加跨局碎砖与 Boss 击破计数，并同步落盘到宿主 SDK 与本地兜底存储 */
function persistProgress() {
  const deltaBricks = Math.max(0, world.bricksBroken - persistedRunBricks);
  const deltaBosses = Math.max(0, world.bossesDefeated - persistedRunBosses);
  persistedRunBricks += deltaBricks;
  persistedRunBosses += deltaBosses;

  saveData.bestScore = Math.max(saveData.bestScore, world.score);
  saveData.maxWave = Math.max(saveData.maxWave, world.wave);
  saveData.maxCombo = Math.max(saveData.maxCombo, world.maxCombo);
  saveData.totalBricks += deltaBricks;
  saveData.bossesDefeated += deltaBosses;

  try {
    window.localStorage?.setItem(LOCAL_SAVE_KEY, JSON.stringify(saveData));
  } catch {
    // 忽略无存储权限环境
  }
  sdk?.saveState?.({ ...saveData })?.catch?.(() => {});
}

/** 局末提交最终得分与战报元数据至平台排行榜（单局防重提交） */
function submitFinalScore() {
  if (scoreSubmitted || world.score <= 0) return;
  scoreSubmitted = true;
  persistProgress();
  const label = `Wave ${world.wave} · x${world.maxCombo}`;
  sdk?.submitScore?.(world.score, label, {
    wave: world.wave,
    maxCombo: world.maxCombo,
    bricksBroken: world.bricksBroken,
    bossesDefeated: world.bossesDefeated,
  })?.catch?.(() => {});
}

function getBrickRippleColor(kind, colorIdx) {
  if (kind === BRICK_KIND.TITANIUM) return LINEAR_COLORS.titanium;
  if (kind === BRICK_KIND.SPLITTER) return LINEAR_COLORS.iceCyan;
  if (kind === BRICK_KIND.SUPERNOVA) return LINEAR_COLORS.fireOrange;
  return LINEAR_COLORS.spectral[colorIdx % LINEAR_COLORS.spectral.length];
}

/** 将 L0 物理事件统一分发给曜石波纹、4 槽点光源闪光、粒子 VFX 与晶体声景 */
function handleEvents(events, silent = false) {
  for (let i = 0; i < events.length; i += 1) {
    const e = events[i];
    if (e.type === 'wallHit') {
      const side = e.extra === 1 ? 'left' : (e.extra === 2 ? 'right' : 'top');
      arena.flashRail(side, side === 'top' ? e.x : e.z);
      arena.pushRipple(e.x, e.z, LINEAR_COLORS.cyan, 4.4);
      vfx.spawnSparks(e.x, e.z, LINEAR_COLORS.cyan, 5, 0.8);
      if (!silent) audio.playWallHit();
    } else if (e.type === 'paddleHit') {
      arena.pushRipple(e.x, e.z, LINEAR_COLORS.iceCyan, 4.2);
      vfx.spawnSparks(e.x, e.z, LINEAR_COLORS.iceCyan, 6, 0.85);
      if (!silent) audio.playPaddleHit();
    } else if (e.type === 'launch') {
      arena.pushRipple(e.x, e.z, LINEAR_COLORS.cyan, 4.0);
      if (!silent) audio.playPaddleHit();
    } else if (e.type === 'brickBreak') {
      const rgb = getBrickRippleColor(e.extra, e.extra2);
      const damp = countActiveBalls() >= 4 ? 0.5 : 1.0;
      arena.pushRipple(e.x, e.z, rgb, 5.2);
      stage.triggerPointFlash(e.x, e.z, rgb, 4.4, 9.2);
      vfx.spawnShards(e.x, e.z, rgb, Math.max(3, Math.round(10 * damp)), 1.0);
      vfx.spawnSparks(e.x, e.z, rgb, Math.max(2, Math.round(6 * damp)), 0.9);
      if (!silent) audio.playBrickBreak(world.combo, e.extra);
    } else if (e.type === 'brickCrack') {
      arena.pushRipple(e.x, e.z, LINEAR_COLORS.titanium, 4.5);
      stage.triggerPointFlash(e.x, e.z, LINEAR_COLORS.titanium, 3.8, 10.0);
      vfx.spawnSparks(e.x, e.z, LINEAR_COLORS.titanium, 7, 1.0);
      if (!silent) audio.playBrickCrack();
    } else if (e.type === 'prismSplit') {
      arena.pushRipple(e.x, e.z, LINEAR_COLORS.iceCyan, 5.6);
      vfx.spawnShockwave(e.x, e.z, LINEAR_COLORS.iceCyan, 0.25, 2.2, 0.30);
      if (!silent) audio.playPrismSplit();
    } else if (e.type === 'supernova') {
      arena.pushRipple(e.x, e.z, LINEAR_COLORS.fireOrange, 6.8);
      stage.triggerPointFlash(e.x, e.z, LINEAR_COLORS.fireOrange, 5.8, 6.8);
      vfx.spawnSupernova(e.x, e.z);
      if (!silent) audio.playSupernova();
    } else if (e.type === 'bumperHit') {
      arena.pushRipple(e.x, e.z, LINEAR_COLORS.iceCyan, 5.4);
      stage.triggerPointFlash(e.x, e.z, LINEAR_COLORS.iceCyan, 4.5, 9.0);
      vfx.spawnShockwave(e.x, e.z, LINEAR_COLORS.iceCyan, 0.45, 2.0, 0.28);
      if (!silent) audio.playBumperHit();
    } else if (e.type === 'pulseSwing') {
      if (!silent) audio.playPulseSwing();
    } else if (e.type === 'pulseIgnite') {
      arena.pushRipple(e.x, e.z, LINEAR_COLORS.gold, 6.0);
      stage.triggerPointFlash(e.x, e.z, LINEAR_COLORS.gold, 5.8, 7.5);
      vfx.spawnShockwave(e.x, e.z, LINEAR_COLORS.gold, 0.4, 2.9, 0.36);
      vfx.spawnSparks(e.x, e.z, LINEAR_COLORS.gold, 14, 1.35);
      if (!silent) audio.playPulseIgnite();
    } else if (e.type === 'pierceCrush') {
      const rgb = e.extra ? LINEAR_COLORS.gold : LINEAR_COLORS.violet;
      vfx.spawnShockwave(e.x, e.z, rgb, 0.25, 1.85, 0.24);
    } else if (e.type === 'laserFire') {
      if (!silent) audio.playLaser();
    } else if (e.type === 'capsulePick') {
      arena.pushRipple(e.x, e.z, LINEAR_COLORS.emerald, 5.0);
      vfx.spawnSparks(e.x, e.z, LINEAR_COLORS.gold, 10, 1.0);
      if (!silent) audio.playCapsule();
    } else if (e.type === 'deadlockNudge') {
      vfx.spawnShockwave(e.x, e.z, LINEAR_COLORS.cyan, 0.2, 1.4, 0.24);
    } else if (e.type === 'bossBladeHit' || e.type === 'bossBladeBreak') {
      const isBreak = e.type === 'bossBladeBreak';
      arena.pushRipple(e.x, e.z, LINEAR_COLORS.cyan, isBreak ? 6.2 : 4.8);
      stage.triggerPointFlash(e.x, e.z, LINEAR_COLORS.cyan, isBreak ? 5.6 : 4.2, 8.0);
      vfx.spawnShards(e.x, e.z, LINEAR_COLORS.cyan, isBreak ? 16 : 6, isBreak ? 1.3 : 0.85);
      if (isBreak) vfx.spawnShockwave(e.x, e.z, LINEAR_COLORS.cyan, 0.4, 3.0, 0.38);
      if (!silent) audio.playBossHit(isBreak);
    } else if (e.type === 'bossCoreHit') {
      arena.pushRipple(e.x, e.z, LINEAR_COLORS.crimson, 5.5);
      stage.triggerPointFlash(e.x, e.z, LINEAR_COLORS.crimson, 5.0, 8.2);
      vfx.spawnSparks(e.x, e.z, LINEAR_COLORS.gold, 10, 1.15);
      if (!silent) audio.playBossHit(false);
    } else if (e.type === 'bossDefeatStart') {
      stage.triggerPointFlash(e.x, e.z, LINEAR_COLORS.gold, 6.0, 4.5);
      vfx.spawnSupernova(e.x, e.z);
      if (!silent) audio.playBossDefeat();
    } else if (e.type === 'bossShatterBurst') {
      const rgb = LINEAR_COLORS.spectral[(e.extra - 1) % LINEAR_COLORS.spectral.length];
      arena.pushRipple(e.x, e.z, rgb, 6.8);
      vfx.spawnShards(e.x, e.z, rgb, 18, 1.45);
      vfx.spawnShockwave(e.x, e.z, rgb, 0.5, 3.8, 0.46);
    } else if (e.type === 'hazardBreak') {
      vfx.spawnSparks(e.x, e.z, LINEAR_COLORS.crimson, 8, 1.0);
    } else if (e.type === 'lifeLost' || e.type === 'hazardHitPaddle') {
      arena.pushRipple(e.x, e.z, LINEAR_COLORS.crimson, 6.0);
      if (!silent) audio.playLifeLost();
    } else if (e.type === 'gameOver') {
      submitFinalScore();
    }
  }
}

/** 切波与整局重开均强制清零常驻光源池、波纹与彗尾（C08 + C06） */
function loadWave(waveNum, showToast = false, gainedLife = false) {
  const spec = buildWaveSpec(waveNum);
  applyWaveSpec(world, spec);
  stage.resetLightPool();
  arena.clearRipples();
  paddleAndBalls.clearTrails();
  if (showToast) {
    hud.showWaveToast(spec.wave, spec.name, gainedLife);
  }
}

/** 重置整局战斗与本局记账游标，返回 Wave 1 开屏待发态 */
function restartGame() {
  persistProgress();
  scoreSubmitted = false;
  persistedRunBricks = 0;
  persistedRunBosses = 0;
  world.score = 0;
  world.lives = 3;
  world.combo = 0;
  world.comboMult = 1;
  world.maxCombo = 1;
  world.bricksBroken = 0;
  world.bossesDefeated = 0;
  world.phase = 'title';
  vfx.clear();
  hud.clearToast();
  loadWave(1, false, false);
  setPaused(false);
}

/** 切换暂停状态：暂停时停 rAF、清按键并落盘进度，恢复时重置计时基准 */
function setPaused(p, hideOverlay = false) {
  const next = Boolean(p);
  paused = next;
  if (paused) {
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    input.leftHeld = false;
    input.rightHeld = false;
    input.actionPressed = false;
    persistProgress();
  } else if (!disposed && !rafId) {
    lastPerf = performance.now();
    accum = 0;
    rafId = window.requestAnimationFrame(tick);
  }
  audio.setPaused(paused);
  hud.setPaused(paused, hideOverlay);
  syncAndRender(0, 16, 0);
}

/** 切换平台三主题视觉偏置并在暂停定格期间即时重绘 1 帧 */
function setTheme(themeName) {
  document.documentElement.dataset.gpTheme = themeName || 'dark';
  stage.setTheme(themeName || 'dark');
  syncAndRender(0, 16, 0);
}

const hud = createHudController({
  onToggleMute: () => {
    audio.unlock();
    audio.setMuted(!audio.isMuted());
    hud.setMuted(audio.isMuted());
  },
  onTogglePause: () => {
    if (world.phase === 'gameover') return;
    setPaused(!paused);
  },
  onRestart: () => {
    audio.unlock();
    restartGame();
  },
  onAction: () => {
    audio.unlock();
    if (world.phase === 'gameover') {
      restartGame();
      return;
    }
    if (!paused) input.actionPressed = true;
  },
  onTouchSlide: (worldX) => {
    audio.unlock();
    if (!paused) input.targetX = worldX;
  },
});

/** 同步全部 3D 表现与 HUD 并执行一帧完整渲染（simDt 用于彗尾与慢动作/顿帧对齐） */
function syncAndRender(dt, frameMs = 16, simDt = dt) {
  const activeBalls = countActiveBalls();
  const hasAim = computeAimPreview(world, aimOut);
  arena.setAimPreview(hasAim && world.phase !== 'gameover', aimOut.p0x, aimOut.p0z, aimOut.p1x, aimOut.p1z, aimOut.p2x, aimOut.p2z);
  arena.update(dt, world.timeSec, world.paddle.x, world.paddle.halfWidth, world.dangerFlash, activeBalls);
  bricksAndBoss.sync(world, world.timeSec);
  paddleAndBalls.sync(world, simDt, world.timeSec);
  stage.syncLightPool(world.balls, dt);
  stage.renderFrame({
    timeSec: world.timeSec,
    dangerFlash: world.dangerFlash,
    pulseFlash: world.pulseFlash,
    shakeAmt: world.shakeAmt,
    frameMs,
  });
  hud.sync(world, saveData.bestScore, dt);
}

// --- 键鼠输入（经基准相机逆投影 1:1 跟手控板，留出 F11 给平台沉浸全屏） ---
function onPointerMove(e) {
  if (paused || world.phase === 'gameover') return;
  input.targetX = stage.clientXToArenaX(e.clientX, PADDLE_Y, PADDLE_Z);
}

function onCanvasPointerDown(e) {
  if (e.button !== 0 && e.pointerType === 'mouse') return;
  audio.unlock();
  if (paused) return;
  if (world.phase === 'gameover') {
    restartGame();
    return;
  }
  input.targetX = stage.clientXToArenaX(e.clientX, PADDLE_Y, PADDLE_Z);
  input.actionPressed = true;
}

function onWindowBlur() {
  input.leftHeld = false;
  input.rightHeld = false;
  input.actionPressed = false;
}

function onKeyDown(e) {
  if (e.key === 'F11') return;
  audio.unlock();
  if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
    input.leftHeld = true;
    input.targetX = null;
  } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
    input.rightHeld = true;
    input.targetX = null;
  } else if (e.code === 'Space') {
    e.preventDefault();
    if (world.phase === 'gameover') {
      restartGame();
    } else if (!paused) {
      input.actionPressed = true;
    }
  } else if (e.code === 'KeyP' || e.code === 'Escape') {
    if (world.phase !== 'gameover') setPaused(!paused);
  } else if (e.code === 'KeyR') {
    restartGame();
  } else if (e.code === 'KeyM') {
    audio.setMuted(!audio.isMuted());
    hud.setMuted(audio.isMuted());
  }
}

function onKeyUp(e) {
  if (e.code === 'ArrowLeft' || e.code === 'KeyA') input.leftHeld = false;
  if (e.code === 'ArrowRight' || e.code === 'KeyD') input.rightHeld = false;
}

function onResize() {
  stage.resize(stageContainer.clientWidth || window.innerWidth, stageContainer.clientHeight || window.innerHeight);
  syncAndRender(0, 16, 0);
}

stage.renderer.domElement.addEventListener('pointermove', onPointerMove);
stage.renderer.domElement.addEventListener('pointerdown', onCanvasPointerDown);
window.addEventListener('keydown', onKeyDown);
window.addEventListener('keyup', onKeyUp);
window.addEventListener('resize', onResize);
window.addEventListener('blur', onWindowBlur);

/** 安全合并异步加载的持久化档案，防止覆盖开局已产生的进度 */
function mergeLoadedSave(raw) {
  const loaded = migrateSaveState(raw);
  saveData.bestScore = Math.max(saveData.bestScore, loaded.bestScore);
  saveData.maxWave = Math.max(saveData.maxWave, loaded.maxWave);
  saveData.maxCombo = Math.max(saveData.maxCombo, loaded.maxCombo);
  saveData.totalBricks = Math.max(saveData.totalBricks, loaded.totalBricks + persistedRunBricks);
  saveData.bossesDefeated = Math.max(saveData.bossesDefeated, loaded.bossesDefeated + persistedRunBosses);
  hud.sync(world, saveData.bestScore, 0);
}

// 独立浏览器环境先读取本地兜底存档
try {
  const localRaw = window.localStorage?.getItem(LOCAL_SAVE_KEY);
  if (localRaw) mergeLoadedSave(JSON.parse(localRaw));
} catch {
  // 忽略非法缓存
}

// --- GP_GAME_SDK v1 全钩子接入（使用 ?. 判空兼容独立浏览器） ---
const unsubs = [];
if (sdk) {
  setTheme(sdk.getTheme?.() || 'dark');
  audio.setMuted(Boolean(sdk.isMuted?.()));
  audio.setVolume(typeof sdk.getRawVolume === 'function' ? sdk.getRawVolume() : 0.72);
  hud.setMuted(audio.isMuted());

  unsubs.push(
    sdk.onPause?.(() => setPaused(true)),
    sdk.onResume?.(() => setPaused(false)),
    sdk.onRestart?.(() => restartGame()),
    sdk.onAudioChange?.((info) => {
      if (!info) return;
      audio.setMuted(Boolean(info.muted));
      if (typeof info.rawVolume === 'number') audio.setVolume(info.rawVolume);
      else if (typeof info.volume === 'number') audio.setVolume(info.volume);
      hud.setMuted(audio.isMuted());
    }),
    sdk.onThemeChange?.((t) => setTheme(t)),
  );

  sdk.loadState?.()?.then?.((raw) => {
    if (raw) mergeLoadedSave(raw);
  })?.catch?.(() => {});
}

// 装载首波并执行一次性全管线 PSO 预热（绑定 sceneRT 且全部实例池 count>=1）
loadWave(1, false, false);
stage.compileWarmup(() => {
  const rArena = arena.getWarmupHook();
  const rBricks = bricksAndBoss.getWarmupHook();
  const rPad = paddleAndBalls.getWarmupHook();
  const rVfx = vfx.getWarmupHook();
  return () => {
    rArena();
    rBricks();
    rPad();
    rVfx();
  };
});

installDebugHook({
  world,
  stage,
  arena,
  paddleAndBalls,
  vfx,
  hud,
  syncVisuals: (dt) => syncAndRender(dt, 16),
  setPaused,
  setTheme,
  handleEvents,
});

/** 主动画循环：执行 dt<=0.033 钳位、1/120s 物理子步推进、VFX 同步与每 600ms 遥测上报 */
function tick(now) {
  if (disposed || paused) {
    rafId = 0;
    return;
  }
  rafId = window.requestAnimationFrame(tick);

  const rawMs = Math.max(0.5, now - lastPerf);
  lastPerf = now;
  const frameDt = Math.min(MAX_FRAME_DT, rawMs * 0.001);

  input.moveDir = (input.rightHeld ? 1 : 0) - (input.leftHeld ? 1 : 0);
  accum += frameDt;
  let subSteps = 0;
  const prevWorldTime = world.timeSec;

  while (accum >= FIXED_DT && subSteps < 6) {
    eventBuf.length = 0;
    stepWorldSubstep(world, input, FIXED_DT, eventBuf, stepBossKinematics);
    handleEvents(eventBuf, false);

    if (world.phase === 'playing' && isWaveCleared(world)) {
      eventBuf.length = 0;
      const nextWave = completeWaveBonus(world, eventBuf);
      const gainedLife = eventBuf.some((e) => e.type === 'waveClear' && e.extra2 === 1);
      audio.playWaveClear();
      persistProgress();
      loadWave(nextWave, true, gainedLife);
      accum = 0;
      break;
    }

    accum -= FIXED_DT;
    subSteps += 1;
  }

  // 统计本帧实际推进的物理模拟时长（顿帧为 0、Boss 解体含 0.28 慢放缩放，防止彗尾异常缩短）
  const simFrameDt = Math.max(0, world.timeSec - prevWorldTime);
  vfx.update(frameDt);
  audio.updatePulseBeat(frameDt, world.phase === 'playing', world.boss.active);
  syncAndRender(frameDt, rawMs, simFrameDt);

  // 每 600ms 上报真实全帧 DC 与帧耗时（C04 + C06）
  fpsFrames += 1;
  fpsAccumMs += rawMs;
  if (fpsAccumMs >= 600) {
    const fps = Math.round((fpsFrames * 1000) / fpsAccumMs);
    const frameMs = Math.round((fpsAccumMs / fpsFrames) * 10) / 10;
    sdk?.reportTelemetry?.({ fps, frameMs, drawCalls: stage.getDrawCalls() });
    fpsFrames = 0;
    fpsAccumMs = 0;
  }
}

syncAndRender(0, 16, 0);
sdk?.ready?.({ engine: 'three', version: '2.0.0' });
rafId = window.requestAnimationFrame(tick);

/** 页面卸载时持久化进度并释放全部 WebGL 资源、监听与 AudioContext */
function disposeAll() {
  if (disposed) return;
  persistProgress();
  disposed = true;
  if (rafId) window.cancelAnimationFrame(rafId);
  rafId = 0;
  stage.renderer.domElement.removeEventListener('pointermove', onPointerMove);
  stage.renderer.domElement.removeEventListener('pointerdown', onCanvasPointerDown);
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('keyup', onKeyUp);
  window.removeEventListener('resize', onResize);
  window.removeEventListener('blur', onWindowBlur);
  for (let i = 0; i < unsubs.length; i += 1) {
    if (typeof unsubs[i] === 'function') unsubs[i]();
  }
  hud.dispose();
  vfx.dispose();
  paddleAndBalls.dispose();
  bricksAndBoss.dispose();
  arena.dispose();
  stage.dispose();
  audio.dispose();
}

window.addEventListener('pagehide', disposeAll, { once: true });
