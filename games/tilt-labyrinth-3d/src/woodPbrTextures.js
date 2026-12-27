/**
 * 离屏程序化木艺金属 PBR 纹理工厂：无缝可平铺黑胡桃直纹与浅橡木细腻年轮、Sobel 法线、拉丝黄铜、滚花、铭牌与三滚珠贴图。
 */

import * as THREE from 'three';

function makePrng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function hash2Periodic(ix, iy, px, py, seed) {
  const x = ((ix % px) + px) % px;
  const y = ((iy % py) + py) % py;
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** 严格二维周期性值噪声（u/v 平铺零接缝） */
function valueNoisePeriodic(u, v, px, py, seed) {
  const x = u * px;
  const y = v * py;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2Periodic(ix, iy, px, py, seed);
  const b = hash2Periodic(ix + 1, iy, px, py, seed);
  const c = hash2Periodic(ix, iy + 1, px, py, seed);
  const d = hash2Periodic(ix + 1, iy + 1, px, py, seed);
  return (a + (b - a) * ux) + ((c - a) + (a - b - c + d) * ux) * uy;
}

function fbmPeriodic(u, v, px, py, seed) {
  return (
    valueNoisePeriodic(u, v, px, py, seed) * 0.58
    + valueNoisePeriodic(u, v, px * 2, py * 2, seed + 17) * 0.28
    + valueNoisePeriodic(u, v, px * 4, py * 4, seed + 31) * 0.14
  );
}

/** 离屏生成无缝直纹胡桃木/浅橡木 PBR 贴图组（低振幅年轮 + 域扰动 + 高频细导管纹 + Sobel 法线） */
function generateWoodTextureSet({
  width = 1024,
  height = 512,
  ringFreq = 9,
  ringAmp = 0.22,
  warpAmp = 0.14,
  fiberAmp = 0.14,
  poreRate = 0.004,
  normalStrength = 0.95,
  darkRgb = [62, 38, 24],
  midRgb = [88, 55, 34],
  lightRgb = [110, 69, 41],
  roughRange = [0.46, 0.64],
  inlayGrid = false,
  seed = 101,
}) {
  const cCanvas = document.createElement('canvas');
  cCanvas.width = width;
  cCanvas.height = height;
  const cCtx = cCanvas.getContext('2d');
  const cImg = cCtx.createImageData(width, height);

  const nCanvas = document.createElement('canvas');
  nCanvas.width = width;
  nCanvas.height = height;
  const nCtx = nCanvas.getContext('2d');
  const nImg = nCtx.createImageData(width, height);

  const rCanvas = document.createElement('canvas');
  rCanvas.width = width;
  rCanvas.height = height;
  const rCtx = rCanvas.getContext('2d');
  const rImg = rCtx.createImageData(width, height);

  const heightBuf = new Float32Array(width * height);
  const rand = makePrng(seed * 7919);

  for (let y = 0; y < height; y += 1) {
    const v = y / height;
    for (let x = 0; x < width; x += 1) {
      const u = x / width;
      // 沿长轴 u 伸展的柔和木纹：低频域扰动打破等距条纹 + 多尺度细纤维导管纹
      const lowWarp = (fbmPeriodic(u, v, 2, 4, seed) - 0.5) * warpAmp * 3.8;
      const microWarp = (valueNoisePeriodic(u, v, 4, 16, seed + 41) - 0.5) * 0.22;
      const ringCoord = (v * ringFreq) + lowWarp + microWarp;
      const ringWave = 0.5 + 0.5 * Math.sin(ringCoord * Math.PI * 2.0);
      const gentleRing = (Math.pow(ringWave, 1.35) - 0.5) * 2.0 * ringAmp;

      // 高频沿长轴木纤维与柔和整板色差
      const fineFiber = (valueNoisePeriodic(u, v, 6, 96, seed + 53) - 0.5) * fiberAmp;
      const plankTone = (fbmPeriodic(u, v, 2, 6, seed + 79) - 0.5) * 0.22;
      const pore = rand() < poreRate ? -0.14 : 0.0;

      const t = Math.max(0, Math.min(1, 0.52 + gentleRing + fineFiber + plankTone + pore));
      heightBuf[y * width + x] = t;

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

      const idx = (y * width + x) * 4;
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

  // 浅橡木迷宫内板叠加淡雅古铜坐标细线与双嵌边线（透明度 0.06，突出橡木直纹而不似方格纸）
  if (inlayGrid) {
    cCtx.save();
    cCtx.strokeStyle = 'rgba(116, 82, 42, 0.06)';
    cCtx.lineWidth = 1.25;
    const cols = 12;
    const rows = 9;
    for (let i = 1; i < cols; i += 1) {
      const px = (i / cols) * width;
      cCtx.beginPath();
      cCtx.moveTo(px, 16);
      cCtx.lineTo(px, height - 16);
      cCtx.stroke();
    }
    for (let j = 1; j < rows; j += 1) {
      const py = (j / rows) * height;
      cCtx.beginPath();
      cCtx.moveTo(16, py);
      cCtx.lineTo(width - 16, py);
      cCtx.stroke();
    }
    cCtx.strokeStyle = 'rgba(128, 92, 46, 0.22)';
    cCtx.lineWidth = 2.0;
    cCtx.strokeRect(12, 12, width - 24, height - 24);
    cCtx.restore();
  }

  // 3×3 Sobel 梯度烘焙无缝周期法线图
  for (let y = 0; y < height; y += 1) {
    const ym = (y - 1 + height) % height;
    const yp = (y + 1) % height;
    for (let x = 0; x < width; x += 1) {
      const xm = (x - 1 + width) % width;
      const xp = (x + 1) % width;
      const gx = (
        heightBuf[ym * width + xp] + 2 * heightBuf[y * width + xp] + heightBuf[yp * width + xp]
        - heightBuf[ym * width + xm] - 2 * heightBuf[y * width + xm] - heightBuf[yp * width + xm]
      ) * normalStrength;
      const gy = (
        heightBuf[yp * width + xm] + 2 * heightBuf[yp * width + x] + heightBuf[yp * width + xp]
        - heightBuf[ym * width + xm] - 2 * heightBuf[ym * width + x] - heightBuf[ym * width + xp]
      ) * normalStrength;
      const gz = 1.0;
      const inv = 1 / Math.hypot(gx, gy, gz);
      const idx = (y * width + x) * 4;
      nImg.data[idx] = Math.round(((-gx * inv) * 0.5 + 0.5) * 255);
      nImg.data[idx + 1] = Math.round(((-gy * inv) * 0.5 + 0.5) * 255);
      nImg.data[idx + 2] = Math.round(((gz * inv) * 0.5 + 0.5) * 255);
      nImg.data[idx + 3] = 255;
    }
  }
  nCtx.putImageData(nImg, 0, 0);

  const map = new THREE.CanvasTexture(cCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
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

/** 离屏生成拉丝铬钢滚珠细密纬向车削法线贴图（细腻同心车削反光，无标尺/接缝感） */
function createChromeLatheNormalMap() {
  const w = 256;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const rand = makePrng(202619);
  const rowShift = new Float32Array(h);
  for (let y = 0; y < h; y += 1) {
    rowShift[y] = (rand() - 0.5) * 0.55 + Math.sin(y * 0.85) * 0.35;
  }
  for (let y = 0; y < h; y += 1) {
    const ym = (y - 1 + h) % h;
    const yp = (y + 1) % h;
    const dy = (rowShift[yp] - rowShift[ym]) * 0.65;
    const inv = 1 / Math.hypot(0, dy, 1.0);
    const ny = Math.round(((-dy * inv) * 0.5 + 0.5) * 255);
    const nz = Math.round((inv * 0.5 + 0.5) * 255);
    for (let x = 0; x < w; x += 1) {
      const idx = (y * w + x) * 4;
      img.data[idx] = 128;
      img.data[idx + 1] = ny;
      img.data[idx + 2] = nz;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** 离屏生成 3 种滚珠自带视觉滚动标记贴图（让 v = ω × R 真四元数滚动自然可辨） */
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

  // 1. 拉丝铬钢：极简精磨轴承镜面 + 柔和细腻同心纬向拉丝带与微珠点（自然呈现转动、零标尺接缝感）
  const chromeMap = mk((ctx, w, h) => {
    ctx.fillStyle = '#eff2f7';
    ctx.fillRect(0, 0, w, h);
    const rand = makePrng(98123);
    for (let y = 0; y < h; y += 2) {
      const a = 0.015 + rand() * 0.03;
      ctx.fillStyle = rand() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(170,180,196,${a})`;
      ctx.fillRect(0, y, w, 1);
    }
    const band = ctx.createLinearGradient(0, h * 0.43, 0, h * 0.57);
    band.addColorStop(0.0, 'rgba(180,190,204,0.0)');
    band.addColorStop(0.5, 'rgba(176,186,202,0.16)');
    band.addColorStop(1.0, 'rgba(180,190,204,0.0)');
    ctx.fillStyle = band;
    ctx.fillRect(0, h * 0.43, w, h * 0.14);
    // 3 枚极细激光磨砂微星点，滚转时轻巧体现角速度而不破坏球面纯粹感
    ctx.fillStyle = 'rgba(136, 148, 165, 0.28)';
    for (let i = 0; i < 3; i += 1) {
      ctx.beginPath();
      ctx.arc(((i + 0.5) / 3) * w, h * 0.5, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  // 2. 暖金黄铜：柔和抛光金底 + 3 条优雅古铜螺旋微纹
  const brassMap = mk((ctx, w, h) => {
    ctx.fillStyle = '#e8be66';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(154, 112, 42, 0.42)';
    for (let i = 0; i < 3; i += 1) {
      ctx.fillRect((i / 3) * w + 18, 0, 5, h);
    }
    ctx.fillStyle = 'rgba(178, 132, 52, 0.34)';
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

  const chromeNormal = createChromeLatheNormalMap();
  return { chromeMap, chromeNormal, brassMap, obsidianMap };
}

/** 离屏生成外箱压印黄铜铭牌（LABYRINTH NO.01）及凹凸法线贴图 */
function createPlaqueTextures() {
  const w = 512;
  const h = 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#c89b44');
  grad.addColorStop(0.5, '#ebd088');
  grad.addColorStop(1, '#b08232');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = '#5c3e12';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, w - 16, h - 16);

  for (const cx of [30, w - 30]) {
    ctx.beginPath();
    ctx.arc(cx, h / 2, 9, 0, Math.PI * 2);
    ctx.fillStyle = '#6c4b16';
    ctx.fill();
  }

  ctx.fillStyle = '#241406';
  ctx.font = '700 40px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('LABYRINTH NO.01', w / 2, h / 2 + 2);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return { map };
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
  // 北美黑胡桃深巧克力直纹（精准中性深棕核桃色，日间受光顶面稳落 #4A2C1C-#5A3622，与封面高度统一）
  const walnut = generateWoodTextureSet({
    width: 1024,
    height: 512,
    ringFreq: 6,
    ringAmp: 0.18,
    warpAmp: 0.08,
    fiberAmp: 0.18,
    poreRate: 0.003,
    normalStrength: 0.85,
    darkRgb: [24, 15, 9],
    midRgb: [45, 29, 18],
    lightRgb: [65, 43, 27],
    roughRange: [0.74, 0.86],
    inlayGrid: false,
    seed: 1901,
  });

  // 温润浅橡木迷宫底板（强化自然直纹纤维对比度 15%，温和柔和不似纸面或沙丘）
  const oak = generateWoodTextureSet({
    width: 1024,
    height: 512,
    ringFreq: 9,
    ringAmp: 0.14,
    warpAmp: 0.13,
    fiberAmp: 0.15,
    poreRate: 0.003,
    normalStrength: 0.65,
    darkRgb: [190, 156, 102],
    midRgb: [212, 182, 130],
    lightRgb: [230, 206, 158],
    roughRange: [0.60, 0.72],
    inlayGrid: true,
    seed: 1907,
  });

  const brassRoughness = createBrushedBrassRoughness();
  const knurlNormal = createKnurlNormalMap();
  const marbles = createMarbleTextures();
  const plaque = createPlaqueTextures();
  const contactShadowMap = createContactShadowTexture();
  const portalVortexMap = createPortalVortexTexture();

  const all = [
    walnut.map, walnut.normalMap, walnut.roughnessMap,
    oak.map, oak.normalMap, oak.roughnessMap,
    brassRoughness, knurlNormal,
    marbles.chromeMap, marbles.chromeNormal, marbles.brassMap, marbles.obsidianMap,
    plaque.map, contactShadowMap, portalVortexMap,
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
    plaqueMap: plaque.map,
    contactShadowMap,
    portalVortexMap,
    dispose,
  };
}
