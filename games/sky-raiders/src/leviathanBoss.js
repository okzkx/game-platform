/**
 * L2 80 单位钢铁飞艇母舰 Boss《利维坦号（Leviathan Dreadnought）》
 * 职责边界：24 棱雪茄流线硬壳飞艇（最粗处位于前 40%，暖卡其帆布 + 枪灰装甲 + 14 道黄铜肋环 + X 型黄铜边尾翼，
 * 无矩形背板）、4 座独立防空 Flak 炮塔（修正倒装舷炮追踪符号）、2 具外挂涡轮引擎舱、全艇包裹式正面菲涅耳护盾泡；
 * 热循环零堆分配，全破后触发 3.2s 慢动作 8 处连环解体与 100% 零残留复位。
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
  createBrassPropDiscMaterial,
  createCelToonMaterial,
  createInkOutlineMaterial,
  createRivetedPanelTexture,
  mergeStaticParts,
  mirrorGeometryX,
  SKY_PALETTE,
} from './nprPipeline.js';

const BOSS_LENGTH = 80.0;
const BOSS_HALF_LEN = BOSS_LENGTH * 0.5;
const BOSS_CRUISE_ALT = 64.0;
const BOSS_ORBIT_RADIUS = 112.0;
const FINALE_DURATION = 3.2;

/** 离屏生成六边形能量护盾纹理 */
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
  tex.repeat.set(4, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 评估雪茄流线飞艇剖面半径（最粗处位于前 40%，首圆润尾渐尖，杜绝圆柱体观感） */
function evalCigarRadius(z) {
  const u = clamp(z / BOSS_HALF_LEN, -0.995, 0.995);
  // 轻微前移峰值使最粗处落在前 40%（u ≈ -0.2）
  const shifted = u < -0.2 ? (u + 0.2) / 0.8 : (u + 0.2) / 1.2;
  const rBase = 9.8 * Math.pow(Math.max(0.002, 1.0 - shifted * shifted), 0.48);
  return Math.max(0.15, rBase);
}

export function createLeviathanBoss(celUniforms) {
  const root = new THREE.Group();
  root.visible = false;
  const disposables = [];
  const warmupObjects = [root];
  const rng = createRng(122280);

  const rivetTex = createRivetedPanelTexture(256, 8);
  rivetTex.repeat.set(6, 3);
  const hexTex = createHexShieldTexture(128);

  const hullToonMat = createCelToonMaterial('#ffffff', celUniforms, {
    map: rivetTex,
    vertexColors: true,
    specHardCut: 0.92,
    rimGain: 1.15,
    shadowLift: 0.36,
  });
  const partToonMat = createCelToonMaterial('#ffffff', celUniforms, {
    vertexColors: true,
    specHardCut: 0.9,
    rimGain: 1.05,
    shadowLift: 0.3,
  });
  const charredMat = createCelToonMaterial(SKY_PALETTE.bossCharred, celUniforms, {
    emissive: '#ff5c1a',
    emissiveIntensity: 0.62,
  });
  const hullInkMat = createInkOutlineMaterial('airship');
  const partInkMat = createInkOutlineMaterial('airshipPart');
  const propDiscMat = createBrassPropDiscMaterial(celUniforms);

  disposables.push(
    rivetTex,
    hexTex,
    hullToonMat,
    partToonMat,
    charredMat,
    hullInkMat,
    partInkMat,
    propDiscMat,
  );

  // 1. 80 单位雪茄流线飞艇主舰体（24 棱暖卡其帆布 + 枪灰装甲龙骨桁架 + 14 道黄铜肋环 + X 型黄铜边尾翼）
  const _m = new THREE.Matrix4();
  const hullParts = [];

  const profilePts = [];
  const segsZ = 22;
  for (let i = 0; i <= segsZ; i++) {
    const z = -BOSS_HALF_LEN + (i / segsZ) * BOSS_LENGTH;
    const r = i === 0 || i === segsZ ? 0.08 : evalCigarRadius(z);
    profilePts.push(new THREE.Vector2(r, z));
  }
  const envelopeGeo = new THREE.LatheGeometry(profilePts, 24);
  // 绕 X 轴正旋 +90° 使轮廓坐标 y=z 精确对齐 +Z（前 40% 最粗且与 14 道黄铜肋环严丝合缝）
  envelopeGeo.rotateX(Math.PI / 2);
  hullParts.push({ geo: envelopeGeo, color: SKY_PALETTE.bossCanvas });

  // 14 道立体 Torus 黄铜与枪灰铆钉肋环（紧贴雪茄外径零悬空）
  for (let i = 0; i < 14; i++) {
    const z = -33 + i * 5.05;
    const ribR = evalCigarRadius(z) + 0.04;
    const rib = new THREE.TorusGeometry(ribR, 0.28, 8, 24);
    hullParts.push({
      geo: rib,
      matrix: _m.clone().makeTranslation(0, 0, z),
      color: i % 2 === 0 ? SKY_PALETTE.brassBright : SKY_PALETTE.bossArmor,
    });
  }

  // 顶部与腹部三角桁架龙骨条（替代矩形平板，呈现硬核铆接桁架机械感）
  for (let k = 0; k < 8; k++) {
    const z = -22 + k * 6.2;
    const rTop = evalCigarRadius(z);
    const spineSeg = new THREE.CylinderGeometry(0.65, 1.15, 5.8, 3);
    spineSeg.rotateX(Math.PI / 2);
    hullParts.push({
      geo: spineSeg,
      matrix: _m.clone().makeTranslation(0, rTop - 0.15, z),
      color: SKY_PALETTE.bossArmor,
    });
  }

  // 猩红王牌前部环带与黄铜铆钉舰首整流锥
  const bandZ = -21;
  const bandR1 = evalCigarRadius(bandZ - 1.9) + 0.12;
  const bandR2 = evalCigarRadius(bandZ + 1.9) + 0.12;
  const redBand = new THREE.CylinderGeometry(bandR1, bandR2, 3.8, 24, 1, true);
  redBand.rotateX(Math.PI / 2);
  hullParts.push({ geo: redBand, matrix: _m.clone().makeTranslation(0, 0, bandZ), color: '#b8322a' });

  const noseCone = new THREE.ConeGeometry(3.2, 4.6, 16);
  noseCone.rotateX(-Math.PI / 2);
  hullParts.push({ geo: noseCone, matrix: _m.clone().makeTranslation(0, 0, -BOSS_HALF_LEN - 0.6), color: SKY_PALETTE.brassBright });

  // X 型 4 片实体梯形黄铜包边尾翼（45° 对角展开，闭口流线后掠实体翼面 + 贴合黄铜前缘加强梁）
  const baseFinGeo = new THREE.BoxGeometry(10.8, 0.56, 11.2, 1, 1, 1);
  const fPos = baseFinGeo.attributes.position;
  for (let i = 0; i < fPos.count; i++) {
    const u = (fPos.getX(i) + 5.4) / 10.8;
    const z = fPos.getZ(i);
    const y = fPos.getY(i);
    const chordScale = 1.0 - 0.34 * u;
    const sweepZ = 2.0 * u;
    const thickScale = 1.0 - 0.38 * u;
    fPos.setXYZ(i, u * 10.8, y * thickScale, z * chordScale + sweepZ);
  }
  baseFinGeo.computeVertexNormals();
  const baseTrimGeo = new THREE.BoxGeometry(11.3, 0.68, 0.72);
  baseTrimGeo.rotateY(-0.346);
  baseTrimGeo.translate(5.4, 0, -3.65);
  for (let k = 0; k < 4; k++) {
    const ang = Math.PI * 0.25 + (k * Math.PI) / 2;
    const fGeo = baseFinGeo.clone();
    const fm = new THREE.Matrix4()
      .makeTranslation(0, 0, 28.6)
      .multiply(new THREE.Matrix4().makeRotationZ(ang))
      .multiply(new THREE.Matrix4().makeTranslation(4.4, 0, 0));
    hullParts.push({ geo: fGeo, matrix: fm, color: k % 2 === 0 ? '#b8322a' : SKY_PALETTE.bossArmor });
    const trimGeo = baseTrimGeo.clone();
    hullParts.push({ geo: trimGeo, matrix: fm.clone(), color: SKY_PALETTE.brassBright });
  }
  baseFinGeo.dispose();
  baseTrimGeo.dispose();

  // 左右外挂涡轮引擎支撑桁架与外露黄铜蒸汽管路
  const pylonR = new THREE.BoxGeometry(7.2, 1.35, 3.0);
  const pylonL = mirrorGeometryX(pylonR);
  hullParts.push({ geo: pylonR, matrix: _m.clone().makeTranslation(11.8, -2.5, 6.0), color: SKY_PALETTE.brassDark });
  hullParts.push({ geo: pylonL, matrix: _m.clone().makeTranslation(-11.8, -2.5, 6.0), color: SKY_PALETTE.brassDark });
  const pipeR = new THREE.CylinderGeometry(0.42, 0.42, 7.6, 8);
  pipeR.rotateZ(Math.PI / 2);
  const pipeL = mirrorGeometryX(pipeR);
  hullParts.push({ geo: pipeR, matrix: _m.clone().makeTranslation(11.6, -1.2, 4.6), color: SKY_PALETTE.brassBright });
  hullParts.push({ geo: pipeL, matrix: _m.clone().makeTranslation(-11.6, -1.2, 4.6), color: SKY_PALETTE.brassBright });

  const mergedHullGeo = mergeStaticParts(hullParts);
  for (let i = 0; i < hullParts.length; i++) hullParts[i].geo.dispose();
  disposables.push(mergedHullGeo);

  const hullMesh = new THREE.Mesh(mergedHullGeo, hullToonMat);
  const hullOutline = new THREE.Mesh(mergedHullGeo, hullInkMat);
  root.add(hullMesh, hullOutline);

  // 2. 精细腹部装甲指挥吊舱（驾驶舱 + 两侧小副引擎舱 + 外露黄铜管路）
  const bridgeGroup = new THREE.Group();
  bridgeGroup.position.set(0, -11.2, -12.0);
  const bHull = new THREE.BoxGeometry(6.2, 4.0, 14.0);
  const bDeck = new THREE.CylinderGeometry(3.1, 3.6, 4.0, 10);
  const bWin = new THREE.BoxGeometry(5.2, 1.15, 3.0);
  const bSidePodR = new THREE.CylinderGeometry(1.15, 1.35, 6.2, 10);
  bSidePodR.rotateX(Math.PI / 2);
  const bSidePodL = mirrorGeometryX(bSidePodR);
  const bridgeGeo = mergeStaticParts([
    { geo: bHull, color: SKY_PALETTE.bossArmor },
    { geo: bDeck, matrix: _m.clone().makeTranslation(0, 0, -7.0), color: SKY_PALETTE.brassBright },
    { geo: bWin, matrix: _m.clone().makeTranslation(0, 0.35, -7.6), color: '#ffd978' },
    { geo: bSidePodR, matrix: _m.clone().makeTranslation(4.1, -0.35, 1.2), color: SKY_PALETTE.bossHighlight },
    { geo: bSidePodL, matrix: _m.clone().makeTranslation(-4.1, -0.35, 1.2), color: SKY_PALETTE.bossHighlight },
  ]);
  bHull.dispose();
  bDeck.dispose();
  bWin.dispose();
  bSidePodR.dispose();
  bSidePodL.dispose();
  disposables.push(bridgeGeo);

  const bridgeMesh = new THREE.Mesh(bridgeGeo, partToonMat);
  const bridgeInk = new THREE.Mesh(bridgeGeo, partInkMat);
  const bridgeCharred = new THREE.Mesh(bridgeGeo, charredMat);
  bridgeCharred.visible = false;
  bridgeGroup.add(bridgeMesh, bridgeInk, bridgeCharred);
  root.add(bridgeGroup);

  // 全艇外扩包裹式正面纯菲涅耳六边能量护盾泡（半轴按尾翼外包盒外扩 >=12% 严禁穿出，附流动扫光且封顶防亮云过曝）
  const shieldGeo = new THREE.SphereGeometry(1.0, 28, 20);
  shieldGeo.scale(25.2, 22.8, 56.5);
  const shieldUniforms = {
    uTime: celUniforms.uTime,
    uHexMap: { value: hexTex },
    uHitPulse: { value: 0 },
  };
  const shieldMat = configureAdditiveAlphaSafe(
    new THREE.ShaderMaterial({
      uniforms: shieldUniforms,
      side: THREE.FrontSide,
      toneMapped: false,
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
          float fres = pow(1.0 - ndv, 2.9);
          float hex = texture2D(uHexMap, vUv * vec2(9.0, 4.5) + vec2(uTime * 0.05, -uTime * 0.03)).a;
          float scan = smoothstep(0.92, 0.99, sin(vUv.x * 18.0 - uTime * 2.4)) * 0.22;
          float alpha = clamp(fres * 0.42 + hex * fres * 0.34 + scan * fres + uHitPulse * 0.24, 0.0, 0.54);
          vec3 col = mix(vec3(0.26, 0.78, 0.98), vec3(0.86, 0.96, 1.0), clamp(scan * 2.0 + uHitPulse * 0.6, 0.0, 1.0));
          gl_FragColor = vec4(col, alpha);
        }
      `,
    }),
  );
  const shieldMesh = new THREE.Mesh(shieldGeo, shieldMat);
  shieldMesh.position.set(0, 0.4, 1.5);
  shieldMesh.renderOrder = 9;
  root.add(shieldMesh);
  disposables.push(shieldGeo, shieldMat);
  warmupObjects.push(shieldMesh, bridgeCharred);

  // 3. 4 座独立旋转防空 Flak 炮塔 + 2 具外挂涡轮引擎舱
  const partsList = [];

  const tBase = new THREE.CylinderGeometry(2.1, 2.5, 1.2, 12);
  const tDome = new THREE.SphereGeometry(1.9, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
  const tGunL = new THREE.CylinderGeometry(0.24, 0.3, 4.4, 8);
  tGunL.rotateX(Math.PI / 2);
  const tGunR = mirrorGeometryX(tGunL);
  const turretIntactGeo = mergeStaticParts([
    { geo: tBase, color: SKY_PALETTE.bossArmor },
    { geo: tDome, matrix: _m.clone().makeTranslation(0, 0.5, 0), color: SKY_PALETTE.brassBright },
    { geo: tGunL, matrix: _m.clone().makeTranslation(-0.62, 1.15, -2.4), color: '#2b221e' },
    { geo: tGunR, matrix: _m.clone().makeTranslation(0.62, 1.15, -2.4), color: '#2b221e' },
  ]);
  const tCrater = new THREE.CylinderGeometry(1.75, 2.35, 0.95, 10);
  const turretDestroyedGeo = mergeStaticParts([{ geo: tCrater, color: SKY_PALETTE.bossCharred }]);
  tBase.dispose();
  tDome.dispose();
  tGunL.dispose();
  tGunR.dispose();
  tCrater.dispose();
  disposables.push(turretIntactGeo, turretDestroyedGeo);

  const eCasing = new THREE.CylinderGeometry(2.6, 2.9, 8.6, 14);
  eCasing.rotateX(Math.PI / 2);
  const eRing = new THREE.TorusGeometry(3.05, 0.42, 8, 16);
  const ePipe = new THREE.CylinderGeometry(0.45, 0.5, 3.2, 8);
  const engineIntactGeo = mergeStaticParts([
    { geo: eCasing, color: SKY_PALETTE.bossArmor },
    { geo: eRing, matrix: _m.clone().makeTranslation(0, 0, 3.4), color: SKY_PALETTE.brassBright },
    { geo: eRing, matrix: _m.clone().makeTranslation(0, 0, -3.2), color: SKY_PALETTE.brassDark },
    { geo: ePipe, matrix: _m.clone().makeTranslation(0, 2.5, -1.2), color: '#b8322a' },
  ]);
  const eWreck = new THREE.CylinderGeometry(2.1, 2.5, 6.2, 10);
  eWreck.rotateX(Math.PI / 2);
  const engineDestroyedGeo = mergeStaticParts([{ geo: eWreck, color: SKY_PALETTE.bossCharred }]);
  eCasing.dispose();
  eRing.dispose();
  ePipe.dispose();
  eWreck.dispose();
  disposables.push(engineIntactGeo, engineDestroyedGeo);

  const engPropGeo = new THREE.PlaneGeometry(6.2, 6.2);
  disposables.push(engPropGeo);

  const partSpecs = [
    { id: 'turret_bow_top', kind: 'turret', label: '舰首防空炮塔', pos: [0, 9.8, -15.5], upsideDown: false, hp: 135, hitRadius: 4.5 },
    { id: 'turret_stern_top', kind: 'turret', label: '舰尾防空炮塔', pos: [0, 9.2, 12.5], upsideDown: false, hp: 135, hitRadius: 4.5 },
    { id: 'turret_port', kind: 'turret', label: '左舷高射炮塔', pos: [-9.2, -2.5, -14.5], upsideDown: true, hp: 135, hitRadius: 4.5 },
    { id: 'turret_starboard', kind: 'turret', label: '右舷高射炮塔', pos: [9.2, -2.5, -14.5], upsideDown: true, hp: 135, hitRadius: 4.5 },
    { id: 'engine_port', kind: 'engine', label: '左舷涡轮引擎舱', pos: [-15.8, -2.6, 6.0], upsideDown: false, hp: 180, hitRadius: 5.4 },
    { id: 'engine_starboard', kind: 'engine', label: '右舷涡轮引擎舱', pos: [15.8, -2.6, 6.0], upsideDown: false, hp: 180, hitRadius: 5.4 },
  ];

  const state = {
    active: false,
    phase: 'idle',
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

  // 预分配主舰桥锁定目标引用（热循环零堆分配）
  const bridgeTargetView = {
    kind: 'boss_bridge',
    id: 'boss_bridge',
    pos: state.bridgeWorldPos,
    vel: state.vel,
    radius: 8.5,
    label: '主舰桥核心',
  };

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

    const worldPos = new THREE.Vector3();
    partsList.push({
      index: i,
      id: sp.id,
      kind: sp.kind,
      label: sp.label,
      upsideDown: sp.upsideDown,
      localPos: new THREE.Vector3(sp.pos[0], sp.pos[1], sp.pos[2]),
      worldPos,
      targetView: {
        kind: 'boss_part',
        index: i,
        id: sp.id,
        pos: worldPos,
        vel: state.vel,
        radius: sp.hitRadius,
        label: sp.label,
      },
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

  // 模块级复用返回结构体（杜绝 120Hz/240Hz 热循环堆分配）
  const _aliveSummary = { turrets: 4, engines: 2, total: 6 };
  const _stepResult = { timeScale: 1.0, justCompleted: false };
  const _hudStatus = {
    active: false,
    phase: 'idle',
    hpRatio: 1,
    turretsAlive: 4,
    enginesAlive: 2,
    shielded: false,
    name: '利维坦号 · 钢铁飞艇母舰',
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
    state.bridgeWorldPos.set(0, -11.2, -12.0).applyMatrix4(root.matrixWorld);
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
    _aliveSummary.turrets = turrets;
    _aliveSummary.engines = engines;
    _aliveSummary.total = turrets + engines;
    return _aliveSummary;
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
      if (p.alive) outList.push(p.targetView);
    }
    if (state.phase === 'vulnerable') {
      outList.push(bridgeTargetView);
    }
  }

  function applyProjectileHit(pos, dmg, isMissile, vfx, stageAtmosphere, playerFlight, onScore, emitEvent) {
    if (!state.active || state.phase === 'dying' || state.phase === 'dead') return false;
    const pad = isMissile ? 3.0 : 1.0;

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
          const rem = countAliveParts();
          if (emitEvent) emitEvent('part_destroy', { id: p.id, label: p.label, totalAlive: rem.total });

          if (rem.total === 0 && state.phase === 'shielded') {
            state.phase = 'vulnerable';
            shieldMesh.visible = false;
            vfx.spawnExplosion(state.bridgeWorldPos, 1.5, stageAtmosphere, emitEvent);
            if (emitEvent) emitEvent('boss_shield_down', { pos: state.bridgeWorldPos });
          }
        }
        return true;
      }
    }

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
    if (hullDistSq <= (9.6 + pad * 0.5) ** 2) {
      vfx.spawnSpark(pos.x, pos.y, pos.z, 0, 0, 0, 1.1, 0.1, '#d8e4f0');
      return true;
    }

    return false;
  }

  function stepFixed(dt, playerFlight, vfx, stageAtmosphere, emitEvent) {
    _stepResult.timeScale = 1.0;
    _stepResult.justCompleted = false;
    if (!state.active) return _stepResult;

    if (state.shieldHitPulse > 0) state.shieldHitPulse = Math.max(0, state.shieldHitPulse - dt * 4.5);

    if (state.phase === 'dying') {
      state.finaleTimer += dt;
      state.pitch = expDamp(state.pitch, -0.34, 1.4, dt);
      state.roll = expDamp(state.roll, 0.42, 1.2, dt);
      state.pos.y = Math.max(14, state.pos.y - 7.5 * dt);
      syncWorldPositions();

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
        _stepResult.justCompleted = true;
        return _stepResult;
      }
      _stepResult.timeScale = 0.28;
      return _stepResult;
    }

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
    state.yaw = wrapAngle(Math.atan2(-dx, -dz));

    // 单侧引擎被毁引发醒目侧倾（5.5° / 台）
    const portAlive = partsList[4].alive ? 1 : 0;
    const stbdAlive = partsList[5].alive ? 1 : 0;
    const listRoll = (stbdAlive - portAlive) * THREE.MathUtils.degToRad(5.5);
    state.roll = expDamp(state.roll, listRoll, 2.2, dt);
    state.pitch = expDamp(state.pitch, alive.engines === 0 ? -0.07 : 0, 1.6, dt);

    syncWorldPositions();

    const pPos = playerFlight.state.pos;
    const pVel = playerFlight.state.vel;
    for (let i = 0; i < partsList.length; i++) {
      const p = partsList[i];
      if (p.alive) {
        if (p.kind === 'turret') {
          const locP = _predPos.copy(pPos).sub(p.worldPos);
          const dist = locP.length();
          // 倒装舷炮局部 Y 轴朝下，绕 Y 轴水平转向须取反以精准瞄向玩家
          const yawLocal = Math.atan2(locP.x, locP.z) - state.yaw + Math.PI;
          p.intactGroup.rotation.y = p.upsideDown ? -yawLocal : yawLocal;
          p.flakTimer -= dt;
          if (p.flakTimer <= 0 && dist < 240 && dist > 22) {
            p.flakTimer = 2.6 + rng() * 1.4;
            const leadT = clamp(dist / 135, 0.35, 1.05);
            _predPos.copy(pPos).addScaledVector(pVel, leadT);
            _predPos.x += (rng() - 0.5) * 14;
            _predPos.y = Math.max(8, _predPos.y + (rng() - 0.5) * 10);
            _predPos.z += (rng() - 0.5) * 14;
            vfx.spawnFlakCloud(_predPos, 5.4);
          }
        }
      } else {
        // 已摧毁部位持续升起三段受光棕灰卡通烟雾（#8A7A6A / #6A5A4E）与青蓝电火花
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
            1.4,
            4.2,
            1.35,
            rng() < 0.55 ? '#7c6c60' : '#5e4e44',
          );
        }
        p.sparkAccum += dt;
        if (p.sparkAccum >= 0.24) {
          p.sparkAccum -= 0.24;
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

    return _stepResult;
  }

  function syncVisuals() {
    shieldUniforms.uHitPulse.value = state.shieldHitPulse;
  }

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

  function getHudStatus() {
    const alive = countAliveParts();
    let totalMax = state.bridgeMaxHp;
    let totalCur = state.bridgeHp;
    for (let i = 0; i < partsList.length; i++) {
      totalMax += partsList[i].maxHp;
      totalCur += partsList[i].alive ? partsList[i].hp : 0;
    }
    _hudStatus.active = state.active;
    _hudStatus.phase = state.phase;
    _hudStatus.hpRatio = clamp(totalCur / Math.max(1, totalMax), 0, 1);
    _hudStatus.turretsAlive = alive.turrets;
    _hudStatus.enginesAlive = alive.engines;
    _hudStatus.shielded = state.phase === 'shielded';
    return _hudStatus;
  }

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
          p.worldPos.y + 1.2 + k * 2.0,
          p.worldPos.z,
          0,
          4.2,
          0,
          1.6,
          4.2,
          1.35,
          k % 2 === 0 ? '#7c6c60' : '#5e4e44',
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
