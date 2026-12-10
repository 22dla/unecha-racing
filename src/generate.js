// Достраивает город там, где в OpenStreetMap пусто:
// частные дома с крышами, заборы с калитками, сараи, деревья в огородах, леса и парки.
// Чтобы ничего не налезало друг на друга, используется сетка занятости 2×2 м.
import { distToSegment, orientedRect, polygonArea, pointInPolygon, computeBounds, mulberry32 } from './geom.js';

const CELL = 2;
const ROAD = 1, BUILD = 2, NOBUILD = 4, FENCE = 8;

// Вдоль каких улиц строим частный сектор
const HOUSE_ROADS = new Set(['residential', 'living_street', 'unclassified', 'tertiary', 'secondary']);
// Где дома не ставим
const NO_BUILD = new Set(['water', 'forest', 'wetland', 'industrial', 'commercial', 'cemetery', 'park', 'pitch', 'parking']);
// Плотность деревьев (штук на м²)
const TREE_DENSITY = { forest: 1 / 45, park: 1 / 110, cemetery: 1 / 80, scrub: 1 / 200, wetland: 1 / 300 };
const MAX_TREES = 60000;

export function populate(map) {
  const rand = mulberry32(2024);
  map.areas ||= [];
  map.railways ||= [];
  map.waterways ||= [];
  map.bounds ||= computeBounds([...map.roads, ...map.buildings]);
  const buildings = map.buildings;
  const trees = (map.trees || []).map(([x, z]) => [x, z, 1 + rand() * 0.4]);
  const occ = new OccGrid(map.bounds);

  for (const r of map.roads) occ.markLine(r.pts, r.w / 2 + 0.5, ROAD);
  for (const r of map.railways) occ.markLine(r.pts, 3, ROAD);
  for (const w of map.waterways) occ.markLine(w.pts, w.w / 2 + 1, ROAD);
  for (const b of buildings) {
    occ.markPoly(b.pts, BUILD);
    occ.markLine([...b.pts, b.pts[0]], 1.5, BUILD);
  }
  for (const a of map.areas) if (NO_BUILD.has(a.kind)) occ.markPoly(a.pts, NOBUILD);

  // ---------- Частный сектор ----------
  const isClear = (x, z, mask) => (occ.get(x, z) & mask) === 0;
  let houseCount = 0;

  for (const r of map.roads) {
    if (!HOUSE_ROADS.has(r.kind)) continue;
    for (let i = 0; i < r.pts.length - 1; i++) {
      const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 20) continue;
      const ux = (bx - ax) / len, uz = (bz - az) / len;

      for (const side of [1, -1]) {
        const nx = uz * side, nz = -ux * side;
        // точка на расстоянии along вдоль улицы и off от её оси
        const at = (along, off) => [ax + ux * along + nx * off, az + uz * along + nz * off];
        let t = 3 + rand() * 4;

        while (t + 16 < len) {
          const plotW = Math.min(17 + rand() * 9, len - t);
          const hw = Math.min(plotW - 5, 7 + rand() * 4);  // ширина дома вдоль улицы
          const hd = 7 + rand() * 3;                         // глубина дома
          const front = r.w / 2 + 4 + rand() * 3;            // отступ дома от оси улицы
          const along = t + plotW / 2 + (rand() - 0.5) * (plotW - hw - 4);
          const [cx, cz] = at(along, front + hd / 2);

          const probe = orientedRect(cx, cz, ux, uz, nx, nz, hw + 5, hd + 5);
          if (occ.polyFree(probe, ROAD | BUILD | NOBUILD | FENCE)) {
            const house = orientedRect(cx, cz, ux, uz, nx, nz, hw, hd);
            occ.markPoly(house, BUILD);
            buildings.push({ type: 'house', roof: 'gable', h: 3 + rand() * 0.8, pts: house });
            houseCount++;

            // Забор вдоль улицы с проёмом под ворота
            const fo = r.w / 2 + 2.2;
            const gate = Math.min(Math.max(along + hw / 2 + 0.5, t + 1), t + plotW - 4.5);
            addFence(t + 0.3, gate);
            addFence(gate + 3.5, t + plotW - 0.3);

            function addFence(s, e) {
              // Режем забор на куски, которые не залезают на дороги и чужие дома
              let runStart = null;
              for (let p = s; p <= e + 0.01; p += 1) {
                const [x, z] = at(Math.min(p, e), fo);
                const ok = isClear(x, z, ROAD | BUILD | NOBUILD);
                if (ok && runStart === null) runStart = p;
                if ((!ok || p + 1 > e + 0.01) && runStart !== null) {
                  const runEnd = ok ? Math.min(p, e) : p - 1;
                  if (runEnd - runStart >= 2) {
                    const [mx, mz] = at((runStart + runEnd) / 2, fo);
                    buildings.push({ type: 'fence', h: 1.6, pts: orientedRect(mx, mz, ux, uz, nx, nz, runEnd - runStart, 0.25) });
                    for (let q = runStart; q <= runEnd; q += 1) occ.mark(...at(q, fo), FENCE);
                  }
                  runStart = null;
                }
              }
            }

            // Сарай за домом
            if (rand() < 0.6) {
              const sw = 3.5 + rand() * 2, sd = 4 + rand() * 2;
              const [sx, sz] = at(along + (rand() - 0.5) * 6, front + hd + 3 + sd / 2);
              const shed = orientedRect(sx, sz, ux, uz, nx, nz, sw, sd);
              if (occ.polyFree(orientedRect(sx, sz, ux, uz, nx, nz, sw + 2, sd + 2), ROAD | BUILD | NOBUILD | FENCE)) {
                occ.markPoly(shed, BUILD);
                buildings.push({ type: 'shed', roof: 'gable', h: 2.4, pts: shed });
              }
            }

            // Деревья в огороде
            const n = 1 + Math.floor(rand() * 3);
            for (let k = 0; k < n; k++) {
              const [tx, tz] = at(t + plotW * (0.15 + rand() * 0.7), front + hd + 4 + rand() * 20);
              if (isClear(tx, tz, ROAD | BUILD | NOBUILD)) trees.push([tx, tz, 0.7 + rand() * 0.5]);
            }
          }
          t += plotW;
        }
      }
    }
  }

  // ---------- Леса и парки ----------
  for (const a of map.areas) {
    const dens = TREE_DENSITY[a.kind];
    if (!dens) continue;
    let b = computeBounds([a]);
    let want = Math.min(polygonArea(a.pts) * dens, MAX_TREES - trees.length);
    for (let tries = want * 3; want > 0 && tries > 0; tries--) {
      const x = b.minX + rand() * (b.maxX - b.minX), z = b.minZ + rand() * (b.maxZ - b.minZ);
      if (!pointInPolygon(x, z, a.pts) || !isClear(x, z, ROAD | BUILD)) continue;
      trees.push([x, z, 0.9 + rand() * 0.8]);
      want--;
    }
  }

  map.trees = trees;
  console.log(`Достроено: ${houseCount} домов, всего зданий ${buildings.length}, деревьев ${trees.length}`);
  return map;
}

