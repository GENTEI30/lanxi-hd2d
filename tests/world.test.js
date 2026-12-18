/**
 * 世界构建测试：MeshBuilder 输出格式与变换、可复用模型工厂（桥 / 建筑 / 整图装配）、
 * 场景贴图键闭包（全部能在资产清单中找到）、资产清单与磁盘文件一致性、角色像素规格。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { MeshBuilder } from '../src/world/mesh.js';
import { buildBuilding, BUILDERS } from '../src/world/models/buildings.js';
import { buildBridge } from '../src/world/models/bridges.js';
import { PROPS, buildProp } from '../src/world/models/props.js';
import { buildScene } from '../src/world/scene.js';
import { buildVillageMap } from '../src/data/maps/village.js';
import { buildWildMap } from '../src/data/maps/wild.js';
import { STEP_H, getHeight } from '../src/data/maps/helpers.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSET_DIR = path.join(ROOT, 'public', 'assets');
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ASSET_DIR, 'manifest.json'), 'utf8'));
const ALLOWED_TEX = new Set([
  ...Object.keys(MANIFEST.textures), ...Object.keys(MANIFEST.signs), ...Object.keys(MANIFEST.spritesheets),
]);

/** 与 scene.js 中 fx 结构一致的桩。 */
const mkFx = () => ({ lights: [], glows: [], flames: [], smokes: [], falls: [], items: [], decals: [], motes: [] });
/** 桩资产：动态键统一以 dyn: 前缀返回，便于剔除后校验真实贴图键。 */
const stubAssets = {
  has: (k) => !String(k).startsWith('dyn:'),
  size: () => [64, 64],
  texKey: (key) => 'dyn:' + key,
  ensureLeafCarpet: () => null,
};

const bbox = (mesh) => {
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < mesh.positions.length; i += 3) {
    const x = mesh.positions[i], y = mesh.positions[i + 1], z = mesh.positions[i + 2];
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); z0 = Math.min(z0, z);
    x1 = Math.max(x1, x); y1 = Math.max(y1, y); z1 = Math.max(z1, z);
  }
  return { x0, y0, z0, x1, y1, z1 };
};

// ---------------------------------------------------------------------------
// MeshBuilder
// ---------------------------------------------------------------------------
test('MeshBuilder：轴对齐盒体按贴图分桶，顶点属性长度一致', () => {
  const mb = new MeshBuilder();
  mb.box('ground_grass_a', 0, 0, 0, 2, 1, 3);
  const meshes = mb.finalize();
  assert.equal(meshes.length, 1, '单一贴图只产生一个桶');
  const m = meshes[0];
  assert.equal(m.tex, 'ground_grass_a');
  assert.equal(m.count, 30, '默认 5 个面（无底面）× 每面 6 顶点');
  for (const k of ['positions', 'normals']) assert.equal(m[k].length, m.count * 3);
  assert.equal(m.uvs.length, m.count * 2);
  assert.equal(m.colors.length, m.count * 4, '顶点色为 RGBA 四分量');
  assert.ok(m.positions instanceof Float32Array && m.colors instanceof Float32Array);
  assert.deepEqual(bbox(m), { x0: 0, y0: 0, z0: 0, x1: 2, y1: 1, z1: 3 });
  assert.ok(mb.verts === 30);

  // 含底面 → 6 个面
  const mb2 = new MeshBuilder();
  mb2.box('ground_path_a', 0, 0, 0, 1, 1, 1, { bottom: true });
  assert.equal(mb2.finalize()[0].count, 36);
});

