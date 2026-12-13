import * as THREE from 'three';
import { distToSegment } from './geom.js';

// Живность бродит вокруг игрока, разбегается от него и съедается.
// На арене все живут внутри стен; в городе — у дорог; на поле — вокруг игрока.
// В городе и на поле отставших убираем и подселяем заново поближе.
//
// gait — как двигается: walk (шагает), hop (прыгает), roll (катится), squish (пружинит)
// voice — какой вопль издаёт, когда съедают (см. audio.js)

const TYPES = [
  { name: 'Курица', voice: 'chicken', gait: 'walk', points: 10, walk: 1.0, flee: 5.5, eatR: 1.4, weight: 14, build: buildChicken, puff: 0xffffff },
  { name: 'Гусь', voice: 'goose', gait: 'walk', points: 15, walk: 1.0, flee: 5.0, eatR: 1.5, weight: 8, build: buildGoose, puff: 0xf2f2f2 },
  { name: 'Кот', voice: 'cat', gait: 'walk', points: 20, walk: 1.3, flee: 9.0, eatR: 1.4, weight: 9, build: buildCat, puff: 0xe08a3a },
  { name: 'Собака', voice: 'dog', gait: 'walk', points: 30, walk: 1.6, flee: 10.0, eatR: 1.6, weight: 7, build: buildDog, puff: 0x8a5a35 },
  { name: 'Свинья', voice: 'pig', gait: 'walk', points: 40, walk: 0.9, flee: 4.5, eatR: 1.9, weight: 7, build: buildPig, puff: 0xf2a7b0 },
  { name: 'Корова', voice: 'cow', gait: 'walk', points: 100, walk: 0.8, flee: 3.5, eatR: 2.6, weight: 4, build: buildCow, puff: 0xf4f4f0 },
  { name: 'Заяц', voice: 'rabbit', gait: 'hop', points: 25, walk: 1.5, flee: 11.0, eatR: 1.4, weight: 11, build: buildRabbit, puff: 0x9a8670 },
  { name: 'Ёж', voice: 'hedgehog', gait: 'walk', points: 15, walk: 0.6, flee: 2.5, eatR: 1.3, weight: 8, build: buildHedgehog, puff: 0x5a4632 },
  { name: 'Лягушка', voice: 'frog', gait: 'hop', points: 10, walk: 1.0, flee: 4.0, eatR: 1.3, weight: 10, build: buildFrog, puff: 0x4caf50 },
  { name: 'Колобок', voice: 'kolobok', gait: 'roll', points: 60, walk: 2.0, flee: 13.0, eatR: 1.5, weight: 5, build: buildKolobok, puff: 0xe8b040 },
  { name: 'Слизень', voice: 'slime', gait: 'squish', points: 35, walk: 1.2, flee: 5.0, eatR: 1.6, weight: 8, build: buildSlime, puff: 0x6fdc4a },
];
const SIZE = 2;             // во сколько раз твари крупнее «настоящих» — иначе их не разглядеть
const EAT_BONUS = 1.6;      // насколько шире зона поедания у крупных тварей
const COUNT_CITY = 70;
const COUNT_ARENA = 110;
const STUN_TIME = 3;        // сколько секунд тварь стоит столбом после рёва тираннозавра
const FLEE_DIST = 22;      // с какого расстояния замечают игрока
const DESPAWN_DIST = 280;  // в городе: дальше этого — убираем и подселяем нового
const LOCAL_SPAWN = 130;   // на поле: твари живут не дальше этого от игрока
const LOCAL_DESPAWN = 170; // на поле: дальше этого — убираем и подселяем нового
const SEG_CELL = 100;      // ячейка сетки отрезков дорог для поиска места появления

