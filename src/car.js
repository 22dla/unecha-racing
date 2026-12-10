import * as THREE from 'three';
import { MODELS } from './models.js';

// Аркадная физика: вперёд (vF) + боковая скорость (vR).
// Боковая скорость гасится "сцеплением" (grip). На ручнике сцепление падает,
// и игрок уходит в занос. Внешний вид — в models.js.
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
    this.nitro = 1;
    this.nitroActive = false;
    this.drifting = false;
    this.road = null;

    this.scene = scene;
    this.setModel(modelId);
  }

  // Смена модели (крокодил, спорткар...) — физика остаётся той же
  setModel(id) {
    const def = MODELS.find((m) => m.id === id) || MODELS[0];
    if (this.mesh) {
      this.scene.remove(this.mesh);
      this.mesh.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
    }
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

    // Движение + столкновение со зданиями (проверяем центр, морду и основание хвоста)
    const nfx = Math.sin(this.heading), nfz = Math.cos(this.heading);
    const hit = (x, z) => world.collides(x, z) || world.collides(x + nfx * 3, z + nfz * 3)
      || world.collides(x - nfx * 2, z - nfz * 2);
    const { x: px, z: pz } = this.pos;
    const nx = px + this.vel.x * dt;
    const nz = pz + this.vel.y * dt;

    // Если развернулись носом/хвостом в стену, даём отъехать от неё, иначе застрянем навсегда
    const frontIn = world.collides(px + nfx * 3, pz + nfz * 3);
    const backIn = world.collides(px - nfx * 2, pz - nfz * 2);
    const escape = world.collides(px, pz)
      || (frontIn && !backIn && this.speed < 0)
      || (backIn && !frontIn && this.speed > 0);

    if (escape || !hit(nx, nz)) {
      this.pos.x = nx;
      this.pos.z = nz;
    } else if (!hit(nx, pz)) {
      // Скользим вдоль стены по X
      this.pos.x = nx;
      this.vel.y *= -0.2;
    } else if (!hit(px, nz)) {
      // Скользим вдоль стены по Z
      this.pos.z = nz;
      this.vel.x *= -0.2;
    } else {
      this.vel.multiplyScalar(-0.3);
    }

    this.updateVisuals(dt);
  }

  updateVisuals(dt) {
    this.mesh.position.copy(this.pos);
    this.mesh.rotation.y = this.heading;
    this.model.update(this, dt);
  }
}