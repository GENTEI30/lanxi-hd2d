/**
 * 模型公共件：材质染色表、牌匾、门窗、灯笼、火焰、松木梁等。
 * 所有函数在当前 mb 变换（局部坐标，+Z 为建筑正面）下作画。
 */

/** 材质染色表（乘在贴图 RGB 上，可 >1 提亮）。 */
export const T = {
  VERMILION: [1.7, 0.42, 0.33],
  VERMILION_DK: [1.2, 0.3, 0.25],
  GOLD: [1.78, 1.34, 0.52],
  BRONZE: [1.05, 0.8, 0.44],
  JADE: [0.62, 0.94, 0.82],
  IRON: [0.56, 0.6, 0.72],
  IRON_DK: [0.34, 0.37, 0.46],
  PAPER: [1.34, 1.26, 1.1],
  PLASTER_WARM: [1.16, 1.0, 0.82],
  PLASTER_EARTH: [1.02, 0.9, 0.72],
  CLOTH_WHITE: [1.3, 1.26, 1.16],
  CLOTH_RED: [1.5, 0.5, 0.42],
  CLOTH_BLUE: [0.62, 0.82, 1.0],
  STRAW: [1.34, 1.06, 0.56],
  TERRA: [1.5, 0.74, 0.5],
  MOSS: [0.68, 0.9, 0.56],
  MOSS_DK: [0.5, 0.72, 0.46],
  WOOD_WARM: [1.16, 0.96, 0.82],
  WOOD_MID: [0.92, 0.78, 0.68],
  WOOD_DARK: [0.68, 0.56, 0.5],
  WOOD_BLACK: [0.44, 0.36, 0.33],
  STONE_WARM: [1.14, 1.05, 0.93],
  STONE_COOL: [0.88, 0.92, 1.0],
  STONE_DARK: [0.64, 0.68, 0.76],
  STONE_MOSS: [0.82, 0.92, 0.82],
  WHITE: [1, 1, 1],
  SHADE: [0.7, 0.72, 0.78],
};

export const WARM_LIGHT = [1.0, 0.6, 0.28];
export const FIRE_LIGHT = [1.0, 0.52, 0.2];
export const SACRED_LIGHT = [1.0, 0.72, 0.34];
export const FORGE_LIGHT = [1.0, 0.42, 0.14];
export const SPIRIT_LIGHT = [0.5, 0.78, 1.0];

/** 登记点光源（世界坐标）。 */
export function addLight(fx, x, y, z, r, color, intensity = 1, flicker = 0.15) {
  if (!fx || !fx.lights) return -1;
  fx.lights.push({ x, y, z, r, color, intensity, flicker });
  return fx.lights.length - 1;
}

/** 登记辉光贴片（加色，摄像机朝向）。 */
export function addGlow(fx, x, y, z, size, color, intensity = 1, opts = {}) {
  if (!fx || !fx.glows) return;
  fx.glows.push({ x, y, z, size, color, intensity, flicker: opts.flicker ?? 0.1, tex: opts.tex || 'glow_radial', light: opts.light ?? -1 });
}

/** 登记火焰（序列帧）。 */
export function addFlame(fx, x, y, z, size, opts = {}) {
  if (!fx || !fx.flames) return;
  fx.flames.push({ x, y, z, size, color: opts.color || [1.0, 0.72, 0.36], intensity: opts.intensity ?? 1.0, rate: opts.rate ?? 9, phase: opts.phase ?? 0, light: opts.light ?? -1, stretch: opts.stretch ?? 1.0 });
}

/** 登记烟/雾粒子发射器。 */
export function addSmoke(fx, x, y, z, opts = {}) {
  if (!fx || !fx.smokes) return;
  fx.smokes.push({ x, y, z, rate: opts.rate ?? 0.6, rise: opts.rise ?? 0.9, size: opts.size ?? 1.0, drift: opts.drift ?? 0.25, color: opts.color || [0.55, 0.55, 0.6], life: opts.life ?? 4.0, alpha: opts.alpha ?? 0.4, phase: opts.phase ?? 0 });
}

