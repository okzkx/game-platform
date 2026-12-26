/**
 * L0 三段赛璐璐 NPR 管线与几何构建核心
 * 职责边界：程序化 3 阶硬切渐变 DataTexture、分层深炭褐背面膨胀描边材质（带远景限幅防黑坨）、
 * 显式 X 轴镜像绕序翻转（mirrorGeometryX）、非索引多面体平滑法线焊缝（aOutlineNormal）、
 * 静态子部件顶点色合批与离屏 Canvas 铆钉/面板/砂岩/黄铜桨盘贴图生成。
 */
import * as THREE from 'three';
import { clamp, createRng } from './skyMath.js';

/** 统一主色板常量（地中海晴空与《红猪》复古柴油朋克） */
export const SKY_PALETTE = {
  // 晴空与海面
  skyDayTop: '#1d65b8',
  skyDayMid: '#5ca6e6',
  skyDayHor: '#f9d89c',
  skyDuskTop: '#281c3e',
  skyDuskMid: '#a63d4a',
  skyDuskHor: '#f29d52',
  oceanDayDeep: '#1976b8',
  oceanDayShallow: '#48b8c8',
  oceanDuskDeep: '#223a62',
  oceanDuskShallow: '#4a547a',
  // 地形与云层
  sandstoneBright: '#c8643c',
  sandstoneMid: '#b85d3d',
  sandstoneDark: '#8a3e28',
  islandGrass: '#6fa442',
  cloudWarm: '#fff8ee',
  // 战机与 Boss
  kestrelRed: '#d9382e',
  anvilOlive: '#56743a',
  swallowSilver: '#8fb4d2',
  brassBright: '#d9a441',
  brassDark: '#8c6420',
  enemyScoutYellow: '#e0b030',
  enemyBomberBlue: '#4e6a8e',
  enemyBaronWine: '#9e202c',
  bossSteel: '#7a8a96',
  bossSteelDark: '#55636e',
  bossCharred: '#2a2220',
  // 分层深炭褐墨线
  inkCharcoal: '#241814',
  inkSub: '#3d281f',
  inkTerrain: '#4a2a1e',
};

