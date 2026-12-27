/**
 * 离屏程序化木艺金属 PBR 纹理工厂：黑胡桃/浅橡木年轮与 Sobel 法线、拉丝黄铜、滚花旋钮、铭牌、三滚珠标记与翡翠漩涡。
 */

import * as THREE from 'three';

function makePrng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function hash2(ix, iy, seed) {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function valueNoise2D(x, y, seed) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return (a + (b - a) * ux) + ((c - a) + (a - b - c + d) * ux) * uy;
}

function fbm2(x, y, seed) {
  return (
    valueNoise2D(x, y, seed) * 0.56
    + valueNoise2D(x * 2.03 + 7.1, y * 2.03 + 3.7, seed + 17) * 0.28
    + valueNoise2D(x * 4.11 + 13.3, y * 4.11 + 9.2, seed + 31) * 0.16
  );
}

/** 离屏生成带年轮域扭曲、导管细纹、Sobel 法线与年轮同步粗糙度的木纹 PBR 贴图组 */
function generateWoodTextureSet({
  size = 512,
  ringFreq = 20,
  warpAmp = 0.08,
  poreRate = 0.012,
  darkRgb = [48, 28, 16],
  midRgb = [84, 52, 31],
  lightRgb = [118, 76, 48],
  roughRange = [0.44, 0.62],
  inlayGrid = false,
  seed = 101,
}) {
  const cCanvas = document.createElement('canvas');
  cCanvas.width = size;
  cCanvas.height = size;
  const cCtx = cCanvas.getContext('2d');
  const cImg = cCtx.createImageData(size, size);

  const nCanvas = document.createElement('canvas');
  nCanvas.width = size;
  nCanvas.height = size;
  const nCtx = nCanvas.getContext('2d');
  const nImg = nCtx.createImageData(size, size);

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d');
  const rImg = rCtx.createImageData(size, size);

  const heightBuf = new Float32Array(size * size);
  const rand = makePrng(seed * 7919);

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      // 沿板长拉伸纤维并施加低频有机域扭曲，年轮对比度 >= 14%
      const warp = (fbm2(u * 3.2, v * 8.5, seed) - 0.5) * warpAmp * 14.0;
      const radial = (v * ringFreq) + warp + Math.sin(u * Math.PI * 2.0) * 0.65;
      const wave = 0.5 + 0.5 * Math.sin(radial * Math.PI * 2.0);
      const sharpRing = Math.pow(wave, 1.55);
      const fineFiber = (fbm2(u * 6.0, v * 46.0, seed + 53) - 0.5) * 0.24;
      const pore = rand() < poreRate ? -0.26 : 0.0;

      const t = Math.max(0, Math.min(1, sharpRing * 0.82 + 0.14 + fineFiber + pore));
      heightBuf[y * size + x] = t;

      let r;
      let g;
      let b;
      if (t < 0.5) {
        const k = t * 2.0;
        r = darkRgb[0] + (midRgb[0] - darkRgb[0]) * k;
        g = darkRgb[1] + (midRgb[1] - darkRgb[1]) * k;
        b = darkRgb[2] + (midRgb[2] - darkRgb[2]) * k;
      } else {
        const k = (t - 0.5) * 2.0;
        r = midRgb[0] + (lightRgb[0] - midRgb[0]) * k;
        g = midRgb[1] + (lightRgb[1] - midRgb[1]) * k;
        b = midRgb[2] + (lightRgb[2] - midRgb[2]) * k;
      }

      const idx = (y * size + x) * 4;
      cImg.data[idx] = Math.max(0, Math.min(255, Math.round(r)));
      cImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      cImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      cImg.data[idx + 3] = 255;

      const rough = roughRange[0] + (1 - t) * (roughRange[1] - roughRange[0]);
      const rv = Math.round(Math.max(0, Math.min(1, rough)) * 255);
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // 浅橡木迷宫内板叠加极雅古铜路线刻度线与四角星准十字
  if (inlayGrid) {
    cCtx.save();
    cCtx.strokeStyle = 'rgba(128, 92, 54, 0.24)';
    cCtx.lineWidth = 1.25;
    const cols = 12;
    const rows = 9;
    for (let i = 1; i < cols; i += 1) {
      const px = (i / cols) * size;
      cCtx.beginPath();
      cCtx.moveTo(px, 14);
      cCtx.lineTo(px, size - 14);
      cCtx.stroke();
    }
    for (let j = 1; j < rows; j += 1) {
      const py = (j / rows) * size;
      cCtx.beginPath();
      cCtx.moveTo(14, py);
      cCtx.lineTo(size - 14, py);
      cCtx.stroke();
    }
    // 周边精细古铜双嵌框
    cCtx.strokeStyle = 'rgba(138, 102, 52, 0.42)';
    cCtx.lineWidth = 2.0;
    cCtx.strokeRect(10, 10, size - 20, size - 20);
    cCtx.restore();
  }

  // 3×3 Sobel 梯度烘焙法线图（强度 2.0）
  for (let y = 0; y < size; y += 1) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x += 1) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const gx = (
        heightBuf[ym * size + xp] + 2 * heightBuf[y * size + xp] + heightBuf[yp * size + xp]
        - heightBuf[ym * size + xm] - 2 * heightBuf[y * size + xm] - heightBuf[yp * size + xm]
      ) * 1.45;
      const gy = (
        heightBuf[yp * size + xm] + 2 * heightBuf[yp * size + x] + heightBuf[yp * size + xp]
        - heightBuf[ym * size + xm] - 2 * heightBuf[ym * size + x] - heightBuf[ym * size + xp]
      ) * 1.45;
      const gz = 1.0;
      const inv = 1 / Math.hypot(gx, gy, gz);
      const idx = (y * size + x) * 4;
      nImg.data[idx] = Math.round(((-gx * inv) * 0.5 + 0.5) * 255);
      nImg.data[idx + 1] = Math.round(((-gy * inv) * 0.5 + 0.5) * 255);
      nImg.data[idx + 2] = Math.round(((gz * inv) * 0.5 + 0.5) * 255);
      nImg.data[idx + 3] = 255;
    }
  }
  nCtx.putImageData(nImg, 0, 0);

  const map = new THREE.CanvasTexture(cCanvas);
  map.colorSpace = THREE.SRGBColorSpace; // C07：漫反射贴图显式标 sRGB 进真线性光照
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;

  const normalMap = new THREE.CanvasTexture(nCanvas);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = 4;

  return { map, normalMap, roughnessMap };
}

