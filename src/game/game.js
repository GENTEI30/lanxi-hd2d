/**
 * 游戏编排：状态机（标题 / 探索 / 对话 / 战斗 / 过场 / 结局）、交互、宝箱、遇敌、
 * 首领战、转场淡入淡出、存档与读档。探索/移动/绘制分别由 World 与 Renderer 负责。
 */
import { ENEMIES, ENCOUNTERS, CHESTS, ITEMS, KEY_ITEMS, CHARACTERS, getDialogue, statsFor } from './story.js';
import { Battle } from './battle.js';
import { saveState, loadState, hasSave } from './save.js';
import { BattleView } from '../ui/battle_view.js';

function newState() {
  const chars = {};
  for (const id of ['luo', 'heng', 'zhi']) {
    const st = statsFor(id, 1);
    chars[id] = { lv: 1, exp: 0, hp: st.maxHp, sp: st.maxSp };
  }
  return {
    version: 1,
    map: 'village',
    player: { x: 36, z: 61, facing: 'up' },
    flags: {},
    party: ['luo'],
    chars,
    inventory: {},
    keyItems: {},
    gold: 0,
    playtime: 0,
    stats: { battles: 0, wins: 0, chests: 0, steps: 0 },
  };
}

function normalizeState(data) {
  const base = newState();
  const st = { ...base, ...data };
  st.flags = { ...(data.flags || {}) };
  st.chars = { ...base.chars, ...(data.chars || {}) };
  st.inventory = { ...(data.inventory || {}) };
  st.keyItems = { ...(data.keyItems || {}) };
  st.stats = { ...base.stats, ...(data.stats || {}) };
  st.party = Array.isArray(data.party) && data.party.length ? data.party.filter((id) => CHARACTERS[id]).slice(0, 3) : ['luo'];
  if (!st.party.includes('luo')) st.party.unshift('luo');
  st.player = data.player && Number.isFinite(data.player.x) ? { ...base.player, ...data.player } : base.player;
  for (const id of ['luo', 'heng', 'zhi']) {
    const c = st.chars[id]; const s = statsFor(id, Math.max(1, Math.min(12, c.lv | 0 || 1)));
    c.lv = Math.max(1, Math.min(12, c.lv | 0 || 1));
    c.exp = c.exp || 0;
    c.hp = Number.isFinite(c.hp) ? Math.max(1, Math.min(s.maxHp, c.hp)) : s.maxHp;
    c.sp = Number.isFinite(c.sp) ? Math.max(0, Math.min(s.maxSp, c.sp)) : s.maxSp;
  }
  st.playtime = Number(data.playtime) || 0;
  st.gold = Math.round(Number(data.gold) || 0);
  return st;
}

export class Game {
  constructor({ ui, audio, world, renderer, input }) {
    this.ui = ui; this.audio = audio; this.world = world; this.renderer = renderer; this.input = input;
    this.state = newState();
    this.mode = 'boot';       // boot | title | explore | dialogue | battle | cutscene | ending
    this.busy = false;        // 转场 / 演出锁定
    this.fadeV = 0;
    this._fade = null;
    this._afterDialogue = null;
    this.dlgCtx = {};
    this.endingQueued = false;
    this.encMeter = 1.4;
    this.encCooldown = 0.8;
    this._autoT = 0;
    this.flashV = 0; this.flashColor = [1, 0.96, 0.86];
    this._cutscene = null;
    this._cutT = 0;
    this.battleIsBoss = false;
    this.battleView = new BattleView(ui, audio, (phase) => this.onBattleFinish(phase), world ? world.assets : null);
    this._target = null;
  }

  // =========================================================================
  // 启动 / 标题
  // =========================================================================
  boot() {
    this.world.load('village', 'default', { snap: true });
    this.showTitle();
  }

  showTitle() {
    this.mode = 'title';
    this.busy = false;
    this.ui.hideEnding(); this.ui.closePause(); this.ui.setHudVisible(false); this.ui.prompt(null);
    this.world.load('village', 'default', { snap: true });
    this.renderer.setPreset('warm');
    this.audio.setTrack('title');
    this.ui.showTitle(hasSave(), null);
  }

