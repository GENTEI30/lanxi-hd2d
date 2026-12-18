/**
 * 回合制战斗核心（纯逻辑，无 DOM）：八方旅人式 BP 强化 / 护盾破防 / 弱点 / 多段命中。
 *
 * 规则摘要：
 *  - 每名角色每回合开始持有 BP（上限 5）；回合结束时若本回合未强化，则 BP +1。
 *  - 强化（Boost）一次可消耗 1~3 点 BP：
 *      · 普通攻击：每点强化多 1 段命中（每段均为满伤害）。
 *      · 技能：伤害 / 回复 / 增益时长按 (1 + 0.42 × 强化数) 放大。
 *  - 敌人拥有护盾与弱点：用对应属性的每次命中削 1 点护盾；护盾归零即「破防」——
 *    敌人立即停止行动，其下一次轮到的回合被跳过并恢复护盾，破防期间受到的伤害 ×1.3。
 *  - 首领在体力低于阈值时进入下一形态：弱点、护盾、技能组全部改变。
 */
import { CHARACTERS, ENEMIES, ITEMS, statsFor, expToNext, MAX_BP, MAX_BOOST, MAX_LV } from './story.js';
import { mulberry32 } from '../core/math.js';

const ELEM_KEYS = ['sword', 'fire', 'ice', 'wind', 'water', 'nature'];

export class Battle {
  /**
   * @param {object} state 游戏存档状态（读取 party / chars / inventory / gold）
   * @param {string[]} enemyIds 敌人 id 列表
   * @param {{boss?:boolean, seed?:number, canFlee?:boolean}} opts
   */
  constructor(state, enemyIds, opts = {}) {
    this.state = state;
    this.opts = opts;
    this.seed = opts.seed ?? ((Math.random() * 1e9) | 0);
    this.rng = mulberry32(this.seed);
    this.isBoss = !!opts.boss || enemyIds.includes('boss');
    this.canFlee = opts.canFlee ?? !this.isBoss;
    this.phase = 'ongoing';       // ongoing | awaiting | victory | defeat | escaped
    this.round = 0;
    this.order = [];
    this.orderIdx = 0;
    this.current = null;
    this.awaiting = null;
    this.events = [];
    this.log = [];
    this.rewards = null;
    this.actionCount = 0;

    this.party = (state.party && state.party.length ? state.party : ['luo']).slice(0, 3).map((id, i) => {
      const c = CHARACTERS[id];
      const cs = (state.chars && state.chars[id]) || { lv: 1, exp: 0, hp: 1, sp: 0 };
      const st = statsFor(id, cs.lv);
      let hp = Math.min(cs.hp ?? st.maxHp, st.maxHp);
      if (hp <= 0) hp = 1; // 战前至少保留 1 点体力
      return {
        uid: `p${i}`, side: 'party', id, charId: id, name: c.name, role: c.role, lv: cs.lv,
        hp, maxHp: st.maxHp, sp: Math.min(cs.sp ?? st.maxSp, st.maxSp), maxSp: st.maxSp,
        atk: st.atk, def: st.def, elem: st.elem, spd: st.spd,
        bp: 1, boost: 0, statuses: [], alive: true, guarding: false,
        skills: c.skills, basic: c.basic, weapons: c.weapon,
      };
    });
    this.enemies = enemyIds.map((eid, i) => this._makeEnemy(eid, i));
    this.beginRound();
  }

  // -------------------------------------------------------------------------
  // 构建
  // -------------------------------------------------------------------------
  _makeEnemy(eid, i) {
    const e = ENEMIES[eid];
    if (!e) throw new Error(`未知敌人：${eid}`);
    const en = {
      uid: `e${i}`, side: 'enemy', id: eid, name: e.name, hp: e.hp, maxHp: e.hp,
      shield: e.shield, maxShield: e.shield, weak: e.weak.slice(), tried: new Set(),
      atk: e.atk, def: e.def, spd: e.spd, bp: 0, statuses: [], alive: true,
      isBoss: !!e.boss, boss: !!e.boss, bossId: eid,
      curSkills: e.skills.slice(), aiStep: 0, aiPattern: e.aiPattern || null,
      phases: (e.phases || []).map((p) => ({ ...p })), phaseIndex: 0, phaseName: '',
      sheet: e.sheet, frame: e.frame, lore: e.lore, exp: e.exp, gold: e.gold,
      ext: e.extraSkills || {}, broken: false, guarding: false,
    };
    return en;
  }

