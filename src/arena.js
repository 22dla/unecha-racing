// Арена: круглое поле со стеной, башнями и трибунами.
// Внутри песок, трава, пруд, валуны (низкие — Горыныч перелетает), колонны и руины (высокие).
// Формат тот же, что у карты города (см. map.js), поэтому строится тем же city.js.
import { mulberry32 } from './geom.js';

export const ARENA_RADIUS = 160;

export function generateArena() {
  const rand = mulberry32(77);
  const R = ARENA_RADIUS;
  const buildings = [], areas = [], trees = [];
  const circle = (cx, cz, r, n = 48, wobble = 0) => {
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const rr = r * (1 + (rand() - 0.5) * wobble);
      pts.push([cx + Math.sin(a) * rr, cz + Math.cos(a) * rr]);
    }
    return pts;
  };
  // Кусок кольца между радиусами r1 и r2, углы a1..a2
  const ringPiece = (r1, r2, a1, a2) => {
    const steps = 3, pts = [];
    for (let i = 0; i <= steps; i++) { const a = a1 + ((a2 - a1) * i) / steps; pts.push([Math.sin(a) * r2, Math.cos(a) * r2]); }
    for (let i = steps; i >= 0; i--) { const a = a1 + ((a2 - a1) * i) / steps; pts.push([Math.sin(a) * r1, Math.cos(a) * r1]); }
    return pts;
  };

  // Пол арены и пятна травы
  areas.push({ kind: 'arena', pts: circle(0, 0, R + 1, 96) });
  for (let i = 0; i < 14; i++) {
    const a = rand() * Math.PI * 2, d = 30 + rand() * (R - 50);
    areas.push({ kind: 'grass', pts: circle(Math.sin(a) * d, Math.cos(a) * d, 8 + rand() * 14, 14, 0.35) });
  }
  // Пруд
  areas.push({ kind: 'water', pts: circle(-70, 55, 18, 24, 0.25) });

  // Стена по кругу и трибуны снаружи
  const N = 72;
  for (let i = 0; i < N; i++) {
    const a1 = (i / N) * Math.PI * 2, a2 = ((i + 1) / N) * Math.PI * 2;
    buildings.push({ type: 'wall', h: 8, pts: ringPiece(R, R + 3, a1, a2 + 0.002) });
    for (let k = 0; k < 4; k++) {
      buildings.push({ type: 'stand', h: 3 + k * 3, pts: ringPiece(R + 3 + k * 7, R + 10 + k * 7, a1, a2 + 0.002) });
    }
  }
  // Башни по сторонам света
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    buildings.push({ type: 'tower', h: 15, pts: circle(Math.sin(a) * (R + 1.5), Math.cos(a) * (R + 1.5), 6, 8) });
  }

  // Колонны по кругу — высокие, их не перелететь
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    buildings.push({ type: 'pillar', h: 11, pts: circle(Math.sin(a) * 75, Math.cos(a) * 75, 1.8, 8) });
  }

  // Руины: низкие стенки буквой Г
  const occupied = []; // [x, z, r] — чтобы препятствия не налезали друг на друга
  const free = (x, z, r) => Math.hypot(x, z) > 28 && Math.hypot(x, z) < R - 12 - r
    && Math.hypot(x + 70, z - 55) > 22 + r
    && occupied.every(([ox, oz, or]) => Math.hypot(x - ox, z - oz) > r + or + 4);
  for (let i = 0; i < 7; i++) {
    for (let tries = 0; tries < 30; tries++) {
      const x = (rand() - 0.5) * 2 * R, z = (rand() - 0.5) * 2 * R;
      if (!free(x, z, 10)) continue;
      const rot = rand() * Math.PI * 2, c = Math.cos(rot), s = Math.sin(rot);
      const tr = (pts) => pts.map(([px, pz]) => [x + px * c - pz * s, z + px * s + pz * c]);
      const h = 2.5 + rand() * 2;
      buildings.push({ type: 'ruin', h, pts: tr([[-8, -1], [8, -1], [8, 1], [-8, 1]]) });
      buildings.push({ type: 'ruin', h: h * 0.7, pts: tr([[-8, 1], [-6, 1], [-6, 9], [-8, 9]]) });
      occupied.push([x, z, 10]);
      break;
    }
  }

  // Валуны — низкие, Горыныч в полёте их перелетает
  for (let i = 0; i < 30; i++) {
    for (let tries = 0; tries < 30; tries++) {
      const x = (rand() - 0.5) * 2 * R, z = (rand() - 0.5) * 2 * R, r = 2 + rand() * 3.5;
      if (!free(x, z, r)) continue;
      buildings.push({ type: 'rock', h: 1.2 + rand() * 2.6, pts: circle(x, z, r, 7, 0.45) });
      occupied.push([x, z, r]);
      break;
    }
  }

  // Деревья и кусты
  for (let i = 0; i < 140; i++) {
    for (let tries = 0; tries < 20; tries++) {
      const x = (rand() - 0.5) * 2 * R, z = (rand() - 0.5) * 2 * R;
      if (!free(x, z, 1.5)) continue;
      trees.push([x, z, rand() < 0.3 ? 0.5 + rand() * 0.3 : 0.9 + rand() * 0.6]);
      break;
    }
  }
  // Лес за трибунами, для красоты
  for (let i = 0; i < 400; i++) {
    const a = rand() * Math.PI * 2, d = R + 45 + rand() * 120;
    trees.push([Math.sin(a) * d, Math.cos(a) * d, 1 + rand() * 0.8]);
  }

  return {
    name: 'Арена',
    arena: { cx: 0, cz: 0, r: R },
    spawn: { x: 0, z: -12, heading: 0 },
    bounds: { minX: -R - 60, maxX: R + 60, minZ: -R - 60, maxZ: R + 60 },
    roads: [], buildings, railways: [], waterways: [], areas, trees,
  };
}
