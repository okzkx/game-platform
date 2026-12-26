/**
 * L2 宫崎骏地中海无尽海岸世界、防泛白低角动态海浪着色器与全定长事件实体池
 * 职责边界：全部海岸循环使用 InstancedMesh 与 posMod(z0 + worldDist, 120) 零 GC 复用；
 * 严格保留左侧 >=65% 开阔海天留白与右侧 x∈[+2.0, +5.5] 正侧评测无遮挡走廊；海面菲涅耳封顶 <=0.52。
 */
import * as THREE from 'three';
import { BIKE_DIMS, clamp, configureAdditiveAlphaSafe, posMod } from './mathKinematics.js';

const LOOP_SPAN = 120;
const LOOP_FAR = 94;

/** 排序比较函数（模块级复用，杜绝每帧闭包分配） */
function cmpAbsZ(a, b) {
  return Math.abs(a) - Math.abs(b);
}

/** 离屏 Canvas 生成暖橡木木纹贴图（木板拼接、木纹丝与沉头钉） */
function createOakPlankTexture(maxAniso) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#c89a68';
  ctx.fillRect(0, 0, 512, 512);

  // 8 块横排暖橡木板带微妙色差与木纹
  const planks = 8;
  const ph = 512 / planks;
  const tones = ['#c99c6b', '#bf905e', '#cf9f6e', '#c49562', '#cca070', '#bc8c5b', '#c89966', '#c29260'];
  for (let i = 0; i < planks; i++) {
    const y0 = i * ph;
    ctx.fillStyle = tones[i];
    ctx.fillRect(0, y0, 512, ph);

    // 柔和木纹纤维
    ctx.strokeStyle = 'rgba(110, 72, 36, 0.14)';
    ctx.lineWidth = 1.6;
    for (let g = 0; g < 7; g++) {
      ctx.beginPath();
      const gy = y0 + 6 + g * 8;
      ctx.moveTo(0, gy);
      ctx.bezierCurveTo(170, gy + Math.sin(i + g) * 3, 340, gy - Math.cos(i + g) * 3, 512, gy);
      ctx.stroke();
    }

    // 板缝暗槽与高光倒角
    ctx.fillStyle = 'rgba(72, 46, 22, 0.42)';
    ctx.fillRect(0, y0, 512, 3);
    ctx.fillStyle = 'rgba(255, 232, 198, 0.22)';
    ctx.fillRect(0, y0 + 3, 512, 1.5);

    // 两侧铆钉小圆点
    ctx.fillStyle = 'rgba(78, 52, 28, 0.55)';
    for (const nx of [46, 256, 466]) {
      ctx.beginPath();
      ctx.arc(nx, y0 + ph * 0.5, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 24);
  tex.anisotropy = Math.min(8, maxAniso || 4);
  return tex;
}

/** 离屏 Canvas 生成 6 色拼接复古沙滩球贴图 */
function createBeachBallTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  const cols = ['#e84a3c', '#faf5e6', '#2da89a', '#faf5e6', '#f2b632', '#faf5e6'];
  const w = 256 / cols.length;
  for (let i = 0; i < cols.length; i++) {
    ctx.fillStyle = cols[i];
    ctx.fillRect(i * w, 0, w + 1, 128);
  }
  ctx.fillStyle = '#faf5e6';
  ctx.fillRect(0, 0, 256, 14);
  ctx.fillRect(0, 114, 256, 14);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 离屏 Canvas 生成地中海灰泥小屋立面贴图（拱门、湖蓝木百叶窗与暖光窗格） */
function createCottageFacadeTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#f8f2e4';
  ctx.fillRect(0, 0, 256, 256);

  // 细腻温暖墙面抹灰颗粒
  ctx.fillStyle = 'rgba(180, 145, 100, 0.08)';
  for (let i = 0; i < 180; i++) {
    ctx.fillRect((i * 53) % 256, (i * 97) % 256, 5, 3);
  }

  // 底部暖石墙裙
  ctx.fillStyle = '#dfd0b4';
  ctx.fillRect(0, 212, 256, 44);

  // 二层双扇湖水蓝百叶窗 + 暖黄窗格
  for (const wx of [44, 152]) {
    ctx.fillStyle = '#2da89a';
    ctx.fillRect(wx - 14, 46, 14, 62);
    ctx.fillRect(wx + 48, 46, 14, 62);
    ctx.fillStyle = '#5c4b3a';
    ctx.fillRect(wx, 46, 48, 62);
    ctx.fillStyle = '#ffe29c';
    ctx.fillRect(wx + 5, 51, 17, 24);
    ctx.fillRect(wx + 26, 51, 17, 24);
    ctx.fillRect(wx + 5, 79, 17, 24);
    ctx.fillRect(wx + 26, 79, 17, 24);
  }

  // 一层拱形木门与小圆窗
  ctx.fillStyle = '#8b5a34';
  ctx.beginPath();
  ctx.arc(128, 176, 28, Math.PI, 0);
  ctx.lineTo(156, 248);
  ctx.lineTo(100, 248);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 构造 7 片弯曲下垂的宫崎骏风棕榈树冠单几何（供 InstancedMesh 零额外 DrawCall 渲染） */
function createPalmCrownGeometry() {
  const pos = [];
  const norm = [];
  const idx = [];
  let vOffset = 0;
  const blades = 7;

  for (let b = 0; b < blades; b++) {
    const yaw = (b / blades) * Math.PI * 2 + (b % 2) * 0.14;
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const segs = 6;
    const len = 2.15 + (b % 2) * 0.25;

    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const r = t * len;
      const y = Math.sin(t * Math.PI * 0.68) * 0.55 - t * t * 0.72;
      const halfW = Math.sin(t * Math.PI) * 0.32 + (1 - t) * 0.08;

      // 左缘、中脊、右缘 3 顶点，形成轻盈下垂弯折叶面
      const lx = r * cy - halfW * sy;
      const lz = r * sy + halfW * cy;
      const mx = r * cy;
      const mz = r * sy;
      const rx = r * cy + halfW * sy;
      const rz = r * sy - halfW * cy;

      pos.push(lx, y - 0.05, lz, mx, y + 0.04, mz, rx, y - 0.05, rz);
      norm.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
    }

    for (let s = 0; s < segs; s++) {
      const a = vOffset + s * 3;
      const c = a + 3;
      idx.push(a, c, a + 1, a + 1, c, c + 1);
      idx.push(a + 1, c + 1, a + 2, a + 2, c + 1, c + 2);
    }
    vOffset += (segs + 1) * 3;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** 离屏 Canvas 生成地中海暖石板步行道贴图 */
function createPromenadeTileTexture(maxAniso) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#d9c6a3';
  ctx.fillRect(0, 0, 256, 256);
  const cols = 4;
  const rows = 4;
  const cw = 256 / cols;
  const rh = 256 / rows;
  const shades = ['#d8c4a0', '#cfb994', '#dcc9a6', '#d3be98'];
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (cw * 0.5);
    for (let k = -1; k <= cols; k++) {
      ctx.fillStyle = shades[(r * 3 + k + 4) % shades.length];
      ctx.fillRect(k * cw + off + 2, r * rh + 2, cw - 4, rh - 4);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 42);
  tex.anisotropy = Math.min(8, maxAniso || 4);
  return tex;
}

/** 离屏 Canvas 生成柔和光晕精灵贴图（供星河夜骑路灯球晕与金星礼花使用） */
function createSoftGlowTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,245,215,0.55)');
  g.addColorStop(1, 'rgba(255,245,215,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 离屏 Canvas 生成 RGB 三次方平滑衰减至纯黑的地面暖光斑贴图（适配 OneFactor 保 Alpha 混合，零硬边） */
function createSoftPoolTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, 128, 128);
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 62);
  g.addColorStop(0.0, 'rgb(195, 162, 118)');
  g.addColorStop(0.24, 'rgb(112, 88, 60)');
  g.addColorStop(0.50, 'rgb(36, 26, 16)');
  g.addColorStop(0.76, 'rgb(8, 5, 2)');
  g.addColorStop(1.0, 'rgb(0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 构造动态低角防泛白地中海海浪着色器材质（菲涅耳严格封顶 <= 0.52，高光绝不过曝） */
function createOceanMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uWorldDist: { value: 0 },
      uShallow: { value: new THREE.Color(0x3baea8) },
      uMid: { value: new THREE.Color(0x1e6f8c) },
      uDeep: { value: new THREE.Color(0x134a6e) },
      uSkyHor: { value: new THREE.Color(0xfce3b6) },
      uSunDir: { value: new THREE.Vector3(-0.7, 0.25, -0.5).normalize() },
      uSunSpec: { value: new THREE.Color(0xffd288) },
      uSpecStr: { value: 0.78 },
      uFogColor: { value: new THREE.Color(0xf6cfa0) },
      uFogNear: { value: 48 },
      uFogFar: { value: 175 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uWorldDist;
      varying vec3 vWorldPos;
      varying float vWaveH;
      varying float vShoreDist;

      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float zScroll = wp.z - uWorldDist;
        float shore = max(0.0, -wp.x - 2.0);
        float amp = smoothstep(0.0, 3.2, shore);
        // 2x 立体海浪波峰振幅，保证低角电影机位能清晰读出起伏波浪
        float w1 = sin(wp.x * 0.38 + zScroll * 0.30 + uTime * 1.75) * 0.26;
        float w2 = cos(wp.x * 0.68 - zScroll * 0.48 + uTime * 2.25) * 0.15;
        float w3 = sin((wp.x + zScroll) * 0.20 + uTime * 1.15) * 0.18;
        float h = (w1 + w2 + w3) * amp;
        wp.y += h;
        vWorldPos = wp.xyz;
        vWaveH = h;
        vShoreDist = shore;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uWorldDist;
      uniform vec3 uShallow;
      uniform vec3 uMid;
      uniform vec3 uDeep;
      uniform vec3 uSkyHor;
      uniform vec3 uSunDir;
      uniform vec3 uSunSpec;
      uniform float uSpecStr;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;
      varying vec3 vWorldPos;
      varying float vWaveH;
      varying float vShoreDist;

      void main() {
        vec3 V = normalize(cameraPosition - vWorldPos);
        float zScroll = vWorldPos.z - uWorldDist;

        // 掠射角法线衰减，杜绝远景/低角变成塑料反光板
        float grazing = smoothstep(0.06, 0.48, max(V.y, 0.0));
        float nx = (cos(vWorldPos.x * 0.72 + zScroll * 0.56 + uTime * 2.2) * 0.15 +
                    sin(vWorldPos.x * 1.65 - zScroll * 1.05 + uTime * 3.1) * 0.08) * grazing;
        float nz = (sin(vWorldPos.x * 0.52 - zScroll * 0.85 + uTime * 1.9) * 0.15 +
                    cos(vWorldPos.x * 1.35 + zScroll * 1.25 + uTime * 2.7) * 0.08) * grazing;
        vec3 N = normalize(vec3(nx, 1.0, nz));

        // 浅滩碧绿 → 中海蔚蓝 → 远海深蓝三段层次（落日暖海 / 暮色紫海 / 夜骑深蓝随时段同步）
        float tMid = smoothstep(1.8, 20.0, vShoreDist);
        float tDeep = smoothstep(16.0, 72.0, vShoreDist);
        vec3 waterCol = mix(uShallow, uMid, tMid);
        waterCol = mix(waterCol, uDeep, tDeep);

        // 菲涅耳严格封顶 <= 0.52，星夜压低环境天光叠加使深蓝海面明度严格低于夜空与主角
        float skyLum = dot(uSkyHor, vec3(0.333));
        float dayMask = smoothstep(0.05, 0.36, skyLum);
        float ndotv = clamp(dot(N, V), 0.0, 1.0);
        float fresnel = min(0.04 + 0.96 * pow(1.0 - ndotv, 4.4), 0.52);
        vec3 col = mix(waterCol, uSkyHor * mix(0.18, 0.36, dayMask), fresnel * mix(0.24, 0.42, dayMask));

        // 日间采用反射向量落日金带，星河夜骑严格以弯月水平方位角为中心收窄成 8–10% 屏宽的克制竖向碎光柱
        vec3 L = normalize(uSunDir);
        vec3 R = reflect(-V, N);
        float daySpec = pow(max(dot(R, L), 0.0), 56.0) * uSpecStr * 0.85
                      + pow(max(dot(R, L), 0.0), 22.0) * uSpecStr * 0.05;

        vec2 rayHor = normalize(vWorldPos.xz - cameraPosition.xz);
        vec2 moonHor = normalize(uSunDir.xz);
        float moonAzimuth = max(dot(rayHor, moonHor), 0.0);
        // 窄光柱严格正对弯月 x 中心（两侧快速衰减至零，宽度约占画幅 8–10%），远处地平线密、近岸稀疏碎片闪烁且亮度克制不抢焦
        float moonColCore = pow(moonAzimuth, 560.0) * smoothstep(0.9960, 0.9992, moonAzimuth);
        float horizonDist = length(vWorldPos.xz - cameraPosition.xz);
        float distDensity = smoothstep(14.0, 92.0, horizonDist);
        float rippleA = sin(zScroll * 3.6 + vWorldPos.x * 1.4 + uTime * 2.5) * 0.5 + 0.5;
        float rippleB = cos(zScroll * 6.8 - vWorldPos.x * 2.6 - uTime * 3.1) * 0.5 + 0.5;
        float sparkThresh = mix(0.66, 0.28, distDensity);
        float waveSpark = smoothstep(sparkThresh, sparkThresh + 0.26, rippleA * 0.65 + rippleB * 0.35 + nx * 1.8);
        float nightSpec = moonColCore * waveSpark * uSpecStr * (0.48 + 0.42 * distDensity);

        float specTotal = mix(nightSpec, daySpec, dayMask);
        col += uSunSpec * min(specTotal, mix(0.36, 0.54, dayMask));

        // 浪峰柔美白沫与近岸温润浪花（星河夜骑零灰白提亮，仅呈静谧深蓝月痕）
        float crestFoam = smoothstep(0.26, 0.44, vWaveH) * smoothstep(2.0, 6.0, vShoreDist) * mix(0.14, 0.30, dayMask);
        float shoreWave = sin(zScroll * 0.44 + uTime * 2.4) * 0.45 + 0.55;
        float shoreFoam = smoothstep(1.8, 0.22, vShoreDist) * smoothstep(0.45, 0.88, shoreWave) * mix(0.12, 0.26, dayMask);
        vec3 foamCol = mix(uSkyHor * 0.22, vec3(0.76, 0.72, 0.66), dayMask);
        col = mix(col, foamCol, clamp(crestFoam + shoreFoam, 0.0, mix(0.16, 0.34, dayMask)));

        // 距离空气透视雾融回海岸地平线（夜景克制雾亮防发灰如雪原）
        float camDist = length(cameraPosition - vWorldPos);
        float fogT = smoothstep(uFogNear, uFogFar, camDist);
        col = mix(col, uFogColor, fogT * mix(0.18, 0.28, dayMask));

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/** 构造修长优雅跃空小鱼网格（黄金锦鲤/银鱼，带叉形尾鳍与胸鳍，杜绝圆球观感） */
function createFishMesh(isGold) {
  const g = new THREE.Group();
  const bodyMat = isGold
    ? new THREE.MeshPhysicalMaterial({
        color: 0xffb92e,
        emissive: new THREE.Color(0xd96b12),
        emissiveIntensity: 0.28,
        roughness: 0.22,
        metalness: 0.62,
        clearcoat: 0.95,
      })
    : new THREE.MeshPhysicalMaterial({
        color: 0xdcebf7,
        emissive: new THREE.Color(0x5a9ec8),
        emissiveIntensity: 0.16,
        roughness: 0.18,
        metalness: 0.72,
        clearcoat: 0.95,
      });
  const finMat = new THREE.MeshStandardMaterial({
    color: isGold ? 0xe64d1c : 0x7cb6de,
    roughness: 0.35,
    side: THREE.DoubleSide,
  });

  // 修长流线鱼身（长:高:宽 约 2.25 : 0.48 : 0.36）
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), bodyMat);
  body.scale.set(0.36, 0.50, 2.20);
  body.castShadow = true;
  g.add(body);

  // 锦鲤脊背朱红斑纹
  if (isGold) {
    const patch = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), finMat);
    patch.scale.set(0.45, 0.45, 1.25);
    patch.position.set(0, 0.04, -0.04);
    g.add(patch);
  }

  // 柔美弧形飘逸薄片背鳍（贝塞尔弧面，取代生硬圆锥）
  const dorsalShape = new THREE.Shape();
  dorsalShape.moveTo(-0.08, 0);
  dorsalShape.quadraticCurveTo(-0.02, 0.095, 0.09, 0.06);
  dorsalShape.quadraticCurveTo(0.05, 0.02, 0.09, 0);
  dorsalShape.closePath();
  const dorsalGeo = new THREE.ShapeGeometry(dorsalShape, 8);
  dorsalGeo.rotateY(Math.PI / 2);
  const dorsal = new THREE.Mesh(dorsalGeo, finMat);
  dorsal.position.set(0, 0.052, 0.01);
  g.add(dorsal);

  // 优雅扇形薄片左右胸鳍
  const pecShape = new THREE.Shape();
  pecShape.moveTo(0, 0);
  pecShape.quadraticCurveTo(0.06, 0.03, 0.11, -0.02);
  pecShape.quadraticCurveTo(0.05, -0.045, 0, -0.015);
  pecShape.closePath();
  const pecGeo = new THREE.ShapeGeometry(pecShape, 8);
  for (const sx of [-1, 1]) {
    const pec = new THREE.Mesh(pecGeo, finMat);
    pec.position.set(sx * 0.042, -0.015, -0.04);
    pec.rotation.set(0.35, sx > 0 ? 0.55 : Math.PI - 0.55, sx * 0.22);
    g.add(pec);
  }

  // 弧形燕尾软飘带尾鳍（单一柔美弯月软鳍，杜绝火箭尖锥观感）
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0, 0.22);
  const tailShape = new THREE.Shape();
  tailShape.moveTo(0, 0.016);
  tailShape.quadraticCurveTo(0.09, 0.095, 0.17, 0.105);
  tailShape.quadraticCurveTo(0.115, 0.035, 0.09, 0.0);
  tailShape.quadraticCurveTo(0.115, -0.035, 0.17, -0.105);
  tailShape.quadraticCurveTo(0.09, -0.095, 0, -0.016);
  tailShape.closePath();
  const tailGeo = new THREE.ShapeGeometry(tailShape, 10);
  tailGeo.rotateY(-Math.PI / 2);
  const tailFin = new THREE.Mesh(tailGeo, finMat);
  tailPivot.add(tailFin);
  g.add(tailPivot);

  const eyeGeo = new THREE.SphereGeometry(0.017, 8, 8);
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x141820 });
  for (const sx of [-0.038, 0.038]) {
    const e = new THREE.Mesh(eyeGeo, eyeMat);
    e.position.set(sx, 0.016, -0.17);
    g.add(e);
  }
  return { group: g, tailPivot };
}

