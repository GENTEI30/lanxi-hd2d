/**
 * 雾隐山径 —— 村外地图（56×44 格，单格 2 世界单位）。
 *
 * 设计要点：
 *  - 一条自西向东横穿全图的河流（宽 3~4 格，河床下切 0.9），中央三格宽石拱桥（x=26..28, z=20..25）跨越。
 *  - 南岸：入口山径 → 三岔口（西上小丘宝箱 / 东往河湾渡口）→ 石牌坊 → 石桥；东侧河湾有木栈桥与渡船。
 *  - 北岸：石阶 → 梯田台地 → 之字山径 → 祭坛高台（h=2）上的圣火祭坛；东侧林间空地藏有第二个宝箱。
 *  - 高草区为遭遇战区域；祭坛前触发首领「雾魇」。
 */
import {
  createMap, setTile, fillRect, addStairsRect, finalizeWaterBodies, collectEncounterCells,
  getSurface, getHeight, isStairCell, isBridgeCell, key,
} from './helpers.js';

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function riverCenterAt(x) {
  const damp = Math.max(0, Math.min(1, 1 - (Math.abs(x - 27) - 3) / 4)); // x∈[24,30] 全阻尼
  const baseC = 22.8 + 1.25 * Math.sin((x - 4) * 0.21) + 0.55 * Math.sin(x * 0.43 + 1.2);
  return 22.5 + (baseC - 22.5) * (1 - damp * 0.82);
}

export function riverHalfWidthAt(x) {
  const damp = Math.max(0, Math.min(1, 1 - (Math.abs(x - 27) - 3) / 4));
  const hwBase = 1.55 + 0.3 * Math.sin(x * 0.37 + 0.5);
  return hwBase + (1.55 - hwBase) * damp;
}

