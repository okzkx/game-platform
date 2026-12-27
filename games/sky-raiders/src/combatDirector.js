/**
 * L2 波次编队 AI、红外锁敌锥、连击记分、45ms Hit-Stop 与 Boss 战编排器
 * 职责边界：热循环零对象/闭包分配（全部目标视图与弹幕回调均预分配复用）；
 * 击杀瞬间立即启动 150ms 锁定框淡隐，确保高潮爆炸绝不被 HUD 锁定框遮挡。
 */
import * as THREE from 'three';
import { clamp, createRng, expDamp, wrapAngle } from './skyMath.js';

const MAX_ENEMIES = 6;
const LOCK_CONE_COS = Math.cos(THREE.MathUtils.degToRad(17.5));
const LOCK_RANGE = 235;
const LOCK_TIME = 0.52;
const COMBO_WINDOW = 6.5;

const ENEMY_SPECS = {
  scout: {
    label: '黄蜂侦察机',
    hp: 42,
    speed: 35,
    turnRate: 1.55,
    hitRadius: 2.8,
    score: 250,
    fireInterval: 2.3,
    trailColor: [0.95, 0.28, 0.22],
    wingTipX: 1.55,
  },
  bomber: {
    label: '重型双发轰炸机',
    hp: 115,
    speed: 24,
    turnRate: 0.72,
    hitRadius: 5.2,
    score: 500,
    fireInterval: 2.0,
    trailColor: [0.86, 0.9, 0.96],
    wingTipX: 4.3,
  },
  baron: {
    label: '红男爵王牌机',
    hp: 82,
    speed: 42,
    turnRate: 1.85,
    hitRadius: 3.1,
    score: 650,
    fireInterval: 1.65,
    trailColor: [0.96, 0.72, 0.24],
    wingTipX: 1.9,
  },
};

