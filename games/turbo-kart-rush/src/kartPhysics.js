/**
 * L2 固定子步（1/120s）街机卡丁车物理、火箭起步、三段漂移、跳台抛物线与防作弊计圈核
 * 职责边界：纯数据驱动物理推进器，不持有 DOM、WebAudio 或渲染器，离散反馈经定长事件队列上抛。
 */
import * as THREE from 'three';
import { clamp, expDampFactor, lerp, signedWrapDelta, wrap01 } from './mathSpline.js';
import { createTrackSample } from './trackBuilder.js';

export const FIXED_DT = 1 / 120; // 全项目统一固定物理子步长
export const WHEEL_RADIUS = 0.24; // 轮径 0.48，用于严格无滑滚动 wheelSpinAngle += (v * dt) / r
export const TOTAL_LAPS = 3;
export const KART_COUNT = 8;
const GRAVITY = 28.0;
const CHECKPOINTS = [0.0, 0.25, 0.5, 0.75];

/** 构造单辆赛车状态数据（全生命周期原地复用，零热循环分配） */
function createKartState(index) {
  return {
    index,
    id: index === 0 ? 'player' : `ai_${index}`,
    name: index === 0 ? '玩家' : `对手 ${index}`,
    archetypeIndex: index % 4,
    liveryVariant: index >= 4 ? 1 : 0,
    isPlayer: index === 0,
    stats: { topSpeed: 7, accel: 7, drift: 7, handling: 7 },
    pos: new THREE.Vector3(),
    forward: new THREE.Vector3(0, 0, 1),
    right: new THREE.Vector3(1, 0, 0),
    normal: new THREE.Vector3(0, 1, 0),
    headingQuat: new THREE.Quaternion(),
    s: 0,
    prevS: 0,
    lateralOffset: 0,
    forwardSpeed: 0,
    lateralVel: 0,
    verticalVel: 0,
    isAirborne: false,
    groundY: 0,
    trickTimer: 0,
    trickArmed: false,
    trickPerformed: false,
    yawOffset: 0,
    rollLean: 0,
    pitchLean: 0,
    suspBob: 0,
    landSquash: 0,
    steerInput: 0,
    throttleInput: 0,
    brakeInput: 0,
    driftHeld: false,
    prevDriftHeld: false,
    hopTimer: 0,
    hopHeight: 0,
    isDrifting: false,
    driftDir: 0,
    driftChargeSec: 0,
    driftTier: 0, // 0 无 | 1 蓝(0.8s) | 2 橙(1.8s) | 3 紫(3.2s)
    boostTimer: 0,
    boostPower: 0,
    boostKind: 'none', // 'none'|'rocket'|'mini'|'pad'|'mushroom'|'trick'|'slip'
    rocketState: 'none', // 'none'|'armed'|'fault'
    rocketOverRevSec: 0,
    stallTimer: 0,
    slipstreamTimer: 0,
    slipstreamActive: false,
    spinTimer: 0,
    spinAngle: 0,
    tumbleTimer: 0,
    starTimer: 0,
    starMix: 0,
    shrinkTimer: 0,
    visualScale: 1.0,
    heldItem: null,
    rouletteTimer: 0,
    roulettePreviewItem: null,
    wheelSpinAngle: 0,
    wheelSteerAngle: 0,
    surfaceKind: 'asphalt',
    inTunnel: false,
    nextCheckpoint: 1,
    completedLaps: 0,
    finished: false,
    finishOrder: 0,
    finishTimeMs: 0,
    bestLapMs: 0,
    currentLapStartMs: 0,
    raceProgress: -0.05,
    rank: index + 1,
    celebrateTimer: 0,
    rubberBandScale: 1.0,
  };
}

