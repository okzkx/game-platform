/**
 * L1 京都枯山水池盆、420 颗实例化鹅卵石、青苔叠石、雪见石灯笼、双层相移 Voronoi 焦散与 Beer-Lambert 写实涟漪水面
 * 职责边界：严格消费 L0 pondMath 的 SDF 与水深场，确保池心 ≥68% 清澈留白、岸石干湿 roughness 梯度、
 * 低角菲涅耳封顶 ≤0.52 及全加色层 Alpha 通道保护。
 */
import * as THREE from 'three';
import {
  applySafeAdditiveBlending,
  bedDepth,
  clamp,
  createRng,
  GARDEN_ANCHORS,
  POND_BOUNDS,
  pondRho,
  ROCK_COLLIDERS,
  smoothstep,
  terrainElevation,
} from './pondMath.js';

/** 共享 GLSL 世界空间双层相移 Voronoi 焦散函数（尺度 0.3–0.8m，池底与卵石复用零重复） */
export const GLSL_DUAL_CAUSTICS = /* glsl */ `
vec2 zenHash22(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453123);
}

// 计算单层柔和 Voronoi 细胞棱线距离（F2 - F1 越小越靠近焦散亮网脊线）
float zenVoronoiRidge(vec2 uv, float phase) {
  vec2 n = floor(uv);
  vec2 f = fract(uv);
  float d1 = 8.0;
  float d2 = 8.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = zenHash22(n + g);
      o = 0.5 + 0.42 * sin(phase + 6.2831 * o);
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < d1) {
        d2 = d1;
        d1 = d;
      } else if (d < d2) {
        d2 = d;
      }
    }
  }
  float edge = sqrt(max(d2, 0.0)) - sqrt(max(d1, 0.0));
  return smoothstep(0.30, 0.025, edge);
}

// 双层反向相移 Voronoi 干涉焦散，叠加实时波动斜率折射扰动
float evalDualLayerCaustics(vec3 worldPos, vec3 sunDir, float timeSec, vec2 waveSlope) {
  float depth = max(0.0, -worldPos.y);
  if (depth < 0.015) return 0.0;
  vec2 refractShift = -sunDir.xz * depth * 0.34 + waveSlope * (0.28 + depth * 0.16);
  vec2 p = (worldPos.xz + refractShift) * 1.48;
  float c1 = zenVoronoiRidge(p + vec2(timeSec * 0.11, -timeSec * 0.07), timeSec * 0.72);
  float c2 = zenVoronoiRidge(p * 1.32 + vec2(-timeSec * 0.09, timeSec * 0.10) + 1.7, timeSec * 0.64 + 2.1);
  float net = clamp(c1 * 0.64 + c2 * 0.58 + (c1 * c2) * 0.68, 0.0, 1.45);
  // 随水深在 0.04–0.22m 渐入、深处柔和衰减，呈现自然浅潭光网层次
  float depthEnv = smoothstep(0.02, 0.22, depth) * exp(-0.38 * depth);
  return net * depthEnv;
}
`;

