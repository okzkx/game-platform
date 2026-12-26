/**
 * L4 超级卡丁车大奖赛（Turbo Kart Rush）应用主编排入口
 * 当前阶段（8.1.2）：双立体赛道 + 1/120s 固定子步漂移物理 + 零 GC 特效池闭环验证。
 */
import * as THREE from 'three';
import { createRoundedBoxGeometry } from './src/mathSpline.js';
import { createProceduralTextures } from './src/proceduralTextures.js';
import { createStageAndPost } from './src/stageAndPost.js';
import { createTrackWorld } from './src/trackBuilder.js';
import { createKartPhysics, KART_COUNT } from './src/kartPhysics.js';
import { createVfxPools } from './src/vfxPools.js';

const FIXED_DT = 1 / 120;
const container = document.getElementById('canvas-wrap');
const stage = createStageAndPost(container);
const texBundle = createProceduralTextures(stage.renderer.capabilities.getMaxAnisotropy());
const trackWorld = createTrackWorld(texBundle.textures);
const vfx = createVfxPools(texBundle.textures);
const physics = createKartPhysics();

stage.scene.add(trackWorld.group);
stage.scene.add(vfx.group);

// 8.1.2 临时底盘验证载具（8.2.1 将替换为 4 款 26 部件精雕卡丁车与 Q 版车手）
const testMeshes = [];
const chassisGeo = createRoundedBoxGeometry(1.5, 0.52, 2.5, 0.06);
const wheelGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.26, 20);
wheelGeo.rotateZ(Math.PI / 2);
const wheelMat = new THREE.MeshStandardMaterial({ color: 0x1c1d21, roughness: 0.9 });
const palette = [0xe23a34, 0x19b5a8, 0x3f6b3a, 0x7b3fe4, 0x1f3a8a, 0xf6d33c, 0xe8642a, 0xff8fc0];

for (let i = 0; i < KART_COUNT; i++) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    chassisGeo,
    new THREE.MeshPhysicalMaterial({ color: palette[i], clearcoat: 1.0, roughness: 0.3 }),
  );
  body.position.y = 0.44;
  body.castShadow = true;
  g.add(body);

  const wheels = [];
  const offsets = [
    [-0.78, 0.24, 0.85],
    [0.78, 0.24, 0.85],
    [-0.82, 0.24, -0.82],
    [0.82, 0.24, -0.82],
  ];
  for (const [wx, wy, wz] of offsets) {
    const piv = new THREE.Group();
    piv.position.set(wx, wy, wz);
    const wm = new THREE.Mesh(wheelGeo, wheelMat);
    wm.castShadow = true;
    piv.add(wm);
    g.add(piv);
    wheels.push({ piv, wm });
  }
  stage.scene.add(g);
  testMeshes.push({ root: g, wheels });
}

let activeTrackId = 'palm_cove';
stage.setTrackMood(activeTrackId);
trackWorld.setActiveTrack(activeTrackId);
physics.resetGrid(trackWorld);
stage.warmupPipeline([...trackWorld.warmupObjects, ...vfx.warmupObjects]);

const keys = new Set();
window.addEventListener('keydown', (e) => {
  if (e.key === 'F11') return;
  keys.add(e.code);
  if (e.code === 'KeyR') physics.triggerRespawn(0, trackWorld);
  if (e.code === 'KeyC') camViewIndex = (camViewIndex + 1) % 3;
});
window.addEventListener('keyup', (e) => keys.delete(e.code));

let mode = 'racing';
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

// 暴露 8.1.2 临时物理回归自检钩子（仅 ?autotest=1）
if (new URLSearchParams(location.search).get('autotest') === '1') {
  window.__TKR_812__ = {
    driveDriftTest() {
      physics.placeKartAt(0, trackWorld, 0.16, 0, 48);
      for (let i = 0; i < 420; i++) {
        inputs[0].throttle = 1;
        inputs[0].steer = i < 15 ? 0 : 0.9;
        inputs[0].drift = i >= 12 && i < 410;
        physics.stepFixed(FIXED_DT, trackWorld, inputs, true);
        vfx.update(FIXED_DT, i * FIXED_DT, physics.karts, stage.camera);
      }
      const p = physics.karts[0];
      return {
        s: +p.s.toFixed(4),
        speed: +p.forwardSpeed.toFixed(1),
        driftTier: p.driftTier,
        driftCharge: +p.driftChargeSec.toFixed(2),
        boostTimer: +p.boostTimer.toFixed(2),
      };
    },
    switchTrack(id) {
      activeTrackId = id;
      trackWorld.setActiveTrack(id);
      stage.setTrackMood(id);
      physics.resetGrid(trackWorld);
      vfx.clearAll();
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

  // 读取玩家键盘输入，其余车辆巡航前进
  inputs[0].throttle = keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0.92;
  inputs[0].brake = keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0;
  inputs[0].steer =
    (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) -
    (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
  inputs[0].drift = keys.has('Space') || keys.has('ShiftLeft') || keys.has('ShiftRight');

  for (let i = 1; i < KART_COUNT; i++) {
    inputs[i].throttle = 0.85;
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

  for (let i = 0; i < KART_COUNT; i++) {
    const k = physics.karts[i];
    const m = testMeshes[i];
    m.root.position.copy(k.pos);
    m.root.position.y += k.suspBob;
    m.root.quaternion.copy(k.headingQuat);
    m.root.scale.setScalar(k.visualScale);
    for (let w = 0; w < 4; w++) {
      if (w < 2) m.wheels[w].piv.rotation.y = -k.wheelSteerAngle;
      m.wheels[w].wm.rotation.x = k.wheelSpinAngle;
    }
  }

  trackWorld.updateDynamicTrack(dt, elapsed);
  vfx.update(dt, elapsed, physics.karts, stage.camera);

  const player = physics.karts[0];
  const anchors = trackWorld.getNearestLightAnchors(player.pos);
  stage.updateDynamicLights(player.pos, player.forward, anchors, player.inTunnel);
  stage.updateCamera(dt, {
    mode,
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
    snap: elapsed < 0.05,
  });
  stage.renderFrame(dt, elapsed);
}
rafId = window.requestAnimationFrame(tick);

window.addEventListener('pagehide', () => {
  window.cancelAnimationFrame(rafId);
  window.removeEventListener('resize', onResize);
  chassisGeo.dispose();
  wheelGeo.dispose();
  wheelMat.dispose();
  vfx.dispose();
  trackWorld.dispose();
  texBundle.dispose();
  stage.dispose();
});
