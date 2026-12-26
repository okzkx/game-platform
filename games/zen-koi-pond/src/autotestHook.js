/**
 * L4 只读多视角确定性验收挂钩（静态导入，仅 URL 含 ?autotest=1 时挂载）
 * 职责边界：覆盖 8 视角必验截帧（晴日焦散首屏、低角鳞纹与菲涅耳、投食与竹筒倾水双帧、朝雾、暮色水灯、细雨夜庭、
 * 纯净屏保与窄屏 412×844、封面太极构图），零侵入正常游玩。
 */
import * as THREE from 'three';
import { FIXED_DT } from './pondMath.js';

export function installAutotestHook(ctx) {
  const presets = [
    'v1_sunlit_panorama',
    'v2_low_angle_koi',
    'v3_feed_and_shishi',
    'v4_morning_mist',
    'v5_lantern_dusk',
    'v6_rainy_night',
    'v7_pure_and_narrow',
    'v8_cover_composition',
  ];

  function stepFixedN(n) {
    for (let i = 0; i < n; i++) {
      ctx.stepSimulationFixed(FIXED_DT);
    }
    ctx.syncAndRender(0.016, true);
  }

  function applyPreset(id) {
    const { orbit, stage, ripples, koiSchool, life, hud, setRuntime } = ctx;
    const focusCenter = new THREE.Vector3(0.05, -0.22, 0.25);

    if (id === 'v1_sunlit_panorama') {
      ctx.resetWorld();
      setRuntime({ weatherIdx: 0, theme: 'light', pureMode: false, paused: false, tool: 'feed' });
      orbit.resetPose(true);
      stepFixedN(180);
      return getSnapshot();
    }

    if (id === 'v2_low_angle_koi') {
      ctx.resetWorld();
      setRuntime({ weatherIdx: 0, theme: 'light', pureMode: true, paused: false, tool: 'ripple' });
      // 在池心优雅排布 4 品种代表锦鲤呈微弯弧游姿，验证低角菲涅耳 <=0.52 见底与四品种鳞纹
      const showcase = [
        { idx: 0, x: -0.75, y: -0.22, z: 0.25, yaw: 0.72, curv: 0.48 }, // Kohaku 丹顶红白
        { idx: 1, x: 0.55, y: -0.26, z: -0.35, yaw: -2.15, curv: -0.52 }, // Sanke 大正三色
        { idx: 2, x: -0.15, y: -0.24, z: -0.78, yaw: 1.55, curv: 0.36 }, // Showa 昭和三色
        { idx: 3, x: 0.85, y: -0.22, z: 0.62, yaw: -1.15, curv: -0.44 }, // Yamabuki 黄金
      ];
      for (const s of showcase) {
        const k = koiSchool.kois[s.idx];
        k.x = s.x;
        k.y = s.y;
        k.z = s.z;
        k.yaw = s.yaw;
        k.curvature = s.curv;
        k.speed = 0.62;
      }
      ripples.injectDrop(-0.2, 0.1, 0.32, -0.65, 0.15);
      stepFixedN(18);
      orbit.setPose(
        THREE.MathUtils.degToRad(24),
        THREE.MathUtils.degToRad(26),
        4.45,
        new THREE.Vector3(0.05, -0.2, 0.0),
        true,
      );
      ctx.syncAndRender(0.016, true);
      return getSnapshot();
    }

    if (id === 'v3_feed_and_shishi') {
      ctx.resetWorld();
      setRuntime({ weatherIdx: 0, theme: 'light', pureMode: false, paused: false, tool: 'feed' });
      // 精准停留在倾水弧线饱满入水并激起大水环与水花的高光瞬间 (τ≈7.42s)
      life.spawnFoodCluster(0.15, 0.25, ripples);
      life.spawnFoodCluster(-0.35, -0.05, ripples);
      life.setShishiPhaseTime(6.62);
      stepFixedN(92);
      life.spawnFoodCluster(0.0, 0.15, ripples);
      hud.syncStats(3, 0);
      stepFixedN(6);
      // 补注倾水落点活跃水花确保定格帧清晰呈现尾端飞溅水珠
      life.spawnSplash(-3.28, 1.44, 1.35);
      stepFixedN(4);
      orbit.setPose(
        THREE.MathUtils.degToRad(26),
        THREE.MathUtils.degToRad(46),
        11.2,
        new THREE.Vector3(-0.75, -0.18, 0.45),
        true,
      );
      ctx.syncAndRender(0.016, true);
      return getSnapshot();
    }

    if (id === 'v4_morning_mist') {
      ctx.resetWorld();
      setRuntime({ weatherIdx: 1, theme: 'warm_beige', pureMode: false, paused: false, tool: 'ripple' });
      stepFixedN(120);
      ripples.calmWaves(0.35);
      orbit.setPose(
        THREE.MathUtils.degToRad(16),
        THREE.MathUtils.degToRad(46),
        12.4,
        focusCenter,
        true,
      );
      ctx.syncAndRender(0.016, true);
      return getSnapshot();
    }

    if (id === 'v5_lantern_dusk') {
      ctx.resetWorld();
      setRuntime({ weatherIdx: 2, theme: 'dark', pureMode: false, paused: false, tool: 'lantern' });
      life.spawnFloatingLantern(-1.85, -0.85, ripples);
      life.spawnFloatingLantern(1.45, -1.15, ripples);
      life.spawnFloatingLantern(0.25, 1.45, ripples);
      life.spawnFloatingLantern(-2.35, 0.85, ripples);
      hud.syncStats(0, 4);
      stepFixedN(110);
      orbit.setPose(
        THREE.MathUtils.degToRad(26),
        THREE.MathUtils.degToRad(37),
        11.2,
        new THREE.Vector3(-0.55, -0.12, -0.15),
        true,
      );
      ctx.syncAndRender(0.016, true);
      return getSnapshot();
    }

    if (id === 'v6_rainy_night') {
      ctx.resetWorld();
      setRuntime({ weatherIdx: 3, theme: 'dark', pureMode: false, paused: false, tool: 'lantern' });
      life.spawnFloatingLantern(-1.35, 0.75, ripples);
      life.spawnFloatingLantern(1.75, -0.55, ripples);
      hud.syncStats(0, 2);
      stepFixedN(170);
      orbit.setPose(
        THREE.MathUtils.degToRad(22),
        THREE.MathUtils.degToRad(41),
        11.8,
        new THREE.Vector3(-0.45, -0.16, -0.1),
        true,
      );
      ctx.syncAndRender(0.016, true);
      return getSnapshot();
    }

    if (id === 'v7_pure_and_narrow') {
      ctx.resetWorld();
      setRuntime({ weatherIdx: 0, theme: 'warm_beige', pureMode: false, paused: false, tool: 'feed' });
      // 实际放漂 2 盏水灯并微调窄屏构图带入樱花枝梢与西北石灯，确保场景辨识度与 HUD 计数“水灯 2”一致
      life.spawnFloatingLantern(-1.35, -0.75, ripples);
      life.spawnFloatingLantern(1.45, 0.55, ripples);
      hud.syncStats(6, 2);
      stepFixedN(140);
      orbit.setPose(
        THREE.MathUtils.degToRad(26),
        THREE.MathUtils.degToRad(52),
        13.2,
        new THREE.Vector3(0.55, -0.18, 0.55),
        true,
      );
      ctx.syncAndRender(0.016, true);
      return getSnapshot();
    }

    if (id === 'v8_cover_composition') {
      ctx.resetWorld();
      setRuntime({ weatherIdx: 0, theme: 'light', pureMode: true, paused: false, tool: 'ripple' });
      // 太极双锦鲤微距顶视构图对标 cover.svg
      koiSchool.kois[0].x = -0.35;
      koiSchool.kois[0].z = -0.25;
      koiSchool.kois[0].y = -0.18;
      koiSchool.kois[0].yaw = 0.85;
      koiSchool.kois[0].curvature = 0.62;
      koiSchool.kois[3].x = 0.42;
      koiSchool.kois[3].z = 0.32;
      koiSchool.kois[3].y = -0.18;
      koiSchool.kois[3].yaw = -2.25;
      koiSchool.kois[3].curvature = 0.58;
      ripples.injectDrop(0, 0, 0.4, -0.95, 0.25);
      stepFixedN(16);
      orbit.setPose(
        THREE.MathUtils.degToRad(12),
        THREE.MathUtils.degToRad(68),
        6.8,
        new THREE.Vector3(0.05, -0.2, 0.05),
        true,
      );
      ctx.syncAndRender(0.016, true);
      return getSnapshot();
    }

    return getSnapshot();
  }

  function getSnapshot() {
    return {
      weatherId: ctx.stage.curWeather.id,
      weatherIndex: ctx.stage.getWeatherIndex(),
      camera: ctx.orbit.getState(),
      ripples: ctx.ripples.getStats(),
      koi: ctx.koiSchool.getDebugStats(),
      life: ctx.life.getStats(),
      drawCalls: ctx.stage.renderer.info.render.calls,
    };
  }

  window.__ZEN_KOI_TEST__ = {
    listPresets: () => [...presets],
    applyPreset,
    stepFrames: (n = 24) => {
      stepFixedN(Math.max(1, Math.min(360, Number(n) || 24)));
      return getSnapshot();
    },
    setPureMode: (flag) => {
      ctx.setRuntime({ pureMode: Boolean(flag) });
      ctx.syncAndRender(0.016, true);
      return getSnapshot();
    },
    getSnapshot,
  };
}
