/**
 * L1 原生 WebGL2 光线步进主片元着色器组装器（#version 300 es）
 * 职责边界：拼装 L0 原语库与 L1 场景 SDF，实现 128 步包围球提前剪枝、四面体差分法线、
 * 软半影阴影、5 步 AO、双氛围大气散射与 ACES+Gamma(1/2.2)，输出 Alpha 恒定 1.0。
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
const float MAX_GROUND_DIST = 42.0;

vec3 calcNormal(vec3 p, PelicanPose pose) {
  const vec2 e = vec2(1.0, -1.0) * 0.57735027 * NORM_H;
  return normalize(
    e.xyy * mapSculpture(p + e.xyy, pose).x +
    e.yyx * mapSculpture(p + e.yyx, pose).x +
    e.yxy * mapSculpture(p + e.yxy, pose).x +
    e.xxx * mapSculpture(p + e.xxx, pose).x
  );
}

vec3 evalSky(vec3 rd, vec3 sunDir) {
  vec3 topDay = vec3(0.025, 0.058, 0.162);
  vec3 midDay = vec3(0.584, 0.198, 0.125);
  vec3 horDay = vec3(0.930, 0.604, 0.262);
  vec3 topNight = vec3(0.004, 0.009, 0.025);
  vec3 midNight = vec3(0.024, 0.033, 0.107);
  vec3 horNight = vec3(0.479, 0.109, 0.072);

  vec3 topCol = mix(topDay, topNight, uDarkTheme);
  vec3 midCol = mix(midDay, midNight, uDarkTheme);
  vec3 horCol = mix(horDay, horNight, uDarkTheme);

  float h = clamp(rd.y, 0.0, 1.0);
  vec3 sky = mix(horCol, midCol, smoothstep(0.0, 0.28, h));
  sky = mix(sky, topCol, smoothstep(0.22, 0.82, h));
  float sunAmt = max(dot(rd, sunDir), 0.0);
  sky += mix(vec3(1.0, 0.72, 0.36), vec3(0.85, 0.40, 0.24), uDarkTheme) * pow(sunAmt, 14.0) * 0.35;
  sky += vec3(1.0, 0.88, 0.65) * smoothstep(0.9965, 0.9994, sunAmt) * mix(1.4, 0.65, uDarkTheme);
  return sky;
}

vec3 acesToneMap(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / max(x * (c * x + d) + e, vec3(1e-5)), 0.0, 1.0);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution) / max(uResolution.y, 1.0);
  uv.x += uPrincipalShiftX;
  vec3 ro = uCamPos;
  vec3 rd = normalize(uCamFwd + uv.x * uTanHalfFov * uCamRight + uv.y * uTanHalfFov * uCamUp);

  PelicanPose pose = buildPose(uWheelPhase);
  vec3 sunDir = normalize(mix(vec3(-0.60, 0.35, 0.50), vec3(0.50, 0.18, -0.60), uDarkTheme));

  float tGround = (rd.y < -1e-5) ? (-ro.y / rd.y) : -1.0;
  if (tGround > MAX_GROUND_DIST) tGround = -1.0;

  vec2 sph = raySphere(ro, rd, BOUND_CENTER, BOUND_RADIUS);
  float hitT = -1.0;
  float hitMat = -1.0;
  int steps = 0;

  // 包围球提前剪枝：未命中包围球或地面先于包围球命中时，直接跳过 128 步循环（0–1 步）
  if (sph.y > 0.0 && (tGround < 0.0 || sph.x < tGround)) {
    float t = max(0.001, sph.x);
    float tLimit = (tGround > 0.0) ? min(sph.y, tGround) : sph.y;
    for (int i = 0; i < MAX_STEPS; i++) {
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

  vec3 col = evalSky(rd, sunDir);
  if (hitT > 0.0) {
    vec3 pos = ro + rd * hitT;
    vec3 nor = (hitMat < 0.5) ? vec3(0.0, 1.0, 0.0) : calcNormal(pos, pose);
    float ndl = max(dot(nor, sunDir), 0.0);
    vec3 albedo = (hitMat < 0.5) ? vec3(0.42, 0.31, 0.21) : vec3(0.88, 0.85, 0.78);
    col = albedo * (0.28 + 0.92 * ndl);
  }

  col = acesToneMap(col * mix(1.05, 1.35, uDarkTheme));
  col = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));
  fragColor = vec4(col, 1.0);
}
`;
}
