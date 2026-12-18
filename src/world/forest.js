/**
 * 边界山体林带生成：按 rimForest 配置在崖壁 / 山体格上以固定种子撒树，
 * 形成围绕可玩区域的秋色林带（可复现、可灰盒检查）。
 */
import { mulberry32 } from '../core/math.js';
import { getSurface, getHeight, TILE } from '../data/maps/helpers.js';

export function generateRimForest(map) {
  const rf = map.rimForest;
  if (!rf) return [];
  const rng = mulberry32(rf.seed || 1);
  const excl = new Set((rf.exclude || []).map(([x, z]) => `${x},${z}`));
  const kinds = rf.kinds && rf.kinds.length ? rf.kinds : ['pine'];
  const [s0, s1] = rf.scale || [1, 1.15];
  const out = [];
  for (let z = 0; z < map.height; z++) {
    for (let x = 0; x < map.width; x++) {
      if (getSurface(map, x, z) !== 'cliff') continue;
      if (x < 1 || z < 1 || x > map.width - 2 || z > map.height - 2) continue;
      if (excl.has(`${x},${z}`)) continue;
      const r = rng(), k = rng(), sc = rng(), jx = rng(), jz = rng();
      if (r > (rf.cellChance ?? 0.6)) continue;
      const kind = kinds[Math.floor(k * kinds.length) % kinds.length];
      out.push({
        kind,
        x: x * TILE + TILE / 2 + (jx - 0.5) * 1.15,
        z: z * TILE + TILE / 2 + (jz - 0.5) * 1.0,
        scale: s0 + (s1 - s0) * sc,
        y: getHeight(map, x, z) * map.stepH,
        rim: true,
        collider: 0,
      });
    }
  }
  return out;
}
