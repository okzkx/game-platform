/**
 * 《星际棱镜弹球 V2》L2 机械光翼磁浮挡板与 9 球防尖刺彗尾池：
 * - 固定中心骨架（scale 恒为 1，严禁 scale.x 拉伸）+ 两侧独立机械平滑滑出光翼（easeOutBack）
 * - 居中悬浮能量核、蓝青磁吸力场弧、顶面双联激光微型炮塔与 0.35m 黄金猛击冲击弧
 * - 9 枚真线性 HDR 弹球（核心 + 能量外晕）与 9 条首点铺平防尖刺横向羽化彗尾条带（C06）
 */

import * as THREE from 'three';
import {
  BALL_RADIUS,
  BALL_Y,
  MAX_BALLS,
  PADDLE_BASE_WIDTH,
  PADDLE_WING_WIDTH,
  PADDLE_DEPTH,
  PADDLE_HEIGHT,
  PADDLE_Y,
  PADDLE_Z,
  LINEAR_COLORS,
} from './constants.js';
import { configureAlphaSafeBlending } from './renderer.js';

const TRAIL_SEGMENTS = 22;

const TRAIL_VERT = /* glsl */ `
attribute float aAlong;   // 0 球头 -> 1 尾端
attribute float aAcross;  // 0 边缘 -> 1 中轴
varying float vAlong;
varying float vAcross;
void main() {
  vAlong = aAlong;
  vAcross = aAcross;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const TRAIL_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uColorHead;
uniform vec3 uColorTail;
uniform float uOpacity;
varying float vAlong;
varying float vAcross;

void main() {
  // C06：横向平滑羽化 + 球头近端平滑过渡 + 尾端指数衰减
  float lat = smoothstep(0.0, 0.55, vAcross);
  float headJoin = smoothstep(0.0, 0.09, vAlong);
  float tailFade = pow(max(1.0 - vAlong, 0.0), 1.85);
  float alpha = lat * headJoin * tailFade * uOpacity;
  if (alpha < 0.005) discard;
  vec3 col = mix(uColorHead, uColorTail, smoothstep(0.05, 0.85, vAlong));
  gl_FragColor = vec4(col * 1.12, alpha);
}
`;

/** 构造弧面切角挡板骨架几何体（沿 X 方向居中） */
function createChassisGeo(width, height, depth) {
  const hw = width * 0.5;
  const hd = depth * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-hw + 0.22, -hd);
  shape.lineTo(hw - 0.22, -hd);
  shape.lineTo(hw, -hd + 0.14);
  shape.lineTo(hw - 0.06, hd - 0.10);
  shape.lineTo(hw - 0.24, hd);
  shape.lineTo(-hw + 0.24, hd);
  shape.lineTo(-hw + 0.06, hd - 0.10);
  shape.lineTo(-hw, -hd + 0.14);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height * 0.72,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: 0.06,
    bevelThickness: 0.06,
  });
  geo.rotateX(-Math.PI / 2);
  geo.center();
  return geo;
}

/** 构造独立机械滑出光翼几何体（带前缘斜切导光面） */
function createWingGeo(width, height, depth, sign) {
  const shape = new THREE.Shape();
  const hd = depth * 0.44;
  if (sign > 0) {
    shape.moveTo(0, -hd);
    shape.lineTo(width - 0.18, -hd + 0.04);
    shape.lineTo(width, -hd + 0.18);
    shape.lineTo(width - 0.08, hd);
    shape.lineTo(0, hd);
  } else {
    shape.moveTo(0, -hd);
    shape.lineTo(0, hd);
    shape.lineTo(-width + 0.08, hd);
    shape.lineTo(-width, -hd + 0.18);
    shape.lineTo(-width + 0.18, -hd + 0.04);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height * 0.54,
    bevelEnabled: true,
    bevelSegments: 1,
    steps: 1,
    bevelSize: 0.045,
    bevelThickness: 0.045,
  });
  geo.rotateX(-Math.PI / 2);
  // 保持内侧贴合 X=0 接缝，仅在 Y 方向居中
  geo.computeBoundingBox();
  const cy = (geo.boundingBox.min.y + geo.boundingBox.max.y) * 0.5;
  geo.translate(0, -cy, 0);
  return geo;
}

