// L1 舞台与镜头层：WebGLRenderer、离线 PMREM 暖白棚拍灯箱、三点布光、接地染色软影与阻尼轨道相机

import * as THREE from 'three';

// 烘焙离线暖白棚拍发光灯箱环境贴图，为果冻与水面提供晶莹折射高光
function buildStudioEnvMap(renderer) {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#7a7874');

  const roomGeo = new THREE.BoxGeometry(20, 14, 20);
  const roomMat = new THREE.MeshBasicMaterial({
    color: '#8c8882',
    side: THREE.BackSide,
  });
  envScene.add(new THREE.Mesh(roomGeo, roomMat));

  // 五面棚拍柔光板：顶部后移避免顶面正中过曝白斑，背部长条拉出果冻棱边长高光
  const panels = [
    { pos: [0, 7.6, -4.4], rot: [Math.PI / 2, 0, 0], size: [4.6, 3.6], color: '#ffffff', mult: 1.55 },
    { pos: [-5.8, 3.8, 3.2], rot: [0, Math.PI / 3, 0], size: [2.8, 3.8], color: '#fff1dc', mult: 1.85 },
    { pos: [5.8, 2.5, 1.4], rot: [0, -Math.PI / 2.2, 0], size: [2.4, 3.0], color: '#e6f4ff', mult: 1.15 },
    { pos: [0, 2.8, -6.2], rot: [0, 0, 0], size: [7.2, 0.75], color: '#ffffff', mult: 2.5 },
    { pos: [0, -2.5, 0], rot: [-Math.PI / 2, 0, 0], size: [9.0, 9.0], color: '#f3e2c4', mult: 0.6 },
  ];

  const panelGeos = [];
  const panelMats = [];
  for (const p of panels) {
    const g = new THREE.PlaneGeometry(p.size[0], p.size[1]);
    const c = new THREE.Color(p.color).multiplyScalar(p.mult);
    const m = new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(...p.pos);
    mesh.rotation.set(...p.rot);
    envScene.add(mesh);
    panelGeos.push(g);
    panelMats.push(m);
  }

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const rt = pmrem.fromScene(envScene, 0.04);

  pmrem.dispose();
  roomGeo.dispose();
  roomMat.dispose();
  for (let i = 0; i < panelGeos.length; i++) {
    panelGeos[i].dispose();
    panelMats[i].dispose();
  }
  return rt;
}

// 生成圆角软方形径向接触影贴图，稳固果冻底部接地感
function createContactGlowTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size * 0.5;
  const grad = ctx.createRadialGradient(cx, cx, size * 0.16, cx, cx, size * 0.49);
  grad.addColorStop(0.0, 'rgba(255,255,255,0.95)');
  grad.addColorStop(0.48, 'rgba(255,255,255,0.68)');
  grad.addColorStop(0.76, 'rgba(255,255,255,0.22)');
  grad.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 自写阻尼球坐标轨道相机：支持射线交互临时锁定、双指缩放与失焦自动清理指针状态
