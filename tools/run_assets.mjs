#!/usr/bin/env node
/**
 * 资产管线总入口：依次调用 tools/asset_pipeline/*.py 生成全部可复用像素资产，
 * 并写入 public/assets/manifest.json。
 *
 * 用法：
 *   node tools/run_assets.mjs                 # 生成全部
 *   node tools/run_assets.mjs hero npc        # 只生成指定模块
 *   node tools/run_assets.mjs --list          # 列出模块
 *   PYTHON=/path/to/python node tools/run_assets.mjs
 *
 * 环境变量 PYTHON 可指定解释器；否则自动探测（需带 Pillow）。
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PIPE = join(ROOT, 'tools', 'asset_pipeline');

/** 模块顺序：先生成精灵，再生成贴图/牌匾（都会合并写入同一份 manifest）。 */
export const MODULES = [
  { key: 'hero', script: 'hero_sprites.py', desc: '主角洛伊 四方跑步/待机 48×48' },
  { key: 'npc', script: 'npc_sprites.py', desc: '七位村民 NPC 行走图' },
  { key: 'enemy', script: 'enemy_sprites.py', desc: '雾灵 / 山狼 / 雾魇' },
  { key: 'nature', script: 'nature_sprites.py', desc: '树木、灌木与地被' },
  { key: 'textures', script: 'textures.py', desc: '地表 / 墙体 / 屋顶 / 特效 / 牌匾幌子' },
];

function findPython() {
  const cands = [];
  if (process.env.PYTHON) cands.push(process.env.PYTHON);
  if (process.env.USERPROFILE) {
    cands.push(join(process.env.USERPROFILE, '.workbuddy', 'binaries', 'python', 'envs', 'default', 'Scripts', 'python.exe'));
  }
  cands.push('python', 'python3', 'py');
  for (const c of cands) {
    try {
      const r = spawnSync(c, ['-c', 'import PIL; print(PIL.__version__)'], { encoding: 'utf8' });
      if (r.status === 0) return c;
    } catch { /* 继续探测 */ }
  }
  return null;
}

export function runModule(py, mod, extraEnv = {}) {
  const t0 = Date.now();
  const r = spawnSync(py, [join(PIPE, mod.script)], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, PYTHONIOENCODING: 'utf-8', ...extraEnv },
  });
  const ms = Date.now() - t0;
  return { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || '').trim(), ms };
}

const args = process.argv.slice(2);
if (args.includes('--list')) {
  for (const m of MODULES) console.log(`${m.key.padEnd(9)} ${m.script.padEnd(20)} ${m.desc}`);
  process.exit(0);
}

const wanted = args.filter((a) => !a.startsWith('-'));
const mods = wanted.length ? MODULES.filter((m) => wanted.includes(m.key)) : MODULES;
if (!mods.length) {
  console.error(`未知模块：${wanted.join(', ')}（可选：${MODULES.map((m) => m.key).join(', ')}）`);
  process.exit(2);
}

const py = findPython();
if (!py) {
  console.error('找不到带 Pillow 的 Python 解释器。请设置环境变量 PYTHON 指向可用解释器。');
  process.exit(1);
}
console.log(`[assets] python = ${py}`);
console.log(`[assets] 工作目录 = ${ROOT}`);

let failed = 0;
for (const mod of mods) {
  process.stdout.write(`[assets] → ${mod.script} (${mod.desc}) ... `);
  const r = runModule(py, mod);
  if (r.ok) {
    console.log(`OK ${r.ms}ms`);
    for (const line of r.out.split(/\r?\n/).filter((l) => l.trim())) console.log(`         ${line}`);
  } else {
    failed++;
    console.log(`FAILED ${r.ms}ms`);
    if (r.out) console.log(r.out);
    if (r.err) console.log(r.err);
  }
}

// 汇总
const mPath = join(ROOT, 'public', 'assets', 'manifest.json');
if (existsSync(mPath)) {
  const man = JSON.parse(readFileSync(mPath, 'utf8'));
  const sum = (obj) => Object.keys(obj || {}).length;
  console.log(`[assets] manifest: ${sum(man.spritesheets)} spritesheets, ${sum(man.textures)} textures, ${sum(man.signs)} signs, ${sum(man.art)} art`);
}
if (failed) {
  console.error(`[assets] ${failed} 个模块失败`);
  process.exit(1);
}
console.log('[assets] 全部完成');
