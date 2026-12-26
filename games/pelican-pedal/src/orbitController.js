/**
 * L1 纯自写球坐标自由轨道检视控制器（零 three/addons/ 依赖）
 * 职责边界：仅在自由轨道机位激活，严格避让 [data-hud-interactive] 元素，硬锁俯仰角 [5°, 68°] 防穿栈道。
 */
import * as THREE from 'three';
import { clamp, expDamp, lerp } from './mathKinematics.js';

const MIN_PHI = THREE.MathUtils.degToRad(5.0);
const MAX_PHI = THREE.MathUtils.degToRad(68.0);
const MIN_RADIUS = 1.85;
const MAX_RADIUS = 8.5;

export function createOrbitController(domElement, onInteract) {
  let enabled = false;
  let dragging = false;
  let activePointerId = -1;
  let lastX = 0;
  let lastY = 0;

  let targetAzimuth = THREE.MathUtils.degToRad(34);
  let targetElevation = THREE.MathUtils.degToRad(16);
  let targetRadius = 3.8;

  let curAzimuth = targetAzimuth;
  let curElevation = targetElevation;
  let curRadius = targetRadius;

  function isHudTarget(el) {
    return Boolean(el && typeof el.closest === 'function' && el.closest('[data-hud-interactive]'));
  }

  function onPointerDown(e) {
    if (!enabled || e.button !== 0 || isHudTarget(e.target)) return;
    dragging = true;
    activePointerId = e.pointerId;
    lastX = e.clientX;
    lastY = e.clientY;
    try {
      domElement.setPointerCapture(e.pointerId);
    } catch {
      // 忽略虚拟指针捕获异常
    }
  }

  function onPointerMove(e) {
    if (!enabled || !dragging || e.pointerId !== activePointerId) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    targetAzimuth -= dx * 0.0075;
    targetElevation = clamp(targetElevation + dy * 0.0065, MIN_PHI, MAX_PHI);
    if (onInteract) onInteract();
  }

  function onPointerUp(e) {
    if (e.pointerId !== activePointerId) return;
    dragging = false;
    activePointerId = -1;
    try {
      domElement.releasePointerCapture(e.pointerId);
    } catch {
      // 忽略释放异常
    }
  }

  function onWheel(e) {
    if (!enabled || isHudTarget(e.target)) return;
    e.preventDefault();
    targetRadius = clamp(targetRadius + e.deltaY * 0.0032, MIN_RADIUS, MAX_RADIUS);
    if (onInteract) onInteract();
  }

  domElement.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
  domElement.addEventListener('wheel', onWheel, { passive: false });

  function setEnabled(flag) {
    enabled = Boolean(flag);
    if (!enabled) dragging = false;
  }

  function setAngles(azimuthRad, elevationRad, radius, snap = false) {
    targetAzimuth = azimuthRad;
    targetElevation = clamp(elevationRad, MIN_PHI, MAX_PHI);
    targetRadius = clamp(radius, MIN_RADIUS, MAX_RADIUS);
    if (snap) {
      curAzimuth = targetAzimuth;
      curElevation = targetElevation;
      curRadius = targetRadius;
    }
  }

  function applyToCamera(camera, focusPoint, dt, snap = false) {
    const alpha = snap || dt <= 0 ? 1 : expDamp(14, dt);
    curAzimuth = lerp(curAzimuth, targetAzimuth, alpha);
    curElevation = lerp(curElevation, targetElevation, alpha);
    curRadius = lerp(curRadius, targetRadius, alpha);

    const cosE = Math.cos(curElevation);
    camera.position.set(
      focusPoint.x + Math.sin(curAzimuth) * cosE * curRadius,
      focusPoint.y + Math.sin(curElevation) * curRadius,
      focusPoint.z + Math.cos(curAzimuth) * cosE * curRadius,
    );
    camera.lookAt(focusPoint);
  }

  function dispose() {
    domElement.removeEventListener('pointerdown', onPointerDown);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerUp);
    domElement.removeEventListener('wheel', onWheel);
  }

  return {
    setEnabled,
    setAngles,
    applyToCamera,
    dispose,
  };
}
