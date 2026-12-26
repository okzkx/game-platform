/**
 * L4 只读安全 8 视角验图挂钩（仅当 URL 携带 ?autotest=1 时加载挂载）
 * 职责边界：正常游玩不挂载、零侵入；为 8.4 双总监 8 视角看图审核提供确定性场景摆位与状态快照。
 */

const FIXED_DT = 1 / 120;

export function installAutotestHook(ctx) {
  const presets = [
    'v1_showcase_garage',
    'v2_grid_countdown',
    'v3_palm_drift',
    'v4_boardwalk_tunnel',
    'v5_neon_skyline',
    'v6_climax_items',
    'v7_podium_reset',
    'v8_narrow_hud',
  ];

  function applyPreset(id) {
    const { physics, trackWorld, garage, items, vfx, ai, stage, hud, setRuntime } = ctx;
    const inputs = ctx.inputs;

    if (id === 'v1_showcase_garage') {
      setRuntime({ trackId: 'palm_cove', archIdx: 0, mode: 'showcase', paused: false, garageYaw: -2.42, theme: 'light' });
      ctx.enterShowcase();
      ctx.stepSim(90, true);
      ctx.renderNow(true);
      return getSnapshot();
    }

    if (id === 'v2_grid_countdown') {
      setRuntime({ trackId: 'palm_cove', archIdx: 0, mode: 'countdown', paused: false, theme: 'light' });
      ctx.beginRaceCountdown();
      ctx.setCountdownT(2.15);
      physics.stepCountdown(0.05, 2.15, true);
      hud.syncCountdown(2.15, physics.karts[0].rocketState);
      ctx.renderNow(true);
      return getSnapshot();
    }

    if (id === 'v3_palm_drift') {
      setRuntime({ trackId: 'palm_cove', archIdx: 0, mode: 'racing', paused: false, camViewIndex: 0, theme: 'light' });
      ctx.startDirectRacing('palm_cove');
      physics.placeKartAt(0, trackWorld, 0.165, -0.5, 50);
      // 连续小跳 + 右拐三段漂移 3.3s 触发炫目紫火火花弧 + 胎痕
      for (let i = 0; i < 400; i++) {
        ai.computeInputs(FIXED_DT, physics, trackWorld, items, vfx, inputs, false);
        inputs[0].throttle = 1;
        inputs[0].steer = i < 14 ? 0 : 0.92;
        inputs[0].drift = i >= 10;
        physics.stepFixed(FIXED_DT, trackWorld, inputs, true);
        vfx.update(FIXED_DT, i * FIXED_DT, physics.karts, stage.camera);
      }
      ctx.renderNow(true);
      return getSnapshot();
    }

    if (id === 'v4_boardwalk_tunnel') {
      setRuntime({ trackId: 'palm_cove', archIdx: 1, mode: 'racing', paused: false, camViewIndex: 0, theme: 'warm_beige' });
      ctx.startDirectRacing('palm_cove');
      // 精准摆位于木栈道跳台腾空瞬间（前方可见火山霓虹隧道入口）
      physics.placeKartAt(0, trackWorld, 0.422, 0.0, 52);
      for (let i = 0; i < 44; i++) {
        ai.computeInputs(FIXED_DT, physics, trackWorld, items, vfx, inputs, false);
        inputs[0].throttle = 1;
        inputs[0].steer = 0;
        inputs[0].drift = i === 18;
        physics.stepFixed(FIXED_DT, trackWorld, inputs, true);
        vfx.update(FIXED_DT, i * FIXED_DT, physics.karts, stage.camera);
      }
      ctx.renderNow(true);
      return getSnapshot();
    }

    if (id === 'v5_neon_skyline') {
      setRuntime({ trackId: 'neon_skyline', archIdx: 3, mode: 'racing', paused: false, camViewIndex: 0, theme: 'dark' });
      ctx.startDirectRacing('neon_skyline');
      physics.placeKartAt(0, trackWorld, 0.03, -0.8, 52);
      physics.placeKartAt(1, trackWorld, 0.055, 2.2, 48);
      physics.placeKartAt(2, trackWorld, 0.072, -2.5, 48);
      physics.karts[0].boostTimer = 0.9;
      physics.karts[0].boostPower = 0.32;
      for (let i = 0; i < 25; i++) {
        ai.computeInputs(FIXED_DT, physics, trackWorld, items, vfx, inputs, false);
        inputs[0].throttle = 1;
        inputs[0].steer = 0.2;
        inputs[0].drift = false;
        physics.stepFixed(FIXED_DT, trackWorld, inputs, true);
        vfx.update(FIXED_DT, i * FIXED_DT, physics.karts, stage.camera);
      }
      ctx.renderNow(true);
      return getSnapshot();
    }

    if (id === 'v6_climax_items') {
      setRuntime({ trackId: 'palm_cove', archIdx: 0, mode: 'racing', paused: false, camViewIndex: 0, theme: 'light' });
      ctx.startDirectRacing('palm_cove');
      physics.placeKartAt(0, trackWorld, 0.04, 0.0, 54);
      physics.placeKartAt(1, trackWorld, 0.064, -2.0, 32);
      physics.placeKartAt(2, trackWorld, 0.072, 2.4, 32);
      physics.karts[0].rank = 4;
      physics.karts[1].rank = 1;
      physics.karts[2].rank = 2;
      // 同步展示无敌星流动彩虹 + 前方迷你闪电缩小车 + 红龟壳追踪锁敌
      physics.karts[0].heldItem = 'lightning';
      items.tryUseItem(0, physics, trackWorld, vfx);
      physics.karts[0].heldItem = 'star';
      items.tryUseItem(0, physics, trackWorld, vfx);
      physics.karts[0].heldItem = 'red_shell';
      items.tryUseItem(0, physics, trackWorld, vfx);
      for (let i = 0; i < 36; i++) {
        inputs[0].throttle = 1;
        inputs[0].steer = 0;
        inputs[0].drift = false;
        physics.stepFixed(FIXED_DT, trackWorld, inputs, true);
        items.stepFixed(FIXED_DT, i * FIXED_DT, physics, trackWorld, vfx);
        vfx.update(FIXED_DT, i * FIXED_DT, physics.karts, stage.camera);
      }
      ctx.renderNow(true);
      return getSnapshot();
    }

    if (id === 'v7_podium_reset') {
      setRuntime({ trackId: 'palm_cove', archIdx: 0, mode: 'racing', paused: false, theme: 'light' });
      ctx.startDirectRacing('palm_cove');
      physics.placeKartAt(0, trackWorld, 0.01, 0, 28);
      physics.karts[0].completedLaps = 3;
      physics.karts[0].finished = true;
      physics.karts[0].finishOrder = 1;
      physics.karts[0].finishTimeMs = 112450;
      physics.karts[0].rank = 1;
      ctx.triggerPodiumPreview();
      vfx.emitConfetti(physics.karts[0].pos, 110);
      vfx.update(0.18, 1.0, physics.karts, stage.camera);
      ctx.renderNow(true);
      return getSnapshot();
    }

    if (id === 'v8_narrow_hud') {
      setRuntime({ trackId: 'palm_cove', archIdx: 2, mode: 'racing', paused: false, camViewIndex: 0, theme: 'light' });
      ctx.startDirectRacing('palm_cove');
      physics.placeKartAt(0, trackWorld, 0.18, -1.0, 49);
      physics.karts[0].heldItem = 'red_shell';
      ctx.stepSim(40, false);
      ctx.renderNow(true);
      return getSnapshot();
    }

    return getSnapshot();
  }

  function resetAndVerifyZeroResidual() {
    ctx.startDirectRacing('palm_cove');
    ctx.renderNow(true);
    const karts = ctx.physics.karts;
    return {
      allScaleOne: karts.every((k) => Math.abs(k.visualScale - 1.0) < 0.001),
      allStarZero: karts.every((k) => k.starMix === 0 && k.starTimer === 0),
      flashZero: ctx.items.getLightningFlashAlpha() === 0,
    };
  }

  function getSnapshot() {
    const p = ctx.physics.karts[0];
    return {
      mode: ctx.getMode(),
      trackId: ctx.trackWorld.getActiveTrack().id,
      fov: +ctx.stage.camera.fov.toFixed(1),
      playerS: +p.s.toFixed(4),
      speed: +p.forwardSpeed.toFixed(1),
      driftTier: p.driftTier,
      starMix: +p.starMix.toFixed(2),
      isAirborne: p.isAirborne,
      rank: p.rank,
      drawCalls: ctx.stage.renderer.info.render.calls,
    };
  }

  window.__TKR_TEST__ = {
    listPresets: () => [...presets],
    applyPreset,
    resetAndVerifyZeroResidual,
    getSnapshot,
  };
}