/** 登记静态精灵（花木、芦苇、莲花等）。 */
export function addItem(fx, tex, x, y, z, opts = {}) {
  if (!fx || !fx.items) return;
  fx.items.push({ tex, x, y, z, w: opts.w ?? 1, h: opts.h ?? 1, tint: opts.tint || [1, 1, 1], em: opts.em ?? 0, sway: opts.sway ?? 0, alpha: 1 });
}

/** 登记静态贴片（地面阴影、落叶、法阵等）。 */
export function addDecal(fx, tex, x, y, z, sx, sy, color, opts = {}) {
  if (!fx || !fx.decals) return;
  fx.decals.push({ tex, x, y, z, sx, sy, color, additive: !!opts.additive, rot: opts.rot || 0, flat: opts.flat ?? true });
}

/**
 * 牌匾：wood_dark 背板 + 贴图面片（略自发光，保证暗处可读）。
 * 局部坐标：正对 +Z，中心 (x,y,z)。
 */
export function plaque(mb, signKey, x, y, z, w, o = {}) {
  const { h = w * 0.38, frame = 0.09, boardTint = [0.4, 0.33, 0.3], tilt = 0, em = 0.22, frameTex = 'wood_dark' } = o;
  const zt = z + 0.05;
  // 背板与边框
  mb.box(frameTex, x - w / 2 - frame, y - h / 2 - frame, z - 0.07, x + w / 2 + frame, y + h / 2 + frame, z + 0.03, { tint: boardTint, uvScale: 0.5 });
  // 牌匾面片（带切角透明，裁切着色器丢弃透明像素）
  if (tilt) {
    const dy = Math.tan(tilt) * (h / 2 + frame);
    mb.quadUV(signKey, [x - w / 2, y - h / 2, zt], [x + w / 2, y - h / 2, zt], [x + w / 2, y + h / 2, zt + dy], [x - w / 2, y + h / 2, zt + dy], [0, 0, 1, 1], [1, 1, 1, em + 0.25]);
    return;
  }
  mb.quadUV(signKey, [x - w / 2, y - h / 2, zt], [x + w / 2, y - h / 2, zt], [x + w / 2, y + h / 2, zt], [x - w / 2, y + h / 2, zt], [0, 0, 1, 1], [1, 1, 1, em + 0.25]);
}

/**
 * 墙面窗：在 (x,y,z) 所在墙面（默认朝 +Z，可用 o.rot 旋转）贴窗扇。
 * 当 rot != 0 时 (x,y,z) 仍为世界/模型局部坐标中的位置，窗面沿旋转后的 +Z 法线向外偏移。
 */
export function windowOnWall(mb, x, y, z, w, h, o = {}) {
  const { lit = true, rot = 0, frameTint = T.WOOD_BLACK, tex = null, backTex = null, backEm = 0.9, bars = false, frameW = 0.09 } = o;
  mb.push();
  mb.moveTo(x, y, z);
  mb.rotateY(rot);
  const hw = w / 2, hh = h / 2;
  // 窗洞外框
  mb.box('wood_dark', -hw - frameW, -hh - frameW, 0.0, hw + frameW, hh + frameW, 0.07, { tint: frameTint, uvScale: 0.5 });
  if (backTex) {
    mb.quadUV(backTex, [-hw, -hh, 0.075], [hw, -hh, 0.075], [hw, hh, 0.075], [-hw, hh, 0.075], [0, 0, 1, 1], [1.0, 0.82, 0.55, backEm]);
  } else {
    const t = tex || (lit ? 'window_lit' : 'window_dark');
    mb.quadUV(t, [-hw, -hh, 0.075], [hw, -hh, 0.075], [hw, hh, 0.075], [-hw, hh, 0.075], [0, 0, 1, 1], [1, 1, 1, lit ? 0.95 : 0]);
  }
  if (bars) {
    // 木格窗棂（横竖细条）
    mb.box('wood_dark', -hw, -0.04, 0.07, hw, 0.04, 0.12, { tint: frameTint, uvScale: 0.5 });
    mb.box('wood_dark', -0.035, -hh, 0.07, 0.035, hh, 0.12, { tint: frameTint, uvScale: 0.5 });
  }
  // 窗台
  mb.box('wood_dark', -hw - frameW - 0.06, -hh - frameW - 0.08, 0.0, hw + frameW + 0.06, -hh - frameW, 0.17, { tint: frameTint, uvScale: 0.5 });
  mb.pop();
}

