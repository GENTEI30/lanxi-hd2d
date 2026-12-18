"""场景贴图 / 特效贴图 / 牌匾旗帜生成器。

输出到 public/assets/tex/，并登记进 manifest：
  - 地表 32×32 像素块（草地、土路、石板、田垄、沙岸、高草…）
  - 崖壁、石墙、灰泥、木板、瓦片、窗棂、门扇
  - 发光/阴影/火焰/烟尘/粒子/水波噪声/泡沫等特效贴图
  - 中式牌匾与布幌（实时渲染书法文字）
"""
from __future__ import annotations

import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from pixlib import (TEX_DIR, GEN_DIR, load_manifest, save_manifest, register_tex, register_sign,
                    FONT_KAI, FONT_XING, text_image, rgba255, hex_rgba, new_layer, smoothstep)

rng_global = np.random.default_rng(20261218)


def save_tex(manifest, key, img, category="texture", **meta):
    path = TEX_DIR / f"{key}.png"
    img.save(path)
    register_tex(manifest, key, path, category=category, pixelWidth=img.width, pixelHeight=img.height, **meta)
    return path


def _rgba_arr(w, h, col):
    a = np.zeros((h, w, 4), dtype=np.uint8)
    a[:, :, :] = rgba255(col)
    return a


def _noise2d(w, h, rng, smooth=True, octaves=3):
    """可平铺的平滑值噪声，返回 0..1。"""
    total = np.zeros((h, w), dtype=np.float32)
    amp = 1.0
    norm = 0.0
    for o in range(octaves):
        gw = max(2, 4 << o)
        gh = max(2, 4 << o)
        grid = rng.random((gh, gw)).astype(np.float32)
        # 周期双线性/双三次插值
        ys = np.linspace(0, gh, h, endpoint=False)
        xs = np.linspace(0, gw, w, endpoint=False)
        y0 = np.floor(ys).astype(int) % gh
        y1 = (y0 + 1) % gh
        x0 = np.floor(xs).astype(int) % gw
        x1 = (x0 + 1) % gw
        fy = (ys - np.floor(ys))[:, None]
        fx = (xs - np.floor(xs))[None, :]
        if smooth:
            fy = fy * fy * (3 - 2 * fy)
            fx = fx * fx * (3 - 2 * fx)
        v = (grid[np.ix_(y0, x0)] * (1 - fx) * (1 - fy) + grid[np.ix_(y0, x1)] * fx * (1 - fy) +
             grid[np.ix_(y1, x0)] * (1 - fx) * fy + grid[np.ix_(y1, x1)] * fx * fy)
        total += v * amp
        norm += amp
        amp *= 0.5
    return total / norm


def _quantize(arr, levels=6):
    return np.floor(arr * levels) / max(1, levels - 1)


def _paint_pixels(arr, coords, col, alpha=255):
    h, w = arr.shape[:2]
    c = rgba255(col)
    for x, y in coords:
        if 0 <= x < w and 0 <= y < h:
            arr[int(y), int(x)] = (c[0], c[1], c[2], alpha)


# ============================================================================
# 地表 32×32
# ============================================================================

def tex_grass(seed, base=("#688653", "#5c7a4c", "#74915a", "#829c61"), accent=("#a9a765", "#c2b46e"),
              tufts=True, flowers=None, gold=False, size=32):
    rng = np.random.default_rng(seed)
    n = _noise2d(size, size, rng, octaves=2)
    arr = np.zeros((size, size, 4), dtype=np.uint8)
    cols = [rgba255(c) for c in base]
    for y in range(size):
        for x in range(size):
            v = n[y, x] + (rng.random() - 0.5) * 0.28
            idx = int(min(len(cols) - 1, max(0, v * len(cols))))
            arr[y, x] = cols[idx]
    img = Image.fromarray(arr, "RGBA")
    d = ImageDraw.Draw(img)
    # 像素噪点
    for _ in range(46):
        x, y = rng.integers(1, size - 1), rng.integers(1, size - 1)
        c = rng.choice(list(base) + list(accent))
        img.putpixel((int(x), int(y)), rgba255(c))
    # 草簇
    if tufts:
        for _ in range(9):
            x = int(rng.integers(3, size - 4))
            y = int(rng.integers(5, size - 3))
            col = rng.choice([base[2], base[3], accent[0]])
            dk = base[1]
            for dx, dy in ((0, 0), (-1, -1), (1, -2), (0, -2), (-2, -1)):
                img.putpixel((x + dx, y + dy), rgba255(dk if dx == 0 else col))
            img.putpixel((x, y - 3), rgba255(accent[0]))
    if gold:
        for _ in range(10):
            x, y = rng.integers(2, size - 2), rng.integers(2, size - 2)
            img.putpixel((int(x), int(y)), rgba255(accent[1]))
    if flowers:
        for _ in range(4):
            x, y = int(rng.integers(4, size - 4)), int(rng.integers(4, size - 4))
            img.putpixel((x, y), rgba255(flowers))
            img.putpixel((x + 1, y), rgba255("#fff3d0"))
    return img


def tex_path(seed, pal=("#b28b5f", "#c39a6c", "#9a764f", "#8a6a48"), stone=("#b7b0a0", "#8d8779"), size=32):
    rng = np.random.default_rng(seed)
    n = _noise2d(size, size, rng, octaves=2)
    arr = np.zeros((size, size, 4), dtype=np.uint8)
    cols = [rgba255(c) for c in pal]
    for y in range(size):
        for x in range(size):
            idx = int(min(len(cols) - 1, max(0, (n[y, x] + (rng.random() - 0.5) * 0.35) * len(cols))))
            arr[y, x] = cols[idx]
    img = Image.fromarray(arr, "RGBA")
    d = ImageDraw.Draw(img)
    # 碎石与土块
    for _ in range(7):
        cx, cy = rng.integers(4, size - 4), rng.integers(4, size - 4)
        rx, ry = rng.integers(2, 4), rng.integers(1, 3)
        d.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=rgba255(rng.choice(stone)))
        d.ellipse([cx - rx + 1, cy - ry, cx + rx - 1, cy - ry + 1], fill=rgba255("#d9d2c0"))
        d.point((cx + rx, cy + ry), fill=rgba255("#6f6354"))
    for _ in range(18):
        x, y = rng.integers(0, size), rng.integers(0, size)
        img.putpixel((int(x), int(y)), rgba255(rng.choice([pal[2], pal[3], pal[1]])))
    return img


