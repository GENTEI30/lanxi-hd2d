/**
 * 道具 / 陈设模型工厂。局部坐标原点在道具落地点中心，+Z 朝南（镜头）。
 * 每个 builder 通过 env.at(x,y,z) 把局部坐标换算为世界坐标以登记光源 / 粒子。
 */
import { chineseRoof, rock, railRun } from '../mesh.js';
import {
  T, WARM_LIGHT, FIRE_LIGHT, SPIRIT_LIGHT,
  addLight, addGlow, addFlame, addSmoke, addItem, addDecal,
  plaque, lanternAt, bannerCloth, fireBowl, stoneLantern, post,
} from './common.js';

const frac = (v) => v - Math.floor(v);
const seeded = (x, z, k = 0) => frac(Math.sin(x * 12.9898 + z * 78.233 + k * 37.719) * 43758.5453);

/** 文字木牌（路牌、渡口牌等）：底为木板，面为运行时生成的文字贴图。 */
function board(mb, env, key, text, o = {}) {
  const { w = 1.5, h = 0.4, thick = 0.07, y = 1.6, z = 0.1, fontSize = 36, arrow = null, fg = '#f7e6bd', bg = '#553824', em = 0.2, wood = [0.66, 0.52, 0.42] } = o;
  const tw = Math.round(320 * Math.min(1.4, Math.max(0.8, w / 1.4)));
  const tk = env.texKey(key, text, { w: tw, h: 72, fontSize, fg, bg, arrow });
  mb.box('wood_plank', -w / 2 + 0.05, y - h / 2, z - thick, w / 2 - 0.05, y + h / 2, z, { tint: wood, uvScale: 0.6 });
  mb.quadUV(tk, [-w / 2 + 0.08, y - h / 2 + 0.025, z + 0.014], [w / 2 - 0.08, y - h / 2 + 0.025, z + 0.014], [w / 2 - 0.08, y + h / 2 - 0.025, z + 0.014], [-w / 2 + 0.08, y + h / 2 - 0.025, z + 0.014], [0, 0, 1, 1], [1, 1, 1, em]);
  mb.quadUV(tk, [w / 2 - 0.08, y - h / 2 + 0.025, z - thick - 0.012], [-w / 2 + 0.08, y - h / 2 + 0.025, z - thick - 0.012], [-w / 2 + 0.08, y + h / 2 - 0.025, z - thick - 0.012], [w / 2 - 0.08, y + h / 2 - 0.025, z - thick - 0.012], [0, 0, 1, 1], [0.78, 0.76, 0.72, em]);
}

/** 木桶 */
function barrel(mb, x, z, s = 1, tint = T.WOOD_MID) {
  mb.cylinder('wood_plank_v', x, 0, z, 0.34 * s, 0.28 * s, 10, { tint, top: false, uvScale: 0.9 });
  mb.cylinder('wood_plank_v', x, 0.28 * s, z, 0.39 * s, 0.3 * s, 10, { tint, top: false, uvScale: 0.9 });
  mb.cylinder('wood_plank_v', x, 0.58 * s, z, 0.34 * s, 0.26 * s, 10, { tint, top: true, topTint: [tint[0] * 0.8, tint[1] * 0.8, tint[2] * 0.8], uvScale: 0.9 });
  mb.cylinder('rope', x, 0.2 * s, z, 0.365 * s, 0.06 * s, 10, { tint: [1.05, 0.95, 0.72], top: false, uvScale: 1.2 });
  mb.cylinder('rope', x, 0.62 * s, z, 0.365 * s, 0.06 * s, 10, { tint: [1.05, 0.95, 0.72], top: false, uvScale: 1.2 });
}

/** 木箱（带深色压条） */
function crate(mb, x, y, z, s = 0.8, tint = [1.06, 0.88, 0.68], ry = 0) {
  mb.push(); mb.rotateY(ry);
  mb.box('wood_plank', x - s / 2, y, z - s / 2, x + s / 2, y + s, z + s / 2, { tint, uvScale: 0.7 });
  const e = 0.055;
  for (const [ax, az] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    mb.box('wood_dark', x + ax * s / 2 - e, y, z + az * s / 2 - e, x + ax * s / 2 + e, y + s, z + az * s / 2 + e, { tint: [0.72, 0.6, 0.5], uvScale: 0.7 });
  }
  mb.box('wood_dark', x - s / 2, y + s - 0.08, z - s / 2 - 0.01, x + s / 2, y + s, z - s / 2 + 0.07, { tint: [0.76, 0.64, 0.52], uvScale: 0.7 });
  mb.box('wood_dark', x - s / 2, y + s - 0.08, z + s / 2 - 0.07, x + s / 2, y + s, z + s / 2 + 0.01, { tint: [0.76, 0.64, 0.52], uvScale: 0.7 });
  mb.pop();
}

/** 编织篮（带货物） */
function basket(mb, x, z, s = 1, produce = [1.5, 0.56, 0.32], y = 0) {
  mb.cylinder('wood_plank_v', x, y, z, 0.3 * s, 0.16 * s, 10, { tint: [1.24, 1.0, 0.64], top: false, uvScale: 1.2 });
  mb.cylinder('wood_plank_v', x, y + 0.16 * s, z, 0.35 * s, 0.2 * s, 10, { tint: [1.3, 1.06, 0.68], top: false, uvScale: 1.2 });
  mb.cylinder('wood_plank_v', x, y + 0.36 * s, z, 0.38 * s, 0.05 * s, 10, { tint: [1.16, 0.94, 0.6], top: false, uvScale: 1.2 });
  mb.cylinder('ground_field', x, y + 0.3 * s, z, 0.33 * s, 0.1 * s, 10, { tint: produce, top: true, topTint: produce, uvScale: 1.0 });
  for (let i = 0; i < 3; i++) {
    const a = i * 2.1 + s;
    mb.cylinder('ground_field', x + Math.cos(a) * 0.14 * s, y + 0.38 * s, z + Math.sin(a) * 0.14 * s, 0.1 * s, 0.09 * s, 6, { tint: [produce[0] * 1.1, produce[1] * 1.1, produce[2] * 1.1], top: true, uvScale: 1.4 });
  }
}

// ===========================================================================
// 各类道具
// ===========================================================================
const B = {};

B.stone_lantern = (mb, fx, p, env) => { stoneLantern(mb, fx, 0, 0, 0, { s: p.small ? 0.74 : 1.0, lit: true, at: env.at }); };

B.brazier = (mb, fx, p, env) => {
  fireBowl(mb, fx, 0, 0, 0, { big: !!p.big, r: p.big ? 0.62 : 0.42, h: p.big ? 0.95 : 0.66, at: env.at });
  if (p.big) {
    // 香炉双耳
    for (const sx of [-1, 1]) mb.box('wood_dark', sx * 0.62 - 0.07, 0.74, -0.1, sx * 0.62 + 0.07, 0.98, 0.1, { tint: T.BRONZE, uvScale: 0.8 });
  }
};

B.offering_rope = (mb, fx, p, env) => {
  // 注连绳：两柱之间垂挂草绳，缀白色纸垂
  const half = 2.5, h = 2.15;
  for (const sx of [-1, 1]) {
    mb.box('wood_dark', sx * half - 0.09, -0.1, -0.09, sx * half + 0.09, h + 0.25, 0.09, { tint: T.VERMILION_DK, uvScale: 0.5 });
    mb.box('wood_dark', sx * half - 0.13, h + 0.25, -0.13, sx * half + 0.13, h + 0.36, 0.13, { tint: T.GOLD, uvScale: 0.5 });
  }
  const segs = 10;
  const pt = (t) => [-half + t * half * 2, h - 0.03 - Math.sin(Math.PI * t) * 0.42, 0];
  // 实体绳段（沿 X 的圆木近似，避免旋转轴缺失）
  for (let i = 0; i < segs; i++) {
    const a = pt(i / segs), b = pt((i + 1) / segs);
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const rr = 0.075 + Math.sin(Math.PI * (i + 0.5) / segs) * 0.05;
    mb.push(); mb.moveTo(mx, my, 0);
    mb.rotateY(0);
    mb.box('rope', -len / 2 - 0.02, -rr, -rr, len / 2 + 0.02, rr, rr, { tint: [1.1, 0.98, 0.7], uvScale: 1.6 });
    mb.pop();
  }
  // 纸垂
  for (const t of [0.2, 0.36, 0.5, 0.64, 0.8]) {
    const q = pt(t);
    const drop = 0.26 + Math.sin(Math.PI * t) * 0.2;
    for (let k = 0; k < 3; k++) {
      const ox = k % 2 ? 0.07 : -0.05;
      mb.quadUV('plaster', [q[0] + ox - 0.07, q[1] - 0.1 - drop - k * 0.16, 0.05], [q[0] + ox + 0.07, q[1] - 0.1 - drop - k * 0.16, 0.05], [q[0] + ox + 0.07, q[1] - drop - k * 0.16, 0.05], [q[0] + ox - 0.07, q[1] - drop - k * 0.16, 0.05], [0, 0, 1, 1], [1.34, 1.32, 1.24, 0.25]);
      mb.quadUV('plaster', [q[0] + ox + 0.07, q[1] - 0.1 - drop - k * 0.16, 0.045], [q[0] + ox - 0.07, q[1] - 0.1 - drop - k * 0.16, 0.045], [q[0] + ox - 0.07, q[1] - drop - k * 0.16, 0.045], [q[0] + ox + 0.07, q[1] - drop - k * 0.16, 0.045], [0, 0, 1, 1], [1.0, 0.98, 0.92, 0.25]);
    }
  }
};

