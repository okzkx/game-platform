/**
 * L2 庭院动态生境与交互对象池（1.45× 鹿威し竹筒+石钵 / 18 片露珠睡莲+4 莲花 / 樱枝心形落瓣 / 5 槽截锥和纸水灯 / 鱼食 / 水花 / 细雨丝）
 * 职责边界：全部动态 InstancedMesh 关闭误视锥剔除并纳入 dispose() 完整释放 GPU 实例缓冲，热循环零堆分配。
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

/** 离屏生成空心菲涅耳高光水珠/水花贴图（杜绝实心白球） */
function createHollowDropletTex(size = 96) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size * 0.5;
  const cy = size * 0.5;
  const r = size * 0.44;

  const ring = ctx.createRadialGradient(cx, cy, r * 0.18, cx, cy, r);
  ring.addColorStop(0.0, 'rgba(220, 242, 240, 0.08)');
  ring.addColorStop(0.62, 'rgba(150, 198, 194, 0.24)');
  ring.addColorStop(0.84, 'rgba(42, 68, 66, 0.44)');
  ring.addColorStop(0.95, 'rgba(244, 252, 250, 0.68)');
  ring.addColorStop(1.0, 'rgba(244, 252, 250, 0.0)');
  ctx.fillStyle = ring;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  const spec = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.32, 0, cx - r * 0.3, cy - r * 0.32, r * 0.28);
  spec.addColorStop(0.0, 'rgba(255, 255, 250, 0.94)');
  spec.addColorStop(0.55, 'rgba(245, 252, 248, 0.34)');
  spec.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = spec;
  ctx.beginPath();
  ctx.arc(cx - r * 0.3, cy - r * 0.32, r * 0.28, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 离屏生成柔和心形微缺口樱花瓣 Alpha+颜色贴图（彻底杜绝尖锐白色三角碎片伪影） */
function createCherryPetalTexture(size = 96) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  ctx.save();
  ctx.translate(size * 0.5, size * 0.54);
  const s = size * 0.38;
  const grad = ctx.createRadialGradient(0, s * 0.2, s * 0.1, 0, -s * 0.1, s * 1.15);
  grad.addColorStop(0.0, 'rgba(235, 178, 192, 0.95)');
  grad.addColorStop(0.58, 'rgba(242, 198, 208, 0.90)');
  grad.addColorStop(1.0, 'rgba(248, 218, 224, 0.82)');
  ctx.fillStyle = grad;

  // 心形樱瓣剪影（顶部微 V 缺口，根部收尖）
  ctx.beginPath();
  ctx.moveTo(0, s * 0.85);
  ctx.bezierCurveTo(-s * 0.95, s * 0.35, -s * 0.92, -s * 0.65, -s * 0.22, -s * 0.9);
  ctx.lineTo(0, -s * 0.58);
  ctx.lineTo(s * 0.22, -s * 0.9);
  ctx.bezierCurveTo(s * 0.92, -s * 0.65, s * 0.95, s * 0.35, 0, s * 0.85);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 离屏生成两端柔和渐隐的细雨针丝透明纹理（呈现诗意江南/京都细雨，杜绝粗白木棍感） */
function createRainStreakTexture(w = 16, h = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0.0, 'rgba(157, 176, 208, 0.0)');
  g.addColorStop(0.28, 'rgba(157, 176, 208, 0.42)');
  g.addColorStop(0.75, 'rgba(176, 196, 224, 0.78)');
  g.addColorStop(1.0, 'rgba(196, 214, 236, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(w * 0.28, 0, w * 0.44, h);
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
  grad.addColorStop(0.0, '#344a2a');
  grad.addColorStop(0.52, '#456036');
  grad.addColorStop(0.86, '#5f733f');
  grad.addColorStop(1.0, '#6a7a44');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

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

/** 离屏生成京都和纸纤维微纹理 */
function createWashiTexture(size = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const rng = createRng(7042);

  ctx.fillStyle = '#f5e7ca';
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

/** 构造 18° V 形缺口睡莲叶薄盘几何体 */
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

/** 构造宽瓣杯状 16 瓣双层粉白睡莲花雕塑（圆润宽花瓣取代细针星芒，3 个共享 InstancedMesh 合批） */
function createLotusFlowersBatch(lilyPads, hostIndices, disposables, rng) {
  const outerMat = new THREE.MeshStandardMaterial({
    color: '#efc6d4',
    roughness: 0.56,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const innerMat = new THREE.MeshStandardMaterial({
    color: '#fae9ee',
    roughness: 0.48,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const stamenMat = new THREE.MeshStandardMaterial({
    color: '#e6b23e',
    roughness: 0.52,
    metalness: 0.04,
  });
  // 宽阔微弧杯状莲瓣（俯视呈丰润花瓣轮廓，绝不显成尖细白色星芒）
  const petalGeo = new THREE.SphereGeometry(0.055, 8, 6, 0, Math.PI, 0, Math.PI);
  petalGeo.scale(0.86, 1.38, 0.36);
  petalGeo.translate(0, 0.064, 0);
  const centerGeo = new THREE.SphereGeometry(0.032, 10, 8);

  const count = hostIndices.length;
  const outerInst = new THREE.InstancedMesh(petalGeo, outerMat, count * 9);
  const innerInst = new THREE.InstancedMesh(petalGeo, innerMat, count * 7);
  const centerInst = new THREE.InstancedMesh(centerGeo, stamenMat, count);
  outerInst.frustumCulled = false;
  innerInst.frustumCulled = false;
  centerInst.frustumCulled = false;
  outerInst.castShadow = true;
  disposables.push(outerMat, innerMat, stamenMat, petalGeo, centerGeo, outerInst, innerInst, centerInst);

  const flowers = hostIndices.map((padIdx) => ({
    padIdx,
    rotY: rng() * Math.PI * 2,
  }));

  const parentObj = new THREE.Object3D();
  const childObj = new THREE.Object3D();
  const matTmp = new THREE.Matrix4();

  function sync(rippleField, waveSample) {
    let oi = 0;
    let ii = 0;
    for (let f = 0; f < flowers.length; f++) {
      const fl = flowers[f];
      const pad = lilyPads[fl.padIdx];
      rippleField.sampleWaveAt(pad.x, pad.z, waveSample);
      parentObj.position.set(pad.x + 0.04, 0.022 + waveSample.h * 0.7, pad.z - 0.03);
      parentObj.rotation.set(
        clamp(waveSample.dhdz * 0.38, -0.15, 0.15),
        fl.rotY,
        clamp(-waveSample.dhdx * 0.38, -0.15, 0.15),
      );
      parentObj.scale.setScalar(1.0);
      parentObj.updateMatrix();

      for (let p = 0; p < 9; p++) {
        childObj.position.set(0, 0, 0);
        childObj.rotation.set(0, (p / 9) * Math.PI * 2, 1.08);
        childObj.scale.setScalar(1.0);
        childObj.updateMatrix();
        matTmp.multiplyMatrices(parentObj.matrix, childObj.matrix);
        outerInst.setMatrixAt(oi++, matTmp);
      }
      for (let p = 0; p < 7; p++) {
        childObj.position.set(0, 0, 0);
        childObj.rotation.set(0, (p / 7) * Math.PI * 2 + 0.35, 0.62);
        childObj.scale.setScalar(0.76);
        childObj.updateMatrix();
        matTmp.multiplyMatrices(parentObj.matrix, childObj.matrix);
        innerInst.setMatrixAt(ii++, matTmp);
      }
      childObj.position.set(0, 0.028, 0);
      childObj.rotation.set(0, 0, 0);
      childObj.scale.set(1, 0.72, 1);
      childObj.updateMatrix();
      matTmp.multiplyMatrices(parentObj.matrix, childObj.matrix);
      centerInst.setMatrixAt(f, matTmp);
    }
    outerInst.instanceMatrix.needsUpdate = true;
    innerInst.instanceMatrix.needsUpdate = true;
    centerInst.instanceMatrix.needsUpdate = true;
  }

  return { meshes: [outerInst, innerInst, centerInst], sync };
}

/** 构造 1.45× 视觉体量的西南岸「鹿威し（Shishi-odoshi）」竹筒装置 + 蹲踞石钵与宽幅白沫弧形倾水带 */
function createShishiOdoshi(disposables) {
  const root = new THREE.Group();
  const base = GARDEN_ANCHORS.shishiBase;
  const drop = GARDEN_ANCHORS.shishiPourDrop;
  root.position.set(base.x, base.y, base.z);
  const aimYaw = Math.atan2(drop.x - base.x, drop.z - base.z);
  root.rotation.y = aimYaw;
  root.scale.setScalar(1.42);

  // 足立美术馆式低饱和旧竹色板（枯绿青竹 + 陈年暖褐竹，彻底消除高饱和黄绿塑料感）
  const bambooFreshMat = new THREE.MeshStandardMaterial({
    color: '#6b704b',
    roughness: 0.54,
    metalness: 0.01,
  });
  const bambooAgedMat = new THREE.MeshStandardMaterial({
    color: '#918358',
    roughness: 0.6,
    metalness: 0.01,
  });
  const boreDarkMat = new THREE.MeshStandardMaterial({
    color: '#2a261a',
    roughness: 0.88,
  });
  const basinStoneMat = new THREE.MeshStandardMaterial({
    color: '#86847b',
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 0.18,
  });
  const basinRimAccentMat = new THREE.MeshStandardMaterial({
    color: '#9c998e',
    roughness: 0.84,
    metalness: 0.0,
    envMapIntensity: 0.18,
  });
  const basinPoolMat = new THREE.MeshStandardMaterial({
    color: '#245854',
    roughness: 0.08,
    metalness: 0.12,
    envMapIntensity: 0.85,
  });
  const waterStreamMat = new THREE.MeshStandardMaterial({
    color: '#b8dedb',
    transparent: true,
    opacity: 0.56,
    roughness: 0.14,
    metalness: 0.0,
    depthWrite: false,
  });
  // 倾水带专用半透明纵流噪声水帘着色器（清晰液态青白水弧，尾端散化入水花）
  const pourStreamUniforms = { uTime: { value: 0 } };
  const pourStreamMat = new THREE.ShaderMaterial({
    uniforms: pourStreamUniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        float flow1 = 0.5 + 0.5 * sin(vUv.x * 24.0 - uTime * 22.0 + vUv.y * 10.0);
        float flow2 = 0.5 + 0.5 * cos(vUv.x * 38.0 - uTime * 30.0 - vUv.y * 16.0);
        float streaks = 0.45 + 0.55 * (flow1 * 0.62 + flow2 * 0.38);
        float endSoft = smoothstep(0.0, 0.06, vUv.x) * smoothstep(1.0, 0.76, vUv.x);
        float edgeRim = 0.68 + 0.32 * abs(cos(vUv.y * 6.2831));
        vec3 col = mix(vec3(0.74, 0.92, 0.93), vec3(0.97, 0.995, 1.0), streaks * 0.72 * edgeRim);
        float alpha = clamp(endSoft * (0.34 + streaks * 0.34) * edgeRim, 0.0, 0.66);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  disposables.push(
    bambooFreshMat,
    bambooAgedMat,
    boreDarkMat,
    basinStoneMat,
    basinRimAccentMat,
    basinPoolMat,
    waterStreamMat,
    pourStreamMat,
  );

  // 0. 高辨识度厚壁八棱雕刻手水钵石臼（稳坐岸石前端高出石面，厚实石壁+凿刻前溢口+反光静水面）
  const tsukubaiGroup = new THREE.Group();
  tsukubaiGroup.position.set(0.0, 0.24, 0.16);

  const bowlOuterGeo = new THREE.CylinderGeometry(0.38, 0.3, 0.34, 8, 2);
  const bPos = bowlOuterGeo.attributes.position;
  for (let i = 0; i < bPos.count; i++) {
    const px = bPos.getX(i);
    const py = bPos.getY(i);
    const pz = bPos.getZ(i);
    const n = 1.0 + 0.045 * Math.sin(px * 9.0 + py * 6.0) * Math.cos(pz * 8.0);
    bPos.setXYZ(i, px * n, py, pz * n);
  }
  bowlOuterGeo.computeVertexNormals();
  // 厚石臼顶缘八棱圈（清楚勾勒石壁厚度与中央深池）
  const rimRingGeo = new THREE.RingGeometry(0.22, 0.385, 8);
  rimRingGeo.rotateX(-Math.PI * 0.5);
  const rimLipGeo = new THREE.CylinderGeometry(0.39, 0.38, 0.055, 8, 1, true);
  const bowlWaterGeo = new THREE.CircleGeometry(0.225, 16);
  bowlWaterGeo.rotateX(-Math.PI * 0.5);
  const notchGeo = new THREE.BoxGeometry(0.12, 0.07, 0.15);
  disposables.push(bowlOuterGeo, rimRingGeo, rimLipGeo, bowlWaterGeo, notchGeo);

  const basinBody = new THREE.Mesh(bowlOuterGeo, basinStoneMat);
  basinBody.position.y = 0.02;
  basinBody.castShadow = true;
  basinBody.receiveShadow = true;
  const rimTop = new THREE.Mesh(rimRingGeo, basinRimAccentMat);
  rimTop.position.y = 0.192;
  const rimWall = new THREE.Mesh(rimLipGeo, basinRimAccentMat);
  rimWall.position.y = 0.165;
  const basinPool = new THREE.Mesh(bowlWaterGeo, basinPoolMat);
  basinPool.position.y = 0.186;
  // 前沿手工凿刻引水缺口
  const frontNotch = new THREE.Mesh(notchGeo, basinPoolMat);
  frontNotch.position.set(0, 0.175, 0.3);
  tsukubaiGroup.add(basinBody, rimTop, rimWall, basinPool, frontNotch);
  root.add(tsukubaiGroup);

  // 1. 左右两根竹支架与横轴（架于石臼之上清晰可见）
  const postGeo = new THREE.CylinderGeometry(0.03, 0.034, 0.56, 12);
  const pinGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.26, 8);
  pinGeo.rotateZ(Math.PI * 0.5);
  disposables.push(postGeo, pinGeo);

  const postL = new THREE.Mesh(postGeo, bambooFreshMat);
  postL.position.set(-0.105, 0.44, -0.02);
  postL.castShadow = true;
  const postR = new THREE.Mesh(postGeo, bambooFreshMat);
  postR.position.set(0.105, 0.44, -0.02);
  postR.castShadow = true;
  const pin = new THREE.Mesh(pinGeo, bambooAgedMat);
  pin.position.set(0, 0.56, -0.02);
  root.add(postL, postR, pin);

  // 2. 敲击深色河石枕
  const knockGeo = new THREE.SphereGeometry(0.145, 14, 10);
  knockGeo.scale(1.18, 0.58, 1.04);
  disposables.push(knockGeo);
  const knockStone = new THREE.Mesh(knockGeo, basinStoneMat);
  knockStone.position.set(0, 0.3, -0.34);
  knockStone.castShadow = true;
  knockStone.receiveShadow = true;
  root.add(knockStone);

  // 3. 进水立竹管 + 倾斜导水嘴 + 持续细流
  const pipeVGeo = new THREE.CylinderGeometry(0.04, 0.046, 0.96, 12);
  const spoutGeo = new THREE.CylinderGeometry(0.028, 0.031, 0.58, 10);
  const trickleGeo = new THREE.CylinderGeometry(0.013, 0.019, 0.4, 8);
  disposables.push(pipeVGeo, spoutGeo, trickleGeo);

  const pipeV = new THREE.Mesh(pipeVGeo, bambooFreshMat);
  pipeV.position.set(0, 0.64, -0.46);
  pipeV.castShadow = true;
  const spout = new THREE.Mesh(spoutGeo, bambooFreshMat);
  spout.position.set(0, 0.98, -0.2);
  spout.rotation.x = Math.PI * 0.5 + 0.16;
  spout.castShadow = true;
  const trickle = new THREE.Mesh(trickleGeo, waterStreamMat);
  trickle.position.set(0, 0.76, 0.06);
  root.add(pipeV, spout, trickle);

  // 4. 枢轴活动空心竹筒
  const rockerPivot = new THREE.Group();
  rockerPivot.position.set(0, 0.56, -0.02);
  const tubeGeo = new THREE.CylinderGeometry(0.048, 0.049, 0.74, 14);
  tubeGeo.rotateX(Math.PI * 0.5);
  const nodeRingGeo = new THREE.TorusGeometry(0.05, 0.0065, 6, 14);
  const boreGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.08, 12);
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
  bore.position.set(0, 0.003, 0.39);
  rockerPivot.add(bore);

  // 柔透清泉倾水带（半径 0.036m 自然饱满液态水弧 + 半透明纵流噪声着色器）
  const pourCurve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(0, 0.33, 0.35),
    new THREE.Vector3(0, 0.24, 0.72),
    new THREE.Vector3(0, -0.22, 1.04),
  );
  const pourGeo = new THREE.TubeGeometry(pourCurve, 18, 0.036, 10, false);
  pourGeo.scale(1.25, 0.88, 1.0);
  disposables.push(pourGeo);
  const pourMesh = new THREE.Mesh(pourGeo, pourStreamMat);
  pourMesh.visible = false;
  pourMesh.renderOrder = 7;
  root.add(pourMesh);

  root.add(rockerPivot);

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

  return { root, rockerPivot, pourMesh, trickle, pourStreamUniforms, evalAngle };
}

/** 构造东岸中段优雅探出的京都樱花枝（彻底避让右上 HUD 胶囊，心形花瓣柔和通透） */
function createSakuraBranch(disposables, petalTex) {
  const group = new THREE.Group();
  const anchor = GARDEN_ANCHORS.sakuraAnchor;
  group.position.set(anchor.x, anchor.y, anchor.z);

  const barkMat = new THREE.MeshStandardMaterial({
    color: '#3a2a24',
    roughness: 0.88,
    metalness: 0.01,
  });
  const blossomLightMat = new THREE.MeshStandardMaterial({
    map: petalTex,
    color: '#f7d8df',
    transparent: true,
    alphaTest: 0.25,
    roughness: 0.64,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const blossomDeepMat = new THREE.MeshStandardMaterial({
    map: petalTex,
    color: '#eebab7',
    transparent: true,
    alphaTest: 0.25,
    roughness: 0.62,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  disposables.push(barkMat, blossomLightMat, blossomDeepMat);

  // 枝干根部向右延伸至画幅外缘，自然探入庭院水面无悬空断头感
  const mainCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(2.65, 0.62, -0.78),
    new THREE.Vector3(0.85, 0.32, -0.32),
    new THREE.Vector3(-0.45, 0.12, 0.08),
    new THREE.Vector3(-1.38, -0.08, 0.38),
    new THREE.Vector3(-2.15, -0.22, 0.58),
  ]);
  const mainGeo = new THREE.TubeGeometry(mainCurve, 26, 0.054, 8, false);
  const pos = mainGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const t = clamp((2.65 - px) / 4.85, 0, 1);
    const cPt = mainCurve.getPoint(t);
    const shrink = lerp(1.38, 0.22, t);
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

  const subCurves = [
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.62, 0.1, 0.12),
      new THREE.Vector3(-1.12, 0.22, 0.62),
      new THREE.Vector3(-1.54, 0.12, 0.96),
    ]),
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(-1.18, -0.02, 0.3),
      new THREE.Vector3(-1.66, 0.12, -0.18),
      new THREE.Vector3(-2.05, 0.02, -0.42),
    ]),
  ];
  for (const sc of subCurves) {
    const g = new THREE.TubeGeometry(sc, 12, 0.016, 6, false);
    disposables.push(g);
    const m = new THREE.Mesh(g, barkMat);
    m.castShadow = true;
    group.add(m);
  }

  const flowerGeo = new THREE.PlaneGeometry(0.14, 0.14);
  disposables.push(flowerGeo);
  const rng = createRng(55901);
  const blossomAnchors = [
    mainCurve.getPoint(0.46),
    mainCurve.getPoint(0.62),
    mainCurve.getPoint(0.78),
    mainCurve.getPoint(0.94),
    subCurves[0].getPoint(0.5),
    subCurves[0].getPoint(0.92),
    subCurves[1].getPoint(0.55),
    subCurves[1].getPoint(0.94),
  ];

  const instLight = new THREE.InstancedMesh(flowerGeo, blossomLightMat, 56);
  const instDeep = new THREE.InstancedMesh(flowerGeo, blossomDeepMat, 40);
  const dummy = new THREE.Object3D();

  for (let i = 0; i < 56; i++) {
    const a = blossomAnchors[i % blossomAnchors.length];
    dummy.position.set(
      a.x + (rng() - 0.5) * 0.42,
      a.y + (rng() - 0.5) * 0.24,
      a.z + (rng() - 0.5) * 0.42,
    );
    dummy.rotation.set((rng() - 0.5) * 1.4, rng() * Math.PI * 2, (rng() - 0.5) * 1.4);
    dummy.scale.setScalar(0.85 + rng() * 0.62);
    dummy.updateMatrix();
    instLight.setMatrixAt(i, dummy.matrix);
  }
  for (let i = 0; i < 40; i++) {
    const a = blossomAnchors[(i + 2) % blossomAnchors.length];
    dummy.position.set(
      a.x + (rng() - 0.5) * 0.38,
      a.y + (rng() - 0.5) * 0.22,
      a.z + (rng() - 0.5) * 0.38,
    );
    dummy.rotation.set((rng() - 0.5) * 1.4, rng() * Math.PI * 2, (rng() - 0.5) * 1.4);
    dummy.scale.setScalar(0.8 + rng() * 0.58);
    dummy.updateMatrix();
    instDeep.setMatrixAt(i, dummy.matrix);
  }
  instLight.instanceMatrix.needsUpdate = true;
  instDeep.instanceMatrix.needsUpdate = true;
  instLight.computeBoundingSphere();
  instDeep.computeBoundingSphere();
  disposables.push(instLight, instDeep);
  group.add(instLight, instDeep);

  return { group, blossomAnchors };
}

export function createGardenLife(sharedGlowTex) {
  const group = new THREE.Group();
  const disposables = [];
  const rng = createRng(1122026);
  const dummy = new THREE.Object3D();
  const waveSample = { h: 0, dhdx: 0, dhdz: 0 };

  const dropletTex = createHollowDropletTex(96);
  const petalTex = createCherryPetalTexture(96);
  const rainTex = createRainStreakTexture(16, 128);
  const lilyTex = createLilyPadTexture(256);
  const washiTex = createWashiTexture(128);
  disposables.push(dropletTex, petalTex, rainTex, lilyTex, washiTex);

  // ========== 1. 每 9 秒「鹿威し」竹筒装置 ==========
  const shishi = createShishiOdoshi(disposables);
  group.add(shishi.root);
  let shishiTime = 2.4;

  // ========== 2. 18 片带露珠缺口睡莲叶 + 4 朵粉白睡莲花 ==========
  const lilyGeo = createNotchedLilyGeometry();
  const lilyMat = new THREE.MeshStandardMaterial({
    map: lilyTex,
    roughness: 0.46,
    metalness: 0.01,
    side: THREE.DoubleSide,
  });
  disposables.push(lilyGeo, lilyMat);
  const lilyInst = new THREE.InstancedMesh(lilyGeo, lilyMat, LILY_COUNT);
  lilyInst.frustumCulled = false;
  lilyInst.castShadow = true;
  lilyInst.receiveShadow = true;
  lilyInst.renderOrder = 7;
  disposables.push(lilyInst);
  group.add(lilyInst);

  const lilySpecs = [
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
    { x: 3.85, z: 2.42, r: 0.3 },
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

  const lotusHostIndices = [0, 3, 12, 13];
  const lotusBatch = createLotusFlowersBatch(lilyPads, lotusHostIndices, disposables, rng);
  for (const m of lotusBatch.meshes) group.add(m);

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
  dewInst.frustumCulled = false;
  dewInst.renderOrder = 8;
  disposables.push(dewInst);
  group.add(dewInst);

  // ========== 3. 东岸樱花枝与 96 片柔和心形落水漂移樱花瓣 ==========
  const sakura = createSakuraBranch(disposables, petalTex);
  group.add(sakura.group);

  const petalGeo = new THREE.PlaneGeometry(0.056, 0.056);
  const petalMat = new THREE.MeshStandardMaterial({
    map: petalTex,
    color: '#f2c6d0',
    transparent: true,
    opacity: 0.78,
    alphaTest: 0.12,
    roughness: 0.72,
    metalness: 0.0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  disposables.push(petalGeo, petalMat);
  const petalInst = new THREE.InstancedMesh(petalGeo, petalMat, PETAL_COUNT);
  petalInst.frustumCulled = false;
  petalInst.renderOrder = 8;
  disposables.push(petalInst);
  group.add(petalInst);

  const petals = [];
  for (let i = 0; i < PETAL_COUNT; i++) {
    const startFloating = i < 44;
    const ang = rng() * Math.PI * 2;
    const rad = Math.sqrt(rng()) * 0.84;
    const px = startFloating ? Math.cos(ang) * rad * 5.2 : 2.8 + rng() * 2.8;
    const pz = startFloating ? Math.sin(ang) * rad * 3.8 : -1.5 + rng() * 2.4;
    petals.push({
      floating: startFloating,
      x: px,
      y: startFloating ? 0.012 : 0.45 + rng() * 1.65,
      z: pz,
      vx: -0.18 - rng() * 0.14,
      vy: -0.11 - rng() * 0.05,
      vz: 0.06 + rng() * 0.12,
      rx: rng() * Math.PI,
      ry: rng() * Math.PI * 2,
      rz: rng() * Math.PI,
      spin: (rng() - 0.5) * 1.4,
      life: rng() * 18,
      maxLife: 16 + rng() * 14,
      scale: 0.62 + rng() * 0.36,
    });
  }

  // ========== 4. 5 槽截锥和纸水灯循环池（非骰子方块，绑定常驻 5 盏点光源） ==========
  const lanternRaftGeo = new THREE.BoxGeometry(0.28, 0.022, 0.28);
  const lanternRimGeo = new THREE.CylinderGeometry(0.118, 0.112, 0.018, 4);
  lanternRimGeo.rotateY(Math.PI * 0.25);
  // 优雅微张上宽下窄的和纸灯笼截锥罩（四棱柔角灯体）
  const lanternShadeGeo = new THREE.CylinderGeometry(0.106, 0.078, 0.155, 4, 1, false);
  lanternShadeGeo.rotateY(Math.PI * 0.25);
  const lanternCandleGeo = new THREE.SphereGeometry(0.028, 8, 6);
  const lanternWoodMat = new THREE.MeshStandardMaterial({
    color: '#63432c',
    roughness: 0.82,
    metalness: 0.02,
  });
  const lanternFlameMat = new THREE.MeshBasicMaterial({
    color: '#ffdf96',
  });
  disposables.push(
    lanternRaftGeo,
    lanternRimGeo,
    lanternShadeGeo,
    lanternCandleGeo,
    lanternWoodMat,
    lanternFlameMat,
  );

  const activeLanterns = [];
  const warmupObjects = [shishi.pourMesh];
  let lanternBirthSeq = 0;

  for (let i = 0; i < LANTERN_POOL_SIZE; i++) {
    const slotRoot = new THREE.Group();
    slotRoot.visible = false;

    const raftMesh = new THREE.Mesh(lanternRaftGeo, lanternWoodMat);
    raftMesh.position.y = 0.01;
    raftMesh.castShadow = true;
    slotRoot.add(raftMesh);

    const paperMat = new THREE.MeshStandardMaterial({
      map: washiTex,
      color: '#f6ead0',
      emissive: new THREE.Color('#ff9d3b'),
      emissiveIntensity: 1.8,
      roughness: 0.86,
      transparent: true,
      opacity: 0.92,
    });
    disposables.push(paperMat);
    const shadeMesh = new THREE.Mesh(lanternShadeGeo, paperMat);
    shadeMesh.position.y = 0.1;
    shadeMesh.castShadow = true;
    slotRoot.add(shadeMesh);

    // 顶部细木压框与内芯暖焰
    const topRim = new THREE.Mesh(lanternRimGeo, lanternWoodMat);
    topRim.position.y = 0.18;
    slotRoot.add(topRim);

    const candle = new THREE.Mesh(lanternCandleGeo, lanternFlameMat);
    candle.position.y = 0.095;
    slotRoot.add(candle);

    const glowMat = applySafeAdditiveBlending(
      new THREE.SpriteMaterial({
        map: sharedGlowTex,
        color: '#ffa242',
        opacity: 0.0,
      }),
    );
    disposables.push(glowMat);
    const glowSprite = new THREE.Sprite(glowMat);
    glowSprite.position.set(0, 0.11, 0);
    glowSprite.scale.set(0.86, 0.86, 1);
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

  // ========== 5. 鱼食颗粒池 (24)、空心水花粒子池 (48) 与诗意细雨针丝池 (320) ==========
  const foodGeo = new THREE.SphereGeometry(0.038, 10, 8);
  const foodMat = new THREE.MeshStandardMaterial({
    color: '#d49546',
    roughness: 0.68,
    metalness: 0.02,
  });
  disposables.push(foodGeo, foodMat);
  const foodInst = new THREE.InstancedMesh(foodGeo, foodMat, FOOD_POOL_SIZE);
  foodInst.frustumCulled = false;
  foodInst.renderOrder = 8;
  disposables.push(foodInst);
  group.add(foodInst);
  warmupObjects.push(foodInst);

  const foodItems = [];
  for (let i = 0; i < FOOD_POOL_SIZE; i++) {
    foodItems.push({ active: false, x: 0, y: -10, z: 0, vx: 0, vz: 0, life: 0 });
  }

  const splashGeo = new THREE.PlaneGeometry(0.068, 0.068);
  const splashMat = applySafeAdditiveBlending(
    new THREE.MeshBasicMaterial({
      map: dropletTex,
      color: '#d8f2ef',
      opacity: 0.44,
      side: THREE.DoubleSide,
    }),
  );
  disposables.push(splashGeo, splashMat);
  const splashInst = new THREE.InstancedMesh(splashGeo, splashMat, SPLASH_POOL_SIZE);
  splashInst.frustumCulled = false;
  splashInst.renderOrder = 9;
  disposables.push(splashInst);
  group.add(splashInst);
  warmupObjects.push(splashInst);

  const splashes = [];
  for (let i = 0; i < SPLASH_POOL_SIZE; i++) {
    splashes.push({ active: false, x: 0, y: -10, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.5, scale: 1 });
  }

  // 纤细两端渐隐细雨针丝（线宽约 1.2px，长 0.31m，淡蓝灰 #9DB0D0 不透明度 0.38 清晰不僵硬）
  const rainGeo = new THREE.PlaneGeometry(0.0085, 0.31);
  const rainMat = applySafeAdditiveBlending(
    new THREE.MeshBasicMaterial({
      map: rainTex,
      color: '#a8bce0',
      opacity: 0.38,
      side: THREE.DoubleSide,
    }),
  );
  disposables.push(rainGeo, rainMat);
  const rainInst = new THREE.InstancedMesh(rainGeo, rainMat, RAIN_COUNT);
  rainInst.frustumCulled = false;
  rainInst.visible = false;
  rainInst.renderOrder = 11;
  disposables.push(rainInst);
  group.add(rainInst);
  warmupObjects.push(rainInst);

  const rainDrops = [];
  for (let i = 0; i < RAIN_COUNT; i++) {
    rainDrops.push({
      x: (rng() - 0.5) * 14.0,
      y: rng() * 8.5,
      z: (rng() - 0.5) * 10.6,
      speed: 8.8 + rng() * 2.6,
    });
  }
  let rainRippleAccum = 0;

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
      slot.y = 0.015;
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
      spawnSplash(f.x, f.z, 0.72);
      return true;
    }
    return false;
  }

  function spawnSplash(worldX, worldZ, strength = 1.0) {
    const count = Math.round(clamp(8 * strength, 5, 14));
    let created = 0;
    for (let i = 0; i < SPLASH_POOL_SIZE && created < count; i++) {
      const s = splashes[i];
      if (s.active) continue;
      const a = rng() * Math.PI * 2;
      const spd = (0.38 + rng() * 0.72) * strength;
      s.active = true;
      s.x = worldX + (rng() - 0.5) * 0.14;
      s.y = 0.04;
      s.z = worldZ + (rng() - 0.5) * 0.14;
      s.vx = Math.cos(a) * spd;
      s.vy = (1.25 + rng() * 0.95) * strength;
      s.vz = Math.sin(a) * spd;
      s.life = 0;
      s.maxLife = 0.38 + rng() * 0.24;
      s.scale = (0.72 + rng() * 0.72) * clamp(strength, 0.65, 1.45);
      created += 1;
    }
  }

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
      let oldest = activeLanterns[0];
      for (let i = 1; i < LANTERN_POOL_SIZE; i++) {
        if (activeLanterns[i].birthSeq < oldest.birthSeq) oldest = activeLanterns[i];
      }
      chosen = oldest;
    }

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

  function crossedPhase(prevTau, currTau, threshold) {
    if (currTau >= prevTau) {
      return prevTau < threshold && currTau >= threshold;
    }
    return prevTau < threshold || currTau >= threshold;
  }

  function stepFixed(fixedDt, curWeather, rippleField, emitEvent) {
    const prevTau = shishiTime;
    shishiTime = (shishiTime + fixedDt) % SHISHI_PERIOD;

    if (crossedPhase(prevTau, shishiTime, SHISHI_POUR_TIME)) {
      const drop = GARDEN_ANCHORS.shishiPourDrop;
      // 倾水大波纹（半径 0.58m + 饱满水花，构成 Signature Element 核心高潮）
      rippleField.injectDrop(drop.x, drop.z, 0.58, -3.2, 0.92);
      spawnSplash(drop.x, drop.z, 1.45);
      if (emitEvent) emitEvent({ type: 'shishi_pour', offsetSec: 0 });
    }
    if (crossedPhase(prevTau, shishiTime, SHISHI_KNOCK_TIME)) {
      const offsetSec = clamp(SHISHI_KNOCK_TIME - prevTau, 0, fixedDt);
      if (emitEvent) emitEvent({ type: 'shishi_knock', offsetSec });
    }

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
      f.y = 0.015 + waveSample.h * 0.72;
    }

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

    if (curWeather.rainAmount > 0.05) {
      rainRippleAccum += fixedDt * 26.0 * curWeather.rainAmount;
      while (rainRippleAccum >= 1.0) {
        rainRippleAccum -= 1.0;
        const ang = rng() * Math.PI * 2;
        const rad = Math.sqrt(rng()) * 0.94;
        const rx = Math.cos(ang) * rad * 5.6;
        const rz = Math.sin(ang) * rad * 4.2;
        if (pondRho(rx, rz) < 0.94) {
          rippleField.injectDrop(rx, rz, 0.2, -0.78 - rng() * 0.42, 0.44);
        }
      }
    }
  }

  function syncVisuals(renderDt, elapsed, curWeather, rippleField, stageLighting, camera) {
    const dt = clamp(renderDt, 0, 0.05);

    // 窄屏竖构图时将樱花枝自适应微移至右上入画引导视线，宽屏保持东岸中段彻底避让 HUD
    if (camera) {
      if (camera.aspect < 0.72) {
        sakura.group.position.set(3.45, 1.38, -2.55);
      } else {
        sakura.group.position.set(
          GARDEN_ANCHORS.sakuraAnchor.x,
          GARDEN_ANCHORS.sakuraAnchor.y,
          GARDEN_ANCHORS.sakuraAnchor.z,
        );
      }
    }

    shishi.rockerPivot.rotation.x = shishi.evalAngle(shishiTime);
    shishi.pourMesh.visible = shishiTime >= 7.22 && shishiTime <= 7.64;
    shishi.pourStreamUniforms.uTime.value = elapsed;
    shishi.trickle.scale.x = 0.9 + 0.14 * Math.sin(elapsed * 18.0);
    shishi.trickle.scale.z = shishi.trickle.scale.x;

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

    lotusBatch.sync(rippleField, waveSample);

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
        const b = sakura.blossomAnchors[i % sakura.blossomAnchors.length];
        p.floating = false;
        p.x = sakura.group.position.x + b.x + (rng() - 0.5) * 0.55;
        p.y = sakura.group.position.y + b.y + (rng() - 0.5) * 0.25;
        p.z = sakura.group.position.z + b.z + (rng() - 0.5) * 0.55;
        p.life = 0;
      }

      const activeCut = i < Math.round(PETAL_COUNT * clamp(petalRate, 0.14, 1.0));
      const fade = activeCut ? smoothstep(0, 0.8, p.life) * smoothstep(p.maxLife, p.maxLife - 2.2, p.life) : 0;
      const sc = p.scale * fade;
      dummy.position.set(p.x, sc > 0.01 ? p.y : -10, p.z);
      dummy.rotation.set(p.rx, p.ry, p.rz);
      dummy.scale.setScalar(Math.max(0.001, sc));
      dummy.updateMatrix();
      petalInst.setMatrixAt(i, dummy.matrix);
    }
    petalInst.instanceMatrix.needsUpdate = true;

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
      lt.paperMat.opacity = 0.92 * lt.alpha;
      lt.paperMat.emissiveIntensity = lEm * lt.alpha * flick;
      lt.glowMat.opacity = clamp(lEm * 0.24, 0.0, 0.46) * lt.alpha * flick;
      stageLighting.syncLanternLightSlot(i, lt.x, lt.y + 0.16, lt.z, lGain * lt.alpha * flick);
    }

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

    const rainVis = curWeather.rainAmount > 0.03;
    rainInst.visible = rainVis;
    if (rainVis) {
      rainMat.opacity = 0.38 * curWeather.rainAmount;
      const camYaw = camera ? Math.atan2(camera.position.x, camera.position.z) : 0;
      for (let i = 0; i < RAIN_COUNT; i++) {
        const rd = rainDrops[i];
        rd.y -= rd.speed * dt;
        rd.x -= 1.15 * dt;
        if (rd.y < 0.0) {
          rd.y = 7.2 + rng() * 2.4;
          rd.x = (rng() - 0.5) * 14.0 + 1.0;
          rd.z = (rng() - 0.5) * 10.6;
        }
        dummy.position.set(rd.x, rd.y, rd.z);
        dummy.rotation.set(0, camYaw, 0.12);
        dummy.scale.set(1, 0.85 + curWeather.rainAmount * 0.25, 1);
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
