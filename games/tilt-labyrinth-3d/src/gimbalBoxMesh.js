/**
 * 博物馆级黑胡桃木燕尾外箱、双轴联动滚花黄铜旋钮、内万向悬框与三材质真滚动滚珠组件。
 */

import * as THREE from 'three';
import {
  BALL_R,
  BOARD_H,
  BOARD_W,
  KNOB_GEAR_RATIO,
  MARBLE_PRESETS,
  OUTER_DEPTH,
  OUTER_H,
  OUTER_W,
} from './constants.js';

/** 构造带顶部微倒角的方柱几何（用于胡桃木箱壁、角护片与木框） */
export function createChamferedBoxGeo(w, h, d, bevel = 0.04) {
  const b = Math.max(0.008, Math.min(bevel, w * 0.28, d * 0.28, h * 0.28));
  const hw = Math.max(0.01, w * 0.5 - b);
  const hd = Math.max(0.01, d * 0.5 - b);
  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hd);
  shape.lineTo(hw, -hd);
  shape.lineTo(hw, hd);
  shape.lineTo(-hw, hd);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.02, h - b * 2),
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: b,
    bevelThickness: b,
  });
  geo.rotateX(-Math.PI / 2);
  geo.center();
  geo.computeVertexNormals();

  // 按三平面盒投影映射无缝直纹胡桃木 UV（长轴平移半宽避免 0 点对称折痕）
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  const alongZ = d > w;
  const scaleU = 0.085;
  const scaleV = 0.24;
  for (let i = 0; i < pos.count; i += 1) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    const nx = Math.abs(norm.getX(i));
    const ny = Math.abs(norm.getY(i));
    const nz = Math.abs(norm.getZ(i));
    if (ny >= nx && ny >= nz) {
      const longCoord = (alongZ ? pz + d * 0.5 : px + w * 0.5) * scaleU;
      const crossCoord = (alongZ ? px + w * 0.5 : pz + d * 0.5) * scaleV;
      uv.setXY(i, longCoord, crossCoord);
    } else if (nx >= nz) {
      uv.setXY(i, (pz + d * 0.5) * scaleU, (py + h * 0.5) * scaleV);
    } else {
      uv.setXY(i, (px + w * 0.5) * scaleU, (py + h * 0.5) * scaleV);
    }
  }
  uv.needsUpdate = true;
  return geo;
}

