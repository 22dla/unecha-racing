// Поле: огромный открытый луг без единого препятствия — гоняй куда хочешь.
// Пятна травы, пашни и цветов, мелкие пруды (по ним можно ходить), редкие рощицы.
// По краю — густой лес: дальше него не пройти (см. arena.fence в city.js).
// Формат тот же, что у карты города (см. map.js), поэтому строится тем же city.js.
import { mulberry32 } from './geom.js';

export const FIELD_RADIUS = 380;

export function generateField() {
  const rand = mulberry32(2026);
  const R = FIELD_RADIUS;
  const areas = [], trees = [];
  const circle = (cx, cz, r, n = 24, wobble = 0) => {
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const rr = r * (1 + (rand() - 0.5) * wobble);
      pts.push([cx + Math.sin(a) * rr, cz + Math.cos(a) * rr]);
    }
    return pts;
  };
  const randomIn = (margin) => {
    const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * (R - margin);
    return [Math.sin(a) * d, Math.cos(a) * d];
  };

  // Пятна разной травы и пашни — чтобы поле не было однотонным и было видно, что едешь
  const kinds = ['grass', 'grass', 'meadow', 'meadow', 'farmland', 'scrub'];
  for (let i = 0; i < 70; i++) {
    const [x, z] = randomIn(20);
    areas.push({ kind: kinds[i % kinds.length], pts: circle(x, z, 12 + rand() * 30, 16, 0.4) });
  }
  // Цветочные полянки
  for (let i = 0; i < 25; i++) {
    const [x, z] = randomIn(20);
    areas.push({ kind: 'flowers', pts: circle(x, z, 4 + rand() * 7, 12, 0.4) });
  }
  // Мелкие пруды
  const ponds = [];
  for (let i = 0; i < 4; i++) {
    const [x, z] = randomIn(80);
    if (Math.hypot(x, z) < 40) continue;
    const r = 10 + rand() * 12;
    areas.push({ kind: 'water', pts: circle(x, z, r, 20, 0.3) });
    ponds.push([x, z, r]);
  }

  // Редкие рощицы и одиночные деревья (сквозь них можно пройти)
  const nearPond = (x, z) => ponds.some(([px, pz, r]) => Math.hypot(x - px, z - pz) < r + 3);
  for (let g = 0; g < 14; g++) {
    const [gx, gz] = randomIn(40);
    if (Math.hypot(gx, gz) < 40) continue;
    const n = 3 + Math.floor(rand() * 6);
    for (let i = 0; i < n; i++) {
      const x = gx + (rand() - 0.5) * 18, z = gz + (rand() - 0.5) * 18;
      if (!nearPond(x, z)) trees.push([x, z, 0.8 + rand() * 0.7]);
    }
  }
  for (let i = 0; i < 40; i++) {
    const [x, z] = randomIn(20);
    if (Math.hypot(x, z) > 30 && !nearPond(x, z)) trees.push([x, z, rand() < 0.5 ? 0.5 + rand() * 0.3 : 0.9 + rand() * 0.5]);
  }

  // Лес по краю — граница поля
  for (let i = 0; i < 1100; i++) {
    const a = rand() * Math.PI * 2, d = R + 2 + rand() * 90;
    trees.push([Math.sin(a) * d, Math.cos(a) * d, 1 + rand() * 0.8]);
  }

  return {
    name: 'Поле',
    // local — твари живут вокруг игрока, а не по всему полю; fence — за край не выйти
    arena: { cx: 0, cz: 0, r: R, local: true, fence: true },
    spawn: { x: 0, z: 0, heading: 0 },
    bounds: { minX: -R - 60, maxX: R + 60, minZ: -R - 60, maxZ: R + 60 },
    roads: [], buildings: [], railways: [], waterways: [], areas, trees,
  };
}
