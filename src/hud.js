// Интерфейс: очки, спидометр, нитро, название улицы, дрифт, всплывашки, миникарта.
const MAP_RES = 2048;     // разрешение заранее нарисованной карты
const MINIMAP_VIEW = 400; // сколько метров видно на миникарте
const COMBO_TIME = 4;     // секунд между поеданиями, чтобы комбо не сбросилось

export class Hud {
  constructor(world, map) {
    this.el = (id) => document.getElementById(id);
    this.speed = this.el('speed');
    this.nitroFill = this.el('nitro-fill');
    this.status = this.el('status');
    this.street = this.el('street');
    this.drift = this.el('drift');
    this.scoreEl = this.el('score');
    this.popup = this.el('popup');
    this.mini = this.el('minimap').getContext('2d');
    this.el('mapinfo').textContent = [map.name, map.source, map.attribution].filter(Boolean).join(' · ');
    this.prerenderMap(world);
    this.resetScore();
  }

  resetScore() {
    this.score = 0;
    this.eaten = 0;
    this.combo = 0;
    this.sinceEat = Infinity;
    this.driftScore = 0;
    this.driftShowTimer = 0;
    this.popupTimer = 0;
  }

  // Вызывается, когда игрок кого-то съел
  addEat(type) {
    this.combo = this.sinceEat < COMBO_TIME ? this.combo + 1 : 1;
    this.sinceEat = 0;
    const pts = type.points * this.combo;
    this.score += pts;
    this.eaten++;
    this.showPopup(`+${pts} ${type.name}!` + (this.combo > 1 ? ` ×${this.combo}` : ''));
  }

  showPopup(text) {
    this.popup.textContent = text;
    this.popupTimer = 1.6;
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
    const AREA_COLORS = { arena: '#b49a62', grass: '#6f9a45', meadow: '#7fa84f', scrub: '#5f7f40', farmland: '#a09a5a', flowers: '#c8b850', water: '#3d7fb8', forest: '#2f5a2a', park: '#3f7a35' };
    for (const a of world.map.areas) {
      if (!AREA_COLORS[a.kind]) continue;
      ctx.fillStyle = AREA_COLORS[a.kind];
      path(a.pts, true);
      ctx.fill();
    }
    ctx.fillStyle = '#5c6470';
    for (const bl of world.map.buildings) {
      path(bl.pts, true);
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

  update(dt, car, animals) {
    this.speed.textContent = Math.round(Math.abs(car.speed) * 3.6);
    this.nitroFill.style.width = `${car.nitro * 100}%`;
    this.status.textContent = car.status;
    this.street.textContent = car.road?.name || '';

    // Дрифт: очки копятся, пока заносит, и зачисляются, когда занос закончился
    if (car.drifting) {
      this.driftScore += Math.abs(car.lateral) * Math.abs(car.speed) * dt * 0.05;
      this.driftShowTimer = 1.5;
    } else if (this.driftShowTimer > 0) {
      this.driftShowTimer -= dt;
      if (this.driftShowTimer <= 0) {
        const pts = Math.round(this.driftScore);
        if (pts > 0) {
          this.score += pts;
          this.showPopup(`+${pts} за дрифт`);
        }
        this.driftScore = 0;
      }
    }
    this.drift.textContent = this.driftScore >= 1 ? `ДРИФТ ${Math.round(this.driftScore)}` : '';

    this.sinceEat += dt;
    const comboLeft = this.combo > 1 && this.sinceEat < COMBO_TIME ? ` · комбо ×${this.combo}` : '';
    this.scoreEl.innerHTML = `ОЧКИ ${this.score}<small>съедено: ${this.eaten}${comboLeft}</small>`;

    this.popupTimer -= dt;
    this.popup.style.opacity = Math.max(0, Math.min(1, this.popupTimer * 2));
    this.popup.style.transform = `translateX(-50%) translateY(${Math.max(0, 1.6 - this.popupTimer) * -25}px)`;

    this.drawMinimap(car, animals);
  }

  drawMinimap(car, animals) {
    const ctx = this.mini, W = 200, k = W / MINIMAP_VIEW;
    ctx.save();
    ctx.clearRect(0, 0, W, W);
    ctx.beginPath();
    ctx.arc(W / 2, W / 2, W / 2, 0, Math.PI * 2);
    ctx.clip();
    const view = MINIMAP_VIEW * this.scale;
    const cx = (car.pos.x - this.ox) * this.scale, cz = (car.pos.z - this.oz) * this.scale;
    ctx.drawImage(this.mapCanvas, cx - view / 2, cz - view / 2, view, view, 0, 0, W, W);

    // Животные — жёлтые точки
    ctx.fillStyle = '#ffd21f';
    for (const a of animals) {
      const px = W / 2 + (a.x - car.pos.x) * k, pz = W / 2 + (a.z - car.pos.z) * k;
      if (px < 0 || pz < 0 || px > W || pz > W) continue;
      ctx.beginPath();
      ctx.arc(px, pz, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Стрелка игрока
    ctx.translate(W / 2, W / 2);
    ctx.rotate(Math.PI - car.heading);
    ctx.fillStyle = '#ff3d3d';
    ctx.beginPath();
    ctx.moveTo(0, -8); ctx.lineTo(6, 7); ctx.lineTo(-6, 7);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}
