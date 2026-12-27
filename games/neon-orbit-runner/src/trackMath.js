/**
 * 《霓虹轨道冲刺 V2》L0 微弧磁浮轨道同源数学核。
 * CPU 与 GLSL 共享完全相同的波形参数与预取模相位（防万米 Float32 精度抖动），
 * 并严格保证 C01 有向曲率 κ 与路面内倾角 β 同号。
 */

const TAU = Math.PI * 2;

export const BEND_PARAMS = Object.freeze({
  ax1: 6.2,
  wx1: 0.0145,
  ax2: 2.1,
  wx2: 0.029,
  ay1: 2.6,
  wy1: 0.017,
  ay2: 0.95,
  wy2: 0.033,
  envScale: 85.0,
  bankGain: 4.2,
  maxBank: 0.16,
});

/**
 * 在 CPU 双精度上将累计里程预取模为四个 [0, 2π) 相位，
 * 供 CPU 实体变换与 GPU 顶点着色器同时消费，百公里零精度抖动。
 */
export function computeTrackPhases(scrollDist, out = { px1: 0, px2: 0, py1: 0, py2: 0 }) {
  const s = Number(scrollDist) || 0;
  out.px1 = ((s * BEND_PARAMS.wx1) % TAU + TAU) % TAU;
  out.px2 = ((s * BEND_PARAMS.wx2) % TAU + TAU) % TAU;
  out.py1 = ((s * BEND_PARAMS.wy1) % TAU + TAU) % TAU;
  out.py2 = ((s * BEND_PARAMS.wy2) % TAU + TAU) % TAU;
  return out;
}

const _tmpPhases = { px1: 0, px2: 0, py1: 0, py2: 0 };

/**
 * 计算 z 处（梭艇在 z=0，前方为 z<0）微弧磁轨的中心偏移、导数、
 * 有向水平曲率 curvatureX 以及严格同号的内倾角 bankAngle（C01）。
 */
export function sampleTrackBend(z, scrollDist, out = {}) {
  const p = computeTrackPhases(scrollDist, _tmpPhases);
  const { ax1, wx1, ax2, wx2, ay1, wy1, ay2, wy2, envScale, bankGain, maxBank } = BEND_PARAMS;

  const a1 = p.px1 - wx1 * z;
  const a2 = p.px2 - wx2 * z;
  const b1 = p.py1 - wy1 * z;
  const b2 = p.py2 - wy2 * z;

  const x0 = ax1 * Math.sin(p.px1) + ax2 * Math.sin(p.px2);
  const y0 = ay1 * Math.sin(p.py1) + ay2 * Math.cos(p.py2);
  const dx0 = -(ax1 * wx1 * Math.cos(p.px1) + ax2 * wx2 * Math.cos(p.px2));
  const dy0 = -ay1 * wy1 * Math.cos(p.py1) + ay2 * wy2 * Math.sin(p.py2);

  const xz = ax1 * Math.sin(a1) + ax2 * Math.sin(a2);
  const yz = ay1 * Math.sin(b1) + ay2 * Math.cos(b2);

  const u = z / envScale;
  const env = 1 / (1 + u * u);
  const dEnvDz = (-2 * u / envScale) * env * env;

  const rawDx = xz - x0 - z * dx0;
  const rawDy = yz - y0 - z * dy0;
  const dx = rawDx * env;
  const dy = rawDy * env;

  const dRawDx = -(ax1 * wx1 * Math.cos(a1) + ax2 * wx2 * Math.cos(a2)) - dx0;
  const dRawDy = -ay1 * wy1 * Math.cos(b1) + ay2 * wy2 * Math.sin(b2) - dy0;
  const slopeX = dRawDx * env + rawDx * dEnvDz;
  const slopeY = dRawDy * env + rawDy * dEnvDz;

  // 有向水平曲率 κ = ∂²X/∂z²；弯向右(+X)时 κ>0，内倾角 β>0(右低左高)，严格同号
  const curvatureX = -(ax1 * wx1 * wx1 * Math.sin(a1) + ax2 * wx2 * wx2 * Math.sin(a2));
  const rawBank = bankGain * curvatureX;
  const bankAngle = rawBank > maxBank ? maxBank : (rawBank < -maxBank ? -maxBank : rawBank);

  out.dx = dx;
  out.dy = dy;
  out.slopeX = slopeX;
  out.slopeY = slopeY;
  out.curvatureX = curvatureX;
  out.bankAngle = bankAngle;
  out.pitchAngle = Math.atan2(-slopeY, 1.0);
  return out;
}

