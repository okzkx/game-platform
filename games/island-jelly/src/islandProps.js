// L2 博物微缩植物与建筑层：风动青苔草簇、羽丝分裂柔美棕榈、细栏杆双光束红白灯塔、夜间萤火虫、可解体旧木栈桥、礁石海草、两段拍翅海鸥与深水海盗船

import * as THREE from 'three';
import { GLSL_JELLY_DEFORM_CHUNK } from './jellySpring.js';
import { SLICE_HALF, clamp, createRng, lerp, mergeColorGeometries, smoothstep } from './mathNoise.js';
import {
  ISLAND_PEAK_CENTER,
  TIDEPOOLS,
  evalBaseTerrainY,
  evalTotalLandY,
} from './terrainStrata.js';

/** 构造带根部锚点与自然收尖的单个草叶/羽丝几何体 */
function createTaperedBladeGeometry(width, length, droop = 0.14) {
  const geo = new THREE.BufferGeometry();
  const segs = 4;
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

/** 构造圆润低饱和海岛礁石基础几何体（非生硬尖角多面体） */
function createRoundedRockGeometry() {
  const geo = new THREE.IcosahedronGeometry(1, 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n =
      0.86 +
      0.11 * Math.sin(x * 3.1 + z * 2.4) +
      0.07 * Math.cos(y * 3.7 - x * 2.2);
    const flatBottom = y < -0.2 ? lerp(y, -0.58, 0.55) : y * 0.72;
    pos.setXYZ(i, x * n, flatBottom * n, z * n);
  }
  geo.computeVertexNormals();
  return geo;
}

/** 构造灯塔双对向柔边体积光束 ShaderMaterial（同步注入果冻顶点形变，夜间柔和扫射不脱节） */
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
        // 根部 (vUv.y = 1) 最亮，远端 (vUv.y = 0) 丝滑归零；叠加细微空气尘埃起伏与柔和侧边衰减
        float axial = pow(clamp(vUv.y, 0.0, 1.0), 1.85) * smoothstep(1.0, 0.94, vUv.y);
        float edgeSoft = pow(abs(dot(normalize(vNormalV), normalize(vViewDir))), 1.75);
        float dust = 0.86 + 0.14 * sin(vUv.y * 18.0 + vUv.x * 12.0);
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

/** 注入温和风动顶点摆动（配合全局果冻形变），实现 1 DrawCall 零 CPU 矩阵重算 */
function injectWindAndJelly(jellySpring, material, cacheTag, windAmp, windFreq, heightScale = 1.0) {
  const windUniforms = {
    uWindTime: { value: 0 },
    uWindAmp: { value: windAmp },
    uWindFreq: { value: windFreq },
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
        `,
      );
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          float swayMask = clamp(uv.y * ${heightScale.toFixed(2)}, 0.0, 1.0);
          float phase = position.x * 2.1 + position.z * 1.7;
          #ifdef USE_INSTANCING
            phase += instanceMatrix[3][0] * 1.9 + instanceMatrix[3][2] * 2.3;
          #endif
          float gust = sin(uWindTime * uWindFreq + phase) * 0.68
                     + sin(uWindTime * (uWindFreq * 1.73) - phase * 0.7) * 0.32;
          transformed.x += gust * uWindAmp * swayMask * swayMask;
          transformed.z += gust * uWindAmp * 0.55 * swayMask * swayMask;
        }
        `,
      );
    },
  });
  return windUniforms;
}

