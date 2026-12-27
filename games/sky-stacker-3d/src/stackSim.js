/**
 * 1/120s 精准滑块裁切、三档精度、5 连拓宽、8 连可逆黄金共鸣与质心翻滚余料内核（零外部依赖）。
 */

import {
  BLOCK_HEIGHT,
  DEBRIS_GRAVITY,
  FEVER_DECAY_SEC,
  FEVER_RAMP_UP_SEC,
  FEVER_STREAK_MIN,
  FIXED_DT,
  GREAT_EPS,
  INIT_SIZE,
  ISLAND_CONE_DEPTH,
  ISLAND_PLINTH_H,
  MILESTONE_INTERVAL,
  MIN_SLAB_SIZE,
  PALETTES,
  PERFECT_EPS,
  SQUASH_DURATION,
  SWING_SPAN,
  WIDEN_AMOUNT,
  WIDEN_STREAK_STEP,
  hexToSrgb01,
} from './constants.js';

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

/** 采样 4 套艺术建筑色带在指定层高的颜色（含相邻层细微明度韵律 ΔL，杜绝单调糊成一团） */
export function samplePaletteSrgb(paletteId, layerIdx) {
  const pal = PALETTES[paletteId] || PALETTES.terracotta;
  const stops = pal.stops;
  const cyclePos = (Math.max(0, layerIdx) * 0.22) % stops.length;
  const idx0 = Math.floor(cyclePos);
  const idx1 = (idx0 + 1) % stops.length;
  const frac = cyclePos - idx0;
  const c0 = hexToSrgb01(stops[idx0]);
  const c1 = hexToSrgb01(stops[idx1]);

  // 奇偶层施加 ±5% 微明度差，增强建筑砌块层理辨识
  const rhythm = (layerIdx % 2 === 0 ? 1.04 : 0.95);
  return [
    clamp((c0[0] + (c1[0] - c0[0]) * frac) * rhythm, 0.04, 0.96),
    clamp((c0[1] + (c1[1] - c0[1]) * frac) * rhythm, 0.04, 0.96),
    clamp((c0[2] + (c1[2] - c0[2]) * frac) * rhythm, 0.04, 0.96),
  ];
}

/** 计算指定层数的平滑滑行速率（渐进加速并设舒适上限防失控） */
export function getLayerSlideSpeed(layerIdx) {
  return Math.min(7.20, 3.35 + 3.85 * (1 - Math.exp(-Math.max(0, layerIdx) / 26)));
}

/** 创建全新空堆叠物理世界状态 */
export function createStackWorld(paletteId = 'terracotta') {
  const world = {
    phase: 'title', // 'title' | 'playing' | 'gameover'
    paletteId: PALETTES[paletteId] ? paletteId : 'terracotta',
    score: 0,
    layersCount: 0, // 不含第 0 层基座切片，表示玩家已成功堆叠层数
    perfectStreak: 0,
    maxStreak: 0,
    harmonyHeat: 0,
    feverActive: false,
    feverFactor: 0,
    shakeY: 0,
    shakeVel: 0,
    timeSec: 0,
    nextId: 1,
    layers: [],
    activeSlab: null,
    debris: [],
  };
  resetStackRun(world, world.paletteId);
  return world;
}

function spawnNextActiveSlab(world) {
  const top = world.layers[world.layers.length - 1];
  const nextLayerIdx = world.layers.length; // 1, 2, 3...
  const axis = nextLayerIdx % 2 === 1 ? 'x' : 'z';
  const anchor = axis === 'x' ? top.x : top.z;
  const startDir = nextLayerIdx % 4 <= 1 ? 1 : -1;
  const y = nextLayerIdx * BLOCK_HEIGHT + BLOCK_HEIGHT * 0.5;
  const startCoord = anchor - startDir * SWING_SPAN;

  world.activeSlab = {
    id: world.nextId++,
    layerIdx: nextLayerIdx,
    axis,
    anchor,
    dir: startDir,
    speed: getLayerSlideSpeed(nextLayerIdx),
    x: axis === 'x' ? startCoord : top.x,
    y,
    z: axis === 'z' ? startCoord : top.z,
    w: top.w,
    d: top.d,
    colorRgb: samplePaletteSrgb(world.paletteId, nextLayerIdx),
    isMonument: nextLayerIdx % MILESTONE_INTERVAL === 0,
  };
}

