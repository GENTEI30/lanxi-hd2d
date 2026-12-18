/**
 * 地图数据测试：连通性（含桥/石阶）、高低错落、不对称、河流横穿、遭遇区、地面高度函数。
 * 纯数据 + helpers，无 DOM 依赖，可直接 node --test 运行。
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { buildVillageMap } from '../src/data/maps/village.js';
import { buildWildMap } from '../src/data/maps/wild.js';
import {
  TILE, STEP_H, MAX_STEP, getHeight, getSurface, isFloor, isBridgeCell, isStairCell,
  floodFill, unreachableTiles, collectEncounterCells, groundYAt, worldToTile, canStandAt, key,
} from '../src/data/maps/helpers.js';

/** 格子中心的世界坐标。 */
const center = (tx, tz) => [tx * TILE + TILE / 2, tz * TILE + TILE / 2];

test('岚溪村：默认出生点可达全部可站立格（路径全联通）', () => {
  const map = buildVillageMap();
  assert.equal(map.id, 'village');
  const sp = map.spawns.default;
  const [tx, tz] = worldToTile(sp.x, sp.z);
  assert.ok(isFloor(map, tx, tz), '默认出生点必须落在可站立地表上');
  assert.deepEqual(unreachableTiles(map, tx, tz), []);
});

test('岚溪村：其余出生点（fromWild / checkpoint）同样全联通', () => {
  const map = buildVillageMap();
  for (const name of ['fromWild', 'checkpoint']) {
    const sp = map.spawns[name];
    assert.ok(sp, `缺少出生点 ${name}`);
    const [tx, tz] = worldToTile(sp.x, sp.z);
    assert.ok(isFloor(map, tx, tz), `${name} 落在不可站立的格子上`);
    assert.deepEqual(unreachableTiles(map, tx, tz), [], `${name} 出发存在不可达区域`);
  }
});

test('岚溪村：高低错落（至少 4 个层级 + 石阶过渡格）与不完全对称', () => {
  const map = buildVillageMap();
  const heights = new Set();
  let floor = 0;
  for (let z = 0; z < map.height; z++) {
    for (let x = 0; x < map.width; x++) {
      if (!isFloor(map, x, z)) continue;
      floor++;
      heights.add(Math.round(getHeight(map, x, z) * 100) / 100);
    }
  }
  assert.ok(heights.has(0) && heights.has(1) && heights.has(2) && heights.has(3), '应存在 0/1/2/3 四级台地');
  assert.ok(map.stairs.length >= 6, '应以多组石阶串联台地');
  for (const s of map.stairs) assert.ok(isStairCell(map, s.x, s.z), '石阶索引与格子应一致');
  assert.ok(floor > 900);

  // 不完全对称：镜像格在「是否可站立 / 高度」上大量不一致（若完全对称则错配率接近 0）
  let mirrorChecked = 0, mirrorDiff = 0;
  for (let z = 0; z < map.height; z++) {
    for (let x = 0; x < map.width / 2; x++) {
      const mx = map.width - 1 - x;
      const a = isFloor(map, x, z), b = isFloor(map, mx, z);
      if (!a && !b) continue;
      mirrorChecked++;
      if (a !== b || Math.abs(getHeight(map, x, z) - getHeight(map, mx, z)) > 1e-6) mirrorDiff++;
    }
  }
  assert.ok(mirrorDiff / mirrorChecked > 0.15, `镜像错配率过低（${(mirrorDiff / mirrorChecked).toFixed(3)}），村庄可能过于对称`);
});

test('岚溪村：含溪涧与月沼水面，木桥跨越溪流', () => {
  const map = buildVillageMap();
  assert.equal(map.bridges.length, 1);
  assert.ok(map.waterBodies.length >= 1);
  for (const b of map.bridges) {
    const r = b.tiles;
    assert.ok(isBridgeCell(map, r.x0, r.z0), '桥面格应登记为桥');
    for (let z = r.z0; z <= r.z1; z++) for (let x = r.x0; x <= r.x1; x++) {
      assert.equal(getSurface(map, x, z), 'bridge');
    }
  }
  const tb = map.bridges[0];
  const [cx, cz] = center(tb.tiles.x0, tb.tiles.z0);
  assert.ok(groundYAt(map, cx, cz) > getHeight(map, tb.tiles.x0, tb.tiles.z0) * STEP_H, '木桥应拱起');
});

