/**
 * 《霓虹轨道冲刺 V2》L2 28 部件精雕反重力星际梭艇系统：
 * - 3 套可实时切换涂装（冰刃 Interceptor / 赤隼 Striker / 幻影 Phantom）
 * - 全部薄翼面使用正行列式闭口盒体顶点变形，无缺失顶盖与负行列式绕序翻转（C06 / R3.4）
 * - 座舱使用 clearcoat + opacity + 离线 PMREM（禁用高耗 transmission，R3.3）
 * - 正面纯菲涅耳透明护盾/过载椭球保机身原漆不被洗白（C02）
 * - 双喷口真线性 RGB FrontSide 离子尾焰带马赫激波环防溢白（C07）
 */

import * as THREE from 'three';
import { CRAFTS } from './constants.js';
import { configureAlphaSafeBlending } from './renderer.js';
import { sampleTrackBend } from './trackMath.js';

/** 创建顶点变形闭口流线刀翼（左右对称均保持正行列式绕序，杜绝负缩放翻面） */
function createSweptWingGeo(side) {
  const geo = new THREE.BoxGeometry(0.68, 0.085, 1.46, 3, 1, 4);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    // outT ∈ [0, 1]：0 为翼根内缘，1 为翼尖外缘
    const outT = THREE.MathUtils.clamp((x * side + 0.34) / 0.68, 0, 1);
    // 前掠刀锋轮廓：翼尖前探并削薄后缘，翼尖略微下压再衔接上扬小翼
    const chordScale = THREE.MathUtils.lerp(1.0, 0.42, outT);
    const sweepZ = -outT * 0.44;
    const thickScale = THREE.MathUtils.lerp(1.0, 0.44, outT);
    const dihedralY = -outT * 0.055;
    // 翼型前厚后尖
    const edgeTaper = z > 0.35 ? 0.55 : 1.0;
    pos.setXYZ(
      i,
      x,
      y * thickScale * edgeTaper + dihedralY,
      z * chordScale + sweepZ,
    );
  }
  geo.computeVertexNormals();
  return geo;
}

/** 创建可动偏航斜垂尾闭口翼片 */
function createTailFinGeo(side) {
  const geo = new THREE.BoxGeometry(0.065, 0.44, 0.68, 1, 2, 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const topT = THREE.MathUtils.clamp((y + 0.22) / 0.44, 0, 1);
    const zShifted = z * THREE.MathUtils.lerp(1.0, 0.46, topT) + topT * 0.24;
    const xCant = x + side * topT * 0.16;
    pos.setXYZ(i, xCant, y + 0.22, zShifted);
  }
  geo.computeVertexNormals();
  return geo;
}

