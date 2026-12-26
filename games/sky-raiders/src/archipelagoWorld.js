/**
 * L1 立体群岛战场环境
 * 职责边界：低角菲涅耳 <=0.52 动漫波纹海面、12 座可穿飞红褐砂岩海蚀拱门（净空宽 22–30、高 18–26）、
 * 平顶绿洲群岛、4 座旋转风车、1 座红白复古灯塔（Wave 2 守护地标与黄昏灯束）、110 簇蓬松无描边低模云海
 * （主空域留白 >=65%），以及全部解析穿飞门禁、礁石防撞胶囊体与穿云水雾检测。
 */
import * as THREE from 'three';
import { clamp, closestPointOnSegment, createRng, lerp } from './skyMath.js';
import {
  attachOutlineNormals,
  createInkOutlineMaterial,
  createLighthouseStripeTexture,
  createSandstoneTexture,
  createToonMaterial,
  mergeStaticParts,
  SKY_PALETTE,
  weldSmoothNormalsPreserveUv,
} from './nprPipeline.js';

/** 战场活动半径边界 */
export const ARENA_RADIUS = 330;

/** 构造低角菲涅耳封顶（<=0.52）的三阶动漫波纹海面 */
function createAnimeOcean(disposables) {
  const geo = new THREE.PlaneGeometry(1480, 1480, 96, 96);
  geo.rotateX(-Math.PI / 2);

  const uniforms = {
    uTime: { value: 0 },
    uDuskMix: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.55, 0.72, 0.42).normalize() },
    uDeepDay: { value: new THREE.Color(SKY_PALETTE.oceanDayDeep) },
    uShallowDay: { value: new THREE.Color(SKY_PALETTE.oceanDayShallow) },
    uDeepDusk: { value: new THREE.Color(SKY_PALETTE.oceanDuskDeep) },
    uShallowDusk: { value: new THREE.Color(SKY_PALETTE.oceanDuskShallow) },
    uSkyReflDay: { value: new THREE.Color('#7ec8e8') },
    uSkyReflDusk: { value: new THREE.Color('#d87654') },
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
        wp.y += (w1 + w2) * 0.48;
        vWaveH = w1 + w2;
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uDuskMix;
      uniform vec3 uSunDir;
      uniform vec3 uDeepDay;
      uniform vec3 uShallowDay;
      uniform vec3 uDeepDusk;
      uniform vec3 uShallowDusk;
      uniform vec3 uSkyReflDay;
      uniform vec3 uSkyReflDusk;
      varying vec3 vWorldPos;
      varying float vWaveH;

      void main() {
        vec3 V = normalize(cameraPosition - vWorldPos);
        // 动漫风多频波纹法线
        float nx = cos(vWorldPos.x * 0.085 + uTime * 1.45) * 0.065
                 + sin(vWorldPos.z * 0.14 - uTime * 1.9) * 0.035;
        float nz = sin(vWorldPos.z * 0.082 - uTime * 1.32) * 0.065
                 + cos(vWorldPos.x * 0.13 + uTime * 1.7) * 0.035;
        vec3 N = normalize(vec3(nx, 1.0, nz));

        // 严格封顶低角菲涅耳反射 <= 0.52（彻底防止掠海飞行泛白刺眼）
        float ndv = max(dot(N, V), 0.0);
        float fresnel = min(0.52, 0.04 + 0.48 * pow(1.0 - ndv, 4.0));

        // 中心群岛浅滩碧青过渡 + 赛璐璐三阶海色量化
        float bayDist = length(vWorldPos.xz);
        float shallowMask = 1.0 - smoothstep(45.0, 290.0, bayDist);
        vec3 deepCol = mix(uDeepDay, uDeepDusk, uDuskMix);
        vec3 shallowCol = mix(uShallowDay, uShallowDusk, uDuskMix);
        vec3 baseCol = mix(deepCol, shallowCol, shallowMask * 0.55);

        float crestBand = smoothstep(0.28, 0.34, vWaveH) * 0.16;
        float troughBand = smoothstep(-0.35, -0.45, vWaveH) * 0.12;
        baseCol = baseCol * (1.0 + crestBand - troughBand);

        // 克制动漫浪花白纹
        float ripple = sin(vWorldPos.x * 0.24 + vWorldPos.z * 0.18 + uTime * 2.1)
                     * cos(vWorldPos.x * 0.16 - vWorldPos.z * 0.28 - uTime * 1.6);
        float foam = smoothstep(0.76, 0.84, ripple + vWaveH * 0.22) * (1.0 - smoothstep(220.0, 520.0, bayDist));
        vec3 foamCol = mix(vec3(0.95, 0.98, 1.0), vec3(0.98, 0.78, 0.62), uDuskMix);

        // 太阳波光碎闪（硬切动漫高光点）
        vec3 H = normalize(normalize(uSunDir) + V);
        float spec = smoothstep(0.986, 0.992, max(dot(N, H), 0.0)) * mix(0.55, 0.78, uDuskMix);
        vec3 specCol = mix(vec3(1.0, 0.96, 0.84), vec3(1.0, 0.72, 0.42), uDuskMix);

        vec3 skyRefl = mix(uSkyReflDay, uSkyReflDusk, uDuskMix);
        vec3 col = mix(baseCol, skyRefl, fresnel * 0.52);
        col = mix(col, foamCol, foam * 0.58);
        col += specCol * spec;

        // 远景海天自然溶入地平雾色
        float dist = length(cameraPosition - vWorldPos);
        float horFog = smoothstep(320.0, 720.0, dist);
        vec3 horCol = mix(vec3(0.93, 0.87, 0.70), vec3(0.84, 0.52, 0.38), uDuskMix);
        col = mix(col, horCol, horFog * 0.72);

        gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0;
  mesh.receiveShadow = false;
  mesh.renderOrder = -2;
  disposables.push(geo, mat);
  return { mesh, uniforms };
}

