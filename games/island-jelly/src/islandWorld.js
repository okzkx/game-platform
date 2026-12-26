// L2 微缩生态层：四壁三层地质剖面、3 棵二次摆动棕榈树、柔光锥灯塔、木栈桥伞椅、6 腿小螃蟹与 6 条避障霓虹鱼

import * as THREE from 'three';
import { getSeabedHeight, INNER_HALF, isInsideInner, isWaterAtXZ } from './lagoonWater.js';

const BULB_ON_COLOR = new THREE.Color('#ffe5a8');
const BULB_OFF_COLOR = new THREE.Color('#d8cbb6');

// 生成四壁地质层间高亮分界线独立薄片几何，绕开透射衰减清晰标出玄武岩/暖礁石/金沙三层界线
function createStrataSeamStrips(ringPts) {
  const positions = [];
  const indices = [];
  const cols = ringPts.length;
  const bandLevels = [0.68, 1.18];
  const halfThick = 0.022;
  let vOffset = 0;

  for (const level of bandLevels) {
    for (let i = 0; i <= cols; i++) {
      const [x, z] = ringPts[i % cols];
      const wave = Math.sin(x * 1.45 + z * 1.2) * 0.036 + Math.cos(x * 2.4 - z * 1.8) * 0.018;
      const yMid = level - wave;
      // 略微外扩 0.012 贴紧果冻内壁避免与裙边 Z-fighting
      const ox = x * 1.004;
      const oz = z * 1.004;
      positions.push(ox, yMid - halfThick, oz, ox, yMid + halfThick, oz);
    }
    for (let i = 0; i < cols; i++) {
      const a = vOffset + i * 2;
      const b = a + 2;
      const c = a + 1;
      const d = b + 1;
      indices.push(a, b, d, a, d, c);
    }
    vOffset += (cols + 1) * 2;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// 构建封闭四壁剖面地质裙边，清晰区分玄武岩、暖礁石与金沙三层（外缘距果冻外壁仅 0.07）
function createCrossSectionSkirt() {
  const segPerSide = 28;
  const outer = INNER_HALF + 0.06;
  const limit = outer - 0.34;
  const cornerR = 0.34;
  const ringPts = [];

  const totalPts = segPerSide * 4;
  for (let i = 0; i < totalPts; i++) {
    const side = Math.floor(i / segPerSide);
    const t = (i % segPerSide) / segPerSide;
    let x = 0;
    let z = 0;
    if (side === 0) {
      x = THREE.MathUtils.lerp(-outer, outer, t);
      z = outer;
    } else if (side === 1) {
      x = outer;
      z = THREE.MathUtils.lerp(outer, -outer, t);
    } else if (side === 2) {
      x = THREE.MathUtils.lerp(outer, -outer, t);
      z = -outer;
    } else {
      x = -outer;
      z = THREE.MathUtils.lerp(-outer, outer, t);
    }
    const dx = Math.max(0, Math.abs(x) - limit);
    const dz = Math.max(0, Math.abs(z) - limit);
    const dc = Math.hypot(dx, dz);
    if (dc > cornerR) {
      const s = cornerR / dc;
      x = Math.sign(x) * (limit + dx * s);
      z = Math.sign(z) * (limit + dz * s);
    }
    ringPts.push([x, z, getSeabedHeight(x, z)]);
  }

  const rows = 26;
  const cols = ringPts.length;
  const positions = [];
  const colors = [];
  const indices = [];

  // 三层地质带高反差标本色板（底缘柔和收口避免深黑硬边，玄武岩/暖礁石/金沙三段清晰可数）
  const cBasaltLow = new THREE.Color('#475066');
  const cBasaltHigh = new THREE.Color('#55607a');
  const cReefLow = new THREE.Color('#cf6738');
  const cReefHigh = new THREE.Color('#e88a55');
  const cSandLow = new THREE.Color('#ecd08c');
  const cSandHigh = new THREE.Color('#f8dfa2');
  const tmp = new THREE.Color();

  for (let r = 0; r <= rows; r++) {
    const v = r / rows;
    for (let i = 0; i <= cols; i++) {
      const [x, z, topY] = ringPts[i % cols];
      const y = THREE.MathUtils.lerp(0.2, topY, v);
      positions.push(x, y, z);

      const strataWave = Math.sin(x * 1.45 + z * 1.2) * 0.036 + Math.cos(x * 2.4 - z * 1.8) * 0.018;
      const yEff = y + strataWave;
      const bandBasaltTop = 0.68;
      const bandReefTop = 1.18;

      if (yEff < bandBasaltTop) {
        tmp.copy(cBasaltLow).lerp(cBasaltHigh, THREE.MathUtils.clamp((yEff - 0.14) / 0.54, 0, 1));
      } else if (yEff < bandReefTop) {
        tmp.copy(cReefLow).lerp(cReefHigh, THREE.MathUtils.clamp((yEff - bandBasaltTop) / 0.5, 0, 1));
      } else {
        tmp.copy(cSandLow).lerp(cSandHigh, THREE.MathUtils.clamp((yEff - bandReefTop) / 0.85, 0, 1));
      }

      colors.push(tmp.r, tmp.g, tmp.b);
    }
  }

  const stride = cols + 1;
  for (let r = 0; r < rows; r++) {
    for (let i = 0; i < cols; i++) {
      const a = r * stride + i;
      const b = a + 1;
      const c = (r + 1) * stride + i;
      const d = c + 1;
      indices.push(a, b, d, a, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return { skirtGeo: geo, seamGeo: createStrataSeamStrips(ringPts) };
}

// 生成带弯曲弧度的棕榈叶羽片几何（3 棵树共享一份几何体）
function createPalmFrondGeometry() {
  const segLen = 8;
  const segWid = 2;
  const geo = new THREE.PlaneGeometry(0.18, 0.82, segWid, segLen);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const t = (y + 0.41) / 0.82;
    const widthProfile = Math.sin(Math.pow(t, 0.72) * Math.PI) * 1.05;
    const archY = Math.sin(t * Math.PI * 0.78) * 0.14 - t * t * 0.28;
    const vFold = -Math.abs(x) * 0.22;
    pos.setXYZ(i, x * widthProfile, archY + vFold, t * 0.82);
  }
  geo.computeVertexNormals();
  return geo;
}

// 将多份非索引或索引 BufferGeometry 合并为单一静态几何体以大幅压缩 DrawCall（零外部 addons 依赖）
function mergeStaticGeometries(items) {
  let totalVerts = 0;
  const nonIndexed = [];
  for (const { geo, matrix } of items) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (matrix) g.applyMatrix4(matrix);
    if (!g.attributes.normal) g.computeVertexNormals();
    totalVerts += g.attributes.position.count;
    nonIndexed.push(g);
  }
  const posArr = new Float32Array(totalVerts * 3);
  const normArr = new Float32Array(totalVerts * 3);
  let offset = 0;
  for (const g of nonIndexed) {
    posArr.set(g.attributes.position.array, offset);
    normArr.set(g.attributes.normal.array, offset);
    offset += g.attributes.position.array.length;
    g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
  return merged;
}

// 构建一棵分段环纹弯曲棕榈树（合并树干环段压降 DrawCall，含 8 片二次摆动羽叶与 3 颗可摇落椰子）
function buildPalmTree(spec, sharedGeos, mats, jelly, disposables) {
  const root = new THREE.Group();
  const baseY = getSeabedHeight(spec.x, spec.z) - 0.05;
  root.position.set(spec.x, baseY, spec.z);

  const curve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(spec.leanX * 0.45, spec.height * 0.56, spec.leanZ * 0.45),
    new THREE.Vector3(spec.leanX, spec.height, spec.leanZ),
  );

  const segCount = 7;
  const ringGeo = new THREE.CylinderGeometry(0.064, 0.084, (spec.height / segCount) * 1.18, 8);
  const lightParts = [];
  const darkParts = [];
  const up = new THREE.Vector3(0, 1, 0);
  const tmpQuat = new THREE.Quaternion();
  const tmpScale = new THREE.Vector3();

  for (let i = 0; i < segCount; i++) {
    const t0 = i / segCount;
    const t1 = (i + 1) / segCount;
    const mid = curve.getPoint((t0 + t1) * 0.5);
    const tan = curve.getTangent((t0 + t1) * 0.5).normalize();
    const scaleR = THREE.MathUtils.lerp(1.08, 0.62, t0);
    tmpQuat.setFromUnitVectors(up, tan);
    tmpScale.set(scaleR, 1, scaleR);
    const mat4 = new THREE.Matrix4().compose(mid, tmpQuat, tmpScale);
    (i % 2 === 0 ? lightParts : darkParts).push({ geo: ringGeo, matrix: mat4 });
  }
  ringGeo.dispose();

  for (const [parts, mat] of [[lightParts, mats.trunkLight], [darkParts, mats.trunkDark]]) {
    const mergedGeo = mergeStaticGeometries(parts);
    const segMesh = new THREE.Mesh(mergedGeo, mat);
    segMesh.castShadow = true;
    segMesh.receiveShadow = true;
    segMesh.customDepthMaterial = jelly.sharedDepthMaterial;
    root.add(segMesh);
    disposables.push(mergedGeo);
  }

  const topPoint = curve.getPoint(1);
  const crown = new THREE.Group();
  crown.position.copy(topPoint);
  root.add(crown);

  const fronds = [];
  for (let i = 0; i < 8; i++) {
    const yaw = (i / 8) * Math.PI * 2 + spec.yawOffset;
    const pitch = i % 2 === 0 ? -0.12 : 0.14;
    const pivot = new THREE.Group();
    pivot.rotation.set(pitch, yaw, 0);
    const fMesh = new THREE.Mesh(sharedGeos.frondGeo, i % 2 === 0 ? mats.leafBright : mats.leafDeep);
    fMesh.scale.setScalar(spec.frondScale);
    fMesh.castShadow = i % 2 === 0;
    if (fMesh.castShadow) fMesh.customDepthMaterial = jelly.sharedDepthMaterial;
    pivot.add(fMesh);
    crown.add(pivot);
    fronds.push({ pivot, basePitch: pitch, phase: i * 0.85 + spec.yawOffset });
  }

  const coconuts = [];
  for (let i = 0; i < 3; i++) {
    const ang = (i / 3) * Math.PI * 2 + 0.5;
    const mesh = new THREE.Mesh(sharedGeos.cocoGeo, mats.coconut);
    mesh.position.set(Math.cos(ang) * 0.11, -0.06, Math.sin(ang) * 0.11);
    crown.add(mesh);
    coconuts.push({ mesh, attached: true, respawnTimer: 0 });
  }

  return {
    root,
    crown,
    fronds,
    coconuts,
    baseWorldPos: new THREE.Vector3(spec.x + spec.leanX, baseY + spec.height, spec.z + spec.leanZ),
    lagX: 0,
    lagZ: 0,
    lagVx: 0,
    lagVz: 0,
    shakeTimer: 0,
  };
}

// 构建红白条纹微缩灯塔与柔光渐变 ShaderMaterial 旋转体积暖光束
function buildLighthouse(mats, jelly, disposables) {
  const x = -1.82;
  const z = -1.78;
  const baseY = getSeabedHeight(x, z) - 0.04;
  const root = new THREE.Group();
  root.position.set(x, baseY, z);

  const plinthGeo = new THREE.CylinderGeometry(0.38, 0.44, 0.18, 8);
  const plinth = new THREE.Mesh(plinthGeo, mats.stone);
  plinth.position.y = 0.09;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  plinth.customDepthMaterial = jelly.sharedDepthMaterial;
  root.add(plinth);
  disposables.push(plinthGeo);

  const bandH = 0.22;
  const whiteBandParts = [];
  const redBandParts = [];
  const bandTemps = [];
  for (let i = 0; i < 5; i++) {
    const rB = THREE.MathUtils.lerp(0.34, 0.22, i / 5);
    const rT = THREE.MathUtils.lerp(0.34, 0.22, (i + 1) / 5);
    const g = new THREE.CylinderGeometry(rT, rB, bandH + 0.005, 16);
    bandTemps.push(g);
    const mat4 = new THREE.Matrix4().makeTranslation(0, 0.18 + (i + 0.5) * bandH, 0);
    (i % 2 === 0 ? whiteBandParts : redBandParts).push({ geo: g, matrix: mat4 });
  }
  const deckY = 0.18 + 5 * bandH;
  const capTemp = new THREE.ConeGeometry(0.27, 0.26, 16);
  bandTemps.push(capTemp);
  redBandParts.push({ geo: capTemp, matrix: new THREE.Matrix4().makeTranslation(0, deckY + 0.46, 0) });

  const whiteTowerGeo = mergeStaticGeometries(whiteBandParts);
  const redTowerGeo = mergeStaticGeometries(redBandParts);
  for (const g of bandTemps) g.dispose();

  const whiteTower = new THREE.Mesh(whiteTowerGeo, mats.towerWhite);
  whiteTower.castShadow = true;
  whiteTower.receiveShadow = true;
  whiteTower.customDepthMaterial = jelly.sharedDepthMaterial;
  root.add(whiteTower);

  const redTower = new THREE.Mesh(redTowerGeo, mats.towerRed);
  redTower.castShadow = true;
  redTower.receiveShadow = true;
  redTower.customDepthMaterial = jelly.sharedDepthMaterial;
  root.add(redTower);
  disposables.push(whiteTowerGeo, redTowerGeo);

  const deckTemp = new THREE.CylinderGeometry(0.34, 0.31, 0.06, 16);
  const railTemp = new THREE.TorusGeometry(0.31, 0.014, 6, 20);
  railTemp.rotateX(Math.PI / 2);
  const metalGeo = mergeStaticGeometries([
    { geo: deckTemp, matrix: new THREE.Matrix4().makeTranslation(0, deckY + 0.03, 0) },
    { geo: railTemp, matrix: new THREE.Matrix4().makeTranslation(0, deckY + 0.13, 0) },
  ]);
  deckTemp.dispose();
  railTemp.dispose();
  const metalMesh = new THREE.Mesh(metalGeo, mats.darkMetal);
  root.add(metalMesh);
  disposables.push(metalGeo);

  // 灯室玻璃采用轻透明材质，避免与果冻外壳嵌套透射
  const glassGeo = new THREE.CylinderGeometry(0.2, 0.21, 0.28, 16);
  const glassMat = new THREE.MeshStandardMaterial({
    color: '#fff6de',
    roughness: 0.12,
    metalness: 0.05,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });
  jelly.applyDeform(glassMat, { cacheKey: 'gp-lighthouse-glass-v1' });
  const glass = new THREE.Mesh(glassGeo, glassMat);
  glass.position.y = deckY + 0.2;
  glass.renderOrder = 22;
  root.add(glass);
  disposables.push(glassGeo, glassMat);

  const bulbGeo = new THREE.SphereGeometry(0.105, 12, 10);
  const bulbMat = new THREE.MeshBasicMaterial({ color: '#ffdf9a' });
  jelly.applyDeform(bulbMat, { cacheKey: 'gp-lighthouse-bulb-v1', skipNormal: true });
  const bulb = new THREE.Mesh(bulbGeo, bulbMat);
  bulb.position.y = deckY + 0.2;
  root.add(bulb);
  disposables.push(bulbGeo, bulbMat);

  const finialGeo = new THREE.SphereGeometry(0.036, 8, 8);
  const finial = new THREE.Mesh(finialGeo, mats.brass);
  finial.position.y = deckY + 0.6;
  root.add(finial);
  disposables.push(finialGeo);

  // 旋转暖金体积光束：初始面向前方开阔泻湖水面，俯射落点配高辨识暖金光斑与同轴暖光点光源
  const beamPivot = new THREE.Group();
  beamPivot.position.y = deckY + 0.2;
  beamPivot.rotation.y = -2.75;
  root.add(beamPivot);

  const coneGeo = new THREE.ConeGeometry(0.76, 3.85, 32, 1, true);
  coneGeo.translate(0, -1.925, 0);
  coneGeo.rotateX(Math.PI / 2);

  const beamUniforms = {
    uColor: { value: new THREE.Color('#ffd082') },
    uOpacity: { value: 0.48 },
  };
  const beamMat = new THREE.ShaderMaterial({
    uniforms: beamUniforms,
    vertexShader: `
      #include <common>
      varying vec2 vBeamUv;
      varying vec3 vBeamNormal;
      varying vec3 vBeamViewDir;
      void main() {
        vBeamUv = uv;
        vec3 transformed = position;
        #include <project_vertex>
        vBeamNormal = normalize( normalMatrix * normal );
        vBeamViewDir = normalize( -mvPosition.xyz );
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vBeamUv;
      varying vec3 vBeamNormal;
      varying vec3 vBeamViewDir;
      void main() {
        float distFromTip = 1.0 - vBeamUv.y;
        float axialFade = pow( clamp( 1.0 - distFromTip, 0.0, 1.0 ), 1.25 ) * smoothstep( 0.0, 0.06, distFromTip );
        float edgeSoft = pow( abs( dot( normalize( vBeamNormal ), normalize( vBeamViewDir ) ) ), 0.65 );
        float alpha = axialFade * edgeSoft * uOpacity;
        gl_FragColor = vec4( uColor, alpha );
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  jelly.applyDeform(beamMat, { cacheKey: 'gp-lighthouse-beam-shader-v4', skipNormal: true });

  const beamMesh = new THREE.Mesh(coneGeo, beamMat);
  // 开口锥朝向 -Z，绕 +X 负向旋转 0.44 rad 使暖金光柱清晰俯射落于开阔泻湖水面
  beamMesh.rotation.x = -0.44;
  beamMesh.renderOrder = 28;
  beamPivot.add(beamMesh);
  disposables.push(coneGeo, beamMat);

  // 光束扫过海面的宽幅暖金落点光斑，成为夜景视觉中心
  const spotCanvas = document.createElement('canvas');
  spotCanvas.width = 128;
  spotCanvas.height = 128;
  const sCtx = spotCanvas.getContext('2d');
  const sGrad = sCtx.createRadialGradient(64, 64, 4, 64, 64, 62);
  sGrad.addColorStop(0.0, 'rgba(255, 232, 168, 0.96)');
  sGrad.addColorStop(0.45, 'rgba(255, 198, 108, 0.55)');
  sGrad.addColorStop(0.78, 'rgba(255, 175, 80, 0.16)');
  sGrad.addColorStop(1.0, 'rgba(255, 165, 70, 0.0)');
  sCtx.fillStyle = sGrad;
  sCtx.fillRect(0, 0, 128, 128);
  const spotTex = new THREE.CanvasTexture(spotCanvas);
  spotTex.colorSpace = THREE.SRGBColorSpace;
  const spotGeo = new THREE.PlaneGeometry(2.45, 2.45);
  spotGeo.rotateX(-Math.PI / 2);
  const spotMat = new THREE.MeshBasicMaterial({
    map: spotTex,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  jelly.applyDeform(spotMat, { cacheKey: 'gp-lighthouse-spot-v2', skipNormal: true });
  const spotMesh = new THREE.Mesh(spotGeo, spotMat);
  spotMesh.position.set(0, -1.52, -3.28);
  spotMesh.renderOrder = 27;
  beamPivot.add(spotMesh);
  disposables.push(spotTex, spotGeo, spotMat);

  // 同轴夜间暖光点光源：紧贴光束射出方向照亮沙滩与落点水面，确保空间方向完全一致
  const pointLight = new THREE.PointLight('#ffb854', 4.6, 7.2, 1.3);
  pointLight.position.set(0, -0.55, -1.65);
  beamPivot.add(pointLight);

  return {
    root,
    beamPivot,
    beamMesh,
    spotMesh,
    spotMat,
    beamUniforms,
    bulbMat,
    pointLight,
    baseWorldPos: new THREE.Vector3(x, baseY + 0.85, z),
  };
}

// 构建 6 腿双钳柄眼潮汐小螃蟹（采用 A/B 交替三足步态）
function buildCrab(mats, jelly, disposables) {
  const root = new THREE.Group();

  const shellGeo = new THREE.SphereGeometry(0.115, 14, 10);
  shellGeo.scale(1.22, 0.56, 0.92);
  const shell = new THREE.Mesh(shellGeo, mats.crabShell);
  shell.position.y = 0.075;
  shell.castShadow = true;
  shell.customDepthMaterial = jelly.sharedDepthMaterial;
  root.add(shell);
  disposables.push(shellGeo);

  const bellyGeo = new THREE.SphereGeometry(0.095, 10, 8);
  bellyGeo.scale(1.12, 0.36, 0.82);
  const belly = new THREE.Mesh(bellyGeo, mats.crabBelly);
  belly.position.y = 0.048;
  root.add(belly);
  disposables.push(bellyGeo);

  const stalkGeo = new THREE.CylinderGeometry(0.01, 0.012, 0.055, 6);
  const eyeGeo = new THREE.SphereGeometry(0.02, 8, 8);
  disposables.push(stalkGeo, eyeGeo);
  for (const sx of [-0.046, 0.046]) {
    const stalk = new THREE.Mesh(stalkGeo, mats.crabShell);
    stalk.position.set(sx, 0.13, 0.068);
    root.add(stalk);
    const pupil = new THREE.Mesh(eyeGeo, mats.crabEye);
    pupil.position.set(sx, 0.16, 0.076);
    root.add(pupil);
  }

  const clawGeo = new THREE.SphereGeometry(0.046, 10, 8);
  clawGeo.scale(1.2, 0.82, 0.88);
  const armGeo = new THREE.CylinderGeometry(0.012, 0.014, 0.08, 6);
  disposables.push(clawGeo, armGeo);

  const claws = [];
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.11, 0.08, 0.06);
    const arm = new THREE.Mesh(armGeo, mats.crabBelly);
    arm.rotation.z = side * -0.7;
    arm.position.set(side * 0.03, 0.02, 0.03);
    pivot.add(arm);
    const pincer = new THREE.Mesh(clawGeo, mats.crabShell);
    pincer.position.set(side * 0.065, 0.045, 0.068);
    pincer.castShadow = true;
    pincer.customDepthMaterial = jelly.sharedDepthMaterial;
    pivot.add(pincer);
    root.add(pivot);
    claws.push(pivot);
  }

  // 6 条细腿按 A/B 交替三足步态合并为 2 份静态网格，压缩 DrawCall
  const legTemp = new THREE.CylinderGeometry(0.008, 0.006, 0.11, 5);
  const partsA = [];
  const partsB = [];
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const zOff = (i - 1) * 0.052;
      const m4 = new THREE.Matrix4().compose(
        new THREE.Vector3(side * 0.145, 0.04, zOff),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, side * 0.72)),
        new THREE.Vector3(1, 1, 1),
      );
      const useA = (i + (side > 0 ? 1 : 0)) % 2 === 0;
      (useA ? partsA : partsB).push({ geo: legTemp, matrix: m4 });
    }
  }
  legTemp.dispose();
  const legsAGeo = mergeStaticGeometries(partsA);
  const legsBGeo = mergeStaticGeometries(partsB);
  const legsA = new THREE.Mesh(legsAGeo, mats.crabBelly);
  const legsB = new THREE.Mesh(legsBGeo, mats.crabBelly);
  root.add(legsA, legsB);
  disposables.push(legsAGeo, legsBGeo);

  const puffGeo = new THREE.SphereGeometry(0.022, 8, 6);
  const puffMat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0.75,
    depthWrite: false,
  });
  jelly.applyDeform(puffMat, { cacheKey: 'gp-crab-bubble-v1', skipNormal: true });
  const puff = new THREE.Mesh(puffGeo, puffMat);
  puff.visible = false;
  puff.renderOrder = 25;
  root.add(puff);
  disposables.push(puffGeo, puffMat);

  return { root, claws, legsA, legsB, puff };
}

// 构建 6 条大号高饱和热带霓虹小鱼（transparent 队列排在果冻透射之后，不被冻体染成泥褐或黑影）
function buildNeonFish(colorHex, matsBase, jelly, disposables) {
  const root = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.94,
    depthWrite: false,
    toneMapped: false,
  });
  jelly.applyDeform(mat, { cacheKey: `gp-neon-fish-v5-${colorHex}`, skipNormal: true });
  disposables.push(mat);

  const finMat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    toneMapped: false,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  });
  jelly.applyDeform(finMat, { cacheKey: `gp-neon-fish-fin-v5-${colorHex}`, skipNormal: true });
  disposables.push(finMat);

  const body = new THREE.Mesh(matsBase.fishBodyGeo, mat);
  body.scale.set(1.45, 2.05, 4.1);
  body.renderOrder = 24;
  root.add(body);

  const dorsal = new THREE.Mesh(matsBase.fishTailGeo, finMat);
  dorsal.scale.set(0.7, 1.5, 1.6);
  dorsal.position.set(0, 0.11, -0.02);
  dorsal.renderOrder = 24;
  root.add(dorsal);

  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0, -0.22);
  const tail = new THREE.Mesh(matsBase.fishTailGeo, mat);
  tail.scale.setScalar(2.45);
  tail.position.set(0, 0, -0.08);
  tail.renderOrder = 24;
  tailPivot.add(tail);
  root.add(tailPivot);

  return { root, tailPivot, mat };
}

// 创建岛屿全部微缩生态资产与动画/彩蛋逻辑
export function createIslandWorld(scene, jelly, lagoon) {
  const disposables = [];
  const worldGroup = new THREE.Group();
  worldGroup.name = 'island-world';
  scene.add(worldGroup);

  const strataUniforms = {
    uStrataEmissive: { value: 0.16 },
  };
  const strataMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.0,
  });
  jelly.applyDeform(strataMat, {
    cacheKey: 'gp-strata-emissive-v2',
    extraUniforms: strataUniforms,
    fragCommon: `uniform float uStrataEmissive;`,
    fragBeforeEmissive: `totalEmissiveRadiance += diffuseColor.rgb * uStrataEmissive;`,
  });
  disposables.push(strataMat);

  const makeStdMat = (opts, cacheKey) => {
    const m = new THREE.MeshStandardMaterial(opts);
    jelly.applyDeform(m, { cacheKey });
    disposables.push(m);
    return m;
  };

  const mats = {
    strata: strataMat,
    basalt: makeStdMat({ color: '#424756', roughness: 0.9, metalness: 0.0 }, 'gp-basalt-v1'),
    reef: makeStdMat({ color: '#c47b52', roughness: 0.86, metalness: 0.0 }, 'gp-reef-v1'),
    reefAlt: makeStdMat({ color: '#a86240', roughness: 0.88, metalness: 0.0 }, 'gp-reef-alt-v1'),
    trunkLight: makeStdMat({ color: '#a8733d', roughness: 0.82 }, 'gp-palm-trunk-a-v1'),
    trunkDark: makeStdMat({ color: '#865327', roughness: 0.86 }, 'gp-palm-trunk-b-v1'),
    leafBright: makeStdMat({ color: '#4bc068', roughness: 0.62, side: THREE.DoubleSide }, 'gp-palm-leaf-a-v1'),
    leafDeep: makeStdMat({ color: '#2f8f4e', roughness: 0.66, side: THREE.DoubleSide }, 'gp-palm-leaf-b-v1'),
    coconut: makeStdMat({ color: '#7a4b2a', roughness: 0.72 }, 'gp-coconut-v1'),
    stone: makeStdMat({ color: '#8e7d6c', roughness: 0.88 }, 'gp-lh-stone-v1'),
    towerWhite: makeStdMat({ color: '#fbf6ee', roughness: 0.42 }, 'gp-lh-white-v1'),
    towerRed: makeStdMat({ color: '#e8463c', roughness: 0.42 }, 'gp-lh-red-v1'),
    darkMetal: makeStdMat({ color: '#5c6676', roughness: 0.46, metalness: 0.22 }, 'gp-lh-metal-v1'),
    brass: makeStdMat({ color: '#e3b859', roughness: 0.3, metalness: 0.5 }, 'gp-lh-brass-v1'),
    oak: makeStdMat({ color: '#c69056', roughness: 0.78 }, 'gp-pier-oak-v1'),
    oakDark: makeStdMat({ color: '#8d5f36', roughness: 0.84 }, 'gp-pier-piling-v1'),
    umbAccent: makeStdMat({ color: '#ff6f61', roughness: 0.58, side: THREE.DoubleSide }, 'gp-umb-accent-v1'),
    umbWhite: makeStdMat({ color: '#fff9ee', roughness: 0.62, side: THREE.DoubleSide }, 'gp-umb-white-v1'),
    crabShell: makeStdMat({ color: '#ff5a3c', roughness: 0.34 }, 'gp-crab-shell-v1'),
    crabBelly: makeStdMat({ color: '#ff9a4a', roughness: 0.46 }, 'gp-crab-belly-v1'),
    crabEye: makeStdMat({ color: '#1d1d24', roughness: 0.2 }, 'gp-crab-eye-v1'),
    pebble: makeStdMat({ color: '#ffffff', roughness: 0.48 }, 'gp-pebble-inst-v1'),
    seagrass: makeStdMat({ color: '#47b46a', roughness: 0.68, side: THREE.DoubleSide }, 'gp-seagrass-inst-v1'),
    coral: makeStdMat({ color: '#ffffff', roughness: 0.48 }, 'gp-coral-inst-v1'),
    shell: makeStdMat({ color: '#fff0dc', roughness: 0.42 }, 'gp-shell-inst-v1'),
  };

  // 1. 剖面地质四壁（贴紧果冻内壁仅 0.07）、独立高亮层间线与暖灰底封板
  const { skirtGeo, seamGeo } = createCrossSectionSkirt();
  const skirtMesh = new THREE.Mesh(skirtGeo, mats.strata);
  skirtMesh.castShadow = true;
  skirtMesh.receiveShadow = true;
  skirtMesh.customDepthMaterial = jelly.sharedDepthMaterial;
  worldGroup.add(skirtMesh);
  disposables.push(skirtGeo);

  const seamMat = new THREE.MeshBasicMaterial({
    color: '#fff8e6',
    transparent: true,
    opacity: 0.72,
    toneMapped: false,
    depthWrite: false,
  });
  jelly.applyDeform(seamMat, { cacheKey: 'gp-strata-seam-v1', skipNormal: true });
  const seamMesh = new THREE.Mesh(seamGeo, seamMat);
  seamMesh.renderOrder = 21;
  worldGroup.add(seamMesh);
  disposables.push(seamGeo, seamMat);

  const bottomGeo = new THREE.PlaneGeometry(INNER_HALF * 1.72, INNER_HALF * 1.72);
  bottomGeo.rotateX(Math.PI / 2);
  const bottomMesh = new THREE.Mesh(bottomGeo, mats.basalt);
  bottomMesh.position.y = 0.14;
  worldGroup.add(bottomMesh);
  disposables.push(bottomGeo);

  // 2. 层叠暖色礁石簇（按双材质合并为 2 个静态网格大幅压降 DrawCall）
  const rockTemp = new THREE.DodecahedronGeometry(0.24, 0);
  const rockPlacements = [
    [-2.18, -1.95, 1.35, 0.72, 1.1],
    [-1.42, -2.18, 1.15, 0.62, 1.0],
    [-2.24, -1.25, 0.95, 0.55, 0.92],
    [-1.38, -1.35, 0.82, 0.48, 0.85],
    [0.92, -1.78, 1.1, 0.6, 0.95],
    [-0.95, 0.22, 0.75, 0.42, 0.68],
    [1.18, -0.45, 0.72, 0.44, 0.74],
    [-2.05, 0.38, 0.85, 0.46, 0.8],
    [1.75, 0.65, 0.78, 0.42, 0.76],
    [-0.45, 1.85, 0.74, 0.38, 0.68],
  ];
  const rockPartsA = [];
  const rockPartsB = [];
  rockPlacements.forEach(([rx, rz, sx, sy, sz], idx) => {
    const m4 = new THREE.Matrix4().compose(
      new THREE.Vector3(rx, getSeabedHeight(rx, rz) - 0.04, rz),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(idx * 0.4, idx * 1.1, idx * 0.2)),
      new THREE.Vector3(sx, sy, sz),
    );
    (idx % 2 === 0 ? rockPartsA : rockPartsB).push({ geo: rockTemp, matrix: m4 });
  });
  rockTemp.dispose();
  for (const [parts, mat] of [[rockPartsA, mats.reef], [rockPartsB, mats.reefAlt]]) {
    const rg = mergeStaticGeometries(parts);
    const rm = new THREE.Mesh(rg, mat);
    rm.receiveShadow = true;
    worldGroup.add(rm);
    disposables.push(rg);
  }

  // 3. 海底彩色卵石（48 颗 InstancedMesh）
  const pebbleGeo = new THREE.IcosahedronGeometry(0.068, 1);
  disposables.push(pebbleGeo);
  const PEBBLE_COUNT = 48;
  const pebbleInst = new THREE.InstancedMesh(pebbleGeo, mats.pebble, PEBBLE_COUNT);
  disposables.push(pebbleInst);
  const pebblePalette = ['#ff8fa3', '#7fd6ff', '#ffd36b', '#b49cff', '#f6e7d4', '#8de4af'];
  const dummy = new THREE.Object3D();
  const tmpCol = new THREE.Color();
  let pIdx = 0;
  for (let attempt = 0; attempt < 240 && pIdx < PEBBLE_COUNT; attempt++) {
    const s = Math.sin(attempt * 12.9898) * 43758.5453;
    const r1 = s - Math.floor(s);
    const s2 = Math.sin((attempt + 17) * 78.233) * 24634.6345;
    const r2 = s2 - Math.floor(s2);
    const px = THREE.MathUtils.lerp(-2.55, 2.55, r1);
    const pz = THREE.MathUtils.lerp(-2.55, 2.55, r2);
    const bedY = getSeabedHeight(px, pz);
    if (!isInsideInner(px, pz, 0.14) || bedY > 2.02) continue;
    const sc = 0.78 + ((pIdx * 37) % 10) * 0.08;
    dummy.position.set(px, bedY + 0.02, pz);
    dummy.rotation.set(r1 * 2, r2 * 6, r1);
    dummy.scale.set(sc * 1.2, sc * 0.56, sc);
    dummy.updateMatrix();
    pebbleInst.setMatrixAt(pIdx, dummy.matrix);
    tmpCol.set(pebblePalette[pIdx % pebblePalette.length]);
    pebbleInst.setColorAt(pIdx, tmpCol);
    pIdx++;
  }
  pebbleInst.count = pIdx;
  pebbleInst.instanceMatrix.needsUpdate = true;
  if (pebbleInst.instanceColor) pebbleInst.instanceColor.needsUpdate = true;
  worldGroup.add(pebbleInst);

  // 4. 水下摇曳海草（36 株 InstancedMesh）
  const grassGeo = new THREE.PlaneGeometry(0.055, 0.36, 1, 4);
  grassGeo.translate(0, 0.18, 0);
  disposables.push(grassGeo);
  const GRASS_COUNT = 36;
  const grassInst = new THREE.InstancedMesh(grassGeo, mats.seagrass, GRASS_COUNT);
  disposables.push(grassInst);
  const grassData = [];
  for (let attempt = 0; attempt < 260 && grassData.length < GRASS_COUNT; attempt++) {
    const r1 = Math.abs(Math.sin(attempt * 31.7 + 1.1));
    const r2 = Math.abs(Math.cos(attempt * 19.3 + 2.4));
    const gx = THREE.MathUtils.lerp(-2.45, 2.45, r1);
    const gz = THREE.MathUtils.lerp(-2.45, 2.45, r2);
    const bedY = getSeabedHeight(gx, gz);
    if (!isInsideInner(gx, gz, 0.2) || bedY > 1.82) continue;
    grassData.push({
      x: gx,
      y: bedY - 0.02,
      z: gz,
      yaw: r1 * Math.PI * 2,
      scaleY: 0.72 + r2 * 0.55,
      phase: attempt * 0.7,
    });
  }
  grassInst.count = grassData.length;
  worldGroup.add(grassInst);

  // 5. 海底珊瑚簇（7 组）与贝壳（12 枚）
  const coralGeo = new THREE.ConeGeometry(0.06, 0.24, 6);
  coralGeo.translate(0, 0.12, 0);
  disposables.push(coralGeo);
  const coralSpots = [
    [-1.4, 1.35], [-0.4, 2.05], [1.45, 1.75], [2.15, 0.55], [2.05, -0.95], [1.65, -1.85], [-2.05, 0.95],
  ];
  const coralPalette = ['#ff7383', '#ff9b6a', '#e882cc'];
  const coralInst = new THREE.InstancedMesh(coralGeo, mats.coral, coralSpots.length * 4);
  disposables.push(coralInst);
  let ci = 0;
  coralSpots.forEach(([cx, cz], sIdx) => {
    const cy = getSeabedHeight(cx, cz);
    for (let b = 0; b < 4; b++) {
      const ang = (b / 4) * Math.PI * 2 + sIdx;
      dummy.position.set(cx + Math.cos(ang) * 0.05, cy - 0.02, cz + Math.sin(ang) * 0.05);
      dummy.rotation.set(Math.sin(ang) * 0.38, ang, Math.cos(ang) * 0.38);
      dummy.scale.setScalar(0.8 + (b % 3) * 0.22);
      dummy.updateMatrix();
      coralInst.setMatrixAt(ci, dummy.matrix);
      tmpCol.set(coralPalette[sIdx % coralPalette.length]);
      coralInst.setColorAt(ci, tmpCol);
      ci++;
    }
  });
  coralInst.instanceMatrix.needsUpdate = true;
  if (coralInst.instanceColor) coralInst.instanceColor.needsUpdate = true;
  worldGroup.add(coralInst);

  const shellGeo = new THREE.SphereGeometry(0.046, 8, 6);
  shellGeo.scale(1.25, 0.42, 1.0);
  disposables.push(shellGeo);
  const shellSpots = [
    [-0.9, 0.55], [-0.2, 0.85], [0.85, 0.6], [1.35, -0.15], [1.48, -1.1],
    [-1.8, 0.72], [0.15, 1.65], [1.1, 1.45], [-1.15, -0.05], [0.45, -0.65],
    [1.82, 1.22], [-1.62, 1.72],
  ];
  const shellInst = new THREE.InstancedMesh(shellGeo, mats.shell, shellSpots.length);
  disposables.push(shellInst);
  shellSpots.forEach(([sx, sz], i) => {
    dummy.position.set(sx, getSeabedHeight(sx, sz) + 0.015, sz);
    dummy.rotation.set(0.12, i * 1.1, 0);
    dummy.scale.setScalar(0.85 + (i % 3) * 0.16);
    dummy.updateMatrix();
    shellInst.setMatrixAt(i, dummy.matrix);
  });
  shellInst.instanceMatrix.needsUpdate = true;
  worldGroup.add(shellInst);

  // 6. 3 棵弧形棕榈树（共享羽叶与椰子几何，支持二次延迟摆动与可摇落椰子）
  const sharedPalmGeos = {
    frondGeo: createPalmFrondGeometry(),
    cocoGeo: new THREE.SphereGeometry(0.078, 10, 8),
  };
  disposables.push(sharedPalmGeos.frondGeo, sharedPalmGeos.cocoGeo);

  const palmSpecs = [
    { x: -0.68, z: -0.82, height: 1.56, leanX: 0.28, leanZ: 0.24, yawOffset: 0.2, frondScale: 1.05 },
    { x: 0.36, z: -1.55, height: 1.36, leanX: 0.24, leanZ: -0.1, yawOffset: 1.1, frondScale: 0.94 },
    { x: -1.55, z: -0.45, height: 1.18, leanX: -0.18, leanZ: 0.26, yawOffset: 2.0, frondScale: 0.86 },
  ];
  const palms = palmSpecs.map((spec) => {
    const p = buildPalmTree(spec, sharedPalmGeos, mats, jelly, disposables);
    worldGroup.add(p.root);
    return p;
  });

  // 7. 红白条纹微缩灯塔与旋转体积光束
  const lighthouse = buildLighthouse(mats, jelly, disposables);
  worldGroup.add(lighthouse.root);
  let lighthouseManual = null;
  let lighthouseAuto = false;

  function isLighthouseOn() {
    return lighthouseManual !== null ? lighthouseManual : lighthouseAuto;
  }

  // 8. 迷你木质小栈桥、遮阳伞与沙滩椅（静态木件与伞面按材质合批为 4 个网格）
  const pierGroup = new THREE.Group();
  const plankTemp = new THREE.BoxGeometry(0.48, 0.045, 0.165);
  const railSideTemp = new THREE.BoxGeometry(0.04, 0.05, 1.96);
  const pilingTemp = new THREE.CylinderGeometry(0.036, 0.04, 1.25, 8);

  const pierX = 0.32;
  const pierY = 2.41;
  const oakParts = [];
  for (let i = 0; i < 10; i++) {
    oakParts.push({ geo: plankTemp, matrix: new THREE.Matrix4().makeTranslation(pierX, pierY, -0.44 + i * 0.195) });
  }
  const darkWoodParts = [];
  for (const sx of [-0.21, 0.21]) {
    darkWoodParts.push({ geo: railSideTemp, matrix: new THREE.Matrix4().makeTranslation(pierX + sx, pierY - 0.032, 0.44) });
  }
  for (const pz of [-0.15, 0.54, 1.24]) {
    for (const sx of [-0.19, 0.19]) {
      darkWoodParts.push({ geo: pilingTemp, matrix: new THREE.Matrix4().makeTranslation(pierX + sx, pierY - 0.54, pz) });
    }
  }
  plankTemp.dispose();
  railSideTemp.dispose();
  pilingTemp.dispose();

  const pierPlanksGeo = mergeStaticGeometries(oakParts);
  const pierPlanksMesh = new THREE.Mesh(pierPlanksGeo, mats.oak);
  pierPlanksMesh.castShadow = true;
  pierPlanksMesh.receiveShadow = true;
  pierPlanksMesh.customDepthMaterial = jelly.sharedDepthMaterial;
  pierGroup.add(pierPlanksMesh);

  const pierBaseGeo = mergeStaticGeometries(darkWoodParts);
  const pierBaseMesh = new THREE.Mesh(pierBaseGeo, mats.oakDark);
  pierGroup.add(pierBaseMesh);
  disposables.push(pierPlanksGeo, pierBaseGeo);
  worldGroup.add(pierGroup);

  const umbGroup = new THREE.Group();
  const umbX = 0.72;
  const umbZ = -0.82;
  umbGroup.position.set(umbX, getSeabedHeight(umbX, umbZ) - 0.02, umbZ);
  umbGroup.rotation.z = -0.1;
  const poleGeo = new THREE.CylinderGeometry(0.016, 0.018, 0.78, 8);
  const pole = new THREE.Mesh(poleGeo, mats.oak);
  pole.position.y = 0.39;
  umbGroup.add(pole);
  disposables.push(poleGeo);

  const umbAccentParts = [];
  const umbWhiteParts = [];
  const umbTemps = [];
  const topTrans = new THREE.Matrix4().makeTranslation(0, 0.74, 0);
  for (let i = 0; i < 8; i++) {
    const segGeo = new THREE.ConeGeometry(0.38, 0.15, 2, 1, true, (i / 8) * Math.PI * 2, (Math.PI * 2) / 8);
    umbTemps.push(segGeo);
    (i % 2 === 0 ? umbAccentParts : umbWhiteParts).push({ geo: segGeo, matrix: topTrans });
  }
  const umbAccentGeo = mergeStaticGeometries(umbAccentParts);
  const umbWhiteGeo = mergeStaticGeometries(umbWhiteParts);
  for (const g of umbTemps) g.dispose();

  const umbAccentMesh = new THREE.Mesh(umbAccentGeo, mats.umbAccent);
  umbAccentMesh.castShadow = true;
  umbAccentMesh.customDepthMaterial = jelly.sharedDepthMaterial;
  const umbWhiteMesh = new THREE.Mesh(umbWhiteGeo, mats.umbWhite);
  umbGroup.add(umbAccentMesh, umbWhiteMesh);
  disposables.push(umbAccentGeo, umbWhiteGeo);
  worldGroup.add(umbGroup);

  const chairGroup = new THREE.Group();
  const chairX = 0.52;
  const chairZ = -0.5;
  chairGroup.position.set(chairX, getSeabedHeight(chairX, chairZ) + 0.02, chairZ);
  chairGroup.rotation.y = 0.35;
  const seatGeo = new THREE.BoxGeometry(0.22, 0.028, 0.42);
  const seat = new THREE.Mesh(seatGeo, mats.oak);
  seat.castShadow = true;
  seat.customDepthMaterial = jelly.sharedDepthMaterial;
  chairGroup.add(seat);
  const backGeo = new THREE.BoxGeometry(0.21, 0.026, 0.22);
  const back = new THREE.Mesh(backGeo, mats.umbAccent);
  back.position.set(0, 0.08, -0.18);
  back.rotation.x = 0.78;
  chairGroup.add(back);
  worldGroup.add(chairGroup);
  disposables.push(seatGeo, backGeo);

  // 9. 潮汐小螃蟹与状态机
  const crab = buildCrab(mats, jelly, disposables);
  crab.root.scale.setScalar(1.28);
  worldGroup.add(crab.root);
  const crabState = {
    mode: 'idle',
    angle: 1.48,
    targetAngle: 1.48,
    hopY: 0,
    hopVel: 0,
    timer: 0,
    bubbleTimer: 1.8,
    bubbleAge: -1,
    worldPos: new THREE.Vector3(),
  };

  function getCrabBeachXZ(angle) {
    const x = -0.62 + Math.cos(angle) * 0.88;
    const z = -0.68 + Math.sin(angle) * 0.68;
    return [x, z];
  }

  function updateCrabTransform(time) {
    const [cx, cz] = getCrabBeachXZ(crabState.angle);
    const cy = getSeabedHeight(cx, cz);
    crab.root.position.set(cx, cy + crabState.hopY + Math.sin(time * 3.2) * 0.005, cz);
    crab.root.rotation.y = Math.atan2(cx + 0.38, cz + 0.42);
    crabState.worldPos.set(cx, cy + 0.1 + crabState.hopY, cz);
  }
  updateCrabTransform(0);

  // 10. 6 条贴近前/右透光壁巡游的避障热带霓虹小鱼
  const fishBodyGeo = new THREE.SphereGeometry(0.056, 10, 8);
  const fishTailGeo = new THREE.ConeGeometry(0.044, 0.085, 4);
  fishTailGeo.rotateX(Math.PI / 2);
  disposables.push(fishBodyGeo, fishTailGeo);

  // 按风味自动匹配高对比互补霓虹鱼色板，确保 5 套风味下小鱼均如荧光宝石般鲜明
  const fishFlavorPalettes = {
    lagoon: ['#ff3b9a', '#ffe338', '#ff6e38', '#c76bff', '#42f8ff', '#ff4fa3'],
    raspberry: ['#00f5ff', '#ffe438', '#4eff8a', '#4fa3ff', '#00f0ff', '#fff066'],
    matcha: ['#ff2e9e', '#00f5ff', '#ff5e4d', '#d16bff', '#00e5ff', '#ff3ba8'],
    peach: ['#00f5ff', '#4d9bff', '#6dff6e', '#c966ff', '#00e8ff', '#ffe84d'],
    bioluminescence: ['#78ffff', '#ff5cc8', '#ffe852', '#52ff9c', '#88ffff', '#ff70e0'],
  };
  let appliedFishFlavorId = '';

  const fishColors = fishFlavorPalettes.lagoon;
  const fishStarts = [
    [-1.15, 1.88, 2.72],
    [0.35, 1.84, 2.74],
    [1.68, 1.86, 2.66],
    [2.72, 1.84, 0.92],
    [2.72, 1.86, -0.68],
    [-0.25, 1.86, 2.68],
  ];
  const fishList = fishColors.map((col, idx) => {
    const model = buildNeonFish(col, { fishBodyGeo, fishTailGeo }, jelly, disposables);
    worldGroup.add(model.root);
    const [fx, fy, fz] = fishStarts[idx];
    return {
      ...model,
      x: fx,
      y: fy,
      z: fz,
      vx: Math.cos(idx * 1.15) * 0.58,
      vz: Math.sin(idx * 1.15) * 0.58,
      phase: idx * 1.7,
    };
  });

  // 射线交互隐形碰撞代理（每帧按共享形变同步世界坐标）
  const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
  const proxyGeo = new THREE.SphereGeometry(1, 8, 6);
  disposables.push(proxyMat, proxyGeo);

  const crabProxy = new THREE.Mesh(proxyGeo, proxyMat);
  crabProxy.scale.setScalar(0.34);
  crabProxy.userData = { propType: 'crab' };
  scene.add(crabProxy);

  const lighthouseProxy = new THREE.Mesh(proxyGeo, proxyMat);
  lighthouseProxy.scale.set(0.45, 0.95, 0.45);
  lighthouseProxy.userData = { propType: 'lighthouse' };
  scene.add(lighthouseProxy);

  const palmProxies = palms.map((_, idx) => {
    const m = new THREE.Mesh(proxyGeo, proxyMat);
    m.scale.setScalar(0.55);
    m.userData = { propType: 'palm', palmIndex: idx };
    scene.add(m);
    return m;
  });

  const tmpDeform = new THREE.Vector3();

  function syncHitProxies() {
    jelly.evalDeformWorld(tmpDeform, crabState.worldPos.x, crabState.worldPos.y, crabState.worldPos.z);
    crabProxy.position.copy(tmpDeform);

    jelly.evalDeformWorld(
      tmpDeform,
      lighthouse.baseWorldPos.x,
      lighthouse.baseWorldPos.y,
      lighthouse.baseWorldPos.z,
    );
    lighthouseProxy.position.copy(tmpDeform);

    for (let i = 0; i < palms.length; i++) {
      const bp = palms[i].baseWorldPos;
      jelly.evalDeformWorld(tmpDeform, bp.x, bp.y, bp.z);
      palmProxies[i].position.copy(tmpDeform);
    }
  }

  function pokeCrab() {
    crabState.mode = 'flee';
    crabState.timer = 1.7;
    crabState.hopVel = 2.1;
    crabState.targetAngle = crabState.angle + (Math.random() > 0.5 ? 2.4 : -2.4);
    return true;
  }

  function shakePalm(idx) {
    const p = palms[idx];
    if (!p) return { dropped: false, spawnPos: null };
    p.shakeTimer = 0.85;
    p.lagVx += (Math.random() - 0.5) * 6.5;
    p.lagVz += (Math.random() - 0.5) * 6.5;

    const avail = p.coconuts.find((c) => c.attached);
    if (avail) {
      avail.attached = false;
      avail.mesh.visible = false;
      avail.respawnTimer = 8.0;
      const worldSpawn = new THREE.Vector3();
      avail.mesh.getWorldPosition(worldSpawn);
      return { dropped: true, spawnPos: worldSpawn };
    }
    return { dropped: false, spawnPos: null };
  }

  function toggleLighthouse() {
    lighthouseManual = !isLighthouseOn();
    return lighthouseManual;
  }

  function reset() {
    lighthouseManual = null;
    crabState.mode = 'idle';
    crabState.angle = 1.48;
    crabState.targetAngle = 1.48;
    crabState.hopY = 0;
    crabState.hopVel = 0;
    crabState.timer = 0;
    crabState.bubbleAge = -1;
    crab.puff.visible = false;
    crab.root.scale.setScalar(1.28);
    updateCrabTransform(0);
    for (const p of palms) {
      p.lagX = 0;
      p.lagZ = 0;
      p.lagVx = 0;
      p.lagVz = 0;
      p.shakeTimer = 0;
      for (const c of p.coconuts) {
        c.attached = true;
        c.mesh.visible = true;
        c.respawnTimer = 0;
      }
    }
  }

  function update(dt, jellyState, obstacles = [], flavorCurrent = null) {
    const time = jellyState.time;

    // 同步遮阳伞强调色、地质自发光、互补霓虹鱼色板与日夜灯塔自动接管
    if (flavorCurrent) {
      mats.umbAccent.color.set(flavorCurrent.swatch);
      strataUniforms.uStrataEmissive.value = flavorCurrent.strataEmissive;
      if (appliedFishFlavorId !== flavorCurrent.id) {
        appliedFishFlavorId = flavorCurrent.id;
        const pal = fishFlavorPalettes[flavorCurrent.id] || fishFlavorPalettes.lagoon;
        for (let i = 0; i < fishList.length; i++) {
          fishList[i].mat.color.set(pal[i % pal.length]);
        }
      }
      const nextAuto = flavorCurrent.biolumStrength > 0.45;
      if (nextAuto !== lighthouseAuto) {
        lighthouseAuto = nextAuto;
        lighthouseManual = null;
        if (nextAuto) {
          // 切入深夜态时从开阔泻湖正面起扫，保证首帧暖金光柱与落点正对前景水面
          lighthouse.beamPivot.rotation.y = -2.75;
        }
      }
    }

    // 1. 海草柔波摆动
    for (let i = 0; i < grassData.length; i++) {
      const g = grassData[i];
      const sway = Math.sin(time * 2.2 + g.phase) * 0.22 + jellyState.tiltX * 0.35;
      dummy.position.set(g.x, g.y, g.z);
      dummy.rotation.set(sway * 0.65, g.yaw, Math.cos(time * 1.9 + g.phase) * 0.18 + jellyState.tiltZ * 0.3);
      dummy.scale.set(1, g.scaleY, 1);
      dummy.updateMatrix();
      grassInst.setMatrixAt(i, dummy.matrix);
    }
    grassInst.instanceMatrix.needsUpdate = true;

    // 2. 棕榈树二次延迟摆动与椰子重生
    for (let i = 0; i < palms.length; i++) {
      const p = palms[i];
      const targetX = jellyState.tiltZ * 0.45 - jellyState.velZ * 0.07;
      const targetZ = -jellyState.tiltX * 0.45 + jellyState.velX * 0.07;
      const ax = -48 * (p.lagX - targetX) - 5.2 * p.lagVx;
      const az = -48 * (p.lagZ - targetZ) - 5.2 * p.lagVz;
      p.lagVx += ax * dt;
      p.lagVz += az * dt;
      p.lagX = THREE.MathUtils.clamp(p.lagX + p.lagVx * dt, -0.55, 0.55);
      p.lagZ = THREE.MathUtils.clamp(p.lagZ + p.lagVz * dt, -0.55, 0.55);

      let extraShake = 0;
      if (p.shakeTimer > 0) {
        p.shakeTimer = Math.max(0, p.shakeTimer - dt);
        extraShake = Math.sin(p.shakeTimer * 36) * 0.22 * p.shakeTimer;
      }
      p.crown.rotation.set(p.lagX + extraShake, 0, p.lagZ + extraShake * 0.7);

      for (const f of p.fronds) {
        const flutter = Math.sin(time * 2.6 + f.phase) * 0.045 + Math.abs(extraShake) * 0.35;
        f.pivot.rotation.x = f.basePitch + flutter;
      }

      for (const c of p.coconuts) {
        if (!c.attached) {
          c.respawnTimer -= dt;
          if (c.respawnTimer <= 0) {
            c.attached = true;
            c.mesh.visible = true;
          }
        }
      }
    }

    // 3. 灯塔旋转暖金光束、水面光斑与局部暖光池
    const beamOn = isLighthouseOn();
    lighthouse.beamMesh.visible = beamOn;
    lighthouse.spotMesh.visible = beamOn;
    lighthouse.pointLight.visible = beamOn;
    if (beamOn) {
      lighthouse.beamPivot.rotation.y += dt * 0.42;
      const nightBoost = flavorCurrent ? flavorCurrent.biolumStrength : 0;
      lighthouse.beamUniforms.uOpacity.value = 0.22 + nightBoost * 0.38;
      lighthouse.spotMat.opacity = 0.25 + nightBoost * 0.68;
      lighthouse.pointLight.intensity = 1.8 + nightBoost * 4.2;
      lighthouse.bulbMat.color.copy(BULB_ON_COLOR);
    } else {
      lighthouse.bulbMat.color.copy(BULB_OFF_COLOR);
    }

    // 4. 小螃蟹吐泡、受惊跳起举钳逃窜与藏匿恢复
    if (crabState.hopY > 0 || crabState.hopVel > 0) {
      crabState.hopVel -= 9.5 * dt;
      crabState.hopY = Math.max(0, crabState.hopY + crabState.hopVel * dt);
      if (crabState.hopY === 0) crabState.hopVel = 0;
    }

    if (crabState.mode === 'flee') {
      crabState.timer -= dt;
      const dir = Math.sign(crabState.targetAngle - crabState.angle) || 1;
      crabState.angle += dir * dt * 2.25;
      const runCycle = Math.sin(time * 32);
      crab.claws[0].rotation.x = -0.95 + Math.sin(time * 22) * 0.25;
      crab.claws[1].rotation.x = -0.95 - Math.sin(time * 22) * 0.25;
      crab.legsA.rotation.z = runCycle * 0.22;
      crab.legsB.rotation.z = -runCycle * 0.22;
      if (crabState.timer <= 0) {
        crabState.mode = 'hide';
        crabState.timer = 1.5;
      }
    } else if (crabState.mode === 'hide') {
      crabState.timer -= dt;
      crab.root.scale.setScalar(THREE.MathUtils.lerp(crab.root.scale.x, 0.88, 1 - Math.exp(-8 * dt)));
      crab.claws[0].rotation.x = -0.25;
      crab.claws[1].rotation.x = -0.25;
      if (crabState.timer <= 0) {
        crabState.mode = 'idle';
      }
    } else {
      crab.root.scale.setScalar(THREE.MathUtils.lerp(crab.root.scale.x, 1.28, 1 - Math.exp(-6 * dt)));
      crabState.angle += Math.sin(time * 0.55) * dt * 0.14;
      const walk = Math.sin(time * 8) * 0.08;
      crab.legsA.rotation.z = walk;
      crab.legsB.rotation.z = -walk;
      crab.claws[0].rotation.x = Math.sin(time * 2.1) * 0.14;
      crab.claws[1].rotation.x = Math.cos(time * 2.1) * 0.14;

      crabState.bubbleTimer -= dt;
      if (crabState.bubbleTimer <= 0 && crabState.bubbleAge < 0) {
        crabState.bubbleAge = 0;
        crabState.bubbleTimer = 2.8 + Math.random() * 2.4;
      }
    }

    if (crabState.bubbleAge >= 0) {
      crabState.bubbleAge += dt;
      if (crabState.bubbleAge > 0.95) {
        crabState.bubbleAge = -1;
        crab.puff.visible = false;
      } else {
        crab.puff.visible = true;
        const p = crabState.bubbleAge / 0.95;
        crab.puff.position.set(Math.sin(p * 7) * 0.02, 0.14 + p * 0.35, 0.09);
        crab.puff.scale.setScalar(0.55 + p * 0.75);
      }
    }
    updateCrabTransform(time);

    // 5. 6 条霓虹小鱼在 L 型泻湖贴近前壁与右壁深水区群游避障
    const tide = lagoon.getTideLevel();
    for (let i = 0; i < fishList.length; i++) {
      const f = fishList[i];
      let ax = Math.cos(time * 0.72 + f.phase) * 0.35;
      let az = Math.sin(time * 0.85 + f.phase) * 0.35;

      for (let j = 0; j < obstacles.length; j++) {
        const o = obstacles[j];
        const dx = f.x - o.x;
        const dz = f.z - o.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.75 && dist > 0.001) {
          const push = (0.75 - dist) * 4.5;
          ax += (dx / dist) * push;
          az += (dz / dist) * push;
        }
      }

      for (let j = 0; j < fishList.length; j++) {
        if (i === j) continue;
        const o = fishList[j];
        const dx = f.x - o.x;
        const dz = f.z - o.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.45 && dist > 0.001) {
          ax += (dx / dist) * 1.5;
          az += (dz / dist) * 1.5;
        }
      }

      const lookX = f.x + f.vx * 0.55;
      const lookZ = f.z + f.vz * 0.55;
      if (!isWaterAtXZ(lookX, lookZ, tide) || getSeabedHeight(lookX, lookZ) > tide - 0.22) {
        // 朝向 L 型深水弯道中心 (1.45, 1.25) 平滑拉回
        const toDeepX = 1.45 - f.x;
        const toDeepZ = 1.25 - f.z;
        const dl = Math.hypot(toDeepX, toDeepZ) || 1;
        ax += (toDeepX / dl) * 3.8;
        az += (toDeepZ / dl) * 3.8;
      }

      f.vx += ax * dt;
      f.vz += az * dt;
      const spd = Math.hypot(f.vx, f.vz) || 0.01;
      const targetSpd = THREE.MathUtils.clamp(spd, 0.44, 0.94);
      f.vx = (f.vx / spd) * targetSpd;
      f.vz = (f.vz / spd) * targetSpd;

      const nx = THREE.MathUtils.clamp(f.x + f.vx * dt, -2.76, 2.78);
      const nz = THREE.MathUtils.clamp(f.z + f.vz * dt, -2.76, 2.78);
      if (isWaterAtXZ(nx, nz, tide) && getSeabedHeight(nx, nz) < tide - 0.14) {
        f.x = nx;
        f.z = nz;
      } else {
        f.vx = -f.vx * 0.8;
        f.vz = -f.vz * 0.8;
      }

      const bed = getSeabedHeight(f.x, f.z);
      const safeY = THREE.MathUtils.clamp(
        bed + 0.36 + Math.sin(time * 2.1 + f.phase) * 0.05,
        bed + 0.18,
        tide - 0.14,
      );
      f.y += (safeY - f.y) * (1 - Math.exp(-5 * dt));

      f.root.position.set(f.x, f.y, f.z);
      f.root.rotation.y = Math.atan2(f.vx, f.vz);
      f.tailPivot.rotation.y = Math.sin(time * (10 + targetSpd * 6) + f.phase) * 0.45;
    }

    syncHitProxies();
  }

  return {
    worldGroup,
    hitProxies: {
      crab: crabProxy,
      lighthouse: lighthouseProxy,
      palms: palmProxies,
    },
    pokeCrab,
    shakePalm,
    toggleLighthouse,
    isLighthouseOn,
    reset,
    update,
    dispose() {
      scene.remove(worldGroup, crabProxy, lighthouseProxy, ...palmProxies);
      for (const item of disposables) {
        item.dispose();
      }
    },
  };
}
