/**
 * 《星际棱镜弹球 V2》L0 纯数学 1/120s 扫掠 CCD 物理与道具引擎（零 Three.js / DOM 依赖）：
 * - 圆-圆角 AABB / 圆-圆 / 圆-旋转扇叶 OBB 精确扫掠连续碰撞（9 球高速零穿砖、零假角）
 * - 发球双段折射预览线求交、挡板侧旋恒速保能 Magnus 弧线、双向 ±90ms 能量猛击贯穿
 * - 12 秒防横跳死锁校正（碰柱不重置防双柱死循环）、超新星延时级联队列与 6 种平滑可逆胶囊
 */

import {
  ARENA_HALF_W,
  ARENA_HALF_D,
  BALL_RADIUS,
  BASE_BALL_SPEED,
  WAVE_SPEED_STEP,
  MAX_BASE_SPEED,
  MAX_BALL_SPEED,
  PULSE_FIRE_SPEED_MULT,
  CHRONO_SLOW_FACTOR,
  PADDLE_Z,
  PADDLE_BASE_WIDTH,
  PADDLE_WIDE_WIDTH,
  PADDLE_DEPTH,
  PADDLE_PULSE_LUNGE,
  BRICK_WIDTH,
  BRICK_DEPTH,
  BRICK_KIND,
  BUMPER_RADIUS,
  CAPSULE_TYPES,
  CAPSULE_ORDER,
  MAX_BALLS,
  MAX_BRICKS,
  MAX_BUMPERS,
  MAX_CAPSULES,
  MAX_LASERS,
  MAX_SPLIT_BEAMS,
  MAX_HAZARDS,
  MAX_LIVES,
  INITIAL_LIVES,
  MAX_COMBO_MULT,
  PULSE_COOLDOWN,
  PULSE_WINDOW,
  PULSE_FIRE_DURATION,
  PULSE_HITSTOP_SEC,
  SUPERNOVA_RADIUS,
  DEADLOCK_TIME_SEC,
  SHALLOW_ANGLE_LIMIT,
  BOSS_CORE_RADIUS,
  BOSS_ORBIT_RADIUS,
  BOSS_BLADE_HALF_W,
  BOSS_BLADE_HALF_D,
  BOSS_HAZARD_RADIUS,
  BOSS_DEATH_SLOWMO_SEC,
} from './constants.js';

const BRICK_HALF_W = BRICK_WIDTH * 0.5;
const BRICK_HALF_D = BRICK_DEPTH * 0.5;
const PADDLE_HALF_D = PADDLE_DEPTH * 0.5;
const SKIN_EPS = 1e-4;
const PADDLE_KEY_SPEED = 14.5;
const LASER_SPEED = 28.0;
const SPLIT_BEAM_SPEED = 26.0;
const CAPSULE_FALL_SPEED = 5.4;
const LASER_AUTO_INTERVAL = 0.38;

/** 确定性 32-bit 随机数生成器（供胶囊掉落与压测复现使用） */
export function createRng(seed = 0x17a2c901) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

/** 圆与圆的连续扫掠求交，结果写入预分配 out 对象（零 GC） */
function sweepCircleCircle(x0, z0, dx, dz, cx, cz, rSum, maxT, out) {
  const fx = x0 - cx;
  const fz = z0 - cz;
  const distSq = fx * fx + fz * fz;
  const rSq = rSum * rSum;

  if (distSq < rSq) {
    const d = Math.sqrt(distSq);
    if (d > 1e-7) {
      out.nx = fx / d;
      out.nz = fz / d;
      out.push = rSum - d + SKIN_EPS;
    } else {
      out.nx = 0;
      out.nz = 1;
      out.push = rSum + SKIN_EPS;
    }
    out.t = 0;
    return true;
  }

  const a = dx * dx + dz * dz;
  if (a < 1e-12) return false;
  const b = 2 * (fx * dx + fz * dz);
  if (b >= 0) return false;
  const c = distSq - rSq;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return false;

  const t = (-b - Math.sqrt(disc)) / (2 * a);
  if (t < 0 || t >= maxT) return false;

  const hx = x0 + dx * t - cx;
  const hz = z0 + dz * t - cz;
  const invLen = 1 / Math.max(Math.hypot(hx, hz), 1e-7);
  out.t = t;
  out.nx = hx * invLen;
  out.nz = hz * invLen;
  out.push = 0;
  return true;
}

/** 圆与轴对齐圆角矩形（闵可夫斯基和）的精确连续扫掠求交 */
function sweepCircleRoundedRect(x0, z0, dx, dz, cx, cz, hx, hz, r, maxT, out) {
  const qx = clamp(x0, cx - hx, cx + hx);
  const qz = clamp(z0, cz - hz, cz + hz);
  const ox = x0 - qx;
  const oz = z0 - qz;
  const d2 = ox * ox + oz * oz;

  if (d2 < r * r) {
    if (d2 > 1e-10) {
      const d = Math.sqrt(d2);
      out.nx = ox / d;
      out.nz = oz / d;
      out.push = r - d + SKIN_EPS;
    } else {
      const penX = hx - Math.abs(x0 - cx);
      const penZ = hz - Math.abs(z0 - cz);
      if (penX < penZ) {
        out.nx = x0 < cx ? -1 : 1;
        out.nz = 0;
        out.push = penX + r + SKIN_EPS;
      } else {
        out.nx = 0;
        out.nz = z0 < cz ? -1 : 1;
        out.push = penZ + r + SKIN_EPS;
      }
    }
    out.t = 0;
    return true;
  }

  let bestT = maxT;
  let bnx = 0;
  let bnz = 0;
  let hit = false;

  // 4 条平直扩展边
  if (dx > 1e-9) {
    const t = (cx - hx - r - x0) / dx;
    if (t >= 0 && t < bestT && Math.abs(z0 + dz * t - cz) <= hz) {
      bestT = t; bnx = -1; bnz = 0; hit = true;
    }
  } else if (dx < -1e-9) {
    const t = (cx + hx + r - x0) / dx;
    if (t >= 0 && t < bestT && Math.abs(z0 + dz * t - cz) <= hz) {
      bestT = t; bnx = 1; bnz = 0; hit = true;
    }
  }

  if (dz > 1e-9) {
    const t = (cz - hz - r - z0) / dz;
    if (t >= 0 && t < bestT && Math.abs(x0 + dx * t - cx) <= hx) {
      bestT = t; bnx = 0; bnz = -1; hit = true;
    }
  } else if (dz < -1e-9) {
    const t = (cz + hz + r - z0) / dz;
    if (t >= 0 && t < bestT && Math.abs(x0 + dx * t - cx) <= hx) {
      bestT = t; bnx = 0; bnz = 1; hit = true;
    }
  }

  // 4 个半径为 r 的四分之一圆角
  const a = dx * dx + dz * dz;
  if (a > 1e-12) {
    for (let sx = -1; sx <= 1; sx += 2) {
      for (let sz = -1; sz <= 1; sz += 2) {
        const kx = cx + sx * hx;
        const kz = cz + sz * hz;
        const fx = x0 - kx;
        const fz = z0 - kz;
        const b = 2 * (fx * dx + fz * dz);
        if (b >= 0) continue;
        const c = fx * fx + fz * fz - r * r;
        const disc = b * b - 4 * a * c;
        if (disc < 0) continue;
        const t = (-b - Math.sqrt(disc)) / (2 * a);
        if (t >= 0 && t < bestT) {
          const ex = x0 + dx * t - kx;
          const ez = z0 + dz * t - kz;
          const inv = 1 / Math.max(Math.hypot(ex, ez), 1e-7);
          bestT = t;
          bnx = ex * inv;
          bnz = ez * inv;
          hit = true;
        }
      }
    }
  }

  if (!hit) return false;
  out.t = bestT;
  out.nx = bnx;
  out.nz = bnz;
  out.push = 0;
  return true;
}

