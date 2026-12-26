/**
 * L2 湖水绿复古海岸巡航单车精确几何装配（轮径 R=0.42、轴距 1.38、曲柄 r=0.17、前轮 #0 红验证辐条）
 * 职责边界：严格保证五节点焊接钻石车架零错位、外胎最外缘 0.378+0.042=0.420 精切 y=0、后座藤条鱼篓堆鱼。
 */
import * as THREE from 'three';
import {
  BIKE_DIMS,
  clamp,
  configureAdditiveAlphaSafe,
  createTubeBetween,
} from './mathKinematics.js';

/** 构造 16 辐条单车车轮（外胎外半径精确等于 0.420，前轮 #0 辐条为标志验证红 #e53935） */
function createSpokedWheel(hasRedVerifySpoke, mats) {
  const wheelGroup = new THREE.Group();

  // 1. 黑色橡胶外胎（TorusR 0.378 + TubeR 0.042 = 0.420 严丝合缝贴地 y=0）
  const tireGeo = new THREE.TorusGeometry(BIKE_DIMS.TIRE_TORUS_R, BIKE_DIMS.TIRE_TUBE_R, 18, 48);
  tireGeo.rotateY(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, mats.tire);
  tire.castShadow = true;
  tire.receiveShadow = true;
  wheelGroup.add(tire);

  // 2. 奶油白复古轮胎侧壁饰线
  const wallGeo = new THREE.TorusGeometry(0.354, 0.011, 8, 42);
  wallGeo.rotateY(Math.PI / 2);
  for (const sx of [-0.036, 0.036]) {
    const w = new THREE.Mesh(wallGeo, mats.tireCream);
    w.position.x = sx;
    wheelGroup.add(w);
  }

  // 3. 抛光铝合金轮圈
  const rimGeo = new THREE.TorusGeometry(0.336, 0.017, 12, 42);
  rimGeo.rotateY(Math.PI / 2);
  const rim = new THREE.Mesh(rimGeo, mats.chrome);
  wheelGroup.add(rim);

  // 4. 中心花鼓与轮轴螺母
  const hubGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.095, 16);
  hubGeo.rotateZ(Math.PI / 2);
  wheelGroup.add(new THREE.Mesh(hubGeo, mats.chrome));

  // 5. 16 根不锈钢辐条（前轮 #0 辐条加粗至 0.010 并染鲜红 #e53935 作为无滑动肉眼自检标尺）
  const spokeLen = 0.305;
  const normalSpokeGeo = new THREE.CylinderGeometry(0.0045, 0.0045, spokeLen, 6);
  const redSpokeGeo = hasRedVerifySpoke ? new THREE.CylinderGeometry(0.010, 0.010, spokeLen, 8) : null;
  for (let i = 0; i < 16; i++) {
    const ang = (i / 16) * Math.PI * 2;
    const isRed = hasRedVerifySpoke && i === 0;
    const sp = new THREE.Mesh(isRed ? redSpokeGeo : normalSpokeGeo, isRed ? mats.redSpoke : mats.spoke);
    const midR = 0.036 + spokeLen * 0.5;
    sp.position.set(isRed ? 0 : (i % 2 === 0 ? 0.016 : -0.016), Math.cos(ang) * midR, -Math.sin(ang) * midR);
    sp.rotation.x = -ang;
    wheelGroup.add(sp);
  }

  // 红色验证辐条在轮圈交点加一颗醒目红标，强化高速旋转肉眼追踪
  if (hasRedVerifySpoke) {
    const marker = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.042, 0.026), mats.redSpoke);
    marker.position.set(0, 0.348, 0);
    wheelGroup.add(marker);
  }

  return wheelGroup;
}

