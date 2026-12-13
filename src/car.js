import * as THREE from 'three';
import { MODELS } from './models.js';

// Игрок. Две физики:
//  • машина (спорткар): инерция, занос на ручнике, нитро;
//  • ходьба (крокодил, Горыныч, тираннозавр): разворот на месте, без заносов, умения на Shift/Пробел.
// Какая физика у модели — задаётся в models.js (поле physics). Внешний вид — там же.

// --- машина ---
const MAX_SPEED = 55;        // м/с ≈ 200 км/ч
const NITRO_MAX_SPEED = 72;  // м/с ≈ 260 км/ч
const ACCEL = 16;
const NITRO_ACCEL = 14;
const BRAKE = 32;
const REVERSE_MAX = 12;
const ROLLING = 2.5;
const STEER_RATE = 2.0;      // рад/с на малой скорости

export class Car {
  constructor(scene, modelId) {
    this.pos = new THREE.Vector3();
    this.heading = 0;                 // 0 = смотрит вдоль +Z
    this.vel = new THREE.Vector2();   // (x, z) в мире
    this.steer = 0;
    this.speed = 0;                   // продольная скорость, м/с
    this.lateral = 0;                 // боковая скорость, м/с
    this.nitro = 1;                   // шкала умения: нитро / спринт / огонь
    this.nitroActive = false;         // умение сейчас работает (для анимации и звука)
    this.drifting = false;
    this.road = null;
    this.status = '';                 // надпись под спидометром

    // ходьба
    this.altitude = 0;                // высота полёта (Горыныч)
    this.flying = false;
    this.firing = false;
    this.lungeTime = 0;
    this.lungeCooldown = 0;
    this.roarTime = 0;                // тираннозавр: сколько ещё длится рёв
    this.roarCooldown = 0;
    this.roarId = 0;                  // растёт с каждым рёвом — так животные узнают о новом рёве
    this.roarRadius = 0;

    this.scene = scene;
    this.setModel(modelId);
  }

  // Смена модели — меняется и вид, и физика
  setModel(id) {
    const def = MODELS.find((m) => m.id === id) || MODELS[0];
    if (this.mesh) {
      this.scene.remove(this.mesh);
      this.mesh.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
    }
    this.def = def;
    this.modelId = def.id;
    this.model = def.build();
    this.mesh = this.model.mesh;
    this.scene.add(this.mesh);
    this.updateVisuals(0);
  }

  get reach() { return this.model.reach; }
  chomp() { this.model.chomp(); }

  reset(pos, heading) {
    this.pos.copy(pos);
    this.heading = heading;
    this.vel.set(0, 0);
    this.speed = 0;
    this.steer = 0;
    this.altitude = 0;
    this.flying = false;
    this.nitro = 1;
    this.roarTime = 0;
    this.roarCooldown = 0;
  }

  update(dt, input, world) {
    this.road = world.roadAt(this.pos.x, this.pos.z);
    if (this.def.physics) this.updateWalk(dt, input, world, this.def.physics);
    else this.updateCar(dt, input, world);
    this.move(dt, world);
    this.updateVisuals(dt);
  }

  // ---------- Физика машины ----------
  updateCar(dt, input, world) {
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const rx = fz, rz = -fx;
    let vF = this.vel.x * fx + this.vel.y * fz;
    let vR = this.vel.x * rx + this.vel.y * rz;
    // На арене дорог нет — там везде можно гнать
    const onRoad = !world.hasRoads || !!this.road;

    this.nitroActive = input.nitro && input.throttle > 0 && this.nitro > 0;
    if (this.nitroActive) this.nitro = Math.max(0, this.nitro - dt / 4);
    else this.nitro = Math.min(1, this.nitro + dt / 25);

    const dirt = this.road?.surface === 'dirt';
    let maxF = this.nitroActive ? NITRO_MAX_SPEED : MAX_SPEED;
    if (!onRoad) maxF *= 0.45;
    else if (dirt) maxF *= 0.75;

    if (input.throttle) {
      const k = Math.max(0, 1 - Math.max(0, vF) / maxF);
      vF += (ACCEL + (this.nitroActive ? NITRO_ACCEL : 0)) * Math.min(1, 1.6 * k) * dt;
    } else if (input.brake) {
      if (vF > 1) vF -= BRAKE * dt;
      else vF = Math.max(vF - ACCEL * 0.6 * dt, -REVERSE_MAX);
    } else {
      vF -= Math.sign(vF) * Math.min(Math.abs(vF), ROLLING * dt);
    }
    if (vF > maxF) vF -= (vF - maxF) * 1.5 * dt;
    if (input.handbrake) vF -= Math.sign(vF) * Math.min(Math.abs(vF), 7 * dt);

    // Сцепление (занос)
    const grip = input.handbrake ? 1.0 : !onRoad ? 3.5 : dirt ? 4.5 : 6;
    vR *= Math.exp(-grip * dt);
    this.drifting = Math.abs(vR) > 4 && Math.abs(vF) > 8;

    // Руль: плавный, слабее на высокой скорости
    this.steer += (input.steer - this.steer) * Math.min(1, dt * 8);
    const lowSpeed = Math.min(1, Math.abs(vF) / 6);
    const highSpeed = 1 / (1 + Math.abs(vF) / 35);
    this.heading += this.steer * STEER_RATE * lowSpeed * highSpeed * (input.handbrake ? 1.6 : 1) * Math.sign(vF || 1) * dt;

    this.vel.set(fx * vF + rx * vR, fz * vF + rz * vR);
    this.speed = vF;
    this.lateral = vR;
    this.status = this.nitroActive ? 'НИТРО' : onRoad ? '' : 'ОБОЧИНА';
  }

