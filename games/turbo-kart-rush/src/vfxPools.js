/**
 * L2 零 GC 定长特效对象池：三段方向拉丝漂移火花、240Hz 安全衰减胎痕、排气喷焰、沙尘爆闪、尾流与冲线彩带
 * 职责边界：全部加色光效强制经 configureAdditiveAlphaSafe 保护 Alpha 通道；热循环零 new 分配。
 */
import * as THREE from 'three';
import { clamp, configureAdditiveAlphaSafe } from './mathSpline.js';

const MAX_SPARKS = 440;
const MAX_SMOKE = 140;
const MAX_SKID_SEGMENTS = 16 * 80; // 8 辆车 × 2 后轮 × 80 连续无缝条带段（单 DrawCall 零断块）
const MAX_CONFETTI = 360;

// 加色粒子 RGB 乘系数以触发金字塔 Bloom 辉光
const TIER_COLORS = [
  new THREE.Color(0x6ec4ff).multiplyScalar(1.5),
  new THREE.Color(0x4fc3ff).multiplyScalar(1.8), // 1 级亮蓝火花
  new THREE.Color(0xff9a2e).multiplyScalar(1.9), // 2 级炽橙火花
  new THREE.Color(0xc45bff).multiplyScalar(2.1), // 3 级电紫火花
];
const ROCKET_GOLD = new THREE.Color(0xffcc44).multiplyScalar(2.5);
const CONFETTI_PALETTE = [
  new THREE.Color(0xff4252),
  new THREE.Color(0xffc938),
  new THREE.Color(0x2de2e6),
  new THREE.Color(0x52e078),
  new THREE.Color(0xc56bff),
  new THREE.Color(0xff6ec7),
];

