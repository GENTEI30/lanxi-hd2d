/**
 * 资产加载器：读取 public/assets/manifest.json，加载全部精灵表 / 贴图 / 牌匾，
 * 并按需创建运行时文字贴图与程序贴图。所有贴图按 manifest 键名寻址，游戏逻辑与模型只认键名。
 */
import { createTexture } from './core/gl.js';
import { drawLabel, radialCanvas } from './core/text.js';

const REPEAT_CATS = new Set(['ground', 'cliff', 'wall', 'wood', 'roof', 'deco']);
const LINEAR_CATS = new Set(['fx', 'label']);

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`图片加载失败：${src}`));
    img.src = src;
  });
}

export class Assets {
  constructor(gl) {
    this.gl = gl;
    this.manifest = { spritesheets: {}, textures: {}, signs: {}, art: {} };
    this.tex = new Map();
    this.urls = new Map();      // 键 → 图片地址（工程版为相对路径，单文件版为内联 data URL）
    this.base = './assets/';
    this.missing = new Set();
    this.labelCount = 0;
  }

  /**
   * 加载清单与全部图片。
   * - 工程模式（npm start）：`fetch('./assets/manifest.json')` 再逐张取图。
   * - 单文件发行版（dist/lanxi-hd2d.html，可直接双击以 file:// 打开）：清单与图片以
   *   `window.__ASSET_BUNDLE__ = { manifest, files: { 'generated/hero_run.png': 'data:image/png;base64,…' } }`
   *   内联，不发任何网络请求（file:// 下 fetch 受 CORS 限制，读不到本地文件）。
   */
  async load(base = './assets/') {
    this.base = base.endsWith('/') ? base : `${base}/`;
    const bundle = (typeof window !== 'undefined' && window.__ASSET_BUNDLE__) || null;
    let man;
    if (bundle && bundle.manifest) {
      man = bundle.manifest;
    } else {
      const res = await fetch(`${this.base}manifest.json`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`manifest.json 加载失败：HTTP ${res.status}`);
      man = await res.json();
    }
    this.manifest = man;
    const files = (bundle && bundle.files) || null;
    const jobs = [];
    for (const [k, v] of Object.entries(man.spritesheets || {})) jobs.push([k, v.src, { kind: 'sheet', ...v }]);
    for (const [k, v] of Object.entries(man.textures || {})) jobs.push([k, v.src, { kind: 'tex', ...v }]);
    for (const [k, v] of Object.entries(man.signs || {})) jobs.push([k, v.src, { kind: 'sign', ...v }]);
    for (const [k, v] of Object.entries(man.art || {})) jobs.push([k, v.src, { kind: 'art', ...v }]);
    await Promise.all(jobs.map(async ([key, src, meta]) => {
      const url = (files && (files[src] || files[this.base + src])) || (this.base + src);
      const img = await loadImage(url);
      this.registerImage(key, img, meta);
      this.urls.set(key, url);
    }));
    // 常用程序贴图（无需再进 manifest）
    this.ensureRadial('_dot', 32, [255, 255, 255], 0.0, 1.6);
    this.ensureRadial('_soft', 64, [255, 255, 255], 0.0, 1.0);
  }

  registerImage(key, source, meta = {}) {
    const gl = this.gl;
    const cat = meta.category || meta.kind || '';
    const wrap = meta.wrap === 'repeat' || REPEAT_CATS.has(cat) || key === 'water_noise' || key === 'foam_strip' ? 'repeat' : 'clamp';
    const filter = LINEAR_CATS.has(cat) ? 'linear' : 'nearest';
    const t = createTexture(gl, source, { wrap, filter });
    t.key = key; t.meta = meta; t.w = source.width; t.h = source.height; t.source = source;
    this.tex.set(key, t);
    return t;
  }

