/**
 * L1 飞行器多部件装配工厂（3 架玩家战机 + 3 类敌机 + 3D 机库黄铜转台）
 * 职责边界：严格使用 mirrorGeometryX 显式翻转对称翼/尾撑绕序，零负行列式缩放；
 * 每架战机均具备多部件机身/黄铜引擎罩/可动副翼尾舵/无描边「黄铜桨盘金弧」旋转桨盘与保 Alpha 加力喷焰。
 */
import * as THREE from 'three';
import { configureAdditiveAlphaSafe } from './skyMath.js';
import {
  attachOutlineNormals,
  createBrassPropDiscTexture,
  createInkOutlineMaterial,
  createRivetedPanelTexture,
  createToonMaterial,
  mergeStaticParts,
  mirrorGeometryX,
  SKY_PALETTE,
} from './nprPipeline.js';

/** 3 架玩家可选螺旋桨战机差异化参数正本 */
export const PLANE_CONFIGS = [
  {
    id: 'kestrel',
    name: '红隼 Mk.IV',
    subtitle: '均衡双翼王牌机',
    tagline: '猩红涂装 · 黄铜机罩 · 敏捷桶滚',
    wingspan: 4.0,
    cruiseSpeed: 38,
    boostSpeed: 64,
    brakeSpeed: 22,
    turnRate: 1.14,
    maxHp: 100,
    gunBarrels: [
      [-0.36, 0.24, -1.65],
      [0.36, 0.24, -1.65],
    ],
    gunCooldown: 0.085,
    gunDamage: 14,
    gunHeatPerShot: 0.042,
    missileVolley: 1,
    maxMissiles: 6,
    rollCooldown: 1.75,
    boostDrain: 0.34,
    wingTips: [
      [-1.98, 0.42, -0.15],
      [1.98, 0.42, -0.15],
    ],
    statBars: { speed: 78, firepower: 74, agility: 92 },
  },
  {
    id: 'anvil',
    name: '铁砧重炮艇',
    subtitle: '重甲三翼火力堡垒',
    tagline: '军绿铆钉 · 四联重炮 · 三发齐射飞弹',
    wingspan: 4.4,
    cruiseSpeed: 33,
    boostSpeed: 55,
    brakeSpeed: 20,
    turnRate: 0.9,
    maxHp: 145,
    gunBarrels: [
      [-1.18, -0.05, -0.95],
      [-0.86, -0.05, -1.05],
      [0.86, -0.05, -1.05],
      [1.18, -0.05, -0.95],
    ],
    gunCooldown: 0.115,
    gunDamage: 12,
    gunHeatPerShot: 0.052,
    missileVolley: 3,
    maxMissiles: 8,
    rollCooldown: 2.35,
    boostDrain: 0.38,
    wingTips: [
      [-2.18, 0.52, -0.1],
      [2.18, 0.52, -0.1],
    ],
    statBars: { speed: 62, firepower: 98, agility: 68 },
  },
  {
    id: 'swallow',
    name: '银燕拦截机',
    subtitle: '双尾撑流线竞速机',
    tagline: '银蓝涂装 · 推进尾桨 · 极限加力冲刺',
    wingspan: 3.65,
    cruiseSpeed: 44,
    boostSpeed: 76,
    brakeSpeed: 25,
    turnRate: 1.06,
    maxHp: 85,
    gunBarrels: [
      [-0.28, -0.06, -1.95],
      [0.28, -0.06, -1.95],
    ],
    gunCooldown: 0.068,
    gunDamage: 13,
    gunHeatPerShot: 0.036,
    missileVolley: 2,
    maxMissiles: 6,
    rollCooldown: 1.45,
    boostDrain: 0.24,
    wingTips: [
      [-1.82, 0.06, 0.22],
      [1.82, 0.06, 0.22],
    ],
    statBars: { speed: 98, firepower: 76, agility: 88 },
  },
];

export function getPlaneConfig(id) {
  return PLANE_CONFIGS.find((c) => c.id === id) || PLANE_CONFIGS[0];
}

