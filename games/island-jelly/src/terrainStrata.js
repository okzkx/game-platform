// L2 地形潮池与五层地层层：左低右高圆角切片高度场、2 个独立蓄水岩间潮池、动态湿沙带、双层 Voronoi 焦散与 5 层噪声地质切面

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
  smoothstep,
} from './mathNoise.js';

export const TERRAIN_SEG = 96;

/** 两处天然凹陷岩间小潮池定义（退潮后仍保留一汪清澈浅水） */
export const TIDEPOOLS = [
  { id: 'poolA', x: 1.62, z: 0.96, radius: 0.54, floorY: 0.9, retainY: 1.15 },
  { id: 'poolB', x: 0.44, z: 1.74, radius: 0.44, floorY: 0.88, retainY: 1.09 },
];

/** 主岛青苔山冠中心（沉睡巨型岛蟹正下方托举点，与潮池 A 留出清爽沙滩过渡带） */
export const ISLAND_PEAK_CENTER = { x: 1.48, z: -1.16 };

/**
 * 评估基底地形高度（含左前深海、S 形缓坡沙滩、右后岛座台地与两处岩间潮池）。
 * 保持水体覆盖面积约 62%–65%，岸线呈柔和 S 曲线绝不直线斜切。
 */
export function evalBaseTerrainY(x, z) {
  // 沿左前 (-1,+1) → 右后 (+1,-1) 的主轴梯度 + S 形岸线弯折
  const curveWarp = Math.sin((x + z) * 0.52) * 0.14 + fbm2D(x * 0.36 + 2.4, z * 0.36 - 1.8, 3) * 0.14;
  const diag = (x - z) / (SLICE_HALF * 2) + 0.5 + curveWarp;

  // 左前深海平坦海床 (0.36~0.50) → 中部缓坡浅滩 → 右后陆地沙岸台地 (1.28~1.44)
  const shoal = smoothstep(0.32, 0.72, diag);
  const landRise = smoothstep(0.56, 0.88, diag);
  let y = 0.38 + shoal * 0.76 + landRise * 0.24;

  // 右后主岛座缓坡隆起（四周自然环抱，供上方青苔山冠无缝盖合）
  const dxI = x - ISLAND_PEAK_CENTER.x;
  const dzI = z - ISLAND_PEAK_CENTER.z;
  const rIsland = Math.hypot(dxI * 0.86, dzI * 0.94);
  const islandShoulder = Math.exp(-rIsland * rIsland * 0.26) * 0.38;
  y += islandShoulder;

  // 自然微地形细起伏（海床沙波与沙滩柔和纹理）
  y += fbm2D(x * 0.82 - 4.1, z * 0.82 + 3.2, 3) * 0.065;

  // 雕刻 2 个带柔和岩缘的环形凹陷潮池
  for (let i = 0; i < TIDEPOOLS.length; i += 1) {
    const p = TIDEPOOLS[i];
    const d = Math.hypot(x - p.x, z - p.z) / p.radius;
    if (d < 1.55) {
      const basin = 1 - smoothstep(0.0, 0.92, d);
      const rim = Math.exp(-Math.pow((d - 1.04) / 0.28, 2)) * 0.13;
      y = lerp(y, p.floorY, basin * 0.88) + rim;
    }
  }

  return clamp(y, 0.26, 1.72);
}

/** 评估右后主岛青苔山冠增量高度（挂载在可随巨蟹抬升的 crownGroup 上） */
export function evalIslandCrownOffsetY(x, z) {
  const dx = x - ISLAND_PEAK_CENTER.x;
  const dz = z - ISLAND_PEAK_CENTER.z;
  const dist = Math.hypot(dx * 0.86, dz * 0.94);
  const mask = 1 - smoothstep(0.55, 1.54, dist);
  if (mask <= 0.001) return 0;
  const ridge = Math.exp(-Math.pow((dx - 0.25) * 0.95, 2) - Math.pow((dz + 0.12) * 1.0, 2));
  const detail = fbm2D(x * 1.15 + 5.2, z * 1.15 - 3.6, 3) * 0.10;
  return (mask * 0.44 + ridge * 0.26 + detail * mask) * smoothstep(0.0, 0.25, mask);
}

