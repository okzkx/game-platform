/**
 * L1 立体群岛战场环境
 * 职责边界：无缝衔接海平线（fres <= 0.35 零灰白带）+ 噪点聚簇随机浪花海面、12 座 12 棱有机噪点 + 世界 Y 水平砂岩岩层
 * 可穿飞海蚀拱门、垂挂不规则双色绿草冠、8 座群岛、4 座风车、红白复古灯塔与平滑法线融合三段手绘积云海。
 */
import * as THREE from 'three';
import { clamp, closestPointOnSegment, createRng, lerp } from './skyMath.js';
import {
  attachOutlineNormals,
  createCelToonMaterial,
  createInkOutlineMaterial,
  createLighthouseStripeTexture,
  mergeStaticParts,
  SKY_PALETTE,
  weldSmoothNormalsPreserveUv,
} from './nprPipeline.js';

export const ARENA_RADIUS = 330;

/** 构造海天无缝衔接（低角菲涅耳 <=0.35 零灰白带）与随机噪点聚簇浪花的动漫海面 */
function createAnimeOcean(celUniforms, disposables) {
  const geo = new THREE.PlaneGeometry(1560, 1560, 96, 96);
  geo.rotateX(-Math.PI / 2);

  const uniforms = {
    uTime: celUniforms.uTime,
    uDuskMix: celUniforms.uDuskMix,
    uSunDir: celUniforms.uSunDir,
    uFogColor: celUniforms.uFogColor,
    uDeepDay: { value: new THREE.Color(SKY_PALETTE.oceanDayDeep) },
    uMidDay: { value: new THREE.Color(SKY_PALETTE.oceanDayMid) },
    uShallowDay: { value: new THREE.Color(SKY_PALETTE.oceanDayShallow) },
    uDeepDusk: { value: new THREE.Color(SKY_PALETTE.oceanDuskDeep) },
    uMidDusk: { value: new THREE.Color(SKY_PALETTE.oceanDuskMid) },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    fog: false,
    toneMapped: false,
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorldPos;
      varying float vWaveH;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float w1 = sin(wp.x * 0.042 + uTime * 1.15) * cos(wp.z * 0.036 - uTime * 0.92);
        float w2 = sin((wp.x + wp.z) * 0.075 - uTime * 1.65) * 0.45;
        wp.y += (w1 + w2) * 0.44;
        vWaveH = w1 + w2;
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uDuskMix;
      uniform vec3 uSunDir;
      uniform vec3 uFogColor;
      uniform vec3 uDeepDay;
      uniform vec3 uMidDay;
      uniform vec3 uShallowDay;
      uniform vec3 uDeepDusk;
      uniform vec3 uMidDusk;
      varying vec3 vWorldPos;
      varying float vWaveH;

      float hash21(vec2 p) {
        p = fract(p * vec2(234.34, 435.345));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }

      // 噪声阈值聚簇、随机尺度和偏转角的手绘浪花簇（彻底杜绝同尺寸规整戳印）
      float evalClusteredFoam(vec2 xz, float timeSec) {
        vec2 drift = vec2(timeSec * 1.6, -timeSec * 0.9);
        vec2 uv = (xz + drift) * vec2(0.055, 0.14);
        vec2 id = floor(uv);
        vec2 gv = fract(uv) - 0.5;
        float h1 = hash21(id);
        float h2 = hash21(id + 19.37);
        // 仅 42% 晶格聚簇出浪，避免均匀网格覆盖
        if (h1 < 0.58) return 0.0;
        float ang = (h2 - 0.5) * 0.85;
        float ca = cos(ang);
        float sa = sin(ang);
        vec2 ruv = mat2(ca, -sa, sa, ca) * (gv - (vec2(h1, h2) - 0.5) * 0.36);
        float sc = mix(0.55, 1.45, fract(h1 * 13.7));
        float rx = ruv.x / (0.34 * sc);
        float ry = ruv.y / (0.085 * sc);
        float d = rx * rx + ry * ry;
        return 1.0 - smoothstep(0.45, 0.95, d);
      }

      void main() {
        vec3 V = normalize(cameraPosition - vWorldPos);
        float nx = cos(vWorldPos.x * 0.082 + uTime * 1.35) * 0.055
                 + sin(vWorldPos.z * 0.13 - uTime * 1.8) * 0.03;
        float nz = sin(vWorldPos.z * 0.078 - uTime * 1.28) * 0.055
                 + cos(vWorldPos.x * 0.12 + uTime * 1.6) * 0.03;
        vec3 N = normalize(vec3(nx, 1.0, nz));

        // 严格封顶低角菲涅耳 <= 0.35 并直插天空地平底色（零中性灰白带）
        float ndv = max(dot(N, V), 0.0);
        float fresnel = min(0.35, pow(1.0 - ndv, 5.0));

        float bayDist = length(vWorldPos.xz);
        float shallowMask = 1.0 - smoothstep(42.0, 240.0, bayDist);
        vec3 deepSea = mix(uDeepDay, uDeepDusk, uDuskMix);
        vec3 midSea = mix(uMidDay, uMidDusk, uDuskMix);
        vec3 baseCol = mix(deepSea, midSea, 0.42);
        baseCol = mix(baseCol, uShallowDay, shallowMask * 0.38 * (1.0 - uDuskMix * 0.75));

        // 赛璐璐波峰波谷硬切明暗
        float crest = smoothstep(0.30, 0.36, vWaveH) * 0.14;
        float trough = smoothstep(-0.34, -0.42, vWaveH) * 0.10;
        baseCol = baseCol * (1.0 + crest - trough);

        // 聚簇随机浪花（随视距自然衰减）
        float camDist = length(cameraPosition - vWorldPos);
        float foamAtten = 1.0 - smoothstep(140.0, 390.0, camDist);
        float foam = (evalClusteredFoam(vWorldPos.xz, uTime) + evalClusteredFoam(vWorldPos.xz * 1.47 + 41.2, uTime * 0.8) * 0.65) * foamAtten;
        foam = clamp(foam, 0.0, 1.0);
        vec3 foamCol = mix(vec3(0.92, 0.97, 1.0), vec3(0.98, 0.76, 0.56), uDuskMix);

        // 硬切细长水平断续动漫碎金波光（晴空象牙白细闪 / 黄昏 #FFB255 断续碎金条，彻底告别软白雾团与平滑沙洲）
        vec3 H = normalize(normalize(uSunDir) + V);
        float specBase = pow(max(dot(N, H), 0.0), mix(155.0, 32.0, uDuskMix));
        float dashWave = sin(vWorldPos.z * 1.15 + sin(vWorldPos.x * 0.22) * 2.1 - uTime * 2.6)
                       * cos(vWorldPos.x * 0.28 + uTime * 1.15);
        float dashGate = step(0.46, dashWave);
        float specMask = step(mix(0.50, 0.28, uDuskMix), specBase) * dashGate;
        vec3 specCol = mix(vec3(1.0, 0.96, 0.84), vec3(1.0, 0.698, 0.333), uDuskMix);

        vec3 col = mix(baseCol, uFogColor, fresnel * 0.58);
        col = mix(col, foamCol, foam * 0.52);
        col = mix(col, specCol, specMask * mix(0.62, 0.88, uDuskMix));

        // 远海先过渡到晴空蓝 #1D6FB8 / 暮海紫再柔和汇入地平线色，彻底无灰白带
        float midFade = smoothstep(240.0, 520.0, camDist);
        col = mix(col, mix(uMidDay, uMidDusk, uDuskMix), midFade * 0.45);
        float horFade = smoothstep(420.0, 760.0, camDist);
        col = mix(col, uFogColor, horFade * 0.92);

        gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0;
  mesh.renderOrder = -2;
  disposables.push(geo, mat);
  return { mesh, uniforms };
}

/** 构造锯齿状长短不一自然垂挂的双色绿草冠（亮草顶 #82AD3C + 垂挂锯齿边 #3E6B2A） */
function createDrapedGrassCrown(rx, rz, thickness, rng) {
  const geo = new THREE.CylinderGeometry(rx * 0.96, rx * 1.09, thickness, 22, 2);
  geo.scale(1.0, 1.0, rz / Math.max(0.1, rx));
  const phase = rng() * Math.PI * 2;
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const ang = Math.atan2(vz, vx);
    const edgeWobble = 1.0 + 0.14 * Math.sin(ang * 3.0 + phase) + 0.1 * Math.cos(ang * 7.0 - phase);
    // 锯齿状错落垂挂草缕沿岩壁自然下垂
    const tooth = Math.pow(Math.abs(Math.sin(ang * 6.0 + phase)), 0.72) * (1.6 + 1.25 * Math.abs(Math.cos(ang * 3.0 - phase)));
    const drape = vy < 0 ? -tooth : Math.sin(ang * 3.0 + phase) * 0.28;
    pos.setXYZ(i, vx * edgeWobble, vy + drape, vz * edgeWobble);
  }
  geo.computeVertexNormals();
  return geo;
}

/** 构造单座 12 棱有机噪点红褐砂岩海蚀拱门与解析穿飞/碰撞数据 */
function appendSeaArchParts(parts, arch, rng) {
  const { x, z, yaw, clearW, clearH } = arch;
  const pillarR = 4.6 + rng() * 1.3;
  const halfSpan = clearW * 0.5 + pillarR * 0.75;
  const deckY = clearH + 3.8;

  const rootMat = new THREE.Matrix4().makeTranslation(x, 0, z);
  const rotMat = new THREE.Matrix4().makeRotationY(yaw);
  const xform = rootMat.multiply(rotMat);
  const localMat = new THREE.Matrix4();

  // 左右 12 棱有机海蚀岩柱（高分段 + 非对称顶点扰动打散八棱柱木桩感）
  for (const side of [-1, 1]) {
    const pGeo = new THREE.CylinderGeometry(pillarR * 0.84, pillarR * 1.28, deckY + 4.0, 12, 5);
    const pos = pGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const ang = Math.atan2(vz, vx);
      const ledge = 1.0 + 0.11 * Math.sin(vy * 0.36 + side * 1.7) + 0.09 * Math.cos(ang * 3.0 + vy * 0.18);
      pos.setXYZ(i, vx * ledge, vy, vz * ledge);
    }
    pGeo.computeVertexNormals();
    localMat.makeTranslation(side * halfSpan, (deckY - 2.0) * 0.5, 0);
    parts.push({
      geo: pGeo,
      matrix: xform.clone().multiply(localMat),
      color: SKY_PALETTE.sandstoneBright,
    });
  }

  // 顶部圆弧海蚀石桥拱顶（留出 clearW × clearH 宽阔净空）
  const archR = halfSpan;
  const tubeR = 3.9 + rng() * 0.8;
  const torusGeo = new THREE.TorusGeometry(archR, tubeR, 10, 18, Math.PI);
  const tPos = torusGeo.attributes.position;
  for (let i = 0; i < tPos.count; i++) {
    const vx = tPos.getX(i);
    const vy = tPos.getY(i);
    const vz = tPos.getZ(i);
    const squashY = vy > archR * 0.5 ? lerp(1.0, 0.74, (vy - archR * 0.5) / (archR * 0.5)) : 1.0;
    const rough = 1.0 + 0.09 * Math.sin(vx * 0.38 + vz * 0.45);
    tPos.setXYZ(i, vx, vy * squashY * rough, vz * 1.24);
  }
  torusGeo.computeVertexNormals();
  localMat.makeTranslation(0, clearH - archR * 0.32, 0);
  parts.push({
    geo: torusGeo,
    matrix: xform.clone().multiply(localMat),
    color: SKY_PALETTE.sandstoneBright,
  });

  // 不规则垂挂双层鲜亮绿草冠帽（抬高 0.65 彻底覆盖拱顶，杜绝岩顶露橙块穿帮）
  const grassLower = createDrapedGrassCrown(halfSpan * 0.85, halfSpan * 0.36, 2.2, rng);
  localMat.makeTranslation(0, clearH + archR * 0.44 + 0.65, 0);
  parts.push({ geo: grassLower, matrix: xform.clone().multiply(localMat), color: SKY_PALETTE.islandGrassEdge });
  const grassUpper = createDrapedGrassCrown(halfSpan * 0.69, halfSpan * 0.28, 1.5, rng);
  localMat.makeTranslation(0, clearH + archR * 0.52 + 0.78, 0);
  parts.push({ geo: grassUpper, matrix: xform.clone().multiply(localMat), color: SKY_PALETTE.islandGrassTop });

  const normal = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)).normalize();
  const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)).normalize();
  const center = new THREE.Vector3(x, clearH * 0.52, z);

  return {
    gate: {
      id: arch.id,
      center,
      normal,
      right,
      halfW: clearW * 0.48,
      halfH: clearH * 0.48,
      cooldown: 0,
    },
    capsules: [
      {
        a: new THREE.Vector3(x - right.x * halfSpan, 0, z - right.z * halfSpan),
        b: new THREE.Vector3(x - right.x * halfSpan, deckY, z - right.z * halfSpan),
        r: pillarR * 0.98,
      },
      {
        a: new THREE.Vector3(x + right.x * halfSpan, 0, z + right.z * halfSpan),
        b: new THREE.Vector3(x + right.x * halfSpan, deckY, z + right.z * halfSpan),
        r: pillarR * 0.98,
      },
      {
        a: new THREE.Vector3(x - right.x * halfSpan, clearH + archR * 0.36, z - right.z * halfSpan),
        b: new THREE.Vector3(x + right.x * halfSpan, clearH + archR * 0.36, z + right.z * halfSpan),
        r: tubeR * 0.95,
      },
    ],
  };
}