export function buildWildMap() {
  const W = 56, H = 44;
  const map = createMap({
    id: 'wild',
    name: '雾隐山径',
    subtitle: 'MISTVEIL PASS · 村外',
    chapterLabel: '岚溪村外 · 雾隐山径',
    width: W,
    height: H,
    music: 'wild',
    ambient: { leaves: 'autumn', fireflies: 22, mist: 0.75, tint: 'cool' },
    groundTheme: {
      base: ['ground_grass_a', 'ground_grass_gold', 'ground_grass_b'],
      rim: 'ground_grass_dark',
      path: ['ground_path_a', 'ground_path_b', 'ground_path_c'],
      stone: 'ground_flagstone_c',
      plaza: 'ground_flagstone_c',
      tallgrass: 'ground_tallgrass',
      sand: 'ground_sand',
    },
  });

  // -------------------------------------------------------------------------
  // 1. 基础地形
  // -------------------------------------------------------------------------
  fillRect(map, 0, 0, W - 1, H - 1, 3, 'cliff');        // 四周山体边界
  fillRect(map, 4, 26, 51, 40, 0, 'grass');             // 南岸低地
  fillRect(map, 26, 41, 29, 43, 0, 'path');             // 南入口通道（切穿边界）
  fillRect(map, 7, 30, 19, 35, 1, 'grass');             // 西侧小丘
  fillRect(map, 4, 17, 51, 19, 0, 'grass');             // 北岸河滩带
  fillRect(map, 4, 4, 51, 16, 1, 'grass');              // 北岸台地
  // 祭坛高台（椭圆高地，h=2；z 4..10）
  for (let z = 4; z <= 10; z++) {
    for (let x = 4; x <= 51; x++) {
      const dx = (x + 0.5 - 25.5) / 11.0;
      const dz = (z + 0.5 - 7.6) / 3.9;
      if (dx * dx + dz * dz <= 1) setTile(map, x, z, 2, 'grass');
    }
  }
  // 北岸石阶落脚：z=17 的两格抬到台地高度，与 z=18 石阶衔接
  setTile(map, 26, 17, 1, 'grass');
  setTile(map, 27, 17, 1, 'grass');

  // 河北带先铺成低地：河道为曲线，若留下基础填充的 h=3「cliff」会在河心立起石柱
  fillRect(map, 4, 20, 51, 25, 0, 'grass');             // 河道缓冲带（随后被水面/沙洲覆盖）

  // -------------------------------------------------------------------------
  // 2. 河流（先算河道，再放桥面）
  // -------------------------------------------------------------------------
  const riverCells = [];
  const riverSet = new Set();
  for (let x = 4; x <= 51; x++) {
    const c = riverCenterAt(x);
    const hw = riverHalfWidthAt(x);
    for (let z = 18; z <= 27; z++) {
      if (Math.abs(z - c) <= hw) {
        setTile(map, x, z, -1, 'water');
        riverCells.push([x, z]);
        riverSet.add(key(x, z));
      }
    }
  }
  // 石拱桥（覆盖 z 20..25, x 26..28）；河道仍从桥下穿过
  map.bridges = [
    { id: 'wildBridge', kind: 'stone', axis: 'z', arch: 0.62, tiles: { x0: 26, x1: 28, z0: 20, z1: 25 } },
  ];
  for (let z = 20; z <= 25; z++) for (let x = 26; x <= 28; x++) setTile(map, x, z, 0, 'bridge');

  map.waterBodies = [
    {
      id: 'river', level: -0.35, flow: [0.40, 0.03], speed: 1.05,
      deep: [0.06, 0.24, 0.32], shallow: [0.16, 0.41, 0.46], foam: [0.80, 0.95, 0.94],
      glint: 0.82, cells: riverCells,
    },
  ];
  finalizeWaterBodies(map);

  // -------------------------------------------------------------------------
  // 3. 石阶
  // -------------------------------------------------------------------------
  addStairsRect(map, 18, 36, 19, 36, 'N', 0, 'stone'); // 南岸低地 → 西侧小丘
  addStairsRect(map, 26, 18, 27, 18, 'N', 0, 'stone'); // 北岸河滩 → 北岸台地
  addStairsRect(map, 25, 11, 26, 11, 'N', 1, 'stone'); // 北岸台地 → 祭坛高台

  // -------------------------------------------------------------------------
  // 4. 河岸沙洲（与水格 8 邻接且高度为 0 的地表）
  // -------------------------------------------------------------------------
  const shoreCells = [];
  for (let z = 18; z <= 27; z++) {
    for (let x = 4; x <= 51; x++) {
      if (isBridgeCell(map, x, z) || isStairCell(map, x, z)) continue;
      if (getSurface(map, x, z) !== 'grass' || getHeight(map, x, z) > 0.01) continue;
      let nearWater = false;
      for (let dz = -1; dz <= 1 && !nearWater; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (riverSet.has(key(x + dx, z + dz))) { nearWater = true; break; }
        }
      }
      if (nearWater) {
        setTile(map, x, z, 0, 'sand');
        shoreCells.push([x, z]);
      }
    }
  }

  // -------------------------------------------------------------------------
  // 5. 山径 / 空地
  // -------------------------------------------------------------------------
  function surf(x0, z0, x1, z1, s) {
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        if (isStairCell(map, x, z) || isBridgeCell(map, x, z)) continue;
        map.surfaces[z * W + x] = s;
      }
    }
  }
  // —— 南岸 ——
  surf(26, 26, 28, 26, 'path');          // 桥南落脚
  surf(26, 27, 28, 39, 'path');          // 南北主径
  surf(26, 40, 29, 40, 'path');          // 入口
  surf(18, 37, 25, 37, 'path');          // 西侧支路 → 小丘石阶
  surf(18, 35, 19, 35, 'path');          // 石阶顶
  surf(17, 35, 17, 35, 'path');
  surf(17, 34, 17, 34, 'path');
  surf(14, 33, 16, 34, 'stone');         // 小丘林间空地（宝箱）
  surf(29, 31, 34, 31, 'path');          // 东侧支路 → 河湾
  surf(35, 30, 36, 30, 'path');
  surf(37, 29, 40, 29, 'path');
  surf(40, 27, 40, 28, 'path');          // 渡口栈桥前
  // —— 北岸 ——
  surf(26, 19, 28, 19, 'path');          // 桥北落脚
  surf(26, 17, 27, 17, 'path');
  surf(25, 14, 26, 16, 'path');          // 之字山径
  surf(25, 12, 26, 12, 'path');
  surf(25, 13, 45, 13, 'path');          // 台地横径（向东通往林间空地）
  surf(42, 14, 44, 15, 'stone');         // 东侧林间空地（宝箱）
  surf(22, 6, 29, 10, 'stone');          // 圣火祭坛石坪

  // -------------------------------------------------------------------------
  // 6. 高草遭遇区（仅铺在草地上）
  // -------------------------------------------------------------------------
  const tallRects = [
    [11, 37, 16, 39],   // 小丘南麓
    [32, 32, 37, 36],   // 东南草甸
    [42, 28, 48, 31],   // 东岸河滩草甸
    [9, 11, 17, 15],    // 北岸台地西侧
    [9, 31, 12, 32],    // 小丘顶草丛
    [29, 15, 34, 16],   // 祭坛坡下
    [36, 15, 40, 16],
  ];
  for (const [x0, z0, x1, z1] of tallRects) {
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        if (getSurface(map, x, z) === 'grass' && Math.abs(getHeight(map, x, z) - Math.round(getHeight(map, x, z))) < 0.01) {
          map.surfaces[z * W + x] = 'tallgrass';
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // 7. 建筑 / 地标
  // -------------------------------------------------------------------------
  map.buildings = [
    { id: 'altar', type: 'altar', name: '圣火祭坛', footprint: [23, 6, 28, 9], x: 52.0, z: 16.0, baseY: 1.8, sign: 'sign_altar' },
  ];
  map.colliders = [
    { type: 'circle', x: 52.0, z: 16.0, r: 2.75, tag: 'altarDais' },
    // 石牌坊立柱
    ...[-3.4, 3.4, -6.0, 6.0].map(dx => ({ type: 'circle', x: 56.0 + dx, z: 57.2, r: 0.45, tag: 'ruinGatePost' })),
    // 宝箱
    { type: 'circle', x: 29.4, z: 67.0, r: 0.42, tag: 'chest_hill' },
    { type: 'circle', x: 88.6, z: 30.8, r: 0.42, tag: 'chest_grove' },
    // 祭坛四柱 / 石灯
    { type: 'circle', x: 45.2, z: 13.0, r: 0.55, tag: 'pillar' },
    { type: 'circle', x: 58.8, z: 13.0, r: 0.55, tag: 'pillar' },
    { type: 'circle', x: 44.9, z: 20.2, r: 0.55, tag: 'pillar' },
    { type: 'circle', x: 59.1, z: 20.2, r: 0.55, tag: 'pillar' },
    { type: 'circle', x: 48.9, z: 23.7, r: 0.36, tag: 'stone_lantern' },
    { type: 'circle', x: 55.1, z: 23.7, r: 0.36, tag: 'stone_lantern' },
    { type: 'circle', x: 59.2, z: 77.6, r: 0.32, tag: 'signpost' },
    { type: 'circle', x: 78.4, z: 53.0, r: 0.45, tag: 'pierSign' },
  ];

  // -------------------------------------------------------------------------
  // 8. 植被：地标树 + 程序化散布 + 边界林带
  // -------------------------------------------------------------------------
  const addCol = (x, z, r) => map.colliders.push({ type: 'circle', x, z, r, tag: 'tree' });
  map.trees = [
    { kind: 'ginkgo', x: 52.0, z: 8.6, scale: 1.35, collider: 0.85 },     // 祭坛神树（金叶华盖）
    { kind: 'maple_red', x: 45.0, z: 11.2, scale: 1.05, collider: 0.6 },
    { kind: 'maple_red_b', x: 59.4, z: 11.2, scale: 1.05, collider: 0.6 },
    { kind: 'ginkgo_b', x: 40.8, z: 26.0, scale: 1.1, collider: 0.65 },   // 北岸金叶
    { kind: 'bamboo', x: 21.4, z: 26.8, scale: 1.05, collider: 0.55 },
    { kind: 'bamboo_b', x: 22.8, z: 28.4, scale: 0.95, collider: 0.55 },
  ];
  for (const t of map.trees) addCol(t.x, t.z, t.collider);

  // 程序化散布（只落在未被占用的草格上）
  const rng = mulberry32(0x5eed2026);
  const kindPool = {
    low: ['pine', 'pine_b', 'maple_orange', 'maple_gold', 'maple_red_b', 'peach_b', 'willow_b', 'maple_orange_b'],
    hill: ['maple_orange', 'maple_red_b', 'pine_b', 'bamboo_b', 'bamboo'],
    north: ['pine', 'pine_b', 'maple_red', 'maple_orange', 'maple_gold', 'ginkgo_b', 'bamboo', 'maple_gold_b', 'peach_b'],
    bank: ['willow', 'willow_b', 'peach', 'maple_gold_b'],
  };
  function scatter(predicate, density, pool, scaleRange) {
    for (let z = 0; z < H; z++) {
      for (let x = 0; x < W; x++) {
        if (getSurface(map, x, z) !== 'grass') continue;
        const h = getHeight(map, x, z);
        if (!predicate(x, z, h)) continue;
        // 不在石阶 / 石坪 / 道路旁一格内生成，避免视觉上堵路
        let nearPath = false;
        for (let dz = -1; dz <= 1 && !nearPath; dz++) {
          for (let dx = -1; dx <= 1; dx++) {
            const s = getSurface(map, x + dx, z + dz);
            if (s === 'path' || s === 'stone' || s === 'stairs' || s === 'bridge' || s === 'water') { nearPath = true; break; }
          }
        }
        if (nearPath && rng() < 0.72) continue;
        if (rng() > density) continue;
        const kind = pool[Math.floor(rng() * pool.length)];
        const scale = scaleRange[0] + rng() * (scaleRange[1] - scaleRange[0]);
        const wx = x * 2 + 1 + (rng() - 0.5) * 0.7;
        const wz = z * 2 + 1 + (rng() - 0.5) * 0.5;
        map.trees.push({ kind, x: wx, z: wz, scale, collider: 0.48 * scale + 0.12 });
        addCol(wx, wz, 0.48 * scale + 0.12);
      }
    }
  }
  scatter((x, z, h) => z >= 26 && h < 0.2, 0.045, kindPool.low, [0.86, 1.08]);
  scatter((x, z) => z >= 30 && z <= 35 && x >= 7 && x <= 19, 0.065, kindPool.hill, [0.8, 1.0]);
  scatter((x, z, h) => z >= 17 && z <= 19 && h < 0.2, 0.065, kindPool.bank, [0.9, 1.1]);
  scatter((x, z, h) => z >= 4 && z <= 16 && Math.abs(h - 1) < 0.1, 0.07, kindPool.north, [0.86, 1.1]);
  // 高台边缘补几株，避开石坪
  scatter((x, z, h) => z >= 4 && z <= 10 && Math.abs(h - 2) < 0.1 && getSurface(map, x, z) === 'grass', 0.045, kindPool.north, [0.85, 1.0]);

  map.rimForest = {
    seed: 7741, cellChance: 0.66,
    kinds: ['pine', 'pine_b', 'maple_red', 'maple_orange', 'maple_gold', 'ginkgo', 'bamboo', 'pine'],
    exclude: [[26, 41], [27, 41], [28, 41], [29, 41], [26, 42], [27, 42], [28, 42], [29, 42], [26, 43], [27, 43], [28, 43], [29, 43]],
    scale: [1.0, 1.24],
  };

  // -------------------------------------------------------------------------
  // 9. 道具
  // -------------------------------------------------------------------------
  const P = (type, x, z, extra = {}) => ({ type, x, z, ...extra });
  map.props = [
    P('ruin_gate', 56.0, 57.2, { sign: 'sign_wild', stone: true }),
    // 祭坛石坪四柱与石灯
    P('ruin_pillar', 45.2, 13.0), P('ruin_pillar', 58.8, 13.0),
    P('ruin_pillar', 44.9, 20.2, { broken: true }), P('ruin_pillar', 59.1, 20.2),
    P('stone_lantern', 48.9, 23.7), P('stone_lantern', 55.1, 23.7),
    P('stone_lantern', 43.8, 26.4, { small: true }),
    P('prayer_flags', 52.0, 19.2, { span: 7.2 }),
    // 宝箱
    P('chest', 29.4, 67.0, { id: 'chest_hill' }),
    P('chest', 88.6, 30.8, { id: 'chest_grove' }),
    // 河湾渡口
    P('pier', 81.2, 48.2, { sign: 'sign_ferry', boat: true, len: 8.8, w: 3.2 }),
    P('pier_sign', 78.4, 53.0, { rot: 0.2 }),
    P('basket', 70.2, 64.6), P('herb_rack', 67.6, 65.2, { rot: -0.08 }),
    // 路牌
    P('signpost', 59.2, 77.6, { id: 'signpost_wild' }),
    P('boulder', 24.4, 72.6, { scale: 1.3 }), P('boulder', 43.2, 76.4, { scale: 1.1 }),
    P('boulder', 22.6, 28.8, { scale: 1.0 }), P('boulder', 62.2, 34.8, { scale: 0.9 }),
  ];

  // -------------------------------------------------------------------------
  // 10. NPC / 交互物 / 触发器 / 出生点
  // -------------------------------------------------------------------------
  map.npcs = [
    { id: 'zhi', name: '阿芷', x: 69.2, z: 63.4, facing: 'left', dialogue: 'zhi' },
  ];
  map.interactables = [
    { id: 'chest_hill', type: 'chest', x: 29.4, z: 67.0, range: 1.9, label: '打开宝箱' },
    { id: 'chest_grove', type: 'chest', x: 88.6, z: 30.8, range: 1.9, label: '打开宝箱' },
    { id: 'altar', type: 'altar', x: 52.0, z: 19.0, range: 2.4, label: '调查圣火祭坛' },
    { id: 'signpost_wild', type: 'signpost', x: 59.2, z: 77.6, range: 1.8, label: '阅读路牌' },
    { id: 'pier', type: 'pier', x: 81.2, z: 52.4, range: 2.6, label: '眺望河湾渡口' },
    { id: 'ruin_gate', type: 'ruin_gate', x: 56.0, z: 58.2, range: 2.2, label: '查看石牌坊' },
  ];
  map.triggers = [
    { id: 'wild_exit', type: 'exit', rect: [52.2, 84.2, 59.8, 87.9], targetMap: 'village', targetSpawn: 'fromWild' },
    { id: 'boss_arena', type: 'boss', rect: [45.4, 13.2, 58.6, 20.8] },
  ];
  map.spawns = {
    default: { x: 56.0, z: 79.0, facing: 'up' },
    fromVillage: { x: 56.0, z: 79.0, facing: 'up' },
    checkpoint: { x: 56.0, z: 79.0, facing: 'up' },
  };
  map.leafLitter = [
    { x: 52.0, z: 8.6, r: 6.5, kind: 'gold' },
    { x: 40.8, z: 26.0, r: 4.5, kind: 'gold' },
    { x: 20.0, z: 47.0, r: 4.2, kind: 'red' },
    { x: 90.0, z: 52.0, r: 4.5, kind: 'autumn' },
  ];
  map.riverDecor = { rocks: 16, reeds: 26, seed: 909 };

  collectEncounterCells(map);
  return map;
}

export default buildWildMap;
