#!/usr/bin/env node
/**
 * 实机冒烟测试（无头 Chrome / Edge，经 --remote-debugging-pipe 驱动，不依赖任何 TCP 端口）：
 *   标题 → 新游戏开场 → 村庄探索 → 灰盒模式 → 与岑伯对话 → 遇敌战斗（雾灵/胜利结算）
 *   → 穿过村南石坊进入雾隐山径 → 渡口与阿芷对话 → 山径两处宝箱（含护符宝箱）
 *   → 石桥观景 → 圣火祭坛首领战（破防 + 真姿阶段）→ 结局画面 → 返回标题。
 * 每一步都校验状态并与真实键盘输入交互，截图落在 public/_e2e/。
 *
 * 用法: node tools/e2e/cdp-smoke.mjs [--width=1024] [--height=576] [--out=public/_e2e]
 */
import { CDP, sleep, BASE_URL } from './cdp.mjs';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const argv = Object.fromEntries(process.argv.slice(2).map((a) => { const m = /^--([^=]+)=?(.*)$/.exec(a); return m ? [m[1], m[2] || '1'] : [a, '1']; }));
const WIDTH = Number(argv.width || 1280), HEIGHT = Number(argv.height || 720);
const OUT = path.resolve(ROOT, argv.out || 'public/_e2e');
fs.mkdirSync(OUT, { recursive: true });

const results = [];
let cdp = null;
let stage = 'boot';
const t0 = Date.now();

