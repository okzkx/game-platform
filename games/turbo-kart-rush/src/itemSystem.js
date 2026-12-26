/**
 * L3 定长对象池道具系统：自转棱镜 ? 道具箱（5s 重生）、1.2s 名次加权轮盘与 6 种攻防道具状态机
 * 职责边界：热循环零 new 分配；支持重开/切赛道彻底清零零残留；严格禁用高耗 transmission。
 */
import * as THREE from 'three';
import { clamp, configureAdditiveAlphaSafe, lerp, signedWrapDelta, wrap01 } from './mathSpline.js';
import { createTrackSample } from './trackBuilder.js';

const ITEM_TYPES = [
  { id: 'mushroom', name: '涡轮蘑菇' },
  { id: 'green_shell', name: '绿龟壳' },
  { id: 'red_shell', name: '追踪红壳' },
  { id: 'banana', name: '香蕉皮' },
  { id: 'star', name: '无敌星星' },
  { id: 'lightning', name: '全图闪电' },
];

const ITEM_MAP = Object.fromEntries(ITEM_TYPES.map((it) => [it.id, it]));
const MAX_BOXES = 24;
const MAX_SHELLS = 16;
const MAX_BANANAS = 24;

/** 按实时名次 rank(1..8) 查表加权抽取道具（靠后高概率出翻盘神装） */
function pickWeightedItemForRank(rank) {
  let weights;
  if (rank <= 2) {
    weights = [0.12, 0.30, 0.14, 0.44, 0.0, 0.0]; // 前两名：香蕉皮/绿壳为主
  } else if (rank <= 4) {
    weights = [0.30, 0.24, 0.30, 0.14, 0.02, 0.0]; // 中游：蘑菇/红壳/绿壳
  } else if (rank <= 6) {
    weights = [0.30, 0.12, 0.28, 0.04, 0.18, 0.08]; // 中后段：开始出现无敌星与闪电
  } else {
    weights = [0.24, 0.04, 0.18, 0.0, 0.30, 0.24]; // 垫底翻盘：高权重无敌星/闪电/蘑菇
  }
  const r = Math.random();
  let sum = 0;
  for (let i = 0; i < weights.length; i++) {
    sum += weights[i];
    if (r <= sum) return ITEM_TYPES[i].id;
  }
  return 'mushroom';
}

/** 构造单个龟壳网格（壳背高光自发光 + 白色高对比裙边 + 壳脊棱带，绿/红双用） */
function createShellMesh(shellHex, emissiveStrength = 0.0, scaleFactor = 1.0) {
  const g = new THREE.Group();
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(0.68 * scaleFactor, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.58),
    new THREE.MeshPhysicalMaterial({
      color: shellHex,
      emissive: new THREE.Color(shellHex),
      emissiveIntensity: emissiveStrength,
      roughness: 0.18,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
    }),
  );
  dome.position.y = 0.10 * scaleFactor;
  dome.castShadow = true;
  g.add(dome);

  // 高对比白奶油裙边 + 顶环装饰带，使远景一眼辨认出立体龟壳轮廓
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(0.64 * scaleFactor, 0.14 * scaleFactor, 12, 24),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: new THREE.Color(0xfff5e4),
      emissiveIntensity: 0.25,
      roughness: 0.42,
    }),
  );
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.18 * scaleFactor;
  g.add(rim);

  const ridge = new THREE.Mesh(
    new THREE.TorusGeometry(0.42 * scaleFactor, 0.055 * scaleFactor, 10, 18),
    new THREE.MeshStandardMaterial({ color: 0xfff3de, roughness: 0.35 }),
  );
  ridge.rotation.x = Math.PI / 2;
  ridge.position.y = 0.54 * scaleFactor;
  g.add(ridge);

  const belly = new THREE.Mesh(
    new THREE.CylinderGeometry(0.56 * scaleFactor, 0.50 * scaleFactor, 0.16 * scaleFactor, 16),
    new THREE.MeshStandardMaterial({ color: 0xe6d4ae, roughness: 0.7 }),
  );
  belly.position.y = 0.08 * scaleFactor;
  g.add(belly);
  return g;
}

