// L0 状态与色板契约层：管理 5 滑块、自动潮汐、8 物种掩码、浑浊度与 5 关键帧日夜/三主题线性插值

import * as THREE from 'three';
import { clamp, lerp, smoothstep } from './mathNoise.js';

export const TIDE_MIN_Y = 0.94;
export const TIDE_MAX_Y = 1.34;
export const DEFAULT_TIDE_SLIDER = 55;

/** 八类潮间带博物物种统一元数据表（供生态、拾取小卡与 HUD 胶囊共用单一信源） */
export const SPECIES_META = [
  {
    id: 'crab',
    index: 1,
    label: '小蟹',
    color: '#e39a7e',
    cnName: '潮汐小蟹',
    enName: 'Littoral Shore Crab',
    habitat: '礁石与湿沙潮线',
    note: '习惯沿湿润沙线横行巡游，水波涌来时会轻巧缩起螯足并向高处躲避。',
  },
  {
    id: 'starfish',
    index: 2,
    label: '海星',
    color: '#d98c8a',
    cnName: '潮池海星',
    enName: 'Tidepool Sea Star',
    habitat: '岩间潮池与浅水沙床',
    note: '五条圆润腕足贴合浅水沙砾与潮池底部缓行，退潮时留在蓄水潮池中静静呼吸。',
  },
  {
    id: 'anemone',
    index: 3,
    label: '海葵',
    color: '#b49ac4',
    cnName: '紫丁香海葵',
    enName: 'Lilac Beadlet Anemone',
    habitat: '潮池岩壁与水下礁石',
    note: '细软触手随水流轻盈舒展，低潮离水时会收敛花冠以锁住体内水分。',
  },
  {
    id: 'snail',
    index: 4,
    label: '蜗牛',
    color: '#c9a983',
    cnName: '滨海卷螺',
    enName: 'Periwinkle Coastal Snail',
    habitat: '湿润砂岸与潮池岩缘',
    note: '背负两圈半暖沙色螺旋壳，沿着退潮后尚未风干的岩缘缓慢爬行。',
  },
  {
    id: 'mussel',
    index: 5,
    label: '贻贝',
    color: '#4d6178',
    cnName: '蓝灰贻贝簇',
    enName: 'Intertidal Blue Mussel',
    habitat: '潮间带礁石水线',
    note: '成簇附着于水线礁岩：涨潮浸没时微张双壳滤食，退潮露出水面时紧闭贝壳。',
  },
  {
    id: 'shrimp',
    index: 6,
    label: '虾',
    color: '#f0b48e',
    cnName: '晶透玻璃虾',
    enName: 'Translucent Tide Shrimp',
    habitat: '浅水海草丛与沙底',
    note: '半透明弧形身躯隐匿在摇曳海草间，感知波纹扰动时会以尾扇迅捷向后弹跳。',
  },
  {
    id: 'fish',
    index: 7,
    label: '小鱼',
    color: '#9fb6c6',
    cnName: '礁湖银羽鱼',
    enName: 'Lagoon Minnow School',
    habitat: '澄澈中深水与焦散区',
    note: '十尾微缩雕塑小鱼按群游规则穿梭于焦散光影之间，划水搅波时会惊散四游。',
  },
  {
    id: 'boat',
    index: 8,
    label: '海盗船',
    color: '#7a5638',
    cnName: '迷你海盗帆船',
    enName: 'Miniature Corsair Sloop',
    habitat: '切片左前深水区',
    note: '弧形木船随实时水面波高与法线自然横纵摇摆，入夜后船尾点起一盏暖金小灯。',
  },
];

export const SPECIES_BY_ID = Object.fromEntries(SPECIES_META.map((item) => [item.id, item]));

