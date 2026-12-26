/**
 * L0 数学与渲染通用工具层
 * 职责边界：提供固定子步常量、确定性伪随机数、闭式临界阻尼弹簧、比例导引辅助、
 * 保 Alpha 加色混合配置与无堆分配向量工具；不依赖业务层或 DOM。
 */
import * as THREE from 'three';

export const FIXED_DT = 1 / 120;
export const MAX_FRAME_DT = 0.033;

/** 线性插值 */
export function lerp(a, b, t) {
  return a + (b - a) * t;
}

/** 区间钳位 */
export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/** 平滑 Hermite 插值 */
export function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / Math.max(1e-6, e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** 帧率无关指数趋近（兼容 60Hz–240Hz） */
export function expDamp(current, target, rate, dt) {
  return target + (current - target) * Math.exp(-rate * dt);
}

/** 角度归一化至 [-PI, PI] */
export function wrapAngle(rad) {
  let a = (rad + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}

/** 闭式临界阻尼弹簧步进（阻尼比 ζ=1.0，零超调零震荡，结果写入 out） */
export function stepCriticalDamp(x, v, target, omega, dt, out) {
  const d = x - target;
  const e = Math.exp(-omega * dt);
  const c = v + omega * d;
  out.x = target + (d + c * dt) * e;
  out.v = (v - c * omega * dt) * e;
  return out;
}

/** 五次平滑步进曲线（桶滚起止零加速度冲击） */
export function quinticSmooth(u) {
  const t = clamp(u, 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** 确定性 Mulberry32 伪随机数生成器 */
export function createRng(seed = 20261227) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 强制保 Alpha 通道安全加色混合（防止加色粒子与喷焰冲毁主画布 Alpha=1.0 导致截图破洞）
 */
export function configureAdditiveAlphaSafe(material) {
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

// 模块内复用临时向量（比例导引热路径零堆分配）
const _r = new THREE.Vector3();
const _vRel = new THREE.Vector3();
const _omega = new THREE.Vector3();
const _vHat = new THREE.Vector3();
const _rHat = new THREE.Vector3();

/**
 * 三维比例导引律（Proportional Navigation），将法向导引加速度写入 outAccel
 */
export function computeProportionalNavAccel(
  mPos,
  mVel,
  tPos,
  tVel,
  navGain,
  chaseGain,
  outAccel,
) {
  _r.subVectors(tPos, mPos);
  const distSq = _r.lengthSq();
  if (distSq < 1e-4) {
    outAccel.set(0, 0, 0);
    return outAccel;
  }
  const speed = Math.max(1e-3, mVel.length());
  _vHat.copy(mVel).divideScalar(speed);
  _rHat.copy(_r).divideScalar(Math.sqrt(distSq));
  _vRel.subVectors(tVel, mVel);
  _omega.crossVectors(_r, _vRel).divideScalar(distSq + 1e-3);
  outAccel.crossVectors(_omega, _vHat).multiplyScalar(navGain * speed);
  outAccel.addScaledVector(_rHat, chaseGain);
  outAccel.addScaledVector(_vHat, -chaseGain);
  return outAccel;
}

/** 点到有限线段最近点与平方距离（结果写入 outClosest，返回 distSq） */
export function closestPointOnSegment(px, py, pz, ax, ay, az, bx, by, bz, outClosest) {
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const lenSq = abx * abx + aby * aby + abz * abz;
  let t = 0;
  if (lenSq > 1e-6) {
    t = clamp(((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / lenSq, 0, 1);
  }
  const cx = ax + abx * t;
  const cy = ay + aby * t;
  const cz = az + abz * t;
  outClosest.set(cx, cy, cz);
  const dx = px - cx;
  const dy = py - cy;
  const dz = pz - cz;
  return dx * dx + dy * dy + dz * dz;
}
