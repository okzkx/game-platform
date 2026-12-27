/**
 * 《霓虹轨道冲刺 V2》L0 全局量化常量、三空域色板、三款涂装与存档迁移模块。
 * 保持纯 JS 零 DOM / 零 Three.js 依赖，支持 Node 离线压测。
 */

export const FIXED_DT = 1 / 120;
export const MAX_FRAME_DT = 0.033;
export const MAX_SUBSTEPS = 6;

/** 三车道与轨道几何硬尺度（米） */
export const LANES = Object.freeze([-2.8, 0, 2.8]);
export const LANE_WIDTH = 2.8;
export const TRACK_WIDTH = 10.4;
export const RAIL_WIDTH = 0.42;
export const RAIL_HEIGHT = 0.55;
export const TRACK_VISIBLE_BACK = 16;
export const TRACK_VISIBLE_FAR = -148;

/** 梭艇包络与基础操控物理常数（m / s / rad） */
export const CRAFT_BASE_HOVER = 0.34;
export const CRAFT_HALF_W = 0.825;
export const CRAFT_HEIGHT = 0.72;
export const CRAFT_HALF_D = 1.425;

export const GRAVITY = 63.02;
export const JUMP_VEL = 18.28; // 峰值 2.65m，总滞空 0.58s
export const RAMP_JUMP_VEL = 22.4;
export const SLAM_GRAVITY_MULT = 3.2;
export const SLAM_INIT_VEL = -14.5;
export const SLAM_WAVE_RADIUS = 3.2;
export const SLAM_BREAK_AHEAD = 9.5;

export const COYOTE_TIME = 0.085;
export const JUMP_BUFFER_TIME = 0.12;
export const MAX_STEER_ROLL = (28 * Math.PI) / 180;

/** 擦身与 6 秒超光速过载常数 */
export const BASE_NEARMISS_GAP = 0.65;
export const HITSTOP_DURATION = 0.028;
export const HITSTOP_COOLDOWN = 0.18;
export const HITSTOP_TIME_SCALE = 0.18;
export const OVERDRIVE_DURATION = 6.0;
export const OVERDRIVE_RAMP_IN = 0.28;
export const OVERDRIVE_RAMP_OUT = 0.8;
export const OVERDRIVE_GRACE_INVULN = 0.6;
export const OVERDRIVE_SPEED_MULT = 1.38;
export const MAGNET_DURATION = 8.0;

/** 追尾相机基准参数 */
export const CAM_BASE_FOV = 62;
export const CAM_OVERDRIVE_FOV = 80;
export const CAM_BASE_Z = 7.8;
export const CAM_BASE_Y = 3.85;
export const CAM_LOOK_AHEAD_Z = -14.0;

/** 实体池种类枚举（与 obstacleMeshes 严格一一对应） */
export const ENTITY_KIND = Object.freeze({
  NONE: 0,
  PILLAR: 1,      // 玫红脉冲光柱（高 4.4m，不可跃过）
  GATE: 2,        // 琥珀激光矮栅（高 1.05m，跃过或砸地边缘震碎）
  BEAM: 3,        // 紫洋红悬空横梁（下缘离轨 1.65m，贴轨钻过）
  DRONE: 4,       // 巡游扫描无人机（正弦横移 + 地面红线预警）
  RAMP: 5,        // 断轨飞跃跳板（青金箭纹斜坡）
  GAP_HAZARD: 6,  // 断轨星渊判定段
  CRYSTAL: 7,     // 旋转八面体明金晶石
  SHIELD_ORB: 8,  // 青翠棱镜护盾球
  MAGNET_CHIP: 9, // 蓝紫磁环芯片
});

