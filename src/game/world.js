/**
 * 探索世界：地图装配、玩家移动与碰撞、队伍跟随、NPC 与可交互物拾取、触发器检测、角色绘制。
 * 只负责"场景 + 移动 + 谁在附近"；对话、战斗、演出由 Game 编排。
 */
import { buildVillageMap } from '../data/maps/village.js';
import { buildWildMap } from '../data/maps/wild.js';
import { groundYAt, canStandAt, worldToTile, getSurface } from '../data/maps/helpers.js';
import { buildScene } from '../world/scene.js';
import { Effects } from '../world/effects.js';
import { drawActor, drawShadow, drawMarker, facingFromVec, facingToward, DIR_VEC, CHAR_W } from '../world/actors.js';

export const MAP_IDS = ['village', 'wild'];
const PLAYER_SPEED = 5.5;      // 世界单位 / 秒（单格 2.0）
const PLAYER_RADIUS = 0.3;
const STEP_UP_MAX = 0.42;
const STEP_DOWN_MAX = 0.55;

export class World {
  constructor(assets, renderer) {
    this.assets = assets;
    this.renderer = renderer;
    this.maps = { village: buildVillageMap(), wild: buildWildMap() };
    this.cur = null;               // { id, map, scene, effects }
    this.player = { x: 0, y: 0, z: 0, facing: 'up', moving: false, animT: 0 };
    this.trail = [];               // 玩家足迹（队伍跟随用）
    this.followers = [];           // [{id,sheet,x,z,facing,animT,idx}]
    this.stepAcc = 0;
    this.footTimer = 0;
    this.visited = new Set();
  }

  load(id, spawnKey = 'default', opts = {}) {
    const map = this.maps[id];
    if (!map) throw new Error(`未知地图：${id}`);
    const scene = buildScene(map, this.assets);
    const effects = new Effects(scene, this.assets);
    this.cur = { id, map, scene, effects };
    this.visited.add(id);
    this.renderer.setScene(scene);
    this.renderer.setPreset(id === 'wild' ? 'cool' : 'warm');
    const sp = (map.spawns && (map.spawns[spawnKey] || map.spawns.default)) || { x: 0, z: 0, facing: 'down' };
    this.trail = [];
    this.followers = [];
    const p = this.player;
    p.facing = sp.facing || 'up';
    p.x = sp.x; p.z = sp.z; p.y = groundYAt(map, p.x, p.z); p.moving = false; p.animT = 0;
    this.renderer.setCameraTarget(p.x, p.y, p.z, opts.snap !== false);
    return this.cur;
  }

  /** 切换地图（无动画；转场由 Game 用 fade 包裹）。 */
  enter(id, spawnKey, opts) { return this.load(id, spawnKey, opts); }

  /** 把玩家放到指定世界坐标（读档 / 调试）。返回是否落点合法。 */
  placePlayer(x, z, facing = 'down', snap = true) {
    const map = this.cur.map;
    const ok = Number.isFinite(x) && Number.isFinite(z) && canStandAt(map, x, z, PLAYER_RADIUS);
    const p = this.player;
    if (ok) {
      p.x = x; p.z = z; p.facing = facing || p.facing;
    }
    p.y = groundYAt(map, p.x, p.z);
    p.moving = false;
    this.trail = [{ x: p.x, z: p.z, f: p.facing }];
    if (snap) this.renderer.setCameraTarget(p.x, p.y, p.z, true);
    return ok;
  }

  get map() { return this.cur.map; }
  get scene() { return this.cur.scene; }
  get effects() { return this.cur.effects; }
  get id() { return this.cur.id; }

  // -------------------------------------------------------------------------
  // 移动
  // -------------------------------------------------------------------------
  _canBeAt(nx, nz, curY) {
    const map = this.cur.map;
    if (!canStandAt(map, nx, nz, PLAYER_RADIUS)) return false;
    const ny = groundYAt(map, nx, nz);
    if (ny - curY > STEP_UP_MAX) return false;
    if (curY - ny > STEP_DOWN_MAX) return false;
    return true;
  }

  _moveAxis(dx, dz) {
    const p = this.player;
    const nx = p.x + dx, nz = p.z + dz;
    if (this._canBeAt(nx, nz, p.y)) { p.x = nx; p.z = nz; return true; }
    // 半步子滑动（贴着栅栏/墙角走时更顺）
    const hx = nx, hz = nz;
    if (dx) { if (this._canBeAt(p.x + dx * 0.35, p.z, p.y)) { p.x += dx * 0.35; return true; } }
    if (dz) { if (this._canBeAt(p.x, p.z + dz * 0.35, p.y)) { p.z += dz * 0.35; return true; } }
    void hx; void hz;
    return false;
  }

