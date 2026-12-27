/**
 * L1 舞台渲染器、显示空间晴空/黄昏穹顶、硬边动漫太阳与常驻光源同步系统
 * 职责边界：硬件 MSAA 单向直出 WebGLRenderer（preserveDrawingBuffer: true、NoToneMapping 防晴空发灰、
 * renderer.info.autoReset=false 帧首清零真实 DC）、显示空间 sRGB 晴空（天青 #2478CC→#4AA8E8→#BFE6F6）与黄昏红霞直出、
 * 硬边圆日与双同心光环、驱动全场景赛璐璐共享 Uniform、父链穿透 PSO 预热与完整阴影贴图释放。
 */
import * as THREE from 'three';
import { clamp, expDamp, lerp } from './skyMath.js';
import { createCelSharedUniforms, SKY_PALETTE } from './nprPipeline.js';

const ATMOSPHERE_PRESETS = {
  day: {
    skyTop: new THREE.Color(SKY_PALETTE.skyDayTop),
    skyMid: new THREE.Color(SKY_PALETTE.skyDayMid),
    skyHor: new THREE.Color(SKY_PALETTE.skyDayHor),
    sunDisc: new THREE.Color('#fff7d0'),
    sunRing: new THREE.Color('#ffe89e'),
    fogColor: new THREE.Color(SKY_PALETTE.skyDayHor),
    fogNear: 230,
    fogFar: 820,
    sunColor: new THREE.Color('#fff5de'),
    sunPos: new THREE.Vector3(145, 195, 110),
    rimStrength: 0.08,
  },
  dusk: {
    skyTop: new THREE.Color(SKY_PALETTE.skyDuskTop),
    skyMid: new THREE.Color(SKY_PALETTE.skyDuskMid),
    skyHor: new THREE.Color(SKY_PALETTE.skyDuskHor),
    sunDisc: new THREE.Color('#ffe7a0'),
    sunRing: new THREE.Color('#ff8a2e'),
    sunOuter: new THREE.Color('#d9432a'),
    fogColor: new THREE.Color('#e06c3c'),
    fogNear: 195,
    fogFar: 760,
    sunColor: new THREE.Color('#ffad60'),
    sunPos: new THREE.Vector3(-148, 28, -180),
    rimStrength: 1.05,
  },
};

