// L1 舞台相机与 3-Pass 后期层：正交阻尼聚焦轨道相机、离线 PMREM 灯箱、6 常驻零重编译光源、隔帧阴影、自适应 DPR 与显示空间防灰后期合成

import * as THREE from 'three';
import { clamp, lerp } from './mathNoise.js';

const FRUSTUM_HALF_H = 4.35;
const DEFAULT_THETA = Math.PI / 4; // 45° 经典等距方位角
const DEFAULT_PHI = Math.PI / 3; // 30° 俯角（极角 60°）
const CAMERA_DIST = 22.0;

/** 构造离线程序化暖白棚拍发光盒环境反射贴图（零外网 HDR） */
function createOfflineStudioEnvMap(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#cfc8bc');

  // 顶部 3×3 柔光主灯阵（克制棚拍反射强度，保留立体明暗对比不洗白沙滩）
  const topMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.22, 1.18, 1.12) });
  const topGeo = new THREE.PlaneGeometry(3.0, 3.0);
  for (let gx = -1; gx <= 1; gx += 1) {
    for (let gz = -1; gz <= 1; gz += 1) {
      const m = new THREE.Mesh(topGeo, topMat);
      m.position.set(gx * 3.8, 9.0, gz * 3.8);
      m.rotation.x = Math.PI / 2;
      envScene.add(m);
    }
  }

  // 左侧暖调竖灯条 + 右侧冷调补光灯条 + 暖纸地面反光
  const leftMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.05, 0.98, 0.88) });
  const rightMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.84, 0.92, 1.04) });
  const floorMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.55, 0.5, 0.42) });
  const stripGeo = new THREE.PlaneGeometry(3.5, 9.0);
  const floorGeo = new THREE.PlaneGeometry(24, 24);

  const leftStrip = new THREE.Mesh(stripGeo, leftMat);
  leftStrip.position.set(-10.5, 1.8, 2.5);
  leftStrip.rotation.y = Math.PI / 2;
  envScene.add(leftStrip);

  const rightStrip = new THREE.Mesh(stripGeo, rightMat);
  rightStrip.position.set(10.5, 2.2, -2.5);
  rightStrip.rotation.y = -Math.PI / 2;
  envScene.add(rightStrip);

  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.position.set(0, -8.5, 0);
  floor.rotation.x = -Math.PI / 2;
  envScene.add(floor);

  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  topGeo.dispose();
  stripGeo.dispose();
  floorGeo.dispose();
  topMat.dispose();
  leftMat.dispose();
  rightMat.dispose();
  floorMat.dispose();

  return rt;
}

/** 构造覆盖全屏的单三角形几何（零多余顶点，供 3-Pass 后期使用） */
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

// Pass 1：软膝亮度提取 + 5-Tap 水平高斯模糊
const BLOOM_EXTRACT_H_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tScene;
uniform vec2 uTexel;
uniform float uThreshold;
varying vec2 vUv;

vec3 extractBright(vec2 uv) {
  vec4 s = texture2D(tScene, clamp(uv, vec2(0.001), vec2(0.999)));
  vec3 c = max(s.rgb, vec3(0.0));
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float knee = 0.30;
  float soft = lum - uThreshold + knee;
  soft = clamp(soft, 0.0, 2.0 * knee);
  soft = (soft * soft) / max(4.0 * knee, 1e-4);
  float contrib = max(soft, lum - uThreshold) / max(lum, 1e-4);
  return c * clamp(contrib, 0.0, 1.8);
}

