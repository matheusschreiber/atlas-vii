/**
 * The Directorate campaign: the ATLAS-VII is one ship of the Directorate's
 * fleet, and the Corvane Sector (sector.ts) is to be brought under its banner,
 * planet by planet, against three rival regimes.
 *
 *  - The ship flies lanes between planets: plot a course while docked, and
 *    every shift moves her along it (a full shift 1 watch, a clean one 1¼,
 *    standing down early the share served, a failed one nothing).
 *  - Rival fleets (and two Directorate ships flown by Command) fly their own
 *    routes in sector time, pressing on planets until they flip. Sector time
 *    runs while you play: in full on shift, slower off shift, and not at all
 *    when the tab is hidden or you have walked away.
 *  - Colonizing: docked at a planet not yet the Directorate's, win it over by
 *    aid (dearer, loyal) or by force (cheaper, resentful, costs hull and some
 *    crew goodwill). Either needs supplies (credits), loyal crew and a decent
 *    shift record.
 *  - Holding: Directorate planets pay tribute every few shifts (credits and
 *    parts), lose loyalty when neglected, and rebel at zero. A failed shift in
 *    rival space costs a planet.
 *  - Contested lanes (a rival's space): more faults, ambushes (COLLISION)
 *    and jamming (FLATLINE), and contraband patrols.
 *  - Trade: money comes from trade, not shifts. Each planet sells some goods
 *    cheaply and pays well for others; selling a lot drives a price down, prices
 *    drift and shortages spike them. The hold is a few slots; bad shifts damage
 *    the cargo. Own planets trade cheaper, rivals tax you or refuse outright;
 *    banned goods are seized, or sold on the black market for a lot.
 *  - Fuel: every watch of lane burns FUEL_PER_WATCH % of the tank, more on autopilot.
 *    Only ports sell it. Run dry mid-lane and she is adrift (adrift.ts): dead
 *    throttles, off her route, until some port's tugs catch her, or a friendly ship
 *    near enough comes over with fuel. Other ships run dry too, and can be helped.
 *  - Command sends orders (take a planet, supply run, show the flag), and the
 *    campaign ends when the rivals are gone, or when the Directorate falls.
 *
 * State lives in its own localStorage key.
 */
import { bus, el } from './utils';
import { sfx } from './sfx';
import { crewRadio } from './feedback';
import { crew, crewActivity, crewOpinion, crewSay, type CrewId, crewInfo } from './crew';
import { isFaultActive, type Pattern } from './faults';
import { driftPoint, driftPort, nearestOnLane, type Adrift } from './adrift';
import { controlValues, controls, throttles } from './widgets';
import { abortManeuver, setCrewFlying, type Maneuver } from './maneuver';
import { DELEGATE_RANK, MANEUVER_RANK, RANKS } from './ranks';
import { leaderSvg } from './leaders';
import { logRadio } from './radiolog';
import {
  SHIFT_LENGTH_MS, formatCredits, hull, shutdown, isShiftRunning, service, setFaultBias, setPaceScale, setPortCheck, setReportExtras,
  shiftProgress, standDownThrottleFaults, stats, wallet, type ShiftLog,
} from './shift';
import {
  FLEET, GOODS, LANES, OURS, PLANETS, REGIMES, REGIONS, RIVALS, along, good, isFragile, isPatrol, laneBetween, laneCurve, neighbours, planet, regime,
  type FleetShip, type GoodId, type PlanetId, type RegimeId, type RegionId,
} from './sector';

/* ---- tuning --------------------------------------------------------------------- */
export const AI_WATCH_S = 1450;          // sector-seconds for a fleet ship to fly one watch (speed 1)
const OFF_SHIFT_RATE = 0.35;     // sector time off shift, while you are at the console
const IDLE_MS = 3 * 60 * 1000;   // no input for this long: sector time stops
/** Off shift the crew keeps her sailing, slower: real seconds per watch of lane (your shift does one in 300). */
export const CREW_SAIL_S = 900;
export const SLOT_UNITS = 10;    // units of one good a hold slot carries
const TRIBUTE_EVERY = 3;         // shifts
const PRICE_STEP = 0.03;         // a unit bought (+) or sold (−) moves the local price this much
export const UPGRADES = {
  hold: { cost: 900, label: 'EXPANDED HOLD', text: 'Two more cargo slots (4 → 6).' },
  cold: { cost: 600, label: 'COLD STORAGE', text: 'Fragile goods take half the damage of a bad shift.' },
} as const;
/** Fuel, in % of the tank: what a watch of lane burns, and how much faster the autopilot burns it. */
export const FUEL_PER_WATCH = 30;
export const AUTOPILOT_BURN = 1.5;
const FUEL_UNIT = 16;            // % of the tank in one market unit of fuel: its price sets the price at the pump
const DRIFT_SLOWER = 1.2;        // adrift she takes this much longer than the rest of the lane would have
const DRIFT_MIN_S = 90;
/* Rescues. Distances are in sector units (the chart is 2280 wide), speeds in units per real second. */
export const ALLY_REL = 30;             // relations from which a government's ships come to your help
export const RESCUE_SHARE = 20;         // % of your tank a drifting ship is given
const RESCUE_REL = 20;                  // what that does for relations
const HELP_RANGE = 500;                 // how near a friendly ship must be to answer you
const HELP_AFTER_S = 8;                 // adrift this long before anyone answers
const HELPER_SPEED = 5, DETOUR_SPEED = 3;
const DETOUR_WATCH = 300;               // off the lanes, this far burns a watch's worth of fuel
const MEET = 12;                        // alongside
const SOS_RANGE = 600;                  // only ships this near you run dry: a call you could never answer is no use
const SOS_LASTS_S = 720;                // until tugs reach them
const sosGap = () => 480 + Math.random() * 600;   // between calls
const GRANT = 400;               // Command's allowance at the start of a campaign

/* ---- state ------------------------------------------------------------------------ */
export type Tone = 'good' | 'warn' | 'bad' | 'info';
export interface PlanetState { owner: RegimeId | null; loyalty: number; wonBy?: 'force' | 'aid'; lastVisit?: number }
export interface Mover { id: string; regime: RegimeId; at: PlanetId | null; from: PlanetId | null; to: PlanetId | null; progress: number; dwell: number; pressing: number; gone?: boolean; drift?: Adrift /* out of fuel, calling for help */; aside?: Aside /* off her lane or out of port, on a rescue or on the way back from one */ }
interface Aside { x: number; y: number; ang: number; to: 'help' | 'home' }
/** The ATLAS-VII off her lane under power: out to a drifting ship, holding beside her once she is helped (until a new route is chosen), or to a lane. */
export interface Detour { x: number; y: number; ang: number; leg: 'out' | 'hold' | 'back'; id?: string }
export interface Lot { good: GoodId; qty: number; cond: number; cost: number }   // cost: what the units held were bought for, in all
interface Market { drift: Record<GoodId, number>; pressure: Record<GoodId, number> }
export interface Shortage { planet: PlanetId; good: GoodId; until: number }
export interface LedgerEntry {
  at: number; shiftNo: number; run: number;
  kind: 'buy' | 'sell' | 'black' | 'seized' | 'fine' | 'tribute' | 'colonize' | 'order' | 'upgrade' | 'grant' | 'fuel';
  planet: PlanetId | null; good?: GoodId; qty?: number; amount: number; profit?: number; note?: string;
}
export interface Order {
  kind: 'take' | 'supply' | 'garrison';
  planet: PlanetId; good?: GoodId; qty?: number; rival?: RegimeId;
  reward: number; issued: number; due: number; text: string;
}
export interface Dispatch { at: number; text: string; regime: RegimeId | null; tone: Tone }
export interface Ship { at: PlanetId | null; from: PlanetId | null; to: PlanetId | null; progress: number; course: PlanetId | null; downUntil?: number; pending?: Maneuver /* a takeoff ordered, or a landing due */; burnt?: number /* how far along the lane fuel has been burnt for */; drift?: Adrift /* out of fuel */; detour?: Detour; answering?: string /* the drifting ship she is taking off to help */ }
export interface Ending { won: boolean; at: number; shiftNo: number; shown: boolean }
interface Campaign {
  v: 1;
  no: number;                    // campaigns started (1 = the first)
  started: number;
  startShift: number;
  time: number;                  // sector-seconds elapsed
  planets: Record<PlanetId, PlanetState>;
  fleet: Mover[];
  ship: Ship;
  fuel: number;                  // % of the tank
  hold: Lot[];
  slots: number;
  cold: boolean;
  markets: Record<PlanetId, Market>;
  shortages: Shortage[];
  seen: Partial<Record<PlanetId, { shiftNo: number; sell: Partial<Record<GoodId, number>> }>>;
  ledger: LedgerEntry[];
  run: number;                   // trade runs: one per departure
  order: Order | null;
  ordersDone: number;
  ordersFailed: number;
  dispatches: Dispatch[];
  lastShift: number;
  tributeAt: number;
  tributeTotal: number;
  wonForce: number;
  wonAid: number;
  lost: number;
  over: Ending | null;
  unseen: boolean;               // something on the chart you have not looked at
  briefed: boolean;
  sosIn: number;                 // seconds until another ship may run dry near you
  relations: Partial<Record<RegimeId, number>>;   // −100 … 100: how a government feels about the ATLAS-VII
}

const KEY = 'atlas-vii:campaign:v1';
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const pick = <T,>(list: T[]): T => list[Math.floor(Math.random() * list.length)];
function weighted<T>(list: { v: T; w: number }[]): T | null {
  const total = list.reduce((s, x) => s + Math.max(0, x.w), 0);
  if (total <= 0) return null;
  let r = Math.random() * total;
  for (const x of list) if ((r -= Math.max(0, x.w)) <= 0) return x.v;
  return list[list.length - 1].v;
}

function freshMarkets(): Record<PlanetId, Market> {
  const m = {} as Record<PlanetId, Market>;
  for (const p of PLANETS) {
    const drift = {} as Record<GoodId, number>, pressure = {} as Record<GoodId, number>;
    for (const g of GOODS) { drift[g.id] = 0.9 + Math.random() * 0.2; pressure[g.id] = 0; }
    m[p.id] = { drift, pressure };
  }
  return m;
}
/** A ship at the start: the war fleets in port, the patrols already out, somewhere along a lane from home. */
function launch(f: FleetShip): Mover {
  const m: Mover = { id: f.id, regime: f.regime, at: f.home, from: null, to: null, progress: 0, dwell: 30 + Math.random() * 120, pressing: 0 };
  if (!f.patrol) return m;
  const to = pick(neighbours(f.home));
  return { ...m, at: null, from: f.home, to, progress: Math.random() * laneBetween(f.home, to)!.len };
}
function fresh(no = 1, keep?: Partial<Campaign>): Campaign {
  const planets = {} as Record<PlanetId, PlanetState>;
  for (const p of PLANETS) planets[p.id] = { owner: p.owner, loyalty: p.loyalty };
  return {
    v: 1, no, started: Date.now(), startShift: stats.shiftsWorked(), time: 0,
    planets,
    fleet: FLEET.map(launch),
    ship: { at: 'atlas', from: null, to: null, progress: 0, course: null },
    fuel: 100,
    hold: [], slots: keep?.slots ?? 4, cold: keep?.cold ?? false,
    markets: freshMarkets(), shortages: [], seen: {}, ledger: [], run: 1,
    order: null, ordersDone: 0, ordersFailed: 0, dispatches: [],
    lastShift: stats.shiftsWorked(), tributeAt: stats.shiftsWorked(), tributeTotal: 0,
    wonForce: 0, wonAid: 0, lost: 0, over: null, unseen: true, briefed: false, sosIn: 300, relations: {},
  };
}

let C: Campaign = (() => {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && s.v === 1 && s.planets) {
      const c = { ...fresh(s.no), ...s } as Campaign;
      // ships added to the game since this campaign began; a fallen government sends none
      for (const f of FLEET) if (!c.fleet.some((m) => m.id === f.id)) c.fleet.push({ ...launch(f), gone: !PLANETS.some((p) => c.planets[p.id].owner === f.regime) });
      return c;
    }
  } catch { /* fall through */ }
  return fresh();
})();
let isNew = !localStorage.getItem(KEY);
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(C)); } catch { /* storage blocked */ } };
/** Without fuel under way the levers are dead (and look it: style.css). */
function syncThrottles() {
  throttles.dead = Boolean(C.ship.drift);
  document.body.classList.toggle('adrift', throttles.dead);
}
syncThrottles();
/** Something changed that the chart or the port card shows. */
function changed(kind = 'state') { syncThrottles(); save(); bus.emit({ type: 'campaign', source: kind }); }

/* ---- reading the state ---------------------------------------------------------------- */
export const campaign = {
  no: () => C.no,
  /** How a government feels about you: −100 (at war) … 100 (fast friends). */
  relation: (r: RegimeId) => C.relations[r] ?? 0,
  time: () => C.time,
  planet: (id: PlanetId): Readonly<PlanetState> => C.planets[id],
  fleet: (): readonly Mover[] => C.fleet.filter((m) => !m.gone),
  ship: (): Readonly<Ship> => C.ship,
  hold: (): readonly Lot[] => C.hold,
  slots: () => C.slots,
  cold: () => C.cold,
  order: () => C.order,
  dispatches: (): readonly Dispatch[] => C.dispatches,
  ledger: (): readonly LedgerEntry[] => C.ledger,
  shortages: (): readonly Shortage[] => C.shortages,
  over: () => C.over,
  unseen: () => C.unseen,
  seen() { if (C.unseen) { C.unseen = false; save(); } },
  totals: () => ({ wonForce: C.wonForce, wonAid: C.wonAid, lost: C.lost, ordersDone: C.ordersDone, ordersFailed: C.ordersFailed, tribute: C.tributeTotal, shifts: stats.shiftsWorked() - C.startShift, started: C.started }),
  held: (r: RegimeId) => PLANETS.filter((p) => C.planets[p.id].owner === r).length,
  alive: (r: RegimeId) => PLANETS.some((p) => C.planets[p.id].owner === r),
};

