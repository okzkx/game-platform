/**
 * L4 超级卡丁车大奖赛（Turbo Kart Rush）应用主编排入口
 * 当前阶段（8.3.1）：串联开屏 AI 航拍 + 3D 选车台、发车格倒计时、竞速 HUD、暂停态即时刷新与 8 人彩带冲线榜。
 */
import * as THREE from 'three';
import { createProceduralTextures } from './src/proceduralTextures.js';
import { createStageAndPost } from './src/stageAndPost.js';
import { createTrackWorld } from './src/trackBuilder.js';
import { createKartPhysics, KART_COUNT } from './src/kartPhysics.js';
import { createKartGarage, KART_ARCHETYPES } from './src/kartFactory.js';
import { createVfxPools } from './src/vfxPools.js';
import { createItemSystem } from './src/itemSystem.js';
import { createAiController } from './src/aiController.js';
import { createRaceHud } from './src/raceHud.js';

const FIXED_DT = 1 / 120;
const container = document.getElementById('canvas-wrap');

const stage = createStageAndPost(container);
const texBundle = createProceduralTextures(stage.renderer.capabilities.getMaxAnisotropy());
const trackWorld = createTrackWorld(texBundle.textures);
const garage = createKartGarage(texBundle.textures);
const vfx = createVfxPools(texBundle.textures);
const items = createItemSystem(texBundle.textures);
const physics = createKartPhysics();
const ai = createAiController();

stage.scene.add(trackWorld.group);
stage.scene.add(garage.raceGroup);
stage.scene.add(garage.showcaseGroup);
stage.scene.add(vfx.group);
stage.scene.add(items.group);

let mode = 'showcase'; // 'showcase' | 'countdown' | 'racing' | 'podium'
let activeTrackId = 'palm_cove';
let selectedArchIdx = 0;
let camViewIndex = 0;
let paused = false;
let localMuted = false;
let countdownTimer = 0;
let garageYaw = 0.55;
let snapCamNext = true;
let shake = 0;
let elapsed = 0;
let bestLapByTrack = { palm_cove: 0, neon_skyline: 0 };

const showcaseAnchor = new THREE.Vector3();
const tmpT = new THREE.Vector3();
const tmpN = new THREE.Vector3();
const tmpR = new THREE.Vector3();

const hud = createRaceHud({
  onSelectTrack(trackId) {
    activeTrackId = trackId === 'neon_skyline' ? 'neon_skyline' : 'palm_cove';
    applyTrackPreview();
  },
  onSelectKart(idx) {
    selectedArchIdx = ((idx % KART_ARCHETYPES.length) + KART_ARCHETYPES.length) % KART_ARCHETYPES.length;
    hud.syncGarage(activeTrackId, selectedArchIdx, bestLapByTrack[activeTrackId]);
  },
  onCycleKart(delta) {
    selectedArchIdx = (selectedArchIdx + delta + KART_ARCHETYPES.length) % KART_ARCHETYPES.length;
    hud.syncGarage(activeTrackId, selectedArchIdx, bestLapByTrack[activeTrackId]);
  },
  onDragGarage(deltaYaw) {
    garageYaw += deltaYaw;
  },
  onStartRace() {
    beginRaceCountdown();
  },
  onToggleAudio() {
    localMuted = !localMuted;
    hud.setAudioUI(localMuted);
    if (paused) renderPausedOnce();
  },
  onCycleCamera() {
    camViewIndex = (camViewIndex + 1) % 3;
    if (paused) renderPausedOnce();
  },
  onTogglePause() {
    if (mode !== 'racing') return;
    paused = !paused;
    hud.setPausedUI(paused);
    if (paused) renderPausedOnce();
  },
  onRestartRace() {
    paused = false;
    hud.setPausedUI(false);
    beginRaceCountdown();
  },
  onReturnGarage() {
    paused = false;
    hud.setPausedUI(false);
    enterShowcase();
  },
  onUseItem() {
    if (mode === 'racing' && !paused) {
      items.tryUseItem(0, physics, trackWorld, vfx);
    }
  },
});

