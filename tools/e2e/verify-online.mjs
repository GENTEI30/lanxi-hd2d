#!/usr/bin/env node
/**
 * 线上版（GitHub Pages）实机验证：
 *   无头 Chrome 直接访问公开 HTTPS 地址，确认真实用户「打开即玩」：
 *   - 以 HTTPS 访问、window.__game.ready 就绪、标题 → 新游戏 → 开场 → 村庄探索；
 *   - 全部内联贴图上传显存且零缺失、真实按键移动生效、零运行期错误；
 *   - 网络层只有 1 个文档请求、无任何外部资源请求、无缺失贴图 / WebGL 警告。
 *
 * 用法: node tools/e2e/verify-online.mjs [--url=https://gentei30.github.io/lanxi-hd2d/]
 */
import { CDP, sleep } from './cdp.mjs';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const argv = Object.fromEntries(process.argv.slice(2).map((a) => { const m = /^--([^=]+)=?(.*)$/.exec(a); return m ? [m[1], m[2] || '1'] : [a, '1']; }));
const TARGET = argv.url || 'https://gentei30.github.io/lanxi-hd2d/';
const OUT = path.resolve(ROOT, argv.out || 'public/_e2e');
fs.mkdirSync(OUT, { recursive: true });
let okN = 0, total = 0; const fails = [];
const ok = (c, m) => { total++; if (c) { okN++; console.log('  ✔ ' + m); } else { fails.push(m); console.log('  ✘ ' + m); } };
// 线上页面传输的是预压缩后的单文件（约 1 MB），慢网下首屏可能需数十秒，给足超时
const NAV_TIMEOUT = Number(argv.timeout || 330000);
const t0 = Date.now();

const cdp = await CDP.launch({ width: 1280, height: 720, root: ROOT, gpu: !argv.software, extraArgs: ['--no-proxy-server'] });
try {
  await cdp.init({ width: 1280, height: 720, net: false });
  const reqs = [];
  cdp.on('Network.responseReceived', (p) => { const u = (p.response && p.response.url) || ''; if (/^https?:/i.test(u)) reqs.push({ url: u, status: p.response.status, type: p.type }); });
  await cdp.send('Network.enable', {});
  console.log(`[在线验证] ${TARGET}`);
  await cdp.goto(TARGET, { timeout: NAV_TIMEOUT });
  console.log(`  页面就绪用时 ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  await sleep(2500);
  const info = await cdp.eval(`(() => { const g = window.__game; const d = g.game.debugState(); return {
    proto: location.protocol, host: location.host, ready: g.ready, frames: g.frames, mode: d.mode,
    tex: g.assets.tex.size, missing: g.assets.missing.size, draws: g.renderer.stats.draws, tris: g.renderer.stats.tris,
    hasModuleScript: document.querySelectorAll('script[type="module"]').length } })()`);
  ok(/^https?:$/.test(info.proto), `以 ${info.proto}// 访问 ${info.host}`);
  ok(info.ready === true, 'window.__game.ready 就绪');
  ok(info.mode === 'title', `进入标题画面（mode=${info.mode}）`);
  ok(info.frames > 10, `渲染循环运行中（frames=${info.frames}）`);
  ok(info.tex >= 120 && info.missing === 0, `全部内联贴图已上传显存（tex=${info.tex}, missing=${info.missing}）`);
  ok(info.draws > 10 && info.tris > 1000, `标题画面已绘制（draws=${info.draws}, tris=${info.tris}）`);
  await cdp.screenshot(path.join(OUT, 'online-01-title.png'));
  console.log('  📷 online-01-title.png');

  await cdp.key('E');
  ok(await cdp.waitFor(`window.__game.game.mode === 'dialogue'`, 15000, 150), '按 E 开始新游戏，进入开场旁白');
  await sleep(1000);
  await cdp.screenshot(path.join(OUT, 'online-02-intro.png'));
  console.log('  📷 online-02-intro.png');
  for (let i = 0; i < 120; i++) {
    if ((await cdp.eval(`window.__game.game.mode`)) !== 'dialogue') break;
    await cdp.key('E'); await sleep(240);
  }
  ok(await cdp.waitFor(`(() => { const g = window.__game.game; return g.mode === 'explore' && !g.busy && g.fadeV < 0.04; })()`, 30000, 150), '开场旁白结束，进入岚溪村探索');
  await sleep(1500);
  const st = await cdp.eval(`(() => { const g = window.__game, d = g.game.debugState(); return { map: d.map, x: d.x, z: d.z, party: d.party, draws: g.renderer.stats.draws, tris: g.renderer.stats.tris }; })()`);
  ok(st.map === 'village' && st.party.join(',') === 'luo', `角色位于岚溪村（${st.x}, ${st.z}），队伍 ${st.party.join(',')}`);
  ok(st.draws > 20 && st.tris > 5000, `村庄场景已绘制（draws=${st.draws}, tris=${st.tris}）`);
  await cdp.screenshot(path.join(OUT, 'online-03-village.png'));
  console.log('  📷 online-03-village.png');

  // 真实按键移动：长按 D 1.2s，确认坐标真实变化（防止只渲染不响应输入）
  const x0 = st.x;
  await cdp.hold('D', 1200);
  await sleep(300);
  const x1 = await cdp.eval(`window.__game.game.debugState().x`);
  ok(Math.abs(x1 - x0) > 0.8, `长按 D 后角色发生真实移动（x ${x0} → ${x1.toFixed(2)}）`);

  const https = reqs.filter((r) => /^https?:/i.test(r.url));
  const external = https.filter((r) => { try { return new URL(r.url).origin !== new URL(TARGET).origin; } catch { return true; } });
  ok(https.every((r) => r.status === 200), `文档与子资源全部 HTTP 200（${https.map((r) => r.status + ' ' + r.url).join(' ; ')}）`);
  ok(external.length === 0, `无任何跨域外部资源请求（${external.length}）`);
  ok(cdp.errors.length === 0, `运行期零错误（${cdp.errors.length}${cdp.errors.length ? '：' + cdp.errors.slice(0, 3).join(' | ') : ''}）`);
  const warns = cdp.consoleLogs.filter((l) => /缺少贴图|WebGL|GL_INVALID/i.test(l));
  ok(warns.length === 0, `无缺失贴图 / WebGL 警告（${warns.length}）`);
  console.log(`\n${fails.length ? '未通过' : '全部通过'}：${okN} / ${total} 项断言，用时 ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  if (fails.length) process.exitCode = 1;
} catch (e) {
  console.error('✘ 异常：' + e.message);
  console.error('运行期错误：' + (cdp.errors.slice(0, 5).join(' | ') || '（无）'));
  try { await cdp.screenshot(path.join(OUT, '_online_fail.png')); } catch { /* ignore */ }
  process.exitCode = 1;
} finally {
  await cdp.close().catch(() => {});
}
