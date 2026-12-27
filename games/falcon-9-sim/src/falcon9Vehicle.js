/**
 * L2 猎鹰九号（Falcon 9）19:1 真实比例多级可分离三维装配体
 * 职责边界：程序化绘制烧蚀做旧箭体、碳纤级间段、菱形钛格栅舵纹理；装配 9 台梅林 1D 喷管、
 * 4 条带解析液压撑杆的碳纤维折叠着陆腿、4 片可展开偏转格栅舵、8 氮气 RCS 喷口、红热自发光 MVac 二级、
 * 厚壁双瓣蛤壳整流罩及 60 片层叠 Starlink 卫星 InstancedMesh（二级与载荷同步挂 Layer 2 供 3D 画中画）。
 */
import * as THREE from 'three';
import { ROCKET_DIMS, clamp, createRng } from './f9Constants.js';

/** 离屏绘制 1024×2048 一级箭体主涂装与粗糙度贴图（含环焊缝、外置电缆槽、底部烧蚀与无商标竖标 F9-B1080） */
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

  // 白漆哑光金属箭体基底（非纯白塑料感）
  ctx.fillStyle = '#eceeef';
  ctx.fillRect(0, 0, W, H);
  rctx.fillStyle = '#9c9c9c'; // ~0.61 粗糙度
  rctx.fillRect(0, 0, W, H);

  // 每 3.2m 一道环焊缝与微面板色差
  const ringStep = Math.round((3.2 / ROCKET_DIMS.s1Length) * H);
  for (let y = 0; y < H; y += ringStep) {
    const shade = 232 + Math.floor((rng() - 0.5) * 8);
    ctx.fillStyle = `rgba(${shade},${shade + 2},${shade + 4},0.35)`;
    ctx.fillRect(0, y, W, ringStep);
    ctx.fillStyle = '#c5c9cd';
    ctx.fillRect(0, y, W, 3);
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.fillRect(0, y + 3, W, 1);
  }

  // 细微表面工业颗粒噪声
  for (let i = 0; i < 3600; i++) {
    const x = rng() * W;
    const y = rng() * H;
    const v = 215 + Math.floor(rng() * 35);
    ctx.fillStyle = `rgba(${v},${v},${v + 2},0.16)`;
    ctx.fillRect(x, y, 2, 2);
  }

  // 固定方位外置电缆槽（Raceway，深灰纵条 + 固定卡箍）
  ctx.fillStyle = '#393d42';
  ctx.fillRect(108, 0, 26, H);
  ctx.fillStyle = '#585e65';
  ctx.fillRect(111, 0, 5, H);
  rctx.fillStyle = '#787878';
  rctx.fillRect(108, 0, 26, H);

  // 纵向无衬线编号标识（严格禁真实 SpaceX/NASA 徽标与国旗）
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
    // 顶部细警示环带
    ctx.fillStyle = '#1e2228';
    ctx.fillRect(cx - 56, 250, 112, 10);
    ctx.restore();
  };
  drawVerticalCode(360);
  drawVerticalCode(870);

  // 复用助推器基础发射态烧蚀烟灰（严格自底向上：y = H 处最浓，向上延伸至约 38% 高度撕裂渐淡）
  const baseEngineGrad = ctx.createLinearGradient(0, H, 0, H * 0.88);
  baseEngineGrad.addColorStop(0, 'rgba(34,30,27,0.88)');
  baseEngineGrad.addColorStop(0.45, 'rgba(46,41,37,0.52)');
  baseEngineGrad.addColorStop(1, 'rgba(46,41,37,0)');
  ctx.fillStyle = baseEngineGrad;
  ctx.fillRect(0, H * 0.88, W, H * 0.12);

  for (let i = 0; i < 95; i++) {
    const sx = rng() * W;
    const sw = 6 + rng() * 26;
    const sh = H * (0.14 + rng() * 0.24);
    const alpha = 0.08 + rng() * 0.22;
    const g = ctx.createLinearGradient(0, H, 0, H - sh);
    g.addColorStop(0, `rgba(38,33,29,${alpha * 1.4})`);
    g.addColorStop(0.55, `rgba(52,46,40,${alpha * 0.75})`);
    g.addColorStop(1, 'rgba(52,46,40,0)');
    ctx.fillStyle = g;
    ctx.fillRect(sx, H - sh, sw, sh);

    // 烧蚀处同步提升粗糙度至 ~0.88 哑光炭黑质感
    const rg = rctx.createLinearGradient(0, H, 0, H - sh);
    rg.addColorStop(0, 'rgba(236,236,236,0.75)');
    rg.addColorStop(1, 'rgba(236,236,236,0)');
    rctx.fillStyle = rg;
    rctx.fillRect(sx, H - sh, sw, sh);
  }

  // 再入后叠加强烧蚀烟灰遮罩贴图（Entry Burn 时动态加深至重度焦黑，复用无重编译）
  const sootCanvas = document.createElement('canvas');
  sootCanvas.width = 512;
  sootCanvas.height = 1024;
  const sctx = sootCanvas.getContext('2d');
  sctx.clearRect(0, 0, 512, 1024);
  const sg = sctx.createLinearGradient(0, 1024, 0, 320);
  sg.addColorStop(0, 'rgba(22,19,17,0.92)');
  sg.addColorStop(0.45, 'rgba(34,29,25,0.68)');
  sg.addColorStop(0.8, 'rgba(48,42,36,0.22)');
  sg.addColorStop(1, 'rgba(48,42,36,0)');
  sctx.fillStyle = sg;
  sctx.fillRect(0, 320, 512, 704);
  for (let i = 0; i < 72; i++) {
    const sx = rng() * 512;
    const sw = 4 + rng() * 18;
    const sh = 260 + rng() * 440;
    const lg = sctx.createLinearGradient(0, 1024, 0, 1024 - sh);
    lg.addColorStop(0, 'rgba(18,16,14,0.85)');
    lg.addColorStop(0.6, 'rgba(32,27,23,0.42)');
    lg.addColorStop(1, 'rgba(32,27,23,0)');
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

/** 离屏绘制 512×512 碳纤维级间段编织与铆钉贴图 */
function createInterstageTexture(maxAniso) {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#181a1d';
  ctx.fillRect(0, 0, S, S);

  // 斜向碳纤维微编织纹理
  ctx.strokeStyle = 'rgba(46,50,56,0.5)';
  ctx.lineWidth = 1;
  for (let i = -S; i < S * 2; i += 6) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + S, S);
    ctx.stroke();
  }
  // 上下端环向铆钉行
  for (const ry of [28, 52, S - 52, S - 28]) {
    for (let x = 8; x < S; x += 16) {
      ctx.fillStyle = '#0c0d0f';
      ctx.beginPath();
      ctx.arc(x, ry, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(170,180,192,0.55)';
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

/** 离屏绘制 512×512 镂空钛合金菱形格栅舵纹理（alphaTest=0.5，含 mipmaps 防摩尔纹） */
function createGridFinTexture(maxAniso) {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, S, S);

  // 外围钛金属边框
  ctx.strokeStyle = '#686e75';
  ctx.lineWidth = 34;
  ctx.strokeRect(17, 17, S - 34, S - 34);

  // 菱形对角格栅矩阵
  ctx.lineWidth = 13;
  ctx.strokeStyle = '#5c6168';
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
  // 边缘高光棱线
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#9aa2ab';
  for (let i = -S; i < S * 2; i += step) {
    ctx.beginPath();
    ctx.moveTo(i + 3, 0);
    ctx.lineTo(i + S + 3, S);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.anisotropy = Math.min(8, maxAniso || 4);
  return tex;
}

/** 构建单瓣整流罩尖拱回转几何体（外表面与内壁双层闭口，phiLength = π） */
function createFairingHalfGeometry(outerRadius, length, isInner) {
  const pts = [];
  const steps = 22;
  const rScale = isInner ? 0.94 : 1.0;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps; // 0 = 底部, 1 = 鼻锥尖端
    let r;
    if (t < 0.14) {
      // 底部由 1.85m 箭径平滑过渡到 2.60m 整流罩外径
      const k = t / 0.14;
      r = (ROCKET_DIMS.radius + (outerRadius - ROCKET_DIMS.radius) * Math.sin(k * Math.PI * 0.5)) * rScale;
    } else if (t < 0.56) {
      r = outerRadius * rScale;
    } else {
      // Tangent Ogive 空气动力尖拱鼻锥
      const u = (t - 0.56) / 0.44;
      r = Math.max(0.04, outerRadius * Math.pow(1 - Math.pow(u, 1.78), 0.56)) * rScale;
    }
    pts.push(new THREE.Vector2(r, t * length));
  }
  const geo = new THREE.LatheGeometry(pts, 32, 0, Math.PI);
  geo.computeVertexNormals();
  return geo;
}

/** 构建梅林 1D / MVac 喇叭形拉瓦尔喷管几何体 */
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

/** 辅助函数：把物体及其后代加入 Layer 2（供二级分离后的 3D 画中画相机独立渲染） */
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

  // ==================== 1. 一级助推器（原心位于喷管出口底面 y = 0） ====================
  const stage1Group = new THREE.Group();
  stage1Group.name = 'Falcon9_Stage1';
  scene.add(stage1Group);

  const { map: s1Map, roughnessMap: s1Rough, reentrySootMap } = createStage1Textures(maxAniso);
  disposables.push(s1Map, s1Rough, reentrySootMap);

  const s1Mat = track(
    new THREE.MeshStandardMaterial({
      map: s1Map,
      roughnessMap: s1Rough,
      roughness: 0.74,
      metalness: 0.06,
    }),
  );

  // 一级主箭体圆柱（r=1.85m, h=41.2m）
  const s1BodyGeo = track(new THREE.CylinderGeometry(ROCKET_DIMS.radius, ROCKET_DIMS.radius, ROCKET_DIMS.s1Length, 48, 1, false));
  const s1Body = new THREE.Mesh(s1BodyGeo, s1Mat);
  s1Body.position.y = ROCKET_DIMS.nozzleLength + ROCKET_DIMS.s1Length * 0.5;
  s1Body.castShadow = true;
  s1Body.receiveShadow = true;
  stage1Group.add(s1Body);

  // 动态再入焦黑烧蚀薄套（Entry Burn 期间由 0 平滑增至 0.72 真实还原复用回程焦黑质感）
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
  const s1SootGeo = track(new THREE.CylinderGeometry(ROCKET_DIMS.radius + 0.012, ROCKET_DIMS.radius + 0.012, ROCKET_DIMS.s1Length, 40, 1, true));
  const s1SootMesh = new THREE.Mesh(s1SootGeo, s1SootOverlayMat);
  s1SootMesh.position.y = s1Body.position.y;
  stage1Group.add(s1SootMesh);

  // Octaweb 底部热防护引擎舱裙与 9 台梅林 1D 喷管（八边形 8 + 中心 1）
  const darkMetalMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x26282b,
      roughness: 0.42,
      metalness: 0.85,
    }),
  );
  const nozzleMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x2f2d2c,
      roughness: 0.36,
      metalness: 0.9,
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

  // 黑色碳纤维级间段（Interstage，挂载在一级顶端随一级返回）
  const interstageTex = track(createInterstageTexture(maxAniso));
  const interstageMat = track(
    new THREE.MeshPhysicalMaterial({
      map: interstageTex,
      color: 0xffffff,
      roughness: 0.44,
      metalness: 0.14,
      clearcoat: 0.28,
      clearcoatRoughness: 0.4,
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

  // 中央气动分离推杆（MECO 分离瞬间向上推出）
  const pusherMat = track(new THREE.MeshStandardMaterial({ color: 0xa4acb5, roughness: 0.35, metalness: 0.82 }));
  const pusherGeo = track(new THREE.CylinderGeometry(0.16, 0.2, 3.4, 12));
  const pusherRod = new THREE.Mesh(pusherGeo, pusherMat);
  pusherRod.position.y = ROCKET_DIMS.nozzleLength + ROCKET_DIMS.s1Length + ROCKET_DIMS.interstageLength - 1.2;
  stage1Group.add(pusherRod);

  // 4 片可折叠/展开并气动偏转的镂空钛合金格栅舵（位于级间段底部外圈）
  const gridFinTex = track(createGridFinTexture(maxAniso));
  const gridFinMat = track(
    new THREE.MeshStandardMaterial({
      map: gridFinTex,
      color: 0xb9bec5,
      roughness: 0.42,
      metalness: 0.85,
      alphaTest: 0.5,
      side: THREE.DoubleSide,
    }),
  );
  const titaniumFrameMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x62676e,
      roughness: 0.4,
      metalness: 0.88,
    }),
  );
  const finMountGeo = track(new THREE.BoxGeometry(0.55, 0.72, 0.55));
  const finPlaneGeo = track(new THREE.PlaneGeometry(1.52, 2.05));
  const finEdgeLongGeo = track(new THREE.BoxGeometry(0.1, 2.08, 0.22));
  const finEdgeShortGeo = track(new THREE.BoxGeometry(1.56, 0.1, 0.22));

  const gridFins = [];
  const finY = ROCKET_DIMS.nozzleLength + ROCKET_DIMS.s1Length + 1.1;
  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const radialGroup = new THREE.Group();
    radialGroup.position.set(Math.cos(angle) * (ROCKET_DIMS.radius + 0.05), finY, Math.sin(angle) * (ROCKET_DIMS.radius + 0.05));
    radialGroup.rotation.y = -angle;
    stage1Group.add(radialGroup);

    const mount = new THREE.Mesh(finMountGeo, titaniumFrameMat);
    radialGroup.add(mount);

    // 展开枢轴（绕局部 Z 轴从贴壁垂下旋转 90° 至水平伸出）
    const deployPivot = new THREE.Group();
    deployPivot.position.set(0.28, 0, 0);
    radialGroup.add(deployPivot);

    // 偏转控制枢轴（绕伸出轴 X 旋转调节攻角）
    const steerPivot = new THREE.Group();
    deployPivot.add(steerPivot);

    // 立体有厚度的镂空格栅桨体（双层平面夹厚边防侧看薄纸感）
    const plateTop = new THREE.Mesh(finPlaneGeo, gridFinMat);
    plateTop.rotation.x = -Math.PI / 2;
    plateTop.position.set(0, -1.12, 0.08);
    plateTop.rotation.set(0, Math.PI / 2, 0);
    steerPivot.add(plateTop);

    const plateBot = new THREE.Mesh(finPlaneGeo, gridFinMat);
    plateBot.position.set(0, -1.12, -0.08);
    plateBot.rotation.set(0, Math.PI / 2, 0);
    steerPivot.add(plateBot);

    // 四周立体厚钛边框
    const railA = new THREE.Mesh(finEdgeLongGeo, titaniumFrameMat);
    railA.position.set(0, -1.12, 0.76);
    steerPivot.add(railA);
    const railB = new THREE.Mesh(finEdgeLongGeo, titaniumFrameMat);
    railB.position.set(0, -1.12, -0.76);
    steerPivot.add(railB);
    const tipBar = new THREE.Mesh(finEdgeShortGeo, titaniumFrameMat);
    tipBar.rotation.y = Math.PI / 2;
    tipBar.position.set(0, -2.14, 0);
    steerPivot.add(tipBar);

    gridFins.push({ deployPivot, steerPivot, angle });
  }

  // 顶部两侧冷气氮气 RCS 喷口簇（视觉可见且提供发射点锚标）
  const rcsPodGeo = track(new THREE.BoxGeometry(0.32, 0.65, 0.42));
  const rcsY = ROCKET_DIMS.nozzleLength + ROCKET_DIMS.s1Length + 3.8;
  const rcsAnchors = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const pod = new THREE.Mesh(rcsPodGeo, darkMetalMat);
    pod.position.set(Math.cos(a) * (ROCKET_DIMS.radius + 0.14), rcsY, Math.sin(a) * (ROCKET_DIMS.radius + 0.14));
    pod.rotation.y = -a;
    stage1Group.add(pod);
    rcsAnchors.push({
      localPos: new THREE.Vector3(Math.cos(a) * (ROCKET_DIMS.radius + 0.34), rcsY, Math.sin(a) * (ROCKET_DIMS.radius + 0.34)),
      localDir: new THREE.Vector3(Math.cos(a), 0.12, Math.sin(a)).normalize(),
    });
  }

  // 4 条带伸缩液压撑杆的碳纤维折叠着陆腿（折叠紧贴箭体，展开后跨度 18m，脚垫精准下探至 y = -2.10m）
  const carbonLegMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x17191d,
      roughness: 0.44,
      metalness: 0.16,
      clearcoat: 0.25,
    }),
  );
  const strutMetalMat = track(new THREE.MeshStandardMaterial({ color: 0x9aa2ab, roughness: 0.32, metalness: 0.9 }));
  const legLength = 9.45;
  const legBodyGeo = track(new THREE.BoxGeometry(0.42, legLength, 1.05));
  const footpadGeo = track(new THREE.CylinderGeometry(0.48, 0.62, 0.22, 12));
  const strutGeo = track(new THREE.CylinderGeometry(0.11, 0.14, 1.0, 10));

  const landingLegs = [];
  const legHingeY = ROCKET_DIMS.nozzleLength + 0.65; // y = 2.0m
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

    // 腿板沿 +Y 向上折叠（angle = 0 紧贴箭体；angle = 115.6° 向外下翻锁死，脚垫落于 y = -2.10m）
    const legMesh = new THREE.Mesh(legBodyGeo, carbonLegMat);
    legMesh.position.set(0.16, legLength * 0.5, 0);
    legMesh.castShadow = true;
    hingePivot.add(legMesh);

    const footpad = new THREE.Mesh(footpadGeo, strutMetalMat);
    footpad.position.set(0.16, legLength, 0);
    hingePivot.add(footpad);

    // 液压伸缩拉杆（连接箭体高位锚点与腿板中段膝关节，每帧解析更新位置与拉伸长度）
    const strutMesh = new THREE.Mesh(strutGeo, strutMetalMat);
    strutMesh.castShadow = true;
    legRoot.add(strutMesh);

    landingLegs.push({ hingePivot, strutMesh, footpad });
  }

  // ==================== 2. 二级箭体 + 红热自发光 MVac + 60 片层叠 Starlink（同步挂 Layer 2） ====================
  const stage2Group = new THREE.Group();
  stage2Group.name = 'Falcon9_Stage2';
  scene.add(stage2Group);

  const s2WhiteMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xedeff1,
      roughness: 0.58,
      metalness: 0.06,
    }),
  );
  const s2BodyGeo = track(new THREE.CylinderGeometry(ROCKET_DIMS.radius, ROCKET_DIMS.radius, ROCKET_DIMS.s2Length, 44));
  const s2Body = new THREE.Mesh(s2BodyGeo, s2WhiteMat);
  s2Body.position.y = ROCKET_DIMS.s2Length * 0.5;
  s2Body.castShadow = true;
  stage2Group.add(s2Body);

  // 二级顶部载荷适配器与黑色条带
  const s2BandGeo = track(new THREE.CylinderGeometry(ROCKET_DIMS.radius + 0.02, ROCKET_DIMS.radius + 0.02, 0.7, 44));
  const s2Band = new THREE.Mesh(s2BandGeo, darkMetalMat);
  s2Band.position.y = ROCKET_DIMS.s2Length - 0.5;
  stage2Group.add(s2Band);

  const adapterGeo = track(new THREE.CylinderGeometry(1.1, ROCKET_DIMS.radius, 1.35, 32));
  const adapter = new THREE.Mesh(adapterGeo, darkMetalMat);
  adapter.position.y = ROCKET_DIMS.s2Length + 0.675;
  stage2Group.add(adapter);

  // 二级真空大扩张比 MVac 铌合金喷管（加热后呈现 #ff4b1f 炽红自发光）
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

  // 喉部更炙热的橙黄内环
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

  // 60 片层叠 Starlink 卫星平板载荷阵列（双 InstancedMesh：金属机身 + 深蓝太阳能板）
  const starlinkGroup = new THREE.Group();
  starlinkGroup.position.y = ROCKET_DIMS.s2Length + 1.4;
  stage2Group.add(starlinkGroup);

  const satCount = 60;
  const satBodyGeo = track(new THREE.BoxGeometry(2.85, 0.11, 1.38));
  const satPanelGeo = track(new THREE.BoxGeometry(2.62, 0.03, 1.18));
  const satMetalMat = track(new THREE.MeshStandardMaterial({ color: 0xb9bec4, roughness: 0.3, metalness: 0.88 }));
  const satSolarMat = track(new THREE.MeshStandardMaterial({ color: 0x152842, roughness: 0.24, metalness: 0.34 }));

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

  // 四根载荷压紧拉杆
  const rodGeo = track(new THREE.CylinderGeometry(0.045, 0.045, 6.7, 8));
  for (const [rx, rz] of [
    [-1.48, -1.48],
    [1.48, -1.48],
    [-1.48, 1.48],
    [1.48, 1.48],
  ]) {
    const rod = new THREE.Mesh(rodGeo, strutMetalMat);
    rod.position.set(rx, 3.35, rz);
    starlinkGroup.add(rod);
  }

  enableLayerRecursive(stage2Group, 2);

  // ==================== 3. 双瓣厚壁蛤壳式整流罩（独立刚体便于分离飘落） ====================
  const fairingOuterGeo = track(createFairingHalfGeometry(ROCKET_DIMS.fairingRadius, ROCKET_DIMS.fairingLength, false));
  const fairingInnerGeo = track(createFairingHalfGeometry(ROCKET_DIMS.fairingRadius, ROCKET_DIMS.fairingLength, true));
  const fairingOuterMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf0f2f4,
      roughness: 0.52,
      metalness: 0.05,
    }),
  );
  const fairingInnerMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x26292e,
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

  // 复用临时四元数与向量，零热循环分配
  const _qS1 = new THREE.Quaternion();
  const _qS2 = new THREE.Quaternion();
  const _qF = new THREE.Quaternion();
  const _vTmp = new THREE.Vector3();

  /** 同步多级火箭世界浮动原点位置、姿态、格栅舵、碳纤维着陆腿解析连杆与 MVac 热发光 */
  function update(snap, origin64) {
    // 1. 一级主体位姿
    stage1Group.position.set(snap.s1Pos.x - origin64.x, snap.s1Pos.y - origin64.y, snap.s1Pos.z - origin64.z);
    _qS1.set(snap.s1Quat[0], snap.s1Quat[1], snap.s1Quat[2], snap.s1Quat[3]);
    stage1Group.quaternion.copy(_qS1);

    // 烧蚀加深（Entry Burn 及着陆段平滑提升至重度焦黑）
    s1SootOverlayMat.opacity = clamp(snap.reentrySootMix ?? 0, 0, 0.78);

    // 气动分离推杆在分离瞬间伸出 1.6m
    pusherRod.position.y =
      ROCKET_DIMS.nozzleLength + ROCKET_DIMS.s1Length + ROCKET_DIMS.interstageLength - 1.2 + (snap.separated ? 1.45 : 0);

    // 4 片钛合金格栅舵展开（0°→90°）与实时偏转
    const finAngle = -clamp(snap.gridFinDeploy, 0, 1) * (Math.PI * 0.5);
    const pitchDef = snap.gridFinDeflectRad.pitch || 0;
    const yawDef = snap.gridFinDeflectRad.yaw || 0;
    for (let i = 0; i < 4; i++) {
      const fin = gridFins[i];
      fin.deployPivot.rotation.z = finAngle;
      // 对称舵面按安装方位组合俯仰/偏航偏转
      const deflect = Math.cos(fin.angle) * pitchDef + Math.sin(fin.angle) * yawDef;
      fin.steerPivot.rotation.y = clamp(deflect, -0.35, 0.35);
    }

    // 4 条碳纤维着陆腿同步流畅展开锁死（展开角 115.6°，脚垫落于 y = -2.10m）+ 伸缩液压撑杆解析连杆
    const deploy = clamp(snap.legDeploy, 0, 1);
    const openAngle = deploy * 2.018; // ~115.6 deg
    for (let i = 0; i < 4; i++) {
      const leg = landingLegs[i];
      leg.hingePivot.rotation.z = -openAngle;
      // 脚垫贴地角度自动补偿，展开后水平贴合 ASDS 甲板
      leg.footpad.rotation.z = openAngle - Math.PI;

      // 计算膝关节与箭体高位固定点，更新液压撑杆中点、姿态与拉伸长度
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

    // 2. 二级主体位姿与 MVac 铌合金喷管红热发光
    stage2Group.position.set(snap.s2Pos.x - origin64.x, snap.s2Pos.y - origin64.y, snap.s2Pos.z - origin64.z);
    _qS2.set(snap.s2Quat[0], snap.s2Quat[1], snap.s2Quat[2], snap.s2Quat[3]);
    stage2Group.quaternion.copy(_qS2);

    const heat = clamp(snap.s2NozzleHeat, 0, 1);
    mvacMat.emissiveIntensity = heat * 2.15;
    mvacThroatMat.emissiveIntensity = heat * 2.85;

    // 3. 双瓣整流罩位姿（分离前严丝合缝包裹二级载荷，分离后独立翻滚飘离）
    fairingLeftGroup.position.set(snap.fairingL.x - origin64.x, snap.fairingL.y - origin64.y, snap.fairingL.z - origin64.z);
    _qF.set(snap.fairingL.qx, snap.fairingL.qy, snap.fairingL.qz, snap.fairingL.qw);
    fairingLeftGroup.quaternion.copy(_qF);

    fairingRightGroup.position.set(snap.fairingR.x - origin64.x, snap.fairingR.y - origin64.y, snap.fairingR.z - origin64.z);
    _qF.set(snap.fairingR.qx, snap.fairingR.qy, snap.fairingR.qz, snap.fairingR.qw);
    fairingRightGroup.quaternion.copy(_qF);
  }

  /** 计算一级喷管下方世界坐标（Float64 近似），供引擎点光源与尾焰使用 */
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
