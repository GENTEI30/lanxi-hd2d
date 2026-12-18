/**
 * 角色绘制：精灵表（下/左/右/上 四方向行）→ cutout 动态批次，带脚下阴影。
 * 帧规格：主角 / NPC 48×48，世界高度 1.5；敌人 64×64、首领 96×96（战斗界面使用）。
 */
import { clamp } from '../core/math.js';

export const DIR_ROW = { down: 0, left: 1, right: 2, up: 3 };
export const DIR_VEC = { down: [0, 1], left: [-1, 0], right: [1, 0], up: [0, -1] };
export const CHAR_W = 1.5;      // 48px 帧对应的世界宽度（正方形帧）
const FEET_MARGIN = 0.065;     // 立绘脚底距帧底的留白（世界单位）

/** 四方向朝向：由向量求最接近的方向名。 */
export function facingFromVec(dx, dz) {
  if (Math.abs(dx) >= Math.abs(dz)) return dx >= 0 ? 'right' : 'left';
  return dz >= 0 ? 'down' : 'up';
}
export function oppositeFacing(f) {
  return f === 'down' ? 'up' : f === 'up' ? 'down' : f === 'left' ? 'right' : 'left';
}
/** 面向目标的方向名。 */
export function facingToward(x0, z0, x1, z1) {
  const dx = x1 - x0, dz = z1 - z0;
  if (Math.abs(dx) > Math.abs(dz) * 0.9) return dx >= 0 ? 'right' : 'left';
  return dz >= 0 ? 'down' : 'up';
}

/** 精灵表的一帧（裁剪式广告牌，面向 +Z 固定）。 */
export function drawFrame(cutout, assets, sheet, row, frame, x, footY, z, worldW = CHAR_W, col = [1, 1, 1, 0]) {
  if (!assets.has(sheet)) return;
  const uv = assets.frameUV(sheet, row, frame);
  const hw = worldW * 0.5;
  cutout.quad(sheet, [x - hw, footY, z], [x + hw, footY, z], [x + hw, footY + worldW, z], [x - hw, footY + worldW, z], uv, col);
}

/** 角色（脚底中心在 x, gy, z）。 */
export function drawActor(cutout, assets, sheet, facing, frame, x, gy, z, worldW = CHAR_W, col = [1, 1, 1, 0]) {
  drawFrame(cutout, assets, sheet, DIR_ROW[facing] ?? 0, frame, x, gy - FEET_MARGIN * (worldW / CHAR_W), z, worldW, col);
}

/** 脚下椭圆阴影（去色预乘贴片）。 */
export function drawShadow(decal, x, gy, z, worldW = CHAR_W, alpha = 0.5) {
  decal.ground('shadow_blob', x, gy + 0.035, z, worldW * 0.9, worldW * 0.46, [1, 1, 1, alpha], 0);
}

/** 通用帧动画：按时间取当前帧。 */
export function animFrame(time, fps, frames, offset = 0) {
  const f = Math.floor(time * fps + offset);
  return ((f % frames) + frames) % frames;
}

/** 弹跳任务标记（"！"）——使用运行时画布贴图。 */
export function ensureMarkers(assets) {
  if (assets.has('_marker_exclaim')) return;
  const mk = (key, glyph, fg, bg, stroke) => {
    const cv = document.createElement('canvas');
    cv.width = 64; cv.height = 72;
    const g = cv.getContext('2d');
    // 倒水滴形底板
    g.beginPath();
    g.moveTo(32, 70);
    g.quadraticCurveTo(22, 52, 12, 38);
    g.arc(32, 28, 22, Math.PI * 0.82, Math.PI * 0.18, false);
    g.quadraticCurveTo(42, 52, 32, 70);
    g.closePath();
    g.fillStyle = bg; g.fill();
    g.lineWidth = 4; g.strokeStyle = stroke; g.stroke();
    g.fillStyle = fg;
    g.font = `bold 34px "KaiTi","STKaiti","Noto Serif CJK SC",serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(glyph, 32, 29);
    assets.registerImage(key, cv, { kind: 'label', category: 'label' });
  };
  mk('_marker_exclaim', '!', '#fff7e0', '#c8402c', '#7a2014');
  mk('_marker_heart', '♥', '#fff3e6', '#e0674f', '#8a2c20');
  mk('_marker_stone', '◆', '#10262a', '#8fd6d0', '#123c40');
}

/** 世界坐标中的浮动标记（带弹跳）。 */
export function drawMarker(cutout, key, x, headY, z, time, size = 0.62, phase = 0) {
  const bob = Math.sin(time * 3.4 + phase) * 0.08;
  const w = size, h = size * 72 / 64;
  cutout.billboard(key, x, headY + bob, z + 0.05, w, h, [0, 0, 1, 1], [1, 1, 1, 0.15]);
}

/** 提示条背景（世界空间 DOM 浮标用投影计算，见 main）。 */
export function clampUnit(v) { return clamp(v, 0, 1); }
