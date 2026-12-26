/**
 * L1 渲染舞台、常驻 9 光源零重编译池、双 PMREM 棚拍盒、4 重天气平滑插值与保 Alpha 金字塔 Bloom 终合成
 * 职责边界：独占 WebGLRenderer、RenderTarget、启动 PSO 预热与显示空间晴雾防灰背景；切换天气或水灯绝不增删光源。
 */
import * as THREE from 'three';
import { clamp, expDamp, GARDEN_ANCHORS, lerp } from './pondMath.js';

/** 4 套禅意天气视觉配置（精修晴日京都翠绿/朝雾暖乳白/暮色紫金/夜雨深靛镜水与冷蓝石缘托底） */
export const WEATHER_PRESETS = Object.freeze([
  {
    id: 'sunlit_zen',
    label: '晴日流金',
    skyTop: new THREE.Color('#cfe0e6'),
    skyHor: new THREE.Color('#f4efe0'),
    sunColor: new THREE.Color('#fff4dc'),
    sunIntensity: 2.95,
    sunPos: new THREE.Vector3(10.5, 13.8, -8.2),
    hemiSky: new THREE.Color('#e2ebe8'),
    hemiGround: new THREE.Color('#6f6858'),
    hemiIntensity: 0.76,
    moonRimColor: new THREE.Color('#9fb4d8'),
    moonRimIntensity: 0.0001,
    lanternLightIntensity: 0.0001,
    lanternEmissive: 0.0,
    floatingLanternLightGain: 0.35,
    floatingLanternEmissive: 0.14,
    causticStrength: 1.0,
    waterShallow: new THREE.Color('#5faea3'),
    waterDeep: new THREE.Color('#163e3c'),
    waterRoughness: 0.045,
    waterSparkle: 0.72,
    fogColor: new THREE.Color('#ece9dd'),
    fogDensity: 0.004,
    mistOverlay: 0.0,
    rainAmount: 0.0,
    petalRate: 1.0,
    bloomThreshold: 1.04,
    bloomStrength: 0.05,
    exposure: 1.02,
    pmremMix: 0.0,
    envIntensity: 0.56,
  },
  {
    id: 'morning_mist',
    label: '朝雾禅庭',
    skyTop: new THREE.Color('#eeece4'),
    skyHor: new THREE.Color('#f5f3ec'),
    sunColor: new THREE.Color('#faf6ec'),
    sunIntensity: 2.15,
    sunPos: new THREE.Vector3(11.0, 11.2, -7.0),
    hemiSky: new THREE.Color('#f1efe8'),
    hemiGround: new THREE.Color('#8c867a'),
    hemiIntensity: 1.08,
    moonRimColor: new THREE.Color('#dcd8ce'),
    moonRimIntensity: 0.16,
    lanternLightIntensity: 0.0001,
    lanternEmissive: 0.0,
    floatingLanternLightGain: 0.42,
    floatingLanternEmissive: 0.18,
    causticStrength: 0.15,
    waterShallow: new THREE.Color('#7db0a7'),
    waterDeep: new THREE.Color('#2d4d49'),
    waterRoughness: 0.07,
    waterSparkle: 0.22,
    fogColor: new THREE.Color('#eeece4'),
    fogDensity: 0.042,
    mistOverlay: 0.36,
    rainAmount: 0.0,
    petalRate: 0.55,
    bloomThreshold: 1.0,
    bloomStrength: 0.08,
    exposure: 1.18,
    pmremMix: 0.1,
    envIntensity: 0.52,
  },
  {
    id: 'lantern_dusk',
    label: '暮色灯笼',
    skyTop: new THREE.Color('#392c5c'),
    skyHor: new THREE.Color('#e6a45a'),
    sunColor: new THREE.Color('#f4c48a'),
    sunIntensity: 1.12,
    sunPos: new THREE.Vector3(-12.5, 6.2, -9.0),
    hemiSky: new THREE.Color('#66628c'),
    hemiGround: new THREE.Color('#333442'),
    hemiIntensity: 0.76,
    moonRimColor: new THREE.Color('#9ea2dc'),
    moonRimIntensity: 0.58,
    lanternLightIntensity: 4.8,
    lanternEmissive: 2.15,
    floatingLanternLightGain: 1.25,
    floatingLanternEmissive: 2.35,
    causticStrength: 0.16,
    waterShallow: new THREE.Color('#3c576e'),
    waterDeep: new THREE.Color('#182438'),
    waterRoughness: 0.055,
    waterSparkle: 0.42,
    fogColor: new THREE.Color('#5a5476'),
    fogDensity: 0.018,
    mistOverlay: 0.08,
    rainAmount: 0.0,
    petalRate: 0.7,
    bloomThreshold: 0.84,
    bloomStrength: 0.24,
    exposure: 0.98,
    pmremMix: 0.8,
    envIntensity: 0.4,
  },
  {
    id: 'rainy_night',
    label: '细雨夜庭',
    skyTop: new THREE.Color('#0c172b'),
    skyHor: new THREE.Color('#1b2d4a'),
    sunColor: new THREE.Color('#8bb4ea'),
    sunIntensity: 0.42,
    sunPos: new THREE.Vector3(-9.5, 13.5, -10.5),
    hemiSky: new THREE.Color('#345282'),
    hemiGround: new THREE.Color('#16263d'),
    hemiIntensity: 0.78,
    moonRimColor: new THREE.Color('#96bef5'),
    moonRimIntensity: 1.25,
    lanternLightIntensity: 5.2,
    lanternEmissive: 2.55,
    floatingLanternLightGain: 1.08,
    floatingLanternEmissive: 2.45,
    causticStrength: 0.0,
    waterShallow: new THREE.Color('#173554'),
    waterDeep: new THREE.Color('#0b1b30'),
    waterRoughness: 0.1,
    waterSparkle: 0.08,
    fogColor: new THREE.Color('#102038'),
    fogDensity: 0.024,
    mistOverlay: 0.08,
    rainAmount: 1.0,
    petalRate: 0.1,
    bloomThreshold: 0.82,
    bloomStrength: 0.25,
    exposure: 1.06,
    pmremMix: 1.0,
    envIntensity: 0.36,
  },
]);

