/**
 * L4 柴油朋克空战王牌主入口（12.2 完整空战与利维坦 Boss 战验证主循环）
 * 职责边界：组装 L0–L2 模块，驱动 1/120s 固定物理子步、3 战机、Wave 1–3 与 80 单位《利维坦号》Boss 战及零残留复位。
 */
import * as THREE from 'three';
import { clamp, FIXED_DT, MAX_FRAME_DT } from './src/skyMath.js';
import { createToonGradientTexture } from './src/nprPipeline.js';
import { createStageAtmosphere } from './src/stageAtmosphere.js';
import { createArchipelagoWorld } from './src/archipelagoWorld.js';
import { createAircraftFactory, PLANE_CONFIGS } from './src/aircraftFactory.js';
import { createFlightController } from './src/flightController.js';
import { createVfxAndWeapons } from './src/vfxAndWeapons.js';
import { createLeviathanBoss } from './src/leviathanBoss.js';
import { createCombatDirector } from './src/combatDirector.js';

const canvas = document.getElementById('game-canvas');
const cloudMistEl = document.getElementById('cloud-mist');

const gradientTex = createToonGradientTexture();
const stage = createStageAtmosphere(canvas);
const world = createArchipelagoWorld(gradientTex);
const factory = createAircraftFactory(gradientTex);
const flight = createFlightController();
const vfx = createVfxAndWeapons(gradientTex);
const boss = createLeviathanBoss(gradientTex);
const combat = createCombatDirector(factory, boss);

stage.scene.add(world.group, vfx.group, combat.group, boss.root);

const playerPlanes = {};
for (let i = 0; i < PLANE_CONFIGS.length; i++) {
  const cfg = PLANE_CONFIGS[i];
  const plane = factory.createPlayerAircraft(cfg.id);
  plane.root.visible = i === 0;
  stage.scene.add(plane.root);
  playerPlanes[cfg.id] = plane;
}

let activePlaneId = 'kestrel';
let activePlane = playerPlanes[activePlaneId];
const extraColliders = [boss.hullCollider];

function handleCombatEvent(type, payload) {
  if (type === 'arch_pass') {
    combat.addScore(300, 'ARCH FLY-THROUGH!', payload.pos, null);
  }
}

function resetBattleState(planeId = activePlaneId, startWave = 1) {
  if (playerPlanes[planeId]) {
    activePlane.root.visible = false;
    activePlaneId = planeId;
    activePlane = playerPlanes[activePlaneId];
    activePlane.root.visible = true;
  }
  stage.clearFlashes();
  world.resetGateCooldowns();
  flight.reset(activePlane.config);
  vfx.reset(activePlane.config.maxMissiles);
  combat.reset(vfx);
  combat.spawnWave(startWave, flight.state.pos, vfx, handleCombatEvent);
}

const keys = new Set();
let mouseFire = false;
let mouseRoll = 0;
let mousePitch = 0;
let mouseActive = false;
let atmosphereMode = 'day';

function launchMissile() {
  const primary = combat.state.lockTarget;
  vfx.firePlayerMissileVolley(
    flight.state,
    activePlane.config,
    primary,
    combat.state.secondaryTargets,
    handleCombatEvent,
  );
}

window.addEventListener('keydown', (e) => {
  if (e.key === 'F11') return;
  keys.add(e.code);
  if (e.code === 'Space') {
    const dir = keys.has('KeyD') || keys.has('ArrowRight') ? 1 : keys.has('KeyA') || keys.has('ArrowLeft') ? -1 : 0;
    if (flight.triggerBarrelRoll(dir)) {
      vfx.breakEnemyMissileLocks();
    }
    e.preventDefault();
  } else if (e.code === 'KeyK') {
    launchMissile();
  } else if (e.code === 'Digit1') {
    resetBattleState('kestrel', combat.state.wave);
  } else if (e.code === 'Digit2') {
    resetBattleState('anvil', combat.state.wave);
  } else if (e.code === 'Digit3') {
    resetBattleState('swallow', combat.state.wave);
  } else if (e.code === 'KeyR') {
    resetBattleState(activePlaneId, 1);
  } else if (e.code === 'KeyT') {
    atmosphereMode = atmosphereMode === 'day' ? 'dusk' : 'day';
    stage.setAtmosphere(atmosphereMode);
  }
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
});

