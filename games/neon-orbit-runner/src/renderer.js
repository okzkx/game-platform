/**
 * 《霓虹轨道冲刺 V2》L1 离线渲染管线：
 * - WebGLRenderer（preserveDrawingBuffer: true + autoReset: false 统计全帧真实 DC，C04）
 * - 离线赛博双色 PMREM 棚拍灯盒（禁用高耗 transmission，R3.3）
 * - 常驻 5 光源零重编译（切空域仅插值颜色/强度，R7.2）
 * - 4 级降/升采样金字塔柔和 Bloom + 显示空间防灰星海天幕（R4.2）
 * - 屏幕空间宽高比校正 1:1 硬切三环扫描线正圆落日（C05）
 * - 平滑解预乘防地平线 1px 白线终合成（C07）+ 加色层 Alpha 保护（R4.3）
 */

import * as THREE from 'three';
import {
  CAM_BASE_FOV,
  CAM_BASE_Y,
  CAM_BASE_Z,
  CAM_LOOK_AHEAD_Z,
  ZONES,
  hexToRgb01,
} from './constants.js';

/** 为透明背景上的加色或常规透明光效锁定 Alpha 保护混合（R4.3） */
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

/** 烘焙一次性离线赛博棚拍盒 PMREM 环境贴图并立即释放临时暗箱 */
function bakeCyberPmrem(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const studio = new THREE.Scene();
  studio.background = new THREE.Color(0x05060f);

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

  // 20×10×20m 反向暗箱内壁
  const roomGeo = new THREE.BoxGeometry(20, 10, 20);
  const roomMat = new THREE.MeshBasicMaterial({ color: 0x05060f, side: THREE.BackSide });
  studio.add(new THREE.Mesh(roomGeo, roomMat));
  temps.push(roomGeo, roomMat);

  // 冷青顶光条、右暖橙侧轮廓、左洋红侧轮廓、前向落日柔光箱、冷蓝底补板
  addPanel(1.6, 14, '#9be8ff', 6.0, [0, 4.9, 0], [Math.PI / 2, 0, 0]);
  addPanel(10, 6.0, '#ff7b39', 4.0, [9.8, 0.8, 0], [0, -Math.PI / 2, 0]);
  addPanel(10, 6.0, '#f43f5e', 4.0, [-9.8, 0.8, 0], [0, Math.PI / 2, 0]);
  addPanel(6.0, 5.0, '#fff1c4', 2.8, [0, 1.5, -9.8], [0, 0, 0]);
  addPanel(10, 10, '#224499', 1.2, [0, -4.8, 0], [-Math.PI / 2, 0, 0]);

  const rt = pmrem.fromScene(studio, 0.04);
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
  vec3 bloom = col * contrib;
  // 限幅防局部超亮像素炸穿金字塔
  bloom = min(bloom, vec3(6.0));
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
uniform sampler2D uBloom3;

uniform float uAspect;
uniform float uFovRad;
uniform float uTime;
uniform float uExposure;
uniform float uBloomStrength;
uniform float uOverdriveMix;
uniform float uSmashFlash;
uniform float uZoneIndexMix; // 0 -> Zone1, 1 -> Zone2, 2 -> Zone3

uniform vec2 uSunNdc;
uniform vec3 uSkyTop;
uniform vec3 uSkyMid;
uniform vec3 uSkyHorizon;
uniform vec3 uSunTop;
uniform vec3 uSunMid;
uniform vec3 uSunBot;
uniform vec3 uNeonAccent;
uniform mat4 uInvRotProj;

varying vec2 vUv;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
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
  vec2 ndc = vUv * 2.0 - 1.0;

  // 反求世界视线方向（仅旋转不含平移，用于天穹渐变与星海定位）
  vec4 rayClip = uInvRotProj * vec4(ndc, 1.0, 1.0);
  vec3 dir = normalize(rayClip.xyz / max(abs(rayClip.w), 0.0001));

  // 显示空间直出三段天幕（R4.2：绕过 ACES 压灰）
  float elev = clamp(dir.y, -0.35, 1.0);
  float horizonBand = exp(-abs(elev - 0.02) * 8.5);
  vec3 skySrgb = mix(uSkyMid, uSkyTop, smoothstep(0.06, 0.56, elev));
  skySrgb = mix(skySrgb, uSkyHorizon, clamp(horizonBand * 0.82, 0.0, 1.0));
  // 地平线以下深渊暗化
  skySrgb = mix(skySrgb, uSkyTop * 0.45, smoothstep(0.0, -0.26, elev));

  // 深空微星（仅上中空域，保持 ≥65% 干净深邃背景）
  if (elev > 0.06) {
    vec2 starUv = vec2(atan(dir.x, -dir.z) * 42.0, elev * 86.0);
    vec2 cell = floor(starUv);
    vec2 f = fract(starUv) - 0.5;
    float rnd = hash21(cell);
    if (rnd > 0.962) {
      vec2 jitter = vec2(hash21(cell + 17.1), hash21(cell + 53.7)) - 0.5;
      float d = length(f - jitter * 0.55);
      float twinkle = 0.65 + 0.35 * sin(uTime * (2.0 + rnd * 5.0) + rnd * 62.0);
      float star = smoothstep(0.16, 0.02, d) * twinkle * smoothstep(0.08, 0.24, elev);
      vec3 starTint = mix(vec3(0.78, 0.90, 1.0), uSunTop, fract(rnd * 31.7));
      skySrgb += starTint * star * 0.68;
    }
  }

  // C05：宽 FOV 屏幕空间宽高比校正 1:1 硬切三环扫描线正圆落日
  vec2 sunDelta = vec2((ndc.x - uSunNdc.x) * uAspect, ndc.y - uSunNdc.y);
  float sunDist = length(sunDelta);
  float fovScale = tan(radians(31.0)) / max(tan(uFovRad * 0.5), 0.15);
  float sunRadius = 0.235 * fovScale;
  float aa = max(fwidth(sunDist), 0.0018);

  // 克制大气外光晕（保持在落日背后，不冲白星海）
  float outerGlow = exp(-max(sunDist - sunRadius * 0.72, 0.0) * 6.5) * 0.42;
  skySrgb += mix(uSunMid, uSunTop, 0.35) * outerGlow;

  float discMask = 1.0 - smoothstep(sunRadius - aa, sunRadius + aa, sunDist);
  float h = clamp((sunDelta.y / max(sunRadius, 0.001) + 1.0) * 0.5, 0.0, 1.0);
  // 硬切三环色带（顶/中/底）
  vec3 sunCol = mix(uSunBot, uSunMid, step(0.30, h));
  sunCol = mix(sunCol, uSunTop, step(0.64, h));

  // 下半部硬切水平扫描线（随高度递增缝宽，经典 Synthwave 识别锚点）
  float scanPhase = fract(h * 13.5 + uTime * 0.08);
  float cutDuty = clamp((0.54 - h) * 1.18, 0.0, 0.62) * step(h, 0.54);
  float scanMask = step(cutDuty, scanPhase);
  float finalSunMask = discMask * scanMask;
  skySrgb = mix(skySrgb, sunCol, finalSunMask);

  // Zone 3 冰白脉冲星外环细纹
  float pulsarRing = smoothstep(0.012, 0.0, abs(sunDist - sunRadius * 1.24))
                   * clamp(uZoneIndexMix - 1.2, 0.0, 1.0) * 0.55;
  skySrgb += uSunTop * pulsarRing;

  // 读取 Pass 1 透明底线性 HDR 主场景（过载撞碎瞬间触发极轻微径向色差增强冲击感）
  vec2 caDir = (vUv - 0.5) * (uSmashFlash * 0.009);
  vec4 fg = texture2D(uSceneTex, vUv);
  if (uSmashFlash > 0.01) {
    fg.r = texture2D(uSceneTex, vUv + caDir).r;
    fg.b = texture2D(uSceneTex, vUv - caDir).b;
  }
  vec3 bloomSum = texture2D(uBloom0, vUv).rgb * 0.38
                + texture2D(uBloom1, vUv).rgb * 0.30
                + texture2D(uBloom2, vUv).rgb * 0.20
                + texture2D(uBloom3, vUv).rgb * 0.12;

  // C07：平滑解预乘（safeCov >= 0.25 根除极小 alpha 炸出 1px 亮白边）
  float cov = clamp(fg.a, 0.0, 1.0);
  float safeCov = max(cov, 0.25);
  vec3 surfaceCol = linearToSrgb(acesFilm(max(fg.rgb / safeCov, vec3(0.0)) * uExposure)) * cov;
  vec3 additiveCol = linearToSrgb(acesFilm(max(fg.rgb, vec3(0.0)) * uExposure));
  vec3 fgMapped = mix(additiveCol, surfaceCol, smoothstep(0.01, 0.16, cov));
  vec3 bloomMapped = linearToSrgb(acesFilm(max(bloomSum * uBloomStrength, vec3(0.0))));

  vec3 outColor = skySrgb * (1.0 - cov) + fgMapped + bloomMapped * 0.78;
  // 过载撞碎 1 帧白金冲击闪光（上限 0.14 绝不糊白）
  outColor += vec3(0.95, 0.98, 1.0) * (uSmashFlash * 0.14);

  // 过载 6s 期间柔和暗角压边（#1b0b3a @ 0.32）强化高速隧道感并保中心通透
  float edgeDist = length(ndc * vec2(0.85, 0.95));
  float vignette = smoothstep(0.62, 1.42, edgeDist);
  vec3 odVignetteCol = vec3(0.106, 0.043, 0.227);
  outColor = mix(outColor, odVignetteCol, vignette * (0.12 + uOverdriveMix * 0.26));

  // 轻微 8-bit 蓝噪抖动防深空色带断层
  float dither = (hash21(gl_FragCoord.xy + fract(uTime * 17.0)) - 0.5) / 255.0;
  gl_FragColor = vec4(clamp(outColor + dither, 0.0, 1.0), 1.0);
}
`;

export function createStageRenderer(container) {
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping; // 终合成 Shader 统一执行 ACES，防双重映射
  renderer.info.autoReset = false; // C04：每帧帧首手动清零统计全帧真实 DC
  renderer.shadowMap.enabled = false;

  container.innerHTML = '';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = null;

  const pmremRT = bakeCyberPmrem(renderer);
  scene.environment = pmremRT.texture;
  scene.environmentIntensity = 0.85;

  const camera = new THREE.PerspectiveCamera(CAM_BASE_FOV, 16 / 9, 0.15, 260);
  camera.position.set(0, CAM_BASE_Y, CAM_BASE_Z);
  camera.lookAt(0, 1.15, CAM_LOOK_AHEAD_Z);

  // 常驻 5 光源（R7.2：全程零 add/remove，主光侧高倾角防中心轨面镜面过曝）
  const keyLight = new THREE.DirectionalLight('#ffb27a', 2.05);
  keyLight.position.set(14.0, 18.0, -22.0);
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight('#5b7cff', 0.95);
  fillLight.position.set(4.5, -2.0, 8.5);
  scene.add(fillLight);

  const thrusterLight = new THREE.PointLight('#22d3ee', 5.2, 7.5, 2.0);
  thrusterLight.position.set(0, 0.65, 1.8);
  scene.add(thrusterLight);

  const burstLight = new THREE.PointLight('#fbbf24', 0.001, 16.0, 1.8);
  burstLight.position.set(0, 1.4, -2.0);
  scene.add(burstLight);

  const hemiLight = new THREE.HemisphereLight('#2a2660', '#3a1a10', 0.48);
  scene.add(hemiLight);

  // 后处理渲染目标（透明底 HalfFloat 主场景 + 4 级 Bloom 金字塔）
  const isWebGL2 = renderer.capabilities.isWebGL2;
  const rtType = renderer.capabilities.isWebGL2 ? THREE.HalfFloatType : THREE.UnsignedByteType;

  const sceneRT = new THREE.WebGLRenderTarget(1280, 720, {
    type: rtType,
    format: THREE.RGBAFormat,
    depthBuffer: true,
    stencilBuffer: false,
    samples: isWebGL2 ? 4 : 0,
  });

  const bloomRTs = [];
  const bloomBlurRTs = [];
  for (let i = 0; i < 4; i++) {
    const opts = {
      type: rtType,
      format: THREE.RGBAFormat,
      depthBuffer: false,
      stencilBuffer: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    };
    bloomRTs.push(new THREE.WebGLRenderTarget(640 >> i, 360 >> i, opts));
    bloomBlurRTs.push(new THREE.WebGLRenderTarget(640 >> i, 360 >> i, opts));
  }

  const fsGeo = createFullscreenTriangleGeo();
  const fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const extractMat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: BLOOM_EXTRACT_FRAG,
    uniforms: {
      uSceneTex: { value: sceneRT.texture },
      uThreshold: { value: 1.48 },
      uKnee: { value: 0.55 },
    },
    depthTest: false,
    depthWrite: false,
  });

  const blurMat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: BLOOM_BLUR_FRAG,
    uniforms: {
      uTex: { value: null },
      uTexelStep: { value: new THREE.Vector2(1 / 640, 0) },
    },
    depthTest: false,
    depthWrite: false,
  });

  const compositeMat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: COMPOSITE_FRAG,
    uniforms: {
      uSceneTex: { value: sceneRT.texture },
      uBloom0: { value: bloomRTs[0].texture },
      uBloom1: { value: bloomRTs[1].texture },
      uBloom2: { value: bloomRTs[2].texture },
      uBloom3: { value: bloomRTs[3].texture },
      uAspect: { value: 16 / 9 },
      uFovRad: { value: THREE.MathUtils.degToRad(CAM_BASE_FOV) },
      uTime: { value: 0 },
      uExposure: { value: 1.0 },
      uBloomStrength: { value: 0.42 },
      uOverdriveMix: { value: 0 },
      uSmashFlash: { value: 0 },
      uZoneIndexMix: { value: 0 },
      uSunNdc: { value: new THREE.Vector2(0, 0.24) },
      uSkyTop: { value: new THREE.Vector3(...hexToRgb01(ZONES[0].skyTop)) },
      uSkyMid: { value: new THREE.Vector3(...hexToRgb01(ZONES[0].skyMid)) },
      uSkyHorizon: { value: new THREE.Vector3(...hexToRgb01(ZONES[0].skyHorizon)) },
      uSunTop: { value: new THREE.Vector3(...hexToRgb01(ZONES[0].sunTop)) },
      uSunMid: { value: new THREE.Vector3(...hexToRgb01(ZONES[0].sunMid)) },
      uSunBot: { value: new THREE.Vector3(...hexToRgb01(ZONES[0].sunBot)) },
      uNeonAccent: { value: new THREE.Vector3(...hexToRgb01(ZONES[0].neonPrimary)) },
      uInvRotProj: { value: new THREE.Matrix4() },
    },
    depthTest: false,
    depthWrite: false,
  });

  const postMesh = new THREE.Mesh(fsGeo, extractMat);
  const postScene = new THREE.Scene();
  postScene.add(postMesh);

  // 启动期一次性预解析三空域色板（热循环零 Hex 解析、零数组/Color 分配）
  const zoneCache = ZONES.map((z) => ({
    skyTop: new THREE.Vector3(...hexToRgb01(z.skyTop)),
    skyMid: new THREE.Vector3(...hexToRgb01(z.skyMid)),
    skyHorizon: new THREE.Vector3(...hexToRgb01(z.skyHorizon)),
    sunTop: new THREE.Vector3(...hexToRgb01(z.sunTop)),
    sunMid: new THREE.Vector3(...hexToRgb01(z.sunMid)),
    sunBot: new THREE.Vector3(...hexToRgb01(z.sunBot)),
    neonPrimary: new THREE.Vector3(...hexToRgb01(z.neonPrimary)),
    keyColor: new THREE.Color(z.keyColor),
    fillColor: new THREE.Color(z.fillColor),
    hemiSky: new THREE.Color(z.hemiSky),
    hemiGround: new THREE.Color(z.hemiGround),
    keyIntensity: z.keyIntensity * 0.80,
    fillIntensity: z.fillIntensity,
    hemiIntensity: z.hemiIntensity,
    exposure: z.exposure,
  }));

  // 预分配临时矩阵/向量（热循环零 GC）
  const _rotOnlyView = new THREE.Matrix4();
  const _rotProj = new THREE.Matrix4();
  const _sunWorldDir = new THREE.Vector3(0, 0.21, -1.0).normalize();
  const _sunClip = new THREE.Vector4();

  let currentDprCap = 1.6;
  let slowFrameStreak = 0;
  let lastDrawCalls = 0;
  let viewWidth = 1280;
  let viewHeight = 720;

  function resize() {
    const w = Math.max(320, Math.floor(container.clientWidth || window.innerWidth || 1280));
    const h = Math.max(240, Math.floor(container.clientHeight || window.innerHeight || 720));
    viewWidth = w;
    viewHeight = h;

    const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1.0), currentDprCap);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);

    const rw = Math.max(320, Math.floor(w * dpr));
    const rh = Math.max(240, Math.floor(h * dpr));
    sceneRT.setSize(rw, rh);

    for (let i = 0; i < 4; i++) {
      const bw = Math.max(16, rw >> (i + 1));
      const bh = Math.max(16, rh >> (i + 1));
      bloomRTs[i].setSize(bw, bh);
      bloomBlurRTs[i].setSize(bw, bh);
    }

    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    compositeMat.uniforms.uAspect.value = w / h;
  }

  /** 按当前空域混合与过载强度更新常驻光源与显示空间天幕（零重编译、零临时分配） */
  function updateAtmosphere(zoneBlend, overdriveMix, time, themeMode = 'dark') {
    const za = zoneCache[zoneBlend.fromIdx];
    const zb = zoneCache[zoneBlend.toIdx];
    const t = zoneBlend.t;

    compositeMat.uniforms.uSkyTop.value.lerpVectors(za.skyTop, zb.skyTop, t);
    compositeMat.uniforms.uSkyMid.value.lerpVectors(za.skyMid, zb.skyMid, t);
    compositeMat.uniforms.uSkyHorizon.value.lerpVectors(za.skyHorizon, zb.skyHorizon, t);
    compositeMat.uniforms.uSunTop.value.lerpVectors(za.sunTop, zb.sunTop, t);
    compositeMat.uniforms.uSunMid.value.lerpVectors(za.sunMid, zb.sunMid, t);
    compositeMat.uniforms.uSunBot.value.lerpVectors(za.sunBot, zb.sunBot, t);
    compositeMat.uniforms.uNeonAccent.value.lerpVectors(za.neonPrimary, zb.neonPrimary, t);

    const themeExposureBoost = themeMode === 'light' ? 0.04 : (themeMode === 'warm_beige' ? 0.02 : 0.0);
    compositeMat.uniforms.uExposure.value = THREE.MathUtils.lerp(za.exposure, zb.exposure, t) + themeExposureBoost + overdriveMix * 0.05;
    compositeMat.uniforms.uBloomStrength.value = 0.42 + overdriveMix * 0.20;
    compositeMat.uniforms.uOverdriveMix.value = overdriveMix;
    compositeMat.uniforms.uZoneIndexMix.value = zoneBlend.fromIdx + (zoneBlend.toIdx - zoneBlend.fromIdx) * t;
    compositeMat.uniforms.uTime.value = time;

    keyLight.color.lerpColors(za.keyColor, zb.keyColor, t);
    keyLight.intensity = THREE.MathUtils.lerp(za.keyIntensity, zb.keyIntensity, t) + overdriveMix * 0.3;

    fillLight.color.lerpColors(za.fillColor, zb.fillColor, t);
    fillLight.intensity = THREE.MathUtils.lerp(za.fillIntensity, zb.fillIntensity, t) + overdriveMix * 0.3;

    hemiLight.color.lerpColors(za.hemiSky, zb.hemiSky, t);
    hemiLight.groundColor.lerpColors(za.hemiGround, zb.hemiGround, t);
    hemiLight.intensity = THREE.MathUtils.lerp(za.hemiIntensity, zb.hemiIntensity, t);
  }

  function setSmashFlash(val) {
    compositeMat.uniforms.uSmashFlash.value = THREE.MathUtils.clamp(val, 0, 1);
  }

  /** 启动首帧前绑定实际 HalfFloat sceneRT 并激活全部 InstancedMesh 完成真实 PSO 预热 */
  function compileWarmup(warmupObjects = []) {
    const prevStates = [];
    for (const obj of warmupObjects) {
      if (!obj) continue;
      prevStates.push({
        obj,
        visible: obj.visible,
        isInst: Boolean(obj.isInstancedMesh),
        count: obj.isInstancedMesh ? obj.count : 0,
      });
      obj.visible = true;
      if (obj.isInstancedMesh && obj.count < 1) {
        obj.count = 1;
      }
    }
    renderer.setRenderTarget(sceneRT);
    renderer.compile(scene, camera);
    renderFrame();
    for (const item of prevStates) {
      item.obj.visible = item.visible;
      if (item.isInst) item.obj.count = item.count;
    }
  }

  /** 监测连续慢帧自动微调 DPR 守住 60+ FPS */
  function reportFrameMs(frameMs) {
    if (frameMs > 20 && currentDprCap > 1.0) {
      slowFrameStreak += 1;
      if (slowFrameStreak >= 45) {
        currentDprCap = 1.0;
        slowFrameStreak = 0;
        resize();
      }
    } else if (frameMs < 14) {
      slowFrameStreak = 0;
    }
  }

  function renderFrame() {
    renderer.info.reset(); // C04：帧首清零，汇总全部 Pass 真实 DrawCall

    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();

    // 更新天穹反投影矩阵（去除相机平移，仅保留旋转）与落日屏幕 NDC 中心
    _rotOnlyView.copy(camera.matrixWorldInverse);
    _rotOnlyView.elements[12] = 0;
    _rotOnlyView.elements[13] = 0;
    _rotOnlyView.elements[14] = 0;
    _rotProj.multiplyMatrices(camera.projectionMatrix, _rotOnlyView);
    compositeMat.uniforms.uInvRotProj.value.copy(_rotProj).invert();
    compositeMat.uniforms.uFovRad.value = THREE.MathUtils.degToRad(camera.fov);

    _sunClip.set(_sunWorldDir.x, _sunWorldDir.y, _sunWorldDir.z, 0.0).applyMatrix4(_rotProj);
    if (_sunClip.w > 0.001) {
      compositeMat.uniforms.uSunNdc.value.set(_sunClip.x / _sunClip.w, _sunClip.y / _sunClip.w);
    }

    // Pass 1：透明背景线性 HDR 主场景
    renderer.setRenderTarget(sceneRT);
    renderer.setClearColor(0x000000, 0.0);
    renderer.clear(true, true, false);
    renderer.render(scene, camera);

    // Pass 2：4 级降采样与可分离高斯模糊 Bloom 金字塔
    postMesh.material = extractMat;
    extractMat.uniforms.uSceneTex.value = sceneRT.texture;
    renderer.setRenderTarget(bloomRTs[0]);
    renderer.render(postScene, fsCam);

    postMesh.material = blurMat;
    for (let i = 0; i < 4; i++) {
      const srcTex = i === 0 ? bloomRTs[0].texture : bloomRTs[i - 1].texture;
      const bw = bloomRTs[i].width;
      const bh = bloomRTs[i].height;
      // 水平模糊
      blurMat.uniforms.uTex.value = srcTex;
      blurMat.uniforms.uTexelStep.value.set(1 / bw, 0);
      renderer.setRenderTarget(bloomBlurRTs[i]);
      renderer.render(postScene, fsCam);
      // 垂直模糊回写
      blurMat.uniforms.uTex.value = bloomBlurRTs[i].texture;
      blurMat.uniforms.uTexelStep.value.set(0, 1 / bh);
      renderer.setRenderTarget(bloomRTs[i]);
      renderer.render(postScene, fsCam);
    }

    // Pass 3：显示空间星海 + 1:1 正圆落日 + C07 平滑解预乘 ACES 终合成
    postMesh.material = compositeMat;
    renderer.setRenderTarget(null);
    renderer.render(postScene, fsCam);

    lastDrawCalls = renderer.info.render.calls;
  }

  function dispose() {
    sceneRT.dispose();
    for (let i = 0; i < 4; i++) {
      bloomRTs[i].dispose();
      bloomBlurRTs[i].dispose();
    }
    pmremRT.dispose();
    fsGeo.dispose();
    extractMat.dispose();
    blurMat.dispose();
    compositeMat.dispose();
    renderer.dispose();
  }

  resize();

  return {
    renderer,
    scene,
    camera,
    lights: { keyLight, fillLight, thrusterLight, burstLight, hemiLight },
    updateAtmosphere,
    setSmashFlash,
    compileWarmup,
    renderFrame,
    resize,
    reportFrameMs,
    getDrawCalls: () => lastDrawCalls,
    getViewport: () => ({ width: viewWidth, height: viewHeight }),
    dispose,
  };
}
