// L0 状态与色板契约层：管理 5 滑块、自动潮汐、8 物种掩码、浑浊度与三段宣纸/深海星夜色板插值

import * as THREE from 'three';
import { clamp, lerp, smoothstep } from './mathNoise.js';

/** 厚比例微缩水块潮位基准（基岩底 y=0，深水海床 y≈0.42，常态海面 y≈2.11） */
export const TIDE_MIN_Y = 1.88;
export const TIDE_MAX_Y = 2.30;
export const DEFAULT_TIDE_SLIDER = 55;
export const DEFAULT_DAY_NIGHT = 88;

/** 八类潮间带博物物种统一元数据表（原创俏皮童话观察体中文文案，供生态、拾取小卡与 HUD 胶囊共用） */
export const SPECIES_META = [
  {
    id: 'crab',
    index: 1,
    label: '小蟹',
    color: '#ff7a4a',
    cnName: '潮汐小蟹',
    enName: 'Littoral Shore Crab',
    habitat: '湿沙与礁石潮线',
    note: '坚信横着走才是大海里的礼貌步法。潮水退一寸，它就垫着橘红小脚跟上一寸，像在偷偷丈量整片海湾的脾气。',
  },
  {
    id: 'starfish',
    index: 2,
    label: '海星',
    color: '#f49a7a',
    cnName: '软糖潮池海星',
    enName: 'Tidepool Jelly Star',
    habitat: '岩间潮池与浅水沙床',
    note: '背着满身圆鼓鼓的珊瑚小珍珠粒，每天最认真的功课就是摊在浅沙上晒太阳、顺便帮退潮后的小岩池数焦散光斑。',
  },
  {
    id: 'anemone',
    index: 3,
    label: '海葵',
    color: '#c87ad9',
    cnName: '夜光紫绒海葵',
    enName: 'Luminous Lilac Anemone',
    habitat: '潮池岩壁与水下礁石',
    note: '白昼里是一朵安静随浪打盹的紫软糖绒球，天一黑就悄悄点亮二十五枚小花苞，只给路过的透明小虾放微型烟花。',
  },
  {
    id: 'snail',
    index: 4,
    label: '蜗牛',
    color: '#e0a040',
    cnName: '琥珀卷螺',
    enName: 'Amber Spiral Snail',
    habitat: '湿润砂岸与潮池岩缘',
    note: '把自己折进三圈蜜糖色的旋涡小屋里，沿着刚被浪花亲过的沙岸慢慢挪步，绝不为任何一阵急风赶时间。',
  },
  {
    id: 'mussel',
    index: 5,
    label: '贻贝',
    color: '#3a5688',
    cnName: '虹彩珍珠贻贝',
    enName: 'Iridescent Blue Mussel',
    habitat: '潮间带礁石水线',
    note: '凑在一起窃窃私语的深蓝贝壳邻居：涨潮时才肯羞怯地掀开一道小缝，露出彩虹般的内衬和一颗夜里发亮的小珍珠。',
  },
  {
    id: 'shrimp',
    index: 6,
    label: '虾',
    color: '#ff9f8a',
    cnName: '晶透玻璃虾',
    enName: 'Translucent Tide Shrimp',
    habitat: '主鱼池与浅水海草丛',
    note: '浑身透亮得几乎藏进海水里，喜欢先装作一动不动的橘粉小问号，等你的指尖一划过水面，立刻弹尾蹿出半尺远。',
  },
  {
    id: 'fish',
    index: 7,
    label: '小鱼',
    color: '#6fc3df',
    cnName: '礁湖彩羽鱼',
    enName: 'Lagoon Jewel Minnows',
    habitat: '主潮池与左前澄澈深水',
    note: '有的偏爱绕着主池睡莲捉迷藏，有的在外海光柱与摇曳海带间排成彩虹小队，只要水面一起涟漪便四散成漫天碎星。',
  },
  {
    id: 'boat',
    index: 8,
    label: '海盗船',
    color: '#7a5234',
    cnName: '鼓风迷你海盗船',
    enName: 'Miniature Corsair Sloop',
    habitat: '切片左前开阔深水',
    note: '扯满一帆暖白海风、挂着六门袖珍小炮，船头在果冻海面上劈出细碎白沫，天黑后会亮起暖灯去寻找那座会走路的小岛。',
  },
];

/** 唤醒态巨型珊瑚岛蟹专属博物观察小卡元数据（No.09） */
export const GIANT_CRAB_META = {
  id: 'giant_crab',
  index: 9,
  label: '岛蟹',
  color: '#e2573a',
  cnName: '巨型珊瑚岛蟹',
  enName: 'Titan Coral Island Crab',
  habitat: '主岛青苔山峰正下方深坑',
  note: '原来整座长满棕榈、野花与红白灯塔的小山一直坐在这位温柔巨人背上！它偶尔睁开清漆圆眼左右打量这片海，打完哈欠便又乖乖缩回深坑盖好山帽。',
};

export const SPECIES_BY_ID = Object.fromEntries(SPECIES_META.map((item) => [item.id, item]));

