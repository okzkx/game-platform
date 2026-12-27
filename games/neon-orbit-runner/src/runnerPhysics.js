/**
 * 《霓虹轨道冲刺 V2》L0 固定 1/120s 子步操控、砸地冲击波、擦身与 6 秒完全可逆过载物理核。
 * 零 DOM / 零 Three.js 依赖，支持 Node 离线回归验证。
 */

import {
  CRAFTS,
  CRAFT_BASE_HOVER,
  CRAFT_HALF_D,
  CRAFT_HALF_W,
  CRAFT_HEIGHT,
  COYOTE_TIME,
  ENTITY_KIND,
  GRAVITY,
  HITSTOP_COOLDOWN,
  HITSTOP_DURATION,
  HITSTOP_TIME_SCALE,
  JUMP_BUFFER_TIME,
  JUMP_VEL,
  LANES,
  MAGNET_DURATION,
  MAX_STEER_ROLL,
  OVERDRIVE_DURATION,
  OVERDRIVE_GRACE_INVULN,
  OVERDRIVE_RAMP_IN,
  OVERDRIVE_RAMP_OUT,
  OVERDRIVE_SPEED_MULT,
  RAMP_JUMP_VEL,
  SLAM_BREAK_AHEAD,
  SLAM_GRAVITY_MULT,
  SLAM_INIT_VEL,
  SLAM_WAVE_RADIUS,
} from './constants.js';

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** 根据 6 秒过载已运行时间计算归一化可逆包络 k_od ∈ [0, 1]（R5.4） */
export function computeOverdriveEnvelope(elapsed) {
  if (elapsed <= 0 || elapsed >= OVERDRIVE_DURATION) return 0;
  if (elapsed < OVERDRIVE_RAMP_IN) {
    return smoothstep(0, OVERDRIVE_RAMP_IN, elapsed);
  }
  if (elapsed > OVERDRIVE_DURATION - OVERDRIVE_RAMP_OUT) {
    return 1 - smoothstep(OVERDRIVE_DURATION - OVERDRIVE_RAMP_OUT, OVERDRIVE_DURATION, elapsed);
  }
  return 1;
}

/** 巡游无人机确定性正弦横移位置（与 waveDirector 可达性计算完全同源） */
export function evaluateDroneX(laneA, laneB, time, phase) {
  const xMid = (LANES[laneA] + LANES[laneB]) * 0.5;
  const amp = Math.abs(LANES[laneB] - LANES[laneA]) * 0.5;
  return xMid + amp * Math.sin(2.6 * time + phase);
}

/** 创建可复用玩家物理与局内状态对象（热循环零重新分配） */
export function createRunnerState(craftId = 'interceptor') {
  const state = {
    mode: 'hangar', // 'hangar' | 'playing' | 'gameover'
    craftId: CRAFTS[craftId] ? craftId : 'interceptor',
    targetLane: 1,
    x: LANES[1],
    vx: 0,
    steerRoll: 0,
    baseHover: CRAFT_BASE_HOVER,
    hoverY: 0,
    velY: 0,
    grounded: true,
    isSlamming: false,
    coyoteTimer: 0,
    jumpBufferTimer: 0,

    // 航速与里程（Float64 里程防百公里漂移）
    distance: 0,
    simTime: 0,
    baseSpeed: 38.0,
    speed: 38.0,
    speedNorm: 0.0,

    // 得分、连击、道具与 6 秒完全可逆过载
    score: 0,
    combo: 1,
    maxCombo: 1,
    comboTimer: 0,
    crystalsCollected: 0,
    nearMissCount: 0,
    smashedCount: 0,
    slamBreakCount: 0,

    shieldActive: false,
    magnetTimer: 0,
    graceInvulnTimer: 0,

    overdriveCharge: 0.4, // 开局起始 40% 能量，确保前 30 秒必体验一次高潮收放
    overdriveActive: false,
    overdriveElapsed: 0,
    overdriveMix: 0,

    // 轻顿帧与镜头震颤
    hitstopTimer: 0,
    hitstopCooldown: 0,
    shakeIntensity: 0,
    gameoverSlowTimer: 0,
  };
  return state;
}