/** 构造平滑法线融合手绘积云单朵几何体（多球软融 + 位置焊缝平滑，告别低模切面） */
function createSmoothCumulusGeometry() {
  const puffs = [
    [0, 0.35, 0, 1.15, 0.68, 0.95],
    [-0.85, 0.05, 0.12, 0.78, 0.52, 0.74],
    [0.88, 0.08, -0.08, 0.82, 0.54, 0.72],
    [-0.36, 0.14, 0.58, 0.66, 0.46, 0.62],
    [0.42, 0.12, -0.54, 0.64, 0.44, 0.6],
  ];
  const parts = [];
  const m = new THREE.Matrix4();
  for (let i = 0; i < puffs.length; i++) {
    const [px, py, pz, sx, sy, sz] = puffs[i];
    const g = new THREE.SphereGeometry(1.0, 14, 10);
    g.scale(sx, sy, sz);
    m.makeTranslation(px, py, pz);
    parts.push({ geo: g, matrix: m.clone(), color: '#ffffff' });
  }
  const merged = mergeStaticParts(parts);
  for (let i = 0; i < parts.length; i++) parts[i].geo.dispose();
  weldSmoothNormalsPreserveUv(merged, 400);
  return merged;
}

/** 构造旋转风车（白墙 + 猩红锥顶 + 4 片黄铜边风车叶） */
function createWindmill(celUniforms, inkMat, disposables) {
  const root = new THREE.Group();
  const wallGeo = new THREE.CylinderGeometry(1.75, 2.55, 8.6, 12);
  attachOutlineNormals(wallGeo);
  const roofGeo = new THREE.ConeGeometry(2.35, 3.4, 12);
  attachOutlineNormals(roofGeo);

  const wallMat = createCelToonMaterial('#f7f0e2', celUniforms);
  const roofMat = createCelToonMaterial(SKY_PALETTE.kestrelRed, celUniforms);
  const bladeMat = createCelToonMaterial('#f2dfb8', celUniforms);

  const wall = new THREE.Mesh(wallGeo, wallMat);
  wall.position.y = 4.3;
  const wallInk = new THREE.Mesh(wallGeo, inkMat);
  wallInk.position.y = 4.3;

  const roof = new THREE.Mesh(roofGeo, roofMat);
  roof.position.y = 10.3;
  const roofInk = new THREE.Mesh(roofGeo, inkMat);
  roofInk.position.y = 10.3;

  const rotor = new THREE.Group();
  rotor.position.set(0, 7.6, 2.05);
  const hubGeo = new THREE.CylinderGeometry(0.42, 0.48, 0.7, 10);
  hubGeo.rotateX(Math.PI / 2);
  rotor.add(new THREE.Mesh(hubGeo, roofMat));

  const bladeGeo = new THREE.BoxGeometry(0.92, 4.8, 0.14);
  bladeGeo.translate(0, 2.7, 0);
  attachOutlineNormals(bladeGeo);
  for (let i = 0; i < 4; i++) {
    const b = new THREE.Mesh(bladeGeo, bladeMat);
    b.rotation.z = (i * Math.PI) / 2;
    rotor.add(b);
  }

  root.add(wall, wallInk, roof, roofInk, rotor);
  disposables.push(wallGeo, roofGeo, hubGeo, bladeGeo, wallMat, roofMat, bladeMat);
  return { root, rotor };
}

