/**
 * 离线等距渲染管线：正交 45° / 360° 巡礼相机、隔帧软阴影、3 级 Alpha 安全 Bloom 与显示空间四重天幕。
 */

import * as THREE from 'three';
import {
  ORTHO_BASE_FRUSTUM,
  MIN_ORTHO_HALF_W,
  CAM_BASE_AZIMUTH,
  CAM_BASE_ELEVATION,
  CAM_ORBIT_RADIUS,
} from './constants.js';

/** 为透明背景上的加色或透明光效锁死 Alpha 保护混合（R4.3） */
export function configureAlphaSafeBlending(mat, mode = 'additive') {
  mat.transparent = true;
  mat.depthWrite = false;
  mat.blending = THREE.CustomBlending;
  mat.blendEquation = THREE.AddEquation;
  mat.blendEquationAlpha = THREE.AddEquation;
  if (mode === 'additive') {
    mat.blendSrc = THREE.SrcAlphaFactor;
    mat.blendDst = THREE.OneFactor;
  } else {
    mat.blendSrc = THREE.SrcAlphaFactor;
    mat.blendDst = THREE.OneMinusSrcAlphaFactor;
  }
  mat.blendSrcAlpha = THREE.ZeroFactor;
  mat.blendDstAlpha = THREE.OneFactor;
  return mat;
}

/** 创建全屏单三角形几何体（3 顶点零接缝） */
function createFullscreenTriangleGeo() {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
    -1, -1, 0,
    3, -1, 0,
    -1, 3, 0,
  ]), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([
    0, 0,
    2, 0,
    0, 2,
  ]), 2));
  return geo;
}

/** 烘焙一次性离线暖灰画廊柔光盒 PMREM（零 addons 依赖）并立即销毁临时对象 */
function bakeGalleryPmrem(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const studio = new THREE.Scene();
  studio.background = new THREE.Color('#282524');

  const temps = [];
  const addPanel = (w, h, colorHex, mult, pos, rot) => {
    const geo = new THREE.PlaneGeometry(w, h);
    const col = new THREE.Color(colorHex).multiplyScalar(mult);
    const mat = new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    studio.add(mesh);
    temps.push(geo, mat);
  };

  const boxGeo = new THREE.BoxGeometry(20, 14, 20);
  const boxMat = new THREE.MeshBasicMaterial({ color: '#2b2826', side: THREE.BackSide });
  studio.add(new THREE.Mesh(boxGeo, boxMat));
  temps.push(boxGeo, boxMat);

  // 顶面暖白柔光箱、左侧晨光杏黄灯板、右侧冷灰青补光板、底部温和纸面漫反射
  addPanel(10, 10, '#fff7e8', 3.4, [0, 6.8, 0], [Math.PI / 2, 0, 0]);
  addPanel(10, 7, '#ffe1bf', 2.4, [9.8, 1.5, 2], [0, -Math.PI / 2, 0]);
  addPanel(10, 7, '#b8d0eb', 1.8, [-9.8, 1.2, -2], [0, Math.PI / 2, 0]);
  addPanel(12, 12, '#cbbba4', 0.9, [0, -6.8, 0], [-Math.PI / 2, 0, 0]);

  const rt = pmrem.fromScene(studio, 0.045);
  for (const item of temps) item.dispose();
  pmrem.dispose();
  return rt;
}

const FULLSCREEN_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const BLOOM_EXTRACT_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uSceneTex;
uniform float uThreshold;
uniform float uKnee;
varying vec2 vUv;

void main() {
  vec4 src = texture2D(uSceneTex, vUv);
  vec3 col = max(src.rgb, vec3(0.0));
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float soft = luma - uThreshold + uKnee;
  soft = clamp(soft, 0.0, 2.0 * uKnee);
  soft = soft * soft / (4.0 * uKnee + 0.0001);
  float contrib = max(soft, luma - uThreshold) / max(luma, 0.0001);
  vec3 bloom = min(col * contrib, vec3(4.0));
  gl_FragColor = vec4(bloom, 1.0);
}
`;

const BLOOM_BLUR_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uTex;
uniform vec2 uTexelStep;
varying vec2 vUv;

void main() {
  vec3 sum = texture2D(uTex, vUv).rgb * 0.227027;
  sum += texture2D(uTex, vUv + uTexelStep * 1.384615).rgb * 0.316216;
  sum += texture2D(uTex, vUv - uTexelStep * 1.384615).rgb * 0.316216;
  sum += texture2D(uTex, vUv + uTexelStep * 3.230769).rgb * 0.070270;
  sum += texture2D(uTex, vUv - uTexelStep * 3.230769).rgb * 0.070270;
  gl_FragColor = vec4(sum, 1.0);
}
`;