/** 重置一局堆叠至第 0 层基座切片就绪待落块态 */
export function resetStackRun(world, paletteId = world.paletteId) {
  world.paletteId = PALETTES[paletteId] ? paletteId : 'terracotta';
  world.phase = 'title';
  world.score = 0;
  world.layersCount = 0;
  world.perfectStreak = 0;
  world.maxStreak = 0;
  world.harmonyHeat = 0;
  world.feverActive = false;
  world.feverFactor = 0;
  world.shakeY = 0;
  world.shakeVel = 0;
  world.layers.length = 0;
  world.debris.length = 0;

  // 第 0 层基座釉陶块稳坐于云岛平台 y=0 之上
  world.layers.push({
    id: world.nextId++,
    layerIdx: 0,
    x: 0,
    y: BLOCK_HEIGHT * 0.5,
    z: 0,
    w: INIT_SIZE,
    d: INIT_SIZE,
    colorRgb: samplePaletteSrgb(world.paletteId, 0),
    isMonument: false,
    monumentLit: false,
    squashAge: -1,
    squashAmp: 0,
  });

  spawnNextActiveSlab(world);
  return world;
}

/** 生成沿切面真实质心向外翻滚坠落的刚体余料（符号恒朝外，绝不向内穿塔） */
function spawnOutwardDebris(world, axis, cutSign, cx, y, cz, w, d, colorRgb, slideSpeed) {
  const cutLen = axis === 'x' ? w : d;
  const omegaTip = clamp((3.4 * cutLen) / (cutLen * cutLen + BLOCK_HEIGHT * BLOCK_HEIGHT), 1.85, 6.20);
  const outSpd = 0.92 + 0.16 * slideSpeed;
  world.debris.push({
    id: world.nextId++,
    x: cx,
    y,
    z: cz,
    w,
    d,
    vx: axis === 'x' ? cutSign * outSpd : 0,
    vy: 0.45,
    vz: axis === 'z' ? cutSign * outSpd : 0,
    rx: 0,
    ry: 0,
    rz: 0,
    // 严格右手定则外翻：+X 侧落块绕 -Z 顺时针外翻，+Z 侧落块绕 +X 外翻
    vrx: axis === 'z' ? cutSign * omegaTip : 0,
    vry: 0,
    vrz: axis === 'x' ? -cutSign * omegaTip : 0,
    colorRgb: [colorRgb[0], colorRgb[1], colorRgb[2]],
    massRatio: clamp((w * d) / (INIT_SIZE * INIT_SIZE), 0.05, 1.0),
  });
}

