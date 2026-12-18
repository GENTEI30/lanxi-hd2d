/**
 * 动态特效与动态批次：
 *  - QuadBatch：按贴图分组的动态四边形顶点缓冲（每顶点 pos3 + uv2 + col4）
 *  - Effects：每帧生成辉光、火焰、烟、瀑布、飘叶、萤火、薄雾，并输出点光闪烁强度
 */
import { clamp, mulberry32, smoothstep } from '../core/math.js';
import { groundYAt } from '../data/maps/helpers.js';

const VSTRIDE = 9;

export class QuadBatch {
  constructor(initialQuads = 96) {
    this.initial = initialQuads;
    this.groups = new Map();
    this.total = 0;
  }
  reset() {
    for (const g of this.groups.values()) g.len = 0;
    this.total = 0;
  }
  _grow(g, need) {
    if (need <= g.array.length) return;
    let cap = g.array.length * 2;
    while (cap < need) cap *= 2;
    const arr = new Float32Array(cap);
    arr.set(g.array.subarray(0, g.len));
    g.array = arr;
  }
  /** 直接写入 6 个顶点：每个 [x,y,z,u,v,r,g,b,a]。 */
  raw(tex, verts) {
    let g = this.groups.get(tex);
    if (!g) {
      g = { array: new Float32Array(this.initial * 6 * VSTRIDE), len: 0, texKey: tex };
      this.groups.set(tex, g);
    }
    this._grow(g, g.len + 54);
    const a = g.array;
    let o = g.len;
    for (let i = 0; i < 54; i++) a[o + i] = verts[i];
    g.len = o + 54;
    this.total++;
  }
  /** 通用四边形（p0 左下 → p1 右下 → p2 右上 → p3 左上），uv 为 [u0,v0,u1,v1]。 */
  quad(tex, p0, p1, p2, p3, uv, col) {
    const [u0, v0, u1, v1] = uv;
    const [r, g, b, a] = col;
    const v = [
      p0[0], p0[1], p0[2], u0, v1, r, g, b, a,
      p1[0], p1[1], p1[2], u1, v1, r, g, b, a,
      p2[0], p2[1], p2[2], u1, v0, r, g, b, a,
      p0[0], p0[1], p0[2], u0, v1, r, g, b, a,
      p2[0], p2[1], p2[2], u1, v0, r, g, b, a,
      p3[0], p3[1], p3[2], u0, v0, r, g, b, a,
    ];
    this.raw(tex, v);
  }
  /** 面向 +Z 的直立广告牌（x 中心，y0 底部，z 固定，宽 w 高 h）。 */
  billboard(tex, x, y0, z, w, h, uv, col) {
    const hw = w / 2;
    this.quad(tex, [x - hw, y0, z], [x + hw, y0, z], [x + hw, y0 + h, z], [x - hw, y0 + h, z], uv, col);
  }
  /** 平铺在地面的四边形（中心 x,z；sx × sz；rot 绕 y 轴）。 */
  ground(tex, x, y, z, sx, sz, col, rot = 0) {
    const hx = sx / 2, hz = sz / 2;
    const c = Math.cos(rot), s = Math.sin(rot);
    const pt = (lx, lz) => [x + lx * c - lz * s, y, z + lx * s + lz * c];
    this.quad(tex, pt(-hx, hz), pt(hx, hz), pt(hx, -hz), pt(-hx, -hz), [0, 0, 1, 1], col);
  }
  forEach(fn) {
    for (const g of this.groups.values()) if (g.len > 0) fn(g, g.len / VSTRIDE, g.len);
  }
}

const fract = (v) => v - Math.floor(v);
const hash1 = (n) => fract(Math.sin(n * 127.1 + 311.7) * 43758.5453);

export class Effects {
  constructor(scene, assets) {
    this.scene = scene;
    this.assets = assets;
    this.fx = scene.fx;
    this.particles = [];   // 飘叶 / 烟 / 瀑布水雾
    this.smokeAcc = new Map();
    this.moteAcc = new Map();
    this.fireflies = [];
    this.mist = [];
    this.lightLevels = new Float32Array(this.fx.lights.length);
    this.rng = mulberry32(90210);
    this.initFireflies();
    this.initMist();
    // 预生成飘叶初态，避免开局空白
    for (let i = 0; i < 40; i++) this.spawnMote(0.2 + i * 0.1, true);
  }