  // ---------- Физика ходьбы ----------
  // Скорость быстро догоняет желаемую, поворот на месте, движение строго туда, куда смотрит морда.
  updateWalk(dt, input, world, P) {
    const pressedSpace = input.wasPressed ? input.wasPressed('Space') : false;
    this.lungeTime -= dt;
    this.lungeCooldown -= dt;
    this.roarTime -= dt;
    this.roarCooldown -= dt;

    // Пробел: взлёт/посадка (Горыныч), бросок (крокодил) или рёв (тираннозавр)
    if (pressedSpace && P.roar && this.roarCooldown <= 0) {
      this.roarTime = P.roar.time;
      this.roarCooldown = P.roar.cooldown;
      this.roarRadius = P.roar.radius;
      this.roarId++;
    }
    const roaring = this.roarTime > 0;
    if (pressedSpace && P.fly) this.flying = !this.flying;
    if (pressedSpace && P.lunge && this.lungeCooldown <= 0) {
      this.lungeTime = P.lunge.time;
      this.lungeCooldown = P.lunge.cooldown;
    }
    const lunging = this.lungeTime > 0;

    // Shift: огонь (Горыныч) или спринт (крокодил), тратит шкалу
    const special = input.nitro && this.nitro > 0 && (P.fire || input.throttle > 0);
    if (special) this.nitro = Math.max(0, this.nitro - dt / P.specialTime);
    else this.nitro = Math.min(1, this.nitro + dt / P.recharge);
    this.firing = !!P.fire && special;
    const sprint = !P.fire && special;
    this.nitroActive = special || lunging || roaring;
    this.roaring = roaring;

    // Высота полёта
    const altTarget = this.flying ? P.fly.alt : 0;
    this.altitude += Math.sign(altTarget - this.altitude) * Math.min(Math.abs(altTarget - this.altitude), P.fly ? P.fly.climb * dt : 0);
    const airborne = this.altitude > 1;

    // Желаемая скорость
    let target = 0;
    if (input.throttle) target = airborne ? P.fly.speed : sprint ? P.sprint : P.walk;
    else if (input.brake) target = -P.back;
    if (lunging) target = P.lunge.speed;
    if (roaring) target *= 0.3; // ревёт, почти стоя на месте
    const accel = airborne ? P.accel * 0.6 : P.accel;
    const diff = target - this.speed;
    // тормозим резче, чем разгоняемся
    const maxStep = (Math.sign(diff) !== Math.sign(this.speed) && this.speed !== 0 ? accel * 2 : accel) * dt;
    this.speed += Math.max(-maxStep, Math.min(maxStep, diff));

    // Поворот на месте с постоянной скоростью
    this.steer += (input.steer - this.steer) * Math.min(1, dt * 12);
    const turnRate = airborne ? P.fly.turn : P.turn * (lunging ? 0.3 : sprint ? 0.75 : 1);
    this.heading += this.steer * turnRate * dt;

    this.vel.set(Math.sin(this.heading) * this.speed, Math.cos(this.heading) * this.speed);
    this.lateral = 0;
    this.drifting = false;
    this.status = this.firing ? 'ОГОНЬ!' : roaring ? 'РЁВ!' : lunging ? 'БРОСОК!' : sprint ? 'СПРИНТ' : airborne ? 'ПОЛЁТ' : '';
  }

  // ---------- Движение со столкновениями ----------
  move(dt, world) {
    const alt = this.altitude;
    const blocked = (x, z) => world.collides(x, z, alt);
    const nfx = Math.sin(this.heading), nfz = Math.cos(this.heading);
    const hit = (x, z) => blocked(x, z) || blocked(x + nfx * 3, z + nfz * 3) || blocked(x - nfx * 2, z - nfz * 2);
    const { x: px, z: pz } = this.pos;
    const nx = px + this.vel.x * dt;
    const nz = pz + this.vel.y * dt;

    // Если развернулись носом/хвостом в стену, даём отойти от неё, иначе застрянем навсегда
    const frontIn = blocked(px + nfx * 3, pz + nfz * 3);
    const backIn = blocked(px - nfx * 2, pz - nfz * 2);
    const escape = blocked(px, pz)
      || (frontIn && !backIn && this.speed < 0)
      || (backIn && !frontIn && this.speed > 0);

    if (escape || !hit(nx, nz)) {
      this.pos.x = nx;
      this.pos.z = nz;
    } else if (!hit(nx, pz)) {
      this.pos.x = nx; // скользим вдоль стены
      this.vel.y *= -0.2;
    } else if (!hit(px, nz)) {
      this.pos.z = nz;
      this.vel.x *= -0.2;
    } else {
      this.vel.multiplyScalar(-0.3);
      if (this.def.physics) this.speed = 0;
    }
  }

  updateVisuals(dt) {
    this.mesh.position.copy(this.pos);
    this.mesh.rotation.y = this.heading;
    this.model.update(this, dt);
  }
}
