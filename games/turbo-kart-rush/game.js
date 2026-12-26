/**
 * L4 超级卡丁车大奖赛（Turbo Kart Rush）应用主编排入口
 * 当前阶段（8.2.2）：闭合 4 车型、6 道具对象池、7 名智能 AI 与 4 检查点 3 圈完整赛事循环。
 */
import * as THREE from 'three';
import { createProceduralTextures } from './src/proceduralTextures.js';
import { createStageAndPost } from './src/stageAndPost.js';
import { createTrackWorld } from './src/trackBuilder.js';
import { createKartPhysics, KART_COUNT } from './src/kartPhysics.js';
import { createKartGarage } from './src/kartFactory.js';
import { createVfxPools } from './src/vfxPools.js';
import { createItemSystem } from './src/itemSystem.js';
import { createAiController } from './src/aiController.js';

const FIXED_DT = 1 / 120;
const container = document.getElementById('canvas-wrap');
const flashEl = document.getElementById('lightning-flash');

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

let activeTrackId = 'palm_cove';
let selectedArchIdx = 0;
let camViewIndex = 0;
let snapCamNext = true;

function startFreshRace(trackId = activeTrackId) {
  activeTrackId = trackId;
  trackWorld.setActiveTrack(trackId);
  stage.setTrackMood(trackId);
  const roster = garage.buildRosterForSelection(selectedArchIdx);
  garage.applyRosterVisuals(roster);
  physics.resetGrid(trackWorld, roster);
  items.resetForTrack(trackWorld);
  ai.reset();
  vfx.clearAll();
  garage.showcaseGroup.visible = false;
  snapCamNext = true;
}

startFreshRace('palm_cove');
stage.warmupPipeline([
  ...trackWorld.warmupObjects,
  ...garage.warmupObjects,
  ...vfx.warmupObjects,
  ...items.warmupObjects,
]);

document.getElementById('showcase-overlay')?.setAttribute('hidden', '');
document.getElementById('race-hud')?.removeAttribute('hidden');