def tex_flagstone(seed, pal=("#8d9094", "#7c8086", "#9fa2a4", "#6b7078"), joint="#4e535c", moss="#657d58", size=32):
    rng = np.random.default_rng(seed)
    img = Image.new("RGBA", (size, size), rgba255(joint))
    d = ImageDraw.Draw(img)
    # 不规则石板：2 行错缝
    slabs = [(0, 0, 13, 9), (14, 0, 21, 10), (22, 0, 31, 9), (0, 11, 9, 20), (11, 12, 20, 20),
             (22, 11, 31, 15), (0, 22, 14, 31), (16, 22, 23, 31), (25, 17, 31, 31)]
    for (x0, y0, x1, y1) in slabs:
        c = rng.choice(pal)
        d.rectangle([x0, y0, x1, y1], fill=rgba255(c))
        # 高光与阴影
        d.line([(x0 + 1, y0 + 1), (x1 - 1, y0 + 1)], fill=rgba255(pal[2]))
        d.line([(x0 + 1, y0 + 1), (x0 + 1, y1 - 1)], fill=rgba255(pal[1]))
        d.line([(x0 + 1, y1), (x1, y1)], fill=rgba255(pal[3]))
        d.line([(x1, y0 + 1), (x1, y1)], fill=rgba255(pal[3]))
        if rng.random() < 0.35:
            img.putpixel((int(rng.integers(x0 + 2, x1 - 1)), int(rng.integers(y0 + 2, y1 - 1))), rgba255("#5a5f66"))
    # 缝隙青苔
    for _ in range(8):
        x, y = rng.integers(0, size), rng.integers(0, size)
        if img.getpixel((int(x), int(y))) == rgba255(joint):
            img.putpixel((int(x), int(y)), rgba255(moss))
    return img


def tex_plaza(seed, pal=("#bca784", "#cbb691", "#a89574", "#d8c6a2"), joint="#84735c", size=32):
    rng = np.random.default_rng(seed)
    img = Image.new("RGBA", (size, size), rgba255(joint))
    d = ImageDraw.Draw(img)
    # 方形石板错缝
    for row, y0 in enumerate((0, 8, 16, 24)):
        off = 0 if row % 2 == 0 else 8
        for x0 in range(-8, size, 16):
            xa, xb = x0 + off, x0 + off + 15
            c = rng.choice(pal[:3])
            d.rectangle([xa, y0, xb, y0 + 7], fill=rgba255(c))
            d.line([(xa, y0), (xb, y0)], fill=rgba255(pal[3]))
            d.line([(xa, y0 + 7), (xb, y0 + 7)], fill=rgba255(pal[2]))
            if rng.random() < 0.5:
                img.putpixel((int(min(size - 1, max(0, rng.integers(xa + 2, max(xa + 3, xb - 1))))), y0 + int(rng.integers(2, 6))),
                             rgba255(rng.choice(pal)))
    # 让石板缝在边界连续：直接保留 joint 行/列
    return img


def tex_field(seed, size=32):
    rng = np.random.default_rng(seed)
    img = Image.new("RGBA", (size, size), rgba255("#6f5138"))
    d = ImageDraw.Draw(img)
    for y in range(0, size, 8):
        d.rectangle([0, y, size - 1, y + 3], fill=rgba255("#8a6848"))
        d.line([(0, y), (size - 1, y)], fill=rgba255("#a17d58"))
        d.line([(0, y + 4), (size - 1, y + 4)], fill=rgba255("#523a28"))
        d.line([(0, y + 7), (size - 1, y + 7)], fill=rgba255("#5e442e"))
        for _ in range(5):
            x = int(rng.integers(0, size))
            img.putpixel((x, y + int(rng.integers(1, 3))), rgba255(rng.choice(["#6f8a4c", "#7f9a55", "#b39a5a"])))
    # 小苗
    for _ in range(11):
        x, y = int(rng.integers(1, size - 1)), int(rng.choice([2, 10, 18, 26]))
        d.line([(x, y), (x, y - 3)], fill=rgba255("#4f7a43"))
        d.point((x - 1, y - 2), fill=rgba255("#8fb05a"))
        d.point((x + 1, y - 3), fill=rgba255("#a9c66b"))
    return img


def tex_tallgrass(seed, size=32):
    rng = np.random.default_rng(seed)
    n = _noise2d(size, size, rng, octaves=2)
    arr = np.zeros((size, size, 4), dtype=np.uint8)
    cols = [rgba255(c) for c in ("#3f6640", "#4a7547", "#365a3a")]
    for y in range(size):
        for x in range(size):
            arr[y, x] = cols[int(min(2, n[y, x] * 3 + rng.random() * 0.4))]
    img = Image.fromarray(arr, "RGBA")
    d = ImageDraw.Draw(img)
    for _ in range(34):
        x = int(rng.integers(1, size - 1))
        y0 = int(rng.integers(14, size))
        L = int(rng.integers(6, 12))
        col = rng.choice(["#5c8a4f", "#75a15c", "#8db56a", "#a9c475", "#4c7747"])
        d.line([(x, y0), (x + int(rng.choice([-1, 0, 1])), y0 - L)], fill=rgba255("#2c4a30"), width=1)
        img.putpixel((x, y0 - 1), rgba255(col))
        d.line([(x, y0 - 2), (x + int(rng.choice([-1, 0, 1])), y0 - L)], fill=rgba255(col))
    return img


def tex_sand(seed, size=32):
    rng = np.random.default_rng(seed)
    n = _noise2d(size, size, rng, octaves=2)
    arr = np.zeros((size, size, 4), dtype=np.uint8)
    cols = [rgba255(c) for c in ("#b6a682", "#a89876", "#c2b28d", "#998a6d")]
    for y in range(size):
        for x in range(size):
            arr[y, x] = cols[int(min(3, (n[y, x] + rng.random() * 0.35) * 4))]
    img = Image.fromarray(arr, "RGBA")
    d = ImageDraw.Draw(img)
    for _ in range(10):
        x, y = int(rng.integers(2, size - 3)), int(rng.integers(2, size - 3))
        rx, ry = int(rng.integers(1, 3)), int(rng.integers(1, 2))
        col = rng.choice(["#8e9296", "#a7aaab", "#77797c"])
        d.ellipse([x - rx, y - ry, x + rx, y + ry], fill=rgba255(col))
        img.putpixel((x - 1, y - ry), rgba255("#d3d0c4"))
    return img


# ============================================================================
# 岩石 / 崖壁 / 墙 / 木 / 瓦 / 门窗
# ============================================================================