/** 执行一次落块判定与精准截面裁切，向 events 推入全部结构化反馈事件 */
export function dropActiveSlab(world, events = null) {
  if (world.phase === 'gameover' || !world.activeSlab) return null;
  if (world.phase === 'title') world.phase = 'playing';

  const act = world.activeSlab;
  const top = world.layers[world.layers.length - 1];
  const axis = act.axis;
  const curPos = axis === 'x' ? act.x : act.z;
  const topPos = axis === 'x' ? top.x : top.z;
  const size = axis === 'x' ? act.w : act.d;
  const delta = curPos - topPos;
  const absDelta = Math.abs(delta);
  const overlap = size - absDelta;

  // 1. 完全踏空：整块向外翻滚坠落并切入 360° 巡礼态
  if (overlap <= MIN_SLAB_SIZE) {
    const cutSign = delta >= 0 ? 1 : -1;
    spawnOutwardDebris(world, axis, cutSign, act.x, act.y, act.z, act.w, act.d, act.colorRgb, act.speed);
    world.activeSlab = null;
    world.feverActive = false;
    world.perfectStreak = 0;
    world.harmonyHeat = 0;
    world.phase = 'gameover';
    if (events) events.push({ type: 'miss', x: act.x, y: act.y, z: act.z, massRatio: (act.w * act.d) / (INIT_SIZE * INIT_SIZE) });
    return { tier: 'MISS', overlap: 0 };
  }

  let placedX = act.x;
  let placedZ = act.z;
  let placedW = act.w;
  let placedD = act.d;
  let tier = 'NORMAL';
  let widened = false;
  let cutMassRatio = 0;

  if (absDelta <= PERFECT_EPS) {
    // 2. PERFECT：无损吸附对齐，连击与五声热度 +1
    tier = 'PERFECT';
    if (axis === 'x') placedX = top.x;
    else placedZ = top.z;

    world.perfectStreak += 1;
    world.harmonyHeat += 1;
    if (world.perfectStreak > world.maxStreak) world.maxStreak = world.perfectStreak;

    // 5 连柔光拓宽回血（优先沿当前滑行轴向外柔光拓宽，已满则回补正交轴，包络锁在云岛基底内）
    if (world.perfectStreak % WIDEN_STREAK_STEP === 0) {
      const otherAxis = axis === 'x' ? 'z' : 'x';
      const tryExpand = (targetAxis) => {
        const curSize = targetAxis === 'x' ? placedW : placedD;
        if (curSize >= INIT_SIZE - 1e-4) return false;
        const nextSize = Math.min(INIT_SIZE, curSize + WIDEN_AMOUNT);
        const halfLimit = INIT_SIZE * 0.5 - nextSize * 0.5;
        if (targetAxis === 'x') {
          placedW = nextSize;
          placedX = clamp(placedX, -halfLimit, halfLimit);
        } else {
          placedD = nextSize;
          placedZ = clamp(placedZ, -halfLimit, halfLimit);
        }
        return true;
      };
      widened = tryExpand(axis) || tryExpand(otherAxis);
    }

    if (world.perfectStreak >= FEVER_STREAK_MIN) {
      world.feverActive = true;
    }
    world.shakeVel = -2.2;
  } else {
    // 3. GREAT 或 NORMAL：按精确区间交集裁切，分离余料沿真实质心向外翻落
    tier = absDelta <= GREAT_EPS ? 'GREAT' : 'NORMAL';
    const cutSign = delta >= 0 ? 1 : -1;
    const placedCenter = topPos + delta * 0.5;
    const debrisCenter = topPos + cutSign * (size * 0.5 + absDelta * 0.5);

    if (axis === 'x') {
      placedW = overlap;
      placedX = placedCenter;
      spawnOutwardDebris(world, 'x', cutSign, debrisCenter, act.y, act.z, absDelta, act.d, act.colorRgb, act.speed);
    } else {
      placedD = overlap;
      placedZ = placedCenter;
      spawnOutwardDebris(world, 'z', cutSign, act.x, act.y, debrisCenter, act.w, absDelta, act.colorRgb, act.speed);
    }
    cutMassRatio = clamp((absDelta * (axis === 'x' ? act.d : act.w)) / (INIT_SIZE * INIT_SIZE), 0.04, 1.0);

    world.perfectStreak = 0;
    world.feverActive = false;
    // GREAT 保留 50% 连击热度缓冲，NORMAL 清零
    world.harmonyHeat = tier === 'GREAT' ? Math.floor(world.harmonyHeat * 0.5) : 0;
  }

  const monumentLit = act.isMonument && (tier === 'PERFECT' || tier === 'GREAT');
  const placedSlab = {
    id: act.id,
    layerIdx: act.layerIdx,
    x: placedX,
    y: act.y,
    z: placedZ,
    w: placedW,
    d: placedD,
    colorRgb: [act.colorRgb[0], act.colorRgb[1], act.colorRgb[2]],
    isMonument: act.isMonument,
    monumentLit,
    squashAge: 0,
    squashAmp: tier === 'PERFECT' ? 0.16 : 0.11,
  };
  world.layers.push(placedSlab);
  world.layersCount = world.layers.length - 1;

  // 次顶层叠加轻柔 0.35× 共鸣微弹
  if (world.layers.length >= 2) {
    const prev = world.layers[world.layers.length - 2];
    prev.squashAge = 0;
    prev.squashAmp = tier === 'PERFECT' ? 0.055 : 0.035;
  }

  // 计分：基础 100 + 完美连击 50*streak + 纪念层 200，黄金共鸣期间总加成 ×2
  const basePts = 100
    + (tier === 'PERFECT' ? 50 * world.perfectStreak : 0)
    + (act.isMonument ? 200 : 0);
  const gainedScore = basePts * (world.feverActive ? 2 : 1);
  world.score += gainedScore;

  if (events) {
    events.push({
      type: 'drop',
      tier,
      layerIdx: placedSlab.layerIdx,
      x: placedX,
      y: act.y,
      z: placedZ,
      w: placedW,
      d: placedD,
      streak: world.perfectStreak,
      harmonyHeat: world.harmonyHeat,
      isMonument: act.isMonument,
      monumentLit,
      widened,
      feverActive: world.feverActive,
      gainedScore,
      cutMassRatio,
    });
  }

  spawnNextActiveSlab(world);
  return { tier, overlap, widened, monumentLit, gainedScore };
}

