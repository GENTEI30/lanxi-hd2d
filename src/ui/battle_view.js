/**
 * 战斗界面（DOM）：敌方站位与状态、队伍卡、行动顺序、指令/技能/道具/目标选择、
 * 事件动画（飘字、破防横幅、形态变化、回合横幅）与结算面板。
 * 键盘：W/S 或 ↑↓ 选择；A/D 或 ←→ 调整强化 / 切换目标；E/空格/回车 确认；X/Esc 返回；1-5 快捷指令。
 */
import { ELEMENTS, ITEMS, MAX_BOOST } from '../game/story.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (sel, root) => root.querySelector(sel);

const STATUS_LABEL = {
  atkUp: ['攻↑', 'good'], atkDown: ['攻↓', 'bad'], defUp: ['防↑', 'good'], defDown: ['防↓', 'bad'],
  spdUp: ['速↑', 'good'], spdDown: ['速↓', 'bad'],
};
const TYPE_SFX = { sword: 'slash', fire: 'fire', water: 'water', wind: 'wind', ice: 'ice', nature: 'nature', none: 'slash' };

export class BattleView {
  constructor(ui, audio, onFinish, assets = null) {
    this.ui = ui; this.audio = audio; this.onFinish = onFinish; this.assets = assets;
    this.root = document.createElement('section');
    this.root.id = 'battle';
    this.root.className = 'hidden';
    this.root.innerHTML = /* html */ `
      <div class="bt-dim"></div>
      <div class="bt-top">
        <div class="bt-round">第 <b>1</b> 回合</div>
        <div class="bt-order"></div>
      </div>
      <div class="bt-stage"><div class="bt-enemies"></div></div>
      <div class="bt-logwrap"><div class="bt-log"></div></div>
      <div class="bt-bottom">
        <div class="bt-party"></div>
        <div class="bt-cmd"></div>
      </div>
      <div class="bt-banner hidden"><b></b><i></i></div>
      <div class="bt-result hidden"></div>
      <div class="bt-err"></div>
    `;
    ui.root.appendChild(this.root);
    this.elEnemies = $('.bt-enemies', this.root);
    this.elParty = $('.bt-party', this.root);
    this.elCmd = $('.bt-cmd', this.root);
    this.elOrder = $('.bt-order', this.root);
    this.elLog = $('.bt-log', this.root);
    this.elBanner = $('.bt-banner', this.root);
    this.elResult = $('.bt-result', this.root);
    this.elRound = $('.bt-round b', this.root);
    this.elErr = $('.bt-err', this.root);
    this.battle = null;
    this.plan = null;
    this.busy = false;
    this.resultShown = false;
    this._click = -1;
    this._bannerTimer = null;
    this.speed = 1;
    // 事件委托：点击选项 / 目标 / 敌人
    this.root.addEventListener('click', (e) => {
      const opt = e.target.closest('[data-opt]');
      if (opt) { this._click = Number(opt.dataset.opt); return; }
      const en = e.target.closest('.bt-enemy');
      if (en && this.plan && this.plan.step === 'target' && !this.busy) {
        const idx = this.plan.cands.findIndex((c) => c.uid === en.dataset.uid);
        if (idx >= 0) { this.plan.targetIdx = idx; this._confirm(); }
      }
    });
  }

  get active() { return !!this.battle; }

  start(battle) {
    this.battle = battle;
    this.busy = false;
    this.resultShown = false;
    this.lastResult = null;   // 清掉上一场结算，避免自动化 / 回调误读
    this.speed = 1;
    this.elLog.innerHTML = '';
    this.elResult.classList.add('hidden');
    this.elBanner.classList.add('hidden');
    document.body.classList.add('in-battle');
    this.root.classList.remove('hidden');
    this.audio.setTrack(battle.isBoss ? 'boss' : 'battle');
    this._pushLog(battle.isBoss ? '浓雾翻涌——首领「雾魇」拦住了去路！' : '雾中有什么东西在动！', 'info');
    this._renderAll();
    if (battle.isAwaiting()) this._beginTurn();
  }

  stop() {
    this.battle = null; this.plan = null; this.busy = false;
    document.body.classList.remove('in-battle');
    this.root.classList.add('hidden');
  }