/** 构造 32×1 三阶硬切赛璐璐渐变带（NearestFilter 禁用 mipmap，确保明快色阶不灰泥） */
export function createToonGradientTexture() {
  const width = 32;
  const data = new Uint8Array(width * 4);
  for (let i = 0; i < width; i++) {
    // 暗部阶 [0..13] -> 124 (0.486)，中调阶 [14..23] -> 206 (0.808)，高光阶 [24..31] -> 255
    const v = i < 14 ? 124 : i < 24 ? 206 : 255;
    const o = i * 4;
    data[o] = v;
    data[o + 1] = v;
    data[o + 2] = v;
    data[o + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, width, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** 创建三段赛璐璐材质（自动绑定共享 gradientMap，保留清晰固有色与可选顶点色） */
export function createToonMaterial(colorHex, gradientTex, opts = {}) {
  return new THREE.MeshToonMaterial({
    color: colorHex,
    gradientMap: gradientTex,
    map: opts.map || null,
    vertexColors: Boolean(opts.vertexColors),
    emissive: opts.emissive ? new THREE.Color(opts.emissive) : new THREE.Color('#000000'),
    emissiveIntensity: opts.emissiveIntensity || 0,
    side: opts.side ?? THREE.FrontSide,
    transparent: Boolean(opts.transparent),
    opacity: opts.opacity ?? 1.0,
    fog: opts.fog ?? true,
  });
}

/** 三档分层背面膨胀墨线规格（世界厚度 + 视距屏幕占比上限防远景糊黑坨） */
const OUTLINE_TIERS = {
  fighter: { thickness: 0.028, screenCap: 0.0044, fadeStart: 190, fadeEnd: 290, color: SKY_PALETTE.inkCharcoal },
  fighterBrass: { thickness: 0.036, screenCap: 0.0056, fadeStart: 180, fadeEnd: 280, color: SKY_PALETTE.brassBright },
  airship: { thickness: 0.115, screenCap: 0.0038, fadeStart: 320, fadeEnd: 560, color: SKY_PALETTE.inkCharcoal },
  airshipPart: { thickness: 0.048, screenCap: 0.0040, fadeStart: 280, fadeEnd: 480, color: SKY_PALETTE.inkSub },
  terrain: { thickness: 0.095, screenCap: 0.0030, fadeStart: 220, fadeEnd: 380, color: SKY_PALETTE.inkTerrain },
};

/**
 * 创建按尺度分层的深炭褐背面膨胀描边材质（支持实例化网格与普通网格双路径）
 */
export function createInkOutlineMaterial(tier = 'fighter', opts = {}) {
  const cfg = OUTLINE_TIERS[tier] || OUTLINE_TIERS.fighter;
  const col = new THREE.Color(opts.color || cfg.color);
  return new THREE.ShaderMaterial({
    uniforms: {
      uInkColor: { value: col },
      uThickness: { value: opts.thickness ?? cfg.thickness },
      uScreenCap: { value: opts.screenCap ?? cfg.screenCap },
      uFadeStart: { value: cfg.fadeStart },
      uFadeEnd: { value: cfg.fadeEnd },
    },
    side: THREE.BackSide,
    depthWrite: true,
    vertexShader: /* glsl */ `
      attribute vec3 aOutlineNormal;
      uniform float uThickness;
      uniform float uScreenCap;
      uniform float uFadeStart;
      uniform float uFadeEnd;
      varying float vFade;
      void main() {
        vec3 nBase = length(aOutlineNormal) > 0.001 ? aOutlineNormal : normal;
        vec3 objPos = position;
        #ifdef USE_INSTANCING
          vec4 mvCenter = modelViewMatrix * instanceMatrix * vec4(objPos, 1.0);
          mat3 instMat3 = mat3(instanceMatrix);
          vec3 worldN = normalize(mat3(modelMatrix) * instMat3 * nBase);
          vec4 worldP = modelMatrix * instanceMatrix * vec4(objPos, 1.0);
        #else
          vec4 mvCenter = modelViewMatrix * vec4(objPos, 1.0);
          vec3 worldN = normalize(mat3(modelMatrix) * nBase);
          vec4 worldP = modelMatrix * vec4(objPos, 1.0);
        #endif
        float viewDist = max(0.5, -mvCenter.z);
        float distFade = 1.0 - smoothstep(uFadeStart, uFadeEnd, viewDist);
        vFade = distFade;
        float push = min(uThickness, uScreenCap * viewDist) * distFade;
        worldP.xyz += worldN * push;
        vec4 clipPos = projectionMatrix * viewMatrix * worldP;
        // 轻微向远裁剪面偏移，防止与正面装甲共面 Z-fighting
        clipPos.z += 0.00038 * clipPos.w;
        gl_Position = clipPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uInkColor;
      varying float vFade;
      void main() {
        if (vFade < 0.03) discard;
        gl_FragColor = vec4(uInkColor, 1.0);
      }
    `,
  });
}

/**
 * 为非索引多面体按量化顶点位置焊缝平滑法线并保留原始 UV（彻底消除折纸三角面）
 */
export function weldSmoothNormalsPreserveUv(geometry, quantScale = 1500) {
  const pos = geometry.attributes.position;
  const count = pos.count;
  const acc = new Map();

  const index = geometry.index;
  const triCount = index ? index.count : count;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const fn = new THREE.Vector3();

  const keyOf = (i) => {
    const qx = Math.round(pos.getX(i) * quantScale);
    const qy = Math.round(pos.getY(i) * quantScale);
    const qz = Math.round(pos.getZ(i) * quantScale);
    return `${qx},${qy},${qz}`;
  };

  for (let t = 0; t < triCount; t += 3) {
    const i0 = index ? index.getX(t) : t;
    const i1 = index ? index.getX(t + 1) : t + 1;
    const i2 = index ? index.getX(t + 2) : t + 2;
    a.fromBufferAttribute(pos, i0);
    b.fromBufferAttribute(pos, i1);
    c.fromBufferAttribute(pos, i2);
    ab.subVectors(b, a);
    ac.subVectors(c, a);
    fn.crossVectors(ab, ac);
    for (const vi of [i0, i1, i2]) {
      const k = keyOf(vi);
      let slot = acc.get(k);
      if (!slot) {
        slot = [0, 0, 0];
        acc.set(k, slot);
      }
      slot[0] += fn.x;
      slot[1] += fn.y;
      slot[2] += fn.z;
    }
  }

  const normals = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const slot = acc.get(keyOf(i));
    if (slot) {
      const len = Math.hypot(slot[0], slot[1], slot[2]) || 1;
      normals[i * 3] = slot[0] / len;
      normals[i * 3 + 1] = slot[1] / len;
      normals[i * 3 + 2] = slot[2] / len;
    } else {
      normals[i * 3 + 1] = 1;
    }
  }
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  return geometry;
}

/**
 * 为硬边机械几何体单独烘焙位置焊缝平滑属性 aOutlineNormal（保正面硬折面，消背面描边棱角裂口）
 */
export function attachOutlineNormals(geometry, quantScale = 1200) {
  const pos = geometry.attributes.position;
  if (!geometry.attributes.normal) geometry.computeVertexNormals();
  const norm = geometry.attributes.normal;
  const count = pos.count;
  const acc = new Map();

  const keyOf = (i) =>
    `${Math.round(pos.getX(i) * quantScale)},${Math.round(pos.getY(i) * quantScale)},${Math.round(pos.getZ(i) * quantScale)}`;

  for (let i = 0; i < count; i++) {
    const k = keyOf(i);
    let slot = acc.get(k);
    if (!slot) {
      slot = [0, 0, 0];
      acc.set(k, slot);
    }
    slot[0] += norm.getX(i);
    slot[1] += norm.getY(i);
    slot[2] += norm.getZ(i);
  }

  const out = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const s = acc.get(keyOf(i));
    const len = Math.hypot(s[0], s[1], s[2]) || 1;
    out[i * 3] = s[0] / len;
    out[i * 3 + 1] = s[1] / len;
    out[i * 3 + 2] = s[2] / len;
  }
  geometry.setAttribute('aOutlineNormal', new THREE.BufferAttribute(out, 3));
  return geometry;
}

/**
 * 显式沿 X 轴镜像几何体并翻转三角形绕序，彻底杜绝负行列式缩放导致的背面墨线穿帮
 */
export function mirrorGeometryX(srcGeo) {
  const geo = srcGeo.index ? srcGeo.toNonIndexed() : srcGeo.clone();
  const pos = geo.attributes.position;
  const count = pos.count;

  for (let i = 0; i < count; i++) {
    pos.setX(i, -pos.getX(i));
  }
  pos.needsUpdate = true;

  // 逐三角形交换第 2 与第 3 顶点，恢复正面逆时针绕序
  const attrNames = Object.keys(geo.attributes);
  for (let t = 0; t < count; t += 3) {
    for (let a = 0; a < attrNames.length; a++) {
      const attr = geo.attributes[attrNames[a]];
      const itemSize = attr.itemSize;
      const i1 = t + 1;
      const i2 = t + 2;
      for (let k = 0; k < itemSize; k++) {
        const idx1 = i1 * itemSize + k;
        const idx2 = i2 * itemSize + k;
        const tmp = attr.array[idx1];
        attr.array[idx1] = attr.array[idx2];
        attr.array[idx2] = tmp;
      }
      attr.needsUpdate = true;
    }
  }

  geo.computeVertexNormals();
  attachOutlineNormals(geo);
  return geo;
}

/**
 * 将一组静态多部件子几何体预变换、烤入顶点色与 aOutlineNormal 合批为单一 BufferGeometry
 * @param {Array<{ geo: THREE.BufferGeometry, matrix?: THREE.Matrix4, color: string }>} parts
 */
export function mergeStaticParts(parts) {
  const prepared = [];
  let totalVerts = 0;

  for (let p = 0; p < parts.length; p++) {
    const part = parts[p];
    const g = part.geo.index ? part.geo.toNonIndexed() : part.geo.clone();
    if (part.matrix) {
      if (part.matrix.determinant() < 0) {
        throw new Error('mergeStaticParts 禁止负行列式变换，请先使用 mirrorGeometryX 翻转绕序');
      }
      g.applyMatrix4(part.matrix);
    }
    if (!g.attributes.normal) g.computeVertexNormals();
    attachOutlineNormals(g);
    if (!g.attributes.uv) {
      const uv = new Float32Array(g.attributes.position.count * 2);
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    }
    const c = new THREE.Color(part.color);
    const count = g.attributes.position.count;
    prepared.push({ g, c, count });
    totalVerts += count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const outlineNormals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 3);

  let offset = 0;
  for (let p = 0; p < prepared.length; p++) {
    const { g, c, count } = prepared[p];
    positions.set(g.attributes.position.array, offset * 3);
    normals.set(g.attributes.normal.array, offset * 3);
    outlineNormals.set(g.attributes.aOutlineNormal.array, offset * 3);
    uvs.set(g.attributes.uv.array, offset * 2);
    for (let i = 0; i < count; i++) {
      const ci = (offset + i) * 3;
      colors[ci] = c.r;
      colors[ci + 1] = c.g;
      colors[ci + 2] = c.b;
    }
    offset += count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('aOutlineNormal', new THREE.BufferAttribute(outlineNormals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  merged.computeBoundingSphere();
  return merged;
}

/** 离屏生成带手绘面板缝与铆钉阵列的战机/飞艇金属叠纹（白色基底乘入 Toon 固有色） */
export function createRivetedPanelTexture(size = 256, rivetRows = 6) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);

  // 柔和金属板微明暗分块
  ctx.fillStyle = 'rgba(107, 74, 54, 0.06)';
  ctx.fillRect(0, 0, size * 0.5, size * 0.5);
  ctx.fillRect(size * 0.5, size * 0.5, size * 0.5, size * 0.5);

  // L3 手绘面板缝（1px 深暖棕 α0.38）
  ctx.strokeStyle = 'rgba(72, 48, 34, 0.36)';
  ctx.lineWidth = 2;
  const step = size / rivetRows;
  for (let i = 1; i < rivetRows; i++) {
    const pos = Math.round(i * step);
    ctx.beginPath();
    ctx.moveTo(0, pos);
    ctx.lineTo(size, pos);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(size * 0.5, 0);
  ctx.lineTo(size * 0.5, size);
  ctx.stroke();

  // 沿缝排列复古铆钉点与高光点
  for (let r = 0; r < rivetRows; r++) {
    const y1 = r * step + 6;
    const y2 = (r + 1) * step - 6;
    for (let x = 10; x < size; x += 22) {
      ctx.fillStyle = 'rgba(66, 44, 30, 0.42)';
      ctx.beginPath();
      ctx.arc(x, y1, 2.2, 0, Math.PI * 2);
      ctx.arc(x, y2, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 248, 232, 0.5)';
      ctx.beginPath();
      ctx.arc(x - 0.8, y1 - 0.8, 1.0, 0, Math.PI * 2);
      ctx.arc(x - 0.8, y2 - 0.8, 1.0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 离屏生成三色红褐砂岩岩层手绘纹理（用于海蚀拱门与平顶峡谷岛） */
export function createSandstoneTexture(size = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const rng = createRng(121102);

  ctx.fillStyle = '#e8d8cc';
  ctx.fillRect(0, 0, size, size);

  const bands = [
    { y: 0, h: 44, col: 'rgba(200, 100, 60, 0.28)' },
    { y: 44, h: 52, col: 'rgba(216, 138, 90, 0.22)' },
    { y: 96, h: 48, col: 'rgba(138, 62, 40, 0.32)' },
    { y: 144, h: 56, col: 'rgba(200, 100, 60, 0.24)' },
    { y: 200, h: 56, col: 'rgba(138, 62, 40, 0.28)' },
  ];
  for (const b of bands) {
    ctx.fillStyle = b.col;
    ctx.fillRect(0, b.y, size, b.h);
  }

  // 水平手绘岩层肌理线
  ctx.strokeStyle = 'rgba(92, 44, 28, 0.26)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 16; i++) {
    const y = (i / 16) * size + (rng() - 0.5) * 6;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 24; x <= size; x += 24) {
      ctx.lineTo(x, y + Math.sin(x * 0.05 + i) * 3.5);
    }
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 离屏生成核心记忆点「黄铜桨盘金弧」半透明高速旋转桨盘贴图（无描边，带硬切金色高光弧） */
export function createBrassPropDiscTexture(size = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size * 0.5;
  const cy = size * 0.5;
  const r = size * 0.46;

  ctx.clearRect(0, 0, size, size);

  // 柔和半透明扇叶残影底圈
  const baseGrad = ctx.createRadialGradient(cx, cy, r * 0.14, cx, cy, r);
  baseGrad.addColorStop(0.0, 'rgba(255, 240, 200, 0.04)');
  baseGrad.addColorStop(0.32, 'rgba(232, 204, 152, 0.20)');
  baseGrad.addColorStop(0.78, 'rgba(218, 178, 98, 0.30)');
  baseGrad.addColorStop(0.94, 'rgba(248, 212, 118, 0.46)');
  baseGrad.addColorStop(1.0, 'rgba(248, 212, 118, 0.0)');
  ctx.fillStyle = baseGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  // 3 片高速旋转扇形虚影
  for (let i = 0; i < 3; i++) {
    const a0 = (i * Math.PI * 2) / 3;
    ctx.fillStyle = 'rgba(255, 245, 224, 0.24)';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, r * 0.94, a0, a0 + 0.44);
    ctx.closePath();
    ctx.fill();
  }

  // 核心记忆点：硬切黄铜金色外弧高光（双对称闪光弧段）
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(255, 220, 108, 0.94)';
  ctx.lineWidth = size * 0.052;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.82, -0.85, 0.32);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 246, 204, 0.88)';
  ctx.lineWidth = size * 0.026;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.84, -0.72, 0.18);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(217, 164, 65, 0.78)';
  ctx.lineWidth = size * 0.04;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.82, Math.PI - 0.65, Math.PI + 0.25);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 离屏生成柔边带暗晕的赛璐璐卡通烟雾贴图（供导弹白烟、炮塔黑烟与 Flak 爆团共用 instanceColor） */
export function createCelSmokeTexture(size = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size * 0.5;
  const cy = size * 0.5;
  const r = size * 0.46;

  ctx.clearRect(0, 0, size, size);
  // 蓬松多层漫画云朵团轮廓（非硬切实心圆球）
  const puffs = [
    [0, 0, 0.66],
    [-0.28, -0.14, 0.48],
    [0.26, -0.18, 0.46],
    [-0.22, 0.24, 0.46],
    [0.25, 0.22, 0.44],
  ];
  for (const [ox, oy, sr] of puffs) {
    const px = cx + ox * r;
    const py = cy + oy * r;
    const rad = sr * r;
    const g = ctx.createRadialGradient(px - rad * 0.22, py - rad * 0.24, rad * 0.08, px, py, rad);
    g.addColorStop(0.0, 'rgba(255, 255, 255, 0.96)');
    g.addColorStop(0.62, 'rgba(232, 232, 236, 0.86)');
    g.addColorStop(0.84, 'rgba(155, 152, 160, 0.58)');
    g.addColorStop(1.0, 'rgba(120, 118, 128, 0.0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, py, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 离屏生成漫画爆闪星芒贴图（用于爆炸第 1 层白热星核与枪口火光） */
export function createStarFlashTexture(size = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size * 0.5;
  const cy = size * 0.5;
  const r = size * 0.48;

  ctx.clearRect(0, 0, size, size);
  const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
  glow.addColorStop(0.0, 'rgba(255, 253, 230, 1.0)');
  glow.addColorStop(0.32, 'rgba(255, 224, 124, 0.82)');
  glow.addColorStop(0.68, 'rgba(255, 148, 42, 0.22)');
  glow.addColorStop(1.0, 'rgba(255, 120, 24, 0.0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);

  // 8 芒手绘漫画星尖
  ctx.fillStyle = 'rgba(255, 252, 228, 0.95)';
  ctx.beginPath();
  const spikes = 8;
  for (let i = 0; i < spikes * 2; i++) {
    const a = (i / (spikes * 2)) * Math.PI * 2;
    const rr = i % 2 === 0 ? r * 0.96 : r * 0.26;
    const x = cx + Math.cos(a) * rr;
    const y = cy + Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 离屏生成灯塔红白螺旋条纹贴图 */
export function createLighthouseStripeTexture(size = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const bands = 6;
  const bh = size / bands;
  for (let i = 0; i < bands; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#d9382e' : '#f8f2e4';
    ctx.fillRect(0, i * bh, size, bh + 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 辅助函数：构造带顶点色合并主网格与对应层级背面描边子网格的组合 */
export function buildOutlinedMesh(mergedGeo, toonMat, inkMat, opts = {}) {
  const group = new THREE.Group();
  const mainMesh = new THREE.Mesh(mergedGeo, toonMat);
  mainMesh.castShadow = opts.castShadow ?? true;
  mainMesh.receiveShadow = opts.receiveShadow ?? true;
  group.add(mainMesh);

  let outlineMesh = null;
  if (inkMat) {
    outlineMesh = new THREE.Mesh(mergedGeo, inkMat);
    outlineMesh.castShadow = false;
    outlineMesh.receiveShadow = false;
    group.add(outlineMesh);
  }
  return { group, mainMesh, outlineMesh };
}
