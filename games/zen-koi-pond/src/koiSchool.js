/**
 * L2 12 条 4 品种彩绘锦鲤群（Kohaku/Sanke/Showa/Yamabuki Ogon）与 GPU 12 节脊椎行波/弯脊 + Boids 四态机
 * 职责边界：离屏 Canvas 绘制 12 张独立鳞纹与透明放射纹鳍尾；GPU 顶点侧同步驱动本体与阴影的 12 节行波与新月曲率弯脊；
 * CPU 固定子步执行 Boids 群游、冲刺抢食、拍水惊散潜深与好奇复静，并受 L0 SDF 双重避障保证零穿岸。
 */
import * as THREE from 'three';
import {
  bedDepth,
  clamp,
  createRng,
  distToShore,
  expDamp,
  lerp,
  pondInwardNormal,
  pondRho,
  ROCK_COLLIDERS,
  smoothstep,
} from './pondMath.js';
import { GLSL_DUAL_CAUSTICS } from './pondGarden.js';

const KOI_COUNT = 12;

/** 四大名贵锦鲤品种色板（严格控制饱和度与京都实景微距观感） */
const VARIETIES = [
  { id: 'kohaku', base: '#f3ece0', hi: '#c8321e', sumi: null, finTint: '#f5efe4', metal: 0.04, rough: 0.26 },
  { id: 'sanke', base: '#f1e9dc', hi: '#c23a24', sumi: '#151518', finTint: '#f4ede1', metal: 0.04, rough: 0.27 },
  { id: 'showa', base: '#151619', hi: '#ba301e', sumi: '#ece4d6', finTint: '#e7e0d4', metal: 0.05, rough: 0.26 },
  { id: 'yamabuki', base: '#e0a526', hi: '#efc458', sumi: null, finTint: '#f6df9e', metal: 0.44, rough: 0.28 },
];

/**
 * 构造解剖级流线型锦鲤躯干（沿 +Z 从吻端 z=0 至尾柄 z=0.78，截面宽高比 1:0.78，最宽处 0.32L 宽 0.21L）
 */
function buildKoiBodyGeometry() {
  const segZ = 30;
  const segR = 18;
  const bodyLen = 0.78;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let iz = 0; iz <= segZ; iz++) {
    const t = iz / segZ; // 0=吻尖, 1=尾柄末端
    const z = t * bodyLen;

    // 真实锦鲤侧视/俯视体廓包络：0–0.18L 圆钝吻头、0.32L 饱满肩宽 0.11L、0.78L 收至纤细尾柄 0.028L
    let halfW;
    let halfH;
    let centerY = 0;
    if (t < 0.04) {
      const k = Math.sqrt(Math.max(0, t / 0.04));
      halfW = 0.052 * k;
      halfH = 0.042 * k;
      centerY = -0.008 * (1 - k);
    } else if (t < 0.32) {
      const u = (t - 0.04) / 0.28;
      const ease = Math.sin(u * Math.PI * 0.5);
      halfW = lerp(0.052, 0.108, ease);
      halfH = lerp(0.042, 0.086, ease);
      centerY = lerp(-0.006, 0.008, ease);
    } else {
      const u = (t - 0.32) / 0.68;
      // 柔和三次收腰至尾柄
      const taper = Math.pow(1 - u, 1.48);
      halfW = lerp(0.025, 0.108, taper);
      halfH = lerp(0.032, 0.086, Math.pow(1 - u, 1.25));
      centerY = lerp(0.008, 0.002, u);
    }

    // 鳃盖微隆起增加解剖真实感
    const gillBump = Math.exp(-Math.pow((t - 0.21) / 0.045, 2)) * 0.006;
    halfW += gillBump;

    for (let ir = 0; ir <= segR; ir++) {
      const v = ir / segR; // v=0.5 居中背脊，v=0/1 腹底中线
      const ang = (v - 0.5) * Math.PI * 2;
      const sx = Math.sin(ang);
      const cy = Math.cos(ang);
      // 背脊丰润略宽、腹底柔和微平
      const widthMod = cy > 0 ? 1.0 + 0.06 * cy : 0.92;
      const x = sx * halfW * widthMod;
      const y = centerY + cy * halfH * (cy > 0 ? 1.04 : 0.9);
      positions.push(x, y, z);
      uvs.push(t, v);
    }
  }

  const ring = segR + 1;
  for (let iz = 0; iz < segZ; iz++) {
    for (let ir = 0; ir < segR; ir++) {
      const a = iz * ring + ir;
      const b = a + 1;
      const c = a + ring;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** 辅助追加带细分网格的柔曲鳍片（确保 GPU 12 节脊椎行波在长尾鳍与背鳍上顺滑弯曲） */
function appendRibbonFin(positions, uvs, indices, cols, rows, evalPoint) {
  const base = positions.length / 3;
  for (let r = 0; r <= rows; r++) {
    const vr = r / rows;
    for (let c = 0; c <= cols; c++) {
      const uc = c / cols;
      const p = evalPoint(uc, vr);
      positions.push(p.x, p.y, p.z);
      uvs.push(uc, vr);
    }
  }
  const stride = cols + 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = base + r * stride + c;
      const b = a + 1;
      const cIdx = a + stride;
      const d = cIdx + 1;
      indices.push(a, cIdx, b);
      indices.push(b, cIdx, d);
    }
  }
}

