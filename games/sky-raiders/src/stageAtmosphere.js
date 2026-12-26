/**
 * L1 舞台渲染器、显示空间天空穹顶与常驻 6 光源系统
 * 职责边界：硬件 MSAA 单向直出 WebGLRenderer（preserveDrawingBuffer: true、NoToneMapping 防晴空发灰、
 * renderer.info.autoReset=false 帧首清零真实 DC）、显示空间 sRGB 晴空/黄昏渐变穹顶、
 * 常驻 6 光源池（晴空/黄昏/爆炸闪光零重编译）、隔帧阴影跟踪、自适应 DPR 与启动一次性 PSO 预热。
 */
import * as THREE from 'three';
import { clamp, expDamp, lerp } from './skyMath.js';
import { SKY_PALETTE } from './nprPipeline.js';

const ATMOSPHERE_PRESETS = {
  day: {
    skyTop: new THREE.Color(SKY_PALETTE.skyDayTop),
    skyMid: new THREE.Color(SKY_PALETTE.skyDayMid),
    skyHor: new THREE.Color(SKY_PALETTE.skyDayHor),
    sunDisc: new THREE.Color('#fff7d6'),
    fogColor: new THREE.Color('#b8def4'),
    fogNear: 240,
    fogFar: 860,
    sunColor: new THREE.Color('#fff4de'),
    sunIntensity: 1.95,
    sunPos: new THREE.Vector3(145, 195, 110),
    hemiSky: new THREE.Color('#bce4fc'),
    hemiGround: new THREE.Color('#e6c28a'),
    hemiIntensity: 1.15,
    rimColor: new THREE.Color('#ffe2a8'),
    rimIntensity: 0.32,
    rimPos: new THREE.Vector3(-120, 68, -140),
  },
  dusk: {
    skyTop: new THREE.Color(SKY_PALETTE.skyDuskTop),
    skyMid: new THREE.Color(SKY_PALETTE.skyDuskMid),
    skyHor: new THREE.Color(SKY_PALETTE.skyDuskHor),
    sunDisc: new THREE.Color('#ffb866'),
    fogColor: new THREE.Color('#a45658'),
    fogNear: 210,
    fogFar: 820,
    sunColor: new THREE.Color('#ffa258'),
    sunIntensity: 1.75,
    sunPos: new THREE.Vector3(-185, 58, -120),
    hemiSky: new THREE.Color('#8e5a9e'),
    hemiGround: new THREE.Color('#b8543c'),
    hemiIntensity: 1.05,
    rimColor: new THREE.Color('#ff8e3c'),
    rimIntensity: 1.38,
    rimPos: new THREE.Vector3(-180, 42, -135),
  },
};

