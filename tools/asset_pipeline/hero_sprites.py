"""主角「洛伊」四方像素精灵生成器（48×48，跑步 6 帧 / 待机 4 帧）。

输出：
  public/assets/generated/hero_run.png   (6 cols × 4 rows: down, left, right, up)
  public/assets/generated/hero_idle.png  (4 cols × 4 rows: down, left, right, up)
并登记到 manifest.json。
"""
from __future__ import annotations

import math
from pathlib import Path

import numpy as np
from PIL import Image

from pixlib import (GEN_DIR, load_manifest, save_manifest, register_sheet, apply_outline,
                    new_layer, layer_from_pixels, draw_poly, draw_rect, draw_ellipse,
                    draw_line, draw_px, composite, upscale_preview, silhouette_mask)

FRAME = 48

HERO_PALETTE = {
    "outline": "#1b1420",
    "skin": "#f1c79d", "skin_sh": "#d0956e", "skin_hi": "#ffe2bb", "blush": "#e38f73",
    "hair": "#3a2a2e", "hair_dk": "#271a21", "hair_hi": "#5c3f3d", "hair_hi2": "#80594a",
    "eye": "#e6a53d", "eye_dk": "#33201f", "eye_hi": "#fff6e3",
    "scarf": "#efe1c2", "scarf_sh": "#c7ae89", "scarf_hi": "#fff6e3",
    "coat": "#1e5560", "coat_dk": "#133943", "coat_hi": "#2f7782", "coat_hi2": "#4b979d",
    "trim": "#d9a441", "trim_dk": "#a3702a", "trim_hi": "#f5d07a",
    "leather": "#8a5a36", "leather_dk": "#5c3a23", "leather_hi": "#b27c4f",
    "pants": "#2b3246", "pants_dk": "#1e2333", "pants_hi": "#3e4862",
    "boot": "#6c4630", "boot_dk": "#452c20", "boot_hi": "#8f6143",
    "scabbard": "#262b3a", "scabbard_hi": "#3c4459",
    "grip": "#5a3a5f", "grip_dk": "#3c2542",
    "metal": "#d7d0bf", "metal_dk": "#8e8779",
}


def _class_layer():
    return new_layer(FRAME, FRAME)


# ============================================================================
# 腿部（正面 / 背面）
# ============================================================================

def front_legs(P, lift_l, lift_r, back=False):
    img = _class_layer()
    for side, lift in ((-1, lift_l), (1, lift_r)):
        x0 = 19 if side < 0 else 26
        bottom = 44 - lift
        # 裤子
        draw_rect(img, (x0, 35, x0 + 3, bottom - 4), P["pants"])
        inner = x0 + 3 if side < 0 else x0
        outer = x0 if side < 0 else x0 + 3
        draw_rect(img, (inner, 35, inner, bottom - 4), P["pants_dk"])
        draw_rect(img, (outer, 36, outer, 39), P["pants_hi"])
        # 靴子
        draw_rect(img, (x0, bottom - 4, x0 + 3, bottom), P["boot"] if not back else P["boot_dk"])
        draw_rect(img, (x0, bottom, x0 + 3, bottom), P["boot_dk"])
        if not back:
            draw_px(img, x0 + 1, bottom - 3, P["boot_hi"])
            draw_px(img, x0 + (2 if side < 0 else 1), bottom - 3, P["boot_hi"])
        else:
            draw_px(img, x0 + 1, bottom - 3, P["boot"])
        # 裤脚阴影
        draw_rect(img, (x0, bottom - 4, x0 + 3, bottom - 4), P["pants_dk"])
    return img


def side_leg(P, dx, lift, near, top_y):
    img = _class_layer()
    hx = 24 + dx
    foot = 44 - lift
    pants = P["pants"] if near else P["pants_dk"]
    phi = P["pants_hi"] if near else P["pants"]
    boot = P["boot"] if near else P["boot_dk"]
    draw_rect(img, (hx - 2, top_y, hx + 1, foot - 4), pants)
    draw_rect(img, (hx - 1, top_y + 1, hx - 1, min(top_y + 3, foot - 5)), phi)
    draw_rect(img, (hx + 1, top_y, hx + 1, foot - 4), P["pants_dk"])
    # 靴子（鞋尖朝左）
    draw_rect(img, (hx - 3, foot - 4, hx + 2, foot), boot)
    draw_rect(img, (hx - 3, foot, hx + 2, foot), P["boot_dk"])
    if near:
        draw_rect(img, (hx - 2, foot - 3, hx - 1, foot - 3), P["boot_hi"])
        draw_px(img, hx, foot - 3, P["boot_hi"])
        draw_rect(img, (hx - 2, foot - 4, hx + 1, foot - 4), P["boot_dk"])
    else:
        draw_rect(img, (hx - 2, foot - 4, hx + 1, foot - 4), P["pants_dk"])
    return img


# ============================================================================
# 正面（朝下）
# ============================================================================