  /** 兼容旧字段：护盾归零后记录破防来源。 */

  _log(text, kind = 'info') { this.log.push({ text, kind }); if (this.log.length > 80) this.log.shift(); }
  _ev(ev) { this.events.push(ev); }

  // -------------------------------------------------------------------------
  // 基础查询
  // -------------------------------------------------------------------------
  aliveParty() { return this.party.filter((c) => c.alive); }
  aliveEnemies() { return this.enemies.filter((c) => c.alive); }
  byUid(uid) {
    return this.party.find((c) => c.uid === uid) || this.enemies.find((c) => c.uid === uid) || null;
  }
  /** 当前是否在等待玩家为 current 下达指令。 */
  isAwaiting() { return this.phase === 'awaiting' && !!this.current; }
  /** 当前行动者可用的最大强化数。 */
  maxBoostFor(actor) { return Math.max(0, Math.min(MAX_BOOST, actor ? actor.bp : 0)); }
  skillList(actor) {
    if (actor.side !== 'party') return [];
    return actor.skills.map((s, i) => ({ ...s, index: i }));
  }
  /** 多个状态叠加后的倍率。 */
  _statusMult(c, kind) {
    let m = 1;
    for (const s of c.statuses) if (s.kind === kind) m *= s.mult;
    return m;
  }
  _stat(c, key) {
    let v = c[key];
    if (key === 'atk' || key === 'elem') { v *= this._statusMult(c, 'atkUp'); v *= this._statusMult(c, 'atkDown'); }
    else if (key === 'def') { v *= this._statusMult(c, 'defUp'); v *= this._statusMult(c, 'defDown'); }
    else if (key === 'spd') { v *= this._statusMult(c, 'spdUp'); v *= this._statusMult(c, 'spdDown'); }
    return v;
  }
  _applyStatus(target, kind, turns, mult) {
    const ex = target.statuses.find((s) => s.kind === kind);
    if (ex) {
      ex.turns = Math.max(ex.turns, turns);
      // 同类状态取"更强"的一档（增益取更大、减益取更小）
      if (mult >= 1 ? mult > ex.mult : mult < ex.mult) ex.mult = mult;
    } else {
      target.statuses.push({ kind, turns, mult });
    }
  }
  _tickStatuses(c) {
    for (let i = c.statuses.length - 1; i >= 0; i--) {
      c.statuses[i].turns--;
      if (c.statuses[i].turns <= 0) c.statuses.splice(i, 1);
    }
  }

  // -------------------------------------------------------------------------
  // 回合流程
  // -------------------------------------------------------------------------
  beginRound() {
    if (this.phase === 'victory' || this.phase === 'defeat' || this.phase === 'escaped') return;
    this.round++;
    const all = [...this.aliveParty(), ...this.aliveEnemies()];
    // 速度决定顺序，带少量乱数；速度提升/下降状态生效
    const keyed = all.map((c) => ({ c, k: this._stat(c, 'spd') * (0.94 + this.rng() * 0.12) + this.rng() * 0.01 }));
    keyed.sort((a, b) => b.k - a.k);
    this.order = keyed.map((x) => x.c);
    this.orderIdx = 0;
    this.phase = 'ongoing';
    this._ev({ t: 'round', round: this.round, order: this.order.map((c) => c.uid) });
    this._advance();
  }

  _advance() {
    if (this.phase === 'victory' || this.phase === 'defeat' || this.phase === 'escaped') return;
    let guard = 0;
    while (guard++ < 64) {
      if (this.orderIdx >= this.order.length) { this.beginRound(); return; }
      const c = this.order[this.orderIdx];
      if (!c.alive) { this.orderIdx++; continue; }
      // 回合开始时：清除上一回合的防御姿态
      if (c.guarding) c.guarding = false;
      if (c.side === 'party' && c.bp > MAX_BP) c.bp = MAX_BP;
      if (c.broken) {
        // 破防：跳过本次行动，随后护盾恢复
        this._log(`${c.name} 仍处于破防之中，无法行动！`, 'break');
        this._ev({ t: 'skip', target: c.uid });
        c.broken = false;
        c.shield = c.maxShield;
        this._ev({ t: 'recover', target: c.uid, shield: c.shield });
        this._log(`${c.name} 重新张开了护盾（护盾 ${c.shield}）。`, 'info');
        this._endTurn(c, 0);
        this.orderIdx++;
        if (this._checkEnd()) return;
        continue;
      }
      if (c.side === 'party') {
        this.current = c;
        this.phase = 'awaiting';
        this.awaiting = { actorUid: c.uid, actorId: c.id, round: this.round };
        return;
      }
      // 敌方行动
      this.current = c;
      this._enemyAct(c);
      if (this._checkEnd()) return;
      this._endTurn(c, 0);
      this.orderIdx++;
    }
  }