  async returnToTitle() {
    if (this._returning) return;
    this._returning = true; this.busy = true;
    this.audio.play('cancel');
    await this.fadeTo(1, 0.38);
    this.ui.hideEnding(); this.ui.closePause();
    this.battleView.stop();
    this.showTitle();
    await this.fadeTo(0, 0.55);
    this._returning = false; this.busy = false;
  }

  _titleFrame(dt, time, input) {
    // 电影镜头在村中缓慢游移
    const t = time * 0.055;
    this.renderer.setFocusOverride([50 + Math.sin(t) * 9.5, 4.3, 38 + Math.cos(t * 0.83) * 7.5]);
    if (this.busy) return;
    const act = this.ui.titleUpdate(input);
    if (act === 'new') this.startNewGame();
    else if (act === 'continue') this.continueGame();
    else if (act === 'help') this.audio.play('confirm');
    else if (act === 'back') this.audio.play('cancel');
  }

  async startNewGame() {
    if (this.busy) return; this.busy = true;
    this.audio.unlock(); this.audio.play('confirm');
    await this.fadeTo(1, 0.45);
    this.ui.hideTitle();
    this.state = newState();
    const world = this.world;
    world.load('village', 'default', { snap: true });
    world.resetFollowers(this.state.party);
    this._resumeExplore(true);
    await this.fadeTo(0, 0.75);
    this.busy = false;
    this.playDialogue(getDialogue('intro', this), { kind: 'intro' });
  }

  async continueGame() {
    if (this.busy) return;
    const data = loadState();
    if (!data) { this.audio.play('error'); this.ui.toast('没有可读取的存档', 'warn'); return; }
    this.busy = true;
    this.audio.unlock(); this.audio.play('confirm');
    await this.fadeTo(1, 0.4);
    this.ui.hideTitle();
    this.state = normalizeState(data);
    const world = this.world;
    const mapId = world.maps[this.state.map] ? this.state.map : 'village';
    world.load(mapId, 'default', { snap: true });
    const pl = this.state.player;
    const ok = world.placePlayer(pl.x, pl.z, pl.facing, true);
    if (!ok) {
      const sp = world.map.spawns.default;
      world.placePlayer(sp.x, sp.z, sp.facing, true);
      this.ui.toast('存档位置已不可站立，改在村中醒来', 'warn');
    }
    world.resetFollowers(this.state.party);
    this._resumeExplore(true);
    await this.fadeTo(0, 0.6);
    this.busy = false;
    this.ui.toast('已读取存档 · 继续旅程', 'scroll');
  }

  // =========================================================================
  // 淡入淡出 / 闪白
  // =========================================================================
  fadeTo(target, dur = 0.4) {
    return new Promise((resolve) => {
      // 若已有进行中的淡入淡出，先让它结束（避免 await 悬挂）
      this._fade = { from: this.fadeV, to: target, t: 0, dur, resolve };
    });
  }
  _updateFade(dt) {
    const f = this._fade;
    if (f) {
      f.t += dt;
      const k = Math.min(1, f.t / Math.max(0.001, f.dur));
      const e = k * k * (3 - 2 * k);
      this.fadeV = f.from + (f.to - f.from) * e;
      if (k >= 1) { this.fadeV = f.to; this._fade = null; }
    }
    this.renderer.setFade(this.fadeV);
    this.ui.setFade(this.fadeV);
    if (f && !this._fade && f.resolve) { const r = f.resolve; r(); }
  }

