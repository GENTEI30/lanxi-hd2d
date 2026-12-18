/**
 * 场景装配：把地图数据（网格高度 / 地表 / 石阶 / 水体 / 桥 / 建筑 / 道具 / 植被 / 林带 / 落叶）
 * 转成可上传 GPU 的静态网格、水面网格与特效清单。
 *  - 网格：按贴图分桶（MeshBuilder）
 *  - 水面：按水体合并为带岸线距离场的三角网
 *  - 植被 / 贴片：分组四边形（静态批处理）
 *  - 光效：点光源 / 辉光 / 火焰 / 烟 / 飘叶 / 瀑布，交给 Effects 每帧生成动态批次
 */
import {
  TILE, STEP_H, groundYAt, getHeight, getSurface, isStairCell, isBridgeCell,
  isFloor, finalizeWaterBodies, waterBodyForCell,
} from '../data/maps/helpers.js';
import { MeshBuilder } from './mesh.js';
import { buildBuilding } from './models/buildings.js';
import { buildProp } from './models/props.js';
import { buildBridge } from './models/bridges.js';
import { generateRimForest } from './forest.js';
import { hash2, mulberry32, clamp } from '../core/math.js';
import { T, addDecal, addItem } from './models/common.js';

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

const ROT_UV = [[0, 1], [1, 1], [1, 0], [0, 0]];

/** 地表顶面四边形（带 UV 旋转变化，减少重复感）。 */
function tileTop(mb, tex, x0, z0, x1, z1, y, tint, rot) {
  const P = [[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]];
  const UV = [0, 1, 2, 3].map((i) => ROT_UV[(i + rot) & 3]);
  mb.quadUV(tex, P[0], P[1], P[2], P[3], UV, tint);
}

/** 竖直侧面四边形（dir: '+z' | '-z' | '+x' | '-x'）。 */
function sideFace(mb, tex, x0, z0, x1, z1, yLow, yHigh, dir, tint, us = 0.5, vs = 0.5) {
  if (yHigh - yLow < 0.01) return;
  let P, UV;
  if (dir === '+z') {
    P = [[x0, yLow, z1], [x1, yLow, z1], [x1, yHigh, z1], [x0, yHigh, z1]];
    UV = P.map((p) => [p[0] * us, -p[1] * vs]);
  } else if (dir === '-z') {
    P = [[x1, yLow, z0], [x0, yLow, z0], [x0, yHigh, z0], [x1, yHigh, z0]];
    UV = P.map((p) => [-p[0] * us, -p[1] * vs]);
  } else if (dir === '+x') {
    P = [[x1, yLow, z1], [x1, yLow, z0], [x1, yHigh, z0], [x1, yHigh, z1]];
    UV = P.map((p) => [-p[2] * us, -p[1] * vs]);
  } else {
    P = [[x0, yLow, z0], [x0, yLow, z1], [x0, yHigh, z1], [x0, yHigh, z0]];
    UV = P.map((p) => [p[2] * us, -p[1] * vs]);
  }
  mb.quadUV(tex, P[0], P[1], P[2], P[3], UV, tint);
}

/** 石阶：4 级踏步的盒体堆叠（与 groundYAt 的线性坡道一致）。 */
function buildStairs(mb, map, st, theme, tint) {
  const steps = 4;
  const rise = STEP_H / steps, run = TILE / steps;
  const x0 = st.x * TILE, x1 = x0 + TILE, z0 = st.z * TILE, z1 = z0 + TILE;
  const lowY = st.lowH * STEP_H;
  const stepTex = (Array.isArray(theme.stone) ? theme.stone[0] : theme.stone) || 'ground_flagstone_b';
  for (let i = 0; i < steps; i++) {
    const topY = lowY + (i + 1) * rise;
    const baseY = lowY - 0.2;
    let ax0 = x0, ax1 = x1, az0 = z0, az1 = z1;
    if (st.dir === 'N') { az0 = z1 - (i + 1) * run; az1 = z1 - i * run; }
    else if (st.dir === 'S') { az0 = z0 + i * run; az1 = z0 + (i + 1) * run; }
    else if (st.dir === 'E') { ax0 = x0 + i * run; ax1 = x0 + (i + 1) * run; }
    else { ax0 = x1 - (i + 1) * run; ax1 = x1 - i * run; }
    const k = 1 - i * 0.035;
    mb.box(stepTex, ax0, baseY, az0, ax1, topY, az1, {
      tint: [tint[0] * k, tint[1] * k, tint[2] * k], uvScale: 0.5, topTint: [tint[0] * k * 1.08, tint[1] * k * 1.08, tint[2] * k * 1.06],
    });
  }
}