test('雾隐山径：默认出生点可达全部可站立格，桥北祭坛台地可达', () => {
  const map = buildWildMap();
  assert.equal(map.id, 'wild');
  const sp = map.spawns.default;
  const [tx, tz] = worldToTile(sp.x, sp.z);
  assert.ok(isFloor(map, tx, tz));
  assert.deepEqual(unreachableTiles(map, tx, tz), []);
  // 从南岸出生点 BFS 能到达北岸祭坛高台（h=2）
  const reach = floodFill(map, tx, tz);
  const altar = map.buildings.find((b) => b.id === 'altar');
  assert.ok(altar, '应存在圣火祭坛建筑');
  const fp = altar.footprint;
  let altarReached = false;
  for (let z = fp[1]; z <= fp[3] && !altarReached; z++) {
    for (let x = fp[0]; x <= fp[2]; x++) {
      if (reach.has(key(x, z)) && Math.abs(getHeight(map, x, z) - 2) < 1e-6) { altarReached = true; break; }
    }
  }
  assert.ok(altarReached, '祭坛高台（h=2）必须从出生点可达（经石桥）');
});

test('雾隐山径：一条河流自西向东横穿整张地图，仅石桥可越过', () => {
  const map = buildWildMap();
  const river = map.waterBodies.find((b) => b.id === 'river');
  assert.ok(river, '应存在 river 水体');
  assert.ok(river.cells.length > 100, '河面格数应成规模');
  let xmin = Infinity, xmax = -Infinity;
  for (const [x, z] of river.cells) {
    xmin = Math.min(xmin, x);
    xmax = Math.max(xmax, x);
    // 石桥横跨处的河格地表为 bridge（河道从桥下穿过），其余必须是水面
    const s = getSurface(map, x, z);
    assert.ok(s === 'water' || (s === 'bridge' && isBridgeCell(map, x, z)), `河格 (${x},${z}) 地表异常：${s}`);
  }
  assert.ok(xmin <= 5 && xmax >= 50, `河流应横穿全图（实际 x∈[${xmin},${xmax}]）`);
  assert.ok(xmax - xmin > 40);

  // 对每个有河面的 x：河带（该列最北与最南水面之间）内唯一可站立的格子只能是石桥桥面，
  // 其余全部是不可站立的河心；配合上一测试的「河东/河西均被悬崖封住」，即仅石桥可越过。
  let bridgeCells = 0;
  for (let x = 4; x <= 51; x++) {
    const zs = river.cells.filter((c) => c[0] === x).map((c) => c[1]);
    if (!zs.length) continue;
    const z0 = Math.min(...zs), z1 = Math.max(...zs);
    for (let z = z0; z <= z1; z++) {
      if (!isFloor(map, x, z)) continue;
      assert.ok(
        isBridgeCell(map, x, z) && getSurface(map, x, z) === 'bridge',
        `河带内 (${x},${z}) 是可站立的「${getSurface(map, x, z)}」，可能形成绕开石桥的踏脚点`,
      );
      bridgeCells++;
    }
  }
  assert.ok(bridgeCells >= 9, `河带内的桥面格应 ≥9（实际 ${bridgeCells}）`);
  assert.equal(map.bridges[0].tiles.x0, 26);
  assert.equal(map.bridges[0].tiles.x1, 28);
  assert.equal((map.bridges[0].tiles.x1 - map.bridges[0].tiles.x0 + 1) * (map.bridges[0].tiles.z1 - map.bridges[0].tiles.z0 + 1), 18);
  // 河流两侧（x<4 或 x>51）为山体边界，不可能绕行
  for (let z = 0; z < map.height; z++) {
    for (let x = 0; x < 4; x++) assert.equal(isFloor(map, x, z), false, '西侧边界应不可通行');
    for (let x = 52; x < map.width; x++) assert.equal(isFloor(map, x, z), false, '东侧边界应不可通行');
  }
});

test('雾隐山径：桥面拱起、桥下仍是水，石阶线性过渡', () => {
  const map = buildWildMap();
  const b = map.bridges[0];
  assert.equal(b.kind, 'stone');
  const r = b.tiles;
  const midX = (r.x0 + r.x1 + 1) / 2 * TILE;
  const zStart = r.z0 * TILE, zEnd = (r.z1 + 1) * TILE;
  const yMid = groundYAt(map, midX, (zStart + zEnd) / 2);
  const yEnd = groundYAt(map, midX, zStart + 0.05);
  const base = getHeight(map, r.x0, r.z0) * STEP_H;
  assert.ok(Math.abs(yMid - (base + b.arch)) < 1e-3, `桥心高度应为基础 + 拱高（实际 ${yMid}）`);
  assert.ok(yMid - yEnd > b.arch * 0.8, '桥心应明显高于桥端');
  // 桥下河心格仍是水面（河道从桥下穿过）
  const under = [];
  for (let x = r.x0; x <= r.x1; x++) for (let z = r.z0; z <= r.z1; z++) {
    const river = map.waterBodies[0];
    if (river.cellSet.has(key(x, z))) under.push([x, z]);
  }
  assert.ok(under.length > 0, '桥下应保留水面格');
  // 石阶：北向石阶南低北高
  const st = map.stairs.find((s) => s.dir === 'N');
  assert.ok(st);
  const lo = groundYAt(map, st.x * TILE + 1, (st.z + 1) * TILE - 0.05);
  const hi = groundYAt(map, st.x * TILE + 1, st.z * TILE + 0.05);
  assert.ok(hi > lo, 'N 向石阶应北高南低');
  assert.ok(Math.abs(hi - lo) - STEP_H < 0.18, '石阶两端高差接近一级台地');
  // 单级高差阈值：普通格 0→1 不可直接跨越，需借石阶
  assert.ok(MAX_STEP < STEP_H);
});