  // =========================================================================
  // 渲染
  // =========================================================================
  _renderAll() {
    const b = this.battle; if (!b) return;
    this.elRound.textContent = b.round;
    this._renderOrder();
    this._renderEnemies();
    this._renderParty();
    this._renderCmd();
  }

  _renderOrder() {
    const b = this.battle; if (!b) return;
    // 从当前指针开始展示尚未行动的序列
    const seq = [];
    for (let i = 0; i < b.order.length; i++) {
      const c = b.order[(b.orderIdx + i) % b.order.length];
      if (!c.alive) continue;
      seq.push(c);
    }
    if (b.phase === 'awaiting' && b.current && seq[0] !== b.current) seq.unshift(b.current);
    this.elOrder.innerHTML = seq.slice(0, 9).map((c, i) => {
      const cur = i === 0 && (b.phase === 'awaiting' || b.current);
      return `<span class="ord ${c.side} ${cur ? 'cur' : ''} ${c.broken ? 'brk' : ''}" data-uid="${c.uid}">${c.name}${c.broken ? '·破' : ''}</span>`;
    }).join('<i class="ord-sep">›</i>');
  }

  _weakChips(e) {
    const out = [];
    for (const t of e.weak) {
      if (e.tried && e.tried.has(t)) {
        const el = ELEMENTS[t];
        out.push(`<span class="wk on" style="--wc:${el.color}">${el.glyph}</span>`);
      } else out.push('<span class="wk unknown">？</span>');
    }
    return out.join('');
  }

  /** 敌方精灵地址：优先取资产加载器记录的实际地址（单文件版为内联 data URL），回退到工程相对路径。 */
  _spriteURL(sheet) {
    const u = this.assets && typeof this.assets.url === 'function' ? this.assets.url(sheet) : '';
    return u || `./assets/generated/${sheet}.png`;
  }

  _renderEnemies() {
    const b = this.battle;
    this.elEnemies.className = `bt-enemies n${b.enemies.length}`;
    this.elEnemies.innerHTML = b.enemies.map((e) => {
      const hpP = Math.max(0, e.hp / e.maxHp) * 100;
      return `<div class="bt-enemy ${e.alive ? '' : 'down'} ${e.broken ? 'broken' : ''} ${e.boss ? 'boss' : ''}" data-uid="${e.uid}">
        <div class="en-top">
          <span class="en-shield ${e.broken ? 'off' : ''}"><i>盾</i><b>${e.broken ? '破' : e.shield}</b></span>
          <span class="en-weak">${this._weakChips(e)}</span>
        </div>
        <div class="en-sprite" style="background-image:url('${this._spriteURL(e.sheet)}')"></div>
        <div class="en-name">${e.name}${e.broken ? '<em>行动不能</em>' : ''}</div>
        <div class="bar en-hp"><span style="width:${hpP.toFixed(1)}%"></span><em>${e.hp} / ${e.maxHp}</em></div>
      </div>`;
    }).join('');
    this._paintTargets();
  }

  _statusChips(c) {
    return c.statuses.map((s) => {
      const [txt, kind] = STATUS_LABEL[s.kind] || [s.kind, 'good'];
      return `<span class="st ${kind}">${txt}<i>${s.turns}</i></span>`;
    }).join('');
  }

  _renderParty() {
    const b = this.battle;
    const actor = b.current;
    this.elParty.innerHTML = b.party.map((c) => {
      const hpP = Math.max(0, c.hp / c.maxHp) * 100, spP = Math.max(0, c.sp / c.maxSp) * 100;
      const pips = Array.from({ length: 5 }, (_, i) => {
        let cls = '';
        if (i < c.bp) cls = 'on';
        if (actor === c && b.isAwaiting() && i < c.bp && i >= c.bp - (this.plan ? this.plan.boost : 0)) cls = 'use';
        return `<i class="${cls}"></i>`;
      }).join('');
      const cur = actor === c && b.isAwaiting();
      return `<div class="bt-ally ${c.alive ? '' : 'down'} ${cur ? 'cur' : ''} ${c.guarding ? 'guard' : ''}" data-uid="${c.uid}">
        <div class="al-head"><b>${c.name}</b><i class="al-lv">Lv.${c.lv}</i><span class="al-st">${this._statusChips(c)}</span></div>
        <div class="bar al-hp"><span style="width:${hpP.toFixed(1)}%"></span><em>${c.hp}/${c.maxHp}</em></div>
        <div class="bar al-sp"><span style="width:${spP.toFixed(1)}%"></span><em>${c.sp}/${c.maxSp}</em></div>
        <div class="al-foot"><span class="al-bp" title="BP">${pips}</span>${c.broken ? '' : c.guarding ? '<span class="al-tag">防御中</span>' : ''}</div>
      </div>`;
    }).join('');
  }

