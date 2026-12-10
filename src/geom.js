// Общие геометрические функции. Координаты — [x, z] в метрах.

export function distToSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz;
  let t = l2 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

export function pointInPolygon(x, z, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i], [xj, zj] = pts[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export function polygonArea(pts) {
  let s = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) s += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]);
  return Math.abs(s / 2);
}

export function computeBounds(items) {
  const b = { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity };
  for (const it of items) for (const [x, z] of it.pts) {
    if (x < b.minX) b.minX = x;
    if (x > b.maxX) b.maxX = x;
    if (z < b.minZ) b.minZ = z;
    if (z > b.maxZ) b.maxZ = z;
  }
  if (!isFinite(b.minX)) return { minX: -100, minZ: -100, maxX: 100, maxZ: 100 };
  return b;
}

// Прямоугольник с центром (cx, cz), стороной w вдоль (ux, uz) и d вдоль (nx, nz)
export function orientedRect(cx, cz, ux, uz, nx, nz, w, d) {
  const a = w / 2, b = d / 2;
  return [
    [cx - ux * a - nx * b, cz - uz * a - nz * b],
    [cx + ux * a - nx * b, cz + uz * a - nz * b],
    [cx + ux * a + nx * b, cz + uz * a + nz * b],
    [cx - ux * a + nx * b, cz - uz * a + nz * b],
  ];
}

// Детерминированный генератор случайных чисел: город одинаковый при каждом запуске
export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
