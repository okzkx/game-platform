/**
 * L4 纯着色器鹈鹕（PelicanSdf）主编排入口（100% 原生 WebGL2，零 Three.js）
 * 职责边界：组装 WebGL2 单三角形渲染管线、360° 摄影轨道相机、增量轮盘相位积分与暂停按需重绘。
 */
import { KINEMATICS, clamp } from './src/kinematicsConfig.js';
import { buildFragmentShaderSource } from './src/shaders/glslMainFragment.js';
import { createWebglPipeline } from './src/webglPipeline.js';
import { createOrbitCamera } from './src/orbitCamera.js';

const canvas = document.getElementById('gl-canvas');
const errorBanner = document.getElementById('error-banner');

let pipeline = null;
let orbit = null;
let rafId = 0;
let wheelPhase = 0;
let speedMult = 1.0;
let debugMode = 0;
let darkTheme = 0.0;
let userPaused = false;
let hostPaused = false;
let needsRedraw = true;
let lastNow = performance.now();

function showFatalError(err) {
  if (!errorBanner) return;
  errorBanner.textContent = String(err?.message || err);
  errorBanner.hidden = false;
}

function renderOnce(dt, snap = false) {
  if (!pipeline || !orbit) return;
  const metrics = pipeline.getMetrics();
  const aspect = metrics.cssWidth / Math.max(1, metrics.cssHeight);
  const cam = orbit.step(dt, aspect, snap);
  pipeline.render({
    camPos: cam.camPos,
    camRight: cam.camRight,
    camUp: cam.camUp,
    camFwd: cam.camFwd,
    tanHalfFov: cam.tanHalfFov,
    principalShiftX: cam.principalShiftX,
    wheelPhase,
    debugMode,
    darkTheme,
  });
  return cam.inTransition;
}

function tick(now) {
  if (hostPaused) {
    rafId = 0;
    return;
  }
  rafId = window.requestAnimationFrame(tick);
  const rawMs = now - lastNow;
  const dt = Math.min(0.033, Math.max(0.001, rawMs / 1000));
  lastNow = now;

  const animating = !userPaused && speedMult > 0.0001;
  if (animating) {
    wheelPhase = (wheelPhase + speedMult * KINEMATICS.BASE_WHEEL_OMEGA * dt) % (Math.PI * 120);
    needsRedraw = true;
  }

  if (needsRedraw) {
    const t0 = performance.now();
    const stillFlying = renderOnce(dt, false);
    const frameMs = Math.max(rawMs, performance.now() - t0);
    if (animating) pipeline.reportFrameTiming(frameMs, now);
    needsRedraw = animating || stillFlying;
  }
}

try {
  const fragSrc = buildFragmentShaderSource();
  pipeline = createWebglPipeline(canvas, fragSrc);
  orbit = createOrbitCamera(canvas, () => {
    needsRedraw = true;
  });

  const onResize = () => {
    pipeline.resize(canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight);
    needsRedraw = true;
    renderOnce(0, true);
  };
  window.addEventListener('resize', onResize);

  const onKeyDown = (e) => {
    if (e.key === 'F11') return;
    if (e.code === 'Space') {
      e.preventDefault();
      userPaused = !userPaused;
      needsRedraw = true;
    } else if (e.code === 'ArrowLeft') {
      e.preventDefault();
      orbit.nudge(0.09, 0, 0);
    } else if (e.code === 'ArrowRight') {
      e.preventDefault();
      orbit.nudge(-0.09, 0, 0);
    } else if (e.code === 'ArrowUp') {
      e.preventDefault();
      orbit.nudge(0, 0.06, 0);
    } else if (e.code === 'ArrowDown') {
      e.preventDefault();
      orbit.nudge(0, -0.06, 0);
    } else if (e.key === '+' || e.key === '=') {
      orbit.nudge(0, 0, -0.25);
    } else if (e.key === '-' || e.key === '_') {
      orbit.nudge(0, 0, 0.25);
    } else if (e.code >= 'Digit1' && e.code <= 'Digit4') {
      debugMode = clamp(Number(e.code.slice(5)) - 1, 0, 3);
      needsRedraw = true;
    }
  };
  window.addEventListener('keydown', onKeyDown);

  renderOnce(0.016, true);
  rafId = window.requestAnimationFrame(tick);

  window.addEventListener('pagehide', () => {
    if (rafId) window.cancelAnimationFrame(rafId);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('keydown', onKeyDown);
    orbit?.dispose();
    pipeline?.dispose();
  });
} catch (err) {
  showFatalError(err);
  console.error(err);
}