  initFireflies() {
    const amb = this.scene.ambient || {};
    const n = amb.fireflies ?? 12;
    const rng = mulberry32(7331);
    for (let i = 0; i < n; i++) {
      this.fireflies.push({
        ax: (rng() - 0.5) * 26, az: (rng() - 0.5) * 20, ay: 0.5 + rng() * 1.6,
        ph: rng() * 6.28, sp: 0.25 + rng() * 0.5, sz: 0.2 + rng() * 0.18, f: 1.6 + rng() * 1.8,
      });
    }
  }

  initMist() {
    const amb = this.scene.ambient || {};
    const amount = amb.mist ?? 0.3;
    const rng = mulberry32(4711);
    const count = Math.round(clamp(amount * 9, 2, 9));
    for (let i = 0; i < count; i++) {
      this.mist.push({ ox: (rng() - 0.5) * 30, oz: (rng() - 0.5) * 22, sp: 0.18 + rng() * 0.22, ph: rng() * 6.28, w: 8 + rng() * 6, h: 3.4 + rng() * 1.8, a: 0.1 + rng() * 0.1, tex: rng() > 0.5 ? 'mist_soft' : 'mist_soft_b' });
    }
  }

  spawnMote(t, initial = false) {
    const list = this.fx.motes || [];
    if (!list.length) return;
    const em = list[Math.floor(this.rng() * list.length) % list.length];
    const a = this.rng() * 6.28, d = Math.sqrt(this.rng()) * em.r;
    const x = em.x + Math.cos(a) * d, z = em.z + Math.sin(a) * d * 0.9;
    const gy = groundYAt(this.scene.map, x, z);
    const y = initial ? gy + 0.3 + this.rng() * (em.top - 1) : gy + em.top * (0.75 + this.rng() * 0.3);
    const tex = em.kind === 'petal' ? 'particle_petal' : em.kind === 'leaf_gold' ? 'particle_leaf_gold' : 'particle_leaf';
    this.particles.push({
      type: 'mote', tex, x, y, z, gy,
      vy: -(0.55 + this.rng() * 0.5), vx: (this.rng() - 0.5) * 0.5, vz: 0.25 + this.rng() * 0.4,
      ph: this.rng() * 6.28, amp: 0.35 + this.rng() * 0.5, size: 0.15 + this.rng() * 0.1,
      life: 9 + this.rng() * 6, age: 0, rot: 0,
      tint: em.kind === 'leaf_gold' ? [1.15, 1.05, 0.8] : em.kind === 'petal' ? [1.15, 0.9, 0.95] : [1.1, 0.85, 0.72],
    });
  }

