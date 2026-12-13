import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { distToSegment, pointInPolygon, computeBounds, mulberry32 } from './geom.js';

const CELL = 20;  // ячейка сетки для столкновений, м
const TILE = 300; // здания и деревья режем на тайлы, чтобы невидимое не рисовалось

// Цвет и высота слоя для зон
const AREA_STYLE = {
  arena: [0xc9b07a, 0.008], residential: [0x7ba354, 0.010], farmland: [0xa9a465, 0.015],
  meadow: [0x8fb85a, 0.012], flowers: [0xd8c85a, 0.035],
  grass: [0x80ad52, 0.020], park: [0x6ba54a, 0.020], scrub: [0x6e8c49, 0.020],
  wetland: [0x60805a, 0.020], cemetery: [0x648f52, 0.020], forest: [0x456f36, 0.022],
  industrial: [0x8f8c82, 0.025], commercial: [0x9c968b, 0.025],
  pitch: [0x4f9a3e, 0.030], parking: [0x5d5d62, 0.030], water: [0x3d7fb8, 0.045],
};
const WALLS = {
  house: [0xc9b98f, 0x8fb3c9, 0x9fc28a, 0xd8cfa8, 0xb89c7d, 0xe0ddd5, 0xd9b88a, 0xa8c3b0],
  apartment: [0xd9d4c7, 0xc4b9a6, 0xe3dccf, 0xb8b2a8],
  shed: [0x6e5a44, 0x7d6a55, 0x5e5650],
  wall: [0x8a8178, 0x7f766c, 0x948a7e], tower: [0x7a7068], stand: [0x9c8f80, 0xa89a88, 0x8f8375],
  pillar: [0xd8d0c0, 0xcfc6b4], ruin: [0xa09482, 0x948a7a], rock: [0x7d7a74, 0x8a8680, 0x6f6c66, 0x949089],
};
const ROOFS = [0x8b2e2a, 0x3f6e4a, 0x5b6770, 0x6b4a36, 0x355f8a, 0x7a7a7a];

// Строит город и возвращает "мир" для физики: roadAt(x, z), collides(x, z), spawn, bounds
export function buildCity(scene, map) {
  const rand = mulberry32(7);
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const roads = map.roads;
  const buildings = map.buildings.map(cleanPolygon).filter((b) => b.pts.length >= 3);
  const bounds = map.bounds || computeBounds(roads);

  // Земля
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(bounds.maxX - bounds.minX + 4000, bounds.maxZ - bounds.minZ + 4000).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x739c4c, roughness: 1 }),
  );
  ground.position.set((bounds.minX + bounds.maxX) / 2, 0, (bounds.minZ + bounds.maxZ) / 2);
  ground.receiveShadow = true;
  scene.add(ground);

  addAreas(scene, map.areas);

  // Дороги, обочины, рельсы, реки
  const asphalt = roads.filter((r) => r.surface !== 'dirt');
  const dirt = roads.filter((r) => r.surface === 'dirt');
  scene.add(stripMesh(map.waterways, 0x3d7fb8, 0.05, (r) => r.w));
  scene.add(stripMesh(map.railways, 0x6e6259, 0.07, () => 4));
  scene.add(stripMesh(asphalt.filter((r) => r.w >= 7), 0xa5a29a, 0.08, (r) => r.w + 3.5));
  scene.add(stripMesh(asphalt, 0x3c3d42, 0.1, (r) => r.w));
  scene.add(stripMesh(dirt, 0x8c7656, 0.1, (r) => r.w));
  scene.add(markings(asphalt.filter((r) => r.w >= 9)));

  addBuildings(scene, buildings, pick);
  addTrees(scene, map.trees, rand);
  addStreetLights(scene, asphalt);

  // Пространственные индексы для физики
  const roadGrid = new Map();
  for (const r of roads) {
    for (let i = 0; i < r.pts.length - 1; i++) {
      const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1];
      const seg = { ax, az, bx, bz, hw: r.w / 2 + 0.5, road: r };
      gridInsert(roadGrid, Math.min(ax, bx) - r.w, Math.min(az, bz) - r.w, Math.max(ax, bx) + r.w, Math.max(az, bz) + r.w, seg);
    }
  }
  const buildGrid = new Map();
  for (const b of buildings) {
    b.bb = computeBounds([b]);
    gridInsert(buildGrid, b.bb.minX, b.bb.minZ, b.bb.maxX, b.bb.maxZ, b);
  }

  function roadAt(x, z) {
    const list = roadGrid.get(key(cellOf(x), cellOf(z)));
    if (!list) return null;
    let found = null;
    for (const s of list) {
      if (distToSegment(x, z, s.ax, s.az, s.bx, s.bz) <= s.hw) {
        if (s.road.surface !== 'dirt') return s.road; // асфальт важнее грунтовки
        found = s.road;
      }
    }
    return found;
  }

  // alt — высота полёта: здания ниже неё не мешают (Горыныч перелетает валуны)
  // У поля нет стен, но за край (в лес) не выйти
  const fence = map.arena?.fence ? map.arena : null;
  function collides(x, z, alt = 0) {
    if (fence && Math.hypot(x - fence.cx, z - fence.cz) > fence.r) return true;
    const list = buildGrid.get(key(cellOf(x), cellOf(z)));
    if (!list) return false;
    for (const b of list) {
      if (b.h <= alt || x < b.bb.minX || x > b.bb.maxX || z < b.bb.minZ || z > b.bb.maxZ) continue;
      if (pointInPolygon(x, z, b.pts)) return true;
    }
    return false;
  }

  const spawn = map.spawn
    ? { position: new THREE.Vector3(map.spawn.x, 0, map.spawn.z), heading: map.spawn.heading }
    : findSpawn(roads);
  return { roadAt, collides, bounds, roads, map, spawn, hasRoads: roads.length > 0, arena: map.arena || null };
}

