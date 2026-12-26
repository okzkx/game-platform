/**
 * L1 纯数学车鸟 SDF 雕塑与帧级余弦定理 2-Bone 解析 IK 骨架（#version 300 es）
 * 职责边界：全部自行车机械结构严守硬并集 min 保锐利硬边，仅鹈鹕有机体使用克制小半径 smin（<=0.055）；
 * 全周期 360° 踩踏脚蹼底面严格相切水平踏板顶面（0.000 穿模/悬空），零外部几何与网格。
 */

import { KINEMATICS } from '../kinematicsConfig.js';

export const GLSL_SCENE_PELICAN_BIKE = /* glsl */ `
const float WHEEL_R = ${KINEMATICS.WHEEL_RADIUS.toFixed(3)};
const float CRANK_R = ${KINEMATICS.CRANK_RADIUS.toFixed(3)};
const float GEAR_RATIO = ${KINEMATICS.GEAR_RATIO.toFixed(3)};

const vec3 BOUND_CENTER = vec3(0.000, 0.880, 0.000);
const float BOUND_RADIUS = 1.350;

// 共享硬几何锚点常量（单车朝 +X，竖直 +Y，正右侧 +Z，路面 y = 0.000）
const vec3 REAR_AXLE = vec3(-0.680, 0.440, 0.000);
const vec3 FRONT_AXLE = vec3(0.680, 0.440, 0.000);
const vec3 BB_NODE = vec3(-0.120, 0.380, 0.000);
const vec3 SEAT_TOP = vec3(-0.310, 0.900, 0.000);
const vec3 HEAD_TOP = vec3(0.420, 1.030, 0.000);
const vec3 HEAD_UPPER = vec3(0.435, 0.996, 0.000);
const vec3 FORK_CROWN = vec3(0.477, 0.900, 0.000);
const vec3 GRIP_MID = vec3(0.258, 1.165, 0.260); // 左右对称取 ±z

// 材质 ID 常量
const float MAT_GROUND = 0.0;
const float MAT_RUBBER = 1.0;
const float MAT_CHROME = 2.0;
const float MAT_FRAME = 3.0;
const float MAT_LEATHER = 4.0;
const float MAT_FEATHER = 5.0;
const float MAT_BEAK = 6.0;
const float MAT_POUCH_SSS = 7.0;
const float MAT_EYE = 8.0;
const float MAT_BRASS = 9.0;
const float MAT_LEG = 10.0;
const float MAT_WING_TIP = 11.0;

struct PelicanPose {
  float wheelCos;
  float wheelSin;
  float crankCos;
  float crankSin;
  float bob;
  float pouchSag;
  vec3 pedalR;
  vec3 pedalL;
  vec3 ankleR;
  vec3 ankleL;
  vec3 kneeR;
  vec3 kneeL;
};

/** 钳位安全余弦定理 2-Bone 解析 IK（L1=L2=0.460，cosA ∈ [0.588, 0.936]，全周期零 NaN） */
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

/** 每像素仅在步进循环前求值一次全部运动学关节与轮盘旋转三角函数 */
PelicanPose buildPose(float wheelPhase) {
  PelicanPose pose;
  pose.wheelCos = cos(wheelPhase);
  pose.wheelSin = sin(wheelPhase);
  float phiC = wheelPhase / GEAR_RATIO;
  pose.crankCos = cos(phiC);
  pose.crankSin = sin(phiC);
  pose.bob = 0.014 * sin(2.0 * phiC);
  pose.pouchSag = -0.022 * sin(2.0 * phiC - 0.650);

  pose.pedalR = vec3(-0.120 + CRANK_R * pose.crankSin, 0.380 + CRANK_R * pose.crankCos, 0.145);
  pose.pedalL = vec3(-0.120 - CRANK_R * pose.crankSin, 0.380 - CRANK_R * pose.crankCos, -0.145);

  pose.ankleR = pose.pedalR + vec3(-0.018, 0.042, 0.0);
  pose.ankleL = pose.pedalL + vec3(-0.018, 0.042, 0.0);

  pose.kneeR = solveKneeIK(vec3(-0.245, 1.115, 0.135), pose.ankleR, 1.0);
  pose.kneeL = solveKneeIK(vec3(-0.245, 1.115, -0.135), pose.ankleL, -1.0);
  return pose;
}

/** 构造单个精密旋转车轮（外胎 R=0.440 精切 y=0、镀铬圈、花鼓、12 极坐标辐条与黄铜气门嘴标尺） */
vec2 mapWheel(vec3 p, vec3 center, PelicanPose pose) {
  vec3 q = p - center;
  // 顺时针前滚对应的逆向局部旋转，保证底缘线速度精确匹配地面 v = ω * R
  vec2 qRot = vec2(
    q.x * pose.wheelCos - q.y * pose.wheelSin,
    q.x * pose.wheelSin + q.y * pose.wheelCos
  );

  // 哑光黑橡胶外胎（0.388 + 0.052 = 0.440 精确切地，克制微胎纹杜绝受光侧碎片感）
  float dTire = sdTorusXY(q, vec2(0.388, 0.052));
  if (dTire < 0.025) {
    float ang = (dot(qRot, qRot) > 1e-12) ? atan(qRot.y, qRot.x) : 0.0;
    dTire += sin(ang * 32.0) * 0.00032;
  }
  vec2 res = vec2(dTire, MAT_RUBBER);

  // 抛光镀铬银圈 + 中心花鼓 + 极坐标重复 12 根双法兰 V 型细金属辐条
  float dRim = sdTorusXY(q, vec2(0.340, 0.019));
  float dHub = sdCapsule(q, vec3(0.0, 0.0, -0.052), vec3(0.0, 0.0, 0.052), 0.036);
  float dFlange = sdTorusXY(vec3(q.xy, abs(q.z) - 0.026), vec2(0.036, 0.008));

  vec2 qp = opPolarRepeat(qRot, 12.0);
  float dSpoke = sdCapsule(
    vec3(qp, abs(q.z)),
    vec3(0.036, 0.0, 0.026),
    vec3(0.336, 0.0, 0.0),
    0.0068
  );
  float dMetal = min(min(dRim, dHub), min(dFlange, dSpoke));
  res = opU(res, vec2(dMetal, MAT_CHROME));

  // 黄铜复古气门嘴标尺（随车轮真实旋转，正侧双帧肉眼直观验证零打滑）
  float dValve = sdCapsule(vec3(qRot, q.z), vec3(0.322, 0.0, 0.0), vec3(0.282, 0.0, 0.0), 0.011);
  res = opU(res, vec2(dValve, MAT_BRASS));
  return res;
}

/** 构造清晰三趾橘色脚蹼（加深趾间凹口使微距清晰可读，底面恒与水平踏板顶面 P_ped.y + 0.019 精确相切） */
float mapWebbedFoot(vec3 p, vec3 pedalCenter) {
  vec3 f = p - (pedalCenter + vec3(0.012, 0.031, 0.0));
  // 脚跟连踝垫 + 三根清晰张开的趾骨（加深趾间凹槽，smin=0.0045 保留分明三趾剪影）
  float toeMid = sdTaperCap(f, vec3(-0.030, 0.0, 0.0), vec3(0.068, 0.0, 0.0), 0.0115, 0.0105);
  float toeOut = sdTaperCap(f, vec3(-0.024, 0.0, 0.008), vec3(0.056, 0.0, 0.044), 0.0105, 0.0095);
  float toeIn = sdTaperCap(f, vec3(-0.024, 0.0, -0.008), vec3(0.056, 0.0, -0.044), 0.0105, 0.0095);
  float toes = smin(toeMid, min(toeOut, toeIn), 0.0045);
  // 薄蹼膜略低于趾背，清晰显露三根趾骨立体棱线
  float webPlate = sdBox(f - vec3(0.014, -0.005, 0.0), vec3(0.030, 0.004, 0.024)) - 0.002;
  float foot = smin(toes, webPlate, 0.004);
  return max(foot, -f.y - 0.012);
}

/** 精确欧氏弧形挡泥板 SDF（杜绝外围 max() 方形等高线折角伪影） */
float sdFenderArc(vec3 q, float rMaj, float halfW, float thick, float yCut) {
  float radial = abs(length(q.xy) - rMaj) - thick;
  float side = abs(q.z) - halfW;
  float clip = yCut - q.y;
  vec3 v = vec3(radial, side, clip);
  return length(max(v, 0.0)) + min(max(v.x, max(v.y, v.z)), 0.0);
}

/** 独立弹性大喉囊 SDF（供雕塑场与次表面透光 SSS 厚度采样共享，避免 SSS 内联整座雕塑） */
float mapPouchOnly(vec3 p, PelicanPose pose) {
  float bob = pose.bob;
  vec3 qPouch = p - vec3(0.285, 1.635 + bob + pose.pouchSag, 0.0);
  qPouch.xy = opRot2D(-0.14) * qPouch.xy;
  float dPouchBelly = sdEllipsoid(qPouch, vec3(0.195, 0.106, 0.082));
  float dPouchFront = sdTaperCap(
    p,
    vec3(0.275, 1.672 + bob + pose.pouchSag * 0.7, 0.0),
    vec3(0.495, 1.716 + bob, 0.0),
    0.068,
    0.014
  );
  float dPouchBack = sdTaperCap(
    p,
    vec3(0.125, 1.720 + bob, 0.0),
    vec3(0.245, 1.640 + bob + pose.pouchSag, 0.0),
    0.064,
    0.072
  );
  return smin(dPouchBelly, min(dPouchFront, dPouchBack), 0.038);
}

/** 完整车鸟雕塑距离场：返回 vec2(dist, matId) */
vec2 mapSculpture(vec3 p, PelicanPose pose) {
  vec2 res = vec2(1e5, -1.0);
  vec3 ps = vec3(p.x, p.y, abs(p.z));

  // ==================== 1. 精密自行车（全硬并集 min，锐利机械棱边 + 单次最近车轮对称求值） ====================
  vec3 nearAxle = (p.x < 0.0) ? REAR_AXLE : FRONT_AXLE;
  if (length(p - nearAxle) - 0.50 < res.x) {
    res = opU(res, mapWheel(p, nearAxle, pose));
  }

  // 湖水绿烤漆 5 管钻石车架（所有管端严格共享轮轴、中轴与头管节点）
  float dTop = sdCapsule(p, SEAT_TOP, HEAD_UPPER, 0.021);
  float dDown = sdCapsule(p, BB_NODE, FORK_CROWN, 0.023);
  float dSeatTube = sdCapsule(p, BB_NODE, SEAT_TOP, 0.022);
  float dHeadTube = sdCapsule(p, HEAD_TOP, FORK_CROWN, 0.026);
  float dBBShell = sdCapsule(p, vec3(-0.120, 0.380, -0.048), vec3(-0.120, 0.380, 0.048), 0.034);

  // 对称双侧后下叉、后上叉与前叉（外扩至 z=0.068 严防穿胎）
  float dChainStay = sdCapsule(ps, vec3(-0.120, 0.380, 0.036), vec3(-0.680, 0.440, 0.068), 0.0145);
  float dSeatStay = sdCapsule(ps, vec3(-0.310, 0.900, 0.022), vec3(-0.680, 0.440, 0.068), 0.0135);
  float dForkShoulder = sdCapsule(ps, FORK_CROWN, vec3(0.477, 0.900, 0.068), 0.0165);
  float dForkBlade = sdCapsule(ps, vec3(0.477, 0.900, 0.068), vec3(0.680, 0.440, 0.068), 0.0155);

  // 复古弧形挡泥板（精确欧氏距离，等高线视图下零方形锯齿折角）
  float dFendR = sdFenderArc(p - REAR_AXLE, 0.468, 0.056, 0.008, 0.145);
  float dFendF = sdFenderArc(p - FRONT_AXLE, 0.468, 0.056, 0.008, 0.175);

  float dFrame = min(
    min(min(dTop, dDown), min(dSeatTube, dHeadTube)),
    min(min(dBBShell, min(dChainStay, dSeatStay)), min(min(dForkShoulder, dForkBlade), min(dFendR, dFendF)))
  );
  res = opU(res, vec2(dFrame, MAT_FRAME));

  // 镀铬座管、把立、弯曲巡航车把、牙盘五爪、180° 曲柄与踏板轴
  float dSeatPost = sdCapsule(p, SEAT_TOP, vec3(-0.354, 1.020, 0.0), 0.015);
  float dStemV = sdCapsule(p, HEAD_TOP, vec3(0.376, 1.132, 0.0), 0.0155);
  float dStemH = sdCapsule(p, vec3(0.376, 1.132, 0.0), vec3(0.415, 1.148, 0.0), 0.0155);
  float dBarA = sdCapsule(ps, vec3(0.415, 1.148, 0.0), vec3(0.395, 1.176, 0.165), 0.0135);
  float dBarB = sdCapsule(ps, vec3(0.395, 1.176, 0.165), vec3(0.310, 1.170, 0.245), 0.0135);

  // 随曲柄真实旋转的中轴镂空五爪牙盘（z = +0.068）与后轮小飞轮
  vec3 qBB = p - vec3(-0.120, 0.380, 0.068);
  vec2 qCrankRot = vec2(
    qBB.x * pose.crankCos - qBB.y * pose.crankSin,
    qBB.x * pose.crankSin + qBB.y * pose.crankCos
  );
  float dRing = sdTorusXY(qBB, vec2(0.092, 0.010));
  vec2 qpSpider = opPolarRepeat(qCrankRot, 5.0);
  float dSpider = sdCapsule(vec3(qpSpider, qBB.z), vec3(0.018, 0.0, 0.0), vec3(0.090, 0.0, 0.0), 0.0085);
  float dRearCog = sdTorusXY(p - vec3(-0.680, 0.440, 0.068), vec2(0.044, 0.009));

  // 180° 错相左右曲柄臂与踏板轴
  vec3 crankEndR = vec3(pose.pedalR.x, pose.pedalR.y, 0.092);
  vec3 crankEndL = vec3(pose.pedalL.x, pose.pedalL.y, -0.092);
  float dCrankR = sdCapsule(p, vec3(-0.120, 0.380, 0.092), crankEndR, 0.0135);
  float dCrankL = sdCapsule(p, vec3(-0.120, 0.380, -0.092), crankEndL, 0.0135);
  float dSpindleR = sdCapsule(p, crankEndR, pose.pedalR, 0.009);
  float dSpindleL = sdCapsule(p, crankEndL, pose.pedalL, 0.009);

  float dBikeChrome = min(
    min(min(dSeatPost, dStemV), min(dStemH, min(dBarA, dBarB))),
    min(min(min(dRing, dSpider), dRearCog), min(min(dCrankR, dCrankL), min(dSpindleR, dSpindleL)))
  );
  res = opU(res, vec2(dBikeChrome, MAT_CHROME));

  // 复古黄铜车铃（右车把）+ 复古炮弹车灯罩（前叉上方）
  float dBell = sdSphere(p - vec3(0.378, 1.202, 0.172), 0.025);
  float dLamp = sdTaperCap(p, vec3(0.498, 0.962, 0.0), vec3(0.578, 0.955, 0.0), 0.022, 0.036);
  res = opU(res, vec2(dBell, MAT_BRASS));
  res = opU(res, vec2(dLamp, MAT_CHROME));

  // 橡胶握把 + 始终保持世界水平的左右踏板 + 闭合金属黑链条
  float dGrips = sdCapsule(ps, vec3(0.310, 1.170, 0.245), vec3(0.205, 1.160, 0.275), 0.0215);
  float dPedR = sdBox(p - pose.pedalR, vec3(0.056, 0.014, 0.038)) - 0.005;
  float dPedL = sdBox(p - pose.pedalL, vec3(0.056, 0.014, 0.038)) - 0.005;
  float dChainTop = sdCapsule(p, vec3(-0.120, 0.472, 0.068), vec3(-0.680, 0.484, 0.068), 0.0075);
  float dChainBot = sdCapsule(p, vec3(-0.120, 0.288, 0.068), vec3(-0.680, 0.396, 0.068), 0.0075);
  float dBikeRubber = min(min(dGrips, min(dPedR, dPedL)), min(dChainTop, dChainBot));
  res = opU(res, vec2(dBikeRubber, MAT_RUBBER));

  // 棕褐皮革复古车座（流线圆润坐垫，硬并集分离羽体）
  vec3 qSad = p - vec3(-0.345, 1.046, 0.0);
  float dSaddle = sdRoundedCone(p, vec3(-0.428, 1.050, 0.0), vec3(-0.248, 1.042, 0.0), 0.066, 0.024);
  dSaddle = max(dSaddle, abs(qSad.y) - 0.032);
  res = opU(res, vec2(dSaddle, MAT_LEATHER));

  // ==================== 2. 卡通鹈鹕雕塑（有机克制 smin <= 0.055 + 子包围球剪枝） ====================
  float bob = pose.bob;
  if (length(p - vec3(-0.08, 1.48, 0.0)) - 0.86 < res.x) {
    // 饱满梨形羽躯（仰角 +22° 稳坐鞍座）+ 挺括胸羽 + 翘尾羽
    vec3 qTorso = p - vec3(-0.305, 1.258, 0.0);
    qTorso.xy = opRot2D(-0.38) * qTorso.xy;
    float dTorso = sdEllipsoid(qTorso, vec3(0.268, 0.208, 0.188));
    float dChest = sdSphere(p - vec3(-0.165, 1.320, 0.0), 0.142);
    float dTailMain = sdTaperCap(p, vec3(-0.505, 1.242, 0.0), vec3(-0.715, 1.342, 0.0), 0.092, 0.020);
    float dTailUpper = sdTaperCap(p, vec3(-0.525, 1.285, 0.0), vec3(-0.690, 1.390, 0.0), 0.056, 0.015);
    float dBody = smin(dTorso, dChest, 0.052);
    dBody = smin(dBody, min(dTailMain, dTailUpper), 0.055);

    // S 形优雅双段脖颈 + 圆润头颅 + 两撮俏皮羽冠
    vec3 n0 = vec3(-0.130, 1.385, 0.0);
    vec3 n1 = vec3(-0.082, 1.568 + 0.5 * bob, 0.0);
    vec3 n2 = vec3(0.018, 1.748 + bob, 0.0);
    float dNeckA = sdTaperCap(p, n0, n1, 0.095, 0.068);
    float dNeckB = sdTaperCap(p, n1, n2, 0.068, 0.062);
    float dHead = sdSphere(p - vec3(0.038, 1.792 + bob, 0.0), 0.118);
    float dCrestA = sdTaperCap(p, vec3(-0.032, 1.862 + bob, 0.0), vec3(-0.148, 1.908 + bob, 0.0), 0.034, 0.010);
    float dCrestB = sdTaperCap(p, vec3(-0.048, 1.828 + bob, 0.0), vec3(-0.138, 1.856 + bob, 0.0), 0.026, 0.008);

    float dPelican = smin(dBody, smin(dNeckA, dNeckB, 0.045), 0.050);
    dPelican = smin(dPelican, dHead, 0.048);
    dPelican = smin(dPelican, min(dCrestA, dCrestB), 0.022);

    // 扶把双翼（加大肩部融合 k=0.062 消除硬折痕，翼掌严丝合缝紧搭橡胶把套，腕端缀炭灰初级飞羽）
    vec3 sh = vec3(-0.212, 1.338, 0.155);
    vec3 el = vec3(0.028, 1.225 + 0.3 * bob, 0.295);
    float dWingUp = sdTaperCap(ps, sh, el, 0.076, 0.046);
    float dWingLo = sdTaperCap(ps, el, GRIP_MID, 0.046, 0.028);
    float dWing = smin(dWingUp, dWingLo, 0.034);
    dPelican = smin(dPelican, dWing, 0.062);

    // 髋部羽绒球窝 + 大腿根部白色羽毛包裹袖口，令橘腿自然从白羽中伸出不显机械
    vec3 hipR = vec3(-0.245, 1.115, 0.135);
    vec3 hipL = vec3(-0.245, 1.115, -0.135);
    float dHipCuffR = sdTaperCap(p, hipR + vec3(0.0, 0.03, 0.0), mix(hipR, pose.kneeR, 0.22), 0.068, 0.042);
    float dHipCuffL = sdTaperCap(p, hipL + vec3(0.0, 0.03, 0.0), mix(hipL, pose.kneeL, 0.22), 0.068, 0.042);
    dPelican = smin(dPelican, min(dHipCuffR, dHipCuffL), 0.035);

    // 立体白色眼眶眼白（微微鼓出头侧，位置略后移确保 3/4 视角远侧眼不从喙根透出）
    float dSclera = sdSphere(ps - vec3(0.078, 1.824 + bob, 0.088), 0.033);
    dPelican = smin(dPelican, dSclera, 0.008);

    res = opU(res, vec2(dPelican, MAT_FEATHER));

    // 初级飞羽典雅炭灰羽尖（呼应黑色橡胶车把，丰富纯白躯体层次）
    float dWingTip = sdTaperCap(ps, mix(el, GRIP_MID, 0.56), GRIP_MID + vec3(-0.018, 0.0, 0.006), 0.038, 0.027);
    res = opU(res, vec2(dWingTip, MAT_WING_TIP));

    // 立体高光漆黑双眸（紧嵌头侧，3/4 视角下被额头完美遮挡不透远侧黑点）
    float dEye = sdSphere(ps - vec3(0.095, 1.827 + bob, 0.101), 0.021);
    res = opU(res, vec2(dEye, MAT_EYE));

    // 标志性暖橘长上喙 + 喙尖小钩 + 顺滑衔接下颌缘（抬高下颌根部消除暗褐楔形空洞）
    vec3 beakRoot = vec3(0.116, 1.802 + bob, 0.0);
    vec3 beakTip = vec3(0.548, 1.744 + bob, 0.0);
    float dUpperBeak = sdRoundedCone(p, beakRoot, beakTip, 0.052, 0.017);
    float dBeakHook = sdTaperCap(p, beakTip, vec3(0.564, 1.712 + bob, 0.0), 0.016, 0.007);
    float dLowerRim = sdTaperCap(p, vec3(0.112, 1.778 + bob, 0.0), vec3(0.522, 1.728 + bob, 0.0), 0.044, 0.013);
    float dBeak = smin(smin(dUpperBeak, dBeakHook, 0.010), dLowerRim, 0.012);
    res = opU(res, vec2(dBeak, MAT_BEAK));

    // 垂坠饱满弹性大喉囊（次表面透光 SSS 专属材质 ID，随踩踏弹性微颤）
    float dPouch = mapPouchOnly(p, pose);
    res = opU(res, vec2(dPouch, MAT_POUCH_SSS));
  }

  // GLSL 解析 2-Bone IK 左右双腿（独立哑光暖橘材质消除杂散蓝白反光，膝盖平滑圆润）
  if (length(p - vec3(-0.14, 0.68, 0.0)) - 0.68 < res.x) {
    vec3 hipR = vec3(-0.245, 1.115, 0.135);
    vec3 hipL = vec3(-0.245, 1.115, -0.135);

    float dLegR = smin(
      sdTaperCap(p, hipR, pose.kneeR, 0.033, 0.024),
      sdTaperCap(p, pose.kneeR, pose.ankleR, 0.024, 0.0185),
      0.018
    );
    dLegR = smin(dLegR, mapWebbedFoot(p, pose.pedalR), 0.009);

    float dLegL = smin(
      sdTaperCap(p, hipL, pose.kneeL, 0.033, 0.024),
      sdTaperCap(p, pose.kneeL, pose.ankleL, 0.024, 0.0185),
      0.018
    );
    dLegL = smin(dLegL, mapWebbedFoot(p, pose.pedalL), 0.009);

    res = opU(res, vec2(min(dLegR, dLegL), MAT_LEG));
  }

  return res;
}
`;
