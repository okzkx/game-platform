/**
 * L1 纯原生 WebGL2 电影级光线步进片元着色器（#version 300 es）
 * 职责边界：128 步包围球提前剪枝、四面体差分法线、18 步软半影阴影、5 步 AO、5+1 类分层材质与喉囊厚度 SSS、
 * 黄金夕阳 & 深暮蓝紫双氛围散射、ACES + Gamma(1/2.2)（Alpha 恒定 1.0）及 4 种极客调试视图。
 */
import { GLSL_PRIMITIVES } from './glslPrimitives.js';
import { GLSL_SCENE_PELICAN_BIKE } from './glslScenePelicanBike.js';

export function buildFragmentShaderSource() {
  return `#version 300 es
precision highp float;

uniform vec2 uResolution;
uniform vec3 uCamPos;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform vec3 uCamFwd;
uniform float uTanHalfFov;
uniform float uPrincipalShiftX;
uniform float uWheelPhase;
uniform int uDebugMode;
uniform float uDarkTheme;

out vec4 fragColor;

${GLSL_PRIMITIVES}
${GLSL_SCENE_PELICAN_BIKE}

const int MAX_STEPS = 128;
const float SURF_EPS = 0.0008;
const float NORM_H = 0.0012;
const float MAX_GROUND_DIST = 44.0;

/** 轻量程序化值噪声（用于棕褐皮革车座微压纹与暖木板纹理） */
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise2D(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

/** 四面体差分法求精确解析曲面法线（使用 ZERO_UNROLL 防止 ANGLE/D3D11 展开 4 份 mapSculpture 拖慢启动编译） */
#define ZERO_UNROLL (min(uDebugMode, 0))

vec3 calcNormal(vec3 p, PelicanPose pose) {
  vec3 n = vec3(0.0);
  for (int i = ZERO_UNROLL; i < 4; i++) {
    vec3 e = 0.57735027 * (2.0 * vec3((((i + 3) >> 1) & 1), ((i >> 1) & 1), (i & 1)) - 1.0);
    n += e * mapSculpture(p + e * NORM_H, pose).x;
  }
  return normalize(n);
}

/** 18 步改进 SDF 软半影阴影（内置包围球提前剪枝 + ZERO_UNROLL 防编译器多份展开） */
float calcSoftShadow(vec3 ro, vec3 rd, float tMin, float tMax, float k, PelicanPose pose) {
  vec2 shSph = raySphere(ro, rd, BOUND_CENTER, BOUND_RADIUS);
  if (shSph.y < tMin || shSph.x > tMax) return 1.0;
  float res = 1.0;
  float t = max(tMin, shSph.x);
  float tEnd = min(tMax, shSph.y);
  float ph = 1e10;
  for (int i = ZERO_UNROLL; i < 18; i++) {
    float h = mapSculpture(ro + rd * t, pose).x;
    if (h < 0.0005) return 0.0;
    float y = (h * h) / max(2.0 * ph, 1e-6);
    float d = sqrt(max(0.0, h * h - y * y));
    res = min(res, k * d / max(t - y, 1e-4));
    ph = h;
    t += clamp(h, 0.015, 0.28);
    if (t > tEnd || res < 0.005) break;
  }
  return clamp(res, 0.0, 1.0);
}

/** 5 步快速环境光遮蔽（远离包围球跳过雕塑采样 + ZERO_UNROLL 保持极速编译） */
float calcAO(vec3 pos, vec3 nor, PelicanPose pose) {
  if (length(pos - BOUND_CENTER) > BOUND_RADIUS + 0.25) return 1.0;
  float occ = 0.0;
  float sca = 1.0;
  for (int i = ZERO_UNROLL; i < 5; i++) {
    float hr = 0.014 + 0.036 * float(i);
    vec3 p = pos + nor * hr;
    float d = min(p.y, mapSculpture(p, pose).x);
    occ += max(0.0, hr - d) * sca;
    sca *= 0.72;
  }
  return clamp(1.0 - 2.35 * occ, 0.05, 1.0);
}

/** 黄金夕阳（light/warm_beige）与深暮蓝紫（dark）双氛围大气散射天空 */
vec3 evalSky(vec3 rd, vec3 sunDir) {
  // 线性空间转换自设计色板：日落 #2c4470 -> #c97b63 -> #f7cc8c；深暮 #0c162c -> #2b335c -> #b85d4c
  vec3 topDay = vec3(0.025, 0.058, 0.162);
  vec3 midDay = vec3(0.584, 0.198, 0.125);
  vec3 horDay = vec3(0.930, 0.604, 0.262);

  vec3 topDark = vec3(0.004, 0.009, 0.025);
  vec3 midDark = vec3(0.024, 0.033, 0.107);
  vec3 horDark = vec3(0.479, 0.109, 0.072);

  vec3 topCol = mix(topDay, topDark, uDarkTheme);
  vec3 midCol = mix(midDay, midDark, uDarkTheme);
  vec3 horCol = mix(horDay, horDark, uDarkTheme);

  float h = clamp(rd.y, 0.0, 1.0);
  vec3 sky = mix(horCol, midCol, smoothstep(0.0, 0.24, h));
  sky = mix(sky, topCol, smoothstep(0.18, 0.78, h));

  // 夕阳柔和散射光晕与太阳盘
  float sunAmt = max(dot(rd, sunDir), 0.0);
  vec3 sunGlowCol = mix(vec3(1.0, 0.70, 0.34), vec3(0.86, 0.36, 0.22), uDarkTheme);
  sky += sunGlowCol * pow(sunAmt, 10.0) * mix(0.42, 0.28, uDarkTheme);
  sky += vec3(1.0, 0.88, 0.64) * smoothstep(0.9962, 0.9993, sunAmt) * mix(1.35, 0.65, uDarkTheme);

  // 地平线下方远海柔和反射基底
  if (rd.y < 0.0) {
    sky = mix(sky, horCol * 0.55, smoothstep(0.0, -0.15, rd.y));
  }
  return sky;
}

/** 无限海岸木栈道地面材质（滚动线速度严格满足 xTex = p.x + uWheelPhase * WHEEL_R，零打滑） */
vec3 evalGroundAlbedo(vec3 pos, out float roughness) {
  float xScroll = pos.x + uWheelPhase * WHEEL_R;

  // 宽 2.2m 海岸暖木栈道，两侧过渡至深海蓝水面与砂石岸边
  float onBoardwalk = 1.0 - smoothstep(0.92, 1.08, abs(pos.z));
  float plankIdx = floor(xScroll / 0.44);
  float plankFrac = fract(xScroll / 0.44);
  float seam = smoothstep(0.025, 0.055, plankFrac) * smoothstep(0.975, 0.945, plankFrac);

  float grain = noise2D(vec2(xScroll * 3.2, pos.z * 14.0));
  float plankVar = hash21(vec2(plankIdx, 7.1));
  vec3 oakBase = mix(vec3(0.44, 0.29, 0.16), vec3(0.54, 0.36, 0.21), plankVar * 0.65 + grain * 0.35);
  oakBase *= mix(0.42, 1.0, seam);

  // 栈道中心醒目白色虚线标尺（与车轮周长严格同步后滚，正侧双帧肉眼可验零打滑）
  float dash = smoothstep(0.18, 0.22, fract(xScroll / 1.382)) * smoothstep(0.68, 0.64, fract(xScroll / 1.382));
  float centerBand = (1.0 - smoothstep(0.032, 0.044, abs(pos.z))) * dash;
  // 边缘护木白线
  float curbLine = 1.0 - smoothstep(0.03, 0.05, abs(abs(pos.z) - 0.94));
  oakBase = mix(oakBase, vec3(0.86, 0.80, 0.68), clamp(centerBand * 0.72 + curbLine * 0.45, 0.0, 0.85));

  // 栈道外侧海岸浅水渐变（深蓝微波动，突出中轴雕塑主视觉）
  float waveN = noise2D(vec2(xScroll * 1.4, pos.z * 1.8));
  vec3 seaCol = mix(
    mix(vec3(0.05, 0.19, 0.27), vec3(0.02, 0.08, 0.15), smoothstep(1.1, 8.0, abs(pos.z))),
    vec3(0.015, 0.035, 0.075),
    uDarkTheme
  );
  seaCol *= 0.88 + 0.24 * waveN;

  roughness = mix(0.24, 0.78, onBoardwalk);
  return mix(seaCol, oakBase * mix(1.0, 0.48, uDarkTheme), onBoardwalk);
}

/** ACES 电影级色调映射 */
vec3 acesToneMap(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / max(x * (c * x + d) + e, vec3(1e-5)), 0.0, 1.0);
}

/** 步进热力图柔和色阶（0–4 步包围球剪枝背景深靛蓝 #0b1026 -> 紫 #3b2a7a -> 玫红 #c8457a -> 暖金 #f7b267） */
vec3 heatmapRamp(float t) {
  float g = pow(clamp(t, 0.0, 1.0), 0.8);
  vec3 c0 = vec3(0.043, 0.063, 0.149); // #0b1026
  vec3 c1 = vec3(0.231, 0.165, 0.478); // #3b2a7a
  vec3 c2 = vec3(0.784, 0.271, 0.478); // #c8457a
  vec3 c3 = vec3(0.969, 0.698, 0.404); // #f7b267
  if (g < 0.33) return mix(c0, c1, g / 0.33);
  if (g < 0.66) return mix(c1, c2, (g - 0.33) / 0.33);
  return mix(c2, c3, (g - 0.66) / 0.34);
}

void main() {
  // 归一化屏幕纵坐标至 [-1, +1]，严格还原虚拟针孔镜头垂直 FOV = 38°
  vec2 uv = (2.0 * gl_FragCoord.xy - uResolution) / max(uResolution.y, 1.0);
  uv.x += uPrincipalShiftX * 2.0;

  vec3 ro = uCamPos;
  vec3 rd = normalize(uCamFwd + uv.x * uTanHalfFov * uCamRight + uv.y * uTanHalfFov * uCamUp);

  PelicanPose pose = buildPose(uWheelPhase);
  // 日落态左前低角暖阳；深暮态逆光残阳突显冷蓝轮廓与 SSS 喉囊透光
  vec3 sunDir = normalize(mix(vec3(-0.58, 0.34, 0.52), vec3(0.52, 0.20, -0.62), uDarkTheme));

  // 1. 解析求交无限海岸平面 y = 0.000 + 包围球提前剪枝 128 步 Sphere Tracing
  float tGround = (rd.y < -1e-5) ? (-ro.y / rd.y) : -1.0;
  if (tGround > MAX_GROUND_DIST) tGround = -1.0;

  vec2 sph = raySphere(ro, rd, BOUND_CENTER, BOUND_RADIUS);
  float hitT = -1.0;
  float hitMat = -1.0;
  int steps = 0;

  if (sph.y > 0.0 && (tGround < 0.0 || sph.x < tGround)) {
    float t = max(0.001, sph.x);
    float tLimit = (tGround > 0.0) ? min(sph.y, tGround) : sph.y;
    for (int i = ZERO_UNROLL; i < MAX_STEPS; i++) {
      steps = i + 1;
      vec2 h = mapSculpture(ro + rd * t, pose);
      if (h.x < SURF_EPS) {
        hitT = t;
        hitMat = h.y;
        break;
      }
      t += h.x;
      if (t > tLimit) break;
    }
  }

  if (hitT < 0.0 && tGround > 0.0) {
    hitT = tGround;
    hitMat = MAT_GROUND;
    steps = max(steps, 1);
  }

  // ==================== 调试视图 3：光线步进热力图（直观验证包围球 0–1 步剪枝） ====================
  if (uDebugMode == 3) {
    float normSteps = float(steps) / float(MAX_STEPS);
    vec3 heat = heatmapRamp(normSteps);
    if (sph.y > 0.0 && hitT < 0.0) {
      heat += vec3(0.06, 0.08, 0.14);
    }
    fragColor = vec4(clamp(heat, 0.0, 1.0), 1.0);
    return;
  }

  // 未命中任何表面（背景直出：法线视图 / 等高线视图 / 电影级双氛围夕阳天空）
  vec3 skyBg = evalSky(rd, sunDir);
  if (hitT < 0.0) {
    if (uDebugMode == 1) {
      fragColor = vec4(vec3(0.063, 0.078, 0.110), 1.0);
      return;
    }
    if (uDebugMode == 2) {
      fragColor = vec4(vec3(0.065, 0.085, 0.135), 1.0);
      return;
    }
    vec3 skyOut = pow(max(acesToneMap(skyBg * mix(1.06, 1.32, uDarkTheme)), vec3(0.0)), vec3(1.0 / 2.2));
    fragColor = vec4(skyOut, 1.0);
    return;
  }

  // 全片元统一单一调用点求解法线与 AO，杜绝 ANGLE/D3D11 多分支重复内联 mapSculpture 拖慢编译
  vec3 pos = ro + rd * hitT;
  vec3 V = -rd;
  vec3 nor = (hitMat < 0.5) ? vec3(0.0, 1.0, 0.0) : calcNormal(pos, pose);
  float ao = (uDebugMode == 2) ? 1.0 : calcAO(pos, nor, pose);

  // ==================== 调试视图 1：世界法线 RGB（线性直出不经 ACES，背景 #10141c） ====================
  if (uDebugMode == 1) {
    vec3 nCol = (nor * 0.5 + 0.5) * (0.84 + 0.16 * ao);
    if (hitMat < 0.5) {
      float fade = smoothstep(2.5, 22.0, length(pos.xz));
      nCol = mix(nCol * 0.65, vec3(0.063, 0.078, 0.110), fade);
    }
    fragColor = vec4(clamp(nCol, 0.0, 1.0), 1.0);
    return;
  }

  // ==================== 调试视图 2：SDF 距离场切片等高线（地面切片 + 雕塑等距切线） ====================
  if (uDebugMode == 2) {
    vec3 bgIso = vec3(0.065, 0.085, 0.135);
    if (hitMat < 0.5) {
      float d = mapSculpture(pos, pose).x;
      vec3 baseCol = (d < 0.0) ? vec3(0.949, 0.573, 0.204) : vec3(0.290, 0.565, 0.851);
      baseCol *= 1.0 - exp(-2.4 * abs(d));
      baseCol *= 0.84 + 0.16 * cos(d * 62.8318);

      float df = max(fwidth(d), 0.0012);
      float minorGrid = abs(fract(d * 20.0 + 0.5) - 0.5) / max(df * 20.0, 0.01);
      float majorGrid = abs(fract(d * 4.0 + 0.5) - 0.5) / max(df * 4.0, 0.01);
      float minorLine = 1.0 - smoothstep(0.4, 1.25, minorGrid);
      float majorLine = 1.0 - smoothstep(0.6, 1.75, majorGrid);
      float zeroLine = 1.0 - smoothstep(0.0, df * 2.4, abs(d));

      vec3 isoCol = mix(baseCol, vec3(0.95, 0.97, 1.0), clamp(minorLine * 0.34 + majorLine * 0.62, 0.0, 0.85));
      isoCol = mix(isoCol, vec3(1.0), zeroLine);
      isoCol = mix(isoCol, bgIso, smoothstep(3.5, 20.0, length(pos.xz)));
      fragColor = vec4(clamp(isoCol, 0.0, 1.0), 1.0);
      return;
    } else {
      float ndl = max(dot(nor, sunDir), 0.0);
      float fres = pow(1.0 - clamp(dot(nor, V), 0.0, 1.0), 3.0);
      float ySlice = abs(fract(pos.y * 16.0 + 0.5) - 0.5) / max(fwidth(pos.y * 16.0), 0.02);
      float sliceLine = 1.0 - smoothstep(0.45, 1.35, ySlice);
      vec3 scCol = mix(vec3(0.18, 0.27, 0.42), vec3(0.95, 0.60, 0.26), 0.35 + 0.65 * ndl);
      scCol = mix(scCol, vec3(0.96, 0.98, 1.0), sliceLine * 0.55 + fres * 0.45);
      fragColor = vec4(clamp(scCol, 0.0, 1.0), 1.0);
      return;
    }
  }

  // ==================== 视图 0：最终电影级成片（多材质 ID + SSS + 软阴影 + AO + ACES） ====================
  vec3 col = skyBg;
  {

    // 1. 材质参数查表（严格对齐美术指导书 5+1 类色板：线性空间转换）
    vec3 albedo = vec3(0.8);
    float specPow = 32.0;
    float specStr = 0.35;
    float f0 = 0.04;
    float metallic = 0.0;
    float clearcoat = 0.0;
    float wrapDiff = 0.0;
    float sheen = 0.0;
    float sssWeight = 0.0;

    if (hitMat < 0.5) {
      float grRough = 0.78;
      albedo = evalGroundAlbedo(pos, grRough);
      specPow = mix(96.0, 14.0, grRough);
      specStr = mix(0.45, 0.08, grRough);
    } else if (hitMat < 1.5) {
      // MAT_RUBBER: 哑光黑橡胶 #1f242c
      albedo = vec3(0.014, 0.018, 0.026);
      specPow = 10.0;
      specStr = 0.06;
      f0 = 0.03;
    } else if (hitMat < 2.5) {
      // MAT_CHROME: 抛光镀铬 #dde4ec
      albedo = vec3(0.72, 0.78, 0.84);
      specPow = 320.0;
      specStr = 1.15;
      f0 = 0.90;
      metallic = 0.92;
    } else if (hitMat < 3.5) {
      // MAT_FRAME: 湖水绿烤漆 #2ea89b + 清漆第二高光
      albedo = vec3(0.028, 0.392, 0.328);
      specPow = 64.0;
      specStr = 0.55;
      f0 = 0.05;
      clearcoat = 0.42;
    } else if (hitMat < 4.5) {
      // MAT_LEATHER: 棕褐皮革车座 #6e442b + 低频压纹
      float grain = noise2D(pos.xz * 48.0 + pos.y * 12.0);
      albedo = vec3(0.156, 0.058, 0.024) * (0.86 + 0.28 * grain);
      specPow = 24.0;
      specStr = 0.22;
      f0 = 0.04;
    } else if (hitMat < 5.5) {
      // MAT_FEATHER: 绒感乳白羽 #f4efe4（wrap 漫反 0.3 + sheen 绒光）
      albedo = vec3(0.904, 0.863, 0.776);
      specPow = 14.0;
      specStr = 0.10;
      wrapDiff = 0.30;
      sheen = 0.28;
    } else if (hitMat < 6.5) {
      // MAT_BEAK: 暖橘长喙与三趾脚蹼 #f29234
      albedo = vec3(0.888, 0.287, 0.034);
      specPow = 48.0;
      specStr = 0.36;
      clearcoat = 0.22;
    } else if (hitMat < 7.5) {
      // MAT_POUCH_SSS: 橘红柔软大喉囊 #ff6b2b + 次表面透光 SSS
      albedo = vec3(0.950, 0.147, 0.024);
      specPow = 32.0;
      specStr = 0.26;
      wrapDiff = 0.42;
      sssWeight = 1.0;
    } else if (hitMat < 8.5) {
      // MAT_EYE: 漆黑高光立体双眸
      albedo = vec3(0.008, 0.009, 0.012);
      specPow = 360.0;
      specStr = 1.25;
      f0 = 0.08;
      clearcoat = 0.65;
    } else {
      // MAT_BRASS: 复古黄铜车铃与气门标尺
      albedo = vec3(0.84, 0.56, 0.16);
      specPow = 220.0;
      specStr = 0.95;
      f0 = 0.78;
      metallic = 0.85;
    }

    // 2. 光源与阴影/AO（软阴影 k=12，5 步 AO）
    float sh = calcSoftShadow(pos + nor * 0.0035, sunDir, 0.015, 3.4, 12.0, pose);

    vec3 sunCol = mix(vec3(1.00, 0.74, 0.44) * 2.55, vec3(0.88, 0.46, 0.32) * 1.35, uDarkTheme);
    vec3 skyFillCol = mix(vec3(0.24, 0.38, 0.64) * 0.48, vec3(0.16, 0.24, 0.52) * 0.55, uDarkTheme);
    vec3 groundBounceCol = mix(vec3(0.72, 0.44, 0.24) * 0.22, vec3(0.20, 0.14, 0.24) * 0.16, uDarkTheme);

    float ndlRaw = dot(nor, sunDir);
    float ndl = clamp((ndlRaw + wrapDiff) / (1.0 + wrapDiff), 0.0, 1.0);
    float skyDif = clamp(0.5 + 0.5 * nor.y, 0.0, 1.0);
    float bouDif = clamp(0.5 - 0.5 * nor.y, 0.0, 1.0);

    vec3 H = normalize(sunDir + V);
    float ndh = max(dot(nor, H), 0.0);
    float ndv = clamp(dot(nor, V), 0.0, 1.0);
    float fres = f0 + (1.0 - f0) * pow(1.0 - ndv, 5.0);

    vec3 diffColor = albedo * (1.0 - metallic);
    vec3 lin = vec3(0.0);
    lin += diffColor * sunCol * ndl * sh;
    lin += diffColor * skyFillCol * skyDif * ao;
    lin += diffColor * groundBounceCol * bouDif * ao;

    // Blinn-Phong 主高光 + 金属环境反射 + 清漆第二高光
    float spec = pow(ndh, specPow) * specStr * sh;
    vec3 specTint = mix(vec3(1.0), albedo, metallic);
    lin += spec * fres * sunCol * specTint;

    if (clearcoat > 0.01) {
      float ccSpec = pow(ndh, 256.0) * clearcoat * sh;
      lin += ccSpec * sunCol * (0.04 + 0.96 * pow(1.0 - ndv, 5.0));
    }

    if (metallic > 0.5) {
      vec3 reflDir = reflect(-V, nor);
      vec3 envRefl = evalSky(reflDir, sunDir);
      lin += envRefl * albedo * fres * (0.45 + 0.55 * ao) * 0.72;
    }

    // 绒感羽毛 sheen 边缘微光
    if (sheen > 0.01) {
      float sRim = pow(1.0 - ndv, 3.0) * sheen * (0.35 + 0.65 * skyDif);
      lin += vec3(1.0, 0.93, 0.82) * sRim * ao * mix(0.45, 0.25, uDarkTheme);
    }

    // 标志性喉囊次表面透光 SSS（ZERO_UNROLL 2 次沿 -N 采样测厚度 + 背光透射，呈现温润橘红通透感）
    if (sssWeight > 0.5) {
      float thickAcc = 0.0;
      for (int i = ZERO_UNROLL; i < 2; i++) {
        float stepD = (i == 0) ? 0.032 : 0.070;
        thickAcc += max(0.0, -mapSculpture(pos - nor * stepD, pose).x);
      }
      float thickness = clamp(thickAcc * 2.25, 0.02, 1.0);
      float sssScatter = exp(-5.2 * thickness);
      float backLight = pow(clamp(dot(V, -sunDir), 0.0, 1.0), 3.6);
      float wrapSun = clamp((ndlRaw + 0.55) / 1.55, 0.0, 1.0);
      vec3 sssTint = vec3(1.0, 0.16, 0.04);
      lin += sssTint * sssScatter * (0.42 * wrapSun + 0.78 * backLight) * mix(1.35, 1.15, uDarkTheme);
    }

    // 逆光菲涅耳轮廓光（深暮态强化冷蓝 #6fa8ff 托底轮廓分离雕塑暗面与夜空）
    if (hitMat > 0.5) {
      vec3 rimCol = mix(vec3(1.0, 0.86, 0.68), vec3(0.32, 0.56, 1.0), uDarkTheme);
      float rimPow = mix(4.0, 4.5, uDarkTheme);
      float rimGain = mix(0.38, 0.95, uDarkTheme);
      float rim = pow(1.0 - ndv, rimPow) * rimGain * (0.35 + 0.65 * ao);
      lin += rimCol * rim;
    }

    // 远景海岸空气透视平滑融回夕阳地平线
    float fogT = 1.0 - exp(-0.0022 * hitT * hitT);
    col = mix(lin, skyBg, clamp(fogT, 0.0, 0.92));
  }

  col = acesToneMap(col * mix(1.06, 1.32, uDarkTheme));
  col = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));
  fragColor = vec4(col, 1.0);
}
`;
}
