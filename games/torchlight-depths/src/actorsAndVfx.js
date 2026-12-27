/**
 * L2 多部件披风火把勇者、3 类差异化暗黑怪物与 Alpha 保护真线性 HDR 战斗特效定长对象池
 * 职责边界：拒绝单盒敷衍角色；荧光史莱姆采用 clearcoat + opacity + 菲涅耳 + 自发光绿核（严禁高耗 transmission）；
 * 三段新月剑气、爆燃炽金冲击环、暗影紫球、火把火星、打击火花与水花严守 Alpha 保护、真线性 HDR 与热循环零分配。
 */
import * as THREE from 'three';
import { PALETTE, clamp, createMulberry32, lerp } from './tdConstants.js';
import { configureAlphaSafeBlending } from './dungeonRenderer.js';

/** 创建纯柔边高斯光晕贴图（严禁实心硬圆球粒子） */
function createSoftGlowTexture() {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S * 0.5, S * 0.5, 0, S * 0.5, S * 0.5, S * 0.5);
  g.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  g.addColorStop(0.28, 'rgba(255,255,255,0.68)');
  g.addColorStop(0.62, 'rgba(255,255,255,0.18)');
  g.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 创建暗影法师地面锚定暗斑与爆燃焦痕贴图 */
function createDarkDecalTexture() {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S * 0.5, S * 0.5, 2, S * 0.5, S * 0.5, S * 0.48);
  g.addColorStop(0.0, 'rgba(5,5,8,0.85)');
  g.addColorStop(0.65, 'rgba(12,8,10,0.45)');
  g.addColorStop(1.0, 'rgba(5,5,8,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 为角色与怪物材质注入背光侧冷蓝菲涅耳边光（#3a4a6e），仅在背对主火把一侧生效，形成冷暖油画立体轮廓 */
function injectBacklitColdRim(material, heroTorchUniforms, strength = 1.55) {
  if (!heroTorchUniforms) return;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTorchPos = heroTorchUniforms.uTorchPos;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vTdWorldPos;
        varying vec3 vTdWorldNormal;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vTdWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vTdWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uTorchPos;
        varying vec3 vTdWorldPos;
        varying vec3 vTdWorldNormal;`,
      )
      .replace(
        '#include <dithering_fragment>',
        `
        vec3 tdToTorch = normalize(uTorchPos - vTdWorldPos);
        float tdBacklit = 1.0 - smoothstep(-0.35, 0.35, dot(normalize(vTdWorldNormal), tdToTorch));
        float tdFres = pow(clamp(1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.0, 1.0), 2.6);
        gl_FragColor.rgb += vec3(0.085, 0.138, 0.31) * tdFres * (0.35 + 0.65 * tdBacklit) * ${strength.toFixed(2)};
        #include <dithering_fragment>
        `,
      );
  };
}

export function createActorsAndVfx(scene, heroTorchUniforms = null) {
  const disposables = [];
  const track = (x) => {
    disposables.push(x);
    return x;
  };
  const softGlowTex = track(createSoftGlowTexture());
  const darkDecalTex = track(createDarkDecalTexture());

  // ==================== 1. 披风火把勇者（1.45m 多部件模型：铁盔、微摆短披风、左火把、右宽刃剑） ====================
  const heroGroup = new THREE.Group();
  heroGroup.name = 'Hero_Torchbearer';
  scene.add(heroGroup);

  const heroBodyPivot = new THREE.Group();
  heroGroup.add(heroBodyPivot);

  const heroArmorMat = track(
    new THREE.MeshStandardMaterial({
      color: PALETTE.heroArmor,
      roughness: 0.48,
      metalness: 0.62,
    }),
  );
  injectBacklitColdRim(heroArmorMat, heroTorchUniforms, 1.7);
  const heroDarkLeatherMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x262124,
      roughness: 0.82,
      metalness: 0.14,
    }),
  );
  const heroSteelMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xc2c8d2,
      emissive: new THREE.Color(0x283244),
      emissiveIntensity: 0.25,
      roughness: 0.28,
      metalness: 0.88,
    }),
  );
  injectBacklitColdRim(heroSteelMat, heroTorchUniforms, 1.4);
  const woodMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x4a2c16,
      roughness: 0.88,
      metalness: 0.04,
    }),
  );

  // 勇者自身关闭 castShadow（脚下用柔暗贴花锚定接触阴影），避免紧贴左手的火把被自身躯干/头盔遮出巨大死黑扇区
  const torsoMesh = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.18, 0.36, 8, 14)), heroArmorMat);
  torsoMesh.position.y = 0.84;
  heroBodyPivot.add(torsoMesh);

  const heroFootShadowMat = track(
    configureAlphaSafeBlending(
      new THREE.MeshBasicMaterial({ map: darkDecalTex, opacity: 0.68 }),
      'normal',
    ),
  );
  const heroFootShadow = new THREE.Mesh(track(new THREE.PlaneGeometry(1.05, 1.05)), heroFootShadowMat);
  heroFootShadow.rotation.x = -Math.PI / 2;
  heroFootShadow.position.y = 0.025;
  heroGroup.add(heroFootShadow);

  const pauldronGeo = track(new THREE.SphereGeometry(0.12, 10, 8));
  for (const sx of [-0.23, 0.23]) {
    const p = new THREE.Mesh(pauldronGeo, heroArmorMat);
    p.scale.set(1.1, 0.8, 1.0);
    p.position.set(sx, 1.06, 0);
    heroBodyPivot.add(p);
  }

  // 头盔 + 鼻甲片 + 暗缝面罩
  const headGroup = new THREE.Group();
  headGroup.position.y = 1.27;
  const helmDome = new THREE.Mesh(track(new THREE.SphereGeometry(0.155, 14, 12)), heroArmorMat);
  headGroup.add(helmDome);
  const nasal = new THREE.Mesh(track(new THREE.BoxGeometry(0.036, 0.16, 0.05)), heroSteelMat);
  nasal.position.set(0, -0.02, 0.145);
  headGroup.add(nasal);
  const visor = new THREE.Mesh(track(new THREE.BoxGeometry(0.20, 0.045, 0.06)), heroDarkLeatherMat);
  visor.position.set(0, 0.0, 0.12);
  headGroup.add(visor);
  heroBodyPivot.add(headGroup);

  // 双腿
  const legGeo = track(new THREE.CapsuleGeometry(0.072, 0.34, 6, 10));
  const leftLeg = new THREE.Mesh(legGeo, heroDarkLeatherMat);
  leftLeg.position.set(-0.10, 0.28, 0);
  const rightLeg = new THREE.Mesh(legGeo, heroDarkLeatherMat);
  rightLeg.position.set(0.10, 0.28, 0);
  heroBodyPivot.add(leftLeg, rightLeg);

  // 暗红披风（顶点着色器随移动速度向后飘摆）
  const capeGeo = track(new THREE.PlaneGeometry(0.56, 0.84, 5, 9));
  capeGeo.translate(0, -0.42, 0);
  const capeMat = track(
    new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uSpeed: { value: 0 },
        uTorchDir: { value: new THREE.Vector3(0.4, 0.6, 0.5).normalize() },
      },
      vertexShader: `
        uniform float uTime;
        uniform float uSpeed;
        varying vec2 vUv;
        varying vec3 vNormalW;
        void main() {
          vUv = uv;
          float drop = 1.0 - uv.y;
          vec3 p = position;
          // 披风越往下摆幅越大，奔跑时自然向后拖曳形成锐利三角剪影
          p.x *= mix(0.68, 1.24, drop);
          float wave = sin(drop * 5.2 - uTime * 7.5 + p.x * 4.0) * 0.055 * drop * drop;
          p.z -= (0.12 + 0.18 * clamp(uSpeed / 6.5, 0.0, 1.4)) * drop + wave;
          vNormalW = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uTorchDir;
        varying vec2 vUv;
        varying vec3 vNormalW;
        void main() {
          // 暗红哥特披风（线性空间真色值）+ 冷蓝微弱边光
          vec3 baseCol = vec3(0.16, 0.015, 0.024);
          float lit = clamp(abs(dot(normalize(vNormalW), uTorchDir)) * 0.75 + 0.28, 0.2, 1.0);
          float hem = smoothstep(0.0, 0.12, vUv.y);
          vec3 rim = vec3(0.042, 0.068, 0.156) * (1.0 - hem) * 0.45;
          gl_FragColor = vec4(baseCol * lit + rim, 1.0);
        }
      `,
    }),
  );
  const capeMesh = new THREE.Mesh(capeGeo, capeMat);
  capeMesh.position.set(0, 1.12, -0.16);
  heroBodyPivot.add(capeMesh);

  // 左手持火把（在模型局部 +X 侧，使俯视右前方观察火把在左、剑在右清晰不对称）
  const leftArmPivot = new THREE.Group();
  leftArmPivot.position.set(0.24, 1.02, 0.04);
  heroBodyPivot.add(leftArmPivot);

  const armGeo = track(new THREE.CapsuleGeometry(0.056, 0.26, 6, 8));
  const leftArm = new THREE.Mesh(armGeo, heroArmorMat);
  leftArm.position.set(0.04, -0.06, 0.12);
  leftArm.rotation.x = Math.PI * 0.36;
  leftArmPivot.add(leftArm);

  const torchStick = new THREE.Mesh(track(new THREE.CylinderGeometry(0.036, 0.028, 0.56, 8)), woodMat);
  torchStick.position.set(0.11, 0.14, 0.25);
  torchStick.rotation.x = 0.18;
  leftArmPivot.add(torchStick);

  // 火把顶部动态水滴火焰（真线性 HDR 炽金 -> 暖橙，绝不发白）
  const heroFlameGeo = track(new THREE.PlaneGeometry(0.28, 0.42));
  const heroFlameMat = track(
    configureAlphaSafeBlending(
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uBurst: { value: 0 },
        },
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            // 面向相机公告板旋转，保证任意转向均饱满可读
            vec4 mvCenter = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
            mvCenter.xy += position.xy;
            gl_Position = projectionMatrix * mvCenter;
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform float uBurst;
          varying vec2 vUv;
          void main() {
            float y = vUv.y;
            float sway = sin(y * 7.0 - uTime * 16.0) * 0.14 * y;
            float dx = abs((vUv.x - 0.5 + sway) * 2.0);
            float w = (1.0 - smoothstep(0.08, 1.0, y)) * smoothstep(0.0, 0.24, y) * (1.12 + 0.35 * uBurst);
            float mask = 1.0 - smoothstep(w * 0.28, max(0.05, w), dx);
            if (mask < 0.01) discard;
            vec3 gold = vec3(1.0, 0.631, 0.162) * (1.75 + 0.35 * uBurst);
            vec3 orange = vec3(1.0, 0.258, 0.033) * 1.45;
            vec3 col = mix(gold, orange, smoothstep(0.12, 0.72, y));
            gl_FragColor = vec4(min(col, vec3(1.85, 1.30, 0.48)), mask * 0.96);
          }
        `,
      }),
      'additive',
    ),
  );
  const heroTorchFlame = new THREE.Mesh(heroFlameGeo, heroFlameMat);
  heroTorchFlame.position.set(0.11, 0.48, 0.30);
  heroTorchFlame.renderOrder = 60;
  leftArmPivot.add(heroTorchFlame);

  const heroTorchHaloMat = track(
    configureAlphaSafeBlending(
      new THREE.SpriteMaterial({
        map: softGlowTex,
        color: new THREE.Color(PALETTE.torchCore),
        opacity: 0.48,
      }),
      'additive',
    ),
  );
  const heroTorchHalo = new THREE.Sprite(heroTorchHaloMat);
  heroTorchHalo.position.set(0.11, 0.45, 0.30);
  heroTorchHalo.scale.set(0.85, 0.85, 1);
  heroTorchHalo.renderOrder = 58;
  leftArmPivot.add(heroTorchHalo);

  // 右手宽刃长剑（含护手、剑柄与挥砍枢轴）
  const rightArmPivot = new THREE.Group();
  rightArmPivot.position.set(-0.24, 0.98, 0.02);
  heroBodyPivot.add(rightArmPivot);

  const rightArm = new THREE.Mesh(armGeo, heroArmorMat);
  rightArm.position.set(-0.04, -0.06, 0.12);
  rightArm.rotation.x = Math.PI * 0.36;
  rightArmPivot.add(rightArm);

  const swordGroup = new THREE.Group();
  swordGroup.position.set(-0.08, 0.02, 0.24);
  const hilt = new THREE.Mesh(track(new THREE.CylinderGeometry(0.024, 0.024, 0.22, 6)), woodMat);
  hilt.rotation.x = Math.PI / 2;
  swordGroup.add(hilt);
  const guard = new THREE.Mesh(track(new THREE.BoxGeometry(0.22, 0.038, 0.048)), heroArmorMat);
  guard.position.z = 0.10;
  swordGroup.add(guard);
  const blade = new THREE.Mesh(track(new THREE.BoxGeometry(0.072, 0.018, 0.86)), heroSteelMat);
  blade.position.z = 0.54;
  swordGroup.add(blade);
  rightArmPivot.add(swordGroup);

  // ==================== 2. 三类多部件暗黑怪物池（零热分配，覆盖单层生成上限：骷髅24 / 史莱姆24 / 法师18） ====================
  const boneMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xc9c0ae,
      roughness: 0.74,
      metalness: 0.06,
    }),
  );
  injectBacklitColdRim(boneMat, heroTorchUniforms, 1.5);
  const boneFlashMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: new THREE.Color(0xffd070),
      emissiveIntensity: 1.4,
      roughness: 0.4,
    }),
  );
  const skelEyeMat = track(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.084 * 2.8, 1.0 * 2.8, 0.254 * 2.8),
    }),
  );
  const skelEyeHaloMat = track(
    configureAlphaSafeBlending(
      new THREE.SpriteMaterial({
        map: softGlowTex,
        color: new THREE.Color(PALETTE.skeletonEye),
        opacity: 0.72,
      }),
      'additive',
    ),
  );
  const windupBladeMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x706c6c,
      emissive: new THREE.Color(PALETTE.spikeWarn),
      emissiveIntensity: 0.0,
      roughness: 0.48,
      metalness: 0.72,
    }),
  );

  // 荧光史莱姆外壳（严禁 transmission！采用 Alpha 保护 normal 混合 + clearcoat 高光 + 柔和菲涅耳体积感，不截断内部柔光）
  const slimeShellMat = track(
    configureAlphaSafeBlending(
      new THREE.MeshPhysicalMaterial({
        color: PALETTE.slimeShell,
        emissive: new THREE.Color(0x0a2e16),
        emissiveIntensity: 0.48,
        clearcoat: 1.0,
        clearcoatRoughness: 0.14,
        roughness: 0.26,
        metalness: 0.0,
        opacity: 0.76,
      }),
      'normal',
    ),
  );
  slimeShellMat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <dithering_fragment>',
      `
      float slimeNdotV = clamp(abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.0, 1.0);
      float slimeRim = pow(1.0 - slimeNdotV, 3.2) * 0.85;
      gl_FragColor.rgb += vec3(0.20, 0.95, 0.42) * slimeRim;
      #include <dithering_fragment>
      `,
    );
  };
  const slimeCoreMat = track(
    configureAlphaSafeBlending(
      new THREE.SpriteMaterial({
        map: softGlowTex,
        color: new THREE.Color(0x3ce86b),
        opacity: 0.92,
      }),
      'additive',
    ),
  );
  const slimeHaloMat = track(
    configureAlphaSafeBlending(
      new THREE.SpriteMaterial({
        map: softGlowTex,
        color: new THREE.Color(PALETTE.slimeCore),
        opacity: 0.46,
      }),
      'additive',
    ),
  );

  // 暗影法师材质（实体深紫丝绒兜帽长袍 + 强冷蓝背光轮廓边光 + 轻暖受光，读出清晰低多边形立体角色剪影）
  const mageRobeMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x342848,
      emissive: new THREE.Color(0x19142c),
      emissiveIntensity: 0.72,
      roughness: 0.72,
      metalness: 0.14,
      side: THREE.DoubleSide,
    }),
  );
  injectBacklitColdRim(mageRobeMat, heroTorchUniforms, 2.35);
  const mageMantleMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x45355e,
      emissive: new THREE.Color(0x1f1834),
      emissiveIntensity: 0.65,
      roughness: 0.68,
      metalness: 0.18,
    }),
  );
  injectBacklitColdRim(mageMantleMat, heroTorchUniforms, 2.2);
  const mageEyeMat = track(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.479 * 1.9, 0.074 * 1.9, 1.0 * 1.9),
    }),
  );
  // 压低符文环亮度与透明度并降至脚下地面环，不再抢夺角色主体轮廓
  const mageRuneMat = track(
    configureAlphaSafeBlending(
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(0.479 * 0.92, 0.074 * 0.92, 1.0 * 0.92),
        opacity: 0.42,
        side: THREE.DoubleSide,
      }),
      'additive',
    ),
  );
  const groundAnchorMat = track(
    configureAlphaSafeBlending(
      new THREE.MeshBasicMaterial({
        map: darkDecalTex,
        opacity: 0.64,
      }),
      'normal',
    ),
  );
  const mageFaceGeo = track(new THREE.SphereGeometry(0.13, 10, 8));
  const mageFaceMat = track(new THREE.MeshBasicMaterial({ color: PALETTE.voidBlack }));
  const mageMantleGeo = track(new THREE.SphereGeometry(0.28, 12, 10));
  const mageHandGeo = track(new THREE.SphereGeometry(0.068, 8, 6));

  // 共享怪物子几何体
  const skelSkullGeo = track(new THREE.SphereGeometry(0.145, 12, 10));
  const skelJawGeo = track(new THREE.BoxGeometry(0.14, 0.07, 0.12));
  const skelEyeGeo = track(new THREE.SphereGeometry(0.028, 8, 6));
  const skelRibGeo = track(new THREE.TorusGeometry(0.14, 0.022, 6, 12, Math.PI * 1.25));
  const skelSpineGeo = track(new THREE.CylinderGeometry(0.032, 0.036, 0.44, 6));
  const skelLimbGeo = track(new THREE.CylinderGeometry(0.032, 0.03, 0.42, 6));
  const skelSwordGeo = track(new THREE.BoxGeometry(0.06, 0.02, 0.78));
  const slimeShellGeo = track(new THREE.SphereGeometry(0.46, 24, 18));
  const mageRobeGeo = track(new THREE.ConeGeometry(0.45, 1.22, 16, 1, false));
  const mageHoodGeo = track(new THREE.ConeGeometry(0.25, 0.42, 12));
  const mageRuneGeo = track(new THREE.TorusGeometry(0.56, 0.015, 6, 28));
  const decalPlaneGeo = track(new THREE.PlaneGeometry(1.15, 1.15));
  decalPlaneGeo.rotateX(-Math.PI / 2);

  function buildSkeletonRig() {
    const root = new THREE.Group();
    const visual = new THREE.Group();
    root.add(visual);

    const skull = new THREE.Mesh(skelSkullGeo, boneMat);
    skull.scale.set(1.0, 1.12, 1.05);
    skull.position.y = 1.22;
    skull.castShadow = true;
    visual.add(skull);

    const jaw = new THREE.Mesh(skelJawGeo, boneMat);
    jaw.position.set(0, 1.08, 0.05);
    visual.add(jaw);

    // 幽绿双眼 + 柔边加色光晕（黑暗光圈外一眼可读）
    for (const ex of [-0.055, 0.055]) {
      const eye = new THREE.Mesh(skelEyeGeo, skelEyeMat);
      eye.position.set(ex, 1.23, 0.13);
      visual.add(eye);
      const halo = new THREE.Sprite(skelEyeHaloMat);
      halo.position.set(ex, 1.23, 0.16);
      halo.scale.set(0.26, 0.26, 1);
      halo.renderOrder = 65;
      visual.add(halo);
    }

    const spine = new THREE.Mesh(skelSpineGeo, boneMat);
    spine.position.y = 0.82;
    visual.add(spine);

    for (let r = 0; r < 4; r++) {
      const rib = new THREE.Mesh(skelRibGeo, boneMat);
      const sc = 1.0 - r * 0.12;
      rib.scale.set(sc, sc, sc);
      rib.position.set(0, 0.96 - r * 0.095, 0.02);
      rib.rotation.set(Math.PI * 0.5, 0, -Math.PI * 0.125);
      visual.add(rib);
    }

    const legL = new THREE.Mesh(skelLimbGeo, boneMat);
    legL.position.set(-0.09, 0.28, 0);
    const legR = new THREE.Mesh(skelLimbGeo, boneMat);
    legR.position.set(0.09, 0.28, 0);
    visual.add(legL, legR);

    const swordPivot = new THREE.Group();
    swordPivot.position.set(-0.22, 0.94, 0.06);
    const arm = new THREE.Mesh(skelLimbGeo, boneMat);
    arm.scale.set(0.85, 0.72, 0.85);
    arm.rotation.x = Math.PI * 0.35;
    arm.position.set(0, -0.05, 0.12);
    swordPivot.add(arm);
    const swMat = track(windupBladeMat.clone());
    const sw = new THREE.Mesh(skelSwordGeo, swMat);
    sw.position.set(0, 0.0, 0.50);
    sw.castShadow = true;
    swordPivot.add(sw);
    visual.add(swordPivot);

    root.visible = false;
    scene.add(root);
    return { kind: 'skeleton', root, visual, jaw, legL, legR, swordPivot, swMat, boneParts: [skull, jaw, spine, legL, legR] };
  }

  function buildSlimeRig() {
    const root = new THREE.Group();
    const visual = new THREE.Group();
    root.add(visual);

    const shell = new THREE.Mesh(slimeShellGeo, slimeShellMat);
    shell.position.y = 0.30;
    shell.scale.set(1.12, 0.66, 1.12);
    shell.castShadow = true;
    shell.renderOrder = 46;
    visual.add(shell);

    // 柔边呼吸内核（取代硬边实心球，营造饱满透明果冻体积感）
    const core = new THREE.Sprite(slimeCoreMat);
    core.position.y = 0.34;
    core.scale.set(0.36, 0.36, 1);
    core.renderOrder = 48;
    visual.add(core);

    const halo = new THREE.Sprite(slimeHaloMat);
    halo.position.y = 0.36;
    halo.scale.set(0.88, 0.88, 1);
    halo.renderOrder = 50;
    visual.add(halo);

    root.visible = false;
    scene.add(root);
    return { kind: 'slime', root, visual, shell, core, halo };
  }

  function buildMageRig() {
    const root = new THREE.Group();
    const floatPivot = new THREE.Group();
    floatPivot.position.y = 0.38;
    root.add(floatPivot);

    const robe = new THREE.Mesh(mageRobeGeo, mageRobeMat);
    robe.position.y = 0.60;
    robe.castShadow = true;
    floatPivot.add(robe);

    // 宽肩披风斗篷强化法师实体上半身剪影
    const mantle = new THREE.Mesh(mageMantleGeo, mageMantleMat);
    mantle.scale.set(1.25, 0.72, 1.1);
    mantle.position.y = 1.04;
    mantle.castShadow = true;
    floatPivot.add(mantle);

    const hood = new THREE.Mesh(mageHoodGeo, mageMantleMat);
    hood.position.set(0, 1.38, -0.02);
    hood.rotation.x = -0.18;
    floatPivot.add(hood);

    const voidFace = new THREE.Mesh(mageFaceGeo, mageFaceMat);
    voidFace.position.set(0, 1.26, 0.05);
    floatPivot.add(voidFace);

    for (const ex of [-0.052, 0.052]) {
      const eye = new THREE.Mesh(skelEyeGeo, mageEyeMat);
      eye.position.set(ex, 1.26, 0.17);
      floatPivot.add(eye);
    }

    // 悬空双手微光法球高光点
    for (const hx of [-0.34, 0.34]) {
      const hand = new THREE.Mesh(mageHandGeo, mageEyeMat);
      hand.position.set(hx, 0.92, 0.24);
      floatPivot.add(hand);
    }

    // 仅在脚下贴地处保留一圈低透明度符文地面环，不遮挡角色实体长袍
    const rings = [];
    const floorRing = new THREE.Mesh(mageRuneGeo, mageRuneMat);
    floorRing.position.y = 0.08;
    floorRing.rotation.x = Math.PI * 0.5;
    floorRing.renderOrder = 30;
    root.add(floorRing);
    rings.push(floorRing);

    // 脚下纯暗斑贴花锚定悬浮高度，紫色仅留于双眼与手心法球
    const groundShadow = new THREE.Mesh(decalPlaneGeo, groundAnchorMat);
    groundShadow.position.y = 0.025;
    root.add(groundShadow);

    root.visible = false;
    scene.add(root);
    return { kind: 'mage', root, floatPivot, robe, rings };
  }

  const monsterPools = {
    skeleton: Array.from({ length: 24 }, () => buildSkeletonRig()),
    slime: Array.from({ length: 24 }, () => buildSlimeRig()),
    mage: Array.from({ length: 18 }, () => buildMageRig()),
  };

  // ==================== 3. 三段宽弧新月剑气（真线性 HDR 炽金芯 + 暖橙边 + Alpha 保护） ====================
  const slashRingGeo = track(new THREE.RingGeometry(0.56, 1.0, 48, 1, 0, Math.PI * 2));
  slashRingGeo.rotateX(-Math.PI / 2);
  const slashMat = track(
    configureAlphaSafeBlending(
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms: {
          uProgress: { value: 0 },
          uArcFrac: { value: 0.32 },
          uDirSign: { value: 1.0 },
          uAlpha: { value: 0 },
        },
        vertexShader: `
          varying vec3 vLocal;
          void main() {
            vLocal = position;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uProgress;
          uniform float uArcFrac;
          uniform float uDirSign;
          uniform float uAlpha;
          varying vec3 vLocal;
          void main() {
            if (uAlpha < 0.01) discard;
            float r = length(vLocal.xz);
            float radNorm = clamp((r - 0.56) / 0.44, 0.0, 1.0);
            // 以角色正前方 (+Z) 为 0 弧度基准，按挥砍方向展开宽弧新月
            float ang = atan(vLocal.x, vLocal.z) * uDirSign;
            float halfArc = uArcFrac * 3.14159;
            float arcU = (ang + halfArc) / max(0.05, 2.0 * halfArc);
            if (arcU < 0.0 || arcU > 1.0) discard;

            float headPos = clamp(uProgress * 1.12, 0.0, 1.12);
            float behindHead = headPos - arcU;
            if (behindHead < -0.02 || behindHead > 0.78) discard;
            // 清晰的方向性刃头 -> 拖尾衰减（刃头最亮、尾端压低至 24% 并收暗红边）
            float tailFrac = 1.0 - smoothstep(0.04, 0.78, behindHead);
            float headPeak = (1.0 - smoothstep(0.0, 0.12, abs(behindHead - 0.03))) * smoothstep(-0.02, 0.02, behindHead);
            float tipTaper = smoothstep(-0.02, 0.08, behindHead) * pow(tailFrac, 0.85);
            float innerEdge = mix(0.74, 0.16, tipTaper);
            float band = smoothstep(innerEdge, innerEdge + 0.22, radNorm) * (1.0 - smoothstep(0.76, 1.0, radNorm));

            // 真线性 HDR：收窄炽金芯 pow(band, 3.0) + 暖橙边 + 尾端暗红收口，分通道钳制严防发白
            vec3 tailCrimson = vec3(0.32, 0.028, 0.005);
            vec3 edgeCol = vec3(1.0, 0.258, 0.033) * 1.35;
            vec3 coreCol = vec3(1.0, 0.631, 0.162) * 1.80;
            vec3 col = mix(tailCrimson, edgeCol, smoothstep(0.0, 0.35, tailFrac));
            col = mix(col, coreCol, pow(clamp(band * tailFrac + headPeak * 0.55, 0.0, 1.0), 2.6));
            col *= (mix(0.24, 1.0, tailFrac) + headPeak * 0.95);
            float a = clamp(band * (tailFrac * 0.86 + headPeak * 0.55) * uAlpha, 0.0, 0.94);
            if (a < 0.01) discard;
            gl_FragColor = vec4(min(col, vec3(1.90, 1.32, 0.48)), a);
          }
        `,
      }),
      'additive',
    ),
  );
  const slashMesh = new THREE.Mesh(slashRingGeo, slashMat);
  slashMesh.renderOrder = 72;
  slashMesh.visible = false;
  scene.add(slashMesh);

  // ==================== 4. 火把爆燃炽金冲击波环（0→6.5m 扩散，克制带宽防奶白）+ 2s 焦痕贴花 ====================
  const burstRingGeo = track(new THREE.RingGeometry(0.80, 1.0, 56));
  burstRingGeo.rotateX(-Math.PI / 2);
  const burstRingMat = track(
    configureAlphaSafeBlending(
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms: {
          uLife: { value: 1.0 },
        },
        vertexShader: `
          varying vec3 vLocal;
          void main() {
            vLocal = position;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uLife;
          varying vec3 vLocal;
          void main() {
            if (uLife >= 0.99) discard;
            float r = length(vLocal.xz);
            float band = clamp((r - 0.80) / 0.20, 0.0, 1.0);
            float outerPeak = smoothstep(0.26, 0.84, band) * (1.0 - smoothstep(0.84, 1.0, band));
            float innerTrail = smoothstep(0.0, 0.38, band) * (1.0 - smoothstep(0.38, 0.84, band));
            float env = pow(max(0.0, 1.0 - uLife), 1.65);
            vec3 amber = vec3(1.0, 0.44, 0.08) * 1.95;
            vec3 orange = vec3(1.0, 0.258, 0.033) * 1.2;
            vec3 col = amber * outerPeak + orange * innerTrail * 0.35;
            float a = clamp((outerPeak * 0.88 + innerTrail * 0.28) * env, 0.0, 0.92);
            if (a < 0.008) discard;
            gl_FragColor = vec4(min(col, vec3(1.92, 1.30, 0.48)), a);
          }
        `,
      }),
      'additive',
    ),
  );
  const burstRingMesh = new THREE.Mesh(burstRingGeo, burstRingMat);
  burstRingMesh.position.y = 0.12;
  burstRingMesh.renderOrder = 68;
  burstRingMesh.visible = false;
  scene.add(burstRingMesh);

  const scorchMat = track(
    configureAlphaSafeBlending(
      new THREE.MeshBasicMaterial({
        map: darkDecalTex,
        opacity: 0.0,
      }),
      'normal',
    ),
  );
  const scorchMesh = new THREE.Mesh(track(new THREE.PlaneGeometry(5.6, 5.6)), scorchMat);
  scorchMesh.rotation.x = -Math.PI / 2;
  scorchMesh.position.y = 0.022;
  scorchMesh.visible = false;
  scene.add(scorchMesh);

  let burstOriginX = 0;
  let burstOriginZ = 0;

  // ==================== 5. 暗影法师紫球弹幕定长池（#e0a8ff 去白紫芯 + 0.6m 光晕 + 分离地面暗斑/紫晕） ====================
  const ORB_MAX = 18;
  const orbCoreGeo = track(new THREE.SphereGeometry(0.115, 12, 10));
  // 芯色锁定真线性 #e0a8ff×1.15（严禁 ACES 后泛纯白）
  const orbCoreMat = track(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.74 * 1.15, 0.39 * 1.15, 1.0 * 1.15),
    }),
  );
  const orbHaloMat = track(
    configureAlphaSafeBlending(
      new THREE.SpriteMaterial({
        map: softGlowTex,
        color: new THREE.Color(PALETTE.mageOrb),
        opacity: 0.72,
      }),
      'additive',
    ),
  );
  const orbGroundMat = track(
    configureAlphaSafeBlending(
      new THREE.MeshBasicMaterial({
        map: softGlowTex,
        color: new THREE.Color(PALETTE.mageOrb),
        opacity: 0.28,
      }),
      'additive',
    ),
  );
  const orbGroundGeo = track(new THREE.PlaneGeometry(0.78, 0.78));
  orbGroundGeo.rotateX(-Math.PI / 2);
  const orbShadowGeo = track(new THREE.PlaneGeometry(0.56, 0.56));
  orbShadowGeo.rotateX(-Math.PI / 2);

  const orbPool = [];
  for (let i = 0; i < ORB_MAX; i++) {
    const g = new THREE.Group();
    const core = new THREE.Mesh(orbCoreGeo, orbCoreMat);
    core.position.y = 1.12;
    g.add(core);
    const halo = new THREE.Sprite(orbHaloMat);
    halo.position.y = 1.12;
    halo.scale.set(0.62, 0.62, 1);
    halo.renderOrder = 66;
    g.add(halo);
    const gShadow = new THREE.Mesh(orbShadowGeo, groundAnchorMat);
    gShadow.position.set(0.18, 0.025, 0.18);
    gShadow.renderOrder = 22;
    g.add(gShadow);
    const ground = new THREE.Mesh(orbGroundGeo, orbGroundMat);
    ground.position.set(0.18, 0.04, 0.18);
    ground.renderOrder = 25;
    g.add(ground);
    g.visible = false;
    scene.add(g);
    orbPool.push(g);
  }

  // ==================== 6. 战利品掉落池（48 槽覆盖全清怪+碎桶峰值，旋转暖金硬币 + 发光血瓶） ====================
  const DROP_MAX = 48;
  const coinGeo = track(new THREE.CylinderGeometry(0.16, 0.16, 0.05, 12));
  coinGeo.rotateX(Math.PI / 2);
  const coinMat = track(
    new THREE.MeshStandardMaterial({
      color: PALETTE.chestGold,
      emissive: new THREE.Color(PALETTE.chestGold),
      emissiveIntensity: 0.85,
      roughness: 0.28,
      metalness: 0.88,
    }),
  );
  const potionGeo = track(new THREE.SphereGeometry(0.16, 10, 8));
  const potionMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xd92638,
      emissive: new THREE.Color(0xff384c),
      emissiveIntensity: 0.95,
      roughness: 0.22,
      metalness: 0.1,
    }),
  );
  const dropPool = [];
  for (let i = 0; i < DROP_MAX; i++) {
    const coin = new THREE.Mesh(coinGeo, coinMat);
    const pot = new THREE.Mesh(potionGeo, potionMat);
    coin.visible = false;
    pot.visible = false;
    scene.add(coin, pot);
    dropPool.push({ coin, pot });
  }

  // ==================== 7. 320 槽多色柔边粒子 InstancedMesh 池（火星/打击火花/史莱姆水花/翻滚石尘/紫球碎片） ====================
  const PARTICLE_MAX = 320;
  const pPosX = new Float32Array(PARTICLE_MAX);
  const pPosY = new Float32Array(PARTICLE_MAX);
  const pPosZ = new Float32Array(PARTICLE_MAX);
  const pVelX = new Float32Array(PARTICLE_MAX);
  const pVelY = new Float32Array(PARTICLE_MAX);
  const pVelZ = new Float32Array(PARTICLE_MAX);
  const pAge = new Float32Array(PARTICLE_MAX);
  const pLife = new Float32Array(PARTICLE_MAX);
  const pSize = new Float32Array(PARTICLE_MAX);
  const pGravity = new Float32Array(PARTICLE_MAX);
  const pColR = new Float32Array(PARTICLE_MAX);
  const pColG = new Float32Array(PARTICLE_MAX);
  const pColB = new Float32Array(PARTICLE_MAX);
  let pCursor = 0;

  const pGeo = track(new THREE.PlaneGeometry(1, 1));
  // 严格遵守 C06（片元无条件 varying vInstanceColor）+ C07（真线性 RGB 柔边高斯光晕 + Alpha 保护）
  const pMat = track(
    configureAlphaSafeBlending(
      new THREE.ShaderMaterial({
        uniforms: {},
        vertexShader: `
          varying vec2 vUv;
          varying vec3 vInstanceColor;
          void main() {
            vUv = uv;
            #ifdef USE_INSTANCING_COLOR
              vInstanceColor = instanceColor;
            #else
              vInstanceColor = vec3(1.0, 0.5, 0.1);
            #endif
            #ifdef USE_INSTANCING
              vec4 instCenter = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
              float sz = length(vec3(instanceMatrix[0][0], instanceMatrix[0][1], instanceMatrix[0][2]));
              vec4 mvCenter = modelViewMatrix * instCenter;
              mvCenter.xy += position.xy * sz;
              gl_Position = projectionMatrix * mvCenter;
            #else
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            #endif
          }
        `,
        fragmentShader: `
          varying vec2 vUv;
          varying vec3 vInstanceColor;
          void main() {
            float d = length(vUv * 2.0 - 1.0);
            if (d > 1.0) discard;
            float a = exp(-d * d * 5.2) * (1.0 - smoothstep(0.75, 1.0, d));
            if (a < 0.01) discard;
            gl_FragColor = vec4(min(vInstanceColor, vec3(2.2)), a);
          }
        `,
      }),
      'additive',
    ),
  );
  const particleInst = new THREE.InstancedMesh(pGeo, pMat, PARTICLE_MAX);
  particleInst.frustumCulled = false;
  particleInst.renderOrder = 75;
  particleInst.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(PARTICLE_MAX * 3), 3);
  scene.add(particleInst);
  disposables.push(particleInst);

  const rng = createMulberry32(1477);
  const _mat = new THREE.Matrix4();
  const _col = new THREE.Color();
  let emberAccum = 0;

  function spawnParticle(x, y, z, vx, vy, vz, life, size, gravity, r, g, b) {
    const i = pCursor;
    pCursor = (pCursor + 1) % PARTICLE_MAX;
    pPosX[i] = x;
    pPosY[i] = y;
    pPosZ[i] = z;
    pVelX[i] = vx;
    pVelY[i] = vy;
    pVelZ[i] = vz;
    pAge[i] = 0;
    pLife[i] = life;
    pSize[i] = size;
    pGravity[i] = gravity;
    pColR[i] = r;
    pColG[i] = g;
    pColB[i] = b;
  }

  function emitBurstParticles(x, y, z, count, speed, size, r, g, b, grav = 4.5) {
    for (let k = 0; k < count; k++) {
      const a = rng() * Math.PI * 2;
      const spd = speed * (0.4 + 0.8 * rng());
      spawnParticle(
        x + (rng() - 0.5) * 0.25,
        y + rng() * 0.25,
        z + (rng() - 0.5) * 0.25,
        Math.cos(a) * spd,
        1.2 + rng() * speed * 0.65,
        Math.sin(a) * spd,
        0.28 + rng() * 0.35,
        size * (0.7 + 0.6 * rng()),
        grav,
        r,
        g,
        b,
      );
    }
  }

  function resetTransientVfx() {
    pLife.fill(0);
    burstRingMesh.visible = false;
    scorchMesh.visible = false;
    slashMesh.visible = false;
    _mat.makeScale(0, 0, 0);
    for (let i = 0; i < PARTICLE_MAX; i++) particleInst.setMatrixAt(i, _mat);
    particleInst.instanceMatrix.needsUpdate = true;
  }

  function syncFromSim(simState, events, dt, timeSec) {
    const hero = simState.hero;
    const burst = clamp(simState.burstBoost || 0, 0, 1);

    // 1. 消费本帧脉冲事件触发打击火花、爆燃光环、水花与石尘
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.type === 'hit' || ev.type === 'crit') {
        if (ev.enemyKind === 'slime') {
          emitBurstParticles(ev.x, 0.5, ev.z, 12, 3.8, 0.26, 0.08, 1.45, 0.28, 6.0);
        } else if (ev.enemyKind === 'mage') {
          emitBurstParticles(ev.x, 0.9, ev.z, 12, 4.2, 0.24, 0.82, 0.16, 1.75, 2.5);
        } else {
          emitBurstParticles(ev.x, 0.8, ev.z, ev.type === 'crit' ? 16 : 10, 4.6, 0.22, 1.85, 1.05, 0.22, 5.5);
        }
      } else if (ev.type === 'dash') {
        emitBurstParticles(ev.x, 0.14, ev.z, 8, 2.4, 0.28, 0.28, 0.26, 0.32, 1.2);
      } else if (ev.type === 'burst') {
        burstOriginX = ev.x;
        burstOriginZ = ev.z;
        emitBurstParticles(ev.x, 0.6, ev.z, 28, 7.6, 0.34, 1.9, 0.95, 0.18, 2.0);
      } else if (ev.type === 'brazierLit') {
        emitBurstParticles(ev.x, 1.5, ev.z, 16, 3.2, 0.26, 1.9, 0.55, 0.08, -1.6);
      } else if (ev.type === 'propBreak') {
        emitBurstParticles(ev.x, 0.45, ev.z, 12, 3.6, 0.22, 0.72, 0.36, 0.12, 7.0);
      } else if (ev.type === 'orbBreak') {
        emitBurstParticles(ev.x, 0.85, ev.z, 14, 4.4, 0.26, 0.88, 0.18, 1.85, 1.5);
      } else if (ev.type === 'chestOpen') {
        emitBurstParticles(ev.x, 0.75, ev.z, 20, 4.0, 0.28, 1.75, 0.95, 0.14, -1.2);
      }
    }

    // 2. 更新披风勇者姿态（步频摆腿、翻滚前翻、三段挥剑动作与火把火星发射）
    heroGroup.position.set(hero.x, 0, hero.z);
    heroGroup.rotation.y = hero.facing;
    capeMat.uniforms.uTime.value = timeSec;
    capeMat.uniforms.uSpeed.value = hero.speed;
    heroFlameMat.uniforms.uTime.value = timeSec;
    heroFlameMat.uniforms.uBurst.value = burst;
    heroTorchHalo.scale.setScalar(0.82 + 0.55 * burst + 0.08 * Math.sin(timeSec * 14));

    if (hero.dashTimer > 0) {
      const p = 1.0 - clamp(hero.dashTimer / 0.24, 0, 1);
      heroBodyPivot.rotation.x = p * Math.PI * 2;
      heroBodyPivot.position.y = Math.sin(p * Math.PI) * 0.32;
    } else {
      heroBodyPivot.rotation.x = 0;
      const stride = hero.speed > 0.3 ? Math.sin(timeSec * 12.5) : 0;
      heroBodyPivot.position.y = Math.abs(stride) * 0.045;
      leftLeg.rotation.x = stride * 0.55;
      rightLeg.rotation.x = -stride * 0.55;
    }

    // 三段新月剑气渲染与右手挥剑同步
    if (hero.activeSlash) {
      const sl = hero.activeSlash;
      const p = clamp(1.0 - sl.timer / Math.max(0.01, sl.duration), 0, 1);
      slashMesh.visible = true;
      slashMesh.position.set(hero.x, 0.86, hero.z);
      slashMesh.rotation.set(sl.tiltRad, sl.facing, 0, 'YXZ');
      slashMesh.scale.setScalar(sl.range);
      slashMat.uniforms.uProgress.value = p;
      slashMat.uniforms.uArcFrac.value = sl.arcRad / (Math.PI * 2);
      slashMat.uniforms.uDirSign.value = sl.dirSign;
      slashMat.uniforms.uAlpha.value = p < 0.85 ? 1.0 : (1.0 - p) / 0.15;

      rightArmPivot.rotation.y = lerp(-0.9, 1.35, p) * sl.dirSign;
      rightArmPivot.rotation.x = -0.35;
    } else {
      slashMesh.visible = false;
      rightArmPivot.rotation.y = 0;
      rightArmPivot.rotation.x = 0;
    }

    // 火把持续上升柔和火星（受 dt 驱动，绝非实心白球）
    if (dt > 0) {
      emberAccum += dt * (22 + 28 * burst);
      const cosF = Math.cos(hero.facing);
      const sinF = Math.sin(hero.facing);
      const tx = hero.x + cosF * 0.36 + sinF * 0.26;
      const tz = hero.z - sinF * 0.36 + cosF * 0.26;
      while (emberAccum >= 1) {
        emberAccum -= 1;
        spawnParticle(
          tx + (rng() - 0.5) * 0.14,
          1.42 + rng() * 0.12,
          tz + (rng() - 0.5) * 0.14,
          (rng() - 0.5) * 0.45,
          0.75 + rng() * 0.7,
          (rng() - 0.5) * 0.45,
          0.85 + rng() * 0.75,
          0.11 + rng() * 0.08,
          -0.25,
          1.8,
          0.68,
          0.12,
        );
      }
    }

    // 3. 爆燃冲击环与地面焦痕（完全由 simState.hero.burstElapsed 确定性驱动，严防切场景残留）
    const bElapsed = hero.burstElapsed;
    if (bElapsed >= 0 && bElapsed < 0.48) {
      const t = clamp(bElapsed / 0.48, 0, 1);
      const easeOut = 1.0 - Math.pow(1.0 - t, 3);
      burstRingMesh.visible = t < 0.99;
      burstRingMesh.position.set(burstOriginX || hero.x, 0.14, burstOriginZ || hero.z);
      burstRingMesh.scale.setScalar(Math.max(0.35, easeOut * 6.5));
      burstRingMat.uniforms.uLife.value = t;
    } else {
      burstRingMesh.visible = false;
    }
    if (bElapsed >= 0 && bElapsed < 2.2) {
      scorchMesh.visible = true;
      scorchMesh.position.set(burstOriginX || hero.x, 0.025, burstOriginZ || hero.z);
      scorchMat.opacity = clamp((1.0 - bElapsed / 2.2) * 0.48, 0, 0.48);
    } else {
      scorchMesh.visible = false;
    }

    // 4. 同步三类怪物池位姿、蓄力预警与受击闪白
    const counts = { skeleton: 0, slime: 0, mage: 0 };
    for (let i = 0; i < simState.enemies.length; i++) {
      const e = simState.enemies[i];
      if (!e.alive) continue;
      const pool = monsterPools[e.kind];
      const slotIdx = counts[e.kind];
      if (!pool || slotIdx >= pool.length) continue;
      counts[e.kind] = slotIdx + 1;

      const rig = pool[slotIdx];
      rig.root.visible = true;
      rig.root.position.set(e.x, 0, e.z);
      rig.root.rotation.y = e.facing;

      const flash = e.hitFlashTimer > 0;
      const windup = e.state === 'windup';

      if (e.kind === 'skeleton') {
        const walk = e.speed > 0.2 ? Math.sin(timeSec * 10.0 + e.id) : 0;
        rig.legL.rotation.x = walk * 0.5;
        rig.legR.rotation.x = -walk * 0.5;
        rig.jaw.position.y = windup ? 1.04 : 1.08 + Math.sin(timeSec * 7.8 + e.id) * 0.012;
        rig.swordPivot.rotation.x = windup ? -1.25 : e.state === 'attack' ? 0.85 : -0.15;
        rig.swMat.emissiveIntensity = windup ? 1.85 : 0.0;
        const m = flash ? boneFlashMat : boneMat;
        for (let b = 0; b < rig.boneParts.length; b++) rig.boneParts[b].material = m;
      } else if (e.kind === 'slime') {
        const breath = 1.0 + 0.14 * Math.sin(timeSec * 5.2 + e.id * 1.3);
        const sy = windup ? 0.46 : e.state === 'leap' ? 1.12 : 0.66 * breath;
        const sxz = 1.0 / Math.sqrt(Math.max(0.35, sy));
        rig.shell.scale.set(sxz * 1.08, sy, sxz * 1.08);
        rig.shell.position.y = 0.44 * sy + (e.jumpY || 0);
        rig.core.position.y = rig.shell.position.y + 0.01;
        const coreSc = 0.34 * (0.86 + 0.24 * (0.5 + 0.5 * Math.sin(timeSec * 7.5 + e.id)));
        rig.core.scale.set(coreSc, coreSc, 1);
        rig.halo.position.y = rig.core.position.y;
      } else if (e.kind === 'mage') {
        rig.floatPivot.position.y = 0.36 + 0.09 * Math.sin(timeSec * 3.9 + e.id);
        for (let r = 0; r < rig.rings.length; r++) {
          rig.rings[r].rotation.z = timeSec * (r % 2 === 0 ? 1.6 : -1.9) + r;
        }
      }
    }
    for (const kind of ['skeleton', 'slime', 'mage']) {
      const pool = monsterPools[kind];
      for (let i = counts[kind]; i < pool.length; i++) {
        pool[i].root.visible = false;
      }
    }

    // 5. 同步暗影紫球池
    for (let i = 0; i < ORB_MAX; i++) {
      const proj = simState.projectiles[i];
      const g = orbPool[i];
      if (proj && proj.alive) {
        g.visible = true;
        g.position.set(proj.x, 0, proj.z);
        const s = 0.88 + 0.14 * Math.sin(timeSec * 14 + i);
        g.children[1].scale.set(0.62 * s, 0.62 * s, 1);
      } else {
        g.visible = false;
      }
    }

    // 6. 同步金币与血瓶掉落池
    for (let i = 0; i < DROP_MAX; i++) {
      const dr = simState.drops[i];
      const slot = dropPool[i];
      if (dr && !dr.collected) {
        const bob = 0.28 + 0.08 * Math.sin(timeSec * 4.5 + i);
        if (dr.kind === 'gold') {
          slot.coin.visible = true;
          slot.pot.visible = false;
          slot.coin.position.set(dr.x, bob, dr.z);
          slot.coin.rotation.y = timeSec * 3.4 + i;
        } else {
          slot.coin.visible = false;
          slot.pot.visible = true;
          slot.pot.position.set(dr.x, bob, dr.z);
        }
      } else {
        slot.coin.visible = false;
        slot.pot.visible = false;
      }
    }

    // 7. 步进并提交 320 槽多色粒子 InstancedMesh
    for (let i = 0; i < PARTICLE_MAX; i++) {
      const life = pLife[i];
      if (life <= 0) {
        _mat.makeScale(0, 0, 0);
        particleInst.setMatrixAt(i, _mat);
        continue;
      }
      if (dt > 0) {
        pAge[i] += dt;
        if (pAge[i] >= life) {
          pLife[i] = 0;
          _mat.makeScale(0, 0, 0);
          particleInst.setMatrixAt(i, _mat);
          continue;
        }
        pVelY[i] -= pGravity[i] * dt;
        pPosX[i] += pVelX[i] * dt;
        pPosY[i] = Math.max(0.04, pPosY[i] + pVelY[i] * dt);
        pPosZ[i] += pVelZ[i] * dt;
      }
      const u = clamp(pAge[i] / life, 0, 1);
      const sz = pSize[i] * (1.0 - 0.55 * u);
      const fade = 1.0 - u * u;
      _mat.identity();
      _mat.elements[0] = sz;
      _mat.elements[5] = sz;
      _mat.elements[10] = sz;
      _mat.elements[12] = pPosX[i];
      _mat.elements[13] = pPosY[i];
      _mat.elements[14] = pPosZ[i];
      particleInst.setMatrixAt(i, _mat);
      _col.setRGB(pColR[i] * fade, pColG[i] * fade, pColB[i] * fade);
      particleInst.setColorAt(i, _col);
    }
    particleInst.instanceMatrix.needsUpdate = true;
    particleInst.instanceColor.needsUpdate = true;
  }

  function dispose() {
    scene.remove(heroGroup, slashMesh, burstRingMesh, scorchMesh, particleInst);
    for (const kind of ['skeleton', 'slime', 'mage']) {
      for (const rig of monsterPools[kind]) scene.remove(rig.root);
    }
    for (const g of orbPool) scene.remove(g);
    for (const d of dropPool) scene.remove(d.coin, d.pot);
    for (let i = 0; i < disposables.length; i++) {
      const item = disposables[i];
      if (item && typeof item.dispose === 'function') item.dispose();
    }
  }

  return {
    heroGroup,
    warmupNodes: [
      heroGroup,
      monsterPools.skeleton[0].root,
      monsterPools.slime[0].root,
      monsterPools.mage[0].root,
      slashMesh,
      burstRingMesh,
      scorchMesh,
      orbPool[0],
      dropPool[0].coin,
      dropPool[0].pot,
      particleInst,
    ],
    syncFromSim,
    resetTransientVfx,
    dispose,
  };
}
