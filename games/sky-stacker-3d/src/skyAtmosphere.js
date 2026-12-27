/**
 * 海拔四重显示空间天幕与常驻昼夜光影连续插值器（无分配纯函数，响应平台三主题）。
 */

import { ALTITUDE_ZONES, hexToSrgb01 } from './constants.js';

const STAGE_SPECS = [
  {
    // 0-15 晨光暖纸浮岛
    skyTop: hexToSrgb01('#fbf6e2'),
    skyMid: hexToSrgb01('#f0e4c2'),
    skyBot: hexToSrgb01('#e3cf9f'),
    sunCol: hexToSrgb01('#fff1d8'),
    sunInt: 2.15,
    hemiSky: hexToSrgb01('#fff9eb'),
    hemiGnd: hexToSrgb01('#c9b38f'),
    hemiInt: 0.90,
    rimInt: 0.02,
    windowEmissive: 0.14,
    windowLightInt: 0.001,
    bloomStrength: 0.12,
    bloomThreshold: 1.24,
    envInt: 0.62,
    exposure: 0.96,
    starWeight: 0.0,
    auroraWeight: 0.0,
    lanternWeight: 0.0,
    birdWeight: 1.0,
    cloudWeight: 0.55,
    cloudTint: hexToSrgb01('#fffcf4'),
    paperGrain: 1.0,
  },
  {
    // 16-30 杏桃晴空云海
    skyTop: hexToSrgb01('#9eb2d4'),
    skyMid: hexToSrgb01('#f3bfa4'),
    skyBot: hexToSrgb01('#fde8ce'),
    sunCol: hexToSrgb01('#ffd9b8'),
    sunInt: 1.85,
    hemiSky: hexToSrgb01('#e6e2f2'),
    hemiGnd: hexToSrgb01('#d6a88c'),
    hemiInt: 0.80,
    rimInt: 0.08,
    windowEmissive: 0.36,
    windowLightInt: 0.08,
    bloomStrength: 0.18,
    bloomThreshold: 1.12,
    envInt: 0.55,
    exposure: 0.96,
    starWeight: 0.0,
    auroraWeight: 0.0,
    lanternWeight: 0.0,
    birdWeight: 0.45,
    cloudWeight: 1.0,
    cloudTint: hexToSrgb01('#ffefe0'),
    paperGrain: 0.45,
  },
  {
    // 31-48 暮紫霞光天灯
    skyTop: hexToSrgb01('#1e2447'),
    skyMid: hexToSrgb01('#5a4d82'),
    skyBot: hexToSrgb01('#c77d88'),
    sunCol: hexToSrgb01('#ffb98a'),
    sunInt: 1.00,
    hemiSky: hexToSrgb01('#6a5d96'),
    hemiGnd: hexToSrgb01('#2a243d'),
    hemiInt: 0.56,
    rimInt: 0.58,
    windowEmissive: 1.22,
    windowLightInt: 0.55,
    bloomStrength: 0.38,
    bloomThreshold: 0.86,
    envInt: 0.40,
    exposure: 0.98,
    starWeight: 0.42,
    auroraWeight: 0.10,
    lanternWeight: 1.0,
    birdWeight: 0.0,
    cloudWeight: 0.52,
    cloudTint: hexToSrgb01('#967ba3'),
    paperGrain: 0.12,
  },
  {
    // 49+ 极光星穹之巅
    skyTop: hexToSrgb01('#060b16'),
    skyMid: hexToSrgb01('#0e172c'),
    skyBot: hexToSrgb01('#182542'),
    sunCol: hexToSrgb01('#a9c4ff'),
    sunInt: 0.68,
    hemiSky: hexToSrgb01('#2c4478'),
    hemiGnd: hexToSrgb01('#0f1629'),
    hemiInt: 0.40,
    rimInt: 0.86,
    windowEmissive: 1.38,
    windowLightInt: 0.85,
    bloomStrength: 0.48,
    bloomThreshold: 0.78,
    envInt: 0.36,
    exposure: 1.00,
    starWeight: 1.0,
    auroraWeight: 1.0,
    lanternWeight: 0.55,
    birdWeight: 0.0,
    cloudWeight: 0.15,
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

  // 区段边界前后 ±2.5 层平滑过渡（15 / 30 / 48）
  const t01 = smoothstep(13.0, 18.0, h);
  const t12 = smoothstep(28.0, 33.5, h);
  const t23 = smoothstep(45.5, 51.5, h);

  let sA = STAGE_SPECS[0];
  let sB = STAGE_SPECS[1];
  let blend = t01;
  if (t23 > 0) {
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
  out.bloomStrength = lerp(sA.bloomStrength, sB.bloomStrength, blend) + feverFactor * 0.14;
  out.bloomThreshold = Math.max(0.72, lerp(sA.bloomThreshold, sB.bloomThreshold, blend) - feverFactor * 0.12);
  out.envInt = lerp(sA.envInt, sB.envInt, blend);
  out.exposure = lerp(sA.exposure, sB.exposure, blend);
  out.starWeight = lerp(sA.starWeight, sB.starWeight, blend);
  out.auroraWeight = lerp(sA.auroraWeight, sB.auroraWeight, blend);
  out.lanternWeight = lerp(sA.lanternWeight, sB.lanternWeight, blend);
  out.birdWeight = lerp(sA.birdWeight, sB.birdWeight, blend);
  out.cloudWeight = lerp(sA.cloudWeight, sB.cloudWeight, blend);
  out.paperGrain = lerp(sA.paperGrain, sB.paperGrain, blend);

  // 平台三主题协调：深色主题下微柔化昼间纸面炫光，羊皮纸主题轻增暖意
  if (themeId === 'dark' && t12 < 0.85) {
    const dim = 0.84 + 0.16 * t12;
    for (let c = 0; c < 3; c += 1) {
      out.skyTop[c] *= dim;
      out.skyMid[c] *= dim;
      out.skyBot[c] *= dim;
    }
    out.exposure -= 0.04 * (1 - t12);
  } else if (themeId === 'warm_beige' && t12 < 0.8) {
    out.skyTop[0] = Math.min(1, out.skyTop[0] * 1.01);
    out.skyBot[2] *= 0.94;
  }

  // 黄金共鸣轻暖天幕微晕（完全随 feverFactor 可逆收敛）
  if (feverFactor > 0.005) {
    const f = feverFactor * 0.10;
    out.skyMid[0] = Math.min(1, out.skyMid[0] + f);
    out.skyMid[1] = Math.min(1, out.skyMid[1] + f * 0.72);
    out.skyBot[0] = Math.min(1, out.skyBot[0] + f * 0.85);
    out.skyBot[1] = Math.min(1, out.skyBot[1] + f * 0.55);
  }

  const botLuma = 0.2126 * out.skyBot[0] + 0.7152 * out.skyBot[1] + 0.0722 * out.skyBot[2];
  const topLuma = 0.2126 * out.skyTop[0] + 0.7152 * out.skyTop[1] + 0.0722 * out.skyTop[2];
  out.darkInk = (topLuma * 0.65 + botLuma * 0.35) >= 0.42;
  out.nightFactor = Math.max(t12 * 0.7, t23);

  // 当前海拔段标题
  const zone = h >= 49 ? ALTITUDE_ZONES[3]
    : h >= 31 ? ALTITUDE_ZONES[2]
    : h >= 16 ? ALTITUDE_ZONES[1]
    : ALTITUDE_ZONES[0];
  out.zoneId = zone.id;
  out.zoneLabel = zone.label;
  return out;
}