/** 圆与旋转 OBB（用于 Boss 4 片公转护盾扇叶）的精确扫掠求交 */
function sweepCircleRotatedRect(x0, z0, dx, dz, bx, bz, orbitAng, hx, hz, r, maxT, out) {
  // 与 bricksAndBoss.js 几何朝向完全对齐：本地 +X 为切向 (sin, -cos)，本地 +Z 为径向 (cos, sin)
  const tx = Math.sin(orbitAng);
  const tz = -Math.cos(orbitAng);
  const rx = Math.cos(orbitAng);
  const rz = Math.sin(orbitAng);

  const rx0 = x0 - bx;
  const rz0 = z0 - bz;
  const lx0 = rx0 * tx + rz0 * tz;
  const lz0 = rx0 * rx + rz0 * rz;
  const ldx = dx * tx + dz * tz;
  const ldz = dx * rx + dz * rz;

  if (!sweepCircleRoundedRect(lx0, lz0, ldx, ldz, 0, 0, hx, hz, r, maxT, out)) {
    return false;
  }
  const lnx = out.nx;
  const lnz = out.nz;
  out.nx = lnx * tx + lnz * rx;
  out.nz = lnx * tz + lnz * rz;
  return true;
}

/** 创建定长零 GC 物理世界状态 */
export function createWorldState(seed = 0x17a2c901) {
  const balls = [];
  for (let i = 0; i < MAX_BALLS; i += 1) {
    balls.push({
      id: 0,
      active: false,
      attached: false,
      attachOffset: 0,
      x: 0,
      z: PADDLE_Z - PADDLE_HALF_D - BALL_RADIUS - 0.04,
      vx: 0,
      vz: 0,
      spin: 0,
      firePierceTimer: 0,
      plasmaPierce: false,
      sincePaddleHit: 99,
      noBrickOrBossTimer: 0,
      shallowAngleTimer: 0,
      lastGuardBrickIdx: -1,
      lastGuardTimer: 0,
    });
  }

  const bricks = [];
  for (let i = 0; i < MAX_BRICKS; i += 1) {
    bricks.push({
      alive: false,
      kind: BRICK_KIND.STANDARD,
      x: 0,
      z: 0,
      hp: 1,
      maxHp: 1,
      colorIdx: 0,
      hitFlash: 0,
      chainFuse: -1,
      chainDamage: 0,
    });
  }

  const bumpers = [];
  for (let i = 0; i < MAX_BUMPERS; i += 1) {
    bumpers.push({ active: false, x: 0, z: 0, hitFlash: 0 });
  }

  const capsules = [];
  for (let i = 0; i < MAX_CAPSULES; i += 1) {
    capsules.push({ active: false, type: 'WIDE', x: 0, z: 0 });
  }

  const lasers = [];
  for (let i = 0; i < MAX_LASERS; i += 1) {
    lasers.push({ active: false, x: 0, z: 0 });
  }

  const splitBeams = [];
  for (let i = 0; i < MAX_SPLIT_BEAMS; i += 1) {
    splitBeams.push({ active: false, x: 0, z: 0, vx: 0, vz: 0, life: 0 });
  }

  const hazards = [];
  for (let i = 0; i < MAX_HAZARDS; i += 1) {
    hazards.push({ active: false, x: 0, z: 0, vx: 0, vz: 0 });
  }

  const bossBlades = [];
  for (let i = 0; i < 4; i += 1) {
    bossBlades.push({ hp: 0, maxHp: 4, hitFlash: 0 });
  }

  return {
    phase: 'title', // 'title' | 'playing' | 'gameover'
    wave: 1,
    waveName: 'TWIN WINGS',
    score: 0,
    lives: INITIAL_LIVES,
    combo: 0,
    comboMult: 1,
    maxCombo: 1,
    bricksBroken: 0,
    waveBricksTotal: 0,
    waveBricksAlive: 0,
    bossesDefeated: 0,
    nextBallId: 1,
    hitStopTimer: 0,
    dangerFlash: 0,
    pulseFlash: 0,
    shakeAmt: 0,
    invulnTimer: 0,
    timeSec: 0,
    rng: createRng(seed),
    paddle: {
      x: 0,
      vx: 0,
      halfWidth: PADDLE_BASE_WIDTH * 0.5,
      wingExtend: 0,
      turretRise: 0,
      pulseCooldown: 0,
      pulseEarlyWindow: 0,
      pulseAnimTimer: 0,
      pulseOffset: 0,
      pulseVisual: 0,
      laserFireTimer: 0,
    },
    buffs: {
      wide: 0,
      magnet: 0,
      laser: 0,
      pierce: 0,
      slow: 0,
      slowBlend: 0,
    },
    boss: {
      active: false,
      tier: 1,
      phase: 'idle', // 'idle' | 'active' | 'dying' | 'done'
      x: 0,
      z: -4.2,
      time: 0,
      orbitAngle: 0,
      orbitSpeed: 1.15,
      coreHp: 0,
      coreMaxHp: 18,
      coreHitFlash: 0,
      shieldHitFlash: 0,
      fireTimer: 2.4,
      deathTimer: 0,
      deathProgress: 0,
      deathBurstStep: 0,
      blades: bossBlades,
    },
    balls,
    bricks,
    bumpers,
    capsules,
    lasers,
    splitBeams,
    hazards,
  };
}

/** 计算当前波次的目标基础球速（平滑叠加时光缓流系数） */
export function getTargetBallSpeed(world, ball) {
  const waveBase = Math.min(MAX_BASE_SPEED, BASE_BALL_SPEED + (world.wave - 1) * WAVE_SPEED_STEP);
  const slowMult = 1.0 - (1.0 - CHRONO_SLOW_FACTOR) * world.buffs.slowBlend;
  const fireMult = ball.firePierceTimer > 0 ? PULSE_FIRE_SPEED_MULT : 1.0;
  return Math.min(MAX_BALL_SPEED, waveBase * slowMult * fireMult);
}

/** 清空本波所有动态弹射物/道具/激光/干扰弹并收敛全部限时 Buff */
export function clearTransientEntities(world) {
  for (let i = 0; i < MAX_CAPSULES; i += 1) world.capsules[i].active = false;
  for (let i = 0; i < MAX_LASERS; i += 1) world.lasers[i].active = false;
  for (let i = 0; i < MAX_SPLIT_BEAMS; i += 1) world.splitBeams[i].active = false;
  for (let i = 0; i < MAX_HAZARDS; i += 1) world.hazards[i].active = false;

  world.buffs.wide = 0;
  world.buffs.magnet = 0;
  world.buffs.laser = 0;
  world.buffs.pierce = 0;
  world.buffs.slow = 0;
  world.buffs.slowBlend = 0;

  world.paddle.wingExtend = 0;
  world.paddle.turretRise = 0;
  world.paddle.halfWidth = PADDLE_BASE_WIDTH * 0.5;
  world.paddle.pulseCooldown = 0;
  world.paddle.pulseEarlyWindow = 0;
  world.paddle.pulseAnimTimer = 0;
  world.paddle.pulseOffset = 0;
  world.paddle.pulseVisual = 0;
  world.paddle.laserFireTimer = 0;
}

/** 将一枚停泊待发弹球归位至挡板中心 */
export function resetSingleServedBall(world) {
  for (let i = 0; i < MAX_BALLS; i += 1) {
    world.balls[i].active = false;
    world.balls[i].attached = false;
    world.balls[i].firePierceTimer = 0;
    world.balls[i].plasmaPierce = false;
  }
  const b = world.balls[0];
  b.id = world.nextBallId++;
  b.active = true;
  b.attached = true;
  b.attachOffset = 0;
  b.x = world.paddle.x;
  b.z = PADDLE_Z - PADDLE_HALF_D - BALL_RADIUS - 0.04;
  b.vx = 0;
  b.vz = 0;
  b.spin = 0;
  b.firePierceTimer = 0;
  b.plasmaPierce = false;
  b.sincePaddleHit = 99;
  b.noBrickOrBossTimer = 0;
  b.shallowAngleTimer = 0;
  b.lastGuardBrickIdx = -1;
  b.lastGuardTimer = 0;
  world.combo = 0;
  world.comboMult = 1;
}

