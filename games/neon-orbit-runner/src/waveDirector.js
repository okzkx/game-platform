/**
 * 《霓虹轨道冲刺 V2》L0 确定性波次编排器与定长 TypedArray 实体池：
 * - Mulberry32 可复现随机数，零热循环对象分配
 * - 三车道 3-bit 动作可行掩码（GROUND=1 / JUMP=2 / RAMP_AIR=4）与跨波次时间可达性校验
 * - 数学保证全部 5 类障碍（光柱/矮栅/悬空梁/巡游无人机/断轨跳板）100% 存在合法安全通路
 * - 导出 verifySolvabilityBatch(waveCount, seed) 供 Node 3000 波离线压测
 */

import { ENTITY_KIND, GRAVITY, LANES, RAMP_JUMP_VEL } from './constants.js';
import { computeBaseSpeed, evaluateDroneX } from './runnerPhysics.js';

const MASK_GROUND = 1;   // 贴轨直通
const MASK_JUMP = 2;     // 跃升越过
const MASK_RAMP_AIR = 4; // 跳板飞越星渊断轨

/** Mulberry32 确定性 32 位伪随机数生成器 */
function createPrng(seed) {
  let a = (seed >>> 0) || 0x13579bdf;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 创建定长 192 槽零 GC 实体对象池（里程 anchorDist 采用 Float64 防百公里漂移） */
export function createEntityPool(capacity = 192) {
  return {
    capacity,
    active: new Uint8Array(capacity),
    kind: new Uint8Array(capacity),
    lane: new Int8Array(capacity),
    nearMissDone: new Uint8Array(capacity),
    anchorDist: new Float64Array(capacity),
    xLocal: new Float32Array(capacity),
    yLocal: new Float32Array(capacity),
    halfW: new Float32Array(capacity),
    minY: new Float32Array(capacity),
    maxY: new Float32Array(capacity),
    halfD: new Float32Array(capacity),
    phase: new Float32Array(capacity),
    auxLaneB: new Int8Array(capacity),
  };
}

export function clearEntityPool(pool) {
  pool.active.fill(0);
  pool.nearMissDone.fill(0);
}

function allocSlot(pool) {
  for (let i = 0; i < pool.capacity; i++) {
    if (!pool.active[i]) return i;
  }
  return -1;
}

function spawnEntity(pool, kind, lane, anchorDist, extra = null) {
  const idx = allocSlot(pool);
  if (idx < 0) return -1;
  pool.active[idx] = 1;
  pool.kind[idx] = kind;
  pool.lane[idx] = lane;
  pool.nearMissDone[idx] = 0;
  pool.anchorDist[idx] = anchorDist;
  pool.xLocal[idx] = LANES[lane];
  pool.phase[idx] = extra?.phase ?? 0;
  pool.auxLaneB[idx] = extra?.auxLaneB ?? lane;

  switch (kind) {
    case ENTITY_KIND.PILLAR:
      pool.yLocal[idx] = 0;
      pool.halfW[idx] = 0.62;
      pool.minY[idx] = 0;
      pool.maxY[idx] = 4.4;
      pool.halfD[idx] = 0.62;
      break;
    case ENTITY_KIND.GATE:
      pool.yLocal[idx] = 0;
      pool.halfW[idx] = 1.05;
      pool.minY[idx] = 0;
      pool.maxY[idx] = 1.05;
      pool.halfD[idx] = 0.42;
      break;
    case ENTITY_KIND.BEAM:
      pool.yLocal[idx] = 1.65;
      pool.halfW[idx] = 1.12;
      pool.minY[idx] = 1.65;
      pool.maxY[idx] = 2.68;
      pool.halfD[idx] = 0.48;
      break;
    case ENTITY_KIND.DRONE:
      pool.yLocal[idx] = 1.15;
      pool.halfW[idx] = 0.72;
      pool.minY[idx] = 0.48;
      pool.maxY[idx] = 1.85;
      pool.halfD[idx] = 0.72;
      pool.xLocal[idx] = extra?.initX ?? LANES[lane];
      break;
    case ENTITY_KIND.RAMP:
      pool.yLocal[idx] = 0;
      pool.halfW[idx] = 1.05;
      pool.minY[idx] = 0;
      pool.maxY[idx] = 0.95;
      pool.halfD[idx] = 2.2;
      break;
    case ENTITY_KIND.GAP_HAZARD:
      pool.yLocal[idx] = 0;
      pool.halfW[idx] = 1.18;
      pool.minY[idx] = 0;
      pool.maxY[idx] = 0.5;
      pool.halfD[idx] = extra?.halfD ?? 9.5;
      break;
    case ENTITY_KIND.CRYSTAL:
      pool.yLocal[idx] = extra?.yLocal ?? 1.05;
      pool.halfW[idx] = 0.45;
      pool.minY[idx] = pool.yLocal[idx] - 0.5;
      pool.maxY[idx] = pool.yLocal[idx] + 0.5;
      pool.halfD[idx] = 0.55;
      break;
    case ENTITY_KIND.SHIELD_ORB:
    case ENTITY_KIND.MAGNET_CHIP:
      pool.yLocal[idx] = 1.15;
      pool.halfW[idx] = 0.55;
      pool.minY[idx] = 0.55;
      pool.maxY[idx] = 1.75;
      pool.halfD[idx] = 0.65;
      break;
    default:
      break;
  }
  return idx;
}

/** 评估上一波安全状态集到本波三车道掩码的可达安全状态集 */
function computeReachableStates(prevStates, laneMasks, deltaTime, prevWasRamp) {
  const out = [];
  const seen = new Uint8Array(12); // lane*4 + actionCode

  for (let p = 0; p < prevStates.length; p++) {
    const prev = prevStates[p];
    for (let lane = 0; lane < 3; lane++) {
      const laneDiff = Math.abs(lane - prev.lane);
      // 临界阻尼 0.14s 到位 + 反应余量：每跨 1 道需 0.20s，基础余量 0.08s
      const minMoveTime = laneDiff * 0.20 + 0.08;
      if (deltaTime < minMoveTime) continue;

      const mask = laneMasks[lane];
      if (mask & MASK_GROUND) {
        const key = lane * 4 + 0;
        if (!seen[key]) {
          seen[key] = 1;
          out.push({ lane, action: 'GROUND' });
        }
      }
      // 刚完成跳跃落点若间隔 < 0.66s 不强制二次连跳；跳板落地后已留 14m 缓冲
      if ((mask & MASK_JUMP) && (prev.action !== 'JUMP' || deltaTime >= 0.66) && !prevWasRamp) {
        const key = lane * 4 + 1;
        if (!seen[key]) {
          seen[key] = 1;
          out.push({ lane, action: 'JUMP' });
        }
      }
      if (mask & MASK_RAMP_AIR) {
        const key = lane * 4 + 2;
        if (!seen[key]) {
          seen[key] = 1;
          out.push({ lane, action: 'RAMP_AIR' });
        }
      }
    }
  }
  return out;
}

/** 计算给定三车道模板中无人机在到达时间窗内的保守占据掩码 */
function applyDroneMask(laneMasks, laneA, laneB, etaSec, phase) {
  let xMin = Infinity;
  let xMax = -Infinity;
  for (let k = -4; k <= 4; k++) {
    const t = etaSec + k * 0.06; // 覆盖 [eta - 0.24s, eta + 0.24s]
    const xd = evaluateDroneX(laneA, laneB, t, phase);
    if (xd < xMin) xMin = xd;
    if (xd > xMax) xMax = xd;
  }
  for (let lane = 0; lane < 3; lane++) {
    const lx = LANES[lane];
    if (lx >= xMin - 0.95 && lx <= xMax + 0.95) {
      laneMasks[lane] = 0;
    }
  }
}

export function createWaveDirector(seed = 20261227) {
  let rng = createPrng(seed);
  const director = {
    seed,
    waveIndex: 0,
    nextWaveDist: 56,
    estTimeSec: 0,
    lastWaveDist: 0,
    prevWasRamp: false,
    prevSafeStates: [
      { lane: 0, action: 'GROUND' },
      { lane: 1, action: 'GROUND' },
      { lane: 2, action: 'GROUND' },
    ],
    reset(newSeed = seed) {
      director.seed = newSeed;
      rng = createPrng(newSeed);
      director.waveIndex = 0;
      director.nextWaveDist = 56;
      director.estTimeSec = 0;
      director.lastWaveDist = 0;
      director.prevWasRamp = false;
      director.prevSafeStates = [
        { lane: 0, action: 'GROUND' },
        { lane: 1, action: 'GROUND' },
        { lane: 2, action: 'GROUND' },
      ];
    },
    nextRand: () => rng(),
  };
  return director;
}

/**
 * 编排并向定长实体池写入下一波障碍与道具，返回本波保解校验报告。
 */
export function spawnNextWave(director, pool, currentDist, currentSpeed, currentTimeSec = null) {
  const rng = director.nextRand;
  const waveDist = director.nextWaveDist;
  const speed = Math.max(36, currentSpeed || computeBaseSpeed(waveDist));
  const deltaDist = Math.max(24, waveDist - director.lastWaveDist);
  const deltaTime = deltaDist / speed;
  const etaSec = currentTimeSec !== null
    ? currentTimeSec + Math.max(0, waveDist - currentDist) / speed
    : director.estTimeSec + deltaTime;

  const zoneIdx = waveDist < 800 ? 0 : (waveDist < 1800 ? 1 : 2);
  const idx = director.waveIndex;

  // 三车道障碍占位数组：0=空, 1=PILLAR, 2=GATE, 3=BEAM, 5=RAMP
  const slots = [0, 0, 0];
  let isRampWave = false;
  let droneSpec = null;

  // 前 3 波固定教学节奏：保证开局 30 秒内经历晶石导流 + 贴身擦越光柱 + 矮栅跃升/砸地
  if (idx === 0) {
    slots[0] = ENTITY_KIND.PILLAR;
    slots[2] = ENTITY_KIND.PILLAR;
  } else if (idx === 1) {
    slots[1] = ENTITY_KIND.PILLAR;
    slots[0] = ENTITY_KIND.GATE;
  } else if (idx === 2) {
    slots[0] = ENTITY_KIND.BEAM;
    slots[1] = ENTITY_KIND.GATE;
    slots[2] = ENTITY_KIND.PILLAR;
  } else {
    const roll = rng();
    const allowRamp = idx >= 6 && !director.prevWasRamp;
    const allowDrone = idx >= 4;

    if (allowRamp && roll < 0.16) {
      // 断轨飞跃跳板波（选 1~2 道铺跳板，其余道为深渊断轨）
      isRampWave = true;
      const rampLane = director.prevSafeStates[Math.floor(rng() * director.prevSafeStates.length)].lane;
      slots[rampLane] = ENTITY_KIND.RAMP;
      if (rng() < 0.35) {
        const alt = (rampLane + 1 + Math.floor(rng() * 2)) % 3;
        slots[alt] = ENTITY_KIND.RAMP;
      }
    } else if (allowDrone && roll < 0.36) {
      // 巡游扫描无人机波（无人机在相邻两道间正弦横移，第三道放置矮栅/横梁/空道）
      const leftPair = rng() < 0.5;
      const laneA = leftPair ? 0 : 1;
      const laneB = laneA + 1;
      const freeLane = leftPair ? 2 : 0;
      const phase = rng() * Math.PI * 2;
      droneSpec = { laneA, laneB, phase };
      const freePick = rng();
      if (freePick < 0.35) slots[freeLane] = ENTITY_KIND.BEAM;
      else if (freePick < 0.65) slots[freeLane] = ENTITY_KIND.GATE;
    } else {
      // 经典组合立体波（光柱 / 矮栅 / 悬空梁混合，随空域提升复杂度）
      const hazardCount = zoneIdx === 0 ? (rng() < 0.55 ? 2 : 1) : (rng() < 0.32 ? 3 : 2);
      const laneOrder = [0, 1, 2];
      for (let i = 2; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = laneOrder[i];
        laneOrder[i] = laneOrder[j];
        laneOrder[j] = tmp;
      }
      for (let k = 0; k < hazardCount; k++) {
        const ln = laneOrder[k];
        const r = rng();
        if (r < 0.42) slots[ln] = ENTITY_KIND.PILLAR;
        else if (r < 0.72) slots[ln] = ENTITY_KIND.GATE;
        else slots[ln] = ENTITY_KIND.BEAM;
      }
    }
  }

  // 计算三车道动作可行掩码
  const buildMasks = () => {
    const m = [MASK_GROUND | MASK_JUMP, MASK_GROUND | MASK_JUMP, MASK_GROUND | MASK_JUMP];
    for (let lane = 0; lane < 3; lane++) {
      if (isRampWave) {
        m[lane] = slots[lane] === ENTITY_KIND.RAMP ? MASK_RAMP_AIR : 0;
      } else if (slots[lane] === ENTITY_KIND.PILLAR) {
        m[lane] = 0;
      } else if (slots[lane] === ENTITY_KIND.GATE) {
        m[lane] = MASK_JUMP;
      } else if (slots[lane] === ENTITY_KIND.BEAM) {
        m[lane] = MASK_GROUND;
      }
    }
    if (droneSpec) {
      applyDroneMask(m, droneSpec.laneA, droneSpec.laneB, etaSec, droneSpec.phase);
    }
    return m;
  };

  let laneMasks = buildMasks();
  let safeStates = computeReachableStates(director.prevSafeStates, laneMasks, deltaTime, director.prevWasRamp);

  // 100% 数学保底修复：若当前模板导致零可达安全状态，直接打通 prevSafeStates[0] 的直达车道
  if (safeStates.length === 0) {
    const anchorLane = director.prevSafeStates[0].lane;
    if (isRampWave) {
      slots[anchorLane] = ENTITY_KIND.RAMP;
    } else {
      slots[anchorLane] = 0;
      if (droneSpec && (droneSpec.laneA === anchorLane || droneSpec.laneB === anchorLane)) {
        droneSpec = null;
      }
    }
    laneMasks = buildMasks();
    safeStates = computeReachableStates(director.prevSafeStates, laneMasks, deltaTime, director.prevWasRamp);
  }

  // 向实体池写入障碍与收益晶石/道具（若传入 pool）
  if (pool) {
    if (isRampWave) {
      for (let lane = 0; lane < 3; lane++) {
        if (slots[lane] === ENTITY_KIND.RAMP) {
          spawnEntity(pool, ENTITY_KIND.RAMP, lane, waveDist);
          // 沿真实跳板抛物线铺设 5 颗空中弧形金晶石串
          const airTime = (2 * RAMP_JUMP_VEL) / GRAVITY;
          for (let c = 0; c < 5; c++) {
            const frac = 0.16 + c * 0.16;
            const tau = airTime * frac;
            const cy = 0.85 + RAMP_JUMP_VEL * tau - 0.5 * GRAVITY * tau * tau;
            const cDist = waveDist + 2.5 + speed * tau;
            spawnEntity(pool, ENTITY_KIND.CRYSTAL, lane, cDist, { yLocal: Math.max(1.2, cy), phase: c * 0.5 });
          }
        }
        // 三车道在跳板后方共享 19m 断轨星渊判定段（起跳后安然飞越）
        spawnEntity(pool, ENTITY_KIND.GAP_HAZARD, lane, waveDist + 13.5, { halfD: 9.2 });
      }
    } else {
      for (let lane = 0; lane < 3; lane++) {
        if (slots[lane] !== 0) {
          spawnEntity(pool, slots[lane], lane, waveDist);
        }
      }
      if (droneSpec) {
        const initX = evaluateDroneX(droneSpec.laneA, droneSpec.laneB, etaSec, droneSpec.phase);
        spawnEntity(pool, ENTITY_KIND.DRONE, droneSpec.laneA, waveDist, {
          auxLaneB: droneSpec.laneB,
          phase: droneSpec.phase,
          initX,
        });
      }

      // 沿安全路径铺设导流金晶石或护盾/磁吸道具
      const guide = safeStates[Math.floor(rng() * safeStates.length)];
      const pickupRoll = rng();
      if (idx >= 3 && idx % 7 === 3 && pickupRoll < 0.55) {
        spawnEntity(pool, ENTITY_KIND.SHIELD_ORB, guide.lane, waveDist - 5.5);
      } else if (idx >= 5 && idx % 8 === 5 && pickupRoll < 0.65) {
        spawnEntity(pool, ENTITY_KIND.MAGNET_CHIP, guide.lane, waveDist - 5.5);
      } else {
        const count = guide.action === 'JUMP' ? 3 : 4;
        for (let c = 0; c < count; c++) {
          const offset = (c - (count - 1) * 0.5) * 3.1;
          const cy = guide.action === 'JUMP' ? (1.1 + Math.sin(((c + 0.5) / count) * Math.PI) * 1.65) : 1.02;
          spawnEntity(pool, ENTITY_KIND.CRYSTAL, guide.lane, waveDist + offset, {
            yLocal: cy,
            phase: c * 0.45,
          });
        }
      }
    }
  }

  // 推进下一波间距（保证时间间隔 >= 0.52s；断轨波后强制留足 24m 飞跃 + 16m 落地缓冲）
  const baseSpacing = isRampWave
    ? Math.max(42.0, speed * 0.88 + 14.0)
    : Math.max(26.0, speed * (0.68 - Math.min(0.14, zoneIdx * 0.05)) + rng() * 6.5);

  director.lastWaveDist = waveDist;
  director.nextWaveDist = waveDist + baseSpacing;
  director.estTimeSec = etaSec;
  director.prevWasRamp = isRampWave;
  director.prevSafeStates = safeStates;
  director.waveIndex += 1;

  return {
    waveIndex: idx,
    waveDist,
    safeCount: safeStates.length,
    isRampWave,
  };
}

/** 填充前方可视距离（currentDist + 150m）内的全部波次 */
export function ensureWavesAhead(director, pool, currentDist, currentSpeed, currentTimeSec) {
  while (director.nextWaveDist < currentDist + 152) {
    spawnNextWave(director, pool, currentDist, currentSpeed, currentTimeSec);
  }
}

/** 离线纯逻辑大批量保解压测（供 16.2 / 16.4 Node 门禁校验） */
export function verifySolvabilityBatch(waveCount = 300, seed = 20261227) {
  const dir = createWaveDirector(seed);
  let minSafePaths = Infinity;
  let rampCount = 0;
  for (let i = 0; i < waveCount; i++) {
    const speed = computeBaseSpeed(dir.nextWaveDist);
    const res = spawnNextWave(dir, null, dir.lastWaveDist, speed, null);
    if (res.safeCount < minSafePaths) minSafePaths = res.safeCount;
    if (res.isRampWave) rampCount += 1;
    if (res.safeCount < 1) {
      return {
        ok: false,
        wavesChecked: i + 1,
        minSafePaths: 0,
        failureDetail: `Wave #${i} at ${res.waveDist.toFixed(1)}m has 0 safe paths`,
      };
    }
  }
  return {
    ok: true,
    wavesChecked: waveCount,
    minSafePaths,
    rampCount,
    finalDist: Math.round(dir.lastWaveDist),
  };
}