def draw_front(P, i, running, idle_i=0):
    if running:
        p = i / 6 * math.tau
        lifts_l = [0, 0, 0, 0, 2, 1][i]
        lifts_r = [0, 2, 1, 0, 0, 0][i]
        bob = [0, -1, -1, 0, -1, -1][i]
        arm_l = [0, 1, 1, 0, -1, -1][i]
        arm_r = [0, -1, -1, 0, 1, 1][i]
        tail = round(1.8 * math.sin(p + 0.9))
        tail_y = round(1.4 * math.sin(p * 2 + 0.4))
        hem = round(0.8 * math.sin(p))
    else:
        lifts_l = lifts_r = 0
        bob = [0, 0, -1, 0][idle_i]
        arm_l = arm_r = 0
        p = idle_i / 4 * math.tau
        tail = round(1.0 * math.sin(p + 0.4))
        tail_y = round(0.8 * math.sin(p))
        hem = 0

    oy = bob
    layers = []
    layers.append(front_legs(P, lifts_l, lifts_r))

    # ---- 背后武器（剑柄从左肩探出）----
    behind = _class_layer()
    draw_line(behind, [(16, 24 + oy), (12, 12 + oy)], P["scabbard"], width=3)
    draw_line(behind, [(17, 25 + oy), (14, 17 + oy)], P["scabbard_hi"], width=1)
    draw_line(behind, [(12, 13 + oy), (15, 15 + oy)], P["grip"], width=3)
    draw_rect(behind, (10, 10 + oy, 12, 10 + oy), P["trim"])
    draw_rect(behind, (11, 9 + oy, 13, 10 + oy), P["trim_hi"])
    draw_rect(behind, (12, 11 + oy, 12, 11 + oy), P["trim_dk"])
    draw_line(behind, [(11, 17 + oy), (17, 19 + oy)], P["trim"], width=2)
    draw_px(behind, 12, 18 + oy, P["trim_hi"])
    layers.append(behind)

    # ---- 外套下摆（两侧）----
    tails = _class_layer()
    draw_poly(tails, [(16, 32 + oy), (20, 34 + oy), (19 + hem, 39 + oy), (14 + hem, 38 + oy)], P["coat_dk"])
    draw_poly(tails, [(31, 32 + oy), (27, 34 + oy), (28 + hem, 39 + oy), (33 + hem, 38 + oy)], P["coat_dk"])
    draw_line(tails, [(15 + hem, 38 + oy), (19 + hem, 39 + oy)], P["trim"], width=1)
    draw_line(tails, [(28 + hem, 39 + oy), (32 + hem, 38 + oy)], P["trim"], width=1)
    layers.append(tails)

    # ---- 躯干 ----
    torso = _class_layer()
    draw_poly(torso, [(18, 24 + oy), (29, 24 + oy), (31, 27 + oy), (31, 33 + oy), (30, 35 + oy),
                      (17, 35 + oy), (16, 33 + oy), (16, 27 + oy)], P["coat"])
    # 两侧明暗
    draw_rect(torso, (29, 26 + oy, 30, 33 + oy), P["coat_dk"])
    draw_px(torso, 31, 29 + oy, P["coat_dk"])
    draw_rect(torso, (17, 26 + oy, 17, 32 + oy), P["coat_hi"])
    draw_px(torso, 18, 25 + oy, P["coat_hi2"])
    # 内衬 V 领
    draw_poly(torso, [(21, 24 + oy), (26, 24 + oy), (24, 29 + oy)], P["scarf"])
    draw_line(torso, [(24, 25 + oy), (24, 29 + oy)], P["scarf_sh"], width=1)
    # 翻领
    draw_poly(torso, [(18, 24 + oy), (21, 24 + oy), (24, 30 + oy), (22, 33 + oy), (18, 31 + oy)], P["coat_hi"])
    draw_poly(torso, [(29, 24 + oy), (26, 24 + oy), (24, 30 + oy), (26, 33 + oy), (30, 31 + oy)], P["coat_dk"])
    draw_line(torso, [(21, 25 + oy), (23, 29 + oy), (22, 32 + oy)], P["coat_hi2"], width=1)
    draw_line(torso, [(27, 25 + oy), (25, 29 + oy), (26, 32 + oy)], P["coat"], width=1)
    # 金色滚边与纽扣
    draw_px(torso, 22, 33 + oy, P["trim"])
    draw_px(torso, 26, 33 + oy, P["trim"])
    for by in (29, 31):
        draw_px(torso, 24, by + oy, P["trim_hi"])
        draw_px(torso, 24, by + 1 + oy, P["trim_dk"])
    # 腰带
    draw_rect(torso, (17, 33 + oy, 30, 35 + oy), P["leather_dk"])
    draw_rect(torso, (17, 33 + oy, 30, 33 + oy), P["leather"])
    draw_rect(torso, (22, 33 + oy, 26, 35 + oy), P["trim"])
    draw_px(torso, 23, 33 + oy, P["trim_hi"])
    draw_px(torso, 25, 34 + oy, P["trim_dk"])
    draw_rect(torso, (24, 34 + oy, 24, 34 + oy), P["leather_dk"])
    layers.append(torso)

    # ---- 挎包（主角左腰，画面右侧）----
    bag = _class_layer()
    # 斜挎带
    draw_line(bag, [(19, 24 + oy), (31, 32 + oy)], P["leather_dk"], width=2)
    draw_line(bag, [(20, 24 + oy), (29, 30 + oy)], P["leather"], width=1)
    # 包体
    draw_poly(bag, [(30, 31 + oy), (35, 32 + oy), (36, 36 + oy), (32, 37 + oy), (29, 35 + oy)], P["leather"])
    draw_poly(bag, [(30, 31 + oy), (35, 32 + oy), (35, 34 + oy), (30, 34 + oy)], P["leather_hi"])
    draw_line(bag, [(30, 34 + oy), (35, 34 + oy)], P["leather_dk"], width=1)
    draw_rect(bag, (32, 34 + oy, 33, 35 + oy), P["trim"])
    draw_px(bag, 32, 34 + oy, P["trim_hi"])
    draw_px(bag, 33, 37 + oy, P["leather_dk"])
    draw_px(bag, 34, 36 + oy, P["leather_dk"])
    layers.append(bag)

    # ---- 围巾（主环 + 飘带）----
    scarf = _class_layer()
    # 飘带在身后
    draw_poly(scarf, [(29, 24 + oy), (35 + tail, 23 + oy), (38 + tail, 26 + oy + tail_y),
                      (37 + tail, 29 + oy + tail_y), (33 + tail, 27 + oy + tail_y), (29, 27 + oy)], P["scarf"])
    draw_poly(scarf, [(33 + tail, 27 + oy + tail_y), (37 + tail, 29 + oy + tail_y),
                      (37 + tail, 29 + oy + tail_y + 1), (33 + tail, 28 + oy + tail_y)], P["scarf_sh"])
    draw_px(scarf, 30, 26 + oy, P["scarf_sh"])
    # 主环
    draw_poly(scarf, [(16, 21 + oy), (31, 21 + oy), (33, 23 + oy), (32, 26 + oy), (15, 26 + oy),
                      (14, 23 + oy)], P["scarf"])
    draw_rect(scarf, (16, 25 + oy, 31, 26 + oy), P["scarf_sh"])
    draw_rect(scarf, (30, 23 + oy, 32, 25 + oy), P["scarf_sh"])
    draw_rect(scarf, (17, 22 + oy, 21, 22 + oy), P["scarf_hi"])
    draw_px(scarf, 16, 23 + oy, P["scarf_hi"])
    draw_line(scarf, [(21, 24 + oy), (22, 25 + oy)], P["scarf_sh"], width=1)
    draw_line(scarf, [(27, 23 + oy), (28, 25 + oy)], P["scarf_sh"], width=1)
    layers.append(scarf)

    # ---- 头部 ----
    head = _class_layer()
    # 耳朵
    draw_rect(head, (15, 16 + oy, 16, 18 + oy), P["skin_sh"])
    draw_rect(head, (31, 16 + oy, 32, 18 + oy), P["skin_sh"])
    # 脸
    draw_poly(head, [(18, 10 + oy), (29, 10 + oy), (31, 13 + oy), (31, 19 + oy), (30, 21 + oy),
                     (28, 23 + oy), (19, 23 + oy), (17, 21 + oy), (16, 19 + oy), (16, 13 + oy)], P["skin"])
    # 脸部阴影与高光
    draw_rect(head, (28, 20 + oy, 29, 22 + oy), P["skin_sh"])
    draw_px(head, 30, 20 + oy, P["skin_sh"])
    draw_rect(head, (18, 19 + oy, 19, 20 + oy), P["skin_hi"])
    # 腮红
    draw_px(head, 18, 19 + oy, P["blush"])
    draw_px(head, 29, 19 + oy, P["blush"])
    # 眼睛
    for ex in (20, 27):
        draw_rect(head, (ex, 16 + oy, ex + 1, 18 + oy), P["eye_dk"])
        draw_rect(head, (ex, 17 + oy, ex + 1, 17 + oy), P["eye"])
        draw_px(head, ex, 16 + oy, P["eye_hi"])
        draw_px(head, ex + 1, 18 + oy, "#b97a2d")
    # 眉毛
    draw_rect(head, (19, 14 + oy, 21, 14 + oy), P["hair"])
    draw_rect(head, (27, 14 + oy, 29, 14 + oy), P["hair"])
    draw_px(head, 20, 13 + oy, P["hair"])
    draw_px(head, 28, 13 + oy, P["hair"])
    # 鼻子与嘴
    draw_px(head, 24, 19 + oy, P["skin_sh"])
    draw_rect(head, (23, 21 + oy, 25, 21 + oy), "#a85a4e")
    draw_px(head, 24, 22 + oy, P["skin_sh"])
    # 头发（后层 + 前刘海）
    draw_poly(head, [(15, 15 + oy), (15, 9 + oy), (17, 6 + oy), (21, 4 + oy), (27, 4 + oy),
                     (31, 6 + oy), (33, 9 + oy), (33, 15 + oy), (32, 18 + oy), (31, 14 + oy),
                     (30, 17 + oy), (29, 12 + oy), (28, 15 + oy), (26, 12 + oy), (25, 15 + oy),
                     (23, 12 + oy), (22, 15 + oy), (20, 12 + oy), (19, 15 + oy), (17, 13 + oy),
                     (16, 18 + oy)], P["hair"])
    # 头顶发簇
    draw_poly(head, [(20, 5 + oy), (22, 2 + oy), (24, 5 + oy)], P["hair"])
    draw_poly(head, [(25, 5 + oy), (28, 3 + oy), (29, 6 + oy)], P["hair"])
    draw_px(head, 23, 4 + oy, P["hair_hi"])
    # 发丝阴影与高光
    draw_line(head, [(17, 9 + oy), (19, 7 + oy), (23, 6 + oy)], P["hair_dk"], width=1)
    draw_line(head, [(26, 7 + oy), (30, 8 + oy), (32, 11 + oy)], P["hair_dk"], width=1)
    draw_line(head, [(19, 8 + oy), (22, 7 + oy)], P["hair_hi"], width=1)
    draw_px(head, 18, 9 + oy, P["hair_hi2"])
    draw_px(head, 21, 7 + oy, P["hair_hi2"])
    draw_px(head, 26, 8 + oy, P["hair_hi"])
    draw_line(head, [(19, 11 + oy), (19, 14 + oy)], P["hair_hi"], width=1)
    draw_px(head, 28, 9 + oy, P["hair_dk"])
    # 鬓角
    draw_rect(head, (15, 14 + oy, 16, 18 + oy), P["hair"])
    draw_rect(head, (31, 14 + oy, 32, 18 + oy), P["hair"])
    draw_px(head, 15, 19 + oy, P["hair_dk"])
    layers.append(head)

    # ---- 手臂（在身体和包之前）----
    arms = _class_layer()
    # 左臂（画面左，受光）
    ayl = 25 + oy + arm_l
    draw_ellipse(arms, (13, ayl - 1, 18, ayl + 4), P["coat_hi"])
    draw_rect(arms, (14, ayl + 2, 17, ayl + 7), P["coat_hi"])
    draw_rect(arms, (17, ayl + 2, 17, ayl + 7), P["coat"])
    draw_rect(arms, (15, ayl + 2, 15, ayl + 5), P["coat_hi2"])
    draw_rect(arms, (14, ayl + 7, 17, ayl + 8), P["trim"])
    draw_px(arms, 15, ayl + 7, P["trim_hi"])
    draw_rect(arms, (15, ayl + 9, 16, ayl + 10), P["skin"])
    draw_px(arms, 15, ayl + 10, P["skin_sh"])
    # 右臂（画面右，背光）
    ayr = 25 + oy + arm_r
    draw_ellipse(arms, (30, ayr - 1, 35, ayr + 4), P["coat"])
    draw_rect(arms, (31, ayr + 2, 34, ayr + 7), P["coat"])
    draw_rect(arms, (33, ayr + 2, 34, ayr + 7), P["coat_dk"])
    draw_px(arms, 31, ayr + 2, P["coat_hi"])
    draw_rect(arms, (31, ayr + 7, 34, ayr + 8), P["trim"])
    draw_px(arms, 32, ayr + 8, P["trim_dk"])
    draw_rect(arms, (32, ayr + 9, 33, ayr + 10), P["skin_sh"])
    draw_px(arms, 32, ayr + 9, P["skin"])
    layers.append(arms)

    frame = _class_layer()
    for l in layers:
        frame = composite(frame, l)
    return apply_outline(frame, P["outline"])