/** 五关键帧日夜光照与显示空间背景色板（线性空间平滑插值防中段发灰） */
const DAY_KEYFRAMES = [
  {
    t: 0, // 清晨薄雾
    bgCenter: new THREE.Color('#eef0ea'),
    bgEdge: new THREE.Color('#d2d6cf'),
    sunColor: new THREE.Color('#ffe6cc'),
    sunIntensity: 1.28,
    sunAzimuthDeg: -52,
    sunElevDeg: 22,
    hemiSky: new THREE.Color('#e6eef0'),
    hemiGround: new THREE.Color('#b8ad98'),
    hemiIntensity: 0.44,
    rimColor: new THREE.Color('#d4e4f8'),
    rimIntensity: 0.42,
    exposure: 0.98,
  },
  {
    t: 30, // 晴朗正午（默认开屏高光）
    bgCenter: new THREE.Color('#f2ede3'),
    bgEdge: new THREE.Color('#dad2c3'),
    sunColor: new THREE.Color('#fff2de'),
    sunIntensity: 1.85,
    sunAzimuthDeg: -28,
    sunElevDeg: 52,
    hemiSky: new THREE.Color('#eef3f2'),
    hemiGround: new THREE.Color('#b5a284'),
    hemiIntensity: 0.42,
    rimColor: new THREE.Color('#cfe3ff'),
    rimIntensity: 0.44,
    exposure: 0.98,
  },
  {
    t: 58, // 暖金黄昏
    bgCenter: new THREE.Color('#f0dcc5'),
    bgEdge: new THREE.Color('#c8a78c'),
    sunColor: new THREE.Color('#ffb07a'),
    sunIntensity: 1.55,
    sunAzimuthDeg: 32,
    sunElevDeg: 16,
    hemiSky: new THREE.Color('#f3d9c0'),
    hemiGround: new THREE.Color('#8f7258'),
    hemiIntensity: 0.38,
    rimColor: new THREE.Color('#f2c8a2'),
    rimIntensity: 0.36,
    exposure: 0.95,
  },
  {
    t: 78, // 蓝调暮色
    bgCenter: new THREE.Color('#34405a'),
    bgEdge: new THREE.Color('#171e32'),
    sunColor: new THREE.Color('#95a8d4'),
    sunIntensity: 0.68,
    sunAzimuthDeg: -38,
    sunElevDeg: 24,
    hemiSky: new THREE.Color('#3c4a6c'),
    hemiGround: new THREE.Color('#1a1e28'),
    hemiIntensity: 0.42,
    rimColor: new THREE.Color('#7c9ad4'),
    rimIntensity: 0.44,
    exposure: 0.91,
  },
  {
    t: 100, // 午夜月光
    bgCenter: new THREE.Color('#0f192d'),
    bgEdge: new THREE.Color('#060b16'),
    sunColor: new THREE.Color('#aabfe4'),
    sunIntensity: 0.85,
    sunAzimuthDeg: -45,
    sunElevDeg: 38,
    hemiSky: new THREE.Color('#24345a'),
    hemiGround: new THREE.Color('#0e121a'),
    hemiIntensity: 0.36,
    rimColor: new THREE.Color('#6f8fc8'),
    rimIntensity: 0.48,
    exposure: 0.88,
  },
];

const WARM_BEIGE_CENTER = new THREE.Color('#eee3cc');
const WARM_BEIGE_EDGE = new THREE.Color('#d2c2a2');

export function createDefaultSettings() {
  return {
    tideHeight: DEFAULT_TIDE_SLIDER,
    autoTide: true,
    waveStrength: 38,
    waterClarity: 78,
    jellySoftness: 58,
    dayNight: 30,
    species: {
      crab: true,
      starfish: true,
      anemone: true,
      snail: true,
      mussel: true,
      shrimp: true,
      fish: true,
      boat: true,
    },
  };
}