void main() {
  vec3 sum = extractBright(vUv) * 0.2941176;
  sum += extractBright(vUv + vec2(uTexel.x * 1.4, 0.0)) * 0.2352941;
  sum += extractBright(vUv - vec2(uTexel.x * 1.4, 0.0)) * 0.2352941;
  sum += extractBright(vUv + vec2(uTexel.x * 3.2, 0.0)) * 0.1176471;
  sum += extractBright(vUv - vec2(uTexel.x * 3.2, 0.0)) * 0.1176471;
  gl_FragColor = vec4(sum, 1.0);
}
`;

// Pass 2：5-Tap 垂直高斯模糊
const BLOOM_BLUR_V_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tBloom;
uniform vec2 uTexel;
varying vec2 vUv;

void main() {
  vec3 sum = texture2D(tBloom, vUv).rgb * 0.2941176;
  sum += texture2D(tBloom, clamp(vUv + vec2(0.0, uTexel.y * 1.4), vec2(0.001), vec2(0.999))).rgb * 0.2352941;
  sum += texture2D(tBloom, clamp(vUv - vec2(0.0, uTexel.y * 1.4), vec2(0.001), vec2(0.999))).rgb * 0.2352941;
  sum += texture2D(tBloom, clamp(vUv + vec2(0.0, uTexel.y * 3.2), vec2(0.001), vec2(0.999))).rgb * 0.1176471;
  sum += texture2D(tBloom, clamp(vUv - vec2(0.0, uTexel.y * 3.2), vec2(0.001), vec2(0.999))).rgb * 0.1176471;
  gl_FragColor = vec4(sum, 1.0);
}
`;

// Pass 3：5 采样移轴景深 + ACES Filmic + 显示空间防灰宣纸/星空圆月背景合成 + 柔暗角 + 静纸纤维纹
const COMPOSITE_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform vec2 uResolution;
uniform vec3 uBgCenterSRGB;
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

// 纯显示空间背景：保证暖宣纸 #f2ede3 不被 ToneMapping 压灰，夜间叠加微闪烁星空与多层晕圈圆月
vec3 evalDisplayBackdrop(vec2 uv) {
  vec2 centered = uv - vec2(0.5, 0.52);
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  centered.x *= aspect * 0.72;
  float rad = clamp(length(centered) / 0.72, 0.0, 1.0);
  float grad = smoothstep(0.0, 1.0, rad);
  vec3 bg = mix(uBgCenterSRGB, uBgEdgeSRGB, grad);

  if (uStarAlpha > 0.005) {
    // 细腻稀疏星空（不喧宾夺主）
    vec2 cell = floor(uv * vec2(96.0 * aspect, 96.0));
    vec2 f = fract(uv * vec2(96.0 * aspect, 96.0));
    float rnd = hash21(cell);
    if (rnd > 0.968) {
      vec2 starPos = vec2(hash21(cell + 19.1), hash21(cell + 73.7)) * 0.7 + 0.15;
      float d = length(f - starPos);
      float size = mix(0.08, 0.18, fract(rnd * 91.3));
      float twinkle = 0.55 + 0.45 * sin(uTime * (0.9 + fract(rnd * 37.0) * 1.8) + rnd * 62.8);
      float dotMask = smoothstep(size, 0.0, d) * twinkle * uStarAlpha * mix(0.28, 0.82, fract(rnd * 17.0));
      bg += vec3(0.87, 0.91, 1.0) * dotMask;
    }
  }

  if (uMoonAlpha > 0.005) {
    // 右上天幕（避开右侧面板）暖象牙白圆月（叠月海低频暗斑）与 2.5 倍柔和大气晕圈
    vec2 moonCenter = vec2(0.68, 0.86);
    vec2 dm = uv - moonCenter;
    dm.x *= aspect;
    float r = length(dm);
    float moonR = 0.020;
    float disc = smoothstep(moonR + 0.0025, moonR - 0.001, r);
    // 淡淡月海斑纹，告别死白平片
    float maria = sin(dm.x * 165.0 + 1.2) * cos(dm.y * 145.0 - 0.6) * 0.5 + 0.5;
    float moonShade = mix(0.90, 1.0, maria);
    float halo1 = exp(-r * r / (moonR * moonR * 12.0)) * 0.16;
    float halo2 = exp(-r * r / (moonR * moonR * 36.0)) * 0.085;
    float halo3 = exp(-r * r / (moonR * moonR * 90.0)) * 0.038;
    bg += vec3(0.945, 0.914, 0.824) * moonShade * disc * uMoonAlpha * 0.78;
    bg += vec3(0.76, 0.84, 0.96) * (halo1 + halo2 + halo3) * uMoonAlpha;
  }

  return clamp(bg, 0.0, 1.0);
}