/** 创建带翼型厚度的单侧右机翼基础几何体（左侧经 mirrorGeometryX 自动镜像翻转绕序） */
function createRightWingGeo(halfSpan, chord, thickness, sweepZ = 0, dihedralY = 0) {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.quadraticCurveTo(chord * 0.28, thickness * 0.72, chord * 0.7, thickness * 0.28);
  shape.lineTo(chord, 0);
  shape.quadraticCurveTo(chord * 0.48, -thickness * 0.32, 0, 0);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: halfSpan,
    bevelEnabled: true,
    bevelSegments: 1,
    steps: 2,
    bevelSize: 0.025,
    bevelThickness: 0.04,
  });
  // Extrude 沿 +Z 挤出，旋转至 +X 展向、前缘朝 -Z
  geo.rotateY(Math.PI / 2);
  geo.translate(0, 0, -chord * 0.42);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const spanT = Math.max(0, x / Math.max(0.1, halfSpan));
    const taper = 1.0 - spanT * 0.22;
    pos.setXYZ(i, x, y * (1.0 - spanT * 0.28) + spanT * dihedralY, z * taper + spanT * sweepZ);
  }
  geo.computeVertexNormals();
  attachOutlineNormals(geo);
  return geo;
}

/** 创建流线 Lathe 机身（沿 -Z 机头至 +Z 机尾） */
function createFuselageLathe(radiiPoints, radialSegs = 12) {
  const pts = radiiPoints.map(([r, z]) => new THREE.Vector2(r, z));
  const geo = new THREE.LatheGeometry(pts, radialSegs);
  // Lathe 绕 Y 轴，旋至机头朝 -Z
  geo.rotateX(-Math.PI / 2);
  geo.computeVertexNormals();
  attachOutlineNormals(geo);
  return geo;
}

/** 构造共用核心记忆点「黄铜桨盘金弧」旋转螺旋桨组件（无描边，3 叶实体桨 + 半透金弧桨盘） */
function createPropellerAssembly(radius, propDiscMat, bladeMat, hubMat, disposables) {
  const root = new THREE.Group();
  const hubGeo = new THREE.ConeGeometry(radius * 0.22, radius * 0.48, 10);
  hubGeo.rotateX(-Math.PI / 2);
  const hub = new THREE.Mesh(hubGeo, hubMat);
  hub.position.z = -radius * 0.14;
  root.add(hub);

  const bladeGeo = new THREE.BoxGeometry(radius * 0.14, radius * 0.92, 0.035);
  bladeGeo.translate(0, radius * 0.46, 0);
  for (let i = 0; i < 3; i++) {
    const b = new THREE.Mesh(bladeGeo, bladeMat);
    b.rotation.z = (i * Math.PI * 2) / 3;
    b.rotation.y = 0.28;
    root.add(b);
  }

  // 半透明金弧高速旋转桨盘（严禁描边）
  const discGeo = new THREE.CircleGeometry(radius * 1.05, 24);
  const disc = new THREE.Mesh(discGeo, propDiscMat);
  disc.position.z = -0.02;
  disc.renderOrder = 4;
  root.add(disc);

  disposables.push(hubGeo, bladeGeo, discGeo);
  return { root, disc };
}

/** 构造保 Alpha 加力尾焰锥（加力时拉长脉动） */
function createAfterburnerFlame(disposables) {
  const group = new THREE.Group();
  const outerGeo = new THREE.ConeGeometry(0.24, 1.85, 10, 1, true);
  outerGeo.rotateX(Math.PI / 2);
  outerGeo.translate(0, 0, 0.92);

  const innerGeo = new THREE.ConeGeometry(0.13, 1.15, 8, 1, true);
  innerGeo.rotateX(Math.PI / 2);
  innerGeo.translate(0, 0, 0.56);

  const outerMat = configureAdditiveAlphaSafe(
    new THREE.MeshBasicMaterial({ color: '#ff8e24', opacity: 0.78, side: THREE.DoubleSide }),
  );
  const innerMat = configureAdditiveAlphaSafe(
    new THREE.MeshBasicMaterial({ color: '#fff4c2', opacity: 0.92, side: THREE.DoubleSide }),
  );

  const outer = new THREE.Mesh(outerGeo, outerMat);
  const inner = new THREE.Mesh(innerGeo, innerMat);
  outer.renderOrder = 6;
  inner.renderOrder = 7;
  group.add(outer, inner);
  disposables.push(outerGeo, innerGeo, outerMat, innerMat);
  return group;
}

