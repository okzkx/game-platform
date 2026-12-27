/**
 * 1/120s 高精度滚球刚体物理、洞沿半悬重心救球、六大完全可逆机械机关与 v = ω × R 四元数滚动内核（零外部依赖）。
 */

import {
  BALL_R,
  BRIDGE_GROOVE_K,
  BRIDGE_LIFT_Y,
  BRIDGE_RAIL_HALF_SPAN,
  BUMPER_MIN_BOUNCE,
  BUMPER_R,
  BUMPER_RESTITUTION,
  COIN_R,
  GOAL_R,
  GRAVITY_EFF,
  HALF_H,
  HALF_W,
  HOLE_DEPTH,
  HOLE_R,
  KEY_R,
  MAX_TILT_RAD,
  PAD_R,
  ROLL_DAMPING,
  WALL_RESTITUTION,
} from './constants.js';
import { LEVELS } from './levelsData.js';

const MAX_SPEED = 9.2;
const WALL_CORNER_R = 0.05;
const TURNSTILE_BLADE_HALF_T = 0.095;
const TURNSTILE_INERTIA = 0.65;
const TURNSTILE_DAMP = 2.6;

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

/** 左乘增量轴角四元数实现严格 v = ω × R 真实滚球姿态（杜绝打滑与万向锁 R3.4） */
function premultiplyAxisAngle(ball, ax, ay, az, angle) {
  const half = angle * 0.5;
  const s = Math.sin(half);
  const c = Math.cos(half);
  const dqx = ax * s;
  const dqy = ay * s;
  const dqz = az * s;
  const dqw = c;

  const qx = ball.qx;
  const qy = ball.qy;
  const qz = ball.qz;
  const qw = ball.qw;

  const nx = dqw * qx + dqx * qw + dqy * qz - dqz * qy;
  const ny = dqw * qy - dqx * qz + dqy * qw + dqz * qx;
  const nz = dqw * qz + dqx * qy - dqy * qx + dqz * qw;
  const nw = dqw * qw - dqx * qx - dqy * qy - dqz * qz;

  const inv = 1 / Math.max(Math.hypot(nx, ny, nz, nw), 1e-8);
  ball.qx = nx * inv;
  ball.qy = ny * inv;
  ball.qz = nz * inv;
  ball.qw = nw * inv;
}

/** 圆与圆角矩形精确推离与法向反弹（杜绝高速穿墙与贴角死锁） */
function resolveCircleRoundedBox(ball, rx, rz, rw, rd, restitution) {
  const hw = Math.max(0.01, rw * 0.5 - WALL_CORNER_R);
  const hd = Math.max(0.01, rd * 0.5 - WALL_CORNER_R);
  const cx = clamp(ball.x, rx - hw, rx + hw);
  const cz = clamp(ball.z, rz - hd, rz + hd);
  let dx = ball.x - cx;
  let dz = ball.z - cz;
  const minDist = BALL_R + WALL_CORNER_R;
  const distSq = dx * dx + dz * dz;
  if (distSq >= minDist * minDist) return 0;

  let dist = Math.sqrt(distSq);
  let nx;
  let nz;
  if (dist > 1e-6) {
    nx = dx / dist;
    nz = dz / dist;
  } else {
    // 极端退化情形：按最近面外法线推出
    const penX = hw - Math.abs(ball.x - rx);
    const penZ = hd - Math.abs(ball.z - rz);
    if (penX < penZ) {
      nx = ball.x >= rx ? 1 : -1;
      nz = 0;
      dist = -penX;
    } else {
      nx = 0;
      nz = ball.z >= rz ? 1 : -1;
      dist = -penZ;
    }
  }

  const push = minDist - dist;
  ball.x += nx * push;
  ball.z += nz * push;

  const vn = ball.vx * nx + ball.vz * nz;
  if (vn < 0) {
    const impact = -vn;
    ball.vx -= (1 + restitution) * vn * nx;
    ball.vz -= (1 + restitution) * vn * nz;
    return impact;
  }
  return 0;
}

