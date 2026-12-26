/**
 * L1 渲染舞台、4 时段常驻零重编译光源、离线双 PMREM 棚拍、显示空间 4 时段晴空/星夜 + 保 Alpha 金字塔 Bloom 与 4 机位管线
 * 职责边界：独占 WebGLRenderer、RenderTarget、启动 PSO 预热与 4 机位平滑过渡；绝不增删灯光或触发 Shader 重编译。
 */
import * as THREE from 'three';
import { clamp, expDamp, lerp } from './mathKinematics.js';

/** 4 套海岸时段配置（严格按左暗 → 右亮排序：0 星河夜骑 / 1 粉紫暮色 / 2 黄金落日 / 3 清新正午） */
export const MOOD_PRESETS = [
  {
    id: 'starry_night',
    label: '星河夜骑',
    skyTop: new THREE.Color(0x0a1226),
    skyMid: new THREE.Color(0x132240),
    skyHor: new THREE.Color(0x1d3154),
    sunColor: new THREE.Color(0x9fb8ff),
    sunIntensity: 0.65,
    sunPos: new THREE.Vector3(-18, 12, -48), // 与左上角星夜弯月方位一致，在深蓝海面投射银色月光波光带
    hemiSky: new THREE.Color(0x283e6d),
    hemiGround: new THREE.Color(0x0b1222),
    hemiIntensity: 0.42,
    rimColor: new THREE.Color(0x8fb4ff),
    rimIntensity: 1.55, // 星河夜骑冷蓝月光轮廓光
    fogColor: new THREE.Color(0x060b18),
    fogNear: 42,
    fogFar: 155,
    headlightIntensity: 24.0,
    lampIntensity: 9.5,
    lampEmissive: 2.2,
    bloomThreshold: 0.78,
    bloomStrength: 0.32,
    exposure: 0.94,
    starMix: 1.0,
    sunDiscMix: 0.0,
    nightFactor: 1.0,
    seaShallow: new THREE.Color(0x0a2138),
    seaMid: new THREE.Color(0x061529),
    seaDeep: new THREE.Color(0x030a17),
    seaSunSpec: new THREE.Color(0xa6ccff),
    seaSpecStr: 0.72,
  },
  {
    id: 'twilight_dusk',
    label: '粉紫暮色',
    skyTop: new THREE.Color(0x3b3066),
    skyMid: new THREE.Color(0x9e5a7e),
    skyHor: new THREE.Color(0xf2a885),
    sunColor: new THREE.Color(0xf4a88e),
    sunIntensity: 1.45,
    sunPos: new THREE.Vector3(-34, 8, -22),
    hemiSky: new THREE.Color(0xb67a99),
    hemiGround: new THREE.Color(0x3a2c44),
    hemiIntensity: 0.65,
    rimColor: new THREE.Color(0xffb49a),
    rimIntensity: 0.72,
    fogColor: new THREE.Color(0xc5888e),
    fogNear: 42,
    fogFar: 150,
    headlightIntensity: 11.0,
    lampIntensity: 8.5,
    lampEmissive: 1.45,
    bloomThreshold: 0.84,
    bloomStrength: 0.22,
    exposure: 0.98,
    starMix: 0.38,
    sunDiscMix: 0.55,
    nightFactor: 0.55,
    seaShallow: new THREE.Color(0x2d647c),
    seaMid: new THREE.Color(0x214468),
    seaDeep: new THREE.Color(0x172748),
    seaSunSpec: new THREE.Color(0xffb48a),
    seaSpecStr: 0.65,
  },
  {
    id: 'golden_sunset',
    label: '黄金落日',
    skyTop: new THREE.Color(0xf07c54),
    skyMid: new THREE.Color(0xf8b96d),
    skyHor: new THREE.Color(0xfce3b6),
    sunColor: new THREE.Color(0xffc985),
    sunIntensity: 2.75,
    sunPos: new THREE.Vector3(-34, 11, -36), // 左前方落日斜阳，既在追尾左侧海面拉出暖金波光带，又在电影低角实现真实逆光
    hemiSky: new THREE.Color(0xfbd39b),
    hemiGround: new THREE.Color(0x8c6244),
    hemiIntensity: 0.66,
    rimColor: new THREE.Color(0xffb066),
    rimIntensity: 0.65,
    fogColor: new THREE.Color(0xf6cfa0),
    fogNear: 48,
    fogFar: 175,
    headlightIntensity: 0.0001, // 白昼/落日彻底关闭车头灯与栈道灯自发光
    lampIntensity: 0.0001,
    lampEmissive: 0.0,
    bloomThreshold: 0.92,
    bloomStrength: 0.10,
    exposure: 1.00,
    starMix: 0.0,
    sunDiscMix: 1.0,
    nightFactor: 0.0,
    seaShallow: new THREE.Color(0x26797d),
    seaMid: new THREE.Color(0x154d6e),
    seaDeep: new THREE.Color(0x0d2b4d),
    seaSunSpec: new THREE.Color(0xffd27a),
    seaSpecStr: 0.92,
  },
  {
    id: 'noon_breeze',
    label: '清新正午',
    skyTop: new THREE.Color(0x4fa8e8),
    skyMid: new THREE.Color(0xa4dcf5),
    skyHor: new THREE.Color(0xf5ebd6),
    sunColor: new THREE.Color(0xfff5e0),
    sunIntensity: 3.15,
    sunPos: new THREE.Vector3(24, 38, -18),
    hemiSky: new THREE.Color(0xaee0f8),
    hemiGround: new THREE.Color(0xc89a68),
    hemiIntensity: 0.84,
    rimColor: new THREE.Color(0xcceeff),
    rimIntensity: 0.28,
    fogColor: new THREE.Color(0xdcf0f6),
    fogNear: 56,
    fogFar: 195,
    headlightIntensity: 0.0001, // 清新正午彻底关闭车灯、路灯与多余泛光防发白
    lampIntensity: 0.0001,
    lampEmissive: 0.0,
    bloomThreshold: 1.05,
    bloomStrength: 0.0,
    exposure: 0.98,
    starMix: 0.0,
    sunDiscMix: 0.85,
    nightFactor: 0.0,
    seaShallow: new THREE.Color(0x4bc4bc),
    seaMid: new THREE.Color(0x1c7fa1),
    seaDeep: new THREE.Color(0x124e73),
    seaSunSpec: new THREE.Color(0xfff6dc),
    seaSpecStr: 0.62,
  },
];

