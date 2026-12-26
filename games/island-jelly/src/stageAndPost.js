// L1 舞台相机与 4 级金字塔后期层：正交阻尼动态追踪相机、镜头微震、离线 PMREM 环境盒、8 盏常驻零重编译光源、隔帧阴影、自适应 DPR 与 4 级保 Alpha 金字塔柔和 Bloom + 移轴 + 显示空间宣纸/圆月星空合成

import * as THREE from 'three';
import { clamp, lerp } from './mathNoise.js';

const FRUSTUM_HALF_H = 4.72;
const DEFAULT_THETA = Math.PI / 4; // 45° 等距方位角
const DEFAULT_PHI = (52 * Math.PI) / 180; // 约 38° 柔和俯角，清晰展露 2.6:1 厚水壁与 7 层切面
const CAMERA_DIST = 24.0;
const BLOOM_LEVELS = 4; // 1/2 -> 1/4 -> 1/8 -> 1/16 四级降采样金字塔

/** 构造离线程序化暖色渐变棚拍环境盒反射贴图（零外网 HDR） */
function createOfflineStudioEnvMap(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#efe4d0');

  // 包围渐变穹顶球体（顶暖白 #fff6e6 → 地平线 #f3dfc0 → 底暖棕 #8a6c4e）
  const domeGeo = new THREE.SphereGeometry(48, 24, 16);
  const dPos = domeGeo.attributes.position;
  const dCol = new Float32Array(dPos.count * 3);
  const cTop = new THREE.Color('#fff6e6');
  const cMid = new THREE.Color('#f3dfc0');
  const cBot = new THREE.Color('#8a6c4e');
  const tmpC = new THREE.Color();
  for (let i = 0; i < dPos.count; i += 1) {
    const ny = clamp(dPos.getY(i) / 48, -1, 1);
    if (ny >= 0) tmpC.copy(cMid).lerp(cTop, Math.pow(ny, 0.7));
    else tmpC.copy(cMid).lerp(cBot, Math.pow(-ny, 0.8));
    dCol[i * 3] = tmpC.r;
    dCol[i * 3 + 1] = tmpC.g;
    dCol[i * 3 + 2] = tmpC.b;
  }
  domeGeo.setAttribute('color', new THREE.BufferAttribute(dCol, 3));
  const domeMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide });
  envScene.add(new THREE.Mesh(domeGeo, domeMat));

  // 左上主柔光箱与右侧暖补光板，赋予果冻清漆温润丝滑高光条
  const panelGeoA = new THREE.PlaneGeometry(18, 10);
  const panelMatA = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.34, 2.22), side: THREE.DoubleSide });
  const panelA = new THREE.Mesh(panelGeoA, panelMatA);
  panelA.position.set(-16, 18, 14);
  panelA.lookAt(0, 0, 0);
  envScene.add(panelA);

  const panelGeoB = new THREE.PlaneGeometry(10, 14);
  const panelMatB = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.45, 1.32, 1.15), side: THREE.DoubleSide });
  const panelB = new THREE.Mesh(panelGeoB, panelMatB);
  panelB.position.set(18, 10, -12);
  panelB.lookAt(0, 0, 0);
  envScene.add(panelB);

  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  domeGeo.dispose();
  domeMat.dispose();
  panelGeoA.dispose();
  panelMatA.dispose();
  panelGeoB.dispose();
  panelMatB.dispose();
  return rt;
}

/** 单三角形全屏几何体（供金字塔后期 Pass 复用） */
function createFullscreenTriangleGeometry() {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3),
  );
  geo.setAttribute(
    'uv',
    new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2),
  );
  return geo;
}

const FULLSCREEN_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// 亮部软膝提取 + Karis 抗闪烁 5-Tap 降采样至 1/2 分辨率
const BLOOM_EXTRACT_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tScene;
uniform vec2 uTexel;
uniform float uThreshold;
varying vec2 vUv;

vec3 softExtract(vec2 uv) {
  vec4 s = texture2D(tScene, clamp(uv, vec2(0.001), vec2(0.999)));
  vec3 c = max(s.rgb, vec3(0.0));
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float knee = 0.28;
  float soft = clamp(lum - uThreshold + knee, 0.0, 2.0 * knee);
  soft = (soft * soft) / max(4.0 * knee, 1e-4);
  float contrib = max(soft, lum - uThreshold) / max(lum, 1e-4);
  vec3 bright = c * clamp(contrib, 0.0, 2.2);
  // Karis 亮度加权抑制孤立亚像素闪烁
  return bright / (1.0 + dot(bright, vec3(0.2126, 0.7152, 0.0722)) * 0.25);
}

