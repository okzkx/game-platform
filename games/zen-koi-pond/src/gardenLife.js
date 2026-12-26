/**
 * L2 庭院动态生境与交互对象池（9s 鹿威し竹筒 / 18 片露珠睡莲+4 莲花 / 樱枝落瓣 / 5 槽水灯池 / 鱼食 / 水花 / 夜雨丝）
 * 职责边界：全部动态粒子与装置采用 InstancedMesh 与定长对象池，热循环零堆分配；
 * 露珠与水花采用透明菲涅耳暗环+点状高光贴图（严禁实心白球），水灯 1 对 1 复用 stageLighting 常驻 5 盏点光源。
 */
import * as THREE from 'three';
import {
  applySafeAdditiveBlending,
  clamp,
  createRng,
  GARDEN_ANCHORS,
  lerp,
  pondRho,
  smoothstep,
} from './pondMath.js';

const SHISHI_PERIOD = 9.0;
const SHISHI_POUR_TIME = 7.28;
const SHISHI_KNOCK_TIME = 8.05;
const SHISHI_REST_ANGLE = 0.31;
const SHISHI_TIP_ANGLE = -0.66;

const LILY_COUNT = 18;
const PETAL_COUNT = 96;
const FOOD_POOL_SIZE = 24;
const SPLASH_POOL_SIZE = 48;
const RAIN_COUNT = 320;
const LANTERN_POOL_SIZE = 5;

