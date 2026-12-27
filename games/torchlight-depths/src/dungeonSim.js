/**
 * L1 零外部依赖核心动作肉鸽仿真器（零 Three.js、零 DOM，支持纯 Node 多层挂机压测）
 * 职责边界：固定步长 dt 钳位（<=0.033s）的碰撞滑动、三段新月剑气、翻滚无敌帧、火把爆燃（9.5->18.0 平滑可逆回落）、
 * 35ms/55ms 打击顿帧、3 类怪物 AI（第 2 层起暗影法师可劈碎紫球）、周期地刺、自动引燃火盆、战争迷雾更新、
 * 4 项肉鸽三选一、0ms 手操夺权 / 6s 静置交还 / Tab 锁定、切层/重开零残留与 8 视角确定性场景布置。
 */
import {
  COMBAT_CFG,
  DUNGEON_DIMS,
  FOG,
  MAX_FRAME_DT,
  MONSTER_DEFS,
  SPIKE_CYCLE,
  TILE,
  UPGRADE_DEFS,
  clamp,
  createMulberry32,
  gridToWorld,
  lerp,
  lerpAngle,
  normalizeAngle,
  worldToGrid,
} from './tdConstants.js';
import { generateDungeonFloor } from './dungeonGenerator.js';
import { createAutoPlayBrain, getSpikeDanger } from './autoPlayAi.js';

const W = DUNGEON_DIMS.gridW;
const H = DUNGEON_DIMS.gridH;
const T = DUNGEON_DIMS.tileSize;
const idx = (gx, gz) => gz * W + gx;