export function createStageAtmosphere(canvas) {
  const disposables = [];

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true,
  });
  // NoToneMapping + sRGB 直出保障宫崎骏赛璐璐明快固有色不被 ACES 压灰
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.info.autoReset = false;

  const scene = new THREE.Scene();
  const fog = new THREE.Fog('#b8def4', 240, 860);
  scene.fog = fog;

  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.5, 1100);
  camera.position.set(0, 18, 22);

  // 常驻 6 光源池（永不增删，杜绝运行时 Shader 重编译掉帧）
  const sunLight = new THREE.DirectionalLight('#fff4de', 1.95);
  sunLight.position.copy(ATMOSPHERE_PRESETS.day.sunPos);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 20;
  sunLight.shadow.camera.far = 420;
  const sExtent = 78;
  sunLight.shadow.camera.left = -sExtent;
  sunLight.shadow.camera.right = sExtent;
  sunLight.shadow.camera.top = sExtent;
  sunLight.shadow.camera.bottom = -sExtent;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.04;
  scene.add(sunLight);
  scene.add(sunLight.target);

  const hemiLight = new THREE.HemisphereLight('#bce4fc', '#e6c28a', 1.15);
  scene.add(hemiLight);

  const rimLight = new THREE.DirectionalLight('#ffe2a8', 0.32);
  rimLight.position.copy(ATMOSPHERE_PRESETS.day.rimPos);
  scene.add(rimLight);
  scene.add(rimLight.target);

  // 3 槽常驻爆炸闪光点光源（闲置强度保持 0.0001 且移至地下，锁死着色器 NUM_POINT_LIGHTS=3）
  const flashPool = [];
  for (let i = 0; i < 3; i++) {
    const pt = new THREE.PointLight('#ff9d3b', 0.0001, 56, 1.6);
    pt.position.set(0, -500, 0);
    scene.add(pt);
    flashPool.push({ light: pt, intensity: 0.0001, life: 0, maxLife: 0.25 });
  }
  let flashCursor = 0;

  // 显示空间直出晴空/黄昏穹顶（toneMapped:false + fog:false，原样输出 sRGB 渐变绝不发灰）
  const skyUniforms = {
    uTopColor: { value: ATMOSPHERE_PRESETS.day.skyTop.clone() },
    uMidColor: { value: ATMOSPHERE_PRESETS.day.skyMid.clone() },
    uHorColor: { value: ATMOSPHERE_PRESETS.day.skyHor.clone() },
    uSunDir: { value: ATMOSPHERE_PRESETS.day.sunPos.clone().normalize() },
    uSunDiscColor: { value: ATMOSPHERE_PRESETS.day.sunDisc.clone() },
    uDuskMix: { value: 0.0 },
  };
  const skyGeo = new THREE.SphereGeometry(760, 28, 18);
  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    toneMapped: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTopColor;
      uniform vec3 uMidColor;
      uniform vec3 uHorColor;
      uniform vec3 uSunDir;
      uniform vec3 uSunDiscColor;
      uniform float uDuskMix;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);
        // 三段显示空间 sRGB 晴空/红霞渐变（绕过线性色调映射压灰）
        vec3 lowToMid = mix(uHorColor, uMidColor, smoothstep(0.0, 0.28, h));
        vec3 col = mix(lowToMid, uTopColor, smoothstep(0.22, 0.88, h));
        // 地平线以下柔和衔接海天雾色
        float below = smoothstep(0.0, -0.18, d.y);
        col = mix(col, uHorColor * mix(0.86, 0.72, uDuskMix), below);
        // 动漫风清晰圆日与柔和暖光晕
        float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
        float sunHalo = pow(sunDot, mix(14.0, 8.0, uDuskMix)) * mix(0.32, 0.52, uDuskMix);
        float sunCore = smoothstep(0.9965, 0.9988, sunDot);
        col = clamp(col + uSunDiscColor * (sunHalo + sunCore * 0.85), 0.0, 1.0);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.frustumCulled = false;
  skyMesh.renderOrder = -10;
  scene.add(skyMesh);
  disposables.push(skyGeo, skyMat);

  let targetDusk = 0;
  let currentDusk = 0;
  let dprScale = clamp(window.devicePixelRatio || 1, 1.0, 1.5);
  let frameTimeEma = 16.6;
  let frameCounter = 0;
  let width = 1280;
  let height = 720;

  const _tmpSunPos = new THREE.Vector3();
  const _tmpRimPos = new THREE.Vector3();
  const _shadowOffset = new THREE.Vector3();

  function applyAtmosphereMix(mixVal) {
    const day = ATMOSPHERE_PRESETS.day;
    const dusk = ATMOSPHERE_PRESETS.dusk;
    skyUniforms.uTopColor.value.copy(day.skyTop).lerp(dusk.skyTop, mixVal);
    skyUniforms.uMidColor.value.copy(day.skyMid).lerp(dusk.skyMid, mixVal);
    skyUniforms.uHorColor.value.copy(day.skyHor).lerp(dusk.skyHor, mixVal);
    skyUniforms.uSunDiscColor.value.copy(day.sunDisc).lerp(dusk.sunDisc, mixVal);
    skyUniforms.uDuskMix.value = mixVal;

    fog.color.copy(day.fogColor).lerp(dusk.fogColor, mixVal);
    fog.near = lerp(day.fogNear, dusk.fogNear, mixVal);
    fog.far = lerp(day.fogFar, dusk.fogFar, mixVal);

    sunLight.color.copy(day.sunColor).lerp(dusk.sunColor, mixVal);
    sunLight.intensity = lerp(day.sunIntensity, dusk.sunIntensity, mixVal);
    _tmpSunPos.copy(day.sunPos).lerp(dusk.sunPos, mixVal);
    skyUniforms.uSunDir.value.copy(_tmpSunPos).normalize();

    hemiLight.color.copy(day.hemiSky).lerp(dusk.hemiSky, mixVal);
    hemiLight.groundColor.copy(day.hemiGround).lerp(dusk.hemiGround, mixVal);
    hemiLight.intensity = lerp(day.hemiIntensity, dusk.hemiIntensity, mixVal);

    rimLight.color.copy(day.rimColor).lerp(dusk.rimColor, mixVal);
    rimLight.intensity = lerp(day.rimIntensity, dusk.rimIntensity, mixVal);
    _tmpRimPos.copy(day.rimPos).lerp(dusk.rimPos, mixVal);
  }

  function setAtmosphere(mode, immediate = false) {
    targetDusk = mode === 'dusk' ? 1.0 : 0.0;
    if (immediate) {
      currentDusk = targetDusk;
      applyAtmosphereMix(currentDusk);
    }
  }

  function triggerExplosionFlash(x, y, z, strength = 1.0) {
    const slot = flashPool[flashCursor];
    flashCursor = (flashCursor + 1) % flashPool.length;
    slot.light.position.set(x, y, z);
    slot.intensity = clamp(18.0 * strength, 6.0, 34.0);
    slot.maxLife = 0.24;
    slot.life = slot.maxLife;
    slot.light.intensity = slot.intensity;
  }

  function clearFlashes() {
    for (let i = 0; i < flashPool.length; i++) {
      flashPool[i].life = 0;
      flashPool[i].light.intensity = 0.0001;
      flashPool[i].light.position.set(0, -500, 0);
    }
  }

  function resize(w, h) {
    width = Math.max(1, Math.round(w));
    height = Math.max(1, Math.round(h));
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(dprScale);
    renderer.setSize(width, height, false);
  }

  function update(dt, focusPos) {
    // 平滑插值晴空 ↔ 黄昏双氛围
    if (Math.abs(currentDusk - targetDusk) > 0.001) {
      currentDusk = expDamp(currentDusk, targetDusk, 4.5, dt);
      applyAtmosphereMix(currentDusk);
    }

    // 天空穹顶紧随相机中心
    skyMesh.position.copy(camera.position);

    // 爆炸闪光点光源按 dt 指数衰减归位
    for (let i = 0; i < flashPool.length; i++) {
      const f = flashPool[i];
      if (f.life > 0) {
        f.life = Math.max(0, f.life - dt);
        const ratio = f.life / f.maxLife;
        f.light.intensity = Math.max(0.0001, f.intensity * ratio * ratio);
        if (f.life <= 0) {
          f.light.position.set(0, -500, 0);
        }
      }
    }

    // 主日光与逆光轮廓灯围绕聚焦点跟踪（阴影视锥每 2 帧刷新降开销）
    if (focusPos) {
      _shadowOffset.copy(_tmpSunPos);
      sunLight.target.position.set(focusPos.x, focusPos.y, focusPos.z);
      sunLight.position.set(
        focusPos.x + _shadowOffset.x,
        focusPos.y + _shadowOffset.y,
        focusPos.z + _shadowOffset.z,
      );
      rimLight.target.position.set(focusPos.x, focusPos.y, focusPos.z);
      rimLight.position.set(
        focusPos.x + _tmpRimPos.x,
        focusPos.y + _tmpRimPos.y,
        focusPos.z + _tmpRimPos.z,
      );
    }
  }

  /** 自适应 DPR 调控（仅在帧耗持续偏高/充裕时微调，防止频繁 resize 闪烁） */
  function adjustDpr(frameMs) {
    frameTimeEma = frameTimeEma * 0.94 + clamp(frameMs, 2, 60) * 0.06;
    if (frameCounter % 90 !== 0) return;
    const maxDpr = clamp(window.devicePixelRatio || 1, 1.0, 1.6);
    let nextDpr = dprScale;
    if (frameTimeEma > 21.5 && dprScale > 1.0) {
      nextDpr = Math.max(1.0, +(dprScale - 0.15).toFixed(2));
    } else if (frameTimeEma < 12.0 && dprScale < maxDpr) {
      nextDpr = Math.min(maxDpr, +(dprScale + 0.1).toFixed(2));
    }
    if (Math.abs(nextDpr - dprScale) >= 0.08) {
      dprScale = nextDpr;
      renderer.setPixelRatio(dprScale);
      renderer.setSize(width, height, false);
    }
  }

  function render(forceShadow = false) {
    frameCounter += 1;
    // 隔帧更新太阳实时软阴影（单帧定格或首帧强制刷新）
    renderer.shadowMap.needsUpdate = forceShadow || frameCounter % 2 === 1;
    renderer.info.reset();
    renderer.render(scene, camera);
    return renderer.info.render.calls;
  }

  /** 启动一次性全管线 PSO 预热：遍历显隐全部注册网格并编译着色器 */
  function warmupPipeline(warmupTargets = []) {
    const savedVis = [];
    for (let i = 0; i < warmupTargets.length; i++) {
      const obj = warmupTargets[i];
      if (!obj) continue;
      savedVis.push([obj, obj.visible]);
      obj.visible = true;
    }
    renderer.shadowMap.needsUpdate = true;
    renderer.compile(scene, camera);
    renderer.info.reset();
    renderer.render(scene, camera);
    for (let i = 0; i < savedVis.length; i++) {
      savedVis[i][0].visible = savedVis[i][1];
    }
  }

  function getDuskMix() {
    return currentDusk;
  }

  function getSunDirection(outVec) {
    return outVec.copy(skyUniforms.uSunDir.value);
  }

  function dispose() {
    for (const d of disposables) d.dispose();
    renderer.dispose();
  }

  applyAtmosphereMix(0);

  return {
    renderer,
    scene,
    camera,
    sunLight,
    hemiLight,
    rimLight,
    setAtmosphere,
    getDuskMix,
    getSunDirection,
    triggerExplosionFlash,
    clearFlashes,
    resize,
    update,
    adjustDpr,
    render,
    warmupPipeline,
    dispose,
  };
}