/** 木门：门洞 + 门扇 + 门框 + 门槛石阶。 */
export function doorOnWall(mb, x, y, z, w, h, o = {}) {
  const { rot = 0, tint = [1, 1, 1], em = 0, frameTint = T.WOOD_BLACK, frameW = 0.14, step = true, stepTex = 'ground_flagstone_b', stepTint = T.STONE_WARM, plaqueKey = null, open = false } = o;
  mb.push();
  mb.moveTo(x, y, z);
  mb.rotateY(rot);
  if (open) {
    // 敞开：暖光内景
    mb.box('wood_dark', -w / 2 - frameW, 0, -0.28, w / 2 + frameW, h + frameW, 0.04, { tint: frameTint, uvScale: 0.5 });
    mb.quadUV('window_lit', [-w / 2, 0.02, 0.045], [w / 2, 0.02, 0.045], [w / 2, h, 0.045], [-w / 2, h, 0.045], [0, 0, 1, 1], [1.0, 0.72, 0.42, 0.72]);
  } else {
    mb.box('wood_dark', -w / 2 - frameW, 0, -0.06, w / 2 + frameW, h + frameW, 0.04, { tint: frameTint, uvScale: 0.5 });
    mb.quadUV('door_wood', [-w / 2, 0, 0.05], [w / 2, 0, 0.05], [w / 2, h, 0.05], [-w / 2, h, 0.05], [0, 0, 1, 1], [tint[0], tint[1], tint[2], em]);
    // 门环
    mb.box('wood_dark', -0.22, h * 0.46, 0.05, -0.1, h * 0.46 + 0.12, 0.1, { tint: T.GOLD, uvScale: 0.5 });
    mb.box('wood_dark', 0.1, h * 0.46, 0.05, 0.22, h * 0.46 + 0.12, 0.1, { tint: T.GOLD, uvScale: 0.5 });
  }
  // 门楣
  mb.box('wood_dark', -w / 2 - frameW - 0.12, h + frameW - 0.02, 0.0, w / 2 + frameW + 0.12, h + frameW + 0.14, 0.1, { tint: frameTint, uvScale: 0.5 });
  if (step) {
    mb.box(stepTex, -w / 2 - 0.35, -0.14, 0.04, w / 2 + 0.35, 0.06, 0.55, { tint: stepTint, uvScale: 0.5 });
  }
  if (plaqueKey) plaque(mb, plaqueKey, 0, h + frameW + 0.55, 0.16, Math.min(w + 1.0, 2.8), { h: 0.86 });
  mb.pop();
}

/** 纸灯笼（自发光灯体 + 上下木盖 + 挂绳），返回灯芯局部坐标（世界坐标由 fx 另行登记）。 */
export function paperLantern(mb, x, y, z, s = 0.5, o = {}) {
  const { tint = [1.65, 0.78, 0.42], cord = 0.35, top = true, glowColor = [1.0, 0.56, 0.26] } = o;
  mb.push();
  mb.moveTo(x, y, z);
  if (cord > 0) mb.box('wood_dark', -0.03, s * 0.9, -0.03, 0.03, s * 0.9 + cord, 0.03, { tint: T.WOOD_BLACK, uvScale: 0.5 });
  mb.box('wood_dark', -s * 0.34, s * 0.78, -s * 0.34, s * 0.34, s * 0.94, s * 0.34, { tint: T.WOOD_BLACK, uvScale: 0.5 });
  mb.box('plaster', -s * 0.52, -s * 0.62, -s * 0.52, s * 0.52, s * 0.78, s * 0.52, { tint, em: 1.0, uvScale: 0.9 });
  mb.box('wood_dark', -s * 0.3, -s * 0.78, -s * 0.3, s * 0.3, -s * 0.62, s * 0.3, { tint: T.WOOD_BLACK, uvScale: 0.5 });
  // 流苏
  mb.box('plaster', -0.035, -s * 1.15, -0.035, 0.035, -s * 0.78, 0.035, { tint: [1.5, 0.6, 0.36], em: 0.5, uvScale: 0.5 });
  mb.pop();
  return glowColor;
}

