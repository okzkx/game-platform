/**
 * L4 禅意锦鲤庭院主编排入口（11.2.2 完整接入十二锦鲤、9s 鹿威し、睡莲樱花、水灯循环池与三工具分区交互）
 * 职责边界：驱动 1/120s 物理子步，严格隔离池面三工具（投食/划水/水灯）与右键/池外轨道旋镜，双击拍水惊鱼。
 */
import { createGardenLife } from './src/gardenLife.js';
import { createKoiSchool } from './src/koiSchool.js';
import { createOrbitCamera } from './src/orbitCamera.js';
import { createPondGarden } from './src/pondGarden.js';
import { FIXED_DT, pondRho } from './src/pondMath.js';
import { createRippleField } from './src/rippleField.js';
import { createStageLighting } from './src/stageLighting.js';

const wrap = document.getElementById('canvas-wrap');
const orbit = createOrbitCamera(window.innerWidth / Math.max(1, window.innerHeight));
const stage = createStageLighting(wrap, orbit.camera);
const ripples = createRippleField();
const garden = createPondGarden(ripples.texture, stage.renderer.capabilities.getMaxAnisotropy());
const koiSchool = createKoiSchool(
  garden.sharedCausticUniforms,
  stage.renderer.capabilities.getMaxAnisotropy(),
);
const life = createGardenLife();

stage.scene.add(garden.group);
stage.scene.add(koiSchool.group);
stage.scene.add(life.group);

let activeTool = 'feed'; // feed | ripple | lantern

function handleResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  orbit.resize(w, h);
  stage.resize(w, h);
}
window.addEventListener('resize', handleResize);
handleResize();
stage.warmupPipeline([...garden.warmupObjects, ...life.warmupObjects]);

// 三级指针分区隔离：池内左键执行三工具（锁死镜头），双击/快划拍水惊鱼，右键或池外拖拽旋镜
let pointerMode = 'none';
let activePointerId = -1;
let lastPtrX = 0;
let lastPtrY = 0;
let lastWaterHitX = 0;
let lastWaterHitZ = 0;
let lastTapAt = 0;
let lastTapX = 0;
let lastTapZ = 0;
const hitPos = { x: 0, y: 0, z: 0 };