B.well = (mb, fx, p, env) => {
  const r0 = 1.0, r1 = 0.72, h = 0.78;
  // 石砌井圈（外壁 / 内壁 / 压顶）
  mb.cylinder('stone_wall', 0, -0.15, 0, r0, h + 0.15, 14, { tint: T.STONE_COOL, top: false, uvScale: 0.6 });
  mb.box('stone_wall', -r0 - 0.06, h, -r0 - 0.06, r0 + 0.06, h + 0.12, r0 + 0.06, { tint: T.STONE_WARM, uvScale: 0.6, topTint: [0.9, 0.9, 0.93], bottom: true, bottomTint: T.STONE_COOL });
  // 井口内圈深色 + 水面
  mb.cylinder('stone_wall', 0, h - 0.02, 0, r1, 0.04, 12, { tint: [0.22, 0.26, 0.3], top: true, topTint: [0.16, 0.3, 0.38], uvScale: 0.8 });
  const [gx, gy, gz] = env.at(0, h + 0.05, 0);
  addGlow(fx, gx, gy, gz, 1.9, [0.45, 0.75, 0.85], 0.28, { flicker: 0, tex: 'glow_soft' });
  // 井架
  for (const sx of [-1, 1]) post(mb, 'wood_dark', sx * 0.92, 0, -0.95, 2.15, 0.16, T.WOOD_DARK);
  mb.box('wood_dark', -1.02, 1.86, -1.06, 1.02, 2.0, -0.86, { tint: T.WOOD_DARK, uvScale: 0.5 });
    // 辘轳（横置圆木用细长盒代替）
  mb.push(); mb.moveTo(0, 1.6, -0.96);
  mb.box('wood_plank', -0.96, -0.1, -0.1, 0.96, 0.1, 0.1, { tint: [1.0, 0.84, 0.62], uvScale: 1.2 });
  mb.box('wood_dark', -0.2, -0.16, -0.16, 0.2, 0.16, 0.16, { tint: T.WOOD_DARK, uvScale: 1.0 });
  mb.pop();
  // 摇柄
  mb.box('wood_dark', 0.96, 1.32, -1.04, 1.08, 1.82, -0.92, { tint: T.WOOD_BLACK, uvScale: 0.7 });
  mb.box('wood_dark', 1.02, 1.32, -1.04, 1.24, 1.42, -0.92, { tint: T.WOOD_DARK, uvScale: 0.7 });
  // 绳 + 桶
  mb.box('rope', -0.025, 1.02, -1.0, 0.025, 1.54, -0.95, { tint: [1.1, 0.98, 0.72], uvScale: 1.5 });
  barrel(mb, 0.0, -0.95, 0.62, [1.04, 0.86, 0.64]);
  // 井亭小顶
  chineseRoof(mb, {
    x0: -1.3, z0: -1.42, x1: 1.3, z1: -0.48, eaveY: 2.1, ridgeY: 2.52, tex: 'roof_tiles_dark', tint: [0.98, 0.95, 0.94],
    upturn: 0.2, inset: 0.5, rows: 2, cols: 3, ridgeCap: 0.14, capTint: T.WOOD_MID,
  });
  // 井沿青苔
  for (let i = 0; i < 4; i++) {
    const a = 0.6 + i * 1.5;
    const sx = Math.cos(a) * (r0 + 0.03), sz = Math.sin(a) * (r0 + 0.03);
    mb.box('ground_field', sx - 0.16, 0.02, sz - 0.12, sx + 0.16, 0.3, sz + 0.12, { tint: T.MOSS_DK, uvScale: 1.4 });
  }
};

B.notice_board = (mb, fx, p, env) => {
  for (const sx of [-1, 1]) post(mb, 'wood_dark', sx * 1.02, 0, 0, 2.42, 0.16, T.WOOD_DARK);
  // 板面
  mb.box('wood_plank', -1.18, 1.02, -0.14, 1.18, 2.24, 0.02, { tint: [0.92, 0.76, 0.58], uvScale: 0.6 });
  mb.box('wood_dark', -1.26, 2.18, -0.18, 1.26, 2.3, 0.08, { tint: T.WOOD_DARK, uvScale: 0.5 });
  mb.box('wood_dark', -1.26, 0.96, -0.2, 1.26, 1.06, 0.1, { tint: T.WOOD_DARK, uvScale: 0.5 });
  // 顶棚
  chineseRoof(mb, {
    x0: -1.5, z0: -0.56, x1: 1.5, z1: 0.78, eaveY: 2.3, ridgeY: 2.66, tex: 'roof_tiles_warm', tint: [0.94, 0.92, 0.9],
    upturn: 0.16, inset: 0.52, rows: 2, cols: 4, ridgeCap: 0.1, capTint: T.WOOD_DARK, ridgeTint: [0.6, 0.62, 0.7],
  });
  // 纸张（米白纸 + 墨线 + 朱印）
  const papers = [[-0.78, 1.82, 0.46, 0.58, 0.06], [-0.22, 1.86, 0.5, 0.62, -0.04], [0.38, 1.74, 0.44, 0.54, 0.1], [0.82, 1.8, 0.42, 0.5, -0.07], [-0.55, 1.34, 0.55, 0.34, 0.03], [0.28, 1.34, 0.6, 0.36, -0.03]];
  for (const [px, py, pw, ph, r] of papers) {
    mb.push(); mb.translate(px, py, 0.03); mb.rotateY(r);
    mb.quadUV('plaster', [-pw / 2, -ph / 2, 0.012], [pw / 2, -ph / 2, 0.012], [pw / 2, ph / 2, 0.012], [-pw / 2, ph / 2, 0.012], [0, 0, 1, 1], [1.34, 1.27, 1.08, 0.28]);
    const lines = Math.max(2, Math.floor(ph / 0.12));
    for (let i = 0; i < lines; i++) {
      const ly = -ph / 2 + 0.09 + i * 0.105;
      mb.box('wood_dark', -pw / 2 + 0.07, ly, 0.014, pw / 2 - (i === 0 ? 0.14 : 0.07), ly + 0.032, 0.02, { tint: [0.26, 0.2, 0.18], uvScale: 1 });
    }
    if (ph > 0.4) mb.box('wood_dark', pw / 2 - 0.17, -ph / 2 + 0.06, 0.014, pw / 2 - 0.07, -ph / 2 + 0.15, 0.02, { tint: [1.5, 0.36, 0.28], uvScale: 1 });
    mb.pop();
  }
};

B.signpost = (mb, fx, p, env) => {
  const id = p.id || 'signpost_arrival';
  // 石基
  mb.cylinder('stone_wall', 0, -0.1, 0, 0.3, 0.22, 8, { tint: T.STONE_COOL, top: true, uvScale: 0.8 });
  mb.cylinder('wood_dark', 0, 0.1, 0, 0.085, 2.3, 8, { tint: T.WOOD_DARK, top: true, uvScale: 0.8 });
  mb.cylinder('wood_dark', 0, 2.38, 0, 0.12, 0.08, 8, { tint: T.GOLD, top: true, uvScale: 0.8 });
  const sets = {
    signpost_arrival: [
      [-0.42, 2.02, 1.42, '打谷场 · 市集', 'left'],
      [0.34, 1.68, 1.3, '守火祠 · 上院', 'right'],
      [-0.22, 1.34, 1.5, '雾隐山径 · 村口', null],
    ],
    signpost_wild: [
      [-0.38, 2.02, 1.36, '岚溪村', 'left'],
      [0.36, 1.68, 1.44, '圣火祭坛', null],
      [-0.2, 1.34, 1.34, '雾隐渡口', 'right'],
    ],
  };
  const list = sets[id] || sets.signpost_arrival;
  list.forEach(([x, y, w, text, arrow], i) => {
    mb.push(); mb.translate(x, y, 0.1 + i * 0.0); mb.rotateY(i === 1 ? -0.16 : i === 2 ? 0.12 : 0.05);
    board(mb, env, `${id}_${i}`, text, { w, h: 0.36, y: 0, z: 0.02, fontSize: 34, arrow: arrow === 'left' ? 'left' : arrow === 'right' ? 'right' : null, tH: 70 });
    mb.pop();
  });
  // 照明小灯笼
  lanternAt(mb, fx, 0.32, 1.86, 0.16, 0.26, { at: env.at, radius: 4.6, intensity: 0.8, cord: 0.0, glow: 0.42 });
};

