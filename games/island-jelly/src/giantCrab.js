// L2 BOSS 级沉睡巨型珊瑚岛蟹层：宽占切片 36%–38% 解剖弧穹背甲与额齿侧棘、曲线变径放样锯齿双大螯与八条大跨度三段长足、物空间 GLSL FBM 有机斑驳清漆材质、可眨眼左右张望清漆柄眼、前额双触角及唤醒态点选聚焦

import * as THREE from 'three';
import { GLSL_JELLY_DEFORM_CHUNK } from './jellySpring.js';
import { GIANT_CRAB_META } from './lightingState.js';
import {
  GLSL_NOISE_CHUNK,
  SLICE_HALF,
  clamp,
  createLoftedTubeGeometry,
  lerp,
  mergeColorGeometries,
  smoothstep,
} from './mathNoise.js';
import { ISLAND_PEAK_CENTER, evalBaseTerrainY, evalRawTerrainY } from './terrainStrata.js';

/** 为几何体写入统一线性顶点色，便于全蟹共用单一高清漆物理材质合批 */
function paintGeometry(geo, hexColor) {
  const count = geo.attributes.position.count;
  const cols = new Float32Array(count * 3);
  const base = new THREE.Color(hexColor);
  for (let i = 0; i < count; i += 1) {
    cols[i * 3] = base.r;
    cols[i * 3 + 1] = base.g;
    cols[i * 3 + 2] = base.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
}

/**
 * 雕刻解剖级 BOSS 巨蟹弧穹背甲：
 * 含双鳃区隆起、中央心沟、前缘波浪额齿与 5 枚锥齿、每侧 6 枚侧缘棘刺、环壳深色壳缘、腹甲与口器底座。
 * 背甲宽约 1.54、长约 1.24，配合外张长足站立态包络宽约 2.72（占切片总宽 37.4%）。
 */
function createBossCarapaceGeometry() {
  const parts = [];

  // 1) 主弧穹背甲与腹甲（56×36 高细分曲面消除正面三角平面高光）
  const domeGeo = new THREE.SphereGeometry(1.0, 56, 36);
  const pos = domeGeo.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const cMain = new THREE.Color('#e2573a');
  const cRim = new THREE.Color('#5c1f14');
  const cBelly = new THREE.Color('#f2c6a0');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i += 1) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const az = Math.atan2(x, z);
    // 前缘轻微波浪轮廓，后缘略收圆，两侧宽阔饱胀
    const frontWave = z > 0.2 ? Math.cos(az * 7.0) * 0.024 * smoothstep(0.2, 0.9, z) : 0;
    const widthProfile = z < -0.25 ? 1.0 - smoothstep(-0.25, -1.0, z) * 0.16 : 1.0;
    const edgeLip = Math.exp(-Math.pow((y - 0.02) / 0.11, 2)) * 0.075;

    x = x * 0.78 * widthProfile * (1 + edgeLip);
    z = z * 0.62 * (1 + edgeLip + frontWave);

    if (y >= 0) {
      let h = Math.pow(y, 0.76) * 0.39;
      // 双鳃区隆起 + 中央心沟微凹 + 后胃区微隆，雕塑真实蟹壳骨骼解剖起伏
      const branchialL = Math.exp(-Math.pow((x + 0.34) * 3.1, 2) - Math.pow((z + 0.04) * 3.4, 2)) * 0.046;
      const branchialR = Math.exp(-Math.pow((x - 0.34) * 3.1, 2) - Math.pow((z + 0.04) * 3.4, 2)) * 0.046;
      const cardiacGroove = Math.exp(-Math.pow(x * 5.2, 2) - Math.pow((z + 0.06) * 3.6, 2)) * 0.024;
      const gastricLobe = Math.exp(-Math.pow(x * 4.2, 2) - Math.pow((z - 0.18) * 4.8, 2)) * 0.026;
      y = h + (branchialL + branchialR + gastricLobe - cardiacGroove) * smoothstep(0.05, 0.22, h);
    } else {
      y = y * 0.22;
    }

    pos.setXYZ(i, x, y, z);

    // 壳缘深环 (#5c1f14)、顶部珊瑚橘红 (#e2573a)、腹甲暖杏 (#f2c6a0)
    if (y < -0.04) {
      tmp.copy(cBelly).lerp(cRim, smoothstep(-0.14, -0.04, y) * 0.55);
    } else if (Math.abs(y) < 0.048) {
      tmp.copy(cRim).lerp(cMain, smoothstep(0.01, 0.052, Math.abs(y)));
    } else {
      tmp.copy(cMain);
    }
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }
  domeGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  domeGeo.computeVertexNormals();
  parts.push({ geometry: domeGeo });

  // 2) 前缘 5 枚锥形额齿
  const toothSrc = paintGeometry(new THREE.ConeGeometry(0.028, 0.072, 7), '#c9452c');
  toothSrc.rotateX(Math.PI * 0.48);
  const dummy = new THREE.Object3D();
  for (let i = -2; i <= 2; i += 1) {
    const t = i / 2;
    const tx = t * 0.22;
    const tz = 0.635 - Math.abs(t) * 0.045;
    const sc = i === 0 ? 1.12 : 1.0 - Math.abs(t) * 0.22;
    dummy.position.set(tx, 0.032, tz);
    dummy.rotation.set(0.08, t * 0.28, 0);
    dummy.scale.setScalar(sc);
    dummy.updateMatrix();
    parts.push({ geometry: toothSrc, matrix: dummy.matrix.clone() });
  }

  // 3) 每侧 6 枚侧缘棘刺（沿圆润壳缘弧线外指）
  const spineSrc = paintGeometry(new THREE.ConeGeometry(0.026, 0.082, 7), '#a83420');
  for (let side = -1; side <= 1; side += 2) {
    for (let k = 0; k < 6; k += 1) {
      const f = k / 5;
      const ang = lerp(0.42, 2.08, f);
      const sx = side * Math.sin(ang) * 0.79;
      const sz = Math.cos(ang) * 0.63;
      dummy.position.set(sx, 0.022, sz);
      dummy.rotation.set(0, Math.atan2(sx, sz), 0);
      dummy.rotateX(Math.PI * 0.44);
      dummy.scale.setScalar(lerp(1.05, 0.72, f));
      dummy.updateMatrix();
      parts.push({ geometry: spineSrc, matrix: dummy.matrix.clone() });
    }
  }

  // 4) 口器暗缝底座
  const cleftSrc = paintGeometry(new THREE.SphereGeometry(0.14, 12, 8), '#4a1810');
  cleftSrc.scale(1.18, 0.36, 0.32);
  parts.push({ geometry: cleftSrc, matrix: new THREE.Matrix4().makeTranslation(0, -0.024, 0.59) });

  const merged = mergeColorGeometries(parts);
  domeGeo.dispose();
  toothSrc.dispose();
  spineSrc.dispose();
  cleftSrc.dispose();
  return merged;
}