const _bendScratch = {};

/**
 * 将轨道局部坐标 (xLocal, yLocal, z) 按与 GLSL 逐字一致的公式映射至世界坐标。
 */
export function trackLocalToWorld(xLocal, yLocal, z, scrollDist, outPos = { x: 0, y: 0, z: 0 }) {
  const b = sampleTrackBend(z, scrollDist, _bendScratch);
  const c = Math.cos(b.bankAngle);
  const s = Math.sin(b.bankAngle);
  outPos.x = b.dx + xLocal * c + yLocal * s;
  outPos.y = b.dy - xLocal * s + yLocal * c;
  outPos.z = z;
  return outPos;
}

/**
 * 与 CPU sampleTrackBend / trackLocalToWorld 逐字同源的 GLSL 顶点偏折代码片段（由 BEND_PARAMS 单源生成）。
 * uniform vec4 uTrackPhases = vec4(px1, px2, py1, py2)。
 */
export const TRACK_BEND_GLSL = /* glsl */ `
uniform vec4 uTrackPhases;

vec3 applyTrackBend(vec3 localPos, out float outBank) {
  float z = localPos.z;
  float px1 = uTrackPhases.x;
  float px2 = uTrackPhases.y;
  float py1 = uTrackPhases.z;
  float py2 = uTrackPhases.w;

  float ax1 = ${BEND_PARAMS.ax1.toFixed(4)};  float wx1 = ${BEND_PARAMS.wx1.toFixed(6)};
  float ax2 = ${BEND_PARAMS.ax2.toFixed(4)};  float wx2 = ${BEND_PARAMS.wx2.toFixed(6)};
  float ay1 = ${BEND_PARAMS.ay1.toFixed(4)};  float wy1 = ${BEND_PARAMS.wy1.toFixed(6)};
  float ay2 = ${BEND_PARAMS.ay2.toFixed(4)};  float wy2 = ${BEND_PARAMS.wy2.toFixed(6)};

  float a1 = px1 - wx1 * z;
  float a2 = px2 - wx2 * z;
  float b1 = py1 - wy1 * z;
  float b2 = py2 - wy2 * z;

  float x0 = ax1 * sin(px1) + ax2 * sin(px2);
  float y0 = ay1 * sin(py1) + ay2 * cos(py2);
  float dx0 = -(ax1 * wx1 * cos(px1) + ax2 * wx2 * cos(px2));
  float dy0 = -ay1 * wy1 * cos(py1) + ay2 * wy2 * sin(py2);

  float xz = ax1 * sin(a1) + ax2 * sin(a2);
  float yz = ay1 * sin(b1) + ay2 * cos(b2);

  float u = z / ${BEND_PARAMS.envScale.toFixed(2)};
  float env = 1.0 / (1.0 + u * u);

  float dx = (xz - x0 - z * dx0) * env;
  float dy = (yz - y0 - z * dy0) * env;

  float curvatureX = -(ax1 * wx1 * wx1 * sin(a1) + ax2 * wx2 * wx2 * sin(a2));
  outBank = clamp(${BEND_PARAMS.bankGain.toFixed(3)} * curvatureX, -${BEND_PARAMS.maxBank.toFixed(3)}, ${BEND_PARAMS.maxBank.toFixed(3)});

  float cb = cos(outBank);
  float sb = sin(outBank);
  return vec3(
    dx + localPos.x * cb + localPos.y * sb,
    dy - localPos.x * sb + localPos.y * cb,
    z
  );
}
`;
