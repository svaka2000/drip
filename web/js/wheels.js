// A water meter's number wheels: white digits on black, the last one on red.
// The wheels turn like real ones: each moves on while the one to its right passes 9.

export class Wheels {
  constructor(el, { digits = 5, red = 1 } = {}) {
    this.el = el;
    el.classList.add('wheels');
    el.setAttribute('role', 'img');
    this.strips = Array.from({ length: digits }, (_, i) => {
      const wheel = document.createElement('div');
      wheel.className = i >= digits - red ? 'wheel wheel--red' : 'wheel';
      const strip = document.createElement('span');
      strip.innerHTML = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((d) => `<i>${d}</i>`).join('');
      wheel.append(strip);
      return wheel;
    });
    el.replaceChildren(...this.strips);
    this.set(0);
  }

  // Fractions show as a wheel part way round. Pass a whole number to settle.
  set(value) {
    const n = this.strips.length;
    const v = Math.max(0, value);
    let turn = v % 10; // how far round the last wheel is
    this.strips.forEach((_, k) => {
      const i = n - 1 - k;
      if (k > 0) {
        const whole = Math.floor(v / 10 ** k) % 10;
        turn = whole + Math.max(0, turn - 9); // moves only while the next wheel goes 9 to 0
      }
      this.strips[i].firstChild.style.transform = `translateY(${(-turn * 1.16).toFixed(3)}em)`;
    });
    this.el.setAttribute('aria-label', Math.round(v).toLocaleString('en-US'));
  }
}
