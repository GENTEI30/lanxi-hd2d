/**
 * 建筑模型工厂：每类建筑由基础几何体（台基 / 墙身 / 木构 / 中式屋顶 / 门窗 / 匾额 / 灯笼）拼装，
 * 局部坐标：原点在建筑基座中心的足迹中心，+Z 为正面（朝南、朝镜头）。
 * 通过 MeshBuilder 变换烘焙为世界坐标网格，并由 fx 收集点光源、辉光、火焰、烟与贴片。
 */
import { STEP_H } from '../../data/maps/helpers.js';
import { chineseRoof } from '../mesh.js';
import {
  T, WARM_LIGHT, FIRE_LIGHT, FORGE_LIGHT, SACRED_LIGHT,
  addLight, addGlow, addFlame, addSmoke, addDecal,
  plaque, windowOnWall, doorOnWall, lanternAt, bannerCloth, fireBowl, post, redColumn,
} from './common.js';

const ROOF_STYLES = {
  plaster: { wall: ['plaster', T.PAPER], plinth: ['stone_wall', T.STONE_COOL], roof: 'roof_tiles_dark', roofTint: [0.96, 0.97, 1.03], wood: T.WOOD_BLACK, capTint: T.WOOD_MID },
  warm: { wall: ['plaster', T.PLASTER_WARM], plinth: ['stone_wall_warm', T.STONE_WARM], roof: 'roof_tiles_warm', roofTint: [1.03, 0.96, 0.9], wood: T.WOOD_MID, capTint: T.WOOD_MID },
  plain: { wall: ['plaster', T.PLASTER_EARTH], plinth: ['stone_wall_warm', T.STONE_WARM], roof: 'roof_tiles_warm', roofTint: [0.86, 0.82, 0.77], wood: T.WOOD_DARK, capTint: T.WOOD_DARK },
};

// ---------------------------------------------------------------------------
// 民居
// ---------------------------------------------------------------------------
function buildHouse(ctx) {
  const { mb, fx, w, d, b, at } = ctx;
  const style = b.style || 'plaster';
  const pal = ROOF_STYLES[style] || ROOF_STYLES.plaster;
  const lit = !!b.lit;
  const x0 = -w / 2 + 0.66, x1 = w / 2 - 0.66, z0 = -d / 2 + 0.58, z1 = d / 2 - 0.58;
  const plinthH = 0.5, wallH = 2.28, top = plinthH + wallH;

  // 台基
  mb.box(pal.plinth[0], x0 - 0.16, -0.35, z0 - 0.16, x1 + 0.16, plinthH, z1 + 0.16, { tint: pal.plinth[1], uvScale: 0.5, topTint: [0.98, 0.97, 0.94] });
  // 墙身
  mb.box(pal.wall[0], x0, plinthH, z0, x1, top, z1, { tint: pal.wall[1], uvScale: 0.5 });
  // 木构：角柱、地枋、额枋、前檐枋
  for (const px of [x0, x1]) for (const pz of [z0, z1]) post(mb, 'wood_dark', px, pz, plinthH, top, 0.26, pal.wood);
  mb.box('wood_dark', x0 - 0.07, plinthH - 0.05, z1 - 0.08, x1 + 0.07, plinthH + 0.15, z1 + 0.09, { tint: pal.wood, uvScale: 0.5 });
  mb.box('wood_dark', x0 - 0.07, top - 0.2, z1 - 0.08, x1 + 0.07, top + 0.03, z1 + 0.1, { tint: pal.wood, uvScale: 0.5 });
  mb.box('wood_dark', x0 - 0.08, top - 0.2, z0 - 0.08, x1 + 0.08, top + 0.03, z0 + 0.08, { tint: pal.wood, uvScale: 0.5 });
  mb.box('wood_dark', x0 - 0.55, top - 0.16, z1 + 0.1, x1 + 0.55, top + 0.07, z1 + 0.25, { tint: pal.wood, uvScale: 0.5 });
  // 门
  const doorX = -w * 0.13;
  const doorW = 1.55, doorH = 2.05;
  doorOnWall(mb, doorX, plinthH, z1 + 0.01, doorW, doorH, {
    tint: style === 'plain' ? [0.9, 0.84, 0.78] : [1, 1, 1], frameTint: pal.wood, stepTint: pal.plinth[1],
  });
  // 前墙两窗
  const leftEdge = doorX - doorW / 2 - 0.1;
  const spaceL = leftEdge - x0;
  if (spaceL > 1.35) windowOnWall(mb, x0 + spaceL / 2, plinthH + 1.28, z1 + 0.01, Math.min(1.2, spaceL * 0.6), 0.95, { lit: lit && style !== 'plain', frameTint: pal.wood, bars: true });
  const rightEdge = doorX + doorW / 2 + 0.1;
  const spaceR = x1 - rightEdge;
  if (spaceR > 1.35) windowOnWall(mb, rightEdge + spaceR / 2, plinthH + 1.28, z1 + 0.01, Math.min(1.3, spaceR * 0.58), 0.95, { lit, frameTint: pal.wood, bars: true });
  // 侧墙窗
  windowOnWall(mb, x1 + 0.015, plinthH + 1.32, 0.2, 1.1, 0.88, { lit, rot: Math.PI / 2, frameTint: pal.wood, bars: true });
  windowOnWall(mb, x0 - 0.015, plinthH + 1.32, -0.2, 1.1, 0.88, { lit, rot: -Math.PI / 2, frameTint: pal.wood, bars: true });
  // 匾额
  if (b.sign) {
    plaque(mb, b.sign, doorX, top + 0.42, z1 + 0.26, 2.5, { h: 0.86, tilt: 0.1 });
    // 匾额上小披檐
    mb.box('wood_dark', doorX - 1.5, top + 0.85, z1 + 0.22, doorX + 1.5, top + 0.93, z1 + 0.66, { tint: pal.wood, uvScale: 0.5 });
    mb.box('roof_tiles_dark', doorX - 1.58, top + 0.93, z1 + 0.2, doorX + 1.58, top + 1.03, z1 + 0.72, { tint: pal.roofTint, uvScale: 0.5 });
  }
  // 灯笼
  if (lit) {
    for (const dx of [-1.15, 1.15]) {
      lanternAt(mb, fx, doorX + dx, top - 0.92, z1 + 0.56, 0.4, { at, radius: 5.8, intensity: 0.95, cord: 0.3 });
    }
  }
  // 屋顶
  const ex0 = -w / 2 + 0.02, ex1 = w / 2 - 0.02;
  const ez0 = z0 - 0.56, ez1 = z1 + 0.64;
  const eaveY = top + 0.02;
  const roofH = ((ez1 - ez0) * 0.5) * 0.56;
  chineseRoof(mb, {
    x0: ex0, z0: ez0, x1: ex1, z1: ez1, eaveY, ridgeY: eaveY + roofH,
    tex: pal.roof, tint: pal.roofTint, upturn: 0.3, inset: Math.min(1.7, (x1 - x0) * 0.32),
    ridgeCap: 0.2, capTint: pal.capTint, ridgeTint: [0.76, 0.77, 0.84],
  });
  // 烟囱（暖色土屋）
  if (style === 'warm') {
    const cx0 = x1 - 1.7, cz0 = z0 + 1.2;
    mb.box('stone_wall', cx0, top - 0.4, cz0, cx0 + 0.62, eaveY + roofH * 0.82, cz0 + 0.62, { tint: [0.95, 0.72, 0.6], uvScale: 0.7 });
    mb.box('stone_wall', cx0 - 0.1, eaveY + roofH * 0.82, cz0 - 0.1, cx0 + 0.72, eaveY + roofH * 0.82 + 0.16, cz0 + 0.72, { tint: [0.78, 0.62, 0.54], uvScale: 0.7 });
    const [sx, sy, sz] = at(cx0 + 0.31, eaveY + roofH * 0.82 + 0.2, cz0 + 0.31);
    addSmoke(fx, sx, sy, sz, { rate: 0.45, rise: 0.75, size: 0.95, alpha: 0.3, color: [0.62, 0.6, 0.62], life: 4.2 });
  }
  // 墙根柴垛与陶罐
  const wx = x0 - 0.34, wz = z1 - 1.5;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 2 - (i === 2 ? 1 : 0); j++) {
    mb.cylinder('wood_dark', wx + 0.02, plinthH - 0.1 + i * 0.26, wz + j * 0.28, 0.115, 0.72, 6, { tint: [1.02, 0.86, 0.68], top: true, uvScale: 0.9 });
  }
  mb.cylinder('wood_dark', x1 + 0.36, -0.05, z1 - 0.7, 0.3, 0.62, 9, { tint: T.TERRA, top: true, topTint: [0.35, 0.28, 0.24], uvScale: 0.8 });
}

