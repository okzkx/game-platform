/**
 * L2 切点归零球冠地球、荧光蓝大气边缘、大西洋海面、LC-39A 发射场与 52m×91m ASDS 无人回收船
 * 职责边界：全量程序化构建地表与轨道宏尺度环境资产，采用 Float64 预计算切点归零球冠根除高空抖动，
 * 所有自定义 Shader 均注入 logdepthbuf 并严守海面低角菲涅耳 <= 0.52 与 Alpha 保护。
 */
import * as THREE from 'three';
import {
  LOGDEPTH_FRAG_MAIN,
  LOGDEPTH_FRAG_PARS,
  LOGDEPTH_VERT_MAIN,
  LOGDEPTH_VERT_PARS,
  PALETTE,
  SITE_COORDS,
  configureAlphaSafeBlending,
  createRng,
  smoothstep,
} from './f9Constants.js';

/** 离屏绘制混凝土与导流槽烧焦纹理 */
function createConcreteTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const rng = createRng(1301);

  ctx.fillStyle = '#8b8882';
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 4200; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const r = 1 + rng() * 4;
    const v = 112 + Math.floor(rng() * 46);
    ctx.fillStyle = `rgba(${v},${v - 2},${v - 6},0.28)`;
    ctx.fillRect(x, y, r, r);
  }
  ctx.strokeStyle = 'rgba(52,50,46,0.34)';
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

/** 离屏绘制 2048×1024 ASDS 无人船甲板（钢板缝、同心圆、发光 X 靶心、四角黄黑警示带与历次焦痕） */
function createAsdsDeckTextures(maxAniso) {
  const W = 2048;
  const H = 1024;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = W;
  colorCanvas.height = H;
  const ctx = colorCanvas.getContext('2d');
  const rng = createRng(1309);

  // 基础风化钢甲板底色
  ctx.fillStyle = '#363b40';
  ctx.fillRect(0, 0, W, H);

  // 2.4m 钢板拼缝与微锈渍
  ctx.strokeStyle = 'rgba(20,23,26,0.52)';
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
    ctx.fillStyle = rng() > 0.55 ? 'rgba(107,62,34,0.12)' : 'rgba(78,84,92,0.14)';
    ctx.beginPath();
    ctx.arc(rx, ry, rr, 0, Math.PI * 2);
    ctx.fill();
  }

  // 历次回收留下的径向烧蚀焦痕
  const cx = W * 0.5;
  const cy = H * 0.5;
  for (let k = 0; k < 4; k++) {
    const ox = cx + (rng() - 0.5) * 140;
    const oy = cy + (rng() - 0.5) * 110;
    const grad = ctx.createRadialGradient(ox, oy, 12, ox, oy, 260 + rng() * 110);
    grad.addColorStop(0, 'rgba(18,16,14,0.52)');
    grad.addColorStop(0.55, 'rgba(32,28,24,0.26)');
    grad.addColorStop(1, 'rgba(32,28,24,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(ox, oy, 360, 0, Math.PI * 2);
    ctx.fill();
  }

  // 四角黄黑警示斜纹安全框
  const drawHazardStrip = (x, y, w, h) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.fillStyle = '#d9ac28';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#1e2022';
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

  // 醒目同心着陆靶环与经典 X 靶心（同时绘制自发光遮罩）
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
    // 外圆 r=295px (~13m) 与内圆 r=190px
    targetCtx.lineWidth = 22;
    targetCtx.beginPath();
    targetCtx.arc(cx, cy, 295, 0, Math.PI * 2);
    targetCtx.stroke();

    targetCtx.lineWidth = 10;
    targetCtx.beginPath();
    targetCtx.arc(cx, cy, 198, 0, Math.PI * 2);
    targetCtx.stroke();

    // 居中工业 X 标（禁止真实商标，采用干净几何 X 与舷号 ASDS-04）
    targetCtx.lineWidth = 34;
    targetCtx.beginPath();
    targetCtx.moveTo(cx - 122, cy - 122);
    targetCtx.lineTo(cx + 122, cy + 122);
    targetCtx.moveTo(cx + 122, cy - 122);
    targetCtx.lineTo(cx - 122, cy + 122);
    targetCtx.stroke();
    targetCtx.restore();
  };

  drawTarget(ctx, '#e7edf2', 0);
  drawTarget(ectx, '#9ad9ff', 14);

  // 舷侧编号标注（非真实商标）
  ctx.fillStyle = 'rgba(232,238,244,0.75)';
  ctx.font = '700 44px Bahnschrift, Segoe UI, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('ATLANTIC RECOVERY PLATFORM · ASDS-04', cx, 134);
  ctx.fillText('LANDING ZONE · KEEP CLEAR', cx, H - 96);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = Math.min(8, maxAniso || 4);

  const emissiveMap = new THREE.CanvasTexture(emisCanvas);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.anisotropy = Math.min(8, maxAniso || 4);
  return { map, emissiveMap };
}

