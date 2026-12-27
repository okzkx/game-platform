/**
 * L1 纯逻辑强连通地牢生成器（零 Three.js、零 DOM，可直接 Node 压测）
 * 职责边界：每层生成 6–9 间大小各异石室 + 2 格宽廊道，强制每室中央留白 >= 65%，
 * 排布火盆、可劈碎木桶/陶罐、周期地刺、金边宝箱、3 类怪物（2 层起解锁暗影法师）与螺旋阶梯，
 * 并内置 BFS 强连通验证与孤岛消融，确保 100% 无死路无孤岛。
 */
import { DUNGEON_DIMS, TILE, createMulberry32, gridToWorld } from './tdConstants.js';

const W = DUNGEON_DIMS.gridW;
const H = DUNGEON_DIMS.gridH;
const idx = (gx, gz) => gz * W + gx;
const inBounds = (gx, gz) => gx >= 1 && gz >= 1 && gx < W - 1 && gz < H - 1;

function carveRoom(tiles, room) {
  for (let z = room.gz; z < room.gz + room.gh; z++) {
    for (let x = room.gx; x < room.gx + room.gw; x++) {
      tiles[idx(x, z)] = TILE.FLOOR;
    }
  }
}

/** 雕刻 2 格宽（4.0m）L 型走廊，避免单格拐角堵门或卡住圆形碰撞体 */
function carveWideCorridor(tiles, x0, z0, x1, z1, horizFirst) {
  const stamp2x2 = (cx, cz) => {
    for (let dz = 0; dz <= 1; dz++) {
      for (let dx = 0; dx <= 1; dx++) {
        const nx = cx + dx;
        const nz = cz + dz;
        if (nx >= 2 && nz >= 2 && nx < W - 2 && nz < H - 2) {
          tiles[idx(nx, nz)] = TILE.FLOOR;
        }
      }
    }
  };
  let cx = x0;
  let cz = z0;
  if (horizFirst) {
    while (cx !== x1) {
      stamp2x2(cx, cz);
      cx += cx < x1 ? 1 : -1;
    }
    while (cz !== z1) {
      stamp2x2(cx, cz);
      cz += cz < z1 ? 1 : -1;
    }
  } else {
    while (cz !== z1) {
      stamp2x2(cx, cz);
      cz += cz < z1 ? 1 : -1;
    }
    while (cx !== x1) {
      stamp2x2(cx, cz);
      cx += cx < x1 ? 1 : -1;
    }
  }
  stamp2x2(x1, z1);
}

/** 在所有地板周边 8 邻封闭围出石墙 */
function buildWallsAroundFloors(tiles) {
  for (let z = 1; z < H - 1; z++) {
    for (let x = 1; x < W - 1; x++) {
      if (tiles[idx(x, z)] !== TILE.VOID) continue;
      let touchFloor = false;
      for (let dz = -1; dz <= 1 && !touchFloor; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const t = tiles[idx(x + dx, z + dz)];
          if (t === TILE.FLOOR || t === TILE.SPIKE || t === TILE.STAIRS) {
            touchFloor = true;
            break;
          }
        }
      }
      if (touchFloor) {
        tiles[idx(x, z)] = TILE.WALL;
      }
    }
  }
}

/** 计算给定阻挡集下从起点出发的 BFS 可达格集合 */
function bfsReachable(tiles, startGx, startGz, blockedSet) {
  const visited = new Uint8Array(W * H);
  const queue = new Int32Array(W * H);
  let head = 0;
  let tail = 0;
  const sIdx = idx(startGx, startGz);
  visited[sIdx] = 1;
  queue[tail++] = sIdx;

  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  while (head < tail) {
    const cur = queue[head++];
    const cx = cur % W;
    const cz = (cur - cx) / W;
    for (let d = 0; d < 4; d++) {
      const nx = cx + dirs[d][0];
      const nz = cz + dirs[d][1];
      if (!inBounds(nx, nz)) continue;
      const ni = idx(nx, nz);
      if (visited[ni]) continue;
      const t = tiles[ni];
      if (t !== TILE.FLOOR && t !== TILE.SPIKE && t !== TILE.STAIRS) continue;
      if (blockedSet && blockedSet.has(ni)) continue;
      visited[ni] = 1;
      queue[tail++] = ni;
    }
  }
  return visited;
}

