/**
 * NAV drawer: the voyage. A star chart with the ATLAS-VII's route from the
 * home yards out to Meridian, the places on the way, and where the ship is.
 *
 * The ship moves along the route (measured in watches) while a shift runs,
 * one watch over a full shift. When it is filed the move is settled: a normal
 * shift 1, a clean shift 1.25, standing down early the share of the watch
 * served, a failed shift nothing. Passing a waypoint logs the arrival (watch number and date)
 * and lights the NAV handle until the chart is opened.
 *
 * The voyage lives in its own localStorage key, apart from the career.
 */
import { bus, el } from './utils';
import { sfx } from './sfx';
import { createSideDrawer } from './sidedrawer';
import { stats, shiftProgress, SHIFT_LENGTH_MS, type ShiftLog } from './shift';

const KEY = 'atlas-vii:voyage:v1';
const CW = 1000, CH = 600;               // chart viewBox

type Kind = 'yard' | 'station' | 'belt' | 'giant' | 'relay' | 'nebula' | 'outpost' | 'planet';
interface Waypoint {
  id: string;
  name: string;
  kind: Kind;
  kindLabel: string;
  x: number; y: number;
  leg: number;            // watches from the previous waypoint
  text: string;
  offers: string;
  hazards: string;
}

const ROUTE: Waypoint[] = [
  { id: 'atlas', name: 'ATLAS YARDS', kind: 'yard', kindLabel: 'Home shipyard', x: 95, y: 470, leg: 0,
    text: 'Where the ATLAS-VII was refitted and her crew signed on.', offers: 'Shipyard, crew quarters', hazards: 'None' },
  { id: 'kestrel', name: 'KESTREL STATION', kind: 'station', kindLabel: 'Trading post', x: 235, y: 355, leg: 3,
    text: 'A ring station on the old trade lane. Loud, crowded, always open.', offers: 'Market, fuel, spare parts', hazards: 'Heavy traffic' },
  { id: 'shoals', name: 'THE SHOALS', kind: 'belt', kindLabel: 'Asteroid belt', x: 335, y: 200, leg: 4,
    text: 'A wide belt of rubble the route threads through. Keep the shields up.', offers: 'Ore haulers, salvage', hazards: 'Debris strikes, collisions' },
  { id: 'varna', name: 'VARNA', kind: 'giant', kindLabel: 'Gas giant', x: 505, y: 140, leg: 5,
    text: 'A banded giant with a fierce magnetosphere. The slingshot saves weeks.', offers: 'Gravity assist, fuel skimming', hazards: 'Radiation storms' },
  { id: 'halcyon', name: 'HALCYON RELAY', kind: 'relay', kindLabel: 'Comms relay', x: 625, y: 305, leg: 4,
    text: 'An unmanned relay mast, the last link home before deep space.', offers: 'Long-range comms', hazards: 'Signal dropouts' },
  { id: 'odessa', name: 'ODESSA DRIFT', kind: 'nebula', kindLabel: 'Nebula', x: 725, y: 455, leg: 6,
    text: 'A slow cloud of ionised gas. Instruments wander; trust the procedures.', offers: 'Cover, survey data', hazards: 'Sensor drift, resonance' },
  { id: 'thule', name: 'THULE OUTPOST', kind: 'outpost', kindLabel: 'Frontier outpost', x: 855, y: 335, leg: 6,
    text: 'A handful of domes on a cold moon. The last friendly port.', offers: 'Repairs, provisions', hazards: 'Cold, isolation' },
  { id: 'meridian', name: 'MERIDIAN', kind: 'planet', kindLabel: 'Colony world', x: 905, y: 125, leg: 8,
    text: 'The end of the line: a young colony waiting for the ATLAS-VII and her cargo.', offers: 'Journey’s end', hazards: 'Unknown' },
];
const AT: number[] = [];   // watches from the start to each waypoint
ROUTE.forEach((w, i) => AT.push(i ? AT[i - 1] + w.leg : 0));
const TOTAL = AT[AT.length - 1];

/* ---- voyage state -------------------------------------------------------- */
interface Arrival { i: number; shiftNo: number; at: number }
interface Voyage { progress: number; arrivals: Arrival[]; unseen: boolean; lastShift: number }