const keys = new Set();
window.addEventListener('keydown', (e) => {
  if (e.key === 'F11') return;
  keys.add(e.code);
  if (e.code === 'KeyR') physics.triggerRespawn(0, trackWorld);
  if (e.code === 'KeyC') camViewIndex = (camViewIndex + 1) % 3;
  if (e.code === 'KeyE' || e.code === 'KeyF' || e.code === 'KeyJ') {
    items.tryUseItem(0, physics, trackWorld, vfx);
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));

const inputs = Array.from({ length: KART_COUNT }, () => ({
  steer: 0,
  throttle: 0,
  brake: 0,
  drift: false,
}));

// 8.2.2 自动化赛事、6 道具平滑可逆与零残留压测挂钩（仅 ?autotest=1）
if (new URLSearchParams(location.search).get('autotest') === '1') {
  window.__TKR_822__ = {
    testAllSixItemsAndAi() {
      startFreshRace('palm_cove');
      // 模拟 3 秒 8 车智能 AI 竞争
      for (let step = 0; step < 360; step++) {
        ai.computeInputs(FIXED_DT, physics, trackWorld, items, vfx, inputs, true);
        physics.stepFixed(FIXED_DT, trackWorld, inputs, true);
        items.stepFixed(FIXED_DT, step * FIXED_DT, physics, trackWorld, vfx);
      }

      // 依次实测 6 种道具：蘑菇、绿壳、红壳、香蕉皮、无敌星(6s)、全图闪电(5s)
      const p = physics.karts[0];
      p.heldItem = 'mushroom';
      const usedMushroom = items.tryUseItem(0, physics, trackWorld, vfx);
      p.heldItem = 'green_shell';
      const usedGreen = items.tryUseItem(0, physics, trackWorld, vfx);
      p.heldItem = 'red_shell';
      const usedRed = items.tryUseItem(0, physics, trackWorld, vfx);
      p.heldItem = 'banana';
      const usedBanana = items.tryUseItem(0, physics, trackWorld, vfx);
      // 触发闪电前将玩家设为靠后名次确保前方对手缩小
      p.rank = 6;
      p.heldItem = 'lightning';
      const usedLightning = items.tryUseItem(0, physics, trackWorld, vfx);
      p.heldItem = 'star';
      const usedStar = items.tryUseItem(0, physics, trackWorld, vfx);

      // 推进 0.4s 验证无敌星彩虹混合与对手缩小态生效
      for (let s = 0; s < 48; s++) {
        ai.computeInputs(FIXED_DT, physics, trackWorld, items, vfx, inputs, true);
        physics.stepFixed(FIXED_DT, trackWorld, inputs, true);
        items.stepFixed(FIXED_DT, 3 + s * FIXED_DT, physics, trackWorld, vfx);
      }
      const midStarMix = +p.starMix.toFixed(2);
      const shrunkCount = physics.karts.filter((k, idx) => idx > 0 && k.visualScale < 0.7).length;

      // 推进 6.5s 验证无敌星与闪电缩小全周期平滑恢复零残留
      for (let s = 0; s < 780; s++) {
        ai.computeInputs(FIXED_DT, physics, trackWorld, items, vfx, inputs, true);
        physics.stepFixed(FIXED_DT, trackWorld, inputs, true);
        items.stepFixed(FIXED_DT, 4 + s * FIXED_DT, physics, trackWorld, vfx);
      }
      const recoveredStar = p.starMix === 0;
      const recoveredScale = physics.karts.every((k) => Math.abs(k.visualScale - 1.0) < 0.02);

      // 立即给当前帧重新激活无敌星 + 闪电缩小以便肉眼截屏验证
      p.heldItem = 'star';
      items.tryUseItem(0, physics, trackWorld, vfx);
      physics.applyItemEffect(1, 'lightning', 5.0);
      for (let s = 0; s < 30; s++) {
        physics.stepFixed(FIXED_DT, trackWorld, inputs, true);
      }
      garage.syncRaceKarts(physics.karts, elapsed, stage.isNightMode());
      snapCamNext = true;

      return {
        allUsed: usedMushroom && usedGreen && usedRed && usedBanana && usedLightning && usedStar,
        midStarMix,
        shrunkCount,
        recoveredStar,
        recoveredScale,
        ranksValid: new Set(physics.karts.map((k) => k.rank)).size === 8,
      };
    },
  };
}

let acc = 0;
let lastNow = performance.now();
let elapsed = 0;
let shake = 0;

function onResize() {
  stage.resize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
}
window.addEventListener('resize', onResize);

let rafId = 0;
function tick(now) {
  rafId = window.requestAnimationFrame(tick);
  const dt = Math.min(0.033, Math.max(0.001, (now - lastNow) / 1000));
  lastNow = now;
  elapsed += dt;

  inputs[0].throttle = keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0.85;
  inputs[0].brake = keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0;
  inputs[0].steer =
    (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) -
    (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
  inputs[0].drift = keys.has('Space') || keys.has('ShiftLeft') || keys.has('ShiftRight');

  acc += dt;
  let steps = 0;
  while (acc >= FIXED_DT && steps < 4) {
    ai.computeInputs(FIXED_DT, physics, trackWorld, items, vfx, inputs, false);
    physics.stepFixed(FIXED_DT, trackWorld, inputs, true);
    items.stepFixed(FIXED_DT, elapsed, physics, trackWorld, vfx);
    acc -= FIXED_DT;
    steps++;
  }
  if (steps >= 4) acc = 0;

  physics.drainEvents((ev) => {
    if (ev.kartIndex === 0 && (ev.type === 'boost_trigger' || ev.type === 'shell_hit' || ev.type === 'lightning_hit')) {
      shake = Math.max(shake, 0.7);
    }
  });
  items.drainEvents(() => {});
  shake = Math.max(0, shake - dt * 2.4);

  if (flashEl) {
    flashEl.style.opacity = String(items.getLightningFlashAlpha().toFixed(3));
  }

  garage.syncRaceKarts(physics.karts, elapsed, stage.isNightMode());
  trackWorld.updateDynamicTrack(dt, elapsed);
  vfx.update(dt, elapsed, physics.karts, stage.camera);

  const player = physics.karts[0];
  const anchors = trackWorld.getNearestLightAnchors(player.pos);
  stage.updateDynamicLights(player.pos, player.forward, anchors, player.inTunnel);
  stage.updateCamera(dt, {
    mode: 'racing',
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
    snap: snapCamNext || elapsed < 0.05,
  });
  snapCamNext = false;
  stage.renderFrame(dt, elapsed);
}
rafId = window.requestAnimationFrame(tick);

window.addEventListener('pagehide', () => {
  window.cancelAnimationFrame(rafId);
  window.removeEventListener('resize', onResize);
  items.dispose();
  garage.dispose();
  vfx.dispose();
  trackWorld.dispose();
  texBundle.dispose();
  stage.dispose();
});
