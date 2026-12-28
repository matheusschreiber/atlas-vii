/**
 * Attitude drift: the ship never holds her trim. Nose and wings each creep
 * off in one direction for a while, then pick another, so the operator has to
 * keep correcting on the levers. Always within what the levers can cancel.
 * Pure logic: horizon.ts steps it and draws the result.
 */
export interface Trim { pitch: number; bank: number }

/** Furthest she strays (degrees) and fastest creep (degrees a second). */
export const LIMIT: Trim = { pitch: 18, bank: 28 };
const SPEED: Trim = { pitch: 0.14, bank: 0.25 };
/** How long she leans one way before changing her mind, in seconds. */
const LEG = { min: 25, max: 60 };

function axis(value: number, limit: number, speed: number, rand: () => number) {
  let rate = 0;    // current creep; eases toward `want`, so turns are never abrupt
  let want = 0;
  let left = 0;
  const pick = () => {
    // the further out, the likelier the way back
    const sign = rand() < 0.5 + 0.5 * (value / limit) ? -1 : 1;
    want = sign * speed * (0.5 + 0.5 * rand());
    left = LEG.min + (LEG.max - LEG.min) * rand();
  };
  return (dt: number) => {
    if ((left -= dt) <= 0) pick();
    if (Math.abs(value) >= limit * 0.9 && want * value > 0) want = -want;
    rate += (want - rate) * (1 - Math.exp(-dt / 3));
    value = Math.max(-limit, Math.min(limit, value + rate * dt));
    return value;
  };
}

/** Start from a remembered trim; call the result with the seconds passed. */
export function createDrift(from: Trim, rand: () => number = Math.random): (dt: number) => Trim {
  const pitch = axis(from.pitch, LIMIT.pitch, SPEED.pitch, rand);
  const bank = axis(from.bank, LIMIT.bank, SPEED.bank, rand);
  return (dt) => ({ pitch: pitch(dt), bank: bank(dt) });
}