  _endTurn(c, boostUsed) {
    if (c.alive) {
      if (boostUsed <= 0) c.bp = Math.min(MAX_BP, c.bp + 1);
      this._tickStatuses(c);
    }
    if (this.current === c) this.current = null;
  }

  // -------------------------------------------------------------------------
  // 玩家指令
  // -------------------------------------------------------------------------
  /**
   * 玩家下达指令。
   * @param {object} action
   *   { cmd:'attack', target?, boost? }
   *   { cmd:'skill', skill:index, target?, boost? }
   *   { cmd:'item', item:key, target? }
   *   { cmd:'defend' } | { cmd:'flee' }
   * @returns {{ok:boolean, error?:string}}
   */
  act(action) {
    if (this.phase !== 'awaiting' || !this.current) return { ok: false, error: '当前不是你的回合' };
    const actor = this.current;
    this.events = [];
    let boost = Math.max(0, Math.min(MAX_BOOST, action.boost | 0));
    boost = Math.min(boost, actor.bp);
    this.actionCount++;

    switch (action.cmd) {
      case 'attack': {
        const target = this._pickEnemy(action.target);
        if (!target) return { ok: false, error: '没有可选的目标' };
        actor.bp -= boost;
        const hits = 1 + boost;
        this._log(`${actor.name} 的${actor.basic.name}${boost ? `（强化 ×${boost}，${hits} 段）` : ''}！`);
        for (let h = 0; h < hits; h++) {
          if (!target.alive) { const nx = this._pickEnemy(null); if (!nx) break; this._hit(actor, nx, actor.basic, 0, 1); }
          else this._hit(actor, target, actor.basic, 0, 1);
        }
        this._finishPlayerAction(actor, boost);
        return { ok: true };
      }
      case 'skill': {
        const skill = actor.skills[action.skill | 0];
        if (!skill) return { ok: false, error: '没有这个技能' };
        if (actor.sp < skill.sp) return { ok: false, error: '技力不足' };
        // 目标校验
        let targets = [];
        if (skill.target === 'one') {
          const t = this._pickEnemy(action.target);
          if (!t) return { ok: false, error: '没有可选的目标' };
          targets = [t];
        } else if (skill.target === 'allEnemies') targets = this.aliveEnemies();
        else if (skill.target === 'ally') {
          const t = this._pickAlly(actor, action.target);
          if (!t) return { ok: false, error: '没有可选的目标' };
          targets = [t];
        } else if (skill.target === 'allAllies') targets = this.aliveParty();
        else targets = [actor];
        actor.sp -= skill.sp;
        actor.bp -= boost;
        this._log(`${actor.name} 施放「${skill.name}」${boost ? `（强化 ×${boost}）` : ''}！`);
        this._ev({ t: 'skill', actor: actor.uid, skill: skill.id || skill.name, name: skill.name, kind: skill.kind || 'attack', type: skill.type || 'none', boost });
        this._useMove(actor, skill, targets, boost);
        this._finishPlayerAction(actor, boost);
        return { ok: true };
      }
      case 'item': {
        const item = ITEMS[action.item];
        if (!item || item.kind === 'key') return { ok: false, error: '这个道具不能使用' };
        const inv = this.state.inventory || {};
        if (!(inv[action.item] > 0)) return { ok: false, error: '道具不足' };
        const t = this._pickAlly(actor, action.target);
        if (!t) return { ok: false, error: '没有可选的目标' };
        inv[action.item] = inv[action.item] - 1;
        this._ev({ t: 'item', actor: actor.uid, item: action.item, target: t.uid });
        this._log(`${actor.name} 对 ${t.name} 使用了「${item.name}」。`);
        this._useItem(item, t);
        this._finishPlayerAction(actor, 0);
        return { ok: true };
      }
      case 'defend': {
        actor.guarding = true;
        this._ev({ t: 'guard', target: actor.uid });
        this._log(`${actor.name} 凝神戒备，本回合受到的伤害减半。`);
        this._finishPlayerAction(actor, 0);
        return { ok: true };
      }
      case 'flee': {
        if (!this.canFlee) { this._log('浓雾锁住了去路，无处可逃！', 'info'); return { ok: false, error: '这场战斗无法逃跑' }; }
        this._ev({ t: 'flee', actor: actor.uid });
        const ok = this.rng() < 0.68;
        if (ok) {
          this._log(`${actor.name} 拉起同伴，甩开了雾中的追逐！`, 'info');
          this._finishPlayerAction(actor, 0);
          this.phase = 'escaped';
          this._settle();
          return { ok: true };
        }
        this._log('没能甩开！雾里的东西又围了上来。');
        this._finishPlayerAction(actor, 0);
        return { ok: true };
      }
      default:
        return { ok: false, error: '未知指令' };
    }
  }