const COMPOSITE_FRAG = /* glsl */ `
precision highp float;

uniform sampler2D uSceneTex;
uniform sampler2D uBloom0;
uniform sampler2D uBloom1;
uniform sampler2D uBloom2;

uniform float uAspect;
uniform float uTime;
uniform float uExposure;
uniform float uBloomStrength;
uniform float uStarWeight;
uniform float uAuroraWeight;
uniform float uPaperGrain;
uniform float uFeverFactor;
uniform float uCloudWeight;
uniform float uCameraY;
uniform vec3 uCloudTint;
uniform vec3 uSkyTop;
uniform vec3 uSkyMid;
uniform vec3 uSkyBot;

varying vec2 vUv;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbmCloud(vec2 p) {
  float v = 0.0;
  float a = 0.54;
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p = p * 2.07 + vec2(13.4, 7.1);
    a *= 0.48;
  }
  return v;
}

vec3 acesFilm(vec3 x) {
  float a = 2.51;
  float b = 0.03;
  float c = 2.43;
  float d = 0.59;
  float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

vec3 linearToSrgb(vec3 c) {
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
  return mix(hi, lo, step(c, vec3(0.0031308)));
}

void main() {
  // R4.2：显示空间直出四重海拔天幕（绕过 ACES 压灰，保住晨光暖纸与杏桃云海清透感）
  float y = clamp(vUv.y, 0.0, 1.0);
  vec3 skyLow = mix(uSkyBot, uSkyMid, smoothstep(0.0, 0.54, y));
  vec3 skySrgb = mix(skyLow, uSkyTop, smoothstep(0.46, 1.0, y));

  // 晨光宣纸微纹理（极克制 1.4% 纤维质感）
  if (uPaperGrain > 0.02) {
    float n1 = hash21(floor(gl_FragCoord.xy * 0.5));
    float n2 = sin(vUv.y * 190.0 + sin(vUv.x * 16.0) * 1.4) * 0.5 + 0.5;
    float paper = ((n1 - 0.5) * 0.016 + (n2 - 0.5) * 0.008) * uPaperGrain;
    skySrgb += vec3(paper, paper * 0.96, paper * 0.85);
  }

  // 暮紫/星穹稀疏繁星（<= 600 颗量级，仅上中空域闪烁）
  if (uStarWeight > 0.01) {
    vec2 aspectUv = vec2(vUv.x * uAspect, vUv.y);
    vec2 cell = floor(aspectUv * 28.0);
    vec2 f = fract(aspectUv * 28.0) - 0.5;
    float rnd = hash21(cell);
    if (rnd > 0.938) {
      vec2 jit = vec2(hash21(cell + 13.7), hash21(cell + 47.3)) - 0.5;
      float d = length(f - jit * 0.56);
      float tw = 0.62 + 0.38 * sin(uTime * (1.8 + rnd * 4.5) + rnd * 60.0);
      float star = smoothstep(0.14, 0.015, d) * tw * smoothstep(0.18, 0.72, y) * uStarWeight;
      vec3 starCol = mix(vec3(0.84, 0.92, 1.0), vec3(1.0, 0.90, 0.74), fract(rnd * 19.3));
      skySrgb += starCol * star * 0.68;
    }
  }

  // 49+ 极光星穹双色丝带（青 #5fd6b8 与 淡紫 #a58bd6）
  if (uAuroraWeight > 0.01) {
    float x = vUv.x * 3.8;
    float wave1 = 0.68 + 0.08 * sin(x * 1.4 + uTime * 0.28) + 0.04 * cos(x * 2.7 - uTime * 0.19);
    float band1 = exp(-pow((y - wave1) / 0.095, 2.0)) * (0.65 + 0.35 * sin(x * 4.2 + uTime * 0.45));
    float wave2 = 0.78 + 0.07 * cos(x * 1.15 - uTime * 0.22) + 0.03 * sin(x * 3.1 + uTime * 0.31);
    float band2 = exp(-pow((y - wave2) / 0.11, 2.0)) * (0.6 + 0.4 * cos(x * 3.6 - uTime * 0.38));
    vec3 aurCol = vec3(0.373, 0.839, 0.722) * band1 * 0.36
                + vec3(0.647, 0.545, 0.839) * band2 * 0.30;
    skySrgb += aurCol * uAuroraWeight * smoothstep(0.35, 0.65, y);
  }

  // 显示空间手作层次云海（底部 3 层低对比视差云带 + 远景柔边卷云，严处 3D 宝塔之后）
  if (uCloudWeight > 0.02) {
    float sx = vUv.x * uAspect;
    // 下层主云海波脊（底部 0%-26%，3 层不同移速视差波浪轮廓）
    float ridge1 = 0.13 + 0.038 * sin(sx * 2.1 + uTime * 0.09) + 0.020 * cos(sx * 4.5 - uTime * 0.06);
    float sea1 = (1.0 - smoothstep(ridge1 - 0.045, ridge1 + 0.030, y)) * 0.56;

    float ridge2 = 0.21 + 0.042 * cos(sx * 1.65 - uTime * 0.065 + 1.4) + 0.018 * sin(sx * 3.8 + uTime * 0.05);
    float sea2 = (1.0 - smoothstep(ridge2 - 0.055, ridge2 + 0.035, y)) * 0.38;

    float ridge3 = 0.29 + 0.036 * sin(sx * 1.25 + uTime * 0.04 + 2.8) + 0.016 * cos(sx * 2.9 - uTime * 0.03);
    float sea3 = (1.0 - smoothstep(ridge3 - 0.060, ridge3 + 0.040, y)) * 0.24;

    // 远空清晰柔边手作扁云片（中空 44%-72%，避免灰污团块）
    float puffField = fbmCloud(vec2(sx * 1.35 + uTime * 0.015, y * 5.2 + uCameraY * 0.014));
    float midBand = smoothstep(0.40, 0.52, y) * (1.0 - smoothstep(0.68, 0.80, y));
    float midPuff = smoothstep(0.60, 0.74, puffField) * midBand * 0.22;

    // 提高前景云海波脊与云谷明度差（+6%），使杏桃云海三层视差层次清晰可辨
    vec3 colValley = mix(uSkyBot * 0.90, uCloudTint * 0.92, 0.50);
    vec3 colMidCloud = mix(uCloudTint * 0.96, vec3(0.985, 0.928, 0.868), 0.35);
    vec3 colCrest = mix(uCloudTint, vec3(0.992, 0.962, 0.922), 0.58);
    skySrgb = mix(skySrgb, colValley, clamp(sea3 * uCloudWeight, 0.0, 0.38));
    skySrgb = mix(skySrgb, colMidCloud, clamp((sea2 + midPuff) * uCloudWeight, 0.0, 0.52));
    skySrgb = mix(skySrgb, colCrest, clamp(sea1 * uCloudWeight, 0.0, 0.68));
  }

  // 读取 Pass 1 透明底线性 HDR 主场景与 3 级 Bloom 金字塔
  vec4 fg = texture2D(uSceneTex, vUv);
  vec3 bloomSum = texture2D(uBloom0, vUv).rgb * 0.50
                + texture2D(uBloom1, vUv).rgb * 0.30
                + texture2D(uBloom2, vUv).rgb * 0.20;

  // C07：safeCov >= 0.25 解预乘；仅在纯加色光晕（cov≈0）走加色分支，NormalBlending 半透金环/微尘严格按 cov 混合不溢白
  float cov = clamp(fg.a, 0.0, 1.0);
  float safeCov = max(cov, 0.25);
  vec3 surfaceCol = linearToSrgb(acesFilm(max(fg.rgb / safeCov, vec3(0.0)) * uExposure)) * cov;
  vec3 additiveCol = linearToSrgb(acesFilm(max(fg.rgb, vec3(0.0)) * uExposure));
  vec3 fgMapped = mix(additiveCol, surfaceCol, smoothstep(0.004, 0.05, cov));
  vec3 bloomMapped = linearToSrgb(acesFilm(max(bloomSum * uBloomStrength, vec3(0.0))));

  vec3 outColor = skySrgb * (1.0 - cov) + fgMapped + bloomMapped * 0.70;

  // 黄金共鸣边缘轻暖奶油金晕（绝不发柠檬黄、绝不遮挡画面）
  if (uFeverFactor > 0.01) {
    vec2 ndc = vUv * 2.0 - 1.0;
    float edge = smoothstep(0.66, 1.35, length(ndc));
    outColor = mix(outColor, vec3(0.988, 0.922, 0.784), edge * uFeverFactor * 0.16);
  }

  float dither = (hash21(gl_FragCoord.xy + fract(uTime * 17.0)) - 0.5) / 255.0;
  gl_FragColor = vec4(clamp(outColor + dither, 0.0, 1.0), 1.0);
}
`;