/** 曲线变径放样大螯掌节 + 固定指（内缘带 7 枚锯齿，指尖渐暗至 #2a1a16） */
function createLoftedClawPalmGeometry() {
  const parts = [];
  const cBase = new THREE.Color('#e2573a');
  const cDark = new THREE.Color('#b23a25');
  const cTip = new THREE.Color('#2a1a16');

  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.0, 0.0, 0.0),
    new THREE.Vector3(0.05, 0.02, 0.20),
    new THREE.Vector3(0.02, -0.01, 0.42),
    new THREE.Vector3(-0.08, -0.02, 0.62),
    new THREE.Vector3(-0.18, 0.01, 0.74),
  ]);
  const palmGeo = createLoftedTubeGeometry(
    curve,
    24,
    12,
    (u) => {
      if (u < 0.45) return lerp(0.095, 0.148, smoothstep(0, 0.45, u));
      return lerp(0.148, 0.022, Math.pow((u - 0.45) / 0.55, 1.15));
    },
    {
      capStart: true,
      capEnd: true,
      flattenY: 0.84,
      colorFn: (u, _ang, outC) => {
        outC.copy(cDark).lerp(cBase, smoothstep(0.05, 0.42, u));
        outC.lerp(cTip, smoothstep(0.68, 0.96, u));
      },
    },
  );
  parts.push({ geometry: palmGeo });

  // 固定指上缘 7 枚白色微黄臼齿锯齿锥
  const serSrc = paintGeometry(new THREE.ConeGeometry(0.014, 0.036, 6), '#f0d8be');
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 7; i += 1) {
    const u = 0.54 + (i / 6) * 0.36;
    const pt = curve.getPointAt(u);
    dummy.position.set(pt.x - 0.018, pt.y + 0.048 * (1 - (u - 0.5) * 0.9), pt.z);
    dummy.rotation.set(0, 0, 0.25);
    dummy.scale.setScalar(lerp(1.1, 0.58, i / 6));
    dummy.updateMatrix();
    parts.push({ geometry: serSrc, matrix: dummy.matrix.clone() });
  }

  const jointSrc = paintGeometry(new THREE.SphereGeometry(0.105, 10, 8), '#c2462d');
  parts.push({ geometry: jointSrc });

  const merged = mergeColorGeometries(parts);
  palmGeo.dispose();
  serSrc.dispose();
  jointSrc.dispose();
  return merged;
}

/** 曲线变径放样可动钳指（内侧向下带 5 枚咬合锯齿，指尖 #2a1a16） */
function createLoftedDactylGeometry() {
  const parts = [];
  const cBody = new THREE.Color('#da4f34');
  const cTip = new THREE.Color('#2a1a16');

  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.0, 0.0, 0.0),
    new THREE.Vector3(-0.02, 0.035, 0.14),
    new THREE.Vector3(-0.08, 0.012, 0.28),
    new THREE.Vector3(-0.15, -0.042, 0.38),
  ]);
  const geo = createLoftedTubeGeometry(
    curve,
    18,
    10,
    (u) => lerp(0.058, 0.016, Math.pow(u, 1.1)),
    {
      capStart: true,
      capEnd: true,
      colorFn: (u, _ang, outC) => {
        outC.copy(cBody).lerp(cTip, smoothstep(0.45, 0.94, u));
      },
    },
  );
  parts.push({ geometry: geo });

  const serSrc = paintGeometry(new THREE.ConeGeometry(0.012, 0.028, 6), '#f0d8be');
  serSrc.rotateX(Math.PI);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 5; i += 1) {
    const u = 0.18 + (i / 4) * 0.56;
    const pt = curve.getPointAt(u);
    dummy.position.set(pt.x, pt.y - 0.032 * (1 - u * 0.45), pt.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(lerp(1.0, 0.62, i / 4));
    dummy.updateMatrix();
    parts.push({ geometry: serSrc, matrix: dummy.matrix.clone() });
  }

  const merged = mergeColorGeometries(parts);
  geo.dispose();
  serSrc.dispose();
  return merged;
}

/** 曲线变径放样步足节段（原点位于近端关节，沿 +X 优雅弯拱，可选附带髋节背刺或弯钩趾尖） */
function createLoftedLegSegment(length, rStart, rEnd, archY, hexStart, hexEnd, options = {}) {
  const { addCoxaSpines = false, hookTip = false, addJointBall = false } = options;
  const parts = [];
  const c0 = new THREE.Color(hexStart);
  const c1 = new THREE.Color(hexEnd);

  const pts = [
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(length * 0.35, archY, 0),
    new THREE.Vector3(length * 0.72, archY * 0.65, 0),
    new THREE.Vector3(length, hookTip ? -length * 0.16 : 0, 0),
  ];
  const curve = new THREE.CatmullRomCurve3(pts);
  const segGeo = createLoftedTubeGeometry(
    curve,
    14,
    10,
    (u) => lerp(rStart, rEnd, Math.pow(u, hookTip ? 1.25 : 0.95)),
    {
      capStart: true,
      capEnd: true,
      colorFn: (u, _ang, outC) => {
        outC.copy(c0).lerp(c1, smoothstep(0.15, 0.92, u));
      },
    },
  );
  parts.push({ geometry: segGeo });

  if (addJointBall) {
    const jBall = paintGeometry(new THREE.SphereGeometry(rStart * 1.12, 10, 8), hexStart);
    parts.push({ geometry: jBall });
  }
  if (addCoxaSpines) {
    const sp = paintGeometry(new THREE.ConeGeometry(0.018, 0.056, 6), '#a83420');
    const dummy = new THREE.Object3D();
    for (let k = 0; k < 2; k += 1) {
      const u = 0.24 + k * 0.28;
      const p = curve.getPointAt(u);
      dummy.position.set(p.x, p.y + rStart * 0.85, 0);
      dummy.rotation.set(0, 0, -0.35);
      dummy.scale.setScalar(1 - k * 0.18);
      dummy.updateMatrix();
      parts.push({ geometry: sp, matrix: dummy.matrix.clone() });
    }
    sp.dispose();
  }

  const merged = mergeColorGeometries(parts);
  segGeo.dispose();
  return merged;
}

/** 构造弯管眼柄 + 清漆乳白眼球 + 暖褐虹膜 + 漆黑瞳孔 + 双高光点（独立子层级支持自然眨眼与左右张望） */
function createExpressiveEyeAssembly(shellMat, eyeGlossMat, trackGeo, jellySpring) {
  // 弯管眼柄
  const stalkCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.015, 0.10, 0.025),
    new THREE.Vector3(0.028, 0.21, 0.012),
    new THREE.Vector3(0.018, 0.28, 0.024),
  ]);
  const cStalk0 = new THREE.Color('#c6492e');
  const cStalk1 = new THREE.Color('#f07c58');
  const stalkGeo = trackGeo(
    createLoftedTubeGeometry(stalkCurve, 12, 8, (u) => lerp(0.036, 0.024, u), {
      capStart: true,
      capEnd: true,
      colorFn: (u, _a, outC) => outC.copy(cStalk0).lerp(cStalk1, u),
    }),
  );

  // 清漆乳白眼球 + 暖褐虹膜 + 深黑瞳孔 + 双高光点合批为可独立转动的 eyeballPivot
  const whiteSrc = paintGeometry(new THREE.SphereGeometry(0.064, 16, 12), '#f8f3e8');
  const irisSrc = paintGeometry(new THREE.SphereGeometry(0.039, 12, 10), '#8a5a2b');
  irisSrc.scale(1.0, 1.0, 0.55);
  const pupilSrc = paintGeometry(new THREE.SphereGeometry(0.023, 10, 8), '#0b0b0d');
  pupilSrc.scale(1.0, 1.0, 0.55);
  const glintBig = paintGeometry(new THREE.SphereGeometry(0.0115, 7, 6), '#ffffff');
  const glintSmall = paintGeometry(new THREE.SphereGeometry(0.0062, 6, 5), '#ffffff');

  const eyeballGeo = trackGeo(
    mergeColorGeometries([
      { geometry: whiteSrc },
      { geometry: irisSrc, matrix: new THREE.Matrix4().makeTranslation(0, 0.002, 0.050) },
      { geometry: pupilSrc, matrix: new THREE.Matrix4().makeTranslation(0, 0.002, 0.061) },
      { geometry: glintBig, matrix: new THREE.Matrix4().makeTranslation(-0.018, 0.020, 0.064) },
      { geometry: glintSmall, matrix: new THREE.Matrix4().makeTranslation(0.014, -0.011, 0.065) },
    ]),
  );
  whiteSrc.dispose();
  irisSrc.dispose();
  pupilSrc.dispose();
  glintBig.dispose();
  glintSmall.dispose();

  const lidGeo = trackGeo(
    paintGeometry(new THREE.SphereGeometry(0.070, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.54), '#e2573a'),
  );

  return function buildSide(side) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.25, 0.16, 0.64);

    const stalkMesh = new THREE.Mesh(stalkGeo, shellMat);
    if (side < 0) stalkMesh.scale.x = -1;
    stalkMesh.castShadow = true;
    stalkMesh.customDepthMaterial = jellySpring.sharedDepthMaterial;
    pivot.add(stalkMesh);

    const lookPivot = new THREE.Group();
    lookPivot.position.set(side * 0.020, 0.30, 0.032);
    const eyeball = new THREE.Mesh(eyeballGeo, eyeGlossMat);
    lookPivot.add(eyeball);

    const eyelidTop = new THREE.Mesh(lidGeo, shellMat);
    eyelidTop.scale.set(1, 0.14, 1);
    lookPivot.add(eyelidTop);

    pivot.add(lookPivot);
    return { side, pivot, lookPivot, eyelidTop };
  };
}

