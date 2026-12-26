/**
 * L1 渲染器、离线双氛围 PMREM 棚拍盒、常驻零重编译光源、多模态相机与保 Alpha 四级金字塔 Bloom 后期管线
 * 职责边界：独占 WebGLRenderer、后处理 RenderTarget、显示空间晴空/星夜直出合成与启动 PSO 预热。
 */
import * as THREE from 'three';
import { clamp, expDampFactor, lerp } from './mathSpline.js';

const FULLSCREEN_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

/** 亮度软膝阈值提取（仅取 RGB，不污染 Alpha） */
const PREFILTER_FRAG = /* glsl */ `
  uniform sampler2D tScene;
  uniform float uThreshold;
  uniform float uKnee;
  varying vec2 vUv;
  void main() {
    vec3 col = max(texture2D(tScene, vUv).rgb, vec3(0.0));
    float br = max(col.r, max(col.g, col.b));
    float rq = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
    rq = (rq * rq) / max(4.0 * uKnee, 1e-5);
    float contrib = max(rq, br - uThreshold) / max(br, 1e-5);
    gl_FragColor = vec4(col * contrib, 1.0);
  }
`;

/** 5 采样柔和降采样 */
const DOWNSAMPLE_FRAG = /* glsl */ `
  uniform sampler2D tInput;
  uniform vec2 uTexelSize;
  varying vec2 vUv;
  void main() {
    vec2 o = uTexelSize;
    vec3 c = texture2D(tInput, vUv).rgb * 0.40;
    c += texture2D(tInput, vUv + vec2( o.x,  o.y)).rgb * 0.15;
    c += texture2D(tInput, vUv + vec2(-o.x,  o.y)).rgb * 0.15;
    c += texture2D(tInput, vUv + vec2( o.x, -o.y)).rgb * 0.15;
    c += texture2D(tInput, vUv + vec2(-o.x, -o.y)).rgb * 0.15;
    gl_FragColor = vec4(c, 1.0);
  }
`;

/** 3x3 Tent 升采样叠加 */
const UPSAMPLE_FRAG = /* glsl */ `
  uniform sampler2D tLow;
  uniform sampler2D tHigh;
  uniform vec2 uTexelSize;
  uniform float uRadius;
  varying vec2 vUv;
  void main() {
    vec2 o = uTexelSize * uRadius;
    vec3 low = texture2D(tLow, vUv).rgb * 0.25;
    low += (texture2D(tLow, vUv + vec2( o.x, 0.0)).rgb +
            texture2D(tLow, vUv + vec2(-o.x, 0.0)).rgb +
            texture2D(tLow, vUv + vec2(0.0,  o.y)).rgb +
            texture2D(tLow, vUv + vec2(0.0, -o.y)).rgb) * 0.125;
    low += (texture2D(tLow, vUv + vec2( o.x,  o.y)).rgb +
            texture2D(tLow, vUv + vec2(-o.x,  o.y)).rgb +
            texture2D(tLow, vUv + vec2( o.x, -o.y)).rgb +
            texture2D(tLow, vUv + vec2(-o.x, -o.y)).rgb) * 0.0625;
    vec3 high = texture2D(tHigh, vUv).rgb;
    gl_FragColor = vec4(high + low, 1.0);
  }
`;

/**
 * 终合成着色器：
 * 1) 晴空/星夜背景直接在 sRGB 显示空间计算（绕过 ACES 防止浅晴空压灰发泥）；
 * 2) 仅对三维前景 RGB + 金字塔 Bloom 执行 ACESFilmic 色调映射与线性→sRGB；
 * 3) 加色特效保持 sceneRT.a 不变，透明背景上方发光粒子与天空叠加零黑边/零挖洞。
 */
