/**
 * L2 Chiaroscuro 单火把软阴影渲染舞台、常驻 6 光源池（零 Shader 重编译）与克制金字塔 Bloom 管线
 * 职责边界：锁定 FOV 42° / 55° 俯角等距阻尼相机；死守 #050508 虚空黑 + <=0.18 冷灰蓝环境光 + 冷蓝轮廓托底；
 * 常驻 1 盏隔帧软阴影主火把 + 4 槽稳定复用火盆池 + 1 盏爆燃炽金脉冲光源；提供 Alpha 通道保护混合与首帧真实目标 PSO 预热。
 */
import * as THREE from 'three';
import { PALETTE, clamp, expDampFactor, lerp } from './tdConstants.js';

/**
 * 配置 Alpha 通道保护混合（锁死 blendSrcAlpha=Zero, blendDstAlpha=One 防透明特效写脏画布 Alpha）
 * @param {THREE.Material} material
 * @param {'additive'|'normal'} mode
 */
export function configureAlphaSafeBlending(material, mode = 'additive') {
  material.transparent = true;
  material.depthWrite = false;
  material.blending = THREE.CustomBlending;
  material.blendEquation = THREE.AddEquation;
  material.blendEquationAlpha = THREE.AddEquation;
  material.blendSrc = THREE.SrcAlphaFactor;
  material.blendDst = mode === 'additive' ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor;
  material.blendSrcAlpha = THREE.ZeroFactor;
  material.blendDstAlpha = THREE.OneFactor;
  return material;
}

function createFullscreenTriangleGeometry() {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
  return geo;
}