/** 创建定长粒子与胎痕对象池 */
export function createVfxPools(textures) {
  const group = new THREE.Group();
  group.name = 'vfx_pools';

  // 1. 方向拉丝漂移火花 & 喷焰粒子池（世界长度严控 <= 2× 轮径，近镜自动淡出防糊屏）
  const sparkGeo = new THREE.PlaneGeometry(0.92, 0.16);
  const sparkMat = configureAdditiveAlphaSafe(
    new THREE.MeshBasicMaterial({
      map: textures.sparkStreak,
      color: 0xffffff,
      side: THREE.DoubleSide,
      opacity: 0.96,
    }),
  );
  const sparkMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, MAX_SPARKS);
  sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  sparkMesh.frustumCulled = false;
  group.add(sparkMesh);

  const spPos = new Float32Array(MAX_SPARKS * 3);
  const spVel = new Float32Array(MAX_SPARKS * 3);
  const spLife = new Float32Array(MAX_SPARKS);
  const spMaxLife = new Float32Array(MAX_SPARKS);
  const spScale = new Float32Array(MAX_SPARKS);
  let spCursor = 0;

  // 2. 柔边沙尘 / 烟雾池（普通混合，避免发白糊屏）
  const smokeGeo = new THREE.PlaneGeometry(1.0, 1.0);
  const smokeMat = new THREE.MeshBasicMaterial({
    map: textures.softSmoke,
    color: 0xe8cf9a,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const smokeMesh = new THREE.InstancedMesh(smokeGeo, smokeMat, MAX_SMOKE);
  smokeMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  smokeMesh.frustumCulled = false;
  group.add(smokeMesh);

  const smPos = new Float32Array(MAX_SMOKE * 3);
  const smVel = new Float32Array(MAX_SMOKE * 3);
  const smLife = new Float32Array(MAX_SMOKE);
  const smMaxLife = new Float32Array(MAX_SMOKE);
  let smCursor = 0;

  // 3. 连续无缝弯道胎痕条带网格（每车双后轮逐帧追加顶点无缝拼接，宽 0.22m、色 #2a2d33、尾部 1.5s 指数淡出）
  const skidPositions = new Float32Array(MAX_SKID_SEGMENTS * 6 * 3);
  const skidAlphas = new Float32Array(MAX_SKID_SEGMENTS * 6);
  const skidGeo = new THREE.BufferGeometry();
  const skidPosAttr = new THREE.BufferAttribute(skidPositions, 3);
  skidPosAttr.setUsage(THREE.DynamicDrawUsage);
  const skidAlphaAttr = new THREE.BufferAttribute(skidAlphas, 1);
  skidAlphaAttr.setUsage(THREE.DynamicDrawUsage);
  skidGeo.setAttribute('position', skidPosAttr);
  skidGeo.setAttribute('aAlpha', skidAlphaAttr);

  const skidMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(0x2a2d33) },
    },
    vertexShader: /* glsl */ `
      attribute float aAlpha;
      varying float vAlpha;
      void main() {
        vAlpha = aAlpha;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vAlpha;
      void main() {
        if (vAlpha <= 0.01) discard;
        gl_FragColor = vec4(uColor, vAlpha * 0.42);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const skidMesh = new THREE.Mesh(skidGeo, skidMat);
  skidMesh.frustumCulled = false;
  group.add(skidMesh);

  const skidStrength = new Float32Array(MAX_SKID_SEGMENTS);
  let skidCursor = 0;
  // 每辆车左右两只后轮的上一次接地点（确保无缝首尾相连，仅离地/停漂时断开）
  const wheelTrailPrev = Array.from({ length: 16 }, () => ({
    valid: false,
    leftPt: new THREE.Vector3(),
    rightPt: new THREE.Vector3(),
    center: new THREE.Vector3(),
  }));

  // 4. 冲线漫天彩带池（普通混合，6 色高饱和纸片翻转飘落）
  const confGeo = new THREE.PlaneGeometry(0.34, 0.66);
  const confMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    side: THREE.DoubleSide,
  });
  const confMesh = new THREE.InstancedMesh(confGeo, confMat, MAX_CONFETTI);
  confMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  confMesh.frustumCulled = false;
  group.add(confMesh);

  const cfPos = new Float32Array(MAX_CONFETTI * 3);
  const cfVel = new Float32Array(MAX_CONFETTI * 3);
  const cfRot = new Float32Array(MAX_CONFETTI * 3);
  const cfLife = new Float32Array(MAX_CONFETTI);
  let cfCursor = 0;

  // 5. 玩家尾流白气流线（3 条柔和条带）
  const slipGroup = new THREE.Group();
  const slipMat = configureAdditiveAlphaSafe(
    new THREE.MeshBasicMaterial({
      map: textures.sparkStreak,
      color: 0xc8f6ff,
      opacity: 0.0,
      side: THREE.DoubleSide,
    }),
  );
  const slipGeo = new THREE.PlaneGeometry(0.18, 2.8);
  slipGeo.rotateX(Math.PI / 2);
  const slipStrips = [];
  for (let i = 0; i < 3; i++) {
    const m = new THREE.Mesh(slipGeo, slipMat);
    m.position.set((i - 1) * 0.95, 0.62 + (i === 1 ? 0.26 : 0), -0.35);
    slipGroup.add(m);
    slipStrips.push(m);
  }
  slipGroup.visible = false;
  group.add(slipGroup);

  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();
  const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
  const tmpDir = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const tmpAxisX = new THREE.Vector3(1, 0, 0);

  // 初始化全部槽位隐藏且赋予默认颜色缓冲
  for (let i = 0; i < MAX_SPARKS; i++) {
    sparkMesh.setMatrixAt(i, zeroMat);
    sparkMesh.setColorAt(i, TIER_COLORS[1]);
  }
  for (let i = 0; i < MAX_SMOKE; i++) {
    smokeMesh.setMatrixAt(i, zeroMat);
    smokeMesh.setColorAt(i, tmpColor.setHex(0xe8cf9a));
  }
  for (let i = 0; i < MAX_CONFETTI; i++) {
    confMesh.setMatrixAt(i, zeroMat);
    confMesh.setColorAt(i, CONFETTI_PALETTE[i % CONFETTI_PALETTE.length]);
  }
  sparkMesh.instanceMatrix.needsUpdate = true;
  sparkMesh.instanceColor.needsUpdate = true;
  smokeMesh.instanceMatrix.needsUpdate = true;
  smokeMesh.instanceColor.needsUpdate = true;
  confMesh.instanceMatrix.needsUpdate = true;
  confMesh.instanceColor.needsUpdate = true;

  /** 发射单颗方向拉丝漂移火花或排气尾焰 */
  function emitSpark(pos, vel, colorObj, life = 0.24, scale = 1.0) {
    const idx = spCursor;
    spCursor = (spCursor + 1) % MAX_SPARKS;
    spPos[idx * 3] = pos.x;
    spPos[idx * 3 + 1] = pos.y;
    spPos[idx * 3 + 2] = pos.z;
    spVel[idx * 3] = vel.x;
    spVel[idx * 3 + 1] = vel.y;
    spVel[idx * 3 + 2] = vel.z;
    spLife[idx] = life;
    spMaxLife[idx] = life;
    spScale[idx] = scale;
    sparkMesh.setColorAt(idx, colorObj);
    sparkMesh.instanceColor.needsUpdate = true;
  }

  /** 发射柔边沙尘/失速黑烟 */
  function emitSmoke(pos, vel, colorHex = 0xe8cf9a, life = 0.55) {
    const idx = smCursor;
    smCursor = (smCursor + 1) % MAX_SMOKE;
    smPos[idx * 3] = pos.x;
    smPos[idx * 3 + 1] = pos.y;
    smPos[idx * 3 + 2] = pos.z;
    smVel[idx * 3] = vel.x;
    smVel[idx * 3 + 1] = vel.y;
    smVel[idx * 3 + 2] = vel.z;
    smLife[idx] = life;
    smMaxLife[idx] = life;
    smokeMesh.setColorAt(idx, tmpColor.setHex(colorHex));
    smokeMesh.instanceColor.needsUpdate = true;
  }

  const tmpWheelL = new THREE.Vector3();
  const tmpWheelR = new THREE.Vector3();

  /** 沿单只后轮真实接地点无缝追加连续胎痕条带段（宽 0.22m，间距 <=0.15m 零断块） */
  function appendWheelSkidSegment(wheelSlotIdx, contactPos, rightVec, halfWidth = 0.11) {
    const prev = wheelTrailPrev[wheelSlotIdx];
    tmpWheelL.copy(contactPos).addScaledVector(rightVec, -halfWidth);
    tmpWheelR.copy(contactPos).addScaledVector(rightVec, halfWidth);

    if (!prev.valid) {
      prev.valid = true;
      prev.center.copy(contactPos);
      prev.leftPt.copy(tmpWheelL);
      prev.rightPt.copy(tmpWheelR);
      return;
    }

    const distSq = prev.center.distanceToSquared(contactPos);
    if (distSq < 0.01) return; // <0.10m 跳过防零面积退化
    if (distSq > 9.0) {
      // 复位/跳变防跨屏拉线
      prev.center.copy(contactPos);
      prev.leftPt.copy(tmpWheelL);
      prev.rightPt.copy(tmpWheelR);
      return;
    }

    const idx = skidCursor;
    skidCursor = (skidCursor + 1) % MAX_SKID_SEGMENTS;
    const vBase = idx * 6;
    const pBase = vBase * 3;

    // 两个三角形无缝连接 (prevL, prevR) -> (currL, currR)
    const pL = prev.leftPt;
    const pR = prev.rightPt;
    const cL = tmpWheelL;
    const cR = tmpWheelR;

    skidPositions[pBase + 0] = pL.x; skidPositions[pBase + 1] = pL.y; skidPositions[pBase + 2] = pL.z;
    skidPositions[pBase + 3] = pR.x; skidPositions[pBase + 4] = pR.y; skidPositions[pBase + 5] = pR.z;
    skidPositions[pBase + 6] = cL.x; skidPositions[pBase + 7] = cL.y; skidPositions[pBase + 8] = cL.z;

    skidPositions[pBase + 9] = pR.x; skidPositions[pBase + 10] = pR.y; skidPositions[pBase + 11] = pR.z;
    skidPositions[pBase + 12] = cR.x; skidPositions[pBase + 13] = cR.y; skidPositions[pBase + 14] = cR.z;
    skidPositions[pBase + 15] = cL.x; skidPositions[pBase + 16] = cL.y; skidPositions[pBase + 17] = cL.z;

    skidStrength[idx] = 1.0;
    for (let v = 0; v < 6; v++) skidAlphas[vBase + v] = 1.0;

    prev.center.copy(contactPos);
    prev.leftPt.copy(cL);
    prev.rightPt.copy(cR);
  }

  const tmpEmitPos = new THREE.Vector3();
  const tmpEmitVel = new THREE.Vector3();

  /** 爆发多颗星芒或碰撞碎片 */
  function emitBurst(origin, colorHex = 0xffcc44, count = 16, speed = 8) {
    tmpColor.setHex(colorHex).multiplyScalar(1.6);
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + (i % 3) * 0.25;
      const elev = 0.25 + ((i * 7) % 10) * 0.08;
      tmpEmitVel.set(Math.cos(ang) * speed, elev * speed * 0.75, Math.sin(ang) * speed);
      emitSpark(origin, tmpEmitVel, tmpColor, 0.26, 0.62);
    }
  }

  /** 发射冲线漫天彩带 */
  function emitConfetti(center, count = 40) {
    for (let i = 0; i < count; i++) {
      const idx = cfCursor;
      cfCursor = (cfCursor + 1) % MAX_CONFETTI;
      const spread = 14.5;
      const a = (i * 2.39996) % (Math.PI * 2);
      const r = 1.2 + Math.sqrt((i + 1) / count) * spread;
      cfPos[idx * 3] = center.x + Math.cos(a) * r;
      cfPos[idx * 3 + 1] = center.y + 0.9 + (i % 9) * 0.85;
      cfPos[idx * 3 + 2] = center.z + Math.sin(a) * r;
      cfVel[idx * 3] = Math.cos(a) * 2.4;
      cfVel[idx * 3 + 1] = 2.6 + (i % 5) * 0.65;
      cfVel[idx * 3 + 2] = Math.sin(a) * 2.4;
      cfRot[idx * 3] = i * 0.7;
      cfRot[idx * 3 + 1] = i * 1.1;
      cfRot[idx * 3 + 2] = i * 0.5;
      cfLife[idx] = 4.5 + (i % 4) * 0.45;
    }
  }

  let emitAccum = 0;

  /** 根据 8 辆车实时状态发射漂移火花、连续无缝弯道胎痕、喷焰、尾流与沙尘，并更新全部池实例 */
  function update(dt, elapsed, karts, camera) {
    emitAccum += dt;

    // 固定发射节奏（不随 60Hz/240Hz 帧率倍增）
    const shouldEmitSpark = emitAccum >= 0.016;
    if (shouldEmitSpark) emitAccum %= 0.016;

    for (let i = 0; i < karts.length; i++) {
      const k = karts[i];
      const sc = k.visualScale;

      if (shouldEmitSpark && !k.isAirborne) {
        // 三段漂移火花：从两只后轮外缘向斜后方甩出纤细紧凑高光弧（长度 <= 2x 轮径，不扎镜头）
        if (k.isDrifting) {
          const col = TIER_COLORS[k.driftTier];
          const burst = k.driftTier >= 3 ? 5 : k.driftTier >= 2 ? 3 : 2;
          for (let side = -1; side <= 1; side += 2) {
            for (let b = 0; b < burst; b++) {
              tmpEmitPos
                .copy(k.pos)
                .addScaledVector(k.right, side * 0.84 * sc)
                .addScaledVector(k.forward, -0.88 * sc)
                .addScaledVector(k.normal, 0.20 * sc);
              tmpEmitVel
                .copy(k.forward)
                .multiplyScalar(-5.4 - k.driftTier * 1.1)
                .addScaledVector(k.right, -k.driftDir * (3.0 + b * 0.65) + (Math.random() - 0.5) * 1.8)
                .addScaledVector(k.normal, 1.5 + Math.random() * 1.9);
              emitSpark(tmpEmitPos, tmpEmitVel, col, 0.17 + k.driftTier * 0.02, 0.72 + k.driftTier * 0.08);
            }
          }
        }

        // 加速/火箭/蘑菇/紫火冲刺双排气管喷焰
        if (k.boostTimer > 0) {
          const col = k.boostKind === 'rocket' ? ROCKET_GOLD : k.boostPower >= 0.4 ? TIER_COLORS[3] : TIER_COLORS[2];
          for (let side = -1; side <= 1; side += 2) {
            tmpEmitPos
              .copy(k.pos)
              .addScaledVector(k.right, side * 0.34 * sc)
              .addScaledVector(k.forward, -1.35 * sc)
              .addScaledVector(k.normal, 0.44 * sc);
            tmpEmitVel
              .copy(k.forward)
              .multiplyScalar(-16.0)
              .addScaledVector(k.normal, (Math.random() - 0.5) * 1.4);
            emitSpark(tmpEmitPos, tmpEmitVel, col, 0.16, 1.35);
          }
        }

        // 沙滩近道扬尘或起步失速黑烟
        if (k.surfaceKind === 'offroad_sand' && k.forwardSpeed > 10) {
          tmpEmitPos.copy(k.pos).addScaledVector(k.forward, -1.0 * sc).addScaledVector(k.normal, 0.25);
          tmpEmitVel.copy(k.forward).multiplyScalar(-4).addScaledVector(k.normal, 2.8);
          emitSmoke(tmpEmitPos, tmpEmitVel, 0xe8cf9a, 0.45);
        } else if (k.stallTimer > 0) {
          tmpEmitPos.copy(k.pos).addScaledVector(k.forward, -1.1 * sc).addScaledVector(k.normal, 0.55);
          tmpEmitVel.set((Math.random() - 0.5) * 1.5, 3.6, (Math.random() - 0.5) * 1.5);
          emitSmoke(tmpEmitPos, tmpEmitVel, 0x565c66, 0.58);
        }
      }

      // 仅在真实高速贴地漂移时逐帧沿双后轮接地点无缝延伸连续胎痕条带；离地或停漂即断链
      const canSkid = !k.isAirborne && k.isDrifting && k.forwardSpeed > 18;
      if (canSkid) {
        for (let wIdx = 0; wIdx < 2; wIdx++) {
          const side = wIdx === 0 ? -1 : 1;
          tmpEmitPos
            .copy(k.pos)
            .addScaledVector(k.right, side * 0.85 * sc)
            .addScaledVector(k.forward, -0.82 * sc)
            .addScaledVector(k.normal, 0.045);
          appendWheelSkidSegment(i * 2 + wIdx, tmpEmitPos, k.right, 0.11 * sc);
        }
      } else {
        wheelTrailPrev[i * 2].valid = false;
        wheelTrailPrev[i * 2 + 1].valid = false;
      }
    }

    // 更新玩家尾流白气流线
    const player = karts[0];
    if (player && player.slipstreamActive) {
      slipGroup.visible = true;
      slipGroup.position.copy(player.pos);
      slipGroup.quaternion.copy(player.headingQuat);
      const t = clamp(player.slipstreamTimer / 1.5, 0, 1);
      slipMat.opacity = 0.22 + t * 0.42;
      slipMat.color.setHex(t > 0.85 ? 0xffd65a : 0xc8f6ff);
      for (let s = 0; s < slipStrips.length; s++) {
        slipStrips[s].position.z = -((elapsed * 14 + s * 0.9) % 2.2) + 0.6;
      }
    } else {
      slipGroup.visible = false;
    }

    // 积分火花池（沿速度矢量拉丝对齐，杜绝圆球）
    for (let i = 0; i < MAX_SPARKS; i++) {
      if (spLife[i] <= 0) {
        sparkMesh.setMatrixAt(i, zeroMat);
        continue;
      }
      spLife[i] -= dt;
      if (spLife[i] <= 0) {
        sparkMesh.setMatrixAt(i, zeroMat);
        continue;
      }
      spVel[i * 3 + 1] -= 6.5 * dt;
      spPos[i * 3] += spVel[i * 3] * dt;
      spPos[i * 3 + 1] += spVel[i * 3 + 1] * dt;
      spPos[i * 3 + 2] += spVel[i * 3 + 2] * dt;

      const ratio = clamp(spLife[i] / spMaxLife[i], 0, 1);
      dummy.position.set(spPos[i * 3], spPos[i * 3 + 1], spPos[i * 3 + 2]);
      // 距离相机过近（<2.8m）平滑淡出剔除，杜绝近镜火花放大遮挡小地图与底部视野
      const camDist = dummy.position.distanceTo(camera.position);
      if (camDist < 2.5) {
        sparkMesh.setMatrixAt(i, zeroMat);
        continue;
      }
      const nearFade = clamp((camDist - 2.5) / 1.5, 0, 1);
      tmpDir.set(spVel[i * 3], spVel[i * 3 + 1], spVel[i * 3 + 2]);
      if (tmpDir.lengthSq() > 0.01) {
        tmpDir.normalize();
        tmpQuat.setFromUnitVectors(tmpAxisX, tmpDir);
        dummy.quaternion.copy(tmpQuat);
      }
      const len = Math.min(1.0, spScale[i] * (0.62 + ratio * 0.55)) * nearFade;
      dummy.scale.set(len, ratio * 0.92 * nearFade, 1);
      dummy.updateMatrix();
      sparkMesh.setMatrixAt(i, dummy.matrix);
    }
    sparkMesh.instanceMatrix.needsUpdate = true;

    // 积分柔边沙尘烟雾池（面向相机公告牌）
    for (let i = 0; i < MAX_SMOKE; i++) {
      if (smLife[i] <= 0) {
        smokeMesh.setMatrixAt(i, zeroMat);
        continue;
      }
      smLife[i] -= dt;
      if (smLife[i] <= 0) {
        smokeMesh.setMatrixAt(i, zeroMat);
        continue;
      }
      smPos[i * 3] += smVel[i * 3] * dt;
      smPos[i * 3 + 1] += smVel[i * 3 + 1] * dt;
      smPos[i * 3 + 2] += smVel[i * 3 + 2] * dt;
      const t = 1 - clamp(smLife[i] / smMaxLife[i], 0, 1);
      const s = (0.45 + t * 1.45) * (1 - t * 0.55);
      dummy.position.set(smPos[i * 3], smPos[i * 3 + 1], smPos[i * 3 + 2]);
      dummy.quaternion.copy(camera.quaternion);
      dummy.scale.set(s, s, 1);
      dummy.updateMatrix();
      smokeMesh.setMatrixAt(i, dummy.matrix);
    }
    smokeMesh.instanceMatrix.needsUpdate = true;

    // 积分持久化连续胎痕条带（尾部 1.5s 指数淡出，60Hz 与 240Hz 一致不发黑）
    const decay = Math.exp(-1.15 * dt);
    for (let i = 0; i < MAX_SKID_SEGMENTS; i++) {
      if (skidStrength[i] <= 0.02) {
        if (skidStrength[i] !== 0) {
          skidStrength[i] = 0;
          const vBase = i * 6;
          for (let v = 0; v < 6; v++) skidAlphas[vBase + v] = 0;
        }
        continue;
      }
      skidStrength[i] *= decay;
      const a = skidStrength[i];
      const vBase = i * 6;
      for (let v = 0; v < 6; v++) skidAlphas[vBase + v] = a;
    }
    skidPosAttr.needsUpdate = true;
    skidAlphaAttr.needsUpdate = true;

    // 积分冲线彩带池
    for (let i = 0; i < MAX_CONFETTI; i++) {
      if (cfLife[i] <= 0) {
        confMesh.setMatrixAt(i, zeroMat);
        continue;
      }
      cfLife[i] -= dt;
      if (cfLife[i] <= 0) {
        confMesh.setMatrixAt(i, zeroMat);
        continue;
      }
      cfVel[i * 3 + 1] -= 3.6 * dt;
      cfPos[i * 3] += (cfVel[i * 3] + Math.sin(elapsed * 4 + i) * 0.8) * dt;
      cfPos[i * 3 + 1] += cfVel[i * 3 + 1] * dt;
      cfPos[i * 3 + 2] += (cfVel[i * 3 + 2] + Math.cos(elapsed * 3.5 + i) * 0.8) * dt;
      cfRot[i * 3] += dt * 4.5;
      cfRot[i * 3 + 1] += dt * 3.2;

      dummy.position.set(cfPos[i * 3], cfPos[i * 3 + 1], cfPos[i * 3 + 2]);
      dummy.rotation.set(cfRot[i * 3], cfRot[i * 3 + 1], cfRot[i * 3 + 2]);
      const sc = clamp(cfLife[i] / 1.0, 0, 1);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      confMesh.setMatrixAt(i, dummy.matrix);
    }
    confMesh.instanceMatrix.needsUpdate = true;
  }

  function clearAll() {
    spLife.fill(0);
    smLife.fill(0);
    skidStrength.fill(0);
    skidAlphas.fill(0);
    cfLife.fill(0);
    for (let w = 0; w < wheelTrailPrev.length; w++) wheelTrailPrev[w].valid = false;
    slipGroup.visible = false;
    for (let i = 0; i < MAX_SPARKS; i++) sparkMesh.setMatrixAt(i, zeroMat);
    for (let i = 0; i < MAX_SMOKE; i++) smokeMesh.setMatrixAt(i, zeroMat);
    for (let i = 0; i < MAX_CONFETTI; i++) confMesh.setMatrixAt(i, zeroMat);
    sparkMesh.instanceMatrix.needsUpdate = true;
    smokeMesh.instanceMatrix.needsUpdate = true;
    skidAlphaAttr.needsUpdate = true;
    confMesh.instanceMatrix.needsUpdate = true;
  }

  function dispose() {
    sparkGeo.dispose();
    sparkMat.dispose();
    smokeGeo.dispose();
    smokeMat.dispose();
    skidGeo.dispose();
    skidMat.dispose();
    confGeo.dispose();
    confMat.dispose();
    slipGeo.dispose();
    slipMat.dispose();
  }

  return {
    group,
    emitSpark,
    emitSmoke,
    emitBurst,
    emitConfetti,
    update,
    clearAll,
    warmupObjects: [sparkMesh, smokeMesh, skidMesh, confMesh, slipGroup],
    dispose,
  };
}
