import * as THREE from 'three';

// Модели игрока. Каждая build() возвращает:
//   mesh    — объект Three.js, смотрит вдоль +Z
//   reach   — на каком расстоянии впереди центра "рот"/бампер (для поедания)
//   sound   — набор звуков: 'engine' (мотор), 'croc', 'dragon', 'rex' или 'lion' (шаги, рык) — см. audio.js
//   steps   — счётчик шагов (для звука шагов), у машины не меняется
//   cam     — необязательно: { back, up, look, orbit } — как далеко держать камеру
//   update(car, dt) — анимация по состоянию машины (скорость, руль, занос, нитро)
//   chomp() — реакция на съеденное животное
export const MODELS = [
  {
    id: 'croc', name: 'Крокодил', build: buildCroc,
    desc: 'Ходит, бегает и делает бросок с раскрытой пастью',
    help: 'W/S вперёд/назад · A/D поворот · Shift спринт · Пробел бросок · R респаун · M звук · Esc меню',
    // физика ходьбы: скорости в м/с, поворот в рад/с, умение (спринт) тратится за specialTime с, копится за recharge с
    physics: {
      walk: 9, sprint: 15, back: 3.5, accel: 30, turn: 2.8, specialTime: 4, recharge: 6,
      lunge: { speed: 26, time: 0.35, cooldown: 1.2 },
    },
  },
  {
    id: 'car', name: 'Спорткар', build: buildCar,
    desc: 'Машина: инерция, заносы, нитро',
    help: 'W/↑ газ · S/↓ тормоз · A/D руль · Пробел ручник · Shift нитро · R респаун · M звук · Esc меню',
    // physics нет — значит машинная физика
  },
  {
    id: 'gorynych', name: 'Змей Горыныч', build: buildGorynych,
    desc: 'Топает по земле, умеет летать и дышит огнём',
    help: 'W/S вперёд/назад · A/D поворот · Пробел взлететь/сесть · Shift огонь · R респаун · M звук · Esc меню',
    physics: {
      walk: 7, sprint: 7, back: 3, accel: 20, turn: 2.0, specialTime: 3, recharge: 5, fire: true,
      fly: { alt: 4.5, climb: 3.5, speed: 20, turn: 1.7 }, // в полёте перелетает всё ниже alt
    },
  },
  {
    id: 'reddragon', name: 'Красный дракон', build: buildRedDragon,
    desc: 'Одна голова, огромные крылья: летает быстрее всех и жжёт длинной струёй огня',
    help: 'W/S вперёд/назад · A/D поворот · Пробел взлететь/сесть · Shift огонь · R респаун · M звук · Esc меню',
    physics: {
      walk: 8, sprint: 8, back: 3, accel: 22, turn: 2.2, specialTime: 4, recharge: 5, fire: true,
      fly: { alt: 4.5, climb: 4.5, speed: 28, turn: 2.0 },
    },
  },
  {
    id: 'lion', name: 'Лев', build: buildLion,
    desc: 'Царь зверей: быстрый бег и прыжок на добычу',
    help: 'W/S вперёд/назад · A/D поворот · Shift бег · Пробел прыжок · R респаун · M звук · Esc меню',
    physics: {
      walk: 9, sprint: 20, back: 3.5, accel: 34, turn: 3.0, specialTime: 3.5, recharge: 6,
      lunge: { speed: 30, time: 0.5, cooldown: 1.5 },
    },
  },
  {
    id: 'rex', name: 'Тираннозавр', build: buildRex,
    desc: 'Огромный, бегает на двух ногах, от его рёва все цепенеют',
    help: 'W/S вперёд/назад · A/D поворот · Shift бег · Пробел рёв · R респаун · M звук · Esc меню',
    physics: {
      walk: 8, sprint: 17, back: 3, accel: 18, turn: 1.9, specialTime: 4, recharge: 6,
      roar: { time: 1.3, cooldown: 5, radius: 35 }, // в радиусе radius твари замирают от страха
    },
  },
];

function part(parent, geo, mat, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  parent.add(m);
  return m;
}

function nitroGlow(parent, w, l, z) {
  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xff3df0, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  glow.position.set(0, 0.14, z);
  glow.visible = false;
  parent.add(glow);
  return glow;
}

function finish(root, glow) {
  root.traverse((o) => { if (o.isMesh && o !== glow && !o.userData.noShadow) o.castShadow = true; });
}

// ---------- Крокодил ----------

