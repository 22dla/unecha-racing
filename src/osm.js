// Перевод сырых данных Overpass API (map/unecha.osm.json) в формат игры.
// Широта/долгота -> метры относительно центра области. X — восток, Z — юг.
// Всё, что выходит за границы области, обрезается.

// Должно совпадать с $bbox в tools/download-map.ps1
export const UNECHA_BBOX = { s: 52.825, w: 32.640, n: 52.870, e: 32.720 };

const ROAD_WIDTH = {
  trunk: 12, primary: 12, secondary: 10, tertiary: 9, unclassified: 7,
  residential: 7, living_street: 6, service: 5, pedestrian: 6, track: 4,
};
const UNPAVED = new Set(['unpaved', 'ground', 'dirt', 'gravel', 'compacted', 'sand', 'fine_gravel', 'grass', 'earth', 'mud', 'pebblestone']);

export function convertOsm(data, bbox = UNECHA_BBOX) {
  const lat0 = (bbox.s + bbox.n) / 2, lon0 = (bbox.w + bbox.e) / 2;
  const kx = 111320 * Math.cos((lat0 * Math.PI) / 180), kz = 110540;
  const P = (g) => [(g.lon - lon0) * kx, -(g.lat - lat0) * kz];
  const rect = { minX: (bbox.w - lon0) * kx, maxX: (bbox.e - lon0) * kx, minZ: -(bbox.n - lat0) * kz, maxZ: -(bbox.s - lat0) * kz };

  const roads = [], buildings = [], railways = [], areas = [], waterways = [], trees = [];

  for (const el of data.elements) {
    const t = el.tags || {};
    if (el.type === 'node') {
      if (t.natural === 'tree') {
        const [x, z] = P(el);
        if (x > rect.minX && x < rect.maxX && z > rect.minZ && z < rect.maxZ) trees.push([x, z]);
      }
      continue;
    }

    let lines;
    if (el.type === 'way' && el.geometry) {
      lines = [el.geometry.filter(Boolean).map(P)];
    } else if (el.type === 'relation') {
      const outer = (el.members || []).filter((m) => m.type === 'way' && m.role !== 'inner' && m.geometry);
      lines = assembleRings(outer.map((m) => m.geometry.filter(Boolean).map(P)));
    } else continue;

    if (t.highway && ROAD_WIDTH[t.highway]) {
      const surface = t.highway === 'track' || UNPAVED.has(t.surface) ? 'dirt' : 'asphalt';
      for (const l of lines) for (const pts of clipLine(l, rect)) {
        roads.push({ kind: t.highway, w: ROAD_WIDTH[t.highway], name: t.name || '', surface, pts });
      }
    } else if (t.railway === 'rail') {
      for (const l of lines) for (const pts of clipLine(l, rect)) railways.push({ pts });
    } else if (t.waterway) {
      const w = t.waterway === 'river' ? 12 : t.waterway === 'canal' ? 6 : 3;
      for (const l of lines) for (const pts of clipLine(l, rect)) waterways.push({ w, pts });
    } else if (t.building) {
      for (const l of lines) {
        const pts = clipPolygon(openRing(l), rect);
        if (pts.length >= 3) buildings.push({ h: buildingHeight(t), pts });
      }
    } else {
      const kind = areaKind(t);
      if (!kind) continue;
      for (const l of lines) {
        const pts = clipPolygon(openRing(l), rect);
        if (pts.length >= 3) areas.push({ kind, pts });
      }
    }
  }

  return {
    name: 'Унеча',
    source: 'OpenStreetMap + достроено',
    attribution: '© участники OpenStreetMap (ODbL)',
    bounds: rect,
    roads, buildings, railways, areas, waterways, trees,
  };
}

function buildingHeight(t) {
  const h = parseFloat(t.height);
  if (h) return h;
  const lv = parseFloat(t['building:levels']);
  if (lv) return lv * 3 + 1;
  if (t.building === 'apartments') return 12;
  if (['industrial', 'warehouse', 'retail', 'commercial', 'train_station'].includes(t.building)) return 7;
  if (['garage', 'garages', 'shed', 'roof'].includes(t.building)) return 2.6;
  return 4;
}

