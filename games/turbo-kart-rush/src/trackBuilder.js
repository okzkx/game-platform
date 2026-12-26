/**
 * L2 双立体样条赛道构建器与时序窗口 Frenet-Progress 空间定位服务
 * 职责边界：一次性构建「棕榈海湾」与「霓虹天际夜环」双赛道网格、海面与基础地标，提供零分配空间投影。
 */
import * as THREE from 'three';
import {
  buildClosedTrackFrames,
  clamp,
  createPrng,
  projectPointOnFrames,
  sampleTrackFrame,
  smoothstep,
  wrap01,
} from './mathSpline.js';

const ROAD_HALF_W = 8.0; // 净柏油宽 16 单位
const CURB_W = 1.2; // 红白路肩宽 1.2 单位
const RAIL_W = 0.42;
const RAIL_H = 1.1; // 柔性护栏高 1.1 单位
const DECK_DEPTH = 1.45; // 路基厚度，避免高架侧面单薄穿帮

/** 创建标准空 TrackSample 结构，供物理层与道具层统一复用零分配投影 */
export function createTrackSample() {
  return {
    s: 0,
    lateralOffset: 0,
    heightOffset: 0,
    groundY: 0,
    point: new THREE.Vector3(),
    tangent: new THREE.Vector3(0, 0, 1),
    normal: new THREE.Vector3(0, 1, 0),
    right: new THREE.Vector3(1, 0, 0),
    curvature: 0,
    surfaceKind: 'asphalt',
    leftWallOffset: -9.2,
    rightWallOffset: 9.2,
    rampLaunchVy: 0,
    inTunnel: false,
  };
}

