/**
 * 五类立体倒角晶砖机关、接触暗影、六色胶囊、双联激光与棱镜哨兵 Boss 多部件资产模块。
 */

import * as THREE from 'three';
import {
  BRICK_WIDTH,
  BRICK_HEIGHT,
  BRICK_DEPTH,
  BRICK_BEVEL,
  BRICK_KIND,
  BUMPER_RADIUS,
  BUMPER_HEIGHT,
  MAX_BRICKS,
  MAX_BUMPERS,
  MAX_CAPSULES,
  MAX_LASERS,
  MAX_SPLIT_BEAMS,
  MAX_HAZARDS,
  SPECTRAL_HEX,
  CAPSULE_TYPES,
  BOSS_CORE_RADIUS,
  BOSS_ORBIT_RADIUS,
  BOSS_BLADE_HALF_W,
  BOSS_BLADE_HALF_D,
  BOSS_SHIELD_RX,
  BOSS_SHIELD_RY,
  BOSS_SHIELD_RZ,
} from './constants.js';
import { configureAlphaSafeBlending } from './renderer.js';

/** 构造带立体倒角切面的多面晶砖几何体（底部居中对齐于 y=0） */
function createBeveledBrickGeo(w, h, d, bevel) {
  const hw = w * 0.5 - bevel;
  const hd = d * 0.5 - bevel;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hd);
  shape.lineTo(hw, -hd);
  shape.lineTo(hw + bevel * 0.55, -hd + bevel * 0.55);
  shape.lineTo(hw + bevel * 0.55, hd - bevel * 0.55);
  shape.lineTo(hw, hd);
  shape.lineTo(-hw, hd);
  shape.lineTo(-hw - bevel * 0.55, hd - bevel * 0.55);
  shape.lineTo(-hw - bevel * 0.55, -hd + bevel * 0.55);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.08, h - bevel * 2),
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: bevel,
    bevelThickness: bevel,
  });
  geo.rotateX(-Math.PI / 2);
  geo.center();
  return geo;
}

/** 构造带倒角切面的三角分光棱镜几何体 */
function createTriPrismGeo(w, h, d, bevel) {
  const hw = w * 0.44;
  const hd = d * 0.46;
  const shape = new THREE.Shape();
  shape.moveTo(0, -hd);
  shape.lineTo(hw, hd);
  shape.lineTo(-hw, hd);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.1, h - bevel * 1.6),
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: bevel * 0.85,
    bevelThickness: bevel * 0.85,
  });
  geo.rotateX(-Math.PI / 2);
  geo.center();
  return geo;
}

/** 构造超新星砖暗曜镂空护框（保留中空展示旋转红金核） */
function createSupernovaFrameGeo(w, h, d, bevel) {
  const hw = w * 0.5 - bevel * 0.6;
  const hd = d * 0.5 - bevel * 0.6;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hd);
  shape.lineTo(hw, -hd);
  shape.lineTo(hw, hd);
  shape.lineTo(-hw, hd);
  shape.closePath();

  const hole = new THREE.Path();
  const iw = hw * 0.54;
  const id = hd * 0.50;
  hole.moveTo(-iw, -id);
  hole.lineTo(iw, -id);
  hole.lineTo(iw, id);
  hole.lineTo(-iw, id);
  hole.closePath();
  shape.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: h * 0.62,
    bevelEnabled: true,
    bevelSegments: 1,
    steps: 1,
    bevelSize: bevel * 0.65,
    bevelThickness: bevel * 0.65,
  });
  geo.rotateX(-Math.PI / 2);
  geo.center();
  return geo;
}

/** 生成离屏程序化亮白分支裂纹纹理（供钛银加固砖受损层使用） */
function createCrackTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 256, 128);

  const drawCrack = (pts, width, alpha) => {
    ctx.strokeStyle = `rgba(248, 250, 252, ${alpha})`;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i += 1) {
      ctx.lineTo(pts[i][0], pts[i][1]);
    }
    ctx.stroke();
  };

  // 外层柔和微辉光 + 内层锐利炽白裂纹
  const branches = [
    [[24, 18], [76, 48], [130, 62], [186, 40], [234, 72]],
    [[76, 48], [62, 92], [44, 114]],
    [[130, 62], [148, 98], [176, 116]],
    [[186, 40], [202, 16]],
    [[118, 22], [130, 62]],
  ];
  for (const b of branches) drawCrack(b, 6.5, 0.32);
  for (const b of branches) drawCrack(b, 2.6, 0.95);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** 构造棱镜哨兵 Boss 楔形倒角钛银护盾扇叶几何体（与矩形晶砖形态彻底区分） */
function createWedgeBladeGeo(halfW, height, halfD) {
  const shape = new THREE.Shape();
  shape.moveTo(-halfW * 0.72, -halfD);
  shape.lineTo(halfW * 0.72, -halfD);
  shape.lineTo(halfW, 0.02);
  shape.lineTo(halfW * 0.48, halfD);
  shape.lineTo(-halfW * 0.48, halfD);
  shape.lineTo(-halfW, 0.02);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height * 0.72,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: 0.055,
    bevelThickness: 0.055,
  });
  geo.rotateX(-Math.PI / 2);
  geo.center();
  return geo;
}

