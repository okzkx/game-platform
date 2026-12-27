/**
 * L1 飞行器多部件装配工厂（3 架玩家战机 + 3 类敌机 + 3D 黄铜齿轮机库转台）
 * 职责边界：严格使用 mirrorGeometryX 显式翻转对称翼/尾撑绕序，零负行列式缩放；
 * 采用三阶硬切赛璐璐 + 追尾清晰可见的自定义着色器「黄铜桨盘金弧」+ 机头柴油排气管短橙焰（无喷气尾焰）+ 硬边机库投影。
 */
import * as THREE from 'three';
import { configureAdditiveAlphaSafe } from './skyMath.js';
import {
  attachOutlineNormals,
  createBrassPropDiscMaterial,
  createCelToonMaterial,
  createHardCelShadowTexture,
  createInkOutlineMaterial,
  createRivetedPanelTexture,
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
    tagline: '军绿铆钉 · 四联重炮 · 三发飞弹',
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
    tagline: '银蓝涂装 · 推进尾桨 · 极限加力',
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

function createFuselageLathe(radiiPoints, radialSegs = 12) {
  const pts = radiiPoints.map(([r, z]) => new THREE.Vector2(r, z));
  const geo = new THREE.LatheGeometry(pts, radialSegs);
  geo.rotateX(-Math.PI / 2);
  geo.computeVertexNormals();
  attachOutlineNormals(geo);
  return geo;
}

/** 构造核心记忆点「黄铜桨盘金弧」旋转螺旋桨组件（自定义掠射角补偿着色器，追尾视角清晰醒目） */
function createPropellerAssembly(radius, propDiscMat, bladeMat, hubMat, disposables) {
  const root = new THREE.Group();
  const hubGeo = new THREE.ConeGeometry(radius * 0.22, radius * 0.48, 10);
  hubGeo.rotateX(-Math.PI / 2);
  const hub = new THREE.Mesh(hubGeo, hubMat);
  hub.position.z = -radius * 0.14;
  root.add(hub);

  const bladeGeo = new THREE.BoxGeometry(radius * 0.13, radius * 0.9, 0.035);
  bladeGeo.translate(0, radius * 0.45, 0);
  const blades = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const b = new THREE.Mesh(bladeGeo, bladeMat);
    b.rotation.z = (i * Math.PI * 2) / 3;
    b.rotation.y = 0.28;
    blades.add(b);
  }
  root.add(blades);

  // 半透明金弧高速旋转桨盘（朝相机微倾 25%，严禁描边，不随叶片旋转防双倍晃动）
  const discGeo = new THREE.PlaneGeometry(radius * 2.35, radius * 2.35);
  const disc = new THREE.Mesh(discGeo, propDiscMat);
  disc.position.z = -0.02;
  disc.renderOrder = 6;
  root.add(disc);

  disposables.push(hubGeo, bladeGeo, discGeo);
  return { root, blades, disc };
}

/** 构造机头整流罩双侧柴油排气管短橙焰（加力时喷吐闪烁橙焰，彻底取代喷气机尾焰） */
function createSideExhaustFlames(positions, disposables) {
  const group = new THREE.Group();
  const coneGeo = new THREE.ConeGeometry(0.085, 0.52, 7, 1, true);
  coneGeo.rotateX(Math.PI / 2);
  coneGeo.translate(0, 0, 0.26);
  const mat = configureAdditiveAlphaSafe(
    new THREE.MeshBasicMaterial({ color: '#ff8a2a', opacity: 0.88, side: THREE.DoubleSide }),
  );
  const cones = [];
  for (let i = 0; i < positions.length; i++) {
    const [x, y, z, yaw] = positions[i];
    const m = new THREE.Mesh(coneGeo, mat);
    m.position.set(x, y, z);
    m.rotation.y = yaw;
    m.renderOrder = 7;
    group.add(m);
    cones.push(m);
  }
  group.visible = false;
  disposables.push(coneGeo, mat);
  return { group, cones };
}

