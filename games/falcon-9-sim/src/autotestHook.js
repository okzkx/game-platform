/**
 * L4 只读 8 视角确定性验收挂钩（静态导入，仅 URL 含 ?autotest=1 时挂载 window.__FALCON9_TEST__）
 * 职责边界：精准复现 8 组双总监必验机位（LC-39A 蓄势开屏、T-0 点火马赫环双帧、Max-Q 云锥、
 * 3 号工程相机地球弧线+分离零 Z-fighting、一级 180° RCS 翻转+格栅舵与二级 PiP、ASDS 展腿落 X 靶心、
 * 412×844 窄屏遥测 HUD 与封面），零侵入正常游玩。
 */
import { FIXED_DT } from './f9Constants.js';

export function installAutotestHook(ctx) {
  const presets = [
    'v1_lc39a_pad_standby',
    'v2_t0_ignition_liftoff',
    'v3_maxq_vapor_cone',
    'v4_cam3_earth_limb_meco_sep',
    'v5_stage1_rcs_flip_gridfins',
    'v6_asds_hoverslam_touchdown',
    'v6b_asds_hoverslam_descent',
    'v7_narrow_412x844_hud',
  ];

  function stepFrames(n = 24) {
    const count = Math.max(1, Math.min(360, Number(n) || 24));
    for (let i = 0; i < count; i++) {
      ctx.stepSimulationFixed(FIXED_DT);
    }
    ctx.renderImmediate(0.016);
    return getSnapshot();
  }

  function applyPreset(id) {
    ctx.setCameraOverride(null);
    ctx.setHudHidden(false);
    ctx.setManualMode(false);
    ctx.setPaused(false);

    if (id === 'v1_lc39a_pad_standby') {
      ctx.setTheme('light');
      ctx.setCamera(1);
      ctx.seekToTime(-8.5);
      ctx.renderImmediate(0.016);
      return getSnapshot();
    }

    if (id === 'v2_t0_ignition_liftoff') {
      ctx.setTheme('light');
      ctx.setCamera(1);
      ctx.seekToTime(0.95);
      ctx.renderImmediate(0.016);
      return getSnapshot();
    }

    if (id === 'v3_maxq_vapor_cone') {
      ctx.setTheme('light');
      ctx.setCamera(2);
      ctx.seekToTime(18.2);
      // 长焦侧前追拍使 Max-Q 凝结云锥、整流罩肩线与 9 机羽流清晰同框
      ctx.setCameraOverride({
        anchor: 'stage1',
        pos: [48.0, 28.0, 62.0],
        look: [0.0, 34.0, 0.0],
        fov: 38,
      });
      ctx.renderImmediate(0.016);
      return getSnapshot();
    }

    if (id === 'v4_cam3_earth_limb_meco_sep') {
      ctx.setTheme('dark');
      ctx.setCamera(3);
      ctx.seekToTime(37.6);
      // 箭体高空分离外侧工程视角：同时拍清蔚蓝地球荧光弧线、一级级间段与远处红热 MVac 真空紫青大羽流
      ctx.setCameraOverride({
        anchor: 'stage1',
        pos: [-38.0, 68.0, 56.0],
        look: [18.0, 42.0, 0.0],
        fov: 54,
      });
      ctx.renderImmediate(0.016);
      return getSnapshot();
    }

    if (id === 'v5_stage1_rcs_flip_gridfins') {
      ctx.setTheme('dark');
      ctx.setCamera(4);
      ctx.seekToTime(41.2);
      // 保留 4 号机位（激活右上二级 Layer 2 3D 画中画），聚焦一级 180° RCS 翻转白雾与展开的 4 片钛格栅舵
      ctx.renderImmediate(0.016);
      return getSnapshot();
    }

    if (id === 'v6b_asds_hoverslam_descent') {
      ctx.setTheme('light');
      ctx.setCamera(4);
      ctx.seekToTime(70.4);
      ctx.renderImmediate(0.016);
      return getSnapshot();
    }

    if (id === 'v6_asds_hoverslam_touchdown') {
      ctx.setTheme('light');
      ctx.setCamera(4);
      ctx.seekToTime(73.2);
      ctx.renderImmediate(0.016);
      return getSnapshot();
    }

    if (id === 'v7_narrow_412x844_hud') {
      ctx.setTheme('warm_beige');
      ctx.setCamera(4);
      ctx.seekToTime(70.2);
      ctx.renderImmediate(0.016);
      return getSnapshot();
    }

    return getSnapshot();
  }

  function getSnapshot() {
    const snap = ctx.getPhysicsSnapshot();
    return {
      missionTime: Math.round(snap.missionTime * 100) / 100,
      stageId: snap.stageId,
      camId: ctx.getActiveCameraId(),
      s1AltitudeKm: Math.round(snap.s1AltitudeKm * 1000) / 1000,
      s2AltitudeKm: Math.round(snap.s2AltitudeKm * 100) / 100,
      s1SpeedKmh: Math.round(snap.s1SpeedKmh),
      qDynamicKpa: Math.round(snap.qDynamicKpa * 10) / 10,
      vaporConeMix: Math.round(snap.vaporConeMix * 100) / 100,
      legDeploy: Math.round(snap.legDeploy * 100) / 100,
      gridFinDeploy: Math.round(snap.gridFinDeploy * 100) / 100,
      landed: snap.landed,
      landingResult: { ...snap.landingResult },
      drawCalls: ctx.getDrawCalls(),
    };
  }

  window.__FALCON9_TEST__ = {
    listPresets: () => [...presets],
    applyPreset,
    stepFrames,
    getSnapshot,
  };
}
