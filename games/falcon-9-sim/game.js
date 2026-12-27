/**
 * L4 猎鹰九号发射与回收（Falcon 9 Sim）初版运行入口（13.1 发射场、多级火箭与点火离架底座预览）
 * 职责边界：验证对数深度、四段晴空防灰、LC-39A 水冷雨淋、Strongback 后仰与 9 梅林点火离架闭环。
 */
import * as THREE from 'three';
import { MAX_FRAME_DT, ROCKET_DIMS, SITE_COORDS, clamp, smoothstep } from './src/f9Constants.js';
import { createStageRenderer } from './src/stageRenderer.js';
import { createEarthAndSites } from './src/earthAndSites.js';
import { createFalcon9Vehicle } from './src/falcon9Vehicle.js';
import { createPlumeAndVfx } from './src/plumeAndVfx.js';

const rootEl = document.getElementById('game-root');
const canvasEl = document.getElementById('game-canvas');

const stage = createStageRenderer(canvasEl);
const sites = createEarthAndSites(stage.scene, stage.renderer);
const vehicle = createFalcon9Vehicle(stage.scene, stage.renderer);
const vfx = createPlumeAndVfx(stage.scene, vehicle);

const camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.35, 2200000);
const origin64 = { x: 0, y: 0, z: 0 };
const engineWorldPos = { x: 0, y: 0, z: 0 };

const previewSnap = {
  missionTime: -10.0,
  stageIndex: 0,
  stageId: 'IGNITION',
  separated: false,
  fairingSeparated: false,
  landed: false,
  s1Pos: { x: 0, y: SITE_COORDS.padDeckY, z: 0 },
  s1Vel: { x: 0, y: 0, z: 0 },
  s1Quat: [0, 0, 0, 1],
  s1Throttle: 0,
  s1ActiveEngines: 0,
  s1FuelPct: 1,
  s1AltitudeKm: 0,
  s1SpeedKmh: 0,
  s1GLoad: 1,
  s1PitchDeg: 90,
  qDynamicKpa: 0,
  mach: 0,
  atmoDensityRatio: 1,
  delugeMix: 0,
  strongbackAngleDeg: 0,
  vaporConeMix: 0,
  gridFinDeploy: 0,
  gridFinDeflectRad: { pitch: 0, yaw: 0 },
  legDeploy: 0,
  rcsMask: 0,
  reentrySootMix: 0,
  s2Pos: { x: 0, y: SITE_COORDS.padDeckY + ROCKET_DIMS.nozzleLength + ROCKET_DIMS.s1Length + ROCKET_DIMS.interstageLength, z: 0 },
  s2Vel: { x: 0, y: 0, z: 0 },
  s2Quat: [0, 0, 0, 1],
  s2Throttle: 0,
  s2NozzleHeat: 0,
  s2FuelPct: 1,
  s2AltitudeKm: 0.052,
  s2SpeedKmh: 0,
  fairingL: { x: 0, y: SITE_COORDS.padDeckY + 56.9, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 },
  fairingR: { x: 0, y: SITE_COORDS.padDeckY + 56.9, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 },
};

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
let rafId = 0;

function tick(now) {
  rafId = window.requestAnimationFrame(tick);
  const dt = clamp((now - lastNow) * 0.001, 0.001, MAX_FRAME_DT);
  lastNow = now;

  previewSnap.missionTime += dt;
  if (previewSnap.missionTime > 8.0) {
    previewSnap.missionTime = -10.0;
    vfx.clearParticles();
  }
  const t = previewSnap.missionTime;
  previewSnap.delugeMix = smoothstep(-6.2, -5.0, t) * (1 - smoothstep(4.0, 7.5, t));
  previewSnap.strongbackAngleDeg = smoothstep(-3.2, -0.5, t) * 8.5 + smoothstep(0.1, 2.8, t) * 13.5;
  previewSnap.s1Throttle = smoothstep(-2.1, -1.3, t);
  previewSnap.s1ActiveEngines = previewSnap.s1Throttle > 0.01 ? 9 : 0;

  const liftoffT = Math.max(0, t);
  const altM = 0.5 * 3.8 * liftoffT * liftoffT;
  const s1Y = SITE_COORDS.padDeckY + altM;
  previewSnap.s1Pos.y = s1Y;
  previewSnap.s1AltitudeKm = altM * 0.001;
  previewSnap.s2Pos.y = s1Y + ROCKET_DIMS.nozzleLength + ROCKET_DIMS.s1Length + ROCKET_DIMS.interstageLength;
  previewSnap.fairingL.y = previewSnap.s2Pos.y + ROCKET_DIMS.s2Length;
  previewSnap.fairingR.y = previewSnap.s2Pos.y + ROCKET_DIMS.s2Length;

  origin64.x = 0;
  origin64.y = altM;
  origin64.z = 0;

  camera.position.set(84 - origin64.x, 12 - origin64.y, 76 - origin64.z);
  camera.lookAt(0, 38, 0);

  sites.update(previewSnap, origin64, now * 0.001);
  vehicle.update(previewSnap, origin64);
  vfx.syncVisuals(previewSnap, origin64, now * 0.001, dt);
  vehicle.getEngineWorldPos(previewSnap, engineWorldPos);
  stage.updateLighting(previewSnap, origin64, engineWorldPos, previewSnap.s1Throttle, 1, now * 0.001);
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