canvas.addEventListener('pointerdown', (e) => {
  if (e.button === 0) mouseFire = true;
  if (e.button === 2) launchMissile();
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

window.addEventListener('pointerup', (e) => {
  if (e.button === 0) mouseFire = false;
});

window.addEventListener('pointermove', (e) => {
  if (e.buttons === 0 && !mouseActive) return;
  mouseActive = true;
  const nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
  const ny = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
  mouseRoll = Math.abs(nx) < 0.08 ? 0 : clamp(nx * 1.15, -1, 1);
  mousePitch = Math.abs(ny) < 0.08 ? 0 : clamp(-ny * 1.15, -1, 1);
});

function resizeAll() {
  stage.resize(window.innerWidth, window.innerHeight);
}
window.addEventListener('resize', resizeAll);
resizeAll();

// 启动一次性 PSO 预热（3 战机 + 3 敌机 + Boss 6 破坏态 + 全部特效池）
stage.warmupPipeline([
  ...world.warmupObjects,
  ...vfx.warmupObjects,
  ...combat.warmupObjects,
  ...boss.warmupObjects,
  playerPlanes.kestrel.root,
  playerPlanes.anvil.root,
  playerPlanes.swallow.root,
]);

resetBattleState('kestrel', 1);

const _wingL = new THREE.Vector3();
const _wingR = new THREE.Vector3();
const _sunDir = new THREE.Vector3();
const _input = { roll: 0, pitch: 0, boost: false, brake: false };
const _whiteRibbon = [0.99, 0.98, 0.93];
const _goldRibbon = [1.0, 0.86, 0.42];

let lastTime = performance.now();
let accum = 0;
let elapsed = 0;
let rafId = 0;

function sampleInput() {
  let r = 0;
  let p = 0;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) r -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) r += 1;
  if (keys.has('KeyW') || keys.has('ArrowUp')) p += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) p -= 1;
  if (r === 0 && p === 0 && mouseActive) {
    r = mouseRoll;
    p = mousePitch;
  }
  _input.roll = r;
  _input.pitch = p;
  _input.boost = keys.has('ShiftLeft') || keys.has('ShiftRight');
  _input.brake = keys.has('ControlLeft') || keys.has('ControlRight');
}

function tick(now) {
  rafId = requestAnimationFrame(tick);
  const rawMs = now - lastTime;
  lastTime = now;
  const frameDt = Math.min(MAX_FRAME_DT, Math.max(0.001, rawMs * 0.001));
  const scaledDt = frameDt * combat.state.timeScale;
  elapsed += scaledDt;

  sampleInput();
  accum += frameDt;
  while (accum >= FIXED_DT) {
    accum -= FIXED_DT;
    const stepDt = FIXED_DT * combat.state.timeScale;
    const hitStopped = combat.stepFixed(stepDt, flight, world, vfx, stage, handleCombatEvent);
    if (!hitStopped) {
      flight.stepFixed(stepDt, _input, world, extraColliders, handleCombatEvent);
      vfx.tryFirePlayerGun(stepDt, mouseFire || keys.has('KeyJ'), flight.state, activePlane.config, handleCombatEvent);

      const tips = activePlane.config.wingTips;
      _wingL.set(tips[0][0], tips[0][1], tips[0][2]).applyQuaternion(flight.state.quat).add(flight.state.pos);
      _wingR.set(tips[1][0], tips[1][1], tips[1][2]).applyQuaternion(flight.state.quat).add(flight.state.pos);
      const col = flight.state.isBoosting ? _goldRibbon : _whiteRibbon;
      const width = flight.state.isBoosting ? 0.34 : 0.2;
      vfx.pushRibbonSample(0, stepDt, _wingL.x, _wingL.y, _wingL.z, flight.state.right.x, flight.state.right.y, flight.state.right.z, col, width, 0.9);
      vfx.pushRibbonSample(1, stepDt, _wingR.x, _wingR.y, _wingR.z, flight.state.right.x, flight.state.right.y, flight.state.right.z, col, width, 0.9);
    }
  }

  activePlane.root.position.copy(flight.state.pos);
  activePlane.root.quaternion.copy(flight.state.quat);
  activePlane.updateVisuals(
    scaledDt,
    elapsed,
    flight.state.throttle01,
    flight.state.boostBlend,
    flight.state.lastRollInput,
    flight.state.lastPitchInput,
  );
  combat.syncVisuals(scaledDt, elapsed);
  flight.syncCamera(stage.camera, frameDt, elapsed, false);
  stage.update(frameDt, flight.state.pos);
  stage.getSunDirection(_sunDir);
  world.update(scaledDt, elapsed, stage.getDuskMix(), _sunDir);
  vfx.syncVisuals(elapsed, stage.camera, flight.state);

  if (cloudMistEl) {
    cloudMistEl.style.opacity = String(world.sampleCloudMist(flight.state.pos).toFixed(3));
  }

  stage.adjustDpr(rawMs);
  stage.render(false);
}

rafId = requestAnimationFrame(tick);

window.addEventListener('pagehide', () => {
  cancelAnimationFrame(rafId);
  world.dispose();
  factory.dispose();
  vfx.dispose();
  boss.dispose();
  stage.dispose();
  gradientTex.dispose();
});
