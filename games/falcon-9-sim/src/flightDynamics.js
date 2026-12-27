/**
 * L2 纯 Float64 确定性火箭动力学、级间分离、海上回收 ZEM/ZEV 制导与检查点磁带跳段核心
 * 职责边界：零 Three/DOM 依赖；以固定 1/120s 子步完成 84s 全任务（T-10s→T+74s），涵盖变质量火箭方程、
 * Max-Q 凝结云锥、MECO 分离、MVac 入轨（~120km）与双瓣整流罩分离、一级 180° 氮气 RCS 翻转、4 格栅舵展开、
 * Entry Burn、600m Hover-Slam 闭环制导、40m 展腿落 X 靶心、0.25s 确定性跳段重构及可选手动着陆微调。
 */
import {
  FIXED_DT,
  MISSION_DURATION,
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
const THRUST_S1_SINGLE = 934000.0; // Block 5 海平面单台梅林 1D 额定推力 (934 kN)
const THRUST_S2_VAC = 981000.0;
const ISP_S1_SL = 282.0;
const ISP_S1_VAC = 311.0;
const ISP_S2_VAC = 348.0;
const REF_AREA = Math.PI * ROCKET_DIMS.radius * ROCKET_DIMS.radius;

// 海上回收关键窗口与触舰几何常数
const TOUCHDOWN_S1_Y = SITE_COORDS.asdsDeckY + ROCKET_DIMS.footpadDrop; // 3.20 + 2.10 = 5.30m
const HOVER_GATE_T = 60.8;
const HOVER_GATE_Y = SITE_COORDS.asdsDeckY + 600.0;
const HOVER_GATE_VY = -108.0;
const CHECKPOINT_STEP = 0.25;
const CHECKPOINT_SLOTS = Math.floor(MISSION_DURATION / CHECKPOINT_STEP) + 1; // 337 槽
const STATE_STRIDE = 44;

/** 由指向单位方向 (dx, dy, dz) 生成将局部 +Y 对齐该方向的四元数 */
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
    qx = 0;
    qy = 0;
    qz = 1;
    qw = 0;
  } else {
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
    outQuat[0] = qx * cr - qz * sr;
    outQuat[1] = qy * cr + qw * sr;
    outQuat[2] = qz * cr + qx * sr;
    outQuat[3] = qw * cr - qy * sr;
    return;
  }
  outQuat[0] = qx;
  outQuat[1] = qy;
  outQuat[2] = qz;
  outQuat[3] = qw;
}

/** 局部向量经四元数旋转到世界空间 */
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

function speedOfSoundAtAltitude(altM) {
  const km = Math.max(0, altM * 0.001);
  if (km < 11.0) return 340.3 - km * 4.1;
  if (km < 25.0) return 295.1;
  return 295.1 + Math.min(35.0, (km - 25.0) * 1.1);
}

/** 分段平滑时间压缩率 κ(t)：离架段与 600m Hover-Slam 末端保持 1:1 真实秒速 */
export function getTimeCompressionRate(missionTime, s1AltAgl) {
  if (missionTime < 0) return 1.0;
  if (missionTime < 6.0) {
    return lerp(1.0, 1.55, smoothstep(0.0, 6.0, missionTime));
  }
  if (missionTime < 34.0) {
    return lerp(1.55, 5.05, smoothstep(6.0, 14.0, missionTime));
  }
  if (missionTime < HOVER_GATE_T) {
    return lerp(5.05, 1.65, smoothstep(46.0, HOVER_GATE_T, missionTime));
  }
  if (s1AltAgl <= 650.0) return 1.0;
  return 1.0;
}