/** 圆与旋转木叶轮单桨胶囊线段碰撞及角动量双向冲量求解 */
function resolveCircleTurnstileBlade(ball, ts, angleOffset) {
  const ang = ts.angle + angleOffset;
  const dirX = Math.cos(ang);
  const dirZ = -Math.sin(ang); // 与 Three.js rotation.y 保持严格同向右手坐标系
  const relX = ball.x - ts.x;
  const relZ = ball.z - ts.z;

  const proj = clamp(relX * dirX + relZ * dirZ, -ts.radius, ts.radius);
  const closestX = ts.x + dirX * proj;
  const closestZ = ts.z + dirZ * proj;

  const dx = ball.x - closestX;
  const dz = ball.z - closestZ;
  const minDist = BALL_R + TURNSTILE_BLADE_HALF_T;
  const distSq = dx * dx + dz * dz;
  if (distSq >= minDist * minDist) return 0;

  const dist = Math.max(Math.sqrt(distSq), 1e-6);
  const nx = dx / dist;
  const nz = dz / dist;
  const push = minDist - dist;
  ball.x += nx * push;
  ball.z += nz * push;

  // 接触点切向线速度：绕 +Y 逆时针旋转 omega 时，v_blade = (omega * r_z, -omega * r_x)
  const rx = closestX - ts.x;
  const rz = closestZ - ts.z;
  const vBladeX = ts.omega * rz;
  const vBladeZ = -ts.omega * rx;
  const relVn = (ball.vx - vBladeX) * nx + (ball.vz - vBladeZ) * nz;
  if (relVn >= 0) return 0;

  // r × n 的 +Y 标量力臂：tau = r_z * n_x - r_x * n_z
  const arm = rz * nx - rx * nz;
  const invEffMass = 1.0 + (arm * arm) / TURNSTILE_INERTIA;
  const j = (-(1 + 0.28) * relVn) / invEffMass;

  ball.vx += j * nx;
  ball.vz += j * nz;
  ts.omega -= (j * arm) / TURNSTILE_INERTIA;
  if (ts.oneWay && ts.omega < 0) {
    // 单向棘轮：禁止反转，反转撞击视为刚性挡墙反弹
    ts.omega = 0;
  }
  return -relVn;
}

/** 创建全新物理世界状态 */
export function createSimState(levelIdx = 0) {
  const sim = {
    levelIdx: 0,
    level: LEVELS[0],
    status: 'playing', // 'playing' | 'falling' | 'won'
    timeSec: 0,
    levelTime: 0,
    falls: 0,
    tiltX: 0,
    tiltZ: 0,
    fallTimer: 0,
    fallHoleX: 0,
    fallHoleZ: 0,
    winTimer: 0,
    portalUnlocked: true,
    onBridge: false,
    ball: {
      x: 0,
      y: BALL_R,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      qx: 0,
      qy: 0,
      qz: 0,
      qw: 1,
      scale: 1,
    },
    pads: [],
    gates: [],
    bumpers: [],
    turnstiles: [],
    keys: [],
    coins: [],
  };
  return resetLevelState(sim, levelIdx);
}

/** 完全可逆零残留重置指定关卡（重置滚球、6 大机关、晶币、失误与计时） */
export function resetLevelState(sim, levelIdx = sim.levelIdx) {
  const idx = clamp(Math.floor(levelIdx), 0, LEVELS.length - 1);
  const lvl = LEVELS[idx];
  sim.levelIdx = idx;
  sim.level = lvl;
  sim.status = 'playing';
  sim.levelTime = 0;
  sim.falls = 0;
  sim.tiltX = 0;
  sim.tiltZ = 0;
  sim.fallTimer = 0;
  sim.winTimer = 0;
  sim.onBridge = false;

  sim.ball.x = lvl.start[0];
  sim.ball.y = BALL_R;
  sim.ball.z = lvl.start[1];
  sim.ball.vx = 0;
  sim.ball.vy = 0;
  sim.ball.vz = 0;
  sim.ball.qx = 0;
  sim.ball.qy = 0;
  sim.ball.qz = 0;
  sim.ball.qw = 1;
  sim.ball.scale = 1;

  sim.pads = (lvl.pads || []).map((p) => ({ ...p, pressed: false }));
  sim.gates = (lvl.gates || []).map((g) => ({ ...g, openProgress: 0 }));
  sim.bumpers = (lvl.bumpers || []).map((b) => ({ ...b, pulse: 0 }));
  sim.turnstiles = (lvl.turnstiles || []).map((t) => ({
    ...t,
    angle: t.initAngle || 0,
    omega: 0,
  }));
  sim.keys = (lvl.keys || []).map((k) => ({ ...k, collected: false }));
  sim.coins = (lvl.coins || []).map((c) => ({ ...c, collected: false }));
  sim.portalUnlocked = sim.keys.length === 0;
  return sim;
}

