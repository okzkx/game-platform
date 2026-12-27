/**
 * 《星际棱镜弹球 V2》L0 六套几何星图阵型与棱镜哨兵 Boss 状态机（零 Three.js / DOM 依赖）：
 * - 6 套手工几何星图 + Wave 7+ 无尽升阶循环（严格坐标净空校验，零重叠）
 * - 每 3 波棱镜哨兵 Boss Mk-I / Mk-II：4 片旋转护盾扇叶、红光干扰弹、半血提速反向与 0.6s 慢动作解体
 * - 内置离线 Node 4 项压测套件 runPhysicsSelfTest()
 */

import {
  ARENA_HALF_W,
  ARENA_HALF_D,
  BRICK_WIDTH,
  BRICK_DEPTH,
  BRICK_KIND,
  BUMPER_RADIUS,
  BOSS_HAZARD_SPEED,
  BOSS_DEATH_SLOWMO_SEC,
  BOSS_SHIELD_RX,
  FIXED_DT,
  MAX_BALLS,
  MAX_HAZARDS,
  PADDLE_BASE_WIDTH,
  WAVE_NAMES,
} from './constants.js';
import {
  createWorldState,
  applyWaveSpec,
  stepWorldSubstep,
  applyCapsuleBuff,
  isWaveCleared,
  completeWaveBonus,
} from './physicsCcd.js';

const COL_PITCH = 1.74; // > BRICK_WIDTH (1.56) 留 0.18m 光学呼吸缝
const ROW_PITCH = 0.94; // > BRICK_DEPTH (0.78) 留 0.16m 光学呼吸缝