  _paintTargets() {
    const p = this.plan;
    this.elEnemies.querySelectorAll('.bt-enemy').forEach((el) => el.classList.toggle('target', !!(p && p.step === 'target' && p.cands[p.targetIdx] && p.cands[p.targetIdx].uid === el.dataset.uid)));
    this.elParty.querySelectorAll('.bt-ally').forEach((el) => el.classList.toggle('target', !!(p && p.step === 'target' && p.cands[p.targetIdx] && p.cands[p.targetIdx].uid === el.dataset.uid)));
  }

  _maxBoost() {
    const b = this.battle, a = b && b.current;
    return Math.max(0, Math.min(MAX_BOOST, a ? a.bp : 0));
  }

  _inventoryList() {
    const inv = (this.battle && this.battle.state.inventory) || {};
    return Object.keys(ITEMS).filter((k) => ITEMS[k].kind !== 'key' && inv[k] > 0);
  }

  _renderCmd() {
    const b = this.battle; if (!b) return;
    if (!b.isAwaiting()) { this.elCmd.innerHTML = ''; return; }
    const a = b.current, p = this.plan;
    if (!p) { this.elCmd.innerHTML = ''; return; }
    const boostPips = Array.from({ length: this._maxBoost() }, (_, i) => `<i class="${i < p.boost ? 'on' : ''}"></i>`).join('');
    let body = '';
    let hint = '';
    const opts = (list, sel) => list.map((o, i) => `<button class="bt-opt ${i === sel ? 'sel' : ''} ${o.disabled ? 'dis' : ''}" data-opt="${i}">${o.html}</button>`).join('');

    if (p.step === 'root') {
      const cmds = [
        { id: 'attack', html: `<b>攻击</b><i>${a.basic.name} · ${ELEMENTS[a.basic.type].glyph}</i>` },
        { id: 'skill', html: `<b>技能</b><i>消耗技力</i>` },
        { id: 'item', html: `<b>道具</b><i>草药与药散</i>` },
        { id: 'defend', html: `<b>防御</b><i>本回合减伤一半</i>` },
        { id: 'flee', html: `<b>逃跑</b><i>${b.canFlee ? '尝试脱离战斗' : '无路可退'}</i>` },
      ];
      body = opts(cmds, p.cmdIdx);
      hint = `<kbd>←</kbd><kbd>→</kbd> 强化 <b class="bt-boost-pips">${boostPips || '<em>无 BP</em>'}</b>　<kbd>W</kbd><kbd>S</kbd> 选择　<kbd>E</kbd> 确认`;
    } else if (p.step === 'skill') {
      const list = a.skills.map((s, i) => {
        const el = ELEMENTS[s.type || 'none'];
        const icon = s.kind === 'heal' ? '回' : s.kind === 'sp' ? '神' : s.kind === 'buff' ? '印' : el.glyph;
        const col = s.kind === 'heal' || s.kind === 'sp' || s.kind === 'buff' ? '#9fe0b0' : el.color;
        const tgt = s.target === 'one' ? '单体敌人' : s.target === 'allEnemies' ? '全体敌人' : s.target === 'ally' ? '单体同伴' : s.target === 'allAllies' ? '全体同伴' : '自身';
        return { html: `<span class="sk-ico" style="--ic:${col}">${icon}</span><b>${s.name}</b><i>SP ${s.sp} · ${tgt}</i>`, disabled: a.sp < s.sp };
      });
      body = opts(list, p.skillIdx) + `<div class="bt-desc">${a.skills[p.skillIdx].desc}</div>`;
      hint = `<kbd>W</kbd><kbd>S</kbd> 选择技能　<kbd>E</kbd> 确认　<kbd>X</kbd> 返回`;
    } else if (p.step === 'item') {
      const keys = this._inventoryList();
      const list = keys.map((k) => {
        const it = ITEMS[k];
        return { html: `<span class="sk-ico" style="--ic:${it.kind === 'heal' ? '#ff9d8a' : '#8fc6ff'}">${it.kind === 'heal' ? '药' : '神'}</span><b>${it.name}</b><i>×${b.state.inventory[k]}</i>` };
      });
      if (!list.length) { this.elCmd.innerHTML = `<div class="bt-cmd-head"><b>${a.name}</b> 的行囊空空如也</div><div class="bt-desc">没有可用的道具。</div><div class="bt-hint"><kbd>X</kbd> 返回</div>`; return; }
      p.itemIdx = Math.min(p.itemIdx, list.length - 1);
      body = opts(list, p.itemIdx) + `<div class="bt-desc">${ITEMS[keys[p.itemIdx]].desc}</div>`;
      hint = `<kbd>W</kbd><kbd>S</kbd> 选择道具　<kbd>E</kbd> 确认　<kbd>X</kbd> 返回`;
    } else if (p.step === 'target') {
      const cand = p.cands[p.targetIdx];
      const kindText = p.candSide === 'enemy' ? '选择敌人' : '选择同伴';
      body = `<div class="tg-wrap"><span class="tg-kicker">${kindText}</span><b class="tg-name">${cand ? cand.name : '—'}</b>
        <span class="tg-arrows"><kbd>←</kbd><kbd>→</kbd> 切换目标</span>
        <span class="tg-act"><b>${p.originName}</b>${p.boost ? ` · 强化 ×${p.boost}` : ''}</span></div>`;
      hint = `<kbd>←</kbd><kbd>→</kbd> 切换目标　<kbd>E</kbd> 确认　<kbd>X</kbd> 返回`;
    }

    this.elCmd.innerHTML = `
      <div class="bt-cmd-head"><span class="cmd-who">${a.name}</span><span class="cmd-sub">${a.role || ''} · 第 ${b.round} 回合</span>
        <span class="cmd-bp">BP <b>${a.bp}</b> / 5${p.step === 'root' && p.boost ? `　强化 <b>+${p.boost}</b>` : ''}</span></div>
      <div class="bt-cmd-list">${body}</div>
      <div class="bt-hint">${hint}</div>
    `;
    this._paintTargets();
  }

