import * as THREE from 'three';
import { distToSegment } from './geom.js';

// Животные бродят у дорог вокруг игрока, разбегаются от крокодила и съедаются им.
// Тех, кто остался далеко позади, убираем и подселяем новых впереди и вокруг.

const TYPES = [
  { name: 'Курица', voice: 'chicken', points: 10, walk: 1.0, flee: 5.5, eatR: 1.4, weight: 30, build: buildChicken, puff: 0xffffff },
  { name: 'Гусь', voice: 'goose', points: 15, walk: 1.0, flee: 5.0, eatR: 1.5, weight: 15, build: buildGoose, puff: 0xf2f2f2 },
  { name: 'Кот', voice: 'cat', points: 20, walk: 1.3, flee: 9.0, eatR: 1.4, weight: 20, build: buildCat, puff: 0xe08a3a },
  { name: 'Собака', voice: 'dog', points: 30, walk: 1.6, flee: 10.0, eatR: 1.6, weight: 15, build: buildDog, puff: 0x8a5a35 },
  { name: 'Свинья', voice: 'pig', points: 40, walk: 0.9, flee: 4.5, eatR: 1.9, weight: 12, build: buildPig, puff: 0xf2a7b0 },
  { name: 'Корова', voice: 'cow', points: 100, walk: 0.8, flee: 3.5, eatR: 2.6, weight: 8, build: buildCow, puff: 0xf4f4f0 },
];
const COUNT = 45;          // сколько животных одновременно вокруг игрока
const FLEE_DIST = 22;      // с какого расстояния замечают крокодила
const DESPAWN_DIST = 280;  // дальше этого — убираем и подселяем нового
const SEG_CELL = 100;      // ячейка сетки отрезков дорог для поиска места появления

export class Animals {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.list = [];
    this.particles = [];
    this.totalWeight = TYPES.reduce((s, t) => s + t.weight, 0);
    this.partGeo = new THREE.BoxGeometry(0.12, 0.12, 0.12);

