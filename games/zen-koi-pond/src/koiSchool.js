/**
 * L2 12 条 4 品种彩绘锦鲤群（Kohaku/Sanke/Showa/Yamabuki Ogon）与 GPU 12 节脊椎行波/弯脊 + Boids 四态机
 * 职责边界：离屏 Canvas 绘制 12 张独立鳞纹、凹凸鳞片法线与透明放射鳍尾；GPU 顶点侧同步驱动本体与阴影的 12 节行波与弯脊，
 * 并在 CPU 侧精确同步双眼位置与 YXZ 欧拉俯仰，结合 L0 SDF 双重避障保证零穿岸零眼球穿模。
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
  { id: 'kohaku', base: '#f3ece0', hi: '#c8321e', sumi: null, finTint: '#f5efe4', metal: 0.04, rough: 0.25 },
  { id: 'sanke', base: '#f1e9dc', hi: '#c23a24', sumi: '#151518', finTint: '#f4ede1', metal: 0.04, rough: 0.26 },
  { id: 'showa', base: '#151619', hi: '#ba301e', sumi: '#ece4d6', finTint: '#e7e0d4', metal: 0.05, rough: 0.26 },
  { id: 'yamabuki', base: '#e0a526', hi: '#efc458', sumi: null, finTint: '#f6df9e', metal: 0.46, rough: 0.24 },
];

/**
 * 构造解剖级流线型锦鲤躯干（沿 +Z 从收窄吻端 z=0 至尾柄 z=0.78，背脊微扁 0.75 宽高比，消除圆管胶囊感）
 */
