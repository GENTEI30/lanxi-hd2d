"""NPC 像素精灵生成器（48×48，4 方向 × 4 帧）——与主角共用同一套 Q 版比例与描边语言。

每个 NPC 使用独立调色板与装扮参数（长袍/围裙/胡须/发髻/斗笠/书卷/木杖），
配置表 `NPCS` 即“角色模型数据”，新增 NPC 只需追加一条配置。
"""
from __future__ import annotations

import math
from pathlib import Path

from PIL import Image

from pixlib import (GEN_DIR, load_manifest, save_manifest, register_sheet, apply_outline,
                    new_layer, draw_poly, draw_rect, draw_ellipse, draw_line, draw_px,
                    composite, upscale_preview)

FRAME = 48
OUTLINE = "#1b1420"

# 共享基础色
BASE_SKIN = {"skin": "#f1c79d", "skin_sh": "#d0956e", "skin_hi": "#ffe2bb", "blush": "#e29176"}


def pal(**kw):
    p = dict(BASE_SKIN)
    p.update(kw)
    return p


NPCS = {
    "elder": {
        "name": "岑伯", "role": "岚溪村守火人",
        "style": {"robe": True, "beard": "#e9e3d7", "beard_sh": "#bfb6a6", "hair_style": "topknot",
                  "staff": True, "hunch": 1, "hat": None},
        "pal": pal(skin="#ecc096", skin_sh="#c68f6b",
                   hair="#d9d2c4", hair_dk="#b3a999", hair_hi="#f7f2e8", hair_hi2="#ffffff",
                   top="#9a4f33", top_dk="#6c3527", top_hi="#c1734c", top_hi2="#dd9468",
                   accent="#e6d5ad", accent_dk="#b9a17a", sash="#5a3a2a", trim="#d9a441",
                   bottom="#5c4038", shoes="#3b2a24"),
    },
    "liu": {
        "name": "柳婶", "role": "歇云居茶肆老板娘",
        "style": {"robe": True, "apron": "#efe3c6", "apron_dk": "#c8b594", "hair_style": "bun",
                  "hair_color_alt": True, "shawl": "#d9a441"},
        "pal": pal(hair="#4a3330", hair_dk="#30211f", hair_hi="#7a5545", hair_hi2="#9a7058",
                   top="#8f3f52", top_dk="#622838", top_hi="#b45a6c", top_hi2="#d07d8a",
                   accent="#f0dcc0", accent_dk="#c2a380", sash="#3f5b58", trim="#e2b356",
                   bottom="#3a4f55", shoes="#2b211d"),
    },
    "he": {
        "name": "阿禾", "role": "村中孩童",
        "style": {"child": True, "pants": True, "hair_style": "twin_buns", "scarf": "#e8d8b4"},
        "pal": pal(hair="#3a2a2e", hair_dk="#271a21", hair_hi="#5c3f3d", hair_hi2="#80594a",
                   top="#d96a4a", top_dk="#9c4332", top_hi="#f08a63", top_hi2="#ffab85",
                   accent="#f2d8a8", accent_dk="#c4a474", sash="#3d6470", trim="#f0c86a",
                   bottom="#2d5f6b", pants="#2d5f6b", pants_dk="#1f444e", pants_hi="#3f7d89",
                   shoes="#5a3a2a"),
    },
    "qin": {
        "name": "老秦", "role": "铁匠",
        "style": {"robe": False, "burly": True, "apron": "#7a4c2e", "apron_dk": "#52301d",
                  "bandana": "#a54532", "hair_style": "short", "sleeves_short": True},
        "pal": pal(skin="#e2b184", skin_sh="#bd8760",
                   hair="#3b2f2b", hair_dk="#261d1b", hair_hi="#5a4740",
                   top="#4a535e", top_dk="#2f3740", top_hi="#6b7885", top_hi2="#8794a1",
                   accent="#e8d9bc", accent_dk="#b9a586", sash="#3a2a20", trim="#c9943f",
                   bottom="#3a3f4a", pants="#3a3f4a", pants_dk="#272b34", pants_hi="#525a68",
                   shoes="#3d2a22"),
    },
    "heng": {
        "name": "阿蘅", "role": "采药姑娘",
        "style": {"robe": True, "apron": "#e9dfc4", "apron_dk": "#beae8e", "hair_style": "braid",
                  "hair_ribbon": "#7fb59a", "satchel": True},
        "pal": pal(hair="#3f2d2b", hair_dk="#2a1d1c", hair_hi="#664640", hair_hi2="#8a6553",
                   top="#4f7f64", top_dk="#335845", top_hi="#74a585", top_hi2="#95c2a4",
                   accent="#f1e4c8", accent_dk="#c4b08c", sash="#7a5238", trim="#e3b65c",
                   bottom="#3d5a48", shoes="#4a3226"),
    },
    "shen": {
        "name": "沈夫子", "role": "游历学者",
        "style": {"robe": True, "beard": "#4c4145", "beard_sh": "#322a2f", "hair_style": "scholar_cap",
                  "book": True},
        "pal": pal(hair="#3a3238", hair_dk="#272126", hair_hi="#5a4c50",
                   top="#3a4a78", top_dk="#252f52", top_hi="#566ba3", top_hi2="#7e93c7",
                   accent="#e9dfc8", accent_dk="#bfb194", sash="#6d4a36", trim="#d9a441",
                   bottom="#2c3757", shoes="#30241f"),
    },
    "zhi": {
        "name": "阿芷", "role": "雾隐山径采药人",
        "style": {"robe": True, "hat": "straw", "hair_style": "braid", "satchel": True},
        "pal": pal(hair="#43312c", hair_dk="#2c1f1c", hair_hi="#6b4c40",
                   top="#75653a", top_dk="#504428", top_hi="#9b8852", top_hi2="#bfa86c",
                   accent="#e6d8b6", accent_dk="#b9a583", sash="#5f3d2c", trim="#d9a441",
                   bottom="#55492f", shoes="#3d2c22"),
    },
}


def _l():
    return new_layer(FRAME, FRAME)


