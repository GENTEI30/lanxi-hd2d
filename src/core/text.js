/**
 * 运行时文字贴图：路牌、渡口牌、告示等需要随数据变化的小牌子。
 * 使用系统楷体/宋体在 Canvas 2D 上绘制后上传为 WebGL 纹理（只创建一次，按 key 缓存）。
 */

/** 绘制到 Canvas 并返回画布（不依赖 WebGL，便于测试）。 */
export function drawLabel(text, opts = {}) {
  const {
    w = 256, h = 64,
    bg = '#4d3323', bg2 = null, fg = '#f7e6bd', stroke = '#2a1a10',
    border = '#c9a25a', border2 = '#6a4a2e',
    fontSize = 34, font = '"STKaiti","KaiTi","Kaiti SC","FangSong","SimSun",serif',
    pad = 8, radius = 6, align = 'center', weight = 'bold', arrow = null,
  } = opts;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  // 底色（圆角切角牌）
  const r = Math.min(radius, h * 0.3);
  g.beginPath();
  g.moveTo(r + 2, 1); g.lineTo(w - r - 3, 1); g.lineTo(w - 1, r + 1); g.lineTo(w - 1, h - r - 2);
  g.lineTo(w - r - 3, h - 1); g.lineTo(r + 2, h - 1); g.lineTo(1, h - r - 2); g.lineTo(1, r + 1);
  g.closePath();
  const grad = g.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, bg2 || bg);
  grad.addColorStop(1, bg);
  g.fillStyle = grad;
  g.fill();
  // 木纹横线
  g.globalAlpha = 0.18;
  g.strokeStyle = '#000';
  g.lineWidth = 1;
  for (let y = 5; y < h - 3; y += 5) { g.beginPath(); g.moveTo(3, y); g.lineTo(w - 3, y); g.stroke(); }
  g.globalAlpha = 1;
  // 双线边框
  g.strokeStyle = border2; g.lineWidth = 3; g.stroke();
  g.strokeStyle = border; g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(r + 4, 4); g.lineTo(w - r - 5, 4); g.lineTo(w - 4, r + 4); g.lineTo(w - 4, h - r - 5);
  g.lineTo(w - r - 5, h - 4); g.lineTo(r + 4, h - 4); g.lineTo(4, h - r - 5); g.lineTo(4, r + 4);
  g.closePath(); g.stroke();
  // 文字
  let fs = fontSize;
  g.textBaseline = 'middle';
  g.font = `${weight} ${fs}px ${font}`;
  const maxW = w - pad * 2 - (arrow ? 26 : 0);
  const tw = g.measureText(text).width;
  if (tw > maxW) { fs = Math.max(10, Math.floor(fs * maxW / tw)); g.font = `${weight} ${fs}px ${font}`; }
  const tx = arrow === 'left' ? w / 2 + 10 : align === 'left' ? pad + 6 : w / 2;
  g.textAlign = align === 'left' ? 'left' : 'center';
  g.lineJoin = 'round';
  g.lineWidth = Math.max(2, fs * 0.12);
  g.strokeStyle = stroke;
  g.strokeText(text, tx, h / 2 + 1);
  g.fillStyle = fg;
  g.fillText(text, tx, h / 2 + 1);
  if (arrow === 'left' || arrow === 'right') {
    const ax = arrow === 'left' ? 14 : w - 24;
    g.fillStyle = fg; g.strokeStyle = stroke; g.lineWidth = 2.5;
    g.beginPath();
    if (arrow === 'left') { g.moveTo(ax, h / 2); g.lineTo(ax + 13, h / 2 - 9); g.lineTo(ax + 13, h / 2 + 9); }
    else { g.moveTo(ax + 10, h / 2); g.lineTo(ax - 3, h / 2 - 9); g.lineTo(ax - 3, h / 2 + 9); }
    g.closePath(); g.fill(); g.stroke();
  }
  return c;
}

/** 圆形光斑 / 柔和圆点等程序纹理。 */
export function radialCanvas(size, inner, outer, power = 1) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (x + 0.5) / size * 2 - 1, dy = (y + 0.5) / size * 2 - 1;
    const d = Math.min(1, Math.hypot(dx, dy));
    const t = Math.pow(1 - d, power);
    const i = (y * size + x) * 4;
    img.data[i] = inner[0]; img.data[i + 1] = inner[1]; img.data[i + 2] = inner[2];
    img.data[i + 3] = Math.round(255 * (outer + (1 - outer) * t) * (d < 1 ? 1 : 0));
  }
  g.putImageData(img, 0, 0);
  return c;
}