export function createDungeonSim({ seed = 0x54443236, initialDepth = 1 } = {}) {
  let runSeed = seed >>> 0;
  let rng = createMulberry32(runSeed ^ 0x13579bdf);
  const aiBrain = createAutoPlayBrain();

  const fog = new Uint8Array(W * H);
  let pillarSet = new Set();
  let nextEntityId = 1;
  // 打击顿帧期间锁存玩家离散按键脉冲，避免 120–240Hz 吞闪避/爆燃/喝药/选卡输入
  const hitstopLatch = { attack: false, dash: false, burst: false, potion: false, pickUpgradeIdx: -1 };
  function clearHitstopLatch() {
    hitstopLatch.attack = false;
    hitstopLatch.dash = false;
    hitstopLatch.burst = false;
    hitstopLatch.potion = false;
    hitstopLatch.pickUpgradeIdx = -1;
  }

  const state = {
    depth: initialDepth,
    seed: runSeed,
    simTime: 0,
    runTime: 0,
    score: 0,
    gold: 0,
    totalKills: 0,
    maxDepthReached: initialDepth,
    killCounts: { skeleton: 0, slime: 0, mage: 0 },
    braziersLitTotal: 0,
    upgradesPickedTotal: 0,
    tacticalActionsTotal: 0,
    mode: 'auto', // 'auto' | 'manual'
    modeLock: 'dynamic', // 'dynamic' | 'auto' | 'manual'
    idleTimer: 0,
    hitstopTimer: 0,
    cameraShake: 0,
    burstBoost: 0,
    reviveTimer: 0,
    floor: null,
    fog,
    upgrades: { torch_burn: 0, wide_blade: 0, gale_dash: 0, vamp_charm: 0 },
    pendingUpgradeChoices: null,
    enemies: [],
    projectiles: [],
    drops: [],
    events: [],
    damageNumbers: [],
    hero: {
      x: 0,
      z: 0,
      vx: 0,
      vz: 0,
      speed: 0,
      facing: 0,
      hp: COMBAT_CFG.heroMaxHp,
      maxHp: COMBAT_CFG.heroMaxHp,
      stamina: COMBAT_CFG.heroMaxStamina,
      maxStamina: COMBAT_CFG.heroMaxStamina,
      potions: 2,
      potionCooldown: 0,
      dashTimer: 0,
      dashInvulnTimer: 0,
      dashCooldown: 0,
      dashDirX: 0,
      dashDirZ: 1,
      burstCooldown: 0,
      burstElapsed: 99,
      comboStep: 0,
      comboWindowTimer: 0,
      slashCooldown: 0,
      activeSlash: null,
      hurtInvulnTimer: 0,
      alive: true,
      torchRadius: DUNGEON_DIMS.torchRadiusBase,
    },
  };

  function pushEvent(ev) {
    state.events.push(ev);
  }

  function pushDamageNum(x, y, z, text, kind = 'normal') {
    state.damageNumbers.push({ x, y, z, text: String(text), kind });
  }

  /** 判断某网格坐标是否为静态阻挡（虚空、石墙、石柱） */
  function isSolidTile(gx, gz) {
    if (gx < 0 || gz < 0 || gx >= W || gz >= H) return true;
    const ci = idx(gx, gz);
    if (pillarSet.has(ci)) return true;
    const t = state.floor.tiles[ci];
    return t === TILE.VOID || t === TILE.WALL;
  }

  /** 圆形实体 vs 地牢网格与未碎木桶的平滑贴墙滑动碰撞解算 */
  function moveWithCollision(ent, dx, dz, radius, collideProps = true) {
    const resolveAxis = (nx, nz) => {
      let rx = nx;
      let rz = nz;
      const minGx = worldToGrid(rx - radius - 0.05);
      const maxGx = worldToGrid(rx + radius + 0.05);
      const minGz = worldToGrid(rz - radius - 0.05);
      const maxGz = worldToGrid(rz + radius + 0.05);

      for (let gz = minGz; gz <= maxGz; gz++) {
        for (let gx = minGx; gx <= maxGx; gx++) {
          if (!isSolidTile(gx, gz)) continue;
          const bMinX = gx * T;
          const bMaxX = bMinX + T;
          const bMinZ = gz * T;
          const bMaxZ = bMinZ + T;
          const closestX = clamp(rx, bMinX, bMaxX);
          const closestZ = clamp(rz, bMinZ, bMaxZ);
          const offX = rx - closestX;
          const offZ = rz - closestZ;
          const d2 = offX * offX + offZ * offZ;
          if (d2 < radius * radius) {
            if (d2 > 1e-8) {
              const d = Math.sqrt(d2);
              const push = radius - d;
              rx += (offX / d) * push;
              rz += (offZ / d) * push;
            } else {
              // 极端情况圆心在方格内，按最近边推出
              const left = Math.abs(rx - bMinX);
              const right = Math.abs(bMaxX - rx);
              const top = Math.abs(rz - bMinZ);
              const bot = Math.abs(bMaxZ - rz);
              const m = Math.min(left, right, top, bot);
              if (m === left) rx = bMinX - radius;
              else if (m === right) rx = bMaxX + radius;
              else if (m === top) rz = bMinZ - radius;
              else rz = bMaxZ + radius;
            }
          }
        }
      }

      if (collideProps) {
        const props = state.floor.props;
        const propR = 0.34;
        const minD = radius + propR;
        const minD2 = minD * minD;
        for (let i = 0; i < props.length; i++) {
          const p = props[i];
          if (p.broken) continue;
          const offX = rx - p.x;
          const offZ = rz - p.z;
          const d2 = offX * offX + offZ * offZ;
          if (d2 < minD2 && d2 > 1e-6) {
            const d = Math.sqrt(d2);
            const push = (minD - d) * 0.72;
            rx += (offX / d) * push;
            rz += (offZ / d) * push;
          }
        }
      }
      return [rx, rz];
    };

    // 分步防高速翻滚穿墙
    const total = Math.hypot(dx, dz);
    const subSteps = Math.max(1, Math.ceil(total / 0.32));
    const stepX = dx / subSteps;
    const stepZ = dz / subSteps;
    for (let s = 0; s < subSteps; s++) {
      const [rx, rz] = resolveAxis(ent.x + stepX, ent.z + stepZ);
      ent.x = rx;
      ent.z = rz;
    }
  }

  /** 根据勇者火把实时半径与全部已点火盆刷新战争迷雾数组 */
  function updateFogOfWar() {
    for (let i = 0; i < fog.length; i++) {
      if (fog[i] === FOG.VISIBLE) fog[i] = FOG.EXPLORED;
    }
    const revealCircle = (wx, wz, worldRadius) => {
      const tileR = Math.ceil(worldRadius / T);
      const cgx = worldToGrid(wx);
      const cgz = worldToGrid(wz);
      const r2 = worldRadius * worldRadius;
      for (let dz = -tileR; dz <= tileR; dz++) {
        const gz = cgz + dz;
        if (gz < 0 || gz >= H) continue;
        for (let dx = -tileR; dx <= tileR; dx++) {
          const gx = cgx + dx;
          if (gx < 0 || gx >= W) continue;
          const ox = gridToWorld(gx) - wx;
          const oz = gridToWorld(gz) - wz;
          if (ox * ox + oz * oz <= r2) {
            fog[idx(gx, gz)] = FOG.VISIBLE;
          }
        }
      }
    };

    revealCircle(state.hero.x, state.hero.z, state.hero.torchRadius);
    const braziers = state.floor.braziers;
    for (let i = 0; i < braziers.length; i++) {
      if (braziers[i].lit) {
        revealCircle(braziers[i].x, braziers[i].z, DUNGEON_DIMS.brazierRadius);
      }
    }
  }

  function spawnFloorEntities(floor) {
    state.enemies = [];
    state.projectiles = [];
    state.drops = [];
    const hpScale = 1 + (floor.depth - 1) * 0.16;

    for (let i = 0; i < floor.enemySpawns.length; i++) {
      const sp = floor.enemySpawns[i];
      const def = MONSTER_DEFS[sp.kind];
      const hp = Math.round(def.hp * hpScale);
      state.enemies.push({
        id: nextEntityId++,
        kind: sp.kind,
        x: sp.x,
        z: sp.z,
        vx: 0,
        vz: 0,
        speed: 0,
        facing: rng() * Math.PI * 2,
        hp,
        maxHp: hp,
        radius: def.radius,
        state: 'idle', // idle | chase | windup | attack | leap | recover
        stateTimer: 0,
        cooldown: 0.4 + rng() * 0.6,
        hitFlashTimer: 0,
        burnTimer: 0,
        burnTickAccum: 0,
        jumpY: 0,
        leapStartX: sp.x,
        leapStartZ: sp.z,
        leapTargetX: sp.x,
        leapTargetZ: sp.z,
        attackDidHit: false,
        alive: true,
      });
    }
  }

  function loadDepth(depth, floorSeedOverride) {
    state.depth = depth;
    if (depth > state.maxDepthReached) state.maxDepthReached = depth;
    const floor = generateDungeonFloor({ depth, seed: floorSeedOverride ?? runSeed });
    state.floor = floor;
    pillarSet = new Set();
    for (let i = 0; i < floor.pillars.length; i++) {
      pillarSet.add(idx(floor.pillars[i].gx, floor.pillars[i].gz));
    }
    fog.fill(FOG.UNSEEN);
    spawnFloorEntities(floor);

    state.hero.x = floor.heroSpawn.x;
    state.hero.z = floor.heroSpawn.z;
    state.hero.vx = 0;
    state.hero.vz = 0;
    state.hero.speed = 0;
    state.hero.activeSlash = null;
    state.hero.dashTimer = 0;
    state.hero.hurtInvulnTimer = 0.5;
    state.pendingUpgradeChoices = null;
    clearHitstopLatch();

    aiBrain.resetForFloor(floor, state.hero.x, state.hero.z);
    updateFogOfWar();
    pushEvent({ type: 'floorChanged', depth });
  }

  function restartRun(newSeed) {
    if (typeof newSeed === 'number') {
      runSeed = newSeed >>> 0;
      state.seed = runSeed;
    } else {
      runSeed = (runSeed + 104729) >>> 0;
      state.seed = runSeed;
    }
    rng = createMulberry32(runSeed ^ 0x13579bdf);
    state.simTime = 0;
    state.runTime = 0;
    state.score = 0;
    state.gold = 0;
    state.totalKills = 0;
    state.killCounts = { skeleton: 0, slime: 0, mage: 0 };
    state.braziersLitTotal = 0;
    state.upgradesPickedTotal = 0;
    state.tacticalActionsTotal = 0;
    state.hitstopTimer = 0;
    state.cameraShake = 0;
    state.burstBoost = 0;
    state.reviveTimer = 0;
    state.upgrades = { torch_burn: 0, wide_blade: 0, gale_dash: 0, vamp_charm: 0 };
    state.pendingUpgradeChoices = null;
    state.events = [];
    state.damageNumbers = [];
    clearHitstopLatch();

    const h = state.hero;
    h.maxHp = COMBAT_CFG.heroMaxHp;
    h.hp = h.maxHp;
    h.maxStamina = COMBAT_CFG.heroMaxStamina;
    h.stamina = h.maxStamina;
    h.potions = 2;
    h.potionCooldown = 0;
    h.dashTimer = 0;
    h.dashInvulnTimer = 0;
    h.dashCooldown = 0;
    h.burstCooldown = 0;
    h.burstElapsed = 99;
    h.comboStep = 0;
    h.comboWindowTimer = 0;
    h.slashCooldown = 0;
    h.activeSlash = null;
    h.hurtInvulnTimer = 0;
    h.alive = true;
    h.torchRadius = DUNGEON_DIMS.torchRadiusBase;

    loadDepth(1, runSeed);
  }

  /** 应用三选一肉鸽强化词条 */
  function selectUpgrade(index) {
    if (!state.pendingUpgradeChoices) return false;
    const card = state.pendingUpgradeChoices[index];
    if (!card) return false;
    state.upgrades[card.id] = (state.upgrades[card.id] || 0) + 1;
    state.upgradesPickedTotal += 1;
    if (card.id === 'vamp_charm') {
      state.hero.maxHp += 25;
      state.hero.hp = Math.min(state.hero.maxHp, state.hero.hp + 30);
      pushDamageNum(state.hero.x, 1.5, state.hero.z, '+30 HP', 'heal');
    }
    state.pendingUpgradeChoices = null;
    state.score += 150;
    pushEvent({ type: 'upgradePick', id: card.id, name: card.name });
    return true;
  }

  /** 触发三选一肉鸽强化面板（按已有词条随机抽取 3 项不重复卡片） */
  function openUpgradeOffer() {
    const pool = [...UPGRADE_DEFS];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = pool[i];
      pool[i] = pool[j];
      pool[j] = tmp;
    }
    state.pendingUpgradeChoices = pool.slice(0, 3);
    pushEvent({ type: 'upgradeOpen' });
  }

  function damageEnemy(enemy, amount, knockX, knockZ, isCrit = false, applyBurn = false) {
    if (!enemy.alive) return;
    const dmg = Math.max(1, Math.round(amount));
    enemy.hp -= dmg;
    enemy.hitFlashTimer = 0.14;
    if (applyBurn) enemy.burnTimer = Math.max(enemy.burnTimer, 3.0);
    moveWithCollision(enemy, knockX, knockZ, enemy.radius, true);

    pushEvent({ type: isCrit ? 'crit' : 'hit', enemyKind: enemy.kind, x: enemy.x, z: enemy.z, damage: dmg });
    pushDamageNum(enemy.x, 1.35, enemy.z, isCrit ? `${dmg}!` : `${dmg}`, isCrit ? 'crit' : 'normal');

    if (enemy.hp <= 0) {
      enemy.alive = false;
      const def = MONSTER_DEFS[enemy.kind];
      state.totalKills += 1;
      state.killCounts[enemy.kind] = (state.killCounts[enemy.kind] || 0) + 1;
      state.score += def.score;
      const goldVal = def.goldMin + Math.floor(rng() * (def.goldMax - def.goldMin + 1));
      state.drops.push({
        id: nextEntityId++,
        kind: 'gold',
        x: enemy.x,
        z: enemy.z,
        value: goldVal,
        collected: false,
      });
      if (rng() < 0.24) {
        state.drops.push({
          id: nextEntityId++,
          kind: 'potion',
          x: enemy.x + (rng() - 0.5) * 0.55,
          z: enemy.z + (rng() - 0.5) * 0.55,
          value: 1,
          collected: false,
        });
      }
      if (state.upgrades.vamp_charm > 0) {
        const heal = 10 * state.upgrades.vamp_charm;
        state.hero.hp = Math.min(state.hero.maxHp, state.hero.hp + heal);
        state.hero.stamina = Math.min(state.hero.maxStamina, state.hero.stamina + 16);
        pushDamageNum(state.hero.x, 1.55, state.hero.z, `+${heal}`, 'heal');
      }
      pushEvent({ type: 'kill', enemyKind: enemy.kind, x: enemy.x, z: enemy.z });
    }
  }

  function damageHero(amount, srcX, srcZ) {
    const h = state.hero;
    if (!h.alive || h.dashInvulnTimer > 0 || h.hurtInvulnTimer > 0) return;
    const dmg = Math.max(1, Math.round(amount));
    h.hp = Math.max(0, h.hp - dmg);
    h.hurtInvulnTimer = 0.45;
    state.cameraShake = Math.max(state.cameraShake, 0.55);
    const kx = h.x - srcX;
    const kz = h.z - srcZ;
    const len = Math.hypot(kx, kz) || 1;
    moveWithCollision(h, (kx / len) * 0.42, (kz / len) * 0.42, DUNGEON_DIMS.heroRadius, true);
    pushEvent({ type: 'heroHit', x: h.x, z: h.z, damage: dmg });
    pushDamageNum(h.x, 1.6, h.z, `-${dmg}`, 'heroHit');

    if (h.hp <= 0) {
      h.alive = false;
      state.reviveTimer = 2.4;
      pushEvent({
        type: 'heroDefeat',
        score: state.score,
        depth: state.depth,
        kills: state.totalKills,
        gold: state.gold,
      });
    }
  }

  function startSlash(aimAngle) {
    const h = state.hero;
    if (h.slashCooldown > 0 || h.dashTimer > 0) return;
    const stageIdx = h.comboWindowTimer > 0 ? h.comboStep % 3 : 0;
    const spec = COMBAT_CFG.slashStages[stageIdx];
    const bladeScale = 1 + (state.upgrades.wide_blade || 0) * 0.22;
    const dmgScale = 1 + (state.upgrades.wide_blade || 0) * 0.25;

    h.facing = aimAngle;
    h.activeSlash = {
      stage: stageIdx + 1,
      duration: spec.duration,
      timer: spec.duration,
      arcRad: spec.arcRad,
      range: spec.range * bladeScale,
      damage: spec.damage * dmgScale,
      knockback: spec.knockback,
      tiltRad: spec.tiltRad,
      dirSign: spec.dirSign,
      facing: aimAngle,
      hitIds: new Set(),
    };
    h.comboStep = (stageIdx + 1) % 3;
    h.comboWindowTimer = COMBAT_CFG.comboWindowSec;
    h.slashCooldown = spec.duration + 0.06;
    pushEvent({ type: 'slash', stage: stageIdx + 1, x: h.x, z: h.z });
  }

  function triggerDash(dirX, dirZ) {
    const h = state.hero;
    const costScale = Math.pow(0.65, state.upgrades.gale_dash || 0);
    const cdScale = Math.pow(0.7, state.upgrades.gale_dash || 0);
    const cost = COMBAT_CFG.dashStaminaCost * costScale;
    if (h.dashCooldown > 0 || h.dashTimer > 0 || h.stamina < cost) return false;
    const len = Math.hypot(dirX, dirZ);
    const dx = len > 0.05 ? dirX / len : Math.sin(h.facing);
    const dz = len > 0.05 ? dirZ / len : Math.cos(h.facing);
    h.stamina -= cost;
    h.dashDirX = dx;
    h.dashDirZ = dz;
    h.facing = Math.atan2(dx, dz);
    h.dashTimer = COMBAT_CFG.dashDuration;
    h.dashInvulnTimer = COMBAT_CFG.dashInvulnDuration;
    h.dashCooldown = COMBAT_CFG.dashCooldown * cdScale;
    h.activeSlash = null;
    state.tacticalActionsTotal += 1;
    pushEvent({ type: 'dash', x: h.x, z: h.z });
    return true;
  }

  function triggerTorchBurst() {
    const h = state.hero;
    if (h.burstCooldown > 0) return false;
    h.burstCooldown = COMBAT_CFG.burstCooldown;
    h.burstElapsed = 0;
    state.cameraShake = Math.max(state.cameraShake, 0.85);
    state.tacticalActionsTotal += 1;

    const r = COMBAT_CFG.burstRadius + (state.upgrades.torch_burn || 0) * 1.2;
    const dmg = COMBAT_CFG.burstDamage * (1 + (state.upgrades.torch_burn || 0) * 0.3);
    for (let i = 0; i < state.enemies.length; i++) {
      const e = state.enemies[i];
      if (!e.alive) continue;
      const dx = e.x - h.x;
      const dz = e.z - h.z;
      const d = Math.hypot(dx, dz);
      if (d <= r) {
        const inv = 1 / Math.max(0.1, d);
        damageEnemy(e, dmg, dx * inv * 1.45, dz * inv * 1.45, true, true);
      }
    }
    // 爆燃冲击波顺带震碎周围木桶与暗影紫球
    for (let i = 0; i < state.floor.props.length; i++) {
      const p = state.floor.props[i];
      if (p.broken) continue;
      if (Math.hypot(p.x - h.x, p.z - h.z) <= r * 0.8) {
        breakProp(p);
      }
    }
    for (let i = 0; i < state.projectiles.length; i++) {
      const pr = state.projectiles[i];
      if (!pr.alive) continue;
      if (Math.hypot(pr.x - h.x, pr.z - h.z) <= r) {
        pr.alive = false;
        pushEvent({ type: 'orbBreak', x: pr.x, z: pr.z });
      }
    }
    // 爆燃同时引燃范围内所有铁火盆
    for (let i = 0; i < state.floor.braziers.length; i++) {
      const b = state.floor.braziers[i];
      if (!b.lit && Math.hypot(b.x - h.x, b.z - h.z) <= r + 1.5) {
        b.lit = true;
        state.braziersLitTotal += 1;
        state.score += 60;
        pushEvent({ type: 'brazierLit', x: b.x, z: b.z });
      }
    }

    pushEvent({ type: 'burst', x: h.x, z: h.z });
    return true;
  }

  function drinkPotion() {
    const h = state.hero;
    if (h.potions <= 0 || h.potionCooldown > 0 || h.hp >= h.maxHp) return false;
    h.potions -= 1;
    h.potionCooldown = COMBAT_CFG.potionCooldown;
    const before = h.hp;
    h.hp = Math.min(h.maxHp, h.hp + COMBAT_CFG.potionHeal);
    pushEvent({ type: 'potion', x: h.x, z: h.z, heal: h.hp - before });
    pushDamageNum(h.x, 1.55, h.z, `+${Math.round(h.hp - before)}`, 'heal');
    return true;
  }

  function breakProp(prop) {
    if (prop.broken) return;
    prop.broken = true;
    state.score += 25;
    pushEvent({ type: 'propBreak', x: prop.x, z: prop.z, kind: prop.kind });
    if (rng() < 0.58) {
      state.drops.push({
        id: nextEntityId++,
        kind: rng() < 0.22 ? 'potion' : 'gold',
        x: prop.x,
        z: prop.z,
        value: 8 + Math.floor(rng() * 10),
        collected: false,
      });
    }
  }

  /** 按当前 burstElapsed 计算平滑可逆爆燃包络（攻击 0.12s -> 保持 0.62s -> 指数平滑回落至 0） */
  function evaluateBurstCurve(elapsed) {
    if (elapsed < 0 || elapsed > 12) return 0;
    const atk = COMBAT_CFG.burstAttackSec;
    const hold = COMBAT_CFG.burstHoldSec;
    if (elapsed < atk) {
      const u = elapsed / atk;
      return 1 - Math.pow(1 - u, 3);
    }
    if (elapsed < atk + hold) {
      return 1.0;
    }
    const decayT = elapsed - (atk + hold);
    const val = Math.exp(-decayT / COMBAT_CFG.burstDecayTau);
    return val < 0.004 ? 0 : val;
  }

  function updateActiveSlash() {
    const h = state.hero;
    const sl = h.activeSlash;
    if (!sl) return;
    const halfArc = sl.arcRad * 0.52;
    const critChance = sl.stage === 3 ? 0.55 : 0.15 + (state.upgrades.wide_blade || 0) * 0.12;
    const applyBurn = (state.upgrades.torch_burn || 0) > 0;
    let didHitAny = false;

    for (let i = 0; i < state.enemies.length; i++) {
      const e = state.enemies[i];
      if (!e.alive || sl.hitIds.has(e.id)) continue;
      const dx = e.x - h.x;
      const dz = e.z - h.z;
      const d = Math.hypot(dx, dz);
      if (d > sl.range + e.radius) continue;
      const angDiff = Math.abs(normalizeAngle(Math.atan2(dx, dz) - sl.facing));
      if (sl.arcRad >= Math.PI * 1.55 || angDiff <= halfArc) {
        sl.hitIds.add(e.id);
        const isCrit = rng() < critChance;
        const inv = 1 / Math.max(0.1, d);
        damageEnemy(
          e,
          sl.damage * (isCrit ? 1.45 : 1.0),
          dx * inv * sl.knockback * 0.11,
          dz * inv * sl.knockback * 0.11,
          isCrit,
          applyBurn,
        );
        didHitAny = true;
      }
    }

    // 剑气劈碎木桶/陶罐
    for (let i = 0; i < state.floor.props.length; i++) {
      const p = state.floor.props[i];
      if (p.broken) continue;
      const dx = p.x - h.x;
      const dz = p.z - h.z;
      const d = Math.hypot(dx, dz);
      if (d > sl.range + 0.35) continue;
      const angDiff = Math.abs(normalizeAngle(Math.atan2(dx, dz) - sl.facing));
      if (sl.arcRad >= Math.PI * 1.55 || angDiff <= halfArc) {
        breakProp(p);
      }
    }

    // 剑气可劈碎飞行中的暗影紫球
    for (let i = 0; i < state.projectiles.length; i++) {
      const pr = state.projectiles[i];
      if (!pr.alive) continue;
      const dx = pr.x - h.x;
      const dz = pr.z - h.z;
      const d = Math.hypot(dx, dz);
      if (d > sl.range + pr.radius + 0.25) continue;
      const angDiff = Math.abs(normalizeAngle(Math.atan2(dx, dz) - sl.facing));
      if (sl.arcRad >= Math.PI * 1.55 || angDiff <= halfArc) {
        pr.alive = false;
        state.score += 35;
        pushEvent({ type: 'orbBreak', x: pr.x, z: pr.z });
      }
    }

    if (didHitAny) {
      state.hitstopTimer = Math.max(state.hitstopTimer, sl.stage === 3 ? COMBAT_CFG.combo3HitstopSec : COMBAT_CFG.hitstopSec);
      state.cameraShake = Math.max(state.cameraShake, sl.stage === 3 ? 0.5 : 0.26);
    }
  }

  function updateEnemies(dt) {
    const h = state.hero;
    for (let i = 0; i < state.enemies.length; i++) {
      const e = state.enemies[i];
      if (!e.alive) continue;
      const def = MONSTER_DEFS[e.kind];
      e.hitFlashTimer = Math.max(0, e.hitFlashTimer - dt);
      e.cooldown = Math.max(0, e.cooldown - dt);

      // 圣油灼焰持续灼烧跳字
      if (e.burnTimer > 0) {
        e.burnTimer -= dt;
        e.burnTickAccum += dt;
        if (e.burnTickAccum >= 0.6) {
          e.burnTickAccum = 0;
          damageEnemy(e, 7 * Math.max(1, state.upgrades.torch_burn || 1), 0, 0, false, false);
          if (!e.alive) continue;
        }
      }

      const dx = h.x - e.x;
      const dz = h.z - e.z;
      const dist = Math.hypot(dx, dz);
      const angToHero = Math.atan2(dx, dz);
      e.speed = 0;
      e.jumpY = 0;

      if (e.kind === 'skeleton') {
        if (e.state === 'windup') {
          e.facing = lerpAngle(e.facing, angToHero, 0.14);
          e.stateTimer -= dt;
          if (e.stateTimer <= 0) {
            e.state = 'attack';
            e.stateTimer = 0.18;
            e.attackDidHit = false;
          }
        } else if (e.state === 'attack') {
          e.stateTimer -= dt;
          if (!e.attackDidHit && dist <= def.attackRange + 0.45) {
            e.attackDidHit = true;
            damageHero(def.damage, e.x, e.z);
          }
          if (e.stateTimer <= 0) {
            e.state = 'recover';
            e.stateTimer = def.recoverSec;
          }
        } else if (e.state === 'recover') {
          e.stateTimer -= dt;
          if (e.stateTimer <= 0) e.state = 'chase';
        } else {
          if (dist <= def.aggroRange && h.alive) {
            e.facing = lerpAngle(e.facing, angToHero, 0.18);
            if (dist <= def.attackRange && e.cooldown <= 0) {
              e.state = 'windup';
              e.stateTimer = def.windupSec;
              e.cooldown = 1.1;
            } else if (dist > 1.25) {
              const step = def.speed * dt;
              moveWithCollision(e, (dx / dist) * step, (dz / dist) * step, e.radius, true);
              e.speed = def.speed;
            }
          }
        }
      } else if (e.kind === 'slime') {
        if (e.state === 'windup') {
          e.facing = angToHero;
          e.stateTimer -= dt;
          if (e.stateTimer <= 0) {
            e.state = 'leap';
            e.stateTimer = def.leapSec;
            e.leapStartX = e.x;
            e.leapStartZ = e.z;
            const leapDist = Math.min(3.4, dist + 0.4);
            e.leapTargetX = e.x + (dx / Math.max(0.1, dist)) * leapDist;
            e.leapTargetZ = e.z + (dz / Math.max(0.1, dist)) * leapDist;
            e.attackDidHit = false;
          }
        } else if (e.state === 'leap') {
          e.stateTimer -= dt;
          const u = clamp(1 - e.stateTimer / def.leapSec, 0, 1);
          const tx = lerp(e.leapStartX, e.leapTargetX, u);
          const tz = lerp(e.leapStartZ, e.leapTargetZ, u);
          moveWithCollision(e, tx - e.x, tz - e.z, e.radius, true);
          e.jumpY = Math.sin(u * Math.PI) * 0.92;
          if (!e.attackDidHit && Math.hypot(h.x - e.x, h.z - e.z) <= e.radius + DUNGEON_DIMS.heroRadius + 0.35) {
            e.attackDidHit = true;
            damageHero(def.damage, e.x, e.z);
          }
          if (e.stateTimer <= 0) {
            e.state = 'recover';
            e.stateTimer = def.recoverSec;
            e.jumpY = 0;
          }
        } else if (e.state === 'recover') {
          e.stateTimer -= dt;
          if (e.stateTimer <= 0) e.state = 'chase';
        } else if (dist <= def.aggroRange && h.alive) {
          e.facing = lerpAngle(e.facing, angToHero, 0.16);
          if (dist <= def.attackRange && e.cooldown <= 0) {
            e.state = 'windup';
            e.stateTimer = def.windupSec;
            e.cooldown = 1.4;
          } else {
            const step = def.speed * dt;
            moveWithCollision(e, (dx / dist) * step, (dz / dist) * step, e.radius, true);
            e.speed = def.speed;
          }
        }
      } else if (e.kind === 'mage') {
        if (e.state === 'windup') {
          e.facing = lerpAngle(e.facing, angToHero, 0.15);
          e.stateTimer -= dt;
          if (e.stateTimer <= 0) {
            // 发射 1 或 3 发扇形缓慢发光紫球弹幕
            const spread = state.depth >= 3 ? [-0.24, 0, 0.24] : [0];
            for (const off of spread) {
              if (state.projectiles.length >= 18) break;
              const a = angToHero + off;
              state.projectiles.push({
                id: nextEntityId++,
                x: e.x + Math.sin(a) * 0.55,
                z: e.z + Math.cos(a) * 0.55,
                vx: Math.sin(a) * def.orbSpeed,
                vz: Math.cos(a) * def.orbSpeed,
                radius: def.orbRadius,
                life: 4.5,
                alive: true,
              });
            }
            e.state = 'recover';
            e.stateTimer = def.recoverSec;
          }
        } else if (e.state === 'recover') {
          e.stateTimer -= dt;
          if (e.stateTimer <= 0) e.state = 'chase';
        } else if (dist <= def.aggroRange && h.alive) {
          e.facing = lerpAngle(e.facing, angToHero, 0.16);
          if (dist < def.preferredDist - 1.5) {
            const step = def.speed * 0.85 * dt;
            moveWithCollision(e, (-dx / dist) * step, (-dz / dist) * step, e.radius, true);
            e.speed = def.speed * 0.85;
          } else if (dist > def.preferredDist + 1.5) {
            const step = def.speed * dt;
            moveWithCollision(e, (dx / dist) * step, (dz / dist) * step, e.radius, true);
            e.speed = def.speed;
          }
          if (dist <= def.attackRange && e.cooldown <= 0) {
            e.state = 'windup';
            e.stateTimer = def.windupSec;
            e.cooldown = 1.9;
          }
        }
      }
    }
  }

  function updateProjectiles(dt) {
    const h = state.hero;
    for (let i = state.projectiles.length - 1; i >= 0; i--) {
      const pr = state.projectiles[i];
      if (!pr.alive) {
        state.projectiles.splice(i, 1);
        continue;
      }
      pr.life -= dt;
      pr.x += pr.vx * dt;
      pr.z += pr.vz * dt;
      if (pr.life <= 0 || isSolidTile(worldToGrid(pr.x), worldToGrid(pr.z))) {
        pr.alive = false;
        state.projectiles.splice(i, 1);
        continue;
      }
      if (h.alive && Math.hypot(h.x - pr.x, h.z - pr.z) <= pr.radius + DUNGEON_DIMS.heroRadius) {
        if (h.dashInvulnTimer <= 0) {
          damageHero(MONSTER_DEFS.mage.damage, pr.x, pr.z);
          pr.alive = false;
          state.projectiles.splice(i, 1);
        }
      }
    }
  }

  function updateWorldInteractions() {
    const h = state.hero;
    const floor = state.floor;

    // 1. 途经墙面铁火盆自动引燃并永久照亮安全视野
    for (let i = 0; i < floor.braziers.length; i++) {
      const b = floor.braziers[i];
      if (b.lit) continue;
      if (Math.hypot(b.x - h.x, b.z - h.z) <= 2.65) {
        b.lit = true;
        state.braziersLitTotal += 1;
        state.score += 60;
        pushEvent({ type: 'brazierLit', x: b.x, z: b.z });
      }
    }

    // 2. 靠近金边宝箱自动开启并弹出三选一肉鸽强化浮卡
    for (let i = 0; i < floor.chests.length; i++) {
      const ch = floor.chests[i];
      if (ch.opened) continue;
      if (Math.hypot(ch.x - h.x, ch.z - h.z) <= 1.55) {
        ch.opened = true;
        state.gold += 35;
        state.score += 180;
        pushEvent({ type: 'chestOpen', x: ch.x, z: ch.z });
        pushDamageNum(ch.x, 1.4, ch.z, '+35G', 'gold');
        if (!state.pendingUpgradeChoices) {
          openUpgradeOffer();
        }
      }
    }

    // 3. 自动吸附拾取金币与生命药水
    for (let i = state.drops.length - 1; i >= 0; i--) {
      const dr = state.drops[i];
      if (dr.collected) {
        state.drops.splice(i, 1);
        continue;
      }
      const d = Math.hypot(dr.x - h.x, dr.z - h.z);
      if (d < 1.35) {
        dr.collected = true;
        if (dr.kind === 'gold') {
          state.gold += dr.value;
          state.score += dr.value * 3;
          pushDamageNum(dr.x, 1.1, dr.z, `+${dr.value}G`, 'gold');
        } else {
          h.potions = Math.min(5, h.potions + 1);
          pushDamageNum(dr.x, 1.1, dr.z, '+1 药水', 'heal');
        }
        state.drops.splice(i, 1);
      }
    }

    // 4. 周期金属地刺碰撞判定
    for (let i = 0; i < floor.spikes.length; i++) {
      const sp = floor.spikes[i];
      const danger = getSpikeDanger(sp, state.simTime);
      if (danger === 2 && Math.hypot(sp.x - h.x, sp.z - h.z) <= 0.92) {
        damageHero(SPIKE_CYCLE.damage, sp.x, sp.z);
      }
    }

    // 5. 踏入螺旋阶梯光柱下潜至更深一层（切层全状态复位 + 奖励回血）
    if (h.alive && !state.pendingUpgradeChoices) {
      const ds = Math.hypot(floor.stairs.x - h.x, floor.stairs.z - h.z);
      if (ds <= 1.05) {
        state.score += 350;
        h.hp = Math.min(h.maxHp, h.hp + 20);
        pushEvent({ type: 'descend', fromDepth: state.depth, toDepth: state.depth + 1 });
        loadDepth(state.depth + 1);
      }
    }
  }

  /** 切换模式锁定（Tab 键：动态夺权交还 <-> 锁定手动 <-> 锁定 AI） */
  function cycleModeLock() {
    if (state.modeLock === 'dynamic') {
      state.modeLock = 'manual';
      state.mode = 'manual';
    } else if (state.modeLock === 'manual') {
      state.modeLock = 'auto';
      state.mode = 'auto';
    } else {
      state.modeLock = 'dynamic';
      state.mode = 'auto';
    }
    state.idleTimer = 0;
    pushEvent({ type: 'modeChange', mode: state.mode, modeLock: state.modeLock });
  }

  /** 单步推进核心仿真（严格钳位 dt <= 0.033s，兼容 60–240Hz） */
  function step(rawDt, manualInput = null) {
    state.events = [];
    state.damageNumbers = [];
    const dt = clamp(Number.isFinite(rawDt) ? rawDt : 0, 0, MAX_FRAME_DT);
    if (dt <= 0) return state;

    state.simTime += dt;
    state.runTime += dt;
    state.cameraShake = Math.max(0, state.cameraShake - dt * 2.8);

    // 阵亡后自动重生新局（保证 Zero-Player 演示永不断流）
    if (!state.hero.alive) {
      state.reviveTimer -= dt;
      if (state.reviveTimer <= 0) {
        restartRun();
      }
      return state;
    }

    // 0ms 手动夺权与 6s 静置交还 AI
    const hasManualAction =
      manualInput &&
      (Math.abs(manualInput.moveX || 0) > 0.05 ||
        Math.abs(manualInput.moveZ || 0) > 0.05 ||
        manualInput.attack ||
        manualInput.dash ||
        manualInput.burst ||
        manualInput.potion ||
        (typeof manualInput.pickUpgradeIdx === 'number' && manualInput.pickUpgradeIdx >= 0));

    if (hasManualAction && state.modeLock !== 'auto') {
      const prev = state.mode;
      state.mode = 'manual';
      state.idleTimer = 0;
      if (prev !== 'manual') {
        pushEvent({ type: 'modeChange', mode: 'manual', modeLock: state.modeLock });
      }
    } else if (state.mode === 'manual' && state.modeLock === 'dynamic') {
      state.idleTimer += dt;
      if (state.idleTimer >= COMBAT_CFG.idleHandbackSec) {
        state.mode = 'auto';
        state.idleTimer = 0;
        pushEvent({ type: 'modeChange', mode: 'auto', modeLock: state.modeLock });
      }
    }

    // 35ms/55ms 精准打击顿帧（期间锁存玩家离散输入脉冲，顿帧结束首帧合并执行防吞键）
    if (state.hitstopTimer > 0) {
      if (manualInput) {
        if (manualInput.attack) hitstopLatch.attack = true;
        if (manualInput.dash) hitstopLatch.dash = true;
        if (manualInput.burst) hitstopLatch.burst = true;
        if (manualInput.potion) hitstopLatch.potion = true;
        if (typeof manualInput.pickUpgradeIdx === 'number' && manualInput.pickUpgradeIdx >= 0) {
          hitstopLatch.pickUpgradeIdx = manualInput.pickUpgradeIdx;
        }
      }
      state.hitstopTimer = Math.max(0, state.hitstopTimer - dt);
      return state;
    }

    const h = state.hero;
    h.potionCooldown = Math.max(0, h.potionCooldown - dt);
    h.dashCooldown = Math.max(0, h.dashCooldown - dt);
    h.dashInvulnTimer = Math.max(0, h.dashInvulnTimer - dt);
    h.burstCooldown = Math.max(0, h.burstCooldown - dt);
    h.slashCooldown = Math.max(0, h.slashCooldown - dt);
    h.comboWindowTimer = Math.max(0, h.comboWindowTimer - dt);
    h.hurtInvulnTimer = Math.max(0, h.hurtInvulnTimer - dt);
    h.stamina = Math.min(h.maxStamina, h.stamina + COMBAT_CFG.staminaRegenPerSec * dt);

    // 火把爆燃平滑可逆包络（半径 9.5 -> 18.0 -> 9.5）
    if (h.burstElapsed < 14) {
      h.burstElapsed += dt;
    }
    state.burstBoost = evaluateBurstCurve(h.burstElapsed);
    const upgradeTorch = (state.upgrades.torch_burn || 0) * 2.2;
    h.torchRadius = lerp(DUNGEON_DIMS.torchRadiusBase + upgradeTorch, DUNGEON_DIMS.torchRadiusBurst + upgradeTorch, state.burstBoost);

    // 决策来源：手动模式直通并合并顿帧锁存输入，Auto-Play 模式由 A* 大脑驱动
    const latchedPick = hitstopLatch.pickUpgradeIdx;
    const cmd =
      state.mode === 'manual'
        ? {
            moveX: manualInput?.moveX || 0,
            moveZ: manualInput?.moveZ || 0,
            aimAngle: typeof manualInput?.aimAngle === 'number' ? manualInput.aimAngle : h.facing,
            attack: Boolean(manualInput?.attack || hitstopLatch.attack),
            dash: Boolean(manualInput?.dash || hitstopLatch.dash),
            burst: Boolean(manualInput?.burst || hitstopLatch.burst),
            potion: Boolean(manualInput?.potion || hitstopLatch.potion),
            pickUpgradeIdx:
              typeof manualInput?.pickUpgradeIdx === 'number' && manualInput.pickUpgradeIdx >= 0
                ? manualInput.pickUpgradeIdx
                : latchedPick,
          }
        : aiBrain.decide(state, dt);
    clearHitstopLatch();

    if (state.pendingUpgradeChoices) {
      if (cmd.pickUpgradeIdx >= 0) {
        selectUpgrade(cmd.pickUpgradeIdx);
      }
      return state;
    }

    if (cmd.potion) drinkPotion();
    if (cmd.burst) triggerTorchBurst();
    if (cmd.dash) triggerDash(cmd.moveX, cmd.moveZ);
    if (cmd.attack) startSlash(cmd.aimAngle);

    // 勇者位移（翻滚冲刺或常态八向移动）
    const prevX = h.x;
    const prevZ = h.z;
    if (h.dashTimer > 0) {
      h.dashTimer = Math.max(0, h.dashTimer - dt);
      const stepDist = COMBAT_CFG.dashSpeed * dt;
      moveWithCollision(h, h.dashDirX * stepDist, h.dashDirZ * stepDist, DUNGEON_DIMS.heroRadius, true);
    } else {
      const mLen = Math.hypot(cmd.moveX, cmd.moveZ);
      if (mLen > 0.05) {
        const moveScale = 1 + (state.upgrades.gale_dash || 0) * 0.14;
        const spd = COMBAT_CFG.heroMoveSpeed * moveScale * Math.min(1, mLen);
        const nx = cmd.moveX / mLen;
        const nz = cmd.moveZ / mLen;
        moveWithCollision(h, nx * spd * dt, nz * spd * dt, DUNGEON_DIMS.heroRadius, true);
      }
      if (!h.activeSlash) {
        h.facing = lerpAngle(h.facing, cmd.aimAngle, clamp(dt * 16, 0, 1));
      }
    }
    h.vx = (h.x - prevX) / dt;
    h.vz = (h.z - prevZ) / dt;
    h.speed = Math.hypot(h.vx, h.vz);

    // 推进三段新月剑气命中判定
    if (h.activeSlash) {
      updateActiveSlash();
      h.activeSlash.timer -= dt;
      if (h.activeSlash.timer <= 0) {
        h.activeSlash = null;
      }
    }

    updateEnemies(dt);
    updateProjectiles(dt);
    updateWorldInteractions();
    updateFogOfWar();
    return state;
  }

  /** 为 8 视角自动化验图提供确定性、真实物理场景状态布置 */
  function forceSetupScenario(preset) {
    state.events = [];
    state.damageNumbers = [];
    const h = state.hero;

    if (preset === 'v1_autoplay_explore') {
      restartRun(0x54443236);
      state.modeLock = 'dynamic';
      state.mode = 'auto';
      return state;
    }

    if (preset === 'v2_torch_shadow_skeleton_slime') {
      restartRun(0x54443236);
      state.modeLock = 'manual';
      state.mode = 'manual';
      const r0 = state.floor.rooms[0];
      h.x = gridToWorld(r0.cx);
      h.z = gridToWorld(r0.cz);
      h.facing = 0.65;
      h.burstElapsed = 99;
      state.burstBoost = 0;
      h.torchRadius = DUNGEON_DIMS.torchRadiusBase;
      // 布置 1 名骷髅剑士 + 1 只荧光史莱姆位于火光外缘形成幽绿双眸与荧光核暗部明暗对比
      state.enemies = [
        {
          id: 901,
          kind: 'skeleton',
          x: h.x - 3.6,
          z: h.z - 2.6,
          vx: 0,
          vz: 0,
          speed: 0,
          facing: Math.atan2(3.6, 2.6),
          hp: 58,
          maxHp: 58,
          radius: 0.44,
          state: 'windup',
          stateTimer: 0.35,
          cooldown: 0,
          hitFlashTimer: 0,
          burnTimer: 0,
          burnTickAccum: 0,
          jumpY: 0,
          alive: true,
        },
        {
          id: 902,
          kind: 'slime',
          x: h.x + 3.4,
          z: h.z - 2.4,
          vx: 0,
          vz: 0,
          speed: 0,
          facing: Math.atan2(-3.4, 2.4),
          hp: 46,
          maxHp: 46,
          radius: 0.46,
          state: 'idle',
          stateTimer: 0,
          cooldown: 0,
          hitFlashTimer: 0,
          burnTimer: 0,
          burnTickAccum: 0,
          jumpY: 0,
          alive: true,
        },
        {
          id: 903,
          kind: 'skeleton',
          x: h.x - 1.2,
          z: h.z - 4.4,
          vx: 0,
          vz: 0,
          speed: 0,
          facing: 0.25,
          hp: 58,
          maxHp: 58,
          radius: 0.44,
          state: 'idle',
          stateTimer: 0,
          cooldown: 0,
          hitFlashTimer: 0,
          burnTimer: 0,
          burnTickAccum: 0,
          jumpY: 0,
          alive: true,
        },
      ];
      // 将暖金宝箱摆于贴墙缘避开中央战斗椭圆，并放一块红光预警地刺展示 4 类暗处微光
      if (state.floor.chests[0]) {
        state.floor.chests[0].x = gridToWorld(r0.gx + r0.gw - 1) - 0.15;
        state.floor.chests[0].z = gridToWorld(r0.gz + 1);
        state.floor.chests[0].opened = false;
      }
      if (state.floor.spikes[0]) {
        state.floor.spikes[0].x = h.x - 2.9;
        state.floor.spikes[0].z = h.z + 1.9;
        state.floor.spikes[0].phaseOffset = SPIKE_CYCLE.warnStart + 0.45 - (state.simTime % SPIKE_CYCLE.period);
      }
      updateFogOfWar();
      return state;
    }

    if (preset === 'v3_lit_brazier_chiaroscuro') {
      forceSetupScenario('v2_torch_shadow_skeleton_slime');
      // 点燃房间最近的墙面铁火盆，检验 4 槽常驻光源池暖光叠合与明暗层次
      const b0 = state.floor.braziers[0];
      if (b0) {
        b0.lit = true;
        h.x = clamp(b0.x + b0.nx * 2.4, gridToWorld(state.floor.rooms[0].gx + 1), gridToWorld(state.floor.rooms[0].gx + state.floor.rooms[0].gw - 2));
        h.z = clamp(b0.z + b0.nz * 2.4, gridToWorld(state.floor.rooms[0].gz + 1), gridToWorld(state.floor.rooms[0].gz + state.floor.rooms[0].gh - 2));
        h.facing = Math.atan2(b0.x - h.x, b0.z - h.z);
        pushEvent({ type: 'brazierLit', x: b0.x, z: b0.z });
      }
      updateFogOfWar();
      return state;
    }

    if (preset === 'v4_manual_triple_crescent_slash') {
      forceSetupScenario('v2_torch_shadow_skeleton_slime');
      state.mode = 'manual';
      state.modeLock = 'manual';
      state.enemies[0].x = h.x + 1.45;
      state.enemies[0].z = h.z - 0.65;
      state.enemies[0].hitFlashTimer = 0.14;
      state.enemies[1].x = h.x - 1.55;
      state.enemies[1].z = h.z - 0.85;
      state.enemies[1].hitFlashTimer = 0.12;
      h.comboStep = 2;
      h.comboWindowTimer = 0.5;
      h.slashCooldown = 0;
      startSlash(Math.atan2(1.45, -0.65));
      if (h.activeSlash) {
        // 锁定在第 3 段 300° 宽弧剑气最饱满满月峰值帧
        h.activeSlash.timer = h.activeSlash.duration * 0.42;
      }
      pushEvent({ type: 'crit', enemyKind: 'skeleton', x: state.enemies[0].x, z: state.enemies[0].z, damage: 58 });
      pushEvent({ type: 'hit', enemyKind: 'slime', x: state.enemies[1].x, z: state.enemies[1].z, damage: 40 });
      pushDamageNum(state.enemies[0].x, 1.45, state.enemies[0].z, '58!', 'crit');
      pushDamageNum(state.enemies[1].x, 1.25, state.enemies[1].z, '40', 'normal');
      return state;
    }

    if (preset === 'v5_torch_burst_climax') {
      forceSetupScenario('v2_torch_shadow_skeleton_slime');
      h.burstCooldown = 0;
      triggerTorchBurst();
      // 推进 0.18s 使冲击环展开至 3.8m 且全室炽金照度处峰值
      h.burstElapsed = 0.18;
      state.burstBoost = evaluateBurstCurve(h.burstElapsed);
      h.torchRadius = DUNGEON_DIMS.torchRadiusBurst;
      updateFogOfWar();
      return state;
    }

    if (preset === 'v6_roguelite_cards_minimap') {
      restartRun(0x54443236);
      state.modeLock = 'manual';
      state.mode = 'manual';
      // 探索前 4 个房间并将勇者移近螺旋阶梯，同时打开三选一金边强化浮卡
      for (let i = 0; i < Math.min(4, state.floor.rooms.length); i++) {
        const r = state.floor.rooms[i];
        for (let z = r.gz; z < r.gz + r.gh; z++) {
          for (let x = r.gx; x < r.gx + r.gw; x++) {
            fog[idx(x, z)] = FOG.EXPLORED;
          }
        }
      }
      const st = state.floor.stairs;
      h.x = st.x - 2.2;
      h.z = st.z + 1.4;
      h.facing = Math.atan2(st.x - h.x, st.z - h.z);
      state.gold = 148;
      state.totalKills = 9;
      state.score = 1860;
      if (state.floor.braziers[0]) state.floor.braziers[0].lit = true;
      updateFogOfWar();
      openUpgradeOffer();
      return state;
    }

    if (preset === 'v7_depth2_shadow_mage_orbs') {
      restartRun(0x54443236);
      loadDepth(2, 0x54443236);
      state.modeLock = 'manual';
      state.mode = 'manual';
      const r0 = state.floor.rooms[0];
      h.x = gridToWorld(r0.cx);
      h.z = gridToWorld(r0.cz);
      h.facing = -0.6;
      state.enemies = [
        {
          id: 951,
          kind: 'mage',
          x: h.x - 3.6,
          z: h.z - 2.5,
          vx: 0,
          vz: 0,
          speed: 0,
          facing: Math.atan2(3.6, 2.5),
          hp: 60,
          maxHp: 60,
          radius: 0.44,
          state: 'windup',
          stateTimer: 0.4,
          cooldown: 0,
          hitFlashTimer: 0,
          burnTimer: 0,
          burnTickAccum: 0,
          jumpY: 0,
          alive: true,
        },
        {
          id: 952,
          kind: 'mage',
          x: h.x + 3.2,
          z: h.z - 3.0,
          vx: 0,
          vz: 0,
          speed: 0,
          facing: Math.atan2(-3.2, 3.0),
          hp: 60,
          maxHp: 60,
          radius: 0.44,
          state: 'idle',
          stateTimer: 0,
          cooldown: 0,
          hitFlashTimer: 0,
          burnTimer: 0,
          burnTickAccum: 0,
          jumpY: 0,
          alive: true,
        },
      ];
      // 布置 8 颗发光紫球验证叠加不发白且地面紫斑清晰
      state.projectiles = [];
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const rad = 1.9 + (k % 3) * 0.7;
        state.projectiles.push({
          id: 960 + k,
          x: h.x + Math.cos(a) * rad,
          z: h.z + Math.sin(a) * rad - 0.6,
          vx: -Math.cos(a) * 2.0,
          vz: -Math.sin(a) * 2.0,
          radius: 0.34,
          life: 4.0,
          alive: true,
        });
      }
      updateFogOfWar();
      return state;
    }

    if (preset === 'v8_burst_recovery_dark_baseline') {
      forceSetupScenario('v2_torch_shadow_skeleton_slime');
      // 模拟爆燃 6.2s 后平滑彻底回落至暗黑基调（不发出新爆燃粒子事件）
      h.burstElapsed = 6.2;
      state.burstBoost = evaluateBurstCurve(h.burstElapsed);
      h.torchRadius = lerp(DUNGEON_DIMS.torchRadiusBase, DUNGEON_DIMS.torchRadiusBurst, state.burstBoost);
      updateFogOfWar();
      return state;
    }

    return state;
  }

  // 初始化首层地牢
  loadDepth(initialDepth, runSeed);

  return {
    state,
    step,
    restartRun,
    selectUpgrade,
    cycleModeLock,
    forceSetupScenario,
    getAiDebug: () => aiBrain.getDebugInfo(),
  };
}