# ============================================================================
# 背面（朝上）
# ============================================================================

def draw_back(P, i, running, idle_i=0):
    if running:
        p = i / 6 * math.tau
        lifts_l = [0, 0, 0, 0, 2, 1][i]
        lifts_r = [0, 2, 1, 0, 0, 0][i]
        bob = [0, -1, -1, 0, -1, -1][i]
        arm_l = [0, 1, 1, 0, -1, -1][i]
        arm_r = [0, -1, -1, 0, 1, 1][i]
        tail = round(2.0 * math.sin(p + 0.5))
        tail_y = round(1.6 * math.sin(p * 2 + 0.3))
        hem = round(0.8 * math.sin(p + 0.4))
    else:
        lifts_l = lifts_r = 0
        bob = [0, 0, -1, 0][idle_i]
        arm_l = arm_r = 0
        p = idle_i / 4 * math.tau
        tail = round(1.0 * math.sin(p + 0.3))
        tail_y = round(0.8 * math.sin(p))
        hem = 0

    oy = bob
    layers = []
    layers.append(front_legs(P, lifts_l, lifts_r, back=True))

    # ---- 外套后摆 ----
    tails = _class_layer()
    draw_poly(tails, [(16, 31 + oy), (31, 31 + oy), (32 + hem, 39 + oy), (25, 40 + oy),
                      (24, 36 + oy), (23, 40 + oy), (15 + hem, 39 + oy)], P["coat"])
    draw_poly(tails, [(27, 32 + oy), (31, 31 + oy), (32 + hem, 39 + oy), (25, 40 + oy)], P["coat_dk"])
    draw_rect(tails, (22, 33 + oy, 22, 40 + oy), P["coat_dk"])
    draw_line(tails, [(16 + hem, 38 + oy), (23, 39 + oy)], P["trim"], width=1)
    draw_line(tails, [(25, 39 + oy), (31 + hem, 38 + oy)], P["trim"], width=1)
    draw_px(tails, 15 + hem, 39 + oy, P["trim_dk"])
    draw_px(tails, 32 + hem, 39 + oy, P["trim_dk"])
    layers.append(tails)

    # ---- 躯干（背面）----
    torso = _class_layer()
    draw_poly(torso, [(18, 24 + oy), (29, 24 + oy), (31, 27 + oy), (31, 33 + oy), (30, 35 + oy),
                      (17, 35 + oy), (16, 33 + oy), (16, 27 + oy)], P["coat"])
    # 背部明暗
    draw_rect(torso, (16, 26 + oy, 17, 33 + oy), P["coat_hi"])
    draw_rect(torso, (29, 26 + oy, 30, 33 + oy), P["coat_dk"])
    draw_px(torso, 18, 25 + oy, P["coat_hi2"])
    draw_px(torso, 19, 25 + oy, P["coat_hi2"])
    draw_line(torso, [(24, 25 + oy), (24, 33 + oy)], P["coat_dk"], width=1)
    # 肩部育克
    draw_line(torso, [(18, 27 + oy), (29, 27 + oy)], P["coat_dk"], width=1)
    draw_line(torso, [(19, 28 + oy), (23, 28 + oy)], P["coat_hi"], width=1)
    # 腰带
    draw_rect(torso, (17, 33 + oy, 30, 35 + oy), P["leather_dk"])
    draw_rect(torso, (17, 33 + oy, 30, 33 + oy), P["leather"])
    draw_px(torso, 18, 34 + oy, P["leather_hi"])
    layers.append(torso)

    # ---- 背负的长剑与挎包 ----
    gear = _class_layer()
    # 剑鞘：从画面右上斜向左下
    draw_line(gear, [(30, 23 + oy), (18, 38 + oy)], P["scabbard"], width=3)
    draw_line(gear, [(30, 23 + oy), (19, 37 + oy)], P["scabbard_hi"], width=1)
    # 鞘尾金饰
    draw_poly(gear, [(17, 37 + oy), (19, 39 + oy), (16, 41 + oy), (15, 38 + oy)], P["trim"])
    draw_px(gear, 17, 38 + oy, P["trim_hi"])
    draw_line(gear, [(26, 28 + oy), (24, 31 + oy)], P["trim"], width=2)
    # 护手
    draw_line(gear, [(27, 21 + oy), (34, 24 + oy)], P["trim"], width=2)
    draw_px(gear, 28, 21 + oy, P["trim_hi"])
    draw_px(gear, 33, 24 + oy, P["trim_dk"])
    draw_px(gear, 34, 23 + oy, P["trim_dk"])
    # 剑柄
    draw_line(gear, [(31, 21 + oy), (35, 14 + oy)], P["grip"], width=3)
    draw_px(gear, 32, 19 + oy, P["grip_dk"])
    draw_px(gear, 33, 17 + oy, P["grip_dk"])
    draw_line(gear, [(32, 18 + oy), (34, 15 + oy)], "#7b5a80", width=1)
    draw_rect(gear, (34, 12 + oy, 37, 14 + oy), P["trim"])
    draw_px(gear, 35, 12 + oy, P["trim_hi"])
    draw_px(gear, 37, 14 + oy, P["trim_dk"])
    # 挎包背带（另一条对角线）
    draw_line(gear, [(28, 24 + oy), (17, 32 + oy)], P["leather_dk"], width=2)
    draw_line(gear, [(27, 24 + oy), (18, 31 + oy)], P["leather"], width=1)
    # 挎包（画面左腰）
    draw_poly(gear, [(12, 32 + oy), (17, 31 + oy), (19, 35 + oy), (17, 38 + oy), (12, 37 + oy), (11, 34 + oy)], P["leather"])
    draw_poly(gear, [(12, 32 + oy), (17, 31 + oy), (19, 34 + oy), (12, 35 + oy)], P["leather_hi"])
    draw_line(gear, [(12, 35 + oy), (19, 34 + oy)], P["leather_dk"], width=1)
    draw_rect(gear, (14, 35 + oy, 15, 36 + oy), P["trim"])
    draw_px(gear, 14, 35 + oy, P["trim_hi"])
    draw_line(gear, [(13, 37 + oy), (17, 38 + oy)], P["leather_dk"], width=1)
    layers.append(gear)

    # ---- 围巾 ----
    scarf = _class_layer()
    # 飘带甩向画面左侧
    draw_poly(scarf, [(17, 23 + oy), (11 - tail, 22 + oy - tail_y), (7 - tail, 25 + oy),
                      (9 - tail, 29 + oy + tail_y), (13 - tail, 27 + oy + tail_y), (17, 27 + oy)], P["scarf"])
    draw_poly(scarf, [(9 - tail, 29 + oy + tail_y), (7 - tail, 25 + oy), (6 - tail, 26 + oy),
                      (8 - tail, 30 + oy + tail_y)], P["scarf_sh"])
    draw_px(scarf, 14 - tail, 25 + oy, P["scarf_sh"])
    # 主环
    draw_poly(scarf, [(16, 21 + oy), (31, 21 + oy), (33, 23 + oy), (32, 26 + oy), (15, 26 + oy),
                      (14, 23 + oy)], P["scarf"])
    draw_rect(scarf, (16, 25 + oy, 31, 26 + oy), P["scarf_sh"])
    draw_rect(scarf, (30, 23 + oy, 32, 25 + oy), P["scarf_sh"])
    draw_rect(scarf, (17, 22 + oy, 22, 22 + oy), P["scarf_hi"])
    draw_line(scarf, [(23, 23 + oy), (24, 25 + oy)], P["scarf_sh"], width=1)
    draw_line(scarf, [(27, 23 + oy), (27, 25 + oy)], P["scarf_sh"], width=1)
    layers.append(scarf)

    # ---- 后脑勺头发 ----
    head = _class_layer()
    # 耳朵（背面只露一点）
    draw_rect(head, (14, 15 + oy, 15, 18 + oy), P["skin_sh"])
    draw_rect(head, (32, 15 + oy, 33, 18 + oy), P["skin_sh"])
    # 脖颈
    draw_rect(head, (21, 21 + oy, 26, 23 + oy), P["skin_sh"])
    # 头发主体
    draw_poly(head, [(14, 16 + oy), (14, 9 + oy), (16, 6 + oy), (20, 4 + oy), (27, 4 + oy),
                     (31, 6 + oy), (33, 9 + oy), (33, 16 + oy), (32, 20 + oy), (30, 18 + oy),
                     (29, 22 + oy), (27, 19 + oy), (25, 22 + oy), (23, 19 + oy), (21, 22 + oy),
                     (19, 19 + oy), (17, 21 + oy), (15, 19 + oy)], P["hair"])
    # 发簇
    draw_poly(head, [(19, 5 + oy), (22, 2 + oy), (24, 5 + oy)], P["hair"])
    draw_poly(head, [(25, 5 + oy), (29, 3 + oy), (30, 6 + oy)], P["hair"])
    # 暗部与高光
    draw_poly(head, [(26, 7 + oy), (31, 10 + oy), (32, 16 + oy), (29, 19 + oy), (28, 13 + oy)], P["hair_dk"])
    draw_line(head, [(16, 12 + oy), (18, 8 + oy), (23, 6 + oy)], P["hair_hi"], width=2)
    draw_line(head, [(17, 13 + oy), (19, 10 + oy)], P["hair_hi2"], width=1)
    draw_px(head, 22, 6 + oy, P["hair_hi2"])
    draw_px(head, 25, 7 + oy, P["hair_hi"])
    draw_line(head, [(20, 16 + oy), (22, 18 + oy)], P["hair_dk"], width=1)
    draw_line(head, [(26, 15 + oy), (27, 19 + oy)], P["hair_dk"], width=1)
    layers.append(head)

    # ---- 手臂 ----
    arms = _class_layer()
    ayl = 25 + oy + arm_l
    draw_ellipse(arms, (13, ayl - 1, 18, ayl + 4), P["coat_hi"])
    draw_rect(arms, (14, ayl + 2, 17, ayl + 7), P["coat_hi"])
    draw_rect(arms, (17, ayl + 2, 17, ayl + 7), P["coat"])
    draw_rect(arms, (15, ayl + 2, 15, ayl + 5), P["coat_hi2"])
    draw_rect(arms, (14, ayl + 7, 17, ayl + 8), P["trim"])
    draw_px(arms, 15, ayl + 7, P["trim_hi"])
    draw_rect(arms, (15, ayl + 9, 16, ayl + 10), P["skin"])
    draw_px(arms, 15, ayl + 10, P["skin_sh"])
    ayr = 25 + oy + arm_r
    draw_ellipse(arms, (30, ayr - 1, 35, ayr + 4), P["coat"])
    draw_rect(arms, (31, ayr + 2, 34, ayr + 7), P["coat"])
    draw_rect(arms, (33, ayr + 2, 34, ayr + 7), P["coat_dk"])
    draw_px(arms, 31, ayr + 2, P["coat_hi"])
    draw_rect(arms, (31, ayr + 7, 34, ayr + 8), P["trim"])
    draw_px(arms, 32, ayr + 8, P["trim_dk"])
    draw_rect(arms, (32, ayr + 9, 33, ayr + 10), P["skin_sh"])
    draw_px(arms, 32, ayr + 9, P["skin"])
    layers.append(arms)

    frame = _class_layer()
    for l in layers:
        frame = composite(frame, l)
    return apply_outline(frame, P["outline"])


