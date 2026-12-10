import * as THREE from 'three';

// Аркадная физика: вперёд (vF) + боковая скорость (vR).
// Боковая скорость гасится "сцеплением" (grip). На ручнике сцепление падает,
// и машина уходит в занос.
const MAX_SPEED = 55;        // м/с ≈ 200 км/ч
const NITRO_MAX_SPEED = 72;  // м/с ≈ 260 км/ч
const ACCEL = 16;
const NITRO_ACCEL = 14;
const BRAKE = 32;
const REVERSE_MAX = 12;
const ROLLING = 2.5;
const STEER_RATE = 2.0;      // рад/с на малой скорости

export class Car {
  constructor(scene) {
    this.pos = new THREE.Vector3();
    this.heading = 0;                 // 0 = смотрит вдоль +Z
    this.vel = new THREE.Vector2();   // (x, z) в мире
    this.steer = 0;
    this.speed = 0;                   // продольная скорость, м/с
    this.lateral = 0;                 // боковая скорость, м/с
    this.nitro = 1;
    this.nitroActive = false;
    this.drifting = false;
    this.road = null;

    this.mesh = buildCarMesh();
    this.body = this.mesh.getObjectByName('body');
    this.frontPivots = this.mesh.userData.frontPivots;
    this.wheels = this.mesh.userData.wheels;
    this.glow = this.mesh.userData.glow;
    scene.add(this.mesh);
  }

  reset(pos, heading) {
    this.pos.copy(pos);
    this.heading = heading;
    this.vel.set(0, 0);
    this.steer = 0;
  }

  update(dt, input, world) {
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const rx = fz, rz = -fx;
    let vF = this.vel.x * fx + this.vel.y * fz;
    let vR = this.vel.x * rx + this.vel.y * rz;

    this.road = world.roadAt(this.pos.x, this.pos.z);
    const onRoad = !!this.road;

    // Нитро
    this.nitroActive = input.nitro && input.throttle > 0 && this.nitro > 0;
    if (this.nitroActive) this.nitro = Math.max(0, this.nitro - dt / 4);
    else this.nitro = Math.min(1, this.nitro + dt / 25);

    const dirt = this.road?.surface === 'dirt';
    let maxF = this.nitroActive ? NITRO_MAX_SPEED : MAX_SPEED;
    if (!onRoad) maxF *= 0.45;
    else if (dirt) maxF *= 0.75;

    // Газ / тормоз / задний ход
    if (input.throttle) {
      const k = Math.max(0, 1 - Math.max(0, vF) / maxF);
      vF += (ACCEL + (this.nitroActive ? NITRO_ACCEL : 0)) * Math.min(1, 1.6 * k) * dt;
    } else if (input.brake) {
      if (vF > 1) vF -= BRAKE * dt;
      else vF = Math.max(vF - ACCEL * 0.6 * dt, -REVERSE_MAX);
    } else {
      vF -= Math.sign(vF) * Math.min(Math.abs(vF), ROLLING * dt);
    }
    if (vF > maxF) vF -= (vF - maxF) * 1.5 * dt; // плавно сбрасываем лишнюю скорость
    if (input.handbrake) vF -= Math.sign(vF) * Math.min(Math.abs(vF), 7 * dt);

    // Сцепление (занос)
    const grip = input.handbrake ? 1.0 : !onRoad ? 3.5 : dirt ? 4.5 : 6;
    vR *= Math.exp(-grip * dt);
    this.drifting = Math.abs(vR) > 4 && Math.abs(vF) > 8;

    // Руль: плавный, слабее на высокой скорости
    this.steer += (input.steer - this.steer) * Math.min(1, dt * 8);
    const lowSpeed = Math.min(1, Math.abs(vF) / 6);
    const highSpeed = 1 / (1 + Math.abs(vF) / 35);
    const turn = this.steer * STEER_RATE * lowSpeed * highSpeed * (input.handbrake ? 1.6 : 1) * Math.sign(vF || 1);
    this.heading += turn * dt;

    this.vel.set(fx * vF + rx * vR, fz * vF + rz * vR);
    this.speed = vF;
    this.lateral = vR;

    // Движение + столкновение со зданиями (проверяем центр и нос машины)
    const nx = this.pos.x + this.vel.x * dt;
    const nz = this.pos.z + this.vel.y * dt;
    const nfx = Math.sin(this.heading), nfz = Math.cos(this.heading);
    if (world.collides(nx, nz) || world.collides(nx + nfx * 2, nz + nfz * 2)
        || world.collides(nx - nfx * 2, nz - nfz * 2)) {
      this.vel.multiplyScalar(-0.3);
    } else {
      this.pos.x = nx;
      this.pos.z = nz;
    }

    this.updateVisuals(dt);
  }

  updateVisuals(dt) {
    this.mesh.position.copy(this.pos);
    this.mesh.rotation.y = this.heading;
    this.body.rotation.z = THREE.MathUtils.clamp(this.lateral * 0.012, -0.08, 0.08);
    for (const p of this.frontPivots) p.rotation.y = this.steer * 0.45;
    for (const w of this.wheels) w.rotation.x += (this.speed * dt) / 0.35;
    this.glow.visible = this.nitroActive;
  }
}

function buildCarMesh() {
  const car = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color: 0xff6a00, metalness: 0.6, roughness: 0.35 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x111622, metalness: 0.9, roughness: 0.1 });
  const black = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.8 });

  const body = new THREE.Group();
  body.name = 'body';
  car.add(body);

  const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.5, 4.3), paint);
  chassis.position.y = 0.6;
  body.add(chassis);

  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.45, 2.0), glass);
  cabin.position.set(0, 1.07, -0.25);
  body.add(cabin);

  const spoiler = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.06, 0.35), black);
  spoiler.position.set(0, 1.12, -2.0);
  body.add(spoiler);

  const headMat = new THREE.MeshBasicMaterial({ color: 0xfff6d5 });
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xff1030 });
  for (const s of [-0.65, 0.65]) {
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, 0.05), headMat);
    h.position.set(s, 0.65, 2.16);
    body.add(h);
    const t = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.1, 0.05), tailMat);
    t.position.set(s, 0.7, -2.16);
    body.add(t);
  }

  // Неоновая подсветка днища, загорается при нитро
  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(3.2, 5.6).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xff3df0, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  glow.position.y = 0.14;
  glow.visible = false;
  car.add(glow);

  // Колёса
  const wheelGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.28, 16).rotateZ(Math.PI / 2);
  const wheels = [], frontPivots = [];
  for (const [x, z, front] of [[-0.95, 1.35, true], [0.95, 1.35, true], [-0.95, -1.35, false], [0.95, -1.35, false]]) {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.35, z);
    const w = new THREE.Mesh(wheelGeo, black);
    pivot.add(w);
    car.add(pivot);
    wheels.push(w);
    if (front) frontPivots.push(pivot);
  }

  car.traverse((o) => { if (o.isMesh && o !== glow) o.castShadow = true; });
  car.userData = { wheels, frontPivots, glow };
  return car;
}
