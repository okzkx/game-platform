/**
 * L3 海岸骑行运动学、无滑动滚轮、棘轮停驻 2 点钟发力位、可逆左倾 9° 红绿灯状态机与海岸事件导演
 * 职责边界：纯状态机与固定子步逻辑，通过只读状态快照与定长事件队列驱动渲染、音频与 HUD，热循环零 GC。
 */
import {
  BIKE_DIMS,
  clamp,
  expDamp,
  lerp,
  moveTowards,
  smootherstep01,
} from './mathKinematics.js';

const LANE_LIMIT = 1.15;
const CRUISE_SPEED = 5.4; // 默认舒适巡航速度 ~19.4 km/h
const MAX_SPEED = 9.5; // 全力冲刺速度 ~34.2 km/h
const RIGHT_POWER_CRANK_ANGLE = Math.PI / 3; // 2 点钟发力位（60°）

/** 将角度归一化到 (-π, π] 区间求最短角差 */
function shortestAngleDelta(from, to) {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d <= -Math.PI) d += Math.PI * 2;
  return d;
}

/** 创建骑行与海岸事件核心状态机 */
export function createGameplayDirector() {
  const state = {
    elapsed: 0,
    worldDist: 0,
    speed: CRUISE_SPEED,
    speedKmh: CRUISE_SPEED * 3.6,
    laneX: 0,
    laneVel: 0,
    yawY: 0,
    rollZ: 0,
    steerAngle: 0,
    wheelAngle: 0,
    crankAngle: 0,
    freewheelOffset: 0,
    freewheelTickAccum: 0,
    pedalingActive: true,
    brakingActive: false,

    // 红绿灯左倾 +9° 单脚撑地可逆状态机（stopProgress ∈ [0, 1]，stopBlend = smootherstep01）
    stopProgress: 0,
    stopBlend: 0,
    isStopped: false,

    // 动作、喉囊、接鱼与事件反馈
    beakOpen: 0,
    beakHoldTimer: 0,
    bellRingTimer: 0,
    pouchFishCount: 0,
    pouchFishGolden: [false, false, false],
    gulpTimer: 0,
    gulpPhase: 0,
    basketFishCount: 0,
    crossWindX: 0,
    slowMoTimer: 0,
    lookAtFishYaw: 0,
    lookAtFishPitch: 0,

    // 得分、连击与统计
    score: 0,
    combo: 0,
    comboTimer: 0,
    totalFishCaught: 0,
    politeStops: 0,
    autopilot: true,

    // 海岸生态与红绿灯路口定长实体池
    crosswalk: {
      nextS: 72,
      phase: 'green', // 'green' | 'yellow' | 'red'
      phaseTimer: 0,
      redDuration: 4.8,
      resolved: false,
      politeAwarded: false,
      violationTriggered: false,
      copWhistleTimer: 0,
      crossersProgress: 0,
    },
    fishPool: [],
    ballPool: [],
    seagullPool: [],
    confettiBurstTimer: 0,
  };

  // 初始化定长动态事件池（零 GC 复用）
  for (let i = 0; i < 10; i++) {
    state.fishPool.push({
      active: false,
      golden: false,
      s: 0,
      x: 0,
      y: -1.2,
      vx: 0,
      vy: 0,
      vz: 0,
      age: 0,
      caught: false,
    });
  }
  for (let i = 0; i < 4; i++) {
    state.ballPool.push({
      active: false,
      s: 0,
      x: 0,
      y: 0.36,
      vx: 0,
      spin: 0,
      hitCooldown: 0,
    });
  }
  for (let i = 0; i < 6; i++) {
    state.seagullPool.push({
      s: 16 + i * 20,
      x: -2.02,
      y: 1.05,
      startled: false,
      flyTimer: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      flapPhase: i * 1.1,
    });
  }

  const events = [];
  let nextFishSpawnDist = 18;
  let nextBallSpawnDist = 42;
  let gustPhase = 0;

  function pushEvent(type, payload = null) {
    if (events.length < 40) events.push({ type, payload });
  }

  /** 完全重置本局里程、得分、喉囊、鱼篓与事件池（零残留） */
  function resetRun(keepAutopilot = true) {
    state.elapsed = 0;
    state.worldDist = 0;
    state.speed = CRUISE_SPEED;
    state.speedKmh = CRUISE_SPEED * 3.6;
    state.laneX = 0;
    state.laneVel = 0;
    state.yawY = 0;
    state.rollZ = 0;
    state.steerAngle = 0;
    state.wheelAngle = 0;
    state.crankAngle = 0;
    state.freewheelOffset = 0;
    state.freewheelTickAccum = 0;
    state.pedalingActive = true;
    state.brakingActive = false;
    state.stopProgress = 0;
    state.stopBlend = 0;
    state.isStopped = false;
    state.beakOpen = 0;
    state.beakHoldTimer = 0;
    state.bellRingTimer = 0;
    state.pouchFishCount = 0;
    state.pouchFishGolden[0] = false;
    state.pouchFishGolden[1] = false;
    state.pouchFishGolden[2] = false;
    state.gulpTimer = 0;
    state.gulpPhase = 0;
    state.basketFishCount = 0;
    state.crossWindX = 0;
    state.slowMoTimer = 0;
    state.lookAtFishYaw = 0;
    state.lookAtFishPitch = 0;
    state.score = 0;
    state.combo = 0;
    state.comboTimer = 0;
    state.totalFishCaught = 0;
    state.politeStops = 0;
    if (!keepAutopilot) state.autopilot = false;

    state.crosswalk.nextS = 72;
    state.crosswalk.phase = 'green';
    state.crosswalk.phaseTimer = 0;
    state.crosswalk.resolved = false;
    state.crosswalk.politeAwarded = false;
    state.crosswalk.violationTriggered = false;
    state.crosswalk.copWhistleTimer = 0;
    state.crosswalk.crossersProgress = 0;

    for (let i = 0; i < state.fishPool.length; i++) state.fishPool[i].active = false;
    for (let i = 0; i < state.ballPool.length; i++) state.ballPool[i].active = false;
    for (let i = 0; i < state.seagullPool.length; i++) {
      const g = state.seagullPool[i];
      g.s = 16 + i * 20;
      g.x = -2.02;
      g.y = 1.05;
      g.startled = false;
      g.flyTimer = 0;
    }
    state.confettiBurstTimer = 0;
    nextFishSpawnDist = 14;
    nextBallSpawnDist = 42;
    gustPhase = 0;
    events.length = 0;
  }

  /** 敲响黄铜车铃并惊飞前方 11m 内打盹海鸥 */
  function triggerBell() {
    if (state.bellRingTimer > 0.12) return;
    state.bellRingTimer = 0.38;
    pushEvent('bell_ring');

    let startledCount = 0;
    for (let i = 0; i < state.seagullPool.length; i++) {
      const g = state.seagullPool[i];
      if (g.startled) continue;
      const zObj = state.worldDist - g.s;
      if (zObj > -11.5 && zObj < 3.5) {
        g.startled = true;
        g.flyTimer = 0.001;
        g.vx = -2.2 - (i % 3) * 0.6;
        g.vy = 2.8 + (i % 2) * 0.7;
        g.vz = -1.8;
        startledCount++;
      }
    }
    if (startledCount > 0) {
      const pts = startledCount * 30;
      state.score += pts;
      pushEvent('gull_startled', { count: startledCount, points: pts });
    }
  }

  /** 触发张开橘黄巨嘴捕捉飞鱼 */
  function triggerBeakCatch() {
    state.beakHoldTimer = Math.max(state.beakHoldTimer, 0.34);
  }

  /** 生成跃空银鱼或黄金锦鲤（自海侧 -X 弧线跃过栈道） */
  function spawnLeapingFish(forceGold = false) {
    const slot = state.fishPool.find((f) => !f.active);
    if (!slot) return null;
    const isGold = forceGold || Math.random() < 0.24;
    slot.active = true;
    slot.golden = isGold;
    slot.s = state.worldDist + 10.5 + Math.random() * 4.5;
    slot.x = -3.4;
    slot.y = BIKE_DIMS.SEA_Y + 0.1;
    // 抛物线精确在车头前方经过 x ∈ [-0.85, +0.95], y ∈ [1.15, 1.85]
    const flightTime = 1.45;
    const targetX = clamp(state.laneX + (Math.random() - 0.5) * 1.35, -0.95, 0.95);
    slot.vx = (targetX - slot.x) / (flightTime * 0.58);
    slot.vy = 6.2 + Math.random() * 0.6;
    slot.vz = 0;
    slot.age = 0;
    slot.caught = false;
    return slot;
  }

  /** 生成迎面滚动的彩色沙滩球障碍 */
  function spawnBeachBall() {
    const slot = state.ballPool.find((b) => !b.active);
    if (!slot) return null;
    slot.active = true;
    slot.s = state.worldDist + 36;
    slot.x = (Math.random() < 0.5 ? -0.78 : 0.78);
    slot.y = 0.36;
    slot.vx = -slot.x * 0.18;
    slot.spin = 0;
    slot.hitCooldown = 0;
    return slot;
  }

  /** 计算自动巡航输入（遇红灯提前平顺刹停展示左倾 9° 撑地、追接飞鱼、躲避沙滩球） */
  function computeAutopilotInput(outInput) {
    let throttle = 0.72;
    let brake = 0;
    let steer = 0;
    let catchFish = false;

    const cw = state.crosswalk;
    const zCross = state.worldDist - cw.nextS; // 负值表示路口在车前

    // 1. 遇到红灯或即将转红的黄灯，提前在停线前平滑减速并在低速贴线区间保压刹停防误闯红灯
    if (
      (cw.phase === 'red' || cw.phase === 'yellow') &&
      zCross > -16.5 &&
      (zCross < -2.2 || (zCross < -0.4 && state.speed < 3.5))
    ) {
      const distToStop = Math.max(0.2, Math.abs(zCross) - 3.6);
      const safeSpeed = Math.min(CRUISE_SPEED, distToStop * 0.85);
      if (state.speed > safeSpeed || distToStop < 1.2) {
        throttle = 0;
        brake = 1;
      } else {
        throttle = 0.28;
      }
    }

    // 2. 躲避前方近距沙滩球
    let targetLane = 0;
    let dodgingBall = false;
    for (let i = 0; i < state.ballPool.length; i++) {
      const b = state.ballPool[i];
      if (!b.active) continue;
      const zb = state.worldDist - b.s;
      if (zb < 0.8 && zb > -14) {
        targetLane = b.x > 0 ? -0.88 : 0.88;
        dodgingBall = true;
        break;
      }
    }

    // 3. 若未遇红灯停驻且无球阻挡，温柔贴近即将跃到嘴边的飞鱼并张嘴扑接
    if (!dodgingBall && brake === 0) {
      let bestFish = null;
      let bestDist = 99;
      for (let i = 0; i < state.fishPool.length; i++) {
        const f = state.fishPool[i];
        if (!f.active || f.caught) continue;
        const zf = state.worldDist - f.s;
        if (zf < 0.6 && zf > -9.5 && Math.abs(zf) < bestDist) {
          bestDist = Math.abs(zf);
          bestFish = f;
        }
      }
      if (bestFish) {
        targetLane = clamp(bestFish.x, -0.95, 0.95);
        const zf = state.worldDist - bestFish.s;
        if (zf > -2.4 && zf < 0.45 && bestFish.y > 0.7 && bestFish.y < 2.2) {
          catchFish = true;
        }
      }
    }

    const dx = targetLane - state.laneX;
    if (Math.abs(dx) > 0.08 && state.speed > 0.8) {
      steer = clamp(dx * 1.4, -1, 1);
    }

    outInput.throttle = throttle;
    outInput.brake = brake;
    outInput.steer = steer;
    outInput.catchFish = catchFish;
  }

  const autoIn = { throttle: 0, brake: 0, steer: 0, catchFish: false };

  /**
   * 固定步长（1/120s）推进全部骑行物理、无滑动轮转、可逆左倾 9° 停驻态与海岸事件
   */
  function stepFixed(dt, rawInput, enableEvents = true) {
    // 慢动作接鱼捕捉感（0.14s 丝滑缩放，不破坏物理稳定性）
    let simDt = dt;
    if (state.slowMoTimer > 0) {
      state.slowMoTimer = Math.max(0, state.slowMoTimer - dt);
      simDt = dt * 0.45;
    }
    state.elapsed += simDt;

    // 任意手动输入立即 0ms 夺权关闭自动驾驶
    const manualTouched =
      rawInput.throttle > 0.05 ||
      rawInput.brake > 0.05 ||
      Math.abs(rawInput.steer) > 0.05 ||
      rawInput.catchFish;
    if (manualTouched && state.autopilot) {
      state.autopilot = false;
      pushEvent('manual_takeover');
    }

    const inp = state.autopilot ? (computeAutopilotInput(autoIn), autoIn) : rawInput;
    if (inp.catchFish) triggerBeakCatch();

    // 1. 纵向前进、自由滑行、胶皮刹车与严格无滑动滚动
    const throttle = clamp(inp.throttle, 0, 1);
    const brake = clamp(inp.brake, 0, 1);
    state.brakingActive = brake > 0.1 && state.speed > 0.45;

    if (brake > 0.1) {
      state.speed = Math.max(0, state.speed - (7.8 + brake * 4.2) * simDt);
      state.pedalingActive = false;
    } else if (throttle > 0.05) {
      const targetSpd = lerp(CRUISE_SPEED, MAX_SPEED, throttle);
      const accel = state.speed < CRUISE_SPEED ? 5.8 : 4.2;
      state.speed = moveTowards(state.speed, targetSpd, accel * simDt);
      state.pedalingActive = true;
    } else {
      // 松开油门自然滑行（后轮飞轮棘轮发出“咔哒咔哒”机械声）
      state.speed = Math.max(0, state.speed - 0.95 * simDt);
      state.pedalingActive = false;
    }
    state.speedKmh = state.speed * 3.6;

    // 严格无滑动滚轮公式：wheelAngle += (speed * dt) / WHEEL_RADIUS；里程 worldDist += speed * dt
    const dDist = state.speed * simDt;
    state.worldDist += dDist;
    const dWheel = dDist / BIKE_DIMS.WHEEL_RADIUS;
    state.wheelAngle += dWheel;

    // 2. 红绿灯优雅停驻左倾 +9° 可逆状态机（任意时刻踩油门平滑零跳变回正）
    const wantsStop = state.speed < 0.4 && throttle <= 0.05;
    const stopTarget = wantsStop ? 1 : 0;
    const rate = wantsStop ? 2.4 : 3.4;
    state.stopProgress = moveTowards(state.stopProgress, stopTarget, simDt * rate);
    state.stopBlend = smootherstep01(state.stopProgress);
    state.isStopped = state.stopBlend > 0.92;

    // 3. 曲柄齿比与单向飞轮棘轮耦合（停驻时平滑归位右脚 2 点钟发力位；起步冻结偏移 0° 零跳变）
    const baseCrank = state.wheelAngle / BIKE_DIMS.GEAR_RATIO;
    if (wantsStop && state.stopProgress > 0.02) {
      const curTheta = baseCrank + state.freewheelOffset;
      const err = shortestAngleDelta(curTheta, RIGHT_POWER_CRANK_ANGLE);
      const stepAng = clamp(err, -3.6 * simDt, 3.6 * simDt);
      state.freewheelOffset += stepAng;
      if (Math.abs(stepAng) > 0.0005) {
        state.freewheelTickAccum += Math.abs(stepAng) * 1.6;
      }
    } else if (!state.pedalingActive && state.speed > 0.55) {
      // 滑行状态：后轮飞轮棘轮随轮速触发“咔哒咔哒”声
      state.freewheelTickAccum += dWheel;
    }
    if (state.freewheelTickAccum >= Math.PI / 8) {
      state.freewheelTickAccum %= Math.PI / 8;
      pushEvent('freewheel_click', { speed: state.speed });
    }
    state.crankAngle = baseCrank + state.freewheelOffset;

    // 4. 左右变道、压弯倾角与海风侧吹
    gustPhase += simDt;
    const rawGust = Math.sin(gustPhase * 0.42) > 0.72 ? Math.sin(gustPhase * 1.7) * 1.15 : 0;
    state.crossWindX = lerp(state.crossWindX, 0.25 + rawGust, expDamp(2.5, simDt));

    const steer = clamp(inp.steer, -1, 1);
    const steerMobility = clamp(state.speed / 3.0, 0, 1) * (1 - state.stopBlend);
    const desiredLaneVel = steer * 3.1 * steerMobility + state.crossWindX * 0.08 * steerMobility;
    state.laneVel = lerp(state.laneVel, desiredLaneVel, expDamp(8.5, simDt));
    state.laneX = clamp(state.laneX + state.laneVel * simDt, -LANE_LIMIT, LANE_LIMIT);
    if (Math.abs(state.laneX) >= LANE_LIMIT - 0.001) state.laneVel *= 0.2;

    const targetYaw = -steer * 0.14 * steerMobility;
    state.yawY = lerp(state.yawY, targetYaw, expDamp(9.5, simDt));
    state.steerAngle = lerp(state.steerAngle, -steer * 0.28 * (1 - state.stopBlend * 0.65), expDamp(11, simDt));

    // 右手系绕 +Z 轴：正角 = 向 -X 左倾，负角 = 向 +X 右倾
    const steerRoll = -steer * 0.19 * steerMobility;
    state.rollZ = lerp(steerRoll, BIKE_DIMS.STOP_LEAN_RAD, state.stopBlend);

    // 5. 张嘴动作、吞咽演出、敲铃计时与连击自然衰减
    if (state.beakHoldTimer > 0) state.beakHoldTimer = Math.max(0, state.beakHoldTimer - simDt);
    const targetBeak = state.beakHoldTimer > 0 ? 1 : 0;
    state.beakOpen = lerp(state.beakOpen, targetBeak, expDamp(20, simDt));

    if (state.bellRingTimer > 0) state.bellRingTimer = Math.max(0, state.bellRingTimer - simDt);
    if (state.confettiBurstTimer > 0) state.confettiBurstTimer = Math.max(0, state.confettiBurstTimer - simDt);

    if (state.gulpTimer > 0) {
      state.gulpTimer = Math.max(0, state.gulpTimer - simDt);
      state.gulpPhase = 1 - state.gulpTimer / 0.85;
      if (state.gulpTimer === 0) {
        state.gulpPhase = 0;
        state.pouchFishCount = 0;
        state.pouchFishGolden[0] = false;
        state.pouchFishGolden[1] = false;
        state.pouchFishGolden[2] = false;
        state.basketFishCount = Math.min(8, state.basketFishCount + 1);
      }
    }

    if (state.comboTimer > 0) {
      state.comboTimer = Math.max(0, state.comboTimer - simDt);
      if (state.comboTimer === 0) state.combo = 0;
    }

    if (!enableEvents) return;

    // 6. 海岸随机事件：飞鱼生成/抛物线运动/大眼追视/张嘴扑接
    if (state.worldDist >= nextFishSpawnDist) {
      spawnLeapingFish();
      nextFishSpawnDist = state.worldDist + 13 + Math.random() * 9;
    }

    let hasNearestFish = false;
    let nearDx = 0;
    let nearDy = 0;
    let nearDz = 0;
    let nearestFishD2 = 64;
    for (let i = 0; i < state.fishPool.length; i++) {
      const f = state.fishPool[i];
      if (!f.active) continue;
      f.age += simDt;
      f.x += f.vx * simDt;
      f.y += f.vy * simDt;
      f.vy -= 9.2 * simDt;

      const zf = state.worldDist - f.s;
      if (!f.caught) {
        const dx = f.x - state.laneX;
        const dy = f.y - 1.48;
        const dz = zf + 0.32;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < nearestFishD2 && zf < 1.2) {
          nearestFishD2 = d2;
          hasNearestFish = true;
          nearDx = dx;
          nearDy = dy;
          nearDz = dz;
        }

        // 张嘴命中判定（大喙范围宽容舒适，手感爽快）
        if (state.beakOpen > 0.35 && state.gulpTimer <= 0 && Math.abs(zf + 0.35) < 1.35 && Math.abs(dx) < 0.95 && f.y > 0.65 && f.y < 2.35) {
          f.caught = true;
          f.active = false;
          state.totalFishCaught += 1;
          state.combo = Math.min(8, state.combo + 1);
          state.comboTimer = 5.5;
          const basePts = f.golden ? 150 : 50;
          const pts = basePts * Math.min(4, 1 + Math.floor((state.combo - 1) / 2));
          state.score += pts;
          const slotIdx = Math.min(2, state.pouchFishCount);
          state.pouchFishGolden[slotIdx] = f.golden;
          state.pouchFishCount += 1;
          state.slowMoTimer = 0.14;
          pushEvent('fish_caught', { golden: f.golden, points: pts, pouchCount: state.pouchFishCount });

          if (state.pouchFishCount >= 3) {
            state.gulpTimer = 0.85;
            state.gulpPhase = 0.001;
            state.score += 200;
            pushEvent('pouch_gulp', { points: 200 });
          }
          continue;
        }
      }

      if (f.y < BIKE_DIMS.SEA_Y - 0.5 || f.age > 3.2 || zf > 10) {
        f.active = false;
      }
    }

    // 鹈鹕大眼与头部温柔追视最近跃空飞鱼
    if (hasNearestFish) {
      const targetFishYaw = clamp(Math.atan2(-nearDx, Math.max(0.8, -nearDz)), -0.55, 0.55);
      const targetFishPitch = clamp(nearDy * 0.45, -0.4, 0.5);
      state.lookAtFishYaw = lerp(state.lookAtFishYaw, targetFishYaw, expDamp(8, simDt));
      state.lookAtFishPitch = lerp(state.lookAtFishPitch, targetFishPitch, expDamp(8, simDt));
    } else {
      state.lookAtFishYaw = lerp(state.lookAtFishYaw, 0, expDamp(5, simDt));
      state.lookAtFishPitch = lerp(state.lookAtFishPitch, 0, expDamp(5, simDt));
    }

    // 7. 迎面滚动彩色沙滩球障碍（柔和弹开减速，绝不粗暴黑屏失败）
    if (state.worldDist >= nextBallSpawnDist) {
      const zCross = state.worldDist - state.crosswalk.nextS;
      if (Math.abs(zCross) > 14) {
        spawnBeachBall();
      }
      nextBallSpawnDist = state.worldDist + 28 + Math.random() * 14;
    }
    for (let i = 0; i < state.ballPool.length; i++) {
      const b = state.ballPool[i];
      if (!b.active) continue;
      b.s -= 2.4 * simDt; // 迎面滚来
      b.x = clamp(b.x + b.vx * simDt, -1.45, 1.45);
      if (Math.abs(b.x) >= 1.44) b.vx = -b.vx;
      b.spin += 4.5 * simDt;
      if (b.hitCooldown > 0) b.hitCooldown = Math.max(0, b.hitCooldown - simDt);

      const zb = state.worldDist - b.s;
      if (b.hitCooldown <= 0 && Math.abs(zb) < 0.92 && Math.abs(b.x - state.laneX) < 0.62) {
        b.hitCooldown = 1.5;
        b.vx = (b.x >= state.laneX ? 1 : -1) * 4.2;
        state.speed *= 0.55;
        state.combo = 0;
        pushEvent('ball_bump');
      }
      if (zb > 12 || zb < -55) b.active = false;
    }

    // 8. 护栏打盹海鸥循环补位与惊飞盘旋
    for (let i = 0; i < state.seagullPool.length; i++) {
      const g = state.seagullPool[i];
      if (g.startled) {
        g.flyTimer += simDt;
        g.x += g.vx * simDt;
        g.y += g.vy * simDt;
        g.s -= g.vz * simDt;
        g.flapPhase += simDt * 14;
        if (g.flyTimer > 4.5) {
          g.startled = false;
          g.flyTimer = 0;
          g.s = state.worldDist + 32 + i * 16;
          g.x = -2.02;
          g.y = 1.05;
        }
      } else {
        const zg = state.worldDist - g.s;
        if (zg > 14) {
          g.s = state.worldDist + 38 + Math.random() * 24;
          g.x = -2.02;
          g.y = 1.05;
        }
      }
    }

    // 9. 红绿灯斑马线、过街螃蟹/海龟与海鸥交警状态机
    const cw = state.crosswalk;
    const zCross = state.worldDist - cw.nextS;
    if (cw.copWhistleTimer > 0) cw.copWhistleTimer = Math.max(0, cw.copWhistleTimer - simDt);

    if (cw.phase === 'green' && !cw.resolved && zCross > -26 && zCross < -6) {
      cw.phase = 'yellow';
      cw.phaseTimer = 1.35;
    } else if (cw.phase === 'yellow') {
      cw.phaseTimer -= simDt;
      if (cw.phaseTimer <= 0) {
        cw.phase = 'red';
        cw.phaseTimer = cw.redDuration;
        cw.crossersProgress = 0;
      }
    } else if (cw.phase === 'red') {
      cw.phaseTimer -= simDt;
      cw.crossersProgress = clamp(1 - cw.phaseTimer / cw.redDuration, 0, 1);

      // 停线前乖乖左倾 9° 等红灯礼让过街小动物
      if (!cw.politeAwarded && !cw.violationTriggered && zCross >= -8.2 && zCross <= -1.6 && state.isStopped) {
        cw.politeAwarded = true;
        state.politeStops += 1;
        state.score += 150;
        state.confettiBurstTimer = 2.6;
        pushEvent('polite_stop', { points: 150 });
      }

      // 闯红灯触发海鸥交警急促哨声与红旗警示
      if (!cw.violationTriggered && zCross > 0.6) {
        cw.violationTriggered = true;
        cw.resolved = true;
        cw.copWhistleTimer = 2.4;
        state.combo = 0;
        pushEvent('red_light_violation');
      }

      if (cw.phaseTimer <= 0) {
        cw.phase = 'green';
        cw.resolved = true;
      }
    }

    // 驶过路口 16m 后无缝生成下一座海岸斑马线路口
    if (zCross > 16) {
      cw.nextS = state.worldDist + 76 + Math.random() * 14;
      cw.phase = 'green';
      cw.phaseTimer = 0;
      cw.resolved = false;
      cw.politeAwarded = false;
      cw.violationTriggered = false;
      cw.crossersProgress = 0;
    }
  }

  function setAutopilot(enabled) {
    state.autopilot = Boolean(enabled);
  }

  function drainEvents(handler) {
    for (let i = 0; i < events.length; i++) handler(events[i]);
    events.length = 0;
  }

  return {
    state,
    resetRun,
    setAutopilot,
    triggerBell,
    triggerBeakCatch,
    spawnLeapingFish,
    spawnBeachBall,
    stepFixed,
    drainEvents,
  };
}
