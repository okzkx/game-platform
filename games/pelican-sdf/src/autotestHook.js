/**
 * L4 只读多视角确定性验收挂钩（静态导入，仅 URL 含 ?autotest=1 时挂载）
 * 职责边界：覆盖全部 8 组三维实机验收机位与调试视图（3/4 经典双帧、正右侧无滑、脚踏 IK 特写、
 * 鸟喙 SSS 特写、法线视图、等高线视图、步进热力图 + 窄屏 412×844 与深暮主题），零侵入正常体验。
 */
import { KINEMATICS } from './kinematicsConfig.js';

export function installAutotestHook(ctx) {
  const presets = [
    'v1_classic_34',
    'v2_side_right',
    'v3_pedal_ik',
    'v4_beak_sss',
    'v5_normals',
    'v6_isolines',
    'v7_heatmap_narrow',
    'v8_dark_twilight',
  ];

  function applyPreset(id) {
    const { setRuntime, renderImmediate, getSnapshot } = ctx;
    if (id === 'v1_classic_34') {
      setRuntime({ presetIdx: 0, debugMode: 0, theme: 'light', speedMult: 1.0, paused: false, wheelPhase: 0.45 });
      renderImmediate();
      return getSnapshot();
    }
    if (id === 'v2_side_right') {
      setRuntime({ presetIdx: 1, debugMode: 0, theme: 'warm_beige', speedMult: 1.0, paused: false, wheelPhase: 0.2 });
      renderImmediate();
      return getSnapshot();
    }
    if (id === 'v3_pedal_ik') {
      setRuntime({ presetIdx: 2, debugMode: 0, theme: 'warm_beige', speedMult: 0.0, paused: true, wheelPhase: 1.15 });
      renderImmediate();
      return getSnapshot();
    }
    if (id === 'v4_beak_sss') {
      setRuntime({ presetIdx: 3, debugMode: 0, theme: 'light', speedMult: 0.0, paused: true, wheelPhase: 0.72 });
      renderImmediate();
      return getSnapshot();
    }
    if (id === 'v5_normals') {
      setRuntime({ presetIdx: 0, debugMode: 1, theme: 'dark', speedMult: 0.0, paused: true, wheelPhase: 0.5 });
      renderImmediate();
      return getSnapshot();
    }
    if (id === 'v6_isolines') {
      setRuntime({ presetIdx: 0, debugMode: 2, theme: 'dark', speedMult: 0.0, paused: true, wheelPhase: 0.5 });
      renderImmediate();
      return getSnapshot();
    }
    if (id === 'v7_heatmap_narrow') {
      setRuntime({ presetIdx: 0, debugMode: 3, theme: 'dark', speedMult: 0.0, paused: true, wheelPhase: 0.5 });
      renderImmediate();
      return getSnapshot();
    }
    if (id === 'v8_dark_twilight') {
      setRuntime({ presetIdx: 0, debugMode: 0, theme: 'dark', speedMult: 1.0, paused: false, wheelPhase: 0.9 });
      renderImmediate();
      return getSnapshot();
    }
    return getSnapshot();
  }

  function stepPhase(deltaRad) {
    ctx.advancePhase(deltaRad);
    ctx.renderImmediate();
    return ctx.getSnapshot();
  }

  window.__PELICAN_SDF_TEST__ = {
    listPresets: () => [...presets],
    applyPreset,
    stepPhase,
    getSnapshot: () => ({
      ...ctx.getSnapshot(),
      wheelRadius: KINEMATICS.WHEEL_RADIUS,
      gearRatio: KINEMATICS.GEAR_RATIO,
    }),
  };
}
