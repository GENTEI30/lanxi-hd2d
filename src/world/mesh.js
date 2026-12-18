/**
 * 程序化网格构建器：按贴图分桶累积带法线 / UV / 顶点色的三角面，
 * 供建筑、桥梁、道具与地形共用（输出直接上传为静态 VBO）。
 *
 * 顶点色约定：rgb = 材质染色（可 >1 提亮），a = 自发光系数（0 正常受光，1 不受环境光）。
 */
import { v3, lerp } from '../core/math.js';

const colOf = (o) => {
  if (!o) return [1, 1, 1, 0];
  if (typeof o[3] === 'number') return [o[0], o[1], o[2], o[3]];
  return [o[0], o[1], o[2], 0];
};
const shade = (o, k, em) => {
  const c = colOf(o);
  return [c[0] * k, c[1] * k, c[2] * k, em === undefined ? c[3] : em];
};

export class MeshBuilder {
  constructor() {
    this.buckets = new Map();
    this.tx = 0; this.ty = 0; this.tz = 0; this.rot = 0;
    this.stack = [];
    this.verts = 0;
  }

  push() { this.stack.push([this.tx, this.ty, this.tz, this.rot]); return this; }
  pop() { const s = this.stack.pop(); this.tx = s[0]; this.ty = s[1]; this.tz = s[2]; this.rot = s[3]; return this; }
  moveTo(x, y, z) { this.tx = x; this.ty = y; this.tz = z; return this; }
  rotateY(a) { this.rot += a; return this; }
  /** 在当前局部坐标系内平移。 */
  translate(x, y, z) {
    const c = Math.cos(this.rot), s = Math.sin(this.rot);
    this.tx += x * c + z * s; this.ty += y; this.tz += -x * s + z * c;
    return this;
  }
  tp(x, y, z) {
    const c = Math.cos(this.rot), s = Math.sin(this.rot);
    return [this.tx + x * c + z * s, this.ty + y, this.tz - x * s + z * c];
  }
  tn(n) {
    const c = Math.cos(this.rot), s = Math.sin(this.rot);
    return [n[0] * c + n[2] * s, n[1], -n[0] * s + n[2] * c];
  }

  /** 底层顶点写入（局部坐标，自动应用当前变换）。 */
  vert(tex, p, n, uv, col) {
    let b = this.buckets.get(tex);
    if (!b) { b = { pos: [], nrm: [], uv: [], col: [] }; this.buckets.set(tex, b); }
    const w = this.tp(p[0], p[1], p[2]);
    const wn = this.tn(n);
    b.pos.push(w[0], w[1], w[2]);
    b.nrm.push(wn[0], wn[1], wn[2]);
    b.uv.push(uv[0], uv[1]);
    b.col.push(col[0], col[1], col[2], col[3]);
    this.verts++;
  }

  /** 显式 UV 四边形：p0 左下、p1 右下、p2 右上、p3 左上；uv 传 [u0,v0,u1,v1] 或四点数组。 */
  quadUV(tex, p0, p1, p2, p3, uv, col) {
    let u0, v0, u1, v1, per = null;
    if (typeof uv[0] === 'number') { [u0, v0, u1, v1] = uv; } else { per = uv; }
    const c = colOf(col);
    const n = v3.norm(v3.cross(v3.sub(p1, p0), v3.sub(p3, p0)));
    const uvs = per || [[u0, v1], [u1, v1], [u1, v0], [u0, v0]];
    const P = [p0, p1, p2, p3];
    for (const i of [0, 1, 2, 0, 2, 3]) this.vert(tex, P[i], n, uvs[i], c);
  }

  /** 自动 UV 四边形（按边长 × uvScale 平铺）。默认 v 方向向上（图片正向）。 */
  quad(tex, p0, p1, p2, p3, o = {}) {
    const { tint, uvScale = 0.5, uOff = 0, vOff = 0, em, flipV = false, normal } = o;
    const c = colOf(tint);
    if (em !== undefined) c[3] = em;
    const n = normal ? v3.norm(normal) : v3.norm(v3.cross(v3.sub(p1, p0), v3.sub(p3, p0)));
    const u = v3.len(v3.sub(p1, p0)) * uvScale;
    const v = v3.len(v3.sub(p3, p0)) * uvScale;
    const uv = flipV
      ? [[uOff, vOff], [uOff + u, vOff], [uOff + u, vOff + v], [uOff, vOff + v]]
      : [[uOff, vOff + v], [uOff + u, vOff + v], [uOff + u, vOff], [uOff, vOff]];
    const P = [p0, p1, p2, p3];
    for (const i of [0, 1, 2, 0, 2, 3]) this.vert(tex, P[i], n, uv[i], c);
  }