  _pushLog(text, kind = 'info') {
    const d = document.createElement('div');
    d.className = `log-line lg-${kind}`;
    d.textContent = text;
    this.elLog.appendChild(d);
    while (this.elLog.children.length > 7) this.elLog.firstChild.remove();
  }

  // =========================================================================
  // 流程
  // =========================================================================
  _beginTurn() {
    const b = this.battle; if (!b || !b.isAwaiting()) return;
    this.plan = { boost: 0, step: 'root', cmdIdx: 0, skillIdx: 0, itemIdx: 0, targetIdx: 0, cands: [], candSide: 'enemy', origin: null, originName: '', boosted: false };
    this.busy = false;
    this._renderAll();
  }

  _error(msg) {
    this.audio.play('error');
    const el = this.elErr;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(this._errT);
    this._errT = setTimeout(() => el.classList.remove('show'), 1400);
    this.elCmd.classList.remove('shake'); void this.elCmd.offsetWidth; this.elCmd.classList.add('shake');
  }

  _select(idx) {
    const p = this.plan, b = this.battle, a = b.current;
    if (p.step === 'root') {
      const cmd = ['attack', 'skill', 'item', 'defend', 'flee'][idx];
      p.cmdIdx = idx;
      if (cmd === 'attack') {
        p.origin = { cmd: 'attack' }; p.originName = a.basic.name; p.boosted = true;
        p.cands = b.aliveEnemies(); p.candSide = 'enemy'; p.targetIdx = 0; p.step = 'target';
      } else if (cmd === 'skill') { p.step = 'skill'; p.skillIdx = 0; p.origin = null; }
      else if (cmd === 'item') { p.step = 'item'; p.itemIdx = 0; p.origin = null; }
      else if (cmd === 'defend') { this._commit({ cmd: 'defend' }); return; }
      else if (cmd === 'flee') {
        if (!b.canFlee) { this._error('浓雾锁住了去路，无处可逃！'); return; }
        this._commit({ cmd: 'flee' });
        return;
      }
      this._renderAll();
    } else if (p.step === 'skill') {
      const s = a.skills[idx]; if (!s) return;
      p.skillIdx = idx;
      if (a.sp < s.sp) { this._error('技力不足'); return; }
      if (s.target === 'one' || s.target === 'ally') {
        p.origin = { cmd: 'skill', skill: idx }; p.originName = s.name; p.boosted = true;
        p.cands = s.target === 'one' ? b.aliveEnemies() : b.aliveParty();
        p.candSide = s.target === 'one' ? 'enemy' : 'ally'; p.targetIdx = 0; p.step = 'target';
        this._renderAll();
      } else {
        this._commit({ cmd: 'skill', skill: idx, boost: p.boost });
      }
    } else if (p.step === 'item') {
      const keys = this._inventoryList();
      const key = keys[idx]; if (!key) return;
      p.itemIdx = idx;
      p.origin = { cmd: 'item', item: key }; p.originName = ITEMS[key].name; p.boosted = false;
      p.cands = b.aliveParty(); p.candSide = 'ally'; p.targetIdx = 0; p.step = 'target';
      this._renderAll();
    } else if (p.step === 'target') {
      const t = p.cands[p.targetIdx]; if (!t) return;
      const boost = p.boosted ? p.boost : 0;
      if (p.origin.cmd === 'attack') this._commit({ cmd: 'attack', target: t.uid, boost });
      else if (p.origin.cmd === 'skill') this._commit({ cmd: 'skill', skill: p.origin.skill, target: t.uid, boost });
      else if (p.origin.cmd === 'item') this._commit({ cmd: 'item', item: p.origin.item, target: t.uid });
    }
  }

