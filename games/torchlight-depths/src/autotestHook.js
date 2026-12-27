/**
 * L3 自动化验图与双总监审图钩子（仅 ?autotest=1 挂载 window.__TORCHLIGHT_TEST__）
 * 职责边界：支持确定性切换 8 大验收视角、推进仿真帧、切换三主题/暂停态并输出完整渲染与光影指标。
 */
import * as THREE from 'three';

export function attachAutotestHook({ sim, rendererCtx, worldMesh, actors, hud, syncVisuals, setPaused, getPaused }) {
  const params = new URLSearchParams(window.location.search);
  if (params.get('autotest') !== '1') return null;

  const api = {
    setScenario(preset) {
      const prevDepth = sim.state.depth;
      const prevSeed = sim.state.seed;
      sim.forceSetupScenario(preset);
      const changedFloor =
        sim.state.depth !== prevDepth ||
        sim.state.seed !== prevSeed ||
        sim.state.events.some((e) => e.type === 'floorChanged');
      if (changedFloor) {
        worldMesh.rebuildFloor(sim.state.floor);
      }
      actors.resetTransientVfx();
      hud.clearDamageNumbers();
      rendererCtx.setCameraOverride(null);
      rendererCtx.snapCamera();
      hud.setOpeningBannerVisible(preset === 'v1_autoplay_explore');

      // 先推进 1 次完整渲染消费瞬时事件，再补渲 1 次令软阴影贴图稳定
      syncVisuals(0.016);
      rendererCtx.renderFrame(16.6);
      sim.state.events = [];
      sim.state.damageNumbers = [];
      syncVisuals(0.016);
      rendererCtx.renderFrame(16.6);
      return api.getMetrics();
    },

    advanceFrames(count = 30, dt = 1 / 60) {
      const n = Math.max(1, Math.min(600, Math.floor(count)));
      for (let i = 0; i < n; i++) {
        const prevDepth = sim.state.depth;
        sim.step(dt, null);
        if (sim.state.depth !== prevDepth || sim.state.events.some((e) => e.type === 'floorChanged')) {
          worldMesh.rebuildFloor(sim.state.floor);
          actors.resetTransientVfx();
          rendererCtx.snapCamera();
        }
        syncVisuals(dt);
        rendererCtx.renderFrame(dt * 1000);
      }
      return api.getMetrics();
    },

    setTheme(theme) {
      hud.setTheme(theme);
      return theme;
    },

    setPaused(next) {
      setPaused(Boolean(next));
      return getPaused();
    },

    getMetrics() {
      let pointLights = 0;
      let shadowLights = 0;
      let ambientIntensity = 0;
      rendererCtx.scene.traverse((obj) => {
        if (obj.isPointLight) pointLights++;
        if (obj.isLight && obj.castShadow) shadowLights++;
        if (obj.isAmbientLight) ambientIntensity += obj.intensity;
      });
      const st = sim.state;
      return {
        depth: st.depth,
        mode: st.mode,
        modeLock: st.modeLock,
        heroPos: [Number(st.hero.x.toFixed(2)), Number(st.hero.z.toFixed(2))],
        heroHp: st.hero.hp,
        torchRadius: Number(st.hero.torchRadius.toFixed(2)),
        burstBoost: Number(st.burstBoost.toFixed(3)),
        kills: st.totalKills,
        gold: st.gold,
        score: st.score,
        braziersLit: st.floor.braziers.filter((b) => b.lit).length,
        activeBrazierLights: rendererCtx.getActiveBrazierLights(),
        pointLightCount: pointLights,
        shadowLightCount: shadowLights,
        ambientIntensity: Number(ambientIntensity.toFixed(3)),
        drawCalls: rendererCtx.getDrawCalls(),
        enemyCount: st.enemies.filter((e) => e.alive).length,
        projectileCount: st.projectiles.filter((p) => p.alive).length,
        pendingUpgrades: st.pendingUpgradeChoices ? st.pendingUpgradeChoices.length : 0,
        aiDebug: sim.getAiDebug(),
        cameraFov: rendererCtx.camera.fov,
        cameraPos: rendererCtx.camera.position.toArray().map((v) => Number(v.toFixed(2))),
        isThreeWebGL2: rendererCtx.renderer.capabilities.isWebGL2,
        threeRev: THREE.REVISION,
      };
    },
  };

  window.__TORCHLIGHT_TEST__ = api;
  return api;
}
