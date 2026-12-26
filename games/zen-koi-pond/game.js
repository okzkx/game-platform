/**
 * L4 禅意锦鲤庭院主编排入口（11.3.1 接通四重天气平滑可逆流转、和风 HUD、纯净屏保与暂停态实时刷新）
 * 职责边界：驱动 1/120s 固定子步、三级指针分区隔离与暂停按需刷帧；11.3.2 补齐东方声景、SDK 闭环与验收挂钩。
 */
import { createGardenLife } from './src/gardenLife.js';
import { createKoiSchool } from './src/koiSchool.js';
import { createOrbitCamera } from './src/orbitCamera.js';
import { createPondGarden } from './src/pondGarden.js';
import { FIXED_DT, pondRho } from './src/pondMath.js';
import { createRippleField } from './src/rippleField.js';
import { createStageLighting } from './src/stageLighting.js';
import { createZenHud } from './src/zenHud.js';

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

let activeTool = 'feed';
let pureMode = false;
let userPaused = false;
let hostPaused = false;
let totalFeeds = 0;
let totalLanterns = 0;
let dirtyRender = true;
let weatherTransitionLeft = 0;

function isPausedNow() {
  return userPaused || hostPaused;
}

const hud = createZenHud({
  onWeatherSelect(idx) {
    stage.setWeatherTarget(idx, false);
    hud.setWeatherUI(idx);
    // 切换朝雾时轻柔平复强涟漪，任意时刻平滑可逆
    if (idx === 1) ripples.calmWaves(0.55);
    weatherTransitionLeft = 1.6;
    dirtyRender = true;
  },
  onToolSelect(toolId) {
    activeTool = toolId;
    hud.setToolUI(toolId);
  },
  onTogglePure(nextVal) {
    pureMode = typeof nextVal === 'boolean' ? nextVal : !pureMode;
    hud.setPureModeUI(pureMode);
    dirtyRender = true;
  },
  onToggleAudio() {
    // 11.3.2 接入 zenAudio 完整静音同步
  },
  onTogglePause() {
    userPaused = !userPaused;
    hud.setPausedUI(userPaused);
    dirtyRender = true;
  },
  onResetCamera() {
    orbit.resetPose(false);
    dirtyRender = true;
  },
});

hud.setWeatherUI(0);
hud.setToolUI(activeTool);
hud.syncStats(totalFeeds, totalLanterns);

function handleResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  orbit.resize(w, h);
  stage.resize(w, h);
  dirtyRender = true;
}
window.addEventListener('resize', handleResize);
handleResize();
stage.warmupPipeline([...garden.warmupObjects, ...life.warmupObjects]);

// 三级指针分区隔离：池内左键执行当前工具（暂停态允许左键顺滑旋镜）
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

  if (ev.button === 2 || ev.button === 1 || isPausedNow()) {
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
      totalFeeds += 1;
      hud.syncStats(totalFeeds, totalLanterns);
    } else if (activeTool === 'lantern') {
      life.spawnFloatingLantern(hitPos.x, hitPos.z, ripples);
      totalLanterns += 1;
      hud.syncStats(totalFeeds, totalLanterns);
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
    dirtyRender = true;
  } else if (pointerMode === 'pond_tool' && !isPausedNow()) {
    const ndc = clientToNdc(ev);
    if (garden.raycastWaterPlane(ndc.x, ndc.y, orbit.camera, hitPos) && pondRho(hitPos.x, hitPos.z) <= 1.02) {
      const worldStep = Math.hypot(hitPos.x - lastWaterHitX, hitPos.z - lastWaterHitZ);
      lastWaterHitX = hitPos.x;
      lastWaterHitZ = hitPos.z;
      if (worldStep > 0.03) {
        const str = -Math.min(2.1, 0.55 + worldStep * 2.2);
        ripples.injectDrop(hitPos.x, hitPos.z, 0.24, str, 0.26);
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
  dirtyRender = true;
}

function onContextMenu(ev) {
  ev.preventDefault();
}

function onKeyDown(ev) {
  if (ev.key === 'F11') return; // 保留给平台沉浸全屏
  if (hostPaused) return;
  const k = ev.key.toLowerCase();
  if (k === 'h') {
    pureMode = !pureMode;
    hud.setPureModeUI(pureMode);
    dirtyRender = true;
  } else if (k === 'p') {
    userPaused = !userPaused;
    hud.setPausedUI(userPaused);
    dirtyRender = true;
  } else if (k === 'r') {
    orbit.resetPose(false);
    dirtyRender = true;
  } else if (k >= '1' && k <= '4') {
    const idx = Number(k) - 1;
    stage.setWeatherTarget(idx, false);
    hud.setWeatherUI(idx);
    weatherTransitionLeft = 1.6;
    dirtyRender = true;
  }
}

wrap.addEventListener('pointerdown', onPointerDown);
wrap.addEventListener('pointermove', onPointerMove);
wrap.addEventListener('pointerup', onPointerUp);
wrap.addEventListener('pointercancel', onPointerUp);
wrap.addEventListener('wheel', onWheel, { passive: false });
wrap.addEventListener('contextmenu', onContextMenu);
window.addEventListener('keydown', onKeyDown);

let lastTime = performance.now();
let elapsed = 0;
let accum = 0;
let rafId = 0;

function frame(now) {
  rafId = window.requestAnimationFrame(frame);
  const dt = Math.min(0.033, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;

  if (isPausedNow()) {
    // 暂停定格期间若切天气/隐 UI/旋转镜头仍即时刷新画面，且不推进物理与耗费多余阴影
    if (dirtyRender || weatherTransitionLeft > 0) {
      const snapWeather = weatherTransitionLeft > 0;
      weatherTransitionLeft = Math.max(0, weatherTransitionLeft - dt);
      orbit.update(dt, false);
      stage.updateWeather(dt, elapsed, snapWeather && weatherTransitionLeft <= 0);
      life.syncVisuals(0, elapsed, stage.curWeather, ripples, stage, orbit.camera);
      garden.sync(elapsed, stage.curWeather, life.activeLanterns);
      stage.renderFrame(0, true);
      dirtyRender = pointerMode === 'orbit';
    }
    return;
  }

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
  window.removeEventListener('keydown', onKeyDown);
  wrap.removeEventListener('pointerdown', onPointerDown);
  wrap.removeEventListener('pointermove', onPointerMove);
  wrap.removeEventListener('pointerup', onPointerUp);
  wrap.removeEventListener('pointercancel', onPointerUp);
  wrap.removeEventListener('wheel', onWheel);
  wrap.removeEventListener('contextmenu', onContextMenu);
  hud.dispose();
  life.dispose();
  koiSchool.dispose();
  garden.dispose();
  ripples.dispose();
  stage.dispose();
}
window.addEventListener('pagehide', disposeAll, { once: true });