const FULLSCREEN_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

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

const UPSAMPLE_FRAG = /* glsl */ `
  uniform sampler2D tLow;
  uniform sampler2D tHigh;
  uniform vec2 uTexelSize;
  varying vec2 vUv;
  void main() {
    vec2 o = uTexelSize * 0.55;
    vec3 low = texture2D(tLow, vUv).rgb * 0.25;
    low += (texture2D(tLow, vUv + vec2( o.x, 0.0)).rgb +
            texture2D(tLow, vUv + vec2(-o.x, 0.0)).rgb +
            texture2D(tLow, vUv + vec2(0.0,  o.y)).rgb +
            texture2D(tLow, vUv + vec2(0.0, -o.y)).rgb) * 0.125;
    low += (texture2D(tLow, vUv + vec2( o.x,  o.y)).rgb +
            texture2D(tLow, vUv + vec2(-o.x,  o.y)).rgb +
            texture2D(tLow, vUv + vec2( o.x, -o.y)).rgb +
            texture2D(tLow, vUv + vec2(-o.x, -o.y)).rgb) * 0.0625;
    gl_FragColor = vec4(texture2D(tHigh, vUv).rgb + low, 1.0);
  }
`;

/**
 * 终合成着色器：4 时段天空严格在 sRGB 显示空间计算（绕过 ACES 杜绝浅晴空与落日压灰），
 * 仅对三维前景 + 金字塔 Bloom 执行 ACESFilmic 色调映射，透明天空上方的加色光晕零黑边。
 */
