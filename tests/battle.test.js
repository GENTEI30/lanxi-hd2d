/**
 * 回合制战斗核心测试（纯逻辑）：BP 回复与上限、强化多段/增伤、弱点削盾、破防跳过与恢复、
 * 破防易伤、技能/道具、防御、逃跑、胜利升级结算、败北处理、首领真姿阶段转换、数值表自洽。
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { Battle } from '../src/game/battle.js';
import {
  CHARACTERS, ENEMIES, ENCOUNTERS, ITEMS, KEY_ITEMS, statsFor, expToNext,
  MAX_BP, MAX_BOOST, MAX_LV,
} from '../src/game/story.js';

/** 构造存档状态。chars 可局部覆盖。 */
function mkState({ party = ['luo'], lv = 4, inventory = {}, gold = 0, chars = {} } = {}) {
  const cs = {};
  for (const id of ['luo', 'heng', 'zhi']) {
    const st = statsFor(id, lv);
    cs[id] = { lv, exp: 0, hp: st.maxHp, sp: st.maxSp, ...(chars[id] || {}) };
  }
  return { party, chars: cs, inventory: { ...inventory }, gold, flags: {} };
}

/** 反复行动直到轮到指定角色（其余回合用防御带过），返回该角色行动那一次的事件与日志。 */
function untilActor(b, id, actionFor, maxTurns = 16) {
  for (let i = 0; i < maxTurns; i++) {
    if (b.phase !== 'awaiting') throw new Error(`未在等待指令（phase=${b.phase}）`);
    const c = b.current;
    const mine = c.id === id;
    const action = mine ? actionFor(c) : { cmd: 'defend' };
    const r = b.act(action);
    if (!r.ok) throw new Error(`指令失败：${r.error}`);
    if (mine) return { actor: c, events: b.events.slice(), log: b.log.slice() };
  }
  throw new Error(`未能轮到角色 ${id}`);
}

const hitsOn = (events, uid) => events.filter((e) => e.t === 'hit' && e.target === uid);

test('构建：队伍与敌人初始化，体力非正时至少保留 1 点', () => {
  const st = mkState({ party: ['luo', 'heng'], lv: 1, chars: { luo: { hp: 0 } } });
  const b = new Battle(st, ['wisp'], { seed: 1 });
  assert.equal(b.party.length, 2);
  assert.equal(b.party[0].name, '洛伊');
  assert.equal(b.party[0].hp, 1, '进战前 hp≤0 应抬到 1');
  assert.equal(b.enemies.length, 1);
  assert.equal(b.enemies[0].name, '雾灵');
  assert.equal(b.enemies[0].shield, 2);
  assert.deepEqual(b.enemies[0].weak, ['sword', 'fire', 'wind']);
  assert.equal(b.round, 1);
  assert.ok(b.isAwaiting(), '我方速度更快时开场即等待指令');
  assert.ok(['p0', 'p1'].includes(b.current.uid));
  assert.throws(() => new Battle(st, ['nope'], { seed: 1 }), /未知敌人/);
  assert.equal(b.canFlee, true);
  assert.equal(new Battle(st, ['boss'], { seed: 1 }).canFlee, false, '首领战不可逃跑');
});

test('普攻：未强化 1 段命中、弱属性削 1 盾、回合结束 BP +1', () => {
  const st = mkState({ party: ['luo'] });
  const b = new Battle(st, ['boss'], { seed: 5 }); // 首领盾 6、弱剑，作为耐打靶
  const luo = b.current;
  assert.equal(luo.id, 'luo');
  assert.equal(luo.bp, 1);
  const boss = b.enemies[0];
  const hp0 = boss.hp;

  const r = b.act({ cmd: 'attack', target: 'e0' });
  assert.ok(r.ok);
  const hits = hitsOn(b.events, 'e0');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].weak, true, '洛伊的旧铁剑为剑属性，命中首领弱点');
  assert.ok(boss.hp < hp0 && boss.hp > hp0 - 80);
  assert.equal(boss.shield, 5, '弱属性命中削 1 点护盾');
  assert.equal(luo.bp, 2, '未强化行动结束 BP +1');
});