/** The planet the ship is lying at (no shift running), or null under way. */
export function dockedAt(): PlanetId | null {
  return !isShiftRunning() && C.ship.at ? C.ship.at : null;
}
/** Where the ship is, with the running shift's way so far. */
export function shipPosition(): { at: PlanetId | null; from: PlanetId | null; to: PlanetId | null; progress: number; len: number } {
  const s = C.ship;
  const live = s.drift || s.detour ? 0 : shiftProgress();   // off her lane she makes no more way along it
  if (s.at) return { at: s.at, from: null, to: null, progress: 0, len: 0 };
  const len = laneBetween(s.from!, s.to!)?.len ?? 1;
  return { at: null, from: s.from, to: s.to, progress: Math.max(0, Math.min(len, s.progress + (live ?? 0))), len };
}

/** The rival whose space a lane runs through (either end held by them), or null. */
export function laneRival(a: PlanetId, b: PlanetId): RegimeId | null {
  const oa = C.planets[a].owner, ob = C.planets[b].owner;
  if (ob && ob !== OURS) return ob;
  if (oa && oa !== OURS) return oa;
  // a rival ship on the lane makes it contested too
  const m = C.fleet.find((x) => !x.gone && !x.aside && !x.drift && !isPatrol(x.id) && x.regime !== OURS && !x.at && ((x.from === a && x.to === b) || (x.from === b && x.to === a)));
  return m ? m.regime : null;
}
/** Where the ATLAS-VII is on the chart, and which way she points. */
export function shipSpot(): { x: number; y: number; ang: number } {
  const s = C.ship;
  if (s.drift) return driftPoint(s.drift);
  if (s.detour) return s.detour;
  const p = shipPosition();
  if (p.at) return { x: planet(p.at).x, y: planet(p.at).y, ang: 0 };
  return along(laneCurve(p.from!, p.to!), Math.min(1, p.progress / p.len));
}
/** Off her lane: the planet whose neighbourhood she is in, or null out in the open. */
function nearShore() {
  const { x, y } = shipSpot();
  return PLANETS.find((p) => Math.hypot(p.x - x, p.y - y) < 120) ?? null;
}
/** The rival whose space the ship is in right now, or null. */
export function shipRival(): RegimeId | null {
  const p = shipPosition();
  if (C.ship.drift || C.ship.detour) { const near = nearShore(), o = near && C.planets[near.id].owner; return o && o !== OURS ? o : null; }
  if (p.at) { const o = C.planets[p.at].owner; return o && o !== OURS ? o : null; }
  return laneRival(p.from!, p.to!);
}

/**
 * The kind of space the ship is in: the planet she lies at, or on a lane the
 * nearer end; the middle of a long lane is deep space, the quietest of all.
 */
export function shipRegion(): { id: RegionId; name: string; key: string } {
  const p = shipPosition();
  if (p.at) return { id: planet(p.at).kind, name: planet(p.at).name, key: p.at };
  if (C.ship.drift || C.ship.detour) {
    const near = nearShore();
    return near ? { id: near.kind, name: near.name, key: near.id } : { id: 'deep', name: 'open space', key: 'deep:adrift' };
  }
  const t = p.progress / p.len;
  if (p.len >= 1.5 && t > 0.3 && t < 0.7) return { id: 'deep', name: `${planet(p.from!).name} and ${planet(p.to!).name}`, key: `deep:${p.from}:${p.to}` };
  const near = planet(t < 0.5 ? p.from! : p.to!);
  return { id: near.kind, name: near.name, key: near.id };
}
/** The region a planet puts a ship in (for the NAV). */
export const regionOf = (id: PlanetId) => REGIONS[planet(id).kind];

/* ---- dispatches and the radio ------------------------------------------------------------ */
const radioQueue: { name: string; pitch: number; text: string; tone: Tone; regime: RegimeId; role: string }[] = [];
function dispatch(text: string, tone: Tone, r: RegimeId | null = null, radio: false | 'command' | RegimeId = false) {
  C.dispatches.unshift({ at: Date.now(), text, regime: r, tone });
  C.dispatches.length = Math.min(C.dispatches.length, 40);
  C.unseen = true;
  if (radio) {
    const rg = regime(radio === 'command' ? OURS : radio);
    radioQueue.push({
      name: radio === 'command' ? 'DIRECTORATE COMMAND' : `${rg.short} RADIO`, pitch: rg.voice, text, tone, regime: rg.id,
      role: radio === 'command' ? `${rg.leader} · orders for the ATLAS-VII` : `${rg.leader} · ${rg.style}`,
    });
    while (radioQueue.length > 3) radioQueue.shift();
    // in the log at once, even if the call itself waits for a quiet moment (or never plays)
    logRadio({ name: radioQueue[radioQueue.length - 1]?.name ?? rg.short, text, tone, channel: rg.id === OURS ? 'command' : 'outside', color: rg.color, to: 'ATLAS-VII' });
  }
}
/** Regime radio waits for a quiet moment: no shift, no report, no ceremony on screen. */
window.setInterval(() => {
  if (!radioQueue.length || isShiftRunning() || document.querySelector('.shift-report, .cm-overlay, .cp-ending')) return;
  const c = radioQueue.shift()!;
  crewRadio(c.name, c.pitch, c.text, c.tone, { portrait: leaderSvg(c.regime, 'cr-portrait', true), color: regime(c.regime).color, role: c.role, to: 'ATLAS-VII', channel: c.regime === OURS ? 'command' : 'outside', noLog: true });
}, 7000);

/* ---- markets ---------------------------------------------------------------------------- */
/** The local price of a good before the spread, the regime's terms and the cargo's state. */
function rawPrice(p: PlanetId, g: GoodId): number {
  const P = planet(p), m = C.markets[p];
  const local = P.produces.includes(g) ? 0.55 : P.demands.includes(g) ? 1.55 : 1;
  const short = C.shortages.some((s) => s.planet === p && s.good === g) ? 1.8 : 1;
  return good(g).base * local * m.drift[g] * Math.max(0.35, 1 + m.pressure[g]) * short;
}
export interface Quote { buy: number | null; sell: number | null; black: boolean; banned: boolean; why?: string }
/** What a planet's market offers for a good: buy and sell per unit (sell for perfect cargo). */
export function quote(p: PlanetId, g: GoodId): Quote {
  const owner = C.planets[p].owner;
  const raw = rawPrice(p, g);
  // the market's spread: you always buy dearer than you could sell back
  const B = 1.08, S = 0.92;
  if (owner === OURS) return { buy: Math.round(raw * B * 0.94), sell: Math.round(raw * S * 1.05), black: false, banned: false };
  if (!owner) return { buy: Math.round(raw * B), sell: Math.round(raw * S), black: false, banned: false };
  const r = regime(owner);
  if (r.bans.includes(g)) return { buy: null, sell: Math.round(good(g).base * 2.1 * Math.max(0.35, 1 + C.markets[p].pressure[g])), black: true, banned: true, why: `Contraband in ${r.adj} space: black market only` };
  const rel = C.relations[owner] ?? 0;
  if (r.refuses && rel < FRIENDS_TRADE) return { buy: null, sell: null, black: false, banned: false, why: `${r.name} does not trade with the Directorate (relations ${rel} of ${FRIENDS_TRADE} needed)` };
  // good relations shave the tariff (up to half of it), bad ones raise it (up to double)
  const tariff = r.tariff * (rel >= 0 ? 1 - rel / 200 : 1 - rel / 100);
  return { buy: Math.round(raw * B * (1 + tariff)), sell: Math.round(raw * S * (1 - tariff)), black: false, banned: false };
}
/** Damaged goods sell for less: perfect cargo full price, ruined cargo 30 %. */
export const condFactor = (cond: number) => 0.3 + 0.7 * clamp(cond, 0, 100) / 100;
/** Highest sell price seen elsewhere for a good (from your visits; all of them while the Directorate holds Halcyon Relay). */
export function bestKnownSale(g: GoodId, except: PlanetId | null): { planet: PlanetId; price: number } | null {
  const relay = C.planets.halcyon.owner === OURS;
  let best: { planet: PlanetId; price: number } | null = null;
  for (const p of PLANETS) {
    if (p.id === except) continue;
    const price = relay ? quote(p.id, g).sell : C.seen[p.id]?.sell[g];
    if (price != null && (!best || price > best.price)) best = { planet: p.id, price };
  }
  return best;
}
function noteSeen(p: PlanetId) {
  const sell: Partial<Record<GoodId, number>> = {};
  for (const g of GOODS) { const q = quote(p, g.id); if (q.sell != null) sell[g.id] = q.sell; }
  C.seen[p] = { shiftNo: stats.shiftsWorked(), sell };
}

function ledger(e: Omit<LedgerEntry, 'at' | 'shiftNo' | 'run'>) {
  C.ledger.unshift({ at: Date.now(), shiftNo: stats.shiftsWorked(), run: C.run, ...e });
  C.ledger.length = Math.min(C.ledger.length, 250);
  bus.emit({ type: 'ledger', source: e.kind });
}

export const holdUnits = () => C.hold.reduce((s, l) => s + l.qty, 0);
export const heldOf = (g: GoodId) => C.hold.filter((l) => l.good === g).reduce((s, l) => s + l.qty, 0);
/** Room for more of a good: space left in its slot(s) plus free slots. */
export const roomFor = (g: GoodId) => C.hold.filter((l) => l.good === g).reduce((s, l) => s + SLOT_UNITS - l.qty, 0) + (C.slots - C.hold.length) * SLOT_UNITS;

/** Buy units of a good at the port you are docked at. Returns the units bought. */
export function buy(g: GoodId, n: number): number {
  const p = dockedAt();
  if (!p) return 0;
  let bought = 0, paid = 0;
  for (let k = 0; k < n; k++) {
    const q = quote(p, g);
    if (q.buy == null || roomFor(g) <= 0 || wallet.get() < q.buy) break;
    if (!wallet.spend(q.buy, 'trade')) break;
    let lot = C.hold.find((l) => l.good === g && l.qty < SLOT_UNITS);
    if (!lot) { lot = { good: g, qty: 0, cond: 100, cost: 0 }; C.hold.push(lot); }
    lot.cond = (lot.cond * lot.qty + 100) / (lot.qty + 1);
    lot.qty++;
    lot.cost += q.buy;
    C.markets[p].pressure[g] += PRICE_STEP;
    bought++; paid += q.buy;
  }
  if (bought) {
    sfx.clunk();
    ledger({ kind: 'buy', planet: p, good: g, qty: bought, amount: -paid });
    noteSeen(p);
    changed('trade');
  }
  return bought;
}

/** Sell units of a good from the hold here. Returns the credits taken. */
export function sell(g: GoodId, n: number): number {
  const p = dockedAt();
  if (!p) return 0;
  let sold = 0, got = 0, basis = 0;
  const black = quote(p, g).black;
  for (let k = 0; k < n; k++) {
    const q = quote(p, g);
    const lot = [...C.hold].filter((l) => l.good === g).sort((a, b) => b.cond - a.cond)[0];
    if (q.sell == null || !lot) break;
    const price = Math.round(q.sell * condFactor(lot.cond));
    const unitCost = lot.cost / lot.qty;
    lot.cost -= unitCost;
    lot.qty--;
    if (lot.qty <= 0) C.hold.splice(C.hold.indexOf(lot), 1);
    C.markets[p].pressure[g] -= PRICE_STEP * (black ? 1.5 : 1);
    sold++; got += price; basis += unitCost;
  }
  if (sold) {
    wallet.add(got, 'trade');
    sfx.resolved(true);
    ledger({ kind: black ? 'black' : 'sell', planet: p, good: g, qty: sold, amount: got, profit: Math.round(got - basis) });
    noteSeen(p);
    changed('trade');
  }
  return got;
}

/** Jettison a lot (making room). */
export function dump(index: number) {
  if (!C.hold[index] || isShiftRunning()) return;
  C.hold.splice(index, 1);
  sfx.plateDrop();
  changed('trade');
}

export function buyUpgrade(kind: keyof typeof UPGRADES): boolean {
  const p = dockedAt();
  if (!p || C.planets[p].owner !== OURS) return false;
  if (kind === 'hold' && C.slots >= 6) return false;
  if (kind === 'cold' && C.cold) return false;
  if (!wallet.spend(UPGRADES[kind].cost, 'upgrade')) return false;
  if (kind === 'hold') C.slots = 6; else C.cold = true;
  sfx.ratchet();
  ledger({ kind: 'upgrade', planet: p, amount: -UPGRADES[kind].cost, note: UPGRADES[kind].label });
  changed('upgrade');
  return true;
}