function createOrbitCamera(camera, domElement) {
  const DEFAULT_THETA = 0.72;
  const DEFAULT_PHI = 1.03;
  const DEFAULT_RADIUS = 16.5;
  const MIN_PHI = 0.48;
  const MAX_PHI = 1.32;
  const MIN_RADIUS = 8.6;
  const MAX_RADIUS = 22.5;

  const target = new THREE.Vector3(0, 1.56, 0);
  let theta = DEFAULT_THETA;
  let phi = DEFAULT_PHI;
  let radius = DEFAULT_RADIUS;
  let targetTheta = DEFAULT_THETA;
  let targetPhi = DEFAULT_PHI;
  let targetRadius = DEFAULT_RADIUS;

  let locked = false;
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  let shakeAmp = 0;
  let shakeTime = 0;
  const activePointers = new Map();
  let lastPinchDist = 0;

  function applyTransform() {
    const sinPhi = Math.sin(phi);
    const sx = shakeAmp > 0.0005 ? Math.sin(shakeTime * 46) * shakeAmp : 0;
    const sy = shakeAmp > 0.0005 ? Math.cos(shakeTime * 53) * shakeAmp * 0.7 : 0;
    camera.position.set(
      target.x + radius * sinPhi * Math.sin(theta) + sx,
      target.y + radius * Math.cos(phi) + sy,
      target.z + radius * sinPhi * Math.cos(theta),
    );
    camera.lookAt(target);
  }

  function clearPointers() {
    activePointers.clear();
    dragging = false;
    lastPinchDist = 0;
  }

  function onPointerDown(e) {
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePointers.size === 2) {
      dragging = false;
      const pts = Array.from(activePointers.values());
      lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      return;
    }
    if (locked || e.button !== 0) return;
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
  }

  function onPointerMove(e) {
    if (!activePointers.has(e.pointerId)) return;
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePointers.size === 2) {
      const pts = Array.from(activePointers.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (lastPinchDist > 4) {
        const scale = lastPinchDist / Math.max(4, dist);
        targetRadius = THREE.MathUtils.clamp(targetRadius * scale, MIN_RADIUS, MAX_RADIUS);
      }
      lastPinchDist = dist;
      return;
    }
    if (!dragging || locked) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    targetTheta -= dx * 0.0068;
    targetPhi = THREE.MathUtils.clamp(targetPhi - dy * 0.0058, MIN_PHI, MAX_PHI);
  }

  function onPointerUp(e) {
    activePointers.delete(e.pointerId);
    if (activePointers.size < 2) {
      lastPinchDist = 0;
    }
    if (activePointers.size === 0) {
      dragging = false;
    }
  }

  function onWheel(e) {
    e.preventDefault();
    const factor = 1 + Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY) * 0.0012, 0.14);
    targetRadius = THREE.MathUtils.clamp(targetRadius * factor, MIN_RADIUS, MAX_RADIUS);
  }

  function onVisibilityChange() {
    if (document.hidden) clearPointers();
  }

  domElement.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
  window.addEventListener('blur', clearPointers);
  document.addEventListener('visibilitychange', onVisibilityChange);
  domElement.addEventListener('wheel', onWheel, { passive: false });

  applyTransform();

  return {
    setLocked(flag) {
      locked = Boolean(flag);
      if (locked) dragging = false;
    },
    resetView() {
      targetTheta = DEFAULT_THETA;
      targetPhi = DEFAULT_PHI;
      targetRadius = DEFAULT_RADIUS;
    },
    addShake(amp) {
      shakeAmp = Math.min(0.14, shakeAmp + amp);
    },
    update(dt) {
      const k = 1 - Math.exp(-9.5 * dt);
      theta += (targetTheta - theta) * k;
      phi += (targetPhi - phi) * k;
      radius += (targetRadius - radius) * k;
      if (shakeAmp > 0.0005) {
        shakeTime += dt;
        shakeAmp *= Math.exp(-11.0 * dt);
      } else {
        shakeAmp = 0;
      }
      applyTransform();
    },
    dispose() {
      domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      window.removeEventListener('blur', clearPointers);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      domElement.removeEventListener('wheel', onWheel);
    },
  };
}