/** 创建可动翼舵控制面（左右副翼 + 升降舵 + 方向舵） */
function createControlSurfaces(spec, toonMat, inkMat, disposables) {
  const parts = { aileronL: null, aileronR: null, elevator: null, rudder: null };

  const ailGeoR = new THREE.BoxGeometry(spec.aileronW, 0.055, 0.22);
  attachOutlineNormals(ailGeoR);
  const ailGeoL = mirrorGeometryX(ailGeoR);

  const makeCtrl = (geo, pos) => {
    const g = new THREE.Group();
    g.position.set(pos[0], pos[1], pos[2]);
    g.add(new THREE.Mesh(geo, toonMat), new THREE.Mesh(geo, inkMat));
    return g;
  };

  parts.aileronR = makeCtrl(ailGeoR, [spec.aileronX, spec.aileronY, spec.aileronZ]);
  parts.aileronL = makeCtrl(ailGeoL, [-spec.aileronX, spec.aileronY, spec.aileronZ]);

  const elevGeo = new THREE.BoxGeometry(spec.elevW, 0.055, 0.24);
  attachOutlineNormals(elevGeo);
  parts.elevator = makeCtrl(elevGeo, [0, spec.elevY, spec.elevZ]);

  const rudGeo = new THREE.BoxGeometry(0.06, spec.rudH, 0.34);
  attachOutlineNormals(rudGeo);
  parts.rudder = makeCtrl(rudGeo, [spec.rudX || 0, spec.rudY, spec.rudZ]);

  disposables.push(ailGeoR, ailGeoL, elevGeo, rudGeo);
  return parts;
}