def tex_cliff(seed=1, size=64, pal=("#6f6a63", "#5b5752", "#827b70", "#938a7c", "#45423f", "#4f6448")):
    rng = np.random.default_rng(seed)
    # 使用绝对坐标以生成可平铺的层状岩壁：横向层理 + 竖向裂隙
    xx, yy = np.meshgrid(np.arange(size), np.arange(size))
    u = xx / size
    v = yy / size
    strata = (np.sin((v + 0.08 * np.sin(u * math.tau * 2)) * math.tau * 4) * 0.5 + 0.5)
    n1 = _noise2d(size, size, rng, octaves=3)
    arr = np.zeros((size, size, 4), dtype=np.uint8)
    dark = np.array(rgba255(pal[1])); mid = np.array(rgba255(pal[0])); light = np.array(rgba255(pal[2]))
    hi = np.array(rgba255(pal[3])); crack = np.array(rgba255(pal[4]))
    val = 0.45 * strata + 0.4 * n1 + 0.15 * rng.random((size, size))
    for y in range(size):
        for x in range(size):
            t = val[y, x]
            if t < 0.35:
                c = dark + (mid - dark) * (t / 0.35)
            elif t < 0.65:
                c = mid + (light - mid) * ((t - 0.35) / 0.3)
            else:
                c = light + (hi - light) * ((t - 0.65) / 0.35)
            arr[y, x, :3] = c[:3].astype(np.uint8)
            arr[y, x, 3] = 255
    img = Image.fromarray(arr, "RGBA")
    d = ImageDraw.Draw(img)
    # 竖向裂隙（保证在边界闭合）
    for _ in range(6):
        x0 = int(rng.integers(2, size - 2))
        y0 = int(rng.integers(0, size))
        L = int(rng.integers(10, 24))
        pts = []
        x = x0
        for k in range(L):
            y = (y0 + k) % size
            if k % 4 == 0:
                x += int(rng.choice([-1, 0, 1]))
            pts.append((x % size, y))
        for (px, py) in pts:
            img.putpixel((px, py), rgba255(pal[4]))
            if px + 1 < size:
                img.putpixel((px + 1, py), rgba255(pal[3]))
    # 苔藓斑块
    for _ in range(5):
        cx, cy = int(rng.integers(0, size)), int(rng.integers(0, size))
        rx, ry = int(rng.integers(3, 8)), int(rng.integers(2, 4))
        for dy in range(-ry, ry + 1):
            for dx in range(-rx, rx + 1):
                if (dx / rx) ** 2 + (dy / ry) ** 2 <= 1 and rng.random() < 0.55:
                    x, y = (cx + dx) % size, (cy + dy) % size
                    img.putpixel((x, y), rgba255(rng.choice([pal[5], "#5f7850", "#3f5942"])))
    return img


def tex_stone_wall(seed=3, size=48, pal=("#989386", "#858075", "#aba69a", "#6a665d", "#7b8b68"), joint="#4b4a46"):
    rng = np.random.default_rng(seed)
    img = Image.new("RGBA", (size, size), rgba255(joint))
    d = ImageDraw.Draw(img)
    rows = [(0, 11), (12, 22), (23, 35), (36, 47)]
    for ri, (y0, y1) in enumerate(rows):
        off = 0 if ri % 2 == 0 else 8
        x = -off
        while x < size:
            w = int(rng.integers(11, 19))
            xa, xb = max(0, x), min(size - 1, x + w - 2)
            if xb > xa:
                c = rng.choice(pal[:3])
                d.rectangle([xa, y0, xb, y1], fill=rgba255(c))
                d.line([(xa, y0), (xb, y0)], fill=rgba255(pal[2]))
                d.line([(xa, y0), (xa, y1)], fill=rgba255(pal[1]))
                d.line([(xa, y1), (xb, y1)], fill=rgba255(pal[3]))
                d.line([(xb, y0), (xb, y1)], fill=rgba255(pal[3]))
                # 石块内部噪点
                for _ in range(4):
                    img.putpixel((int(rng.integers(xa + 1, max(xa + 2, xb))), int(rng.integers(y0 + 1, y1))),
                                 rgba255(rng.choice(pal[:3])))
                if rng.random() < 0.3:
                    mx = int(rng.integers(xa + 1, max(xa + 2, xb)))
                    img.putpixel((mx, y1), rgba255(pal[4]))
                    img.putpixel((mx, min(size - 1, y1 + 1)), rgba255("#5f7850"))
            x += w
    return img


def tex_plaster(seed=5, size=32):
    rng = np.random.default_rng(seed)
    n = _noise2d(size, size, rng, octaves=2)
    arr = np.zeros((size, size, 4), dtype=np.uint8)
    cols = [rgba255(c) for c in ("#e7dbc0", "#dfd1b4", "#eee3ca", "#d4c4a6")]
    for y in range(size):
        for x in range(size):
            t = n[y, x] + (rng.random() - 0.5) * 0.25
            arr[y, x] = cols[int(min(3, max(0, t * 4)))]
    img = Image.fromarray(arr, "RGBA")
    d = ImageDraw.Draw(img)
    # 水渍与裂纹
    for _ in range(6):
        x, y = rng.integers(2, size - 4), rng.integers(2, size - 4)
        d.line([(int(x), int(y)), (int(x + rng.integers(-3, 4)), int(y + rng.integers(2, 5)))], fill=rgba255("#c4b394"))
    for _ in range(14):
        x, y = rng.integers(0, size), rng.integers(0, size)
        img.putpixel((int(x), int(y)), rgba255(rng.choice(["#f4ead4", "#cbb99a", "#d9c9ab"])))
    return img


def tex_wood(seed=7, size=32, pal=("#6b4833", "#5a3b29", "#7f5a3e", "#3f2a1f", "#966f4c"), plank_w=8, vertical=True):
    rng = np.random.default_rng(seed)
    img = Image.new("RGBA", (size, size), rgba255(pal[0]))
    d = ImageDraw.Draw(img)
    for k in range(0, size, plank_w):
        # 每块木板本色略有差异
        base = rng.choice(pal[:3])
        if vertical:
            d.rectangle([k, 0, k + plank_w - 1, size - 1], fill=rgba255(base))
            d.line([(k, 0), (k, size - 1)], fill=rgba255(pal[3]))
            d.line([(k + 1, 0), (k + 1, size - 1)], fill=rgba255(pal[4]))
            d.line([(k + plank_w - 1, 0), (k + plank_w - 1, size - 1)], fill=rgba255(pal[3]))
            # 木纹
            for _ in range(3):
                gx = k + int(rng.integers(2, plank_w - 1))
                y0 = int(rng.integers(0, size - 8))
                d.line([(gx, y0), (gx, y0 + int(rng.integers(4, 9)))], fill=rgba255(pal[1]))
            if rng.random() < 0.6:
                ny = int(rng.integers(3, size - 3))
                img.putpixel((k + 2, ny), rgba255(pal[3]))
                img.putpixel((k + 3, ny), rgba255(pal[3]))
        else:
            d.rectangle([0, k, size - 1, k + plank_w - 1], fill=rgba255(base))
            d.line([(0, k), (size - 1, k)], fill=rgba255(pal[3]))
            d.line([(0, k + 1), (size - 1, k + 1)], fill=rgba255(pal[4]))
            d.line([(0, k + plank_w - 1), (size - 1, k + plank_w - 1)], fill=rgba255(pal[3]))
            for _ in range(3):
                gy = k + int(rng.integers(2, plank_w - 1))
                x0 = int(rng.integers(0, size - 8))
                d.line([(x0, gy), (x0 + int(rng.integers(4, 9)), gy)], fill=rgba255(pal[1]))
    return img


