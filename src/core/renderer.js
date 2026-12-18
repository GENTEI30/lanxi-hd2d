/**
 * HD-2D 渲染器（WebGL2）：
 *  - 静态网格：地表 / 台地 / 建筑 / 道具 / 桥（按贴图分桶，一次上传常驻 GPU）
 *  - 水面：每水体一个带岸线距离场的网格
 *  - 动态批次：植被与贴片（cutout）、阴影与雾（decal，预乘）、辉光与火焰（additive）
 *  - 后期：bright → blur×2 → composite（泛光、移轴、分离色调、暗角、颗粒、淡入淡出）
 *  - 正交式斜俯相机（yaw=0，固定俯角），平滑跟随目标
 */
import { createProgram, createTarget, resizeTarget } from './gl.js';
import * as S from './shaders.js';
import { mat4, mat4Perspective, mat4LookAt, clamp, damp } from './math.js';

/** 光照 / 调色预设：warm=岚溪村（暖秋黄昏），cool=雾隐山径（冷雾清晨）。 */
export const PRESETS = {
  warm: {
    sunDir: [-0.46, 0.7, 0.46],
    sunColor: [1.22, 0.93, 0.66],
    skyAmb: [0.36, 0.42, 0.52],
    groundAmb: [0.3, 0.24, 0.2],
    fogColor: [0.78, 0.66, 0.52],
    fogDensity: 0.0092,
    tint: [1.03, 0.995, 0.94],
    spriteLight: [1.02, 0.95, 0.86],
    waterTint: [1, 1, 1],
    exposure: 1.06,
    contrast: 1.07,
    saturation: 1.1,
    bloomStrength: 0.46,
    bloomThreshold: 0.62,
    bloomKnee: 0.22,
    vignette: 0.72,
    grain: 0.026,
    tiltAmount: 0.8,
    tiltFocus: 0.46,
    tiltBand: 0.13,
    lift: [0.0, 0.0, 0.008],
    gain: [1.0, 1.0, 1.0],
    shadowTint: [-0.018, 0.0, 0.032],
    highlightTint: [0.03, 0.018, 0.0],
    clear: [0.72, 0.62, 0.5],
    lightScale: 1.0,
  },
  cool: {
    sunDir: [-0.52, 0.64, 0.42],
    sunColor: [1.04, 0.95, 0.82],
    skyAmb: [0.34, 0.4, 0.47],
    groundAmb: [0.22, 0.24, 0.27],
    fogColor: [0.6, 0.67, 0.72],
    fogDensity: 0.022,
    tint: [0.96, 0.99, 1.03],
    spriteLight: [0.86, 0.9, 0.96],
    waterTint: [0.96, 1.02, 1.06],
    exposure: 1.04,
    contrast: 1.06,
    saturation: 1.0,
    bloomStrength: 0.52,
    bloomThreshold: 0.56,
    bloomKnee: 0.24,
    vignette: 0.78,
    grain: 0.03,
    tiltAmount: 0.86,
    tiltFocus: 0.45,
    tiltBand: 0.115,
    lift: [0.0, 0.004, 0.012],
    gain: [1.0, 1.0, 1.0],
    shadowTint: [-0.012, 0.012, 0.036],
    highlightTint: [0.012, 0.018, 0.012],
    clear: [0.58, 0.64, 0.7],
    lightScale: 1.08,
  },
  graybox: {
    sunDir: [-0.46, 0.7, 0.46],
    sunColor: [1, 1, 1],
    skyAmb: [0.4, 0.4, 0.4],
    groundAmb: [0.3, 0.3, 0.3],
    fogColor: [0.62, 0.66, 0.72],
    fogDensity: 0.008,
    tint: [1, 1, 1],
    spriteLight: [0.95, 0.95, 0.95],
    waterTint: [1, 1, 1],
    exposure: 1.0,
    contrast: 1.0,
    saturation: 0.0,
    bloomStrength: 0.0,
    bloomThreshold: 2.0,
    bloomKnee: 0.1,
    vignette: 1.0,
    grain: 0.0,
    tiltAmount: 0.3,
    tiltFocus: 0.46,
    tiltBand: 0.16,
    lift: [0, 0, 0],
    gain: [1, 1, 1],
    shadowTint: [0, 0, 0],
    highlightTint: [0, 0, 0],
    clear: [0.62, 0.66, 0.72],
    lightScale: 0.8,
  },
};

