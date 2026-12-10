// Клавиатура. Хранит нажатые клавиши, отдаёт удобные значения для машины.
export class Input {
  constructor() {
    this.keys = new Set();
    this.pressedOnce = new Set();
    addEventListener('keydown', (e) => {
      if (!this.keys.has(e.code)) this.pressedOnce.add(e.code);
      this.keys.add(e.code);
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
  }

  has(...codes) { return codes.some((c) => this.keys.has(c)); }

  // true только в первый кадр нажатия
  wasPressed(code) {
    const hit = this.pressedOnce.has(code);
    this.pressedOnce.delete(code);
    return hit;
  }

  get throttle() { return this.has('KeyW', 'ArrowUp') ? 1 : 0; }
  get brake() { return this.has('KeyS', 'ArrowDown') ? 1 : 0; }
  get steer() { return (this.has('KeyA', 'ArrowLeft') ? 1 : 0) - (this.has('KeyD', 'ArrowRight') ? 1 : 0); }
  get handbrake() { return this.has('Space'); }
  get nitro() { return this.has('ShiftLeft', 'ShiftRight'); }
}
