/**
 * L4 只读 8 视角确定性验收挂钩（静态导入，仅 URL 含 ?autotest=1 时挂载 window.__FALCON9_TEST__）
 * 职责边界：精准复现双总监必验机位（LC-39A 蓄势、T+2.8s 离架全火焰+马赫环双帧、Max-Q 整流罩肩部软云锥+全火焰、
 * 高空分离地球深蓝弧线+红热 MVac 真空羽流、一级 RCS 白雾+4 展开钛格栅舵与二级 120km 地球 PiP、ASDS 高俯角 X 靶心降落与着陆、
 * 412×844 窄屏完整遥测适配），零侵入正常游玩。
 */
import { FIXED_DT } from './f9Constants.js';

export function installAutotestHook(ctx) {
  const presets = [
    'v1_lc39a_pad_standby',
    'v2_t0_ignition_liftoff',
    'v3_maxq_vapor_cone',
    'v4_cam3_earth_limb_meco_sep',
    'v5_stage1_rcs_flip_gridfins',
    'v6b_asds_hoverslam_descent',
    'v6_asds_hoverslam_touchdown',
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
      // T+2.75s：火箭离架约 24m，9 机炽白焰芯 + 5-6 颗马赫环与暖橙火照水冷白雾完整显露在底部 HUD 之上
      ctx.seekToTime(2.75);
      ctx.renderImmediate(0.016);
      return getSnapshot();
    }

    if (id === 'v3_maxq_vapor_cone') {
      ctx.setTheme('light');
      ctx.setCamera(2);
      ctx.seekToTime(18.2);
      // 完整收纳 70m 整箭鼻锥、整流罩肩部轴对称软雾环与下方清晰马赫环煤油尾焰（完整落于底部 HUD 之上）
      ctx.setCameraOverride({
        anchor: 'stage1',
        pos: [92.0, 22.0, 138.0],
        look: [4.0, 14.0, 0.0],
        fov: 48,
      });
      ctx.renderImmediate(0.016);
      return getSnapshot();
    }

    if (id === 'v4_cam3_earth_limb_meco_sep') {
      ctx.setTheme('dark');
      ctx.setCamera(3);
      // T+34.30s：完整收容 47m 一级全箭（底部引擎高于 HUD）与右上二级整箭+红热 MVac+真空羽流对角构图，下方深蓝地球与极薄蓝边
      ctx.seekToTime(34.3);
      const snap = ctx.getPhysicsSnapshot();
      const dx = snap.s2Pos.x - snap.s1Pos.x;
      const dy = snap.s2Pos.y - snap.s1Pos.y;
      const sepDist = Math.hypot(dx, dy);
      const midX = dx * 0.50 + 14.0;
      const midY = dy * 0.54 + 14.0;
      const camZ = Math.max(166.0, sepDist * 1.78);
      ctx.setCameraOverride({
        anchor: 'stage1',
        pos: [midX - camZ * 0.10, midY + camZ * 0.14, camZ],
        look: [midX + 6.0, midY - camZ * 0.02, 0.0],
        fov: 52,
      });
      ctx.renderImmediate(0.016);
      return getSnapshot();
    }

    if (id === 'v5_stage1_rcs_flip_gridfins') {
      ctx.setTheme('dark');
      ctx.setCamera(4);
      // T+41.8s：4 片放大钛合金格栅舵已展开 >90% 且顶部冷氮气 RCS 脉冲活跃喷射，右上角同步开启二级 120km 地球 3D 画中画
      ctx.seekToTime(41.8);
      ctx.renderImmediate(0.016);
      return getSnapshot();
    }

    if (id === 'v6b_asds_hoverslam_descent') {
      ctx.setTheme('light');
      ctx.setCamera(4);
      // T+69.75s：距甲板 ~18m 展腿悬停降落，整箭顶留足天空安全余量，单机尾焰直射发光 X 靶心激发径向暖橙气浪盘与蒸汽
      ctx.seekToTime(69.75);
      ctx.renderImmediate(0.016);
      return getSnapshot();
    }

    if (id === 'v6_asds_hoverslam_touchdown') {
      ctx.setTheme('light');
      ctx.setCamera(4);
      // T+72.4s：重度烧蚀积碳一级稳立 X 靶心，4 条碳纤维腿贴合甲板，旁飘柔和冷却白汽与同系深色玻璃 BULLSEYE 结算卡
      ctx.seekToTime(72.4);
      ctx.renderImmediate(0.016);
      return getSnapshot();
    }

    if (id === 'v7_narrow_412x844_hud') {
      ctx.setTheme('warm_beige');
      ctx.setCamera(4);
      ctx.seekToTime(69.5);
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
      s1PitchDeg: Math.round(snap.s1PitchDeg),
      qDynamicKpa: Math.round(snap.qDynamicKpa * 10) / 10,
      vaporConeMix: Math.round(snap.vaporConeMix * 100) / 100,
      legDeploy: Math.round(snap.legDeploy * 100) / 100,
      gridFinDeploy: Math.round(snap.gridFinDeploy * 100) / 100,
      rcsMask: snap.rcsMask,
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
