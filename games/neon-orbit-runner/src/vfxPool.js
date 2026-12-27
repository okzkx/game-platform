/**
 * 《霓虹轨道冲刺 V2》L2 高性能 VFX 对象池：
 * - C06 防万米尖刺翼尖流光条带（首点铺平全槽 + 过期尾端坍缩末点 + 近镜淡出 1.8m→5.2m）
 * - 砸地青色磁冲击波扩散环
 * - 贴身擦越（Near-Miss）高压青金电弧闪电
 * - 障碍撞碎旋转霓虹晶屑 InstancedMesh（C06 无条件 varying 传递 instanceColor）
 * - 过载 6s 画面边缘放射状曲速星纹（保持中心航线干净通透）
 * 全量透明/加色特效严格遵守 R4.3 Alpha 通道保护不变式。
 */

import * as THREE from 'three';
import { configureAlphaSafeBlending } from './renderer.js';
import { trackLocalToWorld } from './trackMath.js';

const RIBBON_SEGMENTS = 36;
const RIBBON_MAX_AGE = 0.42;
const RIBBON_HALF_W = 0.085;

const DEBRIS_CAP = 160;
const WARP_STREAK_CAP = 96;
const ARC_BOLT_CAP = 6;
const ARC_VERTS_PER_BOLT = 10;

const RIBBON_VERT = /* glsl */ `
attribute float aAlpha;
attribute float aAcross;
varying float vAlpha;
varying float vAcross;
varying float vViewDist;
void main() {
  vAlpha = aAlpha;
  vAcross = aAcross;
  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
  vViewDist = length(mvPos.xyz);
  gl_Position = projectionMatrix * mvPos;
}
`;

