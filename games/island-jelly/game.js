// L4 应用编排根：组装棚拍舞台、软体果冻、64×64 浅水、微缩生态、分区交互与毛玻璃 HUD

import { createFlavorController } from './src/flavors.js';
import { createHud } from './src/hud.js';
import { createInteraction } from './src/interaction.js';
import { createIslandWorld } from './src/islandWorld.js';
import { createJellySystem } from './src/jellyPhysics.js';
import { createLagoonWater } from './src/lagoonWater.js';
import { createStage } from './src/stage.js';

const container = document.getElementById('canvas-wrap');
const sdk = window.GamePlatform;

const flavors = createFlavorController();
const stage = createStage(container);
const jelly = createJellySystem(stage.scene);
const lagoon = createLagoonWater(stage.scene, jelly);
const world = createIslandWorld(stage.scene, jelly, lagoon);

let localMuted = false;
let paused = false;
let rafId = 0;
let lastTime = performance.now();
let telemetryAcc = 0;
let telemetryFrames = 0;

const interaction = createInteraction(stage.renderer.domElement, stage, jelly, lagoon, world, {
  onFirstInteract() {
    hud.scheduleHintFade();
  },
  onScoreChange(sc) {
    hud.updateScore(sc.total);
  },
});

const hud = createHud(document, flavors.params, {
  onFlavorSelect(id) {
    flavors.setFlavor(id, false);
    hud.syncParams(flavors.params);
    jelly.addImpulse(0.9, -0.7, -0.5);
  },
  onParamChange(key, value) {
    flavors.setParam(key, value);
    if (key === 'tideLevel') {
      lagoon.setTideLevel(flavors.params.tideLevel);
    }
  },
  onToggleThrow() {
    const next = !interaction.getThrowMode();
    interaction.setThrowMode(next);
    hud.setThrowActive(next);
    // 切换进入投掷模式时顺手抛出一颗椰子，给予即时手感回馈
    if (next) {
      interaction.throwRandomFromView();
    }
  },
  onShake() {
    jelly.triggerShake(1.1);
    stage.orbitCamera.addShake(0.065);
  },
  onToggleMute() {
    localMuted = !localMuted;
    hud.setMuted(localMuted);
  },
  onResetView() {
    stage.orbitCamera.resetView();
  },
});

if (sdk?.getTheme) {
  flavors.applyPlatformTheme(sdk.getTheme(), true);
  flavors.update(10);
}
stage.applyFlavorVisuals(flavors.current);
jelly.applyFlavor(flavors.current);
lagoon.setTideLevel(flavors.params.tideLevel);
hud.syncParams(flavors.params);
hud.setMuted(localMuted);

// 开屏轻颤迎宾，首帧呈现生动弹性与海浪微光
jelly.triggerShake(0.42);

function frame(now) {
  if (paused) return;
  rafId = window.requestAnimationFrame(frame);

  const rawDt = Math.max((now - lastTime) * 0.001, 0);
  const dt = Math.min(rawDt, 0.033);
  lastTime = now;

  // 风味过渡按真实经过时间推进，保证任意帧率下均在 400ms 内完成平滑切换
  flavors.update(Math.min(rawDt, 0.25));
  stage.applyFlavorVisuals(flavors.current);
  jelly.applyFlavor(flavors.current);
  jelly.update(dt, flavors.params.firmness, flavors.params.damping);
  interaction.update(dt, jelly.state);
  lagoon.update(dt, jelly.state, flavors.current);
  world.update(dt, jelly.state, interaction.getFloatingObstacles(), flavors.current);
  stage.orbitCamera.update(dt);

  stage.renderer.render(stage.scene, stage.camera);

  telemetryAcc += dt;
  telemetryFrames += 1;
  if (telemetryAcc >= 1.0) {
    const fps = Math.round(telemetryFrames / telemetryAcc);
    const frameMs = Math.round((telemetryAcc * 10000) / Math.max(1, telemetryFrames)) / 10;
    sdk?.reportTelemetry?.({
      fps,
      frameMs,
      drawCalls: stage.renderer.info.render.calls,
    });
    telemetryAcc = 0;
    telemetryFrames = 0;
  }
}

window.addEventListener('resize', () => stage.resize());

sdk?.onPause?.(() => {
  paused = true;
  if (rafId) {
    window.cancelAnimationFrame(rafId);
    rafId = 0;
  }
});

sdk?.onResume?.(() => {
  if (!paused) return;
  paused = false;
  lastTime = performance.now();
  rafId = window.requestAnimationFrame(frame);
});

sdk?.onThemeChange?.((theme) => {
  flavors.applyPlatformTheme(theme, true);
  hud.syncParams(flavors.params);
});

sdk?.onRestart?.(() => {
  jelly.reset();
  lagoon.reset();
  world.reset();
  interaction.reset();
  stage.orbitCamera.resetView();
  hud.updateScore(0);
});

rafId = window.requestAnimationFrame(frame);
