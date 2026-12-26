// L2 真果冻博物微缩生态层：统一高通透清漆+柔绒+虹彩果冻物理材质 7 类潮间带生物（小蟹/36 疣粒海星/25 球头夜光触手海葵/80 段对数螺线琥珀蜗牛/肋纹虹彩珍珠贻贝/透明弹游虾/主池与外海 18 条彩羽雕塑鱼）+ 海盗船动态追踪拾取与独立 Q 弹弹簧

import * as THREE from 'three';
import { SPECIES_BY_ID } from './lightingState.js';
import {
  SLICE_HALF,
  clamp,
  createLoftedTubeGeometry,
  createRng,
  lerp,
  mergeColorGeometries,
  sdSlice2D,
} from './mathNoise.js';
import { TIDEPOOLS, evalLocalRestWaterY, evalRawTerrainY } from './terrainStrata.js';

/** 构造饱满五角海星及 36 颗立体背疣粒顶点色几何 */
function createNodularStarfishGeometry() {
  const parts = [];
  const baseGeo = new THREE.SphereGeometry(0.088, 30, 12);
  const pos = baseGeo.attributes.position;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ang = Math.atan2(z, x);
    const r = Math.hypot(x, z);
    const star = 0.54 + 0.46 * Math.pow(0.5 + 0.5 * Math.cos(ang * 5), 1.42);
    const flatY = y > 0 ? y * 0.30 * (0.68 + 0.42 * (1 - r / 0.09)) : y * 0.09;
    pos.setXYZ(i, x * star, flatY, z * star);
  }
  baseGeo.computeVertexNormals();
  parts.push({ geometry: baseGeo, color: '#f49a7a' });

  // 沿五条腕脊与盘心点缀 36 颗圆润立体浅珊瑚疣粒
  const nodSrc = new THREE.SphereGeometry(0.0068, 6, 5);
  const mat4 = new THREE.Matrix4();
  parts.push({ geometry: nodSrc, color: '#ffc3a0', matrix: mat4.clone().makeTranslation(0, 0.025, 0) });
  for (let arm = 0; arm < 5; arm += 1) {
    const ang = (arm / 5) * Math.PI * 2;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    for (let k = 1; k <= 7; k += 1) {
      const f = k / 7.6;
      const dist = f * 0.076;
      const sc = lerp(1.05, 0.52, f);
      const yTop = lerp(0.024, 0.011, f);
      mat4.compose(
        new THREE.Vector3(ca * dist, yTop, sa * dist),
        new THREE.Quaternion(),
        new THREE.Vector3(sc, sc * 0.8, sc),
      );
      parts.push({ geometry: nodSrc, color: '#ffc3a0', matrix: mat4.clone() });
    }
  }
  const merged = mergeColorGeometries(parts);
  baseGeo.dispose();
  nodSrc.dispose();
  return merged;
}

/** 构造 80 段对数螺线琥珀软糖蜗牛壳与软体足几何（r = 0.012 * e^(0.18θ)，3.1 圈带双色螺带） */
function createSpiralSnailGeometry() {
  const segs = 80;
  const maxTheta = Math.PI * 2 * 3.1;
  const pts = [];
  for (let i = 0; i <= segs; i += 1) {
    const f = i / segs;
    const th = f * maxTheta;
    const r = 0.0055 * Math.exp(0.115 * th);
    const y = 0.024 + (1 - f) * 0.028;
    pts.push(new THREE.Vector3(Math.cos(th) * r * 0.85, y, Math.sin(th) * r * 0.85 - 0.004));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const cAmber = new THREE.Color('#e0a040');
  const cStripe = new THREE.Color('#9b5a1e');
  const shellGeo = createLoftedTubeGeometry(
    curve,
    segs,
    8,
    (u) => lerp(0.0038, 0.024, Math.pow(u, 1.35)),
    {
      capStart: true,
      capEnd: true,
      colorFn: (u, ang, outC) => {
        // 每圈 2 道温暖焦糖螺带
        const band = Math.sin(ang * 2.0 + u * 6.0) > 0.45 ? 1 : 0;
        outC.copy(cAmber).lerp(cStripe, band * 0.65);
      },
    },
  );

  // 柔软半透奶油色蜗牛软体与一对小触角
  const footSrc = new THREE.CapsuleGeometry(0.011, 0.044, 5, 8);
  footSrc.rotateX(Math.PI / 2);
  const antSrc = new THREE.CylinderGeometry(0.0018, 0.0022, 0.022, 4);
  const dummy = new THREE.Object3D();
  const parts = [
    { geometry: shellGeo },
    { geometry: footSrc, color: '#e8d8c0', matrix: new THREE.Matrix4().makeTranslation(0, 0.011, 0.006) },
  ];
  for (let s = -1; s <= 1; s += 2) {
    dummy.position.set(s * 0.007, 0.020, 0.032);
    dummy.rotation.set(0.45, 0, s * -0.35);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    parts.push({ geometry: antSrc, color: '#e2ccb0', matrix: dummy.matrix.clone() });
  }
  const merged = mergeColorGeometries(parts);
  shellGeo.dispose();
  footSrc.dispose();
  antSrc.dispose();
  return merged;
}

/** 构造带 14 道放射肋纹的贻贝单瓣壳几何 */
function createRibbedMusselValveGeometry() {
  const geo = new THREE.SphereGeometry(0.026, 16, 10);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ang = Math.atan2(x, z + 0.026);
    const rib = 1.0 + 0.08 * Math.sin(ang * 14);
    pos.setXYZ(i, x * 0.64 * rib, y * 0.34 * rib, (z + 0.024) * 1.48);
  }
  geo.computeVertexNormals();
  return geo;
}

/** 构造流线 Lathe 雕塑彩羽小鱼躯干 + 半透背腹胸鳍分离几何 */
function createSculptedFishGeometries() {
  // 12 段流线纺锤体 Lathe 轮廓（沿 +Y 生成后转至 +Z 朝前）
  const profile = [
    new THREE.Vector2(0.001, -0.048),
    new THREE.Vector2(0.006, -0.034),
    new THREE.Vector2(0.012, -0.018),
    new THREE.Vector2(0.018, -0.002),
    new THREE.Vector2(0.021, 0.014),
    new THREE.Vector2(0.019, 0.028),
    new THREE.Vector2(0.013, 0.040),
    new THREE.Vector2(0.005, 0.049),
    new THREE.Vector2(0.001, 0.053),
  ];
  const bodyGeo = new THREE.LatheGeometry(profile, 12);
  bodyGeo.rotateX(Math.PI / 2);
  bodyGeo.scale(0.56, 1.08, 1.0);
  bodyGeo.computeVertexNormals();

  // 独立构造半透明飘逸尾鳍与背鳍几何
  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0);
  finShape.quadraticCurveTo(-0.014, 0.024, -0.034, 0.022);
  finShape.lineTo(-0.022, 0.0);
  finShape.lineTo(-0.034, -0.022);
  finShape.quadraticCurveTo(-0.014, -0.024, 0, 0);
  const tailGeo = new THREE.ShapeGeometry(finShape, 6);
  tailGeo.rotateY(Math.PI / 2); // 展于 YZ 平面向 -Z 飘逸延伸

  const dorsalShape = new THREE.Shape();
  dorsalShape.moveTo(0.012, 0.016);
  dorsalShape.quadraticCurveTo(0.0, 0.036, -0.022, 0.026);
  dorsalShape.lineTo(-0.018, 0.010);
  const dorsalGeo = new THREE.ShapeGeometry(dorsalShape, 6);
  dorsalGeo.rotateY(Math.PI / 2);

  return { bodyGeo, tailGeo, dorsalGeo };
}