// Старт: улица Ленина у центра, иначе широкая асфальтовая дорога ближе к центру
function findSpawn(roads) {
  let best = null, bestScore = Infinity;
  for (const r of roads) {
    if (r.w < 7 || r.surface === 'dirt') continue;
    const bonus = /Ленина/.test(r.name) ? -1e7 : 0;
    for (let i = 0; i < r.pts.length - 1; i++) {
      const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1];
      if (Math.hypot(bx - ax, bz - az) < 15) continue;
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      const score = mx * mx + mz * mz + bonus;
      if (score < bestScore) {
        bestScore = score;
        best = { position: new THREE.Vector3(mx, 0, mz), heading: Math.atan2(bx - ax, bz - az) };
      }
    }
  }
  return best || { position: new THREE.Vector3(), heading: 0 };
}

// ---------- построение мешей ----------

function addAreas(scene, areas) {
  const byKind = {};
  for (const a of areas) {
    if (!AREA_STYLE[a.kind]) continue;
    const shape = new THREE.Shape(a.pts.map(([x, z]) => new THREE.Vector2(x, -z)));
    (byKind[a.kind] ||= []).push(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2));
  }
  for (const [kind, geoms] of Object.entries(byKind)) {
    const [color, y] = AREA_STYLE[kind];
    const mesh = new THREE.Mesh(mergeGeometries(geoms), new THREE.MeshStandardMaterial({ color, roughness: kind === 'water' ? 0.2 : 1 }));
    mesh.position.y = y;
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
}

// Полоса (дорога/рельсы/река) из отрезков + кругляши на стыках, всё в один меш
function stripMesh(lines, color, y, widthOf) {
  const geoms = [];
  for (const l of lines) {
    const w = widthOf(l);
    for (let i = 0; i < l.pts.length; i++) {
      const [ax, az] = l.pts[i];
      geoms.push(new THREE.CircleGeometry(w / 2, 12).rotateX(-Math.PI / 2).translate(ax, 0, az));
      if (i === l.pts.length - 1) break;
      const [bx, bz] = l.pts[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.01) continue;
      geoms.push(new THREE.PlaneGeometry(w, len).rotateX(-Math.PI / 2)
        .rotateY(Math.atan2(bx - ax, bz - az)).translate((ax + bx) / 2, 0, (az + bz) / 2));
    }
  }
  const mesh = new THREE.Mesh(
    geoms.length ? mergeGeometries(geoms) : new THREE.BufferGeometry(),
    new THREE.MeshStandardMaterial({ color, roughness: 0.9 }),
  );
  mesh.position.y = y;
  mesh.receiveShadow = true;
  return mesh;
}

// Прерывистая осевая разметка
function markings(roads) {
  const geoms = [];
  for (const r of roads) {
    let phase = 0;
    for (let i = 0; i < r.pts.length - 1; i++) {
      const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.01) continue;
      const ang = Math.atan2(bx - ax, bz - az);
      let t = phase;
      for (; t < len; t += 9) {
        const d = Math.min(3, len - t);
        if (d < 0.5) continue;
        const m = (t + d / 2) / len;
        geoms.push(new THREE.PlaneGeometry(0.18, d).rotateX(-Math.PI / 2).rotateY(ang)
          .translate(ax + (bx - ax) * m, 0, az + (bz - az) * m));
      }
      phase = t - len;
    }
  }
  const mesh = new THREE.Mesh(geoms.length ? mergeGeometries(geoms) : new THREE.BufferGeometry(),
    new THREE.MeshStandardMaterial({ color: 0xf0f0f0, roughness: 0.6 }));
  mesh.position.y = 0.12;
  return mesh;
}