/** 构建离线程序化棚拍环境贴图（零外部 HDR 文件） */
function buildStudioPmrem(pmremGen, topHex, sideHex, groundHex, sunHex) {
  const envScene = new THREE.Scene();
  const roomGeo = new THREE.BoxGeometry(20, 12, 20);
  const mats = [
    new THREE.MeshBasicMaterial({ color: sideHex, side: THREE.BackSide }),
    new THREE.MeshBasicMaterial({ color: sideHex, side: THREE.BackSide }),
    new THREE.MeshBasicMaterial({ color: topHex, side: THREE.BackSide }),
    new THREE.MeshBasicMaterial({ color: groundHex, side: THREE.BackSide }),
    new THREE.MeshBasicMaterial({ color: sideHex, side: THREE.BackSide }),
    new THREE.MeshBasicMaterial({ color: sideHex, side: THREE.BackSide }),
  ];
  const room = new THREE.Mesh(roomGeo, mats);
  envScene.add(room);

  const keyCardGeo = new THREE.PlaneGeometry(7.5, 4.5);
  const keyCardMat = new THREE.MeshBasicMaterial({ color: sunHex, side: THREE.DoubleSide });
  const keyCard = new THREE.Mesh(keyCardGeo, keyCardMat);
  keyCard.position.set(5.5, 4.6, -5.2);
  keyCard.lookAt(0, 0, 0);
  envScene.add(keyCard);

  const rt = pmremGen.fromScene(envScene, 0.04);
  roomGeo.dispose();
  for (const m of mats) m.dispose();
  keyCardGeo.dispose();
  keyCardMat.dispose();
  return rt;
}