    // Отрезки дорог по ячейкам, чтобы быстро находить дорогу рядом с точкой
    this.segGrid = new Map();
    for (const r of world.roads) {
      for (let i = 0; i < r.pts.length - 1; i++) {
        const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1];
        const seg = { ax, az, bx, bz, w: r.w };
        for (let cx = cell(Math.min(ax, bx)); cx <= cell(Math.max(ax, bx)); cx++) {
          for (let cz = cell(Math.min(az, bz)); cz <= cell(Math.max(az, bz)); cz++) {
            const k = cx * 100003 + cz;
            if (!this.segGrid.has(k)) this.segGrid.set(k, []);
            this.segGrid.get(k).push(seg);
          }
        }
      }
    }
  }

  populate(px, pz) {
    for (let i = 0; i < COUNT; i++) this.spawn(px, pz, 12, 160);
  }

  pickType() {
    let r = Math.random() * this.totalWeight;
    for (const t of TYPES) if ((r -= t.weight) < 0) return t;
    return TYPES[0];
  }

  // Место на обочине на расстоянии minD..maxD от игрока
  findSpot(px, pz, minD, maxD) {
    let fallback = null;
    for (let i = 0; i < 40; i++) {
      const ang = Math.random() * Math.PI * 2, dist = minD + Math.random() * (maxD - minD);
      const tx = px + Math.sin(ang) * dist, tz = pz + Math.cos(ang) * dist;
      if (!fallback && !this.world.collides(tx, tz)) fallback = [tx, tz];
      const list = this.segGrid.get(cell(tx) * 100003 + cell(tz));
      if (!list) continue;
      const s = list[Math.floor(Math.random() * list.length)];
      const len = Math.hypot(s.bx - s.ax, s.bz - s.az);
      if (len < 1) continue;
      const t = Math.random(), side = Math.random() < 0.5 ? 1 : -1;
      const off = (s.w / 2 + 0.5 + Math.random() * 1.5) * side;
      const x = s.ax + (s.bx - s.ax) * t + ((s.bz - s.az) / len) * off;
      const z = s.az + (s.bz - s.az) * t - ((s.bx - s.ax) / len) * off;
      const d = Math.hypot(x - px, z - pz);
      if (d < minD * 0.7 || this.world.collides(x, z)) continue;
      return [x, z];
    }
    return fallback || [px + minD, pz];
  }

  spawn(px, pz, minD, maxD) {
    const type = this.pickType();
    const [x, z] = this.findSpot(px, pz, minD, maxD);
    const mesh = type.build();
    mesh.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    mesh.position.set(x, 0, z);
    this.scene.add(mesh);
    this.list.push({
      type, mesh, legs: mesh.userData.legs, x, z,
      heading: Math.random() * Math.PI * 2, target: 0, speed: 0, timer: 0,
      phase: Math.random() * 10, id: Math.random() * 100, fleeing: false,
    });
  }

  remove(i) {
    const a = this.list[i];
    this.scene.remove(a.mesh);
    a.mesh.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
    this.list.splice(i, 1);
  }

  // Возвращает список типов съеденных в этом кадре животных
  update(dt, croc, time) {
    const cx = croc.pos.x, cz = croc.pos.z;
    const sx = cx + Math.sin(croc.heading) * croc.reach, sz = cz + Math.cos(croc.heading) * croc.reach; // морда/бампер
    const eaten = [];

    for (let i = this.list.length - 1; i >= 0; i--) {
      const a = this.list[i];
      const dx = a.x - cx, dz = a.z - cz, d = Math.hypot(dx, dz);

      if (d > DESPAWN_DIST) {
        this.remove(i);
        this.spawn(cx, cz, 80, 200);
        continue;
      }
      // Съеден, если оказался у отрезка "центр игрока → морда/кончик пламени"
      if (distToSegment(a.x, a.z, cx, cz, sx, sz) < a.type.eatR) {
        this.burst(a);
        this.remove(i);
        eaten.push(a.type);
        this.spawn(cx, cz, 80, 200);
        continue;
      }

      // Поведение: удирать зигзагом или бродить
      if (d < FLEE_DIST) {
        a.fleeing = true;
        a.target = Math.atan2(dx, dz) + Math.sin(time * 3 + a.id) * 0.6;
        a.speed = a.type.flee;
      } else {
        if (a.fleeing) a.timer = 0;
        a.fleeing = false;
        a.timer -= dt;
        if (a.timer <= 0) {
          a.timer = 2 + Math.random() * 4;
          a.target = Math.random() * Math.PI * 2;
          a.speed = Math.random() < 0.35 ? 0 : a.type.walk;
        }
      }

      const diff = ((((a.target - a.heading + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI;
      a.heading += diff * Math.min(1, dt * (a.fleeing ? 8 : 3));
      const nx = a.x + Math.sin(a.heading) * a.speed * dt, nz = a.z + Math.cos(a.heading) * a.speed * dt;
      if (this.world.collides(nx, nz)) {
        a.target = a.heading + Math.PI * (0.5 + Math.random());
        a.timer = 1;
      } else {
        a.x = nx;
        a.z = nz;
      }

      // Анимация: лапы по диагонали, подпрыгивание
      a.phase += a.speed * dt * 6;
      const amp = Math.min(1, a.speed) * 0.6;
      a.legs.forEach((leg, k) => {
        leg.rotation.x = Math.sin(a.phase + (k % 2 ? Math.PI : 0) + (k > 1 ? Math.PI : 0)) * amp;
      });
      a.mesh.position.set(a.x, Math.abs(Math.sin(a.phase)) * 0.05 * Math.min(1, a.speed), a.z);
      a.mesh.rotation.y = a.heading;
    }

    this.updateParticles(dt);
    return eaten;
  }

  // Облачко перьев/шерсти
  burst(a) {
    for (let i = 0; i < 14; i++) {
      const m = new THREE.Mesh(this.partGeo, mat(i % 3 ? a.type.puff : 0xb02020));
      m.position.set(a.x, 0.6, a.z);
      m.userData.vel = new THREE.Vector3((Math.random() - 0.5) * 7, 3 + Math.random() * 5, (Math.random() - 0.5) * 7);
      m.userData.life = 1 + Math.random() * 0.4;
      this.scene.add(m);
      this.particles.push(m);
    }
  }

  updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i], u = p.userData;
      u.life -= dt;
      if (u.life <= 0) {
        this.scene.remove(p);
        this.particles.splice(i, 1);
        continue;
      }
      u.vel.y -= 12 * dt;
      p.position.addScaledVector(u.vel, dt);
      if (p.position.y < 0.15) { p.position.y = 0.15; u.vel.set(0, 0, 0); }
      p.rotation.x += dt * 8;
      p.scale.setScalar(Math.min(1, u.life));
    }
  }
}