/** 构造弯曲香蕉皮网格（中心茎 + 三瓣外翻果皮） */
function createBananaMesh() {
  const g = new THREE.Group();
  const peelMat = new THREE.MeshPhysicalMaterial({
    color: 0xf7d23a,
    roughness: 0.38,
    clearcoat: 0.45,
  });
  const stemMat = new THREE.MeshStandardMaterial({ color: 0x6b4a22, roughness: 0.85 });

  const core = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.55, 12), peelMat);
  core.position.y = 0.34;
  core.castShadow = true;
  g.add(core);

  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 0.16, 10), stemMat);
  stem.position.y = 0.64;
  g.add(stem);

  const flapGeo = new THREE.CapsuleGeometry(0.085, 0.36, 4, 10);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const flap = new THREE.Mesh(flapGeo, peelMat);
    flap.position.set(Math.cos(a) * 0.24, 0.18, Math.sin(a) * 0.24);
    flap.rotation.set(Math.sin(a) * 0.95, 0, -Math.cos(a) * 0.95);
    g.add(flap);
  }
  return g;
}

/** 创建定长道具箱与 6 道具战斗系统 */
export function createItemSystem(textures) {
  const group = new THREE.Group();
  group.name = 'item_system';

  // 1. 自转棱镜 ? 道具箱池（采用 clearcoat + opacity，禁用高耗 transmission）
  const boxGeo = new THREE.BoxGeometry(1.42, 1.42, 1.42);
  const boxMat = new THREE.MeshPhysicalMaterial({
    map: textures.itemBox,
    emissiveMap: textures.itemBox,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0.48,
    roughness: 0.14,
    metalness: 0.1,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    transparent: true,
    opacity: 0.78,
  });

  const boxes = [];
  for (let i = 0; i < MAX_BOXES; i++) {
    const mesh = new THREE.Mesh(boxGeo, boxMat);
    mesh.visible = false;
    group.add(mesh);
    boxes.push({
      active: false,
      s: 0,
      lateral: 0,
      basePos: new THREE.Vector3(),
      respawnTimer: 0,
      mesh,
    });
  }

  // 2. 绿/红龟壳定长共享池（16 枚，红壳放大 1.25x 并强化 1.95 自发光，远景清晰一眼可辨）
  const shells = [];
  const greenTemplate = createShellMesh(0x2fbf4a, 0.45, 1.05);
  const redTemplate = createShellMesh(0xff2424, 1.95, 1.28);
  for (let i = 0; i < MAX_SHELLS; i++) {
    const gMesh = greenTemplate.clone();
    const rMesh = redTemplate.clone();
    gMesh.visible = false;
    rMesh.visible = false;
    group.add(gMesh);
    group.add(rMesh);
    shells.push({
      active: false,
      kind: 'green_shell',
      ownerIndex: -1,
      targetIndex: -1,
      pos: new THREE.Vector3(),
      s: 0,
      lateral: 0,
      speed: 68,
      latVel: 0,
      bouncesLeft: 3,
      age: 0,
      maxAge: 7.5,
      gMesh,
      rMesh,
    });
  }

  // 红龟壳锁定目标头顶红色准星环（加色 + Alpha 保护）
  const lockRingMat = configureAdditiveAlphaSafe(
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff3830).multiplyScalar(2.4), opacity: 0.96, side: THREE.DoubleSide }),
  );
  const lockRing = new THREE.Mesh(new THREE.RingGeometry(0.84, 1.18, 28), lockRingMat);
  lockRing.rotation.x = -Math.PI / 2;
  lockRing.visible = false;
  group.add(lockRing);

  // 3. 香蕉皮定长池（24 个）
  const bananas = [];
  const bananaTemplate = createBananaMesh();
  for (let i = 0; i < MAX_BANANAS; i++) {
    const mesh = bananaTemplate.clone();
    mesh.visible = false;
    group.add(mesh);
    bananas.push({
      active: false,
      ownerIndex: -1,
      s: 0,
      lateral: 0,
      pos: new THREE.Vector3(),
      age: 0,
      mesh,
    });
  }

  // 复用 trackBuilder 统一导出的 TrackSample 结构
  const tmpSample = createTrackSample();
  const tmpSparkVel = new THREE.Vector3();
  const tmpRedColor = new THREE.Color(0xff3830).multiplyScalar(2.4);
  const tmpGreenColor = new THREE.Color(0x42e868).multiplyScalar(2.0);

  let lightningFlashAlpha = 0;
  let activeBoxCount = 0;
  let pendingCallbacks = [];

  /** 重置本局全部道具箱、龟壳、香蕉皮与闪电白闪（零残留） */
  function resetForTrack(trackWorld) {
    lightningFlashAlpha = 0;
    pendingCallbacks.length = 0;
    lockRing.visible = false;

    const anchors = trackWorld.getActiveTrack().itemBoxAnchors;
    activeBoxCount = Math.min(MAX_BOXES, anchors.length);
    for (let i = 0; i < MAX_BOXES; i++) {
      const b = boxes[i];
      if (i < activeBoxCount) {
        const a = anchors[i];
        b.active = true;
        b.s = a.s;
        b.lateral = a.lateral;
        b.basePos.copy(a.pos);
        b.respawnTimer = 0;
        b.mesh.position.copy(a.pos);
        b.mesh.scale.setScalar(1);
        b.mesh.visible = true;
      } else {
        b.active = false;
        b.mesh.visible = false;
      }
    }

    for (let i = 0; i < MAX_SHELLS; i++) {
      shells[i].active = false;
      shells[i].gMesh.visible = false;
      shells[i].rMesh.visible = false;
    }
    for (let i = 0; i < MAX_BANANAS; i++) {
      bananas[i].active = false;
      bananas[i].mesh.visible = false;
    }
  }

  function emitItemEvent(type, kartIndex, itemId = '') {
    if (pendingCallbacks.length < 48) {
      pendingCallbacks.push({ type, kartIndex, itemId });
    }
  }

  /** 按给定起点弧长 originS 沿样条前方搜寻最近的未完赛对手（避免飞行重锁错用发射者位置） */
  function findRedShellTarget(originS, excludeIndex, karts) {
    let bestIdx = -1;
    let bestAhead = 1.0;
    for (let i = 0; i < karts.length; i++) {
      if (i === excludeIndex || karts[i].finished) continue;
      const d = signedWrapDelta(originS, karts[i].s);
      if (d > 0.002 && d < bestAhead) {
        bestAhead = d;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  /** 尝试释放车辆当前持有的道具 */
  function tryUseItem(kartIndex, physics, trackWorld, vfx) {
    const karts = physics.karts;
    const k = karts[kartIndex];
    if (!k || !k.heldItem || k.rouletteTimer > 0) return false;

    const itemId = k.heldItem;
    k.heldItem = null;

    if (itemId === 'mushroom') {
      physics.applyItemEffect(kartIndex, 'mushroom', 1.35);
      vfx.emitBurst(k.pos, 0xff8c2b, 14, 9);
      emitItemEvent('use_item', kartIndex, itemId);
      return true;
    }

    if (itemId === 'star') {
      physics.applyItemEffect(kartIndex, 'star', 6.0);
      vfx.emitBurst(k.pos, 0xdff4ff, 18, 10);
      emitItemEvent('use_item', kartIndex, itemId);
      return true;
    }

    if (itemId === 'lightning') {
      lightningFlashAlpha = 0.44; // 严控全屏白闪上限 <= 0.45 不刺眼
      for (let j = 0; j < karts.length; j++) {
        if (j === kartIndex) continue;
        if (karts[j].rank < k.rank) {
          physics.applyItemEffect(j, 'lightning', 5.0);
          vfx.emitBurst(karts[j].pos, 0x62e5ff, 18, 11);
        }
      }
      emitItemEvent('use_item', kartIndex, itemId);
      return true;
    }

    if (itemId === 'banana') {
      const slot = bananas.find((b) => !b.active) || bananas[0];
      const dropS = wrap01(k.s - 2.3 / trackWorld.getActiveTrack().frames.totalLength);
      trackWorld.sampleFrameAtS(dropS, tmpSample.point, tmpSample.tangent, tmpSample.normal, tmpSample.right);
      slot.active = true;
      slot.ownerIndex = kartIndex;
      slot.s = dropS;
      slot.lateral = k.lateralOffset;
      slot.pos.copy(tmpSample.point).addScaledVector(tmpSample.right, slot.lateral);
      slot.pos.y = tmpSample.point.y + slot.lateral * tmpSample.right.y;
      slot.age = 0;
      slot.mesh.position.copy(slot.pos);
      slot.mesh.visible = true;
      emitItemEvent('use_item', kartIndex, itemId);
      return true;
    }

    if (itemId === 'green_shell' || itemId === 'red_shell') {
      const slot = shells.find((s) => !s.active) || shells[0];
      const launchS = wrap01(k.s + 2.1 / trackWorld.getActiveTrack().frames.totalLength);
      trackWorld.sampleFrameAtS(launchS, tmpSample.point, tmpSample.tangent, tmpSample.normal, tmpSample.right);
      slot.active = true;
      slot.kind = itemId;
      slot.ownerIndex = kartIndex;
      slot.targetIndex = itemId === 'red_shell' ? findRedShellTarget(launchS, kartIndex, karts) : -1;
      slot.s = launchS;
      slot.lateral = k.lateralOffset;
      slot.speed = itemId === 'red_shell' ? 74 : 68;
      slot.latVel = itemId === 'green_shell' ? k.steerInput * 10.5 : 0;
      slot.bouncesLeft = 3;
      slot.age = 0;
      slot.pos.copy(tmpSample.point).addScaledVector(tmpSample.right, slot.lateral);
      slot.pos.y = tmpSample.point.y + slot.lateral * tmpSample.right.y;
      slot.gMesh.visible = itemId === 'green_shell';
      slot.rMesh.visible = itemId === 'red_shell';
      emitItemEvent('use_item', kartIndex, itemId);
      return true;
    }

    return false;
  }

  /** 推进道具箱拾取、轮盘倒计时、龟壳飞行反弹追踪、香蕉皮碰撞与闪电白闪衰减 */
  function stepFixed(dt, elapsed, physics, trackWorld, vfx) {
    const karts = physics.karts;
    const totalLength = trackWorld.getActiveTrack().frames.totalLength;

    if (lightningFlashAlpha > 0) {
      lightningFlashAlpha *= Math.exp(-dt / 0.16);
      if (lightningFlashAlpha < 0.005) lightningFlashAlpha = 0;
    }

    // 1. 道具轮盘 1.2s 滚动抽取
    for (let i = 0; i < karts.length; i++) {
      const k = karts[i];
      if (k.rouletteTimer > 0) {
        k.rouletteTimer = Math.max(0, k.rouletteTimer - dt);
        const idx = Math.floor(elapsed * 14 + i) % ITEM_TYPES.length;
        k.roulettePreviewItem = ITEM_TYPES[idx].id;
        if (k.rouletteTimer === 0) {
          k.heldItem = pickWeightedItemForRank(k.rank);
          k.roulettePreviewItem = k.heldItem;
          emitItemEvent('item_ready', i, k.heldItem);
        }
      }
    }

    // 2. ? 道具箱自转、拾取检测与 5s 弹性重生
    for (let i = 0; i < activeBoxCount; i++) {
      const b = boxes[i];
      if (!b.active) {
        b.respawnTimer -= dt;
        if (b.respawnTimer <= 0) {
          b.active = true;
          b.respawnTimer = 0;
          b.mesh.visible = true;
          b.mesh.scale.setScalar(0.15);
        }
        continue;
      }

      const curScale = b.mesh.scale.x;
      if (curScale < 1.0) {
        b.mesh.scale.setScalar(Math.min(1.0, curScale + dt * 3.2));
      }
      b.mesh.position.y = b.basePos.y + Math.sin(elapsed * 3.2 + i * 0.9) * 0.16;
      b.mesh.rotation.y = elapsed * 1.65 + i * 0.5;
      b.mesh.rotation.x = Math.sin(elapsed * 1.4 + i) * 0.22;

      for (let kIdx = 0; kIdx < karts.length; kIdx++) {
        const k = karts[kIdx];
        if (k.pos.distanceToSquared(b.mesh.position) < 2.9) {
          b.active = false;
          b.respawnTimer = 5.0;
          b.mesh.visible = false;
          vfx.emitBurst(b.basePos, 0x76e8ff, 14, 9.5);
          if (!k.heldItem && k.rouletteTimer <= 0) {
            k.rouletteTimer = 1.2;
            emitItemEvent('box_pickup', kIdx);
          }
          break;
        }
      }
    }

    // 3. 龟壳飞行（绿壳护栏 3 次反弹 / 红壳沿样条智能追踪）与命中判定
    let lockedKart = null;
    for (let i = 0; i < MAX_SHELLS; i++) {
      const sh = shells[i];
      if (!sh.active) continue;

      sh.age += dt;
      if (sh.age >= sh.maxAge) {
        sh.active = false;
        sh.gMesh.visible = false;
        sh.rMesh.visible = false;
        continue;
      }

      sh.s = wrap01(sh.s + (sh.speed * dt) / totalLength);

      if (sh.kind === 'red_shell') {
        if (sh.targetIndex < 0 || sh.targetIndex >= karts.length) {
          sh.targetIndex = findRedShellTarget(sh.s, sh.ownerIndex, karts);
        }
        if (sh.targetIndex >= 0) {
          const target = karts[sh.targetIndex];
          const ds = signedWrapDelta(sh.s, target.s);
          if (ds < -0.02 || ds > 0.35) {
            sh.targetIndex = findRedShellTarget(sh.s, sh.ownerIndex, karts);
          } else {
            const trackLerp = ds < 0.06 ? 12.0 : 4.5;
            sh.lateral = lerp(sh.lateral, target.lateralOffset, Math.min(1, dt * trackLerp));
            if (target.isPlayer || sh.ownerIndex === 0) {
              lockedKart = target;
            }
          }
        }
      } else {
        sh.lateral += sh.latVel * dt;
      }

      trackWorld.sampleFrameAtS(sh.s, tmpSample.point, tmpSample.tangent, tmpSample.normal, tmpSample.right);
      sh.pos.copy(tmpSample.point).addScaledVector(tmpSample.right, sh.lateral);
      sh.pos.y = tmpSample.point.y + sh.lateral * tmpSample.right.y + 0.24;
      trackWorld.projectToTrack(sh.pos, sh.s, tmpSample, 0.03);

      // 护栏反弹（最多 3 次，第 4 次碎裂回收）
      const minLat = tmpSample.leftWallOffset + 0.55;
      const maxLat = tmpSample.rightWallOffset - 0.55;
      if (sh.lateral < minLat || sh.lateral > maxLat) {
        sh.lateral = clamp(sh.lateral, minLat, maxLat);
        if (sh.kind === 'green_shell' && sh.bouncesLeft > 0) {
          sh.bouncesLeft -= 1;
          sh.latVel = -sh.latVel;
          if (Math.abs(sh.latVel) < 4) sh.latVel = sh.lateral < 0 ? 9 : -9;
          vfx.emitBurst(sh.pos, 0x42e868, 8, 7);
          emitItemEvent('shell_bounce', sh.ownerIndex);
        } else {
          sh.active = false;
          sh.gMesh.visible = false;
          sh.rMesh.visible = false;
          vfx.emitBurst(sh.pos, sh.kind === 'red_shell' ? 0xff4a42 : 0x42e868, 12, 8);
          continue;
        }
      }

      const mesh = sh.kind === 'red_shell' ? sh.rMesh : sh.gMesh;
      mesh.position.copy(sh.pos);
      mesh.rotation.y += dt * 11.5;

      // 龟壳彩色拉丝尾迹（红壳连贯醒目拖尾）
      if (sh.kind === 'red_shell' || Math.random() < 0.55) {
        tmpSparkVel.copy(tmpSample.tangent).multiplyScalar(-10);
        tmpSparkVel.y += 1.0;
        vfx.emitSpark(sh.pos, tmpSparkVel, sh.kind === 'red_shell' ? tmpRedColor : tmpGreenColor, 0.24, 1.35);
      }

      // 碰撞赛车检测（发射前 0.25s 豁免发射者自身）
      for (let kIdx = 0; kIdx < karts.length; kIdx++) {
        if (kIdx === sh.ownerIndex && sh.age < 0.25) continue;
        const k = karts[kIdx];
        if (k.pos.distanceToSquared(sh.pos) < 2.25) {
          physics.applyItemEffect(kIdx, 'shell_hit');
          vfx.emitBurst(sh.pos, sh.kind === 'red_shell' ? 0xff4a42 : 0x42e868, 18, 12);
          sh.active = false;
          sh.gMesh.visible = false;
          sh.rMesh.visible = false;
          emitItemEvent('shell_impact', kIdx, sh.kind);
          break;
        }
      }
    }

    // 同步红龟壳锁定目标警示准星环
    if (lockedKart) {
      lockRing.visible = true;
      lockRing.position.copy(lockedKart.pos);
      lockRing.position.y += 1.85;
      lockRing.rotation.z = elapsed * 5.0;
      const s = 1.0 + Math.sin(elapsed * 18) * 0.14;
      lockRing.scale.set(s, s, 1);
    } else {
      lockRing.visible = false;
    }

    // 4. 香蕉皮压中判定（原地 720° 打滑）
    for (let i = 0; i < MAX_BANANAS; i++) {
      const bn = bananas[i];
      if (!bn.active) continue;
      bn.age += dt;
      if (bn.age > 35) {
        bn.active = false;
        bn.mesh.visible = false;
        continue;
      }
      for (let kIdx = 0; kIdx < karts.length; kIdx++) {
        if (kIdx === bn.ownerIndex && bn.age < 0.45) continue;
        const k = karts[kIdx];
        if (!k.isAirborne && k.pos.distanceToSquared(bn.pos) < 1.9) {
          physics.applyItemEffect(kIdx, 'banana');
          vfx.emitBurst(bn.pos, 0xf7d23a, 12, 8);
          bn.active = false;
          bn.mesh.visible = false;
          emitItemEvent('banana_slip', kIdx);
          break;
        }
      }
    }
  }

  /** 供 AI 查询前方近距香蕉皮以提前变道规避 */
  function getActiveBananas() {
    return bananas;
  }

  function drainEvents(handler) {
    for (let i = 0; i < pendingCallbacks.length; i++) {
      handler(pendingCallbacks[i]);
    }
    pendingCallbacks.length = 0;
  }

  function dispose() {
    boxGeo.dispose();
    boxMat.dispose();
    lockRing.geometry.dispose();
    lockRingMat.dispose();
    group.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        const ms = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of ms) m.dispose();
      }
    });
  }

  return {
    group,
    getItemMeta: (id) => ITEM_MAP[id] || null,
    resetForTrack,
    tryUseItem,
    stepFixed,
    getActiveBananas,
    getActiveShellCount: () => shells.filter((s) => s.active).length,
    getLightningFlashAlpha: () => lightningFlashAlpha,
    drainEvents,
    warmupObjects: [group],
    dispose,
  };
}
