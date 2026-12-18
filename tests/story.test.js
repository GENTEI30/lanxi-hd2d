/**
 * 剧情与状态流转测试：任务目标 objectiveFor 的推进链、对话 act 幂等性、
 * 对话对「Game 实例 / 裸状态」两种入参的兼容、各交互物对话与宝箱数据完整性。
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  getDialogue, objectiveFor, CHESTS, KEY_ITEMS, ITEMS, CHARACTERS, ENDING_CREDITS, ELEMENTS,
} from '../src/game/story.js';
import { buildVillageMap } from '../src/data/maps/village.js';
import { buildWildMap } from '../src/data/maps/wild.js';

/** 最小化的 Game 替身：只实现剧情脚本会调用的接口。 */
function fakeGame(flags = {}, party = ['luo']) {
  const calls = { toasts: [], audio: [], saved: 0, ended: 0 };
  const state = {
    flags: { ...flags }, party: [...party], inventory: {}, keyItems: {}, gold: 0, chars: {},
  };
  const game = {
    state, calls,
    setFlag(k, v = true) { state.flags[k] = v; },
    addItem(k, n = 1) { state.inventory[k] = (state.inventory[k] || 0) + n; },
    addKeyItem(k) { state.keyItems[k] = true; },
    addMember(id) { if (!state.party.includes(id)) state.party.push(id); },
    saveGame() { calls.saved++; },
    audio: { play(k) { calls.audio.push(k); } },
    toast(text, kind = 'info') { calls.toasts.push({ text, kind }); },
    triggerEnding() { calls.ended++; },
  };
  return game;
}

/** 模拟播完一段对话：逐句执行 act，最后执行 onEnd。返回该对话对象。 */
function play(id, game) {
  const dlg = getDialogue(id, game);
  assert.ok(Array.isArray(dlg.lines) && dlg.lines.length >= 1, `对话 ${id} 应至少有一句`);
  for (const line of dlg.lines) {
    assert.equal(typeof line.text, 'string');
    assert.ok(line.text.length > 0);
    if (line.act) line.act();
  }
  if (dlg.onEnd) dlg.onEnd();
  return dlg;
}
const hasAct = (dlg) => dlg.lines.some((l) => typeof l.act === 'function');
const textOf = (dlg) => dlg.lines.map((l) => l.text).join('\n');

test('objectiveFor：按剧情旗标依次推进目标', () => {
  const st = (flags) => ({ flags, map: 'village' });
  let o = objectiveFor(st({}));
  assert.equal(o.title, '守火祠的委托');
  assert.ok(o.text.includes('守火祠'));

  o = objectiveFor(st({ talkedElder: true }));
  assert.equal(o.title, '离开岚溪村');
  assert.ok(o.text.includes('石坊'));

  o = objectiveFor(st({ talkedElder: true, enteredWild: true }));
  assert.equal(o.title, '雾隐山径');
  assert.ok(o.text.includes('石桥'));

  o = objectiveFor(st({ talkedElder: true, enteredWild: true, zhiJoined: true }));
  assert.equal(o.title, '圣火祭坛');
  assert.ok(o.text.includes('祭坛'));

  o = objectiveFor(st({ talkedElder: true, enteredWild: true, zhiJoined: true, bossDefeated: true }));
  assert.equal(o.title, '尾声');

  const fin = objectiveFor(st({ talkedElder: true, enteredWild: true, zhiJoined: true, bossDefeated: true, endingSeen: true }));
  assert.equal(fin.title, '尾声');
  assert.ok(fin.text.includes('十二年'));

  // 容错：没有 flags 字段也不应抛错
  assert.equal(objectiveFor({}).title, '守火祠的委托');
});

test('intro：四句旁白，无 act，交代背景与主角', () => {
  const dlg = getDialogue('intro', fakeGame());
  assert.equal(dlg.lines.length, 4);
  assert.ok(dlg.lines.every((l) => l.who === ''));
  assert.ok(textOf(dlg).includes('洛伊'));
  assert.equal(hasAct(dlg), false);
});