export function createFlightDynamics() {
  // 预分配跨模块共享只读快照（热循环零 GC）
  const snap = {
    missionTime: MISSION_START_T,
    stageIndex: 0,
    stageId: STAGE_TIMELINE[0].id,
    separated: false,
    fairingSeparated: false,
    landed: false,
    landingFailed: false,
    hoverSlamActive: false,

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

  // 内部 Float64 动力学真值变量
  let missionTime = MISSION_START_T;
  let propS1 = MASS_PROP_S1;
  let propS2 = MASS_PROP_S2;
  let s1PitchRad = Math.PI * 0.5;
  let s2PitchRad = Math.PI * 0.5;
  let s1DirX = 0;
  let s1DirY = 1;
  let s1DirZ = 0;
  let s2NozzleHeat = 0;
  let reentrySoot = 0;
  let gridFinDeploy = 0;
  let legDeploy = 0;
  let separated = false;
  let fairingSeparated = false;
  let landed = false;
  let landingFailed = false;
  let hoverSlamActive = false;
  let manualOffsetInjected = false;
  let flVelX = 0, flVelY = 0, flVelZ = 0;
  let frVelX = 0, frVelY = 0, frVelZ = 0;
  let flSpin = 0;
  let frSpin = 0;
  let lastQ = 0;
  let lastMach = 0;
  let lastG = 1.0;
  let lastRcsMask = 0;
  let finDeflectP = 0;
  let finDeflectY = 0;

  // 手动着陆微调开关与实时输入向量
  let manualMode = false;
  const manualInput = { x: 0, z: 0, throttleBias: 0 };

  const _tmpVec = [0, 0, 0];
  const _tmpQuat = [0, 0, 0, 1];
  const checkpointTape = new Float64Array(CHECKPOINT_SLOTS * STATE_STRIDE);

  function packState(buf, slotIdx) {
    const o = slotIdx * STATE_STRIDE;
    buf[o + 0] = missionTime;
    buf[o + 1] = propS1;
    buf[o + 2] = propS2;
    buf[o + 3] = s1PitchRad;
    buf[o + 4] = s2PitchRad;
    buf[o + 5] = s1DirX;
    buf[o + 6] = s1DirY;
    buf[o + 7] = s1DirZ;
    buf[o + 8] = s2NozzleHeat;
    buf[o + 9] = reentrySoot;
    buf[o + 10] = gridFinDeploy;
    buf[o + 11] = legDeploy;
    buf[o + 12] = separated ? 1 : 0;
    buf[o + 13] = fairingSeparated ? 1 : 0;
    buf[o + 14] = landed ? 1 : 0;
    buf[o + 15] = landingFailed ? 1 : 0;
    buf[o + 16] = hoverSlamActive ? 1 : 0;
    buf[o + 17] = snap.s1Pos.x;
    buf[o + 18] = snap.s1Pos.y;
    buf[o + 19] = snap.s1Pos.z;
    buf[o + 20] = snap.s1Vel.x;
    buf[o + 21] = snap.s1Vel.y;
    buf[o + 22] = snap.s1Vel.z;
    buf[o + 23] = snap.s2Pos.x;
    buf[o + 24] = snap.s2Pos.y;
    buf[o + 25] = snap.s2Pos.z;
    buf[o + 26] = snap.s2Vel.x;
    buf[o + 27] = snap.s2Vel.y;
    buf[o + 28] = snap.s2Vel.z;
    buf[o + 29] = snap.fairingL.x;
    buf[o + 30] = snap.fairingL.y;
    buf[o + 31] = snap.fairingL.z;
    buf[o + 32] = snap.fairingR.x;
    buf[o + 33] = snap.fairingR.y;
    buf[o + 34] = snap.fairingR.z;
    buf[o + 35] = flVelX;
    buf[o + 36] = flVelY;
    buf[o + 37] = flVelZ;
    buf[o + 38] = flSpin;
    buf[o + 39] = frSpin;
    buf[o + 40] = snap.landingResult.offsetMeters;
    buf[o + 41] = snap.landingResult.touchdownSpeedMs;
    buf[o + 42] = snap.landingResult.fuelRemainingPct;
    buf[o + 43] = snap.landingResult.precisionScore;
  }

  function unpackState(buf, slotIdx) {
    const o = slotIdx * STATE_STRIDE;
    missionTime = buf[o + 0];
    propS1 = buf[o + 1];
    propS2 = buf[o + 2];
    s1PitchRad = buf[o + 3];
    s2PitchRad = buf[o + 4];
    s1DirX = buf[o + 5];
    s1DirY = buf[o + 6];
    s1DirZ = buf[o + 7];
    s2NozzleHeat = buf[o + 8];
    reentrySoot = buf[o + 9];
    gridFinDeploy = buf[o + 10];
    legDeploy = buf[o + 11];
    separated = buf[o + 12] > 0.5;
    fairingSeparated = buf[o + 13] > 0.5;
    landed = buf[o + 14] > 0.5;
    landingFailed = buf[o + 15] > 0.5;
    hoverSlamActive = buf[o + 16] > 0.5;
    manualOffsetInjected = false;
    snap.s1Pos.x = buf[o + 17];
    snap.s1Pos.y = buf[o + 18];
    snap.s1Pos.z = buf[o + 19];
    snap.s1Vel.x = buf[o + 20];
    snap.s1Vel.y = buf[o + 21];
    snap.s1Vel.z = buf[o + 22];
    snap.s2Pos.x = buf[o + 23];
    snap.s2Pos.y = buf[o + 24];
    snap.s2Pos.z = buf[o + 25];
    snap.s2Vel.x = buf[o + 26];
    snap.s2Vel.y = buf[o + 27];
    snap.s2Vel.z = buf[o + 28];
    snap.fairingL.x = buf[o + 29];
    snap.fairingL.y = buf[o + 30];
    snap.fairingL.z = buf[o + 31];
    snap.fairingR.x = buf[o + 32];
    snap.fairingR.y = buf[o + 33];
    snap.fairingR.z = buf[o + 34];
    flVelX = buf[o + 35];
    flVelY = buf[o + 36];
    flVelZ = buf[o + 37];
    frVelX = flVelX;
    frVelY = flVelY;
    frVelZ = -flVelZ;
    flSpin = buf[o + 38];
    frSpin = buf[o + 39];
    snap.landingResult.offsetMeters = buf[o + 40];
    snap.landingResult.touchdownSpeedMs = buf[o + 41];
    snap.landingResult.fuelRemainingPct = buf[o + 42];
    snap.landingResult.precisionScore = buf[o + 43];
    snap.landingResult.manualUsed = false;
    snap.landingResult.grade = landingFailed
      ? 'HARD'
      : snap.landingResult.offsetMeters <= 1.2
        ? 'BULLSEYE'
        : snap.landingResult.offsetMeters <= 5.0
          ? 'PRECISION'
          : 'SAFE';

    setQuatFromUpVector(s1DirX, s1DirY, s1DirZ, snap.s1Quat);
    setQuatFromUpVector(Math.cos(s2PitchRad), Math.sin(s2PitchRad), 0, snap.s2Quat);
    if (!fairingSeparated) {
      syncAttachedFairings();
    } else {
      syncDetachedFairingQuats();
    }
    const spd1 = Math.hypot(snap.s1Vel.x, snap.s1Vel.y, snap.s1Vel.z);
    const rho1 = RHO0 * Math.exp(-Math.max(0, snap.s1Pos.y) / ATMO_SCALE_H);
    lastQ = (0.5 * rho1 * spd1 * spd1) * 0.001;
    lastMach = spd1 / speedOfSoundAtAltitude(snap.s1Pos.y);
    refreshDerivedFields();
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

  function syncDetachedFairingQuats() {
    const s2Tx = Math.cos(s2PitchRad);
    const s2Ty = Math.sin(s2PitchRad);
    setQuatFromUpVector(s2Tx, s2Ty, Math.sin(flSpin) * 0.45, _tmpQuat, flSpin);
    snap.fairingL.qx = _tmpQuat[0];
    snap.fairingL.qy = _tmpQuat[1];
    snap.fairingL.qz = _tmpQuat[2];
    snap.fairingL.qw = _tmpQuat[3];
    setQuatFromUpVector(s2Tx, s2Ty, Math.sin(frSpin) * 0.45, _tmpQuat, frSpin);
    snap.fairingR.qx = _tmpQuat[0];
    snap.fairingR.qy = _tmpQuat[1];
    snap.fairingR.qz = _tmpQuat[2];
    snap.fairingR.qw = _tmpQuat[3];
  }

  function refreshDerivedFields() {
    snap.missionTime = missionTime;
    snap.stageIndex = getStageIndexForTime(missionTime);
    snap.stageId = STAGE_TIMELINE[snap.stageIndex].id;
    snap.separated = separated;
    snap.fairingSeparated = fairingSeparated;
    snap.landed = landed;
    snap.landingFailed = landingFailed;
    snap.hoverSlamActive = hoverSlamActive;

    const refBaseY = separated ? TOUCHDOWN_S1_Y : SITE_COORDS.padDeckY;
    snap.s1AltitudeKm = Math.max(0, snap.s1Pos.y - refBaseY) * 0.001;
    snap.s1SpeedKmh = Math.hypot(snap.s1Vel.x, snap.s1Vel.y, snap.s1Vel.z) * 3.6;
    snap.s1FuelPct = clamp(propS1 / MASS_PROP_S1, 0, 1);
    snap.s1GLoad = lastG;
    snap.s1PitchDeg = clamp((Math.asin(clamp(s1DirY, -1, 1)) * 180) / Math.PI, -90, 90);
    snap.qDynamicKpa = lastQ;
    snap.mach = lastMach;
    snap.atmoDensityRatio = Math.exp(-Math.max(0, snap.s1Pos.y) / ATMO_SCALE_H);

    snap.delugeMix = smoothstep(-6.2, -5.0, missionTime) * (1 - smoothstep(4.2, 8.2, missionTime));
    snap.strongbackAngleDeg = smoothstep(-3.2, -0.4, missionTime) * 8.5 + smoothstep(0.15, 3.0, missionTime) * 13.5;
    const machGauss = Math.exp(-Math.pow((lastMach - 1.05) / 0.24, 2));
    snap.vaporConeMix = separated ? 0 : smoothstep(14.0, 22.0, lastQ) * machGauss;
    snap.gridFinDeploy = gridFinDeploy;
    snap.gridFinDeflectRad.pitch = finDeflectP;
    snap.gridFinDeflectRad.yaw = finDeflectY;
    snap.legDeploy = legDeploy;
    snap.rcsMask = lastRcsMask;
    snap.reentrySootMix = reentrySoot;

    snap.s2NozzleHeat = s2NozzleHeat;
    snap.s2FuelPct = clamp(propS2 / MASS_PROP_S2, 0, 1);
    snap.s2AltitudeKm = Math.max(0, snap.s2Pos.y) * 0.001;
    snap.s2SpeedKmh = Math.hypot(snap.s2Vel.x, snap.s2Vel.y, snap.s2Vel.z) * 3.6;
  }

  function resetInitialState() {
    missionTime = MISSION_START_T;
    propS1 = MASS_PROP_S1;
    propS2 = MASS_PROP_S2;
    s1PitchRad = Math.PI * 0.5;
    s2PitchRad = Math.PI * 0.5;
    s1DirX = 0;
    s1DirY = 1;
    s1DirZ = 0;
    s2NozzleHeat = 0;
    reentrySoot = 0;
    gridFinDeploy = 0;
    legDeploy = 0;
    separated = false;
    fairingSeparated = false;
    landed = false;
    landingFailed = false;
    hoverSlamActive = false;
    manualOffsetInjected = false;
    flVelX = flVelY = flVelZ = 0;
    frVelX = frVelY = frVelZ = 0;
    flSpin = frSpin = 0;
    lastQ = 0;
    lastMach = 0;
    lastG = 1.0;
    lastRcsMask = 0;
    finDeflectP = 0;
    finDeflectY = 0;

    snap.s1Throttle = 0;
    snap.s1ActiveEngines = 0;
    snap.s2Throttle = 0;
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

    snap.landingResult.offsetMeters = 0;
    snap.landingResult.touchdownSpeedMs = 0;
    snap.landingResult.fuelRemainingPct = 0;
    snap.landingResult.precisionScore = 0;
    snap.landingResult.grade = 'BULLSEYE';
    snap.landingResult.manualUsed = false;

    syncAttachedFairings();
    refreshDerivedFields();
  }

  /** 单次固定 1/120s 物理子步（forceAuto=true 用于初始化检查点磁带烘焙） */
  function stepSubstep(forceAuto = false) {
    if (missionTime >= MISSION_END_T) return;
    missionTime = Math.min(MISSION_END_T, missionTime + FIXED_DT);

    const altAgl = Math.max(0, snap.s1Pos.y - SITE_COORDS.asdsDeckY);
    const kappa = getTimeCompressionRate(missionTime, altAgl);
    const dTau = FIXED_DT * kappa;
    const useManual = !forceAuto && manualMode;

    // 1. T-10s -> T-0s 发射台倒计时压紧蓄力
    if (missionTime < 0) {
      snap.s1Throttle = smoothstep(-2.1, -1.25, missionTime);
      snap.s1ActiveEngines = snap.s1Throttle > 0.01 ? 9 : 0;
      snap.s2Throttle = 0;
      const jitter = snap.s1Throttle > 0.1 ? Math.sin(missionTime * 115.0) * 0.035 * snap.s1Throttle : 0;
      snap.s1Pos.x = jitter;
      snap.s1Pos.y = SITE_COORDS.padDeckY;
      snap.s1Pos.z = jitter * 0.6;
      snap.s2Pos.x = snap.s1Pos.x;
      snap.s2Pos.y = snap.s1Pos.y + S2_ATTACH_OFFSET;
      snap.s2Pos.z = snap.s1Pos.z;
      syncAttachedFairings();
      lastQ = 0;
      lastMach = 0;
      lastG = 1.0 + 0.18 * snap.s1Throttle;
      lastRcsMask = 0;
      refreshDerivedFields();
      return;
    }

    // 2. 升空至级间分离前（T+0s -> T+34.0s）：合体变质量火箭方程 + 重力转向 + Max-Q
    if (missionTime < 34.0) {
      const h = Math.max(0, snap.s1Pos.y);
      const rhoRatio = Math.exp(-h / ATMO_SCALE_H);
      const rho = RHO0 * rhoRatio;
      const speed = Math.hypot(snap.s1Vel.x, snap.s1Vel.y, snap.s1Vel.z);
      lastMach = speed / speedOfSoundAtAltitude(h);
      lastQ = (0.5 * rho * speed * speed) * 0.001;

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

      const turnProgress = smoothstep(3.2, 32.5, missionTime);
      s1PitchRad = lerp(Math.PI * 0.5, (63.0 * Math.PI) / 180.0, Math.pow(turnProgress, 1.05));
      s2PitchRad = s1PitchRad;
      s1DirX = Math.cos(s1PitchRad);
      s1DirY = Math.sin(s1PitchRad);
      s1DirZ = 0;

      const totalMass = MASS_DRY_S1 + propS1 + MASS_DRY_S2_PAYLOAD + propS2;
      const fVac = THRUST_S1_SL + (THRUST_S1_VAC - THRUST_S1_SL) * (1.0 - rhoRatio);
      const thrustN = propS1 > MASS_PROP_S1 * 0.08 ? throttle * fVac : 0;
      const isp = ISP_S1_SL + (ISP_S1_VAC - ISP_S1_SL) * (1.0 - rhoRatio);
      if (thrustN > 0) {
        propS1 = Math.max(MASS_PROP_S1 * 0.08, propS1 - (thrustN / (isp * G0)) * dTau * 1.09);
      }

      const cd = 0.28 + 0.34 * Math.exp(-Math.pow((lastMach - 1.06) / 0.28, 2));
      const dragMag = 0.5 * rho * speed * speed * cd * REF_AREA;
      const invSpd = speed > 1e-4 ? 1.0 / speed : 0;
      const ax = (thrustN * s1DirX - dragMag * snap.s1Vel.x * invSpd) / totalMass;
      const ay = (thrustN * s1DirY - dragMag * snap.s1Vel.y * invSpd) / totalMass - G0;

      snap.s1Vel.x += ax * dTau;
      snap.s1Vel.y += ay * dTau;
      snap.s1Pos.x += snap.s1Vel.x * dTau;
      snap.s1Pos.y = Math.max(SITE_COORDS.padDeckY, snap.s1Pos.y + snap.s1Vel.y * dTau);

      setQuatFromUpVector(s1DirX, s1DirY, s1DirZ, snap.s1Quat);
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

      lastG = Math.hypot(ax, ay + G0) / G0;
      lastRcsMask = 0;
      refreshDerivedFields();
      return;
    }

    // 3. 级间分离（T = +34.0s）：气动推杆温和推开一二级
    if (!separated) {
      separated = true;
      snap.s2Vel.x = snap.s1Vel.x + s1DirX * 5.2;
      snap.s2Vel.y = snap.s1Vel.y + s1DirY * 5.2;
      snap.s1Vel.x -= s1DirX * 1.8;
      snap.s1Vel.y -= s1DirY * 1.8;
    }

    // 4. 二级 MVac 点火、红热喷管升温、双瓣整流罩弹开与入轨至 ~120 km
    const s2Ignited = missionTime >= 35.4 && missionTime < 71.5 && propS2 > 0;
    snap.s2Throttle = s2Ignited ? 1.0 : 0.0;
    s2NozzleHeat = s2Ignited
      ? Math.min(1.0, s2NozzleHeat + FIXED_DT * 0.25)
      : Math.max(0.0, s2NozzleHeat - FIXED_DT * 0.12);

    // 控制二级沿平稳轨道爬升至 ~120.2 km（平滑压低垂直分量至近水平圆轨）
    const s2AltTarget = 120200.0;
    const altErr2 = s2AltTarget - snap.s2Pos.y;
    const desiredVy2 = clamp(altErr2 * 0.032, -80.0, 900.0);
    s2PitchRad = lerp((42.0 * Math.PI) / 180.0, (4.5 * Math.PI) / 180.0, smoothstep(35.4, 68.0, missionTime));
    const s2Tx = Math.cos(s2PitchRad);
    const s2Ty = Math.sin(s2PitchRad);
    const s2Mass = MASS_DRY_S2_PAYLOAD + propS2;
    const f2 = snap.s2Throttle * THRUST_S2_VAC;
    if (f2 > 0) {
      propS2 = Math.max(0, propS2 - (f2 / (ISP_S2_VAC * G0)) * dTau);
    }
    snap.s2Vel.x += ((f2 * s2Tx) / s2Mass) * dTau;
    snap.s2Vel.y += clamp((desiredVy2 - snap.s2Vel.y) * 0.14, -38.0, 22.0) * dTau;
    snap.s2Pos.x += snap.s2Vel.x * dTau;
    snap.s2Pos.y += snap.s2Vel.y * dTau;
    setQuatFromUpVector(s2Tx, s2Ty, 0, snap.s2Quat);

    // T+40.0s 双瓣整流罩对称弹开飘离，暴露 60 片层叠 Starlink
    if (missionTime >= 40.0 && !fairingSeparated) {
      fairingSeparated = true;
      flVelX = snap.s2Vel.x - 4.5;
      flVelY = snap.s2Vel.y - 2.5;
      flVelZ = 16.0;
      frVelX = snap.s2Vel.x - 4.5;
      frVelY = snap.s2Vel.y - 2.5;
      frVelZ = -16.0;
    }
    if (!fairingSeparated) {
      syncAttachedFairings();
    } else {
      flVelY -= G0 * 0.35 * dTau;
      frVelY -= G0 * 0.35 * dTau;
      snap.fairingL.x += flVelX * dTau;
      snap.fairingL.y += flVelY * dTau;
      snap.fairingL.z += flVelZ * dTau;
      snap.fairingR.x += frVelX * dTau;
      snap.fairingR.y += frVelY * dTau;
      snap.fairingR.z += frVelZ * dTau;
      flSpin += 0.38 * FIXED_DT;
      frSpin -= 0.38 * FIXED_DT;
      syncDetachedFairingQuats();
    }

    // 5. 一级助推器全流程自主海上回收（180° RCS 翻转 -> 格栅舵展开 -> Entry Burn -> 600m Hover-Slam -> 40m 展腿落 X 靶心）
    if (landed || landingFailed) {
      snap.s1Throttle = 0;
      snap.s1ActiveEngines = 0;
      lastRcsMask = 0;
      lastG = 1.0;
      lastQ = 0;
      lastMach = 0;
      finDeflectP = 0;
      finDeflectY = 0;
      refreshDerivedFields();
      return;
    }

    const prevFootY = snap.s1Pos.y - ROCKET_DIMS.footpadDrop * legDeploy;

    // 5A. 分离滑行、180° RCS 翻转、Entry Burn 与高空格栅舵滑翔（T+34.0s -> HOVER_GATE_T=64.5s）
    if (missionTime < HOVER_GATE_T) {
      hoverSlamActive = false;
      const tRem = Math.max(0.05, HOVER_GATE_T - missionTime);
      const tRemScaled = tRem * 2.15;

      // 连续 ZEM/ZEV 最优能量管理（u = 6*(pf-p-v*T)/T^2 - 2*(vf-v)/T），平滑经过 ~76km 顶点精准抵达 600m 进近门
      const dx = SITE_COORDS.asdsX - snap.s1Pos.x;
      const dy = HOVER_GATE_Y - snap.s1Pos.y;
      const dz = SITE_COORDS.asdsZ - snap.s1Pos.z;
      const axGuide = clamp((6.0 * (dx - snap.s1Vel.x * tRemScaled)) / (tRemScaled * tRemScaled) - (2.0 * (0.0 - snap.s1Vel.x)) / tRemScaled, -220, 220);
      const ayGuide = clamp((6.0 * (dy - snap.s1Vel.y * tRemScaled)) / (tRemScaled * tRemScaled) - (2.0 * (HOVER_GATE_VY - snap.s1Vel.y)) / tRemScaled, -260, 260);
      const azGuide = clamp((6.0 * (dz - snap.s1Vel.z * tRemScaled)) / (tRemScaled * tRemScaled) - (2.0 * (0.0 - snap.s1Vel.z)) / tRemScaled, -220, 220);

      const stepDt = FIXED_DT * 2.15;
      snap.s1Vel.x += axGuide * stepDt;
      snap.s1Vel.y += ayGuide * stepDt;
      snap.s1Vel.z += azGuide * stepDt;
      snap.s1Pos.x += snap.s1Vel.x * stepDt;
      snap.s1Pos.y += snap.s1Vel.y * stepDt;
      snap.s1Pos.z += snap.s1Vel.z * stepDt;

      // 180° 冷气氮气 RCS 脉冲翻转调姿（T+34.8s -> T+41.5s）
      const flipProgress = smoothstep(34.8, 41.5, missionTime);
      if (missionTime >= 34.8 && missionTime <= 41.8) {
        // 交替 80-150ms 脉冲位掩码（呈现真实冷氮气双侧短喷节奏）
        const pulseBeat = Math.floor((missionTime - 34.8) * 6.5);
        const phaseInBeat = ((missionTime - 34.8) * 6.5) % 1;
        if (phaseInBeat < 0.58) {
          lastRcsMask = pulseBeat % 2 === 0 ? 0b0101 : 0b1010;
        } else {
          lastRcsMask = 0;
        }
      } else {
        lastRcsMask = 0;
      }

      // 4 片钛合金格栅舵在翻转完成后展开（T+41.5s -> T+44.2s）
      gridFinDeploy = smoothstep(41.5, 44.2, missionTime);

      // Entry Burn：T+46.8s -> T+54.2s 点燃 3 台梅林减速，同时消耗再入燃料并将箭体烧蚀焦黑加深至 0.72
      const entryBurn = missionTime >= 46.8 && missionTime <= 54.2;
      if (entryBurn) {
        const ramp = smoothstep(46.8, 47.4, missionTime) * (1 - smoothstep(53.4, 54.2, missionTime));
        snap.s1Throttle = 0.86 * ramp;
        snap.s1ActiveEngines = snap.s1Throttle > 0.02 ? 3 : 0;
        propS1 = Math.max(MASS_PROP_S1 * 0.036, propS1 - 2850.0 * FIXED_DT * snap.s1Throttle);
        reentrySoot = Math.min(0.74, reentrySoot + FIXED_DT * 0.11);
      } else {
        snap.s1Throttle = 0;
        snap.s1ActiveEngines = 0;
      }

      // 姿态：分离时 63° -> 180° 翻转至逆向迎风角（尾端喷管朝向来流/下方）-> 滑翔逐步扶正准备垂直着陆
      if (missionTime < 42.0) {
        // 从 +63° 顺时针翻过 180° 至 -117°（发动机指向运动方向/下方偏东）
        const startAng = (63.0 * Math.PI) / 180.0;
        const endAng = (128.0 * Math.PI) / 180.0;
        const ang = lerp(startAng, endAng, flipProgress);
        s1DirX = Math.cos(ang);
        s1DirY = Math.sin(ang);
        s1DirZ = Math.sin(flipProgress * Math.PI) * 0.18;
      } else {
        // 再入及滑翔段箭体由微倾斜逐步拉直为 90° 竖直对准 ASDS
        const upright = smoothstep(46.0, HOVER_GATE_T, missionTime);
        const tiltX = lerp(-0.56, 0.0, upright);
        s1DirX = tiltX;
        s1DirY = Math.sqrt(Math.max(0.2, 1.0 - tiltX * tiltX));
        s1DirZ = 0;
      }
      finDeflectP = gridFinDeploy * clamp(-axGuide * 0.012, -0.28, 0.28);
      finDeflectY = gridFinDeploy * clamp(azGuide * 0.015, -0.28, 0.28);
      setQuatFromUpVector(s1DirX, s1DirY, s1DirZ, snap.s1Quat);

      const spd1 = Math.hypot(snap.s1Vel.x, snap.s1Vel.y, snap.s1Vel.z);
      const rho1 = RHO0 * Math.exp(-Math.max(0, snap.s1Pos.y) / ATMO_SCALE_H);
      lastQ = (0.5 * rho1 * spd1 * spd1) * 0.001;
      lastMach = spd1 / speedOfSoundAtAltitude(snap.s1Pos.y);
      lastG = clamp(Math.hypot(axGuide, ayGuide + G0) / G0, 0.05, 4.4);
      refreshDerivedFields();
      return;
    }

    // 5B. 距甲板 600m Hover-Slam 真实 1:1 末端着陆制导（支持自动必中 X 靶心与手动微调挑战）
    hoverSlamActive = true;
    gridFinDeploy = 1.0;

    // 手动微调模式进入 Hover-Slam 时注入确定性大西洋高空侧风初偏置（ΔX=+12m, ΔZ=-8.5m）
    if (useManual && !manualOffsetInjected) {
      manualOffsetInjected = true;
      snap.s1Pos.x += 12.0;
      snap.s1Pos.z -= 8.5;
    }

    const hAgl = Math.max(0.0, snap.s1Pos.y - TOUCHDOWN_S1_Y);
    const mS1 = MASS_DRY_S1 + propS1;
    const maxSingleAccel = THRUST_S1_SINGLE / mS1; // ~23.5–28.5 m/s²
    const brakeDecel = 9.9; // 恒净减速包线：600m -> 0m 约 11.4s，于 T+72.5s 轻柔吻触 X 靶心

    // 解析 Hover-Slam 速度参考包线（零奇点、全局稳定，末端 6m 轻柔压低触舰速度至 ~1.0 m/s）
    const targetVy = -(0.65 + Math.sqrt(2.0 * brakeDecel * hAgl) * smoothstep(-1.0, 5.5, hAgl));
    const errX = SITE_COORDS.asdsX - snap.s1Pos.x;
    const errZ = SITE_COORDS.asdsZ - snap.s1Pos.z;

    const axAuto = errX * 1.15 - snap.s1Vel.x * 2.1;
    const azAuto = errZ * 1.15 - snap.s1Vel.z * 2.1;
    const ayAuto = G0 + brakeDecel * smoothstep(0.0, 2.2, hAgl) + (targetVy - snap.s1Vel.y) * 3.4;

    let cmdAx = axAuto;
    let cmdAy = ayAuto;
    let cmdAz = azAuto;

    if (useManual) {
      cmdAx = 0.22 * axAuto + manualInput.x * 14.5;
      cmdAz = 0.22 * azAuto + manualInput.z * 14.5;
      cmdAy = ayAuto * (1.0 + manualInput.throttleBias * 0.24);
    }

    // 矢量摆角限制在 <= 11°，油门限制在单台梅林推力包线内
    const maxLat = Math.max(2.5, cmdAy * 0.195);
    cmdAx = clamp(cmdAx, -maxLat, maxLat);
    cmdAz = clamp(cmdAz, -maxLat, maxLat);
    cmdAy = clamp(cmdAy, G0 * 0.45, maxSingleAccel);

    const totalAccelMag = Math.hypot(cmdAx, cmdAy, cmdAz);
    const throttle = propS1 > 200 ? clamp(totalAccelMag / maxSingleAccel, 0.34, 1.0) : 0;
    snap.s1Throttle = throttle;
    snap.s1ActiveEngines = throttle > 0.02 ? 1 : 0;

    const appliedScale = throttle > 0 ? (throttle * maxSingleAccel) / Math.max(1e-4, totalAccelMag) : 0;
    const realAx = cmdAx * appliedScale;
    const realAy = cmdAy * appliedScale - G0;
    const realAz = cmdAz * appliedScale;

    if (throttle > 0) {
      propS1 = Math.max(0, propS1 - ((throttle * THRUST_S1_SINGLE) / (ISP_S1_SL * G0)) * FIXED_DT);
    }

    snap.s1Vel.x += realAx * FIXED_DT;
    snap.s1Vel.y += realAy * FIXED_DT;
    snap.s1Vel.z += realAz * FIXED_DT;
    const prevX = snap.s1Pos.x;
    const prevZ = snap.s1Pos.z;
    snap.s1Pos.x += snap.s1Vel.x * FIXED_DT;
    snap.s1Pos.y += snap.s1Vel.y * FIXED_DT;
    snap.s1Pos.z += snap.s1Vel.z * FIXED_DT;

    // 距甲板 48m 时同步流畅展开 4 条碳纤维着陆腿，触舰前 2.2s 完成锁死
    if (hAgl <= 48.0 || legDeploy > 0.001) {
      legDeploy = Math.min(1.0, legDeploy + FIXED_DT * 0.54);
    }

    // 姿态平滑对齐推力矢量，贴近甲板 6m 内自动微调至竖直 90° 保证 4 腿同落
    const vertBlend = smoothstep(8.0, 1.5, hAgl);
    const dirLen = Math.max(1e-4, Math.hypot(cmdAx, cmdAy, cmdAz));
    s1DirX = lerp(cmdAx / dirLen, 0, vertBlend);
    s1DirY = lerp(cmdAy / dirLen, 1, vertBlend);
    s1DirZ = lerp(cmdAz / dirLen, 0, vertBlend);
    setQuatFromUpVector(s1DirX, s1DirY, s1DirZ, snap.s1Quat);

    finDeflectP = clamp(-cmdAx * 0.03, -0.32, 0.32);
    finDeflectY = clamp(cmdAz * 0.03, -0.32, 0.32);
    lastRcsMask = Math.abs(cmdAx) + Math.abs(cmdAz) > 4.5 && ((missionTime * 10) % 1) < 0.35 ? 0b0101 : 0;

    // 防穿船接触平面解析截断（检测脚垫跨越 ASDS 甲板 y = 3.20m，零 4x 穿模）
    const nextFootY = snap.s1Pos.y - ROCKET_DIMS.footpadDrop * legDeploy;
    if (nextFootY <= SITE_COORDS.asdsDeckY) {
      const denom = Math.max(1e-6, prevFootY - nextFootY);
      const frac = clamp((prevFootY - SITE_COORDS.asdsDeckY) / denom, 0, 1);
      const hitX = lerp(prevX, snap.s1Pos.x, frac);
      const hitZ = lerp(prevZ, snap.s1Pos.z, frac);
      const hitVy = snap.s1Vel.y;

      snap.s1Pos.x = hitX;
      snap.s1Pos.z = hitZ;
      snap.s1Pos.y = SITE_COORDS.asdsDeckY + ROCKET_DIMS.footpadDrop * legDeploy;
      snap.s1Vel.x = 0;
      snap.s1Vel.y = 0;
      snap.s1Vel.z = 0;
      snap.s1Throttle = 0;
      snap.s1ActiveEngines = 0;
      s1DirX = 0;
      s1DirY = 1;
      s1DirZ = 0;
      setQuatFromUpVector(0, 1, 0, snap.s1Quat);

      const offsetM = Math.hypot(hitX - SITE_COORDS.asdsX, hitZ - SITE_COORDS.asdsZ);
      const onDeck = Math.abs(hitX - SITE_COORDS.asdsX) <= SITE_COORDS.asdsLength * 0.45 &&
        Math.abs(hitZ - SITE_COORDS.asdsZ) <= SITE_COORDS.asdsWidth * 0.45;
      const safeTouch = onDeck && Math.abs(hitVy) <= 6.8 && legDeploy >= 0.85;

      landed = safeTouch;
      landingFailed = !safeTouch;
      const fuelPct = clamp(propS1 / MASS_PROP_S1, 0, 1);
      const score = safeTouch
        ? Math.round(
            Math.max(0, 7000 - 320 * offsetM) +
              1800 * clamp(fuelPct / 0.12, 0, 1) +
              1200 * clamp(1 - Math.abs(hitVy) / 6.8, 0, 1) +
              (useManual ? 1500 : 0),
          )
        : 0;

      snap.landingResult.offsetMeters = Math.round(offsetM * 100) / 100;
      snap.landingResult.touchdownSpeedMs = Math.round(Math.abs(hitVy) * 100) / 100;
      snap.landingResult.fuelRemainingPct = Math.round(fuelPct * 1000) / 10;
      snap.landingResult.precisionScore = score;
      snap.landingResult.manualUsed = useManual;
      snap.landingResult.grade = !safeTouch
        ? 'HARD'
        : offsetM <= 1.2
          ? 'BULLSEYE'
          : offsetM <= 5.0
            ? 'PRECISION'
            : 'SAFE';
      lastRcsMask = 0;
      lastG = 1.0;
    } else {
      const spd1 = Math.hypot(snap.s1Vel.x, snap.s1Vel.y, snap.s1Vel.z);
      const rho1 = RHO0 * Math.exp(-Math.max(0, snap.s1Pos.y) / ATMO_SCALE_H);
      lastQ = (0.5 * rho1 * spd1 * spd1) * 0.001;
      lastMach = spd1 / speedOfSoundAtAltitude(snap.s1Pos.y);
      lastG = clamp(Math.hypot(realAx, realAy + G0, realAz) / G0, 0.2, 4.0);
    }
    refreshDerivedFields();
  }

  /** 启动一次性预烘焙 0.25s 间隔 337 槽检查点磁带（纯标量 Float64 < 1ms） */
  function bakeCheckpointTape() {
    resetInitialState();
    packState(checkpointTape, 0);
    const stepsPerSlot = Math.round(CHECKPOINT_STEP / FIXED_DT); // 30 步 = 0.25s
    for (let slot = 1; slot < CHECKPOINT_SLOTS; slot++) {
      for (let s = 0; s < stepsPerSlot; s++) {
        stepSubstep(true);
      }
      packState(checkpointTape, slot);
    }
    resetInitialState();
  }

  /** O(1) 确定性任意时间轴跳段：回读最近 0.25s 检查点并补跑 0..29 精确子步，零残影 */
  function seekToTime(targetTime) {
    const tClamped = clamp(targetTime, MISSION_START_T, MISSION_END_T);
    const offset = tClamped - MISSION_START_T;
    const slot = clamp(Math.floor(offset / CHECKPOINT_STEP), 0, CHECKPOINT_SLOTS - 1);
    unpackState(checkpointTape, slot);
    const remSec = tClamped - (MISSION_START_T + slot * CHECKPOINT_STEP);
    const extraSteps = Math.max(0, Math.round(remSec / FIXED_DT));
    for (let i = 0; i < extraSteps; i++) {
      stepSubstep(true);
    }
    if (tClamped < 58.0) {
      snap.landingResult.precisionScore = 0;
    }
    return snap;
  }

  function setManualMode(enabled) {
    manualMode = Boolean(enabled);
  }

  function setManualInput(ix, iz, throttleBias) {
    manualInput.x = clamp(ix || 0, -1, 1);
    manualInput.z = clamp(iz || 0, -1, 1);
    manualInput.throttleBias = clamp(throttleBias || 0, -1, 1);
  }

  bakeCheckpointTape();

  return {
    reset: resetInitialState,
    stepSubstep: () => stepSubstep(false),
    seekToTime,
    setManualMode,
    isManualMode: () => manualMode,
    setManualInput,
    getSnapshot: () => snap,
  };
}
