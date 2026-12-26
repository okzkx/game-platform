/**
 * L2 4 款 26+ 部件精雕卡丁车、Q 版动态车手、无敌星流动彩虹材质与 3D 选车台工厂
 * 职责边界：严格禁止单盒拼凑与高耗 transmission；镜像部件统一经 mergeStaticParts 负行列式自动翻绕序。
 */
import * as THREE from 'three';
import {
  configureAdditiveAlphaSafe,
  createRoundedBoxGeometry,
  mergeStaticParts,
} from './mathSpline.js';
import { WHEEL_RADIUS } from './kartPhysics.js';

/** 4 款差异化原型卡丁车配置（8 辆参赛车 = 4 车型 × 2 涂装） */
export const KART_ARCHETYPES = [
  {
    id: 'blaze_shark',
    name: '烈焰鲨 · Blaze Shark',
    shortName: '烈焰鲨',
    tagline: '均衡全能 · 楔形鲨鳍与犀利入弯',
    stats: { topSpeed: 7, accel: 7, drift: 7, handling: 7 },
    primary: { main: 0xe23a34, sub: 0xf5f2ea, accent: 0xf2b632, suit: 0xd9342e, helmet: 0xf5f2ea },
    aiAlt: { main: 0x1f3a8a, sub: 0xf5f2ea, accent: 0xf2b632, suit: 0x1e3882, helmet: 0xf2b632 },
    aiName: '海神蓝鲨',
  },
  {
    id: 'surf_rider',
    name: '碧浪冲浪者 · Surf Rider',
    shortName: '碧浪冲浪者',
    tagline: '漂移大师 · 弧形尾翼与斜背冲浪板',
    stats: { topSpeed: 6, accel: 7, drift: 9, handling: 6 },
    primary: { main: 0x19b5a8, sub: 0xff7a4d, accent: 0xf4ead2, suit: 0x169c91, helmet: 0xff7a4d },
    aiAlt: { main: 0xf6d33c, sub: 0x19b5a8, accent: 0xf4ead2, suit: 0xe6be25, helmet: 0x19b5a8 },
    aiName: '柠檬浪客',
  },
  {
    id: 'thunder_rhino',
    name: '雷霆犀牛 · Thunder Rhino',
    shortName: '雷霆犀牛',
    tagline: '极速重甲 · 犀角推杆与超大后胎',
    stats: { topSpeed: 10, accel: 6, drift: 5, handling: 7 },
    primary: { main: 0x3f6b3a, sub: 0xf4c21b, accent: 0x22252b, suit: 0x365b32, helmet: 0xf4c21b },
    aiAlt: { main: 0xe8642a, sub: 0x22252b, accent: 0xf4c21b, suit: 0xcf5520, helmet: 0x22252b },
    aiName: '熔岩猛犀',
  },
  {
    id: 'neon_firefly',
    name: '霓虹萤火 · Neon Firefly',
    shortName: '霓虹萤火',
    tagline: '闪电加速 · 镂空管架与萤火天线',
    stats: { topSpeed: 5, accel: 9, drift: 6, handling: 8 },
    primary: { main: 0x7b3fe4, sub: 0x2de2e6, accent: 0xff3898, suit: 0x6930cc, helmet: 0x2de2e6 },
    aiAlt: { main: 0xff8fc0, sub: 0xf5f2ea, accent: 0x2de2e6, suit: 0xe874a8, helmet: 0xf5f2ea },
    aiName: '樱粉萤火',
  },
];

/** 构造辅助变换矩阵（供静态部件与负行列式镜像部件合批） */
function makeMat4(pos, rot = [0, 0, 0], scale = [1, 1, 1]) {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2]));
  m.compose(
    new THREE.Vector3(pos[0], pos[1], pos[2]),
    q,
    new THREE.Vector3(scale[0], scale[1], scale[2]),
  );
  return m;
}