void main() {
  // 5 采样纵向移轴微距景深：中央岛屿绝对清晰，上下极边缘轻微柔焦（上限 0.0022 * H）
  float distFromFocus = max(0.0, abs(vUv.y - uFocalY) - uFocusHalfBand);
  float dofFactor = smoothstep(0.0, 0.24, distFromFocus);
  float blurStep = dofFactor * 0.0021;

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

  // C1 连续反预乘 + 在线性 HDR 空间叠加克制 Bloom 后再执行 ACES Filmic（绝不把亮沙炸白，也不把暖宣纸压灰）
  float a = clamp(sceneSample.a, 0.0, 1.0);
  float wSurf = smoothstep(0.0, 0.05, a);
  vec3 bloomLin = min(bloomRaw * uBloomStrength, vec3(0.55));
  vec3 linSurf = (sceneSample.rgb / max(a, 0.05)) * uExposure;
  vec3 linAdd = sceneSample.rgb * uExposure;
  vec3 surfSRGB = linearToSRGB(acesFilmic(linSurf + bloomLin)) * a;
  vec3 addSRGB = linearToSRGB(acesFilmic(linAdd + bloomLin));
  vec3 fgSRGB = mix(addSRGB, surfSRGB, wSurf);

  // 高光外溢柔晕（仅当高光越过轮廓进入背景区时微弱晕染，零灰化）
  vec3 spillHalo = linearToSRGB(acesFilmic(bloomLin)) * (1.0 - a) * 0.32;
  vec3 color = backdropSRGB * (1.0 - a) + fgSRGB + spillHalo;

  // 柔和边缘暗角（向背景四角色收敛，绝不往纯黑压死）
  vec2 vp = vUv - vec2(0.5);
  float vig = smoothstep(0.38, 0.92, length(vp));
  color = mix(color, color * 0.88 + uBgEdgeSRGB * 0.08, vig * uVignetteStrength);

  // 极细腻静态纸纤维纹理（非电视雪花）+ 微量抗色带抖动
  float fiber = (hash21(floor(gl_FragCoord.xy * 0.75)) - 0.5) * uGrainStrength;
  float dither = (hash21(gl_FragCoord.xy + fract(uTime) * 31.7) - 0.5) * 0.004;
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
  // 关闭每次 render 自动清零，以便在帧首手动重置并真实统计主场景 + 阴影 + 3-Pass 后期的全部 DrawCall
  renderer.info.autoReset = false;
  renderer.setClearColor(0x000000, 0);

  container.innerHTML = '';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = null;

  const envRT = createOfflineStudioEnvMap(renderer);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 1.0;

  // 正交微距相机（消除透视畸变，呈建筑微缩标本构图）
  const camera = new THREE.OrthographicCamera(
    -FRUSTUM_HALF_H,
    FRUSTUM_HALF_H,
    FRUSTUM_HALF_H,
    -FRUSTUM_HALF_H,
    0.1,
    80,
  );
  camera.zoom = 1.0;

  // 6 盏常驻零重编译光源（全程仅改 intensity / color / position，绝不增删灯或切换 castShadow）
  const sunLight = new THREE.DirectionalLight('#fff3e0', 2.55);
  sunLight.position.set(-6.5, 9.2, 4.2);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 2.0;
  sunLight.shadow.camera.far = 32.0;
  sunLight.shadow.camera.left = -5.2;
  sunLight.shadow.camera.right = 5.2;
  sunLight.shadow.camera.top = 5.2;
  sunLight.shadow.camera.bottom = -5.2;
  sunLight.shadow.bias = -0.00045;
  sunLight.shadow.normalBias = 0.025;
  scene.add(sunLight);
  scene.add(sunLight.target);

  const hemiLight = new THREE.HemisphereLight('#eef3f2', '#bba88a', 0.58);
  scene.add(hemiLight);

  const rimLight = new THREE.DirectionalLight('#cfe3ff', 0.58);
  rimLight.position.set(6.5, 4.5, -7.2);
  scene.add(rimLight);

  const lighthouseLight = new THREE.PointLight('#ffd59a', 0.0001, 3.8, 2.0);
  lighthouseLight.position.set(2.1, 2.95, -1.75);
  scene.add(lighthouseLight);

  const pierLampLight = new THREE.PointLight('#ffc98a', 0.0001, 2.5, 2.0);
  pierLampLight.position.set(-0.35, 1.68, 0.55);
  scene.add(pierLampLight);

  const boatLampLight = new THREE.PointLight('#ffb870', 0.0001, 1.5, 2.0);
  boatLampLight.position.set(-1.6, 1.45, 1.3);
  scene.add(boatLampLight);

  // 3-Pass 离屏后期渲染目标与材质
  const isWebGL2 = renderer.capabilities.isWebGL2;
  const maxSamples = isWebGL2 ? Math.min(4, renderer.capabilities.maxSamples || 4) : 0;

  let sceneRT = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
    samples: maxSamples,
  });

  let bloomRT_A = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
  });

  let bloomRT_B = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
  });

  const postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const triGeo = createFullscreenTriangleGeometry();

  const bloomExtractMat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: BLOOM_EXTRACT_H_FRAG,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tScene: { value: sceneRT.texture },
      uTexel: { value: new THREE.Vector2(1 / 512, 1 / 512) },
      uThreshold: { value: 0.86 },
    },
  });
  const bloomExtractScene = new THREE.Scene();
  bloomExtractScene.add(new THREE.Mesh(triGeo, bloomExtractMat));

  const bloomBlurVMat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: BLOOM_BLUR_V_FRAG,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tBloom: { value: bloomRT_A.texture },
      uTexel: { value: new THREE.Vector2(1 / 512, 1 / 512) },
    },
  });
  const bloomBlurVScene = new THREE.Scene();
  bloomBlurVScene.add(new THREE.Mesh(triGeo, bloomBlurVMat));

  const compositeMat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: COMPOSITE_FRAG,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tScene: { value: sceneRT.texture },
      tBloom: { value: bloomRT_B.texture },
      uResolution: { value: new THREE.Vector2(1280, 720) },
      uBgCenterSRGB: { value: new THREE.Vector3(0.949, 0.929, 0.89) },
      uBgEdgeSRGB: { value: new THREE.Vector3(0.855, 0.824, 0.765) },
      uExposure: { value: 1.0 },
      uBloomStrength: { value: 0.28 },
      uVignetteStrength: { value: 0.17 },
      uGrainStrength: { value: 0.017 },
      uStarAlpha: { value: 0.0 },
      uMoonAlpha: { value: 0.0 },
      uFocalY: { value: 0.5 },
      uFocusHalfBand: { value: 0.18 },
      uTime: { value: 0.0 },
    },
  });
  const compositeScene = new THREE.Scene();
  compositeScene.add(new THREE.Mesh(triGeo, compositeMat));

  // 正交阻尼轨道 + 物种聚焦 + 右侧面板平滑避让状态
  const baseTarget = new THREE.Vector3(0, 0.78, 0);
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
    currentTarget: new THREE.Vector3().copy(baseTarget),
    panelExpanded: true,
    panelOffsetFactor: 1.0,
    locked: false,
  };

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

    const bw = Math.max(2, Math.floor(pw * 0.5));
    const bh = Math.max(2, Math.floor(ph * 0.5));
    bloomRT_A.setSize(bw, bh);
    bloomRT_B.setSize(bw, bh);

    bloomExtractMat.uniforms.uTexel.value.set(1 / bw, 1 / bh);
    bloomBlurVMat.uniforms.uTexel.value.set(1 / bw, 1 / bh);
    compositeMat.uniforms.uResolution.value.set(pw, ph);

    const aspect = viewW / viewH;
    // 竖屏/窄屏按水平可视宽自适应拉高正交半高，保证整块果冻岛左右保留充足呼吸留白
    const halfH = aspect < 1.0 ? FRUSTUM_HALF_H / clamp(aspect * 0.88, 0.42, 1.0) : FRUSTUM_HALF_H;
    camera.left = -halfH * aspect;
    camera.right = halfH * aspect;
    camera.top = halfH;
    camera.bottom = -halfH;
    updateCameraOffset();
    camera.updateProjectionMatrix();
  }

  function updateCameraOffset() {
    // 宽屏展开右侧 248px 面板时左移避让；窄屏（< 720px）底部抽屉避让使主体稳落上方可视中心
    if (viewW >= 820 && orbit.panelOffsetFactor > 0.005) {
      const shiftX = (248 * 0.42 + 12) * orbit.panelOffsetFactor;
      camera.setViewOffset(viewW, viewH, shiftX, -viewH * 0.01, viewW, viewH);
    } else if (viewW < 720) {
      const drawerPx = orbit.panelExpanded ? Math.min(viewH * 0.44, 340) : 64;
      camera.setViewOffset(viewW, viewH, 0, drawerPx * 0.44, viewW, viewH);
    } else {
      camera.clearViewOffset();
    }
  }

  function syncCameraPose(dt = 0.016) {
    const damp = 1 - Math.exp(-dt * 10.5);
    orbit.theta = lerp(orbit.theta, orbit.targetTheta, damp);
    orbit.phi = lerp(orbit.phi, orbit.targetPhi, damp);
    orbit.zoom = lerp(orbit.zoom, orbit.targetZoom, damp);

    const desiredTarget = orbit.focusActive ? orbit.focusPos : baseTarget;
    orbit.currentTarget.lerp(desiredTarget, 1 - Math.exp(-dt * 7.2));

    const targetPanelFactor = orbit.panelExpanded ? 1 : 0;
    const prevPanelFactor = orbit.panelOffsetFactor;
    orbit.panelOffsetFactor = lerp(orbit.panelOffsetFactor, targetPanelFactor, 1 - Math.exp(-dt * 7.5));
    if (Math.abs(orbit.panelOffsetFactor - prevPanelFactor) > 0.001) {
      updateCameraOffset();
    }

    const sinPhi = Math.sin(orbit.phi);
    camera.position.set(
      orbit.currentTarget.x + CAMERA_DIST * sinPhi * Math.sin(orbit.theta),
      orbit.currentTarget.y + CAMERA_DIST * Math.cos(orbit.phi),
      orbit.currentTarget.z + CAMERA_DIST * sinPhi * Math.cos(orbit.theta),
    );
    camera.lookAt(orbit.currentTarget);
    camera.zoom = orbit.zoom;
    camera.updateProjectionMatrix();

    // 缩放越近，移轴景深焦带越精致微收
    const zoomNorm = clamp((orbit.zoom - 0.85) / 1.4, 0, 1);
    compositeMat.uniforms.uFocusHalfBand.value = lerp(0.19, 0.125, zoomNorm);
  }

  function resize() {
    const rect = container.getBoundingClientRect();
    applyRenderSize(rect.width || window.innerWidth, rect.height || window.innerHeight, currentDpr);
  }

  function orbitBy(dxPx, dyPx) {
    if (orbit.locked) return;
    orbit.targetTheta -= dxPx * 0.0068;
    orbit.targetPhi = clamp(orbit.targetPhi - dyPx * 0.0058, 0.66, 1.24);
  }

  function zoomByFactor(factor) {
    orbit.userZoom = clamp(orbit.userZoom * factor, 0.65, 2.55);
    orbit.targetZoom = orbit.focusActive ? Math.max(orbit.userZoom, 1.38) : orbit.userZoom;
  }

  function focusOnWorldPoint(point) {
    orbit.focusActive = true;
    orbit.focusPos.copy(baseTarget).lerp(point, 0.54);
    orbit.targetZoom = Math.max(orbit.userZoom, 1.42);
  }

  function clearFocus() {
    orbit.focusActive = false;
    orbit.targetZoom = orbit.userZoom;
  }

  function resetCamera() {
    orbit.targetTheta = DEFAULT_THETA;
    orbit.targetPhi = DEFAULT_PHI;
    orbit.userZoom = 1.0;
    orbit.targetZoom = 1.0;
    orbit.focusActive = false;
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
    sunLight.position.copy(snap.sunDir).multiplyScalar(14.5);

    hemiLight.color.copy(snap.hemiSky);
    hemiLight.groundColor.copy(snap.hemiGround);
    hemiLight.intensity = snap.hemiIntensity;

    rimLight.color.copy(snap.rimColor);
    rimLight.intensity = snap.rimIntensity;

    // 夜间建筑与船灯平滑点亮（隐藏海盗船时同步熄灭船尾灯，避免海面残留幽灵光源）
    const n = snap.nightFactor;
    const boatOn = snap.speciesVisible?.boat ?? true;
    lighthouseLight.intensity = n > 0.001 ? 2.1 * n : 0.0001;
    pierLampLight.intensity = n > 0.001 ? 1.65 * n : 0.0001;
    boatLampLight.intensity = n > 0.001 && boatOn ? 0.85 * n : 0.0001;

    scene.environmentIntensity = snap.envIntensity;

    bloomExtractMat.uniforms.uThreshold.value = snap.bloomThreshold;
    compositeMat.uniforms.uBgCenterSRGB.value.copy(snap.bgCenterSRGB);
    compositeMat.uniforms.uBgEdgeSRGB.value.copy(snap.bgEdgeSRGB);
    compositeMat.uniforms.uExposure.value = snap.exposure;
    compositeMat.uniforms.uBloomStrength.value = snap.bloomStrength;
    compositeMat.uniforms.uVignetteStrength.value = snap.vignetteStrength;
    compositeMat.uniforms.uGrainStrength.value = snap.grainStrength;
    compositeMat.uniforms.uStarAlpha.value = snap.starAlpha;
    compositeMat.uniforms.uMoonAlpha.value = snap.moonAlpha;
    compositeMat.uniforms.uTime.value = elapsedSec;
  }

  /** 启动全管线 PSO 预热：首帧前完成主场景、隐藏巨蟹、阴影与 3-Pass 后期着色器预编译 */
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
    renderer.setRenderTarget(bloomRT_A);
    renderer.render(bloomExtractScene, postCamera);
    renderer.setRenderTarget(bloomRT_B);
    renderer.render(bloomBlurVScene, postCamera);
    renderer.setRenderTarget(null);
    renderer.compile(compositeScene, postCamera);
    for (let i = 0; i < saved.length; i += 1) {
      saved[i].obj.visible = saved[i].visible;
      saved[i].obj.frustumCulled = saved[i].frustumCulled;
    }
    renderer.info.reset();
  }

  /** 执行隔帧阴影 + 3-Pass 离屏后期合成，并做迟滞自适应 DPR 调控 */
  function renderFrame(dt, snap, elapsedSec, highMotion = false) {
    renderer.info.reset();
    syncCameraPose(dt);
    syncLighting(snap, elapsedSec);

    frameCounter += 1;
    // 隔帧刷新阴影（每 2 帧更新，静止时放宽至每 3 帧）
    const shadowInterval = highMotion ? 2 : 3;
    if (frameCounter <= 2 || frameCounter % shadowInterval === 0) {
      renderer.shadowMap.needsUpdate = true;
    }

    // 主场景渲染至 MSAA 半浮点缓冲
    renderer.setRenderTarget(sceneRT);
    renderer.clear(true, true, false);
    renderer.render(scene, camera);

    // Pass 1：阈值提取 + 水平模糊
    renderer.setRenderTarget(bloomRT_A);
    renderer.render(bloomExtractScene, postCamera);

    // Pass 2：垂直模糊
    renderer.setRenderTarget(bloomRT_B);
    renderer.render(bloomBlurVScene, postCamera);

    // Pass 3：移轴景深 + ACES + 显示空间防灰宣纸/星空合成直出屏幕
    renderer.setRenderTarget(null);
    renderer.render(compositeScene, postCamera);

    // 迟滞自适应像素比调节（1.0–1.6），防 WebView2 掉帧抖动
    const frameMs = dt * 1000;
    avgFrameMs = avgFrameMs * 0.92 + frameMs * 0.08;
    dprCheckTimer += dt;
    if (dprCheckTimer >= 1.6) {
      dprCheckTimer = 0;
      const now = performance.now();
      const maxDevDpr = Math.min(window.devicePixelRatio || 1, 1.6);
      if (avgFrameMs > 19.0 && currentDpr > 1.02) {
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
    sceneRT.dispose();
    bloomRT_A.dispose();
    bloomRT_B.dispose();
    envRT.dispose();
    triGeo.dispose();
    bloomExtractMat.dispose();
    bloomBlurVMat.dispose();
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
    lights: {
      sunLight,
      hemiLight,
      rimLight,
      lighthouseLight,
      pierLampLight,
      boatLampLight,
    },
    resize,
    orbitBy,
    zoomByFactor,
    focusOnWorldPoint,
    clearFocus,
    resetCamera,
    setPanelExpanded,
    setOrbitLocked,
    warmupPipeline,
    renderFrame,
    dispose,
  };
}