/** 全状态零残留重置（新开局或从结算重开调用） */
export function resetRunnerState(state, craftId, mode = 'playing') {
  state.mode = mode;
  state.craftId = CRAFTS[craftId] ? craftId : state.craftId;
  state.targetLane = 1;
  state.x = LANES[1];
  state.vx = 0;
  state.steerRoll = 0;
  state.hoverY = 0;
  state.velY = 0;
  state.grounded = true;
  state.isSlamming = false;
  state.coyoteTimer = 0;
  state.jumpBufferTimer = 0;

  state.distance = 0;
  state.simTime = 0;
  state.baseSpeed = 38.0;
  state.speed = 38.0;
  state.speedNorm = 0.0;

  state.score = 0;
  state.combo = 1;
  state.maxCombo = 1;
  state.comboTimer = 0;
  state.crystalsCollected = 0;
  state.nearMissCount = 0;
  state.smashedCount = 0;
  state.slamBreakCount = 0;

  state.shieldActive = false;
  state.magnetTimer = 0;
  state.graceInvulnTimer = 0;

  state.overdriveCharge = 0.4;
  state.overdriveActive = false;
  state.overdriveElapsed = 0;
  state.overdriveMix = 0;

  state.hitstopTimer = 0;
  state.hitstopCooldown = 0;
  state.shakeIntensity = 0;
  state.gameoverSlowTimer = 0;
}

/** 创建每子步离散输入缓冲（在主循环由键盘/触控写入，子步消费后清零） */
export function createInputQueue() {
  return {
    laneDelta: 0,
    jumpPressed: false,
    slamPressed: false,
    overdrivePressed: false,
  };
}

/** 计算给定里程的常态巡航航速（m/s，随空域平滑爬升至 74 m/s 上限） */
export function computeBaseSpeed(distance) {
  const d = Math.max(0, distance);
  return Math.min(74.0, 38.0 + Math.sqrt(d) * 0.62 + d * 0.0042);
}

/**
 * 推进单个固定 1/120s 物理子步，并向复用数组 outEvents 推入离散视听事件。
 */
