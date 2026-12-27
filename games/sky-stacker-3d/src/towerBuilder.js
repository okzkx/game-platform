/**
 * 浮空云岛基座、微倒角釉陶建筑切片、每 5 层飞檐拱窗纪念阁与刚体余料显存管理模块。
 */

import * as THREE from 'three';
import {
  BEVEL_SIZE,
  BLOCK_HEIGHT,
  INIT_SIZE,
  ISLAND_WIDTH,
  ISLAND_PLINTH_H,
  ISLAND_CONE_DEPTH,
  SQUASH_DURATION,
} from './constants.js';
import { configureAlphaSafeBlending } from './renderer.js';

/** 按量化顶点位置哈希焊缝平均法线，消除非索引多面体的硬折纸三角面（C04） */
function weldNormalsByPosition(geo, quant = 1e4) {
  geo.computeVertexNormals();
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const acc = new Map();

  for (let i = 0; i < pos.count; i += 1) {
    const key = `${Math.round(pos.getX(i) * quant)}_${Math.round(pos.getY(i) * quant)}_${Math.round(pos.getZ(i) * quant)}`;
    let sum = acc.get(key);
    if (!sum) {
      sum = [0, 0, 0];
      acc.set(key, sum);
    }
    sum[0] += norm.getX(i);
    sum[1] += norm.getY(i);
    sum[2] += norm.getZ(i);
  }

  for (let i = 0; i < pos.count; i += 1) {
    const key = `${Math.round(pos.getX(i) * quant)}_${Math.round(pos.getY(i) * quant)}_${Math.round(pos.getZ(i) * quant)}`;
    const sum = acc.get(key);
    const len = Math.max(Math.hypot(sum[0], sum[1], sum[2]), 1e-6);
    norm.setXYZ(i, sum[0] / len, sum[1] / len, sum[2] / len);
  }
  norm.needsUpdate = true;
  return geo;
}

/** 离屏生成 256² 无缝哑光釉陶/暖石膏微颗粒法线与粗糙度贴图（全塔共享零重复分配） */
function createCeramicMaps() {
  const size = 256;
  const heightField = new Float32Array(size * size);

  let s = 0x18c4a2b3;
  const rand = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < heightField.length; i += 1) {
    heightField[i] = rand();
  }

  // 一次轻柔 3×3 盒滤消除高频像素锯齿，保留手作釉陶温润细砂感
  const smooth = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let sum = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        const yy = (y + dy + size) % size;
        for (let dx = -1; dx <= 1; dx += 1) {
          const xx = (x + dx + size) % size;
          sum += heightField[yy * size + xx];
        }
      }
      smooth[y * size + x] = sum / 9;
    }
  }

  const nCanvas = document.createElement('canvas');
  nCanvas.width = size;
  nCanvas.height = size;
  const nCtx = nCanvas.getContext('2d');
  const nImg = nCtx.createImageData(size, size);

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d');
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const ym = (y - 1 + size) % size;
      const yp = (y + 1) % size;
      const dx = (smooth[y * size + xp] - smooth[y * size + xm]) * 2.4;
      const dy = (smooth[yp * size + x] - smooth[ym * size + x]) * 2.4;
      const nz = 1.0;
      const inv = 1 / Math.hypot(dx, dy, nz);
      const idx = (y * size + x) * 4;
      nImg.data[idx] = Math.round(((-dx * inv) * 0.5 + 0.5) * 255);
      nImg.data[idx + 1] = Math.round(((-dy * inv) * 0.5 + 0.5) * 255);
      nImg.data[idx + 2] = Math.round(((nz * inv) * 0.5 + 0.5) * 255);
      nImg.data[idx + 3] = 255;

      // 粗糙度落在 0.64-0.78 哑光釉陶区间
      const roughVal = Math.round((0.64 + smooth[y * size + x] * 0.14) * 255);
      rImg.data[idx] = roughVal;
      rImg.data[idx + 1] = roughVal;
      rImg.data[idx + 2] = roughVal;
      rImg.data[idx + 3] = 255;
    }
  }
  nCtx.putImageData(nImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const normalMap = new THREE.CanvasTexture(nCanvas);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(2, 2);
  normalMap.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(2, 2);
  roughnessMap.needsUpdate = true;

  return { normalMap, roughnessMap };
}