B.market_stall = (mb, fx, p, env) => {
  const hw = 1.35, hd = 0.8, h = 2.25;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) post(mb, 'wood_dark', sx * hw, sz * hd, 0, h + (sz < 0 ? 0.2 : 0), 0.1, T.WOOD_DARK);
  // 柜台
  mb.box('wood_plank', -hw - 0.1, 0.0, hd - 0.2, hw + 0.1, 0.9, hd + 0.06, { tint: [1.02, 0.84, 0.62], uvScale: 0.6, topTint: [1.1, 0.92, 0.7] });
  mb.box('wood_dark', -hw - 0.14, 0.84, hd - 0.22, hw + 0.14, 0.96, hd + 0.14, { tint: T.WOOD_DARK, uvScale: 0.5 });
  mb.box('wood_dark', -hw - 0.1, 0.02, hd + 0.06, hw + 0.1, 0.14, hd + 0.1, { tint: T.WOOD_DARK, uvScale: 0.5 });
  // 斜布篷
  const cA = [-hw - 0.32, 1.92, hd + 0.42], cB = [hw + 0.32, 1.92, hd + 0.42], cC = [hw + 0.22, 2.56, -hd - 0.16], cD = [-hw - 0.22, 2.56, -hd - 0.16];
  const cols = [[1.42, 0.72, 0.5], [1.38, 1.16, 0.72], [1.42, 0.72, 0.5], [1.38, 1.16, 0.72], [1.42, 0.72, 0.5], [1.38, 1.16, 0.72]];
  for (let i = 0; i < 6; i++) {
    const t0 = i / 6, t1 = (i + 1) / 6;
    const L = (t) => [cA[0] + (cB[0] - cA[0]) * t, cA[1], cA[2]];
    const U = (t) => [cD[0] + (cC[0] - cD[0]) * t, cD[1], cD[2]];
    mb.quadUV('plaster', L(t0), L(t1), U(t1), U(t0), [0, 1, 0.5, 0], [cols[i][0], cols[i][1], cols[i][2], 0]);
  }
  // 篷布垂边
  for (let i = 0; i < 6; i++) {
    const x0 = -hw - 0.32 + (i * (hw + 0.32) * 2) / 6, x1 = x0 + ((hw + 0.32) * 2) / 6;
    mb.quadUV('plaster', [x0, 1.78, hd + 0.43], [x1, 1.78, hd + 0.43], [x1, 1.92, hd + 0.42], [x0, 1.92, hd + 0.42], [0, 1, 0.4, 0], [cols[i][0] * 0.92, cols[i][1] * 0.92, cols[i][2] * 0.92, 0.05]);
  }
  // 幌子
  if (p.banner) bannerCloth(mb, p.banner, -hw - 0.25, 2.02, hd + 0.34, 0.46, 0.96, { tint: [1.05, 0.98, 0.92] });
  // 货物：蒸笼/果篮/陶罐/南瓜
  const puff = [1.36, 1.28, 1.1];
  for (let i = 0; i < 3; i++) mb.cylinder('wood_plank', -0.95 + i * 0.02, 0.96 + i * 0.2, hd - 0.02, 0.3, 0.17, 10, { tint: [1.22, 1.02, 0.72], top: true, topTint: [1.3, 1.12, 0.84], uvScale: 0.9 });
  mb.cylinder('wood_dark', -0.95, 1.56, hd - 0.02, 0.31, 0.07, 10, { tint: [1.1, 0.92, 0.66], top: true, uvScale: 0.9 });
  // 白汽
  const [sx, sy, sz] = env.at(-0.95, 1.7, hd - 0.02);
  addSmoke(fx, sx, sy, sz, { rate: 0.55, rise: 0.55, size: 0.55, alpha: 0.26, color: puff, life: 2.6, drift: 0.18 });
  basket(mb, -0.15, hd - 0.05, 0.95, [1.52, 0.58, 0.32], 0.72);
  basket(mb, 0.62, hd - 0.08, 0.85, [1.42, 1.08, 0.36], 0.72);
  basket(mb, 1.05, hd - 0.1, 0.7, [0.72, 1.0, 0.46], 0.72);
  for (let i = 0; i < 3; i++) mb.cylinder('wood_dark', 0.05 + i * 0.3, 0.96, hd - 0.05, 0.13, 0.2, 8, { tint: [1.45, 0.68, 0.36], top: true, topTint: [1.6, 0.86, 0.4], uvScale: 1.4 });
  // 摊后竹匾与麻袋
  mb.cylinder('wood_plank', -0.5, 0.96, -0.25, 0.42, 0.08, 10, { tint: [1.3, 1.05, 0.66], top: true, topTint: [1.48, 0.6, 0.34], uvScale: 1.0 });
  mb.box('ground_field', 0.45, 0.02, -0.5, 1.05, 0.62, 0.05, { tint: [1.2, 1.0, 0.66], uvScale: 0.9 });
  mb.box('ground_field', 0.7, 0.02, -0.3, 1.25, 0.46, 0.22, { tint: [1.12, 0.94, 0.62], uvScale: 0.9 });
  // 光源
  const li = addLight(fx, ...env.at(0, 2.0, hd + 0.3), 5.6, WARM_LIGHT, 0.85, 0.1);
  addGlow(fx, ...env.at(0, 2.05, hd + 0.32), 2.6, [1.0, 0.66, 0.34], 0.4, { flicker: 0.1, light: li });
};

B.crates = (mb, fx, p, env) => {
  crate(mb, -0.4, 0, -0.2, 0.82, [1.06, 0.88, 0.68], 0.1);
  crate(mb, 0.42, 0, 0.05, 0.72, [0.98, 0.82, 0.64], -0.22);
  crate(mb, -0.15, 0.82, -0.1, 0.62, [1.1, 0.92, 0.7], 0.35);
  // 麻袋
  mb.cylinder('ground_field', 0.55, 0, -0.62, 0.3, 0.5, 8, { tint: [1.16, 0.96, 0.62], top: false, uvScale: 1.0 });
  mb.cylinder('ground_field', 0.62, 0.5, -0.6, 0.18, 0.16, 8, { tint: [1.1, 0.9, 0.58], top: true, uvScale: 1.0 });
};

B.barrel = (mb, fx, p, env) => { barrel(mb, 0, 0, p.small ? 0.8 : 1.0, p.small ? [1.0, 0.86, 0.68] : T.WOOD_MID); };

B.bench = (mb, fx, p, env) => {
  // 打谷场的木条长凳：座板 + 靠背 + 扶手 + 四腿（与碰撞体 r≈0.55 对应）
  const wood = [1.08, 0.86, 0.66], woodDk = [0.74, 0.58, 0.46], L = 1.05;
  for (const zz of [-0.24, 0.0]) mb.box('wood_plank', -L, 0.44, zz, L, 0.52, zz + 0.22, { tint: wood, uvScale: 0.6 });
  for (const yy of [0.72, 0.94]) mb.box('wood_plank', -L, yy, 0.24, L, yy + 0.16, 0.3, { tint: [wood[0] * 0.96, wood[1] * 0.94, wood[2] * 0.92], uvScale: 0.6 });
  for (const sx of [-1, 1]) {
    const x = sx * (L - 0.12);
    mb.box('wood_dark', x - 0.07, 0, -0.24, x + 0.07, 0.46, -0.08, { tint: woodDk, uvScale: 0.7 });
    mb.box('wood_dark', x - 0.07, 0, 0.06, x + 0.07, 0.46, 0.22, { tint: woodDk, uvScale: 0.7 });
    mb.box('wood_dark', x - 0.06, 0.46, 0.2, x + 0.06, 1.12, 0.31, { tint: woodDk, uvScale: 0.7 });
    // 扶手
    mb.box('wood_plank', x - 0.07, 0.63, -0.26, x + 0.07, 0.7, 0.3, { tint: wood, uvScale: 0.6 });
  }
};

B.flower_pot = (mb, fx, p, env) => {
  // 陶盆：下窄上宽两段 + 盆沿（盆土略暗），盆中花叶为 sway 贴片
  const s = p.small ? 0.74 : 1.0;
  const terra = [1.46, 0.74, 0.5];
  mb.cylinder('stone_wall_warm', 0, 0, 0, 0.3 * s, 0.34 * s, 10, { tint: terra, top: false, uvScale: 0.9 });
  mb.cylinder('stone_wall_warm', 0, 0.34 * s, 0, 0.39 * s, 0.12 * s, 10, {
    tint: [terra[0] * 1.08, terra[1] * 1.05, terra[2] * 1.03], top: true, topTint: [0.4, 0.31, 0.24], uvScale: 0.9,
  });
  const sd = seeded(p.x, p.z, 31);
  const blooms = [
    ['bush_flower', [1.06, 0.96, 1.0]],
    ['bush_flower_gold', [1.04, 1.0, 0.94]],
    ['bush_peach', [1.04, 0.92, 0.94]],
  ];
  const [bk, bt] = blooms[Math.floor(sd * 3) % 3];
  const [gx, gy, gz] = env.at(0, 0.4 * s, 0);
  addItem(fx, 'bush_green', gx, gy, gz, { w: 1.08 * s, h: 0.9 * s, sway: 0.34, tint: [0.9, 1.0, 0.86] });
  const [fx2, fy2, fz2] = env.at(0.02, 0.46 * s, 0.03);
  addItem(fx, bk, fx2, fy2, fz2, { w: 1.0 * s, h: 0.86 * s, sway: 0.4, tint: bt });
};

B.hay_bale = (mb, fx, p, env) => {
  const straw = [1.38, 1.06, 0.54], strawDk = [1.16, 0.88, 0.46];
  mb.box('ground_field', -0.65, 0, -0.42, 0.65, 0.62, 0.42, { tint: straw, uvScale: 1.1 });
  mb.box('ground_field', -0.52, 0.62, -0.36, 0.58, 1.08, 0.36, { tint: [1.3, 1.0, 0.52], uvScale: 1.1 });
  for (const x of [-0.35, 0.35]) {
    mb.box('rope', x - 0.035, -0.02, -0.44, x + 0.035, 0.64, 0.44, { tint: [0.9, 0.76, 0.52], uvScale: 1.2, noTop: true });
  }
  // 散落稻草
  mb.box('ground_field', -0.85, 0, 0.1, -0.62, 0.14, 0.5, { tint: strawDk, uvScale: 1.4 });
  mb.box('ground_field', 0.5, 0, 0.36, 0.86, 0.1, 0.6, { tint: strawDk, uvScale: 1.4 });
};

B.laundry = (mb, fx, p, env) => {
  const dx = (p.x1 ?? p.x + 2.6) - p.x, dz = (p.z1 ?? p.z) - p.z;
  const L = Math.hypot(dx, dz);
  if (L < 0.5) return;
  for (const t of [0, 1]) post(mb, 'wood_dark', dx * t, dz * t, -0.1, 2.15, 0.12, T.WOOD_DARK);
  mb.push();
  mb.translate(dx * 0.5, 1.98, dz * 0.5);
  mb.rotateY(Math.atan2(-dz, dx));
  mb.box('rope', -L / 2, -0.02, -0.02, L / 2, 0.02, 0.02, { tint: [1.05, 0.95, 0.74], uvScale: 1.4 });
  const cloths = [[-0.95, 0.72, 0.86, [0.88, 0.92, 1.02]], [-0.05, 0.6, 1.02, [1.3, 1.24, 1.12]], [0.8, 0.68, 0.78, [1.36, 0.8, 0.66]]];
  for (const [cx, cw, ch, tint] of cloths) {
    mb.box('plaster', cx - cw / 2, -ch, -0.03, cx + cw / 2, 0, 0.03, { tint, uvScale: 0.8, em: 0.06 });
    mb.box('wood_dark', cx - cw / 2 - 0.03, -ch - 0.02, -0.045, cx + cw / 2 + 0.03, -ch + 0.04, 0.045, { tint: [tint[0] * 0.72, tint[1] * 0.72, tint[2] * 0.76], uvScale: 0.8 });
  }
  mb.pop();
  // 木盆
  mb.cylinder('wood_plank_v', 0.9, 0.0, 0.7, 0.36, 0.34, 10, { tint: [0.98, 0.82, 0.64], top: true, topTint: [0.36, 0.5, 0.58], uvScale: 0.9 });
};

