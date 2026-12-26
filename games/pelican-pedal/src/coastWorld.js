/**
 * L2 宫崎骏地中海无尽海岸世界、防泛白低角动态海浪着色器与全定长事件实体池
 * 职责边界：全部海岸循环使用 InstancedMesh 与 posMod(z0 + worldDist, 120) 零 GC 复用；
 * 严格保留左侧 >=65% 开阔海天留白与右侧 x∈[+2.0, +5.5] 正侧评测无遮挡走廊；海面菲涅耳封顶 <=0.52。
 */
import * as THREE from 'three';
import { BIKE_DIMS, clamp, configureAdditiveAlphaSafe, posMod } from './mathKinematics.js';

const LOOP_SPAN = 120;
const LOOP_FAR = 94;

/** 离屏 Canvas 生成暖橡木木纹贴图（木板拼接、木纹丝与沉头钉） */
function createOakPlankTexture(maxAniso) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#c89a68';
  ctx.fillRect(0, 0, 512, 512);

  // 8 块横排暖橡木板带微妙色差与木纹
  const planks = 8;
  const ph = 512 / planks;
  const tones = ['#c99c6b', '#bf905e', '#cf9f6e', '#c49562', '#cca070', '#bc8c5b', '#c89966', '#c29260'];
  for (let i = 0; i < planks; i++) {
    const y0 = i * ph;
    ctx.fillStyle = tones[i];
    ctx.fillRect(0, y0, 512, ph);

    // 柔和木纹纤维
    ctx.strokeStyle = 'rgba(110, 72, 36, 0.14)';
    ctx.lineWidth = 1.6;
    for (let g = 0; g < 7; g++) {
      ctx.beginPath();
      const gy = y0 + 6 + g * 8;
      ctx.moveTo(0, gy);
      ctx.bezierCurveTo(170, gy + Math.sin(i + g) * 3, 340, gy - Math.cos(i + g) * 3, 512, gy);
      ctx.stroke();
    }

    // 板缝暗槽与高光倒角
    ctx.fillStyle = 'rgba(72, 46, 22, 0.42)';
    ctx.fillRect(0, y0, 512, 3);
    ctx.fillStyle = 'rgba(255, 232, 198, 0.22)';
    ctx.fillRect(0, y0 + 3, 512, 1.5);

    // 两侧铆钉小圆点
    ctx.fillStyle = 'rgba(78, 52, 28, 0.55)';
    for (const nx of [46, 256, 466]) {
      ctx.beginPath();
      ctx.arc(nx, y0 + ph * 0.5, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 24);
  tex.anisotropy = Math.min(8, maxAniso || 4);
  return tex;
}

/** 离屏 Canvas 生成 6 色拼接复古沙滩球贴图 */
function createBeachBallTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  const cols = ['#e84a3c', '#faf5e6', '#2da89a', '#faf5e6', '#f2b632', '#faf5e6'];
  const w = 256 / cols.length;
  for (let i = 0; i < cols.length; i++) {
    ctx.fillStyle = cols[i];
    ctx.fillRect(i * w, 0, w + 1, 128);
  }
  ctx.fillStyle = '#faf5e6';
  ctx.fillRect(0, 0, 256, 14);
  ctx.fillRect(0, 114, 256, 14);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 离屏 Canvas 生成柔和光晕精灵贴图（供星河夜骑路灯与金星礼花使用） */
function createSoftGlowTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,245,215,0.55)');
  g.addColorStop(1, 'rgba(255,245,215,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 构造动态低角防泛白地中海海浪着色器材质（菲涅耳严格封顶 <= 0.52，高光绝不过曝） */
function createOceanMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uWorldDist: { value: 0 },
      uShallow: { value: new THREE.Color(0x3baea8) },
      uMid: { value: new THREE.Color(0x1e6f8c) },
      uDeep: { value: new THREE.Color(0x134a6e) },
      uSkyHor: { value: new THREE.Color(0xfce3b6) },
      uSunDir: { value: new THREE.Vector3(-0.7, 0.25, -0.5).normalize() },
      uSunSpec: { value: new THREE.Color(0xffd288) },
      uSpecStr: { value: 0.78 },
      uFogColor: { value: new THREE.Color(0xf6cfa0) },
      uFogNear: { value: 48 },
      uFogFar: { value: 175 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uWorldDist;
      varying vec3 vWorldPos;
      varying float vWaveH;
      varying float vShoreDist;

      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float zScroll = wp.z - uWorldDist;
        float shore = max(0.0, -wp.x - 2.0);
        float amp = smoothstep(0.0, 5.0, shore);
        float w1 = sin(wp.x * 0.34 + zScroll * 0.28 + uTime * 1.65) * 0.14;
        float w2 = cos(wp.x * 0.62 - zScroll * 0.44 + uTime * 2.15) * 0.08;
        float w3 = sin((wp.x + zScroll) * 0.18 + uTime * 1.1) * 0.12;
        float h = (w1 + w2 + w3) * amp;
        wp.y += h;
        vWorldPos = wp.xyz;
        vWaveH = h;
        vShoreDist = shore;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uWorldDist;
      uniform vec3 uShallow;
      uniform vec3 uMid;
      uniform vec3 uDeep;
      uniform vec3 uSkyHor;
      uniform vec3 uSunDir;
      uniform vec3 uSunSpec;
      uniform float uSpecStr;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;
      varying vec3 vWorldPos;
      varying float vWaveH;
      varying float vShoreDist;

      void main() {
        vec3 V = normalize(cameraPosition - vWorldPos);
        float zScroll = vWorldPos.z - uWorldDist;

        // 掠射角法线衰减，杜绝远景/低角变成金属锡箔塑料板
        float grazing = smoothstep(0.08, 0.52, max(V.y, 0.0));
        float nx = (cos(vWorldPos.x * 0.85 + zScroll * 0.62 + uTime * 2.2) * 0.085 +
                    sin(vWorldPos.x * 1.7 - zScroll * 1.1 + uTime * 3.1) * 0.045) * grazing;
        float nz = (sin(vWorldPos.x * 0.55 - zScroll * 0.92 + uTime * 1.9) * 0.085 +
                    cos(vWorldPos.x * 1.4 + zScroll * 1.3 + uTime * 2.7) * 0.045) * grazing;
        vec3 N = normalize(vec3(nx, 1.0, nz));

        // 浅滩碧绿 → 中海蔚蓝 → 远海深蓝三段层次
        float tMid = smoothstep(1.5, 22.0, vShoreDist);
        float tDeep = smoothstep(18.0, 75.0, vShoreDist);
        vec3 waterCol = mix(uShallow, uMid, tMid);
        waterCol = mix(waterCol, uDeep, tDeep);
        waterCol += vec3(0.04, 0.08, 0.07) * clamp(vWaveH * 2.2, 0.0, 0.4);

        // 菲涅耳严格封顶 <= 0.52（严禁低角泛白成塑料反光板）
        float ndotv = clamp(dot(N, V), 0.0, 1.0);
        float fresnel = min(0.04 + 0.96 * pow(1.0 - ndotv, 4.4), 0.52);
        vec3 col = mix(waterCol, uSkyHor * 0.86, fresnel * 0.68);

        // 克制的夕阳/月光波光闪点（上限低于 Bloom 阈值防白屏）
        vec3 L = normalize(uSunDir);
        vec3 H = normalize(L + V);
        float spec = pow(max(dot(N, H), 0.0), 68.0) * uSpecStr * grazing;
        col += uSunSpec * min(spec, 0.72);

        // 岸边温润呼吸浪花泡沫带
        float foamWave = sin(zScroll * 0.42 + uTime * 2.4) * 0.45 + 0.55;
        float foam = smoothstep(2.4, 0.15, vShoreDist) * smoothstep(0.32, 0.85, foamWave) * 0.42;
        col = mix(col, vec3(0.95, 0.96, 0.94), foam);

        // 距离空气透视雾融回海岸地平线
        float camDist = length(cameraPosition - vWorldPos);
        float fogT = smoothstep(uFogNear, uFogFar, camDist);
        col = mix(col, uFogColor, fogT * 0.78);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/** 构造跃空小鱼网格（银鱼或黄金锦鲤，带动态摆尾节点） */
function createFishMesh(isGold) {
  const g = new THREE.Group();
  const bodyMat = isGold
    ? new THREE.MeshPhysicalMaterial({
        color: 0xffc838,
        emissive: new THREE.Color(0xff9a1a),
        emissiveIntensity: 0.42,
        roughness: 0.18,
        metalness: 0.55,
        clearcoat: 0.95,
      })
    : new THREE.MeshPhysicalMaterial({
        color: 0xdcebf7,
        emissive: new THREE.Color(0x66aadd),
        emissiveIntensity: 0.18,
        roughness: 0.16,
        metalness: 0.72,
        clearcoat: 0.95,
      });
  const finMat = new THREE.MeshStandardMaterial({
    color: isGold ? 0xff7b24 : 0x8cc2e8,
    roughness: 0.35,
  });

  const body = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 12), bodyMat);
  body.scale.set(0.45, 0.72, 1.85);
  body.castShadow = true;
  g.add(body);

  const dorsal = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.12, 6), finMat);
  dorsal.position.set(0, 0.085, 0.02);
  dorsal.rotation.x = -0.35;
  g.add(dorsal);

  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0, 0.19);
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.14, 6), finMat);
  tail.rotation.x = Math.PI / 2;
  tail.scale.set(0.32, 1, 1);
  tail.position.z = 0.06;
  tailPivot.add(tail);
  g.add(tailPivot);

  const eyeGeo = new THREE.SphereGeometry(0.018, 8, 8);
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x141820 });
  for (const sx of [-0.042, 0.042]) {
    const e = new THREE.Mesh(eyeGeo, eyeMat);
    e.position.set(sx, 0.02, -0.13);
    g.add(e);
  }
  return { group: g, tailPivot };
}