/** 离屏生成拉丝黄铜横向细丝粗糙度贴图（512×64） */
function createBrushedBrassRoughness() {
  const w = 512;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const rand = makePrng(314159);
  ctx.fillStyle = '#484848';
  ctx.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 1) {
    const shade = Math.round((0.20 + rand() * 0.16) * 255);
    ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
    ctx.fillRect(0, y, w, 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** 离屏生成菱形滚花黄铜旋钮法线贴图（48×12 滚花密度） */
function createKnurlNormalMap() {
  const w = 512;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  const heights = new Float32Array(w * h);

  for (let y = 0; y < h; y += 1) {
    const v = y / h;
    for (let x = 0; x < w; x += 1) {
      const u = x / w;
      const d1 = Math.abs(Math.sin((u * 48 + v * 12) * Math.PI));
      const d2 = Math.abs(Math.sin((u * 48 - v * 12) * Math.PI));
      heights[y * w + x] = Math.min(d1, d2);
    }
  }
  for (let y = 0; y < h; y += 1) {
    const ym = (y - 1 + h) % h;
    const yp = (y + 1) % h;
    for (let x = 0; x < w; x += 1) {
      const xm = (x - 1 + w) % w;
      const xp = (x + 1) % w;
      const dx = (heights[y * w + xp] - heights[y * w + xm]) * 4.5;
      const dy = (heights[yp * w + x] - heights[ym * w + x]) * 4.5;
      const inv = 1 / Math.hypot(dx, dy, 1.0);
      const idx = (y * w + x) * 4;
      img.data[idx] = Math.round(((-dx * inv) * 0.5 + 0.5) * 255);
      img.data[idx + 1] = Math.round(((-dy * inv) * 0.5 + 0.5) * 255);
      img.data[idx + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** 离屏生成 3 种滚珠自带视觉滚动标记贴图（让 v = ω × R 真四元数滚动一眼可辨） */
function createMarbleTextures() {
  const mk = (drawFn, isColor = true) => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 256;
    drawFn(c.getContext('2d'), 512, 256);
    const tex = new THREE.CanvasTexture(c);
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  };

  // 1. 拉丝铬钢：赤道精致哑光拉丝刻度带 + 两道精工子午微刻线（明度差柔和却清晰可见滚动）
  const chromeMap = mk((ctx, w, h) => {
    ctx.fillStyle = '#e7edf4';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#cfd8e4';
    ctx.fillRect(0, h * 0.44, w, h * 0.12);
    ctx.strokeStyle = '#9aa8ba';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, h * 0.44);
    ctx.lineTo(w, h * 0.44);
    ctx.moveTo(0, h * 0.56);
    ctx.lineTo(w, h * 0.56);
    ctx.stroke();
    // 刻度刻槽
    ctx.fillStyle = '#8b99ab';
    for (let i = 0; i < 16; i += 1) {
      const px = (i / 16) * w;
      ctx.fillRect(px, h * 0.46, 3, h * 0.08);
    }
    // 两条子午细线
    ctx.fillStyle = 'rgba(120, 134, 152, 0.55)';
    ctx.fillRect(w * 0.25, 0, 4, h);
    ctx.fillRect(w * 0.75, 0, 4, h);
  });

  // 2. 暖金黄铜：3 条深古铜经线刻纹与赤道细环
  const brassMap = mk((ctx, w, h) => {
    ctx.fillStyle = '#e5b963';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#9c742d';
    for (let i = 0; i < 3; i += 1) {
      ctx.fillRect((i / 3) * w + 18, 0, 6, h);
    }
    ctx.fillStyle = '#b68937';
    ctx.fillRect(0, h * 0.47, w, h * 0.06);
  });

  // 3. 墨玉黑曜：深墨底色 + 细腻翡翠天然矿脉纹
  const obsidianMap = mk((ctx, w, h) => {
    ctx.fillStyle = '#1b202b';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#38b58b';
    ctx.lineWidth = 4;
    for (let band = 0; band < 3; band += 1) {
      ctx.beginPath();
      const baseY = h * (0.28 + band * 0.22);
      for (let x = 0; x <= w; x += 8) {
        const yy = baseY + Math.sin((x / w) * Math.PI * 4 + band * 2.1) * 18;
        if (x === 0) ctx.moveTo(x, yy);
        else ctx.lineTo(x, yy);
      }
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(122, 232, 192, 0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(w * 0.35, 0);
    ctx.quadraticCurveTo(w * 0.48, h * 0.5, w * 0.62, h);
    ctx.stroke();
  });

  return { chromeMap, brassMap, obsidianMap };
}

/** 离屏生成外箱前缘古铜铭牌贴图（LABYRINTH NO.01） */
function createPlaqueTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 112;
  const ctx = c.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 512, 112);
  grad.addColorStop(0, '#c89e4e');
  grad.addColorStop(0.5, '#e2be70');
  grad.addColorStop(1, '#b58b3d');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 112);

  ctx.strokeStyle = '#694a1c';
  ctx.lineWidth = 5;
  ctx.strokeRect(8, 8, 496, 96);

  // 两端固定小铜钉
  for (const cx of [28, 484]) {
    ctx.beginPath();
    ctx.arc(cx, 56, 8, 0, Math.PI * 2);
    ctx.fillStyle = '#7c5922';
    ctx.fill();
  }

  ctx.fillStyle = '#33200c';
  ctx.font = '700 32px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('LABYRINTH  NO.01', 256, 58);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 离屏生成柔接触暗影（128px 径向高斯，用于滚球贴板暗影与外箱桌面投射影） */
function createContactShadowTexture() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, 'rgba(18, 10, 4, 0.72)');
  g.addColorStop(0.45, 'rgba(24, 14, 6, 0.36)');
  g.addColorStop(0.80, 'rgba(24, 14, 6, 0.08)');
  g.addColorStop(1.0, 'rgba(24, 14, 6, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(c);
}

/** 离屏生成翡翠星盘漩涡中心贴图 */
function createPortalVortexTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;
  const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, cx);
  grad.addColorStop(0.0, '#72e8be');
  grad.addColorStop(0.32, '#22a679');
  grad.addColorStop(0.72, '#0c523c');
  grad.addColorStop(1.0, '#06261c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = 'rgba(182, 250, 224, 0.42)';
  ctx.lineWidth = 3;
  for (let arm = 0; arm < 5; arm += 1) {
    ctx.beginPath();
    const baseA = (arm / 5) * Math.PI * 2;
    for (let t = 0; t <= 1; t += 0.04) {
      const r = 10 + t * 102;
      const a = baseA + t * 2.4;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (t === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 创建全游戏共享的离屏木艺金属 PBR 纹理库并统一提供 dispose() */
export function createWoodPbrTextures() {
  const walnut = generateWoodTextureSet({
    size: 512,
    ringFreq: 20,
    warpAmp: 0.085,
    poreRate: 0.012,
    darkRgb: [46, 26, 14],
    midRgb: [86, 54, 32],
    lightRgb: [128, 84, 52],
    roughRange: [0.42, 0.58],
    inlayGrid: false,
    seed: 1901,
  });

  const oak = generateWoodTextureSet({
    size: 512,
    ringFreq: 13,
    warpAmp: 0.075,
    poreRate: 0.006,
    darkRgb: [164, 124, 72],
    midRgb: [198, 158, 102],
    lightRgb: [224, 192, 138],
    roughRange: [0.46, 0.62],
    inlayGrid: true,
    seed: 1907,
  });

  const brassRoughness = createBrushedBrassRoughness();
  const knurlNormal = createKnurlNormalMap();
  const marbles = createMarbleTextures();
  const plaqueMap = createPlaqueTexture();
  const contactShadowMap = createContactShadowTexture();
  const portalVortexMap = createPortalVortexTexture();

  const all = [
    walnut.map, walnut.normalMap, walnut.roughnessMap,
    oak.map, oak.normalMap, oak.roughnessMap,
    brassRoughness, knurlNormal,
    marbles.chromeMap, marbles.brassMap, marbles.obsidianMap,
    plaqueMap, contactShadowMap, portalVortexMap,
  ];

  function dispose() {
    for (let i = 0; i < all.length; i += 1) {
      all[i].dispose();
    }
  }

  return {
    walnut,
    oak,
    brassRoughness,
    knurlNormal,
    marbles,
    plaqueMap,
    contactShadowMap,
    portalVortexMap,
    dispose,
  };
}