// ---------------------------------------------------------------------------
// 守火祠
// ---------------------------------------------------------------------------
function buildShrine(ctx) {
  const { mb, fx, w, d, b, at } = ctx;
  const W2 = w / 2, D2 = d / 2;
  const ph = 0.62;
  // 须弥台基
  mb.box('stone_wall_warm', -W2 - 0.2, -0.4, -D2 - 0.05, W2 + 0.2, ph, D2 + 1.0, { tint: T.STONE_WARM, uvScale: 0.5, topTint: [0.9, 0.9, 0.93] });
  mb.box('stone_wall', -W2 - 0.02, ph - 0.02, -D2 + 0.13, W2 + 0.02, ph + 0.06, D2 + 0.82, { tint: [1.06, 1.02, 0.95], uvScale: 0.45, topTint: [0.86, 0.87, 0.92] });
  // 前阶三级
  for (let i = 0; i < 3; i++) {
    const zA = D2 + 1.0 + i * 0.24;
    mb.box('stone_wall_warm', -2.3, -0.3, zA, 2.3, ph - (i + 1) * 0.155 + 0.0, zA + 0.26, { tint: T.STONE_WARM, uvScale: 0.5, topTint: [0.92, 0.92, 0.95] });
  }
  // 石栏（月台两侧）
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const zz = D2 + 0.15 + i * 0.42;
      mb.box('stone_wall', sx * (W2 + 0.12) - 0.09, ph, zz, sx * (W2 + 0.12) + 0.09, ph + 0.62, zz + 0.16, { tint: T.STONE_COOL, uvScale: 0.6 });
      mb.box('stone_wall', sx * (W2 + 0.12) - 0.11, ph + 0.62, zz - 0.02, sx * (W2 + 0.12) + 0.11, ph + 0.72, zz + 0.2, { tint: T.STONE_WARM, uvScale: 0.6 });
    }
  }
  // 柱网
  const colY1 = 3.52;
  for (const cx of [-4.15, -1.45, 1.45, 4.15]) {
    redColumn(mb, cx, D2 + 0.34, ph, colY1, 0.2, { tint: T.VERMILION, bandTint: T.GOLD });
    redColumn(mb, cx, -D2 + 0.42, ph, colY1, 0.2, { tint: T.VERMILION, bandTint: T.GOLD });
  }
  // 墙体核心
  const cx0 = -2.72, cx1 = 2.72, cz0 = -D2 + 0.62, cz1 = D2 - 0.5;
  mb.box('plaster', cx0, ph, cz0, cx1, colY1 - 0.18, cz1, { tint: T.PAPER, uvScale: 0.5 });
  // 墙身朱漆木框
  for (const px of [cx0, cx1]) post(mb, 'wood_dark', px, cz1, ph, colY1 - 0.18, 0.24, T.VERMILION_DK);
  mb.box('wood_dark', cx0 - 0.08, colY1 - 0.4, cz1 - 0.06, cx1 + 0.08, colY1 - 0.18, cz1 + 0.1, { tint: T.VERMILION_DK, uvScale: 0.5 });
  // 正门（敞开，暖光内景）
  doorOnWall(mb, 0, ph, cz1 + 0.01, 2.3, 2.32, { open: true, frameTint: T.VERMILION_DK, frameW: 0.2, step: false });
  // 门上横披格扇
  windowOnWall(mb, 0, colY1 - 0.62, cz1 + 0.01, 2.25, 0.4, { backTex: 'window_lit', backEm: 0.8, bars: true, frameTint: T.VERMILION_DK, frameW: 0.07 });
  // 前墙两侧格扇窗
  for (const sx of [-1, 1]) {
    windowOnWall(mb, sx * 2.08, ph + 1.42, cz1 + 0.01, 0.86, 1.55, { backTex: 'window_lit', backEm: 0.78, bars: true, frameTint: T.VERMILION_DK, frameW: 0.08 });
  }
  // 侧墙格扇窗
  for (const sx of [-1, 1]) {
    windowOnWall(mb, sx * (cx1 + 0.015), ph + 1.55, 0, 1.7, 1.1, { backTex: 'window_lit', backEm: 0.7, bars: true, rot: sx * Math.PI / 2, frameTint: T.VERMILION_DK, frameW: 0.08 });
  }
  // 额枋（前后 + 两侧），朱漆描金
  const beamY0 = colY1 - 0.06, beamY1 = colY1 + 0.28;
  mb.box('wood_dark', -W2 - 0.42, beamY0, D2 + 0.14, W2 + 0.42, beamY1, D2 + 0.56, { tint: T.VERMILION, uvScale: 0.5 });
  mb.box('wood_dark', -W2 - 0.42, beamY0, D2 + 0.2, W2 + 0.42, beamY0 + 0.1, D2 + 0.6, { tint: T.GOLD, uvScale: 0.5 });
  mb.box('wood_dark', -W2 - 0.38, beamY0, -D2 + 0.2, W2 + 0.38, beamY1, -D2 + 0.62, { tint: T.VERMILION, uvScale: 0.5 });
  for (const sx of [-1, 1]) {
    mb.box('wood_dark', sx * (W2 + 0.16) - 0.2, beamY0, -D2 + 0.3, sx * (W2 + 0.16) + 0.2, beamY1, D2 + 0.5, { tint: T.VERMILION, uvScale: 0.5 });
  }
  // 雀替（柱头金色云纹托木）
  for (const cx of [-4.15, -1.45, 1.45, 4.15]) {
    for (const sx of [-1, 1]) {
      mb.box('wood_dark', cx + sx * 0.2, beamY0 - 0.3, D2 + 0.26, cx + sx * 0.56, beamY0 - 0.06, D2 + 0.42, { tint: T.GOLD, uvScale: 0.5 });
    }
  }
  // 匾额（悬于檐口前缘：抬出屋檐遮挡区，保证俯视 34° 镜头下全字可读）
  plaque(mb, b.sign || 'sign_shrine', 0, colY1 - 0.56, D2 + 1.15, 3.3, { h: 1.18, tilt: 0.14, boardTint: [0.36, 0.24, 0.2], frame: 0.11 });
  // 柱上朱漆幡
  for (const sx of [-1, 1]) bannerCloth(mb, 'banner_shrine', sx * 4.15, colY1 - 0.56, D2 + 0.68, 0.56, 1.25, { tint: [1.05, 0.95, 0.9], em: 0.22 });
  // 灯笼
  for (const sx of [-1, 1]) {
    lanternAt(mb, fx, sx * 3.05, colY1 - 0.95, D2 + 0.9, 0.56, { at, radius: 7.5, intensity: 1.15, glow: 0.62, cord: 0.34 });
  }
  // 殿内圣火
  const [fxw, fyw, fzw] = at(0, ph + 0.9, cz1 - 0.7);
  const li = addLight(fx, fxw, fyw + 0.35, fzw, 8.5, SACRED_LIGHT, 1.25, 0.3);
  addFlame(fx, fxw, fyw - 0.48, fzw, 1.15, { light: li, color: [1.0, 0.8, 0.42], rate: 8 });
  addGlow(fx, fxw, fyw - 0.05, fzw, 4.6, [1.0, 0.7, 0.34], 0.55, { flicker: 0.26, light: li });
  // 檐下斗拱（简化为一排金木块）
  for (let i = -4; i <= 4; i++) {
    mb.box('wood_dark', i * 1.15 - 0.16, colY1 + 0.28, D2 + 0.2, i * 1.15 + 0.16, colY1 + 0.42, D2 + 0.52, { tint: i % 2 ? T.GOLD : T.VERMILION_DK, uvScale: 0.5 });
  }
  // 屋顶
  chineseRoof(mb, {
    x0: -W2 - 0.95, z0: -D2 - 0.95, x1: W2 + 0.95, z1: D2 + 1.72,
    eaveY: colY1 + 0.4, ridgeY: colY1 + 3.0, tex: 'roof_tiles', tint: [1.02, 0.97, 0.93],
    upturn: 0.62, inset: 2.9, rows: 4, cols: 5, ridgeCap: 0.3, capTint: T.GOLD, ridgeTint: [0.72, 0.76, 0.86],
  });
  // 正脊宝珠
  mb.cylinder('wood_dark', 0, colY1 + 3.3, 0, 0.24, 0.22, 8, { tint: T.GOLD, top: true, uvScale: 0.8 });
  mb.cone('wood_dark', 0, colY1 + 3.52, 0, 0.2, 0.5, 8, { tint: T.GOLD, uvScale: 0.8 });
}

