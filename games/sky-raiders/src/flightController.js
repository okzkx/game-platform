/**
 * L2 玩家防晕眩街机飞行物理与过载追尾镜头控制器
 * 职责边界：YXZ 无万向锁姿态、闭式临界阻尼自动水平回正、涡轮加力（FOV 60°→74°）、空气减速板、
 * 0.6s 无敌五次平滑 360° 桶滚、12 座海蚀拱门穿飞门禁、礁石/海面温和切向弹回，以及保证战机占画幅宽 14%–18% 的弹簧镜头。
 */
import * as THREE from 'three';
import { clamp, expDamp, quinticSmooth, stepCriticalDamp, wrapAngle } from './skyMath.js';
import { ARENA_RADIUS } from './archipelagoWorld.js';

const BARREL_DURATION = 0.6;
const BASE_FOV = 60;
const BOOST_FOV = 74;
const BRAKE_FOV = 56;

export function createFlightController() {
  const state = {
    pos: new THREE.Vector3(0, 22, 65),
    prevPos: new THREE.Vector3(0, 22, 65),
    vel: new THREE.Vector3(0, 0, -38),
    forward: new THREE.Vector3(0, 0, -1),
    right: new THREE.Vector3(1, 0, 0),
    up: new THREE.Vector3(0, 1, 0),
    quat: new THREE.Quaternion(),
    // 姿态角（YXZ 无万向锁）
    yaw: 0,
    pitch: 0,
    pitchVel: 0,
    roll: 0,
    rollVel: 0,
    speed: 38,
    throttle01: 0.5,
    boostEnergy: 1.0,
    boostBlend: 0,
    isBoosting: false,
    isBraking: false,
    // 战术桶滚
    barrelTimer: 0,
    barrelDir: 1,
    barrelAngle: 0,
    rollCooldownTimer: 0,
    invulnTimer: 0,
    bumpCooldown: 0,
    // 机体结构生命值
    hp: 100,
    maxHp: 100,
    // 过载镜头平滑态
    camPos: new THREE.Vector3(0, 26, 78),
    camLook: new THREE.Vector3(0, 23, 46),
    camRoll: 0,
    camFov: BASE_FOV,
    shakeTrauma: 0,
    lastRollInput: 0,
    lastPitchInput: 0,
  };

  let planeConfig = null;
  const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const _dampOut = { x: 0, v: 0 };
  const _hitOut = { normal: new THREE.Vector3(), penetration: 0 };
  const _desiredCamPos = new THREE.Vector3();
  const _desiredLook = new THREE.Vector3();
  const _tmpForward = new THREE.Vector3();
  const _tmpRight = new THREE.Vector3();
  const _tmpUp = new THREE.Vector3();
  const _camQuat = new THREE.Quaternion();
  const _camEuler = new THREE.Euler(0, 0, 0, 'YXZ');

  function syncBasis() {
    _euler.set(state.pitch, state.yaw, state.roll + state.barrelAngle, 'YXZ');
    state.quat.setFromEuler(_euler);
    state.forward.set(0, 0, -1).applyQuaternion(state.quat).normalize();
    state.right.set(1, 0, 0).applyQuaternion(state.quat).normalize();
    state.up.set(0, 1, 0).applyQuaternion(state.quat).normalize();
  }

  function reset(cfg, spawnPos = null, spawnYaw = 0, spawnPitch = 0) {
    planeConfig = cfg;
    state.maxHp = cfg.maxHp;
    state.hp = cfg.maxHp;
    if (spawnPos) {
      state.pos.copy(spawnPos);
    } else {
      // 对准正前方第 0 号主海蚀石拱门，开战即享极速穿门视角
      state.pos.set(0, 20, -12);
    }
    state.prevPos.copy(state.pos);
    state.yaw = spawnYaw;
    state.pitch = spawnPitch;
    state.pitchVel = 0;
    state.roll = 0;
    state.rollVel = 0;
    state.speed = cfg.cruiseSpeed;
    state.throttle01 = 0.5;
    state.boostEnergy = 1.0;
    state.boostBlend = 0;
    state.isBoosting = false;
    state.isBraking = false;
    state.barrelTimer = 0;
    state.barrelAngle = 0;
    state.rollCooldownTimer = 0;
    state.invulnTimer = 0;
    state.bumpCooldown = 0;
    state.shakeTrauma = 0;
    state.lastRollInput = 0;
    state.lastPitchInput = 0;

    syncBasis();
    state.vel.copy(state.forward).multiplyScalar(state.speed);
    snapCameraImmediate();
  }

  function snapCameraImmediate() {
    _euler.set(state.pitch * 0.55, state.yaw, 0, 'YXZ');
    _tmpForward.set(0, 0, -1).applyEuler(_euler);
    _tmpUp.set(0, 1, 0);
    state.camPos.copy(state.pos).addScaledVector(_tmpForward, -12.2).addScaledVector(_tmpUp, 2.85);
    state.camLook.copy(state.pos).addScaledVector(_tmpForward, 18.0).addScaledVector(_tmpUp, 0.95);
    state.camRoll = state.roll * 0.26;
    state.camFov = BASE_FOV;
  }

  function triggerBarrelRoll(dirHint = 0) {
    if (!planeConfig) return false;
    if (state.barrelTimer > 0 || state.rollCooldownTimer > 0) return false;
    state.barrelTimer = BARREL_DURATION;
    state.rollCooldownTimer = planeConfig.rollCooldown;
    state.invulnTimer = Math.max(state.invulnTimer, BARREL_DURATION);
    state.barrelDir = dirHint !== 0 ? (dirHint > 0 ? 1 : -1) : state.roll >= 0 ? 1 : -1;
    return true;
  }

  function addShake(amount) {
    state.shakeTrauma = clamp(state.shakeTrauma + amount, 0, 1.0);
  }

  function applyDamage(amount) {
    if (state.invulnTimer > 0 || state.hp <= 0) return false;
    state.hp = Math.max(0, state.hp - amount);
    addShake(0.32);
    return true;
  }

  function heal(amount) {
    state.hp = Math.min(state.maxHp, state.hp + amount);
  }

  function stepFixed(dt, input, world, extraColliders, emitEvent) {
    if (!planeConfig) return;
    state.prevPos.copy(state.pos);

    if (state.rollCooldownTimer > 0) state.rollCooldownTimer = Math.max(0, state.rollCooldownTimer - dt);
    if (state.invulnTimer > 0) state.invulnTimer = Math.max(0, state.invulnTimer - dt);
    if (state.bumpCooldown > 0) state.bumpCooldown = Math.max(0, state.bumpCooldown - dt);
    state.shakeTrauma *= Math.exp(-6.5 * dt);

    // 速度与涡轮加力/空气减速板
    const wantBoost = Boolean(input.boost) && state.boostEnergy > 0.04;
    const wantBrake = Boolean(input.brake) && !wantBoost;
    state.isBoosting = wantBoost;
    state.isBraking = wantBrake;

    if (wantBoost) {
      state.boostEnergy = Math.max(0, state.boostEnergy - planeConfig.boostDrain * dt);
    } else {
      state.boostEnergy = Math.min(1.0, state.boostEnergy + 0.16 * dt);
    }

    const targetSpeed = wantBoost
      ? planeConfig.boostSpeed
      : wantBrake
        ? planeConfig.brakeSpeed
        : planeConfig.cruiseSpeed;
    state.speed = expDamp(state.speed, targetSpeed, wantBoost ? 4.2 : 3.2, dt);
    state.boostBlend = expDamp(state.boostBlend, wantBoost ? 1 : 0, 5.5, dt);
    state.throttle01 = clamp(
      (state.speed - planeConfig.brakeSpeed) / Math.max(1, planeConfig.boostSpeed - planeConfig.brakeSpeed),
      0,
      1,
    );

    const rollIn = clamp(input.roll || 0, -1, 1);
    const pitchIn = clamp(input.pitch || 0, -1, 1);
    state.lastRollInput = rollIn;
    state.lastPitchInput = pitchIn;

    // 闭式临界阻尼滚转控制与松手防晕眩自动回平（ζ=1.0 零超调）
    const maxRoll = THREE.MathUtils.degToRad(66);
    const targetRoll = Math.abs(rollIn) > 0.02 ? -rollIn * maxRoll : 0;
    const rollOmega = Math.abs(rollIn) > 0.02 ? 7.2 * planeConfig.turnRate : 5.6;
    stepCriticalDamp(state.roll, state.rollVel, targetRoll, rollOmega, dt, _dampOut);
    state.roll = clamp(_dampOut.x, -maxRoll, maxRoll);
    state.rollVel = _dampOut.v;

    // 俯仰角控制与松手柔和回正地平线
    const maxPitch = THREE.MathUtils.degToRad(56);
    const turnMul = planeConfig.turnRate * (wantBrake ? 1.36 : wantBoost ? 0.88 : 1.0);
    if (Math.abs(pitchIn) > 0.02) {
      state.pitchVel = expDamp(state.pitchVel, pitchIn * 1.45 * turnMul, 10.0, dt);
      state.pitch = clamp(state.pitch + state.pitchVel * dt, -maxPitch, maxPitch);
    } else {
      stepCriticalDamp(state.pitch, state.pitchVel, 0, 1.5, dt, _dampOut);
      state.pitch = clamp(_dampOut.x, -maxPitch, maxPitch);
      state.pitchVel = _dampOut.v;
    }

    // 压坡协调偏航（滚转自然带出丝滑水平转弯）
    const yawRate = (-0.72 * rollIn + 0.88 * Math.sin(state.roll)) * 1.25 * turnMul;
    state.yaw = wrapAngle(state.yaw + yawRate * dt);

    // 0.6s 战术桶滚（五次平滑 360° 翻转 + 侧向横移闪避）
    let barrelSideKick = 0;
    if (state.barrelTimer > 0) {
      state.barrelTimer = Math.max(0, state.barrelTimer - dt);
      const u = 1.0 - state.barrelTimer / BARREL_DURATION;
      state.barrelAngle = state.barrelDir * Math.PI * 2 * quinticSmooth(u);
      barrelSideKick = -state.barrelDir * 16.5 * Math.sin(Math.PI * u);
    } else {
      state.barrelAngle = 0;
    }

    syncBasis();

    // 位置积分（沿航向推进 + 桶滚侧滑冲量）
    _euler.set(state.pitch, state.yaw, 0, 'YXZ');
    _tmpForward.set(0, 0, -1).applyEuler(_euler);
    _tmpRight.set(1, 0, 0).applyEuler(_euler);
    state.vel.copy(_tmpForward).multiplyScalar(state.speed).addScaledVector(_tmpRight, barrelSideKick);
    state.pos.addScaledVector(state.vel, dt);

    // 海面低空护栏（温和拉起不坠毁卡死）与高空软上限
    if (state.pos.y < 3.4) {
      state.pos.y = 3.4;
      if (state.pitch < 0.08) state.pitch = expDamp(state.pitch, 0.16, 12.0, dt);
    } else if (state.pos.y > 142) {
      state.pos.y = 142;
      if (state.pitch > -0.05) state.pitch = expDamp(state.pitch, -0.1, 8.0, dt);
    }

    // 海湾外缘柔和回航导向（防止飞出空域迷失）
    const horizDist = Math.hypot(state.pos.x, state.pos.z);
    if (horizDist > ARENA_RADIUS) {
      const toCenterYaw = Math.atan2(-state.pos.x, -state.pos.z);
      const diff = wrapAngle(toCenterYaw - state.yaw);
      state.yaw = wrapAngle(state.yaw + clamp(diff, -1.8, 1.8) * dt * 1.65);
      const pull = ARENA_RADIUS / horizDist;
      state.pos.x *= pull;
      state.pos.z *= pull;
    }

    // 礁石/海蚀拱门石柱与可选飞艇舰体温和防撞弹回
    let hit = world ? world.testObstacleCollision(state.pos, 1.9, _hitOut) : false;
    if (!hit && extraColliders) {
      for (let i = 0; i < extraColliders.length; i++) {
        const ec = extraColliders[i];
        if (ec.test(state.pos, 1.9, _hitOut)) {
          hit = true;
          break;
        }
      }
    }
    if (hit) {
      state.pos.addScaledVector(_hitOut.normal, _hitOut.penetration + 0.65);
      const vn = state.vel.dot(_hitOut.normal);
      if (vn < 0) {
        state.vel.addScaledVector(_hitOut.normal, -1.35 * vn);
        state.yaw = Math.atan2(-state.vel.x, -state.vel.z);
        state.pitch = clamp(Math.asin(clamp(state.vel.y / Math.max(1, state.vel.length()), -0.8, 0.8)), -0.6, 0.6);
      }
      if (state.bumpCooldown <= 0) {
        state.bumpCooldown = 0.9;
        applyDamage(10);
        if (emitEvent) emitEvent('scrape_rock', { pos: state.pos });
      }
    }

    // 12 座海蚀石拱门穿飞穿越检测
    if (world) {
      const archId = world.checkArchPassThrough(state.prevPos, state.pos);
      if (archId >= 0) {
        state.boostEnergy = Math.min(1.0, state.boostEnergy + 0.24);
        if (emitEvent) emitEvent('arch_pass', { archId, pos: state.pos });
      }
    }

    syncBasis();
  }

  /** 更新过载追尾镜头（保证战机占画幅宽 14%–18%，桶滚隔离不眩晕，窄竖屏自动拉远防裁切） */
  function syncCamera(camera, dt, elapsed, immediate = false) {
    _euler.set(state.pitch * 0.55, state.yaw, 0, 'YXZ');
    _tmpForward.set(0, 0, -1).applyEuler(_euler);
    _tmpRight.set(1, 0, 0).applyEuler(_euler);
    _tmpUp.set(0, 1, 0);

    const aspect = camera.aspect || 1.777;
    const narrowComp = aspect < 1.0 ? clamp(1.38 / Math.max(0.48, aspect), 1.0, 2.25) : 1.0;
    const followDist = (12.2 + state.boostBlend * 1.45 - (state.isBraking ? 0.9 : 0)) * narrowComp;
    const camHeight = 2.85 * (0.85 + narrowComp * 0.15);
    const sideShift = -Math.sin(state.roll) * 1.35;

    _desiredCamPos
      .copy(state.pos)
      .addScaledVector(_tmpForward, -followDist)
      .addScaledVector(_tmpRight, sideShift)
      .addScaledVector(_tmpUp, camHeight);
    if (_desiredCamPos.y < 2.4) _desiredCamPos.y = 2.4;

    _desiredLook
      .copy(state.pos)
      .addScaledVector(_tmpForward, 18.0)
      .addScaledVector(_tmpUp, 0.95);

    const targetFov = state.isBoosting ? BOOST_FOV : state.isBraking ? BRAKE_FOV : BASE_FOV;
    const targetRoll = state.roll * 0.26;

    if (immediate) {
      state.camPos.copy(_desiredCamPos);
      state.camLook.copy(_desiredLook);
      state.camRoll = targetRoll;
      state.camFov = targetFov;
    } else {
      const posRate = 11.0;
      state.camPos.x = expDamp(state.camPos.x, _desiredCamPos.x, posRate, dt);
      state.camPos.y = expDamp(state.camPos.y, _desiredCamPos.y, posRate, dt);
      state.camPos.z = expDamp(state.camPos.z, _desiredCamPos.z, posRate, dt);
      state.camLook.x = expDamp(state.camLook.x, _desiredLook.x, 14.0, dt);
      state.camLook.y = expDamp(state.camLook.y, _desiredLook.y, 14.0, dt);
      state.camLook.z = expDamp(state.camLook.z, _desiredLook.z, 14.0, dt);
      state.camRoll = expDamp(state.camRoll, targetRoll, 8.0, dt);
      state.camFov = expDamp(state.camFov, targetFov, 6.0, dt);
    }

    const shake = state.shakeTrauma * state.shakeTrauma * 0.95;
    const sx = shake * Math.sin(elapsed * 58.0);
    const sy = shake * Math.cos(elapsed * 73.0 + 1.1);

    camera.position.set(state.camPos.x + sx, state.camPos.y + sy, state.camPos.z);
    camera.lookAt(state.camLook);
    // 施加温和压坡侧倾（完全隔离桶滚角）
    _camEuler.setFromQuaternion(camera.quaternion, 'YXZ');
    _camEuler.z = state.camRoll;
    _camQuat.setFromEuler(_camEuler);
    camera.quaternion.copy(_camQuat);

    if (Math.abs(camera.fov - state.camFov) > 0.02) {
      camera.fov = state.camFov;
      camera.updateProjectionMatrix();
    }
  }

  return {
    state,
    reset,
    snapCameraImmediate,
    triggerBarrelRoll,
    addShake,
    applyDamage,
    heal,
    stepFixed,
    syncCamera,
  };
}
