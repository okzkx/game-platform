/**
 * L1 离屏 Canvas 程序化 PBR 纹理与特效贴图生成器
 * 职责边界：初始化期生成双赛道 PBR/自发光贴图及柔边特效贴图，集中管理释放。
 */
import * as THREE from 'three';
import { createPrng } from './mathSpline.js';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { canvas: c, ctx: c.getContext('2d') };
}

function finalizeTexture(canvas, { srgb = true, repeat = true, anisotropy = 8 } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/** 由灰度高度场经 Sobel 算子离线生成法线贴图 */
function buildNormalFromHeight(heightField, size, strength = 1.6, anisotropy = 8) {
  const { canvas, ctx } = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const at = (x, y) => heightField[((y + size) % size) * size + ((x + size) % size)];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = at(x - 1, y - 1);
      const tc = at(x, y - 1);
      const tr = at(x + 1, y - 1);
      const ml = at(x - 1, y);
      const mr = at(x + 1, y);
      const bl = at(x - 1, y + 1);
      const bc = at(x, y + 1);
      const br = at(x + 1, y + 1);

      const dx = (tr + 2 * mr + br - (tl + 2 * ml + bl)) * strength;
      const dy = (bl + 2 * bc + br - (tl + 2 * tc + tr)) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      const idx = (y * size + x) * 4;
      data[idx] = Math.round(((-dx * invLen) * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round(((-dy * invLen) * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round(((dz * invLen) * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return finalizeTexture(canvas, { srgb: false, repeat: true, anisotropy });
}

/** 棕榈海湾：颗粒柏油 + 车道虚线 + 胎磨暗带 */
function createPalmAsphalt(anisotropy) {
  const size = 512;
  const { canvas, ctx } = makeCanvas(size, size);
  const rng = createPrng(8011);
  const heights = new Float32Array(size * size);

  ctx.fillStyle = '#39404b';
  ctx.fillRect(0, 0, size, size);

  // 车道左右胎磨浅暗带
  const wear = ctx.createLinearGradient(0, 0, size, 0);
  wear.addColorStop(0.0, 'rgba(26,30,38,0.18)');
  wear.addColorStop(0.22, 'rgba(20,24,31,0.22)');
  wear.addColorStop(0.5, 'rgba(66,74,88,0.06)');
  wear.addColorStop(0.78, 'rgba(20,24,31,0.22)');
  wear.addColorStop(1.0, 'rgba(26,30,38,0.18)');
  ctx.fillStyle = wear;
  ctx.fillRect(0, 0, size, size);

  // 三层细碎柏油矿料与稀疏碎石高光
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  for (let i = 0; i < size * size; i++) {
    const n = (rng() - 0.5) * 18 + (rng() - 0.5) * 10;
    const sparkle = rng() > 0.994 ? 26 : 0;
    const p = i * 4;
    d[p] = Math.max(36, Math.min(108, d[p] + n + sparkle));
    d[p + 1] = Math.max(40, Math.min(114, d[p + 1] + n + sparkle));
    d[p + 2] = Math.max(48, Math.min(126, d[p + 2] + n + sparkle));
    heights[i] = 0.5 + (n + sparkle) / 90;
  }
  ctx.putImageData(img, 0, 0);

  // 双侧白色边线 + 居中淡暖虚线
  ctx.fillStyle = 'rgba(247, 244, 236, 0.86)';
  ctx.fillRect(10, 0, 8, size);
  ctx.fillRect(size - 18, 0, 8, size);
  ctx.fillStyle = 'rgba(247, 240, 214, 0.72)';
  for (let y = 18; y < size; y += 96) {
    ctx.fillRect(size / 2 - 4, y, 8, 52);
  }

  return {
    map: finalizeTexture(canvas, { srgb: true, anisotropy }),
    normalMap: buildNormalFromHeight(heights, size, 1.35, anisotropy),
  };
}

/** 霓虹天际夜环：科技感六角面板缝高架路面 + 电青车道自发光线 */
function createNeonAsphalt(anisotropy) {
  const size = 512;
  const { canvas, ctx } = makeCanvas(size, size);
  const { canvas: emCanvas, ctx: emCtx } = makeCanvas(size, size);
  const heights = new Float32Array(size * size);
  const rng = createPrng(8022);

  ctx.fillStyle = '#1d2238';
  ctx.fillRect(0, 0, size, size);
  emCtx.fillStyle = '#000000';
  emCtx.fillRect(0, 0, size, size);

  // 细微表面拉丝与湿润反光颗粒
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  for (let i = 0; i < size * size; i++) {
    const g = (rng() - 0.5) * 12;
    const p = i * 4;
    d[p] = Math.max(18, Math.min(64, d[p] + g));
    d[p + 1] = Math.max(22, Math.min(72, d[p + 1] + g));
    d[p + 2] = Math.max(38, Math.min(98, d[p + 2] + g));
    heights[i] = 0.5 + g / 80;
  }
  ctx.putImageData(img, 0, 0);

  // 科技面板拼缝
  ctx.strokeStyle = '#141829';
  ctx.lineWidth = 3;
  for (let y = 0; y <= size; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }
  for (let x = 64; x < size; x += 128) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, size);
    ctx.stroke();
  }

  // 侧边电青 + 居中洋红脉冲虚线（写入自发光贴图）
  ctx.fillStyle = '#2de2e6';
  emCtx.fillStyle = '#2de2e6';
  ctx.fillRect(10, 0, 6, size);
  ctx.fillRect(size - 16, 0, 6, size);
  emCtx.fillRect(10, 0, 6, size);
  emCtx.fillRect(size - 16, 0, 6, size);

  ctx.fillStyle = '#ff3898';
  emCtx.fillStyle = '#ff3898';
  for (let y = 20; y < size; y += 128) {
    ctx.fillRect(size / 2 - 3, y, 6, 56);
    emCtx.fillRect(size / 2 - 3, y, 6, 56);
  }

  return {
    map: finalizeTexture(canvas, { srgb: true, anisotropy }),
    emissiveMap: finalizeTexture(emCanvas, { srgb: true, anisotropy }),
    normalMap: buildNormalFromHeight(heights, size, 0.55, anisotropy),
  };
}

/** 红白斜切路肩 */
function createCurbTexture(anisotropy, colorA, colorB) {
  const { canvas, ctx } = makeCanvas(128, 256);
  ctx.fillStyle = colorB;
  ctx.fillRect(0, 0, 128, 256);
  ctx.fillStyle = colorA;
  ctx.fillRect(0, 0, 128, 128);
  // 边缘 3px 立体倒角高光与沟槽
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.fillRect(0, 0, 8, 256);
  ctx.fillStyle = 'rgba(0,0,0,0.2)';
  ctx.fillRect(120, 0, 8, 256);
  ctx.fillRect(0, 126, 128, 4);
  return finalizeTexture(canvas, { srgb: true, anisotropy });
}

/** 日景/夜景护栏贴图 */
function createGuardrailTexture(anisotropy, night = false) {
  const { canvas, ctx } = makeCanvas(256, 128);
  if (!night) {
    ctx.fillStyle = '#f7f4ec';
    ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = '#2d8ae8';
    ctx.fillRect(0, 26, 256, 28);
    ctx.fillStyle = '#e0433e';
    for (let x = 0; x < 256; x += 64) {
      ctx.fillRect(x, 82, 32, 18);
    }
    ctx.fillStyle = 'rgba(40,50,68,0.16)';
    ctx.fillRect(0, 114, 256, 14);
  } else {
    ctx.fillStyle = '#181e34';
    ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = '#2de2e6';
    ctx.fillRect(0, 8, 256, 12);
    ctx.fillStyle = '#ff3898';
    for (let x = 0; x < 256; x += 64) {
      ctx.fillRect(x, 62, 28, 10);
    }
    ctx.fillStyle = '#0e1324';
    ctx.fillRect(0, 102, 256, 26);
  }
  return finalizeTexture(canvas, { srgb: true, anisotropy });
}

/** 棋盘格起终点线与拱门横幅 */
function createCheckerTexture(anisotropy) {
  const { canvas, ctx } = makeCanvas(256, 64);
  const cell = 16;
  for (let y = 0; y < 64; y += cell) {
    for (let x = 0; x < 256; x += cell) {
      ctx.fillStyle = ((x / cell + y / cell) & 1) === 0 ? '#f7f4ec' : '#1f232c';
      ctx.fillRect(x, y, cell, cell);
    }
  }
  return finalizeTexture(canvas, { srgb: true, anisotropy });
}

/** 暖木栈道跳台板条 */
function createWoodRampTexture(anisotropy) {
  const { canvas, ctx } = makeCanvas(256, 256);
  const rng = createPrng(8033);
  ctx.fillStyle = '#b5814e';
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 32) {
    ctx.fillStyle = (y / 32) % 2 === 0 ? '#b88350' : '#9c6a3d';
    ctx.fillRect(0, y, 256, 30);
    ctx.fillStyle = '#4a3220';
    ctx.fillRect(0, y + 29, 256, 3);
    // 木纹纤维与钉帽
    ctx.fillStyle = 'rgba(60,36,18,0.16)';
    for (let k = 0; k < 5; k++) {
      ctx.fillRect(0, y + 4 + k * 5, 256, 1.5);
    }
    ctx.fillStyle = '#3b2b20';
    for (let x = 24; x < 256; x += 64) {
      ctx.beginPath();
      ctx.arc(x + (rng() - 0.5) * 4, y + 15, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // 两侧黄黑斜纹起跳警示边
  for (let y = 0; y < 256; y += 32) {
    ctx.fillStyle = (y / 32) % 2 === 0 ? '#f4c21b' : '#22252b';
    ctx.fillRect(0, y, 18, 32);
    ctx.fillRect(238, y, 18, 32);
  }
  return finalizeTexture(canvas, { srgb: true, anisotropy });
}

/** 霓虹全息赛道广告牌贴图（带边框、扫描线与 TURBO GP 霓虹字标） */
function createHoloBillboardTexture(anisotropy) {
  const { canvas, ctx } = makeCanvas(512, 256);
  const grad = ctx.createLinearGradient(0, 0, 512, 256);
  grad.addColorStop(0, '#18103c');
  grad.addColorStop(0.5, '#2b1256');
  grad.addColorStop(1, '#102446');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  // 水平扫描线
  ctx.fillStyle = 'rgba(45, 226, 230, 0.14)';
  for (let y = 0; y < 256; y += 8) ctx.fillRect(0, y, 512, 2);

  // 发光双色霓虹边框
  ctx.strokeStyle = '#2de2e6';
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, 492, 236);
  ctx.strokeStyle = '#ff3898';
  ctx.lineWidth = 4;
  ctx.strokeRect(22, 22, 468, 212);

  // 醒目赛博字标与方向箭头
  ctx.font = '900 72px "Segoe UI Black", "Arial Black", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.fillText('TURBO GP', 256, 110);
  ctx.font = '800 32px "Segoe UI", sans-serif';
  ctx.fillStyle = '#2de2e6';
  ctx.fillText('>>> NEON SKYLINE >>>', 256, 182);
  return finalizeTexture(canvas, { srgb: true, repeat: false, anisotropy });
}

/** 金沙近道风纹贴图 */
function createSandTexture(anisotropy) {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size, size);
  const rng = createPrng(8044);
  ctx.fillStyle = '#e8cf9a';
  ctx.fillRect(0, 0, size, size);
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const wave = Math.sin(x * 0.08 + Math.sin(y * 0.05) * 1.4) * 8;
      const grain = (rng() - 0.5) * 14;
      const p = (y * size + x) * 4;
      d[p] = Math.min(255, Math.max(175, d[p] + wave + grain));
      d[p + 1] = Math.min(242, Math.max(150, d[p + 1] + wave * 0.9 + grain));
      d[p + 2] = Math.min(205, Math.max(110, d[p + 2] + wave * 0.7 + grain));
    }
  }
  ctx.putImageData(img, 0, 0);
  return finalizeTexture(canvas, { srgb: true, anisotropy });
}

/** UV 流动彩虹加速带（带发光前指箭头） */
function createBoostPadTexture(anisotropy) {
  const { canvas, ctx } = makeCanvas(256, 256);
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, '#ff3b5c');
  grad.addColorStop(0.22, '#ffae2b');
  grad.addColorStop(0.45, '#ffe838');
  grad.addColorStop(0.68, '#29e37c');
  grad.addColorStop(0.86, '#2de2e6');
  grad.addColorStop(1.0, '#b55cff');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // 叠绘明亮双层前进箭头（UV 滚动时呈现高速推进错觉）
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.lineWidth = 18;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const baseY of [78, 206]) {
    ctx.beginPath();
    ctx.moveTo(46, baseY + 34);
    ctx.lineTo(128, baseY - 26);
    ctx.lineTo(210, baseY + 34);
    ctx.stroke();
  }
  return finalizeTexture(canvas, { srgb: true, anisotropy });
}

/** 方向拉丝漂移火花贴图（严禁圆球，带中心亮核与两端柔和拉丝） */
function createSparkStreakTexture() {
  const { canvas, ctx } = makeCanvas(128, 32);
  ctx.clearRect(0, 0, 128, 32);
  const grad = ctx.createRadialGradient(64, 16, 1, 64, 16, 62);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.24, 'rgba(255, 255, 255, 0.92)');
  grad.addColorStop(0.6, 'rgba(255, 255, 255, 0.32)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.save();
  ctx.scale(1, 0.28);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 114);
  ctx.restore();
  return finalizeTexture(canvas, { srgb: true, repeat: false, anisotropy: 4 });
}

