/**
 * The Corvane Sector: pure data for the Directorate campaign (campaign.ts).
 * Sixteen planets joined by lanes, four regimes (the Directorate the
 * ATLAS-VII flies for, and three rival dictatorships), and the goods traded
 * between the planets. No imports from the game modules.
 */

/* ---- regimes ------------------------------------------------------------------ */
export type RegimeId = 'directorate' | 'junta' | 'synod' | 'cartel';
export type GoodId = 'ore' | 'fuel' | 'water' | 'food' | 'machinery' | 'medicine' | 'luxuries' | 'arms';

export interface Regime {
  id: RegimeId;
  name: string;          // "THE DIRECTORATE"
  short: string;         // "DIRECTORATE"
  adj: string;           // "Directorate" (as in "a Directorate garrison")
  style: string;         // military junta, theocracy, …
  leader: string;
  leaderTitle: string;
  color: string;
  rgb: string;           // "r, g, b" for rgba()
  capital: PlanetId;
  motto: string;
  bans: GoodId[];        // contraband in their space
  tariff: number;        // on trade at their planets (0.15 = 15 %)
  refuses: boolean;      // will not trade with the Directorate at all (black market only)
  press: number;         // loyalty a ship of theirs wears off a planet per sector-second
  speed: number;         // ship speed, 1 = a watch every AI_WATCH_S sector-seconds
  voice: number;         // radio pitch
  broadcasts: string[];  // their radio, heard in or near their space
}

export const REGIMES: Regime[] = [
  {
    id: 'directorate', name: 'THE DIRECTORATE', short: 'DIRECTORATE', adj: 'Directorate', style: 'One-party state',
    leader: 'Director Ilse Varga', leaderTitle: 'THE DIRECTOR', color: '#d2483c', rgb: '210, 72, 60', capital: 'atlas',
    motto: 'Order. Supply. Unity.', bans: [], tariff: 0, refuses: false, press: 0.04, speed: 1, voice: 150,
    broadcasts: [
      'Citizens of the sector: the Directorate feeds you, fuels you and keeps you safe. Order. Supply. Unity.',
      'The Director thanks every hauler on the lanes. Each cargo delivered is a brick in the new sector.',
      'Rumours of shortages are enemy lies. Report rumour-mongers to your nearest garrison.',
      'Productivity on Directorate worlds is up again this cycle. Order. Supply. Unity.',
      'The Junta promises iron, the Synod promises heaven, the Cartel promises profit. The Directorate delivers.',
    ],
  },
  {
    id: 'junta', name: 'THE IRON JUNTA', short: 'JUNTA', adj: 'Junta', style: 'Military junta',
    leader: 'Marshal Corvin Drach', leaderTitle: 'THE MARSHAL', color: '#8fa63f', rgb: '143, 166, 63', capital: 'galloway',
    motto: 'Strength is peace.', bans: ['luxuries'], tariff: 0.15, refuses: false, press: 0.05, speed: 1, voice: 98,
    broadcasts: [
      'This is Fort Galloway. The Marshal reminds all vessels: Junta space is patrolled. Strength is peace.',
      'Luxury goods are decadence. Any vessel carrying them in Junta space will be boarded.',
      'The Directorate is a bakery with a flag. The Junta is a wall. Choose the wall.',
    ],
  },
  {
    id: 'synod', name: 'THE LUMEN SYNOD', short: 'SYNOD', adj: 'Synod', style: 'Theocracy',
    leader: 'Hierarch Oriel Vance', leaderTitle: 'THE HIERARCH', color: '#a77ce0', rgb: '167, 124, 224', capital: 'solace',
    motto: 'The light provides.', bans: ['arms'], tariff: 0, refuses: true, press: 0.035, speed: 0.9, voice: 190,
    broadcasts: [
      'Peace be on the lanes. The Lumen Synod does not trade with the faithless. The light provides.',
      'Weapons are a sin aboard any vessel in the light. Lay them down, or they will be taken from you.',
      'Pilgrims, the shrine at Solace is open. Leave your cargo, and your doubts, at the gate.',
    ],
  },
  {
    id: 'cartel', name: 'THE HALVARD CARTEL', short: 'CARTEL', adj: 'Cartel', style: 'Corporate cartel',
    leader: 'Chairwoman Sela Morrow', leaderTitle: 'THE CHAIRWOMAN', color: '#3fb8c4', rgb: '63, 184, 196', capital: 'argent',
    motto: 'Everything has a price.', bans: [], tariff: 0.25, refuses: false, press: 0.04, speed: 1.15, voice: 172,
    broadcasts: [
      'Halvard Cartel market update: prices at Port Argent are fair, final and include our modest fee.',
      'The Chairwoman reminds you: loyalty can be bought, and the Cartel always pays on time.',
      'Why fight for a planet when you can own it? Halvard. Everything has a price.',
    ],
  },
];
export const regime = (id: RegimeId) => REGIMES.find((r) => r.id === id)!;
export const RIVALS = REGIMES.filter((r) => r.id !== 'directorate');
export const OURS: RegimeId = 'directorate';