function updateShowcaseAnchor() {
  // 选车台放置于起跑直道旁高台视野最佳处，背景能直接看到 AI 车群实景飞驰
  trackWorld.sampleFrameAtS(0.03, showcaseAnchor, tmpT, tmpN, tmpR);
  showcaseAnchor.addScaledVector(tmpR, -12.0);
  showcaseAnchor.y += 2.2;
}

function applyTrackPreview() {
  trackWorld.setActiveTrack(activeTrackId);
  stage.setTrackMood(activeTrackId);
  updateShowcaseAnchor();
  const roster = garage.buildRosterForSelection(selectedArchIdx);
  garage.applyRosterVisuals(roster);
  physics.resetGrid(trackWorld, roster);
  items.resetForTrack(trackWorld);
  ai.reset();
  vfx.clearAll();
  hud.syncGarage(activeTrackId, selectedArchIdx, bestLapByTrack[activeTrackId]);
  snapCamNext = true;
}

function enterShowcase() {
  mode = 'showcase';
  paused = false;
  garage.showcaseGroup.visible = true;
  applyTrackPreview();
  hud.setMode('showcase');
}

function beginRaceCountdown() {
  mode = 'countdown';
  paused = false;
  countdownTimer = 0;
  garage.showcaseGroup.visible = false;
  trackWorld.setActiveTrack(activeTrackId);
  stage.setTrackMood(activeTrackId);
  const roster = garage.buildRosterForSelection(selectedArchIdx);
  garage.applyRosterVisuals(roster);
  physics.resetGrid(trackWorld, roster);
  items.resetForTrack(trackWorld);
  ai.reset();
  vfx.clearAll();
  hud.setMode('countdown');
  hud.syncCountdown(0, 'none');
  snapCamNext = true;
}

function renderPausedOnce() {
  const player = physics.karts[0];
  garage.syncRaceKarts(physics.karts, elapsed, stage.isNightMode());
  stage.updateCamera(0.016, {
    mode: mode === 'podium' ? 'podium' : 'racing',
    camViewIndex,
    pos: player.pos,
    forward: player.forward,
    right: player.right,
    up: player.normal,
    speedRatio: Math.min(1, Math.max(0, player.forwardSpeed / 56)),
    isBoosting: player.boostTimer > 0,
    driftDir: player.driftDir,
    driftActive: player.isDrifting,
    shake: 0,
    elapsed,
    snap: true,
  });
  stage.renderFrame(0, elapsed, true);
}

enterShowcase();
stage.warmupPipeline([
  ...trackWorld.warmupObjects,
  ...garage.warmupObjects,
  ...vfx.warmupObjects,
  ...items.warmupObjects,
]);