void main() {
  vec3 c0 = softExtract(vUv);
  vec3 c1 = softExtract(vUv + vec2(-uTexel.x, -uTexel.y));
  vec3 c2 = softExtract(vUv + vec2( uTexel.x, -uTexel.y));
  vec3 c3 = softExtract(vUv + vec2(-uTexel.x,  uTexel.y));
  vec3 c4 = softExtract(vUv + vec2( uTexel.x,  uTexel.y));
  vec3 avg = c0 * 0.4 + (c1 + c2 + c3 + c4) * 0.15;
  gl_FragColor = vec4(avg, 1.0);
}
`;

// 金字塔降采样（13-Tap 双线性加权盒式核，平滑无块状锯齿）
const BLOOM_DOWN_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tSrc;
uniform vec2 uTexel;
varying vec2 vUv;

vec3 tap(vec2 off) {
  return texture2D(tSrc, clamp(vUv + off * uTexel, vec2(0.001), vec2(0.999))).rgb;
}

void main() {
  vec3 e = tap(vec2(0.0, 0.0));
  vec3 a = tap(vec2(-2.0,  2.0));
  vec3 b = tap(vec2( 0.0,  2.0));
  vec3 c = tap(vec2( 2.0,  2.0));
  vec3 d = tap(vec2(-2.0,  0.0));
  vec3 f = tap(vec2( 2.0,  0.0));
  vec3 g = tap(vec2(-2.0, -2.0));
  vec3 h = tap(vec2( 0.0, -2.0));
  vec3 i = tap(vec2( 2.0, -2.0));
  vec3 j = tap(vec2(-1.0,  1.0));
  vec3 k = tap(vec2( 1.0,  1.0));
  vec3 l = tap(vec2(-1.0, -1.0));
  vec3 m = tap(vec2( 1.0, -1.0));

  vec3 res = e * 0.125;
  res += (a + c + g + i) * 0.03125;
  res += (b + d + f + h) * 0.0625;
  res += (j + k + l + m) * 0.125;
  gl_FragColor = vec4(res, 1.0);
}
`;

// 金字塔升采样（9-Tap 3×3 Tent 滤波累加至更高分辨率层级）
const BLOOM_UP_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tLow;
uniform sampler2D tHigh;
uniform vec2 uLowTexel;
uniform float uWeight;
varying vec2 vUv;

vec3 tapLow(vec2 off) {
  return texture2D(tLow, clamp(vUv + off * uLowTexel, vec2(0.001), vec2(0.999))).rgb;
}