function buildCroc() {
  const croc = new THREE.Group();
  const skin = new THREE.MeshStandardMaterial({ color: 0x4a7a2e, roughness: 0.85, flatShading: true });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2f4f1f, roughness: 0.9, flatShading: true });
  const belly = new THREE.MeshStandardMaterial({ color: 0xc8c07a, roughness: 0.9, flatShading: true });
  const white = new THREE.MeshStandardMaterial({ color: 0xf4f1e6, roughness: 0.5 });
  const mouth = new THREE.MeshStandardMaterial({ color: 0xb03040, roughness: 0.6 });
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0xf0d020, emissive: 0x332800, roughness: 0.3 });
  const black = new THREE.MeshBasicMaterial({ color: 0x000000 });
  const sphere = new THREE.SphereGeometry(1, 12, 8);
  const scute = new THREE.ConeGeometry(0.08, 0.2, 4);
  const toothDown = new THREE.ConeGeometry(0.035, 0.13, 4).rotateX(Math.PI);
  const toothUp = new THREE.ConeGeometry(0.03, 0.11, 4);

  const body = new THREE.Group();
  croc.add(body);

  // Туловище, брюхо, гребень
  part(body, sphere, skin, 0, 0.6, 0, 0.75, 0.38, 1.4);
  part(body, sphere, belly, 0, 0.5, 0, 0.7, 0.3, 1.3);
  for (let z = -1.1; z <= 1.0; z += 0.3) {
    const top = 0.6 + 0.38 * Math.sqrt(Math.max(0, 1 - (z / 1.4) ** 2));
    for (const x of [-0.2, 0.2]) part(body, scute, dark, x, top - 0.02, z);
  }

  // Голова
  const head = new THREE.Group();
  head.position.set(0, 0.6, 1.25);
  body.add(head);
  part(head, sphere, skin, 0, 0.05, 0.2, 0.5, 0.3, 0.55);
  part(head, new THREE.BoxGeometry(0.62, 0.2, 1.4), skin, 0, 0.05, 0.95);
  part(head, sphere, skin, 0, 0.05, 1.65, 0.32, 0.12, 0.26);
  for (const x of [-0.2, 0.2]) {
    part(head, sphere, skin, x, 0.27, 0.3, 0.14, 0.11, 0.14);
    part(head, sphere, eyeMat, x, 0.31, 0.36, 0.09, 0.08, 0.08);
    part(head, sphere, black, x, 0.32, 0.43, 0.025, 0.07, 0.02);
    part(head, sphere, dark, x * 0.4, 0.17, 1.68, 0.04, 0.03, 0.04);
  }
  for (let z = 0.45; z <= 1.6; z += 0.16) {
    for (const x of [-0.29, 0.29]) part(head, toothDown, white, x, -0.08, z);
  }

  // Нижняя челюсть на шарнире
  const jaw = new THREE.Group();
  jaw.position.set(0, -0.05, 0.25);
  head.add(jaw);
  part(jaw, new THREE.BoxGeometry(0.58, 0.14, 1.45), belly, 0, -0.07, 0.72);
  part(jaw, new THREE.BoxGeometry(0.48, 0.02, 1.3), mouth, 0, 0.005, 0.7);
  for (let z = 0.3; z <= 1.35; z += 0.16) {
    for (const x of [-0.26, 0.26]) part(jaw, toothUp, white, x, 0.05, z + 0.08);
  }

  // Хвост из сегментов
  const tail = [];
  let parent = body, r = 0.42;
  const SEG = 0.55;
  for (let i = 0; i < 6; i++) {
    const seg = new THREE.Group();
    if (i === 0) seg.position.set(0, 0.55, -1.2);
    else seg.position.set(0, 0, -SEG);
    seg.rotation.x = -0.07;
    parent.add(seg);
    const geo = new THREE.CylinderGeometry(r * 0.78, r, SEG + 0.05, 7).rotateX(-Math.PI / 2).translate(0, 0, -SEG / 2);
    part(seg, geo, skin, 0, 0, 0, 1, 0.65, 1);
    part(seg, scute, dark, 0, r * 0.6, -SEG / 2);
    tail.push(seg);
    parent = seg;
    r *= 0.78;
  }

  // Лапы
  const legs = [];
  for (const [x, z, front] of [[0.62, 0.85, true], [-0.62, 0.85, true], [0.62, -0.85, false], [-0.62, -0.85, false]]) {
    const side = Math.sign(x);
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.5, z);
    body.add(pivot);
    part(pivot, new THREE.BoxGeometry(0.4, 0.2, 0.22), skin, side * 0.2, 0, 0);
    part(pivot, new THREE.CylinderGeometry(0.1, 0.09, 0.42, 6), skin, side * 0.38, -0.22, 0);
    part(pivot, new THREE.BoxGeometry(0.28, 0.08, 0.34), dark, side * 0.42, -0.43, 0.06);
    legs.push({ pivot, side, phase: front === side > 0 ? 0 : Math.PI });
  }

  finish(croc, null);

  let time = 0, gait = 0, jawOpen = 0, chompTimer = 0;
  const model = {
    mesh: croc,
    reach: 3,
    sound: 'croc',
    steps: 0,
    chomp() { chompTimer = 0.3; },
    update(car, dt) {
      const move = Math.min(1, Math.abs(car.speed) / 4);
      time += dt;
      gait += car.speed * dt * 1.8;
      model.steps = Math.floor(gait / Math.PI); // каждые пол-оборота фазы одна пара лап касается земли

      body.rotation.z = THREE.MathUtils.clamp(car.lateral * 0.012, -0.1, 0.1);
      body.position.y = Math.abs(Math.sin(gait)) * 0.05 * move;

      // Лапы по диагонали
      for (const leg of legs) {
        leg.pivot.rotation.y = Math.sin(gait + leg.phase) * 0.55 * move * leg.side;
        leg.pivot.rotation.z = Math.max(0, Math.cos(gait + leg.phase)) * 0.35 * move * leg.side;
      }
      // Хвост волной, загибается против поворота
      tail.forEach((seg, i) => {
        const wave = Math.sin(gait * 0.5 - i * 0.7) * (0.06 + 0.1 * move);
        const idle = Math.sin(time * 1.5 - i * 0.6) * 0.05 * (1 - move);
        seg.rotation.y = wave + idle - car.steer * 0.07 - car.lateral * 0.006;
      });
      head.rotation.y = car.steer * 0.18 + Math.sin(gait * 0.5) * 0.04 * move;

      // Пасть: укус, нитро, занос, иногда клацает
      chompTimer -= dt;
      let target = car.nitroActive ? 0.6 : car.drifting ? 0.3 : Math.max(0, Math.sin(time * 0.8)) ** 8 * 0.35;
      if (chompTimer > 0) target = chompTimer > 0.15 ? 0.8 : 0;
      jawOpen += (target - jawOpen) * Math.min(1, dt * (chompTimer > 0 ? 25 : 10));
      jaw.rotation.x = jawOpen;

    },
  };
  return model;
}

// ---------- Спорткар ----------

