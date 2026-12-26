/**
 * L4 只读多视角确定性验收挂钩（静态导入，仅 URL 含 ?autotest=1 时挂载）
 * 职责边界：覆盖 7 组三维实机确定性验收机位预设（黄金落日追尾、正侧红辐条双帧无滑、红绿灯左倾 9° 撑地、
 * 接鱼鼓囊、星河夜骑、电影低角围巾、窄屏 412×844），零侵入正常游玩。
 */
import * as THREE from 'three';
import { BIKE_DIMS, FIXED_DT } from './mathKinematics.js';

export function installAutotestHook(ctx) {
  const presets = [
    'v1_sunset_chase',
    'v2_side_eval',
    'v3_redlight_stop',
    'v4_fish_catch',
    'v5_starry_night',
    'v6_cinema_scarf',
    'v7_narrow_hud',
  ];

  function applyPreset(id) {
    const { director, pelican, bicycle, stage, hud, orbitCtrl, setRuntime, renderNow } = ctx;
    const st = director.state;
    hud.clearEventBanner();

    if (id === 'v1_sunset_chase') {
      director.resetRun(true);
      pelican.resetPose(bicycle.tiltGroup);
      setRuntime({ camMode: 0, moodIdx: 2, theme: 'warm_beige', paused: false });
      for (let i = 0; i < 120; i++) {
        director.stepFixed(FIXED_DT, { throttle: 0.72, brake: 0, steer: 0, catchFish: false }, true);
        // 持续侧风将围巾尾段向后上方（左后外侧）甩出背部轮廓 1+ 个头宽，呈飘逸 S 弧线
        st.crossWindX = -2.85;
        pelican.stepFixedPhysics(FIXED_DT, st, bicycle.tiltGroup);
      }
      // 头部向右侧轻转 24°，在 3/4 侧后机位下清晰展露黑框大眼白、修长橘黄大喙与垂坠暖米喉囊
      st.lookAtFishYaw = -0.58;
      for (let i = 0; i < 10; i++) {
        st.crossWindX = -2.85;
        pelican.stepFixedPhysics(FIXED_DT, st, bicycle.tiltGroup);
      }
      // 前方放置一条闪光跃空黄金锦鲤增强首屏海岸生机
      const f = director.spawnLeapingFish(true);
      if (f) {
        f.s = st.worldDist + 5.6;
        f.x = -1.1;
        f.y = 1.45;
        f.vx = 1.6;
        f.vy = 1.2;
      }
      renderNow(0.016, true);
      return getSnapshot();
    }

    if (id === 'v2_side_eval') {
      director.resetRun(false);
      pelican.resetPose(bicycle.tiltGroup);
      setRuntime({ camMode: 1, moodIdx: 3, theme: 'light', paused: false });
      // 在清新正午无遮挡正侧机位匀速巡航（双帧连拍验红验证辐条旋转、脚蹼锁死踏板与像素哈希互异）
      for (let i = 0; i < 85; i++) {
        director.stepFixed(FIXED_DT, { throttle: 0.75, brake: 0, steer: 0, catchFish: false }, false);
        pelican.stepFixedPhysics(FIXED_DT, st, bicycle.tiltGroup);
      }
      renderNow(0.016, true);
      return getSnapshot();
    }

    if (id === 'v3_redlight_stop') {
      director.resetRun(false);
      pelican.resetPose(bicycle.tiltGroup);
      setRuntime({ camMode: 3, moodIdx: 2, theme: 'warm_beige', paused: false });
      // 摆位于斑马线停线前，刹停触发完整左倾 +9° 左脚平贴木板 y=0（带接触影）、过街螃蟹与醒目红灯全入画
      st.worldDist = 66.8;
      st.crosswalk.nextS = 70.2;
      st.crosswalk.phase = 'red';
      st.crosswalk.phaseTimer = 2.6;
      st.crosswalk.crossersProgress = 0.52;
      for (let i = 0; i < 240; i++) {
        director.stepFixed(FIXED_DT, { throttle: 0, brake: 1, steer: 0, catchFish: false }, true);
        pelican.stepFixedPhysics(FIXED_DT, st, bicycle.tiltGroup);
      }
      // 后拉微偏左后视角：低矮发光红绿灯头落于右上三分点且保留天空留白，左倾 9° 撑地脚底与过街小螃蟹尽收眼底
      orbitCtrl.setAngles(THREE.MathUtils.degToRad(-24), THREE.MathUtils.degToRad(14), 4.05, true);
      hud.showEventBanner('🌟 文明绅士鹈鹕 +150 分！', 'gold', 5.0);
      setRuntime({ paused: true, hidePausePill: true });
      renderNow(0.016, true);
      return getSnapshot();
    }

    if (id === 'v4_fish_catch') {
      director.resetRun(false);
      pelican.resetPose(bicycle.tiltGroup);
      setRuntime({ camMode: 3, moodIdx: 2, theme: 'warm_beige', paused: false });
      st.pouchFishCount = 2;
      st.pouchFishGolden[0] = false;
      st.pouchFishGolden[1] = true;
      st.basketFishCount = 4;
      st.totalFishCaught = 6; // 与喉囊 2/3 + 鱼篓 4 条严格同源一致
      st.score = 650;
      st.combo = 3;
      st.worldDist = 7.4; // 错开背景黑色路灯杆相位，彻底避免灯杆从鹈鹕头后穿出
      for (let i = 0; i < 90; i++) {
        director.stepFixed(FIXED_DT, { throttle: 0.72, brake: 0, steer: 0, catchFish: i >= 45 }, false);
        pelican.stepFixedPhysics(FIXED_DT, st, bicycle.tiltGroup);
      }
      st.beakOpen = 0.94;
      pelican.pulsePouch(1.6);
      for (let i = 0; i < 8; i++) {
        pelican.stepFixedPhysics(FIXED_DT, st, bicycle.tiltGroup);
      }
      // 清除无关障碍，将柔鳍黄金锦鲤置于张开的大橘黄上下喙正前方（远离左上 HUD 且避开背景灯杆）
      const f = director.spawnLeapingFish(true);
      if (f) {
        f.s = st.worldDist + 0.50;
        f.x = st.laneX - 0.05;
        f.y = 1.42;
        f.vx = 0.22;
        f.vz = 1.85;
        f.vy = -0.35;
      }
      orbitCtrl.setAngles(THREE.MathUtils.degToRad(-126), THREE.MathUtils.degToRad(11), 2.85, true);
      hud.showEventBanner('🐟 黄金锦鲤 +150 · 喉囊鼓大！', 'gold', 5.0);
      setRuntime({ paused: true, hidePausePill: true });
      renderNow(0.016, true);
      return getSnapshot();
    }

    if (id === 'v5_starry_night') {
      director.resetRun(true);
      pelican.resetPose(bicycle.tiltGroup);
      setRuntime({ camMode: 0, moodIdx: 0, theme: 'dark', paused: false });
      st.basketFishCount = 5;
      st.totalFishCaught = 5;
      st.score = 1280;
      for (let i = 0; i < 110; i++) {
        director.stepFixed(FIXED_DT, { throttle: 0.78, brake: 0, steer: 0, catchFish: false }, true);
        pelican.stepFixedPhysics(FIXED_DT, st, bicycle.tiltGroup);
      }
      renderNow(0.016, true);
      return getSnapshot();
    }

    if (id === 'v6_cinema_scarf') {
      director.resetRun(false);
      pelican.resetPose(bicycle.tiltGroup);
      setRuntime({ camMode: 2, moodIdx: 2, theme: 'warm_beige', paused: false });
      st.crossWindX = 1.25;
      st.basketFishCount = 6;
      st.totalFishCaught = 6;
      for (let i = 0; i < 150; i++) {
        director.stepFixed(FIXED_DT, { throttle: 0.96, brake: 0, steer: 0, catchFish: false }, false);
        st.crossWindX = 1.2;
        pelican.stepFixedPhysics(FIXED_DT, st, bicycle.tiltGroup);
      }
      renderNow(0.016, true);
      return getSnapshot();
    }

    if (id === 'v7_narrow_hud') {
      director.resetRun(true);
      pelican.resetPose(bicycle.tiltGroup);
      setRuntime({ camMode: 0, moodIdx: 2, theme: 'light', paused: false });
      st.pouchFishCount = 1;
      st.totalFishCaught = 1;
      st.score = 420;
      for (let i = 0; i < 80; i++) {
        director.stepFixed(FIXED_DT, { throttle: 0.72, brake: 0, steer: 0, catchFish: false }, true);
        pelican.stepFixedPhysics(FIXED_DT, st, bicycle.tiltGroup);
      }
      renderNow(0.016, true);
      return getSnapshot();
    }

    return getSnapshot();
  }

  function getSnapshot() {
    const st = ctx.director.state;
    return {
      worldDist: +st.worldDist.toFixed(3),
      speed: +st.speed.toFixed(3),
      wheelAngle: +st.wheelAngle.toFixed(4),
      expectedWheelAngle: +(st.worldDist / BIKE_DIMS.WHEEL_RADIUS).toFixed(4),
      rollDeg: +THREE.MathUtils.radToDeg(st.rollZ).toFixed(2),
      stopBlend: +st.stopBlend.toFixed(4),
      pouchFishCount: st.pouchFishCount,
      moodIdx: ctx.stage.getMoodIndex(),
      fov: +ctx.stage.camera.fov.toFixed(1),
      ...ctx.pelican.lastIkStats,
    };
  }

  window.__PELICAN_TEST__ = {
    listPresets: () => [...presets],
    applyPreset,
    getSnapshot,
  };
}