/** 坠井后将滚球柔和送回起点（保留已触发的门闸与已收集密钥，避免挫败） */
function respawnMarbleAtStart(sim) {
  sim.status = 'playing';
  sim.fallTimer = 0;
  sim.onBridge = false;
  sim.ball.x = sim.level.start[0];
  sim.ball.y = BALL_R;
  sim.ball.z = sim.level.start[1];
  sim.ball.vx = 0;
  sim.ball.vy = 0;
  sim.ball.vz = 0;
  sim.ball.scale = 1;
}

/** 计算通关三星评定与得分详情 */
export function evaluateLevelStars(sim) {
  const coinsTotal = sim.coins.length;
  let coinsCollected = 0;
  for (let i = 0; i < coinsTotal; i += 1) {
    if (sim.coins[i].collected) coinsCollected += 1;
  }
  const timeOk = sim.levelTime <= sim.level.parTime;
  const zeroFalls = sim.falls === 0;
  const allCoins = coinsCollected === coinsTotal;

  // 1 星基础通关；零坠洞 +1 星；限时内且全收晶币 +1 星（若仅满足其一且未满 2 星同样嘉奖）
  let stars = 1;
  if (zeroFalls) stars += 1;
  if (timeOk && allCoins) stars += 1;
  else if (stars === 1 && (timeOk || allCoins)) stars += 1;
  stars = clamp(stars, 1, 3);

  const timeBonus = Math.max(150, Math.round(900 - sim.levelTime * 14));
  const coinBonus = coinsCollected * 180;
  const cleanBonus = zeroFalls ? 350 : 0;
  const levelScore = 500 + timeBonus + coinBonus + cleanBonus;

  return {
    stars,
    levelScore,
    timeSec: Number(sim.levelTime.toFixed(2)),
    parTime: sim.level.parTime,
    falls: sim.falls,
    coinsCollected,
    coinsTotal,
    timeOk,
    zeroFalls,
    allCoins,
  };
}

