/**
 * Clearance levels (progression). Service points (every shift's score)
 * raise the operator's rank; each rank clears one more fault type for shifts
 * (the manual's chapter II, Tasks), the easier ones first.
 * A Cadet works sawtooth alone: every console tile it does not need stays
 * bolted shut (RESTRICTED) until the rank that needs it.
 *
 * A promotion also pays: a higher pay grade (tribute and Command's order
 * rewards pay more; shifts themselves no longer pay), a
 * one-off commission bounty, and a ribbon at each quarter of the way to the
 * next rank so the long climbs have beats.
 *
 * Pure data and helpers: no imports from the game modules.
 */
import type { Pattern } from './faults';

export interface Rank {
  title: string;
  xp: number;            // service points needed
  unlocks: Pattern[];    // fault types cleared at this rank
  pay: number;           // pay grade: multiplies tribute and order rewards
  bounty: number;        // credits paid once, on commission
}

export const RANKS: Rank[] = [
  { title: 'CADET', xp: 0, unlocks: ['sawtooth'], pay: 1, bounty: 0 },
  { title: 'OPERATOR', xp: 800, unlocks: ['flatline'], pay: 1.1, bounty: 150 },
  { title: 'TECHNICIAN', xp: 2200, unlocks: ['drift'], pay: 1.25, bounty: 300 },
  { title: 'ENGINEER', xp: 4500, unlocks: ['spikes'], pay: 1.4, bounty: 500 },
  // no fault of their own: chiefs take the helm for takeoffs and landings (MANEUVER_RANK)
  { title: 'CHIEF', xp: 8000, unlocks: [], pay: 1.6, bounty: 800 },
  // from here on each step is about half as far again
  { title: 'BOSUN', xp: 12000, unlocks: ['carrier'], pay: 1.65, bounty: 1000 },
  { title: 'QUARTERMASTER', xp: 18000, unlocks: ['oscillation'], pay: 1.7, bounty: 1250 },
  { title: 'OFFICER', xp: 28000, unlocks: ['overheat'], pay: 1.75, bounty: 1500 },
  { title: 'LIEUTENANT', xp: 43000, unlocks: ['radiation'], pay: 1.8, bounty: 2000 },
  { title: 'CAPTAIN', xp: 65000, unlocks: ['collision'], pay: 1.9, bounty: 2500 },
  { title: 'COMMANDER', xp: 100000, unlocks: ['gravity'], pay: 2, bounty: 4000 },
];

/* ---- milestone ribbons ------------------------------------------------------ */

/** A ribbon at each quarter of the way from one rank to the next (not the last: that is the promotion). */
export interface Ribbon { rank: number; quarter: 1 | 2 | 3; xp: number; pay: number }
const ribbonAt = (r: number, q: 1 | 2 | 3): Ribbon => ({
  rank: r, quarter: q,
  xp: Math.round(RANKS[r].xp + (q / 4) * (RANKS[r + 1].xp - RANKS[r].xp)),
  pay: 25 * (r + 1),
});
/** Every ribbon on the ladder, in order. */
export const RIBBONS: Ribbon[] = RANKS.slice(0, -1).flatMap((_, r) => ([1, 2, 3] as const).map((q) => ribbonAt(r, q)));
/** Ribbons passed going from one points total to another. */
export const ribbonsBetween = (from: number, to: number) => RIBBONS.filter((b) => from < b.xp && b.xp <= to);
/** Ribbons held on the way to the next rank (0–3). */
export const ribbonsInBand = (xp: number) => { const r = rankIndex(xp); return RIBBONS.filter((b) => b.rank === r && b.xp <= xp).length; };

/** "TECHNICIAN" → "Technician", for handwritten notes. */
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

/** The console tiles (layout ids) each fault needs: the controls its procedure works, and the instruments it is read on. */
export const FAULT_TILES: Record<Pattern, string[]> = {
  sawtooth: ['THROTTLES', 'MASTER', 'SIGNAL TRACE', 'CREW WATCH'],
  flatline: ['BAND SELECT', 'MODES', 'KEYPAD', 'SIGNAL'],
  drift: ['MASTER'],
  spikes: ['SUBSYSTEMS', 'THROTTLES', 'MODES', 'MASTER', 'STATUS'],
  oscillation: ['MODES', 'THROTTLES', 'TUNING', 'SUBSYSTEMS', 'FLIGHT MODE', 'MASTER'],
  overheat: ['THROTTLES', 'SUBSYSTEMS', 'MASTER', 'GAUGES', 'STATUS'],
  radiation: ['SUBSYSTEMS', 'MASTER', 'TUNING', 'MODES', 'STATUS'],
  collision: ['RADAR', 'FLIGHT MODE', 'MODES', 'MASTER', 'THROTTLES'],
  carrier: ['SIGNAL', 'TUNING', 'MODES'],
  gravity: ['PLANETARY VIEW', 'FLIGHT MODE', 'THROTTLES', 'MASTER'],
};

