// L2 高清流体水体与水下光学层：144×144 自适应子步 CFL 波动求解、片元高频微浪与太阳闪点、水壁斜光纹、独立加色焦散层（保 Alpha）、7 组交叉光柱、140 贴图空心气泡与 20 双环蕾丝涟漪

import * as THREE from 'three';
import { GLSL_JELLY_DEFORM_CHUNK } from './jellySpring.js';
import {
  GLSL_NOISE_CHUNK,
  SLICE_HALF,
  buildSlicePerimeterLoop,
  clamp,
  lerp,
  mapGridToRoundedSlice,
  mergeColorGeometries,
  sdSlice2D,
  smoothstep,
} from './mathNoise.js';
import { TIDEPOOLS, evalLocalRestWaterY, evalRawTerrainY } from './terrainStrata.js';

export const WATER_SEG = 144;
const STRIDE = WATER_SEG + 1;
const VERT_COUNT = STRIDE * STRIDE;
const CELL_DX = (SLICE_HALF * 2) / WATER_SEG;

const WATER_TOP_VERT = /* glsl */ `
${GLSL_JELLY_DEFORM_CHUNK}
attribute float aDepth;
attribute float aEdgeDist;
attribute float aEnergy;
attribute float aWaveAmp;

varying vec3 vWorldPos;
varying vec3 vUndeformedPos;
varying vec3 vNormal;
varying float vDepth;
varying float vEdgeDist;
varying float vEnergy;
varying float vWaveAmp;

void main() {
  vUndeformedPos = position;
  vDepth = aDepth;
  vEdgeDist = aEdgeDist;
  vEnergy = aEnergy;
  vWaveAmp = aWaveAmp;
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
uniform float uWaveStrength;
uniform float uTime;

varying vec3 vWorldPos;
varying vec3 vUndeformedPos;
varying vec3 vNormal;
varying float vDepth;
varying float vEdgeDist;
varying float vEnergy;
varying float vWaveAmp;

${GLSL_NOISE_CHUNK}

vec3 srgbToLinear(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}

/** 叠加 4 组解析方向高频小波与细噪声梯度，在片元级雕出波光粼粼的微浪法线 */
vec3 perturbMicroWaveNormal(vec3 baseN, vec2 p, float t, float wStr) {
  float ampScale = 0.55 + wStr * 0.65;
  vec2 grad = vec2(0.0);

  vec2 d1 = vec2(0.966, 0.259);
  float ph1 = dot(p, d1) * 18.5 + t * 2.15;
  grad += d1 * cos(ph1) * 0.052;

  vec2 d2 = vec2(0.208, 0.978);
  float ph2 = dot(p, d2) * 29.0 - t * 2.75;
  grad += d2 * cos(ph2) * 0.040;

  vec2 d3 = vec2(-0.777, 0.629);
  float ph3 = dot(p, d3) * 44.0 + t * 3.40;
  grad += d3 * cos(ph3) * 0.028;

  vec2 d4 = vec2(-0.602, -0.799);
  float ph4 = dot(p, d4) * 66.0 - t * 4.10;
  grad += d4 * cos(ph4) * 0.019;

  // 高频噪声微斜率，丰富碎光闪点
  float eps = 0.022;
  float n0 = gpNoise2(p * 17.0 + vec2(t * 0.45, -t * 0.35));
  float nx = gpNoise2((p + vec2(eps, 0.0)) * 17.0 + vec2(t * 0.45, -t * 0.35));
  float nz = gpNoise2((p + vec2(0.0, eps)) * 17.0 + vec2(t * 0.45, -t * 0.35));
  grad += vec2(nx - n0, nz - n0) * 1.15;

  return normalize(vec3(baseN.x - grad.x * ampScale, baseN.y, baseN.z - grad.y * ampScale));
}

void main() {
  if (vDepth < -0.012) discard;

  vec3 N = perturbMicroWaveNormal(normalize(vNormal), vUndeformedPos.xz, uTime, uWaveStrength);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float NdotV = clamp(dot(N, V), 0.0, 1.0);
  float d = max(vDepth, 0.0);

  // 三段晶莹水体光学色板：浅滩 #5cc4ba → 中海 #11808c → 深海 #074659（线性化）
  vec3 shallowDay = vec3(0.112, 0.558, 0.495);
  vec3 midDay     = vec3(0.008, 0.218, 0.265);
  vec3 deepDay    = vec3(0.003, 0.064, 0.102);

  vec3 shallowNight = vec3(0.028, 0.215, 0.255);
  vec3 midNight     = vec3(0.003, 0.068, 0.112);
  vec3 deepNight    = vec3(0.002, 0.014, 0.032);

  vec3 colClear = mix(shallowDay, midDay, smoothstep(0.04, 0.48, d));
  colClear = mix(colClear, deepDay, smoothstep(0.42, 1.52, d));

  vec3 colNight = mix(shallowNight, midNight, smoothstep(0.04, 0.48, d));
  colNight = mix(colNight, deepNight, smoothstep(0.42, 1.52, d));

  vec3 waterCol = mix(colClear, colNight, uNightFactor);

  // 浪峰透光：波峰隆起时混入清透青翠次表面亮色
  float crestMask = smoothstep(0.008, 0.042, vWaveAmp) * smoothstep(0.06, 0.35, d);
  vec3 crestCol = mix(vec3(0.34, 0.87, 0.72), vec3(0.08, 0.38, 0.44), uNightFactor);
  waterCol = mix(waterCol, crestCol, crestMask * 0.32 * (1.0 - uTurbidity * 0.65));

  // 全池褐绿浑浊态（巨蟹破土时海水、潮池、浪峰与油膜同步浑浊）
  vec3 turbShallow = vec3(0.265, 0.232, 0.085); // #8c8452
  vec3 turbMid     = vec3(0.112, 0.102, 0.034); // #5e5a34
  vec3 turbDeep    = vec3(0.042, 0.039, 0.014); // #3a3820
  vec3 turbidCol = mix(turbShallow, turbMid, smoothstep(0.05, 0.55, d));
  turbidCol = mix(turbidCol, turbDeep, smoothstep(0.50, 1.45, d));
  // 浑浊态水面油膜斑块（覆盖率约 18%）
  float oilPatch = smoothstep(0.54, 0.72, gpFbm2(vUndeformedPos.xz * 2.4 + vec2(uTime * 0.08, -uTime * 0.06)) * 0.5 + 0.5);
  turbidCol = mix(turbidCol, vec3(0.148, 0.122, 0.038), oilPatch * 0.36);
  waterCol = mix(waterCol, turbidCol, uTurbidity * 0.90);

  // 菲涅耳天空/宣纸微反射（克制白雾感，保全通透碧青水色）
  float fresnel = 0.02 + 0.98 * pow(1.0 - NdotV, 4.6);
  vec3 skyLin = srgbToLinear(uBgCenterSRGB);
  waterCol = mix(waterCol, skyLin, fresnel * mix(0.18, 0.07, uNightFactor));

  // 太阳高光 + 收束于高光反射带内的闪烁太阳闪点（杜绝全屏白点碎屑）
  vec3 L = normalize(uSunDir);
  vec3 H = normalize(L + V);
  float ndh = max(dot(N, H), 0.0);
  float specBroad = pow(ndh, 320.0) * mix(0.65, 0.14, uNightFactor);
  float tickStep = floor(uTime * 11.0) * 0.073;
  float sparkNoise = gpNoise2(vUndeformedPos.xz * 36.0 + vec2(tickStep * 7.3, -tickStep * 5.9));
  float glintGate = smoothstep(0.982, 0.998, ndh) * smoothstep(0.62, 0.90, sparkNoise);
  float sunGlint = glintGate * mix(3.2, 0.72, uNightFactor) * smoothstep(0.14, 0.50, L.y);
  vec3 glintCol = mix(mix(vec3(1.0, 0.96, 0.86), uSunColor, 0.4), vec3(0.76, 0.88, 1.0), uNightFactor);
  waterCol += glintCol * (specBroad + sunGlint) * (1.0 - uTurbidity * 0.78);

  // 双频蕾丝岸线白沫：贴岸实线细边 + 双频噪声打碎有机蕾丝网（浑浊态染成土米色）
  float shoreSolid = (1.0 - smoothstep(0.005, 0.024, d)) * smoothstep(-0.008, 0.009, d);
  float laceBand = (1.0 - smoothstep(0.012, 0.088, d)) * smoothstep(0.004, 0.022, d);
  float nA = gpNoise2(vUndeformedPos.xz * 12.5 + vec2(uTime * 0.18, -uTime * 0.12));
  float nB = gpNoise2(vUndeformedPos.xz * 25.0 - vec2(uTime * 0.14, uTime * 0.20));
  float laceWeb = smoothstep(0.27, 0.56, nA * nB * 2.15) * laceBand;
  float energyFoam = smoothstep(0.13, 0.44, vEnergy) * (0.45 + 0.55 * nA) * 0.62;
  float foamMask = clamp(shoreSolid * 0.78 + laceWeb * 0.68 + energyFoam, 0.0, 0.88);
  vec3 foamDay = mix(vec3(0.96, 0.97, 0.94), vec3(0.48, 0.42, 0.24), uTurbidity * 0.85);
  vec3 foamNight = vec3(0.48, 0.66, 0.74);
  vec3 foamCol = mix(foamDay, foamNight, uNightFactor * 0.78);
  waterCol = mix(waterCol, foamCol, foamMask * mix(1.0, 0.42, uNightFactor));

  // 夜间克制微荧光星点（覆盖率 <= 0.6%，仅点缀岸线与强划水波痕，保持深海静谧靛蓝）
  if (uNightFactor > 0.22 && uTurbidity < 0.75) {
    float nFade = smoothstep(0.22, 0.82, uNightFactor) * (1.0 - uTurbidity);
    float bioSpark = smoothstep(0.93, 0.99, gpNoise2(vUndeformedPos.xz * 28.0 + vec2(uTime * 0.24, -uTime * 0.18)));
    float shoreZone = (1.0 - smoothstep(0.01, 0.16, d)) * smoothstep(0.0, 0.02, d);
    float wakeZone = smoothstep(0.42, 0.86, vEnergy) * (0.35 + 0.65 * bioSpark);
    float bioMask = (shoreZone * (0.14 + 0.86 * bioSpark) + wakeZone * 0.85) * nFade;
    waterCol += vec3(0.15, 0.88, 0.74) * bioMask * 0.48;
  }

  // 清澈碧青果冻水体透明度（浅滩透底、中深水饱满润泽）
  float clearMod = mix(1.32, 0.74, clamp(uClarity, 0.0, 1.0));
  float alpha = clamp((0.08 + (1.0 - exp(-d * 1.15 * clearMod)) * 0.64) * smoothstep(-0.012, 0.032, vDepth), 0.0, 0.78);
  alpha = mix(alpha, clamp(0.38 + (1.0 - exp(-d * 1.25)) * 0.44, 0.32, 0.84), uNightFactor * 0.76);
  alpha = max(alpha, foamMask * 0.78);
  alpha = mix(alpha, 0.90, uTurbidity * 0.62 * smoothstep(0.015, 0.16, d));

  // 顶缘 1.6px 冰蓝弯月面高光边（与实体水晶微边圈互补）
  float edgePx = abs(vEdgeDist) / max(fwidth(vEdgeDist), 1e-4);
  float edgeMask = smoothstep(0.02, 0.10, d);
  float meniscusCore = smoothstep(2.0, 0.30, edgePx) * edgeMask;
  float meniscusSub = smoothstep(3.4, 1.65, edgePx) * (1.0 - smoothstep(1.8, 0.8, edgePx)) * edgeMask;
  vec3 menCol = mix(vec3(0.82, 0.96, 1.0), vec3(0.46, 0.84, 1.0), uNightFactor);
  waterCol = mix(waterCol, vec3(0.022, 0.145, 0.185), meniscusSub * 0.30);
  waterCol = mix(waterCol, menCol * mix(1.26, 1.14, uNightFactor), meniscusCore * 0.88);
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
varying vec3 vUndeformedPos;
varying vec3 vNormal;
varying float vWallV;
varying float vWallHeight;
varying float vCornerMask;
varying vec2 vWallUv;

void main() {
  vUndeformedPos = position;
  vWallV = aWallV;
  vWallHeight = aWallHeight;
  vCornerMask = aCornerMask;
  vWallUv = uv;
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
uniform float uTime;

varying vec3 vWorldPos;
varying vec3 vUndeformedPos;
varying vec3 vNormal;
varying float vWallV;
varying float vWallHeight;
varying float vCornerMask;
varying vec2 vWallUv;

vec3 srgbToLinear(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}

void main() {
  if (vWallHeight < 0.015) discard;

  vec3 N = normalize(vNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float NdotV = clamp(abs(dot(N, V)), 0.0, 1.0);
  float fresnel = pow(1.0 - NdotV, 3.0);

  // 厚水柱纵深三段清澈青碧渐变（#5cc4ba → #11808c → #074659）
  vec3 topDay = vec3(0.118, 0.565, 0.502);
  vec3 midDay = vec3(0.012, 0.225, 0.275);
  vec3 botDay = vec3(0.003, 0.068, 0.108);
  vec3 colDay = mix(topDay, midDay, smoothstep(0.0, 0.42, vWallV));
  colDay = mix(colDay, botDay, smoothstep(0.38, 1.0, vWallV));

  vec3 colNight = mix(vec3(0.024, 0.185, 0.235), vec3(0.002, 0.015, 0.036), smoothstep(0.0, 1.0, vWallV));
  vec3 col = mix(colDay, colNight, uNightFactor);

  // 水壁内 35° 斜向缓慢流动的体积透射光纹（高光感与深水清透层次）
  float perimCoord = vWallUv.x * 26.0;
  float streakCoord = perimCoord * 0.82 - vWallV * 4.4;
  float streakA = pow(0.5 + 0.5 * sin(streakCoord * 3.4 + uTime * 0.52), 5.0);
  float streakB = pow(0.5 + 0.5 * sin(streakCoord * 6.2 - uTime * 0.36 + 1.8), 6.0);
  float streakFade = smoothstep(1.0, 0.28, vWallV) * smoothstep(0.0, 0.08, vWallV);
  float streakVal = (streakA * 0.65 + streakB * 0.35) * streakFade * (1.0 - uTurbidity * 0.92) * mix(0.14, 0.04, uNightFactor);
  col += vec3(0.76, 0.96, 0.94) * streakVal;

  // 全池褐绿浑浊态同步浸染水壁
  vec3 turbWall = mix(vec3(0.245, 0.212, 0.078), vec3(0.048, 0.044, 0.016), vWallV);
  col = mix(col, turbWall, uTurbidity * 0.88);

  // 圆角内折射高光 + 克制菲涅耳反光（保持碧青透明质感不泛白）
  col += vec3(0.76, 0.96, 0.98) * vCornerMask * (0.12 + 0.10 * fresnel) * (1.0 - uNightFactor * 0.55);
  col = mix(col, srgbToLinear(uBgCenterSRGB), fresnel * mix(0.10, 0.05, uNightFactor));

  // 顶缘柔和弯月亮带 + 1.5px 冰蓝水线亮边 + 底缝微透光
  float topBand = smoothstep(0.055, 0.0, vWallV * vWallHeight);
  col += vec3(0.20, 0.34, 0.36) * topBand * (1.0 - uNightFactor * 0.55) * (1.0 - uTurbidity * 0.65);

  float topPx = vWallV / max(fwidth(vWallV), 1e-4);
  float botPx = (1.0 - vWallV) / max(fwidth(vWallV), 1e-4);
  float topMeniscus = smoothstep(1.9, 0.32, topPx);
  float subDarkLine = smoothstep(3.2, 1.65, topPx) * (1.0 - smoothstep(1.8, 0.85, topPx));
  float botSeam = smoothstep(1.5, 0.25, botPx);

  vec3 menCol = mix(vec3(0.80, 0.96, 1.0), vec3(0.42, 0.80, 0.98), uNightFactor);
  col = mix(col, vec3(0.018, 0.135, 0.175), subDarkLine * 0.28);
  col = mix(col, menCol * mix(1.20, 1.05, uNightFactor), topMeniscus * 0.82);
  col = mix(col, vec3(0.58, 0.84, 0.90), botSeam * mix(0.24, 0.10, uNightFactor));

  float clearMod = mix(1.28, 0.78, clamp(uClarity, 0.0, 1.0));
  float alpha = clamp(mix(0.30, 0.60, vWallV) * clearMod, 0.24, 0.70);
  alpha = mix(alpha, alpha * 0.82, uNightFactor);
  alpha = mix(alpha, 0.86, uTurbidity * 0.58);
  alpha = max(alpha, topMeniscus * 0.92);
  alpha *= smoothstep(0.015, 0.055, vWallHeight);

  gl_FragColor = vec4(col, alpha);
}
`;