// ---------------------------------------------------------------------------
// 百草庐
// ---------------------------------------------------------------------------
function buildHerbHut(ctx) {
  const { mb, fx, w, d, b, at } = ctx;
  const W2 = w / 2, D2 = d / 2;
  const p = 0.34, top = 2.68;
  const x0 = -W2 + 0.62, x1 = W2 - 0.62, z0 = -D2 + 0.56, z1 = D2 - 0.42;
  // 石砌地基
  mb.box('stone_wall_warm', x0 - 0.14, -0.35, z0 - 0.14, x1 + 0.14, p, z1 + 0.16, { tint: T.STONE_WARM, uvScale: 0.5 });
  // 后墙 / 侧墙（木板竖纹）
  mb.box('wood_plank_v', x0, p, z0, x1, top - 0.1, z0 + 0.22, { tint: [1.02, 0.9, 0.74], uvScale: 0.5 });
  mb.box('wood_plank_v', x0, p, z0, x0 + 0.22, top - 0.1, z1, { tint: [0.96, 0.86, 0.72], uvScale: 0.5 });
  mb.box('wood_plank_v', x1 - 0.22, p, z0, x1, top - 0.1, z1, { tint: [0.96, 0.86, 0.72], uvScale: 0.5 });
  // 前檐柱
  for (const px of [x0 + 0.1, x1 - 0.1]) post(mb, 'wood_dark', px, z1 - 0.06, p, top, 0.26, T.WOOD_DARK);
  post(mb, 'wood_dark', -0.9, z1 - 0.06, p, top, 0.16, T.WOOD_DARK);
  // 前柜台（木栅 + 台面），中央留门
  mb.box('wood_plank', x0, p, z1 - 0.14, -1.15, p + 0.92, z1 + 0.04, { tint: [1.04, 0.9, 0.74], uvScale: 0.5, topTint: [1.1, 0.96, 0.8] });
  mb.box('wood_plank', 1.15, p, z1 - 0.14, x1, p + 0.92, z1 + 0.04, { tint: [1.04, 0.9, 0.74], uvScale: 0.5, topTint: [1.1, 0.96, 0.8] });
  mb.box('wood_dark', x0, p, z1 - 0.16, x1, p + 0.1, z1 + 0.07, { tint: T.WOOD_DARK, uvScale: 0.5 });
  mb.box('wood_dark', x0, p + 1.04, z1 - 0.16, x1, p + 1.16, z1 + 0.07, { tint: T.WOOD_DARK, uvScale: 0.5 });
  // 格栅
  for (let x = x0 + 0.3; x < x1; x += 0.42) {
    if (Math.abs(x) < 1.15) continue;
    mb.box('wood_dark', x - 0.035, p + 0.1, z1 - 0.03, x + 0.035, p + 1.04, z1 + 0.05, { tint: [0.86, 0.76, 0.64], uvScale: 0.8 });
  }
  // 额枋
  mb.box('wood_dark', x0 - 0.3, top - 0.22, z1 - 0.22, x1 + 0.3, top, z1 + 0.16, { tint: T.WOOD_DARK, uvScale: 0.5 });
  mb.box('wood_dark', x0 - 0.12, top - 0.2, z0 - 0.1, x1 + 0.12, top, z0 + 0.1, { tint: T.WOOD_DARK, uvScale: 0.5 });
  // 匾额
  plaque(mb, b.sign || 'sign_herb', 0, top - 0.52, z1 + 0.24, 2.35, { h: 0.86 });
  // 檐下悬挂的药草束
  const herbs = [[-2.6, [0.86, 1.05, 0.5]], [-1.95, [1.15, 0.9, 0.45]], [-0.7, [0.9, 1.05, 0.55]], [0.55, [1.25, 0.72, 0.5]], [1.9, [0.95, 1.1, 0.55]], [2.7, [1.15, 0.95, 0.45]]];
  for (const [hx, tint] of herbs) {
    mb.box('wood_dark', hx - 0.02, 1.62, z1 - 0.36, hx + 0.02, top - 0.2, z1 - 0.32, { tint: T.WOOD_BLACK, uvScale: 0.5 });
    mb.box('wood_plank_v', hx - 0.12, 1.3, z1 - 0.44, hx + 0.12, 1.66, z1 - 0.24, { tint, uvScale: 1.2 });
    mb.box('wood_plank_v', hx - 0.08, 1.16, z1 - 0.4, hx + 0.08, 1.34, z1 - 0.28, { tint: [tint[0] * 1.1, tint[1] * 1.1, tint[2] * 1.1], uvScale: 1.2 });
  }
  // 室内百草架
  for (let s = 0; s < 3; s++) {
    const ys = p + 0.7 + s * 0.52;
    mb.box('wood_plank', -2.5, ys, z0 + 0.2, 2.2, ys + 0.08, z0 + 0.62, { tint: [1.05, 0.9, 0.72], uvScale: 0.6 });
    for (let k = 0; k < 8; k++) {
      const hx = -2.3 + k * 0.6, tint = [[0.9, 1.05, 0.55], [1.2, 0.95, 0.45], [1.25, 0.65, 0.5], [0.82, 0.98, 0.6]][(k + s) % 4];
      mb.box('wood_plank_v', hx - 0.14, ys + 0.08, z0 + 0.28, hx + 0.14, ys + 0.36, z0 + 0.54, { tint, uvScale: 1.3 });
    }
  }
  // 窗
  windowOnWall(mb, x1 + 0.015, p + 1.32, 0.1, 1.0, 0.86, { lit: true, rot: Math.PI / 2, frameTint: T.WOOD_DARK });
  // 幌子
  const poleX = W2 - 0.18, poleZ = z1 + 0.34;
  mb.box('wood_dark', poleX - 0.06, -0.1, poleZ - 0.06, poleX + 0.06, 4.25, poleZ + 0.06, { tint: T.WOOD_BLACK, uvScale: 0.5 });
  mb.box('wood_dark', poleX - 0.04, 3.78, poleZ - 0.5, poleX + 0.04, 3.86, poleZ + 0.1, { tint: T.WOOD_BLACK, uvScale: 0.5 });
  bannerCloth(mb, 'banner_herb', poleX, 3.78, poleZ - 0.05, 0.52, 1.12, { tint: [1.05, 1.0, 0.95] });
  mb.box('roof_tiles_warm', poleX - 0.14, 4.25, poleZ - 0.14, poleX + 0.14, 4.36, poleZ + 0.14, { tint: [1.05, 0.95, 0.8], uvScale: 0.6 });
  // 灯笼
  lanternAt(mb, fx, -1.9, 2.28, z1 + 0.38, 0.36, { at, radius: 5.5, intensity: 0.95, cord: 0.34 });
  // 室内暖光
  const [lx, ly, lz] = at(0.2, 1.9, -0.8);
  addLight(fx, lx, ly, lz, 6.5, [1.0, 0.66, 0.34], 1.0, 0.12);
  // 屋顶（茅草色大挑檐）
  chineseRoof(mb, {
    x0: -W2 - 0.32, z0: -D2 - 0.62, x1: W2 + 0.42, z1: D2 + 0.82, eaveY: top + 0.04, ridgeY: top + 1.62,
    tex: 'roof_tiles_warm', tint: [1.22, 1.04, 0.72], upturn: 0.28, inset: 1.45,
    ridgeTex: 'wood_dark', ridgeTint: [1.05, 0.86, 0.56], ridgeCap: 0.24, capTint: T.WOOD_MID, rows: 3, cols: 4,
  });
  // 屋脊草束压顶
  mb.box('ground_field', -1.9, top + 1.56, -0.24, 1.9, top + 1.74, 0.24, { tint: [1.25, 1.05, 0.62], uvScale: 0.6 });
}