B.fence = (mb, fx, p, env) => {
  const x1 = (p.x1 ?? p.x) - p.x, z1 = (p.z1 ?? p.z) - p.z;
  railRun(mb, {
    x0: 0, z0: 0, x1, z1, y: 0, height: 0.92, postEvery: 1.55, tex: 'plank_fence', postTex: 'wood_dark',
    tint: [1.04, 0.9, 0.72], postTint: T.WOOD_DARK, postSize: 0.14, railThick: 0.08, uvScale: 1.3,
  });
};

B.bamboo_fence = (mb, fx, p, env) => {
  const x1 = (p.x1 ?? p.x) - p.x, z1 = (p.z1 ?? p.z) - p.z;
  railRun(mb, {
    x0: 0, z0: 0, x1, z1, y: 0, height: 1.02, postEvery: 1.25, tex: 'wood_plank_v', postTex: 'wood_plank_v',
    tint: [1.06, 1.08, 0.62], postTint: [0.95, 0.98, 0.56], postSize: 0.11, railThick: 0.07, uvScale: 1.5,
  });
};

B.railing = (mb, fx, p, env) => {
  const x1 = (p.x1 ?? p.x) - p.x, z1 = (p.z1 ?? p.z) - p.z;
  if (p.style === 'stone') {
    railRun(mb, {
      x0: 0, z0: 0, x1, z1, y: 0, height: 0.86, postEvery: 2.0, tex: 'stone_wall', postTex: 'stone_wall_warm',
      tint: T.STONE_COOL, postTint: T.STONE_WARM, postSize: 0.3, railThick: 0.2, uvScale: 0.7,
      capTex: 'stone_wall_warm', capTint: [1.12, 1.06, 0.96], capSize: 0.34,
    });
  } else {
    railRun(mb, {
      x0: 0, z0: 0, x1, z1, y: 0, height: 0.88, postEvery: 1.8, tex: 'lattice_rail', postTex: 'wood_dark',
      tint: T.WOOD_MID, postTint: T.WOOD_DARK, postSize: 0.16, railThick: 0.09, uvScale: 1.0,
      capTex: 'wood_dark', capTint: T.WOOD_BLACK, capSize: 0.22,
    });
  }
};

B.dock = (mb, fx, p, env) => {
  const w = p.w ?? 4.4, d = p.d ?? 2.8, top = 0.2;
  // 甲板
  mb.box('wood_plank', -w / 2, top - 0.12, -d / 2, w / 2, top, d / 2, { tint: [1.04, 0.88, 0.68], uvScale: 0.6, bottom: true, bottomTint: [0.66, 0.54, 0.44] });
  // 边梁
  for (const sz of [-1, 1]) mb.box('wood_dark', -w / 2 - 0.08, top - 0.28, sz * d / 2 - 0.09, w / 2 + 0.08, top - 0.08, sz * d / 2 + 0.09, { tint: T.WOOD_DARK, uvScale: 0.6 });
  // 木桩入水
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    mb.cylinder('wood_dark', sx * (w / 2 - 0.12), -1.6, sz * (d / 2 - 0.1), 0.15, top + 0.5, 8, { tint: [0.9, 0.78, 0.64], top: true, uvScale: 0.8 });
    mb.box('rope', sx * (w / 2 - 0.12) - 0.17, top - 0.02, sz * (d / 2 - 0.1) - 0.17, sx * (w / 2 - 0.12) + 0.17, top + 0.06, sz * (d / 2 - 0.1) + 0.17, { tint: [1.02, 0.92, 0.7], uvScale: 1.2 });
  }
  // 上岸跳板
  mb.quadUV('wood_plank', [-w / 2 - 1.0, 0.02, -0.55], [-w / 2, 0.02, -0.55], [-w / 2, top, 0.55], [-w / 2 - 1.0, 0.0, 0.55], [0, 0.6, 0.5, 0], [1.02, 0.86, 0.66]);
  // 系船桩 + 灯杆
  mb.cylinder('wood_dark', w / 2 - 0.2, top, d / 2 - 0.25, 0.11, 0.75, 7, { tint: T.WOOD_DARK, top: true, uvScale: 0.9 });
  mb.cylinder('wood_dark', w / 2 - 0.2, top, -d / 2 + 0.2, 0.08, 2.0, 7, { tint: T.WOOD_DARK, top: true, uvScale: 0.9 });
  mb.box('wood_dark', w / 2 - 0.72, top + 1.86, -d / 2 + 0.16, w / 2 - 0.14, top + 1.94, -d / 2 + 0.24, { tint: T.WOOD_DARK, uvScale: 0.6 });
  lanternAt(mb, fx, w / 2 - 0.72, top + 1.28, -d / 2 + 0.2, 0.32, { at: env.at, radius: 5.8, intensity: 0.95, cord: 0.28 });
  // 泊舟（小木船）
  const bx = w / 2 + 1.1, bz = 0.1;
  mb.box('wood_plank', bx - 0.55, -0.2, bz - 1.7, bx + 0.55, -0.02, bz + 1.5, { tint: [0.9, 0.74, 0.56], uvScale: 0.7, topTint: [0.6, 0.46, 0.34] });
  mb.box('wood_plank', bx - 0.4, -0.2, bz + 1.5, bx + 0.4, 0.14, bz + 2.15, { tint: [0.9, 0.74, 0.56], uvScale: 0.7 });
  for (const sz of [-1, 1]) mb.box('wood_dark', bx - 0.6, -0.22, bz - 1.7, bx - 0.52, 0.16, bz + 1.6, { tint: [0.78, 0.64, 0.5], uvScale: 0.7 });
  mb.box('wood_plank', bx - 0.4, 0.0, bz - 0.3, bx + 0.4, 0.06, bz + 0.1, { tint: [0.94, 0.78, 0.58], uvScale: 0.8 });
  mb.box('rope', bx - 0.02, 0.0, bz - 1.7, bx + 0.02, 0.02, bz - 0.25, { tint: [1.04, 0.92, 0.7], uvScale: 1.2 });
  // 岸边芦苇
  addItem(fx, 'reeds', -w / 2 - 0.6 + p.x, 0.05, -d / 2 + 0.3 + p.z, { w: 1.2, h: 1.7, sway: 0.5 });
};

B.pier = (mb, fx, p, env) => {
  const len = p.len ?? 8.8, w = p.w ?? 3.2, top = 0.18;
  const z0 = -len / 2, z1 = len / 2;
  // 甲板
  mb.box('wood_plank', -w / 2, top - 0.12, z0, w / 2, top, z1, { tint: [0.98, 0.84, 0.66], uvScale: 0.6, bottom: true, bottomTint: [0.6, 0.5, 0.42] });
  for (const sx of [-1, 1]) mb.box('wood_dark', sx * (w / 2 - 0.09) - 0.1, top - 0.3, z0, sx * (w / 2 - 0.09) + 0.1, top - 0.08, z1, { tint: T.WOOD_DARK, uvScale: 0.6 });
  // 木桩
  for (let i = 0; i <= 4; i++) {
    const z = z0 + (i / 4) * len;
    for (const sx of [-1, 1]) {
      const px = sx * (w / 2 - 0.06);
      mb.cylinder('wood_dark', px, -1.7, z, 0.13, top + 0.95, 8, { tint: [0.86, 0.74, 0.6], top: true, uvScale: 0.9 });
      mb.box('rope', px - 0.15, top + 0.22, z - 0.15, px + 0.15, top + 0.3, z + 0.15, { tint: [1.0, 0.9, 0.68], uvScale: 1.2 });
    }
  }
  // 纤绳栏（两段垂弧绳）
  for (const sx of [-1, 1]) {
    for (let seg = 0; seg < 2; seg++) {
      const zA = z0 + 0.2 + seg * (len / 2), zB = zA + len / 2 - 0.4;
      for (let k = 0; k < 5; k++) {
        const t = (k + 0.5) / 5;
        const z = zA + (zB - zA) * t, y = top + 0.72 - Math.sin(Math.PI * t) * 0.22;
        mb.box('rope', sx * (w / 2 - 0.06) - 0.035, y - 0.035, z - (zB - zA) / 11, sx * (w / 2 - 0.06) + 0.035, y + 0.035, z + (zB - zA) / 11, { tint: [1.02, 0.92, 0.7], uvScale: 1.4 });
      }
    }
  }
  // 入口门架（南端 z1）
  for (const sx of [-1, 1]) {
    post(mb, 'wood_dark', sx * (w / 2 - 0.1), z1 - 0.15, -0.2, 2.95, 0.2, T.WOOD_DARK);
    mb.box('wood_dark', sx * (w / 2 - 0.1) - 0.16, -0.1, z1 - 0.32, sx * (w / 2 - 0.1) + 0.16, 0.34, z1 + 0.06, { tint: T.STONE_COOL, uvScale: 0.8 });
  }
  mb.box('wood_dark', -w / 2 - 0.25, 2.66, z1 - 0.26, w / 2 + 0.25, 2.9, z1 - 0.02, { tint: T.WOOD_DARK, uvScale: 0.6 });
  mb.box('wood_dark', -w / 2 - 0.1, 2.9, z1 - 0.3, w / 2 + 0.1, 2.98, z1 + 0.02, { tint: T.WOOD_MID, uvScale: 0.6 });
  // 匾牌「雾隐渡」
  plaque(mb, p.sign || 'sign_ferry', 0, 2.28, z1 + 0.04, 1.95, { h: 0.72, boardTint: [0.34, 0.26, 0.22] });
  lanternAt(mb, fx, -w / 2 + 0.06, 2.12, z1 + 0.14, 0.36, { at: env.at, radius: 6.0, intensity: 1.0, cord: 0.34 });
  // 缆桩
  for (const sz of [z0 + 0.4, z1 - 0.6]) {
    mb.cylinder('wood_dark', w / 2 - 0.24, top, sz, 0.13, 0.5, 8, { tint: T.WOOD_DARK, top: true, uvScale: 0.9 });
    mb.cylinder('rope', w / 2 - 0.24, top + 0.12, sz, 0.18, 0.08, 8, { tint: [1.06, 0.94, 0.72], top: false, uvScale: 1.4 });
  }
  // 泊舟（带乌篷）
  if (p.boat !== false) {
    const bx = w / 2 + 1.15, bz = z0 + 2.6;
    mb.box('wood_plank', bx - 0.62, -0.3, bz - 1.9, bx + 0.62, -0.02, bz + 1.9, { tint: [0.84, 0.7, 0.54], uvScale: 0.7, topTint: [0.56, 0.44, 0.34], bottom: true, bottomTint: [0.4, 0.32, 0.26] });
    mb.box('wood_plank', bx - 0.42, -0.02, bz + 1.9, bx + 0.42, 0.34, bz + 2.55, { tint: [0.86, 0.72, 0.56], uvScale: 0.7 });
    mb.box('wood_plank', bx - 0.48, -0.02, bz - 2.35, bx + 0.48, 0.2, bz - 1.9, { tint: [0.86, 0.72, 0.56], uvScale: 0.7 });
    for (const sx of [-1, 1]) mb.box('wood_dark', bx + sx * 0.62 - 0.07, -0.08, bz - 1.95, bx + sx * 0.62 + 0.07, 0.22, bz + 1.95, { tint: [0.68, 0.54, 0.42], uvScale: 0.7 });
    // 乌篷
    for (let i = 0; i < 3; i++) {
      mb.box('roof_tiles_dark', bx - 0.5, 0.3 + (i === 1 ? 0.16 : 0), bz - 0.6 + i * 0.42, bx + 0.5, 0.56 + (i === 1 ? 0.16 : 0), bz - 0.24 + i * 0.42, { tint: [0.74, 0.7, 0.66], uvScale: 0.9 });
    }
    mb.box('wood_dark', bx - 0.04, 0.28, bz + 0.9, bx + 0.04, 0.36, bz + 1.8, { tint: [0.86, 0.72, 0.54], uvScale: 0.8 });
  }
};