# ============================================================================
# 侧面（朝左；朝右由水平镜像得到）
# ============================================================================

def draw_side_left(P, i, running, idle_i=0):
    if running:
        p = i / 6 * math.tau
        stride = [1.0, 0.5, -0.5, -1.0, -0.5, 0.5][i]
        lift_a = [0, 0, 0, 0, 2, 1][i]
        lift_b = [0, 2, 1, 0, 0, 0][i]
        bob = [0, -1, -1, 0, -1, -1][i]
        arm_a = stride
        arm_b = stride
        tail = round(2.6 * math.sin(p + 0.7))
        tail_y = round(1.8 * math.sin(p * 2 + 0.2))
        hem = round(1.2 * math.sin(p + 0.6))
    else:
        stride = 0.0
        lift_a = lift_b = 0
        bob = [0, 0, -1, 0][idle_i]
        arm_a = arm_b = round(0.18 * math.sin(idle_i / 4 * math.tau))
        p = idle_i / 4 * math.tau
        tail = round(1.2 * math.sin(p + 0.5))
        tail_y = round(1.0 * math.sin(p))
        hem = round(0.5 * math.sin(p))

    oy = bob
    dx_a = -round(3.3 * stride)
    dx_b = round(3.3 * stride) + 1
    dx_near = round(3.4 * arm_a)
    dx_far = -round(3.0 * arm_b)
    top_y = 34 + oy

    layers = []

    # ---- 围巾飘带（身后）----
    scarf_tail = _class_layer()
    draw_poly(scarf_tail, [(27, 22 + oy), (32 + tail, 20 + oy + tail_y), (37 + tail, 22 + oy + tail_y),
                           (39 + tail, 26 + oy + tail_y), (35 + tail, 26 + oy + tail_y + 1),
                           (32 + tail, 25 + oy + tail_y), (28, 26 + oy)], P["scarf"])
    draw_line(scarf_tail, [(33 + tail, 24 + oy + tail_y), (37 + tail, 24 + oy + tail_y),
                           (39 + tail, 26 + oy + tail_y)], P["scarf_sh"], width=1)
    draw_line(scarf_tail, [(31 + tail, 22 + oy + tail_y), (35 + tail, 23 + oy + tail_y)], P["scarf_hi"], width=1)
    layers.append(scarf_tail)

    # ---- 背负长剑（先画，被躯干遮住中段）----
    sword = _class_layer()
    draw_line(sword, [(33, 22 + oy), (19, 37 + oy)], P["scabbard"], width=3)
    draw_line(sword, [(32, 22 + oy), (20, 36 + oy)], P["scabbard_hi"], width=1)
    draw_poly(sword, [(18, 36 + oy), (20, 38 + oy), (17, 40 + oy), (16, 37 + oy)], P["trim"])
    draw_px(sword, 18, 37 + oy, P["trim_hi"])
    # 护手与剑柄（越过后背右上方）
    draw_line(sword, [(30, 23 + oy), (35, 21 + oy)], P["trim"], width=2)
    draw_px(sword, 31, 22 + oy, P["trim_hi"])
    draw_line(sword, [(33, 21 + oy), (36, 13 + oy)], P["grip"], width=3)
    draw_px(sword, 35, 16 + oy, P["grip_dk"])
    draw_px(sword, 34, 18 + oy, P["grip_dk"])
    draw_line(sword, [(34, 18 + oy), (35, 15 + oy)], "#7b5a80", width=1)
    draw_rect(sword, (35, 11 + oy, 38, 13 + oy), P["trim"])
    draw_px(sword, 36, 11 + oy, P["trim_hi"])
    draw_px(sword, 38, 13 + oy, P["trim_dk"])
    layers.append(sword)

    # ---- 远侧手臂 ----
    far_arm = _class_layer()
    sx, sy = 22, 26 + oy
    hx, hy = 23 + dx_far, 34 + oy
    draw_line(far_arm, [(sx, sy), (hx, hy)], P["coat_dk"], width=4)
    draw_ellipse(far_arm, (sx - 2, sy - 2, sx + 2, sy + 2), P["coat_dk"])
    draw_line(far_arm, [(hx - 1, hy - 3), (hx + 1, hy - 3)], P["trim_dk"], width=2)
    draw_rect(far_arm, (hx - 1, hy, hx + 1, hy + 2), P["skin_sh"])
    layers.append(far_arm)

    # ---- 双腿 ----
    layers.append(side_leg(P, dx_b, lift_b, near=False, top_y=top_y))
    layers.append(side_leg(P, dx_a, lift_a, near=True, top_y=top_y))

    # ---- 外套后摆 ----
    tail_l = _class_layer()
    draw_poly(tail_l, [(28, 32 + oy), (34 + hem, 37 + oy), (33 + hem, 40 + oy), (26, 36 + oy)], P["coat"])
    draw_poly(tail_l, [(31, 35 + oy), (34 + hem, 37 + oy), (33 + hem, 40 + oy), (29, 37 + oy)], P["coat_dk"])
    draw_line(tail_l, [(33 + hem, 39 + oy), (27, 36 + oy)], P["trim"], width=1)
    draw_px(tail_l, 33 + hem, 40 + oy, P["trim_dk"])
    layers.append(tail_l)

    # ---- 躯干 ----
    torso = _class_layer()
    draw_poly(torso, [(18, 24 + oy), (28, 24 + oy), (30, 28 + oy), (31, 33 + oy), (31, 35 + oy),
                      (19, 35 + oy), (18, 31 + oy)], P["coat"])
    # 背部暗面
    draw_poly(torso, [(27, 25 + oy), (29, 28 + oy), (30, 33 + oy), (30, 34 + oy), (27, 34 + oy), (27, 29 + oy)], P["coat_dk"])
    # 胸前内衬
    draw_poly(torso, [(18, 24 + oy), (22, 24 + oy), (20, 29 + oy), (18, 30 + oy)], P["scarf"])
    draw_line(torso, [(21, 25 + oy), (20, 28 + oy)], P["scarf_sh"], width=1)
    # 翻领
    draw_poly(torso, [(22, 24 + oy), (25, 25 + oy), (23, 30 + oy), (21, 33 + oy), (21, 28 + oy)], P["coat_hi"])
    draw_line(torso, [(22, 25 + oy), (21, 29 + oy), (21, 32 + oy)], P["coat_hi2"], width=1)
    # 高光与侧缝
    draw_line(torso, [(26, 25 + oy), (28, 28 + oy)], P["coat_hi"], width=1)
    draw_line(torso, [(27, 31 + oy), (30, 31 + oy)], P["coat_dk"], width=1)
    # 金色纽扣
    draw_px(torso, 21, 31 + oy, P["trim_hi"])
    draw_px(torso, 21, 32 + oy, P["trim_dk"])
    # 腰带
    draw_rect(torso, (19, 33 + oy, 30, 35 + oy), P["leather_dk"])
    draw_rect(torso, (19, 33 + oy, 30, 33 + oy), P["leather"])
    draw_rect(torso, (21, 33 + oy, 24, 35 + oy), P["trim"])
    draw_px(torso, 22, 33 + oy, P["trim_hi"])
    draw_px(torso, 23, 34 + oy, P["trim_dk"])
    layers.append(torso)

    # ---- 挎包（近侧腰部）----
    bag = _class_layer()
    draw_line(bag, [(24, 24 + oy), (27, 31 + oy)], P["leather_dk"], width=2)
    draw_line(bag, [(24, 25 + oy), (26, 30 + oy)], P["leather"], width=1)
    draw_poly(bag, [(23, 31 + oy), (29, 30 + oy), (31, 34 + oy), (29, 37 + oy), (24, 37 + oy), (22, 34 + oy)], P["leather"])
    draw_poly(bag, [(23, 31 + oy), (29, 30 + oy), (30, 33 + oy), (23, 34 + oy)], P["leather_hi"])
    draw_line(bag, [(23, 34 + oy), (30, 33 + oy)], P["leather_dk"], width=1)
    draw_rect(bag, (25, 33 + oy, 26, 35 + oy), P["trim"])
    draw_px(bag, 25, 33 + oy, P["trim_hi"])
    draw_line(bag, [(24, 36 + oy), (29, 36 + oy)], P["leather_dk"], width=1)
    layers.append(bag)

    # ---- 近侧手臂（摆动，盖在包上）----
    near_arm = _class_layer()
    sx, sy = 25, 25 + oy
    # 肘部随摆幅弯曲
    ex, ey = 25 + dx_near * 0.55, 30 + oy
    hx, hy = 24 + dx_near, 35 + oy
    draw_line(near_arm, [(sx, sy), (ex, ey)], P["coat_hi"], width=5)
    draw_line(near_arm, [(ex, ey), (hx, hy)], P["coat_hi"], width=4)
    draw_ellipse(near_arm, (sx - 3, sy - 3, sx + 2, sy + 2), P["coat_hi"])
    # 受光/背光
    draw_line(near_arm, [(sx + 1, sy + 1), (ex + 1, ey - 1)], P["coat_hi2"], width=1)
    draw_line(near_arm, [(ex + 1, ey + 1), (hx + 1, hy - 2)], P["coat"], width=1)
    # 金色袖口
    draw_line(near_arm, [(hx - 1, hy - 4), (hx + 2, hy - 3)], P["trim"], width=2)
    draw_px(near_arm, hx, hy - 4, P["trim_hi"])
    # 手
    draw_rect(near_arm, (hx - 1, hy, hx + 1, hy + 2), P["skin"])
    draw_px(near_arm, hx, hy + 2, P["skin_sh"])
    draw_px(near_arm, hx - 1, hy + 1, P["skin_hi"])
    layers.append(near_arm)

    # ---- 围巾主环 ----
    scarf = _class_layer()
    draw_poly(scarf, [(18, 21 + oy), (27, 21 + oy), (30, 23 + oy), (29, 26 + oy), (19, 27 + oy),
                      (16, 24 + oy), (16, 22 + oy)], P["scarf"])
    draw_line(scarf, [(19, 26 + oy), (28, 25 + oy)], P["scarf_sh"], width=1)
    draw_poly(scarf, [(28, 22 + oy), (30, 23 + oy), (29, 26 + oy), (27, 26 + oy)], P["scarf_sh"])
    draw_line(scarf, [(18, 22 + oy), (24, 22 + oy)], P["scarf_hi"], width=1)
    draw_line(scarf, [(22, 23 + oy), (23, 25 + oy)], P["scarf_sh"], width=1)
    draw_line(scarf, [(25, 23 + oy), (26, 25 + oy)], P["scarf_sh"], width=1)
    layers.append(scarf)

    # ---- 头部（侧脸）----
    head = _class_layer()
    # 耳朵
    draw_ellipse(head, (23, 14 + oy, 26, 19 + oy), P["skin_sh"])
    draw_px(head, 24, 16 + oy, P["skin"])
    # 脸（较窄的侧脸，鼻尖朝左）
    draw_poly(head, [(18, 10 + oy), (23, 10 + oy), (26, 12 + oy), (26, 18 + oy), (25, 21 + oy),
                     (22, 23 + oy), (18, 22 + oy), (16, 20 + oy), (16, 18 + oy), (15, 17 + oy),
                     (15, 16 + oy), (16, 15 + oy), (17, 14 + oy)], P["skin"])
    # 下颌阴影与脸部高光
    draw_line(head, [(18, 21 + oy), (22, 22 + oy), (25, 20 + oy)], P["skin_sh"], width=1)
    draw_line(head, [(25, 13 + oy), (25, 17 + oy)], P["skin_sh"], width=1)
    draw_px(head, 17, 18 + oy, P["skin_hi"])
    # 腮红
    draw_rect(head, (17, 19 + oy, 18, 19 + oy), P["blush"])
    # 眼睛（侧脸单眼，琥珀色瞳孔）
    draw_rect(head, (18, 15 + oy, 19, 17 + oy), P["eye_dk"])
    draw_rect(head, (18, 16 + oy, 19, 17 + oy), P["eye"])
    draw_px(head, 18, 16 + oy, P["eye_hi"])
    draw_px(head, 19, 17 + oy, "#b97a2d")
    draw_px(head, 17, 14 + oy, P["eye_dk"])
    # 眉毛
    draw_rect(head, (17, 13 + oy, 20, 13 + oy), P["hair"])
    draw_px(head, 20, 14 + oy, P["hair"])
    # 嘴
    draw_rect(head, (16, 20 + oy, 17, 20 + oy), "#a85a4e")

    # 头发：顶盖 + 后脑（覆盖至耳后）+ 刘海 + 发簇
    draw_poly(head, [(15, 13 + oy), (15, 9 + oy), (17, 6 + oy), (22, 4 + oy), (28, 4 + oy),
                     (32, 6 + oy), (34, 10 + oy), (34, 16 + oy), (33, 21 + oy), (30, 22 + oy),
                     (27, 20 + oy), (26, 17 + oy), (25, 13 + oy), (23, 11 + oy), (21, 11 + oy),
                     (20, 13 + oy), (19, 15 + oy), (18, 12 + oy), (17, 13 + oy)], P["hair"])
    # 后脑发簇
    draw_poly(head, [(31, 17 + oy), (35, 19 + oy), (32, 21 + oy), (33, 24 + oy), (29, 22 + oy)], P["hair"])
    # 鬓角（细）
    draw_poly(head, [(20, 12 + oy), (22, 12 + oy), (22, 16 + oy), (21, 18 + oy), (20, 15 + oy)], P["hair"])
    # 头顶呆毛
    draw_poly(head, [(21, 5 + oy), (23, 2 + oy), (25, 5 + oy)], P["hair"])
    draw_poly(head, [(27, 5 + oy), (30, 3 + oy), (31, 6 + oy)], P["hair"])
    # 暗部（后半脑）
    draw_poly(head, [(28, 6 + oy), (33, 10 + oy), (33, 16 + oy), (31, 20 + oy), (29, 19 + oy),
                     (28, 14 + oy), (27, 10 + oy)], P["hair_dk"])
    draw_line(head, [(30, 13 + oy), (31, 18 + oy)], P["hair_dk"], width=1)
    # 高光
    draw_line(head, [(16, 9 + oy), (19, 7 + oy), (23, 6 + oy)], P["hair_hi"], width=1)
    draw_line(head, [(17, 10 + oy), (20, 8 + oy)], P["hair_hi2"], width=1)
    draw_px(head, 25, 7 + oy, P["hair_hi2"])
    draw_px(head, 22, 8 + oy, P["hair_hi"])
    draw_px(head, 27, 9 + oy, P["hair_hi"])
    draw_line(head, [(24, 8 + oy), (26, 11 + oy)], P["hair_dk"], width=1)
    draw_line(head, [(21, 14 + oy), (22, 16 + oy)], P["hair_hi"], width=1)
    draw_px(head, 24, 14 + oy, P["hair"])
    layers.append(head)

    frame = _class_layer()
    for l in layers:
        frame = composite(frame, l)
    return apply_outline(frame, P["outline"])


