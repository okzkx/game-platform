/**
 * L1 128×128 实时 2D 波动方程固定子步求解器与零分配 HalfFloat DataTexture 同步管线
 * 职责边界：采用世界度量各向同性拉普拉斯算子（CFL=0.227）+ 拉普拉斯速度黏性阻尼（D_visc≈0.0026）+ 岸界海绵吸收层，
 * 从数学上根治 Nyquist 高频棋盘锡箔噪面，并按 renderDt 指数衰减泡沫包络兼容 60Hz–240Hz。
 */
import * as THREE from 'three';
import { clamp, distToShore, POND_BOUNDS, pondRho, smoothstep } from './pondMath.js';

const GRID_N = 128;
const CELL_COUNT = GRID_N * GRID_N;
const GRID_W = POND_BOUNDS.gridW; // 12.8 m
const GRID_D = POND_BOUNDS.gridD; // 9.6 m
const DX = GRID_W / (GRID_N - 1);
const DZ = GRID_D / (GRID_N - 1);
const WX = 1 / (DX * DX);
const WZ = 1 / (DZ * DZ);

// 波动与阻尼物理常数（1/120s 子步下 CFL ≈ 0.2274 < 0.7071，黏性扩散数 D_visc ≈ 0.0026 << 1）
const WAVE_SPEED_SQ = 1.65 * 1.65;
const RESTORE_K = 0.45;
const LINEAR_DAMP = 1.15;
const VEL_VISCOSITY = 0.00028;
const MAX_HEIGHT = 0.12;