/** 构造海湾地标红白条纹复古灯塔 */
function createBayLighthouse(celUniforms, inkMat, disposables) {
  const root = new THREE.Group();
  const stripeTex = createLighthouseStripeTexture(128);
  const towerGeo = new THREE.CylinderGeometry(2.1, 3.6, 18.0, 14);
  attachOutlineNormals(towerGeo);
  const galleryGeo = new THREE.CylinderGeometry(3.1, 2.9, 1.1, 14);
  attachOutlineNormals(galleryGeo);
  const domeGeo = new THREE.ConeGeometry(2.75, 3.2, 14);
  attachOutlineNormals(domeGeo);
  const lampGeo = new THREE.CylinderGeometry(1.7, 1.7, 2.6, 12);

  const towerMat = createCelToonMaterial('#ffffff', celUniforms, { map: stripeTex });
  const trimMat = createCelToonMaterial(SKY_PALETTE.brassDark, celUniforms);
  const domeMat = createCelToonMaterial(SKY_PALETTE.kestrelRed, celUniforms);
  const lampMat = new THREE.MeshBasicMaterial({ color: '#fff3c4' });

  const tower = new THREE.Mesh(towerGeo, towerMat);
  tower.position.y = 9.0;
  const towerInk = new THREE.Mesh(towerGeo, inkMat);
  towerInk.position.y = 9.0;

  const gallery = new THREE.Mesh(galleryGeo, trimMat);
  gallery.position.y = 18.2;
  const lamp = new THREE.Mesh(lampGeo, lampMat);
  lamp.position.y = 19.9;
  const dome = new THREE.Mesh(domeGeo, domeMat);
  dome.position.y = 22.8;
  const domeInk = new THREE.Mesh(domeGeo, inkMat);
  domeInk.position.y = 22.8;

  root.add(tower, towerInk, gallery, lamp, dome, domeInk);
  disposables.push(stripeTex, towerGeo, galleryGeo, domeGeo, lampGeo, towerMat, trimMat, domeMat, lampMat);
  return { root, lampMat };
}