/** 推进单个 1/120s 固定物理子步并输出结构化碰撞与机关事件 */
export function stepMarbleSubstep(sim, input, dt, events = null) {
  sim.timeSec += dt;

  // 1. 双轴倾角平滑阻尼追踪（最大 ±11.5°）
  const targetTiltX = clamp((input?.tiltX || 0) * MAX_TILT_RAD, -MAX_TILT_RAD, MAX_TILT_RAD);
  const targetTiltZ = clamp((input?.tiltZ || 0) * MAX_TILT_RAD, -MAX_TILT_RAD, MAX_TILT_RAD);
  const tiltSmooth = 1 - Math.exp(-dt * 11.5);
  sim.tiltX += (targetTiltX - sim.tiltX) * tiltSmooth;
  sim.tiltZ += (targetTiltZ - sim.tiltZ) * tiltSmooth;

  // 2. 更新持续型机关动画（升降木闸、铜柱发光衰减、十字叶轮阻尼旋转）
  for (let i = 0; i < sim.gates.length; i += 1) {
    const g = sim.gates[i];
    let triggered = false;
    for (let j = 0; j < sim.pads.length; j += 1) {
      if (sim.pads[j].gateId === g.id && sim.pads[j].pressed) {
        triggered = true;
        break;
      }
    }
    if (triggered && g.openProgress < 1) {
      g.openProgress = Math.min(1, g.openProgress + dt * 2.5);
    }
  }
  for (let i = 0; i < sim.bumpers.length; i += 1) {
    if (sim.bumpers[i].pulse > 0) {
      sim.bumpers[i].pulse = Math.max(0, sim.bumpers[i].pulse - dt * 2.8);
    }
  }
  const tsDamp = Math.exp(-TURNSTILE_DAMP * dt);
  for (let i = 0; i < sim.turnstiles.length; i += 1) {
    const ts = sim.turnstiles[i];
    ts.angle += ts.omega * dt;
    ts.omega *= tsDamp;
    if (Math.abs(ts.omega) < 1e-4) ts.omega = 0;
  }

  // 3. 过关星盘 0.5s 螺旋吸入演出
  if (sim.status === 'won') {
    sim.winTimer += dt;
    const gx = sim.level.goal[0];
    const gz = sim.level.goal[1];
    const p = clamp(sim.winTimer / 0.5, 0, 1);
    const pull = 1 - Math.exp(-dt * 12);
    sim.ball.x += (gx - sim.ball.x) * pull;
    sim.ball.z += (gz - sim.ball.z) * pull;
    sim.ball.y = BALL_R * (1 - p * 0.45) + Math.sin(p * Math.PI) * 0.12;
    sim.ball.scale = Math.max(0.08, 1 - p * 0.92);
    premultiplyAxisAngle(sim.ball, 0, 1, 0, dt * 11.0);
    return;
  }

  // 4. 坠井顺井壁滑落演出（0.48s 后柔和回起点）
  if (sim.status === 'falling') {
    sim.fallTimer += dt;
    const pull = 1 - Math.exp(-dt * 14);
    sim.ball.x += (sim.fallHoleX - sim.ball.x) * pull;
    sim.ball.z += (sim.fallHoleZ - sim.ball.z) * pull;
    sim.ball.vy -= 26.0 * dt;
    sim.ball.y = Math.max(-HOLE_DEPTH + BALL_R, sim.ball.y + sim.ball.vy * dt);
    if (sim.fallTimer >= 0.48) {
      respawnMarbleAtStart(sim);
      if (events) events.push({ type: 'respawn' });
    }
    return;
  }

  // 5. 常规滚动子步积分
  sim.levelTime += dt;
  const ball = sim.ball;
  const prevX = ball.x;
  const prevZ = ball.z;

  const ax = -GRAVITY_EFF * Math.sin(sim.tiltZ);
  const az = GRAVITY_EFF * Math.sin(sim.tiltX);
  ball.vx += ax * dt;
  ball.vz += az * dt;

  // 洞沿半悬重心向心重力拉扯（未越临界半径前可凭反倾极限救回！）
  let rimDip = 0;
  const rimOuterR = HOLE_R + 0.55 * BALL_R;
  const fallCritR = HOLE_R - 0.14 * BALL_R;
  for (let i = 0; i < sim.level.holes.length; i += 1) {
    const [hx, hz] = sim.level.holes[i];
    const dx = hx - ball.x;
    const dz = hz - ball.z;
    const dist = Math.hypot(dx, dz);
    if (dist < fallCritR) {
      sim.status = 'falling';
      sim.fallTimer = 0;
      sim.fallHoleX = hx;
      sim.fallHoleZ = hz;
      sim.falls += 1;
      ball.vx *= 0.25;
      ball.vz *= 0.25;
      ball.vy = -1.2;
      if (events) events.push({ type: 'fall', kind: 'hole', x: hx, z: hz });
      return;
    }
    if (dist < rimOuterR && dist > 1e-5) {
      const eta = clamp((rimOuterR - dist) / (rimOuterR - fallCritR), 0, 1);
      // 洞沿外半段向心拉扯 <= 最大反倾加速度(4.78)，确保高手极限反倾真可救球；越过倾覆边再迅速吸入
      const tug = 6.2 * Math.pow(eta, 1.6);
      ball.vx += (dx / dist) * tug * dt;
      ball.vz += (dz / dist) * tug * dt;
      rimDip = Math.max(rimDip, 0.11 * eta * eta);
    }
  }

  // 窄脊双轨悬桥居中槽力与脱轨深峡判定
  let onBridgeNow = false;
  let bridgeLift = 0;
  const bridges = sim.level.bridges || [];
  for (let i = 0; i < bridges.length; i += 1) {
    const br = bridges[i];
    const ch = br.chasm;
    const inChasmX = Math.abs(ball.x - ch.x) < ch.w * 0.5 - 0.06;
    const inChasmZ = Math.abs(ball.z - ch.z) < ch.d * 0.5 - 0.06;
    if (inChasmX && inChasmZ) {
      const lateral = br.axis === 'x' ? (ball.z - br.z) : (ball.x - br.x);
      if (Math.abs(lateral) <= BRIDGE_RAIL_HALF_SPAN) {
        onBridgeNow = true;
        bridgeLift = BRIDGE_LIFT_Y;
        // 轨槽柔和几何回中力（过偏则失去稳定）
        const restore = -BRIDGE_GROOVE_K * lateral * (1 - Math.abs(lateral) / (BRIDGE_RAIL_HALF_SPAN * 1.15));
        if (br.axis === 'x') ball.vz += restore * dt;
        else ball.vx += restore * dt;
      } else {
        // 脱轨坠入深峡：落点钳位于峡槽内壁以内，避免下落过程切穿浅橡木槽边
        sim.status = 'falling';
        sim.fallTimer = 0;
        const innerHalfW = Math.max(0.05, ch.w * 0.5 - BALL_R - 0.04);
        const innerHalfD = Math.max(0.05, ch.d * 0.5 - BALL_R - 0.04);
        sim.fallHoleX = clamp(ball.x, ch.x - innerHalfW, ch.x + innerHalfW);
        sim.fallHoleZ = clamp(ball.z, ch.z - innerHalfD, ch.z + innerHalfD);
        sim.falls += 1;
        ball.vy = -1.6;
        if (events) events.push({ type: 'fall', kind: 'chasm', x: sim.fallHoleX, z: sim.fallHoleZ });
        return;
      }
    }
  }
  sim.onBridge = onBridgeNow;

  // 滚动阻尼与安全限速（彻底杜绝高速穿墙）
  const damp = Math.exp(-ROLL_DAMPING * dt);
  ball.vx *= damp;
  ball.vz *= damp;
  const spd = Math.hypot(ball.vx, ball.vz);
  if (spd > MAX_SPEED) {
    const s = MAX_SPEED / spd;
    ball.vx *= s;
    ball.vz *= s;
  }

  ball.x += ball.vx * dt;
  ball.z += ball.vz * dt;

  // 6. 精确边界、胡桃木挡墙与闭合门闸碰撞
  let maxWallImpact = 0;
  const limX = HALF_W - BALL_R;
  const limZ = HALF_H - BALL_R;
  if (ball.x < -limX) {
    ball.x = -limX;
    if (ball.vx < 0) {
      maxWallImpact = Math.max(maxWallImpact, -ball.vx);
      ball.vx = -ball.vx * WALL_RESTITUTION;
    }
  } else if (ball.x > limX) {
    ball.x = limX;
    if (ball.vx > 0) {
      maxWallImpact = Math.max(maxWallImpact, ball.vx);
      ball.vx = -ball.vx * WALL_RESTITUTION;
    }
  }
  if (ball.z < -limZ) {
    ball.z = -limZ;
    if (ball.vz < 0) {
      maxWallImpact = Math.max(maxWallImpact, -ball.vz);
      ball.vz = -ball.vz * WALL_RESTITUTION;
    }
  } else if (ball.z > limZ) {
    ball.z = limZ;
    if (ball.vz > 0) {
      maxWallImpact = Math.max(maxWallImpact, ball.vz);
      ball.vz = -ball.vz * WALL_RESTITUTION;
    }
  }

  for (let i = 0; i < sim.level.walls.length; i += 1) {
    const [wx, wz, ww, wd] = sim.level.walls[i];
    const imp = resolveCircleRoundedBox(ball, wx, wz, ww, wd, WALL_RESTITUTION);
    if (imp > maxWallImpact) maxWallImpact = imp;
  }
  for (let i = 0; i < sim.gates.length; i += 1) {
    const g = sim.gates[i];
    if (g.openProgress < 0.92) {
      const imp = resolveCircleRoundedBox(ball, g.x, g.z, g.w, g.d, WALL_RESTITUTION);
      if (imp > maxWallImpact) maxWallImpact = imp;
    }
  }
  if (maxWallImpact > 0.75 && events) {
    events.push({ type: 'wall', impact: maxWallImpact });
  }

  // 7. 弹性黄铜碰撞柱
  for (let i = 0; i < sim.bumpers.length; i += 1) {
    const b = sim.bumpers[i];
    const dx = ball.x - b.x;
    const dz = ball.z - b.z;
    const minDist = BALL_R + BUMPER_R;
    const distSq = dx * dx + dz * dz;
    if (distSq < minDist * minDist) {
      const dist = Math.max(Math.sqrt(distSq), 1e-6);
      const nx = dx / dist;
      const nz = dz / dist;
      ball.x = b.x + nx * minDist;
      ball.z = b.z + nz * minDist;
      const vn = ball.vx * nx + ball.vz * nz;
      if (vn < 0) {
        const outVn = Math.max(BUMPER_MIN_BOUNCE, -vn * BUMPER_RESTITUTION);
        const tx = ball.vx - vn * nx;
        const tz = ball.vz - vn * nz;
        ball.vx = tx + outVn * nx;
        ball.vz = tz + outVn * nz;
        b.pulse = 1.0;
        if (events) events.push({ type: 'bumper', impact: outVn });
      }
    }
  }

  // 8. 阻尼旋转十字木叶轮（两正交木桨胶囊碰撞）
  for (let i = 0; i < sim.turnstiles.length; i += 1) {
    const ts = sim.turnstiles[i];
    const imp1 = resolveCircleTurnstileBlade(ball, ts, 0);
    const imp2 = resolveCircleTurnstileBlade(ball, ts, Math.PI * 0.5);
    const imp = Math.max(imp1, imp2);
    if (imp > 0.55 && events) {
      events.push({ type: 'turnstile', impact: imp, omega: ts.omega });
    }
  }

  // 9. 黄铜压力踏板锁存触发
  for (let i = 0; i < sim.pads.length; i += 1) {
    const p = sim.pads[i];
    if (p.pressed) continue;
    const d = Math.hypot(ball.x - p.x, ball.z - p.z);
    if (d < PAD_R + BALL_R * 0.35) {
      p.pressed = true;
      if (events) events.push({ type: 'pad', id: p.id, gateId: p.gateId });
    }
  }

  // 10. 翡翠密钥与 Bonus 黄金晶币拾取
  for (let i = 0; i < sim.keys.length; i += 1) {
    const k = sim.keys[i];
    if (k.collected) continue;
    if (Math.hypot(ball.x - k.x, ball.z - k.z) < KEY_R + BALL_R * 0.65) {
      k.collected = true;
      const allDone = sim.keys.every((it) => it.collected);
      if (allDone) sim.portalUnlocked = true;
      if (events) events.push({ type: 'key', id: k.id, portalUnlocked: sim.portalUnlocked });
    }
  }
  for (let i = 0; i < sim.coins.length; i += 1) {
    const c = sim.coins[i];
    if (c.collected) continue;
    if (Math.hypot(ball.x - c.x, ball.z - c.z) < COIN_R + BALL_R * 0.65) {
      c.collected = true;
      if (events) events.push({ type: 'coin', id: c.id });
    }
  }

  // 11. 严格 v = ω × R 增量四元数更新与贴板高度（洞沿微沉 / 悬桥抬升）
  const stepDx = ball.x - prevX;
  const stepDz = ball.z - prevZ;
  const stepDist = Math.hypot(stepDx, stepDz);
  if (stepDist > 1e-7) {
    const axisX = stepDz / stepDist;
    const axisZ = -stepDx / stepDist;
    premultiplyAxisAngle(ball, axisX, 0, axisZ, stepDist / BALL_R);
  }
  const targetY = BALL_R + bridgeLift - rimDip;
  ball.y += (targetY - ball.y) * (1 - Math.exp(-dt * 28));

  // 12. 抵达已解锁翡翠星盘传送门
  if (sim.portalUnlocked) {
    const gx = sim.level.goal[0];
    const gz = sim.level.goal[1];
    if (Math.hypot(ball.x - gx, ball.z - gz) < GOAL_R) {
      sim.status = 'won';
      sim.winTimer = 0;
      ball.vx *= 0.2;
      ball.vz *= 0.2;
      if (events) events.push({ type: 'win', summary: evaluateLevelStars(sim) });
    }
  }
}
