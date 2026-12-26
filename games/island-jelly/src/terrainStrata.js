// L2 厚比例地形与七层尖灭地质层：宽厚比 2.6:1 圆角海床、3 座分级潮池、主岛真挖暗湿岩坑、三合一可掀岩土断面山帽、7 层深水尖灭切面、实体倒角水晶微边圈与地面悬浮柔影

import * as THREE from 'three';
import {
  GLSL_NOISE_CHUNK,
  SLICE_HALF,
  SLICE_RADIUS,
  buildSlicePerimeterLoop,
  clamp,
  fbm2D,
  lerp,
  mapGridToRoundedSlice,
  mergeColorGeometries,
  smoothstep,
} from './mathNoise.js';

export const TERRAIN_SEG = 112;

/** 三座分级天然岩间潮池（全部位于海岸缓坡带上，仅向下雕刻绝不抬升深海床） */
export const TIDEPOOLS = [
  { id: 'poolMain', x: 1.88, z: 0.42, radius: 0.52, floorY: 1.88, retainY: 2.15 },
  { id: 'poolEast', x: 2.68, z: -0.38, radius: 0.28, floorY: 2.02, retainY: 2.22 },
  { id: 'poolSouth', x: 1.98, z: 1.24, radius: 0.34, floorY: 1.88, retainY: 2.12 },
];

/** 主岛青苔山峰与正下方巨蟹深坑中心 */
export const ISLAND_PEAK_CENTER = { x: 1.54, z: -1.24 };

/**
 * 评估山帽与下方岩坑的不规则谐波归一化径向距离 rho：
 * rho < 1.0 位于山帽与深坑内，rho == 1.0 为严丝合缝裂口线，rho > 1.0 为外围稳固岛坡。
 */
export function evalCrownMaskRho(x, z) {
  const dx = x - ISLAND_PEAK_CENTER.x;
  const dz = z - ISLAND_PEAK_CENTER.z;
  const ang = Math.atan2(dz, dx);
  const harmonic = 1.0 + 0.08 * Math.sin(ang * 3 + 0.7) + 0.05 * Math.cos(ang * 5 - 1.1);
  return Math.hypot(dx / 1.38, dz / 1.26) / harmonic;
}

/**
 * 评估未挖坑时的连续基准地形高度：
 * 左前深海海床 y ≈ 0.42 → 两段坡折浅滩 → 右后有机曲线海岛台地 y ≈ 2.24–2.44，
 * 保证常态水位 y≈2.11 时开阔水域占约 67%、左前深水净深约 1.69（占总高 60.4% > 55%）。
 */
export function evalRawTerrainY(x, z) {
  const ang = Math.atan2(z + 0.25, x - 0.15);
  const shoreHarmonic =
    0.055 * Math.sin(ang * 3 - 0.4) +
    0.032 * Math.sin(ang * 5 + 1.1) +
    0.016 * Math.cos(ang * 7 - 0.6);
  const fbmWarp = fbm2D(x * 0.34 + 2.3, z * 0.34 - 1.7, 3) * 0.12;
  const diag = (x - z) / (SLICE_HALF * 2) + 0.47 + shoreHarmonic + fbmWarp;

  // 两段式海床坡折：左前深海平坦平台 (0.42) → 较陡海床坡折 → 缓坡浅滩 → 右后干燥岛座
  const deepShelf = smoothstep(0.28, 0.60, diag);
  const shoreSlope = smoothstep(0.55, 0.80, diag);
  const landShelf = smoothstep(0.70, 0.94, diag);
  let y = 0.42 + deepShelf * 1.12 + shoreSlope * 0.62 + landShelf * 0.22;

  // 右后主岛肩部缓隆，托起周边草坡与潮池岸缘
  const dxI = x - ISLAND_PEAK_CENTER.x;
  const dzI = z - ISLAND_PEAK_CENTER.z;
  const rIsland = Math.hypot(dxI * 0.82, dzI * 0.90);
  y += Math.exp(-rIsland * rIsland * 0.24) * 0.24;

  // 自然海床沙丘与沙滩细微起伏
  y += fbm2D(x * 0.78 - 3.9, z * 0.78 + 2.8, 3) * 0.058;

  // 雕刻 3 座带微隆石缘的分级凹陷潮池（严格只向下凹陷，绝不把深海床拉起成尖锥）
  for (let i = 0; i < TIDEPOOLS.length; i += 1) {
    const p = TIDEPOOLS[i];
    const d = Math.hypot(x - p.x, z - p.z) / p.radius;
    if (d < 1.55) {
      const basin = 1 - smoothstep(0.0, 0.90, d);
      const carved = Math.min(y, lerp(y, p.floorY, basin * 0.90));
      const rim = y > p.floorY - 0.15 ? Math.exp(-Math.pow((d - 1.04) / 0.26, 2)) * 0.085 : 0;
      y = carved + rim;
    }
  }

  return clamp(y, 0.38, 2.52);
}

/**
 * 评估主地形真实高程（在主岛山峰正下方真正挖出深暗湿土岩坑）。
 * 沉睡态上方被可掀山帽无缝封盖，唤醒抬升后露出漏斗状潮湿碎岩坑洞。
 */
export function evalBaseTerrainY(x, z) {
  let y = evalRawTerrainY(x, z);
  const rho = evalCrownMaskRho(x, z);
  if (rho < 1.0) {
    const pitWall = smoothstep(1.0, 0.66, rho);
    const rough = fbm2D(x * 2.3 + 4.1, z * 2.3 - 2.9, 3) * 0.08;
    const pitDrop = pitWall * (0.86 + rough);
    y = Math.max(0.88, y - pitDrop);
  }
  return clamp(y, 0.38, 2.52);
}

/** 评估独立可掀青苔山帽相对未挖坑表面的隆起高程（rho == 1.0 处严格为 0，零缝衔接） */
export function evalIslandCrownOffsetY(x, z) {
  const rho = evalCrownMaskRho(x, z);
  if (rho >= 1.0) return 0;
  const dome = 1 - smoothstep(0.0, 1.0, rho);
  const dx = x - ISLAND_PEAK_CENTER.x;
  const dz = z - ISLAND_PEAK_CENTER.z;
  const peakA = Math.exp(-Math.pow((dx - 0.22) * 1.15, 2) - Math.pow((dz + 0.14) * 1.15, 2));
  const peakB = Math.exp(-Math.pow((dx + 0.38) * 1.35, 2) - Math.pow((dz - 0.18) * 1.35, 2));
  const detail = fbm2D(x * 1.35 + 5.2, z * 1.35 - 3.6, 3) * 0.085;
  return (Math.pow(dome, 0.78) * 0.34 + peakA * 0.24 + peakB * 0.11 + detail * dome) * smoothstep(1.0, 0.78, rho);
}

