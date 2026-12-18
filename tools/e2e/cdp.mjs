/**
 * 零依赖 Chrome DevTools Protocol 客户端（Node 22 原生）。
 *
 * 传输：`--remote-debugging-pipe`（fd 3 写 / fd 4 读，JSON + \0 分隔），不占用任何 TCP 端口，
 * 因此在本机回环被限制的环境里也能驱动无头 Chrome / Edge。
 * 静态资源：通过 Fetch 域拦截 `http://lanxi.local/*`，直接从本地工程目录读盘回填（含 MIME），
 * 无需另起 HTTP 服务器 —— ES Modules、fetch(manifest)、图片、CSS 全部照常工作。
 *
 * 公开 API：CDP.launch({ width, height, root, exe }) → init() → goto(url) / eval(expr) /
 * key(name) / hold(name, ms) / screenshot(file) / waitFor(expr) / close()
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean);

export function findBrowser() {
  for (const p of CANDIDATES) { try { if (fs.existsSync(p)) return p; } catch { /* next */ } }
  return null;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const HOST = 'lanxi.local';
export const BASE_URL = `http://${HOST}/`;
const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.ttf': 'font/ttf', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav',
  '.txt': 'text/plain; charset=utf-8', '.md': 'text/markdown; charset=utf-8',
};

const KEYS = {
  E: { code: 'KeyE', key: 'e', vk: 69, text: 'e' },
  W: { code: 'KeyW', key: 'w', vk: 87, text: 'w' },
  A: { code: 'KeyA', key: 'a', vk: 65, text: 'a' },
  S: { code: 'KeyS', key: 's', vk: 83, text: 's' },
  D: { code: 'KeyD', key: 'd', vk: 68, text: 'd' },
  M: { code: 'KeyM', key: 'm', vk: 77, text: 'm' },
  Q: { code: 'KeyQ', key: 'q', vk: 81, text: 'q' },
  X: { code: 'KeyX', key: 'x', vk: 88, text: 'x' },
  up: { code: 'ArrowUp', key: 'ArrowUp', vk: 38 },
  down: { code: 'ArrowDown', key: 'ArrowDown', vk: 40 },
  left: { code: 'ArrowLeft', key: 'ArrowLeft', vk: 37 },
  right: { code: 'ArrowRight', key: 'ArrowRight', vk: 39 },
  space: { code: 'Space', key: ' ', vk: 32, text: ' ' },
  enter: { code: 'Enter', key: 'Enter', vk: 13, text: '\r' },
  esc: { code: 'Escape', key: 'Escape', vk: 27 },
  tab: { code: 'Tab', key: 'Tab', vk: 9 },
  1: { code: 'Digit1', key: '1', vk: 49, text: '1' },
  2: { code: 'Digit2', key: '2', vk: 50, text: '2' },
  3: { code: 'Digit3', key: '3', vk: 51, text: '3' },
  4: { code: 'Digit4', key: '4', vk: 52, text: '4' },
  5: { code: 'Digit5', key: '5', vk: 53, text: '5' },
};

export class CDP {
  constructor(child, root) {
    this.child = child;
    this.root = root;
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
    this.closed = false;
    this.sessionId = null;
    this.errors = [];
    this.consoleLogs = [];
    this._buf = Buffer.alloc(0);
    this._w = child.stdio[3];
    this._r = child.stdio[4];
    if (!this._w || !this._r) throw new Error('调试管道未建立（需要 --remote-debugging-pipe 与 fd3/fd4）');
    this._r.on('data', (chunk) => this._onData(chunk));
    this._r.on('close', () => { this.closed = true; });
    this._w.on('error', () => { /* 管道断开时忽略写入错误 */ });
    this.child.on('exit', () => { this.closed = true; for (const p of this.pending.values()) p.reject(new Error('浏览器进程已退出')); this.pending.clear(); });
  }