/* ---- goods -------------------------------------------------------------------- */
export interface Good { id: GoodId; name: string; base: number; fragile: number }   // fragile: how much a bad shift hurts it (×)
export const GOODS: Good[] = [
  { id: 'ore', name: 'ORE', base: 24, fragile: 0.3 },
  { id: 'water', name: 'WATER', base: 18, fragile: 0.4 },
  { id: 'fuel', name: 'FUEL', base: 32, fragile: 0.8 },
  { id: 'food', name: 'FOOD', base: 28, fragile: 1.2 },
  { id: 'machinery', name: 'MACHINERY', base: 72, fragile: 1 },
  { id: 'arms', name: 'ARMS', base: 86, fragile: 0.9 },
  { id: 'medicine', name: 'MEDICINE', base: 96, fragile: 2 },
  { id: 'luxuries', name: 'LUXURIES', base: 124, fragile: 2.2 },
];
export const good = (id: GoodId) => GOODS.find((g) => g.id === id)!;
/** Fragile goods (medicine, luxuries) pay most and suffer most. */
export const isFragile = (id: GoodId) => good(id).fragile >= 2;

/* ---- planets ------------------------------------------------------------------ */
export type PlanetId =
  | 'atlas' | 'kestrel' | 'esker' | 'brandt' | 'galloway' | 'shoals' | 'varna' | 'halcyon'
  | 'veil' | 'odessa' | 'cassia' | 'solace' | 'thule' | 'meridian' | 'tessera' | 'argent';
export type Kind = 'yard' | 'station' | 'belt' | 'giant' | 'relay' | 'nebula' | 'outpost' | 'planet' | 'fortress' | 'foundry';

export interface Planet {
  id: PlanetId;
  name: string;
  kind: Kind;
  kindLabel: string;
  x: number; y: number;
  size: 1 | 2 | 3;               // population: tribute and the cost of winning it over
  text: string;
  produces: GoodId[];            // cheap here
  demands: GoodId[];             // dear here
  owner: RegimeId | null;        // at the start of a campaign (null: independent)
  loyalty: number;               // to that owner (or to its own independence)
  tint?: [string, string, string];
}