/** 构造恒定世界微倒角建筑切片几何体，并在底缘 0.09m 施加 20% 顶点色暗缝 */
function createBeveledSlabGeometry(w, h, d, bevel = BEVEL_SIZE) {
  const b = Math.max(0.008, Math.min(bevel, w * 0.28, d * 0.28, h * 0.28));
  const hw = Math.max(0.01, w * 0.5 - b);
  const hd = Math.max(0.01, d * 0.5 - b);

  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hd);
  shape.lineTo(hw, -hd);
  shape.lineTo(hw, hd);
  shape.lineTo(-hw, hd);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.04, h - b * 2),
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: b,
    bevelThickness: b,
  });
  geo.rotateX(-Math.PI / 2);
  geo.center();

  // 底缘 0.09m 暗缝顶点色收口（AO 降明度约 20%，避免浅色块融入背景）
  const pos = geo.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const minY = -h * 0.5;
  for (let i = 0; i < pos.count; i += 1) {
    const t = Math.max(0, Math.min(1, (pos.getY(i) - minY) / 0.09));
    const shade = 0.80 + 0.20 * t;
    cols[i * 3] = shade;
    cols[i * 3 + 1] = shade;
    cols[i * 3 + 2] = shade;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
}

/** 构造分层平滑法线浮空云岛锥形岩底（高细分 4 级 + 位置哈希焊缝平均法线 C04） */
function createFloatingRockConeGeo() {
  const geo = new THREE.IcosahedronGeometry(2.68, 4);
  const pos = geo.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const topCol = new THREE.Color('#b9a68a');
  const midCol = new THREE.Color('#9c876f');
  const botCol = new THREE.Color('#7a6654');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i += 1) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    if (y > 0) {
      // 顶面收平贴合石砖平台下缘
      y = y * 0.06;
    } else {
      const t = Math.min(1, Math.abs(y) / 2.68); // 0 顶 -> 1 尖底
      const ang = Math.atan2(z, x);
      // 4 层温润水平阶理 + 柔和岩石凹凸
      const terrace = 1.0 - 0.10 * Math.sin(t * Math.PI * 8.0) * (1.0 - t * 0.5);
      const ridge = 1.0 + 0.08 * Math.cos(ang * 5.0 + t * 2.5) + 0.05 * Math.sin(ang * 3.0 - t * 4.0);
      const taper = Math.pow(Math.max(0.04, 1.0 - t * 0.94), 0.78);
      const rScale = taper * terrace * ridge * 1.05;
      const curR = Math.max(0.001, Math.hypot(x, z));
      const targetR = Math.min(2.72, curR * rScale + (1.0 - t) * 0.22);
      const k = targetR / curR;
      x *= k;
      z *= k;
      y = -t * ISLAND_CONE_DEPTH;
    }
    pos.setXYZ(i, x, y, z);

    const depthRatio = Math.max(0, Math.min(1, -y / ISLAND_CONE_DEPTH));
    if (depthRatio < 0.5) tmp.copy(topCol).lerp(midCol, depthRatio * 2);
    else tmp.copy(midCol).lerp(botCol, (depthRatio - 0.5) * 2);
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return weldNormalsByPosition(geo, 1e4);
}

