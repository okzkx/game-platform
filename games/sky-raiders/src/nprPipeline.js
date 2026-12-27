/**
 * L0 三段赛璐璐 NPR 管线与几何构建核心
 * 职责边界：自研三阶硬切赛璐璐着色器（精确 NdotL 0.15/0.55 硬切、冷偏暗部、黄昏 #FF9A3C 暖橙轮廓光、
 * 世界 Y 水平砂岩岩层与统一地平空气透视雾）、分层深炭褐/深红褐背面墨线、追尾可见「黄铜桨盘金弧」着色器、
 * 三段赛璐璐近距淡出烟雾着色器、mirrorGeometryX 显式绕序翻转、位置焊缝 aOutlineNormal 与静态合批。
 */
import * as THREE from 'three';
import { createRng } from './skyMath.js';

/** 统一主色板常量（宫崎骏《红猪》天青晴空 × 温润黄铜柴油朋克） */
export const SKY_PALETTE = {
  // 晴空（清澈天青，橙色留给黄昏以彻底区分双氛围）
  skyDayTop: '#2478cc',
  skyDayMid: '#4aa8e8',
  skyDayHor: '#bfe6f6',
  // 黄昏红霞（天顶紫靛 → 绯红 → 暖橙地平，层次丰富）
  skyDuskTop: '#321c4a',
  skyDuskMid: '#a63848',
  skyDuskHor: '#ea703a',
  // 海面
  oceanDayDeep: '#0e4c9a',
  oceanDayMid: '#1d6fb8',
  oceanDayShallow: '#38a8c4',
  oceanDuskDeep: '#1d2d52',
  oceanDuskMid: '#304368',
  // 砂岩与鲜亮双色绿顶
  sandstoneBright: '#c9683a',
  sandstoneMid: '#b5532e',
  sandstoneDark: '#8e3b22',
  islandGrassTop: '#82ad3c',
  islandGrassEdge: '#3e6b2a',
  cloudWarm: '#fff8ee',
  cloudShadow: '#a9b8cc',
  // 战机与 Boss（暖卡其帆布 + 枪灰装甲 + 黄铜箍，零脏灰）
  kestrelRed: '#d9382e',
  anvilOlive: '#56743a',
  swallowSilver: '#8fb4d2',
  cockpitGlass: '#6fa8b0',
  brassBright: '#d9a441',
  brassDark: '#8c6020',
  enemyScoutYellow: '#e0b030',
  enemyBomberBlue: '#4e6a8e',
  enemyBaronWine: '#9e202c',
  bossCanvas: '#a8926a',
  bossArmor: '#586670',
  bossHighlight: '#b4c0c4',
  bossCharred: '#2a2220',
  // 分层深炭褐与同色系岩石墨线（零纯黑等宽）
  inkCharcoal: '#2a1c14',
  inkSub: '#5a3a24',
  inkTerrain: '#4a1e10',
};

/** 创建全局共享的赛璐璐光照、黄昏轮廓光与空气透视雾 Uniform 集合 */
export function createCelSharedUniforms() {
  return {
    uTime: { value: 0 },
    uDuskMix: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.52, 0.78, 0.35).normalize() },
    uSunColor: { value: new THREE.Color('#fff5e0') },
    uShadowTintDay: { value: new THREE.Color('#7a96c4') },
    uShadowTintDusk: { value: new THREE.Color('#6a4578') },
    uRimColor: { value: new THREE.Color('#ff9a3c') },
    uRimStrength: { value: 0.0 },
    uFogColor: { value: new THREE.Color('#bfe6f6') },
    uFogNear: { value: 210.0 },
    uFogFar: { value: 780.0 },
    uFlashPos0: { value: new THREE.Vector3(0, -500, 0) },
    uFlashInt0: { value: 0.0 },
    uFlashPos1: { value: new THREE.Vector3(0, -500, 0) },
    uFlashInt1: { value: 0.0 },
  };
}

/**
 * 创建三段硬切赛璐璐 ShaderMaterial（精确 NdotL 0.15/0.55 硬切、冷调暗部不脏灰、
 * 黄昏 #FF9A3C 暖橙轮廓光、可选世界 Y 水平砂岩带与统一地平空气透视雾）
 */
