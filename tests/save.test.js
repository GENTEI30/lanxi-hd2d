/**
 * 存档测试：localStorage 可用时读写 / 覆盖 / 清理；损坏数据拒绝读取；
 * localStorage 不可用或写入配额失败时退化为内存存档。
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { SAVE_KEY, saveState, loadState, hasSave, clearSave } from '../src/game/save.js';

/** 内存版 localStorage 替身。 */
function makeStorage({ throwOnSet = false } = {}) {
  const map = new Map();
  return {
    _map: map,
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { if (throwOnSet) { const e = new Error('QuotaExceededError'); e.name = 'QuotaExceededError'; throw e; } map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
  };
}

function sampleState() {
  return {
    version: 1, map: 'wild',
    player: { x: 56, z: 79, facing: 'up' },
    flags: { talkedElder: true, enteredWild: true, chest_chest_hill: true },
    party: ['luo', 'heng'],
    chars: { luo: { lv: 3, exp: 12, hp: 140, sp: 30 }, heng: { lv: 3, exp: 12, hp: 110, sp: 40 } },
    inventory: { herb_tea: 2, spirit_grass: 1 },
    keyItems: { lantern: true },
    gold: 236,
    playtime: 321.5,
    stats: { battles: 4, wins: 4, chests: 1, steps: 0 },
  };
}

test('无 localStorage（Node 环境）：自动退化为内存存档', () => {
  assert.equal(typeof globalThis.localStorage, 'undefined');
  clearSave();
  assert.equal(hasSave(), false);
  assert.equal(loadState(), null);

  const st = sampleState();
  const r = saveState(st);
  assert.deepEqual(r, { ok: true, memory: true });
  // hasSave 只反映持久化存储；内存存档以 loadState 为准
  assert.equal(hasSave(), false);
  const loaded = loadState();
  assert.ok(loaded);
  assert.deepEqual(loaded.party, st.party);
  assert.deepEqual(loaded.flags, st.flags);
  assert.equal(loaded.map, 'wild');
  assert.equal(loaded.gold, 236);
  assert.equal(typeof loaded.savedAt, 'number');

  // 存档是快照：之后改动原对象不影响已保存内容
  st.gold = 999;
  st.flags.bossDefeated = true;
  assert.equal(loadState().gold, 236);
  assert.equal(loadState().flags.bossDefeated, undefined);

  clearSave();
  assert.equal(loadState(), null);
});

test('localStorage 可用：写入 lanxi_save_v1，可判断存在、读取、覆盖与清除', () => {
  const ls = makeStorage();
  globalThis.localStorage = ls;
  try {
    clearSave();
    assert.equal(hasSave(), false);
    assert.equal(loadState(), null);

    const st = sampleState();
    const r = saveState(st);
    assert.deepEqual(r, { ok: true });
    assert.equal(hasSave(), true);
    assert.ok(ls._map.has(SAVE_KEY), '应写入约定键名');
    assert.equal(ls._map.has('__lanxi_probe'), false, '探测用的临时键应被清理');

    const loaded = loadState();
    assert.equal(loaded.gold, 236);
    assert.deepEqual(loaded.party, ['luo', 'heng']);
    assert.deepEqual(loaded.inventory, { herb_tea: 2, spirit_grass: 1 });
    assert.equal(loaded.keyItems.lantern, true);

    // 覆盖保存
    const st2 = sampleState();
    st2.gold = 500;
    st2.party = ['luo', 'heng', 'zhi'];
    st2.flags.bossDefeated = true;
    saveState(st2);
    const l2 = loadState();
    assert.equal(l2.gold, 500);
    assert.deepEqual(l2.party, ['luo', 'heng', 'zhi']);
    assert.equal(l2.flags.bossDefeated, true);

    clearSave();
    assert.equal(hasSave(), false);
    assert.equal(loadState(), null);
    assert.equal(ls._map.size, 0);
  } finally {
    delete globalThis.localStorage;
  }
});

test('localStorage 数据损坏或结构不符：loadState 返回 null 而不抛错', () => {
  const ls = makeStorage();
  globalThis.localStorage = ls;
  try {
    ls.setItem(SAVE_KEY, '{ not valid json');
    assert.equal(hasSave(), true);
    assert.equal(loadState(), null);

    ls.setItem(SAVE_KEY, JSON.stringify({ gold: 10 }));
    assert.equal(loadState(), null, '缺少 party 字段的存档应被拒绝');

    ls.setItem(SAVE_KEY, JSON.stringify('string-payload'));
    assert.equal(loadState(), null);

    ls.setItem(SAVE_KEY, 'null');
    assert.equal(loadState(), null);

    // 正常存档可恢复读取
    saveState(sampleState());
    assert.equal(loadState().gold, 236);
  } finally {
    clearSave();
    delete globalThis.localStorage;
  }
});

test('localStorage 写入失败（配额）：退回内存存档并保留本次进度', () => {
  const ls = makeStorage({ throwOnSet: true });
  globalThis.localStorage = ls;
  try {
    clearSave();
    const st = sampleState();
    const r = saveState(st);
    assert.deepEqual(r, { ok: true, memory: true });
    const loaded = loadState();
    assert.ok(loaded, '内存回退应可读取');
    assert.equal(loaded.gold, 236);
    assert.equal(loaded.map, 'wild');
  } finally {
    clearSave();
    delete globalThis.localStorage;
  }
});
