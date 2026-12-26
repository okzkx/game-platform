// L2 高密度博物地景与精雕建筑层：760 根山帽内外双组风摆草叶、多羽丝棕榈、3 座分级潮池（主池睡莲/池草/微光）、石径野花浮木卵石贝壳海带、柔光双锥灯塔、程序化木纹悬链麻绳可解体旧木栈桥、鼓风劈浪海盗船、拍翅海鸥与异步荧光萤火虫

import * as THREE from 'three';
import { GLSL_JELLY_DEFORM_CHUNK } from './jellySpring.js';
import {
  SLICE_HALF,
  clamp,
  createLoftedTubeGeometry,
  createRng,
  lerp,
  mergeColorGeometries,
  smoothstep,
} from './mathNoise.js';
import {
  ISLAND_PEAK_CENTER,
  TIDEPOOLS,
  evalBaseTerrainY,
  evalCrownMaskRho,
  evalRawTerrainY,
  evalTotalLandY,
} from './terrainStrata.js';

/** 构造带根部锚点与自然弯弧收尖的草叶/羽丝/海带几何体 */
function createTaperedBladeGeometry(width, length, droop = 0.14, segs = 5) {
  const geo = new THREE.BufferGeometry();
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= segs; i += 1) {
    const f = i / segs;
    const halfW = width * 0.5 * Math.pow(1 - f * 0.92, 0.85);
    const z = f * length;
    const y = Math.sin(f * Math.PI * 0.55) * droop * 0.35 - f * f * droop;
    positions.push(-halfW, y, z, halfW, y, z);
    uvs.push(0, f, 1, f);
    if (i < segs) {
      const base = i * 2;
      indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    }
  }

  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** 构造圆润低饱和海岸礁石与卵石几何体 */
function createRoundedRockGeometry() {
  const geo = new THREE.IcosahedronGeometry(1, 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n = 0.86 + 0.11 * Math.sin(x * 3.1 + z * 2.4) + 0.07 * Math.cos(y * 3.7 - x * 2.2);
    const flatBottom = y < -0.2 ? lerp(y, -0.58, 0.55) : y * 0.74;
    pos.setXYZ(i, x * n, flatBottom * n, z * n);
  }
  geo.computeVertexNormals();
  return geo;
}

/** 构造带放射肋纹的扇贝/海岸贝壳基础几何 */
function createShellGeometry() {
  const geo = new THREE.SphereGeometry(0.028, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.52);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ang = Math.atan2(z, x);
    const rib = 1.0 + 0.12 * Math.sin(ang * 10);
    pos.setXYZ(i, x * 1.15 * rib, y * 0.42 * rib, z * 0.92 * rib);
  }
  geo.computeVertexNormals();
  return geo;
}

/** 构造带 40° V 形缺口的浮水睡莲叶几何 */
function createLilyPadGeometry(radius = 0.055) {
  const shape = new THREE.Shape();
  const gap = (20 * Math.PI) / 180;
  shape.moveTo(0, 0);
  shape.absarc(0, 0, radius, gap, Math.PI * 2 - gap, false);
  shape.lineTo(0, 0);
  const geo = new THREE.ShapeGeometry(shape, 18);
  geo.rotateX(-Math.PI / 2);
  return geo;
}

/** 构造严格保 Alpha 的相机朝向柔光晕 Billboard 材质（同步果冻形变） */
function createGlowBillboardMaterial(jellySpring, glowTex, colorHex, initialOpacity = 0.0) {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...jellySpring.uniforms,
      tGlow: { value: glowTex || null },
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: initialOpacity },
      uSize: { value: 0.4 },
    },
    vertexShader: /* glsl */ `
      ${GLSL_JELLY_DEFORM_CHUNK}
      uniform float uSize;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 centerW = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        centerW.xyz = gpEvalJellyDeform(centerW.xyz);
        vec4 mvCenter = viewMatrix * centerW;
        mvCenter.xy += position.xy * uSize;
        gl_Position = projectionMatrix * mvCenter;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform sampler2D tGlow;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        if (uOpacity <= 0.002) discard;
        float g = texture2D(tGlow, vUv).a;
        float a = g * uOpacity;
        if (a < 0.003) discard;
        gl_FragColor = vec4(uColor * a, 0.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendEquationAlpha: THREE.AddEquation,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  });
}

/** 构造灯塔双对向柔边体积光束 ShaderMaterial（同步果冻形变，严保 Alpha） */
function createLighthouseBeamMaterial(jellySpring) {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...jellySpring.uniforms,
      uOpacity: { value: 0 },
      uColor: { value: new THREE.Color('#ffdfb0') },
    },
    vertexShader: /* glsl */ `
      ${GLSL_JELLY_DEFORM_CHUNK}
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        wp.xyz = gpEvalJellyDeform(wp.xyz);
        vec4 mvPos = viewMatrix * wp;
        vNormalV = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uOpacity;
      uniform vec3 uColor;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      void main() {
        if (uOpacity <= 0.002) discard;
        // 轴向柔缓衰减 + 柔和边缘过渡，确保夜间旋转双光束在深蓝星夜梦幻通透
        float axial = pow(clamp(vUv.y, 0.0, 1.0), 1.38) * smoothstep(1.0, 0.94, vUv.y);
        float edgeSoft = pow(clamp(abs(dot(normalize(vNormalV), normalize(vViewDir))), 0.0, 1.0), 1.32);
        float dust = 0.88 + 0.12 * sin(vUv.y * 16.0 + vUv.x * 10.0);
        float a = axial * edgeSoft * dust * uOpacity;
        gl_FragColor = vec4(uColor * a, 0.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendEquationAlpha: THREE.AddEquation,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  });
}