/** 离屏生成枯山水砂粒与青石微颗粒贴图 */
function createStoneNoiseTexture(size = 256, seed = 41) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const rng = createRng(seed);
  for (let i = 0; i < size * size; i++) {
    const base = 180 + Math.floor((rng() - 0.5) * 40);
    const speck = rng() > 0.92 ? -32 : rng() < 0.06 ? 22 : 0;
    const v = clamp(base + speck, 96, 236);
    img.data[i * 4] = v;
    img.data[i * 4 + 1] = clamp(v - 2, 92, 234);
    img.data[i * 4 + 2] = clamp(v - 5, 88, 230);
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 5);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 离屏生成柔和径向暖光晕贴图（专供保 Alpha 烛火与水灯柔晕，杜绝实心光球） */
function createSoftGlowTexture(size = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, 'rgba(255, 224, 152, 0.92)');
  g.addColorStop(0.28, 'rgba(255, 162, 68, 0.44)');
  g.addColorStop(0.62, 'rgba(220, 108, 36, 0.12)');
  g.addColorStop(1.0, 'rgba(180, 72, 20, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 构造有机风化鹅卵石与叠石几何体 */
function createOrganicRockGeometry(detail = 2, seed = 101, flattenY = 0.66) {
  const geo = new THREE.IcosahedronGeometry(1.0, detail);
  const pos = geo.attributes.position;
  const rng = createRng(seed);
  const p1 = rng() * 6.28;
  const p2 = rng() * 6.28;
  const p3 = rng() * 6.28;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const n =
      0.11 * Math.sin(x * 2.7 + p1) * Math.cos(z * 2.5 + p2) +
      0.07 * Math.cos(y * 3.3 + p3) +
      0.05 * Math.sin((x + z) * 4.1 + p2);
    const s = 1.0 + n;
    x *= s * 1.12;
    y *= s * flattenY;
    z *= s * 0.94;
    if (y < -0.25 * flattenY) {
      y = -0.25 * flattenY + (y + 0.25 * flattenY) * 0.45;
    }
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/** 为池床、卵石与叠石注入双层 Voronoi 水底焦散 + 岸石水线干湿 roughness/albedo 梯度 */
function patchUnderwaterCausticsAndWetness(material, sharedUniforms, isRock = false) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = sharedUniforms.uTime;
    shader.uniforms.uCausticStrength = sharedUniforms.uCausticStrength;
    shader.uniforms.uSunDir = sharedUniforms.uSunDir;
    shader.uniforms.uCausticColor = sharedUniforms.uCausticColor;
    shader.uniforms.tWave = sharedUniforms.tWave;
    shader.uniforms.uGridSize = sharedUniforms.uGridSize;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vZenWorldPos;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vec4 zenWp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          zenWp = instanceMatrix * zenWp;
        #endif
        zenWp = modelMatrix * zenWp;
        vZenWorldPos = zenWp.xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        uniform float uCausticStrength;
        uniform vec3 uSunDir;
        uniform vec3 uCausticColor;
        uniform sampler2D tWave;
        uniform vec2 uGridSize;
        varying vec3 vZenWorldPos;
        ${GLSL_DUAL_CAUSTICS}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        // 水线湿润梯度：水下 0.18 → +0.05m 0.32 → +0.15m 0.62 → 干区 0.86
        float zenWetBand = 1.0 - smoothstep(-0.02, 0.18, vZenWorldPos.y);
        float zenSubmerged = 1.0 - smoothstep(-0.04, 0.03, vZenWorldPos.y);
        float targetRough = mix(${isRock ? '0.84' : '0.86'}, 0.32, zenWetBand);
        targetRough = mix(targetRough, 0.18, zenSubmerged);
        roughnessFactor = clamp(mix(roughnessFactor, targetRough, 0.85), 0.15, 0.92);`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // 水线浸润带加深反照率（湿区约 ×0.66），呈现真实润泽青石
        float zenWetDarken = 1.0 - smoothstep(0.0, 0.16, vZenWorldPos.y);
        diffuseColor.rgb *= mix(1.0, 0.68, zenWetDarken * 0.72);`,
      )
      .replace(
        '#include <dithering_fragment>',
        `if (vZenWorldPos.y < -0.01 && uCausticStrength > 0.005) {
          vec2 wUv = clamp(vZenWorldPos.xz / uGridSize + 0.5, 0.005, 0.995);
          vec4 wSample = texture2D(tWave, wUv);
          float cNet = evalDualLayerCaustics(vZenWorldPos, uSunDir, uTime, wSample.gb);
          float waveFocus = clamp(1.0 + (abs(wSample.g) + abs(wSample.b)) * 0.45, 0.85, 1.45);
          // 焦散亮度封顶克制，呈现灵动丝滑光网而非过曝白斑
          vec3 causticAdd = uCausticColor * cNet * waveFocus * uCausticStrength * 0.34;
          gl_FragColor.rgb += causticAdd;
        }
        #include <dithering_fragment>`,
      );
  };
  material.customProgramCacheKey = () => (isRock ? 'zen-wet-rock-caustic-v1' : 'zen-basin-caustic-v1');
}

/** 构造京都浅池河床、湿润青石驳岸与枯山水砂纹外庭连续地形网格 */
function createBasinMesh(stoneTex, maxAnisotropy, sharedUniforms) {
  const segX = 128;
  const segZ = 104;
  const width = 26.0;
  const depth = 21.0;
  const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);

  const cDeepBed = new THREE.Color('#324844');
  const cShallowBed = new THREE.Color('#777265');
  const cWetStone = new THREE.Color('#424845');
  const cDryStone = new THREE.Color('#767b75');
  const cZenGravel = new THREE.Color('#d2cbb9');
  const cMossTint = new THREE.Color('#5a6b3c');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const rho = pondRho(x, z);
    let y = terrainElevation(x, z);

    const gravelMask = smoothstep(1.28, 1.52, rho);
    if (gravelMask > 0.001) {
      y += Math.sin(rho * 34.0) * 0.014 * gravelMask;
    }
    pos.setY(i, y);

    if (rho < 1.0) {
      const d = bedDepth(x, z);
      const t = clamp(d / 1.45, 0, 1);
      tmp.copy(cShallowBed).lerp(cDeepBed, t);
    } else if (rho < 1.32) {
      const dryT = smoothstep(0.02, 0.22, y);
      tmp.copy(cWetStone).lerp(cDryStone, dryT);
      const mossNoise = Math.sin(x * 1.7 + 0.9) * Math.cos(z * 1.9 - 0.6);
      if (mossNoise > 0.32 && y > 0.08) {
        tmp.lerp(cMossTint, (mossNoise - 0.32) * 0.48);
      }
    } else {
      const gT = smoothstep(1.26, 1.48, rho);
      const rakeShade = 1.0 + 0.045 * Math.sin(rho * 34.0);
      tmp.copy(cDryStone).lerp(cZenGravel, gT).multiplyScalar(rakeShade);
    }

    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  stoneTex.anisotropy = Math.min(8, maxAnisotropy);
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: stoneTex,
    roughness: 0.84,
    metalness: 0.02,
  });
  patchUnderwaterCausticsAndWetness(mat, sharedUniforms, false);

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return { mesh, geo, mat };
}