// 独立贴地形加色双频干涉焦散层（严格保留渲染目标 Alpha，绝不压暗海床漫反射）
const CAUSTICS_VERT = /* glsl */ `
${GLSL_JELLY_DEFORM_CHUNK}
attribute float aPitMask;
varying vec3 vUndeformedPos;
varying float vPitMask;
varying float vUpDot;

void main() {
  vUndeformedPos = position;
  vPitMask = aPitMask;
  vUpDot = clamp(normal.y, 0.0, 1.0);
  // 沿法线微抬 0.006 杜绝与主地形 Z-Fighting
  vec3 lifted = position + normal * 0.006;
  vec3 defPos = gpEvalJellyDeform(lifted);
  gl_Position = projectionMatrix * viewMatrix * vec4(defPos, 1.0);
}
`;

const CAUSTICS_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uTideY;
uniform float uClarity;
uniform float uTurbidity;
uniform float uNightFactor;
uniform vec3 uSunDir;

varying vec3 vUndeformedPos;
varying float vPitMask;
varying float vUpDot;

${GLSL_NOISE_CHUNK}

float gpLocalWaterY(vec2 xz) {
  float wy = uTideY;
  float d0 = length(xz - vec2(${TIDEPOOLS[0].x.toFixed(2)}, ${TIDEPOOLS[0].z.toFixed(2)})) / ${TIDEPOOLS[0].radius.toFixed(2)};
  wy = max(wy, mix(uTideY, ${TIDEPOOLS[0].retainY.toFixed(2)}, 1.0 - smoothstep(0.72, 0.94, d0)));
  float d1 = length(xz - vec2(${TIDEPOOLS[1].x.toFixed(2)}, ${TIDEPOOLS[1].z.toFixed(2)})) / ${TIDEPOOLS[1].radius.toFixed(2)};
  wy = max(wy, mix(uTideY, ${TIDEPOOLS[1].retainY.toFixed(2)}, 1.0 - smoothstep(0.72, 0.94, d1)));
  float d2 = length(xz - vec2(${TIDEPOOLS[2].x.toFixed(2)}, ${TIDEPOOLS[2].z.toFixed(2)})) / ${TIDEPOOLS[2].radius.toFixed(2)};
  wy = max(wy, mix(uTideY, ${TIDEPOOLS[2].retainY.toFixed(2)}, 1.0 - smoothstep(0.72, 0.94, d2)));
  return wy;
}