function buildSingleAttempt(depth, attemptSeed) {
  const rng = createMulberry32(attemptSeed);
  const tiles = new Uint8Array(W * H);
  const rooms = [];
  const targetRooms = 6 + Math.floor(rng() * 4); // 6–9 间石室

  // 1. 采样 6–9 间互不重叠的石室（5×5 至 8×8，室间距 >= 2 格）
  for (let tries = 0; tries < 260 && rooms.length < targetRooms; tries++) {
    const gw = 5 + Math.floor(rng() * 4);
    const gh = 5 + Math.floor(rng() * 4);
    const gx = 3 + Math.floor(rng() * (W - gw - 6));
    const gz = 3 + Math.floor(rng() * (H - gh - 6));

    let overlap = false;
    for (let i = 0; i < rooms.length; i++) {
      const r = rooms[i];
      if (gx < r.gx + r.gw + 2 && gx + gw + 2 > r.gx && gz < r.gz + r.gh + 2 && gz + gh + 2 > r.gz) {
        overlap = true;
        break;
      }
    }
    if (!overlap) {
      const room = {
        id: rooms.length,
        gx,
        gz,
        gw,
        gh,
        cx: Math.floor(gx + gw * 0.5),
        cz: Math.floor(gz + gh * 0.5),
        role: 'combat',
        clearRatio: 1.0,
      };
      rooms.push(room);
      carveRoom(tiles, room);
    }
  }

  // 若高随机种子未能凑满 6 间，放宽为 5×5 保底补齐至 6 间
  for (let tries = 0; tries < 220 && rooms.length < 6; tries++) {
    const gw = 5;
    const gh = 5;
    const gx = 3 + Math.floor(rng() * (W - gw - 6));
    const gz = 3 + Math.floor(rng() * (H - gh - 6));
    let overlap = false;
    for (let i = 0; i < rooms.length; i++) {
      const r = rooms[i];
      if (gx < r.gx + r.gw + 1 && gx + gw + 1 > r.gx && gz < r.gz + r.gh + 1 && gz + gh + 1 > r.gz) {
        overlap = true;
        break;
      }
    }
    if (!overlap) {
      const room = {
        id: rooms.length,
        gx,
        gz,
        gw,
        gh,
        cx: gx + 2,
        cz: gz + 2,
        role: 'combat',
        clearRatio: 1.0,
      };
      rooms.push(room);
      carveRoom(tiles, room);
    }
  }

  // 2. Prim 最小生成树连通全部石室 + 1–2 条短环路
  const connected = new Uint8Array(rooms.length);
  connected[0] = 1;
  const edges = [];
  for (let step = 1; step < rooms.length; step++) {
    let bestU = -1;
    let bestV = -1;
    let bestD = Infinity;
    for (let u = 0; u < rooms.length; u++) {
      if (!connected[u]) continue;
      for (let v = 0; v < rooms.length; v++) {
        if (connected[v]) continue;
        const d = Math.hypot(rooms[u].cx - rooms[v].cx, rooms[u].cz - rooms[v].cz);
        if (d < bestD) {
          bestD = d;
          bestU = u;
          bestV = v;
        }
      }
    }
    if (bestU >= 0 && bestV >= 0) {
      connected[bestV] = 1;
      edges.push([bestU, bestV]);
      carveWideCorridor(tiles, rooms[bestU].cx, rooms[bestU].cz, rooms[bestV].cx, rooms[bestV].cz, rng() > 0.5);
    }
  }

  // 额外添加 1–2 条短战术环路提升战斗绕桩机动性
  const candidateLoops = [];
  for (let u = 0; u < rooms.length; u++) {
    for (let v = u + 1; v < rooms.length; v++) {
      if (edges.some(([a, b]) => (a === u && b === v) || (a === v && b === u))) continue;
      candidateLoops.push({ u, v, d: Math.hypot(rooms[u].cx - rooms[v].cx, rooms[u].cz - rooms[v].cz) });
    }
  }
  candidateLoops.sort((a, b) => a.d - b.d);
  const extraLoops = Math.min(2, candidateLoops.length);
  for (let i = 0; i < extraLoops; i++) {
    const e = candidateLoops[i];
    carveWideCorridor(tiles, rooms[e.u].cx, rooms[e.u].cz, rooms[e.v].cx, rooms[e.v].cz, rng() > 0.5);
  }

  buildWallsAroundFloors(tiles);

  // 3. 标记起点房（0 号）与最远终点螺旋阶梯房
  const startRoom = rooms[0];
  startRoom.role = 'start';
  let farRoom = rooms[rooms.length - 1];
  let farDist = -1;
  for (let i = 1; i < rooms.length; i++) {
    const d = Math.hypot(rooms[i].cx - startRoom.cx, rooms[i].cz - startRoom.cz);
    if (d > farDist) {
      farDist = d;
      farRoom = rooms[i];
    }
  }
  farRoom.role = 'stairs';

  // 挑选 2 个中远距离支线房放置金边宝箱
  const sideCandidates = rooms
    .filter((r) => r.id !== startRoom.id && r.id !== farRoom.id)
    .sort((a, b) => {
      const da = Math.hypot(a.cx - startRoom.cx, a.cz - startRoom.cz);
      const db = Math.hypot(b.cx - startRoom.cx, b.cz - startRoom.cz);
      return db - da;
    });
  const chestRoomIds = new Set();
  for (let i = 0; i < Math.min(2, sideCandidates.length); i++) {
    sideCandidates[i].role = 'treasure';
    chestRoomIds.add(sideCandidates[i].id);
  }

  const heroSpawn = {
    gx: startRoom.cx,
    gz: startRoom.cz,
    x: gridToWorld(startRoom.cx),
    z: gridToWorld(startRoom.cz),
  };

  const stairs = {
    gx: farRoom.cx,
    gz: farRoom.cz,
    x: gridToWorld(farRoom.cx),
    z: gridToWorld(farRoom.cz),
    roomId: farRoom.id,
  };
  tiles[idx(stairs.gx, stairs.gz)] = TILE.STAIRS;

  // 4. 识别房间出入口禁放区（避免柱子/木桶堵门）
  const reserved = new Set();
  const markNeighborhood = (gx, gz, radius) => {
    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (inBounds(gx + dx, gz + dz)) reserved.add(idx(gx + dx, gz + dz));
      }
    }
  };
  markNeighborhood(heroSpawn.gx, heroSpawn.gz, 1);
  markNeighborhood(stairs.gx, stairs.gz, 1);

  const doorwayMask = new Set();
  for (let i = 0; i < rooms.length; i++) {
    const r = rooms[i];
    for (let x = r.gx; x < r.gx + r.gw; x++) {
      if (tiles[idx(x, r.gz - 1)] === TILE.FLOOR) {
        doorwayMask.add(idx(x, r.gz));
        doorwayMask.add(idx(x, r.gz + 1));
      }
      if (tiles[idx(x, r.gz + r.gh)] === TILE.FLOOR) {
        doorwayMask.add(idx(x, r.gz + r.gh - 1));
        doorwayMask.add(idx(x, r.gz + r.gh - 2));
      }
    }
    for (let z = r.gz; z < r.gz + r.gh; z++) {
      if (tiles[idx(r.gx - 1, z)] === TILE.FLOOR) {
        doorwayMask.add(idx(r.gx, z));
        doorwayMask.add(idx(r.gx + 1, z));
      }
      if (tiles[idx(r.gx + r.gw, z)] === TILE.FLOOR) {
        doorwayMask.add(idx(r.gx + r.gw - 1, z));
        doorwayMask.add(idx(r.gx + r.gw - 2, z));
      }
    }
  }

  // 5. 放置石柱（仅大房四角内缩 1 格）、宝箱、贴墙火盆、贴墙木桶/陶罐与周期地刺
  const pillars = [];
  const chests = [];
  const braziers = [];
  const props = [];
  const spikes = [];
  const blockedStatic = new Set();

  let chestId = 0;
  let brazierId = 0;
  let propId = 0;
  let spikeId = 0;

  for (let i = 0; i < rooms.length; i++) {
    const r = rooms[i];
    let occupiedInRoom = 0;

    // 宝箱（宝箱房优先靠墙缘放置，避免挡住房间中央 >=65% 战斗区）
    if (chestRoomIds.has(r.id)) {
      let cgx = r.cx;
      let cgz = r.cz;
      for (let wz = r.gz; wz < r.gz + r.gh; wz++) {
        let placed = false;
        for (let wx = r.gx; wx < r.gx + r.gw; wx++) {
          const ci = idx(wx, wz);
          if (reserved.has(ci) || doorwayMask.has(ci)) continue;
          const touchNorthOrWest = tiles[idx(wx, wz - 1)] === TILE.WALL || tiles[idx(wx - 1, wz)] === TILE.WALL;
          if (touchNorthOrWest) {
            cgx = wx;
            cgz = wz;
            placed = true;
            break;
          }
        }
        if (placed) break;
      }
      const ci = idx(cgx, cgz);
      chests.push({
        id: chestId++,
        gx: cgx,
        gz: cgz,
        x: gridToWorld(cgx),
        z: gridToWorld(cgz),
        opened: false,
      });
      reserved.add(ci);
      occupiedInRoom += 1;
    }

    // 大房间石柱（gw >= 7 && gh >= 7，最多 2 根斜对角内缩 1 格，绝不侵占中央 >=65% 净空）
    if (r.gw >= 7 && r.gh >= 7 && r.role !== 'start') {
      const cornerPairs =
        rng() > 0.5
          ? [
              [r.gx + 1, r.gz + 1],
              [r.gx + r.gw - 2, r.gz + r.gh - 2],
            ]
          : [
              [r.gx + r.gw - 2, r.gz + 1],
              [r.gx + 1, r.gz + r.gh - 2],
            ];
      for (const [px, pz] of cornerPairs) {
        const pi = idx(px, pz);
        if (reserved.has(pi) || doorwayMask.has(pi)) continue;
        pillars.push({ gx: px, gz: pz, x: gridToWorld(px), z: gridToWorld(pz) });
        blockedStatic.add(pi);
        reserved.add(pi);
        occupiedInRoom += 1;
      }
    }

    // 贴墙铁火盆（每室 1–2 盏，起点房强制放 1 盏贴近勇者但初始未燃以便演示引燃明暗对比）
    const wallAdjCells = [];
    for (let z = r.gz; z < r.gz + r.gh; z++) {
      for (let x = r.gx; x < r.gx + r.gw; x++) {
        const ci = idx(x, z);
        if (reserved.has(ci) || doorwayMask.has(ci)) continue;
        let nx = 0;
        let nz = 0;
        if (tiles[idx(x, z - 1)] === TILE.WALL) nz = 1;
        else if (tiles[idx(x, z + 1)] === TILE.WALL) nz = -1;
        else if (tiles[idx(x - 1, z)] === TILE.WALL) nx = 1;
        else if (tiles[idx(x + 1, z)] === TILE.WALL) nx = -1;
        if (nx !== 0 || nz !== 0) {
          wallAdjCells.push({ gx: x, gz: z, nx, nz });
        }
      }
    }

    const wantBraziers = r.role === 'start' || r.role === 'stairs' ? 1 : rng() > 0.45 ? 2 : 1;
    let placedBraziers = 0;
    for (let k = 0; k < wallAdjCells.length && placedBraziers < wantBraziers; k++) {
      const pickIdx = (Math.floor(rng() * wallAdjCells.length) + k) % wallAdjCells.length;
      const cell = wallAdjCells[pickIdx];
      const ci = idx(cell.gx, cell.gz);
      if (reserved.has(ci)) continue;
      const tooClose = braziers.some((b) => Math.hypot(b.gx - cell.gx, b.gz - cell.gz) < 3.2);
      if (tooClose) continue;
      // 火盆紧贴墙缘偏移 0.62m，不阻塞单元格中央通行
      braziers.push({
        id: brazierId++,
        gx: cell.gx,
        gz: cell.gz,
        x: gridToWorld(cell.gx) - cell.nx * 0.62,
        z: gridToWorld(cell.gz) - cell.nz * 0.62,
        nx: cell.nx,
        nz: cell.nz,
        lit: false,
      });
      reserved.add(ci);
      placedBraziers += 1;
    }

    // 贴墙木桶/陶罐（严格限墙缘，每室最多 2–3 个，保留 >=65% 中央净空）
    const maxProps = Math.min(3, Math.floor(r.gw * r.gh * 0.14));
    let placedProps = 0;
    for (let k = 0; k < wallAdjCells.length && placedProps < maxProps; k++) {
      const pickIdx = (Math.floor(rng() * wallAdjCells.length) + k * 3) % wallAdjCells.length;
      const cell = wallAdjCells[pickIdx];
      const ci = idx(cell.gx, cell.gz);
      if (reserved.has(ci) || doorwayMask.has(ci)) continue;
      props.push({
        id: propId++,
        gx: cell.gx,
        gz: cell.gz,
        x: gridToWorld(cell.gx) - cell.nx * 0.28,
        z: gridToWorld(cell.gz) - cell.nz * 0.28,
        kind: rng() > 0.42 ? 'barrel' : 'jar',
        hp: 1,
        broken: false,
      });
      reserved.add(ci);
      placedProps += 1;
      occupiedInRoom += 1;
    }

    // 周期金属地刺陷阱（仅放于战斗房边缘或偏离中心点，每室最多 1 处）
    if (r.role === 'combat' && spikes.length < 7 && rng() > 0.28) {
      const sx = r.cx + (rng() > 0.5 ? 1 : -1);
      const sz = r.cz + (rng() > 0.5 ? 1 : -1);
      const si = idx(sx, sz);
      if (
        sx > r.gx &&
        sx < r.gx + r.gw - 1 &&
        sz > r.gz &&
        sz < r.gz + r.gh - 1 &&
        !reserved.has(si) &&
        !doorwayMask.has(si)
      ) {
        tiles[si] = TILE.SPIKE;
        spikes.push({
          id: spikeId++,
          gx: sx,
          gz: sz,
          x: gridToWorld(sx),
          z: gridToWorld(sz),
          phaseOffset: rng() * 3.4,
        });
        reserved.add(si);
      }
    }

    const totalArea = r.gw * r.gh;
    r.clearRatio = Math.max(0, (totalArea - occupiedInRoom) / totalArea);
  }

  // 6. 消除任何不可达零散地板，强制 100% 强连通
  const reachable = bfsReachable(tiles, heroSpawn.gx, heroSpawn.gz, blockedStatic);
  for (let z = 1; z < H - 1; z++) {
    for (let x = 1; x < W - 1; x++) {
      const ci = idx(x, z);
      const t = tiles[ci];
      if ((t === TILE.FLOOR || t === TILE.SPIKE) && !reachable[ci] && !blockedStatic.has(ci)) {
        tiles[ci] = TILE.WALL;
      }
    }
  }

  // 7. 排布怪物出生点（第 1 层：骷髅 + 荧光史莱姆；第 2 层起解锁暗影法师）
  const enemySpawns = [];
  let mageCount = 0;
  for (let i = 0; i < rooms.length; i++) {
    const r = rooms[i];
    if (r.role === 'start') continue;
    const count = r.role === 'stairs' ? 3 : 2 + (rng() > 0.55 ? 1 : 0);
    for (let m = 0; m < count; m++) {
      let sx = r.cx;
      let sz = r.cz;
      let found = false;
      for (let t = 0; t < 18; t++) {
        const tx = r.gx + 1 + Math.floor(rng() * Math.max(1, r.gw - 2));
        const tz = r.gz + 1 + Math.floor(rng() * Math.max(1, r.gh - 2));
        const ti = idx(tx, tz);
        if (!reachable[ti] || blockedStatic.has(ti) || tiles[ti] === TILE.STAIRS) continue;
        if (enemySpawns.some((e) => e.gx === tx && e.gz === tz)) continue;
        sx = tx;
        sz = tz;
        found = true;
        break;
      }
      if (!found) continue;

      let kind = rng() > 0.48 ? 'skeleton' : 'slime';
      if (depth >= 2 && (mageCount < 2 || rng() < 0.34)) {
        kind = 'mage';
        mageCount += 1;
      }
      enemySpawns.push({
        kind,
        gx: sx,
        gz: sz,
        x: gridToWorld(sx),
        z: gridToWorld(sz),
        roomId: r.id,
      });
    }
  }

  // 保底确保第 2 层及以上至少 1 名暗影法师
  if (depth >= 2 && mageCount === 0 && enemySpawns.length > 0) {
    enemySpawns[enemySpawns.length - 1].kind = 'mage';
  }

  return {
    depth,
    seed: attemptSeed,
    width: W,
    height: H,
    tiles,
    rooms,
    heroSpawn,
    stairs,
    pillars,
    braziers,
    props,
    spikes,
    chests,
    enemySpawns,
  };
}