/** 构造带实体前后封盖与外法线侧壁的凸拱形窗体（规避 ExtrudeGeometry 无倒角丢盖） */
function createArchWindowGeo(w = 0.34, h = 0.38, depth = 0.05) {
  const hw = w * 0.5;
  const yBot = -h * 0.5;
  const yArc = h * 0.5 - hw;
  const pts = [[-hw, yBot], [hw, yBot]];
  const segs = 14;
  for (let i = 0; i <= segs; i += 1) {
    const a = (i / segs) * Math.PI;
    pts.push([Math.cos(a) * hw, yArc + Math.sin(a) * hw]);
  }
  const n = pts.length;
  const hz = depth * 0.5;
  const positions = [];
  const pushTri = (ax, ay, az, bx, by, bz, cx, cy, cz) => {
    positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
  };
  for (let i = 0; i < n; i += 1) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[(i + 1) % n];
    pushTri(0, 0, hz, x0, y0, hz, x1, y1, hz);
    pushTri(0, 0, -hz, x1, y1, -hz, x0, y0, -hz);
    pushTri(x0, y0, hz, x0, y0, -hz, x1, y1, -hz);
    pushTri(x0, y0, hz, x1, y1, -hz, x1, y1, hz);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

const GUIDE_VERT = /* glsl */ `
attribute float aDist;
varying float vDist;
void main() {
  vDist = aDist;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const GUIDE_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uColor;
uniform float uOpacity;
varying float vDist;
void main() {
  float dash = step(0.42, fract(vDist * 2.1));
  if (dash < 0.5) discard;
  gl_FragColor = vec4(uColor, uOpacity);
}
`;

/** 创建浮空云岛、建筑塔身、每 5 层飞檐纪念阁与翻滚余料渲染管理器 */
export function createTowerBuilder(scene) {
  const root = new THREE.Group();
  scene.add(root);

  const persistentDisposables = [];
  const trackPersist = (item) => {
    persistentDisposables.push(item);
    return item;
  };

  // 全塔共享釉陶法线与粗糙度贴图
  const { normalMap, roughnessMap } = createCeramicMaps();
  trackPersist(normalMap);
  trackPersist(roughnessMap);

  const normalScale = new THREE.Vector2(0.18, 0.18);

  // --- 1. 浮空云岛起点基座（常驻复用）---
  const islandGroup = new THREE.Group();
  root.add(islandGroup);

  const rockGeo = trackPersist(createFloatingRockConeGeo());
  const rockMat = trackPersist(new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.0,
    normalMap,
    normalScale: new THREE.Vector2(0.24, 0.24),
  }));
  const rockMesh = new THREE.Mesh(rockGeo, rockMat);
  rockMesh.position.y = -ISLAND_PLINTH_H + 0.02;
  rockMesh.receiveShadow = true;
  islandGroup.add(rockMesh);

  // 石座下缘阴影托檐与 4 枚微浮伴生浮岩砾石（强化云岛悬空雕塑轮廓）
  const collarGeo = trackPersist(createBeveledSlabGeometry(ISLAND_WIDTH - 0.52, 0.20, ISLAND_WIDTH - 0.52, 0.04));
  const collarMat = trackPersist(new THREE.MeshStandardMaterial({
    color: '#c4b59c',
    vertexColors: true,
    roughness: 0.84,
    normalMap,
    normalScale,
  }));
  const collarMesh = new THREE.Mesh(collarGeo, collarMat);
  collarMesh.position.y = -ISLAND_PLINTH_H - 0.08;
  collarMesh.receiveShadow = true;
  islandGroup.add(collarMesh);

  const pebbleGeo = trackPersist(new THREE.IcosahedronGeometry(0.24, 1));
  weldNormalsByPosition(pebbleGeo, 1e3);
  const pebbleMat = trackPersist(new THREE.MeshStandardMaterial({
    color: '#a38d74',
    roughness: 0.88,
    metalness: 0.0,
    normalMap,
    normalScale: new THREE.Vector2(0.20, 0.20),
  }));
  const pebbleCoords = [
    [-2.45, -1.45, 1.35, 1.05],
    [2.38, -1.62, -1.20, 0.90],
    [-1.10, -1.92, -2.05, 0.68],
    [1.65, -1.78, 1.85, 0.78],
  ];
  const pebbleMeshes = [];
  for (let i = 0; i < pebbleCoords.length; i += 1) {
    const c = pebbleCoords[i];
    const pm = new THREE.Mesh(pebbleGeo, pebbleMat);
    pm.position.set(c[0], c[1], c[2]);
    pm.scale.set(c[3] * 1.15, c[3] * 0.72, c[3]);
    pm.rotation.set(i * 0.7, i * 1.2, 0.3);
    islandGroup.add(pm);
    pebbleMeshes.push({ mesh: pm, baseY: c[1], phase: i * 1.55 });
  }

  // 石砖平台顶座（5.4 × 5.4）
  const plinthGeo = trackPersist(createBeveledSlabGeometry(ISLAND_WIDTH, ISLAND_PLINTH_H, ISLAND_WIDTH, 0.06));
  const plinthMat = trackPersist(new THREE.MeshStandardMaterial({
    color: '#dfd5c3',
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.0,
    normalMap,
    normalScale,
    roughnessMap,
  }));
  const plinthMesh = new THREE.Mesh(plinthGeo, plinthMat);
  plinthMesh.position.y = -ISLAND_PLINTH_H * 0.5;
  plinthMesh.receiveShadow = true;
  plinthMesh.castShadow = true;
  islandGroup.add(plinthMesh);

  // 石砖缝装饰嵌线（微凹浅棕条）
  const grooveMat = trackPersist(new THREE.MeshStandardMaterial({ color: '#b8aa95', roughness: 0.85 }));
  const grooveGeo = trackPersist(new THREE.BoxGeometry(ISLAND_WIDTH - 0.35, 0.015, 0.055));
  for (let i = -1; i <= 1; i += 2) {
    const g1 = new THREE.Mesh(grooveGeo, grooveMat);
    g1.position.set(0, 0.004, i * 1.45);
    g1.receiveShadow = true;
    islandGroup.add(g1);
    const g2 = new THREE.Mesh(grooveGeo, grooveMat);
    g2.rotation.y = Math.PI / 2;
    g2.position.set(i * 1.45, 0.004, 0);
    g2.receiveShadow = true;
    islandGroup.add(g2);
  }

  // 东南侧 3 级精致小石阶
  const stepMat = trackPersist(new THREE.MeshStandardMaterial({
    color: '#cfc3ae',
    roughness: 0.80,
    normalMap,
    normalScale,
  }));
  for (let s = 0; s < 3; s += 1) {
    const sw = 1.55 - s * 0.16;
    const stepGeo = trackPersist(createBeveledSlabGeometry(sw, 0.13, 0.34, 0.02));
    const stepMesh = new THREE.Mesh(stepGeo, stepMat);
    stepMesh.position.set(0, -0.07 - s * 0.13, ISLAND_WIDTH * 0.5 + 0.15 + s * 0.28);
    stepMesh.receiveShadow = true;
    stepMesh.castShadow = true;
    islandGroup.add(stepMesh);
  }

  // 低矮青苔有机草簇（平滑扁椭球 InstancedMesh，零白球、显式 dispose）
  const mossGeo = trackPersist(new THREE.IcosahedronGeometry(0.24, 1));
  mossGeo.scale(1.2, 0.52, 1.05);
  weldNormalsByPosition(mossGeo, 1e3);
  const mossMat = trackPersist(new THREE.MeshStandardMaterial({
    color: '#8aa86e',
    roughness: 0.88,
    metalness: 0.0,
  }));
  const mossCoords = [
    [-2.18, 0.06, -2.10, 1.15], [-1.82, 0.05, -2.28, 0.82],
    [2.16, 0.06, -2.14, 1.05], [2.28, 0.05, -1.78, 0.78],
    [-2.20, 0.06, 2.08, 1.10], [-1.85, 0.05, 2.26, 0.75],
    [2.12, 0.06, 2.12, 1.00], [1.72, 0.05, 2.28, 0.72],
    [-2.32, 0.05, 0.15, 0.86], [2.32, 0.05, -0.35, 0.84],
  ];
  const mossInst = trackPersist(new THREE.InstancedMesh(mossGeo, mossMat, mossCoords.length));
  mossInst.receiveShadow = true;
  const dummy = new THREE.Object3D();
  for (let i = 0; i < mossCoords.length; i += 1) {
    const c = mossCoords[i];
    dummy.position.set(c[0], c[1], c[2]);
    dummy.rotation.set(0, i * 1.1, 0);
    dummy.scale.setScalar(c[3]);
    dummy.updateMatrix();
    mossInst.setMatrixAt(i, dummy.matrix);
  }
  mossInst.instanceMatrix.needsUpdate = true;
  islandGroup.add(mossInst);

  // --- 2. 纪念阁共享资源（古铜金腰带、亮/暗拱窗材质、基础拱窗几何）---
  const bronzeMat = trackPersist(new THREE.MeshStandardMaterial({
    color: '#c79a5b',
    metalness: 0.62,
    roughness: 0.34,
  }));
  const windowFrameMat = trackPersist(new THREE.MeshStandardMaterial({
    color: '#5a3a22',
    roughness: 0.64,
    metalness: 0.22,
  }));
  const windowLitMat = trackPersist(new THREE.MeshStandardMaterial({
    color: '#f2c76a',
    emissive: '#f2b84b',
    emissiveIntensity: 0.34,
    roughness: 0.24,
    metalness: 0.04,
  }));
  // 细雅描边框（较窗玻璃仅外扩 0.025m，精致不显粗厚贴纸感）
  const archFrameGeo = trackPersist(createArchWindowGeo(0.31, 0.34, 0.032));
  const archPaneGeo = trackPersist(createArchWindowGeo(0.26, 0.30, 0.040));

  // --- 3. 可选对齐投影虚线框（四边纤细实心条带，规避 WebGL 1px 线宽上限且零 Z-fighting）---
  const guidePosArr = new Float32Array(4 * 6 * 3);
  const guideDistArr = new Float32Array(4 * 6);
  const guideGeo = trackPersist(new THREE.BufferGeometry());
  guideGeo.setAttribute('position', new THREE.BufferAttribute(guidePosArr, 3));
  guideGeo.setAttribute('aDist', new THREE.BufferAttribute(guideDistArr, 1));
  const guideMat = trackPersist(new THREE.ShaderMaterial({
    vertexShader: GUIDE_VERT,
    fragmentShader: GUIDE_FRAG,
    uniforms: {
      uColor: { value: new THREE.Vector3(0.08, 0.22, 0.20) },
      uOpacity: { value: 0.90 },
    },
    transparent: true,
    depthWrite: false,
    depthTest: false,
    side: THREE.DoubleSide,
  }));
  const guideLines = new THREE.Mesh(guideGeo, guideMat);
  guideLines.frustumCulled = false;
  guideLines.renderOrder = 10;
  guideLines.visible = false;
  root.add(guideLines);

  let showGuide = false;
  let lastGuideSlabId = -1;
  let lastGuideY = NaN;
  const liveDebrisIds = new Set();

  // --- 4. 动态塔层、当前滑块与翻滚余料容器（重开与出屏 100% dispose 零泄漏）---
  const towerGroup = new THREE.Group();
  root.add(towerGroup);

  const placedRecords = []; // { id, group, mainMat, eavesMat, ownedGeos: [] }
  const debrisMap = new Map(); // id -> { mesh, geo, mat }
  let activeRecord = null; // { key, group, mainMat, eavesMat, ownedGeos: [] }
  let activePaletteId = 'terracotta';

  function makeCeramicMat(rgb01, isEaves = false) {
    const col = new THREE.Color().setRGB(rgb01[0], rgb01[1], rgb01[2], THREE.SRGBColorSpace);
    if (isEaves) col.multiplyScalar(0.84);
    return new THREE.MeshStandardMaterial({
      color: col,
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.0,
      normalMap,
      normalScale,
      roughnessMap,
      polygonOffset: isEaves,
      polygonOffsetFactor: isEaves ? -1 : 0,
      polygonOffsetUnits: isEaves ? -1 : 0,
    });
  }

  /** 按给定切片参数组装普通釉陶层或每 5 层飞檐拱窗纪念阁 */
  function createLayerRecord(slab) {
    const group = new THREE.Group();
    const ownedGeos = [];

    const mainGeo = createBeveledSlabGeometry(slab.w, BLOCK_HEIGHT, slab.d, BEVEL_SIZE);
    ownedGeos.push(mainGeo);
    const mainMat = makeCeramicMat(slab.colorRgb, false);
    const mainMesh = new THREE.Mesh(mainGeo, mainMat);
    mainMesh.castShadow = true;
    mainMesh.receiveShadow = true;
    group.add(mainMesh);

    let eavesMat = null;
    if (slab.isMonument) {
      // 微挑飞檐（外挑 0.14m、厚 0.08m，加 polygonOffset 防闪面）
      const eaveGeo = createBeveledSlabGeometry(slab.w + 0.28, 0.085, slab.d + 0.28, 0.025);
      ownedGeos.push(eaveGeo);
      eavesMat = makeCeramicMat(slab.colorRgb, true);
      const eaveMesh = new THREE.Mesh(eaveGeo, eavesMat);
      eaveMesh.position.y = BLOCK_HEIGHT * 0.5 - 0.01;
      eaveMesh.castShadow = true;
      eaveMesh.receiveShadow = true;
      group.add(eaveMesh);

      // 纤细古铜金线腰带（0.036m 高，全塔共享 bronzeMat）
      const beltGeo = new THREE.BoxGeometry(slab.w + 0.03, 0.036, slab.d + 0.03);
      ownedGeos.push(beltGeo);
      const beltMesh = new THREE.Mesh(beltGeo, bronzeMat);
      beltMesh.position.y = -BLOCK_HEIGHT * 0.30;
      group.add(beltMesh);

      // 四壁极简拱形窗棂（宽 >= 1.28m 排 2 扇，0.62..1.28m 排 1 扇，全塔统一温润暖窗）
      const paneMat = windowLitMat;
      const addWallWindows = (faceSpan, axis) => {
        if (faceSpan < 0.62) return;
        const offsets = faceSpan >= 1.28 ? [-faceSpan * 0.24, faceSpan * 0.24] : [0];
        for (let side = -1; side <= 1; side += 2) {
          for (let oi = 0; oi < offsets.length; oi += 1) {
            const off = offsets[oi];
            const frame = new THREE.Mesh(archFrameGeo, windowFrameMat);
            const pane = new THREE.Mesh(archPaneGeo, paneMat);
            if (axis === 'z') {
              const pz = side * (slab.d * 0.5 + 0.008);
              frame.position.set(off, 0.01, pz);
              pane.position.set(off, 0.005, pz + side * 0.010);
            } else {
              const px = side * (slab.w * 0.5 + 0.008);
              frame.rotation.y = Math.PI / 2;
              pane.rotation.y = Math.PI / 2;
              frame.position.set(px, 0.01, off);
              pane.position.set(px + side * 0.010, 0.005, off);
            }
            group.add(frame, pane);
          }
        }
      };
      addWallWindows(slab.w, 'z');
      addWallWindows(slab.d, 'x');
    }

    return { id: slab.id, layerIdx: slab.layerIdx, group, mainMat, eavesMat, ownedGeos, mainMesh };
  }

  function disposeLayerRecord(rec) {
    if (!rec) return;
    towerGroup.remove(rec.group);
    for (let i = 0; i < rec.ownedGeos.length; i += 1) {
      rec.ownedGeos[i].dispose();
    }
    rec.mainMat.dispose();
    if (rec.eavesMat) rec.eavesMat.dispose();
  }

  /** 清空全部已落定层、当前滑块与翻滚余料显存（重开 0 泄漏核心入口） */
  function clearRunMeshes() {
    for (let i = 0; i < placedRecords.length; i += 1) {
      disposeLayerRecord(placedRecords[i]);
    }
    placedRecords.length = 0;

    if (activeRecord) {
      disposeLayerRecord(activeRecord);
      activeRecord = null;
    }

    for (const item of debrisMap.values()) {
      towerGroup.remove(item.mesh);
      item.geo.dispose();
      item.mat.dispose();
    }
    debrisMap.clear();
  }

  /** 依据最新逻辑层列表全量重建塔身（重开、调试切场景用） */
  function rebuildFromWorld(world) {
    clearRunMeshes();
    for (let i = 0; i < world.layers.length; i += 1) {
      const slab = world.layers[i];
      const rec = createLayerRecord(slab);
      rec.group.position.set(slab.x, slab.y, slab.z);
      towerGroup.add(rec.group);
      placedRecords.push(rec);
    }
  }

  /** 实时切换 4 套建筑色带：仅更新现有材质颜色，零几何重建 */
  function setPalette(paletteId, world) {
    activePaletteId = paletteId;
    for (let i = 0; i < placedRecords.length && i < world.layers.length; i += 1) {
      const rgb = world.layers[i].colorRgb;
      const rec = placedRecords[i];
      rec.mainMat.color.setRGB(rgb[0], rgb[1], rgb[2], THREE.SRGBColorSpace);
      if (rec.eavesMat) rec.eavesMat.color.setRGB(rgb[0], rgb[1], rgb[2], THREE.SRGBColorSpace).multiplyScalar(0.84);
    }
    if (activeRecord && world.activeSlab) {
      const rgb = world.activeSlab.colorRgb;
      activeRecord.mainMat.color.setRGB(rgb[0], rgb[1], rgb[2], THREE.SRGBColorSpace);
      if (activeRecord.eavesMat) activeRecord.eavesMat.color.setRGB(rgb[0], rgb[1], rgb[2], THREE.SRGBColorSpace).multiplyScalar(0.84);
    }
  }

  function setGuideVisible(on) {
    showGuide = Boolean(on);
  }

  function updateGuideBox(topSlab, activeY, darkInk) {
    if (!showGuide || !topSlab) {
      guideLines.visible = false;
      return;
    }
    const y = topSlab.y + BLOCK_HEIGHT * 0.5 + 0.022;
    if (topSlab.id !== lastGuideSlabId || Math.abs(y - lastGuideY) > 1e-4) {
      lastGuideSlabId = topSlab.id;
      lastGuideY = y;
      const hw = topSlab.w * 0.5;
      const hd = topSlab.d * 0.5;
      const thick = 0.082;
      const cx = topSlab.x;
      const cz = topSlab.z;
      let pOff = 0;
      let dOff = 0;
      let dist = 0;

      const writeQuad = (ax, az, bx, bz, nx, nz) => {
        const segLen = Math.hypot(bx - ax, bz - az);
        const ax2 = ax + nx * thick;
        const az2 = az + nz * thick;
        const bx2 = bx + nx * thick;
        const bz2 = bz + nz * thick;
        const d0 = dist;
        const d1 = dist + segLen;
        dist = d1;

        guidePosArr[pOff++] = ax;  guidePosArr[pOff++] = y; guidePosArr[pOff++] = az;
        guidePosArr[pOff++] = bx;  guidePosArr[pOff++] = y; guidePosArr[pOff++] = bz;
        guidePosArr[pOff++] = bx2; guidePosArr[pOff++] = y; guidePosArr[pOff++] = bz2;
        guidePosArr[pOff++] = ax;  guidePosArr[pOff++] = y; guidePosArr[pOff++] = az;
        guidePosArr[pOff++] = bx2; guidePosArr[pOff++] = y; guidePosArr[pOff++] = bz2;
        guidePosArr[pOff++] = ax2; guidePosArr[pOff++] = y; guidePosArr[pOff++] = az2;

        guideDistArr[dOff++] = d0; guideDistArr[dOff++] = d1; guideDistArr[dOff++] = d1;
        guideDistArr[dOff++] = d0; guideDistArr[dOff++] = d1; guideDistArr[dOff++] = d0;
      };

      const x0 = cx - hw;
      const x1 = cx + hw;
      const z0 = cz - hd;
      const z1 = cz + hd;
      writeQuad(x0, z0, x1, z0, 0, -1);
      writeQuad(x1, z0, x1, z1, 1, 0);
      writeQuad(x1, z1, x0, z1, 0, 1);
      writeQuad(x0, z1, x0, z0, -1, 0);

      guideGeo.attributes.position.needsUpdate = true;
      guideGeo.attributes.aDist.needsUpdate = true;
    }

    // 线性空间深墨青（昼）/ 暖米金（夜），确保在青瓷与暖纸塔顶均清晰可见
    guideMat.uniforms.uColor.value.set(darkInk ? 0.06 : 0.95, darkInk ? 0.16 : 0.80, darkInk ? 0.15 : 0.36);
    guideLines.visible = true;
  }

  /** 按帧同步塔层（含新增层、保体积压扁回弹、活跃滑块、余料刚体创建与出屏即刻 dispose） */
  function sync(world, atmo, timeSec) {
    // 浮空云岛锥底与伴生浮岩砾石极轻呼吸浮游（不偏移塔身零物理误差）
    rockMesh.position.y = -ISLAND_PLINTH_H + 0.02 + Math.sin(timeSec * 1.57) * 0.035;
    for (let i = 0; i < pebbleMeshes.length; i += 1) {
      const p = pebbleMeshes[i];
      p.mesh.position.y = p.baseY + Math.sin(timeSec * 1.35 + p.phase) * 0.09;
    }

    // 随海拔同步全塔共享纪念阁暖窗自发光强度（白昼压低防泛白，星夜点亮 R4.4）
    windowLitMat.emissiveIntensity = atmo.windowEmissive;

    // 1. 若层数回退（如重开）或长度不一致则增量补齐
    if (placedRecords.length > world.layers.length) {
      rebuildFromWorld(world);
    }
    while (placedRecords.length < world.layers.length) {
      const slab = world.layers[placedRecords.length];
      const rec = createLayerRecord(slab);
      rec.group.position.set(slab.x, slab.y, slab.z);
      towerGroup.add(rec.group);
      placedRecords.push(rec);
    }

    // 2. 更新顶层弹性压扁回弹、近顶阴影裁剪与 FEVER 金芒呼吸
    const topIdx = placedRecords.length - 1;
    const isShowcase = world.phase === 'gameover';
    for (let i = 0; i < placedRecords.length; i += 1) {
      const rec = placedRecords[i];
      const slab = world.layers[i];
      // 局内仅近顶 22 层投射阴影，巡礼态放开全塔阴影
      const cast = isShowcase || (topIdx - i <= 22);
      rec.mainMesh.castShadow = cast;

      if (slab.squashAge >= 0 && slab.squashAge < SQUASH_DURATION) {
        const t = slab.squashAge;
        const amp = slab.squashAmp || 0.14;
        const sy = Math.max(0.75, 1.0 - amp * Math.exp(-14.0 * t) * Math.sin(26.0 * t));
        const sxz = 1.0 / Math.sqrt(sy);
        rec.group.scale.set(sxz, sy, sxz);
        // 锁定底面贴合下层顶面，杜绝悬空抖动
        const baseBottom = slab.y - BLOCK_HEIGHT * 0.5;
        rec.group.position.set(slab.x, baseBottom + BLOCK_HEIGHT * 0.5 * sy, slab.z);
      } else {
        rec.group.scale.set(1, 1, 1);
        rec.group.position.set(slab.x, slab.y, slab.z);
      }

      // 8 连 FEVER 仅轻染顶层边缘金芒，0.6s 内可逆归零（零字符串解析）
      if (i === topIdx && world.feverFactor > 0.01) {
        rec.mainMat.emissive.setHex(0xe6a832);
        rec.mainMat.emissiveIntensity = world.feverFactor * 0.22;
      } else if (rec.mainMat.emissiveIntensity !== 0) {
        rec.mainMat.emissiveIntensity = 0;
      }
    }

    // 3. 同步当前滑行积木块（纯数值比较零字符串分配）
    const act = world.activeSlab;
    if (act && world.phase !== 'gameover') {
      const changed = !activeRecord
        || activeRecord.id !== act.id
        || Math.abs(activeRecord.slabW - act.w) > 1e-4
        || Math.abs(activeRecord.slabD - act.d) > 1e-4
        || activeRecord.isMonument !== act.isMonument;
      if (changed) {
        if (activeRecord) disposeLayerRecord(activeRecord);
        activeRecord = createLayerRecord({ ...act, monumentLit: false });
        activeRecord.slabW = act.w;
        activeRecord.slabD = act.d;
        activeRecord.isMonument = act.isMonument;
        towerGroup.add(activeRecord.group);
      }
      activeRecord.group.position.set(act.x, act.y, act.z);
      const topSlab = world.layers[topIdx];
      updateGuideBox(topSlab, act.y, atmo.darkInk);
    } else {
      if (activeRecord) {
        disposeLayerRecord(activeRecord);
        activeRecord = null;
      }
      guideLines.visible = false;
    }

    // 4. 同步翻滚余料刚体并即刻 dispose() 已出屏余料（复用闭包 Set 零每帧分配）
    if (world.debris.length > 0 || debrisMap.size > 0) {
      liveDebrisIds.clear();
      for (let i = 0; i < world.debris.length; i += 1) {
        const d = world.debris[i];
        liveDebrisIds.add(d.id);
        let entry = debrisMap.get(d.id);
        if (!entry) {
          const geo = createBeveledSlabGeometry(d.w, BLOCK_HEIGHT, d.d, BEVEL_SIZE);
          const mat = makeCeramicMat(d.colorRgb, false);
          const mesh = new THREE.Mesh(geo, mat);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          towerGroup.add(mesh);
          entry = { mesh, geo, mat };
          debrisMap.set(d.id, entry);
        }
        entry.mesh.position.set(d.x, d.y, d.z);
        entry.mesh.rotation.set(d.rx, d.ry, d.rz);
      }
      for (const [id, entry] of debrisMap.entries()) {
        if (!liveDebrisIds.has(id)) {
          towerGroup.remove(entry.mesh);
          entry.geo.dispose();
          entry.mat.dispose();
          debrisMap.delete(id);
        }
      }
    }
  }

  /** 启动 PSO 预热钩子：临时激活 1 层亮灯飞檐纪念阁与对齐虚线编译全材质管线 */
  function getWarmupHook() {
    const prevGuide = guideLines.visible;
    const warmupRec = createLayerRecord({
      id: -1,
      layerIdx: 5,
      w: INIT_SIZE,
      d: INIT_SIZE,
      colorRgb: [0.85, 0.47, 0.34],
      isMonument: true,
      monumentLit: true,
    });
    warmupRec.group.position.set(0, -14, 0);
    // 禁用视锥裁剪确保 archFrameGeo/archPaneGeo 与纪念阁材质在首帧前真正上传编译
    warmupRec.group.traverse((obj) => {
      if (obj.isMesh) obj.frustumCulled = false;
    });
    towerGroup.add(warmupRec.group);
    guideLines.visible = true;

    return () => {
      disposeLayerRecord(warmupRec);
      guideLines.visible = prevGuide;
    };
  }

  /** 页面卸载时释放全部动态层、云岛基座、共享贴图与共享材质 */
  function dispose() {
    clearRunMeshes();
    scene.remove(root);
    for (let i = 0; i < persistentDisposables.length; i += 1) {
      persistentDisposables[i].dispose();
    }
  }

  return {
    root,
    rebuildFromWorld,
    sync,
    setPalette,
    setGuideVisible,
    clearRunMeshes,
    getWarmupHook,
    getPaletteId: () => activePaletteId,
    getDebrisMeshCount: () => debrisMap.size,
    dispose,
  };
}