function clientToNdc(ev) {
  const rect = wrap.getBoundingClientRect();
  return {
    x: ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
    y: -(((ev.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1),
  };
}

function onPointerDown(ev) {
  if (ev.target && ev.target.closest && ev.target.closest('[data-hud-interactive]')) return;
  activePointerId = ev.pointerId;
  lastPtrX = ev.clientX;
  lastPtrY = ev.clientY;
  wrap.setPointerCapture(ev.pointerId);

  if (ev.button === 2 || ev.button === 1) {
    pointerMode = 'orbit';
    return;
  }

  const ndc = clientToNdc(ev);
  if (garden.raycastWaterPlane(ndc.x, ndc.y, orbit.camera, hitPos) && pondRho(hitPos.x, hitPos.z) <= 1.02) {
    pointerMode = 'pond_tool';
    lastWaterHitX = hitPos.x;
    lastWaterHitZ = hitPos.z;

    const nowMs = performance.now();
    const isDoubleTap =
      nowMs - lastTapAt < 340 && Math.hypot(hitPos.x - lastTapX, hitPos.z - lastTapZ) < 1.1;
    lastTapAt = nowMs;
    lastTapX = hitPos.x;
    lastTapZ = hitPos.z;

    if (isDoubleTap) {
      ripples.injectDrop(hitPos.x, hitPos.z, 0.42, -2.55, 0.85);
      life.spawnSplash(hitPos.x, hitPos.z, 1.15);
      koiSchool.startleAt(hitPos.x, hitPos.z, 3.3);
      return;
    }

    if (activeTool === 'feed') {
      life.spawnFoodCluster(hitPos.x, hitPos.z, ripples);
    } else if (activeTool === 'lantern') {
      life.spawnFloatingLantern(hitPos.x, hitPos.z, ripples);
    } else {
      ripples.injectDrop(hitPos.x, hitPos.z, 0.3, -1.4, 0.45);
    }
  } else {
    pointerMode = 'orbit';
  }
}

function onPointerMove(ev) {
  if (ev.pointerId !== activePointerId) return;
  const dx = ev.clientX - lastPtrX;
  const dy = ev.clientY - lastPtrY;
  lastPtrX = ev.clientX;
  lastPtrY = ev.clientY;

  if (pointerMode === 'orbit') {
    orbit.rotateBy(dx, dy);
  } else if (pointerMode === 'pond_tool') {
    const ndc = clientToNdc(ev);
    if (garden.raycastWaterPlane(ndc.x, ndc.y, orbit.camera, hitPos) && pondRho(hitPos.x, hitPos.z) <= 1.02) {
      const worldStep = Math.hypot(hitPos.x - lastWaterHitX, hitPos.z - lastWaterHitZ);
      lastWaterHitX = hitPos.x;
      lastWaterHitZ = hitPos.z;
      if (worldStep > 0.03) {
        const str = -Math.min(2.1, 0.55 + worldStep * 2.2);
        ripples.injectDrop(hitPos.x, hitPos.z, 0.24, str, 0.26);
        // 快速用力划水同样触发受惊炸散
        if (worldStep > 0.42) {
          koiSchool.startleAt(hitPos.x, hitPos.z, 2.7);
        }
      }
    }
  }
}

function onPointerUp(ev) {
  if (ev.pointerId !== activePointerId) return;
  pointerMode = 'none';
  activePointerId = -1;
}

function onWheel(ev) {
  if (ev.target && ev.target.closest && ev.target.closest('[data-hud-interactive]')) return;
  ev.preventDefault();
  orbit.zoomBy(ev.deltaY);
}

function onContextMenu(ev) {
  ev.preventDefault();
}

wrap.addEventListener('pointerdown', onPointerDown);
wrap.addEventListener('pointermove', onPointerMove);
wrap.addEventListener('pointerup', onPointerUp);
wrap.addEventListener('pointercancel', onPointerUp);
wrap.addEventListener('wheel', onWheel, { passive: false });
wrap.addEventListener('contextmenu', onContextMenu);

// 临时直连工具按钮便于 11.2 验收（11.3 由 zenHud 统一接管）
document.querySelectorAll('[data-tool]').forEach((btn) => {
  btn.addEventListener('click', () => {
    activeTool = btn.dataset.tool || 'feed';
    document.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('active', b === btn));
  });
});

let lastTime = performance.now();
let elapsed = 0;
let accum = 0;
let rafId = 0;

function frame(now) {
  rafId = window.requestAnimationFrame(frame);
  const dt = Math.min(0.033, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;
  elapsed += dt;
  accum += dt;

  let steps = 0;
  while (accum >= FIXED_DT && steps < 4) {
    ripples.stepFixed(FIXED_DT);
    life.stepFixed(FIXED_DT, stage.curWeather, ripples, null);
    koiSchool.stepFixed(
      FIXED_DT,
      elapsed,
      life.foodItems,
      (foodIdx) => life.consumeFood(foodIdx),
      (x, z, r, str, foam) => ripples.injectDrop(x, z, r, str, foam),
    );
    accum -= FIXED_DT;
    steps += 1;
  }

  ripples.updateFoamAndUpload(dt);
  koiSchool.syncVisuals();
  orbit.update(dt);
  stage.updateWeather(dt, elapsed);
  life.syncVisuals(dt, elapsed, stage.curWeather, ripples, stage, orbit.camera);
  garden.sync(elapsed, stage.curWeather, life.activeLanterns);
  stage.renderFrame(dt);
}
rafId = window.requestAnimationFrame(frame);

function disposeAll() {
  window.cancelAnimationFrame(rafId);
  window.removeEventListener('resize', handleResize);
  wrap.removeEventListener('pointerdown', onPointerDown);
  wrap.removeEventListener('pointermove', onPointerMove);
  wrap.removeEventListener('pointerup', onPointerUp);
  wrap.removeEventListener('pointercancel', onPointerUp);
  wrap.removeEventListener('wheel', onWheel);
  wrap.removeEventListener('contextmenu', onContextMenu);
  life.dispose();
  koiSchool.dispose();
  garden.dispose();
  ripples.dispose();
  stage.dispose();
}
window.addEventListener('pagehide', disposeAll, { once: true });
