/**
 * L2 定长武器弹幕、红外比例导引飞弹、三段赛璐璐近距淡出烟雾、4 层硬切漫画爆炸与锥形拉烟对象池
 * 职责边界：全部动态 InstancedMesh 关闭误视锥剔除并纳入 dispose() 统一释放；热循环零堆分配；
 * 翼尖拉烟首次激活自动全槽填平起点并坍缩过期尾端，彻底消除万米破面尖刺；全部加色层严守 Alpha 保护。
 */
import * as THREE from 'three';
import {
  clamp,
  computeProportionalNavAccel,
  configureAdditiveAlphaSafe,
  createRng,
} from './skyMath.js';
import {
  attachOutlineNormals,
  createCelFireballMaterial,
  createCelSmokeMaterial,
  createCelSmokeTexture,
  createCelToonMaterial,
  createInkOutlineMaterial,
  createStarFlashTexture,
  mergeStaticParts,
  SKY_PALETTE,
  weldSmoothNormalsPreserveUv,
} from './nprPipeline.js';

const MAX_BULLETS = 160;
const MAX_MISSILES = 32;
const MAX_FLASHES = 24;
const MAX_FIREBALLS = 36;
const MAX_SMOKE = 260;
const MAX_SPARKS = 140;
const MAX_DEBRIS = 72;
const MAX_FLAK = 28;
const MAX_PICKUPS = 16;
const RIBBON_TRACKS = 14;
const RIBBON_SEGS = 34;

