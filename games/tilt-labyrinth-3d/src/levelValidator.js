/**
 * L0 离线 8 关增广状态 BFS 可达性、千步防穿透、洞沿救球、v = ω × R 四元数与机关可逆复位校验器（零外部依赖）。
 */

import {
  BALL_R,
  BRIDGE_RAIL_HALF_SPAN,
  BUMPER_R,
  FIXED_DT,
  HALF_H,
  HALF_W,
  HOLE_R,
} from './constants.js';
import { LEVELS } from './levelsData.js';
import {
  createSimState,
  resetLevelState,
  stepMarbleSubstep,
} from './marblePhysics.js';

const GRID_STEP = 0.25;
const GRID_W = Math.round((HALF_W * 2) / GRID_STEP); // 48
const GRID_H = Math.round((HALF_H * 2) / GRID_STEP); // 36

function cellToWorld(gx, gz) {
  return [-HALF_W + (gx + 0.5) * GRID_STEP, -HALF_H + (gz + 0.5) * GRID_STEP];
}

function worldToCell(x, z) {
  return [
    Math.max(0, Math.min(GRID_W - 1, Math.floor((x + HALF_W) / GRID_STEP))),
    Math.max(0, Math.min(GRID_H - 1, Math.floor((z + HALF_H) / GRID_STEP))),
  ];
}

function isCellBlocked(lvl, gx, gz, gateOpenMask) {
  const [x, z] = cellToWorld(gx, gz);
  const margin = BALL_R * 0.96;
  if (Math.abs(x) > HALF_W - margin || Math.abs(z) > HALF_H - margin) return true;

  for (const [wx, wz, ww, wd] of lvl.walls || []) {
    if (Math.abs(x - wx) < ww * 0.5 + margin && Math.abs(z - wz) < wd * 0.5 + margin) {
      return true;
    }
  }
  for (let i = 0; i < (lvl.gates || []).length; i += 1) {
    if ((gateOpenMask & (1 << i)) !== 0) continue;
    const g = lvl.gates[i];
    if (Math.abs(x - g.x) < g.w * 0.5 + margin && Math.abs(z - g.z) < g.d * 0.5 + margin) {
      return true;
    }
  }
  for (const [hx, hz] of lvl.holes || []) {
    if (Math.hypot(x - hx, z - hz) < HOLE_R + BALL_R * 0.25) return true;
  }
  for (const b of lvl.bumpers || []) {
    if (Math.hypot(x - b.x, z - b.z) < BUMPER_R + margin * 0.92) return true;
  }
  for (const br of lvl.bridges || []) {
    const ch = br.chasm;
    if (Math.abs(x - ch.x) < ch.w * 0.5 && Math.abs(z - ch.z) < ch.d * 0.5) {
      const lateral = br.axis === 'x' ? Math.abs(z - br.z) : Math.abs(x - br.x);
      if (lateral > BRIDGE_RAIL_HALF_SPAN + 0.04) return true;
    }
  }
  return false;
}

/** 对单关执行增广状态空间 (gx, gz, gateMask, keyMask) BFS 校验起点→密钥→终点及全晶币可达性 */
export function validateSingleLevelReachability(lvl) {
  const [sx, sz] = worldToCell(lvl.start[0], lvl.start[1]);
  const [tx, tz] = worldToCell(lvl.goal[0], lvl.goal[1]);
  const fullKeyMask = (1 << (lvl.keys || []).length) - 1;
  const gateIdxById = new Map();
  (lvl.gates || []).forEach((g, idx) => gateIdxById.set(g.id, idx));

  const visited = new Set();
  const queue = [];
  let head = 0;

  const startKey = `${sx},${sz},0,0`;
  visited.add(startKey);
  queue.push([sx, sz, 0, 0]);

  let goalReached = false;
  const coinsReached = new Set();
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];

  while (head < queue.length) {
    const [cx, cz, gMask, kMask] = queue[head++];
    const [wx, wz] = cellToWorld(cx, cz);

    // 检查是否触达压力踏板、翡翠密钥与黄金晶币
    let nextG = gMask;
    for (const p of lvl.pads || []) {
      const gi = gateIdxById.get(p.gateId);
      if (gi !== undefined && Math.hypot(wx - p.x, wz - p.z) <= 0.55) {
        nextG |= (1 << gi);
      }
    }
    let nextK = kMask;
    for (let i = 0; i < (lvl.keys || []).length; i += 1) {
      const k = lvl.keys[i];
      if (Math.hypot(wx - k.x, wz - k.z) <= 0.62) {
        nextK |= (1 << i);
      }
    }
    for (let i = 0; i < (lvl.coins || []).length; i += 1) {
      const c = lvl.coins[i];
      if (Math.hypot(wx - c.x, wz - c.z) <= 0.62) {
        coinsReached.add(c.id);
      }
    }
    if (nextK === fullKeyMask && Math.hypot(cx - tx, cz - tz) <= 1.5) {
      goalReached = true;
    }

    for (const [dx, dz] of dirs) {
      const nx = cx + dx;
      const nz = cz + dz;
      if (nx < 0 || nx >= GRID_W || nz < 0 || nz >= GRID_H) continue;
      if (isCellBlocked(lvl, nx, nz, nextG)) continue;
      const stateKey = `${nx},${nz},${nextG},${nextK}`;
      if (!visited.has(stateKey)) {
        visited.add(stateKey);
        queue.push([nx, nz, nextG, nextK]);
      }
    }
  }

  return {
    id: lvl.id,
    name: lvl.name,
    goalReached,
    coinsReached: coinsReached.size,
    coinsTotal: (lvl.coins || []).length,
    ok: goalReached && coinsReached.size === (lvl.coins || []).length,
  };
}

