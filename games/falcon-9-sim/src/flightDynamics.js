/**
 * L2 纯 Float64 确定性火箭动力学、级间分离与制导核心（零 Three/DOM 依赖，可直接 Node 单元测试）
 * 职责边界：固定 1/120s 物理子步推进变质量火箭方程、指数大气阻力、重力转向、Max-Q 动压云锥、
 * MECO 推杆分离、二级 MVac 与双瓣整流罩分离；为 13.2.2 回收制导、检查点磁带跳段与手动微调提供统一状态体。
 */
import {
  FIXED_DT,
  MISSION_END_T,
  MISSION_START_T,
  ROCKET_DIMS,
  SITE_COORDS,
  STAGE_TIMELINE,
  clamp,
  getStageIndexForTime,
  lerp,
  smoothstep,
} from './f9Constants.js';

const G0 = 9.80665;
const RHO0 = 1.225;
const ATMO_SCALE_H = 7200.0;
const S2_ATTACH_OFFSET = ROCKET_DIMS.nozzleLength + ROCKET_DIMS.s1Length + ROCKET_DIMS.interstageLength;
const FAIRING_ATTACH_OFFSET = ROCKET_DIMS.s2Length;

// 猎鹰九号 Block 5 真实量纲物理常数（kg / N / s）
const MASS_DRY_S1 = 25600.0;
const MASS_PROP_S1 = 395700.0;
const MASS_DRY_S2_PAYLOAD = 19500.0;
const MASS_PROP_S2 = 108000.0;
const THRUST_S1_SL = 7607000.0;
const THRUST_S1_VAC = 8227000.0;
const THRUST_S2_VAC = 981000.0;
const ISP_S1_SL = 282.0;
const ISP_S1_VAC = 311.0;
const ISP_S2_VAC = 348.0;
const REF_AREA = Math.PI * ROCKET_DIMS.radius * ROCKET_DIMS.radius;

/** 由指向单位方向 (dx, dy, dz) 生成将局部 +Y 对齐该方向的四元数（写入数组 [qx,qy,qz,qw]） */
export function setQuatFromUpVector(dx, dy, dz, outQuat, rollRad = 0) {
  const len = Math.hypot(dx, dy, dz) || 1.0;
  const nx = dx / len;
  const ny = dy / len;
  const nz = dz / len;

  let qx = 0;
  let qy = 0;
  let qz = 0;
  let qw = 1;
  if (ny < -0.99995) {
    // 180° 倒置奇异点：绕 Z 轴翻正 π
    qx = 0;
    qy = 0;
    qz = 1;
    qw = 0;
  } else {
    // fromUnitVectors((0,1,0), n) = normalize(nz, 0, -nx, 1 + ny)
    qx = nz;
    qy = 0;
    qz = -nx;
    qw = 1.0 + ny;
    const ql = Math.hypot(qx, qy, qz, qw) || 1.0;
    qx /= ql;
    qy /= ql;
    qz /= ql;
    qw /= ql;
  }

  if (Math.abs(rollRad) > 1e-6) {
    const hr = rollRad * 0.5;
    const sr = Math.sin(hr);
    const cr = Math.cos(hr);
    // q = q * quatY(rollRad)
    const rx = qx * cr - qz * sr;
    const ry = qy * cr + qw * sr;
    const rz = qz * cr + qx * sr;
    const rw = qw * cr - qy * sr;
    outQuat[0] = rx;
    outQuat[1] = ry;
    outQuat[2] = rz;
    outQuat[3] = rw;
    return;
  }
  outQuat[0] = qx;
  outQuat[1] = qy;
  outQuat[2] = qz;
  outQuat[3] = qw;
}

/** 局部向量 (lx, ly, lz) 经四元数 q=[qx,qy,qz,qw] 旋转到世界空间 */
function rotateVecByQuat(lx, ly, lz, q, out) {
  const qx = q[0];
  const qy = q[1];
  const qz = q[2];
  const qw = q[3];
  const ix = qw * lx + qy * lz - qz * ly;
  const iy = qw * ly + qz * lx - qx * lz;
  const iz = qw * lz + qx * ly - qy * lx;
  const iw = -qx * lx - qy * ly - qz * lz;
  out[0] = ix * qw + iw * -qx + iy * -qz - iz * -qy;
  out[1] = iy * qw + iw * -qy + iz * -qx - ix * -qz;
  out[2] = iz * qw + iw * -qz + ix * -qy - iy * -qx;
}

