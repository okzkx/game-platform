/**
 * L1 京都枯山水池盆、420 颗平滑法线卵石、FBM 青苔叠石、雪见石灯笼、纤细双层 Voronoi 焦散与 Beer-Lambert 水面
 * 职责边界：严格消费 L0 pondMath 的 SDF 与水深场，确保池心 ≥68% 清澈留白、平滑焊接法线零三角高光伪影、
 * 水下石块防玻璃半球感、低角菲涅耳封顶 ≤0.52 及全加色层 Alpha 通道保护。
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

/** 共享 GLSL 世界空间纤细双层相移 Voronoi 焦散函数（经 pow(ridge, 3.2) 锐化纤细光丝，池底/卵石/鱼背复用） */
export const GLSL_DUAL_CAUSTICS = /* glsl */ `
vec2 zenHash22(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453123);
}

// 计算单层域扭曲柔光焦散脊线（水深驱动线宽，浅滩明晰、深处自然消融）
float zenVoronoiFilament(vec2 uv, float phase, float widthScale) {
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
  float ridge = smoothstep(0.22 * widthScale, 0.012, edge);
  return pow(ridge, 3.4);
}

// 双层域扭曲(Domain Warp)相移焦散：打破 Voronoi 直边胞格，深水快速溶解、低掠射角柔和衰减
float evalDualLayerCaustics(vec3 worldPos, vec3 sunDir, float timeSec, vec2 waveSlope) {
  float depth = max(0.0, -worldPos.y);
  if (depth < 0.02 || depth > 1.55) return 0.0;
  vec2 refractShift = -sunDir.xz * depth * 0.34 + waveSlope * (0.30 + depth * 0.16);
  vec2 baseP = (worldPos.xz + refractShift) * 1.22;

  // 双层域扭曲彻底消除规律蜂窝直边
  vec2 warp1 = vec2(
    sin(baseP.y * 1.35 + timeSec * 0.42) * 0.42 + cos((baseP.x + baseP.y) * 0.85 - timeSec * 0.31) * 0.24,
    cos(baseP.x * 1.28 - timeSec * 0.38) * 0.42 + sin((baseP.x - baseP.y) * 0.92 + timeSec * 0.27) * 0.24
  );
  vec2 warp2 = vec2(
    cos(baseP.y * 1.92 - timeSec * 0.51 + 1.8) * 0.36,
    sin(baseP.x * 1.84 + timeSec * 0.46 + 0.9) * 0.36
  );

  // 浅水区细亮、深水区收窄并指数溶解（exp(-2.35 * depth)），凸显浅滩→深潭层次
  float widthScale = mix(1.08, 0.55, smoothstep(0.18, 1.15, depth));
  float c1 = zenVoronoiFilament(baseP + warp1 + vec2(timeSec * 0.08, -timeSec * 0.05), timeSec * 0.65, widthScale);
  float c2 = zenVoronoiFilament(baseP * 1.62 + warp2 + vec2(-timeSec * 0.07, timeSec * 0.08) + vec2(3.7, 2.1), timeSec * 0.54 + 2.3, widthScale);
  float net = clamp(c1 * 0.66 + c2 * 0.48 + (c1 * c2) * 1.05, 0.0, 1.25);

  float depthEnv = smoothstep(0.02, 0.16, depth) * exp(-2.35 * depth);
  // 低俯角视角衰减，避免远景低角出现裂冰网纱感
  float viewVy = clamp(normalize(cameraPosition - worldPos).y, 0.0, 1.0);
  float grazingFade = smoothstep(0.18, 0.58, viewVy);
  return net * depthEnv * grazingFade;
}
`;