/** 构造后座编织藤条鱼篓与最多 8 条闪亮堆叠捕获小鱼 */
function createWickerBasket(mats) {
  const basketGroup = new THREE.Group();
  basketGroup.position.set(0, 0.78, 0.67);

  // 篓底与锥形编织篓身
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.028, 0.30), mats.wickerDark);
  base.position.y = -0.10;
  base.castShadow = true;
  basketGroup.add(base);

  const wallGeo = new THREE.CylinderGeometry(0.22, 0.175, 0.24, 16, 1, true);
  wallGeo.scale(0.95, 1, 0.88);
  const wall = new THREE.Mesh(wallGeo, mats.wicker);
  wall.position.y = 0.02;
  wall.castShadow = true;
  basketGroup.add(wall);

  // 编织横箍加强圈（3 道）
  for (const ry of [-0.07, 0.02, 0.13]) {
    const t = (ry + 0.10) / 0.24;
    const r = 0.178 + t * 0.044;
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(r, 0.014, 8, 24), mats.wickerDark);
    hoop.rotation.x = Math.PI / 2;
    hoop.scale.set(0.95, 0.88, 1);
    hoop.position.y = ry;
    basketGroup.add(hoop);
  }

  // 8 条预建小鱼实体（随得分吞咽依次亮出堆叠）
  const basketFish = [];
  const fishBodyGeo = new THREE.SphereGeometry(0.055, 12, 10);
  fishBodyGeo.scale(0.45, 0.65, 1.55);
  const tailGeo = new THREE.ConeGeometry(0.042, 0.06, 6);
  tailGeo.rotateX(Math.PI / 2);

  for (let i = 0; i < 8; i++) {
    const fg = new THREE.Group();
    const isGold = i % 3 === 2;
    const fm = isGold ? mats.goldFish : mats.silverFish;
    const b = new THREE.Mesh(fishBodyGeo, fm);
    const tl = new THREE.Mesh(tailGeo, fm);
    tl.position.z = 0.088;
    fg.add(b, tl);
    const ang = (i / 8) * Math.PI * 2 + 0.35;
    const rad = 0.055 + (i % 2) * 0.058;
    // 抬升鱼体堆叠高度使捕获 4~6 条鱼时清晰露出藤篓上缘，与 HUD 捕鱼数直观一致
    fg.position.set(Math.cos(ang) * rad, 0.115 + (i % 3) * 0.032, Math.sin(ang) * rad);
    fg.rotation.set(0.45 + (i % 3) * 0.18, ang, (i % 2 ? 1 : -1) * 0.32);
    fg.visible = false;
    basketGroup.add(fg);
    basketFish.push(fg);
  }

  return { basketGroup, basketFish };
}