/** 将结构化波次规格装载到物理世界（同时清零残余实体） */
export function applyWaveSpec(world, spec) {
  clearTransientEntities(world);
  world.wave = spec.wave;
  world.waveName = spec.name;
  world.hitStopTimer = 0;
  world.invulnTimer = 0;

  for (let i = 0; i < MAX_BRICKS; i += 1) {
    const dst = world.bricks[i];
    if (i < spec.bricks.length) {
      const src = spec.bricks[i];
      dst.alive = true;
      dst.kind = src.kind;
      dst.x = src.x;
      dst.z = src.z;
      dst.hp = src.hp;
      dst.maxHp = src.hp;
      dst.colorIdx = src.colorIdx;
      dst.hitFlash = 0;
      dst.chainFuse = -1;
      dst.chainDamage = 0;
    } else {
      dst.alive = false;
      dst.chainFuse = -1;
    }
  }
  world.waveBricksTotal = spec.bricks.length;
  world.waveBricksAlive = spec.bricks.length;

  for (let i = 0; i < MAX_BUMPERS; i += 1) {
    const bm = world.bumpers[i];
    if (i < spec.bumpers.length) {
      bm.active = true;
      bm.x = spec.bumpers[i].x;
      bm.z = spec.bumpers[i].z;
      bm.hitFlash = 0;
    } else {
      bm.active = false;
      bm.hitFlash = 0;
    }
  }

  const boss = world.boss;
  if (spec.boss) {
    boss.active = true;
    boss.tier = spec.boss.tier;
    boss.phase = 'active';
    boss.x = 0;
    boss.z = -4.2;
    boss.time = 0;
    boss.orbitAngle = 0.35;
    boss.orbitSpeed = spec.boss.orbitSpeed;
    boss.coreHp = spec.boss.coreHp;
    boss.coreMaxHp = spec.boss.coreHp;
    boss.coreHitFlash = 0;
    boss.shieldHitFlash = 0;
    boss.fireTimer = spec.boss.fireInterval * 0.75;
    boss.deathTimer = 0;
    boss.deathProgress = 0;
    boss.deathBurstStep = 0;
    for (let i = 0; i < 4; i += 1) {
      boss.blades[i].hp = spec.boss.bladeHp;
      boss.blades[i].maxHp = spec.boss.bladeHp;
      boss.blades[i].hitFlash = 0;
    }
  } else {
    boss.active = false;
    boss.phase = 'idle';
    boss.coreHp = 0;
    for (let i = 0; i < 4; i += 1) boss.blades[i].hp = 0;
  }

  world.paddle.x = 0;
  world.paddle.vx = 0;
  resetSingleServedBall(world);
}

/** 计算停泊弹球的发射仰角（随挡板位置与吸附偏心距自然微调） */
export function computeServeAngle(world, ball) {
  return clamp(ball.attachOffset * 0.36 + world.paddle.x * 0.042, -0.62, 0.62);
}

const rayTmp = { t: 0, nx: 0, nz: 0, push: 0 };

/** 沿射线求首段碰撞点（用于双段虚线光学折射预览） */
function castPreviewRay(world, sx, sz, dirX, dirZ, maxDist, outHit) {
  let bestT = maxDist;
  let nx = 0;
  let nz = 1;
  let hitAny = false;

  const dx = dirX * maxDist;
  const dz = dirZ * maxDist;
  const wallX = ARENA_HALF_W - BALL_RADIUS;
  const wallTopZ = -ARENA_HALF_D + BALL_RADIUS;

  if (dx < -1e-7) {
    const t = (-wallX - sx) / dx;
    if (t >= 0 && t < bestT) { bestT = t; nx = 1; nz = 0; hitAny = true; }
  } else if (dx > 1e-7) {
    const t = (wallX - sx) / dx;
    if (t >= 0 && t < bestT) { bestT = t; nx = -1; nz = 0; hitAny = true; }
  }
  if (dz < -1e-7) {
    const t = (wallTopZ - sz) / dz;
    if (t >= 0 && t < bestT) { bestT = t; nx = 0; nz = 1; hitAny = true; }
  }

  for (let i = 0; i < MAX_BRICKS; i += 1) {
    const br = world.bricks[i];
    if (!br.alive) continue;
    if (sweepCircleRoundedRect(sx, sz, dx, dz, br.x, br.z, BRICK_HALF_W, BRICK_HALF_D, BALL_RADIUS, bestT, rayTmp)) {
      bestT = rayTmp.t; nx = rayTmp.nx; nz = rayTmp.nz; hitAny = true;
    }
  }
  for (let i = 0; i < MAX_BUMPERS; i += 1) {
    const bm = world.bumpers[i];
    if (!bm.active) continue;
    if (sweepCircleCircle(sx, sz, dx, dz, bm.x, bm.z, BUMPER_RADIUS + BALL_RADIUS, bestT, rayTmp)) {
      bestT = rayTmp.t; nx = rayTmp.nx; nz = rayTmp.nz; hitAny = true;
    }
  }
  if (world.boss.active && world.boss.phase === 'active') {
    const boss = world.boss;
    if (sweepCircleCircle(sx, sz, dx, dz, boss.x, boss.z, BOSS_CORE_RADIUS + BALL_RADIUS, bestT, rayTmp)) {
      bestT = rayTmp.t; nx = rayTmp.nx; nz = rayTmp.nz; hitAny = true;
    }
    for (let i = 0; i < 4; i += 1) {
      if (boss.blades[i].hp <= 0) continue;
      const ang = boss.orbitAngle + (i * Math.PI) / 2;
      const bx = boss.x + Math.cos(ang) * BOSS_ORBIT_RADIUS;
      const bz = boss.z + Math.sin(ang) * BOSS_ORBIT_RADIUS;
      if (sweepCircleRotatedRect(sx, sz, dx, dz, bx, bz, ang, BOSS_BLADE_HALF_W, BOSS_BLADE_HALF_D, BALL_RADIUS, bestT, rayTmp)) {
        bestT = rayTmp.t; nx = rayTmp.nx; nz = rayTmp.nz; hitAny = true;
      }
    }
  }

  outHit.hit = hitAny;
  outHit.x = sx + dx * bestT;
  outHit.z = sz + dz * bestT;
  outHit.nx = nx;
  outHit.nz = nz;
}

const aimSegTmp = { hit: false, x: 0, z: 0, nx: 0, nz: 0 };

/** 计算当前停泊弹球的双段光学折射预览顶点，写入 out（无停泊球返回 false） */
export function computeAimPreview(world, out) {
  let targetBall = null;
  for (let i = 0; i < MAX_BALLS; i += 1) {
    if (world.balls[i].active && world.balls[i].attached) {
      targetBall = world.balls[i];
      break;
    }
  }
  if (!targetBall) return false;

  const ang = computeServeAngle(world, targetBall);
  const d1x = Math.sin(ang);
  const d1z = -Math.cos(ang);

  castPreviewRay(world, targetBall.x, targetBall.z, d1x, d1z, 22.0, aimSegTmp);
  const p1x = aimSegTmp.x;
  const p1z = aimSegTmp.z;

  let p2x = p1x;
  let p2z = p1z;
  if (aimSegTmp.hit) {
    const dot = d1x * aimSegTmp.nx + d1z * aimSegTmp.nz;
    const d2x = d1x - 2 * dot * aimSegTmp.nx;
    const d2z = d1z - 2 * dot * aimSegTmp.nz;
    castPreviewRay(world, p1x + aimSegTmp.nx * 0.02, p1z + aimSegTmp.nz * 0.02, d2x, d2z, 5.2, aimSegTmp);
    p2x = aimSegTmp.x;
    p2z = aimSegTmp.z;
  }

  out.p0x = targetBall.x;
  out.p0z = targetBall.z;
  out.p1x = p1x;
  out.p1z = p1z;
  out.p2x = p2x;
  out.p2z = p2z;
  return true;
}

function pushEvent(events, type, x = 0, z = 0, extra = 0, extra2 = 0) {
  if (!events) return;
  events.push({ type, x, z, extra, extra2 });
}

function spawnCapsule(world, x, z, forcedType = null) {
  for (let i = 0; i < MAX_CAPSULES; i += 1) {
    const c = world.capsules[i];
    if (!c.active) {
      c.active = true;
      c.x = clamp(x, -ARENA_HALF_W + 0.8, ARENA_HALF_W - 0.8);
      c.z = z;
      if (forcedType && CAPSULE_TYPES[forcedType]) {
        c.type = forcedType;
      } else {
        const idx = Math.floor(world.rng() * CAPSULE_ORDER.length);
        c.type = CAPSULE_ORDER[idx];
      }
      return true;
    }
  }
  return false;
}