const COMPOSITE_FRAG = /* glsl */ `
  uniform sampler2D tScene;
  uniform sampler2D tBloom;
  uniform vec3 uSkyTop;
  uniform vec3 uSkyMid;
  uniform vec3 uSkyHor;
  uniform vec3 uSunDir;
  uniform float uSunDiscMix;
  uniform float uStarMix;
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

  void main() {
    vec2 ndc = vUv * 2.0 - 1.0;
    vec3 rayDir = normalize(
      uCamForward +
      uCamRight * (ndc.x * uAspect * uTanHalfFov) +
      uCamUp * (ndc.y * uTanHalfFov)
    );

    // 1. 显示空间 3 段渐变天空（零 ACES 发灰）
    float elev = clamp(rayDir.y * 1.25 + 0.04, 0.0, 1.0);
    vec3 skySrgb = elev < 0.42
      ? mix(uSkyHor, uSkyMid, smoothstep(0.0, 0.42, elev))
      : mix(uSkyMid, uSkyTop, smoothstep(0.42, 1.0, elev));

    // 柔和暖阳圆盘与地平线余晖
    if (uSunDiscMix > 0.01) {
      float sd = max(dot(rayDir, normalize(uSunDir)), 0.0);
      skySrgb += vec3(1.0, 0.93, 0.76) * pow(sd, 160.0) * 0.65 * uSunDiscMix;
      skySrgb += vec3(1.0, 0.80, 0.52) * pow(sd, 10.0) * 0.22 * uSunDiscMix;
    }

    // 宫崎骏风轻盈蓬松高空晴云（保持大片海天清爽留白）
    if (rayDir.y > 0.05) {
      vec2 cuv = rayDir.xz / (rayDir.y + 0.24) * 1.35 + vec2(uTime * 0.006, -uTime * 0.004);
      float n1 = smoothNoise(cuv);
      float n2 = smoothNoise(cuv * 2.3 + 3.1);
      float cl = smoothstep(0.62, 0.85, n1 * 0.66 + n2 * 0.34) *
                 smoothstep(0.05, 0.22, rayDir.y) * smoothstep(0.86, 0.36, rayDir.y);
      vec3 cloudCol = mix(vec3(0.99, 0.96, 0.91), vec3(0.26, 0.34, 0.54), uStarMix * 0.75);
      skySrgb = mix(skySrgb, cloudCol, cl * mix(0.44, 0.16, uStarMix));
    }

    // 星河夜骑锐利星点 + 细弯月（亚像素圆形星点，绝无方块）
    if (uStarMix > 0.01 && rayDir.y > 0.04) {
      vec2 suv = vec2(atan(rayDir.x, rayDir.z) * 44.0, rayDir.y * 88.0);
      vec2 cell = floor(suv);
      vec2 f = fract(suv);
      float r = hash21(cell);
      if (r > 0.935) {
        vec2 off = vec2(hash21(cell + 17.3), hash21(cell + 31.7)) * 0.66 + 0.17;
        float star = smoothstep(0.11, 0.015, length(f - off));
        float tw = 0.60 + 0.40 * sin(uTime * (1.8 + r * 4.0) + r * 60.0);
        skySrgb += vec3(0.86, 0.91, 1.0) * star * tw * smoothstep(0.04, 0.20, rayDir.y) * uStarMix;
      }
      // 星河夜骑左上视野清晰可见的明亮细弯月与冷蓝月晕
      vec3 moonDir = normalize(vec3(-0.34, 0.24, -0.91));
      float mDot = dot(rayDir, moonDir);
      float mDisc = smoothstep(0.9984, 0.9991, mDot);
      float mCut = smoothstep(0.9982, 0.9989, dot(rayDir, normalize(moonDir + vec3(0.020, 0.012, 0.0))));
      float crescent = max(0.0, mDisc - mCut);
      float moonGlow = pow(max(mDot, 0.0), 48.0) * 0.28;
      skySrgb += (vec3(1.0, 0.96, 0.86) * crescent * 1.05 + vec3(0.56, 0.72, 1.0) * moonGlow) * uStarMix;
    }

    // 2. 仅对三维前景 + 金字塔 Bloom 执行 ACES 色调映射与线性转 sRGB
    vec4 sceneTex = texture2D(tScene, vUv);
    vec3 bloomRgb = texture2D(tBloom, vUv).rgb * uBloomStrength;
    float fgAlpha = clamp(sceneTex.a, 0.0, 1.0);
    vec3 fgSrgb = linearToSrgb(acesFilm((max(sceneTex.rgb, vec3(0.0)) + bloomRgb) * uExposure));

    vec3 finalCol = clamp(skySrgb * (1.0 - fgAlpha) + fgSrgb, 0.0, 1.0);
    gl_FragColor = vec4(finalCol, 1.0);
  }
`;

