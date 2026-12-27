/**
 * L0 零外部依赖基础常量、任务阶段刻度、ASDS 共享波浪姿态与纯数学库
 * 职责边界：严禁导入 three 或访问 DOM，保证纯 Float64 物理层 flightDynamics 可脱离浏览器直接 Node 单测；
 * 集中管理 19:1 箭体尺寸、LC-39A/ASDS 坐标、7 阶段时间表、四段大气色板与对数深度 GLSL 宏片段。
 */

/** 固定物理子步 1/120s（保证 1x/2x/4x 与 240Hz 下数值一致且防穿船） */
export const FIXED_DT = 1 / 120;

/** 主循环单帧最大壁钟 dt 钳制 */
export const MAX_FRAME_DT = 0.033;

/** 任务时间轴边界（总长 84.0s：T-10.0s 到 T+74.0s） */
export const MISSION_START_T = -10.0;
export const MISSION_END_T = 74.0;
export const MISSION_DURATION = MISSION_END_T - MISSION_START_T;

/** 真实工业比例锚点（单位：米，1 unit = 1 m） */
export const ROCKET_DIMS = Object.freeze({
  totalHeight: 70.0,
  diameter: 3.7,
  radius: 1.85,
  s1Length: 41.2,
  interstageLength: 5.5,
  s2Length: 10.2,
  fairingLength: 13.1,
  fairingRadius: 2.6,
  nozzleLength: 1.35,
  mvacNozzleLength: 3.0,
  footpadDrop: 2.1,
});

/** LC-39A 与大西洋 ASDS 无人回收船世界真值坐标（Float64 米制） */
export const SITE_COORDS = Object.freeze({
  padDeckY: 6.8,
  asdsX: 48000.0,
  asdsZ: 0.0,
  asdsDeckY: 3.2,
  asdsLength: 91.0,
  asdsWidth: 52.0,
  asdsFreeboard: 6.4,
  earthRadius: 3800000.0,
});

/** 7 大任务阶段刻度（点击底部时间轴或跳段时的权威时间锚点） */
export const STAGE_TIMELINE = Object.freeze([
  { id: 'IGNITION', label: 'IGNITION', labelZh: '点火蓄势', startT: -10.0, seekT: -6.0 },
  { id: 'LIFTOFF', label: 'LIFTOFF', labelZh: '离架升空', startT: 0.0, seekT: 2.6 },
  { id: 'MAX-Q', label: 'MAX-Q', labelZh: '最大动压', startT: 14.0, seekT: 18.2 },
  { id: 'MECO', label: 'MECO', labelZh: '主机关机', startT: 24.0, seekT: 32.0 },
  { id: 'SEP', label: 'SEP', labelZh: '级间分离', startT: 34.0, seekT: 36.4 },
  { id: 'ENTRY BURN', label: 'ENTRY', labelZh: '再入点火', startT: 46.0, seekT: 49.5 },
  { id: 'LANDING', label: 'LANDING', labelZh: '海上回收', startT: 60.0, seekT: 65.5 },
]);

/** 0→120 km 四段大气精确色板与关键火焰色 */
export const PALETTE = Object.freeze({
  skyGroundZenith: '#1b68c4',
  skyGroundMid: '#78bce8',
  skyGroundHorizon: '#d9edf7',
  skyStratZenith: '#0a2458',
  skyStratHorizon: '#16488f',
  skyMesoZenith: '#050a18',
  skyMesoHorizon: '#0c1e3d',
  skySpaceZenith: '#02040a',
  earthLimbBlue: '#4db8ff',
  plumeCore: '#fff8ea',
  plumeOrange: '#ff9438',
  mvacRedHot: '#ff4b1f',
  vacCyan: '#8ec8ff',
  vacViolet: '#a580ff',
});

/** 5 导演机位元数据 */
export const CAMERA_PRESETS = Object.freeze([
  { id: 1, key: '1', name: '发射台低仰角', shortName: '1 发射台', fov: 42 },
  { id: 2, key: '2', name: '长焦地面追踪', shortName: '2 长焦追踪', fov: 24 },
  { id: 3, key: '3', name: '箭体工程相机', shortName: '3 工程视角', fov: 58 },
  { id: 4, key: '4', name: '一级回收追踪', shortName: '4 回收追踪', fov: 38 },
  { id: 5, key: '5', name: '自由轨道环绕', shortName: '5 自由环绕', fov: 50 },
]);

/** 自定义 3D Shader 必须注入的对数深度顶点/片元片段（与 MeshStandardMaterial 深度严格对齐） */
export const LOGDEPTH_VERT_PARS = `
#include <common>
#include <logdepthbuf_pars_vertex>
`;

export const LOGDEPTH_VERT_MAIN = `
#include <logdepthbuf_vertex>
`;

export const LOGDEPTH_FRAG_PARS = `
#include <common>
#include <logdepthbuf_pars_fragment>
`;

export const LOGDEPTH_FRAG_MAIN = `
#include <logdepthbuf_fragment>
`;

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

/** 与帧率无关的指数阻尼因子（兼容 60Hz–240Hz） */
export function expDampFactor(lambda, dt) {
  return 1 - Math.exp(-lambda * Math.max(0, dt));
}

/** 确定性伪随机数生成器（Mulberry32），用于程序化纹理与确定性粒子种子 */
export function createRng(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * ASDS 无人回收船确定性海浪垂荡与纵横摇姿态契约（earthAndSites 与 falcon9Vehicle 共用，确保着陆后 4 脚垫零穿模零悬空）
 * @param {number} timeSec
 * @param {{ heave: number, rotX: number, rotZ: number }} out
 */
export function evalAsdsPose(timeSec, out) {
  out.heave = Math.sin(timeSec * 0.9) * 0.14;
  out.rotZ = Math.sin(timeSec * 0.72) * 0.009;
  out.rotX = Math.cos(timeSec * 0.58) * 0.007;
  return out;
}

/** 格式化任务计时器 T-00:10 / T+00:34 */
export function formatMissionClock(seconds) {
  const neg = seconds < -0.04;
  const abs = Math.max(0, Math.abs(seconds));
  const totalSec = neg ? Math.ceil(abs - 0.04) : Math.floor(abs + 0.001);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return `${neg ? 'T-' : 'T+'}${mm}:${ss}`;
}

/** 根据任务秒数解析所属 7 阶段索引 [0..6] */
export function getStageIndexForTime(missionTime) {
  for (let i = STAGE_TIMELINE.length - 1; i >= 0; i--) {
    if (missionTime >= STAGE_TIMELINE[i].startT - 1e-4) {
      return i;
    }
  }
  return 0;
}