function createControlSurfaces(spec, toonMat, inkMat, disposables) {
  const parts = { aileronL: null, aileronR: null, elevator: null, rudder: null };
  const ailGeoR = new THREE.BoxGeometry(spec.aileronW, 0.055, 0.2);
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

  const elevGeo = new THREE.BoxGeometry(spec.elevW, 0.055, 0.22);
  attachOutlineNormals(elevGeo);
  parts.elevator = makeCtrl(elevGeo, [0, spec.elevY, spec.elevZ]);

  const rudGeo = new THREE.BoxGeometry(0.06, spec.rudH, 0.32);
  attachOutlineNormals(rudGeo);
  parts.rudder = makeCtrl(rudGeo, [spec.rudX || 0, spec.rudY, spec.rudZ]);

  disposables.push(ailGeoR, ailGeoL, elevGeo, rudGeo);
  return parts;
}

/** 构造后掠梯形柴油朋克垂尾（告别生硬直方块） */
function createSweptVerticalFin(thickness, height, chord) {
  const geo = new THREE.BoxGeometry(thickness, height, chord, 1, 1, 1);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const t = (y + height * 0.5) / Math.max(0.01, height); // 0 根部 → 1 顶部
    const zScaled = z * (1.0 - 0.36 * t) + 0.22 * chord * t;
    pos.setXYZ(i, x * (1.0 - 0.3 * t), y, zScaled);
  }
  geo.computeVertexNormals();
  attachOutlineNormals(geo);
  return geo;
}

/** 构造圆润胶囊形外挂油箱/航炮吊舱 */
function createRoundedPodGeo(radius, length) {
  const geo = new THREE.CapsuleGeometry(radius, length, 5, 10);
  geo.rotateX(Math.PI / 2);
  geo.computeVertexNormals();
  attachOutlineNormals(geo);
  return geo;
}

