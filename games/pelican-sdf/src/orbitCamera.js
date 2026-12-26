/**
 * L2 360° 全向雕塑摄影轨道相机（零外部库，FOV 38°、4 快捷机位平滑飞行、拖拽/双指/键盘与 HUD 严格互斥）
 * 职责边界：仅响应画布区指针与非 HUD 滚轮事件，暂停定格期间依然通过 onDirty 触发按需重绘。
 */
import { CAMERA_PRESETS, KINEMATICS, clamp } from './kinematicsConfig.js';

const DEG2RAD = Math.PI / 180;
const MIN_EL_RAD = 4.0 * DEG2RAD;
const MAX_EL_RAD = 72.0 * DEG2RAD;
const MIN_DIST = 2.0;
const MAX_DIST = 7.5;

export function createOrbitCamera(canvas, onDirty) {
  const init = CAMERA_PRESETS[0];
  let curAz = init.azDeg * DEG2RAD;
  let curEl = init.elDeg * DEG2RAD;
  let curDist = init.dist;
  const curTarget = [...init.target];

  let tgtAz = curAz;
  let tgtEl = curEl;
  let tgtDist = curDist;
  const tgtTarget = [...init.target];
  let activePresetIdx = 0;

  // 预分配输出相机基向量（热循环零 GC）
  const camPos = [0, 0, 0];
  const camFwd = [0, 0, -1];
  const camRight = [1, 0, 0];
  const camUp = [0, 1, 0];
  const tanHalfFov = Math.tan((KINEMATICS.FOV_DEG * 0.5) * DEG2RAD);

  const activePointers = new Map();
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  let lastPinchDist = 0;

  function markDirty() {
    onDirty?.();
  }

  function isHudEvent(e) {
    return Boolean(e.target && typeof e.target.closest === 'function' && e.target.closest('[data-hud-interactive]'));
  }

  function onPointerDown(e) {
    if (isHudEvent(e)) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    canvas.setPointerCapture?.(e.pointerId);
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePointers.size === 1) {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
    } else if (activePointers.size === 2) {
      const pts = Array.from(activePointers.values());
      lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    }
  }

  function onPointerMove(e) {
    if (!activePointers.has(e.pointerId)) return;
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePointers.size === 2) {
      const pts = Array.from(activePointers.values());
      const distNow = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (lastPinchDist > 1) {
        const ratio = lastPinchDist / Math.max(1, distNow);
        tgtDist = clamp(tgtDist * ratio, MIN_DIST, MAX_DIST);
        activePresetIdx = -1;
        markDirty();
      }
      lastPinchDist = distNow;
      return;
    }
    if (!dragging) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    tgtAz -= dx * 0.0072;
    tgtEl = clamp(tgtEl + dy * 0.0058, MIN_EL_RAD, MAX_EL_RAD);
    activePresetIdx = -1;
    markDirty();
  }

  function onPointerUp(e) {
    activePointers.delete(e.pointerId);
    if (activePointers.size < 2) lastPinchDist = 0;
    if (activePointers.size === 1) {
      const only = Array.from(activePointers.values())[0];
      lastX = only.x;
      lastY = only.y;
      dragging = true;
    } else {
      dragging = false;
    }
  }

  function onWheel(e) {
    if (isHudEvent(e)) return;
    e.preventDefault();
    const factor = Math.exp(clamp(e.deltaY, -240, 240) * 0.0012);
    tgtDist = clamp(tgtDist * factor, MIN_DIST, MAX_DIST);
    activePresetIdx = -1;
    markDirty();
  }

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });

  function selectPreset(index, snap = false) {
    const idx = clamp(Math.round(index), 0, CAMERA_PRESETS.length - 1);
    const p = CAMERA_PRESETS[idx];
    activePresetIdx = idx;
    // 取最短等效角差，避免旋转多圈后切回预设时出现多圈倒转
    const targetRad = p.azDeg * DEG2RAD;
    const twoPi = Math.PI * 2;
    const turns = Math.round((curAz - targetRad) / twoPi);
    tgtAz = targetRad + turns * twoPi;
    tgtEl = clamp(p.elDeg * DEG2RAD, MIN_EL_RAD, MAX_EL_RAD);
    tgtDist = clamp(p.dist, MIN_DIST, MAX_DIST);
    tgtTarget[0] = p.target[0];
    tgtTarget[1] = p.target[1];
    tgtTarget[2] = p.target[2];
    if (snap) {
      curAz = tgtAz;
      curEl = tgtEl;
      curDist = tgtDist;
      curTarget[0] = tgtTarget[0];
      curTarget[1] = tgtTarget[1];
      curTarget[2] = tgtTarget[2];
    }
    markDirty();
    return idx;
  }

  function nudge(dAz, dEl, dDist) {
    if (dAz) tgtAz += dAz;
    if (dEl) tgtEl = clamp(tgtEl + dEl, MIN_EL_RAD, MAX_EL_RAD);
    if (dDist) tgtDist = clamp(tgtDist + dDist, MIN_DIST, MAX_DIST);
    activePresetIdx = -1;
    markDirty();
  }

  function setExact(azDeg, elDeg, dist, target = null, snap = true) {
    tgtAz = azDeg * DEG2RAD;
    tgtEl = clamp(elDeg * DEG2RAD, MIN_EL_RAD, MAX_EL_RAD);
    tgtDist = clamp(dist, MIN_DIST, MAX_DIST);
    if (target) {
      tgtTarget[0] = target[0];
      tgtTarget[1] = target[1];
      tgtTarget[2] = target[2];
    }
    if (snap) {
      curAz = tgtAz;
      curEl = tgtEl;
      curDist = tgtDist;
      curTarget[0] = tgtTarget[0];
      curTarget[1] = tgtTarget[1];
      curTarget[2] = tgtTarget[2];
    }
    markDirty();
  }

  /** 按指数阻尼推进并返回是否仍在飞行过渡中（供暂停态精确按需续帧） */
  function step(dt, aspect, snap = false) {
    const a = snap || dt <= 0 ? 1 : 1 - Math.exp(-9.5 * dt);
    curAz += (tgtAz - curAz) * a;
    curEl += (tgtEl - curEl) * a;
    curDist += (tgtDist - curDist) * a;
    curTarget[0] += (tgtTarget[0] - curTarget[0]) * a;
    curTarget[1] += (tgtTarget[1] - curTarget[1]) * a;
    curTarget[2] += (tgtTarget[2] - curTarget[2]) * a;

    // 窄屏竖屏（412×844）自动拉远保车鸟雕塑完整入画且零水平裁切
    const safeAspect = Math.max(0.35, aspect || 1.6);
    const portraitBoost = safeAspect < 1.28 ? 1.28 / safeAspect : 1.0;
    const effDist = curDist * portraitBoost;
    const cosEl = Math.cos(curEl);
    const sinEl = Math.sin(curEl);

    // 方位角 0° 对应单车正右侧 (+Z)，+32° 向车头前侧 (+X) 偏转进入 3/4 黄金摄影角
    camPos[0] = curTarget[0] + effDist * cosEl * Math.sin(curAz);
    camPos[1] = Math.max(0.12, curTarget[1] + effDist * sinEl);
    camPos[2] = curTarget[2] + effDist * cosEl * Math.cos(curAz);

    // 构建右手针孔相机正交基（fwd 朝向目标，right 朝屏幕右，up 朝屏幕上）
    let fx = curTarget[0] - camPos[0];
    let fy = curTarget[1] - camPos[1];
    let fz = curTarget[2] - camPos[2];
    const fl = Math.hypot(fx, fy, fz) || 1;
    fx /= fl;
    fy /= fl;
    fz /= fl;
    camFwd[0] = fx;
    camFwd[1] = fy;
    camFwd[2] = fz;

    // right = normalize(cross(fwd, worldUp(0,1,0))) = normalize((-fz, 0, fx))
    let rx = -fz;
    let rz = fx;
    const rl = Math.hypot(rx, rz) || 1;
    rx /= rl;
    rz /= rl;
    camRight[0] = rx;
    camRight[1] = 0;
    camRight[2] = rz;

    // up = cross(right, fwd)
    camUp[0] = -rz * fy;
    camUp[1] = rz * fx - rx * fz;
    camUp[2] = rx * fy;

    const settled =
      Math.abs(tgtAz - curAz) < 1e-4 &&
      Math.abs(tgtEl - curEl) < 1e-4 &&
      Math.abs(tgtDist - curDist) < 1e-4 &&
      Math.abs(tgtTarget[0] - curTarget[0]) < 1e-4 &&
      Math.abs(tgtTarget[1] - curTarget[1]) < 1e-4 &&
      Math.abs(tgtTarget[2] - curTarget[2]) < 1e-4;

    const principalShiftX = safeAspect >= 1.15 ? KINEMATICS.PRINCIPAL_SHIFT_X : 0.0;
    return {
      camPos,
      camRight,
      camUp,
      camFwd,
      tanHalfFov,
      principalShiftX,
      inTransition: !settled,
    };
  }

  function dispose() {
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', onPointerUp);
    canvas.removeEventListener('pointercancel', onPointerUp);
    canvas.removeEventListener('wheel', onWheel);
    activePointers.clear();
  }

  return {
    selectPreset,
    nudge,
    setExact,
    step,
    getActivePreset: () => activePresetIdx,
    getAnglesDeg: () => ({
      azDeg: +(curAz / DEG2RAD).toFixed(2),
      elDeg: +(curEl / DEG2RAD).toFixed(2),
      dist: +curDist.toFixed(3),
    }),
    dispose,
  };
}
