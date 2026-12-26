// L3 智能分区射线交互与抛物线浮力投掷池：独立管理活跃指针防多指/失焦锁死、支持果冻侧壁凹陷与 12 颗 FIFO 回收

import * as THREE from 'three';
import { JELLY_DIM } from './jellyPhysics.js';
import { getSeabedHeight, INNER_HALF, isInsideInner } from './lagoonWater.js';

const POOL_SIZE = 16;
const MAX_FLOATING = 12;
const GRAVITY = -14.5;

// 创建带椰子三孔特征的温润棕色纹理，日夜均清晰辨识
function createCoconutTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#8b5530';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = 'rgba(72, 40, 18, 0.34)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 42; i++) {
    const x = (i / 42) * 128;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + Math.sin(i) * 4, 128);
    ctx.stroke();
  }
  ctx.fillStyle = '#3f2414';
  for (const [ox, oy] of [[52, 46], [72, 46], [62, 62]]) {
    ctx.beginPath();
    ctx.arc(ox, oy, 5.5, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 创建智能分区射线交互与抛物线投掷浮力系统
export function createInteraction(domElement, stage, jelly, lagoon, world, callbacks = {}) {
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const waterPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -lagoon.getTideLevel());

  const disposables = [];
  const cocoTex = createCoconutTexture();
  disposables.push(cocoTex);

  const cocoGeo = new THREE.SphereGeometry(0.12, 14, 10);
  cocoGeo.scale(1.0, 1.12, 1.0);
  const pebbleGeo = new THREE.IcosahedronGeometry(0.095, 2);
  pebbleGeo.scale(1.18, 0.66, 1.0);
  disposables.push(cocoGeo, pebbleGeo);

  // 椰子采用不透明棕壳加微弱暖自发光，杜绝夜间透过果冻显得发黑
  const cocoMat = new THREE.MeshStandardMaterial({
    map: cocoTex,
    emissive: new THREE.Color('#4a2812'),
    emissiveIntensity: 0.22,
    roughness: 0.66,
    metalness: 0.02,
  });
  jelly.applyDeform(cocoMat, { cacheKey: 'gp-proj-coco-v2' });
  disposables.push(cocoMat);

  const pebbleColors = ['#ff8fa3', '#7fd6ff', '#ffd36b', '#b49cff', '#8de6b2', '#ffb07c'];
  const pebbleMats = pebbleColors.map((hex, i) => {
    const m = new THREE.MeshStandardMaterial({
      color: hex,
      emissive: hex,
      emissiveIntensity: 0.14,
      roughness: 0.36,
      metalness: 0.04,
    });
    jelly.applyDeform(m, { cacheKey: `gp-proj-pebble-v2-${i}` });
    disposables.push(m);
    return m;
  });

  const projGroup = new THREE.Group();
  projGroup.name = 'thrown-projectiles';
  stage.scene.add(projGroup);

  const pool = [];
  for (let i = 0; i < POOL_SIZE; i++) {
    const isCoconut = i % 2 === 0;
    const mesh = new THREE.Mesh(
      isCoconut ? cocoGeo : pebbleGeo,
      isCoconut ? cocoMat : pebbleMats[Math.floor(i / 2) % pebbleMats.length],
    );
    mesh.visible = false;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.customDepthMaterial = jelly.sharedDepthMaterial;
    projGroup.add(mesh);
    pool.push({
      id: i,
      isCoconut,
      mesh,
      state: 'idle',
      x: 0,
      y: -20,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      avx: 0,
      avy: 0,
      avz: 0,
      age: 0,
      bounces: 0,
      fadeAge: 0,
      baseScale: isCoconut ? 1.0 : 0.96,
      activeScale: isCoconut ? 1.0 : 0.96,
    });
  }

  const floatingQueue = [];
  const floatingObstacles = [];
  let throwToggle = false;
  let throwAlternator = 0;
  let hasInteracted = false;

  const scoreState = {
    total: 0,
    stirs: 0,
    wobbles: 0,
    crabs: 0,
    palms: 0,
    plunges: 0,
    lighthouses: 0,
  };

  function addScore(points, kind) {
    if (points <= 0) return;
    scoreState.total += Math.round(points);
    if (kind && typeof scoreState[kind] === 'number') {
      scoreState[kind] += 1;
    }
    callbacks.onScoreChange?.(scoreState);
  }

  function markInteracted() {
    if (hasInteracted) return;
    hasInteracted = true;
    callbacks.onFirstInteract?.();
  }

  function acquireProjectile(preferCoconut = null) {
    for (const item of pool) {
      if (item.state === 'idle' && (preferCoconut === null || item.isCoconut === preferCoconut)) {
        return item;
      }
    }
    for (const item of pool) {
      if (item.state === 'idle') return item;
    }
    const oldest = floatingQueue.shift() || pool[0];
    oldest.state = 'idle';
    oldest.mesh.visible = false;
    return oldest;
  }

  function registerFloating(item) {
    item.state = 'floating';
    item.age = 0;
    const idx = floatingQueue.indexOf(item);
    if (idx === -1) floatingQueue.push(item);

    while (floatingQueue.length > MAX_FLOATING) {
      const evict = floatingQueue.shift();
      if (evict && evict.state === 'floating') {
        evict.state = 'fading';
        evict.fadeAge = 0;
      }
    }
  }

  function spawnFlyingProjectile(startPos, targetPos, preferCoconut = null) {
    const item = acquireProjectile(preferCoconut);
    const dist = startPos.distanceTo(targetPos);
    const flightT = THREE.MathUtils.clamp(0.32 + dist * 0.024, 0.34, 0.54);

    item.state = 'flying';
    item.x = startPos.x;
    item.y = startPos.y;
    item.z = startPos.z;
    item.vx = (targetPos.x - startPos.x) / flightT;
    item.vy = (targetPos.y - startPos.y - 0.5 * GRAVITY * flightT * flightT) / flightT;
    item.vz = (targetPos.z - startPos.z) / flightT;
    item.rx = Math.random() * 6;
    item.ry = Math.random() * 6;
    item.rz = Math.random() * 6;
    item.avx = (Math.random() - 0.5) * 9;
    item.avy = (Math.random() - 0.5) * 7;
    item.avz = (Math.random() - 0.5) * 9;
    item.age = 0;
    item.bounces = 0;
    item.fadeAge = 0;
    item.activeScale = item.baseScale;
    item.mesh.scale.setScalar(item.activeScale);
    item.mesh.position.set(item.x, item.y, item.z);
    item.mesh.visible = true;
  }

  function spawnPalmDrop(worldPos) {
    const item = acquireProjectile(true);
    item.state = 'flying';
    item.x = worldPos.x;
    item.y = worldPos.y;
    item.z = worldPos.z;
    item.vx = 0.85 + Math.random() * 0.7;
    item.vy = 1.2 + Math.random() * 0.45;
    item.vz = 0.9 + Math.random() * 0.75;
    item.avx = 5;
    item.avy = 3;
    item.avz = -4;
    item.age = 0;
    item.bounces = 0;
    item.fadeAge = 0;
    item.activeScale = 0.9;
    item.mesh.scale.setScalar(item.activeScale);
    item.mesh.position.set(item.x, item.y, item.z);
    item.mesh.visible = true;
  }

  function getNdcFromEvent(e) {
    const rect = domElement.getBoundingClientRect();
    ndc.x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    ndc.y = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    return ndc;
  }

  const tmpOrigin = new THREE.Vector3();
  const tmpTarget = new THREE.Vector3();
  const camRight = new THREE.Vector3();
  const camFwd = new THREE.Vector3();

  // 解析顶面投掷落点：优先取水面以上干沙洲交点，否则精确交于真实水位平面，避免果冻顶面视差偏移
  function resolveTopOrSideTarget(hits) {
    const tide = lagoon.getTideLevel();
    const first = hits[0];
    const normalY = first.face ? first.face.normal.y : 1;
    if (first.object === jelly.mesh && normalY < 0.48) {
      return tmpTarget.copy(first.point);
    }
    const terrainHit = hits.find((h) => h.object === lagoon.terrainMesh && h.point.y >= tide);
    if (terrainHit) {
      return tmpTarget.copy(terrainHit.point);
    }
    waterPlane.constant = -tide;
    if (raycaster.ray.intersectPlane(waterPlane, tmpTarget)) {
      tmpTarget.x = THREE.MathUtils.clamp(tmpTarget.x, -INNER_HALF + 0.15, INNER_HALF - 0.15);
      tmpTarget.z = THREE.MathUtils.clamp(tmpTarget.z, -INNER_HALF + 0.15, INNER_HALF - 0.15);
      return tmpTarget;
    }
    return tmpTarget.copy(first.point);
  }

  function throwAtNdc(nx, ny) {
    raycaster.setFromCamera({ x: nx, y: ny }, stage.camera);
    const hits = raycaster.intersectObjects([jelly.mesh, lagoon.terrainMesh], false);
    if (hits.length > 0) {
      resolveTopOrSideTarget(hits);
    } else {
      waterPlane.constant = -lagoon.getTideLevel();
      if (!raycaster.ray.intersectPlane(waterPlane, tmpTarget)) {
        tmpTarget.set(0.9, lagoon.getTideLevel(), 1.1);
      }
      tmpTarget.x = THREE.MathUtils.clamp(tmpTarget.x, -2.4, 2.4);
      tmpTarget.z = THREE.MathUtils.clamp(tmpTarget.z, -2.4, 2.4);
    }

    stage.camera.getWorldDirection(camFwd);
    camRight.crossVectors(camFwd, stage.camera.up).normalize();
    tmpOrigin
      .copy(stage.camera.position)
      .addScaledVector(camFwd, 1.4)
      .addScaledVector(camRight, (throwAlternator % 2 === 0 ? 1 : -1) * 0.45);
    tmpOrigin.y -= 0.45;

    const useCoconut = throwAlternator % 3 !== 2;
    throwAlternator += 1;
    spawnFlyingProjectile(tmpOrigin, tmpTarget, useCoconut);
  }

  function throwRandomFromView() {
    markInteracted();
    const spots = [
      [0.85, 1.35],
      [-0.65, 1.65],
      [1.75, 0.75],
      [1.82, -0.85],
      [-1.35, 1.45],
      [0.25, 1.82],
    ];
    const [tx, tz] = spots[Math.floor(Math.random() * spots.length)];
    tmpTarget.set(tx + (Math.random() - 0.5) * 0.4, lagoon.getTideLevel(), tz + (Math.random() - 0.5) * 0.4);
    stage.camera.getWorldDirection(camFwd);
    camRight.crossVectors(camFwd, stage.camera.up).normalize();
    tmpOrigin.copy(stage.camera.position).addScaledVector(camFwd, 1.4);
    tmpOrigin.y -= 0.4;
    const useCoconut = throwAlternator % 3 !== 2;
    throwAlternator += 1;
    spawnFlyingProjectile(tmpOrigin, tmpTarget, useCoconut);
  }

  // 独立维护活跃指针集合，避免依赖冒泡阶段的轨道相机捏合态
  const downPointers = new Set();
  let pointerMode = 'idle';
  let activePointerId = -1;
  let startX = 0;
  let startY = 0;
  let candidateProp = null;
  let lastStirX = 0;
  let lastStirZ = 0;
  let stirScoreAccum = 0;
  let stirSplashCooldown = 0;

  function beginDragJelly(clientX, clientY) {
    pointerMode = 'drag_jelly';
    startX = clientX;
    startY = clientY;
    stage.orbitCamera.setLocked(true);
  }

  function cancelActiveDrag() {
    if (pointerMode === 'drag_jelly') {
      jelly.releaseDrag();
    }
    if (pointerMode === 'stir_water') {
      callbacks.onWaterStir?.(0);
    }
    pointerMode = 'idle';
    activePointerId = -1;
    candidateProp = null;
    stage.orbitCamera.setLocked(false);
  }

  function handleWindowBlur() {
    downPointers.clear();
    cancelActiveDrag();
  }

  function handleVisibilityChange() {
    if (document.hidden) {
      handleWindowBlur();
    }
  }

  function onPointerDown(e) {
    downPointers.add(e.pointerId);
    // 多指触控立即中断单指拖拽并解锁相机执行双指缩放
    if (downPointers.size >= 2) {
      cancelActiveDrag();
      return;
    }

    if (e.button === 2 || (e.button === 0 && throwToggle)) {
      markInteracted();
      stage.orbitCamera.setLocked(true);
      getNdcFromEvent(e);
      throwAtNdc(ndc.x, ndc.y);
      pointerMode = 'throw_tap';
      activePointerId = e.pointerId;
      return;
    }

    if (e.button !== 0) return;

    getNdcFromEvent(e);
    raycaster.setFromCamera(ndc, stage.camera);

    // Tier 1：生态彩蛋碰撞代理
    const propTargets = [world.hitProxies.crab, world.hitProxies.lighthouse, ...world.hitProxies.palms];
    const propHits = raycaster.intersectObjects(propTargets, false);
    if (propHits.length > 0) {
      markInteracted();
      pointerMode = 'candidate_prop';
      activePointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      candidateProp = propHits[0].object.userData;
      stage.orbitCamera.setLocked(true);
      return;
    }

    // Tier 2 & Tier 3：顶面统一求交真实水位平面，消除按下与拖动基准面高度视差
    const bodyHits = raycaster.intersectObjects([jelly.mesh, lagoon.terrainMesh], false);
    if (bodyHits.length > 0) {
      markInteracted();
      activePointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      const hit = bodyHits[0];
      const worldNormalY = hit.face ? hit.face.normal.y : 1;
      const tide = lagoon.getTideLevel();

      if (worldNormalY >= 0.48) {
        const drySandHit = bodyHits.find((h) => h.object === lagoon.terrainMesh && h.point.y >= tide);
        if (!drySandHit) {
          waterPlane.constant = -tide;
          if (raycaster.ray.intersectPlane(waterPlane, tmpTarget)) {
            const wx = tmpTarget.x;
            const wz = tmpTarget.z;
            if (lagoon.isWaterAtXZ(wx, wz)) {
              pointerMode = 'stir_water';
              stage.orbitCamera.setLocked(true);
              lastStirX = wx;
              lastStirZ = wz;
              lagoon.injectRipple(wx, wz, 0.34, -0.09);
              lagoon.spawnSplash(wx, tide, wz, 6, 0.8);
              callbacks.onWaterStir?.(0.45);
              return;
            }
          }
        }
      }

      beginDragJelly(e.clientX, e.clientY);
      return;
    }

    // Tier 4：空白背景释放已有拖拽状态并放行轨道相机旋转
    cancelActiveDrag();
  }

  function onPointerMove(e) {
    if (downPointers.size >= 2) {
      cancelActiveDrag();
      return;
    }
    if (e.pointerId !== activePointerId) return;

    if (pointerMode === 'candidate_prop') {
      const dist = Math.hypot(e.clientX - startX, e.clientY - startY);
      if (dist >= 10) {
        candidateProp = null;
        beginDragJelly(startX, startY);
      }
      return;
    }

    if (pointerMode === 'drag_jelly') {
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      stage.camera.getWorldDirection(camFwd);
      camFwd.y = 0;
      if (camFwd.lengthSq() < 1e-4) camFwd.set(0, 0, -1);
      camFwd.normalize();
      camRight.crossVectors(camFwd, stage.camera.up).normalize();

      const normX = THREE.MathUtils.clamp(dx / 160, -1.25, 1.25);
      const normY = THREE.MathUtils.clamp(dy / 160, -1.25, 1.25);
      const tiltX = (camRight.x * normX - camFwd.x * normY * 0.45) * 0.68;
      const tiltZ = (camRight.z * normX - camFwd.z * normY * 0.45) * 0.68;
      const squashY = THREE.MathUtils.clamp(-normY * 0.24, -0.25, 0.14);
      jelly.setDragTarget(tiltX, tiltZ, squashY);
      return;
    }

    if (pointerMode === 'stir_water') {
      getNdcFromEvent(e);
      raycaster.setFromCamera(ndc, stage.camera);
      waterPlane.constant = -lagoon.getTideLevel();
      if (raycaster.ray.intersectPlane(waterPlane, tmpTarget)) {
        const wx = THREE.MathUtils.clamp(tmpTarget.x, -INNER_HALF + 0.1, INNER_HALF - 0.1);
        const wz = THREE.MathUtils.clamp(tmpTarget.z, -INNER_HALF + 0.1, INNER_HALF - 0.1);
        const stepDist = Math.hypot(wx - lastStirX, wz - lastStirZ);
        if (lagoon.isWaterAtXZ(wx, wz) && stepDist > 0.04) {
          const strength = -THREE.MathUtils.clamp(0.055 + stepDist * 0.22, 0.055, 0.15);
          lagoon.injectRipple(wx, wz, 0.32, strength);
          if (stirSplashCooldown <= 0 && stepDist > 0.12) {
            lagoon.spawnSplash(wx, lagoon.getTideLevel(), wz, 4, 0.72);
            stirSplashCooldown = 0.08;
          }
          jelly.addImpulse((wx - lastStirX) * 0.45, (wz - lastStirZ) * 0.45, 0);
          callbacks.onWaterStir?.(THREE.MathUtils.clamp(stepDist * 2.2, 0.15, 1.0));

          stirScoreAccum += stepDist * 14;
          if (stirScoreAccum >= 10) {
            addScore(Math.floor(stirScoreAccum), 'stirs');
            stirScoreAccum %= 10;
          }
          lastStirX = wx;
          lastStirZ = wz;
        }
      }
    }
  }

  function onPointerUp(e) {
    downPointers.delete(e.pointerId);
    if (e.pointerId !== activePointerId) return;

    if (pointerMode === 'candidate_prop' && candidateProp) {
      if (candidateProp.propType === 'crab') {
        world.pokeCrab();
        jelly.addImpulse(0, 0, -0.55);
        callbacks.onCrab?.();
        addScore(35, 'crabs');
      } else if (candidateProp.propType === 'lighthouse') {
        const on = world.toggleLighthouse();
        jelly.addImpulse(0.35, -0.35, -0.35);
        callbacks.onLighthouse?.(on);
        addScore(20, 'lighthouses');
      } else if (candidateProp.propType === 'palm') {
        const res = world.shakePalm(candidateProp.palmIndex);
        jelly.addImpulse(0.7, 0.65, -0.5);
        callbacks.onPalm?.(res.dropped);
        if (res.dropped && res.spawnPos) {
          spawnPalmDrop(res.spawnPos);
          addScore(30, 'palms');
        } else {
          addScore(10, 'palms');
        }
      }
    } else if (pointerMode === 'drag_jelly') {
      const energy = jelly.releaseDrag();
      if (energy > 0.12) {
        stage.orbitCamera.addShake(Math.min(0.08, energy * 0.055));
        callbacks.onWobble?.(energy);
        addScore(Math.max(12, Math.round(energy * 40)), 'wobbles');
      }
    } else if (pointerMode === 'stir_water') {
      callbacks.onWaterStir?.(0);
    }

    pointerMode = 'idle';
    activePointerId = -1;
    candidateProp = null;
    stage.orbitCamera.setLocked(false);
  }

  function onContextMenu(e) {
    e.preventDefault();
  }

  domElement.addEventListener('pointerdown', onPointerDown, { capture: true });
  domElement.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
  window.addEventListener('blur', handleWindowBlur);
  document.addEventListener('visibilitychange', handleVisibilityChange);

  function updateProjectiles(dt, jellyState) {
    floatingObstacles.length = 0;
    const tide = lagoon.getTideLevel();
    const halfW = JELLY_DIM.w * 0.5 + 0.04;
    const halfD = JELLY_DIM.d * 0.5 + 0.04;

    for (const item of pool) {
      if (item.state === 'idle') continue;
      item.age += dt;

      if (item.state === 'flying') {
        item.vy += GRAVITY * dt;
        item.x += item.vx * dt;
        item.y += item.vy * dt;
        item.z += item.vz * dt;
        item.rx += item.avx * dt;
        item.ry += item.avy * dt;
        item.rz += item.avz * dt;

        const inside = isInsideInner(item.x, item.z, 0.08);
        const bedH = getSeabedHeight(item.x, item.z);

        if (inside && lagoon.isWaterAtXZ(item.x, item.z) && item.y <= tide + 0.06 && item.vy < 0) {
          jelly.triggerImpact(item.x, Math.min(2.38, tide), item.z, 0.16, 0, 1, 0);
          lagoon.spawnPlungeFX(item.x, tide, item.z);
          stage.orbitCamera.addShake(0.032);
          callbacks.onPlop?.(Math.min(1, Math.abs(item.vy) / 9));
          addScore(25, 'plunges');
          item.y = tide - 0.02;
          item.vx *= 0.28;
          item.vy = Math.max(-1.6, item.vy * 0.22);
          item.vz *= 0.28;
          registerFloating(item);
        } else if (inside && item.y <= bedH + 0.09 && item.vy < 0) {
          jelly.triggerImpact(item.x, item.y, item.z, 0.22, 0, 1, 0);
          callbacks.onWobble?.(0.55);
          item.y = bedH + 0.09;
          item.vy = -item.vy * 0.48;
          item.vx = item.vx * 0.55 + 0.55;
          item.vz = item.vz * 0.55 + 0.55;
          item.bounces += 1;
          if (item.bounces >= 2 || Math.abs(item.vy) < 0.7) {
            item.state = 'fading';
            item.fadeAge = 0;
          }
        } else if (
          !inside
          && Math.abs(item.x) <= halfW
          && Math.abs(item.z) <= halfD
          && item.y > 0.08
          && item.y <= JELLY_DIM.h + 0.04
        ) {
          // 命中果冻四壁外侧：沿主轴外法线激发果冻侧壁局部凹陷波纹并弹性外弹
          const hitXAxis = Math.abs(item.x) >= Math.abs(item.z);
          const nx = hitXAxis ? Math.sign(item.x || 1) : 0;
          const nz = hitXAxis ? 0 : Math.sign(item.z || 1);
          jelly.triggerImpact(item.x, item.y, item.z, 0.24, nx, 0, nz);
          stage.orbitCamera.addShake(0.028);
          callbacks.onWobble?.(0.6);
          addScore(15, 'wobbles');
          item.vx = nx !== 0 ? nx * Math.max(1.8, Math.abs(item.vx) * 0.55) : item.vx * 0.5;
          item.vz = nz !== 0 ? nz * Math.max(1.8, Math.abs(item.vz) * 0.55) : item.vz * 0.5;
          item.vy = Math.max(1.4, Math.abs(item.vy) * 0.35);
          item.state = 'fading';
          item.fadeAge = 0;
        } else if (!inside && item.y <= 0.12) {
          item.state = 'fading';
          item.fadeAge = 0;
        } else if (item.age > 3.5) {
          item.state = 'idle';
          item.mesh.visible = false;
          continue;
        }
      } else if (item.state === 'floating') {
        const w = lagoon.sampleWave(item.x, item.z);
        const targetY = w.waterY - (item.isCoconut ? 0.015 : 0.03);
        const ay = 66 * (targetY - item.y) - 6.2 * item.vy;
        item.vy += ay * dt;
        item.y += item.vy * dt;

        item.vx += (-w.dhdx * 1.4 + jellyState.tiltX * 0.85 - item.vx * 2.4) * dt;
        item.vz += (-w.dhdz * 1.4 + jellyState.tiltZ * 0.85 - item.vz * 2.4) * dt;

        const nx = item.x + item.vx * dt;
        const nz = item.z + item.vz * dt;
        if (lagoon.isWaterAtXZ(nx, nz) && isInsideInner(nx, nz, 0.24)) {
          item.x = nx;
          item.z = nz;
        } else {
          item.vx = -item.vx * 0.65;
          item.vz = -item.vz * 0.65;
        }

        item.rx += item.vz * 1.6 * dt;
        item.rz -= item.vx * 1.6 * dt;
        item.ry += 0.32 * dt;

        floatingObstacles.push(item);
      } else if (item.state === 'fading') {
        item.fadeAge += dt;
        const p = item.fadeAge / 0.6;
        if (p >= 1) {
          item.state = 'idle';
          item.mesh.visible = false;
          continue;
        }
        item.y -= 0.25 * dt;
        item.mesh.scale.setScalar(item.activeScale * (1 - p));
      }

      item.mesh.position.set(item.x, item.y, item.z);
      item.mesh.rotation.set(item.rx, item.ry, item.rz);
    }
  }

  function reset() {
    downPointers.clear();
    cancelActiveDrag();
    floatingQueue.length = 0;
    floatingObstacles.length = 0;
    for (const item of pool) {
      item.state = 'idle';
      item.mesh.visible = false;
    }
    scoreState.total = 0;
    scoreState.stirs = 0;
    scoreState.wobbles = 0;
    scoreState.crabs = 0;
    scoreState.palms = 0;
    scoreState.plunges = 0;
    scoreState.lighthouses = 0;
    callbacks.onScoreChange?.(scoreState);
  }

  function update(dt, jellyState) {
    if (stirSplashCooldown > 0) {
      stirSplashCooldown = Math.max(0, stirSplashCooldown - dt);
    }
    updateProjectiles(dt, jellyState);
  }

  return {
    setThrowMode(flag) {
      throwToggle = Boolean(flag);
      domElement.style.cursor = throwToggle ? 'crosshair' : '';
    },
    getThrowMode: () => throwToggle,
    cancelActiveDrag,
    throwRandomFromView,
    getFloatingObstacles: () => floatingObstacles,
    getScoreState: () => scoreState,
    reset,
    update,
    dispose() {
      domElement.removeEventListener('pointerdown', onPointerDown, { capture: true });
      domElement.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      window.removeEventListener('blur', handleWindowBlur);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      stage.scene.remove(projGroup);
      for (const d of disposables) d.dispose();
    },
  };
}
