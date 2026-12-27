/**
 * 真挖孔凹陷陷阱井迷宫板、倒角胡桃木挡墙、六大机械机关雕塑、翡翠星盘与切关显存全释放构建器。
 */

import * as THREE from 'three';
import {
  BOARD_H,
  BOARD_W,
  BUMPER_R,
  COIN_R,
  DECK_THICK,
  HALF_H,
  HALF_W,
  HOLE_DEPTH,
  HOLE_R,
  PAD_R,
  WALL_BEVEL,
  WALL_HEIGHT,
  WALL_THICK,
} from './constants.js';
import { createChamferedBoxGeo } from './gimbalBoxMesh.js';
import { configureAlphaSafeBlending } from './renderer.js';

const PORTAL_PARTICLE_COUNT = 48;

const PORTAL_MOTE_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vColor;
void main() {
  vUv = uv;
  #ifdef USE_INSTANCING_COLOR
    vColor = instanceColor;
  #else
    vColor = vec3(0.22, 0.78, 0.56);
  #endif
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}
`;

const PORTAL_MOTE_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
varying vec3 vColor;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float soft = exp(-r * r * 5.2);
  float alpha = clamp(soft * (1.0 - smoothstep(0.65, 1.0, r)) * 0.78, 0.0, 0.78);
  if (alpha < 0.02) discard;
  gl_FragColor = vec4(min(vColor, vec3(0.55, 0.88, 0.68)), alpha);
}
`;

/** 构造带实体真挖孔（圆形陷阱井 + 悬桥深峡槽）的浅橡木立体迷宫板，校验顶面朝上法线与平面木纹 UV（C11） */
function createPerforatedOakDeckGeo(holes, chasms) {
  const shape = new THREE.Shape();
  // 外轮廓严格逆时针（CCW）
  shape.moveTo(-HALF_W, -HALF_H);
  shape.lineTo(HALF_W, -HALF_H);
  shape.lineTo(HALF_W, HALF_H);
  shape.lineTo(-HALF_W, HALF_H);
  shape.closePath();

  // 因 rotateX(-π/2) 将 2D (sx, sy) 映至 3D (sx, -sy)，孔心纵坐标必须取 sy = -hz 杜绝镜像偏差
  for (let i = 0; i < holes.length; i += 1) {
    const [hx, hz] = holes[i];
    const holePath = new THREE.Path();
    holePath.absarc(hx, -hz, HOLE_R, 0, Math.PI * 2, true); // 顺时针（CW）
    shape.holes.push(holePath);
  }

  for (let i = 0; i < chasms.length; i += 1) {
    const c = chasms[i];
    const x0 = c.x - c.w * 0.5;
    const x1 = c.x + c.w * 0.5;
    const y0 = -(c.z + c.d * 0.5);
    const y1 = -(c.z - c.d * 0.5);
    const slot = new THREE.Path();
    // 顺时针矩形挖槽（CW）
    slot.moveTo(x0, y0);
    slot.lineTo(x0, y1);
    slot.lineTo(x1, y1);
    slot.lineTo(x1, y0);
    slot.closePath();
    shape.holes.push(slot);
  }

  const bevel = 0.008;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: DECK_THICK - bevel * 2,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 1,
    curveSegments: 28,
  });
  geo.rotateX(-Math.PI / 2);
  // 挤出前范围 z ∈ [-bevel, depth + bevel]，rotateX(-π/2) 后 y ∈ [-bevel, DECK_THICK - bevel]，下移至顶面严格落 y = 0
  geo.translate(0, -(DECK_THICK - bevel), 0);

  // 校验顶面三角绕序与法线朝向 (+Y)，并重映射无缝橡木平面 UV 与孔壁/峡壁自然比例 UV（C11）
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const triCount = pos.count / 3;
  for (let t = 0; t < triCount; t += 1) {
    const i0 = t * 3;
    const i1 = i0 + 1;
    const i2 = i0 + 2;
    const y0 = pos.getY(i0);
    const y1 = pos.getY(i1);
    const y2 = pos.getY(i2);
    if (Math.abs(y0) < 0.015 && Math.abs(y1) < 0.015 && Math.abs(y2) < 0.015) {
      const ax = pos.getX(i1) - pos.getX(i0);
      const az = pos.getZ(i1) - pos.getZ(i0);
      const bx = pos.getX(i2) - pos.getX(i0);
      const bz = pos.getZ(i2) - pos.getZ(i0);
      const crossY = az * bx - ax * bz;
      if (crossY < 0) {
        const tx = pos.getX(i1);
        const ty = pos.getY(i1);
        const tz = pos.getZ(i1);
        pos.setXYZ(i1, pos.getX(i2), pos.getY(i2), pos.getZ(i2));
        pos.setXYZ(i2, tx, ty, tz);
      }
      for (let k = i0; k <= i2; k += 1) {
        uv.setXY(k, (pos.getX(k) + HALF_W) / BOARD_W, (pos.getZ(k) + HALF_H) / BOARD_H);
      }
    } else {
      for (let k = i0; k <= i2; k += 1) {
        uv.setXY(k, (pos.getX(k) + pos.getZ(k)) * 0.16, pos.getY(k) * 0.45);
      }
    }
  }
  geo.computeVertexNormals();
  uv.needsUpdate = true;
  return geo;
}