  _confirm() {
    const p = this.plan; if (!p) return;
    if (p.step === 'root') this._select(p.cmdIdx);
    else if (p.step === 'skill') this._select(p.skillIdx);
    else if (p.step === 'item') this._select(p.itemIdx);
    else if (p.step === 'target') this._select(0);
  }

  _back() {
    const p = this.plan; if (!p) return;
    if (p.step !== 'root') { p.step = 'root'; p.origin = null; this.audio.play('cancel'); this._renderAll(); }
  }

  update(input) {
    const b = this.battle; if (!b) return;
    if (this.resultShown) {
      if (input.pressed('confirm') || input.pressed('cancel') || this._click === 0) { this._click = -1; this._finish(); }
      return;
    }
    if (this.busy || !b.isAwaiting() || !this.plan) return;
    const p = this.plan;

    // 鼠标点击选项
    if (this._click >= 0) {
      const idx = this._click; this._click = -1;
      if (p.step === 'root') { p.cmdIdx = Math.min(idx, 4); this._select(p.cmdIdx); return; }
      if (p.step === 'skill') { this._select(Math.min(idx, b.current.skills.length - 1)); return; }
      if (p.step === 'item') { const keys = this._inventoryList(); if (keys.length) this._select(Math.min(idx, keys.length - 1)); return; }
      if (p.step === 'target') { this._select(0); return; }
    }

    // 数字快捷键（根指令）
    const digit = input.digit();
    if (p.step === 'root' && digit >= 1 && digit <= 5) { p.cmdIdx = digit - 1; this._select(digit - 1); return; }

    if (p.step === 'root') {
      if (input.pressed('up')) { p.cmdIdx = (p.cmdIdx + 4) % 5; this.audio.play('text'); this._renderAll(); }
      if (input.pressed('down')) { p.cmdIdx = (p.cmdIdx + 1) % 5; this.audio.play('text'); this._renderAll(); }
      if (input.pressed('left')) { if (p.boost > 0) { p.boost--; this.audio.play('text'); this._renderAll(); } }
      if (input.pressed('right')) { if (p.boost < this._maxBoost()) { p.boost++; this.audio.play('text'); this._renderAll(); } }
      if (input.pressed('confirm')) this._select(p.cmdIdx);
    } else if (p.step === 'skill') {
      const n = b.current.skills.length;
      if (input.pressed('up')) { p.skillIdx = (p.skillIdx + n - 1) % n; this.audio.play('text'); this._renderAll(); }
      if (input.pressed('down')) { p.skillIdx = (p.skillIdx + 1) % n; this.audio.play('text'); this._renderAll(); }
      if (input.pressed('left')) { if (p.boost > 0) { p.boost--; this.audio.play('text'); this._renderAll(); } }
      if (input.pressed('right')) { if (p.boost < this._maxBoost()) { p.boost++; this.audio.play('text'); this._renderAll(); } }
      if (input.pressed('confirm')) this._select(p.skillIdx);
      if (input.pressed('cancel')) this._back();
    } else if (p.step === 'item') {
      const n = this._inventoryList().length;
      if (n) {
        if (input.pressed('up')) { p.itemIdx = (p.itemIdx + n - 1) % n; this.audio.play('text'); this._renderAll(); }
        if (input.pressed('down')) { p.itemIdx = (p.itemIdx + 1) % n; this.audio.play('text'); this._renderAll(); }
        if (input.pressed('confirm')) this._select(p.itemIdx);
      }
      if (input.pressed('cancel')) this._back();
    } else if (p.step === 'target') {
      const n = p.cands.length;
      if (input.pressed('left') && n) { p.targetIdx = (p.targetIdx + n - 1) % n; this.audio.play('text'); this._renderAll(); }
      if (input.pressed('right') && n) { p.targetIdx = (p.targetIdx + 1) % n; this.audio.play('text'); this._renderAll(); }
      if (input.pressed('up') && n) { p.targetIdx = (p.targetIdx + n - 1) % n; this.audio.play('text'); this._renderAll(); }
      if (input.pressed('down') && n) { p.targetIdx = (p.targetIdx + 1) % n; this.audio.play('text'); this._renderAll(); }
      if (input.pressed('confirm')) this._select(0);
      if (input.pressed('cancel')) { this.audio.play('cancel'); this._back(); }
    }
  }

