// L2 潮间带八物种博物微缩生态层：合批与实例化 7 类低饱和软体生物（小蟹/海星/海葵/卷螺/贻贝/玻璃虾/Boids 小鱼）+ 海盗船统一形变射线拾取、自动潮汐响应、双击软弹与随机生态

import * as THREE from 'three';
import { SPECIES_BY_ID } from './lightingState.js';
import { SLICE_HALF, clamp, createRng, lerp, mergeColorGeometries, sdSlice2D } from './mathNoise.js';
import { TIDEPOOLS, evalBaseTerrainY, evalLocalRestWaterY } from './terrainStrata.js';

/** 构造圆润五角海星程序化网格 */
function createStarfishGeometry() {
  const geo = new THREE.SphereGeometry(0.068, 25, 10);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ang = Math.atan2(z, x);
    const r = Math.hypot(x, z);
    const star = 0.56 + 0.44 * Math.pow(0.5 + 0.5 * Math.cos(ang * 5), 1.45);
    const flatY = y > 0 ? y * 0.28 * (0.65 + 0.45 * (1 - r / 0.07)) : y * 0.08;
    pos.setXYZ(i, x * star, flatY, z * star);
  }
  geo.computeVertexNormals();
  return geo;
}

/** 构造纺锤形微缩雕塑小鱼躯干几何 */
function createMinnowGeometry() {
  const geo = new THREE.SphereGeometry(0.024, 12, 8);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i += 1) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    z *= 2.35;
    x *= 0.52;
    y *= 0.85;
    if (z < -0.015) {
      const t = clamp((-z - 0.015) / 0.042, 0, 1);
      x *= lerp(1.0, 0.22, t);
      y *= lerp(1.0, 0.35, t);
    }
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