/** 五关键帧日夜光照与显示空间三段背景色板（左暗右亮：0 午夜星月 ↔ 100 明朗白昼，默认 88 透亮晴日） */
const DAY_KEYFRAMES = [
  {
    t: 0, // 午夜星月（深海星空 #1c2639 → #101726 → #080d16）
    bgCenter: new THREE.Color('#1c2639'),
    bgMid: new THREE.Color('#101726'),
    bgEdge: new THREE.Color('#080d16'),
    sunColor: new THREE.Color('#9fb8ff'),
    sunIntensity: 0.66,
    sunAzimuthDeg: -42,
    sunElevDeg: 38,
    hemiSky: new THREE.Color('#304064'),
    hemiGround: new THREE.Color('#0c111c'),
    hemiIntensity: 0.28,
    rimColor: new THREE.Color('#7494d0'),
    rimIntensity: 0.34,
    exposure: 0.84,
  },
  {
    t: 22, // 蓝调暮色
    bgCenter: new THREE.Color('#32415c'),
    bgMid: new THREE.Color('#1d273c'),
    bgEdge: new THREE.Color('#101726'),
    sunColor: new THREE.Color('#9db4e6'),
    sunIntensity: 0.70,
    sunAzimuthDeg: -36,
    sunElevDeg: 26,
    hemiSky: new THREE.Color('#3b4c70'),
    hemiGround: new THREE.Color('#181f2c'),
    hemiIntensity: 0.34,
    rimColor: new THREE.Color('#80a0dc'),
    rimIntensity: 0.36,
    exposure: 0.88,
  },
  {
    t: 44, // 暖金黄昏
    bgCenter: new THREE.Color('#f6dfc4'),
    bgMid: new THREE.Color('#e4c09c'),
    bgEdge: new THREE.Color('#c69d7e'),
    sunColor: new THREE.Color('#ffb27a'),
    sunIntensity: 1.72,
    sunAzimuthDeg: 28,
    sunElevDeg: 18,
    hemiSky: new THREE.Color('#f4d8bc'),
    hemiGround: new THREE.Color('#967354'),
    hemiIntensity: 0.42,
    rimColor: new THREE.Color('#f2c8a2'),
    rimIntensity: 0.32,
    exposure: 0.96,
  },
  {
    t: 88, // 透亮晴日（默认：明净暖宣纸 #fcf8ef → #f2ebdd → #e6dbc6）
    bgCenter: new THREE.Color('#fcf8ef'),
    bgMid: new THREE.Color('#f2ebdd'),
    bgEdge: new THREE.Color('#e6dbc6'),
    sunColor: new THREE.Color('#fff1d6'),
    sunIntensity: 2.35,
    sunAzimuthDeg: -34,
    sunElevDeg: 54,
    hemiSky: new THREE.Color('#dfeef5'),
    hemiGround: new THREE.Color('#c9a77a'),
    hemiIntensity: 0.52,
    rimColor: new THREE.Color('#cfe3ff'),
    rimIntensity: 0.36,
    exposure: 1.0,
  },
  {
    t: 100, // 清爽正午
    bgCenter: new THREE.Color('#fdfaf2'),
    bgMid: new THREE.Color('#f5efe1'),
    bgEdge: new THREE.Color('#eae1ce'),
    sunColor: new THREE.Color('#fff6e4'),
    sunIntensity: 2.48,
    sunAzimuthDeg: -24,
    sunElevDeg: 62,
    hemiSky: new THREE.Color('#e6f2f8'),
    hemiGround: new THREE.Color('#cfb28a'),
    hemiIntensity: 0.55,
    rimColor: new THREE.Color('#d8e8ff'),
    rimIntensity: 0.38,
    exposure: 1.01,
  },
];

const WARM_BEIGE_CENTER = new THREE.Color('#f4ead4');
const WARM_BEIGE_MID = new THREE.Color('#e8d9bc');
const WARM_BEIGE_EDGE = new THREE.Color('#d6c4a0');

