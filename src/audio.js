// Звуки синтезируются на лету через Web Audio — файлы не нужны.
// Браузер разрешает звук только после действия игрока (клик/клавиша), поэтому unlock().

const GEARS = [0, 35, 70, 110, 155, 205, 999]; // границы передач, км/ч

export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem('muted') === '1';
    const unlock = () => this.unlock();
    addEventListener('keydown', unlock);
    addEventListener('pointerdown', unlock);
  }

  unlock() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.build();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  toggleMute() {
    this.muted = !this.muted;
    localStorage.setItem('muted', this.muted ? '1' : '0');
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.5, this.ctx.currentTime, 0.05);
  }

  build() {
    const c = this.ctx;
    this.master = c.createGain();
    this.master.gain.value = this.muted ? 0 : 0.5;
    this.master.connect(c.destination);

    // Белый шум — для хруста и шороха мотора
    this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    // Мотор: пила + саб-октава квадратом + шум, через фильтр
    this.engFilter = c.createBiquadFilter();
    this.engFilter.type = 'lowpass';
    this.engFilter.frequency.value = 600;
    this.engFilter.Q.value = 3;
    this.engGain = c.createGain();
    this.engGain.gain.value = 0;
    this.engFilter.connect(this.engGain).connect(this.master);

    this.osc1 = c.createOscillator();
    this.osc1.type = 'sawtooth';
    this.osc2 = c.createOscillator();
    this.osc2.type = 'square';
    const subGain = c.createGain();
    subGain.gain.value = 0.5;
    this.osc1.connect(this.engFilter);
    this.osc2.connect(subGain).connect(this.engFilter);

    const rumble = c.createBufferSource();
    rumble.buffer = this.noise;
    rumble.loop = true;
    const rumbleFilter = c.createBiquadFilter();
    rumbleFilter.type = 'lowpass';
    rumbleFilter.frequency.value = 200;
    const rumbleGain = c.createGain();
    rumbleGain.gain.value = 0.35;
    rumble.connect(rumbleFilter).connect(rumbleGain).connect(this.engFilter);

    this.osc1.start();
    this.osc2.start();
    rumble.start();
  }

  // Каждый кадр: обороты по скорости и передаче
  updateEngine(car, throttle, active) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const kmh = Math.abs(car.speed) * 3.6;
    let g = 0;
    while (kmh > GEARS[g + 1]) g++;
    const rpm = 0.2 + 0.8 * ((kmh - GEARS[g]) / (GEARS[g + 1] - GEARS[g])); // 0.2..1 внутри передачи
    const pitch = car.model.enginePitch ?? 1;
    const freq = (38 + rpm * 110 + g * 6) * pitch;

    this.osc1.frequency.setTargetAtTime(freq, t, 0.06);
    this.osc2.frequency.setTargetAtTime(freq / 2, t, 0.06);
    this.engFilter.frequency.setTargetAtTime(400 + rpm * 1400 * (throttle ? 1 : 0.6) + (car.nitroActive ? 1500 : 0), t, 0.08);
    const vol = active ? (throttle ? 0.22 : 0.13) + (car.nitroActive ? 0.08 : 0) : 0.08;
    this.engGain.gain.setTargetAtTime(vol, t, 0.1);
  }

  // Хруст: несколько щелчков шума + глухой удар
  crunch() {
    if (!this.ctx) return;
    const c = this.ctx, t0 = c.currentTime;
    for (let i = 0; i < 5; i++) {
      const t = t0 + i * 0.065 + Math.random() * 0.02;
      const src = c.createBufferSource();
      src.buffer = this.noise;
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1200 + Math.random() * 2800;
      bp.Q.value = 1.2;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(1.0, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.05 + Math.random() * 0.05);
      src.connect(bp).connect(g).connect(this.master);
      src.start(t, Math.random() * 0.8, 0.12);
    }
    const thump = c.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(140, t0);
    thump.frequency.exponentialRampToValueAtTime(45, t0 + 0.18);
    const tg = c.createGain();
    tg.gain.setValueAtTime(0.8, t0);
    tg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.22);
    thump.connect(tg).connect(this.master);
    thump.start(t0);
    thump.stop(t0 + 0.25);
  }
}