test('雾隐山径：高草遭遇区全部落在可站立的高草格上', () => {
  const map = buildWildMap();
  const cells = collectEncounterCells(map);
  assert.ok(cells.length > 80, `遭遇草格过少（${cells.length}）`);
  for (const [x, z] of cells) {
    assert.equal(getSurface(map, x, z), 'tallgrass');
    assert.ok(isFloor(map, x, z));
  }
  assert.equal(map.encounterSet.size, cells.length);
  // 村内不设遭遇
  const village = buildVillageMap();
  assert.equal(collectEncounterCells(village).length, 0);
});

test('世界坐标站立判定：出生点可站、河心不可站、桥面可站', () => {
  const wild = buildWildMap();
  const sp = wild.spawns.default;
  assert.ok(canStandAt(wild, sp.x, sp.z), '山径出生点应可站立');
  // 河心（非桥）不可站立
  const river = wild.waterBodies[0];
  const [wx, wz] = river.cells.find(([x, z]) => !isBridgeCell(wild, x, z) && x < 20) || river.cells[0];
  const [cx, cz] = center(wx, wz);
  assert.equal(canStandAt(wild, cx, cz), false, '河心水面不可站立');
  // 桥面中心可站立
  const b = wild.bridges[0].tiles;
  const [bx, bz] = center(Math.floor((b.x0 + b.x1) / 2), Math.floor((b.z0 + b.z1) / 2));
  assert.ok(canStandAt(wild, bx, bz), '石桥桥面应可站立');

  const village = buildVillageMap();
  for (const name of Object.keys(village.spawns)) {
    const s = village.spawns[name];
    assert.ok(canStandAt(village, s.x, s.z), `村内出生点 ${name} 被碰撞体或地形阻挡`);
  }
});

test('地图数据自洽：席位/触发器/NPC 均合法', () => {
  for (const map of [buildVillageMap(), buildWildMap()]) {
    for (const t of map.triggers) {
      assert.ok(t.id && t.type && Array.isArray(t.rect) && t.rect.length === 4, `触发器 ${t.id} 缺少矩形范围`);
      assert.ok(t.rect[0] < t.rect[2] && t.rect[1] < t.rect[3]);
    }
    // NPC 与交互物只校验地形（他们可与自身道具的碰撞体相邻），出生点另由上一测试校验碰撞体
    const floorAt = (x, z) => { const [tx, tz] = worldToTile(x, z); return isFloor(map, tx, tz); };
    for (const n of map.npcs) {
      assert.ok(n.id && n.dialogue, 'NPC 需有 id 与对话 id');
      assert.ok(floorAt(n.x, n.z), `NPC ${n.id} 未站在可站立地表上`);
    }
    for (const it of map.interactables) {
      assert.ok(it.id && it.range > 0, `交互物 ${it.id} 缺少范围`);
      assert.ok(floorAt(it.x, it.z), `交互物 ${it.id} 未站在可站立地表上`);
    }
    for (const b of map.buildings) {
      assert.ok(b.type && Array.isArray(b.footprint) && b.footprint.length === 4, `建筑 ${b.id} 数据不完整`);
    }
    for (const p of map.props) assert.ok(p.type && Number.isFinite(p.x) && Number.isFinite(p.z), '道具坐标须为数值');
  }
  // 村 → 山径 → 村 的出口互相指向正确
  const village = buildVillageMap();
  const wild = buildWildMap();
  const vExit = village.triggers.find((t) => t.id === 'village_exit');
  const wExit = wild.triggers.find((t) => t.id === 'wild_exit');
  assert.equal(vExit.targetMap, 'wild');
  assert.ok(wild.spawns[vExit.targetSpawn], '山径应有对应村口的出生点');
  assert.equal(wExit.targetMap, 'village');
  assert.ok(village.spawns[wExit.targetSpawn], '村内应有对应山径出口的出生点');
});