/** 离线程序化海岸棚拍盒 PMREM（零 addons 依赖，启动一次性生成日/夜两张） */
function buildCoastPmrem(renderer, isNight) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const studio = new THREE.Scene();

  const shellGeo = new THREE.BoxGeometry(20, 12, 20);
  const shellMat = new THREE.MeshBasicMaterial({
    color: isNight ? 0x0e1930 : 0x9ecae6,
    side: THREE.BackSide,
  });
  studio.add(new THREE.Mesh(shellGeo, shellMat));

  const panels = [];
  const addPanel = (w, h, hex, mult, pos, rot) => {
    const g = new THREE.PlaneGeometry(w, h);
    const m = new THREE.MeshBasicMaterial({
      color: new THREE.Color(hex).multiplyScalar(mult),
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    studio.add(mesh);
    panels.push({ g, m });
  };

  if (!isNight) {
    addPanel(14, 2.2, 0xfff3dc, 3.2, [0, 5.8, 0], [Math.PI / 2, 0, 0]);
    addPanel(8, 4.5, 0xffcc88, 2.8, [-9.0, 2.4, -3.5], [0, Math.PI / 2, 0]);
    addPanel(8, 3.5, 0x8fd2f0, 1.5, [9.0, 2.2, 2.0], [0, -Math.PI / 2, 0]);
    addPanel(20, 20, 0xc89a68, 0.75, [0, -5.8, 0], [-Math.PI / 2, 0, 0]);
  } else {
    addPanel(14, 1.6, 0x7fa2e8, 1.2, [0, 5.8, 0], [Math.PI / 2, 0, 0]);
    addPanel(8, 2.0, 0x6ea8ff, 1.8, [-9.0, 2.8, -2.0], [0, Math.PI / 2, 0]);
    addPanel(8, 1.8, 0xffbf70, 1.5, [9.0, 2.0, 0], [0, -Math.PI / 2, 0]);
    addPanel(20, 20, 0x10182b, 0.45, [0, -5.8, 0], [-Math.PI / 2, 0, 0]);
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

/** 创建完整渲染舞台、常驻 4 时段光源、保 Alpha Bloom 后期与 4 机位系统 */
export function createStageAndPost(container, orbitCtrl) {
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const sceneFog = new THREE.Fog(0xf6cfa0, 48, 175);
  scene.fog = sceneFog;

  const camera = new THREE.PerspectiveCamera(46, 16 / 9, 0.12, 320);

  const envDayRT = buildCoastPmrem(renderer, false);
  const envNightRT = buildCoastPmrem(renderer, true);
  scene.environment = envDayRT.texture;
  scene.environmentIntensity = 0.42;

  // 常驻全光源（永不增删、永不切 castShadow，零重编译）
  const sunLight = new THREE.DirectionalLight(0xffc985, 2.85);
  sunLight.position.set(-36, 13, -24);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 2;
  sunLight.shadow.camera.far = 110;
  const sc = 12;
  sunLight.shadow.camera.left = -sc;
  sunLight.shadow.camera.right = sc;
  sunLight.shadow.camera.top = sc;
  sunLight.shadow.camera.bottom = -sc;
  sunLight.shadow.bias = -0.0004;
  sunLight.shadow.normalBias = 0.018;
  scene.add(sunLight);
  scene.add(sunLight.target);

  const hemiLight = new THREE.HemisphereLight(0xfbd39b, 0x8c6244, 0.74);
  scene.add(hemiLight);

  const rimLight = new THREE.DirectionalLight(0xffe0a8, 0.52);
  rimLight.position.set(-14, 10, 12);
  scene.add(rimLight);

  // 常驻车头复古灯聚光灯（白昼强度 0.0001，暮色/夜骑点亮照亮木栈道）
  const headSpot = new THREE.SpotLight(0xffe2a8, 0.0001, 24, 0.48, 0.65, 1.5);
  headSpot.position.set(0, 0.9, -0.55);
  scene.add(headSpot);
  scene.add(headSpot.target);

  // 常驻 3 盏最近海岸路灯暖点光源池
  const streetLights = [];
  for (let i = 0; i < 3; i++) {
    const pt = new THREE.PointLight(0xffc470, 0.0001, 20, 1.7);
    pt.position.set(5.4, 3.8, -i * 18);
    scene.add(pt);
    streetLights.push(pt);
  }

  // 3 级金字塔 Bloom + 显示空间终合成管线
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
      uThreshold: { value: 0.92 },
      uKnee: { value: 0.22 },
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
      uSkyTop: { value: MOOD_PRESETS[2].skyTop.clone() },
      uSkyMid: { value: MOOD_PRESETS[2].skyMid.clone() },
      uSkyHor: { value: MOOD_PRESETS[2].skyHor.clone() },
      uSunDir: { value: MOOD_PRESETS[2].sunPos.clone().normalize() },
      uSunDiscMix: { value: 1.0 },
      uStarMix: { value: 0.0 },
      uBloomStrength: { value: 0.11 },
      uExposure: { value: 1.02 },
      uTime: { value: 0.0 },
      uCamForward: { value: new THREE.Vector3(0, 0, -1) },
      uCamRight: { value: new THREE.Vector3(1, 0, 0) },
      uCamUp: { value: new THREE.Vector3(0, 1, 0) },
      uTanHalfFov: { value: Math.tan(THREE.MathUtils.degToRad(23)) },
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
  let frameCounter = 0;
  let smoothFrameMs = 16.6;
  let dprCooldown = 0;

  // 当前与目标时段插值状态（支持 1.2s 平滑流转与暂停态瞬间落位）
  let targetMoodIdx = 2;
  const curMood = {
    skyTop: MOOD_PRESETS[2].skyTop.clone(),
    skyMid: MOOD_PRESETS[2].skyMid.clone(),
    skyHor: MOOD_PRESETS[2].skyHor.clone(),
    sunColor: MOOD_PRESETS[2].sunColor.clone(),
    sunIntensity: MOOD_PRESETS[2].sunIntensity,
    sunPos: MOOD_PRESETS[2].sunPos.clone(),
    hemiSky: MOOD_PRESETS[2].hemiSky.clone(),
    hemiGround: MOOD_PRESETS[2].hemiGround.clone(),
    hemiIntensity: MOOD_PRESETS[2].hemiIntensity,
    rimColor: MOOD_PRESETS[2].rimColor.clone(),
    rimIntensity: MOOD_PRESETS[2].rimIntensity,
    fogColor: MOOD_PRESETS[2].fogColor.clone(),
    fogNear: MOOD_PRESETS[2].fogNear,
    fogFar: MOOD_PRESETS[2].fogFar,
    headlightIntensity: MOOD_PRESETS[2].headlightIntensity,
    lampIntensity: MOOD_PRESETS[2].lampIntensity,
    lampEmissive: MOOD_PRESETS[2].lampEmissive,
    bloomThreshold: MOOD_PRESETS[2].bloomThreshold,
    bloomStrength: MOOD_PRESETS[2].bloomStrength,
    exposure: MOOD_PRESETS[2].exposure,
    starMix: MOOD_PRESETS[2].starMix,
    sunDiscMix: MOOD_PRESETS[2].sunDiscMix,
    nightFactor: MOOD_PRESETS[2].nightFactor,
    seaShallow: MOOD_PRESETS[2].seaShallow.clone(),
    seaMid: MOOD_PRESETS[2].seaMid.clone(),
    seaDeep: MOOD_PRESETS[2].seaDeep.clone(),
    seaSunSpec: MOOD_PRESETS[2].seaSunSpec.clone(),
    seaSpecStr: MOOD_PRESETS[2].seaSpecStr,
  };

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
    for (let i = 0; i < 3; i++) {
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

  function setMoodTarget(idx, snap = false) {
    targetMoodIdx = clamp(Math.round(idx), 0, MOOD_PRESETS.length - 1);
    if (snap) updateMood(1, true);
  }

  /** 平滑插值 4 时段大气、常驻灯光、PMREM 强度与海洋色板 */
  function updateMood(dt, snap = false) {
    const dst = MOOD_PRESETS[targetMoodIdx];
    const a = snap ? 1 : expDamp(2.8, dt);

    curMood.skyTop.lerp(dst.skyTop, a);
    curMood.skyMid.lerp(dst.skyMid, a);
    curMood.skyHor.lerp(dst.skyHor, a);
    curMood.sunColor.lerp(dst.sunColor, a);
    curMood.sunIntensity = lerp(curMood.sunIntensity, dst.sunIntensity, a);
    curMood.sunPos.lerp(dst.sunPos, a);
    curMood.hemiSky.lerp(dst.hemiSky, a);
    curMood.hemiGround.lerp(dst.hemiGround, a);
    curMood.hemiIntensity = lerp(curMood.hemiIntensity, dst.hemiIntensity, a);
    curMood.rimColor.lerp(dst.rimColor, a);
    curMood.rimIntensity = lerp(curMood.rimIntensity, dst.rimIntensity, a);
    curMood.fogColor.lerp(dst.fogColor, a);
    curMood.fogNear = lerp(curMood.fogNear, dst.fogNear, a);
    curMood.fogFar = lerp(curMood.fogFar, dst.fogFar, a);
    curMood.headlightIntensity = lerp(curMood.headlightIntensity, dst.headlightIntensity, a);
    curMood.lampIntensity = lerp(curMood.lampIntensity, dst.lampIntensity, a);
    curMood.lampEmissive = lerp(curMood.lampEmissive, dst.lampEmissive, a);
    curMood.bloomThreshold = lerp(curMood.bloomThreshold, dst.bloomThreshold, a);
    curMood.bloomStrength = lerp(curMood.bloomStrength, dst.bloomStrength, a);
    curMood.exposure = lerp(curMood.exposure, dst.exposure, a);
    curMood.starMix = lerp(curMood.starMix, dst.starMix, a);
    curMood.sunDiscMix = lerp(curMood.sunDiscMix, dst.sunDiscMix, a);
    curMood.nightFactor = lerp(curMood.nightFactor, dst.nightFactor, a);
    curMood.seaShallow.lerp(dst.seaShallow, a);
    curMood.seaMid.lerp(dst.seaMid, a);
    curMood.seaDeep.lerp(dst.seaDeep, a);
    curMood.seaSunSpec.lerp(dst.seaSunSpec, a);
    curMood.seaSpecStr = lerp(curMood.seaSpecStr, dst.seaSpecStr, a);

    sceneFog.color.copy(curMood.fogColor);
    sceneFog.near = curMood.fogNear;
    sceneFog.far = curMood.fogFar;

    sunLight.color.copy(curMood.sunColor);
    sunLight.intensity = curMood.sunIntensity;
    hemiLight.color.copy(curMood.hemiSky);
    hemiLight.groundColor.copy(curMood.hemiGround);
    hemiLight.intensity = curMood.hemiIntensity;
    rimLight.color.copy(curMood.rimColor);
    rimLight.intensity = curMood.rimIntensity;
    headSpot.intensity = curMood.headlightIntensity;
    for (let i = 0; i < streetLights.length; i++) {
      streetLights[i].intensity = curMood.lampIntensity;
    }

    scene.environment = curMood.nightFactor > 0.5 ? envNightRT.texture : envDayRT.texture;
    scene.environmentIntensity = lerp(0.42, 0.22, curMood.nightFactor);

    prefilterMat.uniforms.uThreshold.value = curMood.bloomThreshold;
    compositeMat.uniforms.uSkyTop.value.copy(curMood.skyTop);
    compositeMat.uniforms.uSkyMid.value.copy(curMood.skyMid);
    compositeMat.uniforms.uSkyHor.value.copy(curMood.skyHor);
    compositeMat.uniforms.uSunDir.value.copy(curMood.sunPos).normalize();
    compositeMat.uniforms.uSunDiscMix.value = curMood.sunDiscMix;
    compositeMat.uniforms.uStarMix.value = curMood.starMix;
    compositeMat.uniforms.uBloomStrength.value = curMood.bloomStrength;
    compositeMat.uniforms.uExposure.value = curMood.exposure;
  }

  /** 更新主阴影跟随、车头聚光灯与 3 盏最近海岸路灯位置 */
  function updateDynamicLights(bikeX, bikeYaw, lampPositions) {
    sunLight.target.position.set(bikeX, 0.5, 0);
    sunLight.position.set(bikeX + curMood.sunPos.x, curMood.sunPos.y, curMood.sunPos.z);
    sunLight.target.updateMatrixWorld();

    const sinY = Math.sin(bikeYaw);
    const cosY = Math.cos(bikeYaw);
    headSpot.position.set(bikeX - sinY * 0.58, 0.90, -cosY * 0.58);
    headSpot.target.position.set(bikeX - sinY * 11.0, 0.05, -cosY * 11.0);
    headSpot.target.updateMatrixWorld();

    if (lampPositions) {
      for (let i = 0; i < streetLights.length; i++) {
        const lp = lampPositions[i];
        if (lp) streetLights[i].position.set(lp.x, lp.y, lp.z);
      }
    }
  }

  // 4 机位阻尼状态与临时向量
  const camPos = new THREE.Vector3(0.4, 1.88, 4.45);
  const camLook = new THREE.Vector3(0, 0.86, -3.2);
  const tgtPos = new THREE.Vector3();
  const tgtLook = new THREE.Vector3();
  const orbitFocus = new THREE.Vector3();
  const tmpFwd = new THREE.Vector3();
  const tmpRight = new THREE.Vector3();
  const tmpUp = new THREE.Vector3();

  /**
   * 更新 4 机位镜头：
   * 0: chase（追尾 FOV 46° / 窄屏自动微拉远）
   * 1: side_eval（正侧低畸变评测 FOV 30°，车鸟居中占宽 54%–56%，背景纯海天）
   * 2: low_cinema（斜前 38° 逆光海景电影机位 FOV 38°）
   * 3: free_orbit（自写自由轨道检视，暂停态亦即时生效）
   */
  function updateCamera(dt, camMode, bikeX, speedRatio, snap = false) {
    const isPortrait = width / height < 0.85;
    orbitCtrl.setEnabled(camMode === 3);

    if (camMode === 3) {
      const targetFov = isPortrait ? 52 : 42;
      camera.fov = snap ? targetFov : lerp(camera.fov, targetFov, expDamp(10, dt));
      camera.updateProjectionMatrix();
      orbitFocus.set(bikeX, 0.78, 0.0);
      orbitCtrl.applyToCamera(camera, orbitFocus, dt, snap);
      camPos.copy(camera.position);
      camLook.copy(orbitFocus);
      return;
    }

    let desiredFov = 46;
    if (camMode === 0) {
      // 追尾采用近景 3/4 侧后机位（方位 ~44°）完整呈现大眼、修长橘喙、垂坠喉囊与甩出背廓的 S 形围巾，左侧仍保留 >=60% 开阔海天
      desiredFov = isPortrait ? 48 : 45 + speedRatio * 2.5;
      const zBack = isPortrait ? 3.72 : 2.68;
      tgtPos.set(bikeX * 0.65 + (isPortrait ? 0.62 : 2.52), isPortrait ? 1.48 : 1.54, zBack);
      tgtLook.set(bikeX * 0.45 - (isPortrait ? 0.06 : 0.24), isPortrait ? 0.44 : 0.94, -1.68);
    } else if (camMode === 1) {
      // 标准正侧评测机位（FOV 30°）：自适应视距使 2.28m 车鸟精确占横屏宽 54%–56%
      desiredFov = 30;
      const clampedAspect = clamp(camera.aspect, 0.55, 1.9);
      const tanHalf = Math.tan(THREE.MathUtils.degToRad(15));
      const sideDist = isPortrait ? 6.1 : (2.28 / 0.55) / (2 * tanHalf * Math.max(1.28, clampedAspect));
      tgtPos.set(bikeX + sideDist, 0.86, 0.04);
      tgtLook.set(bikeX, 0.80, 0.04);
    } else {
      // 海景电影低机位（斜后右低角逆光朝左前落日与大海取景，满足 dot(sunDir, camFwd) > 0.65 真实逆光 + 围巾与浪峰同框）
      desiredFov = isPortrait ? 46 : 38;
      tgtPos.set(bikeX + (isPortrait ? 2.1 : 2.35), 0.72, isPortrait ? 2.15 : 1.85);
      tgtLook.set(bikeX - 0.55, 0.86, -1.05);
    }

    const alpha = snap || dt <= 0 ? 1 : expDamp(11, dt);
    camPos.lerp(tgtPos, alpha);
    camLook.lerp(tgtLook, alpha);
    camera.fov = lerp(camera.fov, desiredFov, alpha);
    camera.updateProjectionMatrix();
    camera.position.copy(camPos);
    camera.lookAt(camLook);
  }

  /** 启动前一次性全树 PSO 与阴影深度预热（递归展开全部隐藏动态实体与贴图） */
  function warmupPipeline(warmupObjects = []) {
    const saved = [];
    const seen = new Set();
    for (const rootObj of warmupObjects) {
      if (!rootObj) continue;
      rootObj.traverse((obj) => {
        if (seen.has(obj)) return;
        seen.add(obj);
        saved.push({ obj, visible: obj.visible, culled: obj.frustumCulled });
        obj.visible = true;
        obj.frustumCulled = false;
      });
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

  /** 执行单帧渲染（隔帧阴影 + sceneRT + 3 级金字塔 Bloom + 显示空间终合成） */
  function renderFrame(dt, elapsed, forceShadow = false) {
    frameCounter++;
    if (forceShadow || frameCounter % 2 === 0) {
      renderer.shadowMap.needsUpdate = true;
    }

    if (dt > 0.001) {
      smoothFrameMs = lerp(smoothFrameMs, dt * 1000, 0.08);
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

    renderer.setRenderTarget(sceneRT);
    renderer.setClearColor(0x000000, 0.0);
    renderer.clear(true, true, false);
    renderer.render(scene, camera);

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
    curMood,
    getMoodIndex: () => targetMoodIdx,
    setMoodTarget,
    updateMood,
    updateDynamicLights,
    updateCamera,
    warmupPipeline,
    renderFrame,
    resize,
    dispose,
  };
}