/* ---- the ship's course ------------------------------------------------------------------- */
/** Plot (or clear) the next lane while docked. */
export function plotCourse(to: PlanetId | null) {
  const p = dockedAt();
  if (!p) return;
  if (to && !laneBetween(p, to)) return;
  if (crewJob) return;               // she is already lifting off
  callOff();
  C.ship.course = C.ship.course === to ? null : to;
  sfx.tick();
  changed('course');
}
/** Order the departure along the plotted lane: the journey begins once the takeoff has been flown. */
export function startJourney(): boolean {
  const s = C.ship;
  if (!s.at || !s.course || s.pending || C.over || C.fuel < 1) return false;
  order('takeoff');
  return true;
}
/**
 * Off the ground, and out along the plotted lane: the journey begins now. Off shift the crew sails her (at their
 * pace); on shift she sails at full speed from this moment (the part of the watch already gone
 * does not count towards the lane).
 */
function castOff() {
  const s = C.ship;
  if (!s.at || !s.course || C.over) return;
  s.pending = undefined;
  s.from = s.at; s.to = s.course; s.at = null; s.course = null;
  s.progress = -(shiftProgress() ?? 0);
  s.burnt = 0;
  C.run++;
  const answering = s.answering;
  s.answering = undefined;
  sfx.clunk();
  dispatch(`ATLAS-VII cast off from ${planet(s.from).name}, bound for ${planet(s.to).name}.`, 'info', C.planets[s.from].owner);
  if (answering && wreck(answering)) beginDetour(answering);
  changed('departed');
}
/** Turn back on the lane flown (off shift, under way). */
export function reverseCourse() {
  const s = C.ship;
  if (isShiftRunning() || s.at || !s.from || !s.to || s.drift || s.detour || crewJob) return;
  callOff();
  const len = laneBetween(s.from, s.to)!.len;
  [s.from, s.to] = [s.to, s.from];
  s.progress = s.burnt = Math.max(0, len - s.progress);
  sfx.clunk();
  dispatch(`ATLAS-VII came about: now bound for ${planet(s.to).name}.`, 'info');
  changed('course');
}

/* ---- fuel ---------------------------------------------------------------------------------- */
const autopilotOn = () => Boolean(controlValues.get('btn:AUTOPILOT')?.());
const burnRate = () => FUEL_PER_WATCH * (autopilotOn() ? AUTOPILOT_BURN : 1);
export const fuel = {
  /** % of the tank left. */
  get: () => C.fuel,
  /** % a lane of this many watches takes, by hand or on autopilot. */
  need: (watches: number, auto = false) => watches * FUEL_PER_WATCH * (auto ? AUTOPILOT_BURN : 1),
  /** % the rest of the lane takes at the present rate; 0 in port or adrift. */
  toGo() {
    const p = shipPosition();
    if (C.ship.detour) return C.ship.detour.leg === 'hold' ? 0 : detourFuel(C.ship.detour);
    return p.at || C.ship.drift ? 0 : Math.max(0, p.len - Math.max(p.progress, C.ship.burnt ?? 0)) * burnRate();
  },
  autopilot: autopilotOn,
  /** Is the autopilot burning extra fuel right now? Not in port, adrift, or holding off a planet: nothing burns there. */
  thirsty() {
    const p = shipPosition();
    return autopilotOn() && !p.at && !C.ship.drift && C.fuel > 0 && (C.ship.detour ? C.ship.detour.leg !== 'hold' : p.progress < p.len - 1e-6);
  },
  /** Credits for 1 % of the tank. Follows the port's price for fuel; a port that will not trade with you charges half as much again. */
  price(p: PlanetId) {
    const q = quote(p, 'fuel').buy;
    return (q ?? rawPrice(p, 'fuel') * 1.5) / FUEL_UNIT;
  },
  /** % the shortest lane out of this port takes, with 1 to spare; 0 under way. */
  least(): number {
    const p = dockedAt();
    return p ? Math.min(...neighbours(p).map((n) => laneBetween(p, n)!.len)) * FUEL_PER_WATCH + 1 : 0;
  },
  /**
   * Stranded: the tank will not reach even the nearest port, and neither your credits nor what the hold
   * would fetch here can buy what is missing. Gives the % to reach, or 0 if she can leave or you can pay.
   * While it lasts the FUEL STILL in the REPAIRS drawer is open (repair-still.ts).
   */
  stranded(): number {
    const p = dockedAt();
    if (!p) return 0;
    const least = fuel.least();
    if (C.fuel >= least) return 0;
    const cargo = C.hold.reduce((sum, l) => sum + (quote(p, l.good).sell ?? 0) * condFactor(l.cond) * l.qty, 0);
    return wallet.get() + cargo < (least - C.fuel) * fuel.price(p) ? least : 0;
  },
};
/** Fill the tank up to `level` %, or as far as your credits go. */
export function buyFuel(level: number) {
  const p = dockedAt();
  if (!p) return;
  const price = fuel.price(p);
  const n = Math.min(Math.min(100, level) - C.fuel, wallet.get() / price);
  if (n <= 0.05) return;
  const cost = Math.min(wallet.get(), Math.ceil(n * price));
  if (!wallet.spend(cost, 'fuel')) return;
  fuelled(p, n, cost);
}
/** A batch out of the FUEL STILL. */
export function brewFuel(n: number) {
  const p = dockedAt();
  if (p && n > 0) fuelled(p, n, 0);
}
function fuelled(p: PlanetId, n: number, cost: number) {
  C.fuel = Math.min(100, C.fuel + n);
  sfx.clunk();
  ledger({ kind: 'fuel', planet: p, amount: cost ? -cost : 0, note: `${cost ? Math.round(n) : n.toFixed(1)} % of the tank${cost ? '' : ', home made'}` });
  changed('fuel');
}

/** Every second under way: burn for the lane sailed since. A stretch is paid for once, even if a failed watch loses it again. */
function burn() {
  const s = C.ship, p = shipPosition();
  if (p.at || s.drift || s.detour) return;   // (off her lane: detourOn burns it)
  const from = s.burnt ??= p.progress;
  const d = p.progress - from;
  if (d <= 0) return;
  const rate = burnRate();
  if (d * rate > C.fuel + 1e-6) { const dry = from + C.fuel / rate; C.fuel = 0; runDry(dry); return; }
  C.fuel = Math.max(0, C.fuel - d * rate);
  s.burnt = p.progress;
  warnFuel((p.len - p.progress) * rate, (p.len - p.progress) * FUEL_PER_WATCH);
}
const warned = new Set<string>();   // one warning a journey, and another when the autopilot is what does it
function warnFuel(need: number, byHand: number) {
  if (need <= C.fuel + 0.5) return;
  const saves = byHand <= C.fuel;
  const key = `${C.run}:${saves}`;
  if (warned.has(key)) return;
  warned.add(key);
  crewSay(crewActivity().who, saves
    ? 'We will not make port at this burn. Take her off autopilot and we just might.'
    : 'Fuel is short: we will run dry before we make port.', saves ? 'warn' : 'bad');
}

/** The tank is empty, this far along the lane: dead levers, off the route. */
function runDry(at: number) {
  const s = C.ship;
  const len = laneBetween(s.from!, s.to!)!.len;
  s.progress = s.burnt = Math.max(0, Math.min(len, at));
  const spot = s.detour ?? along(laneCurve(s.from!, s.to!), s.progress / len);
  s.detour = undefined;
  callOff();
  abortManeuver();                  // a practice run
  standDownThrottleFaults();
  for (const l of ['MAIN', 'AUX', 'RCS', 'MIX']) controls.get(`lever:${l}`)?.(0);
  s.drift = {
    x: spot.x, y: spot.y, to: driftPort(spot.x, spot.y, s.from!, s.to!), t: 0,
    total: Math.max(DRIFT_MIN_S, ((len - s.progress) * SHIFT_LENGTH_MS / 1000) * DRIFT_SLOWER), seed: 1 + Math.floor(Math.random() * 1e6),
  };
  sfx.warn();
  dispatch(`ATLAS-VII ran out of fuel off ${planet(s.to!).name} and left her lane, adrift.`, 'bad');
  crewSay(crewActivity().who, 'That is it: the tank is dry. No throttle, no trim. We go where she goes.', 'bad');
  changed('adrift');
}
/** The DEV CONTROLS drawer: empty the tank for real. Under way she is adrift at once. */
export function drainFuel() {
  if (C.over) return;
  C.fuel = 0;
  const p = shipPosition();
  if (p.at || C.ship.drift) { sfx.warn(); changed('fuel'); } else runDry(p.progress);
}
/** The DEV CONTROLS drawer: a full tank for nothing. Adrift, she is back on her lane where she left it. */
export function fillFuel() {
  if (C.over) return;
  const s = C.ship;
  C.fuel = 100;
  if (s.drift) {
    s.drift = undefined;
    s.progress -= shiftProgress() ?? 0;   // the running shift's way so far is already in it
  }
  sfx.clunk();
  changed('fuel');
}
/** Adrift: she wanders on, at the crew's pace off shift, until some port's tugs catch her. */
function driftOn(real: number) {
  const s = C.ship, d = s.drift!;
  d.t += real * (isShiftRunning() ? 1 : SHIFT_LENGTH_MS / 1000 / CREW_SAIL_S);
  if (d.t < d.total) return;
  const meant = s.to;
  s.to = d.to; s.drift = undefined;
  dispatch(`Harbour tugs caught the ATLAS-VII drifting and brought her in to ${planet(d.to).name}.`, 'warn', C.planets[d.to].owner);
  crewSay(crewActivity().who, `Tugs have us. That is ${titleName(planet(d.to).name)}${d.to === meant ? ', of all the luck.' : ', and not where we were going.'} Fill her up before we leave.`, 'info', 1500);
  touchDown();
}
/** Where she is adrift, for the charts and screens; null while she has fuel or is in port. `port` shows once she is half way there. */
export function adriftState(): { drift: Adrift; x: number; y: number; ang: number; leftMs: number; port: PlanetId | null; helper: { id: string; name: string; leftMs: number } | null } | null {
  const d = C.ship.drift;
  if (!d) return null;
  const left = (d.total - d.t) * 1000 * (isShiftRunning() ? 1 : CREW_SAIL_S / (SHIFT_LENGTH_MS / 1000));
  const at = driftPoint(d), m = helperShip();
  return {
    drift: d, ...at, leftMs: Math.max(0, left), port: d.t > d.total / 2 ? d.to : null,
    helper: m && { id: m.id, name: fleetName(m.id), leftMs: (Math.hypot(m.aside!.x - at.x, m.aside!.y - at.y) / (HELPER_SPEED * regime(m.regime).speed)) * 1000 },
  };
}

/* ---- colonizing ------------------------------------------------------------------------- */
export type How = 'aid' | 'force';
export interface Terms { cost: number; ok: boolean; needs: { text: string; met: boolean }[] }
export function colonizeTerms(p: PlanetId, how: How): Terms {
  const ps = C.planets[p], P = planet(p);
  const rival = ps.owner && ps.owner !== OURS;
  const base = 220 * P.size * (rival ? 1 + ps.loyalty / 100 : 0.6 + ps.loyalty / 100);
  const cost = Math.round((how === 'force' ? base * 0.6 : base) / 10) * 10;
  const aboard = crew.present();
  const minTrust = how === 'aid' ? 40 : 20;
  const loyalCrew = aboard.filter((c) => crew.state(c.id).trust >= minTrust).length;
  const recent = stats.shifts().slice(0, rival ? 3 : 1);
  const needs = [
    { text: `Supplies: ${formatCredits(cost)}`, met: wallet.get() >= cost },
    { text: `Two officers aboard you can count on (trust ${minTrust}+)`, met: loyalCrew >= 2 },
  ];
  // a good record is what earns a planet's welcome; taking it by force asks only for guns and nerve
  if (how === 'aid') needs.push({ text: rival ? 'A good record: no failed watch in your last 3' : 'A good record: your last watch not failed', met: recent.length > 0 && recent.every((s) => !s.failed) });
  if (how === 'force') needs.push({ text: 'Hull 40 % or better to face their guns', met: hull.get() >= 40 });
  return { cost, ok: dockedAt() === p && ps.owner !== OURS && !C.over && needs.every((n) => n.met), needs };
}

const FORCE_LINES = {
  okafor: ['Now THAT is how you take a planet. Did you see them scatter?', 'Ha! Flag’s up. Who is next?'],
  holt: ['Guns cost plating. I will be patching that for a week.', 'Took a few rounds to the hull for that. Hope it was worth it.'],
  rios: ['They were not soldiers. Some of them were just… farmers.', 'I logged the casualties. Somebody should.'],
};
const AID_LINES = {
  okafor: ['Grain sacks and handshakes. Very heroic.', 'Fine, fine. Hearts and minds.'],
  holt: ['Cheaper to keep a planet that wants you. Good call.', 'No holes in my hull this time. I approve.'],
  rios: ['They cheered when the crates came down. Did you hear them?', 'That was the right way. Thank you.'],
};

