/**
 * L4 禅意锦鲤庭院主编排入口（11.1.2 接通 1/120s 波动求解器、双层焦散、Beer-Lambert 水面与分区交互）
 * 职责边界：组装 L1 舞台/轨道相机/浅池水体，固定子步 1/120s 推进，严格隔离池面划水与右键/池外轨道旋镜。
 */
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
stage.scene.add(garden.group);
stage.scene.add(koiSchool.group);

function handleResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  orbit.resize(w, h);
  stage.resize(w, h);
}
window.addEventListener('resize', handleResize);
handleResize();
stage.warmupPipeline(garden.warmupObjects);

// 三级指针分区状态机（池内左键划水锁死镜头，右键或池外拖拽旋转视角）
let pointerMode = 'none';
let activePointerId = -1;
let lastPtrX = 0;
let lastPtrY = 0;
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
    ripples.injectDrop(hitPos.x, hitPos.z, 0.3, -1.45, 0.45);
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
      ripples.injectDrop(hitPos.x, hitPos.z, 0.24, -0.75, 0.25);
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
    koiSchool.stepFixed(FIXED_DT, elapsed, null, null, (x, z, r, str, foam) => {
      ripples.injectDrop(x, z, r, str, foam);
    });
    accum -= FIXED_DT;
    steps += 1;
  }
  ripples.updateFoamAndUpload(dt);
  koiSchool.syncVisuals();
  orbit.update(dt);
  stage.updateWeather(dt, elapsed);
  garden.sync(elapsed, stage.curWeather);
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
  koiSchool.dispose();
  garden.dispose();
  ripples.dispose();
  stage.dispose();
}
window.addEventListener('pagehide', disposeAll, { once: true });