/** 创建正交等距主渲染器、隔帧跟随软阴影、常驻四光源与 3 级 Bloom 终合成管线 */
export function createStageRenderer(container) {
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping; // 终合成单次 ACES，防双重映射
  renderer.info.autoReset = false;            // C04：帧首清零统计全帧真实 DC
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;      // 隔帧刷新柔和投影

  container.innerHTML = '';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = null;

  const pmremRT = bakeGalleryPmrem(renderer);
  scene.environment = pmremRT.texture;
  scene.environmentIntensity = 0.62;

  const camera = new THREE.OrthographicCamera(-9, 9, 5.25, -5.25, -80, 180);

  // 常驻四光源（R7.2：全程零增删、不切 castShadow，2048 柔和投影根除切面边界伪影）
  const sunMoonLight = new THREE.DirectionalLight('#fff1d8', 2.10);
  sunMoonLight.castShadow = true;
  sunMoonLight.shadow.mapSize.set(2048, 2048);
  sunMoonLight.shadow.radius = 4;
  sunMoonLight.shadow.camera.near = 1;
  sunMoonLight.shadow.camera.far = 68;
  sunMoonLight.shadow.camera.left = -8.5;
  sunMoonLight.shadow.camera.right = 8.5;
  sunMoonLight.shadow.camera.top = 11.5;
  sunMoonLight.shadow.camera.bottom = -11.5;
  sunMoonLight.shadow.bias = -0.0005;
  sunMoonLight.shadow.normalBias = 0.02;
  scene.add(sunMoonLight);
  scene.add(sunMoonLight.target);

  const hemiLight = new THREE.HemisphereLight('#fff9eb', '#c9b38f', 0.90);
  scene.add(hemiLight);

  const nightRimLight = new THREE.DirectionalLight('#9fb4ff', 0.04);
  nightRimLight.position.set(-14, 9, 5);
  scene.add(nightRimLight);

  const windowWarmLight = new THREE.PointLight('#ffd07b', 0.001, 10.0, 1.8);
  windowWarmLight.position.set(2.4, 2.0, 2.4);
  scene.add(windowWarmLight);

  // 离屏 HalfFloat 主场景与 3 级 Bloom 渲染目标
  const isWebGL2 = renderer.capabilities.isWebGL2;
  const rtType = isWebGL2 ? THREE.HalfFloatType : THREE.UnsignedByteType;
  const makeBloomRT = (w, h) => new THREE.WebGLRenderTarget(Math.max(2, w), Math.max(2, h), {
    type: rtType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
    stencilBuffer: false,
    samples: 0,
  });

  const sceneRT = new THREE.WebGLRenderTarget(2, 2, {
    type: rtType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
    stencilBuffer: false,
    samples: isWebGL2 ? 4 : 0,
  });

  const bloomA = [makeBloomRT(2, 2), makeBloomRT(2, 2), makeBloomRT(2, 2)];
  const bloomB = [makeBloomRT(2, 2), makeBloomRT(2, 2), makeBloomRT(2, 2)];

  const fsGeo = createFullscreenTriangleGeo();
  const fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const extractMat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: BLOOM_EXTRACT_FRAG,
    uniforms: {
      uSceneTex: { value: sceneRT.texture },
      uThreshold: { value: 1.24 },
      uKnee: { value: 0.42 },
    },
    depthTest: false,
    depthWrite: false,
  });
  const extractScene = new THREE.Scene();
  extractScene.add(new THREE.Mesh(fsGeo, extractMat));

  const blurMat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: BLOOM_BLUR_FRAG,
    uniforms: {
      uTex: { value: null },
      uTexelStep: { value: new THREE.Vector2(1 / 512, 0) },
    },
    depthTest: false,
    depthWrite: false,
  });
  const blurScene = new THREE.Scene();
  blurScene.add(new THREE.Mesh(fsGeo, blurMat));

  const compositeMat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: COMPOSITE_FRAG,
    uniforms: {
      uSceneTex: { value: sceneRT.texture },
      uBloom0: { value: bloomA[0].texture },
      uBloom1: { value: bloomA[1].texture },
      uBloom2: { value: bloomA[2].texture },
      uAspect: { value: 16 / 9 },
      uTime: { value: 0 },
      uExposure: { value: 0.96 },
      uBloomStrength: { value: 0.12 },
      uStarWeight: { value: 0.0 },
      uAuroraWeight: { value: 0.0 },
      uPaperGrain: { value: 1.0 },
      uFeverFactor: { value: 0.0 },
      uCloudWeight: { value: 0.55 },
      uCameraY: { value: 0.9 },
      uCloudTint: { value: new THREE.Vector3(1.0, 0.99, 0.96) },
      uSkyTop: { value: new THREE.Vector3(0.98, 0.96, 0.89) },
      uSkyMid: { value: new THREE.Vector3(0.94, 0.89, 0.76) },
      uSkyBot: { value: new THREE.Vector3(0.89, 0.81, 0.62) },
    },
    depthTest: false,
    depthWrite: false,
  });
  const compositeScene = new THREE.Scene();
  compositeScene.add(new THREE.Mesh(fsGeo, compositeMat));

  // 相机跟焦与 360° 巡礼球坐标状态
  const camState = {
    mode: 'play', // 'play' | 'showcase'
    focusY: 0.9,
    targetFocusY: 0.9,
    azimuth: CAM_BASE_AZIMUTH,
    targetAzimuth: CAM_BASE_AZIMUTH,
    elevation: CAM_BASE_ELEVATION,
    targetElevation: CAM_BASE_ELEVATION,
    frustumHalfH: ORTHO_BASE_FRUSTUM * 0.5,
    targetFrustumHalfH: ORTHO_BASE_FRUSTUM * 0.5,
    userZoom: 1.0,
    targetUserZoom: 1.0,
    panY: 0.0,
    targetPanY: 0.0,
    panMin: -1.0,
    panMax: 2.0,
    autoOrbitSpeed: 0.0,
  };

  let dprCap = 1.6;
  let slowFrameStreak = 0;
  let frameCounter = 0;
  let lastDrawCalls = 0;
  let viewportW = 1280;
  let viewportH = 720;
  let customOverride = null;

  /** 按视口宽高比更新正交投影边界，竖屏自动按 MIN_ORTHO_HALF_W 扩幅防裁切 */
  function applyOrthoProjection() {
    const aspect = viewportW / Math.max(1, viewportH);
    const desiredHalfH = camState.frustumHalfH / Math.max(0.35, camState.userZoom);
    const minHalfW = (camState.mode === 'showcase' ? 5.2 : MIN_ORTHO_HALF_W) / Math.max(0.45, camState.userZoom);
    const halfW = Math.max(desiredHalfH * aspect, minHalfW);
    const halfH = halfW / Math.max(aspect, 0.25);

    camera.left = -halfW;
    camera.right = halfW;
    camera.top = halfH;
    camera.bottom = -halfH;
    camera.updateProjectionMatrix();
    compositeMat.uniforms.uAspect.value = aspect;
  }

  /** 按新容器尺寸调整渲染器与 3 级 Bloom 目标并刷新正交相机 */
  function resize(w, h) {
    viewportW = Math.max(2, Math.floor(w));
    viewportH = Math.max(2, Math.floor(h));
    const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
    renderer.setPixelRatio(dpr);
    renderer.setSize(viewportW, viewportH, false);

    const pw = Math.max(2, Math.floor(viewportW * dpr));
    const ph = Math.max(2, Math.floor(viewportH * dpr));
    sceneRT.setSize(pw, ph);

    let bw = pw;
    let bh = ph;
    for (let i = 0; i < 3; i += 1) {
      bw = Math.max(2, Math.floor(bw * 0.5));
      bh = Math.max(2, Math.floor(bh * 0.5));
      bloomA[i].setSize(bw, bh);
      bloomB[i].setSize(bw, bh);
    }
    applyOrthoProjection();
  }

  function setPlayFocus(topY, immediate = false) {
    camState.mode = 'play';
    const aspect = viewportW / Math.max(1, viewportH);
    const portraitLift = aspect < 0.75 ? -0.75 : 0.0;
    camState.targetFocusY = Math.max(0.7, topY + 0.55 + portraitLift);
    camState.targetAzimuth = CAM_BASE_AZIMUTH;
    camState.targetElevation = CAM_BASE_ELEVATION;
    camState.targetFrustumHalfH = ORTHO_BASE_FRUSTUM * 0.5;
    camState.targetUserZoom = 1.0;
    camState.targetPanY = 0;
    camState.autoOrbitSpeed = 0;
    if (immediate) {
      camState.focusY = camState.targetFocusY;
      camState.azimuth = camState.targetAzimuth;
      camState.elevation = camState.targetElevation;
      camState.frustumHalfH = camState.targetFrustumHalfH;
      camState.userZoom = 1.0;
      camState.panY = 0;
    }
  }

  function enterShowcaseMode(bounds, immediate = false) {
    camState.mode = 'showcase';
    const span = Math.max(4.6, bounds.yMax - bounds.yMin);
    const centerY = (bounds.yMin + bounds.yMax) * 0.5;
    // 适配上 135px / 下 125px 安全区，留出完整塔顶与云岛锥底呼吸留白
    const projectedSpan = span * 0.88 + 2.4;
    camState.targetFocusY = centerY + 0.15;
    camState.targetFrustumHalfH = Math.max(ORTHO_BASE_FRUSTUM * 0.56, projectedSpan / (2 * 0.56));
    camState.targetElevation = THREE.MathUtils.degToRad(27);
    camState.targetUserZoom = 1.0;
    camState.targetPanY = 0;
    camState.panMin = -span * 0.42;
    camState.panMax = span * 0.42;
    camState.autoOrbitSpeed = 0.14;
    if (immediate) {
      camState.focusY = camState.targetFocusY;
      camState.frustumHalfH = camState.targetFrustumHalfH;
      camState.elevation = camState.targetElevation;
      camState.userZoom = 1.0;
      camState.panY = 0;
    }
  }

  function orbitBy(dx, dy) {
    if (camState.mode !== 'showcase') return;
    camState.autoOrbitSpeed = 0;
    camState.targetAzimuth -= dx * 0.0075;
    // 极角限制 20°-78°，防止翻转穿入浮岛底部
    camState.targetElevation = THREE.MathUtils.clamp(
      camState.targetElevation + dy * 0.0055,
      THREE.MathUtils.degToRad(20),
      THREE.MathUtils.degToRad(78),
    );
  }

  function zoomBy(deltaY) {
    if (camState.mode !== 'showcase') return;
    const factor = Math.exp(-deltaY * 0.0012);
    camState.targetUserZoom = THREE.MathUtils.clamp(camState.targetUserZoom * factor, 0.55, 2.4);
  }

  function panShowcaseY(deltaPx) {
    if (camState.mode !== 'showcase') return;
    camState.targetPanY = THREE.MathUtils.clamp(
      camState.targetPanY + deltaPx * 0.018,
      camState.panMin,
      camState.panMax,
    );
  }

  function setOrbitPose(azimuthRad, elevationRad, zoom = 1.0, panY = 0) {
    camState.autoOrbitSpeed = 0;
    camState.azimuth = camState.targetAzimuth = azimuthRad;
    camState.elevation = camState.targetElevation = THREE.MathUtils.clamp(
      elevationRad,
      THREE.MathUtils.degToRad(20),
      THREE.MathUtils.degToRad(78),
    );
    camState.userZoom = camState.targetUserZoom = THREE.MathUtils.clamp(zoom, 0.55, 2.4);
    camState.panY = camState.targetPanY = THREE.MathUtils.clamp(panY, camState.panMin, camState.panMax);
  }

  function setCameraOverride(cfg) {
    customOverride = cfg || null;
  }

  /** 按 dt 平滑同步相机、四盏常驻光源与显示空间天幕 Uniform */
  function syncCameraAndLights(dt, atmo, shakeY = 0, warmLightY = 2.0, feverFactor = 0) {
    const k = dt > 0 ? 1 - Math.exp(-dt * 7.5) : 1.0;
    if (camState.mode === 'showcase' && dt > 0 && camState.autoOrbitSpeed > 0) {
      camState.targetAzimuth += camState.autoOrbitSpeed * dt;
    }

    camState.focusY += (camState.targetFocusY - camState.focusY) * k;
    camState.azimuth += (camState.targetAzimuth - camState.azimuth) * k;
    camState.elevation += (camState.targetElevation - camState.elevation) * k;
    camState.frustumHalfH += (camState.targetFrustumHalfH - camState.frustumHalfH) * k;
    camState.userZoom += (camState.targetUserZoom - camState.userZoom) * k;
    camState.panY += (camState.targetPanY - camState.panY) * k;

    if (customOverride) {
      const { focusY, azimuth, elevation, frustumHalfH } = customOverride;
      const aspect = viewportW / Math.max(1, viewportH);
      const halfH = frustumHalfH;
      const halfW = halfH * aspect;
      camera.left = -halfW;
      camera.right = halfW;
      camera.top = halfH;
      camera.bottom = -halfH;
      camera.updateProjectionMatrix();
      const cE = Math.cos(elevation);
      camera.position.set(
        Math.sin(azimuth) * cE * CAM_ORBIT_RADIUS,
        focusY + Math.sin(elevation) * CAM_ORBIT_RADIUS,
        Math.cos(azimuth) * cE * CAM_ORBIT_RADIUS,
      );
      camera.lookAt(0, focusY, 0);
    } else {
      applyOrthoProjection();
      const targetY = camState.focusY + camState.panY + shakeY;
      const cE = Math.cos(camState.elevation);
      camera.position.set(
        Math.sin(camState.azimuth) * cE * CAM_ORBIT_RADIUS,
        targetY + Math.sin(camState.elevation) * CAM_ORBIT_RADIUS,
        Math.cos(camState.azimuth) * cE * CAM_ORBIT_RADIUS,
      );
      camera.lookAt(0, targetY, 0);
    }

    // 常驻四光源随海拔与塔顶位置平滑同步（零重编译，sRGB 显式转线性防偏灰 C07）
    const lightFocusY = customOverride ? customOverride.focusY : camState.focusY;
    sunMoonLight.color.setRGB(atmo.sunCol[0], atmo.sunCol[1], atmo.sunCol[2], THREE.SRGBColorSpace);
    sunMoonLight.intensity = atmo.sunInt;
    sunMoonLight.position.set(9.5, lightFocusY + 17.5, 11.5);
    sunMoonLight.target.position.set(0, lightFocusY, 0);
    sunMoonLight.target.updateMatrixWorld();

    // 巡礼态动态适配阴影覆盖半高
    const shadowHalf = camState.mode === 'showcase' ? Math.min(26, Math.max(12, camState.frustumHalfH * 1.45)) : 12;
    if (Math.abs(sunMoonLight.shadow.camera.top - shadowHalf) > 0.5) {
      sunMoonLight.shadow.camera.top = shadowHalf;
      sunMoonLight.shadow.camera.bottom = -shadowHalf;
      sunMoonLight.shadow.camera.updateProjectionMatrix();
    }

    hemiLight.color.setRGB(atmo.hemiSky[0], atmo.hemiSky[1], atmo.hemiSky[2], THREE.SRGBColorSpace);
    hemiLight.groundColor.setRGB(atmo.hemiGnd[0], atmo.hemiGnd[1], atmo.hemiGnd[2], THREE.SRGBColorSpace);
    hemiLight.intensity = atmo.hemiInt;

    nightRimLight.intensity = atmo.rimInt;
    nightRimLight.position.set(-14, lightFocusY + 7.0, 5);

    windowWarmLight.position.set(2.4, warmLightY, 2.4);
    windowWarmLight.intensity = atmo.windowLightInt;

    scene.environmentIntensity = atmo.envInt;
    extractMat.uniforms.uThreshold.value = atmo.bloomThreshold;
    compositeMat.uniforms.uExposure.value = atmo.exposure;
    compositeMat.uniforms.uBloomStrength.value = atmo.bloomStrength;
    compositeMat.uniforms.uStarWeight.value = atmo.starWeight;
    compositeMat.uniforms.uAuroraWeight.value = atmo.auroraWeight;
    compositeMat.uniforms.uPaperGrain.value = atmo.paperGrain;
    compositeMat.uniforms.uFeverFactor.value = feverFactor;
    compositeMat.uniforms.uCloudWeight.value = atmo.cloudWeight;
    compositeMat.uniforms.uCameraY.value = lightFocusY;
    compositeMat.uniforms.uCloudTint.value.set(atmo.cloudTint[0], atmo.cloudTint[1], atmo.cloudTint[2]);
    compositeMat.uniforms.uSkyTop.value.set(atmo.skyTop[0], atmo.skyTop[1], atmo.skyTop[2]);
    compositeMat.uniforms.uSkyMid.value.set(atmo.skyMid[0], atmo.skyMid[1], atmo.skyMid[2]);
    compositeMat.uniforms.uSkyBot.value.set(atmo.skyBot[0], atmo.skyBot[1], atmo.skyBot[2]);
  }

  /** 启动一次性 PSO 预热：主场景、阴影图、Bloom 提取/模糊与终合成全链路预编译（C10） */
  function compileWarmup(warmupHook) {
    const restore = typeof warmupHook === 'function' ? warmupHook() : null;
    renderer.shadowMap.needsUpdate = true;
    renderer.setRenderTarget(sceneRT);
    renderer.setClearColor(0x000000, 0.0);
    renderer.clear();
    renderer.compile(scene, camera);
    renderer.render(scene, camera);

    extractMat.uniforms.uSceneTex.value = sceneRT.texture;
    renderer.setRenderTarget(bloomA[0]);
    renderer.render(extractScene, fsCam);

    blurMat.uniforms.uTex.value = bloomA[0].texture;
    blurMat.uniforms.uTexelStep.value.set(1 / Math.max(1, bloomA[0].width), 0);
    renderer.setRenderTarget(bloomB[0]);
    renderer.render(blurScene, fsCam);

    renderer.setRenderTarget(null);
    renderer.render(compositeScene, fsCam);
    if (typeof restore === 'function') restore();
    renderer.info.reset();
  }

  /** 执行完整三阶段渲染并统计全帧真实 DrawCall（C04） */
  function renderFrame({ timeSec, frameMs = 16, forceShadow = false }) {
    if (frameMs > 20.5 && dprCap > 1.05) {
      slowFrameStreak += 1;
      if (slowFrameStreak >= 45) {
        dprCap = 1.0;
        slowFrameStreak = 0;
        resize(viewportW, viewportH);
      }
    } else {
      slowFrameStreak = 0;
    }

    // 隔帧更新柔和投影（暂停或强制单帧刷新时即时更新）
    frameCounter += 1;
    if (forceShadow || frameCounter % 2 === 0) {
      renderer.shadowMap.needsUpdate = true;
    }

    renderer.info.reset();

    // Pass 1：透明底线性 HDR 主场景
    renderer.setRenderTarget(sceneRT);
    renderer.setClearColor(0x000000, 0.0);
    renderer.clear();
    renderer.render(scene, camera);

    // Pass 2：3 级 Alpha 安全金字塔 Bloom
    extractMat.uniforms.uSceneTex.value = sceneRT.texture;
    renderer.setRenderTarget(bloomA[0]);
    renderer.render(extractScene, fsCam);

    for (let i = 0; i < 3; i += 1) {
      const src = i === 0 ? bloomA[0] : bloomA[i - 1];
      const dstA = bloomA[i];
      const dstB = bloomB[i];
      blurMat.uniforms.uTex.value = src.texture;
      blurMat.uniforms.uTexelStep.value.set(1 / Math.max(1, dstA.width), 0);
      renderer.setRenderTarget(dstB);
      renderer.render(blurScene, fsCam);

      blurMat.uniforms.uTex.value = dstB.texture;
      blurMat.uniforms.uTexelStep.value.set(0, 1 / Math.max(1, dstA.height));
      renderer.setRenderTarget(dstA);
      renderer.render(blurScene, fsCam);
    }

    // Pass 3：显示空间四重天幕 + safeCov>=0.25 单次 ACES 终合成
    compositeMat.uniforms.uTime.value = timeSec;
    renderer.setRenderTarget(null);
    renderer.render(compositeScene, fsCam);

    lastDrawCalls = renderer.info.render.calls;
  }

  /** 释放全部渲染目标、阴影图、PMREM 与后处理着色器显存 */
  function dispose() {
    if (sunMoonLight.shadow.map) sunMoonLight.shadow.map.dispose();
    sceneRT.dispose();
    for (let i = 0; i < 3; i += 1) {
      bloomA[i].dispose();
      bloomB[i].dispose();
    }
    pmremRT.dispose();
    fsGeo.dispose();
    extractMat.dispose();
    blurMat.dispose();
    compositeMat.dispose();
    renderer.dispose();
  }

  resize(container.clientWidth || 1280, container.clientHeight || 720);

  return {
    renderer,
    scene,
    camera,
    resize,
    setPlayFocus,
    enterShowcaseMode,
    orbitBy,
    zoomBy,
    panShowcaseY,
    setOrbitPose,
    setCameraOverride,
    syncCameraAndLights,
    compileWarmup,
    renderFrame,
    getFocusY: () => camState.focusY,
    getOrthoHalfH: () => camera.top,
    getDrawCalls: () => lastDrawCalls,
    getMemoryInfo: () => ({
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
    }),
    getViewport: () => ({ width: viewportW, height: viewportH }),
    dispose,
  };
}