export function createCelToonMaterial(colorHex, sharedUniforms, opts = {}) {
  const hasMap = Boolean(opts.map);
  const useVCol = Boolean(opts.vertexColors);
  const rockStrata = Boolean(opts.rockStrata);
  const isCloud = Boolean(opts.isCloud);
  const allowRim = opts.allowRim ?? !isCloud;
  const specHardCut = opts.specHardCut ?? 0.0;

  return new THREE.ShaderMaterial({
    uniforms: {
      uBaseColor: { value: new THREE.Color(colorHex) },
      uMap: { value: opts.map || null },
      uEmissive: { value: new THREE.Color(opts.emissive || '#000000') },
      uEmissiveInt: { value: opts.emissiveIntensity || 0.0 },
      uRimGain: { value: allowRim ? (opts.rimGain ?? 1.0) : 0.0 },
      uDayRimGain: { value: opts.dayRimGain ?? 0.0 },
      uShadowLift: { value: opts.shadowLift ?? 0.0 },
      uSpecThresh: { value: specHardCut },
      uSunDir: sharedUniforms.uSunDir,
      uSunColor: sharedUniforms.uSunColor,
      uDuskMix: sharedUniforms.uDuskMix,
      uShadowTintDay: sharedUniforms.uShadowTintDay,
      uShadowTintDusk: sharedUniforms.uShadowTintDusk,
      uRimColor: sharedUniforms.uRimColor,
      uRimStrength: sharedUniforms.uRimStrength,
      uFogColor: sharedUniforms.uFogColor,
      uFogNear: sharedUniforms.uFogNear,
      uFogFar: sharedUniforms.uFogFar,
      uFlashPos0: sharedUniforms.uFlashPos0,
      uFlashInt0: sharedUniforms.uFlashInt0,
      uFlashPos1: sharedUniforms.uFlashPos1,
      uFlashInt1: sharedUniforms.uFlashInt1,
    },
    defines: {
      ...(hasMap ? { USE_TEX: '' } : {}),
      ...(useVCol ? { USE_VCOL: '' } : {}),
      ...(rockStrata ? { USE_ROCK_STRATA: '' } : {}),
      ...(isCloud ? { USE_CLOUD_SHADE: '' } : {}),
    },
    side: opts.side ?? THREE.FrontSide,
    toneMapped: false,
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec2 vUv;
      #ifdef USE_VCOL
        attribute vec3 color;
        varying vec3 vColor;
      #endif
      varying vec3 vInstColor;
      void main() {
        vUv = uv;
        #ifdef USE_VCOL
          vColor = color;
        #endif
        #ifdef USE_INSTANCING_COLOR
          vInstColor = instanceColor;
        #else
          vInstColor = vec3(1.0);
        #endif
        #ifdef USE_INSTANCING
          vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
          vWorldNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        #else
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
        #endif
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uBaseColor;
      uniform sampler2D uMap;
      uniform vec3 uEmissive;
      uniform float uEmissiveInt;
      uniform float uRimGain;
      uniform float uDayRimGain;
      uniform float uShadowLift;
      uniform float uSpecThresh;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uDuskMix;
      uniform vec3 uShadowTintDay;
      uniform vec3 uShadowTintDusk;
      uniform vec3 uRimColor;
      uniform float uRimStrength;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;
      uniform vec3 uFlashPos0;
      uniform float uFlashInt0;
      uniform vec3 uFlashPos1;
      uniform float uFlashInt1;

      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec2 vUv;
      #ifdef USE_VCOL
        varying vec3 vColor;
      #endif
      varying vec3 vInstColor;

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 L = normalize(uSunDir);
        vec3 V = normalize(cameraPosition - vWorldPos);

        vec3 albedo = uBaseColor * vInstColor;
        #ifdef USE_VCOL
          albedo *= vColor;
        #endif
        #ifdef USE_TEX
          albedo *= texture2D(uMap, vUv).rgb;
        #endif

        // 砂岩海蚀拱门与崖体专用世界 Y 向水平岩层三色带（彻底消除同心年轮/木纹感）
        float grassLift = 0.0;
        #ifdef USE_ROCK_STRATA
          float isRock = step(albedo.g, albedo.r * 0.92);
          grassLift = (1.0 - isRock) * 0.24;
          float nWarp = sin(vWorldPos.x * 0.14 + vWorldPos.z * 0.11) * 0.55
                      + cos(vWorldPos.x * 0.08 - vWorldPos.z * 0.16) * 0.35;
          float bandVal = mod(floor(vWorldPos.y * 0.42 + nWarp), 3.0);
          vec3 strataCol = bandVal < 0.5
            ? vec3(0.788, 0.408, 0.227)   // #C9683A 亮砂岩
            : (bandVal < 1.5
              ? vec3(0.710, 0.325, 0.180) // #B5532E 中砂岩
              : vec3(0.557, 0.231, 0.133)); // #8E3B22 暗砂岩
          // 细微水平岩缝刻线
          float seam = smoothstep(0.92, 0.98, abs(sin((vWorldPos.y * 0.42 + nWarp) * 3.14159)));
          strataCol *= (1.0 - seam * 0.14);
          albedo = mix(albedo, strataCol, isRock);
          // 黄昏下草皮向暖橄榄方向偏移，融入夕阳色温
          albedo = mix(albedo, albedo * vec3(1.04, 0.86, 0.58), uDuskMix * (1.0 - isRock));
        #endif

        float ndl = dot(N, L);
        // 严格三段硬切色阶：阈值 0.15 / 0.55，smoothstep 宽度 0.02
        float midStep = smoothstep(0.13, 0.17, ndl);
        float hiStep = smoothstep(0.53, 0.57, ndl);

        vec3 col;
        #ifdef USE_CLOUD_SHADE
          // 蓬松手绘积云：暖白亮面 #FFF8EE → 柔和中调 → 冷蓝灰暗面 #A9B8CC（黄昏染桃金）
          vec3 cloudLit = mix(vec3(1.0, 0.973, 0.933), vec3(1.0, 0.78, 0.58), uDuskMix);
          vec3 cloudMid = mix(vec3(0.86, 0.91, 0.96), vec3(0.84, 0.56, 0.52), uDuskMix);
          vec3 cloudDark = mix(vec3(0.663, 0.722, 0.800), vec3(0.52, 0.36, 0.48), uDuskMix);
          col = mix(cloudDark, cloudMid, midStep);
          col = mix(col, cloudLit, hiStep);
        #else
          // 暗部向冷蓝紫微偏且保饱和，可按材质抬亮天空反光补光（防止飞艇卡其/黄铜/草皮掉黑）
          float lift = clamp(uShadowLift + grassLift, 0.0, 0.45);
          vec3 shadowTint = mix(uShadowTintDay, uShadowTintDusk, uDuskMix);
          vec3 darkFactor = mix(vec3(0.52, 0.54, 0.64), shadowTint * 0.82, 0.42);
          darkFactor = mix(darkFactor, vec3(0.82, 0.78, 0.72), lift);
          vec3 darkBand = albedo * darkFactor;
          vec3 midBand = albedo * mix(vec3(0.86, 0.85, 0.86), vec3(0.92, 0.79, 0.74), uDuskMix * 0.42);
          vec3 hiBand = albedo * mix(vec3(1.05, 1.03, 0.98), vec3(1.08, 0.89, 0.74), uDuskMix * 0.52);
          col = mix(darkBand, midBand, midStep);
          col = mix(col, hiBand, hiStep);

          // 可选硬切金属/玻璃高光条
          if (uSpecThresh > 0.05) {
            vec3 H = normalize(L + V);
            float sp = smoothstep(uSpecThresh - 0.015, uSpecThresh + 0.015, max(dot(N, H), 0.0));
            col += uSunColor * sp * 0.36;
          }

          // 晴空玩家机硬切暖白轮廓分离边（#FFF1D0 1.5–2px 像素感）+ 黄昏 #FF9A3C 暖橙逆光轮廓光
          float fres = pow(1.0 - max(dot(N, V), 0.0), 2.3);
          if (uDayRimGain > 0.01) {
            float hardRim = smoothstep(0.42, 0.48, fres);
            col += vec3(1.0, 0.945, 0.816) * hardRim * uDayRimGain * 1.45 * (1.0 - uDuskMix * 0.65);
          }
          if (uRimGain > 0.01 && uRimStrength > 0.01) {
            float sunSide = smoothstep(-0.35, 0.35, dot(N, L)) * 0.65 + 0.35;
            col += uRimColor * fres * sunSide * uRimStrength * uRimGain;
          }

          // 常驻爆炸闪光即时照亮附近机身与舰体
          if (uFlashInt0 > 0.01) {
            float d0 = length(uFlashPos0 - vWorldPos);
            col += vec3(1.0, 0.68, 0.28) * (uFlashInt0 / (1.0 + d0 * d0 * 0.018));
          }
          if (uFlashInt1 > 0.01) {
            float d1 = length(uFlashPos1 - vWorldPos);
            col += vec3(1.0, 0.68, 0.28) * (uFlashInt1 / (1.0 + d1 * d1 * 0.018));
          }
        #endif

        col += uEmissive * uEmissiveInt;

        // 统一地平线空气透视雾（所有岩石、云朵与海面共享同一雾色，无断层）
        float camDist = length(cameraPosition - vWorldPos);
        float fogT = smoothstep(uFogNear, uFogFar, camDist);
        col = mix(col, uFogColor, fogT * 0.78);

        gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
      }
    `,
  });
}

/** 分层深炭褐/深红褐背面膨胀墨线规格（外扩系数按视距平滑封顶，杜绝纯黑与黑坨） */
const OUTLINE_TIERS = {
  fighter: { thickness: 0.029, screenCap: 0.0044, fadeStart: 195, fadeEnd: 295, color: SKY_PALETTE.inkCharcoal },
  fighterSub: { thickness: 0.015, screenCap: 0.0024, fadeStart: 155, fadeEnd: 235, color: SKY_PALETTE.inkSub },
  fighterBrass: { thickness: 0.034, screenCap: 0.0048, fadeStart: 185, fadeEnd: 275, color: SKY_PALETTE.brassBright },
  airship: { thickness: 0.095, screenCap: 0.0032, fadeStart: 320, fadeEnd: 540, color: SKY_PALETTE.inkCharcoal },
  airshipPart: { thickness: 0.04, screenCap: 0.0032, fadeStart: 270, fadeEnd: 460, color: SKY_PALETTE.inkSub },
  terrain: { thickness: 0.072, screenCap: 0.0024, fadeStart: 190, fadeEnd: 340, color: SKY_PALETTE.inkTerrain },
};

/** 创建按尺度分层的深炭褐/同色系背面膨胀描边材质（支持 InstancedMesh 与普通 Mesh） */
export function createInkOutlineMaterial(tier = 'fighter', opts = {}) {
  const cfg = OUTLINE_TIERS[tier] || OUTLINE_TIERS.fighter;
  const col = new THREE.Color(opts.color || cfg.color);
  return new THREE.ShaderMaterial({
    uniforms: {
      uInkColor: { value: col },
      uThickness: { value: opts.thickness ?? cfg.thickness },
      uScreenCap: { value: opts.screenCap ?? cfg.screenCap },
      uFadeStart: { value: cfg.fadeStart },
      uFadeEnd: { value: cfg.fadeEnd },
    },
    side: THREE.BackSide,
    depthWrite: true,
    toneMapped: false,
    vertexShader: /* glsl */ `
      attribute vec3 aOutlineNormal;
      uniform float uThickness;
      uniform float uScreenCap;
      uniform float uFadeStart;
      uniform float uFadeEnd;
      varying float vFade;
      void main() {
        vec3 nBase = length(aOutlineNormal) > 0.001 ? aOutlineNormal : normal;
        #ifdef USE_INSTANCING
          vec4 mvCenter = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          vec3 worldN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * nBase);
          vec4 worldP = modelMatrix * instanceMatrix * vec4(position, 1.0);
        #else
          vec4 mvCenter = modelViewMatrix * vec4(position, 1.0);
          vec3 worldN = normalize(mat3(modelMatrix) * nBase);
          vec4 worldP = modelMatrix * vec4(position, 1.0);
        #endif
        float viewDist = max(0.5, -mvCenter.z);
        float distFade = 1.0 - smoothstep(uFadeStart, uFadeEnd, viewDist);
        vFade = distFade;
        float push = min(uThickness, uScreenCap * viewDist) * distFade;
        worldP.xyz += worldN * push;
        vec4 clipPos = projectionMatrix * viewMatrix * worldP;
        clipPos.z += 0.00038 * clipPos.w;
        gl_Position = clipPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uInkColor;
      varying float vFade;
      void main() {
        if (vFade < 0.03) discard;
        gl_FragColor = vec4(uInkColor, 1.0);
      }
    `,
  });
}

/**
 * 核心记忆点「黄铜桨盘金弧」专用着色器（无描边，带掠射角增强补偿 + 25% 朝向相机微倾，追尾视角清晰醒目）
 */
export function createBrassPropDiscMaterial(sharedUniforms) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: sharedUniforms.uTime,
      uDuskMix: sharedUniforms.uDuskMix,
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        // 桨盘在局部朝向相机微倾 25%，确保追尾正后方视角也能清晰看见椭圆黄铜金环与闪光弧
        vec3 centerW = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        vec3 toCam = normalize(cameraPosition - centerW);
        vec3 fwdW = normalize(mat3(modelMatrix) * vec3(0.0, 0.0, 1.0));
        vec3 tiltN = normalize(mix(fwdW, toCam * (dot(fwdW, toCam) >= 0.0 ? 1.0 : -1.0), 0.28));
        vec3 upRef = abs(tiltN.y) < 0.92 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
        vec3 rightT = normalize(cross(upRef, tiltN));
        vec3 upT = cross(tiltN, rightT);
        vec3 scaleV = vec3(
          length(modelMatrix[0].xyz),
          length(modelMatrix[1].xyz),
          length(modelMatrix[2].xyz)
        );
        vec3 wp = centerW + rightT * (position.x * scaleV.x) + upT * (position.y * scaleV.y);
        vWorldPos = wp;
        vWorldNormal = tiltN;
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uDuskMix;
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;
        float ang = atan(p.y, p.x);

        vec3 V = normalize(cameraPosition - vWorldPos);
        float edge = 1.0 - abs(dot(normalize(vWorldNormal), V));
        float grazeBoost = 1.0 + edge * 1.45;

        // 1. 柔和半透明金盘内填（r: 0.12 -> 0.80）
        float fillMask = smoothstep(0.08, 0.18, r) * (1.0 - smoothstep(0.78, 0.84, r));
        float bladeSweep = 0.5 + 0.5 * sin(ang * 3.0 + uTime * 22.0);
        float fillAlpha = fillMask * (0.09 + bladeSweep * 0.11);

        // 2. 硬切连续外圈黄铜金环（r: 0.80 -> 0.96，不断裂零缺口）
        float ringMask = smoothstep(0.79, 0.82, r) * (1.0 - smoothstep(0.94, 0.97, r));
        float ringAlpha = ringMask * 0.80 * grazeBoost;

        // 3. 两段窄锐炽白闪光线叠加在金环外沿（22° 细芒，避免宽淡弧被误读为加载缺口）
        float a1 = mod(ang - uTime * 9.5 + 6.28318, 6.28318);
        float a2 = mod(ang - uTime * 9.5 + 3.14159 + 6.28318, 6.28318);
        float arc1 = smoothstep(0.0, 0.05, a1) * (1.0 - smoothstep(0.32, 0.42, a1));
        float arc2 = smoothstep(0.0, 0.05, a2) * (1.0 - smoothstep(0.24, 0.34, a2));
        float arcMask = (arc1 + arc2 * 0.78) * smoothstep(0.84, 0.88, r) * (1.0 - smoothstep(0.95, 1.0, r));

        vec3 fillCol = vec3(0.965, 0.824, 0.541); // #F6D28A
        vec3 ringCol = mix(vec3(0.910, 0.690, 0.290), vec3(1.0, 0.702, 0.278), uDuskMix); // #E8B04A / #FFB347
        vec3 arcCol = vec3(1.0, 0.985, 0.90);

        float totalA = clamp(max(fillAlpha, max(ringAlpha, arcMask * 0.98)), 0.0, 0.98);
        vec3 col = mix(fillCol, ringCol, clamp(ringAlpha / max(0.001, totalA), 0.0, 1.0));
        col = mix(col, arcCol, clamp(arcMask, 0.0, 1.0));
        gl_FragColor = vec4(col, totalA);
      }
    `,
  });
}