/** 推进单个 1/120s 物理固定子步（滑块往复镜像反射、FEVER 0.6s 可逆渐变、压扁回弹与余料出屏清理） */
export function stepStackSubstep(world, dt, camFocusY = 1.0, orthoHalfH = 5.25) {
  world.timeSec += dt;

  // 1. 8 连黄金共鸣平滑进退（退场严格 0.60s 归零无残留）
  if (world.feverActive) {
    world.feverFactor = Math.min(1.0, world.feverFactor + dt / FEVER_RAMP_UP_SEC);
  } else if (world.feverFactor > 0) {
    world.feverFactor = Math.max(0.0, world.feverFactor - dt / FEVER_DECAY_SEC);
  }

  // 2. 塔体共鸣微震弹簧阻尼
  if (Math.abs(world.shakeY) > 1e-4 || Math.abs(world.shakeVel) > 1e-4) {
    const accel = -220 * world.shakeY - 18 * world.shakeVel;
    world.shakeVel += accel * dt;
    world.shakeY += world.shakeVel * dt;
  } else {
    world.shakeY = 0;
    world.shakeVel = 0;
  }

  // 3. 活跃滑块精准往复滑行（镜像折叠反射杜绝相位漂移）
  const act = world.activeSlab;
  if (act && world.phase !== 'gameover') {
    const minP = act.anchor - SWING_SPAN;
    const maxP = act.anchor + SWING_SPAN;
    let p = (act.axis === 'x' ? act.x : act.z) + act.dir * act.speed * dt;
    if (p > maxP) {
      p = 2 * maxP - p;
      act.dir = -1;
    } else if (p < minP) {
      p = 2 * minP - p;
      act.dir = 1;
    }
    p = clamp(p, minP, maxP);
    if (act.axis === 'x') act.x = p;
    else act.z = p;
  }

  // 4. 更新顶层与次顶层压扁回弹计时（老层静止零开销）
  const startIdx = Math.max(0, world.layers.length - 3);
  for (let i = startIdx; i < world.layers.length; i += 1) {
    const s = world.layers[i];
    if (s.squashAge >= 0) {
      s.squashAge += dt;
      if (s.squashAge >= SQUASH_DURATION) s.squashAge = -1;
    }
  }

  // 5. 更新质心翻滚余料并在落出视口底缘 6m 后立即移除
  const cullY = camFocusY - orthoHalfH - 6.0;
  for (let i = world.debris.length - 1; i >= 0; i -= 1) {
    const d = world.debris[i];
    d.vy -= DEBRIS_GRAVITY * dt;
    d.x += d.vx * dt;
    d.y += d.vy * dt;
    d.z += d.vz * dt;
    d.rx += d.vrx * dt;
    d.ry += d.vry * dt;
    d.rz += d.vrz * dt;
    if (d.y < cullY) {
      world.debris.splice(i, 1);
    }
  }
}

/** 实时重算全塔及当前滑块色带颜色（4 套艺术色带秒切零重建） */
export function recolorWorldLayers(world, paletteId) {
  world.paletteId = PALETTES[paletteId] ? paletteId : 'terracotta';
  for (let i = 0; i < world.layers.length; i += 1) {
    world.layers[i].colorRgb = samplePaletteSrgb(world.paletteId, world.layers[i].layerIdx);
  }
  if (world.activeSlab) {
    world.activeSlab.colorRgb = samplePaletteSrgb(world.paletteId, world.activeSlab.layerIdx);
  }
}

/** 计算倒塔 360° 巡礼相机所需的整塔包围盒纵界（含云岛岩锥底） */
export function computeShowcaseBounds(world) {
  const topY = world.layers.length * BLOCK_HEIGHT + 0.8;
  return {
    yMin: -(ISLAND_PLINTH_H + ISLAND_CONE_DEPTH),
    yMax: Math.max(2.0, topY),
  };
}