def tex_roof(seed=9, size=32, pal=("#3f5560", "#2c3e48", "#54707c", "#7b95a0", "#26343d", "#5c7b62")):
    rng = np.random.default_rng(seed)
    img = Image.new("RGBA", (size, size), rgba255(pal[0]))
    px = img.load()
    for y in range(size):
        for x in range(size):
            # 筒瓦纵向：每 8px 一垄；行与行错位
            row = y // 8
            lx = (x + (row % 2) * 4) % 8
            ly = y % 8
            if lx == 0 or lx == 7:
                c = pal[1]
            elif lx == 1:
                c = pal[3]
            elif lx == 2:
                c = pal[2]
            elif lx in (3, 4, 5):
                c = pal[0]
            else:
                c = pal[1]
            # 上下搭接阴影
            if ly == 7:
                c = pal[4]
            elif ly == 0:
                c = pal[2] if lx not in (0, 7) else pal[1]
            px[x, y] = rgba255(c)
    d = ImageDraw.Draw(img)
    # 青苔与高光点
    for _ in range(18):
        x, y = int(rng.integers(1, size - 1)), int(rng.integers(1, size - 1))
        if rng.random() < 0.55:
            img.putpixel((x, y), rgba255(rng.choice([pal[5], "#6f8c6c", "#47604f"])))
        else:
            img.putpixel((x, y), rgba255(pal[3]))
    return img


def tex_window(seed=11, lit=True, size=32):
    pal = dict(frame="#3a2820", frame_hi="#6b4a32", pane_hi="#ffe19a", pane="#ffc45c", pane_lo="#e08f3e",
               pane_dk="#b96c30") if lit else dict(frame="#3a2820", frame_hi="#6b4a32", pane_hi="#a9bcc8",
                                                   pane="#7f95a3", pane_lo="#5f7685", pane_dk="#465a68")
    img = Image.new("RGBA", (size, size), rgba255(pal["frame"]))
    d = ImageDraw.Draw(img)
    # 窗纸渐变
    for y in range(4, size - 4):
        t = (y - 4) / (size - 8)
        if t < 0.35:
            c = pal["pane_hi"] if t < 0.18 else pal["pane"]
        elif t < 0.75:
            c = pal["pane"]
        else:
            c = pal["pane_lo"] if t < 0.9 else pal["pane_dk"]
        d.line([(4, y), (size - 5, y)], fill=rgba255(c))
    # 窗棂
    d.rectangle([2, 2, size - 3, size - 3], outline=rgba255(pal["frame"]), width=2)
    d.line([(3, 3), (size - 4, 3)], fill=rgba255(pal["frame_hi"]))
    for x in (10, 16, 22):
        d.line([(x, 3), (x, size - 4)], fill=rgba255(pal["frame"]), width=2)
        d.line([(x + 1, 4), (x + 1, size - 5)], fill=rgba255("#5a3c2a") if lit else rgba255("#4a5a68"))
    for y in (10, 16, 22):
        d.line([(3, y), (size - 4, y)], fill=rgba255(pal["frame"]), width=2)
    # 回纹角饰
    for cx, cy in ((6, 6), (size - 9, 6), (6, size - 9), (size - 9, size - 9)):
        d.rectangle([cx, cy, cx + 2, cy + 2], outline=rgba255(pal["frame_hi"]))
    return img


def tex_door(seed=13, size=32, pal=("#6b3a2a", "#552c20", "#8a5036", "#3a1f1a", "#d9a441")):
    img = Image.new("RGBA", (size, size), rgba255(pal[3]))
    d = ImageDraw.Draw(img)
    d.rectangle([1, 1, size - 2, size - 2], fill=rgba255(pal[0]))
    # 两扇门
    for x0, x1 in ((2, 15), (16, 29)):
        d.rectangle([x0, 2, x1, size - 2], fill=rgba255(pal[0]))
        d.line([(x0 + 1, 3), (x0 + 1, size - 3)], fill=rgba255(pal[2]))
        d.rectangle([x0 + 3, 5, x1 - 3, 14], outline=rgba255(pal[1]), width=1)
        d.rectangle([x0 + 3, 18, x1 - 3, size - 5], outline=rgba255(pal[1]), width=1)
        d.line([(x0 + 4, 6), (x1 - 4, 6)], fill=rgba255(pal[2]))
        # 门钉
        for yy in (8, 22, 26):
            for xx in (x0 + 5, x1 - 5):
                d.point((xx, yy), fill=rgba255(pal[4]))
    d.line([(15, 2), (15, size - 2)], fill=rgba255("#1f120f"), width=2)
    # 门环
    d.ellipse([11, 16, 14, 19], outline=rgba255(pal[4]))
    d.ellipse([17, 16, 20, 19], outline=rgba255(pal[4]))
    # 门槛
    d.rectangle([0, size - 3, size - 1, size - 1], fill=rgba255("#5c473a"))
    d.line([(0, size - 3), (size - 1, size - 3)], fill=rgba255("#8a6e58"))
    return img


def tex_lattice_rail(seed=15, size=32):
    """木格栅/栏杆贴图（用于阳台正面、窗下）——透明底木条。"""
    img = new_layer(size, size)
    d = ImageDraw.Draw(img)
    for x in range(1, size, 6):
        d.rectangle([x, 2, x + 1, size - 2], fill=rgba255("#4a3022"))
        d.line([(x, 3), (x, size - 3)], fill=rgba255("#7a5438"))
    d.rectangle([0, 2, size - 1, 5], fill=rgba255("#5a3a28"))
    d.line([(0, 2), (size - 1, 2)], fill=rgba255("#8a6144"))
    d.rectangle([0, 14, size - 1, 16], fill=rgba255("#4a3022"))
    d.rectangle([0, size - 5, size - 1, size - 2], fill=rgba255("#5a3a28"))
    d.line([(0, size - 5), (size - 1, size - 5)], fill=rgba255("#8a6144"))
    return img


def tex_rope(seed=17, size=32):
    img = new_layer(size, size)
    d = ImageDraw.Draw(img)
    for i in range(size):
        if (i % 6) < 4:
            d.point((i, 15), fill=rgba255("#c9b28a"))
            d.point((i, 16), fill=rgba255("#8a7658"))
    return img