/** 三款机库梭艇涂装与差异化手感参数 */
export const CRAFTS = Object.freeze({
  interceptor: Object.freeze({
    id: 'interceptor',
    name: '冰刃 · INTERCEPTOR',
    shortName: '冰刃',
    perk: '切道阻尼最敏 · 零延迟压弯',
    steerOmega: 46.5,
    chargeMult: 1.0,
    nearMissGap: 0.65,
    primaryHex: '#38bdf8',
    secondaryHex: '#e2e8f0',
    accentHex: '#22d3ee',
    canopyHex: '#0b2948',
    emissiveHex: '#38bdf8',
    flameCoreLinear: [0.75, 0.96, 1.0],
    flameOuterLinear: [0.015, 0.48, 0.85],
    ribbonHex: '#38f6ff',
  }),
  striker: Object.freeze({
    id: 'striker',
    name: '赤隼 · STRIKER',
    shortName: '赤隼',
    perk: '过载充能 +15% · 高频曲速爆发',
    steerOmega: 41.6,
    chargeMult: 1.15,
    nearMissGap: 0.65,
    primaryHex: '#f43f5e',
    secondaryHex: '#fbbf24',
    accentHex: '#fb923c',
    canopyHex: '#2c1028',
    emissiveHex: '#fbbf24',
    flameCoreLinear: [1.0, 0.88, 0.56],
    flameOuterLinear: [0.92, 0.16, 0.04],
    ribbonHex: '#fbbf24',
  }),
  phantom: Object.freeze({
    id: 'phantom',
    name: '幻影 · PHANTOM',
    shortName: '幻影',
    perk: '擦身判定放宽 · 高回报电弧收割',
    steerOmega: 43.2,
    chargeMult: 1.05,
    nearMissGap: 0.85,
    primaryHex: '#7c3aed',
    secondaryHex: '#cbd5e1',
    accentHex: '#22d3ee',
    canopyHex: '#181036',
    emissiveHex: '#a855f7',
    flameCoreLinear: [0.82, 0.72, 1.0],
    flameOuterLinear: [0.22, 0.12, 0.92],
    ribbonHex: '#c084fc',
  }),
});

export const CRAFT_ORDER = Object.freeze(['interceptor', 'striker', 'phantom']);

/** 三大轨道空域色板与常驻光源配置（显示空间天幕 Hex + 线性场景光色） */
export const ZONES = Object.freeze([
  Object.freeze({
    id: 0,
    code: 'ZONE 01',
    name: 'STARPORT DAWN',
    cnName: '星港晨曦',
    startDist: 0,
    skyTop: '#060918',
    skyMid: '#16143a',
    skyHorizon: '#ff7b39',
    sunTop: '#fff1c4',
    sunMid: '#ff6a2b',
    sunBot: '#d91e63',
    neonPrimary: '#22d3ee',
    neonSecondary: '#ff7b39',
    trackTint: '#0d111b',
    megaBody: '#0b0a22',
    megaWindow: '#ff7b39',
    keyColor: '#ffb27a',
    keyIntensity: 2.6,
    fillColor: '#5b7cff',
    fillIntensity: 0.95,
    hemiSky: '#2a2660',
    hemiGround: '#3a1a10',
    hemiIntensity: 0.48,
    exposure: 1.0,
    fogColor: '#4a1b14',
  }),
  Object.freeze({
    id: 1,
    code: 'ZONE 02',
    name: 'ORBITAL METROPOLIS',
    cnName: '轨道城霓虹',
    startDist: 800,
    skyTop: '#050714',
    skyMid: '#1c0e38',
    skyHorizon: '#e11d74',
    sunTop: '#ffd6ec',
    sunMid: '#ff4fa3',
    sunBot: '#9d174d',
    neonPrimary: '#22d3ee',
    neonSecondary: '#f43f5e',
    trackTint: '#0b0d18',
    megaBody: '#0a0820',
    megaWindow: '#f43f5e',
    keyColor: '#ff7ab8',
    keyIntensity: 2.25,
    fillColor: '#22d3ee',
    fillIntensity: 1.1,
    hemiSky: '#1c0e38',
    hemiGround: '#2a0a1e',
    hemiIntensity: 0.52,
    exposure: 1.0,
    fogColor: '#3a0b24',
  }),
  Object.freeze({
    id: 2,
    code: 'ZONE 03',
    name: 'WARP ABYSS',
    cnName: '曲速星渊',
    startDist: 1800,
    skyTop: '#03050d',
    skyMid: '#0c1d3d',
    skyHorizon: '#93e5ff',
    sunTop: '#e0f7ff',
    sunMid: '#93e5ff',
    sunBot: '#3b82f6',
    neonPrimary: '#93e5ff',
    neonSecondary: '#5eead4',
    trackTint: '#080b14',
    megaBody: '#060a18',
    megaWindow: '#93e5ff',
    keyColor: '#cfefff',
    keyIntensity: 2.4,
    fillColor: '#3b6bff',
    fillIntensity: 1.0,
    hemiSky: '#0c1d3d',
    hemiGround: '#05070f',
    hemiIntensity: 0.44,
    exposure: 0.96,
    fogColor: '#0e283b',
  }),
]);

