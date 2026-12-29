/**
 * ADRIFT: where a ship without fuel goes. She leaves her lane at the point the tank ran dry and
 * wanders, swinging from side to side, until some port's tugs catch her: often not the one she was
 * bound for. Pure geometry; campaign.ts decides when it starts and what happens at the end.
 */
import { PLANETS, along, laneCurve, planet, seeded, type PlanetId } from './sector';

export interface Adrift {
  x: number; y: number;      // where the fuel ran out (sector units)
  to: PlanetId;              // the port that will catch her
  t: number; total: number;  // seconds drifted, and until she is caught
  seed: number;
  asked?: number;            // seconds since her distress call went out
  alone?: boolean;           // nobody was near enough to answer it
}

/** The port that catches her: one of the four nearest, seldom the one she was bound for. */
export function driftPort(x: number, y: number, from: PlanetId, to: PlanetId, rand: () => number = Math.random): PlanetId {
  const near = PLANETS.map((p) => ({ id: p.id, d: Math.hypot(p.x - x, p.y - y) })).sort((a, b) => a.d - b.d).slice(0, 4)
    .map((p) => ({ id: p.id, w: (p.id === to ? 0.35 : p.id === from ? 0.5 : 1) / (80 + p.d) }));
  let r = rand() * near.reduce((s, p) => s + p.w, 0);
  for (const p of near) if ((r -= p.w) <= 0) return p.id;
  return near[0].id;
}

/** Where she is after `t` seconds, and which way she points: she tumbles rather than flies. */
export function driftPoint(d: Adrift, t = d.t): { x: number; y: number; ang: number } {
  const f = Math.max(0, Math.min(1, t / d.total));
  const end = planet(d.to);
  const dx = end.x - d.x, dy = end.y - d.y, len = Math.hypot(dx, dy) || 1;
  const r = seeded(d.seed);
  const a = r() * 6.28, b = r() * 6.28;
  const reach = Math.max(30, Math.min(75, len * 0.22)) * Math.sin(Math.PI * f);   // none at either end
  const side = reach * (Math.sin(f * 8 + a) + 0.45 * Math.sin(f * 21 + b));
  const ahead = reach * 0.4 * Math.sin(f * 13 + b);
  return {
    x: d.x + dx * f + (dx / len) * ahead - (dy / len) * side,
    y: d.y + dy * f + (dy / len) * ahead + (dx / len) * side,
    ang: (t * 11 + 60 * Math.sin(t * 0.13 + a)) % 360,
  };
}
/** Her track so far, as an SVG path. */
export function driftTrack(d: Adrift): string {
  const n = Math.max(1, Math.ceil((d.t / d.total) * 60));
  return Array.from({ length: n + 1 }, (_, i) => { const p = driftPoint(d, (d.t * i) / n); return `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`; }).join('');
}
/** The point of a lane nearest to (x, y), short of either port: where a ship off her lane joins it again. */
export function nearestOnLane(a: PlanetId, b: PlanetId, x: number, y: number): { t: number; x: number; y: number; dist: number } {
  const c = laneCurve(a, b);
  let best = { t: 0, x: 0, y: 0, dist: Infinity };
  for (let k = 1; k < 50; k++) {
    const p = along(c, k / 50), dist = Math.hypot(p.x - x, p.y - y);
    if (dist < best.dist) best = { t: k / 50, x: p.x, y: p.y, dist };
  }
  return best;
}