  /**
   * 启动无头浏览器。gpu=true（默认）优先用本机 GPU（ANGLE D3D11），实测 120fps；
   * 若机器无可用 GPU，传 gpu=false 退回 SwiftShader 软件渲染（约 7fps，仅用于无显卡环境）。
   */
  static async launch({ width = 1280, height = 720, exe = null, extraArgs = [], root = null, gpu = true } = {}) {
    const bin = exe || findBrowser();
    if (!bin) throw new Error('未找到 Chrome / Edge 可执行文件');
    const rendererArgs = gpu
      ? ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--enable-gpu-rasterization']
      : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'];
    const args = [
      '--remote-debugging-pipe',
      `--window-size=${width},${height}`, '--hide-scrollbars', '--mute-audio',
      '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-extensions',
      '--disable-popup-blocking', '--disable-background-networking', '--disable-sync', '--disable-translate',
      '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding',
      '--autoplay-policy=no-user-gesture-required', '--force-device-scale-factor=1',
      ...rendererArgs,
      '--disable-features=Translate,BackForwardCache,CalculateNativeWinOcclusion',
      '--user-data-dir=' + path.join(fs.mkdtempSync(path.join(process.env.TEMP || process.env.TMPDIR || '/tmp', 'lanxi-e2e-')), 'profile'),
      ...extraArgs, 'about:blank',
    ];
    const child = spawn(bin, args, { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], windowsHide: true });
    const cdp = new CDP(child, path.resolve(root || DEFAULT_ROOT));
    // 浏览器级会话：新建页面 → 附加（flatten），后续命令都带 sessionId
    const { targetId } = await cdp.sendRaw('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.sendRaw('Target.attachToTarget', { targetId, flatten: true });
    cdp.sessionId = sessionId;
    cdp._installStaticServer();
    return cdp;
  }