const cell = (v) => Math.floor(v / SEG_CELL);

// ---------- модели ----------

const materials = new Map();
function mat(color) {
  if (!materials.has(color)) materials.set(color, new THREE.MeshStandardMaterial({ color, roughness: 0.85, flatShading: true }));
  return materials.get(color);
}
const pickColor = (arr) => arr[Math.floor(Math.random() * arr.length)];
const ball = () => new THREE.SphereGeometry(1, 10, 7);
const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
const coneZ = (r, h) => new THREE.ConeGeometry(r, h, 5).rotateX(Math.PI / 2); // остриём вперёд
const cone = (r, h) => new THREE.ConeGeometry(r, h, 5);

function P(parent, geo, color, x, y, z, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Mesh(geo, mat(color));
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  parent.add(m);
  return m;
}

// Нога на шарнире в бедре
function leg(parent, color, x, hipY, z, r) {
  const pivot = new THREE.Group();
  pivot.position.set(x, hipY, z);
  P(pivot, new THREE.CylinderGeometry(r, r * 0.8, hipY, 5).translate(0, -hipY / 2, 0), color, 0, 0, 0);
  parent.add(pivot);
  return pivot;
}

function legs4(g, color, w, front, back, hipY, r) {
  // порядок: передняя левая, передняя правая, задняя левая, задняя правая
  g.userData.legs = [leg(g, color, -w, hipY, front, r), leg(g, color, w, hipY, front, r),
    leg(g, color, -w, hipY, back, r), leg(g, color, w, hipY, back, r)];
}

function eyes(g, color, w, y, z, r = 0.025) {
  for (const s of [-1, 1]) P(g, ball(), color, s * w, y, z, r, r, r);
}

function buildChicken() {
  const g = new THREE.Group();
  const c = pickColor([0xffffff, 0xffffff, 0xb5651d, 0x333333]);
  P(g, ball(), c, 0, 0.35, 0, 0.2, 0.2, 0.28);
  P(g, ball(), c, 0, 0.58, 0.2, 0.11, 0.12, 0.11);
  P(g, box(0.03, 0.09, 0.12), 0xd42020, 0, 0.72, 0.2);
  P(g, ball(), 0xd42020, 0, 0.5, 0.29, 0.03, 0.05, 0.02);
  P(g, coneZ(0.04, 0.1), 0xf0b020, 0, 0.57, 0.33);
  P(g, ball(), c, 0, 0.45, -0.26, 0.07, 0.13, 0.08);
  eyes(g, 0x000000, 0.08, 0.61, 0.26, 0.02);
  g.userData.legs = [leg(g, 0xf0b020, -0.07, 0.2, 0, 0.02), leg(g, 0xf0b020, 0.07, 0.2, 0, 0.02)];
  return g;
}

function buildGoose() {
  const g = new THREE.Group();
  const c = pickColor([0xf2f2f2, 0xf2f2f2, 0x9a9a9a]);
  P(g, ball(), c, 0, 0.45, 0, 0.24, 0.22, 0.38);
  P(g, new THREE.CylinderGeometry(0.045, 0.06, 0.45, 6), c, 0, 0.72, 0.28);
  P(g, ball(), c, 0, 0.96, 0.33, 0.08, 0.08, 0.11);
  P(g, coneZ(0.035, 0.13), 0xf08020, 0, 0.94, 0.47);
  P(g, coneZ(0.08, 0.2).rotateX(Math.PI), c, 0, 0.5, -0.42);
  eyes(g, 0x000000, 0.06, 0.99, 0.38, 0.018);
  g.userData.legs = [leg(g, 0xf08020, -0.09, 0.25, 0, 0.025), leg(g, 0xf08020, 0.09, 0.25, 0, 0.025)];
  return g;
}

