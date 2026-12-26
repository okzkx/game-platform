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

/** 运行期零值宏（阻止 ANGLE/D3D11 FXC 展开多份 mapSculpture 拖慢首次编译） */
#define ZERO_UNROLL (min(uDebugMode, 0))

/** 统一后置 SDF 查询（单一 mapSculpture 调用点合并四面体法线、等高线采样、5 步 AO 与 18 步软阴影） */
void evalPostHitQueries(
  vec3 pos,
  float hitMat,
  vec3 sunDir,
  PelicanPose pose,
  int mode,
  out vec3 outNor,
  out float outAO,
  out float outShadow,
  out float outGroundDist
) {
  outNor = vec3(0.0, 1.0, 0.0);
  outAO = 1.0;
  outShadow = 1.0;
  outGroundDist = 0.0;

  bool isGround = (hitMat < 0.5);
  bool nearBound = (length(pos - BOUND_CENTER) <= BOUND_RADIUS + 0.25);

  int phase = 1;
  int stepInPhase = 0;
  vec3 nAcc = vec3(0.0);
  float aoOcc = 0.0;
  float aoSca = 1.0;
  vec3 shRo = pos + vec3(0.0, 0.0035, 0.0);
  float shT = 0.015;
  float shEnd = 3.4;
  float shPh = 1e10;

  if (isGround) {
    if (mode == 2) {
      phase = 0;
    } else if (nearBound) {
      phase = 2;
    } else if (mode == 0) {
      vec2 shSph = raySphere(shRo, sunDir, BOUND_CENTER, BOUND_RADIUS);
      if (shSph.y < 0.015 || shSph.x > 3.4) return;
      shT = max(0.015, shSph.x);
      shEnd = min(3.4, shSph.y);
      phase = 3;
    } else {
      return;
    }
  }

  for (int iter = ZERO_UNROLL; iter < 27; iter++) {
    vec3 qPos = pos;
    vec3 normE = vec3(0.0);
    float aoHr = 0.0;

    if (phase == 1) {
      normE = 0.57735027 * (2.0 * vec3((((stepInPhase + 3) >> 1) & 1), ((stepInPhase >> 1) & 1), (stepInPhase & 1)) - 1.0);
      qPos = pos + normE * NORM_H;
    } else if (phase == 2) {
      aoHr = 0.014 + 0.036 * float(stepInPhase);
      qPos = pos + outNor * aoHr;
    } else if (phase == 3) {
      qPos = shRo + sunDir * shT;
    }

    float d = mapSculpture(qPos, pose).x;

    if (phase == 0) {
      outGroundDist = d;
      break;
    } else if (phase == 1) {
      nAcc += normE * d;
      stepInPhase++;
      if (stepInPhase == 4) {
        float nLen = length(nAcc);
        outNor = (nLen > 1e-7) ? (nAcc / nLen) : vec3(0.0, 1.0, 0.0);
        if (mode == 2) break;
        phase = 2;
        stepInPhase = 0;
      }
    } else if (phase == 2) {
      float dScene = min(qPos.y, d);
      aoOcc += max(0.0, aoHr - dScene) * aoSca;
      aoSca *= 0.72;
      stepInPhase++;
      if (stepInPhase == 5) {
        outAO = clamp(1.0 - 2.35 * aoOcc, 0.05, 1.0);
        if (mode != 0) break;
        shRo = pos + outNor * 0.0035;
        vec2 shSph = raySphere(shRo, sunDir, BOUND_CENTER, BOUND_RADIUS);
        if (shSph.y < 0.015 || shSph.x > 3.4) break;
        shT = max(0.015, shSph.x);
        shEnd = min(3.4, shSph.y);
        phase = 3;
        stepInPhase = 0;
      }
    } else {
      if (d < 0.0005) {
        outShadow = 0.0;
        break;
      }
      float y = (d * d) / max(2.0 * shPh, 1e-6);
      float perp = sqrt(max(0.0, d * d - y * y));
      outShadow = min(outShadow, 12.0 * perp / max(shT - y, 1e-4));
      shPh = d;
      shT += clamp(d, 0.015, 0.28);
      stepInPhase++;
      if (stepInPhase >= 18 || shT > shEnd || outShadow < 0.005) break;
    }
  }
  outShadow = clamp(outShadow, 0.0, 1.0);
}

