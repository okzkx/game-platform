/**
 * L1 对数深度渲染舞台、常驻 5 光源池、离线双 PMREM 反射盒与保 Alpha 三级金字塔 Bloom 管线
 * 职责边界：负责 WebGLRenderer(logarithmicDepthBuffer:true)、显示空间 0→120 km 四段天幕与星空防灰合成、
 * 隔帧太阳阴影、Layer 2 二级入轨画中画渲染、全父链 PSO 预热与完整显存释放。
 */
import * as THREE from 'three';
import { PALETTE, clamp, smoothstep } from './f9Constants.js';

/** 创建全屏单三角形几何体（避免四顶点矩形接缝） */
function createFullscreenTriangleGeometry() {
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]);
  const uvs = new Float32Array([0, 0, 2, 0, 0, 2]);
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return geo;
}

/** 用纯 Three.js 生成离线 PMREM 棚拍反射贴图（零 three/addons 依赖） */
function buildOfflinePmrem(renderer, mode) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const boxScene = new THREE.Scene();

  const roomGeo = new THREE.BoxGeometry(100, 100, 100);
  const roomMat = new THREE.MeshBasicMaterial({
    color: mode === 'ground' ? 0x3d4248 : 0x02040a,
    side: THREE.BackSide,
  });
  boxScene.add(new THREE.Mesh(roomGeo, roomMat));

  const createdGeos = [roomGeo];
  const createdMats = [roomMat];

  const addPanel = (w, h, colorHex, mul, pos, rot) => {
    const g = new THREE.PlaneGeometry(w, h);
    const col = new THREE.Color(colorHex).multiplyScalar(mul);
    const m = new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    boxScene.add(mesh);
    createdGeos.push(g);
    createdMats.push(m);
  };

  if (mode === 'ground') {
    // 顶部柔光灯箱 + 左侧暖光条 + 右侧冷轮廓条 + 四周天色反射带 + 深色地面
    addPanel(46, 46, 0xffffff, 4.2, [0, 48, 0], [Math.PI / 2, 0, 0]);
    addPanel(10, 62, 0xfff1dc, 3.6, [-46, 12, 16], [0, Math.PI / 2, 0]);
    addPanel(10, 62, 0xcfe6ff, 2.4, [46, 12, -16], [0, -Math.PI / 2, 0]);
    addPanel(96, 22, 0x78bce8, 1.35, [0, 6, -48], [0, 0, 0]);
    addPanel(96, 22, 0x78bce8, 1.35, [0, 6, 48], [0, Math.PI, 0]);
    addPanel(96, 96, 0x1a2632, 0.9, [0, -48, 0], [-Math.PI / 2, 0, 0]);
  } else {
    // 太空深黑底 + 底部蔚蓝地球反照面 + 高亮太阳圆盘
    addPanel(92, 92, 0x4db8ff, 0.95, [0, -44, 0], [-Math.PI / 2, 0, 0]);
    addPanel(8, 8, 0xfff8ea, 14.0, [-30, 26, 30], [0.55, -0.78, 0]);
  }

  const rt = pmrem.fromScene(boxScene, 0.04);
  for (const g of createdGeos) g.dispose();
  for (const m of createdMats) m.dispose();
  pmrem.dispose();
  return rt;
}