/**
 * 创建三段硬切动漫爆炸火球材质（单帧同现 #FFF4C8 白热内核 / #FFB13B 金橙中环 / #D9532A 暗红外缘 + 1.5px #4A1C14 深褐轮廓）
 * 借 instanceColor.r 传入归一化生命周期 u（0→1），随时间由外缘吞噬内核再转炭灰烟核
 */
export function createCelFireballMaterial(sharedUniforms) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: sharedUniforms.uTime,
    },
    toneMapped: false,
    vertexShader: /* glsl */ `
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      varying float vLife;
      void main() {
        vLocalPos = position;
        #ifdef USE_INSTANCING_COLOR
          vLife = instanceColor.r;
        #else
          vLife = 0.25;
        #endif
        #ifdef USE_INSTANCING
          vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          vNormalV = normalize(normalMatrix * mat3(instanceMatrix) * normal);
        #else
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vNormalV = normalize(normalMatrix * normal);
        #endif
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      varying float vLife;
      void main() {
        float ndv = clamp(dot(normalize(vNormalV), normalize(vViewDir)), 0.0, 1.0);
        // 有机起伏噪波打破机械圆环，呈现《风之杖》手绘卷曲火球切面
        float warp = sin(vLocalPos.x * 4.6 + uTime * 7.5) * cos(vLocalPos.y * 4.2 - uTime * 6.2) * 0.14
                   + sin(vLocalPos.z * 5.2 + vLocalPos.x * 3.1) * 0.08;
        float coreVal = ndv + warp - vLife * 0.56;

        vec3 colCore = vec3(1.0, 0.957, 0.784);    // #FFF4C8 白热内核
        vec3 colMid = vec3(1.0, 0.694, 0.231);     // #FFB13B 炽金中环
        vec3 colOuter = vec3(0.851, 0.325, 0.165); // #D9532A 暗红外缘
        vec3 colChar = vec3(0.27, 0.20, 0.17);     // 尾声炭灰烟核
        vec3 colInk = vec3(0.290, 0.110, 0.078);   // #4A1C14 深红褐隔离边

        vec3 col = colChar;
        col = mix(col, colOuter, smoothstep(-0.08, -0.04, coreVal));
        col = mix(col, colMid, smoothstep(0.24, 0.28, coreVal));
        col = mix(col, colCore, smoothstep(0.56, 0.60, coreVal));

        // 1.5px 暗红褐外缘轮廓隔开周围黑烟团，保持高饱和不发糊
        float inkMask = 1.0 - smoothstep(0.22, 0.27, ndv);
        col = mix(col, colInk, inkMask * 0.92);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * 创建三段硬切赛璐璐烟雾材质（支持近相机平滑淡出，绝不遮挡玩家战机或形成不透明白棉球）
 */
export function createCelSmokeMaterial(smokeTex, sharedUniforms) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: smokeTex },
      uSunDir: sharedUniforms.uSunDir,
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vColor;
      varying float vViewDist;
      void main() {
        vUv = uv;
        #ifdef USE_INSTANCING_COLOR
          vColor = instanceColor;
        #else
          vColor = vec3(0.95, 0.90, 0.81);
        #endif
        #ifdef USE_INSTANCING
          vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        #else
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
        #endif
        vViewDist = max(0.1, -mv.z);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      varying vec2 vUv;
      varying vec3 vColor;
      varying float vViewDist;
      void main() {
        vec4 tex = texture2D(uMap, vUv);
        if (tex.a < 0.04) discard;
        // 按烟团上亮下暗硬切三段卡通受光（彻底告别黑团与白粉球）
        float shadeGrad = clamp(vUv.y * 0.72 + tex.r * 0.35, 0.0, 1.0);
        float bandMid = smoothstep(0.36, 0.42, shadeGrad);
        float bandHi = smoothstep(0.68, 0.74, shadeGrad);
        vec3 darkC = vColor * vec3(0.62, 0.57, 0.54);
        vec3 midC = vColor * vec3(0.86, 0.83, 0.80);
        vec3 hiC = min(vec3(1.0), vColor * vec3(1.06, 1.04, 0.98));
        vec3 col = mix(darkC, midC, bandMid);
        col = mix(col, hiC, bandHi);
        // 近相机距离淡出，杜绝导弹尾烟糊住镜头与玩家机
        float nearFade = smoothstep(4.5, 13.5, vViewDist);
        gl_FragColor = vec4(col, tex.a * 0.82 * nearFade);
      }
    `,
  });
}