  // =========================================================================
  // 状态修改（供对话框 act 与商店/宝箱调用）
  // =========================================================================
  setFlag(k, v = true) { this.state.flags[k] = v; this._hudDirty = true; }
  /** 剧情脚本 / 提示用的浮动消息（转交 UI）。 */
  toast(text, kind = 'info') { this.ui.toast(text, kind); }
  addItem(key, n = 1, silent = false) {
    const inv = this.state.inventory;
    const before = inv[key] || 0;
    inv[key] = Math.min(9, before + n);
    if (!silent) this.ui.toast(`获得 ${ITEMS[key] ? ITEMS[key].name : key} ×${inv[key] - before}`, 'loot');
    this._hudDirty = true;
  }
  addKeyItem(key, silent = false) {
    this.state.keyItems[key] = true;
    if (!silent) this.ui.toast(`获得重要之物「${KEY_ITEMS[key] ? KEY_ITEMS[key].name : key}」`, 'key');
    this._hudDirty = true;
  }
  addGold(n) { this.state.gold = Math.max(0, (this.state.gold || 0) + n); this._hudDirty = true; }
  addMember(id) {
    if (!this.state.party.includes(id) && CHARACTERS[id]) {
      this.state.party.push(id);
      this.ui.toast(`【${CHARACTERS[id].name} 加入了队伍】`, 'party');
      this._hudDirty = true;
      // 立即出现在玩家身后
      this.world.resetFollowers(this.state.party);
      for (const f of this.world.followers) { if (f.id === id) { f.x = this.world.player.x; f.z = this.world.player.z; f.y = this.world.player.y; f.snap = true; } }
    }
  }
  triggerEnding() { this.endingQueued = true; }

  presentNpcs() {
    const f = this.state.flags, set = new Set();
    for (const n of this.world.map.npcs || []) {
      if (n.id === 'heng' && f.hengJoined) continue;
      if (n.id === 'zhi' && f.zhiJoined) continue;
      set.add(n.id);
    }
    return set;
  }
  markers() {
    const f = this.state.flags, m = new Map();
    if (!f.talkedElder) m.set('elder', 'exclaim');
    if (!f.zhiJoined && (this.world.map.npcs || []).some((n) => n.id === 'zhi')) m.set('zhi', 'exclaim');
    if (!f.liuTea) m.set('liu', 'heart');
    if (!f.qinTip) m.set('qin', 'heart');
    if (!f.shenLore) m.set('shen', 'heart');
    return m;
  }
  _info() { const m = this.world.map; return { mapName: m.name, chapter: m.chapterLabel }; }

  // =========================================================================
  // 存档
  // =========================================================================
  saveGame(silent = false) {
    const st = this.state, world = this.world;
    if (this.mode === 'title' || this.mode === 'boot' || !world.cur) return false;
    if (this.mode === 'explore' && !this.busy && !this.ui.pauseOpen) {
      st.player = { x: world.player.x, z: world.player.z, facing: world.player.facing };
      st.map = world.id;
    }
    const res = saveState(st);
    if (!silent) {
      this.audio.play('save');
      this.ui.toast(res.memory ? '进度已写入内存（浏览器禁用了本地存储）' : '进度已保存', 'scroll');
    }
    return true;
  }

  // =========================================================================
  // 探索
  // =========================================================================
  _resumeExplore(showBanner = false) {
    const world = this.world, map = world.map;
    this.mode = 'explore';
    this.ui.setHudVisible(true);
    this.renderer.setFocusOverride(null);
    this.renderer.setCameraTarget(world.player.x, world.player.y, world.player.z, true);
    this.audio.setTrack(map.music || (world.id === 'wild' ? 'wild' : 'village'));
    if (showBanner) this.ui.banner(map.chapterLabel, map.name, map.subtitle);
    this._hudDirty = true; this._lastHudKey = '';
    this.encMeter = 1.3; this.encCooldown = 0.9; this._autoT = 0;
    document.body.dataset.map = world.id;
  }

  _handlePause(act) {
    if (!act) return;
    if (act === 'resume' || act === 'back') { this.ui.closePause(); this.audio.play('cancel'); }
    else if (act === 'save') { this.saveGame(false); this._hudDirty = true; }
    else if (act === 'help') { this.audio.play('confirm'); }
    else if (act === 'title') { this.saveGame(true); this.ui.closePause(); this.returnToTitle(); }
  }

