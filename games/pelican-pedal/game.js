/**
 * L4 鹈鹕海岸骑行大冒险（Pelican Pedal）9.2 海岸生态与完整玩法编排入口
 * 职责边界：接入无尽地中海海岸世界、4 时段显示空间光影、接飞鱼吞咽、红绿灯礼让与海鸥交警、4 机位与 0ms 接管巡航。
 */
import * as THREE from 'three';
import { FIXED_DT } from './src/mathKinematics.js';
import { createOrbitController } from './src/orbitController.js';
import { createStageAndPost } from './src/stageAndPost.js';
import { createBicycleRig } from './src/bicycleRig.js';
import { createPelicanRig } from './src/pelicanRig.js';
import { createCoastWorld } from './src/coastWorld.js';
import { createGameplayDirector } from './src/gameplayDirector.js';

const container = document.getElementById('canvas-wrap');
let dirtyRender = true;
const orbitCtrl = createOrbitController(container, () => {
  dirtyRender = true;
});
const stage = createStageAndPost(container, orbitCtrl);
const bicycle = createBicycleRig();
const pelican = createPelicanRig();
const coast = createCoastWorld(stage.renderer.capabilities.getMaxAnisotropy());
const director = createGameplayDirector();

bicycle.tiltGroup.add(pelican.root);
stage.scene.add(coast.group);
stage.scene.add(bicycle.root);
pelican.resetPose(bicycle.tiltGroup);

let camMode = 0; // 开屏默认经典追尾黄金落日高光视角
let paused = false;
const keys = new Set();
const input = { throttle: 0, brake: 0, steer: 0, catchFish: false };

const onKeyDown = (e) => {
  if (e.key === 'F11') return;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
    e.preventDefault();
  }
  keys.add(e.code);
  if (e.code === 'KeyC') {
    camMode = (camMode + 1) % 4;
    dirtyRender = true;
  } else if (e.code === 'KeyB') {
    director.triggerBell();
  } else if (e.code === 'Space') {
    director.triggerBeakCatch();
  } else if (e.code === 'KeyP' || e.code === 'Escape') {
    paused = !paused;
    dirtyRender = true;
  } else if (e.code === 'Digit1') {
    stage.setMoodTarget(0, paused);
    dirtyRender = true;
  } else if (e.code === 'Digit2') {
    stage.setMoodTarget(1, paused);
    dirtyRender = true;
  } else if (e.code === 'Digit3') {
    stage.setMoodTarget(2, paused);
    dirtyRender = true;
  } else if (e.code === 'Digit4') {
    stage.setMoodTarget(3, paused);
    dirtyRender = true;
  }
};
const onKeyUp = (e) => keys.delete(e.code);
const onBlur = () => keys.clear();
window.addEventListener('keydown', onKeyDown);
window.addEventListener('keyup', onKeyUp);
window.addEventListener('blur', onBlur);
window.addEventListener('resize', () => {
  stage.resize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
  dirtyRender = true;
});

function renderNow(dt, snap = false) {
  const st = director.state;
  st.lampEmissive = stage.curMood.lampEmissive;
  bicycle.sync(st);
  pelican.syncVisuals(st, bicycle);
  const nearestLamps = coast.sync(st, stage.curMood, stage.camera);
  stage.updateDynamicLights(st.laneX, st.yawY, nearestLamps);
  stage.updateCamera(dt, camMode, st.laneX, Math.min(1, st.speed / 9.5), snap);
  stage.renderFrame(dt, st.elapsed, snap);
}

stage.setMoodTarget(2, true);
stage.warmupPipeline([bicycle.root, ...coast.warmupObjects]);
renderNow(0.016, true);

let acc = 0;
let lastNow = performance.now();
function tick(now) {
  requestAnimationFrame(tick);
  const dt = Math.min(0.033, Math.max(0.001, (now - lastNow) / 1000));
  lastNow = now;
  if (paused) {
    if (dirtyRender) {
      dirtyRender = false;
      stage.updateMood(1, true);
      renderNow(0, true);
    }
    return;
  }

  input.throttle = keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0;
  input.brake = keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0;
  input.steer = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
  input.catchFish = keys.has('Space');

  acc += dt;
  let steps = 0;
  while (acc >= FIXED_DT && steps < 4) {
    director.stepFixed(FIXED_DT, input, true);
    pelican.stepFixedPhysics(FIXED_DT, director.state, bicycle.tiltGroup);
    acc -= FIXED_DT;
    steps++;
  }
  if (steps >= 4) acc = 0;

  director.drainEvents((ev) => {
    if (ev.type === 'fish_caught') pelican.pulsePouch(3.4);
    else if (ev.type === 'pouch_gulp') pelican.pulsePouch(-2.2);
  });

  stage.updateMood(dt);
  renderNow(dt, false);
}
requestAnimationFrame(tick);
