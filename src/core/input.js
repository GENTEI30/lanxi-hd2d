/**
 * 输入：键盘（WASD / 方向键 / E / Space / Enter / Esc / 数字键）→ 抽象动作。
 * 每帧由主循环调用 endFrame() 清空边沿触发集合。
 */
const KEYMAP = {
  up: ['KeyW', 'ArrowUp'],
  down: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  confirm: ['KeyE', 'Space', 'Enter', 'KeyJ'],
  cancel: ['Escape', 'KeyX', 'Backspace'],
  menu: ['Escape', 'Tab', 'KeyM'],
  boost: ['ShiftLeft', 'ShiftRight', 'KeyQ'],
  debug: ['Backquote'],
};

const CODE_TO_ACTIONS = new Map();
for (const [act, codes] of Object.entries(KEYMAP)) {
  for (const c of codes) {
    if (!CODE_TO_ACTIONS.has(c)) CODE_TO_ACTIONS.set(c, []);
    CODE_TO_ACTIONS.get(c).push(act);
  }
}

const PREVENT = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab']);

export class Input {
  constructor() {
    this.codes = new Set();      // 当前按住的物理键
    this.codePressed = new Set();// 本帧新按下
    this.codeReleased = new Set();
    this.onAny = null;           // 用于唤醒音频上下文
    this.enabled = true;
    this._onDown = (e) => {
      if (PREVENT.has(e.code)) e.preventDefault();
      if (this.onAny) this.onAny();
      if (e.repeat) return;
      if (!this.codes.has(e.code)) this.codePressed.add(e.code);
      this.codes.add(e.code);
    };
    this._onUp = (e) => {
      if (this.codes.has(e.code)) this.codeReleased.add(e.code);
      this.codes.delete(e.code);
    };
    this._onBlur = () => { this.codes.clear(); };
    window.addEventListener('keydown', this._onDown, { passive: false });
    window.addEventListener('keyup', this._onUp);
    window.addEventListener('blur', this._onBlur);
  }

  _codes(action) { return KEYMAP[action] || []; }

  held(action) {
    for (const c of this._codes(action)) if (this.codes.has(c)) return true;
    return false;
  }
  pressed(action) {
    for (const c of this._codes(action)) if (this.codePressed.has(c)) return true;
    return false;
  }
  released(action) {
    for (const c of this._codes(action)) if (this.codeReleased.has(c)) return true;
    return false;
  }
  /** 任意按下（用于"按任意键开始"）。 */
  anyPressed() { return this.codePressed.size > 0; }
  /** 数字键 1..9（本帧）。 */
  digit() {
    for (const c of this.codePressed) {
      if (c.startsWith('Digit')) {
        const n = Number(c.slice(5));
        if (n >= 1 && n <= 9) return n;
      }
      if (c.startsWith('Numpad')) {
        const n = Number(c.slice(6));
        if (n >= 1 && n <= 9) return n;
      }
    }
    return 0;
  }
  /** 方向轴 [-1,1]（按住状态）。 */
  axis() {
    let x = 0, y = 0;
    if (this.held('left')) x -= 1;
    if (this.held('right')) x += 1;
    if (this.held('up')) y -= 1;
    if (this.held('down')) y += 1;
    return [x, y];
  }
  /** 导航方向（本帧边沿），用于菜单；同时兼容按住连发在菜单里不需要。 */
  nav() {
    if (this.pressed('up')) return 'up';
    if (this.pressed('down')) return 'down';
    if (this.pressed('left')) return 'left';
    if (this.pressed('right')) return 'right';
    return '';
  }
  endFrame() {
    this.codePressed.clear();
    this.codeReleased.clear();
  }
}