  _exploreFrame(dt, time, input) {
    const st = this.state, world = this.world, p = world.player;
    if (this.ui.pauseOpen) {
      const act = this.ui.pauseUpdate(input);
      this.world.update(0, input, true, st.party);
      this.renderer.setCameraTarget(p.x, p.y, p.z);
      this._handlePause(act);
      this._hudTick(time);
      return;
    }
    if (this.busy) {
      world.update(0, input, true, st.party);
      this.renderer.setCameraTarget(p.x, p.y, p.z);
      return;
    }
    st.playtime = (st.playtime || 0) + dt;
    if (input.pressed('menu')) { this.audio.play('confirm'); this.ui.openPause(st, this._info()); return; }

    const res = world.update(dt, input, false, st.party);
    if (res.step) this.audio.play('step');
    if (res.moved) st.stats.steps = (st.stats.steps || 0) + 1;

    const present = this.presentNpcs();
    const target = world.findTarget(st.flags, present);
    this._target = target;
    this.ui.prompt(target ? `${target.label}` : null);
    this._hudTick(time);

    // 触发器
    for (const t of world.triggersAt()) {
      if (t.type === 'exit') { this.changeMap(t.targetMap, t.targetSpawn); return; }
      if (t.type === 'boss' && !st.flags.bossDefeated && !st.flags.bossEngaged) { this.beginBoss(); return; }
    }
    if (input.pressed('confirm') && target) { this.interact(target); return; }

    // 高草遇敌
    this.encCooldown = Math.max(0, this.encCooldown - dt);
    if (res.moved && world.id === 'wild' && !st.flags.bossEngaged) this._encounterStep(dt, res.moved);

    // 自动存档
    this._autoT += dt;
    if (this._autoT > 25) { this._autoT = 0; this.saveGame(true); }

    this.renderer.setCameraTarget(p.x, p.y, p.z);
  }

  _hudTick(time) {
    const st = this.state, world = this.world;
    const present = this.presentNpcs();
    this.ui.tick(world, st, present, this._target, time, this._info());
  }

  _encounterStep(dt, moved) {
    const world = this.world, p = world.player;
    if (!world.isEncounterCell(p.x, p.z)) { this.encMeter = Math.min(this.encMeter + dt * 0.5, 1.3); return; }
    if (this.encCooldown > 0) return;
    this.encMeter -= dt;
    if (this.encMeter <= 0) {
      this.encMeter = 0.75 + Math.random() * 0.85;
      const enemies = this._rollEncounter();
      if (enemies) { this._target = null; this.ui.prompt(null); this.startBattle(enemies); }
    }
  }

  _rollEncounter() {
    const table = ENCOUNTERS[this.world.id];
    if (!table || !table.length) return null;
    const total = table.reduce((a, b) => a + b.weight, 0);
    let r = Math.random() * total;
    for (const e of table) { r -= e.weight; if (r <= 0) return e.enemies.slice(); }
    return table[0].enemies.slice();
  }

  async changeMap(targetMap, targetSpawn) {
    if (this.busy) return; this.busy = true;
    const st = this.state, world = this.world;
    this.ui.prompt(null); this._target = null;
    this.audio.play('transition');
    await this.fadeTo(1, 0.34);
    world.load(targetMap, targetSpawn || 'default', { snap: true });
    st.map = targetMap;
    st.player = { x: world.player.x, z: world.player.z, facing: world.player.facing };
    if (targetMap === 'wild' && !st.flags.enteredWild) { st.flags.enteredWild = true; this.ui.toast('进入 雾隐山径', 'scroll'); }
    world.resetFollowers(st.party);
    this._resumeExplore(true);
    await this.fadeTo(0, 0.5);
    this.busy = false;
    this.saveGame(true);
  }

  // =========================================================================
  // 交互 / 对话 / 宝箱
  // =========================================================================
  interact(target) {
    const st = this.state;
    if (target.kind === 'npc') {
      const dlg = getDialogue(target.ref.dialogue, this);
      this.playDialogue(dlg, { kind: 'npc', id: target.ref.id });
    } else {
      const it = target.ref;
      if (it.type === 'chest') { this.openChest(it); return; }
      const dlg = getDialogue('obj_' + it.id, this);
      this.playDialogue(dlg, { kind: 'obj', id: it.id });
    }
    void st;
  }

