// L0 配置与主题层：定义 5 套果冻风味色板、物理滑块默认值、平台三主题映射与平滑插值器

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

export const FLAVORS = Object.freeze({
  lagoon: {
    id: 'lagoon',
    name: '蓝柑泻湖',
    swatch: '#29d3c9',
    isDark: false,
    jellyColor: '#bff5ee',
    attenuationColor: '#29d3c9',
    attenuationDistance: 2.45,
    transmission: 0.88,
    roughness: 0.06,
    rimColor: '#9ff3ff',
    rimStrength: 0.55,
    bgCenter: '#fbf9f4',
    bgEdge: '#edeae3',
    keyColor: '#fff4e2',
    keyIntensity: 2.8,
    keyPos: [6.0, 9.0, 5.0],
    hemiSky: '#e8fbff',
    hemiGround: '#f1e3c8',
    hemiIntensity: 0.72,
    rimLightColor: '#9ff3ff',
    rimLightIntensity: 1.5,
    waterShallow: '#6ae8df',
    waterDeep: '#1a9a9c',
    foamColor: '#ffffff',
    causticColor: '#fff6c2',
    biolumStrength: 0.0,
    shadowColor: '#2a8f8a',
    shadowOpacity: 0.28,
    exposure: 1.04,
  },
  raspberry: {
    id: 'raspberry',
    name: '树莓青柠',
    swatch: '#ff5e8a',
    isDark: false,
    jellyColor: '#ffd6e2',
    attenuationColor: '#ff5e8a',
    attenuationDistance: 2.05,
    transmission: 0.85,
    roughness: 0.08,
    rimColor: '#9be870',
    rimStrength: 0.62,
    bgCenter: '#fffaf4',
    bgEdge: '#f5eee6',
    keyColor: '#fff0e6',
    keyIntensity: 2.7,
    keyPos: [6.0, 9.0, 5.0],
    hemiSky: '#fff0f4',
    hemiGround: '#eef7df',
    hemiIntensity: 0.74,
    rimLightColor: '#9be870',
    rimLightIntensity: 1.7,
    waterShallow: '#7de3b5',
    waterDeep: '#35a889',
    foamColor: '#fff8fb',
    causticColor: '#f4ffd0',
    biolumStrength: 0.0,
    shadowColor: '#c23a64',
    shadowOpacity: 0.25,
    exposure: 1.04,
  },
  matcha: {
    id: 'matcha',
    name: '抹茶柚子',
    swatch: '#68b86b',
    isDark: false,
    jellyColor: '#dff2d0',
    attenuationColor: '#68b86b',
    attenuationDistance: 2.15,
    transmission: 0.82,
    roughness: 0.11,
    rimColor: '#ffd75e',
    rimStrength: 0.56,
    bgCenter: '#f6f3ea',
    bgEdge: '#ece8dd',
    keyColor: '#fff2d6',
    keyIntensity: 2.6,
    keyPos: [6.0, 9.0, 5.0],
    hemiSky: '#f3f7e6',
    hemiGround: '#efe2c2',
    hemiIntensity: 0.74,
    rimLightColor: '#ffd75e',
    rimLightIntensity: 1.5,
    waterShallow: '#92dba8',
    waterDeep: '#3f8f69',
    foamColor: '#fdfbef',
    causticColor: '#fff0a0',
    biolumStrength: 0.0,
    shadowColor: '#4c7d3c',
    shadowOpacity: 0.24,
    exposure: 1.03,
  },
  peach: {
    id: 'peach',
    name: '蜜桃晚霞',
    swatch: '#ff8c61',
    isDark: false,
    jellyColor: '#ffe1d0',
    attenuationColor: '#ff8c61',
    attenuationDistance: 2.1,
    transmission: 0.85,
    roughness: 0.08,
    rimColor: '#ffbe8a',
    rimStrength: 0.64,
    bgCenter: '#fff1ea',
    bgEdge: '#f3dfd6',
    keyColor: '#ffd4a6',
    keyIntensity: 3.05,
    keyPos: [8.0, 4.4, 3.2],
    hemiSky: '#ffe6ee',
    hemiGround: '#f7d3b8',
    hemiIntensity: 0.66,
    rimLightColor: '#b48cff',
    rimLightIntensity: 1.45,
    waterShallow: '#86d2c9',
    waterDeep: '#357c8a',
    foamColor: '#fff3ea',
    causticColor: '#ffd9a8',
    biolumStrength: 0.0,
    shadowColor: '#b0473a',
    shadowOpacity: 0.26,
    exposure: 1.06,
  },
  bioluminescence: {
    id: 'bioluminescence',
    name: '深夜蓝眼泪',
    swatch: '#46f7ff',
    isDark: true,
    jellyColor: '#5089c8',
    attenuationColor: '#0f2e59',
    attenuationDistance: 2.5,
    transmission: 0.88,
    roughness: 0.05,
    rimColor: '#35fff0',
    rimStrength: 0.88,
    bgCenter: '#16224a',
    bgEdge: '#0b1020',
    keyColor: '#a9c4ff',
    keyIntensity: 1.15,
    keyPos: [5.0, 8.2, 5.0],
    hemiSky: '#1e3266',
    hemiGround: '#0e162e',
    hemiIntensity: 0.48,
    rimLightColor: '#35fff0',
    rimLightIntensity: 2.2,
    waterShallow: '#135a8a',
    waterDeep: '#092344',
    foamColor: '#35fff0',
    causticColor: '#4ad7ff',
    biolumStrength: 1.0,
    shadowColor: '#09142e',
    shadowOpacity: 0.44,
    exposure: 1.18,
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
const DARK_BG_CENTER = new THREE.Color('#1a2135');
const DARK_BG_EDGE = new THREE.Color('#11141e');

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
    shadowColor: new THREE.Color(preset.shadowColor),
    shadowOpacity: preset.shadowOpacity,
    exposure: preset.exposure,
  };
}

// 创建风味与平台主题控制器：支持 5 套风味平滑过渡及三主题联动
export function createFlavorController() {
  const params = { ...DEFAULT_PARAMS };
  let platformTheme = 'light';
  let lastDayFlavorId = 'lagoon';

  const current = makeVisualState(FLAVORS.lagoon);
  const target = makeVisualState(FLAVORS.lagoon);

  function computeTargetVisuals() {
    const preset = FLAVORS[params.flavorId] || FLAVORS.lagoon;
    target.id = preset.id;
    target.isDark = preset.isDark || platformTheme === 'dark';
    target.swatch = preset.swatch;
    target.jellyColor.set(preset.jellyColor);
    target.attenuationColor.set(preset.attenuationColor);

    // 清澈度滑块实时调节果冻透射、粗糙度与衰减深度
    const c = params.clarity;
    target.attenuationDistance = preset.attenuationDistance * (0.65 + c * 0.95);
    target.transmission = THREE.MathUtils.clamp(preset.transmission - 0.14 + c * 0.18, 0.72, 0.94);
    target.roughness = THREE.MathUtils.clamp(preset.roughness + (1 - c) * 0.11, 0.04, 0.22);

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
    target.shadowColor.set(preset.shadowColor);
    target.shadowOpacity = preset.shadowOpacity;
    target.exposure = preset.exposure;

    if (!preset.isDark && platformTheme === 'warm_beige') {
      target.bgEdge.lerp(WARM_BEIGE_MIX, 0.52);
    } else if (!preset.isDark && platformTheme === 'dark') {
      target.bgCenter.copy(DARK_BG_CENTER);
      target.bgEdge.copy(DARK_BG_EDGE);
      target.exposure += 0.08;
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
    const k = dt >= 5 ? 1 : 1 - Math.exp(-6.5 * dt);
    current.id = target.id;
    current.isDark = target.isDark;
    current.swatch = target.swatch;
    current.jellyColor.lerp(target.jellyColor, k);
    current.attenuationColor.lerp(target.attenuationColor, k);
    current.attenuationDistance += (target.attenuationDistance - current.attenuationDistance) * k;
    current.transmission += (target.transmission - current.transmission) * k;
    current.roughness += (target.roughness - current.roughness) * k;
    current.rimColor.lerp(target.rimColor, k);
    current.rimStrength += (target.rimStrength - current.rimStrength) * k;
    current.bgCenter.lerp(target.bgCenter, k);
    current.bgEdge.lerp(target.bgEdge, k);
    current.keyColor.lerp(target.keyColor, k);
    current.keyIntensity += (target.keyIntensity - current.keyIntensity) * k;
    current.keyPos.lerp(target.keyPos, k);
    current.hemiSky.lerp(target.hemiSky, k);
    current.hemiGround.lerp(target.hemiGround, k);
    current.hemiIntensity += (target.hemiIntensity - current.hemiIntensity) * k;
    current.rimLightColor.lerp(target.rimLightColor, k);
    current.rimLightIntensity += (target.rimLightIntensity - current.rimLightIntensity) * k;
    current.waterShallow.lerp(target.waterShallow, k);
    current.waterDeep.lerp(target.waterDeep, k);
    current.foamColor.lerp(target.foamColor, k);
    current.causticColor.lerp(target.causticColor, k);
    current.biolumStrength += (target.biolumStrength - current.biolumStrength) * k;
    current.shadowColor.lerp(target.shadowColor, k);
    current.shadowOpacity += (target.shadowOpacity - current.shadowOpacity) * k;
    current.exposure += (target.exposure - current.exposure) * k;
  }

  computeTargetVisuals();
  update(10);

  return {
    params,
    current,
    getPlatformTheme: () => platformTheme,
    setFlavor,
    applyPlatformTheme,
    setParam,
    update,
  };
}