/** 根据累计行驶里程计算当前空域索引与跨 120m 的平滑过渡权重 */
export function computeZoneBlend(distance) {
  const d = Math.max(0, Number(distance) || 0);
  const transitionLen = 120;
  if (d < 800 - transitionLen) {
    return { fromIdx: 0, toIdx: 0, t: 0, displayIdx: 0 };
  }
  if (d < 800) {
    const u = (d - (800 - transitionLen)) / transitionLen;
    return { fromIdx: 0, toIdx: 1, t: u * u * (3 - 2 * u), displayIdx: u > 0.5 ? 1 : 0 };
  }
  if (d < 1800 - transitionLen) {
    return { fromIdx: 1, toIdx: 1, t: 0, displayIdx: 1 };
  }
  if (d < 1800) {
    const u = (d - (1800 - transitionLen)) / transitionLen;
    return { fromIdx: 1, toIdx: 2, t: u * u * (3 - 2 * u), displayIdx: u > 0.5 ? 2 : 1 };
  }
  // 超过 3000m 后在三大空域间做平滑大循环
  const cycleDist = d - 1800;
  const segLen = 1200;
  const phase = Math.floor(cycleDist / segLen) % 3;
  const inSeg = cycleDist % segLen;
  const curIdx = (2 + phase) % 3;
  const nextIdx = (curIdx + 1) % 3;
  if (inSeg < segLen - transitionLen) {
    return { fromIdx: curIdx, toIdx: curIdx, t: 0, displayIdx: curIdx };
  }
  const u = (inSeg - (segLen - transitionLen)) / transitionLen;
  return { fromIdx: curIdx, toIdx: nextIdx, t: u * u * (3 - 2 * u), displayIdx: u > 0.5 ? nextIdx : curIdx };
}

/** 十六进制颜色转归一化 sRGB 三元组（0..1） */
export function hexToRgb01(hex) {
  const clean = String(hex).replace('#', '');
  const n = parseInt(clean, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** 单通道 sRGB 转线性空间（精确 IEC 61966-2-1 分段） */
export function srgbChannelToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** 十六进制 sRGB 颜色转真线性 RGB 三元组 */
export function hexToLinearRgb(hex) {
  const [r, g, b] = hexToRgb01(hex);
  return [srgbChannelToLinear(r), srgbChannelToLinear(g), srgbChannelToLinear(b)];
}

/** 兼容初代（schema v1）存档字段并升迁至 V2 结构 */
export function migrateSaveState(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const craftId = typeof src.selectedCraft === 'string' && CRAFTS[src.selectedCraft]
    ? src.selectedCraft
    : 'interceptor';
  return {
    schemaVersion: 2,
    bestScore: Math.max(0, Math.floor(Number(src.bestScore) || 0)),
    bestDistance: Math.max(0, Math.floor(Number(src.bestDistance ?? src.lastDistance) || 0)),
    totalCrystals: Math.max(0, Math.floor(Number(src.totalCrystals) || 0)),
    bestNearMisses: Math.max(0, Math.floor(Number(src.bestNearMisses) || 0)),
    bestCombo: Math.max(1, Math.floor(Number(src.bestCombo) || 1)),
    selectedCraft: craftId,
  };
}
