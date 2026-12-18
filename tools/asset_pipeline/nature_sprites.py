"""自然物像素精灵生成器：枫树/银杏/松/竹/柳/桃，灌木、芦苇、荷花、草花、岩石等。

树冠采用“多团簇层叠 + 左上受光 + 右下压暗 + 叶缘飞点 + 像素噪点”的程序化画法，
输出带透明通道的大尺寸像素精灵（112×136 等），与 HD-2D 场景中的 2D 立牌角色同一像素语言。
"""
from __future__ import annotations

import math
import random
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

from pixlib import (TEX_DIR, load_manifest, save_manifest, register_tex, new_layer, layer_from_pixels,
                    draw_poly, draw_rect, draw_ellipse, draw_line, draw_px, composite, rgba255)

OUTLINE = "#201a22"
OUTLINE_SOFT = "#1a161d"


def _l(w, h):
    return new_layer(w, h)


def _ellipse_f(d, cx, cy, rx, ry, fill):
    d.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=rgba255(fill))


def outline_n(img, color=OUTLINE, n=1):
    """n 像素外描边。"""
    arr = np.array(img)
    alpha = arr[:, :, 3] > 40
    for _ in range(n):
        pad = np.pad(alpha, 1, mode="constant", constant_values=False)
        dil = np.zeros_like(alpha)
        h, w = alpha.shape
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dy or dx:
                    dil |= pad[1 + dy:1 + dy + h, 1 + dx:1 + dx + w]
        alpha = dil
    ring = alpha & (~(arr[:, :, 3] > 40))
    out = arr.copy()
    out[ring] = rgba255(color)
    return layer_from_pixels(out)


def shift(img, dx, dy):
    arr = np.array(img)
    out = np.zeros_like(arr)
    h, w = arr.shape[:2]
    x0s, x0d = max(0, -dx), max(0, dx)
    y0s, y0d = max(0, -dy), max(0, dy)
    ww, hh = w - abs(dx), h - abs(dy)
    out[y0d:y0d + hh, x0d:x0d + ww] = arr[y0s:y0s + hh, x0s:x0s + ww]
    return layer_from_pixels(out)


def tapered(img, pts, widths, fill, joint=True):
    d = ImageDraw.Draw(img)
    c = rgba255(fill)
    N = len(pts)
    if N < 2:
        return
    for i in range(N - 1):
        x0, y0 = pts[i]
        x1, y1 = pts[i + 1]
        w0 = widths[i] if isinstance(widths, (list, tuple)) else widths
        w1 = widths[i + 1] if isinstance(widths, (list, tuple)) else widths
        dx, dy = x1 - x0, y1 - y0
        L = math.hypot(dx, dy) or 1
        nx, ny = -dy / L, dx / L
        poly = [(x0 + nx * w0 / 2, y0 + ny * w0 / 2), (x1 + nx * w1 / 2, y1 + ny * w1 / 2),
                (x1 - nx * w1 / 2, y1 - ny * w1 / 2), (x0 - nx * w0 / 2, y0 - ny * w0 / 2)]
        d.polygon([(round(x), round(y)) for x, y in poly], fill=c)
        if joint:
            for (jx, jy, jw) in ((x0, y0, w0), (x1, y1, w1)):
                d.ellipse([jx - jw / 2, jy - jw / 2, jx + jw / 2, jy + jw / 2], fill=c)


def draw_branch(img, pts, widths, cols, light=True):
    """cols: (dark, base, light)."""
    if light:
        tapered(img, [(x - 1.2, y - 1.0) for x, y in pts], [w + 2.2 for w in widths], cols[0])
    else:
        tapered(img, [(x + 1.0, y + 1.0) for x, y in pts], [w + 2.0 for w in widths], "#2c252c")
    tapered(img, pts, widths, cols[1])
    if light:
        tapered(img, [(x - 1.2, y - 0.8) for x, y in pts], [max(1.0, w * 0.42) for w in widths], cols[2])


# ----------------------------------------------------------------------------
# 叶团
# ----------------------------------------------------------------------------

MAPLE_RED = {"d": "#6e1f2a", "b": "#a43135", "m": "#cf4a3a", "l": "#ea6a3f", "h": "#f79552", "x": "#ffc06a"}
MAPLE_ORANGE = {"d": "#7a3a20", "b": "#b95524", "m": "#dd7a2c", "l": "#f09d3c", "h": "#ffbe5c", "x": "#ffe08a"}
MAPLE_GOLD = {"d": "#7d5a1c", "b": "#b88625", "m": "#dcaa33", "l": "#f2c94b", "h": "#ffe37e", "x": "#fff3b0"}
GINKGO = {"d": "#8a6a1a", "b": "#c29a22", "m": "#e6c038", "l": "#f7dc5a", "h": "#fff08e", "x": "#fff9c8"}
PINE = {"d": "#163a32", "b": "#1f5142", "m": "#2e6e52", "l": "#4b8f62", "h": "#7ab57a", "x": "#a9d69a"}
WILLOW = {"d": "#2f4a35", "b": "#486b45", "m": "#6b8f52", "l": "#97b264", "h": "#c4d27e", "x": "#e2e59a"}
PEACH = {"d": "#8f3f5a", "b": "#c25a78", "m": "#e5849a", "l": "#f7aebe", "h": "#ffe0e6", "x": "#fff3f6"}
BUSH_GREEN = {"d": "#24402f", "b": "#356043", "m": "#4d7d50", "l": "#6f9c5a", "h": "#9bbd68", "x": "#c4d882"}