export function colonize(p: PlanetId, how: How): boolean {
  const t = colonizeTerms(p, how);
  if (!t.ok || !wallet.spend(t.cost, 'colonize')) return false;
  const ps = C.planets[p];
  const prev = ps.owner;
  if (how === 'force') hull.wear(6, 15, 'colonize');
  ps.owner = OURS;
  ps.loyalty = how === 'aid' ? 72 : 38;
  ps.wonBy = how;
  ps.lastVisit = stats.shiftsWorked();
  if (how === 'aid') C.wonAid++; else C.wonForce++;
  ledger({ kind: 'colonize', planet: p, amount: -t.cost, note: how === 'aid' ? 'won over by aid' : 'taken by force' });
  sfx.promotion();
  const from = prev ? ` from ${regime(prev).name}` : '';
  dispatch(how === 'aid'
    ? `${planet(p).name} joins the Directorate${from}. Aid ships land to cheering crowds.`
    : `${planet(p).name} taken${from}. A Directorate garrison holds the capital.`, 'good', OURS, 'command');
  if (how === 'force') crewOpinion({ okafor: 7, holt: hull.get() < 50 ? -6 : -2, rios: -9 }, { okafor: pick(FORCE_LINES.okafor), holt: pick(FORCE_LINES.holt), rios: pick(FORCE_LINES.rios) });
  else crewOpinion({ okafor: -2, holt: 3, rios: 8 }, { rios: pick(AID_LINES.rios), holt: pick(AID_LINES.holt), okafor: Math.random() < 0.5 ? pick(AID_LINES.okafor) : undefined });
  if (prev && prev !== OURS) checkFallen(prev);
  settleOrder('captured', p);
  noteSeen(p);
  checkEnd();
  changed('colonized');
  return true;
}

/** A planet changes hands (fleet, rebellion, a failed shift). */
function capture(p: PlanetId, to: RegimeId | null, why: 'fleet' | 'rebellion' | 'failed') {
  const ps = C.planets[p];
  const prev = ps.owner;
  if (prev === to) return;
  ps.owner = to;
  ps.loyalty = to ? 35 : 45;
  ps.wonBy = undefined;
  for (const m of C.fleet) if (m.at === p) m.pressing = 0;
  const name = planet(p).name;
  if (prev === OURS) {
    C.lost++;
    const by = to ? regime(to).name : 'its own people';
    dispatch(why === 'rebellion' ? `${name} rises against the Directorate. The garrison has fled.` : `${name} has fallen to ${by}.`, 'bad', to, 'command');
    crewOpinion({ okafor: -2, holt: -1 }, Math.random() < 0.5 ? { okafor: `We lost ${name}? Let me fly us back there and take it again.` } : { holt: `${name} gone. Told you we were stretched thin.` }, 9000);
  } else if (to === OURS) {
    dispatch(`The fleet has taken ${name}${prev ? ` from ${regime(prev).name}` : ''}. Order. Supply. Unity.`, 'good', OURS, 'command');
    settleOrder('captured', p, true);
  } else if (to) {
    dispatch(`${regime(to).name} has taken ${name}${prev ? ` from ${regime(prev).name}` : ''}.`, prev ? 'warn' : 'info', to, Math.random() < 0.4 ? to : false);
  } else {
    dispatch(`${name} has thrown out ${prev ? regime(prev).name : 'its rulers'} and declared itself free.`, 'info', null);
  }
  if (prev && prev !== OURS) checkFallen(prev);
  checkEnd();
}

/** A rival with no planets left is finished: its fleet scatters. */
function checkFallen(r: RegimeId) {
  if (r === OURS || campaign.alive(r)) return;
  for (const m of C.fleet) if (m.regime === r) m.gone = true;
  dispatch(`${regime(r).name} has fallen. ${regime(r).leader} has fled the sector.`, 'good', r, 'command');
  crewOpinion({ okafor: 4 }, { okafor: `${regime(r).short} is finished! I want that on a medal.` }, 6000);
}

function checkEnd() {
  if (C.over) return;
  const ours = campaign.held(OURS);
  const rivalsLeft = RIVALS.filter((r) => campaign.alive(r.id)).length;
  if (!rivalsLeft || ours <= 1) {
    C.over = { won: !rivalsLeft, at: Date.now(), shiftNo: stats.shiftsWorked(), shown: false };
    bus.emit({ type: 'campaign-over', source: 'campaign', value: C.over.won });
  }
}
export function markEndingShown() { if (C.over) { C.over.shown = true; save(); } }

/** Start over: a fresh sector; rank, credits, the hold's upgrades and the crew carry on. */
export function newCampaign() {
  C = fresh(C.no + 1, { slots: C.slots, cold: C.cold });
  C.briefed = true;
  grant();
  dispatch('A new campaign. The sector is redrawn, the rivals have rearmed, and the ATLAS-VII is back at Atlas Yards. Order. Supply. Unity.', 'info', OURS, 'command');
  noteSeen('atlas');
  issueOrder();
  changed('new');
}
function grant() {
  wallet.add(GRANT, 'grant');
  ledger({ kind: 'grant', planet: 'atlas', amount: GRANT, note: 'Command’s allowance to start trading' });
}

/* ---- orders from Command ------------------------------------------------------------------- */
function hopsFrom(start: PlanetId): Map<PlanetId, number> {
  const d = new Map<PlanetId, number>([[start, 0]]);
  const q = [start];
  while (q.length) { const c = q.shift()!; for (const n of neighbours(c)) if (!d.has(n)) { d.set(n, d.get(c)! + 1); q.push(n); } }
  return d;
}
function issueOrder() {
  if (C.order || C.over) return;
  const here = C.ship.at ?? C.ship.to!;
  const hops = hopsFrom(here);
  const now = stats.shiftsWorked();
  const pay = service.payGrade();
  const kinds: { v: () => Order | null; w: number }[] = [
    { w: 3, v: () => {
      // take a planet a rival is heading for, before they do
      const near = PLANETS.filter((p) => C.planets[p.id].owner !== OURS && (hops.get(p.id) ?? 9) <= 3 && p.id !== regime(C.planets[p.id].owner ?? OURS).capital);
      const contested = near.map((p) => ({ p, by: C.fleet.find((m) => !m.gone && !isPatrol(m.id) && m.regime !== OURS && m.regime !== C.planets[p.id].owner && (m.to === p.id || m.at === p.id)) }));
      const pickd = weighted(contested.map((c) => ({ v: c, w: (c.by ? 3 : 1) * (1.6 - C.planets[c.p.id].loyalty / 100) })));
      if (!pickd) return null;
      const rival = pickd.by?.regime ?? C.planets[pickd.p.id].owner ?? undefined;
      const text = pickd.by
        ? `Take ${pickd.p.name} before ${regime(pickd.by.regime).name} does.`
        : C.planets[pickd.p.id].owner ? `Take ${pickd.p.name} from ${regime(C.planets[pickd.p.id].owner!).name}.` : `Bring ${pickd.p.name} under the Directorate’s banner.`;
      return { kind: 'take', planet: pickd.p.id, rival, reward: Math.round(280 * pickd.p.size * pay), issued: now, due: now + 6, text };
    } },
    { w: 2, v: () => {
      // a supply run to one of ours that is short of something
      const ours = PLANETS.filter((p) => C.planets[p.id].owner === OURS && p.id !== here && p.demands.length);
      if (!ours.length) return null;
      const p = pick(ours);
      const g = pick(p.demands);
      const qty = 6;
      return { kind: 'supply', planet: p.id, good: g, qty, reward: Math.round(good(g).base * qty * 1.7 * pay), issued: now, due: now + 6, text: `Supply run: deliver ${qty} ${good(g).name} to ${p.name}.` };
    } },
    { w: 1.5, v: () => {
      // show the flag where loyalty is slipping
      const weak = PLANETS.filter((p) => C.planets[p.id].owner === OURS && p.id !== here && C.planets[p.id].loyalty < 60).sort((a, b) => C.planets[a.id].loyalty - C.planets[b.id].loyalty);
      if (!weak.length) return null;
      return { kind: 'garrison', planet: weak[0].id, reward: Math.round(160 * pay), issued: now, due: now + 5, text: `Garrison drop: dock at ${weak[0].name} and show the flag before it slips away.` };
    } },
  ];
  for (let tries = 0; tries < 4 && !C.order; tries++) C.order = weighted(kinds)?.() ?? null;
  if (C.order) dispatch(`New orders: ${C.order.text} Reward ${formatCredits(C.order.reward)}.`, 'info', OURS, 'command');
}
/** Check the order against something that just happened. */
function settleOrder(what: 'captured' | 'docked', p: PlanetId, byFleet = false) {
  const o = C.order;
  if (!o || o.planet !== p) return;
  if (what === 'captured' && o.kind === 'take') {
    const reward = byFleet ? Math.round(o.reward / 3) : o.reward;
    pay(o, reward, byFleet ? `The fleet took ${planet(p).name} for you. A third of the reward, for being on the way.` : `Well done. ${planet(p).name} is ours. ${formatCredits(reward)} is wired to the ATLAS-VII.`);
  }
  if (what === 'docked' && o.kind === 'garrison') {
    C.planets[p].loyalty = clamp(C.planets[p].loyalty + 15, 0, 100);
    pay(o, o.reward, `The flag is seen at ${planet(p).name}. Loyalty holds. ${formatCredits(o.reward)} for your trouble.`);
  }
}
function pay(o: Order, amount: number, text: string) {
  wallet.add(amount, 'order');
  ledger({ kind: 'order', planet: o.planet, amount, note: o.text });
  C.ordersDone++;
  C.order = null;
  dispatch(text, 'good', OURS, 'command');
}
/** Deliver the supply run's cargo (docked at its planet). */
export function deliverOrder(): boolean {
  const o = C.order;
  const p = dockedAt();
  if (!o || o.kind !== 'supply' || p !== o.planet || !o.good || heldOf(o.good) < (o.qty ?? 0)) return false;
  let left = o.qty!, condSum = 0;
  for (const lot of [...C.hold].filter((l) => l.good === o.good).sort((a, b) => b.cond - a.cond)) {
    const n = Math.min(left, lot.qty);
    condSum += lot.cond * n;
    lot.cost -= (lot.cost / lot.qty) * n;
    lot.qty -= n;
    left -= n;
    if (lot.qty <= 0) C.hold.splice(C.hold.indexOf(lot), 1);
    if (!left) break;
  }
  const cond = condSum / o.qty!;
  const amount = Math.round(o.reward * condFactor(cond));
  C.planets[p].loyalty = clamp(C.planets[p].loyalty + 20, 0, 100);
  sfx.resolved(true);
  pay(o, amount, cond < 90 ? `Supplies received at ${planet(p).name}, ${Math.round(cond)} % sound. ${formatCredits(amount)} paid.` : `Supplies received at ${planet(p).name}. The people thank the Director. ${formatCredits(amount)} paid.`);
  changed('order');
  return true;
}

/* ---- sector time: the fleets ------------------------------------------------------------- */
function depart(m: Mover) {
  const from = m.at!;
  if (isPatrol(m.id)) {
    // up and down the lanes, mostly at home, and rather where the ATLAS-VII is than not
    const s = C.ship;
    const to = weighted(neighbours(from).map((id) => {
      const o = C.planets[id].owner;
      const hers = s.at ? id === s.at : (from === s.from && id === s.to) || (from === s.to && id === s.from);
      return { v: id, w: (o === m.regime ? 1 : o ? 0.5 : 0.8) * (hers ? 3 : 1) };
    }))!;
    m.from = from; m.to = to; m.at = null; m.progress = 0; m.pressing = 0;
    return;
  }
  const taken = new Set(C.fleet.filter((x) => x !== m && !x.gone && !isPatrol(x.id) && x.regime === m.regime).map((x) => x.to ?? x.at));
  const opts = neighbours(from).map((id) => {
    const ps = C.planets[id];
    let w: number;
    if (ps.owner === m.regime) w = ps.loyalty < 45 ? 1.6 : 0.35;     // shore up a wobbling planet of their own
    else {
      w = 1 + (100 - ps.loyalty) / 45;
      if (!ps.owner) w += 0.4;
      if (m.regime !== OURS && ps.owner === OURS) w += 0.7;           // the rivals all have it in for the Directorate
      if (ps.owner && id === regime(ps.owner).capital) w *= 0.4;
    }
    if (taken.has(id)) w *= 0.3;
    return { v: id, w };
  });
  const to = weighted(opts);
  if (!to) { m.dwell = 60; return; }
  m.from = from; m.to = to; m.at = null; m.progress = 0; m.pressing = 0;
}

function step(dt: number) {
  C.time += dt;
  for (const p of PLANETS) {
    const pr = C.markets[p.id].pressure;
    for (const g of GOODS) pr[g.id] *= Math.pow(0.5, dt / 900);
  }
  for (const m of C.fleet) {
    if (m.gone || m.aside || m.drift) continue;   // off on a rescue, or in need of one
    const r = regime(m.regime);
    if (!m.at) {
      const lane = laneBetween(m.from!, m.to!);
      m.progress += (dt * r.speed) / AI_WATCH_S;
      if (!lane || m.progress >= lane.len) { m.at = m.to; m.from = m.to = null; m.progress = 0; m.dwell = 40; m.pressing = 0; }
      continue;
    }
    if (isPatrol(m.id)) { if ((m.dwell -= dt) <= 0) depart(m); continue; }   // a short call, whoever holds the port
    const ps = C.planets[m.at];
    if (ps.owner === m.regime) {
      ps.loyalty = Math.min(100, ps.loyalty + 0.05 * dt);
      m.dwell -= dt;
      if (m.dwell <= 0) depart(m);
      continue;
    }
    // pressing on a planet not theirs
    let rate = r.press * (m.regime === 'cartel' && planet(m.at).size === 3 ? 1.5 : 1);
    const defended = C.fleet.some((x) => !x.gone && !x.aside && !isPatrol(x.id) && x.at === m.at && x.regime === ps.owner) || (ps.owner === OURS && dockedAt() === m.at);
    if (defended) rate *= 0.4;
    ps.loyalty -= rate * dt;
    m.pressing += dt;
    if (ps.loyalty <= 0) { capture(m.at, m.regime, 'fleet'); m.dwell = 60; changed('captured'); }
    else if (m.pressing > 1500) depart(m);   // a siege going nowhere: move on
  }
}