/** Is this fault cleared with the throttle levers? Those cannot break out while the levers are dead (no fuel). */
export const needsThrottles = (name: Pattern) => FAULT_TILES[name].includes('THROTTLES');

/** Tiles opened at a rank of their own, whether or not a later fault needs them. */
const GENERAL_TILES: Record<string, number> = { 'RADIO LOG': 0 /* every rank */, HORIZON: 1, STATUS: 1, GAUGES: 2, 'FLIGHT MODE': 4, TUNING: 4 /* takeoffs and landings */, 'PLANETARY VIEW': 9 };
/** From this rank on you fly the takeoffs and landings yourself (maneuver.ts); below it the crew does. */
export const MANEUVER_RANK = RANKS.findIndex((r) => r.title === 'CHIEF');
/** From this rank on you may also hand one to the crew. */
export const DELEGATE_RANK = RANKS.findIndex((r) => r.title === 'OFFICER');
const GENERAL_RANK = 1;

/** The rank index at which a tile is unbolted. */
export function tileRank(tile: string): number {
  const ranks = (Object.keys(FAULT_TILES) as Pattern[]).filter((f) => FAULT_TILES[f].includes(tile)).map(requiredRank);
  if (tile in GENERAL_TILES) ranks.push(GENERAL_TILES[tile]);
  return ranks.length ? Math.min(...ranks) : GENERAL_RANK;
}

/** Fault types and tiles a rank brings, for the promotion notice. */
export function unlocksAt(i: number): { faults: Pattern[]; tiles: string[] } {
  const tiles = [...new Set([...Object.values(FAULT_TILES).flat(), ...Object.keys(GENERAL_TILES)])].filter((t) => tileRank(t) === i);
  return { faults: RANKS[i]?.unlocks ?? [], tiles };
}

/** "A", "A & B", "A, B & C". */
export const listTiles = (tiles: string[]) => (tiles.length > 1 ? `${tiles.slice(0, -1).join(', ')} & ${tiles[tiles.length - 1]}` : tiles.join(''));

/* ---- insignia -------------------------------------------------------------- */

/** Sleeve insignia: a bar for cadets, then chevrons, a rocker for chiefs (with a star for the bosun,
    two for the quartermaster), upright bars for officers, and one big star for commanders. */
export function insigniaSvg(i: number): string {
  const chevron = (y: number) => `<path d="M5 ${y + 5} L12 ${y} L19 ${y + 5}"/>`;
  /** A small five-pointed star around (x, y). */
  const star = (x: number, y: number, r: number) => {
    const pts = Array.from({ length: 10 }, (_, k) => {
      const a = (k * Math.PI) / 5 - Math.PI / 2, d = k % 2 ? r * 0.45 : r;
      return `${(x + Math.cos(a) * d).toFixed(1)} ${(y + Math.sin(a) * d).toFixed(1)}`;
    });
    return `<path class="ins-star" d="M${pts.join('L')}z"/>`;
  };
  const bar = (x: number, y: number, h: number) => `<rect class="ins-star" x="${x - 1.8}" y="${y}" width="3.6" height="${h}" rx="0.6"/>`;
  let body = '';
  if (i === 0) body = '<path d="M6 12h12"/>';
  else if (i <= 3) for (let k = 0; k < i; k++) body += chevron(5 + k * 5 + (3 - i) * 2.5);
  else if (i === 4) body = chevron(3) + chevron(8) + chevron(13) + '<path d="M5 18 Q12 23 19 18"/>';
  else if (i <= 6) body = (i === 5 ? star(12, 4.6, 3.6) : star(7.2, 4.6, 3.6) + star(16.8, 4.6, 3.6)) + chevron(9.5) + chevron(14) + '<path d="M5 19.5 Q12 24 19 19.5"/>';
  else if (i === 7) body = bar(12, 4, 16);
  else if (i === 8) body = bar(8, 4, 16) + bar(16, 4, 16);
  else if (i === 9) body = star(12, 5.6, 4.6) + bar(8, 12, 9) + bar(16, 12, 9);
  else body = '<path class="ins-star" d="M12 3.5l2.5 5.3 5.8.7-4.3 4 1.1 5.7L12 16.4l-5.1 2.8 1.1-5.7-4.3-4 5.8-.7z"/>';
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
}