def clump(img, cx, cy, rx, ry, pal, rng, detail=1):
    """一团云状树叶：暗底 → 基色 → 中间色 → 受光 → 高光，外加边缘碎叶。"""
    d = ImageDraw.Draw(img)
    # 1. 不规则暗底（多枚椭圆形成云边）
    _ellipse_f(d, cx, cy + ry * 0.12, rx * 0.98, ry * 0.86, pal["d"])
    for _ in range(5):
        ang = rng.uniform(0, math.tau)
        ox, oy = math.cos(ang) * rx * 0.62, math.sin(ang) * ry * 0.55
        _ellipse_f(d, cx + ox, cy + oy, rng.uniform(0.36, 0.56) * rx, rng.uniform(0.34, 0.5) * ry, pal["d"])
    # 2. 基色，整体略上移
    _ellipse_f(d, cx - rx * 0.05, cy - ry * 0.05, rx * 0.9, ry * 0.78, pal["b"])
    for _ in range(4):
        ang = rng.uniform(0, math.tau)
        _ellipse_f(d, cx + math.cos(ang) * rx * 0.5 - rx * 0.05, cy + math.sin(ang) * ry * 0.42 - ry * 0.05,
                   rng.uniform(0.3, 0.46) * rx, rng.uniform(0.3, 0.42) * ry, pal["b"])
    # 3. 中间色，偏左上
    _ellipse_f(d, cx - rx * 0.16, cy - ry * 0.12, rx * 0.74, ry * 0.64, pal["m"])
    for _ in range(3):
        _ellipse_f(d, cx - rng.uniform(0.1, 0.45) * rx, cy - rng.uniform(0.1, 0.4) * ry,
                   rng.uniform(0.24, 0.38) * rx, rng.uniform(0.22, 0.34) * ry, pal["m"])
    # 4. 受光与高光（集中在左上）
    _ellipse_f(d, cx - rx * 0.26, cy - ry * 0.28, rx * 0.52, ry * 0.44, pal["l"])
    _ellipse_f(d, cx - rx * 0.34, cy - ry * 0.38, rx * 0.34, ry * 0.3, pal["h"])
    _ellipse_f(d, cx - rx * 0.38, cy - ry * 0.44, rx * 0.18, ry * 0.16, pal["x"])
    if detail >= 2:
        for _ in range(3):
            _ellipse_f(d, cx - rng.uniform(0.05, 0.55) * rx, cy - rng.uniform(0.2, 0.55) * ry,
                       rng.uniform(0.1, 0.2) * rx, rng.uniform(0.09, 0.16) * ry, pal["l"])
            _ellipse_f(d, cx + rng.uniform(0.2, 0.6) * rx, cy + rng.uniform(0.1, 0.45) * ry,
                       rng.uniform(0.12, 0.22) * rx, rng.uniform(0.1, 0.18) * ry, pal["d"])
    # 5. 边缘碎叶（飞点）
    n = int(max(3, rx * 0.35 * detail))
    for _ in range(n):
        ang = rng.uniform(0, math.tau)
        rr = rng.uniform(0.86, 1.14)
        px = cx + math.cos(ang) * rx * rr
        py = cy + math.sin(ang) * ry * rr * 0.9
        col = rng.choice([pal["b"], pal["m"], pal["l"], pal["d"]])
        sz = rng.choice([1, 2, 2, 3])
        d.rectangle([px - sz / 2, py - sz / 2, px + sz / 2, py + sz / 2], fill=rgba255(col))


def speckle(img, rng, sy, sx, pal, density=0.0022, alpha=150):
    """在已有叶团内部随机撒 2×2 像素亮/暗斑，增加像素质感。"""
    arr = np.array(img)
    mask = arr[:, :, 3] > 200
    ys, xs = np.where(mask)
    if len(ys) == 0:
        return img
    out = arr.copy()
    count = int(len(ys) * density)
    for _ in range(count):
        i = rng.integers(0, len(ys))
        y, x = int(ys[i]), int(xs[i])
        # 上部多亮斑，下部多暗斑
        rel = (y - ys.min()) / max(1, (ys.max() - ys.min()))
        if rng.random() > rel * 0.9:
            col = rng.choice([pal["l"], pal["h"], pal["m"]])
        else:
            col = rng.choice([pal["d"], pal["b"]])
        c = rgba255(col)
        a = alpha
        for dy in range(0, 2):
            for dx in range(0, 2):
                yy, xx = y + dy, x + dx
                if 0 <= yy < out.shape[0] and 0 <= xx < out.shape[1] and out[yy, xx, 3] > 180:
                    out[yy, xx, :3] = (out[yy, xx, :3].astype(np.uint16) * (255 - a) + np.array(c[:3]) * a) // 255
    return layer_from_pixels(out)


