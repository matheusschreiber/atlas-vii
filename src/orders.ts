/**
 * Watch orders: details that change every shift, so a veteran still has to
 * read the manual instead of playing from memory. Drawn when a shift starts
 * and typed on the orders slip at the front of the manual.
 *
 *   code     the relink code keyed on the KEYPAD when a flatline will not relink (II-2)
 *   coolant  the subsystem whose coolant loop is shared with the core (III-1)
 */
import { bus } from './utils';
import { persist } from './persist';

export const COOLANT_LOOPS = ['SHIELDS', 'GRAV GEN', 'CLOAK'] as const;
export type Coolant = (typeof COOLANT_LOOPS)[number];

interface Orders { code: string; coolant: Coolant }
const KEY = 'orders:v1';
let current: Orders = persist.get<Orders | null>(KEY, null) ?? { code: '0451', coolant: 'SHIELDS' };

export const orders = {
  code: () => current.code,
  coolant: () => current.coolant,
};

/** New orders for a new shift: a fresh code and, usually, a different coolant loop. */
export function rollOrders() {
  let code = current.code;
  while (code === current.code) code = String(1000 + Math.floor(Math.random() * 9000));
  const coolant = COOLANT_LOOPS[Math.floor(Math.random() * COOLANT_LOOPS.length)];
  current = { code, coolant };
  persist.set(KEY, current);
  bus.emit({ type: 'orders', source: 'orders', value: current });
}

bus.on((e) => { if (e.type === 'shift' && e.value === 'started') rollOrders(); });
