/**
 * 重力迷宫滚球公共硬尺度、三主题书桌配色、三材质滚珠配方与存档标准化模块（零外部依赖）。
 */

export const FIXED_DT = 1 / 120;
export const MAX_FRAME_DT = 0.033;

// 万向木盒与内板精密工艺硬尺度（单位：米）
export const BOARD_W = 12.0;
export const BOARD_H = 9.0;
export const HALF_W = BOARD_W * 0.5;
export const HALF_H = BOARD_H * 0.5;
export const DECK_THICK = 0.55;

export const OUTER_W = 14.8;
export const OUTER_H = 11.4;
export const OUTER_DEPTH = 1.45;
export const WALL_THICK = 0.42;
export const WALL_HEIGHT = 0.72;
export const WALL_BEVEL = 0.05;

export const BALL_R = 0.36;
export const HOLE_R = 0.44;
export const HOLE_DEPTH = 1.15;
export const GOAL_R = 0.48;
export const PAD_R = 0.34;
export const BUMPER_R = 0.34;
export const COIN_R = 0.28;
export const KEY_R = 0.36;

// 物理倾角限幅与动力学常数
export const MAX_TILT_RAD = (11.5 * Math.PI) / 180; // ±11.5°
export const GRAVITY_EFF = 24.0;
export const ROLL_DAMPING = 1.32;
export const WALL_RESTITUTION = 0.36;
export const BUMPER_RESTITUTION = 0.85;
export const BUMPER_MIN_BOUNCE = 3.25;
export const KNOB_GEAR_RATIO = 8.0; // 旋钮转角 = 倾角 × 8

// 双轨悬桥几何与物理半容差
export const BRIDGE_RAIL_HALF_SPAN = 0.24; // 滚球落入两轨居中带容差
export const BRIDGE_LIFT_Y = 0.14;
export const BRIDGE_GROOVE_K = 14.0;

// 3 种可切滚珠材质定义
export const MARBLE_PRESETS = Object.freeze({
  chrome: {
    id: 'chrome',
    name: '拉丝铬钢',
    swatch: '#e5e9ef',
    color: '#edf0f5',
    metalness: 0.98,
    roughness: 0.08,
    clearcoat: 0.18,
    envInt: 1.25,
    hitBright: 1.0,
  },
  brass: {
    id: 'brass',
    name: '暖金黄铜',
    swatch: '#dfb358',
    color: '#e6bc66',
    metalness: 0.94,
    roughness: 0.20,
    clearcoat: 0.18,
    envInt: 1.15,
    hitBright: 0.88,
  },
  obsidian: {
    id: 'obsidian',
    name: '墨玉黑曜',
    swatch: '#233238',
    color: '#1b212b',
    metalness: 0.06,
    roughness: 0.07,
    clearcoat: 1.0,
    envInt: 1.18,
    hitBright: 1.12,
  },
});

export const MARBLE_ORDER = Object.freeze(['chrome', 'brass', 'obsidian']);

