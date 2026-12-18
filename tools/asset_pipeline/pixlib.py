"""pixlib — 像素美术资产生成公共库（无第三方依赖，仅 Pillow + numpy）。

所有生成器输出像素级硬边（无抗锯齿）图片，并统一登记到 manifest.json。
"""
from __future__ import annotations

import json
import math
import os
import random
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
PUBLIC = ROOT / "public" / "assets"
GEN_DIR = PUBLIC / "generated"
TEX_DIR = PUBLIC / "tex"
ART_DIR = PUBLIC / "art"
MANIFEST_PATH = PUBLIC / "manifest.json"

for d in (GEN_DIR, TEX_DIR, ART_DIR):
    d.mkdir(parents=True, exist_ok=True)

FONT_KAI = r"C:\Windows\Fonts\simkai.ttf"
FONT_FANG = r"C:\Windows\Fonts\simfang.ttf"
FONT_HEI = r"C:\Windows\Fonts\simhei.ttf"
FONT_XING = r"C:\Windows\Fonts\STXINGKA.TTF"
if not os.path.exists(FONT_XING):
    FONT_XING = FONT_KAI


def hex_rgba(h: str, a: int = 255):
    h = h.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), a)


def rgba255(c):
    if isinstance(c, str):
        return hex_rgba(c)
    if len(c) == 4:
        return tuple(int(v) for v in c)
    return (int(c[0]), int(c[1]), int(c[2]), 255)


def new_layer(w, h):
    return Image.new("RGBA", (w, h), (0, 0, 0, 0))


def layer_from_pixels(arr):
    return Image.fromarray(np.asarray(arr, dtype=np.uint8), "RGBA")


def draw_poly(img, pts, fill):
    d = ImageDraw.Draw(img)
    d.polygon([(int(round(x)), int(round(y))) for x, y in pts], fill=rgba255(fill))


def draw_rect(img, box, fill, outline=None, width=1):
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = [int(round(v)) for v in box]
    d.rectangle([x0, y0, x1, y1], fill=rgba255(fill) if fill is not None else None,
                outline=rgba255(outline) if outline is not None else None, width=width)


def draw_ellipse(img, box, fill, outline=None):
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = [int(round(v)) for v in box]
    d.ellipse([x0, y0, x1, y1], fill=rgba255(fill) if fill is not None else None,
              outline=rgba255(outline) if outline is not None else None)


def draw_line(img, pts, fill, width=1):
    d = ImageDraw.Draw(img)
    d.line([(int(round(x)), int(round(y))) for x, y in pts], fill=rgba255(fill), width=width)


def draw_px(img, x, y, fill):
    x, y = int(round(x)), int(round(y))
    if 0 <= x < img.width and 0 <= y < img.height:
        img.putpixel((x, y), rgba255(fill))


def composite(base, overlay):
    """overlay 直接叠在 base 上（按 alpha 混合），返回新图。"""
    return Image.alpha_composite(base, overlay)


def clip_overlay(base, overlay):
    """把 overlay 裁剪到 base 的非透明区域内。"""
    b = np.array(base)
    o = np.array(overlay)
    mask = (b[:, :, 3] > 0).astype(np.uint8)
    o[:, :, 3] = (o[:, :, 3].astype(np.uint16) * mask).astype(np.uint8)
    return layer_from_pixels(o)


def apply_outline(img, color="#1b1420", eight=True):
    """在图像外部轮廓添加 1px 描边。"""
    arr = np.array(img)
    alpha = arr[:, :, 3] > 40
    pad = np.pad(alpha, 1, mode="constant", constant_values=False)
    dil = np.zeros_like(alpha)
    offsets = [(-1, 0), (1, 0), (0, -1), (0, 1)]
    if eight:
        offsets += [(-1, -1), (-1, 1), (1, -1), (1, 1)]
    h, w = alpha.shape
    for dy, dx in offsets:
        dil |= pad[1 + dy:1 + dy + h, 1 + dx:1 + dx + w]
    ring = dil & (~alpha)
    out = arr.copy()
    oc = rgba255(color)
    out[ring] = oc
    return layer_from_pixels(out)


def silhouette_mask(img, threshold=40):
    return np.array(img)[:, :, 3] > threshold


