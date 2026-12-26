/**
 * L2 3D 宫崎骏风卡通鹈鹕与全身绑定（双腿 2-Bone 解析 IK 踩踏 + 左倾 9° 撑地、双翼搭把 IK、
 * S 型灵动脖颈、追视眨眼大眼、可张合大喙 + 弹簧大喉囊、10 质点 Verlet 红白围巾）
 * 职责边界：全部镜像左右部位统一经 mirrorGeometryX 翻绕序，严禁负缩放；热循环零分配。
 */
import * as THREE from 'three';
import {
  BIKE_DIMS,
  alignLimbSegment,
  clamp,
  computePedalPositions,
  lerp,
  mirrorGeometryX,
  solveTwoBoneIK,
  worldOffsetToBikeLocal,
} from './mathKinematics.js';
import { createVerletScarf, createSpringPouch } from './verletPhysics.js';

/** 构造带根部原点的分段肢体网格（沿 +Y 轴长 len，方便 alignLimbSegment 零扭转对齐） */
function createLimbGeo(len, rTop, rBot) {
  const geo = new THREE.CylinderGeometry(rTop, rBot, len, 12);
  geo.translate(0, len * 0.5, 0);
  return geo;
}

/** 构造三趾橘红脚蹼几何（原点位于踝关节，底面位于 y = -SOLE_OFFSET，脚趾指向 -Z 前方） */
function createWebbedFootGeo() {
  const shape = new THREE.Shape();
  // 在 XY 平面绘制三趾连蹼剪影（之后放平到 XZ 平面）
  shape.moveTo(-0.026, 0.045);
  shape.lineTo(-0.068, -0.095);
  shape.quadraticCurveTo(-0.032, -0.075, 0.0, -0.115);
  shape.quadraticCurveTo(0.032, -0.075, 0.068, -0.095);
  shape.lineTo(0.026, 0.045);
  shape.quadraticCurveTo(0.0, 0.065, -0.026, 0.045);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.024,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.005,
    bevelSegments: 2,
  });
  geo.rotateX(Math.PI / 2);
  // 精校准脚底面位于 y = -BIKE_DIMS.SOLE_OFFSET（-0.028）
  geo.computeBoundingBox();
  const minY = geo.boundingBox.min.y;
  geo.translate(0, -BIKE_DIMS.SOLE_OFFSET - minY, 0);
  return geo;
}

/** 构造带层次羽瓣的单片翼段几何（沿 +Y 展开，经 mirrorGeometryX 安全复制给右翼） */
function createWingFeatherGeo(len, width, thickness) {
  const geo = new THREE.SphereGeometry(0.5, 14, 10);
  geo.scale(thickness, len, width);
  geo.translate(0, len * 0.5, 0);
  return geo;
}

