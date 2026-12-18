/**
 * 入口：初始化 WebGL2 / 资产 / 渲染器 / 输入 / 音频 / 界面 / 世界 / 游戏状态机，启动主循环。
 * 调试接口挂在 window.__game（供自动化测试与灰盒校验）。
 */
import { createGL } from './core/gl.js';
import { Assets } from './assets.js';
import { Renderer } from './core/renderer.js';
import { Input } from './core/input.js';
import { QuadBatch } from './world/effects.js';
import { ensureMarkers } from './world/actors.js';
import { GameAudio } from './audio/audio.js';
import { UI } from './ui/ui.js';
import { World } from './game/world.js';
import { Game } from './game/game.js';

const bootEl = document.getElementById('boot-screen');
const tipEl = document.getElementById('boot-tip');
const setTip = (t) => { if (tipEl) tipEl.textContent = t; };

async function main() {
  const canvas = document.getElementById('gl');
  let gl;
  try {
    gl = createGL(canvas);
  } catch (e) {
    setTip(e.message || 'WebGL2 初始化失败');
    if (bootEl) bootEl.classList.add('error');
    throw e;
  }

  const assets = new Assets(gl);
  setTip('正在绘制岚溪的山水与灯火……');
  await assets.load('./assets/');
  ensureMarkers(assets);

  const renderer = new Renderer(gl, canvas, assets);
  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    renderer.resize(window.innerWidth, window.innerHeight, dpr);
  };
  resize();
  window.addEventListener('resize', resize);

  const input = new Input();
  const audio = new GameAudio();
  const unlock = () => audio.unlock();
  window.addEventListener('keydown', unlock, { passive: true });
  window.addEventListener('pointerdown', unlock, { passive: true });

  const ui = new UI();
  const world = new World(assets, renderer);
  setTip('点亮旅人之灯……');
  const game = new Game({ ui, audio, world, renderer, input });
  game.boot();

  const batches = { cutout: new QuadBatch(256), decal: new QuadBatch(128), add: new QuadBatch(128) };

  // 调试 / 灰盒 / 自动化接口
  window.__game = {
    game, world, renderer, assets, audio, ui, input, gl, batches, gameAudio: audio,
    battleView: game.battleView, ready: true, version: '0.1.0',
    setGraybox(v) { renderer.setGraybox(v); return renderer.graybox; },
    toggleGraybox() { return renderer.toggleGraybox(); },
  };

  // 收起启动幕
  if (bootEl) {
    bootEl.classList.add('done');
    setTimeout(() => { if (bootEl.parentNode) bootEl.remove(); }, 900);
  }

  let last = performance.now();
  let time = 0;
  let frames = 0;
  function frame(now) {
    let dt = (now - last) / 1000;
    last = now;
    if (!(dt > 0)) dt = 1 / 60;
    dt = Math.min(dt, 0.05);
    time += dt;
    frames++;
    try {
      game.update(dt, time, input);
      batches.cutout.reset(); batches.decal.reset(); batches.add.reset();
      game.render(time, dt, batches);
    } catch (err) {
      if (!frame._errShown) { frame._errShown = true; console.error('[loop]', err); }
    }
    input.endFrame();
    audio.update();
    if (window.__game) { window.__game.time = time; window.__game.frames = frames; }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

main().catch((e) => {
  console.error(e);
  setTip(`启动失败：${e && e.message ? e.message : e}`);
  if (bootEl) bootEl.classList.add('error');
});
