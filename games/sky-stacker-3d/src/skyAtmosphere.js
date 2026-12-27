/**
 * 海拔四重显示空间天幕与常驻昼夜光影连续插值器（无分配纯函数，响应平台三主题）。
 */

import { ALTITUDE_ZONES, hexToSrgb01 } from './constants.js';

const STAGE_SPECS = [
  {
    // 0-12 晨光暖纸浮岛
    skyTop: hexToSrgb01('#fbf6e2'),
    skyMid: hexToSrgb01('#f2e6c6'),
    skyBot: hexToSrgb01('#e6d2a4'),
    sunCol: hexToSrgb01('#fff1d8'),
    sunInt: 2.10,
    hemiSky: hexToSrgb01('#fff9eb'),
    hemiGnd: hexToSrgb01('#c9b38f'),
    hemiInt: 0.90,
    rimInt: 0.04,
    windowEmissive: 0.34,
    windowLightInt: 0.001,
    bloomStrength: 0.10,
    bloomThreshold: 1.26,
    envInt: 0.62,
    exposure: 0.95,
    starWeight: 0.0,
    auroraWeight: 0.0,
    lanternWeight: 0.0,
    birdWeight: 1.0,
    cloudWeight: 0.55,
    cloudTint: hexToSrgb01('#fffcf3'),
    paperGrain: 1.0,
  },
  {
    // 13-17 晨光→杏桃暖金过渡桥（规避暖黄与冷蓝直插产生灰青中段）
    skyTop: hexToSrgb01('#e4decb'),
    skyMid: hexToSrgb01('#f5dcc0'),
    skyBot: hexToSrgb01('#f8ddb8'),
    sunCol: hexToSrgb01('#ffe6c6'),
    sunInt: 1.98,
    hemiSky: hexToSrgb01('#faf2e6'),
    hemiGnd: hexToSrgb01('#d0af8e'),
    hemiInt: 0.85,
    rimInt: 0.06,
    windowEmissive: 0.36,
    windowLightInt: 0.04,
    bloomStrength: 0.12,
    bloomThreshold: 1.22,
    envInt: 0.58,
    exposure: 0.95,
    starWeight: 0.0,
    auroraWeight: 0.0,
    lanternWeight: 0.0,
    birdWeight: 0.72,
    cloudWeight: 0.82,
    cloudTint: hexToSrgb01('#fdf0e0'),
    paperGrain: 0.65,
  },
  {
    // 18-30 杏桃晴空云海
    skyTop: hexToSrgb01('#9eb4d9'),
    skyMid: hexToSrgb01('#f3bfa4'),
    skyBot: hexToSrgb01('#fce6cd'),
    sunCol: hexToSrgb01('#ffdcb9'),
    sunInt: 1.82,
    hemiSky: hexToSrgb01('#e8e4f4'),
    hemiGnd: hexToSrgb01('#d6a88c'),
    hemiInt: 0.80,
    rimInt: 0.10,
    windowEmissive: 0.40,
    windowLightInt: 0.08,
    bloomStrength: 0.14,
    bloomThreshold: 1.18,
    envInt: 0.55,
    exposure: 0.95,
    starWeight: 0.0,
    auroraWeight: 0.0,
    lanternWeight: 0.0,
    birdWeight: 0.42,
    cloudWeight: 1.0,
    cloudTint: hexToSrgb01('#fbe6d4'),
    paperGrain: 0.35,
  },
  {
    // 31-48 暮紫霞光天灯
    skyTop: hexToSrgb01('#1e2447'),
    skyMid: hexToSrgb01('#5a4d82'),
    skyBot: hexToSrgb01('#c77d88'),
    sunCol: hexToSrgb01('#ffb98a'),
    sunInt: 1.02,
    hemiSky: hexToSrgb01('#7a70ad'),
    hemiGnd: hexToSrgb01('#26223d'),
    hemiInt: 0.62,
    rimInt: 0.85,
    windowEmissive: 1.18,
    windowLightInt: 0.55,
    bloomStrength: 0.36,
    bloomThreshold: 0.86,
    envInt: 0.44,
    exposure: 0.98,
    starWeight: 0.42,
    auroraWeight: 0.10,
    lanternWeight: 1.0,
    birdWeight: 0.0,
    cloudWeight: 0.50,
    cloudTint: hexToSrgb01('#9c7fa8'),
    paperGrain: 0.10,
  },
  {
    // 49+ 极光星穹之巅（强冷蓝月光左后轮廓托底分离塔身与深空）
    skyTop: hexToSrgb01('#060b16'),
    skyMid: hexToSrgb01('#0e172c'),
    skyBot: hexToSrgb01('#182542'),
    sunCol: hexToSrgb01('#b5cdff'),
    sunInt: 0.78,
    hemiSky: hexToSrgb01('#8fa2d8'),
    hemiGnd: hexToSrgb01('#1a1f3a'),
    hemiInt: 0.60,
    rimInt: 1.28,
    windowEmissive: 1.28,
    windowLightInt: 0.85,
    bloomStrength: 0.44,
    bloomThreshold: 0.80,
    envInt: 0.42,
    exposure: 1.00,
    starWeight: 1.0,
    auroraWeight: 1.0,
    lanternWeight: 0.58,
    birdWeight: 0.0,
    cloudWeight: 0.16,
    cloudTint: hexToSrgb01('#2e4268'),
    paperGrain: 0.0,
  },
];

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpRgb(out, a, b, t) {
  out[0] = a[0] + (b[0] - a[0]) * t;
  out[1] = a[1] + (b[1] - a[1]) * t;
  out[2] = a[2] + (b[2] - a[2]) * t;
}