def _front_back_legs(P, lift_l, lift_r, robe, child=False):
    img = _l()
    if robe:
        # 长袍下摆
        sw = lift_l - lift_r
        draw_poly(img, [(17, 33), (30, 33), (32, 43), (15 + sw * 0, 43)], P["top_dk"])
        draw_poly(img, [(18, 33), (29, 33), (30, 42), (16, 42)], P["top"])
        draw_rect(img, (27, 34, 29, 42), P["top_dk"])
        draw_rect(img, (19, 34, 19, 41), P["top_hi"])
        draw_line(img, [(23, 35), (23, 42)], P["top_dk"], width=1)
        draw_rect(img, (16, 41, 31, 42), P["trim"])
        draw_rect(img, (16, 43, 31, 43), P["top_dk"])
        # 鞋尖
        if lift_l:
            draw_rect(img, (19, 42, 21, 43), P["shoes"])
        else:
            draw_rect(img, (19, 44, 22, 44), P["shoes"])
        if lift_r:
            draw_rect(img, (26, 42, 28, 43), P["shoes"])
        else:
            draw_rect(img, (26, 44, 29, 44), P["shoes"])
        return img
    for side, lift in ((-1, lift_l), (1, lift_r)):
        x0 = 19 if side < 0 else 26
        bottom = 44 - lift
        draw_rect(img, (x0, 35, x0 + 3, bottom - 3), P["pants"])
        inner = x0 + 3 if side < 0 else x0
        outer = x0 if side < 0 else x0 + 3
        draw_rect(img, (inner, 35, inner, bottom - 3), P["pants_dk"])
        draw_rect(img, (outer, 36, outer, 39), P["pants_hi"])
        draw_rect(img, (x0, bottom - 3, x0 + 3, bottom), P["shoes"])
        draw_rect(img, (x0, bottom, x0 + 3, bottom), "#2b1c17")
        draw_px(img, outer, bottom - 2, P.get("shoes_hi", "#8a6142"))
    return img


def _side_body_base(P, view, dx, lift, near, top_y, robe=False):
    img = _l()
    hx = 24 + dx
    foot = 44 - lift
    if robe:
        # 侧面长袍下摆：覆盖至脚踝
        sw = -dx
        draw_poly(img, [(21, 33 + top_y - 34), (29, 33 + top_y - 34), (31 + sw, 42), (17 + sw, 42)], P["top"])
        draw_poly(img, [(26, 34 + top_y - 34), (29, 33 + top_y - 34), (31 + sw, 42), (25 + sw, 42)], P["top_dk"])
        draw_line(img, [(18 + sw, 41), (30 + sw, 41)], P["trim"], width=1)
        draw_rect(img, (19 + sw, 44, 22 + sw, 44), P["shoes"])
        draw_rect(img, (25 + sw, 44, 28 + sw, 44), P["shoes"])
        return img
    pants = P["pants"] if near else P["pants_dk"]
    phi = P["pants_hi"] if near else P["pants"]
    shoe = P["shoes"] if near else "#3a2a22"
    draw_rect(img, (hx - 2, top_y, hx + 1, foot - 3), pants)
    draw_rect(img, (hx - 1, top_y + 1, hx - 1, min(top_y + 3, foot - 4)), phi)
    draw_rect(img, (hx + 1, top_y, hx + 1, foot - 3), P["pants_dk"])
    draw_rect(img, (hx - 3, foot - 3, hx + 2, foot), shoe)
    draw_rect(img, (hx - 3, foot, hx + 2, foot), "#2b1c17")
    if near:
        draw_rect(img, (hx - 2, foot - 2, hx - 1, foot - 2), P.get("shoes_hi", "#8a6142"))
    return img