export const PLANETS: Planet[] = [
  { id: 'atlas', name: 'ATLAS YARDS', kind: 'yard', kindLabel: 'Directorate capital · shipyard', x: 160, y: 930, size: 3, owner: 'directorate', loyalty: 92,
    text: 'The Directorate’s yards and seat of government, where the ATLAS-VII was refitted and her crew signed on.', produces: ['machinery', 'arms'], demands: ['food', 'ore'] },
  { id: 'kestrel', name: 'KESTREL STATION', kind: 'station', kindLabel: 'Trading post', x: 280, y: 840, size: 2, owner: 'directorate', loyalty: 70,
    text: 'A ring station on the old trade lane. Loud, crowded, always open, and flying the Directorate’s flag since last year.', produces: ['luxuries', 'fuel'], demands: ['ore', 'medicine'] },
  { id: 'esker', name: 'ESKER', kind: 'outpost', kindLabel: 'Ice moon', x: 700, y: 1040, size: 1, owner: 'directorate', loyalty: 55,
    text: 'An ice moon cut into terraces by water miners. Cold, quiet and only half convinced by the posters.', produces: ['water'], demands: ['machinery', 'food'] },
  { id: 'brandt', name: 'BRANDT’S REACH', kind: 'outpost', kindLabel: 'Mining moon', x: 110, y: 500, size: 1, owner: 'junta', loyalty: 66,
    text: 'Strip mines on a grey moon, worked under Junta guns. The miners keep their heads down.', produces: ['ore'], demands: ['food', 'medicine'] },
  { id: 'galloway', name: 'FORT GALLOWAY', kind: 'fortress', kindLabel: 'Junta capital · citadel', x: 300, y: 140, size: 3, owner: 'junta', loyalty: 92,
    text: 'A citadel moon ringed with gun platforms. The Marshal rules the Junta from its deepest bunker.', produces: ['arms'], demands: ['fuel', 'machinery'] },
  { id: 'shoals', name: 'THE SHOALS', kind: 'belt', kindLabel: 'Asteroid belt', x: 600, y: 470, size: 1, owner: 'junta', loyalty: 58,
    text: 'A wide belt of rubble and ore haulers. Keep the shields up.', produces: ['ore'], demands: ['water', 'machinery'] },
  { id: 'varna', name: 'VARNA', kind: 'giant', kindLabel: 'Gas giant', x: 960, y: 120, size: 2, owner: null, loyalty: 60,
    text: 'A banded giant with a fierce magnetosphere. Its skimmer towns sell fuel to anyone.', produces: ['fuel'], demands: ['machinery', 'medicine'] },
  { id: 'halcyon', name: 'HALCYON RELAY', kind: 'relay', kindLabel: 'Comms relay', x: 860, y: 640, size: 1, owner: null, loyalty: 50,
    text: 'A relay mast at the crossroads of the sector. Whoever holds it hears everything.', produces: [], demands: ['food', 'water', 'luxuries'] },
  { id: 'veil', name: 'VEIL', kind: 'planet', kindLabel: 'Ocean world', x: 1080, y: 960, size: 2, owner: 'cartel', loyalty: 62,
    text: 'A warm ocean world of floating farms. The Cartel bought it, island by island.', produces: ['food', 'water'], demands: ['machinery', 'arms'], tint: ['#a9e7ff', '#2f7fb4', '#0c2440'] },
  { id: 'odessa', name: 'ODESSA DRIFT', kind: 'nebula', kindLabel: 'Nebula', x: 1290, y: 690, size: 1, owner: null, loyalty: 50,
    text: 'A slow cloud of ionised gas where gas-farmers brew medicines. Instruments wander.', produces: ['medicine'], demands: ['fuel', 'food'] },
  { id: 'cassia', name: 'CASSIA', kind: 'planet', kindLabel: 'Farm world', x: 1200, y: 400, size: 2, owner: 'synod', loyalty: 74,
    text: 'Golden fields and shrine towers. Cassia’s harvest feeds the Synod’s pilgrims.', produces: ['food'], demands: ['machinery', 'fuel'], tint: ['#f6e3a0', '#a9973a', '#3a3410'] },
  { id: 'solace', name: 'SOLACE', kind: 'planet', kindLabel: 'Synod capital · shrine world', x: 1290, y: 260, size: 3, owner: 'synod', loyalty: 95,
    text: 'A pale world of cloisters and bells, seat of the Hierarch. Its light is visible across the sector.', produces: ['food', 'medicine'], demands: ['ore', 'machinery'], tint: ['#f4ecff', '#a98ad6', '#2d1f4a'] },
  { id: 'thule', name: 'THULE OUTPOST', kind: 'outpost', kindLabel: 'Frontier outpost', x: 1590, y: 560, size: 1, owner: 'synod', loyalty: 60,
    text: 'A handful of domes on a cold moon, converted by Synod missionaries.', produces: ['ore'], demands: ['food', 'medicine', 'fuel'] },
  { id: 'meridian', name: 'MERIDIAN', kind: 'planet', kindLabel: 'Colony world', x: 2180, y: 120, size: 2, owner: null, loyalty: 65,
    text: 'A young colony at the edge of the sector, proud of belonging to nobody. Yet.', produces: ['water'], demands: ['machinery', 'medicine', 'food'] },
  { id: 'tessera', name: 'TESSERA', kind: 'foundry', kindLabel: 'Foundry world', x: 1700, y: 860, size: 2, owner: 'cartel', loyalty: 70,
    text: 'One continent-wide foundry under a brown sky. Halvard owns the smelters and the people in them.', produces: ['machinery', 'arms'], demands: ['ore', 'water'] },
  { id: 'argent', name: 'PORT ARGENT', kind: 'station', kindLabel: 'Cartel capital · exchange', x: 1440, y: 1030, size: 3, owner: 'cartel', loyalty: 90,
    text: 'The Cartel’s exchange station: a glittering wheel of banks, warehouses and private docks.', produces: ['luxuries'], demands: ['ore', 'fuel', 'food'] },
];
export const planet = (id: PlanetId) => PLANETS.find((p) => p.id === id)!;