test('MeshBuilder.box 各面贴图覆盖：true 沿用主贴图（回归：不得产出名为 "true" 的桶）', () => {
  // 回归用例：过去把 top: true 当成贴图键，导致出现 tex='true' 的坏桶、运行时缺贴图告警
  const mb = new MeshBuilder();
  mb.box('ground_grass_a', 0, 0, 0, 1, 1, 1, { top: true, front: true });
  const meshes = mb.finalize();
  assert.deepEqual(meshes.map((m) => m.tex), ['ground_grass_a']);
  assert.equal(meshes[0].count, 30);

  // 面级字符串覆盖
  const mb2 = new MeshBuilder();
  mb2.box('stone_wall_warm', 0, 0, 0, 1, 1, 1, { top: 'ground_plaza_a', front: 'sign_shrine' });
  const byTex = Object.fromEntries(mb2.finalize().map((m) => [m.tex, m.count]));
  assert.deepEqual(byTex, { stone_wall_warm: 18, ground_plaza_a: 6, sign_shrine: 6 });

  // 面级对象覆盖：tex + tint + em + uvRect（uvRect 走 quadUV 路径）
  const mb3 = new MeshBuilder();
  mb3.box('stone_wall_warm', 0, 0, 0, 1, 1, 1, { top: { tex: 'roof_tile', tint: [1, 0.8, 0.6], em: 0.5 }, noBack: true, noLeft: true, noRight: true });
  const meshes3 = mb3.finalize();
  assert.deepEqual(meshes3.map((m) => m.tex).sort(), ['roof_tile', 'stone_wall_warm']);
  const wall = meshes3.find((m) => m.tex === 'stone_wall_warm');
  const roof = meshes3.find((m) => m.tex === 'roof_tile');
  assert.equal(wall.count, 6, '仅正面一面');
  assert.equal(roof.count, 6);
  // 顶面顶点色应应用了染色（r≈1,g≈0.8,b≈0.6）与自发光系数 0.5
  for (let i = 0; i < roof.count; i++) {
    assert.ok(Math.abs(roof.colors[i * 4] - 1) < 1e-5);
    assert.ok(Math.abs(roof.colors[i * 4 + 1] - 0.8) < 1e-5);
    assert.ok(Math.abs(roof.colors[i * 4 + 2] - 0.6) < 1e-5);
    assert.ok(Math.abs(roof.colors[i * 4 + 3] - 0.5) < 1e-5);
  }
});

test('MeshBuilder 变换：moveTo / push-pop / rotateY / translate 正确作用于顶点', () => {
  const mb = new MeshBuilder();
  mb.push();
  mb.moveTo(5, 2, -1);
  mb.box('tex_a', 0, 0, 0, 1, 1, 1);
  mb.pop();
  mb.box('tex_b', 0, 0, 0, 1, 1, 1);
  const [a, b] = mb.finalize().sort((m, n) => m.tex.localeCompare(n.tex));
  const ba = bbox(a);
  assert.ok(Math.abs(ba.x0 - 5) < 1e-5 && Math.abs(ba.y0 - 2) < 1e-5 && Math.abs(ba.z0 + 1) < 1e-5);
  assert.ok(Math.abs(ba.x1 - 6) < 1e-5 && Math.abs(ba.y1 - 3) < 1e-5 && Math.abs(ba.z1) < 1e-5);
  const bb = bbox(b);
  assert.deepEqual([bb.x0, bb.y0, bb.z0, bb.x1, bb.y1, bb.z1], [0, 0, 0, 1, 1, 1], 'pop 后应恢复原点');

  // rotateY(90°) 后局部 +X 指向世界 -Z
  const mr = new MeshBuilder();
  mr.rotateY(Math.PI / 2);
  mr.box('tex_r', 0, 0, 0, 2, 1, 1);
  const br = bbox(mr.finalize()[0]);
  // 右手系绕 Y 旋转 +90°：局部 (2,0,0) → 世界 (0,0,-2)，局部 (0,0,1) → 世界 (1,0,0)
  assert.ok(Math.abs(br.x0) < 1e-5 && Math.abs(br.x1 - 1) < 1e-5, '旋转后沿 X 的厚度应为 1');
  assert.ok(Math.abs(br.z0 + 2) < 1e-5 && Math.abs(br.z1) < 1e-5, '旋转后长度 2 应沿 -Z 方向');

  // merge 合并另一构建器
  const m1 = new MeshBuilder(); m1.box('tex_m', 0, 0, 0, 1, 1, 1);
  const m2 = new MeshBuilder(); m2.moveTo(3, 0, 0); m2.box('tex_m', 0, 0, 0, 1, 1, 1);
  m1.merge(m2);
  const mm = m1.finalize();
  assert.equal(mm.length, 1);
  assert.equal(mm[0].count, 60);
  assert.equal(bbox(mm[0]).x1, 4);
});