/** 为非索引多面体按量化顶点位置焊缝平滑法线并保留原始 UV */
export function weldSmoothNormalsPreserveUv(geometry, quantScale = 1500) {
  const pos = geometry.attributes.position;
  const count = pos.count;
  const acc = new Map();

  const index = geometry.index;
  const triCount = index ? index.count : count;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const fn = new THREE.Vector3();

  const keyOf = (i) =>
    `${Math.round(pos.getX(i) * quantScale)},${Math.round(pos.getY(i) * quantScale)},${Math.round(pos.getZ(i) * quantScale)}`;

  for (let t = 0; t < triCount; t += 3) {
    const i0 = index ? index.getX(t) : t;
    const i1 = index ? index.getX(t + 1) : t + 1;
    const i2 = index ? index.getX(t + 2) : t + 2;
    a.fromBufferAttribute(pos, i0);
    b.fromBufferAttribute(pos, i1);
    c.fromBufferAttribute(pos, i2);
    ab.subVectors(b, a);
    ac.subVectors(c, a);
    fn.crossVectors(ab, ac);
    for (const vi of [i0, i1, i2]) {
      const k = keyOf(vi);
      let slot = acc.get(k);
      if (!slot) {
        slot = [0, 0, 0];
        acc.set(k, slot);
      }
      slot[0] += fn.x;
      slot[1] += fn.y;
      slot[2] += fn.z;
    }
  }

  const normals = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const slot = acc.get(keyOf(i));
    if (slot) {
      const len = Math.hypot(slot[0], slot[1], slot[2]) || 1;
      normals[i * 3] = slot[0] / len;
      normals[i * 3 + 1] = slot[1] / len;
      normals[i * 3 + 2] = slot[2] / len;
    } else {
      normals[i * 3 + 1] = 1;
    }
  }
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  return geometry;
}

