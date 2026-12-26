/**
 * L4 鹈鹕海岸骑行大冒险（Pelican Pedal）9.1 运动学底座编排入口
 * 职责边界：驱动固定 1/120s 子步 2-Bone 解析 IK 踩踏、无滑滚轮与左倾 9° 撑地验证舞台。
 */
import * as THREE from 'three';
import { BIKE_DIMS, FIXED_DT, posMod } from './src/mathKinematics.js';
import { createOrbitController } from './src/orbitController.js';
import { createStageAndPost } from './src/stageAndPost.js';
import { createBicycleRig } from './src/bicycleRig.js';
import { createPelicanRig } from './src/pelicanRig.js';
import { createGameplayDirector } from './src/gameplayDirector.js';

const container = document.getElementById('canvas-wrap');
let dirtyRender = true;
const orbitCtrl = createOrbitController(container, () => {
  dirtyRender = true;
});
const stage = createStageAndPost(container, orbitCtrl);
const bicycle = createBicycleRig();
const pelican = createPelicanRig();
const director = createGameplayDirector();

bicycle.tiltGroup.add(pelican.root);
stage.scene.add(bicycle.root);

// 9.1 底座临时暖橡木栈道与校验格（供肉眼验证 wheelAngle 与栈道滚动零打滑；9.2 将升级为完整无尽海岸生态）
const plankCount = 90;
const plankSpan = 0.55;
const plankTotal = plankCount * plankSpan;
const plankGeo = new THREE.BoxGeometry(4.1, 0.08, 0.48);
const plankMat = new THREE.MeshStandardMaterial({ color: 0xc89a68, roughness: 0.78 });
const plankInst = new THREE.InstancedMesh(plankGeo, plankMat, plankCount);
plankInst.receiveShadow = true;
stage.scene.add(plankInst);
const dummy = new THREE.Object3D();

function updateTempBoardwalk(worldDist) {
  for (let i = 0; i < plankCount; i++) {
    const z = posMod(i * plankSpan + worldDist, plankTotal) - plankTotal * 0.72;
    dummy.position.set(0, -0.04, z);
    dummy.updateMatrix();
    plankInst.setMatrixAt(i, dummy.matrix);
  }
  plankInst.instanceMatrix.needsUpdate = true;
}

pelican.resetPose(bicycle.tiltGroup);

let camMode = 1; // 9.1 底座阶段默认先看正侧评测机位便于核验 IK 与红辐条
let paused = false;
const keys = new Set();
const input = { throttle: 0, brake: 0, steer: 0, catchFish: false };

const onKeyDown = (e) => {
  if (e.key === 'F11') return;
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
  }
};
const onKeyUp = (e) => keys.delete(e.code);
window.addEventListener('keydown', onKeyDown);
window.addEventListener('keyup', onKeyUp);
window.addEventListener('resize', () => {
  stage.resize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
  dirtyRender = true;
});

function renderNow(dt, snap = false) {
  const st = director.state;
  st.lampEmissive = stage.curMood.lampEmissive;
  bicycle.sync(st);
  pelican.syncVisuals(st, bicycle);
  updateTempBoardwalk(st.worldDist);
  stage.updateDynamicLights(st.laneX, st.yawY, null);
  stage.updateCamera(dt, camMode, st.laneX, Math.min(1, st.speed / 9.5), snap);
  stage.renderFrame(dt, st.elapsed, snap);
}

stage.updateMood(1, true);
stage.warmupPipeline([bicycle.root, plankInst]);
renderNow(0.016, true);

// 9.1 运动学与红绿灯可逆停驻验证挂钩
if (new URLSearchParams(location.search).get('autotest') === '1') {
  window.__PELICAN_TEST__ = {
    verifyKinematics() {
      // 1) 正侧骑行踩踏检验
      director.resetRun(false);
      pelican.resetPose(bicycle.tiltGroup);
      camMode = 1;
      for (let i = 0; i < 90; i++) {
        director.stepFixed(FIXED_DT, { throttle: 0.7, brake: 0, steer: 0, catchFish: false }, false);
        pelican.stepFixedPhysics(FIXED_DT, director.state, bicycle.tiltGroup);
      }
      renderNow(0.016, true);
      const rideStats = {
        speed: +director.state.speed.toFixed(3),
        wheelAngle: +director.state.wheelAngle.toFixed(4),
        expectedWheelAngle: +(director.state.worldDist / BIKE_DIMS.WHEEL_RADIUS).toFixed(4),
        ...pelican.lastIkStats,
      };

      // 2) 刹车进入红绿灯左倾 +9° 单脚稳踩木板检验
      for (let i = 0; i < 240; i++) {
        director.stepFixed(FIXED_DT, { throttle: 0, brake: 1, steer: 0, catchFish: false }, false);
        pelican.stepFixedPhysics(FIXED_DT, director.state, bicycle.tiltGroup);
      }
      renderNow(0.016, true);
      const stopStats = {
        speed: +director.state.speed.toFixed(4),
        rollDeg: +THREE.MathUtils.radToDeg(director.state.rollZ).toFixed(2),
        stopBlend: +director.state.stopBlend.toFixed(4),
        crankDeg: +THREE.MathUtils.radToDeg(((director.state.crankAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)).toFixed(1),
        ...pelican.lastIkStats,
      };

      // 3) 绿灯起步无缝可逆收回检验
      for (let i = 0; i < 120; i++) {
        director.stepFixed(FIXED_DT, { throttle: 0.85, brake: 0, steer: 0, catchFish: false }, false);
        pelican.stepFixedPhysics(FIXED_DT, director.state, bicycle.tiltGroup);
      }
      renderNow(0.016, true);
      const recoverStats = {
        speed: +director.state.speed.toFixed(3),
        rollDeg: +THREE.MathUtils.radToDeg(director.state.rollZ).toFixed(2),
        stopBlend: +director.state.stopBlend.toFixed(4),
        ...pelican.lastIkStats,
      };
      return { rideStats, stopStats, recoverStats };
    },
  };
}

let acc = 0;
let lastNow = performance.now();
function tick(now) {
  requestAnimationFrame(tick);
  const dt = Math.min(0.033, Math.max(0.001, (now - lastNow) / 1000));
  lastNow = now;
  if (paused) {
    if (dirtyRender) {
      dirtyRender = false;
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
    director.stepFixed(FIXED_DT, input, false);
    pelican.stepFixedPhysics(FIXED_DT, director.state, bicycle.tiltGroup);
    acc -= FIXED_DT;
    steps++;
  }
  if (steps >= 4) acc = 0;
  director.drainEvents(() => {});
  stage.updateMood(dt);
  renderNow(dt, false);
}
requestAnimationFrame(tick);