/** 径向柔边沙尘/烟雾/接触阴影贴图（零硬边白球） */
function createSoftRadialTexture(innerRgba, outerRgba) {
  const { canvas, ctx } = makeCanvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0.0, innerRgba);
  g.addColorStop(0.55, innerRgba.replace(/[\d.]+\)$/, '0.35)'));
  g.addColorStop(1.0, outerRgba);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return finalizeTexture(canvas, { srgb: true, repeat: false, anisotropy: 4 });
}

/** 半透明棱镜 ? 道具箱贴图 */
function createItemBoxTexture() {
  const { canvas, ctx } = makeCanvas(256, 256);
  const bg = ctx.createLinearGradient(0, 0, 256, 256);
  bg.addColorStop(0, '#ff6ec7');
  bg.addColorStop(0.35, '#ffe066');
  bg.addColorStop(0.7, '#4be7ff');
  bg.addColorStop(1, '#9b6dff');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 256);

  // 彩虹棱镜内边框
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
  ctx.lineWidth = 14;
  ctx.strokeRect(14, 14, 228, 228);

  // 醒目问号
  ctx.font = '900 156px "Segoe UI Black", "Arial Black", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 14;
  ctx.strokeStyle = 'rgba(30, 32, 58, 0.72)';
  ctx.strokeText('?', 128, 140);
  ctx.fillStyle = '#ffffff';
  ctx.fillText('?', 128, 138);
  return finalizeTexture(canvas, { srgb: true, repeat: false, anisotropy: 4 });
}