  /** 每帧生成全部动态特效。 */
  update(dt, time, camTarget, cutout, decal, add) {
    dt = Math.min(dt, 0.05);
    const assets = this.assets, fx = this.fx, map = this.scene.map;
    const cx = camTarget[0], cz = camTarget[2];

    // ---- 点光闪烁强度 ----
    for (let i = 0; i < fx.lights.length; i++) {
      const L = fx.lights[i];
      const n = Math.sin(time * 7.1 + i * 1.7) * 0.55 + Math.sin(time * 13.3 + i * 0.9) * 0.3 + Math.sin(time * 3.1 + i * 0.4) * 0.25;
      this.lightLevels[i] = L.intensity * (1 + (L.flicker || 0) * n);
    }

    // ---- 辉光 ----
    for (const g of fx.glows) {
      if (Math.abs(g.x - cx) > 34 || Math.abs(g.z - cz) > 32) continue;
      const n = Math.sin(time * 6.3 + g.x * 3.1 + g.z * 1.3) * 0.6 + Math.sin(time * 11.9 + g.x * 1.7) * 0.4;
      const k = g.intensity * (1 + (g.flicker || 0) * n);
      const s = g.size;
      const c = g.color;
      add.billboard(g.tex || 'glow_radial', g.x, g.y - s / 2, g.z, s, s, [0, 0, 1, 1], [c[0], c[1], c[2], k]);
    }

    // ---- 火焰（序列帧） ----
    for (const f of fx.flames) {
      if (Math.abs(f.x - cx) > 34 || Math.abs(f.z - cz) > 32) continue;
      const fr = Math.floor(time * (f.rate || 9) + (f.phase || 0) * 4 + f.x * 0.7) & 3;
      const u0 = fr / 4, u1 = (fr + 1) / 4;
      const w = f.size * 0.78, h = f.size * 1.32 * (f.stretch || 1);
      const c = f.color, k = f.intensity;
      add.billboard('flame_sheet', f.x, f.y, f.z + 0.02, w, h, [u0, 0, u1, 1], [c[0], c[1], c[2], k]);
      // 第二层稍小、错帧，增加火舌层次
      const fr2 = (fr + 2) & 3;
      add.billboard('flame_sheet', f.x + w * 0.1, f.y + 0.02, f.z + 0.04, w * 0.62, h * 0.72, [fr2 / 4, 0, (fr2 + 1) / 4, 1], [c[0] * 1.05, c[1] * 1.05, c[2], k * 0.75]);
    }

    // ---- 烟 / 水雾 / 飘叶 粒子 ----
    // 烟发射器
    (fx.smokes || []).forEach((s, si) => {
      if (Math.abs(s.x - cx) > 36 || Math.abs(s.z - cz) > 34) return;
      const acc = (this.smokeAcc.get(si) || (s.phase || 0)) + dt * s.rate;
      let n = Math.floor(acc);
      this.smokeAcc.set(si, acc - n);
      n = Math.min(n, 3);
      for (let k = 0; k < n; k++) {
        const sp = s.spread ?? 0.15;
        this.particles.push({
          type: 'smoke', tex: 'smoke_sheet', x: s.x + (this.rng() - 0.5) * sp * 2, y: s.y + (this.rng() - 0.5) * 0.2, z: s.z + (this.rng() - 0.5) * sp * 2,
          vx: (this.rng() - 0.3) * (s.drift ?? 0.3), vy: (s.rise ?? 0.9) * (0.75 + this.rng() * 0.5), vz: (this.rng() - 0.5) * 0.25,
          size: (s.size ?? 1) * (0.55 + this.rng() * 0.35), grow: (s.size ?? 1) * (0.5 + this.rng() * 0.4),
          life: (s.life ?? 4) * (0.8 + this.rng() * 0.4), age: 0, color: s.color || [0.55, 0.55, 0.6], alpha: s.alpha ?? 0.35, ph: this.rng() * 6.28,
        });
      }
    });
    // 飘叶发射器
    const moteRate = (fx.motes || []).reduce((a, m) => a + m.rate, 0);
    if (moteRate > 0) {
      const acc = (this.moteAcc.get('all') || 0) + dt * moteRate * 0.75;
      let n = Math.floor(acc);
      this.moteAcc.set('all', acc - n);
      n = Math.min(n, 2);
      for (let k = 0; k < n; k++) if (this.particles.length < 260) this.spawnMote(time);
    }

    // 更新粒子
    const parts = this.particles;
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.age += dt;
      if (p.type === 'mote') {
        p.y += p.vy * dt;
        p.x += (p.vx + Math.sin(time * 1.7 + p.ph) * p.amp) * dt;
        p.z += p.vz * dt;
        if (p.age > p.life || p.y < p.gy + 0.06) { parts.splice(i, 1); continue; }
        if (Math.abs(p.x - cx) > 30 || Math.abs(p.z - cz) > 26) { parts.splice(i, 1); continue; }
        const sway = Math.sin(time * 2.1 + p.ph) * 0.12;
        cutout.billboard(p.tex, p.x + sway, p.y, p.z, p.size, p.size, [0, 0, 1, 1], [p.tint[0], p.tint[1], p.tint[2], 0.28]);
      } else if (p.type === 'smoke') {
        const t = p.age / p.life;
        if (t >= 1) { parts.splice(i, 1); continue; }
        p.x += (p.vx + Math.sin(time * 0.8 + p.ph) * 0.12) * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        const size = p.size + p.grow * t * 2.0;
        const a = p.alpha * smoothstep(0, 0.18, t) * (1 - smoothstep(0.45, 1, t));
        const fr = Math.floor((p.age * 2.4 + p.ph) % 4);
        decal.billboard('smoke_sheet', p.x, p.y - size / 2, p.z, size, size, [fr / 4, 0, (fr + 1) / 4, 1], [p.color[0], p.color[1], p.color[2], a]);
      }
    }