function spawnSplitBeam(world, x, z, vx, vz) {
  for (let i = 0; i < MAX_SPLIT_BEAMS; i += 1) {
    const sb = world.splitBeams[i];
    if (!sb.active) {
      sb.active = true;
      sb.x = x;
      sb.z = z;
      sb.vx = vx;
      sb.vz = vz;
      sb.life = 0.72;
      return;
    }
  }
}

function fireTwinLasers(world, events) {
  const lx = world.paddle.x - (world.paddle.halfWidth - 0.32);
  const rx = world.paddle.x + (world.paddle.halfWidth - 0.32);
  const lz = PADDLE_Z - world.paddle.pulseOffset - 0.45;
  let fired = 0;
  for (let side = 0; side < 2; side += 1) {
    const px = side === 0 ? lx : rx;
    for (let i = 0; i < MAX_LASERS; i += 1) {
      const l = world.lasers[i];
      if (!l.active) {
        l.active = true;
        l.x = px;
        l.z = lz;
        fired += 1;
        break;
      }
    }
  }
  if (fired > 0) pushEvent(events, 'laserFire', world.paddle.x, lz);
}

/** 激活 6 种能量胶囊之一（全部平滑可逆） */
export function applyCapsuleBuff(world, type, events) {
  const cfg = CAPSULE_TYPES[type];
  if (!cfg) return;

  if (type === 'WIDE') {
    world.buffs.wide = cfg.duration;
  } else if (type === 'MAGNET') {
    world.buffs.magnet = cfg.duration;
  } else if (type === 'LASER') {
    world.buffs.laser = cfg.duration;
    world.paddle.laserFireTimer = 0.08;
  } else if (type === 'PIERCE') {
    world.buffs.pierce = cfg.duration;
    for (let i = 0; i < MAX_BALLS; i += 1) {
      if (world.balls[i].active) world.balls[i].plasmaPierce = true;
    }
  } else if (type === 'SLOW') {
    world.buffs.slow = cfg.duration;
  } else if (type === 'MULTI') {
    // 选择在场最活跃弹球分裂出最多 2 枚新球（全局硬上限 MAX_BALLS = 9）
    let activeCount = 0;
    let source = null;
    for (let i = 0; i < MAX_BALLS; i += 1) {
      const b = world.balls[i];
      if (b.active) {
        activeCount += 1;
        if (!source || (!b.attached && source.attached) || b.z < source.z) {
          source = b;
        }
      }
    }
    if (activeCount >= MAX_BALLS || !source) {
      world.score += 600;
    } else {
      const baseSpd = getTargetBallSpeed(world, source);
      let baseAng = Math.atan2(source.vx, -source.vz);
      if (source.attached) {
        baseAng = computeServeAngle(world, source);
        source.attached = false;
        source.vx = Math.sin(baseAng) * baseSpd;
        source.vz = -Math.cos(baseAng) * baseSpd;
      }
      const offsets = [-0.42, 0.42];
      for (let k = 0; k < offsets.length; k += 1) {
        if (activeCount >= MAX_BALLS) break;
        for (let i = 0; i < MAX_BALLS; i += 1) {
          const nb = world.balls[i];
          if (!nb.active) {
            const ang = baseAng + offsets[k];
            nb.id = world.nextBallId++;
            nb.active = true;
            nb.attached = false;
            nb.attachOffset = 0;
            nb.x = clamp(source.x + Math.sin(ang) * 0.12, -ARENA_HALF_W + BALL_RADIUS + 0.05, ARENA_HALF_W - BALL_RADIUS - 0.05);
            nb.z = clamp(source.z - Math.cos(ang) * 0.12, -ARENA_HALF_D + BALL_RADIUS + 0.05, PADDLE_Z - 0.8);
            nb.vx = Math.sin(ang) * baseSpd;
            nb.vz = -Math.cos(ang) * baseSpd;
            nb.spin = source.spin * 0.5;
            nb.firePierceTimer = source.firePierceTimer;
            nb.plasmaPierce = world.buffs.pierce > 0;
            nb.sincePaddleHit = 99;
            nb.noBrickOrBossTimer = 0;
            nb.shallowAngleTimer = 0;
            nb.lastGuardBrickIdx = -1;
            nb.lastGuardTimer = 0;
            activeCount += 1;
            break;
          }
        }
      }
    }
  }
  pushEvent(events, 'capsulePick', world.paddle.x, PADDLE_Z, CAPSULE_ORDER.indexOf(type));
}

function addComboScore(world, basePts) {
  world.combo += 1;
  world.comboMult = Math.min(MAX_COMBO_MULT, 1 + Math.floor(world.combo / 3));
  if (world.combo > world.maxCombo) world.maxCombo = world.combo;
  world.score += basePts * world.comboMult;
}

/** 统一处理晶砖受损、碎裂、超新星级联引信与胶囊掉落 */
function damageBrick(world, idx, dmg, events, fromSupernova = false) {
  const br = world.bricks[idx];
  if (!br || !br.alive) return false;

  br.hp -= dmg;
  br.hitFlash = 1.0;

  if (br.hp > 0) {
    pushEvent(events, 'brickCrack', br.x, br.z, br.kind, br.colorIdx);
    return false;
  }

  br.alive = false;
  br.chainFuse = -1;
  world.waveBricksAlive = Math.max(0, world.waveBricksAlive - 1);
  world.bricksBroken += 1;

  const basePts = br.kind === BRICK_KIND.TITANIUM ? 160
    : br.kind === BRICK_KIND.SUPERNOVA ? 240
    : br.kind === BRICK_KIND.SPLITTER ? 140
    : 100;
  addComboScore(world, basePts);
  pushEvent(events, 'brickBreak', br.x, br.z, br.kind, br.colorIdx);

  // 超新星砖：触发半径 3.4m 延时径向十字+圆域连锁爆破（无递归栈风险）
  if (br.kind === BRICK_KIND.SUPERNOVA) {
    world.shakeAmt = Math.min(0.45, Math.max(world.shakeAmt, 0.28));
    pushEvent(events, 'supernova', br.x, br.z);
    for (let j = 0; j < MAX_BRICKS; j += 1) {
      if (j === idx) continue;
      const other = world.bricks[j];
      if (!other.alive) continue;
      const dist = Math.hypot(other.x - br.x, other.z - br.z);
      if (dist <= SUPERNOVA_RADIUS) {
        const fuse = Math.max(0.016, dist * 0.032);
        if (other.chainFuse < 0 || fuse < other.chainFuse) {
          other.chainFuse = fuse;
          other.chainDamage = Math.max(other.chainDamage, 3);
        }
      }
    }
  }

  // 胶囊掉率（钛砖 34%、普通/分光 16%、超新星 24%，连爆略控防刷屏）
  const dropProb = fromSupernova ? 0.12
    : br.kind === BRICK_KIND.TITANIUM ? 0.34
    : br.kind === BRICK_KIND.SUPERNOVA ? 0.24
    : 0.16;
  if (world.rng() < dropProb) {
    spawnCapsule(world, br.x, br.z);
  }
  return true;
}

/** 统一处理 Boss 护盾扇叶与核心受击 */
function damageBossBlade(world, bladeIdx, dmg, hitX, hitZ, events) {
  const boss = world.boss;
  if (!boss.active || boss.phase !== 'active') return;
  const bl = boss.blades[bladeIdx];
  if (!bl || bl.hp <= 0) return;

  bl.hp = Math.max(0, bl.hp - dmg);
  bl.hitFlash = 1.0;
  boss.shieldHitFlash = 1.0;
  addComboScore(world, 180);
  pushEvent(events, 'bossBladeHit', hitX, hitZ, bladeIdx, bl.hp);

  if (bl.hp === 0) {
    world.shakeAmt = Math.min(0.45, Math.max(world.shakeAmt, 0.24));
    pushEvent(events, 'bossBladeBreak', hitX, hitZ, bladeIdx);
    spawnCapsule(world, hitX, hitZ);
  }
}

