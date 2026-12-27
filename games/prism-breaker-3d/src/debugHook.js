/**
 * 《星际棱镜弹球 V2》L3 确定性多视角调试挂钩（window.__PB_DEBUG__）：
 * - 精准复现 8 视角审图场景（开屏瞄准、Wave 1 撞击波纹、多面晶砖特写、机械展翼双联激光、
 *   黄金猛击+超新星连爆、9 球彗尾狂飙、Wave 3 棱镜哨兵 Boss）
 * - 预设切换同步清空光源槽/波纹/彗尾/过波横幅并即时刷新渲染，杜绝跨预设视觉残留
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
      arena.update(FIXED_DT, world.timeSec, world.paddle.x, world.paddle.halfWidth, world.dangerFlash);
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
      stepFixed(24, { targetX: -0.6, moveDir: 0, actionPressed: false });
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
      world.balls[0].x = 0.5;
      world.balls[0].z = -2.2;
      world.balls[0].vx = 4.2;
      world.balls[0].vz = -10.8;
      arena.pushRipple(0.4, -4.8, LINEAR_COLORS.iceCyan, 4.8);
      stage.setCameraOverride([-2.6, 5.8, 1.4], [-0.4, 0.35, -5.6], 42);
      stepFixed(10, { targetX: 0, moveDir: 0, actionPressed: false });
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
      // 置入 6 发飞行中的赤红双联激光束
      const laserZs = [5.8, 2.4, -1.2];
      let li = 0;
      for (let k = 0; k < laserZs.length; k += 1) {
        world.lasers[li++] = { active: true, x: world.paddle.x - 2.08, z: laserZs[k] };
        world.lasers[li++] = { active: true, x: world.paddle.x + 2.08, z: laserZs[k] };
      }
      stepFixed(14, { targetX: 0.4, moveDir: 0, actionPressed: false });
    } else if (name === 'v5_pulse_supernova') {
      applyWaveSpec(world, buildWaveSpec(2));
      world.phase = 'playing';
      world.score = 12450;
      world.combo = 12;
      world.comboMult = 5;
      world.paddle.x = 0.2;
      world.paddle.pulseVisual = 0.78;
      world.paddle.pulseOffset = 0.24;
      const b = world.balls[0];
      b.attached = false;
      b.x = 0.0;
      b.z = -4.2;
      b.vx = 2.6;
      b.vz = -14.2;
      b.firePierceTimer = 2.0;
      vfx.spawnSupernova(0.0, -5.32);
      vfx.spawnShockwave(0.2, 7.2, LINEAR_COLORS.gold, 0.6, 2.2, 0.35);
      arena.pushRipple(0.0, -5.32, LINEAR_COLORS.fireOrange, 6.4);
      arena.pushRipple(0.2, 7.2, LINEAR_COLORS.gold, 4.6);
      stage.triggerPointFlash(0.0, -5.32, LINEAR_COLORS.fireOrange, 5.4, 7.5);
      stepFixed(12, { targetX: 0.2, moveDir: 0, actionPressed: false });
    } else if (name === 'v6_multiball_9') {
      applyWaveSpec(world, buildWaveSpec(5));
      world.phase = 'playing';
      world.score = 19800;
      world.combo = 18;
      world.comboMult = 7;
      applyCapsuleBuff(world, 'PIERCE', ev);
      world.balls[0].attached = false;
      world.balls[0].x = 0;
      world.balls[0].z = 1.5;
      world.balls[0].vx = 3.5;
      world.balls[0].vz = -11.5;
      for (let m = 0; m < 4; m += 1) applyCapsuleBuff(world, 'MULTI', ev);
      world.balls[0].firePierceTimer = 1.9;
      stepFixed(42, { targetX: 0.6, moveDir: 0, actionPressed: false });
    } else if (name === 'v7_boss_wave3') {
      applyWaveSpec(world, buildWaveSpec(3));
      world.phase = 'playing';
      world.score = 15600;
      world.combo = 9;
      world.comboMult = 4;
      world.boss.blades[0].hp = 0; // 1 片扇叶已击破展示动态护盾变化
      world.boss.blades[1].hp = 2;
      world.boss.coreHp = 12;
      world.boss.shieldHitFlash = 0.65;
      world.boss.time = 1.2;
      world.boss.orbitAngle = 0.65;
      world.hazards[0] = { active: true, x: -0.9, z: 0.6, vx: -0.5, vz: 5.6 };
      world.hazards[1] = { active: true, x: 1.4, z: 3.1, vx: 0.4, vz: 5.6 };
      world.balls[0].attached = false;
      world.balls[0].x = -1.6;
      world.balls[0].z = 1.4;
      world.balls[0].vx = 4.5;
      world.balls[0].vz = -11.4;
      arena.pushRipple(0.4, -3.6, LINEAR_COLORS.crimson, 5.8);
      stepFixed(16, { targetX: -0.4, moveDir: 0, actionPressed: false });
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
