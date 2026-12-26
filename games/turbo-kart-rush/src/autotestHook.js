/**
 * L4 只读安全多视角验图挂钩（静态导入，仅当 URL 携带 ?autotest=1 时挂载）
 * 职责边界：正常游玩不挂载、零侵入；为多视角自动化验收提供确定性摆位与状态快照。
 */
import { FIXED_DT } from './kartPhysics.js';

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
    const { physics, trackWorld, items, vfx, ai, stage, hud, setRuntime } = ctx;
    const inputs = ctx.inputs;
    setRuntime({ inputOverride: null });
    hud.clearToast();

    if (id === 'v1_showcase_garage') {
      setRuntime({ trackId: 'palm_cove', archIdx: 0, paused: false, garageYaw: -2.42, theme: 'light' });
      ctx.enterShowcase();
      ctx.stepSim(120, true);
      ctx.renderNow(true);
      return getSnapshot();
    }

    if (id === 'v2_grid_countdown') {
      setRuntime({ trackId: 'palm_cove', archIdx: 0, paused: false, theme: 'light' });
      ctx.beginRaceCountdown();
      ctx.setCountdownT(2.15);
      physics.stepCountdown(0.05, 2.15, true);
      hud.syncCountdown(2.15, physics.karts[0].rocketState);
      ctx.renderNow(true);
      return getSnapshot();
    }

    if (id === 'v3_palm_drift') {
      setRuntime({ trackId: 'palm_cove', archIdx: 0, paused: false, camViewIndex: 0, theme: 'light' });
      ctx.startDirectRacing('palm_cove');
      // 摆位于棕榈海湾 12° 侧倾弯道中央偏外侧，启动左漂并反打稳住中线直至 3 级紫火蓄满，保持按住漂移键确保实时连拍双帧均处于活跃紫火漂移态
      physics.placeKartAt(0, trackWorld, 0.145, 5.2, 50);
      for (let i = 0; i < 425; i++) {
        ai.computeInputs(FIXED_DT, physics, trackWorld, items.getActiveBananas(), inputs, false);
        inputs[0].throttle = 1;
        inputs[0].steer = i < 12 ? 0 : i < 72 ? -0.65 : 0.92;
        inputs[0].drift = i >= 10;
        physics.stepFixed(FIXED_DT, trackWorld, inputs, true);
        vfx.update(FIXED_DT, i * FIXED_DT, physics.karts, stage.camera);
      }
      setRuntime({ inputOverride: { throttle: 1, steer: 0.92, drift: true } });
      ctx.renderNow(true);
      return getSnapshot();
    }

    if (id === 'v4_boardwalk_tunnel') {
      setRuntime({ trackId: 'palm_cove', archIdx: 1, paused: false, camViewIndex: 0, theme: 'warm_beige' });
      ctx.startDirectRacing('palm_cove');
      // 精准摆位于木栈道起跳坡腾空初段（下方保留木板起跳台与黄黑坡缘，中景车体清晰腾空离地见悬空影，前方直指火山熔岩隧道）
      physics.placeKartAt(0, trackWorld, 0.398, 0.0, 50);
      for (let i = 0; i < 52; i++) {
        ai.computeInputs(FIXED_DT, physics, trackWorld, items.getActiveBananas(), inputs, false);
        inputs[0].throttle = 1;
        inputs[0].steer = 0;
        inputs[0].drift = false;
        physics.stepFixed(FIXED_DT, trackWorld, inputs, true);
        vfx.update(FIXED_DT, i * FIXED_DT, physics.karts, stage.camera);
      }
      ctx.renderNow(true);
      return getSnapshot();
    }

    if (id === 'v5_neon_skyline') {
      setRuntime({ trackId: 'neon_skyline', archIdx: 3, paused: false, camViewIndex: 0, theme: 'dark' });
      ctx.startDirectRacing('neon_skyline');
      physics.placeKartAt(0, trackWorld, 0.025, -0.5, 52);
      physics.placeKartAt(1, trackWorld, 0.052, 2.2, 48);
      physics.placeKartAt(2, trackWorld, 0.070, -2.5, 48);
      physics.karts[0].boostTimer = 0.9;
      physics.karts[0].boostPower = 0.32;
      for (let i = 0; i < 25; i++) {
        ai.computeInputs(FIXED_DT, physics, trackWorld, items.getActiveBananas(), inputs, false);
        inputs[0].throttle = 1;
        inputs[0].steer = 0.15;
        inputs[0].drift = false;
        physics.stepFixed(FIXED_DT, trackWorld, inputs, true);
        vfx.update(FIXED_DT, i * FIXED_DT, physics.karts, stage.camera);
      }
      ctx.renderNow(true);
      return getSnapshot();
    }

    if (id === 'v6_climax_items') {
      setRuntime({ trackId: 'palm_cove', archIdx: 0, paused: false, camViewIndex: 0, theme: 'light' });
      ctx.startDirectRacing('palm_cove');
      // 玩家无敌星彩虹轮廓居前景偏左，红龟壳稳驻前方 8m 中央偏右带红拖尾，前方 13–15m 两台闪电缩小迷你车顶悬紫灰乌云 + #FFE14D 亮黄闪电光晕 + 锁定红环 + 0.1s 轻微全图冷白闪
      physics.placeKartAt(0, trackWorld, 0.022, -1.9, 42);
      physics.placeKartAt(1, trackWorld, 0.045, 2.5, 26);
      physics.placeKartAt(2, trackWorld, 0.047, -3.5, 26);
      for (let k = 3; k < 8; k++) {
        physics.placeKartAt(k, trackWorld, 0.25 + k * 0.04, 0, 44);
      }
      physics.karts[0].rank = 4;
      physics.karts[1].rank = 1;
      physics.karts[2].rank = 2;

      physics.karts[0].heldItem = 'star';
      items.tryUseItem(0, physics, trackWorld, vfx);
      physics.karts[0].heldItem = 'red_shell';
      items.tryUseItem(0, physics, trackWorld, vfx);
      for (let i = 0; i < 14; i++) {
        inputs[0].throttle = 1;
        inputs[0].steer = 0;
        inputs[0].drift = false;
        physics.stepFixed(FIXED_DT, trackWorld, inputs, true);
        items.stepFixed(FIXED_DT, i * FIXED_DT, physics, trackWorld, vfx);
        vfx.update(FIXED_DT, i * FIXED_DT, physics.karts, stage.camera);
      }
      // 紧邻截帧前触发全图闪电，确保轻盈冷白全屏闪电闪光（alpha≈0.22）与高能 #FFE14D 闪电击顶同步呈现
      physics.karts[0].heldItem = 'lightning';
      items.tryUseItem(0, physics, trackWorld, vfx);
      for (let i = 0; i < 8; i++) {
        inputs[0].throttle = 1;
        inputs[0].steer = 0;
        inputs[0].drift = false;
        physics.stepFixed(FIXED_DT, trackWorld, inputs, true);
        items.stepFixed(FIXED_DT, (14 + i) * FIXED_DT, physics, trackWorld, vfx);
        vfx.update(FIXED_DT, (14 + i) * FIXED_DT, physics.karts, stage.camera);
      }
      hud.showToast('⭐ 无敌星 × ⚡ 全图闪电 × 追踪红壳！');
      setRuntime({ paused: true });
      ctx.renderNow(true);
      return getSnapshot();
    }

    if (id === 'v7_podium_reset') {
      setRuntime({ trackId: 'palm_cove', archIdx: 0, paused: false, theme: 'light' });
      ctx.startDirectRacing('palm_cove');
      physics.placeKartAt(0, trackWorld, 0.01, 0, 26);
      physics.karts[0].completedLaps = 3;
      physics.karts[0].finished = true;
      physics.karts[0].finishOrder = 1;
      physics.karts[0].finishTimeMs = 112450;
      physics.karts[0].raceProgress = 999;
      for (let i = 1; i < 8; i++) {
        physics.karts[i].raceProgress = 2.92 - i * 0.14;
      }
      ctx.triggerPodiumPreview();
      const burstOrigin = physics.karts[0].pos.clone();
      vfx.emitConfetti(burstOrigin, 360);
      vfx.update(0.18, 0.6, physics.karts, stage.camera);
      ctx.renderNow(true);
      return getSnapshot();
    }

    if (id === 'v8_narrow_hud') {
      setRuntime({ trackId: 'palm_cove', archIdx: 2, paused: false, camViewIndex: 0, theme: 'light' });
      ctx.startDirectRacing('palm_cove');
      physics.placeKartAt(0, trackWorld, 0.14, -1.0, 48);
      physics.karts[0].heldItem = 'red_shell';
      ctx.stepSim(30, false);
      hud.clearToast();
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
      activeShells: ctx.items.getActiveShellCount(),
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