function ok(cond, msg) {
  if (cond) { results.push({ ok: true, msg }); console.log(`  ✔ ${msg}`); }
  else { results.push({ ok: false, msg }); console.log(`  ✘ ${msg}`); throw new Error(`断言失败：${msg}`); }
}
async function shot(name) {
  const file = path.join(OUT, name);
  await cdp.screenshot(file);
  console.log(`  📷 ${path.basename(name)} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
  return file;
}
const S = () => cdp.eval(`(() => { const g = window.__game, d = g.game.debugState(), b = g.game.battle, bv = g.battleView;
  return { mode: d.mode, busy: d.busy, map: d.map, x: d.x, z: d.z, facing: d.facing, party: d.party, gold: d.gold, inv: d.inventory,
    flags: d.flags, obj: d.objective, target: d.target, fade: d.fade, gray: d.graybox,
    battle: d.battle, bv: { busy: !!bv.busy, result: !!bv.resultShown, phase: bv.lastResult ? bv.lastResult.phase : null, step: bv.plan ? bv.plan.step : null },
    cur: b && b.current ? b.current.name : null,
    enemies: b ? b.enemies.map((e) => ({ name: e.name, hp: e.hp, shield: e.shield, broken: !!e.broken, alive: e.alive })) : [],
    stats: g.renderer.stats, frames: g.frames }; })()`);

/** 等探索态稳定（非 busy、淡入完成）。 */
async function settle(timeout = 40000) {
  const okk = await cdp.waitFor(`(() => { const g = window.__game.game; return g.mode === 'explore' && !g.busy && g.fadeV < 0.04; })()`, timeout, 150);
  if (!okk) { const s = await S(); throw new Error(`等待探索态超时：${JSON.stringify({ mode: s.mode, busy: s.busy, fade: s.fade, target: s.target })}`); }
  await sleep(350);
}
/** 连按 E 推进当前对话直到结束。 */
async function advanceDialogue(maxPresses = 160) {
  for (let i = 0; i < maxPresses; i++) {
    const m = await cdp.eval(`({ mode: window.__game.game.mode, busy: window.__game.game.busy })`);
    if (m.mode !== 'dialogue') return m;
    await cdp.key('E');
    await sleep(260);
  }
  throw new Error('对话推进超时');
}
/** 真实按键打完整场战斗：根指令默认「攻击」→ 目标默认第一个存活敌人 → E 确认。 */
async function fight(label, timeoutMs = 480000) {
  const start = Date.now();
  let presses = 0, lastRound = 0, sawBreak = false, sawPhase = false, lowestBoss = 1;
  while (Date.now() - start < timeoutMs) {
    const s = await cdp.eval(`(() => { const g = window.__game, b = g.game.battle, bv = g.battleView; return {
      mode: g.game.mode, result: !!bv.resultShown, phase: bv.lastResult ? bv.lastResult.phase : null, bvBusy: !!bv.busy,
      awaiting: b ? b.isAwaiting() : false, step: bv.plan ? bv.plan.step : null, round: b ? b.round : 0,
      bossPhase: b ? b.enemies.reduce((m, e) => Math.max(m, (e.phaseIndex || 0) + 1), 0) : 0,
      enemies: b ? b.enemies.map((e) => ({ name: e.name, hp: e.hp, max: e.maxHp, broken: !!e.broken, alive: e.alive })) : [] }; })()`);
    if (s.result) return { ...s, presses, rounds: lastRound, sawBreak, sawPhase, lowestBoss };
    if (s.mode !== 'battle') return { ...s, presses, rounds: lastRound, sawBreak, sawPhase, lowestBoss };
    if (s.round !== lastRound) { lastRound = s.round; if (s.round % 2 === 1 || s.presses < 12) console.log(`    · 第 ${s.round} 回合 [${label}] 敌方 ${s.enemies.map((e) => (e.alive ? `${e.name} ${e.hp}${e.broken ? ' 破' : ''}` : '倒')).join(' / ')}`); }
    if (s.enemies.some((e) => e.broken)) sawBreak = true;
    if (s.bossPhase >= 2 || s.enemies.some((e) => /真姿/.test(e.name))) sawPhase = true;
    if (s.awaiting && !s.bvBusy && s.step) {
      await cdp.key('E');
      presses++;
      await sleep(360);
    } else {
      await sleep(240);
    }
  }
  throw new Error(`${label} 战斗超时（已按 ${presses} 次 E，第 ${lastRound} 回合）`);
}
/** 依次尝试若干落脚点，传送到第一个可站立的位置。 */
async function tpTo(cands, facing = 'up') {
  for (const [x, z] of cands) {
    if (await cdp.eval(`window.__game.game.debugTeleport(${x}, ${z}, '${facing}')`)) return [x, z];
  }
  throw new Error(`无法传送到候选坐标：${JSON.stringify(cands)}`);
}
/** 在当前位置按下 E 与目标交互并等对话出现。 */
async function pressInteract() {
  await cdp.key('E');
  return cdp.waitFor(`window.__game.game.mode === 'dialogue'`, 6000, 100);
}

try {
  cdp = await CDP.launch({ width: WIDTH, height: HEIGHT, root: ROOT, gpu: !argv.software });
  await cdp.init({ width: WIDTH, height: HEIGHT });
  console.log(`\n[启动] 加载 ${BASE_URL}（${WIDTH}×${HEIGHT}，${argv.software ? 'SwiftShader 软件渲染' : '本机 GPU'}）`);

  // ---- 1. 标题画面 ----
  stage = 'title';
  await cdp.goto(BASE_URL, { timeout: 60000 });
  await sleep(1500);
  let s = await S();
  ok(s.mode === 'title', `标题画面就绪（mode=${s.mode}）`);
  ok(s.frames > 0, `渲染循环运行中（frames=${s.frames}）`);
  await shot('01-title.png');

  // ---- 2. 新游戏 → 开场旁白 → 村庄探索 ----
  stage = 'new-game';
  await cdp.key('E');
  ok(await cdp.waitFor(`window.__game.game.mode === 'dialogue'`, 8000, 120), '按 E 开始新游戏，进入开场对话');
  await sleep(900);
  await shot('02-intro-dialogue.png');
  await advanceDialogue();
  await settle();
  s = await S();
  ok(s.map === 'village' && s.mode === 'explore', `开场对话结束，进入岚溪村探索（x=${s.x}, z=${s.z}）`);
  ok(s.party.length === 1 && s.party[0] === 'luo', `初始队伍仅洛伊（${s.party.join(',')}）`);
  ok(s.flags.talkedElder !== true, '初始进度：尚未与岑伯交谈');
  await sleep(1500);
  await shot('03-village-explore.png');
  ok(s.stats.draws > 20 && s.stats.tris > 1000, `场景已绘制（draws=${s.stats.draws}, tris=${s.stats.tris}）`);

  // ---- 3. 灰盒模式 ----
  stage = 'graybox';
  ok((await cdp.eval(`window.__game.setGraybox(true)`)) === true, '切换灰盒模式（setGraybox(true)）');
  await sleep(1400);
  await shot('04-graybox.png');
  s = await S();
  ok(s.gray === true, '灰盒模式状态已生效');
  ok((await cdp.eval(`window.__game.toggleGraybox()`)) === false, '切换回正式渲染（toggleGraybox）');
  await sleep(600);

  // ---- 4. 岑伯对话：接取委托、获得旅人灯笼与阿蘅入队 ----
  stage = 'elder';
  const tpElder = await tpTo([[21.4, 25.2], [21.4, 25.0], [21.6, 25.1]], 'up');
  console.log('  传送到岑伯身旁：', tpElder.join(','));
  await sleep(1700);
  s = await S();
  ok(s.target && s.target.id === 'elder', `交互目标识别为岑伯（${s.target ? s.target.label : 'null'}）`);
  ok(await pressInteract(), '按 E 与岑伯交谈');
  await sleep(1400);
  await shot('05-elder-dialogue.png');
  await advanceDialogue();
  await settle();
  s = await S();
  ok(s.flags.talkedElder === true, '旗标 talkedElder 已置位');
  ok(s.party.includes('heng'), `阿蘅加入队伍（${s.party.join(',')}）`);
  ok(s.inv.herb_tea === 2, `获得回春药草×2（inventory.herb_tea=${s.inv.herb_tea}）`);
  ok(s.obj.includes('石坊'), `目标更新为出村（「${s.obj}」）`);
  await shot('06-elder-done.png');

  // ---- 5. 村庄遭遇战：雾灵 ----
  stage = 'battle-wisp';
  ok(await cdp.eval(`window.__game.game.debugStartBattle(['wisp'])`), '触发遭遇战（雾灵 ×1）');
  ok(await cdp.waitFor(`window.__game.game.mode === 'battle' && window.__game.game.battle && window.__game.game.battle.isAwaiting() && !window.__game.battleView.busy`, 30000, 150), '进入战斗并等待我方指令');
  await sleep(1300);
  await shot('07-battle-wisp.png');
  s = await S();
  ok(s.enemies.length === 1 && s.enemies[0].name === '雾灵', `敌方为雾灵（${s.enemies.map((e) => e.name).join(',')}）`);
  // 强化 1 点打一次，验证 BP 圆点与强化交互
  await cdp.key('right'); await sleep(420);
  const bpInfo = await cdp.eval(`(() => { const bv = window.__game.battleView; return { boost: bv.plan ? bv.plan.boost : -1 }; })()`);
  ok(bpInfo.boost === 1, `按 → 提升强化段数（boost=${bpInfo.boost}）`);
  await cdp.key('left'); await sleep(420);
  // 用真实按键走一次「技能」指令：2 打开技能列表 → E 选第一项「回春药」→ E 选目标（阿蘅自己）
  await cdp.key('2'); await sleep(320);
  ok((await cdp.eval(`window.__game.battleView.plan.step`)) === 'skill', '按 2 进入技能列表');
  await cdp.key('E'); await sleep(320);
  const afterSkillPick = await cdp.eval(`(() => { const bv = window.__game.battleView; return bv.plan ? bv.plan.step : 'committed'; })()`);
  if (afterSkillPick === 'target') { await cdp.key('E'); await sleep(420); }
  ok(await cdp.waitFor(`(() => { const b = window.__game.game.battle, bv = window.__game.battleView; return !bv.busy && b.log.some((l) => /回春药/.test(l.t || l.text || '')); })()`, 12000, 120), '技能「回春药」经技能面板施放并写入战斗日志');
  const fr = await fight('雾灵');
  ok(fr.phase === 'victory', `击败雾灵（回合 ${fr.rounds}，按键 ${fr.presses} 次）`);
  await shot('08-battle-result.png');
  await cdp.key('E');
  await settle();
  s = await S();
  ok(s.mode === 'explore' && s.map === 'village', '结算确认后回到村庄探索');
  ok(s.gold >= 0, `当前叶币 ${s.gold}`);

  // ---- 6. 出村 → 雾隐山径 ----
  stage = 'to-wild';
  const tpExit = await tpTo([[36.0, 70.2], [36.0, 69.6], [36.0, 70.8], [35.4, 70.2]], 'down');
  console.log('  传送到村南石坊出口：', tpExit.join(','));
  ok(await cdp.waitFor(`(() => { const g = window.__game.game; return g.mode === 'explore' && !g.busy && g.world.id === 'wild' && g.fadeV < 0.04; })()`, 30000, 150), '触发出口转场，切换至雾隐山径');
  await sleep(1600);
  s = await S();
  ok(s.map === 'wild', '当前地图为 wild');
  ok(s.flags.enteredWild === true, '旗标 enteredWild 已置位');
  ok(s.party.length === 2, `队伍跟随进入山径（${s.party.join(',')}）`);
  await shot('09-wild-arrival.png');

  // ---- 7. 渡口阿芷入队 ----
  stage = 'zhi';
  const tpZhi = await tpTo([[69.2, 65.1], [69.2, 64.9], [70.2, 64.6], [68.6, 64.9]], 'up');
  console.log('  传送到渡口阿芷身旁：', tpZhi.join(','));
  await sleep(1700);
  s = await S();
  ok(s.target && s.target.id === 'zhi', `交互目标识别为阿芷（${s.target ? s.target.label : 'null'}）`);
  ok(await pressInteract(), '按 E 与阿芷交谈');
  await sleep(1200);
  await shot('10-zhi-dialogue.png');
  await advanceDialogue();
  await settle();
  s = await S();
  ok(s.flags.zhiJoined === true, '旗标 zhiJoined 已置位');
  ok(s.party.includes('zhi'), `阿芷加入队伍（${s.party.join(',')}）`);

  // ---- 7b. 山径宝箱：旧木宝箱与缠藤宝箱（校验金币 / 道具 / 关键道具入账） ----
  stage = 'chest-hill';
  const beforeHill = await cdp.eval(`({ gold: window.__game.game.state.gold, sp: window.__game.game.state.inventory.spirit_grass || 0 })`);
  const tpChest1 = await tpTo([[29.4, 68.8], [29.4, 68.3], [28.6, 68.7], [30.0, 68.5], [29.4, 65.3]], 'up');
  console.log('  传送到小丘北侧宝箱旁：', tpChest1.join(','));
  await sleep(1500);
  s = await S();
  ok(s.target && s.target.id === 'chest_hill', `交互目标识别为小丘宝箱（${s.target ? s.target.label : 'null'}）`);
  ok(await pressInteract(), '按 E 打开旧木宝箱');
  await sleep(800);
  await advanceDialogue();
  await settle();
  const afterHill = await cdp.eval(`({ gold: window.__game.game.state.gold, sp: window.__game.game.state.inventory.spirit_grass || 0, flag: !!window.__game.game.state.flags.chest_chest_hill, chests: window.__game.game.state.stats.chests || 0 })`);
  ok(afterHill.flag === true, '旗标 chest_chest_hill 已置位');
  ok(afterHill.gold === beforeHill.gold + 120, `旧木宝箱金币 +120（${beforeHill.gold} → ${afterHill.gold}）`);
  ok(afterHill.sp === beforeHill.sp + 1, '旧木宝箱获得提神草 ×1');
  ok(afterHill.chests === 1, '宝箱计数 stats.chests 记为 1');
  await shot('10b-chest-hill.png');
  // 已开过的宝箱不再成为交互目标
  s = await S();
  ok(!(s.target && s.target.id === 'chest_hill'), '已开启的宝箱不再被识别为目标');

  stage = 'chest-grove';
  const beforeGrove = await cdp.eval(`({ gold: window.__game.game.state.gold, tea: window.__game.game.state.inventory.herb_tea || 0 })`);
  const tpChest2 = await tpTo([[88.6, 32.4], [88.6, 32.0], [87.8, 32.2], [89.2, 32.2], [88.6, 29.2]], 'up');
  console.log('  传送到东侧林间空地宝箱旁：', tpChest2.join(','));
  await sleep(1500);
  s = await S();
  ok(s.target && s.target.id === 'chest_grove', `交互目标识别为林间宝箱（${s.target ? s.target.label : 'null'}）`);
  ok(await pressInteract(), '按 E 打开缠藤的宝箱');
  await sleep(800);
  await advanceDialogue();
  await settle();
  const afterGrove = await cdp.eval(`({ gold: window.__game.game.state.gold, tea: window.__game.game.state.inventory.herb_tea || 0, charm: !!window.__game.game.state.keyItems.mist_charm, flag: !!window.__game.game.state.flags.chest_chest_grove, chests: window.__game.game.state.stats.chests || 0 })`);
  ok(afterGrove.flag === true, '旗标 chest_chest_grove 已置位');
  ok(afterGrove.charm === true, '获得关键道具「雾隐护符」');
  ok(afterGrove.gold === beforeGrove.gold + 160, `缠藤宝箱金币 +160（${beforeGrove.gold} → ${afterGrove.gold}）`);
  ok(afterGrove.tea === beforeGrove.tea + 2, '缠藤宝箱获得回春药草 ×2');
  ok(afterGrove.chests === 2, '宝箱计数 stats.chests 记为 2');
  await shot('10c-chest-grove.png');

  // ---- 8. 石桥与横穿河流 ----
  stage = 'bridge';
  const tpBridge = await tpTo([[53.0, 47.5], [54.0, 46.0], [53.0, 44.0]], 'up');
  console.log('  传送到跨河石桥：', tpBridge.join(','));
  await sleep(2600);
  await shot('11-wild-bridge.png');

  // ---- 9. 首领战：圣火祭坛的雾魇（含真姿阶段） ----
  stage = 'boss';
  await cdp.eval(`window.__game.game.debugGrant()`); // 拔高到 Lv3 三人，专测首领机制
  await sleep(600);
  const tpBoss = await tpTo([[52.0, 19.8], [53.0, 19.6], [51.0, 19.8], [52.0, 20.3], [54.0, 18.5], [49.5, 18.6]], 'up');
  console.log('  步入圣火祭坛前庭：', tpBoss.join(','));
  ok(await cdp.waitFor(`window.__game.game.mode === 'cutscene' || window.__game.game.mode === 'dialogue' || window.__game.game.mode === 'battle'`, 12000, 120), '触发首领登场过场');
  await sleep(1400);
  await shot('12-boss-intro.png');
  // 过场 → 首领开场白 → 战斗
  for (let i = 0; i < 200; i++) {
    const m = await cdp.eval(`({ mode: window.__game.game.mode, awaiting: window.__game.game.battle ? window.__game.game.battle.isAwaiting() : false, cut: window.__game.game._cutscene || '', busy: window.__game.battleView.busy })`);
    if (m.mode === 'battle' && m.awaiting && !m.busy) break;
    if (m.mode === 'dialogue') await cdp.key('E');
    await sleep(280);
  }
  ok((await cdp.eval(`window.__game.game.mode`)) === 'battle', '首领开场白结束，进入首领战');
  await sleep(1600);
  await shot('13-boss-battle.png');
  s = await S();
  ok(s.enemies.length === 1 && s.enemies[0].name.includes('雾魇'), `首领为雾魇（${s.enemies.map((e) => e.name + ' HP' + e.hp).join(',')}）`);
  const fr2 = await fight('雾魇', 600000);
  ok(fr2.phase === 'victory', `击败雾魇（回合 ${fr2.rounds}，按键 ${fr2.presses} 次）`);
  ok(fr2.sawBreak, '战斗中触发了破防（弱点削盾至 0）');
  ok(fr2.sawPhase, '首领进入了「真姿」阶段');
  await shot('14-boss-result.png');
  await cdp.key('E');

  // ---- 10. 结局 ----
  stage = 'ending';
  ok(await cdp.waitFor(`window.__game.game.mode === 'dialogue'`, 20000, 150), '首领结算后进入尾声对话');
  await sleep(800);
  await advanceDialogue();
  ok(await cdp.waitFor(`window.__game.game.mode === 'ending'`, 20000, 150), '尾声对话结束，进入结局画面');
  await sleep(1800);
  s = await S();
  ok(s.flags.bossDefeated === true, '旗标 bossDefeated 已置位');
  ok(s.flags.endingSeen === true, '旗标 endingSeen 已置位');
  await shot('15-ending.png');
  await cdp.key('E');
  ok(await cdp.waitFor(`window.__game.game.mode === 'title'`, 15000, 150), '结局确认后回到标题');
  await sleep(1800);
  await shot('16-title-after.png');
  const hasSave = await cdp.eval(`(() => { try { return !!localStorage.getItem('lanxi_save_v1'); } catch (e) { return false; } })()`);
  ok(hasSave, '自动存档已写入 localStorage（lanxi_save_v1）');

  // ---- 11. 运行时错误检查 ----
  stage = 'errors';
  const errs = cdp.errors.slice();
  ok(errs.length === 0, `运行期零错误（${errs.length} 条）${errs.length ? '：' + errs.join(' | ') : ''}`);
  ok(cdp.consoleLogs.filter((l) => /缺少贴图键|WebGL|GL_INVALID/.test(l)).length === 0, '无缺失贴图 / WebGL 警告');

  console.log(`\n全部通过：${results.length} 项断言，用时 ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  console.log(`截图目录：${OUT}`);
} catch (e) {
  console.error(`\n[失败于阶段 ${stage}] ${e.message}`);
  try { if (cdp && !cdp.closed) { await cdp.screenshot(path.join(OUT, '_fail.png')); const s = await S(); console.error('当前状态:', JSON.stringify(s).slice(0, 900)); } } catch { /* ignore */ }
  if (cdp) console.error('页面错误:', cdp.errors.join('\n') || '(none)');
  process.exitCode = 1;
} finally {
  if (cdp) await cdp.close().catch(() => {});
  console.log(`完成断言 ${results.filter((r) => r.ok).length}/${results.length}`);
  process.exit(process.exitCode || 0);
}