export function createAircraftFactory(celUniforms) {
  const disposables = [];
  const panelTex = createRivetedPanelTexture(256, 6);
  const celShadowTex = createHardCelShadowTexture(128);

  const bodyToonMat = createCelToonMaterial('#ffffff', celUniforms, {
    map: panelTex,
    vertexColors: true,
    specHardCut: 0.92,
    dayRimGain: 0.38,
    rimGain: 1.45,
    shadowLift: 0.16,
  });
  const solidToonMat = createCelToonMaterial('#ffffff', celUniforms, {
    vertexColors: true,
    specHardCut: 0.88,
    shadowLift: 0.18,
  });
  const brassMat = createCelToonMaterial(SKY_PALETTE.brassBright, celUniforms, {
    specHardCut: 0.86,
    shadowLift: 0.2,
  });
  // 旋转桨叶带半透明残影弱化，与「黄铜桨盘金弧」融合不生硬抢戏
  const bladeMat = new THREE.MeshBasicMaterial({
    color: '#3d2c22',
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
  });
  const propDiscMat = createBrassPropDiscMaterial(celUniforms);

  const fighterInkMat = createInkOutlineMaterial('fighter');
  const fighterSubInkMat = createInkOutlineMaterial('fighterSub');
  const baronBrassInkMat = createInkOutlineMaterial('fighterBrass');
  const hangarSelectInkMat = createInkOutlineMaterial('fighterBrass', {
    thickness: 0.032,
    color: SKY_PALETTE.brassBright,
  });

  disposables.push(
    panelTex,
    celShadowTex,
    bodyToonMat,
    solidToonMat,
    brassMat,
    bladeMat,
    propDiscMat,
    fighterInkMat,
    fighterSubInkMat,
    baronBrassInkMat,
    hangarSelectInkMat,
  );

  const _m = new THREE.Matrix4();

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

  function createPlayerAircraft(planeId = 'kestrel') {
    const cfg = getPlaneConfig(planeId);
    const root = new THREE.Group();
    const parts = [];
    const propAssemblies = [];
    let exhaustLocs = [];

    if (planeId === 'kestrel') {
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

      // 整流罩两侧 4 根斜向柴油排气管
      const pipeGeo = new THREE.CylinderGeometry(0.04, 0.048, 0.34, 6);
      pipeGeo.rotateX(Math.PI / 2);
      pushMirroredPair(parts, pipeGeo, [0.46, 0.08, -1.16], [0, -0.38, 0], '#4a382c');
      pushMirroredPair(parts, pipeGeo, [0.46, -0.06, -0.92], [0, -0.38, 0], '#4a382c');
      exhaustLocs = [
        [-0.5, 0.08, -1.04, 0.38],
        [0.5, 0.08, -1.04, -0.38],
        [-0.5, -0.06, -0.8, 0.38],
        [0.5, -0.06, -0.8, -0.38],
      ];

      const topWingR = createRightWingGeo(1.98, 0.88, 0.11, 0.08, 0.08);
      pushMirroredPair(parts, topWingR, [0.08, 0.42, -0.25], [0, 0, 0], SKY_PALETTE.kestrelRed);
      const botWingR = createRightWingGeo(1.72, 0.74, 0.1, 0.06, 0.06);
      pushMirroredPair(parts, botWingR, [0.22, -0.18, -0.18], [0, 0, 0], '#f2e8d4');

      for (const sx of [0.85, 1.48]) {
        const strut = new THREE.CylinderGeometry(0.032, 0.032, 0.64, 6);
        pushMirroredPair(parts, strut, [sx, 0.14, -0.2], [0, 0, 0.08], SKY_PALETTE.brassDark);
      }

      const hTailR = createRightWingGeo(0.76, 0.42, 0.07, 0.12, 0);
      pushMirroredPair(parts, hTailR, [0.06, 0.12, 1.56], [0, 0, 0], SKY_PALETTE.kestrelRed);
      const vTail = createSweptVerticalFin(0.08, 0.8, 0.64);
      parts.push({ geo: vTail, matrix: _m.clone().makeTranslation(0, 0.46, 1.62), color: SKY_PALETTE.kestrelRed });
      const canopy = new THREE.SphereGeometry(0.3, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
      canopy.scale(0.85, 0.9, 1.5);
      parts.push({ geo: canopy, matrix: _m.clone().makeTranslation(0, 0.36, 0.15), color: SKY_PALETTE.cockpitGlass });
      const gunR = new THREE.CylinderGeometry(0.042, 0.046, 0.62, 6);
      gunR.rotateX(Math.PI / 2);
      pushMirroredPair(parts, gunR, [0.36, 0.24, -1.55], [0, 0, 0], SKY_PALETTE.brassDark);

      const prop = createPropellerAssembly(0.88, propDiscMat, bladeMat, brassMat, disposables);
      prop.root.position.set(0, 0, -1.94);
      root.add(prop.root);
      propAssemblies.push(prop);
    } else if (planeId === 'anvil') {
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

      const pipeGeo = new THREE.CylinderGeometry(0.048, 0.055, 0.38, 6);
      pipeGeo.rotateX(Math.PI / 2);
      pushMirroredPair(parts, pipeGeo, [0.58, 0.16, -1.08], [0, -0.4, 0], '#4a382c');
      pushMirroredPair(parts, pipeGeo, [0.58, -0.02, -0.82], [0, -0.4, 0], '#4a382c');
      exhaustLocs = [
        [-0.62, 0.16, -0.94, 0.4],
        [0.62, 0.16, -0.94, -0.4],
        [-0.62, -0.02, -0.68, 0.4],
        [0.62, -0.02, -0.68, -0.4],
      ];

      const wTop = createRightWingGeo(2.18, 0.86, 0.12, 0.05, 0.05);
      pushMirroredPair(parts, wTop, [0.1, 0.54, -0.22], [0, 0, 0], SKY_PALETTE.anvilOlive);
      const wMid = createRightWingGeo(2.04, 0.78, 0.11, 0.04, 0.04);
      pushMirroredPair(parts, wMid, [0.24, 0.12, -0.15], [0, 0, 0], '#d9c698');
      const wBot = createRightWingGeo(1.76, 0.72, 0.1, 0.04, 0.04);
      pushMirroredPair(parts, wBot, [0.28, -0.28, -0.1], [0, 0, 0], SKY_PALETTE.anvilOlive);

      const strut = new THREE.CylinderGeometry(0.042, 0.042, 0.88, 6);
      pushMirroredPair(parts, strut, [1.26, 0.14, -0.16], [0, 0, 0], SKY_PALETTE.brassDark);

      // 圆角翼下副油箱与流线重炮吊舱（告别方块外挂）
      const podGeo = createRoundedPodGeo(0.16, 0.66);
      pushMirroredPair(parts, podGeo, [1.02, -0.36, -0.18], [0, 0, 0], SKY_PALETTE.brassBright);
      for (const gx of [0.84, 1.18]) {
        const barrel = new THREE.CylinderGeometry(0.052, 0.058, 0.92, 7);
        barrel.rotateX(Math.PI / 2);
        pushMirroredPair(parts, barrel, [gx, -0.05, -0.78], [0, 0, 0], SKY_PALETTE.brassBright);
      }

      const hTailR = createRightWingGeo(0.95, 0.48, 0.08, 0.08, 0);
      pushMirroredPair(parts, hTailR, [0.06, 0.18, 1.72], [0, 0, 0], SKY_PALETTE.anvilOlive);
      const vFin = createSweptVerticalFin(0.09, 0.84, 0.68);
      pushMirroredPair(parts, vFin, [0.76, 0.46, 1.78], [0, 0, 0], SKY_PALETTE.brassBright);
      const canopy = new THREE.SphereGeometry(0.36, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58);
      canopy.scale(0.95, 0.92, 1.38);
      parts.push({ geo: canopy, matrix: _m.clone().makeTranslation(0, 0.42, 0.22), color: SKY_PALETTE.cockpitGlass });

      const prop = createPropellerAssembly(0.96, propDiscMat, bladeMat, brassMat, disposables);
      prop.root.position.set(0, 0, -1.88);
      root.add(prop.root);
      propAssemblies.push(prop);
    } else {
      const pod = createFuselageLathe([
        [0.01, -2.18],
        [0.24, -1.85],
        [0.36, -1.1],
        [0.4, -0.15],
        [0.34, 0.72],
        [0.14, 1.24],
      ]);
      parts.push({ geo: pod, color: SKY_PALETTE.swallowSilver });

      const noseCap = new THREE.ConeGeometry(0.24, 0.46, 10);
      noseCap.rotateX(-Math.PI / 2);
      parts.push({ geo: noseCap, matrix: _m.clone().makeTranslation(0, 0, -2.02), color: SKY_PALETTE.brassBright });
      const gunR = new THREE.CylinderGeometry(0.036, 0.042, 0.56, 6);
      gunR.rotateX(Math.PI / 2);
      pushMirroredPair(parts, gunR, [0.28, -0.06, -1.78], [0, 0, 0], SKY_PALETTE.brassDark);

      const pipeGeo = new THREE.CylinderGeometry(0.036, 0.042, 0.32, 6);
      pipeGeo.rotateX(Math.PI / 2);
      pushMirroredPair(parts, pipeGeo, [0.38, -0.04, 0.46], [0, -0.35, 0], '#4a382c');
      exhaustLocs = [
        [-0.42, -0.04, 0.62, 0.35],
        [0.42, -0.04, 0.62, -0.35],
      ];

      const wingR = createRightWingGeo(1.82, 0.96, 0.1, 0.48, 0.14);
      pushMirroredPair(parts, wingR, [0.16, 0.0, -0.18], [0, 0, 0], SKY_PALETTE.swallowSilver);

      const boomR = new THREE.CylinderGeometry(0.11, 0.16, 2.75, 8);
      boomR.rotateX(Math.PI / 2);
      pushMirroredPair(parts, boomR, [0.96, 0.05, 0.85], [0, 0, 0], '#6c92b4');
      const vFinR = createSweptVerticalFin(0.085, 0.9, 0.68);
      pushMirroredPair(parts, vFinR, [0.96, 0.42, 2.02], [0, 0, 0], SKY_PALETTE.kestrelRed);
      const tailBridge = createRightWingGeo(0.98, 0.44, 0.075, 0.06, 0);
      pushMirroredPair(parts, tailBridge, [0.0, 0.64, 2.04], [0, 0, 0], SKY_PALETTE.swallowSilver);
      const canopy = new THREE.SphereGeometry(0.32, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
      canopy.scale(0.82, 0.78, 1.85);
      parts.push({ geo: canopy, matrix: _m.clone().makeTranslation(0, 0.28, -0.58), color: SKY_PALETTE.cockpitGlass });

      const prop = createPropellerAssembly(0.88, propDiscMat, bladeMat, brassMat, disposables);
      prop.root.position.set(0, 0, 1.32);
      prop.root.rotation.y = Math.PI;
      root.add(prop.root);
      propAssemblies.push(prop);
    }

    const mergedGeo = mergeStaticParts(parts);
    for (let i = 0; i < parts.length; i++) parts[i].geo.dispose();
    disposables.push(mergedGeo);

    const bodyMesh = new THREE.Mesh(mergedGeo, bodyToonMat);
    const outlineMesh = new THREE.Mesh(mergedGeo, fighterInkMat);
    root.add(bodyMesh, outlineMesh);

    const ctrlSpec =
      planeId === 'swallow'
        ? { aileronW: 0.58, aileronX: 1.32, aileronY: 0.08, aileronZ: 0.46, elevW: 1.5, elevY: 0.62, elevZ: 2.22, rudH: 0.62, rudX: 0.96, rudY: 0.4, rudZ: 2.3 }
        : planeId === 'anvil'
          ? { aileronW: 0.64, aileronX: 1.42, aileronY: 0.54, aileronZ: 0.16, elevW: 1.32, elevY: 0.18, elevZ: 1.98, rudH: 0.66, rudX: 0.76, rudY: 0.46, rudZ: 2.1 }
          : { aileronW: 0.62, aileronX: 1.34, aileronY: 0.44, aileronZ: 0.14, elevW: 1.24, elevY: 0.12, elevZ: 1.82, rudH: 0.64, rudX: 0, rudY: 0.46, rudZ: 1.92 };
    const controlMat = createCelToonMaterial(
      planeId === 'kestrel' ? '#f2d8b4' : planeId === 'anvil' ? SKY_PALETTE.brassBright : SKY_PALETTE.kestrelRed,
      celUniforms,
    );
    disposables.push(controlMat);
    const controls = createControlSurfaces(ctrlSpec, controlMat, fighterSubInkMat, disposables);
    root.add(controls.aileronL, controls.aileronR, controls.elevator, controls.rudder);

    // 仅在加力冲刺时于机头两侧排气管喷吐闪烁橙焰（无任何机尾喷气火焰）
    const exhaust = createSideExhaustFlames(exhaustLocs, disposables);
    root.add(exhaust.group);

    function setHighlighted(active) {
      outlineMesh.material = active ? hangarSelectInkMat : fighterInkMat;
    }

    function updateVisuals(dt, elapsed, throttle01, boost01, rollInput, pitchInput) {
      const spinRate = 24 + throttle01 * 28 + boost01 * 22;
      for (let i = 0; i < propAssemblies.length; i++) {
        propAssemblies[i].blades.rotation.z += spinRate * dt;
      }
      controls.aileronL.rotation.x = rollInput * 0.45;
      controls.aileronR.rotation.x = -rollInput * 0.45;
      controls.elevator.rotation.x = -pitchInput * 0.42;
      controls.rudder.rotation.y = -rollInput * 0.32;

      const showEx = boost01 > 0.18;
      exhaust.group.visible = showEx;
      if (showEx) {
        for (let i = 0; i < exhaust.cones.length; i++) {
          const flick = 0.65 + 0.5 * Math.abs(Math.sin(elapsed * 42 + i * 1.9));
          exhaust.cones[i].scale.set(0.85, 0.85, (0.55 + boost01 * 0.95) * flick);
        }
      }
    }

    return {
      id: planeId,
      config: cfg,
      root,
      bodyMesh,
      outlineMesh,
      setHighlighted,
      updateVisuals,
    };
  }

  /** 装配 3 类敌机（流线圆润机头与机身，杜绝单盒感） */
  function createEnemyAircraft(type = 'scout') {
    const root = new THREE.Group();
    const parts = [];
    const props = [];
    let inkMat = fighterInkMat;

    if (type === 'scout') {
      const fuse = createFuselageLathe(
        [
          [0.01, -1.52],
          [0.32, -1.24],
          [0.38, -0.35],
          [0.34, 0.32],
          [0.14, 1.38],
        ],
        12,
      );
      parts.push({ geo: fuse, color: SKY_PALETTE.enemyScoutYellow });
      const nose = new THREE.CylinderGeometry(0.28, 0.34, 0.4, 12);
      nose.rotateX(Math.PI / 2);
      parts.push({ geo: nose, matrix: _m.clone().makeTranslation(0, 0, -1.16), color: '#3b2b22' });
      const canopy = new THREE.SphereGeometry(0.24, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
      canopy.scale(0.85, 0.85, 1.4);
      parts.push({ geo: canopy, matrix: _m.clone().makeTranslation(0, 0.28, 0.05), color: SKY_PALETTE.cockpitGlass });
      const wingR = createRightWingGeo(1.54, 0.72, 0.09, 0.14, 0.08);
      pushMirroredPair(parts, wingR, [0.1, 0.06, -0.14], [0, 0, 0], SKY_PALETTE.enemyScoutYellow);
      const hTailR = createRightWingGeo(0.58, 0.34, 0.06, 0.08, 0);
      pushMirroredPair(parts, hTailR, [0.04, 0.08, 1.12], [0, 0, 0], '#3b2b22');
      const vTail = new THREE.BoxGeometry(0.065, 0.58, 0.44);
      parts.push({ geo: vTail, matrix: _m.clone().makeTranslation(0, 0.32, 1.15), color: SKY_PALETTE.kestrelRed });

      const prop = createPropellerAssembly(0.62, propDiscMat, bladeMat, brassMat, disposables);
      prop.root.position.set(0, 0, -1.52);
      root.add(prop.root);
      props.push(prop);
    } else if (type === 'bomber') {
      const fuse = createFuselageLathe(
        [
          [0.02, -3.4],
          [0.68, -2.9],
          [0.82, -0.6],
          [0.72, 1.4],
          [0.34, 3.2],
          [0.12, 3.6],
        ],
        12,
      );
      parts.push({ geo: fuse, color: SKY_PALETTE.enemyBomberBlue });
      const wingR = createRightWingGeo(4.4, 1.52, 0.18, 0.16, 0.12);
      pushMirroredPair(parts, wingR, [0.35, 0.18, -0.35], [0, 0, 0], SKY_PALETTE.enemyBomberBlue);
      const nacR = new THREE.CylinderGeometry(0.42, 0.38, 1.85, 10);
      nacR.rotateX(Math.PI / 2);
      pushMirroredPair(parts, nacR, [2.05, 0.05, -0.85], [0, 0, 0], '#d4c8b4');
      const hTailR = createRightWingGeo(1.65, 0.72, 0.1, 0.1, 0);
      pushMirroredPair(parts, hTailR, [0.1, 0.32, 3.0], [0, 0, 0], SKY_PALETTE.enemyBomberBlue);
      const vFinR = new THREE.BoxGeometry(0.11, 1.15, 0.86);
      pushMirroredPair(parts, vFinR, [1.35, 0.65, 3.1], [0, 0, 0], '#f2e8d4');
      const bellyTurret = new THREE.SphereGeometry(0.42, 10, 8);
      parts.push({ geo: bellyTurret, matrix: _m.clone().makeTranslation(0, -0.68, 0.25), color: SKY_PALETTE.cockpitGlass });

      for (const sx of [-2.05, 2.05]) {
        const prop = createPropellerAssembly(0.92, propDiscMat, bladeMat, brassMat, disposables);
        prop.root.position.set(sx, 0.05, -1.84);
        root.add(prop.root);
        props.push(prop);
      }
    } else {
      inkMat = baronBrassInkMat;
      const fuse = createFuselageLathe(
        [
          [0.01, -1.85],
          [0.38, -1.58],
          [0.42, -0.2],
          [0.2, 1.55],
          [0.08, 1.92],
        ],
        12,
      );
      parts.push({ geo: fuse, color: SKY_PALETTE.enemyBaronWine });
      const cowl = new THREE.CylinderGeometry(0.36, 0.4, 0.46, 12);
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

      const prop = createPropellerAssembly(0.76, propDiscMat, bladeMat, brassMat, disposables);
      prop.root.position.set(0, 0, -1.86);
      root.add(prop.root);
      props.push(prop);
    }

    const mergedGeo = mergeStaticParts(parts);
    for (let i = 0; i < parts.length; i++) parts[i].geo.dispose();
    disposables.push(mergedGeo);

    const body = new THREE.Mesh(mergedGeo, bodyToonMat);
    const outline = new THREE.Mesh(mergedGeo, inkMat);
    root.add(body, outline);

    return {
      type,
      root,
      props,
      spinProps(dt) {
        for (let i = 0; i < props.length; i++) props[i].blades.rotation.z += 36 * dt;
      },
    };
  }

  /** 构造深木纹台面 + 高耸精工黄铜齿轮圈机库转盘（3 道同心黄铜刻线 + 2x 立体齿块 + 硬边赛璐璐投影） */
  function createHangarTurntable() {
    const group = new THREE.Group();
    const parts = [];
    // 深柚木色主体台面与底座（沉稳暗棕 #5A2A12 / #6B3618，不与红机与黄铜桨环抢色）
    const deckGeo = new THREE.CylinderGeometry(5.2, 5.5, 0.68, 28);
    parts.push({ geo: deckGeo, matrix: _m.clone().makeTranslation(0, -0.36, 0), color: '#4e2410' });
    const innerDeck = new THREE.CylinderGeometry(4.65, 4.65, 0.07, 28);
    parts.push({ geo: innerDeck, matrix: _m.clone().makeTranslation(0, -0.01, 0), color: '#613018' });
    const baseGeo = new THREE.CylinderGeometry(4.1, 4.9, 1.35, 16);
    parts.push({ geo: baseGeo, matrix: _m.clone().makeTranslation(0, -1.32, 0), color: '#33190c' });

    // 3 道台面同心镶嵌黄铜刻度环 + 外缘深黄铜整体齿圈
    for (const rRing of [2.1, 3.35, 4.55]) {
      const inlay = new THREE.TorusGeometry(rRing, 0.055, 6, 32);
      inlay.rotateX(Math.PI / 2);
      parts.push({ geo: inlay, matrix: _m.clone().makeTranslation(0, 0.03, 0), color: SKY_PALETTE.brassBright });
    }
    const outerGearRim = new THREE.TorusGeometry(5.32, 0.28, 8, 32);
    outerGearRim.rotateX(Math.PI / 2);
    parts.push({ geo: outerGearRim, matrix: _m.clone().makeTranslation(0, -0.02, 0), color: SKY_PALETTE.brassDark });

    // 24 枚醒目精工黄铜齿轮齿块与 12 枚台面定位黄铜铆钉
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const tooth = new THREE.BoxGeometry(0.68, 0.56, 0.72);
      const tm = new THREE.Matrix4()
        .makeRotationY(a)
        .multiply(new THREE.Matrix4().makeTranslation(0, -0.08, -5.74));
      parts.push({ geo: tooth, matrix: tm, color: SKY_PALETTE.brassDark });
      if (i % 2 === 0) {
        const rivet = new THREE.CylinderGeometry(0.16, 0.16, 0.1, 8);
        const rm = new THREE.Matrix4()
          .makeRotationY(a)
          .multiply(new THREE.Matrix4().makeTranslation(0, 0.05, -4.85));
        parts.push({ geo: rivet, matrix: rm, color: '#f2ca66' });
      }
    }

    const geo = mergeStaticParts(parts);
    for (let i = 0; i < parts.length; i++) parts[i].geo.dispose();
    disposables.push(geo);

    const mesh = new THREE.Mesh(geo, solidToonMat);
    const ink = new THREE.Mesh(geo, fighterSubInkMat);
    group.add(mesh, ink);

    // 清晰硬边赛璐璐战机投影贴片（在深木台面上呈现扎实接触阴影）
    const shadowGeo = new THREE.PlaneGeometry(5.6, 5.6);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: celShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    });
    const shadowDecal = new THREE.Mesh(shadowGeo, shadowMat);
    shadowDecal.position.y = 0.055;
    shadowDecal.renderOrder = 2;
    group.add(shadowDecal);
    disposables.push(shadowGeo, shadowMat);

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