def draw_front(P, S, i):
    walk = i > 0
    oy = -S.get("hunch", 0) if not walk else [-0, 0, -1, 0][i] - S.get("hunch", 0)
    lift_l = [0, 0, 1, 0][i] if walk else 0
    lift_r = [0, 1, 0, 1][i] if walk else 0
    arm_l = [0, 0, -1, 1][i] if walk else 0
    arm_r = [0, -1, 1, 0][i] if walk else 0
    robe = S.get("robe", False)
    burly = S.get("burly", False)

    layers = [_front_back_legs(P, lift_l, lift_r, robe)]

    # 躯干（肩宽可调）
    torso = _l()
    sh = 1 if burly else 0
    x_l, x_r = 18 - sh, 29 + sh
    draw_poly(torso, [(x_l, 24 + oy), (x_r, 24 + oy), (x_r + 2, 27 + oy), (x_r + 2, 33 + oy),
                      (x_r + 1, 35 + oy), (x_l - 1, 35 + oy), (x_l - 2, 33 + oy), (x_l - 2, 27 + oy)], P["top"])
    draw_rect(torso, (x_r, 26 + oy, x_r + 1, 33 + oy), P["top_dk"])
    draw_rect(torso, (x_l - 1, 26 + oy, x_l - 1, 32 + oy), P["top_hi"])
    draw_px(torso, x_l, 25 + oy, P["top_hi2"])
    # 领口 / 内衬
    draw_poly(torso, [(21, 24 + oy), (27, 24 + oy), (24, 30 + oy)], P["accent"])
    draw_line(torso, [(24, 25 + oy), (24, 29 + oy)], P["accent_dk"], width=1)
    # 翻领
    draw_poly(torso, [(x_l, 24 + oy), (21, 24 + oy), (24, 30 + oy), (22, 33 + oy), (x_l - 1, 31 + oy)], P["top_hi"])
    draw_poly(torso, [(x_r, 24 + oy), (27, 24 + oy), (24, 30 + oy), (26, 33 + oy), (x_r + 1, 31 + oy)], P["top_dk"])
    # 腰带
    draw_rect(torso, (x_l - 1, 33 + oy, x_r + 1, 35 + oy), P.get("sash", P["top_dk"]))
    draw_rect(torso, (x_l - 1, 33 + oy, x_r + 1, 33 + oy), P.get("trim", P["top_hi"]))
    # 围裙 / 罩衫
    if S.get("apron"):
        draw_poly(torso, [(20, 25 + oy), (28, 25 + oy), (29, 36 + oy), (19, 36 + oy)], P["apron"])
        draw_rect(torso, (28, 27 + oy, 28, 35 + oy), P["apron_dk"])
        draw_line(torso, [(20, 26 + oy), (19, 33 + oy)], P["apron_dk"], width=1)
        draw_px(torso, 21, 26 + oy, "#fff7e4")
        draw_rect(torso, (20, 34 + oy, 28, 34 + oy), P.get("trim", P["apron_dk"]))
    else:
        for by in (29, 31):
            draw_px(torso, 24, by + oy, P.get("trim", P["accent"]))
            draw_px(torso, 24, by + 1 + oy, P.get("accent_dk", P["top_dk"]))
    if S.get("shawl"):
        draw_poly(torso, [(x_l - 1, 24 + oy), (x_l + 3, 24 + oy), (x_l + 1, 29 + oy), (x_l - 1, 28 + oy)], P["shawl"])
        draw_poly(torso, [(x_r + 1, 24 + oy), (x_r - 3, 24 + oy), (x_r - 1, 29 + oy), (x_r + 1, 28 + oy)], P["shawl"])
        draw_px(torso, x_l, 25 + oy, P["top_hi2"])
    layers.append(torso)

    # 围裙下摆（覆盖在长袍上）
    if S.get("apron") and robe:
        ap = _l()
        draw_poly(ap, [(20, 35), (29, 35), (30, 41), (19, 41)], P["apron"])
        draw_rect(ap, (28, 36, 29, 41), P["apron_dk"])
        draw_rect(ap, (19, 41, 30, 41), P.get("trim", P["top_hi"]))
        layers.append(ap)

    # 围巾
    if S.get("scarf"):
        sc = _l()
        draw_poly(sc, [(16, 21 + oy), (31, 21 + oy), (32, 24 + oy), (30, 26 + oy), (17, 26 + oy), (15, 24 + oy)], S["scarf"])
        draw_rect(sc, (17, 25 + oy, 30, 26 + oy), P["accent_dk"])
        draw_poly(sc, [(30, 24 + oy), (35, 26 + oy), (34, 29 + oy), (30, 27 + oy)], S["scarf"])
        draw_px(sc, 32, 27 + oy, P["accent_dk"])
        layers.append(sc)

    # 头部
    head = _l()
    draw_rect(head, (15, 16 + oy, 16, 18 + oy), P["skin_sh"])
    draw_rect(head, (31, 16 + oy, 32, 18 + oy), P["skin_sh"])
    draw_poly(head, [(18, 10 + oy), (29, 10 + oy), (31, 13 + oy), (31, 19 + oy), (30, 21 + oy),
                     (28, 23 + oy), (19, 23 + oy), (17, 21 + oy), (16, 19 + oy), (16, 13 + oy)], P["skin"])
    draw_rect(head, (28, 20 + oy, 29, 22 + oy), P["skin_sh"])
    draw_rect(head, (18, 19 + oy, 18, 19 + oy), P["blush"])
    draw_rect(head, (29, 19 + oy, 29, 19 + oy), P["blush"])
    # 眼睛
    for ex in (20, 27):
        draw_rect(head, (ex, 16 + oy, ex + 1, 18 + oy), "#33201f")
        draw_rect(head, (ex, 17 + oy, ex + 1, 17 + oy), "#5a3a2a")
        draw_px(head, ex, 16 + oy, "#fff6e3")
    # 眉毛（年长者灰白）
    brow = P["hair_dk"]
    if S.get("beard") == "#e9e3d7":
        brow = S.get("beard_sh", P["hair_dk"])
    draw_rect(head, (19, 14 + oy, 21, 14 + oy), brow)
    draw_rect(head, (27, 14 + oy, 29, 14 + oy), brow)
    draw_px(head, 24, 19 + oy, P["skin_sh"])
    if not S.get("beard"):
        draw_rect(head, (23, 21 + oy, 25, 21 + oy), "#a85a4e")
    layers.append(head)

    # 头发
    hair = _l()
    hs = S.get("hair_style", "short")
    if hs in ("bun", "twin_buns", "topknot", "braid", "short", "scholar_cap"):
        # 通用发帽 + 刘海
        draw_poly(hair, [(15, 15 + oy), (15, 9 + oy), (17, 6 + oy), (21, 4 + oy), (27, 4 + oy),
                         (31, 6 + oy), (33, 9 + oy), (33, 15 + oy), (32, 19 + oy), (31, 14 + oy),
                         (30, 17 + oy), (28, 12 + oy), (27, 15 + oy), (25, 12 + oy), (24, 15 + oy),
                         (22, 12 + oy), (21, 15 + oy), (19, 12 + oy), (18, 15 + oy), (17, 13 + oy),
                         (16, 18 + oy)], P["hair"])
        draw_line(hair, [(17, 9 + oy), (20, 7 + oy), (24, 6 + oy)], P["hair_hi"], width=1)
        draw_px(hair, 19, 8 + oy, P["hair_hi2"])
        draw_px(hair, 27, 8 + oy, P["hair_hi"])
        draw_line(hair, [(26, 7 + oy), (31, 9 + oy)], P["hair_dk"], width=1)
        draw_rect(hair, (15, 14 + oy, 16, 18 + oy), P["hair"])
        draw_rect(hair, (31, 14 + oy, 32, 18 + oy), P["hair"])
    if hs == "bun":
        draw_ellipse(hair, (20, 1 + oy, 28, 7 + oy), P["hair"])
        draw_ellipse(hair, (21, 1 + oy, 26, 5 + oy), P["hair_hi"])
        draw_line(hair, [(22, 5 + oy), (25, 5 + oy)], P["top_dk"], width=1)
        if S.get("hair_color_alt"):
            draw_line(hair, [(24, 6 + oy), (24, 11 + oy)], "#c9c2b8", width=1)
        draw_px(hair, 17, 12 + oy, P["hair_hi2"])
    elif hs == "twin_buns":
        draw_ellipse(hair, (12, 7 + oy, 18, 13 + oy), P["hair"])
        draw_ellipse(hair, (30, 7 + oy, 36, 13 + oy), P["hair"])
        draw_rect(hair, (13, 9 + oy, 16, 10 + oy), P["hair_hi"])
        draw_rect(hair, (31, 9 + oy, 34, 10 + oy), P["hair_hi"])
        draw_rect(hair, (17, 10 + oy, 18, 12 + oy), S.get("hair_ribbon", "#d96a4a"))
        draw_rect(hair, (30, 10 + oy, 31, 12 + oy), S.get("hair_ribbon", "#d96a4a"))
    elif hs == "topknot":
        draw_ellipse(hair, (21, 1 + oy, 27, 7 + oy), P["hair"])
        draw_ellipse(hair, (22, 1 + oy, 25, 4 + oy), P["hair_hi"])
        draw_rect(hair, (21, 4 + oy, 27, 5 + oy), P.get("trim", "#c9a45a"))
    elif hs == "braid":
        if S.get("hair_ribbon"):
            draw_rect(hair, (14, 15 + oy, 16, 17 + oy), S["hair_ribbon"])
        # 垂在左肩的麻花辫
        for k, yy in enumerate(range(19, 31, 3)):
            draw_ellipse(hair, (14 + (k % 2), yy + oy, 19 + (k % 2), yy + 4 + oy), P["hair"])
            draw_px(hair, 16 + (k % 2), yy + 1 + oy, P["hair_hi"])
        draw_rect(hair, (15, 30 + oy, 18, 31 + oy), S.get("hair_ribbon", P["trim"]))
    elif hs == "scholar_cap":
        draw_rect(hair, (18, 3 + oy, 30, 9 + oy), "#2c2f42")
        draw_rect(hair, (17, 8 + oy, 31, 10 + oy), "#1d2030")
        draw_rect(hair, (20, 3 + oy, 28, 3 + oy), "#4a506e")
        draw_rect(hair, (24, 9 + oy, 24, 11 + oy), P.get("trim", "#d9a441"))
    if S.get("bandana"):
        draw_rect(hair, (15, 9 + oy, 32, 12 + oy), S["bandana"])
        draw_rect(hair, (16, 10 + oy, 24, 10 + oy), "#d06a52")
        draw_poly(hair, [(32, 10 + oy), (36, 8 + oy), (35, 12 + oy), (32, 12 + oy)], S["bandana"])
        draw_px(hair, 19, 11 + oy, "#7e2f22")
    layers.append(hair)

    # 胡须（覆于围巾/胸口之上）
    if S.get("beard"):
        b = _l()
        bc, bs = S["beard"], S["beard_sh"]
        draw_poly(b, [(17, 20 + oy), (30, 20 + oy), (31, 23 + oy), (29, 27 + oy), (24, 31 + oy),
                      (19, 27 + oy), (16, 23 + oy)], bc)
        draw_poly(b, [(24, 22 + oy), (28, 22 + oy), (27, 27 + oy), (24, 31 + oy)], bs)
        # 八字胡
        draw_rect(b, (20, 20 + oy, 22, 20 + oy), bc)
        draw_rect(b, (25, 20 + oy, 27, 20 + oy), bc)
        draw_px(b, 19, 21 + oy, bc)
        draw_px(b, 28, 21 + oy, bc)
        draw_line(b, [(23, 23 + oy), (24, 29 + oy)], bs, width=1)
        draw_line(b, [(21, 25 + oy), (22, 28 + oy)], bs, width=1)
        draw_px(b, 25, 23 + oy, "#ffffff")
        layers.append(b)

    # 手臂
    arms = _l()
    sh = 1 if burly else 0
    for side, ay in ((-1, arm_l), (1, arm_r)):
        ax = 14 - sh if side < 0 else 31 + sh
        yy = 25 + oy + ay
        sleeve = P["top_hi"] if side < 0 else P["top"]
        draw_ellipse(arms, (ax - 1, yy - 1, ax + 4, yy + 4), sleeve)
        if S.get("sleeves_short"):
            draw_rect(arms, (ax, yy + 2, ax + 3, yy + 4), sleeve)
            draw_rect(arms, (ax, yy + 5, ax + 3, yy + 7), P["skin"])
            draw_px(arms, ax + (0 if side < 0 else 3), yy + 7, P["skin_sh"])
            draw_rect(arms, (ax, yy + 5, ax + 3, yy + 5), P["skin_sh"])
        else:
            draw_rect(arms, (ax, yy + 2, ax + 3, yy + 7), sleeve)
            if side > 0:
                draw_rect(arms, (ax + 3, yy + 2, ax + 3, yy + 7), P["top_dk"])
            else:
                draw_rect(arms, (ax, yy + 2, ax, yy + 5), P["top_hi2"])
            draw_rect(arms, (ax, yy + 7, ax + 3, yy + 8), P.get("accent", P["top_hi"]))
            draw_rect(arms, (ax + 1, yy + 9, ax + 2, yy + 10), P["skin"] if side < 0 else P["skin_sh"])
    layers.append(arms)

    # 道具：木杖 / 书卷
    if S.get("staff"):
        st = _l()
        draw_line(st, [(34, 15 + oy), (34, 44)], "#6b4428", width=2)
        draw_line(st, [(33, 18 + oy), (33, 42)], "#8f623e", width=1)
        draw_ellipse(st, (32, 12 + oy, 36, 17 + oy), "#d9a441")
        draw_ellipse(st, (33, 13 + oy, 35, 16 + oy), "#f5d07a")
        draw_px(st, 34, 17 + oy, "#a3702a")
        layers.append(st)
    if S.get("book"):
        bk = _l()
        draw_poly(bk, [(13, 29 + oy), (19, 28 + oy), (20, 35 + oy), (14, 36 + oy)], "#efe3c8")
        draw_poly(bk, [(19, 28 + oy), (22, 30 + oy), (22, 36 + oy), (20, 35 + oy)], "#c9b896")
        draw_line(bk, [(15, 31 + oy), (18, 30 + oy)], "#8a7b62", width=1)
        draw_line(bk, [(15, 33 + oy), (18, 32 + oy)], "#8a7b62", width=1)
        draw_rect(bk, (12, 28 + oy, 13, 29 + oy), P["skin"])
        layers.append(bk)

    frame = _l()
    for l in layers:
        frame = composite(frame, l)
    return apply_outline(frame, OUTLINE)