void main() {
  if (vPitMask > 0.45) discard;
  float wY = gpLocalWaterY(vUndeformedPos.xz);
  float depth = wY - vUndeformedPos.y;
  if (depth < 0.015) discard;

  float sunVis = smoothstep(0.08, 0.45, uSunDir.y);
  float turbHide = 1.0 - smoothstep(0.08, 0.78, uTurbidity);
  if (turbHide < 0.005) discard;

  // 按日光入射折射投影焦散平面坐标，双通道微偏移营造暖金+浅青色散焦散网纹
  vec2 projUv = vUndeformedPos.xz - depth * (uSunDir.xz / max(uSunDir.y, 0.35)) * 0.28;
  float cWarm = gpCausticPattern(projUv, uTime);
  float cCyan = gpCausticPattern(projUv + vec2(0.032, -0.024), uTime + 0.08);

  float depthCurve = smoothstep(0.02, 0.16, depth) * exp(-depth * 0.62);
  float clarityCurve = pow(clamp(uClarity, 0.0, 1.0), 1.15);
  float strength = depthCurve * clarityCurve * turbHide * vUpDot * mix(sunVis * 0.62, 0.06, uNightFactor);

  vec3 warmGold = vec3(1.0, 0.89, 0.64);   // #ffe3a3
  vec3 paleCyan = vec3(0.62, 0.91, 0.88);  // #9fe8e0
  vec3 nightMoon = vec3(0.45, 0.72, 0.96);

  vec3 dayCol = warmGold * cWarm + paleCyan * cCyan * 0.30;
  vec3 col = mix(dayCol, nightMoon * cWarm, uNightFactor) * strength;

  if (max(col.r, max(col.g, col.b)) < 0.002) discard;
  // 纯加色输出（A=0 且混合因子 blendSrcAlpha=Zero, blendDstAlpha=One 严保目标 Alpha）
  gl_FragColor = vec4(col, 0.0);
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
  float across = pow(max(sin(vUv.x * 3.14159265), 0.0), 1.85);
  float topFade = smoothstep(1.0, 0.84, vUv.y);
  float botFade = smoothstep(0.0, 0.48, vUv.y);
  float shimmer = 0.74 + 0.26 * sin(uTime * 1.65 + vUv.x * 4.8 + vUv.y * 2.2);
  float a = across * topFade * botFade * shimmer * uOpacity;
  gl_FragColor = vec4(uColor * a, 0.0);
}
`;

// 140 颗带高光空心圆环贴图的水下上升气泡（Points 单 DrawCall，随果冻同步形变）
const BUBBLE_VERT = /* glsl */ `
${GLSL_JELLY_DEFORM_CHUNK}
attribute float aBubbleSize;
attribute float aBubbleAlpha;
uniform float uPixelRatio;
uniform float uCameraZoom;
varying float vAlpha;