export function createRippleField() {
  const hCurr = new Float32Array(CELL_COUNT);
  const vCurr = new Float32Array(CELL_COUNT);
  const vTemp = new Float32Array(CELL_COUNT);
  const foamBuf = new Float32Array(CELL_COUNT);
  const absorbMask = new Float32Array(CELL_COUNT);
  const halfBuf = new Uint16Array(CELL_COUNT * 4);

  // 预计算岸界海绵吸收掩码（池外归零，距岸 0.55m 内柔和吸波消除石岸硬反射驻波）
  for (let j = 0; j < GRID_N; j++) {
    const wz = (j / (GRID_N - 1) - 0.5) * GRID_D;
    for (let i = 0; i < GRID_N; i++) {
      const wx = (i / (GRID_N - 1) - 0.5) * GRID_W;
      const rho = pondRho(wx, wz);
      let mask = 0.0;
      if (rho < 1.0) {
        const dIn = distToShore(wx, wz);
        mask = 0.86 + 0.14 * smoothstep(0.0, 0.55, dIn);
      }
      absorbMask[j * GRID_N + i] = mask;
    }
  }

  const texture = new THREE.DataTexture(
    halfBuf,
    GRID_N,
    GRID_N,
    THREE.RGBAFormat,
    THREE.HalfFloatType,
  );
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;

  let peakHeight = 0;
  let totalEnergy = 0;

  /**
   * 注入零均值墨西哥帽小波源（半径钳位 ≥0.18m，守恒排水量且杜绝单像素高频毛刺）
   */
  function injectDrop(worldX, worldZ, radius = 0.28, strength = -1.2, foamBoost = 0.35) {
    const r = Math.max(0.18, radius);
    const u = (worldX / GRID_W + 0.5) * (GRID_N - 1);
    const v = (worldZ / GRID_D + 0.5) * (GRID_N - 1);
    const spanX = Math.ceil((r * 2.15) / DX);
    const spanZ = Math.ceil((r * 2.15) / DZ);
    const iMin = Math.max(1, Math.floor(u) - spanX);
    const iMax = Math.min(GRID_N - 2, Math.ceil(u) + spanX);
    const jMin = Math.max(1, Math.floor(v) - spanZ);
    const jMax = Math.min(GRID_N - 2, Math.ceil(v) + spanZ);

    const invR2 = 1 / (r * r);
    const amp = clamp(strength, -3.6, 3.6);
    const foamAmt = clamp(foamBoost, 0, 1.2);

    for (let j = jMin; j <= jMax; j++) {
      const dz = (j - v) * DZ;
      const dz2 = dz * dz;
      const row = j * GRID_N;
      for (let i = iMin; i <= iMax; i++) {
        const idx = row + i;
        const mask = absorbMask[idx];
        if (mask <= 0.01) continue;
        const dx = (i - u) * DX;
        const q = (dx * dx + dz2) * invR2;
        if (q > 4.6) continue;
        const expW = Math.exp(-2.0 * q);
        const hat = (1.0 - 2.0 * q) * expW;
        vCurr[idx] = clamp(vCurr[idx] + amp * hat * mask, -5.5, 5.5);
        // 环状外缘微泡包络（用于雨滴环、竹筒大波与鱼跃水环）
        const ring = Math.exp(-3.8 * (q - 0.55) * (q - 0.55));
        foamBuf[idx] = clamp(foamBuf[idx] + foamAmt * ring * mask, 0, 1.0);
      }
    }
  }

  /**
   * 固定子步 1/120s 推进：Step 1 波动加速 → Step 2 拉普拉斯速度黏性滤波 → Step 3 波高更新与海绵吸收
   */
  function stepFixed(fixedDt) {
    const dampMul = Math.exp(-LINEAR_DAMP * fixedDt);
    const viscDt = VEL_VISCOSITY * fixedDt;

    // Step 1: 波速推进 + 微弱静水回复 + 线性阻尼
    for (let j = 1; j < GRID_N - 1; j++) {
      const row = j * GRID_N;
      for (let i = 1; i < GRID_N - 1; i++) {
        const idx = row + i;
        if (absorbMask[idx] <= 0.0) {
          vTemp[idx] = 0;
          continue;
        }
        const hC = hCurr[idx];
        const lapH =
          WX * (hCurr[idx - 1] + hCurr[idx + 1] - 2 * hC) +
          WZ * (hCurr[idx - GRID_N] + hCurr[idx + GRID_N] - 2 * hC);
        vTemp[idx] = (vCurr[idx] + fixedDt * (WAVE_SPEED_SQ * lapH - RESTORE_K * hC)) * dampMul;
      }
    }

    // Step 2 + Step 3: 拉普拉斯速度黏性阻尼（秒杀高频棋盘模态）并推进波高
    for (let j = 1; j < GRID_N - 1; j++) {
      const row = j * GRID_N;
      for (let i = 1; i < GRID_N - 1; i++) {
        const idx = row + i;
        const mask = absorbMask[idx];
        if (mask <= 0.0) {
          vCurr[idx] = 0;
          hCurr[idx] = 0;
          continue;
        }
        const vC = vTemp[idx];
        const lapV =
          WX * (vTemp[idx - 1] + vTemp[idx + 1] - 2 * vC) +
          WZ * (vTemp[idx - GRID_N] + vTemp[idx + GRID_N] - 2 * vC);
        const vNext = (vC + viscDt * lapV) * mask;
        vCurr[idx] = vNext;
        hCurr[idx] = clamp((hCurr[idx] + fixedDt * vNext) * mask, -MAX_HEIGHT, MAX_HEIGHT);
      }
    }
  }

  /**
   * 按渲染 renderDt 指数衰减泡沫包络（240Hz 严格不变），并零分配打包 HalfFloat 纹理上传 GPU
   */
  function updateFoamAndUpload(renderDt) {
    const dt = clamp(renderDt, 0, 0.05);
    const foamDecay = Math.exp(-2.65 * dt);
    const foamRise = 1.0 - Math.exp(-6.5 * dt);
    const inv2Dx = 0.5 / DX;
    const inv2Dz = 0.5 / DZ;
    const toHalf = THREE.DataUtils.toHalfFloat;

    let maxH = 0;
    let energy = 0;

    for (let j = 0; j < GRID_N; j++) {
      const row = j * GRID_N;
      const jm = j > 0 ? j - 1 : 0;
      const jp = j < GRID_N - 1 ? j + 1 : GRID_N - 1;
      for (let i = 0; i < GRID_N; i++) {
        const idx = row + i;
        const h = hCurr[idx];
        const im = i > 0 ? i - 1 : 0;
        const ip = i < GRID_N - 1 ? i + 1 : GRID_N - 1;

        const dhdx = (hCurr[row + ip] - hCurr[row + im]) * inv2Dx;
        const dhdz = (hCurr[jp * GRID_N + i] - hCurr[jm * GRID_N + i]) * inv2Dz;

        // 仅当波幅越过微弱门限才补强白沫包络，静水自动泄能消隐
        const waveAmp = Math.abs(h) + Math.abs(vCurr[idx]) * 0.035;
        const gate = smoothstep(0.022, 0.085, waveAmp);
        const nextFoam = clamp(foamBuf[idx] * foamDecay + gate * 0.42 * foamRise, 0, 1.0);
        foamBuf[idx] = nextFoam;

        const base = idx * 4;
        halfBuf[base] = toHalf(h);
        halfBuf[base + 1] = toHalf(clamp(dhdx, -2.5, 2.5));
        halfBuf[base + 2] = toHalf(clamp(dhdz, -2.5, 2.5));
        halfBuf[base + 3] = toHalf(nextFoam);

        const ah = Math.abs(h);
        if (ah > maxH) maxH = ah;
        energy += h * h;
      }
    }

    peakHeight = maxH;
    totalEnergy = energy / CELL_COUNT;
    texture.needsUpdate = true;
  }

  /** 平滑泄能平复水面（用于可逆回澄、切换柔雾天气或重开庭院） */
  function calmWaves(factor = 0.65) {
    const f = clamp(factor, 0, 1);
    for (let i = 0; i < CELL_COUNT; i++) {
      hCurr[i] *= f;
      vCurr[i] *= f;
      foamBuf[i] *= f;
    }
  }

  /** CPU 端零分配双线性波面高度与斜率采样（供落樱漂移、睡莲微倾与水灯轻晃使用） */
  function sampleWaveAt(worldX, worldZ, outSample) {
    const fx = clamp((worldX / GRID_W + 0.5) * (GRID_N - 1), 1, GRID_N - 2.001);
    const fz = clamp((worldZ / GRID_D + 0.5) * (GRID_N - 1), 1, GRID_N - 2.001);
    const i0 = Math.floor(fx);
    const j0 = Math.floor(fz);
    const tx = fx - i0;
    const tz = fz - j0;

    const r0 = j0 * GRID_N;
    const r1 = (j0 + 1) * GRID_N;
    const h00 = hCurr[r0 + i0];
    const h10 = hCurr[r0 + i0 + 1];
    const h01 = hCurr[r1 + i0];
    const h11 = hCurr[r1 + i0 + 1];

    const hx0 = h00 + (h10 - h00) * tx;
    const hx1 = h01 + (h11 - h01) * tx;
    outSample.h = hx0 + (hx1 - hx0) * tz;
    outSample.dhdx = ((h10 - h00) * (1 - tz) + (h11 - h01) * tz) / DX;
    outSample.dhdz = ((h01 - h00) * (1 - tx) + (h11 - h10) * tx) / DZ;
    return outSample;
  }

  function reset() {
    hCurr.fill(0);
    vCurr.fill(0);
    vTemp.fill(0);
    foamBuf.fill(0);
    updateFoamAndUpload(0.016);
  }

  function dispose() {
    texture.dispose();
  }

  updateFoamAndUpload(0.016);

  return {
    texture,
    stepFixed,
    injectDrop,
    updateFoamAndUpload,
    calmWaves,
    sampleWaveAt,
    getStats() {
      return {
        peakHeight: +peakHeight.toFixed(5),
        meanEnergy: +totalEnergy.toFixed(7),
      };
    },
    reset,
    dispose,
  };
}