def draw_back(P, S, i):
    walk = i > 0
    oy = [-0, 0, -1, 0][i] - S.get("hunch", 0)
    lift_l = [0, 0, 1, 0][i] if walk else 0
    lift_r = [0, 1, 0, 1][i] if walk else 0
    arm_l = [0, 0, -1, 1][i] if walk else 0
    arm_r = [0, -1, 1, 0][i] if walk else 0
    robe = S.get("robe", False)
    burly = S.get("burly", False)

    layers = [_front_back_legs(P, lift_l, lift_r, robe)]

    torso = _l()
    sh = 1 if burly else 0
    x_l, x_r = 18 - sh, 29 + sh
    draw_poly(torso, [(x_l, 24 + oy), (x_r, 24 + oy), (x_r + 2, 27 + oy), (x_r + 2, 33 + oy),
                      (x_r + 1, 35 + oy), (x_l - 1, 35 + oy), (x_l - 2, 33 + oy), (x_l - 2, 27 + oy)], P["top"])
    draw_rect(torso, (x_l - 2, 26 + oy, x_l - 1, 33 + oy), P["top_hi"])
    draw_rect(torso, (x_r, 26 + oy, x_r + 1, 33 + oy), P["top_dk"])
    draw_px(torso, x_l, 25 + oy, P["top_hi2"])
    draw_rect(torso, (x_l, 33 + oy, x_r + 1, 35 + oy), P.get("sash", P["top_dk"]))
    draw_rect(torso, (x_l, 33 + oy, x_r + 1, 33 + oy), P.get("trim", P["top_hi"]))
    draw_line(torso, [(24, 25 + oy), (24, 32 + oy)], P["top_dk"], width=1)
    if S.get("apron"):
        # 背后系带
        draw_line(torso, [(x_l - 1, 33 + oy), (x_r + 1, 33 + oy)], P["apron"], width=2)
        draw_poly(torso, [(16, 34 + oy), (20, 33 + oy), (18, 39 + oy), (15, 37 + oy)], P["apron"])
        draw_poly(torso, [(31, 34 + oy), (27, 33 + oy), (29, 39 + oy), (32, 37 + oy)], P["apron"])
    layers.append(torso)

    # 背部长袍 / 围裙下摆
    if robe:
        skirt = _l()
        sw = lift_l - lift_r
        draw_poly(skirt, [(17, 34 + oy), (30, 34 + oy), (32, 43), (15, 43)], P["top"])
        draw_poly(skirt, [(26, 34 + oy), (30, 34 + oy), (32, 43), (24, 43)], P["top_dk"])
        draw_line(skirt, [(16, 42), (31, 42)], P.get("trim", P["top_hi"]), width=1)
        draw_line(skirt, [(23, 36), (23, 41)], P["top_dk"], width=1)
        layers.append(skirt)
        if S.get("apron"):
            ap = _l()
            draw_poly(ap, [(19, 34 + oy), (29, 34 + oy), (30, 40), (18, 40)], P["apron"])
            draw_line(ap, [(18, 38), (19, 35)], P["apron_dk"], width=1)
            draw_line(ap, [(30, 38), (29, 35)], P["apron_dk"], width=1)
            draw_rect(ap, (23, 34 + oy, 25, 34 + oy), P["apron_dk"])
            layers.append(ap)

    # 围裙背带 / 交叉
    if S.get("apron"):
        st = _l()
        draw_line(st, [(19, 26 + oy), (29, 33 + oy)], P["apron"], width=1)
        draw_line(st, [(29, 26 + oy), (19, 33 + oy)], P["apron"], width=1)
        layers.append(st)

    # 头部（后脑勺）
    head = _l()
    draw_rect(head, (14, 15 + oy, 15, 18 + oy), P["skin_sh"])
    draw_rect(head, (32, 15 + oy, 33, 18 + oy), P["skin_sh"])
    draw_rect(head, (21, 21 + oy, 26, 23 + oy), P["skin_sh"])
    hs = S.get("hair_style", "short")
    # 后脑发
    draw_poly(head, [(14, 16 + oy), (14, 9 + oy), (16, 6 + oy), (20, 4 + oy), (27, 4 + oy),
                     (31, 6 + oy), (33, 9 + oy), (33, 16 + oy), (32, 20 + oy), (30, 18 + oy),
                     (29, 22 + oy), (27, 19 + oy), (25, 22 + oy), (23, 19 + oy), (21, 22 + oy),
                     (19, 19 + oy), (17, 21 + oy), (15, 19 + oy)], P["hair"])
    draw_poly(head, [(26, 7 + oy), (31, 10 + oy), (32, 16 + oy), (29, 19 + oy), (28, 13 + oy)], P["hair_dk"])
    draw_line(head, [(16, 12 + oy), (18, 8 + oy), (23, 6 + oy)], P["hair_hi"], width=2)
    draw_line(head, [(17, 13 + oy), (19, 10 + oy)], P["hair_hi2"], width=1)
    if hs == "bun":
        draw_ellipse(head, (20, 1 + oy, 28, 8 + oy), P["hair"])
        draw_ellipse(head, (21, 1 + oy, 26, 5 + oy), P["hair_hi"])
        draw_line(head, [(21, 6 + oy), (27, 5 + oy)], P.get("trim", "#d9a441"), width=1)
        if S.get("hair_color_alt"):
            draw_line(head, [(24, 3 + oy), (24, 8 + oy)], "#c9c2b8", width=1)
    elif hs == "twin_buns":
        draw_ellipse(head, (12, 7 + oy, 18, 13 + oy), P["hair"])
        draw_ellipse(head, (30, 7 + oy, 36, 13 + oy), P["hair"])
        draw_rect(head, (17, 10 + oy, 18, 12 + oy), S.get("hair_ribbon", "#d96a4a"))
        draw_rect(head, (30, 10 + oy, 31, 12 + oy), S.get("hair_ribbon", "#d96a4a"))
    elif hs == "topknot":
        draw_ellipse(head, (21, 1 + oy, 27, 7 + oy), P["hair"])
        draw_ellipse(head, (22, 1 + oy, 25, 4 + oy), P["hair_hi"])
        draw_rect(head, (21, 4 + oy, 27, 5 + oy), P.get("trim", "#c9a45a"))
    elif hs == "braid":
        for k, yy in enumerate(range(19, 33, 3)):
            draw_ellipse(head, (23, yy + oy, 28, yy + 4 + oy), P["hair"])
            draw_px(head, 24, yy + 1 + oy, P["hair_hi"])
        draw_rect(head, (23, 32 + oy, 27, 33 + oy), S.get("hair_ribbon", P.get("trim", "#d9a441")))
    elif hs == "scholar_cap":
        draw_rect(head, (18, 3 + oy, 30, 9 + oy), "#2c2f42")
        draw_rect(head, (17, 8 + oy, 31, 10 + oy), "#1d2030")
        draw_rect(head, (20, 3 + oy, 28, 3 + oy), "#4a506e")
        draw_rect(head, (24, 9 + oy, 24, 11 + oy), P.get("trim", "#d9a441"))
    if S.get("bandana"):
        draw_rect(head, (15, 9 + oy, 32, 12 + oy), S["bandana"])
        draw_rect(head, (16, 10 + oy, 24, 10 + oy), "#d06a52")
        draw_poly(head, [(18, 11 + oy), (21, 15 + oy), (22, 11 + oy)], S["bandana"])
        draw_px(head, 28, 11 + oy, "#7e2f22")
    layers.append(head)

    if S.get("hat") == "straw":
        hat = _l()
        draw_ellipse(hat, (10, 7 + oy, 38, 14 + oy), "#c9a35a")
        draw_ellipse(hat, (15, 3 + oy, 33, 13 + oy), "#dcb96f")
        draw_ellipse(hat, (17, 4 + oy, 31, 11 + oy), "#e8cc88")
        draw_rect(hat, (16, 9 + oy, 32, 10 + oy), "#8f5a36")
        draw_line(hat, [(12, 11 + oy), (36, 11 + oy)], "#a17f43", width=1)
        draw_line(hat, [(18, 5 + oy), (26, 4 + oy)], "#f3e0a8", width=1)
        layers.append(hat)

    # 手臂
    arms = _l()
    for side, ay in ((-1, arm_l), (1, arm_r)):
        ax = 14 - sh if side < 0 else 31 + sh
        yy = 25 + oy + ay
        sleeve = P["top_hi"] if side < 0 else P["top"]
        draw_ellipse(arms, (ax - 1, yy - 1, ax + 4, yy + 4), sleeve)
        if S.get("sleeves_short"):
            draw_rect(arms, (ax, yy + 2, ax + 3, yy + 4), sleeve)
            draw_rect(arms, (ax, yy + 5, ax + 3, yy + 7), P["skin"])
            draw_px(arms, ax + 1, yy + 6, P["skin_sh"])
            draw_rect(arms, (ax, yy + 5, ax + 3, yy + 5), P["skin_sh"])
        else:
            draw_rect(arms, (ax, yy + 2, ax + 3, yy + 7), sleeve)
            if side > 0:
                draw_rect(arms, (ax + 3, yy + 2, ax + 3, yy + 7), P["top_dk"])
            else:
                draw_rect(arms, (ax, yy + 2, ax, yy + 5), P["top_hi2"])
            draw_rect(arms, (ax, yy + 7, ax + 3, yy + 8), P.get("accent", P["top_hi"]))
            draw_rect(arms, (ax + 1, yy + 9, ax + 2, yy + 10), P["skin"] if side < 0 else P["skin_sh"])
    layers.append(arms)

    if S.get("staff"):
        st = _l()
        draw_line(st, [(34, 15 + oy), (34, 44)], "#6b4428", width=2)
        draw_line(st, [(33, 18 + oy), (33, 42)], "#8f623e", width=1)
        draw_ellipse(st, (32, 12 + oy, 36, 17 + oy), "#d9a441")
        draw_ellipse(st, (33, 13 + oy, 35, 16 + oy), "#f5d07a")
        layers.append(st)

    frame = _l()
    for l in layers:
        frame = composite(frame, l)
    return apply_outline(frame, OUTLINE)