/** 创建流线梭艇主机身闭口壳体（前尖后宽、腰身收束） */
function createFuselageGeo() {
  const geo = new THREE.BoxGeometry(0.68, 0.36, 2.55, 2, 2, 10);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    // noseT=0 在机鼻(z=-1.275), noseT=1 在机尾(z=+1.275)
    const t = THREE.MathUtils.clamp((z + 1.275) / 2.55, 0, 1);
    const wProfile = t < 0.38
      ? THREE.MathUtils.lerp(0.18, 1.0, Math.pow(t / 0.38, 0.72))
      : THREE.MathUtils.lerp(1.0, 0.78, (t - 0.38) / 0.62);
    const hProfile = t < 0.35
      ? THREE.MathUtils.lerp(0.26, 1.0, t / 0.35)
      : THREE.MathUtils.lerp(1.0, 0.68, (t - 0.35) / 0.65);
    // 顶部收脊成多面切角隐身机身
    const topBevel = y > 0 ? 0.78 : 1.0;
    pos.setXYZ(i, x * wProfile * topBevel, y * hProfile, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/** C02：正面纯菲涅耳护盾/过载椭球 Shader（中心透明<=0.06，完整保留机身原漆） */
const FRESNEL_SHIELD_VERT = /* glsl */ `
varying vec3 vViewNormal;
varying vec3 vViewDir;
varying vec3 vLocalPos;
void main() {
  vLocalPos = position;
  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
  vViewNormal = normalize(normalMatrix * normal);
  vViewDir = normalize(-mvPos.xyz);
  gl_Position = projectionMatrix * mvPos;
}
`;

const FRESNEL_SHIELD_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uColorLinear;
uniform vec3 uRimLinear;
uniform float uOpacity;
uniform float uTime;
varying vec3 vViewNormal;
varying vec3 vViewDir;
varying vec3 vLocalPos;

void main() {
  float ndv = clamp(dot(normalize(vViewNormal), normalize(vViewDir)), 0.0, 1.0);
  float fresnel = pow(1.0 - ndv, 3.1);
  // 细微纵向能量流动波纹，中心透明 <=0.08 严守保漆色红线（C02）
  float scan = 0.88 + 0.12 * sin(vLocalPos.z * 11.0 - uTime * 9.0);
  float alpha = clamp((0.014 + fresnel * 0.88) * scan * uOpacity, 0.0, 0.90);
  vec3 col = mix(uColorLinear, uRimLinear, fresnel) * (0.28 + fresnel * 2.15) * scan;
  gl_FragColor = vec4(col, alpha);
}
`;

/** C07：真线性 RGB FrontSide 离子推进器尾焰（内置马赫激波环脉动，防双面溢白） */
const PLASMA_FLAME_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vViewNormal;
varying vec3 vViewDir;
void main() {
  vUv = uv;
  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
  vViewNormal = normalize(normalMatrix * normal);
  vViewDir = normalize(-mvPos.xyz);
  gl_Position = projectionMatrix * mvPos;
}
`;

const PLASMA_FLAME_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uCoreLinear;
uniform vec3 uOuterLinear;
uniform float uTime;
uniform float uThrottle;
varying vec2 vUv;
varying vec3 vViewNormal;
varying vec3 vViewDir;

void main() {
  // ConeGeometry: vUv.y = 1 在尾部喷口根部，vUv.y = 0 在尖端
  float rootT = clamp(vUv.y, 0.0, 1.0);
  float ndv = clamp(abs(dot(normalize(vViewNormal), normalize(vViewDir))), 0.0, 1.0);

  // 马赫激波亮结与暗腰清晰交替
  float mach = 0.72 + 0.28 * sin(rootT * 24.0 + uTime * 34.0);
  float flicker = 0.92 + 0.08 * sin(uTime * 52.0 + rootT * 7.0);

  float coreMix = pow(rootT, 1.35) * pow(ndv, 0.65);
  vec3 col = mix(uOuterLinear, uCoreLinear, clamp(coreMix * 1.15, 0.0, 1.0));
  // 控制线性峰值在 HDR 安全区间，保留清晰色相层次绝不冲成死白
  float intensity = (0.7 + uThrottle * 0.95) * mach * flicker * pow(rootT, 0.85);
  float alpha = clamp(pow(rootT, 0.72) * (0.28 + 0.72 * ndv) * (0.65 + uThrottle * 0.35), 0.0, 0.95);
  gl_FragColor = vec4(col * intensity, alpha);
}
`;

export function createCraftRig(scene, initialVariant = 'interceptor') {
  const root = new THREE.Group();
  const bodyTilt = new THREE.Group();
  root.add(bodyTilt);
  scene.add(root);

  const disposables = [];
  const trackGeo = (g) => { disposables.push(g); return g; };
  const trackMat = (m) => { disposables.push(m); return m; };

  // 核心 PBR 材质组（切换涂装只改颜色，零重分配）
  const primaryMat = trackMat(new THREE.MeshPhysicalMaterial({
    color: '#38bdf8',
    metalness: 0.66,
    roughness: 0.24,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.15,
  }));

  const secondaryMat = trackMat(new THREE.MeshPhysicalMaterial({
    color: '#e2e8f0',
    metalness: 0.58,
    roughness: 0.28,
    clearcoat: 0.8,
    clearcoatRoughness: 0.14,
    envMapIntensity: 1.05,
  }));

  const darkCarbonMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#111622',
    metalness: 0.72,
    roughness: 0.36,
    envMapIntensity: 0.85,
  }));

  const titaniumMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#8e9bb0',
    metalness: 0.92,
    roughness: 0.22,
    envMapIntensity: 1.32,
  }));

  const neonTrimMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#0b1826',
    emissive: new THREE.Color('#22d3ee'),
    emissiveIntensity: 2.4,
    roughness: 0.18,
    metalness: 0.15,
  }));

  // 座舱：禁用昂贵 transmission，用 clearcoat + opacity + 离线 PMREM 反射（R3.3）
  const canopyMat = trackMat(new THREE.MeshPhysicalMaterial({
    color: '#0b2948',
    metalness: 0.12,
    roughness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    transparent: true,
    opacity: 0.68,
    envMapIntensity: 1.6,
  }));

  const holoCoreMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#091524',
    emissive: new THREE.Color('#38bdf8'),
    emissiveIntensity: 2.1,
    roughness: 0.2,
  }));

  const addPart = (geo, mat, pos = [0, 0, 0], rot = [0, 0, 0], parent = bodyTilt) => {
    const mesh = new THREE.Mesh(trackGeo(geo), mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    parent.add(mesh);
    return mesh;
  };

  // --- 28 个精雕独立组件装配（总包络 1.68 × 0.72 × 2.85m） ---
  // 1-2. 主机身与底部重装龙骨
  addPart(createFuselageGeo(), primaryMat, [0, 0.26, 0.04]);
  addPart(new THREE.BoxGeometry(0.46, 0.12, 2.05), darkCarbonMat, [0, 0.09, 0.1]);

  // 3-4. 尖锥机鼻与双体分叉前导流棱（Wipeout 经典双叉鼻翼）
  const noseGeo = new THREE.ConeGeometry(0.16, 0.72, 6);
  noseGeo.rotateX(-Math.PI / 2);
  addPart(noseGeo, secondaryMat, [0, 0.24, -1.36]);
  addPart(new THREE.CylinderGeometry(0.015, 0.025, 0.34, 8).rotateX(Math.PI / 2), neonTrimMat, [0, 0.24, -1.68]);

  // 5-8. 左右双体前装甲叉臂 + 进气导流腮
  for (const side of [-1, 1]) {
    addPart(new THREE.BoxGeometry(0.15, 0.13, 0.96), secondaryMat, [side * 0.25, 0.22, -0.78], [0.04, side * -0.1, 0]);
    addPart(new THREE.BoxGeometry(0.18, 0.16, 0.78), darkCarbonMat, [side * 0.37, 0.24, -0.14], [0, side * -0.08, 0]);
    // 9-10. 进气道内部荧光导流栅
    addPart(new THREE.BoxGeometry(0.06, 0.08, 0.16), neonTrimMat, [side * 0.38, 0.24, -0.52]);
    // 11-12. 前掠主刀翼
    addPart(createSweptWingGeo(side), primaryMat, [side * 0.56, 0.22, 0.32]);
    // 13-14. 刀翼前缘高光霓虹导流条
    addPart(new THREE.BoxGeometry(0.56, 0.035, 0.07), neonTrimMat, [side * 0.58, 0.22, -0.12], [0, side * 0.44, side * -0.06]);
    // 15-16. 上扬翼尖小翼
    addPart(new THREE.BoxGeometry(0.055, 0.24, 0.44), secondaryMat, [side * 0.86, 0.29, 0.22], [0.18, 0, side * -0.26]);
  }

  // 17-19. 透明清漆流线座舱罩、金属框架脊与内部全息仪表核
  const canopyGeo = new THREE.SphereGeometry(0.28, 20, 14);
  canopyGeo.scale(0.88, 0.68, 2.45);
  addPart(canopyGeo, canopyMat, [0, 0.42, -0.16]);
  addPart(new THREE.BoxGeometry(0.20, 0.08, 0.52), holoCoreMat, [0, 0.37, -0.22]);
  addPart(new THREE.BoxGeometry(0.04, 0.16, 0.95), darkCarbonMat, [0, 0.51, -0.18], [0.08, 0, 0]);

  // 20-21. 背部超导进气脊鳍 + 可抬升重力砸地减速翼
  addPart(new THREE.BoxGeometry(0.14, 0.16, 0.92), secondaryMat, [0, 0.44, 0.56], [-0.08, 0, 0]);
  const airbrakePivot = new THREE.Group();
  airbrakePivot.position.set(0, 0.48, 0.82);
  bodyTilt.add(airbrakePivot);
  addPart(new THREE.BoxGeometry(0.32, 0.04, 0.38), darkCarbonMat, [0, 0.02, 0.16], [0, 0, 0], airbrakePivot);

  // 22-23. 左右可动偏航垂尾（切道实时摆动）
  const leftFinPivot = new THREE.Group();
  leftFinPivot.position.set(-0.34, 0.34, 0.78);
  bodyTilt.add(leftFinPivot);
  addPart(createTailFinGeo(-1), secondaryMat, [0, 0, 0], [0, 0, 0], leftFinPivot);

  const rightFinPivot = new THREE.Group();
  rightFinPivot.position.set(0.34, 0.34, 0.78);
  bodyTilt.add(rightFinPivot);
  addPart(createTailFinGeo(1), secondaryMat, [0, 0, 0], [0, 0, 0], rightFinPivot);

  // 24-27. 双后置钛金矢量喷口环 + 内部自发光炙热燃烧室核 + 外缘加力环
  const nozzleOuterGeo = new THREE.CylinderGeometry(0.145, 0.17, 0.34, 14);
  nozzleOuterGeo.rotateX(Math.PI / 2);
  const nozzleCoreMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#ff4d2a',
    emissive: new THREE.Color('#ff8c2e'),
    emissiveIntensity: 2.6,
    roughness: 0.2,
  }));
  const nozzleCoreGeo = new THREE.CircleGeometry(0.115, 14);
  const nozzleRingGeo = new THREE.TorusGeometry(0.125, 0.024, 8, 18);
  for (const side of [-1, 1]) {
    addPart(nozzleOuterGeo.clone(), titaniumMat, [side * 0.20, 0.24, 1.24]);
    addPart(nozzleCoreGeo.clone(), nozzleCoreMat, [side * 0.20, 0.24, 1.38]);
    addPart(nozzleRingGeo.clone(), neonTrimMat, [side * 0.20, 0.24, 1.40]);
  }
  nozzleOuterGeo.dispose();
  nozzleCoreGeo.dispose();
  nozzleRingGeo.dispose();

  // 28. 腹底 4 组反重力磁浮发光投影环
  const hoverRingGeo = new THREE.TorusGeometry(0.11, 0.018, 8, 16);
  hoverRingGeo.rotateX(Math.PI / 2);
  for (const pos of [[-0.22, 0.03, -0.45], [0.22, 0.03, -0.45], [-0.24, 0.03, 0.52], [0.24, 0.03, 0.52]]) {
    addPart(hoverRingGeo.clone(), neonTrimMat, pos);
  }
  hoverRingGeo.dispose();

  // 精确翼尖流光条带锚点（供 vfxPool 读取世界坐标）
  const leftWingTip = new THREE.Object3D();
  leftWingTip.position.set(-0.87, 0.36, 0.42);
  bodyTilt.add(leftWingTip);

  const rightWingTip = new THREE.Object3D();
  rightWingTip.position.set(0.87, 0.36, 0.42);
  bodyTilt.add(rightWingTip);

  // C07：双矢量喷口真线性 RGB FrontSide 离子尾焰（外焰 + 内激波核）
  const flameOuterGeo = trackGeo(new THREE.ConeGeometry(0.15, 1.85, 14, 1, true));
  flameOuterGeo.rotateX(Math.PI / 2);
  flameOuterGeo.translate(0, 0, 0.925);

  const flameCoreGeo = trackGeo(new THREE.ConeGeometry(0.085, 1.25, 12, 1, true));
  flameCoreGeo.rotateX(Math.PI / 2);
  flameCoreGeo.translate(0, 0, 0.625);

  const flameMat = trackMat(configureAlphaSafeBlending(new THREE.ShaderMaterial({
    vertexShader: PLASMA_FLAME_VERT,
    fragmentShader: PLASMA_FLAME_FRAG,
    uniforms: {
      uCoreLinear: { value: new THREE.Vector3(...CRAFTS.interceptor.flameCoreLinear) },
      uOuterLinear: { value: new THREE.Vector3(...CRAFTS.interceptor.flameOuterLinear) },
      uTime: { value: 0 },
      uThrottle: { value: 0.6 },
    },
    side: THREE.FrontSide, // C07 硬红线：FrontSide 防双面加色冲白
  }), 'additive'));

  const flameMeshes = [];
  for (const side of [-1, 1]) {
    const outer = new THREE.Mesh(flameOuterGeo, flameMat);
    outer.position.set(side * 0.20, 0.24, 1.38);
    bodyTilt.add(outer);

    const core = new THREE.Mesh(flameCoreGeo, flameMat);
    core.position.set(side * 0.20, 0.24, 1.39);
    bodyTilt.add(core);
    flameMeshes.push(outer, core);
  }

  // C02/C05：完整包裹全翼展、双斜垂尾顶端与机鼻探针外包盒（外扩 >12%）的正面纯菲涅耳护盾椭球
  const shieldGeo = trackGeo(new THREE.SphereGeometry(1.0, 28, 20));
  shieldGeo.scale(1.22, 0.68, 2.18);
  const shieldMat = trackMat(configureAlphaSafeBlending(new THREE.ShaderMaterial({
    vertexShader: FRESNEL_SHIELD_VERT,
    fragmentShader: FRESNEL_SHIELD_FRAG,
    uniforms: {
      uColorLinear: { value: new THREE.Vector3(0.04, 0.72, 0.85) },
      uRimLinear: { value: new THREE.Vector3(0.28, 1.0, 0.92) },
      uOpacity: { value: 0.0 },
      uTime: { value: 0 },
    },
    side: THREE.FrontSide, // C02 硬红线：仅正面，中心透明 <=0.1 保机身原漆
  }), 'additive'));
  const shieldMesh = new THREE.Mesh(shieldGeo, shieldMat);
  shieldMesh.position.set(0, 0.39, -0.08);
  shieldMesh.visible = false;
  bodyTilt.add(shieldMesh);

  let currentCraft = CRAFTS[initialVariant] || CRAFTS.interceptor;
  const _odCoreLin = new THREE.Vector3(1.0, 0.86, 0.42);
  const _odOuterLin = new THREE.Vector3(1.0, 0.30, 0.02);
  const _baseCoreLin = new THREE.Vector3();
  const _baseOuterLin = new THREE.Vector3();
  const _shieldColorNormal = new THREE.Vector3(0.03, 0.78, 0.62);
  const _shieldRimNormal = new THREE.Vector3(0.22, 1.0, 0.88);
  const _shieldColorOd = new THREE.Vector3(0.18, 0.84, 1.0);
  const _shieldRimOd = new THREE.Vector3(1.0, 0.72, 0.14);
  const _tmpAccentCol = new THREE.Color();
  const _tmpOdThrusterCol = new THREE.Color('#fbbf24');
  const _bend = {};

  function setCraftVariant(craftId) {
    const spec = CRAFTS[craftId] || CRAFTS.interceptor;
    currentCraft = spec;
    primaryMat.color.set(spec.primaryHex);
    secondaryMat.color.set(spec.secondaryHex);
    canopyMat.color.set(spec.canopyHex);
    neonTrimMat.emissive.set(spec.accentHex);
    holoCoreMat.emissive.set(spec.emissiveHex);
    _tmpAccentCol.set(spec.accentHex);
    _baseCoreLin.set(...spec.flameCoreLinear);
    _baseOuterLin.set(...spec.flameOuterLinear);
    flameMat.uniforms.uCoreLinear.value.copy(_baseCoreLin);
    flameMat.uniforms.uOuterLinear.value.copy(_baseOuterLin);
  }

  setCraftVariant(initialVariant);

  function update(physState, scrollDist, time, thrusterLight) {
    sampleTrackBend(0, scrollDist, _bend);
    const cb = Math.cos(_bend.bankAngle);
    const sb = Math.sin(_bend.bankAngle);

    // 梭艇悬浮微呼吸（触地滑行时轻轻起伏）
    const idleBob = physState.hoverY <= 0.02 ? Math.sin(time * 6.4) * 0.035 : 0;
    const xL = physState.x;
    const yL = physState.baseHover + physState.hoverY + idleBob;

    root.position.set(
      _bend.dx + xL * cb + yL * sb,
      _bend.dy - xL * sb + yL * cb,
      0,
    );

    // 机身压弯侧倾（28°）+ 同向偏航（机鼻朝 -Z，右倾 steerRoll<0 时绕 Y 负转朝右）+ 跃升俯仰
    const pitch = THREE.MathUtils.clamp(physState.velY * 0.017, -0.34, 0.34);
    bodyTilt.rotation.set(pitch, physState.steerRoll * 0.18, -_bend.bankAngle + physState.steerRoll);

    // 偏航垂尾随切道角偏转，重力砸地时背部减速翼瞬间抬起
    const yawDeflect = THREE.MathUtils.clamp(physState.steerRoll * 0.55, -0.32, 0.32);
    leftFinPivot.rotation.y = yawDeflect;
    rightFinPivot.rotation.y = yawDeflect;
    airbrakePivot.rotation.x = physState.isSlamming ? 0.65 : (physState.overdriveMix > 0.1 ? 0.14 : 0.0);

    // 更新 C07 真线性尾焰（随航速与过载拉长并平滑转向炽金橙）
    const od = physState.overdriveMix || 0;
    const throttle = THREE.MathUtils.clamp(0.42 + physState.speedNorm * 0.55 + od * 0.55, 0.3, 1.5);
    flameMat.uniforms.uTime.value = time;
    flameMat.uniforms.uThrottle.value = throttle;
    flameMat.uniforms.uCoreLinear.value.lerpVectors(_baseCoreLin, _odCoreLin, od);
    flameMat.uniforms.uOuterLinear.value.lerpVectors(_baseOuterLin, _odOuterLin, od);

    const flameLen = 0.85 + throttle * 0.62 + Math.sin(time * 42) * 0.06;
    for (let i = 0; i < flameMeshes.length; i++) {
      flameMeshes[i].scale.set(1 + od * 0.18, 1 + od * 0.18, flameLen);
    }

    // 同步喷口动态点光源位置与色温（照亮碳纤轨面形成高光斑）
    if (thrusterLight) {
      thrusterLight.position.set(root.position.x, root.position.y + 0.32, 1.7);
      thrusterLight.intensity = 5.2 + throttle * 3.8;
      if (od > 0.05) {
        thrusterLight.color.lerpColors(_tmpAccentCol, _tmpOdThrusterCol, od);
      } else {
        thrusterLight.color.copy(_tmpAccentCol);
      }
    }

    // 更新 C02 护盾与过载力场椭球
    const showShield = physState.shieldActive || od > 0.02 || physState.graceInvulnTimer > 0;
    shieldMesh.visible = showShield;
    if (showShield) {
      shieldMat.uniforms.uTime.value = time;
      if (od > 0.02) {
        shieldMat.uniforms.uColorLinear.value.copy(_shieldColorOd);
        shieldMat.uniforms.uRimLinear.value.copy(_shieldRimOd);
        shieldMat.uniforms.uOpacity.value = 0.25 + od * 0.72;
      } else if (physState.shieldActive) {
        shieldMat.uniforms.uColorLinear.value.copy(_shieldColorNormal);
        shieldMat.uniforms.uRimLinear.value.copy(_shieldRimNormal);
        shieldMat.uniforms.uOpacity.value = 0.78 + Math.sin(time * 5.2) * 0.12;
      } else {
        // 过载结束 0.6s 脱险无敌保护淡脉冲
        shieldMat.uniforms.uColorLinear.value.copy(_shieldColorOd);
        shieldMat.uniforms.uRimLinear.value.copy(_shieldRimNormal);
        shieldMat.uniforms.uOpacity.value = 0.45 * (0.5 + 0.5 * Math.sin(time * 24.0));
      }
    }

    root.updateMatrixWorld(true);
  }

  function getWingTipWorldPositions(outLeft, outRight) {
    leftWingTip.getWorldPosition(outLeft);
    rightWingTip.getWorldPosition(outRight);
  }

  function dispose() {
    for (const item of disposables) item.dispose();
  }

  return {
    root,
    setCraftVariant,
    getCraftSpec: () => currentCraft,
    update,
    getWingTipWorldPositions,
    warmupTargets: [root, shieldMesh, ...flameMeshes],
    dispose,
  };
}