B.lotus = (mb, fx, p, env) => {
  const [wx, wy, wz] = env.at(0, 0.025, 0);
  // 水面浮叶（平铺贴片）
  for (let i = 0; i < 5; i++) {
    const a = seeded(p.x, p.z, i) * Math.PI * 2, rr = 0.25 + seeded(p.x, p.z, i + 9) * 1.25;
    const s = 0.85 + seeded(p.x, p.z, i + 21) * 0.55;
    addDecal(fx, 'lotus_pad', wx + Math.cos(a) * rr, wy + i * 0.002, wz + Math.sin(a) * rr * 0.8, 1.25 * s, 0.92 * s, [1.0, 0.98 + (i % 2) * 0.05, 0.92, 0.97], { additive: false, rot: seeded(p.x, p.z, i + 33) * 6.28, flat: true });
  }
  // 荷花（立叶间）
  for (let i = 0; i < 2; i++) {
    const a = seeded(p.x, p.z, i + 50) * Math.PI * 2, rr = 0.3 + seeded(p.x, p.z, i + 60) * 0.9;
    const s = 0.75 + seeded(p.x, p.z, i + 70) * 0.35;
    addItem(fx, 'lotus_flower', wx + Math.cos(a) * rr, wy - 0.06, wz + Math.sin(a) * rr * 0.8, { w: 0.62 * s, h: 0.52 * s, sway: 0.35, tint: [1.04, 0.96, 0.98] });
  }
};

B.reeds = (mb, fx, p, env) => {
  const kind = p.type === 'reeds_b' || p.b === true ? 'reeds_b' : 'reeds';
  for (let i = 0; i < (kind === 'reeds' ? 4 : 3); i++) {
    const a = seeded(p.x, p.z, i) * Math.PI * 2, rr = i === 0 ? 0 : 0.3 + seeded(p.x, p.z, i + 5) * 0.55;
    const [wx, wy, wz] = env.at(Math.cos(a) * rr, 0, Math.sin(a) * rr * 0.7);
    const w = kind === 'reeds' ? 1.15 + seeded(p.x, p.z, i + 3) * 0.35 : 0.95 + seeded(p.x, p.z, i + 3) * 0.3;
    addItem(fx, kind, wx, wy - 0.04, wz, { w, h: w * 1.45, sway: 0.7, tint: [1.0, 0.98 + (i % 2) * 0.06, 0.92] });
  }
};
// 第二套芦苇贴图作为独立道具类型登记（工厂内部按 p.type 选贴图）
B.reeds_b = B.reeds;

const rockProp = (mb, fx, p, env, opts) => {
  const s = (p.scale ?? 1) * (opts.scale ?? 1);
  const sd = seeded(p.x, p.z, 7);
  rock(mb, {
    tex: opts.tex || 'stone_wall_dark', x: (sd - 0.5) * 0.25, y: opts.lift ?? -0.28 * s, z: (seeded(p.x, p.z, 9) - 0.5) * 0.2,
    rx: (opts.rx ?? 0.95) * s, ry: (opts.ry ?? 0.78) * s, rz: (opts.rz ?? 0.82) * s, seed: p.x * 13.7 + p.z * 7.3,
    tint: opts.tint || [0.82, 0.86, 0.94], rough: opts.rough ?? 0.26, flat: opts.flat ?? 0.8,
  });
  if (opts.moss) {
    for (let i = 0; i < 3; i++) {
      const a = seeded(p.x, p.z, i + 40) * 6.28;
      mb.box('ground_field', Math.cos(a) * 0.42 * s - 0.2, 0.28 * s, Math.sin(a) * 0.32 * s - 0.16, Math.cos(a) * 0.42 * s + 0.2, 0.4 * s, Math.sin(a) * 0.32 * s + 0.16, { tint: [0.72, 0.92, 0.56], uvScale: 1.4 });
    }
  }
};
B.boulder = (mb, fx, p, env) => rockProp(mb, fx, p, env, { rx: 1.25, ry: 0.95, rz: 1.05, lift: -0.3, tint: [0.84, 0.88, 0.94], moss: true, rough: 0.24 });
B.stream_rock = (mb, fx, p, env) => rockProp(mb, fx, p, env, { rx: 0.72, ry: 0.46, rz: 0.62, lift: -0.22, tint: [0.76, 0.82, 0.9], rough: 0.24, flat: 0.9 });
B.pond_rock = (mb, fx, p, env) => rockProp(mb, fx, p, env, { rx: 0.66, ry: 0.5, rz: 0.6, lift: -0.24, tint: [0.9, 0.9, 0.86], moss: true, rough: 0.22, flat: 0.9 });