  async _commit(action) {
    const b = this.battle;
    if (this.busy) return;
    this.busy = true;
    const logStart = b.log.length;
    const res = b.act(action);
    if (!res.ok) {
      this.busy = false;
      this._error(res.error || '无法执行');
      return;
    }
    this.plan = null;
    this._renderCmd();
    await this._playEvents(b.events, logStart);
    if (b.phase === 'victory' || b.phase === 'defeat' || b.phase === 'escaped') {
      await this._showResult();
      return;
    }
    if (b.isAwaiting()) this._beginTurn(); else { this.busy = false; this._renderAll(); }
  }

  // =========================================================================
  // 事件动画
  // =========================================================================
  async _playEvents(events, logStart) {
    const b = this.battle, sp = this.speed;
    const S = (ms) => wait(ms / sp);
    for (const ev of events) {
      switch (ev.t) {
        case 'round': {
          this.elRound.textContent = ev.round;
          this._renderOrder();
          await S(220);
          break;
        }
        case 'enemyTurn': {
          this._markActor(ev.actor);
          await S(260);
          break;
        }
        case 'enemySkill': {
          const c = b.byUid(ev.actor);
          this._banner((c ? c.name : '') + ' · ' + ev.name, '', 'enemy');
          await S(420);
          break;
        }
        case 'skill': {
          this._markActor(ev.actor);
          const c = b.byUid(ev.actor);
          this._banner(`${c ? c.name : ''} · ${ev.name}${ev.boost ? `  +${ev.boost}` : ''}`, ev.boost ? `强化 ×${ev.boost}` : '', 'party');
          await S(360);
          break;
        }
        case 'hit': {
          const t = b.byUid(ev.target);
          this._float(ev.target, `-${ev.amount}`, ev.weak ? 'weak' : (t && t.side === 'party' ? 'hurt' : 'dmg'));
          this._flashCard(ev.target, ev.weak ? 'hit-weak' : 'hit');
          this._updateCard(ev.target);
          if (t && t.side === 'enemy') this.audio.play(TYPE_SFX[ev.type] || 'slash'); else this.audio.play('enemyHit');
          if (ev.weak) this._weakPop(ev.target, ev.type);
          await S(ev.weak ? 300 : 240);
          break;
        }
        case 'break': {
          this._banner('破 防 ！', '护盾碎裂 · 行动不能', 'break');
          this.audio.play('break');
          this._flashCard(ev.target, 'hit-break');
          this._updateCard(ev.target);
          this._renderOrder();
          await S(620);
          break;
        }
        case 'status': case 'buff': {
          this._float(ev.target, '强化', 'buff');
          this._updateCard(ev.target);
          this.audio.play('buff');
          await S(220);
          break;
        }
        case 'heal': {
          this._float(ev.target, `+${ev.amount}`, 'heal');
          this._flashCard(ev.target, 'heal');
          this._updateCard(ev.target);
          this.audio.play('heal');
          await S(340);
          break;
        }
        case 'sp': {
          this._float(ev.target, `+${ev.amount} SP`, 'sp');
          this._flashCard(ev.target, 'heal');
          this._updateCard(ev.target);
          this.audio.play('heal');
          await S(300);
          break;
        }
        case 'guard': {
          this._float(ev.target, '防御', 'buff');
          this._updateCard(ev.target);
          await S(220);
          break;
        }
        case 'item': {
          await S(120);
          break;
        }
        case 'down': {
          this._flashCard(ev.target, 'hit');
          this._updateCard(ev.target);
          if (b.byUid(ev.target) && b.byUid(ev.target).side === 'enemy') this.audio.play('enemyHit');
          await S(360);
          break;
        }
        case 'skip': {
          this._float(ev.target, '行动不能', 'buff');
          await S(420);
          break;
        }
        case 'recover': {
          this._updateCard(ev.target);
          this._renderOrder();
          this.audio.play('buff');
          await S(260);
          break;
        }
        case 'phase': {
          this.audio.play('break');
          this._banner(`${ev.name} 显现`, '弱点与护盾改变了！', 'phase');
          this._renderAll();
          await S(900);
          break;
        }
        case 'flee': {
          await S(200);
          break;
        }
        case 'end': {
          break;
        }
        default: break;
      }
    }
    // 同步日志（本回合新增）
    const fresh = b.log.slice(logStart);
    for (const l of fresh) this._pushLog(l.text, l.kind);
    this._renderAll();
  }