test('岑伯首次对话：授予灯笼、药草×2，阿蘅入队并更新目标；重复对话不再触发奖励', () => {
  const g = fakeGame();
  const dlg = play('elder', g);
  assert.equal(g.state.flags.talkedElder, true);
  assert.equal(g.state.keyItems.lantern, true);
  assert.equal(g.state.inventory.herb_tea, 2);
  assert.deepEqual(g.state.party, ['luo', 'heng']);
  assert.ok(g.calls.audio.includes('open') && g.calls.audio.includes('levelup'));
  assert.ok(g.calls.saved >= 1, '关键剧情后应自动存档');
  assert.equal(g.calls.toasts.length, 1);
  assert.equal(g.calls.toasts[0].kind, 'scroll');
  assert.ok(g.calls.toasts[0].text.includes('雾隐山径'));
  assert.equal(objectiveFor(g.state).title, '离开岚溪村');

  // 再次对话：只给提示，不再发奖励
  const again = play('elder', g);
  assert.equal(hasAct(again), false);
  assert.equal(g.state.inventory.herb_tea, 2, '重复对话不应重复发药草');
  assert.deepEqual(g.state.party, ['luo', 'heng']);
  assert.equal(g.calls.toasts.length, 1);
  assert.ok(textOf(again).includes('石坊'));

  // 击败首领后的对话：提及圣火重燃，无奖励脚本
  const g2 = fakeGame({ talkedElder: true, bossDefeated: true }, ['luo', 'heng', 'zhi']);
  const after = play('elder', g2);
  assert.equal(hasAct(after), false);
  assert.ok(textOf(after).includes('火'));
  assert.notEqual(textOf(after), textOf(again));
});

test('getDialogue 同时接受 Game 实例与裸状态对象（两种入参结果一致）', () => {
  const g = fakeGame({ talkedElder: true, zhiJoined: true }, ['luo', 'heng', 'zhi']);
  const raw = { flags: { talkedElder: true, zhiJoined: true }, party: ['luo', 'heng', 'zhi'] };
  for (const id of ['elder', 'zhi', 'liu', 'qin', 'shen', 'obj_shrine_steps', 'obj_altar', 'obj_market_stall']) {
    assert.equal(textOf(getDialogue(id, g)), textOf(getDialogue(id, raw)), `对话 ${id} 两种入参应一致`);
  }
  // 无参 / 空对象不崩溃（走首次分支）
  assert.ok(getDialogue('zhi', {}).lines.length >= 1);
  assert.ok(getDialogue('zhi', null).lines.length >= 1);
});

test('柳婶 / 老秦 / 沈夫子 / 阿芷 / 阿蘅：一次性旗标与入队脚本各自只生效一次', () => {
  // 柳婶：梅子茶 → 回春药草 +1
  const g1 = fakeGame();
  play('liu', g1);
  assert.equal(g1.state.flags.liuTea, true);
  assert.equal(g1.state.inventory.herb_tea, 1);
  const liuAgain = play('liu', g1);
  assert.equal(hasAct(liuAgain), false);
  assert.equal(g1.state.inventory.herb_tea, 1);

  // 老秦：破防教学 → qinTip
  const g2 = fakeGame();
  const qin = play('qin', g2);
  assert.equal(g2.state.flags.qinTip, true);
  assert.ok(textOf(qin).includes('破防') && textOf(qin).includes('BP'));
  assert.equal(hasAct(play('qin', g2)), false);

  // 沈夫子：雾魇传说（真形换弱点）→ shenLore
  const g3 = fakeGame();
  const shen = play('shen', g3);
  assert.equal(g3.state.flags.shenLore, true);
  assert.ok(textOf(shen).includes('真形'));
  assert.equal(hasAct(play('shen', g3)), false);

  // 阿芷：入队 + 旗标 + 横幅提示
  const g4 = fakeGame({ talkedElder: true, enteredWild: true }, ['luo', 'heng']);
  const zhi = play('zhi', g4);
  assert.equal(g4.state.flags.zhiJoined, true);
  assert.deepEqual(g4.state.party, ['luo', 'heng', 'zhi']);
  assert.ok(g4.calls.audio.includes('levelup'));
  assert.equal(g4.calls.toasts.length, 1);
  assert.equal(g4.calls.toasts[0].kind, 'party');
  assert.ok(g4.calls.toasts[0].text.includes('阿芷'));
  const zhiAgain = play('zhi', g4);
  assert.equal(hasAct(zhiAgain), false);
  assert.equal(g4.state.party.length, 3);
  assert.ok(textOf(zhiAgain).includes('祭坛'));

  // 阿蘅：仅指路
  const heng = getDialogue('heng', fakeGame());
  assert.ok(textOf(heng).includes('岑伯'));
  assert.equal(hasAct(heng), false);
});

