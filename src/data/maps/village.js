/**
 * 岚溪村 —— 新手村地图数据（44×36 格，单格 2 世界单位，高差 0.9/层）。
 *
 * 设计要点：
 *  - 不完全对称：南低北高、西侧药圃与竹丛、东侧茶肆与月沼，主轴折线攀升。
 *  - 高低错落：低地(0) → 梯田台地(1) → 上院(2) → 望山丘(3)，以 6 组石阶串联。
 *  - 山径连通：村口石坊 → 打谷场 → 西/东台地 → 守火祠上院 → 望山亭；东西台地另由溪上木桥相连成环。
 *  - 水系：东侧溪涧（x=23 纵贯，木桥跨越）与低地月沼（荷花池）。
 */
import {
  createMap, setTile, fillRect, addStairsRect, finalizeWaterBodies, collectEncounterCells,
  key, isFloor, isStairCell, isBridgeCell,
} from './helpers.js';

export function buildVillageMap() {
  const W = 44, H = 36;
  const map = createMap({
    id: 'village',
    name: '岚溪村',
    subtitle: 'LANXI VILLAGE · 山间台地',
    chapterLabel: '奥鲁斯特拉东境',
    width: W,
    height: H,
    music: 'village',
    ambient: { leaves: 'maple', fireflies: 14, mist: 0.25, tint: 'warm' },
    groundTheme: {
      base: ['ground_grass_a', 'ground_grass_b', 'ground_grass_c'],
      rim: 'ground_grass_dark',
      path: ['ground_path_a', 'ground_path_b', 'ground_path_c'],
      stone: 'ground_flagstone_b',
      plaza: 'ground_plaza_a',
      field: 'ground_field',
      sand: 'ground_sand',
      tallgrass: 'ground_tallgrass',
    },
  });

  // -------------------------------------------------------------------------
  // 1. 地形高度与基础地表
  // -------------------------------------------------------------------------
  fillRect(map, 0, 0, W - 1, H - 1, 3, 'cliff');      // 四周边界山体
  fillRect(map, 4, 25, 39, 33, 0, 'grass');           // 南部低地
  fillRect(map, 4, 16, 39, 16, 1, 'grass');           // 上院崖前缓冲带
  fillRect(map, 4, 17, 22, 24, 1, 'grass');           // 西台地（中段）
  fillRect(map, 24, 17, 39, 24, 1, 'grass');          // 东台地
  fillRect(map, 23, 17, 23, 24, 0, 'water');          // 溪涧河床（x=23 纵贯）
  fillRect(map, 4, 4, 39, 15, 2, 'grass');            // 上院台地
  fillRect(map, 28, 5, 36, 9, 3, 'grass');            // 望山丘（最高层）
  fillRect(map, 17, 34, 18, 35, 0, 'path');           // 村口南向通道（切穿边界山体）

  // 月沼（荷花池）
  const pondCells = [];
  const pondRows = { 28: [34, 37], 29: [33, 38], 30: [33, 38], 31: [33, 38], 32: [34, 37] };
  for (const [zStr, [xa, xb]] of Object.entries(pondRows)) {
    const z = Number(zStr);
    for (let x = xa; x <= xb; x++) {
      setTile(map, x, z, -1, 'water');
      pondCells.push([x, z]);
    }
  }
  // 溪涧南端叠石跌水口
  setTile(map, 23, 25, 0, 'cliff');

  // 石阶（全部为 2 格宽石阶，dir='N' 表示南低北高）
  addStairsRect(map, 12, 25, 13, 25, 'N', 0, 'stone'); // 低地 → 西台地
  addStairsRect(map, 28, 25, 29, 25, 'N', 0, 'stone'); // 低地 → 东台地
  addStairsRect(map, 10, 16, 11, 16, 'N', 1, 'stone'); // 西台地 → 上院
  addStairsRect(map, 33, 16, 34, 16, 'N', 1, 'stone'); // 东台地 → 上院（东阶）
  addStairsRect(map, 31, 10, 32, 10, 'N', 2, 'stone'); // 上院 → 望山丘

  // 木桥：溪涧 (23,21) 单格跨越
  setTile(map, 23, 21, 1, 'bridge');

  // -------------------------------------------------------------------------
  // 2. 山径、广场与田垄
  // -------------------------------------------------------------------------
  // 只改地表、不改高度（高度 undefined 会破坏网格，禁止用 fillRect 铺地表）
  function surf(x0, z0, x1, z1, s) {
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        const i = z * W + x;
        if (isStairCell(map, x, z) || isBridgeCell(map, x, z)) continue;
        map.surfaces[i] = s;
      }
    }
  }

  // —— 低地 ——
  surf(15, 28, 20, 31, 'plaza');      // 村口打谷场
  surf(17, 32, 18, 33, 'stone');      // 石坊前通道
  surf(12, 26, 13, 28, 'path');       // 西阶前山径
  surf(12, 29, 14, 29, 'path');
  surf(28, 26, 29, 28, 'path');       // 东阶前山径
  surf(21, 29, 28, 29, 'path');       // 打谷场 → 东阶 / 月沼
  surf(29, 30, 31, 30, 'path');       // 通往月沼栈台
  surf(4, 30, 10, 32, 'field');       // 西侧菜畦（三垄）

  // —— 西台地 ——
  surf(14, 19, 20, 22, 'plaza');      // 古枫广场
  surf(12, 23, 13, 24, 'path');       // 西阶顶 → 广场
  surf(10, 17, 11, 20, 'path');       // 上院石阶 → 广场西
  surf(11, 21, 13, 22, 'path');
  surf(6, 22, 13, 22, 'path');        // 横向支路（通往听泉居 / 西民居）
  surf(21, 21, 22, 21, 'path');       // 广场 → 溪上木桥

  // —— 东台地 ——
  surf(28, 24, 29, 24, 'path');       // 东阶顶
  surf(28, 23, 34, 23, 'path');       // 东台地南路
  surf(24, 21, 32, 21, 'path');       // 木桥 → 铁匠铺前街
  surf(33, 17, 34, 23, 'path');       // 东台地纵街（上院东阶 → 茶肆前）
  surf(33, 17, 34, 18, 'stone');      // 东阶落脚平台
  surf(35, 22, 37, 23, 'stone');      // 歇云居前石坪

  // —— 上院 ——
  surf(6, 9, 15, 13, 'plaza');        // 守火祠前庭
  surf(10, 14, 11, 15, 'path');       // 前庭 → 上院石阶
  surf(16, 13, 19, 13, 'path');
  surf(19, 9, 19, 12, 'path');        // 岑宅门前石径
  surf(20, 11, 22, 11, 'path');
  surf(22, 12, 26, 12, 'path');       // 上院主径（微弯）
  surf(26, 11, 32, 11, 'path');
  surf(24, 8, 24, 11, 'path');        // 百草庐门前
  surf(31, 9, 32, 9, 'stone');        // 望山丘落脚
  surf(32, 12, 33, 14, 'path');       // 东阶支路 → 上院主径
  surf(33, 15, 33, 15, 'path');

  // -------------------------------------------------------------------------
  // 3. 水体
  // -------------------------------------------------------------------------
  const streamCells = [];
  for (let z = 17; z <= 24; z++) {
    if (z === 21) continue; // 木桥覆盖处
    streamCells.push([23, z]);
  }
  map.waterBodies = [
    {
      id: 'stream', level: 0.35, flow: [0.02, 0.26], speed: 1.0,
      deep: [0.10, 0.30, 0.36], shallow: [0.24, 0.52, 0.52], foam: [0.80, 0.95, 0.92],
      glint: 0.75, cells: streamCells,
    },
    {
      id: 'pond', level: -0.55, flow: [0.02, 0.012], speed: 0.45,
      deep: [0.08, 0.24, 0.31], shallow: [0.20, 0.46, 0.50], foam: [0.78, 0.92, 0.90],
      glint: 0.6, cells: pondCells,
    },
  ];
  finalizeWaterBodies(map);

  // 桥（视觉与 groundY 拱高）
  map.bridges = [
    { id: 'villageBridge', kind: 'wood', axis: 'x', arch: 0.10, tiles: { x0: 23, x1: 23, z0: 21, z1: 21 } },
  ];

  // -------------------------------------------------------------------------
  // 4. 建筑（足迹用于碰撞体、屋檐、小地图与模型工厂）
  // -------------------------------------------------------------------------
  const build = (o) => {
    const [x0, z0, x1, z1] = o.footprint;
    o.x = x0 * 2 + (x1 - x0 + 1);
    o.z = z0 * 2 + (z1 - z0 + 1);
    o.baseY = o.baseY ?? null;
    return o;
  };
  const buildings = [
    build({ id: 'shrine', type: 'shrine', name: '守火祠', footprint: [7, 5, 11, 7], baseY: 1.8, sign: 'sign_shrine', rot: 0 }),
    build({ id: 'house_elder', type: 'house', name: '岑宅', footprint: [17, 5, 21, 8], baseY: 1.8, sign: 'sign_elder', style: 'plaster', twoStorey: false, lit: true, rot: 0 }),
    build({ id: 'herb_hut', type: 'herbHut', name: '百草庐', footprint: [23, 5, 26, 7], baseY: 1.8, sign: 'sign_herb', rot: 0 }),
    build({ id: 'pavilion', type: 'pavilion', name: '望山亭', footprint: [31, 6, 33, 8], baseY: 2.7, sign: 'sign_pavilion', rot: 0 }),
    build({ id: 'tea_house', type: 'teaHouse', name: '歇云居', footprint: [35, 18, 39, 21], baseY: 0.9, sign: 'sign_teahouse', twoStorey: true, lit: true, rot: 0 }),
    build({ id: 'smithy', type: 'smithy', name: '铁匠铺', footprint: [25, 18, 28, 20], baseY: 0.9, sign: 'sign_smithy', rot: 0 }),
    build({ id: 'mid_house', type: 'house', name: '听泉居', footprint: [5, 19, 8, 21], baseY: 0.9, sign: 'sign_cottage', style: 'warm', twoStorey: false, lit: true, rot: 0 }),
    build({ id: 'low_house', type: 'house', name: '田舍', footprint: [5, 26, 8, 28], baseY: 0.0, sign: null, style: 'plain', twoStorey: false, lit: false, rot: 0 }),
  ];
  map.buildings = buildings;

  // 建筑占地碰撞（略内缩；守火祠含台基）
  const rectCollider = (b, insetX = 0.25, insetZ0 = 0.25, insetZ1 = 0.18) => {
    const [fx0, fz0, fx1, fz1] = b.footprint;
    return { type: 'rect', x0: fx0 * 2 + insetX, z0: fz0 * 2 + insetZ0, x1: (fx1 + 1) * 2 - insetX, z1: (fz1 + 1) * 2 - insetZ1, tag: b.id };
  };
  map.colliders = [];
  for (const b of buildings) {
    if (b.id === 'shrine') {
      map.colliders.push({ type: 'rect', x0: 12.7, z0: 8.2, x1: 25.3, z1: 17.2, tag: 'shrine' });
    } else if (b.id === 'pavilion') {
      map.colliders.push({ type: 'rect', x0: 61.8, z0: 11.8, x1: 68.2, z1: 18.2, tag: 'pavilion' });
    } else {
      map.colliders.push(rectCollider(b));
    }
  }
  // 溪上木桥两端桥栏（限制在桥面内）
  map.colliders.push({ type: 'rect', x0: 46.0, z0: 40.6, x1: 48.0, z1: 41.85, tag: 'bridgeRailN' });
  map.colliders.push({ type: 'rect', x0: 46.0, z0: 44.15, x1: 48.0, z1: 45.4, tag: 'bridgeRailS' });

  // 石坊立柱（不挡中间 4 单位宽通道）
  for (const dx of [-2.45, 2.45, -5.7, 5.7]) {
    map.colliders.push({ type: 'circle', x: 36 + dx, z: 66.4, r: 0.42, tag: 'gatePost' });
  }

  // -------------------------------------------------------------------------
  // 5. 植被（手工点位；边界山体另由 rimForest 自动林带补充）
  // -------------------------------------------------------------------------
  const tree = (kind, x, z, opts = {}) => ({ kind, x, z, ...opts });
  const addTreeCol = (x, z, r = 0.55) => map.colliders.push({ type: 'circle', x, z, r, tag: 'tree' });
  map.trees = [
    // 上院
    tree('ginkgo', 11.2, 9.5, { scale: 1.2, collider: 0.75 }),
    tree('maple_red', 27.2, 10.2, { scale: 0.95, collider: 0.6 }),
    tree('maple_orange', 33.0, 8.6, { scale: 1.0, collider: 0.55 }),
    tree('peach', 45.0, 11.6, { scale: 0.95, collider: 0.5 }),
    tree('maple_gold', 55.0, 9.6, { scale: 0.95, collider: 0.55 }),
    tree('bamboo', 8.3, 14.6, { scale: 0.95, collider: 0.55 }),
    tree('bamboo_b', 9.2, 16.8, { scale: 0.9, collider: 0.55 }),
    tree('bamboo', 8.0, 17.6, { scale: 0.8, collider: 0.55 }),
    tree('peach_b', 46.8, 23.4, { scale: 0.86, collider: 0.45 }),
    tree('maple_red_b', 41.4, 27.8, { scale: 0.9, collider: 0.5 }),
    // 望山丘
    tree('maple_red', 59.6, 12.3, { scale: 1.0, collider: 0.6 }),
    tree('ginkgo_b', 72.2, 12.6, { scale: 1.0, collider: 0.6 }),
    tree('maple_orange_b', 71.6, 18.9, { scale: 0.86, collider: 0.5 }),
    // 东台地
    tree('maple_gold_b', 59.2, 35.3, { scale: 0.86, collider: 0.5 }),
    tree('maple_orange', 52.2, 34.9, { scale: 0.95, collider: 0.55 }),
    tree('maple_red_b', 70.6, 35.2, { scale: 0.9, collider: 0.5 }),
    tree('peach', 77.4, 47.2, { scale: 0.9, collider: 0.5 }),
    tree('bamboo', 79.1, 34.9, { scale: 0.85, collider: 0.5 }),
    // 西台地
    tree('maple_red', 35.2, 40.5, { scale: 1.1, collider: 0.9 }),   // 广场古枫
    tree('maple_orange', 26.8, 36.8, { scale: 0.95, collider: 0.55 }),
    tree('peach_b', 24.0, 36.9, { scale: 0.85, collider: 0.45 }),
    tree('maple_gold', 8.8, 34.9, { scale: 0.9, collider: 0.55 }),
    tree('maple_orange_b', 44.3, 35.2, { scale: 0.86, collider: 0.5 }),
    tree('bamboo_b', 8.8, 39.3, { scale: 0.9, collider: 0.55 }),
    tree('bamboo', 8.8, 42.5, { scale: 0.85, collider: 0.55 }),
    // 低地
    tree('peach', 19.6, 53.6, { scale: 0.95, collider: 0.5 }),
    tree('peach', 70.4, 55.0, { scale: 0.95, collider: 0.5 }),
    tree('peach_b', 78.8, 64.9, { scale: 0.9, collider: 0.5 }),
    tree('maple_orange', 52.2, 54.3, { scale: 0.95, collider: 0.55 }),
    tree('maple_red_b', 43.4, 66.4, { scale: 0.9, collider: 0.5 }),
    tree('maple_gold_b', 29.4, 65.7, { scale: 0.82, collider: 0.5 }),
    tree('ginkgo_b', 76.6, 68.4, { scale: 0.86, collider: 0.5 }),
    tree('maple_orange_b', 63.4, 68.2, { scale: 0.86, collider: 0.5 }),
  ];
  for (const t of map.trees) if (t.collider) addTreeCol(t.x, t.z, t.collider);
  // 边界山体自动林带
  map.rimForest = {
    seed: 202601, cellChance: 0.62,
    kinds: ['pine', 'pine_b', 'maple_red', 'maple_orange', 'maple_gold', 'ginkgo', 'bamboo', 'pine'],
    exclude: [[17, 34], [18, 34], [17, 35], [18, 35]],
    scale: [1.0, 1.18],
  };

  // -------------------------------------------------------------------------
  // 6. 道具 / 陈设 / 围栏
  // -------------------------------------------------------------------------
  const P = (type, x, z, extra = {}) => ({ type, x, z, ...extra });
  map.props = [
    // 守火祠前庭
    P('stone_lantern', 13.4, 19.2), P('stone_lantern', 28.8, 19.2),
    P('brazier', 28.0, 21.6, { big: true }),
    P('offering_rope', 19.0, 17.8),
    // 古枫广场
    P('well', 30.9, 41.3), P('notice_board', 41.1, 39.5, { rot: -0.18 }),
    P('bench', 32.4, 43.8, { rot: 0.25 }), P('bench', 38.2, 43.8, { rot: -0.25 }),
    P('stone_lantern', 29.4, 45.0), P('stone_lantern', 41.1, 45.1),
    P('flower_pot', 27.2, 38.6), P('flower_pot', 42.3, 38.6),
    // 打谷场 / 村口
    P('stone_lantern', 31.1, 57.2), P('stone_lantern', 40.9, 57.2),
    P('signpost', 32.0, 59.3, { id: 'signpost_arrival' }),
    P('market_stall', 39.4, 59.2, { rot: 0, banner: 'banner_food' }),
    P('crates', 41.0, 61.2), P('barrel', 30.6, 61.0), P('barrel', 31.2, 61.6, { small: true }),
    P('hay_bale', 23.3, 63.2), P('hay_bale', 22.4, 64.1, { rot: 0.5 }),
    P('hay_bale', 9.4, 58.6, { rot: -0.2 }),
    // 田舍 / 菜畦
    P('laundry', 19.2, 54.2, { x1: 21.8, z1: 55.6 }),
    P('fence', 8.6, 59.7, { x1: 15.2, z1: 59.7 }), P('fence', 16.4, 59.7, { x1: 22.2, z1: 59.7 }),
    P('fence', 8.0, 60.0, { x1: 8.0, z1: 66.6 }),
    // 月沼
    P('dock', 66.3, 61.0, { w: 4.4, d: 2.8 }),
    P('lotus', 67.2, 58.4), P('lotus', 72.6, 58.2, { flower: true }),
    P('lotus', 70.2, 62.8, { flower: true }), P('lotus', 75.2, 63.4), P('lotus', 69.0, 60.4),
    P('pond_rock', 65.2, 63.2), P('pond_rock', 77.0, 57.2, { small: true }), P('pond_rock', 76.4, 64.4),
    P('reeds', 66.6, 56.7), P('reeds', 77.4, 60.4), P('reeds_b', 64.6, 57.0),
    // 溪涧叠石
    P('stream_rock', 47.0, 38.6), P('stream_rock', 47.2, 45.4, { small: true }),
    P('stream_rock', 46.6, 49.2), P('reeds', 45.3, 49.6), P('reeds_b', 48.7, 36.4),
    P('waterfall', 47.0, 50.2),
    // 东台地
    P('tea_table', 71.0, 46.7), P('tea_table', 73.8, 46.8),
    P('banner_pole', 69.4, 43.5, { kind: 'banner_tea' }),
    P('weapon_rack', 48.9, 40.6, { rot: 0.08 }), P('barrel', 58.9, 40.8), P('anvil', 49.6, 42.9),
    P('flower_pot', 69.4, 44.6, { small: true }),
    // 上院 / 居民点
    P('flower_pot', 34.4, 19.2), P('flower_pot', 43.8, 19.2),
    P('herb_rack', 55.6, 24.6, { rot: 0.05 }), P('herb_rack', 56.9, 24.9, { rot: -0.04 }),
    P('bamboo_fence', 54.4, 22.2, { x1: 58.2, z1: 22.2 }),
    P('basket', 54.9, 23.8), P('basket', 58.2, 23.4, { rot: 0.4 }),
    P('banner_pole', 55.4, 18.2, { kind: 'banner_herb' }),
    P('stone_lantern', 23.0, 19.6, { small: true }),
    P('bamboo_fence', 45.2, 22.4, { x1: 45.2, z1: 26.6 }),
    // 望山丘
    P('stone_lantern', 62.4, 21.2), P('stone_lantern', 66.6, 21.2),
    // 护栏（台地边缘，避开石阶）
    P('railing', 8.4, 49.86, { x1: 23.6, z1: 49.86, style: 'stone' }),
    P('railing', 28.4, 49.86, { x1: 45.2, z1: 49.86, style: 'stone' }),
    P('railing', 60.4, 49.86, { x1: 79.4, z1: 49.86, style: 'stone' }),
    P('railing', 56.4, 19.84, { x1: 61.6, z1: 19.84, style: 'wood' }),
    P('railing', 66.4, 19.84, { x1: 73.4, z1: 19.84, style: 'wood' }),
    // 村口石坊（四柱三间；碰撞体见上）
    P('gate', 36.0, 66.4, { span: 11.4, sign: 'sign_gate' }),
  ];
  // 由道具自动派生的碰撞体
  const propCol = (type, x, z, r) => map.colliders.push({ type: 'circle', x, z, r, tag: type });
  propCol('well', 30.9, 41.3, 0.95);
  propCol('notice_board', 41.1, 39.5, 0.6);
  propCol('brazier', 28.0, 21.6, 0.62);
  propCol('stone_lantern', 13.4, 19.2, 0.36); propCol('stone_lantern', 28.8, 19.2, 0.36);
  propCol('stone_lantern', 29.4, 45.0, 0.34); propCol('stone_lantern', 41.1, 45.1, 0.34);
  propCol('stone_lantern', 31.1, 57.2, 0.36); propCol('stone_lantern', 40.9, 57.2, 0.36);
  propCol('stone_lantern', 62.4, 21.2, 0.36); propCol('stone_lantern', 66.6, 21.2, 0.36);
  propCol('stone_lantern', 23.0, 19.6, 0.28);
  propCol('tea_table', 71.0, 46.7, 0.9); propCol('tea_table', 73.8, 46.8, 0.9);
  propCol('bench', 32.4, 43.8, 0.55); propCol('bench', 38.2, 43.8, 0.55);
  propCol('market_stall', 39.4, 59.3, 1.15);
  propCol('crates', 41.0, 61.2, 0.55); propCol('barrel', 30.6, 61.0, 0.45); propCol('barrel', 58.9, 40.8, 0.4);
  propCol('hay_bale', 23.3, 63.2, 0.6); propCol('hay_bale', 22.4, 64.1, 0.55); propCol('hay_bale', 9.4, 58.6, 0.6);
  propCol('weapon_rack', 48.9, 40.6, 0.55); propCol('anvil', 49.6, 42.9, 0.38);
  propCol('herb_rack', 55.6, 24.6, 0.6); propCol('herb_rack', 56.9, 24.9, 0.6);
  propCol('basket', 54.9, 23.8, 0.3); propCol('basket', 58.2, 23.4, 0.3);
  propCol('signpost', 32.0, 59.3, 0.3);
  propCol('flower_pot', 27.2, 38.6, 0.28); propCol('flower_pot', 42.3, 38.6, 0.28);

  // -------------------------------------------------------------------------
  // 7. NPC 与可交互物
  // -------------------------------------------------------------------------
  map.npcs = [
    { id: 'elder', name: '岑伯', x: 21.4, z: 23.6, facing: 'down', dialogue: 'elder', marker: true },
    { id: 'he', name: '阿禾', x: 39.4, z: 44.5, facing: 'left', dialogue: 'he' },
    { id: 'liu', name: '柳婶', x: 68.7, z: 45.0, facing: 'down', dialogue: 'liu' },
    { id: 'qin', name: '老秦', x: 59.5, z: 40.9, facing: 'left', dialogue: 'qin' },
    { id: 'heng', name: '阿蘅', x: 51.0, z: 23.5, facing: 'down', dialogue: 'heng' },
    { id: 'shen', name: '沈夫子', x: 69.8, z: 16.6, facing: 'left', dialogue: 'shen' },
  ];
  map.interactables = [
    { id: 'notice_board', type: 'board', x: 40.6, z: 40.4, range: 2.0, label: '查看告示' },
    { id: 'well', type: 'well', x: 30.9, z: 42.5, range: 1.9, label: '查看古井' },
    { id: 'brazier', type: 'brazier', x: 28.0, z: 22.6, range: 2.0, label: '查看香炉' },
    { id: 'signpost_arrival', type: 'signpost', x: 32.0, z: 59.3, range: 1.8, label: '阅读路牌' },
    { id: 'pond_view', type: 'pond', x: 64.0, z: 61.0, range: 2.2, label: '眺望月沼' },
    { id: 'shrine_steps', type: 'shrine', x: 19.0, z: 17.9, range: 2.4, label: '参拜守火祠' },
    { id: 'market_stall', type: 'stall', x: 39.4, z: 61.0, range: 2.2, label: '看看货摊' },
  ];

  // -------------------------------------------------------------------------
  // 8. 触发器、出生点、环境
  // -------------------------------------------------------------------------
  map.triggers = [
    { id: 'village_exit', type: 'exit', rect: [34.1, 69.0, 37.9, 71.8], targetMap: 'wild', targetSpawn: 'fromVillage' },
  ];
  // 出生点均选在「石坊不在镜头与主角之间」的开阔处：相机固定在主角南侧 20 单位上方俯视，
  // 若出生在石坊北侧近处，石坊屋顶与两侧大树会在前景遮住主角与村落。
  map.spawns = {
    default: { x: 36.0, z: 47.0, facing: 'up' },      // 打谷场（开场）
    fromWild: { x: 36.0, z: 47.6, facing: 'up' },     // 自山径穿过石坊回到打谷场
    checkpoint: { x: 19.0, z: 26.2, facing: 'up' },   // 败北后在守火祠前醒来
  };
  map.leafLitter = [
    { x: 35.2, z: 40.5, r: 5.2, kind: 'red' },
    { x: 19.0, z: 19.5, r: 6.5, kind: 'gold' },
    { x: 27.2, z: 10.2, r: 4.0, kind: 'red' },
    { x: 59.6, z: 12.3, r: 4.5, kind: 'red' },
    { x: 70.4, z: 55.0, r: 3.8, kind: 'pink' },
    { x: 72.2, z: 12.6, r: 4.2, kind: 'gold' },
  ];

  collectEncounterCells(map);
  return map;
}

export default buildVillageMap;