function damageBossCore(world, dmg, hitX, hitZ, events) {
  const boss = world.boss;
  if (!boss.active || boss.phase !== 'active') return;
  boss.coreHp = Math.max(0, boss.coreHp - dmg);
  boss.coreHitFlash = 1.0;
  addComboScore(world, 260);
  pushEvent(events, 'bossCoreHit', hitX, hitZ, boss.coreHp, boss.coreMaxHp);

  if (boss.coreHp <= 0) {
    boss.phase = 'dying';
    boss.deathTimer = BOSS_DEATH_SLOWMO_SEC;
    boss.deathProgress = 0;
    boss.deathBurstStep = 0;
    world.shakeAmt = 0.42;
    for (let i = 0; i < MAX_HAZARDS; i += 1) world.hazards[i].active = false;
    pushEvent(events, 'bossDefeatStart', boss.x, boss.z, boss.tier);
  }
}

function ignitePulseFireBall(world, ball, events) {
  ball.firePierceTimer = PULSE_FIRE_DURATION;
  const spd = getTargetBallSpeed(world, ball);
  const curSpd = Math.max(Math.hypot(ball.vx, ball.vz), 1e-5);
  ball.vx = (ball.vx / curSpd) * spd;
  ball.vz = (ball.vz / curSpd) * spd;
  world.hitStopTimer = PULSE_HITSTOP_SEC;
  world.pulseFlash = 1.0;
  world.shakeAmt = Math.min(0.45, Math.max(world.shakeAmt, 0.22));
  pushEvent(events, 'pulseIgnite', ball.x, ball.z);
}

/** 对齐速度向量至目标标量速率并保持非零健康倾角 */
function normalizeBallSpeed(world, ball) {
  const target = getTargetBallSpeed(world, ball);
  const cur = Math.hypot(ball.vx, ball.vz);
  if (cur < 1e-5) {
    ball.vx = 0;
    ball.vz = -target;
    return;
  }
  const s = target / cur;
  ball.vx *= s;
  ball.vz *= s;
}

const ccdTmp = { t: 0, nx: 0, nz: 0, push: 0 };

