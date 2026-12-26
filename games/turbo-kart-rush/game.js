/**
 * L4 超级卡丁车大奖赛（Turbo Kart Rush）应用主编排入口
 * 当前阶段（8.2.1）：集成 4 款 26+ 部件精雕卡丁车、Q 版车手与双赛道 InstancedMesh 地标。
 */
import * as THREE from 'three';
import { createProceduralTextures } from './src/proceduralTextures.js';
import { createStageAndPost } from './src/stageAndPost.js';
import { createTrackWorld } from './src/trackBuilder.js';
import { createKartPhysics, KART_COUNT } from './src/kartPhysics.js';
import { createKartGarage } from './src/kartFactory.js';
import { createVfxPools } from './src/vfxPools.js';

const FIXED_DT = 1 / 120;
const container = document.getElementById('canvas-wrap');
const stage = createStageAndPost(container);
const texBundle = createProceduralTextures(stage.renderer.capabilities.getMaxAnisotropy());
const trackWorld = createTrackWorld(texBundle.textures);
const garage = createKartGarage(texBundle.textures);
const vfx = createVfxPools(texBundle.textures);
const physics = createKartPhysics();

stage.scene.add(trackWorld.group);
stage.scene.add(garage.raceGroup);
stage.scene.add(garage.showcaseGroup);
stage.scene.add(vfx.group);

let activeTrackId = 'palm_cove';
let selectedArchIdx = 0;
stage.setTrackMood(activeTrackId);
trackWorld.setActiveTrack(activeTrackId);
const initialRoster = garage.buildRosterForSelection(selectedArchIdx);
garage.applyRosterVisuals(initialRoster);
physics.resetGrid(trackWorld, initialRoster);
garage.showcaseGroup.visible = false;

stage.warmupPipeline([...trackWorld.warmupObjects, ...garage.warmupObjects, ...vfx.warmupObjects]);

const keys = new Set();
window.addEventListener('keydown', (e) => {
  if (e.key === 'F11') return;
  keys.add(e.code);
  if (e.code === 'KeyR') physics.triggerRespawn(0, trackWorld);
  if (e.code === 'KeyC') camViewIndex = (camViewIndex + 1) % 3;
});
window.addEventListener('keyup', (e) => keys.delete(e.code));

let camViewIndex = 0;
let acc = 0;
let lastNow = performance.now();
let elapsed = 0;
let shake = 0;

document.getElementById('showcase-overlay')?.setAttribute('hidden', '');
document.getElementById('race-hud')?.removeAttribute('hidden');

const inputs = Array.from({ length: KART_COUNT }, () => ({
  steer: 0,
  throttle: 0,
  brake: 0,
  drift: false,
}));

let snapCamNext = true;

if (new URLSearchParams(location.search).get('autotest') === '1') {
  window.__TKR_821__ = {
    viewGrid(trackId = 'palm_cove') {
      activeTrackId = trackId;
      trackWorld.setActiveTrack(trackId);
      stage.setTrackMood(trackId);
      physics.resetGrid(trackWorld, garage.buildRosterForSelection(selectedArchIdx));
      garage.syncRaceKarts(physics.karts, elapsed, stage.isNightMode());
      snapCamNext = true;
      return { trackId, kartCount: physics.karts.length };
    },
    viewDriftClose() {
      physics.placeKartAt(0, trackWorld, 0.16, 0, 48);
      for (let i = 0; i < 290; i++) {
        inputs[0].throttle = 1;
        inputs[0].steer = i < 15 ? 0 : 0.92;
        inputs[0].drift = i >= 12;
        physics.stepFixed(FIXED_DT, trackWorld, inputs, true);
        vfx.update(FIXED_DT, i * FIXED_DT, physics.karts, stage.camera);
      }
      return { driftTier: physics.karts[0].driftTier, wheelSpin: +physics.karts[0].wheelSpinAngle.toFixed(2) };
    },
  };
}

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

  for (let i = 1; i < KART_COUNT; i++) {
    inputs[i].throttle = 0.82;
    inputs[i].brake = 0;
    inputs[i].steer = 0;
    inputs[i].drift = false;
  }

  acc += dt;
  let steps = 0;
  while (acc >= FIXED_DT && steps < 4) {
    physics.stepFixed(FIXED_DT, trackWorld, inputs, true);
    acc -= FIXED_DT;
    steps++;
  }
  if (steps >= 4) acc = 0;

  physics.drainEvents((ev) => {
    if (ev.kartIndex === 0 && (ev.type === 'boost_trigger' || ev.type === 'rocket_start')) {
      shake = Math.max(shake, 0.7);
    }
  });
  shake = Math.max(0, shake - dt * 2.4);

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
    isBoosting: player.boostTimer > 0,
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
  garage.dispose();
  vfx.dispose();
  trackWorld.dispose();
  texBundle.dispose();
  stage.dispose();
});
