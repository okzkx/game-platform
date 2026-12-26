// L2 沉睡巨型珊瑚橘红岛蟹层：40+ 部件单甲壳 PBR 顶点色合批雕塑、多阶段唤醒/复眠状态机、碎土泥沙云粒子及岛冠/木栈桥/海鸥联动

import * as THREE from 'three';
import { clamp, lerp, smoothstep } from './mathNoise.js';
import { ISLAND_PEAK_CENTER, evalBaseTerrainY } from './terrainStrata.js';

/** 为任意 BufferGeometry 写入统一线性顶点色（用于单材质高合批） */
function paintGeometry(geo, hexColor, varyAmp = 0.0) {
  const count = geo.attributes.position.count;
  const cols = new Float32Array(count * 3);
  const base = new THREE.Color(hexColor);
  const pos = geo.attributes.position;
  for (let i = 0; i < count; i += 1) {
    let f = 1.0;
    if (varyAmp > 0) {
      const n = Math.sin(pos.getX(i) * 9.3 + pos.getZ(i) * 7.1 + pos.getY(i) * 11.7);
      f = 1.0 + n * varyAmp;
    }
    cols[i * 3] = clamp(base.r * f, 0, 1);
    cols[i * 3 + 1] = clamp(base.g * f, 0, 1);
    cols[i * 3 + 2] = clamp(base.b * f, 0, 1);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
}

/** 构造宽扁弧穹蟹背甲壳（带渐变色与隆起周缘脊感） */
function createCarapaceGeometry() {
  const geo = new THREE.SphereGeometry(1.0, 28, 18);
  const pos = geo.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const cTop = new THREE.Color('#e86b4a');
  const cMid = new THREE.Color('#d9583c');
  const cCrevice = new THREE.Color('#7c2e22');
  const cBelly = new THREE.Color('#a8402c');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i += 1) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    // 宽扁雕塑大蟹壳（前缘探出青苔岛冠下方，醒目露出珊瑚橘红背甲、暖白斑点与额齿）
    const frontPinch = z > 0.28 ? 1 - smoothstep(0.28, 1.0, z) * 0.10 : 1.0;
    const edgeRidge = Math.exp(-Math.pow((y - 0.04) / 0.14, 2)) * 0.075;
    x = x * 1.44 * frontPinch * (1 + edgeRidge);
    z = z * 1.30 * (1 + edgeRidge);
    y = y >= 0 ? Math.pow(y, 0.80) * 0.56 : y * 0.34;

    // 背壳自然雕塑凹凸分区（心区与鳃区微隆）
    if (y > 0.08) {
      const lobe = Math.sin(x * 2.5) * Math.cos(z * 2.4) * 0.022;
      y += lobe;
    }

    pos.setXYZ(i, x, y, z);

    if (y < -0.02) {
      tmp.copy(cBelly).lerp(cCrevice, clamp(-y * 2.8, 0, 0.6));
    } else {
      const h = clamp(y / 0.44, 0, 1);
      tmp.copy(cMid).lerp(cTop, smoothstep(0.15, 0.88, h));
      // 边缘接缝压深增强立体感
      if (Math.abs(y) < 0.06) tmp.lerp(cCrevice, 0.28);
    }
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  return geo;
}

/** 构造弧形弯月大螯掌节（外鼓内凹，尖端渐深至 #3a2a26） */
function createPincerPalmGeometry() {
  const geo = new THREE.SphereGeometry(0.16, 16, 12);
  const pos = geo.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const cBase = new THREE.Color('#e26546');
  const cJoint = new THREE.Color('#c65036');
  const cTip = new THREE.Color('#3a2a26');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i += 1) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    // 沿 +Z 伸展长 0.72，前端收窄弯曲成固定钳指
    const f = clamp((z / 0.16 + 1) * 0.5, 0, 1);
    z = f * 0.68;
    const taper = f < 0.55 ? lerp(0.75, 1.15, f / 0.55) : lerp(1.15, 0.22, (f - 0.55) / 0.45);
    const curveIn = Math.pow(f, 1.8) * 0.18;
    x = x * taper * 0.92 + curveIn;
    y = y * taper * 0.78;
    pos.setXYZ(i, x, y, z);

    tmp.copy(cJoint).lerp(cBase, smoothstep(0.05, 0.45, f));
    tmp.lerp(cTip, smoothstep(0.72, 0.96, f));
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  return geo;
}

/** 构造可动钳指几何体（与掌节闭合咬合，指尖深炭褐） */
function createMovableDactylGeometry() {
  const geo = new THREE.ConeGeometry(0.046, 0.34, 10);
  geo.rotateX(Math.PI / 2);
  geo.translate(0, 0, 0.17);
  const pos = geo.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const cBody = new THREE.Color('#d9583c');
  const cTip = new THREE.Color('#3a2a26');
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i += 1) {
    const z = pos.getZ(i);
    const f = clamp(z / 0.34, 0, 1);
    pos.setX(i, pos.getX(i) + Math.pow(f, 1.6) * 0.065);
    pos.setY(i, pos.getY(i) * 0.82 - Math.pow(f, 1.5) * 0.03);
    tmp.copy(cBody).lerp(cTip, smoothstep(0.42, 0.92, f));
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  return geo;
}

