/**
 * L1 零外部依赖高智商 Auto-Play A* 寻路与停滞脱困 AI（零 Three.js、零 DOM）
 * 职责边界：8 向无切角网格 A* 寻路 + 周期地刺动态代价规避 + 战术战斗（拉扯/翻滚躲红光蓄力与紫球/爆燃/喝药）
 * + 0.65s 连续位移停滞脱困看门狗（顺手劈桶 + 8 向脱困扫描 + 格心回正），确保长期跨层挂机绝不卡墙抽搐。
 */
import { DUNGEON_DIMS, FOG, SPIKE_CYCLE, TILE, clamp, gridToWorld, normalizeAngle, worldToGrid } from './tdConstants.js';

const W = DUNGEON_DIMS.gridW;
const H = DUNGEON_DIMS.gridH;
const TOTAL = W * H;
const idx = (gx, gz) => gz * W + gx;

const DIRS_8 = [
  [1, 0, 1.0],
  [-1, 0, 1.0],
  [0, 1, 1.0],
  [0, -1, 1.0],
  [1, 1, 1.4142],
  [1, -1, 1.4142],
  [-1, 1, 1.4142],
  [-1, -1, 1.4142],
];

/** 复用的轻量级二叉最小堆（消除热循环数组排序与 GC） */
class MinHeap {
  constructor(capacity) {
    this.nodes = new Int32Array(capacity);
    this.scores = new Float32Array(capacity);
    this.size = 0;
  }
  clear() {
    this.size = 0;
  }
  push(node, score) {
    let i = this.size++;
    this.nodes[i] = node;
    this.scores[i] = score;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.scores[p] <= score) break;
      this.nodes[i] = this.nodes[p];
      this.scores[i] = this.scores[p];
      i = p;
    }
    this.nodes[i] = node;
    this.scores[i] = score;
  }
  pop() {
    if (this.size === 0) return -1;
    const top = this.nodes[0];
    this.size--;
    if (this.size > 0) {
      const lastNode = this.nodes[this.size];
      const lastScore = this.scores[this.size];
      let i = 0;
      const half = this.size >> 1;
      while (i < half) {
        let child = (i << 1) + 1;
        const right = child + 1;
        if (right < this.size && this.scores[right] < this.scores[child]) {
          child = right;
        }
        if (lastScore <= this.scores[child]) break;
        this.nodes[i] = this.nodes[child];
        this.scores[i] = this.scores[child];
        i = child;
      }
      this.nodes[i] = lastNode;
      this.scores[i] = lastScore;
    }
    return top;
  }
}

/** 计算指定格位地刺当前危险等级（0=安全, 1=预警即将弹出, 2=已弹起伤害中） */
export function getSpikeDanger(spike, simTime) {
  const phase = (simTime + spike.phaseOffset) % SPIKE_CYCLE.period;
  if (phase >= SPIKE_CYCLE.upStart && phase < SPIKE_CYCLE.downStart) return 2;
  if (phase >= SPIKE_CYCLE.warnStart && phase < SPIKE_CYCLE.upStart) return 1;
  return 0;
}