/**
 * 构建切点归零球冠地球（Float64 预计算 y = -2*R*sin^2(phi/2)，天底点精确 (0,0,0)）
 * 彻底避免 Float32 顶点在 (0, -R, 0) 偏移时的 23-bit 尾数灾难性抵消。
 */
function createEarthCapGeometry(radius, maxAngleRad, radialSegs, angularSegs) {
  const verts = [];
  const uvs = [];
  const indices = [];

  // 中心天底顶点
  verts.push(0, 0, 0);
  uvs.push(0.5, 0.5);

  for (let r = 1; r <= radialSegs; r++) {
    // 非线性径向加密：近景细密保证曲率无缝，远景铺展至 800+ km 露出宏伟地球弧线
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

/** 离屏光晕圆点纹理（供 ASDS 信标与灯光柔晕） */
function createBeaconGlowTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,245,230,1)');
  g.addColorStop(0.24, 'rgba(255,82,58,0.85)');
  g.addColorStop(0.6, 'rgba(255,48,32,0.22)');
  g.addColorStop(1, 'rgba(255,48,32,0)');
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

  // ==================== 1. 切点归零球冠地球 + 荧光蓝大气边缘 ====================
  const earthGroup = new THREE.Group();
  earthGroup.name = 'EarthOrbitalGroup';
  earthGroup.layers.enable(2);
  scene.add(earthGroup);

  const earthCapGeo = track(createEarthCapGeometry(SITE_COORDS.earthRadius, 0.44, 52, 96));
  const earthMat = track(
    new THREE.ShaderMaterial({
      uniforms: {
        uWorldOriginXZ: { value: new THREE.Vector2(0, 0) },
        uAltKm: { value: 0.0 },
        uTime: { value: 0.0 },
        uSunDir: { value: new THREE.Vector3(-0.62, 0.52, 0.58).normalize() },
      },
      vertexShader: `
        ${LOGDEPTH_VERT_PARS}
        uniform vec2 uWorldOriginXZ;
        varying vec2 vWorldXZ;
        varying vec3 vWorldNormal;
        varying vec3 vViewPos;
        varying float vRadialDist;
        void main() {
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mvPos.xyz;
          vWorldXZ = position.xz + uWorldOriginXZ;
          vRadialDist = length(position.xz);
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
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
          // 佛罗里达半岛卡纳维拉尔角程序化海岸线（X < coastX 为陆地，+X 为开阔大西洋）
          vec2 km = vWorldXZ * 0.001;
          float capeWarp = sin(km.y * 0.032) * 14.0 + (fbm(km * 0.025) - 0.5) * 18.0;
          float coastX = 3.2 + capeWarp - abs(km.y) * 0.14;
          float landMask = 1.0 - smoothstep(coastX - 1.2, coastX + 1.2, km.x);
          // 陆地宽约 140 km，更西侧衔接墨西哥湾海域
          landMask *= smoothstep(-190.0, -135.0, km.x);

          // 海面：深沉大西洋靛蓝 + 近岸浅蓝青过渡（严禁泳池亮蓝）
          float shelf = smoothstep(coastX + 18.0, coastX + 0.5, km.x) * (1.0 - landMask);
          vec3 oceanDeep = vec3(0.022, 0.088, 0.195);
          vec3 oceanShelf = vec3(0.048, 0.185, 0.285);
          vec3 oceanCol = mix(oceanDeep, oceanShelf, shelf * 0.65);

          // 陆地：卡纳维拉尔湿地橄榄绿与沿岸沙带
          float vegN = fbm(km * 0.08);
          vec3 landCol = mix(vec3(0.105, 0.155, 0.092), vec3(0.195, 0.225, 0.148), vegN);
          float beach = smoothstep(coastX - 3.2, coastX + 0.4, km.x) * landMask;
          landCol = mix(landCol, vec3(0.42, 0.39, 0.31), beach * 0.55);

          vec3 baseCol = mix(oceanCol, landCol, landMask);

          // 高空可见大尺度大西洋云系（低空透明避免干扰地面景深）
          float cloudVis = smoothstep(4.5, 22.0, uAltKm);
          float c1 = fbm(km * 0.011 + vec2(uTime * 0.004, 1.7));
          float c2 = fbm(km * 0.031 - vec2(0.0, uTime * 0.002));
          float clouds = smoothstep(0.50, 0.78, c1 * 0.72 + c2 * 0.28) * cloudVis;
          baseCol = mix(baseCol, vec3(0.84, 0.90, 0.96), clouds * 0.78);

          // 日照漫反射 + 地平线大气散射雾 + 高空荧光蓝地球边缘（#4db8ff）
          vec3 N = normalize(vWorldNormal);
          vec3 V = normalize(vViewPos);
          float ndl = clamp(dot(N, uSunDir) * 0.85 + 0.22, 0.12, 1.0);
          float ndv = clamp(dot(N, V), 0.0, 1.0);
          // 掠射菲涅耳封顶 <= 0.52（严格落实 R5.2 防止海面低角泛白）
          float oceanFresnel = min(0.52, pow(1.0 - ndv, 4.0) * 0.65) * (1.0 - landMask);
          vec3 lit = baseCol * ndl + vec3(0.16, 0.34, 0.52) * oceanFresnel * 0.42;

          // 低空远景地平线柔和海天雾（颜色与地平线 #d9edf7 同步，无灰雾）
          float lowHaze = (1.0 - smoothstep(8.0, 26.0, uAltKm)) * smoothstep(22000.0, 340000.0, vRadialDist);
          lit = mix(lit, vec3(0.68, 0.84, 0.94), lowHaze * 0.78);

          // 高空轨道蔚蓝大气荧光弧边（#4db8ff）
          float orbitVis = smoothstep(16.0, 62.0, uAltKm);
          float limb = pow(clamp(1.0 - ndv, 0.0, 1.0), 2.8);
          lit += vec3(0.24, 0.66, 1.0) * limb * orbitVis * 1.15;

          gl_FragColor = vec4(lit, 1.0);
          ${LOGDEPTH_FRAG_MAIN}
        }
      `,
    }),
  );
  const earthMesh = new THREE.Mesh(earthCapGeo, earthMat);
  earthMesh.position.y = -0.35;
  earthMesh.layers.enable(2);
  earthGroup.add(earthMesh);

  // 地球荧光蓝大气边缘外晕壳（Alpha 安全加色，renderOrder 10）
  const atmoGeo = track(createEarthCapGeometry(SITE_COORDS.earthRadius + 24000.0, 0.46, 28, 72));
  const atmoMat = track(
    configureAlphaSafeBlending(
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms: {
          uAltKm: { value: 0.0 },
        },
        vertexShader: `
          ${LOGDEPTH_VERT_PARS}
          varying vec3 vNormalW;
          varying vec3 vViewPos;
          void main() {
            vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
            vViewPos = -mvPos.xyz;
            vNormalW = normalize(mat3(modelMatrix) * normal);
            gl_Position = projectionMatrix * mvPos;
            ${LOGDEPTH_VERT_MAIN}
          }
        `,
        fragmentShader: `
          ${LOGDEPTH_FRAG_PARS}
          uniform float uAltKm;
          varying vec3 vNormalW;
          varying vec3 vViewPos;
          void main() {
            float orbitVis = smoothstep(18.0, 65.0, uAltKm);
            if (orbitVis < 0.005) discard;
            vec3 N = normalize(vNormalW);
            vec3 V = normalize(vViewPos);
            float rim = pow(clamp(1.0 - abs(dot(N, V)), 0.0, 1.0), 3.4);
            vec3 col = mix(vec3(0.18, 0.56, 0.98), vec3(0.45, 0.82, 1.0), rim);
            gl_FragColor = vec4(col * 1.35, rim * orbitVis * 0.72);
            ${LOGDEPTH_FRAG_MAIN}
          }
        `,
      }),
      'additive',
    ),
  );
  const atmoMesh = new THREE.Mesh(atmoGeo, atmoMat);
  atmoMesh.position.y = 24000.0;
  atmoMesh.renderOrder = 10;
  atmoMesh.layers.enable(2);
  earthGroup.add(atmoMesh);

  // ==================== 2. 近场大西洋波纹海面（低角菲涅耳封顶 <= 0.52） ====================
  const oceanGeo = track(new THREE.PlaneGeometry(16000, 16000, 96, 96));
  oceanGeo.rotateX(-Math.PI / 2);
  const oceanMat = track(
    new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0.0 },
        uSunDir: { value: new THREE.Vector3(-0.62, 0.52, 0.58).normalize() },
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
          // 三向长波叠加微起伏，不与高空球冠产生冲突
          float w = sin(wxz.x * 0.045 + uTime * 1.1) * 0.24
                  + cos(wxz.y * 0.038 - uTime * 0.92) * 0.20
                  + sin((wxz.x + wxz.y) * 0.024 + uTime * 0.74) * 0.16;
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
        uniform vec3 uSunDir;
        varying vec2 vWorldXZ;
        varying vec3 vViewPos;
        varying float vWaveH;

        void main() {
          // 压低片元微浪斜率防低掠射角发白（R5.2）
          float gx = cos(vWorldXZ.x * 0.22 + uTime * 1.8) * 0.065 + sin(vWorldXZ.y * 0.31 - uTime * 1.4) * 0.045;
          float gz = sin(vWorldXZ.y * 0.19 - uTime * 1.6) * 0.065 + cos(vWorldXZ.x * 0.27 + uTime * 1.2) * 0.045;
          vec3 N = normalize(vec3(-gx, 1.0, -gz));
          vec3 V = normalize(vViewPos);

          float ndv = clamp(dot(N, V), 0.0, 1.0);
          // 严格锁定掠射菲涅耳上限 <= 0.52
          float fresnel = min(0.52, 0.04 + 0.48 * pow(1.0 - ndv, 3.6));

          vec3 deepWater = vec3(0.025, 0.115, 0.215);
          vec3 skyRefl = vec3(0.24, 0.50, 0.74);
          vec3 col = mix(deepWater, skyRefl, fresnel);

          // 克制太阳碎金高光与波峰浅白沫
          vec3 H = normalize(uSunDir + V);
          float spec = pow(max(dot(N, H), 0.0), 110.0) * 0.85;
          float crest = smoothstep(0.38, 0.58, vWaveH) * 0.16;
          col += vec3(1.0, 0.95, 0.84) * spec + vec3(0.75, 0.84, 0.90) * crest;

          // 边缘柔和渐隐融回地球球冠，消除方形海面切边
          float dist = length(vViewPos.xz);
          float fade = 1.0 - smoothstep(4200.0, 7800.0, dist);
          if (fade < 0.01) discard;

          gl_FragColor = vec4(col, fade);
          ${LOGDEPTH_FRAG_MAIN}
        }
      `,
      transparent: true,
      depthWrite: false,
    }),
  );
  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.renderOrder = 2;
  scene.add(oceanMesh);

  // ==================== 3. LC-39A 发射场复合体（真值坐标原点 (0,0,0)） ====================
  const padGroup = new THREE.Group();
  padGroup.name = 'LC39A_Pad';
  scene.add(padGroup);

  const concreteTex = track(createConcreteTexture());
  const concreteMat = track(
    new THREE.MeshStandardMaterial({
      map: concreteTex,
      color: 0x9c9992,
      roughness: 0.92,
      metalness: 0.02,
    }),
  );
  const scorchMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x2b2724,
      roughness: 0.96,
      metalness: 0.05,
    }),
  );
  const darkSteelMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x3f454d,
      roughness: 0.55,
      metalness: 0.65,
    }),
  );
  const redSteelMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xb8322a,
      roughness: 0.52,
      metalness: 0.35,
    }),
  );
  const whiteSteelMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xeae8e1,
      roughness: 0.5,
      metalness: 0.25,
    }),
  );
  const grassMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x45583c,
      roughness: 0.95,
      metalness: 0.0,
    }),
  );

  // 卡纳维拉尔角沿岸草坡半岛基底（向西延伸 420m，东侧直面大西洋）
  const peninsulaGeo = track(new THREE.CylinderGeometry(280, 340, 2.2, 32));
  const peninsula = new THREE.Mesh(peninsulaGeo, grassMat);
  peninsula.position.set(-130, -0.5, 0);
  peninsula.receiveShadow = true;
  padGroup.add(peninsula);

  // 混凝土倾斜发射台台基（高 6.8m，中央带双向导流槽通道）
  const apronGeo = track(new THREE.BoxGeometry(110, 1.2, 92));
  const apron = new THREE.Mesh(apronGeo, concreteMat);
  apron.position.set(0, 0.5, 0);
  apron.receiveShadow = true;
  padGroup.add(apron);

  // 左侧与右侧混凝土梯形支墩（中间留出宽 11m 火焰导流槽）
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

  // 火焰导流槽斜面反射器与烧焦槽底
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

  // 发射台钢结构发射座环与 4 组压紧夹具（Hold-down Clamps）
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

  // 可后仰退避 Strongback 运输起竖勤务桁架（枢轴位于 z = -6.2, y = 6.8，高 72m，红白分段桁架）
  const strongbackPivot = new THREE.Group();
  strongbackPivot.position.set(0, SITE_COORDS.padDeckY, -6.2);
  padGroup.add(strongbackPivot);

  const sbBeamGeo = track(new THREE.BoxGeometry(1, 1, 1));
  const sbRedMatrices = [];
  const sbWhiteMatrices = [];
  const dummy = new THREE.Object3D();
  const pushBeam = (list, px, py, pz, sx, sy, sz, rx = 0, ry = 0, rz = 0) => {
    dummy.position.set(px, py, pz);
    dummy.rotation.set(rx, ry, rz);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    list.push(dummy.matrix.clone());
  };

  // 4 根垂直主桁架柱（高 70m，底部深灰/红白交错工业分段）
  const sbH = 68;
  const segH = 8.5;
  const numSegs = Math.floor(sbH / segH);
  for (let s = 0; s < numSegs; s++) {
    const list = s % 2 === 0 ? sbWhiteMatrices : sbRedMatrices;
    const y0 = s * segH + segH * 0.5;
    // 4 角立柱
    pushBeam(list, -2.2, y0, -2.2, 0.42, segH, 0.42);
    pushBeam(list, 2.2, y0, -2.2, 0.42, segH, 0.42);
    pushBeam(list, -2.2, y0, 1.4, 0.42, segH, 0.42);
    pushBeam(list, 2.2, y0, 1.4, 0.42, segH, 0.42);
    // 横梁与斜撑
    const yTop = (s + 1) * segH;
    pushBeam(list, 0, yTop, -2.2, 4.5, 0.34, 0.34);
    pushBeam(list, 0, yTop, 1.4, 4.5, 0.34, 0.34);
    pushBeam(list, -2.2, yTop, -0.4, 0.34, 0.34, 3.7);
    pushBeam(list, 2.2, yTop, -0.4, 0.34, 0.34, 3.7);
    // 背面 X 交叉腹杆
    pushBeam(list, 0, y0, -2.2, 0.24, 9.6, 0.24, 0, 0, 0.46);
    pushBeam(list, 0, y0, -2.2, 0.24, 9.6, 0.24, 0, 0, -0.46);
    // 两侧斜撑
    pushBeam(list, -2.2, y0, -0.4, 0.22, 9.2, 0.22, 0.38, 0, 0);
    pushBeam(list, 2.2, y0, -0.4, 0.22, 9.2, 0.22, -0.38, 0, 0);
  }
  // 顶部级间托架抱箍（指向箭体）
  pushBeam(sbRedMatrices, 0, 56.5, 3.4, 4.4, 1.4, 4.6);
  pushBeam(sbWhiteMatrices, 0, 42.0, 3.1, 4.2, 0.9, 3.8);

  const sbRedInst = new THREE.InstancedMesh(sbBeamGeo, redSteelMat, sbRedMatrices.length);
  sbRedInst.castShadow = true;
  sbRedInst.receiveShadow = true;
  sbRedMatrices.forEach((m, i) => sbRedInst.setMatrixAt(i, m));
  sbRedInst.instanceMatrix.needsUpdate = true;
  strongbackPivot.add(sbRedInst);
  disposables.push(sbRedInst);

  const sbWhiteInst = new THREE.InstancedMesh(sbBeamGeo, whiteSteelMat, sbWhiteMatrices.length);
  sbWhiteInst.castShadow = true;
  sbWhiteInst.receiveShadow = true;
  sbWhiteMatrices.forEach((m, i) => sbWhiteInst.setMatrixAt(i, m));
  sbWhiteInst.instanceMatrix.needsUpdate = true;
  strongbackPivot.add(sbWhiteInst);
  disposables.push(sbWhiteInst);

  // LC-39A 固定勤务塔 FSS（位于发射台侧后方 (-38, 0, -26)，高 82m）
  const fssMatrices = [];
  const fssX = -38;
  const fssZ = -26;
  for (let lv = 0; lv < 9; lv++) {
    const yc = lv * 9.0 + 4.5;
    const yt = (lv + 1) * 9.0;
    pushBeam(fssMatrices, fssX - 5, yc, fssZ - 5, 0.65, 9.0, 0.65);
    pushBeam(fssMatrices, fssX + 5, yc, fssZ - 5, 0.65, 9.0, 0.65);
    pushBeam(fssMatrices, fssX - 5, yc, fssZ + 5, 0.65, 9.0, 0.65);
    pushBeam(fssMatrices, fssX + 5, yc, fssZ + 5, 0.65, 9.0, 0.65);
    pushBeam(fssMatrices, fssX, yt, fssZ - 5, 10.6, 0.5, 0.5);
    pushBeam(fssMatrices, fssX, yt, fssZ + 5, 10.6, 0.5, 0.5);
    pushBeam(fssMatrices, fssX - 5, yt, fssZ, 0.5, 0.5, 10.6);
    pushBeam(fssMatrices, fssX + 5, yt, fssZ, 0.5, 0.5, 10.6);
    pushBeam(fssMatrices, fssX, yc, fssZ + 5, 0.34, 13.4, 0.34, 0, 0, lv % 2 === 0 ? 0.82 : -0.82);
  }
  // 顶部避雷针与载人通道臂剪影
  pushBeam(fssMatrices, fssX, 93, fssZ, 0.35, 24, 0.35);
  pushBeam(fssMatrices, fssX + 12, 62, fssZ + 8, 22, 2.4, 2.6, 0, -0.45, 0);

  const fssInst = new THREE.InstancedMesh(sbBeamGeo, darkSteelMat, fssMatrices.length);
  fssInst.castShadow = true;
  fssInst.receiveShadow = true;
  fssMatrices.forEach((m, i) => fssInst.setMatrixAt(i, m));
  fssInst.instanceMatrix.needsUpdate = true;
  padGroup.add(fssInst);
  disposables.push(fssInst);

  // 4 座 105m 高耸避雷塔（四角环绕发射场提供工业比例参照）
  const towerGeo = track(new THREE.CylinderGeometry(0.45, 2.2, 102, 8));
  const towerCoords = [
    [-56, -54],
    [54, -54],
    [-56, 54],
    [54, 54],
  ];
  for (const [tx, tz] of towerCoords) {
    const tower = new THREE.Mesh(towerGeo, whiteSteelMat);
    tower.position.set(tx, 51, tz);
    tower.castShadow = true;
    padGroup.add(tower);
  }

  // LOX 液氧球形储罐（直径 20m）与 RP-1 卧式燃料罐群、高架水塔
  const loxSphereGeo = track(new THREE.SphereGeometry(10.0, 24, 18));
  const loxSphere = new THREE.Mesh(loxSphereGeo, whiteSteelMat);
  loxSphere.position.set(-82, 17, 38);
  loxSphere.castShadow = true;
  padGroup.add(loxSphere);

  const loxLegGeo = track(new THREE.CylinderGeometry(0.45, 0.55, 16, 8));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const leg = new THREE.Mesh(loxLegGeo, darkSteelMat);
    leg.position.set(-82 + Math.cos(a) * 8.2, 8, 38 + Math.sin(a) * 8.2);
    padGroup.add(leg);
  }

  const waterTowerGeo = track(new THREE.CylinderGeometry(5.6, 4.2, 13, 18));
  const waterTower = new THREE.Mesh(waterTowerGeo, whiteSteelMat);
  waterTower.position.set(-72, 68, -42);
  padGroup.add(waterTower);
  const wtStemGeo = track(new THREE.CylinderGeometry(2.1, 2.8, 62, 12));
  const wtStem = new THREE.Mesh(wtStemGeo, concreteMat);
  wtStem.position.set(-72, 31, -42);
  padGroup.add(wtStem);

  const rp1TankGeo = track(new THREE.CylinderGeometry(3.2, 3.2, 26, 16));
  rp1TankGeo.rotateZ(Math.PI / 2);
  for (let i = 0; i < 3; i++) {
    const tank = new THREE.Mesh(rp1TankGeo, whiteSteelMat);
    tank.position.set(-76, 4.8, -10 + i * 9.5);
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
      color: 0x262a2f,
      roughness: 0.72,
      metalness: 0.45,
    }),
  );
  const deckMat = track(
    new THREE.MeshStandardMaterial({
      map: deckMap,
      emissive: new THREE.Color(0x66c2ff),
      emissiveMap: deckEmissiveMap,
      emissiveIntensity: 0.55,
      roughness: 0.76,
      metalness: 0.36,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );

  // 91m(X) × 6.4m(Y) × 52m(Z) 船体主箱（甲板顶面精确落在 y = 3.2m）
  const hullGeo = track(new THREE.BoxGeometry(SITE_COORDS.asdsLength, SITE_COORDS.asdsFreeboard, SITE_COORDS.asdsWidth));
  const hullMesh = new THREE.Mesh(hullGeo, hullMat);
  hullMesh.position.y = SITE_COORDS.asdsDeckY - SITE_COORDS.asdsFreeboard * 0.5;
  hullMesh.castShadow = true;
  hullMesh.receiveShadow = true;
  asdsGroup.add(hullMesh);

  // 独立甲板面（抬高 2cm 杜绝与船体顶面 Z-fighting）
  const deckPlaneGeo = track(new THREE.PlaneGeometry(SITE_COORDS.asdsLength - 1.2, SITE_COORDS.asdsWidth - 1.2));
  deckPlaneGeo.rotateX(-Math.PI / 2);
  const deckPlane = new THREE.Mesh(deckPlaneGeo, deckMat);
  deckPlane.position.y = SITE_COORDS.asdsDeckY + 0.02;
  deckPlane.receiveShadow = true;
  asdsGroup.add(deckPlane);

  // 两端防爆墙、发电机集装箱与 4 角定位推进器舱
  const blastWallGeo = track(new THREE.BoxGeometry(1.4, 4.2, 34));
  const blastWallL = new THREE.Mesh(blastWallGeo, darkSteelMat);
  blastWallL.position.set(-40.5, SITE_COORDS.asdsDeckY + 2.1, 0);
  blastWallL.castShadow = true;
  asdsGroup.add(blastWallL);

  const blastWallR = new THREE.Mesh(blastWallGeo, darkSteelMat);
  blastWallR.position.set(40.5, SITE_COORDS.asdsDeckY + 2.1, 0);
  blastWallR.castShadow = true;
  asdsGroup.add(blastWallR);

  const containerGeo = track(new THREE.BoxGeometry(9.5, 3.2, 3.2));
  const containerBlueMat = track(new THREE.MeshStandardMaterial({ color: 0x1e4c7a, roughness: 0.6, metalness: 0.3 }));
  for (let i = 0; i < 2; i++) {
    const box = new THREE.Mesh(containerGeo, i === 0 ? containerBlueMat : whiteSteelMat);
    box.position.set(-34, SITE_COORDS.asdsDeckY + 1.6, i === 0 ? -15 : 15);
    asdsGroup.add(box);
  }

  // 四角导航信标柱 + Alpha 安全暖红柔晕 Sprite（renderOrder 90）
  const beaconTex = track(createBeaconGlowTexture());
  const beaconSpriteMat = track(
    configureAlphaSafeBlending(
      new THREE.SpriteMaterial({
        map: beaconTex,
        color: 0xff4632,
        opacity: 0.9,
      }),
      'additive',
    ),
  );
  const beaconPostGeo = track(new THREE.CylinderGeometry(0.28, 0.34, 4.6, 8));
  const beaconSprites = [];
  const cornerOffsets = [
    [-43.5, -24.2],
    [43.5, -24.2],
    [-43.5, 24.2],
    [43.5, 24.2],
  ];
  for (const [cx, cz] of cornerOffsets) {
    const post = new THREE.Mesh(beaconPostGeo, redSteelMat);
    post.position.set(cx, SITE_COORDS.asdsDeckY + 2.3, cz);
    asdsGroup.add(post);

    const spr = new THREE.Sprite(beaconSpriteMat);
    spr.position.set(cx, SITE_COORDS.asdsDeckY + 4.9, cz);
    spr.scale.set(6.5, 6.5, 1);
    spr.renderOrder = 90;
    asdsGroup.add(spr);
    beaconSprites.push(spr);
  }

  /** 每帧以 Float64 浮动原点更新地球球冠、海面、LC-39A、Strongback 后仰角与 ASDS 摇摆 */
  function update(snap, origin64, timeSec) {
    const altKm = snap.s1AltitudeKm;
    // 地球球冠始终保持在相机正下方 y = -origin64.y，仅平移 UV 世界坐标消除 float32 误差
    earthGroup.position.set(0, -origin64.y, 0);
    earthMat.uniforms.uWorldOriginXZ.value.set(origin64.x, origin64.z);
    earthMat.uniforms.uAltKm.value = altKm;
    earthMat.uniforms.uTime.value = timeSec;
    atmoMat.uniforms.uAltKm.value = altKm;

    // 近场精细海面仅在低空 (< 6 km) 显示，高空无缝交由球冠地球承担
    const showLocalOcean = altKm < 6.5;
    oceanMesh.visible = showLocalOcean;
    if (showLocalOcean) {
      oceanMesh.position.set(0, -origin64.y, 0);
      oceanMat.uniforms.uWorldOffsetXZ.value.set(origin64.x, origin64.z);
      oceanMat.uniforms.uTime.value = timeSec;
    }

    // LC-39A 发射场（超过 35 km 后自动隐藏节省顶点）
    const distPad = Math.hypot(origin64.x, origin64.y, origin64.z);
    padGroup.visible = distPad < 42000;
    if (padGroup.visible) {
      padGroup.position.set(-origin64.x, -origin64.y, -origin64.z);
      strongbackPivot.rotation.x = -(snap.strongbackAngleDeg * Math.PI) / 180;
    }

    // 大西洋 ASDS 无人回收船（位于 X = 48 km，随浪轻柔纵横摇）
    const distAsds = Math.hypot(origin64.x - SITE_COORDS.asdsX, origin64.y, origin64.z - SITE_COORDS.asdsZ);
    asdsGroup.visible = distAsds < 42000;
    if (asdsGroup.visible) {
      const heave = Math.sin(timeSec * 0.9) * 0.16;
      asdsGroup.position.set(
        SITE_COORDS.asdsX - origin64.x,
        heave - origin64.y,
        SITE_COORDS.asdsZ - origin64.z,
      );
      asdsGroup.rotation.z = Math.sin(timeSec * 0.72) * 0.011;
      asdsGroup.rotation.x = Math.cos(timeSec * 0.58) * 0.008;

      // X 靶心与信标闪烁（逼近着陆时微微提亮增强视觉锚点）
      const nearApproach = smoothstep(3200, 300, distAsds);
      deckMat.emissiveIntensity = 0.42 + 0.48 * nearApproach;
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
    update,
    dispose,
  };
}
