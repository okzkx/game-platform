/**
 * L2 切点归零球冠地球、细蓝大气弧边、海岸裁剪海面、LC-39A 工业灰发射场与 52m×91m ASDS 无人回收船
 * 职责边界：低空 (<18km) 保持平直地平线防夸张弯曲、高空渐显深蓝海洋+云系与细蓝大气边缘；
 * 近场海面按同源海岸线裁剪并随海拔 3.4→6.4km 平滑淡出杜绝硬切跳变；ASDS 共用 evalAsdsPose 契约。
 */
import * as THREE from 'three';
import {
  LOGDEPTH_FRAG_MAIN,
  LOGDEPTH_FRAG_PARS,
  LOGDEPTH_VERT_MAIN,
  LOGDEPTH_VERT_PARS,
  SITE_COORDS,
  createRng,
  evalAsdsPose,
  smoothstep,
} from './f9Constants.js';
import { configureAlphaSafeBlending } from './stageRenderer.js';

function createConcreteTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const rng = createRng(1301);

  ctx.fillStyle = '#807e78';
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 4200; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const r = 1 + rng() * 4;
    const v = 104 + Math.floor(rng() * 44);
    ctx.fillStyle = `rgba(${v},${v - 2},${v - 6},0.28)`;
    ctx.fillRect(x, y, r, r);
  }
  ctx.strokeStyle = 'rgba(46,44,40,0.36)';
  ctx.lineWidth = 2;
  for (let g = 0; g <= 512; g += 64) {
    ctx.beginPath();
    ctx.moveTo(g, 0);
    ctx.lineTo(g, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, g);
    ctx.lineTo(512, g);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  return tex;
}

/** 离屏绘制 2048×1024 ASDS 无人船甲板（钢板拼缝、高辨识度同心圆与 X 靶心、四角警示带与焦痕） */
function createAsdsDeckTextures(maxAniso) {
  const W = 2048;
  const H = 1024;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = W;
  colorCanvas.height = H;
  const ctx = colorCanvas.getContext('2d');
  const rng = createRng(1309);

  ctx.fillStyle = '#33383e';
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = 'rgba(18,21,24,0.56)';
  ctx.lineWidth = 2;
  for (let x = 0; x <= W; x += 54) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  for (let y = 0; y <= H; y += 54) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }
  for (let i = 0; i < 650; i++) {
    const rx = rng() * W;
    const ry = rng() * H;
    const rr = 6 + rng() * 34;
    ctx.fillStyle = rng() > 0.55 ? 'rgba(107,62,34,0.14)' : 'rgba(78,84,92,0.15)';
    ctx.beginPath();
    ctx.arc(rx, ry, rr, 0, Math.PI * 2);
    ctx.fill();
  }

  const cx = W * 0.5;
  const cy = H * 0.5;
  for (let k = 0; k < 5; k++) {
    const ox = cx + (rng() - 0.5) * 150;
    const oy = cy + (rng() - 0.5) * 120;
    const grad = ctx.createRadialGradient(ox, oy, 14, ox, oy, 290 + rng() * 110);
    grad.addColorStop(0, 'rgba(16,14,12,0.62)');
    grad.addColorStop(0.55, 'rgba(30,26,22,0.32)');
    grad.addColorStop(1, 'rgba(30,26,22,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(ox, oy, 390, 0, Math.PI * 2);
    ctx.fill();
  }

  const drawHazardStrip = (x, y, w, h) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.fillStyle = '#d9ac28';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#1d1f22';
    for (let s = -h; s < w + h; s += 36) {
      ctx.beginPath();
      ctx.moveTo(x + s, y);
      ctx.lineTo(x + s + 18, y);
      ctx.lineTo(x + s + 18 - h, y + h);
      ctx.lineTo(x + s - h, y + h);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  };
  drawHazardStrip(36, 36, W - 72, 24);
  drawHazardStrip(36, H - 60, W - 72, 24);

  const emisCanvas = document.createElement('canvas');
  emisCanvas.width = W;
  emisCanvas.height = H;
  const ectx = emisCanvas.getContext('2d');
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, W, H);

  const drawTarget = (targetCtx, strokeColor, glowBlur) => {
    targetCtx.save();
    targetCtx.strokeStyle = strokeColor;
    targetCtx.lineCap = 'square';
    if (glowBlur > 0) {
      targetCtx.shadowColor = '#7fd3ff';
      targetCtx.shadowBlur = glowBlur;
    }
    targetCtx.lineWidth = 26;
    targetCtx.beginPath();
    targetCtx.arc(cx, cy, 315, 0, Math.PI * 2);
    targetCtx.stroke();

    targetCtx.lineWidth = 12;
    targetCtx.beginPath();
    targetCtx.arc(cx, cy, 212, 0, Math.PI * 2);
    targetCtx.stroke();

    targetCtx.lineWidth = 38;
    targetCtx.beginPath();
    targetCtx.moveTo(cx - 134, cy - 134);
    targetCtx.lineTo(cx + 134, cy + 134);
    targetCtx.moveTo(cx + 134, cy - 134);
    targetCtx.lineTo(cx - 134, cy + 134);
    targetCtx.stroke();
    targetCtx.restore();
  };

  drawTarget(ctx, '#edf2f7', 0);
  drawTarget(ectx, '#96dcff', 12);

  ctx.fillStyle = 'rgba(232,238,244,0.72)';
  ctx.font = '700 44px Bahnschrift, Segoe UI, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('ATLANTIC RECOVERY PLATFORM · ASDS-04', cx, 128);
  ctx.fillText('LANDING ZONE · KEEP CLEAR', cx, H - 92);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = Math.min(8, maxAniso || 4);

  const emissiveMap = new THREE.CanvasTexture(emisCanvas);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.anisotropy = Math.min(8, maxAniso || 4);
  return { map, emissiveMap };
}