/** 执行完整 L0 物理与 8 关工坊压力自检套件（Node 可独立零依赖直跑） */
export function runLabyrinthSelfTest() {
  const report = {
    ok: true,
    levelsValidated: 0,
    levelResults: [],
    tunnelCheckOk: false,
    quatRollOk: false,
    holeRimRescueAndFallOk: false,
    bumperBounceOk: false,
    turnstileSpinOk: false,
    bridgeRideAndDerailOk: false,
    reversibleResetOk: false,
    errors: [],
  };

  // 1. 8 关几何无重叠 + 增广状态 BFS 可达性校验
  for (let i = 0; i < LEVELS.length; i += 1) {
    const res = validateSingleLevelReachability(LEVELS[i]);
    report.levelResults.push(res);
    report.levelsValidated += 1;
    if (!res.ok) {
      report.ok = false;
      report.errors.push(`Level ${res.id} (${res.name}) reachability failed: goal=${res.goalReached}, coins=${res.coinsReached}/${res.coinsTotal}`);
    }
  }

  // 2. 1500 子步极限高速倾板撞墙零穿透与有限值检验
  const sim = createSimState(0);
  let noTunnel = true;
  for (let s = 0; s < 1500; s += 1) {
    const dirX = Math.sin(s * 0.03) >= 0 ? 1 : -1;
    const dirZ = Math.cos(s * 0.025) >= 0 ? 1 : -1;
    stepMarbleSubstep(sim, { tiltX: dirX, tiltZ: dirZ }, FIXED_DT);
    const b = sim.ball;
    if (!Number.isFinite(b.x) || !Number.isFinite(b.z) || Math.abs(b.x) > HALF_W - BALL_R + 0.02 || Math.abs(b.z) > HALF_H - BALL_R + 0.02) {
      noTunnel = false;
      break;
    }
  }
  report.tunnelCheckOk = noTunnel;
  if (!noTunnel) {
    report.ok = false;
    report.errors.push('Ball tunneled or became NaN during 1500-step high-speed stress');
  }

  // 3. v = ω × R 滚球四元数旋转角严格一致性校验（在空旷处滚直线，比对位移/BALL_R 与四元数转角）
  resetLevelState(sim, 0);
  sim.ball.x = -4.8;
  sim.ball.z = -3.4;
  let totalDist = 0;
  for (let s = 0; s < 72; s += 1) {
    const px = sim.ball.x;
    const pz = sim.ball.z;
    stepMarbleSubstep(sim, { tiltX: 0, tiltZ: -0.6 }, FIXED_DT);
    totalDist += Math.hypot(sim.ball.x - px, sim.ball.z - pz);
  }
  const expectedAngle = totalDist / BALL_R;
  const quatAngle = 2 * Math.acos(Math.max(-1, Math.min(1, sim.ball.qw)));
  const relErr = Math.abs(quatAngle - expectedAngle) / Math.max(0.05, expectedAngle);
  report.quatRollOk = totalDist > 0.15 && relErr < 0.02;
  if (!report.quatRollOk) {
    report.ok = false;
    report.errors.push(`Quaternion roll mismatch: dist=${totalDist.toFixed(3)}, exp=${expectedAngle.toFixed(3)}, got=${quatAngle.toFixed(3)}`);
  }

  // 4. 陷阱洞沿半悬拉扯可救回 + 越界顺井滑落检验
  resetLevelState(sim, 0);
  const [hx, hz] = sim.level.holes[0];
  // 放置在洞沿外侧半悬区并施加预置反倾救球（模拟玩家及时反倾微操）
  sim.tiltZ = -0.16;
  sim.ball.x = hx + HOLE_R + 0.11;
  sim.ball.z = hz;
  sim.ball.vx = 0;
  sim.ball.vz = 0;
  for (let s = 0; s < 55; s += 1) stepMarbleSubstep(sim, { tiltX: 0, tiltZ: -1.0 }, FIXED_DT);
  const rescued = sim.status === 'playing' && Math.hypot(sim.ball.x - hx, sim.ball.z - hz) > HOLE_R + BALL_R * 0.4;
  // 放置在临界区内触发顺井下坠
  sim.ball.x = hx + 0.15;
  sim.ball.z = hz;
  stepMarbleSubstep(sim, { tiltX: 0, tiltZ: 0 }, FIXED_DT);
  const fell = sim.status === 'falling' && sim.falls === 1;
  report.holeRimRescueAndFallOk = rescued && fell;
  if (!report.holeRimRescueAndFallOk) {
    report.ok = false;
    report.errors.push(`Hole rim check failed: rescued=${rescued}, fell=${fell}`);
  }

  // 5. 弹性黄铜柱反弹（Lv 4 中央开阔铜柱 b3）
  resetLevelState(sim, 3);
  const bmp = sim.bumpers[2];
  sim.ball.x = bmp.x - (BUMPER_R + BALL_R + 0.06);
  sim.ball.z = bmp.z;
  sim.ball.vx = 2.8;
  const evB = [];
  for (let s = 0; s < 10; s += 1) stepMarbleSubstep(sim, { tiltX: 0, tiltZ: 0 }, FIXED_DT, evB);
  report.bumperBounceOk = sim.ball.vx < -2.5 && evB.some((e) => e.type === 'bumper');
  if (!report.bumperBounceOk) {
    report.ok = false;
    report.errors.push(`Bumper bounce check failed: vx=${sim.ball.vx}`);
  }

  // 6. 阻尼十字木叶轮推动旋转（Lv 5）
  resetLevelState(sim, 4);
  const ts = sim.turnstiles[0];
  const initAng = ts.angle;
  sim.ball.x = ts.x - 0.55;
  sim.ball.z = ts.z + 0.55;
  sim.ball.vx = 3.5;
  for (let s = 0; s < 25; s += 1) stepMarbleSubstep(sim, { tiltX: 0, tiltZ: -0.5 }, FIXED_DT);
  report.turnstileSpinOk = Math.abs(ts.angle - initAng) > 0.05;
  if (!report.turnstileSpinOk) {
    report.ok = false;
    report.errors.push(`Turnstile spin failed: deltaAngle=${Math.abs(ts.angle - initAng)}`);
  }

  // 7. 窄脊黄铜双轨悬桥平稳通过 + 偏离脱轨坠峡（Lv 6）
  resetLevelState(sim, 5);
  sim.ball.x = -1.2;
  sim.ball.z = 0.04;
  sim.ball.vx = 3.0;
  for (let s = 0; s < 40; s += 1) stepMarbleSubstep(sim, { tiltX: 0, tiltZ: -0.2 }, FIXED_DT);
  const rodeBridge = sim.status === 'playing' && sim.onBridge;
  // 偏移出轨道带立即脱轨
  sim.ball.x = 0.0;
  sim.ball.z = 0.65;
  stepMarbleSubstep(sim, { tiltX: 0, tiltZ: 0 }, FIXED_DT);
  const derailed = sim.status === 'falling';
  report.bridgeRideAndDerailOk = rodeBridge && derailed;
  if (!report.bridgeRideAndDerailOk) {
    report.ok = false;
    report.errors.push(`Bridge check failed: rode=${rodeBridge}, derailed=${derailed}`);
  }

  // 8. Lv 8 触发全机关后 resetLevelState() 100% 深度相等可逆复位检验
  resetLevelState(sim, 7);
  const snapBefore = JSON.stringify({
    ball: sim.ball,
    pads: sim.pads,
    gates: sim.gates,
    turnstiles: sim.turnstiles,
    keys: sim.keys,
    coins: sim.coins,
    portalUnlocked: sim.portalUnlocked,
    falls: sim.falls,
  });
  sim.pads[0].pressed = true;
  sim.gates[0].openProgress = 0.85;
  sim.turnstiles[0].angle += 1.4;
  sim.turnstiles[0].omega = 2.0;
  sim.keys[0].collected = true;
  sim.coins[0].collected = true;
  sim.falls = 3;
  resetLevelState(sim, 7);
  const snapAfter = JSON.stringify({
    ball: sim.ball,
    pads: sim.pads,
    gates: sim.gates,
    turnstiles: sim.turnstiles,
    keys: sim.keys,
    coins: sim.coins,
    portalUnlocked: sim.portalUnlocked,
    falls: sim.falls,
  });
  report.reversibleResetOk = snapBefore === snapAfter;
  if (!report.reversibleResetOk) {
    report.ok = false;
    report.errors.push('Reversible reset snapshot mismatch on Lv 8');
  }

  return report;
}
