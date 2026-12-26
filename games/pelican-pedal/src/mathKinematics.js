/**
 * L0 纯数学与运动学内核：硬尺寸锚点、2-Bone 余弦定理解析 IK、左倾 9° 撑地世界坐标逆映射、
 * 负行列式安全镜像翻绕序与保 Alpha 加色混合工具。
 */
import * as THREE from 'three';

/** 核心硬尺寸锚点（严守单车几何与腿长比例不穿模契约） */
export const BIKE_DIMS = Object.freeze({
  WHEEL_RADIUS: 0.42,
  TIRE_TUBE_R: 0.042,
  TIRE_TORUS_R: 0.378, // 0.378 + 0.042 = 0.420 精确切地 y = 0.000
  WHEELBASE: 1.38,
  FRONT_Z: -0.69,
  REAR_Z: 0.69,
  BB_Y: 0.31,
  BB_Z: 0.08,
  CRANK_R: 0.17,
  PEDAL_X: 0.135,
  PEDAL_TOP: 0.014,
  GEAR_RATIO: 2.15,
  LEG_UPPER: 0.336, // 大腿占比 48%（总腿长 0.700）
  LEG_LOWER: 0.364, // 小腿占比 52%
  WING_UPPER: 0.27,
  WING_LOWER: 0.31,
  SOLE_OFFSET: 0.028, // 脚蹼踝心到底面厚度
  BOARD_Y: 0.0,
  SEA_Y: -1.15,
  STOP_LEAN_RAD: THREE.MathUtils.degToRad(9.0), // 右手系绕 +Z 正角为向左（-X 海侧）倾斜 9°
});

export const FIXED_DT = 1 / 120;

/** 数值钳位 */
export function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

/** 线性插值 */
export function lerp(a, b, t) {
  return a + (b - a) * t;
}

/** 与帧率无关的指数平滑阻尼系数 */
export function expDamp(lambda, dt) {
  return 1 - Math.exp(-lambda * dt);
}

/** 恒定速率向目标逼近 */
export function moveTowards(cur, target, maxDelta) {
  if (cur < target) return Math.min(target, cur + maxDelta);
  if (cur > target) return Math.max(target, cur - maxDelta);
  return target;
}

/** C2 五次平滑步进曲线（首尾速度与加速度皆为零，杜绝停驻起步跳变） */
export function smootherstep01(t) {
  const x = clamp(t, 0, 1);
  return x * x * x * (x * (x * 6 - 15) + 10);
}

/** 恒正取模（用于无尽海岸 InstancedMesh 循环滚动） */
export function posMod(a, m) {
  return ((a % m) + m) % m;
}

/**
 * 配置保 Alpha 加色混合材质：仅叠加 RGB 辉光、绝不改写 sceneRT Alpha 通道，防止透明天空被挖洞或黑边。
 */
export function configureAdditiveAlphaSafe(mat) {
  mat.transparent = true;
  mat.depthWrite = false;
  mat.blending = THREE.CustomBlending;
  mat.blendEquation = THREE.AddEquation;
  mat.blendSrc = THREE.OneFactor;
  mat.blendDst = THREE.OneFactor;
  mat.blendEquationAlpha = THREE.AddEquation;
  mat.blendSrcAlpha = THREE.ZeroFactor;
  mat.blendDstAlpha = THREE.OneFactor;
  return mat;
}

/**
 * 负行列式安全 X 轴镜像几何体：翻转顶点与法线 X 分量并交换三角绕序 (i0, i2, i1)，
 * 彻底杜绝直接 scale.x = -1 引起的背面剔除或法线反转黑面。
 */
export function mirrorGeometryX(srcGeo) {
  const geo = srcGeo.clone();
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    pos.setX(i, -pos.getX(i));
  }
  pos.needsUpdate = true;

  if (geo.attributes.normal) {
    const nrm = geo.attributes.normal;
    for (let i = 0; i < nrm.count; i++) {
      nrm.setX(i, -nrm.getX(i));
    }
    nrm.needsUpdate = true;
  }

  if (geo.index) {
    const idx = geo.index.array;
    for (let i = 0; i < idx.length; i += 3) {
      const tmp = idx[i + 1];
      idx[i + 1] = idx[i + 2];
      idx[i + 2] = tmp;
    }
    geo.index.needsUpdate = true;
  } else {
    // 非索引几何体逐三角形互换顶点 1 与 2 的全部属性
    const attrs = Object.values(geo.attributes);
    for (let i = 0; i < pos.count; i += 3) {
      for (const a of attrs) {
        const sz = a.itemSize;
        for (let k = 0; k < sz; k++) {
          const i1 = (i + 1) * sz + k;
          const i2 = (i + 2) * sz + k;
          const t = a.array[i1];
          a.array[i1] = a.array[i2];
          a.array[i2] = t;
        }
        a.needsUpdate = true;
      }
    }
  }
  return geo;
}

/**
 * 创建两端端点之间的精准焊接管材几何（端点严丝合缝，供钻石车架焊接使用）
 */
export function createTubeBetween(pA, pB, rA, rB = rA, radialSegs = 14) {
  const dir = new THREE.Vector3().subVectors(pB, pA);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(rB, rA, len, radialSegs, 1, false);
  const mid = new THREE.Vector3().addVectors(pA, pB).multiplyScalar(0.5);
  const quat = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    dir.normalize(),
  );
  const mat = new THREE.Matrix4().compose(mid, quat, new THREE.Vector3(1, 1, 1));
  geo.applyMatrix4(mat);
  return geo;
}