/** 离屏生成柔和径向水灯暖光晕贴图 */
function createWarmGlowTex(size = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, 'rgba(255, 224, 152, 0.90)');
  g.addColorStop(0.32, 'rgba(255, 166, 74, 0.42)');
  g.addColorStop(0.68, 'rgba(220, 114, 38, 0.10)');
  g.addColorStop(1.0, 'rgba(180, 74, 22, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 离屏生成空心高光透明水珠/水花纹理（菲涅耳暗环 + 点状高光，彻底杜绝实心白球） */
function createHollowDropletTex(size = 96) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size * 0.5;
  const cy = size * 0.5;
  const r = size * 0.44;

  // 透明中心 + 微微折射菲涅耳暗环边缘
  const ring = ctx.createRadialGradient(cx, cy, r * 0.18, cx, cy, r);
  ring.addColorStop(0.0, 'rgba(220, 242, 240, 0.10)');
  ring.addColorStop(0.62, 'rgba(150, 198, 194, 0.28)');
  ring.addColorStop(0.84, 'rgba(42, 68, 66, 0.46)');
  ring.addColorStop(0.95, 'rgba(244, 252, 250, 0.72)');
  ring.addColorStop(1.0, 'rgba(244, 252, 250, 0.0)');
  ctx.fillStyle = ring;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  // 左上角清透点状日光高光 + 右下柔反光月牙
  const spec = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.32, 0, cx - r * 0.3, cy - r * 0.32, r * 0.28);
  spec.addColorStop(0.0, 'rgba(255, 255, 250, 0.96)');
  spec.addColorStop(0.55, 'rgba(245, 252, 248, 0.38)');
  spec.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = spec;
  ctx.beginPath();
  ctx.arc(cx - r * 0.3, cy - r * 0.32, r * 0.28, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 离屏生成带叶脉辐射渐变的睡莲叶贴图（中心 #3f5a34 → 叶缘 #6b7d44） */
function createLilyPadTexture(size = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size * 0.5;
  const cy = size * 0.5;
  const r = size * 0.5;

  const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, r);
  grad.addColorStop(0.0, '#364d2d');
  grad.addColorStop(0.52, '#476338');
  grad.addColorStop(0.86, '#627641');
  grad.addColorStop(1.0, '#6e7e47');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // 放射状柔和叶脉
  ctx.strokeStyle = 'rgba(136, 158, 96, 0.28)';
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 离屏生成京都和纸纤维微纹理（用于漂浮和纸水灯灯罩） */
function createWashiTexture(size = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const rng = createRng(7042);

  ctx.fillStyle = '#f3e6c8';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 120; i++) {
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(196, 174, 134, 0.24)' : 'rgba(255, 250, 238, 0.34)';
    ctx.lineWidth = 0.8 + rng() * 1.1;
    const x = rng() * size;
    const y = rng() * size;
    const len = 8 + rng() * 22;
    const ang = rng() * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 构造 18° V 形缺口睡莲叶薄盘几何体（微弧叶缘不扁平） */
function createNotchedLilyGeometry() {
  const segments = 28;
  const notchHalf = THREE.MathUtils.degToRad(9.5);
  const startAng = notchHalf;
  const sweep = Math.PI * 2 - notchHalf * 2;
  const positions = [0, 0.008, 0];
  const uvs = [0.5, 0.5];
  const indices = [];

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const a = startAng + t * sweep;
    const edgeRipple = 1.0 + 0.03 * Math.sin(t * Math.PI * 7.0);
    const x = Math.cos(a) * edgeRipple;
    const z = Math.sin(a) * edgeRipple;
    // 外缘微翘 0.02m 形成真实浮水碗缘
    const y = 0.016 + 0.006 * Math.sin(t * Math.PI * 5.0);
    positions.push(x, y, z);
    uvs.push(0.5 + x * 0.48, 0.5 + z * 0.48);
  }
  for (let i = 1; i <= segments; i++) {
    indices.push(0, i + 1, i);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** 构造 16 瓣双层粉白睡莲花雕塑（直径 0.24m，花瓣 #f6e6ea + 暖金花心 #e8b84a） */
function createLotusFlowerGroup(disposables) {
  const flower = new THREE.Group();
  const outerMat = new THREE.MeshStandardMaterial({
    color: '#f2d9e0',
    roughness: 0.48,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const innerMat = new THREE.MeshStandardMaterial({
    color: '#faf0f2',
    roughness: 0.42,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const stamenMat = new THREE.MeshStandardMaterial({
    color: '#e8b84a',
    roughness: 0.52,
    metalness: 0.05,
  });
  const petalGeo = new THREE.ConeGeometry(0.034, 0.13, 5);
  petalGeo.scale(1.0, 1.0, 0.34);
  petalGeo.translate(0, 0.062, 0);
  const centerGeo = new THREE.SphereGeometry(0.028, 10, 8);
  disposables.push(outerMat, innerMat, stamenMat, petalGeo, centerGeo);

  // 外层 9 瓣舒展，内层 7 瓣微拢
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const p = new THREE.Mesh(petalGeo, outerMat);
    p.rotation.y = a;
    p.rotation.z = 1.08;
    p.castShadow = true;
    flower.add(p);
  }
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.35;
    const p = new THREE.Mesh(petalGeo, innerMat);
    p.scale.setScalar(0.76);
    p.rotation.y = a;
    p.rotation.z = 0.62;
    flower.add(p);
  }
  const core = new THREE.Mesh(centerGeo, stamenMat);
  core.position.y = 0.028;
  core.scale.set(1, 0.72, 1);
  flower.add(core);
  return flower;
}

/** 构造每 9 秒倾水并回落敲石的西南岸「鹿威し（Shishi-odoshi）」竹筒装置 */
function createShishiOdoshi(disposables) {
  const root = new THREE.Group();
  const base = GARDEN_ANCHORS.shishiBase;
  const drop = GARDEN_ANCHORS.shishiPourDrop;
  root.position.set(base.x, base.y, base.z);
  // 精准朝向池内落水点 (-3.52, 1.56)
  const aimYaw = Math.atan2(drop.x - base.x, drop.z - base.z);
  root.rotation.y = aimYaw;

  const bambooFreshMat = new THREE.MeshStandardMaterial({
    color: '#8f9458',
    roughness: 0.42,
    metalness: 0.02,
  });
  const bambooAgedMat = new THREE.MeshStandardMaterial({
    color: '#b4a368',
    roughness: 0.5,
    metalness: 0.02,
  });
  const boreDarkMat = new THREE.MeshStandardMaterial({
    color: '#2d291d',
    roughness: 0.85,
  });
  const knockStoneMat = new THREE.MeshStandardMaterial({
    color: '#4e4c48',
    roughness: 0.56,
    metalness: 0.04,
  });
  const waterStreamMat = new THREE.MeshStandardMaterial({
    color: '#d9f1ef',
    transparent: true,
    opacity: 0.68,
    roughness: 0.08,
    metalness: 0.04,
    depthWrite: false,
  });
  disposables.push(bambooFreshMat, bambooAgedMat, boreDarkMat, knockStoneMat, waterStreamMat);

  // 1. 左右两根竹支架与横轴
  const postGeo = new THREE.CylinderGeometry(0.028, 0.032, 0.52, 10);
  const pinGeo = new THREE.CylinderGeometry(0.011, 0.011, 0.24, 8);
  pinGeo.rotateZ(Math.PI * 0.5);
  disposables.push(postGeo, pinGeo);

  const postL = new THREE.Mesh(postGeo, bambooFreshMat);
  postL.position.set(-0.095, 0.24, 0.0);
  postL.castShadow = true;
  const postR = new THREE.Mesh(postGeo, bambooFreshMat);
  postR.position.set(0.095, 0.24, 0.0);
  postR.castShadow = true;
  const pin = new THREE.Mesh(pinGeo, bambooAgedMat);
  pin.position.set(0, 0.34, 0);
  root.add(postL, postR, pin);

  // 2. 敲击青石枕（尾端 z ≈ -0.30 处）
  const knockGeo = new THREE.DodecahedronGeometry(0.15, 1);
  knockGeo.scale(1.15, 0.62, 1.05);
  disposables.push(knockGeo);
  const knockStone = new THREE.Mesh(knockGeo, knockStoneMat);
  knockStone.position.set(0, 0.07, -0.32);
  knockStone.castShadow = true;
  knockStone.receiveShadow = true;
  root.add(knockStone);

  // 3. 进水立竹管 + 倾斜导水嘴 + 持续细流
  const pipeVGeo = new THREE.CylinderGeometry(0.036, 0.042, 0.92, 12);
  const spoutGeo = new THREE.CylinderGeometry(0.025, 0.028, 0.56, 10);
  const trickleGeo = new THREE.CylinderGeometry(0.009, 0.014, 0.36, 8);
  disposables.push(pipeVGeo, spoutGeo, trickleGeo);

  const pipeV = new THREE.Mesh(pipeVGeo, bambooFreshMat);
  pipeV.position.set(0, 0.46, -0.44);
  pipeV.castShadow = true;
  const spout = new THREE.Mesh(spoutGeo, bambooFreshMat);
  spout.position.set(0, 0.78, -0.18);
  spout.rotation.x = Math.PI * 0.5 + 0.16;
  spout.castShadow = true;
  const trickle = new THREE.Mesh(trickleGeo, waterStreamMat);
  trickle.position.set(0, 0.57, 0.08);
  root.add(pipeV, spout, trickle);

  // 4. 枢轴活动空心竹筒（长 0.72m，直径 0.09m，3 圈竹节环 + 前口 35° 斜切黑孔）
  const rockerPivot = new THREE.Group();
  rockerPivot.position.set(0, 0.34, 0.0);
  const tubeGeo = new THREE.CylinderGeometry(0.045, 0.046, 0.72, 14);
  tubeGeo.rotateX(Math.PI * 0.5);
  const nodeRingGeo = new THREE.TorusGeometry(0.047, 0.006, 6, 14);
  const boreGeo = new THREE.CylinderGeometry(0.034, 0.034, 0.08, 12);
  boreGeo.rotateX(Math.PI * 0.5);
  disposables.push(tubeGeo, nodeRingGeo, boreGeo);

  const tube = new THREE.Mesh(tubeGeo, bambooAgedMat);
  tube.position.set(0, 0, 0.05);
  tube.castShadow = true;
  tube.receiveShadow = true;
  rockerPivot.add(tube);

  for (const nz of [-0.21, 0.03, 0.27]) {
    const ring = new THREE.Mesh(nodeRingGeo, bambooFreshMat);
    ring.position.set(0, 0, nz);
    rockerPivot.add(ring);
  }
  const bore = new THREE.Mesh(boreGeo, boreDarkMat);
  bore.position.set(0, 0.003, 0.38);
  rockerPivot.add(bore);

  // 前倾倾泻的弧形清泉水柱（仅倾水阶段激活，启动 PSO 预热会展开编译）
  const pourCurve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(0, 0.12, 0.36),
    new THREE.Vector3(0, 0.08, 0.74),
    new THREE.Vector3(0, -0.28, 1.06),
  );
  const pourGeo = new THREE.TubeGeometry(pourCurve, 14, 0.022, 8, false);
  disposables.push(pourGeo);
  const pourMesh = new THREE.Mesh(pourGeo, waterStreamMat);
  pourMesh.visible = false;
  pourMesh.renderOrder = 7;
  root.add(pourMesh);

  root.add(rockerPivot);

  /** 根据 9s 局部周期时间 τ 计算竹筒仰角（正=前端微抬蓄水，负=前倾倾水） */
  function evalAngle(tau) {
    if (tau < 6.3) return SHISHI_REST_ANGLE;
    if (tau < 6.9) {
      const t = (tau - 6.3) / 0.6;
      return lerp(SHISHI_REST_ANGLE, 0.22, t * t);
    }
    if (tau < 7.34) {
      const t = (tau - 6.9) / 0.44;
      return lerp(0.22, SHISHI_TIP_ANGLE, t * t * (2.2 - 1.2 * t));
    }
    if (tau < 7.64) return SHISHI_TIP_ANGLE;
    if (tau < SHISHI_KNOCK_TIME) {
      const t = (tau - 7.64) / (SHISHI_KNOCK_TIME - 7.64);
      return lerp(SHISHI_TIP_ANGLE, SHISHI_REST_ANGLE, t * t);
    }
    if (tau < 8.23) {
      const u = (tau - SHISHI_KNOCK_TIME) / 0.18;
      return SHISHI_REST_ANGLE - 0.06 * Math.sin(u * Math.PI) * Math.exp(-3.5 * u);
    }
    return SHISHI_REST_ANGLE;
  }

  return {
    root,
    rockerPivot,
    pourMesh,
    trickle,
    evalAngle,
  };
}

/** 构造东北角悬垂入画的京都苍劲樱花枝（花色 #f7d9df / #efbcc8，不遮池心焦点） */
function createSakuraBranch(disposables) {
  const group = new THREE.Group();
  const anchor = GARDEN_ANCHORS.sakuraAnchor;
  group.position.set(anchor.x, anchor.y, anchor.z);

  const barkMat = new THREE.MeshStandardMaterial({
    color: '#3a2a24',
    roughness: 0.88,
    metalness: 0.02,
  });
  const blossomLightMat = new THREE.MeshStandardMaterial({
    color: '#f7d9df',
    roughness: 0.62,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const blossomDeepMat = new THREE.MeshStandardMaterial({
    color: '#efbcc8',
    roughness: 0.6,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  disposables.push(barkMat, blossomLightMat, blossomDeepMat);

  // 主干向池面东北隅优雅探出（从粗 0.065 渐细至 0.015）
  const mainCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.8, 0.35, -0.55),
    new THREE.Vector3(-0.35, 0.18, -0.05),
    new THREE.Vector3(-1.45, -0.06, 0.42),
    new THREE.Vector3(-2.35, -0.22, 0.72),
  ]);
  const mainGeo = new THREE.TubeGeometry(mainCurve, 22, 0.048, 8, false);
  const pos = mainGeo.attributes.position;
  // 按沿程渐细收梢（避免均匀圆管）
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const t = clamp((0.8 - px) / 3.2, 0, 1);
    const cPt = mainCurve.getPoint(t);
    const shrink = lerp(1.25, 0.24, t);
    pos.setXYZ(
      i,
      cPt.x + (pos.getX(i) - cPt.x) * shrink,
      cPt.y + (pos.getY(i) - cPt.y) * shrink,
      cPt.z + (pos.getZ(i) - cPt.z) * shrink,
    );
  }
  mainGeo.computeVertexNormals();
  disposables.push(mainGeo);

  const mainBranch = new THREE.Mesh(mainGeo, barkMat);
  mainBranch.castShadow = true;
  group.add(mainBranch);

  // 两根细斜侧枝
  const subCurves = [
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.65, 0.12, 0.1),
      new THREE.Vector3(-1.18, 0.26, 0.58),
      new THREE.Vector3(-1.62, 0.18, 0.96),
    ]),
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(-1.25, -0.02, 0.34),
      new THREE.Vector3(-1.72, 0.14, -0.18),
      new THREE.Vector3(-2.15, 0.06, -0.45),
    ]),
  ];
  for (const sc of subCurves) {
    const g = new THREE.TubeGeometry(sc, 12, 0.016, 6, false);
    disposables.push(g);
    const m = new THREE.Mesh(g, barkMat);
    m.castShadow = true;
    group.add(m);
  }

  // 簇状五瓣樱花（用 InstancedMesh 合批绘制 64 朵细腻小樱花）
  const flowerGeo = new THREE.CircleGeometry(0.052, 5);
  disposables.push(flowerGeo);
  const rng = createRng(55901);
  const blossomAnchors = [
    mainCurve.getPoint(0.42),
    mainCurve.getPoint(0.62),
    mainCurve.getPoint(0.78),
    mainCurve.getPoint(0.95),
    subCurves[0].getPoint(0.55),
    subCurves[0].getPoint(0.92),
    subCurves[1].getPoint(0.58),
    subCurves[1].getPoint(0.94),
  ];

  const instLight = new THREE.InstancedMesh(flowerGeo, blossomLightMat, 40);
  const instDeep = new THREE.InstancedMesh(flowerGeo, blossomDeepMat, 28);
  const dummy = new THREE.Object3D();

  for (let i = 0; i < 40; i++) {
    const a = blossomAnchors[i % blossomAnchors.length];
    dummy.position.set(
      a.x + (rng() - 0.5) * 0.38,
      a.y + (rng() - 0.5) * 0.24,
      a.z + (rng() - 0.5) * 0.38,
    );
    dummy.rotation.set((rng() - 0.5) * 1.4, rng() * Math.PI * 2, (rng() - 0.5) * 1.4);
    dummy.scale.setScalar(0.75 + rng() * 0.65);
    dummy.updateMatrix();
    instLight.setMatrixAt(i, dummy.matrix);
  }
  for (let i = 0; i < 28; i++) {
    const a = blossomAnchors[(i + 2) % blossomAnchors.length];
    dummy.position.set(
      a.x + (rng() - 0.5) * 0.34,
      a.y + (rng() - 0.5) * 0.22,
      a.z + (rng() - 0.5) * 0.34,
    );
    dummy.rotation.set((rng() - 0.5) * 1.4, rng() * Math.PI * 2, (rng() - 0.5) * 1.4);
    dummy.scale.setScalar(0.7 + rng() * 0.55);
    dummy.updateMatrix();
    instDeep.setMatrixAt(i, dummy.matrix);
  }
  instLight.instanceMatrix.needsUpdate = true;
  instDeep.instanceMatrix.needsUpdate = true;
  group.add(instLight, instDeep);

  return { group, blossomAnchors };
}