const COMPOSITE_FRAG = /* glsl */ `
  uniform sampler2D tScene;
  uniform sampler2D tBloom;
  uniform float uNightMix;
  uniform float uBloomStrength;
  uniform float uExposure;
  uniform float uTime;
  uniform vec3 uCamForward;
  uniform vec3 uCamRight;
  uniform vec3 uCamUp;
  uniform float uTanHalfFov;
  uniform float uAspect;
  varying vec2 vUv;

  float hash21(vec2 p) {
    p = fract(p * vec2(234.34, 435.345));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
  }

  float smoothNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  vec3 acesFilm(vec3 x) {
    const float a = 2.51;
    const float b = 0.03;
    const float c = 2.43;
    const float d = 0.59;
    const float e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
  }

  vec3 linearToSrgb(vec3 c) {
    vec3 lo = c * 12.92;
    vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
    return mix(lo, hi, step(vec3(0.0031308), c));
  }

  vec3 computeDaySky(vec3 dir) {
    // 棕榈海湾三段显示空间晴空渐变：#2484e6 -> #6cc2f2 -> #cdeaf7（地平线清澈通透不发奶白）
    float elev = clamp(dir.y * 1.18 + 0.06, 0.0, 1.0);
    vec3 horizon = vec3(0.8039, 0.9176, 0.9686);
    vec3 midSky = vec3(0.4235, 0.7608, 0.9490);
    vec3 zenith = vec3(0.1412, 0.5176, 0.9020);
    vec3 sky = elev < 0.45
      ? mix(horizon, midSky, smoothstep(0.0, 0.45, elev))
      : mix(midSky, zenith, smoothstep(0.45, 1.0, elev));

    // 柔和热带暖阳圆盘与光晕
    vec3 sunDir = normalize(vec3(0.54, 0.52, -0.66));
    float sunDot = max(dot(dir, sunDir), 0.0);
    sky += vec3(1.0, 0.95, 0.82) * pow(sunDot, 120.0) * 0.55;
    sky += vec3(1.0, 0.90, 0.72) * pow(sunDot, 9.0) * 0.14;

    // 远景蓬松晴云（仅在高空轻盈点缀，保持 65% 以上通透留白）
    if (dir.y > 0.05) {
      vec2 cloudUv = dir.xz / (dir.y + 0.22) * 1.45 + vec2(uTime * 0.008, -uTime * 0.004);
      float n1 = smoothNoise(cloudUv);
      float n2 = smoothNoise(cloudUv * 2.3 + 4.7);
      float cloud = smoothstep(0.60, 0.84, n1 * 0.65 + n2 * 0.35) * smoothstep(0.05, 0.25, dir.y) * smoothstep(0.85, 0.35, dir.y);
      sky = mix(sky, vec3(0.99, 0.98, 0.95), cloud * 0.52);
    }
    return clamp(sky, 0.0, 1.0);
  }

  vec3 computeNightSky(vec3 dir) {
    // 霓虹天际显示空间星夜渐变：#1b1038 -> #0e0a24 -> #060612
    float elev = clamp(dir.y * 1.15 + 0.05, 0.0, 1.0);
    vec3 horizon = vec3(0.0235, 0.0235, 0.0706);
    vec3 midNight = vec3(0.0549, 0.0392, 0.1412);
    vec3 zenith = vec3(0.1059, 0.0627, 0.2196);
    vec3 sky = elev < 0.42
      ? mix(horizon, midNight, smoothstep(0.0, 0.42, elev))
      : mix(midNight, zenith, smoothstep(0.42, 1.0, elev));

    // 地平线合成波洋红/电青远景大气辉光
    float band = exp(-abs(dir.y - 0.02) * 11.5);
    float az = 0.5 + 0.5 * sin(atan(dir.x, dir.z) * 2.0 + 0.6);
    vec3 synthGlow = mix(vec3(0.17, 0.85, 0.90), vec3(0.98, 0.22, 0.60), az);
    sky += synthGlow * band * 0.18;

    // 清晰锐利星点（#cfd8ff，单元格内亚像素圆形针尖星芒，杜绝方格块）
    if (dir.y > 0.05) {
      vec2 starUv = vec2(atan(dir.x, dir.z) * 42.0, dir.y * 84.0);
      vec2 cell = floor(starUv);
      vec2 f = fract(starUv);
      float r = hash21(cell);
      if (r > 0.94) {
        vec2 offset = vec2(hash21(cell + 13.7), hash21(cell + 29.3)) * 0.68 + 0.16;
        float d = length(f - offset);
        float star = smoothstep(0.11, 0.015, d);
        float twinkle = 0.58 + 0.42 * sin(uTime * (2.0 + r * 4.5) + r * 70.0);
        sky += vec3(0.81, 0.85, 1.0) * star * twinkle * smoothstep(0.05, 0.22, dir.y) * 0.9;
      }
    }
    return clamp(sky, 0.0, 1.0);
  }

  void main() {
    vec2 ndc = vUv * 2.0 - 1.0;
    vec3 rayDir = normalize(
      uCamForward +
      uCamRight * (ndc.x * uAspect * uTanHalfFov) +
      uCamUp * (ndc.y * uTanHalfFov)
    );

    vec3 skyDay = computeDaySky(rayDir);
    vec3 skyNight = computeNightSky(rayDir);
    vec3 skySrgb = mix(skyDay, skyNight, uNightMix);

    vec4 sceneTex = texture2D(tScene, vUv);
    vec3 bloomRgb = texture2D(tBloom, vUv).rgb * uBloomStrength;
    float fgAlpha = clamp(sceneTex.a, 0.0, 1.0);

    vec3 fgLinear = max(sceneTex.rgb, vec3(0.0)) + bloomRgb;
    vec3 fgSrgb = linearToSrgb(acesFilm(fgLinear * uExposure));

    vec3 finalColor = clamp(skySrgb * (1.0 - fgAlpha) + fgSrgb, 0.0, 1.0);
    gl_FragColor = vec4(finalColor, 1.0);
  }
`;