/** 构建 420 颗四色低饱和光滑河床鹅卵石 InstancedMesh（同步接收双层焦散） */
function createPebbleBed(stoneTex, sharedUniforms) {
  const count = 420;
  const geo = createOrganicRockGeometry(1, 307, 0.56);
  const mat = new THREE.MeshStandardMaterial({
    map: stoneTex,
    roughness: 0.22,
    metalness: 0.03,
  });
  patchUnderwaterCausticsAndWetness(mat, sharedUniforms, true);

  const inst = new THREE.InstancedMesh(geo, mat, count);
  inst.receiveShadow = true;
  inst.castShadow = false;

  const palette = [
    { color: new THREE.Color('#8b8478'), weight: 0.35 },
    { color: new THREE.Color('#b5ab9a'), weight: 0.65 },
    { color: new THREE.Color('#5e5a54'), weight: 0.85 },
    { color: new THREE.Color('#c9bfae'), weight: 0.94 },
    { color: new THREE.Color('#4a5d62'), weight: 1.0 },
  ];

  const rng = createRng(202611);
  const dummy = new THREE.Object3D();
  const cTmp = new THREE.Color();

  let placed = 0;
  let guard = 0;
  while (placed < count && guard < 4000) {
    guard += 1;
    const angle = rng() * Math.PI * 2;
    const radBias = Math.pow(rng(), 0.58);
    const rx = Math.cos(angle) * radBias * 5.65;
    const rz = Math.sin(angle) * radBias * 4.22;
    const rho = pondRho(rx, rz);
    if (rho > 0.97) continue;

    let blocked = false;
    for (let k = 0; k < ROCK_COLLIDERS.length; k++) {
      const rc = ROCK_COLLIDERS[k];
      if (Math.hypot(rx - rc.x, rz - rc.z) < rc.r * 0.85) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;

    const d = bedDepth(rx, rz);
    const radius = 0.065 + Math.pow(rng(), 1.55) * 0.145; // 直径 0.13–0.42
    const sx = radius * (0.85 + rng() * 0.42);
    const sy = radius * (0.48 + rng() * 0.34);
    const sz = radius * (0.82 + rng() * 0.38);

    dummy.position.set(rx, -d + sy * 0.32, rz);
    dummy.rotation.set((rng() - 0.5) * 0.35, rng() * Math.PI * 2, (rng() - 0.5) * 0.35);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    inst.setMatrixAt(placed, dummy.matrix);

    const pRoll = rng();
    let baseC = palette[0].color;
    for (let p = 0; p < palette.length; p++) {
      if (pRoll <= palette[p].weight) {
        baseC = palette[p].color;
        break;
      }
    }
    const shade = (0.88 + rng() * 0.24) * (0.78 + 0.22 * (1 - clamp(d / 1.6, 0, 1)));
    cTmp.copy(baseC).multiplyScalar(shade);
    inst.setColorAt(placed, cTmp);
    placed += 1;
  }

  inst.count = placed;
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  return { inst, geo, mat };
}

/** 沿岸青苔叠石与湿润青石驳岸压顶石（环抱四角，池心保留 ≥68% 清澈留白） */
function createMossyShoreRocks(stoneTex, sharedUniforms) {
  const group = new THREE.Group();
  const disposables = [];
  const rng = createRng(8817);

  const rockGeos = [
    createOrganicRockGeometry(2, 501, 0.72),
    createOrganicRockGeometry(2, 613, 0.62),
    createOrganicRockGeometry(2, 739, 0.82),
  ];
  disposables.push(...rockGeos);

  const rockMat = new THREE.MeshStandardMaterial({
    map: stoneTex,
    roughness: 0.78,
    metalness: 0.03,
    vertexColors: true,
  });
  patchUnderwaterCausticsAndWetness(rockMat, sharedUniforms, true);
  disposables.push(rockMat);

  const cStoneDry = new THREE.Color('#737873');
  const cStoneWet = new THREE.Color('#424845');
  const cMossTop = new THREE.Color('#5a6b3c');
  const cMossDark = new THREE.Color('#3f4f2e');
  const tmpC = new THREE.Color();

  for (const g of rockGeos) {
    const pos = g.attributes.position;
    const norm = g.attributes.normal;
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const ny = norm.getY(i);
      const py = pos.getY(i);
      const px = pos.getX(i);
      const pz = pos.getZ(i);
      const wetT = smoothstep(-0.35, 0.12, py);
      tmpC.copy(cStoneWet).lerp(cStoneDry, wetT);
      const mossPatch =
        smoothstep(0.42, 0.84, ny) *
        smoothstep(0.0, 0.25, py) *
        (0.55 + 0.45 * Math.sin(px * 3.1 + pz * 2.7));
      if (mossPatch > 0.08) {
        const mCol = py > 0.25 ? cMossTop : cMossDark;
        tmpC.lerp(mCol, clamp(mossPatch * 0.78, 0, 0.76));
      }
      col[i * 3] = tmpC.r;
      col[i * 3 + 1] = tmpC.g;
      col[i * 3 + 2] = tmpC.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }

  for (let i = 0; i < ROCK_COLLIDERS.length; i++) {
    const rc = ROCK_COLLIDERS[i];
    const mesh = new THREE.Mesh(rockGeos[i % rockGeos.length], rockMat);
    const elev = terrainElevation(rc.x, rc.z);
    const hScale = rc.r * (0.58 + rng() * 0.34);
    mesh.position.set(rc.x, elev + hScale * 0.22 - 0.08, rc.z);
    mesh.scale.set(rc.r * 0.94, hScale, rc.r * (0.84 + rng() * 0.2));
    mesh.rotation.set((rng() - 0.5) * 0.14, rng() * Math.PI * 2, (rng() - 0.5) * 0.14);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);

    const sub = new THREE.Mesh(rockGeos[(i + 1) % rockGeos.length], rockMat);
    const ang = Math.atan2(rc.z, rc.x) + (i % 2 === 0 ? 0.42 : -0.42);
    const sx = rc.x + Math.cos(ang) * rc.r * 0.76;
    const sz = rc.z + Math.sin(ang) * rc.r * 0.76;
    const sr = rc.r * 0.48;
    sub.position.set(sx, terrainElevation(sx, sz) + sr * 0.16 - 0.06, sz);
    sub.scale.set(sr * 1.05, sr * 0.54, sr * 0.88);
    sub.rotation.set(0, rng() * Math.PI * 2, 0);
    sub.castShadow = true;
    sub.receiveShadow = true;
    group.add(sub);
  }

  const rimCount = 28;
  for (let i = 0; i < rimCount; i++) {
    const t = (i / rimCount) * Math.PI * 2 + (rng() - 0.5) * 0.08;
    let lo = 3.5;
    let hi = 7.2;
    for (let b = 0; b < 7; b++) {
      const mid = (lo + hi) * 0.5;
      if (pondRho(Math.cos(t) * mid, Math.sin(t) * mid) < 1.05) lo = mid;
      else hi = mid;
    }
    const px = Math.cos(t) * hi;
    const pz = Math.sin(t) * hi;
    const s = 0.28 + rng() * 0.24;
    const stone = new THREE.Mesh(rockGeos[(i + 2) % rockGeos.length], rockMat);
    stone.position.set(px, terrainElevation(px, pz) + s * 0.08 - 0.06, pz);
    stone.scale.set(s * 1.25, s * 0.48, s * 0.96);
    stone.rotation.set(0, t + Math.PI * 0.5 + (rng() - 0.5) * 0.4, 0);
    stone.castShadow = true;
    stone.receiveShadow = true;
    group.add(stone);
  }

  return { group, disposables };
}

