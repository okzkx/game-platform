/**
 * 精密曜石光学实验台：8 波源片元撞击波纹、抗摩尔纹极坐标刻线、钨钢激光导轨与双段折射预览线。
 */

import * as THREE from 'three';
import {
  ARENA_WIDTH,
  ARENA_DEPTH,
  ARENA_HALF_W,
  ARENA_HALF_D,
  MAX_RIPPLES,
  PADDLE_Z,
  LINEAR_COLORS,
} from './constants.js';
import { configureAlphaSafeBlending } from './renderer.js';

const DECK_VERT = /* glsl */ `
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec2 vBoardXZ;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  vBoardXZ = wp.xz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const DECK_FRAG = /* glsl */ `
precision highp float;

uniform float uTime;
uniform vec2 uHalfSize;
uniform vec4 uRipples[8];       // xy = hitXZ, z = ageSec, w = maxRadius
uniform vec3 uRippleColors[8];  // 真线性 RGB
uniform vec3 uKeyDir;
uniform float uPaddleX;
uniform float uPaddleHalfW;
uniform float uDangerFlash;
uniform float uRippleScale;

varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec2 vBoardXZ;

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float viewDist = length(cameraPosition - vWorldPos);

  // 真曜石深黑玻璃基底（去海军蓝偏色，拉出高光对比）
  vec3 baseCol = vec3(0.0028, 0.0038, 0.0105);

  // 离轴柔镜面 + 曜石微弱环境反射条带（冷青顶灯与极光紫侧灯映照，做出黑曜石玻璃质感）
  vec3 L = normalize(uKeyDir);
  vec3 H = normalize(L + V);
  vec3 R = reflect(-V, N);
  float ndl = max(dot(N, L), 0.0);
  float spec = pow(max(dot(N, H), 0.0), 48.0) * 0.16;
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.4) * 0.18;
  float reflBand = smoothstep(0.35, 0.92, R.y) * (0.5 + 0.5 * sin(vBoardXZ.x * 0.24 - vBoardXZ.y * 0.18));
  vec3 envRefl = mix(vec3(0.025, 0.048, 0.115), vec3(0.085, 0.055, 0.165), smoothstep(-6.0, 6.0, vBoardXZ.x)) * reflBand * 0.22;

  vec3 col = baseCol * (0.76 + 0.34 * ndl) + envRefl + vec3(0.10, 0.17, 0.30) * (spec + fresnel);

  // 抗摩尔纹极坐标干涉环（环距 0.6m）与降对比微格刻线（1.2m，方格透明度压低 35% 保持下半区通透）
  float distDamp = 1.0 - smoothstep(18.0, 38.0, viewDist);
  float rCenter = length(vBoardXZ - vec2(0.0, -0.6));
  float ringPhase = fract(rCenter / 0.6);
  float ringDist = min(ringPhase, 1.0 - ringPhase) * 0.6;
  float ringW = max(fwidth(rCenter) * 1.35, 0.014);
  float ringMask = (1.0 - smoothstep(0.004, ringW + 0.012, ringDist)) * exp(-rCenter * 0.095);

  vec2 gridPhase = fract((vBoardXZ + vec2(0.6)) / 1.2);
  vec2 gridDist = min(gridPhase, 1.0 - gridPhase) * 1.2;
  vec2 gridW = max(fwidth(vBoardXZ) * 1.35, vec2(0.014));
  float gx = 1.0 - smoothstep(0.004, gridW.x + 0.012, gridDist.x);
  float gz = 1.0 - smoothstep(0.004, gridW.y + 0.012, gridDist.y);
  float gridMask = max(gx, gz);

  vec3 etchCol = vec3(0.022, 0.042, 0.120);
  col += etchCol * (ringMask * 0.48 + gridMask * 0.20) * (0.35 + 0.65 * distDamp);

  // 中央微弱光学准星十字与底线挡板滑轨指示线
  float axisX = 1.0 - smoothstep(0.008, 0.026, abs(vBoardXZ.x));
  float axisZ = 1.0 - smoothstep(0.008, 0.026, abs(vBoardXZ.y + 0.6));
  float crossMask = max(axisX * step(abs(vBoardXZ.y + 0.6), 4.8), axisZ * step(abs(vBoardXZ.x), 4.8));
  col += vec3(0.03, 0.08, 0.16) * crossMask * 0.36;

  float railLine = 1.0 - smoothstep(0.01, 0.055, abs(vBoardXZ.y - 7.70));
  float paddleGlow = exp(-pow(max(abs(vBoardXZ.x - uPaddleX) - uPaddleHalfW * 0.85, 0.0) * 0.85, 2.0));
  col += vec3(0.04, 0.24, 0.38) * railLine * (0.28 + 0.72 * paddleGlow);

  // 台面四周内镶光学边缘微光与底缘失血预警红边
  vec2 edgeDist = uHalfSize - abs(vBoardXZ);
  float borderRim = 1.0 - smoothstep(0.02, 0.28, min(edgeDist.x, edgeDist.y));
  col += vec3(0.04, 0.14, 0.26) * borderRim * 0.45;
  float bottomLine = 1.0 - smoothstep(0.0, 0.75, uHalfSize.y - vBoardXZ.y);
  col += vec3(0.45, 0.04, 0.08) * bottomLine * (0.14 + 0.86 * uDangerFlash);

  // 8 组片元撞击扩散光学波纹（速度 6.0m/s，exp(-2.4t) 衰减，峰值限幅不遮砖）
  vec3 rippleSum = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    vec4 rp = uRipples[i];
    float age = rp.z;
    if (age >= 0.0 && age < 1.45) {
      float waveR = age * 6.0;
      float d = length(vBoardXZ - rp.xy);
      float band = exp(-pow((d - waveR) / 0.20, 2.0));
      float innerRing = exp(-pow((d - waveR * 0.72) / 0.14, 2.0)) * 0.35;
      float envelope = exp(-age * 2.4) * smoothstep(rp.w, rp.w * 0.55, d);
      float pulse = (band * (0.76 + 0.24 * cos((d - waveR) * 22.0)) + innerRing) * envelope;
      rippleSum += uRippleColors[i] * pulse * 0.44 * uRippleScale;
    }
  }
  col += min(rippleSum, vec3(0.82));

  // 顶部台面输出 alpha = 1.0 锁定清晰台体边界，防与透明底星云混边
  gl_FragColor = vec4(min(col, vec3(0.82)), 1.0);
}
`;

const AIM_VERT = /* glsl */ `
attribute float aDist;
attribute float aSeg;
varying float vDist;
varying float vSeg;
void main() {
  vDist = aDist;
  vSeg = aSeg;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const AIM_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uOpacity;
uniform vec3 uColorPrimary;
uniform vec3 uColorBounce;
varying float vDist;
varying float vSeg;

void main() {
  float dash = step(0.32, fract(vDist * 1.45 - uTime * 2.6));
  float fade = exp(-vDist * 0.078);
  float alpha = dash * fade * uOpacity;
  if (alpha < 0.01) discard;
  vec3 col = mix(uColorPrimary, uColorBounce, step(0.5, vSeg));
  gl_FragColor = vec4(col * 1.08, alpha);
}
`;

/** 构造带切角边沿的倒角护轨横截面几何体 */
function createBeveledRailGeo(length, width, height, bevel = 0.07) {
  const hw = width * 0.5;
  const hh = height * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-hw + bevel, -hh);
  shape.lineTo(hw - bevel, -hh);
  shape.lineTo(hw, -hh + bevel);
  shape.lineTo(hw, hh - bevel);
  shape.lineTo(hw - bevel, hh);
  shape.lineTo(-hw + bevel, hh);
  shape.lineTo(-hw, hh - bevel);
  shape.lineTo(-hw, -hh + bevel);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: length,
    bevelEnabled: true,
    bevelSegments: 1,
    steps: 1,
    bevelSize: bevel * 0.45,
    bevelThickness: bevel * 0.45,
  });
  geo.center();
  return geo;
}

export function createArenaTable(scene) {
  const root = new THREE.Group();
  scene.add(root);

  const disposables = [];
  const track = (obj) => {
    disposables.push(obj);
    return obj;
  };

  // 1. 曜石光学底盘（8 组撞击波纹 + 极坐标干涉刻线）
  const rippleVecs = [];
  const rippleColors = [];
  for (let i = 0; i < MAX_RIPPLES; i += 1) {
    rippleVecs.push(new THREE.Vector4(0, 0, 99.0, 5.0));
    rippleColors.push(new THREE.Vector3(LINEAR_COLORS.cyan[0], LINEAR_COLORS.cyan[1], LINEAR_COLORS.cyan[2]));
  }
  let rippleCursor = 0;

  const deckGeo = track(new THREE.PlaneGeometry(ARENA_WIDTH, ARENA_DEPTH, 1, 1));
  deckGeo.rotateX(-Math.PI / 2);
  const deckMat = track(new THREE.ShaderMaterial({
    vertexShader: DECK_VERT,
    fragmentShader: DECK_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uHalfSize: { value: new THREE.Vector2(ARENA_HALF_W, ARENA_HALF_D) },
      uRipples: { value: rippleVecs },
      uRippleColors: { value: rippleColors },
      uKeyDir: { value: new THREE.Vector3(-14.0, 18.0, 3.0) },
      uPaddleX: { value: 0 },
      uPaddleHalfW: { value: 1.6 },
      uDangerFlash: { value: 0 },
      uRippleScale: { value: 1.0 },
    },
  }));
  const deckMesh = new THREE.Mesh(deckGeo, deckMat);
  deckMesh.position.y = 0.0;
  root.add(deckMesh);

  // 2. 悬浮台体厚重下底座（暗钨钢 #192038 + 微环境自发光托底消除内壁死黑）
  const plinthGeo = track(new THREE.BoxGeometry(ARENA_WIDTH + 1.12, 0.72, ARENA_DEPTH + 1.12));
  const tungstenMat = track(new THREE.MeshStandardMaterial({
    color: '#19213a',
    emissive: '#0c173d',
    emissiveIntensity: 0.36,
    metalness: 0.72,
    roughness: 0.32,
  }));
  const plinthMesh = new THREE.Mesh(plinthGeo, tungstenMat);
  plinthMesh.position.y = -0.37;
  root.add(plinthMesh);

  const subGlowGeo = track(new THREE.BoxGeometry(ARENA_WIDTH + 0.60, 0.16, ARENA_DEPTH + 0.60));
  const subGlowMat = track(new THREE.MeshStandardMaterial({
    color: '#15203d',
    emissive: '#1e40af',
    emissiveIntensity: 0.55,
    metalness: 0.5,
    roughness: 0.4,
  }));
  const subGlowMesh = new THREE.Mesh(subGlowGeo, subGlowMat);
  subGlowMesh.position.y = -0.78;
  root.add(subGlowMesh);

  // 3. 三面倒角拉丝钨钢护轨（左、右、顶）+ 分段受击点亮激光导槽
  const sideRailGeo = track(createBeveledRailGeo(ARENA_DEPTH + 0.56, 0.54, 0.76, 0.08));
  const topRailGeo = track(createBeveledRailGeo(ARENA_WIDTH + 0.62, 0.54, 0.76, 0.08));
  topRailGeo.rotateY(Math.PI / 2);

  const leftRail = new THREE.Mesh(sideRailGeo, tungstenMat);
  leftRail.position.set(-(ARENA_HALF_W + 0.27), 0.36, 0);
  root.add(leftRail);

  const rightRail = new THREE.Mesh(sideRailGeo, tungstenMat);
  rightRail.position.set(ARENA_HALF_W + 0.27, 0.36, 0);
  root.add(rightRail);

  const topRail = new THREE.Mesh(topRailGeo, tungstenMat);
  topRail.position.set(0, 0.36, -(ARENA_HALF_D + 0.27));
  root.add(topRail);

  // 护轨顶缘极细青色霓虹灯带（暗金属配细灯带，勾勒精密光学仪器外框并消除暗壁死黑）
  const rimEdgeMat = track(new THREE.MeshBasicMaterial({ color: '#38bdf8' }));
  const sideTopRimGeo = track(new THREE.BoxGeometry(0.055, 0.045, ARENA_DEPTH + 0.42));
  const topTopRimGeo = track(new THREE.BoxGeometry(ARENA_WIDTH + 0.56, 0.045, 0.055));
  const leftRim = new THREE.Mesh(sideTopRimGeo, rimEdgeMat);
  leftRim.position.set(-(ARENA_HALF_W + 0.05), 0.76, 0);
  root.add(leftRim);
  const rightRim = new THREE.Mesh(sideTopRimGeo, rimEdgeMat);
  rightRim.position.set(ARENA_HALF_W + 0.05, 0.76, 0);
  root.add(rightRim);
  const topRim = new THREE.Mesh(topTopRimGeo, rimEdgeMat);
  topRim.position.set(0, 0.76, -(ARENA_HALF_D + 0.05));
  root.add(topRim);

  // 分段激光导槽（左右各 4 段，顶部 4 段，撞击时点亮对应区间并指数回落）
  const railStrips = [];
  const sideStripGeo = track(new THREE.BoxGeometry(0.08, 0.14, (ARENA_DEPTH - 0.8) / 4 - 0.16));
  const topStripGeo = track(new THREE.BoxGeometry((ARENA_WIDTH - 0.8) / 4 - 0.16, 0.14, 0.08));

  const addStrip = (geo, x, y, z, side, segIdx) => {
    const mat = track(new THREE.MeshStandardMaterial({
      color: '#1c3252',
      emissive: '#22d3ee',
      emissiveIntensity: 0.42,
      roughness: 0.22,
      metalness: 0.3,
    }));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    root.add(mesh);
    railStrips.push({ mat, side, segIdx, flash: 0 });
  };

  for (let i = 0; i < 4; i += 1) {
    const zCenter = -ARENA_HALF_D + (i + 0.5) * (ARENA_DEPTH / 4);
    addStrip(sideStripGeo, -(ARENA_HALF_W + 0.02), 0.42, zCenter, 'left', i);
    addStrip(sideStripGeo, ARENA_HALF_W + 0.02, 0.42, zCenter, 'right', i);
    const xCenter = -ARENA_HALF_W + (i + 0.5) * (ARENA_WIDTH / 4);
    addStrip(topStripGeo, xCenter, 0.42, -(ARENA_HALF_D + 0.02), 'top', i);
  }

  // 4. 四角水晶能量导柱（六棱倒角柱身 + 发光水晶核 + 顶部光环）
  const pylonBaseGeo = track(new THREE.CylinderGeometry(0.42, 0.50, 0.92, 6));
  const pylonCrystalGeo = track(new THREE.OctahedronGeometry(0.30, 0));
  const pylonRingGeo = track(new THREE.TorusGeometry(0.42, 0.04, 8, 18));
  pylonRingGeo.rotateX(Math.PI / 2);

  const pylonMatCyan = track(new THREE.MeshStandardMaterial({
    color: '#67e8f9',
    emissive: '#22d3ee',
    emissiveIntensity: 1.05,
    roughness: 0.14,
    metalness: 0.1,
  }));
  const pylonMatViolet = track(new THREE.MeshStandardMaterial({
    color: '#c4b5fd',
    emissive: '#8b5cf6',
    emissiveIntensity: 1.05,
    roughness: 0.14,
    metalness: 0.1,
  }));

  const pylonCrystals = [];
  const corners = [
    { x: -(ARENA_HALF_W + 0.32), z: -(ARENA_HALF_D + 0.32), mat: pylonMatViolet },
    { x: ARENA_HALF_W + 0.32, z: -(ARENA_HALF_D + 0.32), mat: pylonMatViolet },
    { x: -(ARENA_HALF_W + 0.32), z: ARENA_HALF_D + 0.24, mat: pylonMatCyan },
    { x: ARENA_HALF_W + 0.32, z: ARENA_HALF_D + 0.24, mat: pylonMatCyan },
  ];
  for (let i = 0; i < corners.length; i += 1) {
    const c = corners[i];
    const base = new THREE.Mesh(pylonBaseGeo, tungstenMat);
    base.position.set(c.x, 0.44, c.z);
    root.add(base);

    const ring = new THREE.Mesh(pylonRingGeo, c.mat);
    ring.position.set(c.x, 0.82, c.z);
    root.add(ring);

    const crystal = new THREE.Mesh(pylonCrystalGeo, c.mat);
    crystal.position.set(c.x, 1.18, c.z);
    root.add(crystal);
    pylonCrystals.push(crystal);
  }

  // 5. 双段虚线光学折射预览线（首段冰青、二段反射洋红紫，使用 4 顶点独立分段着色）
  const aimPosArr = new Float32Array(4 * 3);
  const aimDistArr = new Float32Array(4);
  const aimSegArr = new Float32Array([0, 0, 1, 1]);
  const aimGeo = track(new THREE.BufferGeometry());
  aimGeo.setAttribute('position', new THREE.BufferAttribute(aimPosArr, 3));
  aimGeo.setAttribute('aDist', new THREE.BufferAttribute(aimDistArr, 1));
  aimGeo.setAttribute('aSeg', new THREE.BufferAttribute(aimSegArr, 1));
  const aimMat = track(configureAlphaSafeBlending(new THREE.ShaderMaterial({
    vertexShader: AIM_VERT,
    fragmentShader: AIM_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0.66 },
      uColorPrimary: { value: new THREE.Vector3(0.42, 0.92, 1.0) },
      uColorBounce: { value: new THREE.Vector3(1.0, 0.48, 0.85) },
    },
  }), 'additive'));
  const aimLine = new THREE.LineSegments(aimGeo, aimMat);
  aimLine.frustumCulled = false;
  aimLine.visible = false;
  root.add(aimLine);

  // 折点微型光环指示锚点
  const aimNodeGeo = track(new THREE.RingGeometry(0.14, 0.24, 20));
  aimNodeGeo.rotateX(-Math.PI / 2);
  const aimNodeMat = track(configureAlphaSafeBlending(new THREE.MeshBasicMaterial({
    color: '#67e8f9',
    opacity: 0.62,
  }), 'additive'));
  const aimNodeMesh = new THREE.Mesh(aimNodeGeo, aimNodeMat);
  aimNodeMesh.position.y = 0.44;
  aimNodeMesh.visible = false;
  root.add(aimNodeMesh);

  function pushRipple(x, z, linearRgb = LINEAR_COLORS.cyan, maxRadius = 5.4) {
    const slot = rippleVecs[rippleCursor];
    const col = rippleColors[rippleCursor];
    rippleCursor = (rippleCursor + 1) % MAX_RIPPLES;
    slot.set(x, z, 0.0, maxRadius);
    col.set(linearRgb[0], linearRgb[1], linearRgb[2]);
  }

  function flashRail(side, coord) {
    let idx = 0;
    if (side === 'top') {
      idx = Math.max(0, Math.min(3, Math.floor(((coord + ARENA_HALF_W) / ARENA_WIDTH) * 4)));
    } else {
      idx = Math.max(0, Math.min(3, Math.floor(((coord + ARENA_HALF_D) / ARENA_DEPTH) * 4)));
    }
    for (let i = 0; i < railStrips.length; i += 1) {
      const s = railStrips[i];
      if (s.side === side && s.segIdx === idx) {
        s.flash = 1.0;
      }
    }
  }

  function clearRipples() {
    for (let i = 0; i < MAX_RIPPLES; i += 1) {
      rippleVecs[i].set(0, 0, 99.0, 5.0);
    }
    for (let i = 0; i < railStrips.length; i += 1) {
      railStrips[i].flash = 0;
      railStrips[i].mat.emissiveIntensity = 0.42;
    }
    rippleCursor = 0;
  }

  function setAimPreview(active, p0x, p0z, p1x, p1z, p2x, p2z) {
    if (!active) {
      aimLine.visible = false;
      aimNodeMesh.visible = false;
      return;
    }
    const y = 0.42;
    aimPosArr[0] = p0x; aimPosArr[1] = y; aimPosArr[2] = p0z;
    aimPosArr[3] = p1x; aimPosArr[4] = y; aimPosArr[5] = p1z;
    aimPosArr[6] = p1x; aimPosArr[7] = y; aimPosArr[8] = p1z;
    aimPosArr[9] = p2x; aimPosArr[10] = y; aimPosArr[11] = p2z;
    const d1 = Math.hypot(p1x - p0x, p1z - p0z);
    const d2 = d1 + Math.hypot(p2x - p1x, p2z - p1z);
    aimDistArr[0] = 0;
    aimDistArr[1] = d1;
    aimDistArr[2] = d1;
    aimDistArr[3] = d2;
    aimGeo.attributes.position.needsUpdate = true;
    aimGeo.attributes.aDist.needsUpdate = true;
    aimLine.visible = true;

    aimNodeMesh.position.set(p1x, 0.43, p1z);
    aimNodeMesh.visible = true;
  }

  function update(dt, timeSec, paddleX, paddleHalfW, dangerFlash, activeBalls = 1) {
    deckMat.uniforms.uTime.value = timeSec;
    deckMat.uniforms.uPaddleX.value = paddleX;
    deckMat.uniforms.uPaddleHalfW.value = paddleHalfW;
    deckMat.uniforms.uDangerFlash.value = dangerFlash;
    // 多球狂飙时自动衰减波纹峰值，确保弹球清晰可读
    deckMat.uniforms.uRippleScale.value = activeBalls >= 4 ? 0.60 : 1.0;
    aimMat.uniforms.uTime.value = timeSec;

    for (let i = 0; i < MAX_RIPPLES; i += 1) {
      if (rippleVecs[i].z < 50.0) {
        rippleVecs[i].z += dt;
      }
    }

    const decay = Math.exp(-dt * 7.2);
    for (let i = 0; i < railStrips.length; i += 1) {
      const s = railStrips[i];
      if (s.flash > 0.005) {
        s.flash *= decay;
        s.mat.emissiveIntensity = 0.42 + s.flash * 0.85;
      } else if (s.flash !== 0) {
        s.flash = 0;
        s.mat.emissiveIntensity = 0.42;
      }
    }

    for (let i = 0; i < pylonCrystals.length; i += 1) {
      const c = pylonCrystals[i];
      c.rotation.y = timeSec * 1.15 + i * 1.57;
      c.position.y = 1.18 + Math.sin(timeSec * 2.2 + i * 1.2) * 0.07;
    }
  }

  function getWarmupHook() {
    const prevAim = aimLine.visible;
    const prevNode = aimNodeMesh.visible;
    setAimPreview(true, 0, PADDLE_Z - 0.6, 0, 0, 2, -2);
    return () => {
      aimLine.visible = prevAim;
      aimNodeMesh.visible = prevNode;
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
    pushRipple,
    flashRail,
    clearRipples,
    setAimPreview,
    update,
    getWarmupHook,
    dispose,
  };
}