/** 低掠射角菲涅耳封顶 ≤0.52 的碧蓝海面着色器（严禁侧面泛白成塑料板） */
const OCEAN_VERT = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec2 vUv;
  uniform float uTime;
  void main() {
    vUv = uv;
    vec3 p = position;
    p.y += sin(p.x * 0.055 + uTime * 1.4) * 0.16 + cos(p.z * 0.048 - uTime * 1.1) * 0.14;
    vec4 wp = modelMatrix * vec4(p, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const OCEAN_FRAG = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec2 vUv;
  uniform float uTime;
  uniform vec3 uSunDir;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  void main() {
    vec2 uv1 = vWorldPos.xz * 0.055 + vec2(uTime * 0.09, uTime * 0.05);
    vec2 uv2 = vWorldPos.xz * 0.085 - vec2(uTime * 0.07, -uTime * 0.06);
    float n1 = vnoise(uv1);
    float n2 = vnoise(uv2);
    float eps = 0.12;
    float nx = (vnoise(uv1 + vec2(eps, 0.0)) - n1) + (vnoise(uv2 + vec2(eps, 0.0)) - n2) * 0.7;
    float nz = (vnoise(uv1 + vec2(0.0, eps)) - n1) + (vnoise(uv2 + vec2(0.0, eps)) - n2) * 0.7;

    vec3 V = normalize(cameraPosition - vWorldPos);
    float dist = length(cameraPosition - vWorldPos);
    // 远海压低微浪法线振幅防高频闪烁
    float waveAtten = mix(0.24, 0.06, clamp(dist / 320.0, 0.0, 1.0));
    vec3 N = normalize(vec3(-nx * waveAtten, 1.0, -nz * waveAtten));

    // 低掠射角菲涅耳反射严格封顶 <= 0.52，确保远海通透碧蓝不泛白
    float ndv = max(dot(N, V), 0.0);
    float fresnel = min(0.52, 0.03 + 0.49 * pow(1.0 - ndv, 4.2));

    // 近湾浅青 -> 饱满热带碧蓝(#1496b5) -> 深蓝海过渡
    float bayFactor = smoothstep(26.0, 185.0, length(vWorldPos.xz - vec2(32.0, 20.0)));
    vec3 shallowCol = vec3(0.08, 0.52, 0.58);
    vec3 mainCol = vec3(0.014, 0.29, 0.44);
    vec3 deepCol = vec3(0.008, 0.12, 0.25);
    vec3 waterCol = mix(shallowCol, mix(mainCol, deepCol, bayFactor), smoothstep(0.0, 0.65, bayFactor));

    vec3 skyReflect = mix(vec3(0.32, 0.66, 0.90), vec3(0.78, 0.86, 0.92), pow(1.0 - ndv, 2.2));
    vec3 col = mix(waterCol, skyReflect, fresnel * 0.78);

    // 阳光微闪
    vec3 H = normalize(uSunDir + V);
    float spec = pow(max(dot(N, H), 0.0), 280.0) * 1.25;
    col += vec3(1.0, 0.96, 0.84) * spec;

    // 远距轻雾过渡（保留清澈碧蓝层次不泛白）
    float fogT = smoothstep(220.0, 620.0, dist);
    col = mix(col, vec3(0.42, 0.72, 0.86), fogT * 0.45);
    gl_FragColor = vec4(col, 1.0);
  }
`;

/** 将双环带截面沿 PTF 标架挤出为索引网格 */
function extrudeRibbon(frameData, profilePoints, uRepeat, vScale = 1, closedLoop = true, sStart = 0, sEnd = 1) {
  const N = frameData.segments;
  const iStart = Math.floor(sStart * N);
  const iEnd = closedLoop ? N : Math.min(N, Math.ceil(sEnd * N));
  const rings = iEnd - iStart + 1;
  const cols = profilePoints.length;

  const positions = new Float32Array(rings * cols * 3);
  const uvs = new Float32Array(rings * cols * 2);
  const indices = [];

  const tmp = new THREE.Vector3();
  const baseV = new Float32Array(cols);
  for (let c = 1; c < cols; c++) {
    const dx = profilePoints[c][0] - profilePoints[c - 1][0];
    const dy = profilePoints[c][1] - profilePoints[c - 1][1];
    baseV[c] = baseV[c - 1] + Math.hypot(dx, dy);
  }
  const totalV = baseV[cols - 1] || 1;

  for (let r = 0; r < rings; r++) {
    const idx = iStart + r;
    const p = frameData.points[idx];
    const right = frameData.rights[idx];
    const normal = frameData.normals[idx];
    const s = idx / N;

    for (let c = 0; c < cols; c++) {
      const [d, h] = profilePoints[c];
      tmp.copy(p).addScaledVector(right, d).addScaledVector(normal, h);
      const vi = r * cols + c;
      positions[vi * 3] = tmp.x;
      positions[vi * 3 + 1] = tmp.y;
      positions[vi * 3 + 2] = tmp.z;

      uvs[vi * 2] = (baseV[c] / totalV) * vScale;
      uvs[vi * 2 + 1] = s * uRepeat;
    }
  }

  for (let r = 0; r < rings - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = (r + 1) * cols + c;
      const e = d + 1;
      // right = tangent × normal，故 (b-a)×(d-a) = right × tangent = +normal（正面朝上/朝外）
      indices.push(a, b, d, b, e, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** 平滑余弦钟形窗口：在 [s0, s1] 内从 0 升至 1 再回落 0 */
function bellWindow(s, s0, s1, fade = 0.03) {
  const sn = wrap01(s);
  if (s0 < s1) {
    if (sn < s0 || sn > s1) return 0;
    return smoothstep(s0, s0 + fade, sn) * (1 - smoothstep(s1 - fade, s1, sn));
  }
  // 跨 0/1 环绕区间
  if (sn >= s0) return smoothstep(s0, Math.min(1, s0 + fade), sn);
  if (sn <= s1) return 1 - smoothstep(Math.max(0, s1 - fade), s1, sn);
  return 0;
}

/** 构造棕榈海湾控制点与语义区间 */
function definePalmCoveSpec() {
  const controlPoints = [
    new THREE.Vector3(0, 2.2, -55),
    new THREE.Vector3(0, 2.2, 42), // 起终点直道
    new THREE.Vector3(24, 3.8, 108), // 海岸 12° 侧倾高速大弯入弯
    new THREE.Vector3(88, 7.6, 134),
    new THREE.Vector3(138, 10.2, 92), // 海岸观海高点
    new THREE.Vector3(136, 6.2, 22), // 坡道下冲 + 木栈道跳台区
    new THREE.Vector3(124, 5.8, -42), // 跳台落地区
    new THREE.Vector3(106, 9.5, -104), // 火山岩霓虹隧道入口
    new THREE.Vector3(54, 8.8, -138), // 火山隧道中段
    new THREE.Vector3(-12, 4.4, -126), // 隧道出口 -> 沙滩近道大弯
    new THREE.Vector3(-64, 3.2, -96),
    new THREE.Vector3(-48, 2.4, -56), // 终弯 12° 侧倾汇入直道
  ];

  // 海岸大弯、沙滩弯与终弯均为逆时针左弯，精确注入向弯心内侧倾角（-0.21 / -0.19 / -0.16 rad，外高内低）
  const bankFn = (s) => {
    const b1 = bellWindow(s, 0.12, 0.34, 0.045) * -0.21;
    const b2 = bellWindow(s, 0.66, 0.82, 0.04) * -0.19;
    const b3 = bellWindow(s, 0.84, 0.94, 0.03) * -0.16;
    return b1 + b2 + b3;
  };

  return {
    id: 'palm_cove',
    name: '棕榈海湾',
    isNight: false,
    controlPoints,
    bankFn,
    boostPads: [0.22, 0.56, 0.89],
    ramps: [{ sStart: 0.395, sEnd: 0.432, height: 2.35, launchVy: 13.8 }],
    tunnels: [{ sStart: 0.505, sEnd: 0.625 }],
    shortcuts: [{ sStart: 0.675, sEnd: 0.785, side: -1, extraWidth: 10.5 }],
    itemBoxRows: [0.11, 0.32, 0.59, 0.81],
  };
}

/** 构造霓虹天际夜环控制点（真双层立体交叉：s≈0.02 下层 y=4.0，s≈0.48 上层 y=16.8） */
function defineNeonSkylineSpec() {
  const controlPoints = [
    new THREE.Vector3(0, 4.0, -64),
    new THREE.Vector3(0, 4.0, 56), // 下层起终点直道（从立交下方穿过）
    new THREE.Vector3(46, 7.5, 118),
    new THREE.Vector3(114, 13.8, 96), // 东侧 12° 高架盘升弯
    new THREE.Vector3(122, 16.8, 16),
    new THREE.Vector3(58, 16.8, 10),
    new THREE.Vector3(-4, 16.8, 10), // 上层高架正跨起终点直道上方（净高差 12.8 单位）
    new THREE.Vector3(-76, 15.8, 12),
    new THREE.Vector3(-124, 11.8, -32), // 西侧 12° 高架下俯回旋
    new THREE.Vector3(-106, 7.2, -98),
    new THREE.Vector3(-46, 4.5, -112),
  ];

  // 霓虹双层 8 字立交：东环左弯向弯心内倾 -12°（-0.21 rad），西环右弯向弯心内倾 +12°（+0.21 rad）
  const bankFn = (s) => {
    const b1 = bellWindow(s, 0.14, 0.36, 0.045) * -0.21;
    const b2 = bellWindow(s, 0.62, 0.84, 0.045) * 0.21;
    return b1 + b2;
  };

  return {
    id: 'neon_skyline',
    name: '霓虹天际夜环',
    isNight: true,
    controlPoints,
    bankFn,
    boostPads: [0.23, 0.50, 0.85],
    ramps: [{ sStart: 0.56, sEnd: 0.59, height: 1.75, launchVy: 11.8 }],
    tunnels: [],
    shortcuts: [],
    itemBoxRows: [0.12, 0.37, 0.64, 0.88],
  };
}

/** 创建起终点棋盘拱门 */
function buildStartArch(frameData, textures, isNight) {
  const group = new THREE.Group();
  const p = new THREE.Vector3();
  const t = new THREE.Vector3();
  const n = new THREE.Vector3();
  const r = new THREE.Vector3();
  sampleTrackFrame(frameData, 0.0, p, t, n, r);

  const back = t.clone().negate();
  const basis = new THREE.Matrix4().makeBasis(r, n, back);
  group.position.copy(p);
  group.quaternion.setFromRotationMatrix(basis);

  const pillarGeo = new THREE.CylinderGeometry(0.55, 0.72, 10.5, 20);
  const pillarMat = new THREE.MeshStandardMaterial({
    color: isNight ? 0x1b2242 : 0xf7f4ec,
    roughness: 0.35,
    metalness: 0.25,
  });
  for (const side of [-1, 1]) {
    const pil = new THREE.Mesh(pillarGeo, pillarMat);
    pil.position.set(side * (ROAD_HALF_W + CURB_W + 0.6), 5.2, 0);
    pil.castShadow = true;
    pil.receiveShadow = true;
    group.add(pil);
  }

  const beamGeo = new THREE.BoxGeometry((ROAD_HALF_W + CURB_W + 1.2) * 2, 2.3, 1.15);
  const beamMat = new THREE.MeshStandardMaterial({
    map: textures.checker,
    roughness: 0.42,
    metalness: 0.1,
    emissive: isNight ? new THREE.Color(0x2de2e6) : new THREE.Color(0x000000),
    emissiveIntensity: isNight ? 0.32 : 0.0,
  });
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.position.set(0, 9.6, 0);
  beam.castShadow = true;
  group.add(beam);

  // 拱门顶部霓虹或红色顶檐饰条
  const trimGeo = new THREE.BoxGeometry((ROAD_HALF_W + CURB_W + 1.5) * 2, 0.38, 1.35);
  const trimMat = new THREE.MeshStandardMaterial({
    color: isNight ? 0xff3898 : 0xe0433e,
    emissive: isNight ? new THREE.Color(0xff3898) : new THREE.Color(0x000000),
    emissiveIntensity: isNight ? 2.1 : 0.0,
    roughness: 0.3,
  });
  const trim = new THREE.Mesh(trimGeo, trimMat);
  trim.position.set(0, 10.95, 0);
  group.add(trim);

  // 地面起终点棋盘线带
  const lineGeo = new THREE.PlaneGeometry(ROAD_HALF_W * 2, 2.6);
  const lineMat = new THREE.MeshStandardMaterial({
    map: textures.checker,
    roughness: 0.65,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const line = new THREE.Mesh(lineGeo, lineMat);
  line.rotation.x = -Math.PI / 2;
  line.position.set(0, 0.04, 0);
  line.receiveShadow = true;
  group.add(line);

  return group;
}

/** 创建 3 块 UV 流动彩虹加速带 */
function buildBoostPads(frameData, boostSList, textures) {
  const pads = [];
  const mat = new THREE.MeshStandardMaterial({
    map: textures.boostPad,
    emissiveMap: textures.boostPad,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0.82,
    roughness: 0.25,
    metalness: 0.1,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const geo = new THREE.PlaneGeometry(5.4, 9.8);
  const p = new THREE.Vector3();
  const t = new THREE.Vector3();
  const n = new THREE.Vector3();
  const r = new THREE.Vector3();
  const basis = new THREE.Matrix4();
  const back = new THREE.Vector3();

  for (const s of boostSList) {
    sampleTrackFrame(frameData, s, p, t, n, r);
    const mesh = new THREE.Mesh(geo, mat);
    back.copy(t).negate();
    basis.makeBasis(r, n, back);
    mesh.position.copy(p).addScaledVector(n, 0.06);
    mesh.quaternion.setFromRotationMatrix(basis);
    mesh.rotateX(-Math.PI / 2);
    pads.push(mesh);
  }
  return { pads, mat };
}

/** 创建木栈道跳台与红白警示栏 */
function buildRamps(frameData, ramps, textures, isNight) {
  const group = new THREE.Group();
  const rampMat = new THREE.MeshStandardMaterial({
    map: textures.woodRamp,
    roughness: isNight ? 0.42 : 0.72,
    metalness: isNight ? 0.35 : 0.05,
    emissive: isNight ? new THREE.Color(0x2de2e6) : new THREE.Color(0x000000),
    emissiveIntensity: isNight ? 0.35 : 0.0,
  });

  const p = new THREE.Vector3();
  const t = new THREE.Vector3();
  const n = new THREE.Vector3();
  const r = new THREE.Vector3();

  for (const ramp of ramps) {
    const steps = 16;
    const positions = new Float32Array((steps + 1) * 2 * 3);
    const uvs = new Float32Array((steps + 1) * 2 * 2);
    const indices = [];
    const halfW = ROAD_HALF_W * 0.72;

    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      const s = wrap01(ramp.sStart + (ramp.sEnd - ramp.sStart) * f);
      sampleTrackFrame(frameData, s, p, t, n, r);
      const lift = Math.pow(f, 1.35) * ramp.height;

      for (let side = 0; side < 2; side++) {
        const d = side === 0 ? -halfW : halfW;
        const vi = i * 2 + side;
        positions[vi * 3] = p.x + r.x * d + n.x * (lift + 0.08);
        positions[vi * 3 + 1] = p.y + r.y * d + n.y * (lift + 0.08);
        positions[vi * 3 + 2] = p.z + r.z * d + n.z * (lift + 0.08);
        uvs[vi * 2] = side;
        uvs[vi * 2 + 1] = f * 3.0;
      }
    }

    for (let i = 0; i < steps; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, rampMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

/** 创建火山岩霓虹隧道（棕榈海湾） */
function buildVolcanicTunnel(frameData, tunnelSpec) {
  const group = new THREE.Group();
  const lightAnchors = [];
  const p = new THREE.Vector3();
  const t = new THREE.Vector3();
  const n = new THREE.Vector3();
  const r = new THREE.Vector3();
  const basis = new THREE.Matrix4();

  // 沿隧道区间挤出半圆火山岩拱壳
  const archCols = 13;
  const profile = [];
  const archR = ROAD_HALF_W + CURB_W + 1.8;
  for (let i = 0; i < archCols; i++) {
    const ang = (i / (archCols - 1)) * Math.PI;
    profile.push([Math.cos(ang) * archR, Math.sin(ang) * (archR * 0.82) - 0.5]);
  }
  const rockGeo = extrudeRibbon(frameData, profile, 10, 2, false, tunnelSpec.sStart, tunnelSpec.sEnd);
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x54443f,
    roughness: 0.92,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  const shell = new THREE.Mesh(rockGeo, rockMat);
  shell.castShadow = true;
  shell.receiveShadow = true;
  group.add(shell);

  // 隧道内暖黄霓虹引导拱圈 + 4 个常驻点光源锚点
  const ribGeo = new THREE.TorusGeometry(archR - 0.45, 0.22, 10, 28, Math.PI);
  const ribMat = new THREE.MeshStandardMaterial({
    color: 0xffb347,
    emissive: new THREE.Color(0xff942e),
    emissiveIntensity: 1.5,
    roughness: 0.3,
  });

  const ribCount = 8;
  const back = new THREE.Vector3();
  for (let i = 0; i < ribCount; i++) {
    const frac = (i + 0.5) / ribCount;
    const s = tunnelSpec.sStart + (tunnelSpec.sEnd - tunnelSpec.sStart) * frac;
    sampleTrackFrame(frameData, s, p, t, n, r);
    back.copy(t).negate();
    basis.makeBasis(r, n, back);
    const rib = new THREE.Mesh(ribGeo, ribMat);
    rib.position.copy(p);
    rib.quaternion.setFromRotationMatrix(basis);
    group.add(rib);

    if (i % 2 === 0) {
      lightAnchors.push(p.clone().addScaledVector(n, 5.4));
    }
  }

  // 火山外轮廓锥体地标（底部暖褐到顶部深玄武岩顶点色渐变 + 橙红发光熔岩口）
  const midS = (tunnelSpec.sStart + tunnelSpec.sEnd) * 0.5;
  sampleTrackFrame(frameData, midS, p, t, n, r);
  const volcanoGeo = new THREE.ConeGeometry(34, 42, 16, 6);
  const vPos = volcanoGeo.getAttribute('position');
  const vCols = new Float32Array(vPos.count * 3);
  const rng = createPrng(8104);
  const cBot = new THREE.Color(0x6b5a52);
  const cTop = new THREE.Color(0x3a2f2c);
  const cTmp = new THREE.Color();
  for (let i = 0; i < vPos.count; i++) {
    const y = vPos.getY(i);
    if (y < 18) {
      vPos.setX(i, vPos.getX(i) + (rng() - 0.5) * 3.8);
      vPos.setZ(i, vPos.getZ(i) + (rng() - 0.5) * 3.8);
    }
    const hFrac = clamp((y + 21) / 42, 0, 1);
    cTmp.lerpColors(cBot, cTop, hFrac);
    vCols[i * 3] = cTmp.r;
    vCols[i * 3 + 1] = cTmp.g;
    vCols[i * 3 + 2] = cTmp.b;
  }
  volcanoGeo.setAttribute('color', new THREE.BufferAttribute(vCols, 3));
  volcanoGeo.computeVertexNormals();
  const volcanoMesh = new THREE.Mesh(
    volcanoGeo,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, flatShading: true }),
  );
  volcanoMesh.position.set(p.x + r.x * 16, 17, p.z + r.z * 16);
  group.add(volcanoMesh);

  // 山顶自发光橙红熔岩口
  const crater = new THREE.Mesh(
    new THREE.TorusGeometry(4.2, 1.35, 10, 20),
    new THREE.MeshStandardMaterial({
      color: 0xff6224,
      emissive: new THREE.Color(0xff4e14),
      emissiveIntensity: 1.8,
      roughness: 0.4,
    }),
  );
  crater.rotation.x = Math.PI / 2;
  crater.position.set(p.x + r.x * 16, 36.2, p.z + r.z * 16);
  group.add(crater);

  return { group, lightAnchors };
}

/** 创建沙滩内侧近道贴地沙洲（位于左弯内侧 -R 弦线，从左外缘向右路肩排布确保法线朝上） */
function buildSandShortcut(frameData, shortcut, textures) {
  const profile = [
    [-(ROAD_HALF_W + CURB_W + shortcut.extraWidth + 5.0), -2.8],
    [-(ROAD_HALF_W + CURB_W + shortcut.extraWidth), -0.18],
    [-(ROAD_HALF_W + CURB_W - 0.2), -0.04],
  ];
  const geo = extrudeRibbon(frameData, profile, 12, 2, false, shortcut.sStart, shortcut.sEnd);
  const mat = new THREE.MeshStandardMaterial({
    map: textures.sand,
    roughness: 0.95,
    metalness: 0.0,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

/** 构建单条赛道的全部几何与环境容器 */
function buildSingleTrack(spec, textures) {
  const frames = buildClosedTrackFrames(spec.controlPoints, spec.bankFn, 600);
  const root = new THREE.Group();
  root.name = `track_${spec.id}`;

  // 1. 柏油主路面（宽 16 单位）
  const roadProfile = [
    [-ROAD_HALF_W, 0.0],
    [0.0, 0.03],
    [ROAD_HALF_W, 0.0],
  ];
  const roadGeo = extrudeRibbon(frames, roadProfile, 46, 1, true);
  const roadMat = spec.isNight
    ? new THREE.MeshStandardMaterial({
        map: textures.neonAsphaltMap,
        emissiveMap: textures.neonAsphaltEmissive,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 1.35,
        normalMap: textures.neonAsphaltNormal,
        normalScale: new THREE.Vector2(0.18, 0.18),
        roughness: 0.26,
        metalness: 0.24,
      })
    : new THREE.MeshStandardMaterial({
        map: textures.palmAsphaltMap,
        normalMap: textures.palmAsphaltNormal,
        normalScale: new THREE.Vector2(0.42, 0.42),
        roughness: 0.86,
        metalness: 0.04,
      });
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  root.add(roadMesh);

  // 2. 双侧红白 / 电青路肩（宽 1.2 单位，轻微 0.08 抬坡）
  const curbMat = new THREE.MeshStandardMaterial({
    map: spec.isNight ? textures.neonCurb : textures.palmCurb,
    roughness: 0.55,
    metalness: spec.isNight ? 0.25 : 0.05,
    emissive: spec.isNight ? new THREE.Color(0x2de2e6) : new THREE.Color(0x000000),
    emissiveIntensity: spec.isNight ? 0.25 : 0.0,
  });
  for (const side of [-1, 1]) {
    const inner = side * ROAD_HALF_W;
    const outer = side * (ROAD_HALF_W + CURB_W);
    const prof = side < 0 ? [[outer, 0.09], [inner, 0.0]] : [[inner, 0.0], [outer, 0.09]];
    const curbMesh = new THREE.Mesh(extrudeRibbon(frames, prof, 130, 1, true), curbMat);
    curbMesh.receiveShadow = true;
    root.add(curbMesh);
  }

  // 3. 双侧柔性护栏（高 1.1 单位，沙滩近道区间于左侧内湾让开供抄近道）
  const railMat = new THREE.MeshStandardMaterial({
    map: spec.isNight ? textures.neonRail : textures.palmRail,
    roughness: 0.48,
    metalness: spec.isNight ? 0.35 : 0.1,
    emissive: spec.isNight ? new THREE.Color(0x2de2e6) : new THREE.Color(0x000000),
    emissiveIntensity: spec.isNight ? 0.48 : 0.0,
  });

  const addRailSegment = (side, s0, s1, closed) => {
    const x0 = side * (ROAD_HALF_W + CURB_W);
    const x1 = side * (ROAD_HALF_W + CURB_W + RAIL_W);
    const prof =
      side < 0
        ? [[x1, 0], [x1, RAIL_H], [x0, RAIL_H], [x0, 0.09]]
        : [[x0, 0.09], [x0, RAIL_H], [x1, RAIL_H], [x1, 0]];
    const m = new THREE.Mesh(extrudeRibbon(frames, prof, 72, 1, closed, s0, s1), railMat);
    m.castShadow = true;
    m.receiveShadow = true;
    root.add(m);
  };

  addRailSegment(1, 0, 1, true);
  if (spec.shortcuts.length === 0) {
    addRailSegment(-1, 0, 1, true);
  } else {
    const sc = spec.shortcuts[0];
    addRailSegment(-1, 0, sc.sStart, false);
    addRailSegment(-1, sc.sEnd, 1, false);
  }

  // 4. 厚实路基下腹（夜景高架底面附带深紫微自发光与双侧电青底边光带防死黑）
  const deckProfile = [
    [ROAD_HALF_W + CURB_W + RAIL_W, 0.0],
    [ROAD_HALF_W + CURB_W - 0.5, -DECK_DEPTH],
    [-(ROAD_HALF_W + CURB_W - 0.5), -DECK_DEPTH],
    [-(ROAD_HALF_W + CURB_W + RAIL_W), 0.0],
  ];
  const deckMat = new THREE.MeshStandardMaterial({
    color: spec.isNight ? 0x1a1c3a : 0x7a7062,
    emissive: spec.isNight ? new THREE.Color(0x1b1246) : new THREE.Color(0x000000),
    emissiveIntensity: spec.isNight ? 0.72 : 0.0,
    roughness: 0.82,
    metalness: spec.isNight ? 0.35 : 0.05,
  });
  const deckMesh = new THREE.Mesh(extrudeRibbon(frames, deckProfile, 40, 1, true), deckMat);
  deckMesh.castShadow = true;
  deckMesh.receiveShadow = true;
  root.add(deckMesh);

  if (spec.isNight) {
    // 夜环高架底面双侧电青霓虹灯带，清晰勾勒双层立交底轮廓
    const underStripMat = new THREE.MeshStandardMaterial({
      color: 0x2de2e6,
      emissive: new THREE.Color(0x2de2e6),
      emissiveIntensity: 1.9,
      roughness: 0.2,
    });
    for (const side of [-1, 1]) {
      const xA = side * (ROAD_HALF_W + 0.2);
      const xB = side * (ROAD_HALF_W + 0.65);
      const pStrip = side > 0 ? [[xB, -DECK_DEPTH - 0.02], [xA, -DECK_DEPTH - 0.02]] : [[xA, -DECK_DEPTH - 0.02], [xB, -DECK_DEPTH - 0.02]];
      root.add(new THREE.Mesh(extrudeRibbon(frames, pStrip, 36, 1, true), underStripMat));
    }
  }

  // 5. 起终点棋盘拱门、3 块彩虹加速带与木栈道跳台
  root.add(buildStartArch(frames, textures, spec.isNight));
  const { pads, mat: boostPadMat } = buildBoostPads(frames, spec.boostPads, textures);
  for (const pad of pads) root.add(pad);
  if (spec.ramps.length > 0) {
    root.add(buildRamps(frames, spec.ramps, textures, spec.isNight));
  }

  // 6. 赛道专属地貌与常驻灯光锚点
  let lightAnchors = [];
  let oceanMat = null;

  if (!spec.isNight) {
    // 棕榈海湾：碧蓝海面 + 火山霓虹隧道 + 沙滩近道
    const oceanGeo = new THREE.PlaneGeometry(1100, 1100, 48, 48);
    oceanGeo.rotateX(-Math.PI / 2);
    oceanMat = new THREE.ShaderMaterial({
      vertexShader: OCEAN_VERT,
      fragmentShader: OCEAN_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uSunDir: { value: new THREE.Vector3(0.54, 0.52, -0.66).normalize() },
      },
    });
    const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
    oceanMesh.position.set(25, -1.6, 0);
    root.add(oceanMesh);

    // 内湾绿洲沙岛与丰茂草冠（位于逆时针环道左侧内湾，外侧保留大片通透碧海）
    const islandGeo = new THREE.CylinderGeometry(64, 78, 3.2, 36);
    const islandMat = new THREE.MeshStandardMaterial({
      map: textures.sand,
      roughness: 0.94,
    });
    const islandMesh = new THREE.Mesh(islandGeo, islandMat);
    islandMesh.position.set(58, -0.9, 6);
    islandMesh.receiveShadow = true;
    root.add(islandMesh);

    const grassCrown = new THREE.Mesh(
      new THREE.CylinderGeometry(48, 56, 1.3, 32),
      new THREE.MeshStandardMaterial({ color: 0x4ca846, roughness: 0.88 }),
    );
    grassCrown.position.set(58, 0.9, 6);
    grassCrown.receiveShadow = true;
    root.add(grassCrown);

    if (spec.tunnels.length > 0) {
      const tun = buildVolcanicTunnel(frames, spec.tunnels[0]);
      root.add(tun.group);
      lightAnchors = tun.lightAnchors;
    }
    if (spec.shortcuts.length > 0) {
      root.add(buildSandShortcut(frames, spec.shortcuts[0], textures));
    }

    // 棕榈海湾 InstancedMesh 地标：陆地沙丘棕榈、海岸主看台与远湾红白灯塔（保持 ≥65% 天海留白）
    populatePalmLandmarks(frames, root, textures);
  } else {
    // 霓虹天际夜环：10 座电青/洋红发光高架拱门 + 桥墩 + 110 座远景霓虹楼群 + 全息广告牌
    const archGeo = new THREE.TorusGeometry(ROAD_HALF_W + CURB_W + 1.1, 0.22, 10, 32, Math.PI);
    const cyanMat = new THREE.MeshStandardMaterial({
      color: 0x2de2e6,
      emissive: new THREE.Color(0x2de2e6),
      emissiveIntensity: 2.4,
      roughness: 0.2,
    });
    const magMat = new THREE.MeshStandardMaterial({
      color: 0xff3898,
      emissive: new THREE.Color(0xff3898),
      emissiveIntensity: 2.4,
      roughness: 0.2,
    });
    const p = new THREE.Vector3();
    const t = new THREE.Vector3();
    const n = new THREE.Vector3();
    const r = new THREE.Vector3();
    const basis = new THREE.Matrix4();
    const back = new THREE.Vector3();

    for (let i = 0; i < 10; i++) {
      const s = wrap01(0.06 + i * 0.095);
      sampleTrackFrame(frames, s, p, t, n, r);
      back.copy(t).negate();
      basis.makeBasis(r, n, back);
      const arch = new THREE.Mesh(archGeo, i % 2 === 0 ? cyanMat : magMat);
      arch.position.copy(p);
      arch.quaternion.setFromRotationMatrix(basis);
      root.add(arch);
      lightAnchors.push(p.clone().addScaledVector(n, 6.2));
    }

    // 底部合成波夜幕电网地面（y = -10，衬托双层高架悬空纵深）
    const gridHelper = new THREE.GridHelper(640, 48, 0xff3898, 0x222952);
    gridHelper.position.set(0, -10.0, 0);
    root.add(gridHelper);

    populateNeonLandmarks(frames, root, textures);
  }

  // 生成 ? 道具箱排布锚点（每排 4 只横跨赛道）
  const itemBoxAnchors = [];
  const bp = new THREE.Vector3();
  const bt = new THREE.Vector3();
  const bn = new THREE.Vector3();
  const br = new THREE.Vector3();
  for (const rowS of spec.itemBoxRows) {
    sampleTrackFrame(frames, rowS, bp, bt, bn, br);
    for (const lat of [-4.8, -1.6, 1.6, 4.8]) {
      itemBoxAnchors.push({
        s: rowS,
        lateral: lat,
        pos: bp.clone().addScaledVector(br, lat).addScaledVector(bn, 1.15),
      });
    }
  }

  // 2D 小地图归一化采样点（供 raceHud 零分配复用）
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < frames.segments; i += 4) {
    const pt = frames.points[i];
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.z < minZ) minZ = pt.z;
    if (pt.z > maxZ) maxZ = pt.z;
  }

  return {
    id: spec.id,
    name: spec.name,
    isNight: spec.isNight,
    spec,
    frames,
    root,
    boostPadMat,
    oceanMat,
    lightAnchors,
    itemBoxAnchors,
    bounds: { minX, maxX, minZ, maxZ },
  };
}

/** 棕榈海湾 InstancedMesh 地标：每棵棕榈必有沙丘礁岛托底（绝不种在水中）、海岸看台与远湾灯塔 */
function populatePalmLandmarks(frames, root, textures) {
  const rng = createPrng(8211);
  const p = new THREE.Vector3();
  const t = new THREE.Vector3();
  const n = new THREE.Vector3();
  const r = new THREE.Vector3();

  // 1. 40 棵弯干棕榈树 + 每棵配套独立沙丘底座（彻底根除棕榈长在海面上的穿帮）
  const treeCount = 40;
  const trunkCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.45, 3.4, 0.1),
    new THREE.Vector3(1.15, 7.2, 0.25),
    new THREE.Vector3(1.55, 10.2, 0.35),
  ]);
  const trunkGeo = new THREE.TubeGeometry(trunkCurve, 8, 0.34, 8, false);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x8a6a45, roughness: 0.92 });
  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
  trunkInst.castShadow = true;

  const moundGeo = new THREE.CylinderGeometry(3.4, 5.2, 2.4, 14);
  const moundMat = new THREE.MeshStandardMaterial({ map: textures.sand, roughness: 0.94 });
  const moundInst = new THREE.InstancedMesh(moundGeo, moundMat, treeCount);
  moundInst.receiveShadow = true;

  const frondGeo = new THREE.PlaneGeometry(1.15, 4.5, 2, 6);
  const fPos = frondGeo.getAttribute('position');
  for (let i = 0; i < fPos.count; i++) {
    const y = fPos.getY(i) + 2.25;
    const frac = y / 4.5;
    const widthTaper = Math.sin(frac * Math.PI);
    fPos.setX(i, fPos.getX(i) * (0.24 + widthTaper * 0.88));
    fPos.setY(i, y * 0.28 - frac * frac * 1.48);
    fPos.setZ(i, y);
  }
  frondGeo.computeVertexNormals();
  const frondMat = new THREE.MeshStandardMaterial({
    color: 0x2f9a4a,
    roughness: 0.68,
    side: THREE.DoubleSide,
  });
  const frondInst = new THREE.InstancedMesh(frondGeo, frondMat, treeCount * 7);
  frondInst.castShadow = true;

  const dummy = new THREE.Object3D();
  const frondDummy = new THREE.Object3D();
  let fIdx = 0;
  let placed = 0;

  for (let i = 0; i < 64 && placed < treeCount; i++) {
    const s = wrap01(i / 64 + 0.02);
    // 避开火山隧道、看台区与选车台景深区
    if ((s > 0.49 && s < 0.64) || (s > 0.05 && s < 0.11)) continue;
    sampleTrackFrame(frames, s, p, t, n, r);
    // 沙滩近道在左内侧(-1)，该区间棕榈改放右外侧(+1)；其余主弯优先放左内湾陆地侧
    const side = s > 0.66 && s < 0.80 ? 1 : i % 4 === 0 ? 1 : -1;
    const dist = 16.0 + rng() * 14.0;
    const scale = 0.86 + rng() * 0.42;
    const yaw = rng() * Math.PI * 2;
    const tx = p.x + r.x * side * dist;
    const tz = p.z + r.z * side * dist;
    const ty = -0.35;

    // 沙丘托底高出海面(-1.6)至 +0.85，保证每棵树根扎实扎在沙滩上
    dummy.position.set(tx, -0.35, tz);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(scale, 1.0, scale);
    dummy.updateMatrix();
    moundInst.setMatrixAt(placed, dummy.matrix);

    dummy.position.set(tx, ty + 0.65, tz);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(placed, dummy.matrix);

    const crownX = tx + (Math.cos(yaw) * 1.55 + Math.sin(yaw) * 0.35) * scale;
    const crownY = ty + 0.65 + 10.2 * scale;
    const crownZ = tz + (-Math.sin(yaw) * 1.55 + Math.cos(yaw) * 0.35) * scale;

    for (let k = 0; k < 7; k++) {
      frondDummy.position.set(crownX, crownY, crownZ);
      frondDummy.rotation.set(0.12 + (k % 2) * 0.14, yaw + (k / 7) * Math.PI * 2, 0);
      frondDummy.scale.setScalar(scale);
      frondDummy.updateMatrix();
      frondInst.setMatrixAt(fIdx++, frondDummy.matrix);
    }
    placed++;
  }
  moundInst.count = placed;
  trunkInst.count = placed;
  frondInst.count = fIdx;
  moundInst.instanceMatrix.needsUpdate = true;
  trunkInst.instanceMatrix.needsUpdate = true;
  frondInst.instanceMatrix.needsUpdate = true;
  root.add(moundInst);
  root.add(trunkInst);
  root.add(frondInst);

  // 2. 起跑直道左侧内湾海岸主看台（严格避开任何弯道，观众面向起跑直道）
  const standGroup = new THREE.Group();
  sampleTrackFrame(frames, 0.075, p, t, n, r);
  const back = t.clone().negate();
  standGroup.position.copy(p).addScaledVector(r, -20.0);
  standGroup.position.y = p.y - 0.5;
  standGroup.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(r, n, back));

  const standBase = new THREE.Mesh(
    new THREE.BoxGeometry(9.5, 6.2, 32),
    new THREE.MeshStandardMaterial({ color: 0xf0ebe0, roughness: 0.8 }),
  );
  standBase.position.set(-3.5, 3.1, 0);
  standBase.castShadow = true;
  standBase.receiveShadow = true;
  standGroup.add(standBase);

  const crowdSlope = new THREE.Mesh(
    new THREE.PlaneGeometry(30, 8.0),
    new THREE.MeshStandardMaterial({ map: textures.crowd, roughness: 0.88 }),
  );
  crowdSlope.rotation.y = Math.PI / 2;
  crowdSlope.rotation.x = -0.38;
  crowdSlope.position.set(1.6, 4.2, 0);
  standGroup.add(crowdSlope);

  const roof = new THREE.Mesh(
    new THREE.BoxGeometry(11.0, 0.55, 34),
    new THREE.MeshStandardMaterial({ color: 0xf7f4ec, roughness: 0.42 }),
  );
  roof.position.set(-2.2, 8.8, 0);
  roof.rotation.z = 0.1;
  roof.castShadow = true;
  standGroup.add(roof);

  const stripe = new THREE.Mesh(
    new THREE.BoxGeometry(0.4, 0.8, 34.2),
    new THREE.MeshStandardMaterial({ color: 0xe0433e, roughness: 0.4 }),
  );
  stripe.position.set(3.2, 8.2, 0);
  standGroup.add(stripe);
  root.add(standGroup);

  // 3. 远湾红白条纹灯塔（点状视觉锚点，不成墙）
  const lhGroup = new THREE.Group();
  lhGroup.position.set(-72, -1.6, 86);
  const rockBase = new THREE.Mesh(
    new THREE.CylinderGeometry(7.5, 11, 4.2, 12),
    new THREE.MeshStandardMaterial({ color: 0x6c655c, roughness: 0.94, flatShading: true }),
  );
  rockBase.position.y = 2.0;
  lhGroup.add(rockBase);
  for (let b = 0; b < 6; b++) {
    const rBot = 3.2 - b * 0.25;
    const rTop = 3.2 - (b + 1) * 0.25;
    const seg = new THREE.Mesh(
      new THREE.CylinderGeometry(rTop, rBot, 3.2, 18),
      new THREE.MeshStandardMaterial({ color: b % 2 === 0 ? 0xe0433e : 0xf7f4ec, roughness: 0.55 }),
    );
    seg.position.y = 5.4 + b * 3.2;
    lhGroup.add(seg);
  }
  const dome = new THREE.Mesh(
    new THREE.ConeGeometry(2.1, 2.8, 18),
    new THREE.MeshStandardMaterial({ color: 0xe0433e, roughness: 0.45 }),
  );
  dome.position.y = 25.4;
  lhGroup.add(dome);
  root.add(lhGroup);
}

/** 霓虹天际夜环 InstancedMesh 地标：高架桥墩、远景亮窗摩天楼群与全息灯牌 */
function populateNeonLandmarks(frames, root, textures) {
  const rng = createPrng(8222);
  const p = new THREE.Vector3();
  const t = new THREE.Vector3();
  const n = new THREE.Vector3();
  const r = new THREE.Vector3();

  // 1. 高架双侧边缘桥墩（偏移至 ±7.6 单位，彻底让开中央赛道灭点）
  const pierCount = 32;
  const pierGeo = new THREE.BoxGeometry(1.4, 28, 1.4);
  const pierMat = new THREE.MeshStandardMaterial({ color: 0x161b36, roughness: 0.62, metalness: 0.45 });
  const pierInst = new THREE.InstancedMesh(pierGeo, pierMat, pierCount * 2);
  const dummy = new THREE.Object3D();
  let pCursor = 0;
  for (let i = 0; i < pierCount; i++) {
    const s = i / pierCount;
    const nearCrossing = Math.abs(s - 0.48) < 0.055 || s < 0.05 || s > 0.96;
    sampleTrackFrame(frames, s, p, t, n, r);
    for (const side of [-1, 1]) {
      if (nearCrossing) {
        dummy.scale.set(0, 0, 0);
      } else {
        dummy.position.set(p.x + r.x * side * 7.6, p.y - DECK_DEPTH - 14.0, p.z + r.z * side * 7.6);
        dummy.rotation.set(0, Math.atan2(t.x, t.z), 0);
        dummy.scale.set(1, 1, 1);
      }
      dummy.updateMatrix();
      pierInst.setMatrixAt(pCursor++, dummy.matrix);
    }
  }
  pierInst.instanceMatrix.needsUpdate = true;
  root.add(pierInst);

  // 2. 108 座错落远景亮窗摩天楼群（环绕赛道外围，顶部留出 65% 星夜天空）
  const bldgCount = 108;
  const bldgGeo = new THREE.BoxGeometry(1, 1, 1);
  const bldgMat = new THREE.MeshStandardMaterial({
    color: 0x151a33,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: textures.buildingWindows,
    emissiveIntensity: 0.95,
    roughness: 0.6,
    metalness: 0.35,
  });
  const bldgInst = new THREE.InstancedMesh(bldgGeo, bldgMat, bldgCount);
  for (let i = 0; i < bldgCount; i++) {
    const angle = (i / bldgCount) * Math.PI * 2 + (rng() - 0.5) * 0.08;
    const radius = 175 + rng() * 140;
    const w = 14 + rng() * 20;
    const d = 14 + rng() * 20;
    const h = 24 + rng() * 68;
    dummy.position.set(Math.cos(angle) * radius, -10 + h * 0.5, Math.sin(angle) * radius);
    dummy.rotation.set(0, rng() * Math.PI, 0);
    dummy.scale.set(w, h, d);
    dummy.updateMatrix();
    bldgInst.setMatrixAt(i, dummy.matrix);
  }
  bldgInst.instanceMatrix.needsUpdate = true;
  root.add(bldgInst);

  // 3. 6 块带霓虹字标与扫描线的全息广告牌（位于高架弯外侧，杜绝纯色空白块）
  const signGeo = new THREE.PlaneGeometry(10.5, 5.2);
  const signMat = new THREE.MeshBasicMaterial({
    map: textures.holoBillboard,
    transparent: true,
    opacity: 0.86,
    side: THREE.DoubleSide,
  });
  for (let i = 0; i < 6; i++) {
    const s = wrap01(0.14 + i * 0.155);
    sampleTrackFrame(frames, s, p, t, n, r);
    const sign = new THREE.Mesh(signGeo, signMat);
    const side = i % 2 === 0 ? 1 : -1;
    sign.position.copy(p).addScaledVector(r, side * 15.5).addScaledVector(n, 6.8);
    sign.lookAt(p.x, p.y + 4.0, p.z);
    root.add(sign);
  }
}

/** 创建双赛道世界管理器（一次性构建两赛道，切换仅切显隐） */
export function createTrackWorld(textures) {
  const group = new THREE.Group();
  const palmTrack = buildSingleTrack(definePalmCoveSpec(), textures);
  const neonTrack = buildSingleTrack(defineNeonSkylineSpec(), textures);

  group.add(palmTrack.root);
  group.add(neonTrack.root);

  const tracks = {
    palm_cove: palmTrack,
    neon_skyline: neonTrack,
  };
  let activeTrack = palmTrack;
  neonTrack.root.visible = false;

  const nearestAnchors = [
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
  ];
  const top4Dist = new Float64Array(4);
  const top4Idx = new Int32Array(4);

  function setActiveTrack(trackId) {
    activeTrack = tracks[trackId] || palmTrack;
    palmTrack.root.visible = activeTrack === palmTrack;
    neonTrack.root.visible = activeTrack === neonTrack;
    return activeTrack;
  }

  /**
   * 零分配时序窗口空间投影：输出赛道高度、侧倾路面高度修正、表面类型与护栏边界
   */
  function projectToTrack(worldPos, prevS, outSample, windowHalf = 0.055) {
    const tr = activeTrack;
    projectPointOnFrames(tr.frames, worldPos, prevS, windowHalf, outSample);

    const s = outSample.s;
    const lat = outSample.lateralOffset;

    // 侧倾路面基准高度 = 中心点高度 + 横向偏移在世界 Y 轴上的侧倾抬升
    let groundY = outSample.point.y + lat * outSample.right.y;
    let surfaceKind = 'asphalt';
    let leftWallOffset = -(ROAD_HALF_W + CURB_W);
    let rightWallOffset = ROAD_HALF_W + CURB_W;
    let rampLaunchVy = 0;
    let inTunnel = false;

    for (const tun of tr.spec.tunnels) {
      if (s >= tun.sStart && s <= tun.sEnd) {
        inTunnel = true;
        break;
      }
    }

    for (const sc of tr.spec.shortcuts) {
      if (s >= sc.sStart && s <= sc.sEnd) {
        if (sc.side < 0) {
          leftWallOffset = -(ROAD_HALF_W + CURB_W + sc.extraWidth - 0.6);
          if (lat < -(ROAD_HALF_W + CURB_W * 0.6)) {
            surfaceKind = 'offroad_sand';
          }
        } else {
          rightWallOffset = ROAD_HALF_W + CURB_W + sc.extraWidth - 0.6;
          if (lat > ROAD_HALF_W + CURB_W * 0.6) {
            surfaceKind = 'offroad_sand';
          }
        }
      }
    }

    if (surfaceKind === 'asphalt' && Math.abs(lat) > ROAD_HALF_W) {
      surfaceKind = 'curb';
      groundY += 0.07;
    }

    // 检查彩虹加速带
    for (const bs of tr.spec.boostPads) {
      const ds = Math.abs(((s - bs + 1.5) % 1) - 0.5);
      if (ds < 0.0085 && Math.abs(lat) < 3.0) {
        surfaceKind = 'boost_pad';
        break;
      }
    }

    // 检查木栈道起跳斜坡
    for (const rp of tr.spec.ramps) {
      if (s >= rp.sStart && s <= rp.sEnd && Math.abs(lat) < ROAD_HALF_W * 0.76) {
        const f = clamp((s - rp.sStart) / (rp.sEnd - rp.sStart), 0, 1);
        groundY += Math.pow(f, 1.35) * rp.height + 0.08;
        if (f > 0.86) {
          surfaceKind = 'ramp_lip';
          rampLaunchVy = rp.launchVy;
        }
      }
    }

    outSample.groundY = groundY;
    outSample.heightOffset = worldPos.y - groundY;
    outSample.surfaceKind = surfaceKind;
    outSample.leftWallOffset = leftWallOffset;
    outSample.rightWallOffset = rightWallOffset;
    outSample.rampLaunchVy = rampLaunchVy;
    outSample.inTunnel = inTunnel;
    return outSample;
  }

  /** 零堆分配前 4 最近邻扫描：获取离焦点最近的 4 个常驻点光源锚点 */
  function getNearestLightAnchors(focusPos) {
    const anchors = activeTrack.lightAnchors;
    if (!anchors || anchors.length === 0) return nearestAnchors;
    for (let k = 0; k < 4; k++) {
      top4Dist[k] = Infinity;
      top4Idx[k] = 0;
    }
    for (let i = 0; i < anchors.length; i++) {
      const d = anchors[i].distanceToSquared(focusPos);
      if (d < top4Dist[3]) {
        let pos = 3;
        while (pos > 0 && d < top4Dist[pos - 1]) {
          top4Dist[pos] = top4Dist[pos - 1];
          top4Idx[pos] = top4Idx[pos - 1];
          pos--;
        }
        top4Dist[pos] = d;
        top4Idx[pos] = i;
      }
    }
    for (let k = 0; k < 4; k++) {
      const idx = top4Dist[k] < Infinity ? top4Idx[k] : k % anchors.length;
      nearestAnchors[k].copy(anchors[idx]);
    }
    return nearestAnchors;
  }

  function updateDynamicTrack(dt, elapsed) {
    // UV 滚动彩虹加速带箭头（零材质克隆）
    textures.boostPad.offset.y = -(elapsed * 1.65) % 1;
    if (palmTrack.oceanMat) {
      palmTrack.oceanMat.uniforms.uTime.value = elapsed;
    }
  }

  function dispose() {
    group.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) m.dispose();
      }
    });
  }

  return {
    group,
    tracks,
    getActiveTrack: () => activeTrack,
    setActiveTrack,
    projectToTrack,
    sampleFrameAtS: (s, p, t, n, r) => sampleTrackFrame(activeTrack.frames, s, p, t, n, r),
    getNearestLightAnchors,
    updateDynamicTrack,
    warmupObjects: [palmTrack.root, neonTrack.root],
    dispose,
  };
}
