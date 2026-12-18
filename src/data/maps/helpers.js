/**
 * 地图数据工具：网格高度 / 地表 / 石阶 / 水面 / 桥 / 寻路与连通性校验。
 * 供游戏运行时（碰撞、地面高度、灰盒测试）与单元测试共用。
 */
export const TILE = 2;
export const STEP_H = 0.9;
export const MAX_STEP = 0.51;

export const BLOCKED_SURFACES = new Set(['water', 'cliff', 'void']);

export function createMap(def) {
  const { width: W, height: H } = def;
  const map = {
    ...def,
    width: W,
    height: H,
    tile: TILE,
    stepH: STEP_H,
    heights: new Float32Array(W * H),
    surfaces: new Array(W * H).fill('grass'),
    stairs: [],
    stairIndex: new Map(), // "x,z" -> stair
    waterBodies: def.waterBodies || [],
    bridges: def.bridges || [],
    colliders: def.colliders || [],
    props: def.props || [],
    trees: def.trees || [],
    buildings: def.buildings || [],
    npcs: def.npcs || [],
    interactables: def.interactables || [],
    triggers: def.triggers || [],
    spawns: def.spawns || {},
    encounterCells: [],
    leafLitter: def.leafLitter || [],
  };
  return map;
}

export const key = (x, z) => `${x},${z}`;
export const inBounds = (map, x, z) => x >= 0 && z >= 0 && x < map.width && z < map.height;
const at = (map, x, z) => z * map.width + x;

export function setTile(map, x, z, h, surface) {
  if (!inBounds(map, x, z)) return;
  map.heights[at(map, x, z)] = h;
  if (surface !== undefined) map.surfaces[at(map, x, z)] = surface;
}

export function fillRect(map, x0, z0, x1, z1, h, surface) {
  for (let z = z0; z <= z1; z++) {
    for (let x = x0; x <= x1; x++) setTile(map, x, z, h, surface);
  }
}

export function getHeight(map, x, z) {
  if (!inBounds(map, x, z)) return 3;
  return map.heights[at(map, x, z)];
}

export function getSurface(map, x, z) {
  if (!inBounds(map, x, z)) return 'void';
  return map.surfaces[at(map, x, z)];
}

export function addStairs(map, x, z, dir, fromH, style = 'stone') {
  // 石阶所在格高度取上下坡中值（fromH 为低侧高度）
  const h = fromH + 0.5;
  const stair = { x, z, dir, lowH: fromH, highH: fromH + 1, h, style };
  setTile(map, x, z, h, 'stairs');
  map.stairIndex.set(key(x, z), stair);
  map.stairs.push(stair);
}

export function addStairsRect(map, x0, z0, x1, z1, dir, fromH, style = 'stone') {
  for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) addStairs(map, x, z, dir, fromH, style);
}

/** 水面高度（世界 y）。 */
export function waterBodyForCell(map, x, z) {
  const k = key(x, z);
  for (const body of map.waterBodies) {
    if (body.cellSet && body.cellSet.has(k)) return body;
  }
  return null;
}

export function finalizeWaterBodies(map) {
  for (const body of map.waterBodies) {
    body.cellSet = new Set((body.cells || []).map(([x, z]) => key(x, z)));
  }
}

export function isBridgeCell(map, x, z) {
  for (const b of map.bridges) {
    const r = b.tiles;
    if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return b;
  }
  return null;
}

export function isStairCell(map, x, z) {
  return map.stairIndex.get(key(x, z)) || null;
}

/** 地表是否允许站立（不含高度差判断）。 */
export function isFloor(map, x, z) {
  if (!inBounds(map, x, z)) return false;
  const s = getSurface(map, x, z);
  return !BLOCKED_SURFACES.has(s);
}

/** 相邻格之间是否可通行：目标可站立、高度差不超过半级（仅石阶/桥面可衔接 0.5 级）。 */
export function canStep(map, x0, z0, x1, z1) {
  if (!inBounds(map, x1, z1)) return false;
  if (Math.abs(x1 - x0) + Math.abs(z1 - z0) !== 1) return false;
  if (!isFloor(map, x0, z0) || !isFloor(map, x1, z1)) return false;
  const dh = Math.abs(getHeight(map, x0, z0) - getHeight(map, x1, z1));
  return dh <= MAX_STEP + 1e-4;
}

/**
 * 世界坐标 → 地面 y。
 * 石阶按坡向线性插值；桥面按拱高公式抬升；普通格取层级高度。
 */