def mirror_frame(img):
    return img.transpose(Image.Transpose.FLIP_LEFT_RIGHT)


def build_sheet(P, running):
    cols = 6 if running else 4
    rows = 4
    sheet = Image.new("RGBA", (cols * FRAME, rows * FRAME), (0, 0, 0, 0))
    for row, direction in enumerate(("down", "left", "right", "up")):
        for col in range(cols):
            if direction == "down":
                f = draw_front(P, col, running, idle_i=col)
            elif direction == "up":
                f = draw_back(P, col, running, idle_i=col)
            elif direction == "left":
                f = draw_side_left(P, col, running, idle_i=col)
            else:
                f = mirror_frame(draw_side_left(P, col, running, idle_i=col))
            sheet.alpha_composite(f, (col * FRAME, row * FRAME))
    return sheet


def generate():
    manifest = load_manifest()
    P = HERO_PALETTE

    run = build_sheet(P, True)
    run_path = GEN_DIR / "hero_run.png"
    run.save(run_path)
    register_sheet(manifest, "hero_run", run_path, FRAME, FRAME, 6, 4,
                   directions=["down", "left", "right", "up"], fps=12, loop=True,
                   note="主角洛伊·四方跑步 48x48；行序：下/左/右/上")

    idle = build_sheet(P, False)
    idle_path = GEN_DIR / "hero_idle.png"
    idle.save(idle_path)
    register_sheet(manifest, "hero_idle", idle_path, FRAME, FRAME, 4, 4,
                   directions=["down", "left", "right", "up"], fps=4, loop=True,
                   note="主角洛伊·四方待机 48x48")

    # 预览图（仅开发审查，不登记进游戏清单）
    prev_dir = Path(__file__).resolve().parent / "_preview"
    prev_dir.mkdir(exist_ok=True)
    upscale_preview(run_path, prev_dir / "hero_run_x4.png", 4)
    upscale_preview(idle_path, prev_dir / "hero_idle_x4.png", 4)

    save_manifest(manifest)
    print(f"[hero] saved {run_path} ({run.size}) and {idle_path} ({idle.size})")


if __name__ == "__main__":
    generate()