/** 构造停歇或振翅惊飞的海鸥网格（亮白羽体 + 深炭灰翼尖提高海上辨识度） */
function createSeagullMesh(isCop = false) {
  const g = new THREE.Group();
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62 });
  const tipMat = new THREE.MeshStandardMaterial({ color: 0x2c3340, roughness: 0.72 });
  const beakMat = new THREE.MeshStandardMaterial({ color: 0xf2a438, roughness: 0.42 });

  const body = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 10), whiteMat);
  body.scale.set(0.72, 0.78, 1.42);
  body.castShadow = true;
  g.add(body);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 10), whiteMat);
  head.position.set(0, 0.11, -0.13);
  g.add(head);

  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.11, 8), beakMat);
  beak.rotation.x = -Math.PI / 2;
  beak.position.set(0, 0.10, -0.23);
  g.add(beak);

  const wingGeo = new THREE.BoxGeometry(0.22, 0.024, 0.13);
  wingGeo.translate(-0.11, 0, 0);
  const wingL = new THREE.Mesh(wingGeo, whiteMat);
  wingL.position.set(-0.07, 0.04, 0);
  const tipL = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.022, 0.11), tipMat);
  tipL.position.set(-0.24, 0, 0);
  wingL.add(tipL);
  g.add(wingL);

  const wingGeoR = new THREE.BoxGeometry(0.22, 0.024, 0.13);
  wingGeoR.translate(0.11, 0, 0);
  const wingR = new THREE.Mesh(wingGeoR, whiteMat);
  wingR.position.set(0.07, 0.04, 0);
  const tipR = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.022, 0.11), tipMat);
  tipR.position.set(0.24, 0, 0);
  wingR.add(tipR);
  g.add(wingR);

  let flagPivot = null;
  if (isCop) {
    // 海鸥交警藏青警帽、口哨与可挥舞小红旗
    const capMat = new THREE.MeshStandardMaterial({ color: 0x1d3560, roughness: 0.55 });
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.068, 0.055, 12), capMat);
    cap.position.set(0, 0.19, -0.13);
    g.add(cap);
    const brim = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.012, 0.08), capMat);
    brim.position.set(0, 0.165, -0.18);
    g.add(brim);

    flagPivot = new THREE.Group();
    flagPivot.position.set(0.16, 0.06, -0.05);
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.010, 0.42, 8), new THREE.MeshStandardMaterial({ color: 0xd9c298 }));
    stick.position.y = 0.20;
    flagPivot.add(stick);
    const flag = new THREE.Mesh(
      new THREE.PlaneGeometry(0.24, 0.16),
      new THREE.MeshStandardMaterial({ color: 0xe53935, side: THREE.DoubleSide, roughness: 0.65 }),
    );
    flag.position.set(0.12, 0.33, 0);
    flagPivot.add(flag);
    flagPivot.visible = false;
    g.add(flagPivot);
  }

  return { group: g, wingL, wingR, flagPivot };
}

