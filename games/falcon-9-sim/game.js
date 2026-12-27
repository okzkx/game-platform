/**
 * L4 猎鹰九号发射与回收（Falcon 9 Sim）13.2 全流程动力学衔接入口
 * 职责边界：接入固定子步 flightDynamics 全 84s 流程（含 1x/2x/4x 子步与确定性跳段），在 13.3 补齐 5 导演机位、HUD、声场与 SDK。
 */
import * as THREE from 'three';
import { FIXED_DT, MAX_FRAME_DT, clamp } from './src/f9Constants.js';
import { createStageRenderer } from './src/stageRenderer.js';
import { createEarthAndSites } from './src/earthAndSites.js';
import { createFalcon9Vehicle } from './src/falcon9Vehicle.js';
import { createPlumeAndVfx } from './src/plumeAndVfx.js';
import { createFlightDynamics } from './src/flightDynamics.js';

const rootEl = document.getElementById('game-root');
const canvasEl = document.getElementById('game-canvas');

const stage = createStageRenderer(canvasEl);
const sites = createEarthAndSites(stage.scene, stage.renderer);
const vehicle = createFalcon9Vehicle(stage.scene, stage.renderer);
const vfx = createPlumeAndVfx(stage.scene, vehicle);
const dynamics = createFlightDynamics();

const camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.35, 2200000);
const origin64 = { x: 0, y: 0, z: 0 };
const engineWorldPos = { x: 0, y: 0, z: 0 };

function handleResize() {
  const w = rootEl.clientWidth || window.innerWidth || 1280;
  const h = rootEl.clientHeight || window.innerHeight || 720;
  stage.resize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}

handleResize();
window.addEventListener('resize', handleResize);
stage.warmupPipeline(camera, null, [...sites.warmupNodes, ...vehicle.warmupNodes, ...vfx.warmupNodes]);

let lastNow = performance.now();
let accum = 0;
let rafId = 0;

function tick(now) {
  rafId = window.requestAnimationFrame(tick);
  const dt = clamp((now - lastNow) * 0.001, 0.001, MAX_FRAME_DT);
  lastNow = now;

  accum += dt;
  while (accum >= FIXED_DT) {
    dynamics.stepSubstep();
    accum -= FIXED_DT;
  }

  const snap = dynamics.getSnapshot();
  origin64.x = snap.s1Pos.x;
  origin64.y = snap.s1Pos.y;
  origin64.z = snap.s1Pos.z;

  camera.position.set(84, 18, 76);
  camera.lookAt(0, 24, 0);

  sites.update(snap, origin64, now * 0.001);
  vehicle.update(snap, origin64);
  vfx.syncVisuals(snap, origin64, now * 0.001, dt);
  vehicle.getEngineWorldPos(snap, engineWorldPos);
  stage.updateLighting(snap, origin64, engineWorldPos, snap.s1Throttle, 1, now * 0.001);
  stage.renderFrame(camera, null, dt * 1000);
}

rafId = window.requestAnimationFrame(tick);

window.addEventListener('pagehide', () => {
  window.cancelAnimationFrame(rafId);
  window.removeEventListener('resize', handleResize);
  vfx.dispose();
  vehicle.dispose();
  sites.dispose();
  stage.dispose();
});