test('强化普攻：每点强化多 1 段命中，消耗 BP 且当回合不回 BP', () => {
  const st = mkState({ party: ['luo'] });
  const b = new Battle(st, ['boss'], { seed: 6 });
  const luo = b.current, boss = b.enemies[0];
  luo.bp = 3;
  assert.ok(b.act({ cmd: 'attack', target: 'e0', boost: 2 }).ok);
  const hits = hitsOn(b.events, 'e0');
  assert.equal(hits.length, 3, '强化 2 点 = 1 + 2 段命中');
  assert.ok(hits.every((h) => h.amount >= 1));
  assert.equal(boss.shield, 3, '3 段弱属性命中削 3 盾');
  assert.equal(luo.bp, 1, '3 - 消耗 2 = 1，且当回合不回复');
});

test('BP 规则：上限 5；强化点数不超过持有 BP 与单次上限 3', () => {
  // 消耗：bp 5，强化 2 → 3，且本回合不再 +1
  let b = new Battle(mkState({ party: ['luo'] }), ['boss'], { seed: 21 });
  let luo = b.current, boss = b.enemies[0];
  luo.bp = 5;
  assert.ok(b.act({ cmd: 'attack', target: 'e0', boost: 2 }).ok);
  assert.equal(luo.bp, 3);
  assert.equal(boss.shield, 3);

  // 上限：bp 5，未强化 → 仍为 5
  b = new Battle(mkState({ party: ['luo'] }), ['boss'], { seed: 22 });
  luo = b.current;
  luo.bp = MAX_BP;
  assert.ok(b.act({ cmd: 'attack', target: 'e0' }).ok);
  assert.equal(luo.bp, MAX_BP);

  // 持有 1 点 BP 时即使请求强化 9 次也只按 1 次结算
  b = new Battle(mkState({ party: ['luo'] }), ['boss'], { seed: 23 });
  luo = b.current;
  luo.bp = 1;
  assert.ok(b.act({ cmd: 'attack', target: 'e0', boost: 9 }).ok);
  assert.equal(hitsOn(b.events, 'e0').length, 2, '只有 1 点 BP 时最多强化 1 次');
  assert.equal(luo.bp, 0);
  assert.equal(MAX_BOOST, 3);
});

test('破防：护盾归零即 broken，破防期间同类命中受伤 ×1.3', () => {
  const st = mkState({ party: ['luo'] });
  const b = new Battle(st, ['boss'], { seed: 31 });
  const luo = b.current, boss = b.enemies[0];
  boss.shield = 1;
  luo.bp = 3;
  assert.ok(b.act({ cmd: 'attack', target: 'e0', boost: 2 }).ok);
  const hits = hitsOn(b.events, 'e0');
  assert.equal(hits.length, 3);
  assert.equal(hits[0].weak, true);
  assert.equal(hits[0].broke, true, '第 1 段击碎最后 1 点护盾');
  assert.equal(hits[1].broken, true, '后续段在破防状态下结算');
  assert.equal(hits[2].broken, true);
  assert.ok(hits[1].amount > hits[0].amount, '破防 ×1.3 应让同类命中更疼');
  assert.ok(b.events.some((e) => e.t === 'break' && e.target === 'e0'));
});