export function createAutoPlayBrain() {
  const gScore = new Float32Array(TOTAL);
  const cameFrom = new Int32Array(TOTAL);
  const closed = new Uint8Array(TOTAL);
  const open = new MinHeap(TOTAL * 2);

  let pillarSet = new Set();
  let spikeByTile = new Map();
  const propTileSet = new Set();
  let cachedPath = [];
  let pathCursor = 0;
  let pathGoalKey = -1;
  let repathTimer = 0;

  // 连续位移停滞脱困看门狗状态
  let anchorX = 0;
  let anchorZ = 0;
  let stallTimer = 0;
  let stallStreak = 0;
  let unstuckTimer = 0;
  let unstuckDirX = 0;
  let unstuckDirZ = 0;
  let upgradeWaitTimer = 0;
  let floorExploreTimer = 0;

  function resetForFloor(floor, heroX, heroZ) {
    pillarSet = new Set();
    for (let i = 0; i < floor.pillars.length; i++) {
      pillarSet.add(idx(floor.pillars[i].gx, floor.pillars[i].gz));
    }
    spikeByTile = new Map();
    for (let i = 0; i < floor.spikes.length; i++) {
      const sp = floor.spikes[i];
      spikeByTile.set(idx(sp.gx, sp.gz), sp);
    }
    cachedPath = [];
    pathCursor = 0;
    pathGoalKey = -1;
    repathTimer = 0;
    anchorX = heroX;
    anchorZ = heroZ;
    stallTimer = 0;
    stallStreak = 0;
    unstuckTimer = 0;
    upgradeWaitTimer = 0;
    floorExploreTimer = 0;
  }

  function isWalkableTile(floor, gx, gz) {
    if (gx < 1 || gz < 1 || gx >= W - 1 || gz >= H - 1) return false;
    const ci = idx(gx, gz);
    if (pillarSet.has(ci)) return false;
    const t = floor.tiles[ci];
    return t === TILE.FLOOR || t === TILE.SPIKE || t === TILE.STAIRS;
  }

  /** 8 方向严格防切角 A* 寻路，计入地刺预警/弹起危险代价与未碎木桶绕行代价 */
  function findPath(floor, startGx, startGz, goalGx, goalGz, simTime, propTileSet) {
    if (!isWalkableTile(floor, goalGx, goalGz)) return [];
    const sIdx = idx(startGx, startGz);
    const gIdx = idx(goalGx, goalGz);
    if (sIdx === gIdx) return [[goalGx, goalGz]];

    gScore.fill(1e9);
    cameFrom.fill(-1);
    closed.fill(0);
    open.clear();

    gScore[sIdx] = 0;
    const h0 = Math.hypot(goalGx - startGx, goalGz - startGz);
    open.push(sIdx, h0);

    let expanded = 0;
    while (open.size > 0 && expanded < 1400) {
      const cur = open.pop();
      if (closed[cur]) continue;
      if (cur === gIdx) break;
      closed[cur] = 1;
      expanded++;

      const cx = cur % W;
      const cz = (cur - cx) / W;
      const curG = gScore[cur];

      for (let d = 0; d < 8; d++) {
        const dx = DIRS_8[d][0];
        const dz = DIRS_8[d][1];
        const stepCost = DIRS_8[d][2];
        const nx = cx + dx;
        const nz = cz + dz;
        if (!isWalkableTile(floor, nx, nz)) continue;

        // 对角移动禁止切过墙角或石柱角
        if (dx !== 0 && dz !== 0) {
          if (!isWalkableTile(floor, cx + dx, cz) || !isWalkableTile(floor, cx, cz + dz)) {
            continue;
          }
        }

        const ni = idx(nx, nz);
        if (closed[ni]) continue;

        let extra = 0;
        const sp = spikeByTile.get(ni);
        if (sp) {
          const danger = getSpikeDanger(sp, simTime);
          if (danger === 2) extra += 26;
          else if (danger === 1) extra += 16;
          else extra += 1.5;
        }
        if (propTileSet && propTileSet.has(ni)) {
          extra += 3.2;
        }

        const ng = curG + stepCost + extra;
        if (ng < gScore[ni]) {
          gScore[ni] = ng;
          cameFrom[ni] = cur;
          const h = Math.hypot(goalGx - nx, goalGz - nz);
          open.push(ni, ng + h);
        }
      }
    }

    if (cameFrom[gIdx] === -1) return [];
    const path = [];
    let cur = gIdx;
    while (cur !== -1 && cur !== sIdx) {
      const px = cur % W;
      const pz = (cur - px) / W;
      path.push([px, pz]);
      cur = cameFrom[cur];
    }
    path.reverse();
    return path;
  }

  /** 为停滞脱困在 8 个方向中挑选最宽阔可通行方向 */
  function pickEscapeDirection(floor, heroX, heroZ, desiredAngle) {
    const baseOffsets = [0.78, -0.78, 1.57, -1.57, 2.35, -2.35, Math.PI, 0];
    const startShift = stallStreak % baseOffsets.length;
    for (let i = 0; i < baseOffsets.length; i++) {
      const ang = desiredAngle + baseOffsets[(i + startShift) % baseOffsets.length];
      const dx = Math.sin(ang);
      const dz = Math.cos(ang);
      const tx1 = worldToGrid(heroX + dx * 0.95);
      const tz1 = worldToGrid(heroZ + dz * 0.95);
      const tx2 = worldToGrid(heroX + dx * 1.75);
      const tz2 = worldToGrid(heroZ + dz * 1.75);
      if (isWalkableTile(floor, tx1, tz1) && isWalkableTile(floor, tx2, tz2)) {
        return [dx, dz];
      }
    }
    // 兜底拉回当前格子中心避免贴边卡角
    const gx = worldToGrid(heroX);
    const gz = worldToGrid(heroZ);
    const cx = gridToWorld(gx) - heroX;
    const cz = gridToWorld(gz) - heroZ;
    const len = Math.hypot(cx, cz) || 1;
    return [cx / len, cz / len];
  }

  /** 计算 Auto-Play AI 下一帧行为意图 */
  function decide(simState, dt) {
    const out = {
      moveX: 0,
      moveZ: 0,
      aimAngle: simState.hero.facing,
      attack: false,
      dash: false,
      burst: false,
      potion: false,
      pickUpgradeIdx: -1,
    };

    const hero = simState.hero;
    const floor = simState.floor;
    if (!hero.alive) return out;
    floorExploreTimer += dt;

    // 0. 肉鸽三选一强化浮卡：短暂展示 1.35s 后择优自动领取，绝不阻塞挂机流
    if (simState.pendingUpgradeChoices && simState.pendingUpgradeChoices.length > 0) {
      upgradeWaitTimer += dt;
      if (upgradeWaitTimer >= 1.35) {
        upgradeWaitTimer = 0;
        let bestIdx = 0;
        let bestScore = -1e9;
        for (let i = 0; i < simState.pendingUpgradeChoices.length; i++) {
          const card = simState.pendingUpgradeChoices[i];
          const owned = simState.upgrades[card.id] || 0;
          let score = 10 - owned * 3;
          if (card.id === 'vamp_charm' && hero.hp < hero.maxHp * 0.78) score += 8;
          if (card.id === 'wide_blade' && owned === 0) score += 5;
          if (card.id === 'torch_burn' && owned === 0) score += 4;
          if (score > bestScore) {
            bestScore = score;
            bestIdx = i;
          }
        }
        out.pickUpgradeIdx = bestIdx;
      }
      return out;
    }
    upgradeWaitTimer = 0;

    // 1. 血量低于 35% 自动喝药水
    if (hero.hp < hero.maxHp * 0.35 && hero.potions > 0 && hero.potionCooldown <= 0) {
      out.potion = true;
    }

    // 2. 收集本帧附近威胁（暗影紫球、红光蓄力怪物、脚下即将弹起的地刺）
    let nearestOrb = null;
    let nearestOrbDist = Infinity;
    for (let i = 0; i < simState.projectiles.length; i++) {
      const pr = simState.projectiles[i];
      if (!pr.alive) continue;
      const dx = hero.x - pr.x;
      const dz = hero.z - pr.z;
      const d = Math.hypot(dx, dz);
      const approaching = dx * pr.vx + dz * pr.vz > 0;
      if (approaching && d < nearestOrbDist) {
        nearestOrbDist = d;
        nearestOrb = pr;
      }
    }

    // 紧迫躲避飞来的暗影紫球：极近挥剑劈碎或侧向翻滚无敌帧穿球
    if (nearestOrb && nearestOrbDist < 2.6) {
      out.aimAngle = Math.atan2(nearestOrb.x - hero.x, nearestOrb.z - hero.z);
      if (nearestOrbDist < 2.05 && hero.slashCooldown <= 0) {
        out.attack = true;
      } else if (hero.dashCooldown <= 0 && hero.stamina >= 26) {
        const len = Math.hypot(nearestOrb.vx, nearestOrb.vz) || 1;
        // 垂直法球方向闪避
        let px = -nearestOrb.vz / len;
        let pz = nearestOrb.vx / len;
        if (!isWalkableTile(floor, worldToGrid(hero.x + px * 1.4), worldToGrid(hero.z + pz * 1.4))) {
          px = -px;
          pz = -pz;
        }
        out.moveX = px;
        out.moveZ = pz;
        out.dash = true;
        return out;
      }
    }

    // 脚下地刺即将弹起时立刻侧移或翻滚脱离
    const heroGx = worldToGrid(hero.x);
    const heroGz = worldToGrid(hero.z);
    const underSpike = spikeByTile.get(idx(heroGx, heroGz));
    if (underSpike && getSpikeDanger(underSpike, simState.simTime) >= 1) {
      const [ex, ez] = pickEscapeDirection(floor, hero.x, hero.z, hero.facing);
      out.moveX = ex;
      out.moveZ = ez;
      out.aimAngle = Math.atan2(ex, ez);
      if (hero.dashCooldown <= 0 && hero.stamina >= 26) out.dash = true;
      return out;
    }

    // 3. 扫描存活敌人：近战威胁、蓄力闪避与爆燃时机
    let nearestEnemy = null;
    let nearestEnemyDist = Infinity;
    let enemiesInBurst = 0;
    let urgentWindupEnemy = null;
    let aliveCount = 0;

    for (let i = 0; i < simState.enemies.length; i++) {
      const e = simState.enemies[i];
      if (!e.alive) continue;
      aliveCount++;
      const d = Math.hypot(e.x - hero.x, e.z - hero.z);
      if (d < 5.6) enemiesInBurst++;
      if (d < nearestEnemyDist) {
        nearestEnemyDist = d;
        nearestEnemy = e;
      }
      if (e.state === 'windup' && e.stateTimer < 0.25 && d < 2.85) {
        urgentWindupEnemy = e;
      }
      if (e.kind === 'slime' && e.state === 'leap' && d < 2.95) {
        urgentWindupEnemy = e;
      }
    }

    // 遇红光蓄力劈砍或史莱姆扑击：精准翻滚躲避
    if (urgentWindupEnemy && hero.dashCooldown <= 0 && hero.stamina >= 26) {
      const awayX = hero.x - urgentWindupEnemy.x;
      const awayZ = hero.z - urgentWindupEnemy.z;
      const len = Math.hypot(awayX, awayZ) || 1;
      const candAng = Math.atan2(awayX / len, awayZ / len);
      const [ex, ez] = isWalkableTile(floor, worldToGrid(hero.x + (awayX / len) * 1.4), worldToGrid(hero.z + (awayZ / len) * 1.4))
        ? [awayX / len, awayZ / len]
        : pickEscapeDirection(floor, hero.x, hero.z, candAng);
      out.moveX = ex;
      out.moveZ = ez;
      out.aimAngle = Math.atan2(urgentWindupEnemy.x - hero.x, urgentWindupEnemy.z - hero.z);
      out.dash = true;
      return out;
    }

    // 被围攻或血线偏低或周期爆发时释放「火把爆燃冲击波」
    if (
      hero.burstCooldown <= 0 &&
      (enemiesInBurst >= 2 || (enemiesInBurst >= 1 && hero.hp < hero.maxHp * 0.58) || (nearestEnemy && nearestEnemyDist < 4.5 && floorExploreTimer > 9.0))
    ) {
      out.burst = true;
      if (nearestEnemy) {
        out.aimAngle = Math.atan2(nearestEnemy.x - hero.x, nearestEnemy.z - hero.z);
      }
    }

    // 4. 顺手劈碎紧贴身前的木桶/陶罐（复建单 Set 避免每帧堆分配）
    propTileSet.clear();
    let blockingProp = null;
    let blockingPropDist = Infinity;
    for (let i = 0; i < floor.props.length; i++) {
      const p = floor.props[i];
      if (p.broken) continue;
      propTileSet.add(idx(p.gx, p.gz));
      const d = Math.hypot(p.x - hero.x, p.z - hero.z);
      if (d < 1.65 && d < blockingPropDist) {
        blockingPropDist = d;
        blockingProp = p;
      }
    }

    // 5. 若有近身敌人（<= 9.8m）：直接进入战斗拉扯 + 贴身三段连斩循环
    const bladeScale = 1 + (simState.upgrades.wide_blade || 0) * 0.22;
    const attackReach = 2.05 * bladeScale;
    let goalGx = -1;
    let goalGz = -1;
    let directTarget = null;

    if (nearestEnemy && nearestEnemyDist <= 9.8) {
      out.aimAngle = Math.atan2(nearestEnemy.x - hero.x, nearestEnemy.z - hero.z);
      if (nearestEnemyDist <= attackReach) {
        out.attack = true;
        // 轻微侧步拉扯，规避正面对拼
        const tx = nearestEnemy.x - hero.x;
        const tz = nearestEnemy.z - hero.z;
        const len = Math.hypot(tx, tz) || 1;
        const strafeSign = (nearestEnemy.id % 2 === 0 ? 1 : -1);
        const sx = (-tz / len) * strafeSign;
        const sz = (tx / len) * strafeSign;
        if (isWalkableTile(floor, worldToGrid(hero.x + sx * 0.9), worldToGrid(hero.z + sz * 0.9))) {
          out.moveX = sx * 0.45;
          out.moveZ = sz * 0.45;
        }
        // 在激战原地挥砍时不误判为卡墙
        anchorX = hero.x;
        anchorZ = hero.z;
        stallTimer = 0;
        return out;
      }
      goalGx = worldToGrid(nearestEnemy.x);
      goalGz = worldToGrid(nearestEnemy.z);
    } else {
      // 6. 非交战优先级：附近掉落 -> 附近未点火盆 -> 未开宝箱 -> 下潜条件满足去阶梯 -> 探索迷雾边界/追剿剩余怪物
      let bestDrop = null;
      let bestDropD = 7.5;
      for (let i = 0; i < simState.drops.length; i++) {
        const dr = simState.drops[i];
        if (dr.collected) continue;
        if (dr.kind === 'potion' && hero.potions >= 4) continue;
        const d = Math.hypot(dr.x - hero.x, dr.z - hero.z);
        if (d < bestDropD) {
          bestDropD = d;
          bestDrop = dr;
        }
      }

      let bestBrazier = null;
      let bestBrazierD = 10.5;
      for (let i = 0; i < floor.braziers.length; i++) {
        const b = floor.braziers[i];
        if (b.lit) continue;
        const d = Math.hypot(b.x - hero.x, b.z - hero.z);
        if (d < bestBrazierD) {
          bestBrazierD = d;
          bestBrazier = b;
        }
      }

      let bestChest = null;
      let bestChestD = 14.5;
      for (let i = 0; i < floor.chests.length; i++) {
        const ch = floor.chests[i];
        if (ch.opened) continue;
        const d = Math.hypot(ch.x - hero.x, ch.z - hero.z);
        if (d < bestChestD) {
          bestChestD = d;
          bestChest = ch;
        }
      }

      let unopenedChests = 0;
      for (let i = 0; i < floor.chests.length; i++) {
        if (!floor.chests[i].opened) unopenedChests++;
      }
      const readyForStairs =
        (aliveCount <= 2 && unopenedChests === 0) ||
        (aliveCount === 0) ||
        (floorExploreTimer > 38.0 && aliveCount <= 4);

      if (bestDrop) {
        directTarget = bestDrop;
        goalGx = worldToGrid(bestDrop.x);
        goalGz = worldToGrid(bestDrop.z);
      } else if (bestBrazier) {
        goalGx = bestBrazier.gx;
        goalGz = bestBrazier.gz;
      } else if (bestChest) {
        goalGx = bestChest.gx;
        goalGz = bestChest.gz;
      } else if (readyForStairs) {
        goalGx = floor.stairs.gx;
        goalGz = floor.stairs.gz;
      } else {
        // 寻找最近的未探索房间中心、未点火盆、未开宝箱或剩余敌人
        let bestScore = Infinity;
        for (let i = 0; i < floor.chests.length; i++) {
          const c = floor.chests[i];
          if (c.opened) continue;
          const d = Math.hypot(c.gx - heroGx, c.gz - heroGz) * 0.75;
          if (d < bestScore) {
            bestScore = d;
            goalGx = c.gx;
            goalGz = c.gz;
          }
        }
        for (let i = 0; i < floor.rooms.length; i++) {
          const r = floor.rooms[i];
          if (simState.fog[idx(r.cx, r.cz)] !== FOG.UNSEEN) continue;
          const d = Math.hypot(r.cx - heroGx, r.cz - heroGz);
          if (d < bestScore) {
            bestScore = d;
            goalGx = r.cx;
            goalGz = r.cz;
          }
        }
        if (goalGx < 0 && nearestEnemy) {
          goalGx = worldToGrid(nearestEnemy.x);
          goalGz = worldToGrid(nearestEnemy.z);
        }
        if (goalGx < 0) {
          goalGx = floor.stairs.gx;
          goalGz = floor.stairs.gz;
        }
      }
    }

    // 7. 停滞脱困激活中：保持 0.45s 强制绕障方向并清空旧路径
    if (unstuckTimer > 0) {
      unstuckTimer -= dt;
      out.moveX = unstuckDirX;
      out.moveZ = unstuckDirZ;
      out.aimAngle = Math.atan2(unstuckDirX, unstuckDirZ);
      if (blockingProp) out.attack = true;
      return out;
    }

    // 8. 维护并跟随 A* 路径
    const newGoalKey = goalGz * W + goalGx;
    repathTimer -= dt;
    if (newGoalKey !== pathGoalKey || repathTimer <= 0 || pathCursor >= cachedPath.length) {
      cachedPath = findPath(floor, heroGx, heroGz, goalGx, goalGz, simState.simTime, propTileSet);
      pathCursor = 0;
      pathGoalKey = newGoalKey;
      repathTimer = 0.34;
    }

    let targetX = directTarget ? directTarget.x : gridToWorld(goalGx);
    let targetZ = directTarget ? directTarget.z : gridToWorld(goalGz);

    while (pathCursor < cachedPath.length) {
      const wp = cachedPath[pathCursor];
      const wx = gridToWorld(wp[0]);
      const wz = gridToWorld(wp[1]);
      if (Math.hypot(wx - hero.x, wz - hero.z) < 0.55) {
        pathCursor++;
      } else {
        targetX = wx;
        targetZ = wz;
        break;
      }
    }

    // 若下一航点正好是即将弹起或已弹起的地刺，短暂止步等待安全窗口
    if (pathCursor < cachedPath.length) {
      const nextWp = cachedPath[pathCursor];
      const nextSp = spikeByTile.get(idx(nextWp[0], nextWp[1]));
      if (nextSp && getSpikeDanger(nextSp, simState.simTime) >= 1) {
        const dToSpike = Math.hypot(nextSp.x - hero.x, nextSp.z - hero.z);
        if (dToSpike < 2.2) {
          out.moveX = 0;
          out.moveZ = 0;
          anchorX = hero.x;
          anchorZ = hero.z;
          stallTimer = 0;
          return out;
        }
      }
    }

    const dx = targetX - hero.x;
    const dz = targetZ - hero.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 0.08) {
      out.moveX = dx / dist;
      out.moveZ = dz / dist;
      if (!nearestEnemy || nearestEnemyDist > 7.5) {
        out.aimAngle = Math.atan2(out.moveX, out.moveZ);
      }
    }

    // 顺路遇到挡道木桶/陶罐直接挥剑劈开
    if (blockingProp) {
      const propAng = Math.atan2(blockingProp.x - hero.x, blockingProp.z - hero.z);
      if (Math.abs(normalizeAngle(propAng - out.aimAngle)) < 1.15) {
        out.aimAngle = propAng;
        out.attack = true;
      }
    }

    // 长廊赶路且耐力充裕时偶尔战术冲刺加速探图
    if (!nearestEnemy && dist > 3.2 && hero.dashCooldown <= 0 && hero.stamina >= 86 && cachedPath.length >= 4) {
      const lookX = worldToGrid(hero.x + out.moveX * 2.2);
      const lookZ = worldToGrid(hero.z + out.moveZ * 2.2);
      const aheadSp = spikeByTile.get(idx(lookX, lookZ));
      if (isWalkableTile(floor, lookX, lookZ) && !aheadSp) {
        out.dash = true;
      }
    }

    // 9. 0.65s 连续位移停滞脱困看门狗（彻底杜绝撞墙角/柱角抽搐卡死）
    if (Math.hypot(out.moveX, out.moveZ) > 0.2 && hero.dashTimer <= 0 && simState.hitstopTimer <= 0) {
      stallTimer += dt;
      if (stallTimer >= 0.65) {
        const moved = Math.hypot(hero.x - anchorX, hero.z - anchorZ);
        if (moved < 0.38) {
          stallStreak++;
          const [ex, ez] = pickEscapeDirection(floor, hero.x, hero.z, Math.atan2(out.moveX, out.moveZ));
          unstuckDirX = ex;
          unstuckDirZ = ez;
          unstuckTimer = 0.45;
          cachedPath = [];
          repathTimer = 0;
          if (blockingProp) out.attack = true;
        } else {
          stallStreak = 0;
        }
        anchorX = hero.x;
        anchorZ = hero.z;
        stallTimer = 0;
      }
    } else {
      anchorX = hero.x;
      anchorZ = hero.z;
      stallTimer = 0;
    }

    return out;
  }

  return {
    resetForFloor,
    findPath,
    decide,
    getDebugInfo: () => ({
      pathLen: cachedPath.length - pathCursor,
      stallStreak,
      unstuckActive: unstuckTimer > 0,
    }),
  };
}
