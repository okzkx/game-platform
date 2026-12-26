// L2 无罩果冻水体与粒子层：64×64 实时波动方程、透明水顶面与无缝水体四壁、1.6px 冰蓝弯月面细边、丁达尔光柱及泡沫水花气泡池

import * as THREE from 'three';
import { GLSL_JELLY_DEFORM_CHUNK } from './jellySpring.js';
import {
  SLICE_HALF,
  buildSlicePerimeterLoop,
  clamp,
  lerp,
  mapGridToRoundedSlice,
  sdSlice2D,
} from './mathNoise.js';
import { evalBaseTerrainY, evalLocalRestWaterY } from './terrainStrata.js';

export const WATER_SEG = 64;
const STRIDE = WATER_SEG + 1;
const VERT_COUNT = STRIDE * STRIDE;

const WATER_TOP_VERT = /* glsl */ `
${GLSL_JELLY_DEFORM_CHUNK}
attribute float aDepth;
attribute float aEdgeDist;
attribute float aEnergy;

varying vec3 vWorldPos;
varying vec3 vUndeformedPos;
varying vec3 vNormal;
varying float vDepth;
varying float vEdgeDist;
varying float vEnergy;

void main() {
  vUndeformedPos = position;
  vDepth = aDepth;
  vEdgeDist = aEdgeDist;
  vEnergy = aEnergy;
  vec3 defPos = gpEvalJellyDeform(position);
  vWorldPos = defPos;
  vNormal = normalize(normal);
  gl_Position = projectionMatrix * viewMatrix * vec4(defPos, 1.0);
}
`;

const WATER_TOP_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uBgCenterSRGB;
uniform float uClarity;
uniform float uTurbidity;
uniform float uNightFactor;
uniform float uTime;

varying vec3 vWorldPos;
varying vec3 vUndeformedPos;
varying vec3 vNormal;
varying float vDepth;
varying float vEdgeDist;
varying float vEnergy;

vec3 srgbToLinear(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}

