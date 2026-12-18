"""敌人像素精灵生成器：雾灵(64×64)、山狼(64×64)、雾魇(96×96)，均为 2×2 待机动画帧。"""
from __future__ import annotations

import math
from pathlib import Path

from PIL import Image

from pixlib import (GEN_DIR, load_manifest, save_manifest, register_sheet, apply_outline,
                    new_layer, draw_poly, draw_rect, draw_ellipse, draw_line, draw_px,
                    composite, upscale_preview)

OUTLINE = "#141420"


def _c(w, h):
    return new_layer(w, h)


# ---------------------------------------------------------------------------
# 雾灵 — 提灯面灵的溪雾精怪
# ---------------------------------------------------------------------------

def draw_wisp(fi):
    W = H = 64
    bob = [0, -2, -3, -1][fi]
    sway = [0, 1, 2, 1][fi]
    img = _c(W, H)

    # 背后雾环（无描边）
    mist = _c(W, H)
    draw_ellipse(mist, (14, 42 + bob, 52, 62 + bob), (120, 190, 210, 70))
    draw_ellipse(mist, (8 + sway, 34 + bob, 26 + sway, 50 + bob), (130, 200, 215, 55))
    draw_ellipse(mist, (40 - sway, 36 + bob, 58 - sway, 52 + bob), (130, 200, 215, 55))
    draw_ellipse(mist, (20, 48 + bob, 46, 63 + bob), (150, 215, 225, 60))
    img = composite(img, mist)

    body = _c(W, H)
    # 幽灵尾
    draw_poly(body, [(24, 44 + bob), (20 + sway, 52 + bob), (16 + sway, 58 + bob), (23 + sway, 56 + bob),
                     (26 + sway, 60 + bob), (31 + sway, 54 + bob), (35, 60 + bob), (39 - sway, 55 + bob),
                     (44 - sway, 59 + bob), (43 - sway, 51 + bob), (40, 44 + bob)], "#2f6079")
    draw_poly(body, [(28, 45 + bob), (24 + sway, 56 + bob), (27 + sway, 57 + bob), (32, 52 + bob),
                     (36, 58 + bob), (39 - sway, 52 + bob), (37, 45 + bob)], "#4b8ba3")
    # 身体
    draw_ellipse(body, (16, 15 + bob, 48, 47 + bob), "#2f6079")
    draw_ellipse(body, (18, 16 + bob, 45, 43 + bob), "#3e7d96")
    draw_ellipse(body, (19, 17 + bob, 38, 34 + bob), "#519ab0")
    draw_ellipse(body, (22, 17 + bob, 33, 26 + bob), "#6cb6c4")
    # 底部暗面
    draw_ellipse(body, (24, 38 + bob, 46, 48 + bob), "#234c63")
    draw_ellipse(body, (28, 42 + bob, 42, 48 + bob), "#1b3c52")
    # 两侧小触须
    draw_poly(body, [(17, 27 + bob), (11 + sway, 25 + bob), (12 + sway, 32 + bob), (17, 34 + bob)], "#3e7d96")
    draw_poly(body, [(47, 27 + bob), (53 - sway, 24 + bob), (52 - sway, 32 + bob), (47, 34 + bob)], "#2f6079")
    draw_px(body, 12 + sway, 26 + bob, "#8fd6dd")
    body_out = apply_outline(body, OUTLINE)

    # 面具
    mask = _c(W, H)
    draw_ellipse(mask, (21, 21 + bob, 43, 41 + bob), "#e9e3d0")
    draw_ellipse(mask, (23, 22 + bob, 41, 37 + bob), "#f7f2e3")
    draw_ellipse(mask, (30, 29 + bob, 42, 41 + bob), "#c9c1ab")
    draw_poly(mask, [(22, 33 + bob), (42, 33 + bob), (38, 41 + bob), (26, 41 + bob)], "#d9d1bb")
    # 面具裂纹与额纹
    draw_line(mask, [(32, 22 + bob), (32, 26 + bob)], "#a79f8b", width=1)
    draw_line(mask, [(29, 24 + bob), (27, 28 + bob)], "#a79f8b", width=1)
    draw_px(mask, 32, 29 + bob, "#b8af99")
    # 眼窝
    for ex in (26, 35):
        draw_ellipse(mask, (ex, 28 + bob, ex + 5, 35 + bob), "#1f2738")
        draw_rect(mask, (ex + 2, 30 + bob, ex + 3, 32 + bob), "#ffbf52")
        draw_px(mask, ex + 2, 30 + bob, "#fff0b8")
    # 嘴
    draw_ellipse(mask, (29, 36 + bob, 35, 39 + bob), "#2a2333")
    draw_px(mask, 30, 36 + bob, "#e9e3d0")
    draw_px(mask, 34, 36 + bob, "#e9e3d0")
    # 小角
    draw_poly(mask, [(22, 24 + bob), (17, 16 + bob), (25, 20 + bob)], "#d9d1bb")
    draw_poly(mask, [(42, 24 + bob), (47, 16 + bob), (39, 20 + bob)], "#b9b19c")
    draw_px(mask, 18, 17 + bob, "#fff7e6")
    # 悬灯火焰
    draw_poly(mask, [(32, 4 + bob), (36, 11 + bob), (32, 15 + bob), (28, 11 + bob)], "#ffca5e")
    draw_poly(mask, [(32, 7 + bob), (34, 11 + bob), (32, 13 + bob), (30, 11 + bob)], "#fff3c4")
    draw_rect(mask, (31, 15 + bob, 33, 16 + bob), "#c98c3c")

    img = composite(img, body_out)
    img = composite(img, apply_outline(mask, OUTLINE))
    return img