/** 离线程序化棚拍环境盒（PMREM）：白昼双顶灯柔光条 / 夜景电青+洋红线高光 */
function buildStudioPmrem(renderer, isNight) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const studio = new THREE.Scene();

  const shellGeo = new THREE.BoxGeometry(20, 12, 20);
  const shellMat = new THREE.MeshBasicMaterial({
    color: isNight ? 0x0c0a1e : 0x9fc9e8,
    side: THREE.BackSide,
  });
  studio.add(new THREE.Mesh(shellGeo, shellMat));

  const panels = [];
  const addPanel = (w, h, color, mult, pos, rot) => {
    const g = new THREE.PlaneGeometry(w, h);
    const c = new THREE.Color(color).multiplyScalar(mult);
    const m = new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    studio.add(mesh);
    panels.push({ g, m });
  };

  if (!isNight) {
    // 日景棚：两条清晰顶部条形柔光 + 右后暖主光 + 左侧冷补 + 轮廓灯 + 沙地反弹
    addPanel(14, 1.2, 0xffffff, 6.0, [0, 5.8, -2.5], [Math.PI / 2, 0, 0]);
    addPanel(14, 1.2, 0xffffff, 6.0, [0, 5.8, 2.5], [Math.PI / 2, 0, 0]);
    addPanel(6, 4, 0xfff1dc, 4.5, [6.8, 3.0, -6.2], [0, -Math.PI / 4, 0]);
    addPanel(4, 4, 0xcfe8ff, 1.8, [-9.2, 1.5, 0], [0, Math.PI / 2, 0]);
    addPanel(8, 1.0, 0xffffff, 2.5, [0, 2.4, 9.2], [0, Math.PI, 0]);
    addPanel(20, 20, 0xe8cf9a, 0.8, [0, -5.8, 0], [-Math.PI / 2, 0, 0]);
  } else {
    // 夜景棚：柔和顶冷光 + 电青与洋红双色线高光 + 深蓝高架地面反弹
    addPanel(14, 1.2, 0xb9c8ff, 1.6, [0, 5.8, -2.5], [Math.PI / 2, 0, 0]);
    addPanel(14, 1.2, 0xb9c8ff, 1.6, [0, 5.8, 2.5], [Math.PI / 2, 0, 0]);
    addPanel(8, 0.65, 0x2de2e6, 3.4, [-9.2, 2.2, 0], [0, Math.PI / 2, 0]);
    addPanel(8, 0.65, 0xff3898, 3.4, [9.2, 2.2, 0], [0, -Math.PI / 2, 0]);
    addPanel(10, 0.7, 0x6fa8ff, 2.4, [0, 2.6, 9.2], [0, Math.PI, 0]);
    addPanel(20, 20, 0x1d2238, 0.6, [0, -5.8, 0], [-Math.PI / 2, 0, 0]);
  }

  const rt = pmrem.fromScene(studio, 0.04);
  shellGeo.dispose();
  shellMat.dispose();
  for (const p of panels) {
    p.g.dispose();
    p.m.dispose();
  }
  pmrem.dispose();
  return rt;
}