/** 黄金夕阳（light/warm_beige）与深暮蓝紫（dark）双氛围大气散射天空 */
vec3 evalSky(vec3 rd, vec3 sunDir) {
  vec3 topDay = vec3(0.025, 0.058, 0.162);
  vec3 midDay = vec3(0.584, 0.198, 0.125);
  vec3 horDay = vec3(0.930, 0.604, 0.262);

  // 深暮蓝紫严格按美术规格：#2a2f5a（深靛天顶）→ #5a3f7a（蓝紫中空）→ 地平线窄暖橙细带
  vec3 topDark = vec3(0.016, 0.024, 0.088);
  vec3 midDark = vec3(0.072, 0.048, 0.175);
  vec3 horDark = vec3(0.460, 0.155, 0.068);

  vec3 topCol = mix(topDay, topDark, uDarkTheme);
  vec3 midCol = mix(midDay, midDark, uDarkTheme);
  vec3 horCol = mix(horDay, horDark, uDarkTheme);

  float h = clamp(rd.y, 0.0, 1.0);
  // 深暮态将暖橙压窄至地平线细带（h ∈ [0, 0.065]），确保上方天幕清澈呈深暮蓝紫绝不偏珊瑚粉
  float midEnd = mix(0.24, 0.068, uDarkTheme);
  float topStart = mix(0.18, 0.055, uDarkTheme);
  float topEnd = mix(0.78, 0.34, uDarkTheme);

  vec3 sky = mix(horCol, midCol, smoothstep(0.0, midEnd, h));
  sky = mix(sky, topCol, smoothstep(topStart, topEnd, h));

  // 夕阳柔和散射光晕与太阳盘
  float sunAmt = max(dot(rd, sunDir), 0.0);
  vec3 sunGlowCol = mix(vec3(1.0, 0.70, 0.34), vec3(0.72, 0.36, 0.22), uDarkTheme);
  sky += sunGlowCol * pow(sunAmt, 12.0) * mix(0.42, 0.22, uDarkTheme);
  sky += vec3(1.0, 0.88, 0.64) * smoothstep(0.9962, 0.9993, sunAmt) * mix(1.35, 0.55, uDarkTheme);

  if (rd.y < 0.0) {
    vec3 seaHor = mix(horCol * 0.52, vec3(0.014, 0.024, 0.068), uDarkTheme);
    sky = mix(sky, seaHor, smoothstep(0.0, -0.10, rd.y));
  }
  return sky;
}

/** 专属干净棚拍金属环境反射（限定暖金/海青/深暮蓝，彻底杜绝辐条与车灯反射杂紫异色） */
vec3 evalChromeEnv(vec3 reflDir) {
  float h = clamp(reflDir.y * 0.5 + 0.5, 0.0, 1.0);
  vec3 dayBot = vec3(0.16, 0.25, 0.26);
  vec3 dayMid = vec3(0.86, 0.66, 0.40);
  vec3 dayTop = vec3(0.45, 0.64, 0.78);
  vec3 dayEnv = mix(mix(dayBot, dayMid, smoothstep(0.2, 0.55, h)), dayTop, smoothstep(0.55, 0.95, h));

  vec3 darkBot = vec3(0.03, 0.05, 0.11);
  vec3 darkMid = vec3(0.14, 0.20, 0.38);
  vec3 darkTop = vec3(0.32, 0.48, 0.84);
  vec3 darkEnv = mix(mix(darkBot, darkMid, smoothstep(0.2, 0.55, h)), darkTop, smoothstep(0.55, 0.95, h));
  return mix(dayEnv, darkEnv, uDarkTheme);
}