/** 执行单个 1/120s 物理固定子步（无 GC，支持外置 Boss 运动学步进函数） */
export function stepWorldSubstep(world, input, dt, events, stepBossFn = null) {
  if (world.phase === 'gameover') return;

  // 衰减视觉反馈计时（不阻塞）
  world.dangerFlash = Math.max(0, world.dangerFlash - dt * 2.8);
  world.pulseFlash = Math.max(0, world.pulseFlash - dt * 5.2);
  world.shakeAmt = Math.max(0, world.shakeAmt - dt * 1.8);
  world.invulnTimer = Math.max(0, world.invulnTimer - dt);

  // 打击顿帧期间冻结刚体运动，保持短暂冲击定格（R5.3）
  if (world.hitStopTimer > 0) {
    world.hitStopTimer = Math.max(0, world.hitStopTimer - dt);
    return;
  }

  // Boss 0.6s 慢动作彩晶解体时间膨胀
  const timeScale = (world.boss.active && world.boss.phase === 'dying') ? 0.28 : 1.0;
  const simDt = dt * timeScale;
  world.timeSec += simDt;

  // 1. 更新 6 种限时胶囊平滑可逆状态
  const buffs = world.buffs;
  const pad = world.paddle;

  if (buffs.wide > 0) buffs.wide = Math.max(0, buffs.wide - simDt);
  const wideTarget = buffs.wide > 0 ? 1 : 0;
  pad.wingExtend += (wideTarget - pad.wingExtend) * Math.min(1, simDt * 7.5);
  if (Math.abs(wideTarget - pad.wingExtend) < 0.002) pad.wingExtend = wideTarget;
  pad.halfWidth = (PADDLE_BASE_WIDTH + (PADDLE_WIDE_WIDTH - PADDLE_BASE_WIDTH) * pad.wingExtend) * 0.5;

  if (buffs.magnet > 0) {
    buffs.magnet = Math.max(0, buffs.magnet - simDt);
    if (buffs.magnet === 0) {
      // 磁吸到期平滑释放停泊球，不残留粘连
      for (let i = 0; i < MAX_BALLS; i += 1) {
        const b = world.balls[i];
        if (b.active && b.attached && world.phase === 'playing') {
          const ang = computeServeAngle(world, b);
          const spd = getTargetBallSpeed(world, b);
          b.attached = false;
          b.vx = Math.sin(ang) * spd;
          b.vz = -Math.cos(ang) * spd;
          b.sincePaddleHit = 0;
        }
      }
    }
  }

  if (buffs.laser > 0) buffs.laser = Math.max(0, buffs.laser - simDt);
  const laserTarget = buffs.laser > 0 ? 1 : 0;
  pad.turretRise += (laserTarget - pad.turretRise) * Math.min(1, simDt * 8.0);
  if (Math.abs(laserTarget - pad.turretRise) < 0.002) pad.turretRise = laserTarget;

  if (buffs.pierce > 0) {
    buffs.pierce = Math.max(0, buffs.pierce - simDt);
    if (buffs.pierce === 0) {
      for (let i = 0; i < MAX_BALLS; i += 1) world.balls[i].plasmaPierce = false;
    }
  }

  if (buffs.slow > 0) buffs.slow = Math.max(0, buffs.slow - simDt);
  const slowTarget = buffs.slow > 0 ? 1 : 0;
  buffs.slowBlend += (slowTarget - buffs.slowBlend) * Math.min(1, simDt * 5.0);
  if (Math.abs(slowTarget - buffs.slowBlend) < 0.001) buffs.slowBlend = slowTarget;

  // 2. 挡板移动与横向速度采样（键鼠双模无缝切换）
  const prevPadX = pad.x;
  const maxPadX = ARENA_HALF_W - pad.halfWidth;
  if (input && typeof input.targetX === 'number' && Number.isFinite(input.targetX)) {
    const desired = clamp(input.targetX, -maxPadX, maxPadX);
    pad.x += (desired - pad.x) * Math.min(1, simDt * 42.0);
  } else if (input && input.moveDir) {
    pad.x = clamp(pad.x + input.moveDir * PADDLE_KEY_SPEED * simDt, -maxPadX, maxPadX);
  } else {
    pad.x = clamp(pad.x, -maxPadX, maxPadX);
  }
  const instVx = simDt > 1e-6 ? (pad.x - prevPadX) / simDt : 0;
  pad.vx += (clamp(instVx, -26, 26) - pad.vx) * Math.min(1, simDt * 28.0);

  // 3. 能量猛击冷却、前推复位与发球/激光触发
  pad.pulseCooldown = Math.max(0, pad.pulseCooldown - simDt);
  pad.pulseEarlyWindow = Math.max(0, pad.pulseEarlyWindow - simDt);
  pad.pulseVisual = Math.max(0, pad.pulseVisual - simDt * 3.8);
  if (pad.pulseAnimTimer > 0) {
    pad.pulseAnimTimer = Math.max(0, pad.pulseAnimTimer - simDt);
    const elapsed = 0.27 - pad.pulseAnimTimer;
    if (elapsed < 0.09) {
      pad.pulseOffset = (elapsed / 0.09) * PADDLE_PULSE_LUNGE;
    } else {
      pad.pulseOffset = Math.max(0, (1 - (elapsed - 0.09) / 0.18) * PADDLE_PULSE_LUNGE);
    }
  } else {
    pad.pulseOffset = 0;
  }

  let hasAttached = false;
  for (let i = 0; i < MAX_BALLS; i += 1) {
    if (world.balls[i].active && world.balls[i].attached) {
      hasAttached = true;
      break;
    }
  }

  if (input && input.actionPressed) {
    input.actionPressed = false;
    if (hasAttached) {
      if (world.phase === 'title') world.phase = 'playing';
      for (let i = 0; i < MAX_BALLS; i += 1) {
        const b = world.balls[i];
        if (b.active && b.attached) {
          const ang = computeServeAngle(world, b);
          const spd = getTargetBallSpeed(world, b);
          b.attached = false;
          b.vx = Math.sin(ang) * spd;
          b.vz = -Math.cos(ang) * spd;
          b.spin = clamp(pad.vx * 0.18, -3.8, 3.8);
          b.sincePaddleHit = 0;
          b.noBrickOrBossTimer = 0;
          b.shallowAngleTimer = 0;
        }
      }
      pushEvent(events, 'launch', pad.x, PADDLE_Z - 0.5);
    } else if (world.phase === 'playing') {
      if (pad.pulseCooldown <= 0) {
        pad.pulseCooldown = PULSE_COOLDOWN;
        pad.pulseEarlyWindow = PULSE_WINDOW;
        pad.pulseAnimTimer = 0.27;
        pad.pulseVisual = 1.0;
        pushEvent(events, 'pulseSwing', pad.x, PADDLE_Z - 0.4);

        // 后置 90ms 黄金窗口：刚触板飞出的球立即点燃为 2.2s 炽金贯穿火球
        for (let i = 0; i < MAX_BALLS; i += 1) {
          const b = world.balls[i];
          if (b.active && !b.attached && b.sincePaddleHit <= PULSE_WINDOW && b.z > PADDLE_Z - 2.6 && b.vz < 0) {
            ignitePulseFireBall(world, b, events);
            break;
          }
        }
      }
      if (buffs.laser > 0 && pad.laserFireTimer <= 0.18) {
        fireTwinLasers(world, events);
        pad.laserFireTimer = LASER_AUTO_INTERVAL;
      }
    }
  }

  // 双联激光自动齐射
  if (world.phase === 'playing' && buffs.laser > 0) {
    pad.laserFireTimer -= simDt;
    if (pad.laserFireTimer <= 0) {
      fireTwinLasers(world, events);
      pad.laserFireTimer = LASER_AUTO_INTERVAL;
    }
  }

  // 4. 更新砖块受击闪光与超新星延时连爆引信
  for (let i = 0; i < MAX_BRICKS; i += 1) {
    const br = world.bricks[i];
    if (!br.alive) continue;
    if (br.hitFlash > 0) br.hitFlash = Math.max(0, br.hitFlash - simDt * 6.5);
    if (br.chainFuse > 0) {
      br.chainFuse -= simDt;
      if (br.chainFuse <= 0) {
        const dmg = br.chainDamage || 3;
        br.chainFuse = -1;
        br.chainDamage = 0;
        damageBrick(world, i, dmg, events, true);
      }
    }
  }
  for (let i = 0; i < MAX_BUMPERS; i += 1) {
    if (world.bumpers[i].hitFlash > 0) {
      world.bumpers[i].hitFlash = Math.max(0, world.bumpers[i].hitFlash - simDt * 5.8);
    }
  }

  // 5. 更新 Boss 运动学、扇叶旋转与解体慢动作
  if (world.boss.active && typeof stepBossFn === 'function') {
    stepBossFn(world, dt, simDt, events);
  }

  // 6. 更新双联激光与分光高能光束
  const topWallZ = -ARENA_HALF_D + 0.1;
  for (let i = 0; i < MAX_LASERS; i += 1) {
    const l = world.lasers[i];
    if (!l.active) continue;
    l.z -= LASER_SPEED * simDt;
    if (l.z < topWallZ) {
      l.active = false;
      continue;
    }

    // 激光拦截 Boss 红光干扰弹
    let consumed = false;
    for (let h = 0; h < MAX_HAZARDS; h += 1) {
      const hz = world.hazards[h];
      if (!hz.active) continue;
      if (Math.hypot(l.x - hz.x, l.z - hz.z) <= BOSS_HAZARD_RADIUS + 0.24) {
        hz.active = false;
        l.active = false;
        world.score += 150;
        pushEvent(events, 'hazardBreak', hz.x, hz.z);
        consumed = true;
        break;
      }
    }
    if (consumed) continue;

    // 激光击砖
    for (let bIdx = 0; bIdx < MAX_BRICKS; bIdx += 1) {
      const br = world.bricks[bIdx];
      if (!br.alive) continue;
      if (Math.abs(l.x - br.x) <= BRICK_HALF_W + 0.08 && Math.abs(l.z - br.z) <= BRICK_HALF_D + 0.35) {
        l.active = false;
        damageBrick(world, bIdx, 1, events);
        consumed = true;
        break;
      }
    }
    if (consumed) continue;

    // 激光击中 Boss 扇叶或核心
    if (world.boss.active && world.boss.phase === 'active') {
      const boss = world.boss;
      for (let k = 0; k < 4; k += 1) {
        if (boss.blades[k].hp <= 0) continue;
        const ang = boss.orbitAngle + (k * Math.PI) / 2;
        const bx = boss.x + Math.cos(ang) * BOSS_ORBIT_RADIUS;
        const bz = boss.z + Math.sin(ang) * BOSS_ORBIT_RADIUS;
        if (Math.hypot(l.x - bx, l.z - bz) <= BOSS_BLADE_HALF_W + 0.16) {
          l.active = false;
          damageBossBlade(world, k, 1, l.x, l.z, events);
          consumed = true;
          break;
        }
      }
      if (!consumed && Math.hypot(l.x - boss.x, l.z - boss.z) <= BOSS_CORE_RADIUS + 0.14) {
        l.active = false;
        damageBossCore(world, 1, l.x, l.z, events);
      }
    }
  }

  for (let i = 0; i < MAX_SPLIT_BEAMS; i += 1) {
    const sb = world.splitBeams[i];
    if (!sb.active) continue;
    sb.life -= simDt;
    sb.x += sb.vx * simDt;
    sb.z += sb.vz * simDt;
    if (sb.life <= 0 || Math.abs(sb.x) > ARENA_HALF_W || sb.z < -ARENA_HALF_D || sb.z > ARENA_HALF_D) {
      sb.active = false;
      continue;
    }
    for (let bIdx = 0; bIdx < MAX_BRICKS; bIdx += 1) {
      const br = world.bricks[bIdx];
      if (!br.alive) continue;
      if (Math.abs(sb.x - br.x) <= BRICK_HALF_W + 0.12 && Math.abs(sb.z - br.z) <= BRICK_HALF_D + 0.18) {
        sb.active = false;
        damageBrick(world, bIdx, 1, events);
        break;
      }
    }
  }

  // 7. 更新能量胶囊下落与挡板拾取
  const padCurZ = PADDLE_Z - pad.pulseOffset;
  for (let i = 0; i < MAX_CAPSULES; i += 1) {
    const cap = world.capsules[i];
    if (!cap.active) continue;
    cap.z += CAPSULE_FALL_SPEED * simDt;
    if (Math.abs(cap.x - pad.x) <= pad.halfWidth + 0.42 && Math.abs(cap.z - padCurZ) <= PADDLE_HALF_D + 0.42) {
      cap.active = false;
      applyCapsuleBuff(world, cap.type, events);
      continue;
    }
    if (cap.z > ARENA_HALF_D + 1.0) cap.active = false;
  }

  // 8. 更新 Boss 红光干扰弹下落与拦截/扣血
  for (let i = 0; i < MAX_HAZARDS; i += 1) {
    const hz = world.hazards[i];
    if (!hz.active) continue;
    hz.x += hz.vx * simDt;
    hz.z += hz.vz * simDt;
    if (Math.abs(hz.x) > ARENA_HALF_W - BOSS_HAZARD_RADIUS) {
      hz.x = clamp(hz.x, -ARENA_HALF_W + BOSS_HAZARD_RADIUS, ARENA_HALF_W - BOSS_HAZARD_RADIUS);
      hz.vx = -hz.vx;
    }
    if (Math.abs(hz.x - pad.x) <= pad.halfWidth + BOSS_HAZARD_RADIUS && Math.abs(hz.z - padCurZ) <= PADDLE_HALF_D + BOSS_HAZARD_RADIUS) {
      hz.active = false;
      if (world.invulnTimer <= 0) {
        world.lives = Math.max(0, world.lives - 1);
        world.invulnTimer = 1.25;
        world.dangerFlash = 1.0;
        world.shakeAmt = 0.30;
        world.combo = 0;
        world.comboMult = 1;
        pushEvent(events, 'hazardHitPaddle', pad.x, padCurZ, world.lives);
        if (world.lives <= 0) {
          world.phase = 'gameover';
          pushEvent(events, 'gameOver', pad.x, padCurZ);
          return;
        }
      }
      continue;
    }
    if (hz.z > ARENA_HALF_D + 1.2) hz.active = false;
  }

  // 9. 更新全部在场弹球：Magnus 恒速旋转 + 扫掠 CCD（每子步最多 4 次反射）
  const wallLimitX = ARENA_HALF_W - BALL_RADIUS;
  const wallLimitTopZ = -ARENA_HALF_D + BALL_RADIUS;
  let activeBallCount = 0;

  for (let bi = 0; bi < MAX_BALLS; bi += 1) {
    const ball = world.balls[bi];
    if (!ball.active) continue;
    activeBallCount += 1;

    if (ball.firePierceTimer > 0) {
      ball.firePierceTimer = Math.max(0, ball.firePierceTimer - simDt);
    }
    if (ball.lastGuardTimer > 0) {
      ball.lastGuardTimer = Math.max(0, ball.lastGuardTimer - simDt);
      if (ball.lastGuardTimer === 0) ball.lastGuardBrickIdx = -1;
    }

    if (ball.attached) {
      ball.attachOffset = clamp(ball.attachOffset, -pad.halfWidth + 0.38, pad.halfWidth - 0.38);
      ball.x = pad.x + ball.attachOffset;
      ball.z = padCurZ - PADDLE_HALF_D - BALL_RADIUS - 0.04;
      continue;
    }

    ball.sincePaddleHit += simDt;
    ball.noBrickOrBossTimer += simDt;

    // 侧旋香蕉球（Magnus Curve）：纯二维正交旋转矩阵守恒标量速度，绝不失控加速
    if (Math.abs(ball.spin) > 0.02) {
      const dTheta = ball.spin * 0.22 * simDt;
      const c = Math.cos(dTheta);
      const s = Math.sin(dTheta);
      const nvx = ball.vx * c - ball.vz * s;
      const nvz = ball.vx * s + ball.vz * c;
      ball.vx = nvx;
      ball.vz = nvz;
      ball.spin *= Math.exp(-simDt * 0.85);
    }
    normalizeBallSpeed(world, ball);

    // 浅角横跳监测与 12 秒防卡死守护
    const curSpd = Math.hypot(ball.vx, ball.vz);
    if (Math.abs(ball.vz) / Math.max(curSpd, 1e-5) < SHALLOW_ANGLE_LIMIT) {
      ball.shallowAngleTimer += simDt;
    } else {
      ball.shallowAngleTimer = Math.max(0, ball.shallowAngleTimer - simDt * 0.6);
    }

    if (ball.noBrickOrBossTimer >= DEADLOCK_TIME_SEC || ball.shallowAngleTimer >= 3.2) {
      ball.noBrickOrBossTimer = 0;
      ball.shallowAngleTimer = 0;
      const signZ = ball.vz >= 0 ? (ball.z > 2.5 ? -1 : 1) : -1;
      const minVz = curSpd * 0.38;
      const targetVz = signZ * Math.max(Math.abs(ball.vz), minVz);
      const remVx = Math.sqrt(Math.max(0.01, curSpd * curSpd - targetVz * targetVz));
      ball.vx = (ball.vx >= 0 ? 1 : -1) * remVx;
      ball.vz = targetVz;
      pushEvent(events, 'deadlockNudge', ball.x, ball.z);
    }

    let remT = 1.0;
    for (let iter = 0; iter < 4 && remT > 1e-5; iter += 1) {
      const dx = ball.vx * simDt * remT;
      const dz = ball.vz * simDt * remT;
      let bestT = 1.0;
      let hitKind = 0; // 1 wallL, 2 wallR, 3 wallTop, 4 paddle, 5 brick, 6 bumper, 7 bossBlade, 8 bossCore, 9 hazard
      let hitIdx = -1;
      let hnx = 0;
      let hnz = 0;
      let hPush = 0;

      // 三面护轨内壁
      if (dx < -1e-9) {
        const t = (-wallLimitX - ball.x) / dx;
        if (t >= 0 && t < bestT) { bestT = t; hitKind = 1; hnx = 1; hnz = 0; hPush = 0; }
      } else if (dx > 1e-9) {
        const t = (wallLimitX - ball.x) / dx;
        if (t >= 0 && t < bestT) { bestT = t; hitKind = 2; hnx = -1; hnz = 0; hPush = 0; }
      }
      if (dz < -1e-9) {
        const t = (wallLimitTopZ - ball.z) / dz;
        if (t >= 0 && t < bestT) { bestT = t; hitKind = 3; hnx = 0; hnz = 1; hPush = 0; }
      }

      // 挡板（仅在下行或近板时求交）
      if (ball.vz > -1.0 && ball.z > padCurZ - 2.4 && ball.z < padCurZ + 1.4) {
        if (sweepCircleRoundedRect(ball.x, ball.z, dx, dz, pad.x, padCurZ, pad.halfWidth, PADDLE_HALF_D, BALL_RADIUS, bestT, ccdTmp)) {
          bestT = ccdTmp.t; hitKind = 4; hnx = ccdTmp.nx; hnz = ccdTmp.nz; hPush = ccdTmp.push;
        }
      }

      // 存活晶砖
      for (let i = 0; i < MAX_BRICKS; i += 1) {
        const br = world.bricks[i];
        if (!br.alive) continue;
        if (i === ball.lastGuardBrickIdx && ball.lastGuardTimer > 0) continue;
        if (sweepCircleRoundedRect(ball.x, ball.z, dx, dz, br.x, br.z, BRICK_HALF_W, BRICK_HALF_D, BALL_RADIUS, bestT, ccdTmp)) {
          bestT = ccdTmp.t; hitKind = 5; hitIdx = i; hnx = ccdTmp.nx; hnz = ccdTmp.nz; hPush = ccdTmp.push;
        }
      }

      // 磁力霓虹碰柱
      for (let i = 0; i < MAX_BUMPERS; i += 1) {
        const bm = world.bumpers[i];
        if (!bm.active) continue;
        if (sweepCircleCircle(ball.x, ball.z, dx, dz, bm.x, bm.z, BUMPER_RADIUS + BALL_RADIUS, bestT, ccdTmp)) {
          bestT = ccdTmp.t; hitKind = 6; hitIdx = i; hnx = ccdTmp.nx; hnz = ccdTmp.nz; hPush = ccdTmp.push;
        }
      }

      // 棱镜哨兵 Boss 扇叶与核心
      if (world.boss.active && world.boss.phase === 'active') {
        const boss = world.boss;
        for (let k = 0; k < 4; k += 1) {
          if (boss.blades[k].hp <= 0) continue;
          const ang = boss.orbitAngle + (k * Math.PI) / 2;
          const bx = boss.x + Math.cos(ang) * BOSS_ORBIT_RADIUS;
          const bz = boss.z + Math.sin(ang) * BOSS_ORBIT_RADIUS;
          if (sweepCircleRotatedRect(ball.x, ball.z, dx, dz, bx, bz, ang, BOSS_BLADE_HALF_W, BOSS_BLADE_HALF_D, BALL_RADIUS, bestT, ccdTmp)) {
            bestT = ccdTmp.t; hitKind = 7; hitIdx = k; hnx = ccdTmp.nx; hnz = ccdTmp.nz; hPush = ccdTmp.push;
          }
        }
        if (sweepCircleCircle(ball.x, ball.z, dx, dz, boss.x, boss.z, BOSS_CORE_RADIUS + BALL_RADIUS, bestT, ccdTmp)) {
          bestT = ccdTmp.t; hitKind = 8; hitIdx = 0; hnx = ccdTmp.nx; hnz = ccdTmp.nz; hPush = ccdTmp.push;
        }
      }

      // 弹球凌空击碎 Boss 红光干扰弹
      for (let h = 0; h < MAX_HAZARDS; h += 1) {
        const hz = world.hazards[h];
        if (!hz.active) continue;
        if (sweepCircleCircle(ball.x, ball.z, dx, dz, hz.x, hz.z, BOSS_HAZARD_RADIUS + BALL_RADIUS, bestT, ccdTmp)) {
          bestT = ccdTmp.t; hitKind = 9; hitIdx = h; hnx = ccdTmp.nx; hnz = ccdTmp.nz; hPush = 0;
        }
      }

      if (hitKind === 0) {
        ball.x += dx;
        ball.z += dz;
        remT = 0;
        break;
      }

      // 推进至碰撞点并推出法线皮肤偏移
      ball.x += dx * bestT + hnx * (hPush + SKIN_EPS);
      ball.z += dz * bestT + hnz * (hPush + SKIN_EPS);
      remT *= Math.max(0, 1.0 - bestT);

      const isFire = ball.firePierceTimer > 0;
      const isPierce = isFire || ball.plasmaPierce;

      if (hitKind === 1 || hitKind === 2 || hitKind === 3) {
        const dot = ball.vx * hnx + ball.vz * hnz;
        if (dot < 0) {
          ball.vx -= 2 * dot * hnx;
          ball.vz -= 2 * dot * hnz;
        }
        ball.spin *= 0.65;
        pushEvent(events, 'wallHit', ball.x, ball.z, hitKind);
      } else if (hitKind === 4) {
        // 挡板反弹（含蓝磁吸附、侧旋香蕉球与黄金窗口能量猛击）
        world.combo = 0;
        world.comboMult = 1;
        ball.sincePaddleHit = 0;
        const u = clamp((ball.x - pad.x) / Math.max(pad.halfWidth, 0.5), -1, 1);

        if (buffs.magnet > 0 && !isFire && pad.pulseEarlyWindow <= 0) {
          ball.attached = true;
          ball.attachOffset = clamp(ball.x - pad.x, -pad.halfWidth + 0.38, pad.halfWidth - 0.38);
          ball.vx = 0;
          ball.vz = 0;
          ball.spin = 0;
          pushEvent(events, 'magnetCatch', ball.x, padCurZ);
          remT = 0;
          break;
        }

        const outAng = u * 1.06;
        const spd = getTargetBallSpeed(world, ball);
        ball.vx = Math.sin(outAng) * spd;
        ball.vz = -Math.max(Math.cos(outAng), 0.35) * spd;
        normalizeBallSpeed(world, ball);
        ball.spin = clamp(ball.spin * 0.35 + pad.vx * 0.24, -5.5, 5.5);
        ball.z = Math.min(ball.z, padCurZ - PADDLE_HALF_D - BALL_RADIUS - 0.01);

        if (pad.pulseEarlyWindow > 0) {
          pad.pulseEarlyWindow = 0;
          ignitePulseFireBall(world, ball, events);
          remT = 0;
          break;
        }
        pushEvent(events, 'paddleHit', ball.x, padCurZ);
      } else if (hitKind === 5) {
        const br = world.bricks[hitIdx];
        ball.noBrickOrBossTimer = 0;

        if (br.kind === BRICK_KIND.SPLITTER) {
          // 透明分光棱镜：不回弹，折射微偏 + 瞬发高能分身光束打击后排
          const spd = Math.hypot(ball.vx, ball.vz);
          const curAng = Math.atan2(ball.vx, ball.vz);
          const deflect = (ball.x >= br.x ? 1 : -1) * 0.24;
          ball.vx = Math.sin(curAng + deflect) * spd;
          ball.vz = Math.cos(curAng + deflect) * spd;
          const beamAng = curAng - deflect * 1.35;
          spawnSplitBeam(world, br.x, br.z, Math.sin(beamAng) * SPLIT_BEAM_SPEED, Math.cos(beamAng) * SPLIT_BEAM_SPEED);
          damageBrick(world, hitIdx, 1, events);
          pushEvent(events, 'prismSplit', br.x, br.z);
        } else {
          const dmg = isPierce ? 2 : 1;
          const destroyed = damageBrick(world, hitIdx, dmg, events);
          if (isPierce && destroyed) {
            // 贯穿态碾碎目标砖不反弹，径直向前横扫
            pushEvent(events, 'pierceCrush', br.x, br.z, isFire ? 1 : 0);
          } else {
            const dot = ball.vx * hnx + ball.vz * hnz;
            if (dot < 0) {
              ball.vx -= 2 * dot * hnx;
              ball.vz -= 2 * dot * hnz;
            }
            ball.spin *= 0.65;
            if (!destroyed) {
              ball.lastGuardBrickIdx = hitIdx;
              ball.lastGuardTimer = 0.08;
            }
          }
        }
      } else if (hitKind === 6) {
        // 碰柱弹射加速并续航连击（刻意不重置 noBrickOrBossTimer 防双柱死循环）
        const bm = world.bumpers[hitIdx];
        bm.hitFlash = 1.0;
        const dot = ball.vx * hnx + ball.vz * hnz;
        if (dot < 0) {
          ball.vx -= 2 * dot * hnx;
          ball.vz -= 2 * dot * hnz;
        }
        const boost = Math.min(MAX_BALL_SPEED, Math.hypot(ball.vx, ball.vz) * 1.14);
        const inv = 1 / Math.max(Math.hypot(ball.vx, ball.vz), 1e-5);
        ball.vx *= boost * inv;
        ball.vz *= boost * inv;
        addComboScore(world, 60);
        pushEvent(events, 'bumperHit', bm.x, bm.z);
      } else if (hitKind === 7) {
        ball.noBrickOrBossTimer = 0;
        const dot = ball.vx * hnx + ball.vz * hnz;
        if (dot < 0) {
          ball.vx -= 2 * dot * hnx;
          ball.vz -= 2 * dot * hnz;
        }
        damageBossBlade(world, hitIdx, isFire ? 2 : 1, ball.x, ball.z, events);
      } else if (hitKind === 8) {
        ball.noBrickOrBossTimer = 0;
        const dot = ball.vx * hnx + ball.vz * hnz;
        if (dot < 0) {
          ball.vx -= 2 * dot * hnx;
          ball.vz -= 2 * dot * hnz;
        }
        damageBossCore(world, isFire ? 2 : 1, ball.x, ball.z, events);
      } else if (hitKind === 9) {
        const hz = world.hazards[hitIdx];
        hz.active = false;
        world.score += 150;
        pushEvent(events, 'hazardBreak', hz.x, hz.z);
      }
    }

    // 钳位安全内壁边界防数值漂移穿墙
    if (ball.x < -wallLimitX) { ball.x = -wallLimitX; ball.vx = Math.abs(ball.vx); }
    if (ball.x > wallLimitX) { ball.x = wallLimitX; ball.vx = -Math.abs(ball.vx); }
    if (ball.z < wallLimitTopZ) { ball.z = wallLimitTopZ; ball.vz = Math.abs(ball.vz); }

    // 底部漏球判定
    if (ball.z > ARENA_HALF_D + BALL_RADIUS + 0.55) {
      ball.active = false;
      activeBallCount -= 1;
    }
  }

  // 全部弹球漏出：扣除 1 点护盾生命并收敛道具
  if (world.phase === 'playing' && activeBallCount === 0) {
    world.lives = Math.max(0, world.lives - 1);
    world.dangerFlash = 1.0;
    world.shakeAmt = 0.28;
    clearTransientEntities(world);
    pushEvent(events, 'lifeLost', pad.x, PADDLE_Z, world.lives);

    if (world.lives <= 0) {
      world.phase = 'gameover';
      pushEvent(events, 'gameOver', pad.x, PADDLE_Z);
    } else {
      resetSingleServedBall(world);
    }
  }
}

/** 判定当前波次是否已完全清空（所有可破坏砖块清零且 Boss 退场或无 Boss） */
export function isWaveCleared(world) {
  if (world.waveBricksAlive > 0) return false;
  if (world.boss.active && world.boss.phase !== 'done') return false;
  return true;
}

/** 过波结算生命恢复并返回下一波次编号 */
export function completeWaveBonus(world, events) {
  const prevLives = world.lives;
  world.lives = Math.min(MAX_LIVES, world.lives + 1);
  const gainedLife = world.lives > prevLives ? 1 : 0;
  world.score += 400 + world.wave * 150;
  pushEvent(events, 'waveClear', 0, 0, world.wave, gainedLife);
  return world.wave + 1;
}