void main() {
  // 干沙陆地处平滑丢弃，绝不外包塑料壳，让海岛自然探出水面
  if (vDepth < -0.012) discard;

  vec3 N = normalize(vNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float NdotV = clamp(dot(N, V), 0.0, 1.0);

  // Beer-Lambert 深度透射与莫兰迪浅滩→深海青碧色阶 (#8fd4d2 → #3fa9b7 → #1b5c6d)
  float d = max(vDepth, 0.0);
  vec3 shallowCol = vec3(0.285, 0.655, 0.642);
  vec3 midCol     = vec3(0.052, 0.415, 0.492);
  vec3 deepCol    = vec3(0.012, 0.128, 0.185);
  vec3 nightTint  = vec3(0.018, 0.062, 0.138);

  vec3 waterCol = mix(shallowCol, midCol, smoothstep(0.04, 0.42, d));
  waterCol = mix(waterCol, deepCol, smoothstep(0.36, 1.05, d));
  waterCol = mix(waterCol, mix(waterCol * 0.42, nightTint, 0.64), uNightFactor);

  // 巨蟹苏醒泥沙浑浊混合 (#8a6a48 → #5e4630)
  vec3 turbidCol = mix(vec3(0.254, 0.145, 0.066), vec3(0.112, 0.062, 0.029), smoothstep(0.15, 0.85, d));
  waterCol = mix(waterCol, turbidCol, uTurbidity * 0.78);

  // 菲涅耳天空/宣纸微反射 (F0 = 0.02)
  float fresnel = 0.02 + 0.98 * pow(1.0 - NdotV, 4.2);
  vec3 skyLin = srgbToLinear(uBgCenterSRGB);
  waterCol = mix(waterCol, skyLin, fresnel * mix(0.28, 0.24, uNightFactor));

  // 太阳 / 月光锐利微闪点 (交由柔和 Bloom 晕染，克制不死白)
  vec3 L = normalize(uSunDir);
  vec3 H = normalize(L + V);
  float specBroad = pow(max(dot(N, H), 0.0), 110.0) * 0.16;
  float specGlint = pow(max(dot(N, H), 0.0), 720.0) * mix(1.65, 1.05, uNightFactor);
  vec3 glintCol = mix(vec3(1.0, 0.96, 0.88), vec3(0.78, 0.88, 1.0), uNightFactor);
  waterCol += glintCol * (specBroad + specGlint) * (1.0 - uTurbidity * 0.65);

  // 岸线动态呼吸细白沫 (#f4f1ea)
  float breath = 0.056 + 0.020 * sin(uTime * 1.45 + vUndeformedPos.x * 2.1 - vUndeformedPos.z * 1.7);
  float shoreFoam = (1.0 - smoothstep(0.008, breath, d)) * smoothstep(-0.01, 0.016, d);
  float energyFoam = smoothstep(0.08, 0.34, vEnergy) * 0.48;
  float foamMask = clamp(shoreFoam * 0.62 + energyFoam, 0.0, 0.76);
  vec3 foamCol = mix(vec3(0.88, 0.86, 0.81), vec3(0.55, 0.66, 0.82), uNightFactor * 0.72);
  waterCol = mix(waterCol, foamCol, foamMask);

  // 夜间搅水轨迹与岸线蓝眼泪生物荧光（强度 <= 0.65，绝不压过弯月面）
  if (uNightFactor > 0.15) {
    float bio = clamp(vEnergy * 1.65 + shoreFoam * 0.42, 0.0, 1.0) * smoothstep(0.15, 0.82, uNightFactor);
    waterCol += vec3(0.14, 0.82, 0.88) * bio * 0.62;
  }

  // 清透树脂果冻水体透明度：浅滩近乎全透露沙与焦散，深海保持晶莹青透而不糊成死蓝带
  float clearMod = mix(1.28, 0.72, clamp(uClarity, 0.0, 1.0));
  float alpha = clamp((0.06 + (1.0 - exp(-d * 1.32 * clearMod)) * 0.56) * smoothstep(-0.012, 0.032, vDepth), 0.0, 0.72);
  alpha = max(alpha, foamMask * 0.72);
  alpha = mix(alpha, 0.88, uTurbidity * 0.55 * smoothstep(0.02, 0.15, d));

  // 核心视觉锚点：fwidth 屏幕空间 1.6px 冰蓝弯月面高光细边 (#e6f7ff + #2f6f7a 下暗折射细线)
  float edgePx = abs(vEdgeDist) / max(fwidth(vEdgeDist), 1e-4);
  float edgeMask = smoothstep(0.02, 0.09, d);
  float meniscusCore = smoothstep(2.05, 0.32, edgePx) * edgeMask;
  float meniscusSub = smoothstep(3.4, 1.7, edgePx) * (1.0 - smoothstep(1.85, 0.8, edgePx)) * edgeMask;

  vec3 menCol = mix(vec3(0.79, 0.94, 1.0), vec3(0.38, 0.72, 1.0), uNightFactor);
  vec3 subRimCol = vec3(0.030, 0.158, 0.195); // #2f6f7a 折射暗线
  float shimmer = 0.76 + 0.24 * fresnel;

  waterCol = mix(waterCol, subRimCol, meniscusSub * 0.32);
  waterCol = mix(waterCol, menCol * 1.24, meniscusCore * 0.88 * shimmer);
  alpha = max(alpha, meniscusCore * 0.92);

  gl_FragColor = vec4(waterCol, alpha);
}
`;

const WATER_WALL_VERT = /* glsl */ `
${GLSL_JELLY_DEFORM_CHUNK}
attribute float aWallV;
attribute float aWallHeight;
attribute float aCornerMask;

varying vec3 vWorldPos;
varying vec3 vNormal;
varying float vWallV;
varying float vWallHeight;
varying float vCornerMask;

void main() {
  vWallV = aWallV;
  vWallHeight = aWallHeight;
  vCornerMask = aCornerMask;
  vec3 defPos = gpEvalJellyDeform(position);
  vWorldPos = defPos;
  vNormal = normalize(normal);
  gl_Position = projectionMatrix * viewMatrix * vec4(defPos, 1.0);
}
`;

const WATER_WALL_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uBgCenterSRGB;
uniform float uClarity;
uniform float uTurbidity;
uniform float uNightFactor;

varying vec3 vWorldPos;
varying vec3 vNormal;
varying float vWallV;
varying float vWallHeight;
varying float vCornerMask;

vec3 srgbToLinear(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}

void main() {
  // 陆地干切面处水柱高度为 0 直接剔除，不留任何多余透明膜
  if (vWallHeight < 0.015) discard;

  vec3 N = normalize(vNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float NdotV = clamp(abs(dot(N, V)), 0.0, 1.0);
  float fresnel = pow(1.0 - NdotV, 3.2);

  // 水壁纵向果冻青蓝渐变（上缘 #7cc6c6 → 下缘 #1d5866）
  vec3 topCol = vec3(0.205, 0.568, 0.568);
  vec3 botCol = vec3(0.012, 0.098, 0.135);
  vec3 col = mix(topCol, botCol, smoothstep(0.0, 1.0, vWallV));
  col = mix(col, vec3(0.018, 0.055, 0.115), uNightFactor * 0.65);

  // 浑浊泥沙云（巨蟹苏醒时由内向外漫出浑褐水雾）
  vec3 turbidCol = mix(vec3(0.24, 0.14, 0.065), vec3(0.11, 0.06, 0.028), vWallV);
  col = mix(col, turbidCol, uTurbidity * 0.80);

  // 圆角处竖向果冻内折射高光（宽度约 8%，#e8f6f6 alpha 0.14）
  col += vec3(0.81, 0.93, 0.93) * vCornerMask * (0.14 + 0.10 * fresnel) * (1.0 - uNightFactor * 0.45);
  col = mix(col, srgbToLinear(uBgCenterSRGB), fresnel * 0.24);

  // 上缘 1.6px 冰蓝弯月面高光边 + 下方 0.5px 暗折射细线 + 底缝微透光边
  float topPx = vWallV / max(fwidth(vWallV), 1e-4);
  float botPx = (1.0 - vWallV) / max(fwidth(vWallV), 1e-4);

  float topMeniscus = smoothstep(2.1, 0.35, topPx);
  float subDarkLine = smoothstep(3.3, 1.7, topPx) * (1.0 - smoothstep(1.85, 0.9, topPx));
  float botSeam = smoothstep(1.5, 0.25, botPx);

  vec3 menCol = mix(vec3(0.79, 0.94, 1.0), vec3(0.38, 0.72, 1.0), uNightFactor);
  col = mix(col, vec3(0.030, 0.158, 0.195), subDarkLine * 0.34);
  col = mix(col, menCol * 1.24, topMeniscus * 0.90);
  col = mix(col, vec3(0.62, 0.82, 0.88), botSeam * 0.22);

  float clearMod = mix(1.25, 0.74, clamp(uClarity, 0.0, 1.0));
  float alpha = clamp(mix(0.24, 0.56, vWallV) * clearMod, 0.18, 0.68);
  alpha = mix(alpha, 0.86, uTurbidity * 0.55);
  alpha = max(alpha, topMeniscus * 0.90);
  alpha *= smoothstep(0.015, 0.055, vWallHeight);

  gl_FragColor = vec4(col, alpha);
}
`;

const LIGHT_SHAFT_VERT = /* glsl */ `
${GLSL_JELLY_DEFORM_CHUNK}
varying vec2 vUv;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  wp.xyz = gpEvalJellyDeform(wp.xyz);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const LIGHT_SHAFT_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uOpacity;
uniform vec3 uColor;
varying vec2 vUv;

void main() {
  if (uOpacity <= 0.002) discard;
  // 横向柔和钟形分布 + 顶 0.12 淡入 + 底部柔隐，绝无硬切边
  float across = sin(vUv.x * 3.14159265);
  across = pow(max(across, 0.0), 1.85);
  float topFade = smoothstep(1.0, 0.86, vUv.y);
  float botFade = smoothstep(0.0, 0.58, vUv.y);
  float shimmer = 0.76 + 0.24 * sin(uTime * 1.85 + vUv.x * 5.2 + vUv.y * 2.1);
  float a = across * topFade * botFade * shimmer * uOpacity;
  gl_FragColor = vec4(uColor * a, 0.0);
}
`;

export function createWaterSystem(jellySpring) {
  const group = new THREE.Group();
  group.name = 'WaterSystemGroup';

  // 1. 64×64 双射圆角网格预计算
  const gridX = new Float32Array(VERT_COUNT);
  const gridZ = new Float32Array(VERT_COUNT);
  const terrainY = new Float32Array(VERT_COUNT);
  const edgeDist = new Float32Array(VERT_COUNT);
  const waveCurr = new Float32Array(VERT_COUNT);
  const wavePrev = new Float32Array(VERT_COUNT);
  const waveNext = new Float32Array(VERT_COUNT);
  const waveEnergy = new Float32Array(VERT_COUNT);

  const tmpPt = { x: 0, z: 0 };
  for (let iz = 0; iz <= WATER_SEG; iz += 1) {
    const v = -1 + (2 * iz) / WATER_SEG;
    for (let ix = 0; ix <= WATER_SEG; ix += 1) {
      const u = -1 + (2 * ix) / WATER_SEG;
      mapGridToRoundedSlice(u, v, tmpPt);
      const idx = iz * STRIDE + ix;
      gridX[idx] = tmpPt.x;
      gridZ[idx] = tmpPt.z;
      terrainY[idx] = evalBaseTerrainY(tmpPt.x, tmpPt.z);
      edgeDist[idx] = sdSlice2D(tmpPt.x, tmpPt.z);
    }
  }

  // 2. 水体顶面几何与材质
  const topPositions = new Float32Array(VERT_COUNT * 3);
  const topNormals = new Float32Array(VERT_COUNT * 3);
  const topDepths = new Float32Array(VERT_COUNT);
  const topIndices = new Uint32Array(WATER_SEG * WATER_SEG * 6);

  for (let i = 0; i < VERT_COUNT; i += 1) {
    topPositions[i * 3] = gridX[i];
    topPositions[i * 3 + 1] = 1.15;
    topPositions[i * 3 + 2] = gridZ[i];
    topNormals[i * 3 + 1] = 1;
  }

  let ptr = 0;
  for (let iz = 0; iz < WATER_SEG; iz += 1) {
    for (let ix = 0; ix < WATER_SEG; ix += 1) {
      const a = iz * STRIDE + ix;
      const b = a + 1;
      const c = a + STRIDE;
      const d = c + 1;
      topIndices[ptr++] = a;
      topIndices[ptr++] = c;
      topIndices[ptr++] = b;
      topIndices[ptr++] = b;
      topIndices[ptr++] = c;
      topIndices[ptr++] = d;
    }
  }

  const topGeo = new THREE.BufferGeometry();
  const topPosAttr = new THREE.BufferAttribute(topPositions, 3);
  const topNormAttr = new THREE.BufferAttribute(topNormals, 3);
  const topDepthAttr = new THREE.BufferAttribute(topDepths, 1);
  const topEnergyAttr = new THREE.BufferAttribute(waveEnergy, 1);
  topGeo.setAttribute('position', topPosAttr);
  topGeo.setAttribute('normal', topNormAttr);
  topGeo.setAttribute('aDepth', topDepthAttr);
  topGeo.setAttribute('aEdgeDist', new THREE.BufferAttribute(edgeDist, 1));
  topGeo.setAttribute('aEnergy', topEnergyAttr);
  topGeo.setIndex(new THREE.BufferAttribute(topIndices, 1));

  const sharedWaterUniforms = {
    ...jellySpring.uniforms,
    uSunDir: { value: new THREE.Vector3(-0.4, 0.79, 0.45) },
    uSunColor: { value: new THREE.Color('#fff3e0') },
    uBgCenterSRGB: { value: new THREE.Vector3(0.949, 0.929, 0.89) },
    uClarity: { value: 0.78 },
    uTurbidity: { value: 0 },
    uNightFactor: { value: 0 },
    uTime: { value: 0 },
  };

  const waterTopMat = new THREE.ShaderMaterial({
    vertexShader: WATER_TOP_VERT,
    fragmentShader: WATER_TOP_FRAG,
    uniforms: sharedWaterUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendEquationAlpha: THREE.AddEquation,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });

  const waterTopMesh = new THREE.Mesh(topGeo, waterTopMat);
  waterTopMesh.renderOrder = 3;
  group.add(waterTopMesh);

  // 3. 四周透明水体切割侧壁（严格复用 WATER_SEG 外圈顶点索引，波线与地层零缝隙咬合）
  const perimeter = buildSlicePerimeterLoop(WATER_SEG);
  const perimCount = perimeter.length;
  // 映射每个外圈点到 65×65 网格顶点索引（保证与顶面波高 100% 同点）
  const perimGridIndices = new Int32Array(perimCount);
  let pCursor = 0;
  for (let i = 0; i < WATER_SEG; i += 1) perimGridIndices[pCursor++] = WATER_SEG * STRIDE + i;
  for (let i = 0; i < WATER_SEG; i += 1) perimGridIndices[pCursor++] = (WATER_SEG - i) * STRIDE + WATER_SEG;
  for (let i = 0; i < WATER_SEG; i += 1) perimGridIndices[pCursor++] = WATER_SEG - i;
  for (let i = 0; i < WATER_SEG; i += 1) perimGridIndices[pCursor++] = i * STRIDE;

  const wallRows = 5; // 垂直细分 5 层，随果冻形变自然柔弯
  const wallRingStride = perimCount + 1;
  const wallVertCount = (wallRows + 1) * wallRingStride;
  const wallPos = new Float32Array(wallVertCount * 3);
  const wallNorm = new Float32Array(wallVertCount * 3);
  const wallVAttr = new Float32Array(wallVertCount);
  const wallHAttr = new Float32Array(wallVertCount);
  const wallCornerAttr = new Float32Array(wallVertCount);

  for (let r = 0; r <= wallRows; r += 1) {
    const vFrac = r / wallRows;
    for (let i = 0; i <= perimCount; i += 1) {
      const p = perimeter[i % perimCount];
      const idx = r * wallRingStride + i;
      wallPos[idx * 3] = p.x;
      wallPos[idx * 3 + 1] = 1.0;
      wallPos[idx * 3 + 2] = p.z;
      wallNorm[idx * 3] = p.nx;
      wallNorm[idx * 3 + 1] = 0;
      wallNorm[idx * 3 + 2] = p.nz;
      wallVAttr[idx] = vFrac;
      // 圆角区域标记（用于竖向内折射果冻高光）
      const cornerVal = Math.abs(p.nx) > 0.25 && Math.abs(p.nz) > 0.25 ? Math.min(Math.abs(p.nx), Math.abs(p.nz)) * 1.414 : 0;
      wallCornerAttr[idx] = cornerVal;
    }
  }

  const wallIndices = new Uint32Array(wallRows * perimCount * 6);
  let wPtr = 0;
  for (let r = 0; r < wallRows; r += 1) {
    for (let i = 0; i < perimCount; i += 1) {
      const a = r * wallRingStride + i;
      const b = a + 1;
      const c = a + wallRingStride;
      const d = c + 1;
      wallIndices[wPtr++] = a;
      wallIndices[wPtr++] = c;
      wallIndices[wPtr++] = b;
      wallIndices[wPtr++] = b;
      wallIndices[wPtr++] = c;
      wallIndices[wPtr++] = d;
    }
  }

  const wallGeo = new THREE.BufferGeometry();
  const wallPosBuffer = new THREE.BufferAttribute(wallPos, 3);
  const wallHBuffer = new THREE.BufferAttribute(wallHAttr, 1);
  wallGeo.setAttribute('position', wallPosBuffer);
  wallGeo.setAttribute('normal', new THREE.BufferAttribute(wallNorm, 3));
  wallGeo.setAttribute('aWallV', new THREE.BufferAttribute(wallVAttr, 1));
  wallGeo.setAttribute('aWallHeight', wallHBuffer);
  wallGeo.setAttribute('aCornerMask', new THREE.BufferAttribute(wallCornerAttr, 1));
  wallGeo.setIndex(new THREE.BufferAttribute(wallIndices, 1));

  const waterWallMat = new THREE.ShaderMaterial({
    vertexShader: WATER_WALL_VERT,
    fragmentShader: WATER_WALL_FRAG,
    uniforms: sharedWaterUniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendEquationAlpha: THREE.AddEquation,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });

  const waterWallMesh = new THREE.Mesh(wallGeo, waterWallMat);
  waterWallMesh.renderOrder = 2;
  group.add(waterWallMesh);

  // 4. 水下倾斜丁达尔体积光柱（5 片交叉柔边光束，深水纵深高光）
  const shaftsGroup = new THREE.Group();
  const shaftMat = new THREE.ShaderMaterial({
    vertexShader: LIGHT_SHAFT_VERT,
    fragmentShader: LIGHT_SHAFT_FRAG,
    uniforms: {
      ...jellySpring.uniforms,
      uTime: sharedWaterUniforms.uTime,
      uOpacity: { value: 0.11 },
      uColor: { value: new THREE.Color('#fff5dc') },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendEquationAlpha: THREE.AddEquation,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  });
  const shaftConfigs = [
    { x: -2.05, z: 1.85, w: 0.52, h: 0.82, ry: 0.45 },
    { x: -1.35, z: 2.35, w: 0.44, h: 0.78, ry: -0.35 },
    { x: -2.42, z: 0.72, w: 0.56, h: 0.84, ry: 0.85 },
    { x: -0.95, z: 1.25, w: 0.38, h: 0.72, ry: 0.15 },
    { x: -1.85, z: -0.15, w: 0.42, h: 0.74, ry: -0.65 },
  ];
  const shaftGeos = [];
  for (let i = 0; i < shaftConfigs.length; i += 1) {
    const cfg = shaftConfigs[i];
    const g = new THREE.PlaneGeometry(cfg.w, cfg.h, 1, 1);
    shaftGeos.push(g);
    const m = new THREE.Mesh(g, shaftMat);
    m.position.set(cfg.x, 0.78, cfg.z);
    m.rotation.set(0.24, cfg.ry, -0.34);
    m.renderOrder = 1;
    shaftsGroup.add(m);
  }
  group.add(shaftsGroup);

  // 5. 预分配 InstancedMesh 粒子池（热循环零 new / 零 GC）：柔和羽化水彩白沫涟漪环、飞溅水花微滴、深水慢升气泡
  const MAX_FOAM = 36;
  const foamTexCanvas = document.createElement('canvas');
  foamTexCanvas.width = 128;
  foamTexCanvas.height = 128;
  const fctx = foamTexCanvas.getContext('2d');
  fctx.clearRect(0, 0, 128, 128);
  const fGrad = fctx.createRadialGradient(64, 64, 34, 64, 64, 62);
  fGrad.addColorStop(0.0, 'rgba(244, 241, 234, 0.0)');
  fGrad.addColorStop(0.56, 'rgba(244, 241, 234, 0.04)');
  fGrad.addColorStop(0.76, 'rgba(244, 241, 234, 0.46)');
  fGrad.addColorStop(0.88, 'rgba(244, 241, 234, 0.24)');
  fGrad.addColorStop(1.0, 'rgba(244, 241, 234, 0.0)');
  fctx.fillStyle = fGrad;
  fctx.fillRect(0, 0, 128, 128);
  const foamTex = new THREE.CanvasTexture(foamTexCanvas);

  const foamGeo = new THREE.PlaneGeometry(2.0, 2.0);
  foamGeo.rotateX(-Math.PI / 2);
  const foamMat = new THREE.MeshBasicMaterial({
    map: foamTex,
    color: '#ffffff',
    transparent: true,
    opacity: 0.58,
    depthWrite: false,
  });
  jellySpring.injectMaterial(foamMat, { cacheTag: 'gp-foam-ring-v2' });
  const foamMesh = new THREE.InstancedMesh(foamGeo, foamMat, MAX_FOAM);
  foamMesh.renderOrder = 4;
  foamMesh.frustumCulled = false;
  const foamSlots = Array.from({ length: MAX_FOAM }, () => ({
    alive: false,
    x: 0,
    z: 0,
    age: 0,
    maxAge: 1,
    maxRadius: 0.5,
  }));
  let foamCursor = 0;
  group.add(foamMesh);

  const MAX_DROPS = 96;
  const dropGeo = new THREE.SphereGeometry(0.022, 6, 5);
  const dropMat = new THREE.MeshStandardMaterial({
    color: '#e6f7ff',
    roughness: 0.15,
    metalness: 0.0,
    transparent: true,
    opacity: 0.85,
  });
  jellySpring.injectMaterial(dropMat, { cacheTag: 'gp-splash-drop-v1' });
  const dropMesh = new THREE.InstancedMesh(dropGeo, dropMat, MAX_DROPS);
  dropMesh.renderOrder = 4;
  dropMesh.frustumCulled = false;
  const dropSlots = Array.from({ length: MAX_DROPS }, () => ({
    alive: false,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    scale: 1,
  }));
  let dropCursor = 0;
  group.add(dropMesh);

  const MAX_BUBBLES = 36;
  const bubbleGeo = new THREE.SphereGeometry(0.018, 6, 5);
  const bubbleMat = new THREE.MeshBasicMaterial({
    color: '#dff6fa',
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  jellySpring.injectMaterial(bubbleMat, { cacheTag: 'gp-bubble-v1' });
  const bubbleMesh = new THREE.InstancedMesh(bubbleGeo, bubbleMat, MAX_BUBBLES);
  bubbleMesh.renderOrder = 2;
  bubbleMesh.frustumCulled = false;
  const bubbleSlots = Array.from({ length: MAX_BUBBLES }, (_, i) => ({
    x: -2.9 + ((i * 0.73) % 3.2),
    z: -0.6 + ((i * 1.19) % 3.7),
    y: 0.48 + (i % 7) * 0.09,
    speed: 0.11 + (i % 5) * 0.028,
    phase: i * 0.9,
    scale: 0.65 + (i % 4) * 0.25,
  }));
  group.add(bubbleMesh);

  const _dummy = new THREE.Object3D();
  const _zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < MAX_FOAM; i += 1) foamMesh.setMatrixAt(i, _zeroMat);
  for (let i = 0; i < MAX_DROPS; i += 1) dropMesh.setMatrixAt(i, _zeroMat);
  foamMesh.instanceMatrix.needsUpdate = true;
  dropMesh.instanceMatrix.needsUpdate = true;

  let currentTideY = 1.15;

  /** 将世界 (x, z) 近似映射到 64×64 高度场网格索引 */
  function worldToGridCoord(x, z) {
    const gx = ((x / SLICE_HALF + 1) * 0.5) * WATER_SEG;
    const gz = ((z / SLICE_HALF + 1) * 0.5) * WATER_SEG;
    return {
      ix: clamp(Math.round(gx), 1, WATER_SEG - 1),
      iz: clamp(Math.round(gz), 1, WATER_SEG - 1),
    };
  }

  /** 在指定水面点注入波纹、同心白沫圈与飞溅水滴 */
  function disturb(x, z, strength = 0.08, spawnDrops = 5, spawnFoam = true) {
    if (sdSlice2D(x, z) > -0.05) return;
    const { ix, iz } = worldToGridCoord(x, z);
    const centerIdx = iz * STRIDE + ix;
    if (evalLocalRestWaterY(x, z, currentTideY) - terrainY[centerIdx] < 0.02) return;

    const rCells = 2;
    for (let dz = -rCells; dz <= rCells; dz += 1) {
      for (let dx = -rCells; dx <= rCells; dx += 1) {
        const nx = ix + dx;
        const nz = iz + dz;
        if (nx <= 0 || nx >= WATER_SEG || nz <= 0 || nz >= WATER_SEG) continue;
        const dist = Math.hypot(dx, dz);
        if (dist > rCells) continue;
        const falloff = Math.cos((dist / (rCells + 0.5)) * Math.PI * 0.5);
        const idx = nz * STRIDE + nx;
        waveCurr[idx] = clamp(waveCurr[idx] - strength * falloff, -0.14, 0.14);
        waveEnergy[idx] = clamp(waveEnergy[idx] + Math.abs(strength) * 6.5 * falloff, 0, 1);
      }
    }

    if (spawnFoam) {
      const slot = foamSlots[foamCursor];
      foamCursor = (foamCursor + 1) % MAX_FOAM;
      slot.alive = true;
      slot.x = x;
      slot.z = z;
      slot.age = 0;
      slot.maxAge = 0.85 + Math.random() * 0.45;
      slot.maxRadius = 0.24 + clamp(Math.abs(strength) * 3.8, 0.12, 0.52);
    }

    const dropCount = Math.min(spawnDrops, 14);
    const surfY = sampleWaterSurfaceY(x, z);
    for (let i = 0; i < dropCount; i += 1) {
      const dSlot = dropSlots[dropCursor];
      dropCursor = (dropCursor + 1) % MAX_DROPS;
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.35 + Math.random() * 0.95;
      dSlot.alive = true;
      dSlot.x = x + (Math.random() - 0.5) * 0.08;
      dSlot.y = surfY + 0.02;
      dSlot.z = z + (Math.random() - 0.5) * 0.08;
      dSlot.vx = Math.cos(ang) * spd;
      dSlot.vy = 1.15 + Math.random() * 1.45;
      dSlot.vz = Math.sin(ang) * spd;
      dSlot.scale = 0.65 + Math.random() * 0.75;
    }
  }

  /** 采样任意 (x, z) 处实时水面高度（供海盗船、浮木与交互拾取调用） */
  function sampleWaterSurfaceY(x, z) {
    const restY = evalLocalRestWaterY(x, z, currentTideY);
    const { ix, iz } = worldToGridCoord(x, z);
    return restY + waveCurr[iz * STRIDE + ix];
  }

  /** 采样实时水面法线（供海盗船与浮木随浪自然摇晃） */
  function sampleWaterNormal(x, z, out = new THREE.Vector3()) {
    const { ix, iz } = worldToGridCoord(x, z);
    const hL = waveCurr[iz * STRIDE + Math.max(0, ix - 1)];
    const hR = waveCurr[iz * STRIDE + Math.min(WATER_SEG, ix + 1)];
    const hD = waveCurr[Math.max(0, iz - 1) * STRIDE + ix];
    const hU = waveCurr[Math.min(WATER_SEG, iz + 1) * STRIDE + ix];
    const dx = (SLICE_HALF * 2) / WATER_SEG;
    return out.set((hL - hR) / (2 * dx), 1.0, (hD - hU) / (2 * dx)).normalize();
  }

  /** 采样局部水波扰动能量（供鱼群受惊散开调用） */
  function sampleWaveEnergy(x, z) {
    const { ix, iz } = worldToGridCoord(x, z);
    return waveEnergy[iz * STRIDE + ix];
  }

  function step(dt, snap, elapsedSec) {
    currentTideY = snap.tideY;
    const waveStr = snap.waveStrength;

    // 1. CPU 2D 阻尼波动方程（2 子步稳定积分）+ 海岸反射 + 果冻晃动惯性荡水
    const c2 = 0.21;
    const damping = lerp(0.968, 0.985, waveStr);
    const sloshX = jellySpring.state.vx * 0.0011;
    const sloshZ = jellySpring.state.vz * 0.0011;

    for (let sub = 0; sub < 2; sub += 1) {
      for (let iz = 1; iz < WATER_SEG; iz += 1) {
        const row = iz * STRIDE;
        for (let ix = 1; ix < WATER_SEG; ix += 1) {
          const i = row + ix;
          const rest = evalLocalRestWaterY(gridX[i], gridZ[i], currentTideY);
          if (rest - terrainY[i] < 0.015) {
            waveNext[i] = 0;
            continue;
          }
          const lap =
            waveCurr[i - 1] + waveCurr[i + 1] + waveCurr[i - STRIDE] + waveCurr[i + STRIDE] - 4 * waveCurr[i];
          waveNext[i] = clamp((2 * waveCurr[i] - wavePrev[i] + c2 * lap) * damping, -0.16, 0.16);
        }
      }
      // 柔和开放边反射（让水壁波浪平滑呼吸不炸边）
      for (let k = 0; k <= WATER_SEG; k += 1) {
        waveNext[k] = waveNext[STRIDE + k] * 0.85;
        waveNext[WATER_SEG * STRIDE + k] = waveNext[(WATER_SEG - 1) * STRIDE + k] * 0.85;
        waveNext[k * STRIDE] = waveNext[k * STRIDE + 1] * 0.85;
        waveNext[k * STRIDE + WATER_SEG] = waveNext[k * STRIDE + WATER_SEG - 1] * 0.85;
      }
      wavePrev.set(waveCurr);
      waveCurr.set(waveNext);
    }

    // 2. 写入顶面实时高度、水深与中心差分平滑法线
    const ambientAmp = 0.004 + waveStr * 0.022;
    const inv2Dx = WATER_SEG / (SLICE_HALF * 4);
    const eDecay = Math.exp(-dt * 1.9);

    for (let iz = 0; iz <= WATER_SEG; iz += 1) {
      const row = iz * STRIDE;
      for (let ix = 0; ix <= WATER_SEG; ix += 1) {
        const i = row + ix;
        const wx = gridX[i];
        const wz = gridZ[i];
        const restY = evalLocalRestWaterY(wx, wz, currentTideY);
        const rawDepth = restY - terrainY[i];

        // 3 组自然微风毛细涌浪 + 果冻晃动惯性倾荡
        const wind =
          rawDepth > 0.02
            ? (Math.sin(wx * 1.45 + wz * 0.85 + elapsedSec * 1.75) * 0.55 +
                Math.sin(wx * 2.35 - wz * 1.95 - elapsedSec * 2.15) * 0.30 +
                Math.cos((wx - wz) * 1.15 + elapsedSec * 1.25) * 0.25) *
                ambientAmp +
              (wx * sloshX + wz * sloshZ)
            : 0;

        const hTotal = restY + waveCurr[i] + wind;
        topPositions[i * 3 + 1] = hTotal;
        topDepths[i] = hTotal - terrainY[i];
        waveEnergy[i] = clamp(waveEnergy[i] * eDecay + Math.abs(waveCurr[i]) * 0.45, 0, 1);
      }
    }

    for (let iz = 0; iz <= WATER_SEG; iz += 1) {
      const row = iz * STRIDE;
      const izM = Math.max(0, iz - 1) * STRIDE;
      const izP = Math.min(WATER_SEG, iz + 1) * STRIDE;
      for (let ix = 0; ix <= WATER_SEG; ix += 1) {
        const i = row + ix;
        const ixM = Math.max(0, ix - 1);
        const ixP = Math.min(WATER_SEG, ix + 1);
        const hL = topPositions[(row + ixM) * 3 + 1];
        const hR = topPositions[(row + ixP) * 3 + 1];
        const hD = topPositions[(izM + ix) * 3 + 1];
        const hU = topPositions[(izP + ix) * 3 + 1];
        const nx = (hL - hR) * inv2Dx;
        const nz = (hD - hU) * inv2Dx;
        const invLen = 1 / Math.hypot(nx, 1, nz);
        topNormals[i * 3] = nx * invLen;
        topNormals[i * 3 + 1] = invLen;
        topNormals[i * 3 + 2] = nz * invLen;
      }
    }

    topPosAttr.needsUpdate = true;
    topNormAttr.needsUpdate = true;
    topDepthAttr.needsUpdate = true;
    topEnergyAttr.needsUpdate = true;

    // 3. 实时同步四周透明水体切割侧壁（上缘贴合实时波高，下缘贴合地形剖面 0.00mm 咬合）
    for (let i = 0; i <= perimCount; i += 1) {
      const pIdx = i % perimCount;
      const gIdx = perimGridIndices[pIdx];
      const botY = terrainY[gIdx];
      const topY = Math.max(botY, topPositions[gIdx * 3 + 1]);
      const colH = topY - botY;
      for (let r = 0; r <= wallRows; r += 1) {
        const vFrac = r / wallRows;
        const wIdx = r * wallRingStride + i;
        wallPos[wIdx * 3 + 1] = lerp(topY, botY, vFrac);
        wallHAttr[wIdx] = colH;
      }
    }
    wallPosBuffer.needsUpdate = true;
    wallHBuffer.needsUpdate = true;

    // 4. 更新 Uniform 与水下丁达尔光柱
    sharedWaterUniforms.uSunDir.value.copy(snap.sunDir);
    sharedWaterUniforms.uSunColor.value.copy(snap.sunColor);
    sharedWaterUniforms.uBgCenterSRGB.value.copy(snap.bgCenterSRGB);
    sharedWaterUniforms.uClarity.value = snap.clarity;
    sharedWaterUniforms.uTurbidity.value = snap.turbidity;
    sharedWaterUniforms.uNightFactor.value = snap.nightFactor;
    sharedWaterUniforms.uTime.value = elapsedSec;

    const sunElVis = clamp((snap.sunDir.y - 0.12) / 0.45, 0, 1);
    const shaftDayOp = lerp(0.05, 0.135, snap.clarity) * sunElVis;
    const shaftOp = lerp(shaftDayOp, 0.032, snap.nightFactor) * (1 - snap.turbidity * 0.95);
    shaftMat.uniforms.uOpacity.value = clamp(shaftOp, 0, 0.16);
    shaftMat.uniforms.uColor.value.set(snap.nightFactor > 0.55 ? '#9fc4ff' : '#fff4dc');

    // 5. 更新柔和羽化泡沫环、水花微滴与深水气泡池
    for (let i = 0; i < MAX_FOAM; i += 1) {
      const f = foamSlots[i];
      if (!f.alive) continue;
      f.age += dt;
      if (f.age >= f.maxAge) {
        f.alive = false;
        foamMesh.setMatrixAt(i, _zeroMat);
        continue;
      }
      const p = f.age / f.maxAge;
      const rad = lerp(0.08, f.maxRadius, 1 - (1 - p) * (1 - p)) * (1 - p * 0.25);
      _dummy.position.set(f.x, sampleWaterSurfaceY(f.x, f.z) + 0.008, f.z);
      _dummy.rotation.set(0, p * 0.5 + i * 0.7, 0);
      _dummy.scale.set(rad, 1, rad);
      _dummy.updateMatrix();
      foamMesh.setMatrixAt(i, _dummy.matrix);
    }
    foamMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < MAX_DROPS; i += 1) {
      const d = dropSlots[i];
      if (!d.alive) continue;
      d.vy -= 9.6 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      const surf = sampleWaterSurfaceY(d.x, d.z);
      if (d.y <= surf) {
        d.alive = false;
        dropMesh.setMatrixAt(i, _zeroMat);
        if (sdSlice2D(d.x, d.z) < -0.15) {
          const { ix, iz } = worldToGridCoord(d.x, d.z);
          waveCurr[iz * STRIDE + ix] = clamp(waveCurr[iz * STRIDE + ix] - 0.015, -0.14, 0.14);
        }
        continue;
      }
      _dummy.position.set(d.x, d.y, d.z);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.setScalar(d.scale);
      _dummy.updateMatrix();
      dropMesh.setMatrixAt(i, _dummy.matrix);
    }
    dropMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < MAX_BUBBLES; i += 1) {
      const b = bubbleSlots[i];
      const floor = evalBaseTerrainY(b.x, b.z) + 0.05;
      const ceil = evalLocalRestWaterY(b.x, b.z, currentTideY) - 0.06;
      if (ceil <= floor + 0.08 || snap.turbidity > 0.65) {
        bubbleMesh.setMatrixAt(i, _zeroMat);
        continue;
      }
      b.y += b.speed * dt;
      if (b.y >= ceil) b.y = floor;
      const swayX = Math.sin(elapsedSec * 1.8 + b.phase) * 0.03;
      const swayZ = Math.cos(elapsedSec * 1.5 + b.phase) * 0.03;
      _dummy.position.set(b.x + swayX, b.y, b.z + swayZ);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.setScalar(b.scale);
      _dummy.updateMatrix();
      bubbleMesh.setMatrixAt(i, _dummy.matrix);
    }
    bubbleMesh.instanceMatrix.needsUpdate = true;
  }

  function reset() {
    waveCurr.fill(0);
    wavePrev.fill(0);
    waveNext.fill(0);
    waveEnergy.fill(0);
    for (let i = 0; i < MAX_FOAM; i += 1) {
      foamSlots[i].alive = false;
      foamMesh.setMatrixAt(i, _zeroMat);
    }
    for (let i = 0; i < MAX_DROPS; i += 1) {
      dropSlots[i].alive = false;
      dropMesh.setMatrixAt(i, _zeroMat);
    }
    foamMesh.instanceMatrix.needsUpdate = true;
    dropMesh.instanceMatrix.needsUpdate = true;
  }

  function dispose() {
    topGeo.dispose();
    waterTopMat.dispose();
    wallGeo.dispose();
    waterWallMat.dispose();
    for (let i = 0; i < shaftGeos.length; i += 1) shaftGeos[i].dispose();
    shaftMat.dispose();
    foamGeo.dispose();
    foamTex.dispose();
    foamMat.dispose();
    dropGeo.dispose();
    dropMat.dispose();
    bubbleGeo.dispose();
    bubbleMat.dispose();
  }

  return {
    group,
    waterTopMesh,
    waterWallMesh,
    disturb,
    sampleWaterSurfaceY,
    sampleWaterNormal,
    sampleWaveEnergy,
    step,
    reset,
    dispose,
  };
}