/** 构建完整立体群岛海湾战场 */
export function createArchipelagoWorld(celUniforms) {
  const group = new THREE.Group();
  const disposables = [];
  const rng = createRng(121188);

  const ocean = createAnimeOcean(celUniforms, disposables);
  group.add(ocean.mesh);

  // 世界 Y 向水平岩层赛璐璐材质 + 同色系深红褐地形墨线
  const terrainMat = createCelToonMaterial('#ffffff', celUniforms, {
    vertexColors: true,
    rockStrata: true,
    rimGain: 0.72,
  });
  const terrainInkMat = createInkOutlineMaterial('terrain');
  disposables.push(terrainMat, terrainInkMat);

  // 12 座可穿飞红褐海蚀石拱门（宽 22–30、高 18–26，环绕海湾与主通道，留出 >=65% 开阔空域）
  const archSpecs = [
    { id: 0, x: 0, z: -72, yaw: 0.05, clearW: 28, clearH: 23 },
    { id: 1, x: 64, z: -115, yaw: -0.42, clearW: 26, clearH: 22 },
    { id: 2, x: -72, z: -118, yaw: 0.48, clearW: 26, clearH: 21 },
    { id: 3, x: 128, z: -48, yaw: -1.05, clearW: 28, clearH: 24 },
    { id: 4, x: -132, z: -38, yaw: 1.12, clearW: 25, clearH: 22 },
    { id: 5, x: 138, z: 62, yaw: -1.88, clearW: 27, clearH: 24 },
    { id: 6, x: -136, z: 74, yaw: 1.92, clearW: 26, clearH: 22 },
    { id: 7, x: 58, z: 144, yaw: 2.75, clearW: 29, clearH: 25 },
    { id: 8, x: -64, z: 148, yaw: -2.68, clearW: 24, clearH: 21 },
    { id: 9, x: 0, z: -195, yaw: 0.12, clearW: 30, clearH: 26 },
    { id: 10, x: 185, z: -145, yaw: -0.78, clearW: 26, clearH: 22 },
    { id: 11, x: -188, z: -148, yaw: 0.82, clearW: 25, clearH: 22 },
  ];

  const staticParts = [];
  const archGates = [];
  const colliders = [];

  for (let i = 0; i < archSpecs.length; i++) {
    const built = appendSeaArchParts(staticParts, archSpecs[i], rng);
    archGates.push(built.gate);
    for (let c = 0; c < built.capsules.length; c++) colliders.push(built.capsules[c]);
  }

  // 8 座平顶红褐峡谷岛屿（含中央偏北灯塔岛与 4 座风车高地岛）
  const islandSpecs = [
    { x: 0, z: 22, r: 19, h: 12, lighthouse: true },
    { x: -94, z: 22, r: 24, h: 16, windmill: true },
    { x: 96, z: 18, r: 22, h: 15, windmill: true },
    { x: 102, z: -158, r: 28, h: 21, windmill: true },
    { x: -108, z: -162, r: 26, h: 19, windmill: true },
    { x: 208, z: 22, r: 34, h: 24 },
    { x: -214, z: 14, r: 32, h: 22 },
    { x: 6, z: 216, r: 36, h: 25 },
  ];

  const windmills = [];
  const lighthousePos = new THREE.Vector3(0, 22, 22);
  let lighthouse = null;
  const _m = new THREE.Matrix4();

  for (let i = 0; i < islandSpecs.length; i++) {
    const isl = islandSpecs[i];
    const cliffGeo = new THREE.CylinderGeometry(isl.r * 0.82, isl.r * 1.22, isl.h + 4, 14, 4);
    const cPos = cliffGeo.attributes.position;
    for (let v = 0; v < cPos.count; v++) {
      const vx = cPos.getX(v);
      const vy = cPos.getY(v);
      const vz = cPos.getZ(v);
      const ang = Math.atan2(vz, vx);
      const n = 1.0 + 0.11 * Math.sin(ang * 4.0 + i) + 0.06 * Math.cos(vy * 0.35 + ang * 3.0);
      cPos.setXYZ(v, vx * n, vy, vz * n);
    }
    cliffGeo.computeVertexNormals();
    _m.makeTranslation(isl.x, (isl.h - 4) * 0.5, isl.z);
    staticParts.push({ geo: cliffGeo, matrix: _m.clone(), color: SKY_PALETTE.sandstoneBright });

    // 岛顶有机垂挂双色绿草冠
    const grassEdge = createDrapedGrassCrown(isl.r * 0.88, isl.r * 0.88, 2.2, rng);
    _m.makeTranslation(isl.x, isl.h + 0.3, isl.z);
    staticParts.push({ geo: grassEdge, matrix: _m.clone(), color: SKY_PALETTE.islandGrassEdge });
    const grassTop = createDrapedGrassCrown(isl.r * 0.72, isl.r * 0.72, 1.5, rng);
    _m.makeTranslation(isl.x, isl.h + 1.05, isl.z);
    staticParts.push({ geo: grassTop, matrix: _m.clone(), color: SKY_PALETTE.islandGrassTop });

    colliders.push({
      a: new THREE.Vector3(isl.x, 0, isl.z),
      b: new THREE.Vector3(isl.x, isl.h + 1.5, isl.z),
      r: isl.r * 0.96,
    });

    if (isl.lighthouse) {
      lighthouse = createBayLighthouse(celUniforms, terrainInkMat, disposables);
      lighthouse.root.position.set(isl.x, isl.h + 1.5, isl.z);
      group.add(lighthouse.root);
      lighthousePos.set(isl.x, isl.h + 14.0, isl.z);
      colliders.push({
        a: new THREE.Vector3(isl.x, isl.h, isl.z),
        b: new THREE.Vector3(isl.x, isl.h + 23.0, isl.z),
        r: 4.2,
      });
    }
    if (isl.windmill) {
      const wm = createWindmill(celUniforms, terrainInkMat, disposables);
      wm.root.position.set(isl.x + (rng() - 0.5) * 6, isl.h + 1.5, isl.z + (rng() - 0.5) * 6);
      wm.root.rotation.y = Math.atan2(-isl.x, -isl.z);
      group.add(wm.root);
      windmills.push({ rotor: wm.rotor, speed: 1.1 + rng() * 0.5 });
    }
  }

  // 合批全部 12 座拱门与 8 座岛屿（本体 + terrain 地形墨线共 2 DrawCall）
  const mergedTerrainGeo = mergeStaticParts(staticParts);
  for (let i = 0; i < staticParts.length; i++) staticParts[i].geo.dispose();
  disposables.push(mergedTerrainGeo);

  const terrainMesh = new THREE.Mesh(mergedTerrainGeo, terrainMat);
  const terrainInk = new THREE.Mesh(mergedTerrainGeo, terrainInkMat);
  group.add(terrainMesh, terrainInk);

  // 28 朵平滑融合三段手绘积云（无描边，仅分布外圈与高空，主空域留白 >=65%）
  const cloudGeo = createSmoothCumulusGeometry();
  const cloudMat = createCelToonMaterial(SKY_PALETTE.cloudWarm, celUniforms, { isCloud: true });
  const cloudCount = 28;
  const cloudInst = new THREE.InstancedMesh(cloudGeo, cloudMat, cloudCount);
  cloudInst.frustumCulled = false;
  disposables.push(cloudGeo, cloudMat, cloudInst);

  const cloudZones = [];
  const dummy = new THREE.Object3D();
  for (let c = 0; c < cloudCount; c++) {
    const ang = (c / cloudCount) * Math.PI * 2 + (rng() - 0.5) * 0.18;
    const isHigh = c % 3 === 0;
    const dist = isHigh ? 145 + rng() * 145 : 230 + rng() * 140;
    const cx = Math.cos(ang) * dist;
    const cz = Math.sin(ang) * dist;
    const cy = isHigh ? 98 + rng() * 44 : 28 + rng() * 34;
    const sc = 13 + rng() * 9;
    dummy.position.set(cx, cy, cz);
    dummy.rotation.set(0, rng() * Math.PI * 2, 0);
    dummy.scale.set(sc, sc * (0.85 + rng() * 0.25), sc * (0.9 + rng() * 0.2));
    dummy.updateMatrix();
    cloudInst.setMatrixAt(c, dummy.matrix);
    cloudZones.push({ x: cx, y: cy, z: cz, r: sc * 1.45 });
  }
  cloudInst.instanceMatrix.needsUpdate = true;
  group.add(cloudInst);

  const _closest = new THREE.Vector3();
  const _dayLampCol = new THREE.Color('#fff4d0');
  const _duskLampCol = new THREE.Color('#ffd87a');

  function update(dt, duskMix) {
    if (lighthouse) {
      lighthouse.lampMat.color.copy(_dayLampCol).lerp(_duskLampCol, duskMix);
    }
    for (let i = 0; i < windmills.length; i++) {
      windmills[i].rotor.rotation.z -= windmills[i].speed * dt;
    }
    for (let i = 0; i < archGates.length; i++) {
      if (archGates[i].cooldown > 0) archGates[i].cooldown = Math.max(0, archGates[i].cooldown - dt);
    }
  }

  function testObstacleCollision(pos, radius, outHit) {
    for (let i = 0; i < colliders.length; i++) {
      const cap = colliders[i];
      const maxR = cap.r + radius;
      const distSq = closestPointOnSegment(
        pos.x,
        pos.y,
        pos.z,
        cap.a.x,
        cap.a.y,
        cap.a.z,
        cap.b.x,
        cap.b.y,
        cap.b.z,
        _closest,
      );
      if (distSq < maxR * maxR) {
        const dist = Math.sqrt(Math.max(distSq, 1e-6));
        outHit.normal.set(
          (pos.x - _closest.x) / dist,
          (pos.y - _closest.y) / dist,
          (pos.z - _closest.z) / dist,
        );
        outHit.penetration = maxR - dist;
        return true;
      }
    }
    return false;
  }

  function checkArchPassThrough(prevPos, currPos) {
    for (let i = 0; i < archGates.length; i++) {
      const g = archGates[i];
      if (g.cooldown > 0) continue;
      const d0 = (prevPos.x - g.center.x) * g.normal.x + (prevPos.z - g.center.z) * g.normal.z;
      const d1 = (currPos.x - g.center.x) * g.normal.x + (currPos.z - g.center.z) * g.normal.z;
      if ((d0 < 0 && d1 >= 0) || (d0 > 0 && d1 <= 0)) {
        const t = Math.abs(d0) / Math.max(1e-5, Math.abs(d0) + Math.abs(d1));
        const ix = lerp(prevPos.x, currPos.x, t) - g.center.x;
        const iy = lerp(prevPos.y, currPos.y, t) - g.center.y;
        const iz = lerp(prevPos.z, currPos.z, t) - g.center.z;
        const localX = ix * g.right.x + iz * g.right.z;
        const ell = (localX / g.halfW) ** 2 + (iy / g.halfH) ** 2;
        if (ell <= 0.92 && currPos.y > 2.5) {
          g.cooldown = 4.0;
          return g.id;
        }
      }
    }
    return -1;
  }

  function sampleCloudMist(pos) {
    let best = 0;
    for (let i = 0; i < cloudZones.length; i++) {
      const cz = cloudZones[i];
      const dx = pos.x - cz.x;
      const dy = pos.y - cz.y;
      const dz = pos.z - cz.z;
      const dSq = dx * dx + dy * dy + dz * dz;
      const rSq = cz.r * cz.r;
      if (dSq < rSq) {
        const s = 1.0 - Math.sqrt(dSq) / cz.r;
        if (s > best) best = s;
      }
    }
    return clamp(best * 0.72, 0, 0.55);
  }

  function resetGateCooldowns() {
    for (let i = 0; i < archGates.length; i++) archGates[i].cooldown = 0;
  }

  function dispose() {
    for (const d of disposables) d.dispose();
  }

  return {
    group,
    archSpecs,
    archGates,
    lighthousePos,
    warmupObjects: [ocean.mesh, terrainMesh, terrainInk, cloudInst],
    update,
    testObstacleCollision,
    checkArchPassThrough,
    sampleCloudMist,
    resetGateCooldowns,
    dispose,
  };
}