/** 保 Alpha 3 级金字塔泛光 + 显示空间 sRGB 防灰背景终合成 */
function createPostComposer(renderer) {
  const postScene = new THREE.Scene();
  const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quadGeo = new THREE.PlaneGeometry(2, 2);

  const rtOpts = {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    depthBuffer: false,
    stencilBuffer: false,
  };

  const sceneRT = new THREE.WebGLRenderTarget(1, 1, {
    ...rtOpts,
    depthBuffer: true,
    samples: 4,
  });
  const mip1 = new THREE.WebGLRenderTarget(1, 1, rtOpts);
  const mip2 = new THREE.WebGLRenderTarget(1, 1, rtOpts);
  const mip3 = new THREE.WebGLRenderTarget(1, 1, rtOpts);
  const mip2Up = new THREE.WebGLRenderTarget(1, 1, rtOpts);
  const mip1Up = new THREE.WebGLRenderTarget(1, 1, rtOpts);

  const vert = /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }
  `;

  // Pass 1：仅提取高于阈值且处于有效前景 Alpha 内的亮度（Alpha 写 1 避免零权污染）
  const prefilterMat = new THREE.ShaderMaterial({
    uniforms: {
      tScene: { value: null },
      uThreshold: { value: 1.04 },
      uTexel: { value: new THREE.Vector2(1, 1) },
    },
    vertexShader: vert,
    fragmentShader: /* glsl */ `
      uniform sampler2D tScene;
      uniform float uThreshold;
      uniform vec2 uTexel;
      varying vec2 vUv;
      void main() {
        vec4 s0 = texture2D(tScene, vUv + vec2(-0.5, -0.5) * uTexel);
        vec4 s1 = texture2D(tScene, vUv + vec2( 0.5, -0.5) * uTexel);
        vec4 s2 = texture2D(tScene, vUv + vec2(-0.5,  0.5) * uTexel);
        vec4 s3 = texture2D(tScene, vUv + vec2( 0.5,  0.5) * uTexel);
        // 直接按预乘场景 RGB 均值提取高亮，避免纯天空区 (a=0) 的加色雨丝与烛晕被错误清零
        vec3 col = (s0.rgb + s1.rgb + s2.rgb + s3.rgb) * 0.25;
        float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
        float soft = smoothstep(uThreshold - 0.14, uThreshold + 0.24, lum);
        vec3 bloomCol = col * soft * min(1.0, (lum - uThreshold + 0.22) / max(lum, 1e-4));
        gl_FragColor = vec4(max(bloomCol, vec3(0.0)), 1.0);
      }
    `,
    depthTest: false,
    depthWrite: false,
  });

  // Pass 2：Kawase 降采样滤波
  const downMat = new THREE.ShaderMaterial({
    uniforms: {
      tInput: { value: null },
      uTexel: { value: new THREE.Vector2(1, 1) },
    },
    vertexShader: vert,
    fragmentShader: /* glsl */ `
      uniform sampler2D tInput;
      uniform vec2 uTexel;
      varying vec2 vUv;
      void main() {
        vec3 c = texture2D(tInput, vUv).rgb * 0.4;
        c += texture2D(tInput, vUv + vec2(-1.0, -1.0) * uTexel).rgb * 0.15;
        c += texture2D(tInput, vUv + vec2( 1.0, -1.0) * uTexel).rgb * 0.15;
        c += texture2D(tInput, vUv + vec2(-1.0,  1.0) * uTexel).rgb * 0.15;
        c += texture2D(tInput, vUv + vec2( 1.0,  1.0) * uTexel).rgb * 0.15;
        gl_FragColor = vec4(c, 1.0);
      }
    `,
    depthTest: false,
    depthWrite: false,
  });

  // Pass 3：金字塔上采样叠加
  const upMat = new THREE.ShaderMaterial({
    uniforms: {
      tLow: { value: null },
      tHigh: { value: null },
      uTexel: { value: new THREE.Vector2(1, 1) },
    },
    vertexShader: vert,
    fragmentShader: /* glsl */ `
      uniform sampler2D tLow;
      uniform sampler2D tHigh;
      uniform vec2 uTexel;
      varying vec2 vUv;
      void main() {
        vec3 low = texture2D(tLow, vUv).rgb * 0.25;
        low += texture2D(tLow, vUv + vec2(-1.0,  0.0) * uTexel).rgb * 0.125;
        low += texture2D(tLow, vUv + vec2( 1.0,  0.0) * uTexel).rgb * 0.125;
        low += texture2D(tLow, vUv + vec2( 0.0, -1.0) * uTexel).rgb * 0.125;
        low += texture2D(tLow, vUv + vec2( 0.0,  1.0) * uTexel).rgb * 0.125;
        low += texture2D(tLow, vUv + vec2(-1.0, -1.0) * uTexel).rgb * 0.0625;
        low += texture2D(tLow, vUv + vec2( 1.0, -1.0) * uTexel).rgb * 0.0625;
        low += texture2D(tLow, vUv + vec2(-1.0,  1.0) * uTexel).rgb * 0.0625;
        low += texture2D(tLow, vUv + vec2( 1.0,  1.0) * uTexel).rgb * 0.0625;
        vec3 high = texture2D(tHigh, vUv).rgb;
        gl_FragColor = vec4(high + low * 0.72, 1.0);
      }
    `,
    depthTest: false,
    depthWrite: false,
  });

  // Pass 4：显示空间直出禅庭天幕防 ACES 压灰 + ACES 前景合成 + 保 Alpha 柔边泛光
  const finalMat = new THREE.ShaderMaterial({
    uniforms: {
      tScene: { value: sceneRT.texture },
      tBloom: { value: mip1Up.texture },
      uSkyTopSrgb: { value: new THREE.Color('#cfe0e6') },
      uSkyHorSrgb: { value: new THREE.Color('#f4efe0') },
      uBloomStrength: { value: 0.06 },
      uExposure: { value: 1.02 },
      uMistOverlay: { value: 0.0 },
    },
    vertexShader: vert,
    fragmentShader: /* glsl */ `
      uniform sampler2D tScene;
      uniform sampler2D tBloom;
      uniform vec3 uSkyTopSrgb;
      uniform vec3 uSkyHorSrgb;
      uniform float uBloomStrength;
      uniform float uExposure;
      uniform float uMistOverlay;
      varying vec2 vUv;

      vec3 acesFilm(vec3 x) {
        const float a = 2.51;
        const float b = 0.03;
        const float c = 2.43;
        const float d = 0.59;
        const float e = 0.14;
        return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
      }

      vec3 linearToSrgb(vec3 c) {
        return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
      }

      void main() {
        vec4 fg = texture2D(tScene, vUv);
        vec3 bloomLin = texture2D(tBloom, vUv).rgb * uBloomStrength;

        // 显示空间直出天空/薄雾渐变（彻底绕过 ACES 避免晴日与朝雾发灰发泥）
        float skyT = smoothstep(0.0, 1.0, vUv.y);
        vec3 bgSrgb = mix(uSkyHorSrgb, uSkyTopSrgb, pow(skyT, 0.85));

        // 仅对 3D 场景与保 Alpha 泛光做 ACES 色调映射，同时保留纯天空区 (a≈0) 的加色夜雨与辉光避免地平线硬裁切
        float a = clamp(fg.a, 0.0, 1.0);
        vec3 fgLin = (fg.rgb / max(a, 1e-4)) * uExposure;
        vec3 fgMapped = linearToSrgb(acesFilm(fgLin));
        vec3 skyAdd = linearToSrgb(acesFilm(fg.rgb * uExposure)) * (1.0 - smoothstep(0.0, 0.02, a));
        vec3 bloomSrgb = linearToSrgb(acesFilm(bloomLin * uExposure));

        // 朝雾/夜雨轻薄高位乳白空气透视层（放缓高光压缩、保池心清澈通透）
        vec3 comp = mix(bgSrgb, fgMapped, a) + skyAdd + bloomSrgb;
        float farMist = smoothstep(0.32, 0.98, vUv.y) * uMistOverlay;
        comp = mix(comp, uSkyHorSrgb, farMist);

        // 克制镜头微暗角（避免周边砂地出现宽厚黑圈）
        vec2 dv = vUv - 0.5;
        float vig = 1.0 - dot(dv, dv) * 0.08;
        gl_FragColor = vec4(clamp(comp * vig, 0.0, 1.0), 1.0);
      }
    `,
    depthTest: false,
    depthWrite: false,
  });

  const quad = new THREE.Mesh(quadGeo, finalMat);
  postScene.add(quad);

  function setSize(pixelW, pixelH) {
    const w = Math.max(2, Math.floor(pixelW));
    const h = Math.max(2, Math.floor(pixelH));
    sceneRT.setSize(w, h);
    const w1 = Math.max(2, w >> 1);
    const h1 = Math.max(2, h >> 1);
    const w2 = Math.max(2, w1 >> 1);
    const h2 = Math.max(2, h1 >> 1);
    const w3 = Math.max(2, w2 >> 1);
    const h3 = Math.max(2, h2 >> 1);
    mip1.setSize(w1, h1);
    mip1Up.setSize(w1, h1);
    mip2.setSize(w2, h2);
    mip2Up.setSize(w2, h2);
    mip3.setSize(w3, h3);
  }

  function render(worldScene, worldCamera, curWeather) {
    // 关闭 autoReset 后在单帧入口统一清零，准确累计主场景、阴影与后处理的真实 DrawCall
    renderer.info.reset();
    // 1. 渲染 3D 场景至透明离屏目标（保留真实 Alpha 遮罩）
    renderer.setRenderTarget(sceneRT);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, true, false);
    renderer.render(worldScene, worldCamera);

    // 2. 三级金字塔泛光滤波
    prefilterMat.uniforms.tScene.value = sceneRT.texture;
    prefilterMat.uniforms.uThreshold.value = curWeather.bloomThreshold;
    prefilterMat.uniforms.uTexel.value.set(1 / sceneRT.width, 1 / sceneRT.height);
    quad.material = prefilterMat;
    renderer.setRenderTarget(mip1);
    renderer.render(postScene, postCam);

    downMat.uniforms.tInput.value = mip1.texture;
    downMat.uniforms.uTexel.value.set(1 / mip1.width, 1 / mip1.height);
    quad.material = downMat;
    renderer.setRenderTarget(mip2);
    renderer.render(postScene, postCam);

    downMat.uniforms.tInput.value = mip2.texture;
    downMat.uniforms.uTexel.value.set(1 / mip2.width, 1 / mip2.height);
    renderer.setRenderTarget(mip3);
    renderer.render(postScene, postCam);

    upMat.uniforms.tLow.value = mip3.texture;
    upMat.uniforms.tHigh.value = mip2.texture;
    upMat.uniforms.uTexel.value.set(1 / mip3.width, 1 / mip3.height);
    quad.material = upMat;
    renderer.setRenderTarget(mip2Up);
    renderer.render(postScene, postCam);

    upMat.uniforms.tLow.value = mip2Up.texture;
    upMat.uniforms.tHigh.value = mip1.texture;
    upMat.uniforms.uTexel.value.set(1 / mip2Up.width, 1 / mip2Up.height);
    renderer.setRenderTarget(mip1Up);
    renderer.render(postScene, postCam);

    // 3. 终合成输出至主画布（显示空间背景颜色直接取 sRGB 分量避免二次校正）
    finalMat.uniforms.uSkyTopSrgb.value.setRGB(
      curWeather.skyTopSrgb.r,
      curWeather.skyTopSrgb.g,
      curWeather.skyTopSrgb.b,
    );
    finalMat.uniforms.uSkyHorSrgb.value.setRGB(
      curWeather.skyHorSrgb.r,
      curWeather.skyHorSrgb.g,
      curWeather.skyHorSrgb.b,
    );
    finalMat.uniforms.uBloomStrength.value = curWeather.bloomStrength;
    finalMat.uniforms.uExposure.value = curWeather.exposure;
    finalMat.uniforms.uMistOverlay.value = curWeather.mistOverlay;
    quad.material = finalMat;
    renderer.setRenderTarget(null);
    renderer.render(postScene, postCam);
  }

  function dispose() {
    sceneRT.dispose();
    mip1.dispose();
    mip2.dispose();
    mip3.dispose();
    mip2Up.dispose();
    mip1Up.dispose();
    quadGeo.dispose();
    prefilterMat.dispose();
    downMat.dispose();
    upMat.dispose();
    finalMat.dispose();
  }

  return { setSize, render, dispose };
}

/** 将线性 Color 转回显示空间 sRGB 标量三元组（供终合成直出背景） */
function linearChannelToSrgb(c) {
  return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(Math.max(0, c), 1 / 2.4) - 0.055;
}

export function createStageLighting(container, camera) {
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // 主画布色调映射由保 Alpha 终合成着色器独占，关闭 info.autoReset 以保留完整多 Pass DrawCall 统计
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.info.autoReset = false;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const fog = new THREE.FogExp2('#eae8dc', 0.004);
  scene.fog = fog;

  // 离线生成日/夜双棚拍环境图，随天气动态切换不触发 Shader 重编译
  const pmremGen = new THREE.PMREMGenerator(renderer);
  const pmremDay = buildStudioPmrem(pmremGen, '#f6f3ea', '#d9dcd6', '#5c5648', '#fff5dc');
  const pmremNight = buildStudioPmrem(pmremGen, '#2a344c', '#1e283a', '#0d1016', '#9ab8e8');
  pmremGen.dispose();
  scene.environment = pmremDay.texture;
  scene.environmentIntensity = 0.62;

  // ========== 常驻 9 盏光源池（全程永不增删，杜绝切换天气/水灯重编译掉帧） ==========
  // 1. 主阴影平行光（晴日太阳 / 夜雨清月）
  const sunLight = new THREE.DirectionalLight('#fff4dc', 3.15);
  sunLight.position.set(10.5, 13.8, -8.2);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 2.0;
  sunLight.shadow.camera.far = 36.0;
  sunLight.shadow.camera.left = -9.0;
  sunLight.shadow.camera.right = 9.0;
  sunLight.shadow.camera.top = 7.5;
  sunLight.shadow.camera.bottom = -7.5;
  sunLight.shadow.bias = -0.0004;
  sunLight.shadow.normalBias = 0.02;
  scene.add(sunLight);

  // 2. 庭院天光半球光
  const hemiLight = new THREE.HemisphereLight('#dfe8ec', '#6b6250', 0.72);
  scene.add(hemiLight);

  // 3. 夜雨/暮色冷蓝月光背缘托底平行光（确保夜雨青石暗部亮度 ≥0.08，层次清晰）
  const moonRimLight = new THREE.DirectionalLight('#8fb6ef', 0.0001);
  moonRimLight.position.set(-10.0, 6.5, 9.5);
  scene.add(moonRimLight);

  // 4. 雪见石灯笼火袋暖烛点光源（收紧影响半径至 5.0m 避免暖光把夜雨深靛池底染成棕褐）
  const stoneLanternLight = new THREE.PointLight('#ff9b3d', 0.0001, 5.0, 2.0);
  stoneLanternLight.position.set(
    GARDEN_ANCHORS.lanternPos.x,
    GARDEN_ANCHORS.lanternPos.y + 0.56,
    GARDEN_ANCHORS.lanternPos.z,
  );
  scene.add(stoneLanternLight);

  // 5~9. 五盏漂浮和纸水灯循环复用点光源池（紧致近距暖晕 2.4m，防止全池底被染棕）
  const lanternLightSlots = [];
  for (let i = 0; i < 5; i++) {
    const pt = new THREE.PointLight('#ffb15a', 0.0001, 2.4, 2.0);
    pt.position.set(0, -10, 0);
    scene.add(pt);
    lanternLightSlots.push(pt);
  }

  const composer = createPostComposer(renderer);

  // 预分配当前天气插值镜像（热循环零 clone 零 GC）
  let targetWeatherIdx = 0;
  let lastPmremIsNight = false;
  let frameCounter = 0;
  let curDpr = clamp(window.devicePixelRatio || 1, 1.0, 1.6);
  let lastW = 1;
  let lastH = 1;
  let smoothFrameMs = 16.6;
  let pendingResize = true;

  const p0 = WEATHER_PRESETS[0];
  const curWeather = {
    index: 0,
    id: p0.id,
    skyTop: p0.skyTop.clone(),
    skyHor: p0.skyHor.clone(),
    skyTopSrgb: { r: 0, g: 0, b: 0 },
    skyHorSrgb: { r: 0, g: 0, b: 0 },
    sunColor: p0.sunColor.clone(),
    sunPos: p0.sunPos.clone(),
    sunDir: p0.sunPos.clone().normalize(),
    sunIntensity: p0.sunIntensity,
    hemiSky: p0.hemiSky.clone(),
    hemiGround: p0.hemiGround.clone(),
    hemiIntensity: p0.hemiIntensity,
    moonRimColor: p0.moonRimColor.clone(),
    moonRimIntensity: p0.moonRimIntensity,
    lanternLightIntensity: p0.lanternLightIntensity,
    lanternEmissive: p0.lanternEmissive,
    floatingLanternLightGain: p0.floatingLanternLightGain,
    floatingLanternEmissive: p0.floatingLanternEmissive,
    causticStrength: p0.causticStrength,
    waterShallow: p0.waterShallow.clone(),
    waterDeep: p0.waterDeep.clone(),
    waterRoughness: p0.waterRoughness,
    waterSparkle: p0.waterSparkle,
    fogColor: p0.fogColor.clone(),
    fogDensity: p0.fogDensity,
    mistOverlay: p0.mistOverlay,
    rainAmount: p0.rainAmount,
    petalRate: p0.petalRate,
    bloomThreshold: p0.bloomThreshold,
    bloomStrength: p0.bloomStrength,
    exposure: p0.exposure,
    pmremMix: p0.pmremMix,
    envIntensity: p0.envIntensity,
    lanternFlicker: 1.0,
  };

  function syncSrgbBackdrop() {
    curWeather.skyTopSrgb.r = linearChannelToSrgb(curWeather.skyTop.r);
    curWeather.skyTopSrgb.g = linearChannelToSrgb(curWeather.skyTop.g);
    curWeather.skyTopSrgb.b = linearChannelToSrgb(curWeather.skyTop.b);
    curWeather.skyHorSrgb.r = linearChannelToSrgb(curWeather.skyHor.r);
    curWeather.skyHorSrgb.g = linearChannelToSrgb(curWeather.skyHor.g);
    curWeather.skyHorSrgb.b = linearChannelToSrgb(curWeather.skyHor.b);
  }
  syncSrgbBackdrop();

  function setWeatherTarget(idx, snap = false) {
    targetWeatherIdx = clamp(Math.round(idx), 0, WEATHER_PRESETS.length - 1);
    curWeather.index = targetWeatherIdx;
    curWeather.id = WEATHER_PRESETS[targetWeatherIdx].id;
    if (snap) {
      updateWeather(1, 0, true);
    }
  }

  function updateWeather(dt, elapsed, snap = false) {
    const tgt = WEATHER_PRESETS[targetWeatherIdx];
    const k = snap ? 1.0 : expDamp(3.2, dt);

    curWeather.skyTop.lerp(tgt.skyTop, k);
    curWeather.skyHor.lerp(tgt.skyHor, k);
    curWeather.sunColor.lerp(tgt.sunColor, k);
    curWeather.sunPos.lerp(tgt.sunPos, k);
    curWeather.sunDir.copy(curWeather.sunPos).normalize();
    curWeather.sunIntensity = lerp(curWeather.sunIntensity, tgt.sunIntensity, k);
    curWeather.hemiSky.lerp(tgt.hemiSky, k);
    curWeather.hemiGround.lerp(tgt.hemiGround, k);
    curWeather.hemiIntensity = lerp(curWeather.hemiIntensity, tgt.hemiIntensity, k);
    curWeather.moonRimColor.lerp(tgt.moonRimColor, k);
    curWeather.moonRimIntensity = lerp(curWeather.moonRimIntensity, tgt.moonRimIntensity, k);
    curWeather.lanternLightIntensity = lerp(curWeather.lanternLightIntensity, tgt.lanternLightIntensity, k);
    curWeather.lanternEmissive = lerp(curWeather.lanternEmissive, tgt.lanternEmissive, k);
    curWeather.floatingLanternLightGain = lerp(curWeather.floatingLanternLightGain, tgt.floatingLanternLightGain, k);
    curWeather.floatingLanternEmissive = lerp(curWeather.floatingLanternEmissive, tgt.floatingLanternEmissive, k);
    curWeather.causticStrength = lerp(curWeather.causticStrength, tgt.causticStrength, k);
    curWeather.waterShallow.lerp(tgt.waterShallow, k);
    curWeather.waterDeep.lerp(tgt.waterDeep, k);
    curWeather.waterRoughness = lerp(curWeather.waterRoughness, tgt.waterRoughness, k);
    curWeather.waterSparkle = lerp(curWeather.waterSparkle, tgt.waterSparkle, k);
    curWeather.fogColor.lerp(tgt.fogColor, k);
    curWeather.fogDensity = lerp(curWeather.fogDensity, tgt.fogDensity, k);
    curWeather.mistOverlay = lerp(curWeather.mistOverlay, tgt.mistOverlay, k);
    curWeather.rainAmount = lerp(curWeather.rainAmount, tgt.rainAmount, k);
    curWeather.petalRate = lerp(curWeather.petalRate, tgt.petalRate, k);
    curWeather.bloomThreshold = lerp(curWeather.bloomThreshold, tgt.bloomThreshold, k);
    curWeather.bloomStrength = lerp(curWeather.bloomStrength, tgt.bloomStrength, k);
    curWeather.exposure = lerp(curWeather.exposure, tgt.exposure, k);
    curWeather.pmremMix = lerp(curWeather.pmremMix, tgt.pmremMix, k);
    curWeather.envIntensity = lerp(curWeather.envIntensity, tgt.envIntensity, k);

    syncSrgbBackdrop();

    // 柔和烛火呼吸摇曳（仅暮色/夜雨生效）
    curWeather.lanternFlicker =
      0.92 + 0.05 * Math.sin(elapsed * 5.7) + 0.03 * Math.sin(elapsed * 11.3 + 1.4);

    sunLight.color.copy(curWeather.sunColor);
    sunLight.intensity = curWeather.sunIntensity;
    sunLight.position.copy(curWeather.sunPos);

    hemiLight.color.copy(curWeather.hemiSky);
    hemiLight.groundColor.copy(curWeather.hemiGround);
    hemiLight.intensity = curWeather.hemiIntensity;

    moonRimLight.color.copy(curWeather.moonRimColor);
    moonRimLight.intensity = curWeather.moonRimIntensity;

    stoneLanternLight.intensity =
      curWeather.lanternLightIntensity > 0.01
        ? curWeather.lanternLightIntensity * curWeather.lanternFlicker
        : 0.0001;

    fog.color.copy(curWeather.fogColor);
    fog.density = curWeather.fogDensity;

    const useNightPmrem = curWeather.pmremMix > 0.55;
    if (useNightPmrem !== lastPmremIsNight) {
      lastPmremIsNight = useNightPmrem;
      scene.environment = useNightPmrem ? pmremNight.texture : pmremDay.texture;
    }
    scene.environmentIntensity = curWeather.envIntensity;
  }

  function syncLanternLightSlot(slotIdx, x, y, z, intensity) {
    const pt = lanternLightSlots[slotIdx];
    if (!pt) return;
    pt.position.set(x, y, z);
    pt.intensity = intensity > 0.001 ? intensity : 0.0001;
  }

  function applyResizeIfNeeded() {
    if (!pendingResize) return;
    pendingResize = false;
    renderer.setPixelRatio(curDpr);
    renderer.setSize(lastW, lastH, false);
    composer.setSize(lastW * curDpr, lastH * curDpr);
  }

  function resize(width, height) {
    lastW = Math.max(1, Math.floor(width));
    lastH = Math.max(1, Math.floor(height));
    pendingResize = true;
  }

  /** 启动前一次性 PSO 全管线预热，彻底消除首次竹筒倾水/放水灯/夜雨切换卡顿 */
  function warmupPipeline(extraObjects = []) {
    applyResizeIfNeeded();
    const saved = [];
    for (const obj of extraObjects) {
      if (!obj) continue;
      saved.push({ obj, visible: obj.visible, culled: obj.frustumCulled });
      obj.visible = true;
      obj.frustumCulled = false;
    }
    renderer.shadowMap.needsUpdate = true;
    renderer.compile(scene, camera);
    composer.render(scene, camera, curWeather);
    for (const item of saved) {
      item.obj.visible = item.visible;
      item.obj.frustumCulled = item.culled;
    }
  }

  function renderFrame(dt, forceShadow = false) {
    // 温和自适应 DPR（延迟到绘制前统一应用，杜绝画面黑闪）
    if (dt > 0 && dt < 0.1) {
      smoothFrameMs = lerp(smoothFrameMs, dt * 1000, 0.05);
      const maxDpr = clamp(window.devicePixelRatio || 1, 1.0, 1.6);
      if (smoothFrameMs > 22.5 && curDpr > 1.05) {
        curDpr = Math.max(1.0, +(curDpr - 0.12).toFixed(2));
        pendingResize = true;
      } else if (smoothFrameMs < 13.0 && curDpr < maxDpr - 0.04) {
        curDpr = Math.min(maxDpr, +(curDpr + 0.08).toFixed(2));
        pendingResize = true;
      }
    }

    applyResizeIfNeeded();

    frameCounter += 1;
    // 隔帧刷新阴影贴图以释放 WebView2 帧预算，状态跳变时由 forceShadow 立即刷新
    if (forceShadow || (frameCounter & 1) === 1) {
      renderer.shadowMap.needsUpdate = true;
    }
    composer.render(scene, camera, curWeather);
  }

  function dispose() {
    composer.dispose();
    pmremDay.dispose();
    pmremNight.dispose();
    if (sunLight.shadow && sunLight.shadow.map) {
      sunLight.shadow.map.dispose();
    }
    renderer.dispose();
    if (renderer.domElement.parentNode) {
      renderer.domElement.parentNode.removeChild(renderer.domElement);
    }
  }

  return {
    renderer,
    scene,
    curWeather,
    getWeatherIndex: () => targetWeatherIdx,
    setWeatherTarget,
    updateWeather,
    syncLanternLightSlot,
    warmupPipeline,
    renderFrame,
    resize,
    dispose,
  };
}
