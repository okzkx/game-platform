/**
 * 确定性调试与多视角验收钩子（window.__TL_DEBUG__）：覆盖 11 组验收预设、单步推进与 60 次切关显存泄漏审计。
 */

import { BALL_R, BRIDGE_LIFT_Y, FIXED_DT } from './constants.js';
import { LEVELS } from './levelsData.js';
import { evaluateLevelStars } from './marblePhysics.js';
import { runLabyrinthSelfTest } from './levelValidator.js';

/** 安装 window.__TL_DEBUG__ 验收控制柄并返回卸载清理函数 */
export function attachDebugHook(api) {
  const {
    getSim,
    getSaveData,
    getRendererCtrl,
    loadLevel,
    setMarble,
    setTheme,
    setPaused,
    setDebugTilt,
    stepSubsteps,
    showWinOverlay,
    hideWinOverlay,
    renderSingleFrame,
  } = api;

  function setPreset(name) {
    const r = getRendererCtrl();
    r.setCustomCamera(null);
    r.resetInspectOffset();
    hideWinOverlay();
    setDebugTilt(null);

    if (name === 'v1_opening_panorama') {
      setTheme('light');
      setMarble('chrome');
      loadLevel(0, true);
      const sim = getSim();
      sim.tiltX = 0.04;
      sim.tiltZ = -0.05;
      setPaused(true, true);
      renderSingleFrame(true);
      return getState();
    }

    if (name === 'v2_hole_chrome_closeup') {
      setTheme('light');
      setMarble('chrome');
      loadLevel(0, true);
      const sim = getSim();
      const [hx, hz] = sim.level.holes[0]; // [-3.7, 2.4]
      sim.tiltX = 0.05;
      sim.tiltZ = -0.04;
      sim.ball.x = hx + 0.64;
      sim.ball.z = hz - 0.14;
      sim.ball.y = BALL_R;
      r.setCustomCamera({
        pos: [hx + 1.45, 2.28, hz + 2.05],
        target: [hx + 0.18, -0.06, hz - 0.04],
        fov: 35,
      });
      setPaused(true, true);
      renderSingleFrame(true);
      return getState();
    }

    if (name === 'v3_tilt_rolling_pair') {
      setTheme('light');
      setMarble('brass');
      loadLevel(0, true);
      const sim = getSim();
      sim.ball.x = -4.6;
      sim.ball.z = -3.1;
      setDebugTilt({ tiltX: 0.78, tiltZ: -0.62 });
      setPaused(false, true);
      stepSubsteps(28, { tiltX: 0.78, tiltZ: -0.62 });
      renderSingleFrame(true);
      return getState();
    }

    if (name === 'v4_lv3_gate_pad') {
      setTheme('warm_beige');
      setMarble('chrome');
      loadLevel(2, true);
      const sim = getSim();
      sim.pads[0].pressed = true;
      sim.gates[0].openProgress = 0.56;
      sim.ball.x = sim.pads[0].x;
      sim.ball.z = sim.pads[0].z;
      sim.tiltX = -0.06;
      sim.tiltZ = -0.06;
      setPaused(true, true);
      renderSingleFrame(true);
      return getState();
    }

    if (name === 'v5_lv4_bumper') {
      setTheme('light');
      setMarble('obsidian');
      loadLevel(3, true);
      const sim = getSim();
      sim.bumpers[0].pulse = 0.65;
      sim.bumpers[2].pulse = 0.92;
      sim.ball.x = 0.05;
      sim.ball.z = -0.22;
      sim.tiltX = 0.05;
      sim.tiltZ = -0.07;
      setPaused(true, true);
      renderSingleFrame(true);
      return getState();
    }

    if (name === 'v6_lv5_turnstile') {
      setTheme('warm_beige');
      setMarble('brass');
      loadLevel(4, true);
      const sim = getSim();
      sim.turnstiles[0].angle = 1.12;
      sim.turnstiles[1].angle = 0.78;
      sim.ball.x = -1.25;
      sim.ball.z = 0.42;
      sim.tiltX = 0.04;
      sim.tiltZ = -0.08;
      setPaused(true, true);
      renderSingleFrame(true);
      return getState();
    }

    if (name === 'v7_lv6_dual_bridge') {
      setTheme('light');
      setMarble('chrome');
      loadLevel(5, true);
      const sim = getSim();
      sim.onBridge = true;
      sim.ball.x = -0.58;
      sim.ball.z = 0.0;
      sim.ball.y = BALL_R + BRIDGE_LIFT_Y;
      sim.tiltX = 0.0;
      sim.tiltZ = -0.04;
      r.setCustomCamera({
        pos: [0.55, 5.15, 6.25],
        target: [0.0, 0.02, 0.0],
        fov: 38,
      });
      setPaused(true, true);
      renderSingleFrame(true);
      return getState();
    }

    if (name === 'v8_lv8_grand_astrolabe') {
      setTheme('light');
      setMarble('chrome');
      loadLevel(7, true);
      const sim = getSim();
      sim.keys.forEach((k) => { k.collected = true; });
      sim.portalUnlocked = true;
      sim.pads[0].pressed = true;
      sim.gates[0].openProgress = 0.48;
      sim.turnstiles[0].angle = 0.95;
      sim.ball.x = 3.55;
      sim.ball.z = 2.45;
      sim.tiltX = 0.04;
      sim.tiltZ = -0.05;
      setPaused(true, true);
      renderSingleFrame(true);
      return getState();
    }

    if (name === 'v8b_gate_astrolabe_closeup') {
      setTheme('light');
      setMarble('chrome');
      loadLevel(7, true);
      const sim = getSim();
      sim.keys.forEach((k) => { k.collected = true; });
      sim.portalUnlocked = true;
      sim.pads[0].pressed = true;
      sim.gates[0].openProgress = 0.28;
      sim.ball.x = 3.55;
      sim.ball.z = 2.05;
      r.setCustomCamera({
        pos: [4.55, 3.85, 5.25],
        target: [3.25, 0.30, 1.05],
        fov: 38,
      });
      setPaused(true, true);
      renderSingleFrame(true);
      return getState();
    }

    if (name === 'v12_max_tilt_corners') {
      // 四角极限满倾 ±11.5° 验收（重点验证右下角与全板面零底面穿模）
      setTheme('light');
      setMarble('brass');
      loadLevel(7, true);
      const sim = getSim();
      sim.tiltX = (11.5 * Math.PI) / 180;
      sim.tiltZ = -(11.5 * Math.PI) / 180;
      sim.ball.x = 4.2;
      sim.ball.z = 2.6;
      setPaused(true, true);
      renderSingleFrame(true);
      return getState();
    }

    if (name === 'v9_dark_lamp_desk') {
      setTheme('dark');
      setMarble('brass');
      loadLevel(7, true);
      const sim = getSim();
      sim.keys.forEach((k) => { k.collected = true; });
      sim.portalUnlocked = true;
      sim.bumpers[1].pulse = 0.85;
      sim.ball.x = 3.65;
      sim.ball.z = 1.95;
      sim.tiltX = 0.04;
      sim.tiltZ = -0.05;
      setPaused(true, true);
      renderSingleFrame(true);
      return getState();
    }

    if (name === 'v10_win_card_stars') {
      setTheme('light');
      setMarble('chrome');
      loadLevel(0, true);
      const sim = getSim();
      sim.coins.forEach((c) => { c.collected = true; });
      sim.levelTime = 14.6;
      sim.falls = 0;
      sim.status = 'won';
      sim.winTimer = 0.5;
      const summary = evaluateLevelStars(sim);
      setPaused(true, true);
      renderSingleFrame(true);
      showWinOverlay(summary);
      return getState();
    }

    if (name === 'v11_mobile_portrait') {
      setTheme('light');
      setMarble('chrome');
      loadLevel(5, true);
      const sim = getSim();
      sim.onBridge = true;
      sim.ball.x = -0.25;
      sim.ball.z = 0.0;
      sim.ball.y = BALL_R + BRIDGE_LIFT_Y;
      sim.tiltX = 0.05;
      sim.tiltZ = -0.06;
      setPaused(true, true);
      renderSingleFrame(true);
      return getState();
    }

    throw new Error(`Unknown preset: ${name}`);
  }

  function getState() {
    const sim = getSim();
    const r = getRendererCtrl();
    const save = getSaveData();
    return {
      levelId: sim.level.id,
      levelName: sim.level.name,
      status: sim.status,
      levelTime: Number(sim.levelTime.toFixed(3)),
      falls: sim.falls,
      tiltXDeg: Number((sim.tiltX * 180 / Math.PI).toFixed(2)),
      tiltZDeg: Number((sim.tiltZ * 180 / Math.PI).toFixed(2)),
      onBridge: sim.onBridge,
      portalUnlocked: sim.portalUnlocked,
      ball: {
        x: Number(sim.ball.x.toFixed(3)),
        y: Number(sim.ball.y.toFixed(3)),
        z: Number(sim.ball.z.toFixed(3)),
        vx: Number(sim.ball.vx.toFixed(3)),
        vz: Number(sim.ball.vz.toFixed(3)),
      },
      marbleId: save.marbleId,
      unlockedLevel: save.unlockedLevel,
      drawCalls: r.getDrawCalls(),
      memory: r.getMemoryInfo(),
      viewport: r.getViewport(),
      isDark: r.isDarkTheme(),
    };
  }

  /** 切关显存零泄漏压力审计：以 Lv 8 为基线连续循环切换 60 关并回到 Lv 8 校验 Δgeometries===0 & Δtextures===0 */
  function runGpuLeakAudit(cycles = 60) {
    const r = getRendererCtrl();
    r.setCustomCamera(null);
    hideWinOverlay();
    setPaused(true, true);
    loadLevel(LEVELS.length - 1, true);
    renderSingleFrame(true);
    const baseline = r.getMemoryInfo();

    for (let i = 0; i < cycles; i += 1) {
      loadLevel(i % LEVELS.length, true);
      renderSingleFrame(false);
    }

    loadLevel(LEVELS.length - 1, true);
    renderSingleFrame(true);
    const after = r.getMemoryInfo();

    const deltaGeometries = after.geometries - baseline.geometries;
    const deltaTextures = after.textures - baseline.textures;
    return {
      ok: deltaGeometries === 0 && deltaTextures === 0,
      cycles,
      baseline,
      after,
      deltaGeometries,
      deltaTextures,
    };
  }

  const hook = {
    setPreset,
    getState,
    loadLevel: (idx) => {
      loadLevel(idx, true);
      renderSingleFrame(true);
      return getState();
    },
    setMarble: (id) => {
      setMarble(id);
      renderSingleFrame(true);
      return getState();
    },
    setTheme: (t) => {
      setTheme(t);
      renderSingleFrame(true);
      return getState();
    },
    setTilt: (tx, tz) => {
      setDebugTilt({ tiltX: tx, tiltZ: tz });
      stepSubsteps(16, { tiltX: tx, tiltZ: tz });
      renderSingleFrame(true);
      return getState();
    },
    setPaused: (p, hideOverlay = true) => {
      setPaused(p, hideOverlay);
      renderSingleFrame(true);
      return getState();
    },
    setCamera: (cfg) => {
      getRendererCtrl().setCustomCamera(cfg);
      renderSingleFrame(true);
    },
    stepFixed: (steps = 30, tiltX = 0, tiltZ = 0) => {
      stepSubsteps(steps, { tiltX, tiltZ });
      renderSingleFrame(true);
      return getState();
    },
    runLabyrinthSelfTest,
    runGpuLeakAudit,
  };

  window.__TL_DEBUG__ = hook;
  return () => {
    if (window.__TL_DEBUG__ === hook) delete window.__TL_DEBUG__;
  };
}