def tex_plank_fence(seed=19, size=32):
    img = new_layer(size, size)
    d = ImageDraw.Draw(img)
    for x in (3, 12, 21, 29):
        d.rectangle([x, 3, x + 4, size - 2], fill=rgba255("#6b4a32"))
        d.line([(x, 3), (x, size - 2)], fill=rgba255("#96704b"))
        d.line([(x + 4, 3), (x + 4, size - 2)], fill=rgba255("#3f2a1f"))
        d.polygon([(x, 3), (x + 2, 0), (x + 4, 3)], fill=rgba255("#6b4a32"))
    d.rectangle([0, 9, size - 1, 12], fill=rgba255("#7a5638"))
    d.line([(0, 9), (size - 1, 9)], fill=rgba255("#a17c55"))
    d.rectangle([0, 21, size - 1, 24], fill=rgba255("#6b4a32"))
    d.line([(0, 21), (size - 1, 21)], fill=rgba255("#96704b"))
    return img


# ============================================================================
# 特效贴图
# ============================================================================

def tex_radial_glow(size=64, power=2.2):
    yy, xx = np.mgrid[0:size, 0:size]
    cx = cy = (size - 1) / 2
    r = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2) / (size / 2)
    a = np.clip(1 - r, 0, 1) ** power
    arr = np.zeros((size, size, 4), dtype=np.uint8)
    arr[:, :, :3] = 255
    arr[:, :, 3] = (a * 255).astype(np.uint8)
    return Image.fromarray(arr, "RGBA")


def tex_shadow_blob(w=96, h=48):
    yy, xx = np.mgrid[0:h, 0:w]
    cx, cy = (w - 1) / 2, (h - 1) / 2
    r = np.sqrt(((xx - cx) / (w / 2)) ** 2 + ((yy - cy) / (h / 2)) ** 2)
    a = np.clip(1 - r, 0, 1) ** 1.35 * 0.72
    arr = np.zeros((h, w, 4), dtype=np.uint8)
    arr[:, :, :3] = (14, 20, 24)
    arr[:, :, 3] = (a * 255).astype(np.uint8)
    return Image.fromarray(arr, "RGBA")


def tex_mist(w=160, h=80, seed=3):
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:h, 0:w]
    cx, cy = (w - 1) / 2, (h - 1) / 2
    rr = np.sqrt(((xx - cx) / (w / 2)) ** 2 + ((yy - cy) / (h / 2)) ** 2)
    n = _noise2d(w, h, rng, octaves=3)
    a = np.clip(1 - rr, 0, 1) ** 1.4 * (0.55 + 0.6 * n)
    # 量化成几阶，带像素感
    a = np.round(a * 5) / 5
    arr = np.zeros((h, w, 4), dtype=np.uint8)
    arr[:, :, :3] = (236, 238, 230)
    arr[:, :, 3] = np.clip(a * 255, 0, 255).astype(np.uint8)
    return Image.fromarray(arr, "RGBA")


def tex_water_noise(size=128):
    """R: 低频涌动, G: 中频细波, B: 焦散脊线, A: 255。可平铺（整数频率正弦叠加）。"""
    rng = np.random.default_rng(7)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    u = xx / size * math.tau
    v = yy / size * math.tau

    def wave(fx, fy, phase):
        return np.sin(u * fx + v * fy + phase)

    R = np.zeros((size, size), dtype=np.float32)
    G = np.zeros((size, size), dtype=np.float32)
    B = np.zeros((size, size), dtype=np.float32)
    for _ in range(7):
        fx = int(rng.integers(-4, 5)); fy = int(rng.integers(-4, 5))
        if fx == 0 and fy == 0:
            fx = 2
        R += wave(fx, fy, rng.uniform(0, math.tau)) * rng.uniform(0.4, 1.0)
    for _ in range(9):
        fx = int(rng.integers(-8, 9)); fy = int(rng.integers(-8, 9))
        if fx == 0 and fy == 0:
            fy = 3
        G += wave(fx, fy, rng.uniform(0, math.tau)) * rng.uniform(0.3, 0.8)
    for _ in range(7):
        fx = int(rng.integers(-6, 7)); fy = int(rng.integers(-10, 11))
        if fx == 0 and fy == 0:
            fy = 4
        B += np.abs(wave(fx, fy, rng.uniform(0, math.tau)))
    def norm(a):
        a = (a - a.min()) / (a.max() - a.min() + 1e-6)
        return a
    R, G, B = norm(R), norm(G), norm(B)
    arr = np.zeros((size, size, 4), dtype=np.uint8)
    arr[:, :, 0] = (R * 255).astype(np.uint8)
    arr[:, :, 1] = (G * 255).astype(np.uint8)
    arr[:, :, 2] = (B * 255).astype(np.uint8)
    arr[:, :, 3] = 255
    return Image.fromarray(arr, "RGBA")


def tex_flame_sheet(fw=32, fh=40, frames=4, seed=1):
    rng = np.random.default_rng(seed)
    sheet = new_layer(fw * frames, fh)
    for f in range(frames):
        img = new_layer(fw, fh)
        d = ImageDraw.Draw(img)
        sway = math.sin(f / frames * math.tau) * 2.2
        # 外焰
        pts = [(fw * 0.5 + sway * 0.4, 3 + (f % 2)), (fw * 0.72 + sway, 14), (fw * 0.78 + sway, 24),
               (fw * 0.66, 34), (fw * 0.5, 38), (fw * 0.34, 34), (fw * 0.22 + sway * 0.6, 24),
               (fw * 0.28 + sway, 14)]
        d.polygon([(round(x), round(y)) for x, y in pts], fill=rgba255("#f06a2a"))
        # 中焰
        pts2 = [(fw * 0.5 + sway * 0.5, 9), (fw * 0.66 + sway * 0.6, 19), (fw * 0.68, 28), (fw * 0.58, 35),
                (fw * 0.5, 38), (fw * 0.42, 35), (fw * 0.32, 28), (fw * 0.35 + sway * 0.5, 19)]
        d.polygon([(round(x), round(y)) for x, y in pts2], fill=rgba255("#ffb13c"))
        # 内焰
        pts3 = [(fw * 0.5 + sway * 0.3, 18), (fw * 0.6 + sway * 0.2, 26), (fw * 0.56, 34), (fw * 0.5, 37),
                (fw * 0.44, 34), (fw * 0.4 + sway * 0.2, 26)]
        d.polygon([(round(x), round(y)) for x, y in pts3], fill=rgba255("#ffe38a"))
        d.polygon([(fw * 0.5, 27), (fw * 0.54, 32), (fw * 0.5, 36), (fw * 0.46, 32)], fill=rgba255("#fff9df"))
        # 火星
        for _ in range(4):
            x = fw * 0.5 + rng.uniform(-9, 9)
            y = rng.uniform(3, 16)
            d.point((x, y), fill=rgba255(rng.choice(["#ffd36a", "#ff9a3c"])))
        sheet.alpha_composite(img, (f * fw, 0))
    return sheet


