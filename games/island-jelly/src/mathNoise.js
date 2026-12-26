// L0 纯算工具层：确定性 PRNG、2D/3D 噪声与 FBM、圆角方片双射网格映射、纯 Three.js 顶点色几何合批器

import * as THREE from 'three';

export const SLICE_HALF = 3.6;
export const SLICE_SIZE = SLICE_HALF * 2;
export const SLICE_RADIUS = 0.58;
export const SLICE_HEIGHT_REF = 2.2;

export function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0 || 1e-6), 0, 1);
  return t * t * (3 - 2 * t);
}

/** 确定性 Mulberry32 伪随机数生成器 */
export function createRng(seed = 202607) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2i(ix, iz) {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/** 连续 2D Value 噪声（返回值 [0, 1]） */
export function valueNoise2D(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2i(ix, iz);
  const b = hash2i(ix + 1, iz);
  const c = hash2i(ix, iz + 1);
  const d = hash2i(ix + 1, iz + 1);
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uz);
}

/** 2D 多八度 FBM（返回值近似 [-1, 1]） */
export function fbm2D(x, z, octaves = 4) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i += 1) {
    sum += (valueNoise2D(x * freq + 17.3 * i, z * freq - 11.7 * i) * 2 - 1) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.04;
  }
  return sum / (norm || 1);
}

/** 2D 圆角正方形有向距离场（内部 < 0，边界 = 0，外部 > 0） */
export function sdSlice2D(x, z, half = SLICE_HALF, radius = SLICE_RADIUS) {
  const core = half - radius;
  const qx = Math.abs(x) - core;
  const qz = Math.abs(z) - core;
  const ox = Math.max(qx, 0);
  const oz = Math.max(qz, 0);
  return Math.hypot(ox, oz) + Math.min(Math.max(qx, qz), 0) - radius;
}

/**
 * 将单位方形参数 (u, v) ∈ [-1, 1]² 双射映射到圆角切片 (x, z)。
 * 外圈 max(|u|, |v|) == 1 严格落在 sdSlice2D == 0 边界上，保证地形、地层切面、水面与水壁零缝隙咬合。
 */
export function mapGridToRoundedSlice(u, v, out = { x: 0, z: 0 }, half = SLICE_HALF, radius = SLICE_RADIUS) {
  const m = Math.max(Math.abs(u), Math.abs(v));
  if (m < 1e-7) {
    out.x = 0;
    out.z = 0;
    return out;
  }
  const core = half - radius;
  const px = (u / m) * half;
  const pz = (v / m) * half;
  const cx = clamp(px, -core, core);
  const cz = clamp(pz, -core, core);
  const dx = px - cx;
  const dz = pz - cz;
  let bx = px;
  let bz = pz;
  if (dx !== 0 || dz !== 0) {
    const len = Math.hypot(dx, dz) || 1;
    bx = cx + (dx / len) * radius;
    bz = cz + (dz / len) * radius;
  }
  out.x = bx * m;
  out.z = bz * m;
  return out;
}

/** 构造圆角边界逆时针点环（4 * segPerSide 个点，直接对应 N×N 网格最外圈） */
export function buildSlicePerimeterLoop(segPerSide, half = SLICE_HALF, radius = SLICE_RADIUS) {
  const total = segPerSide * 4;
  const pts = new Array(total);
  const tmp = { x: 0, z: 0 };
  let idx = 0;

  const pushUV = (u, v) => {
    mapGridToRoundedSlice(u, v, tmp, half, radius);
    // 解析计算圆角框外法线
    const core = half - radius;
    const cx = clamp(tmp.x, -core, core);
    const cz = clamp(tmp.z, -core, core);
    let nx = tmp.x - cx;
    let nz = tmp.z - cz;
    const len = Math.hypot(nx, nz);
    if (len > 1e-5) {
      nx /= len;
      nz /= len;
    } else if (Math.abs(tmp.x) > Math.abs(tmp.z)) {
      nx = Math.sign(tmp.x) || 1;
      nz = 0;
    } else {
      nx = 0;
      nz = Math.sign(tmp.z) || 1;
    }
    pts[idx++] = { x: tmp.x, z: tmp.z, nx, nz, u, v };
  };

  // 底前边 (v = +1, u: -1 -> +1)
  for (let i = 0; i < segPerSide; i += 1) {
    pushUV(-1 + (2 * i) / segPerSide, 1);
  }
  // 右边 (u = +1, v: +1 -> -1)
  for (let i = 0; i < segPerSide; i += 1) {
    pushUV(1, 1 - (2 * i) / segPerSide);
  }
  // 后边 (v = -1, u: +1 -> -1)
  for (let i = 0; i < segPerSide; i += 1) {
    pushUV(1 - (2 * i) / segPerSide, -1);
  }
  // 左边 (u = -1, v: -1 -> +1)
  for (let i = 0; i < segPerSide; i += 1) {
    pushUV(-1, -1 + (2 * i) / segPerSide);
  }

  return pts;
}

/**
 * 纯 Three.js 离线顶点色与 UV 几何合并器，用于按材质静态合批压降 DrawCall。
 * parts: Array<{ geometry: THREE.BufferGeometry, color?: THREE.Color|number|string, matrix?: THREE.Matrix4 }>
 */
