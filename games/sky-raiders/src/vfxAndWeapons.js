/**
 * L2 定长武器弹幕、翼尖拉烟条带与特效对象池（12.1 底座：机炮、热量槽、连续翼尖拉烟与金色加力弧）
 * 职责边界：全部动态 InstancedMesh 关闭误视锥剔除并纳入 dispose() 统一释放；热循环零堆分配；
 * 全部加色发光层严守 Alpha 保护（blendSrcAlpha=Zero, blendDstAlpha=One）。
 */
import * as THREE from 'three';
import { clamp, configureAdditiveAlphaSafe } from './skyMath.js';
import { createStarFlashTexture, SKY_PALETTE } from './nprPipeline.js';

const MAX_BULLETS = 160;
const RIBBON_TRACKS = 14;
const RIBBON_SEGS = 34;
const MAX_SPARKS = 120;

export function createVfxAndWeapons(gradientTex) {
  const group = new THREE.Group();
  const disposables = [];
  const warmupObjects = [];

  // 1. 双/四联曳光机炮弹丸对象池（拉伸八面体 + 保 Alpha 加色发光）
  const bulletGeo = new THREE.OctahedronGeometry(0.16, 0);
  bulletGeo.scale(0.85, 0.85, 9.5);
  const bulletMat = configureAdditiveAlphaSafe(
    new THREE.MeshBasicMaterial({ color: '#ffffff', opacity: 0.96 }),
  );
  const bulletInst = new THREE.InstancedMesh(bulletGeo, bulletMat, MAX_BULLETS);
  bulletInst.frustumCulled = false;
  bulletInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  bulletInst.renderOrder = 6;
  disposables.push(bulletGeo, bulletMat, bulletInst);
  group.add(bulletInst);
  warmupObjects.push(bulletInst);

  const bullets = [];
  const playerBulletCol = new THREE.Color('#ffe070');
  const enemyBulletCol = new THREE.Color('#ff5e3a');
  for (let i = 0; i < MAX_BULLETS; i++) {
    bullets.push({
      active: false,
      fromPlayer: true,
      pos: new THREE.Vector3(0, -9999, 0),
      vel: new THREE.Vector3(),
      damage: 14,
      life: 0,
      maxLife: 1.5,
    });
    bulletInst.setColorAt(i, playerBulletCol);
  }
  if (bulletInst.instanceColor) bulletInst.instanceColor.needsUpdate = true;

  // 2. 连续三角条带翼尖拉烟（玩家 2 轨 + 敌机 12 轨，按 dt 指数自然衰减兼容 240Hz）
  const ribbonTracks = [];
  const vertsPerTrack = RIBBON_SEGS * 2;
  const trisPerTrack = (RIBBON_SEGS - 1) * 2;
  const totalVerts = RIBBON_TRACKS * vertsPerTrack;
  const totalIdx = RIBBON_TRACKS * trisPerTrack * 3;
  const ribbonPositions = new Float32Array(totalVerts * 3);
  const ribbonColors = new Float32Array(totalVerts * 4);
  const ribbonIndices = new Uint16Array(totalIdx);

  for (let t = 0; t < RIBBON_TRACKS; t++) {
    const baseV = t * vertsPerTrack;
    let ii = t * trisPerTrack * 3;
    for (let s = 0; s < RIBBON_SEGS - 1; s++) {
      const a = baseV + s * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      ribbonIndices[ii++] = a;
      ribbonIndices[ii++] = c;
      ribbonIndices[ii++] = b;
      ribbonIndices[ii++] = b;
      ribbonIndices[ii++] = c;
      ribbonIndices[ii++] = d;
    }
    const pts = [];
    for (let s = 0; s < RIBBON_SEGS; s++) {
      pts.push({ x: 0, y: -9999, z: 0, age: 99, rx: 1, ry: 0, rz: 0 });
    }
    ribbonTracks.push({
      pts,
      head: 0,
      active: false,
      sampleAccum: 0,
      r: 1.0,
      g: 0.99,
      b: 0.94,
      width: 0.24,
      maxAge: 0.9,
    });
  }

  const ribbonGeo = new THREE.BufferGeometry();
  const ribbonPosAttr = new THREE.BufferAttribute(ribbonPositions, 3);
  const ribbonColAttr = new THREE.BufferAttribute(ribbonColors, 4);
  ribbonPosAttr.setUsage(THREE.DynamicDrawUsage);
  ribbonColAttr.setUsage(THREE.DynamicDrawUsage);
  ribbonGeo.setAttribute('position', ribbonPosAttr);
  ribbonGeo.setAttribute('color', ribbonColAttr);
  ribbonGeo.setIndex(new THREE.BufferAttribute(ribbonIndices, 1));

  const ribbonMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec4 color;
      varying vec4 vCol;
      void main() {
        vCol = color;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec4 vCol;
      void main() {
        if (vCol.a < 0.01) discard;
        gl_FragColor = vCol;
      }
    `,
  });
  const ribbonMesh = new THREE.Mesh(ribbonGeo, ribbonMat);
  ribbonMesh.frustumCulled = false;
  ribbonMesh.renderOrder = 5;
  disposables.push(ribbonGeo, ribbonMat);
  group.add(ribbonMesh);
  warmupObjects.push(ribbonMesh);

  // 3. 枪口火光与命中火星对象池（保 Alpha 加色星芒贴图）
  const starTex = createStarFlashTexture(128);
  const sparkGeo = new THREE.PlaneGeometry(1.0, 1.0);
  const sparkMat = configureAdditiveAlphaSafe(
    new THREE.MeshBasicMaterial({ map: starTex, color: '#ffffff', opacity: 0.92, side: THREE.DoubleSide }),
  );
  const sparkInst = new THREE.InstancedMesh(sparkGeo, sparkMat, MAX_SPARKS);
  sparkInst.frustumCulled = false;
  sparkInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  sparkInst.renderOrder = 8;
  disposables.push(starTex, sparkGeo, sparkMat, sparkInst);
  group.add(sparkInst);
  warmupObjects.push(sparkInst);

  const sparks = [];
  const defaultSparkCol = new THREE.Color('#ffe070');
  for (let i = 0; i < MAX_SPARKS; i++) {
    sparks.push({
      active: false,
      pos: new THREE.Vector3(0, -9999, 0),
      vel: new THREE.Vector3(),
      scale: 1,
      life: 0,
      maxLife: 0.2,
    });
    sparkInst.setColorAt(i, defaultSparkCol);
  }
  if (sparkInst.instanceColor) sparkInst.instanceColor.needsUpdate = true;

  // 4. 核心记忆点：涡轮加力 3 段金色速度弧（贴随玩家机尾）
  const boostArcGroup = new THREE.Group();
  const boostArcs = [];
  for (let i = 0; i < 3; i++) {
    const arcGeo = new THREE.TorusGeometry(1.45 + i * 0.45, 0.045, 6, 20, Math.PI * 0.65);
    const arcMat = configureAdditiveAlphaSafe(
      new THREE.MeshBasicMaterial({ color: SKY_PALETTE.brassBright, opacity: 0.65 }),
    );
    const mesh = new THREE.Mesh(arcGeo, arcMat);
    mesh.position.z = 1.6 + i * 1.35;
    mesh.rotation.z = i * 2.1;
    mesh.renderOrder = 7;
    boostArcGroup.add(mesh);
    boostArcs.push({ mesh, mat: arcMat, baseZ: 1.6 + i * 1.35, phase: i * 0.33 });
    disposables.push(arcGeo, arcMat);
  }
  boostArcGroup.visible = false;
  group.add(boostArcGroup);
  warmupObjects.push(boostArcGroup);

  // 玩家机炮过热与冷却状态
  const gunState = {
    heat: 0,
    overheated: false,
    overheatLock: 0,
    fireTimer: 0,
  };

  const _dummy = new THREE.Object3D();
  const _dir = new THREE.Vector3();
  const _worldBarrel = new THREE.Vector3();
  const _colorTmp = new THREE.Color();
  const _zAxis = new THREE.Vector3(0, 0, -1);

  function spawnSpark(x, y, z, vx, vy, vz, scale, maxLife, colorHex = '#ffe278') {
    for (let i = 0; i < MAX_SPARKS; i++) {
      const s = sparks[i];
      if (!s.active) {
        s.active = true;
        s.pos.set(x, y, z);
        s.vel.set(vx, vy, vz);
        s.scale = scale;
        s.life = 0;
        s.maxLife = maxLife;
        _colorTmp.set(colorHex);
        sparkInst.setColorAt(i, _colorTmp);
        if (sparkInst.instanceColor) sparkInst.instanceColor.needsUpdate = true;
        return;
      }
    }
  }

  function spawnBullet(pos, dir, speed, damage, fromPlayer = true) {
    for (let i = 0; i < MAX_BULLETS; i++) {
      const b = bullets[i];
      if (!b.active) {
        b.active = true;
        b.fromPlayer = fromPlayer;
        b.pos.copy(pos);
        b.vel.copy(dir).normalize().multiplyScalar(speed);
        b.damage = damage;
        b.life = 0;
        b.maxLife = fromPlayer ? 1.45 : 2.1;
        bulletInst.setColorAt(i, fromPlayer ? playerBulletCol : enemyBulletCol);
        if (bulletInst.instanceColor) bulletInst.instanceColor.needsUpdate = true;
        return true;
      }
    }
    return false;
  }

  /** 尝试发射玩家机炮（自动按机型双联/四联炮管轮发或齐射，带指数过热护栏） */
  function tryFirePlayerGun(dt, firing, flightState, planeCfg, emitEvent) {
    if (gunState.fireTimer > 0) gunState.fireTimer = Math.max(0, gunState.fireTimer - dt);

    if (gunState.overheated) {
      gunState.overheatLock -= dt;
      gunState.heat = Math.max(0, gunState.heat - dt * 0.62);
      if (gunState.overheatLock <= 0 && gunState.heat <= 0.15) {
        gunState.overheated = false;
      }
      return false;
    }

    if (!firing) {
      gunState.heat = Math.max(0, gunState.heat * Math.exp(-1.45 * dt) - 0.1 * dt);
      return false;
    }

    if (gunState.fireTimer > 0) return false;

    gunState.fireTimer = planeCfg.gunCooldown;
    gunState.heat = Math.min(1.0, gunState.heat + planeCfg.gunHeatPerShot);
    if (gunState.heat >= 1.0) {
      gunState.overheated = true;
      gunState.overheatLock = 1.5;
    }

    const bulletSpeed = flightState.speed + 185;
    for (let i = 0; i < planeCfg.gunBarrels.length; i++) {
      const off = planeCfg.gunBarrels[i];
      _worldBarrel.set(off[0], off[1], off[2]).applyQuaternion(flightState.quat).add(flightState.pos);
      spawnBullet(_worldBarrel, flightState.forward, bulletSpeed, planeCfg.gunDamage, true);
      spawnSpark(
        _worldBarrel.x,
        _worldBarrel.y,
        _worldBarrel.z,
        flightState.vel.x,
        flightState.vel.y,
        flightState.vel.z,
        0.72,
        0.055,
        '#fff2b4',
      );
    }
    if (emitEvent) emitEvent('gun_fire', { heat: gunState.heat });
    return true;
  }

  /** 向指定编号拉烟轨追加一个最新翼尖采样点（按 0.025s 固定间隔推进，兼容 240Hz） */
  function pushRibbonSample(trackIdx, dt, x, y, z, rx, ry, rz, colorRGB, width = 0.24, maxAge = 0.85) {
    if (trackIdx < 0 || trackIdx >= RIBBON_TRACKS) return;
    const tr = ribbonTracks[trackIdx];
    tr.active = true;
    tr.r = colorRGB[0];
    tr.g = colorRGB[1];
    tr.b = colorRGB[2];
    tr.width = width;
    tr.maxAge = maxAge;
    tr.sampleAccum += dt;
    if (tr.sampleAccum >= 0.024) {
      tr.sampleAccum -= 0.024;
      tr.head = (tr.head + 1) % RIBBON_SEGS;
      const pt = tr.pts[tr.head];
      pt.x = x;
      pt.y = y;
      pt.z = z;
      pt.rx = rx;
      pt.ry = ry;
      pt.rz = rz;
      pt.age = 0;
    } else {
      const pt = tr.pts[tr.head];
      pt.x = x;
      pt.y = y;
      pt.z = z;
      pt.rx = rx;
      pt.ry = ry;
      pt.rz = rz;
    }
  }

  function clearRibbonTrack(trackIdx) {
    if (trackIdx < 0 || trackIdx >= RIBBON_TRACKS) return;
    const tr = ribbonTracks[trackIdx];
    tr.active = false;
    tr.sampleAccum = 0;
    for (let s = 0; s < RIBBON_SEGS; s++) {
      tr.pts[s].age = 99;
      tr.pts[s].y = -9999;
    }
  }

  function stepFixed(dt, hitTestCallback) {
    // 1. 弹丸飞行与碰撞检测
    for (let i = 0; i < MAX_BULLETS; i++) {
      const b = bullets[i];
      if (!b.active) continue;
      b.life += dt;
      if (b.life >= b.maxLife || b.pos.y <= 0.2) {
        b.active = false;
        continue;
      }
      b.pos.addScaledVector(b.vel, dt);
      if (hitTestCallback && hitTestCallback(b)) {
        b.active = false;
      }
    }

    // 2. 火星更新
    for (let i = 0; i < MAX_SPARKS; i++) {
      const s = sparks[i];
      if (!s.active) continue;
      s.life += dt;
      if (s.life >= s.maxLife) {
        s.active = false;
        continue;
      }
      s.pos.addScaledVector(s.vel, dt);
    }

    // 3. 翼尖拉烟按 dt 均匀老化
    for (let t = 0; t < RIBBON_TRACKS; t++) {
      const tr = ribbonTracks[t];
      for (let s = 0; s < RIBBON_SEGS; s++) {
        if (tr.pts[s].age < 50) tr.pts[s].age += dt;
      }
    }
  }

  function syncVisuals(elapsed, camera, flightState) {
    // 同步机炮弹丸实例矩阵
    for (let i = 0; i < MAX_BULLETS; i++) {
      const b = bullets[i];
      if (!b.active) {
        _dummy.position.set(0, -9999, 0);
        _dummy.scale.setScalar(0.001);
      } else {
        _dummy.position.copy(b.pos);
        _dir.copy(b.vel).normalize();
        _dummy.quaternion.setFromUnitVectors(_zAxis, _dir);
        _dummy.scale.setScalar(1.0);
      }
      _dummy.updateMatrix();
      bulletInst.setMatrixAt(i, _dummy.matrix);
    }
    bulletInst.instanceMatrix.needsUpdate = true;

    // 同步枪口火光/火星广告牌矩阵
    for (let i = 0; i < MAX_SPARKS; i++) {
      const s = sparks[i];
      if (!s.active) {
        _dummy.position.set(0, -9999, 0);
        _dummy.scale.setScalar(0.001);
      } else {
        const u = s.life / s.maxLife;
        const sc = s.scale * (1.0 - u * 0.72);
        _dummy.position.copy(s.pos);
        _dummy.quaternion.copy(camera.quaternion);
        _dummy.scale.setScalar(Math.max(0.001, sc));
      }
      _dummy.updateMatrix();
      sparkInst.setMatrixAt(i, _dummy.matrix);
    }
    sparkInst.instanceMatrix.needsUpdate = true;

    // 重建连续翼尖拉烟条带顶点缓冲
    for (let t = 0; t < RIBBON_TRACKS; t++) {
      const tr = ribbonTracks[t];
      const baseV = t * vertsPerTrack;
      for (let s = 0; s < RIBBON_SEGS; s++) {
        const idx = (tr.head - s + RIBBON_SEGS) % RIBBON_SEGS;
        const pt = tr.pts[idx];
        const ageRatio = clamp(pt.age / tr.maxAge, 0, 1);
        const alpha = pt.age < tr.maxAge ? (1.0 - ageRatio) * (1.0 - ageRatio) * 0.62 : 0.0;
        const halfW = tr.width * (1.0 - ageRatio * 0.55) * (alpha > 0.005 ? 1 : 0);
        const vL = (baseV + s * 2) * 3;
        const vR = vL + 3;
        const cL = (baseV + s * 2) * 4;
        const cR = cL + 4;

        ribbonPositions[vL] = pt.x - pt.rx * halfW;
        ribbonPositions[vL + 1] = pt.y - pt.ry * halfW;
        ribbonPositions[vL + 2] = pt.z - pt.rz * halfW;
        ribbonPositions[vR] = pt.x + pt.rx * halfW;
        ribbonPositions[vR + 1] = pt.y + pt.ry * halfW;
        ribbonPositions[vR + 2] = pt.z + pt.rz * halfW;

        ribbonColors[cL] = tr.r;
        ribbonColors[cL + 1] = tr.g;
        ribbonColors[cL + 2] = tr.b;
        ribbonColors[cL + 3] = alpha;
        ribbonColors[cR] = tr.r;
        ribbonColors[cR + 1] = tr.g;
        ribbonColors[cR + 2] = tr.b;
        ribbonColors[cR + 3] = alpha;
      }
    }
    ribbonPosAttr.needsUpdate = true;
    ribbonColAttr.needsUpdate = true;

    // 同步涡轮加力 3 段金色速度弧
    if (flightState && flightState.boostBlend > 0.06) {
      boostArcGroup.visible = true;
      boostArcGroup.position.copy(flightState.pos);
      boostArcGroup.quaternion.copy(flightState.quat);
      for (let i = 0; i < boostArcs.length; i++) {
        const a = boostArcs[i];
        const cycle = (elapsed * 3.8 + a.phase) % 1.0;
        a.mesh.position.z = 1.2 + cycle * 4.5;
        a.mesh.rotation.z = elapsed * (5.2 + i * 1.4) + i * 2.1;
        a.mesh.scale.setScalar(0.85 + cycle * 0.65);
        a.mat.opacity = Math.sin(cycle * Math.PI) * 0.72 * flightState.boostBlend;
      }
    } else {
      boostArcGroup.visible = false;
    }
  }

  function reset() {
    gunState.heat = 0;
    gunState.overheated = false;
    gunState.overheatLock = 0;
    gunState.fireTimer = 0;
    for (let i = 0; i < MAX_BULLETS; i++) bullets[i].active = false;
    for (let i = 0; i < MAX_SPARKS; i++) sparks[i].active = false;
    for (let t = 0; t < RIBBON_TRACKS; t++) clearRibbonTrack(t);
    boostArcGroup.visible = false;
  }

  function dispose() {
    for (const d of disposables) d.dispose();
  }

  return {
    group,
    warmupObjects,
    bullets,
    gunState,
    spawnBullet,
    spawnSpark,
    tryFirePlayerGun,
    pushRibbonSample,
    clearRibbonTrack,
    stepFixed,
    syncVisuals,
    reset,
    dispose,
  };
}