export function createVfxAndWeapons(celUniforms) {
  const group = new THREE.Group();
  const disposables = [];
  const warmupObjects = [];
  const rng = createRng(122199);

  // 1. 曳光机炮弹丸对象池（保 Alpha 加色）
  const bulletGeo = new THREE.OctahedronGeometry(0.16, 0);
  bulletGeo.scale(0.85, 0.85, 9.5);
  const bulletMat = configureAdditiveAlphaSafe(
    new THREE.MeshBasicMaterial({ color: '#ffffff', opacity: 0.96, toneMapped: false }),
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

  // 2. 红外追踪飞弹 & 敌方追踪火箭弹体对象池（赛璐璐 Toon 合批）
  const _m = new THREE.Matrix4();
  const mBody = new THREE.CylinderGeometry(0.14, 0.14, 1.55, 8);
  mBody.rotateX(Math.PI / 2);
  const mNose = new THREE.ConeGeometry(0.15, 0.42, 8);
  mNose.rotateX(-Math.PI / 2);
  const mFin1 = new THREE.BoxGeometry(0.62, 0.05, 0.34);
  const mFin2 = new THREE.BoxGeometry(0.05, 0.62, 0.34);
  const missileGeo = mergeStaticParts([
    { geo: mBody, color: '#f2ead8' },
    { geo: mNose, matrix: _m.clone().makeTranslation(0, 0, -0.96), color: SKY_PALETTE.brassBright },
    { geo: mFin1, matrix: _m.clone().makeTranslation(0, 0, 0.58), color: SKY_PALETTE.kestrelRed },
    { geo: mFin2, matrix: _m.clone().makeTranslation(0, 0, 0.58), color: SKY_PALETTE.kestrelRed },
  ]);
  mBody.dispose();
  mNose.dispose();
  mFin1.dispose();
  mFin2.dispose();
  const missileMat = createCelToonMaterial('#ffffff', celUniforms, { vertexColors: true });
  const missileInst = new THREE.InstancedMesh(missileGeo, missileMat, MAX_MISSILES);
  missileInst.frustumCulled = false;
  missileInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  disposables.push(missileGeo, missileMat, missileInst);
  group.add(missileInst);
  warmupObjects.push(missileInst);

  const missiles = [];
  for (let i = 0; i < MAX_MISSILES; i++) {
    missiles.push({
      active: false,
      fromPlayer: true,
      pos: new THREE.Vector3(0, -9999, 0),
      vel: new THREE.Vector3(),
      speed: 96,
      maxTurnRate: 3.4,
      damage: 85,
      targetRef: null,
      life: 0,
      maxLife: 4.5,
      smokeAccum: 0,
    });
  }

  // 3. 锥形细翼尖拉烟条带（首次激活全槽铺平起点，过期尾端坍缩零面积防万米尖刺，按 dt 线性渐细渐隐）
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
      pts.push({ x: 0, y: 0, z: 0, age: 99, rx: 1, ry: 0, rz: 0 });
    }
    ribbonTracks.push({
      pts,
      head: 0,
      active: false,
      sampleAccum: 0,
      r: 1.0,
      g: 0.96,
      b: 0.88,
      width: 0.11,
      maxAge: 1.1,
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
    toneMapped: false,
    vertexShader: /* glsl */ `
      attribute vec4 color;
      varying vec4 vCol;
      varying float vViewDist;
      void main() {
        vCol = color;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDist = -mvPos.z;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec4 vCol;
      varying float vViewDist;
      void main() {
        // 距镜头 17.5m 起柔和消隐、6.5m 处完全消失，杜绝笔直翼尖线一直拉到画面底边
        float nearFade = smoothstep(6.5, 17.5, vViewDist);
        float a = vCol.a * nearFade;
        if (a < 0.01) discard;
        gl_FragColor = vec4(vCol.rgb, a);
      }
    `,
  });
  const ribbonMesh = new THREE.Mesh(ribbonGeo, ribbonMat);
  ribbonMesh.frustumCulled = false;
  ribbonMesh.renderOrder = 5;
  disposables.push(ribbonGeo, ribbonMat);
  group.add(ribbonMesh);
  warmupObjects.push(ribbonMesh);

  // 4. 爆炸第 1 层：白热 8 芒星爆闪（保 Alpha 加色）
  const starTex = createStarFlashTexture(128);
  const flashGeo = new THREE.PlaneGeometry(1.0, 1.0);
  const flashMat = configureAdditiveAlphaSafe(
    new THREE.MeshBasicMaterial({ map: starTex, color: '#fff2b0', opacity: 0.92, side: THREE.DoubleSide, toneMapped: false }),
  );
  const flashInst = new THREE.InstancedMesh(flashGeo, flashMat, MAX_FLASHES);
  flashInst.frustumCulled = false;
  flashInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  flashInst.renderOrder = 10;
  disposables.push(starTex, flashGeo, flashMat, flashInst);
  group.add(flashInst);
  warmupObjects.push(flashInst);

  const flashes = [];
  for (let i = 0; i < MAX_FLASHES; i++) {
    flashes.push({ active: false, pos: new THREE.Vector3(0, -9999, 0), scale: 1, rot: 0, life: 0, maxLife: 0.12 });
  }

  // 5. 爆炸第 2 层：三段硬切橙金赛璐璐火球（饱满 320 面球体，#FFF2B0 核心 / #FFB43A 中环 / #E0522A 外环）
  const fireballGeo = new THREE.IcosahedronGeometry(1.0, 2);
  const fbPos = fireballGeo.attributes.position;
  for (let i = 0; i < fbPos.count; i++) {
    const vx = fbPos.getX(i);
    const vy = fbPos.getY(i);
    const vz = fbPos.getZ(i);
    const bump = 1.0 + 0.11 * Math.sin(vx * 5.0 + vy * 4.5) * Math.cos(vz * 5.2);
    fbPos.setXYZ(i, vx * bump, vy * bump, vz * bump);
  }
  weldSmoothNormalsPreserveUv(fireballGeo);
  const fireballMat = createCelFireballMaterial(celUniforms);
  const fireballInst = new THREE.InstancedMesh(fireballGeo, fireballMat, MAX_FIREBALLS);
  fireballInst.frustumCulled = false;
  fireballInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  fireballInst.renderOrder = 9;
  disposables.push(fireballGeo, fireballMat, fireballInst);
  group.add(fireballInst);
  warmupObjects.push(fireballInst);

  const fireballs = [];
  const fireInitCol = new THREE.Color(0.25, 0, 0);
  for (let i = 0; i < MAX_FIREBALLS; i++) {
    fireballs.push({
      active: false,
      pos: new THREE.Vector3(0, -9999, 0),
      vel: new THREE.Vector3(),
      maxScale: 4,
      rot: 0,
      life: 0,
      maxLife: 0.4,
    });
    fireballInst.setColorAt(i, fireInitCol);
  }
  if (fireballInst.instanceColor) fireballInst.instanceColor.needsUpdate = true;

  // 6. 三段赛璐璐近距淡出烟雾池（导弹暖米尾烟 / Boss 三段损伤烟 / Flak 防空烟团，严禁描边与近景糊屏）
  const smokeTex = createCelSmokeTexture(128);
  const smokeGeo = new THREE.PlaneGeometry(1.0, 1.0);
  const smokeMat = createCelSmokeMaterial(smokeTex, celUniforms);
  const smokeInst = new THREE.InstancedMesh(smokeGeo, smokeMat, MAX_SMOKE);
  smokeInst.frustumCulled = false;
  smokeInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  smokeInst.renderOrder = 7;
  disposables.push(smokeTex, smokeGeo, smokeMat, smokeInst);
  group.add(smokeInst);
  warmupObjects.push(smokeInst);

  const smokes = [];
  const smokeColDefault = new THREE.Color('#f3e6cf');
  for (let i = 0; i < MAX_SMOKE; i++) {
    smokes.push({
      active: false,
      pos: new THREE.Vector3(0, -9999, 0),
      vel: new THREE.Vector3(),
      startScale: 0.5,
      endScale: 1.5,
      rot: 0,
      spin: 0,
      life: 0,
      maxLife: 1.0,
      startCol: smokeColDefault.clone(),
      endCol: smokeColDefault.clone(),
      colorShift: false,
    });
    smokeInst.setColorAt(i, smokeColDefault);
  }
  if (smokeInst.instanceColor) smokeInst.instanceColor.needsUpdate = true;
  let smokeCursor = 0;

  // 7. 枪口火光 / 命中火星 / Boss 电火花池（保 Alpha 加色）
  const sparkGeo = new THREE.PlaneGeometry(1.0, 1.0);
  const sparkMat = configureAdditiveAlphaSafe(
    new THREE.MeshBasicMaterial({ map: starTex, color: '#ffffff', opacity: 0.92, side: THREE.DoubleSide, toneMapped: false }),
  );
  const sparkInst = new THREE.InstancedMesh(sparkGeo, sparkMat, MAX_SPARKS);
  sparkInst.frustumCulled = false;
  sparkInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  sparkInst.renderOrder = 8;
  disposables.push(sparkGeo, sparkMat, sparkInst);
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

  // 8. 爆炸第 4 层：带墨线翻滚铆钉金属残骸片
  const debrisGeo = new THREE.BoxGeometry(0.85, 0.14, 0.56);
  attachOutlineNormals(debrisGeo);
  const debrisMat = createCelToonMaterial('#ffffff', celUniforms);
  const debrisInkMat = createInkOutlineMaterial('fighterSub');
  const debrisInst = new THREE.InstancedMesh(debrisGeo, debrisMat, MAX_DEBRIS);
  const debrisInkInst = new THREE.InstancedMesh(debrisGeo, debrisInkMat, MAX_DEBRIS);
  debrisInst.frustumCulled = false;
  debrisInkInst.frustumCulled = false;
  debrisInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  debrisInkInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  disposables.push(debrisGeo, debrisMat, debrisInkMat, debrisInst, debrisInkInst);
  group.add(debrisInst, debrisInkInst);
  warmupObjects.push(debrisInst, debrisInkInst);

  const debris = [];
  const debrisPalette = [
    new THREE.Color(SKY_PALETTE.kestrelRed),
    new THREE.Color(SKY_PALETTE.brassBright),
    new THREE.Color(SKY_PALETTE.bossArmor),
    new THREE.Color('#3a2a22'),
  ];
  for (let i = 0; i < MAX_DEBRIS; i++) {
    debris.push({
      active: false,
      pos: new THREE.Vector3(0, -9999, 0),
      vel: new THREE.Vector3(),
      rx: 0,
      ry: 0,
      rz: 0,
      vrx: 0,
      vry: 0,
      vrz: 0,
      scale: 1,
      life: 0,
      maxLife: 2.2,
    });
    debrisInst.setColorAt(i, debrisPalette[i % debrisPalette.length]);
  }
  if (debrisInst.instanceColor) debrisInst.instanceColor.needsUpdate = true;

  // 9. 空中补给包（绿色修复扳手 + 蓝能弹药包 + 保 Alpha 光环）
  const wShaft = new THREE.BoxGeometry(0.36, 1.5, 0.24);
  const wHead1 = new THREE.TorusGeometry(0.42, 0.14, 6, 12, Math.PI * 1.4);
  const wrenchGeo = mergeStaticParts([
    { geo: wShaft, color: '#38c864' },
    { geo: wHead1, matrix: _m.clone().makeTranslation(0, 0.85, 0), color: '#78f094' },
    { geo: wHead1, matrix: _m.clone().makeRotationZ(Math.PI).multiply(_m.clone().makeTranslation(0, 0.85, 0)), color: '#78f094' },
  ]);
  wShaft.dispose();
  wHead1.dispose();
  const ammoBox = new THREE.BoxGeometry(1.15, 0.82, 0.82);
  const ammoBand = new THREE.BoxGeometry(1.22, 0.22, 0.88);
  const ammoGeo = mergeStaticParts([
    { geo: ammoBox, color: '#3296f0' },
    { geo: ammoBand, color: SKY_PALETTE.brassBright },
  ]);
  ammoBox.dispose();
  ammoBand.dispose();

  const pickupToonMat = createCelToonMaterial('#ffffff', celUniforms, { vertexColors: true });
  const wrenchInst = new THREE.InstancedMesh(wrenchGeo, pickupToonMat, MAX_PICKUPS);
  const ammoInst = new THREE.InstancedMesh(ammoGeo, pickupToonMat, MAX_PICKUPS);
  const haloGeo = new THREE.RingGeometry(1.1, 1.55, 18);
  const haloMat = configureAdditiveAlphaSafe(
    new THREE.MeshBasicMaterial({ color: '#ffffff', opacity: 0.72, side: THREE.DoubleSide, toneMapped: false }),
  );
  const haloInst = new THREE.InstancedMesh(haloGeo, haloMat, MAX_PICKUPS);
  for (const inst of [wrenchInst, ammoInst, haloInst]) {
    inst.frustumCulled = false;
    inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }
  haloInst.renderOrder = 8;
  disposables.push(wrenchGeo, ammoGeo, pickupToonMat, wrenchInst, ammoInst, haloGeo, haloMat, haloInst);
  group.add(wrenchInst, ammoInst, haloInst);
  warmupObjects.push(wrenchInst, ammoInst, haloInst);

  const pickups = [];
  const colRepair = new THREE.Color('#4cf078');
  const colAmmo = new THREE.Color('#4cb4ff');
  for (let i = 0; i < MAX_PICKUPS; i++) {
    pickups.push({
      active: false,
      kind: 'repair',
      pos: new THREE.Vector3(0, -9999, 0),
      life: 0,
      maxLife: 18.0,
      bobPhase: i * 1.1,
    });
    haloInst.setColorAt(i, colRepair);
  }
  if (haloInst.instanceColor) haloInst.instanceColor.needsUpdate = true;

  // 10. Boss 高炮 Flak 爆团池
  const flaks = [];
  for (let i = 0; i < MAX_FLAK; i++) {
    flaks.push({
      active: false,
      pos: new THREE.Vector3(),
      radius: 4.8,
      life: 0,
      detonated: false,
      fuse: 0.42,
      damagedPlayer: false,
    });
  }

  // 11. 涡轮加力明快黄铜金色速度弧（仅强加力态显现，彻底杜绝平时周身浊灰圈）
  const boostArcGroup = new THREE.Group();
  const boostArcs = [];
  for (let i = 0; i < 3; i++) {
    const arcGeo = new THREE.TorusGeometry(1.35 + i * 0.42, 0.042, 6, 20, Math.PI * 0.58);
    const arcMat = configureAdditiveAlphaSafe(
      new THREE.MeshBasicMaterial({ color: '#ffd96a', opacity: 0.78, toneMapped: false }),
    );
    const mesh = new THREE.Mesh(arcGeo, arcMat);
    mesh.position.z = 1.4 + i * 1.25;
    mesh.rotation.z = i * 2.1;
    mesh.renderOrder = 7;
    boostArcGroup.add(mesh);
    boostArcs.push({ mesh, mat: arcMat, phase: i * 0.33 });
    disposables.push(arcGeo, arcMat);
  }
  boostArcGroup.visible = false;
  group.add(boostArcGroup);
  warmupObjects.push(boostArcGroup);

  const gunState = {
    heat: 0,
    overheated: false,
    overheatLock: 0,
    fireTimer: 0,
    missilesLeft: 6,
    maxMissiles: 6,
    missileRegenTimer: 0,
  };

  const _dummy = new THREE.Object3D();
  const _dir = new THREE.Vector3();
  const _worldBarrel = new THREE.Vector3();
  const _colorTmp = new THREE.Color();
  const _zAxis = new THREE.Vector3(0, 0, -1);
  const _accel = new THREE.Vector3();
  const _desiredDir = new THREE.Vector3();
  const _tPos = new THREE.Vector3();
  const _tVel = new THREE.Vector3();

  function spawnSmoke(x, y, z, vx, vy, vz, startScale, endScale, maxLife, colorHex, endColorHex = null) {
    const idx = smokeCursor;
    smokeCursor = (smokeCursor + 1) % MAX_SMOKE;
    const sm = smokes[idx];
    sm.active = true;
    sm.pos.set(x, y, z);
    sm.vel.set(vx, vy, vz);
    sm.startScale = startScale;
    sm.endScale = endScale;
    sm.rot = rng() * Math.PI * 2;
    sm.spin = (rng() - 0.5) * 1.4;
    sm.life = 0;
    sm.maxLife = maxLife;
    sm.startCol.set(colorHex);
    if (endColorHex) {
      sm.endCol.set(endColorHex);
      sm.colorShift = true;
    } else {
      sm.endCol.copy(sm.startCol);
      sm.colorShift = false;
    }
    smokeInst.setColorAt(idx, sm.startCol);
    if (smokeInst.instanceColor) smokeInst.instanceColor.needsUpdate = true;
  }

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
        b.maxLife = fromPlayer ? 1.45 : 2.15;
        bulletInst.setColorAt(i, fromPlayer ? playerBulletCol : enemyBulletCol);
        if (bulletInst.instanceColor) bulletInst.instanceColor.needsUpdate = true;
        return true;
      }
    }
    return false;
  }

  function spawnMissile(pos, initDir, targetRef, fromPlayer = true, sideOffset = 0) {
    for (let i = 0; i < MAX_MISSILES; i++) {
      const ms = missiles[i];
      if (!ms.active) {
        ms.active = true;
        ms.fromPlayer = fromPlayer;
        ms.pos.copy(pos);
        const spd = fromPlayer ? 98 : 66;
        ms.speed = spd;
        ms.maxTurnRate = fromPlayer ? 3.5 : 1.95;
        ms.damage = fromPlayer ? 95 : 22;
        ms.targetRef = targetRef;
        ms.life = 0;
        ms.maxLife = fromPlayer ? 4.4 : 4.2;
        ms.smokeAccum = 0;
        ms.vel.copy(initDir).normalize().multiplyScalar(spd * 0.65);
        ms.vel.y -= 5.2;
        ms.vel.x += sideOffset * 8.5;
        return true;
      }
    }
    return false;
  }

  function breakEnemyMissileLocks() {
    let broken = 0;
    for (let i = 0; i < MAX_MISSILES; i++) {
      const ms = missiles[i];
      if (ms.active && !ms.fromPlayer && ms.targetRef) {
        ms.targetRef = null;
        broken += 1;
      }
    }
    return broken;
  }

  function hasIncomingEnemyMissile() {
    for (let i = 0; i < MAX_MISSILES; i++) {
      const ms = missiles[i];
      if (ms.active && !ms.fromPlayer && ms.targetRef) return true;
    }
    return false;
  }

  /** 引爆 4 层硬切漫画爆炸（#FFF2B0 核心 → #FFB43A/#E0522A 三段火球 → #6B5648/#4A3A32 棕烟环 → 墨线残骸） */
  function spawnExplosion(pos, scale = 1.0, stageAtmosphere = null, emitEvent = null) {
    for (let i = 0; i < MAX_FLASHES; i++) {
      if (!flashes[i].active) {
        flashes[i].active = true;
        flashes[i].pos.copy(pos);
        flashes[i].scale = 5.6 * scale;
        flashes[i].rot = rng() * Math.PI * 2;
        flashes[i].life = 0;
        flashes[i].maxLife = 0.12;
        break;
      }
    }

    const fbCount = scale > 1.3 ? 3 : 2;
    let placed = 0;
    for (let i = 0; i < MAX_FIREBALLS && placed < fbCount; i++) {
      const fb = fireballs[i];
      if (!fb.active) {
        fb.active = true;
        fb.pos.set(
          pos.x + (placed === 0 ? 0 : (rng() - 0.5) * 2.0 * scale),
          pos.y + (placed === 0 ? 0 : (rng() - 0.5) * 1.6 * scale),
          pos.z + (placed === 0 ? 0 : (rng() - 0.5) * 2.0 * scale),
        );
        fb.vel.set((rng() - 0.5) * 5.5, 2.2 + rng() * 3.5, (rng() - 0.5) * 5.5);
        fb.maxScale = (placed === 0 ? 3.1 : 2.0) * scale;
        fb.rot = rng() * Math.PI * 2;
        fb.life = 0;
        fb.maxLife = 0.36 + rng() * 0.12;
        placed += 1;
      }
    }

    const ringCount = Math.round(clamp(7 * scale, 6, 12));
    // 暖紫灰爆炸烟团（#5E4E56 / #4A3A40 / #382B32），避免晴空下纯中性黑过重
    const smokeShades = ['#5e4e56', '#4a3a40', '#382b32'];
    for (let k = 0; k < ringCount; k++) {
      const a = (k / ringCount) * Math.PI * 2 + rng() * 0.4;
      const elev = (rng() - 0.45) * 0.9;
      const spd = (5.0 + rng() * 6.5) * scale;
      spawnSmoke(
        pos.x + Math.cos(a) * 0.8 * scale,
        pos.y + (rng() - 0.5) * 0.8 * scale,
        pos.z + Math.sin(a) * 0.8 * scale,
        Math.cos(a) * spd,
        elev * spd + 2.0,
        Math.sin(a) * spd,
        1.2 * scale,
        (3.4 + rng() * 1.4) * scale,
        0.95 + rng() * 0.4,
        smokeShades[k % smokeShades.length],
      );
    }

    const debCount = Math.round(clamp(6 * scale, 5, 11));
    let spawnedD = 0;
    for (let i = 0; i < MAX_DEBRIS && spawnedD < debCount; i++) {
      const d = debris[i];
      if (!d.active) {
        d.active = true;
        d.pos.copy(pos);
        const a = rng() * Math.PI * 2;
        const spd = (10 + rng() * 15) * Math.sqrt(scale);
        d.vel.set(Math.cos(a) * spd, 4 + rng() * 11, Math.sin(a) * spd);
        d.rx = rng() * Math.PI;
        d.ry = rng() * Math.PI;
        d.rz = rng() * Math.PI;
        d.vrx = (rng() - 0.5) * 12;
        d.vry = (rng() - 0.5) * 12;
        d.vrz = (rng() - 0.5) * 12;
        d.scale = (0.75 + rng() * 0.6) * Math.sqrt(scale);
        d.life = 0;
        d.maxLife = 1.6 + rng() * 0.8;
        spawnedD += 1;
      }
    }

    for (let k = 0; k < 5; k++) {
      spawnSpark(
        pos.x,
        pos.y,
        pos.z,
        (rng() - 0.5) * 24 * scale,
        (rng() - 0.3) * 20 * scale,
        (rng() - 0.5) * 24 * scale,
        1.5 * scale,
        0.26 + rng() * 0.14,
        k % 2 === 0 ? '#fff2b0' : '#ffb43a',
      );
    }

    if (stageAtmosphere) stageAtmosphere.triggerExplosionFlash(pos.x, pos.y, pos.z, scale);
    if (emitEvent) emitEvent('explosion', { pos, scale });
  }

  function spawnFlakCloud(pos, radius = 5.2) {
    for (let i = 0; i < MAX_FLAK; i++) {
      const f = flaks[i];
      if (!f.active) {
        f.active = true;
        f.pos.copy(pos);
        f.radius = radius;
        f.life = 0;
        f.fuse = 0.38;
        f.detonated = false;
        f.damagedPlayer = false;
        spawnSpark(pos.x, pos.y, pos.z, 0, 0, 0, 2.2, 0.35, '#ff8e24');
        return true;
      }
    }
    return false;
  }

  function spawnPickup(pos, kind) {
    for (let i = 0; i < MAX_PICKUPS; i++) {
      const p = pickups[i];
      if (!p.active) {
        p.active = true;
        p.kind = kind;
        p.pos.copy(pos);
        p.life = 0;
        p.maxLife = 18.0;
        haloInst.setColorAt(i, kind === 'repair' ? colRepair : colAmmo);
        if (haloInst.instanceColor) haloInst.instanceColor.needsUpdate = true;
        return true;
      }
    }
    return false;
  }

  function tryFirePlayerGun(dt, firing, flightState, planeCfg, emitEvent) {
    if (gunState.fireTimer > 0) gunState.fireTimer = Math.max(0, gunState.fireTimer - dt);

    if (gunState.missilesLeft < gunState.maxMissiles) {
      gunState.missileRegenTimer += dt;
      if (gunState.missileRegenTimer >= 5.5) {
        gunState.missileRegenTimer = 0;
        gunState.missilesLeft += 1;
      }
    }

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

  function firePlayerMissileVolley(flightState, planeCfg, primaryTarget, secondaryTargets, emitEvent) {
    if (gunState.missilesLeft <= 0) return false;
    const volley = Math.min(planeCfg.missileVolley, gunState.missilesLeft);
    gunState.missilesLeft -= volley;
    for (let v = 0; v < volley; v++) {
      const side = volley === 1 ? 0 : (v / (volley - 1) - 0.5) * 2.0;
      const target = primaryTarget ? (v === 0 ? primaryTarget : secondaryTargets[v - 1] || primaryTarget) : null;
      _worldBarrel
        .set(side * 1.15, -0.38, -0.4)
        .applyQuaternion(flightState.quat)
        .add(flightState.pos);
      spawnMissile(_worldBarrel, flightState.forward, target, true, side);
    }
    if (emitEvent) emitEvent('missile_launch', { volley });
    return true;
  }

  /** 追加翼尖锥形拉烟采样（首次激活铺平全槽起点，根治首秒指向海底的破面长三角） */
  function pushRibbonSample(trackIdx, dt, x, y, z, rx, ry, rz, colorRGB, width = 0.11, maxAge = 1.1) {
    if (trackIdx < 0 || trackIdx >= RIBBON_TRACKS) return;
    const tr = ribbonTracks[trackIdx];
    tr.r = colorRGB[0];
    tr.g = colorRGB[1];
    tr.b = colorRGB[2];
    tr.width = width;
    tr.maxAge = maxAge;

    if (!tr.active) {
      tr.active = true;
      tr.head = 0;
      tr.sampleAccum = 0;
      for (let s = 0; s < RIBBON_SEGS; s++) {
        const pt = tr.pts[s];
        pt.x = x;
        pt.y = y;
        pt.z = z;
        pt.rx = rx;
        pt.ry = ry;
        pt.rz = rz;
        pt.age = s === 0 ? 0 : 99;
      }
      return;
    }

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
    tr.head = 0;
    tr.sampleAccum = 0;
    for (let s = 0; s < RIBBON_SEGS; s++) {
      tr.pts[s].age = 99;
      tr.pts[s].x = 0;
      tr.pts[s].y = 0;
      tr.pts[s].z = 0;
    }
  }

  function stepFixed(dt, callbacks) {
    const { onBulletHit, onMissileHit, onFlakPlayerHit, onPickupCollected, resolveTarget, stageAtmosphere, emitEvent, playerPos } =
      callbacks || {};

    for (let i = 0; i < MAX_BULLETS; i++) {
      const b = bullets[i];
      if (!b.active) continue;
      b.life += dt;
      if (b.life >= b.maxLife || b.pos.y <= 0.2) {
        b.active = false;
        continue;
      }
      b.pos.addScaledVector(b.vel, dt);
      if (onBulletHit && onBulletHit(b)) {
        b.active = false;
      }
    }

    for (let i = 0; i < MAX_MISSILES; i++) {
      const ms = missiles[i];
      if (!ms.active) continue;
      ms.life += dt;
      if (ms.life >= ms.maxLife || ms.pos.y <= 0.4) {
        if (ms.pos.y <= 0.4) spawnExplosion(ms.pos, 0.75, stageAtmosphere, emitEvent);
        ms.active = false;
        continue;
      }

      if (ms.life > 0.12 && ms.targetRef && resolveTarget && resolveTarget(ms.targetRef, _tPos, _tVel)) {
        computeProportionalNavAccel(ms.pos, ms.vel, _tPos, _tVel, 4.2, 18.0, _accel);
        const curSpeed = Math.max(1, ms.vel.length());
        const nextSpeed = Math.min(ms.speed, curSpeed + 140 * dt);
        _desiredDir.copy(ms.vel).addScaledVector(_accel, dt).normalize();
        _dir.copy(ms.vel).normalize();
        const maxTurn = ms.maxTurnRate * dt;
        const dot = clamp(_dir.dot(_desiredDir), -1, 1);
        const ang = Math.acos(dot);
        if (ang > maxTurn && ang > 1e-4) {
          _dir.lerp(_desiredDir, maxTurn / ang).normalize();
        } else {
          _dir.copy(_desiredDir);
        }
        ms.vel.copy(_dir).multiplyScalar(nextSpeed);
      } else {
        const curSpeed = Math.max(1, ms.vel.length());
        const nextSpeed = Math.min(ms.speed, curSpeed + 120 * dt);
        ms.vel.normalize().multiplyScalar(nextSpeed);
      }

      ms.pos.addScaledVector(ms.vel, dt);

      // 加密连续三段导弹卷烟（2x 频次、0.52→1.62 膨胀、米白→灰褐自然过渡）
      ms.smokeAccum += dt;
      if (ms.smokeAccum >= 0.015) {
        ms.smokeAccum -= 0.015;
        spawnSmoke(
          ms.pos.x,
          ms.pos.y,
          ms.pos.z,
          (rng() - 0.5) * 1.2,
          0.45,
          (rng() - 0.5) * 1.2,
          0.52,
          1.62,
          1.05,
          ms.fromPlayer ? '#f6eedc' : '#f0c4a8',
          ms.fromPlayer ? '#8e8276' : '#7a5c52',
        );
      }

      if (onMissileHit && onMissileHit(ms)) {
        spawnExplosion(ms.pos, ms.fromPlayer ? 1.15 : 0.9, stageAtmosphere, emitEvent);
        ms.active = false;
      }
    }

    for (let i = 0; i < MAX_FLAK; i++) {
      const f = flaks[i];
      if (!f.active) continue;
      f.life += dt;
      if (!f.detonated && f.life >= f.fuse) {
        f.detonated = true;
        spawnSpark(f.pos.x, f.pos.y, f.pos.z, 0, 0, 0, 4.4, 0.14, '#ffb43a');
        for (let k = 0; k < 5; k++) {
          spawnSmoke(
            f.pos.x + (rng() - 0.5) * 2.6,
            f.pos.y + (rng() - 0.5) * 2.2,
            f.pos.z + (rng() - 0.5) * 2.6,
            (rng() - 0.5) * 2.8,
            0.7,
            (rng() - 0.5) * 2.8,
            1.9,
            4.6,
            1.35,
            k === 0 ? '#4a3c34' : '#6c5a4e',
          );
        }
        if (emitEvent) emitEvent('flak_burst', { pos: f.pos });
      }
      if (f.detonated && !f.damagedPlayer && f.life <= f.fuse + 0.35 && playerPos) {
        if (f.pos.distanceToSquared(playerPos) <= f.radius * f.radius) {
          f.damagedPlayer = true;
          if (onFlakPlayerHit) onFlakPlayerHit(14, f.pos);
        }
      }
      if (f.life >= f.fuse + 0.5) {
        f.active = false;
      }
    }

    for (let i = 0; i < MAX_PICKUPS; i++) {
      const p = pickups[i];
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        continue;
      }
      if (playerPos) {
        const dSq = p.pos.distanceToSquared(playerPos);
        if (dSq < 18 * 18) p.pos.lerp(playerPos, clamp(dt * 4.5, 0, 1));
        if (dSq < 6.8 * 6.8) {
          p.active = false;
          if (p.kind === 'ammo') {
            gunState.missilesLeft = Math.min(gunState.maxMissiles, gunState.missilesLeft + 3);
            gunState.heat = 0;
            gunState.overheated = false;
          }
          if (onPickupCollected) onPickupCollected(p.kind, p.pos);
        }
      }
    }

    for (let i = 0; i < MAX_FLASHES; i++) {
      const fl = flashes[i];
      if (!fl.active) continue;
      fl.life += dt;
      if (fl.life >= fl.maxLife) fl.active = false;
    }
    for (let i = 0; i < MAX_FIREBALLS; i++) {
      const fb = fireballs[i];
      if (!fb.active) continue;
      fb.life += dt;
      if (fb.life >= fb.maxLife) {
        fb.active = false;
        continue;
      }
      fb.pos.addScaledVector(fb.vel, dt);
      fb.vel.multiplyScalar(Math.exp(-3.0 * dt));
    }
    for (let i = 0; i < MAX_SMOKE; i++) {
      const sm = smokes[i];
      if (!sm.active) continue;
      sm.life += dt;
      if (sm.life >= sm.maxLife) {
        sm.active = false;
        continue;
      }
      sm.pos.addScaledVector(sm.vel, dt);
      sm.vel.multiplyScalar(Math.exp(-2.2 * dt));
      sm.rot += sm.spin * dt;
    }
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
    for (let i = 0; i < MAX_DEBRIS; i++) {
      const d = debris[i];
      if (!d.active) continue;
      d.life += dt;
      if (d.life >= d.maxLife || d.pos.y <= 0.2) {
        d.active = false;
        continue;
      }
      d.vel.y -= 18.0 * dt;
      d.pos.addScaledVector(d.vel, dt);
      d.rx += d.vrx * dt;
      d.ry += d.vry * dt;
      d.rz += d.vrz * dt;
    }

    for (let t = 0; t < RIBBON_TRACKS; t++) {
      const tr = ribbonTracks[t];
      for (let s = 0; s < RIBBON_SEGS; s++) {
        if (tr.pts[s].age < 50) tr.pts[s].age += dt;
      }
    }
  }

  function syncVisuals(elapsed, camera, flightState) {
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

    for (let i = 0; i < MAX_MISSILES; i++) {
      const ms = missiles[i];
      if (!ms.active) {
        _dummy.position.set(0, -9999, 0);
        _dummy.scale.setScalar(0.001);
      } else {
        _dummy.position.copy(ms.pos);
        _dir.copy(ms.vel).normalize();
        _dummy.quaternion.setFromUnitVectors(_zAxis, _dir);
        _dummy.scale.setScalar(1.25);
      }
      _dummy.updateMatrix();
      missileInst.setMatrixAt(i, _dummy.matrix);
    }
    missileInst.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < MAX_FLASHES; i++) {
      const fl = flashes[i];
      if (!fl.active) {
        _dummy.position.set(0, -9999, 0);
        _dummy.scale.setScalar(0.001);
      } else {
        const u = fl.life / fl.maxLife;
        const sc = fl.scale * (0.45 + 0.85 * Math.sin(u * Math.PI));
        _dummy.position.copy(fl.pos);
        _dummy.quaternion.copy(camera.quaternion);
        _dummy.rotateZ(fl.rot + u * 0.8);
        _dummy.scale.setScalar(Math.max(0.001, sc));
      }
      _dummy.updateMatrix();
      flashInst.setMatrixAt(i, _dummy.matrix);
    }
    flashInst.instanceMatrix.needsUpdate = true;

    // 3 段硬切爆炸火球：将归一化进度 u 写入 instanceColor.r 驱动单帧白热核/金橙环/暗红外缘/炭灰演化
    let fbColDirty = false;
    for (let i = 0; i < MAX_FIREBALLS; i++) {
      const fb = fireballs[i];
      if (!fb.active) {
        _dummy.position.set(0, -9999, 0);
        _dummy.scale.setScalar(0.001);
      } else {
        const u = clamp(fb.life / fb.maxLife, 0, 1);
        const sc = fb.maxScale * (u < 0.28 ? 0.42 + (u / 0.28) * 0.58 : 1.0 - (u - 0.28) * 1.02);
        _dummy.position.copy(fb.pos);
        _dummy.rotation.set(fb.rot + u * 2.5, fb.rot * 1.3, 0);
        _dummy.scale.setScalar(Math.max(0.001, sc));
        _colorTmp.setRGB(u, 0, 0);
        fireballInst.setColorAt(i, _colorTmp);
        fbColDirty = true;
      }
      _dummy.updateMatrix();
      fireballInst.setMatrixAt(i, _dummy.matrix);
    }
    fireballInst.instanceMatrix.needsUpdate = true;
    if (fbColDirty && fireballInst.instanceColor) fireballInst.instanceColor.needsUpdate = true;

    let smokeColDirty = false;
    for (let i = 0; i < MAX_SMOKE; i++) {
      const sm = smokes[i];
      if (!sm.active) {
        _dummy.position.set(0, -9999, 0);
        _dummy.scale.setScalar(0.001);
      } else {
        const u = clamp(sm.life / sm.maxLife, 0, 1);
        const grow = sm.startScale + (sm.endScale - sm.startScale) * Math.sqrt(u);
        const fadeOut = u > 0.68 ? 1.0 - (u - 0.68) / 0.32 : 1.0;
        const sc = grow * fadeOut;
        _dummy.position.copy(sm.pos);
        _dummy.quaternion.copy(camera.quaternion);
        _dummy.rotateZ(sm.rot);
        _dummy.scale.setScalar(Math.max(0.001, sc));
        if (sm.colorShift) {
          _colorTmp.copy(sm.startCol).lerp(sm.endCol, u);
          smokeInst.setColorAt(i, _colorTmp);
          smokeColDirty = true;
        }
      }
      _dummy.updateMatrix();
      smokeInst.setMatrixAt(i, _dummy.matrix);
    }
    smokeInst.instanceMatrix.needsUpdate = true;
    if (smokeColDirty && smokeInst.instanceColor) smokeInst.instanceColor.needsUpdate = true;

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

    for (let i = 0; i < MAX_DEBRIS; i++) {
      const d = debris[i];
      if (!d.active) {
        _dummy.position.set(0, -9999, 0);
        _dummy.scale.setScalar(0.001);
      } else {
        const u = d.life / d.maxLife;
        const sc = d.scale * (u > 0.75 ? 1.0 - (u - 0.75) * 4.0 : 1.0);
        _dummy.position.copy(d.pos);
        _dummy.rotation.set(d.rx, d.ry, d.rz);
        _dummy.scale.setScalar(Math.max(0.001, sc));
      }
      _dummy.updateMatrix();
      debrisInst.setMatrixAt(i, _dummy.matrix);
      debrisInkInst.setMatrixAt(i, _dummy.matrix);
    }
    debrisInst.instanceMatrix.needsUpdate = true;
    debrisInkInst.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < MAX_PICKUPS; i++) {
      const p = pickups[i];
      const bob = Math.sin(elapsed * 3.4 + p.bobPhase) * 0.45;
      if (p.active && p.kind === 'repair') {
        _dummy.position.set(p.pos.x, p.pos.y + bob, p.pos.z);
        _dummy.rotation.set(0.2, elapsed * 2.2 + i, 0.35);
        _dummy.scale.setScalar(1.3);
      } else {
        _dummy.position.set(0, -9999, 0);
        _dummy.scale.setScalar(0.001);
      }
      _dummy.updateMatrix();
      wrenchInst.setMatrixAt(i, _dummy.matrix);

      if (p.active && p.kind === 'ammo') {
        _dummy.position.set(p.pos.x, p.pos.y + bob, p.pos.z);
        _dummy.rotation.set(0.25, elapsed * 2.0 + i, 0);
        _dummy.scale.setScalar(1.25);
      } else {
        _dummy.position.set(0, -9999, 0);
        _dummy.scale.setScalar(0.001);
      }
      _dummy.updateMatrix();
      ammoInst.setMatrixAt(i, _dummy.matrix);

      if (p.active) {
        _dummy.position.set(p.pos.x, p.pos.y + bob, p.pos.z);
        _dummy.quaternion.copy(camera.quaternion);
        _dummy.scale.setScalar(1.1 + 0.16 * Math.sin(elapsed * 6.0 + i));
      } else {
        _dummy.position.set(0, -9999, 0);
        _dummy.scale.setScalar(0.001);
      }
      _dummy.updateMatrix();
      haloInst.setMatrixAt(i, _dummy.matrix);
    }
    wrenchInst.instanceMatrix.needsUpdate = true;
    ammoInst.instanceMatrix.needsUpdate = true;
    haloInst.instanceMatrix.needsUpdate = true;

    // 锥形翼尖拉烟条带：过期尾端全部坍缩到上一个有效采样点（彻底杜绝万米尖刺三角形）
    for (let t = 0; t < RIBBON_TRACKS; t++) {
      const tr = ribbonTracks[t];
      const baseV = t * vertsPerTrack;
      let lastX = tr.pts[tr.head].x;
      let lastY = tr.pts[tr.head].y;
      let lastZ = tr.pts[tr.head].z;

      for (let s = 0; s < RIBBON_SEGS; s++) {
        const idx = (tr.head - s + RIBBON_SEGS) % RIBBON_SEGS;
        const pt = tr.pts[idx];
        const valid = tr.active && pt.age < tr.maxAge;
        let px = lastX;
        let py = lastY;
        let pz = lastZ;
        let halfW = 0;
        let alpha = 0;

        if (valid) {
          px = pt.x;
          py = pt.y;
          pz = pt.z;
          lastX = px;
          lastY = py;
          lastZ = pz;
          const ageRatio = clamp(pt.age / tr.maxAge, 0, 1);
          const taper = 1.0 - ageRatio;
          halfW = tr.width * taper * taper;
          alpha = taper * taper * taper * 0.48;
          // 尾端轻微气流摆动打破僵直吊线感
          const sway = Math.sin(ageRatio * 9.5 + t * 2.3 + elapsed * 7.0) * 0.14 * ageRatio;
          px += pt.rx * sway;
          py += Math.cos(ageRatio * 7.0 + t) * 0.08 * ageRatio;
        }

        const vL = (baseV + s * 2) * 3;
        const vR = vL + 3;
        const cL = (baseV + s * 2) * 4;
        const cR = cL + 4;

        ribbonPositions[vL] = px - pt.rx * halfW;
        ribbonPositions[vL + 1] = py - pt.ry * halfW;
        ribbonPositions[vL + 2] = pz - pt.rz * halfW;
        ribbonPositions[vR] = px + pt.rx * halfW;
        ribbonPositions[vR + 1] = py + pt.ry * halfW;
        ribbonPositions[vR + 2] = pz + pt.rz * halfW;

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

    // 仅强涡轮加力时亮起 3 段鲜明黄铜速度弧（常速巡航彻底隐藏无灰圈）
    if (flightState && flightState.boostBlend > 0.28) {
      boostArcGroup.visible = true;
      boostArcGroup.position.copy(flightState.pos);
      boostArcGroup.quaternion.copy(flightState.quat);
      const visGain = clamp((flightState.boostBlend - 0.28) / 0.72, 0, 1);
      for (let i = 0; i < boostArcs.length; i++) {
        const a = boostArcs[i];
        const cycle = (elapsed * 3.8 + a.phase) % 1.0;
        a.mesh.position.z = 1.2 + cycle * 4.2;
        a.mesh.rotation.z = elapsed * (5.2 + i * 1.4) + i * 2.1;
        a.mesh.scale.setScalar(0.85 + cycle * 0.55);
        a.mat.opacity = Math.sin(cycle * Math.PI) * 0.8 * visGain;
      }
    } else {
      boostArcGroup.visible = false;
    }
  }

  function reset(maxMissiles = 6) {
    gunState.heat = 0;
    gunState.overheated = false;
    gunState.overheatLock = 0;
    gunState.fireTimer = 0;
    gunState.maxMissiles = maxMissiles;
    gunState.missilesLeft = maxMissiles;
    gunState.missileRegenTimer = 0;

    for (let i = 0; i < MAX_BULLETS; i++) bullets[i].active = false;
    for (let i = 0; i < MAX_MISSILES; i++) {
      missiles[i].active = false;
      missiles[i].targetRef = null;
    }
    for (let i = 0; i < MAX_FLASHES; i++) flashes[i].active = false;
    for (let i = 0; i < MAX_FIREBALLS; i++) fireballs[i].active = false;
    for (let i = 0; i < MAX_SMOKE; i++) smokes[i].active = false;
    for (let i = 0; i < MAX_SPARKS; i++) sparks[i].active = false;
    for (let i = 0; i < MAX_DEBRIS; i++) debris[i].active = false;
    for (let i = 0; i < MAX_FLAK; i++) flaks[i].active = false;
    for (let i = 0; i < MAX_PICKUPS; i++) pickups[i].active = false;
    for (let t = 0; t < RIBBON_TRACKS; t++) clearRibbonTrack(t);
    smokeCursor = 0;
    boostArcGroup.visible = false;
  }

  function dispose() {
    for (const d of disposables) d.dispose();
  }

  return {
    group,
    warmupObjects,
    bullets,
    missiles,
    gunState,
    spawnBullet,
    spawnMissile,
    spawnSmoke,
    spawnSpark,
    spawnExplosion,
    spawnFlakCloud,
    spawnPickup,
    breakEnemyMissileLocks,
    hasIncomingEnemyMissile,
    tryFirePlayerGun,
    firePlayerMissileVolley,
    pushRibbonSample,
    clearRibbonTrack,
    stepFixed,
    syncVisuals,
    reset,
    dispose,
  };
}
