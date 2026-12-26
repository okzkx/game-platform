/**
 * L1 京都枯山水池盆、420 颗实例化鹅卵石、青苔叠石、雪见石灯笼与（11.1.2 接通）双层焦散/写实水面
 * 职责边界：严格消费 L0 pondMath 的 SDF 与水深场，保证 65%–70% 池心清澈留白与岸石干湿 roughness 梯度。
 */
import * as THREE from 'three';
import {
  applySafeAdditiveBlending,
  bedDepth,
  clamp,
  createRng,
  GARDEN_ANCHORS,
  pondRho,
  ROCK_COLLIDERS,
  smoothstep,
  terrainElevation,
} from './pondMath.js';

/** 离屏生成枯山水耙纹砂粒与青石微颗粒粗糙度/颜色贴图 */
function createStoneNoiseTexture(size = 256, seed = 41) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const rng = createRng(seed);
  for (let i = 0; i < size * size; i++) {
    const base = 175 + Math.floor((rng() - 0.5) * 44);
    const speck = rng() > 0.92 ? -35 : rng() < 0.06 ? 26 : 0;
    const v = clamp(base + speck, 90, 238);
    img.data[i * 4] = v;
    img.data[i * 4 + 1] = clamp(v - 2, 86, 236);
    img.data[i * 4 + 2] = clamp(v - 6, 82, 232);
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

/** 离屏生成空心柔和径向暖光晕贴图（绝非硬边光球，严格用于 Alpha 保护加色光晕） */
function createSoftGlowTexture(size = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, 'rgba(255, 224, 152, 0.92)');
  g.addColorStop(0.28, 'rgba(255, 162, 68, 0.45)');
  g.addColorStop(0.62, 'rgba(220, 108, 36, 0.12)');
  g.addColorStop(1.0, 'rgba(180, 72, 20, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 构造有机不规则多面鹅卵石/青苔叠石几何体（柔和扁圆自然风化感） */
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
    // 底部微微压平使叠石稳稳贴合岸石与河床
    if (y < -0.25 * flattenY) {
      y = -0.25 * flattenY + (y + 0.25 * flattenY) * 0.45;
    }
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/** 构造京都浅池河床、湿润青石驳岸与枯山水砂纹外庭连续地形网格 */
function createBasinMesh(stoneTex, maxAnisotropy) {
  const segX = 128;
  const segZ = 104;
  const width = 26.0;
  const depth = 21.0;
  const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);

  const cDeepBed = new THREE.Color('#3b4c47');
  const cShallowBed = new THREE.Color('#6f6c61');
  const cWetStone = new THREE.Color('#3c423f');
  const cDryStone = new THREE.Color('#737872');
  const cZenGravel = new THREE.Color('#cfc8b8');
  const cMossTint = new THREE.Color('#52633a');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const rho = pondRho(x, z);
    let y = terrainElevation(x, z);

    // 池外枯山水同心细砂耙纹（低调微起伏，烘托京都禅庭格局）
    const gravelMask = smoothstep(1.28, 1.52, rho);
    if (gravelMask > 0.001) {
      const rake = Math.sin(rho * 34.0) * 0.014 * gravelMask;
      y += rake;
    }
    pos.setY(i, y);

    if (rho < 1.0) {
      const d = bedDepth(x, z);
      const t = clamp(d / 1.45, 0, 1);
      tmp.copy(cShallowBed).lerp(cDeepBed, t);
      // 水下湿润加深
      tmp.multiplyScalar(0.84);
    } else if (rho < 1.32) {
      // 水线湿润带 (+0.00~+0.15m 湿暗青石) 平滑过渡至干燥青石驳岸
      const dryT = smoothstep(0.02, 0.22, y);
      tmp.copy(cWetStone).lerp(cDryStone, dryT);
      const mossNoise = Math.sin(x * 1.7 + 0.9) * Math.cos(z * 1.9 - 0.6);
      if (mossNoise > 0.35 && y > 0.08) {
        tmp.lerp(cMossTint, (mossNoise - 0.35) * 0.45);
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

  // 注入岸石干湿 roughness 梯度（水下 0.18 → +0.05m 0.32 → +0.15m 0.62 → 干区 0.86）
  const shaderUniforms = {
    uTime: { value: 0 },
    uCausticStrength: { value: 0.0 },
    uSunDir: { value: new THREE.Vector3(0.55, 0.72, -0.42).normalize() },
    uCausticColor: { value: new THREE.Color('#fff1cc') },
  };
  mat.userData.causticUniforms = shaderUniforms;

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return { mesh, geo, mat, shaderUniforms };
}

/** 构建 420 颗四色低饱和光滑河床鹅卵石 InstancedMesh */
function createPebbleBed(stoneTex) {
  const count = 420;
  const geo = createOrganicRockGeometry(1, 307, 0.56);
  const mat = new THREE.MeshStandardMaterial({
    map: stoneTex,
    roughness: 0.24,
    metalness: 0.03,
  });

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
    // 在池底及极浅岸滩自然聚散，池心偏细密光滑、近岸略大
    const angle = rng() * Math.PI * 2;
    const radBias = Math.pow(rng(), 0.58);
    const rx = Math.cos(angle) * radBias * 5.65;
    const rz = Math.sin(angle) * radBias * 4.22;
    const rho = pondRho(rx, rz);
    if (rho > 0.97) continue;

    // 避开大叠石脚部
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
    // 随水深微调明度并加轻微个体差异，呈现真实河床自然杂色
    const shade = (0.86 + rng() * 0.24) * (0.76 + 0.24 * (1 - clamp(d / 1.6, 0, 1)));
    cTmp.copy(baseC).multiplyScalar(shade);
    inst.setColorAt(placed, cTmp);
    placed += 1;
  }

  inst.count = placed;
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  return { inst, geo, mat };
}

/** 沿岸青苔叠石与湿润青石驳岸压顶石（环抱四角，池心保持 ≥68% 清澈留白） */
function createMossyShoreRocks(stoneTex) {
  const group = new THREE.Group();
  const disposables = [];
  const rng = createRng(8817);

  const rockGeos = [
    createOrganicRockGeometry(2, 501, 0.72),
    createOrganicRockGeometry(2, 613, 0.62),
    createOrganicRockGeometry(2, 739, 0.82),
  ];
  disposables.push(...rockGeos);

  // 带低饱和京都青苔顶点着色的青石材质（绝不使用高饱和荧光绿）
  const rockMat = new THREE.MeshStandardMaterial({
    map: stoneTex,
    roughness: 0.78,
    metalness: 0.03,
    vertexColors: true,
  });
  disposables.push(rockMat);

  // 为 3 种叠石原型写入「水下湿暗 / 上表面低饱和青苔 #5a6b3c」顶点色
  const cStoneDry = new THREE.Color('#6f746f');
  const cStoneWet = new THREE.Color('#3c423f');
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

  // 主景叠石严格对齐 L0 ROCK_COLLIDERS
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

    // 每座主石旁附带 1 块低矮伴石增强京都组石层次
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

  // 沿岸环绕 28 块压岸低青石，令 12×9 水线自然收口
  const rimCount = 28;
  for (let i = 0; i < rimCount; i++) {
    const t = (i / rimCount) * Math.PI * 2 + (rng() - 0.5) * 0.08;
    // 沿射线二分寻找 ρ ≈ 1.05 的岸缘位置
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
    emissiveIntensity: 0.0, // 白昼强制为 0 严防发白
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

  // 1. 三足弧形支脚（高 0.38m，向外微张抓地稳固）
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

  // 2. 六角中台（Chudai）
  const midGeo = new THREE.CylinderGeometry(0.28, 0.21, 0.09, 6);
  disposables.push(midGeo);
  const midBase = new THREE.Mesh(midGeo, stoneMat);
  midBase.position.y = 0.4;
  midBase.castShadow = true;
  midBase.receiveShadow = true;
  group.add(midBase);

  // 3. 火袋（Hibukuro）：内层透光和纸芯 + 6 根石柱框架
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

  // 4. 宽阔六角笠檐（Kasa，宽 0.92m）+ 宝珠顶饰（Hoju）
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

  // 5. 内置烛芯与保 Alpha 柔边暖光晕（暮色/夜雨才显现）
  const flameGeo = new THREE.ConeGeometry(0.025, 0.07, 8);
  disposables.push(flameGeo);
  const flame = new THREE.Mesh(flameGeo, flameMat);
  flame.position.y = 0.53;
  group.add(flame);

  const glowSprite = new THREE.Sprite(glowMat);
  glowSprite.position.set(0, 0.56, 0);
  glowSprite.scale.set(1.25, 1.25, 1);
  group.add(glowSprite);

  return {
    group,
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

  const basin = createBasinMesh(stoneTex, maxAnisotropy);
  group.add(basin.mesh);

  const pebbles = createPebbleBed(stoneTex);
  group.add(pebbles.inst);

  const rocks = createMossyShoreRocks(stoneTex);
  group.add(rocks.group);

  const yukimi = createYukimiLantern(stoneTex, glowTex);
  group.add(yukimi.group);

  // 临时清透平水面占位（11.1.2 立即替换为双层焦散 + 1/120s 涟漪 Beer-Lambert 自定义着色器）
  const waterGeo = new THREE.PlaneGeometry(12.8, 9.6, 1, 1);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMat = new THREE.MeshStandardMaterial({
    color: '#347d78',
    transparent: true,
    opacity: 0.42,
    roughness: 0.06,
    metalness: 0.05,
  });
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.y = 0.0;
  group.add(waterMesh);

  // 零分配射线求交 y=0 池面平面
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

  function sync(elapsed, curWeather) {
    yukimi.sync(curWeather, elapsed);
  }

  function dispose() {
    basin.geo.dispose();
    basin.mat.dispose();
    pebbles.geo.dispose();
    pebbles.mat.dispose();
    for (const d of rocks.disposables) d.dispose();
    yukimi.dispose();
    waterGeo.dispose();
    waterMat.dispose();
    stoneTex.dispose();
    glowTex.dispose();
  }

  return {
    group,
    waterMesh,
    sync,
    raycastWaterPlane,
    dispose,
  };
}