  _markActor(uid) {
    this.root.querySelectorAll('.ord').forEach((el) => el.classList.toggle('now', el.dataset.uid === uid));
    this.elEnemies.querySelectorAll('.bt-enemy').forEach((el) => el.classList.toggle('acting', el.dataset.uid === uid));
  }

  _cardOf(uid) {
    return this.root.querySelector(`.bt-enemy[data-uid="${uid}"], .bt-ally[data-uid="${uid}"]`);
  }

  _updateCard(uid) {
    const b = this.battle, c = b.byUid(uid); if (!c) return;
    if (c.side === 'enemy') {
      const el = this.elEnemies.querySelector(`[data-uid="${uid}"]`); if (!el) return;
      el.classList.toggle('broken', c.broken);
      el.classList.toggle('down', !c.alive);
      el.classList.toggle('boss', !!c.boss);
      const hpP = Math.max(0, c.hp / c.maxHp) * 100;
      $('.en-hp span', el).style.width = `${hpP.toFixed(1)}%`;
      $('.en-hp em', el).textContent = `${c.hp} / ${c.maxHp}`;
      $('.en-shield', el).classList.toggle('off', c.broken);
      $('.en-shield b', el).textContent = c.broken ? '破' : String(c.shield);
      el.querySelector('.en-weak').innerHTML = this._weakChips(c);
      $('.en-name', el).innerHTML = `${c.name}${c.broken ? '<em>行动不能</em>' : ''}`;
    } else {
      const el = this.elParty.querySelector(`[data-uid="${uid}"]`); if (!el) return;
      el.classList.toggle('down', !c.alive);
      el.classList.toggle('guard', !!c.guarding);
      $('.al-hp span', el).style.width = `${Math.max(0, c.hp / c.maxHp * 100).toFixed(1)}%`;
      $('.al-hp em', el).textContent = `${c.hp}/${c.maxHp}`;
      $('.al-sp span', el).style.width = `${Math.max(0, c.sp / c.maxSp * 100).toFixed(1)}%`;
      $('.al-sp em', el).textContent = `${c.sp}/${c.maxSp}`;
      $('.al-st', el).innerHTML = this._statusChips(c);
      // BP
      const pips = el.querySelectorAll('.al-bp i');
      pips.forEach((p, i) => { p.className = i < c.bp ? 'on' : ''; });
    }
  }

