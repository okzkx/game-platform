// L3 智能分区交互层：正交逆形变射线拾取、划水锁镜 / 陆地空白旋镜 / 点选物种聚焦 / 双击全员软弹严格隔离

import * as THREE from 'three';
import { clamp, sdSlice2D } from './mathNoise.js';
import { evalLocalRestWaterY, evalTotalLandY } from './terrainStrata.js';

export function createInteraction({
  domElement,
  stage,
  jellySpring,
  waterSystem,
  lightingState,
  onPickSpecies,
  onClearSpecies,
  onDoubleTapSquish,
  onWaterDragSfx,
  onWaterTapSfx,
  onJellyBounceSfx,
  onScoreChanged,
  onFirstUserGesture,
}) {
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const waterPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.15);
  const hitPt = new THREE.Vector3();
  const undeformedPt = new THREE.Vector3();
  const prevWaterPt = new THREE.Vector3();

  let mode = 'idle'; // 'idle' | 'water_candidate' | 'water_drag' | 'orbit_candidate' | 'orbit_drag' | 'pinch'
  let activePointerId = -1;
  let downX = 0;
  let downY = 0;
  let lastX = 0;
  let lastY = 0;
  let hasPrevWater = false;
  let lastTapTime = 0;
  let lastTapX = 0;
  let lastTapY = 0;

  const activePointers = new Map();
  let lastPinchDist = 0;

  // 治愈互动成就分状态
  const scoreState = {
    waterEnergy: 0,
    discovered: new Set(),
    wakeBonus: 0,
    doubleTapBonus: 0,
    total: 0,
  };

  function recomputeScore() {
    const next = Math.round(
      scoreState.waterEnergy +
        scoreState.discovered.size * 45 +
        scoreState.wakeBonus +
        scoreState.doubleTapBonus,
    );
    if (next !== scoreState.total) {
      scoreState.total = next;
      onScoreChanged?.(next);
    }
  }

  function addWakeAchievement(points = 120) {
    scoreState.wakeBonus = Math.max(scoreState.wakeBonus, scoreState.wakeBonus + points);
    recomputeScore();
  }

  function recordSpeciesDiscovered(id) {
    if (!id || scoreState.discovered.has(id)) return;
    scoreState.discovered.add(id);
    recomputeScore();
  }

  function getScoreState() {
    return {
      total: scoreState.total,
      discovered: Array.from(scoreState.discovered),
    };
  }

  function hydrateDiscovered(list) {
    if (!Array.isArray(list)) return;
    for (let i = 0; i < list.length; i += 1) {
      if (typeof list[i] === 'string') scoreState.discovered.add(list[i]);
    }
    recomputeScore();
  }

  function setRayFromClient(clientX, clientY) {
    const rect = domElement.getBoundingClientRect();
    ndc.x = ((clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1;
    ndc.y = -((clientY - rect.top) / Math.max(rect.height, 1)) * 2 + 1;
    raycaster.setFromCamera(ndc, stage.camera);
  }

  /** 测试当前射线是否命中切片内裸露水面（含退潮蓄水高程潮池二次平面求交修正视差） */
  function hitOpenWater(clientX, clientY, outPt = hitPt) {
    setRayFromClient(clientX, clientY);
    const tideY = lightingState.snapshot.tideY;
    waterPlane.constant = -tideY;
    if (!raycaster.ray.intersectPlane(waterPlane, outPt)) return false;
    jellySpring.undeformPointCPU(outPt, undeformedPt);

    let localWaterY = evalLocalRestWaterY(undeformedPt.x, undeformedPt.z, tideY);
    if (localWaterY > tideY + 0.01) {
      waterPlane.constant = -localWaterY;
      if (raycaster.ray.intersectPlane(waterPlane, outPt)) {
        jellySpring.undeformPointCPU(outPt, undeformedPt);
        localWaterY = evalLocalRestWaterY(undeformedPt.x, undeformedPt.z, tideY);
      }
    }

    if (sdSlice2D(undeformedPt.x, undeformedPt.z) > -0.02) return false;
    const landY = evalTotalLandY(undeformedPt.x, undeformedPt.z);
    if (localWaterY - landY < 0.025) return false;

    outPt.set(undeformedPt.x, localWaterY, undeformedPt.z);
    return true;
  }

  function interpolateWaterStroke(fromPt, toPt) {
    const dx = toPt.x - fromPt.x;
    const dz = toPt.z - fromPt.z;
    const dist = Math.hypot(dx, dz);
    const steps = clamp(Math.ceil(dist / 0.1), 1, 14);
    for (let s = 1; s <= steps; s += 1) {
      const f = s / steps;
      const sx = fromPt.x + dx * f;
      const sz = fromPt.z + dz * f;
      waterSystem.disturb(sx, sz, 0.068, s === steps ? 3 : 0, s % 2 === 1);
    }
    jellySpring.addShearImpulse(clamp(dx * 0.42, -0.55, 0.55), clamp(dz * 0.42, -0.55, 0.55));
    scoreState.waterEnergy = Math.min(scoreState.waterEnergy + dist * 6.5, 420);
    recomputeScore();
    onWaterDragSfx?.(clamp(dist * 5.2, 0.1, 1.0));
  }

  function onPointerDown(e) {
    const isRightOrbit = e.pointerType === 'mouse' && e.button === 2;
    if (e.button !== 0 && !isRightOrbit && e.pointerType === 'mouse') return;
    onFirstUserGesture?.();

    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    domElement.setPointerCapture?.(e.pointerId);

    // 双指捏合缩放立即取消单指划水（直接迭代 Map，零临时数组分配）
    if (activePointers.size >= 2) {
      mode = 'pinch';
      stage.setOrbitLocked(true);
      const it = activePointers.values();
      const p0 = it.next().value;
      const p1 = it.next().value;
      lastPinchDist = Math.hypot(p0.x - p1.x, p0.y - p1.y);
      return;
    }

    activePointerId = e.pointerId;
    downX = e.clientX;
    downY = e.clientY;
    lastX = e.clientX;
    lastY = e.clientY;
    hasPrevWater = false;

    // 桌面右键任意位置直接旋转视角；左键按分区隔离：落在切片内开放水面立即锁镜划水，否则旋转视角
    if (!isRightOrbit && hitOpenWater(e.clientX, e.clientY, hitPt)) {
      mode = 'water_candidate';
      stage.setOrbitLocked(true);
      prevWaterPt.copy(hitPt);
      hasPrevWater = true;
      waterSystem.disturb(hitPt.x, hitPt.z, 0.045, 2, true);
    } else {
      mode = 'orbit_candidate';
      stage.setOrbitLocked(false);
    }
  }

  function onPointerMove(e) {
    if (activePointers.has(e.pointerId)) {
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (mode === 'pinch' && activePointers.size >= 2) {
      const it = activePointers.values();
      const p0 = it.next().value;
      const p1 = it.next().value;
      const dist = Math.hypot(p0.x - p1.x, p0.y - p1.y);
      if (lastPinchDist > 4) {
        stage.zoomByFactor(dist / lastPinchDist);
      }
      lastPinchDist = dist;
      return;
    }

    if (e.pointerId !== activePointerId) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
    lastX = e.clientX;
    lastY = e.clientY;

    if (mode === 'water_candidate' && moved >= 6) {
      mode = 'water_drag';
    } else if (mode === 'orbit_candidate' && moved >= 6) {
      mode = 'orbit_drag';
    }

    if (mode === 'water_drag') {
      if (hitOpenWater(e.clientX, e.clientY, hitPt)) {
        if (hasPrevWater) {
          interpolateWaterStroke(prevWaterPt, hitPt);
        } else {
          waterSystem.disturb(hitPt.x, hitPt.z, 0.065, 3, true);
        }
        prevWaterPt.copy(hitPt);
        hasPrevWater = true;
      }
    } else if (mode === 'orbit_drag') {
      stage.orbitBy(dx, dy);
    }
  }

  function onPointerUp(e) {
    activePointers.delete(e.pointerId);
    try {
      domElement.releasePointerCapture?.(e.pointerId);
    } catch {}

    if (mode === 'pinch') {
      if (activePointers.size < 2) {
        mode = 'idle';
        stage.setOrbitLocked(false);
      }
      return;
    }

    if (e.pointerId !== activePointerId) return;

    const wasTap = mode === 'water_candidate' || mode === 'orbit_candidate';
    const wasWaterTap = mode === 'water_candidate';

    mode = 'idle';
    activePointerId = -1;
    hasPrevWater = false;
    stage.setOrbitLocked(false);

    if (!wasTap) return;

    const now = performance.now();
    const isDoubleTap =
      now - lastTapTime < 290 && Math.hypot(e.clientX - lastTapX, e.clientY - lastTapY) < 16;
    lastTapTime = now;
    lastTapX = e.clientX;
    lastTapY = e.clientY;

    // 1. 双击触发全员 Q 弹压扁回弹 + 果冻垂直轻颤
    if (isDoubleTap) {
      jellySpring.addVerticalBounce(-0.78);
      if (hitOpenWater(e.clientX, e.clientY, hitPt)) {
        waterSystem.disturb(hitPt.x, hitPt.z, 0.11, 8, true);
        jellySpring.addImpactAt(hitPt.x, hitPt.z, 0.68);
        onDoubleTapSquish?.(hitPt.x, hitPt.z);
      } else {
        onDoubleTapSquish?.(0, 0);
      }
      scoreState.doubleTapBonus = Math.min(scoreState.doubleTapBonus + 20, 200);
      recomputeScore();
      onJellyBounceSfx?.(0.85);
      return;
    }

    // 2. 单击优先检测是否命中可点选潮间带生物（含水下生物与海盗船）
    setRayFromClient(e.clientX, e.clientY);
    const picked = onPickSpecies?.(raycaster.ray);
    if (picked) {
      recordSpeciesDiscovered(picked.id);
      return;
    }

    // 3. 未命中生物：落在水面触发单点拍水溅花 + 果冻微弹；落在陆地/空白关闭物种小卡复归相机
    if (wasWaterTap && hitOpenWater(e.clientX, e.clientY, hitPt)) {
      waterSystem.disturb(hitPt.x, hitPt.z, 0.095, 7, true);
      jellySpring.addImpactAt(hitPt.x, hitPt.z, 0.52);
      jellySpring.addVerticalBounce(-0.34);
      scoreState.waterEnergy = Math.min(scoreState.waterEnergy + 8, 420);
      recomputeScore();
      onWaterTapSfx?.();
      onJellyBounceSfx?.(0.45);
    } else {
      onClearSpecies?.();
    }
  }

  function onWheel(e) {
    e.preventDefault();
    onFirstUserGesture?.();
    const factor = e.deltaY < 0 ? 1.09 : 0.915;
    stage.zoomByFactor(factor);
  }

  function cancelDrag() {
    mode = 'idle';
    activePointerId = -1;
    activePointers.clear();
    hasPrevWater = false;
    stage.setOrbitLocked(false);
  }

  function resetScore() {
    scoreState.waterEnergy = 0;
    scoreState.wakeBonus = 0;
    scoreState.doubleTapBonus = 0;
    recomputeScore();
  }

  function onContextMenu(e) {
    e.preventDefault();
  }

  domElement.addEventListener('pointerdown', onPointerDown);
  domElement.addEventListener('pointermove', onPointerMove);
  domElement.addEventListener('pointerup', onPointerUp);
  domElement.addEventListener('pointercancel', onPointerUp);
  domElement.addEventListener('wheel', onWheel, { passive: false });
  domElement.addEventListener('contextmenu', onContextMenu);

  function dispose() {
    domElement.removeEventListener('pointerdown', onPointerDown);
    domElement.removeEventListener('pointermove', onPointerMove);
    domElement.removeEventListener('pointerup', onPointerUp);
    domElement.removeEventListener('pointercancel', onPointerUp);
    domElement.removeEventListener('wheel', onWheel);
    domElement.removeEventListener('contextmenu', onContextMenu);
  }

  return {
    cancelDrag,
    addWakeAchievement,
    recordSpeciesDiscovered,
    getScoreState,
    hydrateDiscovered,
    resetScore,
    dispose,
  };
}