/** 构造轮廓清晰可辨的过街小螃蟹（眼柄+6 细腿+双钳）与小海龟（花纹龟甲+4 鳍足+伸颈小头） */
function createCrosserCritter(isTurtle) {
  const g = new THREE.Group();
  const eyeWhiteMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const pupilMat = new THREE.MeshBasicMaterial({ color: 0x161a22 });
  if (isTurtle) {
    const shellMat = new THREE.MeshStandardMaterial({ color: 0x2f7d4c, roughness: 0.62 });
    const rimMat = new THREE.MeshStandardMaterial({ color: 0xa4c97d, roughness: 0.72 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0x62ab74, roughness: 0.7 });
    const shell = new THREE.Mesh(
      new THREE.SphereGeometry(0.145, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
      shellMat,
    );
    shell.scale.set(1.02, 0.72, 1.25);
    shell.position.y = 0.055;
    shell.castShadow = true;
    g.add(shell);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.022, 8, 18), rimMat);
    rim.rotation.x = Math.PI / 2;
    rim.scale.set(1.0, 1.22, 1.0);
    rim.position.y = 0.062;
    g.add(rim);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.038, 0.10, 8), skinMat);
    neck.rotation.x = Math.PI * 0.36;
    neck.position.set(0, 0.085, -0.17);
    g.add(neck);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.058, 12, 10), skinMat);
    head.position.set(0, 0.115, -0.23);
    g.add(head);
    for (const sx of [-0.032, 0.032]) {
      const ew = new THREE.Mesh(new THREE.SphereGeometry(0.015, 8, 8), eyeWhiteMat);
      ew.position.set(sx, 0.13, -0.265);
      const ep = new THREE.Mesh(new THREE.SphereGeometry(0.008, 6, 6), pupilMat);
      ep.position.set(sx, 0.132, -0.276);
      g.add(ew, ep);
    }
    // 四只展开鳍足与小短尾
    const flipGeo = new THREE.SphereGeometry(0.05, 8, 6);
    flipGeo.scale(1.5, 0.35, 0.85);
    for (const [fx, fz, ry] of [[-0.14, -0.10, 0.45], [0.14, -0.10, -0.45], [-0.12, 0.12, -0.4], [0.12, 0.12, 0.4]]) {
      const fl = new THREE.Mesh(flipGeo, skinMat);
      fl.position.set(fx, 0.038, fz);
      fl.rotation.y = ry;
      g.add(fl);
    }
  } else {
    const crabMat = new THREE.MeshStandardMaterial({ color: 0xe2533c, roughness: 0.48 });
    const legMat = new THREE.MeshStandardMaterial({ color: 0xc23e28, roughness: 0.56 });
    const shell = new THREE.Mesh(new THREE.SphereGeometry(0.125, 14, 10), crabMat);
    shell.scale.set(1.28, 0.56, 0.90);
    shell.position.y = 0.082;
    shell.castShadow = true;
    g.add(shell);
    // 两侧立起可爱眼柄与黑亮圆眼
    for (const sx of [-0.052, 0.052]) {
      const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.011, 0.068, 6), crabMat);
      stalk.position.set(sx, 0.155, -0.055);
      const ew = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), eyeWhiteMat);
      ew.position.set(sx, 0.192, -0.055);
      const ep = new THREE.Mesh(new THREE.SphereGeometry(0.011, 6, 6), pupilMat);
      ep.position.set(sx, 0.194, -0.072);
      g.add(stalk, ew, ep);
    }
    // 高举双螯钳
    for (const sx of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.11, 6), legMat);
      arm.position.set(sx * 0.13, 0.11, -0.09);
      arm.rotation.set(0.55, 0, sx * -0.45);
      const claw = new THREE.Mesh(new THREE.SphereGeometry(0.050, 10, 8), crabMat);
      claw.scale.set(1.1, 0.78, 1.25);
      claw.position.set(sx * 0.165, 0.145, -0.135);
      g.add(arm, claw);
    }
    // 6 条外张折弯蟹腿，轮廓立刻清晰可辨
    const legGeo = new THREE.CylinderGeometry(0.010, 0.008, 0.14, 6);
    for (const sx of [-1, 1]) {
      for (let k = -1; k <= 1; k++) {
        const leg = new THREE.Mesh(legGeo, legMat);
        leg.position.set(sx * 0.175, 0.055, k * 0.052);
        leg.rotation.set(k * 0.16, 0, sx * 0.95);
        g.add(leg);
      }
    }
  }
  return g;
}