/** 为硬边机械几何体烘焙位置焊缝平滑属性 aOutlineNormal */
export function attachOutlineNormals(geometry, quantScale = 1200) {
  const pos = geometry.attributes.position;
  if (!geometry.attributes.normal) geometry.computeVertexNormals();
  const norm = geometry.attributes.normal;
  const count = pos.count;
  const acc = new Map();

  const keyOf = (i) =>
    `${Math.round(pos.getX(i) * quantScale)},${Math.round(pos.getY(i) * quantScale)},${Math.round(pos.getZ(i) * quantScale)}`;

  for (let i = 0; i < count; i++) {
    const k = keyOf(i);
    let slot = acc.get(k);
    if (!slot) {
      slot = [0, 0, 0];
      acc.set(k, slot);
    }
    slot[0] += norm.getX(i);
    slot[1] += norm.getY(i);
    slot[2] += norm.getZ(i);
  }

  const out = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const s = acc.get(keyOf(i));
    const len = Math.hypot(s[0], s[1], s[2]) || 1;
    out[i * 3] = s[0] / len;
    out[i * 3 + 1] = s[1] / len;
    out[i * 3 + 2] = s[2] / len;
  }
  geometry.setAttribute('aOutlineNormal', new THREE.BufferAttribute(out, 3));
  return geometry;
}