test('破防：跳过下一次行动并恢复护盾，随后循环重置', () => {
  const st = mkState({ party: ['luo'] });
  const b = new Battle(st, ['boss'], { seed: 33 });
  const luo = b.current, boss = b.enemies[0];

  // 第 1 回合：强化 3 → 4 段，护盾 6 → 2，未破防
  luo.bp = 3;
  assert.ok(b.act({ cmd: 'attack', target: 'e0', boost: 3 }).ok);
  assert.equal(boss.shield, 2);
  assert.equal(boss.broken, false);
  // 首领行动完毕后回到我方回合（单人队仍是洛伊）
  assert.equal(b.phase, 'awaiting');
  assert.equal(b.current.id, 'luo');

  // 第 2 回合：强化 1 → 2 段，护盾 2 → 0 破防；首领下一次行动被跳过并恢复护盾
  luo.bp = 3;
  assert.ok(b.act({ cmd: 'attack', target: 'e0', boost: 1 }).ok);
  const evs = b.events;
  assert.ok(evs.some((e) => e.t === 'break' && e.target === 'e0'), '应触发破防事件');
  const skip = evs.find((e) => e.t === 'skip' && e.target === 'e0');
  const recover = evs.find((e) => e.t === 'recover' && e.target === 'e0');
  assert.ok(skip, '破防者应跳过下一次行动');
  assert.ok(recover && recover.shield === 6, '跳过行动后护盾恢复至满值');
  assert.equal(boss.shield, 6);
  assert.equal(boss.broken, false);
  assert.equal(b.round, 3, '跳过行动后直接进入下一回合');
  assert.ok(b.log.some((l) => l.text.includes('仍处于破防之中')));
  assert.ok(b.log.some((l) => l.text.includes('重新张开了护盾')));
  assert.equal(b.phase, 'awaiting');
  assert.equal(b.current.id, 'luo');
});

test('技能：回复技回血并消耗技力，日志记录技能名', () => {
  const st = mkState({ party: ['heng'], chars: { heng: { hp: 20 } } });
  const b = new Battle(st, ['wisp'], { seed: 41 });
  const heng = b.current;
  assert.equal(heng.id, 'heng');
  const hp0 = heng.hp, sp0 = heng.sp;
  const r = b.act({ cmd: 'skill', skill: 0, target: 'p0' }); // 回春药
  assert.ok(r.ok);
  assert.ok(b.log.some((l) => l.text.includes('回春药')));
  const heal = b.events.find((e) => e.t === 'heal');
  assert.ok(heal && heal.amount > 0);
  // 回复量按 元素值 × 倍率 × 1.5 × 浮动 计算，事件里记录了回复后的体力
  assert.equal(heal.hp, Math.min(heng.maxHp, hp0 + heal.amount));
  assert.ok(heal.amount >= 70 && heal.amount <= 100, `回春药基础回复量应在 70~100（实际 ${heal.amount}）`);
  assert.equal(heng.sp, sp0 - 7, '回春药消耗 7 点技力');
  assert.ok(heng.hp > hp0);
});

test('技能：技力不足 / 未知技能被拒绝且不消耗回合', () => {
  const b = new Battle(mkState({ party: ['heng'], chars: { heng: { hp: 20 } } }), ['wisp'], { seed: 43 });
  const heng = b.current;
  heng.sp = 3;
  const round0 = b.round;
  const r = b.act({ cmd: 'skill', skill: 0, target: 'p0' });
  assert.equal(r.ok, false);
  assert.equal(r.error, '技力不足');
  assert.equal(b.phase, 'awaiting');
  assert.equal(b.current, heng);
  assert.equal(heng.hp, 20);
  assert.equal(b.round, round0);

  heng.sp = 20;
  assert.deepEqual(b.act({ cmd: 'skill', skill: 99, target: 'e0' }), { ok: false, error: '没有这个技能' });
  assert.equal(b.current, heng);
});

test('技能：强化提升回复量（回春药 ×(1 + 0.35×强化)）', () => {
  const run = (boost) => {
    const st = mkState({ party: ['heng'], chars: { heng: { hp: 1 } } });
    const b = new Battle(st, ['wisp'], { seed: 44 });
    const heng = b.current;
    heng.bp = 3;
    const r = b.act({ cmd: 'skill', skill: 0, target: 'p0', boost });
    assert.ok(r.ok);
    // 强化消耗 boost 点 BP；未强化行动结束还会回复 1 点
    assert.equal(heng.bp, 3 - boost + (boost === 0 ? 1 : 0));
    return b.events.find((e) => e.t === 'heal').amount;
  };
  const a = run(0), c = run(2);
  assert.ok(c > a, `强化 2 的回复量（${c}）应大于未强化（${a}）`);
});

