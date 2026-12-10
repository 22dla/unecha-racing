import * as THREE from 'three';

// Модели игрока. Каждая build() возвращает:
//   mesh    — объект Three.js, смотрит вдоль +Z
//   reach   — на каком расстоянии впереди центра "рот"/бампер (для поедания)
//   sound   — набор звуков: 'engine' (мотор, визг шин) или 'croc' (шаги, рык, шипение)
//   steps   — счётчик шагов (для звука шагов), у машины не меняется
//   update(car, dt) — анимация по состоянию машины (скорость, руль, занос, нитро)
//   chomp() — реакция на съеденное животное
export const MODELS = [
  { id: 'croc', name: 'Крокодил', build: buildCroc },
  { id: 'car', name: 'Спорткар', build: buildCar },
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
  root.traverse((o) => { if (o.isMesh && o !== glow) o.castShadow = true; });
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

  const glow = nitroGlow(croc, 3.2, 6.5, -0.5);
  finish(croc, glow);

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

      glow.visible = car.nitroActive;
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