let lastReal = performance.now();
let lastInput = performance.now();
for (const ev of ['pointerdown', 'keydown', 'wheel']) window.addEventListener(ev, () => { lastInput = performance.now(); }, { passive: true });
let sinceSave = 0;
window.setInterval(() => {
  const now = performance.now();
  const real = Math.min(2, (now - lastReal) / 1000);
  lastReal = now;
  if (C.over) return;
  burn();
  checkHelm();
  const rate = isShiftRunning() ? 1 : document.hidden || now - lastInput > IDLE_MS ? 0 : OFF_SHIFT_RATE;
  if (!rate) return;
  step(real * rate);
  if (C.ship.drift) driftOn(real);
  else if (C.ship.detour) detourOn(real);
  else if (!isShiftRunning()) crewSail(real);
  rescues(real);
  updateContact();
  if ((sinceSave += real) > 10) { sinceSave = 0; save(); }
  bus.emit({ type: 'campaign-tick', source: 'campaign' });
}, 1000);

/** Off shift, whoever has the watch keeps the ship on her lane: a third of your pace. */
function crewSail(real: number) {
  const sh = C.ship;
  if (sh.at || !sh.from || !sh.to || !crew.awake().length) return;
  if (sh.downUntil && Date.now() < sh.downUntil) return;   // shut down after a lost fight: adrift
  const len = laneBetween(sh.from, sh.to)!.len;
  sh.progress = Math.min(len, sh.progress + real / CREW_SAIL_S);   // at the end she holds off the planet until she is landed
}

/* ---- the helm: takeoffs and landings (maneuver.ts flies them, helm.ts is their tab) ------------- */
/** Is the operator cleared to fly them? Below the rank for it the crew does it, in a few seconds. */
export const canFly = () => service.filedRank() >= MANEUVER_RANK;
const CREW_FLIES_MS = [3500, 5000];
interface CrewJob { kind: Maneuver; name: string; start: number; until: number }
let crewJob: CrewJob | null = null;
let landedOnShift: { at: PlanetId; events: string[] } | null = null;
const adrift = () => Boolean(C.ship.downUntil && Date.now() < C.ship.downUntil);

/** The takeoff or landing the voyage is waiting for, and who is to fly it; null if neither is due. */
export function helmState(): { kind: Maneuver; from: PlanetId; to: PlanetId; crew: { name: string; left: number; total: number } | null; adrift: boolean } | null {
  const s = C.ship;
  if (!s.pending) return null;
  const now = performance.now();
  return {
    kind: s.pending, from: (s.at ?? s.from)!, to: (s.at ? s.course : s.to)!, adrift: adrift(),
    crew: crewJob && { name: crewJob.name, left: Math.max(0, crewJob.until - now), total: crewJob.until - crewJob.start },
  };
}
const helmChanged = (what: string) => { changed('helm'); bus.emit({ type: 'helm', source: 'campaign', value: what }); };

/** One is due: yours to fly from Chief up, otherwise the crew gets on with it. */
function order(kind: Maneuver) {
  C.ship.pending = kind;
  if (kind === 'landing') {
    const to = planet(C.ship.to!);
    sfx.beep();
    dispatch(`ATLAS-VII reached ${to.name}. Holding off the port until she is landed.`, 'good', C.planets[to.id].owner);
    if (canFly()) {
      const line = `We have arrived: ${titleName(to.name)} off the bow. She is yours to land.`;
      const helm = crew.awake()[0];
      if (helm) crewSay(helm.id, line, 'good');
      else crewRadio('DIRECTORATE COMMAND', regime(OURS).voice, line, 'good', { portrait: leaderSvg(OURS, 'cr-portrait', true), color: regime(OURS).color, role: 'Arrival', to: 'ATLAS-VII', channel: 'command' });
    }
  }
  if (!canFly()) crewFlies(kind);
  helmChanged('due');
}
/** The crew are held to the same rule as you: Chief or above. That leaves out Operator Okafor, pilot or not. */
const crewRank = (id: CrewId) => RANKS.findIndex((r) => r.title === crewInfo(id).name.split(' ')[0].toUpperCase());
/** Who of the crew flies her: the most senior one awake with the rank for it. */
function helmsmanId(): CrewId | null {
  const fit = crew.awake().filter((c) => crewRank(c.id) >= MANEUVER_RANK).sort((a, b) => crewRank(b.id) - crewRank(a.id));
  return fit[0]?.id ?? null;
}
function crewFlies(kind: Maneuver) {
  if (crewJob || adrift() || isFaultActive()) return;   // not in the middle of a fault: tried again every second
  const id = helmsmanId();
  const ms = CREW_FLIES_MS[0] + Math.random() * (CREW_FLIES_MS[1] - CREW_FLIES_MS[0]);
  const start = performance.now();
  const job: CrewJob = { kind, name: id ? crewInfo(id).call : 'HARBOUR PILOT', start, until: start + ms };
  crewJob = job;
  setCrewFlying(true);
  const secs = Math.ceil(ms / 1000);
  if (id) {
    const where = titleName(planet(kind === 'takeoff' ? C.ship.at! : C.ship.to!).name);
    crewSay(id, kind === 'takeoff' ? `I have the takeoff. Clear of ${where} in ${secs} seconds.` : `I have the landing. Down at ${where} in ${secs} seconds.`, 'info');
  }
  window.setTimeout(() => {
    if (crewJob !== job) return;
    crewJob = null;
    setCrewFlying(false);
    if (C.ship.pending !== kind) return;
    completeManeuver(kind);
  }, ms);
}
/** It has been flown (by you or by the crew): the journey begins, or ends. */
export function completeManeuver(kind: Maneuver) {
  const s = C.ship;
  if (s.pending !== kind || C.over) return;
  if (kind === 'takeoff') castOff(); else touchDown();
  save();
  helmChanged('flown');
}
function touchDown() {
  const sh = C.ship;
  if (sh.at || !sh.to) return;
  const p = sh.to;
  sh.at = p; sh.from = sh.to = null; sh.progress = 0; sh.course = null; sh.pending = undefined; sh.burnt = undefined;
  const events: string[] = [];
  dock(p, events);
  if (isShiftRunning()) landedOnShift = { at: p, events };   // told in the shift's report
  else for (const e of events) dispatch(e, 'warn', C.planets[p].owner);
  changed('docked');
}
/** Where the DEV CONTROLS drawer's teleport would put her: the end of her lane, or of the plotted one; null with nowhere to go. */
export const teleportTo = (): PlanetId | null => (C.over || isFaultActive() || C.ship.detour?.leg === 'hold' ? null : C.ship.at ? C.ship.course : C.ship.to);
/** On the way to a drifting ship, or taking off to go to one: her name. The teleport goes there first. */
export const teleportShip = (): string | null => {
  const m = wreck(C.ship.detour?.id ?? C.ship.answering);
  return m && fleetName(m.id);
};
/**
 * The DEV CONTROLS drawer: straight into port at the destination, or alongside the ship she is on her way
 * to help. No takeoff, no landing, no fuel burnt.
 */
export function teleport() {
  if (!teleportTo()) return;
  abortManeuver();
  if (crewJob) { crewJob = null; setCrewFlying(false); }
  if (teleportShip()) {
    if (C.ship.at) castOff();   // this begins the detour
    const d = C.ship.detour!, at = moverSpot(wreck(d.id)!);
    d.x = at.x - MEET; d.y = at.y;
    detourOn(0);                // alongside: the fuel goes over now
    helmChanged('flown');
    return;
  }
  C.ship.drift = C.ship.detour = C.ship.answering = undefined;   // off her lane, she still gets to where she was going
  if (C.ship.at) castOff();
  touchDown();
  helmChanged('flown');
}
/** The course changed: whatever was due no longer is. */
function callOff() {
  if (!C.ship.pending) return;
  C.ship.pending = C.ship.answering = undefined;
  helmChanged('off');
}
/** The crew member who would fly her now, or null with nobody of the rank awake. */
export function helmsman(): string | null {
  const id = helmsmanId();
  return id && crewInfo(id).call;
}
/** May the operator hand a takeoff or landing to the crew? */
export const canDelegate = () => service.filedRank() >= DELEGATE_RANK;
/** Hand the one that is due to the crew. */
export function delegateManeuver() {
  if (!C.ship.pending || !canDelegate() || !helmsman()) return;
  crewFlies(C.ship.pending);
  helmChanged('due');
}
/** Every second: has she reached the end of her lane, and is the crew on what is theirs to fly? */
function checkHelm() {
  const p = shipPosition();
  if (C.ship.drift || C.ship.detour) return;
  if (!p.at && p.to && !C.ship.pending && p.progress >= p.len - 1e-6) order('landing');
  else if (C.ship.pending && !crewJob && !canFly()) { crewFlies(C.ship.pending); if (crewJob) helmChanged('due'); }
}

/* ---- rescues: help for you, and help from you ------------------------------------------------ */
/*
 * Adrift, the ATLAS-VII calls for help. The nearest Directorate ship within HELP_RANGE answers, or one
 * of a government at ALLY_REL or better: it leaves its lane, comes alongside, fills the tank enough to
 * make port, and goes back. With nobody near she waits for the tugs, though someone may yet sail by.
 *
 * Now and then a ship near you runs dry instead. She drifts on the chart, calling, until you go over
 * (from her card on the chart) and give her RESCUE_SHARE % of your tank, or until tugs reach her.
 * That flight leaves the lane, straight out. Once she is helped the ATLAS-VII holds there until you choose
 * a new route (routeOptions), then flies to the nearest point of its lane. Called off, she just goes back.
 */
const fleetName = (id: string) => FLEET.find((f) => f.id === id)?.name ?? id.toUpperCase();
const helperShip = () => (C.ship.drift ? C.fleet.find((m) => !m.gone && m.aside?.to === 'help') ?? null : null);
const wreck = (id?: string) => C.fleet.find((m) => m.id === id && !m.gone && m.drift) ?? null;
const friendly = (r: RegimeId) => r === OURS || (C.relations[r] ?? 0) >= ALLY_REL;
const apart = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

/** Where a fleet ship belongs: her place on her lane, or her port. */
function station(m: Mover): { x: number; y: number; ang: number } {
  if (m.at) return { x: planet(m.at).x, y: planet(m.at).y - 30, ang: 0 };
  return along(laneCurve(m.from!, m.to!), Math.min(1, m.progress / laneBetween(m.from!, m.to!)!.len));
}
/** Where a fleet ship is right now. */
export const moverSpot = (m: Mover): { x: number; y: number; ang: number } => (m.drift ? driftPoint(m.drift) : m.aside ?? station(m));

/** Move something towards a point by up to `by` units, nose first; true once it is there. */
function flyTo(o: { x: number; y: number; ang: number }, to: { x: number; y: number }, by: number, near = 0): boolean {
  const dx = to.x - o.x, dy = to.y - o.y, dist = Math.hypot(dx, dy);
  if (dist <= near + 0.01) return true;
  const go = Math.min(by, dist - near);
  o.x += (dx / dist) * go; o.y += (dy / dist) * go;
  o.ang = (Math.atan2(dy, dx) * 180) / Math.PI;
  return dist - go <= near + 0.01;
}
function hail(m: Mover, text: string, tone: Tone) {
  const rg = regime(m.regime);
  crewRadio(fleetName(m.id), rg.voice, text, tone, { portrait: leaderSvg(m.regime, 'cr-portrait', true), color: rg.color, role: `${rg.short} vessel`, to: 'ATLAS-VII', channel: m.regime === OURS ? 'command' : 'outside' });
}

/** Every second: whoever is off on a rescue flies on, and calls go out. */
function rescues(real: number) {
  const s = C.ship;
  for (const m of C.fleet) {
    if (m.gone) continue;
    if (m.aside) {
      if (!s.drift) m.aside.to = 'home';
      const helping = m.aside.to === 'help';
      if (!flyTo(m.aside, helping ? shipSpot() : station(m), HELPER_SPEED * regime(m.regime).speed * real, helping ? MEET : 0)) continue;
      if (helping) { m.aside.to = 'home'; helped(m); } else m.aside = undefined;
    } else if (m.drift && (m.drift.t += real) >= m.drift.total) {
      m.at = m.drift.to; m.from = m.to = null; m.progress = 0; m.dwell = 60; m.pressing = 0; m.drift = undefined;
      dispatch(`Harbour tugs brought ${fleetName(m.id)} in to ${planet(m.at).name}, out of fuel.`, 'info', m.regime);
      changed('rescue');
    }
  }
  if (s.drift) { callForHelp(real); return; }
  if (s.detour || C.fleet.some((m) => m.drift && !m.gone)) return;
  C.sosIn -= real;
  if (C.sosIn <= 0) strandSomeone(SOS_RANGE);
}