/** 生成指定波次的星图砖块、碰柱与 Boss 配置（确定性纯函数） */
export function buildWaveSpec(waveNumber) {
  const wave = Math.max(1, Math.floor(waveNumber));
  const loopTier = Math.floor((wave - 1) / 6);
  const patternIdx = (wave - 1) % 6;
  const baseName = WAVE_NAMES[patternIdx];
  const name = loopTier > 0 ? `${baseName} +${loopTier}` : baseName;

  const bricks = [];
  const bumpers = [];
  let boss = null;

  const pushBrick = (x, z, kind, colorIdx, hpOverride = null) => {
    const tiHp = Math.min(3, 2 + loopTier);
    const hp = hpOverride !== null ? hpOverride : (kind === BRICK_KIND.TITANIUM ? tiHp : 1);
    bricks.push({ kind, x, z, hp, colorIdx: colorIdx % 4 });
  };

  if (patternIdx === 0) {
    // Wave 1：双翼折射阵（TWIN WINGS）— 开屏即展示 4 类晶砖与 V 字星翼轮廓
    const rows = [
      { z: -7.1, cols: [-3, -2, -1, 0, 1, 2, 3], color: 0 },
      { z: -6.16, cols: [-3, -2, -1, 0, 1, 2, 3], color: 1 },
      { z: -5.22, cols: [-3, -2, -1, 1, 2, 3], color: 2 },
      { z: -4.28, cols: [-3, -2, 2, 3], color: 3 },
      { z: -3.34, cols: [-2, 0, 2], color: 1 },
    ];
    for (let r = 0; r < rows.length; r += 1) {
      const row = rows[r];
      for (let i = 0; i < row.cols.length; i += 1) {
        const c = row.cols[i];
        const x = c * COL_PITCH;
        let kind = BRICK_KIND.STANDARD;
        if (r === 0 && (c === -3 || c === 3 || c === 0)) kind = BRICK_KIND.TITANIUM;
        else if (r === 1 && (c === -2 || c === 2)) kind = BRICK_KIND.SUPERNOVA;
        else if (r === 2 && (c === -1 || c === 1)) kind = BRICK_KIND.SPLITTER;
        else if (r === 4 && c === 0) kind = BRICK_KIND.SPLITTER;
        pushBrick(x, row.z, kind, row.color);
      }
    }
  } else if (patternIdx === 1) {
    // Wave 2：蜂巢超新星阵（SUPERNOVA HIVE）+ 两侧霓虹碰柱
    const hexRows = [
      { z: -7.2, cols: [-2.5, -1.5, -0.5, 0.5, 1.5, 2.5], color: 0 },
      { z: -6.26, cols: [-3, -2, -1, 0, 1, 2, 3], color: 1 },
      { z: -5.32, cols: [-2.5, -1.5, -0.5, 0.5, 1.5, 2.5], color: 2 },
      { z: -4.38, cols: [-3, -2, -1, 0, 1, 2, 3], color: 3 },
      { z: -3.44, cols: [-2.5, -1.5, -0.5, 0.5, 1.5, 2.5], color: 0 },
      { z: -2.50, cols: [-2, 0, 2], color: 1 },
    ];
    for (let r = 0; r < hexRows.length; r += 1) {
      const row = hexRows[r];
      for (let i = 0; i < row.cols.length; i += 1) {
        const c = row.cols[i];
        let kind = BRICK_KIND.STANDARD;
        if (r === 1 && (c === -2 || c === 0 || c === 2)) kind = BRICK_KIND.SUPERNOVA;
        else if (r === 0 && Math.abs(c) > 2) kind = BRICK_KIND.TITANIUM;
        else if (r === 3 && (c === -3 || c === 3)) kind = BRICK_KIND.TITANIUM;
        else if (r === 4 && (c === -1.5 || c === 1.5)) kind = BRICK_KIND.SPLITTER;
        else if (r === 5 && c === 0) kind = BRICK_KIND.TITANIUM;
        pushBrick(c * COL_PITCH, row.z, kind, row.color);
      }
    }
    bumpers.push({ x: -3.9, z: 1.25 }, { x: 3.9, z: 1.25 });
  } else if (patternIdx === 2) {
    // Wave 3：棱镜哨兵 Boss Mk-I（巡航域外置顶排护卫砖 + 底部双碰柱，严格零重叠）
    const topCols = [-3, -2, -1, 0, 1, 2, 3];
    for (let i = 0; i < topCols.length; i += 1) {
      const c = topCols[i];
      const kind = Math.abs(c) === 3 ? BRICK_KIND.TITANIUM
        : Math.abs(c) === 1 ? BRICK_KIND.SPLITTER
        : c === 0 ? BRICK_KIND.SUPERNOVA
        : BRICK_KIND.STANDARD;
      pushBrick(c * COL_PITCH, -7.85, kind, Math.abs(c));
    }
    bumpers.push({ x: -4.6, z: 0.95 }, { x: 4.6, z: 0.95 });
    boss = {
      tier: 1,
      coreHp: 18 + loopTier * 6,
      bladeHp: 4 + loopTier,
      orbitSpeed: 1.15,
      fireInterval: 3.1,
    };
  } else if (patternIdx === 3) {
    // Wave 4：弹珠碰柱回廊（BUMPER CORRIDOR）
    for (let r = 0; r < 5; r += 1) {
      const z = -7.3 + r * ROW_PITCH;
      for (let c = -3; c <= 3; c += 1) {
        if (r >= 3 && Math.abs(c) <= 1) continue; // 中央回廊开口引入碰柱弹射
        let kind = BRICK_KIND.STANDARD;
        if (r === 0 && Math.abs(c) <= 2) kind = BRICK_KIND.TITANIUM;
        else if (r === 1 && (c === -2 || c === 0 || c === 2)) kind = BRICK_KIND.SUPERNOVA;
        else if (r === 2 && Math.abs(c) === 1) kind = BRICK_KIND.SPLITTER;
        else if (r === 4 && Math.abs(c) === 2) kind = BRICK_KIND.TITANIUM;
        pushBrick(c * COL_PITCH, z, kind, (r + Math.abs(c)) % 4);
      }
    }
    bumpers.push(
      { x: -1.65, z: -2.1 },
      { x: 1.65, z: -2.1 },
      { x: -3.55, z: 0.55 },
      { x: 3.55, z: 0.55 },
    );
  } else if (patternIdx === 4) {
    // Wave 5：镜像双分光阵（MIRROR PRISMS）— 高密晶砖 + 6 枚分光棱镜 + 4 超新星节点
    for (let r = 0; r < 6; r += 1) {
      const z = -7.3 + r * ROW_PITCH;
      for (let c = -3; c <= 3; c += 1) {
        if (c === 0 && (r === 2 || r === 3)) continue;
        let kind = BRICK_KIND.STANDARD;
        if ((r === 1 || r === 4) && Math.abs(c) === 2) kind = BRICK_KIND.SUPERNOVA;
        else if ((r === 2 || r === 3) && Math.abs(c) === 1) kind = BRICK_KIND.SPLITTER;
        else if (r === 5 && (c === -2 || c === 2)) kind = BRICK_KIND.SPLITTER;
        else if (r === 0 && (Math.abs(c) === 3 || c === 0)) kind = BRICK_KIND.TITANIUM;
        else if (r === 3 && Math.abs(c) === 3) kind = BRICK_KIND.TITANIUM;
        pushBrick(c * COL_PITCH, z, kind, (r + 1) % 4);
      }
    }
    bumpers.push({ x: -4.2, z: 1.15 }, { x: 4.2, z: 1.15 });
  } else {
    // Wave 6：双核高阶哨兵 Boss Mk-II（DUAL SENTINEL）
    const topCols = [-3, -2, -1, 0, 1, 2, 3];
    for (let i = 0; i < topCols.length; i += 1) {
      const c = topCols[i];
      const kind = Math.abs(c) === 2 ? BRICK_KIND.SUPERNOVA
        : Math.abs(c) === 3 ? BRICK_KIND.TITANIUM
        : Math.abs(c) === 1 ? BRICK_KIND.SPLITTER
        : BRICK_KIND.TITANIUM;
      pushBrick(c * COL_PITCH, -7.85, kind, (i + 2) % 4, kind === BRICK_KIND.TITANIUM ? 3 : 1);
    }
    bumpers.push({ x: -4.4, z: 0.95 }, { x: 4.4, z: 0.95 });
    boss = {
      tier: 2,
      coreHp: 30 + loopTier * 8,
      bladeHp: 6 + loopTier,
      orbitSpeed: 1.35,
      fireInterval: 2.35,
    };
  }

  return { wave, name, bricks, bumpers, boss };
}