  _finishPlayerAction(actor, boost) {
    this._checkPhases();
    this.current = actor;
    if (this._checkEnd()) return;
    this._endTurn(actor, boost);
    this.orderIdx++;
    this.phase = 'ongoing';
    this._advance();
  }

  _pickEnemy(uid) {
    const alive = this.aliveEnemies();
    if (!alive.length) return null;
    if (uid) { const t = alive.find((e) => e.uid === uid); if (t) return t; }
    return alive[0];
  }
  _pickAlly(actor, uid) {
    const alive = this.aliveParty();
    if (!alive.length) return null;
    if (uid) { const t = alive.find((e) => e.uid === uid); if (t) return t; }
    return actor && actor.alive ? actor : alive[0];
  }

  // -------------------------------------------------------------------------
  // 招式结算
  // -------------------------------------------------------------------------
  _useMove(caster, move, targets, boost) {
    const kind = move.kind || 'attack';
    if (kind === 'attack') {
      for (const t of targets) {
        if (!t.alive) continue;
        const hits = (move.hits || 1) + 0;
        for (let h = 0; h < hits; h++) {
          if (!t.alive) break;
          this._hit(caster, t, move, boost, hits > 1 ? 1 : 1);
        }
      }
      if (move.effect) {
        const e = move.effect;
        if (e.defDown) for (const t of targets) if (t.alive) { this._applyStatus(t, 'defDown', e.defDown.turns + (boost > 0 ? 1 : 0), e.defDown.mult); this._ev({ t: 'status', target: t.uid, kind: 'defDown' }); this._log(`${t.name} 的防御下降了。`); }
        if (e.selfDefUp && caster.alive) { this._applyStatus(caster, 'defUp', e.selfDefUp.turns + (boost > 0 ? 1 : 0), e.selfDefUp.mult); this._ev({ t: 'status', target: caster.uid, kind: 'defUp' }); this._log(`${caster.name} 的防御上升了。`); }
      }
    } else if (kind === 'heal') {
      const mult = 1 + 0.35 * boost;
      for (const t of targets) {
        if (!t.alive) continue;
        const amount = Math.max(1, Math.round(this._stat(caster, 'elem') * move.power * 1.5 * mult * (0.94 + this.rng() * 0.12)));
        const before = t.hp;
        t.hp = Math.min(t.maxHp, t.hp + amount);
        this._ev({ t: 'heal', target: t.uid, by: caster.uid, amount: t.hp - before, hp: t.hp, maxHp: t.maxHp });
        this._log(`${t.name} 回复了 ${t.hp - before} 点体力。`, 'heal');
      }
    } else if (kind === 'sp') {
      const mult = 1 + 0.4 * boost;
      for (const t of targets) {
        if (!t.alive) continue;
        const amount = Math.round(move.power * mult * (0.95 + this.rng() * 0.1));
        const before = t.sp;
        t.sp = Math.min(t.maxSp, t.sp + amount);
        this._ev({ t: 'sp', target: t.uid, by: caster.uid, amount: t.sp - before, sp: t.sp, maxSp: t.maxSp });
        this._log(`${t.name} 回复了 ${t.sp - before} 点技力。`, 'heal');
      }
    } else if (kind === 'buff') {
      for (const t of targets) {
        if (!t.alive) continue;
        for (const [k, v] of Object.entries(move.effect || {})) {
          this._applyStatus(t, k, v.turns + boost, v.mult);
          this._ev({ t: 'status', target: t.uid, kind: k });
        }
        this._log(`${t.name} 的状态提升了。`, 'buff');
      }
    }
  }

