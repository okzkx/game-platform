/**
 * L2 波次编队 AI、红外锁敌锥、连击记分、45ms Hit-Stop 与 Boss 战编排器
 * 职责边界：管理 Wave 1 侦察蜂群 / Wave 2 双发轰炸编队 / Wave 3 精英红男爵中队与 Wave 4 利维坦 Boss 衔接；
 * 仅经回调事件向 L4 上报音频与 HUD 语义消息，不反向依赖 UI 或音频模块。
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

  // 预创建 6 套 3 类敌机原型复用池（零运行时 new Mesh 与零 Shader 重编译）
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
    enemyPool.push({
      slot: i,
      active: false,
      type: 'scout',
      spec: ENEMY_SPECS.scout,
      root,
      meshes,
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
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
      hitFlash: 0,
    });
  }

  // 战斗全局状态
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
    // 红外锁定状态
    lockTarget: null, // { kind: 'enemy' | 'boss_part' | 'boss_bridge', id, ref, pos, vel, radius, label }
    lockProgress: 0,
    lockTickAccum: 0,
    locked: false,
    secondaryTargets: [],
  };

  let boss = bossController;
  const _toTarget = new THREE.Vector3();
  const _desiredPos = new THREE.Vector3();
  const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const _wingL = new THREE.Vector3();
  const _wingR = new THREE.Vector3();
  const _playerTargetRef = { kind: 'player' };

  function setBossController(ctrl) {
    boss = ctrl;
  }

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
      if (boss) {
        boss.spawn(emitEvent);
      }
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

  /** 供飞弹比例导引实时解析目标位置与速度 */
  function resolveTarget(ref, outPos, outVel, playerFlight) {
    if (!ref) return false;
    if (ref.kind === 'player' && playerFlight) {
      outPos.copy(playerFlight.state.pos);
      outVel.copy(playerFlight.state.vel);
      return playerFlight.state.hp > 0;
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

  /** 收集全部当前可锁定/可追踪的敌方目标（供红外锁敌与边缘红箭头指示） */
  function gatherLockableTargets(outList) {
    outList.length = 0;
    for (let i = 0; i < MAX_ENEMIES; i++) {
      const e = enemyPool[i];
      if (!e.active) continue;
      outList.push({
        kind: 'enemy',
        slot: e.slot,
        id: `enemy_${e.slot}`,
        pos: e.pos,
        vel: e.vel,
        radius: e.spec.hitRadius,
        label: e.spec.label,
      });
    }
    if (boss && boss.isActive()) {
      boss.appendTargets(outList);
    }
    return outList;
  }

  const _targetCandidates = [];

  /** 更新准星视野锥内的红外锁敌进度 */
  function updateLockOn(dt, playerFlight, emitEvent) {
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

  function damageEnemy(e, dmg, vfx, stageAtmosphere, playerFlight, emitEvent, isMissile = false) {
    if (!e.active) return;
    e.hp -= dmg;
    e.hitFlash = 0.1;
    vfx.spawnSpark(e.pos.x, e.pos.y, e.pos.z, 0, 0, 0, 1.5, 0.12, '#fff4b8');

    // 红男爵受击或被锁时概率发动翻滚闪避
    if (e.type === 'baron' && e.evadeRollTimer <= 0 && e.hp > 0 && rng() < 0.35) {
      e.evadeRollTimer = 0.58;
    }

    if (e.hp <= 0) {
      e.active = false;
      e.root.visible = false;
      vfx.clearRibbonTrack(2 + e.slot * 2);
      vfx.clearRibbonTrack(3 + e.slot * 2);
      registerKillCombo();
      const label = isMissile ? 'MISSILE KILL!' : e.type === 'baron' ? 'ACE SHOT!' : 'TARGET DOWN!';
      addScore(e.spec.score, label, e.pos, emitEvent);
      vfx.spawnExplosion(e.pos, e.type === 'bomber' ? 1.55 : 1.05, stageAtmosphere, emitEvent);
      triggerHitStop(0.045);
      playerFlight.addShake(0.36);

      // 掉落绿色修复扳手（血量偏低时优先）或蓝能弹药包
      if (rng() < 0.62) {
        const kind = playerFlight.state.hp < playerFlight.state.maxHp * 0.7 ? 'repair' : rng() < 0.5 ? 'repair' : 'ammo';
        vfx.spawnPickup(e.pos, kind);
      }
      if (emitEvent) emitEvent('enemy_killed', { type: e.type, kills: state.kills });
    }
  }

  function stepFixed(dt, playerFlight, world, vfx, stageAtmosphere, emitEvent) {
    // 45ms 纯 dt 打击顿帧倒计时（暂停战斗物理而保留震屏与镜头响应）
    if (state.hitStopTimer > 0) {
      state.hitStopTimer = Math.max(0, state.hitStopTimer - dt);
      return true; // 本子步顿帧
    }

    if (state.comboTimer > 0) {
      state.comboTimer = Math.max(0, state.comboTimer - dt);
      if (state.comboTimer <= 0) state.combo = 1;
    }

    // 1. 更新敌机编队 AI 与武器开火
    const pPos = playerFlight.state.pos;
    for (let i = 0; i < MAX_ENEMIES; i++) {
      const e = enemyPool[i];
      if (!e.active) continue;
      e.orbitPhase += dt * (e.type === 'bomber' ? 0.38 : 0.72);
      if (e.evadeRollTimer > 0) e.evadeRollTimer = Math.max(0, e.evadeRollTimer - dt);

      // 差异化航线：侦察机绕飞包抄 / 轰炸机俯冲扑向灯塔 / 红男爵激进咬尾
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

      // 敌机双翼尖连续拉烟（侦察机醒目红尾迹）
      const tx = e.spec.wingTipX;
      _wingL.set(-tx, 0.1, 0).applyQuaternion(e.quat).add(e.pos);
      _wingR.set(tx, 0.1, 0).applyQuaternion(e.quat).add(e.pos);
      vfx.pushRibbonSample(2 + i * 2, dt, _wingL.x, _wingL.y, _wingL.z, e.right.x, e.right.y, e.right.z, e.spec.trailColor, 0.18, 0.72);
      vfx.pushRibbonSample(3 + i * 2, dt, _wingR.x, _wingR.y, _wingR.z, e.right.x, e.right.y, e.right.z, e.spec.trailColor, 0.18, 0.72);

      // 敌机开火逻辑（面向玩家且在射程内）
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

      // Wave 3 红男爵发射红外追踪火箭（可用 Space 桶滚一招甩脱！）
      if (e.type === 'baron') {
        e.missileTimer -= dt;
        if (e.missileTimer <= 0 && distToP < 195 && distToP > 32) {
          e.missileTimer = 5.8 + rng() * 2.4;
          vfx.spawnMissile(e.pos, e.forward, _playerTargetRef, false, 0);
          if (emitEvent) emitEvent('enemy_missile_alert', { pos: e.pos });
        }
      }
    }

    // 2. 更新 Boss《利维坦号》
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

    // 3. 推进弹幕、飞弹与爆炸并处理全部命中回调
    vfx.stepFixed(dt, {
      playerPos: playerFlight.state.pos,
      stageAtmosphere,
      emitEvent,
      resolveTarget: (ref, oP, oV) => resolveTarget(ref, oP, oV, playerFlight),
      onBulletHit: (b) => {
        if (b.fromPlayer) {
          for (let i = 0; i < MAX_ENEMIES; i++) {
            const e = enemyPool[i];
            if (!e.active) continue;
            const r = e.spec.hitRadius + 0.8;
            if (b.pos.distanceToSquared(e.pos) <= r * r) {
              damageEnemy(e, b.damage, vfx, stageAtmosphere, playerFlight, emitEvent, false);
              return true;
            }
          }
          if (boss && boss.isActive()) {
            const hitBoss = boss.applyProjectileHit(b.pos, b.damage, false, vfx, stageAtmosphere, playerFlight, (pts, lbl, pos) => {
              registerKillCombo();
              addScore(pts, lbl, pos, emitEvent);
              triggerHitStop(0.045);
            }, emitEvent);
            if (hitBoss) return true;
          }
        } else if (b.pos.distanceToSquared(playerFlight.state.pos) <= 3.1 * 3.1) {
          if (playerFlight.applyDamage(b.damage)) {
            vfx.spawnSpark(b.pos.x, b.pos.y, b.pos.z, 0, 0, 0, 1.8, 0.14, '#ff6832');
            if (emitEvent) emitEvent('player_hit', { hp: playerFlight.state.hp });
          }
          return true;
        }
        return false;
      },
      onMissileHit: (ms) => {
        if (ms.fromPlayer) {
          for (let i = 0; i < MAX_ENEMIES; i++) {
            const e = enemyPool[i];
            if (!e.active) continue;
            const r = e.spec.hitRadius + 2.4;
            if (ms.pos.distanceToSquared(e.pos) <= r * r) {
              damageEnemy(e, ms.damage, vfx, stageAtmosphere, playerFlight, emitEvent, true);
              return true;
            }
          }
          if (boss && boss.isActive()) {
            const hitBoss = boss.applyProjectileHit(ms.pos, ms.damage, true, vfx, stageAtmosphere, playerFlight, (pts, lbl, pos) => {
              registerKillCombo();
              addScore(pts, lbl, pos, emitEvent);
              triggerHitStop(0.045);
            }, emitEvent);
            if (hitBoss) return true;
          }
        } else if (ms.pos.distanceToSquared(playerFlight.state.pos) <= 4.2 * 4.2) {
          if (playerFlight.applyDamage(ms.damage)) {
            if (emitEvent) emitEvent('player_hit', { hp: playerFlight.state.hp });
          }
          return true;
        }
        return false;
      },
      onFlakPlayerHit: (dmg, pos) => {
        if (playerFlight.applyDamage(dmg)) {
          if (emitEvent) emitEvent('player_hit', { hp: playerFlight.state.hp, pos });
        }
      },
      onPickupCollected: (kind, pos) => {
        if (kind === 'repair') playerFlight.heal(35);
        addScore(150, kind === 'repair' ? 'REPAIR +35' : 'AMMO FULL', pos, emitEvent);
        if (emitEvent) emitEvent('pickup', { kind });
      },
    });

    // 4. 更新红外锁敌进度
    updateLockOn(dt, playerFlight, emitEvent);

    // 5. 波次清场递进（Wave 1 -> 2 -> 3 -> Wave 4《利维坦号》Boss）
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
    setBossController,
    spawnWave,
    addScore,
    gatherLockableTargets,
    stepFixed,
    syncVisuals,
    reset,
  };
}