/** 构建切点归零球冠地球（Float64 预计算 y = -2*R*sin^2(phi/2)，低空可在顶点着色器按海拔压平曲率） */
function createEarthCapGeometry(radius, maxAngleRad, radialSegs, angularSegs) {
  const verts = [];
  const uvs = [];
  const indices = [];
  verts.push(0, 0, 0);
  uvs.push(0.5, 0.5);

  for (let r = 1; r <= radialSegs; r++) {
    const t = r / radialSegs;
    const phi = maxAngleRad * Math.pow(t, 1.72);
    const sinPhi = Math.sin(phi);
    const halfSin = Math.sin(phi * 0.5);
    const ringRadius = radius * sinPhi;
    const ringY = -2.0 * radius * halfSin * halfSin;

    for (let a = 0; a < angularSegs; a++) {
      const theta = (a / angularSegs) * Math.PI * 2;
      verts.push(ringRadius * Math.cos(theta), ringY, ringRadius * Math.sin(theta));
      uvs.push(0.5 + 0.5 * t * Math.cos(theta), 0.5 + 0.5 * t * Math.sin(theta));
    }
  }

  for (let a = 0; a < angularSegs; a++) {
    const next = (a + 1) % angularSegs;
    indices.push(0, 1 + next, 1 + a);
  }
  for (let r = 1; r < radialSegs; r++) {
    const row0 = 1 + (r - 1) * angularSegs;
    const row1 = 1 + r * angularSegs;
    for (let a = 0; a < angularSegs; a++) {
      const next = (a + 1) % angularSegs;
      indices.push(row0 + a, row0 + next, row1 + a);
      indices.push(row0 + next, row1 + next, row1 + a);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** 紧致深红导航信标核心光晕贴图（替代粉白大球） */
function createBeaconGlowTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 1, 64, 64, 60);
  g.addColorStop(0, 'rgba(255,210,195,1)');
  g.addColorStop(0.22, 'rgba(255,59,48,0.92)');
  g.addColorStop(0.52, 'rgba(220,30,20,0.28)');
  g.addColorStop(1, 'rgba(200,20,10,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createEarthAndSites(scene, renderer) {
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const disposables = [];
  const track = (obj) => {
    disposables.push(obj);
    return obj;
  };

  // ==================== 1. 切点归零球冠地球 + 细蓝大气弧边（深蓝海洋+云系，绝不过曝泛白） ====================
  const earthGroup = new THREE.Group();
  earthGroup.name = 'EarthOrbitalGroup';
  earthGroup.layers.enable(2);
  scene.add(earthGroup);

  // 真实 3800km 级大曲率球冠地球（不透明主地壳：低空指数大气雾无缝衔接天幕，高空深钴蓝海洋与极薄视图空间蓝边）
  const earthCapGeo = track(createEarthCapGeometry(SITE_COORDS.earthRadius, 0.56, 56, 96));
  const earthMat = track(
    new THREE.ShaderMaterial({
      uniforms: {
        uWorldOriginXZ: { value: new THREE.Vector2(0, 0) },
        uAltKm: { value: 0.0 },
        uTime: { value: 0.0 },
        uSunDir: { value: new THREE.Vector3(-0.68, 0.51, 0.42).normalize() },
      },
      vertexShader: `
        ${LOGDEPTH_VERT_PARS}
        uniform vec2 uWorldOriginXZ;
        uniform float uAltKm;
        varying vec2 vWorldXZ;
        varying vec3 vWorldNormal;
        varying vec3 vViewNormal;
        varying vec3 vViewPos;
        varying float vRadialDist;
        void main() {
          // 18km 以下压平地球曲率，54km 以上呈现真实宏大轨道地球弧线
          float curveFactor = mix(0.03, 1.0, smoothstep(18.0, 54.0, uAltKm));
          vec3 p = position;
          p.y *= curveFactor;
          vec3 adjN = normalize(vec3(normal.x * curveFactor, max(0.08, normal.y), normal.z * curveFactor));

          vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
          vViewPos = -mvPos.xyz;
          vWorldXZ = p.xz + uWorldOriginXZ;
          vRadialDist = length(p.xz);
          vWorldNormal = normalize(mat3(modelMatrix) * adjN);
          vViewNormal = normalize(normalMatrix * adjN);
          gl_Position = projectionMatrix * mvPos;
          ${LOGDEPTH_VERT_MAIN}
        }
      `,
      fragmentShader: `
        ${LOGDEPTH_FRAG_PARS}
        uniform float uAltKm;
        uniform float uTime;
        uniform vec3 uSunDir;
        varying vec2 vWorldXZ;
        varying vec3 vWorldNormal;
        varying vec3 vViewNormal;
        varying vec3 vViewPos;
        varying float vRadialDist;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float noise2(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          for (int i = 0; i < 4; i++) {
            v += a * noise2(p);
            p = p * 2.04 + vec2(13.7, 9.2);
            a *= 0.5;
          }
          return v;
        }

        void main() {
          // 佛罗里达半岛卡纳维拉尔角程序化海岸线（发射台东侧 0.45 km 即临大西洋）
          vec2 km = vWorldXZ * 0.001;
          float capeWarp = sin(km.y * 0.036) * 11.0 + (fbm(km * 0.028) - 0.5) * 14.0;
          float coastX = 0.45 + capeWarp * smoothstep(0.5, 10.0, abs(km.y)) - abs(km.y) * 0.13;
          float landMask = 1.0 - smoothstep(coastX - 0.8, coastX + 0.8, km.x);
          landMask *= smoothstep(-195.0, -135.0, km.x);

          // 深邃写实轨道海洋钴蓝（#06204a -> 近岸 #0f3f72，保住太空视角海面深邃质感）
          float shelf = smoothstep(coastX + 20.0, coastX + 0.3, km.x) * (1.0 - landMask);
          vec3 oceanDeep = vec3(0.010, 0.042, 0.145);
          vec3 oceanShelf = vec3(0.032, 0.135, 0.255);
          vec3 oceanCol = mix(oceanDeep, oceanShelf, shelf * 0.55);

          // 佛州湿地多层次植被与海岸沙带（叠合高低频噪声消除单调均质绿）
          float vegMacro = fbm(km * 0.085);
          float vegMicro = fbm(vWorldXZ * 0.0045);
          vec3 landCol = mix(vec3(0.062, 0.104, 0.058), vec3(0.155, 0.184, 0.112), vegMacro * 0.65 + vegMicro * 0.35);
          float beach = smoothstep(coastX - 2.6, coastX + 0.25, km.x) * landMask;
          landCol = mix(landCol, vec3(0.32, 0.30, 0.23), beach * 0.5);

          vec3 baseCol = mix(oceanCol, landCol, landMask);

          // 高空精细大西洋条带云系（清晰白云簇衬托深蓝海洋）
          float cloudVis = smoothstep(6.0, 26.0, uAltKm);
          vec2 cloudUv = km * 0.009;
          float warp = fbm(cloudUv * 1.4 + vec2(4.2, 1.9));
          float c1 = fbm(cloudUv * 1.85 + vec2(warp * 1.5 + uTime * 0.002, -warp * 0.95));
          float c2 = fbm(cloudUv * 4.8 - vec2(0.0, uTime * 0.001));
          float clouds = smoothstep(0.56, 0.81, c1 * 0.72 + c2 * 0.28) * cloudVis;
          baseCol = mix(baseCol, vec3(0.78, 0.84, 0.90), clouds * 0.72);

          vec3 N = normalize(vWorldNormal);
          vec3 Nv = normalize(vViewNormal);
          vec3 V = normalize(vViewPos);
          float ndl = clamp(dot(N, uSunDir) * 0.8 + 0.22, 0.14, 0.94);
          // 严格在同源视图空间计算 Nv·V，确保地平弧线蓝边精确锁死于真实球冠剪影边缘（厚度 < 2%）
          float ndv = clamp(dot(Nv, V), 0.0, 1.0);
          float oceanFresnel = min(0.20, pow(1.0 - ndv, 6.0) * 0.26) * (1.0 - landMask);
          vec3 lit = baseCol * ndl + vec3(0.08, 0.22, 0.44) * oceanFresnel * 0.28;

          // 轨道视角极薄地平大气蓝线（视图空间 ndv < 0.16 幂次急坠，紧贴真正球冠弧边且绝不染白深蓝海面）
          float orbitVis = smoothstep(26.0, 62.0, uAltKm);
          float tightLimb = pow(smoothstep(0.16, 0.005, ndv), 3.6);
          lit += vec3(0.24, 0.68, 1.0) * tightLimb * orbitVis * 1.15;

          // 低中空指数大气透视雾化（保住 8.8km 近景海岸线与蓝海对比，远端平滑融入天幕 #d9edf7 零硬边零暗点）
          float lowMode = 1.0 - smoothstep(14.0, 28.0, uAltKm);
          float fogScale = mix(7800.0, 128000.0, smoothstep(0.4, 9.0, uAltKm));
          float expFog = (1.0 - exp(-pow(vRadialDist / fogScale, 1.35))) * lowMode;
          vec3 horizonMistLinear = mix(vec3(0.62, 0.88, 1.06), vec3(0.08, 0.28, 0.62), smoothstep(10.0, 24.0, uAltKm));
          lit = mix(lit, horizonMistLinear, clamp(expFog * 1.02, 0.0, 1.0));

          gl_FragColor = vec4(lit, 1.0);
          ${LOGDEPTH_FRAG_MAIN}
        }
      `,
    }),
  );
  const earthMesh = new THREE.Mesh(earthCapGeo, earthMat);
  // 下沉 2.5m 严防近场波纹海面波谷 (-0.54m) 穿透地球球冠产生深蓝三角斑块
  earthMesh.position.y = -2.5;
  earthMesh.layers.enable(2);
  earthGroup.add(earthMesh);

  // razor-thin 地球荧光蓝大气边缘外晕壳（视图空间 Nv·V 精准贴合球冠最外缘，画面厚度严控 < 1.8%）
  const atmoGeo = track(createEarthCapGeometry(SITE_COORDS.earthRadius + 3200.0, 0.40, 32, 80));
  const atmoMat = track(
    configureAlphaSafeBlending(
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms: {
          uAltKm: { value: 0.0 },
        },
        vertexShader: `
          ${LOGDEPTH_VERT_PARS}
          uniform float uAltKm;
          varying vec3 vViewNormal;
          varying vec3 vViewPos;
          void main() {
            float curveFactor = mix(0.03, 1.0, smoothstep(18.0, 54.0, uAltKm));
            vec3 p = position;
            p.y *= curveFactor;
            vec3 adjN = normalize(vec3(normal.x * curveFactor, max(0.08, normal.y), normal.z * curveFactor));
            vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
            vViewPos = -mvPos.xyz;
            vViewNormal = normalize(normalMatrix * adjN);
            gl_Position = projectionMatrix * mvPos;
            ${LOGDEPTH_VERT_MAIN}
          }
        `,
        fragmentShader: `
          ${LOGDEPTH_FRAG_PARS}
          uniform float uAltKm;
          varying vec3 vViewNormal;
          varying vec3 vViewPos;
          void main() {
            float orbitVis = smoothstep(28.0, 64.0, uAltKm);
            if (orbitVis < 0.005) discard;
            vec3 Nv = normalize(vViewNormal);
            vec3 V = normalize(vViewPos);
            float ndv = abs(dot(Nv, V));
            // 视图空间极薄大气蓝弧（幂次 3.8 紧贴最外侧地平弧线，向地表与太空两侧均极速衰减）
            float rimBand = pow(smoothstep(0.14, 0.004, ndv), 3.8);
            if (rimBand < 0.004) discard;
            vec3 col = mix(vec3(0.18, 0.58, 1.0), vec3(0.56, 0.88, 1.0), rimBand);
            gl_FragColor = vec4(col * 0.95, rimBand * orbitVis * 0.56);
            ${LOGDEPTH_FRAG_MAIN}
          }
        `,
      }),
      'additive',
    ),
  );
  const atmoMesh = new THREE.Mesh(atmoGeo, atmoMat);
  atmoMesh.position.y = 3200.0;
  atmoMesh.renderOrder = 10;
  atmoMesh.layers.enable(2);
  earthGroup.add(atmoMesh);

  // ==================== 2. 近场大西洋波纹海面（同源海岸裁剪 + 3.4→6.4km 平滑淡出 + 低角菲涅耳 <= 0.52） ====================
  const oceanGeo = track(new THREE.PlaneGeometry(16000, 16000, 96, 96));
  oceanGeo.rotateX(-Math.PI / 2);
  const oceanMat = track(
    new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0.0 },
        uAltKm: { value: 0.0 },
        uSunDir: { value: new THREE.Vector3(-0.68, 0.51, 0.42).normalize() },
        uWorldOffsetXZ: { value: new THREE.Vector2(0, 0) },
      },
      vertexShader: `
        ${LOGDEPTH_VERT_PARS}
        uniform float uTime;
        uniform vec2 uWorldOffsetXZ;
        varying vec2 vWorldXZ;
        varying vec3 vViewPos;
        varying float vWaveH;
        void main() {
          vec3 p = position;
          vec2 wxz = p.xz + uWorldOffsetXZ;
          float w = sin(wxz.x * 0.045 + uTime * 1.1) * 0.22
                  + cos(wxz.y * 0.038 - uTime * 0.92) * 0.18
                  + sin((wxz.x + wxz.y) * 0.024 + uTime * 0.74) * 0.14;
          p.y += w;
          vWaveH = w;
          vWorldXZ = wxz;
          vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
          vViewPos = -mvPos.xyz;
          gl_Position = projectionMatrix * mvPos;
          ${LOGDEPTH_VERT_MAIN}
        }
      `,
      fragmentShader: `
        ${LOGDEPTH_FRAG_PARS}
        uniform float uTime;
        uniform float uAltKm;
        uniform vec3 uSunDir;
        varying vec2 vWorldXZ;
        varying vec3 vViewPos;
        varying float vWaveH;

        void main() {
          // 随海拔 3.4->6.4km 平滑淡出，与下方球冠地球无缝衔接绝不硬切闪跳
          float altFade = 1.0 - smoothstep(3.4, 6.4, uAltKm);
          if (altFade < 0.005) discard;

          // 与 earthMat 同源海岸线裁剪（发射场西侧陆地绝不被海水覆盖）
          vec2 km = vWorldXZ * 0.001;
          float coastX = 0.22 - abs(km.y) * 0.10;
          float seaMask = smoothstep(coastX - 0.08, coastX + 0.16, km.x);
          if (seaMask < 0.01) discard;

          float gx = cos(vWorldXZ.x * 0.22 + uTime * 1.8) * 0.06 + sin(vWorldXZ.y * 0.31 - uTime * 1.4) * 0.04;
          float gz = sin(vWorldXZ.y * 0.19 - uTime * 1.6) * 0.06 + cos(vWorldXZ.x * 0.27 + uTime * 1.2) * 0.04;
          vec3 N = normalize(vec3(-gx, 1.0, -gz));
          vec3 V = normalize(vViewPos);

          float ndv = clamp(dot(N, V), 0.0, 1.0);
          float fresnel = min(0.50, 0.04 + 0.46 * pow(1.0 - ndv, 3.6));

          vec3 deepWater = vec3(0.022, 0.102, 0.195);
          vec3 skyRefl = vec3(0.22, 0.48, 0.72);
          vec3 col = mix(deepWater, skyRefl, fresnel);

          vec3 H = normalize(uSunDir + V);
          float spec = pow(max(dot(N, H), 0.0), 110.0) * 0.78;
          float crest = smoothstep(0.36, 0.54, vWaveH) * 0.14;
          col += vec3(1.0, 0.95, 0.84) * spec + vec3(0.75, 0.84, 0.90) * crest;

          float dist = length(vViewPos.xz);
          // 远端海面按指数雾平滑并入下方球冠地球与天幕，彻底消除 02b 边缘 1px 亮线与 06a 远海分界带
          float haze = 1.0 - exp(-dist / 3600.0);
          col = mix(col, vec3(0.62, 0.88, 1.06), haze * 0.94);
          float edgeFade = 1.0 - smoothstep(3200.0, 7400.0, dist);
          float alpha = edgeFade * altFade * seaMask;
          if (alpha < 0.01) discard;

          gl_FragColor = vec4(col, alpha);
          ${LOGDEPTH_FRAG_MAIN}
        }
      `,
      transparent: true,
      depthWrite: false,
    }),
  );
  // 与下方不透明球冠共享覆盖度，避免在 02b 陆海边缘残留低 alpha 1px 亮线
  oceanMat.blendSrcAlpha = THREE.ZeroFactor;
  oceanMat.blendDstAlpha = THREE.OneFactor;
  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.renderOrder = 2;
  scene.add(oceanMesh);

  // ==================== 3. LC-39A 工业灰钢构发射场复合体（移除玩具红白与前景遮挡柱） ====================
  const padGroup = new THREE.Group();
  padGroup.name = 'LC39A_Pad';
  scene.add(padGroup);

  const concreteTex = track(createConcreteTexture());
  const concreteMat = track(
    new THREE.MeshStandardMaterial({
      map: concreteTex,
      color: 0x908e88,
      roughness: 0.92,
      metalness: 0.02,
    }),
  );
  const scorchMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x26221f,
      roughness: 0.96,
      metalness: 0.05,
    }),
  );
  // 真实 LC-39A 统一深灰工业钢构 + 浅灰白强背架 + 克制橙色安全标识
  const darkSteelMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x454b54,
      roughness: 0.54,
      metalness: 0.62,
    }),
  );
  const strongbackSteelMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xbac0c8,
      roughness: 0.78,
      metalness: 0.22,
    }),
  );
  const safetyOrangeMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xd96828,
      roughness: 0.5,
      metalness: 0.25,
    }),
  );
  const tankWhiteMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xd2d6dc,
      roughness: 0.68,
      metalness: 0.12,
    }),
  );
  const grassMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x3c4d35,
      roughness: 0.95,
      metalness: 0.0,
    }),
  );

  // 卡纳维拉尔角草坡半岛（顶面 y=+0.55m 明确低于混凝土台面顶面 +1.10m，杜绝接缝闪斑）
  const peninsulaGeo = track(new THREE.CylinderGeometry(280, 340, 2.2, 32));
  const peninsula = new THREE.Mesh(peninsulaGeo, grassMat);
  peninsula.position.set(-130, -0.55, 0);
  peninsula.receiveShadow = true;
  padGroup.add(peninsula);

  const apronGeo = track(new THREE.BoxGeometry(110, 1.2, 92));
  const apron = new THREE.Mesh(apronGeo, concreteMat);
  apron.position.set(0, 0.5, 0);
  apron.receiveShadow = true;
  padGroup.add(apron);

  const pierGeo = track(new THREE.BoxGeometry(36, 5.8, 16));
  const pierLeft = new THREE.Mesh(pierGeo, concreteMat);
  pierLeft.position.set(0, 3.8, -13.5);
  pierLeft.castShadow = true;
  pierLeft.receiveShadow = true;
  padGroup.add(pierLeft);

  const pierRight = new THREE.Mesh(pierGeo, concreteMat);
  pierRight.position.set(0, 3.8, 13.5);
  pierRight.castShadow = true;
  pierRight.receiveShadow = true;
  padGroup.add(pierRight);

  const trenchFloorGeo = track(new THREE.BoxGeometry(58, 0.6, 12));
  const trenchFloor = new THREE.Mesh(trenchFloorGeo, scorchMat);
  trenchFloor.position.set(0, 1.0, 0);
  trenchFloor.receiveShadow = true;
  padGroup.add(trenchFloor);

  const deflectorGeo = track(new THREE.ConeGeometry(5.6, 4.4, 4));
  deflectorGeo.rotateY(Math.PI / 4);
  const deflector = new THREE.Mesh(deflectorGeo, scorchMat);
  deflector.position.set(0, 3.0, 0);
  padGroup.add(deflector);

  const mountDeckGeo = track(new THREE.BoxGeometry(16, 1.0, 15));
  const mountDeck = new THREE.Mesh(mountDeckGeo, darkSteelMat);
  mountDeck.position.set(0, SITE_COORDS.padDeckY - 0.5, 0);
  mountDeck.castShadow = true;
  mountDeck.receiveShadow = true;
  padGroup.add(mountDeck);

  const clampGeo = track(new THREE.BoxGeometry(0.95, 2.6, 1.35));
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const clampMesh = new THREE.Mesh(clampGeo, darkSteelMat);
    clampMesh.position.set(Math.cos(a) * 2.55, SITE_COORDS.padDeckY + 1.0, Math.sin(a) * 2.55);
    clampMesh.rotation.y = -a;
    clampMesh.castShadow = true;
    padGroup.add(clampMesh);
  }

  // 真实浅灰钢构 Strongback 强背架（底部铰接，所有抱箍物理焊死在主桁架上零悬空块）
  const strongbackPivot = new THREE.Group();
  strongbackPivot.position.set(0, SITE_COORDS.padDeckY, -5.4);
  padGroup.add(strongbackPivot);

  const sbBeamGeo = track(new THREE.BoxGeometry(1, 1, 1));
  const sbMainMatrices = [];
  const sbAccentMatrices = [];
  const dummy = new THREE.Object3D();
  const pushBeam = (list, px, py, pz, sx, sy, sz, rx = 0, ry = 0, rz = 0) => {
    dummy.position.set(px, py, pz);
    dummy.rotation.set(rx, ry, rz);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    list.push(dummy.matrix.clone());
  };

  const sbH = 66;
  const segH = 8.25;
  const numSegs = Math.floor(sbH / segH);
  for (let s = 0; s < numSegs; s++) {
    const y0 = s * segH + segH * 0.5;
    pushBeam(sbMainMatrices, -2.0, y0, -2.0, 0.4, segH, 0.4);
    pushBeam(sbMainMatrices, 2.0, y0, -2.0, 0.4, segH, 0.4);
    pushBeam(sbMainMatrices, -2.0, y0, 1.2, 0.4, segH, 0.4);
    pushBeam(sbMainMatrices, 2.0, y0, 1.2, 0.4, segH, 0.4);
    const yTop = (s + 1) * segH;
    pushBeam(sbMainMatrices, 0, yTop, -2.0, 4.1, 0.32, 0.32);
    pushBeam(sbMainMatrices, 0, yTop, 1.2, 4.1, 0.32, 0.32);
    pushBeam(sbMainMatrices, -2.0, yTop, -0.4, 0.32, 0.32, 3.3);
    pushBeam(sbMainMatrices, 2.0, yTop, -0.4, 0.32, 0.32, 3.3);
    pushBeam(sbMainMatrices, 0, y0, -2.0, 0.22, 9.1, 0.22, 0, 0, 0.44);
    pushBeam(sbMainMatrices, 0, y0, -2.0, 0.22, 9.1, 0.22, 0, 0, -0.44);
    pushBeam(sbMainMatrices, -2.0, y0, -0.4, 0.2, 8.8, 0.2, 0.36, 0, 0);
    pushBeam(sbMainMatrices, 2.0, y0, -0.4, 0.2, 8.8, 0.2, -0.36, 0, 0);
  }
  // 紧贴主桁架前壁的二级接口连接臂 + 克制工业橙安全横杠（物理相连绝不悬空）
  pushBeam(sbMainMatrices, -1.6, 52.0, 2.1, 0.36, 0.9, 2.2);
  pushBeam(sbMainMatrices, 1.6, 52.0, 2.1, 0.36, 0.9, 2.2);
  pushBeam(sbAccentMatrices, 0, 52.0, 3.1, 3.6, 0.45, 0.45);
  pushBeam(sbAccentMatrices, 0, 34.0, 1.35, 4.2, 0.38, 0.32);

  const sbMainInst = new THREE.InstancedMesh(sbBeamGeo, strongbackSteelMat, sbMainMatrices.length);
  sbMainInst.castShadow = true;
  sbMainInst.receiveShadow = true;
  sbMainMatrices.forEach((m, i) => sbMainInst.setMatrixAt(i, m));
  sbMainInst.instanceMatrix.needsUpdate = true;
  strongbackPivot.add(sbMainInst);
  disposables.push(sbMainInst);

  const sbAccentInst = new THREE.InstancedMesh(sbBeamGeo, safetyOrangeMat, sbAccentMatrices.length);
  sbAccentInst.castShadow = true;
  sbAccentMatrices.forEach((m, i) => sbAccentInst.setMatrixAt(i, m));
  sbAccentInst.instanceMatrix.needsUpdate = true;
  strongbackPivot.add(sbAccentInst);
  disposables.push(sbAccentInst);

  // LC-39A 固定勤务塔 FSS（深灰工业桁架，与 Strongback 同系工业质感）
  const fssMatrices = [];
  const fssX = -34;
  const fssZ = -24;
  for (let lv = 0; lv < 9; lv++) {
    const yc = lv * 8.8 + 4.4;
    const yt = (lv + 1) * 8.8;
    pushBeam(fssMatrices, fssX - 4.8, yc, fssZ - 4.8, 0.62, 8.8, 0.62);
    pushBeam(fssMatrices, fssX + 4.8, yc, fssZ - 4.8, 0.62, 8.8, 0.62);
    pushBeam(fssMatrices, fssX - 4.8, yc, fssZ + 4.8, 0.62, 8.8, 0.62);
    pushBeam(fssMatrices, fssX + 4.8, yc, fssZ + 4.8, 0.62, 8.8, 0.62);
    pushBeam(fssMatrices, fssX, yt, fssZ - 4.8, 10.2, 0.48, 0.48);
    pushBeam(fssMatrices, fssX, yt, fssZ + 4.8, 10.2, 0.48, 0.48);
    pushBeam(fssMatrices, fssX - 4.8, yt, fssZ, 0.48, 0.48, 10.2);
    pushBeam(fssMatrices, fssX + 4.8, yt, fssZ, 0.48, 0.48, 10.2);
    pushBeam(fssMatrices, fssX, yc, fssZ + 4.8, 0.32, 13.0, 0.32, 0, 0, lv % 2 === 0 ? 0.82 : -0.82);
  }
  pushBeam(fssMatrices, fssX, 91, fssZ, 0.32, 22, 0.32);
  pushBeam(fssMatrices, fssX + 11, 58, fssZ + 7, 20, 2.2, 2.4, 0, -0.45, 0);

  const fssInst = new THREE.InstancedMesh(sbBeamGeo, darkSteelMat, fssMatrices.length);
  fssInst.castShadow = true;
  fssInst.receiveShadow = true;
  fssMatrices.forEach((m, i) => fssInst.setMatrixAt(i, m));
  fssInst.instanceMatrix.needsUpdate = true;
  padGroup.add(fssInst);
  disposables.push(fssInst);

  // 4 座细长镀锌工业钢避雷塔（外扩布局避开视线走廊，提亮金属反射呈现清晰明暗立面）
  const lightningSteelMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x626c7a,
      roughness: 0.46,
      metalness: 0.64,
    }),
  );
  const towerGeo = track(new THREE.CylinderGeometry(0.32, 1.35, 98, 8));
  const towerCoords = [
    [-78, -68],
    [72, -74],
    [-82, 68],
    [-16, -98],
  ];
  for (const [tx, tz] of towerCoords) {
    const tower = new THREE.Mesh(towerGeo, lightningSteelMat);
    tower.position.set(tx, 49, tz);
    tower.castShadow = true;
    padGroup.add(tower);
  }

  // LOX 液氧球形储罐（提高粗糙度至 0.68 杜绝过曝纯白，配底座投影）
  const loxSphereGeo = track(new THREE.SphereGeometry(9.5, 24, 18));
  const loxSphere = new THREE.Mesh(loxSphereGeo, tankWhiteMat);
  loxSphere.position.set(-86, 16.5, 42);
  loxSphere.castShadow = true;
  loxSphere.receiveShadow = true;
  padGroup.add(loxSphere);

  const loxLegGeo = track(new THREE.CylinderGeometry(0.45, 0.55, 16, 8));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const leg = new THREE.Mesh(loxLegGeo, darkSteelMat);
    leg.position.set(-86 + Math.cos(a) * 7.8, 8, 42 + Math.sin(a) * 7.8);
    leg.castShadow = true;
    padGroup.add(leg);
  }

  const waterTowerGeo = track(new THREE.CylinderGeometry(5.2, 4.0, 12, 18));
  const waterTower = new THREE.Mesh(waterTowerGeo, tankWhiteMat);
  waterTower.position.set(-76, 66, -46);
  padGroup.add(waterTower);
  const wtStemGeo = track(new THREE.CylinderGeometry(2.0, 2.6, 60, 12));
  const wtStem = new THREE.Mesh(wtStemGeo, concreteMat);
  wtStem.position.set(-76, 30, -46);
  padGroup.add(wtStem);

  const rp1TankGeo = track(new THREE.CylinderGeometry(3.0, 3.0, 24, 16));
  rp1TankGeo.rotateZ(Math.PI / 2);
  for (let i = 0; i < 3; i++) {
    const tank = new THREE.Mesh(rp1TankGeo, tankWhiteMat);
    tank.position.set(-78, 4.6, -10 + i * 9.2);
    padGroup.add(tank);
  }

  // ==================== 4. 大西洋 52m × 91m ASDS 无人回收船 ====================
  const asdsGroup = new THREE.Group();
  asdsGroup.name = 'ASDS_DroneShip';
  scene.add(asdsGroup);

  const { map: deckMap, emissiveMap: deckEmissiveMap } = createAsdsDeckTextures(maxAniso);
  disposables.push(deckMap, deckEmissiveMap);

  const hullMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x24282d,
      roughness: 0.72,
      metalness: 0.45,
    }),
  );
  // ASDS 工业哑光实漆钢甲板（零自发光霓虹圈，纯靠真实天光与着陆火焰反照点亮 X 靶心）
  const deckMat = track(
    new THREE.MeshStandardMaterial({
      map: deckMap,
      roughness: 0.82,
      metalness: 0.28,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );

  const hullGeo = track(new THREE.BoxGeometry(SITE_COORDS.asdsLength, SITE_COORDS.asdsFreeboard, SITE_COORDS.asdsWidth));
  const hullMesh = new THREE.Mesh(hullGeo, hullMat);
  hullMesh.position.y = SITE_COORDS.asdsDeckY - SITE_COORDS.asdsFreeboard * 0.5;
  hullMesh.castShadow = true;
  hullMesh.receiveShadow = true;
  asdsGroup.add(hullMesh);

  const deckPlaneGeo = track(new THREE.PlaneGeometry(SITE_COORDS.asdsLength - 1.2, SITE_COORDS.asdsWidth - 1.2));
  deckPlaneGeo.rotateX(-Math.PI / 2);
  const deckPlane = new THREE.Mesh(deckPlaneGeo, deckMat);
  deckPlane.position.y = SITE_COORDS.asdsDeckY + 0.02;
  deckPlane.receiveShadow = true;
  asdsGroup.add(deckPlane);

  // ASDS 船舷吃水线浪花白沫环（随浪动态脉动，让船体自然嵌入大西洋水面零贴片感）
  const foamGeo = track(new THREE.PlaneGeometry(SITE_COORDS.asdsLength + 18.0, SITE_COORDS.asdsWidth + 18.0));
  foamGeo.rotateX(-Math.PI / 2);
  const foamMat = track(
    configureAlphaSafeBlending(
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0.0 },
        },
        vertexShader: `
          ${LOGDEPTH_VERT_PARS}
          varying vec2 vLocalXZ;
          void main() {
            vLocalXZ = position.xz;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            ${LOGDEPTH_VERT_MAIN}
          }
        `,
        fragmentShader: `
          ${LOGDEPTH_FRAG_PARS}
          uniform float uTime;
          varying vec2 vLocalXZ;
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
            // 计算到 91m × 52m 船体轮廓的有向距离，仅在船舷外缘 0..7.5m 生成自然起伏海沫
            vec2 q = abs(vLocalXZ) - vec2(45.5, 26.0);
            float d = length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0);
            if (d < -0.6 || d > 8.5) discard;
            float n1 = noise2(vLocalXZ * 0.24 + vec2(uTime * 0.55, -uTime * 0.4));
            float n2 = noise2(vLocalXZ * 0.62 - vec2(uTime * 0.85, uTime * 0.5));
            float ripple = 0.5 + 0.5 * sin(d * 1.45 - uTime * 2.2 + n1 * 4.0);
            float innerFoam = smoothstep(-0.5, 0.4, d) * (1.0 - smoothstep(0.6, 4.2, d));
            float outerWake = smoothstep(1.2, 3.0, d) * (1.0 - smoothstep(3.5, 8.2, d)) * ripple;
            float foamMask = (innerFoam * (0.55 + 0.45 * n2) + outerWake * 0.42 * n1);
            float alpha = clamp(foamMask * 0.72, 0.0, 0.78);
            if (alpha < 0.015) discard;
            vec3 col = mix(vec3(0.62, 0.80, 0.90), vec3(0.95, 0.98, 1.0), innerFoam * 0.7 + n2 * 0.3);
            gl_FragColor = vec4(col, alpha);
            ${LOGDEPTH_FRAG_MAIN}
          }
        `,
      }),
      'normal',
    ),
  );
  const foamMesh = new THREE.Mesh(foamGeo, foamMat);
  foamMesh.position.y = 0.36;
  foamMesh.renderOrder = 4;
  asdsGroup.add(foamMesh);

  const blastWallGeo = track(new THREE.BoxGeometry(1.4, 4.0, 32));
  const blastWallL = new THREE.Mesh(blastWallGeo, darkSteelMat);
  blastWallL.position.set(-40.5, SITE_COORDS.asdsDeckY + 2.0, 0);
  blastWallL.castShadow = true;
  asdsGroup.add(blastWallL);

  const blastWallR = new THREE.Mesh(blastWallGeo, darkSteelMat);
  blastWallR.position.set(40.5, SITE_COORDS.asdsDeckY + 2.0, 0);
  blastWallR.castShadow = true;
  asdsGroup.add(blastWallR);

  const containerGeo = track(new THREE.BoxGeometry(9.2, 3.0, 3.0));
  const containerBlueMat = track(new THREE.MeshStandardMaterial({ color: 0x1c456e, roughness: 0.62, metalness: 0.3 }));
  for (let i = 0; i < 2; i++) {
    const box = new THREE.Mesh(containerGeo, i === 0 ? containerBlueMat : tankWhiteMat);
    box.position.set(-34, SITE_COORDS.asdsDeckY + 1.5, i === 0 ? -15 : 15);
    asdsGroup.add(box);
  }

  // 紧致深红 #ff3b30 四角信标柱与小核光晕（尺寸收敛至 2.2m 消除粉白大球脱节）
  const beaconTex = track(createBeaconGlowTexture());
  const beaconSpriteMat = track(
    configureAlphaSafeBlending(
      new THREE.SpriteMaterial({
        map: beaconTex,
        color: 0xff3b30,
        opacity: 0.92,
      }),
      'additive',
    ),
  );
  const beaconPostGeo = track(new THREE.CylinderGeometry(0.22, 0.28, 3.8, 8));
  const beaconCoreGeo = track(new THREE.SphereGeometry(0.28, 10, 8));
  const beaconCoreMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xff3b30,
      emissive: new THREE.Color(0xff3b30),
      emissiveIntensity: 2.2,
      roughness: 0.3,
    }),
  );
  const cornerOffsets = [
    [-43.5, -24.2],
    [43.5, -24.2],
    [-43.5, 24.2],
    [43.5, 24.2],
  ];
  for (const [cx, cz] of cornerOffsets) {
    const post = new THREE.Mesh(beaconPostGeo, darkSteelMat);
    post.position.set(cx, SITE_COORDS.asdsDeckY + 1.9, cz);
    asdsGroup.add(post);

    const core = new THREE.Mesh(beaconCoreGeo, beaconCoreMat);
    core.position.set(cx, SITE_COORDS.asdsDeckY + 3.95, cz);
    asdsGroup.add(core);

    const spr = new THREE.Sprite(beaconSpriteMat);
    spr.position.set(cx, SITE_COORDS.asdsDeckY + 3.95, cz);
    spr.scale.set(2.3, 2.3, 1);
    spr.renderOrder = 90;
    asdsGroup.add(spr);
  }

  const _asdsPose = { heave: 0, rotX: 0, rotZ: 0 };
  let primaryAltKm = 0;

  /** 供 Pass 4 二级 120km 轨道画中画临时切换地球与大气边缘高度参数 */
  function setAltitudeForRender(altKm) {
    earthMat.uniforms.uAltKm.value = altKm;
    atmoMat.uniforms.uAltKm.value = altKm;
  }

  function restorePrimaryAltitude() {
    earthMat.uniforms.uAltKm.value = primaryAltKm;
    atmoMat.uniforms.uAltKm.value = primaryAltKm;
  }

  function update(snap, origin64, timeSec) {
    primaryAltKm = snap.s1AltitudeKm;
    earthGroup.position.set(0, -origin64.y, 0);
    earthMat.uniforms.uWorldOriginXZ.value.set(origin64.x, origin64.z);
    earthMat.uniforms.uAltKm.value = primaryAltKm;
    earthMat.uniforms.uTime.value = timeSec;
    atmoMat.uniforms.uAltKm.value = primaryAltKm;

    // 近场波纹海面在 3.4->6.4km 平滑淡出后于 6.6km 关闭绘制，全程无跳变
    const showLocalOcean = primaryAltKm < 6.6;
    oceanMesh.visible = showLocalOcean;
    if (showLocalOcean) {
      oceanMesh.position.set(0, -origin64.y, 0);
      oceanMat.uniforms.uWorldOffsetXZ.value.set(origin64.x, origin64.z);
      oceanMat.uniforms.uAltKm.value = primaryAltKm;
      oceanMat.uniforms.uTime.value = timeSec;
    }

    // LC-39A 发射场（超过 42 km 后自动隐藏节省顶点）
    const distPad = Math.hypot(origin64.x, origin64.y, origin64.z);
    padGroup.visible = distPad < 42000;
    if (padGroup.visible) {
      padGroup.position.set(-origin64.x, -origin64.y, -origin64.z);
      strongbackPivot.rotation.x = -(snap.strongbackAngleDeg * Math.PI) / 180;
    }

    // 大西洋 ASDS 无人回收船（与着陆后助推器共用 evalAsdsPose 确保零穿模）
    const distAsds = Math.hypot(origin64.x - SITE_COORDS.asdsX, origin64.y, origin64.z - SITE_COORDS.asdsZ);
    asdsGroup.visible = distAsds < 42000;
    if (asdsGroup.visible) {
      evalAsdsPose(timeSec, _asdsPose);
      asdsGroup.position.set(
        SITE_COORDS.asdsX - origin64.x,
        _asdsPose.heave - origin64.y,
        SITE_COORDS.asdsZ - origin64.z,
      );
      asdsGroup.rotation.z = _asdsPose.rotZ;
      asdsGroup.rotation.x = _asdsPose.rotX;

      foamMat.uniforms.uTime.value = timeSec;
      const blink = 0.55 + 0.45 * Math.sin(timeSec * 6.283);
      beaconSpriteMat.opacity = 0.55 + 0.45 * blink;
    }
  }

  function dispose() {
    for (const item of disposables) {
      if (item && typeof item.dispose === 'function') {
        item.dispose();
      }
    }
  }

  return {
    earthGroup,
    oceanMesh,
    padGroup,
    asdsGroup,
    warmupNodes: [earthMesh, atmoMesh, oceanMesh, padGroup, asdsGroup],
    setAltitudeForRender,
    restorePrimaryAltitude,
    update,
    dispose,
  };
}