/** 创建完整无尽地中海海岸场景与动态事件渲染层 */
export function createCoastWorld(maxAniso) {
  const group = new THREE.Group();
  group.name = 'coast_world';

  const oakTex = createOakPlankTexture(maxAniso);
  const ballTex = createBeachBallTexture();
  const cottageTex = createCottageFacadeTexture();
  const promTex = createPromenadeTileTexture(maxAniso);
  const glowTex = createSoftGlowTexture();
  const poolTex = createSoftPoolTexture();

  // 1. 左侧无尽地中海动态海浪平面（x ∈ [-185, -1.95], y = -1.15，菲涅耳 <=0.52）
  const oceanGeo = new THREE.PlaneGeometry(184, 240, 64, 72);
  oceanGeo.rotateX(-Math.PI / 2);
  const oceanMat = createOceanMaterial();
  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.position.set(-93.95, BIKE_DIMS.SEA_Y, -35);
  group.add(oceanMesh);

  // 2. 暖橡木栈道主路面（顶面精确为 y = 0.000，UV 随 worldDist 精确无滑滚移）
  const deckGeo = new THREE.BoxGeometry(4.06, 0.18, 180);
  const deckMat = new THREE.MeshStandardMaterial({
    map: oakTex,
    roughness: 0.78,
    metalness: 0.0,
  });
  const deckMesh = new THREE.Mesh(deckGeo, deckMat);
  deckMesh.position.set(0, -0.09, -35);
  deckMesh.receiveShadow = true;
  group.add(deckMesh);

  // 右侧浅金石板海滨步行长廊（带石砖纹理，夜间自动压暗防过亮，保持 x∈[+2.0,+5.5] 低平无遮挡走廊）
  const promGeo = new THREE.BoxGeometry(16, 0.24, 180);
  const promMat = new THREE.MeshStandardMaterial({ map: promTex, color: 0xe8d9bc, roughness: 0.90 });
  const promMesh = new THREE.Mesh(promGeo, promMat);
  promMesh.position.set(10.03, -0.14, -35);
  promMesh.receiveShadow = true;
  group.add(promMesh);

  // 栈道边缘深木护边条与右侧白石路缘
  const edgeMat = new THREE.MeshStandardMaterial({ color: 0x8f663e, roughness: 0.86 });
  const leftEdge = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.22, 180), edgeMat);
  leftEdge.position.set(-2.04, -0.06, -35);
  group.add(leftEdge);

  const curbMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 0.12, 180),
    new THREE.MeshStandardMaterial({ color: 0xf4ead4, roughness: 0.82 }),
  );
  curbMesh.position.set(2.08, 0.01, -35);
  curbMesh.receiveShadow = true;
  group.add(curbMesh);

  // 3. InstancedMesh 海侧栈道木桩与水下支撑桩（周期 4m，共 30 组）
  const postCount = 30;
  const postGeo = new THREE.CylinderGeometry(0.068, 0.078, 1.04, 10);
  const postMat = new THREE.MeshStandardMaterial({ color: 0x9c6e44, roughness: 0.86 });
  const postInst = new THREE.InstancedMesh(postGeo, postMat, postCount);
  postInst.castShadow = true;
  postInst.receiveShadow = true;
  group.add(postInst);

  const ropeRail = new THREE.Mesh(
    new THREE.CylinderGeometry(0.026, 0.026, 180, 8),
    new THREE.MeshStandardMaterial({ color: 0xd9c298, roughness: 0.88 }),
  );
  ropeRail.rotation.x = Math.PI / 2;
  ropeRail.position.set(-2.02, 0.82, -35);
  group.add(ropeRail);

  const pilingGeo = new THREE.CylinderGeometry(0.11, 0.13, 1.65, 10);
  const pilingMat = new THREE.MeshStandardMaterial({ color: 0x6f4d30, roughness: 0.92 });
  const pilingInst = new THREE.InstancedMesh(pilingGeo, pilingMat, postCount);
  group.add(pilingInst);

  // 4. InstancedMesh 海岸复古暖路灯（设于 x = +5.65，避开正侧评测走廊；白昼自发光为 0，暮色/夜骑亮起）
  const lampCount = 8;
  const lampSpacing = LOOP_SPAN / lampCount;
  const lampPoleGeo = new THREE.CylinderGeometry(0.055, 0.082, 4.1, 10);
  const lampPoleMat = new THREE.MeshStandardMaterial({ color: 0x2a3b42, roughness: 0.48, metalness: 0.55 });
  const lampPoleInst = new THREE.InstancedMesh(lampPoleGeo, lampPoleMat, lampCount);
  lampPoleInst.castShadow = true;
  group.add(lampPoleInst);

  const lampGlobeGeo = new THREE.SphereGeometry(0.24, 14, 12);
  const lampGlobeMat = new THREE.MeshStandardMaterial({
    color: 0xfff5dc,
    emissive: new THREE.Color(0xffc970),
    emissiveIntensity: 0.0,
    roughness: 0.22,
  });
  const lampGlobeInst = new THREE.InstancedMesh(lampGlobeGeo, lampGlobeMat, lampCount);
  group.add(lampGlobeInst);

  const lampHaloGeo = new THREE.PlaneGeometry(1.15, 1.15);
  const lampHaloMat = configureAdditiveAlphaSafe(
    new THREE.MeshBasicMaterial({
      map: glowTex,
      color: new THREE.Color(0xffc870).multiplyScalar(1.05),
      opacity: 0.0,
      side: THREE.DoubleSide,
    }),
  );
  const lampHaloInst = new THREE.InstancedMesh(lampHaloGeo, lampHaloMat, lampCount);
  lampHaloInst.visible = false;
  group.add(lampHaloInst);

  // 路灯下方地面大范围低饱和柔和径向衰减暖光斑（RGB 平滑归零彻底消除硬圆片感）
  const lampPoolGeo = new THREE.PlaneGeometry(9.2, 9.2);
  lampPoolGeo.rotateX(-Math.PI / 2);
  const lampPoolMat = configureAdditiveAlphaSafe(
    new THREE.MeshBasicMaterial({
      map: poolTex,
      color: new THREE.Color(0xd8ba8c),
      opacity: 0.0,
      side: THREE.DoubleSide,
    }),
  );
  const lampPoolInst = new THREE.InstancedMesh(lampPoolGeo, lampPoolMat, lampCount);
  lampPoolInst.visible = false;
  group.add(lampPoolInst);

  // 右侧步行道点缀木长椅与陶土花箱（位于 x=+5.95，绝不侵入正侧评测走廊）
  const benchCount = 8;
  const benchGeo = new THREE.BoxGeometry(0.68, 0.44, 1.85);
  const benchMat = new THREE.MeshStandardMaterial({ color: 0x8f5f38, roughness: 0.85 });
  const benchInst = new THREE.InstancedMesh(benchGeo, benchMat, benchCount);
  benchInst.castShadow = true;
  group.add(benchInst);

  const planterGeo = new THREE.CylinderGeometry(0.36, 0.28, 0.48, 10);
  const planterMat = new THREE.MeshStandardMaterial({ color: 0xc26142, roughness: 0.82 });
  const planterInst = new THREE.InstancedMesh(planterGeo, planterMat, benchCount);
  planterInst.castShadow = true;
  group.add(planterInst);

  const bushGeo = new THREE.SphereGeometry(0.42, 10, 8);
  const bushMat = new THREE.MeshStandardMaterial({ color: 0x4b8f54, roughness: 0.78 });
  const bushInst = new THREE.InstancedMesh(bushGeo, bushMat, benchCount);
  group.add(bushInst);

  // 5. InstancedMesh 地中海暖色调灰泥海岸小屋（明度压低约 12%，令纯白鹈鹕在墙前轮廓分明）
  const houseCount = 10;
  const houseGeo = new THREE.BoxGeometry(3.8, 3.6, 5.4);
  const houseMat = new THREE.MeshStandardMaterial({ map: cottageTex, color: 0xffffff, roughness: 0.88 });
  const houseInst = new THREE.InstancedMesh(houseGeo, houseMat, houseCount);
  houseInst.castShadow = true;
  houseInst.receiveShadow = true;
  const housePalette = [0xdfc9a6, 0xdcb892, 0xd2c4aa, 0xdaaf88, 0xc4d3cc];
  const tmpCol = new THREE.Color();
  for (let i = 0; i < houseCount; i++) {
    houseInst.setColorAt(i, tmpCol.setHex(housePalette[i % housePalette.length]));
  }
  houseInst.instanceColor.needsUpdate = true;
  group.add(houseInst);

  const roofGeo = new THREE.ConeGeometry(3.5, 1.75, 4);
  roofGeo.rotateY(Math.PI / 4);
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xc95d3e, roughness: 0.82 });
  const roofInst = new THREE.InstancedMesh(roofGeo, roofMat, houseCount);
  roofInst.castShadow = true;
  group.add(roofInst);

  // 红白遮阳棚
  const awningGeo = new THREE.BoxGeometry(1.4, 0.14, 3.6);
  const awningMat = new THREE.MeshStandardMaterial({ color: 0xd9483b, roughness: 0.72 });
  const awningInst = new THREE.InstancedMesh(awningGeo, awningMat, houseCount);
  group.add(awningInst);

  // 海岸弯曲棕榈树干 + 7 片优雅下垂羽叶树冠（InstancedMesh）
  const palmCount = 12;
  const trunkGeo = new THREE.CylinderGeometry(0.10, 0.18, 5.2, 10);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x8f6642, roughness: 0.90 });
  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, palmCount);
  trunkInst.castShadow = true;
  group.add(trunkInst);

  const frondGeo = createPalmCrownGeometry();
  const frondMat = new THREE.MeshStandardMaterial({ color: 0x478c50, roughness: 0.72, side: THREE.DoubleSide });
  const frondInst = new THREE.InstancedMesh(frondGeo, frondMat, palmCount);
  frondInst.castShadow = true;
  group.add(frondInst);

  // 远海岬角红白灯塔与岛屿剪影（营造宫崎骏海天纵深，不占主视野）
  const lighthouseGroup = new THREE.Group();
  lighthouseGroup.position.set(-42, BIKE_DIMS.SEA_Y, -78);
  const isle = new THREE.Mesh(
    new THREE.ConeGeometry(14, 5.2, 10),
    new THREE.MeshStandardMaterial({ color: 0x6b8875, roughness: 0.92 }),
  );
  isle.position.y = 1.6;
  lighthouseGroup.add(isle);
  const lhTower = new THREE.Mesh(
    new THREE.CylinderGeometry(0.95, 1.55, 10.5, 16),
    new THREE.MeshStandardMaterial({ color: 0xf6f1e4, roughness: 0.65 }),
  );
  lhTower.position.y = 8.4;
  lighthouseGroup.add(lhTower);
  const lhBand = new THREE.Mesh(
    new THREE.CylinderGeometry(1.16, 1.32, 2.8, 16),
    new THREE.MeshStandardMaterial({ color: 0xd9483b, roughness: 0.6 }),
  );
  lhBand.position.y = 8.4;
  lighthouseGroup.add(lhBand);
  const lhCap = new THREE.Mesh(
    new THREE.ConeGeometry(1.15, 1.4, 14),
    new THREE.MeshStandardMaterial({ color: 0xd9483b, roughness: 0.55 }),
  );
  lhCap.position.y = 14.3;
  lighthouseGroup.add(lhCap);
  const lhLanternMat = new THREE.MeshStandardMaterial({
    color: 0xfff3c4,
    emissive: new THREE.Color(0xffd066),
    emissiveIntensity: 0.0,
    roughness: 0.2,
  });
  const lhLantern = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 1.1, 14), lhLanternMat);
  lhLantern.position.y = 13.5;
  lighthouseGroup.add(lhLantern);

  // 夜间旋转灯塔柔和渐变光束（基于视空间法线软边，无缝隙、无硬锥边、保 Alpha 加色）
  const lhBeamPivot = new THREE.Group();
  lhBeamPivot.position.set(0, 13.5, 0);
  const lhBeamMat = configureAdditiveAlphaSafe(
    new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(0xffe08a) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vViewNormal;
        varying vec3 vViewPos;
        void main() {
          vUv = uv;
          vViewNormal = normalize(normalMatrix * normal);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mv.xyz;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        varying vec2 vUv;
        varying vec3 vViewNormal;
        varying vec3 vViewPos;
        void main() {
          float axial = smoothstep(0.0, 0.72, vUv.y) * smoothstep(1.0, 0.84, vUv.y);
          float softEdge = pow(abs(dot(normalize(vViewNormal), normalize(vViewPos))), 2.2);
          gl_FragColor = vec4(uColor * axial * softEdge * 0.28, 0.0);
        }
      `,
      side: THREE.DoubleSide,
    }),
  );
  const lhBeamGeo = new THREE.ConeGeometry(4.2, 34, 24, 1, true);
  lhBeamGeo.translate(0, -17, 0);
  lhBeamGeo.rotateZ(Math.PI / 2 - 0.12);
  const lhBeamMesh = new THREE.Mesh(lhBeamGeo, lhBeamMat);
  lhBeamPivot.add(lhBeamMesh);
  lhBeamPivot.visible = false;
  lighthouseGroup.add(lhBeamPivot);
  group.add(lighthouseGroup);

  // 远海优雅白帆船（位于 z=+11.5，正侧透视下与车尾后轮/鱼篓拉开完整一个鱼篓以上开阔海面间距）
  const sailboat = new THREE.Group();
  sailboat.position.set(-28, BIKE_DIMS.SEA_Y + 0.15, 11.5);
  const hull = new THREE.Mesh(
    new THREE.BoxGeometry(0.95, 0.45, 2.8),
    new THREE.MeshStandardMaterial({ color: 0xd9483b, roughness: 0.65 }),
  );
  hull.position.y = 0.18;
  sailboat.add(hull);
  const mast = new THREE.Mesh(
    new THREE.CylinderGeometry(0.04, 0.05, 3.6, 8),
    new THREE.MeshStandardMaterial({ color: 0x8f6236, roughness: 0.8 }),
  );
  mast.position.y = 2.0;
  sailboat.add(mast);
  const sailShape = new THREE.Shape();
  sailShape.moveTo(0, 0);
  sailShape.lineTo(0, 3.1);
  sailShape.lineTo(1.7, 0.25);
  sailShape.closePath();
  const sail = new THREE.Mesh(
    new THREE.ShapeGeometry(sailShape),
    new THREE.MeshStandardMaterial({ color: 0xfbf7ec, roughness: 0.72, side: THREE.DoubleSide }),
  );
  sail.rotation.y = Math.PI / 2;
  sail.position.set(0, 0.55, 0.1);
  sailboat.add(sail);
  group.add(sailboat);

  // 6. 斑马线、红绿灯杆、过街螃蟹/海龟群与海鸥交警
  const crosswalkGroup = new THREE.Group();
  const stripeMat = new THREE.MeshStandardMaterial({
    color: 0xfaf6ea,
    roughness: 0.82,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const stripeGeo = new THREE.PlaneGeometry(0.38, 2.2);
  stripeGeo.rotateX(-Math.PI / 2);
  for (let i = -3; i <= 3; i++) {
    const st = new THREE.Mesh(stripeGeo, stripeMat);
    st.position.set(i * 0.54, 0.008, 0);
    crosswalkGroup.add(st);
  }
  // 白色停车线（位于斑马线前方 2.1m，便于肉眼对齐左倾 9° 礼让停驻）
  const stopLine = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 0.22), stripeMat);
  stopLine.rotation.x = -Math.PI / 2;
  stopLine.position.set(0, 0.009, 2.1);
  crosswalkGroup.add(stopLine);

  // 复古绿铁红绿灯柱（立于右侧路缘 x=+2.18，低矮亲切高度确保红灯醒目落入上三分点且留出天空呼吸感）
  const tlPole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.062, 0.082, 2.38, 12),
    new THREE.MeshStandardMaterial({ color: 0x26413e, roughness: 0.5, metalness: 0.45 }),
  );
  tlPole.position.set(2.18, 1.19, -0.3);
  tlPole.castShadow = true;
  crosswalkGroup.add(tlPole);

  const tlBox = new THREE.Mesh(
    new THREE.BoxGeometry(0.36, 0.88, 0.30),
    new THREE.MeshStandardMaterial({ color: 0x1e242b, roughness: 0.55 }),
  );
  tlBox.position.set(2.18, 2.12, -0.3);
  crosswalkGroup.add(tlBox);

  const redLensMat = new THREE.MeshStandardMaterial({ color: 0x4a1414, emissive: new THREE.Color(0xff3830), emissiveIntensity: 0 });
  const yelLensMat = new THREE.MeshStandardMaterial({ color: 0x4a3b12, emissive: new THREE.Color(0xffc938), emissiveIntensity: 0 });
  const grnLensMat = new THREE.MeshStandardMaterial({ color: 0x144524, emissive: new THREE.Color(0x32e068), emissiveIntensity: 2.0 });
  const lensGeo = new THREE.SphereGeometry(0.105, 14, 12);

  const redLens = new THREE.Mesh(lensGeo, redLensMat);
  redLens.position.set(2.18, 2.38, -0.14);
  const yelLens = new THREE.Mesh(lensGeo, yelLensMat);
  yelLens.position.set(2.18, 2.12, -0.14);
  const grnLens = new THREE.Mesh(lensGeo, grnLensMat);
  grnLens.position.set(2.18, 1.86, -0.14);
  crosswalkGroup.add(redLens, yelLens, grnLens);

  // 4 只过街小螃蟹与小海龟
  const crossers = [];
  for (let i = 0; i < 4; i++) {
    const cr = createCrosserCritter(i % 2 === 1);
    cr.position.set(1.8 - i * 0.5, 0.0, (i % 2 - 0.5) * 0.65);
    cr.rotation.y = Math.PI / 2;
    crosswalkGroup.add(cr);
    crossers.push(cr);
  }

  // 路口海鸥交警（立于左侧海边木桩顶）
  const copRig = createSeagullMesh(true);
  copRig.group.position.set(-2.02, 1.05, -0.35);
  copRig.group.rotation.y = -Math.PI * 0.35;
  crosswalkGroup.add(copRig.group);
  group.add(crosswalkGroup);

  // 7. 动态跃空飞鱼池（10 条）、沙滩球池（4 个）、护栏打盹海鸥池（6 只）与文明礼让金星礼花池
  const fishRigs = [];
  for (let i = 0; i < 10; i++) {
    const silver = createFishMesh(false);
    const gold = createFishMesh(true);
    silver.group.visible = false;
    gold.group.visible = false;
    group.add(silver.group, gold.group);
    fishRigs.push({ silver, gold });
  }

  const ballMeshes = [];
  const ballGeo = new THREE.SphereGeometry(0.36, 20, 16);
  const ballMat = new THREE.MeshPhysicalMaterial({
    map: ballTex,
    roughness: 0.24,
    clearcoat: 0.85,
  });
  for (let i = 0; i < 4; i++) {
    const bm = new THREE.Mesh(ballGeo, ballMat);
    bm.castShadow = true;
    bm.visible = false;
    group.add(bm);
    ballMeshes.push(bm);
  }

  const gullRigs = [];
  for (let i = 0; i < 6; i++) {
    const gr = createSeagullMesh(false);
    group.add(gr.group);
    gullRigs.push(gr);
  }

  // 文明等灯金星礼花（保 Alpha 加色星芒，严禁挖洞）
  const STAR_COUNT = 28;
  const starGeo = new THREE.PlaneGeometry(0.24, 0.24);
  const starMat = configureAdditiveAlphaSafe(
    new THREE.MeshBasicMaterial({
      map: glowTex,
      color: new THREE.Color(0xffd855).multiplyScalar(1.9),
      opacity: 0.95,
      side: THREE.DoubleSide,
    }),
  );
  const starInst = new THREE.InstancedMesh(starGeo, starMat, STAR_COUNT);
  starInst.visible = false;
  group.add(starInst);

  const dummy = new THREE.Object3D();
  const nearestLamps = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const lampZs = new Array(lampCount).fill(0);

  const dayPromColor = new THREE.Color(0xdcc9a4);
  const nightPromColor = new THREE.Color(0x525c73);
  const dayDeckColor = new THREE.Color(0xffffff);
  const nightDeckColor = new THREE.Color(0x8892aa);

  /** 每帧同步全部海岸循环实例、海洋着色器、路口红绿灯、飞鱼、沙滩球、海鸥与礼花 */
  function sync(state, curMood, camera) {
    const wd = state.worldDist;
    const elapsed = state.elapsed;

    // 1. BoxGeometry 顶面 uv.y 沿 +Z 递减，故取正偏移并在 [0, 1) 取模防浮点漂移，严格匹配轮地无滑后移
    oakTex.offset.y = posMod(wd / (180 / 24), 1);
    promTex.offset.y = posMod(wd / (180 / 42), 1);
    promMat.color.copy(dayPromColor).lerp(nightPromColor, curMood.nightFactor);
    deckMat.color.copy(dayDeckColor).lerp(nightDeckColor, curMood.nightFactor * 0.65);

    // 2. 更新防泛白海洋着色器参数（含时段地平线色、太阳/月亮反射光带）
    oceanMat.uniforms.uTime.value = elapsed;
    oceanMat.uniforms.uWorldDist.value = wd;
    oceanMat.uniforms.uShallow.value.copy(curMood.seaShallow);
    oceanMat.uniforms.uMid.value.copy(curMood.seaMid);
    oceanMat.uniforms.uDeep.value.copy(curMood.seaDeep);
    oceanMat.uniforms.uSkyHor.value.copy(curMood.skyHor);
    oceanMat.uniforms.uSunDir.value.copy(curMood.sunPos).normalize();
    oceanMat.uniforms.uSunSpec.value.copy(curMood.seaSunSpec);
    oceanMat.uniforms.uSpecStr.value = curMood.seaSpecStr;
    oceanMat.uniforms.uFogColor.value.copy(curMood.fogColor);
    oceanMat.uniforms.uFogNear.value = curMood.fogNear;
    oceanMat.uniforms.uFogFar.value = curMood.fogFar;

    // 远海帆船轻柔随浪摇摆
    sailboat.position.y = BIKE_DIMS.SEA_Y + 0.14 + Math.sin(elapsed * 1.4) * 0.12;
    sailboat.rotation.z = Math.sin(elapsed * 1.1) * 0.05;

    // 3. 海侧木桩与水下支撑桩循环（错开相位避免正侧机位立柱正穿后花鼓）
    const postStep = LOOP_SPAN / postCount;
    for (let i = 0; i < postCount; i++) {
      const z = posMod(i * postStep + wd + 1.85, LOOP_SPAN) - LOOP_FAR;
      dummy.position.set(-2.02, 0.48, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      postInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(-1.82, -0.92, z);
      dummy.updateMatrix();
      pilingInst.setMatrixAt(i, dummy.matrix);
    }
    postInst.instanceMatrix.needsUpdate = true;
    pilingInst.instanceMatrix.needsUpdate = true;

    // 4. 海岸路灯循环 + 地面暖光斑 + 夜间旋转灯塔光束
    lampGlobeMat.emissiveIntensity = curMood.lampEmissive;
    lhLanternMat.emissiveIntensity = curMood.lampEmissive * 1.35;
    lhBeamPivot.visible = curMood.lampEmissive > 0.45;
    if (lhBeamPivot.visible) {
      lhBeamPivot.rotation.y = elapsed * 0.65;
    }
    const haloOp = clamp(curMood.lampEmissive / 2.2, 0, 0.68);
    lampHaloInst.visible = haloOp > 0.04;
    lampHaloMat.opacity = haloOp;
    lampPoolInst.visible = haloOp > 0.04;
    lampPoolMat.opacity = haloOp * 0.34;

    for (let i = 0; i < lampCount; i++) {
      const z = posMod(i * lampSpacing + wd, LOOP_SPAN) - LOOP_FAR;
      lampZs[i] = z;
      dummy.position.set(5.65, 2.0, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      lampPoleInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(5.65, 4.12, z);
      dummy.updateMatrix();
      lampGlobeInst.setMatrixAt(i, dummy.matrix);

      if (lampHaloInst.visible) {
        dummy.position.set(5.65, 4.12, z);
        dummy.quaternion.copy(camera.quaternion);
        dummy.updateMatrix();
        lampHaloInst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(5.4, 0.015, z);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        lampPoolInst.setMatrixAt(i, dummy.matrix);
      }

      // 木长椅与陶土花箱错落于路灯间，丰富步行道前景生活感
      const bz = posMod(i * lampSpacing + wd + lampSpacing * 0.5, LOOP_SPAN) - LOOP_FAR;
      dummy.position.set(6.05, 0.22, bz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      benchInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(6.05, 0.24, bz + 1.55);
      dummy.updateMatrix();
      planterInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(6.05, 0.68, bz + 1.55);
      dummy.updateMatrix();
      bushInst.setMatrixAt(i, dummy.matrix);
    }
    lampPoleInst.instanceMatrix.needsUpdate = true;
    lampGlobeInst.instanceMatrix.needsUpdate = true;
    benchInst.instanceMatrix.needsUpdate = true;
    planterInst.instanceMatrix.needsUpdate = true;
    bushInst.instanceMatrix.needsUpdate = true;
    if (lampHaloInst.visible) {
      lampHaloInst.instanceMatrix.needsUpdate = true;
      lampPoolInst.instanceMatrix.needsUpdate = true;
    }

    lampZs.sort(cmpAbsZ);
    for (let i = 0; i < 3; i++) {
      nearestLamps[i].set(5.4, 3.8, lampZs[i] ?? 0);
    }

    // 5. 右侧地中海彩色小屋、屋顶、遮阳棚与海岸棕榈循环
    const houseStep = LOOP_SPAN / houseCount;
    for (let i = 0; i < houseCount; i++) {
      const z = posMod(i * houseStep + wd, LOOP_SPAN) - LOOP_FAR;
      const hScale = 0.86 + (i % 3) * 0.16;
      const hx = 9.8 + (i % 2) * 1.2;
      dummy.position.set(hx, 1.72 * hScale, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, hScale, 1);
      dummy.updateMatrix();
      houseInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(hx, 3.55 * hScale + 0.85, z);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      roofInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(hx - 2.35, 2.15, z);
      dummy.rotation.set(0, 0, 0.32);
      dummy.updateMatrix();
      awningInst.setMatrixAt(i, dummy.matrix);
    }
    houseInst.instanceMatrix.needsUpdate = true;
    roofInst.instanceMatrix.needsUpdate = true;
    awningInst.instanceMatrix.needsUpdate = true;

    const palmStep = LOOP_SPAN / palmCount;
    for (let i = 0; i < palmCount; i++) {
      const z = posMod(i * palmStep + wd + 5, LOOP_SPAN) - LOOP_FAR;
      const sway = Math.sin(elapsed * 1.6 + i * 1.3) * 0.04;
      const px = 6.9 + (i % 2) * 0.9;
      dummy.position.set(px, 2.5, z);
      dummy.rotation.set(0, 0, 0.14 + sway);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(px - 0.38, 5.05, z);
      dummy.rotation.set(0, i * 0.8, sway * 1.4);
      dummy.updateMatrix();
      frondInst.setMatrixAt(i, dummy.matrix);
    }
    trunkInst.instanceMatrix.needsUpdate = true;
    frondInst.instanceMatrix.needsUpdate = true;

    // 6. 红绿灯斑马线、过街小动物与海鸥交警
    const cw = state.crosswalk;
    const zCross = wd - cw.nextS;
    crosswalkGroup.visible = zCross > -85 && zCross < 22;
    if (crosswalkGroup.visible) {
      crosswalkGroup.position.set(0, 0, zCross);
      redLensMat.emissiveIntensity = cw.phase === 'red' ? 2.6 : 0.0;
      yelLensMat.emissiveIntensity = cw.phase === 'yellow' ? 2.4 : 0.0;
      grnLensMat.emissiveIntensity = cw.phase === 'green' ? 2.2 : 0.0;

      const crossingActive = cw.phase === 'red';
      for (let i = 0; i < crossers.length; i++) {
        const cr = crossers[i];
        cr.visible = crossingActive;
        if (crossingActive) {
          const p = clamp(cw.crossersProgress * 1.35 - i * 0.12, 0, 1);
          cr.position.x = 1.85 - p * 3.7;
          cr.position.y = Math.abs(Math.sin(elapsed * 11 + i)) * 0.04;
        }
      }

      if (cw.copWhistleTimer > 0) {
        copRig.flagPivot.visible = true;
        copRig.flagPivot.rotation.z = Math.sin(elapsed * 22) * 0.55;
        copRig.wingR.rotation.z = 0.65 + Math.sin(elapsed * 22) * 0.35;
      } else {
        copRig.flagPivot.visible = false;
        copRig.wingR.rotation.z = 0;
      }
    }

    // 7. 跃空银鱼与黄金锦鲤
    for (let i = 0; i < state.fishPool.length; i++) {
      const f = state.fishPool[i];
      const rig = fishRigs[i];
      if (!f.active) {
        rig.silver.group.visible = false;
        rig.gold.group.visible = false;
        continue;
      }
      const activeRig = f.golden ? rig.gold : rig.silver;
      const otherRig = f.golden ? rig.silver : rig.gold;
      otherRig.group.visible = false;
      activeRig.group.visible = true;

      const zf = wd - f.s;
      activeRig.group.position.set(f.x, f.y, zf);
      // 依速度水平分量朝向游动（默认横向自海面跃向栈道），YXZ 序使仰俯严格沿鱼身前进方向
      activeRig.group.rotation.order = 'YXZ';
      const fishYaw = Math.abs(f.vz || 0) > 0.01 ? Math.atan2(-(f.vx || 0), -(f.vz || 0)) : -Math.PI / 2;
      activeRig.group.rotation.set(clamp(f.vy * 0.22, -0.75, 0.75), fishYaw, 0);
      activeRig.tailPivot.rotation.y = Math.sin(elapsed * 24 + i) * 0.45;
    }

    // 8. 彩色沙滩球
    for (let i = 0; i < state.ballPool.length; i++) {
      const b = state.ballPool[i];
      const m = ballMeshes[i];
      m.visible = b.active;
      if (b.active) {
        m.position.set(b.x, b.y, wd - b.s);
        m.rotation.set(b.spin, b.spin * 0.5, 0);
      }
    }

    // 9. 护栏打盹/惊飞海鸥
    for (let i = 0; i < state.seagullPool.length; i++) {
      const g = state.seagullPool[i];
      const rig = gullRigs[i];
      const zg = wd - g.s;
      rig.group.visible = zg > -75 && zg < 18;
      if (rig.group.visible) {
        rig.group.position.set(g.x, g.y, zg);
        if (g.startled) {
          rig.group.rotation.y = 0.8;
          const flap = Math.sin(g.flapPhase) * 0.65;
          rig.wingL.rotation.z = flap;
          rig.wingR.rotation.z = -flap;
        } else {
          rig.group.rotation.y = -Math.PI * 0.45;
          rig.wingL.rotation.z = -0.55;
          rig.wingR.rotation.z = 0.55;
        }
      }
    }

    // 10. 文明等灯金星礼花
    starInst.visible = state.confettiBurstTimer > 0;
    if (starInst.visible) {
      const t = 1 - clamp(state.confettiBurstTimer / 2.6, 0, 1);
      for (let i = 0; i < STAR_COUNT; i++) {
        const ang = (i / STAR_COUNT) * Math.PI * 2 + t * 1.4;
        const rad = 0.4 + t * (1.8 + (i % 4) * 0.45);
        const sy = 1.2 + Math.sin(t * Math.PI) * (1.4 + (i % 5) * 0.25);
        dummy.position.set(state.laneX + Math.cos(ang) * rad, sy, Math.sin(ang) * rad);
        dummy.quaternion.copy(camera.quaternion);
        const sc = (1 - t) * (0.8 + (i % 3) * 0.3);
        dummy.scale.set(sc, sc, 1);
        dummy.updateMatrix();
        starInst.setMatrixAt(i, dummy.matrix);
      }
      starInst.instanceMatrix.needsUpdate = true;
    }

    return nearestLamps;
  }

  function dispose() {
    oakTex.dispose();
    ballTex.dispose();
    cottageTex.dispose();
    promTex.dispose();
    glowTex.dispose();
    poolTex.dispose();
    group.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        const ms = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of ms) m.dispose();
      }
    });
  }

  return {
    group,
    sync,
    warmupObjects: [group, crosswalkGroup, starInst, lampHaloInst],
    dispose,
  };
}