const keys = new Set();
window.addEventListener('keydown', (e) => {
  if (e.key === 'F11') return;
  keys.add(e.code);
  if (e.code === 'KeyP' || e.code === 'Escape') {
    if (mode === 'racing') {
      paused = !paused;
      hud.setPausedUI(paused);
      if (paused) renderPausedOnce();
    }
  } else if (e.code === 'KeyC') {
    camViewIndex = (camViewIndex + 1) % 3;
    if (paused) renderPausedOnce();
  } else if (e.code === 'KeyR' && mode === 'racing' && !paused) {
    physics.triggerRespawn(0, trackWorld);
  } else if ((e.code === 'KeyE' || e.code === 'KeyF' || e.code === 'KeyJ') && mode === 'racing' && !paused) {
    items.tryUseItem(0, physics, trackWorld, vfx);
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
container.addEventListener('mousedown', (e) => {
  if (e.button === 0 && mode === 'racing' && !paused) {
    items.tryUseItem(0, physics, trackWorld, vfx);
  }
});

const inputs = Array.from({ length: KART_COUNT }, () => ({
  steer: 0,
  throttle: 0,
  brake: 0,
  drift: false,
}));

function computeCompositeScore(player) {
  const rankPts = [5000, 3800, 3000, 2300, 1800, 1400, 1100, 800][player.rank - 1] || 800;
  const timeBonus = Math.max(0, Math.round((210000 - player.finishTimeMs) * 0.02));
  return rankPts + timeBonus;
}

let acc = 0;
let lastNow = performance.now();

function onResize() {
  stage.resize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
  if (paused) renderPausedOnce();
}
window.addEventListener('resize', onResize);

let rafId = 0;
function tick(now) {
  rafId = window.requestAnimationFrame(tick);
  const dt = Math.min(0.033, Math.max(0.001, (now - lastNow) / 1000));
  lastNow = now;
  if (paused) return;
  elapsed += dt;

  if (mode === 'showcase') {
    // 开屏实时渲染 3D 赛道 + 8 车 AI 演示巡航 + 可拖拽旋转选车台
    garageYaw += dt * 0.28;
    acc += dt;
    let steps = 0;
    while (acc >= FIXED_DT && steps < 4) {
      ai.computeInputs(FIXED_DT, physics, trackWorld, items, vfx, inputs, true);
      physics.stepFixed(FIXED_DT, trackWorld, inputs, false);
      items.stepFixed(FIXED_DT, elapsed, physics, trackWorld, vfx);
      acc -= FIXED_DT;
      steps++;
    }
    if (steps >= 4) acc = 0;
    physics.drainEvents(() => {});
    items.drainEvents(() => {});

    garage.syncRaceKarts(physics.karts, elapsed, stage.isNightMode());
    garage.syncShowcase(selectedArchIdx, showcaseAnchor, elapsed, stage.isNightMode());
    trackWorld.updateDynamicTrack(dt, elapsed);
    vfx.update(dt, elapsed, physics.karts, stage.camera);

    const anchors = trackWorld.getNearestLightAnchors(showcaseAnchor);
    stage.updateDynamicLights(showcaseAnchor, tmpT, anchors, false);
    stage.updateCamera(dt, {
      mode: 'showcase',
      pos: showcaseAnchor,
      forward: tmpT,
      right: tmpR,
      up: tmpN,
      garageYaw,
      elapsed,
      snap: snapCamNext,
    });
    snapCamNext = false;
    stage.renderFrame(dt, elapsed);
    return;
  }

  if (mode === 'countdown') {
    countdownTimer += dt;
    const throttlePressed = keys.has('KeyW') || keys.has('ArrowUp') || hud.touchState.activeTouch;
    physics.stepCountdown(dt, countdownTimer, throttlePressed);
    hud.syncCountdown(countdownTimer, physics.karts[0].rocketState);
    if (countdownTimer >= 3.0) {
      mode = 'racing';
      hud.setMode('racing');
      physics.triggerRaceLaunch();
    }
    garage.syncRaceKarts(physics.karts, elapsed, stage.isNightMode());
    trackWorld.updateDynamicTrack(dt, elapsed);
    const p = physics.karts[0];
    stage.updateDynamicLights(p.pos, p.forward, trackWorld.getNearestLightAnchors(p.pos), p.inTunnel);
    stage.updateCamera(dt, {
      mode: 'countdown',
      pos: p.pos,
      forward: p.forward,
      right: p.right,
      up: p.normal,
      countdownT: countdownTimer,
      elapsed,
      snap: snapCamNext,
    });
    snapCamNext = false;
    hud.syncRaceHud(dt, physics, trackWorld.getActiveTrack(), items, bestLapByTrack[activeTrackId]);
    stage.renderFrame(dt, elapsed);
    return;
  }

  // RACING 与 PODIUM 推进
  const isPodium = mode === 'podium';
  if (!isPodium) {
    const touchAutoGas = hud.touchState.activeTouch ? 1 : 0;
    inputs[0].throttle = keys.has('KeyW') || keys.has('ArrowUp') || touchAutoGas ? 1 : 0;
    inputs[0].brake = keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0;
    inputs[0].steer =
      (keys.has('KeyD') || keys.has('ArrowRight') || hud.touchState.right ? 1 : 0) -
      (keys.has('KeyA') || keys.has('ArrowLeft') || hud.touchState.left ? 1 : 0);
    inputs[0].drift = keys.has('Space') || keys.has('ShiftLeft') || keys.has('ShiftRight') || hud.touchState.drift;
  }

  const simDt = isPodium ? dt * 0.45 : dt;
  acc += simDt;
  let steps = 0;
  while (acc >= FIXED_DT && steps < 4) {
    ai.computeInputs(FIXED_DT, physics, trackWorld, items, vfx, inputs, isPodium);
    physics.stepFixed(FIXED_DT, trackWorld, inputs, !isPodium);
    items.stepFixed(FIXED_DT, elapsed, physics, trackWorld, vfx);
    acc -= FIXED_DT;
    steps++;
  }
  if (steps >= 4) acc = 0;

  physics.drainEvents((ev) => {
    if (ev.kartIndex !== 0) return;
    if (ev.type === 'rocket_start') {
      shake = Math.max(shake, 0.85);
      hud.showToast('🚀 黄金火箭起步！');
    } else if (ev.type === 'rocket_stall') {
      hud.showToast('💨 起步过早冒烟失速！');
    } else if (ev.type === 'boost_trigger') {
      shake = Math.max(shake, ev.value >= 3 ? 0.9 : 0.48);
      if (ev.value === 3) hud.showToast('💜 ULTRA 紫火超级冲刺！');
    } else if (ev.type === 'slipstream_boost') {
      hud.showToast('🌪 尾流吸力超车爆发！');
    } else if (ev.type === 'lap' && ev.value === 3) {
      hud.showToast('🏁 FINAL LAP · 决胜最后一圈！', 2.4);
    } else if (ev.type === 'finish' && mode === 'racing') {
      mode = 'podium';
      const p = physics.karts[0];
      if (p.bestLapMs > 0 && (!bestLapByTrack[activeTrackId] || p.bestLapMs < bestLapByTrack[activeTrackId])) {
        bestLapByTrack[activeTrackId] = p.bestLapMs;
      }
      vfx.emitConfetti(p.pos, 90);
      hud.showFinishBoard(physics.karts, computeCompositeScore(p));
    }
  });
  items.drainEvents((ev) => {
    if (ev.kartIndex === 0 && ev.type === 'use_item') {
      if (ev.itemId === 'star') hud.showToast('⭐ 无敌星星暴走 6 秒！');
      else if (ev.itemId === 'lightning') hud.showToast('⚡ 全图闪电！前方对手全员迷你化！');
    }
  });

  if (isPodium && Math.random() < 0.08) {
    vfx.emitConfetti(physics.karts[0].pos, 14);
  }
  shake = Math.max(0, shake - dt * 2.4);

  garage.syncRaceKarts(physics.karts, elapsed, stage.isNightMode());
  trackWorld.updateDynamicTrack(dt, elapsed);
  vfx.update(dt, elapsed, physics.karts, stage.camera);

  const player = physics.karts[0];
  stage.updateDynamicLights(player.pos, player.forward, trackWorld.getNearestLightAnchors(player.pos), player.inTunnel);
  stage.updateCamera(dt, {
    mode: isPodium ? 'podium' : 'racing',
    camViewIndex,
    pos: player.pos,
    forward: player.forward,
    right: player.right,
    up: player.normal,
    speedRatio: Math.min(1, Math.max(0, player.forwardSpeed / 56)),
    isBoosting: player.boostTimer > 0 || player.starTimer > 0,
    driftDir: player.driftDir,
    driftActive: player.isDrifting,
    shake,
    elapsed,
    snap: snapCamNext,
  });
  snapCamNext = false;

  if (!isPodium) {
    hud.syncRaceHud(dt, physics, trackWorld.getActiveTrack(), items, bestLapByTrack[activeTrackId]);
  }
  stage.renderFrame(dt, elapsed);
}
rafId = window.requestAnimationFrame(tick);

window.addEventListener('pagehide', () => {
  window.cancelAnimationFrame(rafId);
  window.removeEventListener('resize', onResize);
  hud.dispose();
  items.dispose();
  garage.dispose();
  vfx.dispose();
  trackWorld.dispose();
  texBundle.dispose();
  stage.dispose();
});