/** 无限海岸木栈道地面材质（滚动线速度严格满足 xTex = p.x + uWheelPhase * WHEEL_R，返回是否位于水面供水波高光使用） */
vec3 evalGroundAlbedo(vec3 pos, out float roughness, out float isWater) {
  float xScroll = pos.x + uWheelPhase * WHEEL_R;

  float onBoardwalk = 1.0 - smoothstep(0.92, 1.08, abs(pos.z));
  isWater = 1.0 - onBoardwalk;
  float plankIdx = floor(xScroll / 0.44);
  float plankFrac = fract(xScroll / 0.44);
  float seam = smoothstep(0.025, 0.055, plankFrac) * smoothstep(0.975, 0.945, plankFrac);

  float grain = noise2D(vec2(xScroll * 3.2, pos.z * 14.0));
  float plankVar = hash21(vec2(plankIdx, 7.1));
  vec3 oakBase = mix(vec3(0.44, 0.29, 0.16), vec3(0.54, 0.36, 0.21), plankVar * 0.65 + grain * 0.35);
  oakBase *= mix(0.42, 1.0, seam);

  float dashPeriod = PI * WHEEL_R;
  float dash = smoothstep(0.18, 0.22, fract(xScroll / dashPeriod)) * smoothstep(0.68, 0.64, fract(xScroll / dashPeriod));
  float centerBand = (1.0 - smoothstep(0.032, 0.044, abs(pos.z))) * dash;
  float curbLine = 1.0 - smoothstep(0.03, 0.05, abs(abs(pos.z) - 0.94));
  oakBase = mix(oakBase, vec3(0.86, 0.80, 0.68), clamp(centerBand * 0.72 + curbLine * 0.45, 0.0, 0.85));

  // 栈道外侧海岸水体（深暮态保清晰深蓝水面与地平线边界，日落态带清澈海青微浪）
  float waveN = noise2D(vec2(xScroll * 1.6, pos.z * 2.1));
  vec3 daySea = mix(vec3(0.05, 0.22, 0.30), vec3(0.02, 0.09, 0.17), smoothstep(1.1, 8.0, abs(pos.z)));
  vec3 darkSea = mix(vec3(0.015, 0.038, 0.105), vec3(0.008, 0.020, 0.062), smoothstep(1.1, 9.0, abs(pos.z)));
  vec3 seaCol = mix(daySea, darkSea, uDarkTheme) * (0.86 + 0.28 * waveN);

  roughness = mix(0.22, 0.78, onBoardwalk);
  return mix(seaCol, oakBase * mix(1.0, 0.44, uDarkTheme), onBoardwalk);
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

/** 步进热力图对数 Inferno 感知色阶（0–1 步剪枝深蓝 #0b1026 -> 蓝紫 -> 玫红 -> 炽橙 -> 亮黄白 #fff4b8） */
vec3 heatmapRamp(float logNorm) {
  float t = clamp(logNorm, 0.0, 1.0);
  vec3 c0 = vec3(0.043, 0.063, 0.149); // 0–1 步剪枝区 #0b1026
  vec3 c1 = vec3(0.145, 0.220, 0.560); // 6 步
  vec3 c2 = vec3(0.560, 0.180, 0.540); // 18 步
  vec3 c3 = vec3(0.920, 0.370, 0.200); // 48 步
  vec3 c4 = vec3(1.000, 0.940, 0.680); // 100–128 步掠射极值
  if (t < 0.25) return mix(c0, c1, t / 0.25);
  if (t < 0.52) return mix(c1, c2, (t - 0.25) / 0.27);
  if (t < 0.78) return mix(c2, c3, (t - 0.52) / 0.26);
  return mix(c3, c4, (t - 0.78) / 0.22);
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

  // ==================== 调试视图 3：光线步进热力图（对数 Inferno 色带 + 柔边包围球轮廓环，零水平断层） ====================
  if (uDebugMode == 3) {
    // 地面解析求交与天空剪枝统一归入 0–1 步底色，彻底消除地平线硬断层；雕塑步进区采用对数映射拉满层次
    float effSteps = (hitMat < 0.5) ? float(max(0, steps - 1)) : float(steps);
    float logNorm = log(1.0 + effSteps) / log(1.0 + float(MAX_STEPS));
    vec3 heat = heatmapRamp(logNorm);
    // 仅在包围球切线外缘叠加细柔青色虚光环，优雅标示剪枝球边界而不制造大片色块断层
    if (sph.y > 0.0) {
      float chord = max(0.0, sph.y - max(0.0, sph.x));
      float rimGlow = exp(-chord * 3.8) * 0.24;
      heat += vec3(0.20, 0.58, 0.88) * rimGlow;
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

  // 全片元统一单一后置查询点（仅 1 处 mapSculpture 内联），同步输出法线/AO/软阴影/地面等高线
  vec3 pos = ro + rd * hitT;
  vec3 V = -rd;
  vec3 nor;
  float ao;
  float shRaw;
  float groundIsoD;
  evalPostHitQueries(pos, hitMat, sunDir, pose, uDebugMode, nor, ao, shRaw, groundIsoD);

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

  // ==================== 调试视图 2：SDF 距离场切片等高线（fwidth 抗锯齿 + 远距平滑消隐零摩尔纹） ====================
  if (uDebugMode == 2) {
    vec3 bgIso = vec3(0.065, 0.085, 0.135);
    if (hitMat < 0.5) {
      float d = groundIsoD;
      vec3 baseCol = (d < 0.0) ? vec3(0.949, 0.573, 0.204) : vec3(0.290, 0.565, 0.851);
      baseCol *= 1.0 - exp(-2.2 * abs(d));

      float df = max(fwidth(d), 0.0012);
      // 随像素跨度 df 与相机距离 hitT 双重平滑衰减高频细线，彻底杜绝地平线摩尔纹
      float minorFade = (1.0 - smoothstep(0.014, 0.042, df)) * (1.0 - smoothstep(4.5, 11.5, hitT));
      float majorFade = (1.0 - smoothstep(0.055, 0.18, df)) * (1.0 - smoothstep(7.5, 18.0, hitT));
      float wave = 1.0 - (0.14 * minorFade) * (0.5 - 0.5 * cos(d * 62.8318));
      baseCol *= wave;

      float minorGrid = abs(fract(d * 10.0 + 0.5) - 0.5) / max(df * 10.0, 0.01);
      float majorGrid = abs(fract(d * 2.0 + 0.5) - 0.5) / max(df * 2.0, 0.01);
      float minorLine = (1.0 - smoothstep(0.45, 1.45, minorGrid)) * minorFade;
      float majorLine = (1.0 - smoothstep(0.60, 1.85, majorGrid)) * majorFade;
      float zeroLine = 1.0 - smoothstep(0.0, df * 2.2, abs(d));

      vec3 isoCol = mix(baseCol, vec3(0.95, 0.97, 1.0), clamp(minorLine * 0.36 + majorLine * 0.65, 0.0, 0.86));
      isoCol = mix(isoCol, vec3(1.0), zeroLine);
      isoCol = mix(isoCol, bgIso, smoothstep(4.0, 16.5, hitT));
      fragColor = vec4(clamp(isoCol, 0.0, 1.0), 1.0);
      return;
    } else {
      float ndl = max(dot(nor, sunDir), 0.0);
      float fres = pow(1.0 - clamp(dot(nor, V), 0.0, 1.0), 3.0);
      float dy = max(fwidth(pos.y * 14.0), 0.02);
      float ySlice = abs(fract(pos.y * 14.0 + 0.5) - 0.5) / dy;
      float sliceLine = (1.0 - smoothstep(0.45, 1.45, ySlice)) * (1.0 - smoothstep(0.25, 0.75, dy));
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
    float isWater = 0.0;

    if (hitMat < 0.5) {
      float grRough = 0.78;
      albedo = evalGroundAlbedo(pos, grRough, isWater);
      specPow = mix(96.0, 14.0, grRough);
      specStr = mix(0.42, 0.08, grRough);
      if (isWater > 0.5) {
        // 海岸水面叠入细微流动水波法线，令水面层次丰富且能托起太阳暖光带
        float xW = pos.x + uWheelPhase * WHEEL_R;
        float wx = sin(xW * 2.4 + pos.z * 1.9) * 0.032 + cos(xW * 4.8 - pos.z * 3.4) * 0.014;
        float wz = cos(xW * 1.8 - pos.z * 2.7) * 0.032;
        nor = normalize(vec3(wx, 1.0, wz));
      }
    } else if (hitMat < 1.5) {
      // MAT_RUBBER: 哑光黑橡胶 #1f242c
      albedo = vec3(0.014, 0.018, 0.026);
      specPow = 10.0;
      specStr = 0.05;
      f0 = 0.03;
    } else if (hitMat < 2.5) {
      // MAT_CHROME: 抛光镀铬 #dde4ec（控制最大反射 <=0.60 + 干净暖金/青棚拍反射，绝不泛杂紫）
      albedo = vec3(0.74, 0.78, 0.82);
      specPow = 190.0;
      specStr = 0.85;
      f0 = 0.60;
      metallic = 0.90;
    } else if (hitMat < 3.5) {
      // MAT_FRAME: 湖水绿烤漆 #2ea89b + 清漆第二高光
      albedo = vec3(0.028, 0.392, 0.328);
      specPow = 64.0;
      specStr = 0.52;
      f0 = 0.05;
      clearcoat = 0.40;
    } else if (hitMat < 4.5) {
      // MAT_LEATHER: 棕褐皮革车座 #6e442b + 低频压纹
      float grain = noise2D(pos.xz * 48.0 + pos.y * 12.0);
      albedo = vec3(0.156, 0.058, 0.024) * (0.86 + 0.28 * grain);
      specPow = 24.0;
      specStr = 0.20;
      f0 = 0.04;
    } else if (hitMat < 5.5) {
      // MAT_FEATHER: 绒感乳白羽 #f4efe4（上翼背叠浅灰褐微渐变丰富纯白体块层次）
      float wingBand = smoothstep(0.14, 0.26, abs(pos.z)) * smoothstep(1.16, 1.36, pos.y);
      albedo = mix(vec3(0.904, 0.863, 0.776), vec3(0.680, 0.635, 0.565), wingBand * 0.45);
      specPow = 14.0;
      specStr = 0.09;
      wrapDiff = 0.30;
      sheen = 0.28;
    } else if (hitMat < 6.5) {
      // MAT_BEAK: 暖橘长喙 #f29234
      albedo = vec3(0.888, 0.287, 0.034);
      specPow = 48.0;
      specStr = 0.32;
      clearcoat = 0.16;
    } else if (hitMat < 7.5) {
      // MAT_POUCH_SSS: 橘红柔软大喉囊 #ff6b2b + 次表面透光 SSS
      albedo = vec3(0.950, 0.147, 0.024);
      specPow = 28.0;
      specStr = 0.20;
      wrapDiff = 0.45;
      sssWeight = 1.0;
    } else if (hitMat < 8.5) {
      // MAT_EYE: 漆黑高光立体双眸
      albedo = vec3(0.008, 0.009, 0.012);
      specPow = 360.0;
      specStr = 1.25;
      f0 = 0.08;
      clearcoat = 0.65;
    } else if (hitMat < 9.5) {
      // MAT_BRASS: 复古黄铜车铃与气门标尺
      albedo = vec3(0.84, 0.56, 0.16);
      specPow = 180.0;
      specStr = 0.82;
      f0 = 0.60;
      metallic = 0.85;
    } else if (hitMat < 10.5) {
      // MAT_LEG: 哑光暖橘腿蹼（零高光清漆，彻底消除远侧小腿蓝白反光斑块）
      albedo = vec3(0.845, 0.265, 0.032);
      specPow = 18.0;
      specStr = 0.12;
      wrapDiff = 0.22;
    } else {
      // MAT_WING_TIP: 初级飞羽炭灰羽尖（呼应黑色车把握把，增强翼部视觉收口）
      albedo = vec3(0.055, 0.062, 0.078);
      specPow = 16.0;
      specStr = 0.08;
      wrapDiff = 0.20;
    }

    // 2. 光源与阴影/AO（水面上软阴影衰减至 50% 避免深蓝污渍感）
    float sh = mix(shRaw, mix(0.52, 1.0, shRaw), isWater);

    vec3 sunCol = mix(vec3(1.00, 0.74, 0.44) * 2.55, vec3(0.88, 0.46, 0.32) * 1.40, uDarkTheme);
    vec3 skyFillCol = mix(vec3(0.24, 0.38, 0.64) * 0.48, vec3(0.18, 0.28, 0.62) * 0.62, uDarkTheme);
    vec3 groundBounceCol = mix(vec3(0.72, 0.44, 0.24) * 0.22, vec3(0.20, 0.14, 0.28) * 0.16, uDarkTheme);

    float ndlRaw = dot(nor, sunDir);
    float ndl = clamp((ndlRaw + wrapDiff) / (1.0 + wrapDiff), 0.0, 1.0);
    float skyDif = clamp(0.5 + 0.5 * nor.y, 0.0, 1.0);
    float bouDif = clamp(0.5 - 0.5 * nor.y, 0.0, 1.0);

    vec3 hSum = sunDir + V;
    vec3 H = (dot(hSum, hSum) > 1e-8) ? normalize(hSum) : nor;
    float ndh = max(dot(nor, H), 0.0);
    float ndv = clamp(dot(nor, V), 0.0, 1.0);
    float fres = min(f0 + (1.0 - f0) * pow(1.0 - ndv, 5.0), mix(1.0, 0.60, metallic));

    vec3 diffColor = albedo * (1.0 - metallic);
    vec3 lin = vec3(0.0);
    lin += diffColor * sunCol * ndl * sh;
    lin += diffColor * skyFillCol * skyDif * ao;
    lin += diffColor * groundBounceCol * bouDif * ao;

    // 海岸水面加柔和朝向太阳的暖金/银蓝反射波光带，消除平面呆板感
    if (isWater > 0.5) {
      vec3 reflW = reflect(-V, nor);
      float waterSpec = pow(max(dot(reflW, sunDir), 0.0), 42.0) * 0.68 + pow(max(dot(reflW, sunDir), 0.0), 10.0) * 0.12;
      float wfres = min(0.04 + 0.96 * pow(1.0 - ndv, 4.5), 0.45);
      lin = mix(lin, evalSky(reflW, sunDir) * 0.55, wfres * 0.42);
      lin += mix(vec3(1.0, 0.72, 0.36), vec3(0.52, 0.66, 1.0), uDarkTheme) * waterSpec * sh;
    }

    // Blinn-Phong 主高光 + 金属干净棚拍反射（经 ao*ao 压暗远侧辐条，零异色泛紫与窄屏噪点）
    float spec = min(pow(ndh, specPow) * specStr * sh, 2.4);
    vec3 specTint = mix(vec3(1.0), albedo, metallic);
    lin += spec * fres * sunCol * specTint * (0.45 + 0.55 * ao);

    if (clearcoat > 0.01) {
      float ccSpec = min(pow(ndh, 220.0) * clearcoat * sh, 1.8);
      lin += ccSpec * sunCol * (0.04 + 0.96 * pow(1.0 - ndv, 5.0));
    }

    if (metallic > 0.5) {
      vec3 reflDir = reflect(-V, nor);
      vec3 envRefl = evalChromeEnv(reflDir);
      lin += envRefl * albedo * fres * (0.25 + 0.75 * ao * ao) * 0.68;
    }

    // 绒感羽毛 sheen 边缘微光
    if (sheen > 0.01) {
      float sRim = pow(1.0 - ndv, 3.0) * sheen * (0.35 + 0.65 * skyDif);
      lin += vec3(1.0, 0.93, 0.82) * sRim * ao * mix(0.45, 0.25, uDarkTheme);
    }

    // 标志性喉囊次表面透光 SSS（沿 -N 采样独立喉囊厚度 + 强背光暖红透射 + 囊底薄缘红光边，零整场内联）
    if (sssWeight > 0.5) {
      float thickAcc = 0.0;
      for (int i = ZERO_UNROLL; i < 2; i++) {
        float stepD = (i == 0) ? 0.032 : 0.070;
        thickAcc += max(0.0, -mapPouchOnly(pos - nor * stepD, pose));
      }
      float thickness = clamp(thickAcc * 2.15, 0.02, 1.0);
      float sssScatter = exp(-4.8 * thickness);
      float backTrans = pow(clamp(dot(-sunDir, V), 0.0, 1.0), 3.0);
      float bottomEdge = pow(1.0 - ndv, 2.4) * smoothstep(1.74, 1.54, pos.y);
      float wrapSun = clamp((ndlRaw + 0.55) / 1.55, 0.0, 1.0);
      vec3 sssTint = vec3(1.0, 0.14, 0.03);
      lin += sssTint * (sssScatter * (0.48 * wrapSun + 1.15 * backTrans) + bottomEdge * 0.68) * mix(1.45, 1.30, uDarkTheme);
    }

    // 逆光菲涅耳轮廓光（深暮态 2× 增强冷蓝 #8fb4ff 轮廓光清晰分离雕塑与深暮蓝紫夜空）
    if (hitMat > 0.5) {
      vec3 rimCol = mix(vec3(1.0, 0.86, 0.68), vec3(0.44, 0.66, 1.0), uDarkTheme);
      float rimPow = mix(4.0, 3.2, uDarkTheme);
      float rimGain = mix(0.38, 1.85, uDarkTheme);
      float rim = pow(1.0 - ndv, rimPow) * rimGain * (0.35 + 0.65 * ao);
      lin += rimCol * rim;
    }

    // 远景海岸空气透视平滑融回夕阳/深暮地平线
    float fogT = 1.0 - exp(-0.0020 * hitT * hitT);
    col = mix(lin, skyBg, clamp(fogT, 0.0, 0.90));
  }

  col = acesToneMap(col * mix(1.06, 1.32, uDarkTheme));
  col = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));
  fragColor = vec4(col, 1.0);
}
`;
}
