// L2 浅水与粒子层：共享岛屿地形高度场、64×64 L 型浅水波动方程、海底动态焦散与零 GC 粒子池

import * as THREE from 'three';

export const INNER_HALF = 2.86;
const GRID = 64;
const WATER_SPAN = INNER_HALF * 2;
const WATER_STEP = WATER_SPAN / (GRID - 1);
const FIXED_WATER_DT = 1 / 120;
const LIGHT_DROP_COLOR = new THREE.Color('#f4feff');

// 生成纯白径向渐隐软边泡沫环纹理，避免实心灰环贴纸感
function createFoamRingTexture() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const cx = size * 0.5;
  const g = ctx.createRadialGradient(cx, cx, size * 0.24, cx, cx, size * 0.5);
  g.addColorStop(0.0, 'rgba(255,255,255,0.0)');
  g.addColorStop(0.38, 'rgba(255,255,255,0.0)');
  g.addColorStop(0.62, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.82, 'rgba(255,255,255,0.45)');
  g.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function smoothstep(edge0, edge1, x) {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

// 共享岛屿与海床高度场：西北象限隆起热带沙洲与灯塔礁丘，南侧与东侧形成深浅渐变的 L 型泻湖
export function getSeabedHeight(x, z) {
  const dMain = Math.hypot((x + 1.18) / 2.28, (z + 1.18) / 1.82);
  const dSpit = Math.hypot((x - 0.15) / 1.38, (z + 1.32) / 1.18);
  const islandMask = Math.max(1 - smoothstep(0.58, 1.06, dMain), (1 - smoothstep(0.52, 1.02, dSpit)) * 0.94);

  // 灯塔礁石高点 (-1.82, -1.78)
  const dKnoll = Math.hypot(x + 1.82, z + 1.78);
  const knoll = (1 - smoothstep(0.28, 0.96, dKnoll)) * 0.28;

  // L 型深水航道轻度下凹，突出近岸浅滩到深水的色彩梯度
  const dFrontChan = Math.hypot((x - 0.15) / 2.3, (z - 1.58) / 0.95);
  const dRightChan = Math.hypot((x - 1.94) / 0.88, (z + 0.35) / 2.15);
  const channelDeep = Math.max(1 - smoothstep(0.2, 1.15, dFrontChan), 1 - smoothstep(0.2, 1.15, dRightChan));

  const microRipple = Math.sin(x * 2.1 + z * 1.4) * 0.032 + Math.cos(x * 1.3 - z * 2.4) * 0.024;
  const seabedBase = 1.52 - channelDeep * 0.36 + microRipple;
  const islandTop = 2.48 + knoll + microRipple * 0.35;

  return THREE.MathUtils.lerp(seabedBase, islandTop, islandMask);
}

// 判定世界点是否落在内部果冻边界圆角内
export function isInsideInner(x, z, margin = 0.02) {
  const limit = INNER_HALF - margin;
  const cornerR = 0.28;
  const ax = Math.max(0, Math.abs(x) - (limit - cornerR));
  const az = Math.max(0, Math.abs(z) - (limit - cornerR));
  return Math.hypot(ax, az) <= cornerR;
}

// 判定某水平坐标在当前水位下是否属于泻湖水域
export function isWaterAtXZ(x, z, tideLevel) {
  if (!isInsideInner(x, z, 0.05)) return false;
  return tideLevel - getSeabedHeight(x, z) > 0.025;
}

// 生成 96×96 沙洲与海床顶面几何，四周留出 0.14 果冻透光边
function createTerrainGeometry() {
  const seg = 96;
  const geo = new THREE.PlaneGeometry(WATER_SPAN, WATER_SPAN, seg, seg);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const cSandDry = new THREE.Color('#efd096');
  const cSandWet = new THREE.Color('#d7a668');
  const cSeabed = new THREE.Color('#e3b774');
  const cKnoll = new THREE.Color('#c27d55');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const limit = INNER_HALF - 0.28;
    const dx = Math.max(0, Math.abs(x) - limit);
    const dz = Math.max(0, Math.abs(z) - limit);
    const dCorner = Math.hypot(dx, dz);
    let px = x;
    let pz = z;
    if (dCorner > 0.28) {
      const scale = 0.28 / dCorner;
      px = Math.sign(x) * (limit + dx * scale);
      pz = Math.sign(z) * (limit + dz * scale);
      pos.setX(i, px);
      pos.setZ(i, pz);
    }

    const y = getSeabedHeight(px, pz);
    pos.setY(i, y);

    const dKnoll = Math.hypot(px + 1.82, pz + 1.78);
    if (y > 2.42 && dKnoll < 0.85) {
      tmp.copy(cSandDry).lerp(cKnoll, smoothstep(0.85, 0.32, dKnoll) * 0.72);
    } else if (y > 2.2) {
      tmp.copy(cSandDry);
    } else if (y > 1.98) {
      tmp.copy(cSandWet).lerp(cSandDry, smoothstep(1.98, 2.2, y));
    } else {
      tmp.copy(cSeabed).lerp(cSandWet, smoothstep(1.3, 1.98, y));
    }
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

// 创建 64×64 L 型浅水波动系统、海底焦散与零 GC 粒子池
export function createLagoonWater(scene, jelly) {
  let tideLevel = 2.12;
  let waterAccum = 0;

  const totalCells = GRID * GRID;
  let hCurr = new Float32Array(totalCells);
  let hPrev = new Float32Array(totalCells);
  let hNext = new Float32Array(totalCells);
  const bedHeights = new Float32Array(totalCells);
  const waterMask = new Uint8Array(totalCells);

  // 16KB 焦散与梯度数据贴图：R=dh/dx, G=dh/dz, B=mask, A=depthNorm
  const causticBytes = new Uint8Array(totalCells * 4);
  const causticTexture = new THREE.DataTexture(causticBytes, GRID, GRID, THREE.RGBAFormat);
  causticTexture.magFilter = THREE.LinearFilter;
  causticTexture.minFilter = THREE.LinearFilter;
  causticTexture.wrapS = THREE.ClampToEdgeWrapping;
  causticTexture.wrapT = THREE.ClampToEdgeWrapping;
  causticTexture.needsUpdate = true;

  for (let iz = 0; iz < GRID; iz++) {
    const z = -INNER_HALF + iz * WATER_STEP;
    for (let ix = 0; ix < GRID; ix++) {
      const x = -INNER_HALF + ix * WATER_STEP;
      bedHeights[iz * GRID + ix] = getSeabedHeight(x, z);
    }
  }

  function rebuildMask() {
    for (let iz = 0; iz < GRID; iz++) {
      const z = -INNER_HALF + iz * WATER_STEP;
      for (let ix = 0; ix < GRID; ix++) {
        const x = -INNER_HALF + ix * WATER_STEP;
        const idx = iz * GRID + ix;
        const depth = tideLevel - bedHeights[idx];
        const inside = ix > 0 && ix < GRID - 1 && iz > 0 && iz < GRID - 1 && isInsideInner(x, z, 0.04);
        waterMask[idx] = inside && depth > 0.01 ? 1 : 0;
        if (!waterMask[idx]) {
          hCurr[idx] = 0;
          hPrev[idx] = 0;
        }
      }
    }
  }
  rebuildMask();

  // 金沙海底与沙洲地形网格（附着实时波动折射焦散）
  const terrainUniforms = {
    uCausticMap: { value: causticTexture },
    uCausticColor: { value: new THREE.Color('#fff6c8') },
    uTideLevel: { value: tideLevel },
    uBiolum: { value: 0.0 },
  };
  const terrainGeo = createTerrainGeometry();
  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.84,
    metalness: 0.0,
  });
  jelly.applyDeform(terrainMat, {
    cacheKey: 'gp-island-terrain-caustic-v2',
    extraUniforms: terrainUniforms,
    vertCommon: `varying vec3 vTerrainWorld;`,
    vertBegin: `vTerrainWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;`,
    fragCommon: `
uniform float uTime;
uniform sampler2D uCausticMap;
uniform vec3 uCausticColor;
uniform float uTideLevel;
uniform float uBiolum;
varying vec3 vTerrainWorld;

float gpCausticPattern( vec2 p, float t ) {
  vec2 a = p * 2.7 + vec2( t * 0.42, -t * 0.31 );
  vec2 b = p * 3.9 + vec2( -t * 0.36, t * 0.48 );
  float w1 = sin( a.x + sin( a.y * 1.4 ) );
  float w2 = sin( b.y + cos( b.x * 1.3 ) );
  return pow( clamp( 1.0 - abs( w1 + w2 ) * 0.55, 0.0, 1.0 ), 3.0 );
}`,
    fragBeforeDither: `
float subDepth = uTideLevel - vTerrainWorld.y;
if ( subDepth > 0.01 ) {
  vec2 cUv = clamp( ( vTerrainWorld.xz + vec2( ${INNER_HALF.toFixed(2)} ) ) / ${(WATER_SPAN).toFixed(2)}, 0.0, 1.0 );
  vec4 cData = texture2D( uCausticMap, cUv );
  vec2 grad = ( cData.rg - 0.5 ) * 2.0;
  float caust = gpCausticPattern( vTerrainWorld.xz + grad * 0.42, uTime );
  float caust2 = gpCausticPattern( vTerrainWorld.xz * 1.35 - grad * 0.35 + vec2( 2.1, -1.3 ), uTime * 1.25 );
  float energy = clamp( length( grad ) * 2.6, 0.0, 1.4 );
  float fade = smoothstep( 0.01, 0.14, subDepth ) * ( 1.0 - smoothstep( 0.85, 1.35, subDepth ) * 0.3 );
  float cVal = ( caust * 0.7 + caust2 * 0.55 ) * ( 0.72 + energy * 0.85 ) * fade * cData.b;
  gl_FragColor.rgb += uCausticColor * cVal * ( 0.48 + uBiolum * 0.42 );
}`,
  });

  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  terrainMesh.castShadow = true;
  terrainMesh.customDepthMaterial = jelly.sharedDepthMaterial;
  terrainMesh.renderOrder = 0;
  terrainMesh.name = 'island-terrain';
  scene.add(terrainMesh);

  // 64×64 L 型泻湖水面网格：opaque 队列 + CustomBlending，完整参与果冻透射且突出岸线白沫与浅滩色带
  const waterGeo = new THREE.PlaneGeometry(WATER_SPAN, WATER_SPAN, GRID - 1, GRID - 1);
  waterGeo.rotateX(-Math.PI / 2);

  const depthAttr = new Float32Array(totalCells);
  const energyAttr = new Float32Array(totalCells);
  waterGeo.setAttribute('aDepth', new THREE.BufferAttribute(depthAttr, 1));
  waterGeo.setAttribute('aWaveEnergy', new THREE.BufferAttribute(energyAttr, 1));

  const waterUniforms = {
    uWaterShallow: { value: new THREE.Color('#9ef2e8') },
    uWaterDeep: { value: new THREE.Color('#26a9ad') },
    uFoamColor: { value: new THREE.Color('#ffffff') },
    uBiolum: { value: 0.0 },
  };

  const waterMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#42d6cf'),
    roughness: 0.14,
    metalness: 0.0,
    envMapIntensity: 0.52,
    transparent: false,
    depthWrite: false,
    depthTest: true,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  });

  jelly.applyDeform(waterMat, {
    cacheKey: 'gp-lagoon-water-v2',
    extraUniforms: waterUniforms,
    vertCommon: `
attribute float aDepth;
attribute float aWaveEnergy;
varying float vWaterDepth;
varying float vWaveEnergy;
varying vec3 vWaterPos;`,
    vertBegin: `
vWaterDepth = aDepth;
vWaveEnergy = aWaveEnergy;
vWaterPos = transformed;`,
    fragCommon: `
uniform float uTime;
uniform vec3 uWaterShallow;
uniform vec3 uWaterDeep;
uniform vec3 uFoamColor;
uniform float uBiolum;
varying float vWaterDepth;
varying float vWaveEnergy;
varying vec3 vWaterPos;`,
    fragBeforeColor: `
if ( vWaterDepth <= 0.008 ) discard;
float beer = 1.0 - exp( -vWaterDepth * 3.0 );
vec3 wCol = mix( uWaterShallow, uWaterDeep, beer );
float shoreWave = sin( vWaterPos.x * 8.5 + vWaterPos.z * 7.2 - uTime * 3.4 ) * 0.022;
float foamShore = 1.0 - smoothstep( 0.015, 0.15 + shoreWave, vWaterDepth );
float foamCrest = smoothstep( 0.045, 0.12, vWaveEnergy ) * 0.72;
float foamMask = clamp( foamShore * 1.1 + foamCrest, 0.0, 1.0 );
diffuseColor.rgb = mix( wCol, uFoamColor, foamMask * 0.92 );
diffuseColor.a = clamp( 0.24 + beer * 0.42 + foamMask * 0.5, 0.0, 0.92 ) * smoothstep( 0.008, 0.028, vWaterDepth );`,
    fragBeforeDither: `
float wFresnel = pow( 1.0 - clamp( abs( dot( normalize( vNormal ), normalize( vViewPosition ) ) ), 0.0, 1.0 ), 3.0 );
gl_FragColor.rgb += uFoamColor * wFresnel * 0.22;
if ( uBiolum > 0.01 ) {
  float shoreGlow = ( 1.0 - smoothstep( 0.015, 0.18, vWaterDepth ) ) * 0.55;
  float glow = clamp( smoothstep( 0.01, 0.085, vWaveEnergy ) + shoreGlow, 0.0, 1.35 ) * uBiolum;
  gl_FragColor.rgb += vec3( 0.18, 0.96, 1.0 ) * ( glow * 1.2 + 0.05 * uBiolum );
  gl_FragColor.a = clamp( gl_FragColor.a + glow * 0.4, 0.0, 0.95 );
}`,
  });

  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.renderOrder = 10;
  waterMesh.receiveShadow = true;
  waterMesh.name = 'lagoon-water';
  scene.add(waterMesh);

  // 零 GC 粒子池：水花水滴、双圈扩展高对比泡沫环、果冻慢升微气泡、140 颗蓝眼泪荧光与萤火虫微粒
  const MAX_DROPS = 96;
  const dropGeo = new THREE.SphereGeometry(0.036, 8, 6);
  const dropMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#eefcff'),
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });
  jelly.applyDeform(dropMat, { cacheKey: 'gp-water-drop-v1', skipNormal: true });
  const dropInst = new THREE.InstancedMesh(dropGeo, dropMat, MAX_DROPS);
  dropInst.renderOrder = 30;
  dropInst.frustumCulled = false;
  scene.add(dropInst);
  const drops = Array.from({ length: MAX_DROPS }, () => ({
    alive: false,
    x: 0,
    y: -10,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    life: 0,
    maxLife: 0.7,
    scale: 1,
  }));

  const MAX_RINGS = 24;
  const ringTex = createFoamRingTexture();
  const ringGeo = new THREE.PlaneGeometry(0.42, 0.42);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    map: ringTex,
    color: new THREE.Color('#ffffff'),
    transparent: true,
    depthWrite: false,
    opacity: 0.9,
    toneMapped: false,
    side: THREE.DoubleSide,
  });
  jelly.applyDeform(ringMat, { cacheKey: 'gp-foam-ring-v3', skipNormal: true });
  const ringInst = new THREE.InstancedMesh(ringGeo, ringMat, MAX_RINGS);
  ringInst.renderOrder = 25;
  ringInst.frustumCulled = false;
  scene.add(ringInst);
  const rings = Array.from({ length: MAX_RINGS }, () => ({
    alive: false,
    x: 0,
    y: -10,
    z: 0,
    delay: 0,
    age: 0,
    maxAge: 1.15,
    maxScale: 5.4,
  }));

  const MAX_BUBBLES = 36;
  const bubbleGeo = new THREE.SphereGeometry(0.028, 7, 6);
  const bubbleMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#ffffff'),
    transparent: false,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    opacity: 0.56,
  });
  jelly.applyDeform(bubbleMat, { cacheKey: 'gp-jelly-bubble-v1', skipNormal: true });
  const bubbleInst = new THREE.InstancedMesh(bubbleGeo, bubbleMat, MAX_BUBBLES);
  bubbleInst.renderOrder = 11;
  bubbleInst.frustumCulled = false;
  scene.add(bubbleInst);
  const bubbles = Array.from({ length: MAX_BUBBLES }, () => ({
    x: (Math.random() - 0.5) * 4.9,
    y: 0.25 + Math.random() * 1.85,
    z: (Math.random() - 0.5) * 4.9,
    speed: 0.14 + Math.random() * 0.22,
    phase: Math.random() * Math.PI * 2,
    scale: 0.55 + Math.random() * 0.9,
  }));

  // 140 颗深夜蓝眼泪海岸荧光青微粒与空中萤火虫
  const MAX_FIREFLIES = 140;
  const flyGeo = new THREE.SphereGeometry(0.022, 6, 5);
  const flyMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#4af2ff'),
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  jelly.applyDeform(flyMat, { cacheKey: 'gp-firefly-v3', skipNormal: true });
  const flyInst = new THREE.InstancedMesh(flyGeo, flyMat, MAX_FIREFLIES);
  flyInst.renderOrder = 26;
  flyInst.frustumCulled = false;
  scene.add(flyInst);
  const fireflies = Array.from({ length: MAX_FIREFLIES }, (_, i) => {
    const isShoreGlow = i < 105;
    if (isShoreGlow) {
      // 集中在 L 型泻湖岸线泡沫带与浅水表层闪烁
      const onFront = i % 2 === 0;
      const fx = onFront ? THREE.MathUtils.lerp(-2.3, 2.35, Math.random()) : THREE.MathUtils.lerp(1.1, 2.45, Math.random());
      const fz = onFront ? THREE.MathUtils.lerp(0.35, 2.35, Math.random()) : THREE.MathUtils.lerp(-2.2, 2.2, Math.random());
      return {
        isShore: true,
        x: fx,
        y: tideLevel + 0.03,
        z: fz,
        phase: Math.random() * Math.PI * 2,
        radius: 0.12 + Math.random() * 0.24,
        speed: 0.9 + Math.random() * 1.4,
      };
    }
    return {
      isShore: false,
      x: (Math.random() - 0.5) * 5.0,
      y: 2.45 + Math.random() * 1.45,
      z: (Math.random() - 0.5) * 5.0,
      phase: Math.random() * Math.PI * 2,
      radius: 0.28 + Math.random() * 0.5,
      speed: 0.7 + Math.random() * 1.1,
    };
  });

  const dummy = new THREE.Object3D();

  function worldToGrid(x, z) {
    const gx = Math.round(((x + INNER_HALF) / WATER_SPAN) * (GRID - 1));
    const gz = Math.round(((z + INNER_HALF) / WATER_SPAN) * (GRID - 1));
    return [THREE.MathUtils.clamp(gx, 1, GRID - 2), THREE.MathUtils.clamp(gz, 1, GRID - 2)];
  }

  function injectRipple(x, z, radius = 0.28, strength = -0.09) {
    const [cx, cz] = worldToGrid(x, z);
    const cellR = Math.max(1, Math.round(radius / WATER_STEP));
    for (let dz = -cellR; dz <= cellR; dz++) {
      const iz = cz + dz;
      if (iz <= 0 || iz >= GRID - 1) continue;
      for (let dx = -cellR; dx <= cellR; dx++) {
        const ix = cx + dx;
        if (ix <= 0 || ix >= GRID - 1) continue;
        const idx = iz * GRID + ix;
        if (!waterMask[idx]) continue;
        const dist = Math.hypot(dx, dz) / cellR;
        if (dist > 1) continue;
        const falloff = 0.5 * (1 + Math.cos(dist * Math.PI));
        hCurr[idx] = THREE.MathUtils.clamp(hCurr[idx] + strength * falloff, -0.2, 0.2);
      }
    }
  }

  function spawnSplash(x, y, z, count = 8, boost = 1.0) {
    let spawned = 0;
    for (let i = 0; i < MAX_DROPS && spawned < count; i++) {
      if (drops[i].alive) continue;
      const ang = Math.random() * Math.PI * 2;
      const spd = (0.55 + Math.random() * 1.25) * boost;
      drops[i].alive = true;
      drops[i].x = x + (Math.random() - 0.5) * 0.14;
      drops[i].y = y + 0.04;
      drops[i].z = z + (Math.random() - 0.5) * 0.14;
      drops[i].vx = Math.cos(ang) * spd;
      drops[i].vy = (1.6 + Math.random() * 1.7) * boost;
      drops[i].vz = Math.sin(ang) * spd;
      drops[i].life = 0;
      drops[i].maxLife = 0.45 + Math.random() * 0.35;
      drops[i].scale = 0.6 + Math.random() * 0.85;
      spawned++;
    }
  }

  function spawnRing(x, y, z, maxScale = 5.4, delaySec = 0) {
    for (let i = 0; i < MAX_RINGS; i++) {
      if (rings[i].alive) continue;
      rings[i].alive = true;
      rings[i].x = x;
      rings[i].y = y + 0.02;
      rings[i].z = z;
      rings[i].delay = delaySec;
      rings[i].age = 0;
      rings[i].maxAge = 1.15;
      rings[i].maxScale = maxScale;
      return;
    }
  }

  function spawnPlungeFX(x, y, z) {
    injectRipple(x, z, 0.46, -0.15);
    spawnSplash(x, y, z, 18, 1.25);
    // 间隔 0.15s 双圈白色扩展泡沫环，清晰标识落水点
    spawnRing(x, y, z, 5.6, 0);
    spawnRing(x, y, z, 4.2, 0.15);
    for (let k = 0; k < 5; k++) {
      const b = bubbles[Math.floor(Math.random() * MAX_BUBBLES)];
      b.x = x + (Math.random() - 0.5) * 0.35;
      b.y = Math.max(0.45, y - 0.65 - Math.random() * 0.35);
      b.z = z + (Math.random() - 0.5) * 0.35;
    }
  }

  function sampleWave(x, z) {
    const fx = THREE.MathUtils.clamp(((x + INNER_HALF) / WATER_SPAN) * (GRID - 1), 1, GRID - 2);
    const fz = THREE.MathUtils.clamp(((z + INNER_HALF) / WATER_SPAN) * (GRID - 1), 1, GRID - 2);
    const ix = Math.round(fx);
    const iz = Math.round(fz);
    const idx = iz * GRID + ix;
    if (!waterMask[idx]) {
      return { h: 0, waterY: tideLevel, dhdx: 0, dhdz: 0, isWater: false };
    }
    const hL = waterMask[idx - 1] ? hCurr[idx - 1] : hCurr[idx];
    const hR = waterMask[idx + 1] ? hCurr[idx + 1] : hCurr[idx];
    const hU = waterMask[idx - GRID] ? hCurr[idx - GRID] : hCurr[idx];
    const hD = waterMask[idx + GRID] ? hCurr[idx + GRID] : hCurr[idx];
    return {
      h: hCurr[idx],
      waterY: tideLevel + hCurr[idx],
      dhdx: (hR - hL) / (2 * WATER_STEP),
      dhdz: (hD - hU) / (2 * WATER_STEP),
      isWater: true,
    };
  }

  // 固定步长推进二维浅水波动方程（CFL 安全 c^2 <= 0.18 + Neumann 岸壁零通量反射 + 果冻倾斜惯性耦合）
  function stepWaterPDE(jellyState) {
    const damp = 0.022;
    const restore = 0.0036;
    const sloshX = -jellyState.accelX * 0.00024 + jellyState.tiltX * 0.00048;
    const sloshZ = -jellyState.accelZ * 0.00024 + jellyState.tiltZ * 0.00048;

    for (let iz = 1; iz < GRID - 1; iz++) {
      const z = -INNER_HALF + iz * WATER_STEP;
      const row = iz * GRID;
      for (let ix = 1; ix < GRID - 1; ix++) {
        const idx = row + ix;
        if (!waterMask[idx]) {
          hNext[idx] = 0;
          continue;
        }
        const hc = hCurr[idx];
        const hL = waterMask[idx - 1] ? hCurr[idx - 1] : hc;
        const hR = waterMask[idx + 1] ? hCurr[idx + 1] : hc;
        const hU = waterMask[idx - GRID] ? hCurr[idx - GRID] : hc;
        const hD = waterMask[idx + GRID] ? hCurr[idx + GRID] : hc;
        const lap = hL + hR + hU + hD - 4 * hc;

        const depth = Math.max(0.02, tideLevel - bedHeights[idx]);
        const c2 = 0.08 + 0.1 * Math.min(1, depth / 0.7);
        const x = -INNER_HALF + ix * WATER_STEP;
        const slosh = (sloshX * x + sloshZ * z) * 0.65;

        let val = (2 - damp) * hc - (1 - damp) * hPrev[idx] + c2 * lap - restore * hc + slosh;
        if (!Number.isFinite(val)) val = 0;
        hNext[idx] = THREE.MathUtils.clamp(val, -0.2, 0.2);
      }
    }

    const tmp = hPrev;
    hPrev = hCurr;
    hCurr = hNext;
    hNext = tmp;
  }

  function syncWaterMeshAndCaustics(time) {
    const pos = waterGeo.attributes.position;
    const norm = waterGeo.attributes.normal;
    const invTwoStep = 1 / (2 * WATER_STEP);

    for (let iz = 0; iz < GRID; iz++) {
      const row = iz * GRID;
      for (let ix = 0; ix < GRID; ix++) {
        const idx = row + ix;
        const depth = tideLevel - bedHeights[idx];
        const isW = waterMask[idx] === 1;
        const h = isW ? hCurr[idx] : 0;

        const x = pos.getX(idx);
        const z = pos.getZ(idx);
        const breeze = isW ? (Math.sin(x * 3.1 + time * 1.9) * Math.cos(z * 2.8 - time * 1.5)) * 0.0085 : 0;

        pos.setY(idx, tideLevel + h + breeze);
        depthAttr[idx] = isW ? Math.max(0.01, depth + h) : 0;

        let dhdx = 0;
        let dhdz = 0;
        if (isW && ix > 0 && ix < GRID - 1 && iz > 0 && iz < GRID - 1) {
          const hL = waterMask[idx - 1] ? hCurr[idx - 1] : h;
          const hR = waterMask[idx + 1] ? hCurr[idx + 1] : h;
          const hU = waterMask[idx - GRID] ? hCurr[idx - GRID] : h;
          const hD = waterMask[idx + GRID] ? hCurr[idx + GRID] : h;
          dhdx = (hR - hL) * invTwoStep + Math.cos(x * 3.1 + time * 1.9) * 0.025;
          dhdz = (hD - hU) * invTwoStep - Math.sin(z * 2.8 - time * 1.5) * 0.025;
        }

        const nx = -dhdx * 1.45;
        const ny = 1.0;
        const nz = -dhdz * 1.45;
        const nLen = Math.hypot(nx, ny, nz) || 1;
        norm.setXYZ(idx, nx / nLen, ny / nLen, nz / nLen);

        energyAttr[idx] = isW ? Math.abs(h) * 2.4 + Math.hypot(dhdx, dhdz) * 0.28 : 0;

        const p4 = idx * 4;
        causticBytes[p4] = THREE.MathUtils.clamp(Math.round((dhdx * 0.45 + 0.5) * 255), 0, 255);
        causticBytes[p4 + 1] = THREE.MathUtils.clamp(Math.round((dhdz * 0.45 + 0.5) * 255), 0, 255);
        causticBytes[p4 + 2] = isW ? 255 : 0;
        causticBytes[p4 + 3] = THREE.MathUtils.clamp(Math.round((depth / 1.2) * 255), 0, 255);
      }
    }

    pos.needsUpdate = true;
    norm.needsUpdate = true;
    waterGeo.attributes.aDepth.needsUpdate = true;
    waterGeo.attributes.aWaveEnergy.needsUpdate = true;
    causticTexture.needsUpdate = true;
  }

  function updateParticles(dt, time, biolum, wobbleEnergy) {
    for (let i = 0; i < MAX_DROPS; i++) {
      const d = drops[i];
      if (!d.alive) {
        dummy.position.set(0, -20, 0);
        dummy.scale.setScalar(0.0001);
        dummy.updateMatrix();
        dropInst.setMatrixAt(i, dummy.matrix);
        continue;
      }
      d.life += dt;
      d.vy -= 8.8 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      if (d.life >= d.maxLife || d.y < tideLevel - 0.15) {
        d.alive = false;
        dummy.position.set(0, -20, 0);
        dummy.scale.setScalar(0.0001);
      } else {
        const s = d.scale * (1 - d.life / d.maxLife);
        dummy.position.set(d.x, d.y, d.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(s, s * 1.25, s);
      }
      dummy.updateMatrix();
      dropInst.setMatrixAt(i, dummy.matrix);
    }
    dropInst.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < MAX_RINGS; i++) {
      const r = rings[i];
      if (!r.alive) {
        dummy.position.set(0, -20, 0);
        dummy.scale.setScalar(0.0001);
        dummy.updateMatrix();
        ringInst.setMatrixAt(i, dummy.matrix);
        continue;
      }
      if (r.delay > 0) {
        r.delay -= dt;
        dummy.position.set(0, -20, 0);
        dummy.scale.setScalar(0.0001);
        dummy.updateMatrix();
        ringInst.setMatrixAt(i, dummy.matrix);
        continue;
      }
      r.age += dt;
      const p = r.age / r.maxAge;
      if (p >= 1) {
        r.alive = false;
        dummy.position.set(0, -20, 0);
        dummy.scale.setScalar(0.0001);
      } else {
        const s = 0.55 + p * r.maxScale;
        const fade = Math.max(0.04, 1 - p);
        dummy.position.set(r.x, tideLevel + 0.03, r.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(s * fade + s * 0.55, 1, s * fade + s * 0.55);
      }
      dummy.updateMatrix();
      ringInst.setMatrixAt(i, dummy.matrix);
    }
    ringInst.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < MAX_BUBBLES; i++) {
      const b = bubbles[i];
      b.y += b.speed * dt;
      if (b.y > Math.min(2.26, tideLevel - 0.04)) {
        b.y = 0.25 + Math.random() * 0.4;
        b.x = (Math.random() - 0.5) * 4.9;
        b.z = (Math.random() - 0.5) * 4.9;
      }
      const swayX = Math.sin(time * 1.6 + b.phase) * 0.04;
      const swayZ = Math.cos(time * 1.3 + b.phase) * 0.04;
      dummy.position.set(b.x + swayX, b.y, b.z + swayZ);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(b.scale);
      dummy.updateMatrix();
      bubbleInst.setMatrixAt(i, dummy.matrix);
    }
    bubbleInst.instanceMatrix.needsUpdate = true;

    flyMat.opacity = biolum * (0.78 + Math.min(0.22, wobbleEnergy * 0.25));
    flyInst.visible = biolum > 0.03;
    if (flyInst.visible) {
      for (let i = 0; i < MAX_FIREFLIES; i++) {
        const f = fireflies[i];
        const a = time * f.speed + f.phase;
        const pulse = 0.45 + 0.55 * Math.sin(time * 3.1 + f.phase * 2.3);
        const yPos = f.isShore
          ? tideLevel + 0.035 + Math.sin(a * 1.7) * 0.035
          : f.y + Math.sin(a * 1.3) * 0.18;
        dummy.position.set(
          f.x + Math.cos(a) * f.radius,
          yPos,
          f.z + Math.sin(a) * f.radius,
        );
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(pulse * (f.isShore ? 0.95 : 1.25));
        dummy.updateMatrix();
        flyInst.setMatrixAt(i, dummy.matrix);
      }
      flyInst.instanceMatrix.needsUpdate = true;
    }
  }

  function setTideLevel(level) {
    const clamped = THREE.MathUtils.clamp(level, 1.84, 2.32);
    if (Math.abs(clamped - tideLevel) < 1e-4) return;
    tideLevel = clamped;
    terrainUniforms.uTideLevel.value = tideLevel;
    rebuildMask();
  }

  function applyFlavor(f) {
    waterUniforms.uWaterShallow.value.copy(f.waterShallow);
    waterUniforms.uWaterDeep.value.copy(f.waterDeep);
    waterUniforms.uFoamColor.value.copy(f.foamColor);
    waterUniforms.uBiolum.value = f.biolumStrength;
    terrainUniforms.uCausticColor.value.copy(f.causticColor);
    terrainUniforms.uBiolum.value = f.biolumStrength;
    ringMat.color.copy(f.foamColor);
    dropMat.color.copy(f.isDark ? f.foamColor : LIGHT_DROP_COLOR);
  }

  function reset() {
    hCurr.fill(0);
    hPrev.fill(0);
    hNext.fill(0);
    for (const d of drops) d.alive = false;
    for (const r of rings) r.alive = false;
    injectRipple(0.8, 1.2, 0.45, -0.08);
  }

  function update(dt, jellyState, flavorCurrent) {
    applyFlavor(flavorCurrent);
    waterAccum = Math.min(waterAccum + dt, FIXED_WATER_DT * 3);
    while (waterAccum >= FIXED_WATER_DT) {
      stepWaterPDE(jellyState);
      waterAccum -= FIXED_WATER_DT;
    }
    syncWaterMeshAndCaustics(jellyState.time);
    updateParticles(dt, jellyState.time, flavorCurrent.biolumStrength, jellyState.energy);
  }

  // 开屏注入一道轻柔涟漪，首帧呈现生动水面波光
  injectRipple(0.7, 1.1, 0.5, -0.07);

  return {
    mesh: waterMesh,
    terrainMesh,
    causticTexture,
    getTideLevel: () => tideLevel,
    getSeabedHeight,
    isWaterAtXZ: (x, z) => isWaterAtXZ(x, z, tideLevel),
    setTideLevel,
    injectRipple,
    sampleWave,
    spawnSplash,
    spawnRing,
    spawnPlungeFX,
    reset,
    update,
    dispose() {
      scene.remove(terrainMesh, waterMesh, dropInst, ringInst, bubbleInst, flyInst);
      dropInst.dispose();
      ringInst.dispose();
      bubbleInst.dispose();
      flyInst.dispose();
      terrainGeo.dispose();
      terrainMat.dispose();
      waterGeo.dispose();
      waterMat.dispose();
      causticTexture.dispose();
      dropGeo.dispose();
      dropMat.dispose();
      ringTex.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      bubbleGeo.dispose();
      bubbleMat.dispose();
      flyGeo.dispose();
      flyMat.dispose();
    },
  };
}