  /** 三角形（p0,p1,p2 逆时针为正面）。 */
  tri(tex, p0, p1, p2, uv0, uv1, uv2, col, normal) {
    const c = colOf(col);
    const n = normal ? v3.norm(normal) : v3.norm(v3.cross(v3.sub(p1, p0), v3.sub(p2, p0)));
    this.vert(tex, p0, n, uv0, c);
    this.vert(tex, p1, n, uv1, c);
    this.vert(tex, p2, n, uv2, c);
  }

  /**
   * 轴对齐盒体。o: { tex, tint, uvScale, em, top/back/left/right (各面贴图), topTint..., noTop, noBottom(default), noFront... }
   * 各面可单独给 {tex, tint, uvScale, em, uvRect}。
   */
  box(tex, x0, y0, z0, x1, y1, z1, o = {}) {
    const base = { tint: o.tint, uvScale: o.uvScale ?? 0.5, em: o.em };
    const face = (name, p0, p1, p2, p3, defTint) => {
      if (o[`no${name[0].toUpperCase()}${name.slice(1)}`]) return;
      const ov = o[name];
      // ov 可为 true（仅开启该面，用主贴图）/ 贴图键名字符串 / { tex, tint, uvScale, em, uvRect }
      const t = ov && typeof ov === 'object' ? (ov.tex || tex) : (typeof ov === 'string' ? ov : tex);
      const tint = (ov && typeof ov === 'object' && ov.tint) || o[`${name}Tint`] || defTint || base.tint;
      const uvs = (ov && typeof ov === 'object' && ov.uvScale) || base.uvScale;
      const em = (ov && typeof ov === 'object' && ov.em) ?? base.em;
      const rect = ov && typeof ov === 'object' ? ov.uvRect : null;
      if (rect) this.quadUV(t, p0, p1, p2, p3, rect, tint);
      else this.quad(t, p0, p1, p2, p3, { tint, uvScale: uvs, em });
    };
    face('front', [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
    face('back', [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]);
    face('right', [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]);
    face('left', [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
    if (!o.noTop) {
      if (o.top && typeof o.top === 'object' && o.top.uvRect) {
        this.quadUV(o.top.tex || tex, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], o.top.uvRect, o.topTint || base.tint);
      } else face('top', [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]);
    }
    if (o.bottom) face('bottom', [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
    return this;
  }

  /** 竖直圆柱（侧面 + 可选顶盖）。 */
  cylinder(tex, cx, y0, cz, r, h, seg = 10, o = {}) {
    const { tint, uvScale = 0.5, top = true, topTex, topTint, em, a0 = 0, a1 = Math.PI * 2 } = o;
    const full = Math.abs(a1 - a0 - Math.PI * 2) < 1e-6;
    const n = seg;
    for (let i = 0; i < n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      const b = a0 + ((a1 - a0) * (i + 1)) / n;
      const p0 = [cx + r * Math.cos(b), y0, cz + r * Math.sin(b)];
      const p1 = [cx + r * Math.cos(a), y0, cz + r * Math.sin(a)];
      const p2 = [cx + r * Math.cos(a), y0 + h, cz + r * Math.sin(a)];
      const p3 = [cx + r * Math.cos(b), y0 + h, cz + r * Math.sin(b)];
      this.quad(tex, p0, p1, p2, p3, { tint, uvScale, em });
    }
    if (top) {
      const tc = colOf(topTint || tint);
      if (em !== undefined) tc[3] = em;
      const tt = topTex || tex;
      for (let i = 0; i < n; i++) {
        const a = a0 + ((a1 - a0) * i) / n;
        const b = a0 + ((a1 - a0) * (i + 1)) / n;
        const pa = [cx + r * Math.cos(a), y0 + h, cz + r * Math.sin(a)];
        const pb = [cx + r * Math.cos(b), y0 + h, cz + r * Math.sin(b)];
        const c = [cx, y0 + h, cz];
        const uv = (p) => [(p[0] - cx) * uvScale + 0.5, (p[2] - cz) * uvScale + 0.5];
        this.tri(tt, c, pb, pa, uv(c), uv(pb), uv(pa), tc, [0, 1, 0]);
      }
    }
    return this;
  }

  /** 圆锥 / 尖顶。 */
  cone(tex, cx, y0, cz, r, h, seg = 10, o = {}) {
    const { tint, uvScale = 0.5, em, apex = [cx, y0 + h, cz] } = o;
    for (let i = 0; i < seg; i++) {
      const a = (Math.PI * 2 * i) / seg;
      const b = (Math.PI * 2 * (i + 1)) / seg;
      const pa = [cx + r * Math.cos(a), y0, cz + r * Math.sin(a)];
      const pb = [cx + r * Math.cos(b), y0, cz + r * Math.sin(b)];
      const n = v3.norm(v3.cross(v3.sub(pb, pa), v3.sub(apex, pa)));
      const c = colOf(tint); if (em !== undefined) c[3] = em;
      this.tri(tex, pa, apex, pb, [0, h * uvScale], [(r * uvScale) * 0.5, 0], [r * 1.4 * uvScale, h * uvScale], c, n);
    }
    return this;
  }

  /** 合并另一构建器（应用其当前变换后的世界坐标已烘焙，直接并桶）。 */
  merge(other) {
    for (const [tex, b] of other.buckets) {
      let t = this.buckets.get(tex);
      if (!t) { t = { pos: [], nrm: [], uv: [], col: [] }; this.buckets.set(tex, t); }
      for (const k of ['pos', 'nrm', 'uv', 'col']) {
        const src = b[k];
        for (let i = 0; i < src.length; i++) t[k].push(src[i]);
      }
    }
    this.verts += other.verts;
    return this;
  }

  /** 输出 [{tex, positions, normals, uvs, colors, count}]。 */
  finalize() {
    const out = [];
    for (const [tex, b] of this.buckets) {
      out.push({
        tex,
        positions: new Float32Array(b.pos),
        normals: new Float32Array(b.nrm),
        uvs: new Float32Array(b.uv),
        colors: new Float32Array(b.col),
        count: b.pos.length / 3,
      });
    }
    return out;
  }
}

// ---------------------------------------------------------------------------
// 屋顶、山墙等通用构件
// ---------------------------------------------------------------------------

/**
 * 中式屋顶（四坡 / 攒尖 / 悬山）：凹曲面 + 翼角起翘 + 正脊与脊饰。
 * 屋脊沿 X 轴，正面朝 +Z。inset 为屋脊端点到檐口端点的水平内收（0 = 悬山两坡）。
 */
export function chineseRoof(mb, o) {
  const {
    x0, z0, x1, z1, eaveY, ridgeY,
    tex = 'roof_tiles', tint = [1, 1, 1], em,
    upturn = 0.34, uvScale = 0.5,
    inset = null, rows = 3, cols = 4,
    ridgeTex = 'roof_tiles_dark', ridgeTint = [0.82, 0.82, 0.88], ridgeCap = 0.22, capTint = ridgeTint,
    noRidge = false,
  } = o;
  const w = x1 - x0, d = z1 - z0;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  let ins = inset === null ? Math.min(w * 0.5, d * 0.5) * 0.9 : inset;
  ins = Math.max(0, Math.min(ins, w * 0.5 - 0.04));
  const rx0 = x0 + ins, rx1 = x1 - ins;
  const gable = ins < 0.02;

  const pt = (f, t, side) => {
    const xL = lerp(x0, rx0, f), xR = lerp(x1, rx1, f);
    const x = lerp(xL, xR, t);
    const zEdge = side === 'F' ? lerp(z1, cz, f) : lerp(z0, cz, f);
    const corner = Math.pow(Math.max(0, 1 - Math.min(t, 1 - t) / 0.24), 1.65) * (1 - f) * (1 - f);
    const lift = upturn * corner;
    const zOut = (side === 'F' ? 1 : -1) * upturn * 0.5 * corner;
    const sag = -0.045 * Math.sin(Math.PI * f);
    return [x, lerp(eaveY, ridgeY, f) + lift + sag, zEdge + zOut];
  };
  const uvF = (p, side) => [p[0] * uvScale, ((p[1] - eaveY) + Math.abs((side === 'F' ? z1 : z0) - p[2]) * 0.85) * uvScale];
  const c = colOf(tint); if (em !== undefined) c[3] = em;

  for (let i = 0; i < rows; i++) {
    const fa = i / rows, fb = (i + 1) / rows;
    for (let j = 0; j < cols; j++) {
      const ta = j / cols, tb = (j + 1) / cols;
      // 前坡
      {
        const A = pt(fa, ta, 'F'), B = pt(fa, tb, 'F'), C = pt(fb, tb, 'F'), D = pt(fb, ta, 'F');
        const n = v3.norm(v3.cross(v3.sub(B, A), v3.sub(D, A)));
        const P = [A, B, C, D], UV = [uvF(A, 'F'), uvF(B, 'F'), uvF(C, 'F'), uvF(D, 'F')];
        for (const k of [0, 1, 2, 0, 2, 3]) mb.vert(tex, P[k], n, UV[k], c);
      }
      // 后坡
      {
        const A = pt(fa, tb, 'B'), B = pt(fa, ta, 'B'), C = pt(fb, ta, 'B'), D = pt(fb, tb, 'B');
        const n = v3.norm(v3.cross(v3.sub(B, A), v3.sub(D, A)));
        const P = [A, B, C, D], UV = [uvF(A, 'B'), uvF(B, 'B'), uvF(C, 'B'), uvF(D, 'B')];
        for (const k of [0, 1, 2, 0, 2, 3]) mb.vert(tex, P[k], n, UV[k], c);
      }
    }
    if (!gable) {
      // 左戗脊坡（朝 -X）
      {
        const A = pt(fa, 0, 'B'), B = pt(fa, 0, 'F'), C = pt(fb, 0, 'F'), D = pt(fb, 0, 'B');
        const n = v3.norm(v3.cross(v3.sub(B, A), v3.sub(D, A)));
        const P = [A, B, C, D];
        const UV = [uvF(A, 'B'), uvF(B, 'F'), uvF(C, 'F'), uvF(D, 'B')].map((u) => [u[1], u[0]]);
        for (const k of [0, 1, 2, 0, 2, 3]) mb.vert(tex, P[k], n, UV[k], c);
      }
      // 右戗脊坡（朝 +X）
      {
        const A = pt(fa, 1, 'F'), B = pt(fa, 1, 'B'), C = pt(fb, 1, 'B'), D = pt(fb, 1, 'F');
        const n = v3.norm(v3.cross(v3.sub(B, A), v3.sub(D, A)));
        const P = [A, B, C, D];
        const UV = [uvF(A, 'F'), uvF(B, 'B'), uvF(C, 'B'), uvF(D, 'F')].map((u) => [u[1], u[0]]);
        for (const k of [0, 1, 2, 0, 2, 3]) mb.vert(tex, P[k], n, UV[k], c);
      }
    }
  }

  // 檐口封边（薄木条，压住屋面边缘，遮住悬空感）
  const eaveTint = [0.52, 0.42, 0.36];
  mb.box('wood_dark', x0 - 0.03, eaveY - 0.16, z1 - 0.02, x1 + 0.03, eaveY + 0.02, z1 + 0.06, { tint: eaveTint, uvScale: 0.5 });
  mb.box('wood_dark', x0 - 0.03, eaveY - 0.16, z0 - 0.06, x1 + 0.03, eaveY + 0.02, z0 + 0.02, { tint: eaveTint, uvScale: 0.5 });
  mb.box('wood_dark', x0 - 0.06, eaveY - 0.16, z0, x0 + 0.02, eaveY + 0.02, z1, { tint: eaveTint, uvScale: 0.5 });
  mb.box('wood_dark', x1 - 0.02, eaveY - 0.16, z0, x1 + 0.06, eaveY + 0.02, z1, { tint: eaveTint, uvScale: 0.5 });

  // 正脊 + 脊端吻兽
  if (!noRidge) {
    mb.box(ridgeTex, rx0 - 0.1, ridgeY - 0.04, cz - 0.16, rx1 + 0.1, ridgeY + ridgeCap, cz + 0.16, { tint: ridgeTint, uvScale: 0.5 });
    for (const sx of [rx0 - 0.12, rx1 + 0.12]) {
      mb.box(ridgeTex, sx - 0.16, ridgeY - 0.02, cz - 0.13, sx + 0.16, ridgeY + ridgeCap * 2.0, cz + 0.13, { tint: capTint, uvScale: 0.5 });
      mb.box(ridgeTex, sx - 0.1, ridgeY + ridgeCap * 2.0, cz - 0.1, sx + 0.1, ridgeY + ridgeCap * 2.5, cz + 0.08, { tint: capTint, uvScale: 0.5 });
    }
  }
  return { rx0, rx1, ridgeX0: rx0, ridgeX1: rx1, ridgeY, cz };
}

/** 悬山屋顶的山墙三角（x 为山墙面位置，facing=+1 朝 +X，-1 朝 -X）。 */
export function gableEnd(mb, tex, x, z0, z1, eaveY, ridgeY, o = {}) {
  const { tint, uvScale = 0.5, em } = o;
  const c = colOf(tint); if (em !== undefined) c[3] = em;
  const cz = (z0 + z1) / 2;
  const n = [o.facing || 1, 0, 0];
  const uv = (p) => [p[2] * uvScale, -p[1] * uvScale];
  // 以中心为扇心拆成两个三角形，保证法线方向正确
  const top = [x, ridgeY, cz], a = [x, eaveY, z0], b = [x, eaveY, z1];
  if ((o.facing || 1) > 0) {
    mb.tri(tex, a, b, top, uv(a), uv(b), uv(top), c, n);
  } else {
    mb.tri(tex, b, a, top, uv(b), uv(a), uv(top), c, n);
  }
}

/** 带凹面起伏的岩石（UV 球变形，法线由网格差分求得）。 */
export function rock(mb, o) {
  const { tex = 'stone_wall', x = 0, y = 0, z = 0, rx = 1, ry = 0.8, rz = 1, seed = 1, tint = [1, 1, 1], em, lat = 6, lon = 10, rough = 0.24, flat = 0.78 } = o;
  const rnd = (i, j) => {
    const s = Math.sin(i * 127.1 + j * 311.7 + seed * 74.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const grid = [];
  for (let i = 0; i <= lat; i++) {
    const row = [];
    const v = i / lat; // 0 底 → 1 顶
    const phi = (v - 0.5) * Math.PI;
    for (let j = 0; j <= lon; j++) {
      const u = j / lon;
      const th = u * Math.PI * 2;
      let px = Math.cos(phi) * Math.cos(th), py = Math.sin(phi), pz = Math.cos(phi) * Math.sin(th);
      const k = 1 + (rnd(i % (lat + 1), j % (lon + 1)) - 0.5) * 2 * rough + (rnd(i, j + 31) - 0.5) * rough;
      px *= k; py *= k; pz *= k;
      if (py < -flat) py = -flat - (py + flat) * 0.15;
      row.push([x + px * rx, y + (py * 0.5 + 0.5) * 2 * ry * 0.5 + ry * 0.5 - ry * 0.12, z + pz * rz]);
    }
    grid.push(row);
  }
  const c = colOf(tint); if (em !== undefined) c[3] = em;
  for (let i = 0; i < lat; i++) {
    for (let j = 0; j < lon; j++) {
      const A = grid[i][j], B = grid[i][j + 1], C = grid[i + 1][j + 1], D = grid[i + 1][j];
      const uvOf = (p, ii, jj) => [jj / lon * 2.4, ii / lat * 1.6];
      const uvs = [uvOf(A, i, j), uvOf(B, i, j + 1), uvOf(C, i + 1, j + 1), uvOf(D, i + 1, j)];
      const P = [A, B, C, D];
      for (const k of [0, 1, 2, 0, 2, 3]) {
        const p0 = P[(k + 1) % 4], p1 = P[k], p2 = P[(k + 2) % 4];
        const n = v3.norm(v3.cross(v3.sub(p1, p0), v3.sub(p2, p0)));
        // 依据球心方向校正朝向（保证朝外）
        const centerDir = v3.norm([P[k][0] - x, P[k][1] - (y + ry * 0.5), P[k][2] - z]);
        const nn = v3.dot(n, centerDir) < 0 ? [-n[0], -n[1], -n[2]] : n;
        mb.vert(tex, P[k], nn, uvs[k], c);
      }
    }
  }
}

/** 沿折线布置的栏板 / 横杆（供护栏、竹篱、木栏复用）。 */
export function railRun(mb, o) {
  const { x0, z0, x1, z1, y = 0, height = 0.9, postEvery = 2.2, tex = 'lattice_rail', postTex = 'wood_dark', tint, postTint, postSize = 0.16, railThick = 0.1, capTex = null, capTint = [1, 1, 1], capSize = 0.26, uvScale = 0.5, panels = true, topY = null } = o;
  const dx = x1 - x0, dz = z1 - z0;
  const len = Math.hypot(dx, dz);
  if (len < 0.01) return;
  const n = Math.max(1, Math.round(len / postEvery));
  const top = topY === null ? y + height : topY;
  // 简化：直接用世界轴向线段生成盒子（水平/竖直），避免旋转误差
  const horizontal = Math.abs(dx) >= Math.abs(dz);
  for (let i = 0; i < n; i++) {
    const t0 = i / n, t1 = (i + 1) / n;
    const ax = x0 + dx * t0, az = z0 + dz * t0, bx = x0 + dx * t1, bz = z0 + dz * t1;
    // 面板：沿线段方向的竖直四边形（带朝向 ±法线两面）
    const l = len / n;
    const k = l * uvScale;
    const yLo = y + height * 0.1, yHi = top - 0.02;
    if (horizontal) {
      const zc = az, t = railThick * 0.5;
      mb.quadUV(tex, [ax, yLo, zc + t], [bx, yLo, zc + t], [bx, yHi, zc + t], [ax, yHi, zc + t], [0, 1, k, 0], tint);
      mb.quadUV(tex, [bx, yLo, zc - t], [ax, yLo, zc - t], [ax, yHi, zc - t], [bx, yHi, zc - t], [0, 1, k, 0], tint);
      // 顶横杆
      mb.box(postTex, Math.min(ax, bx) - 0.02, top - 0.06, zc - railThick * 0.8, Math.max(ax, bx) + 0.02, top + railThick * 0.6, zc + railThick * 0.8, { tint: postTint || tint, uvScale });
      // 底横杆
      mb.box(postTex, Math.min(ax, bx) - 0.02, y + 0.03, zc - railThick * 0.6, Math.max(ax, bx) + 0.02, y + 0.03 + railThick * 0.8, zc + railThick * 0.6, { tint: postTint || tint, uvScale });
    } else {
      const xc = ax, t = railThick * 0.5;
      mb.quadUV(tex, [xc - t, yLo, bz], [xc - t, yLo, az], [xc - t, yHi, az], [xc - t, yHi, bz], [0, 1, k, 0], tint);
      mb.quadUV(tex, [xc + t, yLo, az], [xc + t, yLo, bz], [xc + t, yHi, bz], [xc + t, yHi, az], [0, 1, k, 0], tint);
      mb.box(postTex, xc - railThick * 0.8, top - 0.06, Math.min(az, bz) - 0.02, xc + railThick * 0.8, top + railThick * 0.6, Math.max(az, bz) + 0.02, { tint: postTint || tint, uvScale });
      mb.box(postTex, xc - railThick * 0.6, y + 0.03, Math.min(az, bz) - 0.02, xc + railThick * 0.6, y + 0.03 + railThick * 0.8, Math.max(az, bz) + 0.02, { tint: postTint || tint, uvScale });
    }
  }
  // 立柱
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const px = x0 + dx * t, pz = z0 + dz * t;
    mb.box(postTex, px - postSize * 0.5, y - 0.12, pz - postSize * 0.5, px + postSize * 0.5, top + 0.14, pz + postSize * 0.5, { tint: postTint || tint, uvScale });
    if (capTex) mb.box(capTex, px - capSize * 0.5, top + 0.14, pz - capSize * 0.5, px + capSize * 0.5, top + 0.14 + capSize * 0.72, pz + capSize * 0.5, { tint: capTint, uvScale });
  }
}

export { shade, colOf };