/** 构造单座红褐砂岩海蚀拱门子部件列表与解析穿飞/碰撞数据 */
function appendSeaArchParts(parts, arch, rng) {
  const { x, z, yaw, clearW, clearH } = arch;
  const pillarR = 4.6 + rng() * 1.4;
  const halfSpan = clearW * 0.5 + pillarR * 0.75;
  const deckY = clearH + 3.8;

  const rootMat = new THREE.Matrix4().makeTranslation(x, 0, z);
  const rotMat = new THREE.Matrix4().makeRotationY(yaw);
  const xform = rootMat.multiply(rotMat);
  const localMat = new THREE.Matrix4();

  // 左右粗壮六棱海蚀岩柱（微带有机倾斜与层岩变色）
  for (const side of [-1, 1]) {
    const pGeo = new THREE.CylinderGeometry(pillarR * 0.84, pillarR * 1.24, deckY + 4.0, 7, 3);
    const pos = pGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const n = 1.0 + 0.11 * Math.sin(vy * 0.32 + vx * 0.4 + side) * Math.cos(vz * 0.38);
      pos.setXYZ(i, vx * n, vy, vz * n);
    }
    pGeo.computeVertexNormals();
    localMat.makeTranslation(side * halfSpan, (deckY - 2.0) * 0.5, 0);
    parts.push({
      geo: pGeo,
      matrix: xform.clone().multiply(localMat),
      color: side < 0 ? SKY_PALETTE.sandstoneBright : SKY_PALETTE.sandstoneMid,
    });
    // 水线暗褐礁石基座
    const baseGeo = new THREE.CylinderGeometry(pillarR * 1.32, pillarR * 1.65, 5.2, 7);
    localMat.makeTranslation(side * halfSpan, 1.4, 0);
    parts.push({
      geo: baseGeo,
      matrix: xform.clone().multiply(localMat),
      color: SKY_PALETTE.sandstoneDark,
    });
  }

  // 顶部圆弧海蚀石桥拱顶（留出 clearW × clearH 宽阔净空）
  const archR = halfSpan;
  const tubeR = 3.8 + rng() * 0.9;
  const torusGeo = new THREE.TorusGeometry(archR, tubeR, 7, 14, Math.PI);
  const tPos = torusGeo.attributes.position;
  for (let i = 0; i < tPos.count; i++) {
    const vx = tPos.getX(i);
    const vy = tPos.getY(i);
    const vz = tPos.getZ(i);
    // 顶部展平少许呈现天然砂岩桥脊感，并保证底部弧线净高 >= clearH
    const squashY = vy > archR * 0.5 ? lerp(1.0, 0.72, (vy - archR * 0.5) / (archR * 0.5)) : 1.0;
    const rough = 1.0 + 0.08 * Math.sin(vx * 0.45 + vz * 0.5);
    tPos.setXYZ(i, vx, vy * squashY * rough, vz * 1.28);
  }
  torusGeo.computeVertexNormals();
  localMat.makeTranslation(0, clearH - archR * 0.32, 0);
  parts.push({
    geo: torusGeo,
    matrix: xform.clone().multiply(localMat),
    color: SKY_PALETTE.sandstoneBright,
  });

  // 拱顶绿草台地冠帽（明快地中海绿顶）
  const capGeo = new THREE.CylinderGeometry(halfSpan * 0.72, halfSpan * 0.86, 2.2, 8);
  capGeo.scale(1.0, 1.0, 0.38);
  localMat.makeTranslation(0, clearH + archR * 0.48, 0);
  parts.push({
    geo: capGeo,
    matrix: xform.clone().multiply(localMat),
    color: SKY_PALETTE.islandGrass,
  });

  // 计算拱门世界法向、门心与左右柱胶囊碰撞体
  const normal = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)).normalize();
  const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)).normalize();
  const center = new THREE.Vector3(x, clearH * 0.52, z);

  const leftTop = new THREE.Vector3(x - right.x * halfSpan, deckY, z - right.z * halfSpan);
  const leftBot = new THREE.Vector3(x - right.x * halfSpan, 0, z - right.z * halfSpan);
  const rightTop = new THREE.Vector3(x + right.x * halfSpan, deckY, z + right.z * halfSpan);
  const rightBot = new THREE.Vector3(x + right.x * halfSpan, 0, z + right.z * halfSpan);
  const bridgeL = new THREE.Vector3(x - right.x * halfSpan, clearH + archR * 0.36, z - right.z * halfSpan);
  const bridgeR = new THREE.Vector3(x + right.x * halfSpan, clearH + archR * 0.36, z + right.z * halfSpan);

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
      { a: leftBot, b: leftTop, r: pillarR * 0.98 },
      { a: rightBot, b: rightTop, r: pillarR * 0.98 },
      { a: bridgeL, b: bridgeR, r: tubeR * 0.95 },
    ],
  };
}

