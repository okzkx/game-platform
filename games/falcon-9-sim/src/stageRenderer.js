/**
 * L1 对数深度渲染舞台、常驻 5 光源池、离线双 PMREM 反射盒、Alpha 混合辅助与三级金字塔 Bloom 管线
 * 职责边界：提供 configureAlphaSafeBlending 供 L2 渲染模块使用；管理 WebGLRenderer(logarithmicDepthBuffer:true)、
 * 显示空间 0→120 km 四段天幕与克制星空曝光合成、Pass 4 二级 120km 轨道画中画海拔回调及真实目标 PSO 预热。
 */
import * as THREE from 'three';
import { PALETTE, clamp, lerp, smoothstep } from './f9Constants.js';

/**
 * 配置 Alpha 通道保护自定义混合（强制 blendSrcAlpha=Zero, blendDstAlpha=One）
 * @param {THREE.Material} material
 * @param {'additive'|'normal'} mode
 */
export function configureAlphaSafeBlending(material, mode = 'additive') {
  material.transparent = true;
  material.depthWrite = false;
  material.blending = THREE.CustomBlending;
  material.blendEquation = THREE.AddEquation;
  material.blendEquationAlpha = THREE.AddEquation;
  material.blendSrc = THREE.SrcAlphaFactor;
  material.blendDst = mode === 'additive' ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor;
  material.blendSrcAlpha = THREE.ZeroFactor;
  material.blendDstAlpha = THREE.OneFactor;
  return material;
}

function createFullscreenTriangleGeometry() {
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]);
  const uvs = new Float32Array([0, 0, 2, 0, 0, 2]);
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return geo;
}