function buildCar() {
  const car = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color: 0xff6a00, metalness: 0.6, roughness: 0.35 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x111622, metalness: 0.9, roughness: 0.1 });
  const black = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.8 });

  const body = new THREE.Group();
  car.add(body);
  part(body, new THREE.BoxGeometry(1.9, 0.5, 4.3), paint, 0, 0.6, 0);
  part(body, new THREE.BoxGeometry(1.6, 0.45, 2.0), glass, 0, 1.07, -0.25);
  part(body, new THREE.BoxGeometry(1.8, 0.06, 0.35), black, 0, 1.12, -2.0);
  for (const x of [-0.75, 0.75]) part(body, new THREE.BoxGeometry(0.08, 0.3, 0.08), black, x, 0.95, -2.0);

  const headMat = new THREE.MeshBasicMaterial({ color: 0xfff6d5 });
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xff1030 });
  for (const s of [-0.65, 0.65]) {
    part(body, new THREE.BoxGeometry(0.4, 0.12, 0.05), headMat, s, 0.65, 2.16);
    part(body, new THREE.BoxGeometry(0.45, 0.1, 0.05), tailMat, s, 0.7, -2.16);
  }

  const wheelGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.28, 16).rotateZ(Math.PI / 2);
  const rimGeo = new THREE.BoxGeometry(0.3, 0.5, 0.08);
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xc0c0c0, metalness: 0.8, roughness: 0.3 });
  const wheels = [], frontPivots = [];
  for (const [x, z, front] of [[-0.95, 1.35, true], [0.95, 1.35, true], [-0.95, -1.35, false], [0.95, -1.35, false]]) {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.35, z);
    car.add(pivot);
    const w = part(pivot, wheelGeo, black);
    part(w, rimGeo, rimMat, Math.sign(x) * 0.02, 0, 0); // спица, чтобы было видно вращение
    wheels.push(w);
    if (front) frontPivots.push(pivot);
  }

  const glow = nitroGlow(car, 3.2, 5.6, 0);
  finish(car, glow);

  return {
    mesh: car,
    reach: 2.4,
    sound: 'engine',
    steps: 0,
    chomp() {},
    update(c, dt) {
      body.rotation.z = THREE.MathUtils.clamp(c.lateral * 0.012, -0.08, 0.08);
      for (const p of frontPivots) p.rotation.y = c.steer * 0.45;
      for (const w of wheels) w.rotation.x += (c.speed * dt) / 0.35;
      glow.visible = c.nitroActive;
    },
  };
}

// ---------- Драконы: Змей Горыныч и Красный дракон ----------
// Головы на шеях, крылья, хвост со стрелой. Пробел — взлёт, Shift — огонь.
// Оба строятся одной функцией buildDragon, отличаются настройками.

function buildGorynych() {
  return buildDragon({
    colors: { skin: 0x3d7a3a, dark: 0x24502a, belly: 0xd9c46a, horn: 0xe8dcc0, wing: 0x8a3a2a, eye: 0xff3a10, eyeGlow: 0x661000 },
    // [номер, сдвиг по x, разворот шеи в сторону]
    heads: [[0, -0.45, -0.45], [1, 0, 0], [2, 0.45, 0.45]],
    neckSegs: 4, wingScale: 1, fireScale: 1, reach: 3.6, fireReach: 7,
  });
}

function buildRedDragon() {
  return buildDragon({
    colors: { skin: 0xb3201a, dark: 0x5e0d0b, belly: 0xf0a040, horn: 0x2a2020, wing: 0x7a1010, eye: 0xffe020, eyeGlow: 0x664400 },
    heads: [[0, 0, 0]],
    neckSegs: 6, wingScale: 1.45, fireScale: 1.6, reach: 4, fireReach: 9, bigHorns: true,
  });
}