// ---------------------------------------------------------------------------
// 可复用模型工厂
// ---------------------------------------------------------------------------
test('模型工厂：村庄与山径的全部建筑类型均可独立构建（独立于场景装配）', () => {
  for (const [name, fn] of [['village', buildVillageMap], ['wild', buildWildMap]]) {
    const map = fn();
    for (const b of map.buildings) {
      assert.equal(typeof BUILDERS[b.type], 'function', `建筑类型 ${b.type} 缺少工厂`);
      const mb = new MeshBuilder();
      const fx = mkFx();
      const ctx = buildBuilding(mb, fx, b);
      const meshes = mb.finalize();
      assert.ok(meshes.length > 0, `${name}/${b.id} 未产出任何网格`);
      assert.ok(mb.verts > 500, `${name}/${b.id} 顶点数过少：${mb.verts}`);
      const bad = meshes.filter((m) => !ALLOWED_TEX.has(m.tex));
      assert.deepEqual(bad.map((m) => m.tex), [], `${name}/${b.id} 使用了清单外的贴图键`);
      for (const m of meshes) {
        assert.equal(m.positions.length, m.count * 3);
        assert.ok(m.positions.every(Number.isFinite), `${name}/${b.id}/${m.tex} 存在非法坐标`);
        assert.ok(m.uvs.every(Number.isFinite), `${name}/${b.id}/${m.tex} 存在非法 UV`);
      }
      // 建筑应立在给定的基座高度上（包围盒底部不低于 baseY*STEP_H - 容差）
      const baseY = (b.baseY ?? 0) * STEP_H;
      const all = bbox({ positions: meshes.flatMap((m) => Array.from(m.positions)) });
      assert.ok(all.y1 > baseY + 1, `${name}/${b.id} 高度异常`);
      assert.ok(all.y0 >= baseY - 1.5, `${name}/${b.id} 掉到了基座以下（y0=${all.y0.toFixed(2)}, baseY=${baseY}）`);
      assert.ok(ctx && typeof ctx.at === 'function');
    }
  }
});

test('模型工厂：石拱桥与木桥可按地图桥数据构建，桥面高度与地表函数一致', () => {
  const wild = buildWildMap();
  for (const b of wild.bridges) {
    const mb = new MeshBuilder();
    const fx = mkFx();
    buildBridge(mb, fx, wild, b);
    const meshes = mb.finalize();
    assert.ok(meshes.length > 0 && mb.verts > 800);
    const bad = meshes.filter((m) => !ALLOWED_TEX.has(m.tex)).map((m) => m.tex);
    assert.deepEqual(bad, [], '石桥使用了清单外的贴图键');
    const r = b.tiles;
    const worldX0 = r.x0 * 2, worldX1 = (r.x1 + 1) * 2;
    const worldZ0 = r.z0 * 2, worldZ1 = (r.z1 + 1) * 2;
    const allPos = new Float32Array(meshes.flatMap((m) => Array.from(m.positions)));
    const bb = bbox({ positions: allPos });
    assert.ok(bb.x0 >= worldX0 - 2.5 && bb.x1 <= worldX1 + 2.5, '桥体应落在桥格范围内（含少量栏杆外挑）');
    assert.ok(bb.z0 >= worldZ0 - 1.0 && bb.z1 <= worldZ1 + 1.0, '桥体不应越过南北桥头太远');
    const base = getHeight(wild, r.x0, r.z0) * STEP_H;
    assert.ok(bb.y1 - base > b.arch, '桥的栏杆/桥心应高出桥端');
    assert.ok(fx.lights.length + fx.glows.length >= 1, '石桥应带灯火');
  }
  // 木桥工厂（村庄溪上木桥）
  const village = buildVillageMap();
  const wb = village.bridges[0];
  assert.notEqual(wb.kind, 'stone');
  const mb = new MeshBuilder();
  buildBridge(mb, mkFx(), village, wb);
  const meshes = mb.finalize();
  assert.ok(meshes.length > 0 && mb.verts > 200, '木桥应有可观网格');
  assert.deepEqual(meshes.filter((m) => !ALLOWED_TEX.has(m.tex)).map((m) => m.tex), []);
});