/**
 * 装配整张地图。
 * @returns scene 对象（静态网格 + 水面 + 特效清单 + 植被等）
 */
export function buildScene(map, assets) {
  const W = map.width, H = map.height;
  if (!map.waterBodies) map.waterBodies = [];
  if (map.waterBodies.some((b) => !b.cellSet)) finalizeWaterBodies(map);

  const mbr = new MeshBuilder();
  const fx = { lights: [], glows: [], flames: [], smokes: [], falls: [], items: [], decals: [], motes: [] };
  const theme = map.groundTheme || {};
  const isWild = map.id === 'wild';
  const seed = isWild ? 4241 : 1337;
  const sideWallTex = isWild ? 'cliff_rock' : 'stone_wall_warm';
  const sideWallTint = isWild ? [0.9, 0.9, 0.95] : [1.0, 0.98, 0.94];
  const cliffTex = isWild ? 'cliff_dark' : 'cliff_warm';
  const cliffTint = [1, 1, 1];

  const surfAt = (x, z) => (x < 0 || z < 0 || x >= W || z >= H ? 'void' : getSurface(map, x, z));
  const hAt = (x, z) => (x < 0 || z < 0 || x >= W || z >= H ? null : getHeight(map, x, z));

  const pickT = (arr, x, z, salt) => {
    if (!arr) return null;
    if (typeof arr === 'string') return arr;
    const i = Math.min(arr.length - 1, Math.floor(hash2(x, z, seed + salt) * arr.length));
    return arr[i];
  };
  const topTexFor = (s, x, z) => {
    switch (s) {
      case 'grass': return pickT(theme.base, x, z, 1) || 'ground_grass_a';
      case 'path': return pickT(theme.path, x, z, 2) || 'ground_path_a';
      case 'stone': return pickT(theme.stone, x, z, 3) || 'ground_flagstone_b';
      case 'plaza': return pickT(theme.plaza, x, z, 4) || 'ground_plaza_a';
      case 'field': return pickT(theme.field, x, z, 5) || 'ground_field';
      case 'tallgrass': return pickT(theme.tallgrass, x, z, 6) || 'ground_tallgrass';
      case 'sand': return pickT(theme.sand, x, z, 7) || 'ground_sand';
      default: return pickT(theme.base, x, z, 1) || 'ground_grass_a';
    }
  };

  // =========================================================================
  // 1. 地表、台地侧壁、山体
  // =========================================================================
  for (let z = 0; z < H; z++) {
    for (let x = 0; x < W; x++) {
      const s = getSurface(map, x, z);
      const h = getHeight(map, x, z);
      const y = h * STEP_H;
      const x0 = x * TILE, x1 = x0 + TILE, z0 = z * TILE, z1 = z0 + TILE;
      if (s === 'bridge') continue; // 桥体模型自带桥面
      if (s === 'stairs') continue; // 见 buildStairs
      const rot = Math.floor(hash2(x, z, seed + 77) * 4);

      if (s === 'water') {
        // 水下河床（深色）
        tileTop(mbr, 'ground_sand', x0, z0, x1, z1, y, [0.3, 0.36, 0.42], rot);
        continue;
      }
      if (s === 'cliff') {
        tileTop(mbr, cliffTex, x0, z0, x1, z1, y, [0.92, 0.92, 0.94], rot);
        // 顶面边缘不铺细节；四壁向下延伸
        for (const [dx, dz] of DIRS) {
          const nh = hAt(x + dx, z + dz);
          const ns = surfAt(x + dx, z + dz);
          const dy = nh === null ? -2.6 : nh * STEP_H;
          if (nh === null || dy < y - 0.02) {
            const low = Math.max(dy, -2.8);
            const dir = dx === 1 ? '+x' : dx === -1 ? '-x' : dz === 1 ? '+z' : '-z';
            sideFace(mbr, cliffTex, x0, z0, x1, z1, low, y, dir, cliffTint, 0.33, 0.33);
            if (ns === 'water') {
              // 水线附近的湿痕
              sideFace(mbr, cliffTex, x0, z0, x1, z1, low, Math.min(y, low + 0.35), dir, [0.62, 0.7, 0.76], 0.33, 0.33);
            }
          }
        }
        continue;
      }

      // 普通可站立地表：顶面
      const tint = s === 'field' ? [1.02, 0.98, 0.92] : s === 'sand' ? [1.02, 0.99, 0.94] : [1, 1, 1];
      tileTop(mbr, topTexFor(s, x, z), x0, z0, x1, z1, y, tint, rot);

      // 侧壁
      for (const [dx, dz] of DIRS) {
        const nx = x + dx, nz = z + dz;
        const ns = surfAt(nx, nz);
        const nh = hAt(nx, nz);
        const dir = dx === 1 ? '+x' : dx === -1 ? '-x' : dz === 1 ? '+z' : '-z';
        if (ns === 'void') {
          sideFace(mbr, sideWallTex, x0, z0, x1, z1, Math.max(y - 3.2, -2.8), y, dir, sideWallTint, 0.5, 0.5);
          continue;
        }
        const ny = nh * STEP_H;
        if (ny >= y - 0.02) continue;
        if (ns === 'water') {
          // 驳岸：向下延伸到水面以下足够深
          const body = waterBodyForCell(map, nx, nz);
          const low = Math.min(ny, (body ? body.level : ny) - 0.55);
          sideFace(mbr, sideWallTex, x0, z0, x1, z1, low, y, dir, sideWallTint, 0.5, 0.5);
          sideFace(mbr, 'ground_field', x0, z0, x1, z1, Math.max(low, y - 0.22), y, dir, [0.5, 0.62, 0.46], 0.6, 0.6);
        } else {
          // 台地挡墙 / 崖壁
          const tex = ns === 'cliff' ? cliffTex : sideWallTex;
          const tn = ns === 'cliff' ? cliffTint : sideWallTint;
          sideFace(mbr, tex, x0, z0, x1, z1, ny - 0.02, y, dir, tn, ns === 'cliff' ? 0.36 : 0.5, ns === 'cliff' ? 0.36 : 0.5);
        }
      }
    }
  }

  // 石阶
  const stairTexTint = isWild ? [0.98, 0.97, 0.95] : [1.04, 1.0, 0.94];
  for (const st of map.stairs || []) buildStairs(mbr, map, st, theme, stairTexTint);
  // 石阶两侧的矮挡墙（沿踏步方向补齐相邻高差造成的空洞）
  for (const st of map.stairs || []) {
    const x0 = st.x * TILE, z0 = st.z * TILE, x1 = x0 + TILE, z1 = z0 + TILE;
    const lowY = st.lowH * STEP_H, highY = (st.lowH + 1) * STEP_H;
    const horiz = st.dir === 'E' || st.dir === 'W';
    for (const sz of [-1, 1]) {
      if (horiz) {
        const zz = sz > 0 ? z1 : z0;
        const nx = st.x, nz = st.z + sz;
        const nh = hAt(nx, nz);
        if (nh === null) continue;
        const ny = nh * STEP_H;
        if (ny > lowY + 0.05 && ny < highY - 0.05) {
          // 相邻格高于低端 → 补一段挡墙
          sideFace(mbr, sideWallTex, x0, z0, x1, z1, lowY, Math.min(ny, highY - 0.1), sz > 0 ? '+z' : '-z', sideWallTint, 0.5, 0.5);
        }
      }
    }
  }

  // =========================================================================
  // 2. 水面网格（按水体合并；顶点带岸线距离场）
  // =========================================================================
  const water = [];
  for (const body of map.waterBodies) {
    const cells = body.cells || [];
    if (!cells.length) continue;
    const kOf = (x, z) => `${x},${z}`;
    const inBody = (x, z) => body.cellSet.has(kOf(x, z));
    const dist = new Map();
    const q = [];
    for (const [x, z] of cells) {
      let edge = false;
      for (const [dx, dz] of DIRS) if (!inBody(x + dx, z + dz)) { edge = true; break; }
      if (edge) { dist.set(kOf(x, z), 0); q.push([x, z]); }
    }
    for (let qi = 0; qi < q.length; qi++) {
      const [x, z] = q[qi];
      const d = dist.get(kOf(x, z));
      for (const [dx, dz] of DIRS) {
        const k = kOf(x + dx, z + dz);
        if (inBody(x + dx, z + dz) && !dist.has(k)) { dist.set(k, d + 1); q.push([x + dx, z + dz]); }
      }
    }
    const dens = (x, z) => {
      if (!inBody(x, z)) return 0;
      const d = dist.get(kOf(x, z));
      return d === undefined ? 0 : Math.min(1, (d + 0.55) / 2.8);
    };
    const shoreAt = (cx, cz) => (dens(cx - 1, cz - 1) + dens(cx, cz - 1) + dens(cx - 1, cz) + dens(cx, cz)) / 4;
    const pos = [], uv = [], shore = [], idx = [];
    const addCell = (x, z, force) => {
      const y = body.level;
      const base = pos.length / 3;
      const corners = [[x, z], [x + 1, z], [x + 1, z + 1], [x, z + 1]];
      for (const [cx, cz] of corners) {
        pos.push(cx * TILE, y, cz * TILE);
        uv.push(cx, cz);
        shore.push(force ? 0.55 : shoreAt(cx, cz));
      }
      idx.push(base, base + 3, base + 2, base, base + 2, base + 1);
    };
    for (const [x, z] of cells) addCell(x, z, false);
    // 桥下补水面（被桥面遮挡，但避免桥侧露洞）
    for (const b of map.bridges || []) {
      const r = b.tiles;
      for (let z = r.z0; z <= r.z1; z++) for (let x = r.x0; x <= r.x1; x++) {
        if (isBridgeCell(map, x, z) !== b) continue;
        let near = false;
        for (const [dx, dz] of DIRS) if (inBody(x + dx, z + dz)) { near = true; break; }
        if (near) addCell(x, z, true);
      }
    }
    water.push({
      id: body.id, pos: new Float32Array(pos), uv: new Float32Array(uv), shore: new Float32Array(shore), idx: new Uint32Array(idx),
      count: idx.length,
      uniforms: {
        deep: body.deep || [0.1, 0.3, 0.38], shallow: body.shallow || [0.24, 0.5, 0.52], foam: body.foam || [0.8, 0.94, 0.9],
        flow: body.flow || [0.02, 0.2], speed: body.speed ?? 1, glint: body.glint ?? 0.75,
      },
      level: body.level,
    });
  }

  // =========================================================================
  // 3. 建筑 / 桥 / 道具
  // =========================================================================
  for (const b of map.buildings || []) buildBuilding(mbr, fx, b);
  for (const b of map.bridges || []) {
    mbr.push(); mbr.moveTo(0, 0, 0); mbr.rotateY(0);
    buildBridge(mbr, fx, map, b);
    mbr.pop();
  }

  const nearestBodyLevel = (p) => {
    let best = null, bd = 1e9;
    for (const body of map.waterBodies) for (const [cx, cz] of body.cells) {
      const d = (cx * TILE + 1 - p.x) ** 2 + (cz * TILE + 1 - p.z) ** 2;
      if (d < bd) { bd = d; best = body; }
    }
    return best ? best.level : null;
  };
  const propGy = (p) => {
    const tx = Math.floor(p.x / TILE), tz = Math.floor(p.z / TILE);
    const s = surfAt(tx, tz);
    switch (p.type) {
      case 'lotus': case 'pond_rock': case 'stream_rock': {
        const body = waterBodyForCell(map, tx, tz);
        if (body) return body.level;
        const lv = nearestBodyLevel(p);
        return lv !== null && s !== 'void' ? Math.max(groundYAt(map, p.x, p.z), lv) : groundYAt(map, p.x, p.z);
      }
      case 'reeds': case 'reeds_b': {
        const body = waterBodyForCell(map, tx, tz);
        return body ? body.level : groundYAt(map, p.x, p.z);
      }
      case 'pier': case 'dock': case 'waterfall': return 0;
      default: return groundYAt(map, p.x, p.z);
    }
  };
  const envFor = (p, gy) => {
    const rot = p.rot || 0, c = Math.cos(rot), s = Math.sin(rot);
    return {
      at: (x, y, z) => [p.x + x * c + z * s, gy + y, p.z - x * s + z * c],
      texKey: (key, text, opts) => assets.texKey(key, text, opts),
      size: (k) => assets.size(k),
    };
  };
  for (const p of map.props || []) {
    if (!p || !p.type) continue;
    if (p.type === 'lotus' || p.type === 'reeds' || p.type === 'reeds_b') {
      // 这些道具以贴片形式表现（不入 MeshBuilder）
      const gy = propGy(p);
      mbr.push(); mbr.moveTo(p.x, gy, p.z); mbr.rotateY(p.rot || 0);
      buildProp(mbr, fx, p, envFor(p, gy));
      mbr.pop();
      continue;
    }
    const gy = propGy(p);
    mbr.push(); mbr.moveTo(p.x, gy, p.z); mbr.rotateY(p.rot || 0);
    buildProp(mbr, fx, p, envFor(p, gy));
    mbr.pop();
  }

  // =========================================================================
  // 4. 植被：手工树木 + 边界林带
  // =========================================================================
  const trees = [];
  for (const t of map.trees || []) trees.push({ ...t, y: t.y ?? groundYAt(map, t.x, t.z), placed: true });
  for (const t of generateRimForest(map)) trees.push(t);

  for (const t of trees) {
    const key = `tree_${t.kind}`;
    if (!assets.has(key)) continue;
    const sz = assets.size(key);
    const sc = t.scale ?? 1;
    const w = sz.worldWidth * sc, h = sz.worldHeight * sc;
    addItem(fx, key, t.x, t.y, t.z, { w, h, sway: t.rim ? 0.18 : 0.42, tint: [1, 1, 1] });
    // 树影（贴地椭圆）
    addDecal(fx, 'shadow_blob', t.x + 0.42, t.y + 0.04, t.z + 0.1, w * 0.88, w * 0.52, [1, 1, 1, t.rim ? 0.3 : 0.56], { flat: true });
    // 树下草花
    if (t.placed && !t.rim) {
      for (let i = 0; i < 3; i++) {
        const a = hash2(t.x * 7, t.z * 5, i + 3) * 6.28, rr = 0.7 + hash2(t.x, t.z, i + 11) * 1.1;
        addItem(fx, 'grass_tuft', t.x + Math.cos(a) * rr, t.y, t.z + Math.sin(a) * rr * 0.8, { w: 0.8, h: 0.8, sway: 0.5, tint: [0.95, 1.0, 0.9] });
      }
    }
  }

  // 地表散置（草簇 / 野花 / 蘑菇 / 水边芦苇与卵石）
  const rng = mulberry32(seed + 909);
  const item = (key, x, y, z, sc = 1, o = {}) => {
    if (!assets.has(key)) return;
    const sz = assets.size(key);
    addItem(fx, key, x, y, z, { w: sz.worldWidth * sc, h: sz.worldHeight * sc, sway: o.sway ?? 0.5, tint: o.tint || [1, 1, 1] });
  };
  const nearWater = (x, z) => {
    for (const [dx, dz] of DIRS) if (surfAt(x + dx, z + dz) === 'water') return true;
    return false;
  };
  for (let z = 1; z < H - 1; z++) {
    for (let x = 1; x < W - 1; x++) {
      const s = getSurface(map, x, z);
      if (s === 'water' || s === 'cliff' || s === 'void' || s === 'bridge' || s === 'stairs') continue;
      const r0 = rng(), r1 = rng(), r2 = rng(), r3 = rng(), r4 = rng(), r5 = rng();
      const gy = getHeight(map, x, z) * STEP_H;
      const fx0 = x * TILE, fz0 = z * TILE;
      if (s === 'tallgrass') {
        // 高草：每格 3 丛，密度更高
        for (let k = 0; k < 3; k++) {
          const px = fx0 + 0.3 + rng() * 1.4, pz = fz0 + 0.35 + rng() * 1.25;
          const key = rng() > 0.5 ? 'grass_tuft' : 'grass_tuft_b';
          item(key, px, gy, pz, 1.5 + rng() * 0.55, { sway: 0.7, tint: [0.94, 1.04 + rng() * 0.08, 0.86] });
        }
        if (r0 < 0.05) {
          const key = ['flower_red', 'flower_white', 'flower_gold'][Math.floor(r3 * 3) % 3];
          item(key, fx0 + 0.3 + r1 * 1.4, gy, fz0 + 0.35 + r4 * 1.3, 1.25, { sway: 0.6 });
        }
      } else if (s === 'grass') {
        if (r0 < 0.07) item('grass_tuft', fx0 + 0.3 + r1 * 1.4, gy, fz0 + 0.3 + r4 * 1.4, 0.9 + r2 * 0.5, { sway: 0.55, tint: [0.96, 1.0 + r5 * 0.06, 0.9] });
        else if (r0 < 0.098) {
          const key = ['flower_red', 'flower_white', 'flower_gold'][Math.floor(r3 * 3) % 3];
          item(key, fx0 + 0.35 + r1 * 1.3, gy, fz0 + 0.35 + r4 * 1.3, 0.95 + r2 * 0.35, { sway: 0.55, tint: [1.02, 1.0, 0.98] });
        } else if (r0 > 0.992) item('mushrooms', fx0 + 0.4 + r1 * 1.2, gy, fz0 + 0.4 + r4 * 1.2, 1.0, { sway: 0 });
        if (r5 < 0.05 && s === 'grass') item('grass_tuft_b', fx0 + 0.3 + r2 * 1.4, gy, fz0 + 0.3 + r3 * 1.4, 0.85 + r1 * 0.3, { sway: 0.5, tint: [0.98, 1.0, 0.92] });
      } else if (s === 'sand') {
        if (r0 < 0.06) item('rock_small_b', fx0 + 0.4 + r1 * 1.2, gy, fz0 + 0.4 + r4 * 1.2, 0.9 + r2 * 0.5, { sway: 0, tint: [0.94, 0.94, 0.92] });
      }
      if ((s === 'grass' || s === 'sand' || s === 'path') && nearWater(x, z)) {
        if (r1 < 0.34) {
          const key = r2 > 0.5 ? 'reeds' : 'reeds_b';
          const px = clamp(fx0 + 0.25 + r3 * 1.5, fx0 + 0.1, fx0 + 1.9), pz = clamp(fz0 + 0.25 + r4 * 1.5, fz0 + 0.1, fz0 + 1.9);
          item(key, px, gy, pz, 1.05 + r5 * 0.45, { sway: 0.8, tint: [0.98, 1.0, 0.9] });
        } else if (r1 > 0.9) {
          item(r2 > 0.5 ? 'rock_moss' : 'rock_small', fx0 + 0.5 + r3 * 1.0, gy, fz0 + 0.5 + r4 * 1.0, 1.0 + r5 * 0.5, { sway: 0, tint: [0.92, 0.94, 0.9] });
        }
      }
    }
  }

  // 河岸点缀（村外）：水中礁石与岸边芦苇
  if (map.riverDecor) {
    const rd = map.riverDecor;
    const rr = mulberry32(rd.seed || 1);
    const river = map.waterBodies.find((b) => b.id === 'river') || map.waterBodies[0];
    if (river) {
      const shoreList = [];
      for (const [x, z] of river.cells) {
        for (const [dx, dz] of DIRS) {
          const nx = x + dx, nz = z + dz;
          const ns = surfAt(nx, nz);
          if (ns === 'grass' || ns === 'sand' || ns === 'tallgrass') shoreList.push([nx, nz, x, z]);
        }
      }
      // 芦苇
      for (let i = 0; i < (rd.reeds || 20) && shoreList.length; i++) {
        const [lx, lz, wx, wz] = shoreList[Math.floor(rr() * shoreList.length)];
        const px = wx * TILE + 1 + (lx - wx) * (0.9 + rr() * 0.5) + (rr() - 0.5) * 0.4;
        const pz = wz * TILE + 1 + (lz - wz) * (0.9 + rr() * 0.5) + (rr() - 0.5) * 0.4;
        item(rr() > 0.45 ? 'reeds' : 'reeds_b', px, getHeight(map, lx, lz) * STEP_H, pz, 1.1 + rr() * 0.55, { sway: 0.85, tint: [0.98, 1.0, 0.9] });
      }
      // 水中礁石（苔石）：只落在真实水面上；桥面覆盖的河格不放，否则石尖会从拱顶穿出
      const wcells = river.cells.filter(([wx, wz]) => surfAt(wx, wz) === 'water');
      for (let i = 0; i < (rd.rocks || 12) && wcells.length; i++) {
        const [wx, wz] = wcells[Math.floor(rr() * wcells.length)];
        const px = wx * TILE + 0.4 + rr() * 1.2, pz = wz * TILE + 0.4 + rr() * 1.2;
        const isEdge = !river.cellSet.has(`${wx + 1},${wz}`) || !river.cellSet.has(`${wx - 1},${wz}`) || !river.cellSet.has(`${wx},${wz + 1}`) || !river.cellSet.has(`${wx},${wz - 1}`);
        item(rr() > 0.4 ? 'rock_moss' : 'rock_small', px, river.level - 0.04, pz, (isEdge ? 1.1 : 0.8) + rr() * 0.6, { sway: 0, tint: [0.86, 0.9, 0.94] });
      }
    }
  }

  // =========================================================================
  // 5. 落叶：林下彩叶地毯 + 飘落粒子
  // =========================================================================
  const carpetKey = (kind) => (assets.ensureLeafCarpet ? assets.ensureLeafCarpet(kind) : null);
  for (const l of map.leafLitter || []) {
    const key = carpetKey(l.kind || 'red');
    const rr = mulberry32(Math.floor(l.x * 131 + l.z * 977));
    if (key) {
      const n = Math.max(3, Math.round(l.r * 0.9));
      for (let i = 0; i < n; i++) {
        const a = rr() * 6.28, d = Math.sqrt(rr()) * l.r * 0.72;
        const px = l.x + Math.cos(a) * d, pz = l.z + Math.sin(a) * d * 0.86;
        const tx = Math.floor(px / TILE), tz = Math.floor(pz / TILE);
        const s = surfAt(tx, tz);
        if (s === 'water' || s === 'cliff' || s === 'void' || s === 'bridge') continue;
        const gy = groundYAt(map, px, pz);
        addDecal(fx, key, px, gy + 0.03 + i * 0.004, pz, 2.2 + rr() * 1.3, 2.0 + rr() * 1.2, [1, 1, 1, 0.9], { flat: true, rot: rr() * 6.28 });
      }
    }
    fx.motes.push({ kind: l.kind === 'pink' ? 'petal' : l.kind === 'gold' ? 'leaf_gold' : 'leaf', x: l.x, z: l.z, r: l.r * 1.15, rate: 1.5 + l.r * 0.35, top: 5.2 });
  }

  // =========================================================================
  // 6. 常量：遭遇草格、灯源截断等
  // =========================================================================
  return {
    map,
    fx,
    meshes: mbr.finalize(),
    water,
    trees,
    ambient: map.ambient || { leaves: 'maple', fireflies: 10, mist: 0.3, tint: 'warm' },
    stats: { verts: mbr.verts, buckets: mbr.buckets.size, trees: trees.length, lights: fx.lights.length, items: fx.items.length, decals: fx.decals.length },
  };
}