/** 创建 8 车固定子步物理引擎 */
export function createKartPhysics() {
  const karts = [];
  for (let i = 0; i < KART_COUNT; i++) karts.push(createKartState(i));

  // 预分配事件队列，避免每帧产生临时事件对象数组
  const events = [];
  const sample = createTrackSample();
  const tmpBasis = new THREE.Matrix4();
  const tmpUp = new THREE.Vector3();
  const tmpFwd = new THREE.Vector3();
  const tmpRight = new THREE.Vector3();
  const tmpBack = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const tmpEulerQuat = new THREE.Quaternion();
  const tmpAxisY = new THREE.Vector3(0, 1, 0);
  const tmpAxisZ = new THREE.Vector3(0, 0, 1);
  const tmpAxisX = new THREE.Vector3(1, 0, 0);
  const rankScratch = new Array(KART_COUNT);

  let raceElapsedMs = 0;
  let finishedCounter = 0;

  function pushEvent(type, kartIndex, value = 0) {
    if (events.length < 96) {
      events.push({ type, kartIndex, value });
    }
  }

  /** 将 8 辆车按 2×4 错位发车格摆放在起跑线后方（s ∈ [0.956, 0.990]），全状态彻底归零 */
  function resetGrid(trackWorld, rosterMeta) {
    raceElapsedMs = 0;
    finishedCounter = 0;
    events.length = 0;

    for (let i = 0; i < KART_COUNT; i++) {
      const k = karts[i];
      const meta = rosterMeta && rosterMeta[i];
      if (meta) {
        k.name = meta.name;
        k.archetypeIndex = meta.archetypeIndex;
        k.liveryVariant = meta.liveryVariant;
        k.stats = { ...meta.stats };
      }

      // 玩家安排在第 6 发车位，开局前方车阵层次丰富且具备强烈超车驱动力
      const gridSlot = i === 0 ? 5 : i <= 5 ? i - 1 : i;
      const row = Math.floor(gridSlot / 2);
      const col = gridSlot % 2 === 0 ? -1 : 1;
      const startS = wrap01(0.988 - row * 0.0095 - (col > 0 ? 0.0025 : 0));
      const startLat = col * 2.55;

      trackWorld.sampleFrameAtS(startS, sample.point, sample.tangent, sample.normal, sample.right);
      k.pos.copy(sample.point).addScaledVector(sample.right, startLat);
      k.pos.y = sample.point.y + startLat * sample.right.y;
      k.groundY = k.pos.y;
      k.forward.copy(sample.tangent);
      k.right.copy(sample.right);
      k.normal.copy(sample.normal);

      k.s = startS;
      k.prevS = startS;
      k.lateralOffset = startLat;
      k.forwardSpeed = 0;
      k.lateralVel = 0;
      k.verticalVel = 0;
      k.isAirborne = false;
      k.trickTimer = 0;
      k.trickArmed = false;
      k.trickPerformed = false;
      k.yawOffset = 0;
      k.rollLean = 0;
      k.pitchLean = 0;
      k.suspBob = 0;
      k.landSquash = 0;
      k.steerInput = 0;
      k.throttleInput = 0;
      k.brakeInput = 0;
      k.driftHeld = false;
      k.prevDriftHeld = false;
      k.hopTimer = 0;
      k.hopHeight = 0;
      k.isDrifting = false;
      k.driftDir = 0;
      k.driftChargeSec = 0;
      k.driftTier = 0;
      k.boostTimer = 0;
      k.boostPower = 0;
      k.boostKind = 'none';
      k.rocketState = 'none';
      k.rocketOverRevSec = 0;
      k.stallTimer = 0;
      k.slipstreamTimer = 0;
      k.slipstreamActive = false;
      k.spinTimer = 0;
      k.spinAngle = 0;
      k.tumbleTimer = 0;
      k.starTimer = 0;
      k.starMix = 0;
      k.shrinkTimer = 0;
      k.visualScale = 1.0;
      k.heldItem = null;
      k.rouletteTimer = 0;
      k.roulettePreviewItem = null;
      k.wheelSpinAngle = 0;
      k.wheelSteerAngle = 0;
      k.surfaceKind = 'asphalt';
      k.inTunnel = false;
      k.nextCheckpoint = 1;
      k.completedLaps = 0;
      k.finished = false;
      k.finishOrder = 0;
      k.finishTimeMs = 0;
      k.bestLapMs = 0;
      k.currentLapStartMs = 0;
      k.raceProgress = startS - 1.0;
      k.rank = gridSlot + 1;
      k.celebrateTimer = 0;
      k.rubberBandScale = 1.0;

      syncHeadingQuat(k);
    }
    updateRankings();
  }

  /** 将指定车辆精准摆放到任意样条进度（用于 R 键复位与验收机位摆位） */
  function placeKartAt(kartIndex, trackWorld, targetS, lateral = 0, speed = 0) {
    const k = karts[kartIndex];
    if (!k) return;
    const sn = wrap01(targetS);
    trackWorld.sampleFrameAtS(sn, sample.point, sample.tangent, sample.normal, sample.right);
    k.pos.copy(sample.point).addScaledVector(sample.right, lateral);
    k.pos.y = sample.point.y + lateral * sample.right.y;
    k.groundY = k.pos.y;
    k.s = sn;
    k.prevS = sn;
    k.lateralOffset = lateral;
    k.forward.copy(sample.tangent);
    k.right.copy(sample.right);
    k.normal.copy(sample.normal);
    k.forwardSpeed = speed;
    k.lateralVel = 0;
    k.verticalVel = 0;
    k.isAirborne = false;
    k.trickTimer = 0;
    k.trickArmed = false;
    k.trickPerformed = false;
    k.yawOffset = 0;
    k.spinTimer = 0;
    k.spinAngle = 0;
    k.tumbleTimer = 0;
    k.hopTimer = 0;
    k.hopHeight = 0;
    k.isDrifting = false;
    k.driftChargeSec = 0;
    k.driftTier = 0;
    syncHeadingQuat(k);
  }

  /** 触发玩家按 R 快速复位至当前赛道中心 */
  function triggerRespawn(kartIndex, trackWorld) {
    const k = karts[kartIndex];
    if (!k) return;
    placeKartAt(kartIndex, trackWorld, k.s, 0, Math.min(k.forwardSpeed, 14));
    pushEvent('respawn', kartIndex);
  }

  /** 倒计时期间评估火箭起步黄金窗口（2 熄灭 1.85s 到 1 亮起 2.45s）与过早死按失速 */
  function stepCountdown(dt, countdownT, playerThrottle) {
    const p = karts[0];
    p.throttleInput = playerThrottle ? 1 : 0;
    if (playerThrottle) {
      if (countdownT < 1.85) {
        p.rocketOverRevSec += dt;
        if (p.rocketOverRevSec > 0.72) {
          p.rocketState = 'fault';
        }
      } else if (countdownT >= 1.85 && countdownT <= 2.55 && p.rocketState !== 'fault') {
        p.rocketState = 'armed';
      }
    } else {
      // 松开油门可解除早期过热，准备踩黄金窗口
      p.rocketOverRevSec = Math.max(0, p.rocketOverRevSec - dt * 2.5);
      if (countdownT < 1.95 && p.rocketState === 'fault') {
        p.rocketState = 'none';
      }
    }
    p.suspBob = Math.sin(countdownT * 36) * (playerThrottle ? 0.03 : 0.012);
    p.wheelSpinAngle += playerThrottle ? dt * 16 : 0;
  }

  /** 发车 GO 瞬间结算玩家火箭起步或失速 */
  function triggerRaceLaunch() {
    const p = karts[0];
    if (p.rocketState === 'armed') {
      p.boostTimer = 1.15;
      p.boostPower = 0.38;
      p.boostKind = 'rocket';
      p.forwardSpeed = getBaseTopSpeed(p) * 1.18;
      pushEvent('rocket_start', 0, 1);
    } else if (p.rocketState === 'fault') {
      p.stallTimer = 1.0;
      p.forwardSpeed = 4.0;
      pushEvent('rocket_stall', 0, 1);
    }
  }

  /** 外部道具系统调用：施加加速、打滑、击飞、无敌星或闪电缩小 */
  function applyItemEffect(kartIndex, effectType, duration = 0) {
    const k = karts[kartIndex];
    if (!k) return false;

    if (effectType === 'mushroom') {
      k.boostTimer = Math.max(k.boostTimer, duration || 1.35);
      k.boostPower = Math.max(k.boostPower, 0.38);
      k.boostKind = 'mushroom';
      k.stallTimer = 0;
      pushEvent('boost_trigger', kartIndex, 4);
      return true;
    }

    if (effectType === 'star') {
      k.starTimer = duration || 6.0;
      k.shrinkTimer = 0; // 吃下无敌星立即平滑解缩
      k.spinTimer = 0;
      k.tumbleTimer = 0;
      k.stallTimer = 0;
      pushEvent('star_start', kartIndex, 1);
      return true;
    }

    // 无敌星期间免疫所有负面控制
    if (k.starTimer > 0) return false;

    if (effectType === 'banana') {
      k.spinTimer = 0.85;
      k.spinAngle = 0;
      k.forwardSpeed *= 0.35;
      k.isDrifting = false;
      k.driftChargeSec = 0;
      k.driftTier = 0;
      pushEvent('banana_hit', kartIndex, 1);
      return true;
    }

    if (effectType === 'shell_hit') {
      k.tumbleTimer = 0.95;
      k.spinTimer = 0.95;
      k.spinAngle = 0;
      k.forwardSpeed *= 0.28;
      k.verticalVel = 7.5;
      k.isAirborne = true;
      k.trickArmed = false;
      k.trickPerformed = false;
      k.isDrifting = false;
      k.driftChargeSec = 0;
      k.driftTier = 0;
      pushEvent('shell_hit', kartIndex, 1);
      return true;
    }

    if (effectType === 'lightning') {
      k.shrinkTimer = duration || 5.0;
      k.spinTimer = 0.5;
      k.spinAngle = 0;
      k.forwardSpeed *= 0.45;
      k.heldItem = null;
      k.rouletteTimer = 0;
      k.isDrifting = false;
      k.driftChargeSec = 0;
      k.driftTier = 0;
      pushEvent('lightning_hit', kartIndex, 1);
      return true;
    }

    return false;
  }

  function getBaseTopSpeed(k) {
    // 4 车型极速属性 5..10 映射至 44..54 u/s（表显约 158..195 KM/H）
    return 39.0 + k.stats.topSpeed * 1.5;
  }

  function syncHeadingQuat(k) {
    // 由路面法线 N 与前向 T 构造右手旋转矩阵，叠加漂移偏航、压弯侧倾、受击 720° 旋转与腾空特技
    tmpUp.copy(k.normal).normalize();
    tmpFwd.copy(k.forward).addScaledVector(tmpUp, -k.forward.dot(tmpUp)).normalize();
    tmpRight.crossVectors(tmpFwd, tmpUp).normalize();
    tmpBack.copy(tmpFwd).negate();
    tmpBasis.makeBasis(tmpRight, tmpUp, tmpBack);
    k.headingQuat.setFromRotationMatrix(tmpBasis);

    const visualYaw = k.yawOffset + k.spinAngle;
    if (Math.abs(visualYaw) > 1e-4) {
      tmpQuat.setFromAxisAngle(tmpAxisY, visualYaw);
      k.headingQuat.multiply(tmpQuat);
    }
    if (Math.abs(k.rollLean) > 1e-4) {
      tmpQuat.setFromAxisAngle(tmpAxisZ, k.rollLean);
      k.headingQuat.multiply(tmpQuat);
    }
    const pitchTotal = k.pitchLean + (k.trickTimer > 0 ? (1 - k.trickTimer / 0.55) * Math.PI * 2 : 0);
    if (Math.abs(pitchTotal) > 1e-4) {
      tmpEulerQuat.setFromAxisAngle(tmpAxisX, pitchTotal);
      k.headingQuat.multiply(tmpEulerQuat);
    }
  }

  /** 更新 1st–8th 实时排名（含起跑格负偏置与已完赛顺序锁定） */
  function updateRankings() {
    for (let i = 0; i < KART_COUNT; i++) {
      const k = karts[i];
      if (k.finished) {
        k.raceProgress = 1000 - k.finishOrder;
      } else {
        let effS = k.s;
        if (k.nextCheckpoint === 1 && k.s > 0.78) {
          // 涵盖全部圈数：起跑线后方退线不跳变虚增进度
          effS = k.s - 1.0;
        } else {
          const cap = k.nextCheckpoint === 0 ? 1.0 : CHECKPOINTS[k.nextCheckpoint] + 0.04;
          if (effS > cap) effS = Math.max(0, cap - 0.02);
        }
        k.raceProgress = k.completedLaps + effS;
      }
      rankScratch[i] = k;
    }
    rankScratch.sort((a, b) => b.raceProgress - a.raceProgress);
    for (let r = 0; r < KART_COUNT; r++) {
      const k = rankScratch[r];
      const newRank = r + 1;
      if (k.isPlayer && newRank !== k.rank) {
        pushEvent('rank_change', 0, newRank);
      }
      k.rank = newRank;
    }
  }

  /** 执行单个固定子步 dt（固定 1/120s） */
  function stepFixed(dt, trackWorld, inputsByKart, raceRunning = true) {
    if (raceRunning) {
      raceElapsedMs += dt * 1000;
    }

    const activeTrack = trackWorld.getActiveTrack();
    const totalLength = activeTrack.frames.totalLength;

    for (let i = 0; i < KART_COUNT; i++) {
      const k = karts[i];
      const inp = inputsByKart[i];
      k.steerInput = clamp(inp.steer || 0, -1, 1);
      k.throttleInput = clamp(inp.throttle || 0, 0, 1);
      k.brakeInput = clamp(inp.brake || 0, 0, 1);
      k.prevDriftHeld = k.driftHeld;
      k.driftHeld = Boolean(inp.drift);

      // 1. 平滑可逆状态衰减（无敌星 6s / 闪电缩小 5s / 打滑 / 加速 / 失速）
      if (k.starTimer > 0) {
        k.starTimer = Math.max(0, k.starTimer - dt);
        const fadeOut = k.starTimer < 0.45 ? k.starTimer / 0.45 : 1.0;
        k.starMix = lerp(k.starMix, fadeOut, expDampFactor(14, dt));
      } else {
        k.starMix = lerp(k.starMix, 0.0, expDampFactor(12, dt));
        if (k.starMix < 0.004) k.starMix = 0;
      }

      if (k.shrinkTimer > 0) {
        k.shrinkTimer = Math.max(0, k.shrinkTimer - dt);
        k.visualScale = lerp(k.visualScale, 0.5, expDampFactor(12, dt));
      } else {
        const prevScale = k.visualScale;
        k.visualScale = lerp(k.visualScale, 1.0, expDampFactor(10, dt));
        if (prevScale < 0.92 && k.visualScale >= 0.92) {
          pushEvent('shrink_end', i);
        }
        if (Math.abs(1.0 - k.visualScale) < 0.003) k.visualScale = 1.0;
      }

      if (k.boostTimer > 0) {
        k.boostTimer = Math.max(0, k.boostTimer - dt);
        if (k.boostTimer === 0) {
          k.boostPower = 0;
          k.boostKind = 'none';
        }
      }
      if (k.stallTimer > 0) k.stallTimer = Math.max(0, k.stallTimer - dt);
      if (k.tumbleTimer > 0) k.tumbleTimer = Math.max(0, k.tumbleTimer - dt);
      if (k.trickTimer > 0) k.trickTimer = Math.max(0, k.trickTimer - dt);
      if (k.landSquash > 0) k.landSquash = Math.max(0, k.landSquash - dt * 8.0);
      if (k.celebrateTimer > 0) k.celebrateTimer = Math.max(0, k.celebrateTimer - dt);

      // 受击原地 720° 旋转打滑
      if (k.spinTimer > 0) {
        k.spinTimer = Math.max(0, k.spinTimer - dt);
        k.spinAngle += dt * (Math.PI * 4.0 / 0.85);
        if (k.spinTimer === 0) k.spinAngle = 0;
      }

      // 2. 投影到当前立体样条（时序窗口防双层立交错层）
      trackWorld.projectToTrack(k.pos, k.s, sample, 0.055);
      k.surfaceKind = sample.surfaceKind;
      k.inTunnel = sample.inTunnel;

      // 3. 彩虹加速带自动触发加速
      if (sample.surfaceKind === 'boost_pad' && !k.isAirborne && k.boostTimer < 0.7) {
        k.boostTimer = 0.95;
        k.boostPower = Math.max(k.boostPower, 0.34);
        k.boostKind = 'pad';
        pushEvent('boost_pad', i);
      }

      // 4. 0.18s 小跳与三段 Mini-Turbo 漂移状态机
      const justPressedDrift = k.driftHeld && !k.prevDriftHeld;
      const baseTop = getBaseTopSpeed(k);

      if (justPressedDrift && k.isAirborne && k.trickArmed && k.trickTimer <= 0) {
        // 跳台腾空期间按跳键触发 360° 滞空特技翻滚
        k.trickTimer = 0.55;
        k.trickArmed = false;
        k.trickPerformed = true;
        pushEvent('air_trick', i);
      }

      if (justPressedDrift && !k.isAirborne && k.hopTimer <= 0 && k.spinTimer <= 0) {
        k.hopTimer = 0.18;
        pushEvent('hop', i);
      }

      if (k.hopTimer > 0) {
        k.hopTimer = Math.max(0, k.hopTimer - dt);
        const hopFrac = 1.0 - k.hopTimer / 0.18;
        k.hopHeight = Math.sin(hopFrac * Math.PI) * 0.38;
        if (k.hopTimer === 0) {
          k.hopHeight = 0;
          if (k.driftHeld && k.forwardSpeed > baseTop * 0.42 && Math.abs(k.steerInput) > 0.14) {
            k.isDrifting = true;
            k.driftDir = k.steerInput > 0 ? 1 : -1;
            k.driftChargeSec = 0;
            k.driftTier = 0;
          }
        }
      }

      if (k.isDrifting) {
        const dropDrift = !k.driftHeld || k.forwardSpeed < baseTop * 0.32 || k.spinTimer > 0;
        if (dropDrift) {
          // 松手释放三段 Mini-Turbo 冲刺
          if (k.driftTier === 1) {
            k.boostTimer = Math.max(k.boostTimer, 0.6);
            k.boostPower = Math.max(k.boostPower, 0.24);
            k.boostKind = 'mini';
            pushEvent('boost_trigger', i, 1);
          } else if (k.driftTier === 2) {
            k.boostTimer = Math.max(k.boostTimer, 1.1);
            k.boostPower = Math.max(k.boostPower, 0.32);
            k.boostKind = 'mini';
            pushEvent('boost_trigger', i, 2);
          } else if (k.driftTier === 3) {
            k.boostTimer = Math.max(k.boostTimer, 1.7);
            k.boostPower = Math.max(k.boostPower, 0.42);
            k.boostKind = 'mini';
            pushEvent('boost_trigger', i, 3);
          }
          k.isDrifting = false;
          k.driftDir = 0;
          k.driftChargeSec = 0;
          k.driftTier = 0;
        } else {
          // 同向收紧弯弧加速蓄力，反向外推温和保持漂移不断档
          const sameSign = k.steerInput * k.driftDir > 0.15;
          const oppSign = k.steerInput * k.driftDir < -0.15;
          const driftStatScale = 0.88 + k.stats.drift * 0.028;
          const chargeRate = (sameSign ? 1.24 : oppSign ? 0.85 : 1.0) * driftStatScale;
          k.driftChargeSec += dt * chargeRate;

          let nextTier = 0;
          if (k.driftChargeSec >= 3.2) nextTier = 3;
          else if (k.driftChargeSec >= 1.8) nextTier = 2;
          else if (k.driftChargeSec >= 0.8) nextTier = 1;

          if (nextTier > k.driftTier) {
            k.driftTier = nextTier;
            pushEvent('drift_tier', i, nextTier);
          }
        }
      }

      // 5. 极速、加速度与离道摩擦（蘑菇/无敌星/紫火冲刺完全豁免沙滩近道减速）
      const exemptOffroad =
        k.starTimer > 0 || k.boostKind === 'mushroom' || (k.boostKind === 'mini' && k.boostPower >= 0.4);
      const surfaceMult =
        !exemptOffroad && sample.surfaceKind === 'offroad_sand'
          ? 0.56
          : !exemptOffroad && sample.surfaceKind === 'curb'
            ? 0.96
            : 1.0;

      const starMult = k.starTimer > 0 ? 1.28 : 1.0;
      const shrinkMult = k.shrinkTimer > 0 ? 0.68 : 1.0;
      const stallMult = k.stallTimer > 0 ? 0.22 : 1.0;
      const boostMult = 1.0 + k.boostPower;
      const aiBand = k.isPlayer ? 1.0 : k.rubberBandScale;
      const effectiveTop = baseTop * surfaceMult * starMult * shrinkMult * stallMult * boostMult * aiBand;

      const accelRate = (16.0 + k.stats.accel * 1.45) * (k.boostTimer > 0 ? 1.75 : 1.0) * shrinkMult;
      const controlled = k.spinTimer <= 0 && k.tumbleTimer <= 0;

      if (controlled) {
        if (k.throttleInput > 0.02 || k.boostTimer > 0) {
          const targetSpd = effectiveTop * Math.max(k.throttleInput, k.boostTimer > 0 ? 1 : 0);
          if (k.forwardSpeed < targetSpd) {
            k.forwardSpeed = Math.min(targetSpd, k.forwardSpeed + accelRate * dt);
          } else {
            k.forwardSpeed = lerp(k.forwardSpeed, targetSpd, expDampFactor(3.4, dt));
          }
        } else if (k.brakeInput > 0.02) {
          k.forwardSpeed = Math.max(-12.0, k.forwardSpeed - 34.0 * k.brakeInput * dt);
        } else {
          k.forwardSpeed = lerp(k.forwardSpeed, 0, expDampFactor(1.4, dt));
        }
      } else {
        k.forwardSpeed = lerp(k.forwardSpeed, 0, expDampFactor(2.4, dt));
      }

      // 6. 横向转向、漂移弧线与压弯姿态
      const handlingScale = 0.85 + k.stats.handling * 0.032;
      const speedFactor = clamp(Math.abs(k.forwardSpeed) / 24.0, 0.22, 1.0);
      let desiredLatVel = 0;
      let targetYawVisual = 0;

      if (controlled) {
        if (k.isDrifting) {
          const sameSign = k.steerInput * k.driftDir > 0.15;
          const oppSign = k.steerInput * k.driftDir < -0.15;
          const steerMag = sameSign ? 1.28 : oppSign ? 0.08 : 0.65;
          desiredLatVel = k.driftDir * 14.2 * steerMag * handlingScale * speedFactor;
          targetYawVisual = -k.driftDir * (sameSign ? 0.35 : oppSign ? 0.22 : 0.28);
        } else {
          desiredLatVel = k.steerInput * 13.8 * handlingScale * speedFactor;
          targetYawVisual = -k.steerInput * 0.11 * speedFactor;
        }
      }

      // 赛道弯曲离心漂移微补偿，使入弯更符合直观压弯手感
      const centrifugal = -sample.curvature * k.forwardSpeed * k.forwardSpeed * 0.011;
      const latTarget = desiredLatVel + centrifugal;
      k.lateralVel = lerp(k.lateralVel, latTarget, expDampFactor(k.isDrifting ? 7.5 : 10.5, dt));
      k.yawOffset = lerp(k.yawOffset, targetYawVisual, expDampFactor(9.5, dt));

      const targetRoll = k.isDrifting
        ? -k.driftDir * 0.12
        : -k.steerInput * 0.065 * speedFactor;
      k.rollLean = lerp(k.rollLean, targetRoll, expDampFactor(10.0, dt));

      const targetPitch = k.boostTimer > 0 ? -0.045 : k.brakeInput > 0.2 ? 0.035 : 0.0;
      k.pitchLean = lerp(k.pitchLean, targetPitch, expDampFactor(9.0, dt));

      // 7. 引入曲线弧长度量因子 (1 - κ·d)，切内弯与抄内侧沙滩近道可真实缩短单圈路径
      k.prevS = k.s;
      const arcMetric = clamp(1 - sample.curvature * k.lateralOffset, 0.62, 1.38);
      k.s = wrap01(k.s + (k.forwardSpeed * dt) / (totalLength * arcMetric));
      k.lateralOffset += k.lateralVel * dt;

      const kartHalfW = 0.92 * k.visualScale;
      const minLat = sample.leftWallOffset + kartHalfW;
      const maxLat = sample.rightWallOffset - kartHalfW;
      if (k.lateralOffset < minLat) {
        k.lateralOffset = minLat;
        if (k.lateralVel < -2.2) {
          k.lateralVel = -k.lateralVel * 0.45;
          k.forwardSpeed *= 0.88;
          pushEvent('wall_bump', i);
        } else {
          k.lateralVel = Math.max(0, k.lateralVel);
        }
      } else if (k.lateralOffset > maxLat) {
        k.lateralOffset = maxLat;
        if (k.lateralVel > 2.2) {
          k.lateralVel = -k.lateralVel * 0.45;
          k.forwardSpeed *= 0.88;
          pushEvent('wall_bump', i);
        } else {
          k.lateralVel = Math.min(0, k.lateralVel);
        }
      }

      // 8. 依据新 (s, lateralOffset) 计算世界坐标与跳台抛物线落地
      trackWorld.sampleFrameAtS(k.s, sample.point, sample.tangent, sample.normal, sample.right);
      k.forward.copy(sample.tangent);
      k.right.copy(sample.right);
      k.normal.copy(sample.normal);

      // 临时查询新位置精确地面高度（含跳台斜坡与侧倾抬升）
      const worldX = sample.point.x + sample.right.x * k.lateralOffset;
      const worldZ = sample.point.z + sample.right.z * k.lateralOffset;
      k.pos.x = worldX;
      k.pos.z = worldZ;
      trackWorld.projectToTrack(k.pos, k.s, sample, 0.025);
      k.groundY = sample.groundY;

      if (!k.isAirborne) {
        k.pos.y = sample.groundY + k.hopHeight;
        if (sample.surfaceKind === 'ramp_lip' && k.forwardSpeed > 24.0) {
          k.isAirborne = true;
          k.verticalVel = sample.rampLaunchVy * clamp(k.forwardSpeed / 44.0, 0.72, 1.25);
          k.trickArmed = true;
          k.trickPerformed = false;
          k.isDrifting = false;
          k.driftChargeSec = 0;
          k.driftTier = 0;
          pushEvent('ramp_launch', i);
        }
      } else {
        k.verticalVel -= GRAVITY * dt;
        k.pos.y += k.verticalVel * dt;
        // 腾空初段抬头仰角，呈现清晰起跳飞跃姿态
        k.pitchLean = clamp(-k.verticalVel * 0.018, -0.24, 0.16);
        if (k.pos.y <= sample.groundY) {
          k.pos.y = sample.groundY;
          k.verticalVel = 0;
          k.isAirborne = false;
          k.landSquash = 1.0;
          if (k.trickPerformed && k.spinTimer <= 0 && k.tumbleTimer <= 0) {
            // 仅真正完成跳台特技且非受击摔落时，平稳落地奖励 0.75s 冲刺
            k.boostTimer = Math.max(k.boostTimer, 0.75);
            k.boostPower = Math.max(k.boostPower, 0.30);
            k.boostKind = 'trick';
            pushEvent('trick_land', i);
          } else {
            pushEvent('land', i);
          }
          k.trickArmed = false;
          k.trickPerformed = false;
        }
      }

      // 9. 四轮无滑滚动（wheelAngle += v * dt / r）与前轮独立转向角
      k.wheelSpinAngle += (k.forwardSpeed * dt) / WHEEL_RADIUS;
      const targetSteerRad = k.isDrifting
        ? clamp(k.driftDir * 0.34 + k.steerInput * 0.14, -0.48, 0.48)
        : k.steerInput * 0.46;
      k.wheelSteerAngle = lerp(k.wheelSteerAngle, targetSteerRad, expDampFactor(16, dt));
      k.suspBob = k.isAirborne ? 0 : Math.sin(raceElapsedMs * 0.056 + i * 1.3) * 0.024 * speedFactor;

      // 10. 4 检查点严格有序防作弊计圈
      if (raceRunning && !k.finished) {
        const ds = signedWrapDelta(k.prevS, k.s);
        if (ds > 0) {
          const targetCp = CHECKPOINTS[k.nextCheckpoint];
          const crossed =
            k.nextCheckpoint === 0
              ? k.prevS > 0.84 && k.s < 0.16
              : k.prevS < targetCp && k.s >= targetCp;

          if (crossed) {
            if (k.nextCheckpoint === 0) {
              k.completedLaps += 1;
              k.nextCheckpoint = 1;
              const lapMs = raceElapsedMs - k.currentLapStartMs;
              k.currentLapStartMs = raceElapsedMs;
              if (lapMs > 5000 && (k.bestLapMs === 0 || lapMs < k.bestLapMs)) {
                k.bestLapMs = lapMs;
              }
              if (k.completedLaps >= TOTAL_LAPS) {
                k.finished = true;
                finishedCounter += 1;
                k.finishOrder = finishedCounter;
                k.finishTimeMs = raceElapsedMs;
                k.celebrateTimer = 6.0;
                pushEvent('finish', i, k.finishOrder);
              } else {
                pushEvent('lap', i, k.completedLaps + 1);
              }
            } else {
              k.nextCheckpoint = (k.nextCheckpoint + 1) % 4;
            }
          }
        }
      }

      syncHeadingQuat(k);
    }

    // 11. 车车弹性分离、无敌星撞飞与尾流吸力（≥1.5s 触发自动超车加速）
    for (let i = 0; i < KART_COUNT; i++) {
      const a = karts[i];
      let draftFound = false;

      for (let j = 0; j < KART_COUNT; j++) {
        if (i === j) continue;
        const b = karts[j];
        const dsAhead = signedWrapDelta(a.s, b.s);
        const dLat = Math.abs(a.lateralOffset - b.lateralOffset);

        // 紧跟前车车尾触发尾流吸力
        if (dsAhead > 0.004 && dsAhead < 0.032 && dLat < 2.2 && a.forwardSpeed > 24 && !a.isAirborne) {
          draftFound = true;
        }

        // 近距车体碰撞分离（仅处理 j > i 避免重复）
        if (j > i) {
          const distSq = a.pos.distanceToSquared(b.pos);
          const minDist = 1.65 * (a.visualScale + b.visualScale) * 0.5;
          if (distSq < minDist * minDist && distSq > 1e-6) {
            // 无敌星撞飞对手（保护正在翻滚中的目标不被 120Hz 子步重复命中）
            if (a.starTimer > 0 && b.starTimer <= 0 && b.tumbleTimer <= 0) {
              applyItemEffect(j, 'shell_hit');
            } else if (b.starTimer > 0 && a.starTimer <= 0 && a.tumbleTimer <= 0) {
              applyItemEffect(i, 'shell_hit');
            } else {
              const pushSign = a.lateralOffset <= b.lateralOffset ? -1 : 1;
              a.lateralOffset += pushSign * 0.16;
              b.lateralOffset -= pushSign * 0.16;
              a.lateralVel += pushSign * 3.5;
              b.lateralVel -= pushSign * 3.5;
            }
          }
        }
      }

      if (draftFound && a.spinTimer <= 0) {
        a.slipstreamTimer += dt;
        a.slipstreamActive = a.slipstreamTimer > 0.35;
        if (a.slipstreamTimer >= 1.5) {
          a.slipstreamTimer = 0;
          a.slipstreamActive = false;
          a.boostTimer = Math.max(a.boostTimer, 1.25);
          a.boostPower = Math.max(a.boostPower, 0.26);
          a.boostKind = 'slip';
          pushEvent('slipstream_boost', i);
        }
      } else {
        a.slipstreamTimer = Math.max(0, a.slipstreamTimer - dt * 2.2);
        a.slipstreamActive = a.slipstreamTimer > 0.35;
      }
    }

    updateRankings();
  }

  function drainEvents(handler) {
    for (let i = 0; i < events.length; i++) {
      handler(events[i]);
    }
    events.length = 0;
  }

  return {
    karts,
    getRaceElapsedMs: () => raceElapsedMs,
    resetGrid,
    placeKartAt,
    triggerRespawn,
    stepCountdown,
    triggerRaceLaunch,
    applyItemEffect,
    stepFixed,
    drainEvents,
  };
}