/** How far one shift moves the ship (watches). */
function advanceOf(s: ShiftLog): number {
  if (s.failed) return 0;
  if (s.early) return Math.max(0, Math.min(1, s.durationMs / SHIFT_LENGTH_MS));
  const clean = s.total > 0 && s.mistakes === 0 && s.resolved === s.total;
  return clean ? 1.25 : 1;
}

const voyage: Voyage = (() => {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (saved && typeof saved.progress === 'number') return saved as Voyage;
  } catch { /* fall through */ }
  // first run: credit the shifts already on record
  const past = [...stats.shifts()].reverse();
  const v: Voyage = { progress: 0, arrivals: [{ i: 0, shiftNo: 0, at: Date.now() }], unseen: false, lastShift: 0 };
  for (const s of past) { v.progress = Math.min(TOTAL, v.progress + advanceOf(s)); logArrivals(v, s); v.lastShift = s.shiftNo; }
  v.unseen = false;
  return v;
})();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(voyage)); } catch { /* storage blocked */ } };
save();

function logArrivals(v: Voyage, s: ShiftLog): boolean {
  let arrived = false;
  ROUTE.forEach((_, i) => {
    if (i && v.progress >= AT[i] && !v.arrivals.some((a) => a.i === i)) {
      v.arrivals.push({ i, shiftNo: s.shiftNo, at: s.at });
      arrived = true;
    }
  });
  if (arrived) v.unseen = true;
  return arrived;
}

/** Where the ship is now: the settled voyage plus the running shift's way so far. */
const shown = () => Math.min(TOTAL, voyage.progress + (shiftProgress() ?? 0));

/** Index of the last waypoint reached, and how far along the next leg (0..1). */
function position() {
  let i = 0;
  const p = shown();
  while (i < ROUTE.length - 1 && p >= AT[i + 1]) i++;
  const f = i >= ROUTE.length - 1 ? 0 : (p - AT[i]) / ROUTE[i + 1].leg;
  return { i, f };
}

/**
 * The port the ship is lying in, or null when under way: no shift running, and
 * either the last watch filed brought her into it, or no watch has been stood
 * yet (the home yards), or the voyage is over.
 */
function dockedAt(): number | null {
  if (shiftProgress() !== null) return null;
  const { i } = position();
  if (i === ROUTE.length - 1) return i;
  if (i === 0 && voyage.lastShift === 0) return 0;
  const last = voyage.arrivals.reduce<Arrival | null>((b, a) => (!b || a.i > b.i ? a : b), null);
  return last && last.i === i && i > 0 && last.shiftNo === voyage.lastShift ? i : null;
}