export function createStageRenderer(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
    logarithmicDepthBuffer: true,
    preserveDrawingBuffer: true,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  // 遵循 C04：多 Pass 管线关闭 autoReset，在每帧帧首手动 reset 采集全帧真实 DrawCalls
  renderer.info.autoReset = false;

  const scene = new THREE.Scene();

  // 离线双套 PMREM 环境反射贴图（地面晴空 / 太空轨道）
  const envGroundRT = buildOfflinePmrem(renderer, 'ground');
  const envSpaceRT = buildOfflinePmrem(renderer, 'space');
  scene.environment = envGroundRT.texture;
  scene.environmentIntensity = 0.85;
  let activeEnvMode = 'ground';

  // 常驻 5 光源池（全程严禁 scene.add/remove 触发 Shader 重编译）
  const sunLight = new THREE.DirectionalLight(0xfff3df, 3.0);
  sunLight.position.set(-140, 115, 120);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 480;
  sunLight.shadow.camera.left = -58;
  sunLight.shadow.camera.right = 58;
  sunLight.shadow.camera.top = 75;
  sunLight.shadow.camera.bottom = -45;
  sunLight.shadow.bias = -0.0004;
  sunLight.shadow.normalBias = 0.035;
  sunLight.layers.enable(2);
  scene.add(sunLight);
  scene.add(sunLight.target);

  const hemiLight = new THREE.HemisphereLight(0x78bce8, 0x344654, 0.62);
  hemiLight.layers.enable(2);
  scene.add(hemiLight);

  // 高空与深空段开启的地球冷蓝漫反光托底，分离箭体暗面与深空背景
  const earthBounceLight = new THREE.DirectionalLight(0x4db8ff, 0.001);
  earthBounceLight.position.set(40, -140, -50);
  earthBounceLight.layers.enable(2);
  scene.add(earthBounceLight);
  scene.add(earthBounceLight.target);

  // 动态引擎暖橙点光源（在发射台与 ASDS 回收近场实时照亮塔架、水雾与甲板）
  const enginePointLight = new THREE.PointLight(0xff9438, 0.0001, 360, 1.85);
  enginePointLight.position.set(0, 4, 0);
  scene.add(enginePointLight);

  // 无人回收船信标暖红常驻点光（随距离激活，不增删光源）
  const asdsBeaconLight = new THREE.PointLight(0xff4a32, 0.0001, 75, 1.8);
  asdsBeaconLight.position.set(0, 10, 0);
  scene.add(asdsBeaconLight);

  // 离屏主目标 + 三级金字塔 Bloom 管线（全屏单三角形）
  const isWebGL2 = renderer.capabilities.isWebGL2;
  const rtParams = {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
  };
  let sceneRT = new THREE.WebGLRenderTarget(1280, 720, {
    ...rtParams,
    samples: isWebGL2 ? 4 : 0,
    depthBuffer: true,
  });
  const bloomRTs = [
    new THREE.WebGLRenderTarget(640, 360, { ...rtParams, depthBuffer: false }),
    new THREE.WebGLRenderTarget(320, 180, { ...rtParams, depthBuffer: false }),
    new THREE.WebGLRenderTarget(160, 90, { ...rtParams, depthBuffer: false }),
  ];
  const bloomBlurRTs = [
    new THREE.WebGLRenderTarget(640, 360, { ...rtParams, depthBuffer: false }),
    new THREE.WebGLRenderTarget(320, 180, { ...rtParams, depthBuffer: false }),
    new THREE.WebGLRenderTarget(160, 90, { ...rtParams, depthBuffer: false }),
  ];

  const postScene = new THREE.Scene();
  const postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quadGeo = createFullscreenTriangleGeometry();

  // Bloom 亮部提取（仅提取超出阈值的炽白尾焰/MVac 红热/信标，绝不污染晴空）
  const extractMat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tScene: { value: null },
      uThreshold: { value: 1.08 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D tScene;
      uniform float uThreshold;
      varying vec2 vUv;
      void main() {
        vec4 c = texture2D(tScene, vUv);
        float lum = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
        float soft = smoothstep(uThreshold, uThreshold + 0.65, lum);
        vec3 bright = max(vec3(0.0), c.rgb - vec3(uThreshold * 0.78)) * soft;
        gl_FragColor = vec4(bright, 1.0);
      }
    `,
  });

  // 9 抽头可分离高斯模糊（兼任降采样滤波）
  const blurMat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tInput: { value: null },
      uDirection: { value: new THREE.Vector2(1, 0) },
      uTexelSize: { value: new THREE.Vector2(1 / 640, 1 / 360) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D tInput;
      uniform vec2 uDirection;
      uniform vec2 uTexelSize;
      varying vec2 vUv;
      void main() {
        vec2 stepUv = uDirection * uTexelSize;
        vec3 sum = texture2D(tInput, vUv).rgb * 0.227027;
        sum += texture2D(tInput, vUv + stepUv * 1.384615).rgb * 0.316216;
        sum += texture2D(tInput, vUv - stepUv * 1.384615).rgb * 0.316216;
        sum += texture2D(tInput, vUv + stepUv * 3.230769).rgb * 0.070270;
        sum += texture2D(tInput, vUv - stepUv * 3.230769).rgb * 0.070270;
        gl_FragColor = vec4(sum, 1.0);
      }
    `,
  });

  // 显示空间 3D 四段天幕 + 星空 + ACES 前景/Bloom 终合成（彻底根除晴空压灰与加色暗边）
  const compositeMat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tScene: { value: null },
      tBloom0: { value: bloomRTs[0].texture },
      tBloom1: { value: bloomRTs[1].texture },
      tBloom2: { value: bloomRTs[2].texture },
      uInvRotProj: { value: new THREE.Matrix4() },
      uAltKm: { value: 0.0 },
      uSunDir: { value: new THREE.Vector3(-0.62, 0.52, 0.58).normalize() },
      uBloomStrength: { value: 0.36 },
      uExposure: { value: 1.0 },
      uVignette: { value: 0.0 },
      uColGroundZenith: { value: new THREE.Color(PALETTE.skyGroundZenith) },
      uColGroundMid: { value: new THREE.Color(PALETTE.skyGroundMid) },
      uColGroundHoriz: { value: new THREE.Color(PALETTE.skyGroundHorizon) },
      uColStratZenith: { value: new THREE.Color(PALETTE.skyStratZenith) },
      uColStratHoriz: { value: new THREE.Color(PALETTE.skyStratHorizon) },
      uColMesoZenith: { value: new THREE.Color(PALETTE.skyMesoZenith) },
      uColMesoHoriz: { value: new THREE.Color(PALETTE.skyMesoHorizon) },
      uColSpace: { value: new THREE.Color(PALETTE.skySpaceZenith) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D tScene;
      uniform sampler2D tBloom0;
      uniform sampler2D tBloom1;
      uniform sampler2D tBloom2;
      uniform mat4 uInvRotProj;
      uniform float uAltKm;
      uniform vec3 uSunDir;
      uniform float uBloomStrength;
      uniform float uExposure;
      uniform float uVignette;
      uniform vec3 uColGroundZenith;
      uniform vec3 uColGroundMid;
      uniform vec3 uColGroundHoriz;
      uniform vec3 uColStratZenith;
      uniform vec3 uColStratHoriz;
      uniform vec3 uColMesoZenith;
      uniform vec3 uColMesoHoriz;
      uniform vec3 uColSpace;
      varying vec2 vUv;

      // 线性转 sRGB 显示空间
      vec3 linearToSrgb(vec3 c) {
        vec3 lo = c * 12.92;
        vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
        return mix(lo, hi, step(vec3(0.0031308), c));
      }

      // ACES Filmic 色调映射（仅作用于 3D 实体与发光体，严禁压灰地面晴空）
      vec3 acesFilm(vec3 x) {
        const float a = 2.51;
        const float b = 0.03;
        const float c = 2.43;
        const float d = 0.59;
        const float e = 0.14;
        return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
      }

      float hash31(vec3 p) {
        p = fract(p * 0.1031);
        p += dot(p, p.yzx + 33.33);
        return fract((p.x + p.y) * p.z);
      }

      // 8-bit 防色带微抖动
      float screenDither(vec2 fragCoord) {
        return (fract(sin(dot(fragCoord, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
      }

      // 四段海拔显示空间天幕（HEX 色值直出 sRGB，保证 0-15km 海滨晴空明澈）
      vec3 evalSkyDisplaySrgb(vec3 dir, float altKm) {
        float elev = clamp(dir.y, -0.35, 1.0);
        float tPos = clamp(elev, 0.0, 1.0);

        // 0-15 km：#d9edf7 -> #78bce8(30度) -> #1b68c4
        vec3 gHoriz = linearToSrgb(uColGroundHoriz);
        vec3 gMid = linearToSrgb(uColGroundMid);
        vec3 gZenith = linearToSrgb(uColGroundZenith);
        vec3 skyGround = mix(gHoriz, gMid, smoothstep(0.0, 0.48, tPos));
        skyGround = mix(skyGround, gZenith, smoothstep(0.32, 0.96, tPos));
        // 地平以下过渡为远海深蓝灰，避免未覆盖边缘发白
        skyGround = mix(vec3(0.11, 0.25, 0.42), skyGround, smoothstep(-0.18, 0.02, elev));

        // 15-45 km 平流层：#16488f -> #0a2458
        vec3 skyStrat = mix(linearToSrgb(uColStratHoriz), linearToSrgb(uColStratZenith), smoothstep(0.0, 0.78, tPos));

        // 45-80 km 临近空间：#0c1e3d -> #050a18
        vec3 skyMeso = mix(linearToSrgb(uColMesoHoriz), linearToSrgb(uColMesoZenith), smoothstep(0.0, 0.68, tPos));

        // 80-120 km 近地深空：#02040a
        vec3 skySpace = linearToSrgb(uColSpace);

        float w1 = smoothstep(8.0, 22.0, altKm);
        float w2 = smoothstep(38.0, 56.0, altKm);
        float w3 = smoothstep(72.0, 92.0, altKm);
        vec3 sky = mix(skyGround, skyStrat, w1);
        sky = mix(sky, skyMeso, w2);
        sky = mix(sky, skySpace, w3);

        // 克制大气太阳光晕（随高度上升收窄）
        float sunCos = max(dot(dir, uSunDir), 0.0);
        float halo = pow(sunCos, mix(18.0, 140.0, w2)) * mix(0.22, 0.08, w3);
        float disc = smoothstep(0.99945, 0.99985, sunCos) * 0.75;
        sky += vec3(1.0, 0.95, 0.86) * (halo + disc) * smoothstep(-0.04, 0.08, elev);

        // 45-120 km 高空 3D 球面星幕（极细微点状繁星，严禁夸张银河）
        float starVis = smoothstep(42.0, 78.0, altKm) * smoothstep(-0.12, 0.08, elev);
        if (starVis > 0.002) {
          vec3 grid = floor(dir * 260.0);
          float rnd = hash31(grid);
          if (rnd > 0.991) {
            vec3 cellCenter = normalize(grid + 0.5);
            float dist = length(dir - cellCenter) * 260.0;
            float star = smoothstep(0.42, 0.06, dist) * (0.35 + 0.65 * fract(rnd * 97.3));
            vec3 starTint = mix(vec3(0.84, 0.91, 1.0), vec3(1.0, 0.93, 0.82), fract(rnd * 31.7));
            sky += starTint * star * starVis * 0.92;
          }
        }
        return sky;
      }

      void main() {
        vec2 ndc = vUv * 2.0 - 1.0;
        vec4 worldRay = uInvRotProj * vec4(ndc, 1.0, 1.0);
        vec3 viewDir = normalize(worldRay.xyz / max(abs(worldRay.w), 1e-5));

        vec3 skySrgb = evalSkyDisplaySrgb(viewDir, uAltKm);

        vec4 fg = texture2D(tScene, vUv);
        vec3 bloom = texture2D(tBloom0, vUv).rgb * 0.42
                   + texture2D(tBloom1, vUv).rgb * 0.36
                   + texture2D(tBloom2, vUv).rgb * 0.22;

        // 仅对前景线性 HDR 与 Bloom 应用 ACES，保持显示空间天空精确色相
        vec3 fgMapped = linearToSrgb(acesFilm(max(fg.rgb, vec3(0.0)) * uExposure));
        vec3 bloomMapped = linearToSrgb(acesFilm(max(bloom * uBloomStrength, vec3(0.0))));

        // fg.a 为不透明与半透明雾覆盖度；纯加色尾焰在背景区保持 fg.a=0 并线性叠亮
        float cov = clamp(fg.a, 0.0, 1.0);
        vec3 additiveLight = fgMapped * (1.0 - cov);
        vec3 color = skySrgb * (1.0 - cov) + fgMapped * cov + additiveLight * 0.92 + bloomMapped * 0.85;

        // 3 号箭体工程相机暗角质感
        if (uVignette > 0.001) {
          float d2 = dot(ndc * vec2(1.0, 0.82), ndc * vec2(1.0, 0.82));
          color *= 1.0 - smoothstep(0.45, 1.55, d2) * uVignette;
        }

        color += screenDither(gl_FragCoord.xy);
        gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
      }
    `,
  });

  const postQuad = new THREE.Mesh(quadGeo, compositeMat);
  postQuad.frustumCulled = false;
  postScene.add(postQuad);

  let width = 1280;
  let height = 720;
  let dpr = Math.min(1.6, window.devicePixelRatio || 1);
  let frameCounter = 0;
  let lastDrawCalls = 0;
  let smoothedMs = 16.6;

  // 复用的矩阵与向量（热循环零 GC）
  const _rotView = new THREE.Matrix4();
  const _rotProj = new THREE.Matrix4();
  const _invRotProj = new THREE.Matrix4();

  function resize(nextWidth, nextHeight, forceDpr) {
    width = Math.max(1, Math.floor(nextWidth));
    height = Math.max(1, Math.floor(nextHeight));
    if (typeof forceDpr === 'number') {
      dpr = clamp(forceDpr, 1.0, 1.6);
    } else {
      dpr = clamp(window.devicePixelRatio || 1, 1.0, 1.6);
    }
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    const rw = Math.max(2, Math.floor(width * dpr));
    const rh = Math.max(2, Math.floor(height * dpr));
    sceneRT.setSize(rw, rh);
    for (let i = 0; i < 3; i++) {
      const bw = Math.max(2, rw >> (i + 1));
      const bh = Math.max(2, rh >> (i + 1));
      bloomRTs[i].setSize(bw, bh);
      bloomBlurRTs[i].setSize(bw, bh);
    }
  }

  /** 根据当前海拔、引擎状态与机位动态调节常驻 5 光源与 PMREM */
  function updateLighting(snap, origin64, engineWorldPos, engineIntensity01, activeCamId, timeSec) {
    const altKm = snap.s1AltitudeKm;
    const highAlt = smoothstep(12.0, 65.0, altKm);
    const spaceMix = smoothstep(38.0, 75.0, altKm);

    // 太阳与阴影锚点随地面任务阶段锁定发射台或 ASDS，高空关闭阴影节省 GPU
    const useShadows = altKm < 2.4;
    sunLight.castShadow = useShadows;
    if (useShadows) {
      const anchorX = snap.separated ? 48000.0 : 0.0;
      const anchorY = snap.separated ? 22.0 : 28.0;
      const lx = anchorX - origin64.x;
      const ly = anchorY - origin64.y;
      const lz = 0 - origin64.z;
      sunLight.target.position.set(lx, ly, lz);
      sunLight.position.set(lx - 140, ly + 115, lz + 120);
      sunLight.target.updateMatrixWorld();
    } else {
      sunLight.target.position.set(0, 0, 0);
      sunLight.position.set(-140, 115, 120);
      sunLight.target.updateMatrixWorld();
    }

    // 半球天光随高度退出，地球冷蓝漫反光随高度升起照亮箭体暗面
    hemiLight.intensity = 0.62 * (1.0 - smoothstep(0.0, 32.0, altKm));
    earthBounceLight.intensity = 0.001 + 0.68 * smoothstep(14.0, 72.0, altKm);
    earthBounceLight.target.position.set(0, 0, 0);
    earthBounceLight.position.set(35, -140, -45);
    earthBounceLight.target.updateMatrixWorld();

    // 离线双 PMREM 静默平滑切换（35–45 km 过渡区间降强切换无跳变）
    const wantMode = altKm > 40.0 ? 'space' : 'ground';
    const envFade = 1.0 - smoothstep(34.0, 40.0, altKm) * (1.0 - smoothstep(40.0, 46.0, altKm));
    if (wantMode !== activeEnvMode && Math.abs(altKm - 40.0) < 3.0) {
      activeEnvMode = wantMode;
      scene.environment = activeEnvMode === 'space' ? envSpaceRT.texture : envGroundRT.texture;
    } else if ((altKm < 30.0 && activeEnvMode !== 'ground') || (altKm > 50.0 && activeEnvMode !== 'space')) {
      activeEnvMode = wantMode;
      scene.environment = activeEnvMode === 'space' ? envSpaceRT.texture : envGroundRT.texture;
    }
    scene.environmentIntensity = (activeEnvMode === 'space' ? 0.62 : 0.85) * (0.25 + 0.75 * envFade);

    // 引擎暖橙动态点光（22 Hz 轻微摇曳，照亮发射塔与 ASDS 甲板）
    const flicker = 1.0 + 0.08 * Math.sin(timeSec * 138.0) + 0.05 * Math.cos(timeSec * 89.0);
    const nearGroundBoost = 1.0 - smoothstep(1.2, 4.5, altKm);
    const pIntensity = engineIntensity01 > 0.01 ? 18000 * engineIntensity01 * nearGroundBoost * flicker : 0.0001;
    enginePointLight.intensity = Math.max(0.0001, pIntensity);
    enginePointLight.position.set(
      engineWorldPos.x - origin64.x,
      engineWorldPos.y - origin64.y,
      engineWorldPos.z - origin64.z,
    );

    // ASDS 导航信标点光（靠近回收船时按 1 Hz 脉冲亮起）
    const distToAsds = Math.hypot(origin64.x - 48000.0, origin64.y, origin64.z);
    if (distToAsds < 1400) {
      const pulse = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(timeSec * 6.283));
      asdsBeaconLight.intensity = 420 * pulse;
      asdsBeaconLight.position.set(48000.0 - origin64.x, 12.0 - origin64.y, 0 - origin64.z);
    } else {
      asdsBeaconLight.intensity = 0.0001;
    }

    // 终合成天幕与 Bloom 参数（地面晴空极克制泛光，高空/点火突出火光与大气边）
    compositeMat.uniforms.uAltKm.value = altKm;
    compositeMat.uniforms.uExposure.value = 1.0 - 0.05 * spaceMix;
    compositeMat.uniforms.uBloomStrength.value = 0.24 + 0.24 * Math.max(engineIntensity01, highAlt);
    compositeMat.uniforms.uVignette.value = activeCamId === 3 ? 0.24 : 0.04;
  }

  /** 启动全父链穿透 PSO 预热，彻底消除点火、云锥、分离与着陆首帧卡顿 */
  function warmupPipeline(camera, pipCamera, warmupNodes) {
    const saved = [];
    for (const node of warmupNodes) {
      let cur = node;
      while (cur) {
        if (!saved.some((item) => item.node === cur)) {
          saved.push({ node: cur, visible: cur.visible });
        }
        cur.visible = true;
        cur = cur.parent;
      }
    }

    renderer.compile(scene, camera);
    renderer.setRenderTarget(sceneRT);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, true, true);
    renderer.render(scene, camera);
    if (pipCamera) {
      renderer.render(scene, pipCamera);
    }
    renderer.setRenderTarget(null);

    for (const item of saved) {
      item.node.visible = item.visible;
    }
  }

  /** 执行单帧完整多 Pass 渲染（阴影隔帧刷新 + 主场景 + 3 级 Bloom + 天幕终合成 + 可选二级画中画） */
  function renderFrame(camera, pipConfig, frameMsSample) {
    renderer.info.reset();
    frameCounter += 1;

    // 隔帧更新太阳阴影，兼顾 2048 柔影清晰度与 60+ FPS 预算
    if (sunLight.castShadow && (frameCounter % 2 === 1 || frameCounter <= 2)) {
      renderer.shadowMap.needsUpdate = true;
    }

    // Pass 1：主 3D 场景渲染至 MSAA HDR 目标（透明清屏保 Alpha）
    renderer.setRenderTarget(sceneRT);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, true, true);
    renderer.render(scene, camera);

    // Pass 2：三级金字塔 Bloom 提取与可分离高斯模糊
    postQuad.material = extractMat;
    extractMat.uniforms.tScene.value = sceneRT.texture;
    renderer.setRenderTarget(bloomRTs[0]);
    renderer.render(postScene, postCamera);

    postQuad.material = blurMat;
    for (let i = 0; i < 3; i++) {
      if (i > 0) {
        blurMat.uniforms.tInput.value = bloomRTs[i - 1].texture;
        blurMat.uniforms.uDirection.value.set(0, 0);
        blurMat.uniforms.uTexelSize.value.set(1 / bloomRTs[i - 1].width, 1 / bloomRTs[i - 1].height);
        renderer.setRenderTarget(bloomRTs[i]);
        renderer.render(postScene, postCamera);
      }
      // 水平模糊
      blurMat.uniforms.tInput.value = bloomRTs[i].texture;
      blurMat.uniforms.uDirection.value.set(1, 0);
      blurMat.uniforms.uTexelSize.value.set(1 / bloomRTs[i].width, 1 / bloomRTs[i].height);
      renderer.setRenderTarget(bloomBlurRTs[i]);
      renderer.render(postScene, postCamera);
      // 垂直模糊
      blurMat.uniforms.tInput.value = bloomBlurRTs[i].texture;
      blurMat.uniforms.uDirection.value.set(0, 1);
      blurMat.uniforms.uTexelSize.value.set(1 / bloomRTs[i].width, 1 / bloomRTs[i].height);
      renderer.setRenderTarget(bloomRTs[i]);
      renderer.render(postScene, postCamera);
    }

    // Pass 3：去平移逆视图投影重建 3D 视线方向，在显示空间直出四段晴空/深空与前景终合成
    _rotView.copy(camera.matrixWorldInverse);
    _rotView.setPosition(0, 0, 0);
    _rotProj.multiplyMatrices(camera.projectionMatrix, _rotView);
    _invRotProj.copy(_rotProj).invert();
    compositeMat.uniforms.tScene.value = sceneRT.texture;
    compositeMat.uniforms.uInvRotProj.value.copy(_invRotProj);

    postQuad.material = compositeMat;
    renderer.setRenderTarget(null);
    renderer.setViewport(0, 0, width, height);
    renderer.setScissorTest(false);
    renderer.render(postScene, postCamera);

    // Pass 4：二级分离后在 4 号机位右上角直绘真实 3D 二级入轨画中画（Layer 2，支持一键截屏同框）
    if (pipConfig && pipConfig.enabled && pipConfig.camera && pipConfig.rect) {
      const { x, y, w, h } = pipConfig.rect;
      if (w >= 40 && h >= 40) {
        renderer.setScissorTest(true);
        renderer.setViewport(x, y, w, h);
        renderer.setScissor(x, y, w, h);
        renderer.setClearColor(0x03060f, 1);
        renderer.clear(true, true, false);
        renderer.render(scene, pipConfig.camera);
        renderer.setScissorTest(false);
        renderer.setViewport(0, 0, width, height);
      }
    }

    lastDrawCalls = renderer.info.render.calls;

    // 温和自适应 DPR（高负载保护 60 FPS，平稳时保持清晰度）
    if (typeof frameMsSample === 'number' && frameMsSample > 0) {
      smoothedMs = smoothedMs * 0.94 + frameMsSample * 0.06;
      if (frameCounter % 90 === 0) {
        const targetCap = clamp(window.devicePixelRatio || 1, 1.0, 1.6);
        if (smoothedMs > 24 && dpr > 1.05) {
          resize(width, height, Math.max(1.0, dpr - 0.15));
        } else if (smoothedMs < 13 && dpr < targetCap - 0.08) {
          resize(width, height, Math.min(targetCap, dpr + 0.1));
        }
      }
    }
  }

  function dispose() {
    sceneRT.dispose();
    for (let i = 0; i < 3; i++) {
      bloomRTs[i].dispose();
      bloomBlurRTs[i].dispose();
    }
    envGroundRT.dispose();
    envSpaceRT.dispose();
    quadGeo.dispose();
    extractMat.dispose();
    blurMat.dispose();
    compositeMat.dispose();
    if (sunLight.shadow && sunLight.shadow.map) {
      sunLight.shadow.map.dispose();
    }
    renderer.dispose();
  }

  return {
    renderer,
    scene,
    lights: {
      sunLight,
      hemiLight,
      earthBounceLight,
      enginePointLight,
      asdsBeaconLight,
    },
    resize,
    updateLighting,
    warmupPipeline,
    renderFrame,
    getDrawCalls: () => lastDrawCalls,
    getSize: () => ({ width, height, dpr }),
    dispose,
  };
}
