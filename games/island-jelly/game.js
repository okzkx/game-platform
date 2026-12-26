// L4 应用编排根：初始化棚拍舞台、风味控制、果冻载体与主渲染循环

import { createFlavorController } from './src/flavors.js';
import { createJellySystem } from './src/jellyPhysics.js';
import { createStage } from './src/stage.js';

const container = document.getElementById('canvas-wrap');
const sdk = window.GamePlatform;

const flavors = createFlavorController();
const stage = createStage(container);
const jelly = createJellySystem(stage.scene);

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

function frame(now) {
  if (paused) return;
  rafId = window.requestAnimationFrame(frame);

  const dt = Math.min(Math.max((now - lastTime) * 0.001, 0), 0.033);
  lastTime = now;

  flavors.update(dt);
  stage.applyFlavorVisuals(flavors.current);
  jelly.applyFlavor(flavors.current);
  jelly.update(dt);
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
  stage.orbitCamera.resetView();
});

rafId = window.requestAnimationFrame(frame);
