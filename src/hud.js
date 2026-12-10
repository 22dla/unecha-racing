// Интерфейс: спидометр, нитро, название улицы, очки дрифта, миникарта.
const MAP_RES = 2048;     // разрешение заранее нарисованной карты
const MINIMAP_VIEW = 400; // сколько метров видно на миникарте

export class Hud {
  constructor(world, map) {
    this.el = (id) => document.getElementById(id);
    this.speed = this.el('speed');
    this.nitroFill = this.el('nitro-fill');
    this.status = this.el('status');
    this.street = this.el('street');
    this.drift = this.el('drift');
    this.mini = this.el('minimap').getContext('2d');
    this.driftScore = 0;
    this.driftShowTimer = 0;
    this.el('mapinfo').textContent = `${map.name} · ${map.source}` + (map.attribution ? ` · ${map.attribution}` : '');
    this.prerenderMap(world);
  }

  prerenderMap(world) {
    const b = world.bounds;
    const size = Math.max(b.maxX - b.minX, b.maxZ - b.minZ) + 200;
    this.ox = b.minX - 100;
    this.oz = b.minZ - 100;
    this.scale = MAP_RES / size;
    const cv = document.createElement('canvas');
    cv.width = cv.height = MAP_RES;
    const ctx = cv.getContext('2d');
    ctx.lineCap = ctx.lineJoin = 'round';
    const path = (pts, close) => {
      ctx.beginPath();
      pts.forEach(([x, z], i) => {
        const px = (x - this.ox) * this.scale, pz = (z - this.oz) * this.scale;
        i ? ctx.lineTo(px, pz) : ctx.moveTo(px, pz);
      });
      if (close) ctx.closePath();
    };
    const AREA_COLORS = { water: '#3d7fb8', forest: '#2f5a2a', park: '#3f7a35' };
    for (const a of world.map.areas) {
      if (!AREA_COLORS[a.kind]) continue;
      ctx.fillStyle = AREA_COLORS[a.kind];
      path(a.pts, true);
      ctx.fill();
    }
    ctx.fillStyle = '#5c6470';
    for (const b of world.map.buildings) {
      if (b.type === 'fence') continue;
      path(b.pts, true);
      ctx.fill();
    }
    for (const r of world.roads) {
      ctx.strokeStyle = r.surface === 'dirt' ? '#a58b62' : '#e8eef5';
      ctx.lineWidth = Math.max(1.5, r.w * this.scale);
      path(r.pts);
      ctx.stroke();
    }
    this.mapCanvas = cv;
  }

  update(dt, car) {
    this.speed.textContent = Math.round(Math.abs(car.speed) * 3.6);
    this.nitroFill.style.width = `${car.nitro * 100}%`;
    this.status.textContent = car.nitroActive ? 'НИТРО' : car.road ? '' : 'ОБОЧИНА';
    this.street.textContent = car.road?.name || '';

    // Очки за дрифт
    if (car.drifting) {
      this.driftScore += Math.abs(car.lateral) * Math.abs(car.speed) * dt * 0.5;
      this.driftShowTimer = 1.5;
    } else {
      this.driftShowTimer -= dt;
      if (this.driftShowTimer <= 0) this.driftScore = 0;
    }
    this.drift.textContent = this.driftScore > 1 ? `ДРИФТ ${Math.round(this.driftScore)}` : '';

    this.drawMinimap(car);
  }

  drawMinimap(car) {
    const ctx = this.mini, W = 200;
    ctx.save();
    ctx.clearRect(0, 0, W, W);
    ctx.beginPath();
    ctx.arc(W / 2, W / 2, W / 2, 0, Math.PI * 2);
    ctx.clip();
    const view = MINIMAP_VIEW * this.scale;
    const cx = (car.pos.x - this.ox) * this.scale, cz = (car.pos.z - this.oz) * this.scale;
    ctx.drawImage(this.mapCanvas, cx - view / 2, cz - view / 2, view, view, 0, 0, W, W);
    // Стрелка машины
    ctx.translate(W / 2, W / 2);
    ctx.rotate(Math.PI - car.heading);
    ctx.fillStyle = '#ff6a00';
    ctx.beginPath();
    ctx.moveTo(0, -8); ctx.lineTo(6, 7); ctx.lineTo(-6, 7);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}