/* ---- lanes -------------------------------------------------------------------- */
export interface Lane { a: PlanetId; b: PlanetId; len: number }   // len: watches to fly it
const PAIRS: [PlanetId, PlanetId][] = [
  ['atlas', 'kestrel'], ['atlas', 'brandt'], ['atlas', 'esker'], ['kestrel', 'esker'], ['kestrel', 'brandt'],
  ['kestrel', 'shoals'], ['kestrel', 'halcyon'], ['brandt', 'galloway'], ['brandt', 'shoals'], ['galloway', 'shoals'],
  ['galloway', 'varna'], ['shoals', 'varna'], ['shoals', 'halcyon'], ['esker', 'veil'], ['esker', 'halcyon'],
  ['halcyon', 'varna'], ['halcyon', 'cassia'], ['halcyon', 'veil'], ['halcyon', 'odessa'], ['varna', 'cassia'],
  ['varna', 'solace'], ['veil', 'odessa'], ['veil', 'argent'], ['odessa', 'cassia'], ['odessa', 'thule'],
  ['odessa', 'argent'], ['odessa', 'tessera'], ['cassia', 'solace'], ['cassia', 'thule'], ['solace', 'meridian'],
  ['thule', 'meridian'], ['thule', 'tessera'], ['tessera', 'argent'],
];
/** A stable 0..1 number per lane, so its quirks stay put between visits. */
function laneNoise(a: PlanetId, b: PlanetId): number {
  let x = 7;
  for (const c of `${a}|${b}`) x = (x * 131 + c.charCodeAt(0)) % 2147483647;
  return (x % 1000) / 1000;
}
/**
 * Watches to fly a lane: the distance, made irregular by the lane itself
 * (currents, debris, old beacons: some lanes are quick, some crawl), and
 * slower still through a nebula or a belt.
 */
export const LANES: Lane[] = PAIRS.map(([a, b]) => {
  const p = planet(a), q = planet(b);
  let f = 0.45 + laneNoise(a, b) * 1.3;
  for (const z of [p, q]) { if (z.kind === 'nebula') f *= 1.25; if (z.kind === 'belt') f *= 1.15; }
  // how far the lane really is: most are one shift, the longer ones 1½, the very far ones 2
  const reach = (Math.hypot(p.x - q.x, p.y - q.y) * f) / 145;
  const len = a === 'meridian' || b === 'meridian' ? 2 : reach >= 4.5 ? 2 : reach >= 3.5 ? 1.5 : 1;
  return { a, b, len };
});
/** A lane length for people: 1, 1½, 2. */
export const lenText = (n: number) => (n % 1 ? `${Math.floor(n) || ''}½` : String(n));
export const laneBetween = (a: PlanetId, b: PlanetId) => LANES.find((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a)) ?? null;
export const neighbours = (id: PlanetId): PlanetId[] => LANES.flatMap((l) => (l.a === id ? [l.b] : l.b === id ? [l.a] : []));