/** 创建可复用的氛围输出状态对象，避免热循环临时分配 */
export function createAtmosphereState() {
  return {
    zoneId: 'morning',
    zoneLabel: '晨光暖纸',
    skyTop: [0, 0, 0],
    skyMid: [0, 0, 0],
    skyBot: [0, 0, 0],
    sunCol: [1, 1, 1],
    sunInt: 2.1,
    hemiSky: [1, 1, 1],
    hemiGnd: [0.5, 0.5, 0.5],
    hemiInt: 0.9,
    rimInt: 0.02,
    windowEmissive: 0.14,
    windowLightInt: 0.001,
    bloomStrength: 0.12,
    bloomThreshold: 1.24,
    envInt: 0.62,
    exposure: 0.96,
    starWeight: 0,
    auroraWeight: 0,
    lanternWeight: 0,
    birdWeight: 1,
    cloudWeight: 0.55,
    cloudTint: [1, 1, 1],
    paperGrain: 1,
    darkInk: true,
    nightFactor: 0,
  };
}

/** 根据视觉海拔层高、平台主题与黄金共鸣系数无分配计算全部渲染氛围参数 */
export function evaluateAtmosphere(altitudeLayer, themeId, feverFactor, out) {
  const h = Math.max(0, altitudeLayer);

  // 经暖金过渡桥平滑串联四重天幕（避免晨光暖纸与杏桃蓝直插发灰）
  const t01 = smoothstep(11.5, 15.5, h);
  const t12 = smoothstep(15.5, 20.0, h);
  const t23 = smoothstep(28.5, 33.5, h);
  const t34 = smoothstep(45.5, 51.5, h);

  let sA = STAGE_SPECS[0];
  let sB = STAGE_SPECS[1];
  let blend = t01;
  if (t34 > 0) {
    sA = STAGE_SPECS[3];
    sB = STAGE_SPECS[4];
    blend = t34;
  } else if (t23 > 0) {
    sA = STAGE_SPECS[2];
    sB = STAGE_SPECS[3];
    blend = t23;
  } else if (t12 > 0) {
    sA = STAGE_SPECS[1];
    sB = STAGE_SPECS[2];
    blend = t12;
  }

  lerpRgb(out.skyTop, sA.skyTop, sB.skyTop, blend);
  lerpRgb(out.skyMid, sA.skyMid, sB.skyMid, blend);
  lerpRgb(out.skyBot, sA.skyBot, sB.skyBot, blend);
  lerpRgb(out.sunCol, sA.sunCol, sB.sunCol, blend);
  lerpRgb(out.hemiSky, sA.hemiSky, sB.hemiSky, blend);
  lerpRgb(out.hemiGnd, sA.hemiGnd, sB.hemiGnd, blend);
  lerpRgb(out.cloudTint, sA.cloudTint, sB.cloudTint, blend);

  out.sunInt = lerp(sA.sunInt, sB.sunInt, blend);
  out.hemiInt = lerp(sA.hemiInt, sB.hemiInt, blend);
  out.rimInt = lerp(sA.rimInt, sB.rimInt, blend);
  out.windowEmissive = lerp(sA.windowEmissive, sB.windowEmissive, blend);
  out.windowLightInt = lerp(sA.windowLightInt, sB.windowLightInt, blend);
  // 白昼严格压低 Bloom（strength <= 0.24, threshold >= 1.05），防止 FEVER 过曝发白
  const isDay = 1.0 - t23;
  out.bloomStrength = lerp(sA.bloomStrength, sB.bloomStrength, blend) + feverFactor * (isDay > 0.5 ? 0.08 : 0.12);
  out.bloomThreshold = Math.max(isDay > 0.5 ? 1.06 : 0.76, lerp(sA.bloomThreshold, sB.bloomThreshold, blend) - feverFactor * 0.06);
  out.envInt = lerp(sA.envInt, sB.envInt, blend);
  out.exposure = lerp(sA.exposure, sB.exposure, blend);
  out.starWeight = lerp(sA.starWeight, sB.starWeight, blend);
  out.auroraWeight = lerp(sA.auroraWeight, sB.auroraWeight, blend);
  out.lanternWeight = lerp(sA.lanternWeight, sB.lanternWeight, blend);
  out.birdWeight = lerp(sA.birdWeight, sB.birdWeight, blend);
  out.cloudWeight = lerp(sA.cloudWeight, sB.cloudWeight, blend);
  out.paperGrain = lerp(sA.paperGrain, sB.paperGrain, blend);

  // 平台三主题协调：深色主题下微柔化昼间纸面炫光，羊皮纸主题轻增暖意
  if (themeId === 'dark' && t23 < 0.85) {
    const dim = 0.84 + 0.16 * t23;
    for (let c = 0; c < 3; c += 1) {
      out.skyTop[c] *= dim;
      out.skyMid[c] *= dim;
      out.skyBot[c] *= dim;
    }
    out.exposure -= 0.04 * (1 - t23);
  } else if (themeId === 'warm_beige' && t23 < 0.8) {
    out.skyTop[0] = Math.min(1, out.skyTop[0] * 1.01);
    out.skyBot[2] *= 0.94;
  }

  // 黄金共鸣轻暖奶油米金润色（#fcebc8 方向，杜绝柠檬黄偏色，完全随 feverFactor 可逆收敛）
  if (feverFactor > 0.005) {
    const f = feverFactor * 0.16;
    const warmCream = [0.988, 0.922, 0.784];
    for (let c = 0; c < 3; c += 1) {
      out.skyMid[c] = lerp(out.skyMid[c], warmCream[c], f * 0.55);
      out.skyBot[c] = lerp(out.skyBot[c], warmCream[c], f);
    }
  }

  const botLuma = 0.2126 * out.skyBot[0] + 0.7152 * out.skyBot[1] + 0.0722 * out.skyBot[2];
  const topLuma = 0.2126 * out.skyTop[0] + 0.7152 * out.skyTop[1] + 0.0722 * out.skyTop[2];
  out.darkInk = (topLuma * 0.65 + botLuma * 0.35) >= 0.42;
  out.nightFactor = Math.max(t23 * 0.7, t34);

  // 当前海拔段标题
  const zone = h >= 49 ? ALTITUDE_ZONES[3]
    : h >= 31 ? ALTITUDE_ZONES[2]
    : h >= 16 ? ALTITUDE_ZONES[1]
    : ALTITUDE_ZONES[0];
  out.zoneId = zone.id;
  out.zoneLabel = zone.label;
  return out;
}