void main() {
  vAlpha = aBubbleAlpha;
  vec3 defPos = gpEvalJellyDeform(position);
  gl_Position = projectionMatrix * viewMatrix * vec4(defPos, 1.0);
  gl_PointSize = clamp(aBubbleSize * uPixelRatio * uCameraZoom * 105.0, 2.5, 22.0);
}
`;

const BUBBLE_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tBubble;
uniform float uNightFactor;
varying float vAlpha;

void main() {
  if (vAlpha <= 0.01) discard;
  vec4 tex = texture2D(tBubble, gl_PointCoord);
  float a = tex.a * vAlpha;
  if (a < 0.015) discard;
  vec3 tint = mix(vec3(0.94, 0.99, 1.0), vec3(0.55, 0.82, 0.96), uNightFactor);
  gl_FragColor = vec4(tex.rgb * tint, a);
}
`;

export function createWaterSystem(jellySpring, terrain, proceduralAssets) {
  const group = new THREE.Group();
  group.name = 'WaterSystemGroup';

  // 1. 144×144 圆角双射网格预计算（静静态缓冲全预存，热循环零函数调用与零 GC）
  const gridX = new Float32Array(VERT_COUNT);
  const gridZ = new Float32Array(VERT_COUNT);
  const terrainY = new Float32Array(VERT_COUNT);
  const poolRetainY = new Float32Array(VERT_COUNT);
  const poolMask = new Float32Array(VERT_COUNT);
  const edgeDist = new Float32Array(VERT_COUNT);
  const spongeDamp = new Float32Array(VERT_COUNT);

  let waveCurr = new Float32Array(VERT_COUNT);
  let wavePrev = new Float32Array(VERT_COUNT);
  let waveNext = new Float32Array(VERT_COUNT);
  const waveEnergy = new Float32Array(VERT_COUNT);
  const waveAmpAttrArr = new Float32Array(VERT_COUNT);

  const tmpPt = { x: 0, z: 0 };
  for (let iz = 0; iz <= WATER_SEG; iz += 1) {
    const v = -1 + (2 * iz) / WATER_SEG;
    const distZ = Math.min(iz, WATER_SEG - iz);
    for (let ix = 0; ix <= WATER_SEG; ix += 1) {
      const u = -1 + (2 * ix) / WATER_SEG;
      mapGridToRoundedSlice(u, v, tmpPt);
      const idx = iz * STRIDE + ix;
      gridX[idx] = tmpPt.x;
      gridZ[idx] = tmpPt.z;
      terrainY[idx] = evalRawTerrainY(tmpPt.x, tmpPt.z);
      edgeDist[idx] = sdSlice2D(tmpPt.x, tmpPt.z);

      // 预计算 3 座潮池的独立蓄水位与权重，避免每帧 21025 次循环调用
      let maxRetain = 0;
      let maxMask = 0;
      for (let p = 0; p < TIDEPOOLS.length; p += 1) {
        const pool = TIDEPOOLS[p];
        const d = Math.hypot(tmpPt.x - pool.x, tmpPt.z - pool.z) / pool.radius;
        if (d < 0.94) {
          const pm = 1 - smoothstep(0.72, 0.94, d);
          if (pm > maxMask) {
            maxMask = pm;
            maxRetain = pool.retainY;
          }
        }
      }
      poolRetainY[idx] = maxRetain;
      poolMask[idx] = maxMask;

      // 边缘 6 格海绵吸收层，消除刚性边墙回弹振铃
      const borderCells = Math.min(Math.min(ix, WATER_SEG - ix), distZ);
      spongeDamp[idx] = borderCells < 6 ? lerp(0.92, 1.0, borderCells / 6) : 1.0;
    }
  }

  // 2. 144×144 水体顶面几何与材质
  const topPositions = new Float32Array(VERT_COUNT * 3);
  const topNormals = new Float32Array(VERT_COUNT * 3);
  const topDepths = new Float32Array(VERT_COUNT);
  const topIndices = new Uint32Array(WATER_SEG * WATER_SEG * 6);

  for (let i = 0; i < VERT_COUNT; i += 1) {
    topPositions[i * 3] = gridX[i];
    topPositions[i * 3 + 1] = 2.11;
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
  const topWaveAmpAttr = new THREE.BufferAttribute(waveAmpAttrArr, 1);
  topPosAttr.setUsage(THREE.DynamicDrawUsage);
  topNormAttr.setUsage(THREE.DynamicDrawUsage);
  topDepthAttr.setUsage(THREE.DynamicDrawUsage);
  topEnergyAttr.setUsage(THREE.DynamicDrawUsage);
  topWaveAmpAttr.setUsage(THREE.DynamicDrawUsage);
  topGeo.setAttribute('position', topPosAttr);
  topGeo.setAttribute('normal', topNormAttr);
  topGeo.setAttribute('aDepth', topDepthAttr);
  topGeo.setAttribute('aEdgeDist', new THREE.BufferAttribute(edgeDist, 1));
  topGeo.setAttribute('aEnergy', topEnergyAttr);
  topGeo.setAttribute('aWaveAmp', topWaveAmpAttr);
  topGeo.setIndex(new THREE.BufferAttribute(topIndices, 1));

  const sharedWaterUniforms = {
    ...jellySpring.uniforms,
    uSunDir: { value: new THREE.Vector3(-0.33, 0.81, 0.49) },
    uSunColor: { value: new THREE.Color('#fff1d6') },
    uBgCenterSRGB: { value: new THREE.Vector3(0.988, 0.973, 0.937) },
    uTideY: { value: 2.11 },
    uClarity: { value: 0.80 },
    uTurbidity: { value: 0 },
    uNightFactor: { value: 0 },
    uWaveStrength: { value: 0.38 },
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

  // 3. 四周厚透明水壁（严格绑定 WATER_SEG 外圈顶点，零缝隙且含 35° 斜向流动光纹）
  const perimeter = buildSlicePerimeterLoop(WATER_SEG);
  const perimCount = perimeter.length;
  const perimGridIndices = new Int32Array(perimCount);
  const perimHeights = new Float32Array(perimCount);
  let pCursor = 0;
  for (let i = 0; i < WATER_SEG; i += 1) perimGridIndices[pCursor++] = WATER_SEG * STRIDE + i;
  for (let i = 0; i < WATER_SEG; i += 1) perimGridIndices[pCursor++] = (WATER_SEG - i) * STRIDE + WATER_SEG;
  for (let i = 0; i < WATER_SEG; i += 1) perimGridIndices[pCursor++] = WATER_SEG - i;
  for (let i = 0; i < WATER_SEG; i += 1) perimGridIndices[pCursor++] = i * STRIDE;

  const wallRows = 8;
  const wallRingStride = perimCount + 1;
  const wallVertCount = (wallRows + 1) * wallRingStride;
  const wallPos = new Float32Array(wallVertCount * 3);
  const wallNorm = new Float32Array(wallVertCount * 3);
  const wallUv = new Float32Array(wallVertCount * 2);
  const wallVAttr = new Float32Array(wallVertCount);
  const wallHAttr = new Float32Array(wallVertCount);
  const wallCornerAttr = new Float32Array(wallVertCount);

  for (let r = 0; r <= wallRows; r += 1) {
    const vFrac = r / wallRows;
    for (let i = 0; i <= perimCount; i += 1) {
      const p = perimeter[i % perimCount];
      const idx = r * wallRingStride + i;
      wallPos[idx * 3] = p.x;
      wallPos[idx * 3 + 1] = 1.5;
      wallPos[idx * 3 + 2] = p.z;
      wallNorm[idx * 3] = p.nx;
      wallNorm[idx * 3 + 1] = 0;
      wallNorm[idx * 3 + 2] = p.nz;
      wallUv[idx * 2] = i / perimCount;
      wallUv[idx * 2 + 1] = vFrac;
      wallVAttr[idx] = vFrac;
      const cornerVal =
        Math.abs(p.nx) > 0.25 && Math.abs(p.nz) > 0.25
          ? Math.min(Math.abs(p.nx), Math.abs(p.nz)) * 1.414
          : 0;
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
  wallPosBuffer.setUsage(THREE.DynamicDrawUsage);
  wallHBuffer.setUsage(THREE.DynamicDrawUsage);
  wallGeo.setAttribute('position', wallPosBuffer);
  wallGeo.setAttribute('normal', new THREE.BufferAttribute(wallNorm, 3));
  wallGeo.setAttribute('uv', new THREE.BufferAttribute(wallUv, 2));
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

  // 4. 独立贴地形透明加色焦散网格（共享 baseTerrainGeo 零冗余，严保 Alpha 不抹暗海底）
  const causticsMat = new THREE.ShaderMaterial({
    vertexShader: CAUSTICS_VERT,
    fragmentShader: CAUSTICS_FRAG,
    uniforms: sharedWaterUniforms,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendEquationAlpha: THREE.AddEquation,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  });
  let causticsMesh = null;
  if (terrain?.baseTerrainGeo) {
    causticsMesh = new THREE.Mesh(terrain.baseTerrainGeo, causticsMat);
    causticsMesh.renderOrder = 1;
    group.add(causticsMesh);
  }

  // 5. 深水区 7 组交叉斜向柔边丁达尔体积光柱（合批 1 DrawCall，严保 Alpha）
  const shaftMat = new THREE.ShaderMaterial({
    vertexShader: LIGHT_SHAFT_VERT,
    fragmentShader: LIGHT_SHAFT_FRAG,
    uniforms: {
      ...jellySpring.uniforms,
      uTime: sharedWaterUniforms.uTime,
      uOpacity: { value: 0.12 },
      uColor: { value: new THREE.Color('#fff4d8') },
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
    { x: -2.25, z: 1.95, w: 0.62, h: 1.65, ry: 0.48 },
    { x: -1.42, z: 2.38, w: 0.54, h: 1.60, ry: -0.36 },
    { x: -2.55, z: 0.72, w: 0.68, h: 1.68, ry: 0.85 },
    { x: -1.08, z: 1.32, w: 0.48, h: 1.52, ry: 0.22 },
    { x: -1.96, z: -0.18, w: 0.56, h: 1.56, ry: -0.64 },
    { x: -2.42, z: 1.38, w: 0.50, h: 1.64, ry: -0.92 },
    { x: -0.78, z: 2.15, w: 0.46, h: 1.48, ry: 0.65 },
  ];
  const shaftParts = [];
  const shaftMat4 = new THREE.Matrix4();
  const shaftEuler = new THREE.Euler();
  const shaftQuat = new THREE.Quaternion();
  const shaftPos = new THREE.Vector3();
  const shaftScale = new THREE.Vector3(1, 1, 1);
  for (let i = 0; i < shaftConfigs.length; i += 1) {
    const cfg = shaftConfigs[i];
    const g = new THREE.PlaneGeometry(cfg.w, cfg.h, 1, 1);
    shaftPos.set(cfg.x, 1.24, cfg.z);
    shaftEuler.set(0.22, cfg.ry, -0.34);
    shaftQuat.setFromEuler(shaftEuler);
    shaftMat4.compose(shaftPos, shaftQuat, shaftScale);
    shaftParts.push({ geometry: g, matrix: shaftMat4.clone() });
  }
  const mergedShaftGeo = mergeColorGeometries(shaftParts);
  for (let i = 0; i < shaftParts.length; i += 1) shaftParts[i].geometry.dispose();
  const shaftMesh = new THREE.Mesh(mergedShaftGeo, shaftMat);
  shaftMesh.renderOrder = 1;
  group.add(shaftMesh);

  // 6. 20 个双环噪声打碎蕾丝泡沫涟漪对象池（外环 r + 内回波环 0.72r）
  const MAX_FOAM = 24;
  const foamGeo = new THREE.PlaneGeometry(2.0, 2.0);
  foamGeo.rotateX(-Math.PI / 2);
  const foamAgeArr = new Float32Array(MAX_FOAM).fill(1);
  const foamSeedArr = new Float32Array(MAX_FOAM);
  for (let i = 0; i < MAX_FOAM; i += 1) foamSeedArr[i] = (i * 1.6180339) % 10;
  const foamAgeAttr = new THREE.InstancedBufferAttribute(foamAgeArr, 1);
  foamGeo.setAttribute('aFoamAge', foamAgeAttr);
  foamGeo.setAttribute('aFoamSeed', new THREE.InstancedBufferAttribute(foamSeedArr, 1));

  const foamMat = new THREE.ShaderMaterial({
    uniforms: {
      ...jellySpring.uniforms,
      uTime: sharedWaterUniforms.uTime,
      uNightFactor: sharedWaterUniforms.uNightFactor,
      uTurbidity: sharedWaterUniforms.uTurbidity,
    },
    vertexShader: /* glsl */ `
      ${GLSL_JELLY_DEFORM_CHUNK}
      attribute float aFoamAge;
      attribute float aFoamSeed;
      varying vec2 vUv;
      varying float vAge;
      varying float vSeed;
      void main() {
        vUv = uv;
        vAge = aFoamAge;
        vSeed = aFoamSeed;
        vec4 wp = instanceMatrix * vec4(position, 1.0);
        wp.xyz = gpEvalJellyDeform(wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uTime;
      uniform float uNightFactor;
      uniform float uTurbidity;
      varying vec2 vUv;
      varying float vAge;
      varying float vSeed;

      ${GLSL_NOISE_CHUNK}

      void main() {
        if (vAge >= 0.99) discard;
        vec2 c = vUv * 2.0 - 1.0;
        float d = length(c);
        float ang = atan(c.y, c.x);

        // 双环同心扩张：主外环 r1 + 延迟内回波环 r2 = 0.72 * r1
        float prog = 1.0 - (1.0 - vAge) * (1.0 - vAge);
        float rOuter = mix(0.24, 0.92, prog);
        float rInner = rOuter * 0.72;
        float bwOuter = mix(0.085, 0.145, vAge);
        float bwInner = mix(0.070, 0.120, vAge);

        float ring1 = smoothstep(bwOuter, 0.0, abs(d - rOuter));
        float ring2 = smoothstep(bwInner, 0.0, abs(d - rInner)) * 0.68 * smoothstep(0.06, 0.24, vAge);

        // 极坐标 + 平面双频噪声打碎成细腻泡沫蕾丝，绝无硬边机械圆环
        float laceA = gpNoise2(vec2(ang * 3.8 + vSeed * 2.1, d * 8.5 - uTime * 0.35));
        float laceB = gpNoise2(vUv * 9.5 + vec2(vSeed, -uTime * 0.22));
        float lace = smoothstep(0.28, 0.64, laceA * 0.58 + laceB * 0.42);

        float life = pow(1.0 - vAge, 1.5);
        float a = (ring1 + ring2) * lace * life * mix(0.72, 0.74, uNightFactor);
        if (a < 0.01) discard;

        vec3 dayCol = mix(vec3(0.98, 0.98, 0.95), vec3(0.56, 0.50, 0.30), uTurbidity * 0.85);
        vec3 nightCol = vec3(0.28, 0.86, 0.88);
        vec3 col = mix(dayCol, nightCol, smoothstep(0.35, 0.78, uNightFactor) * (1.0 - uTurbidity * 0.8));
        gl_FragColor = vec4(col, clamp(a, 0.0, 0.88));
      }
    `,
    transparent: true,
    depthWrite: false,
  });

  const foamMesh = new THREE.InstancedMesh(foamGeo, foamMat, MAX_FOAM);
  foamMesh.renderOrder = 4;
  foamMesh.frustumCulled = false;
  const foamSlots = Array.from({ length: MAX_FOAM }, () => ({
    alive: false,
    x: 0,
    z: 0,
    age: 0,
    maxAge: 1.5,
    maxRadius: 0.62,
  }));
  let foamCursor = 0;
  let lastFoamX = 999;
  let lastFoamZ = 999;
  group.add(foamMesh);

  // 7. 96 颗半透明晶莹水花微滴对象池
  const MAX_DROPS = 96;
  const dropGeo = new THREE.SphereGeometry(0.017, 6, 5);
  const dropMat = new THREE.MeshPhysicalMaterial({
    color: '#dff6fc',
    roughness: 0.06,
    metalness: 0.0,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  jellySpring.injectMaterial(dropMat, { cacheTag: 'gp-splash-drop-v3' });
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

  // 8. 140 颗高光空心圆环贴图水下上升气泡（单 Points DrawCall，告别实心白球）
  const MAX_BUBBLES = 140;
  const bubblePosArr = new Float32Array(MAX_BUBBLES * 3);
  const bubbleSizeArr = new Float32Array(MAX_BUBBLES);
  const bubbleAlphaArr = new Float32Array(MAX_BUBBLES);
  const bubbleSlots = new Array(MAX_BUBBLES);

  for (let i = 0; i < MAX_BUBBLES; i += 1) {
    // 确定性散布于开阔中深水域
    const h1 = ((i * 0.6180339887) % 1) * 2 - 1;
    const h2 = ((i * 0.3819660113 + 0.17) % 1) * 2 - 1;
    let bx = -1.35 + h1 * 2.15;
    let bz = 0.85 + h2 * 2.35;
    // 确保落在切片深水区内
    if (sdSlice2D(bx, bz) > -0.22 || evalRawTerrainY(bx, bz) > 1.78) {
      bx = -2.45 + ((i * 0.37) % 1) * 2.4;
      bz = 0.35 + ((i * 0.59) % 1) * 2.75;
    }
    const floor = evalRawTerrainY(bx, bz) + 0.06;
    const frac = (i * 0.271) % 1;
    bubbleSlots[i] = {
      x: bx,
      z: bz,
      floor,
      y: lerp(floor, 2.02, frac),
      speed: 0.09 + ((i * 17) % 11) * 0.014,
      phase: i * 0.83,
      swayAmp: 0.016 + (i % 5) * 0.004,
      size: 0.048 + ((i * 13) % 9) * 0.0085,
    };
    bubbleSizeArr[i] = bubbleSlots[i].size;
    bubbleAlphaArr[i] = 0.72;
  }

  const bubbleGeo = new THREE.BufferGeometry();
  const bubblePosAttr = new THREE.BufferAttribute(bubblePosArr, 3);
  const bubbleAlphaAttr = new THREE.BufferAttribute(bubbleAlphaArr, 1);
  bubblePosAttr.setUsage(THREE.DynamicDrawUsage);
  bubbleAlphaAttr.setUsage(THREE.DynamicDrawUsage);
  bubbleGeo.setAttribute('position', bubblePosAttr);
  bubbleGeo.setAttribute('aBubbleSize', new THREE.BufferAttribute(bubbleSizeArr, 1));
  bubbleGeo.setAttribute('aBubbleAlpha', bubbleAlphaAttr);

  const bubbleMat = new THREE.ShaderMaterial({
    vertexShader: BUBBLE_VERT,
    fragmentShader: BUBBLE_FRAG,
    uniforms: {
      ...jellySpring.uniforms,
      tBubble: { value: proceduralAssets?.textures?.bubbleRing || null },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 1.6) },
      uCameraZoom: { value: 1.0 },
      uNightFactor: sharedWaterUniforms.uNightFactor,
    },
    transparent: true,
    depthWrite: false,
  });
  const bubblePoints = new THREE.Points(bubbleGeo, bubbleMat);
  bubblePoints.renderOrder = 2;
  bubblePoints.frustumCulled = false;
  group.add(bubblePoints);

  const _dummy = new THREE.Object3D();
  const _zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < MAX_FOAM; i += 1) foamMesh.setMatrixAt(i, _zeroMat);
  for (let i = 0; i < MAX_DROPS; i += 1) dropMesh.setMatrixAt(i, _zeroMat);
  foamMesh.instanceMatrix.needsUpdate = true;
  dropMesh.instanceMatrix.needsUpdate = true;

  let currentTideY = 2.11;
  let ambientDropTimer = 0.9;

  function worldToGridX(x) {
    return clamp(Math.round(((x / SLICE_HALF + 1) * 0.5) * WATER_SEG), 1, WATER_SEG - 1);
  }
  function worldToGridZ(z) {
    return clamp(Math.round(((z / SLICE_HALF + 1) * 0.5) * WATER_SEG), 1, WATER_SEG - 1);
  }

  /** 在指定水面点向 144×144 高度场注入余弦钟形波纹、双环蕾丝白沫与飞溅水花 */
  function disturb(x, z, strength = 0.08, spawnDrops = 5, spawnFoam = true) {
    if (sdSlice2D(x, z) > -0.06) return;
    const ix = worldToGridX(x);
    const iz = worldToGridZ(z);
    const centerIdx = iz * STRIDE + ix;
    const restY =
      poolMask[centerIdx] > 0
        ? Math.max(currentTideY, lerp(currentTideY, poolRetainY[centerIdx], poolMask[centerIdx]))
        : currentTideY;
    if (restY - terrainY[centerIdx] < 0.02) return;

    const rCells = 4;
    for (let dz = -rCells; dz <= rCells; dz += 1) {
      const nz = iz + dz;
      if (nz <= 0 || nz >= WATER_SEG) continue;
      const row = nz * STRIDE;
      for (let dx = -rCells; dx <= rCells; dx += 1) {
        const nx = ix + dx;
        if (nx <= 0 || nx >= WATER_SEG) continue;
        const dist = Math.hypot(dx, dz);
        if (dist > rCells) continue;
        const falloff = Math.cos((dist / (rCells + 0.5)) * Math.PI * 0.5);
        const idx = row + nx;
        waveCurr[idx] = clamp(waveCurr[idx] - strength * falloff, -0.15, 0.15);
        waveEnergy[idx] = clamp(waveEnergy[idx] + Math.abs(strength) * 7.2 * falloff, 0, 1);
      }
    }

    if (spawnFoam && Math.hypot(x - lastFoamX, z - lastFoamZ) > 0.24) {
      lastFoamX = x;
      lastFoamZ = z;
      const slot = foamSlots[foamCursor];
      foamCursor = (foamCursor + 1) % MAX_FOAM;
      slot.alive = true;
      slot.x = x + (Math.random() - 0.5) * 0.04;
      slot.z = z + (Math.random() - 0.5) * 0.04;
      slot.age = 0;
      slot.maxAge = 1.35 + Math.random() * 0.45;
      slot.maxRadius = (0.52 + clamp(Math.abs(strength) * 4.5, 0.20, 0.68)) * (0.88 + Math.random() * 0.28);
    }

    const dropCount = Math.min(spawnDrops, 14);
    const surfY = sampleWaterSurfaceY(x, z);
    for (let i = 0; i < dropCount; i += 1) {
      const dSlot = dropSlots[dropCursor];
      dropCursor = (dropCursor + 1) % MAX_DROPS;
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.38 + Math.random() * 0.92;
      dSlot.alive = true;
      dSlot.x = x + (Math.random() - 0.5) * 0.08;
      dSlot.y = surfY + 0.02;
      dSlot.z = z + (Math.random() - 0.5) * 0.08;
      dSlot.vx = Math.cos(ang) * spd;
      dSlot.vy = 1.05 + Math.random() * 1.25;
      dSlot.vz = Math.sin(ang) * spd;
      dSlot.scale = 0.65 + Math.random() * 0.72;
    }
  }

  function sampleWaterSurfaceY(x, z) {
    const restY = evalLocalRestWaterY(x, z, currentTideY);
    return restY + waveCurr[worldToGridZ(z) * STRIDE + worldToGridX(x)];
  }

  function sampleWaterNormal(x, z, out = new THREE.Vector3()) {
    const ix = worldToGridX(x);
    const iz = worldToGridZ(z);
    const hL = waveCurr[iz * STRIDE + Math.max(0, ix - 1)];
    const hR = waveCurr[iz * STRIDE + Math.min(WATER_SEG, ix + 1)];
    const hD = waveCurr[Math.max(0, iz - 1) * STRIDE + ix];
    const hU = waveCurr[Math.min(WATER_SEG, iz + 1) * STRIDE + ix];
    return out.set((hL - hR) / (2 * CELL_DX), 1.0, (hD - hU) / (2 * CELL_DX)).normalize();
  }

  function sampleWaveEnergy(x, z) {
    return waveEnergy[worldToGridZ(z) * STRIDE + worldToGridX(x)];
  }

  function step(dt, snap, elapsedSec, cameraZoom = 1.0, pixelRatio = 1.0) {
    currentTideY = snap.tideY;
    const waveStr = snap.waveStrength;

    // 偶发轻柔环境微滴，令静止水池也自带呼吸涟漪感
    ambientDropTimer -= dt;
    if (ambientDropTimer <= 0) {
      ambientDropTimer = 0.75 + Math.random() * 1.15;
      const rx = -2.6 + Math.random() * 2.9;
      const rz = -0.3 + Math.random() * 3.1;
      disturb(rx, rz, 0.012 + waveStr * 0.008, 0, false);
    }

    // 1. 自适应子步 CFL 锁死 144×144 2D 阻尼波动求解（三缓冲引用交换零拷贝、硬上限 alpha<=0.34<0.50）
    const subSteps = clamp(Math.ceil(dt / 0.0085), 1, 4);
    const hSub = dt / subSteps;
    const waveSpeed = 2.35;
    const cflRatio = (waveSpeed * hSub) / CELL_DX;
    const alpha = Math.min(0.34, cflRatio * cflRatio);
    const dampStep = Math.exp(-lerp(1.45, 0.55, waveStr) * hSub);
    const sloshX = jellySpring.state.vx * 0.0012;
    const sloshZ = jellySpring.state.vz * 0.0012;

    for (let sub = 0; sub < subSteps; sub += 1) {
      for (let iz = 1; iz < WATER_SEG; iz += 1) {
        const row = iz * STRIDE;
        for (let ix = 1; ix < WATER_SEG; ix += 1) {
          const i = row + ix;
          const pm = poolMask[i];
          const rest = pm > 0 ? Math.max(currentTideY, currentTideY + (poolRetainY[i] - currentTideY) * pm) : currentTideY;
          if (rest - terrainY[i] < 0.015) {
            waveNext[i] = 0;
            continue;
          }
          const c = waveCurr[i];
          const lap = waveCurr[i - 1] + waveCurr[i + 1] + waveCurr[i - STRIDE] + waveCurr[i + STRIDE] - 4 * c;
          const v = (2 * c - wavePrev[i] + alpha * lap) * dampStep * spongeDamp[i];
          waveNext[i] = v < -0.16 ? -0.16 : v > 0.16 ? 0.16 : v;
        }
      }
      for (let k = 0; k <= WATER_SEG; k += 1) {
        waveNext[k] = waveNext[STRIDE + k] * 0.82;
        waveNext[WATER_SEG * STRIDE + k] = waveNext[(WATER_SEG - 1) * STRIDE + k] * 0.82;
        waveNext[k * STRIDE] = waveNext[k * STRIDE + 1] * 0.82;
        waveNext[k * STRIDE + WATER_SEG] = waveNext[k * STRIDE + WATER_SEG - 1] * 0.82;
      }
      const recycled = wavePrev;
      wavePrev = waveCurr;
      waveCurr = waveNext;
      waveNext = recycled;
    }

    // 2. 写入顶面实时波高、水深、波峰幅度与中心差分平滑法线
    const ambientAmp = 0.005 + waveStr * 0.024;
    const inv2Dx = 0.5 / CELL_DX;
    const eDecay = Math.exp(-dt * 1.85);

    for (let iz = 0; iz <= WATER_SEG; iz += 1) {
      const row = iz * STRIDE;
      for (let ix = 0; ix <= WATER_SEG; ix += 1) {
        const i = row + ix;
        const wx = gridX[i];
        const wz = gridZ[i];
        const pm = poolMask[i];
        const restY = pm > 0 ? Math.max(currentTideY, currentTideY + (poolRetainY[i] - currentTideY) * pm) : currentTideY;
        const rawDepth = restY - terrainY[i];

        const swell =
          rawDepth > 0.02
            ? (Math.sin(wx * 1.45 + wz * 0.92 + elapsedSec * 1.72) * 0.55 +
                Math.sin(wx * 2.45 - wz * 1.85 - elapsedSec * 2.10) * 0.30 +
                Math.cos((wx - wz) * 1.18 + elapsedSec * 1.28) * 0.25) *
                ambientAmp +
              (wx * sloshX + wz * sloshZ)
            : 0;

        const disp = waveCurr[i] + swell;
        const hTotal = restY + disp;
        topPositions[i * 3 + 1] = hTotal;
        topDepths[i] = hTotal - terrainY[i];
        waveAmpAttrArr[i] = disp;
        // 帧率无关的波纹能量衰减，杜绝高刷环境下微浪累亮全池
        const e = waveEnergy[i] * eDecay + Math.abs(waveCurr[i]) * dt * 11.5;
        waveEnergy[i] = e > 1 ? 1 : e;
      }
    }

    for (let iz = 0; iz <= WATER_SEG; iz += 1) {
      const row = iz * STRIDE;
      const izM = (iz > 0 ? iz - 1 : 0) * STRIDE;
      const izP = (iz < WATER_SEG ? iz + 1 : WATER_SEG) * STRIDE;
      for (let ix = 0; ix <= WATER_SEG; ix += 1) {
        const i = row + ix;
        const ixM = ix > 0 ? ix - 1 : 0;
        const ixP = ix < WATER_SEG ? ix + 1 : WATER_SEG;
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
    topWaveAmpAttr.needsUpdate = true;

    // 3. 实时同步四周透明水壁与顶缘实体水晶微边圈
    for (let i = 0; i <= perimCount; i += 1) {
      const pIdx = i % perimCount;
      const gIdx = perimGridIndices[pIdx];
      const botY = terrainY[gIdx];
      const topY = Math.max(botY, topPositions[gIdx * 3 + 1]);
      if (i < perimCount) perimHeights[pIdx] = topY;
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
    terrain?.syncTopCrystalRim?.(perimHeights, perimCount);

    // 4. 更新 Uniform 与深水交叉光柱
    sharedWaterUniforms.uSunDir.value.copy(snap.sunDir);
    sharedWaterUniforms.uSunColor.value.copy(snap.sunColor);
    sharedWaterUniforms.uBgCenterSRGB.value.copy(snap.bgCenterSRGB);
    sharedWaterUniforms.uTideY.value = currentTideY;
    sharedWaterUniforms.uClarity.value = snap.clarity;
    sharedWaterUniforms.uTurbidity.value = snap.turbidity;
    sharedWaterUniforms.uNightFactor.value = snap.nightFactor;
    sharedWaterUniforms.uWaveStrength.value = waveStr;
    sharedWaterUniforms.uTime.value = elapsedSec;

    const sunElVis = clamp((snap.sunDir.y - 0.10) / 0.44, 0, 1);
    const shaftDayOp = lerp(0.06, 0.14, snap.clarity) * sunElVis;
    const shaftOp = lerp(shaftDayOp, 0.036, snap.nightFactor) * (1 - smoothstep(0.08, 0.78, snap.turbidity));
    shaftMat.uniforms.uOpacity.value = clamp(shaftOp, 0, 0.16);
    shaftMat.uniforms.uColor.value.setHex(snap.nightFactor > 0.55 ? 0x9fc4ff : 0xfff4dc);

    // 5. 更新双环蕾丝泡沫涟漪与水花微滴
    for (let i = 0; i < MAX_FOAM; i += 1) {
      const f = foamSlots[i];
      if (!f.alive) {
        foamAgeArr[i] = 1;
        continue;
      }
      f.age += dt;
      if (f.age >= f.maxAge) {
        f.alive = false;
        foamAgeArr[i] = 1;
        foamMesh.setMatrixAt(i, _zeroMat);
        continue;
      }
      foamAgeArr[i] = f.age / f.maxAge;
      _dummy.position.set(f.x, sampleWaterSurfaceY(f.x, f.z) + 0.010, f.z);
      _dummy.rotation.set(0, i * 1.17, 0);
      _dummy.scale.set(f.maxRadius, 1, f.maxRadius);
      _dummy.updateMatrix();
      foamMesh.setMatrixAt(i, _dummy.matrix);
    }
    foamAgeAttr.needsUpdate = true;
    foamMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < MAX_DROPS; i += 1) {
      const d = dropSlots[i];
      if (!d.alive) continue;
      d.vy -= 7.8 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      const surf = sampleWaterSurfaceY(d.x, d.z);
      if (d.y <= surf) {
        d.alive = false;
        dropMesh.setMatrixAt(i, _zeroMat);
        if (sdSlice2D(d.x, d.z) < -0.15) {
          const idx = worldToGridZ(d.z) * STRIDE + worldToGridX(d.x);
          waveCurr[idx] = clamp(waveCurr[idx] - 0.014, -0.15, 0.15);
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

    // 6. 更新 140 颗空心贴图气泡
    bubbleMat.uniforms.uCameraZoom.value = cameraZoom;
    bubbleMat.uniforms.uPixelRatio.value = pixelRatio;
    const turbFade = 1 - smoothstep(0.15, 0.72, snap.turbidity);
    for (let i = 0; i < MAX_BUBBLES; i += 1) {
      const b = bubbleSlots[i];
      const ceil = currentTideY - 0.06;
      const span = ceil - b.floor;
      if (span <= 0.14 || turbFade < 0.02) {
        bubbleAlphaArr[i] = 0;
        continue;
      }
      b.y += b.speed * dt;
      if (b.y >= ceil) b.y = b.floor;
      const lifeU = (b.y - b.floor) / span;
      const fadeIn = smoothstep(0.0, 0.10, lifeU);
      const fadeOut = 1 - smoothstep(0.84, 1.0, lifeU);
      const swayX = Math.sin(elapsedSec * 2.1 + b.phase) * b.swayAmp;
      const swayZ = Math.cos(elapsedSec * 1.7 + b.phase) * b.swayAmp;
      bubblePosArr[i * 3] = b.x + swayX;
      bubblePosArr[i * 3 + 1] = b.y;
      bubblePosArr[i * 3 + 2] = b.z + swayZ;
      bubbleAlphaArr[i] = fadeIn * fadeOut * turbFade * lerp(0.84, 0.56, snap.nightFactor);
    }
    bubblePosAttr.needsUpdate = true;
    bubbleAlphaAttr.needsUpdate = true;
  }

  function reset() {
    waveCurr.fill(0);
    wavePrev.fill(0);
    waveNext.fill(0);
    waveEnergy.fill(0);
    lastFoamX = 999;
    lastFoamZ = 999;
    foamAgeArr.fill(1);
    foamAgeAttr.needsUpdate = true;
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
    causticsMat.dispose();
    mergedShaftGeo.dispose();
    shaftMat.dispose();
    foamGeo.dispose();
    foamMat.dispose();
    foamMesh.dispose();
    dropGeo.dispose();
    dropMat.dispose();
    dropMesh.dispose();
    bubbleGeo.dispose();
    bubbleMat.dispose();
  }

  return {
    group,
    waterTopMesh,
    waterWallMesh,
    causticsMesh,
    warmupObjects: [foamMesh, dropMesh, bubblePoints, shaftMesh, ...(causticsMesh ? [causticsMesh] : [])],
    disturb,
    sampleWaterSurfaceY,
    sampleWaterNormal,
    sampleWaveEnergy,
    step,
    reset,
    dispose,
  };
}