/** 远景摩天楼窗光贴图（18% 随机亮窗） */
function createBuildingWindowTexture(anisotropy) {
  const { canvas, ctx } = makeCanvas(256, 256);
  const rng = createPrng(8055);
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 8; y < 256; y += 16) {
    for (let x = 8; x < 256; x += 16) {
      if (rng() < 0.19) {
        ctx.fillStyle = rng() < 0.52 ? '#ffd27a' : '#8fe9ff';
        ctx.fillRect(x, y, 9, 8);
      }
    }
  }
  return finalizeTexture(canvas, { srgb: true, anisotropy });
}

/** 看台观众点彩贴图 */
function createCrowdTexture(anisotropy) {
  const { canvas, ctx } = makeCanvas(512, 128);
  const rng = createPrng(8066);
  ctx.fillStyle = '#2d3546';
  ctx.fillRect(0, 0, 512, 128);
  const palette = ['#e0433e', '#f5c542', '#3fc6c9', '#f7f4ec', '#ff7a4d', '#57c25e'];
  for (let row = 0; row < 5; row++) {
    const y = 16 + row * 24;
    ctx.fillStyle = row % 2 === 0 ? '#3a465c' : '#313c50';
    ctx.fillRect(0, y + 6, 512, 10);
    for (let x = 8; x < 508; x += 14) {
      if (rng() > 0.14) {
        ctx.fillStyle = palette[Math.floor(rng() * palette.length)];
        ctx.beginPath();
        ctx.arc(x + (rng() - 0.5) * 4, y, 5.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  return finalizeTexture(canvas, { srgb: true, anisotropy });
}

/** 创建全套程序化纹理并返回统一 dispose */
export function createProceduralTextures(maxAnisotropy = 8) {
  const aniso = Math.min(8, Math.max(1, maxAnisotropy));
  const palmAsphalt = createPalmAsphalt(aniso);
  const neonAsphalt = createNeonAsphalt(aniso);

  const textures = {
    palmAsphaltMap: palmAsphalt.map,
    palmAsphaltNormal: palmAsphalt.normalMap,
    neonAsphaltMap: neonAsphalt.map,
    neonAsphaltEmissive: neonAsphalt.emissiveMap,
    neonAsphaltNormal: neonAsphalt.normalMap,
    palmCurb: createCurbTexture(aniso, '#d42520', '#f7f4ec'),
    neonCurb: createCurbTexture(aniso, '#2de2e6', '#252b4a'),
    palmRail: createGuardrailTexture(aniso, false),
    neonRail: createGuardrailTexture(aniso, true),
    checker: createCheckerTexture(aniso),
    woodRamp: createWoodRampTexture(aniso),
    holoBillboard: createHoloBillboardTexture(aniso),
    sand: createSandTexture(aniso),
    boostPad: createBoostPadTexture(aniso),
    sparkStreak: createSparkStreakTexture(),
    softSmoke: createSoftRadialTexture('rgba(248, 240, 224, 0.85)', 'rgba(248, 240, 224, 0.0)'),
    contactShadow: createSoftRadialTexture('rgba(14, 18, 26, 0.58)', 'rgba(14, 18, 26, 0.0)'),
    itemBox: createItemBoxTexture(),
    buildingWindows: createBuildingWindowTexture(aniso),
    crowd: createCrowdTexture(aniso),
  };

  return {
    textures,
    dispose() {
      for (const tex of Object.values(textures)) {
        tex.dispose();
      }
    },
  };
}