function callForHelp(real: number) {
  const d = C.ship.drift!;
  d.asked = (d.asked ?? 0) + real;
  if (d.asked < HELP_AFTER_S || helperShip()) return;
  const me = shipSpot();
  const left = (d.total - d.t) * (isShiftRunning() ? 1 : CREW_SAIL_S / (SHIFT_LENGTH_MS / 1000));
  const near = C.fleet.filter((m) => !m.gone && !m.aside && !m.drift && friendly(m.regime))
    .map((m) => ({ m, dist: apart(moverSpot(m), me) }))
    // near enough, and here before the tugs
    .filter(({ m, dist }) => dist <= HELP_RANGE && dist / (HELPER_SPEED * regime(m.regime).speed) < left - 5)
    .sort((a, b) => a.dist - b.dist)[0];
  if (!near) {
    if (!d.alone) { d.alone = true; crewSay(crewActivity().who, 'Our distress call is out. Nobody friendly is near enough to answer.', 'warn'); changed('rescue'); }
    return;
  }
  const { m } = near;
  m.aside = { ...station(m), to: 'help' };
  sfx.radio();
  hail(m, m.regime === OURS
    ? pick(['ATLAS-VII, we hear you. Leaving our lane now. Sit tight, fuel is on the way.', 'We have your distress call, ATLAS-VII. The Directorate looks after its own. Coming to you.'])
    : pick(['ATLAS-VII, we remember who our friends are. Coming to you with fuel.', 'We hear your call, ATLAS-VII. Hold on, we are changing course.']), 'good');
  dispatch(`${fleetName(m.id)} (${regime(m.regime).short}) answered our distress call and is coming with fuel.`, 'good', m.regime);
  changed('rescue');
}

/** Alongside: enough fuel to get back to the lane and on to port, and the levers live again. */
function helped(m: Mover) {
  const s = C.ship, at = shipSpot();
  s.drift = undefined;
  s.detour = { x: at.x, y: at.y, ang: at.ang, leg: 'back' };
  C.fuel = clamp(detourFuel(s.detour, FUEL_PER_WATCH) + 5, RESCUE_SHARE, 100);
  sfx.resolved(true);
  hail(m, pick(['Hoses off. That will get you to port, ATLAS-VII. Mind your gauge next time.', 'You have enough to make port. Safe travels, ATLAS-VII.']), 'good');
  dispatch(`${fleetName(m.id)} gave the ATLAS-VII fuel: ${Math.round(C.fuel)} % in the tank. She is heading back to her lane.`, 'good', m.regime);
  changed('rescue');
}

/** A ship under way within `range` runs out of fuel. False with none to choose from. */
function strandSomeone(range: number): boolean {
  const me = shipSpot();
  const list = C.fleet.filter((m) => {
    if (m.gone || m.at || m.aside || m.drift || m.id === contact?.id || apart(moverSpot(m), me) > range) return false;
    const f = m.progress / laneBetween(m.from!, m.to!)!.len;
    return f > 0.1 && f < 0.9;   // well clear of either port
  });
  if (!list.length) return false;
  const m = pick(list), at = moverSpot(m);
  C.sosIn = sosGap();
  m.drift = { x: at.x, y: at.y, to: driftPort(at.x, at.y, m.from!, m.to!), t: 0, total: SOS_LASTS_S, seed: 1 + Math.floor(Math.random() * 1e6) };
  sfx.radio();
  hail(m, m.regime === OURS
    ? 'Mayday, mayday. Our tank is dry and we are off our lane. ATLAS-VII, can you spare some fuel?'
    : friendly(m.regime) ? 'Mayday. ATLAS-VII, friend, we are out of fuel and drifting. Can you help?'
    : 'Mayday to any ship. We are out of fuel and drifting. Even you, Directorate. Please.', 'warn');
  dispatch(`${fleetName(m.id)} (${regime(m.regime).short}) is out of fuel and adrift. Click her on the chart to go and help.`, 'warn', m.regime);
  changed('rescue');
  return true;
}
/** The DEV CONTROLS drawer: a distress call now, from any ship near or far (one in port puts out first). */
export function testDistress() {
  if (C.over || distressCall()) return;
  if (strandSomeone(SOS_RANGE) || strandSomeone(Infinity)) return;
  const m = C.fleet.find((x) => !x.gone && x.at && !x.aside);
  if (!m) return;
  depart(m);
  if (m.at) return;
  m.progress = laneBetween(m.from!, m.to!)!.len / 2;
  strandSomeone(Infinity);
}
/** The ship calling for help, or null. */
export function distressCall(): { id: string; name: string; regime: RegimeId; x: number; y: number; leftMs: number } | null {
  const m = C.fleet.find((x) => !x.gone && x.drift);
  if (!m) return null;
  const at = moverSpot(m);
  return { id: m.id, name: fleetName(m.id), regime: m.regime, x: at.x, y: at.y, leftMs: (m.drift!.total - m.drift!.t) * 1000 };
}

/** Out of port to help: along the plotted lane, or else the one that passes nearest to her. */
function laneToward(p: PlanetId, at: { x: number; y: number }): PlanetId {
  return C.ship.course ?? neighbours(p).map((n) => ({ n, d: nearestOnLane(p, n, at.x, at.y).dist })).sort((a, b) => a.d - b.d)[0].n;
}
/** What going to a drifting ship takes. `why` says what stops you; `short` that you would not make port afterwards. */
export function rescueTerms(id: string): { fly: number; share: number; ms: number; why: string | null; short: boolean; lane: PlanetId | null } | null {
  const m = wreck(id);
  if (!m) return null;
  const s = C.ship, port = dockedAt(), at = moverSpot(m), me = shipSpot();
  const from = s.at ?? s.from!, to = s.at ? laneToward(s.at, at) : s.to!;
  const join = nearestOnLane(from, to, at.x, at.y), out = apart(me, at), per = burnRate() / DETOUR_WATCH;
  const fly = (out + join.dist) * per;
  const rest = laneBetween(from, to)!.len * (1 - join.t) * burnRate();
  const why = C.over ? 'The campaign is over'
    : s.drift ? 'You are adrift yourself'
    : s.detour && s.detour.leg !== 'hold' ? (s.detour.leg === 'out' ? 'On the way' : 'Get back to your lane first')
    : s.at && !port ? 'Finish your shift first'
    : adrift() ? 'Your engines are down'
    : s.pending || crewJob ? `Wait for the ${s.pending ?? 'crew'} first`
    : C.fuel < fly + RESCUE_SHARE + 1 ? 'Not enough fuel' : null;
  return { fly, share: RESCUE_SHARE, ms: (out / DETOUR_SPEED) * 1000, why, short: C.fuel < fly + RESCUE_SHARE + rest, lane: s.at ? to : null };
}
/** Go and help her: at once under way, after the takeoff from port. */
export function answerDistress(id: string): boolean {
  const t = rescueTerms(id);
  if (!t || t.why) return false;
  const s = C.ship;
  if (s.at) {
    s.course = t.lane;
    s.answering = id;
    order('takeoff');
  } else beginDetour(id);
  hail(wreck(id)!, pick(['Thank you, ATLAS-VII. We will keep the lights on for you.', 'You are coming? Bless you. We are holding on.']), 'good');
  changed('rescue');
  return true;
}
function beginDetour(id: string) {
  const s = C.ship, p = shipPosition(), at = shipSpot();
  s.progress = s.burnt = p.progress;   // the running shift's way so far is in it from here on
  s.detour = { x: at.x, y: at.y, ang: at.ang, leg: 'out', id };
  sfx.clunk();
  dispatch(`ATLAS-VII left her lane to help ${fleetName(id)}.`, 'info', C.fleet.find((m) => m.id === id)!.regime);
}
/** Think better of it: back to the lane. */
export function abandonRescue() {
  const d = C.ship.detour;
  if (!d || d.leg !== 'out') return;
  d.leg = 'back'; d.id = undefined;
  sfx.clunk();
  changed('rescue');
}
/** % of the tank the rest of a detour takes, with the fuel to give away and what is left of the lane. */
function detourFuel(d: Detour, rate = burnRate()): number {
  const s = C.ship, m = d.leg === 'out' ? wreck(d.id) : null;
  const goal = m ? moverSpot(m) : d;
  const join = nearestOnLane(s.from!, s.to!, goal.x, goal.y);
  return ((apart(d, goal) + join.dist) / DETOUR_WATCH + laneBetween(s.from!, s.to!)!.len * (1 - join.t)) * rate + (m ? RESCUE_SHARE : 0);
}
/** Every second off her lane under power. */
function detourOn(real: number) {
  const s = C.ship, d = s.detour!;
  if (d.leg === 'hold') return;
  const m = d.leg === 'out' ? wreck(d.id) : null;
  if (d.leg === 'out' && !m) {
    d.leg = 'back'; d.id = undefined;
    crewSay(crewActivity().who, 'The tugs got to them first. Back to our lane.', 'info');
    changed('rescue');
  }
  const goal = m ? moverSpot(m) : nearestOnLane(s.from!, s.to!, d.x, d.y);
  const was = { x: d.x, y: d.y };
  const there = flyTo(d, goal, DETOUR_SPEED * real, m ? MEET : 0);
  C.fuel = Math.max(0, C.fuel - (apart(was, d) * burnRate()) / DETOUR_WATCH);
  if (C.fuel <= 0) { runDry(s.progress); return; }
  if (!there) return;
  if (m) { rescued(m); return; }
  // on the lane again, at the point she met it
  const len = laneBetween(s.from!, s.to!)!.len;
  s.burnt = nearestOnLane(s.from!, s.to!, d.x, d.y).t * len;
  s.progress = s.burnt - (shiftProgress() ?? 0);
  s.detour = undefined;
  dispatch(`ATLAS-VII is back on her lane, bound for ${planet(s.to!).name}.`, 'info');
  changed('rescue');
}
/** Alongside a drifting ship: some of our fuel for her, and her government's thanks. */
function rescued(m: Mover) {
  const d = C.ship.detour!, rg = regime(m.regime), name = fleetName(m.id);
  const give = Math.min(RESCUE_SHARE, Math.max(0, C.fuel - 1));   // never the last drop
  C.fuel -= give;
  m.aside = { ...moverSpot(m), to: 'home' };
  m.drift = undefined;
  d.leg = 'hold'; d.id = undefined;
  sfx.resolved(true);
  const before = C.relations[m.regime] ?? 0;
  relate(m.regime, RESCUE_REL);
  const now = C.relations[m.regime] ?? 0;
  if (m.regime === OURS) hail(m, 'Engines are lit. We owe you one, ATLAS-VII. Order. Supply. Unity.', 'good');
  else hail(m, before < -30 ? 'You came. After everything, you came. We will tell them at home.' : 'Engines are lit. We will not forget this, ATLAS-VII.', 'good');
  crewOpinion({ rios: 3, holt: 1 }, { rios: 'We did a good thing today. So, where to now? Pick us a route on the NAV chart.' }, 5000);
  dispatch(`The ATLAS-VII gave ${name} (${rg.short}) ${Math.round(give)} % of her fuel.${m.regime === OURS ? '' : ` Relations ${before} → ${now}.${before < ALLY_REL && now >= ALLY_REL ? ' Their ships will come if we run dry.' : ''}`}`, 'good', m.regime);
  changed('rescue');
}
export interface RouteOption { to: PlanetId; from: PlanetId; fuel: number; short: boolean; rival: RegimeId | null }
/** Holding after a rescue: the five nearest planets and the one she was bound for, each by its best lane in. */
export function routeOptions(): RouteOption[] {
  const s = C.ship, d = s.detour;
  if (d?.leg !== 'hold') return [];
  const near = [...PLANETS].sort((a, b) => apart(a, d) - apart(b, d)).slice(0, 5).map((p) => p.id);
  if (!near.includes(s.to!)) near.push(s.to!);
  return near.map((to) => {
    const best = neighbours(to).map((from) => {
      const join = nearestOnLane(from, to, d.x, d.y);
      return { from, fuel: (join.dist / DETOUR_WATCH + laneBetween(from, to)!.len * (1 - join.t)) * burnRate() };
    }).sort((a, b) => a.fuel - b.fuel)[0];
    return { to, ...best, short: best.fuel > C.fuel, rival: laneRival(best.from, to) };
  });
}
/** Off again, for one of those. */
export function chooseRoute(to: PlanetId) {
  const o = routeOptions().find((r) => r.to === to);
  if (!o) return;
  const s = C.ship, d = s.detour!;
  s.from = o.from; s.to = o.to;
  s.progress = s.burnt = nearestOnLane(o.from, o.to, d.x, d.y).t * laneBetween(o.from, o.to)!.len;   // where she will join it
  d.leg = 'back';
  sfx.clunk();
  dispatch(`ATLAS-VII set a new course for ${planet(to).name}.`, 'info');
  changed('course');
}
/** The ATLAS-VII's own detour, for the charts and screens; null on her lane. */
export function detourState(): { leg: Detour['leg']; name: string | null; id: string | null; x: number; y: number; ang: number; goal: { x: number; y: number }; leftMs: number } | null {
  const s = C.ship, d = s.detour;
  if (!d) return null;
  const m = d.leg === 'out' ? wreck(d.id) : null;
  const goal = m ? moverSpot(m) : d.leg === 'hold' ? d : nearestOnLane(s.from!, s.to!, d.x, d.y);
  return { leg: m ? 'out' : d.leg === 'hold' ? 'hold' : 'back', name: m && fleetName(m.id), id: m?.id ?? null, x: d.x, y: d.y, ang: d.ang, goal: { x: goal.x, y: goal.y }, leftMs: (Math.max(0, apart(d, goal) - (m ? MEET : 0)) / DETOUR_SPEED) * 1000 };
}