/** 解析 HEX 为 [0,1] sRGB 三元组 */
export function hexToSrgb01(hex) {
  const n = parseInt(String(hex).replace('#', ''), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

// 三主题显示空间书桌与常驻灯光规格（浅色清透 5500K / 羊皮纸琥珀 4200K / 深夜台灯光池 3:1 + 冷蓝轮廓）
export const THEME_DESK_SPECS = Object.freeze({
  light: {
    id: 'light',
    deskTop: hexToSrgb01('#f6f3ec'),
    deskMid: hexToSrgb01('#eee9dc'),
    deskBot: hexToSrgb01('#e2dac8'),
    lampCol: hexToSrgb01('#fff4e4'),
    lampInt: 2.10,
    spotInt: 0.0,
    hemiSky: hexToSrgb01('#eee3cc'),
    hemiGnd: hexToSrgb01('#9e8869'),
    hemiInt: 0.64,
    rimCol: hexToSrgb01('#a6c2df'),
    rimInt: 0.22,
    portalLightInt: 0.45,
    envInt: 0.84,
    exposure: 1.04,
    bloomStrength: 0.0,
    bloomThreshold: 1.18,
    paperGrain: 0.85,
    isDark: false,
  },
  warm_beige: {
    id: 'warm_beige',
    deskTop: hexToSrgb01('#efdfb6'),
    deskMid: hexToSrgb01('#e2c991'),
    deskBot: hexToSrgb01('#cca96a'),
    lampCol: hexToSrgb01('#ffc97c'),
    lampInt: 2.20,
    spotInt: 0.0,
    hemiSky: hexToSrgb01('#ebd4a4'),
    hemiGnd: hexToSrgb01('#8c6738'),
    hemiInt: 0.58,
    rimCol: hexToSrgb01('#d1b184'),
    rimInt: 0.20,
    portalLightInt: 0.50,
    envInt: 0.76,
    exposure: 0.98,
    bloomStrength: 0.0,
    bloomThreshold: 1.18,
    paperGrain: 1.0,
    isDark: false,
  },
  dark: {
    id: 'dark',
    deskTop: hexToSrgb01('#161822'),
    deskMid: hexToSrgb01('#10121a'),
    deskBot: hexToSrgb01('#08090e'),
    lampCol: hexToSrgb01('#ffcf8a'),
    lampInt: 0.42,
    spotInt: 215.0,
    hemiSky: hexToSrgb01('#54688c'),
    hemiGnd: hexToSrgb01('#1a140f'),
    hemiInt: 0.22,
    rimCol: hexToSrgb01('#8fb4ff'),
    rimInt: 2.55,
    portalLightInt: 1.55,
    envInt: 0.28,
    exposure: 0.88,
    bloomStrength: 0.30,
    bloomThreshold: 0.82,
    paperGrain: 0.14,
    isDark: true,
  },
});

/** 创建默认 8 关三星存档结构 */
export function createDefaultSaveState() {
  return {
    version: 2,
    unlockedLevel: 1,
    bestScore: 0,
    lastLevel: 1,
    marbleId: 'chrome',
    starsByLevel: {},
    bestTimeByLevel: {},
  };
}

/** 标准化存档数据并将低版本 5 关存档无损兼容至 8 关三星结构 */
export function migrateSaveState(raw, totalLevels = 8) {
  const base = createDefaultSaveState();
  if (!raw || typeof raw !== 'object') return base;
  const clampInt = (v, lo, hi, fb) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.floor(n))) : fb;
  };
  const stars = {};
  if (raw.starsByLevel && typeof raw.starsByLevel === 'object') {
    for (const [k, v] of Object.entries(raw.starsByLevel)) {
      const idx = clampInt(k, 1, totalLevels, 0);
      const st = clampInt(v, 0, 3, 0);
      if (idx > 0 && st > 0) stars[String(idx)] = st;
    }
  }
  const bestTime = {};
  if (raw.bestTimeByLevel && typeof raw.bestTimeByLevel === 'object') {
    for (const [k, v] of Object.entries(raw.bestTimeByLevel)) {
      const idx = clampInt(k, 1, totalLevels, 0);
      const sec = Number(v);
      if (idx > 0 && Number.isFinite(sec) && sec > 0 && sec < 9999) {
        bestTime[String(idx)] = Number(sec.toFixed(2));
      }
    }
  }
  const unlocked = clampInt(raw.unlockedLevel, 1, totalLevels, 1);
  const lastLvl = clampInt(raw.lastLevel, 1, unlocked, 1);
  const mid = typeof raw.marbleId === 'string' && MARBLE_PRESETS[raw.marbleId] ? raw.marbleId : base.marbleId;
  return {
    version: 2,
    unlockedLevel: unlocked,
    bestScore: clampInt(raw.bestScore, 0, 9999999, 0),
    lastLevel: lastLvl,
    marbleId: mid,
    starsByLevel: stars,
    bestTimeByLevel: bestTime,
  };
}
