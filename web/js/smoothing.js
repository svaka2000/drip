// Steadies the model's once-a-second answers so the label on screen doesn't flicker.
//
// 1. Average each class's chance with the recent past.
// 2. Only switch after a new class has led for a few answers in a row.
// Leaving "drip" takes longer, because a slow drip leaves some 2-second
// windows with no drip in them at all.

const KEEP = 0.5; // how much of the past to keep each second
const HOLD = 2; // answers in a row before switching
const HOLD_LEAVING = { drip: 3 };

export class LabelSmoother {
  constructor(classes) {
    this.classes = classes;
    this.reset();
  }

  reset() {
    this.smooth = null;
    this.label = null;
    this.challenger = null;
    this.streak = 0;
  }

  // probs: one chance per class, in the same order as `classes`
  push(probs) {
    this.smooth = this.smooth ? this.smooth.map((v, i) => KEEP * v + (1 - KEEP) * probs[i]) : [...probs];

    let best = 0;
    for (let i = 1; i < this.smooth.length; i++) if (this.smooth[i] > this.smooth[best]) best = i;
    const leader = this.classes[best];

    if (leader === this.label) {
      this.challenger = null;
      this.streak = 0;
    } else {
      this.streak = leader === this.challenger ? this.streak + 1 : 1;
      this.challenger = leader;
      if (this.streak >= (HOLD_LEAVING[this.label] ?? HOLD)) {
        this.label = leader;
        this.challenger = null;
        this.streak = 0;
      }
    }

    const at = this.classes.indexOf(this.label);
    return { label: this.label, confidence: at < 0 ? null : this.smooth[at] };
  }
}