/** 构造停歇或振翅惊飞的海鸥网格 */
function createSeagullMesh(isCop = false) {
  const g = new THREE.Group();
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8f6f0, roughness: 0.72 });
  const grayMat = new THREE.MeshStandardMaterial({ color: 0x9aa6b5, roughness: 0.75 });
  const beakMat = new THREE.MeshStandardMaterial({ color: 0xf2a438, roughness: 0.45 });

  const body = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 10), whiteMat);
  body.scale.set(0.72, 0.78, 1.42);
  body.castShadow = true;
  g.add(body);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 10), whiteMat);
  head.position.set(0, 0.11, -0.13);
  g.add(head);

  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.11, 8), beakMat);
  beak.rotation.x = -Math.PI / 2;
  beak.position.set(0, 0.10, -0.23);
  g.add(beak);

  const wingGeo = new THREE.BoxGeometry(0.28, 0.024, 0.13);
  wingGeo.translate(-0.14, 0, 0);
  const wingL = new THREE.Mesh(wingGeo, grayMat);
  wingL.position.set(-0.07, 0.04, 0);
  g.add(wingL);

  const wingGeoR = new THREE.BoxGeometry(0.28, 0.024, 0.13);
  wingGeoR.translate(0.14, 0, 0);
  const wingR = new THREE.Mesh(wingGeoR, grayMat);
  wingR.position.set(0.07, 0.04, 0);
  g.add(wingR);

  let flagPivot = null;
  if (isCop) {
    // 海鸥交警藏青警帽、口哨与可挥舞小红旗
    const capMat = new THREE.MeshStandardMaterial({ color: 0x1d3560, roughness: 0.55 });
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.068, 0.055, 12), capMat);
    cap.position.set(0, 0.19, -0.13);
    g.add(cap);
    const brim = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.012, 0.08), capMat);
    brim.position.set(0, 0.165, -0.18);
    g.add(brim);

    flagPivot = new THREE.Group();
    flagPivot.position.set(0.16, 0.06, -0.05);
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.010, 0.42, 8), new THREE.MeshStandardMaterial({ color: 0xd9c298 }));
    stick.position.y = 0.20;
    flagPivot.add(stick);
    const flag = new THREE.Mesh(
      new THREE.PlaneGeometry(0.24, 0.16),
      new THREE.MeshStandardMaterial({ color: 0xe53935, side: THREE.DoubleSide, roughness: 0.65 }),
    );
    flag.position.set(0.12, 0.33, 0);
    flagPivot.add(flag);
    flagPivot.visible = false;
    g.add(flagPivot);
  }

  return { group: g, wingL, wingR, flagPivot };
}