// ---------------------------------------------------------------------------
// 望山亭
// ---------------------------------------------------------------------------
function buildPavilion(ctx) {
  const { mb, fx, w, d, b, at } = ctx;
  const R = Math.min(w, d) / 2 - 0.55;
  const ph = 0.46;
  // 石台
  mb.box('stone_wall_warm', -R - 0.55, -0.35, -R - 0.55, R + 0.55, ph, R + 0.55, { tint: T.STONE_COOL, uvScale: 0.5, topTint: [0.92, 0.9, 0.86] });
  mb.box('ground_flagstone_b', -R - 0.3, ph, -R - 0.3, R + 0.3, ph + 0.03, R + 0.3, { tint: [1.04, 1.0, 0.94], uvScale: 0.5 });
  // 南向石阶
  mb.box('stone_wall_warm', -1.25, -0.3, R + 0.55, 1.25, ph * 0.62, R + 0.95, { tint: T.STONE_COOL, uvScale: 0.5, topTint: [0.92, 0.9, 0.86] });
  mb.box('stone_wall_warm', -1.25, -0.3, R + 0.95, 1.25, ph * 0.28, R + 1.32, { tint: T.STONE_WARM, uvScale: 0.5, topTint: [0.92, 0.9, 0.86] });
  // 四柱
  const colTop = ph + 2.52;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) redColumn(mb, sx * R, sz * R, ph + 0.03, colTop, 0.17, { tint: T.VERMILION, bandTint: T.GOLD });
  // 额枋 + 挂落
  for (const sz of [-1, 1]) {
    mb.box('wood_dark', -R - 0.2, colTop - 0.26, sz * R - 0.13, R + 0.2, colTop - 0.06, sz * R + 0.13, { tint: T.VERMILION_DK, uvScale: 0.5 });
    mb.box('wood_dark', -R + 0.22, colTop - 0.52, sz * R - 0.05, R - 0.22, colTop - 0.26, sz * R + 0.05, { tint: T.VERMILION_DK, uvScale: 0.5 });
    mb.box('wood_dark', -R + 0.22, colTop - 0.46, sz * R - 0.075, R - 0.22, colTop - 0.4, sz * R + 0.075, { tint: T.GOLD, uvScale: 0.5 });
  }
  for (const sx of [-1, 1]) {
    mb.box('wood_dark', sx * R - 0.13, colTop - 0.26, -R - 0.2, sx * R + 0.13, colTop - 0.06, R + 0.2, { tint: T.VERMILION_DK, uvScale: 0.5 });
    mb.box('wood_dark', sx * R - 0.05, colTop - 0.52, -R + 0.22, sx * R + 0.05, colTop - 0.26, R - 0.22, { tint: T.VERMILION_DK, uvScale: 0.5 });
  }
  // 三面坐槛 + 美人靠（斜靠背）
  for (const sz of [-1, 1]) {
    const zc = sz * R;
    if (sz === -1) {
      mb.box('wood_plank', -R + 0.17, ph + 0.38, zc - 0.24, R - 0.17, ph + 0.48, zc + 0.24, { tint: [1.05, 0.9, 0.74], uvScale: 0.5 });
      for (let x = -R + 0.5; x < R - 0.2; x += 0.62) mb.box('wood_dark', x - 0.05, ph + 0.03, zc - 0.05, x + 0.05, ph + 0.38, zc + 0.05, { tint: T.WOOD_DARK, uvScale: 0.6 });
      // 斜靠背
      mb.quadUV('lattice_rail', [-R + 0.17, ph + 0.48, zc - 0.24], [R - 0.17, ph + 0.48, zc - 0.24], [R - 0.17, ph + 1.02, zc - 0.62], [-R + 0.17, ph + 1.02, zc - 0.62], [0, 1, (R - 0.17) * 1.6, 0], T.WOOD_MID);
      mb.box('wood_dark', -R + 0.15, ph + 1.0, zc - 0.68, R - 0.15, ph + 1.07, zc - 0.58, { tint: T.VERMILION_DK, uvScale: 0.5 });
    }
  }
  for (const sx of [-1, 1]) {
    const xc = sx * R;
    mb.box('wood_plank', xc - 0.24, ph + 0.38, -R + 0.17, xc + 0.24, ph + 0.48, R - 0.17, { tint: [1.05, 0.9, 0.74], uvScale: 0.5 });
    for (let z = -R + 0.5; z < R - 0.2; z += 0.62) mb.box('wood_dark', xc - 0.05, ph + 0.03, z - 0.05, xc + 0.05, ph + 0.38, z + 0.05, { tint: T.WOOD_DARK, uvScale: 0.6 });
    const xo = xc + sx * 0.36;
    mb.quadUV('lattice_rail', [xc + sx * 0.24, ph + 0.48, R - 0.17], [xc + sx * 0.24, ph + 0.48, -R + 0.17], [xo, ph + 1.02, -R + 0.17], [xo, ph + 1.02, R - 0.17], [0, 1, (R - 0.17) * 1.6, 0], T.WOOD_MID);
    mb.box('wood_dark', Math.min(xo, xc + sx * 0.24) - 0.03, ph + 1.0, -R + 0.15, Math.max(xo, xc + sx * 0.24) + 0.03, ph + 1.07, R - 0.15, { tint: T.VERMILION_DK, uvScale: 0.5 });
  }
  // 石桌与石凳
  mb.cylinder('stone_wall', 0, ph + 0.03, -0.1, 0.52, 0.66, 10, { tint: T.STONE_WARM, top: true, topTint: [0.98, 0.96, 0.92], uvScale: 0.8 });
  mb.cylinder('stone_wall', 0, ph + 0.03, -0.1, 0.2, 0.55, 8, { tint: T.STONE_COOL, top: false, uvScale: 0.8 });
  for (const a of [0.4, 2.5, 4.6]) mb.cylinder('stone_wall', Math.cos(a) * 1.22, ph + 0.03, -0.1 + Math.sin(a) * 1.0, 0.27, 0.42, 8, { tint: T.STONE_COOL, top: true, topTint: [0.95, 0.93, 0.9], uvScale: 0.8 });
  // 匾额
  plaque(mb, b.sign || 'sign_pavilion', 0, colTop - 0.52, R + 0.16, 1.9, { h: 0.72 });
  // 灯笼
  lanternAt(mb, fx, 0, colTop - 0.98, 0.0, 0.42, { at, radius: 6.5, intensity: 1.0, cord: 0.34 });
  // 攒尖屋顶
  const e = R + 1.32;
  chineseRoof(mb, {
    x0: -e, z0: -e, x1: e, z1: e, eaveY: colTop + 0.06, ridgeY: colTop + 2.3,
    tex: 'roof_tiles_jade', tint: [0.98, 1.05, 1.03], upturn: 0.68, inset: e - 0.05, rows: 4, cols: 5,
    noRidge: true, ridgeTint: [0.7, 0.8, 0.82],
  });
  // 宝顶
  mb.cylinder('wood_dark', 0, colTop + 2.26, 0, 0.3, 0.18, 10, { tint: T.GOLD, uvScale: 0.8 });
  mb.cylinder('wood_dark', 0, colTop + 2.44, 0, 0.17, 0.14, 8, { tint: T.GOLD, uvScale: 0.8 });
  mb.cone('wood_dark', 0, colTop + 2.58, 0, 0.17, 0.62, 8, { tint: T.GOLD, uvScale: 0.8 });
}