  _useItem(item, target) {
    if (item.kind === 'heal') {
      const before = target.hp;
      target.hp = Math.min(target.maxHp, target.hp + item.amount);
      this._ev({ t: 'heal', target: target.uid, amount: target.hp - before, hp: target.hp, maxHp: target.maxHp, item: true });
      this._log(`${target.name} 回复了 ${target.hp - before} 点体力。`, 'heal');
    } else if (item.kind === 'sp') {
      const before = target.sp;
      target.sp = Math.min(target.maxSp, target.sp + item.amount);
      this._ev({ t: 'sp', target: target.uid, amount: target.sp - before, sp: target.sp, maxSp: target.maxSp, item: true });
      this._log(`${target.name} 回复了 ${target.sp - before} 点技力。`, 'heal');
    }
  }

  /** 单次命中。 */
  _hit(caster, target, move, boost, powerMul = 1) {
    if (!target.alive) return;
    const type = move.type || 'none';
    const stat = move.stat || 'atk';
    const brokenBefore = !!target.broken;
    const power = (move.power || 1) * (1 + 0.18 * boost) * powerMul;
    const att = this._stat(caster, stat);
    const defv = this._stat(target, 'def');
    let dmg = att * power * (100 / (100 + defv * 1.15));
    dmg *= 0.93 + this.rng() * 0.14;
    const isWeak = target.side === 'enemy' && type !== 'none' && target.weak.includes(type);
    if (isWeak) dmg *= 1.15;
    if (brokenBefore) dmg *= 1.3;
    if (target.guarding) dmg *= 0.5;
    dmg = Math.max(1, Math.round(dmg));

    // 弱点与护盾
    let broke = false;
    if (caster.side === 'party' && target.side === 'enemy' && type !== 'none') {
      target.tried.add(type);
      if (!target.broken && isWeak && target.shield > 0) {
        target.shield--;
        if (target.shield <= 0) {
          target.shield = 0;
          target.broken = true;
          broke = true;
        }
      }
    }
    target.hp = Math.max(0, target.hp - dmg);
    this._ev({
      t: 'hit', actor: caster.uid, target: target.uid, amount: dmg, type, stat,
      weak: isWeak, broke, broken: target.broken, hp: target.hp, maxHp: target.maxHp, shield: target.shield,
    });
    this._log(
      `${target.name} 受到 ${dmg} 点伤害${isWeak ? `（弱点·${type}）` : ''}${brokenBefore ? '（破防加成）' : ''}。`,
      isWeak ? 'weak' : 'hit',
    );
    if (broke) {
      this._ev({ t: 'break', target: target.uid, by: caster.uid });
      this._log(`${target.name} 的护盾被击碎——破防！`, 'break');
    }
    if (target.hp <= 0) {
      target.alive = false;
      target.hp = 0;
      target.broken = false;
      target.guarding = false;
      target.statuses.length = 0;
      this._ev({ t: 'down', target: target.uid });
      this._log(target.side === 'enemy' ? `${target.name} 在雾中消散了。` : `${target.name} 倒下了！`, target.side === 'enemy' ? 'info' : 'danger');
    }
  }

  _checkPhases() {
    for (const e of this.enemies) {
      if (!e.alive || !e.phases || e.phaseIndex >= e.phases.length) continue;
      const ratio = e.hp / e.maxHp;
      const ph = e.phases[e.phaseIndex];
      if (ratio <= ph.at) {
        e.phaseIndex++;
        e.phaseName = ph.name;
        e.name = `${ENEMIES[e.id].name}·${ph.name}`;
        e.weak = ph.weak.slice();
        e.tried.clear();
        e.maxShield = ph.shield;
        e.shield = ph.shield;
        e.broken = false;
        e.atk = ph.atk; e.def = ph.def; e.spd = ph.spd;
        e.curSkills = ph.skills.map((n) => ENEMIES[e.id].skills.find((s) => s.name === n) || e.ext[n]).filter(Boolean);
        e.aiStep = 0;
        this._ev({ t: 'phase', target: e.uid, name: ph.name, text: ENEMIES[e.id].phaseLine, shield: e.shield, weak: e.weak.slice() });
        this._log(ENEMIES[e.id].phaseLine, 'danger');
        this._log(`${e.name} 的弱点与护盾发生了变化！`, 'danger');
      }
    }
  }