/** 构造带关节色渐变的微弯锥形步足节段（原点位于近端关节，沿 +X 伸展） */
function createLegSegmentGeometry(length, rStart, rEnd, bendY, hexBase, hexTip) {
  const geo = new THREE.CylinderGeometry(rEnd, rStart, length, 9, 5);
  geo.rotateZ(-Math.PI / 2);
  geo.translate(length * 0.5, 0, 0);
  const pos = geo.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const c0 = new THREE.Color(hexBase);
  const c1 = new THREE.Color(hexTip);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const f = clamp(x / length, 0, 1);
    const arch = Math.sin(f * Math.PI) * bendY;
    pos.setY(i, pos.getY(i) + arch);
    tmp.copy(c0).lerp(c1, smoothstep(0.15, 0.92, f));
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  return geo;
}

export function createGiantCrab({
  jellySpring,
  terrain,
  islandProps,
  lightingState,
  onStateChange,
  onMilestone,
}) {
  const rootGroup = new THREE.Group();
  rootGroup.name = 'GiantIslandCrabGroup';

  const disposables = [];
  const trackGeo = (g) => {
    disposables.push(g);
    return g;
  };
  const trackMat = (m) => {
    disposables.push(m);
    return m;
  };

  // 单甲壳高质感 PBR 物理材质（全蟹 45+ 部件共用 1 套材质 + 顶点色合批，微清漆模拟湿润贝壳质感）
  const crabShellMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.42,
      metalness: 0.0,
      clearcoat: 0.55,
      clearcoatRoughness: 0.28,
      envMapIntensity: 0.88,
    }),
  );
  jellySpring.injectMaterial(crabShellMat, { cacheTag: 'gp-giant-crab-shell-v1' });

  // 暖白斑点独立微夜光材质（夜间自发光 <= 0.18，绝不压过冰蓝弯月面）
  const spotMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: '#f6e6d3',
      emissive: new THREE.Color('#ffeed4'),
      emissiveIntensity: 0.0,
      roughness: 0.36,
      clearcoat: 0.5,
      clearcoatRoughness: 0.26,
    }),
  );
  jellySpring.injectMaterial(spotMat, { cacheTag: 'gp-giant-crab-spots-v1' });

  // 巨蟹本体容器：中心位于主岛正下方，面朝 45° 左前正交主视角 (+X, +Z)，让双眼、白斑前甲与大弯钳正对观众
  const CRAB_YAW = Math.PI * 0.22;
  const bodyPivot = new THREE.Group();
  const baseRestY = evalBaseTerrainY(ISLAND_PEAK_CENTER.x, ISLAND_PEAK_CENTER.z) - 0.18;
  bodyPivot.position.set(ISLAND_PEAK_CENTER.x, baseRestY, ISLAND_PEAK_CENTER.z);
  bodyPivot.rotation.y = CRAB_YAW;
  rootGroup.add(bodyPivot);

  // 1. 主甲壳穹顶 + 腹甲 + 4 枚额齿 + 2 片口器（部件 1–8）
  const carapaceGeo = trackGeo(createCarapaceGeometry());
  const carapaceMesh = new THREE.Mesh(carapaceGeo, crabShellMat);
  carapaceMesh.castShadow = true;
  carapaceMesh.receiveShadow = true;
  carapaceMesh.customDepthMaterial = jellySpring.sharedDepthMaterial;
  bodyPivot.add(carapaceMesh);

  // 4 枚圆钝额齿
  const toothGeo = trackGeo(paintGeometry(new THREE.SphereGeometry(0.072, 8, 6), '#d9583c'));
  toothGeo.scale(0.85, 0.65, 1.4);
  for (let t = 0; t < 4; t += 1) {
    const tooth = new THREE.Mesh(toothGeo, crabShellMat);
    tooth.position.set(-0.21 + t * 0.14, 0.02, 1.32);
    bodyPivot.add(tooth);
  }

  // 2 片灵动口器（唤醒待机微幅开合）
  const mouthGeo = trackGeo(paintGeometry(new THREE.BoxGeometry(0.095, 0.11, 0.036), '#9c3b28'));
  const mouthParts = [];
  for (let s = -1; s <= 1; s += 2) {
    const mp = new THREE.Mesh(mouthGeo, crabShellMat);
    mp.position.set(s * 0.075, -0.09, 1.24);
    bodyPivot.add(mp);
    mouthParts.push({ mesh: mp, side: s });
  }

  // 30 枚暖白甲壳圆斑（沿蟹壳前缘与侧翼分布，清醒时清晰可见，夜间微弱自发光）
  const spotGeo = trackGeo(new THREE.SphereGeometry(0.064, 8, 6));
  spotGeo.scale(1.0, 0.36, 1.0);
  const SPOT_COUNT = 30;
  const spotsInst = new THREE.InstancedMesh(spotGeo, spotMat, SPOT_COUNT);
  const _dummy = new THREE.Object3D();
  for (let i = 0; i < SPOT_COUNT; i += 1) {
    const ring = i < 18 ? 0.90 : 0.74;
    const ang = (i / (i < 18 ? 18 : 12)) * Math.PI * 2 + (i >= 18 ? 0.22 : 0);
    const sx = Math.cos(ang) * 1.42 * ring;
    const sz = Math.sin(ang) * 1.26 * ring;
    const rNorm = Math.hypot(sx / 1.44, sz / 1.30);
    const sy = Math.pow(Math.max(0.03, 1 - rNorm * rNorm), 0.42) * 0.54;
    _dummy.position.set(sx, sy, sz);
    _dummy.rotation.set(sz * 0.28, 0, -sx * 0.24);
    const sc = 0.58 + ((i * 19) % 10) * 0.12;
    _dummy.scale.set(sc, 1.0, sc * 0.9);
    _dummy.updateMatrix();
    spotsInst.setMatrixAt(i, _dummy.matrix);
  }
  spotsInst.instanceMatrix.needsUpdate = true;
  bodyPivot.add(spotsInst);

  // 2. 双可眨眼柄眼（2 柄 + 2 眼白 + 2 瞳孔 + 2 高光点 + 2 眼睑，清晰探出青苔前缘）
  const stalkGeo = trackGeo(paintGeometry(new THREE.CylinderGeometry(0.042, 0.056, 0.34, 9), '#d9583c'));
  stalkGeo.translate(0, 0.17, 0);
  const scleraGeo = trackGeo(paintGeometry(new THREE.SphereGeometry(0.132, 14, 10), '#f7f2e8'));
  const pupilGeo = trackGeo(paintGeometry(new THREE.SphereGeometry(0.068, 10, 8), '#141414'));
  const glintGeo = trackGeo(paintGeometry(new THREE.SphereGeometry(0.025, 7, 6), '#fbfaf6'));
  const eyelidGeo = trackGeo(
    paintGeometry(new THREE.SphereGeometry(0.140, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.54), '#e26546'),
  );

  const eyeStalks = [];
  for (let side = -1; side <= 1; side += 2) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.44, 0.14, 1.32);

    const stalk = new THREE.Mesh(stalkGeo, crabShellMat);
    stalk.castShadow = true;
    stalk.customDepthMaterial = jellySpring.sharedDepthMaterial;

    const head = new THREE.Group();
    head.position.set(0, 0.34, 0.04);
    const sclera = new THREE.Mesh(scleraGeo, crabShellMat);
    const pupil = new THREE.Mesh(pupilGeo, crabShellMat);
    pupil.position.set(0, 0.008, 0.098);
    const glint = new THREE.Mesh(glintGeo, crabShellMat);
    glint.position.set(-0.032, 0.038, 0.146);

    const eyelidTop = new THREE.Mesh(eyelidGeo, crabShellMat);
    eyelidTop.scale.set(1, 0.15, 1);

    head.add(sclera, pupil, glint, eyelidTop);
    pivot.add(stalk, head);
    bodyPivot.add(pivot);
    eyeStalks.push({ side, pivot, eyelidTop });
  }

  // 3. 一对弧形大弯钳（向前上方舒展环抱，指尖深炭褐，每侧 4 件）
  const armMerusGeo = trackGeo(createLegSegmentGeometry(0.54, 0.11, 0.092, 0.045, '#c65036', '#e46848'));
  const armJointGeo = trackGeo(paintGeometry(new THREE.SphereGeometry(0.10, 10, 8), '#c65036'));
  const palmGeo = trackGeo(createPincerPalmGeometry());
  const dactylGeo = trackGeo(createMovableDactylGeometry());

  const pincers = [];
  for (let side = -1; side <= 1; side += 2) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.96, -0.06, 0.88);

    const merus = new THREE.Mesh(armMerusGeo, crabShellMat);
    if (side < 0) merus.scale.x = -1;
    merus.castShadow = true;
    merus.customDepthMaterial = jellySpring.sharedDepthMaterial;
    shoulder.add(merus);

    const elbow = new THREE.Group();
    elbow.position.set(side * 0.52, 0.02, 0.06);
    const jointBall = new THREE.Mesh(armJointGeo, crabShellMat);
    elbow.add(jointBall);

    const palmPivot = new THREE.Group();
    palmPivot.scale.setScalar(1.18);
    const palm = new THREE.Mesh(palmGeo, crabShellMat);
    if (side > 0) palm.scale.x = -1;
    palm.castShadow = true;
    palm.customDepthMaterial = jellySpring.sharedDepthMaterial;
    palmPivot.add(palm);

    const dactylPivot = new THREE.Group();
    dactylPivot.position.set(side * -0.035, 0.055, 0.34);
    const dactyl = new THREE.Mesh(dactylGeo, crabShellMat);
    if (side > 0) dactyl.scale.x = -1;
    dactyl.castShadow = true;
    dactyl.customDepthMaterial = jellySpring.sharedDepthMaterial;
    dactylPivot.add(dactyl);
    palmPivot.add(dactylPivot);

    elbow.add(palmPivot);
    shoulder.add(elbow);
    bodyPivot.add(shoulder);
    pincers.push({ side, shoulder, elbow, palmPivot, dactylPivot });
  }

  // 4. 八条三段铰接锥形长步足（每条 3 段 + 2 关节环，拱起并稳扎海床与沙滩）
  const seg1Geo = trackGeo(createLegSegmentGeometry(0.66, 0.110, 0.084, 0.06, '#c65036', '#e46848'));
  const seg2Geo = trackGeo(createLegSegmentGeometry(0.72, 0.082, 0.058, 0.045, '#d9583c', '#c65036'));
  const seg3Geo = trackGeo(createLegSegmentGeometry(0.76, 0.056, 0.022, -0.045, '#c65036', '#3a2a26'));
  const legRingGeo = trackGeo(paintGeometry(new THREE.SphereGeometry(0.072, 8, 6), '#c65036'));

  const legs = [];
  const legSpreadAngles = [0.44, 0.14, -0.18, -0.50];
  const legMountZ = [0.46, 0.14, -0.20, -0.54];

  for (let side = -1; side <= 1; side += 2) {
    for (let idx = 0; idx < 4; idx += 1) {
      const coxa = new THREE.Group();
      coxa.position.set(side * 1.08, -0.08, legMountZ[idx]);

      const s1 = new THREE.Mesh(seg1Geo, crabShellMat);
      if (side < 0) s1.scale.x = -1;
      s1.castShadow = true;
      s1.customDepthMaterial = jellySpring.sharedDepthMaterial;
      coxa.add(s1);

      const knee = new THREE.Group();
      knee.position.set(side * 0.64, 0, 0);
      const r1 = new THREE.Mesh(legRingGeo, crabShellMat);
      knee.add(r1);
      const s2 = new THREE.Mesh(seg2Geo, crabShellMat);
      if (side < 0) s2.scale.x = -1;
      s2.castShadow = true;
      s2.customDepthMaterial = jellySpring.sharedDepthMaterial;
      knee.add(s2);

      const ankle = new THREE.Group();
      ankle.position.set(side * 0.70, 0, 0);
      const r2 = new THREE.Mesh(legRingGeo, crabShellMat);
      r2.scale.setScalar(0.76);
      ankle.add(r2);
      const s3 = new THREE.Mesh(seg3Geo, crabShellMat);
      if (side < 0) s3.scale.x = -1;
      s3.castShadow = true;
      s3.customDepthMaterial = jellySpring.sharedDepthMaterial;
      ankle.add(s3);

      knee.add(ankle);
      coxa.add(knee);
      bodyPivot.add(coxa);

      legs.push({
        side,
        idx,
        staggerOrder: idx * 2 + (side > 0 ? 0 : 1),
        baseYaw: side > 0 ? legSpreadAngles[idx] : -legSpreadAngles[idx],
        coxa,
        knee,
        ankle,
      });
    }
  }

  // =========================================================================
  // 5. 苏醒碎土块池（80 枚 InstancedMesh）与水下翻涌泥沙云池（24 片软雾圆盘）
  // =========================================================================
  const MAX_CLODS = 80;
  const clodGeo = trackGeo(new THREE.DodecahedronGeometry(0.038, 0));
  const clodMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.92, envMapIntensity: 0.25 }),
  );
  jellySpring.injectMaterial(clodMat, { cacheTag: 'gp-crab-clod-v1' });
  const clodMesh = new THREE.InstancedMesh(clodGeo, clodMat, MAX_CLODS);
  clodMesh.castShadow = true;
  clodMesh.frustumCulled = false;
  const clodPalette = ['#6b4a32', '#8c5a3a', '#b39a74'];
  const clodSlots = Array.from({ length: MAX_CLODS }, () => ({
    alive: false,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    rx: 0,
    ry: 0,
    scale: 1,
    age: 0,
  }));
  const _zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
  const _tmpCol = new THREE.Color();
  for (let i = 0; i < MAX_CLODS; i += 1) {
    clodMesh.setMatrixAt(i, _zeroMat);
    clodMesh.setColorAt(i, _tmpCol.set(clodPalette[i % clodPalette.length]));
  }
  clodMesh.instanceMatrix.needsUpdate = true;
  if (clodMesh.instanceColor) clodMesh.instanceColor.needsUpdate = true;
  rootGroup.add(clodMesh);

  // 水下泥沙翻涌柔和云团贴图
  const siltCanvas = document.createElement('canvas');
  siltCanvas.width = 128;
  siltCanvas.height = 128;
  const sctx = siltCanvas.getContext('2d');
  const sGrad = sctx.createRadialGradient(64, 64, 6, 64, 64, 62);
  sGrad.addColorStop(0.0, 'rgba(122, 86, 52, 0.56)');
  sGrad.addColorStop(0.52, 'rgba(104, 74, 46, 0.28)');
  sGrad.addColorStop(1.0, 'rgba(94, 70, 48, 0.0)');
  sctx.fillStyle = sGrad;
  sctx.fillRect(0, 0, 128, 128);
  const siltTex = trackMat(new THREE.CanvasTexture(siltCanvas));

  const MAX_SILT = 24;
  const siltGeo = trackGeo(new THREE.PlaneGeometry(1.0, 1.0));
  siltGeo.rotateX(-Math.PI / 2);
  const siltMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: siltTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    }),
  );
  jellySpring.injectMaterial(siltMat, { cacheTag: 'gp-crab-silt-v1' });
  const siltMesh = new THREE.InstancedMesh(siltGeo, siltMat, MAX_SILT);
  siltMesh.renderOrder = 2;
  siltMesh.frustumCulled = false;
  const siltSlots = Array.from({ length: MAX_SILT }, () => ({
    alive: false,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vz: 0,
    age: 0,
    maxAge: 3.0,
    maxScale: 1.2,
  }));
  for (let i = 0; i < MAX_SILT; i += 1) siltMesh.setMatrixAt(i, _zeroMat);
  siltMesh.instanceMatrix.needsUpdate = true;
  rootGroup.add(siltMesh);

  function burstDirtAndSilt(water) {
    for (let i = 0; i < MAX_CLODS; i += 1) {
      const c = clodSlots[i];
      const ang = (i / MAX_CLODS) * Math.PI * 2 + Math.random() * 0.4;
      const rad = 0.85 + Math.random() * 0.65;
      const spd = 0.75 + Math.random() * 1.45;
      c.alive = true;
      c.x = ISLAND_PEAK_CENTER.x + Math.cos(ang) * rad;
      c.z = ISLAND_PEAK_CENTER.z + Math.sin(ang) * rad;
      c.y = evalBaseTerrainY(c.x, c.z) + 0.08;
      c.vx = Math.cos(ang) * spd;
      c.vy = 1.65 + Math.random() * 1.85;
      c.vz = Math.sin(ang) * spd;
      c.rx = Math.random() * 6;
      c.ry = Math.random() * 6;
      c.scale = 0.55 + Math.random() * 1.1;
      c.age = 0;
    }

    for (let i = 0; i < MAX_SILT; i += 1) {
      const s = siltSlots[i];
      const ang = Math.PI * 0.45 + Math.random() * Math.PI * 1.1; // 朝向左前水域翻涌
      const rad = 1.0 + Math.random() * 0.55;
      s.alive = true;
      s.x = ISLAND_PEAK_CENTER.x + Math.cos(ang) * rad;
      s.z = ISLAND_PEAK_CENTER.z + Math.sin(ang) * rad;
      s.y = evalBaseTerrainY(s.x, s.z) + 0.14;
      s.vx = Math.cos(ang) * (0.35 + Math.random() * 0.45);
      s.vz = Math.sin(ang) * (0.35 + Math.random() * 0.45);
      s.age = 0;
      s.maxAge = 2.6 + Math.random() * 1.6;
      s.maxScale = 0.75 + Math.random() * 0.95;
    }

    // 岛基四向激荡水波
    if (water) {
      water.disturb(0.25, -0.35, 0.13, 12, true);
      water.disturb(-0.25, 0.45, 0.12, 10, true);
      water.disturb(0.55, 0.75, 0.10, 8, true);
    }
  }

  // =========================================================================
  // 6. 可逆五阶段唤醒 / 复眠状态机
  // =========================================================================
  let state = 'SLEEPING'; // 'SLEEPING' | 'PRE_QUAKE' | 'RISING' | 'AWAKE_IDLE' | 'SETTLING'
  let phaseT = 0;
  let pierShatteredFlag = false;
  let gullsReturnedFlag = false;
  let turbidityCur = 0;
  let liftHeight = 0;
  let legUnfoldProgress = 0;

  // 眨眼与挥钳自然节奏计时
  let blinkTimer = 2.8;
  let blinkElapsed = -1;
  let waveTimer = 5.5;
  let waveElapsed = -1;
  let waveSide = 1;

  function applyPose(unfold01, riseY, elapsedSec, awakeWeight) {
    // 沉睡时整体收束深藏于岛座之下（零穿帮），唤醒后全尺舒展并让珊瑚橘甲壳、双眼与双螯清晰展露在青苔岛冠正下方
    const hideScale = lerp(0.38, 1.0, smoothstep(0.0, 0.32, unfold01));
    const breathY = awakeWeight * Math.sin(elapsedSec * 0.25 * Math.PI * 2) * 0.024;
    const tiltBreath = awakeWeight * Math.sin(elapsedSec * 0.25 * Math.PI * 2 + 0.7) * 0.015;

    bodyPivot.position.set(
      ISLAND_PEAK_CENTER.x,
      baseRestY + riseY * 0.92 + breathY,
      ISLAND_PEAK_CENTER.z,
    );
    bodyPivot.scale.setScalar(hideScale);
    bodyPivot.rotation.set(tiltBreath, CRAB_YAW, tiltBreath * 0.7);

    // 同步抬升青苔岛冠（醒来后青苔帽自然坐落于珊瑚橘红背甲顶部，完整露出前额白斑甲壳与直立柄眼）
    const crownLift = riseY * 1.15 + smoothstep(0.18, 0.85, unfold01) * 0.12 + breathY;
    terrain.crownGroup.position.set(0, crownLift, 0);
    terrain.crownGroup.rotation.set(tiltBreath * 0.7, 0, -tiltBreath * 0.5);

    // 柄眼竖起与自然眨眼（120ms 闭合）
    const eyeUp = smoothstep(0.28, 0.75, unfold01);
    let eyelidScaleY = 0.14;
    if (blinkElapsed >= 0) {
      const bp = blinkElapsed / 0.14;
      eyelidScaleY = bp < 0.5 ? lerp(0.14, 1.02, bp * 2) : lerp(1.02, 0.14, (bp - 0.5) * 2);
    }
    for (let i = 0; i < eyeStalks.length; i += 1) {
      const es = eyeStalks[i];
      es.pivot.rotation.x = lerp(1.35, 0.22, eyeUp);
      es.pivot.rotation.z = es.side * lerp(0.45, 0.14, eyeUp);
      es.eyelidTop.scale.y = eyelidScaleY;
    }

    // 口器微动
    for (let i = 0; i < mouthParts.length; i += 1) {
      const mp = mouthParts[i];
      mp.mesh.rotation.y = mp.side * (0.1 + awakeWeight * (0.15 + 0.12 * Math.sin(elapsedSec * 3.1 + i)));
    }

    // 双大弯钳向前外展环抱 + 定期单钳轻挥与可动指 0°–26° 开合
    const clawUp = smoothstep(0.25, 0.85, unfold01);
    for (let i = 0; i < pincers.length; i += 1) {
      const p = pincers[i];
      let waveBoost = 0;
      let dactylOpen = 0.16 + awakeWeight * (0.10 + 0.08 * Math.sin(elapsedSec * 1.4 + i));
      if (waveElapsed >= 0 && p.side === waveSide) {
        const wp = waveElapsed / 1.45;
        const env = Math.sin(clamp(wp, 0, 1) * Math.PI);
        waveBoost = env * (0.48 + 0.18 * Math.sin(wp * Math.PI * 4));
        dactylOpen = 0.16 + env * 0.36;
      }

      p.shoulder.rotation.set(
        lerp(0.45, -0.14 - waveBoost * 0.48, clawUp),
        p.side * lerp(-0.88, -0.05, clawUp),
        p.side * lerp(-0.62, 0.14 + waveBoost * 0.30, clawUp),
      );
      p.elbow.rotation.set(
        lerp(0.25, -0.16, clawUp),
        p.side * lerp(0.85, -0.28, clawUp),
        p.side * lerp(-0.35, 0.08, clawUp),
      );
      p.dactylPivot.rotation.x = -dactylOpen;
    }

    // 八条三段铰接步足：全程保持优美向下弯拱的真实蟹腿姿态（沉睡收于腹下，起身错峰拱起稳扎海床与沙滩）
    for (let i = 0; i < legs.length; i += 1) {
      const l = legs[i];
      const delay = l.staggerOrder * 0.055;
      const localU = clamp((unfold01 - delay) / Math.max(0.25, 1 - 7 * 0.055), 0, 1);
      const easeU = localU * localU * (3 - 2 * localU);

      // 待机偶发轻微换脚微踏
      const microStep =
        awakeWeight * Math.max(0, Math.sin(elapsedSec * 0.72 + l.staggerOrder * 1.35) - 0.84) * 0.65;

      l.coxa.rotation.y = l.baseYaw + Math.sin(elapsedSec * 0.45 + l.idx) * 0.025 * awakeWeight;
      l.coxa.rotation.z = l.side * (lerp(-0.48, 0.52, easeU) + microStep * 0.28);
      l.knee.rotation.z = l.side * lerp(-1.72, -1.16, easeU);
      l.ankle.rotation.z = l.side * lerp(-0.92, -0.44, easeU);
    }
  }

  function toggleWake(water) {
    if (state === 'SLEEPING' || state === 'SETTLING') {
      state = 'PRE_QUAKE';
      phaseT = 0;
      pierShatteredFlag = false;
      onStateChange?.(true, state);
      onMilestone?.('rumble');
      // 立即给果冻一记浑厚剪切共振并激起第一波碎土浑水
      jellySpring.addShearImpulse(0.92, -0.76);
      jellySpring.addVerticalBounce(-0.68);
      burstDirtAndSilt(water);
      return true;
    }
    // 已觉醒或起身中 → 优雅复眠
    state = 'SETTLING';
    phaseT = 0;
    gullsReturnedFlag = false;
    onStateChange?.(false, state);
    onMilestone?.('settle');
    islandProps?.pier?.reassemble?.();
    return false;
  }

  function updateParticles(dt, water) {
    for (let i = 0; i < MAX_CLODS; i += 1) {
      const c = clodSlots[i];
      if (!c.alive) continue;
      c.age += dt;
      c.vy -= 8.8 * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.z += c.vz * dt;
      c.rx += dt * 5.2;
      c.ry += dt * 4.4;
      const floor = evalBaseTerrainY(c.x, c.z) - 0.04;
      if (c.y <= floor || c.age > 2.2) {
        c.alive = false;
        clodMesh.setMatrixAt(i, _zeroMat);
        if (water && c.age < 1.8) water.disturb(c.x, c.z, 0.022, 1, false);
        continue;
      }
      _dummy.position.set(c.x, c.y, c.z);
      _dummy.rotation.set(c.rx, c.ry, 0);
      _dummy.scale.setScalar(c.scale * (1 - c.age * 0.28));
      _dummy.updateMatrix();
      clodMesh.setMatrixAt(i, _dummy.matrix);
    }
    clodMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < MAX_SILT; i += 1) {
      const s = siltSlots[i];
      if (!s.alive) continue;
      s.age += dt;
      if (s.age >= s.maxAge) {
        s.alive = false;
        siltMesh.setMatrixAt(i, _zeroMat);
        continue;
      }
      const p = s.age / s.maxAge;
      s.x += s.vx * dt * (1 - p * 0.7);
      s.z += s.vz * dt * (1 - p * 0.7);
      const rad = lerp(0.18, s.maxScale, Math.sqrt(p)) * (1 - smoothstep(0.65, 1.0, p) * 0.65);
      _dummy.position.set(s.x, s.y + p * 0.14, s.z);
      _dummy.rotation.set(0, p * 0.6 + i, 0);
      _dummy.scale.set(rad, 1, rad);
      _dummy.updateMatrix();
      siltMesh.setMatrixAt(i, _dummy.matrix);
    }
    siltMesh.instanceMatrix.needsUpdate = true;
  }

  function update(dt, snap, water, elapsedSec) {
    // 夜间暖白斑点柔和微光（强度 <= 0.18，不抢弯月面）
    spotMat.emissiveIntensity = snap.nightFactor * 0.16;

    if (state === 'SLEEPING') {
      turbidityCur = Math.max(0, turbidityCur - dt / 4.0);
      liftHeight = lerp(liftHeight, 0, 1 - Math.exp(-dt * 8));
      legUnfoldProgress = lerp(legUnfoldProgress, 0, 1 - Math.exp(-dt * 8));
      lightingState.setTurbidity(turbidityCur);
      applyPose(legUnfoldProgress, liftHeight, elapsedSec, 0);
    } else if (state === 'PRE_QUAKE') {
      phaseT += dt;
      turbidityCur = Math.min(0.78, turbidityCur + dt * (0.78 / 0.8));
      lightingState.setTurbidity(turbidityCur);
      // 预震期轻幅高频弹性抖动（无相机震动、无闪白）
      if (Math.sin(phaseT * 28) > 0.7) {
        jellySpring.addShearImpulse(Math.sin(phaseT * 19) * 0.24, Math.cos(phaseT * 23) * 0.24);
      }
      legUnfoldProgress = clamp((phaseT / 0.6) * 0.18, 0, 0.18);
      liftHeight = smoothstep(0.25, 0.6, phaseT) * 0.08;
      applyPose(legUnfoldProgress, liftHeight, elapsedSec, 0);

      if (phaseT >= 0.55) {
        state = 'RISING';
        phaseT = 0;
      }
    } else if (state === 'RISING') {
      phaseT += dt;
      const dur = 1.65;
      const u = clamp(phaseT / dur, 0, 1);
      turbidityCur = Math.min(0.78, turbidityCur + dt * 0.35);
      lightingState.setTurbidity(turbidityCur);

      // 8% 弹性过冲上升曲线（+0.92 托举整座青苔灯塔棕榈岛冠）
      const easeOut = 1 - Math.pow(1 - u, 3);
      const overshoot = u > 0.55 ? Math.sin(((u - 0.55) / 0.45) * Math.PI) * 0.08 : 0;
      liftHeight = 0.08 + (0.90 - 0.08) * (easeOut + overshoot);
      legUnfoldProgress = clamp(0.18 + u * 0.82, 0, 1);

      // 约 0.35s（总节拍 0.9s）震散旧木栈桥并惊飞高空海鸥
      if (!pierShatteredFlag && phaseT >= 0.35) {
        pierShatteredFlag = true;
        islandProps?.pier?.shatter?.(ISLAND_PEAK_CENTER.x, ISLAND_PEAK_CENTER.z, water);
        islandProps?.seagulls?.scatter?.();
        jellySpring.addVerticalBounce(0.55);
        onMilestone?.('shatter');
      }

      // 探出眼睛后触发一次灵动眨眼
      if (u > 0.68 && u < 0.74 && blinkElapsed < 0) {
        blinkElapsed = 0;
      }

      applyPose(legUnfoldProgress, liftHeight, elapsedSec, smoothstep(0.7, 1.0, u));

      if (phaseT >= dur) {
        state = 'AWAKE_IDLE';
        phaseT = 0;
        onMilestone?.('awake');
      }
    } else if (state === 'AWAKE_IDLE') {
      phaseT += dt;
      // 觉醒后泥沙缓慢沉降到大气氛围值 0.30，既留泥沙余韵又透出橘红巨足
      turbidityCur = lerp(turbidityCur, 0.28, 1 - Math.exp(-dt * 0.45));
      lightingState.setTurbidity(turbidityCur);
      liftHeight = lerp(liftHeight, 0.90, 1 - Math.exp(-dt * 6));
      legUnfoldProgress = 1.0;

      // 随机眨眼（3.5–6s）
      blinkTimer -= dt;
      if (blinkTimer <= 0 && blinkElapsed < 0) {
        blinkElapsed = 0;
        blinkTimer = 3.5 + Math.random() * 2.5;
      }
      // 每 6–9 秒单螯轻挥致意
      waveTimer -= dt;
      if (waveTimer <= 0 && waveElapsed < 0) {
        waveElapsed = 0;
        waveSide = Math.random() > 0.5 ? 1 : -1;
        waveTimer = 6.2 + Math.random() * 3.2;
      }

      applyPose(1.0, liftHeight, elapsedSec, 1.0);
    } else if (state === 'SETTLING') {
      phaseT += dt;
      const dur = 2.4;
      const u = clamp(phaseT / dur, 0, 1);
      const ease = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;

      liftHeight = lerp(0.90, 0.0, ease);
      legUnfoldProgress = clamp(1.0 - ease, 0, 1);

      // 浑浊度在 4 秒内逐渐清零，焦散与光柱缓缓重现
      turbidityCur = Math.max(0, turbidityCur - dt / 3.8);
      lightingState.setTurbidity(turbidityCur);

      if (!gullsReturnedFlag && phaseT >= 1.4) {
        gullsReturnedFlag = true;
        islandProps?.seagulls?.returnHome?.();
      }

      applyPose(legUnfoldProgress, liftHeight, elapsedSec, 1 - ease);

      if (phaseT >= dur) {
        state = 'SLEEPING';
        phaseT = 0;
        jellySpring.addVerticalBounce(-0.28);
        onMilestone?.('asleep');
      }
    }

    if (blinkElapsed >= 0) {
      blinkElapsed += dt;
      if (blinkElapsed > 0.14) blinkElapsed = -1;
    }
    if (waveElapsed >= 0) {
      waveElapsed += dt;
      if (waveElapsed > 1.45) waveElapsed = -1;
    }

    updateParticles(dt, water);
  }

  function reset() {
    state = 'SLEEPING';
    phaseT = 0;
    turbidityCur = 0;
    liftHeight = 0;
    legUnfoldProgress = 0;
    blinkElapsed = -1;
    waveElapsed = -1;
    lightingState.setTurbidity(0);
    applyPose(0, 0, 0, 0);
    for (let i = 0; i < MAX_CLODS; i += 1) {
      clodSlots[i].alive = false;
      clodMesh.setMatrixAt(i, _zeroMat);
    }
    for (let i = 0; i < MAX_SILT; i += 1) {
      siltSlots[i].alive = false;
      siltMesh.setMatrixAt(i, _zeroMat);
    }
    clodMesh.instanceMatrix.needsUpdate = true;
    siltMesh.instanceMatrix.needsUpdate = true;
    onStateChange?.(false, state);
  }

  function dispose() {
    for (let i = 0; i < disposables.length; i += 1) {
      disposables[i].dispose?.();
    }
  }

  // 初始化为沉睡态
  applyPose(0, 0, 0, 0);

  return {
    group: rootGroup,
    warmupObjects: [rootGroup, clodMesh, siltMesh],
    isAwake: () => state === 'PRE_QUAKE' || state === 'RISING' || state === 'AWAKE_IDLE',
    getState: () => state,
    toggleWake,
    update,
    reset,
    dispose,
  };
}