/* ---- geometry (the whole sector: 2280 × 1120; the NAV chart shows a window of it) ---- */
export const CW = 2280, CH = 1120;   // wide: Meridian lies far out on the eastern rim
export type P = [number, number];
/** A lane drawn from a to b: a gentle quadratic curve. Same curve both ways. */
export function laneCurve(a: PlanetId, b: PlanetId): [P, P, P] {
  const flip = PLANETS.findIndex((p) => p.id === a) > PLANETS.findIndex((p) => p.id === b);
  const [s, e] = flip ? [planet(b), planet(a)] : [planet(a), planet(b)];
  const mx = (s.x + e.x) / 2, my = (s.y + e.y) / 2;
  const dx = e.x - s.x, dy = e.y - s.y, len = Math.hypot(dx, dy);
  const bend = len * (laneNoise(s.id, e.id) - 0.5) * 0.4;   // each lane bends its own way
  const c: [P, P, P] = [[s.x, s.y], [mx - (dy / len) * bend, my + (dx / len) * bend], [e.x, e.y]];
  return flip ? [c[2], c[1], c[0]] : c;
}
const lerp = (a: P, b: P, t: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
/** Split a quadratic at t: the first part, the second part. */
export function split([p0, p1, p2]: [P, P, P], t: number): [[P, P, P], [P, P, P]] {
  const a = lerp(p0, p1, t), b = lerp(p1, p2, t), m = lerp(a, b, t);
  return [[p0, a, m], [m, b, p2]];
}
/** Point and heading (degrees) at t along a quadratic. */
export function along(c: [P, P, P], t: number): { x: number; y: number; ang: number } {
  const [p0, p1, p2] = c;
  const m = split(c, t)[0][2];
  const dx = 2 * (1 - t) * (p1[0] - p0[0]) + 2 * t * (p2[0] - p1[0]);
  const dy = 2 * (1 - t) * (p1[1] - p0[1]) + 2 * t * (p2[1] - p1[1]);
  return { x: m[0], y: m[1], ang: (Math.atan2(dy, dx) * 180) / Math.PI };
}
export const qPath = ([p0, p1, p2]: [P, P, P]) => `M${p0[0].toFixed(1)} ${p0[1].toFixed(1)} Q${p1[0].toFixed(1)} ${p1[1].toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;

/* ---- fleets at the start of a campaign ---------------------------------------------- */
export interface FleetShip { id: string; name: string; regime: RegimeId; home: PlanetId; patrol?: boolean /* only flies the lanes: takes no planets */ }
export const FLEET: FleetShip[] = [
  { id: 'vigil', name: 'DNS VIGIL', regime: 'directorate', home: 'kestrel' },
  { id: 'resolute', name: 'DNS RESOLUTE', regime: 'directorate', home: 'atlas' },
  { id: 'hammerfall', name: 'IJS HAMMERFALL', regime: 'junta', home: 'galloway' },
  { id: 'bastion', name: 'IJS BASTION', regime: 'junta', home: 'shoals' },
  { id: 'graven', name: 'IJS GRAVEN', regime: 'junta', home: 'brandt' },
  { id: 'penitent', name: 'SV PENITENT', regime: 'synod', home: 'solace' },
  { id: 'lantern', name: 'SV LANTERN', regime: 'synod', home: 'cassia' },
  { id: 'dividend', name: 'CMV DIVIDEND', regime: 'cartel', home: 'argent' },
  { id: 'surety', name: 'CMV SURETY', regime: 'cartel', home: 'tessera' },
  // patrols: they keep the lanes busy, and leave the balance of the campaign alone
  { id: 'steadfast', name: 'DNS STEADFAST', regime: 'directorate', home: 'atlas', patrol: true },
  { id: 'concord', name: 'DNS CONCORD', regime: 'directorate', home: 'kestrel', patrol: true },
  { id: 'sentinel', name: 'DNS SENTINEL', regime: 'directorate', home: 'esker', patrol: true },
  { id: 'valiant', name: 'DNS VALIANT', regime: 'directorate', home: 'atlas', patrol: true },
  { id: 'ironside', name: 'IJS IRONSIDE', regime: 'junta', home: 'galloway', patrol: true },
  { id: 'warden', name: 'IJS WARDEN', regime: 'junta', home: 'brandt', patrol: true },
  { id: 'rampart', name: 'IJS RAMPART', regime: 'junta', home: 'shoals', patrol: true },
  { id: 'sabre', name: 'IJS SABRE', regime: 'junta', home: 'galloway', patrol: true },
  { id: 'vesper', name: 'SV VESPER', regime: 'synod', home: 'solace', patrol: true },
  { id: 'candle', name: 'SV CANDLE', regime: 'synod', home: 'cassia', patrol: true },
  { id: 'pilgrim', name: 'SV PILGRIM', regime: 'synod', home: 'thule', patrol: true },
  { id: 'psalm', name: 'SV PSALM', regime: 'synod', home: 'solace', patrol: true },
  { id: 'premium', name: 'CMV PREMIUM', regime: 'cartel', home: 'argent', patrol: true },
  { id: 'ledger', name: 'CMV LEDGER', regime: 'cartel', home: 'tessera', patrol: true },
  { id: 'margin', name: 'CMV MARGIN', regime: 'cartel', home: 'veil', patrol: true },
  { id: 'windfall', name: 'CMV WINDFALL', regime: 'cartel', home: 'argent', patrol: true },
];
const PATROLS = new Set(FLEET.filter((f) => f.patrol).map((f) => f.id));
export const isPatrol = (id: string) => PATROLS.has(id);

/** Deterministic random, so the stars stay put between visits. */
export function seeded(seed: number) {
  return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
}

/* ---- regions: what each kind of place throws at a ship ------------------------------- */
/**
 * The faults a place makes likelier (× on their chance) and its pace (× on the
 * calm between faults: below 1 busier, above 1 quieter). 'deep' is the open
 * space in the middle of a long lane: the quietest place there is.
 */
export type RegionId = Kind | 'deep';
export interface Region {
  label: string;           // "THE SHOALS" style heading uses the planet; this is the kind of place
  hazards: string;         // in words, for the NAV and the radio
  faults: Partial<Record<'sawtooth' | 'flatline' | 'spikes' | 'oscillation' | 'drift' | 'overheat' | 'radiation' | 'collision' | 'carrier' | 'gravity', number>>;
  pace: number;
  warn: string;            // the radio line on entering it ({name}: the place)
}
export const REGIONS: Record<RegionId, Region> = {
  belt: { label: 'Asteroid belt', hazards: 'Debris strikes and collisions', faults: { collision: 4, spikes: 4 }, pace: 0.85,
    warn: 'Rocks all over the scope: we are in {name}. Shields up, watch for strikes and anything on a collision course.' },
  giant: { label: 'Gas giant', hazards: 'Radiation storms, core heat, a deep gravity well', faults: { radiation: 4, gravity: 4, overheat: 2 }, pace: 0.95,
    warn: '{name}’s magnetosphere is lighting up the counters. Expect radiation alarms, and keep an eye on the core.' },
  nebula: { label: 'Nebula', hazards: 'Sensor drift, resonance', faults: { drift: 4, oscillation: 3.5, flatline: 1.5 }, pace: 0.9,
    warn: 'Into {name}. The gas plays tricks on the instruments: drift and resonance, mostly.' },
  relay: { label: 'Comms relay', hazards: 'Signal dropouts', faults: { flatline: 4, carrier: 4, sawtooth: 1.5 }, pace: 1.1,
    warn: 'Near {name}. The mast floods every band: expect the sensors to drop out.' },
  outpost: { label: 'Frontier moon', hazards: 'Pressure swings', faults: { sawtooth: 4 }, pace: 1.1,
    warn: 'Cold out here by {name}. The lines freeze and the pressure cycles: watch the mix.' },
  station: { label: 'Busy station', hazards: 'Heavy traffic', faults: { collision: 3 }, pace: 1.05,
    warn: 'Traffic around {name}. Tugs everywhere: watch the radar.' },
  yard: { label: 'Shipyard', hazards: 'Yard traffic', faults: { collision: 1.8, sawtooth: 1.5 }, pace: 1.25,
    warn: 'Inside the {name} traffic zone. Quiet enough, if the tugs keep clear.' },
  fortress: { label: 'Fortified moon', hazards: 'Jamming, patrol traffic', faults: { flatline: 3, carrier: 3, collision: 2 }, pace: 0.95,
    warn: 'Gun platforms around {name} are jamming every band. Expect dropouts.' },
  foundry: { label: 'Foundry world', hazards: 'Heat, smelter radiation', faults: { overheat: 3.5, radiation: 2 }, pace: 1,
    warn: '{name}’s smelters are cooking the whole sky. Mind the core temperature.' },
  planet: { label: 'Settled world', hazards: 'Calm space', faults: {}, pace: 1.3,
    warn: 'Calm skies around {name}. Enjoy it.' },
  deep: { label: 'Deep space', hazards: 'Nothing for light-hours: quiet', faults: {}, pace: 1.45,
    warn: 'Open space between {name}. Nothing out here but us.' },
};