/** 构造飞行器工厂（共享贴图与材质池，保证全生命周期统一释放） */
export function createAircraftFactory(gradientTex) {
  const disposables = [];
  const panelTex = createRivetedPanelTexture(256, 6);
  const propDiscTex = createBrassPropDiscTexture(256);

  const bodyToonMat = createToonMaterial('#ffffff', gradientTex, {
    map: panelTex,
    vertexColors: true,
  });
  const solidToonMat = createToonMaterial('#ffffff', gradientTex, {
    vertexColors: true,
  });
  const brassMat = createToonMaterial(SKY_PALETTE.brassBright, gradientTex);
  const bladeMat = createToonMaterial('#3d2c22', gradientTex);
  const propDiscMat = new THREE.MeshBasicMaterial({
    map: propDiscTex,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const fighterInkMat = createInkOutlineMaterial('fighter');
  const baronBrassInkMat = createInkOutlineMaterial('fighterBrass');
  const hangarSelectInkMat = createInkOutlineMaterial('fighterBrass', {
    thickness: 0.036,
    color: SKY_PALETTE.brassBright,
  });

  disposables.push(
    panelTex,
    propDiscTex,
    bodyToonMat,
    solidToonMat,
    brassMat,
    bladeMat,
    propDiscMat,
    fighterInkMat,
    baronBrassInkMat,
    hangarSelectInkMat,
  );

  const _m = new THREE.Matrix4();

  /** 对称追加一对左右部件（右侧原几何 + 左侧 mirrorGeometryX 翻转绕序） */
  function pushMirroredPair(parts, rightGeo, pos, rot, color) {
    const qR = new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2]));
    const matR = new THREE.Matrix4().compose(
      new THREE.Vector3(pos[0], pos[1], pos[2]),
      qR,
      new THREE.Vector3(1, 1, 1),
    );
    const leftGeo = mirrorGeometryX(rightGeo);
    const qL = new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], -rot[1], -rot[2]));
    const matL = new THREE.Matrix4().compose(
      new THREE.Vector3(-pos[0], pos[1], pos[2]),
      qL,
      new THREE.Vector3(1, 1, 1),
    );
    parts.push({ geo: rightGeo, matrix: matR, color });
    parts.push({ geo: leftGeo, matrix: matL, color });
  }

  /** 装配玩家 3 架多部件螺旋桨战机之一 */
  function createPlayerAircraft(planeId = 'kestrel') {
    const cfg = getPlaneConfig(planeId);
    const root = new THREE.Group();
    const parts = [];
    const propAssemblies = [];

    if (planeId === 'kestrel') {
      // 红隼 Mk.IV：流线猩红机身 + 黄铜圆锥机罩 + 8 散热鳍 + 上下双翼 + 4 支柱 + 开放座舱
      const fuse = createFuselageLathe([
        [0.01, -1.92],
        [0.36, -1.78],
        [0.44, -1.25],
        [0.45, -0.35],
        [0.36, 0.72],
        [0.2, 1.65],
        [0.06, 2.02],
      ]);
      parts.push({ geo: fuse, color: SKY_PALETTE.kestrelRed });

      // 黄铜引擎罩与 8 片散热鳍
      const cowl = new THREE.CylinderGeometry(0.39, 0.45, 0.56, 12);
      cowl.rotateX(Math.PI / 2);
      parts.push({ geo: cowl, matrix: _m.clone().makeTranslation(0, 0, -1.52), color: SKY_PALETTE.brassBright });

      for (let f = 0; f < 8; f++) {
        const ang = (f / 8) * Math.PI * 2;
        const fin = new THREE.BoxGeometry(0.06, 0.14, 0.42);
        const fm = new THREE.Matrix4()
          .makeRotationZ(ang)
          .multiply(new THREE.Matrix4().makeTranslation(0, 0.44, -1.48));
        parts.push({ geo: fin, matrix: fm, color: SKY_PALETTE.brassDark });
      }

      // 上下双翼（右翼 + mirrorGeometryX 左翼）
      const topWingR = createRightWingGeo(1.98, 0.88, 0.11, 0.08, 0.08);
      pushMirroredPair(parts, topWingR, [0.08, 0.42, -0.25], [0, 0, 0], SKY_PALETTE.kestrelRed);
      const botWingR = createRightWingGeo(1.72, 0.74, 0.1, 0.06, 0.06);
      pushMirroredPair(parts, botWingR, [0.22, -0.18, -0.18], [0, 0, 0], '#f2e8d4');

      // 4 根黄铜翼间支柱
      for (const sx of [0.85, 1.48]) {
        const strut = new THREE.CylinderGeometry(0.032, 0.032, 0.64, 6);
        pushMirroredPair(parts, strut, [sx, 0.14, -0.2], [0, 0, 0.08], SKY_PALETTE.brassDark);
      }

      // 尾翼、座舱挡风与机头双炮管
      const hTailR = createRightWingGeo(0.76, 0.42, 0.07, 0.12, 0);
      pushMirroredPair(parts, hTailR, [0.06, 0.12, 1.56], [0, 0, 0], SKY_PALETTE.kestrelRed);
      const vTail = new THREE.BoxGeometry(0.08, 0.78, 0.62);
      parts.push({ geo: vTail, matrix: _m.clone().makeTranslation(0, 0.46, 1.62), color: SKY_PALETTE.kestrelRed });
      const canopy = new THREE.SphereGeometry(0.3, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
      canopy.scale(0.85, 0.9, 1.5);
      parts.push({ geo: canopy, matrix: _m.clone().makeTranslation(0, 0.36, 0.15), color: '#58b8d8' });
      const gunR = new THREE.CylinderGeometry(0.042, 0.046, 0.62, 6);
      gunR.rotateX(Math.PI / 2);
      pushMirroredPair(parts, gunR, [0.36, 0.24, -1.55], [0, 0, 0], SKY_PALETTE.brassDark);

      const prop = createPropellerAssembly(0.76, propDiscMat, bladeMat, brassMat, disposables);
      prop.root.position.set(0, 0, -1.94);
      root.add(prop.root);
      propAssemblies.push(prop);
    } else if (planeId === 'anvil') {
      // 铁砧重炮艇：八棱军绿重甲机身 + 三层机翼 + 四联黄铜重炮 + 双垂尾
      const fuse = createFuselageLathe(
        [
          [0.01, -1.85],
          [0.48, -1.68],
          [0.56, -1.0],
          [0.58, 0.05],
          [0.44, 1.1],
          [0.24, 1.88],
          [0.08, 2.15],
        ],
        8,
      );
      parts.push({ geo: fuse, color: SKY_PALETTE.anvilOlive });

      const cowl = new THREE.CylinderGeometry(0.52, 0.56, 0.62, 8);
      cowl.rotateX(Math.PI / 2);
      parts.push({ geo: cowl, matrix: _m.clone().makeTranslation(0, 0, -1.42), color: SKY_PALETTE.brassBright });

      // 经典三翼结构
      const wTop = createRightWingGeo(2.18, 0.86, 0.12, 0.05, 0.05);
      pushMirroredPair(parts, wTop, [0.1, 0.54, -0.22], [0, 0, 0], SKY_PALETTE.anvilOlive);
      const wMid = createRightWingGeo(2.04, 0.78, 0.11, 0.04, 0.04);
      pushMirroredPair(parts, wMid, [0.24, 0.12, -0.15], [0, 0, 0], '#d9c698');
      const wBot = createRightWingGeo(1.76, 0.72, 0.1, 0.04, 0.04);
      pushMirroredPair(parts, wBot, [0.28, -0.28, -0.1], [0, 0, 0], SKY_PALETTE.anvilOlive);

      // 重型翼间双排支柱
      const strut = new THREE.CylinderGeometry(0.042, 0.042, 0.88, 6);
      pushMirroredPair(parts, strut, [1.26, 0.14, -0.16], [0, 0, 0], SKY_PALETTE.brassDark);

      // 四联黄铜重机炮管（左右各 2 根）
      for (const gx of [0.86, 1.18]) {
        const barrel = new THREE.CylinderGeometry(0.052, 0.058, 0.92, 7);
        barrel.rotateX(Math.PI / 2);
        pushMirroredPair(parts, barrel, [gx, -0.05, -0.78], [0, 0, 0], SKY_PALETTE.brassBright);
      }

      // 宽大尾翼 + 双垂尾 + 装甲座舱
      const hTailR = createRightWingGeo(0.95, 0.48, 0.08, 0.08, 0);
      pushMirroredPair(parts, hTailR, [0.06, 0.18, 1.72], [0, 0, 0], SKY_PALETTE.anvilOlive);
      const vFin = new THREE.BoxGeometry(0.09, 0.82, 0.66);
      pushMirroredPair(parts, vFin, [0.76, 0.46, 1.78], [0, 0, 0], SKY_PALETTE.brassBright);
      const canopy = new THREE.BoxGeometry(0.62, 0.36, 0.82);
      parts.push({ geo: canopy, matrix: _m.clone().makeTranslation(0, 0.44, 0.25), color: '#58b8d8' });

      const prop = createPropellerAssembly(0.88, propDiscMat, bladeMat, brassMat, disposables);
      prop.root.position.set(0, 0, -1.88);
      root.add(prop.root);
      propAssemblies.push(prop);
    } else {
      // 银燕拦截机：银蓝流线中舱 + 后掠单翼 + 双尾撑 + 推进式尾桨
      const pod = createFuselageLathe([
        [0.01, -2.18],
        [0.24, -1.85],
        [0.36, -1.1],
        [0.4, -0.15],
        [0.34, 0.72],
        [0.14, 1.24],
      ]);
      parts.push({ geo: pod, color: SKY_PALETTE.swallowSilver });

      // 机鼻黄铜尖锥与双炮管
      const noseCap = new THREE.ConeGeometry(0.24, 0.46, 10);
      noseCap.rotateX(-Math.PI / 2);
      parts.push({ geo: noseCap, matrix: _m.clone().makeTranslation(0, 0, -2.02), color: SKY_PALETTE.brassBright });
      const gunR = new THREE.CylinderGeometry(0.036, 0.042, 0.56, 6);
      gunR.rotateX(Math.PI / 2);
      pushMirroredPair(parts, gunR, [0.28, -0.06, -1.78], [0, 0, 0], SKY_PALETTE.brassDark);

      // 后掠流线竞速单翼
      const wingR = createRightWingGeo(1.82, 0.96, 0.1, 0.48, 0.14);
      pushMirroredPair(parts, wingR, [0.16, 0.0, -0.18], [0, 0, 0], SKY_PALETTE.swallowSilver);

      // 标志性双尾撑 + 端板垂尾 + 高架桥式水平尾翼
      const boomR = new THREE.CylinderGeometry(0.11, 0.16, 2.75, 8);
      boomR.rotateX(Math.PI / 2);
      pushMirroredPair(parts, boomR, [0.96, 0.05, 0.85], [0, 0, 0], '#6c92b4');
      const vFinR = new THREE.BoxGeometry(0.075, 0.86, 0.62);
      pushMirroredPair(parts, vFinR, [0.96, 0.4, 2.02], [0, 0, 0], SKY_PALETTE.kestrelRed);
      const tailBridge = new THREE.BoxGeometry(1.96, 0.075, 0.44);
      parts.push({ geo: tailBridge, matrix: _m.clone().makeTranslation(0, 0.62, 2.04), color: SKY_PALETTE.swallowSilver });
      const canopy = new THREE.SphereGeometry(0.32, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
      canopy.scale(0.82, 0.78, 1.85);
      parts.push({ geo: canopy, matrix: _m.clone().makeTranslation(0, 0.28, -0.58), color: '#6fd8f0' });

      // 推进式尾桨（安装在座舱后尾）
      const prop = createPropellerAssembly(0.78, propDiscMat, bladeMat, brassMat, disposables);
      prop.root.position.set(0, 0, 1.32);
      prop.root.rotation.y = Math.PI;
      root.add(prop.root);
      propAssemblies.push(prop);
    }

    const mergedGeo = mergeStaticParts(parts);
    for (let i = 0; i < parts.length; i++) parts[i].geo.dispose();
    disposables.push(mergedGeo);

    const bodyMesh = new THREE.Mesh(mergedGeo, bodyToonMat);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    const outlineMesh = new THREE.Mesh(mergedGeo, fighterInkMat);
    root.add(bodyMesh, outlineMesh);

    // 可动副翼、升降舵与方向舵
    const ctrlSpec =
      planeId === 'swallow'
        ? { aileronW: 0.62, aileronX: 1.32, aileronY: 0.08, aileronZ: 0.42, elevW: 1.55, elevY: 0.62, elevZ: 2.26, rudH: 0.68, rudX: 0.96, rudY: 0.4, rudZ: 2.34 }
        : { aileronW: 0.68, aileronX: 1.35, aileronY: 0.42, aileronZ: 0.24, elevW: 1.35, elevY: 0.14, elevZ: 1.92, rudH: 0.68, rudX: 0, rudY: 0.46, rudZ: 1.98 };
    const controlMat = createToonMaterial(
      planeId === 'kestrel' ? '#f2d8b4' : planeId === 'anvil' ? SKY_PALETTE.brassBright : SKY_PALETTE.kestrelRed,
      gradientTex,
    );
    disposables.push(controlMat);
    const controls = createControlSurfaces(ctrlSpec, controlMat, fighterInkMat, disposables);
    root.add(controls.aileronL, controls.aileronR, controls.elevator, controls.rudder);

    // 保 Alpha 加力喷焰
    const flame = createAfterburnerFlame(disposables);
    flame.position.set(0, -0.02, planeId === 'swallow' ? 1.38 : 1.96);
    flame.scale.set(0.5, 0.5, 0.35);
    root.add(flame);

    function setHighlighted(active) {
      outlineMesh.material = active ? hangarSelectInkMat : fighterInkMat;
    }

    function updateVisuals(dt, elapsed, throttle01, boost01, rollInput, pitchInput) {
      const spinRate = 24 + throttle01 * 28 + boost01 * 22;
      for (let i = 0; i < propAssemblies.length; i++) {
        propAssemblies[i].root.rotation.z += spinRate * dt;
      }
      // 副翼反差偏转 + 升降舵/方向舵联动
      controls.aileronL.rotation.x = rollInput * 0.45;
      controls.aileronR.rotation.x = -rollInput * 0.45;
      controls.elevator.rotation.x = -pitchInput * 0.42;
      controls.rudder.rotation.y = -rollInput * 0.32;

      const flicker = 0.88 + 0.22 * Math.sin(elapsed * 48);
      const flameLen = (0.28 + throttle01 * 0.35 + boost01 * 1.15) * flicker;
      const flameRad = 0.55 + boost01 * 0.62;
      flame.scale.set(flameRad, flameRad, flameLen);
      flame.visible = flameLen > 0.22;
    }

    return {
      id: planeId,
      config: cfg,
      root,
      bodyMesh,
      outlineMesh,
      flame,
      setHighlighted,
      updateVisuals,
    };
  }

  /** 装配 3 类敌机（scout 芥末黄侦察机 / bomber 岩蓝双发重型轰炸机 / baron 酒红黄铜描边红男爵三翼机） */
  function createEnemyAircraft(type = 'scout') {
    const root = new THREE.Group();
    const parts = [];
    const props = [];
    let inkMat = fighterInkMat;

    if (type === 'scout') {
      const fuse = createFuselageLathe([
        [0.01, -1.45],
        [0.32, -1.2],
        [0.34, 0.1],
        [0.14, 1.35],
      ], 10);
      parts.push({ geo: fuse, color: SKY_PALETTE.enemyScoutYellow });
      const nose = new THREE.CylinderGeometry(0.28, 0.33, 0.38, 10);
      nose.rotateX(Math.PI / 2);
      parts.push({ geo: nose, matrix: _m.clone().makeTranslation(0, 0, -1.16), color: '#2b2420' });
      const wingR = createRightWingGeo(1.48, 0.68, 0.09, 0.14, 0.08);
      pushMirroredPair(parts, wingR, [0.1, 0.06, -0.14], [0, 0, 0], SKY_PALETTE.enemyScoutYellow);
      const hTailR = createRightWingGeo(0.56, 0.32, 0.06, 0.08, 0);
      pushMirroredPair(parts, hTailR, [0.04, 0.08, 1.1], [0, 0, 0], '#2b2420');
      const vTail = new THREE.BoxGeometry(0.065, 0.58, 0.44);
      parts.push({ geo: vTail, matrix: _m.clone().makeTranslation(0, 0.32, 1.15), color: SKY_PALETTE.kestrelRed });

      const prop = createPropellerAssembly(0.58, propDiscMat, bladeMat, brassMat, disposables);
      prop.root.position.set(0, 0, -1.48);
      root.add(prop.root);
      props.push(prop);
    } else if (type === 'bomber') {
      // 双引擎重型轰炸机（翼展 ~9.0，双引擎短舱 + 机腹炮塔）
      const fuse = createFuselageLathe([
        [0.02, -3.4],
        [0.68, -2.9],
        [0.82, -0.6],
        [0.72, 1.4],
        [0.34, 3.2],
        [0.12, 3.6],
      ], 10);
      parts.push({ geo: fuse, color: SKY_PALETTE.enemyBomberBlue });
      const wingR = createRightWingGeo(4.4, 1.52, 0.18, 0.16, 0.12);
      pushMirroredPair(parts, wingR, [0.35, 0.18, -0.35], [0, 0, 0], SKY_PALETTE.enemyBomberBlue);
      const nacR = new THREE.CylinderGeometry(0.42, 0.38, 1.85, 8);
      nacR.rotateX(Math.PI / 2);
      pushMirroredPair(parts, nacR, [2.05, 0.05, -0.85], [0, 0, 0], '#d4c8b4');
      const hTailR = createRightWingGeo(1.65, 0.72, 0.1, 0.1, 0);
      pushMirroredPair(parts, hTailR, [0.1, 0.32, 3.0], [0, 0, 0], SKY_PALETTE.enemyBomberBlue);
      const vFinR = new THREE.BoxGeometry(0.11, 1.15, 0.86);
      pushMirroredPair(parts, vFinR, [1.35, 0.65, 3.1], [0, 0, 0], '#f2e8d4');
      const bellyTurret = new THREE.SphereGeometry(0.42, 8, 6);
      parts.push({ geo: bellyTurret, matrix: _m.clone().makeTranslation(0, -0.68, 0.25), color: '#6fd8f0' });

      for (const sx of [-2.05, 2.05]) {
        const prop = createPropellerAssembly(0.92, propDiscMat, bladeMat, brassMat, disposables);
        prop.root.position.set(sx, 0.05, -1.84);
        root.add(prop.root);
        props.push(prop);
      }
    } else {
      // 精英红男爵三翼中队（酒红机身 + 黄铜描边与玩家猩红双翼明确区分）
      inkMat = baronBrassInkMat;
      const fuse = createFuselageLathe([
        [0.01, -1.85],
        [0.38, -1.58],
        [0.42, -0.2],
        [0.2, 1.55],
        [0.08, 1.92],
      ], 10);
      parts.push({ geo: fuse, color: SKY_PALETTE.enemyBaronWine });
      const cowl = new THREE.CylinderGeometry(0.36, 0.4, 0.46, 10);
      cowl.rotateX(Math.PI / 2);
      parts.push({ geo: cowl, matrix: _m.clone().makeTranslation(0, 0, -1.45), color: SKY_PALETTE.brassBright });
      const wTop = createRightWingGeo(1.92, 0.68, 0.09, 0.04, 0.04);
      pushMirroredPair(parts, wTop, [0.08, 0.5, -0.24], [0, 0, 0], SKY_PALETTE.enemyBaronWine);
      const wMid = createRightWingGeo(1.74, 0.62, 0.08, 0.03, 0.03);
      pushMirroredPair(parts, wMid, [0.18, 0.12, -0.18], [0, 0, 0], '#f6ecd8');
      const wBot = createRightWingGeo(1.52, 0.58, 0.08, 0.02, 0.02);
      pushMirroredPair(parts, wBot, [0.22, -0.24, -0.12], [0, 0, 0], SKY_PALETTE.enemyBaronWine);
      const hTailR = createRightWingGeo(0.72, 0.38, 0.07, 0.08, 0);
      pushMirroredPair(parts, hTailR, [0.05, 0.12, 1.52], [0, 0, 0], SKY_PALETTE.enemyBaronWine);
      const vTail = new THREE.BoxGeometry(0.08, 0.76, 0.58);
      parts.push({ geo: vTail, matrix: _m.clone().makeTranslation(0, 0.44, 1.62), color: SKY_PALETTE.brassBright });

      const prop = createPropellerAssembly(0.74, propDiscMat, bladeMat, brassMat, disposables);
      prop.root.position.set(0, 0, -1.86);
      root.add(prop.root);
      props.push(prop);
    }

    const mergedGeo = mergeStaticParts(parts);
    for (let i = 0; i < parts.length; i++) parts[i].geo.dispose();
    disposables.push(mergedGeo);

    const body = new THREE.Mesh(mergedGeo, bodyToonMat);
    body.castShadow = true;
    const outline = new THREE.Mesh(mergedGeo, inkMat);
    root.add(body, outline);

    return {
      type,
      root,
      props,
      spinProps(dt) {
        for (let i = 0; i < props.length; i++) props[i].root.rotation.z += 36 * dt;
      },
    };
  }

  /** 构造 3D 海湾机库黄铜刻度悬浮平台（首屏高光舞台，直面地中海晴空与石拱门） */
  function createHangarTurntable() {
    const group = new THREE.Group();
    const parts = [];
    const deckGeo = new THREE.CylinderGeometry(5.6, 6.2, 0.65, 24);
    parts.push({ geo: deckGeo, matrix: _m.clone().makeTranslation(0, -0.35, 0), color: '#b58452' });
    const ringGeo = new THREE.TorusGeometry(5.8, 0.24, 8, 28);
    ringGeo.rotateX(Math.PI / 2);
    parts.push({ geo: ringGeo, matrix: _m.clone().makeTranslation(0, -0.02, 0), color: SKY_PALETTE.brassBright });
    const baseGeo = new THREE.CylinderGeometry(4.2, 5.0, 1.4, 12);
    parts.push({ geo: baseGeo, matrix: _m.clone().makeTranslation(0, -1.3, 0), color: '#5b4334' });
    // 12 枚黄铜刻度标钉
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const tick = new THREE.BoxGeometry(0.16, 0.1, 0.62);
      const tm = new THREE.Matrix4()
        .makeRotationY(a)
        .multiply(new THREE.Matrix4().makeTranslation(0, 0.02, -5.05));
      parts.push({ geo: tick, matrix: tm, color: SKY_PALETTE.brassBright });
    }
    const geo = mergeStaticParts(parts);
    for (let i = 0; i < parts.length; i++) parts[i].geo.dispose();
    disposables.push(geo);

    const mesh = new THREE.Mesh(geo, solidToonMat);
    mesh.receiveShadow = true;
    const ink = new THREE.Mesh(geo, fighterInkMat);
    group.add(mesh, ink);
    return group;
  }

  function dispose() {
    for (const d of disposables) d.dispose();
  }

  return {
    createPlayerAircraft,
    createEnemyAircraft,
    createHangarTurntable,
    dispose,
  };
}