/** 构造深井暗影内筒几何（井口上沿 14% 呈古铜暖木受光带 #7a4a2a，向下急剧衰减至井底纯黑 #040302） */
function createWellBarrelGeo() {
  const geo = new THREE.CylinderGeometry(HOLE_R - 0.012, HOLE_R * 0.94, HOLE_DEPTH, 28, 8, true);
  const pos = geo.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const collarCol = new THREE.Color('#7a4a2a');
  const midCol = new THREE.Color('#180e07');
  const botCol = new THREE.Color('#040302');
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i += 1) {
    const t = Math.max(0, Math.min(1, (HOLE_DEPTH * 0.5 - pos.getY(i)) / HOLE_DEPTH));
    if (t < 0.18) {
      tmp.copy(collarCol).lerp(midCol, t / 0.18);
    } else {
      tmp.copy(midCol).lerp(botCol, Math.pow((t - 0.18) / 0.82, 0.72));
    }
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
}

/** 构造带垂直 AO 渐变阴影的四壁深峡内衬几何（上沿 100% 暖暗木 -> 槽底 15% 深暗腔） */
function createChasmLinerGeo(w, d, depth) {
  const hw = w * 0.5;
  const hd = d * 0.5;
  const topC = new THREE.Color('#3e2817');
  const botC = new THREE.Color('#090604');
  const positions = [];
  const colors = [];
  const pushQuad = (x0, z0, x1, z1) => {
    // 朝向峡槽内部的四壁双三角
    positions.push(
      x0, 0, z0, x1, 0, z1, x1, -depth, z1,
      x0, 0, z0, x1, -depth, z1, x0, -depth, z0,
    );
    colors.push(
      topC.r, topC.g, topC.b, topC.r, topC.g, topC.b, botC.r, botC.g, botC.b,
      topC.r, topC.g, topC.b, botC.r, botC.g, botC.b, botC.r, botC.g, botC.b,
    );
  };
  pushQuad(-hw, -hd, hw, -hd);
  pushQuad(hw, -hd, hw, hd);
  pushQuad(hw, hd, -hw, hd);
  pushQuad(-hw, hd, -hw, -hd);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/** 创建单关内容构建与显存零泄漏释放管理器（常驻共享池 vs 单关瞬态池严格隔离） */
export function createLevelBuilder(innerBoardGroup, pbr) {
  const levelRoot = new THREE.Group();
  innerBoardGroup.add(levelRoot);

  const persistentDisposables = [];
  const trackPersist = (item) => {
    persistentDisposables.push(item);
    return item;
  };

  let levelDisposables = [];
  const trackLevel = (item) => {
    levelDisposables.push(item);
    return item;
  };

  // --- 常驻共享材质（跨 8 关零重复分配）---
  const oakDeckMat = trackPersist(new THREE.MeshPhysicalMaterial({
    color: '#ffffff',
    map: pbr.oak.map,
    normalMap: pbr.oak.normalMap,
    normalScale: new THREE.Vector2(0.32, 0.32),
    roughnessMap: pbr.oak.roughnessMap,
    roughness: 0.78,
    metalness: 0.01,
    clearcoat: 0.14,
    clearcoatRoughness: 0.44,
    envMapIntensity: 0.48,
  }));

  const walnutWallMat = trackPersist(new THREE.MeshPhysicalMaterial({
    color: '#ffffff',
    map: pbr.walnut.map,
    normalMap: pbr.walnut.normalMap,
    normalScale: new THREE.Vector2(0.42, 0.42),
    roughnessMap: pbr.walnut.roughnessMap,
    roughness: 1.0,
    metalness: 0.0,
    specularIntensity: 0.22,
    specularColor: new THREE.Color('#9c7656'),
    clearcoat: 0.0,
    envMapIntensity: 0.28,
  }));

  const wellBarrelMat = trackPersist(new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.05,
    envMapIntensity: 0.2,
    side: THREE.BackSide,
  }));

  // 井底与深峡底均采用无环境反射纯暗底，杜绝斜视露出浅灰圆盘
  const wellFloorMat = trackPersist(new THREE.MeshBasicMaterial({
    color: '#040302',
    toneMapped: false,
  }));

  const ferruleMat = trackPersist(new THREE.MeshStandardMaterial({
    color: '#7a4224',
    roughnessMap: pbr.brassRoughness,
    roughness: 0.44,
    metalness: 0.84,
  }));

  const seamDarkMat = trackPersist(new THREE.MeshBasicMaterial({
    color: '#120a05',
    toneMapped: false,
  }));

  const brassMat = trackPersist(new THREE.MeshStandardMaterial({
    color: '#d4a657',
    roughnessMap: pbr.brassRoughness,
    roughness: 0.82,
    metalness: 0.92,
  }));

  const railBrassMat = trackPersist(new THREE.MeshStandardMaterial({
    color: '#e5bc69',
    roughness: 0.22,
    metalness: 0.95,
  }));

  const sleeperMat = trackPersist(new THREE.MeshStandardMaterial({
    color: '#3a2213',
    roughness: 0.78,
    metalness: 0.05,
  }));

  const chasmWallMat = trackPersist(new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.0,
    envMapIntensity: 0.15,
    side: THREE.DoubleSide,
  }));

  const gateWoodMat = trackPersist(new THREE.MeshPhysicalMaterial({
    color: '#9c6839',
    map: pbr.walnut.map,
    normalMap: pbr.walnut.normalMap,
    normalScale: new THREE.Vector2(0.40, 0.40),
    roughness: 0.56,
    clearcoat: 0.32,
  }));

  const coinMat = trackPersist(new THREE.MeshPhysicalMaterial({
    color: '#f2c44d',
    emissive: '#6e4c0e',
    emissiveIntensity: 0.24,
    metalness: 0.94,
    roughness: 0.22,
    clearcoat: 0.28,
    envMapIntensity: 1.55,
  }));

  const keyMat = trackPersist(new THREE.MeshPhysicalMaterial({
    color: '#38c796',
    emissive: '#107856',
    emissiveIntensity: 0.48,
    metalness: 0.12,
    roughness: 0.14,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    flatShading: true,
  }));

  const portalVortexMat = trackPersist(new THREE.MeshBasicMaterial({
    map: pbr.portalVortexMap,
    transparent: true,
    opacity: 0.92,
  }));

  // --- 常驻共享原型几何（8 关复用，切关绝不释放）---
  const wellBarrelGeo = trackPersist(createWellBarrelGeo());
  const wellFloorGeo = trackPersist(new THREE.CircleGeometry(HOLE_R + 0.02, 24));
  wellFloorGeo.rotateX(-Math.PI / 2);
  const ferruleGeo = trackPersist(new THREE.TorusGeometry(HOLE_R + 0.032, 0.048, 12, 32));
  ferruleGeo.rotateX(Math.PI * 0.5);
  const innerSeamGeo = trackPersist(new THREE.TorusGeometry(HOLE_R - 0.008, 0.014, 8, 28));
  innerSeamGeo.rotateX(Math.PI * 0.5);

  const padGrooveGeo = trackPersist(new THREE.TorusGeometry(PAD_R + 0.075, 0.024, 8, 28));
  padGrooveGeo.rotateX(Math.PI * 0.5);
  const padBaseGeo = trackPersist(new THREE.CylinderGeometry(PAD_R + 0.06, PAD_R + 0.085, 0.055, 28));
  const padCapGeo = trackPersist(new THREE.CylinderGeometry(PAD_R - 0.01, PAD_R, 0.085, 28));
  const padGlowRingGeo = trackPersist(new THREE.TorusGeometry(PAD_R * 0.62, 0.024, 10, 28));
  padGlowRingGeo.rotateX(Math.PI * 0.5);

  const pinionHubGeo = trackPersist(new THREE.CylinderGeometry(0.24, 0.24, 0.13, 24));
  pinionHubGeo.rotateZ(Math.PI * 0.5);
  const pinionAxleGeo = trackPersist(new THREE.CylinderGeometry(0.08, 0.08, 0.22, 14));
  pinionAxleGeo.rotateZ(Math.PI * 0.5);
  const pinionToothGeo = trackPersist(new THREE.BoxGeometry(0.13, 0.11, 0.085));
  const rackToothGeo = trackPersist(new THREE.BoxGeometry(0.11, 0.08, 0.095));
  const railPostGeo = trackPersist(new THREE.CylinderGeometry(0.068, 0.082, 0.15, 16));
  const railFlangeGeo = trackPersist(new THREE.CylinderGeometry(0.125, 0.135, 0.036, 18));

  const bumperBodyGeo = trackPersist(new THREE.CylinderGeometry(BUMPER_R * 0.88, BUMPER_R, 0.52, 28));
  const bumperDomeGeo = trackPersist(new THREE.SphereGeometry(BUMPER_R * 0.88, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.5));
  const bumperRingGeo = trackPersist(new THREE.TorusGeometry(BUMPER_R + 0.03, 0.042, 10, 28));
  bumperRingGeo.rotateX(Math.PI * 0.5);

  const turnHubGeo = trackPersist(new THREE.CylinderGeometry(0.22, 0.24, 0.56, 24));
  const turnCapGeo = trackPersist(new THREE.SphereGeometry(0.22, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5));
  const keyCrystalGeo = trackPersist(new THREE.OctahedronGeometry(0.30, 0));
  const keyPedestalGeo = trackPersist(new THREE.CylinderGeometry(0.22, 0.28, 0.08, 20));
  const coinGeo = trackPersist(new THREE.CylinderGeometry(COIN_R, COIN_R, 0.068, 28));
  coinGeo.rotateX(Math.PI * 0.5);
  const coinRimGeo = trackPersist(new THREE.TorusGeometry(COIN_R - 0.022, 0.044, 12, 28));
  const coinInnerRingGeo = trackPersist(new THREE.TorusGeometry(COIN_R * 0.62, 0.016, 8, 24));
  const coinBossGeo = trackPersist(new THREE.OctahedronGeometry(COIN_R * 0.42, 0));

  // 迷宫内板固定四周倒角木边框（内净区 12.0 × 9.0，顶沿齐平挡墙高 0.50 确保满倾绝不冒出外箱顶沿）
  const rimFrameGroup = new THREE.Group();
  innerBoardGroup.add(rimFrameGroup);
  const rimT = 0.44;
  const rimH = 0.72;
  const rimLongGeo = trackPersist(createChamferedBoxGeo(BOARD_W + rimT * 2, rimH, rimT, 0.05));
  const rimShortGeo = trackPersist(createChamferedBoxGeo(rimT, rimH, BOARD_H, 0.05));
  const rimSpecs = [
    [rimLongGeo, 0, 0.14, -(HALF_H + rimT * 0.5)],
    [rimLongGeo, 0, 0.14, HALF_H + rimT * 0.5],
    [rimShortGeo, -(HALF_W + rimT * 0.5), 0.14, 0],
    [rimShortGeo, HALF_W + rimT * 0.5, 0.14, 0],
  ];
  for (const [geo, x, y, z] of rimSpecs) {
    const m = new THREE.Mesh(geo, walnutWallMat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    rimFrameGroup.add(m);
  }

  // 常驻翡翠星盘传送门（3 层反转黄铜刻环 + 翡翠漩涡 + 48 颗标准 NormalBlending 萤光微粒 C11）
  const portalGroup = new THREE.Group();
  innerBoardGroup.add(portalGroup);

  const portalRingGeos = [
    trackPersist(new THREE.TorusGeometry(0.62, 0.036, 12, 36)),
    trackPersist(new THREE.TorusGeometry(0.51, 0.032, 12, 36)),
    trackPersist(new THREE.TorusGeometry(0.40, 0.028, 12, 32)),
  ];
  const portalRings = portalRingGeos.map((g, idx) => {
    const m = new THREE.Mesh(g, idx === 2 ? keyMat : brassMat);
    m.rotation.x = Math.PI * 0.5 + (idx - 1) * 0.22;
    m.position.y = 0.14 + idx * 0.04;
    portalGroup.add(m);
    return m;
  });

  const portalDiscGeo = trackPersist(new THREE.CircleGeometry(0.44, 32));
  portalDiscGeo.rotateX(-Math.PI * 0.5);
  const portalDisc = new THREE.Mesh(portalDiscGeo, portalVortexMat);
  portalDisc.position.y = 0.015;
  portalGroup.add(portalDisc);

  // 星盘微粒（C04 frustumCulled=false, C11 白昼用 NormalBlending 防爆白, C10 预初始化 instanceColor）
  const moteGeo = trackPersist(new THREE.PlaneGeometry(0.11, 0.11));
  const moteMat = trackPersist(new THREE.ShaderMaterial({
    vertexShader: PORTAL_MOTE_VERT,
    fragmentShader: PORTAL_MOTE_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
  }));
  const moteInst = trackPersist(new THREE.InstancedMesh(moteGeo, moteMat, PORTAL_PARTICLE_COUNT));
  moteInst.frustumCulled = false;
  moteInst.renderOrder = 6;
  portalGroup.add(moteInst);

  const moteSeeds = [];
  for (let i = 0; i < PORTAL_PARTICLE_COUNT; i += 1) {
    moteSeeds.push({
      ang: (i / PORTAL_PARTICLE_COUNT) * Math.PI * 2,
      rad: 0.16 + ((i * 37) % 100) / 100 * 0.42,
      phase: ((i * 73) % 100) / 100,
      speed: 0.35 + ((i * 19) % 100) / 100 * 0.45,
      scale: 0.65 + ((i * 53) % 100) / 100 * 0.70,
    });
  }

  // --- 动态单关机关视觉句柄 ---
  let padHandles = [];
  let gateHandles = [];
  let bumperHandles = [];
  let turnstileHandles = [];
  let keyHandles = [];
  let coinHandles = [];
  let currentPortalPos = [0, 0];
  let darkMode = false;

  /** 完整释放当前关卡的真挖孔底板、挡墙与单关机关专属显存（零显存泄漏红线） */
  function disposeLevel() {
    while (levelRoot.children.length > 0) {
      levelRoot.remove(levelRoot.children[0]);
    }
    for (let i = 0; i < levelDisposables.length; i += 1) {
      levelDisposables[i].dispose();
    }
    levelDisposables = [];
    padHandles = [];
    gateHandles = [];
    bumperHandles = [];
    turnstileHandles = [];
    keyHandles = [];
    coinHandles = [];
  }

  /** 根据关卡数据构建真挖孔底板、井筒套环、挡墙与全部 6 大机械机关 */
  function buildLevel(levelDef) {
    disposeLevel();

    // 1. 真正多边形挖孔浅橡木底板（含陷阱圆井与悬桥深峡槽）
    const chasms = (levelDef.bridges || []).map((b) => b.chasm);
    const deckGeo = trackLevel(createPerforatedOakDeckGeo(levelDef.holes || [], chasms));
    const deckMesh = new THREE.Mesh(deckGeo, oakDeckMat);
    deckMesh.receiveShadow = true;
    levelRoot.add(deckMesh);

    // 2. 每口真挖孔陷阱井立体套件：深井内筒 + 炭黑井底 + 古铜套环 + 内缘暗缝
    for (const [hx, hz] of levelDef.holes || []) {
      const barrel = new THREE.Mesh(wellBarrelGeo, wellBarrelMat);
      barrel.position.set(hx, -HOLE_DEPTH * 0.5, hz);
      const floor = new THREE.Mesh(wellFloorGeo, wellFloorMat);
      floor.position.set(hx, -HOLE_DEPTH, hz);
      const rim = new THREE.Mesh(ferruleGeo, ferruleMat);
      rim.position.set(hx, 0.002, hz);
      rim.receiveShadow = true;
      const innerSeam = new THREE.Mesh(innerSeamGeo, seamDarkMat);
      innerSeam.position.set(hx, 0.012, hz);
      levelRoot.add(barrel, floor, rim, innerSeam);
    }

    // 3. 倒角北美黑胡桃木迷宫挡墙（顶部 0.05 倒角反光棱线）
    for (const [wx, wz, ww, wd] of levelDef.walls || []) {
      const wGeo = trackLevel(createChamferedBoxGeo(ww, WALL_HEIGHT, wd, WALL_BEVEL));
      const wMesh = new THREE.Mesh(wGeo, walnutWallMat);
      wMesh.position.set(wx, WALL_HEIGHT * 0.5, wz);
      wMesh.castShadow = true;
      wMesh.receiveShadow = true;
      levelRoot.add(wMesh);
    }

    // 4. 机关 1：立雕黄铜凹槽压力踏板 & 顶置黄铜齿条与啮合齿轮升降木闸
    for (const p of levelDef.pads || []) {
      const padRingMat = trackLevel(new THREE.MeshStandardMaterial({
        color: '#f2c152',
        emissive: '#d6821c',
        emissiveIntensity: 0.45,
        metalness: 0.85,
        roughness: 0.26,
      }));
      const groove = new THREE.Mesh(padGrooveGeo, seamDarkMat);
      groove.position.set(p.x, 0.006, p.z);
      const base = new THREE.Mesh(padBaseGeo, brassMat);
      base.position.set(p.x, 0.025, p.z);
      const capGroup = new THREE.Group();
      capGroup.position.set(p.x, 0.068, p.z);
      const cap = new THREE.Mesh(padCapGeo, railBrassMat);
      cap.castShadow = true;
      const glowRing = new THREE.Mesh(padGlowRingGeo, padRingMat);
      glowRing.position.y = 0.044;
      capGroup.add(cap, glowRing);
      levelRoot.add(groove, base, capGroup);
      padHandles.push({ id: p.id, cap: capGroup, mat: padRingMat });
    }

    for (const g of levelDef.gates || []) {
      const holder = new THREE.Group();
      holder.position.set(g.x, 0, g.z);

      const gateLeaf = new THREE.Group();
      gateLeaf.position.y = 0.32;
      const gateGeo = trackLevel(createChamferedBoxGeo(g.w, 0.64, g.d, 0.035));
      const gateMesh = new THREE.Mesh(gateGeo, gateWoodMat);
      gateMesh.castShadow = true;
      gateMesh.receiveShadow = true;
      gateLeaf.add(gateMesh);

      // 门闸顶部 7 齿清晰立体黄铜齿条，压在深胡桃闸体上保证全景可读
      const isHoriz = g.w >= g.d;
      const rackLen = Math.max(g.w, g.d) - 0.16;
      const rackBarGeo = trackLevel(new THREE.BoxGeometry(isHoriz ? rackLen : 0.13, 0.05, isHoriz ? 0.13 : rackLen));
      const rackBar = new THREE.Mesh(rackBarGeo, brassMat);
      rackBar.position.y = 0.34;
      gateLeaf.add(rackBar);
      const rackTeethCount = 7;
      for (let rt = 0; rt < rackTeethCount; rt += 1) {
        const u = -rackLen * 0.42 + (rt / (rackTeethCount - 1)) * rackLen * 0.84;
        const tMesh = new THREE.Mesh(rackToothGeo, railBrassMat);
        tMesh.position.set(isHoriz ? u : 0, 0.40, isHoriz ? 0 : u);
        tMesh.castShadow = true;
        gateLeaf.add(tMesh);
      }
      holder.add(gateLeaf);

      // 朝向镜头侧显眼外露的 8 齿黄铜啮合小齿轮与铜支架（避免被邻墙遮挡，全景与特写一眼可辨）
      const pinionGroup = new THREE.Group();
      const hub = new THREE.Mesh(pinionHubGeo, brassMat);
      hub.castShadow = true;
      const axle = new THREE.Mesh(pinionAxleGeo, seamDarkMat);
      pinionGroup.add(hub, axle);
      for (let ti = 0; ti < 8; ti += 1) {
        const a = (ti / 8) * Math.PI * 2;
        const tooth = new THREE.Mesh(pinionToothGeo, railBrassMat);
        tooth.position.set(0, Math.cos(a) * 0.27, Math.sin(a) * 0.27);
        tooth.rotation.x = -a;
        tooth.castShadow = true;
        pinionGroup.add(tooth);
      }
      // 垂直木闸将齿轮架于木闸右侧上方开阔处，水平木闸架于前侧上方
      if (isHoriz) {
        pinionGroup.rotation.y = Math.PI * 0.5;
        pinionGroup.position.set(0, 0.62, g.d * 0.5 + 0.16);
      } else {
        pinionGroup.position.set(g.w * 0.5 + 0.16, 0.62, 0);
      }
      holder.add(pinionGroup);

      // 门槽黄铜包边与内部暗缝
      const slotRimGeo = trackLevel(new THREE.BoxGeometry(g.w + 0.14, 0.03, g.d + 0.14));
      const slotRim = new THREE.Mesh(slotRimGeo, brassMat);
      slotRim.position.y = 0.012;
      const slotShadowGeo = trackLevel(new THREE.PlaneGeometry(g.w + 0.05, g.d + 0.05));
      slotShadowGeo.rotateX(-Math.PI / 2);
      const slotShadow = new THREE.Mesh(slotShadowGeo, seamDarkMat);
      slotShadow.position.y = 0.029;
      holder.add(slotRim, slotShadow);

      levelRoot.add(holder);
      gateHandles.push({ id: g.id, gateMesh: gateLeaf, pinion: pinionGroup, isHoriz });
    }

    // 5. 机关 2：弹性黄铜碰撞柱（带顶帽与发光脉冲环）
    for (const b of levelDef.bumpers || []) {
      const grp = new THREE.Group();
      grp.position.set(b.x, 0, b.z);
      const body = new THREE.Mesh(bumperBodyGeo, brassMat);
      body.position.y = 0.26;
      body.castShadow = true;
      const dome = new THREE.Mesh(bumperDomeGeo, railBrassMat);
      dome.position.y = 0.52;
      const ringMat = trackLevel(new THREE.MeshStandardMaterial({
        color: '#f2be5c',
        emissive: '#e89328',
        emissiveIntensity: 0.38,
        metalness: 0.72,
        roughness: 0.25,
      }));
      const ring = new THREE.Mesh(bumperRingGeo, ringMat);
      ring.position.y = 0.34;
      grp.add(body, dome, ring);
      levelRoot.add(grp);
      bumperHandles.push({ id: b.id, grp, ringMat });
    }

    // 6. 机关 3：阻尼旋转十字木叶轮（中心铜帽 + 4 片倒角胡桃木桨）
    for (const t of levelDef.turnstiles || []) {
      const pivot = new THREE.Group();
      pivot.position.set(t.x, 0, t.z);
      const hub = new THREE.Mesh(turnHubGeo, brassMat);
      hub.position.y = 0.28;
      hub.castShadow = true;
      const cap = new THREE.Mesh(turnCapGeo, railBrassMat);
      cap.position.y = 0.56;
      pivot.add(hub, cap);

      const bladeLen = t.radius * 2.0;
      const bladeGeo = trackLevel(createChamferedBoxGeo(bladeLen, 0.44, 0.16, 0.025));
      const b1 = new THREE.Mesh(bladeGeo, walnutWallMat);
      b1.position.y = 0.24;
      b1.castShadow = true;
      b1.receiveShadow = true;
      const b2 = new THREE.Mesh(bladeGeo, walnutWallMat);
      b2.position.y = 0.24;
      b2.rotation.y = Math.PI * 0.5;
      b2.castShadow = true;
      b2.receiveShadow = true;
      pivot.add(b1, b2);

      // 单向棘轮叶轮在铜帽侧加一枚清晰方向铜钉标识
      if (t.oneWay) {
        const ratGeo = trackLevel(new THREE.BoxGeometry(0.10, 0.06, 0.36));
        const rat = new THREE.Mesh(ratGeo, railBrassMat);
        rat.position.set(0, 0.52, 0.26);
        pivot.add(rat);
      }

      levelRoot.add(pivot);
      turnstileHandles.push({ id: t.id, pivot });
    }

    // 7. 机关 4：窄脊黄铜双轨悬桥（AO 四壁深峡槽 + 槽内胡桃木枕 + 两端黄铜立柱锚座与抛光双轨）
    const bridges = levelDef.bridges || [];
    for (const br of bridges) {
      const ch = br.chasm;
      const linerGeo = trackLevel(createChasmLinerGeo(ch.w - 0.02, ch.d - 0.02, HOLE_DEPTH));
      const linerMesh = new THREE.Mesh(linerGeo, chasmWallMat);
      linerMesh.position.set(ch.x, -0.005, ch.z);
      levelRoot.add(linerMesh);

      const cFloorGeo = trackLevel(new THREE.PlaneGeometry(ch.w + 0.06, ch.d + 0.06));
      cFloorGeo.rotateX(-Math.PI / 2);
      const cFloor = new THREE.Mesh(cFloorGeo, wellFloorMat);
      cFloor.position.set(ch.x, -HOLE_DEPTH, ch.z);
      levelRoot.add(cFloor);

      // 峡口四周亮色微倒角包边线强化真挖槽纵深
      const edgeH = 0.024;
      const edgeT = 0.045;
      const edgeLongGeo = trackLevel(new THREE.BoxGeometry(ch.w + edgeT * 2, edgeH, edgeT));
      const edgeShortGeo = trackLevel(new THREE.BoxGeometry(edgeT, edgeH, ch.d));
      const eN = new THREE.Mesh(edgeLongGeo, brassMat); eN.position.set(ch.x, 0.004, ch.z - ch.d * 0.5 - edgeT * 0.5);
      const eS = new THREE.Mesh(edgeLongGeo, brassMat); eS.position.set(ch.x, 0.004, ch.z + ch.d * 0.5 + edgeT * 0.5);
      const eW = new THREE.Mesh(edgeShortGeo, brassMat); eW.position.set(ch.x - ch.w * 0.5 - edgeT * 0.5, 0.004, ch.z);
      const eE = new THREE.Mesh(edgeShortGeo, brassMat); eE.position.set(ch.x + ch.w * 0.5 + edgeT * 0.5, 0.004, ch.z);
      levelRoot.add(eN, eS, eW, eE);

      const alongX = br.axis === 'x';
      const innerSpan = alongX ? ch.w : ch.d;
      const span = innerSpan + 0.34;
      const railGeo = trackLevel(new THREE.CylinderGeometry(0.052, 0.052, span, 16));
      if (alongX) railGeo.rotateZ(Math.PI * 0.5);
      else railGeo.rotateX(Math.PI * 0.5);

      const railHalfOffset = 0.28; // 双轨中心距 0.56，稳托 R=0.36 滚球
      for (const s of [-1, 1]) {
        const rail = new THREE.Mesh(railGeo, railBrassMat);
        rail.position.set(
          alongX ? br.x : br.x + s * railHalfOffset,
          0.11,
          alongX ? br.z + s * railHalfOffset : br.z,
        );
        rail.castShadow = true;
        levelRoot.add(rail);

        // 双轨两端落地黄铜锚定短立柱与宽底座法兰（稳坐峡口包边之上）
        for (const endDir of [-1, 1]) {
          const endOff = endDir * (innerSpan * 0.5 + 0.14);
          const px = alongX ? br.x + endOff : br.x + s * railHalfOffset;
          const pz = alongX ? br.z + s * railHalfOffset : br.z + endOff;
          const post = new THREE.Mesh(railPostGeo, railBrassMat);
          post.position.set(px, 0.075, pz);
          post.castShadow = true;
          const flange = new THREE.Mesh(railFlangeGeo, brassMat);
          flange.position.set(px, 0.018, pz);
          levelRoot.add(post, flange);
        }
      }

      // 等距胡桃木枕严格收于深峡槽宽以内
      const sleeperGeo = trackLevel(new THREE.BoxGeometry(alongX ? 0.14 : 0.78, 0.08, alongX ? 0.78 : 0.14));
      const count = Math.max(4, Math.floor((innerSpan - 0.36) / 0.44));
      const usableSpan = Math.max(0.4, innerSpan - 0.42);
      for (let i = 0; i < count; i += 1) {
        const u = -usableSpan * 0.5 + (i / Math.max(1, count - 1)) * usableSpan;
        const sl = new THREE.Mesh(sleeperGeo, sleeperMat);
        sl.position.set(alongX ? br.x + u : br.x, 0.025, alongX ? br.z : br.z + u);
        levelRoot.add(sl);
      }
    }

    // 8. 机关 5：双密钥翡翠八面晶石
    for (const k of levelDef.keys || []) {
      const grp = new THREE.Group();
      grp.position.set(k.x, 0, k.z);
      const ped = new THREE.Mesh(keyPedestalGeo, brassMat);
      ped.position.y = 0.04;
      const crystal = new THREE.Mesh(keyCrystalGeo, keyMat);
      crystal.position.y = 0.44;
      crystal.castShadow = true;
      grp.add(ped, crystal);
      levelRoot.add(grp);
      keyHandles.push({ id: k.id, crystal, ped });
    }

    // 9. 机关 6：滚边浅浮雕黄金 Bonus 晶币（悬桥上方晶币自动抬升至导轨顶面之上杜绝穿模）
    for (const c of levelDef.coins || []) {
      const overBridge = bridges.some((br) => (
        Math.abs(c.x - br.chasm.x) < br.chasm.w * 0.5 + 0.1
        && Math.abs(c.z - br.chasm.z) < br.chasm.d * 0.5 + 0.1
      ));
      const baseY = overBridge ? 0.48 : 0.35;
      const coinGrp = new THREE.Group();
      coinGrp.position.set(c.x, baseY, c.z);
      const disc = new THREE.Mesh(coinGeo, coinMat);
      disc.castShadow = true;
      const rim = new THREE.Mesh(coinRimGeo, coinMat);
      const innerF = new THREE.Mesh(coinInnerRingGeo, railBrassMat);
      innerF.position.z = 0.032;
      const innerB = new THREE.Mesh(coinInnerRingGeo, railBrassMat);
      innerB.position.z = -0.032;
      const boss = new THREE.Mesh(coinBossGeo, railBrassMat);
      boss.scale.set(1.0, 1.0, 0.52);
      coinGrp.add(disc, rim, innerF, innerB, boss);
      levelRoot.add(coinGrp);
      coinHandles.push({ id: c.id, mesh: coinGrp, baseY });
    }

    // 定位常驻翡翠星盘传送门
    currentPortalPos = [levelDef.goal[0], levelDef.goal[1]];
    portalGroup.position.set(currentPortalPos[0], 0, currentPortalPos[1]);
  }

  const dummy = new THREE.Object3D();
  const tmpCol = new THREE.Color();
  const invQuat = new THREE.Quaternion();

  /** 按帧同步 6 大机械机关动态姿态与翡翠星盘反转刻环/上升萤光微粒 */
  function sync(simState, timeSec, camera, isDark) {
    if (isDark !== darkMode) {
      darkMode = isDark;
      // 暗夜开启细腻加色辉光，亮昼保持标准 NormalBlending 杜绝纯白溢出（C11）
      if (darkMode) {
        configureAlphaSafeBlending(moteMat, 'additive');
      } else {
        moteMat.blending = THREE.NormalBlending;
        moteMat.needsUpdate = true;
      }
    }

    // 1. 压力铜扣呼吸与下陷
    for (let i = 0; i < padHandles.length; i += 1) {
      const h = padHandles[i];
      const st = simState.pads[i];
      if (!st) continue;
      h.cap.position.y = st.pressed ? 0.035 : 0.068;
      h.mat.emissiveIntensity = st.pressed ? 0.85 : (0.34 + 0.16 * Math.sin(timeSec * 7.5 + i));
    }

    // 2. 升降木闸与齿轮啮合转动
    for (let i = 0; i < gateHandles.length; i += 1) {
      const h = gateHandles[i];
      const st = simState.gates[i];
      if (!st) continue;
      const p = st.openProgress;
      // 带平滑下沉的木闸位移（y: 0.32 -> -0.36）与外露 8 齿黄铜齿轮同轴啮合转动
      h.gateMesh.position.y = 0.32 - p * 0.68;
      h.pinion.rotation.x = p * Math.PI * 2.5;
    }

    // 3. 弹性黄铜柱受击脉冲与光环辉光
    for (let i = 0; i < bumperHandles.length; i += 1) {
      const h = bumperHandles[i];
      const st = simState.bumpers[i];
      if (!st) continue;
      const pulse = st.pulse;
      const sc = 1.0 + 0.14 * Math.sin(pulse * Math.PI);
      h.grp.scale.set(sc, 1.0 + 0.06 * pulse, sc);
      h.ringMat.emissiveIntensity = 0.36 + pulse * 1.45;
    }

    // 4. 阻尼十字木叶轮实时角度
    for (let i = 0; i < turnstileHandles.length; i += 1) {
      const h = turnstileHandles[i];
      const st = simState.turnstiles[i];
      if (!st) continue;
      h.pivot.rotation.y = st.angle;
    }

    // 5. 双密钥翡翠晶石自转悬浮与拾取隐身
    for (let i = 0; i < keyHandles.length; i += 1) {
      const h = keyHandles[i];
      const st = simState.keys[i];
      if (!st) continue;
      h.crystal.visible = !st.collected;
      if (!st.collected) {
        h.crystal.rotation.y = timeSec * 1.35 + i * 1.4;
        h.crystal.position.y = 0.44 + Math.sin(timeSec * 2.8 + i) * 0.065;
      }
    }

    // 6. Bonus 黄金晶币优雅自转与拾取隐身
    for (let i = 0; i < coinHandles.length; i += 1) {
      const h = coinHandles[i];
      const st = simState.coins[i];
      if (!st) continue;
      h.mesh.visible = !st.collected;
      if (!st.collected) {
        h.mesh.rotation.y = timeSec * 1.15 + i * 0.9;
        h.mesh.position.y = h.baseY + Math.sin(timeSec * 2.8 + i * 1.2) * 0.03;
      }
    }

    // 7. 翡翠星盘三环反向旋转与上升萤光微粒
    const unlocked = simState.portalUnlocked;
    const speedMult = unlocked ? 1.0 : 0.25;
    portalRings[0].rotation.z = timeSec * 0.85 * speedMult;
    portalRings[1].rotation.z = -timeSec * 1.15 * speedMult;
    portalRings[2].rotation.z = timeSec * 1.55 * speedMult;
    portalDisc.rotation.y = -timeSec * (unlocked ? 1.1 : 0.25);
    portalVortexMat.opacity = unlocked ? 0.92 : 0.36;

    if (camera) {
      portalGroup.getWorldQuaternion(invQuat).invert().multiply(camera.quaternion);
    }

    const activeCount = unlocked ? PORTAL_PARTICLE_COUNT : 12;
    const winBoost = simState.status === 'won' ? 1.35 : 1.0;
    for (let i = 0; i < activeCount; i += 1) {
      const s = moteSeeds[i];
      const life = (s.phase + timeSec * s.speed * (unlocked ? 1.0 : 0.4)) % 1.0;
      const ang = s.ang + timeSec * 0.9;
      const rad = s.rad * (1.0 - life * 0.35);
      const y = 0.08 + life * 1.25 * winBoost;
      const fade = Math.sin(life * Math.PI);
      dummy.position.set(Math.cos(ang) * rad, y, Math.sin(ang) * rad);
      dummy.quaternion.copy(invQuat);
      dummy.scale.setScalar(s.scale * (0.45 + 0.55 * fade));
      dummy.updateMatrix();
      moteInst.setMatrixAt(i, dummy.matrix);
      // 真线性翡翠绿（亮昼下绝不溢白）
      tmpCol.setRGB(0.14 * fade, 0.64 * fade, 0.42 * fade);
      moteInst.setColorAt(i, tmpCol);
    }
    moteInst.count = activeCount;
    moteInst.instanceMatrix.needsUpdate = true;
    if (moteInst.instanceColor) moteInst.instanceColor.needsUpdate = true;
  }

  /** 启动 PSO 预热钩子：无条件初始化星盘着色实例池并预编译门闸/悬桥/深峡全部常驻共享材质 */
  function getWarmupHook() {
    const prevCount = moteInst.count;
    dummy.position.set(0, 0.2, 0);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(0.05);
    dummy.updateMatrix();
    tmpCol.setRGB(0.14, 0.62, 0.40);
    moteInst.setColorAt(0, tmpCol);
    moteInst.instanceColor.needsUpdate = true;
    moteInst.setMatrixAt(0, dummy.matrix);
    moteInst.instanceMatrix.needsUpdate = true;
    moteInst.count = Math.max(1, prevCount);

    const warmupMats = [gateWoodMat, railBrassMat, sleeperMat, chasmWallMat];
    const extras = warmupMats.map((mat) => {
      const m = new THREE.Mesh(coinGeo, mat);
      m.position.set(0, -10, 0);
      m.frustumCulled = false;
      innerBoardGroup.add(m);
      return m;
    });

    return () => {
      for (let i = 0; i < extras.length; i += 1) {
        innerBoardGroup.remove(extras[i]);
      }
      moteInst.count = prevCount;
    };
  }

  function dispose() {
    disposeLevel();
    innerBoardGroup.remove(levelRoot);
    innerBoardGroup.remove(rimFrameGroup);
    innerBoardGroup.remove(portalGroup);
    for (let i = 0; i < persistentDisposables.length; i += 1) {
      persistentDisposables[i].dispose();
    }
  }

  return {
    levelRoot,
    portalGroup,
    buildLevel,
    disposeLevel,
    sync,
    getWarmupHook,
    getPortalWorldPos: (out) => {
      portalGroup.getWorldPosition(out);
      return out;
    },
    dispose,
  };
}