  /**
   * @param {number} dt
   * @param {Input} input
   * @param {boolean} locked 对话/演出/菜单中禁止移动
   * @returns {{moved:boolean, step:boolean}}
   */
  update(dt, input, locked, partyIds = []) {
    const p = this.player, map = this.cur.map;
    const before = [p.x, p.z];
    let step = false;
    if (!locked) {
      const [ax, ay] = input.axis();
      let dx = ax, dz = ay;
      if (dx && dz) { dx *= Math.SQRT1_2; dz *= Math.SQRT1_2; }
      p.moving = !!(dx || dz);
      if (p.moving) {
        p.facing = facingFromVec(ax, ay);
        const d = PLAYER_SPEED * dt;
        const mx = this._moveAxis(dx * d, 0);
        const mz = this._moveAxis(0, dz * d);
        if (!mx && !mz) p.moving = false;
        // 台阶 / 桥面：脚底 y 连续插值
        p.y = groundYAt(map, p.x, p.z);
        this.footTimer -= dt;
        if (this.footTimer <= 0) { this.footTimer = 0.27; step = true; }
      } else p.y = groundYAt(map, p.x, p.z);
    } else {
      p.moving = false;
    }
    p.animT += dt * (p.moving ? 1 : 0.55);

    // 足迹（队伍跟随）
    const moved = Math.hypot(p.x - before[0], p.z - before[1]) > 1e-4;
    if (moved) {
      const last = this.trail[0];
      if (!last || Math.hypot(p.x - last.x, p.z - last.z) > 0.16) {
        this.trail.unshift({ x: p.x, z: p.z, f: p.facing });
        if (this.trail.length > 80) this.trail.length = 80;
      }
    }
    this._updateFollowers(dt, partyIds);

    if (moved || this.trail.length === 0) {
      if (this.trail.length === 0) this.trail.unshift({ x: p.x, z: p.z, f: p.facing });
      this.trail[0].x = p.x; this.trail[0].z = p.z; this.trail[0].f = p.facing;
    }
    return { moved, step };
  }

  _updateFollowers(dt, partyIds) {
    const p = this.player;
    // 保持与 partyIds 同步（最多 2 名）
    const others = partyIds.filter((id) => id !== 'luo').slice(0, 2);
    this.followers = this.followers.filter((f) => others.includes(f.id));
    for (const id of others) {
      if (!this.followers.find((f) => f.id === id)) {
        this.followers.push({ id, sheet: `npc_${id}`, idx: this.followers.length + 1, x: p.x, z: p.z, facing: p.facing, animT: 0, snap: true });
      }
    }
    const map = this.cur.map;
    for (const f of this.followers) {
      const k = Math.min(this.trail.length - 1, 4 + f.idx * 5);
      const t = this.trail[k] || { x: p.x, z: p.z, f: p.facing };
      const dist = Math.hypot(t.x - f.x, t.z - f.z);
      if (f.snap) { f.x = t.x; f.z = t.z; f.snap = false; }
      if (dist > 0.05 && dist < 4.5) {
        const sp = Math.min(dist * 7.5, 7.4) * dt;
        f.x += (t.x - f.x) / dist * sp;
        f.z += (t.z - f.z) / dist * sp;
        f.facing = facingFromVec((t.x - f.x) || DIR_VEC[t.f][0], (t.z - f.z) || DIR_VEC[t.f][1]);
        if (dist > 0.25) f.animT += dt;
      } else if (dist >= 4.5) {
        f.x = t.x; f.z = t.z; // 拉得太远直接归位
      }
      f.y = groundYAt(map, f.x, f.z);
    }
  }

  /** 立即把跟随者拉到玩家身后（切图后由 Game 在 load 之后调用）。 */
  resetFollowers(partyIds) {
    this.followers = [];
    this.trail = [{ x: this.player.x, z: this.player.z, f: this.player.facing }];
    this._updateFollowers(0, partyIds);
    for (const f of this.followers) { f.x = this.player.x; f.z = this.player.z; f.y = this.player.y; f.snap = true; }
  }