test('技能：群体回复（药雾）覆盖全部存活同伴', () => {
  const st = mkState({ party: ['luo', 'heng', 'zhi'], chars: { luo: { hp: 30 }, heng: { hp: 30 } } });
  const b = new Battle(st, ['wisp'], { seed: 51 });
  const before = Object.fromEntries(b.party.map((c) => [c.uid, c.hp]));
  const { events } = untilActor(b, 'heng', () => ({ cmd: 'skill', skill: 1 })); // 药雾
  const heals = events.filter((e) => e.t === 'heal');
  for (const uid of ['p0', 'p1']) {
    assert.ok(heals.some((h) => h.target === uid), `药雾应治疗 ${uid}`);
    const c = b.party.find((x) => x.uid === uid);
    assert.ok(c.hp > before[uid] && c.hp <= c.maxHp);
  }
});

test('道具：回春药草回复体力并扣除库存；库存不足 / 关键道具不可用', () => {
  const st = mkState({ party: ['luo'], inventory: { herb_tea: 1, mist_charm: 1 }, chars: { luo: { hp: 40 } } });
  const b = new Battle(st, ['wisp'], { seed: 61 });
  const luo = b.current;
  const r = b.act({ cmd: 'item', item: 'herb_tea', target: 'p0' });
  assert.ok(r.ok);
  assert.equal(st.inventory.herb_tea, 0, '库存扣减写回存档状态');
  const healEv = b.events.find((e) => e.t === 'heal' && e.item === true);
  assert.ok(healEv, '应产生道具回复事件');
  assert.equal(healEv.amount, Math.min(luo.maxHp - 40, ITEMS.herb_tea.amount));
  assert.equal(healEv.hp, 40 + healEv.amount);
  assert.ok(luo.hp > 40, '道具结算后体力应高于使用前');

  // 新的一场战斗（库存已为 0）：再次使用应被拒绝且不消耗回合
  const b2 = new Battle(st, ['wisp'], { seed: 62 });
  assert.deepEqual(b2.act({ cmd: 'item', item: 'herb_tea', target: 'p0' }), { ok: false, error: '道具不足' });
  assert.deepEqual(b2.act({ cmd: 'item', item: 'mist_charm', target: 'p0' }), { ok: false, error: '这个道具不能使用' });
  assert.ok(b2.isAwaiting());
});

test('防御：本回合受伤减半，持续到下次轮到自己之前', () => {
  // 同一种子下，未防御的首领攻击作为对照（防御不消耗乱数，两次首领出手的乱数一致）
  const plain = new Battle(mkState({ party: ['luo'] }), ['boss'], { seed: 71 });
  assert.ok(plain.act({ cmd: 'attack', target: 'e0' }).ok);
  const plainHit = plain.events.find((e) => e.t === 'hit' && e.target === 'p0');
  assert.ok(plainHit && plainHit.amount > 0);

  const b = new Battle(mkState({ party: ['luo'] }), ['boss'], { seed: 71 });
  const luo = b.current;
  assert.ok(b.act({ cmd: 'defend' }).ok);
  assert.ok(b.events.some((e) => e.t === 'guard' && e.target === 'p0'), '应产生防御事件');
  const hit = b.events.find((e) => e.t === 'hit' && e.target === 'p0');
  assert.ok(hit, '首领随后应攻击洛伊');
  assert.ok(hit.amount * 2 >= plainHit.amount - 1 && hit.amount * 2 <= plainHit.amount + 1,
    `防御后单次受伤应约为未防御的一半（防御 ${hit.amount} vs 未防御 ${plainHit.amount}）`);
  assert.equal(b.phase, 'awaiting');
  assert.equal(b.current, luo);
  assert.equal(luo.guarding, false, '新回合开始清除上回合防御姿态');
});