// ---------------------------------------------------------------------------
// 歇云居（两层茶楼）
// ---------------------------------------------------------------------------
function buildTeaHouse(ctx) {
  const { mb, fx, w, d, b, at } = ctx;
  const W2 = w / 2, D2 = d / 2; // 5, 4
  const g0 = 0.48, g1 = 2.98, u1 = 5.2;
  // 台基
  mb.box('stone_wall_warm', -4.65, -0.35, -3.65, 4.65, g0, 4.08, { tint: T.STONE_WARM, uvScale: 0.5, topTint: [0.92, 0.9, 0.86] });
  // 一层墙体
  mb.box('wood_wall', -4.12, g0, -3.35, 4.12, g1, 3.0, { tint: [1.04, 0.93, 0.8], uvScale: 0.5 });
  // 一层木构
  const posts = [-4.12, -1.42, 1.42, 4.12];
  for (const px of posts) {
    post(mb, 'wood_dark', px, 3.78, 0, g1, 0.26, T.WOOD_BLACK);
    post(mb, 'wood_dark', px, 3.0, g0, g1, 0.22, T.WOOD_DARK);
  }
  mb.box('wood_dark', -4.3, g1 - 0.24, 2.95, 4.3, g1 + 0.02, 3.14, { tint: T.WOOD_BLACK, uvScale: 0.5 });
  mb.box('wood_dark', -4.3, g1 - 0.24, -3.42, 4.3, g1 + 0.02, -3.2, { tint: T.WOOD_DARK, uvScale: 0.5 });
  // 廊下长凳与栏杆
  for (const [a, bb] of [[-4.0, -1.55], [1.55, 4.0]]) {
    mb.box('wood_plank', a, g0 + 0.42, 3.42, bb, g0 + 0.52, 3.94, { tint: [1.08, 0.92, 0.74], uvScale: 0.5 });
    for (let x = a + 0.2; x < bb; x += 0.9) mb.box('wood_dark', x - 0.05, g0, 3.5, x + 0.05, g0 + 0.42, 3.86, { tint: T.WOOD_DARK, uvScale: 0.6 });
  }
  // 一层正面：格扇窗与敞开大门
  windowOnWall(mb, -2.72, g0 + 1.52, 3.01, 2.3, 1.5, { backTex: 'window_lit', backEm: 0.82, bars: true, frameTint: T.WOOD_BLACK, frameW: 0.1 });
  windowOnWall(mb, 3.22, g0 + 1.52, 3.01, 1.35, 1.5, { backTex: 'window_lit', backEm: 0.78, bars: true, frameTint: T.WOOD_BLACK, frameW: 0.1 });
  doorOnWall(mb, 0.72, g0, 3.01, 1.85, 2.15, { open: true, frameTint: T.WOOD_BLACK, frameW: 0.16, step: false });
  // 门楣上的横披窗
  windowOnWall(mb, 0.72, g0 + 2.42, 3.01, 1.85, 0.36, { backTex: 'window_lit', backEm: 0.8, bars: true, frameTint: T.WOOD_BLACK, frameW: 0.06 });
  // 暖帘（布帘三片）
  for (let i = 0; i < 3; i++) {
    const cx = 0.72 - 0.62 + i * 0.62;
    mb.quadUV('plaster', [cx - 0.27, g0 + 1.78, 3.62], [cx + 0.27, g0 + 1.78, 3.62], [cx + 0.27, g0 + 2.36, 3.62], [cx - 0.27, g0 + 2.36, 3.62], [0, 0, 1, 1], [0.42, 0.56, 0.82, 0.12]);
  }
  mb.box('wood_dark', 0.72 - 0.95, g0 + 2.36, 3.58, 0.72 + 0.95, g0 + 2.43, 3.66, { tint: T.WOOD_BLACK, uvScale: 0.5 });
  // 侧墙窗
  for (const sx of [-1, 1]) {
    windowOnWall(mb, sx * 4.135, g0 + 1.55, 0.0, 1.7, 1.15, { backTex: 'window_lit', backEm: 0.66, bars: true, rot: sx * Math.PI / 2, frameTint: T.WOOD_BLACK, frameW: 0.09 });
  }
  // 一层披檐（前廊上方小披水）
  chineseRoof(mb, {
    x0: -4.85, z0: 2.86, x1: 4.85, z1: 4.5, eaveY: g1 - 0.5, ridgeY: g1 + 0.02,
    tex: 'roof_tiles_dark', tint: [1.0, 0.95, 0.9], upturn: 0.24, inset: 0, noRidge: true, rows: 2, cols: 5,
  });
  // 二层楼板 / 挑台
  mb.box('wood_plank', -4.5, g1, 2.55, 4.5, g1 + 0.16, 4.3, { tint: [1.05, 0.9, 0.72], uvScale: 0.5, bottom: true, bottomTint: T.WOOD_DARK });
  for (const bx of [-4.38, -2.2, 0, 2.2, 4.38]) {
    mb.box('wood_dark', bx - 0.1, g1 - 0.34, 3.9, bx + 0.1, g1, 4.24, { tint: T.WOOD_DARK, uvScale: 0.5 });
  }
  // 二层墙体
  mb.box('plaster', -3.95, g1 + 0.16, -3.0, 3.95, u1, 2.75, { tint: T.PAPER, uvScale: 0.5 });
  for (const px of [-3.95, -1.32, 1.32, 3.95]) {
    post(mb, 'wood_dark', px, 2.76, g1 + 0.16, u1, 0.24, T.WOOD_BLACK);
    post(mb, 'wood_dark', px, -3.0, g1 + 0.16, u1, 0.22, T.WOOD_DARK);
  }
  mb.box('wood_dark', -4.1, g1 + 0.16, 2.68, 4.1, g1 + 0.38, 2.86, { tint: T.WOOD_BLACK, uvScale: 0.5 });
  mb.box('wood_dark', -4.05, u1 - 0.22, 2.66, 4.05, u1 + 0.02, 2.88, { tint: T.WOOD_BLACK, uvScale: 0.5 });
  mb.box('wood_dark', -4.05, u1 - 0.22, -3.1, 4.05, u1 + 0.02, -2.9, { tint: T.WOOD_BLACK, uvScale: 0.5 });
  // 二层格扇窗（四间，暖光）
  for (const wx of [-2.64, -0.92, 0.92, 2.64]) {
    windowOnWall(mb, wx, g1 + 1.42, 2.76, 1.36, 1.16, { backTex: 'window_lit', backEm: 0.86, bars: true, frameTint: T.WOOD_BLACK, frameW: 0.09 });
  }
  for (const sx of [-1, 1]) {
    windowOnWall(mb, sx * 3.965, g1 + 1.42, 0.0, 1.3, 1.0, { backTex: 'window_lit', backEm: 0.7, bars: true, rot: sx * Math.PI / 2, frameTint: T.WOOD_BLACK, frameW: 0.09 });
  }
  // 挑台栏杆
  for (let i = 0; i < 8; i++) {
    const x = -4.4 + i * 1.257;
    post(mb, 'wood_dark', x, 4.22, g1 + 0.16, g1 + 0.92, 0.1, T.WOOD_BLACK);
  }
  mb.quadUV('lattice_rail', [-4.4, g1 + 0.2, 4.24], [4.4, g1 + 0.2, 4.24], [4.4, g1 + 0.92, 4.24], [-4.4, g1 + 0.92, 4.24], [0, 1, 14.6, 0], T.WOOD_MID);
  mb.quadUV('lattice_rail', [4.4, g1 + 0.2, 4.22], [-4.4, g1 + 0.2, 4.22], [-4.4, g1 + 0.92, 4.22], [4.4, g1 + 0.92, 4.22], [0, 1, 14.6, 0], [0.7, 0.68, 0.66]);
  mb.box('wood_dark', -4.46, g1 + 0.9, 4.16, 4.46, g1 + 1.0, 4.3, { tint: T.VERMILION_DK, uvScale: 0.5 });
  // 二层侧面挑台栏杆
  for (const sx of [-1, 1]) {
    mb.box('wood_dark', sx * 4.42 - 0.06, g1 + 0.9, 2.6, sx * 4.42 + 0.06, g1 + 1.0, 4.3, { tint: T.VERMILION_DK, uvScale: 0.5 });
    mb.quadUV('lattice_rail', [sx * 4.38, g1 + 0.2, sx > 0 ? 4.24 : 2.6], [sx * 4.38, g1 + 0.2, sx > 0 ? 2.6 : 4.24], [sx * 4.38, g1 + 0.9, sx > 0 ? 2.6 : 4.24], [sx * 4.38, g1 + 0.9, sx > 0 ? 4.24 : 2.6], [0, 1, 2.4, 0], T.WOOD_MID);
  }
  // 匾额（悬于披檐前缘）
  plaque(mb, b.sign || 'sign_teahouse', 0, g1 - 0.5, 4.42, 3.0, { h: 1.04, tilt: 0.12, boardTint: [0.36, 0.25, 0.21] });
  mb.box('wood_dark', -1.7, g1 - 0.06, 4.38, -1.45, g1 + 0.2, 4.46, { tint: T.WOOD_BLACK, uvScale: 0.5 });
  mb.box('wood_dark', 1.45, g1 - 0.06, 4.38, 1.7, g1 + 0.2, 4.46, { tint: T.WOOD_BLACK, uvScale: 0.5 });
  // 幌子（茶）
  bannerCloth(mb, 'banner_tea', -4.42, g1 + 0.86, 4.34, 0.56, 1.2, { tint: [1.05, 0.98, 0.92] });
  bannerCloth(mb, 'banner_travel', 4.42, g1 + 0.86, 4.34, 0.56, 1.2, { tint: [1.0, 0.98, 0.95] });
  // 灯笼：一层檐下四盏 + 二层挑台两盏
  for (const lx of [-3.3, -1.52, 2.9, 4.1]) {
    lanternAt(mb, fx, lx, g1 - 0.92, 4.18, 0.4, { at, radius: 6.2, intensity: 1.0, cord: 0.36 });
  }
  for (const lx of [-1.32, 1.32]) {
    lanternAt(mb, fx, lx, g1 + 0.42, 3.05, 0.44, { at, radius: 6.6, intensity: 1.0, cord: 0.0, top: false });
  }
  // 室内暖光
  const [ix, iy, iz] = at(0.7, 1.75, 2.0);
  addLight(fx, ix, iy, iz, 7.0, [1.0, 0.64, 0.32], 1.15, 0.14);
  const [ux, uy, uz] = at(-1.5, 4.2, 3.0);
  addLight(fx, ux, uy, uz, 6.0, [1.0, 0.68, 0.36], 0.7, 0.1);
  const [u2x, u2y, u2z] = at(2.0, 4.2, 3.0);
  addLight(fx, u2x, u2y, u2z, 6.0, [1.0, 0.68, 0.36], 0.7, 0.1);
  // 主屋顶
  chineseRoof(mb, {
    x0: -5.75, z0: -4.2, x1: 5.75, z1: 4.72, eaveY: u1 + 0.02, ridgeY: u1 + 2.3,
    tex: 'roof_tiles_dark', tint: [1.02, 0.97, 0.93], upturn: 0.54, inset: 3.0, rows: 3, cols: 5,
    ridgeCap: 0.28, capTint: T.BRONZE, ridgeTint: [0.66, 0.7, 0.8],
  });
  mb.box('wood_dark', -0.3, u1 + 2.5, -0.22, 0.3, u1 + 2.9, 0.22, { tint: T.BRONZE, uvScale: 0.6 });
}

