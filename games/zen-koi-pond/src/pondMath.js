/**
 * L0 几何与数学真相源（仅依赖 three）
 * 职责边界：独占 12×9 有机池界 SDF、河床水深场 D(x,z)、岸畔叠石碰撞包络、确定性 PRNG 与 Alpha 保护混合助手。
 */
import * as THREE from 'three';

/** 波动方程与锦鲤/竹筒物理统一固定步长（120Hz，消除高刷屏偏差） */
export const FIXED_DT = 1 / 120;

/** 池塘与波动场硬尺寸锚点（平面 12×9，中央深 1.60，岸边缓升至 0.25） */
export const POND_BOUNDS = Object.freeze({
  halfW: 6.0,
  halfD: 4.5,
  gridW: 12.8,
  gridD: 9.6,
  maxDepth: 1.6,
  rimDepth: 0.25,
});

/** 沿岸错落分布的青苔叠石碰撞包络（严格留出中央约 68% 开阔水域留白） */
export const ROCK_COLLIDERS = Object.freeze([
  // 西北角：雪见石灯笼依托主石群
  Object.freeze({ x: -4.45, z: -2.75, r: 1.05 }),
  Object.freeze({ x: -3.45, z: -3.35, r: 0.72 }),
  Object.freeze({ x: -5.25, z: -1.75, r: 0.68 }),
  // 西南角：鹿威し竹筒石台
  Object.freeze({ x: -4.85, z: 2.15, r: 0.96 }),
  Object.freeze({ x: -3.95, z: 3.05, r: 0.66 }),
  // 北岸点景矮青石
  Object.freeze({ x: 1.25, z: -3.95, r: 0.65 }),
  // 东岸与东南角叠石
  Object.freeze({ x: 4.95, z: -1.85, r: 0.78 }),
  Object.freeze({ x: 5.15, z: 0.65, r: 0.72 }),
  Object.freeze({ x: 3.75, z: 3.45, r: 0.74 }),
  // 南岸浅石
  Object.freeze({ x: -0.75, z: 4.15, r: 0.58 }),
]);

/** 庭院核心地标平面锚点（与池心 68% 留白象限严格一致，樱枝落于东岸中段彻底避开右上角 HUD） */
export const GARDEN_ANCHORS = Object.freeze({
  lanternPos: Object.freeze({ x: -4.42, y: 0.34, z: -2.68 }),
  shishiBase: Object.freeze({ x: -4.55, y: 0.24, z: 2.02 }),
  shishiPourDrop: Object.freeze({ x: -3.28, z: 1.44 }),
  sakuraAnchor: Object.freeze({ x: 5.75, y: 1.46, z: -0.55 }),
});

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** 帧率无关指数阻尼权重（保证 60Hz 与 240Hz 手感与衰减完全一致） */
export function expDamp(lambda, dt) {
  return 1 - Math.exp(-lambda * dt);
}

/** 确定性 Mulberry32 伪随机数生成器，保证每次打开庭院构图与卵石排布一致 */
export function createRng(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 计算有机池塘在极角 θ 处的半径调制系数（柔和京都曲线岸形，无尖角）
 */
function shoreRadiusScale(theta) {
  return (
    1.0 +
    0.048 * Math.cos(2 * theta - 0.55) +
    0.036 * Math.sin(3 * theta + 0.42) +
    0.022 * Math.cos(4 * theta + 1.15) -
    0.018 * Math.sin(theta - 0.8)
  );
}

/**
 * 归一化有机池径 ρ(x, z)：< 1 位于池水内，= 1 为水岸线，> 1 位于岸外庭院
 */
export function pondRho(x, z) {
  const nx = x / POND_BOUNDS.halfW;
  const nz = z / POND_BOUNDS.halfD;
  const r = Math.hypot(nx, nz);
  if (r < 1e-6) return 0;
  const theta = Math.atan2(nz, nx);
  return r / shoreRadiusScale(theta);
}

/**
 * 近似距岸有向距离（> 0 表示池内离岸距离，< 0 表示岸外距离，单位 m）
 */
export function distToShore(x, z) {
  const rho = pondRho(x, z);
  const nx = x / POND_BOUNDS.halfW;
  const nz = z / POND_BOUNDS.halfD;
  const r = Math.hypot(nx, nz);
  const cosT = r > 1e-6 ? nx / r : 1;
  const sinT = r > 1e-6 ? nz / r : 0;
  const localSpan = Math.hypot(cosT * POND_BOUNDS.halfW, sinT * POND_BOUNDS.halfD);
  return (1.0 - rho) * localSpan;
}

/**
 * 零分配计算指向池心的单位法线（写入 outVec2.x / outVec2.y）
 */
export function pondInwardNormal(x, z, outVec2) {
  const eps = 0.08;
  const gx = (pondRho(x + eps, z) - pondRho(x - eps, z)) / (2 * eps);
  const gz = (pondRho(x, z + eps) - pondRho(x, z - eps)) / (2 * eps);
  const len = Math.hypot(gx, gz);
  if (len < 1e-6) {
    outVec2.x = 0;
    outVec2.y = 0;
    return outVec2;
  }
  outVec2.x = -gx / len;
  outVec2.y = -gz / len;
  return outVec2;
}

/**
 * 河床水深场 D(x, z)（水面位于 y = 0；池心深 1.60 缓升至近岸 0.25，岸外返回 0）
 */
export function bedDepth(x, z) {
  const rho = pondRho(x, z);
  if (rho >= 1.0) return 0;
  // 池心保持宽阔深水区，外缘 ρ ∈ [0.72, 1.0] 柔缓抬升成青石浅滩
  const basinProfile = Math.pow(clamp(1.0 - rho * rho, 0, 1), 0.72);
  const microUndulation =
    0.045 * Math.sin(x * 0.85 + 0.4) * Math.cos(z * 0.95 - 0.3) +
    0.025 * Math.cos(x * 1.6 - z * 1.4);
  const rawDepth = POND_BOUNDS.rimDepth + (POND_BOUNDS.maxDepth - POND_BOUNDS.rimDepth) * basinProfile + microUndulation * basinProfile;
  const edgeFade = smoothstep(1.0, 0.91, rho);
  return clamp(rawDepth * edgeFade, 0, POND_BOUNDS.maxDepth);
}

/**
 * 统一地表与河床高程 Y(x, z)：池内为负水深，池外渐升为湿润青石驳岸与枯山水砂庭
 */
export function terrainElevation(x, z) {
  const rho = pondRho(x, z);
  if (rho < 1.0) {
    return -bedDepth(x, z);
  }
  const rimRise = smoothstep(1.0, 1.24, rho) * 0.36;
  const outerGentle = smoothstep(1.22, 1.95, rho) * 0.16;
  const naturalRip = 0.028 * Math.sin(x * 0.65 - z * 0.45) * smoothstep(1.02, 1.35, rho);
  return rimRise + outerGentle + naturalRip;
}

/**
 * Alpha 通道保护不变式（R4.3）：透明背景与后期目标上的一切加色光效均禁止改写 Alpha 通道
 */
export function applySafeAdditiveBlending(material) {
  material.transparent = true;
  material.depthWrite = false;
  material.blending = THREE.CustomBlending;
  material.blendEquation = THREE.AddEquation;
  material.blendSrc = THREE.SrcAlphaFactor;
  material.blendDst = THREE.OneFactor;
  material.blendEquationAlpha = THREE.AddEquation;
  material.blendSrcAlpha = THREE.ZeroFactor;
  material.blendDstAlpha = THREE.OneFactor;
  return material;
}