/** 显式沿 X 轴镜像几何体并翻转三角形绕序，杜绝负行列式缩放导致的背面墨线穿帮 */
export function mirrorGeometryX(srcGeo) {
  const geo = srcGeo.index ? srcGeo.toNonIndexed() : srcGeo.clone();
  const pos = geo.attributes.position;
  const count = pos.count;

  for (let i = 0; i < count; i++) {
    pos.setX(i, -pos.getX(i));
  }
  pos.needsUpdate = true;

  const attrNames = Object.keys(geo.attributes);
  for (let t = 0; t < count; t += 3) {
    for (let a = 0; a < attrNames.length; a++) {
      const attr = geo.attributes[attrNames[a]];
      const itemSize = attr.itemSize;
      const i1 = t + 1;
      const i2 = t + 2;
      for (let k = 0; k < itemSize; k++) {
        const idx1 = i1 * itemSize + k;
        const idx2 = i2 * itemSize + k;
        const tmp = attr.array[idx1];
        attr.array[idx1] = attr.array[idx2];
        attr.array[idx2] = tmp;
      }
      attr.needsUpdate = true;
    }
  }

  geo.computeVertexNormals();
  attachOutlineNormals(geo);
  return geo;
}

/** 静态多部件预变换、烤入顶点色与 aOutlineNormal 合批为单一 BufferGeometry */
export function mergeStaticParts(parts) {
  const prepared = [];
  let totalVerts = 0;

  for (let p = 0; p < parts.length; p++) {
    const part = parts[p];
    const g = part.geo.index ? part.geo.toNonIndexed() : part.geo.clone();
    if (part.matrix) {
      if (part.matrix.determinant() < 0) {
        throw new Error('mergeStaticParts 禁止负行列式变换，请先使用 mirrorGeometryX 翻转绕序');
      }
      g.applyMatrix4(part.matrix);
    }
    if (!g.attributes.normal) g.computeVertexNormals();
    attachOutlineNormals(g);
    if (!g.attributes.uv) {
      const uv = new Float32Array(g.attributes.position.count * 2);
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    }
    const c = new THREE.Color(part.color);
    const count = g.attributes.position.count;
    prepared.push({ g, c, count });
    totalVerts += count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const outlineNormals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 3);

  let offset = 0;
  for (let p = 0; p < prepared.length; p++) {
    const { g, c, count } = prepared[p];
    positions.set(g.attributes.position.array, offset * 3);
    normals.set(g.attributes.normal.array, offset * 3);
    outlineNormals.set(g.attributes.aOutlineNormal.array, offset * 3);
    uvs.set(g.attributes.uv.array, offset * 2);
    for (let i = 0; i < count; i++) {
      const ci = (offset + i) * 3;
      colors[ci] = c.r;
      colors[ci + 1] = c.g;
      colors[ci + 2] = c.b;
    }
    offset += count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('aOutlineNormal', new THREE.BufferAttribute(outlineNormals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  merged.computeBoundingSphere();
  return merged;
}

/** 离屏生成带手绘面板缝与铆钉阵列的战机/飞艇金属叠纹（2px 深暖棕接缝 + 铆钉点） */
export function createRivetedPanelTexture(size = 256, rivetRows = 6) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = 'rgba(107, 74, 54, 0.05)';
  ctx.fillRect(0, 0, size * 0.5, size * 0.5);
  ctx.fillRect(size * 0.5, size * 0.5, size * 0.5, size * 0.5);

  // 手绘面板缝（2px 深暖棕 α0.36）
  ctx.strokeStyle = 'rgba(72, 48, 34, 0.36)';
  ctx.lineWidth = 2;
  const step = size / rivetRows;
  for (let i = 1; i < rivetRows; i++) {
    const pos = Math.round(i * step);
    ctx.beginPath();
    ctx.moveTo(0, pos);
    ctx.lineTo(size, pos);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(size * 0.5, 0);
  ctx.lineTo(size * 0.5, size);
  ctx.stroke();

  for (let r = 0; r < rivetRows; r++) {
    const y1 = r * step + 6;
    const y2 = (r + 1) * step - 6;
    for (let x = 10; x < size; x += 22) {
      ctx.fillStyle = 'rgba(66, 44, 30, 0.38)';
      ctx.beginPath();
      ctx.arc(x, y1, 2.0, 0, Math.PI * 2);
      ctx.arc(x, y2, 2.0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 248, 232, 0.45)';
      ctx.beginPath();
      ctx.arc(x - 0.7, y1 - 0.7, 0.9, 0, Math.PI * 2);
      ctx.arc(x - 0.7, y2 - 0.7, 0.9, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 离屏生成蓬松云朵状轮廓的卡通烟雾 Alpha+内部高光贴图 */
export function createCelSmokeTexture(size = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size * 0.5;
  const cy = size * 0.5;
  const r = size * 0.45;

  ctx.clearRect(0, 0, size, size);
  const puffs = [
    [0, 0, 0.62],
    [-0.27, -0.14, 0.46],
    [0.25, -0.16, 0.45],
    [-0.22, 0.22, 0.44],
    [0.24, 0.21, 0.42],
  ];
  for (const [ox, oy, sr] of puffs) {
    const px = cx + ox * r;
    const py = cy + oy * r;
    const rad = sr * r;
    const g = ctx.createRadialGradient(px - rad * 0.2, py - rad * 0.25, rad * 0.08, px, py, rad);
    g.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
    g.addColorStop(0.72, 'rgba(220, 220, 220, 0.94)');
    g.addColorStop(0.9, 'rgba(150, 150, 150, 0.55)');
    g.addColorStop(1.0, 'rgba(120, 120, 120, 0.0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, py, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 离屏生成漫画 8 芒星爆闪贴图 */
export function createStarFlashTexture(size = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size * 0.5;
  const cy = size * 0.5;
  const r = size * 0.48;

  ctx.clearRect(0, 0, size, size);
  const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
  glow.addColorStop(0.0, 'rgba(255, 253, 224, 1.0)');
  glow.addColorStop(0.35, 'rgba(255, 220, 112, 0.85)');
  glow.addColorStop(0.72, 'rgba(255, 140, 36, 0.25)');
  glow.addColorStop(1.0, 'rgba(255, 110, 20, 0.0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = 'rgba(255, 252, 222, 0.96)';
  ctx.beginPath();
  const spikes = 8;
  for (let i = 0; i < spikes * 2; i++) {
    const a = (i / (spikes * 2)) * Math.PI * 2;
    const rr = i % 2 === 0 ? r * 0.96 : r * 0.28;
    const x = cx + Math.cos(a) * rr;
    const y = cy + Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 离屏生成灯塔红白螺旋条纹贴图 */
export function createLighthouseStripeTexture(size = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const bands = 6;
  const bh = size / bands;
  for (let i = 0; i < bands; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#d9382e' : '#f8f2e4';
    ctx.fillRect(0, i * bh, size, bh + 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 离屏生成硬边赛璐璐机库投影贴图（#7A5530 清晰边缘，告别模糊棕斑） */
export function createHardCelShadowTexture(size = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = 'rgba(122, 85, 48, 0.55)';
  // 十字机翼投影剪影
  ctx.beginPath();
  ctx.ellipse(size * 0.5, size * 0.45, size * 0.42, size * 0.14, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(size * 0.5, size * 0.52, size * 0.12, size * 0.36, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(size * 0.5, size * 0.8, size * 0.18, size * 0.07, 0, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