// ---------------------------------------------------------------------------
// 铁匠铺
// ---------------------------------------------------------------------------
function buildSmithy(ctx) {
  const { mb, fx, w, d, b, at } = ctx;
  const W2 = w / 2, D2 = d / 2; // 4, 3
  const p = 0.3, top = 2.92;
  mb.box('stone_wall_dark', -W2 + 0.22, -0.35, -D2 + 0.22, W2 - 0.22, p, D2 - 0.12, { tint: T.STONE_DARK, uvScale: 0.5 });
  mb.box('ground_flagstone_c', -W2 + 0.4, p, -D2 + 0.4, W2 - 0.4, p + 0.025, D2 - 0.3, { tint: [0.82, 0.8, 0.8], uvScale: 0.5 });
  // 后墙与山墙
  mb.box('stone_wall_dark', -W2 + 0.4, p, -D2 + 0.34, W2 - 0.4, top - 0.14, -D2 + 0.72, { tint: [0.84, 0.86, 0.94], uvScale: 0.5 });
  mb.box('stone_wall_dark', -W2 + 0.4, p, -D2 + 0.34, -W2 + 0.76, top - 0.14, D2 - 0.42, { tint: [0.8, 0.82, 0.9], uvScale: 0.5 });
  mb.box('wood_wall', W2 - 0.76, p, -D2 + 0.34, W2 - 0.4, top - 0.14, D2 - 0.42, { tint: [0.8, 0.7, 0.64], uvScale: 0.5 });
  // 前檐柱与前梁
  for (const px of [-W2 + 0.45, -1.45, 1.45, W2 - 0.45]) post(mb, 'wood_dark', px, D2 - 0.32, p, top, 0.28, T.WOOD_BLACK);
  mb.box('wood_dark', -W2 + 0.05, top - 0.3, D2 - 0.5, W2 - 0.05, top + 0.02, D2 - 0.12, { tint: T.WOOD_BLACK, uvScale: 0.5 });
  mb.box('wood_dark', -W2 + 0.05, top - 0.3, -D2 + 0.24, W2 - 0.05, top + 0.02, -D2 + 0.62, { tint: T.WOOD_DARK, uvScale: 0.5 });
  for (const sx of [-1, 1]) mb.box('wood_dark', sx * (W2 - 0.32) - 0.14, top - 0.3, -D2 + 0.3, sx * (W2 - 0.32) + 0.14, top + 0.02, D2 - 0.2, { tint: T.WOOD_DARK, uvScale: 0.5 });
  // 炉膛
  mb.box('stone_wall_dark', -3.05, p, -2.3, -1.05, p + 1.12, -0.55, { tint: [0.72, 0.68, 0.68], uvScale: 0.5 });
  mb.quadUV('window_lit', [-2.72, p + 0.3, -0.545], [-1.38, p + 0.3, -0.545], [-1.38, p + 0.94, -0.545], [-2.72, p + 0.94, -0.545], [0, 0, 1, 1], [1.9, 0.66, 0.22, 1.0]);
  mb.box('stone_wall_dark', -3.15, p + 1.12, -2.4, -0.95, p + 1.26, -0.45, { tint: [0.62, 0.6, 0.62], uvScale: 0.6 });
  // 烟囱
  mb.box('stone_wall_dark', -2.75, p + 1.26, -2.1, -1.35, 5.35, -0.72, { tint: [0.74, 0.72, 0.74], uvScale: 0.55 });
  mb.box('stone_wall_dark', -2.9, 5.35, -2.25, -1.2, 5.52, -0.57, { tint: [0.6, 0.58, 0.6], uvScale: 0.6 });
  // 风箱
  mb.box('wood_plank', -3.12, p + 0.55, -0.5, -2.6, p + 1.0, 0.12, { tint: [0.92, 0.78, 0.62], uvScale: 0.7 });
  mb.box('wood_dark', -2.86, p + 0.7, -0.06, -2.78, p + 0.86, 0.62, { tint: T.WOOD_BLACK, uvScale: 0.6 });
  // 淬火水槽
  mb.box('wood_plank', 0.55, p, -0.3, 1.95, p + 0.56, 0.42, { tint: [0.86, 0.72, 0.58], uvScale: 0.6, topTint: [0.3, 0.34, 0.4] });
  // 工具架/武器半成品
  for (let i = 0; i < 4; i++) {
    mb.box('wood_dark', -0.5 + i * 0.42, p + 1.5, -D2 + 0.72, -0.44 + i * 0.42, p + 2.5, -D2 + 0.8, { tint: T.WOOD_BLACK, uvScale: 0.6 });
    mb.box('stone_wall_dark', -0.6 + i * 0.42, p + 1.62 + (i % 2) * 0.22, -D2 + 0.74, -0.34 + i * 0.42, p + 2.36 + (i % 2) * 0.22, -D2 + 0.84, { tint: [0.95, 0.98, 1.08], uvScale: 1.2 });
  }
  // 匾额与灯笼
  plaque(mb, b.sign || 'sign_smithy', 0, top - 0.5, D2 - 0.08, 2.45, { h: 0.92, boardTint: [0.3, 0.25, 0.24] });
  lanternAt(mb, fx, 2.85, top - 0.95, D2 - 0.2, 0.38, { at, radius: 5.6, intensity: 0.9, cord: 0.32 });
  // 炉火光与烟
  const [fxw, fyw, fzw] = at(-2.0, p + 0.72, -0.3);
  const li = addLight(fx, fxw, fyw + 0.2, fzw, 8.5, FORGE_LIGHT, 1.55, 0.36);
  addFlame(fx, fxw, fyw - 0.36, fzw, 1.25, { light: li, color: [1.0, 0.56, 0.24], rate: 10, intensity: 1.05 });
  addGlow(fx, fxw, fyw - 0.02, fzw, 4.6, [1.0, 0.45, 0.18], 0.62, { flicker: 0.34, light: li });
  const [sx, sy, sz] = at(-2.05, 5.62, -1.4);
  addSmoke(fx, sx, sy, sz, { rate: 1.1, rise: 1.15, size: 1.25, alpha: 0.36, color: [0.5, 0.5, 0.56], life: 4.6, drift: 0.5 });
  // 屋顶
  chineseRoof(mb, {
    x0: -W2 - 0.55, z0: -D2 - 0.6, x1: W2 + 0.55, z1: D2 + 0.78, eaveY: top + 0.04, ridgeY: top + 1.86,
    tex: 'roof_tiles_dark', tint: [0.88, 0.9, 0.98], upturn: 0.24, inset: 1.45, rows: 3, cols: 4,
    ridgeCap: 0.2, capTint: [0.62, 0.64, 0.72], ridgeTint: [0.62, 0.64, 0.72],
  });
}

