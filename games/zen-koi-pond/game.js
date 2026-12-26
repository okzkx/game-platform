/**
 * L4 禅意锦鲤庭院主编排入口（11.1.1 底座闭环，后续分步接入涟漪水体、锦鲤生态、声景与 SDK）
 * 职责边界：组装 L1 舞台/轨道相机/浅池卵石与雪见石灯笼，管理窗口自适应与资源对称释放。
 */
import { createOrbitCamera } from './src/orbitCamera.js';
import { createPondGarden } from './src/pondGarden.js';
import { createStageLighting } from './src/stageLighting.js';

const wrap = document.getElementById('canvas-wrap');
const orbit = createOrbitCamera(window.innerWidth / Math.max(1, window.innerHeight));
const stage = createStageLighting(wrap, orbit.camera);
const garden = createPondGarden(null, stage.renderer.capabilities.getMaxAnisotropy());
stage.scene.add(garden.group);

function handleResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  orbit.resize(w, h);
  stage.resize(w, h);
}
window.addEventListener('resize', handleResize);
handleResize();
stage.warmupPipeline();

let lastTime = performance.now();
let elapsed = 0;
let rafId = 0;

function frame(now) {
  rafId = window.requestAnimationFrame(frame);
  const dt = Math.min(0.033, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;
  elapsed += dt;

  orbit.update(dt);
  stage.updateWeather(dt, elapsed);
  garden.sync(elapsed, stage.curWeather);
  stage.renderFrame(dt);
}
rafId = window.requestAnimationFrame(frame);

function disposeAll() {
  window.cancelAnimationFrame(rafId);
  window.removeEventListener('resize', handleResize);
  garden.dispose();
  stage.dispose();
}
window.addEventListener('pagehide', disposeAll, { once: true });
