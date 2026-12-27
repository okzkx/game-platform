/**
 * L2 程序化地牢石材纹理（含 Sobel 法线贴图）、InstancedMesh 立体地牢与切层全释放显存管理
 * 职责边界：离屏生成石砖、苔藓墙、裂纹石柱、木桶纹理；用 InstancedMesh 合批渲染地面、墙体、石柱、木桶/陶罐、
 * 墙面铁火盆（含线性 HDR 火焰面片）、预警地刺、暖金宝箱与蓝金传送螺旋阶梯；切层 rebuildFloor 先彻底 disposeFloor 零泄漏。
 */
import * as THREE from 'three';
import { DUNGEON_DIMS, PALETTE, SPIKE_CYCLE, TILE, clamp, createMulberry32, gridToWorld } from './tdConstants.js';
import { configureAlphaSafeBlending } from './dungeonRenderer.js';

/** 从高度灰度数组用 Sobel 算子生成切线空间法线贴图（NoColorSpace） */
function buildSobelNormalTexture(heights, size, strength = 2.0) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;

  const hAt = (x, y) => heights[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = hAt(x - 1, y - 1);
      const t = hAt(x, y - 1);
      const tr = hAt(x + 1, y - 1);
      const l = hAt(x - 1, y);
      const r = hAt(x + 1, y);
      const bl = hAt(x - 1, y + 1);
      const b = hAt(x, y + 1);
      const br = hAt(x + 1, y + 1);

      const gx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const gy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const invLen = 1 / Math.hypot(gx, gy, 1.0);
      const nx = -gx * invLen;
      const ny = -gy * invLen;
      const nz = invLen;

      const i = (y * size + x) * 4;
      d[i] = Math.round((nx * 0.5 + 0.5) * 255);
      d[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      d[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** 离屏绘制 256×256 错缝地牢石砖与苔藓石墙纹理对（含深度灰缝、崩角高光与 Sobel 法线） */
function createStoneTextureSet(withMoss, seed, maxAniso) {
  const S = 256;
  const rng = createMulberry32(seed);
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d');
  const heights = new Float32Array(S * S);

  // 灰缝底色 #0c0b0e
  ctx.fillStyle = '#0c0b0e';
  ctx.fillRect(0, 0, S, S);
  heights.fill(0.08);

  const rows = 4;
  const cols = 2;
  const rowH = S / rows;
  const colW = S / cols;
  const mortar = 5;

  for (let ry = 0; ry < rows; ry++) {
    const offset = (ry % 2) * (colW * 0.5);
    for (let cx = -1; cx <= cols; cx++) {
      const bx = cx * colW + offset + mortar * 0.5;
      const by = ry * rowH + mortar * 0.5;
      const bw = colW - mortar;
      const bh = rowH - mortar;

      const lumShift = (rng() - 0.5) * 18;
      const warmShift = (rng() - 0.5) * 8;
      const r = clamp(Math.round(62 + lumShift + warmShift), 34, 96);
      const g = clamp(Math.round(58 + lumShift), 32, 90);
      const b = clamp(Math.round(56 + lumShift - warmShift * 0.5), 32, 88);

      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(bx, by, bw, bh);

      // 砖块内缘压暗与上沿微弱暖灰倒角高光
      ctx.strokeStyle = 'rgba(10,9,12,0.42)';
      ctx.lineWidth = 4;
      ctx.strokeRect(bx + 2, by + 2, bw - 4, bh - 4);
      ctx.strokeStyle = 'rgba(116,108,100,0.28)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(bx + 3, by + 2);
      ctx.lineTo(bx + bw - 3, by + 2);
      ctx.stroke();

      // 写入石砖高度场
      const x0 = Math.max(0, Math.floor(bx));
      const x1 = Math.min(S, Math.ceil(bx + bw));
      const y0 = Math.max(0, Math.floor(by));
      const y1 = Math.min(S, Math.ceil(by + bh));
      const brickH = 0.72 + rng() * 0.18;
      for (let py = y0; py < y1; py++) {
        for (let px = x0; px < x1; px++) {
          const edgeDist = Math.min(px - x0, x1 - 1 - px, py - y0, y1 - 1 - py);
          const bevel = clamp(edgeDist / 4.0, 0.2, 1.0);
          heights[py * S + px] = brickH * bevel;
        }
      }

      // 每块砖 1–2 处崩角
      if (rng() > 0.35) {
        const chipX = bx + 6 + rng() * (bw - 16);
        const chipY = by + 6 + rng() * (bh - 16);
        const cr = 3 + rng() * 5;
        ctx.fillStyle = 'rgba(14,13,16,0.65)';
        ctx.beginPath();
        ctx.arc(chipX, chipY, cr, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // 两层斑驳风化石纹颗粒
  for (let i = 0; i < 1400; i++) {
    const px = rng() * S;
    const py = rng() * S;
    const rad = 1 + rng() * 3.5;
    const dark = rng() > 0.48;
    ctx.fillStyle = dark ? 'rgba(12,11,16,0.22)' : 'rgba(110,104,98,0.14)';
    ctx.fillRect(px, py, rad, rad);
  }

  // 苔藓墙下部 35% 区域叠加阴湿青苔与渗水痕
  if (withMoss) {
    for (let i = 0; i < 80; i++) {
      const mx = rng() * S;
      const my = S * (0.62 + rng() * 0.38);
      const mr = 4 + rng() * 11;
      const gCol = rng() > 0.5 ? 'rgba(47,74,42,0.58)' : 'rgba(79,107,52,0.44)';
      ctx.fillStyle = gCol;
      ctx.beginPath();
      ctx.arc(mx, my, mr, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < 5; i++) {
      const wx = rng() * S;
      const grad = ctx.createLinearGradient(wx, 0, wx, S);
      grad.addColorStop(0, 'rgba(22,36,26,0.0)');
      grad.addColorStop(0.5, 'rgba(22,36,26,0.38)');
      grad.addColorStop(1, 'rgba(14,24,18,0.48)');
      ctx.fillStyle = grad;
      ctx.fillRect(wx, 0, 6 + rng() * 8, S);
    }
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = Math.min(8, maxAniso || 4);
  const normalMap = buildSobelNormalTexture(heights, S, 2.2);
  normalMap.anisotropy = Math.min(8, maxAniso || 4);
  return { map, normalMap };
}

/** 离屏绘制 256×256 裂纹石柱纹理与法线 */
function createPillarTextureSet(seed, maxAniso) {
  const S = 256;
  const rng = createMulberry32(seed);
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d');
  const heights = new Float32Array(S * S).fill(0.75);

  ctx.fillStyle = '#45403b';
  ctx.fillRect(0, 0, S, S);
  for (let x = 0; x < S; x += 4) {
    const shade = Math.round((rng() - 0.5) * 16);
    ctx.fillStyle = `rgba(${68 + shade},${63 + shade},${58 + shade},0.35)`;
    ctx.fillRect(x, 0, 4, S);
  }
  for (let k = 0; k < 5; k++) {
    let cx = rng() * S;
    let cy = rng() * S * 0.3;
    ctx.strokeStyle = '#0a0908';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    for (let s = 0; s < 14; s++) {
      cx += (rng() - 0.5) * 20;
      cy += 12 + rng() * 14;
      ctx.lineTo(cx, cy);
      const ix = clamp(Math.floor(cx), 0, S - 1);
      const iy = clamp(Math.floor(cy), 0, S - 1);
      heights[iy * S + ix] = 0.15;
    }
    ctx.stroke();
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = Math.min(8, maxAniso || 4);
  const normalMap = buildSobelNormalTexture(heights, S, 1.8);
  return { map, normalMap };
}

/** 离屏绘制 256×256 木桶竖板纹理 */
function createBarrelTexture(seed, maxAniso) {
  const S = 256;
  const rng = createMulberry32(seed);
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d');
  const staves = 12;
  const sw = S / staves;
  for (let i = 0; i < staves; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#4e311d' : '#5e3c24';
    ctx.fillRect(i * sw, 0, sw, S);
    ctx.fillStyle = '#1a0f08';
    ctx.fillRect(i * sw, 0, 2, S);
  }
  ctx.strokeStyle = 'rgba(26,15,8,0.26)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 45; i++) {
    const x = rng() * S;
    ctx.beginPath();
    for (let y = 0; y <= S; y += 16) {
      const ox = Math.sin(y * 0.08 + i) * 2.5;
      if (y === 0) ctx.moveTo(x + ox, y);
      else ctx.lineTo(x + ox, y);
    }
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(8, maxAniso || 4);
  return tex;
}

/** 鼓腹木桶 Lathe 轮廓几何 */
function createBarrelGeometry() {
  const pts = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const bulge = Math.sin(t * Math.PI);
    const r = 0.28 + 0.085 * bulge;
    pts.push(new THREE.Vector2(r, t * 0.86));
  }
  const geo = new THREE.LatheGeometry(pts, 14);
  geo.computeVertexNormals();
  return geo;
}

/** 陶罐 Lathe 轮廓几何 */
function createJarGeometry() {
  const pts = [
    new THREE.Vector2(0.18, 0),
    new THREE.Vector2(0.28, 0.22),
    new THREE.Vector2(0.30, 0.44),
    new THREE.Vector2(0.16, 0.64),
    new THREE.Vector2(0.21, 0.74),
    new THREE.Vector2(0.17, 0.76),
  ];
  const geo = new THREE.LatheGeometry(pts, 14);
  geo.computeVertexNormals();
  return geo;
}

/** 墙面铁火盆碗体几何 */
function createBrazierBowlGeometry() {
  const pts = [
    new THREE.Vector2(0.05, 0),
    new THREE.Vector2(0.26, 0.14),
    new THREE.Vector2(0.36, 0.36),
    new THREE.Vector2(0.32, 0.38),
    new THREE.Vector2(0.22, 0.18),
  ];
  const geo = new THREE.LatheGeometry(pts, 14);
  geo.computeVertexNormals();
  return geo;
}

export function createDungeonWorldMesh(scene, renderer) {
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const sharedDisposables = [];
  const trackShared = (x) => {
    sharedDisposables.push(x);
    return x;
  };

  // ==================== 跨层共享程序化纹理与基础材质（仅 pagehide 释放） ====================
  const floorTex = createStoneTextureSet(false, 1401, maxAniso);
  const wallTex = createStoneTextureSet(true, 1407, maxAniso);
  const pillarTex = createPillarTextureSet(1419, maxAniso);
  const barrelTex = createBarrelTexture(1429, maxAniso);
  trackShared(floorTex.map);
  trackShared(floorTex.normalMap);
  trackShared(wallTex.map);
  trackShared(wallTex.normalMap);
  trackShared(pillarTex.map);
  trackShared(pillarTex.normalMap);
  trackShared(barrelTex);

  const T = DUNGEON_DIMS.tileSize;
  const WH = DUNGEON_DIMS.wallHeight;

  const floorGeo = trackShared(new THREE.BoxGeometry(T, 0.32, T));
  const wallGeo = trackShared(new THREE.BoxGeometry(T, WH, T));
  const lowWallGeo = trackShared(new THREE.BoxGeometry(T, 0.56, T));
  const lowWallTrimGeo = trackShared(new THREE.BoxGeometry(T * 0.98, 0.055, T * 0.98));
  const lowWallTrimMat = trackShared(
    new THREE.MeshStandardMaterial({
      color: 0xc9a24a,
      emissive: new THREE.Color(0x523b12),
      emissiveIntensity: 0.35,
      roughness: 0.44,
      metalness: 0.72,
    }),
  );
  const pillarShaftGeo = trackShared(new THREE.CylinderGeometry(0.32, 0.38, WH, 8));
  const pillarCapGeo = trackShared(new THREE.BoxGeometry(0.92, 0.24, 0.92));
  const barrelGeo = trackShared(createBarrelGeometry());
  const barrelHoopGeo = trackShared(new THREE.TorusGeometry(0.355, 0.022, 6, 16));
  barrelHoopGeo.rotateX(Math.PI / 2);
  const jarGeo = trackShared(createJarGeometry());
  const brazierStandGeo = trackShared(new THREE.CylinderGeometry(0.08, 0.24, 1.02, 6));
  const brazierBowlGeo = trackShared(createBrazierBowlGeometry());
  const spikePlateGeo = trackShared(new THREE.BoxGeometry(T * 0.82, 0.08, T * 0.82));
  const spikeBladeGeo = trackShared(new THREE.ConeGeometry(0.11, 0.72, 6));
  spikeBladeGeo.translate(0, 0.36, 0);

  // 十字交叉火盆火焰几何（避免单面片侧视消失）
  const flamePlaneA = new THREE.PlaneGeometry(0.54, 0.76);
  const flamePlaneB = new THREE.PlaneGeometry(0.54, 0.76);
  flamePlaneB.rotateY(Math.PI / 2);
  const mergedFlamePos = new Float32Array(24);
  mergedFlamePos.set(flamePlaneA.attributes.position.array, 0);
  mergedFlamePos.set(flamePlaneB.attributes.position.array, 12);
  const mergedFlameUv = new Float32Array(16);
  mergedFlameUv.set(flamePlaneA.attributes.uv.array, 0);
  mergedFlameUv.set(flamePlaneB.attributes.uv.array, 8);
  const flameGeo = trackShared(new THREE.BufferGeometry());
  flameGeo.setAttribute('position', new THREE.BufferAttribute(mergedFlamePos, 3));
  flameGeo.setAttribute('uv', new THREE.BufferAttribute(mergedFlameUv, 2));
  flameGeo.setIndex([0, 2, 1, 2, 3, 1, 4, 6, 5, 6, 7, 5]);
  flamePlaneA.dispose();
  flamePlaneB.dispose();

  const floorMat = trackShared(
    new THREE.MeshStandardMaterial({
      map: floorTex.map,
      normalMap: floorTex.normalMap,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughness: 0.86,
      metalness: 0.08,
    }),
  );
  const wallMat = trackShared(
    new THREE.MeshStandardMaterial({
      map: wallTex.map,
      normalMap: wallTex.normalMap,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughness: 0.9,
      metalness: 0.06,
    }),
  );
  const pillarMat = trackShared(
    new THREE.MeshStandardMaterial({
      map: pillarTex.map,
      normalMap: pillarTex.normalMap,
      roughness: 0.88,
      metalness: 0.08,
    }),
  );
  const barrelMat = trackShared(
    new THREE.MeshStandardMaterial({
      map: barrelTex,
      roughness: 0.84,
      metalness: 0.05,
    }),
  );
  const jarMat = trackShared(
    new THREE.MeshStandardMaterial({
      color: 0x7d4c36,
      roughness: 0.78,
      metalness: 0.06,
    }),
  );
  const ironMat = trackShared(
    new THREE.MeshStandardMaterial({
      color: 0x2a2c32,
      roughness: 0.56,
      metalness: 0.82,
    }),
  );
  const spikeSteelMat = trackShared(
    new THREE.MeshStandardMaterial({
      color: 0x9ca4b0,
      roughness: 0.34,
      metalness: 0.88,
    }),
  );
  const chestWoodMat = trackShared(
    new THREE.MeshStandardMaterial({
      map: barrelTex,
      color: 0x6b4226,
      roughness: 0.72,
      metalness: 0.12,
    }),
  );
  const chestGoldMat = trackShared(
    new THREE.MeshStandardMaterial({
      color: 0xd9a83c,
      emissive: new THREE.Color(PALETTE.chestGold),
      emissiveIntensity: 0.38,
      roughness: 0.32,
      metalness: 0.84,
    }),
  );
  const chestSeamMat = trackShared(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xf2bd49).multiplyScalar(2.4),
    }),
  );

  // 火盆水滴形火焰着色器（严格遵守 C06 无条件 vInstanceColor + C07 真线性 HDR 橙金 + Alpha 保护）
  const brazierFlameMat = trackShared(
    configureAlphaSafeBlending(
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
        },
        vertexShader: `
          varying vec2 vUv;
          varying vec3 vInstanceColor;
          void main() {
            vUv = uv;
            #ifdef USE_INSTANCING_COLOR
              vInstanceColor = instanceColor;
            #else
              vInstanceColor = vec3(1.0);
            #endif
            #ifdef USE_INSTANCING
              vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
            #else
              vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
            #endif
            gl_Position = projectionMatrix * mvPos;
          }
        `,
        fragmentShader: `
          uniform float uTime;
          varying vec2 vUv;
          varying vec3 vInstanceColor;
          float hash21(vec2 p) {
            p = fract(p * vec2(127.1, 311.7));
            p += dot(p, p + 34.5);
            return fract(p.x * p.y);
          }
          float noise2(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            return mix(
              mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
              mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
              f.y
            );
          }
          void main() {
            float litAmt = vInstanceColor.r;
            if (litAmt < 0.02) discard;
            float x = abs(vUv.x - 0.5) * 2.0;
            float y = vUv.y;
            float sway = (noise2(vec2(vUv.x * 3.0, y * 4.5 - uTime * 5.5)) - 0.5) * 0.25 * y;
            float dx = abs((vUv.x - 0.5 + sway) * 2.0);
            float widthAtY = (1.0 - smoothstep(0.05, 1.0, y)) * smoothstep(0.0, 0.22, y) * 1.15;
            float shape = 1.0 - smoothstep(widthAtY * 0.35, max(0.05, widthAtY), dx);
            float n = noise2(vec2(vUv.x * 5.0, y * 6.0 - uTime * 7.2));
            float a = clamp(shape * (0.65 + 0.35 * n) * litAmt, 0.0, 0.96);
            if (a < 0.01) discard;
            // 真线性 HDR：底部炽金 #ffd070 -> 中段暖橙 #ff8b33 -> 尖端暗赤橙
            vec3 coreCol = vec3(1.0, 0.631, 0.162) * 2.3;
            vec3 midCol = vec3(1.0, 0.258, 0.033) * 1.5;
            vec3 tipCol = vec3(0.45, 0.04, 0.005);
            vec3 col = mix(coreCol, midCol, smoothstep(0.08, 0.55, y));
            col = mix(col, tipCol, smoothstep(0.55, 0.96, y));
            gl_FragColor = vec4(min(col, vec3(2.4)), a);
          }
        `,
      }),
      'additive',
    ),
  );

  // 螺旋阶梯神秘蓝金传送光柱着色器（下金 #f2bd49 -> 上蓝 #3d7bff 向上流动，顶部自然淡出）
  const stairsBeamGeo = trackShared(new THREE.CylinderGeometry(0.86, 0.94, 5.8, 28, 1, true));
  stairsBeamGeo.translate(0, 2.9, 0);
  const stairsBeamMat = trackShared(
    configureAlphaSafeBlending(
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms: { uTime: { value: 0 } },
        vertexShader: `
          varying vec2 vUv;
          varying vec3 vNormalV;
          varying vec3 vViewPos;
          void main() {
            vUv = uv;
            vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
            vViewPos = -mvPos.xyz;
            vNormalV = normalize(normalMatrix * normal);
            gl_Position = projectionMatrix * mvPos;
          }
        `,
        fragmentShader: `
          uniform float uTime;
          varying vec2 vUv;
          varying vec3 vNormalV;
          varying vec3 vViewPos;
          float hash21(vec2 p) {
            p = fract(p * vec2(127.1, 311.7));
            p += dot(p, p + 34.5);
            return fract(p.x * p.y);
          }
          float noise2(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            return mix(
              mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
              mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
              f.y
            );
          }
          void main() {
            float y = vUv.y;
            float ndv = abs(dot(normalize(vNormalV), normalize(vViewPos)));
            float rim = pow(clamp(1.0 - ndv, 0.0, 1.0), 1.4) * 0.7 + 0.3;
            float stream = noise2(vec2(vUv.x * 10.0, y * 4.5 - uTime * 1.4));
            float vertFade = smoothstep(0.0, 0.10, y) * (1.0 - smoothstep(0.66, 1.0, y));
            float a = vertFade * rim * (0.45 + 0.55 * stream) * 0.55;
            if (a < 0.008) discard;
            // 真线性 HDR：底部暖金 #f2bd49 -> 顶部神秘蓝 #3d7bff
            vec3 gold = vec3(0.888, 0.509, 0.067) * 1.75;
            vec3 blue = vec3(0.047, 0.198, 1.0) * 1.65;
            vec3 col = mix(gold, blue, smoothstep(0.08, 0.72, y));
            gl_FragColor = vec4(min(col, vec3(2.2)), a);
          }
        `,
      }),
      'additive',
    ),
  );

  // ==================== 单层可变资源容器（每次切层/重开全量 disposeFloor 防显存泄漏） ====================
  let floorGroup = null;
  let floorDisposables = [];
  let propInstBarrel = null;
  let propInstHoop = null;
  let propInstJar = null;
  let propMap = [];
  let brazierFlameInst = null;
  let spikePlateInst = null;
  let spikeBladeInst = null;
  let spikePlateMats = [];
  let chestEntries = [];
  let stairsPortalRing = null;

  const _mat = new THREE.Matrix4();
  const _col = new THREE.Color();
  const _pos = new THREE.Vector3();
  const _quat = new THREE.Quaternion();
  const _scale = new THREE.Vector3(1, 1, 1);

  /** 彻底销毁上一层全部 InstancedMesh 与层专属几何/材质，杜绝跨层显存泄漏 */
  function disposeFloor() {
    if (floorGroup) {
      scene.remove(floorGroup);
      floorGroup = null;
    }
    for (let i = 0; i < floorDisposables.length; i++) {
      const item = floorDisposables[i];
      if (item && typeof item.dispose === 'function') item.dispose();
    }
    floorDisposables = [];
    propInstBarrel = null;
    propInstHoop = null;
    propInstJar = null;
    propMap = [];
    brazierFlameInst = null;
    spikePlateInst = null;
    spikeBladeInst = null;
    spikePlateMats = [];
    chestEntries = [];
    stairsPortalRing = null;
  }

  function rebuildFloor(floorData) {
    disposeFloor();
    floorGroup = new THREE.Group();
    floorGroup.name = `DungeonFloor_Depth_${floorData.depth}`;
    scene.add(floorGroup);

    const trackFloor = (obj) => {
      floorDisposables.push(obj);
      return obj;
    };

    const W = floorData.width;
    const H = floorData.height;
    const isWalk = (gx, gz) => {
      if (gx < 0 || gz < 0 || gx >= W || gz >= H) return false;
      const tt = floorData.tiles[gz * W + gx];
      return tt === TILE.FLOOR || tt === TILE.SPIKE || tt === TILE.STAIRS;
    };
    const floorCells = [];
    const tallWallCells = [];
    const lowWallCells = [];
    for (let z = 0; z < H; z++) {
      for (let x = 0; x < W; x++) {
        const t = floorData.tiles[z * W + x];
        if (t === TILE.FLOOR || t === TILE.SPIKE || t === TILE.STAIRS) {
          floorCells.push([x, z]);
        } else if (t === TILE.WALL) {
          // 45° 斜对角相机位于东南（+X,+Z）朝西北看：北/西墙保留 2.6m 完整砖面，南/东前侧墙剖切为 0.56m 矮墙 + 金边防遮挡
          const hasBackRoomFloor = isWalk(x, z + 1) || isWalk(x + 1, z) || isWalk(x + 1, z + 1);
          if (hasBackRoomFloor) {
            tallWallCells.push([x, z]);
          } else {
            lowWallCells.push([x, z]);
          }
        }
      }
    }

    // 1. 地板 InstancedMesh（接收主火把软阴影）
    const floorInst = trackFloor(new THREE.InstancedMesh(floorGeo, floorMat, Math.max(1, floorCells.length)));
    floorInst.receiveShadow = true;
    floorInst.frustumCulled = false;
    floorCells.forEach(([gx, gz], i) => {
      _mat.makeTranslation(gridToWorld(gx), -0.16, gridToWorld(gz));
      floorInst.setMatrixAt(i, _mat);
    });
    floorInst.instanceMatrix.needsUpdate = true;
    floorGroup.add(floorInst);

    // 2. 北/西完整 2.6m 苔藓石墙 InstancedMesh（投射并接收主火把软阴影）
    if (tallWallCells.length > 0) {
      const wallInst = trackFloor(new THREE.InstancedMesh(wallGeo, wallMat, tallWallCells.length));
      wallInst.castShadow = true;
      wallInst.receiveShadow = true;
      wallInst.frustumCulled = false;
      tallWallCells.forEach(([gx, gz], i) => {
        _mat.makeTranslation(gridToWorld(gx), WH * 0.5, gridToWorld(gz));
        wallInst.setMatrixAt(i, _mat);
      });
      wallInst.instanceMatrix.needsUpdate = true;
      floorGroup.add(wallInst);
    }

    // 2b. 南/东靠相机侧剖切矮墙（0.56m + #c9a24a 细金边，零遮挡战斗视野）
    if (lowWallCells.length > 0) {
      const lowInst = trackFloor(new THREE.InstancedMesh(lowWallGeo, wallMat, lowWallCells.length));
      const trimInst = trackFloor(new THREE.InstancedMesh(lowWallTrimGeo, lowWallTrimMat, lowWallCells.length));
      lowInst.castShadow = true;
      lowInst.receiveShadow = true;
      lowInst.frustumCulled = false;
      trimInst.receiveShadow = true;
      trimInst.frustumCulled = false;
      lowWallCells.forEach(([gx, gz], i) => {
        const wx = gridToWorld(gx);
        const wz = gridToWorld(gz);
        _mat.makeTranslation(wx, 0.28, wz);
        lowInst.setMatrixAt(i, _mat);
        _mat.makeTranslation(wx, 0.585, wz);
        trimInst.setMatrixAt(i, _mat);
      });
      lowInst.instanceMatrix.needsUpdate = true;
      trimInst.instanceMatrix.needsUpdate = true;
      floorGroup.add(lowInst, trimInst);
    }

    // 3. 裂纹石柱（带基座与柱帽）
    if (floorData.pillars.length > 0) {
      const pCount = floorData.pillars.length;
      const pShaft = trackFloor(new THREE.InstancedMesh(pillarShaftGeo, pillarMat, pCount));
      const pCaps = trackFloor(new THREE.InstancedMesh(pillarCapGeo, pillarMat, pCount * 2));
      pShaft.castShadow = true;
      pShaft.receiveShadow = true;
      pShaft.frustumCulled = false;
      pCaps.castShadow = true;
      pCaps.receiveShadow = true;
      pCaps.frustumCulled = false;
      floorData.pillars.forEach((p, i) => {
        _mat.makeTranslation(p.x, WH * 0.5, p.z);
        pShaft.setMatrixAt(i, _mat);
        _mat.makeTranslation(p.x, 0.12, p.z);
        pCaps.setMatrixAt(i * 2, _mat);
        _mat.makeTranslation(p.x, WH - 0.12, p.z);
        pCaps.setMatrixAt(i * 2 + 1, _mat);
      });
      pShaft.instanceMatrix.needsUpdate = true;
      pCaps.instanceMatrix.needsUpdate = true;
      floorGroup.add(pShaft, pCaps);
    }

    // 4. 可劈碎木桶与陶罐
    const barrels = floorData.props.filter((p) => p.kind === 'barrel');
    const jars = floorData.props.filter((p) => p.kind === 'jar');
    if (barrels.length > 0) {
      propInstBarrel = trackFloor(new THREE.InstancedMesh(barrelGeo, barrelMat, barrels.length));
      propInstHoop = trackFloor(new THREE.InstancedMesh(barrelHoopGeo, ironMat, barrels.length * 2));
      propInstBarrel.castShadow = true;
      propInstBarrel.receiveShadow = true;
      propInstBarrel.frustumCulled = false;
      propInstHoop.frustumCulled = false;
      barrels.forEach((p, i) => {
        _mat.makeTranslation(p.x, 0, p.z);
        propInstBarrel.setMatrixAt(i, _mat);
        _mat.makeTranslation(p.x, 0.22, p.z);
        propInstHoop.setMatrixAt(i * 2, _mat);
        _mat.makeTranslation(p.x, 0.64, p.z);
        propInstHoop.setMatrixAt(i * 2 + 1, _mat);
        propMap.push({ propId: p.id, kind: 'barrel', slot: i });
      });
      propInstBarrel.instanceMatrix.needsUpdate = true;
      propInstHoop.instanceMatrix.needsUpdate = true;
      floorGroup.add(propInstBarrel, propInstHoop);
    }
    if (jars.length > 0) {
      propInstJar = trackFloor(new THREE.InstancedMesh(jarGeo, jarMat, jars.length));
      propInstJar.castShadow = true;
      propInstJar.receiveShadow = true;
      propInstJar.frustumCulled = false;
      jars.forEach((p, i) => {
        _mat.makeTranslation(p.x, 0, p.z);
        propInstJar.setMatrixAt(i, _mat);
        propMap.push({ propId: p.id, kind: 'jar', slot: i });
      });
      propInstJar.instanceMatrix.needsUpdate = true;
      floorGroup.add(propInstJar);
    }

    // 5. 墙面铁火盆（静态支架+碗体 + 实例化动态线性 HDR 火焰面片）
    if (floorData.braziers.length > 0) {
      const bCount = floorData.braziers.length;
      const bStand = trackFloor(new THREE.InstancedMesh(brazierStandGeo, ironMat, bCount));
      const bBowl = trackFloor(new THREE.InstancedMesh(brazierBowlGeo, ironMat, bCount));
      brazierFlameInst = trackFloor(new THREE.InstancedMesh(flameGeo, brazierFlameMat, bCount));
      bStand.castShadow = true;
      bStand.frustumCulled = false;
      bBowl.castShadow = true;
      bBowl.frustumCulled = false;
      brazierFlameInst.frustumCulled = false;
      brazierFlameInst.renderOrder = 35;
      brazierFlameInst.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(bCount * 3), 3);

      floorData.braziers.forEach((b, i) => {
        _mat.makeTranslation(b.x, 0.51, b.z);
        bStand.setMatrixAt(i, _mat);
        _mat.makeTranslation(b.x, 0.98, b.z);
        bBowl.setMatrixAt(i, _mat);
        _mat.makeTranslation(b.x, 1.56, b.z);
        brazierFlameInst.setMatrixAt(i, _mat);
        _col.setRGB(b.lit ? 1 : 0, 1, 1);
        brazierFlameInst.setColorAt(i, _col);
      });
      bStand.instanceMatrix.needsUpdate = true;
      bBowl.instanceMatrix.needsUpdate = true;
      brazierFlameInst.instanceMatrix.needsUpdate = true;
      brazierFlameInst.instanceColor.needsUpdate = true;
      floorGroup.add(bStand, bBowl, brazierFlameInst);
    }

    // 6. 周期金属地刺陷阱（红光预警底板 + 9 枚伸缩钢刺）
    if (floorData.spikes.length > 0) {
      const sCount = floorData.spikes.length;
      spikePlateInst = [];
      spikePlateMats = [];
      for (let i = 0; i < sCount; i++) {
        const sp = floorData.spikes[i];
        const pMat = trackFloor(
          new THREE.MeshStandardMaterial({
            color: 0x26242a,
            emissive: new THREE.Color(PALETTE.spikeWarn),
            emissiveIntensity: 0.02,
            roughness: 0.65,
            metalness: 0.55,
          }),
        );
        const plate = new THREE.Mesh(spikePlateGeo, pMat);
        plate.position.set(sp.x, 0.04, sp.z);
        plate.receiveShadow = true;
        floorGroup.add(plate);
        spikePlateInst.push(plate);
        spikePlateMats.push(pMat);
      }

      spikeBladeInst = trackFloor(new THREE.InstancedMesh(spikeBladeGeo, spikeSteelMat, sCount * 9));
      spikeBladeInst.castShadow = true;
      spikeBladeInst.frustumCulled = false;
      floorGroup.add(spikeBladeInst);
    }

    // 7. 金边宝箱（盖缝漏出 #f2bd49 暖金光带，开启后掀盖释放金光束）
    const chestBaseGeo = trackFloor(new THREE.BoxGeometry(0.92, 0.44, 0.64));
    const chestLidGeo = trackFloor(new THREE.BoxGeometry(0.96, 0.24, 0.68));
    const chestBandGeo = trackFloor(new THREE.BoxGeometry(0.11, 0.48, 0.69));
    const chestSeamGeo = trackFloor(new THREE.BoxGeometry(0.97, 0.035, 0.69));
    for (let i = 0; i < floorData.chests.length; i++) {
      const ch = floorData.chests[i];
      const g = new THREE.Group();
      g.position.set(ch.x, 0, ch.z);
      const base = new THREE.Mesh(chestBaseGeo, chestWoodMat);
      base.position.y = 0.22;
      base.castShadow = true;
      base.receiveShadow = true;
      g.add(base);

      for (const ox of [-0.34, 0.34]) {
        const band = new THREE.Mesh(chestBandGeo, chestGoldMat);
        band.position.set(ox, 0.24, 0);
        g.add(band);
      }

      const seam = new THREE.Mesh(chestSeamGeo, chestSeamMat);
      seam.position.y = 0.445;
      g.add(seam);

      const lidPivot = new THREE.Group();
      lidPivot.position.set(0, 0.44, -0.32);
      const lid = new THREE.Mesh(chestLidGeo, chestWoodMat);
      lid.position.set(0, 0.12, 0.32);
      lid.castShadow = true;
      lidPivot.add(lid);
      const clasp = new THREE.Mesh(trackFloor(new THREE.BoxGeometry(0.18, 0.14, 0.08)), chestGoldMat);
      clasp.position.set(0, 0.06, 0.65);
      lidPivot.add(clasp);
      g.add(lidPivot);

      floorGroup.add(g);
      chestEntries.push({ id: ch.id, group: g, lidPivot, seam, openAngle: 0 });
    }

    // 8. 下层螺旋石阶 + 蓝金神秘传送光柱
    const stairsGroup = new THREE.Group();
    stairsGroup.position.set(floorData.stairs.x, 0, floorData.stairs.z);
    const rimGeo = trackFloor(new THREE.TorusGeometry(0.95, 0.14, 10, 24));
    rimGeo.rotateX(Math.PI / 2);
    const rim = new THREE.Mesh(rimGeo, pillarMat);
    rim.position.y = 0.08;
    stairsGroup.add(rim);

    // 向下盘旋 6 级石阶与暗渊井口
    const pitMat = trackFloor(new THREE.MeshBasicMaterial({ color: PALETTE.voidBlack }));
    const pit = new THREE.Mesh(trackFloor(new THREE.CircleGeometry(0.88, 24)), pitMat);
    pit.rotation.x = -Math.PI / 2;
    pit.position.y = 0.02;
    stairsGroup.add(pit);

    const stepGeo = trackFloor(new THREE.BoxGeometry(0.74, 0.12, 0.34));
    for (let s = 0; s < 6; s++) {
      const ang = (s / 6) * Math.PI * 1.75;
      const step = new THREE.Mesh(stepGeo, pillarMat);
      step.position.set(Math.cos(ang) * 0.44, 0.04 - s * 0.06, Math.sin(ang) * 0.44);
      step.rotation.y = -ang;
      stairsGroup.add(step);
    }

    const runeRingMat = trackFloor(
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(PALETTE.chestGold).multiplyScalar(1.8),
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
      }),
    );
    stairsPortalRing = new THREE.Mesh(trackFloor(new THREE.RingGeometry(0.76, 0.88, 32)), runeRingMat);
    stairsPortalRing.rotation.x = -Math.PI / 2;
    stairsPortalRing.position.y = 0.07;
    stairsGroup.add(stairsPortalRing);

    const beamMesh = new THREE.Mesh(stairsBeamGeo, stairsBeamMat);
    beamMesh.renderOrder = 32;
    stairsGroup.add(beamMesh);
    floorGroup.add(stairsGroup);
  }

  /** 每帧同步动态地形：破碎木桶隐藏、已燃火盆亮焰、周期地刺预警红光与伸缩、宝箱掀盖、阶梯光柱 */
  function syncDynamicWorld(simState, timeSec) {
    const floor = simState.floor;
    brazierFlameMat.uniforms.uTime.value = timeSec;
    stairsBeamMat.uniforms.uTime.value = timeSec;

    // 1. 破碎木桶/陶罐即时收缩隐藏
    if (propMap.length > 0) {
      let dirtyB = false;
      let dirtyJ = false;
      for (let i = 0; i < propMap.length; i++) {
        const entry = propMap[i];
        const p = floor.props[entry.propId];
        if (!p) continue;
        if (entry.kind === 'barrel' && propInstBarrel && propInstHoop) {
          if (p.broken) {
            _mat.makeScale(0, 0, 0);
            propInstBarrel.setMatrixAt(entry.slot, _mat);
            propInstHoop.setMatrixAt(entry.slot * 2, _mat);
            propInstHoop.setMatrixAt(entry.slot * 2 + 1, _mat);
          } else {
            _mat.makeTranslation(p.x, 0, p.z);
            propInstBarrel.setMatrixAt(entry.slot, _mat);
            _mat.makeTranslation(p.x, 0.22, p.z);
            propInstHoop.setMatrixAt(entry.slot * 2, _mat);
            _mat.makeTranslation(p.x, 0.64, p.z);
            propInstHoop.setMatrixAt(entry.slot * 2 + 1, _mat);
          }
          dirtyB = true;
        } else if (entry.kind === 'jar' && propInstJar) {
          if (p.broken) _mat.makeScale(0, 0, 0);
          else _mat.makeTranslation(p.x, 0, p.z);
          propInstJar.setMatrixAt(entry.slot, _mat);
          dirtyJ = true;
        }
      }
      if (dirtyB) {
        propInstBarrel.instanceMatrix.needsUpdate = true;
        propInstHoop.instanceMatrix.needsUpdate = true;
      }
      if (dirtyJ) {
        propInstJar.instanceMatrix.needsUpdate = true;
      }
    }

    // 2. 墙面铁火盆火焰显隐与呼吸摇曳
    if (brazierFlameInst && floor.braziers.length > 0) {
      for (let i = 0; i < floor.braziers.length; i++) {
        const b = floor.braziers[i];
        if (b.lit) {
          const pulse = 0.92 + 0.14 * Math.sin(timeSec * 10.2 + i * 1.9);
          _pos.set(b.x, 1.56, b.z);
          _quat.identity();
          _scale.set(pulse, 0.9 + 0.18 * pulse, pulse);
          _mat.compose(_pos, _quat, _scale);
          _col.setRGB(1.0, 1.0, 1.0);
        } else {
          _mat.makeScale(0, 0, 0);
          _col.setRGB(0.0, 0.0, 0.0);
        }
        brazierFlameInst.setMatrixAt(i, _mat);
        brazierFlameInst.setColorAt(i, _col);
      }
      brazierFlameInst.instanceMatrix.needsUpdate = true;
      brazierFlameInst.instanceColor.needsUpdate = true;
    }

    // 3. 周期地刺红光预警与刀片伸缩
    if (spikeBladeInst && floor.spikes.length > 0) {
      const simT = simState.simTime || 0;
      for (let i = 0; i < floor.spikes.length; i++) {
        const sp = floor.spikes[i];
        const phase = (simT + sp.phaseOffset) % SPIKE_CYCLE.period;
        let warnGlow = 0.04;
        let bladeY = -0.68;
        if (phase >= SPIKE_CYCLE.warnStart && phase < SPIKE_CYCLE.upStart) {
          const u = (phase - SPIKE_CYCLE.warnStart) / (SPIKE_CYCLE.upStart - SPIKE_CYCLE.warnStart);
          const freq = 2.0 + 6.0 * u;
          warnGlow = (0.45 + 0.55 * (0.5 + 0.5 * Math.sin(u * freq * Math.PI * 2))) * (1.2 + 0.8 * u);
          bladeY = -0.68 + 0.14 * u;
        } else if (phase >= SPIKE_CYCLE.upStart && phase < SPIKE_CYCLE.downStart) {
          warnGlow = 2.0;
          const upU = clamp((phase - SPIKE_CYCLE.upStart) / 0.08, 0, 1);
          bladeY = -0.54 + 0.58 * upU;
        } else if (phase >= SPIKE_CYCLE.downStart) {
          const dnU = clamp((phase - SPIKE_CYCLE.downStart) / (SPIKE_CYCLE.period - SPIKE_CYCLE.downStart), 0, 1);
          warnGlow = 1.2 * (1 - dnU);
          bladeY = 0.04 - 0.72 * dnU;
        }
        if (spikePlateMats[i]) {
          spikePlateMats[i].emissiveIntensity = warnGlow;
        }
        let k = 0;
        for (let gz = -1; gz <= 1; gz++) {
          for (let gx = -1; gx <= 1; gx++) {
            _mat.makeTranslation(sp.x + gx * 0.44, bladeY, sp.z + gz * 0.44);
            spikeBladeInst.setMatrixAt(i * 9 + k, _mat);
            k += 1;
          }
        }
      }
      spikeBladeInst.instanceMatrix.needsUpdate = true;
    }

    // 4. 金边宝箱开启掀盖动画
    for (let i = 0; i < chestEntries.length; i++) {
      const entry = chestEntries[i];
      const ch = floor.chests[entry.id];
      if (!ch) continue;
      const targetAngle = ch.opened ? -1.45 : 0;
      entry.openAngle += (targetAngle - entry.openAngle) * 0.18;
      entry.lidPivot.rotation.x = entry.openAngle;
      entry.seam.visible = !ch.opened;
    }

    if (stairsPortalRing) {
      stairsPortalRing.rotation.z = timeSec * 0.65;
    }
  }

  function getWarmupNodes() {
    return floorGroup ? [floorGroup] : [];
  }

  function dispose() {
    disposeFloor();
    for (let i = 0; i < sharedDisposables.length; i++) {
      const item = sharedDisposables[i];
      if (item && typeof item.dispose === 'function') item.dispose();
    }
  }

  return {
    rebuildFloor,
    syncDynamicWorld,
    getWarmupNodes,
    disposeFloor,
    dispose,
  };
}