/** 简单的灯：纸灯笼 + 点光源 + 辉光。位置为局部坐标，调用方需自行转换为世界坐标后调用 lightUse。 */
export function lanternAt(mb, fx, x, y, z, s = 0.5, o = {}) {
  const at = o.at || ((a, b, c) => [a, b, c]);
  const [wx, wy, wz] = at(x, y, z);
  const color = o.lightColor || WARM_LIGHT;
  const li = addLight(fx, wx, wy, wz, o.radius ?? 6.5, color, o.intensity ?? 1.0, 0.14);
  paperLantern(mb, x, y, z, s, o);
  addGlow(fx, wx, wy, wz, s * 5.2, o.glowColor || [1.0, 0.58, 0.28], o.glow ?? 0.55, { flicker: 0.12, light: li });
  return li;
}

/** 悬挂的幌子 / 布幡（双面）。 (x,y,z) 为布面上沿中点。 */
export function bannerCloth(mb, key, x, y, z, w, h, o = {}) {
  const { tint = [1, 1, 1], em = 0.18, rot = 0, flip = false } = o;
  mb.push();
  mb.moveTo(x, y, z);
  mb.rotateY(rot);
  const hw = w / 2;
  if (!flip) {
    mb.quadUV(key, [-hw, -h, 0], [hw, -h, 0], [hw, 0, 0], [-hw, 0, 0], [0, 0, 1, 1], [tint[0], tint[1], tint[2], em]);
    mb.quadUV(key, [hw, -h, -0.02], [-hw, -h, -0.02], [-hw, 0, -0.02], [hw, 0, -0.02], [0, 0, 1, 1], [tint[0] * 0.8, tint[1] * 0.8, tint[2] * 0.8, em]);
  } else {
    mb.quadUV(key, [hw, -h, 0], [-hw, -h, 0], [-hw, 0, 0], [hw, 0, 0], [0, 0, 1, 1], [tint[0], tint[1], tint[2], em]);
  }
  mb.pop();
}

/** 方形火盆 / 香炉底座（石质）+ 顶部火焰与灯光。 */
export function fireBowl(mb, fx, x, y, z, o = {}) {
  const { r = 0.55, h = 0.75, stoneTint = T.STONE_DARK, big = false } = o;
  mb.push();
  mb.moveTo(x, y, z);
  // 三足
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    mb.box('stone_wall_dark', Math.cos(a) * r * 0.72 - 0.11, 0, Math.sin(a) * r * 0.72 - 0.11, Math.cos(a) * r * 0.72 + 0.11, h * 0.5, Math.sin(a) * r * 0.72 + 0.11, { tint: stoneTint, uvScale: 0.8 });
  }
  // 炉身
  mb.cylinder('stone_wall_dark', 0, h * 0.42, 0, r * 0.78, h * 0.38, 10, { tint: stoneTint, top: false, uvScale: 0.7 });
  mb.cylinder('stone_wall_dark', 0, h * 0.72, 0, r, h * 0.16, 10, { tint: stoneTint, top: false, uvScale: 0.7 });
  // 炭火
  mb.cylinder('stone_wall_dark', 0, h * 0.84, 0, r * 0.88, 0.05, 10, { tint: [1.6, 0.55, 0.2], em: 0.95, topTint: [2.2, 0.85, 0.25], uvScale: 0.7 });
  mb.pop();
  const topY = y + h * 0.9;
  const at = o.at || ((a, b, c) => [a, b, c]);
  const [wx, wy, wz] = at(x, topY, z);
  const li = addLight(fx, wx, wy + 0.35, wz, big ? 10.5 : 6.5, FIRE_LIGHT, big ? 1.5 : 1.05, 0.34);
  addFlame(fx, wx, wy - 0.05, wz, big ? 1.9 : 1.1, { light: li, rate: 8, stretch: big ? 1.25 : 1.0 });
  addGlow(fx, wx, wy + 0.3, wz, big ? 6.5 : 3.6, [1.0, 0.55, 0.24], big ? 0.72 : 0.5, { flicker: 0.3, light: li });
  return li;
}