// 2-Bone IK 预分配临时向量（热循环零 GC）
const _ikDir = new THREE.Vector3();
const _ikU = new THREE.Vector3();
const _ikBend = new THREE.Vector3();
const _ikFallback = new THREE.Vector3();

/**
 * 余弦定理 2-Bone 解析逆运动学求解器（腿部与双翼共用，零分配、防 NaN、防膝盖反折）
 * @param {THREE.Vector3} origin 髋/肩关节局部坐标 H
 * @param {THREE.Vector3} target 踝/腕目标局部坐标 T
 * @param {number} len1 上段骨长 L1（大腿 / 上翼）
 * @param {number} len2 下段骨长 L2（小腿 / 前翼）
 * @param {THREE.Vector3} poleDir 弯曲极向量（腿膝向前偏外，翅肘向外偏下）
 * @param {THREE.Vector3} outJoint 输出中关节精确三维坐标 K
 * @param {THREE.Vector3} outEnd 输出实际末端坐标 A（安全距离钳位后）
 */
export function solveTwoBoneIK(origin, target, len1, len2, poleDir, outJoint, outEnd) {
  _ikDir.subVectors(target, origin);
  const rawDist = _ikDir.length();
  const minDist = Math.abs(len1 - len2) + 0.002;
  const maxDist = (len1 + len2) * 0.9992;
  const d = clamp(rawDist, minDist, maxDist);

  if (rawDist > 1e-6) {
    _ikU.copy(_ikDir).divideScalar(rawDist);
  } else {
    _ikU.set(0, -1, 0);
  }

  // 余弦定理求夹角 α 并严格钳位防浮点越界触发 NaN
  const cosAlpha = clamp((len1 * len1 + d * d - len2 * len2) / (2 * len1 * d), -0.999, 0.999);
  const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));

  // Gram-Schmidt 正交化弯曲轴，共线退化时自动回退辅助轴
  const dot = poleDir.dot(_ikU);
  _ikBend.copy(poleDir).addScaledVector(_ikU, -dot);
  if (_ikBend.lengthSq() < 1e-6) {
    _ikFallback.set(0, 0, -1);
    if (Math.abs(_ikU.z) > 0.9) _ikFallback.set(1, 0, 0);
    _ikBend.crossVectors(_ikU, _ikFallback);
  }
  _ikBend.normalize();

  outJoint
    .copy(origin)
    .addScaledVector(_ikU, len1 * cosAlpha)
    .addScaledVector(_ikBend, len1 * sinAlpha);

  outEnd.copy(origin).addScaledVector(_ikU, d);
}

// 无扭转骨骼正交基预分配缓存
const _boneY = new THREE.Vector3();
const _boneX = new THREE.Vector3();
const _boneZ = new THREE.Vector3();
const _boneMat = new THREE.Matrix4();

/**
 * 将本地主轴沿 +Y 的分段网格（origin 在底部 y=0，顶在 y=len）以无扭转正交基对齐至 [pStart → pEnd]
 */
export function alignLimbSegment(mesh, pStart, pEnd, bendHint) {
  _boneY.subVectors(pEnd, pStart);
  const len = _boneY.length();
  if (len < 1e-5) return;
  _boneY.divideScalar(len);

  _boneX.crossVectors(_boneY, bendHint);
  if (_boneX.lengthSq() < 1e-6) {
    _boneX.set(1, 0, 0);
  } else {
    _boneX.normalize();
  }
  _boneZ.crossVectors(_boneX, _boneY).normalize();

  _boneMat.makeBasis(_boneX, _boneY, _boneZ);
  mesh.position.copy(pStart);
  mesh.quaternion.setFromRotationMatrix(_boneMat);
}

/**
 * 红绿灯左倾撑地逆变换公式：将相对接地点 (laneX, BOARD_Y, 0) 的世界撑地脚踝偏移 Δp
 * 解析逆旋转回 bikeTiltGroup 局部坐标，保证脚掌底面与水平木栈道 y = BOARD_Y 严丝合缝零穿板零悬空。
 */
export function worldOffsetToBikeLocal(dx, dy, dz, yawY, rollZ, outVec) {
  const cy = Math.cos(yawY);
  const sy = Math.sin(yawY);
  // 绕 Y 逆旋转 (-yawY)
  const x1 = dx * cy - dz * sy;
  const y1 = dy;
  const z1 = dx * sy + dz * cy;
  // 绕 Z 逆旋转 (-rollZ)
  const cr = Math.cos(rollZ);
  const sr = Math.sin(rollZ);
  outVec.set(x1 * cr + y1 * sr, -x1 * sr + y1 * cr, z1);
  return outVec;
}

/**
 * 根据右曲柄角 θR（弧度，θR=0 位于正上方 12 点钟，θR=π/3 位于 2 点钟发力位）计算左右踏板中心在单车局部空间坐标
 */
export function computePedalPositions(thetaR, outRight, outLeft) {
  const r = BIKE_DIMS.CRANK_R;
  const dy = r * Math.cos(thetaR);
  const dz = -r * Math.sin(thetaR);
  outRight.set(BIKE_DIMS.PEDAL_X, BIKE_DIMS.BB_Y + dy, BIKE_DIMS.BB_Z + dz);
  outLeft.set(-BIKE_DIMS.PEDAL_X, BIKE_DIMS.BB_Y - dy, BIKE_DIMS.BB_Z - dz);
}
