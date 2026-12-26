/**
 * L4 只读 8 视角确定性验收挂钩（静态导入，仅 URL 含 ?autotest=1 时挂载 window.__SKY_RAIDERS_TEST__）
 * 职责边界：精准复现 8 组双总监必验机位（机库选机台、穿拱门双帧、三战机近景墨线桨盘特写、
 * 红外锁定飞弹与 4 层漫画爆炸、80 单位《利维坦号》多部位冒烟激战、深色黄昏红霞、窄屏 412×844 与封面同构），零侵入正常游玩。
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
    const { stage, world, flight, vfx, combat, boss, hud, playerPlanes } = ctx;
    restoreNormalPlaneVisibility();
    hud.setPureOverlayHidden(false);
    ctx.setCameraOverride(null);

    if (id === 'v1_hangar_showcase') {
      ctx.setThemeAndAtmosphere('light', 'day', true);
      ctx.enterHangar('kestrel');
      ctx.setHangarOrbit(0.62, 0.36);
      ctx.syncAndRender(0.016, true);
      return getSnapshot();
    }

    if (id === 'v2_arch_flythrough_combat') {
      ctx.setThemeAndAtmosphere('light', 'day', true);
      ctx.startFlight('kestrel', 1);
      // 正对 0 号海蚀石拱门（z=-72）拉烟压坡穿飞，同时在前方布设两架敌机与一串曳光炮弹
      flight.reset(playerPlanes.kestrel.config, new THREE.Vector3(-2.5, 16.5, -36), 0.04, 0.02);
      flight.state.roll = -0.34;
      flight.state.isBoosting = true;
      flight.state.boostBlend = 0.72;
      flight.snapCameraImmediate();
      // 让侦察机出现在拱门后方天空便于构图聚焦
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
      // 在明澈晴空海湾上空近景并排编队展示红隼/铁砧/银燕三战机，便于检视赛璐璐色阶、分层墨线与金弧桨盘
      const base = new THREE.Vector3(0, 32, -25);
      const specs = [
        { id: 'kestrel', pos: [0, 0.2, 0], rot: [0.06, -0.32, -0.18] },
        { id: 'anvil', pos: [-5.6, -0.5, 1.4], rot: [0.04, -0.24, -0.22] },
        { id: 'swallow', pos: [5.4, 0.6, 1.0], rot: [0.08, -0.38, -0.16] },
      ];
      for (const sp of specs) {
        const p = playerPlanes[sp.id];
        p.root.visible = true;
        p.root.position.set(base.x + sp.pos[0], base.y + sp.pos[1], base.z + sp.pos[2]);
        p.root.rotation.set(sp.rot[0], sp.rot[1], sp.rot[2], 'YXZ');
        p.updateVisuals(0.016, 1.5, 0.85, 0.55, -0.3, 0.2);
      }
      ctx.setCameraOverride({
        pos: new THREE.Vector3(2.8, 35.4, -14.2),
        look: new THREE.Vector3(0.0, 31.8, -25.4),
        fov: 46,
      });
      ctx.syncAndRender(0.016, true);
      return getSnapshot();
    }

    if (id === 'v4_missile_lock_and_explosion') {
      ctx.setThemeAndAtmosphere('light', 'day', true);
      ctx.startFlight('anvil', 3);
      flight.reset(playerPlanes.anvil.config, new THREE.Vector3(0, 34, 14), 0, 0.05);
      flight.snapCameraImmediate();
      // 置定前方红男爵目标锁定红框 + 发射飞弹拖浓白尾烟 + 侧前方 4 层漫画爆炸定格
      const e0 = combat.enemyPool[0];
      e0.pos.set(6, 38, -44);
      e0.yaw = 0.8;
      const e1 = combat.enemyPool[1];
      e1.pos.set(-14, 41, -56);
      combat.state.lockTarget = {
        kind: 'enemy',
        slot: 0,
        id: 'enemy_0',
        pos: e0.pos,
        vel: e0.vel,
        radius: 3.1,
        label: '红男爵王牌机',
      };
      combat.state.lockProgress = 1.0;
      combat.state.locked = true;
      combat.state.score = 4250;
      combat.state.combo = 4;
      hud.showScorePop('ACE SHOT! +1000', 5.0);
      vfx.spawnMissile(new THREE.Vector3(-2.4, 33.4, 6), new THREE.Vector3(0.15, 0.08, -1), combat.state.lockTarget, true, -0.6);
      vfx.spawnMissile(new THREE.Vector3(2.4, 33.4, 6), new THREE.Vector3(-0.1, 0.06, -1), combat.state.lockTarget, true, 0.6);
      stepFixedN(26);
      vfx.spawnExplosion(new THREE.Vector3(-12, 39, -46), 1.65, stage, null);
      stepFixedN(8);
      ctx.syncAndRender(0.016, true);
      return getSnapshot();
    }

    if (id === 'v5_leviathan_boss_battle') {
      ctx.setThemeAndAtmosphere('light', 'day', true);
      ctx.startFlight('kestrel', 4);
      // 固定 Boss 位置于海湾前上方呈 3/4 宏伟巨物姿态，摧毁 3 处炮塔/引擎冒黑烟电火花 + 黑色 Flak 爆团
      boss.state.pos.set(16, 58, -108);
      boss.state.yaw = 0.62;
      boss.state.roll = -0.09;
      boss.syncWorldPositions();
      boss.forceDestroyPart(0, vfx);
      boss.forceDestroyPart(2, vfx);
      boss.forceDestroyPart(4, vfx);
      flight.reset(playerPlanes.kestrel.config, new THREE.Vector3(-8, 42, -26), -0.22, 0.16);
      flight.state.roll = -0.28;
      flight.snapCameraImmediate();
      vfx.spawnFlakCloud(new THREE.Vector3(-18, 48, -68), 5.4);
      vfx.spawnFlakCloud(new THREE.Vector3(6, 54, -74), 5.4);
      combat.state.score = 8650;
      combat.state.combo = 5;
      stepFixedN(54);
      // 再保一次高光黑烟与电火花
      boss.forceDestroyPart(0, vfx);
      ctx.syncAndRender(0.016, true);
      return getSnapshot();
    }

    if (id === 'v6_dusk_crimson_dogfight') {
      ctx.setThemeAndAtmosphere('dark', 'dusk', true);
      ctx.startFlight('swallow', 4);
      boss.state.pos.set(-18, 60, -112);
      boss.state.yaw = -0.58;
      boss.syncWorldPositions();
      boss.forceDestroyPart(1, vfx);
      boss.forceDestroyPart(5, vfx);
      flight.reset(playerPlanes.swallow.config, new THREE.Vector3(10, 40, -24), 0.24, 0.14);
      flight.state.isBoosting = true;
      flight.state.boostBlend = 0.92;
      flight.state.roll = 0.34;
      flight.snapCameraImmediate();
      vfx.spawnExplosion(new THREE.Vector3(-24, 52, -88), 1.55, stage, null);
      combat.state.score = 9400;
      combat.state.combo = 6;
      stepFixedN(22);
      ctx.syncAndRender(0.016, true);
      return getSnapshot();
    }

    if (id === 'v7_narrow_touch_hud') {
      ctx.setThemeAndAtmosphere('warm_beige', 'day', true);
      ctx.startFlight('kestrel', 4);
      boss.state.pos.set(8, 56, -118);
      boss.state.yaw = 0.55;
      boss.syncWorldPositions();
      boss.forceDestroyPart(0, vfx);
      flight.reset(playerPlanes.kestrel.config, new THREE.Vector3(0, 38, -22), -0.06, 0.12);
      flight.snapCameraImmediate();
      combat.state.score = 6200;
      combat.state.combo = 3;
      stepFixedN(24);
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
      boss: bossStatus,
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