/** 构造旋转风车（白墙 + 猩红锥顶 + 4 片黄铜边风车叶） */
function createWindmill(gradientTex, inkMat, disposables) {
  const root = new THREE.Group();
  const wallGeo = new THREE.CylinderGeometry(1.75, 2.55, 8.6, 8);
  attachOutlineNormals(wallGeo);
  const roofGeo = new THREE.ConeGeometry(2.35, 3.4, 8);
  attachOutlineNormals(roofGeo);

  const wallMat = createToonMaterial('#f7f0e2', gradientTex);
  const roofMat = createToonMaterial(SKY_PALETTE.kestrelRed, gradientTex);
  const bladeMat = createToonMaterial('#f2dfb8', gradientTex);

  const wall = new THREE.Mesh(wallGeo, wallMat);
  wall.position.y = 4.3;
  wall.castShadow = true;
  wall.receiveShadow = true;
  const wallInk = new THREE.Mesh(wallGeo, inkMat);
  wallInk.position.y = 4.3;

  const roof = new THREE.Mesh(roofGeo, roofMat);
  roof.position.y = 10.3;
  roof.castShadow = true;
  const roofInk = new THREE.Mesh(roofGeo, inkMat);
  roofInk.position.y = 10.3;

  const rotor = new THREE.Group();
  rotor.position.set(0, 7.6, 2.05);
  const hubGeo = new THREE.CylinderGeometry(0.42, 0.48, 0.7, 8);
  hubGeo.rotateX(Math.PI / 2);
  const hub = new THREE.Mesh(hubGeo, roofMat);
  rotor.add(hub);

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

/** 构造海湾地标红白条纹复古灯塔（Wave 2 守护目标 + 黄昏点亮灯室） */
function createBayLighthouse(gradientTex, inkMat, disposables) {
  const root = new THREE.Group();
  const stripeTex = createLighthouseStripeTexture(128);
  const towerGeo = new THREE.CylinderGeometry(2.1, 3.6, 18.0, 12);
  attachOutlineNormals(towerGeo);
  const galleryGeo = new THREE.CylinderGeometry(3.1, 2.9, 1.1, 12);
  attachOutlineNormals(galleryGeo);
  const domeGeo = new THREE.ConeGeometry(2.75, 3.2, 12);
  attachOutlineNormals(domeGeo);
  const lampGeo = new THREE.CylinderGeometry(1.7, 1.7, 2.6, 10);

  const towerMat = createToonMaterial('#ffffff', gradientTex, { map: stripeTex });
  const trimMat = createToonMaterial(SKY_PALETTE.brassDark, gradientTex);
  const domeMat = createToonMaterial(SKY_PALETTE.kestrelRed, gradientTex);
  const lampMat = new THREE.MeshBasicMaterial({ color: '#fff3c4' });

  const tower = new THREE.Mesh(towerGeo, towerMat);
  tower.position.y = 9.0;
  tower.castShadow = true;
  tower.receiveShadow = true;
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
export function createArchipelagoWorld(gradientTex) {
  const group = new THREE.Group();
  const disposables = [];
  const rng = createRng(121188);

  const ocean = createAnimeOcean(disposables);
  group.add(ocean.mesh);

  const sandstoneTex = createSandstoneTexture(256);
  const terrainMat = createToonMaterial('#ffffff', gradientTex, {
    map: sandstoneTex,
    vertexColors: true,
  });
  const terrainInkMat = createInkOutlineMaterial('terrain');
  disposables.push(sandstoneTex, terrainMat, terrainInkMat);

  // 12 座可穿飞红褐海蚀石拱门（宽 22–30、高 18–26，环绕海湾与主空战通道分布，留出 >=65% 开阔天空）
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
  let lighthousePos = new THREE.Vector3(0, 22, 22);
  let lighthouse = null;
  const _m = new THREE.Matrix4();

  for (let i = 0; i < islandSpecs.length; i++) {
    const isl = islandSpecs[i];
    // 砂岩崖体
    const cliffGeo = new THREE.CylinderGeometry(isl.r * 0.82, isl.r * 1.18, isl.h + 4, 9, 2);
    const cPos = cliffGeo.attributes.position;
    for (let v = 0; v < cPos.count; v++) {
      const vx = cPos.getX(v);
      const vy = cPos.getY(v);
      const vz = cPos.getZ(v);
      const n = 1.0 + 0.12 * Math.sin(Math.atan2(vz, vx) * 4.0 + i) * (vy < isl.h * 0.4 ? 1.1 : 0.65);
      cPos.setXYZ(v, vx * n, vy, vz * n);
    }
    cliffGeo.computeVertexNormals();
    _m.makeTranslation(isl.x, (isl.h - 4) * 0.5, isl.z);
    staticParts.push({ geo: cliffGeo, matrix: _m.clone(), color: SKY_PALETTE.sandstoneMid });

    // 岛顶绿草平顶
    const topGeo = new THREE.CylinderGeometry(isl.r * 0.8, isl.r * 0.86, 2.2, 9);
    _m.makeTranslation(isl.x, isl.h + 0.4, isl.z);
    staticParts.push({ geo: topGeo, matrix: _m.clone(), color: SKY_PALETTE.islandGrass });

    // 解析碰撞胶囊体
    colliders.push({
      a: new THREE.Vector3(isl.x, 0, isl.z),
      b: new THREE.Vector3(isl.x, isl.h + 1.5, isl.z),
      r: isl.r * 0.96,
    });

    if (isl.lighthouse) {
      lighthouse = createBayLighthouse(gradientTex, terrainInkMat, disposables);
      lighthouse.root.position.set(isl.x, isl.h + 1.2, isl.z);
      group.add(lighthouse.root);
      lighthousePos.set(isl.x, isl.h + 14.0, isl.z);
      colliders.push({
        a: new THREE.Vector3(isl.x, isl.h, isl.z),
        b: new THREE.Vector3(isl.x, isl.h + 23.0, isl.z),
        r: 4.2,
      });
    }
    if (isl.windmill) {
      const wm = createWindmill(gradientTex, terrainInkMat, disposables);
      wm.root.position.set(isl.x + (rng() - 0.5) * 6, isl.h + 1.2, isl.z + (rng() - 0.5) * 6);
      wm.root.rotation.y = Math.atan2(-isl.x, -isl.z);
      group.add(wm.root);
      windmills.push({ rotor: wm.rotor, speed: 1.1 + rng() * 0.5 });
    }
  }

  // 合批全部 12 座拱门与 8 座岛屿（仅 2 个 DrawCall：本体 + Tier C 地形墨线）
  const mergedTerrainGeo = mergeStaticParts(staticParts);
  for (let i = 0; i < staticParts.length; i++) staticParts[i].geo.dispose();
  disposables.push(mergedTerrainGeo);

  const terrainMesh = new THREE.Mesh(mergedTerrainGeo, terrainMat);
  terrainMesh.castShadow = true;
  terrainMesh.receiveShadow = true;
  const terrainInk = new THREE.Mesh(mergedTerrainGeo, terrainInkMat);
  group.add(terrainMesh, terrainInk);

  // 110 簇蓬松低模云海（无描边，仅环布远圈与高/低云带，保证中央空战区留白 >=65%）
  const cloudGeo = weldSmoothNormalsPreserveUv(new THREE.IcosahedronGeometry(1.0, 1));
  const cloudMat = createToonMaterial(SKY_PALETTE.cloudWarm, gradientTex);
  const cloudCount = 110;
  const cloudInst = new THREE.InstancedMesh(cloudGeo, cloudMat, cloudCount);
  cloudInst.castShadow = false;
  cloudInst.receiveShadow = false;
  cloudInst.frustumCulled = false;
  disposables.push(cloudGeo, cloudMat, cloudInst);

  const cloudZones = [];
  const dummy = new THREE.Object3D();
  const cloudCenters = [];
  // 22 朵大型外围与高空蓬松云团（每朵 5 球簇）
  for (let c = 0; c < 22; c++) {
    const ang = (c / 22) * Math.PI * 2 + (rng() - 0.5) * 0.22;
    const isHighBank = c % 3 === 0;
    const dist = isHighBank ? 135 + rng() * 145 : 225 + rng() * 135;
    const cx = Math.cos(ang) * dist;
    const cz = Math.sin(ang) * dist;
    const cy = isHighBank ? 96 + rng() * 44 : 26 + rng() * 38;
    const baseR = 12 + rng() * 9;
    cloudCenters.push({ x: cx, y: cy, z: cz, r: baseR });
    cloudZones.push({ x: cx, y: cy, z: cz, r: baseR * 1.45 });
  }

  let idx = 0;
  for (let c = 0; c < cloudCenters.length && idx < cloudCount; c++) {
    const cc = cloudCenters[c];
    for (let k = 0; k < 5 && idx < cloudCount; k++) {
      const a = (k / 5) * Math.PI * 2 + c * 0.7;
      const ox = k === 0 ? 0 : Math.cos(a) * cc.r * 0.72;
      const oz = k === 0 ? 0 : Math.sin(a) * cc.r * 0.65;
      const oy = k === 0 ? cc.r * 0.18 : (rng() - 0.5) * cc.r * 0.25;
      const sx = cc.r * (k === 0 ? 1.18 : 0.72 + rng() * 0.24);
      const sy = sx * (0.52 + rng() * 0.14);
      const sz = sx * (0.85 + rng() * 0.25);
      dummy.position.set(cc.x + ox, cc.y + oy, cc.z + oz);
      dummy.rotation.set(0, rng() * Math.PI, 0);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      cloudInst.setMatrixAt(idx++, dummy.matrix);
    }
  }
  cloudInst.instanceMatrix.needsUpdate = true;
  group.add(cloudInst);

  const _closest = new THREE.Vector3();
  const _dayCloudCol = new THREE.Color(SKY_PALETTE.cloudWarm);
  const _duskCloudCol = new THREE.Color('#f6b48c');
  const _dayLampCol = new THREE.Color('#fff4d0');
  const _duskLampCol = new THREE.Color('#ffd87a');

  function update(dt, elapsed, duskMix, sunDir) {
    ocean.uniforms.uTime.value = elapsed;
    ocean.uniforms.uDuskMix.value = duskMix;
    if (sunDir) ocean.uniforms.uSunDir.value.copy(sunDir);

    cloudMat.color.copy(_dayCloudCol).lerp(_duskCloudCol, duskMix);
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

  /** 检测任意球体与海蚀拱门/群岛/灯塔胶囊体碰撞，返回首个穿透法线与深度（零堆分配） */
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

  /** 检测玩家是否穿过 12 座海蚀拱门之一（满足异号穿越 + 净空椭圆内） */
  function checkArchPassThrough(prevPos, currPos) {
    for (let i = 0; i < archGates.length; i++) {
      const g = archGates[i];
      if (g.cooldown > 0) continue;
      const d0 =
        (prevPos.x - g.center.x) * g.normal.x +
        (prevPos.z - g.center.z) * g.normal.z;
      const d1 =
        (currPos.x - g.center.x) * g.normal.x +
        (currPos.z - g.center.z) * g.normal.z;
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

  /** 计算穿云半透水雾强度（0..1，严格克制绝不白屏盲视） */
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
    return clamp(best * 0.9, 0, 0.85);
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