def add_noise(arr, rng, amount=6, region_mask=None):
    """给 RGB 数组加轻微亮度噪声（保持 alpha）。"""
    noise = rng.integers(-amount, amount + 1, size=arr.shape[:2])
    for c in range(3):
        ch = arr[:, :, c].astype(np.int16)
        if region_mask is not None:
            ch = ch + noise * region_mask
        else:
            ch = ch + noise
        arr[:, :, c] = np.clip(ch, 0, 255).astype(np.uint8)
    return arr


def upscale_preview(src_path, dst_path, scale=3):
    img = Image.open(src_path).convert("RGBA")
    bg = Image.new("RGBA", img.size, (34, 44, 46, 255))
    bg.alpha_composite(img)
    bg = bg.resize((img.width * scale, img.height * scale), Image.NEAREST)
    bg.convert("RGB").save(dst_path)


# ----------------------------------------------------------------------------
# Manifest
# ----------------------------------------------------------------------------

def load_manifest():
    if MANIFEST_PATH.exists():
        try:
            return json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
        except Exception:
            pass
    return {
        "version": 1,
        "game": "歧路旅人：岚溪纪行",
        "generatedBy": "tools/asset_pipeline",
        "spritesheets": {},
        "textures": {},
        "art": {},
        "signs": {},
    }


def save_manifest(manifest):
    manifest["version"] = 1
    manifest["updatedAt"] = "pipeline-v1"
    MANIFEST_PATH.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")


def register_sheet(manifest, key, path: Path, frame_w, frame_h, cols, rows, **meta):
    rel = path.relative_to(PUBLIC).as_posix()
    manifest["spritesheets"][key] = {
        "src": rel, "frameWidth": frame_w, "frameHeight": frame_h,
        "cols": cols, "rows": rows, **meta,
    }


def register_tex(manifest, key, path: Path, **meta):
    rel = path.relative_to(PUBLIC).as_posix()
    manifest["textures"][key] = {"src": rel, **meta}


def register_sign(manifest, key, path: Path, text, **meta):
    rel = path.relative_to(PUBLIC).as_posix()
    manifest["signs"][key] = {"src": rel, "text": text, **meta}


def register_art(manifest, key, path: Path, **meta):
    rel = path.relative_to(PUBLIC).as_posix()
    manifest["art"][key] = {"src": rel, **meta}


def text_image(text, width, height, font_path=FONT_KAI, font_size=None, color="#f2d38a",
               stroke=None, stroke_width=1, spacing=2, vertical=False):
    """渲染透明底文字图层（返回 RGBA），用于牌匾/旗帜/UI 贴图。"""
    img = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    chars = list(text)
    if font_size is None:
        font_size = int(min(height * 0.72, width * 0.82 / max(1, len(chars)))) if not vertical else int(min(width * 0.72, height * 0.82 / max(1, len(chars))))
    font = ImageFont.truetype(font_path, font_size)
    color_rgba = rgba255(color)
    stroke_rgba = rgba255(stroke) if stroke else None
    if vertical:
        # 竖排
        bboxes = [d.textbbox((0, 0), c, font=font, stroke_width=stroke_width if stroke else 0) for c in chars]
        heights = [b[3] - b[1] for b in bboxes]
        total = sum(heights) + spacing * (len(chars) - 1)
        y = (height - total) // 2
        for c, b, ch in zip(chars, bboxes, heights):
            cw = b[2] - b[0]
            x = (width - cw) // 2 - b[0]
            d.text((x, y - b[1]), c, font=font, fill=color_rgba,
                   stroke_width=stroke_width if stroke else 0, stroke_fill=stroke_rgba)
            y += ch + spacing
    else:
        bbox = d.textbbox((0, 0), text, font=font, stroke_width=stroke_width if stroke else 0)
        tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
        x = (width - tw) // 2 - bbox[0]
        y = (height - th) // 2 - bbox[1]
        d.text((x, y), text, font=font, fill=color_rgba,
               stroke_width=stroke_width if stroke else 0, stroke_fill=stroke_rgba)
    return img


def smoothstep(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def interp_palette(stops, t):
    """stops: [(pos, (r,g,b)), ...] 有序；t∈[0,1]。"""
    if t <= stops[0][0]:
        return stops[0][1]
    for i in range(len(stops) - 1):
        p0, c0 = stops[i]
        p1, c1 = stops[i + 1]
        if t <= p1:
            k = (t - p0) / (p1 - p0 + 1e-9)
            return tuple(int(c0[j] + (c1[j] - c0[j]) * k) for j in range(3))
    return stops[-1][1]