  _float(uid, text, kind) {
    const el = this._cardOf(uid); if (!el) return;
    const f = document.createElement('span');
    f.className = `bt-float fl-${kind}`;
    f.textContent = text;
    // 多段命中的飘字稍微错开
    f.style.setProperty('--dx', `${(Math.random() - 0.5) * 46}px`);
    el.appendChild(f);
    setTimeout(() => f.remove(), 1000);
  }

  _flashCard(uid, cls) {
    const el = this._cardOf(uid); if (!el) return;
    el.classList.remove('fl-a', 'fl-b');
    void el.offsetWidth;
    el.classList.add(cls);
    el.classList.add(Math.random() > 0.5 ? 'fl-a' : 'fl-b');
    setTimeout(() => el.classList.remove(cls, 'fl-a', 'fl-b'), 420);
  }

  _weakPop(uid, type) {
    const el = this._cardOf(uid); if (!el) return;
    const chip = el.querySelector('.en-weak .wk.on');
    if (!chip) return;
    chip.classList.remove('pop'); void chip.offsetWidth; chip.classList.add('pop');
  }

  _banner(text, sub, kind = 'party') {
    const el = this.elBanner;
    el.className = `bt-banner bt-${kind}`;
    $('b', el).textContent = text;
    $('i', el).textContent = sub || '';
    void el.offsetWidth;
    el.classList.add('show');
    clearTimeout(this._bannerTimer);
    this._bannerTimer = setTimeout(() => { el.classList.remove('show'); el.classList.add('hidden'); }, 900 / Math.max(0.5, this.speed));
  }

  // =========================================================================
  // 结算
  // =========================================================================
  async _showResult() {
    const b = this.battle;
    this.busy = true;
    this.resultShown = true;
    this._renderAll();
    const r = b.rewards || { exp: 0, gold: 0, levelUps: [] };
    let html = '';
    if (b.phase === 'victory') {
      this.audio.setTrack(b.isBoss ? 'ending' : 'village');
      this.audio.play('victory');
      html = `
        <div class="rs-kicker">${b.isBoss ? '首领战 · 胜利' : '战斗胜利'}</div>
        <h2 class="rs-title">${b.isBoss ? '雾魇消散，圣火重燃' : '雾散了'}</h2>
        <div class="rs-rewards">
          <div><span>经验值</span><b>+${r.exp}</b></div>
          <div><span>叶币</span><b>+${r.gold}</b></div>
          <div><span>回合数</span><b>${b.round}</b></div>
        </div>
        ${r.levelUps.length ? `<div class="rs-lv"><h3>等级提升！</h3>${r.levelUps.map((l) => `<div class="rs-lvrow"><b>${l.name}</b><span>Lv.${l.lv}</span><i>体力 ${l.maxHp} · 技力 ${l.maxSp} · 攻击 ${l.atk} · 元素 ${l.elem} · 速度 ${l.spd}</i><em>体力与技力已完全回复</em></div>`).join('')}</div>` : ''}
        <div class="rs-hint">按 <kbd>E</kbd> 继续</div>`;
    } else if (b.phase === 'escaped') {
      this.audio.setTrack(b.isBoss ? 'boss' : 'wild');
      html = `<div class="rs-kicker">撤退</div><h2 class="rs-title">甩开了雾中的追逐</h2>
        <p class="rs-text">虽然没能取胜，但同伴们都平安无事。</p>
        <div class="rs-hint">按 <kbd>E</kbd> 继续</div>`;
    } else {
      this.audio.setTrack('title');
      this.audio.play('defeat');
      html = `<div class="rs-kicker">败北</div><h2 class="rs-title">雾吞没了灯火……</h2>
        <p class="rs-text">醒来时，你们已回到守火祠前。岑伯添了一把柴，说：「火还在，就再走一趟。」</p>
        <div class="rs-hint">按 <kbd>E</kbd> 回到村中</div>`;
    }
    this.elResult.innerHTML = html;
    this.elResult.classList.remove('hidden');
    if (b.phase === 'victory') {
      // 结算出现后再播放升级音
      if (r.levelUps.length) setTimeout(() => this.audio.play('levelup'), 380);
    }
    // 供测试与外部读取
    this.lastResult = { phase: b.phase, rewards: r, round: b.round };
  }

  _finish() {
    const phase = this.battle ? this.battle.phase : '';
    this.resultShown = false;
    this.elResult.classList.add('hidden');
    if (this.onFinish) this.onFinish(phase);
  }
}
