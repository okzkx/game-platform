/**
 * 《星际棱镜弹球 V2》L0 公共常量与色板配置（零外部依赖，可由 Node 离线直跑）
 * 统一定义光学实验台硬尺度、CCD 子步参数、5 类晶砖、6 种胶囊与存档迁移逻辑。
 */

export const FIXED_DT = 1 / 120;
export const MAX_FRAME_DT = 0.033;
export const MAX_BALLS = 9;
export const MAX_BRICKS = 112;
export const MAX_BUMPERS = 10;
export const MAX_CAPSULES = 16;
export const MAX_LASERS = 24;
export const MAX_SPLIT_BEAMS = 16;
export const MAX_HAZARDS = 12;
export const MAX_RIPPLES = 8;
export const LIGHT_POOL_SIZE = 4;

// 球场净尺度与核心硬锚点（单位：米）
export const ARENA_WIDTH = 14.4;
export const ARENA_DEPTH = 18.6;
export const ARENA_HALF_W = ARENA_WIDTH * 0.5;   // 7.20
export const ARENA_HALF_D = ARENA_DEPTH * 0.5;   // 9.30
export const BALL_RADIUS = 0.34;
export const BALL_Y = 0.42;

export const PADDLE_Z = 7.70;
export const PADDLE_BASE_WIDTH = 3.20;
export const PADDLE_WIDE_WIDTH = 4.80;
export const PADDLE_WING_WIDTH = 0.80;           // 每侧机械滑出光翼宽度
export const PADDLE_DEPTH = 0.62;
export const PADDLE_HEIGHT = 0.46;
export const PADDLE_Y = 0.34;
export const PADDLE_PULSE_LUNGE = 0.35;          // 能量猛击前推距离

export const BRICK_WIDTH = 1.56;
export const BRICK_HEIGHT = 0.62;
export const BRICK_DEPTH = 0.78;
export const BRICK_BEVEL = 0.09;
export const BUMPER_RADIUS = 0.50;
export const BUMPER_HEIGHT = 0.72;

// 镜头横屏基准锚点（俯角约 54.7°，台体占画幅高约 76%）
export const CAM_BASE_FOV = 46;
export const CAM_BASE_Y = 19.2;
export const CAM_BASE_Z = 14.4;
export const CAM_LOOK_Z = 0.80;

// 球速与控球手感参数
export const BASE_BALL_SPEED = 11.6;
export const WAVE_SPEED_STEP = 0.40;
export const MAX_BASE_SPEED = 16.4;
export const MAX_BALL_SPEED = 21.5;
export const PULSE_FIRE_SPEED_MULT = 1.25;
export const CHRONO_SLOW_FACTOR = 0.65;

export const PULSE_COOLDOWN = 1.80;
export const PULSE_WINDOW = 0.090;               // 黄金猛击双向 ±90ms 判定窗
export const PULSE_FIRE_DURATION = 2.20;         // 炽金贯穿火球持续时间
export const PULSE_HITSTOP_SEC = 0.030;          // 30ms 打击顿帧
export const SUPERNOVA_RADIUS = 3.40;            // 超新星十字+圆域连爆半径
export const DEADLOCK_TIME_SEC = 12.0;           // 防横跳死锁计时上限
export const SHALLOW_ANGLE_LIMIT = 0.19;         // |vz| / speed 过浅阈值

export const MAX_LIVES = 5;
export const INITIAL_LIVES = 3;
export const MAX_COMBO_MULT = 10;

// 砖块类型枚举
export const BRICK_KIND = Object.freeze({
  STANDARD: 0,
  TITANIUM: 1,
  SPLITTER: 2,
  SUPERNOVA: 3,
});

// 四光谱晶砖色板（HEX）
export const SPECTRAL_HEX = Object.freeze([
  '#8b5cf6', // 0 极光紫
  '#22d3ee', // 1 电光青
  '#10b981', // 2 翡翠绿
  '#f59e0b', // 3 琥珀金
]);

// 6 种能量胶囊定义
export const CAPSULE_TYPES = Object.freeze({
  WIDE: { id: 'WIDE', label: '青翼宽板', short: 'WIDE', duration: 14.0, color: '#22d3ee' },
  MULTI: { id: 'MULTI', label: '三球分裂', short: 'MULTI', duration: 0, color: '#f59e0b' },
  MAGNET: { id: 'MAGNET', label: '蓝磁吸附', short: 'MAGNET', duration: 12.0, color: '#38bdf8' },
  LASER: { id: 'LASER', label: '双联激光', short: 'LASER', duration: 10.0, color: '#ff4d4f' },
  PIERCE: { id: 'PIERCE', label: '星穹穿透', short: 'PIERCE', duration: 7.0, color: '#c084fc' },
  SLOW: { id: 'SLOW', label: '时光缓流', short: 'SLOW', duration: 9.0, color: '#34d399' },
});