B.tea_table = (mb, fx, p, env) => {
  // 桌
  mb.box('wood_plank', -0.6, 0.5, -0.4, 0.6, 0.57, 0.4, { tint: [1.08, 0.9, 0.68], uvScale: 0.7 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) mb.box('wood_dark', sx * 0.5 - 0.05, 0, sz * 0.3 - 0.05, sx * 0.5 + 0.05, 0.5, sz * 0.3 + 0.05, { tint: T.WOOD_DARK, uvScale: 0.8 });
  // 茶具
  mb.cylinder('wood_dark', 0.05, 0.57, -0.05, 0.13, 0.17, 8, { tint: [0.58, 0.78, 0.68], top: false, uvScale: 1.4 });
  mb.cylinder('wood_dark', 0.05, 0.74, -0.05, 0.07, 0.05, 8, { tint: [0.52, 0.72, 0.62], top: true, uvScale: 1.4 });
  mb.box('wood_dark', 0.16, 0.66, -0.03, 0.3, 0.7, 0.02, { tint: [0.58, 0.78, 0.68], uvScale: 1.4 });
  for (const [cx, cz] of [[-0.3, 0.1], [-0.14, -0.2], [0.32, 0.16]]) mb.cylinder('wood_dark', cx, 0.57, cz, 0.045, 0.07, 7, { tint: [0.92, 0.92, 0.86], top: true, topTint: [0.5, 0.34, 0.22], uvScale: 1.6 });
  // 茶点碟
  mb.cylinder('wood_dark', -0.28, 0.57, 0.06, 0.15, 0.025, 9, { tint: [0.88, 0.9, 0.92], top: true, topTint: [0.95, 0.78, 0.5], uvScale: 1.4 });
  // 石凳 / 木凳
  for (const [sx, sz, ry] of [[-0.95, 0.05, 0.06], [0.95, -0.02, -0.08]]) {
    mb.push(); mb.translate(sx, 0, sz); mb.rotateY(ry);
    mb.cylinder('stone_wall', 0, 0, 0, 0.24, 0.4, 9, { tint: T.STONE_WARM, top: true, topTint: [0.96, 0.93, 0.88], uvScale: 0.9 });
    mb.pop();
  }
  // 油纸伞
  mb.push(); mb.translate(0.95, 0, -0.55);
  mb.cylinder('wood_dark', 0, 0, 0, 0.045, 2.3, 6, { tint: T.WOOD_DARK, top: false, uvScale: 0.9 });
  mb.cone('plaster', 0, 1.86, 0, 1.32, 0.5, 12, { tint: [1.34, 0.62, 0.46], uvScale: 0.8 });
  mb.cylinder('wood_dark', 0, 2.34, 0, 0.08, 0.1, 6, { tint: T.WOOD_BLACK, top: true, uvScale: 0.9 });
  mb.pop();
  // 石灯 / 蜡烛
  const li = addLight(fx, ...env.at(0.05, 0.9, 0.05), 3.6, [1.0, 0.66, 0.36], 0.7, 0.16);
  addGlow(fx, ...env.at(0.05, 0.86, 0.2), 1.3, [1.0, 0.62, 0.3], 0.4, { flicker: 0.22, light: li });
};

B.banner_pole = (mb, fx, p, env) => {
  mb.cylinder('stone_wall', 0, -0.08, 0, 0.24, 0.24, 8, { tint: T.STONE_COOL, top: true, uvScale: 0.8 });
  mb.cylinder('wood_dark', 0, 0.14, 0, 0.075, 4.15, 8, { tint: T.WOOD_DARK, top: false, uvScale: 0.8 });
  mb.box('wood_dark', -0.05, 4.2, -0.05, 0.05, 4.42, 0.05, { tint: T.GOLD, uvScale: 0.8 });
  mb.box('wood_dark', -0.04, 3.72, 0.04, 0.04, 3.8, 0.78, { tint: T.WOOD_DARK, uvScale: 0.6 });
  mb.box('wood_dark', -0.02, 3.9, 0.04, 0.02, 3.94, 0.8, { tint: T.WOOD_BLACK, uvScale: 0.6 });
  bannerCloth(mb, p.kind || 'banner_tea', 0.0, 3.66, 0.42, 0.62, 1.36, { tint: [1.04, 0.98, 0.92] });
  // 流苏
  mb.box('wood_dark', 0.0 - 0.04, 2.2, 0.42 - 0.04, 0.0 + 0.04, 2.32, 0.42 + 0.04, { tint: T.GOLD, uvScale: 0.8 });
};

B.weapon_rack = (mb, fx, p, env) => {
  // 兵器架
  for (const sx of [-1, 1]) {
    mb.box('wood_dark', sx * 0.8 - 0.06, 0, -0.22, sx * 0.8 + 0.06, 1.45, 0.22, { tint: T.WOOD_DARK, uvScale: 0.6 });
    mb.box('wood_dark', sx * 0.8 - 0.08, 0, -0.32, sx * 0.8 + 0.08, 0.12, 0.32, { tint: T.WOOD_DARK, uvScale: 0.6 });
  }
  for (const y of [0.52, 1.16]) mb.box('wood_dark', -0.92, y, -0.05, 0.92, y + 0.09, 0.07, { tint: T.WOOD_MID, uvScale: 0.6 });
  // 三把长兵
  for (let i = 0; i < 3; i++) {
    const x = -0.48 + i * 0.48;
    mb.box('wood_dark', x - 0.035, 0.06, -0.04, x + 0.035, 2.25, 0.035, { tint: [0.82, 0.72, 0.62], uvScale: 0.8 });
    if (i === 1) {
      // 关刀
      mb.box('stone_wall_dark', x - 0.03, 2.2, -0.05, x + 0.03, 2.86, 0.04, { tint: [1.0, 1.02, 1.1], uvScale: 1.4 });
      mb.box('stone_wall_dark', x + 0.02, 2.56, -0.04, x + 0.2, 2.92, 0.03, { tint: [1.05, 1.08, 1.16], uvScale: 1.4 });
      mb.box('wood_dark', x - 0.07, 2.14, -0.07, x + 0.07, 2.2, 0.06, { tint: T.GOLD, uvScale: 0.9 });
    } else {
      // 枪 / 戟
      mb.box('stone_wall_dark', x - 0.04, 2.25, -0.035, x + 0.04, 2.62, 0.035, { tint: [1.02, 1.06, 1.14], uvScale: 1.4 });
      mb.cone('stone_wall_dark', x, 2.62, 0, 0.055, 0.26, 4, { tint: [1.05, 1.08, 1.16], uvScale: 1.4 });
      if (i === 2) mb.box('stone_wall_dark', x + 0.04, 2.3, -0.02, x + 0.2, 2.56, 0.02, { tint: [1.0, 1.04, 1.12], uvScale: 1.4 });
      mb.box('wood_dark', x - 0.06, 2.2, -0.06, x + 0.06, 2.26, 0.05, { tint: [1.45, 0.42, 0.34], uvScale: 0.9 });
    }
  }
  // 盾牌靠架
  mb.cylinder('wood_plank', 1.15, 0.02, 0.25, 0.42, 0.07, 12, { tint: [1.06, 0.84, 0.6], top: true, topTint: [1.16, 0.92, 0.62], uvScale: 0.8 });
  mb.cylinder('wood_dark', 1.15, 0.09, 0.25, 0.12, 0.04, 8, { tint: T.IRON, top: true, uvScale: 0.9 });
};

B.anvil = (mb, fx, p, env) => {
  mb.cylinder('wood_dark', 0, 0, 0, 0.4, 0.48, 10, { tint: [0.96, 0.78, 0.56], top: true, topTint: [1.0, 0.84, 0.6], uvScale: 0.8 });
  mb.box('stone_wall_dark', -0.3, 0.48, -0.16, 0.26, 0.68, 0.16, { tint: [0.62, 0.66, 0.76], uvScale: 1.0 });
  mb.box('stone_wall_dark', -0.42, 0.68, -0.13, 0.5, 0.86, 0.13, { tint: [0.7, 0.74, 0.84], uvScale: 1.0 });
  mb.box('stone_wall_dark', 0.5, 0.72, -0.07, 0.82, 0.82, 0.07, { tint: [0.68, 0.72, 0.82], uvScale: 1.0 });
  mb.cone('stone_wall_dark', -0.42, 0.68, 0, 0.13, 0.2, 6, { tint: [0.66, 0.7, 0.8], uvScale: 1.0 });
  // 铁锤
  mb.box('wood_dark', 0.05, 0.86, -0.02, 0.42, 0.92, 0.04, { tint: [0.9, 0.76, 0.58], uvScale: 0.9 });
  mb.box('stone_wall_dark', 0.38, 0.83, -0.09, 0.52, 1.01, 0.11, { tint: [0.5, 0.54, 0.64], uvScale: 1.1 });
};

B.herb_rack = (mb, fx, p, env) => {
  for (const sx of [-1, 1]) {
    mb.box('wood_dark', sx * 0.78 - 0.06, 0, -0.3, sx * 0.78 + 0.06, 1.5, 0.3, { tint: T.WOOD_DARK, uvScale: 0.6 });
    mb.box('wood_dark', sx * 0.78 - 0.08, 0, -0.4, sx * 0.78 + 0.08, 0.1, 0.4, { tint: T.WOOD_DARK, uvScale: 0.6 });
  }
  const herbCols = [[0.88, 1.06, 0.52], [1.24, 0.96, 0.44], [1.24, 0.62, 0.5], [0.8, 1.0, 0.6]];
  for (let s = 0; s < 2; s++) {
    const y = 0.62 + s * 0.62;
    for (const sz of [-0.2, 0.2]) {
      mb.box('wood_dark', -0.92, y - 0.05, sz - 0.035, 0.92, y + 0.03, sz + 0.035, { tint: [0.98, 0.84, 0.66], uvScale: 0.6 });
      for (let k = 0; k < 5; k++) {
        const hx = -0.66 + k * 0.33, tint = herbCols[(k + s + (sz > 0 ? 1 : 0)) % 4];
        mb.box('wood_plank_v', hx - 0.11, y + 0.03, sz - 0.11, hx + 0.11, y + 0.26, sz + 0.11, { tint, uvScale: 1.4 });
      }
    }
  }
  mb.box('wood_plank', -0.94, 1.5, -0.42, 0.94, 1.56, 0.42, { tint: [0.94, 0.8, 0.6], uvScale: 0.6 });
  // 顶上晾晒的笸箩
  for (const [bx, bc] of [[-0.45, [1.5, 1.1, 0.4]], [0.3, [0.94, 1.12, 0.56]]]) {
    mb.cylinder('wood_plank', bx, 1.56, 0.05, 0.3, 0.07, 9, { tint: [1.26, 1.04, 0.68], top: true, topTint: bc, uvScale: 1.1 });
  }
};

B.basket = (mb, fx, p, env) => {
  const sd = seeded(p.x, p.z, 11);
  const cols = [[1.5, 0.56, 0.32], [1.36, 1.06, 0.38], [0.74, 1.0, 0.46], [1.42, 0.86, 0.62]];
  basket(mb, 0, 0, 1.0, cols[Math.floor(sd * 4)]);
  if (sd > 0.45) basket(mb, 0.55, 0.2, 0.72, cols[(Math.floor(sd * 4) + 1) % 4]);
};

B.pier_sign = (mb, fx, p, env) => {
  for (const sx of [-1, 1]) post(mb, 'wood_dark', sx * 0.62, 0, -0.1, 1.86, 0.12, T.WOOD_DARK);
  board(mb, env, 'pier_sign_text', '雾隐渡口 · 候船处', { w: 1.72, h: 0.46, y: 1.56, z: 0.1, fontSize: 34 });
  board(mb, env, 'pier_sign_text2', '末班渡船 · 暮色时分', { w: 1.5, h: 0.34, y: 1.12, z: 0.06, fontSize: 26, bg: '#3c2f26', fg: '#e2d4b4', wood: [0.56, 0.46, 0.38] });
  mb.cylinder('wood_dark', 0, 1.86, -0.1, 0.1, 0.08, 8, { tint: T.GOLD, top: true, uvScale: 0.8 });
  // 石堆
  rock(mb, { tex: 'stone_wall_dark', x: 0.75, y: -0.15, z: 0.12, rx: 0.36, ry: 0.3, rz: 0.34, seed: 7.7, tint: [0.86, 0.9, 0.96] });
};

B.prayer_flags = (mb, fx, p, env) => {
  const span = p.span ?? 7.2, half = span / 2, h = 3.35;
  for (const sx of [-1, 1]) {
    mb.cylinder('stone_wall_dark', sx * half, -0.2, 0, 0.3, 0.5, 8, { tint: T.STONE_COOL, top: true, uvScale: 0.8 });
    mb.cylinder('wood_dark', sx * half, 0.2, 0, 0.085, h, 8, { tint: T.WOOD_DARK, top: false, uvScale: 0.8 });
    mb.cylinder('wood_dark', sx * half, h + 0.2, 0, 0.13, 0.1, 8, { tint: T.GOLD, top: true, uvScale: 0.8 });
    mb.cone('wood_dark', sx * half, h + 0.3, 0, 0.12, 0.28, 8, { tint: T.GOLD, uvScale: 0.8 });
  }
  const sag = 0.85;
  const pt = (t) => [-half + span * t, h - Math.sin(Math.PI * t) * sag, 0];
  const cols = [[0.5, 0.72, 1.02], [1.32, 1.28, 1.16], [1.5, 0.46, 0.38], [0.58, 0.98, 0.66], [1.55, 1.24, 0.42]];
  const n = 11;
  for (let i = 0; i < n; i++) {
    const t0 = i / n, t1 = (i + 1) / n;
    const a = pt(t0), b = pt(t1);
    mb.box('rope', a[0], a[1] - 0.025, -0.025, b[0], a[1] + 0.025, 0.025, { tint: [1.0, 0.9, 0.7], uvScale: 1.4 });
  }
  for (let i = 0; i < 14; i++) {
    const t = (i + 0.5) / 14, a = pt(t), c = cols[i % 5];
    const fw = 0.4, fh = 0.48 + (i % 3) * 0.06;
    const dr = (seeded(i, p.x, 3) - 0.5) * 0.3;
    mb.quadUV('plaster', [a[0] - fw / 2, a[1] - fh, 0.03], [a[0] + fw / 2 + dr, a[1] - fh - 0.06, 0.09], [a[0] + fw / 2, a[1], 0.03], [a[0] - fw / 2, a[1], 0.03], [0, 0, 1, 1], [c[0], c[1], c[2], 0.22]);
    mb.quadUV('plaster', [a[0] + fw / 2, a[1] - fh - 0.06, 0.075], [a[0] - fw / 2, a[1] - fh, 0.02], [a[0] - fw / 2, a[1], 0.02], [a[0] + fw / 2, a[1], 0.025], [0, 0, 1, 1], [c[0] * 0.72, c[1] * 0.72, c[2] * 0.72, 0.22]);
  }
  const [gx, gy, gz] = env.at(0, h - sag, 0.1);
  addGlow(fx, gx, gy + 0.2, gz, 3.6, [0.72, 0.82, 0.95], 0.22, { flicker: 0.2, tex: 'glow_soft' });
};

B.chest = (mb, fx, p, env) => {
  const wood = [1.08, 0.8, 0.52], band = [1.6, 1.22, 0.46], dark = [0.7, 0.5, 0.36];
  mb.box('wood_plank', -0.48, 0, -0.32, 0.48, 0.42, 0.32, { tint: wood, uvScale: 0.8 });
  // 拱盖（用两层收分盒体近似）
  mb.box('wood_plank', -0.5, 0.42, -0.34, 0.5, 0.56, 0.34, { tint: wood, uvScale: 0.8 });
  mb.box('wood_plank', -0.46, 0.56, -0.3, 0.46, 0.68, 0.3, { tint: [wood[0] * 0.96, wood[1] * 0.96, wood[2] * 0.96], uvScale: 0.8 });
  mb.box('wood_plank', -0.36, 0.68, -0.22, 0.36, 0.75, 0.22, { tint: [wood[0] * 0.92, wood[1] * 0.92, wood[2] * 0.92], uvScale: 0.8 });
  // 包边与锁
  for (const x of [-0.34, 0.34]) {
    mb.box('wood_dark', x - 0.06, 0, -0.35, x + 0.06, 0.58, 0.35, { tint: band, uvScale: 0.9 });
    mb.box('wood_dark', x - 0.055, 0.58, -0.31, x + 0.055, 0.7, 0.31, { tint: band, uvScale: 0.9 });
    mb.box('wood_dark', x - 0.045, 0.7, -0.23, x + 0.045, 0.77, 0.23, { tint: band, uvScale: 0.9 });
  }
  for (const y of [0.05, 0.4, 0.46]) mb.box('wood_dark', -0.5, y, 0.335, 0.5, y + 0.06, 0.36, { tint: dark, uvScale: 0.9 });
  mb.box('wood_dark', -0.12, 0.38, 0.345, 0.12, 0.58, 0.4, { tint: band, uvScale: 1.0 });
  mb.box('wood_dark', -0.045, 0.44, 0.4, 0.045, 0.54, 0.42, { tint: [0.3, 0.26, 0.22], uvScale: 1.0 });
  const [gx, gy, gz] = env.at(0, 0.55, 0.3);
  addGlow(fx, gx, gy, gz, 1.6, [1.0, 0.82, 0.42], 0.28 + (p.id === 'chest_grove' ? 0.1 : 0), { flicker: 0.22, tex: 'glow_soft' });
};

B.ruin_pillar = (mb, fx, p, env) => {
  const stone = [0.82, 0.86, 0.94];
  const broken = p.broken || seeded(p.x, p.z, 2) > 0.55;
  mb.box('stone_wall', -0.5, -0.2, -0.5, 0.5, 0.32, 0.5, { tint: stone, uvScale: 0.7, topTint: [0.9, 0.92, 0.96] });
  mb.cylinder('stone_wall', 0, 0.32, 0, 0.4, 0.26, 10, { tint: [0.76, 0.8, 0.9], top: true, uvScale: 0.8 });
  const tiers = broken ? 2 : 4;
  for (let i = 0; i < tiers; i++) {
    const off = (seeded(p.x + i, p.z, 4) - 0.5) * 0.12;
    mb.cylinder('stone_wall', off, 0.58 + i * 0.78, off * 0.5, 0.34 - i * 0.015, 0.76, 10, { tint: [0.86 + (i % 2) * 0.04, 0.9, 0.98], top: true, uvScale: 0.8 });
    if (i === 0) mb.box('stone_wall', -0.42 + off, 1.28, -0.42, 0.42 + off, 1.38, 0.42, { tint: T.GOLD, uvScale: 0.8 });
  }
  if (!broken) mb.box('stone_wall', -0.56, 0.58 + tiers * 0.78, -0.56, 0.56, 0.58 + tiers * 0.78 + 0.22, 0.56, { tint: [0.84, 0.88, 0.96], uvScale: 0.7 });
  // 苔藓与碎石
  for (let i = 0; i < 3; i++) {
    const a = seeded(p.x, p.z, i + 20) * 6.28, rr = 0.34 + seeded(p.x, p.z, i + 30) * 0.2;
    mb.box('ground_field', Math.cos(a) * rr - 0.12, 0.3 + seeded(p.x, p.z, i + 40) * 0.7, Math.sin(a) * rr - 0.12, Math.cos(a) * rr + 0.12, 0.46 + seeded(p.x, p.z, i + 40) * 0.7, Math.sin(a) * rr + 0.12, { tint: [0.66, 0.88, 0.54], uvScale: 1.5 });
  }
  for (let i = 0; i < 4; i++) {
    const a = seeded(p.x, p.z, i + 50) * 6.28, rr = 0.7 + seeded(p.x, p.z, i + 60) * 0.5;
    rock(mb, { tex: 'stone_wall', x: Math.cos(a) * rr, y: -0.1, z: Math.sin(a) * rr * 0.8, rx: 0.16 + seeded(p.x, p.z, i) * 0.12, ry: 0.12, rz: 0.15, seed: i * 3.3 + p.x, tint: [0.84, 0.88, 0.96], rough: 0.3 });
  }
  // 幽蓝灵火
  const [gx, gy, gz] = env.at(0, 1.15, 0.4);
  const li = addLight(fx, gx, gy + 0.3, gz, 4.8, SPIRIT_LIGHT, 0.55, 0.3);
  addFlame(fx, gx, gy, gz, 0.72, { color: [0.56, 0.84, 1.0], intensity: 0.85, light: li, rate: 5 });
  addGlow(fx, gx, gy + 0.3, gz, 2.8, [0.42, 0.72, 1.0], 0.5, { flicker: 0.3, light: li });
};

B.ruin_gate = (mb, fx, p, env) => {
  const stone = [0.8, 0.84, 0.94], stoneW = [0.9, 0.9, 0.94], moss = [0.62, 0.84, 0.54];
  const postX = [3.4, 6.0];
  // 四柱（内高外低）
  for (const sx of [-1, 1]) {
    for (let k = 0; k < 2; k++) {
      const x = sx * postX[k], w = k === 0 ? 0.62 : 0.54, h = k === 0 ? 5.15 : 4.15;
      mb.box('stone_wall_dark', x - w / 2 - 0.16, -0.25, -w / 2 - 0.16, x + w / 2 + 0.16, 0.5, w / 2 + 0.16, { tint: stone, uvScale: 0.6, topTint: [0.9, 0.92, 0.96] });
      mb.box('stone_wall', x - w / 2, 0.5, -w / 2, x + w / 2, h, w / 2, { tint: stone, uvScale: 0.6 });
      mb.box('stone_wall_dark', x - w / 2 - 0.09, h - 0.34, -w / 2 - 0.09, x + w / 2 + 0.09, h - 0.14, w / 2 + 0.09, { tint: stoneW, uvScale: 0.6 });
      mb.box('stone_wall_dark', x - w / 2 - 0.06, h, -w / 2 - 0.06, x + w / 2 + 0.06, h + 0.22, w / 2 + 0.06, { tint: [0.82, 0.84, 0.9], uvScale: 0.6 });
      // 苔藓与风化
      for (let i = 0; i < 3; i++) {
        const y0 = 0.55 + seeded(x + i, h, 5) * (h - 1.4), side = i % 2 ? 1 : -1;
        mb.box('ground_field', x - w / 2 * 0.6, y0, side * (w / 2 + 0.015), x + w / 2 * 0.6, y0 + 0.34, side * (w / 2 + 0.045), { tint: moss, uvScale: 1.6 });
      }
    }
  }
  // 额枋（上下两道）
  mb.box('stone_wall_dark', -6.75, 3.92, -0.3, 6.75, 4.36, 0.3, { tint: [0.78, 0.82, 0.92], uvScale: 0.55 });
  mb.box('stone_wall_dark', -6.75, 3.92, 0.3, 6.75, 4.06, 0.38, { tint: [0.88, 0.9, 0.96], uvScale: 0.6 });
  mb.box('stone_wall_dark', -4.35, 4.82, -0.3, 4.35, 5.14, 0.3, { tint: [0.8, 0.84, 0.94], uvScale: 0.55 });
  // 匾额
  plaque(mb, p.sign || 'sign_wild', 0, 4.62, 0.34, 4.35, { h: 1.5, boardTint: [0.4, 0.42, 0.48], frame: 0.13 });
  // 顶部石檐与瓦顶
  chineseRoof(mb, {
    x0: -4.9, z0: -0.86, x1: 4.9, z1: 0.94, eaveY: 5.2, ridgeY: 5.98, tex: 'roof_tiles_dark', tint: [0.86, 0.93, 0.88],
    upturn: 0.34, inset: 1.5, rows: 2, cols: 5, ridgeCap: 0.22, capTint: [0.66, 0.74, 0.7], ridgeTint: [0.6, 0.68, 0.66],
  });
  // 石檐上的苔藓与垂藤
  for (let i = 0; i < 5; i++) {
    const x = -4.2 + i * 2.1, y = 5.24, z = 0.9 - (i % 2) * 0.22;
    mb.box('ground_field', x - 0.42, y - 0.1, z - 0.06, x + 0.42, y - 0.02, z + 0.06, { tint: moss, uvScale: 1.6 });
    if (i % 2 === 0) mb.box('ground_field', x - 0.08, y - 0.62, z - 0.04, x + 0.08, y - 0.08, z + 0.04, { tint: [0.56, 0.8, 0.5], uvScale: 1.8 });
  }
  // 外侧柱头石灯（幽蓝灵火）
  for (const sx of [-1, 1]) {
    const [gx, gy, gz] = env.at(sx * 6.0, 4.52, 0);
    const li = addLight(fx, gx, gy, gz, 4.8, SPIRIT_LIGHT, 0.6, 0.3);
    addFlame(fx, gx, gy - 0.06, gz, 0.75, { color: [0.56, 0.86, 1.0], intensity: 0.9, light: li, rate: 5 });
    addGlow(fx, gx, gy + 0.2, gz, 3.0, [0.42, 0.72, 1.0], 0.52, { flicker: 0.3, light: li });
    mb.cylinder('stone_wall_dark', sx * 6.0, 4.37, 0, 0.3, 0.16, 8, { tint: [0.72, 0.76, 0.86], top: true, uvScale: 0.7 });
  }
  // 柱脚草丛
  for (const [ix, iz, k] of [[-5.9, 0.6, 'bush_green'], [6.1, 0.5, 'bush_green'], [-3.1, 0.55, 'grass_tuft']]) {
    const [ixw, iyw, izw] = env.at(ix, 0, iz);
    addItem(fx, k, ixw, iyw - 0.02, izw, { w: k === 'bush_green' ? 1.9 : 0.9, h: k === 'bush_green' ? 1.45 : 0.9, sway: 0.4 });
  }
};

B.gate = (mb, fx, p, env) => {
  const stone = [0.9, 0.94, 1.02], stoneW = [1.08, 1.04, 0.96];
  const inner = 2.45, outer = 5.7;
  for (const sx of [-1, 1]) {
    for (const [dist, h, r] of [[inner, 4.75, 0.28], [outer, 4.05, 0.33]]) {
      const x = sx * dist;
      mb.cylinder('stone_wall', x, -0.3, 0, r * 1.75, 0.55, 10, { tint: stone, top: true, topTint: [0.9, 0.92, 0.98], uvScale: 0.7 });
      mb.cylinder('stone_wall', x, 0.25, 0, r * 1.15, 0.2, 10, { tint: stoneW, top: true, uvScale: 0.7 });
      mb.cylinder('stone_wall_warm', x, 0.45, 0, r, h - 0.45, 10, { tint: stone, top: false, uvScale: 0.65 });
      mb.cylinder('stone_wall_warm', x, h, 0, r * 1.3, 0.2, 10, { tint: stoneW, top: true, uvScale: 0.65 });
      mb.cylinder('stone_wall_warm', x, h + 0.2, 0, r * 1.6, 0.16, 10, { tint: [1.14, 1.06, 0.94], top: true, uvScale: 0.65 });
      mb.cone('stone_wall_warm', x, h + 0.36, 0, r * 1.15, 0.42, 10, { tint: [1.06, 1.0, 0.92], uvScale: 0.65 });
      // 苔痕
      mb.cylinder('ground_field', x, 0.42, 0, r * 1.02, 0.24, 10, { tint: [0.7, 0.9, 0.56], top: false, uvScale: 1.6 });
    }
  }
  // 额枋：下枋（通长）+ 上枋（内柱间）+ 花板
  mb.box('wood_dark', -6.4, 3.3, -0.24, 6.4, 3.74, 0.24, { tint: [1.12, 0.5, 0.4], uvScale: 0.5 });
  mb.box('wood_dark', -6.25, 3.74, -0.2, 6.25, 3.84, 0.2, { tint: T.GOLD, uvScale: 0.5 });
  mb.box('wood_dark', -6.3, 4.14, -0.22, 6.3, 4.52, 0.22, { tint: [1.08, 0.46, 0.38], uvScale: 0.5 });
  mb.box('wood_dark', -6.15, 4.52, -0.18, 6.15, 4.6, 0.18, { tint: T.GOLD, uvScale: 0.5 });
  // 两侧花板（青绿彩画）
  for (const sx of [-1, 1]) {
    mb.box('wood_dark', sx * 4.1 - 1.45, 3.84, -0.12, sx * 4.1 + 1.45, 4.14, 0.12, { tint: [0.62, 0.92, 0.84], uvScale: 0.6 });
    mb.box('wood_dark', sx * 4.1 - 0.36, 3.86, -0.14, sx * 4.1 + 0.36, 4.12, 0.14, { tint: T.GOLD, uvScale: 0.7 });
  }
  // 匾额
  plaque(mb, p.sign || 'sign_gate', 0, 3.88, 0.3, 4.05, { h: 1.42, boardTint: [0.34, 0.24, 0.2], frame: 0.1 });
  // 小披檐
  chineseRoof(mb, {
    x0: -4.25, z0: -0.72, x1: 4.25, z1: 0.82, eaveY: 4.6, ridgeY: 5.28, tex: 'roof_tiles_dark', tint: [0.98, 0.96, 0.95],
    upturn: 0.34, inset: 1.05, rows: 2, cols: 5, ridgeCap: 0.2, capTint: T.GOLD, ridgeTint: [0.68, 0.72, 0.82],
  });
  // 内侧两柱的小瓦帽
  for (const sx of [-1, 1]) {
    chineseRoof(mb, {
      x0: sx * inner - 0.62, z0: -0.5, x1: sx * inner + 0.62, z1: 0.5, eaveY: 5.08, ridgeY: 5.46, tex: 'roof_tiles_dark', tint: [0.96, 0.94, 0.94],
      upturn: 0.2, inset: 0.3, rows: 1, cols: 2, ridgeCap: 0.12, capTint: T.GOLD, ridgeTint: [0.68, 0.72, 0.82], noRidge: true,
    });
  }
  // 灯笼 ×2
  for (const sx of [-1, 1]) lanternAt(mb, fx, sx * 1.72, 3.12, 0.36, 0.5, { at: env.at, radius: 7.5, intensity: 1.1, cord: 0.0, glow: 0.58 });
  // 柱上朱漆幡
  for (const sx of [-1, 1]) bannerCloth(mb, 'banner_travel', sx * inner, 3.16, 0.3, 0.52, 1.15, { tint: [1.06, 0.98, 0.92] });
};

// 瀑布（由场景特效层绘制动态水流，这里只登记）
B.waterfall = (mb, fx, p, env) => {
  if (fx.falls) {
    const [wx, wy, wz] = env.at(0, 0, 0);
    fx.falls.push({ x: wx, yTop: 0.42, yBottom: -0.06, z: wz + 0.98, w: 1.85 });
    fx.falls.push({ x: wx - 0.55, yTop: 0.38, yBottom: -0.02, z: wz + 1.02, w: 0.7 });
    fx.falls.push({ x: wx + 0.6, yTop: 0.4, yBottom: -0.02, z: wz + 1.0, w: 0.62 });
    // 落水潭与溅沫
    const [sx, sy, sz] = env.at(0, 0.04, 1.5);
    for (let i = 0; i < 9; i++) {
      const a = seeded(p.x, p.z, i) * 6.28, rr = 0.3 + seeded(p.x, p.z, i + 10) * 1.1;
      addItem(fx, 'particle_foam', sx + Math.cos(a) * rr, sy + 0.05, sz + Math.sin(a) * rr * 0.7, { w: 0.45 + seeded(p.x, p.z, i + 20) * 0.5, h: 0.3, sway: 0.6, tint: [0.94, 0.98, 1.0] });
    }
    addSmoke(fx, sx, sy + 0.1, sz, { rate: 3.2, rise: 0.35, size: 0.75, alpha: 0.22, color: [0.86, 0.92, 0.96], life: 1.8, drift: 0.35, spread: 0.9 });
  }
};

export const PROPS = B;
export function buildProp(mb, fx, p, env) {
  const fn = B[p.type];
  if (!fn) return false;
  fn(mb, fx, p, env);
  return true;
}
export { board, barrel, basket, crate };