test('村内交互物：全部有实义文本；货摊首次赠药草、守火祠随剧情变化', () => {
  const village = buildVillageMap();
  const wild = buildWildMap();
  for (const map of [village, wild]) {
    for (const it of map.interactables) {
      if (it.type === 'chest') continue;
      const dlg = getDialogue('obj_' + it.id, fakeGame());
      const t = textOf(dlg);
      assert.notEqual(t, '……', `交互物 ${it.id} 缺少专属对话`);
      assert.ok(t.length > 8, `交互物 ${it.id} 文本过短`);
    }
  }

  // 货摊：首访赠回春药草，之后不再赠
  const g = fakeGame();
  const first = play('obj_market_stall', g);
  assert.equal(g.state.flags.marketGift, true);
  assert.equal(g.state.inventory.herb_tea, 1);
  assert.ok(textOf(first).includes('米糕'));
  const second = play('obj_market_stall', g);
  assert.equal(hasAct(second), false);
  assert.equal(g.state.inventory.herb_tea, 1);

  // 守火祠：击败首领前后文本不同
  const before = textOf(getDialogue('obj_shrine_steps', fakeGame()));
  const after = textOf(getDialogue('obj_shrine_steps', fakeGame({ bossDefeated: true })));
  assert.notEqual(before, after);
  assert.ok(before.includes('低低跳动') && after.includes('高涨'));

  // 圣火祭坛：击败首领前后文本不同
  const altarBefore = textOf(getDialogue('obj_altar', fakeGame()));
  const altarAfter = textOf(getDialogue('obj_altar', fakeGame({ bossDefeated: true })));
  assert.notEqual(altarBefore, altarAfter);
  assert.ok(altarBefore.includes('豆大') && altarAfter.includes('圣火'));

  // 未知交互物回退到占位文本
  assert.equal(textOf(getDialogue('obj_不存在', fakeGame())), '……');
});

test('结局对话：末句后触发结局画面', () => {
  const g = fakeGame({ bossDefeated: true }, ['luo', 'heng', 'zhi']);
  const dlg = play('ending', g);
  assert.equal(g.calls.ended, 1);
  assert.equal(hasAct(dlg), false);
  const t = textOf(dlg);
  const who = dlg.lines.map((l) => l.who).join(',');
  assert.ok(t.includes('圣火') && t.includes('旅人洛伊'));
  assert.ok(who.includes('阿蘅') && who.includes('阿芷'), '尾声应由三名同伴共同收束');
  assert.ok(Array.isArray(ENDING_CREDITS) && ENDING_CREDITS.length >= 3);
  for (const row of ENDING_CREDITS) assert.ok(Array.isArray(row) && row.length === 2);
});

test('宝箱与道具表完整：奖励引用的道具 / 关键道具均有定义且可展示名称', () => {
  const wild = buildWildMap();
  const chests = wild.interactables.filter((it) => it.type === 'chest');
  assert.equal(chests.length, 2);
  for (const it of chests) {
    const ch = CHESTS[it.id];
    assert.ok(ch, `宝箱 ${it.id} 缺少奖励定义`);
    assert.ok(ch.name && ch.text && ch.gold > 0);
    for (const [k, n] of Object.entries(ch.items || {})) {
      assert.ok(ITEMS[k], `宝箱 ${it.id} 引用了未知道具 ${k}`);
      assert.equal(typeof ITEMS[k].name, 'string');
      assert.ok(n > 0);
    }
    if (ch.charm) {
      assert.ok(KEY_ITEMS.mist_charm, '带护符的宝箱要求 KEY_ITEMS.mist_charm 已定义（否则打开宝箱会崩溃）');
      assert.equal(typeof KEY_ITEMS.mist_charm.name, 'string');
    }
  }
  assert.equal(CHESTS.chest_grove.charm, true);
  // 对话中引用的关键道具（triggerEnding 之外）均有名称
  assert.equal(typeof KEY_ITEMS.lantern.name, 'string');
  // 角色表被对话引用（who 名）一致
  for (const c of Object.values(CHARACTERS)) assert.ok(c.bio && c.title && ELEMENTS[c.basic.type]);
});
