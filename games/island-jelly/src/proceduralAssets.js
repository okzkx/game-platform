// L1 离线程序化贴图与真果冻材质工厂：集中生成并管理地面浮影、高光空心气泡、径向柔光晕、旧木纹、船板缝、海盗旗与泥沙柔雾贴图，零外链且统一释放

import * as THREE from 'three';

/** 生成 512×512 圆角方形暖棕柔和地面悬浮阴影贴图 */
function buildFloatingShadowTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  // 多层渐扩暖棕圆角方块柔影，匹配圆角切片剪影与悬浮空气间隙
  const layers = [
    { inset: 74, rad: 46, alpha: 0.085, blur: 36 },
    { inset: 90, rad: 40, alpha: 0.135, blur: 22 },
    { inset: 108, rad: 34, alpha: 0.165, blur: 14 },
    { inset: 126, rad: 30, alpha: 0.145, blur: 8 },
  ];
  for (let i = 0; i < layers.length; i += 1) {
    const l = layers[i];
    const x = l.inset;
    const y = l.inset;
    const w = size - l.inset * 2;
    const h = size - l.inset * 2;
    const r = l.rad;
    ctx.save();
    ctx.filter = `blur(${l.blur}px)`;
    ctx.fillStyle = `rgba(107, 74, 46, ${l.alpha})`;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** 生成 64×64 带高光点的空心柔边水下气泡贴图（告别实心白球） */
function buildBubbleRingTexture() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size * 0.5;
  const cy = size * 0.5;
  const r = size * 0.44;

  ctx.clearRect(0, 0, size, size);

  // 晶莹通透内芯（中心透明度极低，边缘逐渐收亮）
  const inner = ctx.createRadialGradient(cx, cy, r * 0.08, cx, cy, r);
  inner.addColorStop(0.0, 'rgba(220, 250, 255, 0.08)');
  inner.addColorStop(0.68, 'rgba(215, 248, 255, 0.16)');
  inner.addColorStop(0.84, 'rgba(240, 254, 255, 0.84)');
  inner.addColorStop(0.94, 'rgba(255, 255, 255, 0.52)');
  inner.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = inner;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  // 左上角明亮折射高光点 + 右下角微弱反光弧
  const spec = ctx.createRadialGradient(size * 0.33, size * 0.31, 0.5, size * 0.33, size * 0.31, size * 0.13);
  spec.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  spec.addColorStop(0.55, 'rgba(240, 252, 255, 0.72)');
  spec.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = spec;
  ctx.beginPath();
  ctx.arc(size * 0.33, size * 0.31, size * 0.13, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** 生成 128×128 径向柔光晕贴图（供灯塔、栈桥提灯、船舷灯与萤火虫共用） */
function buildSoftGlowTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size * 0.5;
  const grad = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.16, 'rgba(255, 255, 255, 0.86)');
  grad.addColorStop(0.42, 'rgba(255, 255, 255, 0.26)');
  grad.addColorStop(0.75, 'rgba(255, 255, 255, 0.06)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** 生成 512×128 旧木纹与木节 Canvas 贴图（供可解体旧木栈桥与木箱木桶使用） */
function buildWoodGrainTexture() {
  const w = 512;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#9c7852';
  ctx.fillRect(0, 0, w, h);

  // 纵向正弦扰动年轮木纹
  for (let y = 0; y < h; y += 1) {
    const baseShade = Math.sin(y * 0.42) * 8 + Math.sin(y * 1.15 + 1.3) * 5;
    for (let x = 0; x < w; x += 4) {
      const wave = Math.sin(y * 0.34 + Math.sin(x * 0.025) * 3.1) * 14;
      const grain = Math.sin(x * 0.14 + y * 0.08) * 4;
      const delta = baseShade + wave + grain;
      const r = Math.max(70, Math.min(205, Math.round(156 + delta)));
      const g = Math.max(50, Math.min(170, Math.round(120 + delta * 0.82)));
      const b = Math.max(34, Math.min(130, Math.round(82 + delta * 0.65)));
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(x, y, 4, 1);
    }
  }

  // 6 处自然暗褐椭圆木节
  const knots = [
    [76, 36, 16, 6],
    [164, 88, 12, 5],
    [248, 44, 18, 7],
    [332, 92, 14, 5],
    [412, 32, 15, 6],
    [472, 78, 11, 4],
  ];
  for (let i = 0; i < knots.length; i += 1) {
    const [kx, ky, rx, ry] = knots[i];
    const kGrad = ctx.createRadialGradient(kx, ky, 1, kx, ky, rx);
    kGrad.addColorStop(0.0, 'rgba(64, 42, 24, 0.85)');
    kGrad.addColorStop(0.55, 'rgba(92, 64, 38, 0.52)');
    kGrad.addColorStop(1.0, 'rgba(130, 96, 62, 0.0)');
    ctx.save();
    ctx.translate(kx, ky);
    ctx.scale(1, ry / rx);
    ctx.fillStyle = kGrad;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

/** 生成 64×40 手绘黑底骷髅交叉骨海盗旗贴图 */
function buildPirateFlagTexture() {
  const w = 128;
  const h = 80;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#1b1c20';
  ctx.fillRect(0, 0, w, h);

  // 交叉骨
  ctx.strokeStyle = '#ece6d8';
  ctx.lineWidth = 6.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(32, 22);
  ctx.lineTo(96, 58);
  ctx.moveTo(96, 22);
  ctx.lineTo(32, 58);
  ctx.stroke();

  // 骨端双节圆头
  ctx.fillStyle = '#ece6d8';
  const tips = [
    [30, 20], [34, 24], [98, 56], [94, 60],
    [98, 20], [94, 24], [30, 56], [34, 60],
  ];
  for (let i = 0; i < tips.length; i += 1) {
    ctx.beginPath();
    ctx.arc(tips[i][0], tips[i][1], 4.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // 颅骨剪影 + 眼窝
  ctx.beginPath();
  ctx.arc(64, 34, 15, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(55, 42, 18, 10);

  ctx.fillStyle = '#1b1c20';
  ctx.beginPath();
  ctx.arc(58, 34, 4, 0, Math.PI * 2);
  ctx.arc(70, 34, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(62, 40, 4, 4);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** 生成 128×128 多核有机泥沙柔雾贴图（供 8 秒破土泥雾粒子使用） */
function buildSiltCloudTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  const lobes = [
    [64, 64, 52, 0.42],
    [48, 56, 36, 0.34],
    [80, 62, 34, 0.32],
    [62, 78, 36, 0.30],
    [58, 46, 32, 0.28],
  ];
  for (let i = 0; i < lobes.length; i += 1) {
    const [lx, ly, lr, a] = lobes[i];
    const g = ctx.createRadialGradient(lx, ly, 2, lx, ly, lr);
    g.addColorStop(0.0, `rgba(154, 134, 92, ${a})`);
    g.addColorStop(0.55, `rgba(122, 104, 68, ${a * 0.52})`);
    g.addColorStop(1.0, 'rgba(98, 84, 54, 0.0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(lx, ly, lr, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** 创建离线程序化贴图与真果冻物理材质工厂 */
export function createProceduralAssets() {
  const textures = {
    floatingShadow: buildFloatingShadowTexture(),
    bubbleRing: buildBubbleRingTexture(),
    softGlow: buildSoftGlowTexture(),
    woodGrain: buildWoodGrainTexture(),
    pirateFlag: buildPirateFlagTexture(),
    siltCloud: buildSiltCloudTexture(),
  };

  /**
   * 构造统一高通透清漆+柔绒+虹彩+菲涅耳边缘透光的“真·果冻”软糖生物物理材质
   * （禁用高开销 transmission 通道，兼顾晶莹果冻质感与 WebView2 高帧率）。
   */
  function createTrueJellyMaterial(jellySpring, options = {}) {
    const {
      color = '#ffffff',
      vertexColors = false,
      opacity = 0.88,
      roughness = 0.30,
      clearcoat = 1.0,
      clearcoatRoughness = 0.06,
      sheen = 0.42,
      sheenColor = '#fff2e8',
      iridescence = 0.36,
      rimColor = '#fff4ea',
      rimStrength = 0.34,
      emissive = '#000000',
      emissiveIntensity = 0.0,
      side = THREE.FrontSide,
      cacheTag = 'gp-true-jelly-std',
    } = options;

    const mat = new THREE.MeshPhysicalMaterial({
      color,
      vertexColors,
      roughness,
      metalness: 0.0,
      clearcoat,
      clearcoatRoughness,
      sheen,
      sheenRoughness: 0.52,
      sheenColor: new THREE.Color(sheenColor),
      iridescence,
      iridescenceIOR: 1.32,
      iridescenceThicknessRange: [120, 420],
      transparent: opacity < 0.995,
      opacity,
      emissive: new THREE.Color(emissive),
      emissiveIntensity,
      envMapIntensity: 0.95,
      side,
    });

    const rimColVec = new THREE.Color(rimColor);
    jellySpring.injectMaterial(mat, {
      cacheTag,
      extraCompile: (shader) => {
        shader.uniforms.uJellyRimColor = { value: rimColVec };
        shader.uniforms.uJellyRimStrength = { value: rimStrength };
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <common>',
          `#include <common>
          uniform vec3 uJellyRimColor;
          uniform float uJellyRimStrength;
          `,
        );
        // 菲涅耳边缘柔和次表面透光，让软体生物呈现通透软糖发光边缘
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          {
            float gpNdotV = clamp(abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.0, 1.0);
            float gpRim = pow(1.0 - gpNdotV, 2.55) * uJellyRimStrength;
            totalEmissiveRadiance += uJellyRimColor * gpRim;
          }
          `,
        );
      },
    });

    return mat;
  }

  function dispose() {
    for (const tex of Object.values(textures)) {
      tex?.dispose?.();
    }
  }

  return {
    textures,
    createTrueJellyMaterial,
    dispose,
  };
}