/** 创建全局光照、潮汐与主题平滑状态控制器（热循环零 GC 分配） */
export function createLightingState() {
  const settings = createDefaultSettings();
  let themeId = 'light';
  let dayNightCurrent = settings.dayNight;
  let dayNightTarget = settings.dayNight;
  let autoTidePhase = 0;
  let turbidity = 0;
  let warmBeigeWeight = 0;

  // 预分配每帧评估快照（避免每帧 new Color / Vector3）
  const snapshot = {
    dayNight: 30,
    nightFactor: 0,
    starAlpha: 0,
    moonAlpha: 0,
    sunElevationRad: (52 * Math.PI) / 180,
    sunDir: new THREE.Vector3(-0.4, 0.79, 0.45).normalize(),
    bgCenterSRGB: new THREE.Vector3(0.949, 0.929, 0.89),
    bgEdgeSRGB: new THREE.Vector3(0.855, 0.824, 0.765),
    sunColor: new THREE.Color('#fff3e0'),
    sunIntensity: 2.55,
    hemiSky: new THREE.Color('#eef3f2'),
    hemiGround: new THREE.Color('#bba88a'),
    hemiIntensity: 0.58,
    rimColor: new THREE.Color('#cfe3ff'),
    rimIntensity: 0.58,
    exposure: 1.0,
    bloomThreshold: 0.86,
    bloomStrength: 0.28,
    vignetteStrength: 0.18,
    grainStrength: 0.017,
    envIntensity: 1.0,
    tideY: lerp(TIDE_MIN_Y, TIDE_MAX_Y, DEFAULT_TIDE_SLIDER / 100),
    effectiveTideSlider: DEFAULT_TIDE_SLIDER,
    turbidity: 0,
    clarity: 0.78,
    waveStrength: 0.38,
    softness: 0.58,
    themeId: 'light',
    speciesVisible: settings.species,
  };

  const tmpBgCenter = new THREE.Color();
  const tmpBgEdge = new THREE.Color();
  const tmpRgb = { r: 0, g: 0, b: 0 };

  function applyTheme(nextTheme, instant = false) {
    themeId = nextTheme === 'dark' || nextTheme === 'warm_beige' ? nextTheme : 'light';
    if (themeId === 'dark') {
      dayNightTarget = 100;
    } else if (dayNightTarget > 72) {
      dayNightTarget = 30;
    }
    settings.dayNight = Math.round(dayNightTarget);
    if (instant) {
      dayNightCurrent = dayNightTarget;
      warmBeigeWeight = themeId === 'warm_beige' ? 1 : 0;
    }
  }

  function setDayNightSlider(val, instant = false) {
    const v = clamp(Number(val) || 0, 0, 100);
    settings.dayNight = Math.round(v);
    dayNightTarget = v;
    if (instant) dayNightCurrent = v;
  }

  function setTurbidity(val) {
    turbidity = clamp(val, 0, 1);
  }

  function update(dt) {
    const blend = 1 - Math.exp(-dt * 4.5);
    dayNightCurrent = lerp(dayNightCurrent, dayNightTarget, blend);
    if (Math.abs(dayNightCurrent - dayNightTarget) < 0.05) {
      dayNightCurrent = dayNightTarget;
    }
    const targetWarm = themeId === 'warm_beige' ? 1 : 0;
    warmBeigeWeight = lerp(warmBeigeWeight, targetWarm, blend);

    // 自动潮汐呼吸（周期 20 秒平滑涨落，叠加到用户设定的基准水位附近）
    if (settings.autoTide) {
      autoTidePhase += dt * ((Math.PI * 2) / 20);
      const wave = Math.sin(autoTidePhase) * 26;
      snapshot.effectiveTideSlider = clamp(settings.tideHeight + wave, 4, 96);
    } else {
      snapshot.effectiveTideSlider = clamp(settings.tideHeight, 0, 100);
    }
    snapshot.tideY = lerp(TIDE_MIN_Y, TIDE_MAX_Y, snapshot.effectiveTideSlider / 100);

    // 定位当前所处日夜关键帧区间
    const t = clamp(dayNightCurrent, 0, 100);
    let k0 = DAY_KEYFRAMES[0];
    let k1 = DAY_KEYFRAMES[DAY_KEYFRAMES.length - 1];
    for (let i = 0; i < DAY_KEYFRAMES.length - 1; i += 1) {
      if (t >= DAY_KEYFRAMES[i].t && t <= DAY_KEYFRAMES[i + 1].t) {
        k0 = DAY_KEYFRAMES[i];
        k1 = DAY_KEYFRAMES[i + 1];
        break;
      }
    }
    const localU = smoothstep(k0.t, k1.t, t);

    // 显示空间背景色在线性空间插值后输出 sRGB，防止中段灰暗
    tmpBgCenter.copy(k0.bgCenter).lerp(k1.bgCenter, localU);
    tmpBgEdge.copy(k0.bgEdge).lerp(k1.bgEdge, localU);

    const nightFactor = smoothstep(55, 80, t);
    const dayWeight = 1 - nightFactor;
    if (warmBeigeWeight > 0.001 && dayWeight > 0.001) {
      const wb = warmBeigeWeight * dayWeight;
      tmpBgCenter.lerp(WARM_BEIGE_CENTER, wb);
      tmpBgEdge.lerp(WARM_BEIGE_EDGE, wb);
    }

    // Color.getRGB 输出到 {r,g,b} 后再同步写入 Vector3 的 (x,y,z)，确保着色器精确读取显示空间 sRGB 背景色
    tmpBgCenter.getRGB(tmpRgb, THREE.SRGBColorSpace);
    snapshot.bgCenterSRGB.set(tmpRgb.r, tmpRgb.g, tmpRgb.b);
    tmpBgEdge.getRGB(tmpRgb, THREE.SRGBColorSpace);
    snapshot.bgEdgeSRGB.set(tmpRgb.r, tmpRgb.g, tmpRgb.b);

    snapshot.dayNight = t;
    snapshot.nightFactor = nightFactor;
    snapshot.starAlpha = smoothstep(68, 92, t);
    snapshot.moonAlpha = smoothstep(60, 86, t);

    snapshot.sunColor.copy(k0.sunColor).lerp(k1.sunColor, localU);
    snapshot.sunIntensity = lerp(k0.sunIntensity, k1.sunIntensity, localU);
    snapshot.hemiSky.copy(k0.hemiSky).lerp(k1.hemiSky, localU);
    snapshot.hemiGround.copy(k0.hemiGround).lerp(k1.hemiGround, localU);
    snapshot.hemiIntensity = lerp(k0.hemiIntensity, k1.hemiIntensity, localU);
    snapshot.rimColor.copy(k0.rimColor).lerp(k1.rimColor, localU);
    snapshot.rimIntensity = lerp(k0.rimIntensity, k1.rimIntensity, localU);
    snapshot.exposure = lerp(k0.exposure, k1.exposure, localU);

    const az = (lerp(k0.sunAzimuthDeg, k1.sunAzimuthDeg, localU) * Math.PI) / 180;
    const el = (lerp(k0.sunElevDeg, k1.sunElevDeg, localU) * Math.PI) / 180;
    snapshot.sunElevationRad = el;
    const cosEl = Math.cos(el);
    snapshot.sunDir.set(Math.sin(az) * cosEl, Math.sin(el), Math.cos(az) * cosEl).normalize();

    snapshot.bloomThreshold = lerp(1.16, 0.72, nightFactor);
    snapshot.bloomStrength = lerp(0.24, 0.54, nightFactor);
    snapshot.vignetteStrength = lerp(0.16, 0.26, nightFactor);
    snapshot.grainStrength = lerp(0.015 + warmBeigeWeight * 0.006, 0.024, nightFactor);
    snapshot.envIntensity = lerp(0.54, 0.22, nightFactor);

    snapshot.turbidity = turbidity;
    snapshot.clarity = clamp(settings.waterClarity / 100, 0, 1);
    snapshot.waveStrength = clamp(settings.waveStrength / 100, 0, 1);
    snapshot.softness = clamp(settings.jellySoftness / 100, 0, 1);
    snapshot.themeId = themeId;
    snapshot.speciesVisible = settings.species;

    return snapshot;
  }

  function reset() {
    const def = createDefaultSettings();
    Object.assign(settings, def);
    settings.species = { ...def.species };
    dayNightTarget = themeId === 'dark' ? 100 : def.dayNight;
    settings.dayNight = dayNightTarget;
    autoTidePhase = 0;
    turbidity = 0;
  }

  return {
    settings,
    snapshot,
    applyTheme,
    setDayNightSlider,
    setTurbidity,
    update,
    reset,
  };
}