  /** 播放一段对话（story 结构：{lines, onEnd?}）。 */
  playDialogue(dlg, ctx = {}, after = null) {
    if (!dlg || !dlg.lines || !dlg.lines.length) { if (after) after(); return; }
    this.mode = 'dialogue';
    this.dlgCtx = ctx;
    this._afterDialogue = after;
    this.ui.setHudVisible(true);
    this.ui.prompt(null);
    this.audio.play('confirm');
    this.ui.startDialogue(dlg);
  }

  /** 直接播放一组台词（无 onEnd 字段），结束后执行 after。 */
  playLines(lines, after = null, ctx = {}) {
    this.playDialogue({ lines }, ctx, after);
  }

  afterDialogue() {
    const fn = this._afterDialogue; this._afterDialogue = null;
    if (fn) { fn(); return; }
    if (this.endingQueued) { this.endingQueued = false; this.openEndingScreen(); return; }
    this.mode = 'explore';
    this.ui.setHudVisible(true);
    this._lastHudKey = '';
    this.saveGame(true);
  }

  openChest(it) {
    const st = this.state, ch = CHESTS[it.id];
    if (!ch || st.flags[`chest_${it.id}`]) return;
    st.flags[`chest_${it.id}`] = true;
    st.stats.chests = (st.stats.chests || 0) + 1;
    st.gold = (st.gold || 0) + (ch.gold || 0);
    const gains = [`叶币 ×${ch.gold || 0}`];
    for (const [k, n] of Object.entries(ch.items || {})) { this.addItem(k, n, true); gains.push(`${ITEMS[k].name} ×${n}`); }
    if (ch.charm) { this.addKeyItem('mist_charm', true); gains.push(`${KEY_ITEMS.mist_charm.name} ×1`); }
    this.audio.play('chest');
    this._hudDirty = true; this._lastHudKey = '';
    this.playDialogue({
      lines: [
        { who: '', text: `${ch.name}打开了。${ch.text}` },
        { who: '', text: `【获得】${gains.join('、')}` },
      ],
    }, { kind: 'chest', id: it.id });
    this.ui.toast(`获得 ${gains.join('、')}`, 'loot');
  }

  // =========================================================================
  // 首领战
  // =========================================================================
  beginBoss() {
    if (this.busy || this.mode !== 'explore') return;
    const st = this.state;
    st.flags.bossEngaged = true;
    this.busy = false;
    this.mode = 'cutscene'; this._cutscene = 'boss-intro'; this._cutT = 0.75;
    this.ui.prompt(null); this._target = null;
    this.audio.play('encounter');
    this.renderer.addShake(0.35);
    this.flashV = 0.55; this.flashColor = [0.82, 0.88, 0.97]; this.renderer.setFlash(this.flashV, this.flashColor);
    // 镜头缓缓推向祭坛
    this.renderer.setFocusOverride([52, 2.4, 18.5]);
    document.body.classList.add('boss-mood');
  }

  _cutsceneFrame(dt, input) {
    if (this._cutscene === 'boss-intro') {
      this._cutT -= dt;
      if (this._cutT <= 0) {
        this._cutscene = 'boss-dialogue';
        this.playLines(ENEMIES.boss.intro, () => this.startBattle(['boss'], { boss: true }), { kind: 'boss' });
      }
    }
  }

  // =========================================================================
  // 战斗
  // =========================================================================
  async startBattle(enemyIds, opts = {}) {
    if (this.battleStarting) return;
    this.battleStarting = true; this.busy = true; this.mode = 'cutscene';
    const st = this.state;
    this.battleIsBoss = !!opts.boss;
    st.stats.battles = (st.stats.battles || 0) + 1;
    this.audio.play('encounter');
    this.audio.play('transition');
    this.ui.prompt(null); this._target = null;
    this.ui.clearToasts();
    if (!opts.boss) { this.flashV = 0.5; this.flashColor = [0.9, 0.93, 1.0]; this.renderer.setFlash(this.flashV, this.flashColor); }
    await this.fadeTo(1, 0.32);
    document.body.classList.remove('in-battle');
    this.ui.setHudVisible(false);
    let battle;
    try {
      battle = new Battle(st, enemyIds, { boss: this.battleIsBoss, canFlee: !this.battleIsBoss });
    } catch (err) {
      console.error('[game] 创建战斗失败', err);
      this.battleStarting = false; this.busy = false;
      await this.fadeTo(0, 0.3);
      this._resumeExplore(false);
      return;
    }
    this.battle = battle;
    document.body.classList.add('in-battle');
    this.battleView.start(battle);
    this.mode = 'battle';
    this.battleStarting = false;
    this.busy = false;
    await this.fadeTo(0, 0.42);
  }

