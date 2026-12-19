/**
 * Clearance levels (progression). Service points (every shift's score)
 * raise the operator's rank; each rank clears more fault types for shifts:
 * chapter II cautions first, then the criticals and chapter III.
 * Console tiles that only locked faults need stay bolted shut
 * (RESTRICTED) until the rank that needs them.
 *
 * Pure data and helpers: no imports from the game modules.
 */
import type { Pattern } from './faults';

export interface Rank {
  title: string;
  xp: number;            // service points needed
  unlocks: Pattern[];    // fault types cleared at this rank
}

export const RANKS: Rank[] = [
  { title: 'CADET', xp: 0, unlocks: ['sawtooth', 'flatline', 'drift'] },
  { title: 'OPERATOR', xp: 800, unlocks: ['spikes'] },
  { title: 'SENIOR OPERATOR', xp: 2200, unlocks: ['oscillation', 'fuel'] },
  { title: 'FLIGHT ENGINEER', xp: 4500, unlocks: ['overheat', 'radiation'] },
  { title: 'CHIEF', xp: 8000, unlocks: ['collision'] },
  { title: 'COMMANDER', xp: 14000, unlocks: [] },
];

/** "SENIOR OPERATOR" → "Senior Operator", for handwritten notes. */
export const titleCase = (s: string) => s.toLowerCase().replace(/\b\p{L}/gu, (c) => c.toUpperCase());

/** Index into RANKS for a points total. */
export function rankIndex(xp: number): number {
  let i = 0;
  while (i + 1 < RANKS.length && xp >= RANKS[i + 1].xp) i++;
  return i;
}

/** The rank index that clears a fault type. */
export const requiredRank = (name: Pattern) => Math.max(0, RANKS.findIndex((r) => r.unlocks.includes(name)));
export const isUnlocked = (name: Pattern, xp: number) => requiredRank(name) <= rankIndex(xp);

/** The console tiles (layout ids) each fault's procedure is worked on. */
export const FAULT_TILES: Record<Pattern, string[]> = {
  sawtooth: ['THROTTLES', 'MASTER'],
  flatline: ['BAND SELECT', 'MODES', 'KEYPAD'],
  drift: ['MASTER'],
  spikes: ['SUBSYSTEMS', 'THROTTLES', 'MODES', 'MASTER'],
  oscillation: ['MODES', 'THROTTLES', 'TUNING', 'SUBSYSTEMS', 'FLIGHT MODE', 'MASTER'],
  fuel: ['AUX LINK', 'MASTER'],
  overheat: ['THROTTLES', 'SUBSYSTEMS', 'MASTER'],
  radiation: ['SUBSYSTEMS', 'MASTER', 'TUNING', 'MODES'],
  collision: ['RADAR', 'FLIGHT MODE', 'MODES', 'MASTER', 'THROTTLES'],
};

/** The rank index at which a tile is unbolted (instruments no procedure works on are always open). */
export function tileRank(tile: string): number {
  const ranks = (Object.keys(FAULT_TILES) as Pattern[]).filter((f) => FAULT_TILES[f].includes(tile)).map(requiredRank);
  return ranks.length ? Math.min(...ranks) : 0;
}

/** Fault types and tiles a rank brings, for the promotion notice. */
export function unlocksAt(i: number): { faults: Pattern[]; tiles: string[] } {
  const tiles = [...new Set(Object.values(FAULT_TILES).flat())].filter((t) => tileRank(t) === i);
  return { faults: RANKS[i]?.unlocks ?? [], tiles };
}

/* ---- insignia -------------------------------------------------------------- */

/** Sleeve insignia: a bar for cadets, then chevrons, a rocker for chiefs, a star for commanders. */
export function insigniaSvg(i: number): string {
  const chevron = (y: number) => `<path d="M5 ${y + 5} L12 ${y} L19 ${y + 5}"/>`;
  let body = '';
  if (i === 0) body = '<path d="M6 12h12"/>';
  else if (i <= 3) for (let k = 0; k < i; k++) body += chevron(5 + k * 5 + (3 - i) * 2.5);
  else if (i === 4) body = chevron(3) + chevron(8) + chevron(13) + '<path d="M5 18 Q12 23 19 18"/>';
  else body = '<path class="ins-star" d="M12 3.5l2.5 5.3 5.8.7-4.3 4 1.1 5.7L12 16.4l-5.1 2.8 1.1-5.7-4.3-4 5.8-.7z"/>';
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
}