/** 返回沉睡合拢态完整地表高度（供摆放岛顶植被、灯塔、潮间带生物与水面交互查询） */
export function evalTotalLandY(x, z) {
  return evalRawTerrainY(x, z) + evalIslandCrownOffsetY(x, z);
}

/** 计算任意 (x, z) 处静态水位（耦合大海潮位与 3 座独立蓄水潮池） */
export function evalLocalRestWaterY(x, z, tideY) {
  let wY = tideY;
  for (let i = 0; i < TIDEPOOLS.length; i += 1) {
    const p = TIDEPOOLS[i];
    const d = Math.hypot(x - p.x, z - p.z) / p.radius;
    if (d < 0.94) {
      const poolMask = 1 - smoothstep(0.72, 0.94, d);
      wY = Math.max(wY, lerp(tideY, p.retainY, poolMask));
    }
  }
  return wY;
}

/** 构造与圆角边界严格咬合的顶面主地形 BufferGeometry（含已雕刻深坑与 3 座潮池） */
function buildBaseTerrainGeometry() {
  const n = TERRAIN_SEG;
  const stride = n + 1;
  const count = stride * stride;
  const positions = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  const pitMasks = new Float32Array(count);
  const tmp = { x: 0, z: 0 };

  for (let iz = 0; iz <= n; iz += 1) {
    const v = -1 + (2 * iz) / n;
    for (let ix = 0; ix <= n; ix += 1) {
      const u = -1 + (2 * ix) / n;
      mapGridToRoundedSlice(u, v, tmp);
      const y = evalBaseTerrainY(tmp.x, tmp.z);
      const rho = evalCrownMaskRho(tmp.x, tmp.z);
      const idx = iz * stride + ix;
      positions[idx * 3] = tmp.x;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = tmp.z;
      uvs[idx * 2] = (u + 1) * 0.5;
      uvs[idx * 2 + 1] = (v + 1) * 0.5;
      pitMasks[idx] = smoothstep(1.01, 0.80, rho);
    }
  }

  const indices = new Uint32Array(n * n * 6);
  let ptr = 0;
  for (let iz = 0; iz < n; iz += 1) {
    for (let ix = 0; ix < n; ix += 1) {
      const a = iz * stride + ix;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices[ptr++] = a;
      indices[ptr++] = c;
      indices[ptr++] = b;
      indices[ptr++] = b;
      indices[ptr++] = c;
      indices[ptr++] = d;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aPitMask', new THREE.BufferAttribute(pitMasks, 1));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();
  return geo;
}

/** 构造三合一可掀山帽网格：顶面青苔山峰 + 粗糙岩土垂直断面 + 凹凸穹顶底面 */
function buildIslandCrownGeometry() {
  const segR = 24;
  const segA = 64;
  const wallRows = 8;
  const wallDepth = 0.58; // 小于 0.86 坑深，沉睡态完全藏于深坑空腔内，起身时露出厚实三层岩土断面

  const cGrassMid = new THREE.Color('#6f8f47');
  const cGrassBright = new THREE.Color('#95b45f');
  const cGrassDark = new THREE.Color('#4f6d37');
  const cSandRim = new THREE.Color('#c8b68e');
  const cHumus = new THREE.Color('#6b4a2e');
  const cLeached = new THREE.Color('#e8dcc0');
  const cClay = new THREE.Color('#b5482a');
  const cUnder = new THREE.Color('#3a2a1e');
  const cRoot = new THREE.Color('#281c13');
  const tmpC = new THREE.Color();

  // 按极角与径向因子计算山帽轮廓世界坐标（限制在切片内边距 0.14 内）
  function sampleCrownXZ(ang, rhoScale) {
    const harmonic = 1.0 + 0.08 * Math.sin(ang * 3 + 0.7) + 0.05 * Math.cos(ang * 5 - 1.1);
    const wx = clamp(
      ISLAND_PEAK_CENTER.x + Math.cos(ang) * 1.38 * harmonic * rhoScale,
      -SLICE_HALF + 0.12,
      SLICE_HALF - 0.12,
    );
    const wz = clamp(
      ISLAND_PEAK_CENTER.z + Math.sin(ang) * 1.26 * harmonic * rhoScale,
      -SLICE_HALF + 0.12,
      SLICE_HALF - 0.12,
    );
    return { wx, wz };
  }

  // 1) 顶面青苔山穹（rho: 0 -> 1.015，边缘精确对齐 evalRawTerrainY 零缝盖合）
  const topVerts = (segR + 1) * (segA + 1);
  const topPos = new Float32Array(topVerts * 3);
  const topCol = new Float32Array(topVerts * 3);
  for (let ir = 0; ir <= segR; ir += 1) {
    const fr = ir / segR;
    const rhoScale = fr * 1.012;
    for (let ia = 0; ia <= segA; ia += 1) {
      const ang = (ia / segA) * Math.PI * 2;
      const { wx, wz } = sampleCrownXZ(ang, rhoScale);
      const rawY = evalRawTerrainY(wx, wz);
      const offY = evalIslandCrownOffsetY(wx, wz);
      // 极外缘轻压 0.015 嵌入沙缘，沉睡态不露白缝
      const rimPress = smoothstep(0.92, 1.0, fr) * -0.015;
      const wy = rawY + offY + rimPress;

      const idx = ir * (segA + 1) + ia;
      topPos[idx * 3] = wx;
      topPos[idx * 3 + 1] = wy;
      topPos[idx * 3 + 2] = wz;

      const n = fbm2D(wx * 2.4, wz * 2.4, 3);
      const tuft = fbm2D(wx * 8.5 + 3.1, wz * 8.5 - 2.2, 2);
      tmpC.copy(cGrassMid);
      if (n > 0) tmpC.lerp(cGrassBright, n * 0.48);
      else tmpC.lerp(cGrassDark, -n * 0.42);
      tmpC.offsetHSL(0, 0, tuft * 0.04);
      tmpC.lerp(cSandRim, smoothstep(0.76, 0.99, fr) * 0.65);

      topCol[idx * 3] = tmpC.r;
      topCol[idx * 3 + 1] = tmpC.g;
      topCol[idx * 3 + 2] = tmpC.b;
    }
  }
  const topIdx = new Uint32Array(segR * segA * 6);
  let ptr = 0;
  for (let ir = 0; ir < segR; ir += 1) {
    for (let ia = 0; ia < segA; ia += 1) {
      const a = ir * (segA + 1) + ia;
      const b = a + 1;
      const c = a + (segA + 1);
      const d = c + 1;
      topIdx[ptr++] = a;
      topIdx[ptr++] = b;
      topIdx[ptr++] = c;
      topIdx[ptr++] = b;
      topIdx[ptr++] = d;
      topIdx[ptr++] = c;
    }
  }
  const topGeo = new THREE.BufferGeometry();
  topGeo.setAttribute('position', new THREE.BufferAttribute(topPos, 3));
  topGeo.setAttribute('color', new THREE.BufferAttribute(topCol, 3));
  topGeo.setIndex(new THREE.BufferAttribute(topIdx, 1));
  topGeo.computeVertexNormals();

  // 2) 粗糙岩土垂直侧断面（rho ≈ 0.965 微内收，沉睡隐身于深坑内，起身时露出带岩层与根须的撕裂断面）
  const wallVerts = (wallRows + 1) * (segA + 1);
  const wallPos = new Float32Array(wallVerts * 3);
  const wallCol = new Float32Array(wallVerts * 3);
  for (let r = 0; r <= wallRows; r += 1) {
    const vf = r / wallRows; // 0 = 接缝顶缘, 1 = 断面底缘
    const taperIn = lerp(0.975, 0.78, smoothstep(0.0, 1.0, vf));
    for (let ia = 0; ia <= segA; ia += 1) {
      const ang = (ia / segA) * Math.PI * 2;
      const jag = Math.sin(vf * Math.PI) * fbm2D(Math.cos(ang) * 4.5 + vf * 3.1, Math.sin(ang) * 4.5 - vf * 2.7, 3) * 0.055;
      const { wx, wz } = sampleCrownXZ(ang, taperIn + jag);
      const seamY = evalRawTerrainY(wx, wz) - 0.025;
      const drop = vf * wallDepth * (0.86 + 0.24 * (0.5 + 0.5 * fbm2D(wx * 2.1, wz * 2.1, 2)));
      const wy = seamY - drop;

      const idx = r * (segA + 1) + ia;
      wallPos[idx * 3] = wx;
      wallPos[idx * 3 + 1] = wy;
      wallPos[idx * 3 + 2] = wz;

      // 断面呈现腐殖表土 → 淋洗浅带 → 赤陶黏土 → 暗土根痕
      const bandNoise = fbm2D(wx * 3.2 + vf * 1.4, wz * 3.2, 2) * 0.08;
      const dv = clamp(vf + bandNoise, 0, 1);
      if (dv < 0.28) {
        tmpC.copy(cHumus);
      } else if (dv < 0.42) {
        tmpC.copy(cHumus).lerp(cLeached, smoothstep(0.28, 0.36, dv));
      } else if (dv < 0.76) {
        tmpC.copy(cLeached).lerp(cClay, smoothstep(0.42, 0.52, dv));
      } else {
        tmpC.copy(cClay).lerp(cUnder, smoothstep(0.76, 0.96, dv));
      }
      const rootStreak = smoothstep(0.68, 0.86, Math.sin(ang * 29.0 + fbm2D(wx * 5, wz * 5, 2) * 4.0) * 0.5 + 0.5);
      if (vf < 0.55) tmpC.lerp(cRoot, rootStreak * 0.35);

      wallCol[idx * 3] = tmpC.r;
      wallCol[idx * 3 + 1] = tmpC.g;
      wallCol[idx * 3 + 2] = tmpC.b;
    }
  }
  const wallIdx = new Uint32Array(wallRows * segA * 6);
  ptr = 0;
  for (let r = 0; r < wallRows; r += 1) {
    for (let ia = 0; ia < segA; ia += 1) {
      const a = r * (segA + 1) + ia;
      const b = a + 1;
      const c = a + (segA + 1);
      const d = c + 1;
      // 外法线朝向山帽外部（绕序匹配顺时针极角，防止背面剔除）
      wallIdx[ptr++] = a;
      wallIdx[ptr++] = b;
      wallIdx[ptr++] = c;
      wallIdx[ptr++] = b;
      wallIdx[ptr++] = d;
      wallIdx[ptr++] = c;
    }
  }
  const wallGeo = new THREE.BufferGeometry();
  wallGeo.setAttribute('position', new THREE.BufferAttribute(wallPos, 3));
  wallGeo.setAttribute('color', new THREE.BufferAttribute(wallCol, 3));
  wallGeo.setIndex(new THREE.BufferAttribute(wallIdx, 1));
  wallGeo.computeVertexNormals();

  // 3) 不规则凹凸泥岩穹顶底面（从断面底缘向中心闭合，保证低角仰视无空壳穿帮）
  const botSegR = 10;
  const botVerts = (botSegR + 1) * (segA + 1);
  const botPos = new Float32Array(botVerts * 3);
  const botCol = new Float32Array(botVerts * 3);
  for (let ir = 0; ir <= botSegR; ir += 1) {
    const fr = ir / botSegR; // 0 = 中心, 1 = 外缘接断面底边
    const rhoScale = fr * 0.78;
    for (let ia = 0; ia <= segA; ia += 1) {
      const ang = (ia / segA) * Math.PI * 2;
      const { wx, wz } = sampleCrownXZ(ang, rhoScale);
      const seamY = evalRawTerrainY(wx, wz) - 0.025;
      const rimDrop = wallDepth * (0.86 + 0.24 * (0.5 + 0.5 * fbm2D(wx * 2.1, wz * 2.1, 2)));
      const centerBump = (1 - fr * fr) * 0.08 + fbm2D(wx * 3.6, wz * 3.6, 3) * 0.075 * (1 - fr * 0.5);
      const wy = seamY - rimDrop + centerBump;

      const idx = ir * (segA + 1) + ia;
      botPos[idx * 3] = wx;
      botPos[idx * 3 + 1] = wy;
      botPos[idx * 3 + 2] = wz;

      const n = fbm2D(wx * 4.5, wz * 4.5, 2);
      tmpC.copy(cUnder).lerp(cRoot, clamp(0.35 - n * 0.45, 0, 0.7));
      botCol[idx * 3] = tmpC.r;
      botCol[idx * 3 + 1] = tmpC.g;
      botCol[idx * 3 + 2] = tmpC.b;
    }
  }
  const botIdx = new Uint32Array(botSegR * segA * 6);
  ptr = 0;
  for (let ir = 0; ir < botSegR; ir += 1) {
    for (let ia = 0; ia < segA; ia += 1) {
      const a = ir * (segA + 1) + ia;
      const b = a + 1;
      const c = a + (segA + 1);
      const d = c + 1;
      // 闭合底部凹凸泥岩穹顶，绕序令法线严格朝下（-Y）
      botIdx[ptr++] = a;
      botIdx[ptr++] = c;
      botIdx[ptr++] = b;
      botIdx[ptr++] = b;
      botIdx[ptr++] = c;
      botIdx[ptr++] = d;
    }
  }
  const botGeo = new THREE.BufferGeometry();
  botGeo.setAttribute('position', new THREE.BufferAttribute(botPos, 3));
  botGeo.setAttribute('color', new THREE.BufferAttribute(botCol, 3));
  botGeo.setIndex(new THREE.BufferAttribute(botIdx, 1));
  botGeo.computeVertexNormals();

  const merged = mergeColorGeometries([
    { geometry: topGeo },
    { geometry: wallGeo },
    { geometry: botGeo },
  ]);
  topGeo.dispose();
  wallGeo.dispose();
  botGeo.dispose();
  return merged;
}

/** 构造与地形顶网外圈 100% 顶点咬合的 7 层深水尖灭地质垂直切面 */
function buildCutawayWallsGeometry() {
  const perimeter = buildSlicePerimeterLoop(TERRAIN_SEG);
  const count = perimeter.length;
  const rows = 16;
  const ringStride = count + 1;
  const vertCount = (rows + 1) * ringStride;

  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const topHeights = new Float32Array(vertCount);
  const uvs = new Float32Array(vertCount * 2);

  for (let r = 0; r <= rows; r += 1) {
    const vFrac = r / rows;
    const bottomInset = vFrac > 0.93 ? smoothstep(0.93, 1.0, vFrac) * 0.042 : 0;
    for (let i = 0; i <= count; i += 1) {
      const p = perimeter[i % count];
      const topY = evalBaseTerrainY(p.x, p.z);
      const y = lerp(topY, 0.0, vFrac);
      const idx = r * ringStride + i;

      positions[idx * 3] = p.x - p.nx * bottomInset;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = p.z - p.nz * bottomInset;

      normals[idx * 3] = p.nx;
      normals[idx * 3 + 1] = vFrac > 0.95 ? -0.35 : 0;
      normals[idx * 3 + 2] = p.nz;

      topHeights[idx] = topY;
      uvs[idx * 2] = i / count;
      uvs[idx * 2 + 1] = vFrac;
    }
  }

  const indices = new Uint32Array(rows * count * 6);
  let ptr = 0;
  for (let r = 0; r < rows; r += 1) {
    for (let i = 0; i < count; i += 1) {
      const a = r * ringStride + i;
      const b = a + 1;
      const c = a + ringStride;
      const d = c + 1;
      indices[ptr++] = a;
      indices[ptr++] = c;
      indices[ptr++] = b;
      indices[ptr++] = b;
      indices[ptr++] = c;
      indices[ptr++] = d;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('aTopY', new THREE.BufferAttribute(topHeights, 1));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  return geo;
}

/** 构造 y=0 底部圆角暗岩封底板 */
function buildBottomCapGeometry() {
  const shape = new THREE.Shape();
  const h = SLICE_HALF - 0.04;
  const r = SLICE_RADIUS - 0.03;
  shape.moveTo(-h + r, -h);
  shape.lineTo(h - r, -h);
  shape.absarc(h - r, -h + r, r, -Math.PI / 2, 0, false);
  shape.lineTo(h, h - r);
  shape.absarc(h - r, h - r, r, 0, Math.PI / 2, false);
  shape.lineTo(-h + r, h);
  shape.absarc(-h + r, h - r, r, Math.PI / 2, Math.PI, false);
  shape.lineTo(-h, -h + r);
  shape.absarc(-h + r, -h + r, r, Math.PI, Math.PI * 1.5, false);

  const geo = new THREE.ShapeGeometry(shape, 14);
  geo.rotateX(Math.PI / 2);
  return geo;
}

/**
 * 构造极细实体倒角水晶微边圈（沿圆角正方形周界闭合的细管几何）。
 * 返回几何与辅助更新函数，支持顶圈每帧零分配同步水面/地标外圈高度。
 */
function createCrystalBevelRing(segPerSide, tubeRadius, baseY, dynamic = false) {
  const loop = buildSlicePerimeterLoop(segPerSide);
  const perimCount = loop.length;
  const radialSegs = 8;
  const ringStride = radialSegs + 1;
  const vertCount = (perimCount + 1) * ringStride;

  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const cosTable = new Float32Array(ringStride);
  const sinTable = new Float32Array(ringStride);
  for (let j = 0; j <= radialSegs; j += 1) {
    const a = (j / radialSegs) * Math.PI * 2;
    cosTable[j] = Math.cos(a);
    sinTable[j] = Math.sin(a);
  }

  function writeHeights(heightFn) {
    for (let i = 0; i <= perimCount; i += 1) {
      const p = loop[i % perimCount];
      const cy = heightFn(i % perimCount, p);
      for (let j = 0; j <= radialSegs; j += 1) {
        const c = cosTable[j];
        const s = sinTable[j];
        const idx = i * ringStride + j;
        const nx = p.nx * c;
        const ny = s;
        const nz = p.nz * c;
        positions[idx * 3] = p.x + nx * tubeRadius;
        positions[idx * 3 + 1] = cy + ny * tubeRadius;
        positions[idx * 3 + 2] = p.z + nz * tubeRadius;
        normals[idx * 3] = nx;
        normals[idx * 3 + 1] = ny;
        normals[idx * 3 + 2] = nz;
      }
    }
  }

  writeHeights(() => baseY);

  const indices = new Uint32Array(perimCount * radialSegs * 6);
  let ptr = 0;
  for (let i = 0; i < perimCount; i += 1) {
    for (let j = 0; j < radialSegs; j += 1) {
      const a = i * ringStride + j;
      const b = (i + 1) * ringStride + j;
      const c = (i + 1) * ringStride + (j + 1);
      const d = i * ringStride + (j + 1);
      indices[ptr++] = a;
      indices[ptr++] = b;
      indices[ptr++] = d;
      indices[ptr++] = b;
      indices[ptr++] = c;
      indices[ptr++] = d;
    }
  }

  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  if (dynamic) posAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posAttr);
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));

  return { geo, posAttr, perimCount, loop, writeHeights };
}

export function createTerrainAndStrata(jellySpring, proceduralAssets) {
  const group = new THREE.Group();
  group.name = 'TerrainAndStrataGroup';

  // 可随巨蟹抬升的独立山帽分组（承载三合一岩土山帽、帽内草叶、棕榈、灯塔与萤火虫）
  const crownGroup = new THREE.Group();
  crownGroup.name = 'IslandCrownGroup';
  group.add(crownGroup);

  const sharedUniforms = {
    uTime: { value: 0 },
    uTideY: { value: 2.11 },
    uHighWaterY: { value: 2.16 },
    uClarity: { value: 0.80 },
    uTurbidity: { value: 0 },
    uNightFactor: { value: 0 },
    uSunDir: { value: new THREE.Vector3(-0.33, 0.81, 0.49) },
  };

  // 1. 顶面主地形材质：干湿暖沙 / 扭曲海床沙波与砾点 / 岛坡青苔草斑 / 暗湿岩土深坑
  const terrainMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.90,
    metalness: 0.0,
    envMapIntensity: 0.42,
  });

  jellySpring.injectMaterial(terrainMat, {
    cacheTag: 'gp-terrain-microtex-v2',
    exportUndeformed: true,
    extraCompile: (shader) => {
      Object.assign(shader.uniforms, sharedUniforms);
      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        '#include <common>\nattribute float aPitMask;\nvarying float vGpPitMask;\n',
      );
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvGpPitMask = aPitMask;\n',
      );

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <common>',
        `#include <common>
        varying float vGpPitMask;
        uniform float uTime;
        uniform float uTideY;
        uniform float uHighWaterY;
        uniform float uClarity;
        uniform float uTurbidity;
        uniform float uNightFactor;
        uniform vec3 uSunDir;
        ${GLSL_NOISE_CHUNK}

        float gpLocalWaterY(vec2 xz) {
          float wy = uTideY;
          float d0 = length(xz - vec2(${TIDEPOOLS[0].x.toFixed(2)}, ${TIDEPOOLS[0].z.toFixed(2)})) / ${TIDEPOOLS[0].radius.toFixed(2)};
          wy = max(wy, mix(uTideY, ${TIDEPOOLS[0].retainY.toFixed(2)}, 1.0 - smoothstep(0.72, 0.94, d0)));
          float d1 = length(xz - vec2(${TIDEPOOLS[1].x.toFixed(2)}, ${TIDEPOOLS[1].z.toFixed(2)})) / ${TIDEPOOLS[1].radius.toFixed(2)};
          wy = max(wy, mix(uTideY, ${TIDEPOOLS[1].retainY.toFixed(2)}, 1.0 - smoothstep(0.72, 0.94, d1)));
          float d2 = length(xz - vec2(${TIDEPOOLS[2].x.toFixed(2)}, ${TIDEPOOLS[2].z.toFixed(2)})) / ${TIDEPOOLS[2].radius.toFixed(2)};
          wy = max(wy, mix(uTideY, ${TIDEPOOLS[2].retainY.toFixed(2)}, 1.0 - smoothstep(0.72, 0.94, d2)));
          return wy;
        }
        `,
      );

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 wp = vGpUndeformedPos;
        float localWaterY = gpLocalWaterY(wp.xz);
        // 山底干坑被外围岛坡环抱，屏蔽海面水深计算避免海水倒灌进干坑
        float waterDepth = (localWaterY - wp.y) * (1.0 - vGpPitMask);
        float fineGrain = (gpNoise3(wp * 18.0) - 0.5) * 0.048 + gpFbm2(wp.xz * 2.2) * 0.032;

        // 干沙 #e9d3a6 → 湿沙 #b99a6c → 水下暖青海床沙（线性色值）
        vec3 drySand = vec3(0.780, 0.635, 0.375);
        vec3 wetSand = vec3(0.465, 0.320, 0.148);
        vec3 subSand = vec3(0.425, 0.415, 0.315);
        vec3 mossA   = vec3(0.118, 0.232, 0.056); // #5e8540
        vec3 mossB   = vec3(0.215, 0.352, 0.088); // #7fa050
        vec3 rockTint = vec3(0.245, 0.230, 0.205);

        float wetMask = 1.0 - smoothstep(localWaterY - 0.015, uHighWaterY + 0.065, wp.y);
        float subMask = smoothstep(-0.01, 0.07, waterDepth);
        vec3 baseCol = mix(drySand, wetSand, wetMask);
        baseCol = mix(baseCol, subSand, subMask);

        // 水下扭曲波浪沙纹 + 3% 小深色砾石微点
        if (subMask > 0.02) {
          float ripplePhase = dot(wp.xz, normalize(vec2(0.76, -0.65))) * 15.5 + gpFbm2(wp.xz * 2.1) * 2.6;
          float sandRipple = sin(ripplePhase) * 0.055 * smoothstep(0.02, 0.25, waterDepth);
          float gritSpot = smoothstep(0.955, 0.988, gpNoise2(wp.xz * 28.0));
          baseCol += vec3(sandRipple);
          baseCol = mix(baseCol, vec3(0.15, 0.125, 0.098), gritSpot * 0.65 * subMask);
        }

        // 高于水线的岛坡过渡为 FBM 多尺度青苔草地与草斑
        float landHeightAbove = wp.y - (uHighWaterY + 0.06);
        float grassMask = smoothstep(0.02, 0.19, landHeightAbove) * (1.0 - vGpPitMask);
        if (grassMask > 0.005) {
          float gf = gpFbm2(wp.xz * 1.9) * 0.5 + 0.5;
          float gSpeck = gpNoise2(wp.xz * 18.0);
          vec3 grassCol = mix(mossA, mossB, clamp(gf + (gSpeck - 0.5) * 0.28, 0.0, 1.0));
          baseCol = mix(baseCol, grassCol, grassMask);
        }

        // 3 座潮池外缘自然礁岩肌理
        float dP0 = abs(length(wp.xz - vec2(${TIDEPOOLS[0].x.toFixed(2)}, ${TIDEPOOLS[0].z.toFixed(2)})) - ${TIDEPOOLS[0].radius.toFixed(2)});
        float dP1 = abs(length(wp.xz - vec2(${TIDEPOOLS[1].x.toFixed(2)}, ${TIDEPOOLS[1].z.toFixed(2)})) - ${TIDEPOOLS[1].radius.toFixed(2)});
        float dP2 = abs(length(wp.xz - vec2(${TIDEPOOLS[2].x.toFixed(2)}, ${TIDEPOOLS[2].z.toFixed(2)})) - ${TIDEPOOLS[2].radius.toFixed(2)});
        float rimRock = max(1.0 - smoothstep(0.04, 0.20, dP0), max(1.0 - smoothstep(0.03, 0.16, dP1), 1.0 - smoothstep(0.04, 0.18, dP2)));
        baseCol = mix(baseCol, rockTint, rimRock * 0.58 * (1.0 - vGpPitMask));

        // 主岛正下方已挖出的暗湿碎岩深坑（#3a2a1e 湿暗土 + #5a4c3e 碎石 + 深坑底压暗）
        if (vGpPitMask > 0.005) {
          float pitPebble = smoothstep(0.66, 0.88, gpNoise3(wp * 16.0));
          vec3 pitEarth = mix(vec3(0.044, 0.024, 0.014), vec3(0.105, 0.074, 0.048), pitPebble);
          float pitDepthAO = mix(1.0, 0.45, smoothstep(1.95, 1.35, wp.y));
          baseCol = mix(baseCol, pitEarth * pitDepthAO, vGpPitMask);
        }

        // 水下深处青碧 Beer-Lambert 光学吸收（红光优先衰减，厚水柱自然透出清透海蓝青绿，绝不泛灰白）
        if (waterDepth > 0.0 && vGpPitMask < 0.5) {
          vec3 beer = exp(-vec3(0.95, 0.26, 0.17) * waterDepth * 1.18);
          baseCol *= mix(vec3(1.0), beer, 0.84 * (1.0 - uTurbidity * 0.45));
          baseCol = mix(baseCol, vec3(0.015, 0.145, 0.185), smoothstep(0.35, 1.55, waterDepth) * 0.34 * (1.0 - uTurbidity));
          baseCol = mix(baseCol, vec3(0.165, 0.155, 0.068), uTurbidity * clamp(waterDepth * 0.95, 0.0, 0.85));
        }

        diffuseColor.rgb = max(baseCol + fineGrain, vec3(0.015));
        `,
      );

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float gpWetR = 1.0 - smoothstep(gpLocalWaterY(vGpUndeformedPos.xz) - 0.015, uHighWaterY + 0.065, vGpUndeformedPos.y);
        roughnessFactor = mix(0.92, 0.52, gpWetR);
        roughnessFactor = mix(roughnessFactor, 0.45, vGpPitMask);
        `,
      );
    },
  });

  const baseTerrainGeo = buildBaseTerrainGeometry();
  const baseTerrainMesh = new THREE.Mesh(baseTerrainGeo, terrainMat);
  baseTerrainMesh.receiveShadow = true;
  baseTerrainMesh.castShadow = true;
  baseTerrainMesh.customDepthMaterial = jellySpring.sharedDepthMaterial;
  group.add(baseTerrainMesh);

  // 2. 三合一独立可掀山帽网格（顶面草皮 + 粗糙岩土垂直断面 + 穹顶底面，完全不透明双面防穿帮）
  const crownMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.90,
    metalness: 0.0,
    envMapIntensity: 0.30,
    side: THREE.DoubleSide,
  });
  jellySpring.injectMaterial(crownMat, { cacheTag: 'gp-island-crown-v2' });
  const crownGeo = buildIslandCrownGeometry();
  const crownMesh = new THREE.Mesh(crownGeo, crownMat);
  crownMesh.receiveShadow = true;
  crownMesh.castShadow = true;
  crownMesh.customDepthMaterial = jellySpring.sharedDepthMaterial;
  crownGroup.add(crownMesh);

  // 3. 七层深水端自然尖灭地质垂直切面
  const cutawayMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.91,
    metalness: 0.0,
    envMapIntensity: 0.32,
  });
  jellySpring.injectMaterial(cutawayMat, {
    cacheTag: 'gp-strata-7layer-v2',
    exportUndeformed: true,
    extraCompile: (shader) => {
      Object.assign(shader.uniforms, sharedUniforms);
      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        '#include <common>\nattribute float aTopY;\nvarying float vGpTopY;\n',
      );
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvGpTopY = aTopY;\n',
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <common>',
        `#include <common>
        varying float vGpTopY;
        uniform float uTideY;
        uniform float uNightFactor;
        ${GLSL_NOISE_CHUNK}
        `,
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 p = vGpUndeformedPos;
        float topY = max(vGpTopY, 0.35);
        float d = max(0.0, topY - p.y);

        // 陆相土壤发育尖灭因子 S：右后岛岸 S≈1（七层完整），左前深海端 S≈0（中层依次尖灭，仅留薄沙衣与厚基岩）
        float S = smoothstep(0.50, 2.02, topY);
        float nLow = gpFbm3(vec3(p.x * 0.62, p.y * 0.55, p.z * 0.62));
        float nMid = gpFbm3(vec3(p.x * 2.3 + 5.1, p.y * 2.8, p.z * 2.3 - 3.4));
        float nFine = (gpNoise3(p * 30.0) - 0.5) * 0.015;

        // 7 层按不同幂次向左前深水端自然收窄尖灭的真实厚度
        float t1 = 0.042 + 0.055 * S + nMid * 0.012;                         // L1 干湿暖沙 / 表层腐殖（深海留薄沙衣）
        float t2 = pow(S, 1.15) * max(0.0, 0.24 + nLow * 0.045);             // L2 暖褐表土（含须根痕）
        float t3 = pow(S, 1.45) * max(0.0, 0.115 + nMid * 0.022);            // L3 淋洗浅灰米色薄层（E层，最早尖灭）
        float t4 = pow(S, 1.12) * max(0.0, 0.44 + nLow * 0.075);             // L4 赤陶红褐黏土层
        float t5 = pow(S, 1.38) * max(0.0, 0.095 + nMid * 0.018);            // L5 夹心浅砂薄带
        float t6 = pow(S, 0.82) * max(0.0, 0.39 + nLow * 0.065);             // L6 暖赭含砾母质层

        float b1 = t1;
        float b2 = b1 + t2;
        float b3 = b2 + t3;
        float b4 = b3 + t4;
        float b5 = b4 + t5;
        float b6 = b5 + t6;

        // 7 层线性空间博物地质色板
        float isWetEdge = smoothstep(uTideY + 0.08, uTideY - 0.04, topY);
        vec3 colL1Sand = mix(vec3(0.780, 0.635, 0.375), vec3(0.465, 0.320, 0.148), isWetEdge);
        vec3 colL1Humus = vec3(0.105, 0.056, 0.030);
        vec3 colL1 = mix(colL1Sand, colL1Humus, smoothstep(uTideY + 0.12, uTideY + 0.26, topY) * 0.72);

        // L2 暖褐表土 + 纵向细微植物根痕
        float rootCoord = (p.x + p.z) * 18.0 + gpFbm2(vec2(p.x - p.z, p.y) * 3.5) * 1.8;
        float rootLine = smoothstep(0.86, 0.96, sin(rootCoord) * 0.5 + 0.5) * smoothstep(0.18, 0.04, abs(d - b1 - t2 * 0.45));
        vec3 colL2 = mix(vec3(0.195, 0.094, 0.042), vec3(0.048, 0.024, 0.011), rootLine * 0.68);

        // L3 淋洗浅灰米色 E 层（#d8cfbd）
        vec3 colL3 = vec3(0.682, 0.620, 0.502) + vec3(nMid * 0.03);

        // L4 赤陶红褐黏土（#a5532f + 暗斑 #8a4226）
        float clayMottle = smoothstep(-0.15, 0.45, gpFbm3(p * 4.2));
        vec3 colL4 = mix(vec3(0.252, 0.054, 0.020), vec3(0.372, 0.086, 0.030), clayMottle);

        // L5 夹心浅砂薄带（#d9b98a）
        vec3 colL5 = vec3(0.688, 0.482, 0.255);

        // L6 暖赭母质（#b07a3f + 散落双色小砾石颗粒）
        float gr1 = smoothstep(0.76, 0.87, gpNoise3(p * 26.0));
        float gr2 = smoothstep(0.82, 0.92, gpNoise3(p * 34.0 + 9.2));
        vec3 colL6 = vec3(0.430, 0.196, 0.052);
        colL6 = mix(colL6, vec3(0.250, 0.182, 0.118), gr1 * 0.55);
        colL6 = mix(colL6, vec3(0.580, 0.458, 0.292), gr2 * 0.50);

        // L7 深炭灰波动层理沉积基岩（#3b3a3c + 波动水平暗纹 #2a292b + 柔和杂斑 #55524f）
        float bedding = sin(p.y * 23.0 + nLow * 3.8 + nMid * 1.15);
        float bedDark = smoothstep(0.68, 0.95, bedding);
        float rockFlecks = smoothstep(0.74, 0.88, gpNoise3(p * 19.0 + 3.7));
        vec3 colL7 = vec3(0.044, 0.042, 0.045);
        colL7 = mix(colL7, vec3(0.023, 0.022, 0.024), bedDark * 0.62);
        colL7 = mix(colL7, vec3(0.092, 0.085, 0.078), rockFlecks * 0.35);

        // 逐层平滑混合 + 每条有效层界下缘 0.010 内微暗接触缝 (-18%)
        float sm = 0.011;
        vec3 col = colL1;
        float seam = 0.0;

        if (t2 > 0.008) {
          float w = smoothstep(b1 - sm, b1 + sm, d);
          col = mix(col, colL2, w);
          seam = max(seam, exp(-pow((d - b1 - 0.006) / 0.010, 2.0)));
        }
        if (t3 > 0.008) {
          float w = smoothstep(b2 - sm, b2 + sm, d);
          col = mix(col, colL3, w);
          seam = max(seam, exp(-pow((d - b2 - 0.006) / 0.010, 2.0)));
        }
        if (t4 > 0.008) {
          float w = smoothstep(b3 - sm, b3 + sm, d);
          col = mix(col, colL4, w);
          seam = max(seam, exp(-pow((d - b3 - 0.006) / 0.010, 2.0)));
        }
        if (t5 > 0.008) {
          float w = smoothstep(b4 - sm, b4 + sm, d);
          col = mix(col, colL5, w);
          seam = max(seam, exp(-pow((d - b4 - 0.006) / 0.010, 2.0)));
        }
        if (t6 > 0.008) {
          float w = smoothstep(b5 - sm, b5 + sm, d);
          col = mix(col, colL6, w);
          seam = max(seam, exp(-pow((d - b5 - 0.006) / 0.010, 2.0)));
        }
        float w7 = smoothstep(b6 - sm, b6 + sm, d);
        col = mix(col, colL7, w7);
        seam = max(seam, exp(-pow((d - b6 - 0.006) / 0.011, 2.0)));

        col *= (1.0 - seam * 0.18);
        float bottomAO = mix(1.0, 0.82, smoothstep(0.18, 0.0, p.y));
        diffuseColor.rgb = max((col + nFine) * bottomAO, vec3(0.012));
        `,
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        // 夜间冷蓝月光边缘轮廓光，令深炭基座与午夜深海星空清晰分离
        if (uNightFactor > 0.05) {
          float rimN = pow(1.0 - clamp(abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.0, 1.0), 2.5);
          totalEmissiveRadiance += vec3(0.32, 0.48, 0.78) * rimN * 0.30 * uNightFactor;
        }
        `,
      );
    },
  });

  const cutawayGeo = buildCutawayWallsGeometry();
  const cutawayMesh = new THREE.Mesh(cutawayGeo, cutawayMat);
  cutawayMesh.receiveShadow = true;
  cutawayMesh.castShadow = true;
  cutawayMesh.customDepthMaterial = jellySpring.sharedDepthMaterial;
  group.add(cutawayMesh);

  // 4. 切片底部封盖
  const bottomGeo = buildBottomCapGeometry();
  const bottomMat = new THREE.MeshStandardMaterial({
    color: '#29282a',
    roughness: 0.95,
    metalness: 0.0,
    envMapIntensity: 0.18,
  });
  jellySpring.injectMaterial(bottomMat, { cacheTag: 'gp-bottom-cap-v2' });
  const bottomMesh = new THREE.Mesh(bottomGeo, bottomMat);
  bottomMesh.position.y = 0.002;
  group.add(bottomMesh);

  // 5. 顶底双圈极细实体倒角水晶微边圈（低透明度精准捕捉水晶折边高光，绝不做成白边框）
  const topRimMat = new THREE.MeshPhysicalMaterial({
    color: '#dff6fa',
    roughness: 0.05,
    metalness: 0.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    envMapIntensity: 1.35,
    transparent: true,
    opacity: 0.13,
    depthWrite: false,
  });
  jellySpring.injectMaterial(topRimMat, { cacheTag: 'gp-crystal-rim-top' });

  const botRimMat = new THREE.MeshPhysicalMaterial({
    color: '#dff4f8',
    emissive: new THREE.Color('#ffffff'),
    emissiveIntensity: 0.04,
    roughness: 0.06,
    metalness: 0.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    envMapIntensity: 1.25,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
  });
  jellySpring.injectMaterial(botRimMat, { cacheTag: 'gp-crystal-rim-bot' });

  const topCrystalRing = createCrystalBevelRing(72, 0.018, 2.11, true);
  const topCrystalMesh = new THREE.Mesh(topCrystalRing.geo, topRimMat);
  topCrystalMesh.renderOrder = 4;
  group.add(topCrystalMesh);

  const botCrystalRing = createCrystalBevelRing(72, 0.017, 0.018, false);
  const botCrystalMesh = new THREE.Mesh(botCrystalRing.geo, botRimMat);
  botCrystalMesh.renderOrder = 4;
  group.add(botCrystalMesh);

  // 预先记录顶圈外周各点地表高度，便于未收到实时水面同步前先贴合基准水线/陆地边缘
  const topRimTerrainY = new Float32Array(topCrystalRing.perimCount);
  for (let i = 0; i < topCrystalRing.perimCount; i += 1) {
    const p = topCrystalRing.loop[i];
    topRimTerrainY[i] = evalBaseTerrainY(p.x, p.z);
  }
  function syncTopCrystalRim(perimHeights, sourceCount) {
    if (!perimHeights || !sourceCount) return;
    const dstCount = topCrystalRing.perimCount;
    topCrystalRing.writeHeights((idx) => {
      const srcIdx = Math.floor((idx / dstCount) * sourceCount) % sourceCount;
      return Math.max(topRimTerrainY[idx] + 0.008, perimHeights[srcIdx]);
    });
    topCrystalRing.posAttr.needsUpdate = true;
  }

  // 6. 悬空地面暖棕柔和浮影（位于 y = -0.36，略偏出底缘强化悬浮于宣纸之上的立体体量感）
  const shadowTex = proceduralAssets?.textures?.floatingShadow;
  const groundShadowGeo = new THREE.PlaneGeometry(SLICE_HALF * 2.74, SLICE_HALF * 2.52);
  groundShadowGeo.rotateX(-Math.PI / 2);
  const groundShadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex || null,
    color: '#ffffff',
    transparent: true,
    depthWrite: false,
    opacity: 0.96,
  });
  const groundShadowMesh = new THREE.Mesh(groundShadowGeo, groundShadowMat);
  groundShadowMesh.position.set(0.36, -0.36, 0.22);
  groundShadowMesh.renderOrder = -2;
  group.add(groundShadowMesh);

  const shadowDayColor = new THREE.Color('#ffffff');
  const shadowNightHaloColor = new THREE.Color('#3c5e94');
  let highWaterMark = 2.16;

  function update(dt, snap, elapsedSec) {
    highWaterMark = Math.max(snap.tideY + 0.045, highWaterMark - dt * 0.022);
    sharedUniforms.uTime.value = elapsedSec;
    sharedUniforms.uTideY.value = snap.tideY;
    sharedUniforms.uHighWaterY.value = highWaterMark;
    sharedUniforms.uClarity.value = snap.clarity;
    sharedUniforms.uTurbidity.value = snap.turbidity;
    sharedUniforms.uNightFactor.value = snap.nightFactor;
    sharedUniforms.uSunDir.value.copy(snap.sunDir);

    // 底部悬浮柔影：日间暖棕柔影随呼吸轻盈收放，夜间转为淡冷蓝月光底晕托起深色基座轮廓
    const breathMod = 1.0 - clamp(jellySpring.state.squash * 0.16, -0.05, 0.05);
    groundShadowMat.color.copy(shadowDayColor).lerp(shadowNightHaloColor, snap.nightFactor);
    groundShadowMat.opacity = lerp(0.96, 0.36, snap.nightFactor) * breathMod;
    groundShadowMesh.position.x = lerp(0.34, -0.06, snap.nightFactor) - snap.sunDir.x * 0.22;
    groundShadowMesh.position.z = lerp(0.24, 0.14, snap.nightFactor) - snap.sunDir.z * 0.16;
    groundShadowMesh.scale.setScalar(1.0 + jellySpring.state.squash * 0.035);
  }

  function reset() {
    highWaterMark = 2.16;
    crownGroup.position.set(0, 0, 0);
    crownGroup.rotation.set(0, 0, 0);
  }

  function dispose() {
    baseTerrainGeo.dispose();
    terrainMat.dispose();
    crownGeo.dispose();
    crownMat.dispose();
    cutawayGeo.dispose();
    cutawayMat.dispose();
    bottomGeo.dispose();
    bottomMat.dispose();
    topCrystalRing.geo.dispose();
    botCrystalRing.geo.dispose();
    topRimMat.dispose();
    botRimMat.dispose();
    groundShadowGeo.dispose();
    groundShadowMat.dispose();
  }

  return {
    group,
    crownGroup,
    baseTerrainGeo,
    baseTerrainMesh,
    crownMesh,
    cutawayMesh,
    topCrystalMesh,
    botCrystalMesh,
    evalCrownMaskRho,
    evalRawTerrainY,
    evalBaseTerrainY,
    evalTotalLandY,
    evalLocalRestWaterY,
    syncTopCrystalRim,
    update,
    reset,
    dispose,
  };
}
