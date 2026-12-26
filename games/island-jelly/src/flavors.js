// L0 配置与主题层：定义 5 套果冻风味色板、物理滑块默认值、平台三主题映射与 400ms 平滑插值器

import * as THREE from 'three';

export const DEFAULT_PARAMS = Object.freeze({
  flavorId: 'lagoon',
  firmness: 0.5,
  damping: 0.38,
  tideLevel: 2.12,
  clarity: 0.72,
});

export const PARAM_BOUNDS = Object.freeze({
  firmness: [0, 1],
  damping: [0, 1],
  tideLevel: [1.84, 2.32],
  clarity: [0, 1],
});

// 5 套风味预设均采用高衰减距离与净透浅衰减色，防止透射乘算吞噬内部三层地质色彩
export const FLAVORS = Object.freeze({
  lagoon: {
    id: 'lagoon',
    name: '蓝柑泻湖',
    swatch: '#29d3c9',
    swatchRing: '#1aa39b',
    isDark: false,
    jellyColor: '#7cece6',
    attenuationColor: '#24d4dd',
    attenuationDistance: 5.2,
    transmission: 0.78,
    roughness: 0.045,
    rimColor: '#a8f8ff',
    rimStrength: 0.52,
    bgCenter: '#fbf9f4',
    bgEdge: '#edeae3',
    keyColor: '#fff5e6',
    keyIntensity: 2.15,
    keyPos: [6.0, 9.0, 5.0],
    hemiSky: '#e8fbff',
    hemiGround: '#f0e2c8',
    hemiIntensity: 0.72,
    rimLightColor: '#a6f4ff',
    rimLightIntensity: 1.15,
    waterShallow: '#8af0e6',
    waterDeep: '#1ca0a8',
    foamColor: '#ffffff',
    causticColor: '#fff6c8',
    biolumStrength: 0.0,
    strataEmissive: 0.36,
    shadowColor: '#3ea19a',
    shadowOpacity: 0.24,
    contactOpacity: 0.38,
    exposure: 0.94,
    envIntensity: 0.56,
  },
  raspberry: {
    id: 'raspberry',
    name: '树莓青柠',
    swatch: '#ff5e8a',
    swatchRing: '#d13b67',
    isDark: false,
    jellyColor: '#ff96b8',
    attenuationColor: '#ff4a82',
    attenuationDistance: 4.8,
    transmission: 0.76,
    roughness: 0.048,
    rimColor: '#a8ec7d',
    rimStrength: 0.58,
    bgCenter: '#fffaf4',
    bgEdge: '#f5eee6',
    keyColor: '#fff1e8',
    keyIntensity: 2.1,
    keyPos: [6.0, 9.0, 5.0],
    hemiSky: '#fff1f5',
    hemiGround: '#eef7df',
    hemiIntensity: 0.74,
    rimLightColor: '#9be870',
    rimLightIntensity: 1.25,
    waterShallow: '#96e8c2',
    waterDeep: '#3aa688',
    foamColor: '#fff9fb',
    causticColor: '#f6ffd6',
    biolumStrength: 0.0,
    strataEmissive: 0.36,
    shadowColor: '#cf5279',
    shadowOpacity: 0.24,
    contactOpacity: 0.36,
    exposure: 0.94,
    envIntensity: 0.54,
  },
  matcha: {
    id: 'matcha',
    name: '抹茶柚子',
    swatch: '#68b86b',
    swatchRing: '#498e4c',
    isDark: false,
    jellyColor: '#a4df84',
    attenuationColor: '#5cb848',
    attenuationDistance: 4.9,
    transmission: 0.77,
    roughness: 0.085,
    rimColor: '#ffe078',
    rimStrength: 0.44,
    bgCenter: '#f6f3ea',
    bgEdge: '#ece8dd',
    keyColor: '#fff3da',
    keyIntensity: 2.0,
    keyPos: [6.0, 9.0, 5.0],
    hemiSky: '#f3f7e6',
    hemiGround: '#efe2c2',
    hemiIntensity: 0.7,
    rimLightColor: '#ffd75e',
    rimLightIntensity: 0.95,
    waterShallow: '#a4e4b2',
    waterDeep: '#409164',
    foamColor: '#fdfbef',
    causticColor: '#fff2aa',
    biolumStrength: 0.0,
    strataEmissive: 0.36,
    shadowColor: '#548c46',
    shadowOpacity: 0.24,
    contactOpacity: 0.36,
    exposure: 0.92,
    envIntensity: 0.4,
  },
  peach: {
    id: 'peach',
    name: '蜜桃晚霞',
    swatch: '#ff8c61',
    swatchRing: '#cf623b',
    isDark: false,
    jellyColor: '#ffb18e',
    attenuationColor: '#ff7242',
    attenuationDistance: 4.9,
    transmission: 0.77,
    roughness: 0.048,
    rimColor: '#ffc594',
    rimStrength: 0.58,
    bgCenter: '#fff1ea',
    bgEdge: '#f3dfd6',
    keyColor: '#ffd6ac',
    keyIntensity: 2.15,
    keyPos: [6.4, 8.2, 4.4],
    hemiSky: '#ffe8f0',
    hemiGround: '#f7d5bc',
    hemiIntensity: 0.72,
    rimLightColor: '#ffd0a6',
    rimLightIntensity: 1.1,
    waterShallow: '#9ce0d8',
    waterDeep: '#3d8290',
    foamColor: '#fff5ee',
    causticColor: '#ffdfb4',
    biolumStrength: 0.0,
    strataEmissive: 0.36,
    shadowColor: '#c25e49',
    shadowOpacity: 0.24,
    contactOpacity: 0.36,
    exposure: 0.94,
    envIntensity: 0.54,
  },
  bioluminescence: {
    id: 'bioluminescence',
    name: '深夜蓝眼泪',
    swatch: '#46f7ff',
    swatchRing: '#19b9c7',
    isDark: true,
    jellyColor: '#1f54ad',
    attenuationColor: '#2566cc',
    attenuationDistance: 7.5,
    transmission: 0.78,
    roughness: 0.055,
    rimColor: '#48f7ff',
    rimStrength: 0.72,
    bgCenter: '#162348',
    bgEdge: '#0b1020',
    keyColor: '#8fa8ff',
    keyIntensity: 0.3,
    keyPos: [5.0, 8.2, 5.0],
    hemiSky: '#2c447a',
    hemiGround: '#14203d',
    hemiIntensity: 0.56,
    rimLightColor: '#35fff0',
    rimLightIntensity: 1.05,
    waterShallow: '#1b6ca1',
    waterDeep: '#10315c',
    foamColor: '#56faff',
    causticColor: '#5ce3ff',
    biolumStrength: 1.0,
    strataEmissive: 0.42,
    shadowColor: '#00e5ff',
    shadowOpacity: 0.2,
    contactOpacity: 0.2,
    exposure: 0.96,
    envIntensity: 0.12,
  },
});