export class Animals {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.arena = world.arena;
    this.count = this.arena ? COUNT_ARENA : COUNT_CITY;
    this.local = !!this.arena?.local; // поле огромное: держим тварей рядом с игроком
    this.list = [];
    this.particles = [];
    this.totalWeight = TYPES.reduce((s, t) => s + t.weight, 0);
    this.partGeo = new THREE.BoxGeometry(0.2, 0.2, 0.2);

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
    for (let i = 0; i < this.count; i++) this.spawn(px, pz, 12, this.local ? LOCAL_SPAWN : 160);
  }

  pickType() {
    let r = Math.random() * this.totalWeight;
    for (const t of TYPES) if ((r -= t.weight) < 0) return t;
    return TYPES[0];
  }

  insideArena(x, z, margin = 6) {
    const a = this.arena;
    return !a || Math.hypot(x - a.cx, z - a.cz) < a.r - margin;
  }

  // Где поселить: на арене — где угодно внутри стен, в городе — на обочине
  findSpot(px, pz, minD, maxD) {
    if (this.local) {
      for (let i = 0; i < 60; i++) {
        const ang = Math.random() * Math.PI * 2, d = minD + Math.sqrt(Math.random()) * (maxD - minD);
        const x = px + Math.sin(ang) * d, z = pz + Math.cos(ang) * d;
        if (this.insideArena(x, z, 10) && !this.world.collides(x, z)) return [x, z];
      }
      const a = this.arena; // игрок у самого края — селим ближе к центру
      return [px + (a.cx - px) * 0.3, pz + (a.cz - pz) * 0.3];
    }
    if (this.arena) {
      const a = this.arena;
      for (let i = 0; i < 60; i++) {
        const ang = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * (a.r - 8);
        const x = a.cx + Math.sin(ang) * d, z = a.cz + Math.cos(ang) * d;
        if (Math.hypot(x - px, z - pz) < minD || this.world.collides(x, z)) continue;
        return [x, z];
      }
      return [a.cx, a.cz + a.r * 0.5];
    }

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
      if (Math.hypot(x - px, z - pz) < minD * 0.7 || this.world.collides(x, z)) continue;
      return [x, z];
    }
    return fallback || [px + minD, pz];
  }

  spawn(px, pz, minD, maxD) {
    const type = this.pickType();
    const [x, z] = this.findSpot(px, pz, minD, maxD);
    // Внешняя группа — для анимации (прыжки, сплющивание), внутренняя — увеличенная модель
    const body = type.build();
    body.scale.setScalar(SIZE);
    const mesh = new THREE.Group();
    mesh.add(body);
    mesh.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    mesh.rotation.order = 'YXZ'; // сначала курс, потом наклон (для прыгунов)
    mesh.position.set(x, 0, z);
    this.scene.add(mesh);
    this.list.push({
      type, mesh, legs: body.userData.legs || [], roll: body.userData.roll, x, z,
      heading: Math.random() * Math.PI * 2, target: 0, speed: 0, timer: 0, stun: 0,
      phase: Math.random() * 10, id: Math.random() * 100, fleeing: false,
    });
  }

  remove(i) {
    const a = this.list[i];
    this.scene.remove(a.mesh);
    a.mesh.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
    this.list.splice(i, 1);
  }

  // Возвращает список типов съеденных в этом кадре
  update(dt, player, time) {
    const cx = player.pos.x, cz = player.pos.z;
    const sx = cx + Math.sin(player.heading) * player.reach, sz = cz + Math.cos(player.heading) * player.reach;
    // Высоко в воздухе головами до земли не достать — только огнём
    const canEat = player.altitude < 2 || player.firing;
    const eaten = [];
    // Рёв тираннозавра: все рядом цепенеют от ужаса
    const roared = player.roarId !== undefined && player.roarId !== this.lastRoar;
    this.lastRoar = player.roarId;

    for (let i = this.list.length - 1; i >= 0; i--) {
      const a = this.list[i];
      const dx = a.x - cx, dz = a.z - cz, d = Math.hypot(dx, dz);

      if ((!this.arena && d > DESPAWN_DIST) || (this.local && d > LOCAL_DESPAWN)) {
        this.remove(i);
        if (this.local) this.spawn(cx, cz, 60, LOCAL_SPAWN);
        else this.spawn(cx, cz, 80, 200);
        continue;
      }
      // Съеден, если оказался у отрезка "центр игрока → морда/кончик пламени"
      if (canEat && distToSegment(a.x, a.z, cx, cz, sx, sz) < a.type.eatR * EAT_BONUS) {
        this.burst(a);
        this.remove(i);
        eaten.push(a.type);
        if (this.local) this.spawn(cx, cz, 40, LOCAL_SPAWN);
        else this.spawn(cx, cz, this.arena ? 40 : 80, 200);
        continue;
      }

      if (roared && d < player.roarRadius) a.stun = STUN_TIME * (0.8 + Math.random() * 0.4);

      // Поведение: стоять в оцепенении, удирать зигзагом или бродить
      if (a.stun > 0) {
        a.stun -= dt;
        a.speed = 0;
        a.fleeing = false;
      } else if (d < FLEE_DIST) {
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
      if (this.world.collides(nx, nz) || !this.insideArena(nx, nz)) {
        a.target = a.heading + Math.PI * (0.5 + Math.random());
        a.timer = 1;
      } else {
        a.x = nx;
        a.z = nz;
      }

      this.animate(a, dt);
      // В оцепенении мелко дрожит
      a.mesh.rotation.z = a.stun > 0 ? Math.sin(time * 40 + a.id) * 0.08 : 0;
    }

    this.updateParticles(dt);
    return eaten;
  }

  animate(a, dt) {
    const moving = Math.min(1, a.speed);
    let y = 0;
    switch (a.type.gait) {
      case 'hop': // скачет: высокие прыжки, лапы поджимаются в воздухе
        a.phase += a.speed * dt * 3 + (a.speed ? 0 : dt * 0.5);
        y = Math.abs(Math.sin(a.phase)) * (a.speed ? 0.25 + a.speed * 0.03 : 0.03);
        a.mesh.rotation.x = a.speed ? -Math.cos(a.phase) * 0.25 * Math.sign(Math.sin(a.phase)) : 0;
        for (const leg of a.legs) leg.rotation.x = Math.abs(Math.sin(a.phase)) * 0.9 * moving;
        break;
      case 'roll': // катится, вращаясь целиком
        if (a.roll) a.roll.rotation.x += (a.speed * dt) / 0.35;
        break;
      case 'squish': { // пружинит: сплющивается и вытягивается
        a.phase += dt * (3 + a.speed * 2);
        const s = Math.sin(a.phase);
        a.mesh.scale.set(1 - s * 0.12, 1 + s * 0.22, 1 - s * 0.12);
        y = Math.max(0, s) * 0.15 * (0.4 + moving);
        break;
      }
      default: // шагает: лапы по диагонали, лёгкое подпрыгивание
        a.phase += a.speed * dt * 6;
        a.legs.forEach((leg, k) => {
          leg.rotation.x = Math.sin(a.phase + (k % 2 ? Math.PI : 0) + (k > 1 ? Math.PI : 0)) * 0.6 * moving;
        });
        y = Math.abs(Math.sin(a.phase)) * 0.05 * moving;
    }
    a.mesh.position.set(a.x, y * SIZE, a.z);
    a.mesh.rotation.y = a.heading;
  }

  // Облачко перьев/шерсти
  burst(a) {
    for (let i = 0; i < 14; i++) {
      const m = new THREE.Mesh(this.partGeo, mat(i % 3 ? a.type.puff : 0xb02020));
      m.position.set(a.x, 0.6 * SIZE, a.z);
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
  const m = new THREE.Mesh(geo, typeof color === 'number' ? mat(color) : color);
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

function buildRabbit() {
  const g = new THREE.Group();
  const c = pickColor([0x9a8670, 0xb8a58a, 0xe8e4dc]);
  P(g, ball(), c, 0, 0.3, 0, 0.17, 0.17, 0.25);
  P(g, ball(), c, 0, 0.45, 0.2, 0.11, 0.11, 0.12);
  for (const s of [-1, 1]) {
    const ear = P(g, ball(), c, s * 0.05, 0.64, 0.14, 0.03, 0.17, 0.05);
    ear.rotation.x = -0.3;
    ear.rotation.z = s * 0.15;
  }
  P(g, ball(), 0xffffff, 0, 0.33, -0.25, 0.07, 0.07, 0.07);
  P(g, ball(), 0xe8a0a0, 0, 0.45, 0.32, 0.02, 0.02, 0.02);
  eyes(g, 0x000000, 0.06, 0.49, 0.28, 0.02);
  // задние лапы — длинные ступни
  g.userData.legs = [-1, 1].map((s) => {
    const pivot = new THREE.Group();
    pivot.position.set(s * 0.1, 0.18, -0.1);
    P(pivot, box(0.06, 0.06, 0.22), c, 0, -0.15, 0.06);
    g.add(pivot);
    return pivot;
  });
  return g;
}

function buildHedgehog() {
  const g = new THREE.Group();
  const spikeC = 0x3a2a1a;
  P(g, ball(), 0x5a4632, 0, 0.16, 0, 0.22, 0.16, 0.28);
  P(g, coneZ(0.09, 0.22), 0xd9c3a0, 0, 0.14, 0.33);
  P(g, ball(), 0x111111, 0, 0.14, 0.45, 0.025, 0.025, 0.025);
  eyes(g, 0x000000, 0.06, 0.2, 0.3, 0.018);
  // иголки во все стороны по верхней половине
  const up = new THREE.Vector3(0, 1, 0), n = new THREE.Vector3();
  const spikeGeo = new THREE.ConeGeometry(0.025, 0.14, 4);
  for (let i = 0; i < 34; i++) {
    n.set(Math.random() - 0.5, Math.random() * 0.8 + 0.2, Math.random() - 0.6).normalize();
    const s = P(g, spikeGeo, spikeC, n.x * 0.22, 0.16 + n.y * 0.16, n.z * 0.28);
    s.quaternion.setFromUnitVectors(up, n);
  }
  legs4(g, 0x5a4632, 0.12, 0.12, -0.12, 0.08, 0.025);
  return g;
}

function buildFrog() {
  const g = new THREE.Group();
  const c = pickColor([0x4caf50, 0x6b8e23, 0x3d8b40]);
  P(g, ball(), c, 0, 0.12, 0, 0.15, 0.1, 0.17);
  P(g, ball(), c, 0, 0.16, 0.12, 0.13, 0.08, 0.1);
  for (const s of [-1, 1]) {
    P(g, ball(), 0xffffff, s * 0.07, 0.24, 0.12, 0.045, 0.045, 0.045);
    P(g, ball(), 0x000000, s * 0.07, 0.25, 0.155, 0.02, 0.025, 0.015);
  }
  P(g, ball(), 0xd8e8a0, 0, 0.08, 0.05, 0.12, 0.05, 0.14);
  // задние лапы
  g.userData.legs = [-1, 1].map((s) => {
    const pivot = new THREE.Group();
    pivot.position.set(s * 0.13, 0.1, -0.1);
    P(pivot, box(0.06, 0.05, 0.2), c, s * 0.03, -0.05, 0.04);
    g.add(pivot);
    return pivot;
  });
  return g;
}

function buildKolobok() {
  const g = new THREE.Group();
  const roll = new THREE.Group(); // крутится целиком, когда катится
  roll.position.y = 0.35;
  g.add(roll);
  P(roll, ball(), 0xe8b040, 0, 0, 0, 0.35, 0.35, 0.35);
  for (const s of [-1, 1]) {
    P(roll, ball(), 0x000000, s * 0.11, 0.08, 0.31, 0.04, 0.05, 0.03);
    P(roll, ball(), 0xf08080, s * 0.19, -0.04, 0.27, 0.06, 0.04, 0.03);
  }
  const smile = P(roll, new THREE.TorusGeometry(0.12, 0.02, 6, 12, Math.PI), 0xa02020, 0, -0.05, 0.33);
  smile.rotation.z = Math.PI;
  g.userData.roll = roll;
  return g;
}

function buildSlime() {
  const g = new THREE.Group();
  const jelly = new THREE.MeshStandardMaterial({ color: 0x6fdc4a, roughness: 0.2, transparent: true, opacity: 0.75 });
  P(g, ball(), jelly, 0, 0.3, 0, 0.4, 0.3, 0.4);
  P(g, ball(), 0x2f7a20, 0, 0.25, 0, 0.18, 0.13, 0.18);
  for (const s of [-1, 1]) {
    P(g, ball(), 0xffffff, s * 0.13, 0.42, 0.3, 0.07, 0.08, 0.05);
    P(g, ball(), 0x000000, s * 0.13, 0.42, 0.35, 0.035, 0.045, 0.02);
  }
  return g;
}
