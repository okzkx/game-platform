/**
 * L1 纯自写球坐标阻尼轨道相机（零 three/addons/ 依赖）
 * 职责边界：锁定高俯角摄影透视 FOV=38°、默认俯角 51°、硬限位俯角 [24°, 78°] 防穿底，由 L4 分区路由喂入旋转与缩放增量。
 */
import * as THREE from 'three';
import { clamp, expDamp } from './pondMath.js';

const DEFAULT_AZIMUTH = THREE.MathUtils.degToRad(18);
const DEFAULT_ELEVATION = THREE.MathUtils.degToRad(51);
const DEFAULT_RADIUS = 13.4;
const DEFAULT_FOCUS = new THREE.Vector3(0.05, -0.22, 0.25);

const MIN_ELEVATION = THREE.MathUtils.degToRad(24);
const MAX_ELEVATION = THREE.MathUtils.degToRad(78);
const MIN_RADIUS = 3.8;
const MAX_RADIUS = 18.5;

export function createOrbitCamera(aspect) {
  const camera = new THREE.PerspectiveCamera(38, Math.max(0.25, aspect), 0.15, 140);

  let targetAz = DEFAULT_AZIMUTH;
  let targetEl = DEFAULT_ELEVATION;
  let targetRadius = DEFAULT_RADIUS;
  const targetFocus = DEFAULT_FOCUS.clone();

  let curAz = targetAz;
  let curEl = targetEl;
  let curRadius = targetRadius;
  const curFocus = targetFocus.clone();

  function applyTransform() {
    const cosEl = Math.cos(curEl);
    const sinEl = Math.sin(curEl);
    camera.position.set(
      curFocus.x + curRadius * cosEl * Math.sin(curAz),
      curFocus.y + curRadius * sinEl,
      curFocus.z + curRadius * cosEl * Math.cos(curAz),
    );
    camera.lookAt(curFocus);
  }

  function rotateBy(dxPx, dyPx) {
    targetAz -= dxPx * 0.0052;
    targetEl = clamp(targetEl + dyPx * 0.0046, MIN_ELEVATION, MAX_ELEVATION);
  }

  function zoomBy(wheelDelta) {
    const step = clamp(wheelDelta * 0.0012, -0.25, 0.25);
    targetRadius = clamp(targetRadius * (1 + step), MIN_RADIUS, MAX_RADIUS);
  }

  function resetPose(snap = false) {
    targetAz = DEFAULT_AZIMUTH;
    targetEl = DEFAULT_ELEVATION;
    targetRadius = DEFAULT_RADIUS;
    targetFocus.copy(DEFAULT_FOCUS);
    if (snap) {
      curAz = targetAz;
      curEl = targetEl;
      curRadius = targetRadius;
      curFocus.copy(targetFocus);
      applyTransform();
    }
  }

  function setPose(azRad, elRad, radius, focusVec3 = DEFAULT_FOCUS, snap = false) {
    targetAz = azRad;
    targetEl = clamp(elRad, MIN_ELEVATION, MAX_ELEVATION);
    targetRadius = clamp(radius, MIN_RADIUS, MAX_RADIUS);
    if (focusVec3) {
      targetFocus.set(focusVec3.x, focusVec3.y, focusVec3.z);
    }
    if (snap) {
      curAz = targetAz;
      curEl = targetEl;
      curRadius = targetRadius;
      curFocus.copy(targetFocus);
      applyTransform();
    }
  }

  function update(dt, snap = false) {
    if (snap) {
      curAz = targetAz;
      curEl = targetEl;
      curRadius = targetRadius;
      curFocus.copy(targetFocus);
    } else {
      const k = expDamp(10.5, dt);
      curAz += (targetAz - curAz) * k;
      curEl += (targetEl - curEl) * k;
      curRadius += (targetRadius - curRadius) * k;
      curFocus.lerp(targetFocus, k);
    }
    applyTransform();
  }

  function resize(width, height) {
    const safeW = Math.max(1, width);
    const safeH = Math.max(1, height);
    const aspectNow = safeW / safeH;
    camera.aspect = aspectNow;
    // 窄屏竖构图轻微放宽垂直 FOV，确保池面主景与岸畔地标不被左右过度裁切
    camera.fov = aspectNow < 0.72 ? 46 : 38;
    camera.updateProjectionMatrix();
  }

  applyTransform();

  return {
    camera,
    rotateBy,
    zoomBy,
    resetPose,
    setPose,
    update,
    resize,
    getState() {
      return {
        azimuthDeg: +THREE.MathUtils.radToDeg(curAz).toFixed(1),
        elevationDeg: +THREE.MathUtils.radToDeg(curEl).toFixed(1),
        radius: +curRadius.toFixed(2),
        fov: +camera.fov.toFixed(1),
      };
    },
  };
}