void main() {
  vec3 tent =
    tapLow(vec2(-1.0,  1.0)) * 0.0625 +
    tapLow(vec2( 0.0,  1.0)) * 0.1250 +
    tapLow(vec2( 1.0,  1.0)) * 0.0625 +
    tapLow(vec2(-1.0,  0.0)) * 0.1250 +
    tapLow(vec2( 0.0,  0.0)) * 0.2500 +
    tapLow(vec2( 1.0,  0.0)) * 0.1250 +
    tapLow(vec2(-1.0, -1.0)) * 0.0625 +
    tapLow(vec2( 0.0, -1.0)) * 0.1250 +
    tapLow(vec2( 1.0, -1.0)) * 0.0625;
  vec3 high = texture2D(tHigh, vUv).rgb;
  gl_FragColor = vec4(high + tent * uWeight, 1.0);
}
`;

// 终合成：移轴景深 + ACES Filmic + 三段暖宣纸/三层星空双晕圆月显示空间合成 + 仅 RGB 加色多级 Bloom + 提饱和/柔暗角/纸纹
const COMPOSITE_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform vec2 uResolution;
uniform vec3 uBgCenterSRGB;
uniform vec3 uBgMidSRGB;
uniform vec3 uBgEdgeSRGB;
uniform float uExposure;
uniform float uBloomStrength;
uniform float uVignetteStrength;
uniform float uGrainStrength;
uniform float uStarAlpha;
uniform float uMoonAlpha;
uniform float uFocalY;
uniform float uFocusHalfBand;
uniform float uTime;
varying vec2 vUv;

vec3 acesFilmic(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

vec3 linearToSRGB(vec3 c) {
  c = max(c, vec3(0.0));
  vec3 lo = c * 12.92;
  vec3 hi = pow(c, vec3(1.0 / 2.4)) * 1.055 - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

/** 3 层不同密度闪烁繁星 */
vec3 evalStarLayer(vec2 uv, float aspect, float gridN, float thresh, float sizeMul, float time) {
  vec2 st = uv * vec2(gridN * aspect, gridN);
  vec2 cell = floor(st);
  vec2 f = fract(st);
  float rnd = hash21(cell);
  if (rnd < thresh) return vec3(0.0);
  vec2 sp = vec2(hash21(cell + 17.3), hash21(cell + 61.9)) * 0.68 + 0.16;
  float d = length(f - sp);
  float rad = mix(0.07, 0.17, fract(rnd * 97.1)) * sizeMul;
  float tw = 0.52 + 0.48 * sin(time * (0.45 + fract(rnd * 41.0) * 1.65) + rnd * 62.8);
  float mask = smoothstep(rad, 0.0, d) * tw * mix(0.35, 1.0, fract(rnd * 23.0));
  vec3 col = mix(vec3(0.875, 0.910, 1.0), vec3(1.0, 0.953, 0.863), fract(rnd * 13.7));
  return col * mask;
}

/** 纯显示空间背景：三段暖亚麻宣纸 ↔ 午夜深海三层星空与宽双晕圆月，绝不被 ToneMapping 压灰 */
vec3 evalDisplayBackdrop(vec2 uv) {
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  // 渐变中心与切片视觉中心 (0.43, 0.54) 对齐
  vec2 centered = uv - vec2(0.43, 0.54);
  centered.x *= aspect * 0.72;
  float rad = clamp(length(centered) / 0.78, 0.0, 1.0);

  vec3 bg = rad < 0.55
    ? mix(uBgCenterSRGB, uBgMidSRGB, smoothstep(0.0, 0.55, rad))
    : mix(uBgMidSRGB, uBgEdgeSRGB, smoothstep(0.55, 1.0, rad));

  if (uStarAlpha > 0.005) {
    vec3 stars = evalStarLayer(uv, aspect, 145.0, 0.968, 0.85, uTime) * 0.58;
    stars += evalStarLayer(uv + 0.17, aspect, 82.0, 0.976, 1.05, uTime) * 0.76;
    stars += evalStarLayer(uv + 0.43, aspect, 42.0, 0.980, 1.25, uTime) * 0.95;
    bg += stars * uStarAlpha;
  }

  if (uMoonAlpha > 0.005) {
    // 位于右侧控制浮卡左侧安全区：象牙暖白月盘 (#f4f1e6) + 柔和月海 + 内外双层宽大气晕（外晕半径 >= 5 倍月盘）
    vec2 moonCenter = vec2(0.70, 0.84);
    vec2 dm = uv - moonCenter;
    dm.x *= aspect;
    float r = length(dm);
    float moonR = 0.025;
    float disc = smoothstep(moonR + 0.0032, moonR - 0.0014, r);
    float maria = sin(dm.x * 135.0 + 1.1) * cos(dm.y * 120.0 - 0.8) * 0.5 + 0.5;
    float mariaB = sin(dm.x * 78.0 - dm.y * 92.0 + 2.4) * 0.5 + 0.5;
    float moonShade = mix(0.87, 1.0, maria * 0.65 + mariaB * 0.35);

    float innerHalo = exp(-r * 13.5) * 0.50;
    float outerHalo = exp(-r * 2.8) * 0.34;
    vec3 discCol = vec3(0.957, 0.925, 0.831) * moonShade * disc * 0.98;
    vec3 innerCol = vec3(0.84, 0.86, 0.94) * innerHalo;
    vec3 outerCol = vec3(0.46, 0.62, 0.90) * outerHalo;
    bg += (discCol + innerCol + outerCol) * uMoonAlpha;
  }

  return clamp(bg, 0.0, 1.0);
}

void main() {
  // 5 采样纵向移轴微距景深：中央岛屿绝对清晰，上下极边缘柔和微虚
  float distFromFocus = max(0.0, abs(vUv.y - uFocalY) - uFocusHalfBand);
  float dofFactor = smoothstep(0.0, 0.24, distFromFocus);
  float blurStep = dofFactor * 0.0022;

  vec4 sceneSample;
  if (blurStep > 0.00008) {
    sceneSample = texture2D(tScene, vUv) * 0.36;
    sceneSample += texture2D(tScene, clamp(vUv + vec2(0.0, blurStep), vec2(0.001), vec2(0.999))) * 0.21;
    sceneSample += texture2D(tScene, clamp(vUv - vec2(0.0, blurStep), vec2(0.001), vec2(0.999))) * 0.21;
    sceneSample += texture2D(tScene, clamp(vUv + vec2(0.0, blurStep * 2.1), vec2(0.001), vec2(0.999))) * 0.11;
    sceneSample += texture2D(tScene, clamp(vUv - vec2(0.0, blurStep * 2.1), vec2(0.001), vec2(0.999))) * 0.11;
  } else {
    sceneSample = texture2D(tScene, vUv);
  }

  vec3 bloomRaw = texture2D(tBloom, vUv).rgb;
  vec3 backdropSRGB = evalDisplayBackdrop(vUv);

  // 严格保护 sceneRT Alpha：先按原 Alpha 合成前景，再将多级金字塔 Bloom 纯加到 RGB 上，背景零灰化
  float a = clamp(sceneSample.a, 0.0, 1.0);
  float wSurf = smoothstep(0.0, 0.05, a);
  vec3 bloomLin = min(bloomRaw * uBloomStrength, vec3(0.75));
  vec3 linSurf = (sceneSample.rgb / max(a, 0.05)) * uExposure;
  vec3 linAdd = sceneSample.rgb * uExposure;
  vec3 surfSRGB = linearToSRGB(acesFilmic(linSurf + bloomLin * 0.85)) * a;
  vec3 addSRGB = linearToSRGB(acesFilmic(linAdd));
  vec3 fgSRGB = mix(addSRGB, surfSRGB, wSurf);

  // 柔和滤色外溢辉光（夜晚灯塔/提灯/萤火虫在深海背景上散发丝滑空气晕，绝不发灰）
  vec3 spillSRGB = linearToSRGB(acesFilmic(bloomLin)) * (1.0 - a) * mix(0.32, 0.85, uMoonAlpha);
  vec3 color = backdropSRGB * (1.0 - a) + fgSRGB;
  color = 1.0 - (1.0 - clamp(color, 0.0, 1.0)) * (1.0 - clamp(spillSRGB, 0.0, 0.92));

  // 前景轻微提饱和 (+6%) 保持博物水彩鲜润通透
  float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = mix(color, mix(vec3(luma), color, 1.06), a);

  // 柔和边缘暗角（向背景四角色柔和收敛）
  vec2 vp = vUv - vec2(0.48, 0.50);
  float vig = smoothstep(0.42, 0.94, length(vp));
  color = mix(color, color * 0.90 + uBgEdgeSRGB * 0.07, vig * uVignetteStrength);

  // 细腻纸纤维感纹理 + 抗色带微抖动
  float fiber = (hash21(floor(gl_FragCoord.xy * 0.75)) - 0.5) * uGrainStrength;
  float dither = (hash21(gl_FragCoord.xy + fract(uTime) * 29.3) - 0.5) * 0.0038;
  color = clamp(color + fiber + dither, 0.0, 1.0);

  gl_FragColor = vec4(color, 1.0);
}
`;