def tex_smoke_sheet(fw=32, fh=32, frames=4, seed=2):
    sheet = new_layer(fw * frames, fh)
    for f in range(frames):
        img = new_layer(fw, fh)
        rng = np.random.default_rng(seed + f)
        for _ in range(7):
            cx = fw * 0.5 + rng.uniform(-7, 7)
            cy = fh * 0.5 + rng.uniform(-6, 6)
            r = rng.uniform(4, 9)
            a = int(90 + rng.uniform(0, 80))
            ImageDraw.Draw(img).ellipse([cx - r, cy - r * 0.8, cx + r, cy + r * 0.8], fill=(236, 236, 228, a))
        sheet.alpha_composite(img, (f * fw, 0))
    return sheet


def tex_particle(kind, size=8):
    img = new_layer(size, size)
    d = ImageDraw.Draw(img)
    if kind == "leaf":
        d.polygon([(1, 4), (3, 1), (6, 2), (7, 5), (4, 7), (2, 6)], fill=rgba255("#e66a3c"))
        d.point((3, 3), fill=rgba255("#ffb55a")); d.line([(2, 6), (5, 4)], fill=rgba255("#9a3324"))
    elif kind == "leaf_gold":
        d.polygon([(1, 4), (3, 1), (6, 2), (7, 5), (4, 7), (2, 6)], fill=rgba255("#f2c84a"))
        d.point((3, 3), fill=rgba255("#fff0a0")); d.line([(2, 6), (5, 4)], fill=rgba255("#b8862a"))
    elif kind == "petal":
        d.ellipse([2, 1, 6, 5], fill=rgba255("#f6b3c4")); d.point((4, 4), fill=rgba255("#ffe3ea"))
        d.point((3, 5), fill=rgba255("#dd8ca0"))
    elif kind == "firefly":
        d.ellipse([2, 2, 5, 5], fill=rgba255("#fff2b0")); d.ellipse([1, 1, 6, 6], outline=(255, 240, 150, 140))
    elif kind == "ember":
        d.rectangle([1, 2, 3, 4], fill=rgba255("#ffb347")); d.point((2, 1), fill=rgba255("#fff0c0"))
    elif kind == "dust":
        d.rectangle([2, 2, 3, 3], fill=(255, 248, 230, 190))
    elif kind == "foam":
        d.rectangle([1, 2, 5, 4], fill=(240, 250, 250, 220)); d.point((3, 1), fill=(255, 255, 255, 235))
    return img


def tex_foam_strip(w=64, h=12, seed=4):
    rng = np.random.default_rng(seed)
    img = new_layer(w, h)
    d = ImageDraw.Draw(img)
    for x in range(w):
        # 连续泡沫线，用 2-3 阶 alpha 量化
        base = 0.45 + 0.35 * math.sin(x / w * math.tau * 3) + rng.uniform(-0.2, 0.2)
        for y in range(h):
            dist = abs(y - h * 0.5) / (h * 0.5)
            a = max(0.0, (0.85 - dist) * base)
            if a > 0.18:
                a = 0.45 if a < 0.45 else 0.85
                d.point((x, y), fill=(240, 252, 252, int(a * 255)))
    for _ in range(8):
        x = int(rng.integers(2, w - 4)); y = int(rng.integers(1, h - 3))
        d.rectangle([x, y, x + 2, y + 1], fill=(255, 255, 255, 230))
    return img


def tex_slash():
    W = H = 96
    img = new_layer(W, H)
    d = ImageDraw.Draw(img)
    # 月牙剑气：从左下扫向右上
    for r, col, wd in ((46, (120, 235, 235, 70), 14), (44, (170, 248, 245, 150), 9), (42, (255, 255, 255, 255), 5),
                       (40, (200, 250, 250, 230), 2)):
        d.arc([W / 2 - r, H / 2 - r, W / 2 + r, H / 2 + r], start=205, end=335, fill=col, width=wd)
    return img


def tex_burst():
    W = H = 96
    img = new_layer(W, H)
    d = ImageDraw.Draw(img)
    cx = cy = 48
    for ang in range(0, 360, 30):
        a = math.radians(ang)
        L = 40 if ang % 60 == 0 else 28
        x1, y1 = cx + math.cos(a) * 8, cy + math.sin(a) * 8
        x2, y2 = cx + math.cos(a) * L, cy + math.sin(a) * L
        d.line([(x1, y1), (x2, y2)], fill=(255, 220, 150, 230), width=2)
    d.ellipse([cx - 13, cy - 13, cx + 13, cy + 13], fill=(255, 240, 200, 235))
    d.ellipse([cx - 7, cy - 7, cx + 7, cy + 7], fill=(255, 255, 245, 255))
    return img


# ============================================================================
# 牌匾 / 幌子
# ============================================================================

