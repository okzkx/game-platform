/**
 * 离线 HDR 渲染管线：HalfFloat 主场景、4 级 Alpha 安全 Bloom、显示空间星云与常驻 4 槽光源池。
 */

import * as THREE from 'three';
import {
  CAM_BASE_FOV,
  CAM_BASE_Y,
  CAM_BASE_Z,
  CAM_LOOK_Z,
  LIGHT_POOL_SIZE,
  THEME_PROFILES,
  LINEAR_COLORS,
} from './constants.js';

/** 为透明主场景上的加色/透明光效锁定 Alpha 保护混合（R4.3） */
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

/** 烘焙一次性离线光学棚拍盒 PMREM 环境贴图并立即销毁临时对象 */
function bakeOpticalPmrem(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const studio = new THREE.Scene();
  studio.background = new THREE.Color(0x050713);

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

  const roomGeo = new THREE.BoxGeometry(22, 12, 22);
  const roomMat = new THREE.MeshBasicMaterial({ color: 0x050713, side: THREE.BackSide });
  studio.add(new THREE.Mesh(roomGeo, roomMat));
  temps.push(roomGeo, roomMat);

  // 顶部冷蓝、左侧极光紫、右侧清透白、前向柔光冰青、底部深靛补光板
  addPanel(5.5, 14.0, '#6fa8ff', 6.0, [0, 5.8, 0], [Math.PI / 2, 0, 0]);
  addPanel(12.0, 6.5, '#9b7bff', 4.0, [-10.8, 1.2, 0], [0, Math.PI / 2, 0]);
  addPanel(12.0, 6.5, '#f2f7ff', 7.5, [10.8, 1.6, 0], [0, -Math.PI / 2, 0]);
  addPanel(8.0, 5.0, '#a5f3fc', 2.4, [0, 2.0, -10.8], [0, 0, 0]);
  addPanel(12.0, 12.0, '#1e3a8a', 1.1, [0, -5.8, 0], [-Math.PI / 2, 0, 0]);

  const rt = pmrem.fromScene(studio, 0.035);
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
  // 限幅防超亮冲击把 Bloom 冲成白洞
  vec3 bloom = min(col * contrib, vec3(4.8));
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
uniform float uTime;
uniform float uExposure;
uniform float uBloomStrength;
uniform float uNebulaLift;
uniform float uDangerFlash;
uniform float uPulseFlash;

varying vec2 vUv;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float valueNoise(vec2 p) {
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
  vec2 aspectUv = vec2(ndc.x * uAspect, ndc.y);
  float rad = length(aspectUv * vec2(0.62, 0.88));

  // R4.2：显示空间直出深空星云背景（#080a1a -> #151236 -> #050610，绕过 ACES 压灰）
  vec3 colNight = vec3(0.031, 0.039, 0.102);
  vec3 colNebula = vec3(0.082, 0.071, 0.212);
  vec3 colEdge = vec3(0.020, 0.024, 0.063);

  float drift = uTime * 0.02;
  float cloud1 = valueNoise(aspectUv * 1.35 + vec2(drift, -drift * 0.6));
  float cloud2 = valueNoise(aspectUv * 2.85 + vec2(-drift * 0.8, drift * 0.9) + 11.4);
  float nebMask = smoothstep(0.28, 0.85, cloud1 * 0.68 + cloud2 * 0.32) * exp(-rad * 0.82);

  vec3 skySrgb = mix(colNight, colEdge, smoothstep(0.38, 1.25, rad));
  skySrgb = mix(skySrgb, colNebula, nebMask * 0.92);
  // 左上极光紫雾与右下冷青深空星云（层次分明且避开四角 HUD 阅读区）
  float nwBlob = exp(-dot(aspectUv - vec2(-0.78, 0.42), aspectUv - vec2(-0.78, 0.42)) * 2.1) * (0.45 + 0.55 * cloud1);
  float seBlob = exp(-dot(aspectUv - vec2(0.80, -0.40), aspectUv - vec2(0.80, -0.40)) * 2.0) * (0.45 + 0.55 * cloud2);
  skySrgb += vec3(0.165, 0.102, 0.368) * nwBlob * 0.30;
  skySrgb += vec3(0.055, 0.228, 0.353) * seBlob * 0.30;
  float cyanWisp = smoothstep(0.55, 0.92, cloud2) * exp(-abs(aspectUv.y - 0.12) * 2.2) * 0.065;
  skySrgb += vec3(0.11, 0.24, 0.42) * cyanWisp;
  skySrgb += vec3(uNebulaLift * 0.6, uNebulaLift * 0.65, uNebulaLift);

  // 稀疏微光星尘（最大亮度 <= 0.55，漂移速度 0.02/s）
  vec2 starGrid = aspectUv * 24.0 + vec2(drift * 0.9, drift * 0.45);
  vec2 cell = floor(starGrid);
  vec2 f = fract(starGrid) - 0.5;
  float rnd = hash21(cell);
  if (rnd > 0.945) {
    vec2 jitter = vec2(hash21(cell + 19.3), hash21(cell + 71.9)) - 0.5;
    float d = length(f - jitter * 0.58);
    float twinkle = 0.65 + 0.35 * sin(uTime * (1.8 + rnd * 4.2) + rnd * 40.0);
    float star = smoothstep(0.14, 0.015, d) * twinkle;
    vec3 starCol = mix(vec3(0.72, 0.88, 1.0), vec3(0.84, 0.72, 1.0), fract(rnd * 27.1));
    skySrgb += starCol * min(star * 0.52, 0.55);
  }

  // 读取 Pass 1 透明底线性 HDR 主场景与 4 级 Bloom 金字塔
  vec4 fg = texture2D(uSceneTex, vUv);
  vec3 bloomSum = texture2D(uBloom0, vUv).rgb * 0.38
                + texture2D(uBloom1, vUv).rgb * 0.30
                + texture2D(uBloom2, vUv).rgb * 0.20
                + texture2D(uBloom3, vUv).rgb * 0.12;

  // C07：safeCov >= 0.25 平滑解预乘，根除深空与台体边界 1px 亮白边
  float cov = clamp(fg.a, 0.0, 1.0);
  float safeCov = max(cov, 0.25);
  vec3 surfaceCol = linearToSrgb(acesFilm(max(fg.rgb / safeCov, vec3(0.0)) * uExposure)) * cov;
  vec3 additiveCol = linearToSrgb(acesFilm(max(fg.rgb, vec3(0.0)) * uExposure));
  vec3 fgMapped = mix(additiveCol, surfaceCol, smoothstep(0.01, 0.16, cov));
  vec3 bloomMapped = linearToSrgb(acesFilm(max(bloomSum * uBloomStrength, vec3(0.0))));

  vec3 outColor = skySrgb * (1.0 - cov) + fgMapped + bloomMapped * 0.72;

  // 漏球边缘极短红闪与黄金猛击极克制金缘反馈（绝不糊白）
  float edgeMask = smoothstep(0.58, 1.28, length(ndc * vec2(0.88, 0.94)));
  outColor = mix(outColor, vec3(0.95, 0.16, 0.22), edgeMask * uDangerFlash * 0.42);
  outColor += vec3(1.0, 0.80, 0.32) * (uPulseFlash * 0.075);

  // 8-bit 蓝噪微抖动防深空色带断层
  float dither = (hash21(gl_FragCoord.xy + fract(uTime * 19.0)) - 0.5) / 255.0;
  gl_FragColor = vec4(clamp(outColor + dither, 0.0, 1.0), 1.0);
}
`;

/** 创建主渲染管线、离屏后处理目标、自适应横/竖屏机位与常驻光源池 */
export function createStageRenderer(container) {
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping; // 终合成单次 ACES，防双重映射压灰
  renderer.info.autoReset = false;            // C04：帧首清零统计全帧真实 DC
  renderer.shadowMap.enabled = false;

  container.innerHTML = '';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = null;

  const pmremRT = bakeOpticalPmrem(renderer);
  scene.environment = pmremRT.texture;
  scene.environmentIntensity = 0.78;

  const camera = new THREE.PerspectiveCamera(CAM_BASE_FOV, 16 / 9, 0.2, 130);
  camera.position.set(0, CAM_BASE_Y, CAM_BASE_Z);
  camera.lookAt(0, 0, CAM_LOOK_Z);

  // 常驻三基础光源（C09：主光位于侧高离轴 (-14,18,3)，镜面反射与视线夹角约 56° 防台面过曝）
  const keyLight = new THREE.DirectionalLight('#dfe8ff', 1.85);
  keyLight.position.set(-14.0, 18.0, 3.0);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight('#4f7cff', 0.90);
  rimLight.position.set(11.0, 8.5, -13.0);
  scene.add(rimLight);

  const hemiLight = new THREE.HemisphereLight('#282562', '#0a0e22', 0.55);
  scene.add(hemiLight);

  // C08：常驻 4 槽球体/撞击点光源池（零增删、零重编译，切波与重开必须清零归属）
  const lightPool = [];
  for (let i = 0; i < LIGHT_POOL_SIZE; i += 1) {
    const light = new THREE.PointLight('#38bdf8', 0.001, 6.8, 2.0);
    light.position.set(0, -6.0, 0);
    scene.add(light);
    lightPool.push({
      light,
      ownerBallId: -1,
      flashIntensity: 0,
      flashDecay: 8.5,
      flashR: 0.13,
      flashG: 0.83,
      flashB: 0.93,
      flashX: 0,
      flashY: 1.0,
      flashZ: 0,
    });
  }

  let flashCursor = 2; // 槽 0..1 跟踪高优弹球，槽 2..3 承接瞬态碰撞/超新星/Boss 闪光

  function resetLightPool() {
    for (let i = 0; i < LIGHT_POOL_SIZE; i += 1) {
      const slot = lightPool[i];
      slot.ownerBallId = -1;
      slot.flashIntensity = 0;
      slot.light.intensity = 0.001;
      slot.light.position.set(0, -6.0, 0);
    }
    flashCursor = 2;
  }

  function triggerPointFlash(x, z, linearRgb, intensity = 5.2, decay = 8.5, y = 1.1) {
    const slot = lightPool[flashCursor];
    flashCursor = flashCursor === 2 ? 3 : 2;
    slot.ownerBallId = -1;
    slot.flashIntensity = Math.min(6.0, Math.max(slot.flashIntensity, intensity));
    slot.flashDecay = decay;
    slot.flashR = linearRgb[0];
    slot.flashG = linearRgb[1];
    slot.flashB = linearRgb[2];
    slot.flashX = x;
    slot.flashY = y;
    slot.flashZ = z;
    slot.light.color.setRGB(slot.flashR, slot.flashG, slot.flashB);
    slot.light.position.set(x, y, z);
    slot.light.intensity = slot.flashIntensity;
  }

  // 无分配每帧同步 4 槽点光源
  function syncLightPool(balls, dt) {
    // 选出优先级最高的 2 枚活跃弹球（炽金贯穿 > 星穹穿透 > 靠前排普通球）
    let best0 = null;
    let score0 = -1e9;
    let best1 = null;
    let score1 = -1e9;

    for (let i = 0; i < balls.length; i += 1) {
      const b = balls[i];
      if (!b.active) continue;
      let sc = -b.z;
      if (b.firePierceTimer > 0) sc += 200;
      else if (b.plasmaPierce) sc += 100;
      if (sc > score0) {
        best1 = best0;
        score1 = score0;
        best0 = b;
        score0 = sc;
      } else if (sc > score1) {
        best1 = b;
        score1 = sc;
      }
    }

    const picked = [best0, best1];
    for (let i = 0; i < 2; i += 1) {
      const slot = lightPool[i];
      const ball = picked[i];
      if (!ball) {
        slot.ownerBallId = -1;
        slot.light.intensity = 0.001;
        slot.light.position.set(0, -6.0, 0);
        continue;
      }
      slot.ownerBallId = ball.id;
      slot.light.position.set(ball.x, 1.25, ball.z);
      let rgb = LINEAR_COLORS.cyan;
      let inten = 2.6;
      if (ball.firePierceTimer > 0) {
        rgb = LINEAR_COLORS.fireOrange;
        inten = 3.8;
      } else if (ball.plasmaPierce) {
        rgb = LINEAR_COLORS.violet;
        inten = 3.2;
      }
      slot.light.color.setRGB(rgb[0], rgb[1], rgb[2]);
      slot.light.intensity = inten;
    }

    // 槽 2..3 瞬态爆闪指数衰减（dt 驱动兼容 240Hz）
    for (let i = 2; i < LIGHT_POOL_SIZE; i += 1) {
      const slot = lightPool[i];
      if (slot.flashIntensity > 0.02) {
        slot.flashIntensity *= Math.exp(-dt * slot.flashDecay);
        slot.light.position.set(slot.flashX, slot.flashY, slot.flashZ);
        slot.light.intensity = Math.max(0.001, slot.flashIntensity);
      } else {
        slot.flashIntensity = 0;
        slot.light.intensity = 0.001;
        slot.light.position.set(0, -6.0, 0);
      }
    }
  }

  // 后处理离线 RenderTarget 与全屏几何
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

  const bloomA = [];
  const bloomB = [];
  for (let i = 0; i < 4; i += 1) {
    bloomA.push(makeBloomRT(2, 2));
    bloomB.push(makeBloomRT(2, 2));
  }

  const fsGeo = createFullscreenTriangleGeo();
  const fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const extractMat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: BLOOM_EXTRACT_FRAG,
    uniforms: {
      uSceneTex: { value: sceneRT.texture },
      uThreshold: { value: 1.24 },
      uKnee: { value: 0.46 },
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
      uBloom3: { value: bloomA[3].texture },
      uAspect: { value: 16 / 9 },
      uTime: { value: 0 },
      uExposure: { value: 0.95 },
      uBloomStrength: { value: 0.38 },
      uNebulaLift: { value: 0.0 },
      uDangerFlash: { value: 0.0 },
      uPulseFlash: { value: 0.0 },
    },
    depthTest: false,
    depthWrite: false,
  });
  const compositeScene = new THREE.Scene();
  compositeScene.add(new THREE.Mesh(fsGeo, compositeMat));

  let dprCap = 1.6;
  let slowFrameStreak = 0;
  let lastDrawCalls = 0;
  let viewportW = 1280;
  let viewportH = 720;
  let currentTheme = 'dark';
  let customCamActive = false;

  const baseCamPos = new THREE.Vector3(0, CAM_BASE_Y, CAM_BASE_Z);
  const baseCamLook = new THREE.Vector3(0, 0, CAM_LOOK_Z);
  const baseCamDir = new THREE.Vector3();
  const shakeVec = new THREE.Vector3();

  /** 依据当前视口宽高比精确更新横/竖屏机位：竖屏提高俯角至 66° 使台体占视高约 56%-62% 且左右留 >=12px 安全边 */
  function updateCameraFraming() {
    const aspect = viewportW / Math.max(1, viewportH);
    const isPortrait = aspect < 0.78;
    const isNarrow = aspect < 1.05;

    if (isPortrait) {
      // 竖屏高俯角（70°）拉大纵深占比，按前角外框水平 94.5% 占宽求视距（左右留 >=12px，纵占约 56%-60%）
      const fovDeg = 62;
      const pitchRad = THREE.MathUtils.degToRad(70);
      const tanHalfH = Math.tan(THREE.MathUtils.degToRad(fovDeg * 0.5)) * Math.max(aspect, 0.36);
      const lookZ = 0.28;
      const frontDeltaZ = 9.6 - lookZ;
      const reqFrontDist = 7.82 / (0.945 * tanHalfH);
      const dist = reqFrontDist + frontDeltaZ * Math.cos(pitchRad);

      camera.fov = fovDeg;
      camera.aspect = aspect;
      camera.updateProjectionMatrix();

      baseCamPos.set(0, dist * Math.sin(pitchRad), lookZ + dist * Math.cos(pitchRad));
      baseCamLook.set(0, 0, lookZ);
    } else {
      const fovDeg = isNarrow
        ? THREE.MathUtils.lerp(52, CAM_BASE_FOV, THREE.MathUtils.clamp((aspect - 0.78) / 0.27, 0, 1))
        : CAM_BASE_FOV;
      const tanHalfH = Math.tan(THREE.MathUtils.degToRad(fovDeg * 0.5)) * Math.max(aspect, 0.6);
      const distScale = isNarrow ? Math.max(1.0, 8.2 / (19.8 * tanHalfH)) : 1.0;

      camera.fov = fovDeg;
      camera.aspect = aspect;
      camera.updateProjectionMatrix();

      baseCamPos.set(0, CAM_BASE_Y * distScale, CAM_BASE_Z * distScale);
      baseCamLook.set(0, 0, CAM_LOOK_Z);
    }

    baseCamDir.copy(baseCamLook).sub(baseCamPos).normalize();
    if (!customCamActive) {
      camera.position.copy(baseCamPos);
      camera.lookAt(baseCamLook);
    }
    compositeMat.uniforms.uAspect.value = aspect;
  }

  /** 使用无抖动基准机位将屏幕 clientX 精确逆投影到挡板滑轨平面，实现 1:1 零视差跟手控板 */
  function clientXToArenaX(clientX, planeY = 0.34, planeZ = 7.70) {
    const rect = renderer.domElement.getBoundingClientRect();
    if (rect.width <= 1) return 0;
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const w0 = (0 - baseCamPos.x) * baseCamDir.x
      + (planeY - baseCamPos.y) * baseCamDir.y
      + (planeZ - baseCamPos.z) * baseCamDir.z;
    const projX = Math.max(camera.projectionMatrix.elements[0], 0.01);
    return (ndcX * Math.max(1.0, w0)) / projX;
  }

  /** 按最新容器尺寸重建场景与四级 Bloom 渲染目标并刷新相机 */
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
    for (let i = 0; i < 4; i += 1) {
      bw = Math.max(2, Math.floor(bw * 0.5));
      bh = Math.max(2, Math.floor(bh * 0.5));
      bloomA[i].setSize(bw, bh);
      bloomB[i].setSize(bw, bh);
    }
    updateCameraFraming();
  }

  function setTheme(themeName) {
    currentTheme = THEME_PROFILES[themeName] ? themeName : 'dark';
    const prof = THEME_PROFILES[currentTheme];
    compositeMat.uniforms.uExposure.value = 0.95 + prof.exposureBias;
    compositeMat.uniforms.uNebulaLift.value = prof.nebulaLift;
  }

  function setCameraOverride(pos, lookAt, fov = null) {
    if (!pos) {
      customCamActive = false;
      updateCameraFraming();
      return;
    }
    customCamActive = true;
    if (typeof fov === 'number') {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    camera.position.set(pos[0], pos[1], pos[2]);
    camera.lookAt(lookAt[0], lookAt[1], lookAt[2]);
  }

  /** 启动一次性 PSO 预热：绑定 sceneRT 并同步编译主场景、Bloom 提取/模糊与终合成全部管线 */
  function compileWarmup(warmupHook) {
    const restore = typeof warmupHook === 'function' ? warmupHook() : null;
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
  }

  /** 执行完整三阶段渲染（主场景 HDR → 4 级 Bloom 金字塔 → 显示空间星云终合成） */
  function renderFrame({ timeSec, dangerFlash = 0, pulseFlash = 0, shakeAmt = 0, frameMs = 16 }) {
    // 自适应 DPR 保护（连续 45 帧超过 20ms 时自动降阶保 60+ FPS）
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

    if (!customCamActive) {
      if (shakeAmt > 0.001) {
        shakeVec.set(
          Math.sin(timeSec * 67.0) * shakeAmt,
          Math.cos(timeSec * 83.0) * shakeAmt * 0.55,
          Math.sin(timeSec * 53.0 + 1.4) * shakeAmt * 0.75,
        );
        camera.position.copy(baseCamPos).add(shakeVec);
      } else {
        camera.position.copy(baseCamPos);
      }
      camera.lookAt(baseCamLook);
    }

    // C04：帧首清零统计全帧所有 Pass 的真实 DrawCall
    renderer.info.reset();

    // Pass 1：透明底线性 HDR 主场景
    renderer.setRenderTarget(sceneRT);
    renderer.setClearColor(0x000000, 0.0);
    renderer.clear();
    renderer.render(scene, camera);

    // Pass 2：4 级降采样可分离高斯 Bloom
    extractMat.uniforms.uSceneTex.value = sceneRT.texture;
    renderer.setRenderTarget(bloomA[0]);
    renderer.render(extractScene, fsCam);

    for (let i = 0; i < 4; i += 1) {
      const src = i === 0 ? bloomA[0] : bloomA[i - 1];
      const dstA = bloomA[i];
      const dstB = bloomB[i];
      const w = dstA.width;
      const h = dstA.height;

      blurMat.uniforms.uTex.value = src.texture;
      blurMat.uniforms.uTexelStep.value.set(1 / Math.max(1, w), 0);
      renderer.setRenderTarget(dstB);
      renderer.render(blurScene, fsCam);

      blurMat.uniforms.uTex.value = dstB.texture;
      blurMat.uniforms.uTexelStep.value.set(0, 1 / Math.max(1, h));
      renderer.setRenderTarget(dstA);
      renderer.render(blurScene, fsCam);
    }

    // Pass 3：显示空间深空星云 + safeCov>=0.25 终合成
    compositeMat.uniforms.uTime.value = timeSec;
    compositeMat.uniforms.uDangerFlash.value = dangerFlash;
    compositeMat.uniforms.uPulseFlash.value = pulseFlash;
    renderer.setRenderTarget(null);
    renderer.render(compositeScene, fsCam);

    lastDrawCalls = renderer.info.render.calls;
  }

  /** 释放全部离屏渲染目标、PMREM 纹理与着色器材质显存 */
  function dispose() {
    sceneRT.dispose();
    for (let i = 0; i < 4; i += 1) {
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
    clientXToArenaX,
    setTheme,
    setCameraOverride,
    syncLightPool,
    triggerPointFlash,
    resetLightPool,
    compileWarmup,
    renderFrame,
    getDrawCalls: () => lastDrawCalls,
    getViewport: () => ({ width: viewportW, height: viewportH }),
    dispose,
  };
}