/* ---- contacts: passing another ship on the lane ------------------------------------------------ */
/*
 * Sailing a lane, the ATLAS-VII comes within hailing range of any fleet ship flying the same lane
 * (either way). A CONTACT tab appears (contact.ts) with two orders: ATTACK or WAVE.
 *   ATTACK, with the hull at ATTACK_HULL % or more: the other ship is destroyed, for a few points of
 *          hull. Below that she outguns you: every system trips (on shift the watch fails, off shift
 *          the engines stay dead for a few minutes). Either way that government hates you for it.
 *   WAVE:  friendly colours; relations with that government improve.
 * Relations (−100 … 100) shave or raise tariffs, make patrols search less or more, and a refusing
 * regime trades at FRIENDS_TRADE or better.
 */
export const ATTACK_HULL = 70;
const FRIENDS_TRADE = 50;
const WAVE_REL = 8;
const CONTACT_RANGE = 0.2;      // watches of lane: hailing range
const PASSED_RANGE = 0.35;      // and out of it again
const ADRIFT_MS = 4 * 60 * 1000;
export interface Contact { id: string; name: string; regime: RegimeId; result: string | null; tone: Tone }
let contact: Contact | null = null;
const met = new Set<string>();  // one contact per ship per departure

/** How far apart (in watches of lane) the ATLAS-VII and a fleet ship are, or null if not on her lane. */
function laneGap(m: Mover): number | null {
  const p = shipPosition();
  if (p.at || C.ship.drift || C.ship.detour || m.at || m.gone || m.drift || m.aside || !p.from || !p.to || !m.from || !m.to) return null;
  const same = m.from === p.from && m.to === p.to, back = m.from === p.to && m.to === p.from;
  if (!same && !back) return null;
  const along = same ? m.progress : p.len - m.progress;
  return Math.abs(along - p.progress);
}
function updateContact() {
  if (contact) {
    if (contact.result) return;   // showing how it went; cleared by the timer
    const m = C.fleet.find((f) => f.id === contact!.id);
    const gap = m ? laneGap(m) : null;
    if (gap == null || gap > PASSED_RANGE) {
      dispatch(`${contact.name} passed the ATLAS-VII without a word.`, 'info', contact.regime);
      contact = null;
      bus.emit({ type: 'contact', source: 'passed' });
    }
    return;
  }
  for (const m of C.fleet) {
    const key = `${C.run}:${m.id}`;
    if (met.has(key)) continue;
    const gap = laneGap(m);
    if (gap == null || gap > CONTACT_RANGE) continue;
    met.add(key);
    const f = FLEET.find((x) => x.id === m.id)!;
    contact = { id: m.id, name: f.name, regime: m.regime, result: null, tone: 'info' };
    sfx.radio();
    const rg = regime(m.regime);
    const who = crew.awake().some((c) => c.id === 'okafor') ? 'okafor' : crewActivity().who;
    crewSay(who, m.regime === OURS
      ? `Contact: ${f.name}, one of ours, passing close on our lane. Give them a wave?`
      : `Contact! ${f.name}, ${rg.adj} colours, closing on our lane. Your call: guns or a wave.`, m.regime === OURS ? 'info' : 'warn');
    bus.emit({ type: 'contact', source: 'new' });
    return;
  }
}
export const currentContact = (): Readonly<Contact> | null => contact;
/** Can the ATLAS-VII take this one on? */
export const canWinFight = () => hull.get() >= ATTACK_HULL;

function settle(result: string, tone: Tone) {
  if (!contact) return;
  contact.result = result; contact.tone = tone;
  changed('contact');
  bus.emit({ type: 'contact', source: 'result' });
  const done = contact;
  window.setTimeout(() => { if (contact === done) { contact = null; bus.emit({ type: 'contact', source: 'closed' }); } }, 9000);
}
const relate = (r: RegimeId, d: number) => { if (r !== OURS) C.relations[r] = clamp((C.relations[r] ?? 0) + d, -100, 100); };

/** Friendly colours: relations with that government improve. */
export function waveContact() {
  if (!contact || contact.result) return;
  const c = contact, rg = regime(c.regime);
  const voice = (text: string) => crewRadio(c.name, rg.voice, text, 'good', { portrait: leaderSvg(c.regime, 'cr-portrait', true), color: rg.color, role: `${rg.short} vessel`, to: 'ATLAS-VII', channel: c.regime === OURS ? 'command' : 'outside' });
  if (c.regime === OURS) {
    voice(pick(['Fair winds, ATLAS-VII. Order. Supply. Unity.', 'Good to see the flag out here. Safe passage.']));
    crewOpinion({ okafor: 1 }, {}, 0);
    settle(`You saluted ${c.name}. A brother ship salutes back.`, 'good');
    return;
  }
  const before = C.relations[c.regime] ?? 0;
  relate(c.regime, WAVE_REL);
  const now = C.relations[c.regime] ?? 0;
  voice(before < -30
    ? pick(['…We see you, Directorate. Keep your distance.', 'Noted. Do not mistake this for friendship.'])
    : pick([`${rg.motto} Safe travels, ATLAS-VII.`, 'Colours seen and returned. Fair space to you.', 'A wave from a Directorate ship. Now we have seen everything.']));
  crewOpinion({ rios: 2 }, Math.random() < 0.5 ? { rios: 'That was kind. They will remember it.' } : {}, 2500);
  dispatch(`The ATLAS-VII exchanged friendly signals with ${c.name} (${rg.short}).`, 'good', c.regime);
  settle(`Friendly signals exchanged with ${c.name}. ${rg.name} relations ${before} → ${now}.${c.regime === 'synod' && now >= FRIENDS_TRADE && before < FRIENDS_TRADE ? ' The Synod will trade with you now.' : ''}`, 'good');
}

/** Guns: with a strong hull the other ship goes down; a weak one gets the ATLAS-VII shut down. */
export function attackContact() {
  if (!contact || contact.result || contact.regime === OURS) return;
  const c = contact, rg = regime(c.regime);
  const m = C.fleet.find((f) => f.id === c.id);
  if (!m) return;
  if (canWinFight()) {
    m.gone = true;
    const cost = 8 + Math.round(Math.random() * 6);
    hull.hit(cost, 'combat');
    relate(c.regime, -30);
    bus.emit({ type: 'impact', source: 'combat', value: 0.6 });
    sfx.clunk();
    crewOpinion({ okafor: 3, holt: -1, rios: -3 }, pick([
      { okafor: 'Splash one! Did you see that?' },
      { rios: 'There were people on that ship…' },
      { holt: 'That is a few more holes in my hull. Hope it was worth it.' },
    ]), 1500);
    dispatch(`The ATLAS-VII destroyed ${c.name} on the lane. ${rg.name} swears revenge.`, 'bad', c.regime);
    crewRadio(`${rg.short} RADIO`, rg.voice, pick(['A ship of ours, murdered on an open lane. This will be answered.', 'The Directorate fires on us without warning. Remember this.']), 'bad', { portrait: leaderSvg(c.regime, 'cr-portrait', true), color: rg.color, role: `${rg.leader} · ${rg.style}`, to: 'ATLAS-VII', channel: 'outside' });
    settle(`${c.name} destroyed. Hull −${cost}%. ${rg.name} relations ${C.relations[c.regime]}.`, 'warn');
    return;
  }
  // outgunned: every system trips
  hull.hit(20, 'combat');
  relate(c.regime, -15);
  bus.emit({ type: 'impact', source: 'combat', value: 1 });
  if (!isShiftRunning()) C.ship.downUntil = Date.now() + ADRIFT_MS;
  shutdown('SYSTEMS SHUTDOWN', `OUTGUNNED BY ${c.name}`);
  crewOpinion({ holt: -3, okafor: -1 }, { holt: `We picked a fight at ${Math.round(hull.get() + 20)}% hull. Never again.` }, 4500);
  dispatch(`${c.name} (${rg.short}) outgunned the ATLAS-VII and left her adrift.`, 'bad', c.regime);
  settle(`Outgunned: your hull was under ${ATTACK_HULL}%. Systems shut down${isShiftRunning() ? '' : `, engines dead for ${ADRIFT_MS / 60000} minutes`}.`, 'bad');
}

/* ---- your shifts ----------------------------------------------------------------------------- */
/** How far one shift moves the ship (watches). */
function advanceOf(s: ShiftLog): number {
  if (s.failed) return 0;
  if (s.early) return Math.max(0, Math.min(1, s.durationMs / SHIFT_LENGTH_MS));
  const clean = s.total > 0 && s.mistakes === 0 && s.resolved === s.total;
  // overtime: kept on watch past the 5-minute mark, the ship sailed on at full speed
  const overtime = Math.max(0, ((s.sailMs ?? s.durationMs) - SHIFT_LENGTH_MS) / SHIFT_LENGTH_MS);
  return (clean ? 1.25 : 1) + overtime;
}

/** What the end-of-shift report shows for the campaign. */
interface ShiftNote { course: string; arrived: PlanetId | null; space: RegimeId | null; cargoBefore: number | null; cargoAfter: number | null; events: string[]; waters: string[]; faults: number; local: number }
let note: ShiftNote | null = null;
let cargoAtStart: number | null = null;
const cargoCond = () => (holdUnits() ? C.hold.reduce((s, l) => s + l.cond * l.qty, 0) / holdUnits() : null);

/** Hull hits on shift shake the hold: fragile goods worst. */
bus.on((e) => {
  if (e.type !== 'hull' || !isShiftRunning()) return;
  const d = (e.value as { delta: number }).delta;
  if (d >= 0 || !C.hold.length) return;
  for (const l of C.hold) l.cond = Math.max(0, l.cond - -d * 0.9 * good(l.good).fragile * (C.cold && isFragile(l.good) ? 0.5 : 1));
});

let warnedRival: RegimeId | null = null;
function onShiftStarted() {
  cargoAtStart = cargoCond();
  landedOnShift = null;
  // (the ship no longer casts off by herself: START PLOTTED JOURNEY on the NAV chart does that)
  regionKey = ''; regionsSeen = []; faultsThisShift = 0; localThisShift = 0;
  announceRegion(shipRival() ? 7000 : 2500);
  const r = shipRival();
  warnedRival = r;
  if (r) {
    const lines = [
      `${regime(r).adj} patrol on the scope. They know who we fly for. Expect trouble on this watch.`,
      `We are in ${regime(r).adj} space now. Jamming on every band, and contacts closing.`,
    ];
    window.setTimeout(() => crewRadio('DIRECTORATE COMMAND', regime(OURS).voice, pick(lines), 'warn', { portrait: leaderSvg(OURS, 'cr-portrait', true), color: regime(OURS).color, role: 'Contested space · ambushes and jamming likely', to: 'ATLAS-VII', channel: 'command' }), 2500);
  }
}