def leaf_cloud_tree(W, H, pal, rng, trunk_cols=("#3a2a27", "#5d4233", "#8a6848"), seed_shape="maple",
                    clump_count=18, canopy_box=(0.08, 0.05, 0.92, 0.62), trunk_h=0.52, detail=2,
                    extra_leaves=True, outline_color=OUTLINE):
    """通用阔叶树：树干+分叉 → 多团叶簇由后至前堆叠。"""
    base_x = W * 0.5
    base_y = H - 5
    trunk = _l(W, H)
    # 根部
    for k in range(-2, 3):
        tapered(trunk, [(base_x + k * 4, base_y - 1), (base_x + k * 7.5, base_y - 5)], [8 - abs(k) * 1.5, 3],
                trunk_cols[0])
    # 主干（略弯）
    lean = rng.uniform(-0.04, 0.04) * W
    top_y = H * (1 - trunk_h)
    main_pts = [(base_x + lean * 0.1, base_y), (base_x + lean * 0.4, base_y - (base_y - top_y) * 0.4),
                (base_x + lean * 0.85, base_y - (base_y - top_y) * 0.75), (base_x + lean, top_y)]
    main_w = [W * 0.13, W * 0.1, W * 0.075, W * 0.05]
    draw_branch(trunk, main_pts, main_w, trunk_cols)
    # 主枝
    bx_end, by_end = main_pts[-1]
    branches = []
    nb = rng.integers(3, 5)
    for k in range(nb):
        ang = math.radians(rng.uniform(-150, -30)) if k > 0 else -math.pi / 2
        # 手工分布：左、右、中
        angs = [-2.45, -0.7, -1.9, -1.2, -2.8, -0.3]
        ang = angs[k % len(angs)] + rng.uniform(-0.2, 0.2)
        L = rng.uniform(0.2, 0.34) * H
        ex = bx_end + math.cos(ang) * L
        ey = by_end + math.sin(ang) * L
        mx = (bx_end + ex) / 2 + rng.uniform(-6, 6)
        my = (by_end + ey) / 2 + rng.uniform(-8, 0)
        draw_branch(trunk, [(bx_end, by_end), (mx, my), (ex, ey)], [main_w[-1] * 1.05, main_w[-1] * 0.75, 4],
                    trunk_cols)
        branches.append((ex, ey))
        if rng.random() < 0.75:
            ex2 = ex + rng.uniform(-22, 22)
            ey2 = ey - rng.uniform(10, 26)
            draw_branch(trunk, [(mx, my), ((mx + ex2) / 2, (my + ey2) / 2), (ex2, ey2)], [7, 5, 3], trunk_cols)

    # 叶团分布：先暗后亮，从左后到右前，再补顶层亮团
    x0, y0, x1, y1 = [v * (W if i % 2 == 0 else H) for i, v in enumerate(canopy_box)]
    cx0, cy0 = (x0 + x1) / 2, (y0 + y1) / 2
    rx_all, ry_all = (x1 - x0) / 2, (y1 - y0) / 2
    canopy = _l(W, H)
    # 背后的大暗团（不参与描边→ 参与，但会被前面的盖住）
    back = _l(W, H)
    for _ in range(max(4, clump_count // 3)):
        ang = rng.uniform(0, math.tau)
        rr = rng.uniform(0.35, 0.7)
        cx = cx0 + math.cos(ang) * rx_all * rr
        cy = cy0 + math.sin(ang) * ry_all * rr
        clump(back, cx + 4, cy + 5, rx_all * 0.5, ry_all * 0.5, pal, rng, detail=1)
    back = outline_n(back, outline_color, 1)

    items = []
    for i in range(clump_count):
        # 使用黄金角分布在椭圆内，使轮廓不规则而饱满
        ang = i * 2.399963 + rng.uniform(-0.3, 0.3)
        rr = math.sqrt((i + 0.5) / clump_count) * rng.uniform(0.72, 0.94)
        cx = cx0 + math.cos(ang) * rx_all * rr
        cy = cy0 + math.sin(ang) * ry_all * rr * 0.88
        rad = rx_all * rng.uniform(0.3, 0.44) * (1.15 - rr * 0.25)
        items.append((cy, cx, rad))
    items.sort()
    for cy, cx, rad in items:
        clump(canopy, cx, cy, rad, rad * rng.uniform(0.74, 0.9), pal, rng, detail=detail)
    canopy = speckle(canopy, rng, W, H, pal, density=0.0026, alpha=150)

    # 顶层亮团（左上更亮）
    lights = _l(W, H)
    for _ in range(max(3, clump_count // 4)):
        ang = rng.uniform(math.pi * 0.85, math.pi * 1.75)
        rr = rng.uniform(0.2, 0.65)
        cx = cx0 + math.cos(ang) * rx_all * rr
        cy = cy0 + math.sin(ang) * ry_all * rr * 0.8
        rad = rx_all * rng.uniform(0.2, 0.3)
        d = ImageDraw.Draw(lights)
        _ellipse_f(d, cx, cy, rad, rad * 0.72, pal["l"])
        _ellipse_f(d, cx - rad * 0.18, cy - rad * 0.16, rad * 0.66, rad * 0.46, pal["h"])
        _ellipse_f(d, cx - rad * 0.3, cy - rad * 0.24, rad * 0.28, rad * 0.2, pal["x"])
    # 边缘飞叶
    if extra_leaves:
        for _ in range(22):
            ang = rng.uniform(0, math.tau)
            rr = rng.uniform(0.92, 1.12)
            px = cx0 + math.cos(ang) * rx_all * rr
            py = cy0 + math.sin(ang) * ry_all * rr * 0.9
            col = pal["l"] if py < cy0 else pal["m"]
            sz = rng.choice([2, 2, 3, 4])
            draw_rect(lights, (px - sz / 2, py - sz / 2, px + sz / 2, py + sz / 2), col)
            if rng.random() < 0.4:
                draw_px(lights, px + rng.choice([-3, 3]), py + rng.choice([-2, 2]), pal["h"])

    tree = _l(W, H)
    tree = composite(tree, trunk)
    tree = composite(tree, back)
    tree = composite(tree, canopy)
    tree = composite(tree, lights)
    # 统一外描边
    out = outline_n(tree, outline_color, 1)
    # 再补一次外轮廓，使轮廓更厚重
    arr = np.array(out)
    alpha = arr[:, :, 3] > 40
    # 仅在已有非透明像素外侧扩展 1px（避免像素画过细）
    pad = np.pad(alpha, 1, mode="constant", constant_values=False)
    dil = np.zeros_like(alpha)
    h, w = alpha.shape
    for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1), (-1, -1), (-1, 1), (1, -1), (1, 1)):
        dil |= pad[1 + dy:1 + dy + h, 1 + dx:1 + dx + w]
    ring = dil & (~alpha)
    arr[ring] = rgba255(outline_color)
    return layer_from_pixels(arr)


def draw_maple(pal, seed, W=112, H=136):
    rng = np.random.default_rng(seed)
    return leaf_cloud_tree(W, H, pal, rng, clump_count=20, canopy_box=(0.05, 0.04, 0.95, 0.6),
                           trunk_h=0.55, detail=2)


def draw_ginkgo(seed, W=112, H=140):
    rng = np.random.default_rng(seed)
    pal = GINKGO
    img = leaf_cloud_tree(W, H, pal, rng, clump_count=16, canopy_box=(0.14, 0.03, 0.88, 0.62),
                          trunk_h=0.62, detail=2, trunk_cols=("#3d2d25", "#644a36", "#937350"))
    # 银杏扇形叶点缀
    d = ImageDraw.Draw(img)
    for _ in range(18):
        x = rng.uniform(W * 0.2, W * 0.8)
        y = rng.uniform(H * 0.12, H * 0.5)
        if img.getpixel((int(x), int(y) % H))[3] > 200:
            draw_poly(img, [(x - 3, y + 2), (x - 4, y - 2), (x, y - 4), (x + 4, y - 2), (x + 3, y + 2), (x, y + 1)],
                      rng.choice([pal["l"], pal["h"], pal["x"]]))
    return img


def draw_pine(seed, W=104, H=136):
    rng = np.random.default_rng(seed)
    pal = PINE
    img = _l(W, H)
    trunk_cols = ("#33241f", "#5a3a2b", "#8a5f44")
    base_x, base_y = W * 0.52, H - 5
    # 斜干
    trunk_pts = [(base_x, base_y), (base_x - W * 0.04, H * 0.68), (base_x + W * 0.05, H * 0.44),
                 (base_x - W * 0.01, H * 0.2)]
    tw = [W * 0.12, W * 0.1, W * 0.075, W * 0.035]
    draw_branch(img, trunk_pts, tw, trunk_cols)
    # 斜枝
    branch_specs = [(0.52, -1, 0.34), (0.42, 1, 0.32), (0.32, -1, 0.3), (0.24, 1, 0.24), (0.16, -1, 0.18)]
    for frac, s, length in branch_specs:
        idx = min(len(trunk_pts) - 1, int(frac * (len(trunk_pts) - 1)))
        bx = base_x + (trunk_pts[idx][0] - base_x) * 0.8
        by = H * (1 - frac * 0.8) - 6
        ex = bx + s * W * length
        ey = by - H * 0.05
        draw_branch(img, [(bx, by), ((bx + ex) / 2, by - 3), (ex, ey)], [6, 4.5, 2.5], trunk_cols)
    # 针叶层
    tiers = [(0.14, 0.34, 0.085, 1.0), (0.24, 0.46, 0.095, -1.0), (0.34, 0.52, 0.1, 1.0),
             (0.44, 0.50, 0.1, -1.0), (0.54, 0.42, 0.09, 1.0), (0.64, 0.32, 0.08, -1.0)]
    for frac, spread, thick, side in tiers:
        cy = H * frac
        cx = base_x + side * W * 0.09
        w = W * spread
        th = H * thick
        # 暗底
        for k in range(9):
            px = cx + (k - 4) * w * 0.21 + rng.uniform(-3, 3)
            py = cy + abs(k - 4) * th * 0.12 + rng.uniform(-2, 2)
            rx = w * rng.uniform(0.16, 0.24)
            ry = th * rng.uniform(0.42, 0.58)
            d = ImageDraw.Draw(img)
            _ellipse_f(d, px + 2, py + 4, rx, ry, pal["d"])
            _ellipse_f(d, px, py, rx * 0.92, ry * 0.86, pal["b"])
            _ellipse_f(d, px - rx * 0.16, py - ry * 0.26, rx * 0.68, ry * 0.56, pal["m"])
            _ellipse_f(d, px - rx * 0.3, py - ry * 0.42, rx * 0.4, ry * 0.3, pal["l"])
            if k < 5:
                _ellipse_f(d, px - rx * 0.34, py - ry * 0.5, rx * 0.18, ry * 0.14, pal["h"])
        # 下垂针叶
        dd = ImageDraw.Draw(img)
        for _ in range(int(w * 0.55)):
            px = cx + rng.uniform(-w, w)
            py = cy + rng.uniform(0.2, 1.0) * th * 0.9
            col = rng.choice([pal["b"], pal["m"], pal["d"]])
            dd.line([(px, py), (px + rng.uniform(-2, 2), py + rng.uniform(4, 9))], fill=rgba255(col))
    # 顶部亮层
    top = _l(W, H)
    dtop = ImageDraw.Draw(top)
    for k in range(5):
        px = base_x + rng.uniform(-W * 0.25, W * 0.3)
        py = H * rng.uniform(0.08, 0.24)
        rx, ry = W * rng.uniform(0.09, 0.16), H * rng.uniform(0.035, 0.055)
        _ellipse_f(dtop, px, py, rx, ry, pal["l"])
        _ellipse_f(dtop, px - rx * 0.2, py - ry * 0.2, rx * 0.6, ry * 0.6, pal["h"])
    img = composite(img, top)
    img = speckle(img, rng, W, H, pal, density=0.0015, alpha=130)
    out = outline_n(img, OUTLINE, 1)
    return out


def draw_bamboo(seed, W=104, H=148):
    rng = np.random.default_rng(seed)
    img = _l(W, H)
    stalks = [(0.28, 0.95, 0.02), (0.42, 1.0, -0.015), (0.55, 0.9, 0.02), (0.68, 1.0, -0.02), (0.78, 0.82, 0.025)]
    shades = [("#3f5a35", "#587a43", "#7ea355", "#a3c26e"), ("#344d2e", "#4c6c3c", "#6d924d", "#93b465"),
              ("#456338", "#618647", "#88ad5b", "#b0cd78")]
    leaf_cols = ["#2e4c2d", "#3f6537", "#558042", "#70a04f", "#96bd61", "#b9d77c"]
    top_y = {}
    for si, (fx, topf, lean) in enumerate(stalks):
        x0 = W * fx
        y0 = H - 4
        y1 = H * (1 - topf) + 6
        top_y[si] = (x0, y1)
        pts = [(x0, y0), (x0 + lean * W * 0.4, (y0 + y1) / 2), (x0 + lean * W, y1)]
        w = rng.uniform(4.5, 6.5)
        # 竹竿：深色边 + 主色 + 左侧高光
        tapered(img, [(p[0] + 1.4, p[1]) for p in pts], [w + 2, w + 1.5, w + 1], "#2c4229")
        tapered(img, [(p[0] - 0.8, p[1]) for p in pts], [w, w - 0.6, w - 1], shades[si % 3][1])
        tapered(img, [(p[0] - w * 0.25, p[1]) for p in pts], [1.6, 1.4, 1.2], shades[si % 3][3])
        # 竹节
        segs = 7
        for k in range(1, segs):
            t = k / segs
            px = x0 + (pts[2][0] - x0) * t + lean * W * 0.2 * math.sin(t * math.pi)
            py = y0 + (y1 - y0) * t
            draw_line(img, [(px - w * 0.7, py), (px + w * 0.7, py)], "#2c4229", width=2)
            draw_line(img, [(px - w * 0.6, py - 2), (px + w * 0.6, py - 2)], shades[si % 3][2], width=1)
        # 枝叶簇（中上部）
        for k in range(rng.integers(3, 6)):
            ty = rng.uniform(y1 + 4, y1 + (y0 - y1) * 0.55)
            tx = pts[1][0] + (pts[2][0] - pts[1][0]) * ((ty - pts[1][1]) / max(1, (y1 - pts[1][1]))) if False else x0 + (pts[2][0] - x0) * (1 - (ty - y1) / (y0 - y1))
            side = rng.choice([-1, 1])
            # 细枝
            bx = tx + side * rng.uniform(10, 26)
            by = ty - rng.uniform(2, 10)
            draw_line(img, [(tx, ty), ((tx + bx) / 2, ty - 2), (bx, by)], "#3c5a34", width=2)
            # 竹叶（披针形）
            for _ in range(rng.integers(4, 7)):
                lx = bx + rng.uniform(-12, 12)
                ly = by + rng.uniform(-8, 8)
                ang = rng.uniform(0.2, 1.2) * rng.choice([-1, 1]) + 0.5
                L = rng.uniform(10, 18)
                ex = lx + math.cos(ang) * L
                ey = ly + math.sin(ang) * L * 0.8 + 3
                mx = (lx + ex) / 2 + rng.uniform(-2, 2)
                my = (ly + ey) / 2 - abs(ey - ly) * 0.12
                col = rng.choice(leaf_cols)
                draw_line(img, [(lx, ly), (mx, my), (ex, ey)], "#22381f", width=4)
                draw_line(img, [(lx, ly), (mx, my), (ex, ey)], col, width=2)
                if rng.random() < 0.5:
                    draw_px(img, mx, my - 1, leaf_cols[-1])
    # 底部几片落叶
    for _ in range(6):
        px, py = rng.uniform(W * 0.15, W * 0.85), rng.uniform(H * 0.88, H * 0.98)
        draw_line(img, [(px - 3, py), (px + 3, py - 2)], "#22381f", width=3)
        draw_line(img, [(px - 2, py), (px + 2, py - 1)], rng.choice(["#96bd61", "#d9c66a", "#b9d77c"]), width=1)
    return outline_n(img, OUTLINE, 1)


def draw_willow(seed, W=116, H=140):
    rng = np.random.default_rng(seed)
    pal = WILLOW
    # 先画底盘叶团（少量）
    base = leaf_cloud_tree(W, H, pal, rng, clump_count=11, canopy_box=(0.12, 0.06, 0.88, 0.5),
                           trunk_h=0.5, detail=1, extra_leaves=False)
    img = _l(W, H)
    img = composite(img, base)
    # 垂柳枝条
    d = ImageDraw.Draw(img)
    strands = _l(W, H)
    ds = ImageDraw.Draw(strands)
    for _ in range(52):
        sx = rng.uniform(W * 0.1, W * 0.9)
        sy = rng.uniform(H * 0.16, H * 0.42)
        L = rng.uniform(H * 0.22, H * 0.48)
        sway = rng.uniform(-10, 10)
        pts = []
        n = 8
        for k in range(n + 1):
            t = k / n
            x = sx + sway * math.sin(t * math.pi * 0.9) + (3 if sx > W * 0.5 else -2) * t
            y = sy + L * t
            pts.append((x, y))
        col_dark = rng.choice([pal["d"], pal["b"]])
        col_mid = rng.choice([pal["b"], pal["m"], pal["m"], pal["l"]])
        ds.line([(round(x), round(y)) for x, y in pts], fill=rgba255(col_dark), width=3, joint="curve")
        ds.line([(round(x), round(y)) for x, y in pts[:-1]], fill=rgba255(col_mid), width=2, joint="curve")
        # 叶点
        for k in range(2, n + 1, 1):
            if rng.random() < 0.8:
                px, py = pts[k]
                c = rng.choice([pal["l"], pal["h"], pal["m"], "#d8c96a"])
                ds.rectangle([px - 2, py - 1, px + 1, py + 2], fill=rgba255(c))
    # 只保留在树冠外/上方或可见的垂条，垂条叠在叶团上
    img = composite(img, outline_n(strands, color="#253527", n=1))
    img = speckle(img, rng, W, H, pal, density=0.0016, alpha=120)
    return outline_n(img, OUTLINE, 1)


def draw_peach(seed, W=100, H=120):
    rng = np.random.default_rng(seed)
    pal = PEACH
    img = leaf_cloud_tree(W, H, pal, rng, clump_count=15, canopy_box=(0.06, 0.05, 0.94, 0.58),
                          trunk_h=0.52, detail=2, trunk_cols=("#3a2826", "#5f4034", "#8a644c"))
    # 点缀深色小枝与白花
    for _ in range(16):
        x, y = rng.uniform(W * 0.15, W * 0.85), rng.uniform(H * 0.1, H * 0.52)
        if img.getpixel((int(x), int(y)))[3] > 200:
            draw_line(img, [(x, y), (x + rng.uniform(-8, 8), y + rng.uniform(4, 10))], "#5a3a38", width=1)
            draw_px(img, x + 3, y + 2, "#fff8fa")
    return img


def draw_bush(pal, seed, W=56, H=44, flower=None):
    rng = np.random.default_rng(seed)
    img = _l(W, H)
    for i, (cx, rad) in enumerate(((W * 0.3, W * 0.24), (W * 0.55, W * 0.27), (W * 0.78, W * 0.22),
                                   (W * 0.42, W * 0.18))):
        clump(img, cx, H * 0.58, rad, rad * 0.68, pal, rng, detail=1)
    # 底部压暗
    d = ImageDraw.Draw(img)
    _ellipse_f(d, W * 0.5, H * 0.78, W * 0.38, H * 0.14, pal["d"])
    if flower:
        for _ in range(12):
            x, y = rng.uniform(W * 0.15, W * 0.85), rng.uniform(H * 0.25, H * 0.62)
            if img.getpixel((int(x), int(y)))[3] > 200:
                draw_rect(img, (x - 1, y - 1, x + 1, y + 1), flower)
                draw_px(img, x, y, "#fff3c4")
    return outline_n(img, OUTLINE, 1)


def draw_reeds(seed, W=40, H=58):
    rng = np.random.default_rng(seed)
    img = _l(W, H)
    for _ in range(9):
        x0 = rng.uniform(W * 0.25, W * 0.75)
        x1 = x0 + rng.uniform(-12, 12)
        y1 = rng.uniform(H * 0.12, H * 0.38)
        col = rng.choice(["#5e7a45", "#7d9552", "#9ea85c", "#b8a55f", "#4a663b"])
        pts = [(x0, H - 2), ((x0 + x1) / 2 + rng.uniform(-3, 3), (H + y1) / 2), (x1, y1)]
        draw_line(img, [(p[0], p[1]) for p in pts], "#263522", width=3)
        draw_line(img, [(p[0], p[1]) for p in pts], col, width=1)
        if rng.random() < 0.55:
            draw_ellipse(img, (x1 - 2, y1 - 5, x1 + 2, y1 + 4), "#7a5a3a")
            draw_px(img, x1 - 1, y1 - 4, "#b08a5a")
    return outline_n(img, OUTLINE, 1)


def draw_lotus(seed, W=36, H=24, flower=False):
    rng = np.random.default_rng(seed)
    img = _l(W, H)
    # 浮叶（椭圆带缺口）
    d = ImageDraw.Draw(img)
    _ellipse_f(d, W * 0.5, H * 0.58, W * 0.44, H * 0.36, "#2f5a3e")
    _ellipse_f(d, W * 0.5, H * 0.55, W * 0.4, H * 0.3, "#4d8050")
    _ellipse_f(d, W * 0.43, H * 0.5, W * 0.24, H * 0.18, "#78a85e")
    draw_poly(img, [(W * 0.5, H * 0.58), (W * 0.82, H * 0.42), (W * 0.65, H * 0.6)], "#2f5a3e")
    draw_line(img, [(W * 0.5, H * 0.6), (W * 0.25, H * 0.5)], "#356544", width=1)
    draw_line(img, [(W * 0.5, H * 0.6), (W * 0.42, H * 0.8)], "#356544", width=1)
    if flower:
        fx, fy = W * 0.6, H * 0.34
        for ang in (-1.2, -0.6, 0, 0.6, 1.2):
            ex = fx + math.sin(ang) * 8
            ey = fy - 8 + abs(ang) * 2
            draw_poly(img, [(fx, fy + 2), (ex, ey), (fx + math.sin(ang) * 3, fy + 1)], "#f4b6c8")
            draw_line(img, [(fx, fy + 1), (ex, ey)], "#fff0f4", width=1)
        draw_ellipse(img, (fx - 2, fy - 2, fx + 2, fy + 2), "#f7d76a")
    return outline_n(img, "#1d2a22", 1)


def draw_tuft(seed, W=20, H=20, pal=None):
    rng = np.random.default_rng(seed)
    pal = pal or ["#4d7d50", "#6f9c5a", "#94ba66", "#b9d47c"]
    img = _l(W, H)
    for _ in range(rng.integers(5, 8)):
        x0 = rng.uniform(W * 0.25, W * 0.75)
        x1 = x0 + rng.uniform(-6, 6)
        y1 = rng.uniform(2, H * 0.45)
        col = rng.choice(pal)
        draw_line(img, [(x0, H - 2), ((x0 + x1) / 2 + rng.uniform(-2, 2), (H + y1) / 2), (x1, y1)], "#263a26", width=3)
        draw_line(img, [(x0, H - 2), ((x0 + x1) / 2, (H + y1) / 2), (x1, y1)], col, width=1)
    return outline_n(img, "#22301f", 1)


def draw_flowers(seed, W=22, H=22, col="#f2a0b0"):
    rng = np.random.default_rng(seed)
    img = _l(W, H)
    for _ in range(5):
        x0 = rng.uniform(W * 0.3, W * 0.7)
        x1 = x0 + rng.uniform(-5, 5)
        y1 = rng.uniform(5, H * 0.55)
        draw_line(img, [(x0, H - 2), (x1, y1)], "#3d6a40", width=2)
        draw_ellipse(img, (x1 - 3, y1 - 3, x1 + 3, y1 + 3), col)
        draw_px(img, x1 - 1, y1 - 2, "#fff2c4")
        draw_px(img, x1, y1, "#f7d24a")
        draw_px(img, x1 + 1, y1 + 1, "#c96a80")
    return outline_n(img, "#2a2620", 1)


def draw_rock(seed, W=36, H=30, moss=False):
    rng = np.random.default_rng(seed)
    img = _l(W, H)
    pts = [(W * 0.1, H * 0.92), (W * 0.04, H * 0.55), (W * 0.2, H * 0.24), (W * 0.46, H * 0.1),
           (W * 0.74, H * 0.18), (W * 0.93, H * 0.46), (W * 0.9, H * 0.86), (W * 0.62, H * 0.95), (W * 0.3, H * 0.96)]
    draw_poly(img, pts, "#5f6468")
    draw_poly(img, [(W * 0.1, H * 0.92), (W * 0.04, H * 0.55), (W * 0.2, H * 0.24), (W * 0.44, H * 0.12),
                    (W * 0.52, H * 0.42), (W * 0.36, H * 0.6), (W * 0.34, H * 0.92)], "#868b8d")
    draw_poly(img, [(W * 0.2, H * 0.3), (W * 0.44, H * 0.14), (W * 0.6, H * 0.2), (W * 0.46, H * 0.36),
                    (W * 0.28, H * 0.44)], "#a9aeab")
    draw_poly(img, [(W * 0.62, H * 0.95), (W * 0.72, H * 0.5), (W * 0.93, H * 0.46), (W * 0.9, H * 0.86)], "#43494f")
    draw_poly(img, [(W * 0.34, H * 0.62), (W * 0.52, H * 0.44), (W * 0.66, H * 0.56), (W * 0.46, H * 0.94),
                    (W * 0.3, H * 0.94)], "#6c7174")
    draw_line(img, [(W * 0.46, H * 0.4), (W * 0.52, H * 0.58), (W * 0.44, H * 0.78)], "#4d5358", width=1)
    if moss:
        draw_poly(img, [(W * 0.16, H * 0.3), (W * 0.44, H * 0.12), (W * 0.6, H * 0.2), (W * 0.52, H * 0.34),
                        (W * 0.3, H * 0.42), (W * 0.12, H * 0.52)], "#5f854c")
        draw_ellipse(img, (W * 0.2, H * 0.24, W * 0.42, H * 0.38), "#82a45c")
        draw_px(img, W * 0.32, H * 0.22, "#b1c77a")
    return outline_n(img, OUTLINE, 1)


def draw_mushrooms(seed, W=24, H=20):
    img = _l(W, H)
    for cx, cy, s, col in ((8, 12, 1.0, "#c9583e"), (16, 15, 0.8, "#d98a3c"), (11, 17, 0.6, "#b84a38")):
        draw_rect(img, (cx - 1, cy, cx + 1, cy + int(5 * s)), "#e8dcc2")
        draw_ellipse(img, (cx - int(5 * s), cy - int(4 * s), cx + int(5 * s), cy + int(1 * s)), col)
        draw_px(img, cx - 2, cy - 2, "#ffe8cc")
        draw_px(img, cx + 1, cy - 1, "#ffe8cc")
    return outline_n(img, "#3a2420", 1)


def register_tree(manifest, key, img, path, world_width, anchor="bottom", category="nature"):
    img.save(path)
    register_tex(manifest, key, path, worldWidth=world_width, anchor=anchor, category=category,
                 pixelWidth=img.width, pixelHeight=img.height)


def generate():
    manifest = load_manifest()
    prev_dir = Path(__file__).resolve().parent / "_preview"
    prev_dir.mkdir(exist_ok=True)
    trees = {}

    trees["tree_maple_red"] = (draw_maple(MAPLE_RED, 11), 6.4)
    trees["tree_maple_red_b"] = (draw_maple(MAPLE_RED, 29), 5.6)
    trees["tree_maple_orange"] = (draw_maple(MAPLE_ORANGE, 17), 6.0)
    trees["tree_maple_orange_b"] = (draw_maple(MAPLE_ORANGE, 41), 5.2)
    trees["tree_maple_gold"] = (draw_maple(MAPLE_GOLD, 23), 5.8)
    trees["tree_maple_gold_b"] = (draw_maple(MAPLE_GOLD, 53), 5.0)
    trees["tree_ginkgo"] = (draw_ginkgo(31, 112, 140), 6.8)
    trees["tree_ginkgo_b"] = (draw_ginkgo(47, 104, 128), 5.6)
    trees["tree_pine"] = (draw_pine(13), 6.6)
    trees["tree_pine_b"] = (draw_pine(37, 96, 124), 5.6)
    trees["tree_bamboo"] = (draw_bamboo(19), 6.6)
    trees["tree_bamboo_b"] = (draw_bamboo(43, 96, 140), 6.0)
    trees["tree_willow"] = (draw_willow(27), 6.8)
    trees["tree_willow_b"] = (draw_willow(59, 108, 132), 6.0)
    trees["tree_peach"] = (draw_peach(33), 5.4)
    trees["tree_peach_b"] = (draw_peach(61, 92, 112), 4.8)

    for key, (img, ww) in trees.items():
        register_tree(manifest, key, img, TEX_DIR / f"{key}.png", ww)

    bushes = {
        "bush_maple": (draw_bush(MAPLE_RED, 3, 56, 44), 2.4),
        "bush_orange": (draw_bush(MAPLE_ORANGE, 5, 52, 40), 2.2),
        "bush_green": (draw_bush(BUSH_GREEN, 7, 56, 42), 2.3),
        "bush_flower": (draw_bush(BUSH_GREEN, 9, 56, 42, flower="#f2a0b0"), 2.3),
        "bush_flower_gold": (draw_bush(BUSH_GREEN, 12, 52, 40, flower="#f2cf6a"), 2.1),
        "bush_peach": (draw_bush(PEACH, 15, 52, 42), 2.2),
    }
    for key, (img, ww) in bushes.items():
        register_tree(manifest, key, img, TEX_DIR / f"{key}.png", ww, category="bush")
    smalls = {
        "reeds": (draw_reeds(5), 1.25),
        "reeds_b": (draw_reeds(11), 1.05),
        "lotus_pad": (draw_lotus(3, 36, 24, False), 1.1),
        "lotus_flower": (draw_lotus(8, 36, 24, True), 1.1),
        "grass_tuft": (draw_tuft(4), 0.62),
        "grass_tuft_b": (draw_tuft(9, 22, 18, ["#6b8a45", "#8fa454", "#b3b866", "#cfc47a"]), 0.6),
        "flower_red": (draw_flowers(2, 22, 22, "#e8726a"), 0.65),
        "flower_white": (draw_flowers(6, 22, 22, "#f2ead8"), 0.65),
        "flower_gold": (draw_flowers(10, 22, 22, "#f2cf6a"), 0.65),
        "rock_small": (draw_rock(4, 34, 28), 1.1),
        "rock_small_b": (draw_rock(8, 30, 24), 0.95),
        "rock_moss": (draw_rock(14, 42, 34, moss=True), 1.4),
        "mushrooms": (draw_mushrooms(4), 0.6),
    }
    for key, (img, ww) in smalls.items():
        register_tree(manifest, key, img, TEX_DIR / f"{key}.png", ww, category="small")

    # 预览：前 8 棵大树排列在深色底上
    names = ["tree_maple_red", "tree_maple_orange", "tree_maple_gold", "tree_ginkgo", "tree_pine",
             "tree_bamboo", "tree_willow", "tree_peach"]
    prev = Image.new("RGBA", (8 * 120, 150), (52, 66, 64, 255))
    for i, n in enumerate(names):
        im = Image.open(TEX_DIR / f"{n}.png").convert("RGBA")
        prev.alpha_composite(im, (i * 120 + (120 - im.width) // 2, 150 - im.height - 2))
    prev = prev.resize((prev.width * 2, prev.height * 2), Image.NEAREST)
    prev.convert("RGB").save(prev_dir / "trees_overview.png")

    save_manifest(manifest)
    print(f"[nature] generated {len(trees)} trees, {len(bushes)} bushes, {len(smalls)} small props")


if __name__ == "__main__":
    generate()