  /** BattleView 结算面板确认后回调。 */
  async onBattleFinish(phase) {
    if (this._finishingBattle) return;
    this._finishingBattle = true;
    const st = this.state, world = this.world;
    const wasBoss = this.battleIsBoss;
    this.mode = 'cutscene'; this.busy = true;
    const last = this.battleView.lastResult || { rewards: { exp: 0, gold: 0, levelUps: [] } };
    await this.fadeTo(1, 0.32);
    this.battleView.stop();
    document.body.classList.remove('boss-mood');
    this.encCooldown = 3.0; this.encMeter = 1.3; this._autoT = 0;

    if (phase === 'victory') {
      st.stats.wins = (st.stats.wins || 0) + 1;
      if (wasBoss) {
        st.flags.bossDefeated = true; st.flags.bossEngaged = false;
        world.resetFollowers(st.party);
        this._resumeExplore(false);
        this.audio.play('open');
        await this.fadeTo(0, 0.55);
        this.busy = false; this._finishingBattle = false;
        this.saveGame(true);
        this.playDialogue(getDialogue('ending', this), { kind: 'ending' });
        return;
      }
      const r = last.rewards;
      this._resumeExplore(false);
      this._lastHudKey = '';
      await this.fadeTo(0, 0.42);
      this.busy = false; this._finishingBattle = false;
      this.ui.toast(`胜利 · 经验 +${r.exp} · 叶币 +${r.gold}`, 'loot');
      if (r.levelUps && r.levelUps.length) this.ui.toast(`等级提升：${r.levelUps.map((l) => `${l.name} Lv.${l.lv}`).join('、')}`, 'party');
      this.saveGame(true);
      return;
    }
    if (phase === 'escaped') {
      this._resumeExplore(false);
      await this.fadeTo(0, 0.42);
      this.busy = false; this._finishingBattle = false;
      this.saveGame(true);
      return;
    }
    // 败北：回到守火祠前
    st.flags.bossEngaged = false;
    st.map = 'village';
    world.load('village', 'checkpoint', { snap: true });
    st.player = { x: world.player.x, z: world.player.z, facing: world.player.facing };
    world.resetFollowers(st.party);
    this.audio.play('transition');
    this._resumeExplore(true);
    await this.fadeTo(0, 0.6);
    this.busy = false; this._finishingBattle = false;
    this.ui.toast('在守火祠前醒来 · 全员体力已恢复', 'scroll');
    this.saveGame(true);
  }

  // =========================================================================
  // 结局
  // =========================================================================
  openEndingScreen() {
    const st = this.state;
    st.flags.endingSeen = true;
    this.mode = 'cutscene'; this.busy = true;
    this.ui.setHudVisible(false); this.ui.prompt(null);
    this.audio.setTrack('ending');
    (async () => {
      await this.fadeTo(1, 0.5);
      this.saveGame(true);
      this.ui.showEnding(st);
      this.mode = 'ending'; this.busy = false;
      await this.fadeTo(0, 0.75);
    })();
  }

