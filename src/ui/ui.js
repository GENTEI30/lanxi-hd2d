/**
 * 通用界面（DOM）：HUD、小地图、区域横幅、提示、浮动消息、对话框、标题、暂停、结局。
 * 只负责呈现与菜单索引；输入由 main 每帧轮询后调用 update(input)。
 */
import { CHARACTERS, ITEMS, KEY_ITEMS, objectiveFor, ENDING_CREDITS, ELEMENTS } from '../game/story.js';
import { statsFor } from '../game/story.js';
import { getSurface, getHeight } from '../data/maps/helpers.js';

const $ = (sel, root = document) => root.querySelector(sel);
const fmtTime = (sec) => {
  sec = Math.max(0, Math.floor(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

const TITLE_ITEMS = (hasSave) => [
  ...(hasSave ? [{ id: 'continue', label: '继续旅程', sub: '从上次存档处启程' }] : []),
  { id: 'new', label: '新的旅程', sub: hasSave ? '从头开始（覆盖现有存档）' : '从岚溪村的黄昏开始' },
  { id: 'help', label: '操作说明', sub: '按键与战斗规则' },
];

const PAUSE_ITEMS = [
  { id: 'resume', label: '继续旅程', sub: '回到岚溪村的风里' },
  { id: 'save', label: '保存进度', sub: '写入本地存档' },
  { id: 'help', label: '操作说明', sub: '按键与战斗规则' },
  { id: 'title', label: '返回标题', sub: '当前进度将回到最近一次存档' },
];

const HELP_HTML = `
<div class="help-grid">
  <div class="help-col">
    <h4>探索</h4>
    <p><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> / 方向键　移动</p>
    <p><kbd>E</kbd> / <kbd>空格</kbd> / <kbd>Enter</kbd>　交谈 · 调查 · 确认</p>
    <p><kbd>Esc</kbd>　暂停菜单（存档 / 说明 / 回标题）</p>
    <p><kbd>M</kbd>　静音切换</p>
    <p><kbd>&#96;</kbd>　灰盒模式（地形与模型校验视图）</p>
  </div>
  <div class="help-col">
    <h4>战斗 · 八方旅人式</h4>
    <p><b>BP 强化</b>：每回合结束 +1（上限 5）。在指令界面按 <kbd>←</kbd><kbd>→</kbd> 调整强化（最多 3）：普通攻击每点强化多 1 段命中；技能效果随强化提升。</p>
    <p><b>弱点与护盾</b>：用敌人畏惧的属性命中，每次削 1 点护盾；护盾归零即<b>破防</b>——敌人停止行动并跳过下一回合，期间受伤加重。</p>
    <p><b>形态变化</b>：首领进入新形态后弱点与护盾会全部改变，留意提示。</p>
    <p>数字键 <kbd>1</kbd>–<kbd>5</kbd> 可快速选择指令；<kbd>X</kbd> / <kbd>Esc</kbd> 返回上一层。</p>
  </div>
</div>`;

export class UI {
  constructor() {
    this.root = $('#ui');
    this.root.innerHTML = /* html */ `
      <div id="hud" class="hidden">
        <div class="hud-left">
          <div class="hud-area"><span class="hud-chapter"></span><span class="hud-map"></span></div>
          <div class="hud-quest">
            <span class="q-tag">当前目标</span>
            <b class="q-title"></b>
            <p class="q-text"></p>
          </div>
        </div>
        <div class="hud-right">
          <div class="hud-party"></div>
          <div class="hud-meta"><span class="hud-gold"></span><span class="hud-time"></span></div>
        </div>
        <div class="hud-map-wrap">
          <canvas id="minimap" width="352" height="264"></canvas>
          <span class="mm-label"></span>
        </div>
        <div class="hud-hint"><kbd>E</kbd> 交互　<kbd>Esc</kbd> 菜单</div>
      </div>
      <div id="hud-prompt" class="hidden"><kbd>E</kbd><span></span></div>
      <div id="hud-toasts"></div>
      <div id="area-banner" class="hidden"><span class="ab-chapter"></span><strong class="ab-title"></strong><span class="ab-sub"></span></div>
      <div id="dialogue" class="hidden">
        <div class="dlg-box">
          <div class="dlg-who"><span class="dlg-chip"></span><b></b></div>
          <p class="dlg-text"></p>
          <span class="dlg-next">▼</span>
        </div>
      </div>
      <div id="title" class="hidden"></div>
      <div id="pause" class="hidden"></div>
      <div id="ending" class="hidden"></div>
      <div id="fade-layer"></div>
    `;
    this.hud = $('#hud', this.root);
    this.promptEl = $('#hud-prompt', this.root);
    this.toastsEl = $('#hud-toasts', this.root);
    this.bannerEl = $('#area-banner', this.root);
    this.dialogueEl = $('#dialogue', this.root);
    this.titleEl = $('#title', this.root);
    this.pauseEl = $('#pause', this.root);
    this.endingEl = $('#ending', this.root);
    this.mm = $('#minimap', this.root);
    this.mmCtx = this.mm.getContext('2d');

    // 对话状态
    this.dlg = null;       // { lines, idx, typed, chars, total, onEnd, actDone }
    // 标题 / 暂停 菜单
    this.titleIndex = 0; this.titleHasSave = false; this.titleMode = 'menu';
    this.pauseIndex = 0; this.pauseOpen = false;
    this._bannerTimer = 0;
    this._lastHudKey = '';
    this._mmT = 0;
  }

  // =========================================================================
  // HUD
  // =========================================================================
  setHudVisible(v) { this.hud.classList.toggle('hidden', !v); if (!v) this.prompt(null); }

  refreshHud(state, info = {}) {
    const key = JSON.stringify([
      state.map, state.gold, state.party, state.flags, state.playtime | 0, info.target ? info.target.label : '',
      state.party.map((id) => { const c = state.chars[id]; return c ? [c.lv, c.hp, c.sp] : null; }),
    ]);
    if (key === this._lastHudKey) return;
    this._lastHudKey = key;
    const obj = objectiveFor(state);
    $('.hud-chapter', this.hud).textContent = info.chapter || '';
    $('.hud-map', this.hud).textContent = info.mapName || '';
    $('.q-title', this.hud).textContent = obj.title;
    $('.q-text', this.hud).textContent = obj.text;
    const partyEl = $('.hud-party', this.hud);
    partyEl.innerHTML = state.party.map((id) => {
      const c = CHARACTERS[id]; const cs = state.chars[id] || { lv: 1, hp: 1, sp: 0 };
      const st = statsFor(id, cs.lv);
      const hpP = Math.max(0, Math.min(1, cs.hp / st.maxHp));
      const spP = Math.max(0, Math.min(1, cs.sp / st.maxSp));
      return `<div class="pc" data-id="${id}">
        <div class="pc-face f-${id}">${c.name[0]}</div>
        <div class="pc-main">
          <div class="pc-row"><b>${c.name}</b><i>${c.role}</i><span class="pc-lv">Lv.${cs.lv}</span></div>
          <div class="bar hp"><span style="width:${(hpP * 100).toFixed(1)}%"></span><em>${cs.hp}/${st.maxHp}</em></div>
          <div class="bar sp"><span style="width:${(spP * 100).toFixed(1)}%"></span><em>${cs.sp}/${st.maxSp}</em></div>
        </div>
      </div>`;
    }).join('');
    $('.hud-gold', this.hud).textContent = `叶币 ${state.gold || 0}`;
    $('.hud-time', this.hud).textContent = fmtTime(state.playtime || 0);
  }

  prompt(label) {
    if (!label) { this.promptEl.classList.add('hidden'); return; }
    this.promptEl.classList.remove('hidden');
    const span = this.promptEl.querySelector('span');
    if (span.textContent !== label) span.textContent = label;
  }

  toast(text, kind = 'info') {
    const d = document.createElement('div');
    d.className = `toast toast-${kind}`;
    d.textContent = text;
    this.toastsEl.appendChild(d);
    while (this.toastsEl.children.length > 4) this.toastsEl.firstChild.remove();
    setTimeout(() => d.classList.add('out'), 3000);
    setTimeout(() => d.remove(), 3600);
  }

  /** 清空当前浮动提示（切场景 / 进战斗时避免遗留）。 */
  clearToasts() { this.toastsEl.innerHTML = ''; }

  banner(chapter, title, sub) {
    const el = this.bannerEl;
    $('.ab-chapter', el).textContent = chapter || '';
    $('.ab-title', el).textContent = title || '';
    $('.ab-sub', el).textContent = sub || '';
    el.classList.remove('hidden');
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
    clearTimeout(this._bannerTimer);
    this._bannerTimer = setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.classList.add('hidden'), 700); }, 3200);
  }

  // =========================================================================
  // 小地图
  // =========================================================================
  drawMinimap(map, state, presentNpcs, target, time) {
    const g = this.mmCtx, W = this.mm.width, H = this.mm.height;
    const pad = 10;
    const sc = Math.min((W - pad * 2) / map.width, (H - pad * 2) / map.height);
    const ox = (W - map.width * sc) / 2, oz = (H - map.height * sc) / 2;
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(18,22,26,0.0)';
    g.fillRect(0, 0, W, H);
    const COL = {
      grass: '#5d7d4c', path: '#c3a67a', stone: '#a8a191', plaza: '#b3a58c', field: '#b89c55',
      tallgrass: '#476d3f', sand: '#d2bd8f', water: '#3f7f9c', cliff: '#3b444e', void: '#1b2026',
      stairs: '#d0c2a6', bridge: '#b98d59',
    };
    for (let z = 0; z < map.height; z++) {
      for (let x = 0; x < map.width; x++) {
        const s = getSurface(map, x, z);
        g.fillStyle = COL[s] || '#5a6a55';
        const h = getHeight(map, x, z);
        const px = ox + x * sc, pz = oz + z * sc;
        g.fillRect(px, pz, Math.ceil(sc), Math.ceil(sc));
        // 高度明暗（层级越高越亮）
        const lift = (h + 1) * 0.055;
        if (lift > 0.01) { g.fillStyle = `rgba(255,240,200,${Math.min(0.32, lift)})`; g.fillRect(px, pz, Math.ceil(sc), Math.ceil(sc)); }
        if (h < 0 && s !== 'water') { g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(px, pz, Math.ceil(sc), Math.ceil(sc)); }
      }
    }
    // 建筑
    for (const b of map.buildings || []) {
      const r = b.footprint || [b.x - 1, b.z - 1, b.x + 1, b.z + 1];
      g.fillStyle = b.type === 'shrine' || b.type === 'altar' ? '#d8894a' : 'rgba(178,74,54,0.9)';
      g.fillRect(ox + r[0] * sc, oz + r[1] * sc, (r[2] - r[0] + 1) * sc, (r[3] - r[1] + 1) * sc);
    }
    // 未开启宝箱
    for (const it of map.interactables || []) {
      if (it.type !== 'chest' || state.flags[`chest_${it.id}`]) continue;
      g.fillStyle = '#ffd86b';
      g.fillRect(ox + (it.x / 2) * sc - 2.5, oz + (it.z / 2) * sc - 2.5, 5, 5);
    }
    // 出口
    for (const t of map.triggers || []) {
      if (t.type !== 'exit') continue;
      g.fillStyle = 'rgba(140,222,255,0.85)';
      const [x0, z0, x1, z1] = t.rect;
      g.fillRect(ox + (x0 / 2) * sc, oz + (z0 / 2) * sc, ((x1 - x0) / 2) * sc, ((z1 - z0) / 2) * sc);
    }
    // NPC
    for (const n of map.npcs || []) {
      if (presentNpcs && !presentNpcs.has(n.id)) continue;
      g.beginPath(); g.arc(ox + (n.x / 2) * sc, oz + (n.z / 2) * sc, 3.2, 0, Math.PI * 2);
      g.fillStyle = '#7fe3ff'; g.fill();
      g.lineWidth = 1.2; g.strokeStyle = 'rgba(10,20,26,0.9)'; g.stroke();
    }
    // 玩家
    const p = state.player;
    const px = ox + (p.x / 2) * sc, pz = oz + (p.z / 2) * sc;
    const pulse = 1 + Math.sin(time * 4) * 0.18;
    g.beginPath(); g.arc(px, pz, 7.5 * pulse, 0, Math.PI * 2);
    g.strokeStyle = 'rgba(255,214,120,0.55)'; g.lineWidth = 2; g.stroke();
    g.beginPath(); g.arc(px, pz, 4.2, 0, Math.PI * 2);
    g.fillStyle = '#ffe08a'; g.fill();
    g.lineWidth = 1.6; g.strokeStyle = '#3a2410'; g.stroke();
    if (target) {
      const tx = ox + (target.ref.x / 2) * sc, tz = oz + (target.ref.z / 2) * sc;
      g.beginPath(); g.arc(tx, tz, 5 + Math.sin(time * 6) * 1.4, 0, Math.PI * 2);
      g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 1.6; g.stroke();
    }
    const lab = $('.mm-label', this.hud);
    if (lab && lab.textContent !== map.name) lab.textContent = map.name;
  }

  // =========================================================================
  // 对话
  // =========================================================================
  /** 开始一段对话。dialogue: { lines:[{who,text,act?}], onEnd? } */
  startDialogue(dialogue) {
    if (!dialogue || !dialogue.lines || !dialogue.lines.length) return false;
    this.dlg = { lines: dialogue.lines, idx: 0, shown: 0, total: dialogue.lines[0].text.length, onEnd: dialogue.onEnd || null, done: false, gap: 0 };
    this.dialogueEl.classList.remove('hidden');
    this._renderDialogueLine();
    this._fireLineAct();
    return true;
  }
  get dialogueActive() { return !!this.dlg; }

  _renderDialogueLine() {
    const d = this.dlg; if (!d) return;
    const line = d.lines[d.idx];
    const box = $('.dlg-box', this.dialogueEl);
    box.classList.toggle('narration', !line.who);
    $('.dlg-who b', this.dialogueEl).textContent = line.who || '旁白';
    const chip = $('.dlg-chip', this.dialogueEl);
    chip.textContent = line.who ? line.who[0] : '卷';
    chip.dataset.who = line.who || '_';
    d.total = [...line.text].length;
    d.shown = 0;
    $('.dlg-text', this.dialogueEl).textContent = '';
    this.dialogueEl.classList.remove('ready');
  }

  _fireLineAct() {
    const d = this.dlg; if (!d) return;
    const line = d.lines[d.idx];
    if (line && typeof line.act === 'function' && !line._fired) { line._fired = true; line.act(); }
  }

  /** 每帧推进；返回 'done' 表示本帧刚结束对话。 */
  updateDialogue(dt, input, audio) {
    const d = this.dlg; if (!d) return '';
    // 打字机
    if (d.shown < d.total) {
      const prev = Math.floor(d.shown);
      d.shown = Math.min(d.total, d.shown + dt * 34);
      const now = Math.floor(d.shown);
      if (now !== prev) {
        const chars = [...d.lines[d.idx].text];
        $('.dlg-text', this.dialogueEl).textContent = chars.slice(0, now).join('');
        if (audio && prev % 2 === 0) audio.play('text');
      }
      if (d.shown >= d.total) { $('.dlg-text', this.dialogueEl).textContent = d.lines[d.idx].text; this.dialogueEl.classList.add('ready'); }
    }
    if (input.pressed('confirm') || input.pressed('cancel')) {
      if (d.shown < d.total) {
        d.shown = d.total;
        $('.dlg-text', this.dialogueEl).textContent = d.lines[d.idx].text;
        this.dialogueEl.classList.add('ready');
        if (audio) audio.play('text');
      } else {
        d.idx++;
        if (audio) audio.play('confirm');
        if (d.idx >= d.lines.length) {
          const onEnd = d.onEnd;
          this.dlg = null;
          this.dialogueEl.classList.add('hidden');
          if (onEnd) onEnd();
          return 'done';
        }
        this._renderDialogueLine();
        this._fireLineAct();
      }
    }
    return '';
  }

  // =========================================================================
  // 标题
  // =========================================================================
  showTitle(hasSave, lead) {
    this.titleHasSave = !!hasSave;
    this.titleIndex = 0;
    this.titleMode = 'menu';
    const items = TITLE_ITEMS(this.titleHasSave);
    this.titleEl.innerHTML = /* html */ `
      <div class="title-bg"></div>
      <div class="title-wrap">
        <div class="title-kicker">${lead || 'OCTOPATH TRAVELER · 同人序章'}</div>
        <h1 class="title-logo"><span class="tl-main">歧路旅人</span><span class="tl-sub">岚溪纪行</span></h1>
        <p class="title-tagline">圣火将熄之夜，旅人回到了故乡。</p>
        <nav class="title-menu">
          ${items.map((it, i) => `<button class="tm-item${i === 0 ? ' active' : ''}" data-id="${it.id}"><span class="tm-label">${it.label}</span><span class="tm-sub">${it.sub}</span></button>`).join('')}
        </nav>
        <div class="title-foot">W/S 选择　E / Enter 确认　·　建议使用键盘游玩</div>
      </div>
      <div class="title-help hidden">${HELP_HTML}<div class="help-foot"><kbd>E</kbd> / <kbd>Esc</kbd> 返回</div></div>
    `;
    this.titleEl.classList.remove('hidden');
    this.titleEl.querySelectorAll('.tm-item').forEach((b) => {
      b.addEventListener('mouseenter', () => { const idx = [...this.titleEl.querySelectorAll('.tm-item')].indexOf(b); this.titleIndex = idx; this._paintTitle(); });
      b.addEventListener('click', () => { const idx = [...this.titleEl.querySelectorAll('.tm-item')].indexOf(b); this.titleIndex = idx; this._titleChoose = true; });
    });
  }
  hideTitle() { this.titleEl.classList.add('hidden'); this.titleEl.innerHTML = ''; }
  _paintTitle() {
    this.titleEl.querySelectorAll('.tm-item').forEach((b, i) => b.classList.toggle('active', i === this.titleIndex));
  }
  /** 每帧轮询；返回 'new' | 'continue' | 'help' | 'back' | ''。 */
  titleUpdate(input) {
    const items = TITLE_ITEMS(this.titleHasSave);
    if (this.titleMode === 'help') {
      this.titleEl.querySelector('.title-help').classList.remove('hidden');
      this.titleEl.querySelector('.title-wrap').classList.add('hidden');
      if (input.pressed('confirm') || input.pressed('cancel') || this._titleChoose) {
        this._titleChoose = false; this.titleMode = 'menu';
        this.titleEl.querySelector('.title-help').classList.add('hidden');
        this.titleEl.querySelector('.title-wrap').classList.remove('hidden');
        return 'back';
      }
      return '';
    }
    if (input.pressed('up')) { this.titleIndex = (this.titleIndex + items.length - 1) % items.length; this._paintTitle(); }
    if (input.pressed('down')) { this.titleIndex = (this.titleIndex + 1) % items.length; this._paintTitle(); }
    if (input.pressed('confirm') || this._titleChoose) {
      this._titleChoose = false;
      const id = items[this.titleIndex].id;
      if (id === 'help') { this.titleMode = 'help'; return 'help'; }
      return id;
    }
    return '';
  }

  // =========================================================================
  // 暂停 / 帮助
  // =========================================================================
  openPause(state, info = {}, mode = 'menu') {
    this.pauseOpen = true; this.pauseIndex = 0; this._pauseMode = mode; this._pauseChoose = false;
    const obj = objectiveFor(state);
    const items = PAUSE_ITEMS;
    const invRows = Object.entries(state.inventory || {}).filter(([, n]) => n > 0)
      .map(([k, n]) => `<li><b>${ITEMS[k] ? ITEMS[k].name : k}</b><span>×${n}</span></li>`).join('') || '<li class="none">（空）</li>';
    const keyRows = Object.keys(state.keyItems || {}).map((k) => `<li><b>${KEY_ITEMS[k] ? KEY_ITEMS[k].name : k}</b></li>`).join('') || '<li class="none">（空）</li>';
    const partyRows = state.party.map((id) => {
      const c = CHARACTERS[id]; const cs = state.chars[id]; const st = statsFor(id, cs.lv);
      return `<div class="pp-card">
        <div class="pc-face f-${id}">${c.name[0]}</div>
        <div class="pp-info"><b>${c.name}</b><i>${c.title} · Lv.${cs.lv}</i>
        <div class="pp-stats"><span>体力 ${cs.hp}/${st.maxHp}</span><span>技力 ${cs.sp}/${st.maxSp}</span><span>攻击 ${st.atk}</span><span>元素 ${st.elem}</span><span>防御 ${st.def}</span><span>速度 ${st.spd}</span></div>
        <p>${c.bio}</p></div>
      </div>`;
    }).join('');
    this.pauseEl.innerHTML = /* html */ `
      <div class="pause-card">
        <div class="pause-left">
          <div class="pause-head"><span class="pause-kicker">${info.chapter || ''}</span><h2>休整 · ${info.mapName || ''}</h2></div>
          <div class="pause-obj"><span class="q-tag">当前目标</span><b>${obj.title}</b><p>${obj.text}</p></div>
          <nav class="pause-menu">
            ${items.map((it, i) => `<button class="pm-item${i === 0 ? ' active' : ''}" data-id="${it.id}"><span class="tm-label">${it.label}</span><span class="tm-sub">${it.sub}</span></button>`).join('')}
          </nav>
          <div class="pause-foot">叶币 ${state.gold || 0}　·　游戏时间 ${fmtTime(state.playtime || 0)}　·　存档位置：本机浏览器</div>
        </div>
        <div class="pause-right">
          <h3>旅人一行</h3>
          <div class="pause-party">${partyRows}</div>
          <div class="pause-bags">
            <div><h3>行囊</h3><ul>${invRows}</ul></div>
            <div><h3>重要之物</h3><ul>${keyRows}</ul></div>
          </div>
          <div class="pause-stats">战斗 ${state.stats.battles} 场　·　胜利 ${state.stats.wins} 场　·　开箱 ${state.stats.chests} 个</div>
        </div>
      </div>
      <div class="pause-help hidden">${HELP_HTML}<div class="help-foot"><kbd>E</kbd> / <kbd>Esc</kbd> 返回</div></div>
    `;
    this.pauseEl.classList.remove('hidden');
    this.pauseEl.querySelectorAll('.pm-item').forEach((b) => {
      b.addEventListener('mouseenter', () => { this.pauseIndex = [...this.pauseEl.querySelectorAll('.pm-item')].indexOf(b); this._paintPause(); });
      b.addEventListener('click', () => { this.pauseIndex = [...this.pauseEl.querySelectorAll('.pm-item')].indexOf(b); this._pauseChoose = true; });
    });
  }
  _paintPause() {
    this.pauseEl.querySelectorAll('.pm-item').forEach((b, i) => b.classList.toggle('active', i === this.pauseIndex));
  }
  closePause() { this.pauseOpen = false; this.pauseEl.classList.add('hidden'); this.pauseEl.innerHTML = ''; }
  /** 返回 'resume' | 'save' | 'help' | 'title' | 'back' | '' */
  pauseUpdate(input) {
    if (this._pauseMode === 'help') {
      if (input.pressed('confirm') || input.pressed('cancel') || this._pauseChoose) {
        this._pauseChoose = false; this._pauseMode = 'menu';
        this.pauseEl.querySelector('.pause-help').classList.add('hidden');
        this.pauseEl.querySelector('.pause-card').classList.remove('hidden');
        return 'back';
      }
      return '';
    }
    const items = PAUSE_ITEMS;
    if (input.pressed('up')) { this.pauseIndex = (this.pauseIndex + items.length - 1) % items.length; this._paintPause(); }
    if (input.pressed('down')) { this.pauseIndex = (this.pauseIndex + 1) % items.length; this._paintPause(); }
    if (input.pressed('confirm') || this._pauseChoose) {
      this._pauseChoose = false;
      const id = items[this.pauseIndex].id;
      if (id === 'help') {
        this._pauseMode = 'help';
        this.pauseEl.querySelector('.pause-help').classList.remove('hidden');
        this.pauseEl.querySelector('.pause-card').classList.add('hidden');
        return 'help';
      }
      return id;
    }
    if (input.pressed('cancel')) return 'resume';
    return '';
  }

  // =========================================================================
  // 结局
  // =========================================================================
  showEnding(state) {
    const lvRows = state.party.map((id) => {
      const c = CHARACTERS[id]; const cs = state.chars[id]; const st = statsFor(id, cs.lv);
      return `<div class="end-char"><div class="pc-face f-${id}">${c.name[0]}</div><b>${c.name}</b><i>${c.role} · Lv.${cs.lv}</i><span>体力 ${st.maxHp}　攻击 ${st.atk}　元素 ${st.elem}</span></div>`;
    }).join('');
    this.endingEl.innerHTML = /* html */ `
      <div class="ending-card">
        <div class="end-kicker">序章 · 圣火重燃</div>
        <h2 class="end-title">岚溪的灯火，又亮了</h2>
        <div class="end-chars">${lvRows}</div>
        <div class="end-stats">
          <div><b>${state.stats.battles}</b><span>经历战斗</span></div>
          <div><b>${state.stats.wins}</b><span>战斗胜利</span></div>
          <div><b>${state.stats.chests || 0}</b><span>开启宝箱</span></div>
          <div><b>${fmtTime(state.playtime || 0)}</b><span>旅程时长</span></div>
          <div><b>${state.gold || 0}</b><span>叶币</span></div>
        </div>
        <div class="end-credits">${ENDING_CREDITS.map(([a, b]) => `<p><b>${a}</b>${a ? '　' : ''}${b}</p>`).join('')}</div>
        <div class="end-foot">感谢游玩　·　按 <kbd>E</kbd> 返回标题</div>
      </div>
    `;
    this.endingEl.classList.remove('hidden');
  }
  hideEnding() { this.endingEl.classList.add('hidden'); this.endingEl.innerHTML = ''; }
  endingUpdate(input) {
    if (input.pressed('confirm') || input.pressed('cancel')) return 'title';
    return '';
  }

  // =========================================================================
  // 淡入淡出层（DOM 黑幕，用于转场时先遮住 UI 再切场景）
  // =========================================================================
  setFade(v) { const el = $('#fade-layer', this.root); if (el) el.style.opacity = String(Math.max(0, Math.min(1, v))); }

  /** 逐帧更新小地图与 HUD 计时。 */
  tick(world, state, presentNpcs, target, time, info) {
    this.refreshHud(state, info);
    this.drawMinimap(world.map, state, presentNpcs, target, time);
  }
}