/** 注入温和风动顶点摆动（配合全局果冻形变），支持按海浪强度实时加速摆动 */
function injectWindAndJelly(jellySpring, material, cacheTag, windAmp, windFreq, heightScale = 1.0) {
  const windUniforms = {
    uWindTime: { value: 0 },
    uWindAmp: { value: windAmp },
    uWindFreq: { value: windFreq },
    uWindBoost: { value: 1.0 },
  };
  jellySpring.injectMaterial(material, {
    cacheTag,
    extraCompile: (shader) => {
      Object.assign(shader.uniforms, windUniforms);
      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        `#include <common>
        uniform float uWindTime;
        uniform float uWindAmp;
        uniform float uWindFreq;
        uniform float uWindBoost;
        `,
      );
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          float swayMask = clamp(uv.y * ${heightScale.toFixed(2)}, 0.0, 1.0);
          float phase = position.x * 2.4 + position.z * 1.9;
          #ifdef USE_INSTANCING
            phase += instanceMatrix[3][0] * 2.8 + instanceMatrix[3][2] * 2.3;
          #endif
          float gust = sin(uWindTime * uWindFreq + phase) * 0.68
                     + sin(uWindTime * (uWindFreq * 1.73) - phase * 0.7) * 0.32;
          float amp = uWindAmp * uWindBoost * swayMask * swayMask;
          transformed.x += gust * amp;
          transformed.z += gust * amp * 0.58;
        }
        `,
      );
    },
  });
  return windUniforms;
}

export function createIslandProps({ jellySpring, terrain, stage, proceduralAssets, onWoodSplash }) {
  const baseGroup = new THREE.Group();
  baseGroup.name = 'IslandBasePropsGroup';
  const crownPropsGroup = new THREE.Group();
  crownPropsGroup.name = 'IslandCrownPropsGroup';
  terrain.crownGroup.add(crownPropsGroup);

  const disposables = [];
  const windUniformList = [];
  const trackGeo = (g) => {
    disposables.push(g);
    return g;
  };
  const trackMat = (m) => {
    disposables.push(m);
    return m;
  };

  const _dummy = new THREE.Object3D();
  const _color = new THREE.Color();
  const _vA = new THREE.Vector3();
  const _vB = new THREE.Vector3();
  const _vC = new THREE.Vector3();
  const _up = new THREE.Vector3(0, 1, 0);
  const _m4 = new THREE.Matrix4();
  const glowQuadGeo = trackGeo(new THREE.PlaneGeometry(1, 1));
  const softGlowTex = proceduralAssets?.textures?.softGlow || null;

  // =========================================================================
  // 1. 760 根高密度双组风摆弯曲草叶（山帽内 360 根随帽抬升 + 山帽外岛坡 400 根固定底座）
  // =========================================================================
  const grassBladeGeo = trackGeo(createTaperedBladeGeometry(0.024, 0.145, 0.042, 5));
  grassBladeGeo.rotateX(-Math.PI / 2);
  // 写入根深 (#4f7a3a) → 尖嫩 (#a8c46a) 顶点色渐变，再叠加实例色相/明度抖动
  {
    const gUv = grassBladeGeo.attributes.uv;
    const gCol = new Float32Array(gUv.count * 3);
    const cRoot = new THREE.Color('#4f7a3a');
    const cTip = new THREE.Color('#a8c46a');
    for (let i = 0; i < gUv.count; i += 1) {
      _color.copy(cRoot).lerp(cTip, gUv.getY(i));
      gCol[i * 3] = _color.r;
      gCol[i * 3 + 1] = _color.g;
      gCol[i * 3 + 2] = _color.b;
    }
    grassBladeGeo.setAttribute('color', new THREE.BufferAttribute(gCol, 3));
  }

  const grassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.0,
      side: THREE.DoubleSide,
      envMapIntensity: 0.34,
    }),
  );
  windUniformList.push(injectWindAndJelly(jellySpring, grassMat, 'gp-grass-wind-v2', 0.026, 1.9, 1.0));

  const CROWN_GRASS_N = 360;
  const OUTER_GRASS_N = 400;
  const crownGrassMesh = new THREE.InstancedMesh(grassBladeGeo, grassMat, CROWN_GRASS_N);
  const outerGrassMesh = new THREE.InstancedMesh(grassBladeGeo, grassMat, OUTER_GRASS_N);
  crownGrassMesh.receiveShadow = true;
  crownGrassMesh.frustumCulled = false;
  outerGrassMesh.receiveShadow = true;
  outerGrassMesh.frustumCulled = false;

  const lhX = 2.08;
  const lhZ = -1.66;
  const randGrass = createRng(71201);

  let crownPlaced = 0;
  for (let tries = 0; tries < 1800 && crownPlaced < CROWN_GRASS_N; tries += 1) {
    const ang = randGrass() * Math.PI * 2;
    const rad = Math.pow(randGrass(), 0.58) * 1.28;
    const gx = ISLAND_PEAK_CENTER.x + Math.cos(ang) * rad * 1.05;
    const gz = ISLAND_PEAK_CENTER.z + Math.sin(ang) * rad * 0.96;
    if (Math.abs(gx) > SLICE_HALF - 0.24 || Math.abs(gz) > SLICE_HALF - 0.24) continue;
    if (evalCrownMaskRho(gx, gz) > 0.93) continue;
    if (Math.hypot(gx - lhX, gz - lhZ) < 0.23) continue;
    const gy = evalTotalLandY(gx, gz);
    _dummy.position.set(gx, gy - 0.015, gz);
    _dummy.rotation.set((randGrass() - 0.5) * 0.36, randGrass() * Math.PI * 2, (randGrass() - 0.5) * 0.36);
    const sc = 0.65 + randGrass() * 0.78;
    _dummy.scale.set(sc, sc * (0.72 + randGrass() * 0.55), sc);
    _dummy.updateMatrix();
    crownGrassMesh.setMatrixAt(crownPlaced, _dummy.matrix);
    _color.set('#ffffff').offsetHSL((randGrass() - 0.5) * 0.06, 0, (randGrass() - 0.5) * 0.16);
    crownGrassMesh.setColorAt(crownPlaced, _color);
    crownPlaced += 1;
  }
  crownGrassMesh.count = crownPlaced;
  crownGrassMesh.instanceMatrix.needsUpdate = true;
  if (crownGrassMesh.instanceColor) crownGrassMesh.instanceColor.needsUpdate = true;
  crownPropsGroup.add(crownGrassMesh);

  let outerPlaced = 0;
  for (let tries = 0; tries < 2800 && outerPlaced < OUTER_GRASS_N; tries += 1) {
    const gx = -0.3 + randGrass() * (SLICE_HALF + 0.1);
    const gz = -SLICE_HALF + 0.22 + randGrass() * (SLICE_HALF + 1.4);
    if (Math.abs(gx) > SLICE_HALF - 0.22 || Math.abs(gz) > SLICE_HALF - 0.22) continue;
    if (evalCrownMaskRho(gx, gz) < 1.03) continue;
    const gy = evalRawTerrainY(gx, gz);
    if (gy < 2.24) continue; // 只长在干燥高草坡上，避免侵占湿沙滩与潮池
    let inPool = false;
    for (let p = 0; p < TIDEPOOLS.length; p += 1) {
      if (Math.hypot(gx - TIDEPOOLS[p].x, gz - TIDEPOOLS[p].z) < TIDEPOOLS[p].radius + 0.16) {
        inPool = true;
        break;
      }
    }
    if (inPool) continue;
    _dummy.position.set(gx, gy - 0.014, gz);
    _dummy.rotation.set((randGrass() - 0.5) * 0.36, randGrass() * Math.PI * 2, (randGrass() - 0.5) * 0.36);
    const sc = 0.62 + randGrass() * 0.72;
    _dummy.scale.set(sc, sc * (0.68 + randGrass() * 0.52), sc);
    _dummy.updateMatrix();
    outerGrassMesh.setMatrixAt(outerPlaced, _dummy.matrix);
    _color.set('#ffffff').offsetHSL((randGrass() - 0.5) * 0.06, 0, (randGrass() - 0.5) * 0.16);
    outerGrassMesh.setColorAt(outerPlaced, _color);
    outerPlaced += 1;
  }
  outerGrassMesh.count = outerPlaced;
  outerGrassMesh.instanceMatrix.needsUpdate = true;
  if (outerGrassMesh.instanceColor) outerGrassMesh.instanceColor.needsUpdate = true;
  baseGroup.add(outerGrassMesh);

  // =========================================================================
  // 2. 3 棵高矮错落环纹弯干多羽丝柔美棕榈（9 片复叶 × 18 对细羽丝，1 DrawCall）
  // =========================================================================
  const palmGroup = new THREE.Group();
  palmGroup.name = 'FeatheredPalmsGroup';
  crownPropsGroup.add(palmGroup);

  const barkMat = trackMat(
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84, metalness: 0.0, envMapIntensity: 0.36 }),
  );
  jellySpring.injectMaterial(barkMat, { cacheTag: 'gp-palm-bark-v2' });

  const midribMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#4d7036', roughness: 0.76, metalness: 0.0, envMapIntensity: 0.38 }),
  );
  windUniformList.push(injectWindAndJelly(jellySpring, midribMat, 'gp-palm-midrib-v2', 0.036, 1.35, 1.0));

  const coconutMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#6b5a2c', roughness: 0.70, metalness: 0.0, envMapIntensity: 0.42 }),
  );
  jellySpring.injectMaterial(coconutMat, { cacheTag: 'gp-palm-coconut-v2' });

  const leafletGeo = trackGeo(createTaperedBladeGeometry(0.015, 0.21, 0.078, 4));
  const leafletMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.68,
      metalness: 0.0,
      side: THREE.DoubleSide,
      envMapIntensity: 0.42,
    }),
  );
  windUniformList.push(injectWindAndJelly(jellySpring, leafletMat, 'gp-palm-leaflet-v2', 0.038, 1.55, 1.0));

  const palmSpecs = [
    { x: 1.02, z: -1.48, h: 1.14, bendX: -0.28, bendZ: 0.20, fronds: 9, frondLen: 0.76, seed: 11 },
    { x: 1.54, z: -0.74, h: 0.94, bendX: -0.20, bendZ: 0.26, fronds: 9, frondLen: 0.66, seed: 23 },
    { x: 0.72, z: -0.92, h: 0.76, bendX: -0.26, bendZ: 0.14, fronds: 8, frondLen: 0.58, seed: 37 },
  ];

  const leafletMatrices = [];
  const leafletColors = [];
  const trunkParts = [];
  const coconutParts = [];
  const midribParts = [];
  const cLeafBase = new THREE.Color('#2f5e2e');
  const cLeafMid = new THREE.Color('#6f9646');
  const cLeafTip = new THREE.Color('#b8cf63');
  const cBarkLight = new THREE.Color('#8a6a48');
  const cBarkDark = new THREE.Color('#5d4530');
  const coconutSrcGeo = new THREE.SphereGeometry(0.036, 8, 7);

  for (let pIdx = 0; pIdx < palmSpecs.length; pIdx += 1) {
    const sp = palmSpecs[pIdx];
    const rand = createRng(sp.seed * 97);
    const baseY = evalTotalLandY(sp.x, sp.z) - 0.035;

    const trunkPts = [];
    for (let s = 0; s <= 8; s += 1) {
      const f = s / 8;
      const arch = Math.sin(f * Math.PI * 0.68);
      trunkPts.push(
        new THREE.Vector3(
          sp.x + sp.bendX * arch * (0.45 + 0.55 * f),
          baseY + sp.h * f,
          sp.z + sp.bendZ * arch * (0.45 + 0.55 * f),
        ),
      );
    }
    const trunkCurve = new THREE.CatmullRomCurve3(trunkPts);
    const trunkGeo = createLoftedTubeGeometry(
      trunkCurve,
      24,
      8,
      (u) => lerp(0.046, 0.025, u) * (1.0 + Math.sin(u * sp.h * 98.0) * 0.085),
      {
        capEnd: true,
        colorFn: (u, _ang, outC) => {
          const stripe = 0.5 + 0.5 * Math.sin(u * sp.h * 98.0);
          outC.copy(cBarkDark).lerp(cBarkLight, stripe * 0.72 + u * 0.16);
        },
      },
    );
    trunkParts.push({ geometry: trunkGeo });

    const crownPos = trunkCurve.getPointAt(1.0);
    for (let c = 0; c < 4; c += 1) {
      const ca = (c / 4) * Math.PI * 2 + pIdx * 0.8;
      _dummy.position.set(
        crownPos.x + Math.cos(ca) * 0.042,
        crownPos.y - 0.034 - (c % 2) * 0.012,
        crownPos.z + Math.sin(ca) * 0.042,
      );
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(0.95, 1.12, 0.95);
      _dummy.updateMatrix();
      coconutParts.push({ geometry: coconutSrcGeo, matrix: _dummy.matrix.clone() });
    }

    for (let fIdx = 0; fIdx < sp.fronds; fIdx += 1) {
      const az = (fIdx / sp.fronds) * Math.PI * 2 + (rand() - 0.5) * 0.28 + pIdx * 0.45;
      const len = sp.frondLen * (0.90 + rand() * 0.22);
      const dirX = Math.cos(az);
      const dirZ = Math.sin(az);
      const archRise = 0.17 + rand() * 0.08;
      const tipDrop = -0.28 - rand() * 0.12;

      const frondCurve = new THREE.CatmullRomCurve3([
        crownPos.clone(),
        new THREE.Vector3(crownPos.x + dirX * len * 0.34, crownPos.y + archRise, crownPos.z + dirZ * len * 0.34),
        new THREE.Vector3(crownPos.x + dirX * len * 0.70, crownPos.y + archRise * 0.40, crownPos.z + dirZ * len * 0.70),
        new THREE.Vector3(crownPos.x + dirX * len, crownPos.y + tipDrop, crownPos.z + dirZ * len),
      ]);
      const midGeo = new THREE.TubeGeometry(frondCurve, 10, 0.008, 5, false);
      const mUv = midGeo.attributes.uv;
      for (let i = 0; i < mUv.count; i += 1) mUv.setY(i, mUv.getX(i));
      midribParts.push({ geometry: midGeo });

      const pairs = 18;
      for (let k = 1; k <= pairs; k += 1) {
        const u = 0.08 + (k / (pairs + 0.5)) * 0.89;
        const pt = frondCurve.getPointAt(u);
        const tangent = frondCurve.getTangentAt(u).normalize();
        const sideVec = _vA.crossVectors(tangent, _up).normalize();
        if (sideVec.lengthSq() < 0.01) sideVec.set(-dirZ, 0, dirX);

        const spindle = Math.sin(Math.pow(u, 0.78) * Math.PI);
        const leafLenScale = (0.44 + spindle * 0.86) * (len / 0.68);

        for (let side = -1; side <= 1; side += 2) {
          _vB
            .copy(tangent)
            .multiplyScalar(0.50)
            .addScaledVector(sideVec, side * 0.86)
            .addScaledVector(_up, -0.36 - u * 0.24)
            .normalize();

          _dummy.position.copy(pt);
          _vC.copy(pt).add(_vB);
          _dummy.lookAt(_vC);
          _dummy.scale.set(0.84 + spindle * 0.34, 1.0, leafLenScale * (0.9 + rand() * 0.2));
          _dummy.updateMatrix();
          leafletMatrices.push(_dummy.matrix.clone());

          if (u < 0.52) _color.copy(cLeafBase).lerp(cLeafMid, u / 0.52);
          else _color.copy(cLeafMid).lerp(cLeafTip, (u - 0.52) / 0.48);
          _color.offsetHSL((rand() - 0.5) * 0.016, 0, (rand() - 0.5) * 0.035);
          leafletColors.push(_color.clone());
        }
      }
    }
  }

  const mergedTrunkGeo = trackGeo(mergeColorGeometries(trunkParts));
  trunkParts.forEach((p) => p.geometry.dispose());
  const mergedTrunkMesh = new THREE.Mesh(mergedTrunkGeo, barkMat);
  mergedTrunkMesh.castShadow = true;
  mergedTrunkMesh.receiveShadow = true;
  mergedTrunkMesh.customDepthMaterial = jellySpring.sharedDepthMaterial;
  palmGroup.add(mergedTrunkMesh);

  const mergedCocoGeo = trackGeo(mergeColorGeometries(coconutParts));
  coconutSrcGeo.dispose();
  const mergedCocoMesh = new THREE.Mesh(mergedCocoGeo, coconutMat);
  mergedCocoMesh.castShadow = true;
  mergedCocoMesh.customDepthMaterial = jellySpring.sharedDepthMaterial;
  palmGroup.add(mergedCocoMesh);

  const mergedMidribGeo = trackGeo(mergeColorGeometries(midribParts));
  midribParts.forEach((p) => p.geometry.dispose());
  const mergedMidribMesh = new THREE.Mesh(mergedMidribGeo, midribMat);
  mergedMidribMesh.castShadow = true;
  mergedMidribMesh.customDepthMaterial = jellySpring.sharedDepthMaterial;
  palmGroup.add(mergedMidribMesh);

  const leafletMesh = new THREE.InstancedMesh(leafletGeo, leafletMat, leafletMatrices.length);
  for (let i = 0; i < leafletMatrices.length; i += 1) {
    leafletMesh.setMatrixAt(i, leafletMatrices[i]);
    leafletMesh.setColorAt(i, leafletColors[i]);
  }
  leafletMesh.instanceMatrix.needsUpdate = true;
  if (leafletMesh.instanceColor) leafletMesh.instanceColor.needsUpdate = true;
  leafletMesh.castShadow = true;
  leafletMesh.receiveShadow = true;
  leafletMesh.frustumCulled = false;
  leafletMesh.customDepthMaterial = jellySpring.sharedDepthMaterial;
  palmGroup.add(leafletMesh);

  // =========================================================================
  // 3. 精雕红白灯塔（6 段红白塔身 + 小木门 + 16 栏杆 + 8 窗框 + 柔光晕 Sprite + 双锥体光束）
  // =========================================================================
  const lhBaseY = evalTotalLandY(lhX, lhZ) - 0.03;
  const lighthouseGroup = new THREE.Group();
  lighthouseGroup.name = 'LighthouseGroup';
  lighthouseGroup.position.set(lhX, lhBaseY, lhZ);
  crownPropsGroup.add(lighthouseGroup);

  const lhRedMat = trackMat(new THREE.MeshStandardMaterial({ color: '#c8463c', roughness: 0.54, envMapIntensity: 0.52 }));
  const lhWhiteMat = trackMat(new THREE.MeshStandardMaterial({ color: '#f4efe6', roughness: 0.52, envMapIntensity: 0.52 }));
  const lhMetalMat = trackMat(new THREE.MeshStandardMaterial({ color: '#363b40', roughness: 0.42, metalness: 0.62, envMapIntensity: 0.72 }));
  const lhStoneMat = trackMat(new THREE.MeshStandardMaterial({ color: '#a59d90', roughness: 0.85, envMapIntensity: 0.34 }));
  const lhDoorMat = trackMat(new THREE.MeshStandardMaterial({ color: '#6b472b', roughness: 0.78, envMapIntensity: 0.35 }));
  const lhGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#fff4d8',
      emissive: new THREE.Color('#ffcf8a'),
      emissiveIntensity: 0.20,
      roughness: 0.22,
    }),
  );
  const lhGlassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#eef6fa',
      roughness: 0.16,
      metalness: 0.06,
      transparent: true,
      opacity: 0.48,
      envMapIntensity: 0.9,
    }),
  );
  [lhRedMat, lhWhiteMat, lhMetalMat, lhStoneMat, lhDoorMat, lhGlowMat, lhGlassMat].forEach((m, i) => {
    jellySpring.injectMaterial(m, { cacheTag: `gp-lh-v2-${i}` });
  });

  const lhPlinth = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.160, 0.192, 0.092, 18)), lhStoneMat);
  lhPlinth.position.y = 0.046;
  lhPlinth.castShadow = true;
  lhPlinth.receiveShadow = true;
  lhPlinth.customDepthMaterial = jellySpring.sharedDepthMaterial;
  lighthouseGroup.add(lhPlinth);

  const segH = 0.145;
  let curY = 0.092;
  const lhRedParts = [];
  const lhWhiteParts = [];
  const lhMetalParts = [];
  const lhGlowParts = [];

  for (let s = 0; s < 6; s += 1) {
    const rBot = lerp(0.142, 0.092, s / 6);
    const rTop = lerp(0.142, 0.092, (s + 1) / 6);
    const g = new THREE.CylinderGeometry(rTop, rBot, segH - 0.003, 18);
    const mat4 = new THREE.Matrix4().makeTranslation(0, curY + segH * 0.5, 0);
    (s % 2 === 0 ? lhRedParts : lhWhiteParts).push({ geometry: g, matrix: mat4 });
    curY += segH;
  }

  // 底部朝向海湾的小木门
  const lhDoor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.052, 0.092, 0.022)), lhDoorMat);
  const doorAng = Math.PI * 0.72;
  lhDoor.position.set(Math.cos(doorAng) * 0.138, 0.140, Math.sin(doorAng) * 0.138);
  lhDoor.rotation.y = -doorAng + Math.PI / 2;
  lighthouseGroup.add(lhDoor);

  const winSrc = new THREE.BoxGeometry(0.030, 0.046, 0.016);
  const winSpecs = [
    { a: Math.PI * 0.72, y: 0.40 },
    { a: Math.PI * 0.22, y: 0.68 },
    { a: Math.PI * 1.15, y: 0.54 },
  ];
  for (let w = 0; w < winSpecs.length; w += 1) {
    const ws = winSpecs[w];
    const rAtH = lerp(0.142, 0.092, (ws.y - 0.092) / (segH * 6));
    _dummy.position.set(Math.cos(ws.a) * (rAtH + 0.004), ws.y, Math.sin(ws.a) * (rAtH + 0.004));
    _dummy.rotation.set(0, -ws.a + Math.PI / 2, 0);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();
    lhGlowParts.push({ geometry: winSrc, matrix: _dummy.matrix.clone() });
  }

  const deckY = curY + 0.014;
  const deckSrc = new THREE.CylinderGeometry(0.134, 0.120, 0.028, 20);
  lhMetalParts.push({ geometry: deckSrc, matrix: new THREE.Matrix4().makeTranslation(0, deckY, 0) });

  const postSrc = new THREE.CylinderGeometry(0.0042, 0.0042, 0.070, 5);
  for (let i = 0; i < 16; i += 1) {
    const a = (i / 16) * Math.PI * 2;
    lhMetalParts.push({
      geometry: postSrc,
      matrix: new THREE.Matrix4().makeTranslation(Math.cos(a) * 0.125, deckY + 0.049, Math.sin(a) * 0.125),
    });
  }
  const railSrc = new THREE.TorusGeometry(0.125, 0.0042, 6, 28);
  railSrc.rotateX(Math.PI / 2);
  lhMetalParts.push({ geometry: railSrc, matrix: new THREE.Matrix4().makeTranslation(0, deckY + 0.082, 0) });
  lhMetalParts.push({ geometry: railSrc, matrix: new THREE.Matrix4().makeTranslation(0, deckY + 0.048, 0) });

  const lanternCenterY = deckY + 0.074;
  const mullionSrc = new THREE.CylinderGeometry(0.0038, 0.0038, 0.112, 5);
  for (let m = 0; m < 8; m += 1) {
    const a = (m / 8) * Math.PI * 2;
    lhMetalParts.push({
      geometry: mullionSrc,
      matrix: new THREE.Matrix4().makeTranslation(Math.cos(a) * 0.074, lanternCenterY, Math.sin(a) * 0.074),
    });
  }

  const cupolaSrc = new THREE.SphereGeometry(0.082, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56);
  lhRedParts.push({ geometry: cupolaSrc, matrix: new THREE.Matrix4().makeTranslation(0, lanternCenterY + 0.050, 0) });
  const spireSrc = new THREE.CylinderGeometry(0.002, 0.006, 0.095, 6);
  lhMetalParts.push({ geometry: spireSrc, matrix: new THREE.Matrix4().makeTranslation(0, lanternCenterY + 0.148, 0) });

  const lhRedGeo = trackGeo(mergeColorGeometries(lhRedParts));
  const lhWhiteGeo = trackGeo(mergeColorGeometries(lhWhiteParts));
  const lhMetalGeo = trackGeo(mergeColorGeometries(lhMetalParts));
  const lhWinGeo = trackGeo(mergeColorGeometries(lhGlowParts));
  lhRedParts.forEach((p) => p.geometry.dispose());
  lhWhiteParts.forEach((p) => p.geometry.dispose());
  winSrc.dispose();
  deckSrc.dispose();
  postSrc.dispose();
  railSrc.dispose();
  mullionSrc.dispose();
  spireSrc.dispose();

  const lhRedMesh = new THREE.Mesh(lhRedGeo, lhRedMat);
  lhRedMesh.castShadow = true;
  lhRedMesh.receiveShadow = true;
  lhRedMesh.customDepthMaterial = jellySpring.sharedDepthMaterial;
  const lhWhiteMesh = new THREE.Mesh(lhWhiteGeo, lhWhiteMat);
  lhWhiteMesh.castShadow = true;
  lhWhiteMesh.receiveShadow = true;
  lhWhiteMesh.customDepthMaterial = jellySpring.sharedDepthMaterial;
  const lhMetalMesh = new THREE.Mesh(lhMetalGeo, lhMetalMat);
  lhMetalMesh.castShadow = true;
  lhMetalMesh.customDepthMaterial = jellySpring.sharedDepthMaterial;
  const lhWinMesh = new THREE.Mesh(lhWinGeo, lhGlowMat);

  const lanternGlass = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.073, 0.073, 0.108, 16)), lhGlassMat);
  lanternGlass.position.y = lanternCenterY;
  const beaconCore = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.038, 10, 8)), lhGlowMat);
  beaconCore.position.y = lanternCenterY;

  // 灯塔灯室径向柔光晕 Billboard
  const lhHaloMat = trackMat(createGlowBillboardMaterial(jellySpring, softGlowTex, '#ffd9a0', 0.18));
  lhHaloMat.uniforms.uSize.value = 0.72;
  const lhHaloMesh = new THREE.Mesh(glowQuadGeo, lhHaloMat);
  lhHaloMesh.position.y = lanternCenterY;
  lhHaloMesh.renderOrder = 6;

  lighthouseGroup.add(lhRedMesh, lhWhiteMesh, lhMetalMesh, lhWinMesh, lanternGlass, beaconCore, lhHaloMesh);

  // 双对向旋转体积光束（长度覆盖近半个切片宽，半角 8.5°）
  const beamPivot = new THREE.Group();
  beamPivot.position.y = lanternCenterY;
  lighthouseGroup.add(beamPivot);

  const beamMat = trackMat(createLighthouseBeamMaterial(jellySpring));
  const beamLen = 3.55;
  const beamRadius = Math.tan((8.5 * Math.PI) / 180) * beamLen;
  const beamConeGeo = trackGeo(new THREE.CylinderGeometry(0.036, beamRadius, beamLen, 20, 1, true));
  beamConeGeo.translate(0, -beamLen * 0.5, 0);
  beamConeGeo.rotateX(Math.PI / 2);

  const beamA = new THREE.Mesh(beamConeGeo, beamMat);
  beamA.position.z = 0.05;
  beamA.rotation.x = 0.12;
  beamA.renderOrder = 6;
  beamPivot.add(beamA);

  const beamB = new THREE.Mesh(beamConeGeo, beamMat);
  beamB.position.z = -0.05;
  beamB.rotation.y = Math.PI;
  beamB.rotation.x = 0.12;
  beamB.renderOrder = 6;
  beamPivot.add(beamB);

  // =========================================================================
  // 4. 三座分级潮池微景（石圈、主池 4 片睡莲叶 + 24 株池草 + 青绿微光晕）、
  //    灯塔 10 块碎石小径、18 朵低饱和野花、5 丛灌木、3 根浮木、72 卵石、32 贝壳与 48 株海带
  // =========================================================================
  const rockGeo = trackGeo(createRoundedRockGeometry());
  const rockMat = trackMat(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.78, envMapIntensity: 0.40 }));
  jellySpring.injectMaterial(rockMat, { cacheTag: 'gp-coastal-rock-v2' });

  const rockPalette = ['#8c867c', '#7a807f', '#6e6a62', '#9c9486', '#5b6e45'];
  const rockConfigs = [];
  const randRock = createRng(71209);

  for (let p = 0; p < TIDEPOOLS.length; p += 1) {
    const pool = TIDEPOOLS[p];
    const ringN = p === 0 ? 18 : p === 1 ? 10 : 12;
    for (let i = 0; i < ringN; i += 1) {
      const a = (i / ringN) * Math.PI * 2 + (randRock() - 0.5) * 0.30;
      const r = pool.radius * (0.88 + randRock() * 0.22);
      const rx = pool.x + Math.cos(a) * r;
      const rz = pool.z + Math.sin(a) * r;
      if (Math.abs(rx) > SLICE_HALF - 0.24 || Math.abs(rz) > SLICE_HALF - 0.24) continue;
      rockConfigs.push({
        x: rx,
        z: rz,
        sx: 0.055 + randRock() * 0.068,
        sy: 0.036 + randRock() * 0.042,
        sz: 0.052 + randRock() * 0.064,
        ry: randRock() * Math.PI * 2,
      });
    }
  }
  const shoreRockAnchors = [
    [0.24, -1.92, 0.20],
    [-0.14, -2.35, 0.16],
    [0.06, -1.55, 0.12],
    [2.85, -0.82, 0.15],
    [2.72, 0.55, 0.14],
    [1.08, 2.38, 0.14],
    [-0.38, 2.48, 0.16],
    [-1.42, -0.72, 0.14],
    [-2.22, 0.38, 0.15],
    [0.95, -0.10, 0.11],
  ];
  for (let i = 0; i < shoreRockAnchors.length; i += 1) {
    const [rx, rz, baseSc] = shoreRockAnchors[i];
    rockConfigs.push({
      x: rx,
      z: rz,
      sx: baseSc * (0.9 + randRock() * 0.35),
      sy: baseSc * (0.55 + randRock() * 0.28),
      sz: baseSc * (0.85 + randRock() * 0.35),
      ry: randRock() * Math.PI * 2,
    });
  }

  const rocksMesh = new THREE.InstancedMesh(rockGeo, rockMat, rockConfigs.length);
  rocksMesh.castShadow = true;
  rocksMesh.receiveShadow = true;
  rocksMesh.customDepthMaterial = jellySpring.sharedDepthMaterial;
  baseGroup.add(rocksMesh);

  // 主潮池 4 片缺口浮水睡莲叶 + 水下青绿微光晕 Billboard + 24 株池内细草
  const mainPool = TIDEPOOLS[0];
  const lilyMat = trackMat(new THREE.MeshStandardMaterial({ color: '#5f8f45', roughness: 0.58, side: THREE.DoubleSide }));
  jellySpring.injectMaterial(lilyMat, { cacheTag: 'gp-lily-pad-v2' });
  const lilyPads = [];
  const lilySpecs = [
    { ox: -0.16, oz: -0.10, r: 0.064, rot: 0.5 },
    { ox: 0.14, oz: -0.16, r: 0.052, rot: 2.1 },
    { ox: -0.04, oz: 0.18, r: 0.058, rot: 4.0 },
    { ox: 0.20, oz: 0.12, r: 0.046, rot: 5.3 },
  ];
  for (let i = 0; i < lilySpecs.length; i += 1) {
    const ls = lilySpecs[i];
    const lpMesh = new THREE.Mesh(trackGeo(createLilyPadGeometry(ls.r)), lilyMat);
    lpMesh.position.set(mainPool.x + ls.ox, mainPool.retainY + 0.008, mainPool.z + ls.oz);
    lpMesh.rotation.y = ls.rot;
    baseGroup.add(lpMesh);
    lilyPads.push({ mesh: lpMesh, x: mainPool.x + ls.ox, z: mainPool.z + ls.oz, baseRot: ls.rot, phase: i * 1.4 });
  }

  const poolGlowHaloMat = trackMat(createGlowBillboardMaterial(jellySpring, softGlowTex, '#7af0d8', 0.24));
  poolGlowHaloMat.uniforms.uSize.value = 0.56;
  const poolGlowHaloMesh = new THREE.Mesh(glowQuadGeo, poolGlowHaloMat);
  poolGlowHaloMesh.position.set(mainPool.x, mainPool.floorY + 0.12, mainPool.z);
  poolGlowHaloMesh.renderOrder = 2;
  baseGroup.add(poolGlowHaloMesh);

  // 10 块通往灯塔的碎石踏步小径（按山帽内外分挂）
  const stepStoneGeo = trackGeo(new THREE.CylinderGeometry(0.068, 0.076, 0.022, 8));
  const stepStoneMat = trackMat(new THREE.MeshStandardMaterial({ color: '#c4bcb0', roughness: 0.86, envMapIntensity: 0.35 }));
  jellySpring.injectMaterial(stepStoneMat, { cacheTag: 'gp-step-stone-v2' });
  const stepCrownParts = [];
  const stepOuterParts = [];
  for (let i = 0; i < 10; i += 1) {
    const f = i / 9;
    const sx = lerp(1.18, lhX - 0.22, f) + Math.sin(f * Math.PI) * 0.16;
    const sz = lerp(0.22, lhZ + 0.18, f) - Math.sin(f * Math.PI * 1.4) * 0.10;
    const sy = evalTotalLandY(sx, sz) + 0.004;
    _dummy.position.set(sx, sy, sz);
    _dummy.rotation.set(0, i * 0.8, 0);
    _dummy.scale.set(0.85 + (i % 3) * 0.14, 1.0, 0.72 + ((i + 1) % 3) * 0.12);
    _dummy.updateMatrix();
    if (evalCrownMaskRho(sx, sz) < 0.96) stepCrownParts.push({ geometry: stepStoneGeo, matrix: _dummy.matrix.clone() });
    else stepOuterParts.push({ geometry: stepStoneGeo, matrix: _dummy.matrix.clone() });
  }
  if (stepCrownParts.length) {
    const m = new THREE.Mesh(trackGeo(mergeColorGeometries(stepCrownParts)), stepStoneMat);
    m.receiveShadow = true;
    crownPropsGroup.add(m);
  }
  if (stepOuterParts.length) {
    const m = new THREE.Mesh(trackGeo(mergeColorGeometries(stepOuterParts)), stepStoneMat);
    m.receiveShadow = true;
    baseGroup.add(m);
  }

  // 18 朵低饱和野花 + 5 丛圆润灌木（挂于山帽与外坡，合批低 DrawCall）
  const randFlora = createRng(71233);
  const flowerMat = trackMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, envMapIntensity: 0.4 }));
  jellySpring.injectMaterial(flowerMat, { cacheTag: 'gp-wildflower-v2' });
  const stemSrc = new THREE.CylinderGeometry(0.003, 0.004, 0.055, 5);
  stemSrc.translate(0, 0.027, 0);
  const headSrc = new THREE.SphereGeometry(0.015, 7, 6);
  headSrc.scale(1.1, 0.65, 1.1);
  headSrc.translate(0, 0.056, 0);
  const flowerPalette = ['#e8b4b8', '#f2e3a0', '#c9b6e4', '#f5f1e6'];
  const flCrownParts = [];
  const flOuterParts = [];
  for (let i = 0; i < 20; i += 1) {
    const ang = randFlora() * Math.PI * 2;
    const rad = 0.45 + randFlora() * 1.45;
    const fx = ISLAND_PEAK_CENTER.x + Math.cos(ang) * rad;
    const fz = ISLAND_PEAK_CENTER.z + Math.sin(ang) * rad;
    if (Math.abs(fx) > SLICE_HALF - 0.25 || Math.abs(fz) > SLICE_HALF - 0.25) continue;
    const fy = evalTotalLandY(fx, fz);
    if (fy < 2.24) continue;
    const targetArr = evalCrownMaskRho(fx, fz) < 0.94 ? flCrownParts : flOuterParts;
    _dummy.position.set(fx, fy - 0.008, fz);
    _dummy.rotation.set((randFlora() - 0.5) * 0.2, randFlora() * 6, (randFlora() - 0.5) * 0.2);
    _dummy.scale.setScalar(0.85 + randFlora() * 0.45);
    _dummy.updateMatrix();
    const mCopy = _dummy.matrix.clone();
    targetArr.push({ geometry: stemSrc, color: '#5b7d42', matrix: mCopy });
    targetArr.push({ geometry: headSrc, color: flowerPalette[i % flowerPalette.length], matrix: mCopy });
  }
  stemSrc.dispose();
  headSrc.dispose();
  if (flCrownParts.length) crownPropsGroup.add(new THREE.Mesh(trackGeo(mergeColorGeometries(flCrownParts)), flowerMat));
  if (flOuterParts.length) baseGroup.add(new THREE.Mesh(trackGeo(mergeColorGeometries(flOuterParts)), flowerMat));

  // 5 丛双色灌木（由圆润叶球簇组成）
  const shrubMat = trackMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84, envMapIntensity: 0.36 }));
  jellySpring.injectMaterial(shrubMat, { cacheTag: 'gp-shrub-v2' });
  const bushSrc = new THREE.DodecahedronGeometry(0.068, 1);
  const shrubAnchors = [
    [1.76, -1.88], [0.82, -1.68], [2.46, -1.32], [1.96, -0.58], [2.62, -1.88],
  ];
  const shCrownParts = [];
  const shOuterParts = [];
  for (let i = 0; i < shrubAnchors.length; i += 1) {
    const [sx, sz] = shrubAnchors[i];
    const sy = evalTotalLandY(sx, sz);
    const targetArr = evalCrownMaskRho(sx, sz) < 0.94 ? shCrownParts : shOuterParts;
    for (let b = 0; b < 4; b += 1) {
      const ba = (b / 4) * Math.PI * 2 + i;
      const ox = b === 0 ? 0 : Math.cos(ba) * 0.052;
      const oz = b === 0 ? 0 : Math.sin(ba) * 0.052;
      _dummy.position.set(sx + ox, sy + 0.032 + (b === 0 ? 0.02 : 0), sz + oz);
      _dummy.rotation.set(b, i, 0);
      _dummy.scale.set(1.0 + (b % 2) * 0.25, 0.72 + (b === 0 ? 0.22 : 0), 1.0);
      _dummy.updateMatrix();
      targetArr.push({
        geometry: bushSrc,
        color: b % 2 === 0 ? '#3f6a3a' : '#5c8648',
        matrix: _dummy.matrix.clone(),
      });
    }
  }
  bushSrc.dispose();
  if (shCrownParts.length) {
    const m = new THREE.Mesh(trackGeo(mergeColorGeometries(shCrownParts)), shrubMat);
    m.castShadow = true;
    m.customDepthMaterial = jellySpring.sharedDepthMaterial;
    crownPropsGroup.add(m);
  }
  if (shOuterParts.length) {
    const m = new THREE.Mesh(trackGeo(mergeColorGeometries(shOuterParts)), shrubMat);
    m.castShadow = true;
    m.customDepthMaterial = jellySpring.sharedDepthMaterial;
    baseGroup.add(m);
  }

  // 3 根沙滩风化浮木
  const driftMat = trackMat(new THREE.MeshStandardMaterial({ color: '#9a8468', roughness: 0.88, envMapIntensity: 0.3 }));
  jellySpring.injectMaterial(driftMat, { cacheTag: 'gp-driftwood-v2' });
  const driftSpecs = [
    { x: 1.05, z: 1.18, ry: 0.62, len: 0.34 },
    { x: 0.18, z: -0.95, ry: -0.45, len: 0.28 },
    { x: 2.38, z: 1.48, ry: 1.25, len: 0.24 },
  ];
  const driftParts = [];
  for (let i = 0; i < driftSpecs.length; i += 1) {
    const ds = driftSpecs[i];
    const dy = evalRawTerrainY(ds.x, ds.z) + 0.014;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-ds.len * 0.5, 0, 0),
      new THREE.Vector3(0, 0.012, 0.025),
      new THREE.Vector3(ds.len * 0.5, -0.005, -0.015),
    ]);
    const g = createLoftedTubeGeometry(curve, 10, 6, (u) => lerp(0.022, 0.011, u), { capStart: true, capEnd: true });
    _dummy.position.set(ds.x, dy, ds.z);
    _dummy.rotation.set(0, ds.ry, 0);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();
    driftParts.push({ geometry: g, matrix: _dummy.matrix.clone() });
  }
  const driftMesh = new THREE.Mesh(trackGeo(mergeColorGeometries(driftParts)), driftMat);
  driftParts.forEach((p) => p.geometry.dispose());
  driftMesh.castShadow = true;
  driftMesh.customDepthMaterial = jellySpring.sharedDepthMaterial;
  baseGroup.add(driftMesh);

  // 72 颗散落沙滩与海床光滑卵石（InstancedMesh，1 DrawCall）
  const PEBBLE_COUNT = 72;
  const pebbleMesh = new THREE.InstancedMesh(rockGeo, rockMat, PEBBLE_COUNT);
  const pebblePalette = ['#c8c0b2', '#9e978c', '#e3ddd2', '#7d766d'];
  const randPeb = createRng(71244);
  for (let i = 0; i < PEBBLE_COUNT; i += 1) {
    const px = -SLICE_HALF + 0.35 + randPeb() * (SLICE_HALF * 2 - 0.7);
    const pz = -SLICE_HALF + 0.35 + randPeb() * (SLICE_HALF * 2 - 0.7);
    if (evalCrownMaskRho(px, pz) < 1.04) {
      _dummy.scale.set(0, 0, 0);
    } else {
      const py = evalRawTerrainY(px, pz);
      const sc = 0.016 + randPeb() * 0.026;
      _dummy.position.set(px, py + sc * 0.25, pz);
      _dummy.rotation.set(randPeb() * 0.4, randPeb() * Math.PI * 2, randPeb() * 0.4);
      _dummy.scale.set(sc * (0.9 + randPeb() * 0.4), sc * 0.55, sc);
    }
    _dummy.updateMatrix();
    pebbleMesh.setMatrixAt(i, _dummy.matrix);
    pebbleMesh.setColorAt(i, _color.set(pebblePalette[i % pebblePalette.length]));
  }
  pebbleMesh.instanceMatrix.needsUpdate = true;
  if (pebbleMesh.instanceColor) pebbleMesh.instanceColor.needsUpdate = true;
  baseGroup.add(pebbleMesh);

  // 32 枚沙滩与水底放射肋纹贝壳（InstancedMesh，1 DrawCall）
  const SHELL_COUNT = 32;
  const shellGeo = trackGeo(createShellGeometry());
  const shellMat = trackMat(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.42, envMapIntensity: 0.65 }));
  jellySpring.injectMaterial(shellMat, { cacheTag: 'gp-shells-v2' });
  const shellMesh = new THREE.InstancedMesh(shellGeo, shellMat, SHELL_COUNT);
  const shellPalette = ['#f4e6d8', '#eac2b0', '#d9cfe8'];
  const randSh = createRng(71255);
  for (let i = 0; i < SHELL_COUNT; i += 1) {
    const sx = -2.2 + randSh() * 4.8;
    const sz = -2.2 + randSh() * 4.8;
    const sy = evalRawTerrainY(sx, sz);
    if (evalCrownMaskRho(sx, sz) < 1.06 || sy > 2.26) {
      _dummy.scale.set(0, 0, 0);
    } else {
      const sc = 0.78 + randSh() * 0.65;
      _dummy.position.set(sx, sy + 0.008, sz);
      _dummy.rotation.set((randSh() - 0.5) * 0.2, randSh() * Math.PI * 2, (randSh() - 0.5) * 0.2);
      _dummy.scale.setScalar(sc);
    }
    _dummy.updateMatrix();
    shellMesh.setMatrixAt(i, _dummy.matrix);
    shellMesh.setColorAt(i, _color.set(shellPalette[i % shellPalette.length]));
  }
  shellMesh.instanceMatrix.needsUpdate = true;
  if (shellMesh.instanceColor) shellMesh.instanceColor.needsUpdate = true;
  baseGroup.add(shellMesh);

  // 48 株深水柔弯飘逸长海带 + 主池 24 株细池草（1 DrawCall）
  const kelpGeo = trackGeo(createTaperedBladeGeometry(0.052, 0.56, 0.14, 7));
  kelpGeo.rotateX(-Math.PI / 2);
  {
    const kUv = kelpGeo.attributes.uv;
    const kCol = new Float32Array(kUv.count * 3);
    const cK0 = new THREE.Color('#3d5a2a');
    const cK1 = new THREE.Color('#8a9a3a');
    for (let i = 0; i < kUv.count; i += 1) {
      _color.copy(cK0).lerp(cK1, kUv.getY(i));
      kCol[i * 3] = _color.r;
      kCol[i * 3 + 1] = _color.g;
      kCol[i * 3 + 2] = _color.b;
    }
    kelpGeo.setAttribute('color', new THREE.BufferAttribute(kCol, 3));
  }
  const kelpMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.68,
      metalness: 0.0,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      envMapIntensity: 0.38,
    }),
  );
  windUniformList.push(injectWindAndJelly(jellySpring, kelpMat, 'gp-kelp-sway-v2', 0.065, 1.25, 1.0));

  const KELP_COUNT = 72; // 48 深水海带 + 24 主池细草
  const kelpMesh = new THREE.InstancedMesh(kelpGeo, kelpMat, KELP_COUNT);
  const kelpClusters = [
    [-1.62, -0.58], [-2.28, 0.52], [-0.92, 1.98],
    [-2.58, 2.22], [-1.25, -1.78], [-2.05, 1.48],
  ];

  function layoutRocksAndKelp(seed) {
    const rRock = createRng(seed + 13);
    for (let i = 0; i < rockConfigs.length; i += 1) {
      const r = rockConfigs[i];
      const ry = evalBaseTerrainY(r.x, r.z);
      const jitter = 0.88 + rRock() * 0.24;
      _dummy.position.set(r.x, ry + r.sy * 0.24 * jitter, r.z);
      _dummy.rotation.set((rRock() - 0.5) * 0.18, rRock() * Math.PI * 2, (rRock() - 0.5) * 0.18);
      _dummy.scale.set(r.sx * jitter, r.sy * jitter, r.sz * jitter);
      _dummy.updateMatrix();
      rocksMesh.setMatrixAt(i, _dummy.matrix);
      rocksMesh.setColorAt(i, _color.set(rockPalette[Math.floor(rRock() * rockPalette.length)]));
    }
    rocksMesh.instanceMatrix.needsUpdate = true;
    if (rocksMesh.instanceColor) rocksMesh.instanceColor.needsUpdate = true;

    const rKelp = createRng(seed + 29);
    let kelpPlaced = 0;
    for (let c = 0; c < kelpClusters.length; c += 1) {
      const [cx, cz] = kelpClusters[c];
      for (let k = 0; k < 8 && kelpPlaced < 48; k += 1) {
        const kx = cx + (rKelp() - 0.5) * 0.68;
        const kz = cz + (rKelp() - 0.5) * 0.68;
        if (Math.abs(kx) > SLICE_HALF - 0.34 || Math.abs(kz) > SLICE_HALF - 0.34) continue;
        const ky = evalRawTerrainY(kx, kz);
        if (ky > 1.78) continue;
        _dummy.position.set(kx, ky - 0.02, kz);
        _dummy.rotation.set(0, rKelp() * Math.PI * 2, 0);
        const hScale = clamp((2.0 - ky) * (0.65 + rKelp() * 0.55), 0.55, 1.85);
        _dummy.scale.set(0.85 + rKelp() * 0.45, hScale, 0.85 + rKelp() * 0.45);
        _dummy.updateMatrix();
        kelpMesh.setMatrixAt(kelpPlaced, _dummy.matrix);
        kelpMesh.setColorAt(kelpPlaced, _color.set('#ffffff').offsetHSL((rKelp() - 0.5) * 0.05, 0, (rKelp() - 0.5) * 0.12));
        kelpPlaced += 1;
      }
    }
    // 主潮池内 24 株柔和细池草
    for (let k = 0; k < 24 && kelpPlaced < KELP_COUNT; k += 1) {
      const a = (k / 24) * Math.PI * 2 + rKelp() * 0.4;
      const rad = 0.14 + rKelp() * (mainPool.radius - 0.18);
      const kx = mainPool.x + Math.cos(a) * rad;
      const kz = mainPool.z + Math.sin(a) * rad;
      const ky = evalRawTerrainY(kx, kz);
      _dummy.position.set(kx, ky - 0.01, kz);
      _dummy.rotation.set(0, rKelp() * Math.PI * 2, 0);
      _dummy.scale.set(0.55, 0.24 + rKelp() * 0.14, 0.55);
      _dummy.updateMatrix();
      kelpMesh.setMatrixAt(kelpPlaced, _dummy.matrix);
      kelpMesh.setColorAt(kelpPlaced, _color.set('#b8d48c'));
      kelpPlaced += 1;
    }
    kelpMesh.count = kelpPlaced;
    kelpMesh.instanceMatrix.needsUpdate = true;
    if (kelpMesh.instanceColor) kelpMesh.instanceColor.needsUpdate = true;
  }

  layoutRocksAndKelp(71217);
  kelpMesh.receiveShadow = true;
  kelpMesh.frustumCulled = false;
  baseGroup.add(kelpMesh);

  // =========================================================================
  // 5. 精雕可解体旧木栈桥（程序化木纹木节贴图、5 条错落拼板与接缝、悬链麻绳、木箱、双铁箍木桶、盘缆与柔光提灯）
  //    每块构件独立登记，解体抛飞入水时首次穿水回调激起真实波纹与落水声
  // =========================================================================
  const pierGroup = new THREE.Group();
  pierGroup.name = 'DestructiblePierGroup';
  baseGroup.add(pierGroup);

  const woodTex = proceduralAssets?.textures?.woodGrain || null;
  const woodMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#d2b28a',
      map: woodTex,
      roughness: 0.78,
      metalness: 0.0,
      envMapIntensity: 0.38,
    }),
  );
  const wetWoodMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#5a726a',
      map: woodTex,
      roughness: 0.56,
      metalness: 0.0,
      envMapIntensity: 0.45,
    }),
  );
  const crateMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#e0c29a',
      map: woodTex,
      roughness: 0.80,
      envMapIntensity: 0.36,
    }),
  );
  const ropeMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#c7a774', roughness: 0.92, envMapIntensity: 0.24 }),
  );
  const pierLampGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#fff2d2',
      emissive: new THREE.Color('#ffb86b'),
      emissiveIntensity: 0.16,
      roughness: 0.22,
    }),
  );
  [woodMat, wetWoodMat, crateMat, ropeMat, pierLampGlowMat].forEach((m, i) => {
    jellySpring.injectMaterial(m, { cacheTag: `gp-pier-v2-${i}` });
  });

  const pierStart = new THREE.Vector3(0.76, 2.24, 0.06);
  const pierDir = new THREE.Vector3(-0.885, 0, 0.466).normalize();
  const pierYaw = Math.atan2(pierDir.x, pierDir.z);
  const pierSide = new THREE.Vector3(-pierDir.z, 0, pierDir.x);
  const pierLen = 1.72;
  const pierWidth = 0.34;
  const randPier = createRng(71229);

  const pierPieces = [];
  function registerPierPiece(mesh, mass = 1.0, floatOffset = 0.015, isTallPost = false) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (mesh.material !== pierLampGlowMat) {
      mesh.customDepthMaterial = jellySpring.sharedDepthMaterial;
    }
    pierGroup.add(mesh);
    const rec = {
      mesh,
      mass,
      floatOffset,
      isTallPost,
      restPos: mesh.position.clone(),
      restQuat: mesh.quaternion.clone(),
      startPos: mesh.position.clone(),
      ctrlPos: mesh.position.clone(),
      startQuat: mesh.quaternion.clone(),
      vel: new THREE.Vector3(),
      angVel: new THREE.Vector3(),
      buoyPhase: randPier() * Math.PI * 2,
      hasSplashed: false,
    };
    pierPieces.push(rec);
    return rec;
  }

  // 10 组横向分段 × 纵向错落木板（含横缝与高度微抖动）
  const plankSegGeo = trackGeo(new THREE.BoxGeometry(pierWidth, 0.022, 0.156));
  for (let i = 0; i < 10; i += 1) {
    const dist = 0.09 + i * 0.168;
    const m = new THREE.Mesh(plankSegGeo, i % 3 === 0 ? crateMat : woodMat);
    m.position
      .copy(pierStart)
      .addScaledVector(pierDir, dist)
      .addScaledVector(_up, (randPier() - 0.5) * 0.008);
    m.rotation.set((randPier() - 0.5) * 0.024, pierYaw + (randPier() - 0.5) * 0.036, (randPier() - 0.5) * 0.02);
    registerPierPiece(m, 0.85, 0.012);
  }

  // 2 根纵向承重纵梁
  const beamGeo = trackGeo(new THREE.BoxGeometry(0.034, 0.036, pierLen));
  for (let s = -1; s <= 1; s += 2) {
    const b = new THREE.Mesh(beamGeo, wetWoodMat);
    b.position
      .copy(pierStart)
      .addScaledVector(pierDir, pierLen * 0.5)
      .addScaledVector(pierSide, s * 0.125)
      .addScaledVector(_up, -0.026);
    b.rotation.y = pierYaw;
    registerPierPiece(b, 1.4, 0.008);
  }

  // 4 排 × 2 根支撑木桩 + 护栏立柱 + 桩间悬链粗麻绳（真实 cosh 弧度垂挂）
  const postUpperGeo = trackGeo(new THREE.CylinderGeometry(0.020, 0.023, 0.44, 8));
  const postWetGeo = trackGeo(new THREE.CylinderGeometry(0.024, 0.026, 0.92, 8));
  const braceGeo = trackGeo(new THREE.BoxGeometry(0.016, 0.016, 0.36));
  const pilingDists = [0.22, 0.72, 1.22, 1.66];
  const postTops = { left: [], right: [] };

  for (let p = 0; p < pilingDists.length; p += 1) {
    const d = pilingDists[p];
    for (let s = -1; s <= 1; s += 2) {
      const px = pierStart.x + pierDir.x * d + pierSide.x * s * 0.145;
      const pz = pierStart.z + pierDir.z * d + pierSide.z * s * 0.145;
      const pileGroup = new THREE.Group();
      pileGroup.position.set(px, 2.13, pz);
      const upper = new THREE.Mesh(postUpperGeo, woodMat);
      upper.position.y = 0.15;
      upper.castShadow = true;
      upper.customDepthMaterial = jellySpring.sharedDepthMaterial;
      const lower = new THREE.Mesh(postWetGeo, wetWoodMat);
      lower.position.y = -0.52;
      lower.castShadow = true;
      lower.customDepthMaterial = jellySpring.sharedDepthMaterial;
      pileGroup.add(upper, lower);
      registerPierPiece(pileGroup, 1.45, -0.01, true);
      const topPt = new THREE.Vector3(px, 2.44, pz);
      if (s < 0) postTops.left.push(topPt);
      else postTops.right.push(topPt);
    }

    if (p > 0) {
      const cx = pierStart.x + pierDir.x * d;
      const cz = pierStart.z + pierDir.z * d;
      for (let xDir = -1; xDir <= 1; xDir += 2) {
        const brace = new THREE.Mesh(braceGeo, wetWoodMat);
        brace.position.set(cx, 2.04, cz);
        brace.rotation.order = 'YXZ';
        brace.rotation.y = pierYaw + Math.PI / 2;
        brace.rotation.x = xDir * 0.56;
        registerPierPiece(brace, 1.0, 0.0);
      }
    }
  }

  // 两侧护栏立柱间的悬链粗麻绳（3 跨 × 2 侧 = 6 段独立可抛飞麻绳）
  for (const sidePts of [postTops.left, postTops.right]) {
    for (let i = 0; i < sidePts.length - 1; i += 1) {
      const p0 = sidePts[i];
      const p1 = sidePts[i + 1];
      const mid = p0.clone().lerp(p1, 0.5);
      const localPts = [];
      for (let k = 0; k <= 6; k += 1) {
        const f = k / 6;
        const u = f * 2 - 1;
        // 悬链线弧度下垂 0.055
        const sag = (Math.cosh(u * 1.15) - Math.cosh(1.15)) * 0.072;
        const pt = p0.clone().lerp(p1, f).sub(mid);
        pt.y += sag;
        localPts.push(pt);
      }
      const ropeCurve = new THREE.CatmullRomCurve3(localPts);
      const ropeGeo = trackGeo(createLoftedTubeGeometry(ropeCurve, 12, 6, () => 0.0075));
      const ropeSpanMesh = new THREE.Mesh(ropeGeo, ropeMat);
      ropeSpanMesh.position.copy(mid);
      registerPierPiece(ropeSpanMesh, 0.45, 0.008);
    }
  }

  // 木箱 ×2 + 双铁箍木桶 ×2 + 3 圈盘缆
  const crateGeo = trackGeo(new THREE.BoxGeometry(0.088, 0.088, 0.088));
  const cratePositions = [
    { d: 0.40, s: -0.075, rot: 0.28, scale: 1.0 },
    { d: 0.51, s: -0.052, rot: -0.18, scale: 0.82 },
  ];
  for (let i = 0; i < cratePositions.length; i += 1) {
    const cp = cratePositions[i];
    const cMesh = new THREE.Mesh(crateGeo, crateMat);
    cMesh.scale.setScalar(cp.scale);
    cMesh.position
      .copy(pierStart)
      .addScaledVector(pierDir, cp.d)
      .addScaledVector(pierSide, cp.s)
      .addScaledVector(_up, 0.012 + 0.044 * cp.scale);
    cMesh.rotation.y = pierYaw + cp.rot;
    registerPierPiece(cMesh, 0.72, 0.024);
  }

  const barrelBodyGeo = trackGeo(new THREE.CylinderGeometry(0.038, 0.034, 0.096, 10));
  const barrelBandGeo = trackGeo(new THREE.TorusGeometry(0.038, 0.0034, 5, 14));
  barrelBandGeo.rotateX(Math.PI / 2);
  const barrelConfigs = [
    { d: 1.14, s: 0.085, scale: 1.0 },
    { d: 1.24, s: 0.052, scale: 0.86 },
  ];
  for (let i = 0; i < barrelConfigs.length; i += 1) {
    const bc = barrelConfigs[i];
    const bGrp = new THREE.Group();
    const body = new THREE.Mesh(barrelBodyGeo, woodMat);
    body.castShadow = true;
    body.customDepthMaterial = jellySpring.sharedDepthMaterial;
    const bandA = new THREE.Mesh(barrelBandGeo, lhMetalMat);
    bandA.position.y = 0.026;
    const bandB = new THREE.Mesh(barrelBandGeo, lhMetalMat);
    bandB.position.y = -0.026;
    bGrp.add(body, bandA, bandB);
    bGrp.scale.setScalar(bc.scale);
    bGrp.position
      .copy(pierStart)
      .addScaledVector(pierDir, bc.d)
      .addScaledVector(pierSide, bc.s)
      .addScaledVector(_up, 0.012 + 0.048 * bc.scale);
    registerPierPiece(bGrp, 0.74, 0.026);
  }

  const ropeGrp = new THREE.Group();
  const ropeRingGeo = trackGeo(new THREE.TorusGeometry(0.036, 0.009, 7, 16));
  ropeRingGeo.rotateX(Math.PI / 2);
  for (let r = 0; r < 3; r += 1) {
    const rr = new THREE.Mesh(ropeRingGeo, ropeMat);
    rr.position.y = r * 0.013;
    rr.scale.setScalar(1 - r * 0.14);
    ropeGrp.add(rr);
  }
  ropeGrp.position
    .copy(pierStart)
    .addScaledVector(pierDir, 1.44)
    .addScaledVector(pierSide, -0.07)
    .addScaledVector(_up, 0.016);
  registerPierPiece(ropeGrp, 0.55, 0.01);

  // 桥头夜灯柱 + 暖光吊灯 + 径向柔光晕 Billboard
  const lampPostGrp = new THREE.Group();
  const lpStick = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.012, 0.016, 0.30, 7)), wetWoodMat);
  lpStick.position.y = 0.15;
  lpStick.castShadow = true;
  lpStick.customDepthMaterial = jellySpring.sharedDepthMaterial;
  const lpArm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.014, 0.014, 0.085)), lhMetalMat);
  lpArm.position.set(0, 0.285, 0.034);
  const lpHood = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.030, 0.024, 8)), lhMetalMat);
  lpHood.position.set(0, 0.268, 0.066);
  const lpBulb = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.019, 8, 6)), pierLampGlowMat);
  lpBulb.position.set(0, 0.246, 0.066);
  const pierHaloMat = trackMat(createGlowBillboardMaterial(jellySpring, softGlowTex, '#ffc07a', 0.12));
  pierHaloMat.uniforms.uSize.value = 0.36;
  const pierHaloMesh = new THREE.Mesh(glowQuadGeo, pierHaloMat);
  pierHaloMesh.position.set(0, 0.246, 0.066);
  pierHaloMesh.renderOrder = 6;
  lampPostGrp.add(lpStick, lpArm, lpHood, lpBulb, pierHaloMesh);
  lampPostGrp.position
    .copy(pierStart)
    .addScaledVector(pierDir, 1.64)
    .addScaledVector(pierSide, 0.11)
    .addScaledVector(_up, 0.012);
  lampPostGrp.rotation.y = pierYaw - 0.65;
  registerPierPiece(lampPostGrp, 0.9, 0.015, true);

  let pierMode = 'intact';
  let reassembleT = 0;

  function shatterPier(originX = ISLAND_PEAK_CENTER.x, originZ = ISLAND_PEAK_CENTER.z, water) {
    if (pierMode === 'shattered') return;
    pierMode = 'shattered';
    for (let i = 0; i < pierPieces.length; i += 1) {
      const p = pierPieces[i];
      p.hasSplashed = false;
      const dx = p.mesh.position.x - originX;
      const dz = p.mesh.position.z - originZ;
      const len = Math.max(Math.hypot(dx, dz), 0.1);
      const push = (1.35 + (i % 6) * 0.28) / p.mass;
      p.vel.set(
        (dx / len) * push + (Math.random() - 0.5) * 0.65,
        1.65 + Math.random() * 1.45,
        (dz / len) * push + (Math.random() - 0.5) * 0.65,
      );
      p.angVel.set((Math.random() - 0.5) * 6.5, (Math.random() - 0.5) * 5.2, (Math.random() - 0.5) * 6.5);
    }
    water?.disturb?.(-0.35, 0.65, 0.12, 12, true);
  }

  function startReassemblePier() {
    if (pierMode === 'intact') return;
    pierMode = 'reassembling';
    reassembleT = 0;
    for (let i = 0; i < pierPieces.length; i += 1) {
      const p = pierPieces[i];
      p.startPos.copy(p.mesh.position);
      p.startQuat.copy(p.mesh.quaternion);
      p.ctrlPos.copy(p.startPos).lerp(p.restPos, 0.5).addScaledVector(_up, 0.42 + (i % 4) * 0.09);
    }
  }

  function resetPier() {
    pierMode = 'intact';
    reassembleT = 0;
    for (let i = 0; i < pierPieces.length; i += 1) {
      const p = pierPieces[i];
      p.mesh.position.copy(p.restPos);
      p.mesh.quaternion.copy(p.restQuat);
      p.vel.set(0, 0, 0);
      p.angVel.set(0, 0, 0);
      p.hasSplashed = false;
    }
  }

  function updatePier(dt, water, elapsedSec) {
    if (pierMode === 'shattered') {
      const bound = SLICE_HALF - 0.26;
      for (let i = 0; i < pierPieces.length; i += 1) {
        const p = pierPieces[i];
        const pos = p.mesh.position;
        const waterY = water ? water.sampleWaterSurfaceY(pos.x, pos.z) : 2.11;
        const floorY = evalRawTerrainY(pos.x, pos.z) + 0.02;
        const targetFloatY = Math.max(waterY + p.floatOffset, floorY);

        if (pos.y > targetFloatY + 0.02) {
          p.vel.y -= 6.8 * dt;
        } else {
          // 每块抛飞栈桥构件首次砸入水面时，向 144×144 高清高度场注入真实波纹与落水声
          if (!p.hasSplashed && p.vel.y < -0.25 && waterY > floorY + 0.05) {
            p.hasSplashed = true;
            const imp = clamp(Math.abs(p.vel.y) * p.mass * 0.022, 0.032, 0.095);
            water?.disturb?.(pos.x, pos.z, imp, 5, true);
            onWoodSplash?.(p.mass, Math.abs(p.vel.y));
          }
          const sub = targetFloatY - pos.y;
          p.vel.y += sub * 14.0 * dt;
          p.vel.y *= Math.exp(-dt * 4.5);
          p.vel.x *= Math.exp(-dt * 1.9);
          p.vel.z *= Math.exp(-dt * 1.9);
          p.angVel.multiplyScalar(Math.exp(-dt * 3.4));
          pos.y += Math.sin(elapsedSec * 2.1 + p.buoyPhase) * 0.0028;

          // 落水后木板平浮、长木桩顺水平倒漂浮，避免直插水面如乱签
          const settleRate = 1 - Math.exp(-dt * 4.2);
          const targetRx = p.isTallPost ? Math.PI * 0.5 : 0;
          const curRx = Math.atan2(Math.sin(p.mesh.rotation.x), Math.cos(p.mesh.rotation.x));
          const curRz = Math.atan2(Math.sin(p.mesh.rotation.z), Math.cos(p.mesh.rotation.z));
          p.mesh.rotation.x = lerp(curRx, targetRx + Math.sin(elapsedSec * 1.8 + p.buoyPhase) * 0.05, settleRate);
          p.mesh.rotation.z = lerp(curRz, Math.cos(elapsedSec * 1.5 + p.buoyPhase) * 0.06, settleRate);
        }

        pos.addScaledVector(p.vel, dt);
        if (boatRoot.visible) {
          const bdx = pos.x - boatState.worldPos.x;
          const bdz = pos.z - boatState.worldPos.z;
          const bDist = Math.hypot(bdx, bdz);
          if (bDist < 0.85 && bDist > 1e-4) {
            const nx = bdx / bDist;
            const nz = bdz / bDist;
            pos.x = boatState.worldPos.x + nx * 0.85;
            pos.z = boatState.worldPos.z + nz * 0.85;
            p.vel.x += nx * 0.36;
            p.vel.z += nz * 0.36;
          }
        }
        if (pos.x < -bound) { pos.x = -bound; p.vel.x = Math.abs(p.vel.x) * 0.4; }
        if (pos.x > bound) { pos.x = bound; p.vel.x = -Math.abs(p.vel.x) * 0.4; }
        if (pos.z < -bound) { pos.z = -bound; p.vel.z = Math.abs(p.vel.z) * 0.4; }
        if (pos.z > bound) { pos.z = bound; p.vel.z = -Math.abs(p.vel.z) * 0.4; }

        p.mesh.rotation.x += p.angVel.x * dt;
        p.mesh.rotation.y += p.angVel.y * dt;
        p.mesh.rotation.z += p.angVel.z * dt;
      }
    } else if (pierMode === 'reassembling') {
      reassembleT = Math.min(1, reassembleT + dt / 2.6);
      const u = reassembleT < 0.5
        ? 4 * reassembleT * reassembleT * reassembleT
        : 1 - Math.pow(-2 * reassembleT + 2, 3) / 2;
      const inv = 1 - u;
      for (let i = 0; i < pierPieces.length; i += 1) {
        const p = pierPieces[i];
        p.mesh.position.set(
          inv * inv * p.startPos.x + 2 * inv * u * p.ctrlPos.x + u * u * p.restPos.x,
          inv * inv * p.startPos.y + 2 * inv * u * p.ctrlPos.y + u * u * p.restPos.y,
          inv * inv * p.startPos.z + 2 * inv * u * p.ctrlPos.z + u * u * p.restPos.z,
        );
        p.mesh.quaternion.copy(p.startQuat).slerp(p.restQuat, u);
      }
      if (reassembleT >= 1) resetPier();
    }
  }

  // =========================================================================
  // 6. 52 只带柔光贴图异步闪烁夜间萤火虫（Points 单 DrawCall，严保 Alpha）
  // =========================================================================
  const FIREFLY_COUNT = 52;
  const ffPosArr = new Float32Array(FIREFLY_COUNT * 3);
  const ffAlphaArr = new Float32Array(FIREFLY_COUNT);
  const ffSizeArr = new Float32Array(FIREFLY_COUNT);
  const randFf = createRng(71288);
  const fireflies = Array.from({ length: FIREFLY_COUNT }, (_, i) => {
    const ang = (i / FIREFLY_COUNT) * Math.PI * 2 + randFf() * 0.6;
    const rad = 0.25 + randFf() * 1.85;
    const bx = clamp(ISLAND_PEAK_CENTER.x + Math.cos(ang) * rad, -SLICE_HALF + 0.5, SLICE_HALF - 0.35);
    const bz = clamp(ISLAND_PEAK_CENTER.z + Math.sin(ang) * rad, -SLICE_HALF + 0.35, SLICE_HALF - 0.5);
    const by = evalTotalLandY(bx, bz) + 0.16 + randFf() * 1.05;
    ffSizeArr[i] = 0.12 + randFf() * 0.09;
    return {
      bx,
      by,
      bz,
      phase: randFf() * Math.PI * 2,
      speed: 0.45 + randFf() * 0.55,
      omega: 1.2 + randFf() * 1.4,
      driftR: 0.10 + randFf() * 0.22,
    };
  });

  const ffGeo = trackGeo(new THREE.BufferGeometry());
  const ffPosAttr = new THREE.BufferAttribute(ffPosArr, 3);
  const ffAlphaAttr = new THREE.BufferAttribute(ffAlphaArr, 1);
  ffPosAttr.setUsage(THREE.DynamicDrawUsage);
  ffAlphaAttr.setUsage(THREE.DynamicDrawUsage);
  ffGeo.setAttribute('position', ffPosAttr);
  ffGeo.setAttribute('aFfAlpha', ffAlphaAttr);
  ffGeo.setAttribute('aFfSize', new THREE.BufferAttribute(ffSizeArr, 1));

  const ffMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: {
        ...jellySpring.uniforms,
        tGlow: { value: softGlowTex },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 1.6) },
        uCameraZoom: { value: 1.0 },
      },
      vertexShader: /* glsl */ `
        ${GLSL_JELLY_DEFORM_CHUNK}
        attribute float aFfAlpha;
        attribute float aFfSize;
        uniform float uPixelRatio;
        uniform float uCameraZoom;
        varying float vAlpha;
        void main() {
          vAlpha = aFfAlpha;
          vec3 defPos = gpEvalJellyDeform(position);
          gl_Position = projectionMatrix * viewMatrix * vec4(defPos, 1.0);
          gl_PointSize = clamp(aFfSize * uPixelRatio * uCameraZoom * 115.0, 4.0, 32.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform sampler2D tGlow;
        varying float vAlpha;
        void main() {
          if (vAlpha <= 0.01) discard;
          float g = texture2D(tGlow, gl_PointCoord).a;
          float a = g * vAlpha;
          if (a < 0.008) discard;
          // 暖黄绿萤火核 (#d8ff7a) 叠 HDR 提亮触发多级柔和泛光
          vec3 col = mix(vec3(0.65, 0.96, 0.28), vec3(1.45, 1.65, 0.85), g);
          gl_FragColor = vec4(col * a, 0.0);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      blendEquationAlpha: THREE.AddEquation,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
    }),
  );
  const fireflyPoints = new THREE.Points(ffGeo, ffMat);
  fireflyPoints.renderOrder = 6;
  fireflyPoints.frustumCulled = false;
  crownPropsGroup.add(fireflyPoints);

  // =========================================================================
  // 7. 5 只两段铰接拍翅滑翔海鸥
  // =========================================================================
  const gullsGroup = new THREE.Group();
  gullsGroup.name = 'SeagullsGroup';
  baseGroup.add(gullsGroup);

  const gullBodyMat = trackMat(new THREE.MeshStandardMaterial({ color: '#f5f4f0', roughness: 0.62, envMapIntensity: 0.45 }));
  const gullMidMat = trackMat(new THREE.MeshStandardMaterial({ color: '#9aa0a6', roughness: 0.68, envMapIntensity: 0.38 }));
  const gullTipMat = trackMat(new THREE.MeshStandardMaterial({ color: '#3a3a3a', roughness: 0.72, envMapIntensity: 0.35 }));
  const gullBeakMat = trackMat(new THREE.MeshStandardMaterial({ color: '#f2b631', roughness: 0.52 }));

  const gBodyGeo = trackGeo(new THREE.CapsuleGeometry(0.018, 0.080, 4, 8));
  gBodyGeo.rotateX(Math.PI / 2);
  const gBeakGeo = trackGeo(new THREE.ConeGeometry(0.008, 0.034, 6));
  gBeakGeo.rotateX(Math.PI / 2);
  const gInnerWingGeo = trackGeo(new THREE.BoxGeometry(0.092, 0.006, 0.044));
  const gOuterWingGeo = trackGeo(new THREE.BoxGeometry(0.102, 0.005, 0.032));

  const gulls = [];
  for (let i = 0; i < 5; i += 1) {
    const root = new THREE.Group();
    const body = new THREE.Mesh(gBodyGeo, gullBodyMat);
    const beak = new THREE.Mesh(gBeakGeo, gullBeakMat);
    beak.position.set(0, -0.003, 0.064);
    root.add(body, beak);

    const wings = [];
    for (let side = -1; side <= 1; side += 2) {
      const innerPivot = new THREE.Group();
      innerPivot.position.set(side * 0.015, 0.004, 0.004);
      const innerMesh = new THREE.Mesh(gInnerWingGeo, gullMidMat);
      innerMesh.position.x = side * 0.046;
      innerPivot.add(innerMesh);

      const outerPivot = new THREE.Group();
      outerPivot.position.set(side * 0.090, 0, -0.004);
      const outerMesh = new THREE.Mesh(gOuterWingGeo, gullTipMat);
      outerMesh.position.x = side * 0.048;
      outerPivot.add(outerMesh);

      innerPivot.add(outerPivot);
      root.add(innerPivot);
      wings.push({ side, innerPivot, outerPivot });
    }

    gullsGroup.add(root);
    gulls.push({
      root,
      wings,
      orbitR: 1.68 + i * 0.30,
      baseY: 4.18 + (i % 3) * 0.28,
      angle: i * 1.28 + 0.4,
      speed: 0.30 + (i % 2) * 0.07,
      flapPhase: i * 1.4,
      glideTimer: 2.2 + i * 0.9,
      gliding: i % 2 === 0,
      scatterFactor: 0,
      scatterTarget: 0,
      centerX: -0.32 + (i % 2) * 0.36,
      centerZ: 0.18 - (i % 2) * 0.24,
    });
  }

  function scatterSeagulls() {
    for (let i = 0; i < gulls.length; i += 1) gulls[i].scatterTarget = 1;
  }
  function returnSeagulls() {
    for (let i = 0; i < gulls.length; i += 1) gulls[i].scatterTarget = 0;
  }

  function updateSeagulls(dt, elapsedSec) {
    for (let i = 0; i < gulls.length; i += 1) {
      const g = gulls[i];
      const rate = g.scatterTarget > g.scatterFactor ? 1.5 : 0.42;
      g.scatterFactor = lerp(g.scatterFactor, g.scatterTarget, 1 - Math.exp(-dt * rate));
      const spd = g.speed * (1 + g.scatterFactor * 1.85);
      g.angle += spd * dt;
      const rad = g.orbitR + g.scatterFactor * 2.8;
      const alt = g.baseY + g.scatterFactor * 1.75 + Math.sin(elapsedSec * 0.72 + i) * 0.14;

      g.root.position.set(g.centerX + Math.cos(g.angle) * rad, alt, g.centerZ + Math.sin(g.angle) * rad);
      g.root.rotation.set(0, -g.angle, -0.22 - g.scatterFactor * 0.18);

      g.glideTimer -= dt;
      if (g.scatterFactor > 0.15) {
        g.gliding = false;
      } else if (g.glideTimer <= 0) {
        g.gliding = !g.gliding;
        g.glideTimer = g.gliding ? 2.8 + (i % 2) * 0.8 : 1.15;
      }

      const flapHz = lerp(2.2, 4.4, g.scatterFactor);
      g.flapPhase += dt * flapHz * Math.PI * 2;
      const innerAmp = g.gliding ? 0.08 : 0.56;
      const outerAmp = g.gliding ? 0.06 : 0.38;
      const innerAng = Math.sin(g.flapPhase) * innerAmp + (g.gliding ? 0.14 : 0);
      const outerAng = Math.sin(g.flapPhase - 0.78) * outerAmp;
      for (let w = 0; w < 2; w += 1) {
        g.wings[w].innerPivot.rotation.z = g.wings[w].side * innerAng;
        g.wings[w].outerPivot.rotation.z = g.wings[w].side * outerAng;
      }
    }
  }

  // =========================================================================
  // 8. 精雕鼓风劈浪迷你海盗船（流线船板壳+深色舷缘+亮窗船尾舱+顶点波浪鼓风主/副帆+
  //    顶点飘动手绘海盗旗+斜桅拉索+6 门迷你炮+柔光晕舷灯+28 片船首尾扩散泡沫尾迹池）
  // =========================================================================
  const boatRoot = new THREE.Group();
  boatRoot.name = 'MiniPirateBoat';
  baseGroup.add(boatRoot);

  const boatHullMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#885836',
      map: woodTex,
      roughness: 0.74,
      envMapIntensity: 0.44,
    }),
  );
  const boatGunwaleMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#3a2416', roughness: 0.68, envMapIntensity: 0.42 }),
  );
  const boatTrimMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#a8845a', roughness: 0.76, envMapIntensity: 0.40 }),
  );
  const boatCannonMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#2b2d30', roughness: 0.42, metalness: 0.72 }),
  );
  const boatSailMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#f3ead8',
      roughness: 0.86,
      side: THREE.DoubleSide,
      envMapIntensity: 0.32,
    }),
  );
  const boatFlagMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: proceduralAssets?.textures?.pirateFlag || null,
      color: '#ffffff',
      roughness: 0.82,
      side: THREE.DoubleSide,
    }),
  );
  const boatLampMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#fff2cc',
      emissive: new THREE.Color('#ffc27a'),
      emissiveIntensity: 0.16,
      roughness: 0.22,
    }),
  );

  // 为主帆与手绘海盗旗注入实时顶点鼓风波浪动画 + 全局果冻形变
  const sailWaveUniforms = { uSailTime: { value: 0 }, uSailWind: { value: 1.0 } };
  jellySpring.injectMaterial(boatSailMat, {
    cacheTag: 'gp-boat-sail-wave-v2',
    extraCompile: (shader) => {
      Object.assign(shader.uniforms, sailWaveUniforms);
      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        '#include <common>\nuniform float uSailTime;\nuniform float uSailWind;\n',
      );
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          float billow = sin(uv.x * 3.14159265) * sin(uv.y * 3.14159265);
          transformed.z += billow * (0.018 + 0.016 * sin(uSailTime * 2.4 + uv.y * 3.6 + uv.x * 2.2)) * uSailWind;
        }
        `,
      );
    },
  });
  jellySpring.injectMaterial(boatFlagMat, {
    cacheTag: 'gp-boat-flag-wave-v2',
    extraCompile: (shader) => {
      Object.assign(shader.uniforms, sailWaveUniforms);
      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        '#include <common>\nuniform float uSailTime;\nuniform float uSailWind;\n',
      );
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          float flutter = (1.0 - uv.x);
          transformed.z += sin(uSailTime * 6.5 - uv.x * 7.5) * 0.014 * flutter * uSailWind;
        }
        `,
      );
    },
  });
  [boatHullMat, boatGunwaleMat, boatTrimMat, boatCannonMat, boatLampMat].forEach((m, i) => {
    jellySpring.injectMaterial(m, { cacheTag: `gp-boat-v2-${i}` });
  });

  // 流线木质船壳（长 ~0.78、宽 ~0.29）
  const hullGeo = trackGeo(new THREE.SphereGeometry(0.185, 18, 12));
  const hPos = hullGeo.attributes.position;
  for (let i = 0; i < hPos.count; i += 1) {
    let x = hPos.getX(i);
    let y = hPos.getY(i);
    let z = hPos.getZ(i);
    z *= 2.15;
    x *= 0.80 * (1 - smoothstep(0.08, 0.40, z) * 0.68);
    y = y > 0.03 ? 0.052 + Math.abs(z) * 0.085 : y * 0.80;
    hPos.setXYZ(i, x, y, z);
  }
  hullGeo.computeVertexNormals();
  const hullMesh = new THREE.Mesh(hullGeo, boatHullMat);
  hullMesh.castShadow = true;
  hullMesh.receiveShadow = true;
  hullMesh.customDepthMaterial = jellySpring.sharedDepthMaterial;
  boatRoot.add(hullMesh);

  // 深色实体舷缘
  const gunwaleGeo = trackGeo(new THREE.TorusGeometry(0.168, 0.015, 6, 24));
  gunwaleGeo.rotateX(Math.PI / 2);
  gunwaleGeo.scale(0.82, 1, 2.08);
  const gunwale = new THREE.Mesh(gunwaleGeo, boatGunwaleMat);
  gunwale.position.y = 0.078;
  boatRoot.add(gunwale);

  // 船尾舱 + 夜间暖亮船尾窗
  const sternCabin = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.21, 0.076, 0.18)), boatTrimMat);
  sternCabin.position.set(0, 0.102, -0.23);
  sternCabin.castShadow = true;
  sternCabin.customDepthMaterial = jellySpring.sharedDepthMaterial;
  boatRoot.add(sternCabin);

  const cabinWinGeo = trackGeo(new THREE.BoxGeometry(0.026, 0.024, 0.012));
  for (let w = -1; w <= 1; w += 1) {
    const cw = new THREE.Mesh(cabinWinGeo, boatLampMat);
    cw.position.set(w * 0.052, 0.106, -0.322);
    boatRoot.add(cw);
  }

  // 主桅 + 横桁 + 船首斜桅 + 4 根纤细拉索
  const mast = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.011, 0.016, 0.66, 7)), boatTrimMat);
  mast.position.set(0, 0.39, 0.02);
  mast.castShadow = true;
  mast.customDepthMaterial = jellySpring.sharedDepthMaterial;
  boatRoot.add(mast);

  const yard = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.007, 0.007, 0.38, 6)), boatTrimMat);
  yard.rotation.z = Math.PI / 2;
  yard.position.set(0, 0.56, 0.036);
  boatRoot.add(yard);

  const bowsprit = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.007, 0.012, 0.28, 6)), boatTrimMat);
  bowsprit.position.set(0, 0.13, 0.44);
  bowsprit.rotation.x = Math.PI * 0.36;
  boatRoot.add(bowsprit);

  // 4 根拉索合批为 1 网格
  const stayParts = [];
  const stayDefs = [
    [new THREE.Vector3(0, 0.66, 0.02), new THREE.Vector3(0, 0.19, 0.52)],
    [new THREE.Vector3(0, 0.64, 0.02), new THREE.Vector3(0, 0.14, -0.31)],
    [new THREE.Vector3(0, 0.58, 0.02), new THREE.Vector3(-0.125, 0.09, -0.02)],
    [new THREE.Vector3(0, 0.58, 0.02), new THREE.Vector3(0.125, 0.09, -0.02)],
  ];
  for (let i = 0; i < stayDefs.length; i += 1) {
    const curve = new THREE.LineCurve3(stayDefs[i][0], stayDefs[i][1]);
    stayParts.push({ geometry: createLoftedTubeGeometry(curve, 2, 4, () => 0.0028) });
  }
  const staysMesh = new THREE.Mesh(trackGeo(mergeColorGeometries(stayParts)), ropeMat);
  stayParts.forEach((p) => p.geometry.dispose());
  boatRoot.add(staysMesh);

  // 6 门迷你船侧小炮（每侧 3 门，合批为 1 网格）
  const cannonSrc = new THREE.CylinderGeometry(0.0085, 0.011, 0.048, 6);
  cannonSrc.rotateZ(Math.PI / 2);
  const cannonParts = [];
  for (let s = -1; s <= 1; s += 2) {
    for (let k = -1; k <= 1; k += 1) {
      _dummy.position.set(s * 0.132, 0.072, k * 0.095 + 0.02);
      _dummy.rotation.set(0, 0, s * -0.08);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      cannonParts.push({ geometry: cannonSrc, matrix: _dummy.matrix.clone() });
    }
  }
  const cannonsMesh = new THREE.Mesh(trackGeo(mergeColorGeometries(cannonParts)), boatCannonMat);
  cannonSrc.dispose();
  boatRoot.add(cannonsMesh);

  // 16×12 细分鼓风主帆 + 斜向三角副帆
  const sailGeo = trackGeo(new THREE.PlaneGeometry(0.36, 0.36, 16, 12));
  const sPos = sailGeo.attributes.position;
  for (let i = 0; i < sPos.count; i += 1) {
    const sx = sPos.getX(i);
    const sy = sPos.getY(i);
    const belly = Math.cos((sx / 0.19) * Math.PI * 0.5) * Math.cos((sy / 0.19) * Math.PI * 0.5) * 0.082;
    sPos.setZ(i, belly);
  }
  sailGeo.computeVertexNormals();
  const sailMesh = new THREE.Mesh(sailGeo, boatSailMat);
  sailMesh.position.set(0, 0.39, 0.052);
  sailMesh.castShadow = true;
  sailMesh.customDepthMaterial = jellySpring.sharedDepthMaterial;
  boatRoot.add(sailMesh);

  const jibGeo = trackGeo(new THREE.BufferGeometry());
  jibGeo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([0, 0.56, 0.04, 0, 0.17, 0.46, 0.032, 0.25, 0.16], 3),
  );
  jibGeo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 0, 0.4, 0.3], 2));
  jibGeo.computeVertexNormals();
  const jibMesh = new THREE.Mesh(jibGeo, boatSailMat);
  boatRoot.add(jibMesh);

  // 顶点飘动程序化手绘骷髅海盗旗
  const flagPivot = new THREE.Group();
  flagPivot.position.set(0, 0.69, 0.02);
  const flagMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.145, 0.088, 10, 2)), boatFlagMat);
  flagMesh.position.set(0, 0, -0.072);
  flagMesh.rotation.y = Math.PI / 2;
  flagPivot.add(flagMesh);
  boatRoot.add(flagPivot);

  // 船尾柔光晕舷灯
  const sternLamp = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.022, 8, 6)), boatLampMat);
  sternLamp.position.set(0, 0.178, -0.32);
  boatRoot.add(sternLamp);

  const boatHaloMat = trackMat(createGlowBillboardMaterial(jellySpring, softGlowTex, '#ffcf8a', 0.12));
  boatHaloMat.uniforms.uSize.value = 0.28;
  const boatHaloMesh = new THREE.Mesh(glowQuadGeo, boatHaloMat);
  boatHaloMesh.position.set(0, 0.178, -0.32);
  boatHaloMesh.renderOrder = 6;
  boatRoot.add(boatHaloMesh);

  // 28 片船首劈浪与船尾扩散不规则泡沫尾迹池（InstancedMesh 1 DrawCall）
  const MAX_WAKE = 28;
  const wakeGeo = trackGeo(new THREE.PlaneGeometry(1.0, 1.0));
  wakeGeo.rotateX(-Math.PI / 2);
  const wakeAgeArr = new Float32Array(MAX_WAKE).fill(1);
  const wakeSeedArr = new Float32Array(MAX_WAKE);
  for (let i = 0; i < MAX_WAKE; i += 1) wakeSeedArr[i] = i * 1.37;
  const wakeAgeAttr = new THREE.InstancedBufferAttribute(wakeAgeArr, 1);
  wakeGeo.setAttribute('aWakeAge', wakeAgeAttr);
  wakeGeo.setAttribute('aWakeSeed', new THREE.InstancedBufferAttribute(wakeSeedArr, 1));

  const wakeMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: {
        ...jellySpring.uniforms,
        uNightFactor: { value: 0 },
        uTurbidity: { value: 0 },
      },
      vertexShader: /* glsl */ `
        ${GLSL_JELLY_DEFORM_CHUNK}
        attribute float aWakeAge;
        attribute float aWakeSeed;
        varying vec2 vUv;
        varying float vAge;
        varying float vSeed;
        void main() {
          vUv = uv;
          vAge = aWakeAge;
          vSeed = aWakeSeed;
          vec4 wp = instanceMatrix * vec4(position, 1.0);
          wp.xyz = gpEvalJellyDeform(wp.xyz);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uNightFactor;
        uniform float uTurbidity;
        varying vec2 vUv;
        varying float vAge;
        varying float vSeed;
        float h21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }
        float n2(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
        }
        void main() {
          if (vAge >= 0.99) discard;
          vec2 c = vUv * 2.0 - 1.0;
          float r = length(c);
          float noise = n2(vUv * 6.5 + vSeed) * 0.62 + n2(vUv * 13.0 - vSeed * 1.4) * 0.38;
          // 柔和破散泡沫团，随年龄淡出
          float mask = smoothstep(0.92, 0.25, r + (noise - 0.5) * 0.45) * smoothstep(0.32, 0.68, noise);
          float alpha = mask * pow(1.0 - vAge, 1.45) * mix(0.62, 0.38, uNightFactor);
          if (alpha < 0.01) discard;
          vec3 col = mix(vec3(0.96, 0.97, 0.94), vec3(0.54, 0.48, 0.28), uTurbidity * 0.82);
          col = mix(col, vec3(0.42, 0.78, 0.88), uNightFactor * 0.68);
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
    }),
  );
  const wakeMesh = new THREE.InstancedMesh(wakeGeo, wakeMat, MAX_WAKE);
  wakeMesh.renderOrder = 4;
  wakeMesh.frustumCulled = false;
  const _zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
  const wakeSlots = Array.from({ length: MAX_WAKE }, () => ({
    alive: false,
    x: 0,
    z: 0,
    age: 1,
    maxAge: 2.2,
    baseScale: 0.16,
    yaw: 0,
  }));
  for (let i = 0; i < MAX_WAKE; i += 1) wakeMesh.setMatrixAt(i, _zeroMat);
  wakeMesh.instanceMatrix.needsUpdate = true;
  baseGroup.add(wakeMesh);
  let wakeCursor = 0;
  let wakeSpawnTimer = 0;
  let bowWaveTimer = 0;

  const boatState = {
    phase: 0.4,
    centerX: -1.82,
    centerZ: 1.56,
    radiusX: 0.72,
    radiusZ: 0.56,
    squishEnergy: 0,
    smoothRoll: 0,
    smoothPitch: 0,
    worldPos: new THREE.Vector3(-1.82, 2.11, 1.56),
  };

  function randomizeBoat(seed) {
    const r = createRng(seed);
    boatState.phase = r() * Math.PI * 2;
    boatState.centerX = -1.96 + r() * 0.34;
    boatState.centerZ = 1.38 + r() * 0.38;
  }

  function triggerBoatSquish() {
    boatState.squishEnergy = 1.0;
  }

  function spawnWakePatch(x, z, yaw, scale, maxAge) {
    const s = wakeSlots[wakeCursor];
    wakeCursor = (wakeCursor + 1) % MAX_WAKE;
    s.alive = true;
    s.x = x;
    s.z = z;
    s.yaw = yaw;
    s.baseScale = scale;
    s.age = 0;
    s.maxAge = maxAge;
  }

  const _worldLampPos = new THREE.Vector3();

  function updateBoat(dt, snap, water, elapsedSec) {
    const visible = Boolean(snap.speciesVisible?.boat ?? true);
    boatRoot.visible = visible;
    wakeMesh.visible = visible;
    if (!visible) return;

    boatState.phase += dt * 0.22;
    const bx = boatState.centerX + Math.cos(boatState.phase) * boatState.radiusX;
    const bz = boatState.centerZ + Math.sin(boatState.phase * 2) * boatState.radiusZ * 0.55;
    const nextX = boatState.centerX + Math.cos(boatState.phase + 0.05) * boatState.radiusX;
    const nextZ = boatState.centerZ + Math.sin((boatState.phase + 0.05) * 2) * boatState.radiusZ * 0.55;
    const heading = Math.atan2(nextX - bx, nextZ - bz);
    const fwdX = Math.sin(heading);
    const fwdZ = Math.cos(heading);
    const rightX = fwdZ;
    const rightZ = -fwdX;

    // 船首、船尾、左舷、右舷四点采样实时高度场求真实纵摇与横摇（限幅 ±8°）
    const surfY = water ? water.sampleWaterSurfaceY(bx, bz) : snap.tideY;
    let targetPitch = 0;
    let targetRoll = 0;
    if (water) {
      const yBow = water.sampleWaterSurfaceY(bx + fwdX * 0.32, bz + fwdZ * 0.32);
      const yStern = water.sampleWaterSurfaceY(bx - fwdX * 0.32, bz - fwdZ * 0.32);
      const yPort = water.sampleWaterSurfaceY(bx - rightX * 0.14, bz - rightZ * 0.14);
      const yStbd = water.sampleWaterSurfaceY(bx + rightX * 0.14, bz + rightZ * 0.14);
      targetPitch = clamp(Math.atan2(yStern - yBow, 0.64) * 0.85, -0.14, 0.14);
      targetRoll = clamp(Math.atan2(yPort - yStbd, 0.28) * 0.65, -0.14, 0.14);
    }

    const damp = 1 - Math.exp(-dt * 6.5);
    boatState.smoothPitch = lerp(boatState.smoothPitch, targetPitch, damp);
    boatState.smoothRoll = lerp(boatState.smoothRoll, targetRoll, damp);

    boatState.squishEnergy *= Math.exp(-dt * 4.5);
    const sq = Math.sin(elapsedSec * 14.0) * boatState.squishEnergy * 0.15;
    const breath = Math.sin(elapsedSec * 1.45 + 0.8) * 0.016;

    boatRoot.position.set(bx, surfY + 0.018, bz);
    boatRoot.rotation.order = 'YXZ';
    boatRoot.rotation.set(boatState.smoothPitch, heading, boatState.smoothRoll);
    boatRoot.scale.set(1 + sq * 0.65 + breath, 1 - sq - breath * 0.5, 1 + sq * 0.65 + breath);
    flagPivot.rotation.y = Math.sin(elapsedSec * Math.PI * 2.8) * 0.22;

    boatState.worldPos.copy(boatRoot.position);
    if (stage?.lights?.boatLampLight) {
      _worldLampPos.set(bx - fwdX * 0.30, surfY + 0.20, bz - fwdZ * 0.30);
      jellySpring.deformPointCPU(_worldLampPos, stage.lights.boatLampLight.position);
    }

    // 船首劈浪轻推实时波纹 + 船首尾双路生成扩散泡沫尾迹
    bowWaveTimer -= dt;
    if (bowWaveTimer <= 0 && water) {
      bowWaveTimer = 0.14;
      water.disturb(bx + fwdX * 0.38, bz + fwdZ * 0.38, 0.012, 0, false);
    }
    wakeSpawnTimer -= dt;
    if (wakeSpawnTimer <= 0) {
      wakeSpawnTimer = 0.20;
      // 船尾扩散泡沫
      spawnWakePatch(bx - fwdX * 0.36 + (Math.random() - 0.5) * 0.05, bz - fwdZ * 0.36 + (Math.random() - 0.5) * 0.05, heading, 0.18, 2.2);
      // 船首两舷劈浪细沫
      const side = Math.random() > 0.5 ? 1 : -1;
      spawnWakePatch(bx + fwdX * 0.26 + rightX * side * 0.11, bz + fwdZ * 0.26 + rightZ * side * 0.11, heading, 0.13, 1.35);
    }

    wakeMat.uniforms.uNightFactor.value = snap.nightFactor;
    wakeMat.uniforms.uTurbidity.value = snap.turbidity;
    for (let i = 0; i < MAX_WAKE; i += 1) {
      const w = wakeSlots[i];
      if (!w.alive) {
        wakeAgeArr[i] = 1;
        continue;
      }
      w.age += dt;
      if (w.age >= w.maxAge) {
        w.alive = false;
        wakeAgeArr[i] = 1;
        wakeMesh.setMatrixAt(i, _zeroMat);
        continue;
      }
      const p = w.age / w.maxAge;
      wakeAgeArr[i] = p;
      const sc = w.baseScale * (1.0 + p * 2.2);
      const wy = water ? water.sampleWaterSurfaceY(w.x, w.z) : snap.tideY;
      _dummy.position.set(w.x, wy + 0.008, w.z);
      _dummy.rotation.set(0, w.yaw + i * 0.6, 0);
      _dummy.scale.set(sc, 1, sc * 1.25);
      _dummy.updateMatrix();
      wakeMesh.setMatrixAt(i, _dummy.matrix);
    }
    wakeAgeAttr.needsUpdate = true;
    wakeMesh.instanceMatrix.needsUpdate = true;
  }

  // =========================================================================
  // 9. 每帧统一更新
  // =========================================================================
  function update(dt, snap, water, elapsedSec) {
    const windBoost = 0.72 + snap.waveStrength * 0.85;
    for (let i = 0; i < windUniformList.length; i += 1) {
      windUniformList[i].uWindTime.value = elapsedSec;
      windUniformList[i].uWindBoost.value = windBoost;
    }
    sailWaveUniforms.uSailTime.value = elapsedSec;
    sailWaveUniforms.uSailWind.value = windBoost;

    const n = snap.nightFactor;
    const lampNight = smoothstep(0.18, 0.68, n);
    // 日间关闭灯头自发光与柔光晕杜绝白天灯塔 Bloom，入夜平滑点亮暖金灯火与旋转双光束
    lhGlowMat.emissiveIntensity = lerp(0.0, 2.35, lampNight);
    pierLampGlowMat.emissiveIntensity = lerp(0.0, 2.25, lampNight);
    boatLampMat.emissiveIntensity = lerp(0.0, 2.15, lampNight);

    lhHaloMat.uniforms.uOpacity.value = lerp(0.0, 0.90, lampNight);
    pierHaloMat.uniforms.uOpacity.value = lerp(0.0, 0.84, lampNight);
    boatHaloMat.uniforms.uOpacity.value = lerp(0.0, 0.78, lampNight);
    poolGlowHaloMat.uniforms.uOpacity.value = lerp(0.12, 0.28, n) * (1 - snap.turbidity * 0.82);

    // 灯塔双锥体旋转体积光束（周期约 8 秒，仅入夜渐亮）
    beamPivot.rotation.y = elapsedSec * 0.78;
    beamMat.uniforms.uOpacity.value = lampNight > 0.02 ? 0.48 * lampNight : 0;

    // 52 只异步闪烁萤火虫
    ffMat.uniforms.uCameraZoom.value = stage?.orbit?.zoom || 1.0;
    ffMat.uniforms.uPixelRatio.value = stage?.getCurrentDpr?.() || 1.0;
    fireflyPoints.visible = n > 0.06;
    if (fireflyPoints.visible) {
      const ffVis = smoothstep(0.06, 0.56, n);
      for (let i = 0; i < FIREFLY_COUNT; i += 1) {
        const f = fireflies[i];
        const t = elapsedSec * f.speed + f.phase;
        const pulse = Math.pow(Math.max(0, Math.sin(elapsedSec * f.omega + f.phase * 2.1)), 3.2);
        ffPosArr[i * 3] = f.bx + Math.sin(t) * f.driftR;
        ffPosArr[i * 3 + 1] = f.by + Math.sin(t * 1.35 + 1.1) * 0.11;
        ffPosArr[i * 3 + 2] = f.bz + Math.cos(t * 0.85) * f.driftR;
        ffAlphaArr[i] = ffVis * (0.12 + 0.88 * pulse);
      }
      ffPosAttr.needsUpdate = true;
      ffAlphaAttr.needsUpdate = true;
    }

    // 主池睡莲叶随局部水位轻盈浮沉微转
    for (let i = 0; i < lilyPads.length; i += 1) {
      const lp = lilyPads[i];
      const wy = water ? water.sampleWaterSurfaceY(lp.x, lp.z) : snap.tideY;
      lp.mesh.position.y = Math.max(mainPool.floorY + 0.04, wy + 0.008);
      lp.mesh.rotation.y = lp.baseRot + Math.sin(elapsedSec * 0.75 + lp.phase) * 0.12;
    }

    // 同步夜间点光源至形变后灯具坐标
    if (stage?.lights?.lighthouseLight) {
      beaconCore.getWorldPosition(_worldLampPos);
      jellySpring.deformPointCPU(_worldLampPos, stage.lights.lighthouseLight.position);
    }
    if (stage?.lights?.pierLampLight) {
      lpBulb.getWorldPosition(_worldLampPos);
      jellySpring.deformPointCPU(_worldLampPos, stage.lights.pierLampLight.position);
    }

    updatePier(dt, water, elapsedSec);
    updateSeagulls(dt, elapsedSec);
    updateBoat(dt, snap, water, elapsedSec);
  }

  function reset() {
    resetPier();
    returnSeagulls();
    for (let i = 0; i < MAX_WAKE; i += 1) {
      wakeSlots[i].alive = false;
      wakeAgeArr[i] = 1;
      wakeMesh.setMatrixAt(i, _zeroMat);
    }
    wakeAgeAttr.needsUpdate = true;
    wakeMesh.instanceMatrix.needsUpdate = true;
  }

  function dispose() {
    crownGrassMesh.dispose();
    outerGrassMesh.dispose();
    leafletMesh.dispose();
    rocksMesh.dispose();
    pebbleMesh.dispose();
    shellMesh.dispose();
    kelpMesh.dispose();
    wakeMesh.dispose();
    for (let i = 0; i < disposables.length; i += 1) {
      disposables[i].dispose?.();
    }
  }

  const boatInfo = { visible: true, worldPos: boatState.worldPos };

  /** 暂停态实时同步海盗船显隐与灯具昼夜光照，确保控件无延迟响应 */
  function syncVisibility(snap) {
    const vis = snap.speciesVisible?.boat ?? true;
    boatRoot.visible = vis;
    wakeMesh.visible = vis;
    const lampNight = smoothstep(0.18, 0.68, snap.nightFactor);
    lhGlowMat.emissiveIntensity = lerp(0.0, 2.35, lampNight);
    pierLampGlowMat.emissiveIntensity = lerp(0.0, 2.25, lampNight);
    boatLampMat.emissiveIntensity = lerp(0.0, 2.15, lampNight);
    lhHaloMat.uniforms.uOpacity.value = lerp(0.0, 0.90, lampNight);
    pierHaloMat.uniforms.uOpacity.value = lerp(0.0, 0.84, lampNight);
    boatHaloMat.uniforms.uOpacity.value = lerp(0.0, 0.78, lampNight);
    beamMat.uniforms.uOpacity.value = lampNight > 0.02 ? 0.48 * lampNight : 0;
    fireflyPoints.visible = snap.nightFactor > 0.06;
  }

  return {
    baseGroup,
    crownPropsGroup,
    warmupObjects: [beamA, beamB, fireflyPoints, wakeMesh, lhHaloMesh, pierHaloMesh, boatHaloMesh],
    pier: {
      shatter: shatterPier,
      reassemble: startReassemblePier,
      reset: resetPier,
    },
    seagulls: {
      scatter: scatterSeagulls,
      returnHome: returnSeagulls,
    },
    getBoatInfo: () => {
      boatInfo.visible = boatRoot.visible;
      return boatInfo;
    },
    syncVisibility,
    randomizeBoat,
    randomizeVariants: layoutRocksAndKelp,
    triggerBoatSquish,
    update,
    reset,
    dispose,
  };
}
