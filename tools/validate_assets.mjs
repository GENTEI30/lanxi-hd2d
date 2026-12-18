#!/usr/bin/env node
/**
 * 资产校验：对照 manifest 检查文件是否存在、PNG 头尺寸与元数据是否一致、
 * 以及地图数据引用到的全部贴图 / 牌匾 / 精灵是否都已在清单中登记。
 *
 * 用法：node tools/validate_assets.mjs
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = join(ROOT, 'public', 'assets');
const errors = [];
const warns = [];
const err = (m) => errors.push(m);
const warn = (m) => warns.push(m);

function pngSize(file) {
  const b = readFileSync(file);
  if (b.length < 24 || b.toString('latin1', 1, 4) !== 'PNG') return null;
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), bytes: b.length };
}

const manPath = join(ASSETS, 'manifest.json');
if (!existsSync(manPath)) {
  console.error('缺少 public/assets/manifest.json，请先运行 node tools/run_assets.mjs');
  process.exit(1);
}
const man = JSON.parse(readFileSync(manPath, 'utf8'));
for (const k of ['spritesheets', 'textures', 'signs', 'art']) if (!man[k]) err(`manifest 缺少字段 ${k}`);

const sizes = new Map();
function checkFile(src, label) {
  const file = join(ASSETS, src);
  if (!existsSync(file)) { err(`${label}: 文件不存在 ${src}`); return null; }
  const size = pngSize(file);
  if (!size) { err(`${label}: 不是有效 PNG ${src}`); return null; }
  if (size.bytes < 100) warn(`${label}: 文件过小 (${size.bytes}B) ${src}`);
  sizes.set(src, size);
  return size;
}

// ---- spritesheets ----
for (const [key, s] of Object.entries(man.spritesheets)) {
  const size = checkFile(s.src, `sprite ${key}`);
  if (!size) continue;
  for (const f of ['frameWidth', 'frameHeight', 'cols', 'rows']) {
    if (!Number.isFinite(s[f]) || s[f] <= 0) err(`sprite ${key}: 缺少 ${f}`);
  }
  if (s.frameWidth * s.cols !== size.w || s.frameHeight * s.rows !== size.h) {
    err(`sprite ${key}: 表尺寸 ${size.w}x${size.h} 与 ${s.cols}x${s.rows} 帧 × ${s.frameWidth}x${s.frameHeight} 不符`);
  }
  if (s.kind === 'enemy' && !(s.hp > 0)) err(`sprite ${key}: 敌人缺少 hp`);
  if (s.kind === 'hero' || key.startsWith('hero_')) {
    if (s.frameWidth < 32 || s.frameHeight < 32) err(`sprite ${key}: 主角帧小于 32x32`);
  }
}

// ---- textures ----
for (const [key, t] of Object.entries(man.textures)) {
  const size = checkFile(t.src, `texture ${key}`);
  if (!size) continue;
  if (t.sheet) {
    if (t.frames * t.frameWidth !== size.w || t.frameHeight !== size.h) {
      err(`texture ${key}: 序列帧尺寸 ${size.w}x${size.h} 与 ${t.frames}×${t.frameWidth}x${t.frameHeight} 不符`);
    }
  } else if (t.pixelWidth !== undefined && (t.pixelWidth !== size.w || t.pixelHeight !== size.h)) {
    err(`texture ${key}: 元数据 ${t.pixelWidth}x${t.pixelHeight} 与实际 ${size.w}x${size.h} 不符`);
  }
  if (t.category === 'nature' && !(t.worldWidth > 0)) err(`texture ${key}: 缺少 worldWidth`);
}

// ---- signs / banners ----
for (const [key, s] of Object.entries(man.signs)) {
  const size = checkFile(s.src, `sign ${key}`);
  if (!size) continue;
  if (!s.text) err(`sign ${key}: 缺少文字`);
  if (size.h > 120 && s.kind !== 'banner') warn(`sign ${key}: 高度 ${size.h} 偏大`);
}

// ---- art ----
for (const [key, a] of Object.entries(man.art || {})) {
  checkFile(a.src, `art ${key}`);
}

// ---- 地图引用一致性 ----
const { buildVillageMap } = await import('../src/data/maps/village.js');
const { buildWildMap } = await import('../src/data/maps/wild.js');
const hasTex = (k) => Boolean(man.textures[k]);

function needTex(k, where) {
  if (!k) return;
  if (!hasTex(k)) err(`${where}: 引用了不存在的贴图 ${k}`);
}

for (const [mapName, build] of [['village', buildVillageMap], ['wild', buildWildMap]]) {
  const m = build();
  const gt = m.groundTheme || {};
  for (const [slot, val] of Object.entries(gt)) {
    for (const k of Array.isArray(val) ? val : [val]) needTex(k, `${mapName}.groundTheme.${slot}`);
  }
  for (const s of m.stairs || []) void s;
  for (const b of m.buildings || []) {
    if (b.sign) {
      if (!man.signs[b.sign]) err(`${mapName}.building ${b.id}: 缺少牌匾 ${b.sign}`);
      else if (!existsSync(join(ASSETS, man.signs[b.sign].src))) err(`${mapName}.building ${b.id}: 牌匾贴图未生成 ${b.sign}`);
    }
    if (!Number.isFinite(b.baseY)) err(`${mapName}.building ${b.id}: baseY 非数值`);
  }
  for (const p of m.props || []) {
    for (const f of ['sign', 'banner', 'kind']) {
      if (p[f] && String(p[f]).startsWith('banner_') && !man.signs[p[f]]) err(`${mapName}.prop ${p.type}: 缺少幌子 ${p[f]}`);
    }
    if (p.sign && !man.signs[p.sign]) err(`${mapName}.prop ${p.type}: 缺少牌匾 ${p.sign}`);
  }
  for (const t of m.trees || []) {
    const key = `tree_${t.kind}`;
    if (!hasTex(key)) err(`${mapName}.tree (${t.x},${t.z}): 缺少树木贴图 ${key}`);
  }
  for (const rf of [m.rimForest].filter(Boolean)) {
    for (const k of rf.kinds || []) if (!hasTex(`tree_${k}`)) err(`${mapName}.rimForest: 缺少树木贴图 tree_${k}`);
  }
  for (const n of m.npcs || []) {
    if (!man.spritesheets[`npc_${n.id}`]) err(`${mapName}.npc ${n.id}: 缺少精灵 npc_${n.id}`);
  }
  for (const b of m.bridges || []) if (!['wood', 'stone'].includes(b.kind)) err(`${mapName}.bridge ${b.id}: 未知材质 ${b.kind}`);
}

// ---- 必须存在的核心资产 ----
for (const k of ['hero_run', 'hero_idle', 'enemy_wisp', 'enemy_wolf', 'enemy_boss']) {
  if (!man.spritesheets[k]) err(`缺少核心精灵 ${k}`);
}
for (const k of ['glow_radial', 'shadow_blob', 'mist_soft', 'water_noise', 'flame_sheet', 'smoke_sheet', 'sigil_ring', 'flash_burst', 'slash_arc', 'foam_strip']) {
  if (!man.textures[k]) err(`缺少核心特效贴图 ${k}`);
}

const total = sizes.size;
const bytes = [...sizes.values()].reduce((a, s) => a + s.bytes, 0);
console.log(`[validate] spritesheets=${Object.keys(man.spritesheets).length} textures=${Object.keys(man.textures).length} signs=${Object.keys(man.signs).length} art=${Object.keys(man.art || {}).length}`);
console.log(`[validate] 校验 PNG ${total} 个，共 ${(bytes / 1024).toFixed(1)} KB`);
for (const w of warns) console.log(`  warn  ${w}`);
if (errors.length) {
  for (const e of errors) console.log(`  ERROR ${e}`);
  console.error(`[validate] 失败：${errors.length} 项错误`);
  process.exit(1);
}
console.log('[validate] 全部通过');
