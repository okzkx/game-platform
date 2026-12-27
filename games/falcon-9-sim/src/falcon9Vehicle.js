/**
 * L2 猎鹰九号（Falcon 9）19:1 真实比例多级可分离三维装配体
 * 职责边界：程序化绘制高体积感圆柱金属白漆、深度再入烟熏积碳、放大 0.45x 箭径镂空钛格栅舵与哑光液压着陆腿撑杆；
 * 着陆后通过 evalAsdsPose 刚性跟随 ASDS 船体波浪姿态确保 4 脚垫严丝合缝贴合甲板零穿模。
 */
import * as THREE from 'three';
import { ROCKET_DIMS, SITE_COORDS, clamp, createRng, evalAsdsPose } from './f9Constants.js';

/** 离屏绘制 1024×2048 一级箭体主涂装与粗糙度贴图（含清晰圆柱焊缝与底部复飞烟熏积碳） */
function createStage1Textures(maxAniso) {
  const W = 1024;
  const H = 2048;
  const rng = createRng(1321);

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = W;
  colorCanvas.height = H;
  const ctx = colorCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = W;
  roughCanvas.height = H;
  const rctx = roughCanvas.getContext('2d');

  // 中性工业冷白漆面（降低亮度至 #dfe3e7 保留太阳高光动态余量，防平白塑料感）
  ctx.fillStyle = '#dfe3e7';
  ctx.fillRect(0, 0, W, H);
  rctx.fillStyle = '#757575'; // ~0.46 金属漆粗糙度，显现清晰圆柱高光带
  rctx.fillRect(0, 0, W, H);

  // 每 3.2m 清晰环焊缝与微面板明暗差
  const ringStep = Math.round((3.2 / ROCKET_DIMS.s1Length) * H);
  for (let y = 0; y < H; y += ringStep) {
    const shade = 216 + Math.floor((rng() - 0.5) * 14);
    ctx.fillStyle = `rgba(${shade},${shade + 2},${shade + 4},0.35)`;
    ctx.fillRect(0, y, W, ringStep);
    ctx.fillStyle = '#adb3ba';
    ctx.fillRect(0, y, W, 3);
    ctx.fillStyle = 'rgba(255,255,255,0.42)';
    ctx.fillRect(0, y + 3, W, 1);
  }

  for (let i = 0; i < 3600; i++) {
    const x = rng() * W;
    const y = rng() * H;
    const v = 200 + Math.floor(rng() * 36);
    ctx.fillStyle = `rgba(${v},${v},${v + 2},0.16)`;
    ctx.fillRect(x, y, 2, 2);
  }

  // 外置电缆槽 Raceway
  ctx.fillStyle = '#33383e';
  ctx.fillRect(108, 0, 28, H);
  ctx.fillStyle = '#585e65';
  ctx.fillRect(111, 0, 5, H);
  rctx.fillStyle = '#686868';
  rctx.fillRect(108, 0, 28, H);

  // 无商标纵向编号 F9-B1080
  const drawVerticalCode = (cx) => {
    ctx.save();
    ctx.fillStyle = '#1b1f25';
    ctx.font = '700 44px Bahnschrift, Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const chars = ['F', '9', '-', 'B', '1', '0', '8', '0'];
    for (let i = 0; i < chars.length; i++) {
      ctx.fillText(chars[i], cx, 420 + i * 76);
    }
    ctx.fillStyle = '#1d2128';
    ctx.fillRect(cx - 56, 250, 112, 10);
    ctx.restore();
  };
  drawVerticalCode(360);
  drawVerticalCode(870);

  // 发射态复用芯级基础积碳（底部 0–34% 自底向上撕裂淡出）
  const baseEngineGrad = ctx.createLinearGradient(0, H, 0, H * 0.86);
  baseEngineGrad.addColorStop(0, 'rgba(30,26,23,0.92)');
  baseEngineGrad.addColorStop(0.5, 'rgba(46,41,36,0.58)');
  baseEngineGrad.addColorStop(1, 'rgba(46,41,36,0)');
  ctx.fillStyle = baseEngineGrad;
  ctx.fillRect(0, H * 0.86, W, H * 0.14);

  for (let i = 0; i < 110; i++) {
    const sx = rng() * W;
    const sw = 6 + rng() * 28;
    const sh = H * (0.16 + rng() * 0.24);
    const alpha = 0.1 + rng() * 0.26;
    const g = ctx.createLinearGradient(0, H, 0, H - sh);
    g.addColorStop(0, `rgba(34,29,25,${alpha * 1.4})`);
    g.addColorStop(0.55, `rgba(52,46,40,${alpha * 0.78})`);
    g.addColorStop(1, 'rgba(52,46,40,0)');
    ctx.fillStyle = g;
    ctx.fillRect(sx, H - sh, sw, sh);

    const rg = rctx.createLinearGradient(0, H, 0, H - sh);
    rg.addColorStop(0, 'rgba(236,236,236,0.78)');
    rg.addColorStop(1, 'rgba(236,236,236,0)');
    rctx.fillStyle = rg;
    rctx.fillRect(sx, H - sh, sw, sh);
  }

  // 再入强烟熏积碳遮罩（Entry Burn 后底部 45% + 顶部格栅舵下方显著熏黑至 #2b2622，避免着陆后纯白如新）
  const sootCanvas = document.createElement('canvas');
  sootCanvas.width = 512;
  sootCanvas.height = 1024;
  const sctx = sootCanvas.getContext('2d');
  sctx.clearRect(0, 0, 512, 1024);

  const sgBottom = sctx.createLinearGradient(0, 1024, 0, 480);
  sgBottom.addColorStop(0, 'rgba(20,17,15,0.96)');
  sgBottom.addColorStop(0.42, 'rgba(34,29,25,0.82)');
  sgBottom.addColorStop(0.78, 'rgba(54,48,42,0.36)');
  sgBottom.addColorStop(1, 'rgba(54,48,42,0)');
  sctx.fillStyle = sgBottom;
  sctx.fillRect(0, 480, 512, 544);

  // 顶部级间段与格栅舵周围回流热熏带
  const sgTop = sctx.createLinearGradient(0, 0, 0, 210);
  sgTop.addColorStop(0, 'rgba(28,24,21,0.78)');
  sgTop.addColorStop(0.55, 'rgba(46,40,35,0.34)');
  sgTop.addColorStop(1, 'rgba(46,40,35,0)');
  sctx.fillStyle = sgTop;
  sctx.fillRect(0, 0, 512, 210);

  for (let i = 0; i < 86; i++) {
    const sx = rng() * 512;
    const sw = 5 + rng() * 20;
    const sh = 280 + rng() * 480;
    const lg = sctx.createLinearGradient(0, 1024, 0, 1024 - sh);
    lg.addColorStop(0, 'rgba(18,16,14,0.92)');
    lg.addColorStop(0.55, 'rgba(34,29,25,0.52)');
    lg.addColorStop(1, 'rgba(34,29,25,0)');
    sctx.fillStyle = lg;
    sctx.fillRect(sx, 1024 - sh, sw, sh);
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = Math.min(8, maxAniso || 4);

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.anisotropy = Math.min(8, maxAniso || 4);

  const reentrySootMap = new THREE.CanvasTexture(sootCanvas);
  reentrySootMap.colorSpace = THREE.SRGBColorSpace;
  reentrySootMap.anisotropy = Math.min(8, maxAniso || 4);

  return { map, roughnessMap, reentrySootMap };
}

function createInterstageTexture(maxAniso) {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#15171a';
  ctx.fillRect(0, 0, S, S);

  ctx.strokeStyle = 'rgba(44,48,54,0.52)';
  ctx.lineWidth = 1;
  for (let i = -S; i < S * 2; i += 6) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + S, S);
    ctx.stroke();
  }
  for (const ry of [28, 52, S - 52, S - 28]) {
    for (let x = 8; x < S; x += 16) {
      ctx.fillStyle = '#0a0b0d';
      ctx.beginPath();
      ctx.arc(x, ry, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(165,175,188,0.55)';
      ctx.beginPath();
      ctx.arc(x, ry - 0.8, 1.0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  tex.anisotropy = Math.min(8, maxAniso || 4);
  return tex;
}

/** 离屏绘制 512×512 高对比镂空钛合金菱形格栅舵纹理（含清晰高光棱边，翻转镜头一眼可读） */
function createGridFinTexture(maxAniso) {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, S, S);

  ctx.strokeStyle = '#7c848e';
  ctx.lineWidth = 38;
  ctx.strokeRect(19, 19, S - 38, S - 38);

  ctx.lineWidth = 16;
  ctx.strokeStyle = '#6c737c';
  const step = 64;
  for (let i = -S; i < S * 2; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + S, S);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(i + S, 0);
    ctx.lineTo(i, S);
    ctx.stroke();
  }
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#b8c1cc';
  for (let i = -S; i < S * 2; i += step) {
    ctx.beginPath();
    ctx.moveTo(i + 4, 0);
    ctx.lineTo(i + S + 4, S);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.anisotropy = Math.min(8, maxAniso || 4);
  return tex;
}

function createFairingHalfGeometry(outerRadius, length, isInner) {
  const pts = [];
  const steps = 22;
  const rScale = isInner ? 0.94 : 1.0;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    let r;
    if (t < 0.14) {
      const k = t / 0.14;
      r = (ROCKET_DIMS.radius + (outerRadius - ROCKET_DIMS.radius) * Math.sin(k * Math.PI * 0.5)) * rScale;
    } else if (t < 0.56) {
      r = outerRadius * rScale;
    } else {
      const u = (t - 0.56) / 0.44;
      r = Math.max(0.04, outerRadius * Math.pow(1 - Math.pow(u, 1.78), 0.56)) * rScale;
    }
    pts.push(new THREE.Vector2(r, t * length));
  }
  const geo = new THREE.LatheGeometry(pts, 32, 0, Math.PI);
  geo.computeVertexNormals();
  return geo;
}

function createBellNozzleGeometry(throatR, exitR, height) {
  const pts = [
    new THREE.Vector2(throatR * 1.15, height),
    new THREE.Vector2(throatR, height * 0.84),
    new THREE.Vector2(throatR + (exitR - throatR) * 0.45, height * 0.56),
    new THREE.Vector2(throatR + (exitR - throatR) * 0.84, height * 0.25),
    new THREE.Vector2(exitR, 0),
  ];
  const geo = new THREE.LatheGeometry(pts, 28);
  geo.computeVertexNormals();
  return geo;
}

function enableLayerRecursive(root, layer) {
  root.traverse((obj) => {
    obj.layers.enable(layer);
  });
}

export function createFalcon9Vehicle(scene, renderer) {
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const disposables = [];
  const track = (x) => {
    disposables.push(x);
    return x;
  };

  // ==================== 1. 一级助推器 ====================
  const stage1Group = new THREE.Group();
  stage1Group.name = 'Falcon9_Stage1';
  scene.add(stage1Group);

  const { map: s1Map, roughnessMap: s1Rough, reentrySootMap } = createStage1Textures(maxAniso);
  disposables.push(s1Map, s1Rough, reentrySootMap);

  const s1Mat = track(
    new THREE.MeshStandardMaterial({
      map: s1Map,
      roughnessMap: s1Rough,
      roughness: 0.68,
      metalness: 0.02,
    }),
  );

  const s1BodyGeo = track(new THREE.CylinderGeometry(ROCKET_DIMS.radius, ROCKET_DIMS.radius, ROCKET_DIMS.s1Length, 48, 1, false));
  const s1Body = new THREE.Mesh(s1BodyGeo, s1Mat);
  s1Body.position.y = ROCKET_DIMS.nozzleLength + ROCKET_DIMS.s1Length * 0.5;
  s1Body.castShadow = true;
  s1Body.receiveShadow = true;
  stage1Group.add(s1Body);

  // 动态再入焦黑烧蚀薄套（再入后最高叠至 0.90 呈现厚重复用炭黑）
  const s1SootOverlayMat = track(
    new THREE.MeshStandardMaterial({
      map: reentrySootMap,
      transparent: true,
      opacity: 0.0,
      roughness: 0.94,
      metalness: 0.02,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const s1SootGeo = track(new THREE.CylinderGeometry(ROCKET_DIMS.radius + 0.014, ROCKET_DIMS.radius + 0.014, ROCKET_DIMS.s1Length, 40, 1, true));
  const s1SootMesh = new THREE.Mesh(s1SootGeo, s1SootOverlayMat);
  s1SootMesh.position.y = s1Body.position.y;
  stage1Group.add(s1SootMesh);

  const darkMetalMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x24272b,
      roughness: 0.44,
      metalness: 0.82,
    }),
  );
  const nozzleMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x2e2c2b,
      roughness: 0.36,
      metalness: 0.88,
      side: THREE.DoubleSide,
    }),
  );
  const octaSkirtGeo = track(new THREE.CylinderGeometry(ROCKET_DIMS.radius + 0.06, ROCKET_DIMS.radius + 0.02, 2.2, 16));
  const octaSkirt = new THREE.Mesh(octaSkirtGeo, darkMetalMat);
  octaSkirt.position.y = ROCKET_DIMS.nozzleLength + 1.0;
  stage1Group.add(octaSkirt);

  const merlinGeo = track(createBellNozzleGeometry(0.24, 0.44, ROCKET_DIMS.nozzleLength));
  const merlinOffsets = [[0, 0]];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    merlinOffsets.push([Math.cos(a) * 1.24, Math.sin(a) * 1.24]);
  }
  const merlinInst = new THREE.InstancedMesh(merlinGeo, nozzleMat, 9);
  const _m = new THREE.Matrix4();
  merlinOffsets.forEach(([ox, oz], idx) => {
    _m.makeTranslation(ox, 0, oz);
    merlinInst.setMatrixAt(idx, _m);
  });
  merlinInst.instanceMatrix.needsUpdate = true;
  stage1Group.add(merlinInst);
  disposables.push(merlinInst);

  // 黑色碳纤维级间段 + 气动分离推杆
  const interstageTex = track(createInterstageTexture(maxAniso));
  const interstageMat = track(
    new THREE.MeshPhysicalMaterial({
      map: interstageTex,
      color: 0xffffff,
      roughness: 0.44,
      metalness: 0.14,
      clearcoat: 0.25,
      clearcoatRoughness: 0.42,
    }),
  );
  const interstageGeo = track(
    new THREE.CylinderGeometry(ROCKET_DIMS.radius + 0.02, ROCKET_DIMS.radius + 0.02, ROCKET_DIMS.interstageLength, 48, 1, false),
  );
  const interstageY = ROCKET_DIMS.nozzleLength + ROCKET_DIMS.s1Length + ROCKET_DIMS.interstageLength * 0.5;
  const interstageMesh = new THREE.Mesh(interstageGeo, interstageMat);
  interstageMesh.position.y = interstageY;
  interstageMesh.castShadow = true;
  stage1Group.add(interstageMesh);

  const pusherMat = track(new THREE.MeshStandardMaterial({ color: 0x9aa2ac, roughness: 0.42, metalness: 0.72 }));
  const pusherGeo = track(new THREE.CylinderGeometry(0.16, 0.2, 3.4, 12));
  const pusherRod = new THREE.Mesh(pusherGeo, pusherMat);
  pusherRod.position.y = ROCKET_DIMS.nozzleLength + ROCKET_DIMS.s1Length + ROCKET_DIMS.interstageLength - 1.2;
  stage1Group.add(pusherRod);

  // 4 片可折叠/展开镂空钛合金格栅舵（宽度放大至 ~1.85m / 0.50x 箭径，翻转视角剪影辨识度拉满）
  const gridFinTex = track(createGridFinTexture(maxAniso));
  const gridFinMat = track(
    new THREE.MeshStandardMaterial({
      map: gridFinTex,
      color: 0xdce3ec,
      roughness: 0.36,
      metalness: 0.65,
      alphaTest: 0.5,
      side: THREE.DoubleSide,
    }),
  );
  const titaniumFrameMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x858e98,
      roughness: 0.38,
      metalness: 0.72,
    }),
  );
  const finMountGeo = track(new THREE.BoxGeometry(0.65, 0.85, 0.65));
  const finPlaneGeo = track(new THREE.PlaneGeometry(1.92, 2.75));
  const finEdgeLongGeo = track(new THREE.BoxGeometry(0.12, 2.78, 0.26));
  const finEdgeShortGeo = track(new THREE.BoxGeometry(1.96, 0.12, 0.26));

  const gridFins = [];
  const finY = ROCKET_DIMS.nozzleLength + ROCKET_DIMS.s1Length + 1.3;
  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const radialGroup = new THREE.Group();
    radialGroup.position.set(Math.cos(angle) * (ROCKET_DIMS.radius + 0.05), finY, Math.sin(angle) * (ROCKET_DIMS.radius + 0.05));
    radialGroup.rotation.y = -angle;
    stage1Group.add(radialGroup);

    const mount = new THREE.Mesh(finMountGeo, titaniumFrameMat);
    radialGroup.add(mount);

    const deployPivot = new THREE.Group();
    deployPivot.position.set(0.32, 0, 0);
    radialGroup.add(deployPivot);

    const steerPivot = new THREE.Group();
    deployPivot.add(steerPivot);

    const plateTop = new THREE.Mesh(finPlaneGeo, gridFinMat);
    plateTop.position.set(0, -1.48, 0.1);
    plateTop.rotation.set(0, Math.PI / 2, 0);
    steerPivot.add(plateTop);

    const plateBot = new THREE.Mesh(finPlaneGeo, gridFinMat);
    plateBot.position.set(0, -1.48, -0.1);
    plateBot.rotation.set(0, Math.PI / 2, 0);
    steerPivot.add(plateBot);

    const railA = new THREE.Mesh(finEdgeLongGeo, titaniumFrameMat);
    railA.position.set(0, -1.48, 0.96);
    steerPivot.add(railA);
    const railB = new THREE.Mesh(finEdgeLongGeo, titaniumFrameMat);
    railB.position.set(0, -1.48, -0.96);
    steerPivot.add(railB);
    const tipBar = new THREE.Mesh(finEdgeShortGeo, titaniumFrameMat);
    tipBar.rotation.y = Math.PI / 2;
    tipBar.position.set(0, -2.84, 0);
    steerPivot.add(tipBar);

    gridFins.push({ deployPivot, steerPivot, angle });
  }

  // 顶部冷气氮气 RCS 喷口簇（斜交 45° 布置，侧视可见对称拉伸的定向白色氮气锥）
  const rcsPodGeo = track(new THREE.BoxGeometry(0.36, 0.7, 0.44));
  const rcsY = ROCKET_DIMS.nozzleLength + ROCKET_DIMS.s1Length + 4.1;
  const rcsAnchors = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    const pod = new THREE.Mesh(rcsPodGeo, darkMetalMat);
    pod.position.set(Math.cos(a) * (ROCKET_DIMS.radius + 0.14), rcsY, Math.sin(a) * (ROCKET_DIMS.radius + 0.14));
    pod.rotation.y = -a;
    stage1Group.add(pod);
    rcsAnchors.push({
      localPos: new THREE.Vector3(Math.cos(a) * (ROCKET_DIMS.radius + 0.36), rcsY, Math.sin(a) * (ROCKET_DIMS.radius + 0.36)),
      localDir: new THREE.Vector3(Math.cos(a), 0.12, Math.sin(a)).normalize(),
    });
  }

  // 4 条碳纤维折叠着陆腿 + 哑光深钛液压撑杆（杜绝引擎点光高光溢色产生“橙色斜翼”假象）
  const carbonLegMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x16191d,
      roughness: 0.48,
      metalness: 0.14,
      clearcoat: 0.2,
    }),
  );
  const strutMatteMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x3b4048,
      roughness: 0.68,
      metalness: 0.38,
    }),
  );
  const legLength = 9.45;
  const legBodyGeo = track(new THREE.BoxGeometry(0.46, legLength, 1.12));
  const footpadGeo = track(new THREE.CylinderGeometry(0.5, 0.65, 0.22, 12));
  const strutGeo = track(new THREE.CylinderGeometry(0.11, 0.14, 1.0, 10));

  const landingLegs = [];
  const legHingeY = ROCKET_DIMS.nozzleLength + 0.65;
  const legUpperAnchorY = ROCKET_DIMS.nozzleLength + 10.2;
  const _legDir = new THREE.Vector3();
  const _kneeLocal = new THREE.Vector3();
  const _upperLocal = new THREE.Vector3();
  const _yAxis = new THREE.Vector3(0, 1, 0);

  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI * 2;
    const legRoot = new THREE.Group();
    legRoot.rotation.y = -angle;
    stage1Group.add(legRoot);

    const hingePivot = new THREE.Group();
    hingePivot.position.set(ROCKET_DIMS.radius + 0.08, legHingeY, 0);
    legRoot.add(hingePivot);

    const legMesh = new THREE.Mesh(legBodyGeo, carbonLegMat);
    legMesh.position.set(0.16, legLength * 0.5, 0);
    legMesh.castShadow = true;
    hingePivot.add(legMesh);

    const footpad = new THREE.Mesh(footpadGeo, strutMatteMat);
    footpad.position.set(0.16, legLength, 0);
    hingePivot.add(footpad);

    const strutMesh = new THREE.Mesh(strutGeo, strutMatteMat);
    strutMesh.castShadow = true;
    legRoot.add(strutMesh);

    landingLegs.push({ hingePivot, strutMesh, footpad });
  }

  // ==================== 2. 二级箭体 + 红热 MVac + 60 片 Starlink（挂 Layer 0+2） ====================
  const stage2Group = new THREE.Group();
  stage2Group.name = 'Falcon9_Stage2';
  scene.add(stage2Group);

  const s2WhiteMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xe2e6ea,
      roughness: 0.42,
      metalness: 0.08,
    }),
  );
  const s2BodyGeo = track(new THREE.CylinderGeometry(ROCKET_DIMS.radius, ROCKET_DIMS.radius, ROCKET_DIMS.s2Length, 44));
  const s2Body = new THREE.Mesh(s2BodyGeo, s2WhiteMat);
  s2Body.position.y = ROCKET_DIMS.s2Length * 0.5;
  s2Body.castShadow = true;
  stage2Group.add(s2Body);

  const s2BandGeo = track(new THREE.CylinderGeometry(ROCKET_DIMS.radius + 0.02, ROCKET_DIMS.radius + 0.02, 0.7, 44));
  const s2Band = new THREE.Mesh(s2BandGeo, darkMetalMat);
  s2Band.position.y = ROCKET_DIMS.s2Length - 0.5;
  stage2Group.add(s2Band);

  const adapterGeo = track(new THREE.CylinderGeometry(1.1, ROCKET_DIMS.radius, 1.35, 32));
  const adapter = new THREE.Mesh(adapterGeo, darkMetalMat);
  adapter.position.y = ROCKET_DIMS.s2Length + 0.675;
  stage2Group.add(adapter);

  const mvacMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x3b3d42,
      roughness: 0.44,
      metalness: 0.82,
      emissive: new THREE.Color(0xff4b1f),
      emissiveIntensity: 0.0,
      side: THREE.DoubleSide,
    }),
  );
  const mvacGeo = track(createBellNozzleGeometry(0.32, 1.54, ROCKET_DIMS.mvacNozzleLength));
  const mvacMesh = new THREE.Mesh(mvacGeo, mvacMat);
  mvacMesh.position.y = -ROCKET_DIMS.mvacNozzleLength;
  stage2Group.add(mvacMesh);

  const mvacThroatMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x4a433e,
      roughness: 0.4,
      metalness: 0.8,
      emissive: new THREE.Color(0xffaa38),
      emissiveIntensity: 0.0,
      side: THREE.DoubleSide,
    }),
  );
  const mvacThroatGeo = track(new THREE.CylinderGeometry(0.35, 0.58, 0.72, 24, 1, true));
  const mvacThroat = new THREE.Mesh(mvacThroatGeo, mvacThroatMat);
  mvacThroat.position.y = -0.45;
  stage2Group.add(mvacThroat);

  // 60 片层叠 Starlink 卫星阵列（高对比银灰机身 + 深蓝反光太阳能板，画中画清晰可辨）
  const starlinkGroup = new THREE.Group();
  starlinkGroup.position.y = ROCKET_DIMS.s2Length + 1.4;
  stage2Group.add(starlinkGroup);

  const satCount = 60;
  const satBodyGeo = track(new THREE.BoxGeometry(2.85, 0.11, 1.38));
  const satPanelGeo = track(new THREE.BoxGeometry(2.62, 0.03, 1.18));
  const satMetalMat = track(new THREE.MeshStandardMaterial({ color: 0xc8cfd8, roughness: 0.28, metalness: 0.88 }));
  const satSolarMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x1b3a66,
      emissive: new THREE.Color(0x091930),
      emissiveIntensity: 0.35,
      roughness: 0.22,
      metalness: 0.45,
    }),
  );

  const satBodyInst = new THREE.InstancedMesh(satBodyGeo, satMetalMat, satCount);
  const satPanelInst = new THREE.InstancedMesh(satPanelGeo, satSolarMat, satCount);
  const _satMat = new THREE.Matrix4();
  for (let i = 0; i < satCount; i++) {
    const col = i < 30 ? -0.78 : 0.78;
    const row = i % 30;
    const sy = row * 0.215 + 0.12;
    _satMat.makeTranslation(0, sy, col);
    satBodyInst.setMatrixAt(i, _satMat);
    _satMat.makeTranslation(0, sy + 0.068, col);
    satPanelInst.setMatrixAt(i, _satMat);
  }
  satBodyInst.instanceMatrix.needsUpdate = true;
  satPanelInst.instanceMatrix.needsUpdate = true;
  starlinkGroup.add(satBodyInst, satPanelInst);
  disposables.push(satBodyInst, satPanelInst);

  const rodGeo = track(new THREE.CylinderGeometry(0.045, 0.045, 6.7, 8));
  for (const [rx, rz] of [
    [-1.48, -1.48],
    [1.48, -1.48],
    [-1.48, 1.48],
    [1.48, 1.48],
  ]) {
    const rod = new THREE.Mesh(rodGeo, satMetalMat);
    rod.position.set(rx, 3.35, rz);
    starlinkGroup.add(rod);
  }

  enableLayerRecursive(stage2Group, 2);

  // ==================== 3. 双瓣厚壁整流罩（光滑金属感 roughness 0.30 凸显立体鼻锥高光） ====================
  const fairingOuterGeo = track(createFairingHalfGeometry(ROCKET_DIMS.fairingRadius, ROCKET_DIMS.fairingLength, false));
  const fairingInnerGeo = track(createFairingHalfGeometry(ROCKET_DIMS.fairingRadius, ROCKET_DIMS.fairingLength, true));
  const fairingOuterMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xe6eaee,
      roughness: 0.3,
      metalness: 0.06,
    }),
  );
  const fairingInnerMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x24282d,
      roughness: 0.88,
      metalness: 0.08,
      side: THREE.BackSide,
    }),
  );

  function buildFairingHalf(sideSign) {
    const group = new THREE.Group();
    group.name = sideSign > 0 ? 'Fairing_Half_L' : 'Fairing_Half_R';
    const outer = new THREE.Mesh(fairingOuterGeo, fairingOuterMat);
    outer.castShadow = true;
    const inner = new THREE.Mesh(fairingInnerGeo, fairingInnerMat);
    if (sideSign < 0) {
      outer.rotation.y = Math.PI;
      inner.rotation.y = Math.PI;
    }
    group.add(outer, inner);
    enableLayerRecursive(group, 2);
    scene.add(group);
    return group;
  }

  const fairingLeftGroup = buildFairingHalf(1);
  const fairingRightGroup = buildFairingHalf(-1);

  const _qS1 = new THREE.Quaternion();
  const _qS2 = new THREE.Quaternion();
  const _qF = new THREE.Quaternion();
  const _qDeck = new THREE.Quaternion();
  const _eulerDeck = new THREE.Euler();
  const _vTmp = new THREE.Vector3();
  const _asdsPose = { heave: 0, rotX: 0, rotZ: 0 };

  function update(snap, origin64, timeSec = 0) {
    // 1. 一级主体位姿（着陆后刚性绑定至 ASDS 波浪垂荡与纵横摇平面，杜绝脚垫穿模/悬空）
    if (snap.landed) {
      evalAsdsPose(timeSec, _asdsPose);
      _eulerDeck.set(_asdsPose.rotX, 0, _asdsPose.rotZ, 'XYZ');
      _qDeck.setFromEuler(_eulerDeck);
      // 计算触舰偏移点在 ASDS 局部系下的波浪位移
      _vTmp.set(
        snap.s1Pos.x - SITE_COORDS.asdsX,
        snap.s1Pos.y,
        snap.s1Pos.z - SITE_COORDS.asdsZ,
      ).applyQuaternion(_qDeck);
      stage1Group.position.set(
        SITE_COORDS.asdsX + _vTmp.x - origin64.x,
        _asdsPose.heave + _vTmp.y - origin64.y,
        SITE_COORDS.asdsZ + _vTmp.z - origin64.z,
      );
      stage1Group.quaternion.copy(_qDeck);
    } else {
      stage1Group.position.set(snap.s1Pos.x - origin64.x, snap.s1Pos.y - origin64.y, snap.s1Pos.z - origin64.z);
      _qS1.set(snap.s1Quat[0], snap.s1Quat[1], snap.s1Quat[2], snap.s1Quat[3]);
      stage1Group.quaternion.copy(_qS1);
    }

    // 回收积碳维持哑光炭灰斑驳质感并同步拉高底层粗糙度，彻底杜绝黑铬镜面硬白高光条
    const sootVal = clamp(snap.reentrySootMix ?? 0, 0, 0.9);
    s1SootOverlayMat.opacity = sootVal * 0.74;
    s1Mat.roughness = 0.68 + sootVal * 0.24;

    pusherRod.position.y =
      ROCKET_DIMS.nozzleLength + ROCKET_DIMS.s1Length + ROCKET_DIMS.interstageLength - 1.2 + (snap.separated ? 1.45 : 0);

    // 正向 +90° 绕 Z 轴将原本贴壁向下 (-Y) 的格栅舵向外 (+X) 完整展开迎风
    const finAngle = clamp(snap.gridFinDeploy, 0, 1) * (Math.PI * 0.5);
    const pitchDef = snap.gridFinDeflectRad.pitch || 0;
    const yawDef = snap.gridFinDeflectRad.yaw || 0;
    for (let i = 0; i < 4; i++) {
      const fin = gridFins[i];
      fin.deployPivot.rotation.z = finAngle;
      const deflect = Math.cos(fin.angle) * pitchDef + Math.sin(fin.angle) * yawDef;
      fin.steerPivot.rotation.y = clamp(deflect, -0.35, 0.35);
    }

    const deploy = clamp(snap.legDeploy, 0, 1);
    const openAngle = deploy * 2.018;
    for (let i = 0; i < 4; i++) {
      const leg = landingLegs[i];
      leg.hingePivot.rotation.z = -openAngle;
      leg.footpad.rotation.z = openAngle - Math.PI;

      const kneeDist = 4.65;
      _kneeLocal.set(
        ROCKET_DIMS.radius + 0.08 + Math.sin(openAngle) * kneeDist + Math.cos(openAngle) * 0.16,
        legHingeY + Math.cos(openAngle) * kneeDist - Math.sin(openAngle) * 0.16,
        0,
      );
      _upperLocal.set(ROCKET_DIMS.radius + 0.04, legUpperAnchorY, 0);
      _legDir.subVectors(_kneeLocal, _upperLocal);
      const strutLen = _legDir.length();
      leg.strutMesh.position.copy(_upperLocal).addScaledVector(_legDir, 0.5);
      leg.strutMesh.scale.set(1, strutLen, 1);
      _legDir.divideScalar(Math.max(1e-4, strutLen));
      leg.strutMesh.quaternion.setFromUnitVectors(_yAxis, _legDir);
    }

    // 2. 二级主体与 MVac 铌合金红热发光
    stage2Group.position.set(snap.s2Pos.x - origin64.x, snap.s2Pos.y - origin64.y, snap.s2Pos.z - origin64.z);
    _qS2.set(snap.s2Quat[0], snap.s2Quat[1], snap.s2Quat[2], snap.s2Quat[3]);
    stage2Group.quaternion.copy(_qS2);

    const heat = clamp(snap.s2NozzleHeat, 0, 1);
    mvacMat.emissiveIntensity = heat * 2.35;
    mvacThroatMat.emissiveIntensity = heat * 3.1;

    // 3. 双瓣整流罩位姿
    fairingLeftGroup.position.set(snap.fairingL.x - origin64.x, snap.fairingL.y - origin64.y, snap.fairingL.z - origin64.z);
    _qF.set(snap.fairingL.qx, snap.fairingL.qy, snap.fairingL.qz, snap.fairingL.qw);
    fairingLeftGroup.quaternion.copy(_qF);

    fairingRightGroup.position.set(snap.fairingR.x - origin64.x, snap.fairingR.y - origin64.y, snap.fairingR.z - origin64.z);
    _qF.set(snap.fairingR.qx, snap.fairingR.qy, snap.fairingR.qz, snap.fairingR.qw);
    fairingRightGroup.quaternion.copy(_qF);
  }

  function getEngineWorldPos(snap, outPos) {
    _qS1.set(snap.s1Quat[0], snap.s1Quat[1], snap.s1Quat[2], snap.s1Quat[3]);
    _vTmp.set(0, -4.5, 0).applyQuaternion(_qS1);
    outPos.x = snap.s1Pos.x + _vTmp.x;
    outPos.y = snap.s1Pos.y + _vTmp.y;
    outPos.z = snap.s1Pos.z + _vTmp.z;
    return outPos;
  }

  function dispose() {
    for (const item of disposables) {
      if (item && typeof item.dispose === 'function') {
        item.dispose();
      }
    }
  }

  return {
    stage1Group,
    stage2Group,
    fairingLeftGroup,
    fairingRightGroup,
    merlinOffsets,
    rcsAnchors,
    warmupNodes: [stage1Group, stage2Group, fairingLeftGroup, fairingRightGroup, s1SootMesh],
    update,
    getEngineWorldPos,
    dispose,
  };
}
