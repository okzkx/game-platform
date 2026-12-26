// L3 智能分区射线交互与抛物线浮力投掷池：严格隔离轨道相机、支持揉捏/划水/戳生态/抛椰子与 12 颗 FIFO 回收

import * as THREE from 'three';
import { getSeabedHeight, INNER_HALF, isInsideInner } from './lagoonWater.js';

const POOL_SIZE = 16;
const MAX_FLOATING = 12;
const GRAVITY = -14.5;

// 创建带椰子三孔特征的简易程序化贴图，提升近景质感
function createCoconutTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#734828';
  ctx.fillRect(0, 0, 128, 128);
  // 细微纤维条纹
  ctx.strokeStyle = 'rgba(72, 40, 18, 0.35)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 42; i++) {
    const x = (i / 42) * 128;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + Math.sin(i) * 4, 128);
    ctx.stroke();
  }
  // 椰子底部三孔特征
  ctx.fillStyle = '#3c2212';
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

  const cocoGeo = new THREE.SphereGeometry(0.115, 14, 10);
  cocoGeo.scale(1.0, 1.12, 1.0);
  const pebbleGeo = new THREE.IcosahedronGeometry(0.092, 2);
  pebbleGeo.scale(1.18, 0.66, 1.0);
  disposables.push(cocoGeo, pebbleGeo);

  const cocoMat = new THREE.MeshStandardMaterial({
    map: cocoTex,
    roughness: 0.72,
    metalness: 0.02,
  });
  jelly.applyDeform(cocoMat, { cacheKey: 'gp-proj-coco-v1' });
  disposables.push(cocoMat);

  const pebbleColors = ['#ff8fa3', '#7fd6ff', '#ffd36b', '#b49cff', '#8de6b2', '#ffb07c'];
  const pebbleMats = pebbleColors.map((hex, i) => {
    const m = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.36, metalness: 0.04 });
    jelly.applyDeform(m, { cacheKey: `gp-proj-pebble-${i}` });
    disposables.push(m);
    return m;
  });

  // 预分配 16 槽投掷物（半数椰子、半数彩色鹅卵石），运行期零几何/材质分配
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

  // 从对象池借用一枚空闲投掷物，若全满则优先回收最旧漂浮物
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

    // 严格遵守水中最多保留 12 颗浮力物，超限时队首最旧一颗淡出回收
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
    item.mesh.scale.setScalar(item.baseScale);
    item.mesh.position.set(item.x, item.y, item.z);
    item.mesh.visible = true;
  }

  function spawnPalmDrop(worldPos) {
    const item = acquireProjectile(true);
    item.state = 'flying';
    item.x = worldPos.x;
    item.y = worldPos.y;
    item.z = worldPos.z;
    // 朝向东南侧 L 型泻湖方向轻抛，便于滚落入水溅水花
    item.vx = 0.85 + Math.random() * 0.7;
    item.vy = 1.2 + Math.random() * 0.45;
    item.vz = 0.9 + Math.random() * 0.75;
    item.avx = 5;
    item.avy = 3;
    item.avz = -4;
    item.age = 0;
    item.bounces = 0;
    item.fadeAge = 0;
    item.mesh.scale.setScalar(0.9);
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

  function throwAtNdc(nx, ny) {
    raycaster.setFromCamera({ x: nx, y: ny }, stage.camera);
    const hits = raycaster.intersectObjects([jelly.mesh, lagoon.terrainMesh], false);
    if (hits.length > 0) {
      tmpTarget.copy(hits[0].point);
    } else {
      waterPlane.constant = -lagoon.getTideLevel();
      if (!raycaster.ray.intersectPlane(waterPlane, tmpTarget)) {
        tmpTarget.set(0.9, lagoon.getTideLevel(), 1.1);
      }
      tmpTarget.x = THREE.MathUtils.clamp(tmpTarget.x, -2.4, 2.4);
      tmpTarget.z = THREE.MathUtils.clamp(tmpTarget.z, -2.4, 2.4);
    }

    // 从镜头下方偏侧抛出，形成舒适自然的抛物线弧度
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
    // 默认投向 L 型泻湖前方或右侧开阔水面，保证必溅漂亮水花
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

  // 四级智能分区指针交互状态机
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

  function onPointerDown(e) {
    if (stage.orbitCamera.isPinching()) {
      cancelActiveDrag();
      return;
    }

    // 右键或开启投掷模式时执行抛物线投掷，不抢占轨道相机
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

    // Tier 1：命中螃蟹、灯塔、棕榈树碰撞代理（短按触发彩蛋，拖远转揉捏果冻）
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

    // Tier 2 & Tier 3：命中果冻外壳或岛屿沙洲
    const bodyHits = raycaster.intersectObjects([jelly.mesh, lagoon.terrainMesh], false);
    if (bodyHits.length > 0) {
      markInteracted();
      activePointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      const hit = bodyHits[0];
      const worldNormalY = hit.face ? hit.face.normal.y : 1;

      // 顶面命中且位于 L 型泻湖水域 → 划水搅波；侧壁或陆地沙洲 → 拽果冻揉捏
      if (worldNormalY >= 0.48 && lagoon.isWaterAtXZ(hit.point.x, hit.point.z)) {
        pointerMode = 'stir_water';
        stage.orbitCamera.setLocked(true);
        lastStirX = hit.point.x;
        lastStirZ = hit.point.z;
        lagoon.injectRipple(hit.point.x, hit.point.z, 0.34, -0.09);
        lagoon.spawnSplash(hit.point.x, lagoon.getTideLevel(), hit.point.z, 6, 0.8);
        callbacks.onWaterStir?.(0.45);
        return;
      }

      beginDragJelly(e.clientX, e.clientY);
      return;
    }

    // Tier 4：空白背景放行给轨道相机自由 360° 旋转
    stage.orbitCamera.setLocked(false);
    pointerMode = 'idle';
  }

  function onPointerMove(e) {
    if (stage.orbitCamera.isPinching()) {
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
          // 划水轻微带动果冻微颤，增强手感联动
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

  function onPointerUp(e) {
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

  // capture 阶段优先拦截射线命中，先锁轨道相机再放行事件冒泡，彻底杜绝抢焦点
  domElement.addEventListener('pointerdown', onPointerDown, { capture: true });
  domElement.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);

  function updateProjectiles(dt, jellyState) {
    floatingObstacles.length = 0;
    const tide = lagoon.getTideLevel();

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

        // 穿过果冻顶面落入泻湖水域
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
          // 砸中果冻沙洲或岛屿表面：触发局部弹性凹陷波纹并弹跳
          jelly.triggerImpact(item.x, item.y, item.z, 0.22, 0, 1, 0);
          callbacks.onWobble?.(0.55);
          item.y = bedH + 0.09;
          item.vy = -item.vy * 0.48;
          // 给一个轻微朝泻湖方向滚落的趋势
          item.vx = item.vx * 0.55 + 0.55;
          item.vz = item.vz * 0.55 + 0.55;
          item.bounces += 1;
          if (item.bounces >= 2 || Math.abs(item.vy) < 0.7) {
            item.state = 'fading';
            item.fadeAge = 0;
          }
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
        const targetY = w.waterY - (item.isCoconut ? 0.02 : 0.035);
        const ay = 66 * (targetY - item.y) - 6.2 * item.vy;
        item.vy += ay * dt;
        item.y += item.vy * dt;

        // 随水波斜率与果冻晃动惯性轻柔漂流
        item.vx += (-w.dhdx * 1.4 + jellyState.tiltX * 0.85 - item.vx * 2.4) * dt;
        item.vz += (-w.dhdz * 1.4 + jellyState.tiltZ * 0.85 - item.vz * 2.4) * dt;

        const nx = item.x + item.vx * dt;
        const nz = item.z + item.vz * dt;
        if (lagoon.isWaterAtXZ(nx, nz) && isInsideInner(nx, nz, 0.24)) {
          item.x = nx;
          item.z = nz;
        } else {
          // 岸边与果冻内壁柔和反弹，不穿模上岸
          item.vx = -item.vx * 0.65;
          item.vz = -item.vz * 0.65;
        }

        // 漂浮姿态随波轻晃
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
        item.mesh.scale.setScalar(item.baseScale * (1 - p));
      }

      item.mesh.position.set(item.x, item.y, item.z);
      item.mesh.rotation.set(item.rx, item.ry, item.rz);
    }
  }

  function reset() {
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
      domElement.style.cursor = throwToggle ? 'crosshair' : 'grab';
    },
    getThrowMode: () => throwToggle,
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
      stage.scene.remove(projGroup);
      for (const d of disposables) d.dispose();
    },
  };
}