function spawnBossHazard(world, x, z, vx, vz) {
  for (let i = 0; i < MAX_HAZARDS; i += 1) {
    const hz = world.hazards[i];
    if (!hz.active) {
      hz.active = true;
      hz.x = x;
      hz.z = z;
      hz.vx = vx;
      hz.vz = vz;
      return true;
    }
  }
  return false;
}

/** 步进棱镜哨兵 Boss 巡航轨迹、扇叶旋转、红光干扰弹与 0.60s 慢动作解体 */
export function stepBossKinematics(world, dt, simDt, events) {
  const boss = world.boss;
  if (!boss.active) return;

  boss.coreHitFlash = Math.max(0, boss.coreHitFlash - dt * 6.5);
  boss.shieldHitFlash = Math.max(0, boss.shieldHitFlash - dt * 5.0);
  for (let i = 0; i < 4; i += 1) {
    if (boss.blades[i].hitFlash > 0) {
      boss.blades[i].hitFlash = Math.max(0, boss.blades[i].hitFlash - dt * 6.5);
    }
  }

  if (boss.phase === 'dying') {
    // 0.60s 慢动作彩晶解体（用真实 dt 驱动演出节拍，确保 4 拍碎裂精准收束）
    boss.deathTimer = Math.max(0, boss.deathTimer - dt);
    boss.deathProgress = 1.0 - boss.deathTimer / BOSS_DEATH_SLOWMO_SEC;
    boss.orbitAngle += simDt * 2.2;

    const targetStep = Math.min(4, Math.floor(boss.deathProgress * 4) + 1);
    if (targetStep > boss.deathBurstStep) {
      boss.deathBurstStep = targetStep;
      if (events) events.push({ type: 'bossShatterBurst', x: boss.x, z: boss.z, extra: targetStep, extra2: boss.tier });
    }

    if (boss.deathTimer <= 0) {
      boss.phase = 'done';
      boss.active = false;
      world.bossesDefeated += 1;
      world.score += boss.tier >= 2 ? 5000 : 3000;
      if (events) events.push({ type: 'bossDefeated', x: boss.x, z: boss.z, extra: boss.tier, extra2: 0 });
    }
    return;
  }

  if (boss.phase !== 'active') return;

  boss.time += simDt;
  // 巡航域严格控制在 x ∈ [-2.5, 2.5], z ∈ [-4.65, -3.75] 永不与护卫砖/碰柱重叠
  boss.x = Math.sin(boss.time * 0.72) * 2.5;
  boss.z = -4.2 + Math.sin(boss.time * 1.44) * 0.45;

  // Mk-II 半血后进入狂暴加速并反向旋转护盾扇叶
  const enraged = boss.tier >= 2 && boss.coreHp <= boss.coreMaxHp * 0.5;
  const speed = enraged ? -boss.orbitSpeed * 1.35 : boss.orbitSpeed;
  boss.orbitAngle += speed * simDt;

  // 仅在对战阶段定时发射慢速红光干扰弹
  if (world.phase === 'playing') {
    boss.fireTimer -= simDt;
    if (boss.fireTimer <= 0) {
      boss.fireTimer = boss.tier >= 2 ? (enraged ? 1.95 : 2.35) : 3.1;
      if (boss.tier >= 2) {
        // Mk-II 双发扇形干扰弹
        spawnBossHazard(world, boss.x - 0.35, boss.z + 0.95, -1.25, BOSS_HAZARD_SPEED);
        spawnBossHazard(world, boss.x + 0.35, boss.z + 0.95, 1.25, BOSS_HAZARD_SPEED);
      } else {
        // Mk-I 缓速追踪偏角干扰弹
        const aimVx = Math.max(-1.6, Math.min(1.6, (world.paddle.x - boss.x) * 0.25));
        spawnBossHazard(world, boss.x, boss.z + 0.95, aimVx, BOSS_HAZARD_SPEED);
      }
      if (events) events.push({ type: 'bossFire', x: boss.x, z: boss.z + 0.95, extra: boss.tier, extra2: 0 });
    }
  }
}