/** 构造独立保 Alpha 透明贴底双层焦散加色微光网格（严守 blendSrcAlpha = Zero, blendDstAlpha = One） */
function createCausticOverlayMesh(sharedUniforms) {
  const geo = new THREE.PlaneGeometry(POND_BOUNDS.gridW, POND_BOUNDS.gridD, 96, 72);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const depths = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const d = bedDepth(x, z);
    pos.setY(i, -d + 0.018);
    depths[i] = d;
  }
  geo.setAttribute('aDepth', new THREE.BufferAttribute(depths, 1));

  const mat = applySafeAdditiveBlending(
    new THREE.ShaderMaterial({
      uniforms: {
        uTime: sharedUniforms.uTime,
        uCausticStrength: sharedUniforms.uCausticStrength,
        uSunDir: sharedUniforms.uSunDir,
        uCausticColor: sharedUniforms.uCausticColor,
        tWave: sharedUniforms.tWave,
        uGridSize: sharedUniforms.uGridSize,
      },
      vertexShader: /* glsl */ `
        attribute float aDepth;
        varying vec3 vWorldPos;
        varying float vDepth;
        void main() {
          vDepth = aDepth;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uCausticStrength;
        uniform vec3 uSunDir;
        uniform vec3 uCausticColor;
        uniform sampler2D tWave;
        uniform vec2 uGridSize;
        varying vec3 vWorldPos;
        varying float vDepth;
        ${GLSL_DUAL_CAUSTICS}
        void main() {
          if (vDepth < 0.05 || uCausticStrength < 0.005) discard;
          vec2 wUv = clamp(vWorldPos.xz / uGridSize + 0.5, 0.005, 0.995);
          vec4 wSample = texture2D(tWave, wUv);
          float c = evalDualLayerCaustics(vWorldPos, uSunDir, uTime, wSample.gb);
          float alpha = clamp(c * uCausticStrength * 0.22 * smoothstep(0.05, 0.26, vDepth), 0.0, 0.24);
          gl_FragColor = vec4(uCausticColor, alpha);
        }
      `,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );

  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 2;
  return { mesh, geo, mat };
}

/**
 * 构建 128×128 自定义写实半透明水面着色器：
 * Beer-Lambert 深度透射 + 低角菲涅耳封顶 ≤0.52 + 1/120s 波动法线折射 + 克制太阳闪光 + 石灯/水灯暖倒影 + dt 衰减岸沫与雨环
 */
function createWaterSurface(waveTexture) {
  const geo = new THREE.PlaneGeometry(POND_BOUNDS.gridW, POND_BOUNDS.gridD, 127, 127);
  geo.rotateX(-Math.PI / 2);

  // 预写入每顶点静止水深 D(x,z) 与距岸边缘渐隐系数（确保水面严丝合缝贴合有机青石驳岸）
  const pos = geo.attributes.position;
  const depthAttr = new Float32Array(pos.count);
  const shoreAttr = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const rho = pondRho(x, z);
    depthAttr[i] = bedDepth(x, z);
    shoreAttr[i] = smoothstep(1.015, 0.96, rho);
  }
  geo.setAttribute('aDepth', new THREE.BufferAttribute(depthAttr, 1));
  geo.setAttribute('aShoreMask', new THREE.BufferAttribute(shoreAttr, 1));

  // 预分配 6 组水面倒影热光源点（0=雪见石灯笼，1..5=漂浮和纸水灯池，热循环零 GC）
  const reflectionLights = [];
  for (let i = 0; i < 6; i++) {
    reflectionLights.push(new THREE.Vector4(0, -10, 0, 0));
  }

  const uniforms = {
    tWave: { value: waveTexture },
    uGridSize: { value: new THREE.Vector2(POND_BOUNDS.gridW, POND_BOUNDS.gridD) },
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.55, 0.72, -0.42).normalize() },
    uSunColor: { value: new THREE.Color('#fff4dc') },
    uSkyTop: { value: new THREE.Color('#cfe0e6') },
    uSkyHor: { value: new THREE.Color('#f4efe0') },
    uWaterShallow: { value: new THREE.Color('#7bc8bc') },
    uWaterDeep: { value: new THREE.Color('#184b49') },
    uWaterRoughness: { value: 0.04 },
    uSparkle: { value: 0.92 },
    uRainAmount: { value: 0.0 },
    uLanternLights: { value: reflectionLights },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    vertexShader: /* glsl */ `
      uniform sampler2D tWave;
      uniform vec2 uGridSize;
      attribute float aDepth;
      attribute float aShoreMask;
      varying vec3 vWorldPos;
      varying vec2 vWaveUv;
      varying float vDepth;
      varying float vShoreMask;
      void main() {
        vDepth = aDepth;
        vShoreMask = aShoreMask;
        vec2 wUv = clamp(position.xz / uGridSize + 0.5, 0.004, 0.996);
        vWaveUv = wUv;
        float h = texture2D(tWave, wUv).r * aShoreMask;
        vec3 displaced = position + vec3(0.0, h * 0.78, 0.0);
        vec4 wp = modelMatrix * vec4(displaced, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tWave;
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uSkyTop;
      uniform vec3 uSkyHor;
      uniform vec3 uWaterShallow;
      uniform vec3 uWaterDeep;
      uniform float uWaterRoughness;
      uniform float uSparkle;
      uniform float uRainAmount;
      uniform vec4 uLanternLights[6];

      varying vec3 vWorldPos;
      varying vec2 vWaveUv;
      varying float vDepth;
      varying float vShoreMask;

      void main() {
        if (vShoreMask < 0.01) discard;

        vec4 w = texture2D(tWave, vWaveUv);
        float dhdx = w.g;
        float dhdz = w.b;
        float foam = w.a;

        // 极柔和低频微澜（频率 ≤4/m 严防高频锡箔噪面），与 1/120s 物理涟漪自然叠加
        vec3 V = normalize(cameraPosition - vWorldPos);
        float viewGrazing = clamp(V.y, 0.12, 1.0);
        float microScale = mix(0.008, 0.022, smoothstep(0.2, 0.7, viewGrazing));
        float mx = (sin(vWorldPos.x * 1.9 + uTime * 0.75) * cos(vWorldPos.z * 2.1 - uTime * 0.58)
                  + 0.5 * cos((vWorldPos.x - vWorldPos.z) * 2.8 + uTime * 0.9)) * microScale;
        float mz = (cos(vWorldPos.x * 2.0 - uTime * 0.62) * sin(vWorldPos.z * 1.8 + uTime * 0.70)
                  + 0.5 * sin((vWorldPos.x + vWorldPos.z) * 2.6 - uTime * 0.82)) * microScale;

        // 物理法线扰动适度限幅，确保低视角通透无镜面锯齿
        vec3 N = normalize(vec3(-(dhdx * 1.35 + mx), 1.0, -(dhdz * 1.35 + mz)));

        // 低角封顶菲涅耳（F0 = 0.02，掠射角严格上限 <= 0.52，杜绝白塑料板反光）
        float ndv = clamp(dot(N, V), 0.0, 1.0);
        float fresnel = min(0.52, 0.02 + 0.50 * pow(1.0 - ndv, 4.2));

        // Beer-Lambert 深度透射与颜色吸收 σ = (0.42, 0.13, 0.10)/m，兼顾清澈见卵石与深水黛绿
        float opticalDist = vDepth / max(viewGrazing, 0.32);
        vec3 transmittance = exp(-vec3(0.42, 0.13, 0.10) * opticalDist * 1.35);
        float depthRatio = clamp(1.0 - transmittance.r, 0.0, 1.0);
        vec3 waterBodyCol = mix(uWaterShallow, uWaterDeep, smoothstep(0.08, 0.88, depthRatio));

        // 模拟庭院竹林树影与天穹柔和反射色（绝不泛死白）
        vec3 R = reflect(-V, N);
        float skyGrad = clamp(R.y * 0.75 + 0.25, 0.0, 1.0);
        vec3 envRefl = mix(uSkyHor * 0.84, uSkyTop * 0.92, skyGrad);
        // 压入淡淡庭院树影绿调增强京都水庭实景感
        float canopyMask = smoothstep(0.15, 0.68, sin(vWorldPos.x * 0.65 + R.x * 2.2) * cos(vWorldPos.z * 0.58 + R.z * 2.1));
        envRefl = mix(envRefl, envRefl * vec3(0.76, 0.85, 0.78), canopyMask * 0.22);

        // 克制太阳波光高光（Blinn-Phong + 涟漪微闪）
        vec3 L = normalize(uSunDir);
        vec3 H = normalize(L + V);
        float shininess = mix(180.0, 42.0, clamp(uWaterRoughness * 6.0, 0.0, 1.0));
        float spec = pow(max(dot(N, H), 0.0), shininess) * (0.55 + uSparkle * 0.85);
        float wideSpec = pow(max(dot(N, H), 0.0), 22.0) * 0.10 * uSparkle;
        vec3 specCol = uSunColor * (spec + wideSpec);

        // 雪见石灯笼与 5 盏漂浮和纸水灯的水面暖橙波光倒影
        vec3 warmRefl = vec3(0.0);
        for (int i = 0; i < 6; i++) {
          vec4 lt = uLanternLights[i];
          if (lt.w > 0.005) {
            vec3 toLight = vec3(lt.x, lt.y, lt.z) - vWorldPos;
            float distSq = dot(toLight.xz, toLight.xz) + 0.28;
            vec3 lDir = normalize(toLight);
            vec3 hL = normalize(lDir + V);
            float lSpec = pow(max(dot(N, hL), 0.0), 34.0);
            float halo = 1.0 / (1.0 + distSq * 0.78);
            warmRefl += vec3(1.0, 0.62, 0.26) * lt.w * (lSpec * 0.58 + halo * 0.22);
          }
        }

        // 岸边柔和白沫 + 雨滴与大涟漪动态亮环（按 dt 指数衰减，绝不 240Hz 发白）
        float shoreLine = smoothstep(0.18, 0.02, vDepth) * vShoreMask;
        float foamMask = clamp(foam * (0.48 + uRainAmount * 0.22) + shoreLine * (0.12 + foam * 0.28), 0.0, 0.58);
        vec3 foamCol = mix(vec3(0.86, 0.92, 0.90), uSkyHor * 0.92, 0.45);

        vec3 finalRgb = mix(waterBodyCol, envRefl, fresnel) + specCol + warmRefl;
        finalRgb = mix(finalRgb, foamCol, foamMask * 0.65);

        // 浅滩极清澈见底（~0.24），深水与高菲涅耳处呈清润半透明（上限 0.68），严防糊住卵石与锦鲤
        float bodyAlpha = mix(0.20, 0.52, smoothstep(0.05, 1.35, vDepth));
        float alpha = clamp((bodyAlpha + fresnel * 0.34 + foamMask * 0.24) * vShoreMask, 0.0, 0.76);
        gl_FragColor = vec4(finalRgb, alpha);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0.0;
  mesh.renderOrder = 6;
  return { mesh, geo, mat, uniforms, reflectionLights };
}

/** 构造京都西北岸「雪见石灯笼（Yukimi-doro）」多部件雕塑（总高 1.05m，白昼零自发光、暮夜暖烛摇曳） */
function createYukimiLantern(stoneTex, glowTex) {
  const group = new THREE.Group();
  const { x, y, z } = GARDEN_ANCHORS.lanternPos;
  group.position.set(x, y, z);
  const disposables = [];

  const stoneMat = new THREE.MeshStandardMaterial({
    color: '#7d7a72',
    map: stoneTex,
    roughness: 0.84,
    metalness: 0.02,
  });
  const mossCapMat = new THREE.MeshStandardMaterial({
    color: '#636c52',
    map: stoneTex,
    roughness: 0.88,
    metalness: 0.02,
  });
  const paperMat = new THREE.MeshStandardMaterial({
    color: '#ebe3cf',
    emissive: new THREE.Color('#ff9b3d'),
    emissiveIntensity: 0.0,
    roughness: 0.9,
    metalness: 0.0,
  });
  const flameMat = new THREE.MeshBasicMaterial({
    color: '#ffd082',
    transparent: true,
    opacity: 0.0,
  });
  const glowMat = applySafeAdditiveBlending(
    new THREE.SpriteMaterial({
      map: glowTex,
      color: '#ff9b3d',
      opacity: 0.0,
    }),
  );
  disposables.push(stoneMat, mossCapMat, paperMat, flameMat, glowMat);

  const legGeo = new THREE.CylinderGeometry(0.042, 0.058, 0.42, 8);
  disposables.push(legGeo);
  for (let i = 0; i < 3; i++) {
    const ang = (i / 3) * Math.PI * 2 + 0.35;
    const leg = new THREE.Mesh(legGeo, stoneMat);
    leg.position.set(Math.cos(ang) * 0.17, 0.18, Math.sin(ang) * 0.17);
    leg.rotation.z = Math.cos(ang) * 0.24;
    leg.rotation.x = -Math.sin(ang) * 0.24;
    leg.castShadow = true;
    leg.receiveShadow = true;
    group.add(leg);
  }

  const midGeo = new THREE.CylinderGeometry(0.28, 0.21, 0.09, 6);
  disposables.push(midGeo);
  const midBase = new THREE.Mesh(midGeo, stoneMat);
  midBase.position.y = 0.4;
  midBase.castShadow = true;
  midBase.receiveShadow = true;
  group.add(midBase);

  const coreGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.22, 6);
  const pillarGeo = new THREE.BoxGeometry(0.036, 0.24, 0.036);
  disposables.push(coreGeo, pillarGeo);

  const paperCore = new THREE.Mesh(coreGeo, paperMat);
  paperCore.position.y = 0.56;
  group.add(paperCore);

  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2;
    const pillar = new THREE.Mesh(pillarGeo, stoneMat);
    pillar.position.set(Math.cos(ang) * 0.145, 0.56, Math.sin(ang) * 0.145);
    pillar.rotation.y = -ang;
    pillar.castShadow = true;
    group.add(pillar);
  }

  const roofGeo = new THREE.ConeGeometry(0.46, 0.23, 6);
  const rimGeo = new THREE.CylinderGeometry(0.47, 0.45, 0.045, 6);
  const finialGeo = new THREE.SphereGeometry(0.068, 10, 8);
  disposables.push(roofGeo, rimGeo, finialGeo);

  const roof = new THREE.Mesh(roofGeo, mossCapMat);
  roof.position.y = 0.81;
  roof.castShadow = true;
  roof.receiveShadow = true;
  group.add(roof);

  const roofRim = new THREE.Mesh(rimGeo, stoneMat);
  roofRim.position.y = 0.695;
  roofRim.castShadow = true;
  roofRim.receiveShadow = true;
  group.add(roofRim);

  const finial = new THREE.Mesh(finialGeo, stoneMat);
  finial.position.y = 0.96;
  finial.scale.set(1.0, 1.35, 1.0);
  finial.castShadow = true;
  group.add(finial);

  const flameGeo = new THREE.ConeGeometry(0.025, 0.07, 8);
  disposables.push(flameGeo);
  const flame = new THREE.Mesh(flameGeo, flameMat);
  flame.position.y = 0.53;
  group.add(flame);

  const glowSprite = new THREE.Sprite(glowMat);
  glowSprite.position.set(0, 0.56, 0);
  glowSprite.scale.set(1.25, 1.25, 1);
  glowSprite.renderOrder = 10;
  group.add(glowSprite);

  return {
    group,
    glowSprite,
    sync(curWeather, elapsed) {
      const em = curWeather.lanternEmissive;
      const flick = curWeather.lanternFlicker;
      paperMat.emissiveIntensity = em > 0.001 ? em * flick : 0.0;
      const litT = clamp(em / 2.35, 0, 1);
      flameMat.opacity = litT * 0.95;
      flame.scale.set(1, 0.92 + 0.14 * Math.sin(elapsed * 9.2), 1);
      glowMat.opacity = litT * 0.42 * flick;
      glowSprite.visible = litT > 0.01;
    },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}

export function createPondGarden(waveTexture, maxAnisotropy = 4) {
  const group = new THREE.Group();
  const stoneTex = createStoneNoiseTexture(256, 41);
  const glowTex = createSoftGlowTexture(128);

  const sharedCausticUniforms = {
    uTime: { value: 0 },
    uCausticStrength: { value: 1.0 },
    uSunDir: { value: new THREE.Vector3(0.55, 0.72, -0.42).normalize() },
    uCausticColor: { value: new THREE.Color('#fff2cc') },
    tWave: { value: waveTexture },
    uGridSize: { value: new THREE.Vector2(POND_BOUNDS.gridW, POND_BOUNDS.gridD) },
  };

  const basin = createBasinMesh(stoneTex, maxAnisotropy, sharedCausticUniforms);
  group.add(basin.mesh);

  const pebbles = createPebbleBed(stoneTex, sharedCausticUniforms);
  group.add(pebbles.inst);

  const rocks = createMossyShoreRocks(stoneTex, sharedCausticUniforms);
  group.add(rocks.group);

  const causticOverlay = createCausticOverlayMesh(sharedCausticUniforms);
  group.add(causticOverlay.mesh);

  const water = createWaterSurface(waveTexture);
  group.add(water.mesh);

  const yukimi = createYukimiLantern(stoneTex, glowTex);
  group.add(yukimi.group);

  const raycaster = new THREE.Raycaster();
  const waterPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const ndcTmp = new THREE.Vector2();
  const hitTmp = new THREE.Vector3();

  function raycastWaterPlane(ndcX, ndcY, camera, outHit) {
    ndcTmp.set(ndcX, ndcY);
    raycaster.setFromCamera(ndcTmp, camera);
    const ok = raycaster.ray.intersectPlane(waterPlane, hitTmp);
    if (!ok) return false;
    outHit.x = hitTmp.x;
    outHit.y = hitTmp.y;
    outHit.z = hitTmp.z;
    return true;
  }

  function sync(elapsed, curWeather, floatingLanterns = null) {
    sharedCausticUniforms.uTime.value = elapsed;
    sharedCausticUniforms.uCausticStrength.value = curWeather.causticStrength;
    sharedCausticUniforms.uSunDir.value.copy(curWeather.sunDir);
    sharedCausticUniforms.uCausticColor.value.copy(curWeather.sunColor);

    const wu = water.uniforms;
    wu.uTime.value = elapsed;
    wu.uSunDir.value.copy(curWeather.sunDir);
    wu.uSunColor.value.copy(curWeather.sunColor);
    wu.uSkyTop.value.copy(curWeather.skyTop);
    wu.uSkyHor.value.copy(curWeather.skyHor);
    wu.uWaterShallow.value.copy(curWeather.waterShallow);
    wu.uWaterDeep.value.copy(curWeather.waterDeep);
    wu.uWaterRoughness.value = curWeather.waterRoughness;
    wu.uSparkle.value = curWeather.waterSparkle;
    wu.uRainAmount.value = curWeather.rainAmount;

    // 0 号倒影源：西北角雪见石灯笼
    const stoneLit = curWeather.lanternEmissive > 0.01 ? curWeather.lanternEmissive * 0.45 * curWeather.lanternFlicker : 0;
    water.reflectionLights[0].set(
      GARDEN_ANCHORS.lanternPos.x,
      GARDEN_ANCHORS.lanternPos.y + 0.56,
      GARDEN_ANCHORS.lanternPos.z,
      stoneLit,
    );

    // 1..5 号倒影源：最多 5 盏漂浮和纸水灯
    for (let i = 0; i < 5; i++) {
      const slot = floatingLanterns && floatingLanterns[i];
      if (slot && slot.active && slot.alpha > 0.01) {
        water.reflectionLights[i + 1].set(
          slot.x,
          slot.y + 0.08,
          slot.z,
          slot.alpha * (0.25 + curWeather.floatingLanternEmissive * 0.52),
        );
      } else {
        water.reflectionLights[i + 1].set(0, -10, 0, 0);
      }
    }

    yukimi.sync(curWeather, elapsed);
  }

  function dispose() {
    basin.geo.dispose();
    basin.mat.dispose();
    pebbles.geo.dispose();
    pebbles.mat.dispose();
    for (const d of rocks.disposables) d.dispose();
    causticOverlay.geo.dispose();
    causticOverlay.mat.dispose();
    water.geo.dispose();
    water.mat.dispose();
    yukimi.dispose();
    stoneTex.dispose();
    glowTex.dispose();
  }

  return {
    group,
    waterMesh: water.mesh,
    warmupObjects: [yukimi.glowSprite, causticOverlay.mesh],
    sharedCausticUniforms,
    sync,
    raycastWaterPlane,
    dispose,
  };
}