/** 生成砖块底面柔边接触阴影贴图，消除晶砖浮空感 */
function createContactShadowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(64, 32, 8, 64, 32, 60);
  grad.addColorStop(0, 'rgba(2, 4, 12, 0.85)');
  grad.addColorStop(0.65, 'rgba(2, 4, 12, 0.45)');
  grad.addColorStop(1, 'rgba(2, 4, 12, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/** 生成分光棱镜扇形彩虹色散面片贴图（红/绿/青 22° 扇光，远近景清晰可读） */
function createPrismFanTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);
  const bands = [
    { x0: 64, y0: 14, x1: 18, y1: 120, col: 'rgba(255, 78, 138, 0.92)' },
    { x0: 64, y0: 14, x1: 64, y1: 124, col: 'rgba(52, 211, 153, 0.92)' },
    { x0: 64, y0: 14, x1: 110, y1: 120, col: 'rgba(56, 189, 248, 0.92)' },
  ];
  for (const b of bands) {
    const g = ctx.createLinearGradient(b.x0, b.y0, b.x1, b.y1);
    g.addColorStop(0, b.col);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.strokeStyle = g;
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(b.x0, b.y0);
    ctx.lineTo(b.x1, b.y1);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** 为晶体外罩注入克制视角菲涅耳棱边高亮（降强度保金砖高饱和，不洗白） */
function patchCrystalFresnel(mat) {
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <dithering_fragment>',
      `
      vec3 cViewDir = normalize(vViewPosition);
      float cFres = pow(1.0 - max(dot(normalize(normal), cViewDir), 0.0), 3.0);
      gl_FragColor.rgb += diffuseColor.rgb * cFres * 0.42;
      #include <dithering_fragment>
      `,
    );
  };
  return mat;
}

// 棱镜哨兵 Boss 正面纯菲涅耳护盾着色器（C02 中心透明 <= 0.06，C05 外扩 17.7%，R4.3 Alpha 保护）
const BOSS_SHIELD_VERT = /* glsl */ `
varying vec3 vNormalView;
varying vec3 vViewPos;
varying vec3 vLocalPos;
void main() {
  vLocalPos = position;
  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
  vViewPos = -mvPos.xyz;
  vNormalView = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * mvPos;
}
`;

const BOSS_SHIELD_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uOpacity;
uniform float uHitFlash;
uniform vec3 uColor;
varying vec3 vNormalView;
varying vec3 vViewPos;
varying vec3 vLocalPos;

float hexGrid(vec2 p) {
  vec2 r = vec2(1.0, 1.73205);
  vec2 h = r * 0.5;
  vec2 a = mod(p, r) - h;
  vec2 b = mod(p - h, r) - h;
  vec2 gv = dot(a, a) < dot(b, b) ? a : b;
  float edge = max(abs(gv.x), dot(abs(gv), normalize(r)));
  return smoothstep(0.42, 0.49, edge);
}