function buildDragon(opt) {
  const C = opt.colors;
  const root = new THREE.Group();
  const flat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, flatShading: true, ...extra });
  const skin = flat(C.skin), dark = flat(C.dark), belly = flat(C.belly), horn = flat(C.horn);
  const wingMat = flat(C.wing, { side: THREE.DoubleSide });
  const white = flat(0xf4f1e6), mouth = flat(0xb03040);
  const eyeMat = flat(C.eye, { emissive: C.eyeGlow });
  const black = new THREE.MeshBasicMaterial({ color: 0x000000 });
  const sphere = new THREE.SphereGeometry(1, 12, 8);
  const spike = new THREE.ConeGeometry(0.12, 0.35, 4);
  const toothDown = new THREE.ConeGeometry(0.03, 0.11, 4).rotateX(Math.PI);
  const toothUp = new THREE.ConeGeometry(0.025, 0.09, 4);
  const fireOuterGeo = new THREE.ConeGeometry(0.5, 3.2, 10, 1, true).rotateX(-Math.PI / 2).translate(0, 0, 1.6);
  const fireInnerGeo = new THREE.ConeGeometry(0.22, 2.0, 8, 1, true).rotateX(-Math.PI / 2).translate(0, 0, 1.0);
  const fireMat = (color, opacity) => new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  const fireOuterMat = fireMat(0xff5a10, 0.7), fireInnerMat = fireMat(0xffe060, 0.9);

  // body поднимается целиком, когда Горыныч летит
  const body = new THREE.Group();
  root.add(body);

  // Туловище, брюхо, шипы на спине
  part(body, sphere, skin, 0, 1.45, 0, 1.0, 0.85, 1.6);
  part(body, sphere, belly, 0, 1.3, 0.1, 0.9, 0.75, 1.45);
  for (let z = -1.3; z <= 1.0; z += 0.32) {
    const top = 1.45 + 0.85 * Math.sqrt(Math.max(0, 1 - (z / 1.6) ** 2));
    part(body, spike, dark, 0, top - 0.05, z);
  }

  // Шеи с головами (у Горыныча три: левая, средняя, правая)
  const heads = [];
  for (const [i, x, yaw] of opt.heads) {
    const base = new THREE.Group();
    base.position.set(x, 1.9, 1.1);
    base.rotation.set(-0.9, yaw, 0, 'YXZ'); // шея растёт вверх-вперёд и веером в стороны
    body.add(base);

    const segs = [];
    let parent = base, r = 0.26;
    const bend = 0.28 * 4 / opt.neckSegs; // общий изгиб шеи одинаковый при любой длине
    for (let s = 0; s < opt.neckSegs; s++) {
      const seg = new THREE.Group();
      if (s > 0) {
        seg.position.z = 0.5;
        seg.rotation.x = bend; // изгиб шеи вперёд, как у лебедя
      }
      parent.add(seg);
      part(seg, new THREE.CylinderGeometry(r * 0.85, r, 0.58, 7).rotateX(Math.PI / 2).translate(0, 0, 0.25), skin);
      segs.push(seg);
      parent = seg;
      r *= 1 - 0.6 / opt.neckSegs;
    }

    const head = new THREE.Group();
    head.position.z = 0.5;
    head.rotation.x = 0.06;
    parent.add(head);
    part(head, sphere, skin, 0, 0.05, 0.1, 0.3, 0.26, 0.35);
    part(head, new THREE.BoxGeometry(0.36, 0.16, 0.6), skin, 0, 0.02, 0.5);
    for (const s of [-1, 1]) {
      part(head, sphere, eyeMat, s * 0.15, 0.17, 0.25, 0.07, 0.06, 0.06);
      part(head, sphere, black, s * 0.15, 0.18, 0.3, 0.02, 0.05, 0.015);
      if (opt.bigHorns) { // длинные загнутые назад рога и шипы на скулах
        part(head, new THREE.ConeGeometry(0.08, 0.7, 5), horn, s * 0.13, 0.38, -0.2).rotation.x = -1.1;
        part(head, new THREE.ConeGeometry(0.05, 0.3, 4), horn, s * 0.26, 0.05, 0.05).rotation.set(-1.3, 0, -s * 0.6);
      } else {
        part(head, new THREE.ConeGeometry(0.06, 0.38, 5), horn, s * 0.12, 0.32, -0.05).rotation.x = -0.6;
      }
      part(head, sphere, dark, s * 0.07, 0.1, 0.79, 0.03, 0.025, 0.03);
    }
    for (let z = 0.3; z <= 0.76; z += 0.11) {
      for (const s of [-1, 1]) part(head, toothDown, white, s * 0.16, -0.08, z);
    }

    const jaw = new THREE.Group();
    jaw.position.set(0, -0.06, 0.15);
    head.add(jaw);
    part(jaw, new THREE.BoxGeometry(0.32, 0.1, 0.62), belly, 0, -0.05, 0.33);
    part(jaw, new THREE.BoxGeometry(0.26, 0.02, 0.55), mouth, 0, 0.005, 0.33);
    for (let z = 0.2; z <= 0.6; z += 0.11) {
      for (const s of [-1, 1]) part(jaw, toothUp, white, s * 0.14, 0.04, z);
    }

    // Пламя из пасти (видно только на нитро)
    const fire = new THREE.Group();
    fire.position.set(0, -0.02, 0.8);
    fire.userData.k = opt.fireScale;
    fire.visible = false;
    head.add(fire);
    for (const [g, m] of [[fireOuterGeo, fireOuterMat], [fireInnerGeo, fireInnerMat]]) {
      part(fire, g, m).userData.noShadow = true;
    }

    heads.push({ base, segs, head, jaw, fire, yaw, phase: i * 2.1, jawOpen: 0 });
  }

  // Крылья: перепонка + кость по переднему краю
  const V = (x, y) => new THREE.Vector2(x, y);
  const wingShape = new THREE.Shape([V(0, 0), V(1.4, -0.35), V(2.9, -0.2), V(3.3, 0.7), V(2.4, 0.9), V(1.7, 1.5), V(1.0, 1.15), V(0.3, 1.3), V(0, 0.9)]);
  const wingGeo = new THREE.ShapeGeometry(wingShape).rotateX(-Math.PI / 2); // перепонка уходит назад
  const boneGeo = new THREE.CylinderGeometry(0.05, 0.08, 3.0, 5).rotateZ(Math.PI / 2);
  const wings = [];
  for (const side of [1, -1]) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.75, 2.05, 0.5);
    body.add(pivot);
    const ws = opt.wingScale;
    part(pivot, wingGeo, wingMat, 0, 0, 0, side * ws, 1, ws);
    part(pivot, boneGeo, dark, side * 1.5 * ws, 0.02, 0.15 * ws, ws, 1, 1);
    wings.push({ pivot, side });
  }

  // Хвост со стрелой на конце
  const tail = [];
  let parent = body, r = 0.4;
  for (let i = 0; i < 7; i++) {
    const seg = new THREE.Group();
    if (i === 0) seg.position.set(0, 1.3, -1.4);
    else seg.position.set(0, 0, -0.6);
    seg.rotation.x = -0.06;
    parent.add(seg);
    part(seg, new THREE.CylinderGeometry(r * 0.8, r, 0.65, 7).rotateX(-Math.PI / 2).translate(0, 0, -0.3), skin, 0, 0, 0, 1, 0.75, 1);
    if (i < 6) part(seg, spike, dark, 0, r * 0.7, -0.3, 0.7, 0.7, 0.7);
    tail.push(seg);
    parent = seg;
    r *= 0.8;
  }
  part(parent, new THREE.ConeGeometry(0.32, 0.6, 4).rotateX(-Math.PI / 2), dark, 0, 0, -0.85, 1, 0.3, 1);

  // Лапы: бедро, голень, ступня с когтями
  const legs = [];
  for (const [x, z, front] of [[0.75, 0.75, true], [-0.75, 0.75, true], [0.8, -0.7, false], [-0.8, -0.7, false]]) {
    const pivot = new THREE.Group();
    pivot.position.set(x, 1.0, z);
    body.add(pivot);
    part(pivot, new THREE.CylinderGeometry(0.2, 0.16, 0.6, 6), skin, 0, -0.3, 0);
    part(pivot, new THREE.CylinderGeometry(0.14, 0.12, 0.5, 6), skin, 0, -0.75, 0.05);
    part(pivot, new THREE.BoxGeometry(0.3, 0.12, 0.45), dark, 0, -0.97, 0.12);
    for (const cx of [-0.1, 0, 0.1]) part(pivot, toothUp, white, cx, -0.98, 0.38).rotation.x = Math.PI / 2;
    legs.push({ pivot, phase: front === x > 0 ? 0 : Math.PI });
  }

  finish(root, null);

  let time = 0, gait = 0, flap = 0, chompTimer = 0, firing = false;
  const model = {
    mesh: root,
    sound: 'dragon',
    cam: { back: 12, up: 5.5, look: 2.5, orbit: 14 },
    steps: 0,
    flaps: 0,
    flying: false,
    clacks: opt.heads.length, // сколько пастей щёлкает, когда кого-то съели
    get reach() { return firing ? opt.fireReach : opt.reach; }, // огнём достаёт дальше
    chomp() { chompTimer = 0.35; },
    update(car, dt) {
      const speed = Math.abs(car.speed);
      const move = Math.min(1, speed / 4);
      time += dt;
      firing = car.firing;

      // Полёт: на скорости поднимается над дорогой
      // Высоту полёта задаёт физика (Пробел — взлёт/посадка)
      const alt = car.altitude;
      const fly = Math.min(1, alt / 4.5); // 0 — на земле, 1 — летит
      model.flying = fly > 0.3;

      gait += car.speed * dt * 1.6 * (1 - fly);
      model.steps = Math.floor(gait / Math.PI);
      body.position.y = alt + Math.sin(time * 3) * 0.12 * fly + Math.abs(Math.sin(gait)) * 0.06 * move * (1 - fly);
      body.rotation.z = THREE.MathUtils.clamp(car.lateral * 0.012, -0.15, 0.15) - car.steer * 0.15 * fly; // крен в повороте в полёте
      body.rotation.x = -0.08 * fly;

      // Лапы: шагают по земле, в полёте поджаты назад
      for (const leg of legs) {
        const walk = Math.sin(gait + leg.phase) * 0.6 * move;
        leg.pivot.rotation.x = walk * (1 - fly) + 0.9 * fly;
      }

      // Крылья: на земле лениво, в полёте мощно
      const rate = (fly > 0.3 ? 3.2 : move > 0.1 ? 2 : 0.7) * (firing ? 1.3 : 1);
      flap += dt * rate * Math.PI * 2;
      model.flaps = Math.floor(flap / (Math.PI * 2));
      const amp = 0.2 + 0.55 * Math.max(fly, move * 0.4);
      for (const w of wings) w.pivot.rotation.z = w.side * (0.3 + Math.sin(flap) * amp);

      // Хвост
      tail.forEach((seg, i) => {
        seg.rotation.y = Math.sin(time * 2 - i * 0.6) * (0.05 + 0.06 * move) - car.steer * 0.06 - car.lateral * 0.005;
      });

      // Головы живут своей жизнью: озираются, клацают, на нитро дышат огнём
      chompTimer -= dt;
      for (const h of heads) {
        h.base.rotation.y = h.yaw + Math.sin(time * 1.3 + h.phase) * 0.12 + car.steer * 0.25;
        // в полёте шеи вытянуты вперёд, а при огне головы смотрят вниз, на добычу
        h.base.rotation.x = -0.9 + 0.4 * fly + (firing ? 0.55 * fly : 0) + Math.sin(time * 1.7 + h.phase) * 0.08;
        h.segs.forEach((s, k) => { s.rotation.y = Math.sin(time * 2 + h.phase + k) * 0.06; });

        let target = firing ? 0.55 : Math.max(0, Math.sin(time * 0.9 + h.phase)) ** 10 * 0.4;
        if (chompTimer > 0) target = chompTimer > 0.17 ? 0.7 : 0;
        h.jawOpen += (target - h.jawOpen) * Math.min(1, dt * (chompTimer > 0 ? 25 : 10));
        h.jaw.rotation.x = h.jawOpen;

        h.fire.visible = firing;
        if (firing) {
          const f = 0.8 + Math.random() * 0.4, k = h.fire.userData.k;
          h.fire.scale.set(f * k, f * k, (0.8 + Math.random() * 0.5) * k);
        }
      }
    },
  };
  return model;
}

