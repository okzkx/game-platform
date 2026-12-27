/**
 * L0 零外部依赖核心常量、Chiaroscuro 精确色板、地牢尺度、怪物/强化配置与纯数学工具
 * 职责边界：严禁导入 three 或访问 DOM，保证 dungeonGenerator 与 dungeonSim 可脱离浏览器直接 Node 压测。
 */

/** 空间与碰撞硬尺度锚点（单位：米） */
export const DUNGEON_DIMS = Object.freeze({
  gridW: 36,
  gridH: 36,
  tileSize: 2.0,
  wallHeight: 2.6,
  heroHeight: 1.45,
  heroRadius: 0.42,
  torchRadiusBase: 9.5,
  torchRadiusBurst: 18.0,
  brazierRadius: 7.4,
});

/** 地牢网格瓦片枚举 */
export const TILE = Object.freeze({
  VOID: 0,
  FLOOR: 1,
  WALL: 2,
  SPIKE: 3,
  STAIRS: 4,
});

/** 战争迷雾三态枚举 */
export const FOG = Object.freeze({
  UNSEEN: 0,
  EXPLORED: 1,
  VISIBLE: 2,
});

/** 固定主循环单帧最大 dt 钳位（保证 60–240Hz 数值稳定） */
export const MAX_FRAME_DT = 0.033;

/** 精确 Chiaroscuro 暗黑单火把色板（严守 #050508 虚空黑 + <=0.18 冷灰蓝弱环境光） */
export const PALETTE = Object.freeze({
  voidBlack: 0x050508,
  voidBlackHex: '#050508',
  ambientCold: 0x141926,
  ambientIntensity: 0.14,
  rimCold: 0x3a4a6e,
  rimIntensity: 0.34,
  torchCore: 0xff8b33,
  torchBurst: 0xffd070,
  brazierWarm: 0xff7a2a,
  skeletonEye: 0x52ff8a,
  slimeShell: 0x1f8a45,
  slimeCore: 0x3ce86b,
  chestGold: 0xf2bd49,
  spikeWarn: 0xff384c,
  mageRobe: 0x1a1424,
  mageOrb: 0xb84dff,
  stairsBlue: 0x3d7bff,
  heroArmor: 0x4a4f5a,
  heroCape: 0x6b1d24,
});

/** 勇者动作、三段新月剑气、翻滚、火把爆燃与药水核心数值 */
export const COMBAT_CFG = Object.freeze({
  heroMaxHp: 100,
  heroMaxStamina: 100,
  staminaRegenPerSec: 28,
  heroMoveSpeed: 6.2,
  dashSpeed: 13.8,
  dashDuration: 0.24,
  dashInvulnDuration: 0.28,
  dashStaminaCost: 26,
  dashCooldown: 0.55,
  hitstopSec: 0.035,
  combo3HitstopSec: 0.055,
  burstCooldown: 7.5,
  burstAttackSec: 0.12,
  burstHoldSec: 0.62,
  burstDecayTau: 1.35,
  burstDamage: 32,
  burstRadius: 6.4,
  burstKnockback: 11.0,
  potionHeal: 42,
  potionCooldown: 0.6,
  idleHandbackSec: 6.0,
  comboWindowSec: 0.62,
  slashStages: [
    { duration: 0.16, arcRad: (110 * Math.PI) / 180, range: 2.15, damage: 22, knockback: 4.5, tiltRad: 0.0, dirSign: 1 },
    { duration: 0.16, arcRad: (125 * Math.PI) / 180, range: 2.25, damage: 26, knockback: 5.2, tiltRad: 0.26, dirSign: -1 },
    { duration: 0.24, arcRad: (300 * Math.PI) / 180, range: 2.75, damage: 40, knockback: 8.2, tiltRad: 0.08, dirSign: 1 },
  ],
});

/** 三类差异化地牢怪物配置（第 2 层起解锁暗影法师） */
export const MONSTER_DEFS = Object.freeze({
  skeleton: {
    id: 'skeleton',
    nameZh: '骷髅剑士',
    hp: 58,
    speed: 3.1,
    radius: 0.44,
    aggroRange: 9.2,
    attackRange: 1.95,
    windupSec: 0.62,
    recoverSec: 0.68,
    damage: 14,
    score: 120,
    goldMin: 8,
    goldMax: 16,
  },
  slime: {
    id: 'slime',
    nameZh: '荧光史莱姆',
    hp: 46,
    speed: 2.4,
    radius: 0.46,
    aggroRange: 8.6,
    attackRange: 4.2,
    windupSec: 0.56,
    leapSec: 0.42,
    recoverSec: 0.72,
    damage: 12,
    score: 100,
    goldMin: 6,
    goldMax: 13,
  },
  mage: {
    id: 'mage',
    nameZh: '暗影法师',
    hp: 52,
    speed: 2.25,
    radius: 0.44,
    aggroRange: 11.5,
    preferredDist: 6.4,
    attackRange: 10.2,
    windupSec: 0.78,
    recoverSec: 1.35,
    damage: 16,
    orbSpeed: 5.4,
    orbRadius: 0.34,
    score: 180,
    goldMin: 14,
    goldMax: 24,
  },
});

/** 4 项肉鸽三选一强化词条 */
export const UPGRADE_DEFS = Object.freeze([
  {
    id: 'torch_burn',
    name: '圣油灼焰',
    tag: '火把 + 灼烧',
    rarity: 'epic',
    desc: '火把照亮半径 +2.2m，爆燃与挥砍附加持续炽金灼烧伤害',
  },
  {
    id: 'wide_blade',
    name: '月弧宽刃',
    tag: '剑气增幅',
    rarity: 'rare',
    desc: '三段新月剑气半径 +22%、基础伤害 +25% 且暴击率提升',
  },
  {
    id: 'gale_dash',
    name: '疾风影步',
    tag: '疾风连闪',
    rarity: 'rare',
    desc: '翻滚耐力消耗降低 35%、冷却缩短 30%，移动速度提升 14%',
  },
  {
    id: 'vamp_charm',
    name: '噬魂血符',
    tag: '吸血护符',
    rarity: 'legendary',
    desc: '最大生命 +25 并立即回血，每次击杀回复 10 点生命与耐力',
  },
]);

/** 周期地刺陷阱节奏（单位：秒） */
export const SPIKE_CYCLE = Object.freeze({
  period: 3.4,
  warnStart: 1.7,
  upStart: 2.55,
  downStart: 3.12,
  damage: 16,
});

export function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function smoothstep(edge0, edge1, x) {
  if (edge0 > edge1) {
    const t = clamp((x - edge1) / Math.max(1e-6, edge0 - edge1), 0, 1);
    return 1 - t * t * (3 - 2 * t);
  }
  const t = clamp((x - edge0) / Math.max(1e-6, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function expDampFactor(lambda, dt) {
  return 1 - Math.exp(-lambda * Math.max(0, dt));
}

export function normalizeAngle(rad) {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function lerpAngle(a, b, t) {
  return a + normalizeAngle(b - a) * t;
}

export function gridToWorld(g) {
  return (g + 0.5) * DUNGEON_DIMS.tileSize;
}

export function worldToGrid(w) {
  return Math.floor(w / DUNGEON_DIMS.tileSize);
}

/** 确定性伪随机数生成器（Mulberry32） */
export function createMulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