function buildKoiBodyGeometry() {
  const segZ = 32;
  const segR = 20;
  const bodyLen = 0.74;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let iz = 0; iz <= segZ; iz++) {
    const t = iz / segZ;
    const z = t * bodyLen;

    // 饱满名贵锦鲤体态：圆钝厚实鱼头、丰腴肩背与略厚腹弧（消除纤长梭鱼感）
    let halfW;
    let halfH;
    let centerY = 0;
    if (t < 0.06) {
      const k = Math.sqrt(Math.max(0, t / 0.06));
      halfW = 0.056 * k;
      halfH = 0.048 * k;
      centerY = -0.004 * (1 - k);
    } else if (t < 0.34) {
      const u = (t - 0.06) / 0.28;
      const ease = Math.sin(u * Math.PI * 0.5);
      halfW = lerp(0.056, 0.122, ease);
      halfH = lerp(0.048, 0.098, ease);
      centerY = lerp(-0.004, 0.006, ease);
    } else {
      const u = (t - 0.34) / 0.66;
      const taper = Math.pow(1 - u, 1.42);
      halfW = lerp(0.028, 0.122, taper);
      halfH = lerp(0.036, 0.098, Math.pow(1 - u, 1.2));
      centerY = lerp(0.006, 0.002, u);
    }

    const gillBump = Math.exp(-Math.pow((t - 0.205) / 0.042, 2)) * 0.007;
    halfW += gillBump;

    for (let ir = 0; ir <= segR; ir++) {
      const v = ir / segR;
      const ang = (v - 0.5) * Math.PI * 2;
      const sx = Math.sin(ang);
      const cy = Math.cos(ang);
      const widthMod = cy > 0 ? 1.0 + 0.08 * cy : 0.88;
      // 背部柔和略平、腹侧微收形成自然鱼体横截面
      const yProfile = cy > 0 ? Math.pow(cy, 0.92) * 0.96 : -Math.pow(-cy, 0.96) * 0.88;
      const x = sx * halfW * widthMod;
      const y = centerY + yProfile * halfH;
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

/** 辅助追加带细分网格的柔曲鳍片 */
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

/** 构造飘逸半透明多鳍组合（双扇胸鳍 + 双腹鳍 + 飘逸背鳍 + 0.30L 剪刀双叶尾鳍） */
function buildKoiFinsGeometry() {
  const positions = [];
  const uvs = [];
  const indices = [];

  // 1. 剪刀双叶宽尾鳍（起点对接 0.73 尾柄）
  appendRibbonFin(positions, uvs, indices, 10, 8, (u, v) => {
    const s = v * 2 - 1;
    const forkNotch = 1.0 - 0.32 * Math.exp(-s * s * 6.5) * smoothstep(0.35, 1.0, u);
    const z = 0.72 + u * 0.31 * forkNotch;
    const spreadY = (0.028 + 0.148 * Math.pow(u, 0.85)) * s;
    const veilWaveX = Math.sin(v * Math.PI * 2) * 0.011 * u;
    return { x: veilWaveX, y: spreadY, z };
  });

  // 2. 背鳍飘带
  appendRibbonFin(positions, uvs, indices, 10, 4, (u, v) => {
    const z = lerp(0.34, 0.64, u) + v * 0.055;
    const baseH = lerp(0.088, 0.052, u);
    const finH = (0.092 * Math.sin(Math.pow(u, 0.75) * Math.PI * 0.88) + 0.015) * v;
    return { x: Math.sin(u * 5.0) * 0.008 * v, y: baseH + finH, z };
  });

  // 3. 左右大扇形胸鳍 + 腹鳍（略带弧度优雅下垂，配合高对比鳍条纹理告别平板白片）
  for (const side of [-1, 1]) {
    appendRibbonFin(positions, uvs, indices, 6, 5, (u, v) => {
      const rootZ = lerp(0.22, 0.35, v);
      const fanSpan = 0.21 * (0.42 + 0.58 * Math.sin(v * Math.PI * 0.85 + 0.15));
      const x = side * (0.095 + u * fanSpan);
      const z = rootZ + u * lerp(0.06, 0.17, v);
      const y = -0.028 - u * 0.036 + Math.sin(u * Math.PI) * 0.016 - Math.sin(v * Math.PI) * 0.012 * u;
      return { x, y, z };
    });

    appendRibbonFin(positions, uvs, indices, 4, 3, (u, v) => {
      const x = side * (0.054 + u * 0.09);
      const z = lerp(0.45, 0.53, v) + u * 0.072;
      const y = -0.05 - u * 0.018;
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

/** 离屏生成带明显放射鳍条与根浓梢透渐变的鳍尾 Alpha 贴图（消除胸鳍平板白片感） */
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
      const u = x / (w - 1);
      // 根部半实、中段柔透、鳍梢羽化至 0.14 + 清晰 14 条放射骨条纹
      const fadeOut = lerp(0.88, 0.14, Math.pow(u, 0.85));
      const edgeSoft = smoothstep(0.0, 0.12, v) * smoothstep(1.0, 0.88, v);
      const rays = 0.52 + 0.48 * Math.pow(0.5 + 0.5 * Math.sin(v * Math.PI * 14.0), 3.0);
      const val = clamp(fadeOut * edgeSoft * rays, 0, 1);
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

/** 离屏生成 24×10 覆瓦状立体锦鲤鳞片凹凸贴图（近景清晰呈现微距鳞纹立体起伏，消除光滑塑料管感） */
function createKoiScaleBumpTexture(maxAnisotropy) {
  const W = 512;
  const H = 256;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // 头部 0–0.19L 光滑，躯干 0.19L–0.98L 密排立体半圆鳞片
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, W, H);

  const cols = 24;
  const rows = 10;
  const startX = W * 0.19;
  const spanX = W * 0.8;
  const cellW = spanX / cols;
  const cellH = H / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cx = startX + c * cellW + (r % 2 === 0 ? 0 : cellW * 0.5);
      const cy = (r + 0.5) * cellH;
      const rad = cellH * 0.52;
      const grad = ctx.createRadialGradient(cx - rad * 0.18, cy, rad * 0.1, cx, cy, rad);
      grad.addColorStop(0.0, '#d8d8d8');
      grad.addColorStop(0.7, '#9e9e9e');
      grad.addColorStop(0.92, '#444444');
      grad.addColorStop(1.0, '#808080');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, -Math.PI * 0.52, Math.PI * 0.52);
      ctx.closePath();
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = Math.min(8, maxAnisotropy);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** 离屏 Canvas 精绘每条锦鲤独一无二的 512×256 鳞纹与品种斑块贴图 */
function createKoiSkinTexture(variety, seed, isTancho, maxAnisotropy) {
  const W = 512;
  const H = 256;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const rng = createRng(seed);

  const baseGrad = ctx.createLinearGradient(0, 0, 0, H);
  baseGrad.addColorStop(0.0, variety.id === 'showa' ? '#24262b' : variety.base);
  baseGrad.addColorStop(0.5, variety.base);
  baseGrad.addColorStop(1.0, variety.id === 'showa' ? '#24262b' : variety.base);
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, W, H);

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

  if (variety.id === 'kohaku') {
    if (isTancho) {
      const g = ctx.createRadialGradient(W * 0.14, H * 0.5, 4, W * 0.14, H * 0.5, 32);
      g.addColorStop(0, variety.hi);
      g.addColorStop(0.84, variety.hi);
      g.addColorStop(1, 'rgba(200,50,30,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(W * 0.14, H * 0.5, 32, 26, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      paintOrganicPatch(W * (0.2 + rng() * 0.08), H * 0.5, 76, 56, variety.hi);
      paintOrganicPatch(W * (0.52 + rng() * 0.08), H * (0.46 + (rng() - 0.5) * 0.12), 82, 58, variety.hi);
      if (rng() > 0.35) {
        paintOrganicPatch(W * 0.78, H * 0.5, 46, 36, variety.hi);
      }
    }
  } else if (variety.id === 'sanke') {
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
    paintOrganicPatch(W * 0.18, H * 0.5, 68, 62, variety.sumi, 0.94);
    paintOrganicPatch(W * 0.58, H * 0.5, 80, 66, variety.sumi, 0.94);
    paintOrganicPatch(W * 0.34, H * 0.48, 72, 58, variety.hi, 0.96);
    paintOrganicPatch(W * 0.72, H * 0.52, 54, 48, variety.hi, 0.96);
  } else {
    const goldSheen = ctx.createLinearGradient(0, H * 0.22, 0, H * 0.78);
    goldSheen.addColorStop(0.0, '#c4891a');
    goldSheen.addColorStop(0.5, '#f4ca56');
    goldSheen.addColorStop(1.0, '#c4891a');
    ctx.fillStyle = goldSheen;
    ctx.fillRect(0, 0, W, H);
  }

  // 24×10 覆瓦状鳞片描边与高光微弧（叠加凹凸贴图令近景鳞纹清晰生动）
  const cols = 24;
  const rows = 10;
  const startX = W * 0.19;
  const spanX = W * 0.8;
  const cellW = spanX / cols;
  const cellH = H / rows;
  ctx.lineWidth = 1.35;
  ctx.strokeStyle = variety.id === 'yamabuki' ? 'rgba(122, 74, 12, 0.30)' : 'rgba(24, 20, 16, 0.19)';
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const sx = startX + c * cellW + (r % 2 === 0 ? 0 : cellW * 0.5);
      const sy = (r + 0.5) * cellH;
      ctx.beginPath();
      ctx.arc(sx, sy, cellH * 0.49, -Math.PI * 0.48, Math.PI * 0.48);
      ctx.stroke();
    }
  }

  const dorsalShade = ctx.createLinearGradient(0, H * 0.34, 0, H * 0.66);
  dorsalShade.addColorStop(0.0, 'rgba(0,0,0,0)');
  dorsalShade.addColorStop(0.5, 'rgba(18, 16, 14, 0.14)');
  dorsalShade.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = dorsalShade;
  ctx.fillRect(0, 0, W, H);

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

/** CPU 端同源计算脊椎 z 处横向位移与斜率（与 GLSL evalKoiSpine 严格一致，供双眼刚体同步） */
function evalKoiSpineCpu(z, phase, amp, curvature, out) {
  const s = clamp(z / 1.06, 0, 1);
  const ampBase = (0.011 + 0.132 * Math.pow(s, 2.05)) * amp;
  const dAmpDs = 0.132 * 2.05 * Math.pow(Math.max(s, 0.001), 1.05) * amp;
  const waveArg = phase - s * 4.75;
  const waveX = Math.sin(waveArg) * ampBase;
  const dWaveDs = Math.cos(waveArg) * -4.75 * ampBase + Math.sin(waveArg) * dAmpDs;

  const pivot = s - 0.26;
  const curveX = 0.5 * curvature * pivot * pivot;
  const dCurveDs = curvature * pivot;

  out.dx = waveX + curveX;
  out.slope = (dWaveDs + dCurveDs) / 1.06;
  return out;
}

/** 注入 GPU 12 节脊椎行波 + 转弯新月曲率弯脊 + 切线法线旋转 + 克制水下背脊微焦散 */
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
            // 鱼背焦散克制在 <=0.14，保住清晰鳞纹与绯红墨斑
            gl_FragColor.rgb += uCausticColor * cFish * uCausticStrength * ${isFin ? '0.06' : '0.12'};
          }
          #include <dithering_fragment>`,
        );
    }
  };

  material.customProgramCacheKey = () =>
    `zen-koi-${isDepth ? 'depth' : isFin ? 'fin' : 'body'}-v2`;
}