export function createDefaultSettings() {
  return {
    tideHeight: DEFAULT_TIDE_SLIDER,
    autoTide: true,
    waveStrength: 38,
    waterClarity: 80,
    jellySoftness: 60,
    dayNight: DEFAULT_DAY_NIGHT,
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

  const snapshot = {
    dayNight: DEFAULT_DAY_NIGHT,
    nightFactor: 0,
    lampFactor: 0.15,
    starAlpha: 0,
    moonAlpha: 0,
    sunElevationRad: (54 * Math.PI) / 180,
    sunDir: new THREE.Vector3(-0.33, 0.81, 0.49).normalize(),
    bgCenterSRGB: new THREE.Vector3(0.988, 0.973, 0.937),
    bgMidSRGB: new THREE.Vector3(0.949, 0.922, 0.867),
    bgEdgeSRGB: new THREE.Vector3(0.902, 0.859, 0.776),
    sunColor: new THREE.Color('#fff1d6'),
    sunIntensity: 2.35,
    hemiSky: new THREE.Color('#dfeef5'),
    hemiGround: new THREE.Color('#c9a77a'),
    hemiIntensity: 0.52,
    rimColor: new THREE.Color('#cfe3ff'),
    rimIntensity: 0.36,
    exposure: 1.0,
    bloomThreshold: 0.86,
    bloomStrength: 0.22,
    vignetteStrength: 0.16,
    grainStrength: 0.015,
    envIntensity: 0.78,
    tideY: lerp(TIDE_MIN_Y, TIDE_MAX_Y, DEFAULT_TIDE_SLIDER / 100),
    effectiveTideSlider: DEFAULT_TIDE_SLIDER,
    turbidity: 0,
    clarity: 0.80,
    waveStrength: 0.38,
    softness: 0.60,
    themeId: 'light',
    speciesVisible: settings.species,
  };

  const tmpBgCenter = new THREE.Color();
  const tmpBgMid = new THREE.Color();
  const tmpBgEdge = new THREE.Color();
  const tmpRgb = { r: 0, g: 0, b: 0 };

  function applyTheme(nextTheme, instant = false) {
    themeId = nextTheme === 'dark' || nextTheme === 'warm_beige' ? nextTheme : 'light';
    snapshot.themeId = themeId;
    if (themeId === 'dark') {
      dayNightTarget = 0;
    } else if (dayNightTarget < 42) {
      dayNightTarget = DEFAULT_DAY_NIGHT;
    }
    settings.dayNight = Math.round(dayNightTarget);
    if (instant) {
      dayNightCurrent = dayNightTarget;
      snapshot.dayNight = dayNightCurrent;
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

  function update(dt, simDt = dt) {
    const blend = 1 - Math.exp(-dt * 4.5);
    dayNightCurrent = lerp(dayNightCurrent, dayNightTarget, blend);
    if (Math.abs(dayNightCurrent - dayNightTarget) < 0.05) {
      dayNightCurrent = dayNightTarget;
    }
    const targetWarm = themeId === 'warm_beige' ? 1 : 0;
    warmBeigeWeight = lerp(warmBeigeWeight, targetWarm, blend);

    // 自动潮汐呼吸仅随仿真时间 simDt 推进，暂停定格时仍允许调光与换肤即时生效
    if (settings.autoTide) {
      autoTidePhase += simDt * ((Math.PI * 2) / 20);
      const wave = Math.sin(autoTidePhase) * 24;
      snapshot.effectiveTideSlider = clamp(settings.tideHeight + wave, 4, 96);
    } else {
      snapshot.effectiveTideSlider = clamp(settings.tideHeight, 0, 100);
    }
    snapshot.tideY = lerp(TIDE_MIN_Y, TIDE_MAX_Y, snapshot.effectiveTideSlider / 100);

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

    tmpBgCenter.copy(k0.bgCenter).lerp(k1.bgCenter, localU);
    tmpBgMid.copy(k0.bgMid).lerp(k1.bgMid, localU);
    tmpBgEdge.copy(k0.bgEdge).lerp(k1.bgEdge, localU);

    const nightFactor = 1 - smoothstep(18, 48, t);
    const dayWeight = 1 - nightFactor;
    if (warmBeigeWeight > 0.001 && dayWeight > 0.001) {
      const wb = warmBeigeWeight * dayWeight;
      tmpBgCenter.lerp(WARM_BEIGE_CENTER, wb);
      tmpBgMid.lerp(WARM_BEIGE_MID, wb);
      tmpBgEdge.lerp(WARM_BEIGE_EDGE, wb);
    }

    tmpBgCenter.getRGB(tmpRgb, THREE.SRGBColorSpace);
    snapshot.bgCenterSRGB.set(tmpRgb.r, tmpRgb.g, tmpRgb.b);
    tmpBgMid.getRGB(tmpRgb, THREE.SRGBColorSpace);
    snapshot.bgMidSRGB.set(tmpRgb.r, tmpRgb.g, tmpRgb.b);
    tmpBgEdge.getRGB(tmpRgb, THREE.SRGBColorSpace);
    snapshot.bgEdgeSRGB.set(tmpRgb.r, tmpRgb.g, tmpRgb.b);

    snapshot.dayNight = t;
    snapshot.nightFactor = nightFactor;
    snapshot.lampFactor = Math.max(0.12, 1 - smoothstep(24, 54, t));
    snapshot.starAlpha = 1 - smoothstep(8, 34, t);
    snapshot.moonAlpha = 1 - smoothstep(14, 42, t);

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

    snapshot.bloomThreshold = lerp(0.86, 0.56, nightFactor);
    snapshot.bloomStrength = lerp(0.20, 0.58, nightFactor);
    snapshot.vignetteStrength = lerp(0.16, 0.24, nightFactor);
    snapshot.grainStrength = lerp(0.015 + warmBeigeWeight * 0.005, 0.012, nightFactor);
    snapshot.envIntensity = lerp(0.76, 0.38, nightFactor);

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
    dayNightTarget = themeId === 'dark' ? 0 : def.dayNight;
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
