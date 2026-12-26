/**
 * L2 零 GC 定长特效对象池：三段方向拉丝漂移火花、240Hz 安全衰减胎痕、排气喷焰、沙尘爆闪、尾流与冲线彩带
 * 职责边界：全部加色光效强制经 configureAdditiveAlphaSafe 保护 Alpha 通道；热循环零 new 分配。
 */
import * as THREE from 'three';
import { clamp, configureAdditiveAlphaSafe } from './mathSpline.js';

const MAX_SPARKS = 320;
const MAX_SMOKE = 140;
const MAX_SKIDS = 560;
const MAX_CONFETTI = 240;

const TIER_COLORS = [
  new THREE.Color(0x88ccff),
  new THREE.Color(0x3fa8ff), // 1 级蓝火
  new THREE.Color(0xff9a2e), // 2 级橙火
  new THREE.Color(0xc56bff), // 3 级紫火
];
const ROCKET_GOLD = new THREE.Color(0xffcc44);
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

  // 1. 方向拉丝漂移火花 & 喷焰粒子池（加色 + Alpha 保护，严禁白球）
  const sparkGeo = new THREE.PlaneGeometry(0.95, 0.22);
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

  // 3. 持久化胎痕池（按 dt 指数衰减，240Hz 高刷安全防发黑）
  const skidGeo = new THREE.PlaneGeometry(0.32, 0.92);
  skidGeo.rotateX(-Math.PI / 2);
  const skidMat = new THREE.MeshBasicMaterial({
    color: 0x1e2028,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const skidMesh = new THREE.InstancedMesh(skidGeo, skidMat, MAX_SKIDS);
  skidMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  skidMesh.frustumCulled = false;
  group.add(skidMesh);

  const skidLife = new Float32Array(MAX_SKIDS);
  const skidPos = new Float32Array(MAX_SKIDS * 3);
  const skidQuat = new Float32Array(MAX_SKIDS * 4);
  const skidPurple = new Uint8Array(MAX_SKIDS);
  let skidCursor = 0;

  // 4. 冲线漫天彩带池（普通混合，6 色高饱和纸片翻转飘落）
  const confGeo = new THREE.PlaneGeometry(0.24, 0.48);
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
  for (let i = 0; i < MAX_SKIDS; i++) {
    skidMesh.setMatrixAt(i, zeroMat);
    skidMesh.setColorAt(i, tmpColor.setHex(0x1b1e26));
  }
  for (let i = 0; i < MAX_CONFETTI; i++) {
    confMesh.setMatrixAt(i, zeroMat);
    confMesh.setColorAt(i, CONFETTI_PALETTE[i % CONFETTI_PALETTE.length]);
  }
  sparkMesh.instanceMatrix.needsUpdate = true;
  sparkMesh.instanceColor.needsUpdate = true;
  smokeMesh.instanceMatrix.needsUpdate = true;
  smokeMesh.instanceColor.needsUpdate = true;
  skidMesh.instanceMatrix.needsUpdate = true;
  skidMesh.instanceColor.needsUpdate = true;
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

  /** 写入单段胎痕贴花（按 dt 衰减，兼容 240Hz） */
  function pushSkidmark(pos, quat, isPurple = false) {
    const idx = skidCursor;
    skidCursor = (skidCursor + 1) % MAX_SKIDS;
    skidPos[idx * 3] = pos.x;
    skidPos[idx * 3 + 1] = pos.y + 0.035;
    skidPos[idx * 3 + 2] = pos.z;
    skidQuat[idx * 4] = quat.x;
    skidQuat[idx * 4 + 1] = quat.y;
    skidQuat[idx * 4 + 2] = quat.z;
    skidQuat[idx * 4 + 3] = quat.w;
    skidLife[idx] = 4.5;
    skidPurple[idx] = isPurple ? 1 : 0;
    skidMesh.setColorAt(idx, tmpColor.setHex(isPurple ? 0x6f39a8 : 0x1a1d24));
    skidMesh.instanceColor.needsUpdate = true;
  }

  const tmpEmitPos = new THREE.Vector3();
  const tmpEmitVel = new THREE.Vector3();

  /** 爆发多颗星芒或碰撞碎片 */
  function emitBurst(origin, colorHex = 0xffcc44, count = 16, speed = 10) {
    tmpColor.setHex(colorHex);
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + (i % 3) * 0.25;
      const elev = 0.25 + ((i * 7) % 10) * 0.08;
      tmpEmitVel.set(Math.cos(ang) * speed, elev * speed * 0.85, Math.sin(ang) * speed);
      emitSpark(origin, tmpEmitVel, tmpColor, 0.36, 1.35);
    }
  }

  /** 发射冲线漫天彩带 */
  function emitConfetti(center, count = 40) {
    for (let i = 0; i < count; i++) {
      const idx = cfCursor;
      cfCursor = (cfCursor + 1) % MAX_CONFETTI;
      const spread = 12.0;
      const a = (i * 2.39996) % (Math.PI * 2);
      const r = Math.sqrt((i + 1) / count) * spread;
      cfPos[idx * 3] = center.x + Math.cos(a) * r;
      cfPos[idx * 3 + 1] = center.y + 5.5 + (i % 7) * 0.9;
      cfPos[idx * 3 + 2] = center.z + Math.sin(a) * r;
      cfVel[idx * 3] = Math.cos(a) * 2.6;
      cfVel[idx * 3 + 1] = 2.8 + (i % 5) * 0.7;
      cfVel[idx * 3 + 2] = Math.sin(a) * 2.6;
      cfRot[idx * 3] = i * 0.7;
      cfRot[idx * 3 + 1] = i * 1.1;
      cfRot[idx * 3 + 2] = i * 0.5;
      cfLife[idx] = 4.2 + (i % 4) * 0.45;
    }
  }

  let emitAccum = 0;
  let skidAccum = 0;

  /** 根据 8 辆车实时状态发射漂移火花、胎痕、喷焰、尾流与沙尘，并更新全部池实例 */
  function update(dt, elapsed, karts, camera) {
    emitAccum += dt;
    skidAccum += dt;

    // 固定发射节奏（不随 60Hz/240Hz 帧率倍增）
    const shouldEmitSpark = emitAccum >= 0.022;
    if (shouldEmitSpark) emitAccum %= 0.022;
    const shouldEmitSkid = skidAccum >= 0.045;
    if (shouldEmitSkid) skidAccum %= 0.045;

    for (let i = 0; i < karts.length; i++) {
      const k = karts[i];
      const sc = k.visualScale;

      if (shouldEmitSpark && !k.isAirborne) {
        // 三段漂移火花：从两只后轮外缘向斜后方甩出拉丝弧光
        if (k.isDrifting) {
          const col = TIER_COLORS[k.driftTier];
          const burst = k.driftTier >= 2 ? 2 : 1;
          for (let side = -1; side <= 1; side += 2) {
            for (let b = 0; b < burst; b++) {
              tmpEmitPos
                .copy(k.pos)
                .addScaledVector(k.right, side * 0.78 * sc)
                .addScaledVector(k.forward, -0.95 * sc)
                .addScaledVector(k.normal, 0.16 * sc);
              tmpEmitVel
                .copy(k.forward)
                .multiplyScalar(-12.0 - k.driftTier * 3.5)
                .addScaledVector(k.right, -k.driftDir * (5.5 + b * 2.2) + (Math.random() - 0.5) * 3.2)
                .addScaledVector(k.normal, 2.2 + Math.random() * 2.4);
              emitSpark(tmpEmitPos, tmpEmitVel, col, 0.22 + k.driftTier * 0.04, 0.85 + k.driftTier * 0.28);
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

      if (shouldEmitSkid && !k.isAirborne && (k.isDrifting || k.spinTimer > 0)) {
        for (let side = -1; side <= 1; side += 2) {
          tmpEmitPos
            .copy(k.pos)
            .addScaledVector(k.right, side * 0.72 * sc)
            .addScaledVector(k.forward, -0.82 * sc);
          pushSkidmark(tmpEmitPos, k.headingQuat, k.driftTier === 3);
        }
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
      tmpDir.set(spVel[i * 3], spVel[i * 3 + 1], spVel[i * 3 + 2]);
      if (tmpDir.lengthSq() > 0.01) {
        tmpDir.normalize();
        tmpQuat.setFromUnitVectors(tmpAxisX, tmpDir);
        dummy.quaternion.copy(tmpQuat);
      }
      const len = spScale[i] * (0.65 + ratio * 0.85);
      dummy.scale.set(len, ratio * 0.95, 1);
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

    // 积分持久化胎痕（按 dt 指数缩宽淡出，零 240Hz 发黑风险）
    const decay = Math.exp(-0.55 * dt);
    for (let i = 0; i < MAX_SKIDS; i++) {
      if (skidLife[i] <= 0) {
        skidMesh.setMatrixAt(i, zeroMat);
        continue;
      }
      skidLife[i] -= dt;
      if (skidLife[i] <= 0) {
        skidMesh.setMatrixAt(i, zeroMat);
        continue;
      }
      const fade = clamp(skidLife[i] / 4.5, 0, 1) * decay;
      dummy.position.set(skidPos[i * 3], skidPos[i * 3 + 1], skidPos[i * 3 + 2]);
      dummy.quaternion.set(
        skidQuat[i * 4],
        skidQuat[i * 4 + 1],
        skidQuat[i * 4 + 2],
        skidQuat[i * 4 + 3],
      );
      dummy.scale.set(fade, 1, 1);
      dummy.updateMatrix();
      skidMesh.setMatrixAt(i, dummy.matrix);
    }
    skidMesh.instanceMatrix.needsUpdate = true;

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
    skidLife.fill(0);
    cfLife.fill(0);
    slipGroup.visible = false;
    for (let i = 0; i < MAX_SPARKS; i++) sparkMesh.setMatrixAt(i, zeroMat);
    for (let i = 0; i < MAX_SMOKE; i++) smokeMesh.setMatrixAt(i, zeroMat);
    for (let i = 0; i < MAX_SKIDS; i++) skidMesh.setMatrixAt(i, zeroMat);
    for (let i = 0; i < MAX_CONFETTI; i++) confMesh.setMatrixAt(i, zeroMat);
    sparkMesh.instanceMatrix.needsUpdate = true;
    smokeMesh.instanceMatrix.needsUpdate = true;
    skidMesh.instanceMatrix.needsUpdate = true;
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
    pushSkidmark,
    emitBurst,
    emitConfetti,
    update,
    clearAll,
    warmupObjects: [sparkMesh, smokeMesh, skidMesh, confMesh, slipGroup],
    dispose,
  };
}