export function createEcosystem({ jellySpring, islandProps, proceduralAssets }) {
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

  /** 复用统一真果冻软糖材质工厂（清漆+柔绒+虹彩+菲涅耳透光） */
  function makeJellyMat(opts) {
    if (proceduralAssets?.createTrueJellyMaterial) {
      return trackMat(proceduralAssets.createTrueJellyMaterial(jellySpring, opts));
    }
    const fallback = new THREE.MeshPhysicalMaterial({
      color: opts.color || '#ffffff',
      vertexColors: Boolean(opts.vertexColors),
      roughness: opts.roughness ?? 0.30,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      transparent: (opts.opacity ?? 0.88) < 0.995,
      opacity: opts.opacity ?? 0.88,
    });
    jellySpring.injectMaterial(fallback, { cacheTag: opts.cacheTag || 'gp-jelly-fallback' });
    return trackMat(fallback);
  }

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
  const _mParent = new THREE.Matrix4();
  const _mLocal = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _eul = new THREE.Euler();
  const _vPos = new THREE.Vector3();
  const _vSc = new THREE.Vector3();
  const _zeroScale = new THREE.Vector3(0, 0, 0);
  const _col = new THREE.Color();

  /** 注入由指定点向外扩散的双击 Q 弹软体波（每个个体按距离错峰 0–0.25s 回弹） */
  function triggerGlobalSquish(x = 0, z = 0) {
    squishWaves.push({ x, z, age: 0 });
    if (squishWaves.length > 4) squishWaves.shift();
    islandProps?.triggerBoatSquish?.();
  }

  function evalSquishAt(x, z, localBounce) {
    let total = localBounce;
    for (let i = 0; i < squishWaves.length; i += 1) {
      const w = squishWaves[i];
      const delay = clamp(Math.hypot(x - w.x, z - w.z) * 0.055, 0, 0.25);
      const t = w.age - delay;
      if (t > 0 && t < 1.25) {
        total += Math.sin(t * 15.5) * Math.exp(-t * 3.8) * 0.30;
      }
    }
    return total;
  }

  // =========================================================================
  // 1. 果冻潮汐小蟹 ×4（圆润通透珊瑚橙 #ff7a4a + 奶油腹 + 8 条交替步态微足 + 双摆螯）
  // =========================================================================
  const crabMat = makeJellyMat({
    vertexColors: true,
    opacity: 0.90,
    roughness: 0.26,
    rimColor: '#ffd4b8',
    rimStrength: 0.38,
    cacheTag: 'gp-jelly-crab-v3',
  });

  const crabBodyParts = [];
  const cShellSrc = new THREE.SphereGeometry(0.054, 14, 10);
  cShellSrc.scale(1.24, 0.56, 0.94);
  crabBodyParts.push({ geometry: cShellSrc, color: '#ff7a4a' });
  const cBellySrc = new THREE.SphereGeometry(0.044, 10, 8);
  cBellySrc.scale(1.12, 0.30, 0.85);
  crabBodyParts.push({ geometry: cBellySrc, color: '#ffd2b0', matrix: new THREE.Matrix4().makeTranslation(0, -0.015, 0) });
  const cEyeSrc = new THREE.SphereGeometry(0.0082, 7, 6);
  for (let s = -1; s <= 1; s += 2) {
    crabBodyParts.push({
      geometry: cEyeSrc,
      color: '#1e1614',
      matrix: new THREE.Matrix4().makeTranslation(s * 0.022, 0.032, 0.034),
    });
  }
  const crabBodyGeo = trackGeo(mergeColorGeometries(crabBodyParts));
  cShellSrc.dispose();
  cBellySrc.dispose();
  cEyeSrc.dispose();

  const cLegSrc = new THREE.CylinderGeometry(0.0052, 0.0032, 0.052, 5);
  const crabLegGeo = trackGeo(
    mergeColorGeometries([
      { geometry: cLegSrc, color: '#ff7a4a', matrix: new THREE.Matrix4().makeRotationZ(1.08) },
    ]),
  );
  cLegSrc.dispose();
  const crabClawSrc = new THREE.SphereGeometry(0.021, 8, 7);
  crabClawSrc.scale(1.32, 0.85, 0.88);
  const crabClawGeo = trackGeo(mergeColorGeometries([{ geometry: crabClawSrc, color: '#c2401f' }]));
  crabClawSrc.dispose();

  const crabAnchors = [
    { x: 1.06, z: 0.42 },
    { x: 1.54, z: 1.48 },
    { x: 0.24, z: -1.32 },
    { x: 2.38, z: 0.62 },
    { x: 1.42, z: 0.14 },
  ];
  const crabs = [];
  for (let i = 0; i < 4; i += 1) {
    const root = new THREE.Group();
    const body = new THREE.Mesh(crabBodyGeo, crabMat);
    body.castShadow = true;
    body.customDepthMaterial = jellySpring.sharedDepthMaterial;
    const clawL = new THREE.Mesh(crabClawGeo, crabMat);
    clawL.position.set(-0.056, 0.005, 0.050);
    const clawR = new THREE.Mesh(crabClawGeo, crabMat);
    clawR.position.set(0.056, 0.005, 0.050);
    root.add(body, clawL, clawR);

    // 两侧各 4 条步足分组（奇偶两组交替微抬模拟生动横行步态）
    const legSets = [new THREE.Group(), new THREE.Group()];
    for (let s = -1; s <= 1; s += 2) {
      for (let l = 0; l < 4; l += 1) {
        const lm = new THREE.Mesh(crabLegGeo, crabMat);
        lm.position.set(s * 0.056, -0.008, -0.024 + l * 0.016);
        if (s < 0) lm.scale.x = -1;
        legSets[(l + (s > 0 ? 0 : 1)) & 1].add(lm);
      }
    }
    root.add(legSets[0], legSets[1]);
    speciesGroups.crab.add(root);

    const cRec = {
      root,
      clawL,
      clawR,
      legSets,
      homeX: crabAnchors[i].x,
      homeZ: crabAnchors[i].z,
      x: crabAnchors[i].x,
      z: crabAnchors[i].z,
      phase: i * 1.9,
      dir: i % 2 === 0 ? 1 : -1,
      tuck: 0,
      popBounce: 0,
      worldPos: new THREE.Vector3(),
    };
    crabs.push(cRec);
    pickTargets.push({
      id: 'crab',
      hitRadius: 0.26,
      zoom: 2.35,
      isVisible: () => speciesGroups.crab.visible,
      getWorldPos: () => cRec.worldPos,
      onPick: () => { cRec.popBounce = 0.65; cRec.tuck = 0.9; },
    });
  }

  // =========================================================================
  // 2. 立体疣粒果冻海星 ×5（饱满五角 #f49a7a + 36 颗圆润浅珊瑚疣粒 #ffc3a0）
  // =========================================================================
  const starGeo = trackGeo(createNodularStarfishGeometry());
  const starMat = makeJellyMat({
    vertexColors: true,
    opacity: 0.88,
    roughness: 0.28,
    rimColor: '#ffdcc8',
    rimStrength: 0.36,
    cacheTag: 'gp-jelly-star-v3',
  });
  const starAnchors = [
    { x: TIDEPOOLS[0].x - 0.14, z: TIDEPOOLS[0].z + 0.08, sc: 1.05 },
    { x: TIDEPOOLS[1].x + 0.03, z: TIDEPOOLS[1].z - 0.04, sc: 0.88 },
    { x: TIDEPOOLS[2].x - 0.04, z: TIDEPOOLS[2].z + 0.05, sc: 0.96 },
    { x: 0.56, z: 1.32, sc: 1.10 },
    { x: -0.42, z: -0.92, sc: 0.98 },
    { x: 0.12, z: 0.72, sc: 1.02 },
  ];
  const starInst = trackInst(new THREE.InstancedMesh(starGeo, starMat, 5));
  starInst.castShadow = true;
  starInst.receiveShadow = true;
  starInst.customDepthMaterial = jellySpring.sharedDepthMaterial;
  starInst.frustumCulled = false;
  const starfishes = [];
  for (let i = 0; i < 5; i += 1) {
    const rec = {
      idx: i,
      baseX: starAnchors[i].x,
      baseZ: starAnchors[i].z,
      baseScale: starAnchors[i].sc,
      phase: i * 1.55,
      popBounce: 0,
      worldPos: new THREE.Vector3(),
    };
    starfishes.push(rec);
    pickTargets.push({
      id: 'starfish',
      hitRadius: 0.25,
      zoom: 2.45,
      isVisible: () => speciesGroups.starfish.visible,
      getWorldPos: () => rec.worldPos,
      onPick: () => { rec.popBounce = 0.65; },
    });
  }
  speciesGroups.starfish.add(starInst);

  // =========================================================================
  // 3. 三圈球头渐变夜光果冻海葵 ×5（每株 25 根球头渐细触手，入夜微光绽放 #ff8ee0）
  // =========================================================================
  const anemoneBaseMat = makeJellyMat({
    color: '#c87ad9',
    opacity: 0.86,
    roughness: 0.28,
    rimColor: '#f8d0ff',
    rimStrength: 0.42,
    cacheTag: 'gp-jelly-anem-base-v3',
  });
  const anemoneTentMat = makeJellyMat({
    vertexColors: true,
    opacity: 0.86,
    roughness: 0.24,
    rimColor: '#ffd8f4',
    rimStrength: 0.48,
    emissive: '#ff8ee0',
    emissiveIntensity: 0.05,
    cacheTag: 'gp-jelly-anem-tent-v3',
  });

  const anemBaseGeo = trackGeo(new THREE.CylinderGeometry(0.036, 0.044, 0.042, 12));
  // 单根触手合批渐细干 + 顶球头（#c87ad9 渐变至 #ffd1f0）
  const tentStemSrc = new THREE.CylinderGeometry(0.0038, 0.0068, 0.056, 6);
  tentStemSrc.translate(0, 0.028, 0);
  const tentBulbSrc = new THREE.SphereGeometry(0.0085, 7, 6);
  tentBulbSrc.translate(0, 0.058, 0);
  const anemTentGeo = trackGeo(
    mergeColorGeometries([
      { geometry: tentStemSrc, color: '#c87ad9' },
      { geometry: tentBulbSrc, color: '#ffd1f0' },
    ]),
  );
  tentStemSrc.dispose();
  tentBulbSrc.dispose();

  const ANEM_COUNT = 5;
  const TENT_PER_ANEM = 25; // 三圈：内 8 + 中 8 + 外 9 = 25 根
  const anemBaseInst = trackInst(new THREE.InstancedMesh(anemBaseGeo, anemoneBaseMat, ANEM_COUNT));
  anemBaseInst.frustumCulled = false;
  const anemTentInst = trackInst(new THREE.InstancedMesh(anemTentGeo, anemoneTentMat, ANEM_COUNT * TENT_PER_ANEM));
  anemTentInst.frustumCulled = false;
  speciesGroups.anemone.add(anemBaseInst, anemTentInst);

  const anemAnchors = [
    { x: TIDEPOOLS[0].x + 0.18, z: TIDEPOOLS[0].z - 0.10 },
    { x: TIDEPOOLS[1].x - 0.05, z: TIDEPOOLS[1].z + 0.05 },
    { x: TIDEPOOLS[2].x + 0.08, z: TIDEPOOLS[2].z - 0.06 },
    { x: 0.18, z: -1.62 },
    { x: 0.88, z: 1.56 },
  ];
  const anemones = [];
  for (let i = 0; i < ANEM_COUNT; i += 1) {
    const tentacles = [];
    const rings = [
      { n: 8, r: 0.011, tilt: 0.22, lenSc: 1.05 },
      { n: 8, r: 0.022, tilt: 0.48, lenSc: 0.90 },
      { n: 9, r: 0.032, tilt: 0.74, lenSc: 0.74 },
    ];
    let localCursor = 0;
    for (let rIdx = 0; rIdx < rings.length; rIdx += 1) {
      const rg = rings[rIdx];
      for (let k = 0; k < rg.n; k += 1) {
        const ang = (k / rg.n) * Math.PI * 2 + rIdx * 0.35;
        tentacles.push({
          slot: i * TENT_PER_ANEM + localCursor,
          ring: rg.r,
          ang,
          tilt: rg.tilt,
          lenSc: rg.lenSc,
          phase: localCursor * 0.65 + i,
        });
        localCursor += 1;
      }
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
      hitRadius: 0.24,
      zoom: 2.48,
      isVisible: () => speciesGroups.anemone.visible,
      getWorldPos: () => rec.worldPos,
      onPick: () => { rec.popBounce = 0.65; },
    });
  }

  // =========================================================================
  // 4. 对数螺线琥珀软糖蜗牛 ×4（80 段 3.1 圈双色螺带琥珀壳 + 伸缩奶油软足）
  // =========================================================================
  const snailMat = makeJellyMat({
    vertexColors: true,
    opacity: 0.89,
    roughness: 0.22,
    rimColor: '#ffe8b4',
    rimStrength: 0.40,
    cacheTag: 'gp-jelly-snail-v3',
  });
  const snailGeo = trackGeo(createSpiralSnailGeometry());
  const snailInst = trackInst(new THREE.InstancedMesh(snailGeo, snailMat, 4));
  snailInst.frustumCulled = false;
  speciesGroups.snail.add(snailInst);

  const snailAnchors = [
    { x: 2.26, z: 0.56 },
    { x: 1.54, z: 1.18 },
    { x: 2.38, z: -0.05 },
    { x: 0.68, z: -1.48 },
    { x: 1.72, z: 1.56 },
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
      hitRadius: 0.23,
      zoom: 2.52,
      isVisible: () => speciesGroups.snail.visible,
      getWorldPos: () => rec.worldPos,
      onPick: () => { rec.popBounce = 0.65; },
    });
  }

  // =========================================================================
  // 5. 肋纹虹彩夜光珍珠贻贝簇 ×3（深蓝 14 肋双壳 + 0.9 虹彩珍珠层内衬 + 夜间微光小珍珠）
  // =========================================================================
  const musselShellMat = makeJellyMat({
    color: '#22385e',
    opacity: 0.94,
    roughness: 0.22,
    iridescence: 0.45,
    rimColor: '#8cb4ee',
    rimStrength: 0.32,
    cacheTag: 'gp-jelly-mussel-shell-v3',
  });
  const musselNacreMat = makeJellyMat({
    color: '#e8ecf4',
    opacity: 0.95,
    roughness: 0.14,
    iridescence: 0.92,
    rimColor: '#e4f4ff',
    rimStrength: 0.35,
    cacheTag: 'gp-jelly-mussel-nacre-v3',
  });
  const musselPearlMat = makeJellyMat({
    color: '#fff4e0',
    opacity: 0.98,
    roughness: 0.12,
    iridescence: 0.65,
    emissive: '#fff4e0',
    emissiveIntensity: 0.08,
    rimColor: '#ffffff',
    rimStrength: 0.40,
    cacheTag: 'gp-jelly-mussel-pearl-v3',
  });

  const valveGeo = trackGeo(createRibbedMusselValveGeometry());
  const pearlGeo = trackGeo(new THREE.SphereGeometry(0.010, 8, 6));
  const MUSSELS_PER_CLUSTER = 7;
  const TOTAL_MUSSELS = 3 * MUSSELS_PER_CLUSTER;

  const musselValveInst = trackInst(new THREE.InstancedMesh(valveGeo, musselShellMat, TOTAL_MUSSELS * 2));
  musselValveInst.frustumCulled = false;
  const musselNacreInst = trackInst(new THREE.InstancedMesh(valveGeo, musselNacreMat, TOTAL_MUSSELS));
  musselNacreInst.frustumCulled = false;
  const musselPearlInst = trackInst(new THREE.InstancedMesh(pearlGeo, musselPearlMat, TOTAL_MUSSELS));
  musselPearlInst.frustumCulled = false;
  speciesGroups.mussel.add(musselValveInst, musselNacreInst, musselPearlInst);

  const musselAnchors = [
    { x: 0.22, z: -1.86 },
    { x: 1.44, z: 0.52 },
    { x: 1.56, z: 1.32 },
    { x: 0.92, z: -0.18 },
  ];
  const musselClusters = [];
  for (let c = 0; c < 3; c += 1) {
    const r = createRng(71251 + c * 31);
    const items = [];
    for (let k = 0; k < MUSSELS_PER_CLUSTER; k += 1) {
      const ang = (k / MUSSELS_PER_CLUSTER) * Math.PI * 2 + r() * 0.4;
      const dist = k === 0 ? 0 : 0.032 + r() * 0.036;
      items.push({
        baseIndex: c * MUSSELS_PER_CLUSTER + k,
        ox: Math.cos(ang) * dist,
        oz: Math.sin(ang) * dist,
        rx: -0.20 - r() * 0.24,
        ry: ang,
        rz: (r() - 0.5) * 0.28,
        phase: k * 0.9,
        hasPearl: k % 2 === 0,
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
      hitRadius: 0.26,
      zoom: 2.48,
      isVisible: () => speciesGroups.mussel.visible,
      getWorldPos: () => rec.worldPos,
      onPick: () => { rec.popBounce = 0.6; },
    });
  }

  // =========================================================================
  // 6. 透明弹游玻璃小虾 ×5（opacity 0.72 柔橙粉果冻身躯 + 停顿前冲敏捷步态 + 飘动长须）
  // =========================================================================
  const shrimpMat = makeJellyMat({
    vertexColors: true,
    opacity: 0.74,
    roughness: 0.18,
    rimColor: '#ffe0d4',
    rimStrength: 0.50,
    cacheTag: 'gp-jelly-shrimp-v3',
  });
  const shSegSrc = new THREE.CapsuleGeometry(0.011, 0.034, 5, 8);
  shSegSrc.rotateX(Math.PI / 2);
  const shTailFanSrc = new THREE.ConeGeometry(0.016, 0.022, 4);
  shTailFanSrc.rotateX(-Math.PI / 2);
  shTailFanSrc.scale(1.2, 0.25, 1.0);
  const shAntSrc = new THREE.CylinderGeometry(0.0014, 0.0014, 0.075, 4);
  shAntSrc.rotateX(Math.PI / 2);
  const shParts = [
    { geometry: shSegSrc, color: '#ff9f8a', matrix: new THREE.Matrix4().makeTranslation(0, 0.005, 0.012) },
  ];
  _dummy.position.set(0, -0.003, -0.018);
  _dummy.rotation.set(0.38, 0, 0);
  _dummy.scale.set(0.84, 0.84, 0.92);
  _dummy.updateMatrix();
  shParts.push({ geometry: shSegSrc, color: '#ff9f8a', matrix: _dummy.matrix.clone() });
  _dummy.position.set(0, -0.012, -0.038);
  _dummy.rotation.set(0.55, 0, 0);
  _dummy.scale.set(1, 1, 1);
  _dummy.updateMatrix();
  shParts.push({ geometry: shTailFanSrc, color: '#ffd9cc', matrix: _dummy.matrix.clone() });
  for (let s = -1; s <= 1; s += 2) {
    _dummy.position.set(s * 0.011, 0.006, 0.056);
    _dummy.rotation.set(-0.08, s * 0.28, 0);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();
    shParts.push({ geometry: shAntSrc, color: '#ffd9cc', matrix: _dummy.matrix.clone() });
  }
  const shrimpGeo = trackGeo(mergeColorGeometries(shParts));
  shSegSrc.dispose();
  shTailFanSrc.dispose();
  shAntSrc.dispose();

  const shrimpInst = trackInst(new THREE.InstancedMesh(shrimpGeo, shrimpMat, 5));
  shrimpInst.frustumCulled = false;
  speciesGroups.shrimp.add(shrimpInst);

  const mainPool = TIDEPOOLS[0];
  const shrimpSeeds = [
    { x: mainPool.x - 0.14, z: mainPool.z - 0.12, inPool: true },
    { x: mainPool.x + 0.12, z: mainPool.z + 0.14, inPool: true },
    { x: -1.48, z: -0.52, inPool: false },
    { x: -0.82, z: 1.72, inPool: false },
    { x: -1.96, z: 0.42, inPool: false },
  ];
  const shrimps = [];
  for (let i = 0; i < shrimpSeeds.length; i += 1) {
    const sh = shrimpSeeds[i];
    const rec = {
      idx: i,
      inPool: sh.inPool,
      homeX: sh.x,
      homeZ: sh.z,
      x: sh.x,
      z: sh.z,
      vx: 0,
      vz: 0,
      yaw: i * 1.4,
      pauseTimer: 1.0 + i * 0.55,
      popBounce: 0,
      worldPos: new THREE.Vector3(),
    };
    shrimps.push(rec);
    pickTargets.push({
      id: 'shrimp',
      hitRadius: 0.24,
      zoom: 2.52,
      isVisible: () => speciesGroups.shrimp.visible,
      getWorldPos: () => rec.worldPos,
      onPick: () => { rec.popBounce = 0.65; rec.pauseTimer = 0.01; },
    });
  }

  // =========================================================================
  // 7. 彩羽雕塑小鱼 ×18（主鱼池 7 条绕游 + 外海左前深水 11 条自由梭巡，6 色循环 + 透明鳍）
  // =========================================================================
  const { bodyGeo: fishBodyGeo, tailGeo: fishTailGeo, dorsalGeo: fishDorsalGeo } = createSculptedFishGeometries();
  trackGeo(fishBodyGeo);
  trackGeo(fishTailGeo);
  trackGeo(fishDorsalGeo);

  const fishBodyMat = makeJellyMat({
    color: '#ffffff',
    opacity: 0.88,
    roughness: 0.22,
    iridescence: 0.42,
    rimColor: '#ffffff',
    rimStrength: 0.34,
    cacheTag: 'gp-jelly-fish-body-v3',
  });
  const fishFinMat = makeJellyMat({
    color: '#ffffff',
    opacity: 0.46,
    roughness: 0.18,
    side: THREE.DoubleSide,
    rimColor: '#e8faff',
    rimStrength: 0.30,
    cacheTag: 'gp-jelly-fish-fin-v3',
  });

  const FISH_POOL_N = 7;
  const FISH_OCEAN_N = 11;
  const FISH_TOTAL = FISH_POOL_N + FISH_OCEAN_N;

  const fishBodyInst = trackInst(new THREE.InstancedMesh(fishBodyGeo, fishBodyMat, FISH_TOTAL));
  fishBodyInst.castShadow = true;
  fishBodyInst.customDepthMaterial = jellySpring.sharedDepthMaterial;
  fishBodyInst.frustumCulled = false;
  const fishTailInst = trackInst(new THREE.InstancedMesh(fishTailGeo, fishFinMat, FISH_TOTAL));
  fishTailInst.frustumCulled = false;
  const fishDorsalInst = trackInst(new THREE.InstancedMesh(fishDorsalGeo, fishFinMat, FISH_TOTAL));
  fishDorsalInst.frustumCulled = false;
  speciesGroups.fish.add(fishBodyInst, fishTailInst, fishDorsalInst);

  const fishPalette = ['#ffb347', '#6fc3df', '#f27e9b', '#ffd76b', '#9be3b0', '#c9a6f2'];
  const fishes = [];
  const randFish = createRng(71291);

  for (let i = 0; i < FISH_TOTAL; i += 1) {
    const isPoolFish = i < FISH_POOL_N;
    _col.set(fishPalette[i % fishPalette.length]);
    fishBodyInst.setColorAt(i, _col);

    const a = randFish() * Math.PI * 2;
    const fx = isPoolFish ? mainPool.x + Math.cos(a) * 0.24 : -1.85 + (randFish() - 0.5) * 2.1;
    const fz = isPoolFish ? mainPool.z + Math.sin(a) * 0.24 : 0.85 + (randFish() - 0.5) * 2.4;
    const fy = isPoolFish ? mainPool.floorY + 0.14 : 1.05 + randFish() * 0.65;
    const rec = {
      idx: i,
      isPoolFish,
      x: fx,
      y: fy,
      z: fz,
      vx: Math.cos(a) * (isPoolFish ? 0.18 : 0.38),
      vz: Math.sin(a) * (isPoolFish ? 0.18 : 0.38),
      phase: randFish() * Math.PI * 2,
      baseScale: isPoolFish ? 0.82 + randFish() * 0.20 : 1.15 + randFish() * 0.32,
      depthPref: 0.35 + randFish() * 0.85,
      popBounce: 0,
      worldPos: new THREE.Vector3(fx, fy, fz),
    };
    fishes.push(rec);
    pickTargets.push({
      id: 'fish',
      hitRadius: isPoolFish ? 0.20 : 0.26,
      zoom: isPoolFish ? 2.45 : 2.15,
      isVisible: () => speciesGroups.fish.visible,
      getWorldPos: () => rec.worldPos,
      onPick: () => { rec.popBounce = 0.65; },
    });
  }
  if (fishBodyInst.instanceColor) fishBodyInst.instanceColor.needsUpdate = true;

  // #8 迷你海盗船统一纳入动态追踪拾取表
  pickTargets.push({
    id: 'boat',
    hitRadius: 0.46,
    zoom: 1.95,
    isVisible: () => Boolean(islandProps?.getBoatInfo?.()?.visible),
    getWorldPos: () => islandProps.getBoatInfo().worldPos,
    onPick: () => { islandProps?.triggerBoatSquish?.(); },
  });

  // =========================================================================
  // 射线点击拾取（实时形变同步 + 返回动态跟拍追踪闭包）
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
      if (distToRay <= t.hitRadius * t.hitRadius) {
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
      zoom: bestTarget.zoom || 2.2,
      worldPos: bestTarget.getWorldPos().clone(),
      getWorldPos: bestTarget.getWorldPos,
      isAlive: bestTarget.isVisible,
    };
  }

  /** 随机生态洗牌重排 */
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
      crabs[i].homeX = nextCrabs[i].x + (r() - 0.5) * 0.12;
      crabs[i].homeZ = nextCrabs[i].z + (r() - 0.5) * 0.12;
      crabs[i].phase = r() * Math.PI * 2;
      crabs[i].dir = r() > 0.5 ? 1 : -1;
    }
    const nextStars = pickShuffled(starAnchors, starfishes.length);
    for (let i = 0; i < starfishes.length; i += 1) {
      starfishes[i].baseX = nextStars[i].x + (r() - 0.5) * 0.09;
      starfishes[i].baseZ = nextStars[i].z + (r() - 0.5) * 0.09;
      starfishes[i].baseScale = 0.88 + r() * 0.24;
      starfishes[i].phase = r() * Math.PI * 2;
    }
    const nextAnem = pickShuffled(anemAnchors, anemones.length);
    for (let i = 0; i < anemones.length; i += 1) {
      anemones[i].x = nextAnem[i].x + (r() - 0.5) * 0.07;
      anemones[i].z = nextAnem[i].z + (r() - 0.5) * 0.07;
    }
    const nextSnails = pickShuffled(snailAnchors, snails.length);
    for (let i = 0; i < snails.length; i += 1) {
      snails[i].homeX = nextSnails[i].x + (r() - 0.5) * 0.10;
      snails[i].homeZ = nextSnails[i].z + (r() - 0.5) * 0.10;
      snails[i].phase = r() * Math.PI * 2;
    }
    const nextMussels = pickShuffled(musselAnchors, musselClusters.length);
    for (let i = 0; i < musselClusters.length; i += 1) {
      musselClusters[i].x = nextMussels[i].x;
      musselClusters[i].z = nextMussels[i].z;
    }
    for (let i = 0; i < fishes.length; i += 1) {
      const a = r() * Math.PI * 2;
      fishes[i].vx = Math.cos(a) * (fishes[i].isPoolFish ? 0.20 : 0.42);
      fishes[i].vz = Math.sin(a) * (fishes[i].isPoolFish ? 0.20 : 0.42);
    }
    islandProps?.randomizeBoat?.(seed + 17);
  }

  // =========================================================================
  // 每帧更新 7 类真果冻生态行为与夜间夜光自发光（零 GC）
  // =========================================================================
  function update(dt, snap, water, elapsedSec) {
    const sp = snap.speciesVisible || {};
    for (const k of Object.keys(speciesGroups)) {
      speciesGroups[k].visible = Boolean(sp[k] ?? true);
    }

    // 夜间激活海葵球头触手微光 (#ff8ee0) 与贻贝小珍珠微光 (#fff4e0)
    anemoneTentMat.emissiveIntensity = lerp(0.05, 0.92, snap.nightFactor);
    musselPearlMat.emissiveIntensity = lerp(0.06, 1.25, snap.nightFactor);

    for (let i = squishWaves.length - 1; i >= 0; i -= 1) {
      squishWaves[i].age += dt;
      if (squishWaves[i].age > 1.8) squishWaves.splice(i, 1);
    }

    const tideY = snap.tideY;

    // 1. 果冻潮汐小蟹（八足 3.2Hz 交替步态）
    if (speciesGroups.crab.visible) {
      for (let i = 0; i < crabs.length; i += 1) {
        const c = crabs[i];
        c.phase += dt * 0.48 * c.dir;
        const energy = water ? water.sampleWaveEnergy(c.x, c.z) : 0;
        if (energy > 0.14) c.tuck = Math.min(1, c.tuck + dt * 6);
        else c.tuck = Math.max(0, c.tuck - dt * 1.8);

        const roam = Math.sin(c.phase) * 0.22;
        c.x = clamp(c.homeX + roam * 0.72 + c.tuck * 0.12, -SLICE_HALF + 0.32, SLICE_HALF - 0.32);
        c.z = clamp(c.homeZ + Math.cos(c.phase * 0.7) * 0.18 - c.tuck * 0.06, -SLICE_HALF + 0.32, SLICE_HALF - 0.32);
        const gy = evalRawTerrainY(c.x, c.z);

        c.popBounce *= Math.exp(-dt * 5.8);
        const sq = evalSquishAt(c.x, c.z, c.popBounce);
        const breath = Math.sin(elapsedSec * 2.2 + i) * 0.03;
        const cs = 1.18;
        c.root.position.set(c.x, gy + 0.030 + Math.max(0, sq) * 0.045, c.z);
        c.root.rotation.y = Math.atan2(c.dir * Math.cos(c.phase), 0.42);
        c.root.scale.set(cs * (1 + sq * 0.55 + breath), cs * (1 - sq * 0.62 - breath * 0.5), cs * (1 + sq * 0.55 + breath));

        // 奇偶步足交替微抬（3.2Hz）+ 双螯自然轻摆
        const stepWave = Math.sin(elapsedSec * Math.PI * 2 * 3.2 + i * 1.5);
        c.legSets[0].position.y = Math.max(0, stepWave) * 0.011;
        c.legSets[1].position.y = Math.max(0, -stepWave) * 0.011;
        const clawLift = lerp(Math.sin(elapsedSec * 2.4 + i) * 0.009, -0.009, c.tuck);
        c.clawL.position.y = 0.006 + clawLift;
        c.clawR.position.y = 0.006 + clawLift;
        c.worldPos.copy(c.root.position);
      }
    }

    // 2. 立体疣粒果冻海星
    if (speciesGroups.starfish.visible) {
      for (let i = 0; i < starfishes.length; i += 1) {
        const s = starfishes[i];
        const sx = s.baseX + Math.sin(elapsedSec * 0.08 + s.phase) * 0.038;
        const sz = s.baseZ + Math.cos(elapsedSec * 0.07 + s.phase) * 0.038;
        const sy = evalRawTerrainY(sx, sz);
        s.popBounce *= Math.exp(-dt * 5.6);
        const sq = evalSquishAt(sx, sz, s.popBounce);
        const breath = Math.sin(elapsedSec * 1.3 + s.phase) * 0.03;
        const twist = Math.sin((elapsedSec * Math.PI * 2) / 9.0 + s.phase) * 0.07;
        const sc = s.baseScale * 1.15;
        _dummy.position.set(sx, sy + 0.014 + Math.max(0, sq) * 0.035, sz);
        _dummy.rotation.set(twist * 0.5, s.phase + elapsedSec * 0.04, twist);
        _dummy.scale.set(sc * (1 + sq * 0.55 + breath), sc * (1 - sq * 0.48), sc * (1 + sq * 0.55 + breath));
        _dummy.updateMatrix();
        starInst.setMatrixAt(s.idx, _dummy.matrix);
        s.worldPos.copy(_dummy.position);
      }
      starInst.instanceMatrix.needsUpdate = true;
    }

    // 3. 三圈球头夜光果冻海葵（5 基盘 + 125 根球头触手）
    if (speciesGroups.anemone.visible) {
      for (let i = 0; i < anemones.length; i += 1) {
        const a = anemones[i];
        const gy = evalRawTerrainY(a.x, a.z);
        const wY = evalLocalRestWaterY(a.x, a.z, tideY);
        const submerged = wY - gy > 0.02;
        const energy = water ? water.sampleWaveEnergy(a.x, a.z) : 0;
        a.openFactor = lerp(a.openFactor, submerged ? 1.0 : 0.45, 1 - Math.exp(-dt * 3.0));
        a.popBounce *= Math.exp(-dt * 5.6);
        const sq = evalSquishAt(a.x, a.z, a.popBounce);

        const sx = 1.18 * (1 + sq * 0.52);
        const sy = 1.18 * (1 - sq * 0.46);
        _vPos.set(a.x, gy + 0.018 * sy - 0.004, a.z);
        _q.identity();
        _vSc.set(sx, sy, sx);
        _m4.compose(_vPos, _q, _vSc);
        anemBaseInst.setMatrixAt(a.idx, _m4);

        const swayAmp = (0.14 + snap.waveStrength * 0.14 + energy * 0.45) * a.openFactor;
        for (let t = 0; t < a.tentacles.length; t += 1) {
          const tn = a.tentacles[t];
          const s1 = Math.sin(elapsedSec * 2.2 + tn.phase) * swayAmp;
          const openTilt = tn.tilt * a.openFactor;
          _vPos.set(
            a.x + Math.cos(tn.ang) * tn.ring * sx,
            gy + 0.032 * sy - 0.004,
            a.z + Math.sin(tn.ang) * tn.ring * sx,
          );
          _eul.set(Math.sin(tn.ang) * openTilt + s1, 0, -Math.cos(tn.ang) * openTilt + s1 * 0.72);
          _q.setFromEuler(_eul);
          _vSc.set(sx, sy * tn.lenSc, sx);
          _m4.compose(_vPos, _q, _vSc);
          anemTentInst.setMatrixAt(tn.slot, _m4);
        }
        a.worldPos.set(a.x, gy + 0.055, a.z);
      }
      anemBaseInst.instanceMatrix.needsUpdate = true;
      anemTentInst.instanceMatrix.needsUpdate = true;
    }

    // 4. 琥珀对数螺线蜗牛（软体 2.4s 周期伸缩爬行）
    if (speciesGroups.snail.visible) {
      for (let i = 0; i < snails.length; i += 1) {
        const sn = snails[i];
        sn.phase += dt * 0.095;
        const x = sn.homeX + Math.cos(sn.phase) * 0.095;
        const z = sn.homeZ + Math.sin(sn.phase) * 0.095;
        const y = evalRawTerrainY(x, z);
        sn.popBounce *= Math.exp(-dt * 5.8);
        const sq = evalSquishAt(x, z, sn.popBounce);
        const crawlStretch = Math.sin((elapsedSec * Math.PI * 2) / 2.4 + i) * 0.10;
        const sc = 1.24;
        _dummy.position.set(x, y + 0.004 + Math.max(0, sq) * 0.028, z);
        _dummy.rotation.set(0, -sn.phase, 0);
        _dummy.scale.set(
          sc * (1 + sq * 0.45 - crawlStretch * 0.4),
          sc * (1 - sq * 0.45),
          sc * (1 + sq * 0.45 + crawlStretch),
        );
        _dummy.updateMatrix();
        snailInst.setMatrixAt(sn.idx, _dummy.matrix);
        sn.worldPos.copy(_dummy.position);
      }
      snailInst.instanceMatrix.needsUpdate = true;
    }

    // 5. 肋纹虹彩夜光珍珠贻贝簇
    if (speciesGroups.mussel.visible) {
      for (let i = 0; i < musselClusters.length; i += 1) {
        const mc = musselClusters[i];
        const gy = evalRawTerrainY(mc.x, mc.z);
        const wY = evalLocalRestWaterY(mc.x, mc.z, tideY);
        const isWet = wY > gy + 0.02;
        mc.openAng = lerp(mc.openAng, isWet ? 0.25 : 0.0, 1 - Math.exp(-dt * 2.5));
        mc.popBounce *= Math.exp(-dt * 5.8);
        const sq = evalSquishAt(mc.x, mc.z, mc.popBounce);

        const sx = 1.18 * (1 + sq * 0.42);
        const sy = 1.18 * (1 - sq * 0.36);
        for (let v = 0; v < mc.items.length; v += 1) {
          const it = mc.items[v];
          const pulse = isWet ? Math.sin(elapsedSec * 1.05 + it.phase) * 0.045 : 0;

          _vPos.set(mc.x + it.ox * sx, gy + 0.016 * sy, mc.z + it.oz * sx);
          _eul.set(it.rx, it.ry, it.rz);
          _q.setFromEuler(_eul);
          _vSc.set(sx, sy, sx);
          _mParent.compose(_vPos, _q, _vSc);

          // 下瓣深蓝肋壳
          musselValveInst.setMatrixAt(it.baseIndex * 2, _mParent);
          // 上瓣按潮汐与呼吸微张 0°–14°
          _vPos.set(0, 0.005, 0);
          _eul.set(-(mc.openAng + pulse), 0, 0);
          _q.setFromEuler(_eul);
          _vSc.set(1, 1, 1);
          _mLocal.compose(_vPos, _q, _vSc);
          _m4.multiplyMatrices(_mParent, _mLocal);
          musselValveInst.setMatrixAt(it.baseIndex * 2 + 1, _m4);

          // 内部高虹彩珍珠层内衬
          _vPos.set(0, 0.003, 0);
          _q.identity();
          _vSc.set(0.82, 0.42, 0.84);
          _mLocal.compose(_vPos, _q, _vSc);
          _m4.multiplyMatrices(_mParent, _mLocal);
          musselNacreInst.setMatrixAt(it.baseIndex, _m4);

          // 壳内藏有一颗夜间柔和发光的小珍珠
          if (it.hasPearl && mc.openAng > 0.05) {
            _vPos.set(0, 0.008, 0.026);
            _q.identity();
            _vSc.set(1, 1, 1);
            _mLocal.compose(_vPos, _q, _vSc);
            _m4.multiplyMatrices(_mParent, _mLocal);
            musselPearlInst.setMatrixAt(it.baseIndex, _m4);
          } else {
            _m4.compose(_vPos, _q, _zeroScale);
            musselPearlInst.setMatrixAt(it.baseIndex, _m4);
          }
        }
        mc.worldPos.set(mc.x, gy + 0.036, mc.z);
      }
      musselValveInst.instanceMatrix.needsUpdate = true;
      musselNacreInst.instanceMatrix.needsUpdate = true;
      musselPearlInst.instanceMatrix.needsUpdate = true;
    }

    // 6. 透明弹游玻璃小虾（停顿 1.2–3s → 敏捷前冲 0.25s 循环）
    if (speciesGroups.shrimp.visible) {
      for (let i = 0; i < shrimps.length; i += 1) {
        const sh = shrimps[i];
        sh.pauseTimer -= dt;
        const energy = water ? water.sampleWaveEnergy(sh.x, sh.z) : 0;
        if (sh.pauseTimer <= 0 || energy > 0.16) {
          sh.pauseTimer = 1.4 + ((i * 0.73 + elapsedSec) % 1.8);
          const ang = sh.inPool
            ? Math.atan2(mainPool.x - sh.x, mainPool.z - sh.z) + (Math.random() - 0.5) * 2.1
            : Math.atan2(sh.homeX - sh.x, sh.homeZ - sh.z) + (Math.random() - 0.5) * 1.9;
          sh.yaw = ang;
          sh.vx = Math.sin(ang) * (sh.inPool ? 0.34 : 0.62);
          sh.vz = Math.cos(ang) * (sh.inPool ? 0.34 : 0.62);
        }
        sh.vx *= Math.exp(-dt * 4.2);
        sh.vz *= Math.exp(-dt * 4.2);
        sh.x = clamp(sh.x + sh.vx * dt, -SLICE_HALF + 0.32, SLICE_HALF - 0.32);
        sh.z = clamp(sh.z + sh.vz * dt, -SLICE_HALF + 0.32, SLICE_HALF - 0.32);

        if (sh.inPool) {
          const dx = sh.x - mainPool.x;
          const dz = sh.z - mainPool.z;
          const dist = Math.hypot(dx, dz);
          if (dist > mainPool.radius - 0.12) {
            const s = (mainPool.radius - 0.12) / dist;
            sh.x = mainPool.x + dx * s;
            sh.z = mainPool.z + dz * s;
          }
        }
        const gy = evalRawTerrainY(sh.x, sh.z);
        const wY = evalLocalRestWaterY(sh.x, sh.z, tideY);
        const swimY = Math.min(gy + 0.08 + Math.sin(elapsedSec * 2.5 + i) * 0.015, Math.max(gy + 0.025, wY - 0.05));

        sh.popBounce *= Math.exp(-dt * 5.8);
        const sq = evalSquishAt(sh.x, sh.z, sh.popBounce);
        const sc = 1.24;
        _dummy.position.set(sh.x, swimY, sh.z);
        _dummy.rotation.set(0, sh.yaw, 0);
        _dummy.scale.set(sc * (1 + sq * 0.48), sc * (1 - sq * 0.48), sc * (1 + sq * 0.48));
        _dummy.updateMatrix();
        shrimpInst.setMatrixAt(sh.idx, _dummy.matrix);
        sh.worldPos.copy(_dummy.position);
      }
      shrimpInst.instanceMatrix.needsUpdate = true;
    }

    // 7. 彩羽雕塑小鱼群（主池 7 条绕游 + 外海 11 条深水梭巡，6Hz 透明摆尾）
    if (speciesGroups.fish.visible) {
      const bound = SLICE_HALF - 0.42;
      for (let i = 0; i < fishes.length; i += 1) {
        const f = fishes[i];
        let ax = 0;
        let az = 0;

        if (f.isPoolFish) {
          // 主潮池内柔和环形群游
          const dx = f.x - mainPool.x;
          const dz = f.z - mainPool.z;
          const dist = Math.hypot(dx, dz) || 0.001;
          const tangX = -dz / dist;
          const tangZ = dx / dist;
          ax += tangX * 0.35 + (mainPool.x - f.x) * (dist > 0.28 ? 2.4 : 0.4);
          az += tangZ * 0.35 + (mainPool.z - f.z) * (dist > 0.28 ? 2.4 : 0.4);
        } else {
          // 外海 11 条自由 Boids 梭巡（避开浅滩与边界，穿梭于海带与光柱之间）
          let sepX = 0;
          let sepZ = 0;
          let aliX = 0;
          let aliZ = 0;
          let cohX = 0;
          let cohZ = 0;
          let neighbors = 0;
          for (let j = FISH_POOL_N; j < fishes.length; j += 1) {
            if (i === j) continue;
            const o = fishes[j];
            const dx = f.x - o.x;
            const dz = f.z - o.z;
            const d2 = dx * dx + dz * dz;
            if (d2 < 0.85 && d2 > 1e-5) {
              neighbors += 1;
              aliX += o.vx;
              aliZ += o.vz;
              cohX += o.x;
              cohZ += o.z;
              if (d2 < 0.12) {
                const inv = 1 / Math.sqrt(d2);
                sepX += dx * inv;
                sepZ += dz * inv;
              }
            }
          }
          ax += sepX * 0.90;
          az += sepZ * 0.90;
          if (neighbors > 0) {
            ax += (aliX / neighbors - f.vx) * 0.55 + (cohX / neighbors - f.x) * 0.38;
            az += (aliZ / neighbors - f.vz) * 0.55 + (cohZ / neighbors - f.z) * 0.38;
          }
          // 柔和环绕深海巡游中心点 (-1.75, +0.95)
          ax += (-1.75 - f.x) * 0.16;
          az += (0.95 - f.z) * 0.16;

          const floorAhead = evalRawTerrainY(f.x + f.vx * 0.48, f.z + f.vz * 0.48);
          if (tideY - floorAhead < 0.34) {
            ax -= 1.45;
            az += 1.20;
          }
          if (sdSlice2D(f.x, f.z) > -0.46) {
            ax -= Math.sign(f.x) * 1.6;
            az -= Math.sign(f.z) * 1.6;
          }
        }

        const energy = water ? water.sampleWaveEnergy(f.x, f.z) : 0;
        const panic = clamp(energy * 2.2 + snap.turbidity * 0.75, 0, 1.4);
        if (panic > 0.18) {
          ax += Math.cos(elapsedSec * 5 + f.phase) * panic * (f.isPoolFish ? 0.6 : 1.6);
          az += Math.sin(elapsedSec * 5 + f.phase) * panic * (f.isPoolFish ? 0.6 : 1.6);
        }

        f.vx += ax * dt;
        f.vz += az * dt;
        const spd = Math.hypot(f.vx, f.vz);
        const minSpd = f.isPoolFish ? 0.14 : 0.30;
        const maxSpd = f.isPoolFish ? 0.28 + panic * 0.16 : 0.56 + panic * 0.48;
        const targetSpd = clamp(spd, minSpd, maxSpd);
        if (spd > 1e-4) {
          f.vx = (f.vx / spd) * targetSpd;
          f.vz = (f.vz / spd) * targetSpd;
        }

        f.x = clamp(f.x + f.vx * dt, -bound, bound);
        f.z = clamp(f.z + f.vz * dt, -bound, bound);
        if (f.isPoolFish) {
          const dx = f.x - mainPool.x;
          const dz = f.z - mainPool.z;
          const dist = Math.hypot(dx, dz);
          if (dist > mainPool.radius - 0.10) {
            const s = (mainPool.radius - 0.10) / dist;
            f.x = mainPool.x + dx * s;
            f.z = mainPool.z + dz * s;
          }
        }

        const floorY = evalRawTerrainY(f.x, f.z);
        const wY = evalLocalRestWaterY(f.x, f.z, tideY);
        const ceilY = Math.max(floorY + 0.08, wY - 0.10);
        const targetY = f.isPoolFish
          ? clamp(floorY + 0.11 + Math.sin(elapsedSec * 1.4 + f.phase) * 0.03, floorY + 0.05, ceilY)
          : clamp(floorY + f.depthPref + Math.sin(elapsedSec * 1.1 + f.phase) * 0.14, floorY + 0.16, ceilY);
        f.y = lerp(f.y, targetY, 1 - Math.exp(-dt * 4.0));

        f.popBounce *= Math.exp(-dt * 5.8);
        const sq = evalSquishAt(f.x, f.z, f.popBounce);
        const sc = f.baseScale * 1.24;
        const yaw = Math.atan2(f.vx, f.vz);
        _vPos.set(f.x, f.y, f.z);
        _eul.set(0, yaw, 0);
        _q.setFromEuler(_eul);
        _vSc.set(sc * (1 + sq * 0.45), sc * (1 - sq * 0.45), sc * (1 + sq * 0.45));
        _mParent.compose(_vPos, _q, _vSc);
        fishBodyInst.setMatrixAt(f.idx, _mParent);
        fishDorsalInst.setMatrixAt(f.idx, _mParent);

        // 6Hz 飘逸透明尾鳍摆动
        const wagFreq = 6.0 * Math.PI * 2 * (0.75 + spd * 0.85);
        _vPos.set(0, 0, -0.044);
        _eul.set(0, Math.sin(elapsedSec * wagFreq * 0.35 + f.phase) * 0.44, 0);
        _q.setFromEuler(_eul);
        _vSc.set(1, 1, 1);
        _mLocal.compose(_vPos, _q, _vSc);
        _m4.multiplyMatrices(_mParent, _mLocal);
        fishTailInst.setMatrixAt(f.idx, _m4);

        f.worldPos.set(f.x, f.y, f.z);
      }
      fishBodyInst.instanceMatrix.needsUpdate = true;
      fishTailInst.instanceMatrix.needsUpdate = true;
      fishDorsalInst.instanceMatrix.needsUpdate = true;
    }
  }

  /** 暂停态即时同步 7 类生物显隐掩码与海葵/珍珠夜间微光 */
  function syncVisibility(snap) {
    const vis = snap.speciesVisible || {};
    speciesGroups.crab.visible = vis.crab !== false;
    speciesGroups.starfish.visible = vis.starfish !== false;
    speciesGroups.anemone.visible = vis.anemone !== false;
    speciesGroups.snail.visible = vis.snail !== false;
    speciesGroups.mussel.visible = vis.mussel !== false;
    speciesGroups.shrimp.visible = vis.shrimp !== false;
    speciesGroups.fish.visible = vis.fish !== false;
    const n = snap.nightFactor || 0;
    anemoneTentMat.emissiveIntensity = lerp(0.05, 0.92, n);
    musselPearlMat.emissiveIntensity = lerp(0.06, 1.25, n);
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
    syncVisibility,
    update,
    dispose,
  };
}