export function createGiantCrab({
  jellySpring,
  terrain,
  islandProps,
  lightingState,
  stage,
  proceduralAssets,
  onStateChange,
  onMilestone,
}) {
  const rootGroup = new THREE.Group();
  rootGroup.name = 'GiantIslandCrabGroup';

  const disposables = [];
  const trackGeo = (g) => {
    disposables.push(g);
    return g;
  };
  const trackMat = (m) => {
    disposables.push(m);
    return m;
  };

  // 全蟹单一高清漆果冻物理材质，叠加物空间 GLSL FBM 有机深斑与自然随机浅斑
  const crabShellMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.34,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.11,
      sheen: 0.35,
      sheenRoughness: 0.52,
      sheenColor: new THREE.Color('#ffc2a0'),
      envMapIntensity: 0.90,
    }),
  );
  jellySpring.injectMaterial(crabShellMat, {
    cacheTag: 'gp-boss-crab-fbm-v3',
    extraCompile: (shader) => {
      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vCrabObjPos;\nvarying vec3 vCrabObjNorm;\n',
      );
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvCrabObjPos = position;\nvCrabObjNorm = normalize(normal);\n',
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <common>',
        `#include <common>
        varying vec3 vCrabObjPos;
        varying vec3 vCrabObjNorm;
        ${GLSL_NOISE_CHUNK}

        // 物空间随机抖动 Worley 斑点场，大小与疏密自然随机，杜绝网格排列感
        vec2 gpCrabWorley(vec3 p) {
          vec3 n = floor(p);
          vec3 f = fract(p);
          float md = 8.0;
          float bestId = 0.0;
          for (int k = -1; k <= 1; k++) {
            for (int j = -1; j <= 1; j++) {
              for (int i = -1; i <= 1; i++) {
                vec3 g = vec3(float(i), float(j), float(k));
                vec3 cell = n + g;
                vec3 o = vec3(
                  gpHash31(cell + 1.3),
                  gpHash31(cell + 7.9),
                  gpHash31(cell + 19.7)
                );
                vec3 r = g + (0.12 + 0.78 * o) - f;
                float d = dot(r, r);
                if (d < md) {
                  md = d;
                  bestId = gpHash31(cell * 1.7 + 3.1);
                }
              }
            }
          }
          return vec2(sqrt(md), bestId);
        }
        `,
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          // 只在珊瑚红背甲/肢体区域施加有机 FBM 斑驳与随机浅斑，保留深炭指尖与暖杏腹甲本色
          float coralMask = smoothstep(0.08, 0.24, diffuseColor.r - diffuseColor.b);
          vec3 op = vCrabObjPos;
          float mFbm = gpFbm3(op * 3.1) * 0.5 + 0.5;
          float mDeep = smoothstep(0.42, 0.72, mFbm);

          vec2 wCell = gpCrabWorley(op * 5.6);
          float spotRadius = mix(0.10, 0.24, fract(wCell.y * 17.3));
          float spotMask = (1.0 - smoothstep(spotRadius * 0.55, spotRadius, wCell.x))
                         * step(0.36, wCell.y)
                         * smoothstep(-0.05, 0.22, vCrabObjNorm.y);

          vec3 cDeepSpot  = vec3(0.42, 0.042, 0.018); // #b23a25 线性
          vec3 cLightSpot = vec3(0.98, 0.46, 0.25);   // #ffb48a 线性
          vec3 cUnderAO   = vec3(0.24, 0.026, 0.011); // #8f2e1c 腹底暗影

          vec3 col = diffuseColor.rgb;
          col = mix(col, cDeepSpot, mDeep * 0.56 * coralMask);
          col = mix(col, cLightSpot, spotMask * 0.58 * coralMask);
          float underMask = smoothstep(-0.15, -0.68, vCrabObjNorm.y);
          col = mix(col, cUnderAO, underMask * 0.52 * coralMask);
          diffuseColor.rgb = col;
        }
        `,
      );
    },
  });

  // 清漆眼球高光材质（免受 FBM 斑驳干扰，乳白眼白+暖褐虹膜+纯黑瞳孔双高光晶莹清澈）
  const eyeGlossMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.06,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      envMapIntensity: 1.35,
    }),
  );
  jellySpring.injectMaterial(eyeGlossMat, { cacheTag: 'gp-boss-crab-eye-v3' });

  // 巨蟹缩放容器（整体 1.18x 雕塑比例，站立态步足包络宽约 37.6% 落在 34%–40% 黄金区间）
  const CRAB_YAW = Math.PI * 0.24;
  const CRAB_WORLD_SCALE = 1.18;
  const bodyPivot = new THREE.Group();
  const restX = ISLAND_PEAK_CENTER.x - 0.04;
  const restZ = ISLAND_PEAK_CENTER.z + 0.06;
  const baseRestY = evalRawTerrainY(ISLAND_PEAK_CENTER.x, ISLAND_PEAK_CENTER.z) - 0.52;
  bodyPivot.position.set(restX, baseRestY, restZ);
  bodyPivot.rotation.y = CRAB_YAW;
  rootGroup.add(bodyPivot);

  // 1. 解剖级主背甲 + 额齿 + 侧棘 + 腹甲
  const carapaceMesh = new THREE.Mesh(trackGeo(createBossCarapaceGeometry()), crabShellMat);
  carapaceMesh.castShadow = true;
  carapaceMesh.receiveShadow = true;
  carapaceMesh.customDepthMaterial = jellySpring.sharedDepthMaterial;
  bodyPivot.add(carapaceMesh);

  // 活动口器双瓣
  const mouthGeo = trackGeo(paintGeometry(new THREE.SphereGeometry(0.088, 10, 8), '#d98a6a'));
  mouthGeo.scale(1.05, 0.44, 0.28);
  const mouthParts = [];
  for (let s = -1; s <= 1; s += 2) {
    const mp = new THREE.Mesh(mouthGeo, crabShellMat);
    mp.position.set(s * 0.072, -0.025, 0.625);
    mp.rotation.z = s * 0.16;
    bodyPivot.add(mp);
    mouthParts.push({ mesh: mp, side: s });
  }

  // 2. 双弯管眼柄 + 清漆可眨眼左右张望眼球
  const buildEyeSide = createExpressiveEyeAssembly(crabShellMat, eyeGlossMat, trackGeo, jellySpring);
  const eyeStalks = [buildEyeSide(-1), buildEyeSide(1)];
  bodyPivot.add(eyeStalks[0].pivot, eyeStalks[1].pivot);

  // 3. 前额一对随动细长弯触角
  const antCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.04, 0.04, 0.10),
    new THREE.Vector3(0.11, 0.06, 0.20),
    new THREE.Vector3(0.18, 0.02, 0.28),
  ]);
  const antGeo = trackGeo(
    createLoftedTubeGeometry(antCurve, 12, 5, (u) => lerp(0.011, 0.0028, u), {
      capEnd: true,
      colorFn: (u, _a, outC) => outC.set('#d9583c').lerp(new THREE.Color('#ffbfa0'), u * 0.6),
    }),
  );
  const antennae = [];
  for (let side = -1; side <= 1; side += 2) {
    const aPivot = new THREE.Group();
    aPivot.position.set(side * 0.12, 0.055, 0.635);
    const aMesh = new THREE.Mesh(antGeo, crabShellMat);
    if (side < 0) aMesh.scale.x = -1;
    aPivot.add(aMesh);
    bodyPivot.add(aPivot);
    antennae.push({ side, pivot: aPivot, lagYaw: 0, lagPitch: 0 });
  }

  // 4. 一对曲线变径放样锯齿大螯
  const armMerusGeo = trackGeo(
    createLoftedLegSegment(0.46, 0.108, 0.092, 0.045, '#b23a25', '#e2573a', { addCoxaSpines: true }),
  );
  const clawPalmGeo = trackGeo(createLoftedClawPalmGeometry());
  const dactylGeo = trackGeo(createLoftedDactylGeometry());

  const pincers = [];
  for (let side = -1; side <= 1; side += 2) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.62, -0.04, 0.44);

    const merus = new THREE.Mesh(armMerusGeo, crabShellMat);
    if (side < 0) merus.scale.x = -1;
    merus.castShadow = true;
    merus.customDepthMaterial = jellySpring.sharedDepthMaterial;
    shoulder.add(merus);

    const elbow = new THREE.Group();
    elbow.position.set(side * 0.44, 0.01, 0.06);
    const palmMesh = new THREE.Mesh(clawPalmGeo, crabShellMat);
    if (side < 0) palmMesh.scale.x = -1;
    palmMesh.castShadow = true;
    palmMesh.customDepthMaterial = jellySpring.sharedDepthMaterial;
    elbow.add(palmMesh);

    const dactylPivot = new THREE.Group();
    dactylPivot.position.set(side * -0.02, 0.072, 0.36);
    const dactyl = new THREE.Mesh(dactylGeo, crabShellMat);
    if (side < 0) dactyl.scale.x = -1;
    dactyl.castShadow = true;
    dactyl.customDepthMaterial = jellySpring.sharedDepthMaterial;
    dactylPivot.add(dactyl);
    elbow.add(dactylPivot);

    shoulder.add(elbow);
    bodyPivot.add(shoulder);
    pincers.push({ side, shoulder, elbow, dactylPivot });
  }

  // 5. 八条大跨度曲线变径放样三段长足（髋节背刺 + 弯钩趾尖，撑起宽占切片 36%–38% 拱门气势）
  const legSeg1Geo = trackGeo(
    createLoftedLegSegment(0.56, 0.088, 0.068, 0.065, '#b23a25', '#e2573a', { addCoxaSpines: true }),
  );
  const legSeg2Geo = trackGeo(
    createLoftedLegSegment(0.54, 0.066, 0.048, 0.045, '#d95438', '#b83f28', { addJointBall: true }),
  );
  const legSeg3Geo = trackGeo(
    createLoftedLegSegment(0.52, 0.046, 0.014, -0.032, '#b83f28', '#2a1a16', { addJointBall: true, hookTip: true }),
  );

  const legs = [];
  const legSpreadAngles = [0.68, 0.24, -0.18, -0.60];
  const legMountZ = [0.30, 0.08, -0.14, -0.36];

  for (let side = -1; side <= 1; side += 2) {
    for (let idx = 0; idx < 4; idx += 1) {
      const coxa = new THREE.Group();
      coxa.position.set(side * 0.66, -0.05, legMountZ[idx]);

      const s1 = new THREE.Mesh(legSeg1Geo, crabShellMat);
      if (side < 0) s1.scale.x = -1;
      s1.castShadow = true;
      s1.customDepthMaterial = jellySpring.sharedDepthMaterial;
      coxa.add(s1);

      const knee = new THREE.Group();
      knee.position.set(side * 0.55, 0, 0);
      const s2 = new THREE.Mesh(legSeg2Geo, crabShellMat);
      if (side < 0) s2.scale.x = -1;
      s2.castShadow = true;
      s2.customDepthMaterial = jellySpring.sharedDepthMaterial;
      knee.add(s2);

      const ankle = new THREE.Group();
      ankle.position.set(side * 0.53, 0, 0);
      const s3 = new THREE.Mesh(legSeg3Geo, crabShellMat);
      if (side < 0) s3.scale.x = -1;
      s3.castShadow = true;
      s3.customDepthMaterial = jellySpring.sharedDepthMaterial;
      ankle.add(s3);

      knee.add(ankle);
      coxa.add(knee);
      bodyPivot.add(coxa);

      legs.push({
        side,
        idx,
        staggerOrder: idx * 2 + (side > 0 ? 0 : 1),
        baseYaw: side > 0 ? legSpreadAngles[idx] : -legSpreadAngles[idx],
        coxa,
        knee,
        ankle,
      });
    }
  }

  // =========================================================================
  // 6. 破土演出零 GC 粒子池：64 落水碎石 + 160 旋转升腾泥沙柔雾 + 60 悬浮微尘 + 40 水面漂浮碎屑
  // =========================================================================
  const _dummy = new THREE.Object3D();
  const _zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
  const _tmpCol = new THREE.Color();

  // 6a) 64 枚山缘崩落碎石土块
  const MAX_CLODS = 64;
  const clodGeo = trackGeo(new THREE.DodecahedronGeometry(0.044, 0));
  const clodMat = trackMat(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.92, envMapIntensity: 0.22 }));
  jellySpring.injectMaterial(clodMat, { cacheTag: 'gp-boss-clod-v3' });
  const clodMesh = new THREE.InstancedMesh(clodGeo, clodMat, MAX_CLODS);
  clodMesh.castShadow = true;
  clodMesh.customDepthMaterial = jellySpring.sharedDepthMaterial;
  clodMesh.frustumCulled = false;
  const clodPalette = ['#5a4230', '#7a5638', '#a5532f', '#4a3828'];
  const clodSlots = Array.from({ length: MAX_CLODS }, () => ({
    alive: false,
    x: 0, y: 0, z: 0,
    vx: 0, vy: 0, vz: 0,
    rx: 0, ry: 0,
    scale: 1,
    age: 0,
  }));
  for (let i = 0; i < MAX_CLODS; i += 1) {
    clodMesh.setMatrixAt(i, _zeroMat);
    clodMesh.setColorAt(i, _tmpCol.set(clodPalette[i % clodPalette.length]));
  }
  clodMesh.instanceMatrix.needsUpdate = true;
  if (clodMesh.instanceColor) clodMesh.instanceColor.needsUpdate = true;
  rootGroup.add(clodMesh);

  // 6b) 160 颗旋转升腾泥沙柔雾（Points + 自定义旋转多核柔雾贴图 Shader，1 DrawCall）
  const MAX_SILT = 160;
  const siltPosArr = new Float32Array(MAX_SILT * 3);
  const siltSizeArr = new Float32Array(MAX_SILT);
  const siltAlphaArr = new Float32Array(MAX_SILT);
  const siltRotArr = new Float32Array(MAX_SILT);
  const siltGeo = trackGeo(new THREE.BufferGeometry());
  const siltPosAttr = new THREE.BufferAttribute(siltPosArr, 3);
  const siltSizeAttr = new THREE.BufferAttribute(siltSizeArr, 1);
  const siltAlphaAttr = new THREE.BufferAttribute(siltAlphaArr, 1);
  const siltRotAttr = new THREE.BufferAttribute(siltRotArr, 1);
  siltPosAttr.setUsage(THREE.DynamicDrawUsage);
  siltSizeAttr.setUsage(THREE.DynamicDrawUsage);
  siltAlphaAttr.setUsage(THREE.DynamicDrawUsage);
  siltRotAttr.setUsage(THREE.DynamicDrawUsage);
  siltGeo.setAttribute('position', siltPosAttr);
  siltGeo.setAttribute('aSiltSize', siltSizeAttr);
  siltGeo.setAttribute('aSiltAlpha', siltAlphaAttr);
  siltGeo.setAttribute('aSiltRot', siltRotAttr);

  const siltMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: {
        ...jellySpring.uniforms,
        tSilt: { value: proceduralAssets?.textures?.siltCloud || null },
        uPixelRatio: { value: 1.0 },
        uCameraZoom: { value: 1.0 },
      },
      vertexShader: /* glsl */ `
        ${GLSL_JELLY_DEFORM_CHUNK}
        attribute float aSiltSize;
        attribute float aSiltAlpha;
        attribute float aSiltRot;
        uniform float uPixelRatio;
        uniform float uCameraZoom;
        varying float vAlpha;
        varying float vRot;
        void main() {
          vAlpha = aSiltAlpha;
          vRot = aSiltRot;
          vec3 defPos = gpEvalJellyDeform(position);
          gl_Position = projectionMatrix * viewMatrix * vec4(defPos, 1.0);
          gl_PointSize = clamp(aSiltSize * uPixelRatio * uCameraZoom * 165.0, 3.0, 128.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform sampler2D tSilt;
        varying float vAlpha;
        varying float vRot;
        void main() {
          if (vAlpha <= 0.008) discard;
          vec2 c = gl_PointCoord - 0.5;
          float s = sin(vRot);
          float co = cos(vRot);
          vec2 ruv = vec2(c.x * co - c.y * s, c.x * s + c.y * co) + 0.5;
          vec4 tex = texture2D(tSilt, clamp(ruv, vec2(0.01), vec2(0.99)));
          float a = tex.a * vAlpha;
          if (a < 0.006) discard;
          gl_FragColor = vec4(tex.rgb, a);
        }
      `,
      transparent: true,
      depthWrite: false,
    }),
  );
  const siltPoints = new THREE.Points(siltGeo, siltMat);
  siltPoints.renderOrder = 3;
  siltPoints.frustumCulled = false;
  rootGroup.add(siltPoints);
  const siltSlots = Array.from({ length: MAX_SILT }, () => ({
    alive: false,
    x: 0, y: 0, z: 0,
    vx: 0, vy: 0, vz: 0,
    rot: 0, rotVel: 0,
    age: 0, maxAge: 3.5,
    baseSize: 0.25,
    maxSize: 0.72,
  }));
  let siltCursor = 0;

  // 6c) 60 颗水下悬浮泥沙微尘 + 40 片水面漂浮碎屑（合批 InstancedMesh，共 2 DrawCalls）
  const MAX_MOTES = 60;
  const moteGeo = trackGeo(new THREE.SphereGeometry(0.015, 5, 4));
  const moteMat = trackMat(
    new THREE.MeshBasicMaterial({ color: '#d8c8a0', transparent: true, opacity: 0.55, depthWrite: false }),
  );
  jellySpring.injectMaterial(moteMat, { cacheTag: 'gp-silt-mote-v3' });
  const moteMesh = new THREE.InstancedMesh(moteGeo, moteMat, MAX_MOTES);
  moteMesh.renderOrder = 3;
  moteMesh.frustumCulled = false;
  const moteSlots = Array.from({ length: MAX_MOTES }, (_, i) => ({
    x: -2.5 + ((i * 0.618) % 1) * 4.4,
    z: -1.6 + ((i * 0.382 + 0.2) % 1) * 4.6,
    y: 0.8 + ((i * 0.29) % 1) * 1.1,
    phase: i * 1.3,
    scale: 0.65 + (i % 5) * 0.18,
  }));
  for (let i = 0; i < MAX_MOTES; i += 1) moteMesh.setMatrixAt(i, _zeroMat);
  moteMesh.instanceMatrix.needsUpdate = true;
  rootGroup.add(moteMesh);

  const MAX_DEBRIS = 40;
  const debrisGeo = trackGeo(new THREE.BoxGeometry(0.055, 0.008, 0.032));
  const debrisMat = trackMat(new THREE.MeshStandardMaterial({ color: '#7a6342', roughness: 0.88 }));
  jellySpring.injectMaterial(debrisMat, { cacheTag: 'gp-surface-debris-v3' });
  const debrisMesh = new THREE.InstancedMesh(debrisGeo, debrisMat, MAX_DEBRIS);
  debrisMesh.renderOrder = 4;
  debrisMesh.frustumCulled = false;
  const debrisSlots = Array.from({ length: MAX_DEBRIS }, (_, i) => ({
    x: 0.3 + Math.cos(i * 1.1) * (0.8 + (i % 7) * 0.26),
    z: -0.2 + Math.sin(i * 1.1) * (0.8 + (i % 7) * 0.26),
    yaw: i * 0.9,
    phase: i * 0.7,
    scale: 0.65 + (i % 4) * 0.28,
  }));
  for (let i = 0; i < MAX_DEBRIS; i += 1) debrisMesh.setMatrixAt(i, _zeroMat);
  debrisMesh.instanceMatrix.needsUpdate = true;
  rootGroup.add(debrisMesh);

  function spawnClodWave(fromIdx, toIdx) {
    for (let i = fromIdx; i < toIdx && i < MAX_CLODS; i += 1) {
      const c = clodSlots[i];
      const ang = (i / MAX_CLODS) * Math.PI * 2 + Math.random() * 0.55;
      const rad = 1.05 + Math.random() * 0.52;
      const spd = 0.85 + Math.random() * 1.65;
      c.alive = true;
      c.x = ISLAND_PEAK_CENTER.x + Math.cos(ang) * rad;
      c.z = ISLAND_PEAK_CENTER.z + Math.sin(ang) * rad;
      c.y = evalRawTerrainY(c.x, c.z) + 0.12;
      c.vx = Math.cos(ang) * spd;
      c.vy = 1.65 + Math.random() * 1.95;
      c.vz = Math.sin(ang) * spd;
      c.rx = Math.random() * 6;
      c.ry = Math.random() * 6;
      c.scale = 0.58 + Math.random() * 1.05;
      c.age = 0;
    }
  }

  function emitSiltPuffs(count) {
    const lim = SLICE_HALF - 0.42;
    for (let i = 0; i < count; i += 1) {
      const s = siltSlots[siltCursor];
      siltCursor = (siltCursor + 1) % MAX_SILT;
      // 仅向切片左前开阔水域扇形翻涌扩散，严防泥沙飞出切片边界污染宣纸背景
      const ang = Math.PI * 0.52 + Math.random() * Math.PI * 0.92;
      const rad = 0.85 + Math.random() * 1.45;
      const sx = clamp(ISLAND_PEAK_CENTER.x + Math.cos(ang) * rad, -lim, lim);
      const sz = clamp(ISLAND_PEAK_CENTER.z + Math.sin(ang) * rad, -lim, lim);
      const floor = evalRawTerrainY(sx, sz);
      if (floor > 2.08) continue;
      s.alive = true;
      s.x = sx;
      s.z = sz;
      s.y = Math.min(floor + 0.14 + Math.random() * 0.24, 2.02);
      s.vx = Math.cos(ang) * (0.22 + Math.random() * 0.42);
      s.vy = 0.05 + Math.random() * 0.14;
      s.vz = Math.sin(ang) * (0.22 + Math.random() * 0.42);
      s.rot = Math.random() * Math.PI * 2;
      s.rotVel = (Math.random() > 0.5 ? 1 : -1) * (0.25 + Math.random() * 0.65);
      s.age = 0;
      s.maxAge = 3.2 + Math.random() * 2.4;
      s.baseSize = 0.34 + Math.random() * 0.18;
      s.maxSize = 0.84 + Math.random() * 0.42;
    }
  }

  function triggerCoastShockwave(water, strength = 0.11) {
    if (!water) return;
    // 环岛 8 点同时向高清高度场注波，推出震撼环形冲击波
    for (let k = 0; k < 8; k += 1) {
      const ang = Math.PI * 0.35 + (k / 7) * Math.PI * 1.05;
      const rx = ISLAND_PEAK_CENTER.x + Math.cos(ang) * 1.92;
      const rz = ISLAND_PEAK_CENTER.z + Math.sin(ang) * 1.85;
      water.disturb(rx, rz, strength, k % 2 === 0 ? 4 : 0, k % 2 === 0);
    }
  }

  // =========================================================================
  // 7. 连续参数 tau ∈ [0, 1] 可逆 8 秒唤醒 / 5 秒复眠状态机（任意中途切换零瞬移）
  // =========================================================================
  let state = 'SLEEPING'; // 'SLEEPING' | 'WAKING' | 'AWAKE_IDLE' | 'SETTLING'
  let tau = 0;
  let wakeCurveBlend = 0;
  let milestoneWave1 = false;
  let milestoneWave2 = false;
  let milestoneShatter = false;
  let milestoneClods2 = false;
  let milestoneGullsBack = false;
  let siltEmitAcc = 0;
  let turbidityCur = 0;

  let blinkTimer = 3.2;
  let blinkElapsed = -1;
  let lookTargetYaw = 0;
  let lookCurrentYaw = 0;
  let lookTimer = 2.8;
  let waveTimer = 5.2;
  let waveElapsed = -1;
  let waveSide = 1;

  const crabWorldPos = new THREE.Vector3(restX, baseRestY + 0.5, restZ);
  const crownPivotCenter = new THREE.Vector3(ISLAND_PEAK_CENTER.x, 2.55, ISLAND_PEAK_CENTER.z);
  const _crownEuler = new THREE.Euler(0, 0, 0, 'XYZ');
  const _crownRotOffset = new THREE.Vector3();

  function easeOutBack(x) {
    const c1 = 1.42;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
  }

  function applyPose(curTau, dt, elapsedSec) {
    const fullyHidden = state === 'SLEEPING' && curTau < 0.002;
    bodyPivot.visible = !fullyHidden;

    // 前震 (0–22%) → 错峰展足破土掀山 (22–72%) → 弹性站稳 (72–100%)，双曲线经 wakeCurveBlend 平滑混合杜绝中途反转瞬移
    const unfold01 = smoothstep(0.18, 0.72, curTau);
    const liftProgress = clamp((curTau - 0.22) / 0.56, 0, 1);
    const smoothLift = liftProgress * liftProgress * (3 - 2 * liftProgress);
    const liftCurve = lerp(smoothLift, easeOutBack(liftProgress), wakeCurveBlend);
    const awakeWeight = smoothstep(0.68, 0.96, curTau);

    // 0–22% 前震期间高频 18Hz 岛体微抖
    const preTremor =
      state === 'WAKING' && curTau < 0.26
        ? Math.sin(elapsedSec * Math.PI * 2 * 18.0) * 0.016 * smoothstep(0.0, 0.05, curTau) * (1 - smoothstep(0.18, 0.26, curTau))
        : 0;

    const breathY = awakeWeight * Math.sin(elapsedSec * 0.28 * Math.PI * 2) * 0.022;
    const tiltBreath = awakeWeight * Math.sin(elapsedSec * 0.28 * Math.PI * 2 + 0.7) * 0.014;
    const riseY = liftCurve * 0.88;
    const forwardX = Math.sin(CRAB_YAW) * 0.22 * liftCurve;
    const forwardZ = Math.cos(CRAB_YAW) * 0.22 * liftCurve;

    if (!fullyHidden) {
      const emergeScale = lerp(0.50, CRAB_WORLD_SCALE, smoothstep(0.08, 0.42, curTau));
      bodyPivot.position.set(
        restX + forwardX + preTremor,
        baseRestY + riseY + breathY,
        restZ + forwardZ - preTremor * 0.7,
      );
      bodyPivot.scale.setScalar(emergeScale);
      bodyPivot.rotation.set(tiltBreath, CRAB_YAW + liftCurve * 0.04, tiltBreath * 0.6);
      crabWorldPos.set(restX + forwardX, baseRestY + riseY + 0.40, restZ + forwardZ);
    }

    // 绕山峰中心精准枢轴顶起三合一山帽（+1.42u，显露厚实三层岩土断面、穹顶底面与下方暗湿深坑，且绝不遮挡蟹眉与双柄眼）
    const crownLift = liftCurve * 1.42 + breathY;
    const crx = liftCurve * -0.075 + tiltBreath * 0.6;
    const cry = liftCurve * 0.06;
    const crz = liftCurve * 0.068 - tiltBreath * 0.4;
    _crownEuler.set(crx, cry, crz);
    _crownRotOffset.copy(crownPivotCenter).applyEuler(_crownEuler);
    terrain.crownGroup.rotation.copy(_crownEuler);
    terrain.crownGroup.position.set(
      crownPivotCenter.x - _crownRotOffset.x - liftCurve * 0.08 + preTremor * 0.9,
      crownPivotCenter.y - _crownRotOffset.y + crownLift,
      crownPivotCenter.z - _crownRotOffset.z - liftCurve * 0.08 - preTremor * 0.7,
    );

    // 深坑腹底暗红戏剧补光同步起伏
    if (stage?.lights?.crabUnderLight) {
      stage.lights.crabUnderLight.intensity = curTau > 0.08 ? lerp(0.0001, 0.95, smoothstep(0.18, 0.78, curTau)) : 0.0001;
      stage.lights.crabUnderLight.position.set(restX + forwardX * 0.5, baseRestY + riseY * 0.5 + 0.12, restZ + forwardZ * 0.5);
    }

    if (fullyHidden) return;

    // 柄眼竖起略前探 + 自然眨眼 (0.16s) + 清醒左右张望 (±22°)
    const eyeUp = smoothstep(0.42, 0.74, curTau);
    let eyelidScaleY = 0.14;
    if (blinkElapsed >= 0) {
      const bp = blinkElapsed / 0.16;
      eyelidScaleY = bp < 0.5 ? lerp(0.14, 1.04, bp * 2) : lerp(1.04, 0.14, (bp - 0.5) * 2);
    }
    lookCurrentYaw = lerp(lookCurrentYaw, awakeWeight > 0.5 ? lookTargetYaw : 0, 1 - Math.exp(-dt * 4.5));
    for (let i = 0; i < eyeStalks.length; i += 1) {
      const es = eyeStalks[i];
      es.pivot.rotation.x = lerp(1.38, 0.24, eyeUp);
      es.pivot.rotation.z = es.side * lerp(0.45, -0.22, eyeUp);
      es.lookPivot.rotation.y = lookCurrentYaw;
      es.eyelidTop.scale.y = eyelidScaleY;
    }

    // 前额一对弯触角二阶滞后优雅飘动
    for (let i = 0; i < antennae.length; i += 1) {
      const ant = antennae[i];
      const tgtYaw = Math.sin(elapsedSec * 2.1 + i * 1.4) * 0.12 + lookCurrentYaw * 0.35;
      const tgtPitch = Math.cos(elapsedSec * 1.6 + i) * 0.10;
      ant.lagYaw = lerp(ant.lagYaw, tgtYaw, 1 - Math.exp(-dt * 6.5));
      ant.lagPitch = lerp(ant.lagPitch, tgtPitch, 1 - Math.exp(-dt * 6.5));
      ant.pivot.rotation.set(lerp(0.85, ant.lagPitch, eyeUp), ant.lagYaw, 0);
    }

    // 口器轻动
    for (let i = 0; i < mouthParts.length; i += 1) {
      const mp = mouthParts[i];
      mp.mesh.rotation.y = mp.side * (0.08 + awakeWeight * (0.12 + 0.10 * Math.sin(elapsedSec * 3.0 + i)));
    }

    // 锯齿双大螯周期性开合与挥动
    const clawUp = smoothstep(0.32, 0.78, curTau);
    for (let i = 0; i < pincers.length; i += 1) {
      const p = pincers[i];
      let waveBoost = 0;
      let dactylOpen = 0.14 + awakeWeight * (0.18 + 0.16 * Math.sin((elapsedSec * Math.PI * 2) / 3.6 + i * 0.8));
      if (waveElapsed >= 0 && p.side === waveSide) {
        const wp = waveElapsed / 1.5;
        const env = Math.sin(clamp(wp, 0, 1) * Math.PI);
        waveBoost = env * (0.46 + 0.18 * Math.sin(wp * Math.PI * 4));
        dactylOpen = 0.16 + env * 0.42;
      }
      p.shoulder.rotation.set(
        lerp(0.50, -0.10 - waveBoost * 0.42, clawUp),
        p.side * lerp(-0.88, 0.22, clawUp),
        p.side * lerp(-0.58, 0.14 + waveBoost * 0.24, clawUp),
      );
      p.elbow.rotation.set(
        lerp(0.28, -0.10, clawUp),
        p.side * lerp(0.82, -0.52, clawUp),
        p.side * lerp(-0.32, 0.05, clawUp),
      );
      p.dactylPivot.rotation.x = -dactylOpen;
    }

    // 八条三段曲线长足按 0.12s 错峰抽出撑地，撑开震撼大跨度拱门
    for (let i = 0; i < legs.length; i += 1) {
      const l = legs[i];
      const delay = l.staggerOrder * 0.048;
      const localU = clamp((unfold01 - delay) / Math.max(0.28, 1 - 7 * 0.048), 0, 1);
      const easeU = localU * localU * (3 - 2 * localU);

      const stancePhase = l.idx * 0.58 + (l.side > 0 ? 0 : Math.PI);
      const heightStagger = Math.sin(stancePhase) * 0.09;
      const microStep = awakeWeight * Math.max(0, Math.sin(elapsedSec * 0.72 + stancePhase) - 0.80) * 0.58;

      l.coxa.rotation.y = l.baseYaw + Math.sin(elapsedSec * 0.45 + stancePhase) * 0.03 * awakeWeight;
      l.coxa.rotation.z = l.side * (lerp(-0.62, 0.36 + heightStagger, easeU) + microStep * 0.22);
      l.knee.rotation.z = l.side * lerp(-1.82, -1.24 - heightStagger * 0.45, easeU);
      l.ankle.rotation.z = l.side * lerp(-0.98, -0.66, easeU);
    }
  }

  function toggleWake(water) {
    if (state === 'SLEEPING' || state === 'SETTLING') {
      const wasSettling = state === 'SETTLING';
      state = 'WAKING';
      // 保留当前 tau 平滑续升；若从复眠中途反悔切回唤醒，强制重刷栈桥解体与海鸥惊飞里程碑
      milestoneWave1 = tau > 0.06;
      milestoneWave2 = tau > 0.18;
      milestoneShatter = wasSettling ? false : tau > 0.30;
      milestoneClods2 = tau > 0.36;
      onStateChange?.(true, state);
      onMilestone?.('rumble');
      stage?.addCameraShake?.(0.045);
      jellySpring.addShearImpulse(0.95, -0.78);
      jellySpring.addVerticalBounce(-0.65);
      if (tau < 0.05) {
        triggerCoastShockwave(water, 0.09);
      }
      return true;
    }
    // 任意时刻反转复眠：不重置 tau，直接沿 -1/5.0 平滑归位
    state = 'SETTLING';
    milestoneGullsBack = false;
    onStateChange?.(false, state);
    onMilestone?.('settle');
    islandProps?.pier?.reassemble?.();
    return false;
  }

  function updateParticles(dt, snap, water, elapsedSec) {
    // 1. 64 枚山缘崩落碎石（入水砸出清晰波纹与小水花）
    for (let i = 0; i < MAX_CLODS; i += 1) {
      const c = clodSlots[i];
      if (!c.alive) continue;
      c.age += dt;
      c.vy -= 7.8 * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.z += c.vz * dt;
      c.rx += dt * 5.2;
      c.ry += dt * 4.4;
      const floor = evalBaseTerrainY(c.x, c.z) - 0.04;
      const surf = water ? water.sampleWaterSurfaceY(c.x, c.z) : snap.tideY;
      if (c.y <= surf && c.y > floor + 0.05 && c.age > 0.12 && c.vy < -0.5) {
        water?.disturb?.(c.x, c.z, 0.028, 2, false);
        c.vy *= 0.45;
      }
      if (c.y <= floor || c.age > 2.6) {
        c.alive = false;
        clodMesh.setMatrixAt(i, _zeroMat);
        continue;
      }
      _dummy.position.set(c.x, c.y, c.z);
      _dummy.rotation.set(c.rx, c.ry, 0);
      _dummy.scale.setScalar(c.scale * (1 - c.age * 0.24));
      _dummy.updateMatrix();
      clodMesh.setMatrixAt(i, _dummy.matrix);
    }
    clodMesh.instanceMatrix.needsUpdate = true;

    // 2. 160 颗旋转升腾泥沙柔雾
    siltMat.uniforms.uCameraZoom.value = stage?.orbit?.zoom || 1.0;
    siltMat.uniforms.uPixelRatio.value = stage?.getCurrentDpr?.() || 1.0;
    for (let i = 0; i < MAX_SILT; i += 1) {
      const s = siltSlots[i];
      if (!s.alive) {
        siltAlphaArr[i] = 0;
        continue;
      }
      s.age += dt;
      if (s.age >= s.maxAge) {
        s.alive = false;
        siltAlphaArr[i] = 0;
        continue;
      }
      const p = s.age / s.maxAge;
      const lim = SLICE_HALF - 0.36;
      s.x = clamp(s.x + s.vx * dt * (1 - p * 0.65), -lim, lim);
      s.y = Math.min(snap.tideY - 0.05, s.y + s.vy * dt);
      s.z = clamp(s.z + s.vz * dt * (1 - p * 0.65), -lim, lim);
      s.rot += s.rotVel * dt;
      siltPosArr[i * 3] = s.x;
      siltPosArr[i * 3 + 1] = s.y;
      siltPosArr[i * 3 + 2] = s.z;
      siltSizeArr[i] = lerp(s.baseSize, s.maxSize, Math.sqrt(p));
      const fadeIn = smoothstep(0.0, 0.14, p);
      const fadeOut = 1 - smoothstep(0.55, 1.0, p);
      siltAlphaArr[i] = fadeIn * fadeOut * 0.58 * Math.max(0.32, turbidityCur);
      siltRotArr[i] = s.rot;
    }
    siltPosAttr.needsUpdate = true;
    siltSizeAttr.needsUpdate = true;
    siltAlphaAttr.needsUpdate = true;
    siltRotAttr.needsUpdate = true;

    // 3. 60 颗悬浮泥沙微尘 + 40 片水面漂浮碎屑（随全局浑浊度显隐）
    const visFactor = smoothstep(0.06, 0.45, turbidityCur);
    moteMesh.visible = visFactor > 0.01;
    debrisMesh.visible = visFactor > 0.01;
    if (visFactor > 0.01) {
      for (let i = 0; i < MAX_MOTES; i += 1) {
        const m = moteSlots[i];
        const floor = evalRawTerrainY(m.x, m.z) + 0.08;
        const ceil = snap.tideY - 0.08;
        if (ceil <= floor + 0.06) {
          moteMesh.setMatrixAt(i, _zeroMat);
          continue;
        }
        const my = lerp(floor, ceil, 0.5 + 0.42 * Math.sin(elapsedSec * 0.55 + m.phase));
        _dummy.position.set(m.x + Math.sin(elapsedSec * 0.4 + m.phase) * 0.12, my, m.z + Math.cos(elapsedSec * 0.35 + m.phase) * 0.12);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.setScalar(m.scale * visFactor);
        _dummy.updateMatrix();
        moteMesh.setMatrixAt(i, _dummy.matrix);
      }
      moteMesh.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < MAX_DEBRIS; i += 1) {
        const d = debrisSlots[i];
        const floor = evalRawTerrainY(d.x, d.z);
        const wy = water ? water.sampleWaterSurfaceY(d.x, d.z) : snap.tideY;
        if (wy - floor < 0.06) {
          debrisMesh.setMatrixAt(i, _zeroMat);
          continue;
        }
        _dummy.position.set(
          d.x + Math.sin(elapsedSec * 0.25 + d.phase) * 0.15,
          wy + 0.008,
          d.z + Math.cos(elapsedSec * 0.22 + d.phase) * 0.15,
        );
        _dummy.rotation.set(0, d.yaw + elapsedSec * 0.25, Math.sin(elapsedSec * 2.2 + d.phase) * 0.14);
        _dummy.scale.setScalar(d.scale * visFactor);
        _dummy.updateMatrix();
        debrisMesh.setMatrixAt(i, _dummy.matrix);
      }
      debrisMesh.instanceMatrix.needsUpdate = true;
    }
  }

  function update(dt, snap, water, elapsedSec) {
    wakeCurveBlend = lerp(wakeCurveBlend, state === 'WAKING' ? 1 : 0, 1 - Math.exp(-dt * 4.5));

    if (state === 'SLEEPING') {
      tau = Math.max(0, tau - dt * 2.0);
      turbidityCur = Math.max(0, turbidityCur - dt / 2.2);
      if (turbidityCur < 0.001) turbidityCur = 0;
      lightingState.setTurbidity(turbidityCur);
      applyPose(tau, dt, elapsedSec);
    } else if (state === 'WAKING') {
      // 8.0 秒舒展推进：前震双冲击 → 破土炸桥落水起波 → 泥雾全池浑浊 → 霸气立身
      tau = Math.min(1, tau + dt / 8.0);

      if (!milestoneWave1 && tau >= 0.02) {
        milestoneWave1 = true;
        spawnClodWave(0, 24);
        triggerCoastShockwave(water, 0.10);
        stage?.addCameraShake?.(0.055);
        emitSiltPuffs(24);
      }
      if (!milestoneWave2 && tau >= 0.14) {
        milestoneWave2 = true;
        triggerCoastShockwave(water, 0.12);
        stage?.addCameraShake?.(0.068);
        jellySpring.addShearImpulse(-0.78, 0.68);
        emitSiltPuffs(36);
      }
      if (!milestoneShatter && tau >= 0.28) {
        milestoneShatter = true;
        islandProps?.pier?.shatter?.(ISLAND_PEAK_CENTER.x, ISLAND_PEAK_CENTER.z, water);
        islandProps?.seagulls?.scatter?.();
        jellySpring.addVerticalBounce(0.72);
        stage?.addCameraShake?.(0.082);
        onMilestone?.('shatter');
      }
      if (!milestoneClods2 && tau >= 0.34) {
        milestoneClods2 = true;
        spawnClodWave(24, MAX_CLODS);
        emitSiltPuffs(48);
      }

      // 连续发射泥沙柔雾直至峰值 260+ 混合粒子
      if (tau > 0.04 && tau < 0.86) {
        siltEmitAcc += dt * 36.0;
        const nEmit = Math.floor(siltEmitAcc);
        if (nEmit > 0) {
          siltEmitAcc -= nEmit;
          emitSiltPuffs(nEmit);
        }
      }

      // 4.4s–6.4s 全池快速过渡为厚重褐绿浑浊态（0 → 0.92）
      const targetTurb = smoothstep(0.10, 0.78, tau) * 0.92;
      turbidityCur = Math.max(turbidityCur, lerp(turbidityCur, targetTurb, 1 - Math.exp(-dt * 3.5)));
      lightingState.setTurbidity(turbidityCur);

      if (tau > 0.65 && tau < 0.70 && blinkElapsed < 0) blinkElapsed = 0;

      applyPose(tau, dt, elapsedSec);

      if (tau >= 1.0) {
        state = 'AWAKE_IDLE';
        onMilestone?.('awake');
      }
    } else if (state === 'AWAKE_IDLE') {
      // 保持鲜明浑浊褐绿态（0.76）与少量缓升余雾，突显醒来后的环境反差
      turbidityCur = lerp(turbidityCur, 0.76, 1 - Math.exp(-dt * 0.6));
      lightingState.setTurbidity(turbidityCur);

      siltEmitAcc += dt * 6.0;
      if (siltEmitAcc >= 1) {
        siltEmitAcc -= 1;
        emitSiltPuffs(1);
      }

      // 周期性自然眨眼（2.8–5.5s）
      blinkTimer -= dt;
      if (blinkTimer <= 0 && blinkElapsed < 0) {
        blinkElapsed = 0;
        blinkTimer = 2.8 + Math.random() * 2.7;
      }
      // 清醒时清漆圆眼左右悠闲张望（±22°，到位停顿 0.8–1.8s）
      lookTimer -= dt;
      if (lookTimer <= 0) {
        lookTargetYaw = (Math.random() - 0.5) * 0.76;
        lookTimer = 1.6 + Math.random() * 2.2;
      }
      // 偶发挥动单只大螯
      waveTimer -= dt;
      if (waveTimer <= 0 && waveElapsed < 0) {
        waveElapsed = 0;
        waveSide = Math.random() > 0.5 ? 1 : -1;
        waveTimer = 5.4 + Math.random() * 3.2;
      }

      applyPose(1.0, dt, elapsedSec);
    } else if (state === 'SETTLING') {
      // 5.0 秒平滑复眠：收足、严丝合缝盖帽、栈桥复位、加速平息余波并令浊水在 3.8 秒内恢复晶莹澄澈
      tau = Math.max(0, tau - dt / 5.0);
      const targetClearTurb = smoothstep(0.18, 0.92, tau) * 0.72;
      turbidityCur = lerp(turbidityCur, targetClearTurb, 1 - Math.exp(-dt * 2.8));
      if (tau < 0.12 && turbidityCur < 0.004) turbidityCur = 0;
      lightingState.setTurbidity(turbidityCur);
      water?.calmWaves?.(dt, lerp(1.6, 0.6, tau));

      if (!milestoneGullsBack && tau <= 0.35) {
        milestoneGullsBack = true;
        islandProps?.seagulls?.returnHome?.();
      }

      applyPose(tau, dt, elapsedSec);

      if (tau <= 0.001) {
        state = 'SLEEPING';
        tau = 0;
        turbidityCur = 0;
        lightingState.setTurbidity(0);
        applyPose(0, dt, elapsedSec);
        jellySpring.addVerticalBounce(-0.28);
        onMilestone?.('asleep');
      }
    }

    if (blinkElapsed >= 0) {
      blinkElapsed += dt;
      if (blinkElapsed > 0.16) blinkElapsed = -1;
    }
    if (waveElapsed >= 0) {
      waveElapsed += dt;
      if (waveElapsed > 1.5) waveElapsed = -1;
    }

    updateParticles(dt, snap, water, elapsedSec);
  }

  /** 唤醒态下支持点击巨蟹本体聚焦弹出 No.09 博物小卡 */
  const _defPos = new THREE.Vector3();
  function pickCrab(ray) {
    if (tau < 0.35) return null;
    jellySpring.deformPointCPU(crabWorldPos, _defPos);
    if (ray.distanceSqToPoint(_defPos) <= 1.15 * 1.15) {
      return {
        ...GIANT_CRAB_META,
        zoom: 1.55,
        worldPos: crabWorldPos.clone(),
        getWorldPos: () => crabWorldPos,
        isAlive: () => tau >= 0.25,
      };
    }
    return null;
  }

  function reset() {
    state = 'SLEEPING';
    tau = 0;
    wakeCurveBlend = 0;
    turbidityCur = 0;
    blinkElapsed = -1;
    waveElapsed = -1;
    lookTargetYaw = 0;
    lookCurrentYaw = 0;
    lightingState.setTurbidity(0);
    applyPose(0, 0.016, 0);
    for (let i = 0; i < MAX_CLODS; i += 1) {
      clodSlots[i].alive = false;
      clodMesh.setMatrixAt(i, _zeroMat);
    }
    for (let i = 0; i < MAX_SILT; i += 1) {
      siltSlots[i].alive = false;
      siltAlphaArr[i] = 0;
    }
    clodMesh.instanceMatrix.needsUpdate = true;
    siltAlphaAttr.needsUpdate = true;
    moteMesh.visible = false;
    debrisMesh.visible = false;
    onStateChange?.(false, state);
  }

  function dispose() {
    clodMesh.dispose();
    moteMesh.dispose();
    debrisMesh.dispose();
    for (let i = 0; i < disposables.length; i += 1) {
      disposables[i].dispose?.();
    }
  }

  applyPose(0, 0.016, 0);

  return {
    group: rootGroup,
    warmupObjects: [rootGroup, bodyPivot, clodMesh, siltPoints, moteMesh, debrisMesh],
    getState: () => state,
    pickCrab,
    toggleWake,
    update,
    reset,
    dispose,
  };
}
