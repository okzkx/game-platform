/**
 * 浮空积木塔公共常量、硬尺度锚点、四套艺术建筑色带与存档标准化模块（零外部依赖）。
 */

export const FIXED_DT = 1 / 120;
export const MAX_FRAME_DT = 0.033;

// 建筑切片与云岛基座硬尺度（单位：米）
export const INIT_SIZE = 3.60;
export const MIN_SLAB_SIZE = 0.06;
export const BLOCK_HEIGHT = 0.58;
export const BEVEL_SIZE = 0.045;
export const ISLAND_WIDTH = 5.40;
export const ISLAND_PLINTH_H = 0.42;
export const ISLAND_CONE_DEPTH = 2.80;
export const SWING_SPAN = 4.45;

// 正交等距 45° 基准视角锚点与窄屏最小水平半宽（保证 360–412px 竖屏 ±4.45 极限滑幅与安全边距零裁切）
export const ORTHO_BASE_FRUSTUM = 10.5;
export const MIN_ORTHO_HALF_W = 8.45;
export const CAM_BASE_AZIMUTH = Math.PI * 0.25;
export const CAM_BASE_ELEVATION = Math.atan(0.92 / Math.SQRT2); // ≈ 33.04°
export const CAM_ORBIT_RADIUS = 36.0;

// 三档精准判定、5 连拓宽与 8 连黄金共鸣参数
export const PERFECT_EPS = 0.13;
export const GREAT_EPS = 0.26;
export const WIDEN_STREAK_STEP = 5;
export const WIDEN_AMOUNT = 0.24;
export const FEVER_STREAK_MIN = 8;
export const FEVER_RAMP_UP_SEC = 0.35;
export const FEVER_DECAY_SEC = 0.60;
export const MILESTONE_INTERVAL = 5;
export const SQUASH_DURATION = 0.42;
export const DEBRIS_GRAVITY = 21.0;

// 四重海拔区段定义
export const ALTITUDE_ZONES = Object.freeze([
  { id: 'morning', label: '晨光暖纸', minLayer: 0, maxLayer: 15 },
  { id: 'apricot', label: '杏桃云海', minLayer: 16, maxLayer: 30 },
  { id: 'dusk', label: '暮紫天灯', minLayer: 31, maxLayer: 48 },
  { id: 'aurora', label: '极光星穹', minLayer: 49, maxLayer: 999 },
]);

// 四套低饱和手账漆艺建筑色带（全段 S>=26% 防发灰，午夜星阁锁定冷色系将暖金专留拱窗与天灯）
export const PALETTES = Object.freeze({
  terracotta: {
    id: 'terracotta',
    name: '暖纸釉陶',
    swatch: '#d97757',
    stops: ['#d97757', '#e3ab58', '#7da68a', '#5d8ca8', '#a37a9c'],
  },
  celadon: {
    id: 'celadon',
    name: '青瓷云水',
    swatch: '#4f8a96',
    stops: ['#76b5ad', '#4c8896', '#a8c3ae', '#49668a', '#6495a3'],
  },
  ukiyo: {
    id: 'ukiyo',
    name: '浮世日落',
    swatch: '#d96459',
    stops: ['#d96459', '#eb9d56', '#d47c99', '#525e8f', '#c87062'],
  },
  nocturne: {
    id: 'nocturne',
    name: '午夜星阁',
    swatch: '#5d6ea3',
    stops: ['#8f9ec9', '#5d6ea3', '#7782b8', '#4b5b8c', '#6879ad'],
  },
});

export const PALETTE_ORDER = Object.freeze(['terracotta', 'celadon', 'ukiyo', 'nocturne']);

/** 解析 HEX 为 [0,1] sRGB 三元组 */
export function hexToSrgb01(hex) {
  const n = parseInt(String(hex).replace('#', ''), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** 创建默认持久化档案结构 */
export function createDefaultSaveState() {
  return {
    version: 2,
    bestLayers: 0,
    bestScore: 0,
    bestStreak: 0,
    paletteId: 'terracotta',
    showGuide: false,
  };
}

/** 标准化读取到的存档对象，对缺省字段补齐安全初值并防非法色带键 */
export function migrateSaveState(raw) {
  const base = createDefaultSaveState();
  if (!raw || typeof raw !== 'object') return base;
  const num = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Math.floor(Number(v))) : 0);
  const pid = typeof raw.paletteId === 'string' && PALETTES[raw.paletteId] ? raw.paletteId : base.paletteId;
  return {
    version: 2,
    bestLayers: num(raw.bestLayers),
    bestScore: num(raw.bestScore),
    bestStreak: num(raw.bestStreak),
    paletteId: pid,
    showGuide: Boolean(raw.showGuide),
  };
}