export function createIslandProps({ jellySpring, terrain, stage }) {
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

  // =========================================================================
  // 1. 青苔草丘风动细草簇（挂在 crownPropsGroup，随巨蟹托山同升同降）
  // =========================================================================
  const grassBladeGeo = trackGeo(createTaperedBladeGeometry(0.022, 0.135, 0.028));
  grassBladeGeo.rotateX(-Math.PI / 2); // 让长度沿 +Y 竖起，uv.y 从 0(根) 到 1(尖)
  const grassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.94,
      metalness: 0.0,
      side: THREE.DoubleSide,
      envMapIntensity: 0.3,
    }),
  );
  windUniformList.push(injectWindAndJelly(jellySpring, grassMat, 'gp-grass-wind-v1', 0.024, 2.2, 1.0));

  const GRASS_COUNT = 220;
  const grassMesh = new THREE.InstancedMesh(grassBladeGeo, grassMat, GRASS_COUNT);
  grassMesh.castShadow = false;
  grassMesh.receiveShadow = true;
  grassMesh.frustumCulled = false;

  const randGrass = createRng(7801);
  const grassPalette = ['#687d4e', '#7f9462', '#95a570', '#a9b37e', '#596e46'];
  let grassPlaced = 0;
  for (let tries = 0; tries < 700 && grassPlaced < GRASS_COUNT; tries += 1) {
    const ang = randGrass() * Math.PI * 2;
    const rad = Math.pow(randGrass(), 0.62) * 1.24;
    const gx = ISLAND_PEAK_CENTER.x + Math.cos(ang) * rad * 1.05;
    const gz = ISLAND_PEAK_CENTER.z + Math.sin(ang) * rad * 0.96;
    if (Math.abs(gx) > SLICE_HALF - 0.35 || Math.abs(gz) > SLICE_HALF - 0.35) continue;
    // 避开灯塔底座中心
    if (Math.hypot(gx - 2.12, gz + 1.68) < 0.24) continue;
    const gy = evalTotalLandY(gx, gz);
    _dummy.position.set(gx, gy - 0.015, gz);
    _dummy.rotation.set(
      (randGrass() - 0.5) * 0.32,
      randGrass() * Math.PI * 2,
      (randGrass() - 0.5) * 0.32,
    );
    const sc = 0.68 + randGrass() * 0.72;
    _dummy.scale.set(sc * 0.95, sc * (0.85 + randGrass() * 0.45), sc);
    _dummy.updateMatrix();
    grassMesh.setMatrixAt(grassPlaced, _dummy.matrix);
    _color.set(grassPalette[Math.floor(randGrass() * grassPalette.length)]);
    grassMesh.setColorAt(grassPlaced, _color);
    grassPlaced += 1;
  }
  grassMesh.count = grassPlaced;
  grassMesh.instanceMatrix.needsUpdate = true;
  if (grassMesh.instanceColor) grassMesh.instanceColor.needsUpdate = true;
  crownPropsGroup.add(grassMesh);

  // =========================================================================
  // 2. 3 棵羽丝分裂柔美棕榈树（挂在 crownPropsGroup，全部羽丝合批为 1 DrawCall）
  // =========================================================================
  const palmGroup = new THREE.Group();
  palmGroup.name = 'FeatheredPalmsGroup';
  crownPropsGroup.add(palmGroup);

  const barkMat = trackMat(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.84,
      metalness: 0.0,
      envMapIntensity: 0.36,
    }),
  );
  jellySpring.injectMaterial(barkMat, { cacheTag: 'gp-palm-bark-v1' });

  const midribMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#6b7e4c',
      roughness: 0.78,
      metalness: 0.0,
      envMapIntensity: 0.38,
    }),
  );
  windUniformList.push(injectWindAndJelly(jellySpring, midribMat, 'gp-palm-midrib-v1', 0.036, 1.35, 1.0));

  const coconutMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#6d573d',
      roughness: 0.72,
      metalness: 0.0,
      envMapIntensity: 0.42,
    }),
  );
  jellySpring.injectMaterial(coconutMat, { cacheTag: 'gp-palm-coconut-v1' });

  // 全部 3 棵棕榈树约 680 根细长下垂羽丝合批为 1 个 InstancedMesh（1 DrawCall）
  const leafletGeo = trackGeo(createTaperedBladeGeometry(0.017, 0.20, 0.068));
  const leafletMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.70,
      metalness: 0.0,
      side: THREE.DoubleSide,
      envMapIntensity: 0.40,
    }),
  );
  windUniformList.push(injectWindAndJelly(jellySpring, leafletMat, 'gp-palm-leaflet-v1', 0.038, 1.55, 1.0));

  const palmSpecs = [
    { x: 1.02, z: -1.48, h: 1.10, bendX: -0.26, bendZ: 0.18, fronds: 8, frondLen: 0.72, seed: 11 },
    { x: 1.52, z: -0.72, h: 0.92, bendX: -0.18, bendZ: 0.24, fronds: 8, frondLen: 0.64, seed: 23 },
    { x: 0.68, z: -0.88, h: 0.74, bendX: -0.28, bendZ: 0.14, fronds: 7, frondLen: 0.56, seed: 37 },
  ];

  const leafletMatrices = [];
  const leafletColors = [];
  const trunkParts = [];
  const coconutParts = [];
  const midribParts = [];
  const cLeafBase = new THREE.Color('#5f7346');
  const cLeafMid = new THREE.Color('#8fa064');
  const cLeafTip = new THREE.Color('#c9d18a');
  const cBarkLight = new THREE.Color('#8c745a');
  const cBarkDark = new THREE.Color('#644f3b');
  const coconutSrcGeo = new THREE.SphereGeometry(0.036, 8, 7);

  for (let pIdx = 0; pIdx < palmSpecs.length; pIdx += 1) {
    const sp = palmSpecs[pIdx];
    const rand = createRng(sp.seed * 97);
    const baseY = evalTotalLandY(sp.x, sp.z) - 0.035;

    // 树干 Catmull 弯曲曲线 + 9 节带环纹的渐细树干网格（按材质合批为单一网格）
    const trunkPts = [];
    const segs = 9;
    for (let s = 0; s <= segs; s += 1) {
      const f = s / segs;
      const arch = Math.sin(f * Math.PI * 0.65);
      trunkPts.push(
        new THREE.Vector3(
          sp.x + sp.bendX * arch * (0.45 + 0.55 * f),
          baseY + sp.h * f,
          sp.z + sp.bendZ * arch * (0.45 + 0.55 * f),
        ),
      );
    }
    const trunkCurve = new THREE.CatmullRomCurve3(trunkPts);
    const trunkGeo = new THREE.TubeGeometry(trunkCurve, 18, 0.042, 8, false);
    const tPos = trunkGeo.attributes.position;
    const tUv = trunkGeo.attributes.uv;
    const tCols = new Float32Array(tPos.count * 3);
    for (let i = 0; i < tPos.count; i += 1) {
      const u = tUv.getX(i);
      const center = trunkCurve.getPointAt(clamp(u, 0, 1));
      const taper = lerp(1.06, 0.60, u);
      const ringGroove = 1.0 + Math.sin(u * sp.h * 92.0) * 0.075;
      const dx = tPos.getX(i) - center.x;
      const dy = tPos.getY(i) - center.y;
      const dz = tPos.getZ(i) - center.z;
      tPos.setXYZ(
        i,
        center.x + dx * taper * ringGroove,
        center.y + dy * taper * ringGroove,
        center.z + dz * taper * ringGroove,
      );
      const stripe = 0.5 + 0.5 * Math.sin(u * sp.h * 92.0);
      _color.copy(cBarkDark).lerp(cBarkLight, stripe * 0.72 + u * 0.18);
      tCols[i * 3] = _color.r;
      tCols[i * 3 + 1] = _color.g;
      tCols[i * 3 + 2] = _color.b;
    }
    trunkGeo.setAttribute('color', new THREE.BufferAttribute(tCols, 3));
    trunkGeo.computeVertexNormals();
    trunkParts.push({ geometry: trunkGeo });

    const crownPos = trunkCurve.getPointAt(1.0);

    // 树冠下方 3 颗克制莫兰迪椰子（9 颗合批为 1 DrawCall）
    for (let c = 0; c < 3; c += 1) {
      const ca = (c / 3) * Math.PI * 2 + pIdx * 0.9;
      _dummy.position.set(
        crownPos.x + Math.cos(ca) * 0.042,
        crownPos.y - 0.032,
        crownPos.z + Math.sin(ca) * 0.042,
      );
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(0.95, 1.12, 0.95);
      _dummy.updateMatrix();
      coconutParts.push({ geometry: coconutSrcGeo, matrix: _dummy.matrix.clone() });
    }

    // 7–8 条柔美拱形主叶脉（23 条合批为 1 网格，保留 uv.y 驱动风动）+ 每侧 14 根细长下垂羽丝
    for (let fIdx = 0; fIdx < sp.fronds; fIdx += 1) {
      const az = (fIdx / sp.fronds) * Math.PI * 2 + (rand() - 0.5) * 0.32 + pIdx * 0.45;
      const len = sp.frondLen * (0.88 + rand() * 0.24);
      const dirX = Math.cos(az);
      const dirZ = Math.sin(az);
      const archRise = 0.15 + rand() * 0.08;
      const tipDrop = -0.24 - rand() * 0.10;

      const fPts = [
        crownPos.clone(),
        new THREE.Vector3(
          crownPos.x + dirX * len * 0.33,
          crownPos.y + archRise,
          crownPos.z + dirZ * len * 0.33,
        ),
        new THREE.Vector3(
          crownPos.x + dirX * len * 0.70,
          crownPos.y + archRise * 0.45,
          crownPos.z + dirZ * len * 0.70,
        ),
        new THREE.Vector3(
          crownPos.x + dirX * len,
          crownPos.y + tipDrop,
          crownPos.z + dirZ * len,
        ),
      ];
      const frondCurve = new THREE.CatmullRomCurve3(fPts);
      const midGeo = new THREE.TubeGeometry(frondCurve, 10, 0.0085, 5, false);
      const mUv = midGeo.attributes.uv;
      for (let i = 0; i < mUv.count; i += 1) {
        mUv.setY(i, mUv.getX(i));
      }
      midribParts.push({ geometry: midGeo });

      const pairs = 14;
      for (let k = 1; k <= pairs; k += 1) {
        const u = 0.10 + (k / (pairs + 0.6)) * 0.86;
        const pt = frondCurve.getPointAt(u);
        const tangent = frondCurve.getTangentAt(u).normalize();
        const sideVec = _vA.crossVectors(tangent, _up).normalize();
        if (sideVec.lengthSq() < 0.01) sideVec.set(-dirZ, 0, dirX);

        const spindle = Math.sin(Math.pow(u, 0.78) * Math.PI);
        const leafLenScale = (0.48 + spindle * 0.82) * (len / 0.68);

        for (let side = -1; side <= 1; side += 2) {
          _vB
            .copy(tangent)
            .multiplyScalar(0.52)
            .addScaledVector(sideVec, side * 0.85)
            .addScaledVector(_up, -0.34 - u * 0.22)
            .normalize();

          _dummy.position.copy(pt);
          _vC.copy(pt).add(_vB);
          _dummy.lookAt(_vC);
          _dummy.scale.set(
            0.85 + spindle * 0.35,
            1.0,
            leafLenScale * (0.9 + rand() * 0.2),
          );
          _dummy.updateMatrix();
          leafletMatrices.push(_dummy.matrix.clone());

          if (u < 0.55) {
            _color.copy(cLeafBase).lerp(cLeafMid, u / 0.55);
          } else {
            _color.copy(cLeafMid).lerp(cLeafTip, (u - 0.55) / 0.45);
          }
          _color.offsetHSL((rand() - 0.5) * 0.015, 0, (rand() - 0.5) * 0.03);
          leafletColors.push(_color.clone());
        }
      }
    }
  }

  const mergedTrunkGeo = trackGeo(mergeColorGeometries(trunkParts));
  for (let i = 0; i < trunkParts.length; i += 1) trunkParts[i].geometry.dispose();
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
  for (let i = 0; i < midribParts.length; i += 1) midribParts[i].geometry.dispose();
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
  // 3. 细栏杆双光束红白灯塔（挂在 crownPropsGroup，与棕榈保持 >= 0.72 呼吸间距）
  // =========================================================================
  const lhX = 2.10;
  const lhZ = -1.66;
  const lhBaseY = evalTotalLandY(lhX, lhZ) - 0.03;
  const lighthouseGroup = new THREE.Group();
  lighthouseGroup.name = 'LighthouseGroup';
  lighthouseGroup.position.set(lhX, lhBaseY, lhZ);
  crownPropsGroup.add(lighthouseGroup);

  const lhRedMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#b8493a',
      roughness: 0.56,
      metalness: 0.0,
      envMapIntensity: 0.55,
    }),
  );
  const lhWhiteMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#efe9dc',
      roughness: 0.54,
      metalness: 0.0,
      envMapIntensity: 0.55,
    }),
  );
  const lhMetalMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#34393f',
      roughness: 0.44,
      metalness: 0.62,
      envMapIntensity: 0.75,
    }),
  );
  const lhStoneMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#8e887e',
      roughness: 0.85,
      metalness: 0.0,
      envMapIntensity: 0.35,
    }),
  );
  const lhGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#fff4d8',
      emissive: new THREE.Color('#ffd38c'),
      emissiveIntensity: 0.15,
      roughness: 0.25,
      metalness: 0.0,
    }),
  );
  const lhGlassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#eef6fa',
      roughness: 0.18,
      metalness: 0.05,
      transparent: true,
      opacity: 0.52,
      envMapIntensity: 0.9,
    }),
  );
  [lhRedMat, lhWhiteMat, lhMetalMat, lhStoneMat, lhGlowMat, lhGlassMat].forEach((m, i) => {
    jellySpring.injectMaterial(m, { cacheTag: `gp-lh-mat-${i}` });
  });

  // 石砌圆底座
  const lhPlinth = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.155, 0.185, 0.09, 18)), lhStoneMat);
  lhPlinth.position.y = 0.045;
  lhPlinth.castShadow = true;
  lhPlinth.receiveShadow = true;
  lhPlinth.customDepthMaterial = jellySpring.sharedDepthMaterial;
  lighthouseGroup.add(lhPlinth);

  // 按材质合批灯塔静态部件（5 段红白塔身 + 圆顶 + 2 亮窗 + 环廊 + 16 立柱 + 扶手 + 6 竖棂 + 避雷针 → 仅 5 个静态网格）
  const segH = 0.165;
  let curY = 0.09;
  const lhRedParts = [];
  const lhWhiteParts = [];
  const lhMetalParts = [];
  const lhGlowParts = [];

  for (let s = 0; s < 5; s += 1) {
    const rBot = lerp(0.140, 0.092, s / 5);
    const rTop = lerp(0.140, 0.092, (s + 1) / 5);
    const g = new THREE.CylinderGeometry(rTop, rBot, segH - 0.004, 18);
    const mat4 = new THREE.Matrix4().makeTranslation(0, curY + segH * 0.5, 0);
    (s % 2 === 0 ? lhRedParts : lhWhiteParts).push({ geometry: g, matrix: mat4 });
    curY += segH;
  }

  const winSrc = new THREE.BoxGeometry(0.028, 0.044, 0.016);
  const winAngles = [Math.PI * 0.72, Math.PI * 0.25];
  const winHeights = [0.34, 0.64];
  for (let w = 0; w < 2; w += 1) {
    const rAtH = lerp(0.14, 0.092, (winHeights[w] - 0.09) / (segH * 5));
    _dummy.position.set(
      Math.cos(winAngles[w]) * (rAtH + 0.004),
      winHeights[w],
      Math.sin(winAngles[w]) * (rAtH + 0.004),
    );
    _dummy.rotation.set(0, -winAngles[w] + Math.PI / 2, 0);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();
    lhGlowParts.push({ geometry: winSrc, matrix: _dummy.matrix.clone() });
  }

  const deckY = curY + 0.014;
  const deckSrc = new THREE.CylinderGeometry(0.132, 0.118, 0.028, 20);
  lhMetalParts.push({ geometry: deckSrc, matrix: new THREE.Matrix4().makeTranslation(0, deckY, 0) });

  const postSrc = new THREE.CylinderGeometry(0.0042, 0.0042, 0.068, 5);
  for (let i = 0; i < 16; i += 1) {
    const a = (i / 16) * Math.PI * 2;
    lhMetalParts.push({
      geometry: postSrc,
      matrix: new THREE.Matrix4().makeTranslation(Math.cos(a) * 0.124, deckY + 0.048, Math.sin(a) * 0.124),
    });
  }

  const railSrc = new THREE.TorusGeometry(0.124, 0.0042, 6, 28);
  railSrc.rotateX(Math.PI / 2);
  lhMetalParts.push({ geometry: railSrc, matrix: new THREE.Matrix4().makeTranslation(0, deckY + 0.080, 0) });
  lhMetalParts.push({ geometry: railSrc, matrix: new THREE.Matrix4().makeTranslation(0, deckY + 0.048, 0) });

  const lanternCenterY = deckY + 0.072;
  const mullionSrc = new THREE.CylinderGeometry(0.0038, 0.0038, 0.108, 5);
  for (let m = 0; m < 6; m += 1) {
    const a = (m / 6) * Math.PI * 2;
    lhMetalParts.push({
      geometry: mullionSrc,
      matrix: new THREE.Matrix4().makeTranslation(Math.cos(a) * 0.073, lanternCenterY, Math.sin(a) * 0.073),
    });
  }

  const cupolaSrc = new THREE.SphereGeometry(0.080, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56);
  lhRedParts.push({ geometry: cupolaSrc, matrix: new THREE.Matrix4().makeTranslation(0, lanternCenterY + 0.048, 0) });
  const spireSrc = new THREE.CylinderGeometry(0.002, 0.006, 0.095, 6);
  lhMetalParts.push({ geometry: spireSrc, matrix: new THREE.Matrix4().makeTranslation(0, lanternCenterY + 0.145, 0) });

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

  const lanternGlass = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.072, 0.072, 0.105, 16)), lhGlassMat);
  lanternGlass.position.y = lanternCenterY;
  const beaconCore = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.036, 10, 8)), lhGlowMat);
  beaconCore.position.y = lanternCenterY;

  lighthouseGroup.add(lhRedMesh, lhWhiteMesh, lhMetalMesh, lhWinMesh, lanternGlass, beaconCore);

  // =========================================================================
  // 3b. 夜间岛丘暖黄绿萤火虫（20 实例 InstancedMesh，1 DrawCall，日间隐身夜间轻盈脉动）
  // =========================================================================
  const FIREFLY_COUNT = 20;
  const fireflyGeo = trackGeo(new THREE.SphereGeometry(0.017, 6, 5));
  const fireflyMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.45, 1.55, 0.72),
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    }),
  );
  jellySpring.injectMaterial(fireflyMat, { cacheTag: 'gp-firefly-v1' });
  const fireflyMesh = new THREE.InstancedMesh(fireflyGeo, fireflyMat, FIREFLY_COUNT);
  fireflyMesh.frustumCulled = false;
  fireflyMesh.renderOrder = 5;
  const randFf = createRng(7831);
  const fireflies = Array.from({ length: FIREFLY_COUNT }, (_, i) => {
    const ang = (i / FIREFLY_COUNT) * Math.PI * 2 + randFf() * 0.5;
    const rad = 0.25 + randFf() * 1.15;
    const bx = ISLAND_PEAK_CENTER.x + Math.cos(ang) * rad;
    const bz = ISLAND_PEAK_CENTER.z + Math.sin(ang) * rad;
    const by = evalTotalLandY(bx, bz) + 0.16 + randFf() * 0.85;
    return {
      bx,
      by,
      bz,
      phase: randFf() * Math.PI * 2,
      speed: 0.55 + randFf() * 0.65,
      pulseFreq: 1.6 + randFf() * 1.8,
      driftR: 0.08 + randFf() * 0.14,
    };
  });
  _m4.makeScale(0, 0, 0);
  for (let i = 0; i < FIREFLY_COUNT; i += 1) fireflyMesh.setMatrixAt(i, _m4);
  fireflyMesh.instanceMatrix.needsUpdate = true;
  crownPropsGroup.add(fireflyMesh);

  // 双对向旋转柔边体积长光束（长 3.15，半角 5.5°，克制不越入右侧 HUD 安全区）
  const beamPivot = new THREE.Group();
  beamPivot.position.y = lanternCenterY;
  lighthouseGroup.add(beamPivot);

  const beamMat = trackMat(createLighthouseBeamMaterial(jellySpring));
  const beamLen = 3.15;
  const beamRadius = Math.tan((5.5 * Math.PI) / 180) * beamLen;
  const beamConeGeo = trackGeo(new THREE.CylinderGeometry(0.032, beamRadius, beamLen, 20, 1, true));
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
  // 4. 海岸与潮池低饱和圆润礁石 + 水下轻摆海草（挂在 baseGroup）
  // =========================================================================
  const rockGeo = trackGeo(createRoundedRockGeometry());
  const rockMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.76,
      metalness: 0.0,
      envMapIntensity: 0.42,
    }),
  );
  jellySpring.injectMaterial(rockMat, { cacheTag: 'gp-coastal-rock-v1' });

  const rockPalette = ['#9c9487', '#8a9192', '#736f68', '#a89f90', '#6d7477'];
  const rockConfigs = [];
  const randRock = createRng(7809);

  // 环绕两处天然潮池摆放低矮礁石缘
  for (let p = 0; p < TIDEPOOLS.length; p += 1) {
    const pool = TIDEPOOLS[p];
    const ringN = p === 0 ? 11 : 9;
    for (let i = 0; i < ringN; i += 1) {
      const a = (i / ringN) * Math.PI * 2 + (randRock() - 0.5) * 0.35;
      const r = pool.radius * (0.86 + randRock() * 0.24);
      const rx = pool.x + Math.cos(a) * r;
      const rz = pool.z + Math.sin(a) * r;
      if (Math.abs(rx) > SLICE_HALF - 0.28 || Math.abs(rz) > SLICE_HALF - 0.28) continue;
      rockConfigs.push({
        x: rx,
        z: rz,
        sx: 0.075 + randRock() * 0.085,
        sy: 0.045 + randRock() * 0.05,
        sz: 0.065 + randRock() * 0.08,
        ry: randRock() * Math.PI * 2,
      });
    }
  }
  // 岸线礁石群与浅海鹅卵石
  const shoreRockAnchors = [
    [0.25, -1.85, 0.19],
    [-0.12, -2.28, 0.15],
    [0.08, -1.52, 0.11],
    [2.38, -0.18, 0.16],
    [2.65, 0.22, 0.12],
    [1.15, 2.35, 0.14],
    [-0.38, 2.48, 0.16],
    [-0.58, 2.22, 0.11],
    [-1.45, -0.65, 0.13],
    [-1.25, -0.92, 0.09],
    [-2.18, 0.32, 0.14],
    [-0.65, -0.35, 0.10],
    [0.88, -0.05, 0.11],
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
  for (let i = 0; i < rockConfigs.length; i += 1) {
    const r = rockConfigs[i];
    const ry = evalBaseTerrainY(r.x, r.z);
    _dummy.position.set(r.x, ry + r.sy * 0.24, r.z);
    _dummy.rotation.set((randRock() - 0.5) * 0.18, r.ry, (randRock() - 0.5) * 0.18);
    _dummy.scale.set(r.sx, r.sy, r.sz);
    _dummy.updateMatrix();
    rocksMesh.setMatrixAt(i, _dummy.matrix);
    _color.set(rockPalette[i % rockPalette.length]);
    rocksMesh.setColorAt(i, _color);
  }
  rocksMesh.instanceMatrix.needsUpdate = true;
  if (rocksMesh.instanceColor) rocksMesh.instanceColor.needsUpdate = true;
  rocksMesh.castShadow = true;
  rocksMesh.receiveShadow = true;
  rocksMesh.customDepthMaterial = jellySpring.sharedDepthMaterial;
  baseGroup.add(rocksMesh);

  // 水下浅/中深区轻柔摇曳海草丝带（InstancedMesh，1 DrawCall）
  const kelpGeo = trackGeo(createTaperedBladeGeometry(0.026, 0.26, 0.03));
  kelpGeo.rotateX(-Math.PI / 2);
  const kelpMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.72,
      metalness: 0.0,
      side: THREE.DoubleSide,
      envMapIntensity: 0.35,
    }),
  );
  windUniformList.push(injectWindAndJelly(jellySpring, kelpMat, 'gp-kelp-sway-v1', 0.045, 1.45, 1.0));

  const KELP_COUNT = 95;
  const kelpMesh = new THREE.InstancedMesh(kelpGeo, kelpMat, KELP_COUNT);
  const kelpClusters = [
    [-1.48, -0.58],
    [-2.12, 0.45],
    [-0.78, 1.95],
    [-2.42, 2.15],
    [-1.12, -1.65],
    [-0.45, 0.28],
  ];

  function layoutRocksAndKelp(seed) {
    const rRock = createRng(seed + 13);
    for (let i = 0; i < rockConfigs.length; i += 1) {
      const r = rockConfigs[i];
      const ry = evalBaseTerrainY(r.x, r.z);
      const jitter = 0.86 + rRock() * 0.28;
      _dummy.position.set(r.x, ry + r.sy * 0.24 * jitter, r.z);
      _dummy.rotation.set((rRock() - 0.5) * 0.22, rRock() * Math.PI * 2, (rRock() - 0.5) * 0.22);
      _dummy.scale.set(r.sx * jitter, r.sy * jitter, r.sz * jitter);
      _dummy.updateMatrix();
      rocksMesh.setMatrixAt(i, _dummy.matrix);
      _color.set(rockPalette[Math.floor(rRock() * rockPalette.length)]);
      rocksMesh.setColorAt(i, _color);
    }
    rocksMesh.instanceMatrix.needsUpdate = true;
    if (rocksMesh.instanceColor) rocksMesh.instanceColor.needsUpdate = true;

    const rKelp = createRng(seed + 29);
    let kelpPlaced = 0;
    for (let c = 0; c < kelpClusters.length; c += 1) {
      const [cx, cz] = kelpClusters[c];
      for (let k = 0; k < 16 && kelpPlaced < KELP_COUNT; k += 1) {
        const kx = cx + (rKelp() - 0.5) * 0.56;
        const kz = cz + (rKelp() - 0.5) * 0.56;
        if (Math.abs(kx) > SLICE_HALF - 0.35 || Math.abs(kz) > SLICE_HALF - 0.35) continue;
        const ky = evalBaseTerrainY(kx, kz);
        if (ky > 1.88) continue;
        _dummy.position.set(kx, ky - 0.015, kz);
        _dummy.rotation.set(0, rKelp() * Math.PI * 2, 0);
        const sc = 0.65 + rKelp() * 0.75;
        _dummy.scale.set(sc, sc * (0.75 + rKelp() * 0.45), sc);
        _dummy.updateMatrix();
        kelpMesh.setMatrixAt(kelpPlaced, _dummy.matrix);
        _color.set(k % 2 === 0 ? '#4e7969' : '#658f79');
        kelpMesh.setColorAt(kelpPlaced, _color);
        kelpPlaced += 1;
      }
    }
    kelpMesh.count = kelpPlaced;
    kelpMesh.instanceMatrix.needsUpdate = true;
    if (kelpMesh.instanceColor) kelpMesh.instanceColor.needsUpdate = true;
  }

  layoutRocksAndKelp(7817);
  kelpMesh.receiveShadow = true;
  kelpMesh.frustumCulled = false;
  baseGroup.add(kelpMesh);

  // =========================================================================
  // 5. 可解体旧木栈桥（14 块旧木板 + 6 桩与 X 斜撑 + 2 木箱 + 2 木桶 + 缆绳 + 夜灯柱）
  //    每件独立矩阵追踪，供巨型岛蟹苏醒时整座散架漂浮与贝塞尔平滑复原
  // =========================================================================
  const pierGroup = new THREE.Group();
  pierGroup.name = 'DestructiblePierGroup';
  baseGroup.add(pierGroup);

  const woodMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#8a7158',
      roughness: 0.78,
      metalness: 0.0,
      envMapIntensity: 0.4,
    }),
  );
  const wetWoodMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#5a4a3c',
      roughness: 0.52,
      metalness: 0.0,
      envMapIntensity: 0.55,
    }),
  );
  const crateMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#9d8263',
      roughness: 0.80,
      metalness: 0.0,
      envMapIntensity: 0.38,
    }),
  );
  const ropeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#b8a27c',
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.25,
    }),
  );
  const pierLampGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#fff2d2',
      emissive: new THREE.Color('#ffbe74'),
      emissiveIntensity: 0.12,
      roughness: 0.25,
    }),
  );
  [woodMat, wetWoodMat, crateMat, ropeMat, pierLampGlowMat].forEach((m, i) => {
    jellySpring.injectMaterial(m, { cacheTag: `gp-pier-mat-${i}` });
  });

  // 栈桥轴线：从沙滩 (0.64, 0.16) 斜向伸入清澈礁湖 (-0.90, 0.98)，总长 1.74，桥面紧贴水面 0.14
  const pierStart = new THREE.Vector3(0.64, 2.24, 0.16);
  const pierDir = new THREE.Vector3(-0.885, 0, 0.466).normalize();
  const pierYaw = Math.atan2(pierDir.x, pierDir.z);
  const pierSide = new THREE.Vector3(-pierDir.z, 0, pierDir.x);
  const pierLen = 1.74;
  const pierWidth = 0.32;
  const randPier = createRng(7829);

  // 所有可解体刚体部件记录表（每件含 restPos/restQuat 与实时解体物理状态）
  const pierPieces = [];
  function registerPierPiece(mesh, mass = 1.0, floatOffset = 0.015) {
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
      restPos: mesh.position.clone(),
      restQuat: mesh.quaternion.clone(),
      startPos: mesh.position.clone(),
      ctrlPos: mesh.position.clone(),
      startQuat: mesh.quaternion.clone(),
      vel: new THREE.Vector3(),
      angVel: new THREE.Vector3(),
      buoyPhase: randPier() * Math.PI * 2,
    };
    pierPieces.push(rec);
    return rec;
  }

  // 14 块带轻微高差与歪斜的旧木板
  const plankGeo = trackGeo(new THREE.BoxGeometry(pierWidth, 0.022, 0.108));
  for (let i = 0; i < 14; i += 1) {
    const dist = 0.06 + i * 0.122;
    const m = new THREE.Mesh(plankGeo, i % 4 === 0 ? crateMat : woodMat);
    m.position
      .copy(pierStart)
      .addScaledVector(pierDir, dist)
      .addScaledVector(_up, (randPier() - 0.5) * 0.008);
    m.rotation.set(
      (randPier() - 0.5) * 0.03,
      pierYaw + (randPier() - 0.5) * 0.052,
      (randPier() - 0.5) * 0.026,
    );
    registerPierPiece(m, 0.85, 0.012);
  }

  // 两根纵向承重梁
  const beamGeo = trackGeo(new THREE.BoxGeometry(0.032, 0.034, pierLen));
  for (let s = -1; s <= 1; s += 2) {
    const b = new THREE.Mesh(beamGeo, wetWoodMat);
    b.position
      .copy(pierStart)
      .addScaledVector(pierDir, pierLen * 0.5)
      .addScaledVector(pierSide, s * 0.115)
      .addScaledVector(_up, -0.026);
    b.rotation.y = pierYaw;
    registerPierPiece(b, 1.4, 0.008);
  }

  // 6 根带水线暗湿下半截的支撑木桩 + 桩间 X 形斜撑
  const postUpperGeo = trackGeo(new THREE.CylinderGeometry(0.022, 0.024, 0.36, 8));
  const postWetGeo = trackGeo(new THREE.CylinderGeometry(0.0245, 0.026, 0.62, 8));
  const braceGeo = trackGeo(new THREE.BoxGeometry(0.016, 0.016, 0.34));
  const pilingDists = [0.28, 0.96, 1.62];

  for (let p = 0; p < pilingDists.length; p += 1) {
    const d = pilingDists[p];
    for (let s = -1; s <= 1; s += 2) {
      const px = pierStart.x + pierDir.x * d + pierSide.x * s * 0.135;
      const pz = pierStart.z + pierDir.z * d + pierSide.z * s * 0.135;
      const pileGroup = new THREE.Group();
      pileGroup.position.set(px, 2.13, pz);
      const upper = new THREE.Mesh(postUpperGeo, woodMat);
      upper.position.y = 0.08;
      upper.castShadow = true;
      upper.customDepthMaterial = jellySpring.sharedDepthMaterial;
      const lower = new THREE.Mesh(postWetGeo, wetWoodMat);
      lower.position.y = -0.40;
      lower.castShadow = true;
      lower.customDepthMaterial = jellySpring.sharedDepthMaterial;
      pileGroup.add(upper, lower);
      registerPierPiece(pileGroup, 1.5, -0.02);
    }
    // 同排左右木桩间的 X 形木斜撑
    const cx = pierStart.x + pierDir.x * d;
    const cz = pierStart.z + pierDir.z * d;
    for (let xDir = -1; xDir <= 1; xDir += 2) {
      const brace = new THREE.Mesh(braceGeo, wetWoodMat);
      brace.position.set(cx, 2.06, cz);
      brace.rotation.order = 'YXZ';
      brace.rotation.y = pierYaw + Math.PI / 2;
      brace.rotation.x = xDir * 0.56;
      registerPierPiece(brace, 1.1, 0.0);
    }
  }

  // 2 个木箱 + 2 个带铁箍木桶 + 1 盘缆绳
  const crateGeo = trackGeo(new THREE.BoxGeometry(0.082, 0.082, 0.082));
  const cratePositions = [
    { d: 0.42, s: -0.075, rot: 0.28 },
    { d: 0.53, s: -0.055, rot: -0.18, scale: 0.84 },
  ];
  for (let i = 0; i < cratePositions.length; i += 1) {
    const cp = cratePositions[i];
    const cMesh = new THREE.Mesh(crateGeo, crateMat);
    const sc = cp.scale || 1;
    cMesh.scale.setScalar(sc);
    cMesh.position
      .copy(pierStart)
      .addScaledVector(pierDir, cp.d)
      .addScaledVector(pierSide, cp.s)
      .addScaledVector(_up, 0.012 + 0.041 * sc);
    cMesh.rotation.y = pierYaw + cp.rot;
    registerPierPiece(cMesh, 0.7, 0.022);
  }

  const barrelBodyGeo = trackGeo(new THREE.CylinderGeometry(0.036, 0.032, 0.092, 10));
  const barrelBandGeo = trackGeo(new THREE.TorusGeometry(0.036, 0.0032, 5, 14));
  barrelBandGeo.rotateX(Math.PI / 2);
  const barrelConfigs = [
    { d: 1.18, s: 0.085 },
    { d: 1.27, s: 0.052, scale: 0.88 },
  ];
  for (let i = 0; i < barrelConfigs.length; i += 1) {
    const bc = barrelConfigs[i];
    const sc = bc.scale || 1;
    const bGrp = new THREE.Group();
    const body = new THREE.Mesh(barrelBodyGeo, woodMat);
    body.castShadow = true;
    body.customDepthMaterial = jellySpring.sharedDepthMaterial;
    const bandA = new THREE.Mesh(barrelBandGeo, lhMetalMat);
    bandA.position.y = 0.024;
    const bandB = new THREE.Mesh(barrelBandGeo, lhMetalMat);
    bandB.position.y = -0.024;
    bGrp.add(body, bandA, bandB);
    bGrp.scale.setScalar(sc);
    bGrp.position
      .copy(pierStart)
      .addScaledVector(pierDir, bc.d)
      .addScaledVector(pierSide, bc.s)
      .addScaledVector(_up, 0.012 + 0.046 * sc);
    registerPierPiece(bGrp, 0.72, 0.025);
  }

  const ropeGrp = new THREE.Group();
  const ropeRingGeo = trackGeo(new THREE.TorusGeometry(0.034, 0.009, 7, 16));
  ropeRingGeo.rotateX(Math.PI / 2);
  for (let r = 0; r < 2; r += 1) {
    const rr = new THREE.Mesh(ropeRingGeo, ropeMat);
    rr.position.y = r * 0.014;
    rr.scale.setScalar(1 - r * 0.14);
    ropeGrp.add(rr);
  }
  ropeGrp.position
    .copy(pierStart)
    .addScaledVector(pierDir, 1.46)
    .addScaledVector(pierSide, -0.07)
    .addScaledVector(_up, 0.018);
  registerPierPiece(ropeGrp, 0.55, 0.01);

  // 桥头夜灯柱 + 暖光小吊灯（实时同步 stage.lights.pierLampLight）
  const lampPostGrp = new THREE.Group();
  const lpStick = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.012, 0.016, 0.28, 7)), wetWoodMat);
  lpStick.position.y = 0.14;
  lpStick.castShadow = true;
  lpStick.customDepthMaterial = jellySpring.sharedDepthMaterial;
  const lpArm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.014, 0.014, 0.08)), lhMetalMat);
  lpArm.position.set(0, 0.268, 0.032);
  const lpHood = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.028, 0.022, 8)), lhMetalMat);
  lpHood.position.set(0, 0.252, 0.062);
  const lpBulb = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.018, 8, 6)), pierLampGlowMat);
  lpBulb.position.set(0, 0.232, 0.062);
  lampPostGrp.add(lpStick, lpArm, lpHood, lpBulb);
  lampPostGrp.position
    .copy(pierStart)
    .addScaledVector(pierDir, 1.63)
    .addScaledVector(pierSide, 0.11)
    .addScaledVector(_up, 0.012);
  lampPostGrp.rotation.y = pierYaw - 0.65;
  registerPierPiece(lampPostGrp, 0.9, 0.025);

  let pierMode = 'intact'; // 'intact' | 'shattered' | 'reassembling'
  let reassembleT = 0;

  function shatterPier(originX = ISLAND_PEAK_CENTER.x, originZ = ISLAND_PEAK_CENTER.z, water) {
    if (pierMode === 'shattered') return;
    pierMode = 'shattered';
    for (let i = 0; i < pierPieces.length; i += 1) {
      const p = pierPieces[i];
      const dx = p.mesh.position.x - originX;
      const dz = p.mesh.position.z - originZ;
      const len = Math.max(Math.hypot(dx, dz), 0.1);
      const push = (0.85 + (i % 5) * 0.22) / p.mass;
      p.vel.set(
        (dx / len) * push + (Math.random() - 0.5) * 0.45,
        0.95 + Math.random() * 0.85,
        (dz / len) * push + (Math.random() - 0.5) * 0.45,
      );
      p.angVel.set(
        (Math.random() - 0.5) * 4.5,
        (Math.random() - 0.5) * 3.8,
        (Math.random() - 0.5) * 4.5,
      );
    }
    water?.disturb?.(-0.35, 0.65, 0.11, 10, true);
  }

  function startReassemblePier() {
    if (pierMode === 'intact') return;
    pierMode = 'reassembling';
    reassembleT = 0;
    for (let i = 0; i < pierPieces.length; i += 1) {
      const p = pierPieces[i];
      p.startPos.copy(p.mesh.position);
      p.startQuat.copy(p.mesh.quaternion);
      p.ctrlPos
        .copy(p.startPos)
        .lerp(p.restPos, 0.5)
        .addScaledVector(_up, 0.35 + (i % 4) * 0.08);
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
    }
  }

  function updatePier(dt, water, elapsedSec) {
    if (pierMode === 'shattered') {
      const bound = SLICE_HALF - 0.26;
      for (let i = 0; i < pierPieces.length; i += 1) {
        const p = pierPieces[i];
        const pos = p.mesh.position;
        const waterY = water ? water.sampleWaterSurfaceY(pos.x, pos.z) : 2.11;
        const floorY = evalBaseTerrainY(pos.x, pos.z) + 0.02;
        const targetFloatY = Math.max(waterY + p.floatOffset, floorY);

        if (pos.y > targetFloatY + 0.02) {
          p.vel.y -= 7.2 * dt;
        } else {
          // 浮力托举 + 水面阻尼与温和起伏
          const sub = targetFloatY - pos.y;
          p.vel.y += sub * 14.0 * dt;
          p.vel.y *= Math.exp(-dt * 4.5);
          p.vel.x *= Math.exp(-dt * 1.9);
          p.vel.z *= Math.exp(-dt * 1.9);
          p.angVel.multiplyScalar(Math.exp(-dt * 3.0));
          pos.y += Math.sin(elapsedSec * 2.1 + p.buoyPhase) * 0.0025;
        }

        pos.addScaledVector(p.vel, dt);
        // 与深水海盗船保持球形排斥距离，杜绝漂浮木板穿插船体
        if (boatRoot.visible) {
          const bdx = pos.x - boatState.worldPos.x;
          const bdz = pos.z - boatState.worldPos.z;
          const bDist = Math.hypot(bdx, bdz);
          const minBoatR = 0.62;
          if (bDist < minBoatR && bDist > 1e-4) {
            const nx = bdx / bDist;
            const nz = bdz / bDist;
            pos.x = boatState.worldPos.x + nx * minBoatR;
            pos.z = boatState.worldPos.z + nz * minBoatR;
            p.vel.x += nx * 0.42;
            p.vel.z += nz * 0.42;
          }
        }
        // 柔性边界留在切片水域内，不漂丢出框外
        if (pos.x < -bound) { pos.x = -bound; p.vel.x = Math.abs(p.vel.x) * 0.4; }
        if (pos.x > bound) { pos.x = bound; p.vel.x = -Math.abs(p.vel.x) * 0.4; }
        if (pos.z < -bound) { pos.z = -bound; p.vel.z = Math.abs(p.vel.z) * 0.4; }
        if (pos.z > bound) { pos.z = bound; p.vel.z = -Math.abs(p.vel.z) * 0.4; }

        p.mesh.rotation.x += p.angVel.x * dt;
        p.mesh.rotation.y += p.angVel.y * dt;
        p.mesh.rotation.z += p.angVel.z * dt;
      }
    } else if (pierMode === 'reassembling') {
      reassembleT = Math.min(1, reassembleT + dt / 2.4);
      // 柔和 ease-in-out 三次缓动沿二次贝塞尔曲线优雅归位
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
      if (reassembleT >= 1) {
        resetPier();
      }
    }
  }

  // =========================================================================
  // 6. 4 只高空盘旋两段铰接拍翅白海鸥（不挂果冻形变，自由翱翔于岛屿上方）
  // =========================================================================
  const gullsGroup = new THREE.Group();
  gullsGroup.name = 'SeagullsGroup';
  baseGroup.add(gullsGroup);

  const gullBodyMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#f5f2ea', roughness: 0.65, envMapIntensity: 0.45 }),
  );
  const gullTipMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#4d565e', roughness: 0.72, envMapIntensity: 0.35 }),
  );
  const gullBeakMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#d89352', roughness: 0.55 }),
  );

  const gBodyGeo = trackGeo(new THREE.CapsuleGeometry(0.017, 0.076, 4, 8));
  gBodyGeo.rotateX(Math.PI / 2);
  const gBeakGeo = trackGeo(new THREE.ConeGeometry(0.008, 0.032, 6));
  gBeakGeo.rotateX(Math.PI / 2);
  const gInnerWingGeo = trackGeo(new THREE.BoxGeometry(0.085, 0.006, 0.044));
  const gOuterWingGeo = trackGeo(new THREE.BoxGeometry(0.095, 0.005, 0.032));

  const gulls = [];
  for (let i = 0; i < 4; i += 1) {
    const root = new THREE.Group();
    const body = new THREE.Mesh(gBodyGeo, gullBodyMat);
    const beak = new THREE.Mesh(gBeakGeo, gullBeakMat);
    beak.position.set(0, -0.003, 0.062);
    root.add(body, beak);

    // 左右两段铰接翼（内段 + 外段滞后 0.12 相位折弯）
    const wings = [];
    for (let side = -1; side <= 1; side += 2) {
      const innerPivot = new THREE.Group();
      innerPivot.position.set(side * 0.014, 0.004, 0.004);
      const innerMesh = new THREE.Mesh(gInnerWingGeo, gullBodyMat);
      innerMesh.position.x = side * 0.042;
      innerPivot.add(innerMesh);

      const outerPivot = new THREE.Group();
      outerPivot.position.set(side * 0.082, 0, -0.004);
      const outerMesh = new THREE.Mesh(gOuterWingGeo, gullTipMat);
      outerMesh.position.x = side * 0.045;
      outerPivot.add(outerMesh);

      innerPivot.add(outerPivot);
      root.add(innerPivot);
      wings.push({ side, innerPivot, outerPivot });
    }

    gullsGroup.add(root);
    gulls.push({
      root,
      wings,
      orbitR: 1.55 + i * 0.36,
      baseY: 4.48 + (i % 3) * 0.28,
      angle: i * 1.62 + 0.5,
      speed: 0.32 + (i % 2) * 0.08,
      flapPhase: i * 1.4,
      glideTimer: 2.5 + i * 1.1,
      gliding: false,
      scatterFactor: 0,
      scatterTarget: 0,
      centerX: -0.45 + (i % 2) * 0.38,
      centerZ: 0.22 - (i % 2) * 0.28,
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
      const rate = g.scatterTarget > g.scatterFactor ? 1.4 : 0.42;
      g.scatterFactor = lerp(g.scatterFactor, g.scatterTarget, 1 - Math.exp(-dt * rate));

      const spd = g.speed * (1 + g.scatterFactor * 1.35);
      g.angle += spd * dt;
      const rad = g.orbitR + g.scatterFactor * 2.4;
      const alt = g.baseY + g.scatterFactor * 1.45 + Math.sin(elapsedSec * 0.7 + i) * 0.14;

      const x = g.centerX + Math.cos(g.angle) * rad;
      const z = g.centerZ + Math.sin(g.angle) * rad;
      g.root.position.set(x, alt, z);
      // 沿切线朝向前进并自然侧倾转弯
      g.root.rotation.set(0, -g.angle, -0.22 - g.scatterFactor * 0.18);

      // 每 3–6 秒穿插 1.5 秒舒展滑翔，受惊时高频 4Hz 急拍
      g.glideTimer -= dt;
      if (g.scatterFactor > 0.15) {
        g.gliding = false;
      } else if (g.glideTimer <= 0) {
        g.gliding = !g.gliding;
        g.glideTimer = g.gliding ? 1.5 : 3.2 + (i % 3) * 1.1;
      }

      const flapHz = lerp(2.2, 4.0, g.scatterFactor);
      g.flapPhase += dt * flapHz * Math.PI * 2;
      const innerAmp = g.gliding ? 0.08 : 0.49;
      const outerAmp = g.gliding ? 0.06 : 0.31;
      const innerAng = Math.sin(g.flapPhase) * innerAmp + (g.gliding ? 0.14 : 0);
      const outerAng = Math.sin(g.flapPhase - 0.75) * outerAmp;

      for (let w = 0; w < 2; w += 1) {
        const wing = g.wings[w];
        wing.innerPivot.rotation.z = wing.side * innerAng;
        wing.outerPivot.rotation.z = wing.side * outerAng;
      }
    }
  }

  // =========================================================================
  // 7. 深水区漂浮迷你海盗小帆船（随实时波高与法线自然横纵摇摆，挂船尾暖灯与迷你黑旗）
  // =========================================================================
  const boatRoot = new THREE.Group();
  boatRoot.name = 'MiniPirateBoat';
  baseGroup.add(boatRoot);

  const boatHullMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#7a5638', roughness: 0.76, envMapIntensity: 0.42 }),
  );
  const boatTrimMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#a58560', roughness: 0.78, envMapIntensity: 0.4 }),
  );
  const boatSailMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#f1ebdd',
      roughness: 0.90,
      side: THREE.DoubleSide,
      envMapIntensity: 0.3,
    }),
  );
  const boatFlagMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#2b2d32', roughness: 0.85, side: THREE.DoubleSide }),
  );
  const boatLampMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#fff0cc',
      emissive: new THREE.Color('#ffb566'),
      emissiveIntensity: 0.12,
      roughness: 0.25,
    }),
  );
  [boatHullMat, boatTrimMat, boatSailMat, boatFlagMat, boatLampMat].forEach((m, i) => {
    jellySpring.injectMaterial(m, { cacheTag: `gp-boat-mat-${i}` });
  });

  // 圆润弧形船体（长 ~0.72，宽 ~0.28，体量优雅融入左下三分点深水区）
  const hullGeo = trackGeo(new THREE.SphereGeometry(0.18, 16, 12));
  const hPos = hullGeo.attributes.position;
  for (let i = 0; i < hPos.count; i += 1) {
    let x = hPos.getX(i);
    let y = hPos.getY(i);
    let z = hPos.getZ(i);
    // 拉长船身、压平甲板顶部并略微尖削船首 (+Z)
    z *= 2.05;
    x *= 0.82 * (1 - smoothstep(0.08, 0.38, z) * 0.65);
    y = y > 0.03 ? 0.045 + Math.abs(z) * 0.08 : y * 0.78;
    hPos.setXYZ(i, x, y, z);
  }
  hullGeo.computeVertexNormals();
  const hullMesh = new THREE.Mesh(hullGeo, boatHullMat);
  hullMesh.castShadow = true;
  hullMesh.receiveShadow = true;
  hullMesh.customDepthMaterial = jellySpring.sharedDepthMaterial;
  boatRoot.add(hullMesh);

  // 浅木色舷缘线 + 船尾高台甲板
  const gunwaleGeo = trackGeo(new THREE.TorusGeometry(0.165, 0.013, 6, 22));
  gunwaleGeo.rotateX(Math.PI / 2);
  gunwaleGeo.scale(0.84, 1, 2.0);
  const gunwale = new THREE.Mesh(gunwaleGeo, boatTrimMat);
  gunwale.position.y = 0.072;
  boatRoot.add(gunwale);

  const sternDeck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.20, 0.048, 0.16)), boatTrimMat);
  sternDeck.position.set(0, 0.088, -0.22);
  sternDeck.castShadow = true;
  sternDeck.customDepthMaterial = jellySpring.sharedDepthMaterial;
  boatRoot.add(sternDeck);

  // 主桅 + 鼓风弯曲白帆 + 船首斜桅 + 飘动迷你黑旗 + 船尾小暖灯
  const mast = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.011, 0.015, 0.62, 7)), boatTrimMat);
  mast.position.set(0, 0.36, 0.02);
  mast.castShadow = true;
  mast.customDepthMaterial = jellySpring.sharedDepthMaterial;
  boatRoot.add(mast);

  const bowsprit = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.007, 0.011, 0.24, 6)), boatTrimMat);
  bowsprit.position.set(0, 0.12, 0.40);
  bowsprit.rotation.x = Math.PI * 0.36;
  boatRoot.add(bowsprit);

  const sailGeo = trackGeo(new THREE.PlaneGeometry(0.32, 0.34, 8, 8));
  const sPos = sailGeo.attributes.position;
  for (let i = 0; i < sPos.count; i += 1) {
    const sx = sPos.getX(i);
    const sy = sPos.getY(i);
    const belly = Math.cos((sx / 0.17) * Math.PI * 0.5) * Math.cos((sy / 0.18) * Math.PI * 0.5) * 0.068;
    sPos.setZ(i, belly);
  }
  sailGeo.computeVertexNormals();
  const sailMesh = new THREE.Mesh(sailGeo, boatSailMat);
  sailMesh.position.set(0, 0.39, 0.045);
  sailMesh.castShadow = true;
  sailMesh.customDepthMaterial = jellySpring.sharedDepthMaterial;
  boatRoot.add(sailMesh);

  const flagPivot = new THREE.Group();
  flagPivot.position.set(0, 0.65, 0.02);
  const flagMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.11, 0.065, 4, 1)), boatFlagMat);
  flagMesh.position.set(0, 0, -0.055);
  flagMesh.rotation.y = Math.PI / 2;
  flagPivot.add(flagMesh);
  boatRoot.add(flagPivot);

  const sternLamp = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.020, 8, 6)), boatLampMat);
  sternLamp.position.set(0, 0.155, -0.30);
  boatRoot.add(sternLamp);

  const boatState = {
    phase: 0.4,
    centerX: -1.78,
    centerZ: 1.68,
    radiusX: 0.62,
    radiusZ: 0.50,
    squishEnergy: 0,
    smoothRoll: 0,
    smoothPitch: 0,
    worldPos: new THREE.Vector3(-1.78, 2.11, 1.68),
  };

  function randomizeBoat(seed) {
    const r = createRng(seed);
    boatState.phase = r() * Math.PI * 2;
    boatState.centerX = -1.92 + r() * 0.34;
    boatState.centerZ = 1.48 + r() * 0.38;
  }

  function triggerBoatSquish() {
    boatState.squishEnergy = 1.0;
  }

  function updateBoat(dt, snap, water, elapsedSec) {
    const visible = Boolean(snap.speciesVisible?.boat ?? true);
    boatRoot.visible = visible;
    if (!visible) return;

    boatState.phase += dt * 0.22;
    const bx = boatState.centerX + Math.cos(boatState.phase) * boatState.radiusX;
    const bz = boatState.centerZ + Math.sin(boatState.phase * 2) * boatState.radiusZ * 0.55;
    const nextX = boatState.centerX + Math.cos(boatState.phase + 0.05) * boatState.radiusX;
    const nextZ = boatState.centerZ + Math.sin((boatState.phase + 0.05) * 2) * boatState.radiusZ * 0.55;
    const heading = Math.atan2(nextX - bx, nextZ - bz);

    const surfY = water ? water.sampleWaterSurfaceY(bx, bz) : snap.tideY;
    const wNorm = water ? water.sampleWaterNormal(bx, bz, _vA) : _vA.set(0, 1, 0);

    // 将世界法线投影至船身横/纵轴，平滑限制横摇 <= 8°、纵摇 <= 5°
    const targetPitch = clamp(-wNorm.z * 0.38, -0.09, 0.09);
    const targetRoll = clamp(wNorm.x * 0.45, -0.14, 0.14);
    const damp = 1 - Math.exp(-dt * 6.5);
    boatState.smoothPitch = lerp(boatState.smoothPitch, targetPitch, damp);
    boatState.smoothRoll = lerp(boatState.smoothRoll, targetRoll, damp);

    boatState.squishEnergy *= Math.exp(-dt * 4.5);
    const sq = Math.sin(elapsedSec * 14.0) * boatState.squishEnergy * 0.14;
    const breath = Math.sin(elapsedSec * 1.4 + 0.8) * 0.015;

    boatRoot.position.set(bx, surfY + 0.018, bz);
    boatRoot.rotation.order = 'YXZ';
    boatRoot.rotation.set(boatState.smoothPitch, heading, boatState.smoothRoll);
    boatRoot.scale.set(1 + sq * 0.65 + breath, 1 - sq - breath * 0.5, 1 + sq * 0.65 + breath);

    // 迷你黑旗 1.5Hz 迎风轻摆
    flagPivot.rotation.y = Math.sin(elapsedSec * Math.PI * 3.0) * 0.24;

    boatState.worldPos.copy(boatRoot.position);
    if (stage?.lights?.boatLampLight) {
      _worldLampPos.set(bx, surfY + 0.20, bz);
      jellySpring.deformPointCPU(_worldLampPos, stage.lights.boatLampLight.position);
    }
  }

  // =========================================================================
  // 8. 每帧统一更新（风动、灯塔双光束、夜间萤火虫、3 盏点光源同步形变、栈桥、海鸥与海盗船）
  // =========================================================================
  const _worldLampPos = new THREE.Vector3();

  function update(dt, snap, water, elapsedSec) {
    for (let i = 0; i < windUniformList.length; i += 1) {
      windUniformList[i].uWindTime.value = elapsedSec;
    }

    const n = snap.nightFactor;
    lhGlowMat.emissiveIntensity = lerp(0.12, 2.35, n);
    pierLampGlowMat.emissiveIntensity = lerp(0.10, 2.25, n);
    boatLampMat.emissiveIntensity = lerp(0.10, 2.15, n);

    // 灯塔长光束在黄昏后渐亮并优雅旋转
    beamPivot.rotation.y = elapsedSec * 0.12 * Math.PI * 2;
    beamMat.uniforms.uOpacity.value = n > 0.02 ? 0.28 * n : 0;

    // 夜间岛丘暖黄绿萤火虫柔和漂浮与脉动微光（日间隐藏零绘制开销）
    fireflyMesh.visible = n > 0.05;
    if (fireflyMesh.visible) {
      const ffVis = smoothstep(0.05, 0.55, n);
      for (let i = 0; i < FIREFLY_COUNT; i += 1) {
        const f = fireflies[i];
        const t = elapsedSec * f.speed + f.phase;
        const pulse = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(elapsedSec * f.pulseFreq + f.phase * 2.1), 1.6);
        _dummy.position.set(
          f.bx + Math.sin(t) * f.driftR,
          f.by + Math.sin(t * 1.35 + 1.1) * 0.085,
          f.bz + Math.cos(t * 0.85) * f.driftR,
        );
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.setScalar(ffVis * pulse * 0.95);
        _dummy.updateMatrix();
        fireflyMesh.setMatrixAt(i, _dummy.matrix);
      }
      fireflyMesh.instanceMatrix.needsUpdate = true;
    }

    // 3 盏夜间常驻点光源位置同步施加果冻形变，避免摇晃期光源脱节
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
    layoutRocksAndKelp(7817);
    boatState.phase = 0.4;
    boatState.centerX = -1.78;
    boatState.centerZ = 1.68;
    boatState.squishEnergy = 0;
  }

  function dispose() {
    grassMesh.dispose();
    leafletMesh.dispose();
    fireflyMesh.dispose();
    rocksMesh.dispose();
    kelpMesh.dispose();
    for (let i = 0; i < disposables.length; i += 1) {
      disposables[i].dispose?.();
    }
  }

  return {
    baseGroup,
    crownPropsGroup,
    lighthouseGroup,
    pierGroup,
    boatRoot,
    warmupObjects: [fireflyMesh],
    getBoatInfo: () => ({
      id: 'boat',
      worldPos: boatState.worldPos,
      radius: 0.42,
      visible: boatRoot.visible,
    }),
    pier: {
      shatter: shatterPier,
      reassemble: startReassemblePier,
      reset: resetPier,
    },
    seagulls: {
      scatter: scatterSeagulls,
      returnHome: returnSeagulls,
    },
    randomizeBoat,
    randomizeVariants: layoutRocksAndKelp,
    triggerBoatSquish,
    update,
    reset,
    dispose,
  };
}