/** L0 离线 4 项硬断言压测（9 球 2000 子步 CCD / 12s 防死锁 / 6 星图与 6 胶囊可逆 / Boss 全闭环） */
export function runPhysicsSelfTest() {
  const report = {
    ok: true,
    wavesValidated: 0,
    maxBallsTested: 0,
    deadlockNudged: false,
    supernovaTriggered: false,
    splitBeamTriggered: false,
    bossDefeated: false,
    reversibleWidthErr: 0,
    reversibleSlowErr: 0,
    errors: [],
  };

  // 1. 验证 Wave 1..7 坐标无越界且彼此无重叠（含 Boss 巡航净空）
  for (let wv = 1; wv <= 7; wv += 1) {
    const spec = buildWaveSpec(wv);
    for (let i = 0; i < spec.bricks.length; i += 1) {
      const a = spec.bricks[i];
      if (Math.abs(a.x) + BRICK_WIDTH * 0.5 > ARENA_HALF_W - 0.05
        || a.z - BRICK_DEPTH * 0.5 < -ARENA_HALF_D + 0.05) {
        report.ok = false;
        report.errors.push(`Wave ${wv} brick ${i} out of bounds`);
      }
      for (let j = i + 1; j < spec.bricks.length; j += 1) {
        const b = spec.bricks[j];
        if (Math.abs(a.x - b.x) < BRICK_WIDTH - 0.02 && Math.abs(a.z - b.z) < BRICK_DEPTH - 0.02) {
          report.ok = false;
          report.errors.push(`Wave ${wv} bricks ${i} & ${j} overlap`);
        }
      }
      if (spec.boss) {
        // Boss 巡航中心 x∈[-2.5,2.5], z∈[-4.65,-3.75]，检查护盾包络净空
        const nearX = Math.max(-2.5, Math.min(2.5, a.x));
        const nearZ = Math.max(-4.65, Math.min(-3.75, a.z));
        if (Math.hypot(a.x - nearX, a.z - nearZ) < BOSS_SHIELD_RX + BRICK_DEPTH * 0.5) {
          report.ok = false;
          report.errors.push(`Wave ${wv} brick ${i} encroaches Boss patrol envelope`);
        }
      }
    }
    for (let i = 0; i < spec.bumpers.length; i += 1) {
      const bm = spec.bumpers[i];
      if (Math.abs(bm.x) + BUMPER_RADIUS > ARENA_HALF_W - 0.1) {
        report.ok = false;
        report.errors.push(`Wave ${wv} bumper ${i} out of bounds`);
      }
    }
    report.wavesValidated += 1;
  }

  // 2. 9 球高速 2000 子步极限 CCD + 超新星连锁 + 分光束 + 6 胶囊完全可逆
  const world = createWorldState(1702);
  applyWaveSpec(world, buildWaveSpec(5));
  const ev = [];
  stepWorldSubstep(world, { targetX: 0, moveDir: 0, actionPressed: true }, FIXED_DT, ev, stepBossKinematics);
  for (const t of ['WIDE', 'MAGNET', 'LASER', 'PIERCE', 'SLOW', 'MULTI', 'MULTI', 'MULTI', 'MULTI']) {
    applyCapsuleBuff(world, t, ev);
  }
  report.maxBallsTested = world.balls.filter((b) => b.active).length;
  if (report.maxBallsTested !== MAX_BALLS) {
    report.ok = false;
    report.errors.push(`Expected ${MAX_BALLS} balls, got ${report.maxBallsTested}`);
  }
  // 点燃首球黄金贯穿状态，叠加最高速度与满侧旋
  world.balls[0].firePierceTimer = 2.2;
  world.balls[0].spin = 5.5;

  for (let s = 0; s < 2000; s += 1) {
    ev.length = 0;
    let tx = 0;
    for (let i = 0; i < MAX_BALLS; i += 1) {
      const b = world.balls[i];
      if (b.active && !b.attached && b.z > -3) { tx = b.x; break; }
    }
    stepWorldSubstep(world, { targetX: tx, moveDir: 0, actionPressed: false }, FIXED_DT, ev, stepBossKinematics);
    for (let e = 0; e < ev.length; e += 1) {
      if (ev[e].type === 'supernova') report.supernovaTriggered = true;
      if (ev[e].type === 'prismSplit') report.splitBeamTriggered = true;
    }
    for (let i = 0; i < MAX_BALLS; i += 1) {
      const b = world.balls[i];
      if (!b.active) continue;
      if (!Number.isFinite(b.x) || !Number.isFinite(b.z) || !Number.isFinite(b.vx) || !Number.isFinite(b.vz)) {
        report.ok = false;
        report.errors.push(`NaN ball at substep ${s}`);
        break;
      }
      if (Math.abs(b.x) > 6.862 || b.z < -8.962) {
        report.ok = false;
        report.errors.push(`Wall tunnel at substep ${s}: (${b.x}, ${b.z})`);
        break;
      }
    }
  }
  // 确保全部限时 Buff 归零收敛（宽板 14s，2000 步为 16.67s，再推 300 步确认插值收敛）
  for (let s = 0; s < 300; s += 1) {
    stepWorldSubstep(world, { targetX: 0, moveDir: 0, actionPressed: false }, FIXED_DT, ev, stepBossKinematics);
  }
  report.reversibleWidthErr = Math.abs(world.paddle.halfWidth * 2 - PADDLE_BASE_WIDTH);
  report.reversibleSlowErr = Math.abs(world.buffs.slowBlend);
  if (report.reversibleWidthErr > 1e-4 || report.reversibleSlowErr > 1e-4) {
    report.ok = false;
    report.errors.push(`Reversible buff residual: widthErr=${report.reversibleWidthErr}, slowErr=${report.reversibleSlowErr}`);
  }

  // 3. 12 秒防横跳死锁（双碰柱横跳不可欺骗计时器）
  const dlWorld = createWorldState(1703);
  applyWaveSpec(dlWorld, {
    wave: 2,
    name: 'DL',
    bricks: [{ kind: BRICK_KIND.STANDARD, x: 0, z: -7.5, hp: 1, colorIdx: 0 }],
    bumpers: [{ x: -4.0, z: 2.0 }, { x: 4.0, z: 2.0 }],
    boss: null,
  });
  dlWorld.phase = 'playing';
  const db = dlWorld.balls[0];
  db.attached = false; db.x = 0; db.z = 2.0; db.vx = 13.5; db.vz = 0.01;
  for (let s = 0; s < 1500; s += 1) {
    ev.length = 0;
    stepWorldSubstep(dlWorld, { targetX: db.x, moveDir: 0, actionPressed: false }, FIXED_DT, ev, stepBossKinematics);
    if (ev.some((e) => e.type === 'deadlockNudge')) {
      report.deadlockNudged = true;
      break;
    }
  }
  if (!report.deadlockNudged) {
    report.ok = false;
    report.errors.push('Deadlock nudge failed to trigger');
  }

  // 4. Wave 3 棱镜哨兵 Boss 完整闭环（扇叶/核心击破 -> 0.6s 慢动作解体 -> 切波清零）
  const bossWorld = createWorldState(1704);
  applyWaveSpec(bossWorld, buildWaveSpec(3));
  bossWorld.phase = 'playing';
  for (let i = 0; i < bossWorld.bricks.length; i += 1) bossWorld.bricks[i].alive = false;
  bossWorld.waveBricksAlive = 0;
  applyCapsuleBuff(bossWorld, 'LASER', ev);
  bossWorld.buffs.laser = 30.0;
  bossWorld.balls[0].attached = false;
  bossWorld.balls[0].vx = 0.5;
  bossWorld.balls[0].vz = -14;
  for (let s = 0; s < 3200; s += 1) {
    ev.length = 0;
    const ball = bossWorld.balls[0];
    const aimX = (ball.active && !ball.attached && ball.z > 1.0)
      ? ball.x
      : (bossWorld.boss.active ? bossWorld.boss.x - 0.95 : 0);
    stepWorldSubstep(bossWorld, { targetX: aimX, moveDir: 0, actionPressed: false }, FIXED_DT, ev, stepBossKinematics);
    if (ev.some((e) => e.type === 'bossDefeated')) {
      report.bossDefeated = true;
      break;
    }
  }
  if (!report.bossDefeated || !isWaveCleared(bossWorld)) {
    report.ok = false;
    report.errors.push(`Boss lifecycle failed: defeated=${report.bossDefeated}, cleared=${isWaveCleared(bossWorld)}`);
  } else {
    const nextW = completeWaveBonus(bossWorld, ev);
    applyWaveSpec(bossWorld, buildWaveSpec(nextW));
    const residualHazards = bossWorld.hazards.filter((h) => h.active).length;
    if (residualHazards !== 0 || bossWorld.wave !== 4) {
      report.ok = false;
      report.errors.push(`Wave transition residual: hazards=${residualHazards}, wave=${bossWorld.wave}`);
    }
  }

  return report;
}
