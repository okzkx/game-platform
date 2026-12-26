// L4 应用编排根：组装棚拍舞台、软体果冻、64×64 浅水、微缩生态与分区射线交互

import { createFlavorController } from './src/flavors.js';
import { createInteraction } from './src/interaction.js';
import { createIslandWorld } from './src/islandWorld.js';
import { createJellySystem } from './src/jellyPhysics.js';
import { createLagoonWater } from './src/lagoonWater.js';
import { createStage } from './src/stage.js';

const container = document.getElementById('canvas-wrap');
const hintLine = document.getElementById('hint-line');
const sdk = window.GamePlatform;

const flavors = createFlavorController();
const stage = createStage(container);
const jelly = createJellySystem(stage.scene);
const lagoon = createLagoonWater(stage.scene, jelly);
const world = createIslandWorld(stage.scene, jelly, lagoon);

let hintFadeTimer = 0;
const interaction = createInteraction(stage.renderer.domElement, stage, jelly, lagoon, world, {
  onFirstInteract() {
    if (hintLine && !hintFadeTimer) {
      hintFadeTimer = window.setTimeout(() => {
        hintLine.style.opacity = '0';
      }, 4200);
    }
  },
});

let paused = false;
let rafId = 0;
let lastTime = performance.now();
let telemetryAcc = 0;
let telemetryFrames = 0;

if (sdk?.getTheme) {
  flavors.applyPlatformTheme(sdk.getTheme(), true);
  flavors.update(10);
}
stage.applyFlavorVisuals(flavors.current);
jelly.applyFlavor(flavors.current);
lagoon.setTideLevel(flavors.params.tideLevel);

// 开屏轻颤迎宾，首帧呈现生动弹性与海浪微光
jelly.triggerShake(0.42);

function frame(now) {
  if (paused) return;
  rafId = window.requestAnimationFrame(frame);

  const dt = Math.min(Math.max((now - lastTime) * 0.001, 0), 0.033);
  lastTime = now;

  flavors.update(dt);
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
});

sdk?.onRestart?.(() => {
  jelly.reset();
  lagoon.reset();
  world.reset();
  interaction.reset();
  stage.orbitCamera.resetView();
});

rafId = window.requestAnimationFrame(frame);