class OccGrid {
  constructor(b) {
    this.x0 = b.minX - 60;
    this.z0 = b.minZ - 60;
    this.w = Math.ceil((b.maxX - b.minX + 120) / CELL);
    this.h = Math.ceil((b.maxZ - b.minZ + 120) / CELL);
    this.a = new Uint8Array(this.w * this.h);
  }

  index(x, z) {
    const cx = Math.floor((x - this.x0) / CELL), cz = Math.floor((z - this.z0) / CELL);
    if (cx < 0 || cz < 0 || cx >= this.w || cz >= this.h) return -1;
    return cz * this.w + cx;
  }

  get(x, z) {
    const i = this.index(x, z);
    return i < 0 ? 255 : this.a[i];
  }

  mark(x, z, bit) {
    const i = this.index(x, z);
    if (i >= 0) this.a[i] |= bit;
  }

  // Помечает клетки, центр которых ближе r к ломаной
  markLine(pts, r, bit) {
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
      const cx0 = Math.max(0, Math.floor((Math.min(ax, bx) - r - this.x0) / CELL));
      const cx1 = Math.min(this.w - 1, Math.floor((Math.max(ax, bx) + r - this.x0) / CELL));
      const cz0 = Math.max(0, Math.floor((Math.min(az, bz) - r - this.z0) / CELL));
      const cz1 = Math.min(this.h - 1, Math.floor((Math.max(az, bz) + r - this.z0) / CELL));
      for (let cz = cz0; cz <= cz1; cz++) {
        const pz = this.z0 + (cz + 0.5) * CELL;
        for (let cx = cx0; cx <= cx1; cx++) {
          const px = this.x0 + (cx + 0.5) * CELL;
          if (distToSegment(px, pz, ax, az, bx, bz) <= r) this.a[cz * this.w + cx] |= bit;
        }
      }
    }
  }

  // Обход клеток, центр которых внутри многоугольника (построчно). cb вернул true — стоп.
  scan(pts, cb) {
    let minZ = Infinity, maxZ = -Infinity;
    for (const p of pts) { minZ = Math.min(minZ, p[1]); maxZ = Math.max(maxZ, p[1]); }
    const cz0 = Math.max(0, Math.floor((minZ - this.z0) / CELL));
    const cz1 = Math.min(this.h - 1, Math.floor((maxZ - this.z0) / CELL));
    const xs = [];
    for (let cz = cz0; cz <= cz1; cz++) {
      const zc = this.z0 + (cz + 0.5) * CELL;
      xs.length = 0;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, zi] = pts[i], [xj, zj] = pts[j];
        if ((zi > zc) !== (zj > zc)) xs.push(xi + ((zc - zi) * (xj - xi)) / (zj - zi));
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const cxa = Math.max(0, Math.ceil((xs[k] - this.x0) / CELL - 0.5));
        const cxb = Math.min(this.w - 1, Math.floor((xs[k + 1] - this.x0) / CELL - 0.5));
        for (let cx = cxa; cx <= cxb; cx++) if (cb(cz * this.w + cx)) return true;
      }
    }
    return false;
  }

  markPoly(pts, bit) { this.scan(pts, (i) => { this.a[i] |= bit; return false; }); }
  polyFree(pts, mask) { return !this.scan(pts, (i) => (this.a[i] & mask) !== 0); }
}