export function createEcosystem({ jellySpring, islandProps }) {
  const group = new THREE.Group();
  group.name = 'TidepoolEcosystemGroup';

  const disposables = [];
  const trackGeo = (g) => {
    disposables.push(g);
    return g;
  };
  const trackMat = (m) => {
    disposables.push(m);
    return m;
  };
  const trackInst = (im) => {
    disposables.push(im);
    return im;
  };

  const speciesGroups = {
    crab: new THREE.Group(),
    starfish: new THREE.Group(),
    anemone: new THREE.Group(),
    snail: new THREE.Group(),
    mussel: new THREE.Group(),
    shrimp: new THREE.Group(),
    fish: new THREE.Group(),
  };
  for (const [k, g] of Object.entries(speciesGroups)) {
    g.name = `Species_${k}`;
    group.add(g);
  }

  const pickTargets = [];
  const squishWaves = [];
  const _dummy = new THREE.Object3D();
  const _m4 = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _eul = new THREE.Euler();
  const _vPos = new THREE.Vector3();
  const _vSc = new THREE.Vector3();

  /** 注入由指定落点向外扩散的软体双击压扁回弹波 */
  function triggerGlobalSquish(x = 0, z = 0) {
    squishWaves.push({ x, z, age: 0 });
    if (squishWaves.length > 4) squishWaves.shift();
    islandProps?.triggerBoatSquish?.();
  }

  function evalSquishAt(x, z, localBounce) {
    let total = localBounce;
    for (let i = 0; i < squishWaves.length; i += 1) {
      const w = squishWaves[i];
      const delay = Math.hypot(x - w.x, z - w.z) * 0.075;
      const t = w.age - delay;
      if (t > 0 && t < 1.1) {
        total += Math.sin(t * 16.0) * Math.exp(-t * 4.2) * 0.26;
      }
    }
    return total;
  }

  // =========================================================================
  // 1. 潮汐小蟹 ×3（躯干、双眼与 6 条步足合并为 1 顶点色网格 + 2 只活动小螯）
  // =========================================================================
  const crabMat = trackMat(
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.44, envMapIntensity: 0.65 }),
  );
  jellySpring.injectMaterial(crabMat, { cacheTag: 'gp-eco-crab-v2' });

  const crabParts = [];
  const cShellSrc = new THREE.SphereGeometry(0.044, 12, 9);
  cShellSrc.scale(1.22, 0.56, 0.92);
  crabParts.push({ geometry: cShellSrc, color: '#e39a7e' });
  const cEyeSrc = new THREE.SphereGeometry(0.0068, 6, 5);
  const cLegSrc = new THREE.CylinderGeometry(0.0042, 0.003, 0.042, 5);
  for (let s = -1; s <= 1; s += 2) {
    crabParts.push({
      geometry: cEyeSrc,
      color: '#3b2b27',
      matrix: new THREE.Matrix4().makeTranslation(s * 0.019, 0.025, 0.028),
    });
    for (let l = 0; l < 3; l += 1) {
      _dummy.position.set(s * 0.048, -0.006, -0.016 + l * 0.016);
      _dummy.rotation.set(0, 0, s * 1.05);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      crabParts.push({ geometry: cLegSrc, color: '#e39a7e', matrix: _dummy.matrix.clone() });
    }
  }
  const crabMergedBodyGeo = trackGeo(mergeColorGeometries(crabParts));
  cShellSrc.dispose();
  cEyeSrc.dispose();
  cLegSrc.dispose();

  const crabClawSrc = new THREE.SphereGeometry(0.017, 7, 6);
  crabClawSrc.scale(1.3, 0.85, 0.85);
  const crabClawGeo = trackGeo(mergeColorGeometries([{ geometry: crabClawSrc, color: '#e39a7e' }]));
  crabClawSrc.dispose();

  const crabAnchors = [
    { x: 0.58, z: 0.72 },
    { x: 1.05, z: 1.56 },
    { x: 0.16, z: -1.18 },
    { x: 0.92, z: 0.35 },
    { x: 1.42, z: 1.78 },
  ];
  const crabs = [];
  for (let i = 0; i < 3; i += 1) {
    const root = new THREE.Group();
    const body = new THREE.Mesh(crabMergedBodyGeo, crabMat);
    body.castShadow = true;
    body.customDepthMaterial = jellySpring.sharedDepthMaterial;
    const clawL = new THREE.Mesh(crabClawGeo, crabMat);
    clawL.position.set(-0.046, 0.004, 0.042);
    const clawR = new THREE.Mesh(crabClawGeo, crabMat);
    clawR.position.set(0.046, 0.004, 0.042);
    root.add(body, clawL, clawR);
    speciesGroups.crab.add(root);

    const cRec = {
      root,
      clawL,
      clawR,
      homeX: crabAnchors[i].x,
      homeZ: crabAnchors[i].z,
      x: crabAnchors[i].x,
      z: crabAnchors[i].z,
      phase: i * 2.1,
      dir: i % 2 === 0 ? 1 : -1,
      tuck: 0,
      popBounce: 0,
      worldPos: new THREE.Vector3(),
    };
    crabs.push(cRec);
    pickTargets.push({
      id: 'crab',
      hitRadius: 0.25,
      isVisible: () => speciesGroups.crab.visible,
      getWorldPos: () => cRec.worldPos,
      onPick: () => { cRec.popBounce = 0.55; cRec.tuck = 1.0; },
    });
  }

  // =========================================================================
  // 2. 潮池海星 ×4（单 InstancedMesh 1 DrawCall，潮池与浅滩慢爬呼吸）
  // =========================================================================
  const starGeo = trackGeo(createStarfishGeometry());
  const starMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.48, envMapIntensity: 0.6 }),
  );
  jellySpring.injectMaterial(starMat, { cacheTag: 'gp-eco-star-inst-v1' });
  const starAnchors = [
    { x: TIDEPOOLS[0].x - 0.10, z: TIDEPOOLS[0].z + 0.06, sc: 1.0 },
    { x: TIDEPOOLS[1].x + 0.06, z: TIDEPOOLS[1].z - 0.05, sc: 0.92 },
    { x: -0.32, z: 1.48, sc: 1.06 },
    { x: -0.82, z: -0.58, sc: 0.95 },
    { x: -0.18, z: 0.85, sc: 0.98 },
    { x: TIDEPOOLS[0].x + 0.08, z: TIDEPOOLS[0].z + 0.12, sc: 0.94 },
  ];
  const starInst = trackInst(new THREE.InstancedMesh(starGeo, starMat, 4));
  starInst.castShadow = true;
  starInst.receiveShadow = true;
  starInst.customDepthMaterial = jellySpring.sharedDepthMaterial;
  starInst.frustumCulled = false;
  const _col = new THREE.Color();
  const starfishes = [];
  for (let i = 0; i < 4; i += 1) {
    starInst.setColorAt(i, _col.set(i % 2 === 0 ? '#d98c8a' : '#df9d8f'));
    const rec = {
      idx: i,
      baseX: starAnchors[i].x,
      baseZ: starAnchors[i].z,
      baseScale: starAnchors[i].sc,
      phase: i * 1.7,
      popBounce: 0,
      worldPos: new THREE.Vector3(),
    };
    starfishes.push(rec);
    pickTargets.push({
      id: 'starfish',
      hitRadius: 0.24,
      isVisible: () => speciesGroups.starfish.visible,
      getWorldPos: () => rec.worldPos,
      onPick: () => { rec.popBounce = 0.55; },
    });
  }
  if (starInst.instanceColor) starInst.instanceColor.needsUpdate = true;
  speciesGroups.starfish.add(starInst);

  // =========================================================================
  // 3. 紫丁香海葵 ×4（4 基盘 + 64 根触手合批为仅 2 个 InstancedMesh，共 2 DrawCalls）
  // =========================================================================
  const anemoneBaseMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#9c82ad', roughness: 0.46, envMapIntensity: 0.65 }),
  );
  const anemoneTipMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#c4acd4', roughness: 0.42, envMapIntensity: 0.7 }),
  );
  jellySpring.injectMaterial(anemoneBaseMat, { cacheTag: 'gp-eco-anem-base-v1' });
  jellySpring.injectMaterial(anemoneTipMat, { cacheTag: 'gp-eco-anem-tip-v1' });

  const anemBaseGeo = trackGeo(new THREE.CylinderGeometry(0.030, 0.036, 0.028, 10));
  const anemTentGeo = trackGeo(new THREE.ConeGeometry(0.0052, 0.048, 5));
  anemTentGeo.translate(0, 0.024, 0);

  const TENT_PER_ANEM = 16;
  const anemBaseInst = trackInst(new THREE.InstancedMesh(anemBaseGeo, anemoneBaseMat, 4));
  anemBaseInst.frustumCulled = false;
  const anemTentInst = trackInst(new THREE.InstancedMesh(anemTentGeo, anemoneTipMat, 4 * TENT_PER_ANEM));
  anemTentInst.frustumCulled = false;
  speciesGroups.anemone.add(anemBaseInst, anemTentInst);

  const anemAnchors = [
    { x: TIDEPOOLS[0].x + 0.16, z: TIDEPOOLS[0].z - 0.12 },
    { x: TIDEPOOLS[1].x - 0.12, z: TIDEPOOLS[1].z + 0.10 },
    { x: -0.22, z: 2.08 },
    { x: -0.96, z: -0.18 },
    { x: -0.68, z: 1.42 },
  ];
  const anemones = [];
  for (let i = 0; i < 4; i += 1) {
    const tentacles = [];
    for (let t = 0; t < TENT_PER_ANEM; t += 1) {
      const ring = t < 6 ? 0.012 : 0.024;
      const ang = (t / (t < 6 ? 6 : 10)) * Math.PI * 2 + (t >= 6 ? 0.3 : 0);
      tentacles.push({
        slot: i * TENT_PER_ANEM + t,
        ring,
        ang,
        tilt: t < 6 ? 0.28 : 0.56,
        phase: t * 0.7 + i,
      });
    }
    const rec = {
      idx: i,
      tentacles,
      x: anemAnchors[i].x,
      z: anemAnchors[i].z,
      openFactor: 1,
      popBounce: 0,
      worldPos: new THREE.Vector3(),
    };
    anemones.push(rec);
    pickTargets.push({
      id: 'anemone',
      hitRadius: 0.23,
      isVisible: () => speciesGroups.anemone.visible,
      getWorldPos: () => rec.worldPos,
      onPick: () => { rec.popBounce = 0.55; },
    });
  }

  // =========================================================================
  // 4. 滨海卷螺 ×4（4 段螺壳与软足合并为单一顶点色几何 + 1 InstancedMesh）
  // =========================================================================
  const snailMat = trackMat(
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, envMapIntensity: 0.6 }),
  );
  jellySpring.injectMaterial(snailMat, { cacheTag: 'gp-eco-snail-v2' });
  const snFootSrc = new THREE.CapsuleGeometry(0.010, 0.036, 4, 7);
  snFootSrc.rotateX(Math.PI / 2);
  const snW1Src = new THREE.SphereGeometry(0.022, 9, 8);
  const snW2Src = new THREE.SphereGeometry(0.014, 8, 7);
  const snTipSrc = new THREE.ConeGeometry(0.009, 0.018, 7);
  _dummy.position.set(0.020, 0.034, -0.016);
  _dummy.rotation.set(0, 0, -0.9);
  _dummy.scale.set(1, 1, 1);
  _dummy.updateMatrix();
  const snailGeo = trackGeo(
    mergeColorGeometries([
      { geometry: snFootSrc, color: '#b5a28c', matrix: new THREE.Matrix4().makeTranslation(0, 0.010, 0) },
      { geometry: snW1Src, color: '#c9a983', matrix: new THREE.Matrix4().makeTranslation(0, 0.024, -0.004) },
      { geometry: snW2Src, color: '#c9a983', matrix: new THREE.Matrix4().makeTranslation(0.012, 0.030, -0.012) },
      { geometry: snTipSrc, color: '#be9a74', matrix: _dummy.matrix.clone() },
    ]),
  );
  snFootSrc.dispose();
  snW1Src.dispose();
  snW2Src.dispose();
  snTipSrc.dispose();

  const snailInst = trackInst(new THREE.InstancedMesh(snailGeo, snailMat, 4));
  snailInst.frustumCulled = false;
  speciesGroups.snail.add(snailInst);

  const snailAnchors = [
    { x: 1.98, z: 0.58 },
    { x: 1.25, z: 1.38 },
    { x: 0.78, z: 2.08 },
    { x: 0.36, z: -0.78 },
    { x: 1.84, z: 1.32 },
  ];
  const snails = [];
  for (let i = 0; i < 4; i += 1) {
    const rec = {
      idx: i,
      homeX: snailAnchors[i].x,
      homeZ: snailAnchors[i].z,
      phase: i * 1.9,
      popBounce: 0,
      worldPos: new THREE.Vector3(),
    };
    snails.push(rec);
    pickTargets.push({
      id: 'snail',
      hitRadius: 0.22,
      isVisible: () => speciesGroups.snail.visible,
      getWorldPos: () => rec.worldPos,
      onPick: () => { rec.popBounce = 0.55; },
    });
  }

  // =========================================================================
  // 5. 蓝灰贻贝簇 ×3（每簇 7 只，共 42 片贝壳 + 21 块贝肉合批为 2 个 InstancedMesh）
  // =========================================================================
  const musselShellMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#4d6178',
      roughness: 0.30,
      metalness: 0.15,
      envMapIntensity: 0.85,
    }),
  );
  const musselInnerMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#d8ccb8', roughness: 0.45 }),
  );
  jellySpring.injectMaterial(musselShellMat, { cacheTag: 'gp-eco-mussel-v1' });
  jellySpring.injectMaterial(musselInnerMat, { cacheTag: 'gp-eco-mussel-in-v1' });

  const valveGeo = trackGeo(new THREE.SphereGeometry(0.019, 8, 6));
  valveGeo.scale(0.62, 0.32, 1.38);
  valveGeo.translate(0, 0, 0.016);

  const MUSSELS_PER_CLUSTER = 7;
  const musselValveInst = trackInst(
    new THREE.InstancedMesh(valveGeo, musselShellMat, 3 * MUSSELS_PER_CLUSTER * 2),
  );
  musselValveInst.frustumCulled = false;
  const musselMeatInst = trackInst(
    new THREE.InstancedMesh(valveGeo, musselInnerMat, 3 * MUSSELS_PER_CLUSTER),
  );
  musselMeatInst.frustumCulled = false;
  speciesGroups.mussel.add(musselValveInst, musselMeatInst);

  const musselAnchors = [
    { x: 0.24, z: -1.78 },
    { x: 1.24, z: 0.78 },
    { x: -0.02, z: 1.72 },
    { x: 0.84, z: -0.08 },
  ];
  const musselClusters = [];
  for (let c = 0; c < 3; c += 1) {
    const r = createRng(7851 + c * 31);
    const items = [];
    for (let k = 0; k < MUSSELS_PER_CLUSTER; k += 1) {
      const ang = (k / MUSSELS_PER_CLUSTER) * Math.PI * 2 + r() * 0.4;
      const dist = k === 0 ? 0 : 0.028 + r() * 0.032;
      items.push({
        baseIndex: c * MUSSELS_PER_CLUSTER + k,
        ox: Math.cos(ang) * dist,
        oz: Math.sin(ang) * dist,
        rx: -0.22 - r() * 0.25,
        ry: ang,
        rz: (r() - 0.5) * 0.3,
        phase: k * 0.9,
      });
    }
    const rec = {
      items,
      x: musselAnchors[c].x,
      z: musselAnchors[c].z,
      openAng: 0,
      popBounce: 0,
      worldPos: new THREE.Vector3(),
    };
    musselClusters.push(rec);
    pickTargets.push({
      id: 'mussel',
      hitRadius: 0.24,
      isVisible: () => speciesGroups.mussel.visible,
      getWorldPos: () => rec.worldPos,
      onPick: () => { rec.popBounce = 0.5; },
    });
  }

  // =========================================================================
  // 6. 晶透玻璃虾 ×4（4 段躯干与长须合并为单一几何 + 1 InstancedMesh）
  // =========================================================================
  const shrimpMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#f0b48e',
      roughness: 0.36,
      transparent: true,
      opacity: 0.76,
      envMapIntensity: 0.72,
    }),
  );
  jellySpring.injectMaterial(shrimpMat, { cacheTag: 'gp-eco-shrimp-v1' });

  const shSegSrc = new THREE.CapsuleGeometry(0.009, 0.028, 4, 7);
  shSegSrc.rotateX(Math.PI / 2);
  const shAntSrc = new THREE.CylinderGeometry(0.0012, 0.0012, 0.048, 4);
  shAntSrc.rotateX(Math.PI / 2);
  const shParts = [];
  shParts.push({ geometry: shSegSrc, matrix: new THREE.Matrix4().makeTranslation(0, 0.004, 0.010) });
  _dummy.position.set(0, -0.002, -0.014);
  _dummy.rotation.set(0.35, 0, 0);
  _dummy.scale.set(0.82, 0.82, 0.9);
  _dummy.updateMatrix();
  shParts.push({ geometry: shSegSrc, matrix: _dummy.matrix.clone() });
  _dummy.position.set(-0.009, 0.005, 0.038);
  _dummy.rotation.set(0, -0.28, 0);
  _dummy.scale.set(1, 1, 1);
  _dummy.updateMatrix();
  shParts.push({ geometry: shAntSrc, matrix: _dummy.matrix.clone() });
  _dummy.position.set(0.009, 0.005, 0.038);
  _dummy.rotation.set(0, 0.28, 0);
  _dummy.updateMatrix();
  shParts.push({ geometry: shAntSrc, matrix: _dummy.matrix.clone() });
  const shrimpGeo = trackGeo(mergeColorGeometries(shParts));
  shSegSrc.dispose();
  shAntSrc.dispose();

  const shrimpInst = trackInst(new THREE.InstancedMesh(shrimpGeo, shrimpMat, 4));
  shrimpInst.frustumCulled = false;
  speciesGroups.shrimp.add(shrimpInst);

  const shrimpSeeds = [
    { x: -1.42, z: -0.52 },
    { x: -0.82, z: 1.88 },
    { x: -2.02, z: 0.42 },
    { x: -0.52, z: 0.34 },
  ];
  const shrimps = [];
  for (let i = 0; i < shrimpSeeds.length; i += 1) {
    const sh = shrimpSeeds[i];
    const rec = {
      idx: i,
      homeX: sh.x,
      homeZ: sh.z,
      x: sh.x,
      z: sh.z,
      vx: 0,
      vz: 0,
      yaw: i * 1.4,
      dartCooldown: 0,
      popBounce: 0,
      worldPos: new THREE.Vector3(),
    };
    shrimps.push(rec);
    pickTargets.push({
      id: 'shrimp',
      hitRadius: 0.23,
      isVisible: () => speciesGroups.shrimp.visible,
      getWorldPos: () => rec.worldPos,
      onPick: () => { rec.popBounce = 0.55; rec.dartCooldown = 0.01; },
    });
  }

  // =========================================================================
  // 7. 礁湖银羽雕塑小鱼群 ×10（躯干与摆尾各 1 个 InstancedMesh，共仅 2 DrawCalls）
  // =========================================================================
  const fishBodyGeo = trackGeo(createMinnowGeometry());
  const fishTailGeo = trackGeo(new THREE.ConeGeometry(0.018, 0.032, 4));
  fishTailGeo.rotateX(Math.PI / 2);
  fishTailGeo.scale(0.32, 1.0, 1.0);
  fishTailGeo.translate(0, 0, -0.016);

  const fishMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      roughness: 0.34,
      metalness: 0.03,
      clearcoat: 0.34,
      clearcoatRoughness: 0.34,
      envMapIntensity: 0.82,
    }),
  );
  jellySpring.injectMaterial(fishMat, { cacheTag: 'gp-eco-fish-inst-v1' });

  const FISH_COUNT = 10;
  const fishBodyInst = trackInst(new THREE.InstancedMesh(fishBodyGeo, fishMat, FISH_COUNT));
  fishBodyInst.castShadow = true;
  fishBodyInst.customDepthMaterial = jellySpring.sharedDepthMaterial;
  fishBodyInst.frustumCulled = false;
  const fishTailInst = trackInst(new THREE.InstancedMesh(fishTailGeo, fishMat, FISH_COUNT));
  fishTailInst.frustumCulled = false;
  speciesGroups.fish.add(fishBodyInst, fishTailInst);

  const fishes = [];
  const randFish = createRng(7891);
  for (let i = 0; i < FISH_COUNT; i += 1) {
    _col.set(i % 3 === 0 ? '#e08a6a' : '#9fb6c6');
    fishBodyInst.setColorAt(i, _col);
    fishTailInst.setColorAt(i, _col);
    const a = randFish() * Math.PI * 2;
    const fx = -1.65 + (randFish() - 0.5) * 1.4;
    const fz = 0.65 + (randFish() - 0.5) * 1.6;
    const rec = {
      idx: i,
      x: fx,
      y: 0.78 + randFish() * 0.16,
      z: fz,
      vx: Math.cos(a) * 0.35,
      vz: Math.sin(a) * 0.35,
      phase: randFish() * Math.PI * 2,
      baseScale: 0.88 + randFish() * 0.24,
      popBounce: 0,
      worldPos: new THREE.Vector3(fx, 0.82, fz),
    };
    fishes.push(rec);
    pickTargets.push({
      id: 'fish',
      hitRadius: 0.24,
      isVisible: () => speciesGroups.fish.visible,
      getWorldPos: () => rec.worldPos,
      onPick: () => { rec.popBounce = 0.55; },
    });
  }
  if (fishBodyInst.instanceColor) fishBodyInst.instanceColor.needsUpdate = true;
  if (fishTailInst.instanceColor) fishTailInst.instanceColor.needsUpdate = true;

  // 将 #8 迷你海盗船纳入统一射线点选表
  pickTargets.push({
    id: 'boat',
    hitRadius: 0.42,
    isVisible: () => Boolean(islandProps?.getBoatInfo?.()?.visible),
    getWorldPos: () => islandProps.getBoatInfo().worldPos,
    onPick: () => { islandProps?.triggerBoatSquish?.(); },
  });

  // =========================================================================
  // 射线点击拾取（对目标中心实时施加果冻形变，摇晃期依然精准命中）
  // =========================================================================
  const _defWp = new THREE.Vector3();

  function pickSpecies(ray) {
    let bestTarget = null;
    let bestDist = Infinity;

    for (let i = 0; i < pickTargets.length; i += 1) {
      const t = pickTargets[i];
      if (!t.isVisible()) continue;
      const wp = t.getWorldPos();
      jellySpring.deformPointCPU(wp, _defWp);
      const distToRay = ray.distanceSqToPoint(_defWp);
      const r2 = t.hitRadius * t.hitRadius;
      if (distToRay <= r2) {
        const camDist = ray.origin.distanceToSquared(_defWp);
        if (camDist < bestDist) {
          bestDist = camDist;
          bestTarget = t;
        }
      }
    }

    if (!bestTarget) return null;
    bestTarget.onPick?.();
    const meta = SPECIES_BY_ID[bestTarget.id];
    return {
      ...meta,
      worldPos: bestTarget.getWorldPos().clone(),
    };
  }

  /** 随机生态重排：在各自合法生境候选点位与尺度间确定性洗牌 */
  function randomize(seed) {
    const r = createRng(seed);
    const pickShuffled = (pool, n) => {
      const copy = pool.slice();
      for (let i = copy.length - 1; i > 0; i -= 1) {
        const j = Math.floor(r() * (i + 1));
        const tmp = copy[i];
        copy[i] = copy[j];
        copy[j] = tmp;
      }
      return copy.slice(0, n);
    };

    const nextCrabs = pickShuffled(crabAnchors, crabs.length);
    for (let i = 0; i < crabs.length; i += 1) {
      crabs[i].homeX = nextCrabs[i].x + (r() - 0.5) * 0.14;
      crabs[i].homeZ = nextCrabs[i].z + (r() - 0.5) * 0.14;
      crabs[i].phase = r() * Math.PI * 2;
      crabs[i].dir = r() > 0.5 ? 1 : -1;
    }

    const nextStars = pickShuffled(starAnchors, starfishes.length);
    for (let i = 0; i < starfishes.length; i += 1) {
      starfishes[i].baseX = nextStars[i].x + (r() - 0.5) * 0.10;
      starfishes[i].baseZ = nextStars[i].z + (r() - 0.5) * 0.10;
      starfishes[i].baseScale = 0.88 + r() * 0.24;
      starfishes[i].phase = r() * Math.PI * 2;
    }

    const nextAnem = pickShuffled(anemAnchors, anemones.length);
    for (let i = 0; i < anemones.length; i += 1) {
      anemones[i].x = nextAnem[i].x + (r() - 0.5) * 0.08;
      anemones[i].z = nextAnem[i].z + (r() - 0.5) * 0.08;
    }

    const nextSnails = pickShuffled(snailAnchors, snails.length);
    for (let i = 0; i < snails.length; i += 1) {
      snails[i].homeX = nextSnails[i].x + (r() - 0.5) * 0.12;
      snails[i].homeZ = nextSnails[i].z + (r() - 0.5) * 0.12;
      snails[i].phase = r() * Math.PI * 2;
    }

    const nextMussels = pickShuffled(musselAnchors, musselClusters.length);
    for (let i = 0; i < musselClusters.length; i += 1) {
      musselClusters[i].x = nextMussels[i].x;
      musselClusters[i].z = nextMussels[i].z;
    }

    for (let i = 0; i < shrimps.length; i += 1) {
      shrimps[i].yaw = r() * Math.PI * 2;
      shrimps[i].x = shrimps[i].homeX + (r() - 0.5) * 0.28;
      shrimps[i].z = shrimps[i].homeZ + (r() - 0.5) * 0.28;
    }
    for (let i = 0; i < fishes.length; i += 1) {
      const a = r() * Math.PI * 2;
      fishes[i].vx = Math.cos(a) * 0.42;
      fishes[i].vz = Math.sin(a) * 0.42;
      fishes[i].x = -1.75 + (r() - 0.5) * 1.3;
      fishes[i].z = 0.85 + (r() - 0.5) * 1.5;
    }
    islandProps?.randomizeBoat?.(seed + 17);
  }

  // =========================================================================
  // 每帧更新 7 类微缩生态行为（实例化矩阵直写，热循环零 GC 分配）
  // =========================================================================
  const _mParent = new THREE.Matrix4();
  const _mLocal = new THREE.Matrix4();

  function update(dt, snap, water, elapsedSec) {
    const sp = snap.speciesVisible || {};
    for (const k of Object.keys(speciesGroups)) {
      speciesGroups[k].visible = Boolean(sp[k] ?? true);
    }

    for (let i = squishWaves.length - 1; i >= 0; i -= 1) {
      squishWaves[i].age += dt;
      if (squishWaves[i].age > 1.8) squishWaves.splice(i, 1);
    }

    const tideY = snap.tideY;

    // 1. 潮汐小蟹
    if (speciesGroups.crab.visible) {
      for (let i = 0; i < crabs.length; i += 1) {
        const c = crabs[i];
        c.phase += dt * 0.55 * c.dir;
        const energy = water ? water.sampleWaveEnergy(c.x, c.z) : 0;
        if (energy > 0.14) c.tuck = Math.min(1, c.tuck + dt * 6);
        else c.tuck = Math.max(0, c.tuck - dt * 1.8);

        const roam = Math.sin(c.phase) * 0.22;
        const retreat = c.tuck * 0.14;
        c.x = clamp(c.homeX + roam * 0.7 + retreat, -SLICE_HALF + 0.35, SLICE_HALF - 0.35);
        c.z = clamp(c.homeZ + Math.cos(c.phase * 0.7) * 0.18 - retreat * 0.5, -SLICE_HALF + 0.35, SLICE_HALF - 0.35);
        const gy = evalBaseTerrainY(c.x, c.z);

        c.popBounce *= Math.exp(-dt * 6.0);
        const sq = evalSquishAt(c.x, c.z, c.popBounce);
        const breath = Math.sin(elapsedSec * 2.2 + i) * 0.03;
        const cs = 1.24;
        c.root.position.set(c.x, gy + 0.025 + Math.max(0, sq) * 0.04, c.z);
        c.root.rotation.y = Math.atan2(c.dir * Math.cos(c.phase), 0.4) + Math.sin(elapsedSec * 9.0) * 0.05;
        c.root.scale.set(cs * (1 + sq * 0.5 + breath), cs * (1 - sq * 0.6 - breath * 0.5), cs * (1 + sq * 0.5 + breath));

        const clawLift = lerp(Math.sin(elapsedSec * 2.4 + i) * 0.008, -0.008, c.tuck);
        c.clawL.position.y = 0.005 + clawLift;
        c.clawR.position.y = 0.005 + clawLift;
        c.worldPos.copy(c.root.position);
      }
    }

    // 2. 潮池海星
    if (speciesGroups.starfish.visible) {
      for (let i = 0; i < starfishes.length; i += 1) {
        const s = starfishes[i];
        const sx = s.baseX + Math.sin(elapsedSec * 0.08 + s.phase) * 0.045;
        const sz = s.baseZ + Math.cos(elapsedSec * 0.07 + s.phase) * 0.045;
        const sy = evalBaseTerrainY(sx, sz);
        s.popBounce *= Math.exp(-dt * 5.8);
        const sq = evalSquishAt(sx, sz, s.popBounce);
        const breath = Math.sin(elapsedSec * 1.3 + s.phase) * 0.03;
        const sc = s.baseScale * 1.25;
        _dummy.position.set(sx, sy + 0.011 + Math.max(0, sq) * 0.03, sz);
        _dummy.rotation.set(0, s.phase + elapsedSec * 0.04, 0);
        _dummy.scale.set(sc * (1 + sq * 0.5 + breath), sc * (1 - sq * 0.45), sc * (1 + sq * 0.5 + breath));
        _dummy.updateMatrix();
        starInst.setMatrixAt(s.idx, _dummy.matrix);
        s.worldPos.copy(_dummy.position);
      }
      starInst.instanceMatrix.needsUpdate = true;
    }

    // 3. 紫丁香海葵（2 InstancedMesh 批量刷新 4 基盘 + 64 触手）
    if (speciesGroups.anemone.visible) {
      for (let i = 0; i < anemones.length; i += 1) {
        const a = anemones[i];
        const gy = evalBaseTerrainY(a.x, a.z);
        const wY = evalLocalRestWaterY(a.x, a.z, tideY);
        const submerged = wY - gy > 0.025;
        const energy = water ? water.sampleWaveEnergy(a.x, a.z) : 0;
        a.openFactor = lerp(a.openFactor, submerged ? 1.0 : 0.42, 1 - Math.exp(-dt * 3.0));
        a.popBounce *= Math.exp(-dt * 5.8);
        const sq = evalSquishAt(a.x, a.z, a.popBounce);

        const sx = 1.24 * (1 + sq * 0.5);
        const sy = 1.24 * (1 - sq * 0.45);
        _vPos.set(a.x, gy + 0.014 * sy - 0.004, a.z);
        _q.identity();
        _vSc.set(sx, sy, sx);
        _m4.compose(_vPos, _q, _vSc);
        anemBaseInst.setMatrixAt(a.idx, _m4);

        const swayAmp = (0.14 + energy * 0.45) * a.openFactor;
        for (let t = 0; t < a.tentacles.length; t += 1) {
          const tn = a.tentacles[t];
          const s1 = Math.sin(elapsedSec * 2.1 + tn.phase) * swayAmp;
          const openTilt = tn.tilt * a.openFactor;
          _vPos.set(
            a.x + Math.cos(tn.ang) * tn.ring * sx,
            gy + 0.024 * sy - 0.004,
            a.z + Math.sin(tn.ang) * tn.ring * sx,
          );
          _eul.set(Math.sin(tn.ang) * openTilt + s1, 0, -Math.cos(tn.ang) * openTilt + s1 * 0.7);
          _q.setFromEuler(_eul);
          _vSc.set(sx, sy, sx);
          _m4.compose(_vPos, _q, _vSc);
          anemTentInst.setMatrixAt(tn.slot, _m4);
        }
        a.worldPos.set(a.x, gy + 0.04, a.z);
      }
      anemBaseInst.instanceMatrix.needsUpdate = true;
      anemTentInst.instanceMatrix.needsUpdate = true;
    }

    // 4. 滨海卷螺
    if (speciesGroups.snail.visible) {
      for (let i = 0; i < snails.length; i += 1) {
        const sn = snails[i];
        sn.phase += dt * 0.11;
        const x = sn.homeX + Math.cos(sn.phase) * 0.10;
        const z = sn.homeZ + Math.sin(sn.phase) * 0.10;
        const y = evalBaseTerrainY(x, z);
        sn.popBounce *= Math.exp(-dt * 6.0);
        const sq = evalSquishAt(x, z, sn.popBounce);
        _dummy.position.set(x, y + 0.004 + Math.max(0, sq) * 0.025, z);
        _dummy.rotation.set(0, -sn.phase, 0);
        _dummy.scale.set(1.25 * (1 + sq * 0.45), 1.25 * (1 - sq * 0.45), 1.25 * (1 + sq * 0.45));
        _dummy.updateMatrix();
        snailInst.setMatrixAt(sn.idx, _dummy.matrix);
        sn.worldPos.copy(_dummy.position);
      }
      snailInst.instanceMatrix.needsUpdate = true;
    }

    // 5. 蓝灰贻贝簇（2 InstancedMesh 批量驱动 42 片贝壳与 21 块贝肉随潮汐张合 14°）
    if (speciesGroups.mussel.visible) {
      for (let i = 0; i < musselClusters.length; i += 1) {
        const mc = musselClusters[i];
        const gy = evalBaseTerrainY(mc.x, mc.z);
        const wY = evalLocalRestWaterY(mc.x, mc.z, tideY);
        const isWet = wY > gy + 0.025;
        mc.openAng = lerp(mc.openAng, isWet ? 0.24 : 0.0, 1 - Math.exp(-dt * 2.5));
        mc.popBounce *= Math.exp(-dt * 6.0);
        const sq = evalSquishAt(mc.x, mc.z, mc.popBounce);

        const sx = 1.22 * (1 + sq * 0.4);
        const sy = 1.22 * (1 - sq * 0.35);
        for (let v = 0; v < mc.items.length; v += 1) {
          const it = mc.items[v];
          const pulse = isWet ? Math.sin(elapsedSec * 1.4 + it.phase) * 0.035 : 0;

          _vPos.set(mc.x + it.ox * sx, gy + 0.014 * sy, mc.z + it.oz * sx);
          _eul.set(it.rx, it.ry, it.rz);
          _q.setFromEuler(_eul);
          _vSc.set(sx, sy, sx);
          _mParent.compose(_vPos, _q, _vSc);

          // 下壳
          musselValveInst.setMatrixAt(it.baseIndex * 2, _mParent);
          // 上壳随潮汐张合绕铰链轴旋转
          _vPos.set(0, 0.004, 0);
          _eul.set(-(mc.openAng + pulse), 0, 0);
          _q.setFromEuler(_eul);
          _vSc.set(1, 1, 1);
          _mLocal.compose(_vPos, _q, _vSc);
          _m4.multiplyMatrices(_mParent, _mLocal);
          musselValveInst.setMatrixAt(it.baseIndex * 2 + 1, _m4);

          // 内部柔和贝肉
          _vPos.set(0, 0.002, 0);
          _q.identity();
          _vSc.set(0.75, 0.4, 0.8);
          _mLocal.compose(_vPos, _q, _vSc);
          _m4.multiplyMatrices(_mParent, _mLocal);
          musselMeatInst.setMatrixAt(it.baseIndex, _m4);
        }
        mc.worldPos.set(mc.x, gy + 0.03, mc.z);
      }
      musselValveInst.instanceMatrix.needsUpdate = true;
      musselMeatInst.instanceMatrix.needsUpdate = true;
    }

    // 6. 晶透玻璃虾
    if (speciesGroups.shrimp.visible) {
      for (let i = 0; i < shrimps.length; i += 1) {
        const sh = shrimps[i];
        sh.dartCooldown = Math.max(0, sh.dartCooldown - dt);
        const energy = water ? water.sampleWaveEnergy(sh.x, sh.z) : 0;
        if (energy > 0.14 && sh.dartCooldown <= 0) {
          sh.dartCooldown = 1.1;
          sh.vx -= Math.sin(sh.yaw) * 0.72;
          sh.vz -= Math.cos(sh.yaw) * 0.72;
        }
        sh.vx += (sh.homeX + Math.sin(elapsedSec * 0.7 + i) * 0.18 - sh.x) * 1.4 * dt;
        sh.vz += (sh.homeZ + Math.cos(elapsedSec * 0.6 + i) * 0.18 - sh.z) * 1.4 * dt;
        sh.vx *= Math.exp(-dt * 3.2);
        sh.vz *= Math.exp(-dt * 3.2);
        sh.x = clamp(sh.x + sh.vx * dt, -SLICE_HALF + 0.32, SLICE_HALF - 0.32);
        sh.z = clamp(sh.z + sh.vz * dt, -SLICE_HALF + 0.32, SLICE_HALF - 0.32);
        const gy = evalBaseTerrainY(sh.x, sh.z);
        const wY = evalLocalRestWaterY(sh.x, sh.z, tideY);
        const swimY = Math.min(gy + 0.065 + Math.sin(elapsedSec * 2.5 + i) * 0.015, Math.max(gy + 0.02, wY - 0.05));

        if (sh.vx * sh.vx + sh.vz * sh.vz > 0.002) {
          sh.yaw = lerp(sh.yaw, Math.atan2(sh.vx, sh.vz), 1 - Math.exp(-dt * 5));
        }
        sh.popBounce *= Math.exp(-dt * 6.0);
        const sq = evalSquishAt(sh.x, sh.z, sh.popBounce);
        _dummy.position.set(sh.x, swimY, sh.z);
        _dummy.rotation.set(0, sh.yaw, 0);
        _dummy.scale.set(1.24 * (1 + sq * 0.45), 1.24 * (1 - sq * 0.45), 1.24 * (1 + sq * 0.45));
        _dummy.updateMatrix();
        shrimpInst.setMatrixAt(sh.idx, _dummy.matrix);
        sh.worldPos.copy(_dummy.position);
      }
      shrimpInst.instanceMatrix.needsUpdate = true;
    }

    // 7. 礁湖银羽雕塑小鱼群（Boids 群游 + 2 InstancedMesh 驱动躯干与摆尾）
    if (speciesGroups.fish.visible) {
      const bound = SLICE_HALF - 0.42;
      for (let i = 0; i < fishes.length; i += 1) {
        const f = fishes[i];
        let sepX = 0;
        let sepZ = 0;
        let aliX = 0;
        let aliZ = 0;
        let cohX = 0;
        let cohZ = 0;
        let neighbors = 0;

        for (let j = 0; j < fishes.length; j += 1) {
          if (i === j) continue;
          const o = fishes[j];
          const dx = f.x - o.x;
          const dz = f.z - o.z;
          const d2 = dx * dx + dz * dz;
          if (d2 < 0.72 && d2 > 1e-5) {
            neighbors += 1;
            aliX += o.vx;
            aliZ += o.vz;
            cohX += o.x;
            cohZ += o.z;
            if (d2 < 0.095) {
              const inv = 1 / Math.sqrt(d2);
              sepX += dx * inv;
              sepZ += dz * inv;
            }
          }
        }

        let ax = sepX * 0.85;
        let az = sepZ * 0.85;
        if (neighbors > 0) {
          ax += (aliX / neighbors - f.vx) * 0.55 + (cohX / neighbors - f.x) * 0.42;
          az += (aliZ / neighbors - f.vz) * 0.55 + (cohZ / neighbors - f.z) * 0.42;
        }
        ax += (-1.75 - f.x) * 0.16;
        az += (0.95 - f.z) * 0.16;

        const floorAhead = evalBaseTerrainY(f.x + f.vx * 0.45, f.z + f.vz * 0.45);
        if (tideY - floorAhead < 0.24) {
          ax -= 1.35;
          az += 1.15;
        }
        if (sdSlice2D(f.x, f.z) > -0.45) {
          ax -= Math.sign(f.x) * 1.5;
          az -= Math.sign(f.z) * 1.5;
        }

        const energy = water ? water.sampleWaveEnergy(f.x, f.z) : 0;
        const panic = clamp(energy * 2.2 + snap.turbidity * 0.8, 0, 1.4);
        if (panic > 0.18) {
          ax += Math.cos(elapsedSec * 5 + f.phase) * panic * 1.6;
          az += Math.sin(elapsedSec * 5 + f.phase) * panic * 1.6;
        }

        f.vx += ax * dt;
        f.vz += az * dt;
        const spd = Math.hypot(f.vx, f.vz);
        const targetSpd = clamp(spd, 0.28, 0.52 + panic * 0.48);
        if (spd > 1e-4) {
          f.vx = (f.vx / spd) * targetSpd;
          f.vz = (f.vz / spd) * targetSpd;
        }

        f.x = clamp(f.x + f.vx * dt, -bound, bound);
        f.z = clamp(f.z + f.vz * dt, -bound, bound);

        const floorY = evalBaseTerrainY(f.x, f.z);
        const ceilY = Math.max(floorY + 0.10, tideY - 0.12);
        const targetY = clamp(floorY + 0.24 + Math.sin(elapsedSec * 1.1 + f.phase) * 0.08, floorY + 0.09, ceilY);
        f.y = lerp(f.y, targetY, 1 - Math.exp(-dt * 4.0));

        f.popBounce *= Math.exp(-dt * 6.0);
        const sq = evalSquishAt(f.x, f.z, f.popBounce);
        const sc = f.baseScale * 1.22;
        const yaw = Math.atan2(f.vx, f.vz);
        _vPos.set(f.x, f.y, f.z);
        _eul.set(0, yaw, 0);
        _q.setFromEuler(_eul);
        _vSc.set(sc * (1 + sq * 0.4), sc * (1 - sq * 0.4), sc * (1 + sq * 0.4));
        _mParent.compose(_vPos, _q, _vSc);
        fishBodyInst.setMatrixAt(f.idx, _mParent);

        const wagFreq = 7.5 + spd * 11.0;
        _vPos.set(0, 0, -0.045);
        _eul.set(0, Math.sin(elapsedSec * wagFreq + f.phase) * 0.42, 0);
        _q.setFromEuler(_eul);
        _vSc.set(1, 1, 1);
        _mLocal.compose(_vPos, _q, _vSc);
        _m4.multiplyMatrices(_mParent, _mLocal);
        fishTailInst.setMatrixAt(f.idx, _m4);

        f.worldPos.set(f.x, f.y, f.z);
      }
      fishBodyInst.instanceMatrix.needsUpdate = true;
      fishTailInst.instanceMatrix.needsUpdate = true;
    }
  }

  function dispose() {
    for (let i = 0; i < disposables.length; i += 1) {
      disposables[i].dispose?.();
    }
  }

  return {
    group,
    speciesGroups,
    pickSpecies,
    triggerGlobalSquish,
    randomize,
    update,
    dispose,
  };
}