def draw_side_left(P, S, i):
    walk = i > 0
    oy = [-0, -1, -1, -1][i] if walk else 0
    oy -= S.get("hunch", 0)
    stride = [0, 1.0, 0, -1.0][i] if walk else 0
    lift_a = [0, 0, 1, 0][i] if walk else 0
    lift_b = [0, 1, 0, 0][i] if walk else 0
    robe = S.get("robe", False)
    burly = S.get("burly", False)
    sh = 1 if burly else 0
    dx_a = -round(3.2 * stride)
    dx_b = round(3.2 * stride) + 1
    dx_near = round(3.0 * stride)
    dx_far = -round(2.8 * stride)
    top_y = 34 + oy

    layers = []

    # 远侧手臂
    far_arm = _l()
    sx, sy = 22, 26 + oy
    hx, hy = 23 + dx_far, 34 + oy
    draw_line(far_arm, [(sx, sy), (hx, hy)], P["top_dk"], width=4 + sh)
    draw_ellipse(far_arm, (sx - 2, sy - 2, sx + 2 + sh, sy + 2), P["top_dk"])
    if not S.get("sleeves_short"):
        draw_line(far_arm, [(hx - 1, hy - 3), (hx + 1, hy - 3)], P.get("accent", P["top"]), width=2)
    draw_rect(far_arm, (hx - 1, hy, hx + 1, hy + 2), P["skin_sh"])
    layers.append(far_arm)

    # 腿
    layers.append(_side_body_base(P, "left", dx_b, lift_b, near=False, top_y=top_y, robe=robe))
    layers.append(_side_body_base(P, "left", dx_a, lift_a, near=True, top_y=top_y, robe=robe))

    # 躯干
    torso = _l()
    draw_poly(torso, [(18 - sh, 24 + oy), (28 + sh, 24 + oy), (30 + sh, 28 + oy), (31 + sh, 33 + oy),
                      (31 + sh, 35 + oy), (19 - sh, 35 + oy), (18 - sh, 31 + oy)], P["top"])
    draw_poly(torso, [(27, 25 + oy), (29 + sh, 28 + oy), (30 + sh, 34 + oy), (27, 34 + oy), (27, 29 + oy)], P["top_dk"])
    draw_poly(torso, [(18 - sh, 24 + oy), (22, 24 + oy), (20, 29 + oy), (18, 30 + oy)], P["accent"])
    draw_line(torso, [(21, 25 + oy), (20, 28 + oy)], P["accent_dk"], width=1)
    draw_poly(torso, [(22, 24 + oy), (25, 25 + oy), (23, 30 + oy), (21, 33 + oy), (21, 28 + oy)], P["top_hi"])
    draw_line(torso, [(22, 25 + oy), (21, 29 + oy), (21, 32 + oy)], P["top_hi2"], width=1)
    draw_line(torso, [(26, 25 + oy), (28, 28 + oy)], P["top_hi"], width=1)
    draw_rect(torso, (19, 33 + oy, 30 + sh, 35 + oy), P.get("sash", P["top_dk"]))
    draw_rect(torso, (19, 33 + oy, 30 + sh, 33 + oy), P.get("trim", P["top_hi"]))
    if S.get("apron"):
        draw_poly(torso, [(18, 30 + oy), (24, 28 + oy), (25, 35 + oy), (19, 35 + oy)], P["apron"])
        draw_line(torso, [(20, 30 + oy), (20, 34 + oy)], P["apron_dk"], width=1)
    layers.append(torso)

    # 长袍下摆（侧面）
    if robe:
        sk = _l()
        sw = -dx_a
        draw_poly(sk, [(21, 34 + oy), (29 + sh, 34 + oy), (32 + sw, 43), (17 + sw, 43)], P["top"])
        draw_poly(sk, [(26, 34 + oy), (29 + sh, 34 + oy), (32 + sw, 43), (25 + sw, 43)], P["top_dk"])
        draw_line(sk, [(18 + sw, 42), (31 + sw, 42)], P.get("trim", P["top_hi"]), width=1)
        if S.get("apron"):
            draw_poly(sk, [(19, 35 + oy), (26, 35 + oy), (27 + sw, 41), (18 + sw, 41)], P["apron"])
            draw_line(sk, [(19 + sw, 40), (26 + sw, 40)], P.get("trim", P["apron_dk"]), width=1)
        layers.append(sk)

    # 近侧手臂
    near_arm = _l()
    sx, sy = 25, 25 + oy
    ex, ey = 25 + dx_near * 0.55, 30 + oy
    hx, hy = 24 + dx_near, 35 + oy
    w = 5 + sh
    draw_line(near_arm, [(sx, sy), (ex, ey)], P["top_hi"], width=w)
    draw_line(near_arm, [(ex, ey), (hx, hy)], P["top_hi"], width=w - 1)
    draw_ellipse(near_arm, (sx - 3, sy - 3, sx + 2 + sh, sy + 2), P["top_hi"])
    draw_line(near_arm, [(sx + 1, sy + 1), (ex + 1, ey - 1)], P["top_hi2"], width=1)
    if S.get("sleeves_short"):
        # 短袖 + 裸露小臂
        draw_line(near_arm, [(ex, ey), (hx, hy)], P["skin"], width=w - 2)
        draw_line(near_arm, [(hx - 1, hy - 3), (hx + 1, hy - 3)], P["skin_sh"], width=1)
        draw_rect(near_arm, (hx - 1, hy, hx + 1, hy + 2), P["skin"])
        draw_px(near_arm, hx, hy + 2, P["skin_sh"])
    else:
        draw_line(near_arm, [(hx - 1, hy - 4), (hx + 2, hy - 3)], P.get("accent", P["top_hi"]), width=2)
        draw_rect(near_arm, (hx - 1, hy, hx + 1, hy + 2), P["skin"])
        draw_px(near_arm, hx, hy + 2, P["skin_sh"])
        draw_px(near_arm, hx - 1, hy + 1, P["skin_hi"])
    layers.append(near_arm)

    # 挎包
    if S.get("satchel"):
        bag = _l()
        draw_line(bag, [(25, 24 + oy), (27, 31 + oy)], P.get("sash", "#5c3a23"), width=2)
        draw_poly(bag, [(24, 31 + oy), (29, 30 + oy), (31, 34 + oy), (29, 37 + oy), (24, 37 + oy), (22, 34 + oy)], "#8a5a36")
        draw_poly(bag, [(24, 31 + oy), (29, 30 + oy), (30, 33 + oy), (23, 34 + oy)], "#b27c4f")
        draw_line(bag, [(23, 34 + oy), (30, 33 + oy)], "#5c3a23", width=1)
        draw_rect(bag, (25, 33 + oy, 26, 35 + oy), "#d9a441")
        # 药草从包里探出
        draw_line(bag, [(27, 31 + oy), (28, 28 + oy)], "#5f8f5a", width=1)
        draw_line(bag, [(25, 31 + oy), (24, 28 + oy)], "#7fb06f", width=1)
        layers.append(bag)

    # 围巾（若有）
    if S.get("scarf"):
        sc = _l()
        draw_poly(sc, [(20, 22 + oy), (28, 22 + oy), (31, 24 + oy), (29, 26 + oy), (20, 27 + oy), (18, 25 + oy)], S["scarf"])
        draw_line(sc, [(19, 26 + oy), (29, 25 + oy)], P["accent_dk"], width=1)
        draw_poly(sc, [(28, 22 + oy), (36, 22 + oy), (40, 25 + oy), (37, 28 + oy), (32, 26 + oy), (28, 26 + oy)], S["scarf"])
        draw_line(sc, [(34, 25 + oy), (38, 25 + oy)], P["accent_dk"], width=1)
        layers.append(sc)

    # 头部（侧脸）
    head = _l()
    draw_ellipse(head, (23, 14 + oy, 26, 19 + oy), P["skin_sh"])
    draw_poly(head, [(18, 10 + oy), (23, 10 + oy), (26, 12 + oy), (26, 18 + oy), (25, 21 + oy),
                     (22, 23 + oy), (18, 22 + oy), (16, 20 + oy), (16, 18 + oy), (15, 17 + oy),
                     (15, 16 + oy), (16, 15 + oy), (17, 14 + oy)], P["skin"])
    draw_line(head, [(18, 21 + oy), (22, 22 + oy), (25, 20 + oy)], P["skin_sh"], width=1)
    draw_px(head, 18, 19 + oy, P["blush"])
    # 眼睛
    draw_rect(head, (18, 16 + oy, 19, 18 + oy), "#33201f")
    draw_rect(head, (18, 17 + oy, 19, 18 + oy), "#5a3a2a")
    draw_px(head, 18, 16 + oy, "#fff6e3")
    draw_rect(head, (17, 14 + oy, 20, 14 + oy), S.get("beard_sh", P["hair_dk"]) if S.get("beard") == "#e9e3d7" else P["hair_dk"])
    if not S.get("beard"):
        draw_rect(head, (16, 20 + oy, 17, 20 + oy), "#a85a4e")
    # 头发（侧）
    hs = S.get("hair_style", "short")
    draw_poly(head, [(15, 13 + oy), (15, 9 + oy), (17, 6 + oy), (22, 4 + oy), (28, 4 + oy),
                     (32, 6 + oy), (34, 10 + oy), (34, 16 + oy), (33, 21 + oy), (30, 22 + oy),
                     (27, 20 + oy), (26, 17 + oy), (25, 13 + oy), (23, 11 + oy), (21, 11 + oy),
                     (20, 13 + oy), (19, 15 + oy), (18, 12 + oy), (17, 13 + oy)], P["hair"])
    draw_poly(head, [(31, 17 + oy), (35, 19 + oy), (32, 21 + oy), (33, 24 + oy), (29, 22 + oy)], P["hair"])
    draw_poly(head, [(31, 17 + oy), (33, 17 + oy), (32, 21 + oy)], P["hair_dk"])
    draw_line(head, [(16, 9 + oy), (19, 7 + oy), (23, 6 + oy)], P["hair_hi"], width=1)
    draw_line(head, [(17, 10 + oy), (20, 8 + oy)], P["hair_hi2"], width=1)
    draw_poly(head, [(28, 6 + oy), (33, 10 + oy), (33, 16 + oy), (31, 20 + oy), (29, 19 + oy),
                     (28, 14 + oy), (27, 10 + oy)], P["hair_dk"])
    layers.append(head)

    # 发髻 / 辫子 / 帽子 等（侧面）
    if hs == "bun":
        acc = _l()
        draw_ellipse(acc, (25, 1 + oy, 34, 8 + oy), P["hair"])
        draw_ellipse(acc, (27, 1 + oy, 32, 5 + oy), P["hair_hi"])
        draw_line(acc, [(27, 6 + oy), (33, 5 + oy)], P.get("trim", "#d9a441"), width=1)
        if S.get("hair_color_alt"):
            draw_line(acc, [(30, 2 + oy), (31, 7 + oy)], "#c9c2b8", width=1)
        layers.append(acc)
    elif hs == "twin_buns":
        acc = _l()
        draw_ellipse(acc, (22, 2 + oy, 29, 8 + oy), P["hair"])
        draw_ellipse(acc, (28, 8 + oy, 35, 14 + oy), P["hair"])
        draw_rect(acc, (25, 7 + oy, 27, 9 + oy), S.get("hair_ribbon", "#d96a4a"))
        layers.append(acc)
    elif hs == "topknot":
        acc = _l()
        draw_ellipse(acc, (24, 1 + oy, 31, 7 + oy), P["hair"])
        draw_ellipse(acc, (25, 1 + oy, 29, 4 + oy), P["hair_hi"])
        draw_rect(acc, (25, 5 + oy, 30, 6 + oy), P.get("trim", "#c9a45a"))
        layers.append(acc)
    elif hs == "braid":
        acc = _l()
        for k, yy in enumerate(range(14, 31, 3)):
            draw_ellipse(acc, (27 - (k % 3), yy + oy, 32 - (k % 3), yy + 4 + oy), P["hair"])
            draw_px(acc, 29 - (k % 3), yy + 1 + oy, P["hair_hi"])
        draw_rect(acc, (23, 30 + oy, 27, 31 + oy), S.get("hair_ribbon", P.get("trim", "#d9a441")))
        layers.append(acc)
    elif hs == "scholar_cap":
        acc = _l()
        draw_rect(acc, (18, 3 + oy, 30, 9 + oy), "#2c2f42")
        draw_rect(acc, (17, 8 + oy, 32, 10 + oy), "#1d2030")
        draw_rect(acc, (20, 3 + oy, 28, 3 + oy), "#4a506e")
        draw_rect(acc, (18, 9 + oy, 21, 13 + oy), "#2c2f42")
        layers.append(acc)
    if S.get("bandana"):
        acc = _l()
        draw_rect(acc, (16, 9 + oy, 32, 12 + oy), S["bandana"])
        draw_rect(acc, (17, 10 + oy, 25, 10 + oy), "#d06a52")
        draw_poly(acc, [(31, 10 + oy), (36, 9 + oy), (36, 12 + oy), (31, 12 + oy)], S["bandana"])
        layers.append(acc)
    if S.get("hat") == "straw":
        acc = _l()
        draw_ellipse(acc, (9, 7 + oy, 37, 14 + oy), "#c9a35a")
        draw_ellipse(acc, (15, 3 + oy, 33, 13 + oy), "#dcb96f")
        draw_ellipse(acc, (17, 4 + oy, 31, 11 + oy), "#e8cc88")
        draw_rect(acc, (16, 9 + oy, 32, 10 + oy), "#8f5a36")
        draw_line(acc, [(10, 11 + oy), (34, 11 + oy)], "#a17f43", width=1)
        draw_line(acc, [(18, 5 + oy), (25, 4 + oy)], "#f3e0a8", width=1)
        layers.append(acc)

    # 胡须（侧脸）
    if S.get("beard"):
        b = _l()
        bc, bs = S["beard"], S["beard_sh"]
        draw_poly(b, [(16, 20 + oy), (23, 21 + oy), (24, 25 + oy), (21, 29 + oy), (17, 27 + oy),
                      (15, 23 + oy)], bc)
        draw_poly(b, [(21, 23 + oy), (24, 24 + oy), (21, 29 + oy)], bs)
        draw_rect(b, (15, 20 + oy, 18, 20 + oy), bc)
        draw_px(b, 15, 21 + oy, bc)
        draw_px(b, 17, 22 + oy, "#ffffff")
        layers.append(b)

    # 道具（侧）
    if S.get("staff"):
        st = _l()
        draw_line(st, [(13, 15 + oy), (13, 44)], "#6b4428", width=2)
        draw_line(st, [(14, 18 + oy), (14, 42)], "#8f623e", width=1)
        draw_ellipse(st, (11, 12 + oy, 15, 17 + oy), "#d9a441")
        draw_ellipse(st, (12, 13 + oy, 14, 16 + oy), "#f5d07a")
        layers.append(st)
    if S.get("book"):
        bk = _l()
        draw_poly(bk, [(13, 29 + oy), (19, 28 + oy), (20, 35 + oy), (14, 36 + oy)], "#efe3c8")
        draw_poly(bk, [(19, 28 + oy), (22, 30 + oy), (22, 36 + oy), (20, 35 + oy)], "#c9b896")
        draw_line(bk, [(15, 31 + oy), (18, 30 + oy)], "#8a7b62", width=1)
        draw_line(bk, [(15, 33 + oy), (18, 32 + oy)], "#8a7b62", width=1)
        layers.append(bk)

    frame = _l()
    for l in layers:
        frame = composite(frame, l)
    return apply_outline(frame, OUTLINE)