/** 创建完整渲染舞台、常驻光源、相机与四级金字塔 Bloom 后期 */
export function createStageAndPost(container) {
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping; // 终合成着色器内按前景单独做 ACES，保护晴空不发灰
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  // 全程复用单个 THREE.Fog，切换昼夜仅原地改色与起止距离，彻底避免 Fog/FogExp2 宏键变更引发重编译
  const sceneFog = new THREE.Fog(0xc6e4f2, 145, 560);
  scene.fog = sceneFog;

  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.35, 1100);
  camera.position.set(0, 14, -26);

  // 离线生成日/夜两张 PMREM 环境贴图
  const envDayRT = buildStudioPmrem(renderer, false);
  const envNightRT = buildStudioPmrem(renderer, true);
  scene.environment = envDayRT.texture;

  // 9 盏常驻零重编译光源（永不增删、永不切 castShadow）
  const sunLight = new THREE.DirectionalLight(0xfff1d6, 3.25);
  sunLight.position.set(42, 48, -36);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 6;
  sunLight.shadow.camera.far = 175;
  const sc = 40;
  sunLight.shadow.camera.left = -sc;
  sunLight.shadow.camera.right = sc;
  sunLight.shadow.camera.top = sc;
  sunLight.shadow.camera.bottom = -sc;
  sunLight.shadow.bias = -0.00045;
  sunLight.shadow.normalBias = 0.025;
  scene.add(sunLight);
  scene.add(sunLight.target);

  const hemiLight = new THREE.HemisphereLight(0xb2dcff, 0xc9b48a, 0.56);
  scene.add(hemiLight);

  const rimLight = new THREE.DirectionalLight(0x6fa8ff, 0.25);
  rimLight.position.set(-20, 24, 42);
  scene.add(rimLight);

  const fillLight = new THREE.DirectionalLight(0xffd9a8, 0.26);
  fillLight.position.set(-34, 14, -22);
  scene.add(fillLight);

  const poolLights = [];
  for (let i = 0; i < 4; i++) {
    const pt = new THREE.PointLight(i % 2 === 0 ? 0x2de2e6 : 0xff3898, 0.0001, 34, 1.8);
    pt.position.set(0, 6, 0);
    scene.add(pt);
    poolLights.push(pt);
  }

  const headSpot = new THREE.SpotLight(0xfff4e0, 0.0001, 46, 0.44, 0.62, 1.5);
  headSpot.position.set(0, 3, 0);
  scene.add(headSpot);
  scene.add(headSpot.target);

  // 全屏后期四级金字塔 Bloom + 显示空间终合成管线
  const quadGeo = new THREE.PlaneGeometry(2, 2);
  const orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const makePostScene = (mat) => {
    const s = new THREE.Scene();
    const m = new THREE.Mesh(quadGeo, mat);
    m.frustumCulled = false;
    s.add(m);
    return s;
  };

  const prefilterMat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: PREFILTER_FRAG,
    uniforms: {
      tScene: { value: null },
      uThreshold: { value: 1.35 },
      uKnee: { value: 0.25 },
    },
    depthTest: false,
    depthWrite: false,
  });
  const downMat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: DOWNSAMPLE_FRAG,
    uniforms: {
      tInput: { value: null },
      uTexelSize: { value: new THREE.Vector2(1 / 640, 1 / 380) },
    },
    depthTest: false,
    depthWrite: false,
  });
  const upMat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: UPSAMPLE_FRAG,
    uniforms: {
      tLow: { value: null },
      tHigh: { value: null },
      uTexelSize: { value: new THREE.Vector2(1 / 640, 1 / 380) },
      uRadius: { value: 0.45 },
    },
    depthTest: false,
    depthWrite: false,
  });
  const compositeMat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: COMPOSITE_FRAG,
    uniforms: {
      tScene: { value: null },
      tBloom: { value: null },
      uNightMix: { value: 0.0 },
      uBloomStrength: { value: 0.07 },
      uExposure: { value: 1.0 },
      uTime: { value: 0.0 },
      uCamForward: { value: new THREE.Vector3(0, 0, -1) },
      uCamRight: { value: new THREE.Vector3(1, 0, 0) },
      uCamUp: { value: new THREE.Vector3(0, 1, 0) },
      uTanHalfFov: { value: Math.tan(THREE.MathUtils.degToRad(31)) },
      uAspect: { value: 16 / 9 },
    },
    depthTest: false,
    depthWrite: false,
  });

  const prefilterScene = makePostScene(prefilterMat);
  const downScene = makePostScene(downMat);
  const upScene = makePostScene(upMat);
  const compositeScene = makePostScene(compositeMat);

  const rtOpts = {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    depthBuffer: false,
    stencilBuffer: false,
  };

  let sceneRT = null;
  let bloomDown = [];
  let bloomUp = [];
  let currentDpr = Math.min(1.5, window.devicePixelRatio || 1);
  let width = 1280;
  let height = 760;
  let nightMode = false;
  let frameCounter = 0;
  let smoothFrameMs = 16.6;
  let dprCooldown = 0;

  function rebuildTargets() {
    if (sceneRT) sceneRT.dispose();
    for (const rt of bloomDown) rt.dispose();
    for (const rt of bloomUp) rt.dispose();

    const pw = Math.max(2, Math.floor(width * currentDpr));
    const ph = Math.max(2, Math.floor(height * currentDpr));

    sceneRT = new THREE.WebGLRenderTarget(pw, ph, {
      ...rtOpts,
      depthBuffer: true,
      samples: renderer.capabilities.isWebGL2 ? 4 : 0,
    });

    bloomDown = [];
    bloomUp = [];
    let bw = Math.max(2, pw >> 1);
    let bh = Math.max(2, ph >> 1);
    for (let i = 0; i < 4; i++) {
      bloomDown.push(new THREE.WebGLRenderTarget(bw, bh, rtOpts));
      bloomUp.push(new THREE.WebGLRenderTarget(bw, bh, rtOpts));
      bw = Math.max(2, bw >> 1);
      bh = Math.max(2, bh >> 1);
    }
  }

  function resize(w, h) {
    width = Math.max(2, Math.floor(w));
    height = Math.max(2, Math.floor(h));
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(currentDpr);
    renderer.setSize(width, height, false);
    rebuildTargets();
  }

  resize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);

  /** 切换棕榈海湾日景 / 霓虹天际夜环常驻光照与大气参数（零重编译） */
  function setTrackMood(trackId) {
    nightMode = trackId === 'neon_skyline';
    scene.environment = nightMode ? envNightRT.texture : envDayRT.texture;

    if (!nightMode) {
      sceneFog.color.setHex(0xc6e4f2);
      sceneFog.near = 145;
      sceneFog.far = 560;
      sunLight.color.setHex(0xfff1d6);
      sunLight.intensity = 3.25;
      hemiLight.color.setHex(0xb2dcff);
      hemiLight.groundColor.setHex(0xc9b48a);
      hemiLight.intensity = 0.56;
      rimLight.color.setHex(0x8fd3ff);
      rimLight.intensity = 0.28;
      fillLight.color.setHex(0xffd9a8);
      fillLight.intensity = 0.24;
      headSpot.intensity = 0.0001;
      for (const pt of poolLights) {
        pt.color.setHex(0xffa94d);
        pt.intensity = 0.0001;
      }
      prefilterMat.uniforms.uThreshold.value = 1.15;
      compositeMat.uniforms.uNightMix.value = 0.0;
      compositeMat.uniforms.uBloomStrength.value = 0.14;
      compositeMat.uniforms.uExposure.value = 0.94;
      upMat.uniforms.uRadius.value = 0.42;
    } else {
      sceneFog.color.setHex(0x0e0a24);
      sceneFog.near = 95;
      sceneFog.far = 450;
      sunLight.color.setHex(0xb9c8ff);
      sunLight.intensity = 0.50;
      hemiLight.color.setHex(0x3a3f8f);
      hemiLight.groundColor.setHex(0x120c26);
      hemiLight.intensity = 0.36;
      rimLight.color.setHex(0x4de8ff);
      rimLight.intensity = 1.42;
      fillLight.color.setHex(0xff7ac0);
      fillLight.intensity = 0.22;
      headSpot.intensity = 24.0;
      for (let i = 0; i < poolLights.length; i++) {
        poolLights[i].color.setHex(i % 2 === 0 ? 0x2de2e6 : 0xff3898);
        poolLights[i].intensity = 18.0;
      }
      prefilterMat.uniforms.uThreshold.value = 0.82;
      compositeMat.uniforms.uNightMix.value = 1.0;
      compositeMat.uniforms.uBloomStrength.value = 0.52;
      compositeMat.uniforms.uExposure.value = 1.06;
      upMat.uniforms.uRadius.value = 0.62;
    }
    renderer.shadowMap.needsUpdate = true;
  }

  // 相机阻尼与临时向量（热循环零分配）
  const camPos = new THREE.Vector3(0, 14, -26);
  const camLook = new THREE.Vector3(0, 4, 0);
  let camRoll = 0;
  const targetPos = new THREE.Vector3();
  const targetLook = new THREE.Vector3();
  const tmpFwd = new THREE.Vector3();
  const tmpRight = new THREE.Vector3();
  const tmpUp = new THREE.Vector3();
  const sunOffset = new THREE.Vector3(38, 56, -34);

  /** 更新主光源阴影跟随、车头灯与动态 4 盏常驻点光源位置 */
  function updateDynamicLights(focusPos, focusFwd, anchorPositions, inTunnel) {
    sunLight.target.position.copy(focusPos);
    sunLight.position.copy(focusPos).add(sunOffset);
    sunLight.target.updateMatrixWorld();

    if (nightMode) {
      headSpot.position.copy(focusPos).addScaledVector(focusFwd, 1.35);
      headSpot.position.y += 0.68;
      headSpot.target.position.copy(focusPos).addScaledVector(focusFwd, 14.0);
      headSpot.target.position.y -= 0.2;
      headSpot.target.updateMatrixWorld();
      headSpot.intensity = 24.0;

      if (anchorPositions && anchorPositions.length > 0) {
        for (let i = 0; i < poolLights.length; i++) {
          const anchor = anchorPositions[i % anchorPositions.length];
          poolLights[i].position.copy(anchor);
          poolLights[i].intensity = 18.0;
        }
      }
    } else {
      headSpot.intensity = 0.0001;
      if (anchorPositions && anchorPositions.length > 0) {
        for (let i = 0; i < poolLights.length; i++) {
          const anchor = anchorPositions[i % anchorPositions.length];
          poolLights[i].position.copy(anchor);
          poolLights[i].intensity = inTunnel ? 16.0 : 8.0;
        }
      }
    }
  }

  /**
   * 更新追尾/远距/车头/选车台/倒计时/胜利环绕多模态镜头
   */
  function updateCamera(dt, params) {
    const {
      mode,
      camViewIndex = 0,
      pos,
      forward,
      right,
      up,
      speedRatio = 0,
      isBoosting = false,
      isAirborne = false,
      driftDir = 0,
      driftActive = false,
      shake = 0,
      elapsed = 0,
      countdownT = 0,
      garageYaw = 0,
      snap = false,
    } = params;

    let desiredFov = 62;
    let desiredRoll = 0;

    if (mode === 'showcase') {
      const r = 5.6;
      targetPos.set(
        pos.x + Math.sin(garageYaw) * r,
        pos.y + 1.95,
        pos.z + Math.cos(garageYaw) * r,
      );
      targetLook.set(pos.x, pos.y + 0.68, pos.z);
      desiredFov = 45;
    } else if (mode === 'countdown') {
      // 低角仰拍发车格（高 1.05m、仰视车阵与拱门，随后平滑拉回玩家车尾）
      const t = clamp(countdownT / 3.0, 0, 1);
      const ease = t * t * (3 - 2 * t);
      const angle = lerp(Math.PI * 0.72, 0.0, ease);
      const dist = lerp(7.8, 6.8, ease);
      const heightOff = lerp(1.15, 2.55, ease);
      targetPos
        .copy(pos)
        .addScaledVector(forward, -Math.cos(angle) * dist)
        .addScaledVector(right, Math.sin(angle) * dist)
        .addScaledVector(up, heightOff);
      targetLook.copy(pos).addScaledVector(forward, 4.2).addScaledVector(up, 1.35);
      desiredFov = lerp(55, 62, ease);
    } else if (mode === 'podium') {
      const ang = elapsed * 0.55 + 0.45;
      targetPos.set(pos.x + Math.sin(ang) * 5.6, pos.y + 2.1, pos.z + Math.cos(ang) * 5.6);
      targetLook.copy(pos).addScaledVector(up, 0.95);
      desiredFov = 52;
    } else {
      // 局内三档视角：0 标准追尾 / 1 远距广角 / 2 低角贴地速度视角（漂移贴近后轮外侧且保持 62°→78° 视野拉宽与 6° 内倾）
      const baseDist = camViewIndex === 1 ? 8.8 : camViewIndex === 2 ? 4.8 : driftActive ? 4.55 : 6.4;
      const baseHeight = camViewIndex === 1 ? 3.5 : camViewIndex === 2 ? 1.75 : isAirborne ? 2.15 : driftActive ? 1.65 : 2.45;
      const boostDist = isBoosting ? 0.85 : 0.0;
      const dist = baseDist + speedRatio * (driftActive ? 0.25 : 0.45) + boostDist;
      const driftSide = driftActive ? -driftDir * 1.10 : isAirborne ? 1.25 : 0;

      targetPos
        .copy(pos)
        .addScaledVector(forward, -dist)
        .addScaledVector(right, driftSide)
        .addScaledVector(up, baseHeight - speedRatio * (driftActive ? 0.08 : 0.16));

      targetLook
        .copy(pos)
        .addScaledVector(forward, driftActive ? 2.8 : 3.6)
        .addScaledVector(right, driftActive ? driftDir * 0.55 : 0)
        .addScaledVector(up, isAirborne ? 0.35 : driftActive ? 0.62 : 0.72);

      desiredFov = isBoosting ? 78 : isAirborne ? 70 : driftActive ? 66 : lerp(62, 68, speedRatio);
      // 沿相机局部右轴叠加赛道内倾与漂移 6° 侧倾角（左弯 right.y > 0 时向 -right 顺弯心内倾）
      const trackRoll = clamp(-right.y * 0.42, -0.10, 0.10);
      const driftRoll = driftActive ? driftDir * 0.115 : 0;
      desiredRoll = clamp(trackRoll + driftRoll, -0.17, 0.17);
    }

    const posAlpha = snap ? 1 : expDampFactor(12.0, dt);
    const lookAlpha = snap ? 1 : expDampFactor(15.0, dt);
    const rollAlpha = snap ? 1 : expDampFactor(10.0, dt);
    const fovLambda = desiredFov > camera.fov ? 8.5 : 4.8;
    const fovAlpha = snap ? 1 : expDampFactor(fovLambda, dt);

    camPos.lerp(targetPos, posAlpha);
    camLook.lerp(targetLook, lookAlpha);
    camRoll = snap ? desiredRoll : lerp(camRoll, desiredRoll, rollAlpha);
    camera.fov = lerp(camera.fov, desiredFov, fovAlpha);
    camera.updateProjectionMatrix();

    camera.position.copy(camPos);
    if (shake > 0.001) {
      camera.position.x += Math.sin(elapsed * 58) * shake * 0.16;
      camera.position.y += Math.cos(elapsed * 73) * shake * 0.12;
    }
    if (mode === 'racing' && Math.abs(camRoll) > 1e-4) {
      camera.up.set(0, 1, 0).addScaledVector(right, camRoll).normalize();
    } else {
      camera.up.set(0, 1, 0);
    }
    camera.lookAt(camLook);
  }

  /** 启动前一次性全管线 PSO 预热，随后恢复初始可见性并输出干净首帧 */
  function warmupPipeline(warmupObjects = []) {
    const saved = [];
    for (const obj of warmupObjects) {
      if (!obj) continue;
      saved.push({ obj, visible: obj.visible, culled: obj.frustumCulled });
      obj.visible = true;
      obj.frustumCulled = false;
    }
    renderer.shadowMap.needsUpdate = true;
    renderer.compile(scene, camera);
    renderFrame(0.016, 0, true);

    for (const entry of saved) {
      entry.obj.visible = entry.visible;
      entry.obj.frustumCulled = entry.culled;
    }
    renderer.info.reset();
    renderFrame(0.016, 0, true);
  }

  /** 渲染一帧（隔帧阴影 + sceneRT + 4 级金字塔 Bloom + 显示空间晴空终合成） */
  function renderFrame(dt, elapsed, forceShadow = false) {
    frameCounter++;
    if (forceShadow || frameCounter % 2 === 0) {
      renderer.shadowMap.needsUpdate = true;
    }

    // 自适应 DPR（1.0–1.6，带 1.5s 迟滞防抖）
    if (dt > 0.001) {
      const ms = dt * 1000;
      smoothFrameMs = lerp(smoothFrameMs, ms, 0.08);
      dprCooldown = Math.max(0, dprCooldown - dt);
      const maxDpr = Math.min(1.6, window.devicePixelRatio || 1);
      if (dprCooldown <= 0) {
        if (smoothFrameMs > 20.5 && currentDpr > 1.05) {
          currentDpr = Math.max(1.0, +(currentDpr - 0.15).toFixed(2));
          resize(width, height);
          dprCooldown = 1.8;
        } else if (smoothFrameMs < 13.5 && currentDpr < maxDpr - 0.08) {
          currentDpr = Math.min(maxDpr, +(currentDpr + 0.1).toFixed(2));
          resize(width, height);
          dprCooldown = 2.4;
        }
      }
    }

    // 1. 场景以透明黑清屏写入 sceneRT（前景不透明 alpha=1，天空空白 alpha=0）
    renderer.setRenderTarget(sceneRT);
    renderer.setClearColor(0x000000, 0.0);
    renderer.clear(true, true, false);
    renderer.render(scene, camera);

    // 2. 亮度提取 + 4 级降采样
    prefilterMat.uniforms.tScene.value = sceneRT.texture;
    renderer.setRenderTarget(bloomDown[0]);
    renderer.render(prefilterScene, orthoCam);

    for (let i = 1; i < bloomDown.length; i++) {
      const prev = bloomDown[i - 1];
      downMat.uniforms.tInput.value = prev.texture;
      downMat.uniforms.uTexelSize.value.set(1 / prev.width, 1 / prev.height);
      renderer.setRenderTarget(bloomDown[i]);
      renderer.render(downScene, orthoCam);
    }

    // 3. 3x3 Tent 升采样金字塔合并
    let lowTex = bloomDown[bloomDown.length - 1].texture;
    let lowW = bloomDown[bloomDown.length - 1].width;
    let lowH = bloomDown[bloomDown.length - 1].height;
    for (let i = bloomDown.length - 2; i >= 0; i--) {
      upMat.uniforms.tLow.value = lowTex;
      upMat.uniforms.tHigh.value = bloomDown[i].texture;
      upMat.uniforms.uTexelSize.value.set(1 / lowW, 1 / lowH);
      renderer.setRenderTarget(bloomUp[i]);
      renderer.render(upScene, orthoCam);
      lowTex = bloomUp[i].texture;
      lowW = bloomUp[i].width;
      lowH = bloomUp[i].height;
    }

    // 4. 终合成至屏幕（显示空间直出晴空/星夜 + ACES 前景 + Bloom）
    camera.updateMatrixWorld();
    tmpRight.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
    tmpUp.setFromMatrixColumn(camera.matrixWorld, 1).normalize();
    tmpFwd.setFromMatrixColumn(camera.matrixWorld, 2).negate().normalize();

    compositeMat.uniforms.tScene.value = sceneRT.texture;
    compositeMat.uniforms.tBloom.value = bloomUp[0].texture;
    compositeMat.uniforms.uTime.value = elapsed;
    compositeMat.uniforms.uCamForward.value.copy(tmpFwd);
    compositeMat.uniforms.uCamRight.value.copy(tmpRight);
    compositeMat.uniforms.uCamUp.value.copy(tmpUp);
    compositeMat.uniforms.uTanHalfFov.value = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
    compositeMat.uniforms.uAspect.value = camera.aspect;

    renderer.setRenderTarget(null);
    renderer.render(compositeScene, orthoCam);
  }

  function dispose() {
    if (sceneRT) sceneRT.dispose();
    for (const rt of bloomDown) rt.dispose();
    for (const rt of bloomUp) rt.dispose();
    envDayRT.dispose();
    envNightRT.dispose();
    quadGeo.dispose();
    prefilterMat.dispose();
    downMat.dispose();
    upMat.dispose();
    compositeMat.dispose();
    if (sunLight.shadow.map) sunLight.shadow.map.dispose();
    renderer.dispose();
    if (renderer.domElement.parentNode) {
      renderer.domElement.parentNode.removeChild(renderer.domElement);
    }
  }

  return {
    renderer,
    scene,
    camera,
    isNightMode: () => nightMode,
    setTrackMood,
    updateDynamicLights,
    updateCamera,
    warmupPipeline,
    renderFrame,
    resize,
    dispose,
  };
}