/** 根据高度估算大气音速 m/s（地表 340m/s -> 平流层 295m/s） */
function speedOfSoundAtAltitude(altM) {
  const km = Math.max(0, altM * 0.001);
  if (km < 11.0) return 340.3 - km * 4.1;
  if (km < 25.0) return 295.1;
  return 295.1 + Math.min(35.0, (km - 25.0) * 1.1);
}

/** 分段平滑时间压缩率 κ(t)：离架段与末端着陆段为 1:1 真实秒，中段顺滑加速压缩全流程至 84s */
export function getTimeCompressionRate(missionTime, s1AltAgl) {
  if (missionTime < 0) return 1.0;
  if (missionTime < 6.0) {
    // 离架前 6 秒保持 1.0 -> 1.55 庄严沉重观感
    return lerp(1.0, 1.55, smoothstep(0.0, 6.0, missionTime));
  }
  if (missionTime < 34.0) {
    // 升空至 MECO 平滑增至 5.05 倍动力学刻度，使真实火箭方程在 T+32.5s 抵达 ~62 km
    return lerp(1.55, 5.05, smoothstep(6.0, 14.0, missionTime));
  }
  if (missionTime < 60.0) {
    // 分离与再入滑翔段
    return lerp(4.75, 2.9, smoothstep(48.0, 60.0, missionTime));
  }
  // 距甲板 650m 以下严格回归 1.0 真实秒速，保证 Hover-Slam 与手动微调真实手感
  if (s1AltAgl <= 650.0) return 1.0;
  return lerp(2.9, 1.0, smoothstep(3200.0, 650.0, s1AltAgl));
}

