/**
 * L1 纯数学车鸟 SDF 雕塑与帧级 2-Bone 解析 IK 骨架（#version 300 es）
 * 职责边界：10.1 底座阶段提供精确包围球常值、姿态结构体与基础原语验证场，供 10.2 雕琢全量车鸟雕塑。
 */

export const GLSL_SCENE_PELICAN_BIKE = /* glsl */ `
const float WHEEL_R = 0.440;
const float CRANK_R = 0.160;
const float GEAR_RATIO = 1.500;

const vec3 BOUND_CENTER = vec3(0.000, 0.880, 0.000);
const float BOUND_RADIUS = 1.350;

const float MAT_GROUND = 0.0;
const float MAT_RUBBER = 1.0;
const float MAT_CHROME = 2.0;
const float MAT_FRAME = 3.0;
const float MAT_LEATHER = 4.0;
const float MAT_FEATHER = 5.0;
const float MAT_BEAK = 6.0;
const float MAT_POUCH_SSS = 7.0;
const float MAT_EYE = 8.0;

struct PelicanPose {
  float wheelCos;
  float wheelSin;
  float crankPhase;
  float bob;
  float pouchSag;
  vec3 pedalR;
  vec3 pedalL;
  vec3 ankleR;
  vec3 ankleL;
  vec3 kneeR;
  vec3 kneeL;
};

/** 钳位安全的余弦定理 2-Bone 解析 IK 解算器（全 360° 零 NaN） */
vec3 solveKneeIK(vec3 hip, vec3 ankle, float sideSign) {
  vec3 dVec = ankle - hip;
  float d = clamp(length(dVec), 0.001, 0.919);
  vec3 u = dVec / d;
  vec3 pole = normalize(vec3(1.000, 0.180, 0.120 * sideSign));
  vec3 fwd = normalize(pole - dot(pole, u) * u);
  float cosA = clamp(d / 0.920, -0.999, 0.999);
  float sinA = sqrt(max(0.0, 1.0 - cosA * cosA));
  return hip + 0.460 * (cosA * u + sinA * fwd);
}

/** 每像素仅在步进前解算一次骨架与轮盘旋转角，杜绝 128 步循环内重复算三角函数 */
PelicanPose buildPose(float wheelPhase) {
  PelicanPose pose;
  pose.wheelCos = cos(wheelPhase);
  pose.wheelSin = sin(wheelPhase);
  pose.crankPhase = wheelPhase / GEAR_RATIO;
  pose.bob = 0.014 * sin(2.0 * pose.crankPhase);
  pose.pouchSag = -0.020 * sin(2.0 * pose.crankPhase - 0.650);

  float cs = sin(pose.crankPhase);
  float cc = cos(pose.crankPhase);
  pose.pedalR = vec3(-0.120 + CRANK_R * cs, 0.380 + CRANK_R * cc, 0.145);
  pose.pedalL = vec3(-0.120 - CRANK_R * cs, 0.380 - CRANK_R * cc, -0.145);
  pose.ankleR = pose.pedalR + vec3(-0.018, 0.042, 0.0);
  pose.ankleL = pose.pedalL + vec3(-0.018, 0.042, 0.0);
  pose.kneeR = solveKneeIK(vec3(-0.245, 1.115, 0.135), pose.ankleR, 1.0);
  pose.kneeL = solveKneeIK(vec3(-0.245, 1.115, -0.135), pose.ankleL, -1.0);
  return pose;
}

/** 验证 9 项原语与包围球剪枝的基础占位距离场 */
vec2 mapSculpture(vec3 p, PelicanPose pose) {
  vec2 res = vec2(1e5, -1.0);
  // 双轮占位圆环验证切地 y = 0 与极坐标 12 辐条
  vec3 qF = p - vec3(0.680, WHEEL_R, 0.0);
  vec3 qR = p - vec3(-0.680, WHEEL_R, 0.0);
  float dTire = min(sdTorusXY(qF, vec2(0.388, 0.052)), sdTorusXY(qR, vec2(0.388, 0.052)));
  res = opU(res, vec2(dTire, MAT_RUBBER));

  vec2 qFrot = vec2(qF.x * pose.wheelCos - qF.y * pose.wheelSin, qF.x * pose.wheelSin + qF.y * pose.wheelCos);
  vec2 qpF = opPolarRepeat(qFrot, 12.0);
  float dSpoke = sdCapsule(vec3(qpF, abs(qF.z)), vec3(0.036, 0.0, 0.028), vec3(0.338, 0.0, 0.0), 0.008);
  res = opU(res, vec2(dSpoke, MAT_CHROME));

  float dBody = sdEllipsoid(p - vec3(-0.26, 1.26, 0.0), vec3(0.28, 0.22, 0.19));
  float dHead = sdSphere(p - vec3(0.04, 1.78 + pose.bob, 0.0), 0.11);
  res = opU(res, vec2(smin(dBody, dHead, 0.06), MAT_FEATHER));
  return res;
}
`;