def build_sheet(spec):
    S = spec["style"]
    P = dict(spec["pal"])
    for k, v in S.items():
        if k in ("apron", "apron_dk", "beard", "beard_sh", "hair_ribbon", "scarf", "bandana", "shawl"):
            P[k] = v
    for k, fb in (("hair_hi2", "hair_hi"), ("top_hi2", "top_hi"), ("shoes_hi", "shoes"),
                  ("accent", "top_hi"), ("accent_dk", "top_dk"), ("trim", "top_hi")):
        P.setdefault(k, P.get(fb, "#d9a441"))
    child = S.get("child", False)
    cols, rows = 4, 4
    sheet = Image.new("RGBA", (cols * FRAME, rows * FRAME), (0, 0, 0, 0))
    for row, direction in enumerate(("down", "left", "right", "up")):
        for col in range(cols):
            if direction == "down":
                f = draw_front(P, S, col)
            elif direction == "up":
                f = draw_back(P, S, col)
            elif direction == "left":
                f = draw_side_left(P, S, col)
            else:
                f = draw_side_left(P, S, col).transpose(Image.Transpose.FLIP_LEFT_RIGHT)
            if child:
                # 儿童体型：按 0.86 等比缩小，底部对齐
                nf = _l()
                small = f.resize((int(FRAME * 0.86), int(FRAME * 0.86)), Image.NEAREST)
                nf.alpha_composite(small, ((FRAME - small.width) // 2, FRAME - small.height))
                f = nf
            sheet.alpha_composite(f, (col * FRAME, row * FRAME))
    return sheet


def generate():
    manifest = load_manifest()
    prev_dir = Path(__file__).resolve().parent / "_preview"
    prev_dir.mkdir(exist_ok=True)
    for key, spec in NPCS.items():
        sheet = build_sheet(spec)
        path = GEN_DIR / f"npc_{key}.png"
        sheet.save(path)
        register_sheet(manifest, f"npc_{key}", path, FRAME, FRAME, 4, 4,
                       directions=["down", "left", "right", "up"], fps=6,
                       name=spec["name"], role=spec["role"], kind="npc")
        print(f"[npc] {key} {spec['name']} -> {path.name}")
    save_manifest(manifest)

    # 单张总览图（仅开发预览）
    keys = list(NPCS.keys())
    overview = Image.new("RGBA", (FRAME * 4 * 2, FRAME * 4 * len(keys)), (34, 44, 46, 255))
    for idx, key in enumerate(keys):
        sheet = Image.open(GEN_DIR / f"npc_{key}.png").convert("RGBA")
        overview.alpha_composite(sheet, (0, idx * FRAME * 4))
    overview = overview.resize((overview.width * 2, overview.height * 2), Image.NEAREST)
    overview.convert("RGB").save(prev_dir / "npcs_overview.png")


if __name__ == "__main__":
    generate()