const VIEW = { fov: 30 * Math.PI / 180, dist: 26, pitch: 0.6, near: 0.5, far: 130, lead: 1.3, lift: 1.5 };

function f32(a, b, c, d) { return new Float32Array(a); }
void f32;

export class Renderer {
  constructor(gl, canvas, assets) {
    this.gl = gl;
    this.canvas = canvas;
    this.assets = assets;
    this.programs = {
      lit: createProgram(gl, S.LIT_VS, S.LIT_FS, 'lit'),
      water: createProgram(gl, S.WATER_VS, S.WATER_FS, 'water'),
      cutout: createProgram(gl, S.CUTOUT_VS, S.CUTOUT_FS, 'cutout'),
      quad: createProgram(gl, S.QUAD_VS, S.QUAD_FS, 'quad'),
      bright: createProgram(gl, S.FS_VS, S.BRIGHT_FS, 'bright'),
      blur: createProgram(gl, S.FS_VS, S.BLUR_FS, 'blur'),
      copy: createProgram(gl, S.FS_VS, S.COPY_FS, 'copy'),
      composite: createProgram(gl, S.FS_VS, S.COMPOSITE_FS, 'composite'),
    };
    this.fsVao = gl.createVertexArray();
    this.dynVao = gl.createVertexArray();
    this.dynBufs = new Map();
    this.staticDraws = [];
    this.waterDraws = [];
    this.scene = null;

    // 渲染目标（尺寸在 resize 时确定）
    this.sceneRT = createTarget(gl, 2, 2, { depth: true });
    this.bloomA = createTarget(gl, 2, 2);
    this.bloomB = createTarget(gl, 2, 2);
    this.tiltA = createTarget(gl, 2, 2);
    this.tiltB = createTarget(gl, 2, 2);
    this.width = 2; this.height = 2; this.dpr = 1;

    // 相机
    this.proj = mat4();
    this.view = mat4();
    this.viewProj = mat4();
    this.camPos = [0, 20, 26];
    this.camFocus = [0, 1.5, 0];
    this.camGoal = [0, 1.5, 0];
    this.camYaw = 0;
    this.shake = 0; this.shakeAmp = 0;

    // 调色 / 光照
    this.presetName = 'warm';
    this.preset = { ...PRESETS.warm };
    this.graybox = false;
    this.fade = 0;          // 0=正常，1=全黑
    this.flash = 0;         // 白闪（0..1）
    this.flashColor = [1, 0.96, 0.86];
    this.exposureMul = 1;
    this.overrideFocus = null;

    // 点光源缓存
    this._lPos = new Float32Array(12 * 4);
    this._lCol = new Float32Array(12 * 3);
    this._order = [];
    this.lightCount = 0;
    this.stats = { draws: 0, items: 0, batches: 0, lights: 0, tris: 0 };

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.CULL_FACE);
    gl.clearColor(0.1, 0.1, 0.1, 1);
  }

  // -------------------------------------------------------------------------
  // 尺寸 / 目标
  // -------------------------------------------------------------------------
  resize(cssW, cssH, dpr = 1) {
    const gl = this.gl;
    const w = Math.max(2, Math.round(cssW * dpr));
    const h = Math.max(2, Math.round(cssH * dpr));
    if (w === this.width && h === this.height) return;
    this.width = w; this.height = h; this.dpr = dpr;
    this.canvas.width = w; this.canvas.height = h;
    resizeTarget(gl, this.sceneRT, w, h, { depth: true });
    const bw = Math.max(2, Math.floor(w / 2)), bh = Math.max(2, Math.floor(h / 2));
    resizeTarget(gl, this.bloomA, bw, bh);
    resizeTarget(gl, this.bloomB, bw, bh);
    resizeTarget(gl, this.tiltA, bw, bh);
    resizeTarget(gl, this.tiltB, bw, bh);
    const aspect = w / h;
    mat4Perspective(this.proj, VIEW.fov, aspect, VIEW.near, VIEW.far);
  }

  // -------------------------------------------------------------------------
  // 场景上传
  // -------------------------------------------------------------------------
  setScene(scene) {
    const gl = this.gl;
    this.scene = scene;
    // 清理旧资源
    for (const d of this.staticDraws) { gl.deleteVertexArray(d.vao); gl.deleteBuffer(d.vbo); }
    for (const d of this.waterDraws) { gl.deleteVertexArray(d.vao); gl.deleteBuffer(d.vbo); gl.deleteBuffer(d.ibo); }
    this.staticDraws = []; this.waterDraws = [];

    for (const m of scene.meshes || []) {
      const n = m.count;
      if (!n) continue;
      const data = new Float32Array(n * 12);
      const { positions: P, normals: N, uvs: U, colors: C } = m;
      for (let i = 0; i < n; i++) {
        const o = i * 12;
        data[o] = P[i * 3]; data[o + 1] = P[i * 3 + 1]; data[o + 2] = P[i * 3 + 2];
        data[o + 3] = N[i * 3]; data[o + 4] = N[i * 3 + 1]; data[o + 5] = N[i * 3 + 2];
        data[o + 6] = U[i * 2]; data[o + 7] = U[i * 2 + 1];
        data[o + 8] = C[i * 4]; data[o + 9] = C[i * 4 + 1]; data[o + 10] = C[i * 4 + 2]; data[o + 11] = C[i * 4 + 3];
      }
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 48, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 48, 12);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 48, 24);
      gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 48, 32);
      gl.bindVertexArray(null);
      this.staticDraws.push({ vao, vbo, count: n, texKey: m.tex, tris: Math.floor(n / 3) });
    }

    for (const w of scene.water || []) {
      if (!w.count) continue;
      const n = w.pos.length / 3;
      const data = new Float32Array(n * 6);
      for (let i = 0; i < n; i++) {
        const o = i * 6;
        data[o] = w.pos[i * 3]; data[o + 1] = w.pos[i * 3 + 1]; data[o + 2] = w.pos[i * 3 + 2];
        data[o + 3] = w.uv[i * 2]; data[o + 4] = w.uv[i * 2 + 1];
        data[o + 5] = w.shore[i];
      }
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 24, 12);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 24, 20);
      const ibo = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, w.idx, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      this.waterDraws.push({ vao, vbo, ibo, count: w.count, uniforms: w.uniforms, id: w.id });
    }
  }

  // -------------------------------------------------------------------------
  // 预设 / 灰盒 / 相机
  // -------------------------------------------------------------------------
  setPreset(name, overrides = null) {
    if (typeof name === 'object' && name) { this.presetName = 'custom'; this.preset = { ...this.preset, ...name }; return; }
    if (!PRESETS[name]) return;
    this.presetName = name;
    this.preset = { ...PRESETS[name], ...(overrides || {}) };
  }

  setGraybox(on) { this.graybox = !!on; }
  toggleGraybox() { this.graybox = !this.graybox; return this.graybox; }

  setFade(v) { this.fade = clamp(v, 0, 1); }
  setFlash(v, color = null) { this.flash = clamp(v, 0, 1); if (color) this.flashColor = color; }
  addShake(amp = 0.25) { this.shakeAmp = Math.min(0.9, this.shakeAmp + amp); }

  /** 设置相机跟随目标（角色脚底位置）。snap=true 时立即到位。 */
  setCameraTarget(x, y, z, snap = false) {
    this.camGoal[0] = x; this.camGoal[1] = y + VIEW.lift; this.camGoal[2] = z - VIEW.lead;
    if (snap) { this.camFocus[0] = this.camGoal[0]; this.camFocus[1] = this.camGoal[1]; this.camFocus[2] = this.camGoal[2]; this._applyCamera(0); }
  }
  /** 直接指定相机注视点（过场 / 战斗 / 调试）。 */
  setFocusOverride(p, snap = false) {
    if (!p) { this.overrideFocus = null; return; }
    this.overrideFocus = [p[0], p[1], p[2]];
    if (snap) { this.camFocus[0] = p[0]; this.camFocus[1] = p[1]; this.camFocus[2] = p[2]; this.camGoal[0] = p[0]; this.camGoal[1] = p[1]; this.camGoal[2] = p[2]; this._applyCamera(0); }
  }

  _applyCamera(dt) {
    const f = this.camFocus, g = this.overrideFocus || this.camGoal;
    if (dt > 0) {
      f[0] = damp(f[0], g[0], 7.5, dt);
      f[1] = damp(f[1], g[1], 5.0, dt);
      f[2] = damp(f[2], g[2], 7.5, dt);
    }
    const d = VIEW.dist, p = VIEW.pitch, cy = Math.cos(this.camYaw), sy = Math.sin(this.camYaw);
    let sx = 0, syy = 0;
    if (this.shakeAmp > 0.001) {
      const t = this._shakeT || 0;
      sx = Math.sin(t * 51.3) * this.shakeAmp * 0.22;
      syy = Math.sin(t * 43.7 + 1.3) * this.shakeAmp * 0.18;
    }
    const eye = [f[0] + (sy * Math.cos(p) * d) + sx, f[1] + Math.sin(p) * d + syy, f[2] + (cy * Math.cos(p) * d)];
    this.camPos = eye;
    mat4LookAt(this.view, eye, f, [0, 1, 0]);
  }

  // -------------------------------------------------------------------------
  // 每帧
  // -------------------------------------------------------------------------
  /**
   * @param {number} time 累计时间（秒）
   * @param {number} dt   帧间隔（秒）
   * @param {{cutout:QuadBatch, decal:QuadBatch, add:QuadBatch}} batches 已由 Effects 填充的动态批次
   * @param {Float32Array} lightLevels Effects 计算的点光闪烁强度
   */
  render(time, dt, batches, lightLevels) {
    const gl = this.gl, scene = this.scene;
    if (!scene) return;
    const preset = this.preset;
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);

    // ---- 相机 ----
    if (this.shakeAmp > 0.001) { this._shakeT = (this._shakeT || 0) + dt; this.shakeAmp = Math.max(0, this.shakeAmp - dt * 1.8); }
    this._applyCamera(dt);
    const cam = this.camPos, focus = this.camFocus;

    // ---- 点光源：按到相机目标距离取最近 12 盏 ----
    const fx = scene.fx;
    const lights = fx.lights || [];
    const order = this._order;
    order.length = lights.length;
    for (let i = 0; i < lights.length; i++) order[i] = i;
    order.sort((a, b) => {
      const A = lights[a], B = lights[b];
      const da = (A.x - focus[0]) ** 2 + (A.z - focus[2]) ** 2 - A.r * A.r * 0.25;
      const db = (B.x - focus[0]) ** 2 + (B.z - focus[2]) ** 2 - B.r * B.r * 0.25;
      return da - db;
    });
    const lc = Math.min(12, order.length);
    for (let k = 0; k < lc; k++) {
      const L = lights[order[k]];
      const lvl = (lightLevels ? lightLevels[order[k]] : L.intensity) * (preset.lightScale || 1);
      this._lPos[k * 4] = L.x; this._lPos[k * 4 + 1] = L.y; this._lPos[k * 4 + 2] = L.z; this._lPos[k * 4 + 3] = L.r;
      this._lCol[k * 3] = L.color[0] * lvl; this._lCol[k * 3 + 1] = L.color[1] * lvl; this._lCol[k * 3 + 2] = L.color[2] * lvl;
    }
    this.lightCount = lc;

    // ---- 向场景 FBO 渲染 ----
    const W = this.width, H = this.height;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneRT.fbo);
    gl.viewport(0, 0, W, H);
    const clear = preset.clear || [0.1, 0.1, 0.1];
    gl.clearColor(clear[0], clear[1], clear[2], 1);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const stats = this.stats; stats.draws = 0; stats.items = 0; stats.batches = 0; stats.tris = 0;

    // 1) 不透明静态网格
    {
      const p = this.programs.lit;
      gl.useProgram(p.program);
      this._global(p, cam);
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      gl.uniform1i(p.u.uTex, 0);
      gl.activeTexture(gl.TEXTURE0);
      for (const d of this.staticDraws) {
        gl.bindVertexArray(d.vao);
        gl.bindTexture(gl.TEXTURE_2D, this.assets.get(d.texKey).tex);
        gl.drawArrays(gl.TRIANGLES, 0, d.count);
        stats.draws++; stats.tris += d.tris;
      }
    }

    // 2) 植被与贴片（cutout：静态 items + 动态批次）
    {
      const p = this.programs.cutout;
      gl.useProgram(p.program);
      this._global(p, cam);
      gl.uniform3fv(p.u.uSpriteLight, preset.spriteLight);
      gl.uniform1i(p.u.uTex, 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      if (batches && batches.cutout) {
        this._pushItems(batches.cutout, scene, time, focus, preset);
        this._drawBatch(p, batches.cutout, 'cutout');
      }
    }

    // 3) 水面
    if (this.waterDraws.length) {
      const p = this.programs.water;
      gl.useProgram(p.program);
      this._global(p, cam);
      gl.uniform1i(p.u.uTex, 0);
      gl.uniform1i(p.u.uNoise, 1);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.assets.get('water_noise').tex);
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.uniform1f(p.u.uTime, time);
      for (const d of this.waterDraws) {
        const u = d.uniforms;
        gl.uniform3fv(p.u.uDeep, u.deep);
        gl.uniform3fv(p.u.uShallow, u.shallow);
        gl.uniform3fv(p.u.uFoam, u.foam);
        gl.uniform2fv(p.u.uFlow, u.flow);
        gl.uniform1f(p.u.uSpeed, u.speed);
        gl.uniform1f(p.u.uGlint, u.glint);
        gl.bindVertexArray(d.vao);
        gl.drawElements(gl.TRIANGLES, d.count, gl.UNSIGNED_INT, 0);
        stats.draws++;
      }
      gl.activeTexture(gl.TEXTURE0);
    }

    // 4) 预乘贴片（阴影 / 落叶 / 烟 / 雾）
    {
      const p = this.programs.quad;
      gl.useProgram(p.program);
      this._global(p, cam);
      gl.uniform1i(p.u.uTex, 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      if (batches && batches.decal) {
        this._pushDecals(batches.decal, scene);
        gl.uniform1f(p.u.uAdditive, 0);
        this._drawBatch(p, batches.decal, 'decal');
      }
      // 5) 加色（辉光 / 火焰 / 萤火）
      if (batches && batches.add) {
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.uniform1f(p.u.uAdditive, 1);
        this._drawBatch(p, batches.add, 'add');
      }
    }

    gl.bindVertexArray(null);
    gl.depthMask(true);

    // ---- 后处理 ----
    this._post(time);
  }

  // -------------------------------------------------------------------------
  // 动态内容装配
  // -------------------------------------------------------------------------
  _pushItems(cutout, scene, time, focus, preset) {
    const items = scene.fx.items || [];
    const cx = focus[0], cz = focus[2];
    let n = 0;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (Math.abs(it.x - cx) > 34 || Math.abs(it.z - cz) > 30) continue;
      const hw = it.w * 0.5;
      const sw = it.sway ? Math.sin(time * 1.65 + it.x * 0.85 + it.z * 0.62) * it.sway * 0.075 * it.h : 0;
      const sw2 = sw * 0.45;
      const t = it.tint || [1, 1, 1];
      const col = [t[0], t[1], t[2], it.em || 0];
      const x = it.x, y = it.y, z = it.z, h = it.h;
      cutout.quad(it.tex, [x - hw, y, z], [x + hw, y, z], [x + hw + sw, y + h, z], [x - hw + sw, y + h, z], [0, 0, 1, 1], col);
      n++;
    }
    this.stats.items = n;
  }

  _pushDecals(decal, scene) {
    const decals = scene.fx.decals || [];
    for (let i = 0; i < decals.length; i++) {
      const d = decals[i];
      const c = d.color || [1, 1, 1, 0.5];
      if (d.flat !== false) decal.ground(d.tex, d.x, d.y, d.z, d.sx, d.sy, c, d.rot || 0);
      else decal.billboard(d.tex, d.x, d.y, d.z, d.sx, d.sy, [0, 0, 1, 1], c);
    }
  }

  _bufFor(key, bytes) {
    let b = this.dynBufs.get(key);
    if (!b) { b = { buf: this.gl.createBuffer(), cap: 0 }; this.dynBufs.set(key, b); }
    if (b.cap < bytes) {
      const gl = this.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, b.buf);
      gl.bufferData(gl.ARRAY_BUFFER, Math.max(bytes, 1024), gl.DYNAMIC_DRAW);
      b.cap = Math.max(bytes, 1024);
    }
    return b.buf;
  }

  _drawBatch(p, batch, _mode) {
    const gl = this.gl;
    batch.forEach((g, vcount, len) => {
      const bytes = len * 4;
      const buf = this._bufFor(g.texKey, bytes);
      gl.bindVertexArray(this.dynVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, g.array, 0, len);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 36, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 36, 12);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 36, 20);
      gl.bindTexture(gl.TEXTURE_2D, this.assets.get(g.texKey).tex);
      gl.drawArrays(gl.TRIANGLES, 0, vcount);
      this.stats.draws++; this.stats.batches++;
    });
  }

  // -------------------------------------------------------------------------
  // Uniform 组
  // -------------------------------------------------------------------------
  _global(p, cam) {
    const gl = this.gl, u = p.u, pr = this.preset;
    gl.uniformMatrix4fv(u.uProj, false, this.proj);
    gl.uniformMatrix4fv(u.uView, false, this.view);
    if (u.uCamPos) gl.uniform3fv(u.uCamPos, cam);
    if (u.uSunDir) gl.uniform3fv(u.uSunDir, pr.sunDir);
    if (u.uSunColor) gl.uniform3fv(u.uSunColor, pr.sunColor);
    if (u.uSkyAmb) gl.uniform3fv(u.uSkyAmb, pr.skyAmb);
    if (u.uGroundAmb) gl.uniform3fv(u.uGroundAmb, pr.groundAmb);
    if (u.uFogColor) gl.uniform3fv(u.uFogColor, pr.fogColor);
    if (u.uFogDensity) gl.uniform1f(u.uFogDensity, pr.fogDensity);
    if (u.uTint) gl.uniform3fv(u.uTint, pr.tint);
    if (u.uGraybox) gl.uniform1f(u.uGraybox, this.graybox ? 1 : 0);
    if (u.uLights) gl.uniform4fv(u.uLights, this._lPos);
    if (u.uLightCol) gl.uniform3fv(u.uLightCol, this._lCol);
    if (u.uLightCount) gl.uniform1i(u.uLightCount, this.lightCount);
  }

  // -------------------------------------------------------------------------
  // 后处理链
  // -------------------------------------------------------------------------
  _fsPass(prog, target, setup) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbo : null);
    gl.viewport(0, 0, target ? target.w : this.width, target ? target.h : this.height);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.useProgram(prog.program);
    setup(prog.u);
    gl.bindVertexArray(this.fsVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  _bindTex(unit, tex) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
  }

  _post(time) {
    const gl = this.gl, pr = this.preset, P = this.programs;
    const W = this.width, H = this.height, bw = this.bloomA.w, bh = this.bloomA.h;
    const sceneTex = this.sceneRT.tex;
    const gray = this.graybox || pr.bloomStrength <= 0.001;

    // 泛光：阈值提取 → 两轮可分离高斯
    if (!gray) {
      this._fsPass(P.bright, this.bloomA, (u) => {
        this._bindTex(0, sceneTex);
        gl.uniform1i(u.uSrc, 0);
        gl.uniform2f(u.uTexel, 1 / W, 1 / H);
        gl.uniform1f(u.uThreshold, pr.bloomThreshold);
        gl.uniform1f(u.uKnee, pr.bloomKnee);
      });
      let src = this.bloomA, dst = this.bloomB;
      for (let it = 0; it < 2; it++) {
        const rad = it === 0 ? 1.0 : 2.1;
        this._fsPass(P.blur, dst, (u) => {
          this._bindTex(0, src.tex); gl.uniform1i(u.uSrc, 0);
          gl.uniform2f(u.uDir, rad / bw, 0);
        });
        this._fsPass(P.blur, src, (u) => {
          this._bindTex(0, dst.tex); gl.uniform1i(u.uSrc, 0);
          gl.uniform2f(u.uDir, 0, rad / bh);
        });
      }
      // 移轴模糊底图：降采样 + 一次可分离模糊
      this._fsPass(P.copy, this.tiltA, (u) => { this._bindTex(0, sceneTex); gl.uniform1i(u.uSrc, 0); });
      this._fsPass(P.blur, this.tiltB, (u) => { this._bindTex(0, this.tiltA.tex); gl.uniform1i(u.uSrc, 0); gl.uniform2f(u.uDir, 1.9 / bw, 0); });
      this._fsPass(P.blur, this.tiltA, (u) => { this._bindTex(0, this.tiltB.tex); gl.uniform1i(u.uSrc, 0); gl.uniform2f(u.uDir, 0, 1.9 / bh); });
    }

    // 合成到默认帧缓冲
    this._fsPass(P.composite, null, (u) => {
      this._bindTex(0, sceneTex); gl.uniform1i(u.uScene, 0);
      this._bindTex(1, this.bloomA.tex); gl.uniform1i(u.uBloom, 1);
      this._bindTex(2, this.tiltA.tex); gl.uniform1i(u.uTilt, 2);
      gl.uniform2f(u.uRes, W, H);
      gl.uniform1f(u.uTime, time);
      gl.uniform1f(u.uBloomStrength, gray ? 0 : pr.bloomStrength);
      gl.uniform1f(u.uExposure, pr.exposure * this.exposureMul);
      gl.uniform1f(u.uSaturation, pr.saturation);
      gl.uniform1f(u.uContrast, pr.contrast);
      gl.uniform1f(u.uVignette, pr.vignette);
      gl.uniform1f(u.uGrain, pr.grain);
      gl.uniform1f(u.uTiltAmount, pr.tiltAmount);
      gl.uniform1f(u.uTiltFocus, pr.tiltFocus);
      gl.uniform1f(u.uTiltBand, pr.tiltBand);
      gl.uniform3fv(u.uLift, pr.lift);
      gl.uniform3fv(u.uGain, pr.gain);
      gl.uniform3fv(u.uShadowTint, pr.shadowTint);
      gl.uniform3fv(u.uHighlightTint, pr.highlightTint);
      gl.uniform1f(u.uFade, this.fade);
      gl.uniform1f(u.uGraybox, this.graybox ? 1 : 0);
      gl.uniform1f(u.uFlash, this.flash);
      gl.uniform3fv(u.uFlashColor, this.flashColor);
    });
    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0);
  }
}