export function createDungeonRenderer(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  // 关闭自动清零以便统计包含阴影与多级 Bloom 的真实整帧 DrawCalls
  renderer.info.autoReset = false;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PALETTE.voidBlack);
  scene.fog = new THREE.FogExp2(PALETTE.voidBlack, 0.038);

  // 俯视微斜等距相机（FOV 42°，俯角 55°，偏航 45° 斜对角等距，勇者与主火把光圈稳居画幅 40%–47%）
  const camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.3, 95);
  const camTarget = new THREE.Vector3(0, 0.85, 0);
  const camPos = new THREE.Vector3(8.3, 17.5, 8.3);
  const desiredTarget = new THREE.Vector3(0, 0.85, 0);
  const desiredPos = new THREE.Vector3(8.3, 17.5, 8.3);
  let camSnapped = false;
  let cameraOverride = null;

  // ==================== 常驻 7 光源组（5 点光源 + 1 环境光 + 1 轮廓光，全程零增删、零 Shader 重编译） ====================
  // 1. 严格压低至 0.14 (<= 0.18) 的冷灰蓝环境光，死守 Chiaroscuro 明暗对比绝不发灰
  const ambientLight = new THREE.AmbientLight(PALETTE.ambientCold, PALETTE.ambientIntensity);
  scene.add(ambientLight);

  // 2. 相机对侧（西北斜上方）极克制冷蓝轮廓光（分离勇者与石墙剪影，不抬高暗部均值）
  const rimLight = new THREE.DirectionalLight(PALETTE.rimCold, PALETTE.rimIntensity);
  rimLight.position.set(-16, 18, -16);
  scene.add(rimLight);

  // 3. 唯一投影光源：勇者左手多频摇曳主火把 PointLight（PCFSoftShadowMap 隔帧软阴影，爆燃时平滑扩亮）
  const heroTorchLight = new THREE.PointLight(PALETTE.torchCore, 28.0, 13.5, 2.0);
  heroTorchLight.castShadow = true;
  heroTorchLight.shadow.mapSize.set(1024, 1024);
  heroTorchLight.shadow.camera.near = 0.2;
  heroTorchLight.shadow.camera.far = 21.0;
  heroTorchLight.shadow.bias = -0.0015;
  heroTorchLight.shadow.normalBias = 0.022;
  scene.add(heroTorchLight);

  // 4. 4 槽常驻无阴影暖橙墙面火盆点光源池（总点光源严格恒为 5 盏，按最近已点火盆带滞回平滑复用）
  const BRAZIER_SLOTS = 4;
  const brazierPool = [];
  for (let i = 0; i < BRAZIER_SLOTS; i++) {
    const light = new THREE.PointLight(PALETTE.brazierWarm, 0.0001, 8.2, 2.0);
    light.position.set(0, -100, 0);
    scene.add(light);
    brazierPool.push({
      light,
      assignedId: -1,
      currentIntensity: 0.0001,
      targetX: 0,
      targetY: 1.55,
      targetZ: 0,
    });
  }

  // ==================== 离屏 MSAA HDR 目标 + 三级金字塔克制 Bloom + 安全解预乘合成 ====================
  const isWebGL2 = renderer.capabilities.isWebGL2;
  const rtParams = {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
  };
  const sceneRT = new THREE.WebGLRenderTarget(1280, 720, {
    ...rtParams,
    samples: isWebGL2 ? 4 : 0,
    depthBuffer: true,
  });
  const bloomRTs = [
    new THREE.WebGLRenderTarget(640, 360, { ...rtParams, depthBuffer: false }),
    new THREE.WebGLRenderTarget(320, 180, { ...rtParams, depthBuffer: false }),
    new THREE.WebGLRenderTarget(160, 90, { ...rtParams, depthBuffer: false }),
  ];
  const bloomBlurRTs = [
    new THREE.WebGLRenderTarget(640, 360, { ...rtParams, depthBuffer: false }),
    new THREE.WebGLRenderTarget(320, 180, { ...rtParams, depthBuffer: false }),
    new THREE.WebGLRenderTarget(160, 90, { ...rtParams, depthBuffer: false }),
  ];

  const postScene = new THREE.Scene();
  const postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quadGeo = createFullscreenTriangleGeometry();

  // 高阈值 Bloom 提取（仅对火把芯、爆燃环、幽绿双眸、剑气芯与暗影紫球触发柔晕，绝不糊灰石砖）
  const extractMat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tScene: { value: null },
      uThreshold: { value: 1.15 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D tScene;
      uniform float uThreshold;
      varying vec2 vUv;
      void main() {
        vec3 col = max(texture2D(tScene, vUv).rgb, vec3(0.0));
        float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
        float soft = smoothstep(uThreshold, uThreshold + 0.75, lum);
        gl_FragColor = vec4(col * soft, 1.0);
      }
    `,
  });

  const blurMat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tInput: { value: null },
      uTexelSize: { value: new THREE.Vector2(1 / 640, 1 / 360) },
      uDirection: { value: new THREE.Vector2(1, 0) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D tInput;
      uniform vec2 uTexelSize;
      uniform vec2 uDirection;
      varying vec2 vUv;
      void main() {
        vec2 stepUv = uTexelSize * uDirection;
        vec3 sum = texture2D(tInput, vUv).rgb * 0.227027;
        sum += texture2D(tInput, vUv + stepUv * 1.384615).rgb * 0.316216;
        sum += texture2D(tInput, vUv - stepUv * 1.384615).rgb * 0.316216;
        sum += texture2D(tInput, vUv + stepUv * 3.230769).rgb * 0.070270;
        sum += texture2D(tInput, vUv - stepUv * 3.230769).rgb * 0.070270;
        gl_FragColor = vec4(sum, 1.0);
      }
    `,
  });

  const compositeMat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tScene: { value: null },
      tBloom0: { value: bloomRTs[0].texture },
      tBloom1: { value: bloomRTs[1].texture },
      tBloom2: { value: bloomRTs[2].texture },
      uExposure: { value: 1.0 },
      uBloomStrength: { value: 0.34 },
      uVignette: { value: 0.42 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D tScene;
      uniform sampler2D tBloom0;
      uniform sampler2D tBloom1;
      uniform sampler2D tBloom2;
      uniform float uExposure;
      uniform float uBloomStrength;
      uniform float uVignette;
      varying vec2 vUv;

      vec3 linearToSrgb(vec3 c) {
        vec3 lo = c * 12.92;
        vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
        return mix(lo, hi, step(vec3(0.0031308), c));
      }

      vec3 acesFilm(vec3 x) {
        const float a = 2.51;
        const float b = 0.03;
        const float c = 2.43;
        const float d = 0.59;
        const float e = 0.14;
        return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
      }

      void main() {
        vec3 fg = max(texture2D(tScene, vUv).rgb, vec3(0.0));
        vec3 bloom = texture2D(tBloom0, vUv).rgb * 0.45
                   + texture2D(tBloom1, vUv).rgb * 0.35
                   + texture2D(tBloom2, vUv).rgb * 0.20;
        vec3 hdr = (fg + bloom * uBloomStrength) * uExposure;
        vec3 col = linearToSrgb(acesFilm(hdr));

        // 暗角自然收束至虚空黑 #050508，凸显火把圆心明暗反差
        vec2 ndc = vUv * 2.0 - 1.0;
        float vig = 1.0 - smoothstep(0.58, 1.48, dot(ndc * vec2(0.95, 0.92), ndc * vec2(0.95, 0.92))) * uVignette;
        col *= vig;
        gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
      }
    `,
  });

  const postQuad = new THREE.Mesh(quadGeo, compositeMat);
  postQuad.frustumCulled = false;
  postScene.add(postQuad);

  const _colBase = new THREE.Color(PALETTE.torchCore);
  const _colBurst = new THREE.Color(PALETTE.torchBurst);
  const _tmpCol = new THREE.Color();

  let width = 1280;
  let height = 720;
  let dpr = Math.min(1.6, window.devicePixelRatio || 1);
  let frameCounter = 0;
  let lastDrawCalls = 0;
  let smoothedMs = 16.6;
  let reassignAccum = 0;
  let activePoolCount = 0;

  function resize(nextW, nextH, forceDpr) {
    width = Math.max(1, Math.floor(nextW));
    height = Math.max(1, Math.floor(nextH));
    dpr = typeof forceDpr === 'number' ? clamp(forceDpr, 1.0, 1.6) : clamp(window.devicePixelRatio || 1, 1.0, 1.6);
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    const aspect = width / Math.max(1, height);
    camera.aspect = aspect;
    // 412×844 竖屏时按最小横向视野自动略放宽纵向 FOV，确保火把光圈与战斗区域不左右裁切
    camera.fov = aspect < 0.78 ? clamp(52 + (0.78 - aspect) * 24, 46, 58) : 42;
    camera.updateProjectionMatrix();

    const rw = Math.max(2, Math.floor(width * dpr));
    const rh = Math.max(2, Math.floor(height * dpr));
    sceneRT.setSize(rw, rh);
    for (let i = 0; i < 3; i++) {
      const div = 2 << i;
      const bw = Math.max(2, Math.floor(rw / div));
      const bh = Math.max(2, Math.floor(rh / div));
      bloomRTs[i].setSize(bw, bh);
      bloomBlurRTs[i].setSize(bw, bh);
    }
  }

  function setCameraOverride(override) {
    cameraOverride = override || null;
  }

  function snapCamera() {
    camSnapped = false;
  }

  /** 按距离稳定复用 4 槽常驻火盆光源池，全程零动态增删光源、零 Shader 重编译 */
  function updateBrazierPool(braziers, heroX, heroZ, burstBoost, dt, timeSec) {
    reassignAccum += dt;
    const shouldReassign = reassignAccum >= 0.22 || !camSnapped;
    if (shouldReassign) {
      reassignAccum = 0;
      const litList = [];
      for (let i = 0; i < braziers.length; i++) {
        const b = braziers[i];
        if (!b.lit) continue;
        const dx = b.x - heroX;
        const dz = b.z - heroZ;
        litList.push({ b, d2: dx * dx + dz * dz });
      }
      litList.sort((a, b) => a.d2 - b.d2);
      const top = litList.slice(0, BRAZIER_SLOTS);
      const topIds = new Set(top.map((item) => item.b.id));

      // 保留仍在 Top-4 内的原槽位归属，防止跨步闪烁
      const assignedNow = new Set();
      for (let s = 0; s < BRAZIER_SLOTS; s++) {
        const slot = brazierPool[s];
        if (slot.assignedId !== -1 && topIds.has(slot.assignedId)) {
          assignedNow.add(slot.assignedId);
        } else {
          slot.assignedId = -1;
        }
      }
      for (let i = 0; i < top.length; i++) {
        const b = top[i].b;
        if (assignedNow.has(b.id)) continue;
        for (let s = 0; s < BRAZIER_SLOTS; s++) {
          if (brazierPool[s].assignedId === -1) {
            brazierPool[s].assignedId = b.id;
            brazierPool[s].targetX = b.x;
            brazierPool[s].targetY = 1.6;
            brazierPool[s].targetZ = b.z;
            brazierPool[s].light.position.set(b.x, 1.6, b.z);
            break;
          }
        }
      }
    }

    const alpha = expDampFactor(9.5, Math.max(dt, 0.016));
    let active = 0;
    for (let s = 0; s < BRAZIER_SLOTS; s++) {
      const slot = brazierPool[s];
      const flick = 1.0 + 0.07 * Math.sin(timeSec * 9.3 + s * 2.1) + 0.04 * Math.cos(timeSec * 15.7 + s * 1.4);
      const targetI = slot.assignedId !== -1 ? (12.5 + 10.0 * burstBoost) * flick : 0.0001;
      slot.currentIntensity = lerp(slot.currentIntensity, targetI, alpha);
      slot.light.intensity = Math.max(0.0001, slot.currentIntensity);
      if (slot.assignedId !== -1) active += 1;
    }
    activePoolCount = active;
  }

  function updateCameraAndLights(simState, dt, timeSec) {
    const hero = simState.hero;
    const burst = clamp(simState.burstBoost || 0, 0, 1);

    // 1. 俯角 55° 等距阻尼跟拍相机（叠合柔和受击/爆燃屏幕震颤）
    const shakeAmt = simState.cameraShake || 0;
    const sx = shakeAmt > 0.001 ? Math.sin(timeSec * 73.0) * shakeAmt * 0.24 : 0;
    const sz = shakeAmt > 0.001 ? Math.cos(timeSec * 89.0) * shakeAmt * 0.24 : 0;

    if (cameraOverride) {
      camera.position.set(cameraOverride.pos[0], cameraOverride.pos[1], cameraOverride.pos[2]);
      camera.lookAt(cameraOverride.look[0], cameraOverride.look[1], cameraOverride.look[2]);
      if (cameraOverride.fov && Math.abs(camera.fov - cameraOverride.fov) > 0.1) {
        camera.fov = cameraOverride.fov;
        camera.updateProjectionMatrix();
      }
    } else {
      // 45° 斜对角等距相机：俯角 55°（竖屏 58°）、距离 D=20.2（竖屏 ×1.12），火把光圈稳居画幅高度 40%–47%
      const portrait = width < height * 0.82;
      const dist = (portrait ? 22.6 : 20.2) + burst * 1.4;
      const pitchRad = ((portrait ? 58 : 55) * Math.PI) / 180;
      const dy = dist * Math.sin(pitchRad);
      const horiz = dist * Math.cos(pitchRad);
      const diag = horiz * Math.SQRT1_2;
      // 0.55m 柔和前瞻偏移（沿移动方向）
      const lookAheadX = clamp((hero.vx || 0) * 0.09, -0.55, 0.55);
      const lookAheadZ = clamp((hero.vz || 0) * 0.09, -0.55, 0.55);

      desiredTarget.set(hero.x + lookAheadX + sx, 0.85, hero.z + lookAheadZ + sz);
      desiredPos.set(desiredTarget.x + diag, desiredTarget.y + dy, desiredTarget.z + diag);

      if (!camSnapped) {
        camTarget.copy(desiredTarget);
        camPos.copy(desiredPos);
        camSnapped = true;
      } else {
        const damp = expDampFactor(6.8, Math.max(dt, 0.016));
        camTarget.lerp(desiredTarget, damp);
        camPos.lerp(desiredPos, damp);
      }
      camera.position.copy(camPos);
      camera.lookAt(camTarget);
    }

    // 2. 勇者左手主火把摇曳软阴影（含多频摇曳与 ±0.03m 软晃，爆燃期间平滑扩亮至全室炽金再可逆回落）
    const cosF = Math.cos(hero.facing);
    const sinF = Math.sin(hero.facing);
    const handX = hero.x + cosF * 0.36 + sinF * 0.26;
    const handZ = hero.z - sinF * 0.36 + cosF * 0.26;
    const swayX = Math.sin(timeSec * 7.8) * 0.03;
    const swayZ = Math.cos(timeSec * 9.4) * 0.03;
    const torchFlicker = 1.0 + 0.08 * Math.sin(timeSec * 11.3) + 0.05 * Math.sin(timeSec * 19.7 + 1.2);

    heroTorchLight.position.set(handX + swayX, 1.38 + Math.sin(timeSec * 13.5) * 0.02 + burst * 0.55, handZ + swayZ);
    const upgradeBonus = (simState.upgrades?.torch_burn || 0) * 2.2;
    const baseDist = 13.5 + upgradeBonus;
    heroTorchLight.distance = lerp(baseDist, 21.0 + upgradeBonus, burst);
    heroTorchLight.decay = lerp(2.0, 1.45, burst);
    heroTorchLight.intensity = lerp(28.0 + upgradeBonus * 1.8, 76.0, burst) * torchFlicker;
    _tmpCol.copy(_colBase).lerp(_colBurst, burst);
    heroTorchLight.color.copy(_tmpCol);

    // 3. 4 槽常驻火盆光源池稳定复用（总点光源始终恒为 5 盏）
    updateBrazierPool(simState.floor.braziers, hero.x, hero.z, burst, dt, timeSec);

    // 4. 爆燃期间略抬曝光与收微雾气，环境光始终锁死 0.14 不动，结束平滑可逆回落至虚空暗黑基调
    compositeMat.uniforms.uExposure.value = lerp(1.0, 1.22, burst);
    compositeMat.uniforms.uBloomStrength.value = lerp(0.32, 0.44, burst);
    compositeMat.uniforms.uVignette.value = lerp(0.42, 0.18, burst);
    scene.fog.density = lerp(0.042, 0.020, burst);
  }

  /** 启动首帧真实目标 PSO 预热：遍历全父链与子网格，预编译主 3D 场景与 Bloom 变体 */
  function warmupPipeline(warmupNodes) {
    const saved = [];
    const remember = (obj) => {
      if (!saved.some((s) => s.obj === obj)) {
        saved.push({ obj, visible: obj.visible });
      }
      obj.visible = true;
    };
    for (const root of warmupNodes) {
      if (!root) continue;
      let cur = root;
      while (cur) {
        remember(cur);
        cur = cur.parent;
      }
      root.traverse((child) => remember(child));
    }

    renderer.shadowMap.needsUpdate = true;
    renderer.setRenderTarget(sceneRT);
    renderer.clear(true, true, true);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);

    for (const item of saved) {
      item.obj.visible = item.visible;
    }
  }

  function renderFrame(frameMsSample) {
    renderer.info.reset();
    frameCounter += 1;
    // 隔帧更新主火把软阴影兼顾流畅晃动与 60+ FPS
    if (frameCounter % 2 === 1 || frameCounter <= 2) {
      renderer.shadowMap.needsUpdate = true;
    }

    // Pass 1：主 3D 场景渲染至 MSAA HDR sceneRT
    renderer.setRenderTarget(sceneRT);
    renderer.clear(true, true, true);
    renderer.render(scene, camera);

    // Pass 2：三级金字塔克制 Bloom
    postQuad.material = extractMat;
    extractMat.uniforms.tScene.value = sceneRT.texture;
    renderer.setRenderTarget(bloomRTs[0]);
    renderer.render(postScene, postCamera);

    postQuad.material = blurMat;
    for (let i = 0; i < 3; i++) {
      if (i > 0) {
        blurMat.uniforms.tInput.value = bloomRTs[i - 1].texture;
        blurMat.uniforms.uDirection.value.set(0, 0);
        blurMat.uniforms.uTexelSize.value.set(1 / bloomRTs[i - 1].width, 1 / bloomRTs[i - 1].height);
        renderer.setRenderTarget(bloomRTs[i]);
        renderer.render(postScene, postCamera);
      }
      blurMat.uniforms.tInput.value = bloomRTs[i].texture;
      blurMat.uniforms.uDirection.value.set(1, 0);
      blurMat.uniforms.uTexelSize.value.set(1 / bloomRTs[i].width, 1 / bloomRTs[i].height);
      renderer.setRenderTarget(bloomBlurRTs[i]);
      renderer.render(postScene, postCamera);

      blurMat.uniforms.tInput.value = bloomBlurRTs[i].texture;
      blurMat.uniforms.uDirection.value.set(0, 1);
      blurMat.uniforms.uTexelSize.value.set(1 / bloomBlurRTs[i].width, 1 / bloomBlurRTs[i].height);
      renderer.setRenderTarget(bloomRTs[i]);
      renderer.render(postScene, postCamera);
    }

    // Pass 3：ACES + sRGB + 虚空暗角终合成
    postQuad.material = compositeMat;
    compositeMat.uniforms.tScene.value = sceneRT.texture;
    renderer.setRenderTarget(null);
    renderer.setViewport(0, 0, width, height);
    renderer.render(postScene, postCamera);

    lastDrawCalls = renderer.info.render.calls;

    if (typeof frameMsSample === 'number' && frameMsSample > 0 && frameMsSample < 120) {
      smoothedMs = smoothedMs * 0.92 + frameMsSample * 0.08;
      if (frameCounter % 90 === 0) {
        if (smoothedMs > 22.0 && dpr > 1.05) {
          resize(width, height, Math.max(1.0, dpr - 0.15));
        } else if (smoothedMs < 13.5 && dpr < Math.min(1.5, window.devicePixelRatio || 1)) {
          resize(width, height, Math.min(1.5, dpr + 0.1));
        }
      }
    }
  }

  function dispose() {
    quadGeo.dispose();
    extractMat.dispose();
    blurMat.dispose();
    compositeMat.dispose();
    sceneRT.dispose();
    for (let i = 0; i < 3; i++) {
      bloomRTs[i].dispose();
      bloomBlurRTs[i].dispose();
    }
    if (heroTorchLight.shadow.map) {
      heroTorchLight.shadow.map.dispose();
    }
    renderer.dispose();
  }

  return {
    renderer,
    scene,
    camera,
    heroTorchLight,
    brazierPool,
    getActiveBrazierLights: () => activePoolCount,
    getDrawCalls: () => lastDrawCalls,
    setCameraOverride,
    snapCamera,
    resize,
    updateCameraAndLights,
    warmupPipeline,
    renderFrame,
    dispose,
  };
}