export function groundYAt(map, wx, wz) {
  const W = map.width, H = map.height;
  const tx = Math.floor(wx / TILE);
  const tz = Math.floor(wz / TILE);
  if (tx < 0 || tz < 0 || tx >= W || tz >= H) return 0;
  const h = getHeight(map, tx, tz);
  const stair = isStairCell(map, tx, tz);
  if (stair) {
    const lx = (wx - tx * TILE) / TILE; // 0..1 west→east
    const lz = (wz - tz * TILE) / TILE; // 0..1 north→south
    let p = 0.5;
    if (stair.dir === 'N') p = 1 - lz; // 南低北高
    else if (stair.dir === 'S') p = lz;
    else if (stair.dir === 'E') p = lx;
    else if (stair.dir === 'W') p = 1 - lx;
    p = Math.max(0, Math.min(1, p));
    return (stair.lowH + p) * STEP_H;
  }
  const bridge = isBridgeCell(map, tx, tz);
  if (bridge) {
    const r = bridge.tiles;
    let u;
    if (bridge.axis === 'x') u = (wx - r.x0 * TILE) / ((r.x1 - r.x0 + 1) * TILE);
    else u = (wz - r.z0 * TILE) / ((r.z1 - r.z0 + 1) * TILE);
    u = Math.max(0, Math.min(1, u));
    return h * STEP_H + (bridge.arch || 0) * Math.sin(Math.PI * u);
  }
  return h * STEP_H;
}

export function tileCenter(tx, tz) {
  return [tx * TILE + TILE / 2, tz * TILE + TILE / 2];
}

/** 世界坐标 → 格子。 */
export function worldToTile(wx, wz) {
  return [Math.floor(wx / TILE), Math.floor(wz / TILE)];
}

/** 从起点做四向 BFS，返回可达格集合（不检查道具碰撞体，仅地形）。 */
export function floodFill(map, startTx, startTz) {
  const seen = new Set();
  if (!isFloor(map, startTx, startTz)) return seen;
  const q = [[startTx, startTz]];
  seen.add(key(startTx, startTz));
  while (q.length) {
    const [x, z] = q.shift();
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, nz = z + dz;
      if (seen.has(key(nx, nz))) continue;
      if (canStep(map, x, z, nx, nz)) {
        seen.add(key(nx, nz));
        q.push([nx, nz]);
      }
    }
  }
  return seen;
}

/** 格子中心到最近可达格（按 BFS 距离），供测试与调试。 */
export function unreachableTiles(map, startTx, startTz) {
  const reach = floodFill(map, startTx, startTz);
  const bad = [];
  for (let z = 0; z < map.height; z++) {
    for (let x = 0; x < map.width; x++) {
      if (isFloor(map, x, z) && !reach.has(key(x, z))) bad.push([x, z]);
    }
  }
  return bad;
}

/** 收集遭遇草丛格。 */
export function collectEncounterCells(map) {
  const cells = [];
  for (let z = 0; z < map.height; z++) {
    for (let x = 0; x < map.width; x++) {
      if (getSurface(map, x, z) === 'tallgrass' && isFloor(map, x, z)) cells.push([x, z]);
    }
  }
  map.encounterCells = cells;
  map.encounterSet = new Set(cells.map(([x, z]) => key(x, z)));
  return cells;
}

/** 圆形碰撞体：检查某世界坐标是否被道具/建筑阻挡（留出角色半径）。 */
export function blockedByCollider(map, wx, wz, radius = 0.34) {
  for (const c of map.colliders) {
    if (c.type === 'circle') {
      const dx = wx - c.x, dz = wz - c.z;
      if (dx * dx + dz * dz < (c.r + radius) * (c.r + radius)) return true;
    } else if (c.type === 'rect') {
      const nx = Math.max(c.x0, Math.min(wx, c.x1));
      const nz = Math.max(c.z0, Math.min(wz, c.z1));
      const dx = wx - nx, dz = wz - nz;
      if (dx * dx + dz * dz < radius * radius) return true;
    }
  }
  return false;
}

/** 世界坐标是否可站立（地形 + 碰撞体）。 */
export function canStandAt(map, wx, wz, radius = 0.34) {
  const [tx, tz] = worldToTile(wx, wz);
  if (!isFloor(map, tx, tz)) return false;
  if (blockedByCollider(map, wx, wz, radius)) return false;
  return true;
}