  _onData(chunk) {
    this._buf = Buffer.concat([this._buf, chunk]);
    let idx;
    while ((idx = this._buf.indexOf(0)) !== -1) {
      const raw = this._buf.subarray(0, idx).toString('utf8');
      this._buf = this._buf.subarray(idx + 1);
      let msg; try { msg = JSON.parse(raw); } catch { continue; }
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id); this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.message || 'CDP error'} ${msg.error.data || ''}`)); else resolve(msg.result);
      } else if (msg.method) {
        const arr = this.listeners.get(msg.method);
        if (arr) for (const fn of arr) { try { fn(msg.params, msg.sessionId); } catch (e) { this.errors.push(`[handler ${msg.method}] ${e.message}`); } }
      }
    }
  }

  sendRaw(method, params = {}, sessionId = undefined) {
    if (this.closed) return Promise.reject(new Error('CDP 已关闭'));
    const id = ++this.id;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      try { this._w.write(JSON.stringify(payload) + '\0'); } catch (e) { this.pending.delete(id); reject(e); }
    });
  }
  send(method, params = {}) { return this.sendRaw(method, params, this.sessionId); }
  on(method, fn) { if (!this.listeners.has(method)) this.listeners.set(method, []); this.listeners.get(method).push(fn); }

  /** 把 http://lanxi.local/* 映射到本地工程目录，经 Fetch 域直接回填响应。 */
  _installStaticServer() {
    this.on('Fetch.requestPaused', (p) => {
      if (!p || !p.requestId) return;
      const url = (p.request && p.request.url) || '';
      let u; try { u = new URL(url); } catch { u = null; }
      if (!u || u.hostname !== HOST) {
        this.sendRaw('Fetch.failRequest', { requestId: p.requestId, errorReason: 'BlockedByClient' }, this.sessionId).catch(() => {});
        return;
      }
      let rel = decodeURIComponent(u.pathname);
      if (rel === '/' || rel === '') rel = '/index.html';
      // 解析顺序与 tools/serve.mjs 一致：工程根 → public/
      let file = path.resolve(this.root, '.' + rel);
      const pubRoot = path.join(this.root, 'public');
      const bad = () => !file.startsWith(this.root) || !fs.existsSync(file) || fs.statSync(file).isDirectory();
      if (bad()) {
        const alt = path.resolve(pubRoot, '.' + rel);
        if (alt.startsWith(pubRoot) && fs.existsSync(alt) && !fs.statSync(alt).isDirectory()) file = alt;
      }
      if (bad()) {
        this.sendRaw('Fetch.fulfillRequest', {
          requestId: p.requestId, responseCode: 404,
          responseHeaders: [{ name: 'Content-Type', value: 'text/plain; charset=utf-8' }, { name: 'Cache-Control', value: 'no-store' }],
          body: Buffer.from('404 Not Found: ' + rel, 'utf8').toString('base64'),
        }, this.sessionId).catch(() => {});
        return;
      }
      const ext = path.extname(file).toLowerCase();
      const body = fs.readFileSync(file).toString('base64');
      this.sendRaw('Fetch.fulfillRequest', {
        requestId: p.requestId, responseCode: 200,
        responseHeaders: [
          { name: 'Content-Type', value: MIME[ext] || 'application/octet-stream' },
          { name: 'Cache-Control', value: 'no-store' },
          { name: 'Access-Control-Allow-Origin', value: '*' },
        ],
        body,
      }, this.sessionId).catch(() => {});
    });
  }

  async init({ width = 1280, height = 720, net = true } = {}) {
    await this.send('Page.enable');
    await this.send('Runtime.enable');
    await this.send('Log.enable');
    await this.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    // net=false 用于验证「单文件发行版」（file:// 直接打开）：不启用 Fetch 拦截，避免误伤 file 请求
    if (net) await this.send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
    this.on('Runtime.exceptionThrown', (p) => {
      const d = p.exceptionDetails || {};
      const desc = d.exception && d.exception.description ? d.exception.description : '';
      this.errors.push(`[exception] ${d.text || ''} ${desc}`.trim());
    });
    this.on('Runtime.consoleAPICalled', (p) => {
      const text = (p.args || []).map((a) => (a.value !== undefined ? String(a.value) : a.description || a.type)).join(' ');
      this.consoleLogs.push(`[${p.type}] ${text}`);
      if (p.type === 'error') this.errors.push(`[console.error] ${text}`);
      if (p.type === 'warning' && /缺少贴图|shader|WebGL|GL_INVALID/i.test(text)) this.errors.push(`[console.warn] ${text}`);
    });
    this.on('Log.entryAdded', (p) => {
      const e = p.entry || {};
      if (e.level === 'error') this.errors.push(`[log] ${e.text} ${e.url || ''}`.trim());
    });
  }

  async goto(url = BASE_URL, opts = {}) {
    if (typeof opts === 'number') opts = { timeout: opts };
    const waitExpr = opts.waitExpr || 'window.__game && window.__game.ready === true';
    const timeout = opts.timeout || 45000;
    await this.send('Page.navigate', { url });
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      const ok = await this.eval(waitExpr).catch(() => false);
      if (ok) return true;
      await sleep(200);
    }
    const st = await this.eval(`({ href: location.href, boot: (document.getElementById('boot-tip') || {}).textContent || '', cls: (document.getElementById('boot-screen') || {}).className || '', html: document.body ? document.body.innerText.slice(0,200) : '' })`).catch(() => null);
    throw new Error(`页面未在 ${timeout}ms 内就绪：${JSON.stringify(st)} 错误：${this.errors.join(' | ')}`);
  }

  async eval(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) {
      const d = r.exceptionDetails;
      throw new Error(`求值失败：${d.text || ''} ${d.exception && d.exception.description ? d.exception.description : ''}`);
    }
    return r.result ? r.result.value : undefined;
  }

  async key(name, { hold = 0, repeat = 1, gap = 45 } = {}) {
    const k = KEYS[name]; if (!k) throw new Error(`未知按键：${name}`);
    for (let i = 0; i < repeat; i++) {
      const base = { code: k.code, key: k.key, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk };
      if (k.text !== undefined) await this.send('Input.dispatchKeyEvent', { type: 'keyDown', text: k.text, unmodifiedText: k.text, ...base });
      else await this.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base });
      if (hold > 0) await sleep(hold);
      await this.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
      if (gap > 0) await sleep(gap);
    }
  }
  /** 长按（keyDown → 等待 → keyUp），用于真实移动。 */
  async hold(name, ms) {
    const k = KEYS[name]; if (!k) throw new Error(`未知按键：${name}`);
    const base = { code: k.code, key: k.key, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk };
    if (k.text !== undefined) await this.send('Input.dispatchKeyEvent', { type: 'keyDown', text: k.text, unmodifiedText: k.text, ...base });
    else await this.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base });
    await sleep(ms);
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
  }
  async click(x, y, button = 'left') {
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, clickCount: 1 });
    await sleep(30);
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, clickCount: 1 });
  }

  async screenshot(file) {
    const r = await this.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
    return file;
  }

  async waitFor(expr, timeout = 12000, interval = 100) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      try { if (await this.eval(expr)) return true; } catch { /* retry */ }
      await sleep(interval);
    }
    return false;
  }

  async close() {
    try { await Promise.race([this.sendRaw('Browser.close', {}), sleep(800)]); } catch { /* ignore */ }
    await sleep(150);
    try { this.child.kill(); } catch { /* ignore */ }
    await sleep(250);
    try { this._w.end(); this._r.destroy(); } catch { /* ignore */ }
  }
}