export function createCombatDirector(aircraftFactory, bossController = null) {
  const group = new THREE.Group();
  const rng = createRng(122108);

  const enemyPool = [];
  const warmupObjects = [];
  for (let i = 0; i < MAX_ENEMIES; i++) {
    const meshes = {
      scout: aircraftFactory.createEnemyAircraft('scout'),
      bomber: aircraftFactory.createEnemyAircraft('bomber'),
      baron: aircraftFactory.createEnemyAircraft('baron'),
    };
    const root = new THREE.Group();
    root.visible = false;
    root.add(meshes.scout.root, meshes.bomber.root, meshes.baron.root);
    group.add(root);
    if (i === 0) {
      warmupObjects.push(meshes.scout.root, meshes.bomber.root, meshes.baron.root);
    }
    const pos = new THREE.Vector3();
    const vel = new THREE.Vector3();
    enemyPool.push({
      slot: i,
      active: false,
      type: 'scout',
      spec: ENEMY_SPECS.scout,
      root,
      meshes,
      pos,
      vel,
      forward: new THREE.Vector3(0, 0, -1),
      right: new THREE.Vector3(1, 0, 0),
      quat: new THREE.Quaternion(),
      yaw: 0,
      pitch: 0,
      roll: 0,
      hp: 40,
      maxHp: 40,
      fireTimer: 1.5,
      missileTimer: 4.0,
      evadeRollTimer: 0,
      orbitPhase: i * 1.15,
      orbitSign: i % 2 === 0 ? 1 : -1,
      // 预分配复用锁定视图，杜绝 120Hz 堆分配
      targetView: {
        kind: 'enemy',
        slot: i,
        id: `enemy_${i}`,
        pos,
        vel,
        radius: ENEMY_SPECS.scout.hitRadius,
        label: ENEMY_SPECS.scout.label,
      },
    });
  }

  const state = {
    wave: 1,
    waveTransitionTimer: 0,
    score: 0,
    kills: 0,
    combo: 1,
    maxCombo: 1,
    comboTimer: 0,
    bossDefeated: false,
    hitStopTimer: 0,
    timeScale: 1.0,
    lockTarget: null,
    lockProgress: 0,
    lockTickAccum: 0,
    locked: false,
    lockSuppressTimer: 0,
    secondaryTargets: [],
  };

  const boss = bossController;
  const _toTarget = new THREE.Vector3();
  const _desiredPos = new THREE.Vector3();
  const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const _wingL = new THREE.Vector3();
  const _wingR = new THREE.Vector3();
  const _playerTargetRef = { kind: 'player' };
  const _targetCandidates = [];

  // 当前子步上下文槽位（供预分配 vfxCallbacks 零闭包读取）
  let _curFlight = null;
  let _curVfx = null;
  let _curStage = null;
  let _curEmit = null;

  function addScore(basePoints, label, worldPos, emitEvent) {
    const gained = Math.round(basePoints * state.combo);
    state.score += gained;
    if (emitEvent) {
      emitEvent('score_pop', { points: gained, label, combo: state.combo, pos: worldPos });
    }
    return gained;
  }

  function registerKillCombo() {
    state.kills += 1;
    state.combo = Math.min(8, state.comboTimer > 0 ? state.combo + 1 : 1);
    if (state.combo > state.maxCombo) state.maxCombo = state.combo;
    state.comboTimer = COMBO_WINDOW;
  }

  function triggerHitStop(sec = 0.045) {
    state.hitStopTimer = Math.max(state.hitStopTimer, sec);
  }

  function onBossPartScored(pts, lbl, pos) {
    registerKillCombo();
    addScore(pts, lbl, pos, _curEmit);
    triggerHitStop(0.045);
    state.lockSuppressTimer = 0.18;
  }

  function resolveTargetInternal(ref, outPos, outVel) {
    if (!ref) return false;
    if (ref.kind === 'player' && _curFlight) {
      outPos.copy(_curFlight.state.pos);
      outVel.copy(_curFlight.state.vel);
      return _curFlight.state.hp > 0;
    }
    if (ref.kind === 'enemy') {
      const e = enemyPool[ref.slot];
      if (!e || !e.active) return false;
      outPos.copy(e.pos);
      outVel.copy(e.vel);
      return true;
    }
    if ((ref.kind === 'boss_part' || ref.kind === 'boss_bridge') && boss) {
      return boss.resolveTarget(ref, outPos, outVel);
    }
    return false;
  }

  function damageEnemy(e, dmg, isMissile) {
    if (!e.active) return;
    e.hp -= dmg;
    _curVfx.spawnSpark(e.pos.x, e.pos.y, e.pos.z, 0, 0, 0, 1.5, 0.12, '#fff4b8');

    if (e.type === 'baron' && e.evadeRollTimer <= 0 && e.hp > 0 && rng() < 0.35) {
      e.evadeRollTimer = 0.58;
    }

    if (e.hp <= 0) {
      e.active = false;
      e.root.visible = false;
      _curVfx.clearRibbonTrack(2 + e.slot * 2);
      _curVfx.clearRibbonTrack(3 + e.slot * 2);
      // 击杀瞬间隐去锁定框 0.2s，确保高潮爆炸清晰无遮挡
      if (state.lockTarget && state.lockTarget.id === e.targetView.id) {
        state.lockTarget = null;
        state.locked = false;
        state.lockProgress = 0;
        state.lockSuppressTimer = 0.2;
      }
      registerKillCombo();
      const label = isMissile ? 'MISSILE KILL!' : e.type === 'baron' ? 'ACE SHOT!' : 'TARGET DOWN!';
      addScore(e.spec.score, label, e.pos, _curEmit);
      _curVfx.spawnExplosion(e.pos, e.type === 'bomber' ? 1.55 : 1.05, _curStage, _curEmit);
      triggerHitStop(0.045);
      _curFlight.addShake(0.36);

      if (rng() < 0.62) {
        const kind = _curFlight.state.hp < _curFlight.state.maxHp * 0.7 ? 'repair' : rng() < 0.5 ? 'repair' : 'ammo';
        _curVfx.spawnPickup(e.pos, kind);
      }
      if (_curEmit) _curEmit('enemy_killed', { type: e.type, kills: state.kills });
    }
  }

  // 预分配 vfx.stepFixed 回调契约（120Hz 热循环零堆分配）
  const _vfxCallbacks = {
    playerPos: null,
    stageAtmosphere: null,
    emitEvent: null,
    resolveTarget: resolveTargetInternal,
    onBulletHit(b) {
      if (b.fromPlayer) {
        for (let i = 0; i < MAX_ENEMIES; i++) {
          const e = enemyPool[i];
          if (!e.active) continue;
          const r = e.spec.hitRadius + 0.8;
          if (b.pos.distanceToSquared(e.pos) <= r * r) {
            damageEnemy(e, b.damage, false);
            return true;
          }
        }
        if (boss && boss.isActive()) {
          return boss.applyProjectileHit(b.pos, b.damage, false, _curVfx, _curStage, _curFlight, onBossPartScored, _curEmit);
        }
      } else if (b.pos.distanceToSquared(_curFlight.state.pos) <= 3.1 * 3.1) {
        if (_curFlight.applyDamage(b.damage)) {
          _curVfx.spawnSpark(b.pos.x, b.pos.y, b.pos.z, 0, 0, 0, 1.8, 0.14, '#ff6832');
          if (_curEmit) _curEmit('player_hit', { hp: _curFlight.state.hp });
        }
        return true;
      }
      return false;
    },
    onMissileHit(ms) {
      if (ms.fromPlayer) {
        for (let i = 0; i < MAX_ENEMIES; i++) {
          const e = enemyPool[i];
          if (!e.active) continue;
          const r = e.spec.hitRadius + 2.4;
          if (ms.pos.distanceToSquared(e.pos) <= r * r) {
            damageEnemy(e, ms.damage, true);
            return true;
          }
        }
        if (boss && boss.isActive()) {
          return boss.applyProjectileHit(ms.pos, ms.damage, true, _curVfx, _curStage, _curFlight, onBossPartScored, _curEmit);
        }
      } else if (ms.pos.distanceToSquared(_curFlight.state.pos) <= 4.2 * 4.2) {
        if (_curFlight.applyDamage(ms.damage)) {
          if (_curEmit) _curEmit('player_hit', { hp: _curFlight.state.hp });
        }
        return true;
      }
      return false;
    },
    onFlakPlayerHit(dmg, pos) {
      if (_curFlight.applyDamage(dmg)) {
        if (_curEmit) _curEmit('player_hit', { hp: _curFlight.state.hp, pos });
      }
    },
    onPickupCollected(kind, pos) {
      if (kind === 'repair') _curFlight.heal(35);
      addScore(150, kind === 'repair' ? 'REPAIR +35' : 'AMMO FULL', pos, _curEmit);
      if (_curEmit) _curEmit('pickup', { kind });
    },
  };

  function spawnWave(waveNum, playerPos, vfx, emitEvent) {
    state.wave = waveNum;
    state.waveTransitionTimer = 0;

    for (let i = 0; i < MAX_ENEMIES; i++) {
      enemyPool[i].active = false;
      enemyPool[i].root.visible = false;
      vfx.clearRibbonTrack(2 + i * 2);
      vfx.clearRibbonTrack(3 + i * 2);
    }

    if (waveNum >= 4) {
      if (boss) boss.spawn(emitEvent);
      if (emitEvent) emitEvent('wave_banner', { wave: 4, title: '警告 · 钢铁巨舰《利维坦号》破云来袭！' });
      return;
    }

    const roster =
      waveNum === 1
        ? ['scout', 'scout', 'scout', 'scout', 'scout', 'scout']
        : waveNum === 2
          ? ['bomber', 'bomber', 'bomber', 'bomber', 'scout', 'scout']
          : ['baron', 'baron', 'baron', 'baron', 'scout', 'scout'];

    const baseAng = playerPos ? Math.atan2(playerPos.x, playerPos.z) + Math.PI : 0;
    for (let i = 0; i < roster.length; i++) {
      const e = enemyPool[i];
      const type = roster[i];
      const spec = ENEMY_SPECS[type];
      e.active = true;
      e.type = type;
      e.spec = spec;
      e.hp = spec.hp;
      e.maxHp = spec.hp;
      e.fireTimer = 1.2 + rng() * 1.6;
      e.missileTimer = 3.2 + rng() * 2.5;
      e.evadeRollTimer = 0;
      e.orbitPhase = (i / roster.length) * Math.PI * 2;
      e.orbitSign = i % 2 === 0 ? 1 : -1;
      e.targetView.radius = spec.hitRadius;
      e.targetView.label = spec.label;

      const spread = (i - (roster.length - 1) * 0.5) * 0.28;
      const dist = type === 'bomber' ? 165 : 132 + (i % 2) * 24;
      e.pos.set(
        Math.sin(baseAng + spread) * dist,
        30 + (i % 3) * 14,
        Math.cos(baseAng + spread) * dist,
      );
      e.yaw = Math.atan2(-e.pos.x, -e.pos.z);
      e.pitch = 0;
      e.roll = 0;

      e.meshes.scout.root.visible = type === 'scout';
      e.meshes.bomber.root.visible = type === 'bomber';
      e.meshes.baron.root.visible = type === 'baron';
      e.root.visible = true;
      e.root.position.copy(e.pos);
    }

    const titles = {
      1: 'WAVE 1 · 侦察蜂群来袭',
      2: 'WAVE 2 · 重型轰炸编队逼近灯塔',
      3: 'WAVE 3 · 精英红男爵王牌中队',
    };
    if (emitEvent) emitEvent('wave_banner', { wave: waveNum, title: titles[waveNum] || `WAVE ${waveNum}` });
  }

  function countAliveEnemies() {
    let n = 0;
    for (let i = 0; i < MAX_ENEMIES; i++) if (enemyPool[i].active) n += 1;
    return n;
  }

  function gatherLockableTargets(outList) {
    outList.length = 0;
    for (let i = 0; i < MAX_ENEMIES; i++) {
      if (enemyPool[i].active) outList.push(enemyPool[i].targetView);
    }
    if (boss && boss.isActive()) {
      boss.appendTargets(outList);
    }
    return outList;
  }

  function updateLockOn(dt, playerFlight, emitEvent) {
    if (state.lockSuppressTimer > 0) {
      state.lockSuppressTimer = Math.max(0, state.lockSuppressTimer - dt);
      return;
    }

    gatherLockableTargets(_targetCandidates);
    const pPos = playerFlight.state.pos;
    const pFwd = playerFlight.state.forward;

    let best = null;
    let bestScore = -1e9;
    state.secondaryTargets.length = 0;

    for (let i = 0; i < _targetCandidates.length; i++) {
      const c = _targetCandidates[i];
      _toTarget.subVectors(c.pos, pPos);
      const dist = _toTarget.length();
      if (dist > LOCK_RANGE || dist < 6) continue;
      const cosAng = _toTarget.dot(pFwd) / dist;
      if (cosAng < LOCK_CONE_COS) continue;
      const metric = cosAng * 120 - dist * 0.14;
      if (metric > bestScore) {
        if (best) state.secondaryTargets.push(best);
        bestScore = metric;
        best = c;
      } else {
        state.secondaryTargets.push(c);
      }
    }

    if (!best) {
      state.lockTarget = null;
      state.lockProgress = 0;
      state.locked = false;
      state.lockTickAccum = 0;
      return;
    }

    const sameTarget = state.lockTarget && state.lockTarget.id === best.id;
    state.lockTarget = best;
    if (!sameTarget) {
      state.lockProgress = 0.12;
      state.locked = false;
      state.lockTickAccum = 0;
    } else {
      const wasLocked = state.locked;
      state.lockProgress = Math.min(1.0, state.lockProgress + dt / LOCK_TIME);
      state.locked = state.lockProgress >= 0.99;
      state.lockTickAccum += dt;
      const tickInterval = state.locked ? 0.13 : 0.24;
      if (state.lockTickAccum >= tickInterval) {
        state.lockTickAccum = 0;
        if (emitEvent) emitEvent('lock_tick', { locked: state.locked, justLocked: !wasLocked && state.locked });
      }
    }
  }

  function stepFixed(dt, playerFlight, world, vfx, stageAtmosphere, emitEvent) {
    if (state.hitStopTimer > 0) {
      state.hitStopTimer = Math.max(0, state.hitStopTimer - dt);
      return true;
    }

    if (state.comboTimer > 0) {
      state.comboTimer = Math.max(0, state.comboTimer - dt);
      if (state.comboTimer <= 0) state.combo = 1;
    }

    _curFlight = playerFlight;
    _curVfx = vfx;
    _curStage = stageAtmosphere;
    _curEmit = emitEvent;

    const pPos = playerFlight.state.pos;
    for (let i = 0; i < MAX_ENEMIES; i++) {
      const e = enemyPool[i];
      if (!e.active) continue;
      e.orbitPhase += dt * (e.type === 'bomber' ? 0.38 : 0.72);
      if (e.evadeRollTimer > 0) e.evadeRollTimer = Math.max(0, e.evadeRollTimer - dt);

      if (e.type === 'bomber') {
        const lh = world.lighthousePos;
        const rad = 52 + (i % 2) * 18;
        _desiredPos.set(
          lh.x + Math.cos(e.orbitPhase * e.orbitSign) * rad,
          36 + Math.sin(e.orbitPhase * 1.7) * 9,
          lh.z + Math.sin(e.orbitPhase * e.orbitSign) * rad,
        );
      } else if (e.type === 'baron') {
        const distP = e.pos.distanceTo(pPos);
        if (distP > 44) {
          _desiredPos.set(
            pPos.x + Math.cos(e.orbitPhase) * 28 * e.orbitSign,
            clamp(pPos.y + 8 + Math.sin(e.orbitPhase * 2) * 10, 14, 96),
            pPos.z + Math.sin(e.orbitPhase) * 28,
          );
        } else {
          _desiredPos.set(
            pPos.x - playerFlight.state.forward.x * 75 + e.right.x * 40 * e.orbitSign,
            clamp(pPos.y + 14, 18, 96),
            pPos.z - playerFlight.state.forward.z * 75 + e.right.z * 40 * e.orbitSign,
          );
        }
      } else {
        const rad = 64 + (i % 3) * 22;
        _desiredPos.set(
          pPos.x * 0.45 + Math.cos(e.orbitPhase * e.orbitSign) * rad,
          24 + Math.sin(e.orbitPhase * 1.5 + i) * 14,
          pPos.z * 0.45 + Math.sin(e.orbitPhase * e.orbitSign) * rad,
        );
      }

      _toTarget.subVectors(_desiredPos, e.pos);
      const horiz = Math.max(1, Math.hypot(_toTarget.x, _toTarget.z));
      const wantYaw = Math.atan2(-_toTarget.x, -_toTarget.z);
      const wantPitch = clamp(Math.atan2(_toTarget.y, horiz), -0.52, 0.52);
      const yawDiff = wrapAngle(wantYaw - e.yaw);
      const maxYawStep = e.spec.turnRate * dt;
      e.yaw = wrapAngle(e.yaw + clamp(yawDiff, -maxYawStep, maxYawStep));
      e.pitch = expDamp(e.pitch, wantPitch, 2.4, dt);

      const bankRoll = clamp(-yawDiff * 1.35, -0.95, 0.95);
      const rollSpin = e.evadeRollTimer > 0 ? (1.0 - e.evadeRollTimer / 0.58) * Math.PI * 2 * e.orbitSign : 0;
      e.roll = expDamp(e.roll, bankRoll, 4.5, dt);

      _euler.set(e.pitch, e.yaw, e.roll + rollSpin, 'YXZ');
      e.quat.setFromEuler(_euler);
      e.forward.set(0, 0, -1).applyQuaternion(e.quat).normalize();
      e.right.set(1, 0, 0).applyQuaternion(e.quat).normalize();
      e.vel.copy(e.forward).multiplyScalar(e.spec.speed);
      e.pos.addScaledVector(e.vel, dt);
      if (e.pos.y < 10) e.pos.y = 10;

      const tx = e.spec.wingTipX;
      _wingL.set(-tx, 0.1, 0).applyQuaternion(e.quat).add(e.pos);
      _wingR.set(tx, 0.1, 0).applyQuaternion(e.quat).add(e.pos);
      vfx.pushRibbonSample(2 + i * 2, dt, _wingL.x, _wingL.y, _wingL.z, e.right.x, e.right.y, e.right.z, e.spec.trailColor, 0.11, 0.72);
      vfx.pushRibbonSample(3 + i * 2, dt, _wingR.x, _wingR.y, _wingR.z, e.right.x, e.right.y, e.right.z, e.spec.trailColor, 0.11, 0.72);

      e.fireTimer -= dt;
      _toTarget.subVectors(pPos, e.pos);
      const distToP = _toTarget.length();
      if (e.fireTimer <= 0 && distToP < 165 && distToP > 14) {
        const align = _toTarget.dot(e.forward) / distToP;
        if (align > 0.72 || e.type === 'bomber') {
          e.fireTimer = e.spec.fireInterval * (0.85 + rng() * 0.35);
          _toTarget.divideScalar(distToP);
          vfx.spawnBullet(e.pos, _toTarget, 118, 8, false);
        } else {
          e.fireTimer = 0.45;
        }
      }

      if (e.type === 'baron') {
        e.missileTimer -= dt;
        if (e.missileTimer <= 0 && distToP < 195 && distToP > 32) {
          e.missileTimer = 5.8 + rng() * 2.4;
          vfx.spawnMissile(e.pos, e.forward, _playerTargetRef, false, 0);
          if (emitEvent) emitEvent('enemy_missile_alert', { pos: e.pos });
        }
      }
    }

    if (boss && boss.isActive()) {
      const bossRes = boss.stepFixed(dt, playerFlight, vfx, stageAtmosphere, emitEvent);
      state.timeScale = bossRes.timeScale;
      if (bossRes.justCompleted) {
        state.bossDefeated = true;
        addScore(5000, 'LEVIATHAN DESTROYED!', boss.getCenter(), emitEvent);
        if (emitEvent) emitEvent('victory', { score: state.score, kills: state.kills, maxCombo: state.maxCombo });
      }
    } else {
      state.timeScale = 1.0;
    }

    _vfxCallbacks.playerPos = pPos;
    _vfxCallbacks.stageAtmosphere = stageAtmosphere;
    _vfxCallbacks.emitEvent = emitEvent;
    vfx.stepFixed(dt, _vfxCallbacks);

    updateLockOn(dt, playerFlight, emitEvent);

    if (state.wave <= 3 && countAliveEnemies() === 0) {
      state.waveTransitionTimer += dt;
      if (state.waveTransitionTimer >= 2.2) {
        spawnWave(state.wave + 1, playerFlight.state.pos, vfx, emitEvent);
      }
    }

    return false;
  }

  function syncVisuals(dt, elapsed) {
    for (let i = 0; i < MAX_ENEMIES; i++) {
      const e = enemyPool[i];
      if (!e.active) continue;
      e.root.position.copy(e.pos);
      e.root.quaternion.copy(e.quat);
      e.meshes[e.type].spinProps(dt);
    }
    if (boss && boss.isActive()) {
      boss.syncVisuals(dt, elapsed);
    }
  }

  function reset(vfx) {
    state.wave = 1;
    state.waveTransitionTimer = 0;
    state.score = 0;
    state.kills = 0;
    state.combo = 1;
    state.maxCombo = 1;
    state.comboTimer = 0;
    state.bossDefeated = false;
    state.hitStopTimer = 0;
    state.timeScale = 1.0;
    state.lockTarget = null;
    state.lockProgress = 0;
    state.lockTickAccum = 0;
    state.locked = false;
    state.lockSuppressTimer = 0;
    state.secondaryTargets.length = 0;

    for (let i = 0; i < MAX_ENEMIES; i++) {
      enemyPool[i].active = false;
      enemyPool[i].root.visible = false;
      if (vfx) {
        vfx.clearRibbonTrack(2 + i * 2);
        vfx.clearRibbonTrack(3 + i * 2);
      }
    }
    if (boss) boss.reset();
  }

  return {
    group,
    warmupObjects,
    enemyPool,
    state,
    spawnWave,
    addScore,
    gatherLockableTargets,
    stepFixed,
    syncVisuals,
    reset,
  };
}
