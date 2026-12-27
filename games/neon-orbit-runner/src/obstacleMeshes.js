/**
 * 《霓虹轨道冲刺 V2》L2 五类立体障碍与三类道具定长 InstancedMesh 渲染器。
 * 全部实体经 sampleTrackBend 同步至微弧磁浮轨道局部标架（零漂移），
 * 遵守 C04 frustumCulled=false、远端地平平滑淡出与语义色彩强区分规范。
 */

import * as THREE from 'three';
import { ENTITY_KIND, LANES } from './constants.js';
import { sampleTrackBend } from './trackMath.js';

const CAP_PILLAR = 36;
const CAP_GATE = 32;
const CAP_BEAM = 28;
const CAP_DRONE = 16;
const CAP_RAMP = 12;
const CAP_GAP = 16;
const CAP_CRYSTAL = 84;
const CAP_SHIELD = 8;
const CAP_MAGNET = 8;

/** 为障碍/道具材质注入统一远端淡出，确保从深空平滑浮现不生硬弹入 */
function patchObstacleHorizonFade(mat, cacheKey) {
  mat.customProgramCacheKey = () => cacheKey;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vObsZ;')
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vec4 _wpObs = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  _wpObs = instanceMatrix * _wpObs;
#endif
_wpObs = modelMatrix * _wpObs;
vObsZ = _wpObs.z;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vObsZ;')
      .replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
float _oFade = 1.0 - smoothstep(108.0, 144.0, -vObsZ);
gl_FragColor.rgb *= _oFade;
gl_FragColor.a = _oFade;`,
      );
  };
  return mat;
}

/** 离屏绘制悬空梁纵向洋红渐变贴图（中心 #ff8be6、上下缘 #b0149a，防整块过曝纯白） */
function createBeamGradientTex() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0.0, '#7c0d6d');
  g.addColorStop(0.24, '#b0149a');
  g.addColorStop(0.50, '#ff8be6');
  g.addColorStop(0.76, '#b0149a');
  g.addColorStop(1.0, '#7c0d6d');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 128);
  // 细微横向光栅条纹
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  for (let y = 12; y < 120; y += 14) ctx.fillRect(0, y, 64, 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 离屏绘制断轨跳板由底至唇沿亮度渐变 + 导流箭纹贴图 */
function createRampGradientTex() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 256, 0, 0);
  g.addColorStop(0.0, '#092238');
  g.addColorStop(0.45, '#0ea5c6');
  g.addColorStop(0.88, '#38f6ff');
  g.addColorStop(1.0, '#f0fdff');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);

  // 三道发光前进箭头导流纹
  ctx.strokeStyle = 'rgba(240, 253, 255, 0.85)';
  ctx.lineWidth = 14;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const y of [196, 132, 68]) {
    ctx.beginPath();
    ctx.moveTo(46, y + 26);
    ctx.lineTo(128, y - 16);
    ctx.lineTo(210, y + 26);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 离屏绘制断轨深渊警示斜纹边框 + 中心深黑缺口贴图 */
function createGapAbyssTex() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d');
  // 中心深黑星渊缺口
  ctx.fillStyle = '#010207';
  ctx.fillRect(0, 0, 256, 512);

  // 内侧暗红深度网格线增强下陷纵深感
  ctx.strokeStyle = 'rgba(136, 18, 56, 0.35)';
  ctx.lineWidth = 2;
  for (let y = 32; y < 480; y += 44) {
    ctx.beginPath(); ctx.moveTo(22, y); ctx.lineTo(234, y); ctx.stroke();
  }

  // 四周黑/玫红警示斜纹带
  const drawStripes = (x, y, w, h) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.fillStyle = '#180510';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#ff2a55';
    for (let k = -h; k < w + h; k += 24) {
      ctx.beginPath();
      ctx.moveTo(x + k, y);
      ctx.lineTo(x + k + 12, y);
      ctx.lineTo(x + k - h + 12, y + h);
      ctx.lineTo(x + k - h, y + h);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  };
  drawStripes(0, 0, 256, 26);
  drawStripes(0, 486, 256, 26);
  drawStripes(0, 0, 18, 512);
  drawStripes(238, 0, 18, 512);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 创建带角度斜坡跳板闭口楔形几何体 */
function createRampGeo() {
  const geo = new THREE.BoxGeometry(2.12, 0.92, 4.4, 2, 1, 4);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const z = pos.getZ(i);
    // z=+2.2 为起跳入口(贴地)，z=-2.2 为飞跃前沿(高 0.95m)
    const t = THREE.MathUtils.clamp((2.2 - z) / 4.4, 0, 1);
    const topY = 0.08 + t * 0.92;
    pos.setY(i, y > 0 ? topY : 0.0);
  }
  geo.computeVertexNormals();
  return geo;
}

export function createObstacleVisuals(scene) {
  const disposables = new Set();
  const track = (x) => { disposables.add(x); return x; };

  const makeInst = (geo, mat, cap) => {
    const mesh = new THREE.InstancedMesh(track(geo), track(mat), cap);
    mesh.frustumCulled = false; // C04：每帧动态更新矩阵的 InstancedMesh 禁视锥剔除
    mesh.count = 0;
    scene.add(mesh);
    return track(mesh);
  };

  const darkArmorMat = patchObstacleHorizonFade(new THREE.MeshStandardMaterial({
    color: '#161b29',
    metalness: 0.82,
    roughness: 0.28,
    envMapIntensity: 0.9,
  }), 'nor-obs-armor');

  // 1. 玫红脉冲光柱（#ff2a55 醒目外露脉冲核心 + 底部/中段/顶部六角装甲箍环 + 地面红环）
  const pillarCapGeo = new THREE.CylinderGeometry(0.64, 0.70, 0.36, 6);
  const pillarFrame = makeInst(pillarCapGeo, darkArmorMat, CAP_PILLAR * 3);
  const pillarCoreMat = patchObstacleHorizonFade(new THREE.MeshStandardMaterial({
    color: '#2a0610',
    emissive: new THREE.Color('#ff2a55'),
    emissiveIntensity: 3.15,
    roughness: 0.14,
  }), 'nor-obs-pillar-core');
  const pillarCore = makeInst(new THREE.CylinderGeometry(0.42, 0.42, 4.28, 12), pillarCoreMat, CAP_PILLAR);
  const pillarRingGeo = new THREE.TorusGeometry(0.84, 0.065, 8, 20);
  pillarRingGeo.rotateX(Math.PI / 2);
  const pillarRing = makeInst(pillarRingGeo, pillarCoreMat, CAP_PILLAR);

  // 2. 琥珀激光矮栅（#ff9f1c 偏橙琥珀 6Hz 脉冲横向光栏 + 双立柱，形状与旋转晶石强区分）
  const gatePost = makeInst(new THREE.BoxGeometry(0.24, 1.12, 0.34), darkArmorMat, CAP_GATE * 2);
  const gateBarMat = patchObstacleHorizonFade(new THREE.MeshStandardMaterial({
    color: '#2b1604',
    emissive: new THREE.Color('#ff9f1c'),
    emissiveIntensity: 2.9,
    roughness: 0.2,
  }), 'nor-obs-gate-bar');
  const gateBar = makeInst(new THREE.BoxGeometry(2.12, 0.18, 0.16), gateBarMat, CAP_GATE * 2);

  // 3. 紫洋红悬空激光横梁（下缘离轨 1.65m，纵向渐变防整块过曝纯白，emissiveIntensity <= 1.2）
  const beamGradTex = track(createBeamGradientTex());
  const beamPost = makeInst(new THREE.BoxGeometry(0.24, 2.75, 0.38), darkArmorMat, CAP_BEAM * 2);
  const beamBarMat = patchObstacleHorizonFade(new THREE.MeshStandardMaterial({
    color: '#3a0a36',
    map: beamGradTex,
    emissiveMap: beamGradTex,
    emissive: new THREE.Color('#ff3fd0'),
    emissiveIntensity: 1.15,
    roughness: 0.22,
  }), 'nor-obs-beam-bar');
  const beamBar = makeInst(new THREE.BoxGeometry(2.38, 0.72, 0.52), beamBarMat, CAP_BEAM);
  const beamCoreMat = patchObstacleHorizonFade(new THREE.MeshStandardMaterial({
    color: '#ff8be6',
    emissive: new THREE.Color('#ff3fd0'),
    emissiveIntensity: 1.25,
    roughness: 0.16,
  }), 'nor-obs-beam-core');
  const beamCore = makeInst(new THREE.BoxGeometry(2.26, 0.12, 0.58), beamCoreMat, CAP_BEAM);

  // 4. 巡游扫描无人机（装甲机身 + 双侧旋翼环 + 红眼扫描仪 + 地面横移预警红线）
  const droneBody = makeInst(new THREE.OctahedronGeometry(0.62, 1), darkArmorMat, CAP_DRONE);
  const droneEyeMat = patchObstacleHorizonFade(new THREE.MeshStandardMaterial({
    color: '#300510',
    emissive: new THREE.Color('#ff2442'),
    emissiveIntensity: 3.4,
    roughness: 0.14,
  }), 'nor-obs-drone-eye');
  const droneEye = makeInst(new THREE.SphereGeometry(0.22, 12, 10), droneEyeMat, CAP_DRONE);
  const droneRotorGeo = new THREE.TorusGeometry(0.32, 0.045, 8, 16);
  droneRotorGeo.rotateX(Math.PI / 2);
  const droneRotor = makeInst(droneRotorGeo, droneEyeMat, CAP_DRONE * 2);
  const droneWarnLine = makeInst(new THREE.BoxGeometry(3.5, 0.04, 0.22), droneEyeMat, CAP_DRONE);

  // 5. 断轨飞跃跳板（底到唇沿亮度渐变 + 箭纹 + 白亮唇边）与深黑警示斜纹星渊缺口
  const rampTex = track(createRampGradientTex());
  const rampMat = patchObstacleHorizonFade(new THREE.MeshStandardMaterial({
    color: '#0e283c',
    map: rampTex,
    emissiveMap: rampTex,
    emissive: new THREE.Color('#38f6ff'),
    emissiveIntensity: 1.15,
    metalness: 0.45,
    roughness: 0.28,
  }), 'nor-obs-ramp');
  const rampMesh = makeInst(createRampGeo(), rampMat, CAP_RAMP);
  const rampTrimMat = patchObstacleHorizonFade(new THREE.MeshStandardMaterial({
    color: '#ffffff',
    emissive: new THREE.Color('#e0fbff'),
    emissiveIntensity: 2.2,
    roughness: 0.15,
  }), 'nor-obs-ramp-trim');
  const rampTrim = makeInst(new THREE.BoxGeometry(2.16, 0.08, 0.18), rampTrimMat, CAP_RAMP);

  const gapTex = track(createGapAbyssTex());
  const gapPitMat = patchObstacleHorizonFade(new THREE.MeshStandardMaterial({
    color: '#1a0a12',
    map: gapTex,
    emissiveMap: gapTex,
    emissive: new THREE.Color('#ff2a55'),
    emissiveIntensity: 0.62,
    roughness: 0.92,
    metalness: 0.1,
  }), 'nor-obs-gap');
  const gapPit = makeInst(new THREE.BoxGeometry(2.54, 0.18, 18.2), gapPitMat, CAP_GAP);
  const gapRim = makeInst(new THREE.BoxGeometry(2.56, 0.10, 0.30), pillarCoreMat, CAP_GAP * 2);

  // 6. 收益道具：旋转明金八面体晶石（#facc15）、青翠护盾棱镜球（#22d3ee）、蓝紫磁吸双环（#a855f7）
  const crystalMat = patchObstacleHorizonFade(new THREE.MeshPhysicalMaterial({
    color: '#facc15',
    emissive: new THREE.Color('#f59e0b'),
    emissiveIntensity: 1.85,
    metalness: 0.35,
    roughness: 0.12,
    clearcoat: 1.0,
    envMapIntensity: 1.4,
  }), 'nor-obs-crystal');
  const crystalMesh = makeInst(new THREE.OctahedronGeometry(0.42, 0), crystalMat, CAP_CRYSTAL);

  const shieldMat = patchObstacleHorizonFade(new THREE.MeshPhysicalMaterial({
    color: '#22d3ee',
    emissive: new THREE.Color('#10b981'),
    emissiveIntensity: 2.4,
    metalness: 0.25,
    roughness: 0.14,
    clearcoat: 1.0,
  }), 'nor-obs-shield');
  const shieldCore = makeInst(new THREE.IcosahedronGeometry(0.42, 0), shieldMat, CAP_SHIELD);
  const shieldRing = makeInst(new THREE.TorusGeometry(0.62, 0.055, 8, 22), shieldMat, CAP_SHIELD);

  const magnetMat = patchObstacleHorizonFade(new THREE.MeshPhysicalMaterial({
    color: '#a855f7',
    emissive: new THREE.Color('#818cf8'),
    emissiveIntensity: 2.35,
    metalness: 0.45,
    roughness: 0.16,
    clearcoat: 1.0,
  }), 'nor-obs-magnet');
  const magnetRingA = makeInst(new THREE.TorusGeometry(0.46, 0.09, 10, 20), magnetMat, CAP_MAGNET);
  const magnetRingB = makeInst(new THREE.TorusGeometry(0.32, 0.07, 10, 18), shieldMat, CAP_MAGNET);

  const _bend = {};
  const _dummy = new THREE.Object3D();

  /** 通用轨道局部→世界姿态摆放函数（与 trackMath 100% 同源） */
  function placeOnTrack(xL, yL, z, scrollDist, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    sampleTrackBend(z, scrollDist, _bend);
    const cb = Math.cos(_bend.bankAngle);
    const sb = Math.sin(_bend.bankAngle);
    _dummy.position.set(
      _bend.dx + xL * cb + yL * sb,
      _bend.dy - xL * sb + yL * cb,
      z,
    );
    _dummy.rotation.set(_bend.pitchAngle * 0.55 + rx, ry, -_bend.bankAngle + rz);
    _dummy.scale.set(sx, sy, sz);
    _dummy.updateMatrix();
    return _dummy.matrix;
  }

  function syncFromPool(pool, scrollDist, time) {
    let nPillar = 0;
    let nGate = 0;
    let nBeam = 0;
    let nDrone = 0;
    let nRamp = 0;
    let nGap = 0;
    let nCrystal = 0;
    let nShield = 0;
    let nMagnet = 0;

    // 琥珀矮栅 6Hz 高辨识闪烁脉冲（与静态金晶石视觉拉开）
    gateBarMat.emissiveIntensity = 2.4 + 0.9 * (0.5 + 0.5 * Math.sin(time * Math.PI * 12.0));
    pillarCoreMat.emissiveIntensity = 2.85 + 0.55 * Math.sin(time * 7.2);

    for (let i = 0; i < pool.capacity; i++) {
      if (!pool.active[i]) continue;
      const z = scrollDist - pool.anchorDist[i];
      if (z < -144 || z > 15) continue;

      const kind = pool.kind[i];
      const xL = pool.xLocal[i];

      if (kind === ENTITY_KIND.PILLAR && nPillar < CAP_PILLAR) {
        pillarFrame.setMatrixAt(nPillar * 3, placeOnTrack(xL, 0.22, z, scrollDist, 0, 0, 0, 1.1, 1.0, 1.1));
        pillarFrame.setMatrixAt(nPillar * 3 + 1, placeOnTrack(xL, 2.25, z, scrollDist, 0, 0, 0, 0.92, 0.65, 0.92));
        pillarFrame.setMatrixAt(nPillar * 3 + 2, placeOnTrack(xL, 4.24, z, scrollDist, 0, 0, 0, 1.02, 0.95, 1.02));
        pillarCore.setMatrixAt(nPillar, placeOnTrack(xL, 2.2, z, scrollDist, 0, 0, 0, 1, 1, 1));
        const pulse = 1.0 + 0.14 * Math.sin(time * 9.0 + i);
        pillarRing.setMatrixAt(nPillar, placeOnTrack(xL, 0.08, z, scrollDist, 0, 0, 0, pulse, 1, pulse));
        nPillar += 1;
      } else if (kind === ENTITY_KIND.GATE && nGate < CAP_GATE) {
        gatePost.setMatrixAt(nGate * 2, placeOnTrack(xL - 1.02, 0.56, z, scrollDist));
        gatePost.setMatrixAt(nGate * 2 + 1, placeOnTrack(xL + 1.02, 0.56, z, scrollDist));
        gateBar.setMatrixAt(nGate * 2, placeOnTrack(xL, 0.42, z, scrollDist));
        gateBar.setMatrixAt(nGate * 2 + 1, placeOnTrack(xL, 0.88, z, scrollDist));
        nGate += 1;
      } else if (kind === ENTITY_KIND.BEAM && nBeam < CAP_BEAM) {
        beamPost.setMatrixAt(nBeam * 2, placeOnTrack(xL - 1.15, 1.38, z, scrollDist));
        beamPost.setMatrixAt(nBeam * 2 + 1, placeOnTrack(xL + 1.15, 1.38, z, scrollDist));
        beamBar.setMatrixAt(nBeam, placeOnTrack(xL, 2.12, z, scrollDist));
        beamCore.setMatrixAt(nBeam, placeOnTrack(xL, 1.80, z, scrollDist));
        nBeam += 1;
      } else if (kind === ENTITY_KIND.DRONE && nDrone < CAP_DRONE) {
        const hoverBob = Math.sin(time * 6.0 + pool.phase[i]) * 0.12;
        const dy = pool.yLocal[i] + hoverBob;
        droneBody.setMatrixAt(nDrone, placeOnTrack(xL, dy, z, scrollDist, 0, time * 1.4, 0, 1.18, 0.52, 0.92));
        droneEye.setMatrixAt(nDrone, placeOnTrack(xL, dy, z + 0.45, scrollDist));
        droneRotor.setMatrixAt(nDrone * 2, placeOnTrack(xL - 0.78, dy + 0.12, z, scrollDist, 0, time * 18, 0));
        droneRotor.setMatrixAt(nDrone * 2 + 1, placeOnTrack(xL + 0.78, dy + 0.12, z, scrollDist, 0, -time * 18, 0));
        const corridorMid = (LANES[pool.lane[i]] + LANES[pool.auxLaneB[i]]) * 0.5;
        droneWarnLine.setMatrixAt(nDrone, placeOnTrack(corridorMid, 0.04, z, scrollDist));
        nDrone += 1;
      } else if (kind === ENTITY_KIND.RAMP && nRamp < CAP_RAMP) {
        rampMesh.setMatrixAt(nRamp, placeOnTrack(xL, 0.02, z, scrollDist));
        rampTrim.setMatrixAt(nRamp, placeOnTrack(xL, 0.98, z - 2.1, scrollDist));
        nRamp += 1;
      } else if (kind === ENTITY_KIND.GAP_HAZARD && nGap < CAP_GAP) {
        gapPit.setMatrixAt(nGap, placeOnTrack(xL, 0.02, z, scrollDist));
        gapRim.setMatrixAt(nGap * 2, placeOnTrack(xL, 0.08, z + 9.0, scrollDist));
        gapRim.setMatrixAt(nGap * 2 + 1, placeOnTrack(xL, 0.08, z - 9.0, scrollDist));
        nGap += 1;
      } else if (kind === ENTITY_KIND.CRYSTAL && nCrystal < CAP_CRYSTAL) {
        const bob = Math.sin(time * 4.5 + pool.phase[i]) * 0.14;
        crystalMesh.setMatrixAt(nCrystal, placeOnTrack(xL, pool.yLocal[i] + bob, z, scrollDist, 0.25, time * 3.1 + pool.phase[i], 0.2, 0.92, 1.38, 0.92));
        nCrystal += 1;
      } else if (kind === ENTITY_KIND.SHIELD_ORB && nShield < CAP_SHIELD) {
        const bob = Math.sin(time * 3.8 + i) * 0.16;
        shieldCore.setMatrixAt(nShield, placeOnTrack(xL, pool.yLocal[i] + bob, z, scrollDist, time * 1.8, time * 2.4, 0));
        shieldRing.setMatrixAt(nShield, placeOnTrack(xL, pool.yLocal[i] + bob, z, scrollDist, Math.PI * 0.35 + time * 2.6, time * 1.9, 0));
        nShield += 1;
      } else if (kind === ENTITY_KIND.MAGNET_CHIP && nMagnet < CAP_MAGNET) {
        const bob = Math.sin(time * 4.0 + i) * 0.16;
        magnetRingA.setMatrixAt(nMagnet, placeOnTrack(xL, pool.yLocal[i] + bob, z, scrollDist, time * 2.2, time * 2.8, 0));
        magnetRingB.setMatrixAt(nMagnet, placeOnTrack(xL, pool.yLocal[i] + bob, z, scrollDist, -time * 2.4, time * 2.0, Math.PI * 0.5));
        nMagnet += 1;
      }
    }

    const commit = (inst, count) => {
      inst.count = count;
      inst.instanceMatrix.needsUpdate = true;
    };
    commit(pillarFrame, nPillar * 3);
    commit(pillarCore, nPillar);
    commit(pillarRing, nPillar);
    commit(gatePost, nGate * 2);
    commit(gateBar, nGate * 2);
    commit(beamPost, nBeam * 2);
    commit(beamBar, nBeam);
    commit(beamCore, nBeam);
    commit(droneBody, nDrone);
    commit(droneEye, nDrone);
    commit(droneRotor, nDrone * 2);
    commit(droneWarnLine, nDrone);
    commit(rampMesh, nRamp);
    commit(rampTrim, nRamp);
    commit(gapPit, nGap);
    commit(gapRim, nGap * 2);
    commit(crystalMesh, nCrystal);
    commit(shieldCore, nShield);
    commit(shieldRing, nShield);
    commit(magnetRingA, nMagnet);
    commit(magnetRingB, nMagnet);
  }

  function dispose() {
    for (const item of disposables) item.dispose();
  }

  return {
    syncFromPool,
    warmupTargets: [
      pillarFrame, pillarCore, gatePost, gateBar, beamPost, beamBar, beamCore,
      droneBody, droneEye, rampMesh, rampTrim, gapPit, crystalMesh, shieldCore, magnetRingA,
    ],
    dispose,
  };
}