function areaKind(t) {
  if (t.natural === 'water' || ['reservoir', 'basin'].includes(t.landuse)) return 'water';
  if (t.natural === 'wood' || t.landuse === 'forest') return 'forest';
  if (t.natural === 'wetland') return 'wetland';
  if (t.natural === 'scrub' || t.natural === 'heath') return 'scrub';
  if (['grass', 'meadow', 'village_green', 'recreation_ground'].includes(t.landuse) || t.natural === 'grassland') return 'grass';
  if (t.leisure === 'park' || t.leisure === 'garden') return 'park';
  if (['pitch', 'stadium', 'playground'].includes(t.leisure)) return 'pitch';
  if (t.amenity === 'parking') return 'parking';
  if (['industrial', 'railway', 'garages', 'brownfield', 'construction'].includes(t.landuse)) return 'industrial';
  if (['commercial', 'retail'].includes(t.landuse)) return 'commercial';
  if (t.landuse === 'cemetery') return 'cemetery';
  if (['farmland', 'allotments', 'orchard'].includes(t.landuse)) return 'farmland';
  if (t.landuse === 'residential') return 'residential';
  return null;
}

// ---------- геометрия ----------

const same = (a, b) => Math.abs(a[0] - b[0]) < 0.01 && Math.abs(a[1] - b[1]) < 0.01;

function openRing(pts) {
  return pts.length > 1 && same(pts[0], pts[pts.length - 1]) ? pts.slice(0, -1) : pts;
}

// Внешний контур мультиполигона приходит кусками — склеиваем их в кольца
function assembleRings(parts) {
  const rest = parts.filter((p) => p.length > 1);
  const rings = [];
  while (rest.length) {
    let ring = rest.shift();
    let changed = true;
    while (changed && !same(ring[0], ring[ring.length - 1])) {
      changed = false;
      for (let i = 0; i < rest.length; i++) {
        const p = rest[i], end = ring[ring.length - 1];
        if (same(end, p[0])) ring = ring.concat(p.slice(1));
        else if (same(end, p[p.length - 1])) ring = ring.concat(p.slice(0, -1).reverse());
        else continue;
        rest.splice(i, 1);
        changed = true;
        break;
      }
    }
    rings.push(ring);
  }
  return rings;
}

// Обрезка линии прямоугольником (Лян—Барски), может дать несколько кусков
function clipLine(pts, r) {
  const out = [];
  let cur = null;
  for (let i = 0; i < pts.length - 1; i++) {
    const seg = clipSegment(pts[i], pts[i + 1], r);
    if (!seg) {
      if (cur) out.push(cur);
      cur = null;
      continue;
    }
    if (cur && same(cur[cur.length - 1], seg[0])) cur.push(seg[1]);
    else {
      if (cur) out.push(cur);
      cur = [seg[0], seg[1]];
    }
  }
  if (cur) out.push(cur);
  return out;
}

function clipSegment([x0, z0], [x1, z1], r) {
  let t0 = 0, t1 = 1;
  const dx = x1 - x0, dz = z1 - z0;
  const p = [-dx, dx, -dz, dz];
  const q = [x0 - r.minX, r.maxX - x0, z0 - r.minZ, r.maxZ - z0];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return null;
    } else {
      const t = q[i] / p[i];
      if (p[i] < 0) { if (t > t1) return null; if (t > t0) t0 = t; }
      else { if (t < t0) return null; if (t < t1) t1 = t; }
    }
  }
  return [[x0 + t0 * dx, z0 + t0 * dz], [x0 + t1 * dx, z0 + t1 * dz]];
}

// Обрезка многоугольника прямоугольником (Сазерленд—Ходжман)
function clipPolygon(pts, r) {
  const planes = [[0, r.minX, 1], [0, r.maxX, -1], [1, r.minZ, 1], [1, r.maxZ, -1]];
  let out = pts;
  for (const [axis, v, dir] of planes) {
    const inp = out;
    out = [];
    if (!inp.length) break;
    for (let i = 0; i < inp.length; i++) {
      const a = inp[i], b = inp[(i + 1) % inp.length];
      const ina = (a[axis] - v) * dir >= 0, inb = (b[axis] - v) * dir >= 0;
      if (ina) out.push(a);
      if (ina !== inb) {
        const t = (v - a[axis]) / (b[axis] - a[axis]);
        out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
      }
    }
  }
  return out;
}