/** 石灯笼（含灯室暖光）。局部 y=0 起。 */
export function stoneLantern(mb, fx, x, y, z, o = {}) {
  const { s = 1, lit = true } = o;
  mb.push();
  mb.moveTo(x, y, z);
  // 基座
  mb.box('stone_wall', -0.42 * s, 0, -0.42 * s, 0.42 * s, 0.18 * s, 0.42 * s, { tint: T.STONE_COOL, uvScale: 0.8 });
  mb.box('stone_wall', -0.3 * s, 0.18 * s, -0.3 * s, 0.3 * s, 0.32 * s, 0.3 * s, { tint: T.STONE_COOL, uvScale: 0.8 });
  // 竿
  mb.box('stone_wall', -0.14 * s, 0.32 * s, -0.14 * s, 0.14 * s, 1.05 * s, 0.14 * s, { tint: T.STONE_WARM, uvScale: 0.8 });
  mb.box('stone_wall', -0.24 * s, 1.02 * s, -0.24 * s, 0.24 * s, 1.14 * s, 0.24 * s, { tint: T.STONE_WARM, uvScale: 0.8 });
  // 灯室（四面发光窗 + 角柱）
  const y0 = 1.14 * s, y1 = 1.52 * s, r = 0.27 * s;
  mb.box('stone_wall', -r, y0, -r, r, y1, r, lit ? { tint: [1.75, 1.25, 0.72], em: 0.92, uvScale: 0.9 } : { tint: T.STONE_DARK, uvScale: 0.8 });
  for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    mb.box('stone_wall', dx * r - 0.045 * s, y0, dz * r - 0.045 * s, dx * r + 0.045 * s, y1, dz * r + 0.045 * s, { tint: T.STONE_COOL, uvScale: 0.8 });
  }
  // 笠（四坡小顶）
  mb.box('stone_wall', -0.46 * s, y1, -0.46 * s, 0.46 * s, y1 + 0.09 * s, 0.46 * s, { tint: T.STONE_COOL, uvScale: 0.8 });
  mb.box('stone_wall', -0.34 * s, y1 + 0.09 * s, -0.34 * s, 0.34 * s, y1 + 0.2 * s, 0.34 * s, { tint: T.STONE_WARM, uvScale: 0.8 });
  mb.box('stone_wall', -0.2 * s, y1 + 0.2 * s, -0.2 * s, 0.2 * s, y1 + 0.3 * s, 0.2 * s, { tint: T.STONE_WARM, uvScale: 0.8 });
  mb.box('stone_wall', -0.09 * s, y1 + 0.3 * s, -0.09 * s, 0.09 * s, y1 + 0.44 * s, 0.09 * s, { tint: T.STONE_COOL, uvScale: 0.8 });
  mb.pop();
  if (lit) {
    const cy = y + 1.34 * s;
    const at = o.at || ((a, b, c) => [a, b, c]);
    const [wx, wy, wz] = at(x, cy, z);
    const li = addLight(fx, wx, wy, wz, 4.6 * s, [1.0, 0.68, 0.36], 0.82, 0.1);
    addGlow(fx, wx, wy, wz, 2.3 * s, [1.0, 0.64, 0.32], 0.5, { flicker: 0.1, light: li });
    addFlame(fx, wx, wy - 0.1, wz, 0.42 * s, { light: li, rate: 7, intensity: 0.75 });
    return li;
  }
  return -1;
}

/** 木柱（方柱）。 */
export function post(mb, tex, x, z, y0, y1, size = 0.22, tint = T.WOOD_BLACK, o = {}) {
  const hs = size / 2;
  mb.box(tex, x - hs, y0, z - hs, x + hs, y1, z + hs, { tint, uvScale: 0.5, ...o });
}

/** 红漆圆柱（带石础）。 */
export function redColumn(mb, x, z, y0, y1, r = 0.19, o = {}) {
  const { tint = T.VERMILION, base = true } = o;
  if (base) {
    mb.cylinder('stone_wall', x, y0 - 0.02, z, r * 1.5, 0.16, 10, { tint: T.STONE_COOL, top: true, uvScale: 0.8 });
  }
  mb.cylinder('wood_wall', x, base ? y0 + 0.14 : y0, z, r, (y1 - y0) - (base ? 0.14 : 0), 10, { tint, top: false, uvScale: 0.9 });
  // 柱头金箍
  mb.cylinder('wood_dark', x, y1 - 0.16, z, r * 1.18, 0.14, 10, { tint: o.bandTint || T.GOLD, top: false, uvScale: 0.8 });
}