test('逃跑：普通战可逃（成功/失败），首领战不可逃', () => {
  // 成功
  let b = new Battle(mkState({ party: ['luo'] }), ['wisp'], { seed: 81 });
  b.rng = () => 0.1;
  let r = b.act({ cmd: 'flee' });
  assert.ok(r.ok);
  assert.equal(b.phase, 'escaped');
  assert.deepEqual(b.rewards, { exp: 0, gold: 0, levelUps: [] });
  assert.ok(b.state.chars.luo.hp >= 1);

  // 失败：仍可继续战斗
  b = new Battle(mkState({ party: ['luo'] }), ['wisp'], { seed: 82 });
  b.rng = () => 0.95;
  r = b.act({ cmd: 'flee' });
  assert.ok(r.ok);
  assert.notEqual(b.phase, 'escaped');
  assert.equal(b.state.gold, 0);

  // 首领战：直接拒绝
  b = new Battle(mkState({ party: ['luo'] }), ['boss'], { seed: 83 });
  r = b.act({ cmd: 'flee' });
  assert.equal(r.ok, false);
  assert.equal(r.error, '这场战斗无法逃跑');
  assert.equal(b.phase, 'awaiting');
});

test('胜利结算：金币累加、经验入账并触发升级（回复满体力/技力）', () => {
  const st = mkState({ party: ['luo'], lv: 1, gold: 10, chars: { luo: { exp: 25, hp: 20 } } });
  const b = new Battle(st, ['wisp'], { seed: 91 });
  assert.equal(b.current.id, 'luo');
  b.enemies[0].hp = 1;
  const r = b.act({ cmd: 'attack', target: 'e0' });
  assert.ok(r.ok);
  assert.equal(b.phase, 'victory');
  assert.equal(b.rewards.exp, ENEMIES.wisp.exp);
  assert.equal(b.rewards.gold, ENEMIES.wisp.gold);
  assert.equal(st.gold, 10 + ENEMIES.wisp.gold);
  // 25 + 12 = 37 ≥ expToNext(1)=30 → 升到 2 级，余 7 经验
  assert.equal(st.chars.luo.lv, 2);
  assert.equal(st.chars.luo.exp, 25 + ENEMIES.wisp.exp - expToNext(1));
  const s2 = statsFor('luo', 2);
  assert.equal(st.chars.luo.hp, s2.maxHp);
  assert.equal(st.chars.luo.sp, s2.maxSp);
  assert.equal(b.rewards.levelUps.length, 1);
  assert.equal(b.rewards.levelUps[0].lv, 2);
  assert.equal(b.rewards.levelUps[0].maxHp, s2.maxHp);
  assert.ok(b.events.some((e) => e.t === 'end' && e.result === 'victory'));
  // 结算后不再接受指令
  assert.equal(b.act({ cmd: 'attack' }).ok, false);
});

test('胜利结算（未升级）：经验只累加，体力保留战后余量（至少 1）', () => {
  const st = mkState({ party: ['luo'], lv: 1, chars: { luo: { exp: 0, hp: 33 } } });
  const b = new Battle(st, ['wisp'], { seed: 92 });
  b.enemies[0].hp = 1;
  assert.ok(b.act({ cmd: 'attack', target: 'e0' }).ok);
  assert.equal(b.phase, 'victory');
  assert.equal(st.chars.luo.lv, 1);
  assert.equal(st.chars.luo.exp, ENEMIES.wisp.exp);
  assert.equal(b.rewards.levelUps.length, 0);
  assert.equal(st.chars.luo.hp, 33);
});