// ---------- Тираннозавр ----------
// Ходит на двух огромных ногах, туловище горизонтально, хвост — противовес голове.
// Крошечные ручки. На Пробел задирает голову и ревёт.

function buildRex() {
  const root = new THREE.Group();
  const flat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, flatShading: true, ...extra });
  const skin = flat(0x6b6a3a), dark = flat(0x3f3f22), belly = flat(0xc9b98a), stripe = flat(0x4a3a20);
  const white = flat(0xf4f1e6), mouth = flat(0xa02a35), claw = flat(0x2a241c);
  const eyeMat = flat(0xffb020, { emissive: 0x442200 });
  const black = new THREE.MeshBasicMaterial({ color: 0x000000 });
  const sphere = new THREE.SphereGeometry(1, 12, 8);
  const toothDown = new THREE.ConeGeometry(0.05, 0.2, 4).rotateX(Math.PI);
  const toothUp = new THREE.ConeGeometry(0.045, 0.16, 4);
  const clawGeo = new THREE.ConeGeometry(0.06, 0.25, 4).rotateX(Math.PI / 2);
  const HIP = 2.38;

  // body качается при шаге; ноги крепятся к root, чтобы не проваливались в землю
  const body = new THREE.Group();
  body.position.set(0, HIP, 0);
  root.add(body);

  // Туловище, брюхо, полосы, гребень
  part(body, sphere, skin, 0, 0.35, 0.2, 0.95, 1.0, 1.8);
  part(body, sphere, belly, 0, 0.05, 0.4, 0.85, 0.85, 1.55);
  for (let z = -1.0; z <= 1.2; z += 0.55) part(body, sphere, stripe, 0, 0.75, z, 0.75, 0.55, 0.12);
  for (let z = -1.3; z <= 1.4; z += 0.3) {
    const top = 0.35 + 1.0 * Math.sqrt(Math.max(0, 1 - ((z - 0.2) / 1.8) ** 2));
    part(body, new THREE.ConeGeometry(0.1, 0.25, 4), dark, 0, top, z);
  }

  // Шея и голова
  const neck = new THREE.Group();
  neck.position.set(0, 0.85, 1.6);
  body.add(neck);
  part(neck, new THREE.CylinderGeometry(0.45, 0.6, 1.0, 8).rotateX(-0.9), skin, 0, 0.2, 0.25);

  const head = new THREE.Group();
  head.position.set(0, 0.55, 0.65);
  neck.add(head);
  part(head, new THREE.BoxGeometry(0.95, 0.8, 1.1), skin, 0, 0.15, 0.35);    // затылок
  part(head, new THREE.BoxGeometry(0.8, 0.55, 1.2), skin, 0, 0.1, 1.25);     // морда
  part(head, sphere, skin, 0, 0.1, 1.85, 0.4, 0.28, 0.2);                    // кончик носа
  for (const s of [-1, 1]) {
    part(head, new THREE.BoxGeometry(0.22, 0.14, 0.45), dark, s * 0.33, 0.6, 0.55); // надбровья
    part(head, sphere, eyeMat, s * 0.44, 0.4, 0.6, 0.09, 0.1, 0.1);
    part(head, sphere, black, s * 0.5, 0.41, 0.64, 0.02, 0.08, 0.03);
    part(head, sphere, dark, s * 0.15, 0.3, 1.95, 0.05, 0.04, 0.04);             // ноздри
  }
  for (let z = 0.6; z <= 1.85; z += 0.17) {
    for (const s of [-1, 1]) part(head, toothDown, white, s * 0.34, -0.22, z);
  }

  // Нижняя челюсть на шарнире
  const jaw = new THREE.Group();
  jaw.position.set(0, -0.15, 0.2);
  head.add(jaw);
  part(jaw, new THREE.BoxGeometry(0.78, 0.3, 1.6), belly, 0, -0.18, 0.8);
  part(jaw, new THREE.BoxGeometry(0.62, 0.02, 1.45), mouth, 0, -0.02, 0.8);
  for (let z = 0.4; z <= 1.5; z += 0.17) {
    for (const s of [-1, 1]) part(jaw, toothUp, white, s * 0.31, 0.06, z);
  }

  // Крошечные ручки
  const arms = [];
  for (const s of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(s * 0.7, 0.0, 1.45);
    body.add(pivot);
    part(pivot, new THREE.CylinderGeometry(0.1, 0.08, 0.45, 5).translate(0, -0.22, 0), skin);
    const fore = new THREE.Group();
    fore.position.y = -0.42;
    fore.rotation.x = -1.1;
    pivot.add(fore);
    part(fore, new THREE.CylinderGeometry(0.07, 0.06, 0.38, 5).translate(0, -0.19, 0), skin);
    for (const cx of [-0.04, 0.04]) part(fore, clawGeo, claw, cx, -0.4, 0.04);
    arms.push({ pivot, fore, side: s });
  }

  // Хвост из сегментов
  const tail = [];
  let parent = body, r = 0.75;
  for (let i = 0; i < 8; i++) {
    const seg = new THREE.Group();
    if (i === 0) seg.position.set(0, 0.35, -1.4);
    else seg.position.set(0, 0, -0.65);
    seg.rotation.x = -0.04;
    parent.add(seg);
    part(seg, new THREE.CylinderGeometry(r * 0.8, r, 0.72, 8).rotateX(-Math.PI / 2).translate(0, 0, -0.32), skin, 0, 0, 0, 1, 0.9, 1);
    if (i % 2 === 0) part(seg, sphere, stripe, 0, r * 0.65, -0.32, r * 0.7, r * 0.3, 0.1);
    tail.push(seg);
    parent = seg;
    r *= 0.8;
  }

  // Ноги: бедро (качается в тазу), голень (сгибается в колене), ступня с когтями
  const legs = [];
  for (const [s, phase] of [[1, 0], [-1, Math.PI]]) {
    const hip = new THREE.Group();
    hip.position.set(s * 0.75, HIP, 0);
    root.add(hip);
    part(hip, sphere, skin, 0, -0.1, 0.05, 0.5, 0.75, 0.65);  // мощное бедро
    const thigh = new THREE.Group();
    hip.add(thigh);
    part(thigh, new THREE.CylinderGeometry(0.4, 0.28, 1.2, 7).translate(0, -0.6, 0), skin);
    const knee = new THREE.Group();
    knee.position.y = -1.2;
    thigh.add(knee);
    part(knee, new THREE.CylinderGeometry(0.25, 0.17, 1.2, 6).translate(0, -0.6, 0), skin);
    const foot = new THREE.Group();
    foot.position.y = -1.2;
    knee.add(foot);
    part(foot, new THREE.BoxGeometry(0.5, 0.16, 0.75), dark, 0, -0.04, 0.25);
    for (const cx of [-0.17, 0, 0.17]) part(foot, clawGeo, claw, cx, -0.06, 0.7);
    legs.push({ thigh, knee, foot, phase });
  }

  finish(root, null);

  let time = 0, gait = 0, jawOpen = 0, chompTimer = 0, roarLift = 0;
  const model = {
    mesh: root,
    reach: 4.2,
    sound: 'rex',
    cam: { back: 13, up: 6.5, look: 3, orbit: 15 },
    steps: 0,
    chomp() { chompTimer = 0.35; },
    update(car, dt) {
      const speed = Math.abs(car.speed);
      const move = Math.min(1, speed / 4);
      const run = Math.min(1, Math.max(0, (speed - 9) / 6)); // 0 — шаг, 1 — бег
      time += dt;
      gait += car.speed * dt * 0.9;
      model.steps = Math.floor(gait / Math.PI); // нога касается земли каждые пол-оборота

      // Ноги: колено вперёд, голень назад; при шаге бедро качается, колено подгибается
      for (const leg of legs) {
        const p = gait + leg.phase;
        const swing = Math.sin(p) * (0.45 + 0.2 * run) * move;
        const lift = Math.max(0, Math.cos(p)) * (0.5 + 0.4 * run) * move; // нога в воздухе — сгибаем сильнее
        leg.thigh.rotation.x = -0.35 - swing - lift * 0.4;
        leg.knee.rotation.x = 0.7 + lift;
        leg.foot.rotation.x = -(leg.thigh.rotation.x + leg.knee.rotation.x); // ступня параллельна земле
      }

      // Туловище: покачивание при шаге, на бегу наклоняется вперёд
      roarLift += ((car.roaring ? 1 : 0) - roarLift) * Math.min(1, dt * 6);
      body.position.y = HIP - Math.abs(Math.cos(gait)) * 0.12 * move + 0.08;
      body.rotation.x = 0.08 * run - 0.15 * roarLift;
      body.rotation.z = Math.sin(gait) * 0.04 * move + Math.sin(time * 30) * 0.015 * roarLift;

      // Хвост — противовес, мотается в такт шагам
      tail.forEach((seg, i) => {
        seg.rotation.y = Math.sin(gait - i * 0.5) * 0.05 * move + Math.sin(time * 1.2 - i * 0.5) * 0.04 - car.steer * 0.05;
        seg.rotation.x = -0.04 + 0.03 * run;
      });

      // Голова: смотрит в поворот, при рёве задирается вверх
      neck.rotation.y = car.steer * 0.2 + Math.sin(time * 0.7) * 0.06 * (1 - move);
      neck.rotation.x = -0.6 * roarLift + Math.sin(gait * 2) * 0.03 * move;
      head.rotation.x = -0.25 * roarLift;

      // Ручки смешно болтаются
      for (const a of arms) {
        a.pivot.rotation.x = -0.3 + Math.sin(gait * 2 + a.side) * 0.3 * move + Math.sin(time * 25) * 0.4 * roarLift;
        a.fore.rotation.x = -1.1 + Math.sin(time * 3 + a.side) * 0.15;
      }

      // Пасть
      chompTimer -= dt;
      let target = car.roaring ? 0.95 : car.nitroActive ? 0.35 : Math.max(0, Math.sin(time * 0.7)) ** 10 * 0.3;
      if (chompTimer > 0) target = chompTimer > 0.17 ? 0.8 : 0;
      jawOpen += (target - jawOpen) * Math.min(1, dt * (chompTimer > 0 ? 25 : 10));
      jaw.rotation.x = jawOpen;
    },
  };
  return model;
}