  // =========================================================================
  // 每帧更新
  // =========================================================================
  update(dt, time, input) {
    this._updateFade(dt);
    if (this.flashV > 0) { this.flashV = Math.max(0, this.flashV - dt * 1.9); this.renderer.setFlash(this.flashV, this.flashColor); }
    switch (this.mode) {
      case 'title': this._titleFrame(dt, time, input); break;
      case 'explore': this._exploreFrame(dt, time, input); break;
      case 'dialogue': {
        this.world.update(0, input, true, this.state.party);
        const r = this.ui.updateDialogue(dt, input, this.audio);
        if (r === 'done') this.afterDialogue();
        break;
      }
      case 'battle': {
        this.battleView.update(input);
        break;
      }
      case 'cutscene': this._cutsceneFrame(dt, input); break;
      case 'ending': {
        const r = this.ui.endingUpdate(input);
        if (r === 'title') this.returnToTitle();
        break;
      }
      default: break;
    }
  }

  // =========================================================================
  // 每帧渲染（由 main 调用；批次已重置）
  // =========================================================================
  render(time, dt, batches) {
    const world = this.world, renderer = this.renderer;
    if (!world.cur) return;
    const focus = renderer.overrideFocus || renderer.camFocus;
    const eff = world.effects;
    eff.update(dt, time, focus, batches.cutout, batches.decal, batches.add);
    if (this.mode !== 'title' && this.mode !== 'boot') {
      world.drawActors(batches.cutout, batches.decal, time, this.presentNpcs(), this.markers());
    } else {
      // 标题画面也给主角一个远远的身影
      world.drawActors(batches.cutout, batches.decal, time, new Set(), null);
    }
    renderer.render(time, dt, batches, eff.lightLevels);
  }

  // =========================================================================
  // 调试 / 自动化测试接口（window.__game 暴露）
  // =========================================================================
  debugTeleport(x, z, facing) {
    const ok = this.world.placePlayer(x, z, facing || this.world.player.facing, true);
    if (this.mode === 'explore' && !this.busy) {
      this.state.player = { x: this.world.player.x, z: this.world.player.z, facing: this.world.player.facing };
      this.saveGame(true);
    }
    return ok;
  }
  debugGrant() {
    const st = this.state;
    st.gold += 300; st.inventory.herb_tea = 3; st.inventory.spirit_grass = 2;
    for (const id of ['luo', 'heng', 'zhi']) {
      if (!st.party.includes(id)) st.party.push(id);
      // 调试/自动化：三人 Lv.4（足以用纯攻击走完首领战；正常游玩建议用技能与回复）
      const s = statsFor(id, 4);
      st.chars[id] = { lv: 4, exp: 0, hp: s.maxHp, sp: s.maxSp };
    }
    this.world.resetFollowers(st.party);
    this._lastHudKey = '';
    return true;
  }
  debugStartBattle(ids, boss = false) {
    if (this.mode !== 'explore') return false;
    this.startBattle(ids, { boss });
    return true;
  }
  debugState() {
    const p = this.world.player, w = this.world;
    return {
      mode: this.mode, busy: this.busy, map: w.id, x: +p.x.toFixed(2), z: +p.z.toFixed(2), y: +p.y.toFixed(2), facing: p.facing,
      party: this.state.party.slice(), flags: { ...this.state.flags }, gold: this.state.gold, inventory: { ...this.state.inventory },
      objective: this.targetInfo(), target: this._target ? { kind: this._target.kind, id: this._target.ref.id, label: this._target.label } : null,
      battle: this.battle ? { phase: this.battle.phase, round: this.battle.round, awaiting: this.battle.awaiting, enemies: this.battle.enemies.map((e) => ({ name: e.name, hp: e.hp, shield: e.shield, broken: e.broken })), party: this.battle.party.map((c) => ({ name: c.name, hp: c.hp, sp: c.sp, bp: c.bp })) } : null,
      fade: +this.fadeV.toFixed(2), graybox: this.renderer.graybox,
    };
  }
  targetInfo() {
    const f = this.state.flags;
    if (f.bossDefeated) return '尾声';
    if (!f.talkedElder) return '与岑伯交谈';
    if (!f.enteredWild) return '穿过村南石坊，进入雾隐山径';
    if (!f.zhiJoined) return '沿山径向北，渡河前往圣火祭坛（渡口可寻阿芷）';
    return '过石桥登临祭坛，驱散雾魇';
  }
}