test('模型工厂：两张地图使用的全部道具类型均已注册且可独立构建（防「隐形障碍」）', () => {
  const ALWAYS_MESH = ['bench', 'flower_pot', 'stone_lantern', 'gate', 'chest', 'boulder'];
  for (const [name, fn] of [['village', buildVillageMap], ['wild', buildWildMap]]) {
    const map = fn();
    for (const p of map.props) {
      assert.equal(typeof PROPS[p.type], 'function', `${name} 使用了未注册的道具类型：${p.type}（有碰撞体却无外观＝隐形障碍）`);
      const mb = new MeshBuilder();
      const fx = mkFx();
      const env = { at: (x, y, z) => [p.x + x, y, p.z + z], texKey: (k) => 'dyn:' + k, size: () => [64, 64] };
      const built = buildProp(mb, fx, p, env);
      assert.notEqual(built, false, `道具 ${p.type} 构建失败`);
      if (ALWAYS_MESH.includes(p.type)) assert.ok(mb.verts > 0, `道具 ${p.type} 应产出网格`);
      const bad = mb.finalize().filter((m) => !m.tex.startsWith('dyn:') && !ALLOWED_TEX.has(m.tex)).map((m) => m.tex);
      assert.deepEqual(bad, [], `${name}/${p.type} 使用了清单外贴图`);
      for (const it of fx.items) assert.ok(ALLOWED_TEX.has(it.tex), `${name}/${p.type} 引用了清单外贴图 ${it.tex}`);
      for (const dc of fx.decals) assert.ok(ALLOWED_TEX.has(dc.tex), `${name}/${p.type} 引用了清单外贴片 ${dc.tex}`);
      for (const l of fx.lights) assert.ok(l.x !== undefined || Array.isArray(l), '灯光数据结构异常');
    }
  }
  // 显式回归：长凳与花盆曾经只有碰撞体、没有工厂，导致打谷场出现看不见的阻挡
  for (const type of ['bench', 'flower_pot']) {
    assert.equal(typeof PROPS[type], 'function');
    const mb = new MeshBuilder(); const fx = mkFx();
    buildProp(mb, fx, { type, x: 10, z: 10, small: false }, { at: (x, y, z) => [x, y, z], texKey: (k) => 'dyn:' + k, size: () => [64, 64] });
    assert.ok(mb.verts > 0, `${type} 应产出可见网格`);
  }
});

// ---------------------------------------------------------------------------
// 整图装配
// ---------------------------------------------------------------------------
test('buildScene：村庄与山径均可装配，贴图键全部在资产清单内、网格结构合法且结果稳定', () => {
  const expect = {
    village: { minVerts: 40000, minLights: 20, water: 2 },
    wild: { minVerts: 30000, minLights: 10, water: 1 },
  };
  for (const [name, fn] of [['village', buildVillageMap], ['wild', buildWildMap]]) {
    const map = fn();
    const scene = buildScene(map, stubAssets);
    const e = expect[name];
    assert.ok(scene.stats.verts >= e.minVerts, `${name} 顶点数偏少：${scene.stats.verts}`);
    assert.ok(scene.stats.lights >= e.minLights, `${name} 光源数偏少：${scene.stats.lights}`);
    assert.equal(scene.water.length, e.water, `${name} 水面数量不符`);
    assert.equal(scene.ambient.tint, name === 'village' ? 'warm' : 'cool');
    assert.ok(scene.stats.trees > 100, '应生成大量植被实例');
    assert.ok(scene.fx.motes.length >= 3 && scene.fx.items.length > 50 && scene.fx.decals.length > 50);
    assert.equal(scene.map, map);

    // 网格合法性
    assert.ok(scene.meshes.length >= 10);
    let verts = 0;
    for (const m of scene.meshes) {
      assert.equal(typeof m.tex, 'string');
      assert.notEqual(m.tex, 'true', '不得出现把 true 当贴图键的坏桶');
      assert.ok(m.count > 0 && m.count % 3 === 0, `${m.tex} 顶点数应为 3 的倍数`);
      assert.equal(m.positions.length, m.count * 3);
      assert.equal(m.normals.length, m.count * 3);
      assert.equal(m.uvs.length, m.count * 2);
      assert.equal(m.colors.length, m.count * 4);
      verts += m.count;
      // 贴图键闭包：真实键必须在清单中；动态招牌（dyn:）是运行时绘制
      if (!m.tex.startsWith('dyn:')) {
        assert.ok(ALLOWED_TEX.has(m.tex), `${name} 场景使用了清单外的贴图键：${m.tex}`);
      }
    }
    assert.equal(verts, scene.stats.verts, 'stats.verts 应等于各桶顶点数之和');

    // 水面结构
    for (const w of scene.water) {
      assert.ok(w.id && w.count > 0);
      // count 为索引数（每格 2 个三角形 = 6 个索引）；每格 4 个顶点，按格展开
      const quads = w.count / 6;
      assert.ok(Number.isInteger(quads) && quads > 0, '水面索引数应为 6 的倍数');
      assert.equal(w.idx.length, w.count);
      assert.equal(w.pos.length, quads * 4 * 3, '水面顶点坐标长度异常');
      assert.equal(w.uv.length, quads * 4 * 2, '水面 UV 长度异常');
      assert.equal(w.shore.length, quads * 4, '岸线系数应逐顶点给出');
      assert.ok(Number.isFinite(w.level));
      assert.ok(w.uniforms && Array.isArray(w.uniforms.deep) && w.uniforms.flow.length === 2);
    }

    // 确定性：同图重复装配得到相同统计
    const again = buildScene(fn(), stubAssets);
    assert.deepEqual(again.stats, scene.stats, `${name} 场景装配应可复现`);

    // 粒子清单字段合法
    for (const mote of scene.fx.motes) assert.ok(mote.rate > 0 && mote.r > 0 && typeof mote.kind === 'string');
    for (const l of scene.fx.lights) {
      assert.ok(Number.isFinite(l.x) && Number.isFinite(l.y) && Number.isFinite(l.z));
      assert.ok(l.r > 0 && l.intensity > 0 && Array.isArray(l.color) && l.color.length === 3);
    }
    for (const t of scene.trees) {
      assert.ok(Number.isFinite(t.x) && Number.isFinite(t.z) && t.scale > 0);
      assert.ok(!t.placed || Number.isFinite(t.y), '已落位的树应有 y 坐标');
    }
  }
});