export const FLAVOR_LIST = Object.freeze([
  FLAVORS.lagoon,
  FLAVORS.raspberry,
  FLAVORS.matcha,
  FLAVORS.peach,
  FLAVORS.bioluminescence,
]);

const WARM_BEIGE_MIX = new THREE.Color('#f2eccd');
const DARK_BG_CENTER = new THREE.Color('#1a2238');
const DARK_BG_EDGE = new THREE.Color('#101420');

function clampNum(v, min, max, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function makeVisualState(preset) {
  return {
    id: preset.id,
    isDark: preset.isDark,
    swatch: preset.swatch,
    swatchRing: preset.swatchRing,
    jellyColor: new THREE.Color(preset.jellyColor),
    attenuationColor: new THREE.Color(preset.attenuationColor),
    attenuationDistance: preset.attenuationDistance,
    transmission: preset.transmission,
    roughness: preset.roughness,
    rimColor: new THREE.Color(preset.rimColor),
    rimStrength: preset.rimStrength,
    bgCenter: new THREE.Color(preset.bgCenter),
    bgEdge: new THREE.Color(preset.bgEdge),
    keyColor: new THREE.Color(preset.keyColor),
    keyIntensity: preset.keyIntensity,
    keyPos: new THREE.Vector3(...preset.keyPos),
    hemiSky: new THREE.Color(preset.hemiSky),
    hemiGround: new THREE.Color(preset.hemiGround),
    hemiIntensity: preset.hemiIntensity,
    rimLightColor: new THREE.Color(preset.rimLightColor),
    rimLightIntensity: preset.rimLightIntensity,
    waterShallow: new THREE.Color(preset.waterShallow),
    waterDeep: new THREE.Color(preset.waterDeep),
    foamColor: new THREE.Color(preset.foamColor),
    causticColor: new THREE.Color(preset.causticColor),
    biolumStrength: preset.biolumStrength,
    strataEmissive: preset.strataEmissive,
    shadowColor: new THREE.Color(preset.shadowColor),
    shadowOpacity: preset.shadowOpacity,
    contactOpacity: preset.contactOpacity,
    exposure: preset.exposure,
    envIntensity: preset.envIntensity,
  };
}

function copyVisualState(dst, src) {
  dst.id = src.id;
  dst.isDark = src.isDark;
  dst.swatch = src.swatch;
  dst.swatchRing = src.swatchRing;
  dst.jellyColor.copy(src.jellyColor);
  dst.attenuationColor.copy(src.attenuationColor);
  dst.attenuationDistance = src.attenuationDistance;
  dst.transmission = src.transmission;
  dst.roughness = src.roughness;
  dst.rimColor.copy(src.rimColor);
  dst.rimStrength = src.rimStrength;
  dst.bgCenter.copy(src.bgCenter);
  dst.bgEdge.copy(src.bgEdge);
  dst.keyColor.copy(src.keyColor);
  dst.keyIntensity = src.keyIntensity;
  dst.keyPos.copy(src.keyPos);
  dst.hemiSky.copy(src.hemiSky);
  dst.hemiGround.copy(src.hemiGround);
  dst.hemiIntensity = src.hemiIntensity;
  dst.rimLightColor.copy(src.rimLightColor);
  dst.rimLightIntensity = src.rimLightIntensity;
  dst.waterShallow.copy(src.waterShallow);
  dst.waterDeep.copy(src.waterDeep);
  dst.foamColor.copy(src.foamColor);
  dst.causticColor.copy(src.causticColor);
  dst.biolumStrength = src.biolumStrength;
  dst.strataEmissive = src.strataEmissive;
  dst.shadowColor.copy(src.shadowColor);
  dst.shadowOpacity = src.shadowOpacity;
  dst.contactOpacity = src.contactOpacity;
  dst.exposure = src.exposure;
  dst.envIntensity = src.envIntensity;
}

// 创建风味与平台主题控制器：支持 5 套风味 400ms 平滑过渡，静止态返回 false 避免重复刷 DOM 与材质
export function createFlavorController() {
  const params = { ...DEFAULT_PARAMS };
  let platformTheme = 'light';
  let lastDayFlavorId = 'lagoon';

  const current = makeVisualState(FLAVORS.lagoon);
  const from = makeVisualState(FLAVORS.lagoon);
  const target = makeVisualState(FLAVORS.lagoon);
  let transElapsed = 0.4;
  let dirty = true;
  const TRANS_DURATION = 0.4;

  function computeTargetVisuals() {
    copyVisualState(from, current);
    transElapsed = 0;
    dirty = true;

    const preset = FLAVORS[params.flavorId] || FLAVORS.lagoon;
    target.id = preset.id;
    target.isDark = preset.isDark || platformTheme === 'dark';
    target.swatch = preset.swatch;
    target.swatchRing = preset.swatchRing;
    target.jellyColor.set(preset.jellyColor);
    target.attenuationColor.set(preset.attenuationColor);

    // 清澈度滑块在保持糖果色饱和与剖面可读区间内调节透射、粗糙度与衰减距离
    const c = params.clarity;
    target.attenuationDistance = preset.attenuationDistance * (0.72 + c * 0.56);
    target.transmission = THREE.MathUtils.clamp(preset.transmission - 0.1 + c * 0.14, 0.58, 0.8);
    target.roughness = THREE.MathUtils.clamp(preset.roughness + (1 - c) * 0.08, 0.045, 0.16);

    target.rimColor.set(preset.rimColor);
    target.rimStrength = preset.rimStrength;
    target.bgCenter.set(preset.bgCenter);
    target.bgEdge.set(preset.bgEdge);
    target.keyColor.set(preset.keyColor);
    target.keyIntensity = preset.keyIntensity;
    target.keyPos.set(...preset.keyPos);
    target.hemiSky.set(preset.hemiSky);
    target.hemiGround.set(preset.hemiGround);
    target.hemiIntensity = preset.hemiIntensity;
    target.rimLightColor.set(preset.rimLightColor);
    target.rimLightIntensity = preset.rimLightIntensity;
    target.waterShallow.set(preset.waterShallow);
    target.waterDeep.set(preset.waterDeep);
    target.foamColor.set(preset.foamColor);
    target.causticColor.set(preset.causticColor);
    target.biolumStrength = preset.biolumStrength;
    target.strataEmissive = preset.strataEmissive;
    target.shadowColor.set(preset.shadowColor);
    target.shadowOpacity = preset.shadowOpacity;
    target.contactOpacity = preset.contactOpacity;
    target.exposure = preset.exposure;
    target.envIntensity = preset.envIntensity;

    if (!preset.isDark && platformTheme === 'warm_beige') {
      target.bgEdge.lerp(WARM_BEIGE_MIX, 0.52);
    } else if (!preset.isDark && platformTheme === 'dark') {
      target.bgCenter.copy(DARK_BG_CENTER);
      target.bgEdge.copy(DARK_BG_EDGE);
      target.exposure += 0.06;
    }
  }

  function setFlavor(id, snap = false) {
    if (!FLAVORS[id]) return false;
    params.flavorId = id;
    if (!FLAVORS[id].isDark) {
      lastDayFlavorId = id;
    }
    computeTargetVisuals();
    if (snap) {
      update(10);
    }
    return true;
  }

  function applyPlatformTheme(theme, autoSwitchFlavor = true) {
    platformTheme = theme === 'dark' || theme === 'warm_beige' ? theme : 'light';
    if (autoSwitchFlavor) {
      if (platformTheme === 'dark') {
        params.flavorId = 'bioluminescence';
      } else if (platformTheme === 'warm_beige' && params.flavorId === 'bioluminescence') {
        params.flavorId = 'matcha';
      } else if (platformTheme === 'light' && params.flavorId === 'bioluminescence') {
        params.flavorId = lastDayFlavorId || 'lagoon';
      }
    }
    computeTargetVisuals();
  }

  function setParam(key, value) {
    if (!PARAM_BOUNDS[key]) return;
    const [min, max] = PARAM_BOUNDS[key];
    params[key] = clampNum(value, min, max, DEFAULT_PARAMS[key]);
    if (key === 'clarity') {
      computeTargetVisuals();
    }
  }

  function update(dt) {
    if (!dirty) return false;
    if (dt >= 5) {
      transElapsed = TRANS_DURATION;
    } else {
      transElapsed = Math.min(TRANS_DURATION, transElapsed + Math.max(dt, 0.016));
    }
    const rawT = transElapsed / TRANS_DURATION;
    const k = rawT * rawT * (3 - 2 * rawT);

    current.id = target.id;
    current.isDark = target.isDark;
    current.swatch = target.swatch;
    current.swatchRing = target.swatchRing;
    current.jellyColor.copy(from.jellyColor).lerp(target.jellyColor, k);
    current.attenuationColor.copy(from.attenuationColor).lerp(target.attenuationColor, k);
    current.attenuationDistance = THREE.MathUtils.lerp(from.attenuationDistance, target.attenuationDistance, k);
    current.transmission = THREE.MathUtils.lerp(from.transmission, target.transmission, k);
    current.roughness = THREE.MathUtils.lerp(from.roughness, target.roughness, k);
    current.rimColor.copy(from.rimColor).lerp(target.rimColor, k);
    current.rimStrength = THREE.MathUtils.lerp(from.rimStrength, target.rimStrength, k);
    current.bgCenter.copy(from.bgCenter).lerp(target.bgCenter, k);
    current.bgEdge.copy(from.bgEdge).lerp(target.bgEdge, k);
    current.keyColor.copy(from.keyColor).lerp(target.keyColor, k);
    current.keyIntensity = THREE.MathUtils.lerp(from.keyIntensity, target.keyIntensity, k);
    current.keyPos.copy(from.keyPos).lerp(target.keyPos, k);
    current.hemiSky.copy(from.hemiSky).lerp(target.hemiSky, k);
    current.hemiGround.copy(from.hemiGround).lerp(target.hemiGround, k);
    current.hemiIntensity = THREE.MathUtils.lerp(from.hemiIntensity, target.hemiIntensity, k);
    current.rimLightColor.copy(from.rimLightColor).lerp(target.rimLightColor, k);
    current.rimLightIntensity = THREE.MathUtils.lerp(from.rimLightIntensity, target.rimLightIntensity, k);
    current.waterShallow.copy(from.waterShallow).lerp(target.waterShallow, k);
    current.waterDeep.copy(from.waterDeep).lerp(target.waterDeep, k);
    current.foamColor.copy(from.foamColor).lerp(target.foamColor, k);
    current.causticColor.copy(from.causticColor).lerp(target.causticColor, k);
    current.biolumStrength = THREE.MathUtils.lerp(from.biolumStrength, target.biolumStrength, k);
    current.strataEmissive = THREE.MathUtils.lerp(from.strataEmissive, target.strataEmissive, k);
    current.shadowColor.copy(from.shadowColor).lerp(target.shadowColor, k);
    current.shadowOpacity = THREE.MathUtils.lerp(from.shadowOpacity, target.shadowOpacity, k);
    current.contactOpacity = THREE.MathUtils.lerp(from.contactOpacity, target.contactOpacity, k);
    current.exposure = THREE.MathUtils.lerp(from.exposure, target.exposure, k);
    current.envIntensity = THREE.MathUtils.lerp(from.envIntensity, target.envIntensity, k);

    if (transElapsed >= TRANS_DURATION) {
      dirty = false;
    }
    return true;
  }

  computeTargetVisuals();
  update(10);

  return {
    params,
    current,
    setFlavor,
    applyPlatformTheme,
    setParam,
    update,
  };
}