/**
 * 构造飘逸半透明多鳍组合（双扇胸鳍 + 双腹鳍 + 飘逸背鳍 + 0.30L 剪刀双叶尾鳍），共享体长坐标系 z ∈ [0, 1.08]
 */
function buildKoiFinsGeometry() {
  const positions = [];
  const uvs = [];
  const indices = [];

  // 1. 剪刀双叶宽尾鳍（z ∈ [0.76, 1.07]，柔美分叉纱幕形态）
  appendRibbonFin(positions, uvs, indices, 10, 8, (u, v) => {
    // u: 0=尾柄根部 → 1=尾缘尖端；v: 0=下叶 → 1=上叶
    const s = v * 2 - 1; // -1..1
    const forkNotch = 1.0 - 0.32 * Math.exp(-s * s * 6.5) * smoothstep(0.35, 1.0, u);
    const z = 0.76 + u * 0.31 * forkNotch;
    const spreadY = (0.025 + 0.145 * Math.pow(u, 0.85)) * s;
    const veilWaveX = Math.sin(v * Math.PI * 2) * 0.012 * u;
    return { x: veilWaveX, y: spreadY, z };
  });

  // 2. 背鳍飘带（z ∈ [0.34, 0.65]，沿背脊自然向后飘展）
  appendRibbonFin(positions, uvs, indices, 10, 4, (u, v) => {
    // u: 沿脊柱方向；v: 0=背脊根部 → 1=鳍梢
    const z = lerp(0.34, 0.65, u) + v * 0.055;
    const baseH = lerp(0.082, 0.048, u);
    const finH = (0.095 * Math.sin(Math.pow(u, 0.75) * Math.PI * 0.88) + 0.015) * v;
    return { x: Math.sin(u * 5.0) * 0.008 * v, y: baseH + finH, z };
  });

  // 3. 左右大扇形胸鳍（长 0.22L，从肩侧优雅舒展，水下俯视最具锦鲤韵味）
  for (const side of [-1, 1]) {
    appendRibbonFin(positions, uvs, indices, 6, 5, (u, v) => {
      // u: 0=肩根 → 1=鳍尖；v: 0=前缘 → 1=后缘
      const rootZ = lerp(0.22, 0.35, v);
      const fanSpan = 0.22 * (0.45 + 0.55 * Math.sin(v * Math.PI * 0.85 + 0.15));
      const x = side * (0.088 + u * fanSpan);
      const z = rootZ + u * lerp(0.06, 0.16, v);
      const y = -0.028 - u * 0.025 + Math.sin(u * Math.PI) * 0.012;
      return { x, y, z };
    });

    // 4. 左右小腹鳍
    appendRibbonFin(positions, uvs, indices, 4, 3, (u, v) => {
      const x = side * (0.052 + u * 0.095);
      const z = lerp(0.46, 0.54, v) + u * 0.075;
      const y = -0.048 - u * 0.018;
      return { x, y, z };
    });
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** 离屏生成精细放射鳍条 Alpha 贴图（中心透润 0.65 → 边缘柔化 0.18，绝无硬塑料片感） */
function createFinAlphaTexture() {
  const w = 128;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    const v = y / (h - 1);
    for (let x = 0; x < w; x++) {
      const u = x / (w - 1); // 0=根部, 1=鳍梢
      // 柔和根浓梢淡梯度 + 细腻鳍条纹
      const fadeOut = 1.0 - smoothstep(0.52, 1.0, u) * 0.72;
      const edgeSoft = smoothstep(0.0, 0.09, v) * smoothstep(1.0, 0.91, v);
      const rays = 0.78 + 0.22 * Math.pow(0.5 + 0.5 * Math.sin(v * Math.PI * 18.0), 2.0);
      const val = clamp(fadeOut * edgeSoft * rays * 0.92, 0, 1);
      const g = Math.round(val * 255);
      const idx = (y * w + x) * 4;
      img.data[idx] = g;
      img.data[idx + 1] = g;
      img.data[idx + 2] = g;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/**
 * 离屏 Canvas 精绘每条锦鲤独一无二的 512×256 鳞纹与品种斑块贴图：
 * 1.底色 → 2.平滑有机羽化品种斑(含红白丹顶/大正墨斑/昭和绯白/黄金金鳞) → 3.22×8 半圆覆瓦鳞片 → 4.背线加深与柔亮眼睛
 */
function createKoiSkinTexture(variety, seed, isTancho, maxAnisotropy) {
  const W = 512;
  const H = 256;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const rng = createRng(seed);

  // 1. 基底体色（腹侧柔和微亮，背脊微深增加立体圆润感）
  const baseGrad = ctx.createLinearGradient(0, 0, 0, H);
  baseGrad.addColorStop(0.0, variety.id === 'showa' ? '#24262b' : variety.base);
  baseGrad.addColorStop(0.5, variety.base);
  baseGrad.addColorStop(1.0, variety.id === 'showa' ? '#24262b' : variety.base);
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, W, H);

  /** 绘制平滑羽化有机色斑（兼容 v=0/1 腹侧环绕） */
  function paintOrganicPatch(cx, cy, rx, ry, colorHex, alpha = 0.95) {
    ctx.save();
    ctx.globalAlpha = alpha;
    const blobs = 5 + Math.floor(rng() * 4);
    for (let b = 0; b < blobs; b++) {
      const ox = cx + (rng() - 0.5) * rx * 0.9;
      const oy = cy + (rng() - 0.5) * ry * 0.7;
      const br = (0.45 + rng() * 0.55) * Math.max(rx, ry);
      const grad = ctx.createRadialGradient(ox, oy, br * 0.55, ox, oy, br);
      grad.addColorStop(0.0, colorHex);
      grad.addColorStop(0.82, colorHex);
      grad.addColorStop(1.0, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(ox, oy, br * 1.15, br * 0.82, (rng() - 0.5) * 0.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 2. 品种特征斑纹（v=0.5 居中为锦鲤背脊，确保高俯视角下花纹最醒目）
  if (variety.id === 'kohaku') {
    if (isTancho) {
      // 经典「丹顶红白」：纯雪白玉身 + 头顶一轮正圆绯红朱印
      const g = ctx.createRadialGradient(W * 0.14, H * 0.5, 4, W * 0.14, H * 0.5, 34);
      g.addColorStop(0, variety.hi);
      g.addColorStop(0.84, variety.hi);
      g.addColorStop(1, 'rgba(200,50,30,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(W * 0.14, H * 0.5, 34, 28, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      paintOrganicPatch(W * (0.2 + rng() * 0.08), H * 0.5, 76, 56, variety.hi);
      paintOrganicPatch(W * (0.52 + rng() * 0.08), H * (0.46 + (rng() - 0.5) * 0.12), 82, 58, variety.hi);
      if (rng() > 0.35) {
        paintOrganicPatch(W * 0.78, H * 0.5, 46, 36, variety.hi);
      }
    }
  } else if (variety.id === 'sanke') {
    // 大正三色：白底绯红大块 + 错落精炼墨黑小点
    paintOrganicPatch(W * 0.24, H * 0.5, 72, 54, variety.hi);
    paintOrganicPatch(W * 0.56, H * 0.52, 74, 52, variety.hi);
    for (let s = 0; s < 5; s++) {
      paintOrganicPatch(
        W * (0.28 + rng() * 0.55),
        H * (0.34 + rng() * 0.32),
        18 + rng() * 14,
        14 + rng() * 12,
        variety.sumi,
        0.92,
      );
    }
  } else if (variety.id === 'showa') {
    // 昭和三色：墨黑底缠绕绯红与云白大块，形成鲜明京都泼墨反差
    paintOrganicPatch(W * 0.18, H * 0.5, 68, 62, variety.sumi, 0.94);
    paintOrganicPatch(W * 0.58, H * 0.5, 80, 66, variety.sumi, 0.94);
    paintOrganicPatch(W * 0.34, H * 0.48, 72, 58, variety.hi, 0.96);
    paintOrganicPatch(W * 0.72, H * 0.52, 54, 48, variety.hi, 0.96);
  } else {
    // 黄金（Yamabuki Ogon）：鎏金暖调背脊提亮 + 细腻金鳞网格
    const goldSheen = ctx.createLinearGradient(0, H * 0.22, 0, H * 0.78);
    goldSheen.addColorStop(0.0, '#c88d1d');
    goldSheen.addColorStop(0.5, '#f2c752');
    goldSheen.addColorStop(1.0, '#c88d1d');
    ctx.fillStyle = goldSheen;
    ctx.fillRect(0, 0, W, H);
  }

  // 3. 22×8 细腻半圆覆瓦鳞片网格（头部 0–0.18L 光洁无鳞）
  const cols = 22;
  const rows = 8;
  const startX = W * 0.2;
  const spanX = W * 0.78;
  const cellW = spanX / cols;
  const cellH = H / rows;
  ctx.lineWidth = 1.25;
  ctx.strokeStyle = variety.id === 'yamabuki' ? 'rgba(130, 82, 14, 0.22)' : 'rgba(26, 22, 18, 0.13)';
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const sx = startX + c * cellW + (r % 2 === 0 ? 0 : cellW * 0.5);
      const sy = (r + 0.5) * cellH;
      ctx.beginPath();
      ctx.arc(sx, sy, cellH * 0.48, -Math.PI * 0.46, Math.PI * 0.46);
      ctx.stroke();
    }
  }

  // 4. 背脊自然加深 14% 与吻端腮影柔光，增强水中三维圆润体积感
  const dorsalShade = ctx.createLinearGradient(0, H * 0.34, 0, H * 0.66);
  dorsalShade.addColorStop(0.0, 'rgba(0,0,0,0)');
  dorsalShade.addColorStop(0.5, 'rgba(18, 16, 14, 0.14)');
  dorsalShade.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = dorsalShade;
  ctx.fillRect(0, 0, W, H);

  // 吻端两侧柔和暗影鳃弧
  ctx.strokeStyle = 'rgba(22, 18, 16, 0.22)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(W * 0.19, H * 0.32, 18, -0.7, 0.7);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(W * 0.19, H * 0.68, 18, -0.7, 0.7);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/**
 * 注入 GPU 12 节脊椎行波 + 转弯新月曲率弯脊 + 切线法线旋转 + 水下背脊微焦散（同步支持主材质与阴影深度材质）
 */
function patchKoiSpineWave(material, fishUniforms, sharedCausticUniforms, isDepth = false, isFin = false) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPhase = fishUniforms.uPhase;
    shader.uniforms.uAmp = fishUniforms.uAmp;
    shader.uniforms.uCurvature = fishUniforms.uCurvature;
    if (!isDepth && sharedCausticUniforms) {
      shader.uniforms.uTime = sharedCausticUniforms.uTime;
      shader.uniforms.uCausticStrength = sharedCausticUniforms.uCausticStrength;
      shader.uniforms.uSunDir = sharedCausticUniforms.uSunDir;
      shader.uniforms.uCausticColor = sharedCausticUniforms.uCausticColor;
    }

    const spineDeformHeader = /* glsl */ `
      uniform float uPhase;
      uniform float uAmp;
      uniform float uCurvature;
      // 12 节脊椎连续行波与新月曲率偏移（z=0 吻端稳定，尾端飘逸放大）
      void evalKoiSpine(float z, out float dx, out float dxdz) {
        float s = clamp(z / 1.06, 0.0, 1.0);
        float ampBase = (0.011 + 0.132 * pow(s, 2.05)) * uAmp;
        float dAmpDs = 0.132 * 2.05 * pow(max(s, 0.001), 1.05) * uAmp;
        float waveArg = uPhase - s * 4.75;
        float waveX = sin(waveArg) * ampBase;
        float dWaveDs = cos(waveArg) * (-4.75) * ampBase + sin(waveArg) * dAmpDs;

        float pivot = s - 0.26;
        float curveX = 0.5 * uCurvature * pivot * pivot;
        float dCurveDs = uCurvature * pivot;

        dx = waveX + curveX;
        dxdz = (dWaveDs + dCurveDs) / 1.06;
      }
    `;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        ${spineDeformHeader}
        ${!isDepth ? 'varying vec3 vKoiWorldPos;' : ''}`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
        float koiDxN, koiSlopeN;
        evalKoiSpine(position.z, koiDxN, koiSlopeN);
        float koiAngN = atan(koiSlopeN);
        float cN = cos(koiAngN);
        float sN = sin(koiAngN);
        objectNormal = vec3(
          objectNormal.x * cN + objectNormal.z * sN,
          objectNormal.y,
          -objectNormal.x * sN + objectNormal.z * cN
        );`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float koiDx, koiSlope;
        evalKoiSpine(position.z, koiDx, koiSlope);
        float koiAng = atan(koiSlope);
        float cV = cos(koiAng);
        float sV = sin(koiAng);
        // 绕局部脊柱切线轻旋横截面，大曲率新月急转时躯干与胸鳍饱满不扁塌
        transformed.x = position.x * cV + koiDx;
        transformed.z = position.z - position.x * sV * 0.45;
        ${isFin ? 'transformed.y += sin(uPhase * 1.15 - position.z * 6.5) * 0.008 * smoothstep(0.18, 1.05, position.z);' : ''}`,
      );

    if (!isDepth && sharedCausticUniforms) {
      shader.vertexShader = shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vKoiWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uTime;
          uniform float uCausticStrength;
          uniform vec3 uSunDir;
          uniform vec3 uCausticColor;
          varying vec3 vKoiWorldPos;
          ${GLSL_DUAL_CAUSTICS}`,
        )
        .replace(
          '#include <dithering_fragment>',
          `if (vKoiWorldPos.y < -0.02 && uCausticStrength > 0.01) {
            float cFish = evalDualLayerCaustics(vKoiWorldPos, uSunDir, uTime, vec2(0.0));
            gl_FragColor.rgb += uCausticColor * cFish * uCausticStrength * ${isFin ? '0.10' : '0.18'};
          }
          #include <dithering_fragment>`,
        );
    }
  };

  material.customProgramCacheKey = () =>
    `zen-koi-${isDepth ? 'depth' : isFin ? 'fin' : 'body'}-v1`;
}

export function createKoiSchool(sharedCausticUniforms, maxAnisotropy = 4) {
  const group = new THREE.Group();
  const bodyGeo = buildKoiBodyGeometry();
  const finGeo = buildKoiFinsGeometry();
  const eyeGeo = new THREE.SphereGeometry(0.018, 8, 6);
  const finAlphaTex = createFinAlphaTexture();
  const eyeMat = new THREE.MeshStandardMaterial({
    color: '#101214',
    roughness: 0.08,
    metalness: 0.1,
  });

  const disposables = [bodyGeo, finGeo, eyeGeo, finAlphaTex, eyeMat];
  const kois = [];
  const rng = createRng(112026);
  const inwardTmp = { x: 0, y: 0 };

  for (let i = 0; i < KOI_COUNT; i++) {
    const variety = VARIETIES[i % VARIETIES.length];
    const isTancho = i === 0;
    const skinTex = createKoiSkinTexture(variety, 9100 + i * 137, isTancho, maxAnisotropy);
    disposables.push(skinTex);

    const fishUniforms = {
      uPhase: { value: rng() * Math.PI * 2 },
      uAmp: { value: 1.0 },
      uCurvature: { value: 0.0 },
    };

    const bodyMat = new THREE.MeshStandardMaterial({
      map: skinTex,
      roughness: variety.rough,
      metalness: variety.metal,
    });
    patchKoiSpineWave(bodyMat, fishUniforms, sharedCausticUniforms, false, false);

    const depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    patchKoiSpineWave(depthMat, fishUniforms, null, true, false);

    const finMat = new THREE.MeshStandardMaterial({
      color: variety.finTint,
      alphaMap: finAlphaTex,
      transparent: true,
      opacity: 0.64,
      roughness: 0.34,
      metalness: variety.metal * 0.35,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    patchKoiSpineWave(finMat, fishUniforms, sharedCausticUniforms, false, true);

    disposables.push(bodyMat, depthMat, finMat);

    const root = new THREE.Group();
    const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
    bodyMesh.customDepthMaterial = depthMat;
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    root.add(bodyMesh);

    const finMesh = new THREE.Mesh(finGeo, finMat);
    finMesh.renderOrder = 4;
    root.add(finMesh);

    // 双眼贴合吻侧（头部 z ≈ 0.095 处刚性稳定，不随尾浪偏移）
    const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
    eyeL.position.set(0.058, 0.022, 0.092);
    const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
    eyeR.position.set(-0.058, 0.022, 0.092);
    root.add(eyeL, eyeR);

    const lengthScale = 0.96 + (i % 4) * 0.075 + (rng() - 0.5) * 0.05; // 0.95–1.25 单位
    root.scale.setScalar(lengthScale);
    group.add(root);

    // 初始错落分布在池心 68% 开阔水域中层
    const initAng = (i / KOI_COUNT) * Math.PI * 2 + 0.25;
    const initRad = 1.05 + (i % 3) * 0.85;
    const ix = Math.cos(initAng) * initRad * 1.15;
    const iz = Math.sin(initAng) * initRad * 0.88;
    const iy = -0.26 - (i % 4) * 0.1;

    kois.push({
      id: i,
      varietyId: variety.id,
      length: lengthScale,
      root,
      uniforms: fishUniforms,
      x: ix,
      y: iy,
      z: iz,
      yaw: initAng + Math.PI * 0.5,
      pitch: 0,
      speed: 0.42,
      targetSpeed: 0.42,
      targetY: iy,
      phase: fishUniforms.uPhase.value,
      curvature: 0,
      state: 'CRUISE', // CRUISE | FEED_SPRINT | STARTLED_DIVE | CURIOUS_REGROUP
      stateTimer: 0,
      wanderSeed: rng() * Math.PI * 2,
      homeOrbitDir: i % 2 === 0 ? 1 : -1,
      rippleCooldown: rng() * 0.4,
    });
  }

  function reset() {
    for (let i = 0; i < KOI_COUNT; i++) {
      const k = kois[i];
      const ang = (i / KOI_COUNT) * Math.PI * 2 + 0.25;
      const rad = 1.05 + (i % 3) * 0.85;
      k.x = Math.cos(ang) * rad * 1.15;
      k.z = Math.sin(ang) * rad * 0.88;
      k.y = -0.26 - (i % 4) * 0.1;
      k.targetY = k.y;
      k.yaw = ang + Math.PI * 0.5;
      k.pitch = 0;
      k.speed = 0.42;
      k.targetSpeed = 0.42;
      k.curvature = 0;
      k.state = 'CRUISE';
      k.stateTimer = 0;
      k.rippleCooldown = 0.3;
    }
    syncVisuals();
  }

  /** 拍水/快划触发受惊炸散，数秒后自动转入好奇聚拢复静 */
  function startleAt(worldX, worldZ, radius = 3.1) {
    for (let i = 0; i < KOI_COUNT; i++) {
      const k = kois[i];
      const dx = k.x - worldX;
      const dz = k.z - worldZ;
      const dist = Math.hypot(dx, dz);
      if (dist < radius) {
        k.state = 'STARTLED_DIVE';
        k.stateTimer = 1.55 + (i % 3) * 0.18;
        const escapeYaw = dist > 0.05 ? Math.atan2(dx, dz) : k.yaw + Math.PI;
        k.yaw = escapeYaw;
        k.speed = 2.05;
        k.targetSpeed = 2.15;
        const localD = bedDepth(k.x, k.z);
        k.targetY = -Math.min(1.22, Math.max(0.32, localD - 0.2));
      }
    }
  }

  /** 将角度差规范至 [-π, π] */
  function wrapAngle(a) {
    let r = a;
    while (r > Math.PI) r -= Math.PI * 2;
    while (r < -Math.PI) r += Math.PI * 2;
    return r;
  }

  /** 1/120s 固定子步：Boids 群游 + 索食冲刺 + 受惊潜深 + 双重 SDF 零穿岸兜底 */
  function stepFixed(fixedDt, elapsed, foodItems, onConsumeFood, onSurfaceRipple) {
    for (let i = 0; i < KOI_COUNT; i++) {
      const k = kois[i];
      k.rippleCooldown = Math.max(0, k.rippleCooldown - fixedDt);

      // 1. 查找半径 4.2m 内最近有效鱼食
      let nearestFoodIdx = -1;
      let nearestFoodDist = 4.2;
      if (foodItems && k.state !== 'STARTLED_DIVE') {
        for (let f = 0; f < foodItems.length; f++) {
          const item = foodItems[f];
          if (!item.active) continue;
          const d = Math.hypot(item.x - k.x, item.z - k.z);
          if (d < nearestFoodDist) {
            nearestFoodDist = d;
            nearestFoodIdx = f;
          }
        }
      }

      // 2. 四态机流转
      if (k.state === 'STARTLED_DIVE') {
        k.stateTimer -= fixedDt;
        k.targetSpeed = 1.85;
        if (k.stateTimer <= 0) {
          k.state = 'CURIOUS_REGROUP';
          k.stateTimer = 2.6;
        }
      } else if (nearestFoodIdx >= 0) {
        k.state = 'FEED_SPRINT';
        k.targetSpeed = lerp(0.92, 1.38, clamp(nearestFoodDist / 2.2, 0, 1));
        k.targetY = -0.095;
      } else if (k.state === 'CURIOUS_REGROUP') {
        k.stateTimer -= fixedDt;
        k.targetSpeed = 0.48;
        k.targetY = -0.3 - (i % 3) * 0.1;
        if (k.stateTimer <= 0) k.state = 'CRUISE';
      } else {
        k.state = 'CRUISE';
        k.targetSpeed = 0.36 + 0.14 * (0.5 + 0.5 * Math.sin(elapsed * 0.45 + k.wanderSeed));
        k.targetY = -0.24 - (i % 4) * 0.11 + 0.04 * Math.sin(elapsed * 0.6 + k.wanderSeed);
      }

      // 3. 合成期望游向矢量 (steerX, steerZ)
      const fwdX = Math.sin(k.yaw);
      const fwdZ = Math.cos(k.yaw);
      let steerX = fwdX * 1.15;
      let steerZ = fwdZ * 1.15;

      if (k.state === 'FEED_SPRINT' && nearestFoodIdx >= 0) {
        const food = foodItems[nearestFoodIdx];
        const dx = food.x - k.x;
        const dz = food.z - k.z;
        const dist = Math.max(0.01, Math.hypot(dx, dz));
        steerX += (dx / dist) * 3.4;
        steerZ += (dz / dist) * 3.4;

        // 触达鱼食立即吞食并激起抢食涟漪环与拨水声
        if (dist < 0.24 && Math.abs(k.y - -0.095) < 0.16) {
          if (onConsumeFood) onConsumeFood(nearestFoodIdx, food.x, food.z);
          if (onSurfaceRipple) onSurfaceRipple(food.x, food.z, 0.28, -1.18, 0.55);
          k.rippleCooldown = 0.35;
        }
      } else {
        // Boids 分离 / 对齐 / 凝聚
        let sepX = 0;
        let sepZ = 0;
        let aliX = 0;
        let aliZ = 0;
        let cohX = 0;
        let cohZ = 0;
        let nAli = 0;
        let nCoh = 0;

        for (let j = 0; j < KOI_COUNT; j++) {
          if (i === j) continue;
          const o = kois[j];
          const dx = k.x - o.x;
          const dz = k.z - o.z;
          const d = Math.hypot(dx, dz);
          if (d > 0.001 && d < 0.95) {
            const w = (0.95 - d) / 0.95;
            sepX += (dx / d) * w;
            sepZ += (dz / d) * w;
          }
          if (d < 2.2) {
            aliX += Math.sin(o.yaw);
            aliZ += Math.cos(o.yaw);
            nAli += 1;
          }
          if (d < 3.1) {
            cohX += o.x;
            cohZ += o.z;
            nCoh += 1;
          }
        }
        steerX += sepX * 1.45;
        steerZ += sepZ * 1.45;
        if (nAli > 0) {
          steerX += (aliX / nAli) * 0.42;
          steerZ += (aliZ / nAli) * 0.42;
        }
        if (nCoh > 0) {
          const cx = cohX / nCoh - k.x;
          const cz = cohZ / nCoh - k.z;
          const cd = Math.hypot(cx, cz) || 1;
          steerX += (cx / cd) * 0.28;
          steerZ += (cz / cd) * 0.28;
        }

        // 优雅池心环游微偏航（保证锦鲤自然展示在 68% 开阔水域留白中）
        const rHome = Math.hypot(k.x / 4.2, k.z / 3.1);
        const pullCenter = k.state === 'CURIOUS_REGROUP' ? 1.1 : smoothstep(0.62, 1.0, rHome) * 0.85;
        steerX += -k.x * 0.25 * pullCenter - k.z * 0.14 * k.homeOrbitDir;
        steerZ += -k.z * 0.25 * pullCenter + k.x * 0.14 * k.homeOrbitDir;
        // 轻柔随机漫步扰动
        const wAng = Math.sin(elapsed * 0.55 + k.wanderSeed) * 0.45;
        steerX += Math.sin(k.yaw + wAng) * 0.3;
        steerZ += Math.cos(k.yaw + wAng) * 0.3;
      }

      // 4. 前瞻软避障：侦测池岸与青苔叠石 SDF
      const probeX = k.x + fwdX * 0.95;
      const probeZ = k.z + fwdZ * 0.95;
      const shoreGap = distToShore(probeX, probeZ);
      if (shoreGap < 0.85) {
        pondInwardNormal(probeX, probeZ, inwardTmp);
        const push = (0.85 - shoreGap) / 0.85;
        steerX += inwardTmp.x * (2.6 * push + 0.8);
        steerZ += inwardTmp.y * (2.6 * push + 0.8);
      }

      for (let r = 0; r < ROCK_COLLIDERS.length; r++) {
        const rc = ROCK_COLLIDERS[r];
        const rx = probeX - rc.x;
        const rz = probeZ - rc.z;
        const rd = Math.hypot(rx, rz);
        const safeR = rc.r + 0.65;
        if (rd < safeR && rd > 0.001) {
          const w = (safeR - rd) / safeR;
          steerX += (rx / rd) * 3.2 * w;
          steerZ += (rz / rd) * 3.2 * w;
        }
      }

      // 5. 平滑角速度转向与新月曲率积分
      const desiredYaw = Math.atan2(steerX, steerZ);
      const yawDiff = wrapAngle(desiredYaw - k.yaw);
      const maxTurnRate = k.state === 'STARTLED_DIVE' ? 4.4 : k.state === 'FEED_SPRINT' ? 3.2 : 1.75;
      const turnRate = clamp(yawDiff * 3.4, -maxTurnRate, maxTurnRate);
      k.yaw = wrapAngle(k.yaw + turnRate * fixedDt);

      // 新月弯脊曲率 κ 耦合角速度与游速，经指数阻尼消除抖动
      const rawCurv = clamp((-turnRate / Math.max(k.speed, 0.35)) * 0.65, -1.05, 1.05);
      k.curvature += (rawCurv - k.curvature) * expDamp(7.5, fixedDt);

      // 速度与泳深平滑推进
      k.speed += (k.targetSpeed - k.speed) * expDamp(k.state === 'STARTLED_DIVE' ? 6.5 : 3.2, fixedDt);
      const localDepth = bedDepth(k.x, k.z);
      const safeTargetY = clamp(k.targetY, -Math.max(0.24, localDepth - 0.16), -0.075);
      const dy = (safeTargetY - k.y) * expDamp(2.8, fixedDt);
      k.y = clamp(k.y + dy, -Math.max(0.24, localDepth - 0.15), -0.075);
      const targetPitch = clamp(-dy / Math.max(0.004, k.speed * fixedDt) * 0.25, -0.35, 0.35);
      k.pitch += (targetPitch - k.pitch) * expDamp(6.0, fixedDt);

      // 位置推进
      k.x += Math.sin(k.yaw) * k.speed * fixedDt;
      k.z += Math.cos(k.yaw) * k.speed * fixedDt;

      // 6. 几何投影硬兜底（数学保证 0 穿岸、0 穿石、0 穿池底）
      const rhoNow = pondRho(k.x, k.z);
      if (rhoNow > 0.87) {
        const pullBack = 0.87 / rhoNow;
        k.x *= pullBack;
        k.z *= pullBack;
        pondInwardNormal(k.x, k.z, inwardTmp);
        const dotOut = -(Math.sin(k.yaw) * inwardTmp.x + Math.cos(k.yaw) * inwardTmp.y);
        if (dotOut > 0) {
          k.yaw = Math.atan2(inwardTmp.x, inwardTmp.y);
        }
      }
      for (let r = 0; r < ROCK_COLLIDERS.length; r++) {
        const rc = ROCK_COLLIDERS[r];
        const dx = k.x - rc.x;
        const dz = k.z - rc.z;
        const d = Math.hypot(dx, dz);
        const minD = rc.r + 0.34;
        if (d < minD && d > 0.0001) {
          k.x = rc.x + (dx / d) * minD;
          k.z = rc.z + (dz / d) * minD;
        }
      }
      const dAfter = bedDepth(k.x, k.z);
      k.y = clamp(k.y, -Math.max(0.2, dAfter - 0.14), -0.075);

      // 7. 摆尾相位实时耦合游速，浅游或受惊激起轻微游水波纹
      const freq = 3.2 + k.speed * 6.2;
      k.phase += freq * fixedDt;
      if (onSurfaceRipple && k.rippleCooldown <= 0 && (k.y > -0.18 || k.state === 'STARTLED_DIVE')) {
        const str = k.state === 'STARTLED_DIVE' ? -0.95 : -0.32;
        onSurfaceRipple(k.x, k.z, 0.22, str, k.state === 'STARTLED_DIVE' ? 0.38 : 0.12);
        k.rippleCooldown = k.state === 'STARTLED_DIVE' ? 0.18 : 0.42;
      }
    }
  }

  /** 将 CPU 位置/朝向/行波参数同步至 12 条锦鲤 3D 节点与 GPU uniform */
  function syncVisuals() {
    for (let i = 0; i < KOI_COUNT; i++) {
      const k = kois[i];
      k.root.position.set(k.x, k.y, k.z);
      // 模型局部吻端朝 -Z 还是 +Z：吻在 z=0、尾在 z=+1.06，故朝向 (sin(yaw), cos(yaw)) 需旋转 yaw + Math.PI
      k.root.rotation.set(k.pitch, k.yaw + Math.PI, -k.curvature * 0.18);
      k.uniforms.uPhase.value = k.phase;
      k.uniforms.uAmp.value = clamp(0.78 + k.speed * 0.52, 0.78, 1.48);
      k.uniforms.uCurvature.value = k.curvature;
    }
  }

  function getDebugStats() {
    let maxRho = 0;
    let sprinting = 0;
    let startled = 0;
    for (let i = 0; i < KOI_COUNT; i++) {
      const r = pondRho(kois[i].x, kois[i].z);
      if (r > maxRho) maxRho = r;
      if (kois[i].state === 'FEED_SPRINT') sprinting += 1;
      if (kois[i].state === 'STARTLED_DIVE') startled += 1;
    }
    return { count: KOI_COUNT, maxRho: +maxRho.toFixed(3), sprinting, startled };
  }

  function dispose() {
    for (const d of disposables) d.dispose();
  }

  syncVisuals();

  return {
    group,
    kois,
    stepFixed,
    startleAt,
    syncVisuals,
    reset,
    getDebugStats,
    dispose,
  };
}
