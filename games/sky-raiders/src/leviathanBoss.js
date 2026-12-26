/**
 * L2 80 单位钢铁飞艇母舰 Boss《利维坦号（Leviathan Dreadnought）》
 * 职责边界：程序化装配 80 单位硬壳肋骨铆钉飞艇、4 座旋转防空 Flak 炮塔、2 具外挂涡轮引擎舱、
 * 装甲指挥舰桥与正面纯菲涅耳六边护盾（C02 保本色）；实现 6 部位逐一摧毁冒黑烟电火花并削弱火力移速、
 * 全破后破盾击溃舰桥触发 3.2s 慢动作连环解体与 100% 零残留复位。
 */
import * as THREE from 'three';
import {
  clamp,
  closestPointOnSegment,
  configureAdditiveAlphaSafe,
  createRng,
  expDamp,
  wrapAngle,
} from './skyMath.js';
import {
  attachOutlineNormals,
  createBrassPropDiscTexture,
  createInkOutlineMaterial,
  createRivetedPanelTexture,
  createToonMaterial,
  mergeStaticParts,
  mirrorGeometryX,
  SKY_PALETTE,
} from './nprPipeline.js';

const BOSS_LENGTH = 80.0;
const BOSS_CRUISE_ALT = 64.0;
const BOSS_ORBIT_RADIUS = 112.0;
const FINALE_DURATION = 3.2;

