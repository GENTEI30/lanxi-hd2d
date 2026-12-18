/**
 * 桥梁模型：溪上木桥（村内）与河上石拱桥（村外）。拱高与地面函数 groundYAt 完全一致。
 */
import { TILE, STEP_H, getHeight } from '../../data/maps/helpers.js';
import { T, addLight, addGlow, lanternAt, post } from './common.js';

/** 木桥：axis='x'（溪涧单格，沿 x 跨过），拱高小。 */
function buildWoodBridge(mb, fx, b0, deckBase) {
  const r = b0.tiles, arch = b0.arch ?? 0.1;
  const xa = r.x0 * TILE, xb = (r.x1 + 1) * TILE;
  const za = r.z0 * TILE + 0.04, zb = (r.z1 + 1) * TILE - 0.04;
  const L = xb - xa, W = zb - za;
  // 与 helpers.groundYAt 对桥面的抬升公式保持一致：base + arch * sin(πu)
  const yAt = (u) => deckBase + arch * Math.sin(Math.PI * u);
  const N = 10;
  // 桥台
  for (const [cx0, cx1] of [[xa - 0.5, xa + 0.12], [xb - 0.12, xb + 0.5]]) {
    mb.box('stone_wall_warm', cx0, -1.6, za - 0.18, cx1, deckBase - 0.05, zb + 0.18, { tint: T.STONE_COOL, uvScale: 0.6, topTint: [0.9, 0.9, 0.94] });
  }
  // 纵梁（沿拱的两道侧梁）
  for (const zz of [za + 0.1, zb - 0.1]) {
    for (let i = 0; i < N; i++) {
      const u0 = i / N, u1 = (i + 1) / N;
      const x0 = xa + L * u0, x1 = xa + L * u1, y0 = yAt(u0), y1 = yAt(u1);
      const hw = 0.1;
      mb.quad('wood_dark', [x0, y0 - 0.3, zz + hw], [x1, y1 - 0.3, zz + hw], [x1, y1 - 0.04, zz + hw], [x0, y0 - 0.04, zz + hw], { tint: T.WOOD_DARK, uvScale: 0.6 });
      mb.quad('wood_dark', [x1, y1 - 0.3, zz - hw], [x0, y0 - 0.3, zz - hw], [x0, y0 - 0.04, zz - hw], [x1, y1 - 0.04, zz - hw], { tint: [0.56, 0.46, 0.4], uvScale: 0.6 });
    }
  }
  // 桥面木板（横向铺设）
  for (let i = 0; i < N; i++) {
    const u0 = i / N, u1 = (i + 1) / N;
    const x0 = xa + L * u0, x1 = xa + L * u1, y0 = yAt(u0), y1 = yAt(u1);
    mb.quadUV('wood_plank', [x0, y0, zb], [x1, y1, zb], [x1, y1, za], [x0, y0, za], [0, 1, L / N * 1.6, 0], [1.06 - (i % 2) * 0.06, 0.9 - (i % 2) * 0.04, 0.72]);
    // 板厚
    mb.quad('wood_dark', [x0, y0 - 0.1, zb], [x1, y1 - 0.1, zb], [x1, y1 - 0.015, zb], [x0, y0 - 0.015, zb], { tint: [0.6, 0.48, 0.38], uvScale: 0.6 });
  }
  // 栏杆柱与扶手
  for (const [zz, side] of [[za + 0.1, -1], [zb - 0.1, 1]]) {
    const posts = [0.06, 0.5, 0.94];
    for (const u of posts) {
      const x = xa + L * u, y = yAt(u);
      post(mb, 'wood_dark', x, 0, zz, y + 0.98, 0.13, T.VERMILION_DK);
      mb.box('wood_dark', x - 0.11, y + 0.98, zz - 0.11, x + 0.11, y + 1.08, zz + 0.11, { tint: T.GOLD, uvScale: 0.7 });
    }
    // 扶手（沿拱弧）
    for (let i = 0; i < N; i++) {
      const u0 = i / N, u1 = (i + 1) / N;
      const x0 = xa + L * u0, x1 = xa + L * u1, y0 = yAt(u0) + 0.86, y1 = yAt(u1) + 0.86;
      const hw = 0.065;
      mb.quad('wood_dark', [x0, y0 - hw, zz + hw], [x1, y1 - hw, zz + hw], [x1, y1 + hw, zz + hw], [x0, y0 + hw, zz + hw], { tint: T.VERMILION_DK, uvScale: 0.6 });
      mb.quad('wood_dark', [x1, y1 - hw, zz - hw], [x0, y0 - hw, zz - hw], [x0, y0 + hw, zz - hw], [x1, y1 + hw, zz - hw], { tint: [0.86, 0.36, 0.3], uvScale: 0.6 });
      mb.quad('wood_dark', [x0, y0 + hw, zz - hw], [x1, y1 + hw, zz - hw], [x1, y1 + hw, zz + hw], [x0, y0 + hw, zz + hw], { tint: T.GOLD, uvScale: 0.6 });
    }
    // 栏板（格栅）
    for (const [ua, ub] of [[0.09, 0.47], [0.53, 0.91]]) {
      const pts = [];
      for (let k = 0; k <= 4; k++) { const u = ua + (ub - ua) * k / 4; pts.push([xa + L * u, yAt(u) + 0.1, zz]); }
      for (let k = 0; k < 4; k++) {
        const a = pts[k], c = pts[k + 1];
        const yT = yAt((ua + (ub - ua) * (k + 0.5) / 4)) + 0.86;
        if (side > 0) mb.quadUV('lattice_rail', [a[0], a[1], zz + 0.03], [c[0], c[1], zz + 0.03], [c[0], yT, zz + 0.03], [a[0], yT, zz + 0.03], [k / 4, 1, (k + 1) / 4, 0.18], T.VERMILION_DK);
        else mb.quadUV('lattice_rail', [c[0], c[1], zz - 0.03], [a[0], a[1], zz - 0.03], [a[0], yT, zz - 0.03], [c[0], yT, zz - 0.03], [k / 4, 1, (k + 1) / 4, 0.18], [0.82, 0.34, 0.3]);
      }
    }
  }
  // 桥头小灯笼（南侧两端）
  for (const u of [0.06, 0.94]) {
    const x = xa + L * u, y = yAt(u);
    lanternAt(mb, fx, x, y + 0.62, zb - 0.1 + 0.16, 0.26, {
      at: (lx, ly, lz) => [lx, ly, lz], radius: 4.8, intensity: 0.9, cord: 0.0, glow: 0.45,
    });
  }
}