export function stepRunnerSubstep(state, input, pool, dt, outEvents) {
  const craft = CRAFTS[state.craftId] || CRAFTS.interceptor;

  // 结算缓震慢镜：停止障碍碰撞，仅衰减画面震颤
  if (state.mode === 'gameover') {
    state.gameoverSlowTimer = Math.max(0, state.gameoverSlowTimer - dt);
    state.shakeIntensity *= Math.exp(-dt * 6.5);
    state.speed *= Math.exp(-dt * 3.2);
    state.distance += state.speed * dt;
    state.overdriveMix = 0;
    state.overdriveActive = false;
    return;
  }

  // 28ms 极轻擦身顿帧（慢镜缩放 0.18x 而非冻死）
  let effDt = dt;
  if (state.hitstopTimer > 0) {
    state.hitstopTimer = Math.max(0, state.hitstopTimer - dt);
    effDt = dt * HITSTOP_TIME_SCALE;
  }
  if (state.hitstopCooldown > 0) {
    state.hitstopCooldown = Math.max(0, state.hitstopCooldown - dt);
  }
  state.shakeIntensity *= Math.exp(-dt * 9.5);
  state.simTime += effDt;

  // 消费玩家或开屏自动巡航输入
  if (state.mode === 'playing') {
    if (input.laneDelta !== 0) {
      const nextLane = Math.max(0, Math.min(2, state.targetLane + input.laneDelta));
      if (nextLane !== state.targetLane) {
        state.targetLane = nextLane;
        outEvents.push({ type: 'laneSwitch', lane: nextLane, dir: input.laneDelta });
      }
      input.laneDelta = 0;
    }

    if (input.jumpPressed) {
      state.jumpBufferTimer = JUMP_BUFFER_TIME;
      input.jumpPressed = false;
    }

    if (input.slamPressed) {
      input.slamPressed = false;
      if (!state.grounded && state.hoverY > 0.22 && !state.isSlamming) {
        state.isSlamming = true;
        state.velY = Math.min(state.velY, SLAM_INIT_VEL);
        outEvents.push({ type: 'slamStart' });
      }
    }

    if (input.overdrivePressed) {
      input.overdrivePressed = false;
      if (!state.overdriveActive && state.overdriveCharge >= 0.999) {
        state.overdriveActive = true;
        state.overdriveElapsed = 0;
        state.overdriveCharge = 0;
        state.shakeIntensity = Math.max(state.shakeIntensity, 0.32);
        outEvents.push({ type: 'overdriveStart' });
      }
    }
  } else if (state.mode === 'hangar') {
    // 开屏自动巡航：柔和穿梭三车道展示压弯与翼尖丝带
    const weavePhase = Math.floor(state.simTime / 2.8) % 4;
    state.targetLane = weavePhase === 0 ? 1 : (weavePhase === 1 ? 2 : (weavePhase === 2 ? 1 : 0));
    input.laneDelta = 0;
    input.jumpPressed = false;
    input.slamPressed = false;
    input.overdrivePressed = false;
  }

  // 更新 6 秒完全可逆过载包络（R5.4）
  if (state.overdriveActive) {
    state.overdriveElapsed += effDt;
    if (state.overdriveElapsed >= OVERDRIVE_DURATION) {
      state.overdriveActive = false;
      state.overdriveElapsed = 0;
      state.overdriveMix = 0;
      state.graceInvulnTimer = Math.max(state.graceInvulnTimer, OVERDRIVE_GRACE_INVULN);
      outEvents.push({ type: 'overdriveEnd' });
    } else {
      state.overdriveMix = computeOverdriveEnvelope(state.overdriveElapsed);
    }
  } else {
    state.overdriveMix = 0;
  }

  if (state.magnetTimer > 0) state.magnetTimer = Math.max(0, state.magnetTimer - effDt);
  if (state.graceInvulnTimer > 0) state.graceInvulnTimer = Math.max(0, state.graceInvulnTimer - effDt);
  if (state.comboTimer > 0) {
    state.comboTimer -= effDt;
    if (state.comboTimer <= 0) {
      state.combo = 1;
      state.comboTimer = 0;
    }
  }

  // 航速与里程推进
  state.baseSpeed = state.mode === 'hangar' ? 36.0 : computeBaseSpeed(state.distance);
  state.speed = state.baseSpeed * (1 + (OVERDRIVE_SPEED_MULT - 1) * state.overdriveMix);
  state.speedNorm = Math.max(0, Math.min(1, (state.speed - 36) / 56));
  const deltaDist = state.speed * effDt;
  state.distance += deltaDist;

  if (state.mode === 'playing') {
    const odMult = state.overdriveActive ? 2 : 1;
    state.score += deltaDist * 1.6 * state.combo * odMult;
  }

  // 无条件稳定的解析临界阻尼横向切道（0.14s 到位 + 28° 侧倾）
  const xTarget = LANES[state.targetLane];
  const omega = craft.steerOmega;
  const expTerm = Math.exp(-omega * effDt);
  const d0 = state.x - xTarget;
  const vTerm = state.vx + omega * d0;
  state.x = xTarget + (d0 + vTerm * effDt) * expTerm;
  state.vx = (state.vx - omega * vTerm * effDt) * expTerm;
  if (Math.abs(state.x - xTarget) < 1e-4 && Math.abs(state.vx) < 1e-3) {
    state.x = xTarget;
    state.vx = 0;
  }
  const steerRatio = Math.max(-1, Math.min(1, state.vx / 36.0));
  state.steerRoll = -steerRatio * MAX_STEER_ROLL;

  // 跳跃预缓存与 Coyote Time 判定
  if (state.grounded) {
    state.coyoteTimer = COYOTE_TIME;
  } else {
    state.coyoteTimer = Math.max(0, state.coyoteTimer - effDt);
  }
  if (state.jumpBufferTimer > 0) {
    state.jumpBufferTimer = Math.max(0, state.jumpBufferTimer - effDt);
    if (state.coyoteTimer > 0) {
      state.velY = JUMP_VEL;
      state.grounded = false;
      state.isSlamming = false;
      state.coyoteTimer = 0;
      state.jumpBufferTimer = 0;
      outEvents.push({ type: 'jump' });
    }
  }

  // 垂直跃升与重力砸地动力学（二阶精确抛物线积分，保证任意刷新率峰值 2.65m / 滞空 0.58s 零误差）
  if (!state.grounded || state.velY > 0) {
    const g = state.isSlamming ? GRAVITY * SLAM_GRAVITY_MULT : GRAVITY;
    state.hoverY += (state.velY - 0.5 * g * effDt) * effDt;
    state.velY -= g * effDt;
    if (state.hoverY <= 0) {
      state.hoverY = 0;
      state.velY = 0;
      state.grounded = true;
      if (state.isSlamming) {
        state.isSlamming = false;
        state.shakeIntensity = Math.max(state.shakeIntensity, 0.28);
        const broken = triggerSlamShockwave(state, pool, craft, outEvents);
        outEvents.push({ type: 'slamImpact', x: state.x, brokenCount: broken });
      }
    }
  }

  // 开屏巡航模式不做障碍碰撞结算
  if (state.mode !== 'playing' || !pool) return;

  // 更新动态实体（无人机横移、磁吸晶石牵引）与碰撞/擦身判定
  const craftBottom = state.baseHover + state.hoverY;
  const craftTop = craftBottom + CRAFT_HEIGHT;
  const nearGapLimit = craft.nearMissGap;

  for (let i = 0; i < pool.capacity; i++) {
    if (!pool.active[i]) continue;

    const kind = pool.kind[i];
    const z = state.distance - pool.anchorDist[i];

    // 越过车尾 16m 后自动回收槽位
    if (z > 16.0) {
      pool.active[i] = 0;
      continue;
    }

    // 巡游无人机正弦横移实时更新
    if (kind === ENTITY_KIND.DRONE) {
      pool.xLocal[i] = evaluateDroneX(pool.lane[i], pool.auxLaneB[i], state.simTime, pool.phase[i]);
    }

    // 磁吸激活时自动牵引前方晶石向梭艇聚拢
    if (kind === ENTITY_KIND.CRYSTAL && state.magnetTimer > 0 && z > -24 && z < 4) {
      const pull = 1 - Math.exp(-effDt * 12.5);
      pool.xLocal[i] += (state.x - pool.xLocal[i]) * pull;
      pool.yLocal[i] += (craftBottom + 0.35 - pool.yLocal[i]) * pull;
    }

    const halfD = pool.halfD[i];
    if (z < -(halfD + CRAFT_HALF_D + 0.65) || z > (halfD + CRAFT_HALF_D + 0.65)) {
      continue;
    }

    const dx = Math.abs(state.x - pool.xLocal[i]);
    const xGap = dx - (CRAFT_HALF_W + pool.halfW[i]);
    const zOverlap = Math.abs(z) < (CRAFT_HALF_D + halfD);

    // --- 收益拾取物（金晶石 / 护盾球 / 磁吸芯片）---
    if (kind === ENTITY_KIND.CRYSTAL || kind === ENTITY_KIND.SHIELD_ORB || kind === ENTITY_KIND.MAGNET_CHIP) {
      const pickupY = pool.yLocal[i];
      const yOverlap = craftTop + 0.35 >= pickupY - 0.55 && craftBottom - 0.25 <= pickupY + 0.55;
      if (zOverlap && xGap < 0.38 && yOverlap) {
        pool.active[i] = 0;
        if (kind === ENTITY_KIND.CRYSTAL) {
          state.crystalsCollected += 1;
          state.combo = Math.min(8, state.combo + 1);
          state.maxCombo = Math.max(state.maxCombo, state.combo);
          state.comboTimer = 4.2;
          const odMult = state.overdriveActive ? 2 : 1;
          const pts = 50 * state.combo * odMult;
          state.score += pts;
          if (!state.overdriveActive) {
            state.overdriveCharge = Math.min(1, state.overdriveCharge + 0.06 * craft.chargeMult);
          }
          outEvents.push({ type: 'collectCrystal', combo: state.combo, pts, x: pool.xLocal[i], y: pickupY, z });
        } else if (kind === ENTITY_KIND.SHIELD_ORB) {
          state.shieldActive = true;
          outEvents.push({ type: 'collectShield', x: pool.xLocal[i], y: pickupY, z });
        } else {
          state.magnetTimer = MAGNET_DURATION;
          outEvents.push({ type: 'collectMagnet', x: pool.xLocal[i], y: pickupY, z });
        }
      }
      continue;
    }

    // --- 断轨飞跃跳板（RAMP：单次触发锁 + 兼容提前起跳高度容差，防重复连发与误坠渊）---
    if (kind === ENTITY_KIND.RAMP) {
      if (!pool.nearMissDone[i] && zOverlap && xGap < 0.2 && state.hoverY < 2.8) {
        pool.nearMissDone[i] = 1;
        state.velY = Math.max(state.velY, RAMP_JUMP_VEL);
        state.grounded = false;
        state.isSlamming = false;
        state.coyoteTimer = 0;
        const pts = 100 * state.combo * (state.overdriveActive ? 2 : 1);
        state.score += pts;
        outEvents.push({ type: 'rampLaunch', x: state.x, z, pts });
      }
      continue;
    }

    // --- 断轨星渊判定段（GAP_HAZARD）：过载或高空飞跃安然通过，低贴轨则触发撞毁/破盾 ---
    if (kind === ENTITY_KIND.GAP_HAZARD) {
      if (Math.abs(z) < halfD - 1.2 && xGap < -0.15 && state.hoverY < 0.45) {
        if (state.overdriveActive || state.graceInvulnTimer > 0) {
          // 过载反重力悬浮直接掠过星渊
          continue;
        }
        if (state.shieldActive) {
          state.shieldActive = false;
          state.velY = JUMP_VEL * 1.12;
          state.grounded = false;
          state.graceInvulnTimer = 0.85;
          state.shakeIntensity = Math.max(state.shakeIntensity, 0.42);
          outEvents.push({ type: 'shieldBreak', x: state.x, y: craftBottom, z });
        } else {
          triggerGameOver(state, outEvents, pool.xLocal[i], craftBottom, z);
          return;
        }
      }
      continue;
    }

    // --- 4 类实体立体障碍（PILLAR / GATE / BEAM / DRONE）---
    const minY = pool.minY[i];
    const maxY = pool.maxY[i];
    const yOverlap = craftTop > minY + 0.06 && craftBottom < maxY - 0.06;

    if (zOverlap && xGap < -0.14 && yOverlap) {
      // 过载期间无敌，直接撞碎一切障碍并爆霓虹碎晶与 2× 加分！
      if (state.overdriveActive) {
        pool.active[i] = 0;
        state.smashedCount += 1;
        const pts = 220 * state.combo * 2;
        state.score += pts;
        state.shakeIntensity = Math.max(state.shakeIntensity, 0.24);
        outEvents.push({ type: 'overdriveSmash', kind, x: pool.xLocal[i], y: (minY + maxY) * 0.5, z, pts });
        continue;
      }

      if (state.graceInvulnTimer > 0) {
        continue;
      }

      // 护盾抵消一次致命撞击并震碎附近障碍
      if (state.shieldActive) {
        state.shieldActive = false;
        state.graceInvulnTimer = 0.85;
        state.shakeIntensity = Math.max(state.shakeIntensity, 0.46);
        clearHazardsAround(state.distance, pool, outEvents);
        outEvents.push({ type: 'shieldBreak', kind, x: pool.xLocal[i], y: (minY + maxY) * 0.5, z });
        continue;
      }

      triggerGameOver(state, outEvents, pool.xLocal[i], (minY + maxY) * 0.5, z);
      return;
    }

    // --- <0.65m（幻影 <0.85m）贴身擦越 Near-Miss 判定 ---
    if (!pool.nearMissDone[i] && Math.abs(z) < 1.55) {
      let triggered = false;
      let arcDirX = state.x >= pool.xLocal[i] ? -1 : 1;
      let arcDirY = 0.25;

      if (kind === ENTITY_KIND.BEAM) {
        // 贴轨从悬空激光横梁正下方钻过（顶部净距 1.65 - 1.04 = 0.61m < 0.65m）
        const roofGap = minY - craftTop;
        if (dx < pool.halfW[i] + CRAFT_HALF_W * 0.65 && roofGap >= 0 && roofGap <= nearGapLimit) {
          triggered = true;
          arcDirX = 0;
          arcDirY = 1.0;
        }
      } else if (kind === ENTITY_KIND.PILLAR || kind === ENTITY_KIND.DRONE) {
        // 侧翼高速贴身擦肩掠过
        if (yOverlap && xGap >= -0.14 && xGap <= nearGapLimit) {
          triggered = true;
        }
      }

      if (triggered) {
        pool.nearMissDone[i] = 1;
        state.nearMissCount += 1;
        const odMult = state.overdriveActive ? 2 : 1;
        const pts = 150 * state.combo * odMult;
        state.score += pts;
        state.combo = Math.min(8, state.combo + 1);
        state.maxCombo = Math.max(state.maxCombo, state.combo);
        state.comboTimer = 4.2;
        if (!state.overdriveActive) {
          state.overdriveCharge = Math.min(1, state.overdriveCharge + 0.18 * craft.chargeMult);
        }
        if (state.hitstopCooldown <= 0) {
          state.hitstopTimer = HITSTOP_DURATION;
          state.hitstopCooldown = HITSTOP_COOLDOWN;
        }
        state.shakeIntensity = Math.max(state.shakeIntensity, 0.14);
        outEvents.push({
          type: 'nearMiss',
          kind,
          pts,
          x: state.x,
          y: craftBottom + 0.35,
          z,
          arcDirX,
          arcDirY,
        });
      }
    }
  }
}

