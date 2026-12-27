/**
 * 确定性 8 视角截屏验收与 60 层 GPU 显存零泄漏审计调试钩子（挂载 window.__SS_DEBUG__）。
 */

import { BLOCK_HEIGHT, FIXED_DT } from './constants.js';
import {
  buildPresetTower,
  computeShowcaseBounds,
  dropActiveSlab,
  resetStackRun,
  runStackSelfTest,
  stepStackSubstep,
} from './stackSim.js';

/** 注册 window.__SS_DEBUG__，支持 8 视角场景构造、定格、步进与显存对账 */
export function installDebugHook(api) {
  function applyPreset(name, opts = {}) {
    const {
      world,
      stage,
      tower,
      vfx,
      hud,
      setPalette,
      setTheme,
      setGuide,
      setPureView,
      syncAndRender,
    } = api;

    stage.setCameraOverride(null);
    hud.clearCallout();
    setPureView(false);
    vfx.clearTransient();

    if (name === 'v1_opening_morning') {
      setTheme(opts.theme || 'light');
      setGuide(false);
      resetStackRun(world, opts.palette || 'terracotta');
      setPalette(opts.palette || 'terracotta', false);
      world.activeSlab.x = -1.65;
      world.timeSec = 1.2;
      tower.rebuildFromWorld(world);
      stage.setPlayFocus(BLOCK_HEIGHT, true);
      syncAndRender(0.016, true);
      return getState();
    }

    if (name === 'v2_morning_cut') {
      setTheme(opts.theme || 'light');
      setGuide(Boolean(opts.guide));
      buildPresetTower(world, 9, { paletteId: opts.palette || 'terracotta', slightTrim: true });
      setPalette(world.paletteId, false);
      // 触发一次明显裁切，让翻滚釉陶碎片与微尘正处画面半空
      const top = world.layers[world.layers.length - 1];
      const act = world.activeSlab;
      if (act.axis === 'x') act.x = top.x + 0.62;
      else act.z = top.z + 0.62;
      const ev = [];
      dropActiveSlab(world, ev);
      vfx.spawnCeramicDust(top.x, top.y + BLOCK_HEIGHT, top.z, top.w, top.d, 18, false);
      for (let s = 0; s < 22; s += 1) stepStackSubstep(world, FIXED_DT, top.y, 5.25);
      tower.rebuildFromWorld(world);
      stage.setPlayFocus(world.layers[world.layers.length - 1].y, true);
      syncAndRender(0.016, true);
      return getState();
    }

    if (name === 'v3_monument_closeup') {
      setTheme(opts.theme || 'light');
      setGuide(false);
      buildPresetTower(world, 15, { paletteId: opts.palette || 'terracotta', slightTrim: false });
      setPalette(world.paletteId, false);
      const top = world.layers[world.layers.length - 1];
      // 滑块置左前侧低位，确保与顶栏 MONUMENT 徽章和画面上缘保留充足呼吸安全区
      world.activeSlab.z = top.z + 2.35;
      tower.rebuildFromWorld(world);
      stage.setCameraOverride({
        focusY: top.y + 0.15,
        azimuth: Math.PI * 0.23,
        elevation: 0.44,
        frustumHalfH: 3.35,
      });
      hud.showCallout('MONUMENT · 15F', 'monument');
      syncAndRender(0, true);
      return getState();
    }

    if (name === 'v4_apricot_celadon') {
      setTheme(opts.theme || 'light');
      setGuide(true);
      buildPresetTower(world, 25, { paletteId: opts.palette || 'celadon', slightTrim: true });
      setPalette(world.paletteId, false);
      const top = world.layers[world.layers.length - 1];
      const offset = Number.isFinite(opts.slabOffset) ? opts.slabOffset : -1.65;
      // 始终沿当前滑行块实际往复轴向摆放，确保窄屏极端测试精准覆盖真实最大摆幅
      if (world.activeSlab.axis === 'x') world.activeSlab.x = top.x + offset;
      else world.activeSlab.z = top.z + offset;
      tower.rebuildFromWorld(world);
      stage.setPlayFocus(top.y, true);
      vfx.spawnPerfectHalos(top.x, top.y, top.z, top.w, top.d, false);
      syncAndRender(0, true);
      syncAndRender(0.10, true);
      return getState();
    }

    if (name === 'v5_dusk_aurora_night') {
      setTheme(opts.theme || 'dark');
      setGuide(false);
      buildPresetTower(world, 52, { paletteId: opts.palette || 'nocturne', slightTrim: true });
      setPalette(world.paletteId, false);
      const top = world.layers[world.layers.length - 1];
      world.activeSlab.z = top.z + 1.45;
      world.timeSec = 6.4;
      tower.rebuildFromWorld(world);
      stage.setPlayFocus(top.y, true);
      syncAndRender(0, true);
      // 推进几帧让暮空天灯就位于视野中
      for (let k = 0; k < 6; k += 1) syncAndRender(0.05, true);
      return getState();
    }

    if (name === 'v6_golden_fever') {
      setTheme(opts.theme || 'light');
      setGuide(false);
      buildPresetTower(world, 20, { paletteId: opts.palette || 'terracotta', slightTrim: false, feverTail: true });
      setPalette(world.paletteId, false);
      world.feverActive = true;
      world.feverFactor = 1.0;
      const top = world.layers[world.layers.length - 1];
      world.activeSlab.x = top.x + 1.25;
      tower.rebuildFromWorld(world);
      stage.setPlayFocus(top.y, true);
      vfx.spawnPerfectHalos(top.x, top.y, top.z, top.w, top.d, true);
      vfx.spawnWidenHalo(top.x, top.y, top.z, top.w, top.d);
      vfx.spawnCeramicDust(top.x, top.y + 0.15, top.z, top.w * 1.1, top.d * 1.1, 32, true);
      // FEVER 态仅由唯一顶部金带表达，不与 callout 重复叠双胶囊
      hud.clearCallout();
      syncAndRender(0, true);
      syncAndRender(0.12, true);
      return getState();
    }

    if (name === 'v7_showcase_orbit') {
      setTheme(opts.theme || 'light');
      setGuide(false);
      buildPresetTower(world, 22, { paletteId: opts.palette || 'ukiyo', slightTrim: true });
      setPalette(world.paletteId, false);
      world.phase = 'gameover';
      world.activeSlab = null;
      world.feverActive = false;
      world.feverFactor = 0;
      tower.rebuildFromWorld(world);
      const bounds = computeShowcaseBounds(world);
      stage.enterShowcaseMode(bounds, true);
      stage.setOrbitPose(
        Number.isFinite(opts.azimuth) ? opts.azimuth : Math.PI * 0.32,
        Number.isFinite(opts.elevation) ? opts.elevation : 0.46,
        Number.isFinite(opts.zoom) ? opts.zoom : 1.0,
        0,
      );
      if (opts.pureView) setPureView(true);
      syncAndRender(0.016, true);
      return getState();
    }

    return getState();
  }

  /** 执行真实 WebGL 60 层压力堆叠 + 碎片出屏 + 重开显存零泄漏对账 */
  function runGpuLeakAudit() {
    const { world, stage, tower, vfx, restartGame, syncAndRender } = api;
    restartGame();
    syncAndRender(0.016, true);
    const baseline = stage.getMemoryInfo();

    // 连续堆叠 60 层（穿插裁切碎片）并同步跟焦与 Three.js 几何材质
    world.phase = 'playing';
    for (let i = 1; i <= 60; i += 1) {
      const top = world.layers[world.layers.length - 1];
      const act = world.activeSlab;
      const off = (i % 9 === 3 && (act.axis === 'x' ? top.w : top.d) > 2.0) ? 0.25 : 0.0;
      if (act.axis === 'x') act.x = top.x + off;
      else act.z = top.z + off;
      dropActiveSlab(world, null);
      if (i % 10 === 0) {
        stage.setPlayFocus(world.layers[world.layers.length - 1].y, true);
        syncAndRender(0.016, false);
      }
    }
    stage.setPlayFocus(world.layers[world.layers.length - 1].y, true);
    syncAndRender(0.016, false);
    const peak = stage.getMemoryInfo();

    // 推进 300 子步让全部余料出屏 dispose
    const focusY = stage.getFocusY();
    const halfH = stage.getOrthoHalfH();
    for (let s = 0; s < 300; s += 1) stepStackSubstep(world, FIXED_DT, focusY, halfH);
    syncAndRender(0.016, false);
    const debrisRemaining = tower.getDebrisMeshCount();

    // 重开一局并断言几何与贴图数量精确回到基线（Δ = 0）
    restartGame();
    vfx.clearTransient();
    syncAndRender(0.016, true);
    const afterRestart = stage.getMemoryInfo();

    const deltaGeometries = afterRestart.geometries - baseline.geometries;
    const deltaTextures = afterRestart.textures - baseline.textures;
    return {
      ok: deltaGeometries === 0 && deltaTextures === 0 && debrisRemaining === 0,
      baseline,
      peak,
      afterRestart,
      deltaGeometries,
      deltaTextures,
      debrisRemaining,
    };
  }

  function getState() {
    const { world, stage, hud } = api;
    return {
      phase: world.phase,
      layersCount: world.layersCount,
      score: world.score,
      perfectStreak: world.perfectStreak,
      maxStreak: world.maxStreak,
      feverActive: world.feverActive,
      feverFactor: Number(world.feverFactor.toFixed(3)),
      paletteId: world.paletteId,
      debrisCount: world.debris.length,
      drawCalls: stage.getDrawCalls(),
      memory: stage.getMemoryInfo(),
      viewport: stage.getViewport(),
      pureView: hud.isPureView(),
      fps: api.getFps(),
    };
  }

  window.__SS_DEBUG__ = {
    applyPreset,
    stepFixed: (steps = 1) => api.stepFixed(steps),
    setPaused: (paused, hideOverlay = false) => api.setPaused(paused, hideOverlay),
    setPalette: (id) => api.setPalette(id, true),
    setTheme: (id) => api.setTheme(id),
    setGuide: (on) => api.setGuide(on),
    setPureView: (on) => api.setPureView(on),
    triggerDrop: () => api.triggerDrop(),
    restartGame: () => api.restartGame(),
    runStackSelfTest,
    runGpuLeakAudit,
    getState,
  };
}