export function createGardenLife() {
  const group = new THREE.Group();
  const disposables = [];
  const rng = createRng(1122026);
  const dummy = new THREE.Object3D();
  const waveSample = { h: 0, dhdx: 0, dhdz: 0 };

  const warmGlowTex = createWarmGlowTex(128);
  const dropletTex = createHollowDropletTex(96);
  const lilyTex = createLilyPadTexture(256);
  const washiTex = createWashiTexture(128);
  disposables.push(warmGlowTex, dropletTex, lilyTex, washiTex);

  // ========== 1. 每 9 秒「鹿威し」竹筒装置 ==========
  const shishi = createShishiOdoshi(disposables);
  group.add(shishi.root);
  let shishiTime = 2.4; // 开屏约 4.9s 后迎来首次倾水敲石高光

  // ========== 2. 18 片带露珠缺口睡莲叶 + 4 朵粉白睡莲花 ==========
  const lilyGeo = createNotchedLilyGeometry();
  const lilyMat = new THREE.MeshStandardMaterial({
    map: lilyTex,
    roughness: 0.44,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  disposables.push(lilyGeo, lilyMat);
  const lilyInst = new THREE.InstancedMesh(lilyGeo, lilyMat, LILY_COUNT);
  lilyInst.castShadow = true;
  lilyInst.receiveShadow = true;
  lilyInst.renderOrder = 7;
  group.add(lilyInst);

  // 东南弧带 13 片 + 北缘次景簇 5 片（严格避让池心 8.2×6.0 开阔留白）
  const lilySpecs = [
    // 东南主簇（13 片）
    { x: 2.85, z: 2.35, r: 0.36 },
    { x: 3.45, z: 1.95, r: 0.32 },
    { x: 2.35, z: 2.85, r: 0.28 },
    { x: 3.92, z: 1.38, r: 0.35 },
    { x: 4.28, z: 0.72, r: 0.29 },
    { x: 3.22, z: 2.75, r: 0.26 },
    { x: 4.35, z: 1.88, r: 0.25 },
    { x: 1.85, z: 3.12, r: 0.27 },
    { x: 2.68, z: 3.25, r: 0.23 },
    { x: 4.55, z: 1.25, r: 0.24 },
    { x: 3.58, z: 0.86, r: 0.22 },
    { x: 1.32, z: 3.45, r: 0.26 },
    { x: 3.85, z: 2.42, r: 0.30 },
    // 北岸次簇（5 片）
    { x: -1.42, z: -3.25, r: 0.33 },
    { x: -0.78, z: -3.42, r: 0.27 },
    { x: -1.98, z: -2.95, r: 0.24 },
    { x: -0.18, z: -3.35, r: 0.29 },
    { x: 0.42, z: -3.48, r: 0.23 },
  ];

  const lilyPads = lilySpecs.map((spec, idx) => ({
    x: spec.x,
    z: spec.z,
    r: spec.r,
    rotY: rng() * Math.PI * 2,
    phase: idx * 0.9,
  }));

  // 4 朵盛放睡莲花安置于较大叶片之上
  const lotusHostIndices = [0, 3, 12, 13];
  const lotusMeshes = lotusHostIndices.map((padIdx) => {
    const f = createLotusFlowerGroup(disposables);
    const pad = lilyPads[padIdx];
    f.position.set(pad.x + 0.04, 0.025, pad.z - 0.03);
    f.rotation.y = rng() * Math.PI * 2;
    group.add(f);
    return { mesh: f, padIdx };
  });

  // 48 颗透明空心高光露珠（每片睡莲叶 2–4 颗，用菲涅耳暗环+点状高光贴图，杜绝实心白球）
  const dewGeo = new THREE.PlaneGeometry(1, 1);
  dewGeo.rotateX(-Math.PI * 0.5);
  const dewMat = new THREE.MeshBasicMaterial({
    map: dropletTex,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });
  disposables.push(dewGeo, dewMat);
  const dewdrops = [];
  for (let p = 0; p < LILY_COUNT; p++) {
    const pad = lilyPads[p];
    const countOnPad = 2 + (p % 3);
    for (let d = 0; d < countOnPad; d++) {
      const ang = rng() * Math.PI * 2;
      const dist = pad.r * (0.22 + rng() * 0.52);
      dewdrops.push({
        padIdx: p,
        ox: Math.cos(ang) * dist,
        oz: Math.sin(ang) * dist,
        size: 0.024 + rng() * 0.022,
      });
    }
  }
  const dewInst = new THREE.InstancedMesh(dewGeo, dewMat, dewdrops.length);
  dewInst.renderOrder = 8;
  group.add(dewInst);

  // ========== 3. 东北岸樱花枝与 96 片落水漂移樱花瓣 ==========
  const sakura = createSakuraBranch(disposables);
  group.add(sakura.group);

  const petalGeo = new THREE.CircleGeometry(0.036, 5);
  petalGeo.scale(1.2, 0.78, 1.0);
  const petalMat = new THREE.MeshStandardMaterial({
    color: '#f6d5dc',
    roughness: 0.52,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  disposables.push(petalGeo, petalMat);
  const petalInst = new THREE.InstancedMesh(petalGeo, petalMat, PETAL_COUNT);
  petalInst.renderOrder = 8;
  group.add(petalInst);

  const petals = [];
  for (let i = 0; i < PETAL_COUNT; i++) {
    const startFloating = i < 42;
    const ang = rng() * Math.PI * 2;
    const rad = Math.sqrt(rng()) * 0.84;
    const px = startFloating ? Math.cos(ang) * rad * 5.2 : 2.6 + rng() * 2.9;
    const pz = startFloating ? Math.sin(ang) * rad * 3.8 : -3.4 + rng() * 2.2;
    petals.push({
      floating: startFloating,
      x: px,
      y: startFloating ? 0.012 : 0.45 + rng() * 1.9,
      z: pz,
      vx: -0.18 - rng() * 0.16,
      vy: -0.11 - rng() * 0.06,
      vz: 0.08 + rng() * 0.14,
      rx: rng() * Math.PI,
      ry: rng() * Math.PI * 2,
      rz: rng() * Math.PI,
      spin: (rng() - 0.5) * 1.6,
      life: rng() * 18,
      maxLife: 16 + rng() * 14,
      scale: 0.78 + rng() * 0.48,
    });
  }

  // ========== 4. 5 槽漂浮和纸水灯循环池（绑定 stageLighting 常驻 5 盏点光源） ==========
  const lanternBaseGeo = new THREE.BoxGeometry(0.24, 0.028, 0.24);
  const lanternPaperGeo = new THREE.BoxGeometry(0.16, 0.14, 0.16);
  const lanternFrameGeo = new THREE.BoxGeometry(0.016, 0.155, 0.016);
  const lanternBaseMat = new THREE.MeshStandardMaterial({
    color: '#5a3d28',
    roughness: 0.78,
    metalness: 0.02,
  });
  disposables.push(lanternBaseGeo, lanternPaperGeo, lanternFrameGeo, lanternBaseMat);

  const activeLanterns = [];
  const warmupObjects = [shishi.pourMesh];
  let lanternBirthSeq = 0;

  for (let i = 0; i < LANTERN_POOL_SIZE; i++) {
    const slotRoot = new THREE.Group();
    slotRoot.visible = false;

    const baseMesh = new THREE.Mesh(lanternBaseGeo, lanternBaseMat);
    baseMesh.position.y = 0.01;
    baseMesh.castShadow = true;
    slotRoot.add(baseMesh);

    const paperMat = new THREE.MeshStandardMaterial({
      map: washiTex,
      color: '#f5e7cb',
      emissive: new THREE.Color('#ff9d3b'),
      emissiveIntensity: 0.6,
      roughness: 0.85,
      transparent: true,
      opacity: 0.94,
    });
    disposables.push(paperMat);
    const paperMesh = new THREE.Mesh(lanternPaperGeo, paperMat);
    paperMesh.position.y = 0.095;
    paperMesh.castShadow = true;
    slotRoot.add(paperMesh);

    // 四根深木细灯柱
    for (const sx of [-0.082, 0.082]) {
      for (const sz of [-0.082, 0.082]) {
        const post = new THREE.Mesh(lanternFrameGeo, lanternBaseMat);
        post.position.set(sx, 0.096, sz);
        slotRoot.add(post);
      }
    }

    // 保 Alpha 柔和烛光晕
    const glowMat = applySafeAdditiveBlending(
      new THREE.SpriteMaterial({
        map: warmGlowTex,
        color: '#ffa242',
        opacity: 0.0,
      }),
    );
    disposables.push(glowMat);
    const glowSprite = new THREE.Sprite(glowMat);
    glowSprite.position.set(0, 0.11, 0);
    glowSprite.scale.set(0.68, 0.68, 1);
    glowSprite.renderOrder = 10;
    slotRoot.add(glowSprite);

    group.add(slotRoot);
    warmupObjects.push(slotRoot);

    activeLanterns.push({
      slotIdx: i,
      active: false,
      fadingOut: false,
      birthSeq: 0,
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vz: 0,
      yaw: 0,
      alpha: 0,
      root: slotRoot,
      paperMat,
      glowMat,
    });
  }

  // ========== 5. 鱼食颗粒池 (24)、空心水花粒子池 (48) 与细雨夜庭雨丝池 (320) ==========
  const foodGeo = new THREE.IcosahedronGeometry(0.036, 1);
  const foodMat = new THREE.MeshStandardMaterial({
    color: '#c88c42',
    roughness: 0.68,
    metalness: 0.02,
  });
  disposables.push(foodGeo, foodMat);
  const foodInst = new THREE.InstancedMesh(foodGeo, foodMat, FOOD_POOL_SIZE);
  foodInst.renderOrder = 8;
  group.add(foodInst);
  warmupObjects.push(foodInst);

  const foodItems = [];
  for (let i = 0; i < FOOD_POOL_SIZE; i++) {
    foodItems.push({ active: false, x: 0, y: -10, z: 0, vx: 0, vz: 0, life: 0 });
  }

  const splashGeo = new THREE.PlaneGeometry(0.085, 0.085);
  const splashMat = applySafeAdditiveBlending(
    new THREE.MeshBasicMaterial({
      map: dropletTex,
      color: '#e8f7f5',
      opacity: 0.85,
      side: THREE.DoubleSide,
    }),
  );
  disposables.push(splashGeo, splashMat);
  const splashInst = new THREE.InstancedMesh(splashGeo, splashMat, SPLASH_POOL_SIZE);
  splashInst.renderOrder = 9;
  group.add(splashInst);
  warmupObjects.push(splashInst);

  const splashes = [];
  for (let i = 0; i < SPLASH_POOL_SIZE; i++) {
    splashes.push({ active: false, x: 0, y: -10, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.5, scale: 1 });
  }

  const rainGeo = new THREE.PlaneGeometry(0.012, 0.56);
  const rainMat = applySafeAdditiveBlending(
    new THREE.MeshBasicMaterial({
      color: '#a8c6e8',
      opacity: 0.42,
      side: THREE.DoubleSide,
    }),
  );
  disposables.push(rainGeo, rainMat);
  const rainInst = new THREE.InstancedMesh(rainGeo, rainMat, RAIN_COUNT);
  rainInst.visible = false;
  rainInst.renderOrder = 11;
  group.add(rainInst);
  warmupObjects.push(rainInst);

  const rainDrops = [];
  for (let i = 0; i < RAIN_COUNT; i++) {
    rainDrops.push({
      x: (rng() - 0.5) * 14.5,
      y: rng() * 9.0,
      z: (rng() - 0.5) * 11.2,
      speed: 9.2 + rng() * 2.8,
    });
  }
  let rainRippleAccum = 0;

  // ========== 公共生态生成方法 ==========

  /** 抛洒 4 颗漂浮金棕色鱼食并激起轻盈入水小环 */
  function spawnFoodCluster(worldX, worldZ, rippleField) {
    let spawned = 0;
    const targetCount = 4;
    for (let k = 0; k < targetCount; k++) {
      let slot = null;
      for (let i = 0; i < FOOD_POOL_SIZE; i++) {
        if (!foodItems[i].active) {
          slot = foodItems[i];
          break;
        }
      }
      if (!slot) {
        // 池满时复用最老一颗
        slot = foodItems[0];
        for (let i = 1; i < FOOD_POOL_SIZE; i++) {
          if (foodItems[i].life > slot.life) slot = foodItems[i];
        }
      }
      const ang = (k / targetCount) * Math.PI * 2 + rng() * 0.9;
      const dist = 0.08 + rng() * 0.24;
      let fx = worldX + Math.cos(ang) * dist;
      let fz = worldZ + Math.sin(ang) * dist;
      const rho = pondRho(fx, fz);
      if (rho > 0.86) {
        fx *= 0.84 / rho;
        fz *= 0.84 / rho;
      }
      slot.active = true;
      slot.x = fx;
      slot.y = 0.012;
      slot.z = fz;
      slot.vx = Math.cos(ang) * 0.14;
      slot.vz = Math.sin(ang) * 0.14;
      slot.life = 0;
      spawned += 1;
      if (rippleField && k === 0) {
        rippleField.injectDrop(fx, fz, 0.22, -0.78, 0.28);
      }
    }
    return spawned;
  }

  function consumeFood(idx) {
    if (idx >= 0 && idx < FOOD_POOL_SIZE && foodItems[idx].active) {
      const f = foodItems[idx];
      f.active = false;
      spawnSplash(f.x, f.z, 0.65);
      return true;
    }
    return false;
  }

  /** 生成空心高光柔边水花微粒（竹筒落水、抢食、拍水复用） */
  function spawnSplash(worldX, worldZ, strength = 1.0) {
    const count = Math.round(clamp(6 * strength, 4, 12));
    let created = 0;
    for (let i = 0; i < SPLASH_POOL_SIZE && created < count; i++) {
      const s = splashes[i];
      if (s.active) continue;
      const a = rng() * Math.PI * 2;
      const spd = (0.35 + rng() * 0.65) * strength;
      s.active = true;
      s.x = worldX + (rng() - 0.5) * 0.12;
      s.y = 0.04;
      s.z = worldZ + (rng() - 0.5) * 0.12;
      s.vx = Math.cos(a) * spd;
      s.vy = (1.15 + rng() * 0.95) * strength;
      s.vz = Math.sin(a) * spd;
      s.life = 0;
      s.maxLife = 0.36 + rng() * 0.24;
      s.scale = (0.65 + rng() * 0.7) * clamp(strength, 0.6, 1.35);
      created += 1;
    }
  }

  /** 释放漂浮和纸水灯：满 5 槽时令最老一盏平滑 1.2s 淡出回收，零灯光闪烁 */
  function spawnFloatingLantern(worldX, worldZ, rippleField) {
    let lx = worldX;
    let lz = worldZ;
    const rho = pondRho(lx, lz);
    if (rho > 0.84) {
      lx *= 0.82 / rho;
      lz *= 0.82 / rho;
    }

    let chosen = null;
    for (let i = 0; i < LANTERN_POOL_SIZE; i++) {
      if (!activeLanterns[i].active) {
        chosen = activeLanterns[i];
        break;
      }
    }
    if (!chosen) {
      // 找最老且尚未进入淡出的槽直接接管，同时触发其余最老淡出逻辑
      let oldest = activeLanterns[0];
      for (let i = 1; i < LANTERN_POOL_SIZE; i++) {
        if (activeLanterns[i].birthSeq < oldest.birthSeq) oldest = activeLanterns[i];
      }
      chosen = oldest;
    }

    // 若除当前槽外已满 4 盏，令下一最老一盏优雅淡出保持水面清朗留白
    let activeOthers = 0;
    let nextOldest = null;
    for (let i = 0; i < LANTERN_POOL_SIZE; i++) {
      const s = activeLanterns[i];
      if (s !== chosen && s.active && !s.fadingOut) {
        activeOthers += 1;
        if (!nextOldest || s.birthSeq < nextOldest.birthSeq) nextOldest = s;
      }
    }
    if (activeOthers >= LANTERN_POOL_SIZE - 1 && nextOldest) {
      nextOldest.fadingOut = true;
    }

    lanternBirthSeq += 1;
    chosen.active = true;
    chosen.fadingOut = false;
    chosen.birthSeq = lanternBirthSeq;
    chosen.x = lx;
    chosen.y = 0;
    chosen.z = lz;
    chosen.vx = (rng() - 0.5) * 0.08;
    chosen.vz = (rng() - 0.5) * 0.08;
    chosen.yaw = rng() * Math.PI * 2;
    chosen.alpha = 0.08;
    chosen.root.visible = true;

    if (rippleField) {
      rippleField.injectDrop(lx, lz, 0.34, -0.92, 0.32);
    }
    return chosen.slotIdx;
  }

  function setShishiPhaseTime(sec) {
    shishiTime = ((sec % SHISHI_PERIOD) + SHISHI_PERIOD) % SHISHI_PERIOD;
    shishi.rockerPivot.rotation.x = shishi.evalAngle(shishiTime);
    shishi.pourMesh.visible = shishiTime >= 7.22 && shishiTime <= 7.64;
  }

  /** 回绕安全周期跨越检测 */
  function crossedPhase(prevTau, currTau, threshold) {
    if (currTau >= prevTau) {
      return prevTau < threshold && currTau >= threshold;
    }
    return prevTau < threshold || currTau >= threshold;
  }

  /** 1/120s 固定子步：推进 9s 鹿威し竹筒、鱼食漂移、水花与水灯漂浮及夜雨滴环 */
  function stepFixed(fixedDt, curWeather, rippleField, emitEvent) {
    // 1. 9 秒鹿威し竹筒精确周期与帧级敲石事件
    const prevTau = shishiTime;
    shishiTime = (shishiTime + fixedDt) % SHISHI_PERIOD;

    if (crossedPhase(prevTau, shishiTime, SHISHI_POUR_TIME)) {
      const drop = GARDEN_ANCHORS.shishiPourDrop;
      rippleField.injectDrop(drop.x, drop.z, 0.48, -2.85, 0.85);
      spawnSplash(drop.x, drop.z, 1.25);
      if (emitEvent) emitEvent({ type: 'shishi_pour', offsetSec: 0 });
    }
    if (crossedPhase(prevTau, shishiTime, SHISHI_KNOCK_TIME)) {
      const offsetSec = clamp(SHISHI_KNOCK_TIME - prevTau, 0, fixedDt);
      if (emitEvent) emitEvent({ type: 'shishi_knock', offsetSec });
    }

    // 2. 鱼食随波轻漂（最长 28s 自然溶散）
    for (let i = 0; i < FOOD_POOL_SIZE; i++) {
      const f = foodItems[i];
      if (!f.active) continue;
      f.life += fixedDt;
      if (f.life > 28.0) {
        f.active = false;
        continue;
      }
      rippleField.sampleWaveAt(f.x, f.z, waveSample);
      f.vx = (f.vx - waveSample.dhdx * 0.45 * fixedDt) * Math.exp(-1.8 * fixedDt);
      f.vz = (f.vz - waveSample.dhdz * 0.45 * fixedDt) * Math.exp(-1.8 * fixedDt);
      f.x += f.vx * fixedDt;
      f.z += f.vz * fixedDt;
      f.y = 0.012 + waveSample.h * 0.72;
    }

    // 3. 水花抛物线粒子
    for (let i = 0; i < SPLASH_POOL_SIZE; i++) {
      const s = splashes[i];
      if (!s.active) continue;
      s.life += fixedDt;
      if (s.life >= s.maxLife || s.y < -0.02) {
        s.active = false;
        continue;
      }
      s.vy -= 5.8 * fixedDt;
      s.x += s.vx * fixedDt;
      s.y += s.vy * fixedDt;
      s.z += s.vz * fixedDt;
    }

    // 4. 漂浮和纸水灯：随波纹梯度与轻柔顺时针池流缓缓漂移，绝不穿岸
    for (let i = 0; i < LANTERN_POOL_SIZE; i++) {
      const lt = activeLanterns[i];
      if (!lt.active) continue;
      if (lt.fadingOut) {
        lt.alpha = Math.max(0, lt.alpha - fixedDt / 1.2);
        if (lt.alpha <= 0.002) {
          lt.active = false;
          lt.fadingOut = false;
          lt.root.visible = false;
          continue;
        }
      } else {
        lt.alpha = Math.min(1, lt.alpha + fixedDt * 2.2);
      }

      rippleField.sampleWaveAt(lt.x, lt.z, waveSample);
      // 柔和圆环池流（倾向停留在半径 3.2–4.5 的优雅观赏带）
      const swirlX = -lt.z * 0.016;
      const swirlZ = lt.x * 0.016;
      lt.vx = (lt.vx + (swirlX - waveSample.dhdx * 0.35) * fixedDt) * Math.exp(-1.4 * fixedDt);
      lt.vz = (lt.vz + (swirlZ - waveSample.dhdz * 0.35) * fixedDt) * Math.exp(-1.4 * fixedDt);
      lt.x += lt.vx * fixedDt;
      lt.z += lt.vz * fixedDt;
      const rNow = pondRho(lt.x, lt.z);
      if (rNow > 0.84) {
        const pull = 0.84 / rNow;
        lt.x *= pull;
        lt.z *= pull;
        lt.vx *= -0.4;
        lt.vz *= -0.4;
      }
      lt.y = waveSample.h * 0.72;
      lt.yaw += 0.06 * fixedDt;
    }

    // 5. 细雨夜庭：按 dt 泊松频率在水面随机绽放数十个细腻雨滴涟漪环（兼容 240Hz）
    if (curWeather.rainAmount > 0.05) {
      rainRippleAccum += fixedDt * 26.0 * curWeather.rainAmount;
      while (rainRippleAccum >= 1.0) {
        rainRippleAccum -= 1.0;
        const ang = rng() * Math.PI * 2;
        const rad = Math.sqrt(rng()) * 0.94;
        const rx = Math.cos(ang) * rad * 5.6;
        const rz = Math.sin(ang) * rad * 4.2;
        if (pondRho(rx, rz) < 0.94) {
          rippleField.injectDrop(rx, rz, 0.19, -0.62 - rng() * 0.38, 0.34);
        }
      }
    }
  }

  /** 每渲染帧同步全部庭院生态 InstancedMesh、竹筒姿态、水灯光源池与夜雨丝 */
  function syncVisuals(renderDt, elapsed, curWeather, rippleField, stageLighting, camera) {
    const dt = clamp(renderDt, 0, 0.05);

    // 1. 鹿威し竹筒倾角与倾水弧形水柱
    shishi.rockerPivot.rotation.x = shishi.evalAngle(shishiTime);
    shishi.pourMesh.visible = shishiTime >= 7.22 && shishiTime <= 7.64;
    shishi.trickle.scale.x = 0.9 + 0.14 * Math.sin(elapsed * 18.0);
    shishi.trickle.scale.z = shishi.trickle.scale.x;

    // 2. 18 片睡莲叶随波柔和微倾 + 4 朵睡莲花 + 48 颗透明露珠
    for (let i = 0; i < LILY_COUNT; i++) {
      const pad = lilyPads[i];
      rippleField.sampleWaveAt(pad.x, pad.z, waveSample);
      const y = 0.008 + waveSample.h * 0.7;
      const tiltX = clamp(waveSample.dhdz * 0.45, -0.18, 0.18);
      const tiltZ = clamp(-waveSample.dhdx * 0.45, -0.18, 0.18);
      dummy.position.set(pad.x, y, pad.z);
      dummy.rotation.set(tiltX, pad.rotY + Math.sin(elapsed * 0.35 + pad.phase) * 0.03, tiltZ);
      dummy.scale.set(pad.r, 1.0, pad.r);
      dummy.updateMatrix();
      lilyInst.setMatrixAt(i, dummy.matrix);
    }
    lilyInst.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < lotusMeshes.length; i++) {
      const item = lotusMeshes[i];
      const pad = lilyPads[item.padIdx];
      rippleField.sampleWaveAt(pad.x, pad.z, waveSample);
      item.mesh.position.y = 0.022 + waveSample.h * 0.7;
      item.mesh.rotation.x = clamp(waveSample.dhdz * 0.38, -0.15, 0.15);
      item.mesh.rotation.z = clamp(-waveSample.dhdx * 0.38, -0.15, 0.15);
    }

    for (let i = 0; i < dewdrops.length; i++) {
      const dw = dewdrops[i];
      const pad = lilyPads[dw.padIdx];
      rippleField.sampleWaveAt(pad.x, pad.z, waveSample);
      dummy.position.set(pad.x + dw.ox, 0.026 + waveSample.h * 0.7, pad.z + dw.oz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(dw.size, 1, dw.size);
      dummy.updateMatrix();
      dewInst.setMatrixAt(i, dummy.matrix);
    }
    dewInst.instanceMatrix.needsUpdate = true;

    // 3. 96 片落樱花瓣：空中缓飘 → 落水顺涟漪漂移打转 → 周期轮回
    const petalRate = curWeather.petalRate;
    for (let i = 0; i < PETAL_COUNT; i++) {
      const p = petals[i];
      p.life += dt;
      if (!p.floating) {
        p.x += (p.vx + Math.sin(elapsed * 1.4 + i) * 0.12) * dt;
        p.y += p.vy * dt;
        p.z += (p.vz + Math.cos(elapsed * 1.1 + i) * 0.1) * dt;
        p.rx += p.spin * dt;
        p.ry += p.spin * 0.8 * dt;
        if (p.y <= 0.014) {
          if (pondRho(p.x, p.z) < 0.94) {
            p.floating = true;
            p.y = 0.014;
            p.life = 0;
          } else {
            p.life = p.maxLife + 1;
          }
        }
      } else {
        rippleField.sampleWaveAt(p.x, p.z, waveSample);
        // 顺水面涟漪梯度与极缓水流漂移打转
        p.x += (-waveSample.dhdx * 0.45 - p.z * 0.015) * dt;
        p.z += (-waveSample.dhdz * 0.45 + p.x * 0.015) * dt;
        p.y = 0.014 + waveSample.h * 0.72;
        p.rx = -Math.PI * 0.5 + clamp(waveSample.dhdz * 0.4, -0.2, 0.2);
        p.ry += 0.25 * dt;
        p.rz = clamp(-waveSample.dhdx * 0.4, -0.2, 0.2);
        if (pondRho(p.x, p.z) > 0.95) {
          p.life = p.maxLife + 1;
        }
      }

      if (p.life > p.maxLife) {
        // 从樱花枝头重生
        const b = sakura.blossomAnchors[i % sakura.blossomAnchors.length];
        p.floating = false;
        p.x = GARDEN_ANCHORS.sakuraAnchor.x + b.x + (rng() - 0.5) * 0.65;
        p.y = GARDEN_ANCHORS.sakuraAnchor.y + b.y + (rng() - 0.5) * 0.28;
        p.z = GARDEN_ANCHORS.sakuraAnchor.z + b.z + (rng() - 0.5) * 0.65;
        p.life = 0;
      }

      const activeCut = i < Math.round(PETAL_COUNT * clamp(petalRate, 0.18, 1.0));
      const fade = activeCut ? smoothstep(0, 0.8, p.life) * smoothstep(p.maxLife, p.maxLife - 2.2, p.life) : 0;
      const sc = p.scale * fade;
      dummy.position.set(p.x, sc > 0.01 ? p.y : -10, p.z);
      dummy.rotation.set(p.rx, p.ry, p.rz);
      dummy.scale.setScalar(Math.max(0.001, sc));
      dummy.updateMatrix();
      petalInst.setMatrixAt(i, dummy.matrix);
    }
    petalInst.instanceMatrix.needsUpdate = true;

    // 4. 漂浮和纸水灯姿态 + 常驻 5 盏点光源同步
    const lGain = curWeather.floatingLanternLightGain;
    const lEm = curWeather.floatingLanternEmissive;
    const flick = curWeather.lanternFlicker;
    for (let i = 0; i < LANTERN_POOL_SIZE; i++) {
      const lt = activeLanterns[i];
      if (!lt.active) {
        stageLighting.syncLanternLightSlot(i, 0, -10, 0, 0);
        continue;
      }
      rippleField.sampleWaveAt(lt.x, lt.z, waveSample);
      lt.root.position.set(lt.x, lt.y, lt.z);
      lt.root.rotation.set(
        clamp(waveSample.dhdz * 0.35, -0.14, 0.14),
        lt.yaw,
        clamp(-waveSample.dhdx * 0.35, -0.14, 0.14),
      );
      lt.paperMat.opacity = 0.94 * lt.alpha;
      lt.paperMat.emissiveIntensity = lEm * lt.alpha * flick;
      lt.glowMat.opacity = clamp(lEm * 0.28, 0.0, 0.45) * lt.alpha * flick;
      stageLighting.syncLanternLightSlot(i, lt.x, lt.y + 0.16, lt.z, lGain * lt.alpha * flick);
    }

    // 5. 鱼食颗粒池同步
    for (let i = 0; i < FOOD_POOL_SIZE; i++) {
      const f = foodItems[i];
      if (!f.active) {
        dummy.position.set(0, -10, 0);
        dummy.scale.setScalar(0.001);
      } else {
        dummy.position.set(f.x, f.y, f.z);
        dummy.rotation.set(0, elapsed + i, 0);
        dummy.scale.setScalar(1.0);
      }
      dummy.updateMatrix();
      foodInst.setMatrixAt(i, dummy.matrix);
    }
    foodInst.instanceMatrix.needsUpdate = true;

    // 6. 水花空心高光粒子同步（面向相机）
    for (let i = 0; i < SPLASH_POOL_SIZE; i++) {
      const s = splashes[i];
      if (!s.active) {
        dummy.position.set(0, -10, 0);
        dummy.scale.setScalar(0.001);
      } else {
        const lifeT = s.life / s.maxLife;
        const sc = s.scale * Math.sin(lifeT * Math.PI);
        dummy.position.set(s.x, s.y, s.z);
        if (camera) dummy.quaternion.copy(camera.quaternion);
        dummy.scale.setScalar(Math.max(0.001, sc));
      }
      dummy.updateMatrix();
      splashInst.setMatrixAt(i, dummy.matrix);
    }
    splashInst.instanceMatrix.needsUpdate = true;

    // 7. 细雨夜庭斜飘雨丝池
    const rainVis = curWeather.rainAmount > 0.03;
    rainInst.visible = rainVis;
    if (rainVis) {
      rainMat.opacity = 0.36 * curWeather.rainAmount;
      const camYaw = camera ? Math.atan2(camera.position.x, camera.position.z) : 0;
      for (let i = 0; i < RAIN_COUNT; i++) {
        const rd = rainDrops[i];
        rd.y -= rd.speed * dt;
        rd.x -= 1.35 * dt;
        if (rd.y < 0.0) {
          rd.y = 7.5 + rng() * 2.5;
          rd.x = (rng() - 0.5) * 14.5 + 1.2;
          rd.z = (rng() - 0.5) * 11.2;
        }
        dummy.position.set(rd.x, rd.y, rd.z);
        dummy.rotation.set(0, camYaw, 0.14);
        dummy.scale.set(1, 0.8 + curWeather.rainAmount * 0.35, 1);
        dummy.updateMatrix();
        rainInst.setMatrixAt(i, dummy.matrix);
      }
      rainInst.instanceMatrix.needsUpdate = true;
    }
  }

  function reset() {
    shishiTime = 2.4;
    shishi.rockerPivot.rotation.x = shishi.evalAngle(shishiTime);
    shishi.pourMesh.visible = false;
    for (let i = 0; i < FOOD_POOL_SIZE; i++) foodItems[i].active = false;
    for (let i = 0; i < SPLASH_POOL_SIZE; i++) splashes[i].active = false;
    for (let i = 0; i < LANTERN_POOL_SIZE; i++) {
      activeLanterns[i].active = false;
      activeLanterns[i].fadingOut = false;
      activeLanterns[i].alpha = 0;
      activeLanterns[i].root.visible = false;
    }
    rainRippleAccum = 0;
  }

  function getStats() {
    let activeFood = 0;
    let activeLanternCount = 0;
    for (let i = 0; i < FOOD_POOL_SIZE; i++) if (foodItems[i].active) activeFood += 1;
    for (let i = 0; i < LANTERN_POOL_SIZE; i++) if (activeLanterns[i].active) activeLanternCount += 1;
    return {
      shishiPhaseSec: +shishiTime.toFixed(3),
      activeFood,
      activeLanternCount,
    };
  }

  function dispose() {
    for (const d of disposables) d.dispose();
  }

  return {
    group,
    warmupObjects,
    foodItems,
    activeLanterns,
    spawnFoodCluster,
    consumeFood,
    spawnSplash,
    spawnFloatingLantern,
    setShishiPhaseTime,
    stepFixed,
    syncVisuals,
    reset,
    getStats,
    dispose,
  };
}