export function createStageAtmosphere(canvas) {
  const disposables = [];
  const celUniforms = createCelSharedUniforms();

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true,
  });
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = false;
  renderer.info.autoReset = false;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.5, 1150);
  camera.position.set(0, 18, 22);

  // 常驻 2 槽爆炸动态闪光池（写入共享 Uniform，零 Shader 重编译）
  const flashPool = [
    { pos: celUniforms.uFlashPos0.value, intRef: celUniforms.uFlashInt0, peak: 0, life: 0, maxLife: 0.25 },
    { pos: celUniforms.uFlashPos1.value, intRef: celUniforms.uFlashInt1, peak: 0, life: 0, maxLife: 0.25 },
  ];
  let flashCursor = 0;

  // 显示空间直出晴空/黄昏穹顶 + 屏幕空间宽高比校正正圆硬边三环动漫太阳（任何 FOV 与画幅边缘均零椭圆变形）
  const skyUniforms = {
    uTopColor: { value: ATMOSPHERE_PRESETS.day.skyTop.clone() },
    uMidColor: { value: ATMOSPHERE_PRESETS.day.skyMid.clone() },
    uHorColor: { value: ATMOSPHERE_PRESETS.day.skyHor.clone() },
    uSunNdc: { value: new THREE.Vector3(0, 0, -1) },
    uAspect: { value: 16 / 9 },
    uSunDiscColor: { value: ATMOSPHERE_PRESETS.day.sunDisc.clone() },
    uSunRingColor: { value: ATMOSPHERE_PRESETS.day.sunRing.clone() },
    uSunOuterColor: { value: new THREE.Color('#ffe08a') },
    uDuskMix: celUniforms.uDuskMix,
  };
  const skyGeo = new THREE.SphereGeometry(820, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    toneMapped: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      varying vec4 vClipPos;
      void main() {
        vDir = normalize(position);
        vec4 cp = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        vClipPos = cp;
        gl_Position = cp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTopColor;
      uniform vec3 uMidColor;
      uniform vec3 uHorColor;
      uniform vec3 uSunNdc;
      uniform float uAspect;
      uniform vec3 uSunDiscColor;
      uniform vec3 uSunRingColor;
      uniform vec3 uSunOuterColor;
      uniform float uDuskMix;
      varying vec3 vDir;
      varying vec4 vClipPos;
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);
        vec3 lowToMid = mix(uHorColor, uMidColor, smoothstep(0.0, 0.24, h));
        vec3 col = mix(lowToMid, uTopColor, smoothstep(0.16, 0.56, h));
        // 地平线以下无缝衔接天海过渡色（彻底消除灰白断带）
        float below = smoothstep(0.0, -0.16, d.y);
        col = mix(col, uHorColor, below);

        // 屏幕空间宽高比校正正圆硬切三环太阳（1:1 绝对正圆，三环全用硬切 step 零软糊晕）
        if (uSunNdc.z > 0.0 && d.y > -0.02) {
          vec2 ndc = vClipPos.xy / max(0.0001, vClipPos.w);
          vec2 delta = (ndc - uSunNdc.xy) * vec2(uAspect, 1.0);
          float r = length(delta);
          float rCore = mix(0.068, 0.112, uDuskMix);
          float rMid = mix(0.110, 0.178, uDuskMix);
          float rOut = mix(0.158, 0.252, uDuskMix);

          float mOut = step(r, rOut);
          float mMid = step(r, rMid);
          float mCore = step(r, rCore);

          float outAlpha = mix(0.22, 0.36, uDuskMix);
          float midAlpha = mix(0.42, 0.66, uDuskMix);
          col = mix(col, uSunOuterColor, mOut * (1.0 - mMid) * outAlpha);
          col = mix(col, uSunRingColor, mMid * (1.0 - mCore) * midAlpha);
          col = mix(col, uSunDiscColor, mCore);
        }

        gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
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
  const _sunProj = new THREE.Vector3();
  const _daySunOuter = new THREE.Color('#ffe08a');

  function applyAtmosphereMix(mixVal) {
    const day = ATMOSPHERE_PRESETS.day;
    const dusk = ATMOSPHERE_PRESETS.dusk;
    skyUniforms.uTopColor.value.copy(day.skyTop).lerp(dusk.skyTop, mixVal);
    skyUniforms.uMidColor.value.copy(day.skyMid).lerp(dusk.skyMid, mixVal);
    skyUniforms.uHorColor.value.copy(day.skyHor).lerp(dusk.skyHor, mixVal);
    skyUniforms.uSunDiscColor.value.copy(day.sunDisc).lerp(dusk.sunDisc, mixVal);
    skyUniforms.uSunRingColor.value.copy(day.sunRing).lerp(dusk.sunRing, mixVal);
    skyUniforms.uSunOuterColor.value.copy(_daySunOuter).lerp(dusk.sunOuter, mixVal);

    celUniforms.uDuskMix.value = mixVal;
    celUniforms.uFogColor.value.copy(day.fogColor).lerp(dusk.fogColor, mixVal);
    celUniforms.uFogNear.value = lerp(day.fogNear, dusk.fogNear, mixVal);
    celUniforms.uFogFar.value = lerp(day.fogFar, dusk.fogFar, mixVal);
    celUniforms.uSunColor.value.copy(day.sunColor).lerp(dusk.sunColor, mixVal);
    celUniforms.uRimStrength.value = lerp(day.rimStrength, dusk.rimStrength, mixVal);

    _tmpSunPos.copy(day.sunPos).lerp(dusk.sunPos, mixVal);
    celUniforms.uSunDir.value.copy(_tmpSunPos).normalize();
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
    slot.pos.set(x, y, z);
    slot.peak = clamp(1.35 * strength, 0.5, 2.2);
    slot.maxLife = 0.24;
    slot.life = slot.maxLife;
    slot.intRef.value = slot.peak;
  }

  function clearFlashes() {
    for (let i = 0; i < flashPool.length; i++) {
      flashPool[i].life = 0;
      flashPool[i].intRef.value = 0;
      flashPool[i].pos.set(0, -500, 0);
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

  function update(dt, elapsedSec) {
    celUniforms.uTime.value = elapsedSec;
    if (Math.abs(currentDusk - targetDusk) > 0.001) {
      currentDusk = expDamp(currentDusk, targetDusk, 4.5, dt);
      applyAtmosphereMix(currentDusk);
    }
    skyMesh.position.copy(camera.position);

    for (let i = 0; i < flashPool.length; i++) {
      const f = flashPool[i];
      if (f.life > 0) {
        f.life = Math.max(0, f.life - dt);
        const r = f.life / f.maxLife;
        f.intRef.value = f.peak * r * r;
        if (f.life <= 0) f.pos.set(0, -500, 0);
      }
    }
  }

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

  function render() {
    frameCounter += 1;
    // 每帧按当前激活机位（含测试/机库/追尾）精确投影太阳屏幕中心，保证正圆零变形
    camera.updateMatrixWorld();
    _sunProj.copy(camera.position).addScaledVector(celUniforms.uSunDir.value, 600).project(camera);
    skyUniforms.uSunNdc.value.set(_sunProj.x, _sunProj.y, _sunProj.z < 1.0 ? 1.0 : -1.0);
    skyUniforms.uAspect.value = camera.aspect || 1.777;
    renderer.info.reset();
    renderer.render(scene, camera);
    return renderer.info.render.calls;
  }

  /** 启动一次性全管线 PSO 预热：穿透开启目标及其全部隐藏父祖先链，编译并预渲染一帧后原样恢复 */
  function warmupPipeline(warmupTargets = []) {
    const saved = new Map();
    const markVisibleWithAncestors = (node) => {
      let cur = node;
      while (cur && cur !== scene) {
        if (!saved.has(cur)) saved.set(cur, cur.visible);
        cur.visible = true;
        cur = cur.parent;
      }
    };
    for (let i = 0; i < warmupTargets.length; i++) {
      if (warmupTargets[i]) markVisibleWithAncestors(warmupTargets[i]);
    }
    renderer.compile(scene, camera);
    renderer.info.reset();
    renderer.render(scene, camera);
    for (const [node, vis] of saved.entries()) {
      node.visible = vis;
    }
  }

  function getDuskMix() {
    return currentDusk;
  }

  function getSunDirection(outVec) {
    return outVec.copy(celUniforms.uSunDir.value);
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
    celUniforms,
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
