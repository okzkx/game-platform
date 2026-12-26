// L2 潮间带八物种博物微缩生态层：7 类低饱和莫兰迪软体生物（小蟹/海星/海葵/蜗牛/贻贝/玻璃虾/Boids 雕塑鱼群）+ 海盗船统一射线拾取、自动潮汐响应、双击全员软弹与随机生态

import * as THREE from 'three';
import { SLICE_HALF, clamp, lerp, sdSlice2D } from './mathNoise.js';
import { TIDEPOOLS, evalBaseTerrainY, evalLocalRestWaterY } from './terrainStrata.js';

export const SPECIES_CATALOG = {
  crab: {
    id: 'crab',
    index: 1,
    color: '#e39a7e',
    cnName: '潮汐小蟹',
    enName: 'Littoral Shore Crab',
    habitat: '礁石与湿沙潮线',
    note: '习惯沿湿润沙线横行巡游，水波涌来时会轻巧缩起螯足并向高处躲避。',
  },
  starfish: {
    id: 'starfish',
    index: 2,
    color: '#d98c8a',
    cnName: '潮池海星',
    enName: 'Tidepool Sea Star',
    habitat: '岩间潮池与浅水沙床',
    note: '五条圆润腕足贴合浅水沙砾与潮池底部缓行，退潮时留在蓄水潮池中静静呼吸。',
  },
  anemone: {
    id: 'anemone',
    index: 3,
    color: '#b49ac4',
    cnName: '紫丁香海葵',
    enName: 'Lilac Beadlet Anemone',
    habitat: '潮池岩壁与水下礁石',
    note: '细软触手随水流轻盈舒展，低潮离水时会收敛花冠以锁住体内水分。',
  },
  snail: {
    id: 'snail',
    index: 4,
    color: '#c9a983',
    cnName: '滨海卷螺',
    enName: 'Periwinkle Coastal Snail',
    habitat: '湿润砂岸与潮池岩缘',
    note: '背负两圈半暖沙色螺旋壳，沿着退潮后尚未风干的岩缘缓慢爬行。',
  },
  mussel: {
    id: 'mussel',
    index: 5,
    color: '#4d6178',
    cnName: '蓝灰贻贝簇',
    enName: 'Intertidal Blue Mussel',
    habitat: '潮间带礁石水线',
    note: '成簇附着于水线礁岩：涨潮浸没时微张双壳滤食，退潮露出水面时紧闭贝壳。',
  },
  shrimp: {
    id: 'shrimp',
    index: 6,
    color: '#f0b48e',
    cnName: '晶透玻璃虾',
    enName: 'Translucent Tide Shrimp',
    habitat: '浅水海草丛与沙底',
    note: '半透明弧形身躯隐匿在摇曳海草间，感知波纹扰动时会以尾扇迅捷向后弹跳。',
  },
  fish: {
    id: 'fish',
    index: 7,
    color: '#9fb6c6',
    cnName: '礁湖银羽鱼',
    enName: 'Lagoon Minnow School',
    habitat: '澄澈中深水与焦散区',
    note: '十尾微缩雕塑小鱼按群游规则穿梭于焦散光影之间，划水搅波时会惊散四游。',
  },
  boat: {
    id: 'boat',
    index: 8,
    color: '#7a5638',
    cnName: '迷你海盗帆船',
    enName: 'Miniature Corsair Sloop',
    habitat: '切片左前深水区',
    note: '弧形木船随实时水面波高与法线自然横纵摇摆，入夜后船尾点起一盏暖金小灯。',
  },
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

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

/** 构造纺锤形微缩雕塑小鱼几何（含自然叉尾与背鳍轮廓） */
function createMinnowGeometry() {
  const geo = new THREE.SphereGeometry(0.024, 12, 8);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i += 1) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    // 沿 +Z 为鱼头、-Z 为鱼尾拉长成 0.11 纺锤体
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

  // 按物种分组，便于 8 个胶囊按钮独立显隐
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

  // 所有可点击拾取目标集合（每项含 id, getWorldPos, hitRadius, onClickPop）
  const pickTargets = [];

  // 全局软体弹性状态（供双击全员压扁回弹使用）
  const squishWaves = [];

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
  // 1. 潮汐小蟹 ×3（体宽 ~0.12，低饱和粉橘 #e39a7e，潮线横行巡游、浪来缩螯避让）
  // =========================================================================
  const crabMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#e39a7e', roughness: 0.44, envMapIntensity: 0.65 }),
  );
  const crabDarkMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#3b2b27', roughness: 0.32 }),
  );
  jellySpring.injectMaterial(crabMat, { cacheTag: 'gp-eco-crab-v1' });
  jellySpring.injectMaterial(crabDarkMat, { cacheTag: 'gp-eco-crab-eye-v1' });

  const crabBodyGeo = trackGeo(new THREE.SphereGeometry(0.044, 12, 9));
  crabBodyGeo.scale(1.22, 0.56, 0.92);
  const crabClawGeo = trackGeo(new THREE.SphereGeometry(0.017, 7, 6));
  crabClawGeo.scale(1.3, 0.85, 0.85);
  const crabLegGeo = trackGeo(new THREE.CylinderGeometry(0.0042, 0.003, 0.042, 5));
  const crabEyeGeo = trackGeo(new THREE.SphereGeometry(0.0068, 6, 5));

  const crabs = [];
  const crabSeeds = [
    { x: 0.58, z: 0.72, dir: 1 },
    { x: 1.05, z: 1.56, dir: -1 },
    { x: 0.16, z: -1.18, dir: 1 },
  ];

  for (let i = 0; i < crabSeeds.length; i += 1) {
    const root = new THREE.Group();
    const shell = new THREE.Mesh(crabBodyGeo, crabMat);
    shell.castShadow = true;
    shell.customDepthMaterial = jellySpring.sharedDepthMaterial;
    root.add(shell);

    for (let s = -1; s <= 1; s += 2) {
      const eye = new THREE.Mesh(crabEyeGeo, crabDarkMat);
      eye.position.set(s * 0.019, 0.025, 0.028);
      root.add(eye);
      for (let l = 0; l < 3; l += 1) {
        const leg = new THREE.Mesh(crabLegGeo, crabMat);
        leg.position.set(s * 0.048, -0.006, -0.016 + l * 0.016);
        leg.rotation.z = s * 1.05;
        root.add(leg);
      }
    }
    const clawL = new THREE.Mesh(crabClawGeo, crabMat);
    clawL.position.set(-0.046, 0.004, 0.042);
    const clawR = new THREE.Mesh(crabClawGeo, crabMat);
    clawR.position.set(0.046, 0.004, 0.042);
    root.add(clawL, clawR);

    speciesGroups.crab.add(root);
    const cRec = {
      root,
      clawL,
      clawR,
      homeX: crabSeeds[i].x,
      homeZ: crabSeeds[i].z,
      x: crabSeeds[i].x,
      z: crabSeeds[i].z,
      phase: i * 2.1,
      dir: crabSeeds[i].dir,
      tuck: 0,
      popBounce: 0,
      worldPos: new THREE.Vector3(),
    };
    crabs.push(cRec);
    pickTargets.push({
      id: 'crab',
      hitRadius: 0.24,
      isVisible: () => speciesGroups.crab.visible,
      getWorldPos: () => cRec.worldPos,
      onPick: () => { cRec.popBounce = 0.55; cRec.tuck = 1.0; },
    });
  }

  // =========================================================================
  // 2. 潮池海星 ×4（直径 ~0.135，灰玫粉 #d98c8a / #e2a296，潮池与浅滩慢爬）
  // =========================================================================
  const starGeo = trackGeo(createStarfishGeometry());
  const starMatA = trackMat(
    new THREE.MeshStandardMaterial({ color: '#d98c8a', roughness: 0.48, envMapIntensity: 0.6 }),
  );
  const starMatB = trackMat(
    new THREE.MeshStandardMaterial({ color: '#df9d8f', roughness: 0.48, envMapIntensity: 0.6 }),
  );
  jellySpring.injectMaterial(starMatA, { cacheTag: 'gp-eco-star-a-v1' });
  jellySpring.injectMaterial(starMatB, { cacheTag: 'gp-eco-star-b-v1' });

  const starSeeds = [
    { x: TIDEPOOLS[0].x - 0.10, z: TIDEPOOLS[0].z + 0.06, sc: 1.0 },
    { x: TIDEPOOLS[1].x + 0.06, z: TIDEPOOLS[1].z - 0.05, sc: 0.92 },
    { x: -0.32, z: 1.48, sc: 1.06 },
    { x: -0.82, z: -0.58, sc: 0.95 },
  ];
  const starfishes = [];
  for (let i = 0; i < starSeeds.length; i += 1) {
    const s = starSeeds[i];
    const mesh = new THREE.Mesh(starGeo, i % 2 === 0 ? starMatA : starMatB);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.customDepthMaterial = jellySpring.sharedDepthMaterial;
    speciesGroups.starfish.add(mesh);
    const rec = {
      mesh,
      baseX: s.x,
      baseZ: s.z,
      baseScale: s.sc,
      phase: i * 1.7,
      popBounce: 0,
      worldPos: new THREE.Vector3(),
    };
    starfishes.push(rec);
    pickTargets.push({
      id: 'starfish',
      hitRadius: 0.23,
      isVisible: () => speciesGroups.starfish.visible,
      getWorldPos: () => rec.worldPos,
      onPick: () => { rec.popBounce = 0.55; },
    });
  }

  // =========================================================================
  // 3. 紫丁香海葵 ×4（直径 ~0.11，#b49ac4 圆柱基盘 + 16 根摇曳触手，退潮略收敛）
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

  const anemSeeds = [
    { x: TIDEPOOLS[0].x + 0.16, z: TIDEPOOLS[0].z - 0.12 },
    { x: TIDEPOOLS[1].x - 0.12, z: TIDEPOOLS[1].z + 0.10 },
    { x: -0.22, z: 2.08 },
    { x: -0.96, z: -0.18 },
  ];
  const anemones = [];
  for (let i = 0; i < anemSeeds.length; i += 1) {
    const a = anemSeeds[i];
    const root = new THREE.Group();
    const base = new THREE.Mesh(anemBaseGeo, anemoneBaseMat);
    base.position.y = 0.014;
    root.add(base);

    const tentacles = [];
    for (let t = 0; t < 16; t += 1) {
      const ring = t < 6 ? 0.012 : 0.024;
      const ang = (t / (t < 6 ? 6 : 10)) * Math.PI * 2 + (t >= 6 ? 0.3 : 0);
      const tm = new THREE.Mesh(anemTentGeo, anemoneTipMat);
      tm.position.set(Math.cos(ang) * ring, 0.024, Math.sin(ang) * ring);
      const tilt = t < 6 ? 0.28 : 0.56;
      root.add(tm);
      tentacles.push({ mesh: tm, ang, tilt, phase: t * 0.7 + i });
    }

    speciesGroups.anemone.add(root);
    const rec = {
      root,
      tentacles,
      x: a.x,
      z: a.z,
      openFactor: 1,
      popBounce: 0,
      worldPos: new THREE.Vector3(),
    };
    anemones.push(rec);
    pickTargets.push({
      id: 'anemone',
      hitRadius: 0.22,
      isVisible: () => speciesGroups.anemone.visible,
      getWorldPos: () => rec.worldPos,
      onPick: () => { rec.popBounce = 0.55; },
    });
  }

  // =========================================================================
  // 4. 滨海卷螺 ×4（长 ~0.068，暖沙螺旋壳 #c9a983 + 软体足，湿沙岩缘缓慢爬行）
  // =========================================================================
  const snailShellMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#c9a983', roughness: 0.46, envMapIntensity: 0.65 }),
  );
  const snailFootMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#b5a28c', roughness: 0.52, envMapIntensity: 0.5 }),
  );
  jellySpring.injectMaterial(snailShellMat, { cacheTag: 'gp-eco-snail-shell-v1' });
  jellySpring.injectMaterial(snailFootMat, { cacheTag: 'gp-eco-snail-foot-v1' });

  const snailFootGeo = trackGeo(new THREE.CapsuleGeometry(0.010, 0.036, 4, 7));
  snailFootGeo.rotateX(Math.PI / 2);
  const snailShellWhorlA = trackGeo(new THREE.SphereGeometry(0.022, 9, 8));
  const snailShellWhorlB = trackGeo(new THREE.SphereGeometry(0.014, 8, 7));
  const snailShellTip = trackGeo(new THREE.ConeGeometry(0.009, 0.018, 7));

  const snailSeeds = [
    { x: 1.98, z: 0.58 },
    { x: 1.25, z: 1.38 },
    { x: 0.78, z: 2.08 },
    { x: 0.36, z: -0.78 },
  ];
  const snails = [];
  for (let i = 0; i < snailSeeds.length; i += 1) {
    const s = snailSeeds[i];
    const root = new THREE.Group();
    const foot = new THREE.Mesh(snailFootGeo, snailFootMat);
    foot.position.y = 0.010;
    const wA = new THREE.Mesh(snailShellWhorlA, snailShellMat);
    wA.position.set(0, 0.024, -0.004);
    const wB = new THREE.Mesh(snailShellWhorlB, snailShellMat);
    wB.position.set(0.012, 0.030, -0.012);
    const tip = new THREE.Mesh(snailShellTip, snailShellMat);
    tip.position.set(0.020, 0.034, -0.016);
    tip.rotation.z = -0.9;
    root.add(foot, wA, wB, tip);
    speciesGroups.snail.add(root);

    const rec = {
      root,
      homeX: s.x,
      homeZ: s.z,
      phase: i * 1.9,
      popBounce: 0,
      worldPos: new THREE.Vector3(),
    };
    snails.push(rec);
    pickTargets.push({
      id: 'snail',
      hitRadius: 0.21,
      isVisible: () => speciesGroups.snail.visible,
      getWorldPos: () => rec.worldPos,
      onPick: () => { rec.popBounce = 0.55; },
    });
  }

  // =========================================================================
  // 5. 蓝灰贻贝簇 ×3（每簇 7 只长卵双壳，#4d6178 微金属光泽，涨潮张开 14° / 退潮紧闭）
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

  const musselClustersData = [
    { x: 0.24, z: -1.78 },
    { x: 1.24, z: 0.78 },
    { x: -0.02, z: 1.72 },
  ];
  const musselClusters = [];
  for (let c = 0; c < musselClustersData.length; c += 1) {
    const mc = musselClustersData[c];
    const clusterGrp = new THREE.Group();
    const valves = [];
    const r = mulberry32(7851 + c * 31);
    for (let k = 0; k < 7; k += 1) {
      const ang = (k / 7) * Math.PI * 2 + r() * 0.4;
      const dist = k === 0 ? 0 : 0.028 + r() * 0.032;
      const pair = new THREE.Group();
      pair.position.set(Math.cos(ang) * dist, 0.012, Math.sin(ang) * dist);
      pair.rotation.set(-0.22 - r() * 0.25, ang, (r() - 0.5) * 0.3);

      const botValve = new THREE.Mesh(valveGeo, musselShellMat);
      const topPivot = new THREE.Group();
      const topValve = new THREE.Mesh(valveGeo, musselShellMat);
      topValve.position.y = 0.004;
      const innerMeat = new THREE.Mesh(valveGeo, musselInnerMat);
      innerMeat.scale.set(0.75, 0.4, 0.8);
      innerMeat.position.y = 0.002;
      topPivot.add(topValve);
      pair.add(botValve, innerMeat, topPivot);
      clusterGrp.add(pair);
      valves.push({ topPivot, phase: k * 0.9 });
    }
    speciesGroups.mussel.add(clusterGrp);
    const rec = {
      group: clusterGrp,
      valves,
      x: mc.x,
      z: mc.z,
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
  // 6. 晶透玻璃虾 ×4（长 ~0.072，半透明珊瑚杏 #f0b48e，海草旁游弋受波弹退）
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

  const shrimpSegGeo = trackGeo(new THREE.CapsuleGeometry(0.009, 0.028, 4, 7));
  shrimpSegGeo.rotateX(Math.PI / 2);
  const shrimpAntGeo = trackGeo(new THREE.CylinderGeometry(0.0012, 0.0012, 0.048, 4));
  shrimpAntGeo.rotateX(Math.PI / 2);

  const shrimpSeeds = [
    { x: -1.42, z: -0.52 },
    { x: -0.82, z: 1.88 },
    { x: -2.02, z: 0.42 },
    { x: -0.52, z: 0.34 },
  ];
  const shrimps = [];
  for (let i = 0; i < shrimpSeeds.length; i += 1) {
    const sh = shrimpSeeds[i];
    const root = new THREE.Group();
    const front = new THREE.Mesh(shrimpSegGeo, shrimpMat);
    front.position.set(0, 0.004, 0.010);
    const rear = new THREE.Mesh(shrimpSegGeo, shrimpMat);
    rear.scale.set(0.82, 0.82, 0.9);
    rear.position.set(0, -0.002, -0.014);
    rear.rotation.x = 0.35;
    const antL = new THREE.Mesh(shrimpAntGeo, shrimpMat);
    antL.position.set(-0.009, 0.005, 0.038);
    antL.rotation.y = -0.28;
    const antR = new THREE.Mesh(shrimpAntGeo, shrimpMat);
    antR.position.set(0.009, 0.005, 0.038);
    antR.rotation.y = 0.28;
    root.add(front, rear, antL, antR);
    speciesGroups.shrimp.add(root);

    const rec = {
      root,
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
      hitRadius: 0.22,
      isVisible: () => speciesGroups.shrimp.visible,
      getWorldPos: () => rec.worldPos,
      onPick: () => { rec.popBounce = 0.55; rec.dartCooldown = 0.01; },
    });
  }

  // =========================================================================
  // 7. 礁湖银羽雕塑小鱼群 ×10（单鱼长 ~0.11，Physical 微清漆，Boids 群游 + 遇浪惊散）
  // =========================================================================
  const fishBodyGeo = trackGeo(createMinnowGeometry());
  const fishTailGeo = trackGeo(new THREE.ConeGeometry(0.018, 0.032, 4));
  fishTailGeo.rotateX(Math.PI / 2);
  fishTailGeo.scale(0.32, 1.0, 1.0);
  fishTailGeo.translate(0, 0, -0.016);

  const fishWarmMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: '#e08a6a',
      roughness: 0.35,
      metalness: 0.0,
      clearcoat: 0.32,
      clearcoatRoughness: 0.35,
      envMapIntensity: 0.8,
    }),
  );
  const fishSilverMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: '#9fb6c6',
      roughness: 0.34,
      metalness: 0.04,
      clearcoat: 0.35,
      clearcoatRoughness: 0.32,
      envMapIntensity: 0.85,
    }),
  );
  jellySpring.injectMaterial(fishWarmMat, { cacheTag: 'gp-eco-fish-warm-v1' });
  jellySpring.injectMaterial(fishSilverMat, { cacheTag: 'gp-eco-fish-silver-v1' });

  const FISH_COUNT = 10;
  const fishes = [];
  const randFish = mulberry32(7891);
  for (let i = 0; i < FISH_COUNT; i += 1) {
    const mat = i % 3 === 0 ? fishWarmMat : fishSilverMat;
    const root = new THREE.Group();
    const body = new THREE.Mesh(fishBodyGeo, mat);
    body.castShadow = true;
    body.customDepthMaterial = jellySpring.sharedDepthMaterial;
    const tailPivot = new THREE.Group();
    tailPivot.position.set(0, 0, -0.045);
    const tail = new THREE.Mesh(fishTailGeo, mat);
    tailPivot.add(tail);
    root.add(body, tailPivot);
    speciesGroups.fish.add(root);

    const a = randFish() * Math.PI * 2;
    const fx = -1.65 + (randFish() - 0.5) * 1.4;
    const fz = 0.65 + (randFish() - 0.5) * 1.6;
    const rec = {
      root,
      tailPivot,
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
      hitRadius: 0.23,
      isVisible: () => speciesGroups.fish.visible,
      getWorldPos: () => rec.worldPos,
      onPick: () => { rec.popBounce = 0.55; },
    });
  }

  // 把 #8 海盗船纳入同一套射线点选表
  pickTargets.push({
    id: 'boat',
    hitRadius: 0.42,
    isVisible: () => Boolean(islandProps?.getBoatInfo?.()?.visible),
    getWorldPos: () => islandProps.getBoatInfo().worldPos,
    onPick: () => { islandProps?.triggerBoatSquish?.(); },
  });

  // =========================================================================
  // 射线点击拾取（含果冻逆形变补偿，优先命中离相机最近的物种）
  // =========================================================================
  const _pt = new THREE.Vector3();
  const _undefRay = new THREE.Ray();

  function pickSpecies(ray) {
    _undefRay.origin.copy(ray.origin);
    _undefRay.direction.copy(ray.direction);

    let bestTarget = null;
    let bestDist = Infinity;

    for (let i = 0; i < pickTargets.length; i += 1) {
      const t = pickTargets[i];
      if (!t.isVisible()) continue;
      const wp = t.getWorldPos();
      const distToRay = _undefRay.distanceSqToPoint(wp);
      const r2 = t.hitRadius * t.hitRadius;
      if (distToRay <= r2) {
        const camDist = _undefRay.origin.distanceToSquared(wp);
        if (camDist < bestDist) {
          bestDist = camDist;
          bestTarget = t;
        }
      }
    }

    if (!bestTarget) return null;
    bestTarget.onPick?.();
    const meta = SPECIES_CATALOG[bestTarget.id];
    return {
      ...meta,
      worldPos: _pt.copy(bestTarget.getWorldPos()).clone(),
    };
  }

  /** 随机生态重排（在各自合理生境范围内刷新分布与鱼群游向） */
  function randomize(seed) {
    const r = mulberry32(seed);
    for (let i = 0; i < crabs.length; i += 1) {
      crabs[i].phase = r() * Math.PI * 2;
      crabs[i].dir = r() > 0.5 ? 1 : -1;
    }
    for (let i = 0; i < starfishes.length; i += 1) {
      starfishes[i].phase = r() * Math.PI * 2;
      starfishes[i].mesh.rotation.y = r() * Math.PI * 2;
    }
    for (let i = 0; i < snails.length; i += 1) {
      snails[i].phase = r() * Math.PI * 2;
    }
    for (let i = 0; i < shrimps.length; i += 1) {
      shrimps[i].yaw = r() * Math.PI * 2;
      shrimps[i].x = shrimps[i].homeX + (r() - 0.5) * 0.25;
      shrimps[i].z = shrimps[i].homeZ + (r() - 0.5) * 0.25;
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
  // 每帧更新 7 类微缩生态行为（热循环零临时对象分配）
  // =========================================================================
  function update(dt, snap, water, elapsedSec) {
    const sp = snap.speciesVisible || {};
    for (const k of Object.keys(speciesGroups)) {
      speciesGroups[k].visible = Boolean(sp[k] ?? true);
    }

    // 更新双击涟漪软弹波
    for (let i = squishWaves.length - 1; i >= 0; i -= 1) {
      squishWaves[i].age += dt;
      if (squishWaves[i].age > 1.8) squishWaves.splice(i, 1);
    }

    const tideY = snap.tideY;

    // 1. 小蟹：沿湿沙巡游，水波能量高时缩螯避让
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
        c.root.position.set(c.x, gy + 0.022 + Math.max(0, sq) * 0.04, c.z);
        c.root.rotation.y = Math.atan2(c.dir * Math.cos(c.phase), 0.4) + Math.sin(elapsedSec * 9.0) * 0.05;
        c.root.scale.set(1 + sq * 0.5 + breath, 1 - sq * 0.6 - breath * 0.5, 1 + sq * 0.5 + breath);

        const clawLift = lerp(Math.sin(elapsedSec * 2.4 + i) * 0.008, -0.008, c.tuck);
        c.clawL.position.y = 0.005 + clawLift;
        c.clawR.position.y = 0.005 + clawLift;
        c.worldPos.copy(c.root.position);
      }
    }

    // 2. 海星：潮池与浅沙缓爬呼吸
    if (speciesGroups.starfish.visible) {
      for (let i = 0; i < starfishes.length; i += 1) {
        const s = starfishes[i];
        const sx = s.baseX + Math.sin(elapsedSec * 0.08 + s.phase) * 0.045;
        const sz = s.baseZ + Math.cos(elapsedSec * 0.07 + s.phase) * 0.045;
        const sy = evalBaseTerrainY(sx, sz);
        s.popBounce *= Math.exp(-dt * 5.8);
        const sq = evalSquishAt(sx, sz, s.popBounce);
        const breath = Math.sin(elapsedSec * 1.3 + s.phase) * 0.03;
        s.mesh.position.set(sx, sy + 0.011 + Math.max(0, sq) * 0.03, sz);
        s.mesh.rotation.y = s.phase + elapsedSec * 0.04;
        const sc = s.baseScale;
        s.mesh.scale.set(sc * (1 + sq * 0.5 + breath), sc * (1 - sq * 0.45), sc * (1 + sq * 0.5 + breath));
        s.worldPos.copy(s.mesh.position);
      }
    }

    // 3. 海葵：水下摇曳舒展，退潮暴露时略微收敛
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

        a.root.position.set(a.x, gy - 0.004, a.z);
        a.root.scale.set(1 + sq * 0.5, 1 - sq * 0.45, 1 + sq * 0.5);
        const swayAmp = (0.14 + energy * 0.45) * a.openFactor;
        for (let t = 0; t < a.tentacles.length; t += 1) {
          const tn = a.tentacles[t];
          const s1 = Math.sin(elapsedSec * 2.1 + tn.phase) * swayAmp;
          const openTilt = tn.tilt * a.openFactor;
          tn.mesh.rotation.set(Math.sin(tn.ang) * openTilt + s1, 0, -Math.cos(tn.ang) * openTilt + s1 * 0.7);
        }
        a.worldPos.set(a.x, gy + 0.04, a.z);
      }
    }

    // 4. 滨海卷螺：沿湿沙岩缘缓慢冥想爬行
    if (speciesGroups.snail.visible) {
      for (let i = 0; i < snails.length; i += 1) {
        const sn = snails[i];
        sn.phase += dt * 0.11;
        const x = sn.homeX + Math.cos(sn.phase) * 0.10;
        const z = sn.homeZ + Math.sin(sn.phase) * 0.10;
        const y = evalBaseTerrainY(x, z);
        sn.popBounce *= Math.exp(-dt * 6.0);
        const sq = evalSquishAt(x, z, sn.popBounce);
        sn.root.position.set(x, y + 0.004 + Math.max(0, sq) * 0.025, z);
        sn.root.rotation.y = -sn.phase;
        sn.root.scale.set(1 + sq * 0.45, 1 - sq * 0.45, 1 + sq * 0.45);
        sn.worldPos.copy(sn.root.position);
      }
    }

    // 5. 蓝灰贻贝簇：真实响应自动潮汐水位，浸没滤食微张 14° / 退潮暴露紧闭
    if (speciesGroups.mussel.visible) {
      for (let i = 0; i < musselClusters.length; i += 1) {
        const mc = musselClusters[i];
        const gy = evalBaseTerrainY(mc.x, mc.z);
        const wY = evalLocalRestWaterY(mc.x, mc.z, tideY);
        const isWet = wY > gy + 0.025;
        const targetOpen = isWet ? 0.24 : 0.0; // ~14° 滤食张角
        mc.openAng = lerp(mc.openAng, targetOpen, 1 - Math.exp(-dt * 2.5));
        mc.popBounce *= Math.exp(-dt * 6.0);
        const sq = evalSquishAt(mc.x, mc.z, mc.popBounce);

        mc.group.position.set(mc.x, gy + 0.002, mc.z);
        mc.group.scale.set(1 + sq * 0.4, 1 - sq * 0.35, 1 + sq * 0.4);
        for (let v = 0; v < mc.valves.length; v += 1) {
          const vl = mc.valves[v];
          const pulse = isWet ? Math.sin(elapsedSec * 1.4 + vl.phase) * 0.035 : 0;
          vl.topPivot.rotation.x = -(mc.openAng + pulse);
        }
        mc.worldPos.set(mc.x, gy + 0.03, mc.z);
      }
    }

    // 6. 晶透玻璃虾：浅水游弋，感知波纹触发后弹躲避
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
        // 缓回海草家园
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
        sh.root.position.set(sh.x, swimY, sh.z);
        sh.root.rotation.y = sh.yaw;
        sh.root.scale.set(1 + sq * 0.45, 1 - sq * 0.45, 1 + sq * 0.45);
        sh.worldPos.copy(sh.root.position);
      }
    }

    // 7. 礁湖银羽雕塑小鱼群：Boids 分离/对齐/凝聚 + 边界柔避 + 遇波惊散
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

        // 柔和拉向深水区中心 (-1.75, 0.95) 并远离浅滩与切片边壁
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

        // 划水高波能或泥沙浑浊时加速受惊游散
        const energy = water ? water.sampleWaveEnergy(f.x, f.z) : 0;
        const panic = clamp(energy * 2.2 + snap.turbidity * 0.8, 0, 1.4);
        if (panic > 0.18) {
          ax += Math.cos(elapsedSec * 5 + f.phase) * panic * 1.6;
          az += Math.sin(elapsedSec * 5 + f.phase) * panic * 1.6;
        }

        f.vx += ax * dt;
        f.vz += az * dt;
        const spd = Math.hypot(f.vx, f.vz);
        const minSpd = 0.28;
        const maxSpd = 0.52 + panic * 0.48;
        if (spd > 1e-4) {
          const targetSpd = clamp(spd, minSpd, maxSpd);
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
        f.root.position.set(f.x, f.y, f.z);
        f.root.rotation.y = Math.atan2(f.vx, f.vz);
        const sc = f.baseScale;
        f.root.scale.set(sc * (1 + sq * 0.4), sc * (1 - sq * 0.4), sc * (1 + sq * 0.4));

        // 连续摆尾频次随泳速加快
        const wagFreq = 7.5 + spd * 11.0;
        f.tailPivot.rotation.y = Math.sin(elapsedSec * wagFreq + f.phase) * 0.42;
        f.worldPos.copy(f.root.position);
      }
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