test('败北结算：全队倒下 → defeat，角色以满体力回到存档（供检查点复活）', () => {
  const st = mkState({ party: ['luo'], lv: 2, chars: { luo: { hp: 10 } } });
  const b = new Battle(st, ['wisp'], { seed: 95 });
  b._enemyAct = () => { for (const p of b.party) { p.hp = 0; p.alive = false; } };
  assert.ok(b.act({ cmd: 'defend' }).ok);
  assert.equal(b.phase, 'defeat');
  assert.deepEqual(b.rewards, { exp: 0, gold: 0, levelUps: [] });
  assert.equal(st.chars.luo.hp, statsFor('luo', 2).maxHp);
  assert.equal(st.chars.luo.sp, statsFor('luo', 2).maxSp);
  assert.equal(st.gold, 0);
  assert.ok(b.events.some((e) => e.t === 'end' && e.result === 'defeat'));
});

test('首领真姿：体力 ≤58% 时切换弱点/护盾/技能组，并清空弱点试探记录', () => {
  const st = mkState({ party: ['luo', 'heng', 'zhi'], lv: 4 });
  const b = new Battle(st, ['boss'], { seed: 101 });
  const boss = b.enemies[0];
  assert.equal(boss.name, '雾魇');
  assert.equal(boss.phaseIndex, 0);
  assert.equal(boss.shield, 6);
  assert.deepEqual(boss.weak, ['sword', 'fire', 'wind']);

  // 真姿前：非弱点属性（阿蘅的药杵 = 草）不削盾
  const pre = untilActor(b, 'heng', () => ({ cmd: 'attack', target: 'e0' }));
  const preHit = hitsOn(pre.events, 'e0')[0];
  assert.equal(preHit.weak, false, '真姿前首领不惧草属性');
  assert.equal(boss.shield, 6);
  assert.equal(boss.tried.has('nature'), true);
  assert.ok(['sword', 'wind'].every((t) => !boss.tried.has(t)));

  // 洛伊用剑（弱点）打到 50% 以下 → 行动结算后进入真姿
  boss.hp = Math.floor(boss.maxHp * 0.5);
  assert.ok(boss.hp / boss.maxHp < 0.58);
  const sw = untilActor(b, 'luo', () => ({ cmd: 'attack', target: 'e0' }));
  assert.equal(hitsOn(sw.events, 'e0')[0].weak, true);
  const phaseEv = sw.events.find((e) => e.t === 'phase');
  assert.ok(phaseEv && phaseEv.name === '真姿');
  assert.equal(boss.phaseIndex, 1);
  assert.equal(boss.name, '雾魇·真姿');
  assert.deepEqual(boss.weak, ['ice', 'water', 'nature']);
  assert.equal(boss.shield, 5);
  assert.equal(boss.maxShield, 5);
  assert.equal(boss.atk, 31);
  assert.equal(boss.broken, false);
  assert.equal(boss.tried.size, 0, '形态切换后弱点试探记录清空');
  assert.deepEqual(boss.curSkills.map((s) => s.name), ['雾爪', '蚀雾', '深渊雾潮', '攫魂']);
  assert.ok(sw.log.some((l) => l.text.includes('真姿')));

  // 真姿后：阿芷的竹篙（水）成为弱点 → 削盾
  const post = untilActor(b, 'zhi', () => ({ cmd: 'attack', target: 'e0', boost: 0 }));
  const postHit = hitsOn(post.events, 'e0')[0];
  assert.equal(postHit.weak, true, '真姿后水属性成为弱点');
  assert.equal(boss.shield, 4, '真姿护盾 5 被水属性命中后应为 4');
  assert.ok(boss.tried.has('water'));
});