/** 创建完整湖水绿复古海岸巡航单车 */
export function createBicycleRig() {
  const bikeRoot = new THREE.Group(); // 位于世界 (laneX, BOARD_Y, 0)，承载偏航
  bikeRoot.name = 'pelican_bike_root';

  const bikeTiltGroup = new THREE.Group(); // 承载左右压弯与红绿灯 +9° 左倾
  bikeTiltGroup.name = 'bike_tilt_group';
  bikeRoot.add(bikeTiltGroup);

  const mats = {
    frame: new THREE.MeshPhysicalMaterial({
      color: 0x2da89a,
      roughness: 0.30,
      metalness: 0.24,
      clearcoat: 0.85,
      clearcoatRoughness: 0.12,
    }),
    chrome: new THREE.MeshStandardMaterial({
      color: 0xe6ecf2,
      roughness: 0.22,
      metalness: 0.88,
    }),
    spoke: new THREE.MeshStandardMaterial({
      color: 0xd8dde0,
      roughness: 0.30,
      metalness: 0.90,
    }),
    redSpoke: new THREE.MeshStandardMaterial({
      color: 0xe53935,
      emissive: new THREE.Color(0x5a0d0b),
      emissiveIntensity: 0.25,
      roughness: 0.28,
      metalness: 0.35,
    }),
    tire: new THREE.MeshStandardMaterial({
      color: 0x2b2b2e,
      roughness: 0.88,
      metalness: 0.04,
    }),
    tireCream: new THREE.MeshStandardMaterial({
      color: 0xf4ebd6,
      roughness: 0.78,
    }),
    leather: new THREE.MeshStandardMaterial({
      color: 0x7c4a26,
      roughness: 0.65,
      metalness: 0.05,
    }),
    brass: new THREE.MeshStandardMaterial({
      color: 0xdca83d,
      roughness: 0.26,
      metalness: 0.86,
    }),
    pedalDark: new THREE.MeshStandardMaterial({
      color: 0x2f333a,
      roughness: 0.78,
      metalness: 0.2,
    }),
    wicker: new THREE.MeshStandardMaterial({
      color: 0xc99658,
      roughness: 0.88,
      side: THREE.DoubleSide,
    }),
    wickerDark: new THREE.MeshStandardMaterial({
      color: 0x996d3a,
      roughness: 0.90,
    }),
    silverFish: new THREE.MeshPhysicalMaterial({
      color: 0xd6e6f2,
      roughness: 0.22,
      metalness: 0.65,
      clearcoat: 0.8,
    }),
    goldFish: new THREE.MeshPhysicalMaterial({
      color: 0xffc438,
      emissive: new THREE.Color(0xff9c1c),
      emissiveIntensity: 0.35,
      roughness: 0.20,
      metalness: 0.55,
      clearcoat: 0.9,
    }),
    headLampLens: new THREE.MeshStandardMaterial({
      color: 0xfff6dc,
      emissive: new THREE.Color(0xffe09a),
      emissiveIntensity: 0.0, // 白昼严格为 0，暮色/夜骑亮起
      roughness: 0.16,
    }),
  };

  // 1. 精准焊接湖水绿钻石车架（五焊接节点无错位）
  const pBB = new THREE.Vector3(0, BIKE_DIMS.BB_Y, BIKE_DIMS.BB_Z);
  const pSeat = new THREE.Vector3(0, 0.68, 0.23);
  const pHeadTop = new THREE.Vector3(0, 0.84, -0.49);
  const pHeadBot = new THREE.Vector3(0, 0.66, -0.555);
  const pRearL = new THREE.Vector3(-0.055, BIKE_DIMS.WHEEL_RADIUS, BIKE_DIMS.REAR_Z);
  const pRearR = new THREE.Vector3(0.055, BIKE_DIMS.WHEEL_RADIUS, BIKE_DIMS.REAR_Z);
  const pBB_L = new THREE.Vector3(-0.042, BIKE_DIMS.BB_Y, BIKE_DIMS.BB_Z);
  const pBB_R = new THREE.Vector3(0.042, BIKE_DIMS.BB_Y, BIKE_DIMS.BB_Z);

  const frameTubes = [
    createTubeBetween(pBB, pSeat, 0.022, 0.021), // 立管
    createTubeBetween(pSeat, pHeadTop, 0.019, 0.020), // 优雅微斜上管
    createTubeBetween(pBB, pHeadBot, 0.024, 0.023), // 下管
    createTubeBetween(pHeadBot, pHeadTop, 0.026, 0.026), // 头管
    createTubeBetween(pSeat, pRearL, 0.013, 0.011), // 左后上叉
    createTubeBetween(pSeat, pRearR, 0.013, 0.011), // 右后上叉
    createTubeBetween(pBB_L, pRearL, 0.015, 0.012), // 左后下叉
    createTubeBetween(pBB_R, pRearR, 0.015, 0.012), // 右后下叉
  ];
  for (const geo of frameTubes) {
    const m = new THREE.Mesh(geo, mats.frame);
    m.castShadow = true;
    m.receiveShadow = true;
    bikeTiltGroup.add(m);
  }

  // 五通中轴圆筒壳
  const bbShell = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.11, 16), mats.frame);
  bbShell.rotation.z = Math.PI / 2;
  bbShell.position.copy(pBB);
  bikeTiltGroup.add(bbShell);

  // 湖水绿弧形后挡泥板（优雅贴合后轮顶部弧线）
  const rearFenderGeo = new THREE.TorusGeometry(0.452, 0.020, 10, 28, Math.PI * 0.68);
  rearFenderGeo.rotateY(Math.PI / 2);
  rearFenderGeo.rotateX(Math.PI * 0.16);
  const rearFender = new THREE.Mesh(rearFenderGeo, mats.frame);
  rearFender.position.set(0, BIKE_DIMS.WHEEL_RADIUS, BIKE_DIMS.REAR_Z);
  rearFender.castShadow = true;
  bikeTiltGroup.add(rearFender);

  // 2. 棕皮复古弹簧车座与镀铬座杆
  const seatPost = new THREE.Mesh(
    createTubeBetween(pSeat, new THREE.Vector3(0, 0.75, 0.255), 0.015, 0.015),
    mats.chrome,
  );
  bikeTiltGroup.add(seatPost);

  const saddleGroup = new THREE.Group();
  saddleGroup.position.set(0, 0.75, 0.265);
  const saddleTop = new THREE.Mesh(new THREE.SphereGeometry(0.125, 18, 12), mats.leather);
  saddleTop.scale.set(1.05, 0.34, 1.48);
  saddleTop.castShadow = true;
  saddleGroup.add(saddleTop);
  for (const sx of [-0.055, 0.055]) {
    const spring = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.05, 10), mats.chrome);
    spring.position.set(sx, -0.038, 0.06);
    saddleGroup.add(spring);
  }
  bikeTiltGroup.add(saddleGroup);

  // 3. 后货架与藤条鱼篓
  const rackL = createTubeBetween(new THREE.Vector3(-0.07, 0.44, 0.69), new THREE.Vector3(-0.11, 0.68, 0.67), 0.008, 0.008);
  const rackR = createTubeBetween(new THREE.Vector3(0.07, 0.44, 0.69), new THREE.Vector3(0.11, 0.68, 0.67), 0.008, 0.008);
  const rackTieL = createTubeBetween(new THREE.Vector3(-0.04, 0.66, 0.26), new THREE.Vector3(-0.11, 0.68, 0.67), 0.008, 0.008);
  const rackTieR = createTubeBetween(new THREE.Vector3(0.04, 0.66, 0.26), new THREE.Vector3(0.11, 0.68, 0.67), 0.008, 0.008);
  for (const g of [rackL, rackR, rackTieL, rackTieR]) {
    bikeTiltGroup.add(new THREE.Mesh(g, mats.chrome));
  }
  const { basketGroup, basketFish } = createWickerBasket(mats);
  bikeTiltGroup.add(basketGroup);

  // 4. 后轮（位于 REAR_Z = +0.69，精确切地 y=0）
  const rearWheel = createSpokedWheel(false, mats);
  rearWheel.position.set(0, BIKE_DIMS.WHEEL_RADIUS, BIKE_DIMS.REAR_Z);
  bikeTiltGroup.add(rearWheel);

  // 5. 转向头管轴（前叉、前轮含红验证辐条、弯月镀铬车把、棕皮握把、黄铜车铃、复古前灯与保 Alpha 光锥）
  const steerPivot = new THREE.Group();
  steerPivot.position.copy(pHeadTop);
  bikeTiltGroup.add(steerPivot);

  // 将所有前叉/车把/前轮坐标转换成相对 pHeadTop 的局部坐标
  const toSteerLocal = (v) => v.clone().sub(pHeadTop);
  const fCrown = toSteerLocal(pHeadBot);
  const fAxleL = toSteerLocal(new THREE.Vector3(-0.052, BIKE_DIMS.WHEEL_RADIUS, BIKE_DIMS.FRONT_Z));
  const fAxleR = toSteerLocal(new THREE.Vector3(0.052, BIKE_DIMS.WHEEL_RADIUS, BIKE_DIMS.FRONT_Z));
  const fAxleMid = toSteerLocal(new THREE.Vector3(0, BIKE_DIMS.WHEEL_RADIUS, BIKE_DIMS.FRONT_Z));

  for (const g of [
    createTubeBetween(fCrown, fAxleL, 0.017, 0.012),
    createTubeBetween(fCrown, fAxleR, 0.017, 0.012),
    createTubeBetween(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0.14, 0.05), 0.016, 0.016), // 鹅颈把立
  ]) {
    const m = new THREE.Mesh(g, mats.frame);
    m.castShadow = true;
    steerPivot.add(m);
  }

  // 前挡泥板（优雅贴合前轮顶部弧线）
  const frontFenderGeo = new THREE.TorusGeometry(0.452, 0.019, 10, 26, Math.PI * 0.54);
  frontFenderGeo.rotateY(Math.PI / 2);
  frontFenderGeo.rotateX(Math.PI * 0.23);
  const frontFender = new THREE.Mesh(frontFenderGeo, mats.frame);
  frontFender.position.copy(fAxleMid);
  steerPivot.add(frontFender);

  // 前轮（含 #0 标志验证红辐条）
  const frontWheel = createSpokedWheel(true, mats);
  frontWheel.position.copy(fAxleMid);
  steerPivot.add(frontWheel);

  // 弯月镀铬巡航车把（曲线流畅汇向左右握把 G_L=(-0.26, 0.98, -0.33), G_R=(+0.26, 0.98, -0.33)）
  const barCurve = new THREE.CatmullRomCurve3([
    toSteerLocal(new THREE.Vector3(-0.27, 0.98, -0.31)),
    toSteerLocal(new THREE.Vector3(-0.19, 0.99, -0.42)),
    toSteerLocal(new THREE.Vector3(0.0, 0.98, -0.44)),
    toSteerLocal(new THREE.Vector3(0.19, 0.99, -0.42)),
    toSteerLocal(new THREE.Vector3(0.27, 0.98, -0.31)),
  ]);
  const barMesh = new THREE.Mesh(new THREE.TubeGeometry(barCurve, 28, 0.013, 10, false), mats.chrome);
  barMesh.castShadow = true;
  steerPivot.add(barMesh);

  // 左右棕皮握把 + 精确握把锚点（供鹈鹕双翼 2-Bone IK 严格搭把）
  const gripLeftAnchor = new THREE.Object3D();
  gripLeftAnchor.position.copy(toSteerLocal(new THREE.Vector3(-0.255, 0.982, -0.325)));
  steerPivot.add(gripLeftAnchor);

  const gripRightAnchor = new THREE.Object3D();
  gripRightAnchor.position.copy(toSteerLocal(new THREE.Vector3(0.255, 0.982, -0.325)));
  steerPivot.add(gripRightAnchor);

  const gripGeo = new THREE.CylinderGeometry(0.020, 0.020, 0.11, 12);
  gripGeo.rotateX(Math.PI / 2);
  for (const side of [-1, 1]) {
    const g = new THREE.Mesh(gripGeo, mats.leather);
    g.position.copy(toSteerLocal(new THREE.Vector3(side * 0.255, 0.98, -0.33)));
    g.rotation.y = side * 0.42;
    steerPivot.add(g);
  }

  // 右车把复古黄铜车铃（可震动敲响）
  const bellGroup = new THREE.Group();
  bellGroup.position.copy(toSteerLocal(new THREE.Vector3(0.175, 1.015, -0.41)));
  const bellDome = new THREE.Mesh(
    new THREE.SphereGeometry(0.036, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
    mats.brass,
  );
  bellGroup.add(bellDome);
  const bellLever = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.008, 0.012), mats.chrome);
  bellLever.position.set(-0.036, 0.004, 0.015);
  bellGroup.add(bellLever);
  steerPivot.add(bellGroup);

  // 复古炮弹头车灯 + 保 Alpha 体积光锥（仅暮色/星河夜骑显露）
  const lampPosLocal = toSteerLocal(new THREE.Vector3(0, 0.88, -0.56));
  const lampHousing = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.036, 0.10, 16), mats.chrome);
  lampHousing.rotation.x = Math.PI / 2;
  lampHousing.position.copy(lampPosLocal);
  steerPivot.add(lampHousing);

  const lampLens = new THREE.Mesh(new THREE.CircleGeometry(0.044, 16), mats.headLampLens);
  lampLens.rotation.y = Math.PI;
  lampLens.position.set(lampPosLocal.x, lampPosLocal.y, lampPosLocal.z - 0.052);
  steerPivot.add(lampLens);

  const beamConeMat = configureAdditiveAlphaSafe(
    new THREE.ShaderMaterial({
      uniforms: {
        uOpacity: { value: 0.0 },
        uColor: { value: new THREE.Color(0xffe19c) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vViewNormal;
        varying vec3 vViewPos;
        void main() {
          vUv = uv;
          vViewNormal = normalize(normalMatrix * normal);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mv.xyz;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uOpacity;
        uniform vec3 uColor;
        varying vec2 vUv;
        varying vec3 vViewNormal;
        varying vec3 vViewPos;
        void main() {
          // 轴向与视空间法线双平滑衰减，零 UV 接缝柔和融进前方地面聚光斑
          float axial = smoothstep(0.0, 0.78, vUv.y) * smoothstep(1.0, 0.78, vUv.y);
          float softEdge = pow(abs(dot(normalize(vViewNormal), normalize(vViewPos))), 2.1);
          vec3 col = uColor * axial * softEdge * uOpacity * 0.17;
          gl_FragColor = vec4(col, 0.0);
        }
      `,
      side: THREE.DoubleSide,
    }),
  );
  // 圆锥尖端锚定车灯透镜前方，宽口沿 -Z 车头正前下方投射（+PI/2 绕 X 轴将 -Y 映至 -Z 前方）
  const beamGeo = new THREE.ConeGeometry(0.88, 5.2, 24, 1, true);
  beamGeo.translate(0, -2.6, 0);
  beamGeo.rotateX(Math.PI / 2 - 0.14);
  const beamMesh = new THREE.Mesh(beamGeo, beamConeMat);
  beamMesh.position.set(lampPosLocal.x, lampPosLocal.y, lampPosLocal.z - 0.12);
  beamMesh.renderOrder = -1;
  beamMesh.visible = false;
  steerPivot.add(beamMesh);

  // 6. 金属齿形牙盘、闭合金属链条环（绕前牙盘至后飞轮）、180° 曲柄与保持水平的左右脚踏板
  const chainMat = new THREE.MeshStandardMaterial({
    color: 0x3b424c,
    roughness: 0.34,
    metalness: 0.88,
  });
  // 闭合金属链条（沿前牙盘 r=0.095 与后飞轮 r=0.044 外切线闭合）
  const chainPath = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(0.058, BIKE_DIMS.BB_Y + 0.095, BIKE_DIMS.BB_Z),
      new THREE.Vector3(0.058, BIKE_DIMS.WHEEL_RADIUS + 0.044, BIKE_DIMS.REAR_Z),
      new THREE.Vector3(0.058, BIKE_DIMS.WHEEL_RADIUS, BIKE_DIMS.REAR_Z + 0.046),
      new THREE.Vector3(0.058, BIKE_DIMS.WHEEL_RADIUS - 0.044, BIKE_DIMS.REAR_Z),
      new THREE.Vector3(0.058, BIKE_DIMS.BB_Y - 0.095, BIKE_DIMS.BB_Z),
      new THREE.Vector3(0.058, BIKE_DIMS.BB_Y, BIKE_DIMS.BB_Z - 0.095),
    ],
    true,
  );
  const chainMesh = new THREE.Mesh(new THREE.TubeGeometry(chainPath, 44, 0.0085, 8, true), chainMat);
  chainMesh.castShadow = true;
  bikeTiltGroup.add(chainMesh);

  // 后轮飞轮小齿轮
  const rearCog = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.014, 16), chainMat);
  rearCog.rotation.z = Math.PI / 2;
  rearCog.position.set(0.058, BIKE_DIMS.WHEEL_RADIUS, BIKE_DIMS.REAR_Z);
  bikeTiltGroup.add(rearCog);

  const crankPivot = new THREE.Group();
  crankPivot.position.copy(pBB);
  bikeTiltGroup.add(crankPivot);

  // 镂空金属五爪齿形牙盘（外圈 + 5 爪辐条 + 16 颗立体盘齿，随曲柄真实旋转）
  const gearGroup = new THREE.Group();
  gearGroup.position.x = 0.058;
  const gearRing = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.010, 8, 28), mats.chrome);
  gearRing.rotation.y = Math.PI / 2;
  gearGroup.add(gearRing);
  const gearHub = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.016, 14), chainMat);
  gearHub.rotation.z = Math.PI / 2;
  gearGroup.add(gearHub);
  const spiderGeo = new THREE.BoxGeometry(0.010, 0.084, 0.014);
  for (let s = 0; s < 5; s++) {
    const a = (s / 5) * Math.PI * 2;
    const sp = new THREE.Mesh(spiderGeo, mats.chrome);
    sp.position.set(0, Math.cos(a) * 0.044, -Math.sin(a) * 0.044);
    sp.rotation.x = -a;
    gearGroup.add(sp);
  }
  const toothGeo = new THREE.BoxGeometry(0.009, 0.016, 0.012);
  for (let t = 0; t < 18; t++) {
    const a = (t / 18) * Math.PI * 2;
    const th = new THREE.Mesh(toothGeo, chainMat);
    th.position.set(0, Math.cos(a) * 0.098, -Math.sin(a) * 0.098);
    th.rotation.x = -a;
    gearGroup.add(th);
  }
  crankPivot.add(gearGroup);

  // 右曲柄（θR = 0 朝 +Y 上方），左曲柄（180° 对称朝 -Y 下方）
  const crankArmGeo = new THREE.BoxGeometry(0.018, BIKE_DIMS.CRANK_R + 0.02, 0.026);
  const rightArm = new THREE.Mesh(crankArmGeo, mats.chrome);
  rightArm.position.set(0.088, BIKE_DIMS.CRANK_R * 0.5, 0);
  crankPivot.add(rightArm);

  const leftArm = new THREE.Mesh(crankArmGeo, mats.chrome);
  leftArm.position.set(-0.088, -BIKE_DIMS.CRANK_R * 0.5, 0);
  crankPivot.add(leftArm);

  const pedalGeo = new THREE.BoxGeometry(0.095, BIKE_DIMS.PEDAL_TOP * 2, 0.068);
  const rightPedal = new THREE.Mesh(pedalGeo, mats.pedalDark);
  rightPedal.position.set(BIKE_DIMS.PEDAL_X, BIKE_DIMS.CRANK_R, 0);
  rightPedal.castShadow = true;
  crankPivot.add(rightPedal);

  const leftPedal = new THREE.Mesh(pedalGeo, mats.pedalDark);
  leftPedal.position.set(-BIKE_DIMS.PEDAL_X, -BIKE_DIMS.CRANK_R, 0);
  leftPedal.castShadow = true;
  crankPivot.add(leftPedal);

  // 踏板两侧橙色反光小条
  const refMat = new THREE.MeshBasicMaterial({ color: 0xf29938 });
  const refGeo = new THREE.BoxGeometry(0.072, 0.008, 0.072);
  rightPedal.add(new THREE.Mesh(refGeo, refMat));
  leftPedal.add(new THREE.Mesh(refGeo, refMat));

  // 临时坐标缓存（供鹈鹕双翼精确读取转向后的左右车把局部位置）
  const _gripWorld = new THREE.Vector3();

  /** 同步车轮无滑旋转、180° 曲柄与水平踏板、车把转向、车身压弯/左倾、灯效与鱼篓堆鱼 */
  function sync(state, lampEmissive = 0) {
    bikeRoot.position.set(state.laneX, BIKE_DIMS.BOARD_Y, 0);
    bikeRoot.rotation.y = state.yawY;
    bikeTiltGroup.rotation.z = state.rollZ;

    // 严格无滑滚轮符号：绕 +X 旋转 -wheelAngle，底缘以 +speed 向 +Z 推动匹配木板滚动
    frontWheel.rotation.x = -state.wheelAngle;
    rearWheel.rotation.x = -state.wheelAngle;

    // 180° 曲柄旋转 + 踏板反向自稳保持水平
    crankPivot.rotation.x = -state.crankAngle;
    rightPedal.rotation.x = state.crankAngle;
    leftPedal.rotation.x = state.crankAngle;

    // 头管转向（绕倾斜头管 Y 轴微转，视觉自然且不干扰轴距）
    steerPivot.rotation.y = state.steerAngle;

    // 黄铜车铃敲击轻颤
    if (state.bellRingTimer > 0) {
      const vib = Math.sin(state.bellRingTimer * 95) * 0.14 * state.bellRingTimer;
      bellGroup.rotation.z = vib;
      bellLever.rotation.y = -0.5 * Math.min(1, state.bellRingTimer * 5);
    } else {
      bellGroup.rotation.z = 0;
      bellLever.rotation.y = 0;
    }

    // 车灯与保 Alpha 光锥仅随暮色/星河点亮，正午/落日严格为 0
    mats.headLampLens.emissiveIntensity = lampEmissive;
    const beamOpacity = clamp(lampEmissive / 2.2, 0, 1);
    beamMesh.visible = beamOpacity > 0.04;
    beamConeMat.uniforms.uOpacity.value = beamOpacity;

    // 后座藤条鱼篓按已吞咽数量亮出小鱼
    const visibleFish = Math.min(basketFish.length, state.basketFishCount);
    for (let i = 0; i < basketFish.length; i++) {
      basketFish[i].visible = i < visibleFish;
    }
  }

  /** 读取当前转向后左右握把在 bikeTiltGroup 局部坐标系中的精确位置 */
  function getHandlebarTargetsLocal(outLeft, outRight) {
    bikeTiltGroup.updateMatrixWorld(true);
    gripLeftAnchor.getWorldPosition(_gripWorld);
    bikeTiltGroup.worldToLocal(outLeft.copy(_gripWorld));
    gripRightAnchor.getWorldPosition(_gripWorld);
    bikeTiltGroup.worldToLocal(outRight.copy(_gripWorld));
  }

  function dispose() {
    bikeRoot.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        const ms = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of ms) m.dispose();
      }
    });
  }

  return {
    root: bikeRoot,
    tiltGroup: bikeTiltGroup,
    frontWheel,
    rearWheel,
    crankPivot,
    sync,
    getHandlebarTargetsLocal,
    dispose,
  };
}
