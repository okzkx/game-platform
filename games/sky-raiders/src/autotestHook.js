/**
 * L4 只读 8 视角确定性验收挂钩（静态导入，仅 URL 含 ?autotest=1 时挂载 window.__SKY_RAIDERS_TEST__）
 * 职责边界：精准复现 8 组双总监必验机位（机库仰视晴空、压坡穿拱门双帧、开阔海面三战机特写、
 * 无遮挡导弹与硬切爆炸、雪茄形《利维坦号》Boss 多部位冒烟、黄昏暖橙轮廓光、窄屏 412×844 与封面同构），零侵入正常游玩。
 */
import * as THREE from 'three';
import { FIXED_DT } from './skyMath.js';

export function installAutotestHook(ctx) {
  const presets = [
    'v1_hangar_showcase',
    'v2_arch_flythrough_combat',
    'v3_three_fighters_closeup',
    'v4_missile_lock_and_explosion',
    'v5_leviathan_boss_battle',
    'v6_dusk_crimson_dogfight',
    'v7_narrow_touch_hud',
    'v8_cover_composition',
  ];

  function stepFixedN(n) {
    for (let i = 0; i < n; i++) {
      ctx.stepSimulationFixed(FIXED_DT);
    }
    ctx.syncAndRender(0.016, true);
  }

  function restoreNormalPlaneVisibility() {
    const active = ctx.getActivePlane();
    for (const key of Object.keys(ctx.playerPlanes)) {
      ctx.playerPlanes[key].root.visible = ctx.playerPlanes[key] === active;
      ctx.playerPlanes[key].setHighlighted(false);
    }
  }

  function applyPreset(id) {
    const { stage, flight, vfx, combat, boss, hud, playerPlanes } = ctx;
    restoreNormalPlaneVisibility();
    hud.setPureOverlayHidden(false);
    ctx.setCameraOverride(null);

    if (id === 'v1_hangar_showcase') {
      ctx.setThemeAndAtmosphere('light', 'day', true);
      ctx.enterHangar('kestrel');
      // 3/4 侧前仰视：桨盘偏置右侧完整露出猩红双翼机身与座舱，背景清澈晴空无遮挡
      ctx.setHangarOrbit(2.08, 0.08);
      ctx.syncAndRender(0.016, true);
      return getSnapshot();
    }

    if (id === 'v2_arch_flythrough_combat') {
      ctx.setThemeAndAtmosphere('light', 'day', true);
      ctx.startFlight('kestrel', 1);
      hud.clearTransientOverlays();
      flight.reset(playerPlanes.kestrel.config, new THREE.Vector3(-2.5, 16.5, -36), 0.04, 0.02);
      flight.state.roll = -0.36;
      flight.state.isBoosting = true;
      flight.state.boostBlend = 0.62;
      flight.snapCameraImmediate();
      combat.enemyPool[0].pos.set(6, 22, -102);
      combat.enemyPool[1].pos.set(-14, 25, -112);
      stepFixedN(26);
      vfx.tryFirePlayerGun(0.016, true, flight.state, playerPlanes.kestrel.config, null);
      stepFixedN(6);
      ctx.syncAndRender(0.016, true);
      return getSnapshot();
    }

    if (id === 'v3_three_fighters_closeup') {
      ctx.setThemeAndAtmosphere('light', 'day', true);
      ctx.startFlight('kestrel', 1);
      hud.setPureOverlayHidden(true);
      // 编队置于开阔蓝海与天青晴空前（远景仅淡淡海天与拱门），确保三机红/绿/蓝轮廓极高分离度
      const base = new THREE.Vector3(62, 46, 38);
      const specs = [
        { id: 'kestrel', pos: [0, 0.25, 0], rot: [0.06, 2.38, -0.18] },
        { id: 'anvil', pos: [-4.8, -0.45, -1.0], rot: [0.04, 2.44, -0.22] },
        { id: 'swallow', pos: [4.8, 0.55, -0.7], rot: [0.08, 2.32, -0.15] },
      ];
      for (const sp of specs) {
        const p = playerPlanes[sp.id];
        p.root.visible = true;
        p.root.position.set(base.x + sp.pos[0], base.y + sp.pos[1], base.z + sp.pos[2]);
        p.root.rotation.set(sp.rot[0], sp.rot[1], sp.rot[2], 'YXZ');
        p.updateVisuals(0.016, 1.5, 0.85, 0.45, -0.28, 0.18);
      }
      ctx.setCameraOverride({
        pos: new THREE.Vector3(58.4, 49.6, 24.6),
        look: new THREE.Vector3(61.8, 45.8, 38.0),
        fov: 47,
      });
      ctx.syncAndRender(0.016, true);
      return getSnapshot();
    }

    if (id === 'v4_missile_lock_and_explosion') {
      ctx.setThemeAndAtmosphere('light', 'day', true);
      ctx.startFlight('anvil', 3);
      hud.clearTransientOverlays();
      // 抬高航高使橄榄绿铁砧清晰映衬在蔚蓝海面与晴空背景前（彻底分离拱顶草皮）
      flight.reset(playerPlanes.anvil.config, new THREE.Vector3(-4, 43, 18), 0, 0.04);
      flight.state.roll = -0.22;
      flight.snapCameraImmediate();
      const e0 = combat.enemyPool[0];
      e0.pos.set(16, 48, -46);
      e0.yaw = 0.7;
      const e1 = combat.enemyPool[1];
      e1.pos.set(-16, 49, -56);
      combat.state.lockTarget = e0.targetView;
      combat.state.lockProgress = 1.0;
      combat.state.locked = true;
      combat.state.score = 4250;
      combat.state.combo = 4;
      hud.showScorePop('ACE SHOT! +1000', 5.0);
      vfx.spawnMissile(new THREE.Vector3(-6.4, 42.2, 8), new THREE.Vector3(0.26, 0.08, -1), e0.targetView, true, -0.5);
      vfx.spawnMissile(new THREE.Vector3(-1.4, 42.2, 8), new THREE.Vector3(0.18, 0.06, -1), e0.targetView, true, 0.5);
      stepFixedN(26);
      vfx.spawnExplosion(new THREE.Vector3(-18, 46, -42), 1.8, stage, null);
      stepFixedN(4);
      ctx.syncAndRender(0.016, true);
      return getSnapshot();
    }

    if (id === 'v5_leviathan_boss_battle') {
      ctx.setThemeAndAtmosphere('light', 'day', true);
      ctx.startFlight('kestrel', 4);
      hud.clearTransientOverlays();
      boss.state.pos.set(14, 52, -138);
      boss.state.yaw = 0.62;
      boss.state.roll = -0.08;
      boss.syncWorldPositions();
      boss.forceDestroyPart(0, vfx);
      boss.forceDestroyPart(2, vfx);
      boss.forceDestroyPart(4, vfx);
      flight.reset(playerPlanes.kestrel.config, new THREE.Vector3(-8, 42, -22), -0.18, 0.09);
      flight.state.roll = -0.3;
      flight.snapCameraImmediate();
      vfx.spawnFlakCloud(new THREE.Vector3(-20, 46, -74), 5.4);
      vfx.spawnFlakCloud(new THREE.Vector3(8, 50, -82), 5.4);
      combat.state.score = 8650;
      combat.state.combo = 5;
      stepFixedN(54);
      boss.forceDestroyPart(0, vfx);
      ctx.syncAndRender(0.016, true);
      return getSnapshot();
    }

    if (id === 'v6_dusk_crimson_dogfight') {
      ctx.setThemeAndAtmosphere('dark', 'dusk', true);
      ctx.startFlight('swallow', 4);
      hud.clearTransientOverlays();
      boss.state.pos.set(-14, 56, -138);
      boss.state.yaw = -0.58;
      boss.syncWorldPositions();
      boss.forceDestroyPart(1, vfx);
      boss.forceDestroyPart(5, vfx);
      flight.reset(playerPlanes.swallow.config, new THREE.Vector3(12, 42, -22), 0.22, 0.11);
      flight.state.isBoosting = true;
      flight.state.boostBlend = 0.92;
      flight.state.roll = 0.34;
      flight.snapCameraImmediate();
      vfx.spawnExplosion(new THREE.Vector3(-24, 50, -96), 1.6, stage, null);
      combat.state.score = 9400;
      combat.state.combo = 6;
      stepFixedN(18);
      ctx.syncAndRender(0.016, true);
      return getSnapshot();
    }

    if (id === 'v7_narrow_touch_hud') {
      ctx.setThemeAndAtmosphere('warm_beige', 'day', true);
      ctx.startFlight('kestrel', 4);
      hud.clearTransientOverlays();
      boss.state.pos.set(8, 68, -148);
      boss.state.yaw = 0.55;
      boss.syncWorldPositions();
      boss.forceDestroyPart(0, vfx);
      // 抬高航高使红隼清晰落于天青晴空与湛蓝海面背景前，不与下方拱顶草皮重叠
      flight.reset(playerPlanes.kestrel.config, new THREE.Vector3(0, 50, -24), -0.05, 0.08);
      flight.state.roll = -0.24;
      flight.snapCameraImmediate();
      combat.state.score = 6200;
      combat.state.combo = 3;
      stepFixedN(20);
      ctx.syncAndRender(0.016, true);
      return getSnapshot();
    }

    if (id === 'v8_cover_composition') {
      ctx.setThemeAndAtmosphere('light', 'day', true);
      ctx.startFlight('kestrel', 4);
      hud.setPureOverlayHidden(true);
      boss.state.pos.set(28, 62, -130);
      boss.state.yaw = 0.72;
      boss.syncWorldPositions();
      flight.reset(playerPlanes.kestrel.config, new THREE.Vector3(-10, 26, -30), -0.18, -0.08);
      flight.state.roll = -0.45;
      flight.state.isBoosting = true;
      flight.state.boostBlend = 0.8;
      stepFixedN(18);
      ctx.setCameraOverride({
        pos: new THREE.Vector3(-18.5, 29.2, -21.5),
        look: new THREE.Vector3(4.0, 28.0, -78.0),
        fov: 52,
      });
      ctx.syncAndRender(0.016, true);
      return getSnapshot();
    }

    return getSnapshot();
  }

  function getSnapshot() {
    const bossStatus = ctx.boss.getHudStatus();
    return {
      mode: ctx.getMode(),
      planeId: ctx.getActivePlane().id,
      atmosphere: ctx.getAtmosphere(),
      wave: ctx.combat.state.wave,
      score: ctx.combat.state.score,
      combo: ctx.combat.state.combo,
      hp: ctx.flight.state.hp,
      boss: { ...bossStatus },
      drawCalls: ctx.getLastDrawCalls(),
    };
  }

  window.__SKY_RAIDERS_TEST__ = {
    listPresets: () => [...presets],
    applyPreset,
    stepFrames: (n = 30) => {
      stepFixedN(Math.max(1, Math.min(360, Number(n) || 30)));
      return getSnapshot();
    },
    getSnapshot,
  };
}
