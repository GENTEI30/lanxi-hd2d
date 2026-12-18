#!/usr/bin/env node
/**
 * 单文件发行版（dist/lanxi-hd2d.html）的实机验证：
 *   以 file:// 直接打开（不经任何 HTTP 服务），确认：
 *   - 资源全部来自内联 data URL / 本地文件，零 http(s) 请求；
 *   - 标题 → 新游戏 → 村庄探索 → 岑伯对话 → 雾灵战斗 → 结算回探索 → 存档 全流程可玩；
 *   - 无运行期错误、无缺失贴图、无外链样式/脚本。
 *
 * 用法: node tools/e2e/verify-single.mjs [--file=dist/lanxi-hd2d.html] [--out=public/_e2e]
 */
import { CDP, sleep } from './cdp.mjs';
import path from 'node:path';
import fs from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const argv = Object.fromEntries(process.argv.slice(2).map((a) => { const m = /^--([^=]+)=?(.*)$/.exec(a); return m ? [m[1], m[2] || '1'] : [a, '1']; }));
const FILE = path.resolve(ROOT, argv.file || 'dist/lanxi-hd2d.html');
const OUT = path.resolve(ROOT, argv.out || 'public/_e2e');
fs.mkdirSync(OUT, { recursive: true });

const results = [];
let cdp, stage = 'boot';
let okCount = 0;
const ok = (cond, msg) => {
  results.push({ ok: !!cond, msg });
  if (cond) { okCount++; console.log(`  ✔ ${msg}`); }
  else { console.log(`  ✘ ${msg}`); throw new Error(`断言失败：${msg}`); }
};
const S = () => cdp.eval(`(() => { const g = window.__game, d = g.game.debugState(), b = g.game.battle, bv = g.battleView;
  return { mode: d.mode, busy: d.busy, map: d.map, x: d.x, z: d.z, party: d.party, gold: d.gold, inv: d.inventory, flags: d.flags, obj: d.objective, target: d.target,
    battle: d.battle, bv: { result: !!bv.resultShown, phase: bv.lastResult ? bv.lastResult.phase : null, step: bv.plan ? bv.plan.step : null, busy: !!bv.busy },
    enemies: b ? b.enemies.map((e) => ({ name: e.name, hp: e.hp, alive: e.alive })) : [], stats: g.renderer.stats, frames: g.frames }; })()`);
const shot = async (n) => { await cdp.screenshot(path.join(OUT, n)); console.log(`  📷 ${n}`); };
const settle = async () => { const r = await cdp.waitFor(`(() => { const g = window.__game.game; return g.mode === 'explore' && !g.busy && g.fadeV < 0.04; })()`, 30000, 150); if (!r) throw new Error('等待探索态超时'); await sleep(350); };
async function advanceDialogue(max = 120) {
  for (let i = 0; i < max; i++) {
    const m = await cdp.eval(`({ mode: window.__game.game.mode })`);
    if (m.mode !== 'dialogue') return;
    await cdp.key('E'); await sleep(240);
  }
  throw new Error('对话推进超时');
}
async function fight(max = 30000) {
  const t0 = Date.now(); let presses = 0;
  while (Date.now() - t0 < max) {
    const s = await cdp.eval(`(() => { const g = window.__game, b = g.game.battle, bv = g.battleView; return { mode: g.game.mode, result: !!bv.resultShown, phase: bv.lastResult ? bv.lastResult.phase : null, awaiting: b ? b.isAwaiting() : false, step: bv.plan ? bv.plan.step : null, busy: !!bv.busy }; })()`);
    if (s.result) return s;
    if (s.mode !== 'battle') return s;
    if (s.awaiting && !s.busy && s.step) { await cdp.key('E'); presses++; await sleep(340); } else await sleep(220);
  }
  throw new Error(`战斗超时（已按 E ${presses} 次）`);
}
const tp = async (x, z, facing) => cdp.eval(`window.__game.game.debugTeleport(${x}, ${z}, '${facing}')`);
const t0 = Date.now();