/** 石拱桥：axis='z'（沿 z 跨河），多格宽。 */
function buildStoneBridge(mb, fx, b0, deckBase) {
  const r = b0.tiles, arch = b0.arch ?? 0.55;
  // tiles.x0..x1 横向（桥宽），z0..z1 跨越方向
  const zA = r.z0 * TILE, zB = (r.z1 + 1) * TILE;
  const xW0 = r.x0 * TILE, xW1 = (r.x1 + 1) * TILE; // 桥外沿
  const L = zB - zA, W = xW1 - xW0;
  const xa = xW0 + 0.62, xb = xW1 - 0.62; // 桥面净宽（两侧留石栏）
  const yDeck = (u) => deckBase + arch * Math.sin(Math.PI * u);
  const yIntra = (u) => deckBase - 0.32 + (arch + 0.03) * Math.sin(Math.PI * u);
  const N = 20;
  const stone = [1.04, 1.0, 0.94], stoneDk = [0.78, 0.8, 0.86], stoneLt = [1.12, 1.08, 1.0];
  // 桥面石板
  for (let i = 0; i < N; i++) {
    const u0 = i / N, u1 = (i + 1) / N;
    const z0 = zA + L * u0, z1 = zA + L * u1, y0 = yDeck(u0), y1 = yDeck(u1);
    mb.quadUV('ground_flagstone_c', [xa, y0, z1], [xb, y0, z1], [xb, y1, z0], [xa, y1, z0], [0, 0, (xb - xa) * 0.5, L / N * 0.5], [1.0, 1.0, 1.02]);
    // 桥面纵向侧沿（压边石）
    for (const [xx, s] of [[xa, 1], [xb, -1]]) {
      mb.quad('stone_wall_warm', [xx, y0 - 0.16, z1], [xx, y0 + 0.02, z1], [xx, y1 + 0.02, z0], [xx, y1 - 0.16, z0], { tint: s > 0 ? stoneDk : stoneDk, uvScale: 0.6 });
    }
  }
  // 两侧拱脸墙（外立面），以及内侧的拱腹
  for (const [xw, face] of [[xW0, -1], [xW1, 1]]) {
    for (let i = 0; i < N; i++) {
      const u0 = i / N, u1 = (i + 1) / N;
      const z0 = zA + L * u0, z1 = zA + L * u1;
      const lo0 = Math.max(yIntra(u0), deckBase - 0.95), lo1 = Math.max(yIntra(u1), deckBase - 0.95);
      const hi0 = yDeck(u0) - 0.04, hi1 = yDeck(u1) - 0.04;
      const uv0 = (u0 * L) * 0.5, uv1 = (u1 * L) * 0.5;
      if (face > 0) {
        mb.quadUV('stone_wall_warm', [xw, lo1, z1], [xw, lo0, z0], [xw, hi0, z0], [xw, hi1, z1], [uv1, lo1 * 0.45, uv0, hi0 * 0.45], stone);
      } else {
        mb.quadUV('stone_wall_warm', [xw, lo0, z0], [xw, lo1, z1], [xw, hi1, z1], [xw, hi0, z0], [uv0, lo0 * 0.45, uv1, hi1 * 0.45], stone);
      }
    }
  }
  // 拱腹（内弧面）与拱圈石
  for (let i = 0; i < N; i++) {
    const u0 = i / N, u1 = (i + 1) / N;
    const z0 = zA + L * u0, z1 = zA + L * u1, ya = yIntra(u0), yb = yIntra(u1);
    if (ya <= deckBase - 0.9 && yb <= deckBase - 0.9) continue;
    for (let k = 0; k < 4; k++) {
      const x0 = xa - 0.2 + (W - 0.0 + 0.4 - 1.24) * k / 4, x1 = xa - 0.2 + (W + 0.4 - 1.24) * (k + 1) / 4;
      mb.quadUV('stone_wall_dark', [x0, yb, z1], [x1, yb, z1], [x1, ya, z0], [x0, ya, z0], [0, 0, 0.6, 0.6], [0.62, 0.66, 0.74]);
    }
    // 拱圈石（浅色楔形带）
    for (const [xw, s] of [[xW0, -1], [xW1, 1]]) {
      const ox = xw + s * 0.015;
      const band = 0.32;
      if (s > 0) mb.quadUV('stone_wall', [ox, yb, z1], [ox, yb + band, z1], [ox, ya + band, z0], [ox, ya, z0], [0, 0, 0.5, 0.5], stoneLt);
      else mb.quadUV('stone_wall', [ox, yb + band, z1], [ox, yb, z1], [ox, ya, z0], [ox, ya + band, z0], [0, 0, 0.5, 0.5], stoneLt);
    }
  }
  // 桥墩
  for (const u of [0.24, 0.76]) {
    const zc = zA + L * u;
    mb.box('stone_wall_dark', xW0 + 0.25, deckBase - 0.98, zc - 0.5, xW1 - 0.25, yIntra(u) - 0.05, zc + 0.5, { tint: [0.7, 0.74, 0.82], uvScale: 0.55 });
    mb.box('stone_wall_dark', xW0 + 0.15, deckBase - 0.98, zc - 0.62, xW1 - 0.15, deckBase - 0.8, zc + 0.62, { tint: [0.62, 0.66, 0.74], uvScale: 0.55 });
  }
  // 石栏杆（两侧，沿拱弧分段）
  for (const [xr, s] of [[xW0 + 0.3, -1], [xW1 - 0.3, 1]]) {
    for (let i = 0; i < N; i++) {
      const u0 = i / N, u1 = (i + 1) / N;
      const z0 = zA + L * u0, z1 = zA + L * u1, y0 = yDeck(u0), y1 = yDeck(u1);
      // 栏板
      mb.box('stone_wall_warm', xr - 0.13, y0 - 0.05, z0, xr + 0.13, y0 + 0.62, z1, { tint: stone, uvScale: 0.6, topTint: [1.12, 1.08, 1.0] });
      // 扶手压顶
      mb.box('stone_wall', xr - 0.18, y0 + 0.62, z0 - 0.01, xr + 0.18, y0 + 0.76, z1 + 0.01, { tint: stoneLt, uvScale: 0.6 });
    }
    // 望柱（栏杆柱）
    for (const u of [0.0, 0.2, 0.4, 0.5, 0.6, 0.8, 1.0]) {
      const uu = Math.min(0.995, Math.max(0.005, u));
      const z = zA + L * uu, y = yDeck(uu);
      mb.box('stone_wall_warm', xr - 0.2, y - 0.1, z - 0.2, xr + 0.2, y + 0.98, z + 0.2, { tint: stoneLt, uvScale: 0.6 });
      mb.box('stone_wall_warm', xr - 0.24, y + 0.98, z - 0.24, xr + 0.24, y + 1.08, z + 0.24, { tint: [0.96, 0.94, 0.9], uvScale: 0.6 });
      mb.cone('stone_wall_warm', xr, y + 1.08, z, 0.16, 0.28, 8, { tint: [0.98, 0.96, 0.92], uvScale: 0.6 });
      // 苔痕
      if (u === 0.2 || u === 0.8) mb.box('ground_field', xr - 0.21, y - 0.02, z - 0.21, xr + 0.21, y + 0.34, z + 0.21, { tint: [0.66, 0.88, 0.54], uvScale: 1.6 });
    }
  }
  // 桥头石灯（南端两侧，暖光）
  for (const xr of [xW0 + 0.3, xW1 - 0.3]) {
    const u = 0.035, z = zA + L * u, y = yDeck(u) + 1.08;
    const li = addLight(fx, xr, y + 0.45, z, 5.2, [1.0, 0.66, 0.34], 0.9, 0.16);
    addGlow(fx, xr, y + 0.52, z, 2.3, [1.0, 0.62, 0.3], 0.5, { flicker: 0.16, light: li });
    mb.box('stone_wall_warm', xr - 0.17, y + 0.0, z - 0.17, xr + 0.17, y + 0.44, z + 0.17, { tint: [1.7, 1.24, 0.72], em: 0.9, uvScale: 0.8 });
    mb.box('stone_wall_warm', xr - 0.26, y + 0.44, z - 0.26, xr + 0.26, y + 0.56, z + 0.26, { tint: stoneLt, uvScale: 0.6 });
    mb.box('stone_wall_warm', xr - 0.1, y + 0.56, z - 0.1, xr + 0.1, y + 0.72, z + 0.1, { tint: [0.94, 0.92, 0.88], uvScale: 0.6 });
  }
  // 桥面南端落脚石阶提示（视线上与岸路衔接）
  mb.box('ground_flagstone_c', xa, deckBase - 0.05, zA - 0.6, xb, deckBase + 0.03, zA + 0.02, { tint: [0.92, 0.92, 0.96], uvScale: 0.5 });
  mb.box('ground_flagstone_c', xa, deckBase - 0.05, zB - 0.02, xb, deckBase + 0.03, zB + 0.6, { tint: [0.92, 0.92, 0.96], uvScale: 0.5 });
}

export function buildBridge(mb, fx, map, b) {
  const r = b.tiles;
  const deckBase = getHeight(map, r.x0, r.z0) * STEP_H;
  if (b.kind === 'stone') buildStoneBridge(mb, fx, b, deckBase);
  else buildWoodBridge(mb, fx, b, deckBase);
}