    // ---- 瀑布 ----
    for (const f of (fx.falls || [])) {
      const layers = [[1.0, 0.9, 0.0], [0.62, 0.6, 0.37], [0.4, 0.45, 0.71]];
      for (const [wk, ak, ph] of layers) {
        const w = f.w * wk, x0 = f.x - w / 2, x1 = f.x + w / 2, yT = f.yTop, yB = f.yBottom;
        const v0 = (time * 1.9 + ph) % 1, span = 1.45;
        const c = [0.88, 0.95, 1.0, ak * 0.82];
        decal.quad('foam_strip', [x0, yB, f.z], [x1, yB, f.z], [x1, yT, f.z], [x0, yT, f.z], [0, v0, 1, v0 + span], c);
      }
      // 落水口白沫（加色）
      add.billboard('glow_soft', f.x, f.yBottom - 0.05, f.z + 0.06, f.w * 1.5, 0.8, [0, 0, 1, 1], [0.85, 0.93, 1.0, 0.34]);
    }

    // ---- 萤火 ----
    for (let i = 0; i < this.fireflies.length; i++) {
      const f = this.fireflies[i];
      const bx = ((f.ax + Math.sin(time * f.sp + f.ph) * 2.6) % 26 + 39) % 26 - 13;
      const bz = ((f.az + Math.cos(time * f.sp * 0.8 + f.ph * 1.3) * 2.2) % 20 + 30) % 20 - 10;
      const x = cx + bx, z = cz + bz;
      const gy = groundYAt(map, x, z);
      const y = gy + f.ay + Math.sin(time * 0.9 + f.ph) * 0.45;
      const pulse = Math.pow(0.5 + 0.5 * Math.sin(time * f.f + f.ph * 2), 2.2);
      if (pulse < 0.06) continue;
      add.billboard('glow_tiny', x, y - f.sz / 2, z, f.sz * 2.2, f.sz * 2.2, [0, 0, 1, 1], [0.92, 1.0, 0.55, pulse * 0.85]);
      add.billboard('glow_radial', x, y - f.sz * 1.1, z, f.sz * 4.4, f.sz * 4.4, [0, 0, 1, 1], [0.7, 0.95, 0.45, pulse * 0.22]);
    }

    // ---- 薄雾 ----
    const amb = this.scene.ambient || {};
    const mistAmt = amb.mist ?? 0.3;
    const fc = this.scene.fogColor || [0.78, 0.74, 0.68];
    for (const m of this.mist) {
      const bx = ((m.ox + time * m.sp * 1.4) % 30 + 45) % 30 - 15;
      const bz = ((m.oz + Math.sin(time * 0.11 + m.ph) * 1.5) % 22 + 33) % 22 - 11;
      const x = cx + bx, z = cz + bz;
      // 低洼水面上方的雾更浓
      const tx = Math.floor(x / 2), tz = Math.floor(z / 2);
      const water = tx >= 0 && tz >= 0 && tx < map.width && tz < map.height ? map.surfaces[tz * map.width + tx] === 'water' : false;
      const y = Math.max(groundYAt(map, x, z), -0.4) + 0.8 + m.h * 0.22 + (water ? -0.3 : 0.5);
      const a = m.a * (0.55 + mistAmt * 0.75) * (water ? 1.5 : 1.0);
      decal.billboard(m.tex, x, y - m.h / 2, z, m.w, m.h, [0, 0, 1, 1], [fc[0], fc[1], fc[2], clamp(a, 0, 0.42)]);
    }
  }
}