/** 为车漆材质注入无敌星流动彩虹自发光 Shader（保留 35% 原漆 + 菲涅耳彩虹高光边） */
function attachStarRainbowShader(mat, uniformHolder) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uStarMix = uniformHolder.uStarMix;
    shader.uniforms.uStarTime = uniformHolder.uStarTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vStarWorldPos;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vStarWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uStarMix;
         uniform float uStarTime;
         varying vec3 vStarWorldPos;
         vec3 starHsv(float h) {
           vec3 k = vec3(1.0, 2.0 / 3.0, 1.0 / 3.0);
           vec3 p = abs(fract(vec3(h) + k) * 6.0 - 3.0);
           return mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), 0.86);
         }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         if (uStarMix > 0.005) {
           float hue = fract(uStarTime * 0.95 + vStarWorldPos.y * 0.45 + vStarWorldPos.z * 0.08 + vStarWorldPos.x * 0.05);
           vec3 rainbow = starHsv(hue);
           float fres = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))), 2.0);
           diffuseColor.rgb = mix(diffuseColor.rgb, rainbow, uStarMix * 0.65);
           totalEmissiveRadiance += rainbow * uStarMix * (0.45 + fres * 1.45);
         }`,
      );
  };
  mat.customProgramCacheKey = () => 'tkr_star_rainbow_v1';
  return mat;
}

/** 构造带胎侧圆润鼓包的 Lathe 车轮几何（半径 0.24，轮宽 0.28） */
function createTireGeometry(radius = WHEEL_RADIUS, width = 0.28) {
  const hw = width * 0.5;
  const rimR = radius * 0.58;
  const pts = [
    new THREE.Vector2(rimR, -hw * 0.85),
    new THREE.Vector2(radius * 0.9, -hw),
    new THREE.Vector2(radius, -hw * 0.72),
    new THREE.Vector2(radius, hw * 0.72),
    new THREE.Vector2(radius * 0.9, hw),
    new THREE.Vector2(rimR, hw * 0.85),
  ];
  const geo = new THREE.LatheGeometry(pts, 24);
  geo.rotateZ(Math.PI / 2);
  return geo;
}

/** 构造单只 5 辐轮毂 + 轮毂盖 + 刹车盘组合网格 */
function createWheelAssembly(tireGeo, tireMat, chromeMat, accentColor, scaleRear = 1.0) {
  const spinNode = new THREE.Group();
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  spinNode.add(tire);

  const rimGeo = new THREE.CylinderGeometry(WHEEL_RADIUS * 0.62, WHEEL_RADIUS * 0.62, 0.24, 20);
  rimGeo.rotateZ(Math.PI / 2);
  const rim = new THREE.Mesh(rimGeo, chromeMat);
  spinNode.add(rim);

  // 5 根立体轮辐与彩色中心锁帽（滚动时肉眼可验真实旋转无打滑）
  const spokeGeo = new THREE.BoxGeometry(0.27, WHEEL_RADIUS * 1.08, 0.045);
  const accentMat = new THREE.MeshStandardMaterial({ color: accentColor, roughness: 0.35, metalness: 0.45 });
  for (let i = 0; i < 5; i++) {
    const sp = new THREE.Mesh(spokeGeo, i === 0 ? accentMat : chromeMat);
    sp.rotation.x = (i / 5) * Math.PI;
    spinNode.add(sp);
  }

  const capGeo = new THREE.CylinderGeometry(0.065, 0.065, 0.30, 14);
  capGeo.rotateZ(Math.PI / 2);
  spinNode.add(new THREE.Mesh(capGeo, accentMat));

  if (scaleRear !== 1.0) {
    spinNode.scale.set(1.12, scaleRear, scaleRear);
  }
  return spinNode;
}

/**
 * 构建单辆 26+ 部件精雕卡丁车 + 动态 Q 版车手
 */
function buildSculptedKart(archetypeIdx, liveryVariant, textures) {
  const arch = KART_ARCHETYPES[archetypeIdx];
  const pal = liveryVariant === 1 ? arch.aiAlt : arch.primary;
  const root = new THREE.Group();

  const starUniforms = {
    uStarMix: { value: 0.0 },
    uStarTime: { value: 0.0 },
  };

  // 清漆烤漆车身主材质（1.0 clearcoat + 离线 PMREM，禁用 transmission）
  const bodyPaintMat = attachStarRainbowShader(
    new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.30,
      metalness: 0.16,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.15,
    }),
    starUniforms,
  );
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe4e9f2,
    metalness: 0.92,
    roughness: 0.18,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x262a33,
    metalness: 0.55,
    roughness: 0.48,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x1c1d21,
    roughness: 0.92,
    metalness: 0.04,
  });

  // 1. 静态车身多部件合批（底盘、鼻锥、左右镜像侧箱、前/后保险杠、座椅、头枕、引擎缸体、后翼+镜像端板、防滚架、车型专属件）
  const paintParts = [];
  const metalParts = [];

  // 底盘地板与中央脊梁
  paintParts.push({
    geometry: createRoundedBoxGeometry(1.14, 0.16, 2.38, 0.045),
    matrix: makeMat4([0, 0.25, 0.02]),
    color: pal.accent === 0x22252b ? 0x22252b : 0x2d323e,
  });
  // 流线前鼻锥（按车型微调宽度与坡度）
  const noseW = archetypeIdx === 2 ? 0.88 : archetypeIdx === 3 ? 0.58 : 0.72;
  paintParts.push({
    geometry: createRoundedBoxGeometry(noseW, 0.34, 1.08, 0.07),
    matrix: makeMat4([0, 0.42, 0.78], [0.16, 0, 0]),
    color: pal.main,
  });
  paintParts.push({
    geometry: createRoundedBoxGeometry(noseW * 0.62, 0.14, 0.72, 0.04),
    matrix: makeMat4([0, 0.57, 0.68], [0.14, 0, 0]),
    color: pal.sub,
  });
  // 前扰流翼与左右镜像端板（右侧用 scale.x = -1 镜像，经 mergeStaticParts 自动翻绕序）
  paintParts.push({
    geometry: createRoundedBoxGeometry(1.48, 0.09, 0.32, 0.03),
    matrix: makeMat4([0, 0.24, 1.24]),
    color: pal.sub,
  });
  const endplateGeo = createRoundedBoxGeometry(0.08, 0.22, 0.36, 0.02);
  paintParts.push({ geometry: endplateGeo, matrix: makeMat4([-0.74, 0.30, 1.24]), color: pal.main });
  paintParts.push({
    geometry: endplateGeo,
    matrix: makeMat4([0.74, 0.30, 1.24], [0, 0, 0], [-1, 1, 1]),
    color: pal.main,
  });

  // 左右镜像侧箱（含导流进气口与装饰条）
  const podW = archetypeIdx === 2 ? 0.42 : archetypeIdx === 3 ? 0.28 : 0.36;
  const podGeo = createRoundedBoxGeometry(podW, 0.32, 1.18, 0.065);
  paintParts.push({ geometry: podGeo, matrix: makeMat4([-0.68, 0.37, 0.02]), color: pal.main });
  paintParts.push({
    geometry: podGeo,
    matrix: makeMat4([0.68, 0.37, 0.02], [0, 0, 0], [-1, 1, 1]),
    color: pal.main,
  });
  const trimGeo = createRoundedBoxGeometry(0.08, 0.12, 0.92, 0.02);
  paintParts.push({ geometry: trimGeo, matrix: makeMat4([-0.68 - podW * 0.45, 0.40, 0.02]), color: pal.sub });
  paintParts.push({
    geometry: trimGeo,
    matrix: makeMat4([0.68 + podW * 0.45, 0.40, 0.02], [0, 0, 0], [-1, 1, 1]),
    color: pal.sub,
  });

  // 前后橡胶防撞保险杠
  paintParts.push({
    geometry: createRoundedBoxGeometry(1.26, 0.14, 0.16, 0.05),
    matrix: makeMat4([0, 0.22, 1.36]),
    color: 0x22252b,
  });
  paintParts.push({
    geometry: createRoundedBoxGeometry(1.36, 0.16, 0.18, 0.05),
    matrix: makeMat4([0, 0.26, -1.24]),
    color: 0x22252b,
  });

  // 赛车桶椅与头枕
  paintParts.push({
    geometry: createRoundedBoxGeometry(0.62, 0.44, 0.14, 0.04),
    matrix: makeMat4([0, 0.60, -0.34], [-0.18, 0, 0]),
    color: 0x232730,
  });
  paintParts.push({
    geometry: createRoundedBoxGeometry(0.42, 0.18, 0.16, 0.05),
    matrix: makeMat4([0, 0.85, -0.39]),
    color: pal.accent,
  });

  // 后置引擎缸体、油箱与进气罩
  paintParts.push({
    geometry: createRoundedBoxGeometry(0.68, 0.38, 0.56, 0.05),
    matrix: makeMat4([0, 0.48, -0.82]),
    color: 0x353b47,
  });
  paintParts.push({
    geometry: new THREE.CylinderGeometry(0.16, 0.19, 0.34, 18),
    matrix: makeMat4([0, 0.72, -0.78], [0.22, 0, 0]),
    color: pal.sub,
  });

  // 后尾翼 + 镜像翼端板 + 双支柱
  const wingY = archetypeIdx === 1 ? 0.96 : 0.90;
  paintParts.push({
    geometry: createRoundedBoxGeometry(1.42, 0.08, 0.34, 0.025),
    matrix: makeMat4([0, wingY, -1.10], [0.14, 0, 0]),
    color: pal.main,
  });
  const rEndGeo = createRoundedBoxGeometry(0.07, 0.26, 0.42, 0.02);
  paintParts.push({ geometry: rEndGeo, matrix: makeMat4([-0.72, wingY - 0.02, -1.10]), color: pal.accent });
  paintParts.push({
    geometry: rEndGeo,
    matrix: makeMat4([0.72, wingY - 0.02, -1.10], [0, 0, 0], [-1, 1, 1]),
    color: pal.accent,
  });
  const strutGeo = createRoundedBoxGeometry(0.06, 0.38, 0.14, 0.015);
  paintParts.push({ geometry: strutGeo, matrix: makeMat4([-0.34, 0.70, -1.04]), color: 0x262a33 });
  paintParts.push({ geometry: strutGeo, matrix: makeMat4([0.34, 0.70, -1.04]), color: 0x262a33 });

  // 金属管件：前后车桥、防滚架、转向柱、双排气管
  const axleGeo = new THREE.CylinderGeometry(0.05, 0.05, 1.54, 12);
  axleGeo.rotateZ(Math.PI / 2);
  metalParts.push({ geometry: axleGeo, matrix: makeMat4([0, WHEEL_RADIUS, 0.86]), color: 0x9aa4b4 });
  metalParts.push({ geometry: axleGeo, matrix: makeMat4([0, WHEEL_RADIUS, -0.82]), color: 0x9aa4b4 });

  // 弯曲防滚架
  const rollCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.34, 0.44, -0.45),
    new THREE.Vector3(-0.28, 0.94, -0.48),
    new THREE.Vector3(0.0, 1.04, -0.48),
    new THREE.Vector3(0.28, 0.94, -0.48),
    new THREE.Vector3(0.34, 0.44, -0.45),
  ]);
  metalParts.push({ geometry: new THREE.TubeGeometry(rollCurve, 16, 0.036, 10, false), color: 0xdce2ec });

  // 双后置排气管（雷霆犀牛为双竖直大烟囱，其余为后掠双出炮筒）
  for (const side of [-1, 1]) {
    if (archetypeIdx === 2) {
      const stack = new THREE.CylinderGeometry(0.08, 0.095, 0.62, 16);
      metalParts.push({ geometry: stack, matrix: makeMat4([side * 0.42, 0.84, -0.92], [-0.12, 0, side * 0.08]), color: 0xd0d6e0 });
    } else {
      const pipe = new THREE.CylinderGeometry(0.068, 0.085, 0.56, 16);
      pipe.rotateX(Math.PI / 2 - 0.22);
      metalParts.push({ geometry: pipe, matrix: makeMat4([side * 0.34, 0.46, -1.16]), color: 0xdce2ec });
    }
  }

  // 4 车型专属辨识件（轮廓一眼可辨）
  if (archetypeIdx === 0) {
    // 烈焰鲨：高耸背鳍 + 侧箱三道鳃纹
    paintParts.push({
      geometry: createRoundedBoxGeometry(0.09, 0.46, 0.62, 0.03),
      matrix: makeMat4([0, 0.96, -0.78], [-0.28, 0, 0]),
      color: pal.main,
    });
    for (let g = 0; g < 3; g++) {
      const gill = createRoundedBoxGeometry(0.05, 0.14, 0.09, 0.015);
      paintParts.push({ geometry: gill, matrix: makeMat4([-0.87, 0.38, 0.24 - g * 0.18]), color: pal.accent });
      paintParts.push({ geometry: gill, matrix: makeMat4([0.87, 0.38, 0.24 - g * 0.18]), color: pal.accent });
    }
  } else if (archetypeIdx === 1) {
    // 碧浪冲浪者：斜背冲浪板
    paintParts.push({
      geometry: createRoundedBoxGeometry(0.42, 0.06, 1.38, 0.03),
      matrix: makeMat4([0.28, 0.88, -0.76], [0.42, 0.18, -0.22]),
      color: pal.sub,
    });
    paintParts.push({
      geometry: createRoundedBoxGeometry(0.10, 0.07, 1.24, 0.02),
      matrix: makeMat4([0.28, 0.89, -0.76], [0.42, 0.18, -0.22]),
      color: pal.accent,
    });
  } else if (archetypeIdx === 2) {
    // 雷霆犀牛：前保险杠双犀角推杆 + 宽体黄黑条
    const horn = new THREE.ConeGeometry(0.09, 0.44, 14);
    paintParts.push({ geometry: horn, matrix: makeMat4([-0.36, 0.46, 1.32], [0.55, 0, 0.16]), color: pal.sub });
    paintParts.push({ geometry: horn, matrix: makeMat4([0.36, 0.46, 1.32], [0.55, 0, -0.16]), color: pal.sub });
  } else {
    // 霓虹萤火：外露双侧管架与后部萤火天线
    const cage = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.56, 0.34, 0.65),
        new THREE.Vector3(-0.62, 0.62, 0.0),
        new THREE.Vector3(-0.52, 0.56, -0.75),
      ]),
      12,
      0.032,
      8,
      false,
    );
    metalParts.push({ geometry: cage, color: pal.sub });
    metalParts.push({ geometry: cage, matrix: makeMat4([0, 0, 0], [0, 0, 0], [-1, 1, 1]), color: pal.sub });
    const antenna = new THREE.CylinderGeometry(0.02, 0.028, 0.68, 10);
    metalParts.push({ geometry: antenna, matrix: makeMat4([0, 1.06, -1.04], [-0.24, 0, 0]), color: 0xdce2ec });
  }

  const chassisBody = new THREE.Mesh(mergeStaticParts(paintParts), bodyPaintMat);
  chassisBody.castShadow = true;
  chassisBody.receiveShadow = true;
  root.add(chassisBody);

  const metalMesh = new THREE.Mesh(mergeStaticParts(metalParts), chromeMat);
  metalMesh.castShadow = true;
  root.add(metalMesh);

  // 2. 独立转向方向盘
  const steerPivot = new THREE.Group();
  steerPivot.position.set(0, 0.66, 0.34);
  steerPivot.rotation.x = 0.52;
  const colMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.34, 10), darkMetalMat);
  colMesh.position.y = -0.16;
  steerPivot.add(colMesh);
  const wheelRing = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.028, 10, 20), darkMetalMat);
  wheelRing.rotation.x = Math.PI / 2;
  steerPivot.add(wheelRing);
  root.add(steerPivot);

  // 3. 车头灯（白昼 emissiveIntensity=0，夜景=2.2）与尾灯
  const headLampMat = new THREE.MeshStandardMaterial({
    color: 0xfff8e6,
    emissive: new THREE.Color(0xfff4d6),
    emissiveIntensity: 0.0,
    roughness: 0.15,
  });
  const tailLampMat = new THREE.MeshStandardMaterial({
    color: 0xff3b3b,
    emissive: new THREE.Color(0xff2c2c),
    emissiveIntensity: 0.25,
    roughness: 0.2,
  });
  const lampGeo = new THREE.SphereGeometry(archetypeIdx === 3 ? 0.11 : 0.085, 14, 12);
  for (const side of [-1, 1]) {
    const hl = new THREE.Mesh(lampGeo, headLampMat);
    hl.position.set(side * 0.38, 0.42, 1.24);
    root.add(hl);
    const tl = new THREE.Mesh(lampGeo, tailLampMat);
    tl.scale.set(1.2, 0.65, 0.5);
    tl.position.set(side * 0.44, 0.42, -1.26);
    root.add(tl);
  }

  // 霓虹萤火尾部发光球
  let fireflyOrbMat = null;
  if (archetypeIdx === 3) {
    fireflyOrbMat = new THREE.MeshStandardMaterial({
      color: 0x2de2e6,
      emissive: new THREE.Color(0x2de2e6),
      emissiveIntensity: 0.6,
      roughness: 0.2,
    });
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), fireflyOrbMat);
    orb.position.set(0, 1.38, -1.14);
    root.add(orb);
  }

  // 4. 4 只独立转向/无滑滚动车轮（雷霆犀牛后胎放大 1.15 倍）
  const tireGeo = createTireGeometry(WHEEL_RADIUS, 0.29);
  const wheelOffsets = [
    [-0.82, WHEEL_RADIUS, 0.86, true],
    [0.82, WHEEL_RADIUS, 0.86, true],
    [-0.85, WHEEL_RADIUS, -0.82, false],
    [0.85, WHEEL_RADIUS, -0.82, false],
  ];
  const wheels = [];
  for (const [wx, wy, wz, isFront] of wheelOffsets) {
    const piv = new THREE.Group();
    piv.position.set(wx, isFront ? wy : wy * (archetypeIdx === 2 ? 1.15 : 1.0), wz);
    const spin = createWheelAssembly(
      tireGeo,
      tireMat,
      chromeMat,
      pal.accent,
      !isFront && archetypeIdx === 2 ? 1.15 : 1.0,
    );
    piv.add(spin);
    root.add(piv);
    wheels.push({ piv, spin, isFront });
  }

  // 5. Q 版卡通车手（头盔 + 透明 clearcoat 面罩 + 车型专属饰品 + 躯干双臂 + 6 节迎风围巾）
  const driverGroup = new THREE.Group();
  driverGroup.position.set(0, 0.56, -0.10);

  const suitMat = new THREE.MeshPhysicalMaterial({ color: pal.suit, roughness: 0.48, clearcoat: 0.25 });
  const helmetMat = new THREE.MeshPhysicalMaterial({
    color: pal.helmet,
    roughness: 0.22,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  });
  const visorMat = new THREE.MeshPhysicalMaterial({
    color: 0x16243a,
    roughness: 0.08,
    metalness: 0.25,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.72,
  });
  const gloveMat = new THREE.MeshStandardMaterial({ color: 0xf7f4ec, roughness: 0.55 });

  // 躯干与衣领
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.22, 8, 16), suitMat);
  torso.position.set(0, 0.18, 0);
  torso.castShadow = true;
  driverGroup.add(torso);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.045, 8, 16), new THREE.MeshStandardMaterial({ color: pal.accent, roughness: 0.5 }));
  collar.rotation.x = Math.PI / 2;
  collar.position.set(0, 0.36, 0);
  driverGroup.add(collar);

  // 双臂与手套（握向方向盘，冲刺/冲线时可高举右臂欢呼）
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.22, 0.28, 0.04);
  const armGeo = new THREE.CapsuleGeometry(0.062, 0.24, 6, 12);
  const laMesh = new THREE.Mesh(armGeo, suitMat);
  laMesh.rotation.x = Math.PI / 2 - 0.2;
  laMesh.position.set(0.04, -0.04, 0.16);
  leftArm.add(laMesh);
  const lgMesh = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 10), gloveMat);
  lgMesh.position.set(0.08, -0.06, 0.34);
  leftArm.add(lgMesh);
  driverGroup.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.22, 0.28, 0.04);
  const raMesh = new THREE.Mesh(armGeo, suitMat);
  raMesh.rotation.x = Math.PI / 2 - 0.2;
  raMesh.position.set(-0.04, -0.04, 0.16);
  rightArm.add(raMesh);
  const rgMesh = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 10), gloveMat);
  rgMesh.position.set(-0.08, -0.06, 0.34);
  rightArm.add(rgMesh);
  driverGroup.add(rightArm);

  // 头部头盔组（过弯转向看弯心、受击左右晃头）
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.56, 0.02);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.26, 24, 18), helmetMat);
  helmet.castShadow = true;
  headGroup.add(helmet);

  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.242, 20, 14, -Math.PI * 0.38, Math.PI * 0.76, Math.PI * 0.30, Math.PI * 0.36), visorMat);
  visor.rotation.y = Math.PI / 2;
  visor.position.z = 0.032;
  headGroup.add(visor);

  // 头盔中线涂装条
  const stripe = new THREE.Mesh(new THREE.TorusGeometry(0.255, 0.024, 8, 22, Math.PI), new THREE.MeshStandardMaterial({ color: pal.main, roughness: 0.3 }));
  stripe.rotation.y = Math.PI / 2;
  headGroup.add(stripe);

  // 4 车型专属头盔特征
  if (archetypeIdx === 0) {
    const fin = new THREE.Mesh(createRoundedBoxGeometry(0.04, 0.18, 0.22, 0.015), new THREE.MeshStandardMaterial({ color: pal.main }));
    fin.position.set(0, 0.27, -0.04);
    headGroup.add(fin);
  } else if (archetypeIdx === 2) {
    const hCone = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.18, 12), new THREE.MeshStandardMaterial({ color: pal.sub }));
    hCone.rotation.x = 0.65;
    hCone.position.set(0, 0.18, 0.24);
    headGroup.add(hCone);
  } else if (archetypeIdx === 3) {
    for (const s of [-1, 1]) {
      const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.015, 0.20, 8), chromeMat);
      ant.position.set(s * 0.10, 0.28, 0.02);
      ant.rotation.z = -s * 0.28;
      headGroup.add(ant);
    }
  }
  driverGroup.add(headGroup);

  // 6 节迎风飘带围巾
  const scarfSegs = [];
  const scarfMat = new THREE.MeshStandardMaterial({ color: pal.accent, roughness: 0.55 });
  const segGeo = createRoundedBoxGeometry(0.14, 0.04, 0.15, 0.015);
  for (let s = 0; s < 6; s++) {
    const seg = new THREE.Mesh(segGeo, scarfMat);
    seg.position.set(0, 0.36 - s * 0.015, -0.18 - s * 0.12);
    driverGroup.add(seg);
    scarfSegs.push(seg);
  }

  // 受击头顶旋转 3 颗晕眩星芒（加色 + Alpha 保护）
  const dizzyGroup = new THREE.Group();
  dizzyGroup.position.set(0, 0.94, 0);
  const starDotMat = configureAdditiveAlphaSafe(
    new THREE.MeshBasicMaterial({ map: textures.sparkStreak, color: 0xffe45e, side: THREE.DoubleSide }),
  );
  for (let i = 0; i < 3; i++) {
    const st = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.16), starDotMat);
    const a = (i / 3) * Math.PI * 2;
    st.position.set(Math.cos(a) * 0.32, 0, Math.sin(a) * 0.32);
    dizzyGroup.add(st);
  }
  dizzyGroup.visible = false;
  driverGroup.add(dizzyGroup);

  // 闪电缩小态头顶小乌云（戏剧化可读提示）
  const cloudGroup = new THREE.Group();
  cloudGroup.position.set(0, 1.05, 0);
  const cloudMat = new THREE.MeshStandardMaterial({ color: 0x454d60, roughness: 0.85 });
  for (const [cx, cy, cz, cr] of [[-0.14, 0, 0, 0.13], [0, 0.06, 0, 0.16], [0.14, 0, 0, 0.13]]) {
    const puff = new THREE.Mesh(new THREE.SphereGeometry(cr, 12, 10), cloudMat);
    puff.position.set(cx, cy, cz);
    cloudGroup.add(puff);
  }
  cloudGroup.visible = false;
  driverGroup.add(cloudGroup);

  root.add(driverGroup);

  // 6. 双排气管发光喷焰锥（加速/火箭起步时显现，加色 + Alpha 保护）
  const flameGroup = new THREE.Group();
  const flameMat = configureAdditiveAlphaSafe(
    new THREE.MeshBasicMaterial({ color: 0xffae2b, opacity: 0.92, side: THREE.DoubleSide }),
  );
  const flameGeo = new THREE.ConeGeometry(0.11, 1.15, 12, 1, true);
  flameGeo.rotateX(-Math.PI / 2);
  flameGeo.translate(0, 0, -0.58);
  for (const side of [-1, 1]) {
    const f = new THREE.Mesh(flameGeo, flameMat);
    f.position.set(side * 0.34, 0.46, -1.42);
    flameGroup.add(f);
  }
  flameGroup.visible = false;
  root.add(flameGroup);

  // 7. 径向柔边贴地接触阴影（确保远处车辆与选车台扎实接地不悬空）
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(2.3, 3.2),
    new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    }),
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.03;
  root.add(shadowPlane);

  // 整体内容绕 Y 旋转 180°，使本地 +Z 车头与 headingQuat 的 -Z 前向精确对齐
  const bodyRoot = new THREE.Group();
  bodyRoot.rotation.y = Math.PI;
  while (root.children.length > 0) {
    bodyRoot.add(root.children[0]);
  }
  root.add(bodyRoot);

  return {
    root,
    bodyPaintMat,
    headLampMat,
    tailLampMat,
    fireflyOrbMat,
    starUniforms,
    steerPivot,
    wheels,
    driverGroup,
    headGroup,
    rightArm,
    scarfSegs,
    dizzyGroup,
    cloudGroup,
    flameGroup,
    flameMat,
    shadowPlane,
  };
}

/** 创建 8 辆赛场精雕卡丁车与 4 车 3D 旋转选车台 */
export function createKartGarage(textures) {
  const raceGroup = new THREE.Group();
  raceGroup.name = 'race_karts';
  const kartRigs = [];

  // 8 辆参赛车：索引 0 为玩家（随选车切换形态），1..7 为差异化对手
  for (let i = 0; i < 8; i++) {
    const rig = buildSculptedKart(i % 4, i >= 4 ? 1 : 0, textures);
    raceGroup.add(rig.root);
    kartRigs.push(rig);
  }

  // 独立 3D 旋转选车台（4 款车型按 90° 间隔陈列于展示转盘上，拖拽旋镜无延迟）
  const showcaseGroup = new THREE.Group();
  showcaseGroup.name = 'showcase_turntable';
  const daisGeo = new THREE.CylinderGeometry(3.6, 4.0, 0.42, 48);
  const daisMat = new THREE.MeshPhysicalMaterial({
    color: 0x252c3e,
    roughness: 0.25,
    metalness: 0.45,
    clearcoat: 0.85,
  });
  const dais = new THREE.Mesh(daisGeo, daisMat);
  dais.position.y = -0.21;
  dais.receiveShadow = true;
  showcaseGroup.add(dais);

  const ringGeo = new THREE.TorusGeometry(3.65, 0.07, 12, 64);
  ringGeo.rotateX(Math.PI / 2);
  const ringMat = new THREE.MeshStandardMaterial({
    color: 0xf2b632,
    emissive: new THREE.Color(0xf2b632),
    emissiveIntensity: 0.5,
    roughness: 0.25,
  });
  const daisRing = new THREE.Mesh(ringGeo, ringMat);
  daisRing.position.y = 0.02;
  showcaseGroup.add(daisRing);

  const showcaseKarts = [];
  for (let i = 0; i < 4; i++) {
    const sk = buildSculptedKart(i, 0, textures);
    sk.root.position.set(0, 0.02, 0);
    sk.root.visible = i === 0;
    showcaseGroup.add(sk.root);
    showcaseKarts.push(sk);
  }

  /** 根据玩家选择的车型索引（0..3）重建或交换参赛队伍阵容元数据 */
  function buildRosterForSelection(selectedArchIndex) {
    const roster = [];
    // 玩家使用选定车型主涂装
    const playerArch = KART_ARCHETYPES[selectedArchIndex];
    roster.push({
      name: `你 · ${playerArch.shortName}`,
      archetypeIndex: selectedArchIndex,
      liveryVariant: 0,
      stats: playerArch.stats,
    });
    // 其余 7 名 AI 错开覆盖剩余 3 款主涂装 + 4 款次涂装
    for (let a = 0; a < 4; a++) {
      if (a === selectedArchIndex) continue;
      roster.push({
        name: KART_ARCHETYPES[a].shortName,
        archetypeIndex: a,
        liveryVariant: 0,
        stats: KART_ARCHETYPES[a].stats,
      });
    }
    for (let a = 0; a < 4; a++) {
      roster.push({
        name: KART_ARCHETYPES[a].aiName,
        archetypeIndex: a,
        liveryVariant: 1,
        stats: KART_ARCHETYPES[a].stats,
      });
    }
    return roster;
  }

  /** 按阵容重新同步 8 辆赛场车的车型外观 */
  function applyRosterVisuals(roster) {
    for (let i = 0; i < 8; i++) {
      const oldRig = kartRigs[i];
      raceGroup.remove(oldRig.root);
      oldRig.root.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          const ms = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of ms) m.dispose();
        }
      });
      const nextRig = buildSculptedKart(roster[i].archetypeIndex, roster[i].liveryVariant, textures);
      raceGroup.add(nextRig.root);
      kartRigs[i] = nextRig;
    }
  }

  /** 同步 8 辆赛场车的世界位姿、轮转、车手姿态、无敌星彩虹、闪电缩小与夜灯 */
  function syncRaceKarts(karts, elapsed, isNight) {
    for (let i = 0; i < karts.length; i++) {
      const k = karts[i];
      const rig = kartRigs[i];
      const sc = k.visualScale;

      rig.root.position.copy(k.pos);
      rig.root.position.y += k.suspBob;
      rig.root.quaternion.copy(k.headingQuat);
      const squashY = 1 - k.landSquash * 0.14;
      const squashXZ = 1 + k.landSquash * 0.08;
      rig.root.scale.set(sc * squashXZ, sc * squashY, sc * squashXZ);

      // 昼夜车灯与尾灯自发光纪律（白昼车头灯严格 0）
      rig.headLampMat.emissiveIntensity = isNight ? 2.2 : 0.0;
      rig.tailLampMat.emissiveIntensity = isNight ? (k.brakeInput > 0.2 ? 2.4 : 1.5) : k.brakeInput > 0.2 ? 0.65 : 0.22;
      if (rig.fireflyOrbMat) {
        rig.fireflyOrbMat.emissiveIntensity = isNight ? 1.85 : 0.35;
      }

      // 无敌星流动彩虹 uniform（最后 1.5s 8Hz 闪烁提醒）
      const blink = k.starTimer > 0 && k.starTimer < 1.5 ? (Math.sin(elapsed * Math.PI * 16) > 0 ? 1.0 : 0.35) : 1.0;
      rig.starUniforms.uStarMix.value = k.starMix * blink;
      rig.starUniforms.uStarTime.value = elapsed;

      // 四轮无滑滚动 + 前轮独立转向 + 方向盘联动
      rig.steerPivot.rotation.y = -k.wheelSteerAngle * 0.85;
      for (let w = 0; w < 4; w++) {
        if (rig.wheels[w].isFront) {
          rig.wheels[w].piv.rotation.y = -k.wheelSteerAngle;
        }
        rig.wheels[w].spin.rotation.x = k.wheelSpinAngle;
      }

      // Q 版车手过弯侧倾、看弯心、受击晕眩星芒、冲线/紫火欢呼挥拳与围巾飘动
      const leanTarget = k.isDrifting ? -k.driftDir * 0.28 : -k.steerInput * 0.20;
      rig.driverGroup.rotation.z = leanTarget;
      rig.driverGroup.rotation.x = k.boostTimer > 0 ? -0.14 : 0;
      rig.headGroup.rotation.y = k.spinTimer > 0 ? Math.sin(elapsed * 26) * 0.35 : -k.steerInput * 0.24;
      const cheer = k.celebrateTimer > 0 || (k.isDrifting && k.driftTier === 3);
      rig.rightArm.rotation.x = cheer ? -1.45 + Math.sin(elapsed * 14) * 0.25 : 0;

      const wind = Math.min(1.4, Math.abs(k.forwardSpeed) / 38);
      for (let s = 0; s < rig.scarfSegs.length; s++) {
        rig.scarfSegs[s].position.x = Math.sin(elapsed * (9 + wind * 8) - s * 0.85) * (0.04 + s * 0.025) * wind - leanTarget * s * 0.06;
        rig.scarfSegs[s].position.y = 0.36 + (wind - 0.5) * 0.02 * s + Math.cos(elapsed * 11 - s) * 0.015;
      }

      rig.dizzyGroup.visible = k.spinTimer > 0 || k.tumbleTimer > 0;
      if (rig.dizzyGroup.visible) rig.dizzyGroup.rotation.y = elapsed * 8.5;

      rig.cloudGroup.visible = k.shrinkTimer > 0;
      if (rig.cloudGroup.visible) rig.cloudGroup.position.y = 1.06 + Math.sin(elapsed * 8) * 0.05;

      // 双排气管喷焰锥（加速/火箭/紫火显示）
      rig.flameGroup.visible = k.boostTimer > 0;
      if (rig.flameGroup.visible) {
        const pulse = 0.85 + Math.sin(elapsed * 45 + i) * 0.25;
        rig.flameGroup.scale.set(1, 1, pulse * (k.boostKind === 'rocket' ? 1.55 : 1.15));
        rig.flameMat.color.setHex(
          k.boostKind === 'rocket' ? 0xffd24a : k.boostPower >= 0.4 ? 0xc56bff : 0xff7e26,
        );
      }

      // 腾空淡化接触阴影
      rig.shadowPlane.material.opacity = k.isAirborne ? 0.18 : 0.72;
    }
  }

  /** 更新 3D 选车台陈列位置与自转效果 */
  function syncShowcase(selectedArchIdx, anchorPos, elapsed, isNight) {
    showcaseGroup.position.copy(anchorPos);
    ringMat.color.setHex(isNight ? 0x2de2e6 : 0xf2b632);
    ringMat.emissive.setHex(isNight ? 0x2de2e6 : 0xf2b632);
    ringMat.emissiveIntensity = isNight ? 1.8 : 0.35;

    for (let i = 0; i < 4; i++) {
      const sk = showcaseKarts[i];
      sk.root.visible = i === selectedArchIdx;
      if (sk.root.visible) {
        sk.headLampMat.emissiveIntensity = isNight ? 2.2 : 0.0;
        sk.tailLampMat.emissiveIntensity = isNight ? 1.4 : 0.25;
        if (sk.fireflyOrbMat) sk.fireflyOrbMat.emissiveIntensity = isNight ? 1.8 : 0.4;
        sk.driverGroup.rotation.z = Math.sin(elapsed * 1.8) * 0.06;
        sk.headGroup.rotation.y = Math.sin(elapsed * 1.4) * 0.18;
        for (let w = 0; w < 4; w++) sk.wheels[w].spin.rotation.x = elapsed * 1.4;
      }
    }
  }

  function dispose() {
    for (const grp of [raceGroup, showcaseGroup]) {
      grp.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          const ms = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of ms) m.dispose();
        }
      });
    }
  }

  return {
    archetypes: KART_ARCHETYPES,
    raceGroup,
    showcaseGroup,
    buildRosterForSelection,
    applyRosterVisuals,
    syncRaceKarts,
    syncShowcase,
    warmupObjects: [raceGroup, showcaseGroup],
    dispose,
  };
}