/* ---- geometry ------------------------------------------------------------- */
type P = [number, number];
/** The curved leg into waypoint i (from i-1): a quadratic Bézier. */
function legCurve(i: number): [P, P, P] {
  const a = ROUTE[i - 1], b = ROUTE[i];
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
  const bend = (i % 2 ? 1 : -1) * len * 0.18;
  return [[a.x, a.y], [mx - (dy / len) * bend, my + (dx / len) * bend], [b.x, b.y]];
}
const lerp = (a: P, b: P, t: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
/** Split a quadratic at t: the first part, the second part. */
function split([p0, p1, p2]: [P, P, P], t: number): [[P, P, P], [P, P, P]] {
  const a = lerp(p0, p1, t), b = lerp(p1, p2, t), m = lerp(a, b, t);
  return [[p0, a, m], [m, b, p2]];
}
const qPath = ([p0, p1, p2]: [P, P, P]) => `M${p0[0].toFixed(1)} ${p0[1].toFixed(1)} Q${p1[0].toFixed(1)} ${p1[1].toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;

/** Deterministic random, so the stars stay put between visits. */
function seeded(seed: number) {
  return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
}

/* ---- drawing -------------------------------------------------------------- */
function glyph(w: Waypoint, i: number): string {
  const { x, y } = w;
  switch (w.kind) {
    case 'yard': return `<g class="nv-g"><rect x="${x - 9}" y="${y - 9}" width="18" height="18" rx="2" class="nv-metal"/><path d="M${x - 15} ${y}h30M${x} ${y - 15}v30" class="nv-line"/></g>`;
    case 'station': return `<g class="nv-g"><circle cx="${x}" cy="${y}" r="13" class="nv-ring"/><circle cx="${x}" cy="${y}" r="5" class="nv-metal"/><path d="M${x - 13} ${y}h26" class="nv-line"/></g>`;
    case 'belt': {
      const r = seeded(i * 97 + 5);
      let s = '<g class="nv-g">';
      for (let k = 0; k < 26; k++) {
        const a = r() * Math.PI * 2, d = 6 + r() * 26;
        s += `<circle cx="${(x + Math.cos(a) * d * 1.5).toFixed(1)}" cy="${(y + Math.sin(a) * d * 0.6).toFixed(1)}" r="${(0.8 + r() * 2.2).toFixed(1)}" class="nv-rock"/>`;
      }
      return s + '</g>';
    }
    case 'giant': return `<g class="nv-g"><ellipse cx="${x}" cy="${y}" rx="40" ry="9" class="nv-ring back"/><circle cx="${x}" cy="${y}" r="24" fill="url(#nvGiant)"/><path d="M${x - 23} ${y - 6}h46M${x - 24} ${y + 3}h48M${x - 20} ${y + 11}h40" class="nv-band"/><path d="M${x - 40} ${y} a40 9 0 0 0 80 0" class="nv-ring"/></g>`;
    case 'relay': return `<g class="nv-g"><path d="M${x} ${y - 14}L${x + 9} ${y}L${x} ${y + 14}L${x - 9} ${y}Z" class="nv-metal"/><path d="M${x} ${y - 14}v-10" class="nv-line"/><circle cx="${x}" cy="${y - 26}" r="2.5" class="nv-blink"/></g>`;
    case 'nebula': return `<g class="nv-g"><ellipse cx="${x}" cy="${y}" rx="58" ry="34" fill="url(#nvNebula)"/><ellipse cx="${x + 18}" cy="${y - 8}" rx="30" ry="18" fill="url(#nvNebula)"/></g>`;
    case 'outpost': return `<g class="nv-g"><circle cx="${x}" cy="${y}" r="15" fill="url(#nvMoon)"/><path d="M${x - 7} ${y + 2}a4 4 0 0 1 8 0zM${x + 1} ${y + 5}a3 3 0 0 1 6 0z" class="nv-dome"/></g>`;
    case 'planet': return `<g class="nv-g"><circle cx="${x}" cy="${y}" r="20" fill="url(#nvPlanet)"/><circle cx="${x}" cy="${y}" r="26" class="nv-halo"/></g>`;
  }
}

function chartSvg(): string {
  const r = seeded(1234);
  let stars = '';
  for (let k = 0; k < 220; k++) {
    const big = r() < 0.08;
    stars += `<circle cx="${(r() * CW).toFixed(1)}" cy="${(r() * CH).toFixed(1)}" r="${big ? (1 + r()).toFixed(1) : (0.3 + r() * 0.7).toFixed(1)}" opacity="${(0.25 + r() * 0.6).toFixed(2)}" class="nv-star${big ? ' big' : ''}"/>`;
  }
  let grid = '';
  for (let x = 50; x < CW; x += 50) grid += `<path d="M${x} 0V${CH}" class="nv-grid${x % 250 ? '' : ' major'}"/>`;
  for (let y = 50; y < CH; y += 50) grid += `<path d="M0 ${y}H${CW}" class="nv-grid${y % 250 ? '' : ' major'}"/>`;
  let ticks = '';
  for (let x = 100; x < CW; x += 100) ticks += `<text x="${x + 3}" y="14" class="nv-tick">${String(x / 50).padStart(2, '0')}h</text>`;
  for (let y = 100; y < CH; y += 100) ticks += `<text x="4" y="${y - 3}" class="nv-tick">${y / 10 - 30 >= 0 ? '+' : ''}${y / 10 - 30}°</text>`;

  const { i: at, f } = position();
  let routeDone = '', routeAhead = '';
  for (let k = 1; k < ROUTE.length; k++) {
    const c = legCurve(k);
    if (k <= at) routeDone += `<path d="${qPath(c)}" class="nv-route done"/>`;
    else if (k === at + 1 && f > 0) {
      const [a, b] = split(c, f);
      routeDone += `<path d="${qPath(a)}" class="nv-route done"/>`;
      routeAhead += `<path d="${qPath(b)}" class="nv-route ahead next"/>`;
    } else routeAhead += `<path d="${qPath(c)}" class="nv-route ahead${k === at + 1 ? ' next' : ''}"/>`;
  }

  // the ship
  let ship = '';
  {
    let px = ROUTE[at].x, py = ROUTE[at].y, ang = 0;
    if (at < ROUTE.length - 1) {
      const [p0, p1, p2] = legCurve(at + 1);
      // at a port the marker sits just outside it, on the way out
      const t = Math.max(f, 0.12);
      [px, py] = split([p0, p1, p2], t)[0][2];
      // tangent of the quadratic at t
      const dx = 2 * (1 - t) * (p1[0] - p0[0]) + 2 * t * (p2[0] - p1[0]);
      const dy = 2 * (1 - t) * (p1[1] - p0[1]) + 2 * t * (p2[1] - p1[1]);
      ang = (Math.atan2(dy, dx) * 180) / Math.PI;
    }
    ship = `<g class="nv-ship" transform="translate(${px.toFixed(1)} ${py.toFixed(1)})">
      <circle r="10" class="nv-pulse"><animate attributeName="r" values="8;26" dur="2s" repeatCount="indefinite"/><animate attributeName="opacity" values="0.9;0" dur="2s" repeatCount="indefinite"/></circle>
      <path d="M9 0L-6 -6L-3 0L-6 6Z" transform="rotate(${ang.toFixed(1)})" class="nv-shipmark"/>
      <text y="-16" text-anchor="middle" class="nv-here">YOU ARE HERE</text>
    </g>`;
  }

  let pins = '';
  ROUTE.forEach((w, k) => {
    const arr = voyage.arrivals.find((a) => a.i === k);
    const state = arr ? 'visited' : k === at + 1 ? 'next' : 'ahead';
    const below = w.y < CH - 90;
    const ly = below ? w.y + 44 : w.y - 44;
    pins += `<g class="nv-pin ${state}" data-i="${k}" tabindex="0">
      <circle cx="${w.x}" cy="${w.y}" r="46" class="nv-hit"/>
      ${glyph(w, k)}
      <circle cx="${w.x}" cy="${w.y}" r="32" class="nv-wp"/>
      <text x="${w.x}" y="${ly}" text-anchor="middle" class="nv-name">${w.name}</text>
      <text x="${w.x}" y="${ly + 13}" text-anchor="middle" class="nv-kind">${arr && k ? `ARRIVED · WATCH Nº ${String(arr.shiftNo).padStart(3, '0')}` : k ? w.kindLabel.toUpperCase() : 'DEPARTED'}</text>
    </g>`;
  });

  return `<svg viewBox="0 0 ${CW} ${CH}" class="nv-svg" role="img" aria-label="Star chart of the voyage">
    <defs>
      <radialGradient id="nvGiant" cx="35%" cy="30%" r="75%"><stop offset="0" stop-color="#f3d39a"/><stop offset="0.55" stop-color="#c0814a"/><stop offset="1" stop-color="#5a3420"/></radialGradient>
      <radialGradient id="nvPlanet" cx="35%" cy="30%" r="75%"><stop offset="0" stop-color="#bdf2d6"/><stop offset="0.5" stop-color="#3f9b7a"/><stop offset="1" stop-color="#123a3a"/></radialGradient>
      <radialGradient id="nvMoon" cx="35%" cy="30%" r="75%"><stop offset="0" stop-color="#e8eef2"/><stop offset="0.6" stop-color="#8b98a2"/><stop offset="1" stop-color="#2d3640"/></radialGradient>
      <radialGradient id="nvNebula"><stop offset="0" stop-color="#b65fd0" stop-opacity="0.45"/><stop offset="0.6" stop-color="#5a3c9a" stop-opacity="0.18"/><stop offset="1" stop-color="#2a1d55" stop-opacity="0"/></radialGradient>
    </defs>
    <rect width="${CW}" height="${CH}" class="nv-bg"/>
    ${grid}${stars}${ticks}
    ${routeAhead}${routeDone}
    ${pins}
    ${ship}
    <g class="nv-legend" transform="translate(${CW - 196} ${CH - 74})">
      <rect width="180" height="60" rx="3"/>
      <path d="M12 18h30" class="nv-route done"/><text x="50" y="22">Course flown</text>
      <path d="M12 38h30" class="nv-route ahead"/><text x="50" y="42">Plotted course</text>
    </g>
  </svg>`;
}

/* ---- drawer --------------------------------------------------------------- */
export function createNavDrawer(): HTMLElement {
  const d = createSideDrawer({
    id: 'nav', label: 'NAV', key: 'N', ariaLabel: 'Navigation chart', side: 'right',
    onOpen: () => { voyage.unseen = false; save(); paintHandle(); render(); },
  });
  d.tray.classList.add('nv-tray');
  d.tray.append(el('div', { class: 'side-head' }, [
    el('span', { class: 'side-title', textContent: 'ASTROGATION · VOYAGE CHART' }),
    el('span', { class: 'side-sub', textContent: 'ATLAS-VII · Atlas Yards to Meridian · the ship moves along the route as you stand watch' }),
  ]));
  const stage = el('div', { class: 'nv-stage' });
  const card = el('div', { class: 'nv-card' });
  const legLine = el('div', { class: 'nv-leg' });
  const legFill = el('span', { class: 'nv-leg-fill' });
  const eta = el('div', { class: 'nv-eta' });
  const total = el('div', { class: 'nv-total' });
  const port = el('section', { class: 'nv-port' });
  d.tray.append(
    stage,
    el('div', { class: 'nv-info' }, [
      el('div', { class: 'nv-cell nv-leg-cell' }, [legLine, el('span', { class: 'nv-leg-bar' }, [legFill]), eta]),
      el('div', { class: 'nv-cell' }, [el('span', { class: 'nv-lbl', textContent: 'VOYAGE' }), total]),
    ]),
    port,
    el('div', { class: 'nv-foot', textContent: 'The ship sails while you stand watch: a full watch moves her 1 watch along the route, a clean one 1¼, standing down early only the share served. A failed watch loses the way made.' }),
  );

  const paintHandle = () => d.root.classList.toggle('active', voyage.unseen);

  let pinned: number | null = null;
  let hovered: number | null = null;
  let rendered = -1;   // progress the chart was last drawn at
  function showCard(i: number | null) {
    if (i == null) { card.classList.remove('show'); return; }
    const w = ROUTE[i];
    const arr = voyage.arrivals.find((a) => a.i === i);
    const { i: at } = position();
    const status = arr
      ? (i ? `Arrived on watch Nº ${String(arr.shiftNo).padStart(3, '0')} · ${new Date(arr.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}` : 'Departed at the start of the voyage')
      : `${i === at + 1 ? 'Next port' : 'Ahead'} · ${fmtWatches(AT[i] - shown())} away`;
    card.replaceChildren(
      el('div', { class: 'nv-card-kind', textContent: w.kindLabel.toUpperCase() }),
      el('div', { class: 'nv-card-name', textContent: w.name }),
      el('p', { class: 'nv-card-text', textContent: w.text }),
      el('dl', {}, [
        el('dt', { textContent: 'Offers' }), el('dd', { textContent: w.offers }),
        el('dt', { textContent: 'Hazards' }), el('dd', { textContent: w.hazards }),
      ]),
      el('div', { class: `nv-card-status${arr ? ' visited' : ''}`, textContent: status }),
    );
    card.style.left = `${(w.x / CW) * 100}%`;
    card.style.top = `${(w.y / CH) * 100}%`;
    card.classList.toggle('left', w.x > CW * 0.6);
    card.classList.toggle('up', w.y > CH * 0.55);
    card.classList.add('show');
  }

  function render() {
    stage.innerHTML = chartSvg();
    stage.append(card);
    showCard(hovered ?? pinned);
    stage.querySelectorAll<SVGGElement>('.nv-pin').forEach((pin) => {
      const i = Number(pin.dataset.i);
      pin.addEventListener('mouseenter', () => { hovered = i; showCard(i); });
      pin.addEventListener('mouseleave', () => { hovered = null; showCard(pinned); });
      pin.addEventListener('focus', () => showCard(i));
      pin.addEventListener('blur', () => showCard(pinned));
      pin.addEventListener('click', (e) => { e.stopPropagation(); pinned = pinned === i ? null : i; showCard(pinned ?? i); });
    });

    const { i: at, f } = position();
    if (at >= ROUTE.length - 1) {
      legLine.textContent = `ARRIVED AT ${ROUTE[at].name}`;
      legFill.style.width = '100%';
      eta.textContent = 'Voyage complete. The colony is waiting.';
    } else {
      const next = ROUTE[at + 1];
      legLine.textContent = `${ROUTE[at].name} → ${next.name}`;
      legFill.style.width = `${f * 100}%`;
      eta.textContent = `ARRIVAL AT ${next.name} IN ${fmtWatches(AT[at + 1] - shown()).toUpperCase()}`;
    }
    const p = shown();
    total.textContent = `${Math.round((p / TOTAL) * 100)}% · ${fmtNum(Math.round(p * 100) / 100)} / ${TOTAL} watches`;
    rendered = p;

    renderPort();
  }
  /** In port (no shift on, and the last watch filed brought her in): a card about the place. */
  function renderPort() {
    const here = dockedAt();
    port.hidden = here == null;
    if (here == null) { port.replaceChildren(); return; }
    const w = ROUTE[here];
    const arr = voyage.arrivals.find((a) => a.i === here);
    const since = here && arr
      ? `Docked since watch Nº ${String(arr.shiftNo).padStart(3, '0')} · ${new Date(arr.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`
      : 'Moored at the home yards';
    const next = ROUTE[here + 1];
    port.className = `nv-port k-${w.kind}`;
    port.replaceChildren(
      el('div', { class: 'nv-port-head' }, [
        el('span', { class: 'nv-port-badge', textContent: here === ROUTE.length - 1 ? 'JOURNEY’S END' : 'IN PORT' }),
        el('span', { class: 'nv-port-kind', textContent: w.kindLabel.toUpperCase() }),
      ]),
      el('div', { class: 'nv-port-name', textContent: w.name }),
      el('p', { class: 'nv-port-text', textContent: w.text }),
      el('div', { class: 'nv-port-facts' }, [
        el('div', {}, [el('span', { class: 'nv-lbl', textContent: 'OFFERS' }), el('span', { class: 'nv-port-v', textContent: w.offers })]),
        el('div', {}, [el('span', { class: 'nv-lbl', textContent: 'HAZARDS' }), el('span', { class: 'nv-port-v bad', textContent: w.hazards })]),
        el('div', {}, [el('span', { class: 'nv-lbl', textContent: 'NEXT PORT' }), el('span', { class: 'nv-port-v', textContent: next ? `${next.name} · ${fmtWatches(AT[here + 1] - shown())}` : '—' })]),
      ]),
      el('div', { class: 'nv-port-since', textContent: next ? `${since}. Start a shift to set sail.` : since }),
    );
  }
  stage.addEventListener('click', () => { pinned = null; showCard(null); });

  // on watch: the ship creeps along the chart as the shift runs
  window.setInterval(() => {
    if (shiftProgress() !== null && d.isOpen() && Math.abs(shown() - rendered) >= 0.01) render();
  }, 1000);

  bus.on((e) => {
    if (e.type === 'shift' && e.value === 'started' && d.isOpen()) render();
    if (e.type !== 'shift' || e.value !== 'ended') return;
    const s = stats.shifts()[0];
    if (!s || s.shiftNo <= voyage.lastShift) return;
    voyage.lastShift = s.shiftNo;
    voyage.progress = Math.min(TOTAL, voyage.progress + advanceOf(s));
    const before = voyage.arrivals.length;
    if (logArrivals(voyage, s)) {
      sfx.radio();
      for (const arr of voyage.arrivals.slice(before)) bus.emit({ type: 'nav-arrival', source: 'nav', value: { name: ROUTE[arr.i].name, i: arr.i } });
    }
    save();
    paintHandle();
    if (d.isOpen()) render();
  });

  paintHandle();
  render();
  return d.root;
}

const fmtNum = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, ''));
function fmtWatches(n: number): string {
  const v = Math.max(0, n);
  const r = Math.ceil(v * 4 - 1e-6) / 4;
  return `${fmtNum(r)} watch${r === 1 ? '' : 'es'}`;
}