// 创建果冻海屿完整棚拍画廊舞台（纯 Three.js，零 DOM 主题样式耦合）
export function createStage(container) {
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.94;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.transmissionResolutionScale = 0.55;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();

  // 暖纸径向渐变画廊背景贴图（透射与主画面无缝一致且无圆盘地平线）
  const bgCanvas = document.createElement('canvas');
  bgCanvas.width = 512;
  bgCanvas.height = 512;
  const bgCtx = bgCanvas.getContext('2d');
  const bgTex = new THREE.CanvasTexture(bgCanvas);
  bgTex.colorSpace = THREE.SRGBColorSpace;
  scene.background = bgTex;
  let lastBgKey = '';

  function updateBackdropTexture(centerCol, edgeCol) {
    const key = `${centerCol.getHexString()}_${edgeCol.getHexString()}`;
    if (key === lastBgKey) return;
    lastBgKey = key;
    const g = bgCtx.createRadialGradient(224, 240, 24, 256, 256, 360);
    g.addColorStop(0, `#${centerCol.getHexString()}`);
    g.addColorStop(1, `#${edgeCol.getHexString()}`);
    bgCtx.fillStyle = g;
    bgCtx.fillRect(0, 0, 512, 512);
    bgTex.needsUpdate = true;
  }

  const camera = new THREE.PerspectiveCamera(
    32,
    (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight),
    0.1,
    90,
  );

  const envRT = buildStudioEnvMap(renderer);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.82;

  // 三点棚拍布光：温暖主日光 + 冷暖半球环境光 + 轮廓背光
  const keyLight = new THREE.DirectionalLight('#fff5e6', 2.25);
  keyLight.position.set(6.0, 9.0, 5.0);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 1.0;
  keyLight.shadow.camera.far = 26.0;
  keyLight.shadow.camera.left = -5.5;
  keyLight.shadow.camera.right = 5.5;
  keyLight.shadow.camera.top = 5.5;
  keyLight.shadow.camera.bottom = -5.5;
  keyLight.shadow.bias = -0.0004;
  keyLight.shadow.normalBias = 0.02;
  keyLight.shadow.radius = 4;
  scene.add(keyLight);

  const hemiLight = new THREE.HemisphereLight('#e8fbff', '#f0e2c8', 0.76);
  scene.add(hemiLight);

  const rimLight = new THREE.DirectionalLight('#a6f4ff', 1.35);
  rimLight.position.set(-5.2, 4.2, -6.8);
  scene.add(rimLight);

  // 桌面脚下接地柔影（仅贴合果冻底部，避免无地平线背景上出现悬空远投影）
  const contactTex = createContactGlowTexture();
  const contactGeo = new THREE.PlaneGeometry(9.6, 9.6);
  const contactMat = new THREE.MeshBasicMaterial({
    map: contactTex,
    color: new THREE.Color('#3ea19a'),
    opacity: 0.4,
    transparent: true,
    depthWrite: false,
  });
  const contactPlane = new THREE.Mesh(contactGeo, contactMat);
  contactPlane.rotation.x = -Math.PI / 2;
  contactPlane.position.y = -0.006;
  contactPlane.renderOrder = 2;
  scene.add(contactPlane);

  const innerShadowGeo = new THREE.PlaneGeometry(6.8, 6.8);
  const innerShadowMat = new THREE.MeshBasicMaterial({
    map: contactTex,
    color: new THREE.Color('#2c6e6a'),
    opacity: 0.24,
    transparent: true,
    depthWrite: false,
  });
  const innerShadowPlane = new THREE.Mesh(innerShadowGeo, innerShadowMat);
  innerShadowPlane.rotation.x = -Math.PI / 2;
  innerShadowPlane.position.y = -0.003;
  innerShadowPlane.renderOrder = 3;
  scene.add(innerShadowPlane);

  const orbitCamera = createOrbitCamera(camera, renderer.domElement);

  function updateViewOffset(w, h) {
    // 宽屏左移避开右侧面板并略微下沉，让灯塔顶部与果冻底角均保留充裕留白
    if (w >= 840) {
      camera.setViewOffset(w, h, w * 0.052, -h * 0.014, w, h);
    } else {
      camera.clearViewOffset();
    }
  }

  function resize() {
    const w = Math.max(1, container.clientWidth || window.innerWidth);
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    updateViewOffset(w, h);
    camera.updateProjectionMatrix();
  }

  function applyFlavorVisuals(f) {
    keyLight.color.copy(f.keyColor);
    keyLight.intensity = f.keyIntensity;
    keyLight.position.copy(f.keyPos);

    hemiLight.color.copy(f.hemiSky);
    hemiLight.groundColor.copy(f.hemiGround);
    hemiLight.intensity = f.hemiIntensity;

    rimLight.color.copy(f.rimLightColor);
    rimLight.intensity = f.rimLightIntensity;

    contactMat.color.copy(f.shadowColor);
    contactMat.opacity = f.contactOpacity;
    innerShadowMat.color.copy(f.shadowColor);
    innerShadowMat.opacity = f.isDark ? 0.14 : f.shadowOpacity;
    const nextBlend = f.isDark ? THREE.AdditiveBlending : THREE.NormalBlending;
    if (contactMat.blending !== nextBlend) {
      contactMat.blending = nextBlend;
      contactMat.needsUpdate = true;
      innerShadowMat.blending = nextBlend;
      innerShadowMat.needsUpdate = true;
    }

    updateBackdropTexture(f.bgCenter, f.bgEdge);
    scene.environmentIntensity = f.envIntensity;
    renderer.toneMappingExposure = f.exposure;
  }

  resize();

  return {
    renderer,
    scene,
    camera,
    orbitCamera,
    applyFlavorVisuals,
    resize,
    dispose() {
      orbitCamera.dispose();
      envRT.dispose();
      keyLight.dispose();
      contactTex.dispose();
      contactGeo.dispose();
      contactMat.dispose();
      innerShadowGeo.dispose();
      innerShadowMat.dispose();
      bgTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode) {
        renderer.domElement.parentNode.removeChild(renderer.domElement);
      }
    },
  };
}