function addBuildings(scene, buildings, pick) {
  const tiles = new Map();
  const tileOf = (b) => {
    const k = key(Math.floor(b.pts[0][0] / TILE), Math.floor(b.pts[0][1] / TILE));
    if (!tiles.has(k)) tiles.set(k, { walls: [], roofs: [] });
    return tiles.get(k);
  };

  for (const b of buildings) {
    const type = b.type || (b.h > 7 ? 'apartment' : 'house');
    const shape = new THREE.Shape(b.pts.map(([x, z]) => new THREE.Vector2(x, -z)));
    const walls = new THREE.ExtrudeGeometry(shape, { depth: b.h, bevelEnabled: false }).rotateX(-Math.PI / 2);
    paint(walls, pick(WALLS[type]));
    const tile = tileOf(b);
    tile.walls.push(walls);

    // Двускатная крыша: у достроенных домов/сараев и у маленьких 4-угольных домов из OSM
    if (b.roof === 'gable' || (!b.type && b.pts.length === 4 && b.h <= 7)) {
      const roof = gableRoof(b.pts, b.h);
      paint(roof, pick(ROOFS));
      tile.roofs.push(roof);
    }
  }

  const wallMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  const roofMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide });
  for (const { walls, roofs } of tiles.values()) {
    for (const [geoms, mat] of [[walls, wallMat], [roofs, roofMat]]) {
      if (!geoms.length) continue;
      const mesh = new THREE.Mesh(mergeGeometries(geoms), mat);
      mesh.castShadow = mesh.receiveShadow = true;
      scene.add(mesh);
    }
  }
}

function paint(geom, hex) {
  const c = new THREE.Color(hex);
  const n = geom.attributes.position.count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

function gableRoof(pts, h) {
  let [a, b, c, d] = pts;
  const len = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1]);
  if (len(a, b) < len(b, c)) [a, b, c, d] = [b, c, d, a]; // a-b — длинная сторона, конёк вдоль неё
  const rh = Math.min(3, len(b, c) * 0.4);
  const V = (p, y) => [p[0], y, p[1]];
  const A = V(a, h), B = V(b, h), C = V(c, h), D = V(d, h);
  const R0 = V([(d[0] + a[0]) / 2, (d[1] + a[1]) / 2], h + rh);
  const R1 = V([(b[0] + c[0]) / 2, (b[1] + c[1]) / 2], h + rh);
  const tris = [A, B, R1, A, R1, R0, C, D, R0, C, R0, R1, B, C, R1, D, A, R0];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(), 3));
  g.computeVertexNormals();
  return g;
}

function addTrees(scene, trees, rand) {
  const tiles = new Map();
  for (const t of trees) {
    const k = key(Math.floor(t[0] / TILE), Math.floor(t[1] / TILE));
    if (!tiles.has(k)) tiles.set(k, []);
    tiles.get(k).push(t);
  }
  const trunkGeo = new THREE.CylinderGeometry(0.15, 0.22, 2.2, 5).translate(0, 1.1, 0);
  const crownGeo = new THREE.IcosahedronGeometry(1.8, 0).translate(0, 3.4, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5a4030 });
  const crownMat = new THREE.MeshStandardMaterial({ color: 0xffffff, flatShading: true });
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();

  for (const list of tiles.values()) {
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, list.length);
    const crowns = new THREE.InstancedMesh(crownGeo, crownMat, list.length);
    list.forEach(([x, z, sc = 1], i) => {
      m.compose(p.set(x, 0, z), q.setFromAxisAngle(up, rand() * 6.28), s.set(sc, sc * (0.9 + rand() * 0.3), sc));
      trunks.setMatrixAt(i, m);
      crowns.setMatrixAt(i, m);
      crowns.setColorAt(i, c.setHSL(0.24 + rand() * 0.08, 0.45, 0.22 + rand() * 0.1));
    });
    for (const mesh of [trunks, crowns]) {
      mesh.computeBoundingSphere();
      mesh.castShadow = mesh.receiveShadow = true;
      scene.add(mesh);
    }
  }
}

function addStreetLights(scene, roads) {
  const spots = [];
  for (const r of roads) {
    if (r.w < 9) continue;
    let acc = 0;
    for (let i = 0; i < r.pts.length - 1; i++) {
      const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.01) continue;
      const nx = (bz - az) / len, nz = -(bx - ax) / len;
      const off = r.w / 2 + 1.2;
      for (let t = 45 - acc; t < len; t += 45) {
        spots.push([ax + ((bx - ax) * t) / len + nx * off, az + ((bz - az) * t) / len + nz * off]);
      }
      acc = (acc + len) % 45;
    }
  }
  if (!spots.length) return;
  const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.08, 0.12, 7, 6).translate(0, 3.5, 0),
    new THREE.MeshStandardMaterial({ color: 0x8a8a8a, metalness: 0.4 }), spots.length);
  const m = new THREE.Matrix4();
  spots.forEach(([x, z], i) => poles.setMatrixAt(i, m.makeTranslation(x, 0, z)));
  poles.computeBoundingSphere();
  scene.add(poles);
}

// ---------- вспомогательное ----------

function cleanPolygon(b) {
  const pts = b.pts.slice();
  const [fx, fz] = pts[0], [lx, lz] = pts[pts.length - 1];
  if (pts.length > 1 && fx === lx && fz === lz) pts.pop();
  return { ...b, pts };
}

const cellOf = (v) => Math.floor(v / CELL);
const key = (cx, cz) => cx * 100003 + cz;

function gridInsert(grid, minX, minZ, maxX, maxZ, item) {
  for (let cx = cellOf(minX); cx <= cellOf(maxX); cx++) {
    for (let cz = cellOf(minZ); cz <= cellOf(maxZ); cz++) {
      const k = key(cx, cz);
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(item);
    }
  }
}