// ---------------------------------------------------------------------------
// 圣火祭坛
// ---------------------------------------------------------------------------
function buildAltar(ctx) {
  const { mb, fx, b, at } = ctx;
  // 三层圆台
  mb.cylinder('stone_wall_warm', 0, -0.35, 0, 5.15, 0.66, 18, { tint: T.STONE_WARM, top: true, topTint: [0.86, 0.87, 0.93], uvScale: 0.42 });
  mb.cylinder('stone_wall_warm', 0, 0.31, 0, 4.3, 0.42, 18, { tint: T.STONE_COOL, top: true, topTint: [0.9, 0.9, 0.96], uvScale: 0.42 });
  mb.cylinder('stone_wall_warm', 0, 0.73, 0, 3.55, 0.4, 18, { tint: T.STONE_WARM, top: true, topTint: [0.95, 0.94, 0.98], uvScale: 0.42 });
  const daisTop = 1.13;
  // 南向石阶
  for (let i = 0; i < 4; i++) {
    const zA = 3.1 + i * 0.46;
    mb.box('stone_wall_warm', -1.45, -0.3, zA, 1.45, daisTop - i * 0.27, zA + 0.5, { tint: T.STONE_COOL, uvScale: 0.5, topTint: [0.92, 0.92, 0.96] });
  }
  // 法阵（加色贴片）
  const [sgx, sgy, sgz] = at(0, daisTop + 0.02, 0);
  addDecal(fx, 'sigil_ring', sgx, sgy, sgz, 6.2, 6.2, [1.0, 0.72, 0.36, 0.62], { additive: true });
  // 四角石柱灯
  for (const [px, pz] of [[-2.55, -2.15], [2.55, -2.15], [-2.6, 2.2], [2.6, 2.2]]) {
    mb.cylinder('stone_wall_warm', px, daisTop - 0.02, pz, 0.3, 0.24, 8, { tint: T.STONE_COOL, uvScale: 0.7 });
    mb.cylinder('stone_wall_warm', px, daisTop + 0.22, pz, 0.2, 1.45, 8, { tint: T.STONE_WARM, top: false, uvScale: 0.7 });
    mb.cylinder('stone_wall_warm', px, daisTop + 1.67, pz, 0.28, 0.18, 8, { tint: T.STONE_COOL, uvScale: 0.7 });
    mb.cylinder('stone_wall_warm', px, daisTop + 1.85, pz, 0.4, 0.2, 8, { tint: [1.65, 0.72, 0.3], em: 0.95, topTint: [2.2, 0.9, 0.32], uvScale: 0.7 });
    const [lx, ly, lz] = at(px, daisTop + 2.2, pz);
    const li = addLight(fx, lx, ly, lz, 5.4, FIRE_LIGHT, 0.9, 0.3);
    addFlame(fx, lx, ly - 0.25, lz, 0.82, { light: li, rate: 9 });
    addGlow(fx, lx, ly + 0.1, lz, 2.9, [1.0, 0.56, 0.24], 0.5, { flicker: 0.28, light: li });
  }
  // 中央祭台
  mb.cylinder('stone_wall_warm', 0, daisTop - 0.02, 0, 1.42, 0.95, 12, { tint: [0.8, 0.82, 0.9], uvScale: 0.55 });
  mb.cylinder('stone_wall_warm', 0, daisTop + 0.93, 0, 1.5, 0.14, 12, { tint: T.GOLD, top: false, uvScale: 0.6 });
  mb.cylinder('stone_wall_dark', 0, daisTop + 1.07, 0, 1.32, 0.2, 12, { tint: [0.78, 0.76, 0.82], uvScale: 0.6 });
  mb.cylinder('stone_wall_dark', 0, daisTop + 1.27, 0, 1.95, 0.36, 14, { tint: [0.7, 0.62, 0.54], top: false, uvScale: 0.6 });
  mb.cylinder('stone_wall_warm', 0, daisTop + 1.61, 0, 1.98, 0.12, 14, { tint: T.GOLD, top: false, uvScale: 0.6 });
  mb.cylinder('stone_wall_dark', 0, daisTop + 1.5, 0, 1.66, 0.06, 14, { tint: [2.4, 0.95, 0.32], em: 1.0, topTint: [2.8, 1.2, 0.4], uvScale: 0.6 });
  // 金饰尖角
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.26;
    mb.box('wood_dark', Math.cos(a) * 1.86 - 0.1, daisTop + 1.6, Math.sin(a) * 1.86 - 0.1, Math.cos(a) * 1.86 + 0.1, daisTop + 2.02, Math.sin(a) * 1.86 + 0.1, { tint: T.GOLD, uvScale: 0.8 });
  }
  // 圣火（主焰 + 副焰 + 强光）
  const fireBase = daisTop + 1.56;
  const [mx, my, mz] = at(0, fireBase + 0.75, 0);
  const mainLight = addLight(fx, mx, my + 0.5, mz, 15.0, SACRED_LIGHT, 1.75, 0.4);
  addFlame(fx, mx, my - 0.8, mz, 2.7, { light: mainLight, color: [1.0, 0.84, 0.46], rate: 8, phase: 0.0, stretch: 1.25 });
  addFlame(fx, mx - 0.75, my - 0.8, mz + 0.2, 1.5, { light: mainLight, color: [1.0, 0.64, 0.3], rate: 10, phase: 0.35 });
  addFlame(fx, mx + 0.8, my - 0.8, mz - 0.15, 1.6, { light: mainLight, color: [1.0, 0.68, 0.32], rate: 9, phase: 0.7 });
  addGlow(fx, mx, my + 0.4, mz, 9.5, [1.0, 0.7, 0.34], 0.8, { flicker: 0.3, light: mainLight });
  addGlow(fx, mx, my + 0.2, mz, 5.0, [1.0, 0.86, 0.6], 0.55, { flicker: 0.24, tex: 'glow_soft', light: mainLight });
  // 祭坛石牌（南侧）
  mb.box('stone_wall_warm', -1.75, -0.2, 4.92, 1.75, 0.42, 5.5, { tint: T.STONE_COOL, uvScale: 0.5 });
  mb.box('stone_wall_warm', -1.45, 0.42, 5.12, 1.45, 1.72, 5.4, { tint: T.STONE_WARM, uvScale: 0.5 });
  plaque(mb, b.sign || 'sign_altar', 0, 1.08, 5.43, 2.75, { h: 0.95, boardTint: [0.42, 0.44, 0.5] });
}

const BUILDERS = {
  house: buildHouse,
  shrine: buildShrine,
  herbHut: buildHerbHut,
  pavilion: buildPavilion,
  teaHouse: buildTeaHouse,
  smithy: buildSmithy,
  altar: buildAltar,
};

/** 构建一座建筑（自动应用中心/基座高度/旋转）。 */
export function buildBuilding(mb, fx, b) {
  const [fx0, fz0, fx1, fz1] = b.footprint;
  const w = (fx1 - fx0 + 1) * 2;
  const d = (fz1 - fz0 + 1) * 2;
  const baseY = (b.baseY ?? 0) * STEP_H;
  const rot = b.rot || 0;
  const c = Math.cos(rot), s = Math.sin(rot);
  const ctx = {
    mb, fx, w, d, b, baseY,
    at: (x, y, z) => [b.x + x * c + z * s, baseY + y, b.z - x * s + z * c],
  };
  mb.push();
  mb.moveTo(b.x, baseY, b.z);
  mb.rotateY(rot);
  (BUILDERS[b.type] || buildHouse)(ctx);
  mb.pop();
  return ctx;
}

export { BUILDERS };