/** 返回含青苔山冠在内的总地表高度（用于摆放树、灯塔与沉睡态地形查询） */
export function evalTotalLandY(x, z) {
  return evalBaseTerrainY(x, z) + evalIslandCrownOffsetY(x, z);
}

/**
 * 计算任意 (x, z) 的静态水位（耦合大海潮位与 2 处退潮独立蓄水潮池）。
 * 退潮时岩缘高于海面露出干沙礁石，潮池内部仍保持清澈蓄水。
 */
export function evalLocalRestWaterY(x, z, tideY) {
  let wY = tideY;
  for (let i = 0; i < TIDEPOOLS.length; i += 1) {
    const p = TIDEPOOLS[i];
    const d = Math.hypot(x - p.x, z - p.z) / p.radius;
    if (d < 0.94) {
      const poolMask = 1 - smoothstep(0.74, 0.94, d);
      wY = Math.max(wY, lerp(tideY, p.retainY, poolMask));
    }
  }
  return wY;
}

/** 构造与圆角边界严格咬合的顶面地形 BufferGeometry */
function buildBaseTerrainGeometry() {
  const n = TERRAIN_SEG;
  const stride = n + 1;
  const count = stride * stride;
  const positions = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  const tmp = { x: 0, z: 0 };

  for (let iz = 0; iz <= n; iz += 1) {
    const v = -1 + (2 * iz) / n;
    for (let ix = 0; ix <= n; ix += 1) {
      const u = -1 + (2 * ix) / n;
      mapGridToRoundedSlice(u, v, tmp);
      const y = evalBaseTerrainY(tmp.x, tmp.z);
      const idx = iz * stride + ix;
      positions[idx * 3] = tmp.x;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = tmp.z;
      uvs[idx * 2] = (u + 1) * 0.5;
      uvs[idx * 2 + 1] = (v + 1) * 0.5;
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
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();
  return geo;
}

/** 构造无缝贴合岛座台地的可抬升青苔草丘山冠（供 7.8 放棕榈灯塔、7.9 随巨蟹驮山起身） */
function buildIslandCrownGeometry() {
  const segR = 28;
  const segA = 48;
  const maxR = 1.56;
  const vertCount = (segR + 1) * (segA + 1);
  const positions = new Float32Array(vertCount * 3);
  const colors = new Float32Array(vertCount * 3);
  const baseCol = new THREE.Color('#7f9468');
  const brightCol = new THREE.Color('#a3b07e');
  const darkCol = new THREE.Color('#55684a');
  const sandEdgeCol = new THREE.Color('#c8ba9c');
  const tmpC = new THREE.Color();

  for (let ir = 0; ir <= segR; ir += 1) {
    const fr = ir / segR;
    const rad = fr * maxR;
    for (let ia = 0; ia <= segA; ia += 1) {
      const ang = (ia / segA) * Math.PI * 2;
      const wx = clamp(ISLAND_PEAK_CENTER.x + Math.cos(ang) * rad * 1.14, -SLICE_HALF + 0.08, SLICE_HALF - 0.08);
      const wz = clamp(ISLAND_PEAK_CENTER.z + Math.sin(ang) * rad * 1.04, -SLICE_HALF + 0.08, SLICE_HALF - 0.08);
      const baseY = evalBaseTerrainY(wx, wz);
      const offsetY = evalIslandCrownOffsetY(wx, wz);
      // 外圈裙边向下轻压 0.05 嵌入沙床，沉睡态无缝隙，抬升态自带圆润草丘厚底
      const skirtDip = smoothstep(0.76, 1.0, fr) * -0.05;
      const wy = baseY + offsetY + skirtDip;

      const idx = ir * (segA + 1) + ia;
      positions[idx * 3] = wx;
      positions[idx * 3 + 1] = wy;
      positions[idx * 3 + 2] = wz;

      const n = fbm2D(wx * 2.2, wz * 2.2, 3);
      tmpC.copy(baseCol);
      if (n > 0) tmpC.lerp(brightCol, n * 0.42);
      else tmpC.lerp(darkCol, -n * 0.36);
      tmpC.lerp(sandEdgeCol, smoothstep(0.72, 0.98, fr) * 0.72);

      colors[idx * 3] = tmpC.r;
      colors[idx * 3 + 1] = tmpC.g;
      colors[idx * 3 + 2] = tmpC.b;
    }
  }

  const indices = new Uint32Array(segR * segA * 6);
  let ptr = 0;
  for (let ir = 0; ir < segR; ir += 1) {
    for (let ia = 0; ia < segA; ia += 1) {
      const a = ir * (segA + 1) + ia;
      const b = a + 1;
      const c = a + (segA + 1);
      const d = c + 1;
      indices[ptr++] = a;
      indices[ptr++] = b;
      indices[ptr++] = c;
      indices[ptr++] = b;
      indices[ptr++] = d;
      indices[ptr++] = c;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();
  return geo;
}

/** 构造与地形顶网外圈 100% 顶点咬合的 5 层地质垂直切面与底部封盖 */
function buildCutawayWallsGeometry() {
  const perimeter = buildSlicePerimeterLoop(TERRAIN_SEG);
  const count = perimeter.length;
  const rows = 14; // 垂直细分，便于果冻形变弯曲顺滑
  const ringStride = count + 1;
  const vertCount = (rows + 1) * ringStride;

  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const topHeights = new Float32Array(vertCount);
  const uvs = new Float32Array(vertCount * 2);

  for (let r = 0; r <= rows; r += 1) {
    const vFrac = r / rows; // 0 = 顶部地形切线, 1 = y=0 切片底面
    // 底部极轻微 0.05 圆角收口，增强树脂微缩标本厚重感
    const bottomInset = vFrac > 0.92 ? smoothstep(0.92, 1.0, vFrac) * 0.045 : 0;
    for (let i = 0; i <= count; i += 1) {
      const p = perimeter[i % count];
      const topY = evalBaseTerrainY(p.x, p.z);
      const y = lerp(topY, 0.0, vFrac);
      const idx = r * ringStride + i;

      positions[idx * 3] = p.x - p.nx * bottomInset;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = p.z - p.nz * bottomInset;

      normals[idx * 3] = p.nx;
      normals[idx * 3 + 1] = vFrac > 0.94 ? -0.35 : 0;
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

/** 构造 y=0 底部圆角暗岩封底板（防止低角观察穿底） */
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

  const geo = new THREE.ShapeGeometry(shape, 12);
  geo.rotateX(Math.PI / 2);
  return geo;
}

export function createTerrainAndStrata(jellySpring) {
  const group = new THREE.Group();
  group.name = 'TerrainAndStrataGroup';

  // 可随巨蟹抬升的岛冠分组（沉睡态 y=0，7.8 将棕榈/草簇/灯塔挂入此组）
  const crownGroup = new THREE.Group();
  crownGroup.name = 'IslandCrownGroup';
  group.add(crownGroup);

  const sharedUniforms = {
    uTime: { value: 0 },
    uTideY: { value: 1.15 },
    uHighWaterY: { value: 1.2 },
    uClarity: { value: 0.78 },
    uTurbidity: { value: 0 },
    uNightFactor: { value: 0 },
    uSunDir: { value: new THREE.Vector3(-0.4, 0.79, 0.45) },
  };

  // 1. 顶面地形材质：干沙 / 湿沙暗带 / 水下青沙 / 双层相移 Voronoi 明锐焦散
  const terrainMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 0.45,
  });

  jellySpring.injectMaterial(terrainMat, {
    cacheTag: 'gp-terrain-caustics-v1',
    exportUndeformed: true,
    extraCompile: (shader) => {
      Object.assign(shader.uniforms, sharedUniforms);
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <common>',
        `#include <common>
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
          float dA = length(xz - vec2(${TIDEPOOLS[0].x.toFixed(2)}, ${TIDEPOOLS[0].z.toFixed(2)})) / ${TIDEPOOLS[0].radius.toFixed(2)};
          wy = max(wy, mix(uTideY, ${TIDEPOOLS[0].retainY.toFixed(2)}, 1.0 - smoothstep(0.74, 0.94, dA)));
          float dB = length(xz - vec2(${TIDEPOOLS[1].x.toFixed(2)}, ${TIDEPOOLS[1].z.toFixed(2)})) / ${TIDEPOOLS[1].radius.toFixed(2)};
          wy = max(wy, mix(uTideY, ${TIDEPOOLS[1].retainY.toFixed(2)}, 1.0 - smoothstep(0.74, 0.94, dB)));
          return wy;
        }
        `,
      );

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 wp = vGpUndeformedPos;
        float localWaterY = gpLocalWaterY(wp.xz);
        float waterDepth = localWaterY - wp.y;
        float grain = (gpNoise3(wp * 14.0) - 0.5) * 0.08 + gpFbm3(wp * 1.4) * 0.04;

        // 莫兰迪低饱和海沙色阶（干沙 #ddd0b4 → 湿沙 #b5a484 → 水下偏青沙 #8f9e95，受光自然不死白）
        vec3 drySand = vec3(0.605, 0.518, 0.365);
        vec3 wetSand = vec3(0.398, 0.320, 0.208);
        vec3 subSand = vec3(0.305, 0.325, 0.275);
        vec3 rockTint = vec3(0.325, 0.312, 0.282);

        float wetMask = 1.0 - smoothstep(localWaterY - 0.015, uHighWaterY + 0.06, wp.y);
        float subMask = smoothstep(-0.01, 0.06, waterDepth);
        vec3 baseCol = mix(drySand, wetSand, wetMask);
        baseCol = mix(baseCol, subSand, subMask);

        // 潮池边缘与主岛坡脚的自然礁岩肌理
        float dPoolA = abs(length(wp.xz - vec2(${TIDEPOOLS[0].x.toFixed(2)}, ${TIDEPOOLS[0].z.toFixed(2)})) - ${TIDEPOOLS[0].radius.toFixed(2)});
        float dPoolB = abs(length(wp.xz - vec2(${TIDEPOOLS[1].x.toFixed(2)}, ${TIDEPOOLS[1].z.toFixed(2)})) - ${TIDEPOOLS[1].radius.toFixed(2)});
        float rimRock = max(1.0 - smoothstep(0.05, 0.24, dPoolA), 1.0 - smoothstep(0.05, 0.20, dPoolB));
        baseCol = mix(baseCol, rockTint, rimRock * 0.55);

        // 水下深处 Beer-Lambert 光学吸收（红光先吸收、深海自然偏青碧）
        if (waterDepth > 0.0) {
          vec3 beer = exp(-vec3(0.62, 0.22, 0.18) * waterDepth * 1.35);
          baseCol *= mix(vec3(1.0), beer, 0.68 * (1.0 - uTurbidity * 0.5));
          // 浑浊泥沙云覆盖海底
          baseCol = mix(baseCol, vec3(0.24, 0.16, 0.095), uTurbidity * clamp(waterDepth * 1.4, 0.0, 0.82));
        }

        // 双层相移 Voronoi 海底明锐焦散（细丝织网质感、浅滩温润、中深水明锐、上限 +0.34 保青碧色阶）
        if (waterDepth > 0.02) {
          vec2 refractUv = wp.xz - wp.y * (uSunDir.xz / max(uSunDir.y, 0.35)) * 0.32;
          float caust = pow(clamp(gpCausticPattern(refractUv, uTime), 0.0, 1.0), 1.38);
          float depthCurve = mix(0.24, 1.0, smoothstep(0.05, 0.34, waterDepth))
                           * (1.0 - 0.52 * smoothstep(0.92, 1.42, waterDepth));
          float sunVis = smoothstep(0.08, 0.42, uSunDir.y);
          float clarityPow = pow(clamp(uClarity, 0.0, 1.0), 1.45);
          float caustAmp = caust * depthCurve * clarityPow * (1.0 - uTurbidity * 0.94)
                         * mix(sunVis * 0.34, 0.09, uNightFactor);
          vec3 caustColor = mix(vec3(0.95, 0.98, 0.92), vec3(0.62, 0.80, 1.0), uNightFactor);
          baseCol += caustColor * min(caustAmp, 0.34);
        }

        diffuseColor.rgb = max(baseCol + grain, vec3(0.02));
        `,
      );

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float gpWetRough = 1.0 - smoothstep(gpLocalWaterY(vGpUndeformedPos.xz) - 0.02, uHighWaterY + 0.06, vGpUndeformedPos.y);
        roughnessFactor = mix(0.88, 0.42, gpWetRough);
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

  // 2. 青苔山冠网格（挂在 crownGroup 上，7.9 随巨蟹抬升）
  const crownMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.0,
    envMapIntensity: 0.32,
  });
  jellySpring.injectMaterial(crownMat, { cacheTag: 'gp-island-crown-v1' });
  const crownGeo = buildIslandCrownGeometry();
  const crownMesh = new THREE.Mesh(crownGeo, crownMat);
  crownMesh.receiveShadow = true;
  crownMesh.castShadow = true;
  crownMesh.customDepthMaterial = jellySpring.sharedDepthMaterial;
  crownGroup.add(crownMesh);

  // 3. 5 层程序化噪声地质垂直剖面（严禁平直机械色带与白胶条）
  const cutawayMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.35,
  });
  jellySpring.injectMaterial(cutawayMat, {
    cacheTag: 'gp-strata-cutaway-v1',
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
        ${GLSL_NOISE_CHUNK}
        `,
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 p = vGpUndeformedPos;
        float topY = max(vGpTopY, 0.25);
        // 归一化埋深 depthFrac：0 = 地表切线，1 = 底部玄武岩基座
        float depthFrac = clamp((topY - p.y) / topY, 0.0, 1.0);

        float nLow = gpFbm3(vec3(p.x * 0.55, p.y * 0.65, p.z * 0.55));
        float nMid = gpFbm3(vec3(p.x * 1.9 + 5.2, p.y * 3.2, p.z * 1.9 - 3.7));
        float nFine = (gpNoise3(p * 18.0) - 0.5) * 0.055;

        // 5 层莫兰迪博物地质色阶（严格对齐美术总监 HEX 规格并转线性空间）
        vec3 colSandDry = vec3(0.605, 0.518, 0.365);  // #ddd0b4
        vec3 colSandWet = vec3(0.398, 0.320, 0.208);  // #b5a484
        vec3 colHumusTop = vec3(0.262, 0.084, 0.030); // #8c5230
        vec3 colHumusBot = vec3(0.156, 0.045, 0.017); // #6e3c22
        vec3 colPeat = vec3(0.046, 0.017, 0.009);     // #3d2318
        vec3 colSandstone = vec3(0.338, 0.178, 0.080);// #9d7550
        vec3 colBasaltTop = vec3(0.042, 0.042, 0.042);// #3a3a3a
        vec3 colBasaltBot = vec3(0.020, 0.021, 0.024);// #27282b

        // 顶部砂层区分湿沙/干沙
        float isWetEdge = smoothstep(uTideY + 0.08, uTideY - 0.04, topY);
        vec3 layerSand = mix(colSandDry, colSandWet, isWetEdge);

        // 腐殖表土（带小石子噪点）
        float pebble = smoothstep(0.76, 0.84, gpNoise3(p * 26.0)) * 0.07;
        vec3 layerHumus = mix(colHumusTop, colHumusBot, smoothstep(0.06, 0.30, depthFrac)) + vec3(pebble);

        // 细砂岩带水平沉积细纹
        float sandStripes = sin(p.y * 46.0 + nLow * 3.4) * 0.024;
        vec3 layerSandstone = colSandstone + vec3(sandStripes);

        // 深炭灰玄武岩基座带弯曲水平岩层细纹 (#4a4a4c)
        float rockWave = sin(p.y * 34.0 + nLow * 5.2 + nMid * 1.4);
        float rockLine = smoothstep(0.82, 0.96, rockWave);
        vec3 layerBasalt = mix(colBasaltTop, colBasaltBot, smoothstep(0.60, 0.98, depthFrac));
        layerBasalt = mix(layerBasalt, vec3(0.072, 0.072, 0.076), rockLine * 0.55);

        // 5 层噪声起伏交界（柔和 smoothstep 过渡，绝无机械白线）
        float b1 = 0.075 + nMid * 0.018;
        float b2 = 0.295 + nLow * 0.042 + nMid * 0.015;
        float b3 = 0.375 + nLow * 0.040 + nMid * 0.016;
        float b4 = 0.615 + nLow * 0.055 + nMid * 0.018;

        vec3 col = layerSand;
        col = mix(col, layerHumus, smoothstep(b1 - 0.014, b1 + 0.014, depthFrac));
        col = mix(col, colPeat, smoothstep(b2 - 0.012, b2 + 0.012, depthFrac));
        col = mix(col, layerSandstone, smoothstep(b3 - 0.014, b3 + 0.014, depthFrac));
        col = mix(col, layerBasalt, smoothstep(b4 - 0.016, b4 + 0.016, depthFrac));

        // 底部圆角接触压暗 14%
        float bottomAO = mix(1.0, 0.84, smoothstep(0.86, 1.0, depthFrac));
        diffuseColor.rgb = max((col + nFine) * bottomAO, vec3(0.012));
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
    color: '#27282b',
    roughness: 0.95,
    metalness: 0.0,
    envMapIntensity: 0.2,
  });
  jellySpring.injectMaterial(bottomMat, { cacheTag: 'gp-bottom-cap-v1' });
  const bottomMesh = new THREE.Mesh(bottomGeo, bottomMat);
  bottomMesh.position.y = 0.002;
  group.add(bottomMesh);

  // 5. 柔和画廊落地接触阴影椭圆（放在 y = -0.015，使整块树脂果冻稳落暖纸台面）
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 256;
  shadowCanvas.height = 256;
  const sctx = shadowCanvas.getContext('2d');
  const grad = sctx.createRadialGradient(128, 128, 22, 128, 128, 122);
  grad.addColorStop(0.0, 'rgba(62, 48, 30, 0.26)');
  grad.addColorStop(0.55, 'rgba(62, 48, 30, 0.14)');
  grad.addColorStop(1.0, 'rgba(62, 48, 30, 0.0)');
  sctx.fillStyle = grad;
  sctx.fillRect(0, 0, 256, 256);
  const shadowTex = new THREE.CanvasTexture(shadowCanvas);
  const groundShadowGeo = new THREE.PlaneGeometry(SLICE_HALF * 2.55, SLICE_HALF * 2.55);
  groundShadowGeo.rotateX(-Math.PI / 2);
  const groundShadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.85,
  });
  const groundShadowMesh = new THREE.Mesh(groundShadowGeo, groundShadowMat);
  groundShadowMesh.position.set(0.18, -0.018, 0.16);
  groundShadowMesh.renderOrder = -2;
  group.add(groundShadowMesh);

  let highWaterMark = 1.2;

  function update(dt, snap, elapsedSec) {
    // 退潮后湿沙带缓慢风干（约 6 秒渐退）
    highWaterMark = Math.max(snap.tideY + 0.045, highWaterMark - dt * 0.022);
    sharedUniforms.uTime.value = elapsedSec;
    sharedUniforms.uTideY.value = snap.tideY;
    sharedUniforms.uHighWaterY.value = highWaterMark;
    sharedUniforms.uClarity.value = snap.clarity;
    sharedUniforms.uTurbidity.value = snap.turbidity;
    sharedUniforms.uNightFactor.value = snap.nightFactor;
    sharedUniforms.uSunDir.value.copy(snap.sunDir);
    groundShadowMat.opacity = lerp(0.88, 0.35, snap.nightFactor);
  }

  function reset() {
    highWaterMark = 1.22;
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
    groundShadowGeo.dispose();
    groundShadowMat.dispose();
    shadowTex.dispose();
  }

  return {
    group,
    crownGroup,
    baseTerrainMesh,
    crownMesh,
    cutawayMesh,
    evalBaseTerrainY,
    evalTotalLandY,
    evalLocalRestWaterY,
    update,
    reset,
    dispose,
  };
}