export function createFlightDynamics() {
  // 预分配跨模块共享只读快照（热循环零对象创建）
  const snap = {
    missionTime: MISSION_START_T,
    stageIndex: 0,
    stageId: STAGE_TIMELINE[0].id,
    separated: false,
    fairingSeparated: false,
    landed: false,
    landingFailed: false,

    s1Pos: { x: 0, y: SITE_COORDS.padDeckY, z: 0 },
    s1Vel: { x: 0, y: 0, z: 0 },
    s1Quat: [0, 0, 0, 1],
    s1Throttle: 0,
    s1ActiveEngines: 0,
    s1FuelPct: 1.0,
    s1AltitudeKm: 0,
    s1SpeedKmh: 0,
    s1GLoad: 1.0,
    s1PitchDeg: 90.0,
    qDynamicKpa: 0,
    mach: 0,
    atmoDensityRatio: 1.0,

    delugeMix: 0,
    strongbackAngleDeg: 0,
    vaporConeMix: 0,
    gridFinDeploy: 0,
    gridFinDeflectRad: { pitch: 0, yaw: 0 },
    legDeploy: 0,
    rcsMask: 0,
    reentrySootMix: 0,

    s2Pos: { x: 0, y: SITE_COORDS.padDeckY + S2_ATTACH_OFFSET, z: 0 },
    s2Vel: { x: 0, y: 0, z: 0 },
    s2Quat: [0, 0, 0, 1],
    s2Throttle: 0,
    s2NozzleHeat: 0,
    s2FuelPct: 1.0,
    s2AltitudeKm: (SITE_COORDS.padDeckY + S2_ATTACH_OFFSET) * 0.001,
    s2SpeedKmh: 0,

    fairingL: { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 },
    fairingR: { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 },

    landingResult: {
      offsetMeters: 0,
      touchdownSpeedMs: 0,
      fuelRemainingPct: 0,
      precisionScore: 0,
      grade: 'BULLSEYE',
      manualUsed: false,
    },
  };

  // 内部 Float64 动力学状态变量
  let missionTime = MISSION_START_T;
  let propS1 = MASS_PROP_S1;
  let propS2 = MASS_PROP_S2;
  let s1PitchRad = Math.PI * 0.5;
  let s1YawRad = 0;
  let s1RollRad = 0;
  let s2PitchRad = Math.PI * 0.5;
  let s2NozzleHeat = 0;
  let reentrySoot = 0;
  let separated = false;
  let fairingSeparated = false;
  let landed = false;
  let landingFailed = false;
  let flVelX = 0, flVelY = 0, flVelZ = 0;
  let frVelX = 0, frVelY = 0, frVelZ = 0;
  let flSpin = 0;
  let frSpin = 0;

  const _tmpVec = [0, 0, 0];

  function resetInitialState() {
    missionTime = MISSION_START_T;
    propS1 = MASS_PROP_S1;
    propS2 = MASS_PROP_S2;
    s1PitchRad = Math.PI * 0.5;
    s1YawRad = 0;
    s1RollRad = 0;
    s2PitchRad = Math.PI * 0.5;
    s2NozzleHeat = 0;
    reentrySoot = 0;
    separated = false;
    fairingSeparated = false;
    landed = false;
    landingFailed = false;
    flVelX = flVelY = flVelZ = 0;
    frVelX = frVelY = frVelZ = 0;
    flSpin = frSpin = 0;

    snap.s1Pos.x = 0;
    snap.s1Pos.y = SITE_COORDS.padDeckY;
    snap.s1Pos.z = 0;
    snap.s1Vel.x = 0;
    snap.s1Vel.y = 0;
    snap.s1Vel.z = 0;
    setQuatFromUpVector(0, 1, 0, snap.s1Quat);

    snap.s2Pos.x = 0;
    snap.s2Pos.y = SITE_COORDS.padDeckY + S2_ATTACH_OFFSET;
    snap.s2Pos.z = 0;
    snap.s2Vel.x = 0;
    snap.s2Vel.y = 0;
    snap.s2Vel.z = 0;
    setQuatFromUpVector(0, 1, 0, snap.s2Quat);

    syncAttachedFairings();
    refreshDerivedFields(0, 0, 1.0, 0);
  }

  function syncAttachedFairings() {
    rotateVecByQuat(0, FAIRING_ATTACH_OFFSET, 0, snap.s2Quat, _tmpVec);
    const fx = snap.s2Pos.x + _tmpVec[0];
    const fy = snap.s2Pos.y + _tmpVec[1];
    const fz = snap.s2Pos.z + _tmpVec[2];
    snap.fairingL.x = fx;
    snap.fairingL.y = fy;
    snap.fairingL.z = fz;
    snap.fairingL.qx = snap.s2Quat[0];
    snap.fairingL.qy = snap.s2Quat[1];
    snap.fairingL.qz = snap.s2Quat[2];
    snap.fairingL.qw = snap.s2Quat[3];

    snap.fairingR.x = fx;
    snap.fairingR.y = fy;
    snap.fairingR.z = fz;
    snap.fairingR.qx = snap.s2Quat[0];
    snap.fairingR.qy = snap.s2Quat[1];
    snap.fairingR.qz = snap.s2Quat[2];
    snap.fairingR.qw = snap.s2Quat[3];
  }

  function refreshDerivedFields(qKpa, mach, gLoad, rcsMask) {
    snap.missionTime = missionTime;
    snap.stageIndex = getStageIndexForTime(missionTime);
    snap.stageId = STAGE_TIMELINE[snap.stageIndex].id;
    snap.separated = separated;
    snap.fairingSeparated = fairingSeparated;
    snap.landed = landed;
    snap.landingFailed = landingFailed;

    const altM1 = Math.max(0, snap.s1Pos.y - SITE_COORDS.padDeckY);
    snap.s1AltitudeKm = altM1 * 0.001;
    snap.s1SpeedKmh = Math.hypot(snap.s1Vel.x, snap.s1Vel.y, snap.s1Vel.z) * 3.6;
    snap.s1FuelPct = clamp(propS1 / MASS_PROP_S1, 0, 1);
    snap.s1GLoad = gLoad;
    snap.s1PitchDeg = clamp((s1PitchRad * 180) / Math.PI, -90, 90);
    snap.qDynamicKpa = qKpa;
    snap.mach = mach;
    snap.atmoDensityRatio = Math.exp(-Math.max(0, snap.s1Pos.y) / ATMO_SCALE_H);

    // 发射台机构与 Max-Q 凝结云锥物理门控包络
    snap.delugeMix = smoothstep(-6.2, -5.0, missionTime) * (1 - smoothstep(4.2, 8.2, missionTime));
    snap.strongbackAngleDeg = smoothstep(-3.2, -0.4, missionTime) * 8.5 + smoothstep(0.15, 3.0, missionTime) * 13.5;
    const machGauss = Math.exp(-Math.pow((mach - 1.05) / 0.24, 2));
    snap.vaporConeMix = separated ? 0 : smoothstep(14.0, 26.0, qKpa) * machGauss;
    snap.rcsMask = rcsMask;
    snap.reentrySootMix = reentrySoot;

    snap.s2NozzleHeat = s2NozzleHeat;
    snap.s2FuelPct = clamp(propS2 / MASS_PROP_S2, 0, 1);
    snap.s2AltitudeKm = Math.max(0, snap.s2Pos.y) * 0.001;
    snap.s2SpeedKmh = Math.hypot(snap.s2Vel.x, snap.s2Vel.y, snap.s2Vel.z) * 3.6;
  }

  /** 执行单次固定 1/120s 物理子步（含上升段重力转向、Max-Q、MECO、推杆分离、MVac 与整流罩弹开） */
  function stepSubstep() {
    if (missionTime >= MISSION_END_T) return;
    missionTime = Math.min(MISSION_END_T, missionTime + FIXED_DT);

    const altAgl = Math.max(0, snap.s1Pos.y - SITE_COORDS.asdsDeckY);
    const kappa = getTimeCompressionRate(missionTime, altAgl);
    const dTau = FIXED_DT * kappa;

    // 1. T-10s -> T-0s 发射台倒计时压紧蓄力段
    if (missionTime < 0) {
      snap.s1Throttle = smoothstep(-2.1, -1.25, missionTime);
      snap.s1ActiveEngines = snap.s1Throttle > 0.01 ? 9 : 0;
      snap.s2Throttle = 0;
      // 压紧夹具下 9 台梅林高频微震
      const jitter = snap.s1Throttle > 0.1 ? Math.sin(missionTime * 115.0) * 0.035 * snap.s1Throttle : 0;
      snap.s1Pos.x = jitter;
      snap.s1Pos.y = SITE_COORDS.padDeckY;
      snap.s1Pos.z = jitter * 0.6;
      snap.s2Pos.x = snap.s1Pos.x;
      snap.s2Pos.y = snap.s1Pos.y + S2_ATTACH_OFFSET;
      snap.s2Pos.z = snap.s1Pos.z;
      syncAttachedFairings();
      refreshDerivedFields(0, 0, 1.0 + 0.18 * snap.s1Throttle, 0);
      return;
    }

    // 2. 升空至级间分离前（T+0s -> T+34.0s）：合体变质量火箭方程 + 重力转向 + Max-Q
    if (missionTime < 34.0) {
      const h = Math.max(0, snap.s1Pos.y);
      const rhoRatio = Math.exp(-h / ATMO_SCALE_H);
      const rho = RHO0 * rhoRatio;
      const speed = Math.hypot(snap.s1Vel.x, snap.s1Vel.y, snap.s1Vel.z);
      const mach = speed / speedOfSoundAtAltitude(h);
      const qKpa = (0.5 * rho * speed * speed) * 0.001;

      // Max-Q 主动节流至 76%，T+32.5s MECO 干脆关机
      let throttle = 1.0;
      if (missionTime >= 32.5) {
        throttle = 0.0;
      } else if (missionTime > 15.0 && missionTime < 21.5) {
        const dip = Math.sin(((missionTime - 15.0) / 6.5) * Math.PI);
        throttle = 1.0 - 0.24 * dip;
      }
      snap.s1Throttle = throttle;
      snap.s1ActiveEngines = throttle > 0.01 ? 9 : 0;
      snap.s2Throttle = 0;

      // 程序化重力转向（塔架净空后平滑由 90° 压向 63° 东向大西洋轨道，MECO 抵达 ~62km 高度与 ~24km 射程）
      const turnProgress = smoothstep(3.2, 32.5, missionTime);
      s1PitchRad = lerp(Math.PI * 0.5, (63.0 * Math.PI) / 180.0, Math.pow(turnProgress, 1.05));
      s2PitchRad = s1PitchRad;
      const tx = Math.cos(s1PitchRad);
      const ty = Math.sin(s1PitchRad);

      const totalMass = MASS_DRY_S1 + propS1 + MASS_DRY_S2_PAYLOAD + propS2;
      const fVac = THRUST_S1_SL + (THRUST_S1_VAC - THRUST_S1_SL) * (1.0 - rhoRatio);
      const thrustN = propS1 > MASS_PROP_S1 * 0.08 ? throttle * fVac : 0;
      const isp = ISP_S1_SL + (ISP_S1_VAC - ISP_S1_SL) * (1.0 - rhoRatio);
      if (thrustN > 0) {
        propS1 = Math.max(MASS_PROP_S1 * 0.085, propS1 - (thrustN / (isp * G0)) * dTau);
      }

      // 跨音速波阻系数鼓包
      const cd = 0.28 + 0.34 * Math.exp(-Math.pow((mach - 1.06) / 0.28, 2));
      const dragMag = 0.5 * rho * speed * speed * cd * REF_AREA;
      const invSpd = speed > 1e-4 ? 1.0 / speed : 0;
      const ax = (thrustN * tx - dragMag * snap.s1Vel.x * invSpd) / totalMass;
      const ay = (thrustN * ty - dragMag * snap.s1Vel.y * invSpd) / totalMass - G0;

      snap.s1Vel.x += ax * dTau;
      snap.s1Vel.y += ay * dTau;
      snap.s1Pos.x += snap.s1Vel.x * dTau;
      snap.s1Pos.y = Math.max(SITE_COORDS.padDeckY, snap.s1Pos.y + snap.s1Vel.y * dTau);

      setQuatFromUpVector(tx, ty, 0, snap.s1Quat);
      snap.s2Quat[0] = snap.s1Quat[0];
      snap.s2Quat[1] = snap.s1Quat[1];
      snap.s2Quat[2] = snap.s1Quat[2];
      snap.s2Quat[3] = snap.s1Quat[3];

      rotateVecByQuat(0, S2_ATTACH_OFFSET, 0, snap.s1Quat, _tmpVec);
      snap.s2Pos.x = snap.s1Pos.x + _tmpVec[0];
      snap.s2Pos.y = snap.s1Pos.y + _tmpVec[1];
      snap.s2Pos.z = snap.s1Pos.z + _tmpVec[2];
      snap.s2Vel.x = snap.s1Vel.x;
      snap.s2Vel.y = snap.s1Vel.y;
      snap.s2Vel.z = snap.s1Vel.z;
      syncAttachedFairings();

      const feltG = Math.hypot(ax, ay + G0) / G0;
      refreshDerivedFields(qKpa, mach, feltG, 0);
      return;
    }

    // 3. 级间分离触发（T = +34.0s）：气动推杆温和推开一二级
    if (!separated) {
      separated = true;
      const tx = Math.cos(s1PitchRad);
      const ty = Math.sin(s1PitchRad);
      snap.s2Vel.x = snap.s1Vel.x + tx * 4.5;
      snap.s2Vel.y = snap.s1Vel.y + ty * 4.5;
      snap.s1Vel.x -= tx * 1.4;
      snap.s1Vel.y -= ty * 1.4;
    }

    // 4. 二级 MVac 点火、红热喷管升温、双瓣整流罩弹开与推向 120 km 轨道
    const s2Ignited = missionTime >= 35.4 && missionTime < 71.5 && propS2 > 0;
    snap.s2Throttle = s2Ignited ? 1.0 : 0.0;
    s2NozzleHeat = s2Ignited
      ? Math.min(1.0, s2NozzleHeat + FIXED_DT * 0.24)
      : Math.max(0.0, s2NozzleHeat - FIXED_DT * 0.12);

    // 二级平滑压平至近水平轨道入轨姿态（目标海拔约 120 km）
    s2PitchRad = lerp((48.0 * Math.PI) / 180.0, (4.0 * Math.PI) / 180.0, smoothstep(35.4, 70.0, missionTime));
    const s2Tx = Math.cos(s2PitchRad);
    const s2Ty = Math.sin(s2PitchRad);
    const s2Mass = MASS_DRY_S2_PAYLOAD + propS2;
    const f2 = snap.s2Throttle * THRUST_S2_VAC;
    if (f2 > 0) {
      propS2 = Math.max(0, propS2 - (f2 / (ISP_S2_VAC * G0)) * dTau);
    }
    const gOrb = G0 * 0.96;
    snap.s2Vel.x += (f2 * s2Tx) / s2Mass * dTau;
    snap.s2Vel.y += ((f2 * s2Ty) / s2Mass - gOrb * 0.88) * dTau;
    snap.s2Pos.x += snap.s2Vel.x * dTau;
    snap.s2Pos.y += snap.s2Vel.y * dTau;
    setQuatFromUpVector(s2Tx, s2Ty, 0, snap.s2Quat);

    // 双瓣整流罩于 T+40.0s 对称弹开飘离，露出 60 片层叠 Starlink
    if (missionTime >= 40.0 && !fairingSeparated) {
      fairingSeparated = true;
      flVelX = snap.s2Vel.x - 4.0;
      flVelY = snap.s2Vel.y - 2.0;
      flVelZ = 14.5;
      frVelX = snap.s2Vel.x - 4.0;
      frVelY = snap.s2Vel.y - 2.0;
      frVelZ = -14.5;
    }
    if (!fairingSeparated) {
      syncAttachedFairings();
    } else {
      flVelY -= gOrb * 0.65 * dTau;
      frVelY -= gOrb * 0.65 * dTau;
      snap.fairingL.x += flVelX * dTau;
      snap.fairingL.y += flVelY * dTau;
      snap.fairingL.z += flVelZ * dTau;
      snap.fairingR.x += frVelX * dTau;
      snap.fairingR.y += frVelY * dTau;
      snap.fairingR.z += frVelZ * dTau;
      flSpin += 0.36 * FIXED_DT;
      frSpin -= 0.36 * FIXED_DT;
      setQuatFromUpVector(s2Tx, s2Ty, Math.sin(flSpin) * 0.45, _tmpQuatA, flSpin);
      snap.fairingL.qx = _tmpQuatA[0];
      snap.fairingL.qy = _tmpQuatA[1];
      snap.fairingL.qz = _tmpQuatA[2];
      snap.fairingL.qw = _tmpQuatA[3];
      setQuatFromUpVector(s2Tx, s2Ty, Math.sin(frSpin) * 0.45, _tmpQuatA, frSpin);
      snap.fairingR.qx = _tmpQuatA[0];
      snap.fairingR.qy = _tmpQuatA[1];
      snap.fairingR.qz = _tmpQuatA[2];
      snap.fairingR.qw = _tmpQuatA[3];
    }

    // 5. 一级惯性抛物线占位（将在 13.2.2 替换为 180° RCS 翻转 + Entry Burn + Hover-Slam 全回收制导）
    snap.s1Throttle = 0;
    snap.s1ActiveEngines = 0;
    snap.s1Vel.y -= G0 * dTau;
    snap.s1Pos.x += snap.s1Vel.x * dTau;
    snap.s1Pos.y = Math.max(SITE_COORDS.asdsDeckY, snap.s1Pos.y + snap.s1Vel.y * dTau);
    const spd1 = Math.hypot(snap.s1Vel.x, snap.s1Vel.y, snap.s1Vel.z);
    const rho1 = RHO0 * Math.exp(-Math.max(0, snap.s1Pos.y) / ATMO_SCALE_H);
    refreshDerivedFields((0.5 * rho1 * spd1 * spd1) * 0.001, spd1 / speedOfSoundAtAltitude(snap.s1Pos.y), 0.05, 0);
  }

  const _tmpQuatA = [0, 0, 0, 1];
  resetInitialState();

  return {
    reset: resetInitialState,
    stepSubstep,
    getSnapshot: () => snap,
  };
}