/** 用纯 Three.js 生成离线 PMREM 棚拍反射贴图（强化箭体圆柱高光带与金属明暗体积感） */
function buildOfflinePmrem(renderer, mode) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const boxScene = new THREE.Scene();

  const roomGeo = new THREE.BoxGeometry(100, 100, 100);
  const roomMat = new THREE.MeshBasicMaterial({
    color: mode === 'ground' ? 0x222933 : 0x02040a,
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
    // 强侧逆柔光条塑造箭体圆柱亮暗交界，低照度暗侧保留体积阴影
    addPanel(32, 68, 0xfff5e4, 5.2, [-46, 18, 22], [0, Math.PI / 2, 0]);
    addPanel(40, 40, 0xd8eeff, 2.2, [0, 48, 0], [Math.PI / 2, 0, 0]);
    addPanel(8, 56, 0x8ec4f0, 1.4, [46, 10, -24], [0, -Math.PI / 2, 0]);
    addPanel(96, 18, 0x6aaee0, 0.9, [0, 6, -48], [0, 0, 0]);
    addPanel(96, 96, 0x111a24, 0.7, [0, -48, 0], [-Math.PI / 2, 0, 0]);
  } else {
    // 深空黑底 + 底部蔚蓝地球反照面 + 锐利太阳圆盘
    addPanel(90, 90, 0x3fa8f5, 0.85, [0, -44, 0], [-Math.PI / 2, 0, 0]);
    addPanel(7, 7, 0xfff8ea, 16.0, [-32, 26, 28], [0.55, -0.78, 0]);
  }

  const rt = pmrem.fromScene(boxScene, 0.035);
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
  renderer.toneMappingExposure = 0.94;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  // 遵循 C04：多 Pass 管线关闭 autoReset，帧首手动 reset 采集真实总 DrawCalls
  renderer.info.autoReset = false;

  const scene = new THREE.Scene();

  const envGroundRT = buildOfflinePmrem(renderer, 'ground');
  const envSpaceRT = buildOfflinePmrem(renderer, 'space');
  scene.environment = envGroundRT.texture;
  scene.environmentIntensity = 0.78;
  let activeEnvMode = 'ground';

  // 常驻 5 光源池（全程零 scene.add/remove，强侧光塑形箭体圆柱明暗交界与塔架投影）
  const sunLight = new THREE.DirectionalLight(0xfff1dc, 3.45);
  sunLight.position.set(-155, 118, 92);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 480;
  sunLight.shadow.camera.left = -64;
  sunLight.shadow.camera.right = 64;
  sunLight.shadow.camera.top = 82;
  sunLight.shadow.camera.bottom = -45;
  sunLight.shadow.bias = -0.0004;
  sunLight.shadow.normalBias = 0.035;
  sunLight.layers.enable(2);
  scene.add(sunLight);
  scene.add(sunLight.target);

  // 环境半球光（地面柔和天光 + 高空自动切换地球冷蓝反照补光，杜绝箭体背光面死黑）
  const hemiLight = new THREE.HemisphereLight(0x88c6ee, 0x2c3c4c, 0.56);
  hemiLight.layers.enable(2);
  scene.add(hemiLight);

  // 高空地球冷蓝反照轮廓光（由下方前侧承接大西洋反光，柔和勾勒一级阴影面体积感）
  const earthBounceLight = new THREE.DirectionalLight(0x4db8ff, 0.001);
  earthBounceLight.position.set(-28, -125, 68);
  earthBounceLight.layers.enable(2);
  scene.add(earthBounceLight);
  scene.add(earthBounceLight.target);

  // 动态引擎暖橙点光源（克制强度与柔和衰减，沿焰轴居中照亮发射台与甲板，严防强背架过曝自发光）
  const enginePointLight = new THREE.PointLight(0xff7a1f, 0.0001, 95, 1.35);
  enginePointLight.position.set(0, 4, 0);
  scene.add(enginePointLight);

  // ASDS 导航信标局部红光
  const asdsBeaconLight = new THREE.PointLight(0xff3b30, 0.0001, 55, 2.0);
  asdsBeaconLight.position.set(0, 10, 0);
  scene.add(asdsBeaconLight);

  const isWebGL2 = renderer.capabilities.isWebGL2;
  const rtParams = {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
  };
  const sceneRT = new THREE.WebGLRenderTarget(1280, 720, {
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

  // Bloom 高光提取（高阈值 1.25 仅作用于尾焰炽白芯与 MVac 红热，绝不糊白箭体或水雾）
  const extractMat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tScene: { value: null },
      uThreshold: { value: 1.28 },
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
        float soft = smoothstep(uThreshold, uThreshold + 0.8, lum);
        vec3 bright = max(vec3(0.0), c.rgb - vec3(uThreshold * 0.84)) * soft;
        gl_FragColor = vec4(bright, 1.0);
      }
    `,
  });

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

  // 显示空间 3D 四段天幕 + 真实曝光逻辑克制星空 + ACES 前景/Bloom 终合成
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
      uSunDir: { value: new THREE.Vector3(-0.68, 0.51, 0.42).normalize() },
      uBloomStrength: { value: 0.3 },
      uExposure: { value: 0.92 },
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

      vec3 linearToSrgb(vec3 c) {
        vec3 lo = c * 12.92;
        vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
        return mix(lo, hi, step(vec3(0.0031308), c));
      }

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

      float screenDither(vec2 fragCoord) {
        return (fract(sin(dot(fragCoord, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
      }

      vec3 evalSkyDisplaySrgb(vec3 dir, float altKm) {
        float elev = clamp(dir.y, -0.35, 1.0);
        float tPos = clamp(elev, 0.0, 1.0);

        vec3 gHoriz = linearToSrgb(uColGroundHoriz);
        vec3 gMid = linearToSrgb(uColGroundMid);
        vec3 gZenith = linearToSrgb(uColGroundZenith);
        vec3 skyGround = mix(gHoriz, gMid, smoothstep(0.0, 0.48, tPos));
        skyGround = mix(skyGround, gZenith, smoothstep(0.32, 0.96, tPos));
        // 地平线上下两侧柔和指数雾带渐变（杜绝 8.8km 平墙硬切，下方延后至 elev<-0.28 再压暗防边缘露暗点）
        float horizBand = exp(-abs(elev) * 14.0) * 0.58;
        skyGround = mix(skyGround, gHoriz, horizBand);
        skyGround = mix(vec3(0.07, 0.19, 0.34), skyGround, smoothstep(-0.32, -0.06, elev));

        vec3 skyStrat = mix(linearToSrgb(uColStratHoriz), linearToSrgb(uColStratZenith), smoothstep(0.0, 0.78, tPos));
        vec3 skyMeso = mix(linearToSrgb(uColMesoHoriz), linearToSrgb(uColMesoZenith), smoothstep(0.0, 0.68, tPos));
        vec3 skySpace = linearToSrgb(uColSpace);

        float w1 = smoothstep(10.0, 24.0, altKm);
        float w2 = smoothstep(40.0, 58.0, altKm);
        float w3 = smoothstep(72.0, 92.0, altKm);
        vec3 sky = mix(skyGround, skyStrat, w1);
        sky = mix(sky, skyMeso, w2);
        sky = mix(sky, skySpace, w3);

        // 太阳柔和散射
        float sunCos = max(dot(dir, uSunDir), 0.0);
        float halo = pow(sunCos, mix(18.0, 140.0, w2)) * mix(0.18, 0.06, w3);
        float disc = smoothstep(0.99945, 0.99985, sunCos) * 0.65;
        sky += vec3(1.0, 0.95, 0.86) * (halo + disc) * smoothstep(-0.04, 0.08, elev);

        // 克制星空曝光：日照地球同框时压暗至 0.22 以下，仅在高天顶深空微弱隐现
        float starVis = smoothstep(48.0, 82.0, altKm) * smoothstep(0.08, 0.36, elev);
        if (starVis > 0.002) {
          vec3 grid = floor(dir * 290.0);
          float rnd = hash31(grid);
          if (rnd > 0.9945) {
            vec3 cellCenter = normalize(grid + 0.5);
            float dist = length(dir - cellCenter) * 290.0;
            float star = smoothstep(0.36, 0.06, dist) * (0.28 + 0.72 * fract(rnd * 97.3));
            vec3 starTint = mix(vec3(0.84, 0.91, 1.0), vec3(1.0, 0.94, 0.86), fract(rnd * 31.7));
            sky += starTint * star * starVis * 0.24;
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

        vec3 bloomMapped = linearToSrgb(acesFilm(max(bloom * uBloomStrength, vec3(0.0))));

        // 能量守恒平滑解预乘合成（safeCov >= 0.25 严防极小 alpha 除零爆白 1px 线，MSAA 地平线零双计零暗点）
        float cov = clamp(fg.a, 0.0, 1.0);
        float safeCov = max(cov, 0.25);
        vec3 surfaceCol = linearToSrgb(acesFilm(max(fg.rgb / safeCov, vec3(0.0)) * uExposure)) * cov;
        vec3 additiveCol = linearToSrgb(acesFilm(max(fg.rgb, vec3(0.0)) * uExposure));
        vec3 fgSurface = mix(additiveCol, surfaceCol, smoothstep(0.01, 0.16, cov));
        vec3 color = skySrgb * (1.0 - cov) + fgSurface + bloomMapped * 0.78;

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

  const _rotView = new THREE.Matrix4();
  const _rotProj = new THREE.Matrix4();
  const _invRotProj = new THREE.Matrix4();

  function resize(nextWidth, nextHeight, forceDpr) {
    width = Math.max(1, Math.floor(nextWidth));
    height = Math.max(1, Math.floor(nextHeight));
    dpr = typeof forceDpr === 'number' ? clamp(forceDpr, 1.0, 1.6) : clamp(window.devicePixelRatio || 1, 1.0, 1.6);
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

  function updateLighting(snap, origin64, engineWorldPos, engineIntensity01, activeCamId, timeSec) {
    const altKm = snap.s1AltitudeKm;
    const highAlt = smoothstep(12.0, 65.0, altKm);
    const spaceMix = smoothstep(38.0, 75.0, altKm);

    const useShadows = altKm < 2.4;
    sunLight.castShadow = useShadows;
    if (useShadows) {
      const anchorX = snap.separated ? 48000.0 : 0.0;
      const anchorY = snap.separated ? 22.0 : 28.0;
      const lx = anchorX - origin64.x;
      const ly = anchorY - origin64.y;
      const lz = 0 - origin64.z;
      sunLight.target.position.set(lx, ly, lz);
      sunLight.position.set(lx - 155, ly + 118, lz + 92);
      sunLight.target.updateMatrixWorld();
    } else {
      sunLight.target.position.set(0, 0, 0);
      sunLight.position.set(-155, 118, 92);
      sunLight.target.updateMatrixWorld();
    }

    // 低空使用天光/地面柔和补光，轨道段平滑切为深空暗顶 + 地球冷蓝反照底光（#26508c）托起箭体阴影面
    const orbitFill = smoothstep(20.0, 56.0, altKm);
    hemiLight.color.setRGB(
      lerp(0.53, 0.06, orbitFill),
      lerp(0.78, 0.11, orbitFill),
      lerp(0.93, 0.20, orbitFill),
    );
    hemiLight.groundColor.setRGB(
      lerp(0.17, 0.15, orbitFill),
      lerp(0.24, 0.34, orbitFill),
      lerp(0.30, 0.58, orbitFill),
    );
    hemiLight.intensity = lerp(0.56, 0.44, orbitFill);

    earthBounceLight.intensity = 0.001 + 0.82 * smoothstep(14.0, 68.0, altKm);
    earthBounceLight.target.position.set(0, 0, 0);
    earthBounceLight.position.set(-28, -125, 68);
    earthBounceLight.target.updateMatrixWorld();

    const wantMode = altKm > 40.0 ? 'space' : 'ground';
    const envFade = 1.0 - smoothstep(34.0, 40.0, altKm) * (1.0 - smoothstep(40.0, 46.0, altKm));
    if (wantMode !== activeEnvMode && Math.abs(altKm - 40.0) < 3.0) {
      activeEnvMode = wantMode;
      scene.environment = activeEnvMode === 'space' ? envSpaceRT.texture : envGroundRT.texture;
    } else if ((altKm < 30.0 && activeEnvMode !== 'ground') || (altKm > 50.0 && activeEnvMode !== 'space')) {
      activeEnvMode = wantMode;
      scene.environment = activeEnvMode === 'space' ? envSpaceRT.texture : envGroundRT.texture;
    }
    scene.environmentIntensity = (activeEnvMode === 'space' ? 0.58 : 0.78) * (0.25 + 0.75 * envFade);

    // 引擎暖橙点光源（限定在 160 cd 并沿喷口轴线居中下移 5m，温柔照亮塔架与甲板而不引发强背架偏置爆白）
    const flicker = 1.0 + 0.07 * Math.sin(timeSec * 138.0) + 0.04 * Math.cos(timeSec * 89.0);
    const nearGroundBoost = 1.0 - smoothstep(1.2, 4.5, altKm);
    const pIntensity = engineIntensity01 > 0.01 ? 160 * engineIntensity01 * nearGroundBoost * flicker : 0.0001;
    enginePointLight.intensity = Math.max(0.0001, pIntensity);
    enginePointLight.position.set(
      engineWorldPos.x - origin64.x,
      Math.max(1.5 - origin64.y, engineWorldPos.y - 5.0 - origin64.y),
      engineWorldPos.z - origin64.z,
    );

    const distToAsds = Math.hypot(origin64.x - 48000.0, origin64.y, origin64.z);
    if (distToAsds < 1400) {
      const pulse = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(timeSec * 6.283));
      asdsBeaconLight.intensity = 220 * pulse;
      asdsBeaconLight.position.set(48000.0 - origin64.x, 9.0 - origin64.y, 0 - origin64.z);
    } else {
      asdsBeaconLight.intensity = 0.0001;
    }

    compositeMat.uniforms.uAltKm.value = altKm;
    compositeMat.uniforms.uExposure.value = 0.92 - 0.05 * spaceMix;
    compositeMat.uniforms.uBloomStrength.value = 0.22 + 0.22 * Math.max(engineIntensity01, highAlt);
    compositeMat.uniforms.uVignette.value = activeCamId === 3 ? 0.2 : 0.03;
  }

  /** 按真实渲染目标执行全父链 PSO 预热：主相机预热 sceneRT，二级画中画预热默认屏幕帧缓冲 */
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

    // 主相机在离屏 HDR sceneRT 目标上预编译线性管线变体
    renderer.setRenderTarget(sceneRT);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, true, true);
    renderer.render(scene, camera);

    // 二级画中画相机在默认屏幕帧缓冲 (null) 预编译 ACES + sRGB 变体，避免分离瞬间卡顿
    renderer.setRenderTarget(null);
    if (pipCamera) {
      renderer.setScissorTest(true);
      renderer.setViewport(0, 0, 128, 72);
      renderer.setScissor(0, 0, 128, 72);
      renderer.setClearColor(0x03060f, 1);
      renderer.clear(true, true, false);
      renderer.render(scene, pipCamera);
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, width, height);
    }
    renderer.setClearColor(0x02040a, 1);
    renderer.clear(true, true, true);

    for (const item of saved) {
      item.node.visible = item.visible;
    }
  }

  function renderFrame(camera, pipConfig, frameMsSample) {
    renderer.info.reset();
    frameCounter += 1;

    if (sunLight.castShadow && (frameCounter % 2 === 1 || frameCounter <= 2)) {
      renderer.shadowMap.needsUpdate = true;
    }

    // Pass 1：主 3D 场景渲染至 MSAA HDR sceneRT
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
      blurMat.uniforms.tInput.value = bloomRTs[i].texture;
      blurMat.uniforms.uDirection.value.set(1, 0);
      blurMat.uniforms.uTexelSize.value.set(1 / bloomRTs[i].width, 1 / bloomRTs[i].height);
      renderer.setRenderTarget(bloomBlurRTs[i]);
      renderer.render(postScene, postCamera);

      blurMat.uniforms.tInput.value = bloomBlurRTs[i].texture;
      blurMat.uniforms.uDirection.value.set(0, 1);
      blurMat.uniforms.uTexelSize.value.set(1 / bloomRTs[i].width, 1 / bloomRTs[i].height);
      renderer.setRenderTarget(bloomRTs[i]);
      renderer.render(postScene, postCamera);
    }

    // Pass 3：显示空间四段天幕 + 前景 ACES 终合成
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

    // Pass 4：二级 Layer 2 3D 画中画（临时切至二级 120km 轨道海拔与地球反照光，绘完立即恢复）
    if (pipConfig && pipConfig.enabled && pipConfig.camera && pipConfig.rect) {
      const { x, y, w, h } = pipConfig.rect;
      if (w >= 40 && h >= 40) {
        const savedBounce = earthBounceLight.intensity;
        if (typeof pipConfig.onBeforeRender === 'function') {
          pipConfig.onBeforeRender();
        }
        earthBounceLight.intensity = 0.72;
        renderer.setScissorTest(true);
        renderer.setViewport(x, y, w, h);
        renderer.setScissor(x, y, w, h);
        renderer.setClearColor(0x030712, 1);
        renderer.clear(true, true, false);
        renderer.render(scene, pipConfig.camera);
        renderer.setScissorTest(false);
        renderer.setViewport(0, 0, width, height);
        earthBounceLight.intensity = savedBounce;
        if (typeof pipConfig.onAfterRender === 'function') {
          pipConfig.onAfterRender();
        }
      }
    }

    lastDrawCalls = renderer.info.render.calls;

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