try {
  ok(fs.existsSync(FILE), `单文件存在：${path.relative(ROOT, FILE)}（${(fs.statSync(FILE).size / 1024).toFixed(0)} KB）`);
  const url = pathToFileURL(FILE).href;
  cdp = await CDP.launch({ width: 1280, height: 720, root: ROOT, gpu: !argv.software });
  await cdp.init({ width: 1280, height: 720, net: false });
  const reqs = [];
  cdp.on('Network.requestWillBeSent', (p) => { const u = (p.request && p.request.url) || ''; if (!/^(about:|chrome-extension:|data:)/.test(u)) reqs.push(u); });
  await cdp.send('Network.enable', { maxTotalBufferSize: 1, maxResourceBufferSize: 1 });

  stage = 'open';
  console.log(`\n[单文件验证] 直接打开 ${url}`);
  await cdp.goto(url, { timeout: 60000 });
  await sleep(1500);
  let s = await S();
  ok(s.mode === 'title', `标题画面就绪（mode=${s.mode}）`);
  ok(s.frames > 0, `渲染循环运行中（frames=${s.frames}）`);
  const dom = await cdp.eval(`({ proto: location.protocol, modules: document.querySelectorAll('script[type="module"]').length, ext: [...document.querySelectorAll('script[src],link[rel=stylesheet],link[href^="http"]')].map((e) => e.src || e.href), imgs: document.querySelectorAll('img').length, tex: window.__game.assets.tex.size, missing: window.__game.assets.missing.size })`);
  ok(dom.proto === 'file:', '确以 file:// 协议打开');
  ok(dom.modules === 0 && dom.ext.length === 0, `无外部模块/样式/脚本引用（module=${dom.modules}, ext=${dom.ext.length}）`);
  ok(dom.tex >= 120 && dom.missing === 0, `内联资产全部入显存（纹理 ${dom.tex} 张，缺失 ${dom.missing}）`);
  await shot('s01-title.png');

  stage = 'new-game';
  await cdp.key('E');
  ok(await cdp.waitFor(`window.__game.game.mode === 'dialogue'`, 8000, 120), '按 E 开始新游戏，进入开场旁白');
  await sleep(800); await shot('s02-intro.png');
  await advanceDialogue();
  await settle();
  s = await S();
  ok(s.map === 'village' && s.mode === 'explore', `进入岚溪村探索（x=${s.x}, z=${s.z}）`);
  ok(s.stats.draws > 20 && s.stats.tris > 1000, `场景已绘制（draws=${s.stats.draws}, tris=${s.stats.tris}）`);
  await sleep(1200); await shot('s03-village.png');

  stage = 'elder';
  ok(await tp(21.4, 25.2, 'up'), '传送到岑伯身旁');
  await sleep(1600);
  s = await S();
  ok(s.target && s.target.id === 'elder', `交互目标识别为岑伯（${s.target ? s.target.label : 'null'}）`);
  await cdp.key('E');
  ok(await cdp.waitFor(`window.__game.game.mode === 'dialogue'`, 6000, 100), '按 E 与岑伯交谈');
  await sleep(1000); await shot('s04-elder.png');
  await advanceDialogue(); await settle();
  s = await S();
  ok(s.flags.talkedElder === true && s.party.includes('heng'), `委托完成：阿蘅入队（${s.party.join(',')}）`);
  ok(s.inv.herb_tea === 2, `获得回春药草×2（inventory.herb_tea=${s.inv.herb_tea}）`);

  stage = 'battle';
  ok(await cdp.eval(`window.__game.game.debugStartBattle(['wisp'])`), '触发雾灵遭遇战');
  ok(await cdp.waitFor(`window.__game.game.mode === 'battle' && window.__game.game.battle && window.__game.game.battle.isAwaiting() && !window.__game.battleView.busy`, 20000, 150), '进入战斗并等待我方指令');
  await sleep(1200); await shot('s05-battle.png');
  s = await S();
  ok(s.enemies.length === 1 && s.enemies[0].name === '雾灵', `敌方为雾灵（${s.enemies.map((e) => e.name).join(',')}）`);
  const fr = await fight();
  ok(fr.phase === 'victory', `击败雾灵（结算 ${fr.phase}）`);
  await sleep(400); await shot('s06-result.png');
  await cdp.key('E'); await settle();
  s = await S();
  ok(s.mode === 'explore' && s.map === 'village', '结算确认后回到村庄探索');
  const store = await cdp.eval(`(() => { try { const raw = localStorage.getItem('lanxi_save_v1'); return raw ? JSON.parse(raw).map || 'parsed' : null; } catch (e) { return 'ERR:' + e.name; } })()`);
  ok(store === 'village', `file:// 下存档已写入 localStorage（map=${store}）`);

  stage = 'net';
  const http = reqs.filter((u) => /^https?:/i.test(u));
  ok(http.length === 0, `全程零 http(s) 请求（共 ${reqs.length} 条请求，全部为 file:// 或内联数据）`);
  ok(cdp.errors.length === 0, `运行期零错误（${cdp.errors.length}）`);
  const warns = cdp.consoleLogs.filter((l) => /缺少贴图|WebGL|GL_INVALID/i.test(l));
  ok(warns.length === 0, `无缺失贴图/WebGL 警告（${warns.length}）`);

  console.log(`\n全部通过：${okCount} / ${results.length} 项断言，用时 ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  console.log(`截图目录：${OUT}`);
} catch (e) {
  console.error(`\n✘ [${stage}] ${e.message}`);
  if (cdp) {
    console.error('运行期错误：', cdp.errors.slice(0, 6).join(' | ') || '（无）');
    try { await cdp.screenshot(path.join(OUT, '_single_fail.png')); console.error('失败截图：', path.join(OUT, '_single_fail.png')); } catch { /* ignore */ }
  }
  process.exitCode = 1;
} finally {
  if (cdp) { try { await cdp.close(); } catch { /* ignore */ } }
}