  // -------------------------------------------------------------------------
  // 附近目标
  // -------------------------------------------------------------------------
  /**
   * @param {object} flags 进度旗标
   * @param {Set<string>} presentNpcs 当前在场 NPC id 集合
   */
  findTarget(flags, presentNpcs) {
    const p = this.player, map = this.cur.map;
    let best = null;
    for (const n of map.npcs || []) {
      if (!presentNpcs.has(n.id)) continue;
      const d = Math.hypot(n.x - p.x, n.z - p.z);
      const range = n.range ?? 2.0;
      if (d <= range && (!best || d < best.dist)) {
        best = { kind: 'npc', ref: n, label: `与${n.name}交谈`, dist: d };
      }
    }
    for (const it of map.interactables || []) {
      if (flags && flags[`used_${it.id}`]) continue;
      if (it.type === 'chest' && flags && flags[`chest_${it.id}`]) continue;
      const d = Math.hypot(it.x - p.x, it.z - p.z);
      const range = it.range ?? 2.0;
      if (d <= range && (!best || d < best.dist)) {
        best = { kind: 'obj', ref: it, label: it.label || '查看', dist: d };
      }
    }
    return best;
  }

  /** 返回玩家当前所处的触发器列表。 */
  triggersAt() {
    const p = this.player, out = [];
    for (const t of this.cur.map.triggers || []) {
      const r = t.rect;
      if (p.x >= r[0] && p.x <= r[2] && p.z >= r[1] && p.z <= r[3]) out.push(t);
    }
    return out;
  }

  /** 玩家脚底所在格子信息（调试/测试）。 */
  playerTile() {
    const [tx, tz] = worldToTile(this.player.x, this.player.z);
    return [tx, tz];
  }

  /** 当前地图是否把某格视为高草（遭遇判定）。 */
  isEncounterCell(x, z) {
    const map = this.cur.map;
    const [tx, tz] = worldToTile(x, z);
    return !!(map.encounterSet && map.encounterSet.has(`${tx},${tz}`));
  }

  // -------------------------------------------------------------------------
  // 角色绘制（cutout 批次）
  // -------------------------------------------------------------------------
  drawActors(cutout, decal, time, presentNpcs, markers) {
    const p = this.player;
    // 阴影
    for (const f of this.followers) drawShadow(decal, f.x, f.y, f.z, CHAR_W, 0.46);
    for (const n of this.cur.map.npcs || []) {
      if (!presentNpcs.has(n.id)) continue;
      const gy = groundYAt(this.cur.map, n.x, n.z);
      drawShadow(decal, n.x, gy, n.z, CHAR_W, 0.46);
    }
    drawShadow(decal, p.x, p.y, p.z, CHAR_W, 0.52);

    // 跟随者
    for (const f of this.followers) {
      const moving = f.animT > 0 && Math.hypot((this.trail[0]?.x ?? p.x) - f.x, (this.trail[0]?.z ?? p.z) - f.z) > 0.5;
      const frame = moving ? Math.floor(f.animT * 10) % 4 : 0;
      drawActor(cutout, this.assets, f.sheet, f.facing, frame, f.x, f.y, f.z, CHAR_W);
    }

    // NPC
    for (const n of this.cur.map.npcs || []) {
      if (!presentNpcs.has(n.id)) continue;
      const gy = groundYAt(this.cur.map, n.x, n.z);
      let facing = n.facing || 'down';
      const near = Math.hypot(n.x - p.x, n.z - p.z);
      if (near < 3.0) facing = facingToward(n.x, n.z, p.x, p.z);
      const frame = Math.floor(time * 2.4 + n.x * 0.7) % 4;
      drawActor(cutout, this.assets, `npc_${n.id}`, facing, frame, n.x, gy, n.z, CHAR_W);
      if (markers && markers.has(n.id)) {
        drawMarker(cutout, markers.get(n.id) === 'heart' ? '_marker_heart' : '_marker_exclaim', n.x, gy + 1.62, n.z, time, 0.56, n.x);
      }
    }

    // 主角
    const moving = p.moving;
    const sheet = moving ? 'hero_run' : 'hero_idle';
    const fps = moving ? 12 : 3.2;
    const frames = moving ? 6 : 4;
    const frame = Math.floor(p.animT * fps) % frames;
    drawActor(cutout, this.assets, sheet, p.facing, frame, p.x, p.y, p.z, CHAR_W);
  }
}