/** 空中砸地落地瞬间：震碎落点前方半径 3.2m 内激光矮栅并吸纳周边晶石 */
function triggerSlamShockwave(state, pool, craft, outEvents) {
  if (!pool) return 0;
  let broken = 0;
  for (let i = 0; i < pool.capacity; i++) {
    if (!pool.active[i]) continue;
    const kind = pool.kind[i];
    const z = state.distance - pool.anchorDist[i];
    if (z < -SLAM_BREAK_AHEAD || z > 2.4) continue;
    const dx = Math.abs(state.x - pool.xLocal[i]);

    if (kind === ENTITY_KIND.GATE && dx <= SLAM_WAVE_RADIUS) {
      pool.active[i] = 0;
      broken += 1;
      state.slamBreakCount += 1;
      const pts = 120 * state.combo * (state.overdriveActive ? 2 : 1);
      state.score += pts;
      if (!state.overdriveActive) {
        state.overdriveCharge = Math.min(1, state.overdriveCharge + 0.10 * craft.chargeMult);
      }
      outEvents.push({ type: 'slamBreak', x: pool.xLocal[i], y: 0.6, z, pts });
    } else if (kind === ENTITY_KIND.CRYSTAL && dx <= SLAM_WAVE_RADIUS + 0.8) {
      pool.active[i] = 0;
      state.crystalsCollected += 1;
      state.combo = Math.min(8, state.combo + 1);
      state.maxCombo = Math.max(state.maxCombo, state.combo);
      state.comboTimer = 4.2;
      const pts = 50 * state.combo * (state.overdriveActive ? 2 : 1);
      state.score += pts;
      if (!state.overdriveActive) {
        state.overdriveCharge = Math.min(1, state.overdriveCharge + 0.06 * craft.chargeMult);
      }
      outEvents.push({ type: 'collectCrystal', combo: state.combo, pts, x: pool.xLocal[i], y: pool.yLocal[i], z });
    }
  }
  return broken;
}

/** 破盾瞬间清空周边 14m 内的致命障碍 */
function clearHazardsAround(scrollDist, pool, outEvents) {
  for (let i = 0; i < pool.capacity; i++) {
    if (!pool.active[i]) continue;
    const kind = pool.kind[i];
    if (kind < ENTITY_KIND.PILLAR || kind > ENTITY_KIND.DRONE) continue;
    const z = scrollDist - pool.anchorDist[i];
    if (z >= -14.0 && z <= 4.0) {
      pool.active[i] = 0;
      outEvents.push({ type: 'overdriveSmash', kind, x: pool.xLocal[i], y: 1.2, z, pts: 0 });
    }
  }
}

function triggerGameOver(state, outEvents, x, y, z) {
  state.mode = 'gameover';
  state.gameoverSlowTimer = 0.6;
  state.shakeIntensity = 0.65;
  state.overdriveActive = false;
  state.overdriveMix = 0;
  outEvents.push({ type: 'crash', x, y, z });
}