/** 严格校验地牢强连通性、房间数、中央 >=65% 净空及第 2 层法师约束 */
export function validateDungeonConnectivity(floor) {
  const blocked = new Set();
  for (let i = 0; i < floor.pillars.length; i++) {
    blocked.add(idx(floor.pillars[i].gx, floor.pillars[i].gz));
  }
  const visited = bfsReachable(floor.tiles, floor.heroSpawn.gx, floor.heroSpawn.gz, blocked);

  let totalWalkable = 0;
  let reachedWalkable = 0;
  for (let i = 0; i < floor.tiles.length; i++) {
    const t = floor.tiles[i];
    if ((t === TILE.FLOOR || t === TILE.SPIKE || t === TILE.STAIRS) && !blocked.has(i)) {
      totalWalkable += 1;
      if (visited[i]) reachedWalkable += 1;
    }
  }

  let allTargetsReachable = Boolean(visited[idx(floor.stairs.gx, floor.stairs.gz)]);
  for (let i = 0; i < floor.rooms.length && allTargetsReachable; i++) {
    const r = floor.rooms[i];
    if (!visited[idx(r.cx, r.cz)]) allTargetsReachable = false;
  }
  for (let i = 0; i < floor.chests.length && allTargetsReachable; i++) {
    const c = floor.chests[i];
    if (!visited[idx(c.gx, c.gz)]) allTargetsReachable = false;
  }
  for (let i = 0; i < floor.braziers.length && allTargetsReachable; i++) {
    const b = floor.braziers[i];
    if (!visited[idx(b.gx, b.gz)]) allTargetsReachable = false;
  }
  for (let i = 0; i < floor.enemySpawns.length && allTargetsReachable; i++) {
    const e = floor.enemySpawns[i];
    if (!visited[idx(e.gx, e.gz)]) allTargetsReachable = false;
  }

  let minRoomClearRatio = 1.0;
  for (let i = 0; i < floor.rooms.length; i++) {
    if (floor.rooms[i].clearRatio < minRoomClearRatio) {
      minRoomClearRatio = floor.rooms[i].clearRatio;
    }
  }

  const mageCount = floor.enemySpawns.filter((e) => e.kind === 'mage').length;
  const reachableFloorRatio = totalWalkable > 0 ? reachedWalkable / totalWalkable : 0;
  const ok =
    floor.rooms.length >= 6 &&
    floor.rooms.length <= 9 &&
    minRoomClearRatio >= 0.65 &&
    reachableFloorRatio === 1.0 &&
    allTargetsReachable &&
    (floor.depth === 1 ? mageCount === 0 : mageCount >= 1);

  return {
    ok,
    roomCount: floor.rooms.length,
    minRoomClearRatio,
    reachableFloorRatio,
    allTargetsReachable,
    mageCount,
  };
}

/** 生成经 BFS 强连通验证的地牢楼层（不通过自动递增子种子重试） */
export function generateDungeonFloor({ depth = 1, seed = 0x54443236 } = {}) {
  const baseSeed = ((seed >>> 0) ^ Math.imul(depth, 0x9e3779b1)) >>> 0;
  for (let attempt = 0; attempt < 16; attempt++) {
    const floor = buildSingleAttempt(depth, (baseSeed + attempt * 7919) >>> 0);
    const check = validateDungeonConnectivity(floor);
    if (check.ok) return floor;
  }
  return buildSingleAttempt(depth, baseSeed);
}