export function createKoiSchool(sharedCausticUniforms, maxAnisotropy = 4) {
  const group = new THREE.Group();
  const bodyGeo = buildKoiBodyGeometry();
  const finGeo = buildKoiFinsGeometry();
  const eyeGeo = new THREE.SphereGeometry(0.016, 10, 8);
  const finAlphaTex = createFinAlphaTexture();
  const scaleBumpTex = createKoiScaleBumpTexture(maxAnisotropy);
  const eyeMat = new THREE.MeshStandardMaterial({
    color: '#101214',
    roughness: 0.08,
    metalness: 0.1,
  });

  const disposables = [bodyGeo, finGeo, eyeGeo, finAlphaTex, scaleBumpTex, eyeMat];
  const kois = [];
  const rng = createRng(112026);
  const inwardTmp = { x: 0, y: 0 };
  const spineTmp = { dx: 0, slope: 0 };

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
      bumpMap: scaleBumpTex,
      bumpScale: 0.018,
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
      opacity: 0.62,
      roughness: 0.34,
      metalness: variety.metal * 0.35,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    patchKoiSpineWave(finMat, fishUniforms, sharedCausticUniforms, false, true);

    disposables.push(bodyMat, depthMat, finMat);

    const root = new THREE.Group();
    // 强制 YXZ 欧拉顺序（先偏航 yaw，再绕局部 X 俯仰，最后绕局部 Z 轻滚转），杜绝东西游向俯仰变侧翻
    root.rotation.order = 'YXZ';

    const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
    bodyMesh.customDepthMaterial = depthMat;
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    root.add(bodyMesh);

    const finMesh = new THREE.Mesh(finGeo, finMat);
    finMesh.renderOrder = 4;
    root.add(finMesh);

    // 双眼在 syncVisuals 中按 evalKoiSpine(0.092) 实时同步至吻侧，急转弯脊零穿皮零悬空
    const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
    const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
    root.add(eyeL, eyeR);

    const lengthScale = 0.96 + (i % 4) * 0.075 + (rng() - 0.5) * 0.05;
    root.scale.setScalar(lengthScale);
    group.add(root);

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
      eyeL,
      eyeR,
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
      state: 'CRUISE',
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

  function wrapAngle(a) {
    let r = a;
    while (r > Math.PI) r -= Math.PI * 2;
    while (r < -Math.PI) r += Math.PI * 2;
    return r;
  }

  /** 1/120s 固定子步：Boids 群游 + 敏锐索食冲刺（探测半径 6.4m）+ 受惊潜深 + 双重 SDF 零穿岸 */
  function stepFixed(fixedDt, elapsed, foodItems, onConsumeFood, onSurfaceRipple) {
    for (let i = 0; i < KOI_COUNT; i++) {
      const k = kois[i];
      k.rippleCooldown = Math.max(0, k.rippleCooldown - fixedDt);

      // 扩大寻食半径至 6.4m，投食瞬间锦鲤集群灵动向鱼食聚拢抢食
      let nearestFoodIdx = -1;
      let nearestFoodDist = 6.4;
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

      if (k.state === 'STARTLED_DIVE') {
        k.stateTimer -= fixedDt;
        k.targetSpeed = 1.85;
        if (k.stateTimer <= 0) {
          k.state = 'CURIOUS_REGROUP';
          k.stateTimer = 2.6;
        }
      } else if (nearestFoodIdx >= 0) {
        k.state = 'FEED_SPRINT';
        k.targetSpeed = lerp(1.05, 1.55, clamp(nearestFoodDist / 2.6, 0, 1));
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

      const fwdX = Math.sin(k.yaw);
      const fwdZ = Math.cos(k.yaw);
      let steerX = fwdX * 1.15;
      let steerZ = fwdZ * 1.15;

      if (k.state === 'FEED_SPRINT' && nearestFoodIdx >= 0) {
        const food = foodItems[nearestFoodIdx];
        const dx = food.x - k.x;
        const dz = food.z - k.z;
        const dist = Math.max(0.01, Math.hypot(dx, dz));
        steerX += (dx / dist) * 4.6;
        steerZ += (dz / dist) * 4.6;

        if (dist < 0.25 && Math.abs(k.y - -0.095) < 0.18) {
          if (onConsumeFood) onConsumeFood(nearestFoodIdx, food.x, food.z);
          if (onSurfaceRipple) onSurfaceRipple(food.x, food.z, 0.3, -1.25, 0.55);
          k.rippleCooldown = 0.32;
        }
      } else {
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

        const rHome = Math.hypot(k.x / 4.2, k.z / 3.1);
        const pullCenter = k.state === 'CURIOUS_REGROUP' ? 1.1 : smoothstep(0.62, 1.0, rHome) * 0.85;
        steerX += -k.x * 0.25 * pullCenter - k.z * 0.14 * k.homeOrbitDir;
        steerZ += -k.z * 0.25 * pullCenter + k.x * 0.14 * k.homeOrbitDir;
        const wAng = Math.sin(elapsed * 0.55 + k.wanderSeed) * 0.45;
        steerX += Math.sin(k.yaw + wAng) * 0.3;
        steerZ += Math.cos(k.yaw + wAng) * 0.3;
      }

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

      const desiredYaw = Math.atan2(steerX, steerZ);
      const yawDiff = wrapAngle(desiredYaw - k.yaw);
      const maxTurnRate = k.state === 'STARTLED_DIVE' ? 4.6 : k.state === 'FEED_SPRINT' ? 4.5 : 1.75;
      const turnRate = clamp(yawDiff * (k.state === 'FEED_SPRINT' ? 4.8 : 3.4), -maxTurnRate, maxTurnRate);
      k.yaw = wrapAngle(k.yaw + turnRate * fixedDt);

      const rawCurv = clamp((-turnRate / Math.max(k.speed, 0.35)) * 0.65, -1.05, 1.05);
      k.curvature += (rawCurv - k.curvature) * expDamp(7.5, fixedDt);

      k.speed += (k.targetSpeed - k.speed) * expDamp(k.state === 'STARTLED_DIVE' ? 6.5 : 3.8, fixedDt);
      const localDepth = bedDepth(k.x, k.z);
      const safeTargetY = clamp(k.targetY, -Math.max(0.24, localDepth - 0.16), -0.075);
      const dy = (safeTargetY - k.y) * expDamp(3.0, fixedDt);
      k.y = clamp(k.y + dy, -Math.max(0.24, localDepth - 0.15), -0.075);
      const targetPitch = clamp((dy / Math.max(0.004, k.speed * fixedDt)) * 0.24, -0.32, 0.32);
      k.pitch += (targetPitch - k.pitch) * expDamp(6.0, fixedDt);

      k.x += Math.sin(k.yaw) * k.speed * fixedDt;
      k.z += Math.cos(k.yaw) * k.speed * fixedDt;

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

      const freq = 3.2 + k.speed * 6.2;
      k.phase += freq * fixedDt;
      if (onSurfaceRipple && k.rippleCooldown <= 0 && (k.y > -0.18 || k.state === 'STARTLED_DIVE')) {
        const str = k.state === 'STARTLED_DIVE' ? -0.95 : -0.32;
        onSurfaceRipple(k.x, k.z, 0.22, str, k.state === 'STARTLED_DIVE' ? 0.38 : 0.12);
        k.rippleCooldown = k.state === 'STARTLED_DIVE' ? 0.18 : 0.42;
      }
    }
  }

  /** 将位置、YXZ 欧拉角、GPU 行波参数与双眼切线坐标同步至全部 12 条锦鲤 */
  function syncVisuals() {
    const eyeBaseZ = 0.092;
    const eyeHalfX = 0.058;
    for (let i = 0; i < KOI_COUNT; i++) {
      const k = kois[i];
      const amp = clamp(0.78 + k.speed * 0.52, 0.78, 1.48);
      k.root.position.set(k.x, k.y, k.z);
      // YXZ 轴序：吻朝局部 -Z，上浮(pitch>0)时需绕局部 X 正向抬头(rotX=+pitch)
      k.root.rotation.set(k.pitch, k.yaw + Math.PI, -k.curvature * 0.16);
      k.uniforms.uPhase.value = k.phase;
      k.uniforms.uAmp.value = amp;
      k.uniforms.uCurvature.value = k.curvature;

      // 同步左右双眼至弯脊后的精确吻侧表面
      evalKoiSpineCpu(eyeBaseZ, k.phase, amp, k.curvature, spineTmp);
      const ang = Math.atan(spineTmp.slope);
      const cV = Math.cos(ang);
      const sV = Math.sin(ang);
      k.eyeL.position.set(eyeHalfX * cV + spineTmp.dx, 0.02, eyeBaseZ - eyeHalfX * sV * 0.45);
      k.eyeR.position.set(-eyeHalfX * cV + spineTmp.dx, 0.02, eyeBaseZ + eyeHalfX * sV * 0.45);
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