def make_plaque(text, w, h, style="wood", font_path=FONT_KAI, font_size=None):
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if style == "wood":
        frame, panel, panel_dk, panel_hi, gold, gold_dk = "#3a2418", "#6b452d", "#573522", "#82583a", "#f4d58a", "#b9873a"
    elif style == "red":
        frame, panel, panel_dk, panel_hi, gold, gold_dk = "#2e1a14", "#7d2f27", "#61211c", "#994036", "#ffe099", "#c2923f"
    elif style == "stone":
        frame, panel, panel_dk, panel_hi, gold, gold_dk = "#3f4448", "#70767a", "#5a6065", "#8c9294", "#f0e6c8", "#b7ad92"
    else:
        frame, panel, panel_dk, panel_hi, gold, gold_dk = "#2f2a2a", "#4a4441", "#383331", "#605853", "#f4d58a", "#b9873a"
    # 牌匾外形（切角）
    cham = 5
    outer = [(cham, 0), (w - cham - 1, 0), (w - 1, cham), (w - 1, h - cham - 1), (w - cham - 1, h - 1),
             (cham, h - 1), (0, h - cham - 1), (0, cham)]
    d.polygon(outer, fill=rgba255(frame))
    d.polygon([(cham, 2), (w - cham - 2, 2), (w - 3, cham), (w - 3, h - cham - 2), (w - cham - 2, h - 3),
               (cham, h - 3), (2, h - cham - 2), (2, cham)], fill=rgba255(panel))
    # 木纹
    for y in range(5, h - 5, 4):
        d.line([(4, y), (w - 5, y)], fill=rgba255(panel_dk if (y // 4) % 2 else panel_hi), width=1)
    # 金边
    d.rectangle([4, 4, w - 5, h - 5], outline=rgba255(gold_dk), width=2)
    d.rectangle([6, 6, w - 7, h - 7], outline=rgba255(gold), width=1)
    # 四角回纹
    for cx, cy in ((8, 8), (w - 12, 8), (8, h - 12), (w - 12, h - 12)):
        d.rectangle([cx, cy, cx + 3, cy + 3], outline=rgba255(gold))
        d.point((cx + 1, cy + 1), fill=rgba255(gold))
    # 文字（阴刻投影 + 金字）
    fs = font_size or int(h * 0.62)
    txt = text_image(text, w, h, font_path=font_path, font_size=fs, color=gold, stroke="#2a1a10" if style != "stone" else "#3a3f42", stroke_width=1)
    shadow = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    shadow.paste(txt, (2, 2))
    arr = np.array(shadow); arr[:, :, :3] = 20; arr[:, :, 3] = (arr[:, :, 3] * 0.55).astype(np.uint8)
    img = Image.alpha_composite(img, Image.fromarray(arr, "RGBA"))
    img = Image.alpha_composite(img, txt)
    # 高光描边
    d2 = ImageDraw.Draw(img)
    d2.line([(cham + 1, 1), (w - cham - 2, 1)], fill=rgba255(panel_hi))
    return img


def make_banner(char, w=48, h=104, cloth="#8f3f35", cloth_dk="#632722", cloth_hi="#b65a4a", trim="#e3b45a"):
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    # 布面（下端燕尾）
    d.polygon([(4, 0), (w - 5, 0), (w - 5, h - 12), (w - 6, h - 3), (w // 2, h - 14), (4, h - 3), (4, h - 12)],
              fill=rgba255(cloth))
    d.rectangle([4, 0, w - 6, 7], fill=rgba255(cloth_dk))
    d.line([(5, 8), (5, h - 8)], fill=rgba255(cloth_hi), width=2)
    d.line([(w - 7, 8), (w - 7, h - 12)], fill=rgba255(cloth_dk), width=2)
    # 波浪边饰
    for y in range(12, h - 14, 6):
        d.point((w - 10, y), fill=rgba255(trim))
        d.point((w - 10, y + 2), fill=rgba255(cloth_dk))
    d.rectangle([8, 30, w - 10, 34], fill=rgba255(trim))
    d.rectangle([8, 74, w - 10, 78], fill=rgba255(trim))
    # 字
    txt = text_image(char, w, 46, font_path=FONT_XING if Path(FONT_XING).exists() else FONT_KAI,
                     font_size=38, color="#f8e6b8", stroke="#3a1a16", stroke_width=1)
    img.alpha_composite(txt, (0, 28))
    # 顶部横杆
    d.rectangle([0, 2, w - 1, 5], fill=rgba255("#3a281e"))
    d.line([(0, 2), (w - 1, 2)], fill=rgba255("#7a5a3e"))
    for x in (2, w - 3):
        d.rectangle([x, 0, x + 1, 7], fill=rgba255(trim))
    return img


def tex_sigil_ring():
    """祭坛地面法阵贴图（发光，128×128）。"""
    W = H = 128
    img = new_layer(W, H)
    d = ImageDraw.Draw(img)
    c = 64
    for r, col, wd in ((58, (255, 190, 90, 130), 2), (50, (255, 210, 120, 190), 2), (34, (255, 220, 150, 150), 1),
                       (20, (255, 230, 170, 190), 1)):
        d.ellipse([c - r, c - r, c + r, c + r], outline=col, width=wd)
    # 八卦式刻度
    for k in range(24):
        a = k / 24 * math.tau
        r0, r1 = (44, 56) if k % 3 == 0 else (48, 56)
        d.line([(c + math.cos(a) * r0, c + math.sin(a) * r0), (c + math.cos(a) * r1, c + math.sin(a) * r1)],
               fill=(255, 225, 160, 190), width=2)
    for k in range(6):
        a = k / 6 * math.tau
        x, y = c + math.cos(a) * 42, c + math.sin(a) * 42
        d.ellipse([x - 4, y - 4, x + 4, y + 4], fill=(255, 235, 180, 220))
    # 三角纹
    for k in range(3):
        a = k / 3 * math.tau - math.pi / 2
        pts = [(c + math.cos(a) * 34, c + math.sin(a) * 34),
               (c + math.cos(a + 2.094) * 34, c + math.sin(a + 2.094) * 34),
               (c + math.cos(a + 4.188) * 34, c + math.sin(a + 4.188) * 34)]
        d.polygon(pts, outline=(255, 220, 150, 170))
    return img


# ============================================================================
# 生成入口
# ============================================================================

def generate():
    manifest = load_manifest()

    # ---- 地表 ----
    grounds = {
        "ground_grass_a": tex_grass(1, flowers="#f2d36a"),
        "ground_grass_b": tex_grass(2),
        "ground_grass_c": tex_grass(3, flowers="#f2a0b0"),
        "ground_grass_gold": tex_grass(4, base=("#7d8a52", "#6d7c4a", "#8f9959", "#a3a65f"),
                                       accent=("#c9b469", "#d9c47c"), gold=True),
        "ground_grass_dark": tex_grass(5, base=("#4e6f4c", "#436346", "#5b7d54", "#6b8c5b"),
                                       accent=("#8fa264", "#a9b36c")),
        "ground_path_a": tex_path(11),
        "ground_path_b": tex_path(12, pal=("#a88258", "#b89064", "#8f6c47", "#7d5e42")),
        "ground_path_c": tex_path(13, pal=("#bb956b", "#a37e56", "#c9a477", "#92704c"), stone=("#c9c2ad", "#989182")),
        "ground_flagstone_a": tex_flagstone(21),
        "ground_flagstone_b": tex_flagstone(22, pal=("#96938c", "#85837c", "#a8a59c", "#74736d"), moss="#6d7f59"),
        "ground_flagstone_c": tex_flagstone(23, pal=("#8a8f96", "#7b8088", "#9da2a8", "#686d77"), joint="#464b55", moss="#5e7655"),
        "ground_plaza_a": tex_plaza(31),
        "ground_plaza_b": tex_plaza(32, pal=("#b7a07d", "#c6af8b", "#a38c6c", "#d5c19c")),
        "ground_field": tex_field(41),
        "ground_tallgrass": tex_tallgrass(51),
        "ground_sand": tex_sand(61),
    }
    for key, img in grounds.items():
        save_tex(manifest, key, img, category="ground", tile=32)

    # ---- 岩壁与建筑 ----
    save_tex(manifest, "cliff_rock", tex_cliff(101), category="cliff")
    save_tex(manifest, "cliff_warm", tex_cliff(102, pal=("#86776a", "#6f6257", "#9a8978", "#ad9a84", "#51463f", "#6a7350")),
             category="cliff")
    save_tex(manifest, "cliff_dark", tex_cliff(103, pal=("#5a5a5c", "#49494c", "#6d6d6f", "#84817f", "#35353a", "#46584a")),
             category="cliff")
    save_tex(manifest, "stone_wall", tex_stone_wall(111), category="wall")
    save_tex(manifest, "stone_wall_dark", tex_stone_wall(112, pal=("#7e7c78", "#6c6a66", "#92908b", "#565450", "#5b6e55"),
                                                          joint="#3e3d3b"), category="wall")
    save_tex(manifest, "stone_wall_warm", tex_stone_wall(113, pal=("#a89a84", "#958773", "#bca992", "#796c5c", "#7f8a62"),
                                                          joint="#57514a"), category="wall")
    save_tex(manifest, "plaster", tex_plaster(121), category="wall")
    save_tex(manifest, "wood_wall", tex_wood(131, pal=("#6b4833", "#5a3b29", "#7f5a3e", "#3f2a1f", "#966f4c")),
             category="wood")
    save_tex(manifest, "wood_dark", tex_wood(132, pal=("#4c3326", "#3d281e", "#5e4130", "#2b1c15", "#755340")),
             category="wood")
    save_tex(manifest, "wood_plank", tex_wood(133, pal=("#a57a52", "#8f6743", "#b98c60", "#6b4a31", "#d0a679"),
                                              plank_w=8, vertical=False), category="wood")
    save_tex(manifest, "wood_plank_v", tex_wood(134, pal=("#b0875c", "#987049", "#c39a6c", "#735237", "#d9b384"),
                                                plank_w=8, vertical=True), category="wood")
    save_tex(manifest, "roof_tiles", tex_roof(141), category="roof")
    save_tex(manifest, "roof_tiles_warm", tex_roof(142, pal=("#5b4a4d", "#43363b", "#746166", "#998489", "#34292e", "#6b7a5a")),
             category="roof")
    save_tex(manifest, "roof_tiles_jade", tex_roof(143, pal=("#2f5b56", "#20403d", "#40786f", "#6aa398", "#193330", "#5b8a62")),
             category="roof")
    save_tex(manifest, "roof_tiles_dark", tex_roof(144, pal=("#2f3b45", "#222c34", "#40515c", "#5f7480", "#1b242b", "#4a624f")),
             category="roof")
    save_tex(manifest, "window_lit", tex_window(151, True), category="facade")
    save_tex(manifest, "window_dark", tex_window(152, False), category="facade")
    save_tex(manifest, "door_wood", tex_door(161), category="facade")
    save_tex(manifest, "lattice_rail", tex_lattice_rail(171), category="deco")
    save_tex(manifest, "rope", tex_rope(172), category="deco")
    save_tex(manifest, "plank_fence", tex_plank_fence(173), category="deco")

    # ---- 特效 ----
    save_tex(manifest, "glow_radial", tex_radial_glow(64, 2.2), category="fx")
    save_tex(manifest, "glow_soft", tex_radial_glow(64, 1.2), category="fx")
    save_tex(manifest, "glow_tiny", tex_radial_glow(32, 2.6), category="fx")
    save_tex(manifest, "shadow_blob", tex_shadow_blob(96, 48), category="fx")
    save_tex(manifest, "shadow_small", tex_shadow_blob(48, 24), category="fx")
    save_tex(manifest, "mist_soft", tex_mist(160, 80, 3), category="fx")
    save_tex(manifest, "mist_soft_b", tex_mist(128, 64, 8), category="fx")
    save_tex(manifest, "water_noise", tex_water_noise(128), category="fx", wrap="repeat")
    save_tex(manifest, "foam_strip", tex_foam_strip(64, 12, 4), category="fx")
    save_tex(manifest, "flash_burst", tex_burst(), category="fx")
    register_tex(manifest, "flame_sheet", TEX_DIR / "flame_sheet.png", category="fx", frames=4, frameWidth=32,
                 frameHeight=40, sheet=True, src="tex/flame_sheet.png")
    tex_flame_sheet(32, 40, 4).save(TEX_DIR / "flame_sheet.png")
    register_tex(manifest, "smoke_sheet", TEX_DIR / "smoke_sheet.png", category="fx", frames=4, frameWidth=32,
                 frameHeight=32, sheet=True, src="tex/smoke_sheet.png")
    tex_smoke_sheet(32, 32, 4).save(TEX_DIR / "smoke_sheet.png")
    register_tex(manifest, "slash_arc", TEX_DIR / "slash_arc.png", category="fx", src="tex/slash_arc.png")
    tex_slash().save(TEX_DIR / "slash_arc.png")
    save_tex(manifest, "sigil_ring", tex_sigil_ring(), category="fx")
    for kind, reg in (("leaf", "leaf"), ("leaf_gold", "leaf_gold"), ("petal", "petal"), ("firefly", "firefly"),
                      ("ember", "ember"), ("dust", "dust"), ("foam", "foam")):
        save_tex(manifest, f"particle_{reg}", tex_particle(kind, 8), category="fx")

    # ---- 牌匾 / 幌子 ----
    plaques = [
        ("sign_shrine", "守火祠", 184, 68, "red", FONT_KAI, 46),
        ("sign_teahouse", "歇云居", 184, 64, "wood", FONT_KAI, 44),
        ("sign_smithy", "铁匠铺", 160, 60, "wood", FONT_KAI, 40),
        ("sign_herb", "百草庐", 160, 60, "wood", FONT_KAI, 40),
        ("sign_pavilion", "望山亭", 160, 60, "wood", FONT_KAI, 40),
        ("sign_elder", "岑宅", 128, 56, "wood", FONT_KAI, 36),
        ("sign_cottage", "听泉居", 135, 58, "wood", FONT_KAI, 38),
        ("sign_wild", "雾隐山径", 220, 76, "stone", FONT_KAI, 46),
        ("sign_hermit", "枕山居", 152, 58, "wood", FONT_KAI, 38),
        ("sign_gate", "岚溪村", 208, 76, "wood", FONT_XING if Path(FONT_XING).exists() else FONT_KAI, 56),
        ("sign_altar", "圣火祭坛", 220, 76, "stone", FONT_KAI, 46),
        ("sign_ferry", "雾隐渡", 152, 56, "wood", FONT_KAI, 38),
    ]
    for key, text, w, h, style, fp, fs in plaques:
        img = make_plaque(text, w, h, style, fp, fs)
        path = TEX_DIR / f"{key}.png"
        img.save(path)
        register_sign(manifest, key, path, text=text, style=style)
    banners = [
        ("banner_tea", "茶", 48, 104, "#8f3f35", "#632722", "#b65a4a"),
        ("banner_food", "食", 48, 104, "#c08a3a", "#8a5c22", "#e0ad58"),
        ("banner_travel", "旅", 48, 104, "#35606b", "#22424c", "#538692"),
        ("banner_herb", "药", 48, 104, "#4f7a5a", "#335440", "#74a080"),
        ("banner_shrine", "火", 48, 104, "#a14a30", "#6e2f20", "#cc6c4c"),
    ]
    for key, ch, w, h, c, cd, chh in banners:
        img = make_banner(ch, w, h, c, cd, chh)
        path = TEX_DIR / f"{key}.png"
        img.save(path)
        register_sign(manifest, key, path, text=ch, kind="banner")

    save_manifest(manifest)
    print(f"[textures] generated {len(manifest['textures'])} textures, {len(manifest['signs'])} signs/banners")


if __name__ == "__main__":
    generate()