/** 构造过街小螃蟹与小海龟群 */
function createCrosserCritter(isTurtle) {
  const g = new THREE.Group();
  if (isTurtle) {
    const shell = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
      new THREE.MeshStandardMaterial({ color: 0x3b8c58, roughness: 0.65 }),
    );
    shell.scale.set(1.0, 0.72, 1.25);
    shell.position.y = 0.05;
    shell.castShadow = true;
    g.add(shell);
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.055, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0x62ab74, roughness: 0.7 }),
    );
    head.position.set(0, 0.08, -0.18);
    g.add(head);
  } else {
    const crabMat = new THREE.MeshStandardMaterial({ color: 0xe2533c, roughness: 0.52 });
    const shell = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 10), crabMat);
    shell.scale.set(1.25, 0.58, 0.92);
    shell.position.y = 0.075;
    shell.castShadow = true;
    g.add(shell);
    for (const sx of [-0.14, 0.14]) {
      const claw = new THREE.Mesh(new THREE.SphereGeometry(0.048, 8, 8), crabMat);
      claw.position.set(sx, 0.11, -0.09);
      g.add(claw);
    }
  }
  return g;
}

/** 创建完整无尽地中海海岸场景与动态事件渲染层 */
export function createCoastWorld(maxAniso) {
  const group = new THREE.Group();
  group.name = 'coast_world';

  const oakTex = createOakPlankTexture(maxAniso);
  const ballTex = createBeachBallTexture();
  const glowTex = createSoftGlowTexture();

  // 1. 左侧无尽地中海动态海浪平面（x ∈ [-185, -1.95], y = -1.15，菲涅耳 <=0.52）
  const oceanGeo = new THREE.PlaneGeometry(184, 240, 64, 72);
  oceanGeo.rotateX(-Math.PI / 2);
  const oceanMat = createOceanMaterial();
  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.position.set(-93.95, BIKE_DIMS.SEA_Y, -35);
  group.add(oceanMesh);

  // 2. 暖橡木栈道主路面（顶面精确为 y = 0.000，UV 随 worldDist 精确无滑滚移）
  const deckGeo = new THREE.BoxGeometry(4.06, 0.18, 180);
  const deckMat = new THREE.MeshStandardMaterial({
    map: oakTex,
    roughness: 0.78,
    metalness: 0.0,
  });
  const deckMesh = new THREE.Mesh(deckGeo, deckMat);
  deckMesh.position.set(0, -0.09, -35);
  deckMesh.receiveShadow = true;
  group.add(deckMesh);

  // 右侧浅金海滨石砖步行长廊（x ∈ [+2.03, +16.5]，保持 x ∈ [+2.0, +5.5] 低平无遮挡走廊供正侧机位纯海天取景）
  const promGeo = new THREE.BoxGeometry(16, 0.24, 180);
  const promMat = new THREE.MeshStandardMaterial({ color: 0xe6d6b5, roughness: 0.88 });
  const promMesh = new THREE.Mesh(promGeo, promMat);
  promMesh.position.set(10.03, -0.14, -35);
  promMesh.receiveShadow = true;
  group.add(promMesh);

  // 栈道边缘深木护边条与右侧白石路缘
  const edgeMat = new THREE.MeshStandardMaterial({ color: 0x8f663e, roughness: 0.86 });
  const leftEdge = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.22, 180), edgeMat);
  leftEdge.position.set(-2.04, -0.06, -35);
  group.add(leftEdge);

  const curbMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 0.12, 180),
    new THREE.MeshStandardMaterial({ color: 0xf4ead4, roughness: 0.82 }),
  );
  curbMesh.position.set(2.08, 0.01, -35);
  curbMesh.receiveShadow = true;
  group.add(curbMesh);

  // 3. InstancedMesh 海侧栈道木桩与水下支撑桩（周期 4m，共 30 组）
  const postCount = 30;
  const postGeo = new THREE.CylinderGeometry(0.068, 0.078, 1.04, 10);
  const postMat = new THREE.MeshStandardMaterial({ color: 0x9c6e44, roughness: 0.86 });
  const postInst = new THREE.InstancedMesh(postGeo, postMat, postCount);
  postInst.castShadow = true;
  postInst.receiveShadow = true;
  group.add(postInst);

  const ropeRail = new THREE.Mesh(
    new THREE.CylinderGeometry(0.026, 0.026, 180, 8),
    new THREE.MeshStandardMaterial({ color: 0xd9c298, roughness: 0.88 }),
  );
  ropeRail.rotation.x = Math.PI / 2;
  ropeRail.position.set(-2.02, 0.82, -35);
  group.add(ropeRail);

  const pilingGeo = new THREE.CylinderGeometry(0.11, 0.13, 1.65, 10);
  const pilingMat = new THREE.MeshStandardMaterial({ color: 0x6f4d30, roughness: 0.92 });
  const pilingInst = new THREE.InstancedMesh(pilingGeo, pilingMat, postCount);
  group.add(pilingInst);

  // 4. InstancedMesh 海岸复古暖路灯（设于 x = +5.65，避开正侧评测走廊；白昼自发光为 0，暮色/夜骑亮起）
  const lampCount = 8;
  const lampSpacing = LOOP_SPAN / lampCount;
  const lampPoleGeo = new THREE.CylinderGeometry(0.055, 0.082, 4.1, 10);
  const lampPoleMat = new THREE.MeshStandardMaterial({ color: 0x2a3b42, roughness: 0.48, metalness: 0.55 });
  const lampPoleInst = new THREE.InstancedMesh(lampPoleGeo, lampPoleMat, lampCount);
  lampPoleInst.castShadow = true;
  group.add(lampPoleInst);

  const lampGlobeGeo = new THREE.SphereGeometry(0.24, 14, 12);
  const lampGlobeMat = new THREE.MeshStandardMaterial({
    color: 0xfff5dc,
    emissive: new THREE.Color(0xffc970),
    emissiveIntensity: 0.0,
    roughness: 0.22,
  });
  const lampGlobeInst = new THREE.InstancedMesh(lampGlobeGeo, lampGlobeMat, lampCount);
  group.add(lampGlobeInst);

  const lampHaloGeo = new THREE.PlaneGeometry(2.1, 2.1);
  const lampHaloMat = configureAdditiveAlphaSafe(
    new THREE.MeshBasicMaterial({
      map: glowTex,
      color: new THREE.Color(0xffc870).multiplyScalar(1.3),
      opacity: 0.0,
      side: THREE.DoubleSide,
    }),
  );
  const lampHaloInst = new THREE.InstancedMesh(lampHaloGeo, lampHaloMat, lampCount);
  lampHaloInst.visible = false;
  group.add(lampHaloInst);

  // 5. InstancedMesh 地中海彩色海岸小屋、红陶斜屋顶、红白条纹遮阳棚与弯曲棕榈树（x >= +7.2）
  const houseCount = 10;
  const houseGeo = new THREE.BoxGeometry(3.8, 3.6, 5.4);
  const houseMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });
  const houseInst = new THREE.InstancedMesh(houseGeo, houseMat, houseCount);
  houseInst.castShadow = true;
  houseInst.receiveShadow = true;
  const housePalette = [0xf7eed8, 0xf5d6b8, 0xe8e4d5, 0xf2c8a2, 0xdfe9e6];
  const tmpCol = new THREE.Color();
  for (let i = 0; i < houseCount; i++) {
    houseInst.setColorAt(i, tmpCol.setHex(housePalette[i % housePalette.length]));
  }
  houseInst.instanceColor.needsUpdate = true;
  group.add(houseInst);

  const roofGeo = new THREE.ConeGeometry(3.5, 1.75, 4);
  roofGeo.rotateY(Math.PI / 4);
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xc95d3e, roughness: 0.82 });
  const roofInst = new THREE.InstancedMesh(roofGeo, roofMat, houseCount);
  roofInst.castShadow = true;
  group.add(roofInst);

  // 红白遮阳棚
  const awningGeo = new THREE.BoxGeometry(1.4, 0.14, 3.6);
  const awningMat = new THREE.MeshStandardMaterial({ color: 0xd9483b, roughness: 0.72 });
  const awningInst = new THREE.InstancedMesh(awningGeo, awningMat, houseCount);
  group.add(awningInst);

  // 海岸弯曲棕榈树干 + 伞状棕榈冠（InstancedMesh）
  const palmCount = 12;
  const trunkGeo = new THREE.CylinderGeometry(0.11, 0.19, 5.2, 10);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x8f6642, roughness: 0.90 });
  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, palmCount);
  trunkInst.castShadow = true;
  group.add(trunkInst);

  const frondGeo = new THREE.ConeGeometry(1.9, 1.15, 7);
  const frondMat = new THREE.MeshStandardMaterial({ color: 0x4b8f54, roughness: 0.76 });
  const frondInst = new THREE.InstancedMesh(frondGeo, frondMat, palmCount);
  frondInst.castShadow = true;
  group.add(frondInst);

  // 远海岬角红白灯塔与岛屿剪影（营造宫崎骏海天纵深，不占主视野）
  const lighthouseGroup = new THREE.Group();
  lighthouseGroup.position.set(-42, BIKE_DIMS.SEA_Y, -78);
  const isle = new THREE.Mesh(
    new THREE.ConeGeometry(14, 5.2, 10),
    new THREE.MeshStandardMaterial({ color: 0x6b8875, roughness: 0.92 }),
  );
  isle.position.y = 1.6;
  lighthouseGroup.add(isle);
  const lhTower = new THREE.Mesh(
    new THREE.CylinderGeometry(0.95, 1.55, 10.5, 16),
    new THREE.MeshStandardMaterial({ color: 0xf6f1e4, roughness: 0.65 }),
  );
  lhTower.position.y = 8.4;
  lighthouseGroup.add(lhTower);
  const lhBand = new THREE.Mesh(
    new THREE.CylinderGeometry(1.16, 1.32, 2.8, 16),
    new THREE.MeshStandardMaterial({ color: 0xd9483b, roughness: 0.6 }),
  );
  lhBand.position.y = 8.4;
  lighthouseGroup.add(lhBand);
  const lhCap = new THREE.Mesh(
    new THREE.ConeGeometry(1.15, 1.4, 14),
    new THREE.MeshStandardMaterial({ color: 0xd9483b, roughness: 0.55 }),
  );
  lhCap.position.y = 14.3;
  lighthouseGroup.add(lhCap);
  const lhLanternMat = new THREE.MeshStandardMaterial({
    color: 0xfff3c4,
    emissive: new THREE.Color(0xffd066),
    emissiveIntensity: 0.0,
    roughness: 0.2,
  });
  const lhLantern = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 1.1, 14), lhLanternMat);
  lhLantern.position.y = 13.5;
  lighthouseGroup.add(lhLantern);
  group.add(lighthouseGroup);

  // 6. 斑马线、红绿灯杆、过街螃蟹/海龟群与海鸥交警
  const crosswalkGroup = new THREE.Group();
  const stripeMat = new THREE.MeshStandardMaterial({
    color: 0xfaf6ea,
    roughness: 0.82,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const stripeGeo = new THREE.PlaneGeometry(0.38, 2.2);
  stripeGeo.rotateX(-Math.PI / 2);
  for (let i = -3; i <= 3; i++) {
    const st = new THREE.Mesh(stripeGeo, stripeMat);
    st.position.set(i * 0.54, 0.008, 0);
    crosswalkGroup.add(st);
  }
  // 白色停车线（位于斑马线前方 2.1m，便于肉眼对齐左倾 9° 礼让停驻）
  const stopLine = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 0.22), stripeMat);
  stopLine.rotation.x = -Math.PI / 2;
  stopLine.position.set(0, 0.009, 2.1);
  crosswalkGroup.add(stopLine);

  // 复古绿铁红绿灯柱（立于右侧路缘 x=+2.18，不阻挡骑行道）
  const tlPole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.065, 0.085, 3.3, 12),
    new THREE.MeshStandardMaterial({ color: 0x26413e, roughness: 0.5, metalness: 0.45 }),
  );
  tlPole.position.set(2.18, 1.65, -0.3);
  tlPole.castShadow = true;
  crosswalkGroup.add(tlPole);

  const tlBox = new THREE.Mesh(
    new THREE.BoxGeometry(0.36, 0.96, 0.30),
    new THREE.MeshStandardMaterial({ color: 0x1e242b, roughness: 0.55 }),
  );
  tlBox.position.set(2.18, 2.95, -0.3);
  crosswalkGroup.add(tlBox);

  const redLensMat = new THREE.MeshStandardMaterial({ color: 0x4a1414, emissive: new THREE.Color(0xff3830), emissiveIntensity: 0 });
  const yelLensMat = new THREE.MeshStandardMaterial({ color: 0x4a3b12, emissive: new THREE.Color(0xffc938), emissiveIntensity: 0 });
  const grnLensMat = new THREE.MeshStandardMaterial({ color: 0x144524, emissive: new THREE.Color(0x32e068), emissiveIntensity: 2.0 });
  const lensGeo = new THREE.SphereGeometry(0.105, 14, 12);

  const redLens = new THREE.Mesh(lensGeo, redLensMat);
  redLens.position.set(2.18, 3.24, -0.14);
  const yelLens = new THREE.Mesh(lensGeo, yelLensMat);
  yelLens.position.set(2.18, 2.95, -0.14);
  const grnLens = new THREE.Mesh(lensGeo, grnLensMat);
  grnLens.position.set(2.18, 2.66, -0.14);
  crosswalkGroup.add(redLens, yelLens, grnLens);

  // 4 只过街小螃蟹与小海龟
  const crossers = [];
  for (let i = 0; i < 4; i++) {
    const cr = createCrosserCritter(i % 2 === 1);
    cr.position.set(1.8 - i * 0.5, 0.0, (i % 2 - 0.5) * 0.65);
    cr.rotation.y = Math.PI / 2;
    crosswalkGroup.add(cr);
    crossers.push(cr);
  }

  // 路口海鸥交警（立于左侧海边木桩顶）
  const copRig = createSeagullMesh(true);
  copRig.group.position.set(-2.02, 1.05, -0.35);
  copRig.group.rotation.y = -Math.PI * 0.35;
  crosswalkGroup.add(copRig.group);
  group.add(crosswalkGroup);

  // 7. 动态跃空飞鱼池（10 条）、沙滩球池（4 个）、护栏打盹海鸥池（6 只）与文明礼让金星礼花池
  const fishRigs = [];
  for (let i = 0; i < 10; i++) {
    const silver = createFishMesh(false);
    const gold = createFishMesh(true);
    silver.group.visible = false;
    gold.group.visible = false;
    group.add(silver.group, gold.group);
    fishRigs.push({ silver, gold });
  }

  const ballMeshes = [];
  const ballGeo = new THREE.SphereGeometry(0.36, 20, 16);
  const ballMat = new THREE.MeshPhysicalMaterial({
    map: ballTex,
    roughness: 0.24,
    clearcoat: 0.85,
  });
  for (let i = 0; i < 4; i++) {
    const bm = new THREE.Mesh(ballGeo, ballMat);
    bm.castShadow = true;
    bm.visible = false;
    group.add(bm);
    ballMeshes.push(bm);
  }

  const gullRigs = [];
  for (let i = 0; i < 6; i++) {
    const gr = createSeagullMesh(false);
    group.add(gr.group);
    gullRigs.push(gr);
  }

  // 文明等灯金星礼花（保 Alpha 加色星芒，严禁挖洞）
  const STAR_COUNT = 28;
  const starGeo = new THREE.PlaneGeometry(0.24, 0.24);
  const starMat = configureAdditiveAlphaSafe(
    new THREE.MeshBasicMaterial({
      map: glowTex,
      color: new THREE.Color(0xffd855).multiplyScalar(1.9),
      opacity: 0.95,
      side: THREE.DoubleSide,
    }),
  );
  const starInst = new THREE.InstancedMesh(starGeo, starMat, STAR_COUNT);
  starInst.visible = false;
  group.add(starInst);

  const dummy = new THREE.Object3D();
  const nearestLamps = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

  /** 每帧同步全部海岸循环实例、海洋着色器、路口红绿灯、飞鱼、沙滩球、海鸥与礼花 */
  function sync(state, curMood, camera) {
    const wd = state.worldDist;
    const elapsed = state.elapsed;

    // 1. 栈道 UV 无滑滚移（180m 平面重复 24 次 -> 每 7.5m 一个贴图周期，与 worldDist 严格同步零滑冰）
    oakTex.offset.y = -(wd / (180 / 24));

    // 2. 更新防泛白海洋着色器参数
    oceanMat.uniforms.uTime.value = elapsed;
    oceanMat.uniforms.uWorldDist.value = wd;
    oceanMat.uniforms.uShallow.value.copy(curMood.seaShallow);
    oceanMat.uniforms.uMid.value.copy(curMood.seaMid);
    oceanMat.uniforms.uDeep.value.copy(curMood.seaDeep);
    oceanMat.uniforms.uSkyHor.value.copy(curMood.skyHor);
    oceanMat.uniforms.uSunDir.value.copy(curMood.sunPos).normalize();
    oceanMat.uniforms.uSunSpec.value.copy(curMood.seaSunSpec);
    oceanMat.uniforms.uSpecStr.value = curMood.seaSpecStr;
    oceanMat.uniforms.uFogColor.value.copy(curMood.fogColor);
    oceanMat.uniforms.uFogNear.value = curMood.fogNear;
    oceanMat.uniforms.uFogFar.value = curMood.fogFar;

    // 3. 海侧木桩与水下支撑桩循环
    const postStep = LOOP_SPAN / postCount;
    for (let i = 0; i < postCount; i++) {
      const z = posMod(i * postStep + wd, LOOP_SPAN) - LOOP_FAR;
      dummy.position.set(-2.02, 0.48, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      postInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(-1.82, -0.92, z);
      dummy.updateMatrix();
      pilingInst.setMatrixAt(i, dummy.matrix);
    }
    postInst.instanceMatrix.needsUpdate = true;
    pilingInst.instanceMatrix.needsUpdate = true;

    // 4. 海岸路灯循环 + 同步 3 盏最近路灯点光源位置
    lampGlobeMat.emissiveIntensity = curMood.lampEmissive;
    lhLanternMat.emissiveIntensity = curMood.lampEmissive * 1.1;
    const haloOp = clamp(curMood.lampEmissive / 2.2, 0, 0.72);
    lampHaloInst.visible = haloOp > 0.04;
    lampHaloMat.opacity = haloOp;

    const lampZs = [];
    for (let i = 0; i < lampCount; i++) {
      const z = posMod(i * lampSpacing + wd, LOOP_SPAN) - LOOP_FAR;
      lampZs.push(z);
      dummy.position.set(5.65, 2.0, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      lampPoleInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(5.65, 4.12, z);
      dummy.updateMatrix();
      lampGlobeInst.setMatrixAt(i, dummy.matrix);

      if (lampHaloInst.visible) {
        dummy.position.set(5.65, 4.12, z);
        dummy.quaternion.copy(camera.quaternion);
        dummy.updateMatrix();
        lampHaloInst.setMatrixAt(i, dummy.matrix);
      }
    }
    lampPoleInst.instanceMatrix.needsUpdate = true;
    lampGlobeInst.instanceMatrix.needsUpdate = true;
    if (lampHaloInst.visible) lampHaloInst.instanceMatrix.needsUpdate = true;

    lampZs.sort((a, b) => Math.abs(a) - Math.abs(b));
    for (let i = 0; i < 3; i++) {
      nearestLamps[i].set(5.4, 3.8, lampZs[i] ?? 0);
    }

    // 5. 右侧地中海彩色小屋、屋顶、遮阳棚与海岸棕榈循环
    const houseStep = LOOP_SPAN / houseCount;
    for (let i = 0; i < houseCount; i++) {
      const z = posMod(i * houseStep + wd, LOOP_SPAN) - LOOP_FAR;
      const hScale = 0.86 + (i % 3) * 0.16;
      const hx = 9.8 + (i % 2) * 1.2;
      dummy.position.set(hx, 1.72 * hScale, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, hScale, 1);
      dummy.updateMatrix();
      houseInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(hx, 3.55 * hScale + 0.85, z);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      roofInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(hx - 2.35, 2.15, z);
      dummy.rotation.set(0, 0, 0.32);
      dummy.updateMatrix();
      awningInst.setMatrixAt(i, dummy.matrix);
    }
    houseInst.instanceMatrix.needsUpdate = true;
    roofInst.instanceMatrix.needsUpdate = true;
    awningInst.instanceMatrix.needsUpdate = true;

    const palmStep = LOOP_SPAN / palmCount;
    for (let i = 0; i < palmCount; i++) {
      const z = posMod(i * palmStep + wd + 5, LOOP_SPAN) - LOOP_FAR;
      const sway = Math.sin(elapsed * 1.6 + i * 1.3) * 0.04;
      const px = 6.9 + (i % 2) * 0.9;
      dummy.position.set(px, 2.5, z);
      dummy.rotation.set(0, 0, 0.14 + sway);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(px - 0.38, 5.05, z);
      dummy.rotation.set(0, i * 0.8, sway * 1.4);
      dummy.updateMatrix();
      frondInst.setMatrixAt(i, dummy.matrix);
    }
    trunkInst.instanceMatrix.needsUpdate = true;
    frondInst.instanceMatrix.needsUpdate = true;

    // 6. 红绿灯斑马线、过街小动物与海鸥交警
    const cw = state.crosswalk;
    const zCross = wd - cw.nextS;
    crosswalkGroup.visible = zCross > -85 && zCross < 22;
    if (crosswalkGroup.visible) {
      crosswalkGroup.position.set(0, 0, zCross);
      redLensMat.emissiveIntensity = cw.phase === 'red' ? 2.6 : 0.0;
      yelLensMat.emissiveIntensity = cw.phase === 'yellow' ? 2.4 : 0.0;
      grnLensMat.emissiveIntensity = cw.phase === 'green' ? 2.2 : 0.0;

      const crossingActive = cw.phase === 'red';
      for (let i = 0; i < crossers.length; i++) {
        const cr = crossers[i];
        cr.visible = crossingActive;
        if (crossingActive) {
          const p = clamp(cw.crossersProgress * 1.35 - i * 0.12, 0, 1);
          cr.position.x = 1.85 - p * 3.7;
          cr.position.y = Math.abs(Math.sin(elapsed * 11 + i)) * 0.04;
        }
      }

      if (cw.copWhistleTimer > 0) {
        copRig.flagPivot.visible = true;
        copRig.flagPivot.rotation.z = Math.sin(elapsed * 22) * 0.55;
        copRig.wingR.rotation.z = 0.65 + Math.sin(elapsed * 22) * 0.35;
      } else {
        copRig.flagPivot.visible = false;
        copRig.wingR.rotation.z = 0;
      }
    }

    // 7. 跃空银鱼与黄金锦鲤
    for (let i = 0; i < state.fishPool.length; i++) {
      const f = state.fishPool[i];
      const rig = fishRigs[i];
      if (!f.active) {
        rig.silver.group.visible = false;
        rig.gold.group.visible = false;
        continue;
      }
      const activeRig = f.golden ? rig.gold : rig.silver;
      const otherRig = f.golden ? rig.silver : rig.gold;
      otherRig.group.visible = false;
      activeRig.group.visible = true;

      const zf = wd - f.s;
      activeRig.group.position.set(f.x, f.y, zf);
      // 鱼头朝跃起方向微仰俯，尾鳍高频摆动
      activeRig.group.rotation.set(clamp(f.vy * 0.14, -0.8, 0.8), -Math.PI / 2, 0);
      activeRig.tailPivot.rotation.y = Math.sin(elapsed * 24 + i) * 0.45;
    }

    // 8. 彩色沙滩球
    for (let i = 0; i < state.ballPool.length; i++) {
      const b = state.ballPool[i];
      const m = ballMeshes[i];
      m.visible = b.active;
      if (b.active) {
        m.position.set(b.x, b.y, wd - b.s);
        m.rotation.set(b.spin, b.spin * 0.5, 0);
      }
    }

    // 9. 护栏打盹/惊飞海鸥
    for (let i = 0; i < state.seagullPool.length; i++) {
      const g = state.seagullPool[i];
      const rig = gullRigs[i];
      const zg = wd - g.s;
      rig.group.visible = zg > -75 && zg < 18;
      if (rig.group.visible) {
        rig.group.position.set(g.x, g.y, zg);
        if (g.startled) {
          rig.group.rotation.y = 0.8;
          const flap = Math.sin(g.flapPhase) * 0.65;
          rig.wingL.rotation.z = flap;
          rig.wingR.rotation.z = -flap;
        } else {
          rig.group.rotation.y = -Math.PI * 0.45;
          rig.wingL.rotation.z = -0.55;
          rig.wingR.rotation.z = 0.55;
        }
      }
    }

    // 10. 文明等灯金星礼花
    starInst.visible = state.confettiBurstTimer > 0;
    if (starInst.visible) {
      const t = 1 - clamp(state.confettiBurstTimer / 2.6, 0, 1);
      for (let i = 0; i < STAR_COUNT; i++) {
        const ang = (i / STAR_COUNT) * Math.PI * 2 + t * 1.4;
        const rad = 0.4 + t * (1.8 + (i % 4) * 0.45);
        const sy = 1.2 + Math.sin(t * Math.PI) * (1.4 + (i % 5) * 0.25);
        dummy.position.set(state.laneX + Math.cos(ang) * rad, sy, Math.sin(ang) * rad);
        dummy.quaternion.copy(camera.quaternion);
        const sc = (1 - t) * (0.8 + (i % 3) * 0.3);
        dummy.scale.set(sc, sc, 1);
        dummy.updateMatrix();
        starInst.setMatrixAt(i, dummy.matrix);
      }
      starInst.instanceMatrix.needsUpdate = true;
    }

    return nearestLamps;
  }

  function dispose() {
    oakTex.dispose();
    ballTex.dispose();
    glowTex.dispose();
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
    sync,
    warmupObjects: [group, crosswalkGroup, starInst, lampHaloInst],
    dispose,
  };
}