/** 确定性构筑指定层数的观赏/测试宝塔（供调试预设与离线压测共用） */
export function buildPresetTower(world, targetLayers, { paletteId = world.paletteId, slightTrim = true, feverTail = false } = {}) {
  resetStackRun(world, paletteId);
  world.phase = 'playing';
  for (let i = 1; i <= targetLayers; i += 1) {
    const act = world.activeSlab;
    const top = world.layers[world.layers.length - 1];
    let offset = 0;
    // 在前段适度引入细微雕塑缩颈，保留纪念阁完整观赏宽度并在尾段可构造 8 连 FEVER
    if (slightTrim && !feverTail && i % 7 === 3 && (act.axis === 'x' ? top.w : top.d) > 2.15) {
      offset = (i % 2 === 0 ? 1 : -1) * 0.22;
    } else if (feverTail && i <= targetLayers - 9 && i % 6 === 2 && (act.axis === 'x' ? top.w : top.d) > 2.5) {
      offset = 0.19;
    }
    if (act.axis === 'x') act.x = top.x + offset;
    else act.z = top.z + offset;
    dropActiveSlab(world, null);
  }
  if (feverTail && world.feverActive) {
    world.feverFactor = 1.0;
  }
  // 清空构造期的历史旧碎片，按需由调用方单独触发实时坠落演示
  world.debris.length = 0;
  return world;
}

