/**
 * 多视角确定性调试挂钩（window.__PB_DEBUG__）：供 8 视角实跑采图与状态核验使用。
 */

import {
  FIXED_DT,
  LINEAR_COLORS,
  BRICK_KIND,
} from './constants.js';
import {
  applyWaveSpec,
  applyCapsuleBuff,
  stepWorldSubstep,
} from './physicsCcd.js';
import {
  buildWaveSpec,
  stepBossKinematics,
  runPhysicsSelfTest,
} from './waveCharts.js';

export function installDebugHook(ctx) {
  const {
    world,
    stage,
    arena,
    paddleAndBalls,
    vfx,
    hud,
    syncVisuals,
    setPaused,
    setTheme,
    handleEvents,
  } = ctx;

  function resetVisualsClean() {
    stage.setCameraOverride(null);
    stage.resetLightPool();
    arena.clearRipples();
    paddleAndBalls.clearTrails();
    vfx.clear();
    hud.clearToast();
  }

  function stepFixed(steps = 1, inputOverride = null) {
    const ev = [];
    const inp = inputOverride || { targetX: null, moveDir: 0, actionPressed: false };
    for (let i = 0; i < steps; i += 1) {
      ev.length = 0;
      stepWorldSubstep(world, inp, FIXED_DT, ev, stepBossKinematics);
      handleEvents(ev, true);
      vfx.update(FIXED_DT);
      const activeBalls = world.balls.filter((b) => b.active).length;
      arena.update(FIXED_DT, world.timeSec, world.paddle.x, world.paddle.halfWidth, world.dangerFlash, activeBalls);
      paddleAndBalls.sync(world, FIXED_DT, world.timeSec);
      stage.syncLightPool(world.balls, FIXED_DT);
    }
    syncVisuals(0);
    return getSnapshot();
  }

  function applyPreset(name) {
    resetVisualsClean();
    const ev = [];

    if (name === 'v1_opening') {
      applyWaveSpec(world, buildWaveSpec(1));
      world.phase = 'title';
      world.score = 0;
      world.paddle.x = 0.75;
      world.balls[0].x = 0.75;
      syncVisuals(0);
      return getSnapshot();
    } else if (name === 'v2_wave1_ripples') {
      applyWaveSpec(world, buildWaveSpec(1));
      world.phase = 'playing';
      world.score = 2480;
      world.combo = 5;
      world.comboMult = 2;
      world.paddle.x = -1.2;
      const b = world.balls[0];
      b.attached = false;
      b.x = -0.8;
      b.z = -1.8;
      b.vx = 6.2;
      b.vz = -10.2;
      arena.pushRipple(-2.1, -3.4, LINEAR_COLORS.cyan, 5.4);
      arena.pushRipple(1.9, -4.6, LINEAR_COLORS.spectral[0], 5.4);
      arena.pushRipple(0.2, -2.5, LINEAR_COLORS.gold, 4.8);
      vfx.spawnShards(-2.1, -3.4, LINEAR_COLORS.cyan, 10, 0.9);
      return stepFixed(24, { targetX: -0.6, moveDir: 0, actionPressed: false });
    } else if (name === 'v3_bricks_closeup') {
      applyWaveSpec(world, buildWaveSpec(1));
      world.phase = 'playing';
      world.score = 4120;
      // 令 1 块钛银加固砖处于裂纹态，特写展示 4 类多面晶砖内部结构
      for (let i = 0; i < world.bricks.length; i += 1) {
        if (world.bricks[i].kind === BRICK_KIND.TITANIUM) {
          world.bricks[i].hp = 1;
          break;
        }
      }
      world.balls[0].attached = false;
      world.balls[0].x = -1.2;
      world.balls[0].z = -0.6;
      world.balls[0].vx = 5.4;
      world.balls[0].vz = -10.8;
      arena.pushRipple(0.4, -4.4, LINEAR_COLORS.iceCyan, 4.8);
      stage.setCameraOverride([-2.6, 5.8, 1.4], [-0.4, 0.35, -5.6], 42);
      return stepFixed(24, { targetX: 0, moveDir: 0, actionPressed: false });
    } else if (name === 'v4_wide_laser') {
      applyWaveSpec(world, buildWaveSpec(2));
      world.phase = 'playing';
      world.score = 6850;
      world.combo = 6;
      world.comboMult = 3;
      applyCapsuleBuff(world, 'WIDE', ev);
      applyCapsuleBuff(world, 'LASER', ev);
      applyCapsuleBuff(world, 'MAGNET', ev);
      world.paddle.wingExtend = 1.0;
      world.paddle.turretRise = 1.0;
      world.paddle.halfWidth = 2.4;
      world.paddle.x = 0.4;
      world.balls[0].attached = false;
      world.balls[0].x = -2.1;
      world.balls[0].z = -0.8;
      world.balls[0].vx = 6.8;
      world.balls[0].vz = -9.6;
      // 原地写入 6 发飞行中的赤红双联激光束（保持预分配池引用）
      const laserZs = [5.8, 2.4, -1.2];
      let li = 0;
      for (let k = 0; k < laserZs.length; k += 1) {
        const l0 = world.lasers[li++];
        l0.active = true; l0.x = world.paddle.x - 2.08; l0.z = laserZs[k];
        const l1 = world.lasers[li++];
        l1.active = true; l1.x = world.paddle.x + 2.08; l1.z = laserZs[k];
      }
      return stepFixed(14, { targetX: 0.4, moveDir: 0, actionPressed: false });
    } else if (name === 'v5_pulse_supernova') {
      applyWaveSpec(world, buildWaveSpec(2));
      world.phase = 'playing';
      world.score = 12450;
      world.combo = 12;
      world.comboMult = 5;
      world.paddle.x = -0.4;
      world.paddle.pulseVisual = 0.82;
      world.paddle.pulseOffset = 0.24;
      const b = world.balls[0];
      b.attached = false;
      b.x = -2.2;
      b.z = 3.2;
      b.vx = 6.4;
      b.vz = -14.8;
      b.firePierceTimer = 2.1;
      // 先跑 24 步拉出清晰弯曲的炽金贯穿彗尾，再于超新星中心触发十字等离子连爆
      stepFixed(24, { targetX: -0.4, moveDir: 0, actionPressed: false });
      vfx.spawnSupernova(0.0, -5.32);
      vfx.spawnShockwave(-0.4, 7.2, LINEAR_COLORS.gold, 0.55, 2.3, 0.36);
      arena.pushRipple(0.0, -5.32, LINEAR_COLORS.fireOrange, 6.4);
      arena.pushRipple(-0.4, 7.2, LINEAR_COLORS.gold, 4.6);
      stage.triggerPointFlash(0.0, -5.32, LINEAR_COLORS.fireOrange, 5.2, 7.5);
      return stepFixed(6, { targetX: -0.4, moveDir: 0, actionPressed: false });
    } else if (name === 'v6_multiball_9') {
      applyWaveSpec(world, buildWaveSpec(5));
      world.phase = 'playing';
      world.score = 19800;
      world.combo = 18;
      world.comboMult = 7;
      applyCapsuleBuff(world, 'PIERCE', ev);
      // 9 球扇形错落分布于中上场，保证每球及其羽化彗尾清晰可数
      const seeds = [
        [-4.8, 1.8, 5.2, -10.5, 0],
        [-3.1, -0.4, 4.0, -11.0, 0],
        [-1.6, 3.1, -4.5, -10.8, 1.9],
        [-0.4, 0.6, 2.2, -11.4, 0],
        [1.2, 2.4, -5.6, -10.2, 0],
        [2.9, -0.2, -3.4, -11.2, 0],
        [4.5, 1.9, -5.0, -10.4, 0],
        [-2.2, -2.2, 6.2, 8.8, 0],
        [2.6, -2.0, -6.0, 9.2, 0],
      ];
      for (let i = 0; i < seeds.length; i += 1) {
        const b = world.balls[i];
        const s = seeds[i];
        b.id = world.nextBallId++;
        b.active = true;
        b.attached = false;
        b.x = s[0]; b.z = s[1]; b.vx = s[2]; b.vz = s[3];
        b.firePierceTimer = s[4];
        b.plasmaPierce = s[4] === 0;
        b.spin = (i % 2 === 0 ? 1 : -1) * 1.4;
      }
      return stepFixed(22, { targetX: 0.4, moveDir: 0, actionPressed: false });
    } else if (name === 'v7_boss_wave3') {
      applyWaveSpec(world, buildWaveSpec(3));
      world.phase = 'playing';
      world.score = 15600;
      world.combo = 9;
      world.comboMult = 4;
      world.boss.blades[0].hp = 0;
      world.boss.blades[1].hp = 2;
      world.boss.coreHp = 12;
      world.boss.shieldHitFlash = 0.65;
      world.boss.time = 1.2;
      world.boss.orbitAngle = 0.65;
      world.hazards[0].active = true;
      world.hazards[0].x = -0.9; world.hazards[0].z = 0.6; world.hazards[0].vx = -0.5; world.hazards[0].vz = 5.6;
      world.hazards[1].active = true;
      world.hazards[1].x = 1.4; world.hazards[1].z = 3.1; world.hazards[1].vx = 0.4; world.hazards[1].vz = 5.6;
      world.balls[0].attached = false;
      world.balls[0].x = -1.6;
      world.balls[0].z = 1.4;
      world.balls[0].vx = 4.5;
      world.balls[0].vz = -11.4;
      arena.pushRipple(0.4, -3.6, LINEAR_COLORS.crimson, 5.8);
      return stepFixed(16, { targetX: -0.4, moveDir: 0, actionPressed: false });
    }

    syncVisuals(0);
    return getSnapshot();
  }

  function getSnapshot() {
    const activeBalls = world.balls.filter((b) => b.active).length;
    const bossBladesAlive = world.boss.active
      ? world.boss.blades.filter((bl) => bl.hp > 0).length
      : 0;
    return {
      phase: world.phase,
      wave: world.wave,
      waveName: world.waveName,
      score: world.score,
      lives: world.lives,
      comboMult: world.comboMult,
      bricksAlive: world.waveBricksAlive,
      activeBalls,
      paddleWidth: Number((world.paddle.halfWidth * 2).toFixed(2)),
      bossActive: world.boss.active,
      bossCoreHp: world.boss.coreHp,
      bossBladesAlive,
      drawCalls: stage.getDrawCalls(),
      viewport: stage.getViewport(),
    };
  }

  window.__PB_DEBUG__ = {
    applyPreset,
    stepFixed,
    setPaused,
    setTheme,
    getSnapshot,
    runPhysicsSelfTest,
  };
}
