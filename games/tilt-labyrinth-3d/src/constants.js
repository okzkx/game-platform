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
    swatch: '#dde5ef',
    color: '#e8eef5',
    metalness: 0.96,
    roughness: 0.09,
    clearcoat: 0.25,
    envInt: 1.25,
    hitBright: 1.0,
  },
  brass: {
    id: 'brass',
    name: '暖金黄铜',
    swatch: '#d9ad54',
    color: '#e5b963',
    metalness: 0.92,
    roughness: 0.22,
    clearcoat: 0.20,
    envInt: 1.12,
    hitBright: 0.88,
  },
  obsidian: {
    id: 'obsidian',
    name: '墨玉黑曜',
    swatch: '#233238',
    color: '#1c222d',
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

// 三主题显示空间书桌与常驻灯光规格（绕过 ACES 压灰 R4.2；深夜暖台灯+冷蓝轮廓 R4.4）
export const THEME_DESK_SPECS = Object.freeze({
  light: {
    id: 'light',
    deskTop: hexToSrgb01('#f7f1de'),
    deskMid: hexToSrgb01('#ece1c4'),
    deskBot: hexToSrgb01('#dfd0ab'),
    lampCol: hexToSrgb01('#ffdcaa'),
    lampInt: 2.35,
    hemiSky: hexToSrgb01('#fff6e2'),
    hemiGnd: hexToSrgb01('#b89a6a'),
    hemiInt: 0.82,
    rimCol: hexToSrgb01('#8fb4d9'),
    rimInt: 0.34,
    portalLightInt: 0.45,
    envInt: 0.90,
    exposure: 1.00,
    bloomStrength: 0.0,
    bloomThreshold: 1.15,
    paperGrain: 0.90,
    isDark: false,
  },
  warm_beige: {
    id: 'warm_beige',
    deskTop: hexToSrgb01('#f3e7c8'),
    deskMid: hexToSrgb01('#e5d2a7'),
    deskBot: hexToSrgb01('#d5be8b'),
    lampCol: hexToSrgb01('#ffd498'),
    lampInt: 2.25,
    hemiSky: hexToSrgb01('#faedd0'),
    hemiGnd: hexToSrgb01('#ad8c5c'),
    hemiInt: 0.78,
    rimCol: hexToSrgb01('#9bb5cf'),
    rimInt: 0.32,
    portalLightInt: 0.48,
    envInt: 0.85,
    exposure: 0.96,
    bloomStrength: 0.0,
    bloomThreshold: 1.15,
    paperGrain: 1.0,
    isDark: false,
  },
  dark: {
    id: 'dark',
    deskTop: hexToSrgb01('#1b1f2a'),
    deskMid: hexToSrgb01('#11141d'),
    deskBot: hexToSrgb01('#090b12'),
    lampCol: hexToSrgb01('#ffcf8a'),
    lampInt: 3.10,
    hemiSky: hexToSrgb01('#6a7ea8'),
    hemiGnd: hexToSrgb01('#1a1612'),
    hemiInt: 0.36,
    rimCol: hexToSrgb01('#94b9e6'),
    rimInt: 1.18,
    portalLightInt: 1.45,
    envInt: 0.56,
    exposure: 1.06,
    bloomStrength: 0.32,
    bloomThreshold: 0.85,
    paperGrain: 0.15,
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

/** 标准化与迁移初代 5 关存档（{ unlockedLevel, bestScore, lastLevel }）至 8 关三星结构 */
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