function buildCat() {
  const g = new THREE.Group();
  const c = pickColor([0xe08a3a, 0x777777, 0x222222, 0xf2f2f2]);
  P(g, ball(), c, 0, 0.32, 0, 0.14, 0.14, 0.3);
  P(g, ball(), c, 0, 0.44, 0.32, 0.12, 0.11, 0.11);
  for (const s of [-1, 1]) P(g, cone(0.04, 0.1), c, s * 0.07, 0.56, 0.31);
  eyes(g, 0x60d030, 0.05, 0.47, 0.42, 0.022);
  const tail = P(g, new THREE.CylinderGeometry(0.02, 0.03, 0.4, 5).translate(0, 0.2, 0), c, 0, 0.35, -0.27);
  tail.rotation.x = -0.5;
  legs4(g, c, 0.08, 0.18, -0.18, 0.22, 0.035);
  return g;
}

function buildDog() {
  const g = new THREE.Group();
  const c = pickColor([0x8a5a35, 0xc9a26b, 0x333333]);
  P(g, ball(), c, 0, 0.52, 0, 0.2, 0.2, 0.42);
  P(g, ball(), c, 0, 0.74, 0.45, 0.15, 0.15, 0.17);
  P(g, box(0.12, 0.1, 0.18), c, 0, 0.69, 0.62);
  P(g, ball(), 0x111111, 0, 0.72, 0.71, 0.035, 0.035, 0.035);
  for (const s of [-1, 1]) P(g, ball(), 0x3a2a1a, s * 0.13, 0.76, 0.42, 0.04, 0.1, 0.07);
  eyes(g, 0x000000, 0.07, 0.8, 0.58);
  const tail = P(g, new THREE.CylinderGeometry(0.02, 0.035, 0.35, 5).translate(0, 0.17, 0), c, 0, 0.6, -0.4);
  tail.rotation.x = -0.8;
  legs4(g, c, 0.11, 0.27, -0.27, 0.38, 0.05);
  return g;
}

function buildPig() {
  const g = new THREE.Group();
  const c = 0xf2a7b0;
  P(g, ball(), c, 0, 0.5, 0, 0.38, 0.33, 0.6);
  P(g, ball(), c, 0, 0.58, 0.62, 0.26, 0.24, 0.24);
  P(g, new THREE.CylinderGeometry(0.1, 0.1, 0.1, 8).rotateX(Math.PI / 2), 0xe08a95, 0, 0.53, 0.88);
  for (const s of [-1, 1]) {
    P(g, ball(), 0x5a2a30, s * 0.035, 0.54, 0.935, 0.02, 0.025, 0.01);
    P(g, cone(0.07, 0.14), c, s * 0.14, 0.82, 0.62).rotation.x = 0.5;
  }
  eyes(g, 0x000000, 0.1, 0.66, 0.83);
  P(g, ball(), c, 0, 0.6, -0.6, 0.05, 0.05, 0.05);
  legs4(g, c, 0.2, 0.35, -0.35, 0.28, 0.07);
  return g;
}

function buildCow() {
  const g = new THREE.Group();
  const white = 0xf4f4f0, black = 0x1a1a1a;
  P(g, box(0.9, 0.85, 1.8), white, 0, 1.15, 0);
  for (let i = 0; i < 6; i++) {
    const s = i % 2 ? 1 : -1;
    P(g, ball(), black, s * 0.45, 1.0 + Math.random() * 0.35, -0.7 + Math.random() * 1.4, 0.03, 0.18 + Math.random() * 0.12, 0.2 + Math.random() * 0.15);
  }
  P(g, ball(), black, 0, 1.58, -0.3, 0.3, 0.02, 0.35);
  P(g, box(0.45, 0.5, 0.6), white, 0, 1.5, 1.15);
  P(g, box(0.4, 0.25, 0.2), 0xe8a0a0, 0, 1.38, 1.5);
  for (const s of [-1, 1]) {
    P(g, cone(0.05, 0.22), 0xe8dcc0, s * 0.18, 1.84, 1.05);
    P(g, ball(), white, s * 0.3, 1.62, 1.0, 0.12, 0.05, 0.08);
  }
  eyes(g, 0x000000, 0.2, 1.6, 1.4, 0.035);
  P(g, ball(), 0xf0a8b0, 0, 0.7, -0.4, 0.18, 0.12, 0.2);
  const tail = P(g, new THREE.CylinderGeometry(0.03, 0.03, 0.8, 5).translate(0, -0.4, 0), white, 0, 1.5, -0.9);
  tail.rotation.x = 0.2;
  legs4(g, white, 0.32, 0.65, -0.65, 0.75, 0.1);
  return g;
}