/** 离屏生成枯山水微颗粒青石/细砂纹理 */
function createStoneNoiseTexture(size = 256, seed = 41) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const rng = createRng(seed);
  for (let i = 0; i < size * size; i++) {
    const base = 186 + Math.floor((rng() - 0.5) * 34);
    const speck = rng() > 0.93 ? -26 : rng() < 0.06 ? 18 : 0;
    const v = clamp(base + speck, 108, 232);
    img.data[i * 4] = v;
    img.data[i * 4 + 1] = clamp(v - 2, 104, 230);
    img.data[i * 4 + 2] = clamp(v - 5, 100, 226);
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

/** 离屏生成单一共享柔和径向暖光晕贴图（供雪见石灯笼与 5 槽漂浮水灯复用） */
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

/**
 * 纯 JS 位置量化法线平滑焊接（不破坏非索引 Polyhedron UV 经度缝，彻底消除三角平直面与白色切面高光）
 */
function weldSmoothNormalsPreserveUv(geo) {
  geo.computeVertexNormals();
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const acc = new Map();
  const keys = new Array(pos.count);

  for (let i = 0; i < pos.count; i++) {
    const k = `${Math.round(pos.getX(i) * 2000)},${Math.round(pos.getY(i) * 2000)},${Math.round(pos.getZ(i) * 2000)}`;
    keys[i] = k;
    let sum = acc.get(k);
    if (!sum) {
      sum = [0, 0, 0];
      acc.set(k, sum);
    }
    sum[0] += norm.getX(i);
    sum[1] += norm.getY(i);
    sum[2] += norm.getZ(i);
  }

  for (let i = 0; i < pos.count; i++) {
    const sum = acc.get(keys[i]);
    const len = Math.hypot(sum[0], sum[1], sum[2]) || 1;
    norm.setXYZ(i, sum[0] / len, sum[1] / len, sum[2] / len);
  }
  norm.needsUpdate = true;
}

/**
 * 构造高细分平滑多频 FBM 风化溪石几何体（卵石 detail=2，岸畔大石 detail=3，零低模硬棱角）
 */
function createOrganicRockGeometry(detail = 3, seed = 101, flattenY = 0.66, fbmAmp = 0.085) {
  const geo = new THREE.IcosahedronGeometry(1.0, detail);
  const pos = geo.attributes.position;
  const rng = createRng(seed);
  const p1 = rng() * 6.28;
  const p2 = rng() * 6.28;
  const p3 = rng() * 6.28;
  const p4 = rng() * 6.28;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    // 三频伪 FBM 柔和起伏，塑造京都自然水蚀风化肌理
    const oct1 = Math.sin(x * 2.1 + p1) * Math.cos(z * 1.9 + p2) * 0.56;
    const oct2 = Math.cos(y * 3.8 + x * 2.9 + p3) * 0.28;
    const oct3 = Math.sin((x - z) * 5.6 + y * 4.4 + p4) * 0.16;
    const s = 1.0 + (oct1 + oct2 + oct3) * fbmAmp;

    x *= s * 1.12;
    y *= s * flattenY;
    z *= s * 0.94;
    if (y < -0.26 * flattenY) {
      y = -0.26 * flattenY + (y + 0.26 * flattenY) * 0.45;
    }
    pos.setXYZ(i, x, y, z);
  }
  weldSmoothNormalsPreserveUv(geo);
  return geo;
}

/**
 * 为池床、卵石与叠石注入：
 * 1. 纤细双层 Voronoi 焦散；2. 三平面破碎青苔（仅岸畔叠石）；3. 水下蓝绿吸收防玻璃半球感与干湿粗糙度梯度
 */
