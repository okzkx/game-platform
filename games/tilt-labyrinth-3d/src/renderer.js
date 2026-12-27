/**
 * 重力迷宫主渲染器：显示空间三主题书桌防灰直出、离线台灯棚拍 PMREM、常驻五光源、2048 软阴影与主题自适应 Bloom。
 */

import * as THREE from 'three';
import { THEME_DESK_SPECS } from './constants.js';

/** 为夜光半透特效配置 Alpha 保护加色混合，白昼半透效果保持标准 NormalBlending */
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

/** 烘焙一次性离线书桌台灯柔光棚拍 PMREM（零 addons 依赖，让铬钢/黄铜/黑曜珠清晰映窗光） */
function bakeWorkshopPmrem(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const studio = new THREE.Scene();
  studio.background = new THREE.Color('#2c241d');
  const temps = [];

  const roomGeo = new THREE.BoxGeometry(22, 12, 22);
  const roomMat = new THREE.MeshBasicMaterial({ color: '#3a3028', side: THREE.BackSide });
  studio.add(new THREE.Mesh(roomGeo, roomMat));
  temps.push(roomGeo, roomMat);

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
    temps.push(g, m);
  };

  // 左上暖色台灯柔光板、右侧冷窗条灯、顶棚暖白补光板与底面暖木漫反射
  addPanel(8, 4.5, '#ffe6c0', 5.2, [-6.5, 4.6, 5.5], [0.55, 0.72, 0]);
  addPanel(2.4, 7.5, '#bcd4f0', 2.6, [9.5, 1.5, -2.5], [0, -Math.PI * 0.5, 0]);
  addPanel(10, 10, '#fff8ec', 2.8, [0, 5.8, 0], [Math.PI * 0.5, 0, 0]);
  addPanel(12, 12, '#8c6d48', 0.85, [0, -5.8, 0], [-Math.PI * 0.5, 0, 0]);

  const rt = pmrem.fromScene(studio, 0.04);
  for (const t of temps) t.dispose();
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
  float soft = clamp(luma - uThreshold + uKnee, 0.0, 2.0 * uKnee);
  soft = soft * soft / (4.0 * uKnee + 0.0001);
  float contrib = max(soft, luma - uThreshold) / max(luma, 0.0001);
  gl_FragColor = vec4(min(col * contrib, vec3(3.5)), 1.0);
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
uniform float uExposure;
uniform float uBloomStrength;
uniform float uPaperGrain;
uniform float uIsDark;
uniform vec3 uDeskTop;
uniform vec3 uDeskMid;
uniform vec3 uDeskBot;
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
  // R4.2：显示空间直出三主题书桌背景（暖纸亚麻 / 复古羊皮 / 深夜工作台，绝不压灰）
  float y = clamp(vUv.y, 0.0, 1.0);
  vec3 desk = mix(uDeskBot, uDeskMid, smoothstep(0.0, 0.54, y));
  desk = mix(desk, uDeskTop, smoothstep(0.46, 1.0, y));

  // 书桌径向台灯光池（昼间温润微光，深夜在盒周形成清晰 3:1 暖金台灯光圈并向四角衰减）
  vec2 poolCenter = mix(vec2(0.32, 0.72), vec2(0.47, 0.52), uIsDark);
  float lampDist = length((vUv - poolCenter) * vec2(1.08, 0.98));
  float lampPool = exp(-lampDist * lampDist * mix(2.6, 3.8, uIsDark));
  vec3 poolCol = mix(vec3(0.996, 0.984, 0.942), vec3(0.37, 0.28, 0.18), uIsDark);
  desk = mix(desk, poolCol, lampPool * mix(0.24, 0.92, uIsDark));
  if (uIsDark > 0.5) {
    float vig = smoothstep(0.28, 0.88, length((vUv - vec2(0.5, 0.5)) * vec2(1.15, 1.05)));
    desk *= mix(1.0, 0.32, vig);
    // 木盒底部桌面柔接触投影，赋予深夜工作台扎实落地感
    vec2 boxD = abs(vUv - vec2(0.50, 0.49)) - vec2(0.34, 0.31);
    float boxSdf = length(max(boxD, vec2(0.0))) + min(max(boxD.x, boxD.y), 0.0);
    float contactOcc = 1.0 - smoothstep(-0.02, 0.07, boxSdf);
    desk *= mix(1.0, 0.32, contactOcc * 0.78);
  }

  // 暖纸/亚麻细织微肌理（克制 1.5% 纤维感）
  if (uPaperGrain > 0.05) {
    float n1 = hash21(floor(gl_FragCoord.xy * 0.5));
    float weave = sin(gl_FragCoord.x * 0.55) * sin(gl_FragCoord.y * 0.55) * 0.5;
    float g = ((n1 - 0.5) * 0.015 + weave * 0.004) * uPaperGrain;
    desk += vec3(g, g * 0.95, g * 0.84);
  }

  vec4 fg = texture2D(uSceneTex, vUv);
  float cov = clamp(fg.a, 0.0, 1.0);
  float safeCov = max(cov, 0.25);

  // C07 & C11：NormalBlending 物体严格按 cov 混合，仅 cov≈0 纯加色夜光走加色分支
  vec3 surfaceCol = linearToSrgb(acesFilm(max(fg.rgb / safeCov, vec3(0.0)) * uExposure)) * cov;
  vec3 additiveCol = linearToSrgb(acesFilm(max(fg.rgb, vec3(0.0)) * uExposure));
  vec3 fgMapped = mix(additiveCol, surfaceCol, smoothstep(0.004, 0.05, cov));

  vec3 outColor = desk * (1.0 - cov) + fgMapped;
  if (uBloomStrength > 0.005) {
    vec3 bloomSum = texture2D(uBloom0, vUv).rgb * 0.50
                  + texture2D(uBloom1, vUv).rgb * 0.30
                  + texture2D(uBloom2, vUv).rgb * 0.20;
    vec3 bloomMapped = linearToSrgb(acesFilm(max(bloomSum * uBloomStrength, vec3(0.0))));
    outColor += bloomMapped * 0.72;
  }

  float dither = (hash21(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(clamp(outColor + dither, 0.0, 1.0), 1.0);
}
`;

/** 创建胡桃木万向迷宫主渲染器、微俯视自适应透视相机与三主题常驻书桌光照 */
export function createLabyrinthRenderer(container) {
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping; // 终合成单次 ACES
  renderer.info.autoReset = false;            // C04：帧首清零统计真实 DC
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;

  container.innerHTML = '';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = null;

  const pmremRT = bakeWorkshopPmrem(renderer);
  scene.environment = pmremRT.texture;
  scene.environmentIntensity = 0.90;

  const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.2, 140);

  // 常驻六光源（含深夜聚焦台灯 SpotLight，三主题切换仅改参数，零 Shader 重编译）
  const keyLight = new THREE.DirectionalLight('#fff6e8', 2.15);
  keyLight.position.set(-7.5, 19.0, 9.5);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.radius = 3.5;
  keyLight.shadow.camera.near = 4;
  keyLight.shadow.camera.far = 46;
  keyLight.shadow.camera.left = -11.5;
  keyLight.shadow.camera.right = 11.5;
  keyLight.shadow.camera.top = 11.5;
  keyLight.shadow.camera.bottom = -11.5;
  keyLight.shadow.bias = -0.0004;
  keyLight.shadow.normalBias = 0.022;
  scene.add(keyLight);

  // 深夜专用聚焦书桌暖台灯（收窄束角与柔和羽化，打造 3:1 暖金光池衰减）
  const lampSpot = new THREE.SpotLight('#ffd9a0', 0.0, 38, 0.54, 0.60, 1.65);
  lampSpot.position.set(-2.6, 11.4, 2.0);
  lampSpot.target.position.set(-0.5, 0.0, -0.3);
  scene.add(lampSpot);
  scene.add(lampSpot.target);

  const hemiLight = new THREE.HemisphereLight('#ffffff', '#b5a387', 0.88);
  scene.add(hemiLight);

  // 冷蓝背光轮廓灯（深夜模式低仰角掠射后箱胡桃顶沿形成 1-2px 清晰冷蓝高光边）
  const rimLight = new THREE.DirectionalLight('#8fb4ff', 0.26);
  rimLight.position.set(0.0, 4.4, -15.5);
  scene.add(rimLight);

  // 柔和前置暖补光（保证前箱燕尾与旋钮滚花清晰可读）
  const frontFill = new THREE.DirectionalLight('#fff2db', 0.24);
  frontFill.position.set(5.5, 8.5, 12.5);
  scene.add(frontFill);

  // 翡翠星盘常驻点光源（随每关终点位置移动，零增删）
  const portalLight = new THREE.PointLight('#38d9a3', 0.45, 5.2, 1.8);
  portalLight.position.set(4.6, 0.9, 3.1);
  scene.add(portalLight);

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
      uThreshold: { value: 1.15 },
      uKnee: { value: 0.35 },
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
      uExposure: { value: 1.0 },
      uBloomStrength: { value: 0.0 },
      uPaperGrain: { value: 0.9 },
      uIsDark: { value: 0.0 },
      uDeskTop: { value: new THREE.Vector3(0.968, 0.945, 0.871) },
      uDeskMid: { value: new THREE.Vector3(0.925, 0.882, 0.769) },
      uDeskBot: { value: new THREE.Vector3(0.875, 0.816, 0.671) },
    },
    depthTest: false,
    depthWrite: false,
  });
  const compositeScene = new THREE.Scene();
  compositeScene.add(new THREE.Mesh(fsGeo, compositeMat));

  // 相机视口、右键微调检视偏移（±16°）与特写覆盖
  let viewportW = 1280;
  let viewportH = 720;
  let dprCap = 1.6;
  let slowFrameStreak = 0;
  let frameCounter = 0;
  let lastDrawCalls = 0;
  let inspectYaw = 0;
  let targetInspectYaw = 0;
  let inspectPitch = 0;
  let targetInspectPitch = 0;
  let customCamera = null;
  let activeThemeSpec = THEME_DESK_SPECS.light;

  function applyTheme(themeId) {
    const spec = THEME_DESK_SPECS[themeId] || THEME_DESK_SPECS.light;
    activeThemeSpec = spec;

    keyLight.color.setRGB(spec.lampCol[0], spec.lampCol[1], spec.lampCol[2], THREE.SRGBColorSpace);
    keyLight.intensity = spec.lampInt;
    lampSpot.intensity = spec.spotInt || 0;
    hemiLight.color.setRGB(spec.hemiSky[0], spec.hemiSky[1], spec.hemiSky[2], THREE.SRGBColorSpace);
    hemiLight.groundColor.setRGB(spec.hemiGnd[0], spec.hemiGnd[1], spec.hemiGnd[2], THREE.SRGBColorSpace);
    hemiLight.intensity = spec.hemiInt;
    rimLight.color.setRGB(spec.rimCol[0], spec.rimCol[1], spec.rimCol[2], THREE.SRGBColorSpace);
    rimLight.intensity = spec.rimInt;
    frontFill.intensity = spec.isDark ? 0.08 : 0.24;
    portalLight.intensity = spec.portalLightInt;
    scene.environmentIntensity = spec.envInt;

    extractMat.uniforms.uThreshold.value = spec.bloomThreshold;
    compositeMat.uniforms.uExposure.value = spec.exposure;
    compositeMat.uniforms.uBloomStrength.value = spec.bloomStrength;
    compositeMat.uniforms.uPaperGrain.value = spec.paperGrain;
    compositeMat.uniforms.uIsDark.value = spec.isDark ? 1.0 : 0.0;
    compositeMat.uniforms.uDeskTop.value.set(spec.deskTop[0], spec.deskTop[1], spec.deskTop[2]);
    compositeMat.uniforms.uDeskMid.value.set(spec.deskMid[0], spec.deskMid[1], spec.deskMid[2]);
    compositeMat.uniforms.uDeskBot.value.set(spec.deskBot[0], spec.deskBot[1], spec.deskBot[2]);
  }

  function updateCamera(dt = 0) {
    const k = dt > 0 ? 1 - Math.exp(-dt * 10.0) : 1.0;
    inspectYaw += (targetInspectYaw - inspectYaw) * k;
    inspectPitch += (targetInspectPitch - inspectPitch) * k;

    const aspect = viewportW / Math.max(1, viewportH);
    camera.aspect = aspect;

    if (customCamera) {
      camera.clearViewOffset();
      camera.fov = customCamera.fov || 38;
      camera.position.set(customCamera.pos[0], customCamera.pos[1], customCamera.pos[2]);
      camera.lookAt(customCamera.target[0], customCamera.target[1], customCamera.target[2]);
      camera.updateProjectionMatrix();
      return;
    }

    camera.fov = 40;
    const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(20));
    const isPortrait = aspect < 0.78;
    // 横屏半宽 8.65 稳留四边余量；竖屏半宽 8.15 使整盒占据视口宽约 92% 并居于 42% 高度处
    const distV = 6.9 / tanHalfFov;
    const distH = (isPortrait ? 8.15 : 8.65) / (tanHalfFov * Math.max(0.35, aspect));
    const dist = Math.max(distV, distH) * (isPortrait ? 1.01 : 1.04);

    const elev = THREE.MathUtils.degToRad(isPortrait ? 60 : 58) + inspectPitch;
    const clampedElev = THREE.MathUtils.clamp(elev, THREE.MathUtils.degToRad(44), THREE.MathUtils.degToRad(74));
    const horiz = Math.cos(clampedElev) * dist;
    const camY = Math.sin(clampedElev) * dist;
    const camX = Math.sin(inspectYaw) * horiz;
    const camZ = Math.cos(inspectYaw) * horiz;

    // 竖屏将万向木盒居中微下移至视口黄金中段，与底端气泡仪/虚拟倾板盘呼应均衡
    if (isPortrait) {
      camera.setViewOffset(viewportW, viewportH, 0, Math.round(viewportH * 0.012), viewportW, viewportH);
    } else {
      camera.clearViewOffset();
    }

    camera.position.set(camX, camY, camZ);
    camera.lookAt(0, 0.2, 0.25);
    camera.updateProjectionMatrix();
  }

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
    updateCamera(0);
  }

  function addInspectOffset(dx, dy) {
    const maxYaw = THREE.MathUtils.degToRad(16);
    const maxPitch = THREE.MathUtils.degToRad(12);
    targetInspectYaw = THREE.MathUtils.clamp(targetInspectYaw - dx * 0.004, -maxYaw, maxYaw);
    targetInspectPitch = THREE.MathUtils.clamp(targetInspectPitch + dy * 0.003, -maxPitch, maxPitch);
  }

  function resetInspectOffset() {
    targetInspectYaw = 0;
    targetInspectPitch = 0;
  }

  function setCustomCamera(cfg) {
    customCamera = cfg || null;
    updateCamera(0);
  }

  function setPortalLightPosition(x, y, z, unlocked = true) {
    portalLight.position.set(x, y, z);
    const base = activeThemeSpec.portalLightInt;
    portalLight.intensity = unlocked ? base : base * 0.35;
  }

  /** 启动一次性 PSO 预热：编译主场景、阴影、Bloom 提取/模糊与终合成管线（C10） */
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

  function renderFrame({ frameMs = 16, forceShadow = false } = {}) {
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

    frameCounter += 1;
    if (forceShadow || frameCounter % 2 === 0) {
      renderer.shadowMap.needsUpdate = true;
    }

    renderer.info.reset();

    renderer.setRenderTarget(sceneRT);
    renderer.setClearColor(0x000000, 0.0);
    renderer.clear();
    renderer.render(scene, camera);

    if (activeThemeSpec.bloomStrength > 0.005) {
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
    }

    renderer.setRenderTarget(null);
    renderer.render(compositeScene, fsCam);
    lastDrawCalls = renderer.info.render.calls;
  }

  function dispose() {
    if (keyLight.shadow.map) keyLight.shadow.map.dispose();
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

  applyTheme('light');
  resize(container.clientWidth || 1280, container.clientHeight || 720);

  return {
    renderer,
    scene,
    camera,
    applyTheme,
    resize,
    updateCamera,
    addInspectOffset,
    resetInspectOffset,
    setCustomCamera,
    setPortalLightPosition,
    compileWarmup,
    renderFrame,
    getDrawCalls: () => lastDrawCalls,
    getMemoryInfo: () => ({
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
    }),
    getViewport: () => ({ width: viewportW, height: viewportH }),
    isDarkTheme: () => activeThemeSpec.isDark,
    dispose,
  };
}