export function createStageAndPost(container) {
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    preserveDrawingBuffer: true,
    alpha: false,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.info.autoReset = false;
  renderer.setClearColor(0x000000, 0);

  container.innerHTML = '';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = null;

  const envRT = createOfflineStudioEnvMap(renderer);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.78;

  const camera = new THREE.OrthographicCamera(
    -FRUSTUM_HALF_H,
    FRUSTUM_HALF_H,
    FRUSTUM_HALF_H,
    -FRUSTUM_HALF_H,
    0.1,
    90,
  );
  camera.zoom = 1.0;

  // 8 盏常驻零重编译光源（全部挂于 scene 根节点，永不增删或改 castShadow）
  const sunLight = new THREE.DirectionalLight('#fff1d6', 2.35);
  sunLight.position.set(-7.5, 11.2, 5.2);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 2.0;
  sunLight.shadow.camera.far = 36.0;
  sunLight.shadow.camera.left = -5.6;
  sunLight.shadow.camera.right = 5.6;
  sunLight.shadow.camera.top = 5.6;
  sunLight.shadow.camera.bottom = -5.6;
  sunLight.shadow.bias = -0.00042;
  sunLight.shadow.normalBias = 0.022;
  scene.add(sunLight);
  scene.add(sunLight.target);

  const hemiLight = new THREE.HemisphereLight('#dfeef5', '#c9a77a', 0.52);
  scene.add(hemiLight);

  const rimLight = new THREE.DirectionalLight('#cfe3ff', 0.36);
  rimLight.position.set(7.2, 5.2, -7.8);
  scene.add(rimLight);

  // 主潮池水下常驻青绿微光点光源（精致收束于主鱼池内，不冲白周边沙滩）
  const poolGlowLight = new THREE.PointLight('#5fe0c8', 0.35, 1.05, 2.0);
  poolGlowLight.position.set(1.88, 2.04, 0.42);
  scene.add(poolGlowLight);

  const lighthouseLight = new THREE.PointLight('#ffcf8a', 0.0001, 4.2, 2.0);
  lighthouseLight.position.set(2.1, 3.65, -1.66);
  scene.add(lighthouseLight);

  const pierLampLight = new THREE.PointLight('#ffb86b', 0.0001, 2.6, 2.0);
  pierLampLight.position.set(-0.35, 2.52, 0.55);
  scene.add(pierLampLight);

  const boatLampLight = new THREE.PointLight('#ffc27a', 0.0001, 1.8, 2.0);
  boatLampLight.position.set(-1.6, 2.35, 1.3);
  scene.add(boatLampLight);

  // 巨蟹深坑腹底暗红戏剧补光（沉睡置 0.0001，唤醒时平滑抬升）
  const crabUnderLight = new THREE.PointLight('#ff5a3a', 0.0001, 2.8, 2.0);
  crabUnderLight.position.set(1.54, 1.65, -1.24);
  scene.add(crabUnderLight);

  // 主场景 MSAA 半浮点缓冲 + 4 级降/升采样金字塔 Bloom 缓冲链
  const isWebGL2 = renderer.capabilities.isWebGL2;
  const maxSamples = isWebGL2 ? Math.min(4, renderer.capabilities.maxSamples || 4) : 0;

  const sceneRT = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
    samples: maxSamples,
  });

  function createBloomRT() {
    return new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    });
  }

  const downRTs = Array.from({ length: BLOOM_LEVELS }, createBloomRT);
  const upRTs = Array.from({ length: BLOOM_LEVELS - 1 }, createBloomRT);

  const postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const triGeo = createFullscreenTriangleGeometry();

  const extractMat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: BLOOM_EXTRACT_FRAG,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tScene: { value: sceneRT.texture },
      uTexel: { value: new THREE.Vector2(1 / 512, 1 / 512) },
      uThreshold: { value: 0.86 },
    },
  });
  const extractScene = new THREE.Scene();
  extractScene.add(new THREE.Mesh(triGeo, extractMat));

  const downMat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: BLOOM_DOWN_FRAG,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tSrc: { value: downRTs[0].texture },
      uTexel: { value: new THREE.Vector2(1 / 256, 1 / 256) },
    },
  });
  const downScene = new THREE.Scene();
  downScene.add(new THREE.Mesh(triGeo, downMat));

  const upMat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: BLOOM_UP_FRAG,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tLow: { value: downRTs[BLOOM_LEVELS - 1].texture },
      tHigh: { value: downRTs[BLOOM_LEVELS - 2].texture },
      uLowTexel: { value: new THREE.Vector2(1 / 128, 1 / 128) },
      uWeight: { value: 0.72 },
    },
  });
  const upScene = new THREE.Scene();
  upScene.add(new THREE.Mesh(triGeo, upMat));

  const compositeMat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: COMPOSITE_FRAG,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tScene: { value: sceneRT.texture },
      tBloom: { value: upRTs[0].texture },
      uResolution: { value: new THREE.Vector2(1280, 720) },
      uBgCenterSRGB: { value: new THREE.Vector3(0.988, 0.973, 0.937) },
      uBgMidSRGB: { value: new THREE.Vector3(0.949, 0.922, 0.867) },
      uBgEdgeSRGB: { value: new THREE.Vector3(0.902, 0.859, 0.776) },
      uExposure: { value: 1.0 },
      uBloomStrength: { value: 0.20 },
      uVignetteStrength: { value: 0.16 },
      uGrainStrength: { value: 0.015 },
      uStarAlpha: { value: 0.0 },
      uMoonAlpha: { value: 0.0 },
      uFocalY: { value: 0.50 },
      uFocusHalfBand: { value: 0.18 },
      uTime: { value: 0.0 },
    },
  });
  const compositeScene = new THREE.Scene();
  compositeScene.add(new THREE.Mesh(triGeo, compositeMat));

  // 正交阻尼轨道 + 动态目标跟拍聚焦 + 破土镜头微震 + 右侧浮卡避让
  const baseTarget = new THREE.Vector3(0, 1.32, 0);
  const orbit = {
    theta: DEFAULT_THETA,
    phi: DEFAULT_PHI,
    targetTheta: DEFAULT_THETA,
    targetPhi: DEFAULT_PHI,
    zoom: 1.0,
    targetZoom: 1.0,
    userZoom: 1.0,
    focusActive: false,
    focusPos: new THREE.Vector3().copy(baseTarget),
    focusTracker: null,
    onAutoClearFocus: null,
    currentTarget: new THREE.Vector3().copy(baseTarget),
    panelExpanded: true,
    panelOffsetFactor: 1.0,
    locked: false,
  };

  let shakeAmp = 0;
  let shakeClock = 0;
  const _shakeOffset = new THREE.Vector3();

  // 聚焦生物呼吸指示环（点击物种弹出博物卡时清晰圈示当前追踪目标）
  const focusRingGeo = new THREE.RingGeometry(0.16, 0.195, 32);
  const focusRingMat = new THREE.MeshBasicMaterial({
    color: '#fff6e0',
    transparent: true,
    opacity: 0.72,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const focusRingMesh = new THREE.Mesh(focusRingGeo, focusRingMat);
  focusRingMesh.visible = false;
  focusRingMesh.renderOrder = 10;
  scene.add(focusRingMesh);
  const _focusWorldPt = new THREE.Vector3();

  let viewW = 1280;
  let viewH = 720;
  let currentDpr = clamp(window.devicePixelRatio || 1, 1.0, 1.5);
  let frameCounter = 0;
  let avgFrameMs = 16.0;
  let dprCheckTimer = 0;
  let lastDprChangeAt = 0;

  function applyRenderSize(w, h, dpr) {
    viewW = Math.max(1, Math.floor(w));
    viewH = Math.max(1, Math.floor(h));
    const dprCap = viewW < 720 ? 2.0 : 1.6;
    currentDpr = clamp(dpr, 1.0, dprCap);

    renderer.setPixelRatio(currentDpr);
    renderer.setSize(viewW, viewH, false);

    const pw = Math.max(2, Math.floor(viewW * currentDpr));
    const ph = Math.max(2, Math.floor(viewH * currentDpr));
    sceneRT.setSize(pw, ph);

    let lw = Math.max(2, Math.floor(pw * 0.5));
    let lh = Math.max(2, Math.floor(ph * 0.5));
    for (let i = 0; i < BLOOM_LEVELS; i += 1) {
      downRTs[i].setSize(lw, lh);
      if (i < BLOOM_LEVELS - 1) upRTs[i].setSize(lw, lh);
      lw = Math.max(2, Math.floor(lw * 0.5));
      lh = Math.max(2, Math.floor(lh * 0.5));
    }

    extractMat.uniforms.uTexel.value.set(1 / pw, 1 / ph);
    compositeMat.uniforms.uResolution.value.set(pw, ph);

    const aspect = viewW / viewH;
    // 竖屏按宽度留出舒适左右留白，避免 412px 手机端裁切方块左右角
    const halfH = aspect < 1.0 ? (FRUSTUM_HALF_H * 1.04) / clamp(aspect * 0.94, 0.45, 1.0) : FRUSTUM_HALF_H;
    camera.left = -halfH * aspect;
    camera.right = halfH * aspect;
    camera.top = halfH;
    camera.bottom = -halfH;
    updateCameraOffset();
    camera.updateProjectionMatrix();
  }

  function updateCameraOffset() {
    if (viewW >= 820 && orbit.panelOffsetFactor > 0.005) {
      const shiftX = (252 * 0.44 + 14) * orbit.panelOffsetFactor;
      camera.setViewOffset(viewW, viewH, shiftX, -viewH * 0.025, viewW, viewH);
    } else if (viewW < 720) {
      const drawerPx = orbit.panelExpanded ? Math.min(viewH * 0.44, 340) : 76;
      camera.setViewOffset(viewW, viewH, 0, drawerPx * 0.65, viewW, viewH);
    } else {
      camera.clearViewOffset();
    }
  }

  function syncCameraPose(dt = 0.016, elapsedSec = 0) {
    // 动态跟踪游动生物/海盗船/唤醒巨蟹，目标隐藏时自动失焦
    if (orbit.focusActive && orbit.focusTracker) {
      if (typeof orbit.focusTracker.isAlive === 'function' && !orbit.focusTracker.isAlive()) {
        clearFocus();
        orbit.onAutoClearFocus?.();
      } else if (typeof orbit.focusTracker.getWorldPos === 'function') {
        const pt = orbit.focusTracker.getWorldPos();
        if (pt) {
          _focusWorldPt.copy(pt);
          orbit.focusPos.copy(baseTarget).lerp(pt, 0.78);
        }
      }
    }

    const damp = 1 - Math.exp(-dt * 10.0);
    orbit.theta = lerp(orbit.theta, orbit.targetTheta, damp);
    orbit.phi = lerp(orbit.phi, orbit.targetPhi, damp);
    orbit.zoom = lerp(orbit.zoom, orbit.targetZoom, damp);

    const desiredTarget = orbit.focusActive ? orbit.focusPos : baseTarget;
    orbit.currentTarget.lerp(desiredTarget, 1 - Math.exp(-dt * 6.8));

    const targetPanelFactor = orbit.panelExpanded ? 1 : 0;
    const prevPanelFactor = orbit.panelOffsetFactor;
    orbit.panelOffsetFactor = lerp(orbit.panelOffsetFactor, targetPanelFactor, 1 - Math.exp(-dt * 7.5));
    if (Math.abs(orbit.panelOffsetFactor - prevPanelFactor) > 0.001) {
      updateCameraOffset();
    }

    // 阻尼高频破土镜头微震
    _shakeOffset.set(0, 0, 0);
    if (shakeAmp > 0.0005) {
      shakeClock += dt * 42.0;
      _shakeOffset.set(
        Math.sin(shakeClock * 1.17) * shakeAmp,
        Math.cos(shakeClock * 1.53) * shakeAmp * 0.85,
        Math.sin(shakeClock * 0.89 + 1.4) * shakeAmp,
      );
      shakeAmp *= Math.exp(-dt * 3.4);
    } else {
      shakeAmp = 0;
    }

    const sinPhi = Math.sin(orbit.phi);
    camera.position.set(
      orbit.currentTarget.x + CAMERA_DIST * sinPhi * Math.sin(orbit.theta) + _shakeOffset.x,
      orbit.currentTarget.y + CAMERA_DIST * Math.cos(orbit.phi) + _shakeOffset.y,
      orbit.currentTarget.z + CAMERA_DIST * sinPhi * Math.cos(orbit.theta) + _shakeOffset.z,
    );
    camera.lookAt(
      orbit.currentTarget.x + _shakeOffset.x * 0.4,
      orbit.currentTarget.y + _shakeOffset.y * 0.4,
      orbit.currentTarget.z + _shakeOffset.z * 0.4,
    );
    camera.zoom = orbit.zoom;
    camera.updateProjectionMatrix();

    // 暖白呼吸圆环实时指示当前聚焦生物位置（仅小中体生物显示，巨蟹本体足够醒目无需圈示）
    const showRing = orbit.focusActive && (!orbit.focusTracker || orbit.focusTracker.id !== 'giant_crab');
    focusRingMesh.visible = showRing;
    if (showRing) {
      const pulse = 1.0 + Math.sin((elapsedSec * Math.PI * 2) / 1.6) * 0.14;
      focusRingMesh.position.copy(_focusWorldPt);
      focusRingMesh.quaternion.copy(camera.quaternion);
      focusRingMesh.scale.setScalar(pulse * (orbit.focusTracker?.id === 'boat' ? 1.85 : 1.0));
      focusRingMat.opacity = 0.56 + 0.22 * Math.sin((elapsedSec * Math.PI * 2) / 1.6);
    }

    const zoomNorm = clamp((orbit.zoom - 0.85) / 1.8, 0, 1);
    compositeMat.uniforms.uFocusHalfBand.value = lerp(0.185, 0.125, zoomNorm);
  }

  function resize() {
    const rect = container.getBoundingClientRect();
    applyRenderSize(rect.width || window.innerWidth, rect.height || window.innerHeight, currentDpr);
  }

  function orbitBy(dxPx, dyPx) {
    if (orbit.locked) return;
    orbit.targetTheta -= dxPx * 0.0068;
    orbit.targetPhi = clamp(orbit.targetPhi - dyPx * 0.0058, 0.34, 1.26);
  }

  function zoomByFactor(factor) {
    orbit.userZoom = clamp(orbit.userZoom * factor, 0.70, 3.15);
    orbit.targetZoom = orbit.focusActive ? Math.max(orbit.userZoom, 1.85) : orbit.userZoom;
  }

  function focusOnWorldPoint(point, zoomLevel = 1.95) {
    orbit.focusActive = true;
    orbit.focusTracker = null;
    _focusWorldPt.copy(point);
    orbit.focusPos.copy(baseTarget).lerp(point, 0.76);
    orbit.targetZoom = clamp(Math.max(orbit.userZoom, zoomLevel), 1.45, 2.85);
  }

  /** 动态拉近特写追踪任意移动物种、海盗船或唤醒巨蟹 */
  function focusOnTarget(tracker) {
    if (!tracker) return;
    orbit.focusActive = true;
    orbit.focusTracker = tracker;
    const pt = tracker.getWorldPos?.();
    if (pt) {
      _focusWorldPt.copy(pt);
      orbit.focusPos.copy(baseTarget).lerp(pt, 0.78);
    }
    orbit.targetZoom = clamp(Math.max(orbit.userZoom, tracker.zoom || 2.15), 1.45, 2.85);
  }

  function clearFocus() {
    orbit.focusActive = false;
    orbit.focusTracker = null;
    orbit.targetZoom = orbit.userZoom;
  }

  function addCameraShake(amplitude = 0.06) {
    shakeAmp = clamp(Math.max(shakeAmp, amplitude), 0, 0.16);
  }

  function resetCamera() {
    orbit.targetTheta = DEFAULT_THETA;
    orbit.targetPhi = DEFAULT_PHI;
    orbit.userZoom = 1.0;
    orbit.targetZoom = 1.0;
    orbit.focusActive = false;
    orbit.focusTracker = null;
  }

  function setPanelExpanded(expanded) {
    orbit.panelExpanded = Boolean(expanded);
  }

  function setOrbitLocked(locked) {
    orbit.locked = Boolean(locked);
  }

  function syncLighting(snap, elapsedSec) {
    sunLight.color.copy(snap.sunColor);
    sunLight.intensity = snap.sunIntensity;
    sunLight.position.copy(snap.sunDir).multiplyScalar(15.5);

    hemiLight.color.copy(snap.hemiSky);
    hemiLight.groundColor.copy(snap.hemiGround);
    hemiLight.intensity = snap.hemiIntensity;

    rimLight.color.copy(snap.rimColor);
    rimLight.intensity = snap.rimIntensity;

    // 5 盏常驻点光源平滑调强度，零着色器重编译（灯塔与提灯白天彻底归零杜绝日间泛光）
    const n = snap.nightFactor;
    const lampNight = clamp((n - 0.18) / 0.52, 0, 1);
    const boatOn = snap.speciesVisible?.boat ?? true;
    poolGlowLight.intensity = lerp(0.28, 0.68, n) * (1 - snap.turbidity * 0.78);
    lighthouseLight.intensity = lampNight > 0.001 ? 2.4 * lampNight : 0.0001;
    pierLampLight.intensity = lampNight > 0.001 ? 1.6 * lampNight : 0.0001;
    boatLampLight.intensity = lampNight > 0.001 && boatOn ? 0.95 * lampNight : 0.0001;

    scene.environmentIntensity = snap.envIntensity;

    extractMat.uniforms.uThreshold.value = snap.bloomThreshold;
    compositeMat.uniforms.uBgCenterSRGB.value.copy(snap.bgCenterSRGB);
    compositeMat.uniforms.uBgMidSRGB.value.copy(snap.bgMidSRGB);
    compositeMat.uniforms.uBgEdgeSRGB.value.copy(snap.bgEdgeSRGB);
    compositeMat.uniforms.uExposure.value = snap.exposure;
    compositeMat.uniforms.uBloomStrength.value = snap.bloomStrength;
    compositeMat.uniforms.uVignetteStrength.value = snap.vignetteStrength;
    compositeMat.uniforms.uGrainStrength.value = snap.grainStrength;
    compositeMat.uniforms.uStarAlpha.value = snap.starAlpha;
    compositeMat.uniforms.uMoonAlpha.value = snap.moonAlpha;
    compositeMat.uniforms.uTime.value = elapsedSec;
  }

  /** 执行 4 级降采样 + 3 级 Tent 升采样金字塔柔和 Bloom */
  function runBloomPyramid() {
    // Level 0：从主场景提取亮部到 1/2 分辨率
    renderer.setRenderTarget(downRTs[0]);
    renderer.render(extractScene, postCamera);

    // Level 1..3：13-Tap 递减降采样至 1/4 → 1/8 → 1/16
    for (let i = 1; i < BLOOM_LEVELS; i += 1) {
      const src = downRTs[i - 1];
      downMat.uniforms.tSrc.value = src.texture;
      downMat.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
      renderer.setRenderTarget(downRTs[i]);
      renderer.render(downScene, postCamera);
    }

    // 渐进升采样：1/16 → 1/8 → 1/4 → 1/2（权重 0.65 / 0.78 / 0.88）
    const upWeights = [0.88, 0.76, 0.64];
    for (let i = BLOOM_LEVELS - 2; i >= 0; i -= 1) {
      const lowRT = i === BLOOM_LEVELS - 2 ? downRTs[BLOOM_LEVELS - 1] : upRTs[i + 1];
      const highRT = downRTs[i];
      upMat.uniforms.tLow.value = lowRT.texture;
      upMat.uniforms.tHigh.value = highRT.texture;
      upMat.uniforms.uLowTexel.value.set(1 / lowRT.width, 1 / lowRT.height);
      upMat.uniforms.uWeight.value = upWeights[i];
      renderer.setRenderTarget(upRTs[i]);
      renderer.render(upScene, postCamera);
    }
  }

  /** 启动全管线 PSO 预热：首帧前一次性编译主场景、隐藏巨蟹与碎片及 4 级金字塔后期 */
  function warmupPipeline(hiddenObjects = []) {
    const saved = hiddenObjects.map((o) => ({
      obj: o,
      visible: o.visible,
      frustumCulled: o.frustumCulled,
    }));
    for (let i = 0; i < saved.length; i += 1) {
      saved[i].obj.visible = true;
      saved[i].obj.frustumCulled = false;
    }
    renderer.shadowMap.needsUpdate = true;
    renderer.compile(scene, camera);
    renderer.setRenderTarget(sceneRT);
    renderer.clear(true, true, false);
    renderer.render(scene, camera);
    runBloomPyramid();
    renderer.setRenderTarget(null);
    renderer.compile(compositeScene, postCamera);
    for (let i = 0; i < saved.length; i += 1) {
      saved[i].obj.visible = saved[i].visible;
      saved[i].obj.frustumCulled = saved[i].frustumCulled;
    }
    renderer.info.reset();
  }

  function renderFrame(dt, snap, elapsedSec, highMotion = false) {
    renderer.info.reset();
    syncCameraPose(dt, elapsedSec);
    syncLighting(snap, elapsedSec);

    frameCounter += 1;
    const shadowInterval = highMotion ? 2 : 3;
    if (frameCounter <= 2 || frameCounter % shadowInterval === 0) {
      renderer.shadowMap.needsUpdate = true;
    }

    renderer.setRenderTarget(sceneRT);
    renderer.clear(true, true, false);
    renderer.render(scene, camera);

    runBloomPyramid();

    renderer.setRenderTarget(null);
    renderer.render(compositeScene, postCamera);

    // 迟滞自适应 DPR 调控（1.0–1.6），兼顾高分屏锐度与 60+ FPS 流畅度
    const frameMs = dt * 1000;
    avgFrameMs = avgFrameMs * 0.92 + frameMs * 0.08;
    dprCheckTimer += dt;
    if (dprCheckTimer >= 1.6) {
      dprCheckTimer = 0;
      const now = performance.now();
      const maxDevDpr = Math.min(window.devicePixelRatio || 1, 1.6);
      if (avgFrameMs > 19.2 && currentDpr > 1.02) {
        lastDprChangeAt = now;
        applyRenderSize(viewW, viewH, Math.max(1.0, currentDpr - 0.15));
      } else if (
        avgFrameMs < 11.5 &&
        currentDpr < maxDevDpr - 0.05 &&
        now - lastDprChangeAt > 4000
      ) {
        lastDprChangeAt = now;
        applyRenderSize(viewW, viewH, Math.min(maxDevDpr, currentDpr + 0.1));
      }
    }
  }

  function dispose() {
    sunLight.dispose();
    sceneRT.dispose();
    for (let i = 0; i < downRTs.length; i += 1) downRTs[i].dispose();
    for (let i = 0; i < upRTs.length; i += 1) upRTs[i].dispose();
    envRT.dispose();
    focusRingGeo.dispose();
    focusRingMat.dispose();
    triGeo.dispose();
    extractMat.dispose();
    downMat.dispose();
    upMat.dispose();
    compositeMat.dispose();
    renderer.dispose();
  }

  resize();
  syncCameraPose(1.0);

  return {
    renderer,
    scene,
    camera,
    orbit,
    getCurrentDpr: () => currentDpr,
    lights: {
      sunLight,
      hemiLight,
      rimLight,
      poolGlowLight,
      lighthouseLight,
      pierLampLight,
      boatLampLight,
      crabUnderLight,
    },
    resize,
    orbitBy,
    zoomByFactor,
    focusOnWorldPoint,
    focusOnTarget,
    clearFocus,
    addCameraShake,
    resetCamera,
    setPanelExpanded,
    setOrbitLocked,
    warmupPipeline,
    renderFrame,
    dispose,
  };
}