/** 弹性回弹缓动（用于光翼机械展开动画，区间 [0,1]） */
function easeOutBackClamped(t) {
  const x = Math.max(0, Math.min(1, t));
  const c1 = 1.45;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

/** 创建单条预分配可更新彗尾条带 Mesh（左缘/中轴/右缘三纵线双向羽化） */
function createTrailRibbon(track) {
  const vertCount3 = TRAIL_SEGMENTS * 3;
  const pos3 = new Float32Array(vertCount3 * 3);
  const along3 = new Float32Array(vertCount3);
  const across3 = new Float32Array(vertCount3);
  const idx3 = [];
  for (let i = 0; i < TRAIL_SEGMENTS; i += 1) {
    const t = i / (TRAIL_SEGMENTS - 1);
    const base = i * 3;
    along3[base] = t;
    along3[base + 1] = t;
    along3[base + 2] = t;
    across3[base] = 0.0;
    across3[base + 1] = 1.0;
    across3[base + 2] = 0.0;
    if (i < TRAIL_SEGMENTS - 1) {
      const n = base + 3;
      idx3.push(base, base + 1, n, base + 1, n + 1, n);
      idx3.push(base + 1, base + 2, n + 1, base + 2, n + 2, n + 1);
    }
  }

  const geo = track(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.BufferAttribute(pos3, 3));
  geo.setAttribute('aAlong', new THREE.BufferAttribute(along3, 1));
  geo.setAttribute('aAcross', new THREE.BufferAttribute(across3, 1));
  geo.setIndex(idx3);

  const mat = track(configureAlphaSafeBlending(new THREE.ShaderMaterial({
    vertexShader: TRAIL_VERT,
    fragmentShader: TRAIL_FRAG,
    side: THREE.DoubleSide,
    uniforms: {
      uColorHead: { value: new THREE.Vector3(0.55, 0.94, 1.0) },
      uColorTail: { value: new THREE.Vector3(0.08, 0.42, 0.85) },
      uOpacity: { value: 0.72 },
    },
  }), 'additive'));

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  mesh.visible = false;

  const xs = new Float32Array(TRAIL_SEGMENTS);
  const zs = new Float32Array(TRAIL_SEGMENTS);

  return {
    mesh,
    geo,
    mat,
    pos3,
    xs,
    zs,
    initialized: false,
    ownerBallId: -1,
    sampleAccum: 0,
  };
}

export function createPaddleAndBalls(scene) {
  const root = new THREE.Group();
  scene.add(root);

  const disposables = [];
  const track = (item) => {
    disposables.push(item);
    return item;
  };

  // --- 1. 机械光翼磁浮能量挡板（中心骨架 scale 恒为 1）---
  const paddleGroup = new THREE.Group();
  paddleGroup.position.set(0, PADDLE_Y, PADDLE_Z);
  root.add(paddleGroup);

  const chassisGeo = track(createChassisGeo(PADDLE_BASE_WIDTH, PADDLE_HEIGHT, PADDLE_DEPTH));
  const chassisMat = track(new THREE.MeshStandardMaterial({
    color: '#2a3146',
    metalness: 0.78,
    roughness: 0.42,
  }));
  const chassisMesh = new THREE.Mesh(chassisGeo, chassisMat);
  paddleGroup.add(chassisMesh);

  // 前缘青色能量嵌条 + 两侧拼缝遮光锁扣
  const frontBarGeo = track(new THREE.BoxGeometry(PADDLE_BASE_WIDTH - 0.56, 0.12, 0.10));
  const coreGlowMat = track(new THREE.MeshStandardMaterial({
    color: '#e0f7ff',
    emissive: '#38bdf8',
    emissiveIntensity: 1.22,
    roughness: 0.16,
    metalness: 0.1,
  }));
  const frontBar = new THREE.Mesh(frontBarGeo, coreGlowMat);
  frontBar.position.set(0, 0.04, -PADDLE_DEPTH * 0.48);
  paddleGroup.add(frontBar);

  // 居中悬浮流光核心
  const paddleCoreGeo = track(new THREE.OctahedronGeometry(0.24, 0));
  paddleCoreGeo.scale(1.6, 0.72, 0.88);
  const paddleCore = new THREE.Mesh(paddleCoreGeo, coreGlowMat);
  paddleCore.position.set(0, 0.24, 0);
  paddleGroup.add(paddleCore);

  // 两侧机械接缝发光锁扣（防止展翼接缝漏光）
  const collarGeo = track(new THREE.BoxGeometry(0.14, PADDLE_HEIGHT * 0.88, PADDLE_DEPTH * 0.92));
  const collarMat = track(new THREE.MeshStandardMaterial({
    color: '#475569',
    emissive: '#22d3ee',
    emissiveIntensity: 0.65,
    metalness: 0.85,
    roughness: 0.26,
  }));
  const leftCollar = new THREE.Mesh(collarGeo, collarMat);
  leftCollar.position.set(-(PADDLE_BASE_WIDTH * 0.5 - 0.06), 0, 0);
  paddleGroup.add(leftCollar);
  const rightCollar = new THREE.Mesh(collarGeo, collarMat);
  rightCollar.position.set(PADDLE_BASE_WIDTH * 0.5 - 0.06, 0, 0);
  paddleGroup.add(rightCollar);

  // 左右独立机械滑出光翼（每侧宽 0.80m，严禁拉伸中心骨架）
  const wingMat = track(new THREE.MeshPhysicalMaterial({
    color: '#38bdf8',
    emissive: '#0ea5e9',
    emissiveIntensity: 0.96,
    roughness: 0.16,
    metalness: 0.28,
    clearcoat: 1.0,
    iridescence: 0.55,
  }));
  const leftWingGeo = track(createWingGeo(PADDLE_WING_WIDTH, PADDLE_HEIGHT, PADDLE_DEPTH, -1));
  const rightWingGeo = track(createWingGeo(PADDLE_WING_WIDTH, PADDLE_HEIGHT, PADDLE_DEPTH, 1));
  const leftWing = new THREE.Mesh(leftWingGeo, wingMat);
  const rightWing = new THREE.Mesh(rightWingGeo, wingMat);
  leftWing.visible = false;
  rightWing.visible = false;
  paddleGroup.add(leftWing);
  paddleGroup.add(rightWing);

  // 蓝青磁吸力场弧（Magnet 生效时悬于前缘）
  const magArcGeo = track(new THREE.TorusGeometry(1.45, 0.055, 8, 28, Math.PI * 0.72));
  magArcGeo.rotateX(Math.PI / 2);
  magArcGeo.rotateZ(Math.PI * 0.14);
  const magArcMat = track(configureAlphaSafeBlending(new THREE.MeshBasicMaterial({
    color: '#38bdf8',
    opacity: 0.36,
  }), 'additive'));
  const magnetArc = new THREE.Mesh(magArcGeo, magArcMat);
  magnetArc.position.set(0, 0.08, -0.35);
  magnetArc.scale.set(1.0, 1.0, 0.34);
  magnetArc.visible = false;
  paddleGroup.add(magnetArc);

  // 双联激光微型炮塔（直径 0.18m，Laser 生效时从两翼平滑升起）
  const turretBarrelGeo = track(new THREE.CylinderGeometry(0.09, 0.11, 0.46, 12));
  turretBarrelGeo.rotateX(Math.PI / 2);
  const turretTipGeo = track(new THREE.SphereGeometry(0.085, 10, 8));
  const turretMetalMat = track(new THREE.MeshStandardMaterial({
    color: '#64748b',
    metalness: 0.88,
    roughness: 0.24,
  }));
  const turretGlowMat = track(new THREE.MeshStandardMaterial({
    color: '#ff9090',
    emissive: '#ff4d4f',
    emissiveIntensity: 1.22,
    roughness: 0.2,
  }));

  const makeTurret = () => {
    const g = new THREE.Group();
    const barrel = new THREE.Mesh(turretBarrelGeo, turretMetalMat);
    const tip = new THREE.Mesh(turretTipGeo, turretGlowMat);
    tip.position.z = -0.24;
    g.add(barrel, tip);
    g.visible = false;
    paddleGroup.add(g);
    return g;
  };
  const leftTurret = makeTurret();
  const rightTurret = makeTurret();

  // 黄金猛击前缘冲击金弧（瞬态显现）
  const pulseArcGeo = track(new THREE.RingGeometry(0.95, 1.18, 28, 1, Math.PI * 0.15, Math.PI * 0.70));
  pulseArcGeo.rotateX(-Math.PI / 2);
  const pulseArcMat = track(configureAlphaSafeBlending(new THREE.MeshBasicMaterial({
    color: '#ffd166',
    opacity: 0.0,
    side: THREE.DoubleSide,
  }), 'additive'));
  const pulseArcMesh = new THREE.Mesh(pulseArcGeo, pulseArcMat);
  pulseArcMesh.position.set(0, 0.14, -0.45);
  pulseArcMesh.scale.set(1.35, 1, 0.48);
  pulseArcMesh.visible = false;
  paddleGroup.add(pulseArcMesh);

  // --- 2. 9 枚真线性 HDR 弹球（核心 + 能量外壳 2 个 InstancedMesh，总仅 2 DC）---
  const ballCoreGeo = track(new THREE.SphereGeometry(BALL_RADIUS * 0.72, 18, 14));
  const ballCoreMat = track(new THREE.MeshBasicMaterial({ color: '#ffffff' }));
  const ballCoreInst = track(new THREE.InstancedMesh(ballCoreGeo, ballCoreMat, MAX_BALLS));
  ballCoreInst.frustumCulled = false;
  ballCoreInst.renderOrder = 3;
  ballCoreInst.count = 0;
  root.add(ballCoreInst);

  const ballHaloGeo = track(new THREE.SphereGeometry(BALL_RADIUS * 1.16, 18, 14));
  const ballHaloMat = track(configureAlphaSafeBlending(new THREE.MeshBasicMaterial({
    color: '#ffffff',
    opacity: 0.48,
  }), 'additive'));
  const ballHaloInst = track(new THREE.InstancedMesh(ballHaloGeo, ballHaloMat, MAX_BALLS));
  ballHaloInst.frustumCulled = false;
  ballHaloInst.renderOrder = 4;
  ballHaloInst.count = 0;
  root.add(ballHaloInst);

  // --- 3. 9 条 C06 首点铺平防尖刺彗尾条带 ---
  const trails = [];
  for (let i = 0; i < MAX_BALLS; i += 1) {
    const t = createTrailRibbon(track);
    root.add(t.mesh);
    trails.push(t);
  }

  function fillTrailAllSlots(tr, x, z) {
    for (let k = 0; k < TRAIL_SEGMENTS; k += 1) {
      tr.xs[k] = x;
      tr.zs[k] = z;
    }
    tr.initialized = true;
    tr.sampleAccum = 0;
  }

  function clearTrails() {
    for (let i = 0; i < MAX_BALLS; i += 1) {
      const tr = trails[i];
      tr.initialized = false;
      tr.ownerBallId = -1;
      tr.mesh.visible = false;
    }
  }

  const dummy = new THREE.Object3D();
  const colNormalCore = new THREE.Color().setRGB(0.68, 0.94, 1.0);
  const colNormalHalo = new THREE.Color().setRGB(LINEAR_COLORS.cyan[0], LINEAR_COLORS.cyan[1], LINEAR_COLORS.cyan[2]);
  const colFireCore = new THREE.Color().setRGB(1.0, 0.86, 0.42);
  const colFireHalo = new THREE.Color().setRGB(LINEAR_COLORS.fireOrange[0], LINEAR_COLORS.fireOrange[1], LINEAR_COLORS.fireOrange[2]);
  const colPierceCore = new THREE.Color().setRGB(0.88, 0.62, 1.0);
  const colPierceHalo = new THREE.Color().setRGB(LINEAR_COLORS.violet[0], LINEAR_COLORS.violet[1], LINEAR_COLORS.violet[2]);

  function sync(world, dt, timeSec) {
    const pad = world.paddle;
    paddleGroup.position.set(pad.x, PADDLE_Y, PADDLE_Z - pad.pulseOffset);
    // 中心骨架 scale 恒为 1（严禁粗暴 scale.x 拉扁）
    chassisMesh.scale.set(1, 1, 1);

    // 居中流光核悬浮自转 + 猛击就绪亮度提示
    paddleCore.rotation.y = timeSec * 2.4;
    paddleCore.position.y = 0.24 + Math.sin(timeSec * 3.6) * 0.03;
    const pulseReady = pad.pulseCooldown <= 0.001;
    coreGlowMat.emissiveIntensity = pulseReady
      ? (1.16 + 0.14 * Math.sin(timeSec * 5.0))
      : 0.72;

    // 两侧机械光翼独立平移滑出（0.22s easeOutBack，收拢隐藏防拼缝漏光）
    const ext = pad.wingExtend;
    if (ext > 0.01) {
      const eased = easeOutBackClamped(ext);
      const slideX = PADDLE_BASE_WIDTH * 0.5 - PADDLE_WING_WIDTH * (1.0 - eased);
      leftWing.visible = true;
      rightWing.visible = true;
      leftWing.position.set(-slideX, 0, 0);
      rightWing.position.set(slideX, 0, 0);
    } else {
      leftWing.visible = false;
      rightWing.visible = false;
    }

    // 蓝青磁吸力场弧
    const hasMag = world.buffs.magnet > 0;
    magnetArc.visible = hasMag;
    if (hasMag) {
      const wFactor = pad.halfWidth / (PADDLE_BASE_WIDTH * 0.5);
      magnetArc.scale.set(wFactor, 1.0, 0.34);
      magArcMat.opacity = 0.28 + 0.10 * Math.sin(timeSec * 8.0);
    }

    // 双联激光微型炮塔平滑升起
    const laserRise = world.paddle.turretRise;
    if (laserRise > 0.02) {
      const tx = pad.halfWidth - 0.32;
      const ty = 0.06 + laserRise * 0.26;
      leftTurret.visible = true;
      rightTurret.visible = true;
      leftTurret.position.set(-tx, ty, -0.14);
      rightTurret.position.set(tx, ty, -0.14);
    } else {
      leftTurret.visible = false;
      rightTurret.visible = false;
    }

    // 黄金猛击冲击金弧
    if (pad.pulseVisual > 0.01) {
      pulseArcMesh.visible = true;
      const sc = 1.05 + (1.0 - pad.pulseVisual) * 0.45;
      pulseArcMesh.scale.set(sc * (pad.halfWidth / 1.6), 1.0, 0.48 * sc);
      pulseArcMat.opacity = pad.pulseVisual * 0.68;
    } else {
      pulseArcMesh.visible = false;
    }

    // 9 枚弹球与防尖刺彗尾同步
    let ballCount = 0;
    const balls = world.balls;
    for (let i = 0; i < MAX_BALLS; i += 1) {
      const b = balls[i];
      const tr = trails[i];
      if (!b || !b.active) {
        tr.initialized = false;
        tr.ownerBallId = -1;
        tr.mesh.visible = false;
        continue;
      }

      const isFire = b.firePierceTimer > 0;
      const isPierce = !isFire && b.plasmaPierce;
      const ballScale = isFire ? 1.15 : 1.0;

      dummy.position.set(b.x, BALL_Y, b.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(ballScale);
      dummy.updateMatrix();
      ballCoreInst.setMatrixAt(ballCount, dummy.matrix);
      ballHaloInst.setMatrixAt(ballCount, dummy.matrix);

      ballCoreInst.setColorAt(ballCount, isFire ? colFireCore : (isPierce ? colPierceCore : colNormalCore));
      ballHaloInst.setColorAt(ballCount, isFire ? colFireHalo : (isPierce ? colPierceHalo : colNormalHalo));
      ballCount += 1;

      // 停泊待发射态重置彗尾防拉丝，飞行态首点铺平全部槽位（C06）
      if (b.attached) {
        fillTrailAllSlots(tr, b.x, b.z);
        tr.ownerBallId = b.id;
        tr.mesh.visible = false;
        continue;
      }

      const jumpDist = tr.initialized ? Math.hypot(b.x - tr.xs[0], b.z - tr.zs[0]) : 999;
      if (!tr.initialized || tr.ownerBallId !== b.id || jumpDist > 2.4) {
        fillTrailAllSlots(tr, b.x, b.z);
        tr.ownerBallId = b.id;
      } else if (dt > 0) {
        tr.sampleAccum += dt;
        const stepInterval = 1 / 120;
        const shifts = Math.min(4, Math.floor(tr.sampleAccum / stepInterval));
        if (shifts > 0) {
          tr.sampleAccum -= shifts * stepInterval;
          for (let s = 0; s < shifts; s += 1) {
            for (let k = TRAIL_SEGMENTS - 1; k >= 1; k -= 1) {
              tr.xs[k] = tr.xs[k - 1];
              tr.zs[k] = tr.zs[k - 1];
            }
          }
        }
        tr.xs[0] = b.x;
        tr.zs[0] = b.z;
      }

      // 构建条带顶点（3 纵线：左缘 / 中轴 / 右缘，宽度沿尾部收细）
      const halfBaseW = BALL_RADIUS * (isFire ? 1.18 : 0.88);
      const posArr = tr.pos3;
      let prevPx = 1;
      let prevPz = 0;
      for (let k = 0; k < TRAIL_SEGMENTS; k += 1) {
        const cx = tr.xs[k];
        const cz = tr.zs[k];
        let tx = 0;
        let tz = -1;
        if (k < TRAIL_SEGMENTS - 1) {
          tx = tr.xs[k] - tr.xs[k + 1];
          tz = tr.zs[k] - tr.zs[k + 1];
        } else {
          tx = tr.xs[k - 1] - tr.xs[k];
          tz = tr.zs[k - 1] - tr.zs[k];
        }
        const len = Math.hypot(tx, tz);
        let px = prevPx;
        let pz = prevPz;
        if (len > 1e-4) {
          px = -tz / len;
          pz = tx / len;
          prevPx = px;
          prevPz = pz;
        }
        const w = halfBaseW * (1.0 - (k / (TRAIL_SEGMENTS - 1)) * 0.82);
        const o = k * 9;
        posArr[o] = cx - px * w;     posArr[o + 1] = BALL_Y; posArr[o + 2] = cz - pz * w;
        posArr[o + 3] = cx;          posArr[o + 4] = BALL_Y; posArr[o + 5] = cz;
        posArr[o + 6] = cx + px * w; posArr[o + 7] = BALL_Y; posArr[o + 8] = cz + pz * w;
      }
      tr.geo.attributes.position.needsUpdate = true;

      if (isFire) {
        tr.mat.uniforms.uColorHead.value.set(1.0, 0.78, 0.25);
        tr.mat.uniforms.uColorTail.value.set(0.95, 0.22, 0.06);
        tr.mat.uniforms.uOpacity.value = 0.84;
      } else if (isPierce) {
        tr.mat.uniforms.uColorHead.value.set(0.82, 0.45, 1.0);
        tr.mat.uniforms.uColorTail.value.set(0.45, 0.16, 0.88);
        tr.mat.uniforms.uOpacity.value = 0.78;
      } else {
        tr.mat.uniforms.uColorHead.value.set(0.42, 0.90, 1.0);
        tr.mat.uniforms.uColorTail.value.set(0.08, 0.36, 0.88);
        tr.mat.uniforms.uOpacity.value = 0.68;
      }
      tr.mesh.visible = true;
    }

    ballCoreInst.count = ballCount;
    ballHaloInst.count = ballCount;
    if (ballCount > 0) {
      ballCoreInst.instanceMatrix.needsUpdate = true;
      ballHaloInst.instanceMatrix.needsUpdate = true;
      if (ballCoreInst.instanceColor) ballCoreInst.instanceColor.needsUpdate = true;
      if (ballHaloInst.instanceColor) ballHaloInst.instanceColor.needsUpdate = true;
    }
  }

  function getWarmupHook() {
    const prevCore = ballCoreInst.count;
    const prevHalo = ballHaloInst.count;
    const prevLw = leftWing.visible;
    const prevRw = rightWing.visible;
    const prevMag = magnetArc.visible;
    const prevLt = leftTurret.visible;
    const prevPulse = pulseArcMesh.visible;
    const prevTr0 = trails[0].mesh.visible;

    dummy.position.set(0, -4, 0);
    dummy.scale.setScalar(0.01);
    dummy.updateMatrix();
    if (ballCoreInst.count === 0) {
      ballCoreInst.setMatrixAt(0, dummy.matrix);
      ballCoreInst.setColorAt(0, colNormalCore);
      ballCoreInst.instanceMatrix.needsUpdate = true;
      if (ballCoreInst.instanceColor) ballCoreInst.instanceColor.needsUpdate = true;
      ballCoreInst.count = 1;
    }
    if (ballHaloInst.count === 0) {
      ballHaloInst.setMatrixAt(0, dummy.matrix);
      ballHaloInst.setColorAt(0, colNormalHalo);
      ballHaloInst.instanceMatrix.needsUpdate = true;
      if (ballHaloInst.instanceColor) ballHaloInst.instanceColor.needsUpdate = true;
      ballHaloInst.count = 1;
    }
    leftWing.visible = true;
    rightWing.visible = true;
    magnetArc.visible = true;
    leftTurret.visible = true;
    pulseArcMesh.visible = true;
    trails[0].mesh.visible = true;

    return () => {
      ballCoreInst.count = prevCore;
      ballHaloInst.count = prevHalo;
      leftWing.visible = prevLw;
      rightWing.visible = prevRw;
      magnetArc.visible = prevMag;
      leftTurret.visible = prevLt;
      pulseArcMesh.visible = prevPulse;
      trails[0].mesh.visible = prevTr0;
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
    sync,
    clearTrails,
    getWarmupHook,
    dispose,
  };
}