  // -------------------------------------------------------------------------
  // 敌方 AI
  // -------------------------------------------------------------------------
  _enemyAct(c) {
    const targets = this.aliveParty();
    if (!targets.length) return;
    this.current = c;
    this._ev({ t: 'enemyTurn', actor: c.uid });
    let move;
    if (c.boss) {
      const n = c.aiPattern ? c.aiPattern[c.aiStep % c.aiPattern.length] : 0;
      c.aiStep++;
      move = c.curSkills[n % c.curSkills.length];
    } else if (c.id === 'wolf') {
      const hasBuff = c.statuses.some((s) => s.kind === 'atkUp');
      if (!hasBuff && this.rng() < 0.3) { move = c.curSkills.find((s) => s.kind === 'buff'); c.aiStep++; }
      else { move = c.curSkills.find((s) => !s.kind) || c.curSkills[0]; c.aiStep++; }
    } else {
      move = c.curSkills[c.aiStep % c.curSkills.length];
      c.aiStep++;
    }
    if (!move) move = c.curSkills[0];
    this._log(`${c.name} 使出「${move.name}」！`, 'enemy');
    this._ev({ t: 'enemySkill', actor: c.uid, name: move.name, target: move.target || 'one' });
    if (move.kind === 'buff') {
      this._useMove(c, move, [c], 0);
    } else if (move.target === 'allAllies') {
      this._useMove(c, move, targets, 0);
    } else {
      const t = targets[Math.floor(this.rng() * targets.length)];
      this._useMove(c, move, [t], 0);
    }
  }

  // -------------------------------------------------------------------------
  // 结束与结算
  // -------------------------------------------------------------------------
  _checkEnd() {
    if (this.phase === 'victory' || this.phase === 'defeat' || this.phase === 'escaped') return true;
    if (!this.aliveEnemies().length) {
      this.phase = 'victory';
      this._log('战斗胜利！', 'info');
      this._settle();
      this._ev({ t: 'end', result: 'victory' });
      return true;
    }
    if (!this.aliveParty().length) {
      this.phase = 'defeat';
      this._log('全队倒下了……', 'danger');
      this._settle();
      this._ev({ t: 'end', result: 'defeat' });
      return true;
    }
    return false;
  }

  _settle() {
    const state = this.state;
    if (!state.chars) state.chars = {};
    if (!state.inventory) state.inventory = {};
    if (this.phase === 'victory') {
      let exp = 0, gold = 0;
      for (const e of this.enemies) { exp += e.exp || 0; gold += e.gold || 0; }
      state.gold = (state.gold || 0) + gold;
      const levelUps = [];
      for (const c of this.party) {
        const cs = state.chars[c.id] || (state.chars[c.id] = { lv: c.lv, exp: 0, hp: c.hp, sp: c.sp });
        cs.lv = cs.lv || 1; cs.exp = (cs.exp || 0) + exp;
        let leveled = false;
        while (cs.lv < MAX_LV && cs.exp >= expToNext(cs.lv)) {
          cs.exp -= expToNext(cs.lv);
          cs.lv++;
          leveled = true;
          const st = statsFor(c.id, cs.lv);
          cs.hp = st.maxHp; cs.sp = st.maxSp;
        }
        if (leveled) {
          const st = statsFor(c.id, cs.lv);
          levelUps.push({ id: c.id, name: c.name, lv: cs.lv, maxHp: st.maxHp, maxSp: st.maxSp, atk: st.atk, elem: st.elem, spd: st.spd });
          c.hp = st.maxHp; c.sp = st.maxSp; c.maxHp = st.maxHp; c.maxSp = st.maxSp; c.lv = cs.lv;
        } else {
          cs.hp = Math.max(1, c.hp); cs.sp = Math.max(0, c.sp);
        }
      }
      this.rewards = { exp, gold, levelUps };
    } else if (this.phase === 'escaped') {
      for (const c of this.party) {
        const cs = state.chars[c.id] || (state.chars[c.id] = { lv: c.lv, exp: 0, hp: 1, sp: 0 });
        cs.hp = Math.max(1, c.hp); cs.sp = Math.max(0, c.sp);
      }
      this.rewards = { exp: 0, gold: 0, levelUps: [] };
    } else if (this.phase === 'defeat') {
      for (const c of this.party) {
        const st = statsFor(c.id, (state.chars[c.id] && state.chars[c.id].lv) || c.lv);
        const cs = state.chars[c.id] || (state.chars[c.id] = { lv: c.lv, exp: 0, hp: st.maxHp, sp: st.maxSp });
        cs.hp = st.maxHp; cs.sp = st.maxSp;
      }
      this.rewards = { exp: 0, gold: 0, levelUps: [] };
    }
  }

  /** 当前可选弱点展示用。 */
  static ELEM_KEYS = ELEM_KEYS;
}

/** 便捷构造。 */
export function createBattle(state, enemyIds, opts = {}) {
  return new Battle(state, enemyIds, opts);
}
