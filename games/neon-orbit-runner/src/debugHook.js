/**
 * 《霓虹轨道冲刺 V2》L3 确定性 8 视角双总监验收调试挂钩（window.__NOR_DEBUG__）。
 * 供 16.4 隔离实跑采集 8 视角高清成图、像素哈希双帧验证与 3000 波保解在线自检使用。
 */

import { ENTITY_KIND, FIXED_DT, LANES } from './constants.js';
import { clearEntityPool, verifySolvabilityBatch } from './waveDirector.js';

const PRESET_LIST = Object.freeze([
  'v1_hangar_cruise_sunset',
  'v2_zone1_bank_cut_pair',
  'v3_craft_fresnel_shield_closeup',
  'v4_slam_shockwave_break',
  'v5_nearmiss_arc_beam_drone',
  'v6_zone2_overdrive_smash_climax',
  'v7_overdrive_recover_narrow_hud',
  'v8_cover_composition_ref',
]);

function placePresetEntity(pool, idx, kind, lane, anchorDist, extra = {}) {
  pool.active[idx] = 1;
  pool.kind[idx] = kind;
  pool.lane[idx] = lane;
  pool.nearMissDone[idx] = 0;
  pool.anchorDist[idx] = anchorDist;
  pool.xLocal[idx] = extra.xLocal ?? LANES[lane];
  pool.yLocal[idx] = extra.yLocal ?? (kind === ENTITY_KIND.CRYSTAL ? 1.05 : (kind === ENTITY_KIND.DRONE ? 1.15 : 0));
  pool.halfW[idx] = extra.halfW ?? 0.65;
  pool.minY[idx] = extra.minY ?? (kind === ENTITY_KIND.BEAM ? 1.65 : 0);
  pool.maxY[idx] = extra.maxY ?? (kind === ENTITY_KIND.PILLAR ? 4.4 : 1.05);
  pool.halfD[idx] = extra.halfD ?? 0.6;
  pool.phase[idx] = extra.phase ?? 0;
  pool.auxLaneB[idx] = extra.auxLaneB ?? lane;
}