function patchUnderwaterCausticsAndWetness(material, sharedUniforms, mode = 'basin') {
  const isBoulder = mode === 'boulder';
  const isPebble = mode === 'pebble';

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = sharedUniforms.uTime;
    shader.uniforms.uCausticStrength = sharedUniforms.uCausticStrength;
    shader.uniforms.uSunDir = sharedUniforms.uSunDir;
    shader.uniforms.uCausticColor = sharedUniforms.uCausticColor;
    shader.uniforms.uRainAmount = sharedUniforms.uRainAmount;
    shader.uniforms.tWave = sharedUniforms.tWave;
    shader.uniforms.uGridSize = sharedUniforms.uGridSize;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vZenWorldPos;
        varying vec3 vZenWorldNormal;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vec4 zenWp = vec4(transformed, 1.0);
        vec3 zenWn = objectNormal;
        #ifdef USE_INSTANCING
          zenWp = instanceMatrix * zenWp;
          zenWn = mat3(instanceMatrix) * zenWn;
        #endif
        zenWp = modelMatrix * zenWp;
        vZenWorldPos = zenWp.xyz;
        vZenWorldNormal = normalize(mat3(modelMatrix) * zenWn);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        uniform float uCausticStrength;
        uniform vec3 uSunDir;
        uniform vec3 uCausticColor;
        uniform float uRainAmount;
        uniform sampler2D tWave;
        uniform vec2 uGridSize;
        varying vec3 vZenWorldPos;
        varying vec3 vZenWorldNormal;
        ${GLSL_DUAL_CAUSTICS}
        // 大尺度连片西芳寺深苔 FBM 噪声（避免均匀小点迷彩斑）
        float zenVNoise2(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          float a = fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453);
          float b = fract(sin(dot(i + vec2(1.0, 0.0), vec2(127.1, 311.7))) * 43758.5453);
          float c = fract(sin(dot(i + vec2(0.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
          float d = fract(sin(dot(i + vec2(1.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
          return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
        }
        float zenMossNoise3(vec3 p) {
          vec2 q = p.xz * 0.92 + vec2(p.y * 0.8, -p.y * 0.7);
          float v = 0.58 * zenVNoise2(q);
          v += 0.26 * zenVNoise2(q * 2.3 + vec2(5.2, 1.3));
          v += 0.16 * zenVNoise2(q * 5.1 + vec2(2.7, 8.9));
          return v;
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        // 岸畔大石与水下石块保持厚重粗哑漫反射（roughness 0.78–0.94），彻底杜绝半透明玻璃罩反光感
        float zenWetBand = 1.0 - smoothstep(-0.02, 0.16, vZenWorldPos.y);
        float zenSubmerged = 1.0 - smoothstep(-0.04, 0.03, vZenWorldPos.y);
        float targetRough = mix(${isPebble ? '0.52' : '0.90'}, ${isBoulder ? '0.80' : '0.56'}, zenWetBand);
        targetRough = mix(targetRough, ${isBoulder ? '0.84' : isPebble ? '0.46' : '0.62'}, zenSubmerged);
        roughnessFactor = clamp(mix(roughnessFactor, targetRough, 0.92), ${isBoulder ? '0.78' : '0.44'}, 0.95);`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float zenWetDark = 1.0 - smoothstep(0.0, 0.15, vZenWorldPos.y);
        diffuseColor.rgb *= mix(1.0, 0.68, zenWetDark * 0.74);
        if (vZenWorldPos.y < -0.01) {
          float subD = clamp(-vZenWorldPos.y / 1.45, 0.0, 1.0);
          // 晴日水下为深翠吸收 #2F6E6A，细雨夜庭压入冷靛基色 #0B1B30 杜绝水底发棕
          vec3 waterAbsorb = mix(vec3(0.038, 0.135, 0.128), vec3(0.014, 0.035, 0.072), uRainAmount);
          diffuseColor.rgb = mix(diffuseColor.rgb, waterAbsorb, clamp(subD * ${isBoulder ? '0.62' : '0.42'} + uRainAmount * 0.45, 0.0, 0.85));
        }
        ${
          isBoulder
            ? `
        // 龙安寺低饱和深暗京都青苔（仅在石顶背阴自然聚集，压暗偏冷杜绝黄绿跳色）
        float mossUp = smoothstep(0.62, 0.90, vZenWorldNormal.y) * smoothstep(0.08, 0.26, vZenWorldPos.y);
        float mossN = zenMossNoise3(vZenWorldPos);
        float mossMask = clamp(mossUp * smoothstep(0.45, 0.70, mossN) * 0.66, 0.0, 0.62);
        vec3 mossCol = mix(vec3(0.048, 0.072, 0.036), vec3(0.082, 0.108, 0.048), clamp((mossN - 0.42) * 1.8, 0.0, 1.0));
        diffuseColor.rgb = mix(diffuseColor.rgb, mossCol, mossMask);`
            : ''
        }`,
      )
      .replace(
        '#include <dithering_fragment>',
        `if (vZenWorldPos.y < -0.015 && uCausticStrength > 0.005) {
          vec2 wUv = clamp(vZenWorldPos.xz / uGridSize + 0.5, 0.005, 0.995);
          vec4 wSample = texture2D(tWave, wUv);
          float cNet = evalDualLayerCaustics(vZenWorldPos, uSunDir, uTime, wSample.gb);
          float waveFocus = clamp(1.0 + (abs(wSample.g) + abs(wSample.b)) * 0.35, 0.88, 1.35);
          vec3 causticAdd = uCausticColor * cNet * waveFocus * uCausticStrength * ${isBoulder ? '0.10' : '0.24'};
          gl_FragColor.rgb += causticAdd;
        }
        #include <dithering_fragment>`,
      );
  };
  material.customProgramCacheKey = () => `zen-surf-${mode}-v3`;
}

/** 构造京都浅池河床、湿润青石驳岸与枯山水砂纹外庭连续地形网格 */
function createBasinMesh(stoneTex, maxAnisotropy, sharedUniforms) {
  const segX = 128;
  const segZ = 104;
  const width = 28.0;
  const depth = 22.0;
  const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);

  // 紧凑岸边湿石带（ρ∈[1.0,1.08]）随即转入清朗京都白砂耙纹，彻底根除池周宽厚深灰脏晕
  const cDeepBed = new THREE.Color('#1f3432');
  const cShallowBed = new THREE.Color('#5a5a52');
  const cWetStone = new THREE.Color('#4a504d');
  const cDryStone = new THREE.Color('#9ea099');
  const cZenGravel = new THREE.Color('#d4cec0');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const rho = pondRho(x, z);
    let y = terrainElevation(x, z);

    // 龙安寺式全天候清晰同心枯山水白砂耙纹（高光脊 + 沟槽 AO 阴影对比，晴日与朝雾同样立体可见）
    const gravelMask = smoothstep(1.1, 1.22, rho);
    if (gravelMask > 0.001) {
      y += Math.sin(rho * 46.0) * 0.038 * gravelMask;
    }
    pos.setY(i, y);

    if (rho < 1.0) {
      const d = bedDepth(x, z);
      const t = clamp(d / 1.45, 0, 1);
      tmp.copy(cShallowBed).lerp(cDeepBed, t);
    } else if (rho < 1.1) {
      const dryT = smoothstep(1.0, 1.1, rho);
      tmp.copy(cWetStone).lerp(cDryStone, dryT);
    } else {
      const gT = smoothstep(1.09, 1.2, rho);
      const ridge = Math.sin(rho * 46.0);
      const rakeShade = 0.96 + 0.14 * ridge - 0.05 * (1.0 - ridge * ridge);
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
    roughness: 0.88,
    metalness: 0.01,
  });
  patchUnderwaterCausticsAndWetness(mat, sharedUniforms, 'basin');

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return { mesh, geo, mat };
}

/** 构建 420 颗高圆润平滑法线河床鹅卵石 InstancedMesh（detail=2 + 粗糙度 ≥0.38 彻底消灭白三角高光） */
function createPebbleBed(stoneTex, sharedUniforms) {
  const count = 420;
  const geo = createOrganicRockGeometry(2, 307, 0.54, 0.065);
  const mat = new THREE.MeshStandardMaterial({
    map: stoneTex,
    roughness: 0.44,
    metalness: 0.01,
  });
  patchUnderwaterCausticsAndWetness(mat, sharedUniforms, 'pebble');

  const inst = new THREE.InstancedMesh(geo, mat, count);
  inst.receiveShadow = true;
  inst.castShadow = false;

  const palette = [
    { color: new THREE.Color('#7f796e'), weight: 0.35 },
    { color: new THREE.Color('#a49b8b'), weight: 0.65 },
    { color: new THREE.Color('#53504b'), weight: 0.85 },
    { color: new THREE.Color('#b9b09f'), weight: 0.94 },
    { color: new THREE.Color('#44565a'), weight: 1.0 },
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
      if (Math.hypot(rx - rc.x, rz - rc.z) < rc.r * 0.88) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;

    const d = bedDepth(rx, rz);
    const radius = 0.065 + Math.pow(rng(), 1.55) * 0.145;
    const sx = radius * (0.86 + rng() * 0.38);
    const sy = radius * (0.46 + rng() * 0.3);
    const sz = radius * (0.82 + rng() * 0.36);

    dummy.position.set(rx, -d + sy * 0.28, rz);
    dummy.rotation.set((rng() - 0.5) * 0.28, rng() * Math.PI * 2, (rng() - 0.5) * 0.28);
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
    const shade = (0.84 + rng() * 0.24) * (0.76 + 0.24 * (1 - clamp(d / 1.6, 0, 1)));
    cTmp.copy(baseC).multiplyScalar(shade);
    inst.setColorAt(placed, cTmp);
    placed += 1;
  }

  inst.count = placed;
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  inst.computeBoundingSphere();
  return { inst, geo, mat };
}

/** 沿岸高细分平滑 FBM 青苔叠石（detail=3 杜绝低模多边形，破碎三平面青苔由着色器驱动） */
function createMossyShoreRocks(stoneTex, sharedUniforms) {
  const group = new THREE.Group();
  const disposables = [];
  const rng = createRng(8817);

  const rockGeos = [
    createOrganicRockGeometry(3, 501, 0.7, 0.095),
    createOrganicRockGeometry(3, 613, 0.6, 0.09),
    createOrganicRockGeometry(3, 739, 0.78, 0.088),
  ];
  disposables.push(...rockGeos);

  const rockMat = new THREE.MeshStandardMaterial({
    color: '#6b706b',
    map: stoneTex,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.14, // 粗哑花岗岩严禁反射高光天空，彻底消除水下玻璃半球感
  });
  patchUnderwaterCausticsAndWetness(rockMat, sharedUniforms, 'boulder');
  disposables.push(rockMat);

  // 将 48 块岸畔大叠石与压岸石按 3 套几何原型合批为 3 个 InstancedMesh（大幅削减约 90 次 DrawCall）
  const buckets = [[], [], []];
  const pushTransform = (bucketIdx, px, py, pz, rx, ry, rz, sx, sy, sz) => {
    buckets[bucketIdx].push({ px, py, pz, rx, ry, rz, sx, sy, sz });
  };

  for (let i = 0; i < ROCK_COLLIDERS.length; i++) {
    const rc = ROCK_COLLIDERS[i];
    const elev = terrainElevation(rc.x, rc.z);
    const hScale = rc.r * (0.58 + rng() * 0.28);
    // 确保全部岸畔叠石稳健露出水面形成干湿分界，杜绝半浸圆顶像玻璃罩
    const rockY = Math.max(0.06, elev + hScale * 0.22);
    pushTransform(
      i % 3,
      rc.x,
      rockY,
      rc.z,
      (rng() - 0.5) * 0.14,
      rng() * Math.PI * 2,
      (rng() - 0.5) * 0.14,
      rc.r * 0.92,
      hScale,
      rc.r * (0.82 + rng() * 0.2),
    );

    const ang = Math.atan2(rc.z, rc.x) + (i % 2 === 0 ? 0.42 : -0.42);
    const sx = rc.x + Math.cos(ang) * rc.r * 0.78;
    const sz = rc.z + Math.sin(ang) * rc.r * 0.78;
    const sr = rc.r * 0.46;
    pushTransform(
      (i + 1) % 3,
      sx,
      Math.max(0.04, terrainElevation(sx, sz) + sr * 0.18),
      sz,
      0,
      rng() * Math.PI * 2,
      0,
      sr * 1.04,
      sr * 0.52,
      sr * 0.88,
    );
  }

  const rimCount = 28;
  for (let i = 0; i < rimCount; i++) {
    const t = (i / rimCount) * Math.PI * 2 + (rng() - 0.5) * 0.08;
    let lo = 3.5;
    let hi = 7.2;
    for (let b = 0; b < 7; b++) {
      const mid = (lo + hi) * 0.5;
      if (pondRho(Math.cos(t) * mid, Math.sin(t) * mid) < 1.06) lo = mid;
      else hi = mid;
    }
    const px = Math.cos(t) * hi;
    const pz = Math.sin(t) * hi;
    const s = 0.26 + rng() * 0.22;
    pushTransform(
      (i + 2) % 3,
      px,
      terrainElevation(px, pz) + s * 0.06 - 0.05,
      pz,
      0,
      t + Math.PI * 0.5 + (rng() - 0.5) * 0.4,
      0,
      s * 1.24,
      s * 0.46,
      s * 0.94,
    );
  }

  const dummy = new THREE.Object3D();
  for (let b = 0; b < 3; b++) {
    const list = buckets[b];
    if (list.length === 0) continue;
    const inst = new THREE.InstancedMesh(rockGeos[b], rockMat, list.length);
    inst.castShadow = true;
    inst.receiveShadow = true;
    for (let k = 0; k < list.length; k++) {
      const tr = list[k];
      dummy.position.set(tr.px, tr.py, tr.pz);
      dummy.rotation.set(tr.rx, tr.ry, tr.rz);
      dummy.scale.set(tr.sx, tr.sy, tr.sz);
      dummy.updateMatrix();
      inst.setMatrixAt(k, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    disposables.push(inst);
    group.add(inst);
  }

  return { group, disposables };
}

/** 构造独立保 Alpha 透明贴底纤细双层焦散微光网格（亮度克制 ≤0.11，严守 Alpha 保护） */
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
          if (vDepth < 0.06 || uCausticStrength < 0.005) discard;
          vec2 wUv = clamp(vWorldPos.xz / uGridSize + 0.5, 0.005, 0.995);
          vec4 wSample = texture2D(tWave, wUv);
          float c = evalDualLayerCaustics(vWorldPos, uSunDir, uTime, wSample.gb);
          float alpha = clamp(c * uCausticStrength * 0.11 * smoothstep(0.06, 0.28, vDepth), 0.0, 0.12);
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
 * Beer-Lambert 深度吸收 + 低角菲涅耳封顶 ≤0.52 + 纵向拉伸水灯暖倒影 + 夜雨深靛镜水与细腻雨滴环
 */
function createWaterSurface(waveTexture) {
  const geo = new THREE.PlaneGeometry(POND_BOUNDS.gridW, POND_BOUNDS.gridD, 127, 127);
  geo.rotateX(-Math.PI / 2);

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
    uWaterShallow: { value: new THREE.Color('#5faea3') },
    uWaterDeep: { value: new THREE.Color('#163e3c') },
    uWaterRoughness: { value: 0.045 },
    uSparkle: { value: 0.72 },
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

      // 细雨夜庭片元级诗意纤细同心雨环（稀疏随机落点 + 月光方向性受光弧段，无规整网格与硬白贴片）
      float evalRainConcentricRings(vec2 xz, float timeSec, vec2 waveSlope) {
        vec2 cellScale = xz * 0.68 + waveSlope * 0.12;
        vec2 baseCell = floor(cellScale);
        vec2 localUv = fract(cellScale);
        vec2 moonDir = normalize(vec2(-0.45, 0.85));
        float acc = 0.0;
        for (int j = -1; j <= 1; j++) {
          for (int i = -1; i <= 1; i++) {
            vec2 nb = baseCell + vec2(float(i), float(j));
            vec2 h = fract(sin(vec2(dot(nb, vec2(127.1, 311.7)), dot(nb, vec2(269.5, 183.3)))) * 43758.5453);
            float h3 = fract(sin(dot(nb, vec2(419.2, 371.9))) * 43758.5453);
            if (h3 < 0.36) continue;
            float cycle = fract(timeSec * (0.36 + h.x * 0.28) + h.y * 6.2831);
            vec2 center = vec2(float(i), float(j)) + 0.10 + 0.80 * h;
            vec2 toPix = localUv - center;
            float dist = length(toPix);
            float r1 = 0.04 + cycle * 0.48;
            float r2 = 0.03 + max(0.0, (cycle - 0.18) * 0.40);
            float ring1 = exp(-pow((dist - r1) / 0.015, 2.0));
            float ring2 = exp(-pow((dist - r2) / 0.013, 2.0)) * 0.46 * smoothstep(0.16, 0.24, cycle);
            // 月光斜照弧光调制：向月一侧清晰银青微光、背光一侧柔暗退让
            float dirSheen = 0.36 + 0.64 * (0.5 + 0.5 * dot(toPix / max(dist, 0.001), moonDir));
            float fade = smoothstep(0.02, 0.14, cycle) * pow(1.0 - cycle, 1.75);
            acc += (ring1 + ring2) * dirSheen * fade;
          }
        }
        return clamp(acc, 0.0, 0.95);
      }

      void main() {
        if (vShoreMask < 0.01) discard;

        vec4 w = texture2D(tWave, vWaveUv);
        float dhdx = w.g;
        float dhdz = w.b;
        float foam = w.a;

        vec3 V = normalize(cameraPosition - vWorldPos);
        float viewGrazing = clamp(V.y, 0.12, 1.0);
        float microScale = mix(0.006, 0.018, smoothstep(0.2, 0.7, viewGrazing));
        float mx = (sin(vWorldPos.x * 1.9 + uTime * 0.75) * cos(vWorldPos.z * 2.1 - uTime * 0.58)
                  + 0.45 * cos((vWorldPos.x - vWorldPos.z) * 2.8 + uTime * 0.9)) * microScale;
        float mz = (cos(vWorldPos.x * 2.0 - uTime * 0.62) * sin(vWorldPos.z * 1.8 + uTime * 0.70)
                  + 0.45 * sin((vWorldPos.x + vWorldPos.z) * 2.6 - uTime * 0.82)) * microScale;

        vec3 N = normalize(vec3(-(dhdx * 1.45 + mx), 1.0, -(dhdz * 1.45 + mz)));

        // 低角封顶菲涅耳（F0 = 0.02，掠射角严格上限 <= 0.52；夜雨进一步克制反射深度防发灰泛白）
        float ndv = clamp(dot(N, V), 0.0, 1.0);
        float maxFres = mix(0.50, 0.30, uRainAmount);
        float fresnel = min(maxFres, 0.02 + (maxFres - 0.02) * pow(1.0 - ndv, 4.2));

        // Beer-Lambert 深度透射吸收 σ = (0.42, 0.13, 0.10)/m
        float opticalDist = vDepth / max(viewGrazing, 0.34);
        vec3 transmittance = exp(-vec3(0.42, 0.13, 0.10) * opticalDist * 1.45);
        float depthRatio = clamp(1.0 - transmittance.r, 0.0, 1.0);
        vec3 waterBodyCol = mix(uWaterShallow, uWaterDeep, smoothstep(0.06, 0.86, depthRatio));

        // 天空渐变反射（焦散减弱后以柔和天空梯度托住池面水感，夜雨压深至 #0c1626 绝不发灰）
        vec3 R = reflect(-V, N);
        float skyGrad = clamp(R.y * 0.72 + 0.28, 0.0, 1.0);
        vec3 envRefl = mix(uSkyHor * mix(0.76, 0.44, uRainAmount), uSkyTop * mix(0.88, 0.52, uRainAmount), skyGrad);
        float canopyMask = smoothstep(0.18, 0.70, sin(vWorldPos.x * 0.62 + R.x * 2.0) * cos(vWorldPos.z * 0.56 + R.z * 1.9));
        envRefl = mix(envRefl, envRefl * vec3(0.74, 0.84, 0.76), canopyMask * 0.24);

        // 日光波光高光（雨夜彻底关闭宽面积光斑，只留细腻雨滴涟漪微光）
        vec3 L = normalize(uSunDir);
        vec3 H = normalize(L + V);
        float shininess = mix(220.0, 96.0, clamp(uWaterRoughness * 5.0, 0.0, 1.0));
        float spec = pow(max(dot(N, H), 0.0), shininess) * uSparkle * 0.85;
        float wideSpec = pow(max(dot(N, H), 0.0), 36.0) * 0.07 * uSparkle * (1.0 - uRainAmount);
        vec3 specCol = uSunColor * (spec + wideSpec);

        // 涟漪法线受光细线波环 + 细雨夜庭片元级克制月光同心雨环
        float slopeMag = length(vec2(dhdx, dhdz));
        float fineRing = smoothstep(0.07, 0.34, slopeMag);
        float rainConcentric = uRainAmount > 0.04 ? evalRainConcentricRings(vWorldPos.xz, uTime, vec2(dhdx, dhdz)) * uRainAmount : 0.0;
        vec3 rippleCatch = mix(uSunColor, vec3(0.48, 0.68, 0.90), uRainAmount) * fineRing * (0.14 + uRainAmount * 0.24);
        rippleCatch += vec3(0.46, 0.66, 0.88) * rainConcentric * 0.24;

        // 暮色与低视角增强紫金/天穹菲涅耳反射层次，消除玻璃板感
        float duskSkyBoost = clamp(0.14 + fresnel * 0.55, 0.0, 0.68);
        vec3 duskSkyRefl = mix(uSkyHor, uSkyTop, clamp(vWaveUv.y * 0.85 + 0.1, 0.0, 1.0));
        envRefl = mix(envRefl, duskSkyRefl * mix(0.92, 0.55, uRainAmount), duskSkyBoost * 0.45);

        // 岚山灯会式连续自然摇曳纵向光柱倒影（以平滑双频相位抖动与实时波斜率替代周期条纹，彻底杜绝百叶窗栅格）
        vec3 warmRefl = vec3(0.0);
        vec2 camFwdXZ = normalize(vec2(vWorldPos.x - cameraPosition.x, vWorldPos.z - cameraPosition.z) + 1e-4);
        vec2 camRightXZ = vec2(-camFwdXZ.y, camFwdXZ.x);
        for (int i = 0; i < 6; i++) {
          vec4 lt = uLanternLights[i];
          if (lt.w > 0.005) {
            vec2 delta = vWorldPos.xz - lt.xz;
            float along = dot(delta, camFwdXZ);
            float across = dot(delta, camRightXZ);
            // 沿波面自然左右微晃的连续光柱核心（无等距横切条纹）
            float sway = (dhdx * 0.24 + sin(along * 4.3 + across * 5.7 - uTime * 1.9) * 0.045);
            float spreadW = 0.24 + max(0.0, -along) * 0.14;
            float xNorm = (across + sway) / spreadW;
            float colProfile = exp(-xNorm * xNorm * 1.65) * exp(-max(0.0, -along + 0.08) * 1.15 - max(0.0, along) * 4.2);
            // 叠加细微非周期水面波光碎闪（随距离平滑衰减，绝无等距横条）
            float shimmer = 0.78 + 0.22 * sin(along * 6.5 + dhdz * 11.0 - uTime * 2.4) * cos(across * 9.2 + uTime * 1.6);
            float localPool = exp(-dot(delta, delta) * 2.4);
            warmRefl += vec3(1.0, 0.56, 0.20) * lt.w * (colProfile * shimmer * 0.54 + localPool * 0.16);
          }
        }

        // 岸边微沫与雨滴环（夜雨关闭模糊团雾沫，全权交由上方 crisp fineRing 呈现清冽雨环）
        float shoreLine = smoothstep(0.16, 0.02, vDepth) * vShoreMask;
        float foamMask = clamp(foam * mix(0.46, 0.06, uRainAmount) + shoreLine * (0.09 + foam * 0.16) * (1.0 - uRainAmount * 0.7), 0.0, 0.44);
        vec3 foamCol = mix(vec3(0.84, 0.90, 0.88), vec3(0.44, 0.64, 0.88), uRainAmount);

        vec3 finalRgb = mix(waterBodyCol, envRefl, fresnel) + specCol + rippleCatch + warmRefl;
        finalRgb = mix(finalRgb, foamCol, foamMask * 0.55);

        // 夜雨提升冷靛水体可读性，同心雨环克制银蓝闪耀且保留水下锦鲤轮廓
        float bodyAlpha = mix(0.24, mix(0.56, 0.62, uRainAmount), smoothstep(0.05, 1.35, vDepth));
        float alpha = clamp((bodyAlpha + fresnel * 0.32 + foamMask * 0.16 + (fineRing + rainConcentric * 0.38) * uRainAmount * 0.16) * vShoreMask, 0.0, 0.84);
        gl_FragColor = vec4(finalRgb, alpha);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0.0;
  mesh.renderOrder = 6;
  return { mesh, geo, mat, uniforms, reflectionLights };
}

/** 构造京都西北岸「雪见石灯笼（Yukimi-doro）」多部件雕塑（白昼零自发光、暮夜暖烛摇曳） */
function createYukimiLantern(stoneTex, glowTex) {
  const group = new THREE.Group();
  const { x, y, z } = GARDEN_ANCHORS.lanternPos;
  group.position.set(x, y, z);
  const disposables = [];

  const stoneMat = new THREE.MeshStandardMaterial({
    color: '#7d7a72',
    map: stoneTex,
    roughness: 0.86,
    metalness: 0.01,
  });
  const mossCapMat = new THREE.MeshStandardMaterial({
    color: '#646c50',
    map: stoneTex,
    roughness: 0.88,
    metalness: 0.01,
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

  const legGeo = new THREE.CylinderGeometry(0.042, 0.058, 0.42, 10);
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
  const finialGeo = new THREE.SphereGeometry(0.068, 12, 10);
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
  glowSprite.scale.set(1.32, 1.32, 1);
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
      glowMat.opacity = litT * 0.44 * flick;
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
    uRainAmount: { value: 0.0 },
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
    sharedCausticUniforms.uRainAmount.value = curWeather.rainAmount;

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

    const stoneLit = curWeather.lanternEmissive > 0.01 ? curWeather.lanternEmissive * 0.48 * curWeather.lanternFlicker : 0;
    water.reflectionLights[0].set(
      GARDEN_ANCHORS.lanternPos.x,
      GARDEN_ANCHORS.lanternPos.y + 0.56,
      GARDEN_ANCHORS.lanternPos.z,
      stoneLit,
    );

    for (let i = 0; i < 5; i++) {
      const slot = floatingLanterns && floatingLanterns[i];
      if (slot && slot.active && slot.alpha > 0.01) {
        water.reflectionLights[i + 1].set(
          slot.x,
          slot.y + 0.1,
          slot.z,
          slot.alpha * (0.24 + curWeather.floatingLanternEmissive * 0.54),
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
    pebbles.inst.dispose();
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
    glowTex,
    warmupObjects: [yukimi.glowSprite, causticOverlay.mesh],
    sharedCausticUniforms,
    sync,
    raycastWaterPlane,
    dispose,
  };
}
