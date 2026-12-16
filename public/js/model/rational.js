// Exact rational arithmetic for musical durations.
// Durations are fractions of a whole note: a quarter note is 1/4.
// Floating point breaks tuplets and dotted ties, so it is never used here.

function gcd(a, b) {
  a = Math.abs(a); b = Math.abs(b);
  while (b) { const t = b; b = a % b; a = t; }
  return a || 1;
}

export class Rational {
  constructor(num, den = 1) {
    if (den === 0) throw new Error('Rational: zero denominator');
    if (den < 0) { num = -num; den = -den; }
    const g = gcd(num, den);
    this.num = num / g;
    this.den = den / g;
    Object.freeze(this);
  }

  static of(num, den) { return new Rational(num, den); }
  static zero() { return new Rational(0, 1); }

  add(o) { return new Rational(this.num * o.den + o.num * this.den, this.den * o.den); }
  sub(o) { return new Rational(this.num * o.den - o.num * this.den, this.den * o.den); }
  mul(o) { return new Rational(this.num * o.num, this.den * o.den); }
  div(o) {
    if (o.num === 0) throw new Error('Rational: division by zero');
    return new Rational(this.num * o.den, this.den * o.num);
  }

  cmp(o) { return this.num * o.den - o.num * this.den; }
  eq(o) { return this.cmp(o) === 0; }
  lt(o) { return this.cmp(o) < 0; }
  lte(o) { return this.cmp(o) <= 0; }
  gt(o) { return this.cmp(o) > 0; }
  gte(o) { return this.cmp(o) >= 0; }
  isZero() { return this.num === 0; }

  // Only for scheduling audio, never for notation decisions.
  toFloat() { return this.num / this.den; }
  toString() { return `${this.num}/${this.den}`; }
}

// A written duration: dur is the note value denominator (4 = quarter),
// dots extend it by half each time, tuplet scales the whole thing.
export function durationToRational(dur, dots = 0, tuplet = null) {
  let r = new Rational(1, dur);
  let add = r;
  for (let i = 0; i < dots; i++) {
    add = add.div(new Rational(2, 1));
    r = r.add(add);
  }
  if (tuplet) r = r.mul(new Rational(tuplet.normal, tuplet.actual));
  return r;
}

// How much a bar of this time signature holds.
export function meterToRational(count, unit) {
  return new Rational(count, unit);
}

export const DURATIONS = [1, 2, 4, 8, 16, 32, 64];
export const DURATION_NAMES = {
  1: 'whole', 2: 'half', 4: 'quarter', 8: 'eighth',
  16: 'sixteenth', 32: 'thirty-second', 64: 'sixty-fourth',
};