const RIBBON_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uColorLinear;
varying float vAlpha;
varying float vAcross;
varying float vViewDist;
void main() {
  // C06：追尾机位近镜淡出 + 横向羽化 + 沿长度发光淡出，避免硬边不透明纸带
  float nearFade = smoothstep(1.8, 5.2, vViewDist);
  float edgeFeather = pow(1.0 - abs(vAcross * 2.0 - 1.0), 1.45);
  float coreBoost = 0.55 + 0.95 * edgeFeather;
  float a = clamp(vAlpha * edgeFeather * nearFade, 0.0, 0.80);
  gl_FragColor = vec4(uColorLinear * (0.95 + vAlpha * 1.15) * coreBoost, a);
}
`;

const SHOCKWAVE_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SHOCKWAVE_FRAG = /* glsl */ `
precision highp float;
uniform float uProgress;
uniform vec3 uColorLinear;
varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float d = length(p);
  float r = mix(0.12, 0.95, uProgress);
  // 锐利空心冲击波环（内缘柔和拖尾，外缘利落切边，中心完全通透）
  float ring = smoothstep(r - 0.10, r - 0.008, d) * (1.0 - smoothstep(r, r + 0.025, d));
  float outerEcho = smoothstep(r - 0.22, r - 0.14, d) * (1.0 - smoothstep(r - 0.14, r - 0.11, d)) * 0.35;
  float fade = pow(1.0 - uProgress, 0.85) * (1.0 - smoothstep(0.94, 1.0, d));
  float a = clamp((ring + outerEcho) * fade, 0.0, 0.95);
  vec3 col = mix(uColorLinear, vec3(0.88, 0.98, 1.0), ring * 0.55);
  gl_FragColor = vec4(col * (1.5 + ring * 1.4), a);
}
`;

// C06：ShaderMaterial 实例色用无条件 varying 传递，近镜淡出并补暖金高光提亮
const DEBRIS_VERT = /* glsl */ `
varying vec3 vInstCol;
varying vec3 vNormal;
varying float vViewDist;
void main() {
  #ifdef USE_INSTANCING_COLOR
    vInstCol = instanceColor;
  #else
    vInstCol = vec3(0.2, 0.85, 1.0);
  #endif
  vNormal = normalize(normalMatrix * mat3(instanceMatrix) * normal);
  vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  vViewDist = length(mvPos.xyz);
  gl_Position = projectionMatrix * mvPos;
}
`;

const DEBRIS_FRAG = /* glsl */ `
precision highp float;
varying vec3 vInstCol;
varying vec3 vNormal;
varying float vViewDist;
void main() {
  float nearFade = smoothstep(2.4, 5.2, vViewDist);
  float rim = 0.65 + 0.65 * abs(vNormal.z);
  vec3 warmGlow = vec3(1.0, 0.65, 0.06) * 0.28;
  gl_FragColor = vec4((vInstCol * 1.48 + warmGlow) * rim, 0.92 * nearFade);
}
`;

const ARC_VERT = /* glsl */ `
attribute float aAlpha;
attribute float aAcross;
varying float vAlpha;
varying float vAcross;
void main() {
  vAlpha = aAlpha;
  vAcross = aAcross;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const ARC_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uCoreLinear;
uniform vec3 uHaloLinear;
varying float vAlpha;
varying float vAcross;
void main() {
  float dist = abs(vAcross * 2.0 - 1.0);
  // 双层电弧：极细纯白内芯 + 宽幅淡青外晕（不透明度 0.35）
  float core = 1.0 - smoothstep(0.0, 0.24, dist);
  float halo = (1.0 - smoothstep(0.0, 1.0, dist)) * 0.38;
  vec3 col = uHaloLinear * halo * 1.7 + uCoreLinear * core * 2.4;
  float a = clamp((halo + core * 0.95) * vAlpha, 0.0, 0.95);
  gl_FragColor = vec4(col, a);
}
`;

const WARP_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPos;
}
`;

const WARP_FRAG = /* glsl */ `
precision highp float;
uniform float uIntensity;
uniform vec3 uCoreLinear;
uniform vec3 uEdgeLinear;
varying vec2 vUv;
void main() {
  float lon = sin(vUv.y * 3.14159265);
  float lat = 1.0 - abs(vUv.x * 2.0 - 1.0);
  vec3 col = mix(uEdgeLinear, uCoreLinear, pow(lat, 1.6));
  float a = clamp(lon * pow(lat, 1.2) * uIntensity, 0.0, 0.9);
  gl_FragColor = vec4(col * (1.6 + uIntensity * 0.8), a);
}
`;

function createRibbonMesh(scene, mat) {
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array(RIBBON_SEGMENTS * 2 * 3);
  const alphas = new Float32Array(RIBBON_SEGMENTS * 2);
  const across = new Float32Array(RIBBON_SEGMENTS * 2);
  const indices = [];
  for (let i = 0; i < RIBBON_SEGMENTS; i++) {
    across[i * 2] = 0;
    across[i * 2 + 1] = 1;
  }
  for (let i = 0; i < RIBBON_SEGMENTS - 1; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, b, c, b, d, c);
  }
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));
  geo.setAttribute('aAcross', new THREE.BufferAttribute(across, 1));
  geo.setIndex(indices);

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  scene.add(mesh);

  return {
    geo,
    mesh,
    positions,
    alphas,
    ptsX: new Float32Array(RIBBON_SEGMENTS),
    ptsY: new Float32Array(RIBBON_SEGMENTS),
    ptsZ: new Float32Array(RIBBON_SEGMENTS),
    ages: new Float32Array(RIBBON_SEGMENTS),
    initialized: false,
  };
}

