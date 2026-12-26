/**
 * L0 共享运动学常量、机位摄影预设与存档版本配置（零外部库）
 * 职责边界：为相机、着色器步进与持久化存档提供单一真值来源。
 */

export const STORAGE_KEY = 'gp_pelican_sdf_v1';
export const SCHEMA_VERSION = 1;

/** 轮地与曲柄传动常量（与 GLSL 着色器严格共享数值，确保 v = ω * R 恒等） */
export const KINEMATICS = {
  WHEEL_RADIUS: 0.44,
  CRANK_RADIUS: 0.16,
  GEAR_RATIO: 1.5,
  BASE_WHEEL_OMEGA: 3.6, // 1.00× 转速下车轮角速度 (rad/s)，线速度 v = 1.584 m/s
  MIN_SPEED: 0.0,
  MAX_SPEED: 2.5,
  FOV_DEG: 38.0,
  PRINCIPAL_SHIFT_X: 0.055, // 宽屏下略向左移雕塑重心避让右下调试胶囊，窄屏归 0
};

/** 4 个基准摄影检视机位（单位：度 / 世界米） */
export const CAMERA_PRESETS = [
  {
    id: 'classic_34',
    label: '3/4 经典',
    azDeg: 32.0,
    elDeg: 16.0,
    dist: 3.35,
    target: [-0.02, 0.92, 0.0],
  },
  {
    id: 'side_right',
    label: '正右侧',
    azDeg: 0.0,
    elDeg: 7.0,
    dist: 3.45,
    target: [-0.02, 0.88, 0.0],
  },
  {
    id: 'pedal_ik',
    label: '脚踏 IK',
    azDeg: 26.0,
    elDeg: 14.0,
    dist: 2.05,
    target: [-0.1, 0.54, 0.05],
  },
  {
    id: 'beak_sss',
    label: '鸟喙 SSS',
    azDeg: 38.0,
    elDeg: 10.0,
    dist: 2.0,
    target: [0.21, 1.66, 0.0],
  },
];

export const DEBUG_VIEWS = [
  { id: 0, key: 'final', label: '最终成片' },
  { id: 1, key: 'normals', label: '法线视图' },
  { id: 2, key: 'isolines', label: '等高线' },
  { id: 3, key: 'heatmap', label: '步进热力' },
];

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}