/** 为鹈鹕羽躯注入菲涅耳暖橙/冷蓝轮廓光，确保白羽在奶油墙前与逆光机位下边缘清晰分离 */
function attachPelicanRimShader(mat, rimUniforms) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = rimUniforms.uRimColor;
    shader.uniforms.uRimStrength = rimUniforms.uRimStrength;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform vec3 uRimColor;
         uniform float uRimStrength;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         float rimF = pow(1.0 - clamp(abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.0, 1.0), 1.9);
         totalEmissiveRadiance += uRimColor * rimF * uRimStrength * 1.45;`,
      );
  };
  mat.customProgramCacheKey = () => 'pelican_rim_v2';
  return mat;
}

/** 离屏 Canvas 生成撑地脚底柔边接触阴影贴图（加浓中心接触影，确保撑地踏实不悬空） */
function createFootShadowTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 3, 32, 32, 30);
  g.addColorStop(0, 'rgba(26, 15, 6, 0.85)');
  g.addColorStop(0.5, 'rgba(28, 17, 7, 0.46)');
  g.addColorStop(0.82, 'rgba(28, 17, 7, 0.14)');
  g.addColorStop(1, 'rgba(28, 17, 7, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 构造贴合下喙一路自然垂坠至喉部的水滴形软皮囊网格（非圆球气球） */
function createTeardropPouchGeometry() {
  const geo = new THREE.SphereGeometry(0.11, 22, 16);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const tY = y / 0.11;
    const tZ = z / 0.11;
    const droop = tY < 0 ? 1.0 + Math.abs(tY) * 0.42 * (0.45 + 0.55 * (tZ * 0.5 + 0.5)) : 0.40;
    const widthTaper = (1.0 - Math.max(0, -tZ) * 0.52) * (tY < 0 ? 0.78 : 0.92);
    x *= 0.62 * widthTaper;
    y *= 0.76 * droop;
    z *= 1.50;
    if (tY < 0) z += Math.abs(tY) * 0.032;
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/** 创建完整 3D 卡通鹈鹕及其全身运动学绑定（挂载于 bikeTiltGroup 内部） */
export function createPelicanRig() {
  const root = new THREE.Group();
  root.name = 'pelican_rig';

  const rimUniforms = {
    uRimColor: { value: new THREE.Color(0xffb066) },
    uRimStrength: { value: 0.42 },
  };
  const footShadowTex = createFootShadowTexture();

  const mats = {
    feather: attachPelicanRimShader(
      new THREE.MeshPhysicalMaterial({
        color: 0xf9f5eb,
        roughness: 0.80,
        metalness: 0.0,
        sheen: 0.45,
        sheenColor: new THREE.Color(0xfff8e6),
        sheenRoughness: 0.65,
      }),
      rimUniforms,
    ),
    featherShade: attachPelicanRimShader(
      new THREE.MeshPhysicalMaterial({
        color: 0xe6dcc8,
        roughness: 0.84,
        sheen: 0.35,
      }),
      rimUniforms,
    ),
    wingTip: new THREE.MeshStandardMaterial({
      color: 0x3f434a, // 鹈鹕翼梢典雅炭灰飞羽
      roughness: 0.78,
    }),
    beak: new THREE.MeshPhysicalMaterial({
      color: 0xf29938,
      roughness: 0.42,
      metalness: 0.0,
      clearcoat: 0.60,
      clearcoatRoughness: 0.22,
    }),
    beakTip: new THREE.MeshStandardMaterial({
      color: 0xd9483b,
      roughness: 0.45,
    }),
    pouch: new THREE.MeshPhysicalMaterial({
      color: 0xf4c28c,
      roughness: 0.62,
      metalness: 0.0,
      clearcoat: 0.14,
      sheen: 0.22,
      sheenColor: new THREE.Color(0xffe4be),
    }),
    legOrange: new THREE.MeshStandardMaterial({
      color: 0xea7a2e,
      roughness: 0.58,
    }),
    eyeWhite: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.18 }),
    pupil: new THREE.MeshStandardMaterial({ color: 0x1b1e24, roughness: 0.12 }),
  };

  // 1. 圆润躯干组（稳坐棕皮车座之上，随冲刺前倾、随蹬踏轻微左右摇摆与上下起伏）
  const bodyGroup = new THREE.Group();
  bodyGroup.position.set(0, 0.99, 0.23);
  root.add(bodyGroup);

  // 主羽躯（饱满梨形胸腹 + 尾羽翘起）
  const torso = new THREE.Mesh(new THREE.SphereGeometry(0.24, 24, 18), mats.feather);
  torso.scale.set(0.92, 1.08, 1.18);
  torso.castShadow = true;
  torso.receiveShadow = true;
  bodyGroup.add(torso);

  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.19, 18, 14), mats.featherShade);
  belly.position.set(0, -0.07, -0.09);
  belly.scale.set(0.86, 0.92, 0.92);
  bodyGroup.add(belly);

  // 层叠翘尾羽（3 片）
  for (let i = -1; i <= 1; i++) {
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.22, 10), i === 0 ? mats.feather : mats.featherShade);
    tail.position.set(i * 0.055, -0.04, 0.27);
    tail.rotation.set(Math.PI * 0.58, i * 0.16, 0);
    tail.scale.set(0.8, 1, 0.45);
    tail.castShadow = true;
    bodyGroup.add(tail);
  }

  // 2. 灵动 S 型脖颈、头部、头顶蓬松羽冠、追视眨眼大眼、可张合大喙与弹簧大喉囊
  const neckPivot = new THREE.Group();
  neckPivot.position.set(0, 0.19, -0.14);
  bodyGroup.add(neckPivot);

  const neckCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.02, 0.03),
    new THREE.Vector3(0, 0.11, -0.04),
    new THREE.Vector3(0, 0.24, -0.02),
    new THREE.Vector3(0, 0.34, -0.06),
  ]);
  const neckMesh = new THREE.Mesh(new THREE.TubeGeometry(neckCurve, 16, 0.088, 14, false), mats.feather);
  neckMesh.castShadow = true;
  neckPivot.add(neckMesh);

  // 颈部红白条纹围巾结（Verlet 围巾锚点紧系此处）
  const collarRing = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.032, 10, 22), new THREE.MeshStandardMaterial({ color: 0xd9483b, roughness: 0.85 }));
  collarRing.rotation.x = Math.PI / 2 - 0.18;
  collarRing.position.set(0, 0.04, 0.0);
  neckPivot.add(collarRing);

  const scarfAnchorObj = new THREE.Object3D();
  scarfAnchorObj.position.set(0, 0.05, 0.105);
  neckPivot.add(scarfAnchorObj);

  // 头部枢纽（支持吞咽仰头、红灯左右张望与追视飞鱼）
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.36, -0.065);
  neckPivot.add(headGroup);

  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.142, 22, 16), mats.feather);
  cranium.scale.set(0.92, 0.96, 1.12);
  cranium.castShadow = true;
  headGroup.add(cranium);

  // 蓬松头顶 3 撮呆毛羽冠（随冲刺向后倾倒）
  const crestGroup = new THREE.Group();
  crestGroup.position.set(0, 0.12, 0.02);
  for (let c = 0; c < 3; c++) {
    const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.030 - c * 0.004, 0.12 - c * 0.015, 8), mats.feather);
    tuft.position.set(0, 0.03, c * 0.045);
    tuft.rotation.x = -0.35 - c * 0.25;
    crestGroup.add(tuft);
  }
  headGroup.add(crestGroup);

  // 左右大眼（眨眼眼睑 + 可追视瞳孔）
  const eyeLeftGroup = new THREE.Group();
  const eyeRightGroup = new THREE.Group();
  const pupilLeft = new THREE.Mesh(new THREE.SphereGeometry(0.025, 12, 10), mats.pupil);
  const pupilRight = new THREE.Mesh(new THREE.SphereGeometry(0.025, 12, 10), mats.pupil);
  const highlightGeo = new THREE.SphereGeometry(0.008, 8, 8);
  const highlightMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

  const eyeRimMat = new THREE.MeshStandardMaterial({ color: 0x262930, roughness: 0.55 });
  const eyeRimGeo = new THREE.TorusGeometry(0.048, 0.0055, 8, 20);

  for (const [side, eg, pupil] of [[-1, eyeLeftGroup, pupilLeft], [1, eyeRightGroup, pupilRight]]) {
    eg.position.set(side * 0.112, 0.038, -0.068);
    const sclera = new THREE.Mesh(new THREE.SphereGeometry(0.048, 14, 12), mats.eyeWhite);
    eg.add(sclera);
    // 细巧深色眼眶轮廓环，确保白羽衬托下远近视角均能清晰读出灵动大眼
    const rim = new THREE.Mesh(eyeRimGeo, eyeRimMat);
    rim.rotation.y = side * Math.PI * 0.38;
    rim.position.set(side * 0.012, 0, -0.012);
    eg.add(rim);
    pupil.position.set(side * 0.026, 0.002, -0.026);
    const gl = new THREE.Mesh(highlightGeo, highlightMat);
    gl.position.set(side * 0.010, 0.011, -0.015);
    pupil.add(gl);
    eg.add(pupil);
    headGroup.add(eg);
  }

  // 橘黄长上喙（喙长约头长 1.9 倍，修长标志性鹈鹕剪影，严守与前轮间距 >=0.08）
  const upperBeakPivot = new THREE.Group();
  upperBeakPivot.position.set(0, 0.005, -0.115);
  headGroup.add(upperBeakPivot);

  const upperBeakGeo = new THREE.CylinderGeometry(0.025, 0.074, 0.43, 14);
  upperBeakGeo.rotateX(-Math.PI / 2);
  upperBeakGeo.scale(1.02, 0.56, 1.0);
  upperBeakGeo.translate(0, 0.016, -0.21);
  const upperBeak = new THREE.Mesh(upperBeakGeo, mats.beak);
  upperBeak.castShadow = true;
  upperBeakPivot.add(upperBeak);

  // 向下微弯的经典鹈鹕橘红喙钩
  const beakHook = new THREE.Mesh(new THREE.ConeGeometry(0.019, 0.048, 10), mats.beakTip);
  beakHook.position.set(0, -0.008, -0.422);
  beakHook.rotation.x = Math.PI * 0.92;
  upperBeakPivot.add(beakHook);

  // 可张合下喙 + 暗红口腔内壁 + 贴合下喙自然垂坠的水滴形弹簧大喉囊
  const lowerJawPivot = new THREE.Group();
  lowerJawPivot.position.set(0, -0.008, -0.112);
  headGroup.add(lowerJawPivot);

  const lowerRimGeo = new THREE.CylinderGeometry(0.025, 0.070, 0.41, 14);
  lowerRimGeo.rotateX(-Math.PI / 2);
  lowerRimGeo.scale(0.96, 0.38, 1.0);
  lowerRimGeo.translate(0, -0.006, -0.202);
  lowerJawPivot.add(new THREE.Mesh(lowerRimGeo, mats.beak));

  const mouthCavityMat = new THREE.MeshStandardMaterial({ color: 0x8f2c28, roughness: 0.78 });
  const mouthCavity = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.056, 0.26, 12), mouthCavityMat);
  mouthCavity.rotation.x = -Math.PI / 2;
  mouthCavity.scale.set(0.86, 0.22, 1.0);
  mouthCavity.position.set(0, 0.004, -0.14);
  lowerJawPivot.add(mouthCavity);

  const pouchMesh = new THREE.Mesh(createTeardropPouchGeometry(), mats.pouch);
  pouchMesh.position.set(0, -0.044, -0.142);
  pouchMesh.castShadow = true;
  lowerJawPivot.add(pouchMesh);

  // 3. 10 质点 Verlet 红白条纹围巾（挂载于 bikeTiltGroup 空间以正确碰撞躯干与后轮）
  const scarf = createVerletScarf();
  root.add(scarf.group);
  const springPouch = createSpringPouch();

  // 4. 左右分节羽翼（2-Bone IK 搭车把，右翼网格由左翼经 mirrorGeometryX 安全翻绕序生成）
  const wingUpperGeoL = createWingFeatherGeo(BIKE_DIMS.WING_UPPER, 0.135, 0.062);
  const wingLowerGeoL = createWingFeatherGeo(BIKE_DIMS.WING_LOWER, 0.115, 0.048);
  const wingUpperGeoR = mirrorGeometryX(wingUpperGeoL);
  const wingLowerGeoR = mirrorGeometryX(wingLowerGeoL);

  const wingLUpper = new THREE.Mesh(wingUpperGeoL, mats.feather);
  const wingLLower = new THREE.Mesh(wingLowerGeoL, mats.featherShade);
  const wingRUpper = new THREE.Mesh(wingUpperGeoR, mats.feather);
  const wingRLower = new THREE.Mesh(wingLowerGeoR, mats.featherShade);
  for (const w of [wingLUpper, wingLLower, wingRUpper, wingRLower]) {
    w.castShadow = true;
    root.add(w);
  }
  // 翅梢炭灰飞羽点缀（挂载于前翼末梢）
  const tipGeo = new THREE.ConeGeometry(0.036, 0.11, 8);
  tipGeo.translate(0, 0.05, 0);
  const tipL = new THREE.Mesh(tipGeo, mats.wingTip);
  tipL.position.set(0, BIKE_DIMS.WING_LOWER * 0.82, 0.025);
  wingLLower.add(tipL);
  const tipR = new THREE.Mesh(mirrorGeometryX(tipGeo), mats.wingTip);
  tipR.position.set(0, BIKE_DIMS.WING_LOWER * 0.82, 0.025);
  wingRLower.add(tipR);

  // 5. 左右双腿（大腿 L1=0.336 / 小腿 L2=0.364，严守 0.48:0.52 比例，小腿渐细带踝节）与三趾橘红脚蹼
  const thighGeoL = createLimbGeo(BIKE_DIMS.LEG_UPPER, 0.036, 0.056);
  const shinGeoL = createLimbGeo(BIKE_DIMS.LEG_LOWER, 0.019, 0.031);
  const footGeoL = createWebbedFootGeo();

  const thighL = new THREE.Mesh(thighGeoL, mats.featherShade);
  const shinL = new THREE.Mesh(shinGeoL, mats.legOrange);
  const footL = new THREE.Mesh(footGeoL, mats.legOrange);
  // 采用 ZYX 欧拉序，令红绿灯停驻态的 -rollZ 精确抵消父级车身左倾零交叉微俯仰
  footL.rotation.order = 'ZYX';

  const thighR = new THREE.Mesh(mirrorGeometryX(thighGeoL), mats.featherShade);
  const shinR = new THREE.Mesh(mirrorGeometryX(shinGeoL), mats.legOrange);
  const footR = new THREE.Mesh(mirrorGeometryX(footGeoL), mats.legOrange);

  // 膝盖圆球关节帽 + 髋部圆润过渡球窝（彻底消除大腿圆柱顶面平切脱节）
  const kneeGeo = new THREE.SphereGeometry(0.036, 12, 10);
  const kneeCapL = new THREE.Mesh(kneeGeo, mats.legOrange);
  const kneeCapR = new THREE.Mesh(kneeGeo, mats.legOrange);
  const hipSocketGeo = new THREE.SphereGeometry(0.072, 14, 12);
  const hipSocketL = new THREE.Mesh(hipSocketGeo, mats.featherShade);
  const hipSocketR = new THREE.Mesh(hipSocketGeo, mats.featherShade);

  // 红绿灯左脚撑地柔边接触阴影（仅 stopBlend > 0.3 时贴地显现）
  const footShadowMat = new THREE.MeshBasicMaterial({
    map: footShadowTex,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const footShadowMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.48), footShadowMat);
  footShadowMesh.rotation.x = -Math.PI / 2;
  footShadowMesh.visible = false;
  root.add(footShadowMesh);

  for (const m of [thighL, shinL, footL, thighR, shinR, footR, kneeCapL, kneeCapR, hipSocketL, hipSocketR]) {
    m.castShadow = true;
    root.add(m);
  }

  // 热循环零 GC 预分配向量
  const _hipL = new THREE.Vector3();
  const _hipR = new THREE.Vector3();
  const _pedalL = new THREE.Vector3();
  const _pedalR = new THREE.Vector3();
  const _groundFootLocal = new THREE.Vector3();
  const _targetL = new THREE.Vector3();
  const _targetR = new THREE.Vector3();
  const _kneeL = new THREE.Vector3();
  const _kneeR = new THREE.Vector3();
  const _ankleL = new THREE.Vector3();
  const _ankleR = new THREE.Vector3();
  const _legPoleL = new THREE.Vector3(-0.14, 0.35, -0.926).normalize();
  const _legPoleR = new THREE.Vector3(0.14, 0.35, -0.926).normalize();

  const _shoulderL = new THREE.Vector3();
  const _shoulderR = new THREE.Vector3();
  const _gripL = new THREE.Vector3();
  const _gripR = new THREE.Vector3();
  const _elbowL = new THREE.Vector3();
  const _elbowR = new THREE.Vector3();
  const _wristL = new THREE.Vector3();
  const _wristR = new THREE.Vector3();
  const _wingPoleL = new THREE.Vector3(-0.84, -0.22, 0.50).normalize();
  const _wingPoleR = new THREE.Vector3(0.84, -0.22, 0.50).normalize();

  const _scarfAnchorLocal = new THREE.Vector3();
  const _scarfAnchorWorld = new THREE.Vector3();

  // 记录最新 IK 验证数据供自动化断言复核零穿帮
  const lastIkStats = {
    leftAnkleWorldY: 0,
    leftSoleWorldY: 0,
    rightAnklePedalErr: 0,
    leftAnklePedalErr: 0,
  };

  /** 初始化围巾与喉囊状态 */
  function resetPose(bikeTiltGroup) {
    bodyGroup.position.set(0, 0.99, 0.23);
    bodyGroup.rotation.set(0, 0, 0);
    neckPivot.rotation.set(0, 0, 0);
    headGroup.rotation.set(0, 0, 0);
    bikeTiltGroup.updateMatrixWorld(true);
    scarfAnchorObj.getWorldPosition(_scarfAnchorWorld);
    bikeTiltGroup.worldToLocal(_scarfAnchorLocal.copy(_scarfAnchorWorld));
    scarf.reset(_scarfAnchorLocal);
    springPouch.reset();
  }

  /** 固定 1/120s 物理子步推进 Verlet 围巾与弹簧喉囊 */
  function stepFixedPhysics(dt, state, bikeTiltGroup) {
    // 1. 先同步躯干与脖颈基础姿态以获取最新颈部围巾锚点
    const sprintMix = clamp((state.speed - 5.2) / 4.2, 0, 1) * (1 - state.stopBlend);
    const pedalBob = Math.sin(state.crankAngle * 2) * 0.011 * (1 - state.stopBlend);
    const pedalSway = Math.cos(state.crankAngle) * 0.035 * (1 - state.stopBlend);

    bodyGroup.position.set(0, 0.99 + pedalBob - sprintMix * 0.04, 0.23 - sprintMix * 0.05);
    bodyGroup.rotation.set(-0.14 - sprintMix * 0.26 + state.stopBlend * 0.14, 0, pedalSway);

    // 吞咽时仰头、冲刺低头破风、红灯停驻好奇左右张望
    const gulpPitch = state.gulpPhase > 0 ? Math.sin(state.gulpPhase * Math.PI) * 0.52 : 0;
    const stopLookYaw = state.stopBlend > 0.25 ? Math.sin(state.elapsed * 1.9) * 0.42 * state.stopBlend : 0;
    const fishYaw = state.lookAtFishYaw * (1 - state.stopBlend * 0.5);

    neckPivot.rotation.set(0.12 + sprintMix * 0.22 + gulpPitch * 0.45, stopLookYaw * 0.35 + fishYaw * 0.3, 0);
    headGroup.rotation.set(gulpPitch * 0.65 - state.beakOpen * 0.16, stopLookYaw * 0.65 + fishYaw * 0.7, 0);
    crestGroup.rotation.x = -sprintMix * 0.45 - clamp(state.speed * 0.03, 0, 0.25);

    // 2. 更新围巾 10 质点 Verlet 约束
    bikeTiltGroup.updateMatrixWorld(true);
    scarfAnchorObj.getWorldPosition(_scarfAnchorWorld);
    bikeTiltGroup.worldToLocal(_scarfAnchorLocal.copy(_scarfAnchorWorld));
    scarf.stepFixed(dt, _scarfAnchorLocal, state.speed, state.crossWindX, state.elapsed);

    // 3. 更新二阶弹簧阻尼大喉囊（满 3 条吞咽期间呈鼓胀后收缩波）
    const pouchTarget =
      state.gulpPhase > 0
        ? lerp(1.18, 0.14, clamp(state.gulpPhase * 1.2, 0, 1))
        : 0.12 + state.pouchFishCount * 0.31 + state.beakOpen * 0.22;
    springPouch.setTarget(pouchTarget);
    const bobAccel = Math.sin(state.crankAngle * 2) * state.speed * 0.45;
    springPouch.stepFixed(dt, bobAccel);
  }

  /** 触发接鱼瞬间喉囊弹性冲击 */
  function pulsePouch(strength = 3.2) {
    springPouch.impulse(strength);
  }

  /**
   * 渲染前完整同步全身绑定：2-Bone 解析 IK 踩踏 + 左倾 9° 左脚平贴木板 + 双翼搭把 IK + 围巾 + 大喙大眼 + 轮廓光
   */
  function syncVisuals(state, bicycleRig, rimColor = null, rimStrength = 0.42) {
    if (rimColor) rimUniforms.uRimColor.value.copy(rimColor);
    rimUniforms.uRimStrength.value = rimStrength;
    // 1. 同步 Verlet 立体围巾几何（传入时间以驱动细微布面波浪扭转）
    scarf.syncMeshGeometry(state.elapsed);

    // 2. 同步张嘴接鱼（上下喙合计明显张开达 56°）与水滴形垂坠大喉囊弹性形变
    const openRad = state.beakOpen * THREE.MathUtils.degToRad(56);
    upperBeakPivot.rotation.x = openRad * 0.42;
    lowerJawPivot.rotation.x = -openRad * 0.58;

    const pVal = springPouch.getValue();
    pouchMesh.scale.set(0.86 + pVal * 0.34, 0.78 + pVal * 0.58, 0.96 + pVal * 0.14);
    pouchMesh.position.y = -0.044 - pVal * 0.046;

    // 3. 眨眼（每 ~3.4s 眨眼一次）与瞳孔追视飞鱼
    const blinkCycle = state.elapsed % 3.4;
    const eyeScaleY = blinkCycle > 3.26 ? Math.max(0.08, Math.abs(blinkCycle - 3.33) / 0.07) : 1.0;
    eyeLeftGroup.scale.y = eyeScaleY;
    eyeRightGroup.scale.y = eyeScaleY;
    const eyeTrackY = clamp(state.lookAtFishPitch * 0.014, -0.012, 0.014);
    const eyeTrackZ = -0.022 - clamp(Math.abs(state.lookAtFishYaw) * 0.008, 0, 0.008);
    pupilLeft.position.y = 0.002 + eyeTrackY;
    pupilRight.position.y = 0.002 + eyeTrackY;
    pupilLeft.position.z = eyeTrackZ;
    pupilRight.position.z = eyeTrackZ;

    // 4. 实时解算左右踏板坐标与红绿灯左倾 9° 撑地左脚逆变换坐标
    computePedalPositions(state.crankAngle, _pedalR, _pedalL);
    const w = state.stopBlend; // C2 五次平滑停驻权重 [0, 1]

    // 髋关节随骑行起伏与红绿灯停驻自然微调（确保全行程落入 IK 解析域零奇异）
    const hipBob = Math.sin(state.crankAngle * 2) * 0.010 * (1 - w);
    _hipR.set(0.125, 0.77 + hipBob, 0.23);
    _hipL.set(lerp(-0.125, -0.160, w), lerp(0.77 - hipBob, 0.725, w), lerp(0.23, 0.21, w));

    // 右脚全程锁死在右踏板顶面（红灯停驻时自动稳停 2 点钟发力位）
    _targetR.set(_pedalR.x, _pedalR.y + BIKE_DIMS.PEDAL_TOP + BIKE_DIMS.SOLE_OFFSET, _pedalR.z);

    // 左脚：骑行时锁死在左踏板顶面；红绿灯左倾 +9° 时解析逆变换精确落脚木栈道 y = BOARD_Y
    worldOffsetToBikeLocal(
      -0.35,
      BIKE_DIMS.SOLE_OFFSET,
      0.15,
      state.yawY,
      state.rollZ,
      _groundFootLocal,
    );
    const arcLift = 4 * w * (1 - w); // 抬脚越过曲柄弧，起止点严格归零
    _targetL.set(
      lerp(_pedalL.x, _groundFootLocal.x, w) - arcLift * 0.055,
      lerp(_pedalL.y + BIKE_DIMS.PEDAL_TOP + BIKE_DIMS.SOLE_OFFSET, _groundFootLocal.y, w) + arcLift * 0.045,
      lerp(_pedalL.z, _groundFootLocal.z, w),
    );

    // 5. 2-Bone 余弦定理解析 IK 求解左右腿并零扭转对齐网格
    solveTwoBoneIK(_hipR, _targetR, BIKE_DIMS.LEG_UPPER, BIKE_DIMS.LEG_LOWER, _legPoleR, _kneeR, _ankleR);
    solveTwoBoneIK(_hipL, _targetL, BIKE_DIMS.LEG_UPPER, BIKE_DIMS.LEG_LOWER, _legPoleL, _kneeL, _ankleL);

    alignLimbSegment(thighR, _hipR, _kneeR, _legPoleR);
    alignLimbSegment(shinR, _kneeR, _ankleR, _legPoleR);
    hipSocketR.position.set(_hipR.x - 0.02, _hipR.y + 0.02, _hipR.z);
    kneeCapR.position.copy(_kneeR);
    footR.position.copy(_ankleR);
    // 右脚蹼保持随水平踏板贴合
    footR.rotation.set(0.04, 0, 0);

    alignLimbSegment(thighL, _hipL, _kneeL, _legPoleL);
    alignLimbSegment(shinL, _kneeL, _ankleL, _legPoleL);
    hipSocketL.position.set(_hipL.x + 0.02, _hipL.y + 0.02, _hipL.z);
    kneeCapL.position.copy(_kneeL);
    footL.position.copy(_ankleL);
    // 左脚蹼在停驻态施加 -rollZ * w 反向滚转补偿，使脚掌底面与水平栈道 100% 严丝合缝平行贴地
    footL.rotation.set(0.04 * (1 - w), 0.14 * w, -state.rollZ * w);

    // 同步左脚撑地接触阴影贴花（紧贴木栈道表面，清晰稳固无悬空感）
    footShadowMesh.visible = w > 0.35;
    if (footShadowMesh.visible) {
      footShadowMat.opacity = clamp((w - 0.35) / 0.65, 0, 1) * 0.96;
      footShadowMesh.position.set(_ankleL.x, _ankleL.y - BIKE_DIMS.SOLE_OFFSET + 0.008, _ankleL.z - 0.04);
      footShadowMesh.rotation.set(-Math.PI / 2, 0, 0);
      footShadowMesh.rotation.y = 0;
      footShadowMesh.rotation.order = 'ZYX';
      footShadowMesh.rotation.z = -state.rollZ * w;
    }

    // 记录实时脚踝贴合精度供自动验收断言
    const soleWorldY =
      _ankleL.x * Math.sin(state.rollZ) + _ankleL.y * Math.cos(state.rollZ) - BIKE_DIMS.SOLE_OFFSET;
    lastIkStats.leftAnkleWorldY = +(_ankleL.x * Math.sin(state.rollZ) + _ankleL.y * Math.cos(state.rollZ)).toFixed(4);
    lastIkStats.leftSoleWorldY = +soleWorldY.toFixed(4);
    lastIkStats.rightAnklePedalErr = +_ankleR.distanceTo(_targetR).toFixed(4);
    lastIkStats.leftAnklePedalErr = +_ankleL.distanceTo(_targetL).toFixed(4);

    // 6. 双翼 2-Bone IK 搭车把（敲响黄铜铃时右翼俏皮抬指敲铃，停驻时右翼轻拍）
    bicycleRig.getHandlebarTargetsLocal(_gripL, _gripR);
    const bodyY = bodyGroup.position.y;
    const bodyZ = bodyGroup.position.z;
    _shoulderL.set(-0.20, bodyY + 0.08, bodyZ - 0.10);
    _shoulderR.set(0.20, bodyY + 0.08, bodyZ - 0.10);

    if (state.bellRingTimer > 0) {
      // 敲铃瞬间右翅梢探向车铃位置轻拨
      const bellLift = Math.sin(clamp(state.bellRingTimer / 0.35, 0, 1) * Math.PI);
      _gripR.x = lerp(_gripR.x, 0.175, bellLift * 0.75);
      _gripR.y += bellLift * 0.065;
      _gripR.z -= bellLift * 0.065;
    } else if (w > 0.65) {
      // 红灯等灯俏皮小幅度轻拍右翼
      _gripR.y += Math.max(0, Math.sin(state.elapsed * 4.5)) * 0.035 * w;
    }

    solveTwoBoneIK(_shoulderL, _gripL, BIKE_DIMS.WING_UPPER, BIKE_DIMS.WING_LOWER, _wingPoleL, _elbowL, _wristL);
    solveTwoBoneIK(_shoulderR, _gripR, BIKE_DIMS.WING_UPPER, BIKE_DIMS.WING_LOWER, _wingPoleR, _elbowR, _wristR);

    alignLimbSegment(wingLUpper, _shoulderL, _elbowL, _wingPoleL);
    alignLimbSegment(wingLLower, _elbowL, _wristL, _wingPoleL);
    alignLimbSegment(wingRUpper, _shoulderR, _elbowR, _wingPoleR);
    alignLimbSegment(wingRLower, _elbowR, _wristR, _wingPoleR);
  }

  function dispose() {
    scarf.dispose();
    footShadowTex.dispose();
    root.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        const ms = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of ms) m.dispose();
      }
    });
  }

  return {
    root,
    scarf,
    springPouch,
    lastIkStats,
    resetPose,
    stepFixedPhysics,
    pulsePouch,
    syncVisuals,
    dispose,
  };
}