export function createVfxPool(scene) {
  // 1. 双翼尖流光条带（C06）
  const ribbonMat = configureAlphaSafeBlending(new THREE.ShaderMaterial({
    vertexShader: RIBBON_VERT,
    fragmentShader: RIBBON_FRAG,
    uniforms: {
      uColorLinear: { value: new THREE.Vector3(0.08, 0.88, 1.0) },
    },
    side: THREE.DoubleSide,
  }), 'additive');

  const leftRibbon = createRibbonMesh(scene, ribbonMat);
  const rightRibbon = createRibbonMesh(scene, ribbonMat);
  const _colTmp = new THREE.Color();

  function setRibbonColor(hex) {
    _colTmp.set(hex);
    ribbonMat.uniforms.uColorLinear.value.set(_colTmp.r, _colTmp.g, _colTmp.b);
  }

  /** C06：首次激活、换涂装或重开时用当前翼尖坐标铺平全部槽位，杜绝指向原点尖刺 */
  function fillRibbonAllSlots(ribbon, pos) {
    for (let i = 0; i < RIBBON_SEGMENTS; i++) {
      ribbon.ptsX[i] = pos.x;
      ribbon.ptsY[i] = pos.y;
      ribbon.ptsZ[i] = pos.z;
      ribbon.ages[i] = RIBBON_MAX_AGE;
    }
    ribbon.ages[0] = 0;
    ribbon.initialized = true;
    writeRibbonGeometry(ribbon);
  }

  function writeRibbonGeometry(ribbon) {
    // 找出最后一个未过期样本索引，过期尾端全部坍缩至该点
    let lastValid = 0;
    for (let i = 0; i < RIBBON_SEGMENTS; i++) {
      if (ribbon.ages[i] < RIBBON_MAX_AGE) {
        lastValid = i;
      }
    }
    const lvX = ribbon.ptsX[lastValid];
    const lvY = ribbon.ptsY[lastValid];
    const lvZ = ribbon.ptsZ[lastValid];

    for (let i = 0; i < RIBBON_SEGMENTS; i++) {
      const expired = ribbon.ages[i] >= RIBBON_MAX_AGE;
      const x = expired ? lvX : ribbon.ptsX[i];
      const y = expired ? lvY : ribbon.ptsY[i];
      const z = expired ? lvZ : ribbon.ptsZ[i];
      const life = expired ? 0 : Math.max(0, 1 - ribbon.ages[i] / RIBBON_MAX_AGE);
      const halfW = RIBBON_HALF_W * (0.25 + life * 0.75);

      const v0 = i * 6;
      ribbon.positions[v0] = x - halfW;
      ribbon.positions[v0 + 1] = y;
      ribbon.positions[v0 + 2] = z;
      ribbon.positions[v0 + 3] = x + halfW;
      ribbon.positions[v0 + 4] = y;
      ribbon.positions[v0 + 5] = z;

      const aFade = Math.pow(life, 1.55) * 0.78;
      ribbon.alphas[i * 2] = aFade;
      ribbon.alphas[i * 2 + 1] = aFade;
    }
    ribbon.geo.attributes.position.needsUpdate = true;
    ribbon.geo.attributes.aAlpha.needsUpdate = true;
  }

  function stepRibbon(ribbon, tipPos, dt, forwardSpeed) {
    if (dt <= 0) return;
    if (!ribbon.initialized) {
      fillRibbonAllSlots(ribbon, tipPos);
      return;
    }
    // 历史槽位整体后移并沿 +Z 随速度流逝
    for (let i = RIBBON_SEGMENTS - 1; i > 0; i--) {
      ribbon.ptsX[i] = ribbon.ptsX[i - 1];
      ribbon.ptsY[i] = ribbon.ptsY[i - 1];
      ribbon.ptsZ[i] = ribbon.ptsZ[i - 1] + forwardSpeed * dt;
      ribbon.ages[i] = ribbon.ages[i - 1] + dt;
    }
    ribbon.ptsX[0] = tipPos.x;
    ribbon.ptsY[0] = tipPos.y;
    ribbon.ptsZ[0] = tipPos.z;
    ribbon.ages[0] = 0;
    writeRibbonGeometry(ribbon);
  }

  function resetRibbons(leftTipPos, rightTipPos) {
    fillRibbonAllSlots(leftRibbon, leftTipPos);
    fillRibbonAllSlots(rightRibbon, rightTipPos);
  }

  // 2. 砸地青色空心磁冲击波扩散环（0.4s 半径 0→6m 扩散）
  const shockGeo = new THREE.PlaneGeometry(12.0, 12.0);
  shockGeo.rotateX(-Math.PI / 2);
  const shockMat = configureAlphaSafeBlending(new THREE.ShaderMaterial({
    vertexShader: SHOCKWAVE_VERT,
    fragmentShader: SHOCKWAVE_FRAG,
    uniforms: {
      uProgress: { value: 1.0 },
      uColorLinear: { value: new THREE.Vector3(0.06, 0.90, 1.0) },
    },
    side: THREE.DoubleSide,
  }), 'additive');
  const shockMesh = new THREE.Mesh(shockGeo, shockMat);
  shockMesh.visible = false;
  scene.add(shockMesh);

  let shockTimer = 0;
  const shockDuration = 0.40;
  let shockLocalX = 0;
  let shockAnchorDist = 0;

  function emitSlamWave(xLocal, scrollDist, initialProgress = 0.02) {
    shockTimer = shockDuration * (1 - initialProgress);
    shockLocalX = xLocal;
    shockAnchorDist = scrollDist;
    shockMesh.visible = true;
    shockMat.uniforms.uProgress.value = initialProgress;
  }

  // 3. 贴身擦越（Near-Miss）双层有机随机抖动高压电弧（10 段细白芯 + 柔青外晕）
  const arcGeo = new THREE.BufferGeometry();
  const arcTotalVerts = ARC_BOLT_CAP * ARC_VERTS_PER_BOLT * 2;
  const arcPos = new Float32Array(arcTotalVerts * 3);
  const arcAlphas = new Float32Array(arcTotalVerts);
  const arcAcross = new Float32Array(arcTotalVerts);
  const arcIndices = [];
  for (let b = 0; b < ARC_BOLT_CAP; b++) {
    const base = b * ARC_VERTS_PER_BOLT * 2;
    for (let s = 0; s < ARC_VERTS_PER_BOLT; s++) {
      arcAcross[base + s * 2] = 0;
      arcAcross[base + s * 2 + 1] = 1;
    }
    for (let s = 0; s < ARC_VERTS_PER_BOLT - 1; s++) {
      const i0 = base + s * 2;
      arcIndices.push(i0, i0 + 1, i0 + 2, i0 + 1, i0 + 3, i0 + 2);
    }
  }
  arcGeo.setAttribute('position', new THREE.BufferAttribute(arcPos, 3));
  arcGeo.setAttribute('aAlpha', new THREE.BufferAttribute(arcAlphas, 1));
  arcGeo.setAttribute('aAcross', new THREE.BufferAttribute(arcAcross, 1));
  arcGeo.setIndex(arcIndices);

  const arcMat = configureAlphaSafeBlending(new THREE.ShaderMaterial({
    vertexShader: ARC_VERT,
    fragmentShader: ARC_FRAG,
    uniforms: {
      uCoreLinear: { value: new THREE.Vector3(1.0, 1.0, 1.0) },
      uHaloLinear: { value: new THREE.Vector3(0.24, 0.90, 1.0) },
    },
    side: THREE.DoubleSide,
  }), 'additive');
  const arcMesh = new THREE.Mesh(arcGeo, arcMat);
  arcMesh.frustumCulled = false;
  scene.add(arcMesh);

  const arcActive = new Uint8Array(ARC_BOLT_CAP);
  const arcLife = new Float32Array(ARC_BOLT_CAP);
  const arcOriginX = new Float32Array(ARC_BOLT_CAP);
  const arcOriginY = new Float32Array(ARC_BOLT_CAP);
  const arcOriginZ = new Float32Array(ARC_BOLT_CAP);
  const arcDirX = new Float32Array(ARC_BOLT_CAP);
  const arcDirY = new Float32Array(ARC_BOLT_CAP);
  const arcSeed = new Float32Array(ARC_BOLT_CAP);
  let arcCursor = 0;

  function emitNearMissArc(worldPos, dirX, dirY = 0.25) {
    for (let n = 0; n < 3; n++) {
      const idx = arcCursor;
      arcCursor = (arcCursor + 1) % ARC_BOLT_CAP;
      arcActive[idx] = 1;
      arcLife[idx] = 0.26 + n * 0.04;
      arcOriginX[idx] = worldPos.x;
      arcOriginY[idx] = worldPos.y + 0.15;
      arcOriginZ[idx] = worldPos.z + (n - 1) * 0.55;
      arcDirX[idx] = dirX * (1.2 + n * 0.32);
      arcDirY[idx] = dirY + (n - 1) * 0.28;
      arcSeed[idx] = Math.random() * 100 + n * 19.3;
    }
  }

  // 4. 撞碎障碍霓虹晶屑 InstancedMesh（160 定长池，零 GC）
  const debrisGeo = new THREE.OctahedronGeometry(0.115, 0);
  const debrisMat = configureAlphaSafeBlending(new THREE.ShaderMaterial({
    vertexShader: DEBRIS_VERT,
    fragmentShader: DEBRIS_FRAG,
  }), 'additive');
  const debrisInst = new THREE.InstancedMesh(debrisGeo, debrisMat, DEBRIS_CAP);
  debrisInst.frustumCulled = false;
  const _whiteCol = new THREE.Color(1, 1, 1);
  for (let i = 0; i < DEBRIS_CAP; i++) {
    debrisInst.setColorAt(i, _whiteCol);
  }
  scene.add(debrisInst);

  const dActive = new Uint8Array(DEBRIS_CAP);
  const dLife = new Float32Array(DEBRIS_CAP);
  const dMaxLife = new Float32Array(DEBRIS_CAP);
  const dPx = new Float32Array(DEBRIS_CAP);
  const dPy = new Float32Array(DEBRIS_CAP);
  const dPz = new Float32Array(DEBRIS_CAP);
  const dVx = new Float32Array(DEBRIS_CAP);
  const dVy = new Float32Array(DEBRIS_CAP);
  const dVz = new Float32Array(DEBRIS_CAP);
  const dRot = new Float32Array(DEBRIS_CAP);
  const dScale = new Float32Array(DEBRIS_CAP);
  let debrisCursor = 0;

  function emitSmashDebris(worldPos, colorHex, count = 20) {
    _colTmp.set(colorHex);
    for (let i = 0; i < count; i++) {
      const idx = debrisCursor;
      debrisCursor = (debrisCursor + 1) % DEBRIS_CAP;
      dActive[idx] = 1;
      dMaxLife[idx] = 0.55 + Math.random() * 0.45;
      dLife[idx] = dMaxLife[idx];
      dPx[idx] = worldPos.x + (Math.random() - 0.5) * 0.8;
      dPy[idx] = worldPos.y + Math.random() * 1.1;
      dPz[idx] = worldPos.z + (Math.random() - 0.5) * 0.8;
      const ang = Math.random() * Math.PI * 2;
      const spd = 4.5 + Math.random() * 11.5;
      dVx[idx] = Math.cos(ang) * spd;
      dVy[idx] = 4.2 + Math.random() * 10.5;
      dVz[idx] = Math.sin(ang) * spd * 0.5 + 14.0;
      dRot[idx] = Math.random() * Math.PI * 2;
      dScale[idx] = 0.65 + Math.random() * 1.25;
      debrisInst.setColorAt(idx, _colTmp);
    }
    if (debrisInst.instanceColor) debrisInst.instanceColor.needsUpdate = true;
  }

  // 5. 过载 6s 画面边缘放射状曲速星纹（沿相机周围圆环排列，严守中心通透）
  const warpGeo = new THREE.PlaneGeometry(0.09, 9.5);
  warpGeo.rotateX(Math.PI / 2);
  const warpMat = configureAlphaSafeBlending(new THREE.ShaderMaterial({
    vertexShader: WARP_VERT,
    fragmentShader: WARP_FRAG,
    uniforms: {
      uIntensity: { value: 0.0 },
      uCoreLinear: { value: new THREE.Vector3(0.76, 0.96, 1.0) },
      uEdgeLinear: { value: new THREE.Vector3(0.02, 0.68, 0.96) },
    },
    side: THREE.DoubleSide,
  }), 'additive');
  const warpInst = new THREE.InstancedMesh(warpGeo, warpMat, WARP_STREAK_CAP);
  warpInst.frustumCulled = false;
  warpInst.visible = false;
  scene.add(warpInst);

  const warpAng = new Float32Array(WARP_STREAK_CAP);
  const warpRad = new Float32Array(WARP_STREAK_CAP);
  const warpZ = new Float32Array(WARP_STREAK_CAP);
  const warpLen = new Float32Array(WARP_STREAK_CAP);
  for (let i = 0; i < WARP_STREAK_CAP; i++) {
    warpAng[i] = (i / WARP_STREAK_CAP) * Math.PI * 2 + (i % 7) * 0.13;
    warpRad[i] = 4.6 + ((i * 17) % 100) / 100 * 4.8;
    warpZ[i] = -60 + ((i * 29) % 72);
    warpLen[i] = 0.65 + ((i * 11) % 10) * 0.12;
  }

  const _dummy = new THREE.Object3D();
  const _zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
  const _worldTmp = { x: 0, y: 0, z: 0 };
  let arcDirty = false;
  let debrisDirty = false;

  function clearAll(leftTipPos, rightTipPos) {
    shockTimer = 0;
    shockMesh.visible = false;
    arcActive.fill(0);
    arcAlphas.fill(0);
    arcGeo.attributes.aAlpha.needsUpdate = true;
    arcDirty = false;
    dActive.fill(0);
    for (let i = 0; i < DEBRIS_CAP; i++) debrisInst.setMatrixAt(i, _zeroMat);
    debrisInst.instanceMatrix.needsUpdate = true;
    debrisDirty = false;
    warpInst.visible = false;
    if (leftTipPos && rightTipPos) {
      resetRibbons(leftTipPos, rightTipPos);
    }
  }

  function update(dt, leftTipPos, rightTipPos, scrollDist, forwardSpeed, overdriveMix, cameraPos, time) {
    // 更新双翼尖条带
    stepRibbon(leftRibbon, leftTipPos, dt, forwardSpeed);
    stepRibbon(rightRibbon, rightTipPos, dt, forwardSpeed);

    // 更新砸地冲击波
    if (shockTimer > 0) {
      shockTimer = Math.max(0, shockTimer - dt);
      const p = 1 - shockTimer / shockDuration;
      shockMat.uniforms.uProgress.value = p;
      const zNow = scrollDist - shockAnchorDist;
      trackLocalToWorld(shockLocalX, 0.09, zNow, scrollDist, _worldTmp);
      shockMesh.position.set(_worldTmp.x, _worldTmp.y, _worldTmp.z);
      shockMesh.visible = shockTimer > 0;
    }

    // 更新擦身电弧折线
    let anyArc = false;
    for (let b = 0; b < ARC_BOLT_CAP; b++) {
      const baseV = b * ARC_VERTS_PER_BOLT * 2;
      if (!arcActive[b]) {
        continue;
      }
      arcLife[b] -= dt;
      if (arcLife[b] <= 0) {
        arcActive[b] = 0;
        for (let s = 0; s < ARC_VERTS_PER_BOLT * 2; s++) arcAlphas[baseV + s] = 0;
        arcDirty = true;
        continue;
      }
      anyArc = true;
      arcDirty = true;
      const lifeRatio = Math.min(1, arcLife[b] / 0.28);
      arcOriginZ[b] += forwardSpeed * dt * 0.22;
      const frameSalt = Math.floor(time * 60) * 13.7 + arcSeed[b];
      for (let s = 0; s < ARC_VERTS_PER_BOLT; s++) {
        const u = s / (ARC_VERTS_PER_BOLT - 1);
        const env = Math.sin(u * Math.PI);
        // 非周期哈希伪随机抖动，生成自然不规则高压放电折线
        const h1 = Math.sin((s + 1) * 127.1 + frameSalt * 311.7) * 43758.5453;
        const h2 = Math.sin((s + 1) * 269.5 + frameSalt * 183.3) * 28461.2317;
        const r1 = (h1 - Math.floor(h1)) * 2 - 1;
        const r2 = (h2 - Math.floor(h2)) * 2 - 1;
        const px = arcOriginX[b] + arcDirX[b] * u + r1 * 0.16 * env;
        const py = arcOriginY[b] + arcDirY[b] * u + r2 * 0.26 * env;
        const pz = arcOriginZ[b] + (u - 0.5) * 1.35 + r1 * 0.12 * env;
        const halfW = 0.088 * (0.45 + lifeRatio * 0.55);

        const idx0 = (baseV + s * 2) * 3;
        arcPos[idx0] = px;
        arcPos[idx0 + 1] = py - halfW;
        arcPos[idx0 + 2] = pz;
        arcPos[idx0 + 3] = px;
        arcPos[idx0 + 4] = py + halfW;
        arcPos[idx0 + 5] = pz;

        const a = lifeRatio * (0.35 + 0.65 * env);
        arcAlphas[baseV + s * 2] = a;
        arcAlphas[baseV + s * 2 + 1] = a;
      }
    }
    if (arcDirty) {
      arcGeo.attributes.position.needsUpdate = true;
      arcGeo.attributes.aAlpha.needsUpdate = true;
      arcDirty = anyArc;
    }

    // 更新霓虹晶屑碎片物理
    let anyDebris = false;
    for (let i = 0; i < DEBRIS_CAP; i++) {
      if (!dActive[i]) continue;
      dLife[i] -= dt;
      if (dLife[i] <= 0 || dPz[i] > 4.2) {
        dActive[i] = 0;
        debrisInst.setMatrixAt(i, _zeroMat);
        debrisDirty = true;
        continue;
      }
      anyDebris = true;
      debrisDirty = true;
      dVy[i] -= 28.0 * dt;
      dPx[i] += dVx[i] * dt;
      dPy[i] += dVy[i] * dt;
      dPz[i] += (dVz[i] + forwardSpeed * 0.45) * dt;
      if (dPy[i] < 0.12) {
        dPy[i] = 0.12;
        dVy[i] = Math.abs(dVy[i]) * 0.45;
      }
      dRot[i] += dt * 9.5;
      const sc = dScale[i] * Math.min(1, (dLife[i] / dMaxLife[i]) * 1.4);
      _dummy.position.set(dPx[i], dPy[i], dPz[i]);
      _dummy.rotation.set(dRot[i], dRot[i] * 1.3, dRot[i] * 0.7);
      _dummy.scale.set(sc, sc * 1.35, sc);
      _dummy.updateMatrix();
      debrisInst.setMatrixAt(i, _dummy.matrix);
    }
    if (debrisDirty) {
      debrisInst.instanceMatrix.needsUpdate = true;
      debrisDirty = anyDebris;
    }

    // 更新过载边缘曲速星纹
    const showWarp = overdriveMix > 0.015;
    warpInst.visible = showWarp;
    if (showWarp) {
      warpMat.uniforms.uIntensity.value = overdriveMix * 0.85;
      const streakSpeed = forwardSpeed * 2.1;
      for (let i = 0; i < WARP_STREAK_CAP; i++) {
        warpZ[i] += streakSpeed * dt;
        if (warpZ[i] > 12) warpZ[i] -= 72;
        const ang = warpAng[i];
        const rad = warpRad[i];
        _dummy.position.set(
          cameraPos.x + Math.cos(ang) * rad,
          cameraPos.y + Math.sin(ang) * rad * 0.72,
          warpZ[i],
        );
        _dummy.rotation.set(0, 0, ang);
        _dummy.scale.set(1, 1, warpLen[i] * (0.7 + overdriveMix * 0.9));
        _dummy.updateMatrix();
        warpInst.setMatrixAt(i, _dummy.matrix);
      }
      warpInst.instanceMatrix.needsUpdate = true;
    }
  }

  function dispose() {
    leftRibbon.geo.dispose();
    rightRibbon.geo.dispose();
    ribbonMat.dispose();
    shockGeo.dispose();
    shockMat.dispose();
    arcGeo.dispose();
    arcMat.dispose();
    debrisInst.dispose();
    debrisGeo.dispose();
    debrisMat.dispose();
    warpInst.dispose();
    warpGeo.dispose();
    warpMat.dispose();
  }

  return {
    setRibbonColor,
    resetRibbons,
    emitSlamWave,
    emitNearMissArc,
    emitSmashDebris,
    clearAll,
    update,
    warmupTargets: [leftRibbon.mesh, shockMesh, arcMesh, debrisInst, warpInst],
    dispose,
  };
}
