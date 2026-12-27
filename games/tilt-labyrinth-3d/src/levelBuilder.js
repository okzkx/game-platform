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

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: DECK_THICK,
    bevelEnabled: false,
    curveSegments: 28,
  });
  geo.rotateX(-Math.PI / 2);
  // 使顶面严格落在 y = 0 滚球基准面，板底位于 y = -DECK_THICK
  geo.translate(0, -DECK_THICK, 0);

  // 校验顶面三角绕序与法线朝向 (+Y) 并重映射无缝橡木平面 UV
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
    if (Math.abs(y0) < 1e-3 && Math.abs(y1) < 1e-3 && Math.abs(y2) < 1e-3) {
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
    }
  }
  geo.computeVertexNormals();
  uv.needsUpdate = true;
  return geo;
}

/** 构造深井暗影内筒几何（顶部暖胡桃暗影 #3e2817 -> 井底纯黑 #040302） */
function createWellBarrelGeo() {
  const geo = new THREE.CylinderGeometry(HOLE_R, HOLE_R * 0.96, HOLE_DEPTH, 28, 4, true);
  const pos = geo.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const topCol = new THREE.Color('#422a18');
  const botCol = new THREE.Color('#040302');
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i += 1) {
    const t = Math.max(0, Math.min(1, (HOLE_DEPTH * 0.5 - pos.getY(i)) / HOLE_DEPTH));
    tmp.copy(topCol).lerp(botCol, Math.pow(t, 0.75));
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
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
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: pbr.oak.roughnessMap,
    roughness: 0.88,
    metalness: 0.02,
    clearcoat: 0.36,
    clearcoatRoughness: 0.22,
  }));

  const walnutWallMat = trackPersist(new THREE.MeshPhysicalMaterial({
    color: '#ffffff',
    map: pbr.walnut.map,
    normalMap: pbr.walnut.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: pbr.walnut.roughnessMap,
    roughness: 0.88,
    metalness: 0.02,
    clearcoat: 0.60,
    clearcoatRoughness: 0.18,
  }));

  const wellBarrelMat = trackPersist(new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.0,
    side: THREE.BackSide,
  }));

  const wellFloorMat = trackPersist(new THREE.MeshBasicMaterial({ color: '#050403' }));

  const ferruleMat = trackPersist(new THREE.MeshStandardMaterial({
    color: '#9c3e2c',
    roughnessMap: pbr.brassRoughness,
    roughness: 0.72,
    metalness: 0.78,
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
    color: '#110a06',
    roughness: 0.95,
    metalness: 0.0,
  }));

  const gateWoodMat = trackPersist(new THREE.MeshPhysicalMaterial({
    color: '#9c6839',
    map: pbr.walnut.map,
    normalMap: pbr.walnut.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.55,
    clearcoat: 0.45,
  }));

  const coinMat = trackPersist(new THREE.MeshPhysicalMaterial({
    color: '#f0c454',
    emissive: '#8f6314',
    emissiveIntensity: 0.22,
    metalness: 0.92,
    roughness: 0.20,
    clearcoat: 0.35,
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

  const padBaseGeo = trackPersist(new THREE.CylinderGeometry(PAD_R + 0.06, PAD_R + 0.09, 0.05, 28));
  const padCapGeo = trackPersist(new THREE.CylinderGeometry(PAD_R, PAD_R, 0.07, 28));
  const pinionGeo = trackPersist(new THREE.CylinderGeometry(0.14, 0.14, 0.08, 12));
  pinionGeo.rotateZ(Math.PI * 0.5);

  const bumperBodyGeo = trackPersist(new THREE.CylinderGeometry(BUMPER_R * 0.88, BUMPER_R, 0.52, 28));
  const bumperDomeGeo = trackPersist(new THREE.SphereGeometry(BUMPER_R * 0.88, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.5));
  const bumperRingGeo = trackPersist(new THREE.TorusGeometry(BUMPER_R + 0.03, 0.042, 10, 28));
  bumperRingGeo.rotateX(Math.PI * 0.5);

  const turnHubGeo = trackPersist(new THREE.CylinderGeometry(0.22, 0.24, 0.56, 24));
  const turnCapGeo = trackPersist(new THREE.SphereGeometry(0.22, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5));
  const keyCrystalGeo = trackPersist(new THREE.OctahedronGeometry(0.30, 0));
  const keyPedestalGeo = trackPersist(new THREE.CylinderGeometry(0.22, 0.28, 0.08, 20));
  const coinGeo = trackPersist(new THREE.CylinderGeometry(COIN_R, COIN_R, 0.06, 28));
  coinGeo.rotateX(Math.PI * 0.5);

  // 迷宫内板固定四周倒角木边框（内净区 12.0 × 9.0）
  const rimFrameGroup = new THREE.Group();
  innerBoardGroup.add(rimFrameGroup);
  const rimT = 0.44;
  const rimH = 0.86;
  const rimLongGeo = trackPersist(createChamferedBoxGeo(BOARD_W + rimT * 2, rimH, rimT, 0.05));
  const rimShortGeo = trackPersist(createChamferedBoxGeo(rimT, rimH, BOARD_H, 0.05));
  const rimSpecs = [
    [rimLongGeo, 0, 0.24, -(HALF_H + rimT * 0.5)],
    [rimLongGeo, 0, 0.24, HALF_H + rimT * 0.5],
    [rimShortGeo, -(HALF_W + rimT * 0.5), 0.24, 0],
    [rimShortGeo, HALF_W + rimT * 0.5, 0.24, 0],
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

    // 2. 每口真挖孔陷阱井立体三件套：深井内筒 + 炭黑井底 + 古铜倒角套环
    for (const [hx, hz] of levelDef.holes || []) {
      const barrel = new THREE.Mesh(wellBarrelGeo, wellBarrelMat);
      barrel.position.set(hx, -HOLE_DEPTH * 0.5, hz);
      const floor = new THREE.Mesh(wellFloorGeo, wellFloorMat);
      floor.position.set(hx, -HOLE_DEPTH, hz);
      const rim = new THREE.Mesh(ferruleGeo, ferruleMat);
      rim.position.set(hx, 0.002, hz);
      rim.receiveShadow = true;
      levelRoot.add(barrel, floor, rim);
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

    // 4. 机关 1：发光微陷黄铜压力踏板 & 齿轮升降木闸
    for (const p of levelDef.pads || []) {
      const padMat = trackLevel(new THREE.MeshStandardMaterial({
        color: '#e0ad48',
        emissive: '#d6821c',
        emissiveIntensity: 0.42,
        metalness: 0.82,
        roughness: 0.28,
      }));
      const base = new THREE.Mesh(padBaseGeo, brassMat);
      base.position.set(p.x, 0.015, p.z);
      const cap = new THREE.Mesh(padCapGeo, padMat);
      cap.position.set(p.x, 0.045, p.z);
      levelRoot.add(base, cap);
      padHandles.push({ id: p.id, cap, mat: padMat });
    }

    for (const g of levelDef.gates || []) {
      const holder = new THREE.Group();
      holder.position.set(g.x, 0, g.z);
      const gateGeo = trackLevel(createChamferedBoxGeo(g.w, 0.64, g.d, 0.035));
      const gateMesh = new THREE.Mesh(gateGeo, gateWoodMat);
      gateMesh.castShadow = true;
      gateMesh.receiveShadow = true;
      gateMesh.position.y = 0.32;
      holder.add(gateMesh);

      // 门闸两侧 8 齿黄铜齿条与啮合小齿轮
      const isHoriz = g.w >= g.d;
      const pinion = new THREE.Mesh(pinionGeo, brassMat);
      if (isHoriz) {
        pinion.position.set(g.w * 0.5 + 0.08, 0.14, 0);
      } else {
        pinion.rotation.y = Math.PI * 0.5;
        pinion.position.set(0, 0.14, g.d * 0.5 + 0.08);
      }
      holder.add(pinion);

      // 门槽黄铜包边底座
      const slotRimGeo = trackLevel(new THREE.BoxGeometry(g.w + 0.10, 0.03, g.d + 0.10));
      const slotRim = new THREE.Mesh(slotRimGeo, brassMat);
      slotRim.position.y = 0.015;
      holder.add(slotRim);

      levelRoot.add(holder);
      gateHandles.push({ id: g.id, gateMesh, pinion, isHoriz });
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

    // 7. 机关 4：窄脊黄铜双轨悬桥（横跨真挖孔深峡槽 + 木枕 + 两条抛光黄铜导轨）
    for (const br of levelDef.bridges || []) {
      const ch = br.chasm;
      const wallDepth = 0.85;
      // 深峡四壁暗衬与深底板
      const cFloorGeo = trackLevel(new THREE.BoxGeometry(ch.w + 0.08, 0.08, ch.d + 0.08));
      const cFloor = new THREE.Mesh(cFloorGeo, chasmWallMat);
      cFloor.position.set(ch.x, -wallDepth, ch.z);
      levelRoot.add(cFloor);

      const alongX = br.axis === 'x';
      const span = alongX ? ch.w + 0.32 : ch.d + 0.32;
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
      }

      // 等距胡桃木枕与端头铜扣
      const sleeperGeo = trackLevel(new THREE.BoxGeometry(alongX ? 0.14 : 0.86, 0.08, alongX ? 0.86 : 0.14));
      const count = Math.max(3, Math.floor(span / 0.42));
      for (let i = 0; i < count; i += 1) {
        const u = -span * 0.44 + (i / Math.max(1, count - 1)) * span * 0.88;
        const sl = new THREE.Mesh(sleeperGeo, sleeperMat);
        sl.position.set(alongX ? br.x + u : br.x, 0.03, alongX ? br.z : br.z + u);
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

    // 9. 机关 6：3 枚 Bonus 黄金晶币
    for (const c of levelDef.coins || []) {
      const m = new THREE.Mesh(coinGeo, coinMat);
      m.position.set(c.x, 0.34, c.z);
      m.castShadow = true;
      levelRoot.add(m);
      coinHandles.push({ id: c.id, mesh: m });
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
      h.cap.position.y = st.pressed ? 0.015 : 0.048;
      h.mat.emissiveIntensity = st.pressed ? 0.85 : (0.34 + 0.16 * Math.sin(timeSec * 7.5 + i));
    }

    // 2. 升降木闸与齿轮啮合转动
    for (let i = 0; i < gateHandles.length; i += 1) {
      const h = gateHandles[i];
      const st = simState.gates[i];
      if (!st) continue;
      const p = st.openProgress;
      // 带轻微回弹的平滑下沉（y: 0.32 -> -0.36）
      h.gateMesh.position.y = 0.32 - p * 0.68;
      if (h.isHoriz) h.pinion.rotation.x = p * Math.PI * 2.5;
      else h.pinion.rotation.z = -p * Math.PI * 2.5;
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

    // 6. Bonus 黄金晶币自转与拾取隐身
    for (let i = 0; i < coinHandles.length; i += 1) {
      const h = coinHandles[i];
      const st = simState.coins[i];
      if (!st) continue;
      h.mesh.visible = !st.collected;
      if (!st.collected) {
        h.mesh.rotation.z = timeSec * 2.3 + i * 0.9;
        h.mesh.position.y = 0.33 + Math.sin(timeSec * 3.2 + i * 1.2) * 0.035;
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

  /** 启动 PSO 预热钩子：无条件初始化星盘着色实例池并预编译全部共享材质（C10） */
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
    return () => {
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