test('资产清单：文件齐备、精灵规格（主角 48×48 四方跑步）与招牌文本', () => {
  assert.ok(MANIFEST.textures && MANIFEST.spritesheets && MANIFEST.signs);
  const texCount = Object.keys(MANIFEST.textures).length;
  assert.ok(texCount >= 90, `贴图数量偏少：${texCount}`);
  let missing = [];
  for (const [k, v] of Object.entries(MANIFEST.textures)) {
    if (!v.src || !fs.existsSync(path.join(ASSET_DIR, v.src))) missing.push(`tex:${k}`);
  }
  for (const [k, v] of Object.entries(MANIFEST.spritesheets)) {
    if (!v.src || !fs.existsSync(path.join(ASSET_DIR, v.src))) missing.push(`sheet:${k}`);
    assert.ok(v.frameWidth >= 32 && v.frameHeight >= 32, `${k} 帧尺寸应 ≥32`);
    assert.ok(v.cols >= 1 && v.rows >= 1);
    if (v.directions) {
      assert.deepEqual(v.directions, ['down', 'left', 'right', 'up'], `${k} 应为四方朝向（下/左/右/上）`);
      assert.equal(v.rows >= 4, true);
    }
  }
  for (const [k, v] of Object.entries(MANIFEST.signs)) {
    if (!v.src || !fs.existsSync(path.join(ASSET_DIR, v.src))) missing.push(`sign:${k}`);
    assert.ok(typeof v.text === 'string' && v.text.length >= 1, `招牌 ${k} 缺少文本`);
  }
  assert.deepEqual(missing, [], '清单引用的文件应全部存在于磁盘');

  // 主角四方跑步：≥32×32（实为 48×48，6 列 × 4 行）
  const run = MANIFEST.spritesheets.hero_run;
  assert.ok(run.frameWidth >= 32 && run.frameHeight >= 32);
  assert.equal(run.cols, 6);
  assert.equal(run.rows, 4);
  assert.deepEqual(run.directions, ['down', 'left', 'right', 'up']);
  const idle = MANIFEST.spritesheets.hero_idle;
  assert.deepEqual(idle.directions, ['down', 'left', 'right', 'up']);
  // 敌人精灵
  for (const [k, size] of [['enemy_wisp', 64], ['enemy_wolf', 64], ['enemy_boss', 96]]) {
    assert.equal(MANIFEST.spritesheets[k].frameWidth, size);
    assert.equal(MANIFEST.spritesheets[k].frameHeight, size);
  }
  // 招牌文本覆盖关键地点
  const signTexts = Object.values(MANIFEST.signs).map((s) => s.text).join('|');
  for (const t of ['守火祠', '歇云居', '铁匠铺']) assert.ok(signTexts.includes(t), `招牌缺少「${t}」`);
  // 清单中的 PNG 均非空文件
  for (const v of [...Object.values(MANIFEST.textures), ...Object.values(MANIFEST.spritesheets), ...Object.values(MANIFEST.signs)]) {
    const p = path.join(ASSET_DIR, v.src);
    assert.ok(fs.statSync(p).size > 0, `${v.src} 为空文件`);
  }
});