/** 创建固定黑胡桃燕尾外箱、双轴滚花旋钮、内万向悬框、三材质滚珠与贴板柔影 */
export function createGimbalBoxMesh(scene, pbr) {
  const root = new THREE.Group();
  scene.add(root);

  const disposables = [];
  const track = (item) => {
    disposables.push(item);
    return item;
  };

  // --- 共享高工艺 PBR 材质（手擦油润核桃木：克制镜面与暖棕高光色，杜绝俯视直反泛灰粉）---
  const walnutMat = track(new THREE.MeshPhysicalMaterial({
    color: '#ffffff',
    map: pbr.walnut.map,
    normalMap: pbr.walnut.normalMap,
    normalScale: new THREE.Vector2(0.42, 0.42),
    roughnessMap: pbr.walnut.roughnessMap,
    roughness: 1.0,
    metalness: 0.0,
    specularIntensity: 0.22,
    specularColor: new THREE.Color('#9c7656'),
    clearcoat: 0.0,
    envMapIntensity: 0.28,
  }));

  const oakPinMat = track(new THREE.MeshPhysicalMaterial({
    color: '#d4ab6c',
    map: pbr.oak.map,
    normalMap: pbr.oak.normalMap,
    normalScale: new THREE.Vector2(0.35, 0.35),
    roughness: 0.56,
    metalness: 0.02,
    clearcoat: 0.22,
    clearcoatRoughness: 0.36,
    envMapIntensity: 0.58,
  }));

  const walnutEndPinMat = track(new THREE.MeshStandardMaterial({
    color: '#201108',
    roughness: 0.72,
    metalness: 0.02,
  }));

  const brassMat = track(new THREE.MeshStandardMaterial({
    color: '#d4a657',
    roughnessMap: pbr.brassRoughness,
    roughness: 0.82,
    metalness: 0.92,
  }));

  // 内层万向悬框专用做旧暗古铜材质（降亮降反光，消除框缝亮黄反光带）
  const agedGimbalBrassMat = track(new THREE.MeshStandardMaterial({
    color: '#5a3f1a',
    roughnessMap: pbr.brassRoughness,
    roughness: 0.72,
    metalness: 0.62,
    envMapIntensity: 0.38,
  }));

  const knurlBrassMat = track(new THREE.MeshStandardMaterial({
    color: '#cfa14f',
    normalMap: pbr.knurlNormal,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: pbr.brassRoughness,
    roughness: 0.90,
    metalness: 0.90,
  }));

  const darkMetalMat = track(new THREE.MeshStandardMaterial({
    color: '#2b2016',
    roughness: 0.65,
    metalness: 0.45,
  }));

  const cavityFloorMat = track(new THREE.MeshBasicMaterial({
    color: '#201209',
    depthWrite: false,
  }));

  const innerWallLinerMat = track(new THREE.MeshStandardMaterial({
    color: '#241309',
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 0.12,
  }));

  // --- 1. 书桌底部烘焙柔投射影（置于内盘最大倾角包络下 y = -2.55，明暗双主题均提供扎实落地感）---
  const deskShadowGeo = track(new THREE.PlaneGeometry(OUTER_W + 3.8, OUTER_H + 3.6));
  deskShadowGeo.rotateX(-Math.PI / 2);
  const deskShadowMat = track(new THREE.MeshBasicMaterial({
    map: pbr.contactShadowMap,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
  }));
  const deskShadow = new THREE.Mesh(deskShadowGeo, deskShadowMat);
  deskShadow.position.set(0.35, -2.55, 1.05);
  deskShadow.renderOrder = -12;
  root.add(deskShadow);

  // --- 2. 固定北美黑胡桃木燕尾榫外箱（加高箱体收容满倾内托盘，杜绝倾转冒出顶沿）---
  const outerCabinet = new THREE.Group();
  root.add(outerCabinet);

  const wallT = 0.64;
  const cabinetDepth = OUTER_DEPTH + 0.63;
  const cabinetY = -0.06;
  const sideLongGeo = track(createChamferedBoxGeo(OUTER_W, cabinetDepth, wallT, 0.04));
  const sideShortGeo = track(createChamferedBoxGeo(wallT, cabinetDepth, OUTER_H - wallT * 2, 0.04));

  const northWall = new THREE.Mesh(sideLongGeo, walnutMat);
  northWall.position.set(0, cabinetY, -(OUTER_H * 0.5 - wallT * 0.5));
  northWall.receiveShadow = true;
  const southWall = new THREE.Mesh(sideLongGeo, walnutMat);
  southWall.position.set(0, cabinetY, OUTER_H * 0.5 - wallT * 0.5);
  southWall.receiveShadow = true;
  const westWall = new THREE.Mesh(sideShortGeo, walnutMat);
  westWall.position.set(-(OUTER_W * 0.5 - wallT * 0.5), cabinetY, 0);
  westWall.receiveShadow = true;
  const eastWall = new THREE.Mesh(sideShortGeo, walnutMat);
  eastWall.position.set(OUTER_W * 0.5 - wallT * 0.5, cabinetY, 0);
  eastWall.receiveShadow = true;
  outerCabinet.add(northWall, southWall, westWall, eastWall);

  // 外箱内壁深胡桃哑光衬条（消除强光在框缝内壁的漫反射发亮）
  const linerLongGeo = track(new THREE.BoxGeometry(OUTER_W - wallT * 2, cabinetDepth - 0.14, 0.04));
  const linerShortGeo = track(new THREE.BoxGeometry(0.04, cabinetDepth - 0.14, OUTER_H - wallT * 2));
  const lN = new THREE.Mesh(linerLongGeo, innerWallLinerMat); lN.position.set(0, cabinetY - 0.04, -(OUTER_H * 0.5 - wallT - 0.02));
  const lS = new THREE.Mesh(linerLongGeo, innerWallLinerMat); lS.position.set(0, cabinetY - 0.04, OUTER_H * 0.5 - wallT - 0.02);
  const lW = new THREE.Mesh(linerShortGeo, innerWallLinerMat); lW.position.set(-(OUTER_W * 0.5 - wallT - 0.02), cabinetY - 0.04, 0);
  const lE = new THREE.Mesh(linerShortGeo, innerWallLinerMat); lE.position.set(OUTER_W * 0.5 - wallT - 0.02, cabinetY - 0.04, 0);
  outerCabinet.add(lN, lS, lW, lE);

  // 外箱深胡桃暗底内衬（depthWrite=false 且最早绘制，既彻底消除满倾底板穿模又封暗框缝）
  const cavityGeo = track(new THREE.PlaneGeometry(OUTER_W - wallT * 2 + 0.08, OUTER_H - wallT * 2 + 0.08));
  cavityGeo.rotateX(-Math.PI / 2);
  const cavityFloor = new THREE.Mesh(cavityGeo, cavityFloorMat);
  cavityFloor.position.set(0, -1.04, 0);
  cavityFloor.renderOrder = -10;
  outerCabinet.add(cavityFloor);

  // 四角外露交替浅橡木/深胡桃端面燕尾榫齿（位于紧凑护角下方，全景可清晰辨识交替榫形）
  const pinGeo = track(new THREE.BoxGeometry(0.56, 0.38, 0.56));
  const corners = [
    [-1, -1], [1, -1], [-1, 1], [1, 1],
  ];
  const oakPinInst = track(new THREE.InstancedMesh(pinGeo, oakPinMat, 16));
  const walnutPinInst = track(new THREE.InstancedMesh(pinGeo, walnutEndPinMat, 16));
  oakPinInst.frustumCulled = false;
  walnutPinInst.frustumCulled = false;
  const instDummy = new THREE.Object3D();
  let oakPinIdx = 0;
  let walnutPinIdx = 0;
  for (const [sx, sz] of corners) {
    for (let k = 0; k < 4; k += 1) {
      const py = cabinetY - 0.66 + k * 0.42;
      const isOak = k % 2 === 0;
      const targetInst = isOak ? oakPinInst : walnutPinInst;

      instDummy.rotation.set(0, 0, 0);
      instDummy.position.set(sx * (OUTER_W * 0.5 + 0.022), py, sz * (OUTER_H * 0.5 - 0.44));
      instDummy.scale.set(0.22, 0.88, 1.0);
      instDummy.updateMatrix();
      targetInst.setMatrixAt(isOak ? oakPinIdx++ : walnutPinIdx++, instDummy.matrix);

      instDummy.position.set(sx * (OUTER_W * 0.5 - 0.44), py, sz * (OUTER_H * 0.5 + 0.022));
      instDummy.scale.set(1.0, 0.88, 0.22);
      instDummy.updateMatrix();
      targetInst.setMatrixAt(isOak ? oakPinIdx++ : walnutPinIdx++, instDummy.matrix);
    }
  }
  oakPinInst.instanceMatrix.needsUpdate = true;
  walnutPinInst.instanceMatrix.needsUpdate = true;
  outerCabinet.add(oakPinInst, walnutPinInst);

  // 四角紧凑拉丝黄铜 L 形角护片（0.68 × 0.24，仅包顶角让出侧面燕尾榫）+ 每角 2 枚埋头螺丝
  const bracketArmX = track(new THREE.BoxGeometry(0.68, 0.045, 0.24));
  const bracketArmZ = track(new THREE.BoxGeometry(0.24, 0.045, 0.68));
  const screwHeadGeo = track(new THREE.CylinderGeometry(0.056, 0.056, 0.025, 16));
  const screwSlotGeo = track(new THREE.BoxGeometry(0.085, 0.012, 0.018));
  const topY = cabinetY + cabinetDepth * 0.5 + 0.018;

  const screwHeadInst = track(new THREE.InstancedMesh(screwHeadGeo, brassMat, 8));
  const screwSlotInst = track(new THREE.InstancedMesh(screwSlotGeo, darkMetalMat, 8));
  screwHeadInst.frustumCulled = false;
  screwSlotInst.frustumCulled = false;
  let screwIdx = 0;

  for (const [sx, sz] of corners) {
    const cx = sx * (OUTER_W * 0.5 - 0.34);
    const cz = sz * (OUTER_H * 0.5 - 0.12);
    const arm1 = new THREE.Mesh(bracketArmX, brassMat);
    arm1.position.set(cx, topY, cz);
    outerCabinet.add(arm1);

    const arm2 = new THREE.Mesh(bracketArmZ, brassMat);
    arm2.position.set(sx * (OUTER_W * 0.5 - 0.12), topY, sz * (OUTER_H * 0.5 - 0.34));
    outerCabinet.add(arm2);

    const screwPts = [
      [sx * (OUTER_W * 0.5 - 0.50), sz * (OUTER_H * 0.5 - 0.12)],
      [sx * (OUTER_W * 0.5 - 0.12), sz * (OUTER_H * 0.5 - 0.50)],
    ];
    for (let si = 0; si < screwPts.length; si += 1) {
      const [px, pz] = screwPts[si];
      instDummy.scale.set(1, 1, 1);
      instDummy.rotation.set(0, 0, 0);
      instDummy.position.set(px, topY + 0.022, pz);
      instDummy.updateMatrix();
      screwHeadInst.setMatrixAt(screwIdx, instDummy.matrix);

      instDummy.position.set(px, topY + 0.036, pz);
      instDummy.rotation.set(0, (si + (sx > 0 ? 1 : 0)) * 0.72, 0);
      instDummy.updateMatrix();
      screwSlotInst.setMatrixAt(screwIdx, instDummy.matrix);
      screwIdx += 1;
    }
  }
  screwHeadInst.instanceMatrix.needsUpdate = true;
  screwSlotInst.instanceMatrix.needsUpdate = true;
  outerCabinet.add(screwHeadInst, screwSlotInst);

  // 外箱前缘斜面压印黄铜铭牌（LABYRINTH NO.01，微仰承光保证 58° 俯视清晰可读）
  const plaqueGeo = track(new THREE.BoxGeometry(2.95, 0.56, 0.06));
  const plaqueMat = track(new THREE.MeshStandardMaterial({
    map: pbr.plaqueMap,
    roughness: 0.36,
    metalness: 0.62,
  }));
  const plaqueMesh = new THREE.Mesh(plaqueGeo, plaqueMat);
  plaqueMesh.position.set(-3.15, topY + 0.015, OUTER_H * 0.5 - 0.22);
  plaqueMesh.rotation.x = -Math.PI * 0.48;
  outerCabinet.add(plaqueMesh);

  // --- 3. 左右/前后联动双轴滚花黄铜转轴旋钮（x=+7.75 控俯仰 X、z=+6.05 控横滚 Z）---
  const knobBodyGeo = track(new THREE.CylinderGeometry(0.42, 0.42, 0.48, 44));
  const knobCapGeo = track(new THREE.CylinderGeometry(0.36, 0.41, 0.06, 44));
  const knobSlotGeo = track(new THREE.BoxGeometry(0.56, 0.03, 0.06));
  const knobFlangeGeo = track(new THREE.CylinderGeometry(0.52, 0.54, 0.09, 32));
  const axleGeo = track(new THREE.CylinderGeometry(0.11, 0.11, 1.05, 18));

  function buildKnurledKnob(axis) {
    const pivot = new THREE.Group();
    const body = new THREE.Mesh(knobBodyGeo, knurlBrassMat);
    const cap = new THREE.Mesh(knobCapGeo, brassMat);
    cap.position.y = 0.27;
    const slot = new THREE.Mesh(knobSlotGeo, darkMetalMat);
    slot.position.y = 0.305;
    const axle = new THREE.Mesh(axleGeo, brassMat);
    axle.position.y = -0.34;
    pivot.add(body, cap, slot, axle);

    // 固定于外箱壁面的黄铜轴套法兰
    const flange = new THREE.Mesh(knobFlangeGeo, brassMat);

    if (axis === 'x') {
      // 右侧旋钮沿 +X 轴伸出，绕 X 轴旋转
      pivot.rotation.z = -Math.PI * 0.5;
      pivot.position.set(OUTER_W * 0.5 + 0.35, -0.05, 0);
      flange.rotation.z = -Math.PI * 0.5;
      flange.position.set(OUTER_W * 0.5 + 0.04, -0.05, 0);
      // 左侧对称黄铜盲轴帽强化双向机械支撑视觉
      const westCap = new THREE.Mesh(knobFlangeGeo, brassMat);
      westCap.rotation.z = Math.PI * 0.5;
      westCap.position.set(-(OUTER_W * 0.5 + 0.04), -0.05, 0);
      outerCabinet.add(westCap);
    } else {
      // 前侧旋钮沿 +Z 轴伸出，绕 Z 轴旋转
      pivot.rotation.x = Math.PI * 0.5;
      pivot.position.set(0, -0.05, OUTER_H * 0.5 + 0.35);
      flange.rotation.x = Math.PI * 0.5;
      flange.position.set(0, -0.05, OUTER_H * 0.5 + 0.04);
      const northCap = new THREE.Mesh(knobFlangeGeo, brassMat);
      northCap.rotation.x = -Math.PI * 0.5;
      northCap.position.set(0, -0.05, -(OUTER_H * 0.5 + 0.04));
      outerCabinet.add(northCap);
    }
    outerCabinet.add(flange);
    return pivot;
  }

  const pitchKnobPivot = buildKnurledKnob('x');
  const rollKnobPivot = buildKnurledKnob('z');
  const pitchKnobRotor = new THREE.Group();
  const rollKnobRotor = new THREE.Group();
  // 将旋钮网格挂于内层 Rotor 上绕其本地 Y（即世界 X/Z 轴）自转
  while (pitchKnobPivot.children.length > 0) pitchKnobRotor.add(pitchKnobPivot.children[0]);
  pitchKnobPivot.add(pitchKnobRotor);
  while (rollKnobPivot.children.length > 0) rollKnobRotor.add(rollKnobPivot.children[0]);
  rollKnobPivot.add(rollKnobRotor);
  outerCabinet.add(pitchKnobPivot, rollKnobPivot);

  // --- 4. 双轴万向悬挂层级树：转轴下沉至 -0.44 配合加高外箱，满倾对角仍完整露出外箱顶沿与暗缝 ---
  const outerGimbalRing = new THREE.Group();
  outerGimbalRing.position.y = -0.44;
  root.add(outerGimbalRing);

  // 内层做旧暗古铜方管万向悬框（沉于外箱上沿以下，杜绝缝隙刺眼反光）
  const ringW = BOARD_W + 1.06;
  const ringH = BOARD_H + 1.06;
  const tubeS = 0.11;
  const tubeLongGeo = track(new THREE.BoxGeometry(ringW, tubeS, tubeS));
  const tubeShortGeo = track(new THREE.BoxGeometry(tubeS, tubeS, ringH - tubeS));
  const rN = new THREE.Mesh(tubeLongGeo, agedGimbalBrassMat); rN.position.set(0, -0.22, -ringH * 0.5);
  const rS = new THREE.Mesh(tubeLongGeo, agedGimbalBrassMat); rS.position.set(0, -0.22, ringH * 0.5);
  const rW = new THREE.Mesh(tubeShortGeo, agedGimbalBrassMat); rW.position.set(-ringW * 0.5, -0.22, 0);
  const rE = new THREE.Mesh(tubeShortGeo, agedGimbalBrassMat); rE.position.set(ringW * 0.5, -0.22, 0);
  outerGimbalRing.add(rN, rS, rW, rE);

  // 左右及前后做旧黄铜万向枢轴销
  const pinAxisGeo = track(new THREE.CylinderGeometry(0.075, 0.075, 0.42, 16));
  const pEast = new THREE.Mesh(pinAxisGeo, agedGimbalBrassMat);
  pEast.rotation.z = Math.PI * 0.5; pEast.position.set(ringW * 0.5 + 0.16, -0.18, 0);
  const pWest = new THREE.Mesh(pinAxisGeo, agedGimbalBrassMat);
  pWest.rotation.z = Math.PI * 0.5; pWest.position.set(-(ringW * 0.5 + 0.16), -0.18, 0);
  const pNorth = new THREE.Mesh(pinAxisGeo, agedGimbalBrassMat);
  pNorth.rotation.x = Math.PI * 0.5; pNorth.position.set(0, -0.18, -(ringH * 0.5 - 0.14));
  const pSouth = new THREE.Mesh(pinAxisGeo, agedGimbalBrassMat);
  pSouth.rotation.x = Math.PI * 0.5; pSouth.position.set(0, -0.18, ringH * 0.5 - 0.14);
  outerGimbalRing.add(pEast, pWest, pNorth, pSouth);

  const innerBoardGroup = new THREE.Group();
  outerGimbalRing.add(innerBoardGroup);

  // --- 5. 三种可切高工艺滚珠材质（带细腻车削法线与贴板柔接触暗影）---
  const marbleGeo = track(new THREE.SphereGeometry(BALL_R, 48, 32));
  const marbleMaterials = {
    chrome: track(new THREE.MeshPhysicalMaterial({
      color: MARBLE_PRESETS.chrome.color,
      map: pbr.marbles.chromeMap,
      normalMap: pbr.marbles.chromeNormal,
      normalScale: new THREE.Vector2(0.15, 0.15),
      metalness: MARBLE_PRESETS.chrome.metalness,
      roughness: MARBLE_PRESETS.chrome.roughness,
      clearcoat: MARBLE_PRESETS.chrome.clearcoat,
      envMapIntensity: MARBLE_PRESETS.chrome.envInt,
    })),
    brass: track(new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      map: pbr.marbles.brassMap,
      metalness: MARBLE_PRESETS.brass.metalness,
      roughness: MARBLE_PRESETS.brass.roughness,
      clearcoat: MARBLE_PRESETS.brass.clearcoat,
      envMapIntensity: MARBLE_PRESETS.brass.envInt,
    })),
    obsidian: track(new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      map: pbr.marbles.obsidianMap,
      metalness: MARBLE_PRESETS.obsidian.metalness,
      roughness: MARBLE_PRESETS.obsidian.roughness,
      clearcoat: MARBLE_PRESETS.obsidian.clearcoat,
      clearcoatRoughness: 0.06,
      envMapIntensity: MARBLE_PRESETS.obsidian.envInt,
    })),
  };

  let activeMarbleId = 'chrome';
  const marbleMesh = new THREE.Mesh(marbleGeo, marbleMaterials.chrome);
  marbleMesh.castShadow = true;
  marbleMesh.receiveShadow = false;
  innerBoardGroup.add(marbleMesh);

  // 滚球贴板柔接触暗影（R3.4：贴板 +0.006 随球移动，坠洞或上悬桥平滑淡出）
  const shadowGeo = track(new THREE.PlaneGeometry(BALL_R * 2.75, BALL_R * 2.75));
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = track(new THREE.MeshBasicMaterial({
    map: pbr.contactShadowMap,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
  }));
  const contactShadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadowMesh.position.y = 0.006;
  contactShadowMesh.renderOrder = 2;
  innerBoardGroup.add(contactShadowMesh);

  /** 实时切换 3 种滚珠材质（零新建对象，暂停态同样生效） */
  function setMarbleMaterial(marbleId) {
    const id = marbleMaterials[marbleId] ? marbleId : 'chrome';
    activeMarbleId = id;
    marbleMesh.material = marbleMaterials[id];
  }

  /** 按物理状态同步双轴万向倾角（物理全幅 ±11.5°、视觉缩放至 ±4.1° 严守外箱顶沿以内）、滚花旋钮（×8）与滚球四元数 */
  function sync(simState) {
    const tx = simState.tiltX;
    const tz = simState.tiltZ;
    const VISUAL_TILT_SCALE = 0.36;
    outerGimbalRing.rotation.x = tx * VISUAL_TILT_SCALE;
    innerBoardGroup.rotation.z = tz * VISUAL_TILT_SCALE;

    // 左右/前侧双轴滚花黄铜旋钮严格按倾角 × 8 同步机械旋转
    pitchKnobRotor.rotation.y = tx * KNOB_GEAR_RATIO;
    rollKnobRotor.rotation.y = tz * KNOB_GEAR_RATIO;

    marbleMesh.position.set(simState.ball.x, simState.ball.y, simState.ball.z);
    marbleMesh.quaternion.set(
      simState.ball.qx,
      simState.ball.qy,
      simState.ball.qz,
      simState.ball.qw,
    );
    const sc = simState.ball.scale ?? 1.0;
    marbleMesh.scale.setScalar(sc);

    // 接触暗影随球离板高度或落井平滑淡出
    const heightAboveDeck = simState.ball.y - BALL_R;
    const fallingFade = simState.status === 'falling' ? 0 : (simState.status === 'won' ? Math.max(0, 1 - simState.winTimer * 2.5) : 1);
    const liftFade = Math.max(0, 1 - Math.abs(heightAboveDeck) * 3.2);
    shadowMat.opacity = 0.54 * fallingFade * liftFade;
    contactShadowMesh.position.set(simState.ball.x, 0.006, simState.ball.z);
    contactShadowMesh.visible = shadowMat.opacity > 0.02;
  }

  /** 启动 PSO 预热钩子：临时激活三枚滚珠材质编译全材质变体（C10） */
  function getWarmupHook() {
    const prevMat = marbleMesh.material;
    const extras = [];
    for (const key of ['brass', 'obsidian']) {
      const m = new THREE.Mesh(marbleGeo, marbleMaterials[key]);
      m.position.set(0, -10, 0);
      m.frustumCulled = false;
      innerBoardGroup.add(m);
      extras.push(m);
    }
    return () => {
      for (const m of extras) innerBoardGroup.remove(m);
      marbleMesh.material = prevMat;
    };
  }

  function dispose() {
    scene.remove(root);
    for (let i = 0; i < disposables.length; i += 1) {
      disposables[i].dispose();
    }
  }

  return {
    root,
    outerCabinet,
    outerGimbalRing,
    innerBoardGroup,
    marbleMesh,
    setMarbleMaterial,
    getMarbleId: () => activeMarbleId,
    sync,
    getWarmupHook,
    dispose,
  };
}
