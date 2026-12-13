// Звуки синтезируются на лету через Web Audio — файлы не нужны.
// Браузер разрешает звук только после действия игрока (клик/клавиша), поэтому unlock().
//
// Наборы звуков игрока (model.sound):
//   'engine' — спорткар: мотор с передачами, визг шин в заносе
//   'croc'   — крокодил: шлепки лап, утробный рык (на нитро — рёв), шипение в заносе
//   'dragon' — Змей Горыныч и Красный дракон: тяжёлый топот, низкий рык, хлопки крыльев, гул пламени на нитро
//   'lion'   — лев: мягкие шаги, ворчание, на бегу и в прыжке рычит
//   'rex'    — тираннозавр: земля дрожит от шагов, самый низкий рык, оглушительный рёв на Пробел

const GEARS = [0, 35, 70, 110, 155, 205, 999]; // границы передач, км/ч

export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem('muted') === '1';
    this.lastSteps = 0;
    this.lastStepTime = 0;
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

    // Белый шум — основа для хруста, рыка, шипения, визга шин
    this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const noiseLoop = () => {
      const s = c.createBufferSource();
      s.buffer = this.noise;
      s.loop = true;
      s.start();
      return s;
    };

    // --- Мотор: пила + саб-октава + шум, через фильтр ---
    this.engFilter = c.createBiquadFilter();
    this.engFilter.type = 'lowpass';
    this.engFilter.Q.value = 3;
    this.engGain = c.createGain();
    this.engGain.gain.value = 0;
    this.engFilter.connect(this.engGain).connect(this.master);
    this.osc1 = c.createOscillator();
    this.osc1.type = 'sawtooth';
    this.osc2 = c.createOscillator();
    this.osc2.type = 'square';
    const sub = c.createGain();
    sub.gain.value = 0.5;
    this.osc1.connect(this.engFilter);
    this.osc2.connect(sub).connect(this.engFilter);
    const rumbleF = c.createBiquadFilter();
    rumbleF.type = 'lowpass';
    rumbleF.frequency.value = 200;
    const rumbleG = c.createGain();
    rumbleG.gain.value = 0.35;
    noiseLoop().connect(rumbleF).connect(rumbleG).connect(this.engFilter);
    this.osc1.start();
    this.osc2.start();

    // --- Рык крокодила: низкий шум + низкая пила, "дрожащие" через быстрый LFO ---
    this.growlBand = c.createBiquadFilter();
    this.growlBand.type = 'bandpass';
    this.growlBand.frequency.value = 160;
    this.growlBand.Q.value = 1.5;
    this.growlSaw = c.createOscillator();
    this.growlSaw.type = 'sawtooth';
    this.growlSaw.frequency.value = 48;
    const growlSawF = c.createBiquadFilter();
    growlSawF.type = 'lowpass';
    growlSawF.frequency.value = 300;
    const growlAM = c.createGain();
    growlAM.gain.value = 0.5;
    this.growlLfo = c.createOscillator();
    this.growlLfo.frequency.value = 18;
    const lfoDepth = c.createGain();
    lfoDepth.gain.value = 0.5;
    this.growlLfo.connect(lfoDepth).connect(growlAM.gain);
    this.growlGain = c.createGain();
    this.growlGain.gain.value = 0;
    noiseLoop().connect(this.growlBand).connect(growlAM);
    this.growlSaw.connect(growlSawF).connect(growlAM);
    growlAM.connect(this.growlGain).connect(this.master);
    this.growlSaw.start();
    this.growlLfo.start();

    // --- Занос: визг шин или шипение ---
    this.skidFilter = c.createBiquadFilter();
    this.skidFilter.type = 'bandpass';
    this.skidGain = c.createGain();
    this.skidGain.gain.value = 0;
    noiseLoop().connect(this.skidFilter).connect(this.skidGain).connect(this.master);

    // --- Пламя Горыныча: гудящий низкий шум ---
    this.fireFilter = c.createBiquadFilter();
    this.fireFilter.type = 'lowpass';
    this.fireFilter.Q.value = 2;
    this.fireGain = c.createGain();
    this.fireGain.gain.value = 0;
    noiseLoop().connect(this.fireFilter).connect(this.fireGain).connect(this.master);
  }

  // Каждый кадр
  update(car, throttle, active) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const kind = car.model.sound;
    const speed = Math.abs(car.speed);
    const move = Math.min(1, speed / 4);

    // Мотор (только у машины)
    if (kind === 'engine') {
      const kmh = speed * 3.6;
      let g = 0;
      while (kmh > GEARS[g + 1]) g++;
      const rpm = 0.2 + 0.8 * ((kmh - GEARS[g]) / (GEARS[g + 1] - GEARS[g]));
      const freq = 38 + rpm * 110 + g * 6;
      this.osc1.frequency.setTargetAtTime(freq, t, 0.06);
      this.osc2.frequency.setTargetAtTime(freq / 2, t, 0.06);
      this.engFilter.frequency.setTargetAtTime(400 + rpm * 1400 * (throttle ? 1 : 0.6) + (car.nitroActive ? 1500 : 0), t, 0.08);
      this.engGain.gain.setTargetAtTime(active ? (throttle ? 0.22 : 0.13) + (car.nitroActive ? 0.08 : 0) : 0.08, t, 0.1);
    } else {
      this.engGain.gain.setTargetAtTime(0, t, 0.05);
    }

    // Звери: рык и шаги. Горыныч ниже и тяжелее (плюс хлопки крыльев), тираннозавр — ещё ниже.
    const dragon = kind === 'dragon', rex = kind === 'rex';
    const lion = kind === 'lion';
    const beast = kind === 'croc' || dragon || rex || lion;
    if (beast) {
      // [обычный рык: полоса, пила, дрожь] и [рёв]
      const V = rex ? { band: 70, saw: 26, lfo: 8, rBand: 240, rSaw: 40, rLfo: 16 }
        : dragon ? { band: 90, saw: 32, lfo: 10, rBand: 300, rSaw: 55, rLfo: 24 }
          : lion ? { band: 110, saw: 38, lfo: 11, rBand: 340, rSaw: 62, rLfo: 20 }
          : { band: 130, saw: 45, lfo: 14, rBand: 420, rSaw: 75, rLfo: 32 };
      const roar = car.nitroActive;
      const bellow = rex && car.roaring; // настоящий рёв: громче и с "воем" вверх-вниз
      const wobble = bellow ? Math.sin(t * 5) * 40 : 0;
      this.growlBand.frequency.setTargetAtTime(roar ? V.rBand + wobble : V.band + speed * (dragon || rex ? 2 : 3), t, 0.1);
      this.growlSaw.frequency.setTargetAtTime(roar ? V.rSaw + wobble * 0.2 : V.saw + speed * 0.4, t, 0.1);
      this.growlLfo.frequency.setTargetAtTime(roar ? V.rLfo : V.lfo + speed * 0.3, t, 0.1);
      const vol = !active ? 0.04 : bellow ? 1.0 : roar ? 0.7 : throttle ? 0.2 + 0.15 * move : 0.05;
      this.growlGain.gain.setTargetAtTime(vol, t, 0.12);

      const steps = car.model.steps;
      if (steps !== this.lastSteps && move > 0.1 && !car.model.flying && t - this.lastStepTime > 0.09) {
        this.step((0.35 + 0.3 * move) * (lion ? 0.6 : 1), dragon || rex, rex); // лев ступает мягко
        this.lastStepTime = t;
      }
      this.lastSteps = steps;
    } else {
      this.growlGain.gain.setTargetAtTime(0, t, 0.05);
    }

    if (dragon) {
      const flaps = car.model.flaps;
      if (flaps !== this.lastFlaps) this.whoosh(car.model.flying ? 0.55 : 0.2);
      this.lastFlaps = flaps;
    }
    // Гул пламени
    this.fireFilter.frequency.setTargetAtTime(600 + Math.random() * 700, t, 0.03);
    this.fireGain.gain.setTargetAtTime(dragon && active && car.nitroActive ? 0.6 : 0, t, 0.08);

    // Занос
    const skid = active && car.drifting ? Math.min(1, Math.abs(car.lateral) / 10) : 0;
    if (beast) {
      this.skidFilter.frequency.setTargetAtTime(dragon ? 3500 : 5000, t, 0.05); // шипение
      this.skidFilter.Q.value = 0.8;
      this.skidGain.gain.setTargetAtTime(skid * 0.35, t, 0.08);
    } else {
      this.skidFilter.frequency.setTargetAtTime(2200 + Math.sin(t * 30) * 300, t, 0.02); // визг шин
      this.skidFilter.Q.value = 8;
      this.skidGain.gain.setTargetAtTime(skid * 0.6, t, 0.08);
    }
  }

  // Шлепок лапы (heavy — тяжёлый топот Горыныча, huge — земля дрожит под тираннозавром)
  step(vol, heavy = false, huge = false) {
    const c = this.ctx, t0 = c.currentTime;
    if (huge) {
      vol *= 1.4;
      this.noiseHit(t0, 120, 0.7, vol * 0.8, 0.35); // гул земли
    }
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime((huge ? 45 : heavy ? 60 : 90) + Math.random() * 20, t0);
    o.frequency.exponentialRampToValueAtTime(heavy ? 25 : 40, t0 + (heavy ? 0.18 : 0.1));
    const g = c.createGain();
    g.gain.setValueAtTime(heavy ? vol * 1.5 : vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + (heavy ? 0.22 : 0.12));
    o.connect(g).connect(this.master);
    o.start(t0);
    o.stop(t0 + 0.25);
    this.noiseHit(t0, heavy ? 350 : 600, 0.8, vol * 0.4, 0.05); // шорох по асфальту
  }

  // Взмах крыльев: нарастающий и спадающий шум
  whoosh(vol) {
    const c = this.ctx, t0 = c.currentTime;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.2;
    bp.frequency.setValueAtTime(300, t0);
    bp.frequency.exponentialRampToValueAtTime(800, t0 + 0.12);
    bp.frequency.exponentialRampToValueAtTime(250, t0 + 0.3);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.1);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.32);
    src.connect(bp).connect(g).connect(this.master);
    src.start(t0, Math.random() * 0.6, 0.35);
  }

  noiseHit(t, freq, q, vol, dur) {
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq;
    bp.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(bp).connect(g).connect(this.master);
    src.start(t, Math.random() * 0.8, dur + 0.05);
  }

  // Кого-то съели: щелчок челюстей (у крокодила), вопль животного, хруст
  eat(type, model) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    // Щелчок челюстей; у драконов по щелчку на каждую голову, у машины — ни одного
    const clacks = model.clacks ?? (model.sound === 'engine' ? 0 : 1);
    for (let i = 0; i < clacks; i++) {
      this.noiseHit(t0 + i * 0.07, 2500 - i * 300, 3, 1.0, 0.03);
      this.noiseHit(t0 + i * 0.07, 900 - i * 100, 2, 0.8, 0.05);
    }
    this.squeal(type.voice, t0 + 0.02);
    this.crunch(t0 + 0.18);
  }

  crunch(t0) {
    for (let i = 0; i < 5; i++) {
      this.noiseHit(t0 + i * 0.065 + Math.random() * 0.02, 1200 + Math.random() * 2800, 1.2, 1.0, 0.05 + Math.random() * 0.05);
    }
    const c = this.ctx;
    const thump = c.createOscillator();
    thump.frequency.setValueAtTime(140, t0);
    thump.frequency.exponentialRampToValueAtTime(45, t0 + 0.18);
    const tg = c.createGain();
    tg.gain.setValueAtTime(0.8, t0);
    tg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.22);
    thump.connect(tg).connect(this.master);
    thump.start(t0);
    thump.stop(t0 + 0.25);
  }

  // Смешные вопли. Каждый раз немного другой высоты.
  squeal(voice, t0) {
    const k = 0.85 + Math.random() * 0.35;
    const P = (pts) => pts.map(([t, f]) => [t, f * k]);
    switch (voice) {
      case 'chicken': // "куд-куд-кудаааах!"
        for (let i = 0; i < 3; i++) {
          this.tone(t0 + i * 0.13, { wave: 'square', dur: 0.11, pitch: P([[0, 700], [0.04, 1300], [0.11, 800]]), vib: [40, 60], vol: 0.22 });
        }
        this.tone(t0 + 0.42, { wave: 'square', dur: 0.38, pitch: P([[0, 900], [0.1, 1600], [0.38, 650]]), vib: [30, 90], vol: 0.25 });
        break;
      case 'goose': // "га-га!"
        for (const dt of [0, 0.22]) {
          this.tone(t0 + dt, { dur: 0.18, pitch: P([[0, 380], [0.05, 440], [0.18, 340]]), formant: [[0, 900], [0.18, 1150]], q: 3, vol: 1.3 });
        }
        break;
      case 'cat': // "мяяяяу!"
        this.tone(t0, { dur: 0.65, pitch: P([[0, 450], [0.22, 980], [0.65, 400]]), vib: [7, 30], formant: [[0, 500], [0.25, 1900], [0.65, 650]], q: 4, vol: 1.5 });
        break;
      case 'dog': // "ай-ай-ай!"
        for (let i = 0; i < 3; i++) {
          this.tone(t0 + i * 0.16, { dur: 0.13, pitch: P([[0, 1150], [0.13, 560]]), formant: [[0, 1600], [0.13, 900]], q: 2, vol: 1.1 });
        }
        break;
      case 'pig': // "ииииии!"
        this.tone(t0, { dur: 0.75, pitch: P([[0, 900], [0.1, 1500], [0.5, 1750], [0.75, 1150]]), vib: [16, 130], formant: [[0, 2000], [0.75, 2600]], q: 1.5, vol: 0.9 });
        this.tone(t0, { wave: 'square', dur: 0.75, pitch: P([[0, 1350], [0.1, 2250], [0.5, 2600], [0.75, 1700]]), vib: [16, 160], vol: 0.06 });
        break;
      case 'rabbit': // писк "иик-иик!"
        for (const dt of [0, 0.15]) {
          this.tone(t0 + dt, { wave: 'triangle', dur: 0.13, pitch: P([[0, 1800], [0.05, 2700], [0.13, 1500]]), vib: [30, 200], vol: 0.35 });
        }
        break;
      case 'hedgehog': // сердитое "фыр-фыр-фыр"
        for (let i = 0; i < 3; i++) {
          this.noiseHit(t0 + i * 0.11, 1100 * k, 1, 0.9, 0.08);
          this.tone(t0 + i * 0.11, { wave: 'sine', dur: 0.08, pitch: P([[0, 220], [0.08, 150]]), vol: 0.3 });
        }
        break;
      case 'frog': // "ква-ква!"
        for (const dt of [0, 0.25]) {
          this.tone(t0 + dt, { dur: 0.22, pitch: P([[0, 300], [0.22, 170]]), formant: [[0, 700], [0.08, 1400], [0.22, 500]], q: 4, vol: 1.5 });
        }
        break;
      case 'kolobok': // "ой-ой!" мультяшным голосом
        for (const dt of [0, 0.22]) {
          this.tone(t0 + dt, { dur: 0.2, pitch: P([[0, 520], [0.07, 820], [0.2, 460]]), formant: [[0, 650], [0.1, 1100], [0.2, 800]], q: 5, vol: 1.6 });
        }
        break;
      case 'slime': // "блюп-блюп"
        this.tone(t0, { wave: 'sine', dur: 0.3, pitch: P([[0, 600], [0.3, 80]]), vol: 0.6 });
        this.tone(t0 + 0.16, { wave: 'sine', dur: 0.16, pitch: P([[0, 900], [0.16, 200]]), vol: 0.45 });
        break;
      case 'cow': // "мууууу?!" с удивлённым подъёмом в конце
        this.tone(t0, { dur: 1.05, pitch: P([[0, 125], [0.3, 150], [0.75, 140], [1.05, 290]]), formant: [[0, 300], [0.4, 850], [1.05, 650]], q: 3, vol: 1.8 });
        break;
    }
  }

  // Тон с изгибом высоты, вибрато и "гласной" (полосовой фильтр)
  tone(t0, { wave = 'sawtooth', dur, pitch, vib, formant, q = 3, vol = 0.4 }) {
    const c = this.ctx;
    const o = c.createOscillator();
    o.type = wave;
    o.frequency.setValueAtTime(pitch[0][1], t0);
    for (const [t, f] of pitch.slice(1)) o.frequency.exponentialRampToValueAtTime(f, t0 + t);
    if (vib) {
      const lfo = c.createOscillator();
      lfo.frequency.value = vib[0];
      const depth = c.createGain();
      depth.gain.value = vib[1];
      lfo.connect(depth).connect(o.frequency);
      lfo.start(t0);
      lfo.stop(t0 + dur + 0.05);
    }
    let out = o;
    if (formant) {
      const f = c.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = q;
      f.frequency.setValueAtTime(formant[0][1], t0);
      for (const [t, fr] of formant.slice(1)) f.frequency.exponentialRampToValueAtTime(fr, t0 + t);
      out = o.connect(f);
    }
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.02);
    g.gain.setValueAtTime(vol, t0 + dur * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    out.connect(g).connect(this.master);
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  }
}