// ---------- Лев ----------
// Песочный, с пышной гривой и кисточкой на хвосте. На бегу скачет галопом,
// на Пробел прыгает на добычу дугой, вытянув лапы и раскрыв пасть.

function buildLion() {
  const root = new THREE.Group();
  const flat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, flatShading: true, ...extra });
  const fur = flat(0xd9a650), light = flat(0xf0d9a0), mane = flat(0x8a4a1c), maneDark = flat(0x6a3410);
  const nose = flat(0x4a2a20), white = flat(0xf4f1e6), mouth = flat(0xa02a35);
  const eyeMat = flat(0xf0c030, { emissive: 0x332200 });
  const black = new THREE.MeshBasicMaterial({ color: 0x000000 });
  const sphere = new THREE.SphereGeometry(1, 12, 8);
  const fang = new THREE.ConeGeometry(0.03, 0.12, 4);
  const S = 1.3; // лев чуть крупнее настоящего, чтобы смотрелся рядом с тварями

  const lion = new THREE.Group();
  lion.scale.setScalar(S);
  root.add(lion);
  const body = new THREE.Group(); // прыгает и качается целиком, вместе с лапами
  lion.add(body);

  // Туловище: грудь мощнее, живот светлее
  part(body, sphere, fur, 0, 1.05, -0.1, 0.42, 0.42, 0.95);
  part(body, sphere, fur, 0, 1.08, 0.5, 0.47, 0.48, 0.5);
  part(body, sphere, light, 0, 0.85, 0.05, 0.36, 0.25, 0.8);

  // Голова с гривой
  const head = new THREE.Group();
  head.position.set(0, 1.38, 1.0);
  body.add(head);
  part(head, sphere, mane, 0, 0, -0.08, 0.6, 0.62, 0.45);
  // лохматые пряди гривы торчат во все стороны
  const up = new THREE.Vector3(0, 0, 1), n = new THREE.Vector3();
  const tuft = new THREE.ConeGeometry(0.14, 0.45, 5).rotateX(Math.PI / 2);
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2;
    n.set(Math.sin(a), Math.cos(a), -0.5).normalize();
    const t = part(head, tuft, i % 2 ? mane : maneDark, n.x * 0.5, n.y * 0.52, -0.1 + n.z * 0.2);
    t.quaternion.setFromUnitVectors(up, n);
  }
  part(head, sphere, fur, 0, 0.02, 0.22, 0.32, 0.33, 0.3);
  part(head, new THREE.BoxGeometry(0.34, 0.2, 0.3), light, 0, -0.08, 0.47); // морда
  part(head, sphere, nose, 0, 0.03, 0.62, 0.07, 0.05, 0.04);
  for (const s of [-1, 1]) {
    part(head, sphere, eyeMat, s * 0.13, 0.14, 0.45, 0.055, 0.05, 0.03);
    part(head, sphere, black, s * 0.13, 0.14, 0.48, 0.02, 0.04, 0.01);
    part(head, sphere, fur, s * 0.24, 0.32, 0.12, 0.08, 0.08, 0.04); // уши
    part(head, fang, white, s * 0.09, -0.2, 0.56).rotation.x = Math.PI;
  }
  const jaw = new THREE.Group();
  jaw.position.set(0, -0.18, 0.3);
  head.add(jaw);
  part(jaw, new THREE.BoxGeometry(0.28, 0.08, 0.28), light, 0, -0.04, 0.15);
  part(jaw, new THREE.BoxGeometry(0.22, 0.02, 0.24), mouth, 0, 0.005, 0.15);
  for (const s of [-1, 1]) part(jaw, fang, white, s * 0.08, 0.04, 0.25);

  // Лапы: бедро и голень, мягкая ступня
  const legs = [];
  for (const [x, z, front] of [[0.25, 0.65, true], [-0.25, 0.65, true], [0.25, -0.75, false], [-0.25, -0.75, false]]) {
    const hip = new THREE.Group();
    hip.position.set(x, 1.0, z);
    body.add(hip);
    part(hip, new THREE.CylinderGeometry(0.15, 0.11, 0.55, 6).translate(0, -0.27, 0), fur);
    const knee = new THREE.Group();
    knee.position.y = -0.52;
    hip.add(knee);
    part(knee, new THREE.CylinderGeometry(0.1, 0.09, 0.45, 6).translate(0, -0.22, 0), fur);
    part(knee, new THREE.BoxGeometry(0.2, 0.08, 0.26), light, 0, -0.45, 0.05);
    // шаг: по диагонали; галоп: передние вместе, задние вместе
    legs.push({ hip, knee, front, walkPhase: front === x > 0 ? 0 : Math.PI, gallopPhase: (front ? 0 : Math.PI * 0.7) + (x > 0 ? 0.3 : 0) });
  }

  // Хвост с кисточкой
  const tail = [];
  let parent = body;
  for (let i = 0; i < 6; i++) {
    const seg = new THREE.Group();
    if (i === 0) { seg.position.set(0, 1.15, -1.0); seg.rotation.x = -0.7; } // сначала вниз-назад
    else { seg.position.z = -0.22; seg.rotation.x = 0.2; }                 // потом загибается вверх
    parent.add(seg);
    part(seg, new THREE.CylinderGeometry(0.035, 0.045, 0.24, 5).rotateX(Math.PI / 2).translate(0, 0, -0.11), fur);
    tail.push(seg);
    parent = seg;
  }
  part(parent, sphere, maneDark, 0, 0, -0.28, 0.09, 0.09, 0.14);

  finish(root, null);

  let time = 0, gait = 0, jawOpen = 0, chompTimer = 0, gallop = 0, pounce = 0;
  const model = {
    mesh: root,
    reach: 2.6,
    sound: 'lion',
    cam: { back: 8.5, up: 3.6, look: 1.4, orbit: 10 },
    steps: 0,
    chomp() { chompTimer = 0.3; },
    update(car, dt) {
      const speed = Math.abs(car.speed);
      const move = Math.min(1, speed / 4);
      time += dt;
      gallop += ((speed > 12 ? 1 : 0) - gallop) * Math.min(1, dt * 5);
      gait += car.speed * dt * (2.2 - gallop * 1.0);
      model.steps = Math.floor(gait / Math.PI);

      // Прыжок: дуга вверх, лапы вытянуты вперёд и назад
      const P = car.def.physics.lunge;
      const k = car.lungeTime > 0 ? 1 - car.lungeTime / P.time : 0; // 0..1 в прыжке
      pounce += ((car.lungeTime > 0 ? 1 : 0) - pounce) * Math.min(1, dt * 12);
      const arc = car.lungeTime > 0 ? Math.sin(k * Math.PI) * 1.1 : 0;

      body.position.y = arc + Math.abs(Math.sin(gait)) * (0.04 + 0.12 * gallop) * move;
      body.rotation.x = Math.sin(gait) * 0.12 * gallop * move + (car.lungeTime > 0 ? (k - 0.5) * 0.5 : 0);
      body.rotation.z = THREE.MathUtils.clamp(-car.steer * speed * 0.01, -0.12, 0.12);

      for (const leg of legs) {
        const p = gait + (gallop > 0.5 ? leg.gallopPhase : leg.walkPhase);
        const swing = Math.sin(p) * (0.5 + 0.35 * gallop) * move;
        const lift = Math.max(0, Math.cos(p)) * 0.6 * move;
        const stretch = pounce * (leg.front ? -1.1 : 0.9); // в прыжке передние вперёд, задние назад
        leg.hip.rotation.x = (-swing) * (1 - pounce) + stretch;
        leg.knee.rotation.x = (leg.front ? lift : -lift * 0.6) * (1 - pounce); // передние поджимаются назад
      }

      tail.forEach((seg, i) => {
        seg.rotation.y = Math.sin(time * 2.5 - i * 0.5) * (0.1 + 0.1 * move) - car.steer * 0.08;
      });
      head.rotation.y = car.steer * 0.25 + Math.sin(time * 0.6) * 0.1 * (1 - move);
      head.rotation.x = -0.15 * pounce;

      chompTimer -= dt;
      let target = pounce > 0.3 ? 0.7 : car.nitroActive ? 0.25 : Math.max(0, Math.sin(time * 0.8)) ** 10 * 0.4;
      if (chompTimer > 0) target = chompTimer > 0.15 ? 0.7 : 0;
      jawOpen += (target - jawOpen) * Math.min(1, dt * (chompTimer > 0 ? 25 : 10));
      jaw.rotation.x = jawOpen;
    },
  };
  return model;
}