  /** 林下落叶地毯（程序化贴图，同名只生成一次）。 */
  ensureLeafCarpet(kind = 'red') {
    const key = `_carpet_${kind}`;
    if (this.tex.has(key)) return key;
    const pals = {
      red: ['#c0432c', '#dd6430', '#f0903a', '#a5352a', '#f3b34c', '#8f2f28'],
      gold: ['#e6b53a', '#f5d062', '#d79a2c', '#c9a23a', '#f7de8c', '#b98a2a'],
      pink: ['#f0a2b2', '#f8c4ce', '#e98a9e', '#fbd8de', '#e2788e', '#f6b6c4'],
      autumn: ['#c0432c', '#e6b53a', '#dd6430', '#f0903a', '#f5d062', '#a5352a'],
    };
    const pal = pals[kind] || pals.red;
    const S = 160;
    const cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const g = cv.getContext('2d');
    let s = Math.floor(({ red: 11, gold: 23, pink: 37, autumn: 53 }[kind] || 11));
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    for (let i = 0; i < 190; i++) {
      const a = rnd() * Math.PI * 2, d = Math.pow(rnd(), 0.62) * S * 0.46;
      const x = S / 2 + Math.cos(a) * d, y = S / 2 + Math.sin(a) * d;
      const sz = 2.2 + rnd() * 3.4;
      g.save();
      g.translate(x, y);
      g.rotate(rnd() * Math.PI * 2);
      g.globalAlpha = 0.55 + rnd() * 0.4;
      g.fillStyle = pal[Math.floor(rnd() * pal.length)];
      g.beginPath();
      g.ellipse(0, 0, sz, sz * (0.42 + rnd() * 0.2), 0, 0, Math.PI * 2);
      g.fill();
      g.globalAlpha = 0.35;
      g.strokeStyle = 'rgba(60,24,16,0.8)';
      g.lineWidth = 0.8;
      g.beginPath(); g.moveTo(-sz, 0); g.lineTo(sz, 0); g.stroke();
      g.restore();
    }
    // 边缘径向淡出，避免贴片出现方形边界
    g.globalCompositeOperation = 'destination-in';
    const grd = g.createRadialGradient(S / 2, S / 2, S * 0.24, S / 2, S / 2, S * 0.5);
    grd.addColorStop(0, 'rgba(0,0,0,1)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, S, S);
    g.globalCompositeOperation = 'source-over';
    this.registerImage(key, cv, { kind: 'fx', category: 'fx' });
    return key;
  }

  ensureRadial(key, size, rgb, inner, power) {
    if (this.tex.has(key)) return key;
    const c = radialCanvas(size, rgb, inner, power);
    this.registerImage(key, c, { kind: 'fx', category: 'fx' });
    return key;
  }

  /** 运行时文字贴图：同名 key 只生成一次。 */
  texKey(key, text, opts = {}) {
    if (this.tex.has(key)) return key;
    const c = drawLabel(text, opts);
    this.registerImage(key, c, { kind: 'label', category: 'label', text });
    this.labelCount++;
    return key;
  }

  has(key) { return this.tex.has(key); }
  /** 浏览器可直接引用的图片地址（供 DOM 立绘 / 背景图使用）；工程版与单文件版都可用。 */
  url(key) { return this.urls.get(key) || ''; }
  get(key) {
    const t = this.tex.get(key);
    if (t) return t;
    if (!this.missing.has(key)) {
      this.missing.add(key);
      console.warn(`[assets] 缺少贴图键：${key}`);
    }
    // 回退：洋红棋盘占位
    const k = '_missing';
    if (!this.tex.has(k)) {
      const cv = document.createElement('canvas'); cv.width = cv.height = 16;
      const g = cv.getContext('2d');
      for (let y = 0; y < 16; y += 8) for (let x = 0; x < 16; x += 8) { g.fillStyle = ((x + y) / 8) % 2 ? '#ff00cc' : '#221122'; g.fillRect(x, y, 8, 8); }
      this.registerImage(k, cv, {});
    }
    return this.tex.get(k);
  }

  meta(key) { const t = this.tex.get(key); return (t && t.meta) || (this.manifest.textures && this.manifest.textures[key]) || this.manifest.spritesheets[key] || this.manifest.signs[key] || {}; }
  sheet(key) { return this.manifest.spritesheets[key]; }
  size(key) {
    const m = this.meta(key);
    const w = m.pixelWidth || m.frameWidth || 64, h = m.pixelHeight || m.frameHeight || 64;
    return { w, h, worldWidth: m.worldWidth || 1, worldHeight: (m.worldWidth || 1) * h / w };
  }
  /** 取精灵表的 UV 子矩形 [u0,v0,u1,v1]。dirIndex 为行号，frame 为列号。 */
  frameUV(sheetKey, row, frame) {
    const s = this.sheet(sheetKey) || { cols: 1, rows: 1 };
    const c = ((frame % s.cols) + s.cols) % s.cols;
    const r = ((row % s.rows) + s.rows) % s.rows;
    return [c / s.cols, r / s.rows, (c + 1) / s.cols, (r + 1) / s.rows];
  }
}
