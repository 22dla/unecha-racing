import * as THREE from 'three';

// Модели игрока. Каждая build() возвращает:
//   mesh    — объект Three.js, смотрит вдоль +Z
//   reach   — на каком расстоянии впереди центра "рот"/бампер (для поедания)
//   sound   — набор звуков: 'engine' (мотор, визг шин) или 'croc' (шаги, рык, шипение)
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

// ---------- Змей Горыныч ----------
// Три головы на шеях, крылья, хвост со стрелой. На скорости взлетает, на нитро дышит огнём.

function buildGorynych() {
  const root = new THREE.Group();
  const flat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, flatShading: true, ...extra });
  const skin = flat(0x3d7a3a), dark = flat(0x24502a), belly = flat(0xd9c46a), horn = flat(0xe8dcc0);
  const wingMat = flat(0x8a3a2a, { side: THREE.DoubleSide });
  const white = flat(0xf4f1e6), mouth = flat(0xb03040);
  const eyeMat = flat(0xff3a10, { emissive: 0x661000 });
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

  // Три шеи с головами: левая, средняя, правая
  const heads = [];
  for (const [i, x, yaw] of [[0, -0.45, -0.45], [1, 0, 0], [2, 0.45, 0.45]]) {
    const base = new THREE.Group();
    base.position.set(x, 1.9, 1.1);
    base.rotation.set(-0.9, yaw, 0, 'YXZ'); // шея растёт вверх-вперёд и веером в стороны
    body.add(base);

    const segs = [];
    let parent = base, r = 0.26;
    for (let s = 0; s < 4; s++) {
      const seg = new THREE.Group();
      if (s > 0) {
        seg.position.z = 0.5;
        seg.rotation.x = 0.28; // изгиб шеи вперёд, как у лебедя
      }
      parent.add(seg);
      part(seg, new THREE.CylinderGeometry(r * 0.85, r, 0.58, 7).rotateX(Math.PI / 2).translate(0, 0, 0.25), skin);
      segs.push(seg);
      parent = seg;
      r *= 0.85;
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
      part(head, new THREE.ConeGeometry(0.06, 0.38, 5), horn, s * 0.12, 0.32, -0.05).rotation.x = -0.6;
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
    part(pivot, wingGeo, wingMat, 0, 0, 0, side, 1, 1);
    part(pivot, boneGeo, dark, side * 1.5, 0.02, 0.15);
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
    get reach() { return firing ? 7 : 3.6; }, // огнём достаёт дальше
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
          const f = 0.8 + Math.random() * 0.4;
          h.fire.scale.set(f, f, 0.8 + Math.random() * 0.5);
        }
      }
    },
  };
  return model;
}