export function installDebugHook(ctx) {
  function applyPreset(presetId) {
    const { state, pool, vfx, craft, hud, syncAndRender, setCameraOverride, setTheme, resetRun } = ctx;
    setCameraOverride(null);

    if (presetId === 'v1_hangar_cruise_sunset') {
      resetRun('interceptor', 'hangar');
      state.distance = 120;
      state.simTime = 1.4;
      state.x = 0;
      state.vx = 0;
      state.steerRoll = 0.08;
      clearEntityPool(pool);
      hud.setMode('hangar');
      syncAndRender(true);
    } else if (presetId === 'v2_zone1_bank_cut_pair') {
      resetRun('interceptor', 'playing');
      state.distance = 260;
      state.simTime = 4.2;
      state.targetLane = 2;
      state.x = 1.35;
      state.vx = 28.0;
      state.steerRoll = -0.44;
      state.score = 4820;
      state.combo = 4;
      state.overdriveCharge = 0.68;
      clearEntityPool(pool);
      placePresetEntity(pool, 0, ENTITY_KIND.PILLAR, 0, 286);
      placePresetEntity(pool, 1, ENTITY_KIND.GATE, 1, 286);
      placePresetEntity(pool, 2, ENTITY_KIND.CRYSTAL, 2, 278, { yLocal: 1.08 });
      placePresetEntity(pool, 3, ENTITY_KIND.CRYSTAL, 2, 283, { yLocal: 1.08 });
      placePresetEntity(pool, 4, ENTITY_KIND.PILLAR, 2, 318);
      placePresetEntity(pool, 5, ENTITY_KIND.BEAM, 1, 318);
      hud.setMode('playing');
      // 铺平并推进一小段轨迹，展示干净压弯翼尖流光
      syncAndRender(true);
      for (let i = 0; i < 18; i++) ctx.stepFixed(1);
    } else if (presetId === 'v3_craft_fresnel_shield_closeup') {
      resetRun('striker', 'playing');
      craft.setCraftVariant('striker');
      hud.setSelectedCraft('striker');
      state.distance = 420;
      state.simTime = 8.0;
      state.x = 0;
      state.vx = 0;
      state.steerRoll = -0.18;
      state.shieldActive = true;
      state.score = 9450;
      state.combo = 5;
      clearEntityPool(pool);
      placePresetEntity(pool, 0, ENTITY_KIND.PILLAR, 0, 444);
      placePresetEntity(pool, 1, ENTITY_KIND.PILLAR, 2, 444);
      setCameraOverride({
        pos: [2.45, 1.55, 3.35],
        lookAt: [0, 0.55, -0.35],
        fov: 46,
      });
      hud.setMode('playing');
      syncAndRender(true);
    } else if (presetId === 'v4_slam_shockwave_break') {
      resetRun('interceptor', 'playing');
      state.distance = 540;
      state.simTime = 11.2;
      state.x = 0;
      state.hoverY = 0.04;
      state.isSlamming = false;
      state.score = 12600;
      state.combo = 6;
      state.overdriveCharge = 0.88;
      clearEntityPool(pool);
      placePresetEntity(pool, 0, ENTITY_KIND.PILLAR, 0, 560);
      placePresetEntity(pool, 1, ENTITY_KIND.GATE, 1, 558);
      placePresetEntity(pool, 2, ENTITY_KIND.CRYSTAL, 2, 552, { yLocal: 1.05 });
      placePresetEntity(pool, 3, ENTITY_KIND.SHIELD_ORB, 2, 566, { yLocal: 1.15 });
      hud.setMode('playing');
      syncAndRender(true);
      vfx.emitSlamWave(0, state.distance + 0.2);
      vfx.emitSmashDebris({ x: 0, y: 0.7, z: -4.2 }, '#ff9f1c', 30);
      hud.showFloatingTag('slam', 'SLAM BREAK +720');
      ctx.stepFixed(8);
    } else if (presetId === 'v5_nearmiss_arc_beam_drone') {
      resetRun('phantom', 'playing');
      craft.setCraftVariant('phantom');
      hud.setSelectedCraft('phantom');
      state.distance = 980; // Zone 2 轨道城霓虹
      state.simTime = 18.6;
      state.x = -0.35;
      state.steerRoll = 0.22;
      state.score = 22480;
      state.combo = 7;
      state.nearMissCount = 6;
      state.overdriveCharge = 0.94;
      clearEntityPool(pool);
      placePresetEntity(pool, 0, ENTITY_KIND.BEAM, 1, 988);
      placePresetEntity(pool, 1, ENTITY_KIND.PILLAR, 0, 982);
      placePresetEntity(pool, 2, ENTITY_KIND.DRONE, 1, 1004, { auxLaneB: 2, phase: 0.4, xLocal: 1.5 });
      placePresetEntity(pool, 3, ENTITY_KIND.CRYSTAL, 1, 996, { yLocal: 1.05 });
      hud.setMode('playing');
      syncAndRender(true);
      vfx.emitNearMissArc({ x: -0.95, y: 0.72, z: -0.3 }, -1, 0.35);
      vfx.emitNearMissArc({ x: 0.0, y: 1.1, z: -1.4 }, 0, 0.9);
      hud.showFloatingTag('nearmiss', 'NEAR MISS +1050');
      ctx.stepFixed(4);
    } else if (presetId === 'v6_zone2_overdrive_smash_climax') {
      resetRun('striker', 'playing');
      craft.setCraftVariant('striker');
      hud.setSelectedCraft('striker');
      state.distance = 1320; // Zone 2 高潮
      state.simTime = 24.0;
      state.overdriveActive = true;
      state.overdriveElapsed = 2.1;
      state.overdriveMix = 1.0;
      state.score = 48600;
      state.combo = 8;
      state.smashedCount = 9;
      clearEntityPool(pool);
      placePresetEntity(pool, 0, ENTITY_KIND.PILLAR, 0, 1344);
      placePresetEntity(pool, 1, ENTITY_KIND.PILLAR, 2, 1344);
      placePresetEntity(pool, 2, ENTITY_KIND.GATE, 1, 1362);
      placePresetEntity(pool, 3, ENTITY_KIND.BEAM, 0, 1362);
      hud.setMode('playing');
      syncAndRender(true);
      vfx.emitSmashDebris({ x: 0, y: 1.6, z: -4.8 }, '#ff2a55', 46);
      vfx.emitSmashDebris({ x: -0.6, y: 1.2, z: -6.2 }, '#fbbf24', 28);
      hud.showFloatingTag('overdrive', 'OVERDRIVE SMASH · 2X');
      ctx.stepFixed(6);
    } else if (presetId === 'v7_overdrive_recover_narrow_hud') {
      resetRun('interceptor', 'playing');
      craft.setCraftVariant('interceptor');
      hud.setSelectedCraft('interceptor');
      state.distance = 1950; // Zone 3 曲速星渊 + 过载归零复原
      state.simTime = 38.0;
      state.overdriveActive = false;
      state.overdriveMix = 0;
      state.graceInvulnTimer = 0;
      state.score = 64200;
      state.combo = 5;
      state.overdriveCharge = 0.45;
      clearEntityPool(pool);
      placePresetEntity(pool, 0, ENTITY_KIND.RAMP, 1, 1966);
      placePresetEntity(pool, 1, ENTITY_KIND.CRYSTAL, 1, 1974, { yLocal: 2.2 });
      placePresetEntity(pool, 2, ENTITY_KIND.CRYSTAL, 1, 1980, { yLocal: 2.8 });
      placePresetEntity(pool, 3, ENTITY_KIND.GAP_HAZARD, 0, 1980, { halfD: 9.2 });
      placePresetEntity(pool, 4, ENTITY_KIND.GAP_HAZARD, 1, 1980, { halfD: 9.2 });
      placePresetEntity(pool, 5, ENTITY_KIND.GAP_HAZARD, 2, 1980, { halfD: 9.2 });
      setTheme('warm_beige');
      hud.setMode('playing');
      syncAndRender(true);
    } else if (presetId === 'v8_cover_composition_ref') {
      resetRun('interceptor', 'hangar');
      state.distance = 160;
      state.x = -0.5;
      state.steerRoll = -0.34;
      clearEntityPool(pool);
      setCameraOverride({
        pos: [2.8, 1.35, 5.2],
        lookAt: [-0.2, 1.15, -18],
        fov: 56,
      });
      hud.setMode('hangar');
      syncAndRender(true);
    }

    return ctx.getSnapshot();
  }

  window.__NOR_DEBUG__ = {
    listPresets: () => [...PRESET_LIST],
    applyPreset,
    stepFixed: (substeps = 120) => {
      ctx.stepFixed(Math.max(1, Math.min(720, Math.floor(substeps))));
      return ctx.getSnapshot();
    },
    setTheme: (theme) => {
      ctx.setTheme(theme);
      ctx.syncAndRender(false);
      return ctx.getSnapshot();
    },
    setPaused: (flag) => {
      ctx.setPaused(Boolean(flag));
      return ctx.getSnapshot();
    },
    getSnapshot: () => ctx.getSnapshot(),
    runSolvabilityCheck: (waves = 300, seed = 20261227) => verifySolvabilityBatch(waves, seed),
    fixedDt: FIXED_DT,
  };
}