export const CAPSULE_ORDER = Object.freeze(['WIDE', 'MULTI', 'MAGNET', 'LASER', 'PIERCE', 'SLOW']);

// 棱镜哨兵 Boss 量化尺度（护盾椭球半轴比 1.92m 扇叶外包络外扩 17.7% >= 12%，C05）
export const BOSS_CORE_RADIUS = 0.88;
export const BOSS_ORBIT_RADIUS = 1.66;
export const BOSS_BLADE_HALF_W = 0.54;
export const BOSS_BLADE_HALF_D = 0.22;
export const BOSS_SHIELD_RX = 2.26;
export const BOSS_SHIELD_RY = 1.42;
export const BOSS_SHIELD_RZ = 2.26;
export const BOSS_DEATH_SLOWMO_SEC = 0.60;
export const BOSS_HAZARD_RADIUS = 0.28;
export const BOSS_HAZARD_SPEED = 5.6;

// 波次标题名称
export const WAVE_NAMES = Object.freeze([
  'TWIN WINGS',
  'SUPERNOVA HIVE',
  'PRISM SENTINEL',
  'BUMPER CORRIDOR',
  'MIRROR PRISMS',
  'DUAL SENTINEL',
]);

// 主题微调参数（保持深空星云主调的同时适配平台三主题边缘对比）
export const THEME_PROFILES = Object.freeze({
  light: { exposureBias: 0.03, nebulaLift: 0.025, hudBorder: 'rgba(139, 92, 246, 0.36)' },
  warm_beige: { exposureBias: 0.02, nebulaLift: 0.018, hudBorder: 'rgba(245, 158, 11, 0.36)' },
  dark: { exposureBias: 0.0, nebulaLift: 0.0, hudBorder: 'rgba(56, 189, 248, 0.34)' },
});

/** 将 sRGB HEX 转为 [0,1] sRGB 三元组（供显示空间着色器使用） */
export function hexToSrgb01(hex) {
  const clean = String(hex).replace('#', '');
  const n = parseInt(clean, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** 单通道 sRGB 转真线性 RGB（C07：防止自定义 Shader 泛白失色） */
export function srgbChannelToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** 将 HEX 转为真线性 RGB 三元组 */
export function hexToLinearRgb(hex) {
  const s = hexToSrgb01(hex);
  return [
    srgbChannelToLinear(s[0]),
    srgbChannelToLinear(s[1]),
    srgbChannelToLinear(s[2]),
  ];
}

// 预解析线性色表，避免热循环逐帧解析字符串
export const LINEAR_COLORS = Object.freeze({
  spectral: SPECTRAL_HEX.map(hexToLinearRgb),
  cyan: hexToLinearRgb('#22d3ee'),
  iceCyan: hexToLinearRgb('#a5f3fc'),
  titanium: hexToLinearRgb('#f8fafc'),
  gold: hexToLinearRgb('#ffd166'),
  fireOrange: hexToLinearRgb('#ff6b2b'),
  crimson: hexToLinearRgb('#ff4d4f'),
  violet: hexToLinearRgb('#c084fc'),
  emerald: hexToLinearRgb('#34d399'),
});

/** 创建默认 v2 持久化档案 */
export function createDefaultSaveState() {
  return {
    version: 2,
    bestScore: 0,
    maxWave: 1,
    maxCombo: 1,
    totalBricks: 0,
    bossesDefeated: 0,
  };
}

/** 迁移并安全合并存档（兼容初代仅含 bestScore/maxWave 的旧结构，绝不倒退历史纪录） */
export function migrateSaveState(raw) {
  const base = createDefaultSaveState();
  if (!raw || typeof raw !== 'object') return base;
  const num = (v, fallback = 0) => (Number.isFinite(Number(v)) ? Math.max(0, Math.floor(Number(v))) : fallback);
  return {
    version: 2,
    bestScore: num(raw.bestScore, 0),
    maxWave: Math.max(1, num(raw.maxWave, 1)),
    maxCombo: Math.max(1, num(raw.maxCombo, 1)),
    totalBricks: num(raw.totalBricks, 0),
    bossesDefeated: num(raw.bossesDefeated, 0),
  };
}