export function mergeColorGeometries(parts) {
  let totalVerts = 0;
  let anyHasUv = false;
  const prepared = [];
  const tmpColor = new THREE.Color();
  const tmpNormMat = new THREE.Matrix3();
  const tmpVec = new THREE.Vector3();

  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    if (!part?.geometry) continue;
    const src = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
    if (part.matrix) {
      src.applyMatrix4(part.matrix);
      // 负行列式镜像矩阵会反转三角形绕序，交换 (v+1, v+2) 恢复逆时针正面朝向防背面剔除破面
      if (part.matrix.determinant() < 0) {
        const attrs = ['position', 'normal', 'color', 'uv'];
        for (let a = 0; a < attrs.length; a += 1) {
          const attr = src.getAttribute(attrs[a]);
          if (!attr) continue;
          const itemSize = attr.itemSize;
          for (let v = 0; v + 2 < attr.count; v += 3) {
            for (let k = 0; k < itemSize; k += 1) {
              const i1 = (v + 1) * itemSize + k;
              const i2 = (v + 2) * itemSize + k;
              const tmp = attr.array[i1];
              attr.array[i1] = attr.array[i2];
              attr.array[i2] = tmp;
            }
          }
        }
      }
    }
    if (!src.getAttribute('normal')) {
      src.computeVertexNormals();
    } else if (part.matrix) {
      // 确保非均匀缩放后的法线依然单位长度
      const normAttr = src.getAttribute('normal');
      tmpNormMat.getNormalMatrix(part.matrix);
      for (let v = 0; v < normAttr.count; v += 1) {
        tmpVec.fromBufferAttribute(normAttr, v).normalize();
        normAttr.setXYZ(v, tmpVec.x, tmpVec.y, tmpVec.z);
      }
    }
    if (src.getAttribute('uv')) anyHasUv = true;
    const posAttr = src.getAttribute('position');
    totalVerts += posAttr.count;
    prepared.push({ geo: src, color: part.color });
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const uvs = anyHasUv ? new Float32Array(totalVerts * 2) : null;

  let offset = 0;
  for (let i = 0; i < prepared.length; i += 1) {
    const { geo, color } = prepared[i];
    const pos = geo.getAttribute('position');
    const norm = geo.getAttribute('normal');
    const uvAttr = geo.getAttribute('uv');
    const existingCol = geo.getAttribute('color');
    const hasExplicitColor = color !== undefined && color !== null;
    if (hasExplicitColor) tmpColor.set(color);

    for (let v = 0; v < pos.count; v += 1) {
      const dst = (offset + v) * 3;
      positions[dst] = pos.getX(v);
      positions[dst + 1] = pos.getY(v);
      positions[dst + 2] = pos.getZ(v);

      normals[dst] = norm.getX(v);
      normals[dst + 1] = norm.getY(v);
      normals[dst + 2] = norm.getZ(v);

      if (uvs) {
        const uvDst = (offset + v) * 2;
        uvs[uvDst] = uvAttr ? uvAttr.getX(v) : 0;
        uvs[uvDst + 1] = uvAttr ? uvAttr.getY(v) : 0;
      }

      if (existingCol && !hasExplicitColor) {
        colors[dst] = existingCol.getX(v);
        colors[dst + 1] = existingCol.getY(v);
        colors[dst + 2] = existingCol.getZ(v);
      } else if (hasExplicitColor) {
        colors[dst] = tmpColor.r;
        colors[dst + 1] = tmpColor.g;
        colors[dst + 2] = tmpColor.b;
      } else {
        colors[dst] = 1;
        colors[dst + 1] = 1;
        colors[dst + 2] = 1;
      }
    }
    offset += pos.count;
    geo.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  if (uvs) merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.computeBoundingSphere();
  return merged;
}

/** 共享 GLSL 3D 噪声、FBM 与双层 Voronoi 焦散工具段（供地形、地层与水体复用） */
export const GLSL_NOISE_CHUNK = /* glsl */ `
float gpHash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

vec2 gpHash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

float gpNoise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float n000 = gpHash31(i + vec3(0.0, 0.0, 0.0));
  float n100 = gpHash31(i + vec3(1.0, 0.0, 0.0));
  float n010 = gpHash31(i + vec3(0.0, 1.0, 0.0));
  float n110 = gpHash31(i + vec3(1.0, 1.0, 0.0));
  float n001 = gpHash31(i + vec3(0.0, 0.0, 1.0));
  float n101 = gpHash31(i + vec3(1.0, 0.0, 1.0));
  float n011 = gpHash31(i + vec3(0.0, 1.0, 1.0));
  float n111 = gpHash31(i + vec3(1.0, 1.0, 1.0));
  float nx00 = mix(n000, n100, u.x);
  float nx10 = mix(n010, n110, u.x);
  float nx01 = mix(n001, n101, u.x);
  float nx11 = mix(n011, n111, u.x);
  return mix(mix(nx00, nx10, u.y), mix(nx01, nx11, u.y), u.z);
}

float gpFbm3(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    v += a * (gpNoise3(p) * 2.0 - 1.0);
    p = p * 2.03 + vec3(13.7, 7.1, 19.3);
    a *= 0.5;
  }
  return v;
}

float gpVoronoiEdge(vec2 uv, float phase) {
  vec2 n = floor(uv);
  vec2 f = fract(uv);
  float md1 = 8.0;
  float md2 = 8.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = gpHash22(n + g);
      o = 0.5 + 0.42 * sin(phase + 6.28318 * o);
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < md1) {
        md2 = md1;
        md1 = d;
      } else if (d < md2) {
        md2 = d;
      }
    }
  }
  float edge = sqrt(md2) - sqrt(md1);
  return 1.0 - smoothstep(0.0, 0.24, edge);
}

float gpCausticPattern(vec2 uv, float time) {
  float c1 = gpVoronoiEdge(uv * 2.65 + vec2(time * 0.22, -time * 0.16), time * 0.78);
  float c2 = gpVoronoiEdge(uv * 3.85 + vec2(-time * 0.19, time * 0.24) + 3.7, time * 0.62 + 1.4);
  float combined = max(c1 * 0.72 + c2 * 0.56, min(c1, c2) * 1.35);
  return pow(clamp(combined, 0.0, 1.0), 2.15);
}
`;