function onShiftEnded() {
  const s = stats.shifts()[0];
  if (!s || s.shiftNo <= C.lastShift) return;
  C.lastShift = s.shiftNo;
  const events: string[] = [];
  const space = shipRival() ?? warnedRival;

  // 1. cargo: a failed shift shakes the hold badly
  if (s.failed && C.hold.length) {
    for (const l of C.hold) l.cond = Math.max(0, l.cond - 25 * good(l.good).fragile * (C.cold && isFragile(l.good) ? 0.5 : 1));
    events.push('The breach tore through the hold: the cargo is badly knocked about.');
  }

  // 2. the ship moves
  const sh = C.ship;
  let arrived: PlanetId | null = null;
  let course = '';
  if (landedOnShift) {
    arrived = landedOnShift.at;
    events.push(...landedOnShift.events);
    course = `Landed at ${planet(arrived).name}`;
    landedOnShift = null;
  } else if (sh.drift) course = 'Out of fuel: adrift, off her lane';
  else if (sh.detour) course = sh.detour.leg === 'out' && sh.detour.id ? `Off her lane, on the way to help ${fleetName(sh.detour.id)}` : sh.detour.leg === 'hold' ? 'Holding in open space: no route chosen' : 'On the way back to her lane';
  else if (sh.at) course = `Holding at ${planet(sh.at).name}: no course plotted`;
  else {
    const len = laneBetween(sh.from!, sh.to!)!.len;
    sh.progress = clamp(sh.progress + advanceOf(s), 0, len);
    sh.burnt = Math.max(sh.burnt ?? 0, sh.progress);   // a clean watch's extra way costs no fuel
    if (sh.progress >= len - 1e-6) course = `Reached ${planet(sh.to!).name}: ${canFly() ? 'waiting for you to land her' : 'the crew is landing her'}`;
    else {
      // a failed watch lost the way she had made: no landing after all
      if (sh.pending) callOff();
      course = `${planet(sh.from!).name} → ${planet(sh.to!).name} · ${fmtW(sh.progress)} of ${len} watches`;
    }
  }

  // 3. contraband patrols in rival space
  if (space && !arrived) inspect(space, 0.15, events, 'A patrol boarded us');

  // 4. a failed shift in a rival's space costs a planet
  if (s.failed && space) {
    const ours = PLANETS.filter((p) => C.planets[p.id].owner === OURS && p.id !== regime(OURS).capital);
    const near = ours.filter((p) => neighbours(p.id).some((n) => C.planets[n].owner === space));
    const lose = (near.length ? near : ours).sort((a, b) => C.planets[a.id].loyalty - C.planets[b.id].loyalty)[0];
    if (lose) {
      capture(lose.id, space, 'failed');
      events.push(`With the ATLAS-VII crippled in ${regime(space).adj} space, ${lose.name} went over to ${regime(space).name}.`);
    }
  }

  // 5. loyalty: neglect wears Directorate planets down; rebellions
  for (const p of PLANETS) {
    const ps = C.planets[p.id];
    if (ps.owner === OURS) {
      const away = s.shiftNo - (ps.lastVisit ?? C.startShift);
      ps.loyalty -= (away > 4 ? 3.5 : 2) * (ps.wonBy === 'force' ? 1.6 : 1) * (p.id === regime(OURS).capital ? 0.4 : 1);
      if (ps.loyalty <= 0) capture(p.id, null, 'rebellion');
      else if (ps.loyalty < 25 && ps.loyalty + 3.5 >= 25) dispatch(`Unrest on ${p.name}: posters torn down, a strike at the docks. Loyalty ${Math.round(ps.loyalty)} %.`, 'warn', OURS, 'command');
    } else if (ps.owner) {
      ps.loyalty = Math.max(5, ps.loyalty - (regime(ps.owner).id === 'synod' ? 0.4 : 0.8));
    }
  }

  // 6. tribute every few shifts: credits and parts
  if (s.shiftNo - C.tributeAt >= TRIBUTE_EVERY) {
    C.tributeAt = s.shiftNo;
    const ours = PLANETS.filter((p) => C.planets[p.id].owner === OURS);
    const credits = Math.round(ours.reduce((sum, p) => sum + 35 * p.size * (0.4 + C.planets[p.id].loyalty / 100), 0) * service.payGrade());
    const parts = Math.min(4, ours.filter((p) => C.planets[p.id].loyalty >= 50).length * 0.6);
    if (credits > 0) {
      wallet.add(credits, 'tribute');
      C.tributeTotal += credits;
      const fixed = hull.repair(parts, 'tribute');
      ledger({ kind: 'tribute', planet: null, amount: credits, note: `${ours.length} planet${ours.length === 1 ? '' : 's'}${fixed > 0 ? ` · parts: +${fixed.toFixed(1)} % hull` : ''}` });
      events.push(`Tribute from ${ours.length} Directorate planet${ours.length === 1 ? '' : 's'}: ${formatCredits(credits)}${fixed > 0 ? ` and parts (+${fixed.toFixed(1)} % hull)` : ''}.`);
    }
  }

  // 7. markets drift; shortages come and go
  for (const p of PLANETS) for (const g of GOODS) {
    const m = C.markets[p.id];
    m.drift[g.id] = clamp(m.drift[g.id] * Math.exp((Math.random() - 0.5) * 0.16) * 0.9 + 0.1, 0.7, 1.4);
  }
  C.shortages = C.shortages.filter((x) => x.until > s.shiftNo);
  if (Math.random() < 0.4) {
    const p = pick(PLANETS);
    const g = pick(p.demands.length ? p.demands : GOODS.map((x) => x.id));
    if (!C.shortages.some((x) => x.planet === p.id && x.good === g)) {
      C.shortages.push({ planet: p.id, good: g, until: s.shiftNo + 4 });
      dispatch(`Shortage of ${good(g).name.toLowerCase()} reported at ${p.name}: prices there have jumped.`, 'info', C.planets[p.id].owner);
    }
  }

  // 8. orders: overdue ones lapse; new ones come in
  if (C.order && s.shiftNo > C.order.due) {
    dispatch(`Orders lapsed: ${C.order.text} Command has noted your failure.`, 'bad', OURS, 'command');
    C.ordersFailed++;
    C.order = null;
  }

  // 9. the crew on how hard you push
  if (space && s.damage >= 10) crewOpinion({ holt: -2, rios: -1, okafor: 1 }, Math.random() < 0.5 ? { holt: `Dragging her through ${regime(space).adj} space again. The plating is not infinite.` } : {}, 7000);

  // 10. new orders (she goes into port when she is landed: touchDown)
  if (!C.order && Math.random() < 0.7) issueOrder();

  // regime radio between watches
  const voice = shipRival() ?? (Math.random() < 0.5 ? OURS : null);
  if (voice && Math.random() < 0.6) {
    const r = regime(voice);
    radioQueue.push({ name: `${r.short} RADIO`, pitch: r.voice, text: pick(r.broadcasts), tone: 'info', regime: r.id, role: `${r.leader} · ${r.style}` });
  }

  note = { course, arrived, space, cargoBefore: cargoAtStart, cargoAfter: cargoCond(), events, waters: [...regionsSeen], faults: faultsThisShift, local: localThisShift };
  checkEnd();
  changed('shift');
}

/** Docking: customs, the flag shown, prices noted, the crew's ports. */
function dock(p: PlanetId, events: string[]) {
  const ps = C.planets[p];
  sfx.radio();
  if (ps.owner === OURS) {
    ps.loyalty = clamp(ps.loyalty + 18, 0, 100);
    ps.lastVisit = stats.shiftsWorked();
  } else if (ps.owner) inspect(ps.owner, 0.4, events, `${regime(ps.owner).adj} customs at ${planet(p).name}`);
  noteSeen(p);
  dispatch(`ATLAS-VII docked at ${planet(p).name}${ps.owner ? ` (${regime(ps.owner).short})` : ' (independent)'}.`, 'info', ps.owner);
  settleOrder('docked', p);
  bus.emit({ type: 'nav-arrival', source: 'nav', value: { name: planet(p).name, id: p } });
}

/** Customs or a patrol: banned goods may be seized, with a fine. */
function inspect(r: RegimeId, chance: number, events: string[], who: string) {
  const bans = regime(r).bans;
  // friends look the other way more often; enemies search harder
  chance *= clamp(1 - (C.relations[r] ?? 0) / 150, 0.3, 1.6);
  for (const lot of [...C.hold]) {
    if (!bans.includes(lot.good)) continue;
    if (Math.random() < chance) {
      C.hold.splice(C.hold.indexOf(lot), 1);
      const fine = Math.min(wallet.get(), 60);
      if (fine > 0) wallet.spend(fine, 'fine');
      ledger({ kind: 'seized', planet: C.ship.at, good: lot.good, qty: lot.qty, amount: -fine, note: `${who}: ${lot.qty} ${good(lot.good).name.toLowerCase()} seized${fine ? `, ${formatCredits(fine)} fine` : ''}` });
      events.push(`${who}: ${lot.qty} ${good(lot.good).name.toLowerCase()} seized as contraband${fine ? `, and a ${formatCredits(fine)} fine` : ''}.`);
      dispatch(`${who} seized ${lot.qty} ${good(lot.good).name.toLowerCase()} from the ATLAS-VII.`, 'bad', r);
      crewOpinion({ holt: -2 }, Math.random() < 0.6 ? { holt: 'Smuggling. On my ship. You saw how that ends.' } : {}, 8000);
    } else if (chance >= 0.4) events.push(`${who} searched the hold and missed the ${good(lot.good).name.toLowerCase()}.`);
  }
}

const fmtW = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, ''));

/* ---- the shift report ------------------------------------------------------------------- */
function reportBox(): HTMLElement | null {
  const n = note;
  note = null;
  if (!n) return null;
  const row = (k: string, v: string, cls = '') => el('div', { class: `sr-row ${cls}` }, [el('span', { class: 'sr-k', textContent: k }), el('span', { class: 'sr-dots' }), el('span', { class: 'sr-v', textContent: v })]);
  const box = el('div', { class: 'sr-sector' }, [
    row('COURSE', n.course),
    row('WATERS', n.waters.join(' → ') || '—'),
    row('SPACE', n.space ? `contested · ${regime(n.space).name}` : 'Directorate or free space'),
  ]);
  if (n.faults) box.append(row('LOCAL TROUBLE', n.local ? `${n.local} of ${n.faults} fault${n.faults === 1 ? '' : 's'} came with the place` : `none of ${n.faults}`));
  if (n.cargoBefore != null && n.cargoAfter != null) box.append(row('CARGO CONDITION', `${Math.round(n.cargoBefore)} % → ${Math.round(n.cargoAfter)} %`, n.cargoAfter < n.cargoBefore - 0.5 ? 'bad' : ''));
  for (const e of n.events) box.append(el('div', { class: 'sr-sector-ev', textContent: e }));
  if (n.arrived) box.append(el('div', { class: 'sr-sector-ev ok', textContent: 'In port: open NAV (N) to trade, plot the next lane, or plant the flag.' }));
  return box;
}

/* ---- contested space on shift ------------------------------------------------------------- */
/** How much likelier the ship's surroundings make a fault: the region's hazards, and a rival's ambushes. */
function faultBias(name: Pattern): { region: number; rival: number } {
  const region = REGIONS[shipRegion().id].faults[name] ?? 1;
  const rival = !shipRival() ? 1 : name === 'collision' ? 2.2 : name === 'flatline' || name === 'carrier' ? 2 : name === 'spikes' ? 1.3 : 1;
  return { region, rival };
}
setFaultBias((f) => { const b = faultBias(f.name); return b.region * b.rival; });
setPortCheck(() => C.ship.at !== null);
setPaceScale(() => REGIONS[shipRegion().id].pace * (shipRival() ? 0.85 : 1));

/* ---- the place makes itself felt: radio on entering it, a word when its trouble breaks out ---- */
/** Who speaks up about a kind of place: the pilot for traffic and rocks, the captain for heat and lines, the scientist for the rest. */
const SPOTTER: Record<RegionId, CrewId> = {
  belt: 'okafor', station: 'okafor', yard: 'okafor', fortress: 'okafor',
  outpost: 'holt', foundry: 'holt', giant: 'rios', nebula: 'rios', relay: 'rios', planet: 'rios', deep: 'rios',
};
const LOCAL_CALL: Partial<Record<RegionId, string[]>> = {
  belt: ['Rock! {name} is a shooting gallery.', 'Debris off the bow. That is {name} for you.'],
  giant: ['Radiation spike off {name}. Of course it is.', '{name} is cooking us again.'],
  nebula: ['The nebula again: the instruments are wandering.', 'That is {name} playing with the sensors.'],
  relay: ['The mast at {name} is drowning our sensors.', 'Signal noise from the relay. Expected.'],
  outpost: ['The cold got into the lines. {name} does that.', 'Frozen pressure line. I hate this moon.'],
  station: ['Somebody cut across our bow! Station traffic.', 'Tug on a collision course. Typical {name}.'],
  yard: ['Yard tug drifting into our lane.'],
  fortress: ['They are jamming us from {name}.', 'Gun platform traffic. Keep your head down.'],
  foundry: ['Smelter heat is getting into the core.', '{name}’s furnaces again. Watch the temperature.'],
};
/** A crew member awake to say it: the right one if possible, anyone otherwise. */
function spotter(id: RegionId): CrewId | null {
  const awake = crew.awake().map((c) => c.id);
  return awake.includes(SPOTTER[id]) ? SPOTTER[id] : awake[0] ?? null;
}
let regionKey = '';
let regionsSeen: string[] = [];
let faultsThisShift = 0, localThisShift = 0;
function announceRegion(delay = 0) {
  const r = shipRegion();
  if (r.key === regionKey) return;
  regionKey = r.key;
  const label = r.id === 'deep' ? 'Deep space' : `${REGIONS[r.id].label} (${titleName(r.name)})`;
  if (!regionsSeen.includes(label)) regionsSeen.push(label);
  const who = spotter(r.id);
  if (who) crewSay(who, REGIONS[r.id].warn.replace('{name}', titleName(r.name)), Object.keys(REGIONS[r.id].faults).length ? 'warn' : 'info', delay);
}
const titleName = (s: string) => s.toLowerCase().replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase());
bus.on((e) => {
  if (e.type !== 'fault-started' || !isShiftRunning()) return;
  faultsThisShift++;
  const name = e.source as Pattern;
  const b = faultBias(name);
  if (b.region < 2) return;
  localThisShift++;
  const r = shipRegion();
  const lines = LOCAL_CALL[r.id];
  const who = spotter(r.id);
  if (lines && who && Math.random() < 0.7) crewSay(who, pick(lines).replace('{name}', titleName(r.name)), 'warn');
});
// the ship moves through regions during a watch
window.setInterval(() => { if (isShiftRunning()) announceRegion(); }, 3000);

setReportExtras(reportBox);

bus.on((e) => {
  if (e.type === 'shift' && e.value === 'started') onShiftStarted();
  if (e.type === 'shift' && e.value === 'ended') onShiftEnded();
});

/* ---- start ------------------------------------------------------------------------------- */
export function initCampaign() {
  if (isNew) { grant(); isNew = false; save(); }
  noteSeen(C.ship.at ?? 'atlas');
  if (!C.order) issueOrder();
  if (!C.briefed) {
    C.briefed = true;
    save();
    const lines = [
      'Operator. The ATLAS-VII now flies for the Directorate. Your watches keep her flying; trade keeps her paid. Command wires no wages.',
      'The Junta, the Synod and the Cartel are carving up this sector. Plant our flag where you land, by aid or by force, and hold what you take.',
      `Your orders are on the NAV chart. Order. Supply. Unity.`,
    ];
    lines.forEach((t, i) => window.setTimeout(() => crewRadio('DIRECTORATE COMMAND', regime(OURS).voice, t, 'info', { portrait: leaderSvg(OURS, 'cr-portrait', true), color: regime(OURS).color, role: `${regime(OURS).leader} · the Director`, to: 'ATLAS-VII', channel: 'command', series: 'briefing' }), 2500 + i * 200));
  }
  save();
}

export { REGIMES, LANES };