void main() {
  vec3 N = normalize(vNormalView);
  vec3 V = normalize(vViewPos);
  float ndv = max(dot(N, V), 0.0);
  float fresnel = pow(1.0 - ndv, 3.8);

  // 六边形受击能量网格（平时极微弱，受击时显现清脆六边闪纹）
  float ang = atan(vLocalPos.z, vLocalPos.x);
  vec2 hexUv = vec2(ang * 3.2, vLocalPos.y * 4.5 + uTime * 0.35);
  float hex = hexGrid(hexUv);

  // C02：中心 alpha 严格 <= 0.06 消除青雾遮挡，边缘清晰发亮
  float baseAlpha = mix(0.012, 0.62, fresnel) + hex * (0.025 + uHitFlash * 0.30) * (0.15 + 0.85 * fresnel);
  float alpha = clamp(baseAlpha * uOpacity, 0.0, 0.72);
  vec3 col = mix(uColor, vec3(0.95, 0.98, 1.0), uHitFlash * 0.38) * (0.95 + fresnel * 0.35);
  gl_FragColor = vec4(col, alpha);
}
`;

export function createBricksAndBoss(scene) {
  const root = new THREE.Group();
  scene.add(root);

  const disposables = [];
  const track = (item) => {
    disposables.push(item);
    return item;
  };

  // --- 0. 砖块底面柔边接触阴影池（消除浮空感，仅占 1 DC）---
  const contactShadowTex = track(createContactShadowTexture());
  const contactShadowGeo = track(new THREE.PlaneGeometry(BRICK_WIDTH * 1.18, BRICK_DEPTH * 1.24));
  contactShadowGeo.rotateX(-Math.PI / 2);
  const contactShadowMat = track(configureAlphaSafeBlending(new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    opacity: 0.42,
  }), 'normal'));
  const contactShadowInst = track(new THREE.InstancedMesh(contactShadowGeo, contactShadowMat, MAX_BRICKS));
  contactShadowInst.frustumCulled = false;
  contactShadowInst.renderOrder = 0;
  contactShadowInst.count = 0;
  root.add(contactShadowInst);

  // --- 1. 标准折射晶砖（外透晶罩 + 内悬八面体发光核，零 transmission）---
  const brickGeo = track(createBeveledBrickGeo(BRICK_WIDTH, BRICK_HEIGHT, BRICK_DEPTH, BRICK_BEVEL));
  const coreOctGeo = track(new THREE.OctahedronGeometry(0.24, 0));

  const stdCoreMat = track(new THREE.MeshBasicMaterial({
    color: '#ffffff',
  }));
  const stdCoreInst = track(new THREE.InstancedMesh(coreOctGeo, stdCoreMat, MAX_BRICKS));
  stdCoreInst.frustumCulled = false;
  stdCoreInst.renderOrder = 1;
  stdCoreInst.count = 0;
  root.add(stdCoreInst);

  const stdShellMat = track(patchCrystalFresnel(configureAlphaSafeBlending(new THREE.MeshPhysicalMaterial({
    color: '#ffffff',
    roughness: 0.24,
    metalness: 0.08,
    clearcoat: 0.85,
    clearcoatRoughness: 0.14,
    iridescence: 0.55,
    iridescenceIOR: 1.36,
    opacity: 0.84,
    envMapIntensity: 0.88,
  }), 'normal')));
  const stdShellInst = track(new THREE.InstancedMesh(brickGeo, stdShellMat, MAX_BRICKS));
  stdShellInst.frustumCulled = false;
  stdShellInst.renderOrder = 2;
  stdShellInst.count = 0;
  root.add(stdShellInst);

  // --- 2. 钛银加固砖（2-3 击）+ 亮白分支裂纹覆盖层 ---
  const tiMat = track(new THREE.MeshPhysicalMaterial({
    color: '#cbd5e1',
    metalness: 0.88,
    roughness: 0.30,
    clearcoat: 0.42,
    clearcoatRoughness: 0.16,
    envMapIntensity: 1.15,
  }));
  const tiInst = track(new THREE.InstancedMesh(brickGeo, tiMat, MAX_BRICKS));
  tiInst.frustumCulled = false;
  tiInst.count = 0;
  root.add(tiInst);

  const crackTex = track(createCrackTexture());
  const crackGeo = track(new THREE.PlaneGeometry(BRICK_WIDTH * 0.92, BRICK_DEPTH * 0.90));
  crackGeo.rotateX(-Math.PI / 2);
  const crackMat = track(configureAlphaSafeBlending(new THREE.MeshBasicMaterial({
    map: crackTex,
    color: '#f8fafc',
    opacity: 0.92,
  }), 'additive'));
  const tiCrackInst = track(new THREE.InstancedMesh(crackGeo, crackMat, MAX_BRICKS));
  tiCrackInst.frustumCulled = false;
  tiCrackInst.renderOrder = 3;
  tiCrackInst.count = 0;
  root.add(tiCrackInst);

  // --- 3. 透明三角分光棱镜 + 内部 RGB 三道分光核线 ---
  const triGeo = track(createTriPrismGeo(BRICK_WIDTH, BRICK_HEIGHT * 1.08, BRICK_DEPTH * 1.12, 0.07));
  const triMat = track(patchCrystalFresnel(configureAlphaSafeBlending(new THREE.MeshPhysicalMaterial({
    color: '#a5f3fc',
    roughness: 0.08,
    metalness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    iridescence: 1.0,
    iridescenceIOR: 1.48,
    opacity: 0.55,
    envMapIntensity: 1.2,
  }), 'normal')));
  const splitterInst = track(new THREE.InstancedMesh(triGeo, triMat, MAX_BRICKS));
  splitterInst.frustumCulled = false;
  splitterInst.renderOrder = 2;
  splitterInst.count = 0;
  root.add(splitterInst);

  const rgbBeamGeo = track(new THREE.BoxGeometry(0.085, 0.085, BRICK_DEPTH * 0.72));
  const rgbBeamMat = track(new THREE.MeshBasicMaterial({ color: '#ffffff' }));
  const splitterRgbInst = track(new THREE.InstancedMesh(rgbBeamGeo, rgbBeamMat, MAX_BRICKS * 3));
  splitterRgbInst.frustumCulled = false;
  splitterRgbInst.renderOrder = 1;
  splitterRgbInst.count = 0;
  root.add(splitterRgbInst);

  // 分光棱镜扇形色散光束（22° RGB 扇面，远近景清晰可读）
  const fanTex = track(createPrismFanTexture());
  const fanGeo = track(new THREE.PlaneGeometry(BRICK_WIDTH * 1.12, BRICK_DEPTH * 1.48));
  fanGeo.rotateX(-Math.PI / 2);
  const fanMat = track(configureAlphaSafeBlending(new THREE.MeshBasicMaterial({
    map: fanTex,
    opacity: 0.56,
    side: THREE.DoubleSide,
  }), 'additive'));
  const splitterFanInst = track(new THREE.InstancedMesh(fanGeo, fanMat, MAX_BRICKS));
  splitterFanInst.frustumCulled = false;
  splitterFanInst.renderOrder = 3;
  splitterFanInst.count = 0;
  root.add(splitterFanInst);

  // --- 4. 爆能超新星砖（钛黑暗金护框 + 炽橙发光描边环 + 大尺寸 1.0Hz 呼吸熔核，视觉层级高于普通砖）---
  const novaFrameGeo = track(createSupernovaFrameGeo(BRICK_WIDTH, BRICK_HEIGHT, BRICK_DEPTH, BRICK_BEVEL));
  const novaFrameMat = track(new THREE.MeshStandardMaterial({
    color: '#26232e',
    metalness: 0.74,
    roughness: 0.30,
    emissive: '#ff6a00',
    emissiveIntensity: 0.42,
  }));
  const novaFrameInst = track(new THREE.InstancedMesh(novaFrameGeo, novaFrameMat, MAX_BRICKS));
  novaFrameInst.frustumCulled = false;
  novaFrameInst.count = 0;
  root.add(novaFrameInst);

  // 超新星顶缘橙金发光描边环（彻底消除远景"暗空洞"倒挂感）
  const novaRimGeo = track(createSupernovaFrameGeo(BRICK_WIDTH * 1.02, 0.12, BRICK_DEPTH * 1.02, 0.03));
  const novaRimMat = track(new THREE.MeshStandardMaterial({
    color: '#ffb347',
    emissive: '#ff8a2a',
    emissiveIntensity: 1.25,
    roughness: 0.20,
    metalness: 0.20,
  }));
  const novaRimInst = track(new THREE.InstancedMesh(novaRimGeo, novaRimMat, MAX_BRICKS));
  novaRimInst.frustumCulled = false;
  novaRimInst.count = 0;
  root.add(novaRimInst);

  const novaCoreGeo = track(new THREE.IcosahedronGeometry(0.35, 0));
  const novaCoreMat = track(new THREE.MeshStandardMaterial({
    color: '#ffb347',
    emissive: '#ff7a1a',
    emissiveIntensity: 1.32,
    roughness: 0.18,
    metalness: 0.15,
  }));
  const novaCoreInst = track(new THREE.InstancedMesh(novaCoreGeo, novaCoreMat, MAX_BRICKS));
  novaCoreInst.frustumCulled = false;
  novaCoreInst.count = 0;
  root.add(novaCoreInst);

  // --- 5. 圆柱磁力霓虹碰柱（Bumper）---
  const bumperBodyGeo = track(new THREE.CylinderGeometry(BUMPER_RADIUS * 0.88, BUMPER_RADIUS, BUMPER_HEIGHT, 20));
  const bumperBodyMat = track(new THREE.MeshStandardMaterial({
    color: '#283566',
    metalness: 0.86,
    roughness: 0.28,
  }));
  const bumperBodyInst = track(new THREE.InstancedMesh(bumperBodyGeo, bumperBodyMat, MAX_BUMPERS));
  bumperBodyInst.frustumCulled = false;
  bumperBodyInst.count = 0;
  root.add(bumperBodyInst);

  const bumperRingGeo = track(new THREE.TorusGeometry(BUMPER_RADIUS * 0.98, 0.075, 10, 24));
  bumperRingGeo.rotateX(Math.PI / 2);
  const bumperRingMat = track(new THREE.MeshStandardMaterial({
    color: '#67e8f9',
    emissive: '#22d3ee',
    emissiveIntensity: 1.15,
    roughness: 0.18,
    metalness: 0.2,
  }));
  const bumperRingInst = track(new THREE.InstancedMesh(bumperRingGeo, bumperRingMat, MAX_BUMPERS));
  bumperRingInst.frustumCulled = false;
  bumperRingInst.count = 0;
  root.add(bumperRingInst);

  // --- 6. 六色立体下落能量胶囊（金属端环 + 发光晶体柱核）---
  const capCoreGeo = track(new THREE.OctahedronGeometry(0.32, 1));
  capCoreGeo.scale(1.38, 0.68, 0.68);
  const capCoreMat = track(new THREE.MeshBasicMaterial({
    color: '#ffffff',
  }));
  const capsuleCoreInst = track(new THREE.InstancedMesh(capCoreGeo, capCoreMat, MAX_CAPSULES));
  capsuleCoreInst.frustumCulled = false;
  capsuleCoreInst.count = 0;
  root.add(capsuleCoreInst);

  const capRingGeo = track(new THREE.TorusGeometry(0.34, 0.048, 8, 18));
  const capRingMat = track(new THREE.MeshStandardMaterial({
    color: '#e2e8f0',
    metalness: 0.9,
    roughness: 0.24,
  }));
  const capsuleRingInst = track(new THREE.InstancedMesh(capRingGeo, capRingMat, MAX_CAPSULES));
  capsuleRingInst.frustumCulled = false;
  capsuleRingInst.count = 0;
  root.add(capsuleRingInst);

  // --- 7. 双联赤红等离子激光（白芯 + 宽红辉双层光束）、分光光束与 Boss 红光干扰弹 ---
  const laserCoreGeo = track(new THREE.CylinderGeometry(0.042, 0.042, 1.32, 8));
  laserCoreGeo.rotateX(Math.PI / 2);
  const laserCoreMat = track(configureAlphaSafeBlending(new THREE.MeshBasicMaterial({
    color: '#fff0f0',
    opacity: 0.95,
  }), 'additive'));
  const laserCoreInst = track(new THREE.InstancedMesh(laserCoreGeo, laserCoreMat, MAX_LASERS));
  laserCoreInst.frustumCulled = false;
  laserCoreInst.renderOrder = 5;
  laserCoreInst.count = 0;
  root.add(laserCoreInst);

  const laserGeo = track(new THREE.CylinderGeometry(0.115, 0.115, 1.46, 8));
  laserGeo.rotateX(Math.PI / 2);
  const laserMat = track(configureAlphaSafeBlending(new THREE.MeshBasicMaterial({
    color: '#ff3355',
    opacity: 0.62,
  }), 'additive'));
  const laserInst = track(new THREE.InstancedMesh(laserGeo, laserMat, MAX_LASERS));
  laserInst.frustumCulled = false;
  laserInst.renderOrder = 4;
  laserInst.count = 0;
  root.add(laserInst);

  const splitGeo = track(new THREE.CylinderGeometry(0.048, 0.048, 1.25, 8));
  splitGeo.rotateX(Math.PI / 2);
  const splitMat = track(configureAlphaSafeBlending(new THREE.MeshBasicMaterial({
    color: '#a5f3fc',
    opacity: 0.95,
  }), 'additive'));
  const splitBeamInst = track(new THREE.InstancedMesh(splitGeo, splitMat, MAX_SPLIT_BEAMS));
  splitBeamInst.frustumCulled = false;
  splitBeamInst.renderOrder = 4;
  splitBeamInst.count = 0;
  root.add(splitBeamInst);

  const hazardGeo = track(new THREE.OctahedronGeometry(0.28, 1));
  const hazardMat = track(new THREE.MeshStandardMaterial({
    color: '#ff9090',
    emissive: '#ff4d4f',
    emissiveIntensity: 1.20,
    roughness: 0.16,
    metalness: 0.2,
  }));
  const hazardInst = track(new THREE.InstancedMesh(hazardGeo, hazardMat, MAX_HAZARDS));
  hazardInst.frustumCulled = false;
  hazardInst.count = 0;
  root.add(hazardInst);

  // --- 8. 棱镜哨兵 Boss 多部件资产 ---
  const bossGroup = new THREE.Group();
  bossGroup.visible = false;
  root.add(bossGroup);

  const bossCoreGeo = track(new THREE.IcosahedronGeometry(BOSS_CORE_RADIUS, 0));
  const bossCoreMat = track(new THREE.MeshPhysicalMaterial({
    color: '#ff6358',
    emissive: '#ff4d4f',
    emissiveIntensity: 1.05,
    roughness: 0.18,
    metalness: 0.22,
    clearcoat: 1.0,
    iridescence: 0.55,
  }));
  const bossCoreMesh = new THREE.Mesh(bossCoreGeo, bossCoreMat);
  bossCoreMesh.position.y = 0.82;
  bossGroup.add(bossCoreMesh);

  const bossCageGeo = track(new THREE.TorusGeometry(BOSS_CORE_RADIUS * 1.12, 0.07, 8, 24));
  const bossCageMat = track(new THREE.MeshStandardMaterial({
    color: '#fbbf24',
    emissive: '#f59e0b',
    emissiveIntensity: 0.95,
    metalness: 0.85,
    roughness: 0.22,
  }));
  const bossRingA = new THREE.Mesh(bossCageGeo, bossCageMat);
  bossRingA.position.y = 0.82;
  bossGroup.add(bossRingA);
  const bossRingB = new THREE.Mesh(bossCageGeo, bossCageMat);
  bossRingB.position.y = 0.82;
  bossRingB.rotation.x = Math.PI / 2;
  bossGroup.add(bossRingB);

  // 4 片独立楔形钛银旋转护盾扇叶（金属主体 + 青色发光刃边，与青色普通晶砖彻底区分）
  const bladeGeo = track(createWedgeBladeGeo(BOSS_BLADE_HALF_W, 0.62, BOSS_BLADE_HALF_D));
  const bladeEdgeGeo = track(new THREE.BoxGeometry(BOSS_BLADE_HALF_W * 1.48, 0.14, 0.07));
  const bladeMeshes = [];
  const bladeEdgeMats = [];
  for (let i = 0; i < 4; i += 1) {
    const bMat = track(new THREE.MeshStandardMaterial({
      color: '#9aa7c4',
      emissive: '#1e293b',
      emissiveIntensity: 0.35,
      roughness: 0.24,
      metalness: 0.84,
    }));
    const edgeMat = track(new THREE.MeshStandardMaterial({
      color: '#a5f3fc',
      emissive: '#3ee8ff',
      emissiveIntensity: 1.15,
      roughness: 0.15,
      metalness: 0.1,
    }));
    const group = new THREE.Group();
    const body = new THREE.Mesh(bladeGeo, bMat);
    const edge = new THREE.Mesh(bladeEdgeGeo, edgeMat);
    edge.position.set(0, 0.18, BOSS_BLADE_HALF_D * 0.82);
    group.add(body, edge);
    group.position.y = 0.76;
    bossGroup.add(group);
    bladeMeshes.push(group);
    bladeEdgeMats.push(edgeMat);
  }

  // 外扩 17.7% 正面纯菲涅耳护盾椭球（C02 + C05 + R4.3）
  const shieldGeo = track(new THREE.SphereGeometry(1.0, 28, 20));
  const shieldMat = track(configureAlphaSafeBlending(new THREE.ShaderMaterial({
    vertexShader: BOSS_SHIELD_VERT,
    fragmentShader: BOSS_SHIELD_FRAG,
    side: THREE.FrontSide,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1.0 },
      uHitFlash: { value: 0.0 },
      uColor: { value: new THREE.Vector3(0.20, 0.84, 1.0) },
    },
  }), 'normal'));
  const bossShieldMesh = new THREE.Mesh(shieldGeo, shieldMat);
  bossShieldMesh.scale.set(BOSS_SHIELD_RX, BOSS_SHIELD_RY, BOSS_SHIELD_RZ);
  bossShieldMesh.position.y = 0.82;
  bossShieldMesh.renderOrder = 5;
  bossGroup.add(bossShieldMesh);

  // 预分配复用矩阵与色板对象（零热循环 GC）
  const dummy = new THREE.Object3D();
  const spectralColors = SPECTRAL_HEX.map((h) => new THREE.Color(h));
  const spectralCoreColors = SPECTRAL_HEX.map((h) => new THREE.Color(h).multiplyScalar(1.28));
  const capsuleColorMap = {};
  for (const key of Object.keys(CAPSULE_TYPES)) {
    capsuleColorMap[key] = new THREE.Color(CAPSULE_TYPES[key].color).multiplyScalar(1.22);
  }
  const tiTintFull = new THREE.Color('#cbd5e1');
  const tiTintDamaged = new THREE.Color('#e2e8f0');
  const tiTintCritical = new THREE.Color('#fef3c7');
  const rgbColors = [
    new THREE.Color('#ff5c8a'),
    new THREE.Color('#34d399'),
    new THREE.Color('#38bdf8'),
  ];
  const bumperBaseCol = new THREE.Color('#22d3ee');
  const bumperFlashCol = new THREE.Color('#e0f7ff');
  const tmpColor = new THREE.Color();

  function sync(world, timeSec) {
    let shadowCount = 0;
    let stdCount = 0;
    let tiCount = 0;
    let tiCrackCount = 0;
    let splitCount = 0;
    let splitRgbCount = 0;
    let novaCount = 0;

    const bricks = world.bricks;
    for (let i = 0; i < bricks.length; i += 1) {
      const b = bricks[i];
      if (!b.alive) continue;
      const hitBounce = b.hitFlash > 0 ? 1.0 + b.hitFlash * 0.08 : 1.0;
      const y = BRICK_HEIGHT * 0.5 + 0.02;

      // 砖底柔边接触阴影（落在 y=0.014 使晶砖稳坐曜石台面）
      dummy.position.set(b.x + 0.06, 0.014, b.z + 0.06);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      contactShadowInst.setMatrixAt(shadowCount, dummy.matrix);
      shadowCount += 1;

      if (b.kind === BRICK_KIND.STANDARD) {
        const col = spectralColors[b.colorIdx % spectralColors.length];
        dummy.position.set(b.x, y, b.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(hitBounce, hitBounce, hitBounce);
        dummy.updateMatrix();
        stdShellInst.setMatrixAt(stdCount, dummy.matrix);
        stdShellInst.setColorAt(stdCount, col);

        // 内悬发光八面体核心缓慢自转（使用同色系饱和高光色避免发白）
        dummy.rotation.set(timeSec * 0.9 + b.x, timeSec * 1.4 + b.z, 0);
        dummy.scale.set(0.88, 0.88, 0.88);
        dummy.updateMatrix();
        stdCoreInst.setMatrixAt(stdCount, dummy.matrix);
        stdCoreInst.setColorAt(stdCount, spectralCoreColors[b.colorIdx % spectralCoreColors.length]);
        stdCount += 1;
      } else if (b.kind === BRICK_KIND.TITANIUM) {
        dummy.position.set(b.x, y, b.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(hitBounce, hitBounce, hitBounce);
        dummy.updateMatrix();
        tiInst.setMatrixAt(tiCount, dummy.matrix);
        const tiCol = b.hp === 1 ? tiTintCritical : (b.hp < b.maxHp ? tiTintDamaged : tiTintFull);
        tiInst.setColorAt(tiCount, tiCol);
        tiCount += 1;

        if (b.hp < b.maxHp) {
          const pulse = b.hp === 1 ? (0.86 + 0.14 * Math.sin(timeSec * 14.0)) : 1.0;
          dummy.position.set(b.x, BRICK_HEIGHT + 0.035, b.z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(pulse, 1, pulse);
          dummy.updateMatrix();
          tiCrackInst.setMatrixAt(tiCrackCount, dummy.matrix);
          tiCrackCount += 1;
        }
      } else if (b.kind === BRICK_KIND.SPLITTER) {
        dummy.position.set(b.x, y + 0.03, b.z);
        dummy.rotation.set(0, Math.sin(timeSec * 1.2 + b.x) * 0.06, 0);
        dummy.scale.set(hitBounce, hitBounce, hitBounce);
        dummy.updateMatrix();
        splitterInst.setMatrixAt(splitCount, dummy.matrix);

        // 出射面扇形 RGB 色散面片
        dummy.position.set(b.x, y + 0.14, b.z + 0.24);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        splitterFanInst.setMatrixAt(splitCount, dummy.matrix);
        splitCount += 1;

        // 内部 RGB 三道分光线
        for (let k = 0; k < 3; k += 1) {
          const ang = (k - 1) * 0.26;
          dummy.position.set(b.x + (k - 1) * 0.15, y + 0.05, b.z + 0.05);
          dummy.rotation.set(0, ang, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          splitterRgbInst.setMatrixAt(splitRgbCount, dummy.matrix);
          splitterRgbInst.setColorAt(splitRgbCount, rgbColors[k]);
          splitRgbCount += 1;
        }
      } else if (b.kind === BRICK_KIND.SUPERNOVA) {
        dummy.position.set(b.x, y, b.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(hitBounce, hitBounce, hitBounce);
        dummy.updateMatrix();
        novaFrameInst.setMatrixAt(novaCount, dummy.matrix);

        dummy.position.set(b.x, BRICK_HEIGHT + 0.02, b.z);
        dummy.scale.set(hitBounce, 1, hitBounce);
        dummy.updateMatrix();
        novaRimInst.setMatrixAt(novaCount, dummy.matrix);

        // 熔岩橙金大核 1.0Hz 呼吸脉冲并微凸槽口，保证远景高视觉权重
        const pScale = 0.94 + 0.16 * Math.sin(timeSec * Math.PI * 2.0 + b.x);
        dummy.position.set(b.x, y + 0.16, b.z);
        dummy.rotation.set(timeSec * 1.6 + b.z, timeSec * 2.2 + b.x, 0);
        dummy.scale.set(pScale, pScale, pScale);
        dummy.updateMatrix();
        novaCoreInst.setMatrixAt(novaCount, dummy.matrix);
        novaCount += 1;
      }
    }

    const novaPulse = 0.5 + 0.5 * Math.sin(timeSec * Math.PI * 2.0);
    novaCoreMat.emissiveIntensity = 1.05 + 0.35 * novaPulse;
    novaRimMat.emissiveIntensity = 1.10 + 0.30 * novaPulse;

    contactShadowInst.count = shadowCount;
    stdShellInst.count = stdCount;
    stdCoreInst.count = stdCount;
    tiInst.count = tiCount;
    tiCrackInst.count = tiCrackCount;
    splitterInst.count = splitCount;
    splitterFanInst.count = splitCount;
    splitterRgbInst.count = splitRgbCount;
    novaFrameInst.count = novaCount;
    novaRimInst.count = novaCount;
    novaCoreInst.count = novaCount;

    if (shadowCount > 0) contactShadowInst.instanceMatrix.needsUpdate = true;
    if (stdCount > 0) {
      stdShellInst.instanceMatrix.needsUpdate = true;
      if (stdShellInst.instanceColor) stdShellInst.instanceColor.needsUpdate = true;
      stdCoreInst.instanceMatrix.needsUpdate = true;
      if (stdCoreInst.instanceColor) stdCoreInst.instanceColor.needsUpdate = true;
    }
    if (tiCount > 0) {
      tiInst.instanceMatrix.needsUpdate = true;
      if (tiInst.instanceColor) tiInst.instanceColor.needsUpdate = true;
    }
    if (tiCrackCount > 0) tiCrackInst.instanceMatrix.needsUpdate = true;
    if (splitCount > 0) {
      splitterInst.instanceMatrix.needsUpdate = true;
      splitterFanInst.instanceMatrix.needsUpdate = true;
    }
    if (splitRgbCount > 0) {
      splitterRgbInst.instanceMatrix.needsUpdate = true;
      if (splitterRgbInst.instanceColor) splitterRgbInst.instanceColor.needsUpdate = true;
    }
    if (novaCount > 0) {
      novaFrameInst.instanceMatrix.needsUpdate = true;
      novaRimInst.instanceMatrix.needsUpdate = true;
      novaCoreInst.instanceMatrix.needsUpdate = true;
    }

    // 碰柱同步
    const bumpers = world.bumpers;
    let bCount = 0;
    for (let i = 0; i < bumpers.length; i += 1) {
      const bm = bumpers[i];
      if (!bm.active) continue;
      const sc = 1.0 + bm.hitFlash * 0.16;
      dummy.position.set(bm.x, BUMPER_HEIGHT * 0.5, bm.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(sc, 1.0, sc);
      dummy.updateMatrix();
      bumperBodyInst.setMatrixAt(bCount, dummy.matrix);

      dummy.position.set(bm.x, BUMPER_HEIGHT * 0.72, bm.z);
      dummy.scale.set(sc * 1.02, 1.0, sc * 1.02);
      dummy.updateMatrix();
      bumperRingInst.setMatrixAt(bCount, dummy.matrix);
      tmpColor.copy(bumperBaseCol).lerp(bumperFlashCol, bm.hitFlash);
      bumperRingInst.setColorAt(bCount, tmpColor);
      bCount += 1;
    }
    bumperBodyInst.count = bCount;
    bumperRingInst.count = bCount;
    if (bCount > 0) {
      bumperBodyInst.instanceMatrix.needsUpdate = true;
      bumperRingInst.instanceMatrix.needsUpdate = true;
      if (bumperRingInst.instanceColor) bumperRingInst.instanceColor.needsUpdate = true;
    }

    // 能量胶囊同步
    let cCount = 0;
    const capsules = world.capsules;
    for (let i = 0; i < capsules.length; i += 1) {
      const cap = capsules[i];
      if (!cap.active) continue;
      const col = capsuleColorMap[cap.type] || spectralColors[1];
      dummy.position.set(cap.x, 0.48, cap.z);
      dummy.rotation.set(timeSec * 2.2 + i, timeSec * 3.1, 0.35);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      capsuleCoreInst.setMatrixAt(cCount, dummy.matrix);
      capsuleCoreInst.setColorAt(cCount, col);

      dummy.rotation.set(Math.PI / 2, timeSec * 2.6, timeSec * 1.4);
      dummy.updateMatrix();
      capsuleRingInst.setMatrixAt(cCount, dummy.matrix);
      cCount += 1;
    }
    capsuleCoreInst.count = cCount;
    capsuleRingInst.count = cCount;
    if (cCount > 0) {
      capsuleCoreInst.instanceMatrix.needsUpdate = true;
      if (capsuleCoreInst.instanceColor) capsuleCoreInst.instanceColor.needsUpdate = true;
      capsuleRingInst.instanceMatrix.needsUpdate = true;
    }

    // 双联激光同步（白芯 + 宽红辉）
    let lCount = 0;
    const lasers = world.lasers;
    for (let i = 0; i < lasers.length; i += 1) {
      const l = lasers[i];
      if (!l.active) continue;
      dummy.position.set(l.x, 0.45, l.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      laserInst.setMatrixAt(lCount, dummy.matrix);
      laserCoreInst.setMatrixAt(lCount, dummy.matrix);
      lCount += 1;
    }
    laserInst.count = lCount;
    laserCoreInst.count = lCount;
    if (lCount > 0) {
      laserInst.instanceMatrix.needsUpdate = true;
      laserCoreInst.instanceMatrix.needsUpdate = true;
    }

    // 分光高能光束同步
    let sbCount = 0;
    const splitBeams = world.splitBeams;
    for (let i = 0; i < splitBeams.length; i += 1) {
      const sb = splitBeams[i];
      if (!sb.active) continue;
      const yaw = Math.atan2(sb.vx, sb.vz);
      dummy.position.set(sb.x, 0.45, sb.z);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      splitBeamInst.setMatrixAt(sbCount, dummy.matrix);
      sbCount += 1;
    }
    splitBeamInst.count = sbCount;
    if (sbCount > 0) splitBeamInst.instanceMatrix.needsUpdate = true;

    // Boss 红光干扰弹同步
    let hCount = 0;
    const hazards = world.hazards;
    for (let i = 0; i < hazards.length; i += 1) {
      const hz = hazards[i];
      if (!hz.active) continue;
      const pulse = 1.0 + 0.14 * Math.sin(timeSec * 12.0 + i);
      dummy.position.set(hz.x, 0.46, hz.z);
      dummy.rotation.set(timeSec * 3.0, timeSec * 4.2, 0);
      dummy.scale.set(pulse, pulse, pulse);
      dummy.updateMatrix();
      hazardInst.setMatrixAt(hCount, dummy.matrix);
      hCount += 1;
    }
    hazardInst.count = hCount;
    if (hCount > 0) hazardInst.instanceMatrix.needsUpdate = true;

    // 棱镜哨兵 Boss 同步
    const boss = world.boss;
    if (boss && boss.active) {
      bossGroup.visible = true;
      bossGroup.position.set(boss.x, 0, boss.z);

      const coreScale = boss.phase === 'dying'
        ? Math.max(0.08, 1.0 - boss.deathProgress * 0.9)
        : (1.0 + boss.coreHitFlash * 0.14);
      bossCoreMesh.scale.set(coreScale, coreScale, coreScale);
      bossCoreMesh.rotation.set(timeSec * 1.1, timeSec * 1.6, 0);
      bossCoreMat.emissiveIntensity = 1.0 + boss.coreHitFlash * 0.35;

      bossRingA.rotation.set(timeSec * 1.5, timeSec * 0.9, 0);
      bossRingB.rotation.set(Math.PI / 2 + timeSec * 0.8, 0, timeSec * 1.7);
      bossRingA.scale.setScalar(coreScale);
      bossRingB.scale.setScalar(coreScale);

      let aliveBlades = 0;
      for (let i = 0; i < 4; i += 1) {
        const bl = boss.blades[i];
        const mesh = bladeMeshes[i];
        if (!bl || bl.hp <= 0 || boss.phase === 'dying') {
          mesh.visible = false;
          continue;
        }
        aliveBlades += 1;
        mesh.visible = true;
        const ang = boss.orbitAngle + (i * Math.PI) / 2;
        mesh.position.set(Math.cos(ang) * BOSS_ORBIT_RADIUS, 0.76, Math.sin(ang) * BOSS_ORBIT_RADIUS);
        // 扇叶切线对齐圆周，确保物理 OBB 与视觉几何完全一致
        mesh.rotation.set(0, -ang + Math.PI / 2, 0);
        bladeEdgeMats[i].emissiveIntensity = 1.05 + bl.hitFlash * 0.35;
      }

      bossShieldMesh.visible = aliveBlades > 0 && boss.phase !== 'dying';
      shieldMat.uniforms.uTime.value = timeSec;
      shieldMat.uniforms.uOpacity.value = Math.min(1.0, 0.45 + aliveBlades * 0.14);
      shieldMat.uniforms.uHitFlash.value = boss.shieldHitFlash;
    } else {
      bossGroup.visible = false;
    }
  }

  /** 启动 PSO 预热钩子：显式初始化所有着色实例池的 instanceColor 防止运行时重编译 */
  function getWarmupHook() {
    const insts = [
      contactShadowInst, stdCoreInst, stdShellInst, tiInst, tiCrackInst,
      splitterInst, splitterFanInst, splitterRgbInst, novaFrameInst, novaRimInst, novaCoreInst,
      bumperBodyInst, bumperRingInst, capsuleCoreInst, capsuleRingInst,
      laserInst, laserCoreInst, splitBeamInst, hazardInst,
    ];
    const coloredInsts = new Set([
      stdCoreInst, stdShellInst, tiInst, splitterRgbInst, bumperRingInst, capsuleCoreInst,
    ]);
    const prevCounts = insts.map((m) => m.count);
    const prevBossVis = bossGroup.visible;
    const prevShieldVis = bossShieldMesh.visible;
    const prevBladesVis = bladeMeshes.map((m) => m.visible);

    dummy.position.set(0, -4, 0);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(0.01, 0.01, 0.01);
    dummy.updateMatrix();
    for (let i = 0; i < insts.length; i += 1) {
      const m = insts[i];
      if (coloredInsts.has(m)) {
        m.setColorAt(0, spectralColors[0]);
        m.instanceColor.needsUpdate = true;
      }
      if (m.count === 0) {
        m.setMatrixAt(0, dummy.matrix);
        m.instanceMatrix.needsUpdate = true;
        m.count = 1;
      }
    }
    bossGroup.visible = true;
    bossGroup.position.set(0, -5, 0);
    bossShieldMesh.visible = true;
    for (let i = 0; i < bladeMeshes.length; i += 1) bladeMeshes[i].visible = true;

    return () => {
      for (let i = 0; i < insts.length; i += 1) insts[i].count = prevCounts[i];
      bossGroup.visible = prevBossVis;
      bossShieldMesh.visible = prevShieldVis;
      for (let i = 0; i < bladeMeshes.length; i += 1) bladeMeshes[i].visible = prevBladesVis[i];
    };
  }

  function dispose() {
    scene.remove(root);
    for (let i = 0; i < disposables.length; i += 1) {
      disposables[i].dispose();
    }
  }

  return {
    root,
    sync,
    getWarmupHook,
    dispose,
  };
}