/** L0 离线 6 项硬断言 60 层压力测试套件（零浏览器依赖，Node 可直跑） */
export function runStackSelfTest() {
  const report = {
    ok: true,
    layersStacked: 0,
    swingStepsVerified: 0,
    widenVerified: false,
    feverActivated: false,
    feverRevertedZero: false,
    monumentsCount: 0,
    debrisCulledClean: false,
    showcaseOk: false,
    errors: [],
  };

  const w = createStackWorld('terracotta');

  // 1. 5000 子步往复滑行边界稳定性检验
  for (let s = 0; s < 5000; s += 1) {
    stepStackSubstep(w, FIXED_DT, 1.0, 5.25);
    const act = w.activeSlab;
    const p = act.axis === 'x' ? act.x : act.z;
    if (!Number.isFinite(p) || Math.abs(p - act.anchor) > SWING_SPAN + 1e-6) {
      report.ok = false;
      report.errors.push(`Swing out of bounds at step ${s}: ${p}`);
      break;
    }
    report.swingStepsVerified += 1;
  }

  // 2. 连续 60 层堆叠：先裁切缩小，再连打 9 次 PERFECT 验证 5 连拓宽与 8 连 FEVER 及 0.6s 可逆退场
  resetStackRun(w, 'terracotta');
  const ev = [];

  // 第 1 层普通裁切（偏移 +0.50 -> 宽由 3.60 裁至 3.10）
  w.activeSlab.x = 0.50;
  dropActiveSlab(w, ev);
  if (Math.abs(w.layers[1].w - 3.10) > 1e-5 || w.debris.length !== 1 || w.debris[0].vrz >= 0) {
    report.ok = false;
    report.errors.push(`Normal trim or outward debris spin failed: w=${w.layers[1].w}`);
  }

  // 推进 200 子步验证余料自动坠落出屏清零
  for (let s = 0; s < 200; s += 1) stepStackSubstep(w, FIXED_DT, 1.0, 5.25);
  report.debrisCulledClean = w.debris.length === 0;
  if (!report.debrisCulledClean) {
    report.ok = false;
    report.errors.push(`Debris did not cull offscreen: remaining=${w.debris.length}`);
  }

  // 第 2 层 GREAT 裁切（偏移 +0.20）并继续连打 9 次 PERFECT（层 3..11）
  w.activeSlab.z = w.layers[1].z + 0.20;
  dropActiveSlab(w, ev);
  const wBeforeWiden = w.layers[2].w;
  const dBeforeWiden = w.layers[2].d;

  for (let k = 0; k < 9; k += 1) {
    const top = w.layers[w.layers.length - 1];
    if (w.activeSlab.axis === 'x') w.activeSlab.x = top.x + 0.05;
    else w.activeSlab.z = top.z - 0.05;
    const res = dropActiveSlab(w, ev);
    if (res.widened) report.widenVerified = true;
    if (w.feverActive) report.feverActivated = true;
    for (let s = 0; s < 6; s += 1) stepStackSubstep(w, FIXED_DT, top.y, 5.25);
  }
  const topAfterStreak = w.layers[w.layers.length - 1];
  const areaIncreased = (topAfterStreak.w + topAfterStreak.d) > (wBeforeWiden + dBeforeWiden) + 1e-4;
  if (!report.widenVerified || !areaIncreased || topAfterStreak.w > INIT_SIZE + 1e-6 || topAfterStreak.d > INIT_SIZE + 1e-6) {
    report.ok = false;
    report.errors.push(`5-streak widen check failed: before=(${wBeforeWiden},${dBeforeWiden}), after=(${topAfterStreak.w},${topAfterStreak.d})`);
  }
  if (!report.feverActivated || w.feverFactor <= 0.1) {
    report.ok = false;
    report.errors.push(`8-streak FEVER did not activate: active=${w.feverActive}, factor=${w.feverFactor}`);
  }

  // 一次 GREAT 触发可逆退场 + 50% harmonyHeat 保留验证
  const heatBeforeGreat = w.harmonyHeat;
  const topPreGreat = w.layers[w.layers.length - 1];
  if (w.activeSlab.axis === 'x') w.activeSlab.x = topPreGreat.x + 0.20;
  else w.activeSlab.z = topPreGreat.z + 0.20;
  dropActiveSlab(w, ev);
  if (w.harmonyHeat !== Math.floor(heatBeforeGreat * 0.5)) {
    report.ok = false;
    report.errors.push(`GREAT 50% harmonyHeat mismatch: expected ${Math.floor(heatBeforeGreat * 0.5)}, got ${w.harmonyHeat}`);
  }
  // 推进 74 子步（>0.60s）断言 feverFactor 精确归 0
  for (let s = 0; s < 74; s += 1) stepStackSubstep(w, FIXED_DT, topPreGreat.y, 5.25);
  report.feverRevertedZero = w.feverFactor === 0 && !w.feverActive;
  if (!report.feverRevertedZero) {
    report.ok = false;
    report.errors.push(`FEVER did not revert cleanly to 0: factor=${w.feverFactor}`);
  }

  // 续叠至 60 层检验里程碑与全层合法性
  while (w.layersCount < 60) {
    const top = w.layers[w.layers.length - 1];
    if (w.activeSlab.axis === 'x') w.activeSlab.x = top.x;
    else w.activeSlab.z = top.z;
    dropActiveSlab(w, ev);
  }
  report.layersStacked = w.layersCount;
  for (let i = 1; i < w.layers.length; i += 1) {
    const l = w.layers[i];
    if (l.isMonument) {
      report.monumentsCount += 1;
      if (l.layerIdx % MILESTONE_INTERVAL !== 0) {
        report.ok = false;
        report.errors.push(`Invalid monument layer ${l.layerIdx}`);
      }
    }
    if (!Number.isFinite(l.x) || !Number.isFinite(l.y) || l.w <= 0 || l.w > INIT_SIZE + 1e-6) {
      report.ok = false;
      report.errors.push(`Invalid slab at layer ${i}`);
    }
  }
  if (report.monumentsCount !== 12) {
    report.ok = false;
    report.errors.push(`Expected 12 monuments across 60 layers, got ${report.monumentsCount}`);
  }

  // 3. 踏空一击切入 gameover 并校验 360° 巡礼包围盒
  if (w.activeSlab.axis === 'x') w.activeSlab.x = w.activeSlab.anchor + SWING_SPAN;
  else w.activeSlab.z = w.activeSlab.anchor + SWING_SPAN;
  dropActiveSlab(w, ev);
  const bounds = computeShowcaseBounds(w);
  report.showcaseOk = w.phase === 'gameover' && bounds.yMin < -3.0 && bounds.yMax > 34.0;
  if (!report.showcaseOk) {
    report.ok = false;
    report.errors.push(`Showcase transition failed: phase=${w.phase}, bounds=${JSON.stringify(bounds)}`);
  }

  return report;
}