test('首领真姿后不会重复触发阶段；回复技在目标倒下时回落到施法者自身', () => {
  // 阶段只触发一次
  const st = mkState({ party: ['luo', 'heng', 'zhi'], lv: 8 });
  const b = new Battle(st, ['boss'], { seed: 111 });
  const boss = b.enemies[0];
  boss.hp = 100;
  const r = untilActor(b, 'luo', () => ({ cmd: 'attack', target: 'e0' }));
  assert.ok(hitsOn(r.events, 'e0').length >= 1);
  assert.equal(boss.phaseIndex, 1);
  assert.equal(boss.alive, true, '100 体力不应被单次普攻击杀');
  const hp1 = boss.hp;
  untilActor(b, 'heng', () => ({ cmd: 'defend' }));
  assert.equal(boss.phaseIndex, 1, '阶段只触发一次');
  assert.ok(boss.hp <= hp1);

  // 阿蘅倒下后，回春药目标自动回落到存活的自己
  const b2 = new Battle(mkState({ party: ['luo', 'heng'], lv: 4 }), ['wisp'], { seed: 112 });
  const heng = b2.party.find((c) => c.id === 'heng');
  const luo = b2.party.find((c) => c.id === 'luo');
  luo.alive = false; luo.hp = 0;
  heng.hp = 10;
  b2.current = heng; b2.phase = 'awaiting';
  const rr = b2.act({ cmd: 'skill', skill: 0, target: luo.uid });
  assert.ok(rr.ok);
  assert.ok(heng.hp > 10, '目标已倒下时应回落到施法者自身');
});

test('数值表自洽：成长逐级递增、遭遇表权重合计 100、首领阶段数据完整', () => {
  for (const [id, c] of Object.entries(CHARACTERS)) {
    assert.ok(c.name && c.basic && Array.isArray(c.skills) && c.skills.length >= 3, `角色 ${id} 数据不完整`);
    const ids = c.skills.map((s) => s.id);
    assert.equal(new Set(ids).size, ids.length, `角色 ${id} 技能 id 重复`);
    const s1 = statsFor(id, 1), s2 = statsFor(id, 2);
    assert.ok(s2.maxHp > s1.maxHp && s2.atk >= s1.atk && s2.maxSp > s1.maxSp);
    for (const s of c.skills) {
      if (s.kind !== 'heal' && s.kind !== 'buff' && s.kind !== 'sp') assert.ok(s.power > 0 && s.sp > 0);
    }
  }
  assert.equal(statsFor('luo', 1).maxHp, 120);
  assert.equal(statsFor('luo', 4).atk, 32);
  assert.equal(expToNext(1), 30);
  assert.equal(expToNext(2), 56);
  assert.ok(MAX_LV >= 2 && MAX_BP === 5);

  const weights = ENCOUNTERS.wild.reduce((s, e) => s + e.weight, 0);
  assert.equal(weights, 100);
  for (const e of ENCOUNTERS.wild) {
    assert.ok(e.enemies.length >= 1 && e.weight > 0);
    for (const id of e.enemies) assert.ok(ENEMIES[id], `遭遇表引用了未知敌人 ${id}`);
  }
  for (const [id, e] of Object.entries(ENEMIES)) {
    assert.ok(e.name && e.hp > 0 && e.shield > 0 && e.weak.length > 0, `敌人 ${id} 数据不完整`);
    assert.ok(e.skills.length >= 1);
    for (const ph of e.phases || []) {
      assert.ok(ph.name && ph.at > 0 && ph.weak.length && ph.shield > 0 && ph.skills.length);
    }
  }
  assert.equal(ENEMIES.boss.phases.length, 1);
  assert.equal(ENEMIES.boss.phases[0].name, '真姿');
  // 出招循环下标在真姿技能组（4 个）范围内，普通形态下取模落到 3 个基础技能
  for (const idx of ENEMIES.boss.aiPattern) assert.ok(idx >= 0 && idx < 4, 'AI 循环下标应指向有效技能');
  assert.ok(ENEMIES.boss.phases[0].skills.length === 4);
  assert.ok(ITEMS.herb_tea.amount > 0 && ITEMS.spirit_grass.kind === 'sp');
  assert.ok(KEY_ITEMS.lantern);
});