# ---------------------------------------------------------------------------
# 山狼 — 雾隐山径的灰鬃狼
# ---------------------------------------------------------------------------

def draw_wolf(fi):
    W = H = 64
    bob = [0, -1, 0, -1][fi]
    sway = [0, 2, 0, -2][fi]
    leg = [0, 1, 0, -1][fi]
    img = _c(W, H)

    # 尾巴（先画，在身后）
    tail = _c(W, H)
    draw_poly(tail, [(48, 30 + bob), (55, 25 + bob + sway // 2), (61, 14 + bob + sway), (63, 20 + bob + sway),
                     (58, 30 + bob + sway), (53, 37 + bob)], "#4c4747")
    draw_poly(tail, [(53, 28 + bob), (59, 19 + bob + sway), (62, 18 + bob + sway), (58, 28 + bob + sway),
                     (55, 34 + bob)], "#2f2c30")
    draw_line(tail, [(56, 22 + bob + sway // 2), (60, 17 + bob + sway)], "#7c7470", width=1)
    img = composite(img, apply_outline(tail, OUTLINE))

    body = _c(W, H)
    # 远侧腿（深色）
    draw_poly(body, [(26, 42 + bob), (31, 42 + bob), (31 + leg, 56), (27 + leg, 56)], "#3d393b")
    draw_rect(body, (26 + leg, 55, 31 + leg, 57), "#2a2628")
    draw_poly(body, [(46, 42 + bob), (51, 42 + bob), (50 - leg, 56), (46 - leg, 56)], "#3d393b")
    draw_rect(body, (45 - leg, 55, 50 - leg, 57), "#2a2628")

    # 躯干
    draw_ellipse(body, (20, 25 + bob, 54, 47 + bob), "#6d6562")
    draw_ellipse(body, (22, 27 + bob, 48, 43 + bob), "#7f7672")
    draw_ellipse(body, (27, 34 + bob, 52, 46 + bob), "#a99c8d")  # 腹部浅毛
    # 背鬃
    for x0, y0 in ((24, 25), (29, 23), (34, 24), (39, 22), (44, 24), (48, 26)):
        draw_poly(body, [(x0, y0 + bob + 4), (x0 + 3, y0 + bob - 2), (x0 + 6, y0 + bob + 4)], "#3a3538")
    draw_line(body, [(25, 31 + bob), (34, 27 + bob), (45, 29 + bob)], "#8e837d", width=1)
    # 近侧腿
    draw_poly(body, [(21, 42 + bob), (27, 42 + bob), (26 - leg, 55), (22 - leg, 55)], "#6d6562")
    draw_rect(body, (21 - leg, 54, 27 - leg, 56), "#4a4444")
    draw_px(body, 22 - leg, 56, "#2a2628")
    draw_poly(body, [(42, 42 + bob), (48, 42 + bob), (47 + leg, 55), (43 + leg, 55)], "#655d5b")
    draw_rect(body, (42 + leg, 54, 48 + leg, 56), "#4a4444")
    # 后腿大腿弧线
    draw_ellipse(body, (41, 36 + bob, 51, 48 + bob), "#6d6562")
    draw_line(body, [(43, 40 + bob), (45, 46 + bob)], "#4f4949", width=1)
    # 脖颈与头
    draw_poly(body, [(14, 28 + bob), (26, 24 + bob), (33, 30 + bob), (29, 42 + bob), (18, 42 + bob)], "#6d6562")
    draw_ellipse(body, (12, 19 + bob, 31, 38 + bob), "#756c68")
    draw_ellipse(body, (13, 20 + bob, 26, 33 + bob), "#857b75")
    # 耳朵
    draw_poly(body, [(15, 23 + bob), (13, 12 + bob), (21, 20 + bob)], "#5b5352")
    draw_poly(body, [(15, 20 + bob), (14, 15 + bob), (18, 19 + bob)], "#c98f86")
    draw_poly(body, [(23, 21 + bob), (26, 11 + bob), (30, 22 + bob)], "#4a4446")
    draw_poly(body, [(25, 20 + bob), (26, 14 + bob), (28, 21 + bob)], "#a8706b")
    # 口鼻
    draw_poly(body, [(7, 29 + bob), (14, 26 + bob), (24, 29 + bob), (26, 36 + bob), (18, 39 + bob),
                     (10, 37 + bob)], "#8d837c")
    draw_poly(body, [(7, 31 + bob), (13, 29 + bob), (16, 34 + bob), (11, 36 + bob)], "#b3a79a")
    # 鼻子
    draw_ellipse(body, (5, 29 + bob, 9, 33 + bob), "#231f24")
    draw_px(body, 6, 30 + bob, "#6b6268")
    # 眼睛（琥珀）
    draw_poly(body, [(15, 26 + bob), (21, 25 + bob), (19, 29 + bob), (15, 29 + bob)], "#2a2022")
    draw_rect(body, (16, 27 + bob, 18, 28 + bob), "#f0b244")
    draw_px(body, 16, 27 + bob, "#fff0b8")
    draw_rect(body, (17, 27 + bob, 17, 28 + bob), "#1f1719")
    # 咆哮的嘴与獠牙
    draw_line(body, [(9, 35 + bob), (16, 37 + bob), (23, 35 + bob)], "#2a1c22", width=1)
    draw_poly(body, [(11, 35 + bob), (12, 39 + bob), (13, 35 + bob)], "#f4efe0")
    draw_poly(body, [(16, 36 + bob), (17, 39 + bob), (18, 36 + bob)], "#f4efe0")
    draw_px(body, 20, 35 + bob, "#c9c0ad")
    # 脸颊毛
    draw_poly(body, [(21, 32 + bob), (28, 32 + bob), (27, 38 + bob), (23, 39 + bob), (22, 36 + bob)], "#5b5352")
    draw_poly(body, [(22, 34 + bob), (26, 34 + bob), (25, 38 + bob), (23, 37 + bob)], "#7f7470")

    img = composite(img, apply_outline(body, OUTLINE))
    return img


# ---------------------------------------------------------------------------
# 雾魇 — 盘踞圣火祭坛的雾之魔
# ---------------------------------------------------------------------------

def draw_boss(fi):
    W = H = 96
    bob = [0, -2, -1, -3][fi]
    sway = [0, 2, 0, -2][fi]
    img = _c(W, H)

    # 背后雾霭
    mist = _c(W, H)
    draw_ellipse(mist, (8, 56 + bob // 2, 88, 92), (80, 130, 165, 65))
    draw_ellipse(mist, (18, 66, 78, 95), (110, 170, 195, 55))
    draw_ellipse(mist, (2 + sway, 44, 30 + sway, 70), (90, 140, 175, 50))
    draw_ellipse(mist, (68 - sway, 40, 94 - sway, 68), (90, 140, 175, 50))
    img = composite(img, mist)

    body = _c(W, H)
    # 破损披风下摆（四散的雾尾）
    draw_poly(body, [(32, 66 + bob), (22 + sway, 78), (26 + sway, 82), (18 + sway, 90), (34, 84),
                     (38, 92), (44 + sway, 84), (48, 93), (52 - sway, 84), (58, 92), (62, 84),
                     (78 - sway, 90), (70 - sway, 82), (74 - sway, 78), (64, 66 + bob)], "#1c243a")
    draw_poly(body, [(34, 70 + bob), (28 + sway, 82), (34, 80), (36, 88), (42, 80), (46, 88),
                     (50, 80), (56, 87), (62, 80), (68 + sway, 82), (62, 70 + bob)], "#2a3654")
    # 躯干主体（宽肩、窄腰）
    draw_poly(body, [(24, 30 + bob), (34, 24 + bob), (44, 22 + bob), (52, 22 + bob), (62, 24 + bob),
                     (72, 30 + bob), (70, 44 + bob), (64, 52 + bob), (62, 66 + bob), (56, 72 + bob),
                     (40, 72 + bob), (34, 66 + bob), (32, 52 + bob), (26, 44 + bob)], "#232d48")
    # 肩甲/鬃毛状轮廓
    draw_poly(body, [(24, 30 + bob), (15, 27 + bob), (19, 35 + bob), (20, 42 + bob), (27, 39 + bob)], "#2c3858")
    draw_poly(body, [(72, 30 + bob), (81, 27 + bob), (77, 35 + bob), (76, 42 + bob), (69, 39 + bob)], "#1c243a")
    draw_poly(body, [(30, 28 + bob), (38, 23 + bob), (44, 26 + bob), (38, 33 + bob), (30, 36 + bob)], "#34446b")
    draw_poly(body, [(66, 28 + bob), (58, 23 + bob), (52, 26 + bob), (58, 33 + bob), (66, 36 + bob)], "#2a3654")
    # 胸腹暗部
    draw_poly(body, [(36, 40 + bob), (60, 40 + bob), (58, 62 + bob), (52, 70 + bob), (44, 70 + bob),
                     (38, 62 + bob)], "#1b243b")
    draw_ellipse(body, (40, 44 + bob, 56, 64 + bob), "#151c30")
    # 胸口熔火裂纹
    draw_line(body, [(48, 40 + bob), (46, 46 + bob), (49, 50 + bob), (44, 56 + bob), (46, 62 + bob)], "#ff9a45", width=2)
    draw_line(body, [(49, 43 + bob), (52, 48 + bob), (50, 53 + bob), (54, 58 + bob)], "#ffd078", width=1)
    draw_line(body, [(44, 56 + bob), (40, 58 + bob)], "#ff9a45", width=1)
    draw_px(body, 45, 47 + bob, "#fff0c4")
    draw_px(body, 49, 50 + bob, "#fff0c4")
    draw_ellipse(body, (42, 44 + bob, 56, 62 + bob), (255, 150, 70, 0))

    # 手臂
    for side in (-1, 1):
        s = side
        cx = 48 + s * 31
        # 上臂 / 前臂（粗壮，向下垂）
        draw_poly(body, [(48 + s * 23, 32 + bob), (48 + s * 33, 34 + bob), (48 + s * 38, 50 + bob),
                         (48 + s * 34, 62 + bob), (48 + s * 27, 60 + bob), (48 + s * 28, 46 + bob),
                         (48 + s * 21, 40 + bob)], "#28334f" if s < 0 else "#202a42")
        draw_poly(body, [(48 + s * 27, 36 + bob), (48 + s * 33, 37 + bob), (48 + s * 35, 49 + bob),
                         (48 + s * 31, 56 + bob), (48 + s * 28, 53 + bob)], "#3a4a75" if s < 0 else "#2f3c60")
        # 利爪
        bx = 48 + s * 32
        draw_poly(body, [(bx - 5, 60 + bob), (bx + 5, 60 + bob), (bx + 8, 68 + bob), (bx + 3, 66 + bob),
                         (bx + 2, 74 + bob), (bx - 1, 67 + bob), (bx - 4, 73 + bob), (bx - 5, 66 + bob),
                         (bx - 9, 69 + bob)], "#1d2740")
        for k in range(3):
            tipx = bx - 5 + k * 5
            draw_poly(body, [(tipx, 66 + bob), (tipx + 2, 66 + bob), (tipx + 1, 76 + bob + (k - 1) * 1)], "#c9c2b0")
            draw_px(body, tipx + 1, 75 + bob + (k - 1), "#fff7e6")
        draw_px(body, bx - 2, 64 + bob, "#5a70a8")

    # 头与鹿角骨面
    draw_ellipse(body, (36, 12 + bob, 60, 38 + bob), "#202a45")
    draw_poly(body, [(38, 24 + bob), (34, 34 + bob), (40, 32 + bob), (42, 37 + bob), (46, 32 + bob),
                     (50, 36 + bob), (54, 32 + bob), (58, 30 + bob), (56, 22 + bob)], "#28334f")
    img = composite(img, apply_outline(body, OUTLINE))

    # 骨面具与鹿角
    bone = _c(W, H)
    # 鹿角
    for s in (-1, 1):
        bx0 = 48 + s * 8
        draw_line(bone, [(bx0, 20 + bob), (bx0 + s * 8, 12 + bob), (bx0 + s * 12, 4 + bob)], "#cfc7b2", width=3)
        draw_line(bone, [(bx0 + s * 5, 15 + bob), (bx0 + s * 15, 11 + bob)], "#cfc7b2", width=2)
        draw_line(bone, [(bx0 + s * 9, 10 + bob), (bx0 + s * 5, 3 + bob)], "#e6dfcc", width=2)
        draw_px(bone, bx0 + s * 12, 4 + bob, "#fff7e6")
        draw_px(bone, bx0 + s * 15, 11 + bob, "#f2ead8")
        # 面具侧角
        draw_poly(bone, [(48 + s * 7, 24 + bob), (48 + s * 14, 21 + bob), (48 + s * 10, 29 + bob)], "#b8af9c")
    # 面具
    draw_poly(bone, [(39, 21 + bob), (44, 18 + bob), (52, 18 + bob), (57, 21 + bob), (58, 28 + bob),
                     (55, 35 + bob), (51, 39 + bob), (48, 41 + bob), (45, 39 + bob), (41, 35 + bob),
                     (38, 28 + bob)], "#ded6c3")
    draw_poly(bone, [(41, 22 + bob), (45, 20 + bob), (48, 22 + bob), (48, 36 + bob), (44, 34 + bob)], "#f1ead9")
    draw_poly(bone, [(51, 20 + bob), (56, 23 + bob), (56, 30 + bob), (52, 36 + bob), (50, 28 + bob)], "#b5ac99")
    # 眼窝
    for ex in (41, 51):
        draw_poly(bone, [(ex, 25 + bob), (ex + 4, 26 + bob), (ex + 3, 31 + bob), (ex, 30 + bob)], "#171b2b")
    draw_rect(bone, (43, 27 + bob, 44, 29 + bob), "#ffb347")
    draw_rect(bone, (52, 27 + bob, 53, 29 + bob), "#ffb347")
    draw_px(bone, 43, 27 + bob, "#fff0c0")
    draw_px(bone, 52, 27 + bob, "#fff0c0")
    # 鼻腔与裂口
    draw_poly(bone, [(47, 31 + bob), (49, 31 + bob), (48, 35 + bob)], "#2b2633")
    draw_line(bone, [(42, 36 + bob), (47, 38 + bob), (48, 39 + bob), (49, 38 + bob), (54, 36 + bob)], "#2b2633", width=1)
    for tx, ty in ((43, 37), (46, 38), (50, 38), (53, 37)):
        draw_px(bone, tx, ty + bob, "#fff7e6")
    # 额头裂纹
    draw_line(bone, [(48, 19 + bob), (46, 23 + bob), (48, 25 + bob)], "#9d9482", width=1)
    img = composite(img, apply_outline(bone, OUTLINE))

    # 前层漂浮雾丝与余烬
    fx = _c(W, H)
    draw_ellipse(fx, (6 + sway, 82, 34 + sway, 94), (140, 200, 220, 60))
    draw_ellipse(fx, (60 - sway, 80, 92 - sway, 93), (140, 200, 220, 55))
    for px, py in ((24, 46), (70, 42), (30, 68), (66, 70), (48, 10), (20, 58), (78, 56)):
        draw_px(fx, px + sway, py + bob, "#9fe7e4")
    for px, py in ((36, 66), (58, 64), (16, 72), (80, 74), (48, 46)):
        draw_px(fx, px + sway, py + bob, "#ffb347")
    img = composite(img, fx)
    return img


def sheet_from(draw_fn, frame_size, cols=2, rows=2):
    sheet = Image.new("RGBA", (cols * frame_size, rows * frame_size), (0, 0, 0, 0))
    for i in range(cols * rows):
        f = draw_fn(i)
        sheet.alpha_composite(f, ((i % cols) * frame_size, (i // cols) * frame_size))
    return sheet


def generate():
    manifest = load_manifest()
    prev_dir = Path(__file__).resolve().parent / "_preview"
    prev_dir.mkdir(exist_ok=True)

    jobs = [
        ("enemy_wisp", draw_wisp, 64, "雾灵", {"hp": 34}, 6),
        ("enemy_wolf", draw_wolf, 64, "山狼", {"hp": 44}, 6),
        ("enemy_boss", draw_boss, 96, "雾魇", {"hp": 140}, 4),
    ]
    for key, fn, size, name, meta, fps in jobs:
        sheet = sheet_from(fn, size)
        path = GEN_DIR / f"{key}.png"
        sheet.save(path)
        register_sheet(manifest, key, path, size, size, 2, 2, fps=fps, loop=True, name=name, kind="enemy", **meta)
        upscale_preview(path, prev_dir / f"{key}_x3.png", 3)
        print(f"[enemy] {key} {name} -> {path.name} {sheet.size}")
    save_manifest(manifest)


if __name__ == "__main__":
    generate()