/** 离屏生成能量护盾六边形网格纹理（配合 FrontSide 纯菲涅耳着色保舰体本色） */
function createHexShieldTexture(size = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  ctx.strokeStyle = 'rgba(159, 232, 255, 0.85)';
  ctx.lineWidth = 2;
  const r = 16;
  const dx = r * 1.5;
  const dy = r * Math.sqrt(3);
  for (let row = -1; row < size / dy + 2; row++) {
    for (let col = -1; col < size / dx + 2; col++) {
      const cx = col * dx;
      const cy = row * dy + (col % 2 === 0 ? 0 : dy * 0.5);
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        const px = cx + Math.cos(a) * r;
        const py = cy + Math.sin(a) * r;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createLeviathanBoss(gradientTex) {
  const root = new THREE.Group();
  root.visible = false;
  const disposables = [];
  const warmupObjects = [root];
  const rng = createRng(122280);

  const rivetTex = createRivetedPanelTexture(256, 8);
  rivetTex.repeat.set(6, 3);
  const propDiscTex = createBrassPropDiscTexture(256);
  const hexTex = createHexShieldTexture(128);

  const hullToonMat = createToonMaterial('#ffffff', gradientTex, {
    map: rivetTex,
    vertexColors: true,
  });
  const partToonMat = createToonMaterial('#ffffff', gradientTex, {
    vertexColors: true,
  });
  const charredMat = createToonMaterial('#2a2220', gradientTex, {
    emissive: '#ff5c1a',
    emissiveIntensity: 0.55,
  });
  const hullInkMat = createInkOutlineMaterial('airship');
  const partInkMat = createInkOutlineMaterial('airshipPart');
  const propDiscMat = new THREE.MeshBasicMaterial({
    map: propDiscTex,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  disposables.push(
    rivetTex,
    propDiscTex,
    hexTex,
    hullToonMat,
    partToonMat,
    charredMat,
    hullInkMat,
    partInkMat,
    propDiscMat,
  );

  // 1. 80 单位硬壳齐柏林飞艇主舰体（16 棱 Lathe 气囊 + 14 道黄铜钢肋环 + 十字尾翼 + 装甲龙骨 + 引擎外伸桁架）
  const _m = new THREE.Matrix4();
  const hullParts = [];

  const profile = [
    [0.05, -40.0],
    [3.8, -36.5],
    [7.2, -30.0],
    [8.8, -18.0],
    [9.1, 0.0],
    [8.4, 18.0],
    [6.4, 30.0],
    [2.8, 37.5],
    [0.1, 40.0],
  ].map(([r, z]) => new THREE.Vector2(r, z));
  const envelopeGeo = new THREE.LatheGeometry(profile, 16);
  envelopeGeo.rotateX(-Math.PI / 2);
  hullParts.push({ geo: envelopeGeo, color: SKY_PALETTE.bossSteel });

  // 14 道立体 Torus 铆钉肋骨环（每隔 5.3 单位一道，拒绝光面圆柱）
  for (let i = 0; i < 14; i++) {
    const z = -33 + i * 5.1;
    const t = Math.abs(z) / 40.0;
    const ribR = 9.15 * Math.sqrt(Math.max(0.18, 1.0 - t * t * 0.92));
    const rib = new THREE.TorusGeometry(ribR, 0.36, 7, 16);
    hullParts.push({
      geo: rib,
      matrix: _m.clone().makeTranslation(0, 0, z),
      color: i % 3 === 0 ? SKY_PALETTE.brassBright : SKY_PALETTE.bossSteelDark,
    });
  }

  // 背部与腹部装甲龙骨梁 + 猩红王牌饰带
  const keelTop = new THREE.BoxGeometry(2.6, 1.4, 56);
  hullParts.push({ geo: keelTop, matrix: _m.clone().makeTranslation(0, 8.9, -1), color: SKY_PALETTE.bossSteelDark });
  const keelBot = new THREE.BoxGeometry(4.4, 2.2, 54);
  hullParts.push({ geo: keelBot, matrix: _m.clone().makeTranslation(0, -8.8, -2), color: '#46525c' });
  const redBand = new THREE.CylinderGeometry(9.28, 9.28, 3.8, 16, 1, true);
  redBand.rotateX(Math.PI / 2);
  hullParts.push({ geo: redBand, matrix: _m.clone().makeTranslation(0, 0, -22), color: SKY_PALETTE.kestrelRed });
  const noseCone = new THREE.ConeGeometry(3.9, 4.8, 12);
  noseCone.rotateX(-Math.PI / 2);
  hullParts.push({ geo: noseCone, matrix: _m.clone().makeTranslation(0, 0, -40.2), color: SKY_PALETTE.brassBright });

  // 十字形大型尾翼（对称镜像确保绕序正确）
  const tailFinR = new THREE.BoxGeometry(10.5, 0.72, 13.5);
  const tailFinL = mirrorGeometryX(tailFinR);
  hullParts.push({ geo: tailFinR, matrix: _m.clone().makeTranslation(7.2, 0, 30.5), color: SKY_PALETTE.kestrelRed });
  hullParts.push({ geo: tailFinL, matrix: _m.clone().makeTranslation(-7.2, 0, 30.5), color: SKY_PALETTE.kestrelRed });
  const tailFinV = new THREE.BoxGeometry(0.76, 18.6, 13.5);
  hullParts.push({ geo: tailFinV, matrix: _m.clone().makeTranslation(0, 0, 30.5), color: SKY_PALETTE.bossSteelDark });

  // 左右外挂涡轮引擎支撑桁架
  const pylonR = new THREE.BoxGeometry(7.2, 1.5, 3.4);
  const pylonL = mirrorGeometryX(pylonR);
  hullParts.push({ geo: pylonR, matrix: _m.clone().makeTranslation(11.6, -2.6, 6.0), color: SKY_PALETTE.brassDark });
  hullParts.push({ geo: pylonL, matrix: _m.clone().makeTranslation(-11.6, -2.6, 6.0), color: SKY_PALETTE.brassDark });

  const mergedHullGeo = mergeStaticParts(hullParts);
  for (let i = 0; i < hullParts.length; i++) hullParts[i].geo.dispose();
  disposables.push(mergedHullGeo);

  const hullMesh = new THREE.Mesh(mergedHullGeo, hullToonMat);
  hullMesh.castShadow = true;
  hullMesh.receiveShadow = true;
  const hullOutline = new THREE.Mesh(mergedHullGeo, hullInkMat);
  root.add(hullMesh, hullOutline);

  // 2. 腹部装甲指挥舰桥 + 正面纯菲涅耳六边护盾（C02：中心通透不洗白本色）
  const bridgeGroup = new THREE.Group();
  bridgeGroup.position.set(0, -11.4, -12.5);
  const bHull = new THREE.BoxGeometry(6.8, 4.4, 14.5);
  const bDeck = new THREE.CylinderGeometry(3.4, 3.9, 4.4, 8);
  const bWin = new THREE.BoxGeometry(5.6, 1.25, 3.2);
  const bridgeGeo = mergeStaticParts([
    { geo: bHull, color: '#4c5966' },
    { geo: bDeck, matrix: _m.clone().makeTranslation(0, 0, -7.2), color: SKY_PALETTE.brassBright },
    { geo: bWin, matrix: _m.clone().makeTranslation(0, 0.35, -7.8), color: '#ffcf6e' },
  ]);
  bHull.dispose();
  bDeck.dispose();
  bWin.dispose();
  disposables.push(bridgeGeo);

  const bridgeMesh = new THREE.Mesh(bridgeGeo, partToonMat);
  const bridgeInk = new THREE.Mesh(bridgeGeo, partInkMat);
  const bridgeCharred = new THREE.Mesh(bridgeGeo, charredMat);
  bridgeCharred.visible = false;
  bridgeGroup.add(bridgeMesh, bridgeInk, bridgeCharred);

  // 正面纯菲涅耳六边能量护盾（仅在 6 外部位未全毁时覆盖指挥舰桥）
  const shieldGeo = new THREE.SphereGeometry(1.0, 18, 14);
  shieldGeo.scale(6.2, 4.2, 10.6);
  const shieldUniforms = {
    uTime: { value: 0 },
    uHexMap: { value: hexTex },
    uHitPulse: { value: 0 },
  };
  const shieldMat = configureAdditiveAlphaSafe(
    new THREE.ShaderMaterial({
      uniforms: shieldUniforms,
      side: THREE.FrontSide,
      vertexShader: /* glsl */ `
        varying vec3 vNormalV;
        varying vec3 vViewDir;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vNormalV = normalize(normalMatrix * normal);
          vViewDir = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform sampler2D uHexMap;
        uniform float uHitPulse;
        varying vec3 vNormalV;
        varying vec3 vViewDir;
        varying vec2 vUv;
        void main() {
          float ndv = clamp(dot(normalize(vNormalV), normalize(vViewDir)), 0.0, 1.0);
          float fres = pow(1.0 - ndv, 2.7);
          float hex = texture2D(uHexMap, vUv * vec2(3.5, 2.2) + vec2(uTime * 0.08, -uTime * 0.05)).a;
          float alpha = clamp(0.05 + fres * 0.62 + hex * fres * 0.34 + uHitPulse * 0.32, 0.0, 0.85);
          vec3 col = mix(vec3(0.42, 0.86, 1.0), vec3(1.0, 0.96, 0.84), uHitPulse * 0.65);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    }),
  );
  const shieldMesh = new THREE.Mesh(shieldGeo, shieldMat);
  shieldMesh.renderOrder = 9;
  bridgeGroup.add(shieldMesh);
  root.add(bridgeGroup);
  disposables.push(shieldGeo, shieldMat);
  warmupObjects.push(shieldMesh, bridgeCharred);

  // 3. 构造 4 座独立旋转高射炮塔 + 2 具外挂涡轮引擎舱（每处均配完好态与焦黑裂纹损毁态）
  const partsList = [];

  // 共享炮塔几何体（底座 + 半球炮盾 + 双联高炮管）
  const tBase = new THREE.CylinderGeometry(2.1, 2.5, 1.2, 10);
  const tDome = new THREE.SphereGeometry(1.9, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
  const tGunL = new THREE.CylinderGeometry(0.24, 0.3, 4.4, 7);
  tGunL.rotateX(Math.PI / 2);
  const tGunR = mirrorGeometryX(tGunL);
  const turretIntactGeo = mergeStaticParts([
    { geo: tBase, color: SKY_PALETTE.bossSteelDark },
    { geo: tDome, matrix: _m.clone().makeTranslation(0, 0.5, 0), color: SKY_PALETTE.brassBright },
    { geo: tGunL, matrix: _m.clone().makeTranslation(-0.62, 1.15, -2.4), color: '#2b2420' },
    { geo: tGunR, matrix: _m.clone().makeTranslation(0.62, 1.15, -2.4), color: '#2b2420' },
  ]);
  const tCrater = new THREE.CylinderGeometry(1.75, 2.35, 0.95, 9);
  const turretDestroyedGeo = mergeStaticParts([{ geo: tCrater, color: '#2a2220' }]);
  tBase.dispose();
  tDome.dispose();
  tGunL.dispose();
  tGunR.dispose();
  tCrater.dispose();
  disposables.push(turretIntactGeo, turretDestroyedGeo);

  // 共享外挂涵道涡轮引擎舱几何体
  const eCasing = new THREE.CylinderGeometry(2.6, 2.9, 8.6, 12);
  eCasing.rotateX(Math.PI / 2);
  const eRing = new THREE.TorusGeometry(3.05, 0.42, 7, 14);
  const ePipe = new THREE.CylinderGeometry(0.45, 0.5, 3.2, 7);
  const engineIntactGeo = mergeStaticParts([
    { geo: eCasing, color: SKY_PALETTE.bossSteelDark },
    { geo: eRing, matrix: _m.clone().makeTranslation(0, 0, 3.4), color: SKY_PALETTE.brassBright },
    { geo: eRing, matrix: _m.clone().makeTranslation(0, 0, -3.2), color: SKY_PALETTE.brassDark },
    { geo: ePipe, matrix: _m.clone().makeTranslation(0, 2.5, -1.2), color: SKY_PALETTE.kestrelRed },
  ]);
  const eWreck = new THREE.CylinderGeometry(2.1, 2.5, 6.2, 9);
  eWreck.rotateX(Math.PI / 2);
  const engineDestroyedGeo = mergeStaticParts([{ geo: eWreck, color: '#2a2220' }]);
  eCasing.dispose();
  eRing.dispose();
  ePipe.dispose();
  eWreck.dispose();
  disposables.push(engineIntactGeo, engineDestroyedGeo);

  const engPropGeo = new THREE.CircleGeometry(2.85, 20);
  disposables.push(engPropGeo);

  const partSpecs = [
    { id: 'turret_bow_top', kind: 'turret', label: '舰首防空炮塔', pos: [0, 9.8, -16.5], upsideDown: false, hp: 135, hitRadius: 4.5 },
    { id: 'turret_stern_top', kind: 'turret', label: '舰尾防空炮塔', pos: [0, 9.6, 12.5], upsideDown: false, hp: 135, hitRadius: 4.5 },
    { id: 'turret_port', kind: 'turret', label: '左舷高射炮塔', pos: [-9.2, -2.5, -15.5], upsideDown: true, hp: 135, hitRadius: 4.5 },
    { id: 'turret_starboard', kind: 'turret', label: '右舷高射炮塔', pos: [9.2, -2.5, -15.5], upsideDown: true, hp: 135, hitRadius: 4.5 },
    { id: 'engine_port', kind: 'engine', label: '左舷涡轮引擎舱', pos: [-15.8, -2.6, 6.0], upsideDown: false, hp: 180, hitRadius: 5.4 },
    { id: 'engine_starboard', kind: 'engine', label: '右舷涡轮引擎舱', pos: [15.8, -2.6, 6.0], upsideDown: false, hp: 180, hitRadius: 5.4 },
  ];

  for (let i = 0; i < partSpecs.length; i++) {
    const sp = partSpecs[i];
    const holder = new THREE.Group();
    holder.position.set(sp.pos[0], sp.pos[1], sp.pos[2]);
    if (sp.upsideDown) holder.rotation.z = Math.PI;

    const intactGeo = sp.kind === 'turret' ? turretIntactGeo : engineIntactGeo;
    const destGeo = sp.kind === 'turret' ? turretDestroyedGeo : engineDestroyedGeo;
    const intactGroup = new THREE.Group();
    intactGroup.add(new THREE.Mesh(intactGeo, partToonMat), new THREE.Mesh(intactGeo, partInkMat));

    let propDisc = null;
    if (sp.kind === 'engine') {
      propDisc = new THREE.Mesh(engPropGeo, propDiscMat);
      propDisc.position.set(0, 0, 4.45);
      propDisc.renderOrder = 6;
      intactGroup.add(propDisc);
    }

    const destroyedMesh = new THREE.Mesh(destGeo, charredMat);
    destroyedMesh.visible = false;
    holder.add(intactGroup, destroyedMesh);
    root.add(holder);
    warmupObjects.push(intactGroup, destroyedMesh);

    partsList.push({
      index: i,
      id: sp.id,
      kind: sp.kind,
      label: sp.label,
      localPos: new THREE.Vector3(sp.pos[0], sp.pos[1], sp.pos[2]),
      worldPos: new THREE.Vector3(),
      holder,
      intactGroup,
      destroyedMesh,
      propDisc,
      hp: sp.hp,
      maxHp: sp.hp,
      hitRadius: sp.hitRadius,
      alive: true,
      flakTimer: 1.5 + i * 0.7,
      smokeAccum: 0,
      sparkAccum: 0,
    });
  }

  // Boss 运行状态
  const state = {
    active: false,
    phase: 'idle', // 'idle' | 'shielded' | 'vulnerable' | 'dying' | 'dead'
    pos: new THREE.Vector3(0, BOSS_CRUISE_ALT, -165),
    vel: new THREE.Vector3(),
    yaw: 0,
    pitch: 0,
    roll: 0,
    orbitAngle: -Math.PI * 0.5,
    bridgeHp: 460,
    bridgeMaxHp: 460,
    bridgeWorldPos: new THREE.Vector3(),
    shieldHitPulse: 0,
    finaleTimer: 0,
    finaleExplosionIdx: 0,
  };

  const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const _bowWorld = new THREE.Vector3();
  const _sternWorld = new THREE.Vector3();
  const _closest = new THREE.Vector3();
  const _predPos = new THREE.Vector3();
  const _expPos = new THREE.Vector3();

  function syncWorldPositions() {
    root.position.copy(state.pos);
    _euler.set(state.pitch, state.yaw, state.roll, 'YXZ');
    root.quaternion.setFromEuler(_euler);
    root.updateMatrixWorld(true);

    for (let i = 0; i < partsList.length; i++) {
      partsList[i].worldPos.copy(partsList[i].localPos).applyMatrix4(root.matrixWorld);
    }
    state.bridgeWorldPos.set(0, -11.4, -12.5).applyMatrix4(root.matrixWorld);
    _bowWorld.set(0, 0, -32).applyMatrix4(root.matrixWorld);
    _sternWorld.set(0, 0, 32).applyMatrix4(root.matrixWorld);
  }

  function countAliveParts() {
    let turrets = 0;
    let engines = 0;
    for (let i = 0; i < partsList.length; i++) {
      if (!partsList[i].alive) continue;
      if (partsList[i].kind === 'turret') turrets += 1;
      else engines += 1;
    }
    return { turrets, engines, total: turrets + engines };
  }

  function spawn(emitEvent) {
    reset();
    state.active = true;
    state.phase = 'shielded';
    state.orbitAngle = -Math.PI * 0.5;
    state.pos.set(0, BOSS_CRUISE_ALT + 10, -BOSS_ORBIT_RADIUS);
    state.yaw = Math.PI * 0.5;
    state.pitch = 0;
    state.roll = 0;
    root.visible = true;
    syncWorldPositions();
    if (emitEvent) emitEvent('boss_horn', { pos: state.pos });
  }

  function resolveTarget(ref, outPos, outVel) {
    if (!state.active || state.phase === 'dying' || state.phase === 'dead') return false;
    if (ref.kind === 'boss_part') {
      const p = partsList[ref.index];
      if (!p || !p.alive) return false;
      outPos.copy(p.worldPos);
      outVel.copy(state.vel);
      return true;
    }
    if (ref.kind === 'boss_bridge') {
      if (state.phase !== 'vulnerable') return false;
      outPos.copy(state.bridgeWorldPos);
      outVel.copy(state.vel);
      return true;
    }
    return false;
  }

  function appendTargets(outList) {
    if (!state.active || state.phase === 'dying' || state.phase === 'dead') return;
    for (let i = 0; i < partsList.length; i++) {
      const p = partsList[i];
      if (!p.alive) continue;
      outList.push({
        kind: 'boss_part',
        index: i,
        id: p.id,
        pos: p.worldPos,
        vel: state.vel,
        radius: p.hitRadius,
        label: p.label,
      });
    }
    if (state.phase === 'vulnerable') {
      outList.push({
        kind: 'boss_bridge',
        id: 'boss_bridge',
        pos: state.bridgeWorldPos,
        vel: state.vel,
        radius: 8.5,
        label: '主舰桥核心',
      });
    }
  }

  /** 判定弹丸/飞弹对 Boss 6 部位及主舰桥的命中与逐级破坏 */
  function applyProjectileHit(pos, dmg, isMissile, vfx, stageAtmosphere, playerFlight, onScore, emitEvent) {
    if (!state.active || state.phase === 'dying' || state.phase === 'dead') return false;

    const pad = isMissile ? 3.0 : 1.0;

    // 1. 优先命中 6 个外部独立破坏组件（4 炮塔 + 2 涡轮引擎舱）
    for (let i = 0; i < partsList.length; i++) {
      const p = partsList[i];
      if (!p.alive) continue;
      const r = p.hitRadius + pad;
      if (pos.distanceToSquared(p.worldPos) <= r * r) {
        p.hp -= dmg;
        vfx.spawnSpark(pos.x, pos.y, pos.z, 0, 0, 0, 1.8, 0.14, '#fff2b0');
        if (p.hp <= 0) {
          p.alive = false;
          p.hp = 0;
          p.intactGroup.visible = false;
          p.destroyedMesh.visible = true;
          vfx.spawnExplosion(p.worldPos, 1.85, stageAtmosphere, emitEvent);
          playerFlight.addShake(0.48);
          if (onScore) onScore(900, `${p.label} 摧毁!`, p.worldPos);
          if (emitEvent) emitEvent('part_destroy', { id: p.id, label: p.label, alive: countAliveParts() });

          // 6/6 全破后碎裂指挥舰桥护盾，开放主核心攻击！
          if (countAliveParts().total === 0 && state.phase === 'shielded') {
            state.phase = 'vulnerable';
            shieldMesh.visible = false;
            vfx.spawnExplosion(state.bridgeWorldPos, 1.5, stageAtmosphere, emitEvent);
            if (emitEvent) emitEvent('boss_shield_down', { pos: state.bridgeWorldPos });
          }
        }
        return true;
      }
    }

    // 2. 命中腹部指挥舰桥（护盾开启时弹开闪蓝波，全破后造成真实核心伤害）
    const brR = 8.4 + pad;
    if (pos.distanceToSquared(state.bridgeWorldPos) <= brR * brR) {
      if (state.phase === 'shielded') {
        state.shieldHitPulse = 1.0;
        vfx.spawnSpark(pos.x, pos.y, pos.z, 0, 0, 0, 2.2, 0.16, '#8ce8ff');
        return true;
      }
      if (state.phase === 'vulnerable') {
        state.bridgeHp = Math.max(0, state.bridgeHp - dmg);
        vfx.spawnSpark(pos.x, pos.y, pos.z, 0, 0, 0, 2.1, 0.15, '#ffda66');
        if (state.bridgeHp <= 0) {
          state.phase = 'dying';
          state.finaleTimer = 0;
          state.finaleExplosionIdx = 0;
          bridgeMesh.visible = false;
          bridgeCharred.visible = true;
          vfx.spawnExplosion(state.bridgeWorldPos, 2.4, stageAtmosphere, emitEvent);
          playerFlight.addShake(0.72);
          if (emitEvent) emitEvent('boss_horn', { pos: state.pos, dying: true });
        }
        return true;
      }
    }

    // 3. 命中主气囊装甲外壳（火花跳弹提示瞄准弱点部位）
    const hullDistSq = closestPointOnSegment(
      pos.x,
      pos.y,
      pos.z,
      _bowWorld.x,
      _bowWorld.y,
      _bowWorld.z,
      _sternWorld.x,
      _sternWorld.y,
      _sternWorld.z,
      _closest,
    );
    if (hullDistSq <= (9.2 + pad * 0.5) ** 2) {
      vfx.spawnSpark(pos.x, pos.y, pos.z, 0, 0, 0, 1.1, 0.1, '#d8e4f0');
      return true;
    }

    return false;
  }

  function stepFixed(dt, playerFlight, vfx, stageAtmosphere, emitEvent) {
    if (!state.active) return { timeScale: 1.0, justCompleted: false };

    if (state.shieldHitPulse > 0) state.shieldHitPulse = Math.max(0, state.shieldHitPulse - dt * 4.5);

    // 慢动作 3.2s 凌空连环解体演出（真实时间推进，返回 timeScale=0.28）
    if (state.phase === 'dying') {
      state.finaleTimer += dt;
      state.pitch = expDamp(state.pitch, -0.34, 1.4, dt);
      state.roll = expDamp(state.roll, 0.42, 1.2, dt);
      state.pos.y = Math.max(14, state.pos.y - 7.5 * dt);
      syncWorldPositions();

      // 沿 80 单位舰体从舰首至舰尾每隔 0.34s 连环引爆 8 处巨型 4 层漫画爆炸
      const targetIdx = Math.min(8, Math.floor(state.finaleTimer / 0.34) + 1);
      while (state.finaleExplosionIdx < targetIdx) {
        const zOff = -34 + state.finaleExplosionIdx * 9.5;
        const xOff = (state.finaleExplosionIdx % 2 === 0 ? 1 : -1) * 4.5;
        _expPos.set(xOff, (rng() - 0.5) * 6, zOff).applyMatrix4(root.matrixWorld);
        vfx.spawnExplosion(_expPos, 2.35, stageAtmosphere, emitEvent);
        playerFlight.addShake(0.5);
        state.finaleExplosionIdx += 1;
      }

      if (state.finaleTimer >= FINALE_DURATION) {
        state.phase = 'dead';
        state.active = false;
        root.visible = false;
        return { timeScale: 1.0, justCompleted: true };
      }
      return { timeScale: 0.28, justCompleted: false };
    }

    // 依据剩余涡轮引擎数量阶梯调整巡航速度与受创倾斜角
    const alive = countAliveParts();
    const cruiseSpeed = 14.0 * (0.35 + 0.325 * alive.engines);
    const angularSpeed = cruiseSpeed / BOSS_ORBIT_RADIUS;
    state.orbitAngle += angularSpeed * dt;

    const prevX = state.pos.x;
    const prevZ = state.pos.z;
    state.pos.x = Math.cos(state.orbitAngle) * BOSS_ORBIT_RADIUS;
    state.pos.z = Math.sin(state.orbitAngle) * BOSS_ORBIT_RADIUS;
    state.pos.y = expDamp(state.pos.y, BOSS_CRUISE_ALT + Math.sin(state.orbitAngle * 2.0) * 5.0, 1.8, dt);

    const dx = state.pos.x - prevX;
    const dz = state.pos.z - prevZ;
    state.vel.set(dx / Math.max(dt, 1e-4), 0, dz / Math.max(dt, 1e-4));
    const wantYaw = Math.atan2(-dx, -dz);
    state.yaw = wrapAngle(wantYaw);

    // 单侧引擎被毁引发醒目侧倾（4.5° / 台）
    const portAlive = partsList[4].alive ? 1 : 0;
    const stbdAlive = partsList[5].alive ? 1 : 0;
    const listRoll = (stbdAlive - portAlive) * THREE.MathUtils.degToRad(5.5);
    state.roll = expDamp(state.roll, listRoll, 2.2, dt);
    state.pitch = expDamp(state.pitch, alive.engines === 0 ? -0.07 : 0, 1.6, dt);

    syncWorldPositions();

    // 更新 4 座防空炮塔开火（每摧毁 1 座永久降低 25% 防空弹幕压力）与已毁部位永久黑烟电火花
    const pPos = playerFlight.state.pos;
    const pVel = playerFlight.state.vel;
    for (let i = 0; i < partsList.length; i++) {
      const p = partsList[i];
      if (p.alive) {
        if (p.kind === 'turret') {
          // 旋转炮塔面向玩家
          const locP = _predPos.copy(pPos).sub(p.worldPos);
          const dist = locP.length();
          p.intactGroup.rotation.y = Math.atan2(locP.x, locP.z) - state.yaw + Math.PI;
          p.flakTimer -= dt;
          if (p.flakTimer <= 0 && dist < 240 && dist > 22) {
            p.flakTimer = 2.6 + rng() * 1.4;
            // 在玩家前方预测航线布设黑色 Flak Cloud 防空爆团
            const leadT = clamp(dist / 135, 0.35, 1.05);
            _predPos.copy(pPos).addScaledVector(pVel, leadT);
            _predPos.x += (rng() - 0.5) * 14;
            _predPos.y = Math.max(8, _predPos.y + (rng() - 0.5) * 10);
            _predPos.z += (rng() - 0.5) * 14;
            vfx.spawnFlakCloud(_predPos, 5.4);
          }
        }
      } else {
        // 已摧毁炮塔/涡轮舱永久持续冒卡通黑烟与青蓝电火花
        p.smokeAccum += dt;
        if (p.smokeAccum >= 0.14) {
          p.smokeAccum -= 0.14;
          vfx.spawnSmoke(
            p.worldPos.x + (rng() - 0.5) * 1.4,
            p.worldPos.y + 0.8,
            p.worldPos.z + (rng() - 0.5) * 1.4,
            state.vel.x * 0.25 + (rng() - 0.5) * 2.5,
            4.8 + rng() * 2.6,
            state.vel.z * 0.25 + (rng() - 0.5) * 2.5,
            1.6,
            4.8,
            1.4,
            rng() < 0.5 ? '#302826' : '#4a3d38',
          );
        }
        p.sparkAccum += dt;
        if (p.sparkAccum >= 0.26) {
          p.sparkAccum -= 0.26;
          vfx.spawnSpark(
            p.worldPos.x + (rng() - 0.5) * 1.8,
            p.worldPos.y + 0.5,
            p.worldPos.z + (rng() - 0.5) * 1.8,
            (rng() - 0.5) * 10,
            3 + rng() * 6,
            (rng() - 0.5) * 10,
            2.1,
            0.14,
            '#9fe8ff',
          );
        }
      }
    }

    return { timeScale: 1.0, justCompleted: false };
  }

  function syncVisuals(dt, elapsed) {
    shieldUniforms.uTime.value = elapsed;
    shieldUniforms.uHitPulse.value = state.shieldHitPulse;
    for (let i = 0; i < partsList.length; i++) {
      const p = partsList[i];
      if (p.alive && p.propDisc) {
        p.propDisc.rotation.z += 28 * dt;
      }
    }
  }

  /** 为玩家飞行控制器提供的 80 单位飞艇舰体防撞胶囊 */
  const hullCollider = {
    test(pos, radius, outHit) {
      if (!state.active) return false;
      const maxR = 10.6 + radius;
      const distSq = closestPointOnSegment(
        pos.x,
        pos.y,
        pos.z,
        _bowWorld.x,
        _bowWorld.y,
        _bowWorld.z,
        _sternWorld.x,
        _sternWorld.y,
        _sternWorld.z,
        _closest,
      );
      if (distSq < maxR * maxR) {
        const dist = Math.sqrt(Math.max(distSq, 1e-6));
        outHit.normal.set(
          (pos.x - _closest.x) / dist,
          (pos.y - _closest.y) / dist,
          (pos.z - _closest.z) / dist,
        );
        outHit.penetration = maxR - dist;
        return true;
      }
      return false;
    },
  };

  /** 获取 HUD 展示用的 Boss 血量与 6 部位存活汇总 */
  function getHudStatus() {
    const alive = countAliveParts();
    let totalMax = state.bridgeMaxHp;
    let totalCur = state.bridgeHp;
    for (let i = 0; i < partsList.length; i++) {
      totalMax += partsList[i].maxHp;
      totalCur += partsList[i].alive ? partsList[i].hp : 0;
    }
    return {
      active: state.active,
      phase: state.phase,
      hpRatio: clamp(totalCur / Math.max(1, totalMax), 0, 1),
      turretsAlive: alive.turrets,
      enginesAlive: alive.engines,
      shielded: state.phase === 'shielded',
      name: '利维坦号 · 钢铁飞艇母舰',
    };
  }

  /** 供多视角确定性验收直接置损指定部位 */
  function forceDestroyPart(idx, vfx) {
    const p = partsList[idx];
    if (!p || !p.alive) return;
    p.alive = false;
    p.hp = 0;
    p.intactGroup.visible = false;
    p.destroyedMesh.visible = true;
    syncWorldPositions();
    if (vfx) {
      for (let k = 0; k < 4; k++) {
        vfx.spawnSmoke(
          p.worldPos.x,
          p.worldPos.y + 1.2 + k * 2.2,
          p.worldPos.z,
          0,
          4.5,
          0,
          2.0,
          5.2,
          1.4,
          k % 2 === 0 ? '#302826' : '#4a3d38',
        );
      }
      vfx.spawnSpark(p.worldPos.x, p.worldPos.y + 1.0, p.worldPos.z, 0, 2, 0, 3.0, 0.4, '#9fe8ff');
    }
  }

  function reset() {
    state.active = false;
    state.phase = 'idle';
    state.bridgeHp = state.bridgeMaxHp;
    state.shieldHitPulse = 0;
    state.finaleTimer = 0;
    state.finaleExplosionIdx = 0;
    state.pitch = 0;
    state.roll = 0;
    root.visible = false;
    shieldMesh.visible = true;
    bridgeMesh.visible = true;
    bridgeCharred.visible = false;

    for (let i = 0; i < partsList.length; i++) {
      const p = partsList[i];
      p.alive = true;
      p.hp = p.maxHp;
      p.intactGroup.visible = true;
      p.destroyedMesh.visible = false;
      p.flakTimer = 1.5 + i * 0.7;
      p.smokeAccum = 0;
      p.sparkAccum = 0;
    }
  }

  function dispose() {
    for (const d of disposables) d.dispose();
  }

  return {
    root,
    state,
    partsList,
    warmupObjects,
    hullCollider,
    isActive: () => state.active,
    getCenter: () => state.pos,
    spawn,
    resolveTarget,
    appendTargets,
    applyProjectileHit,
    stepFixed,
    syncVisuals,
    syncWorldPositions,
    getHudStatus,
    forceDestroyPart,
    reset,
    dispose,
  };
}
