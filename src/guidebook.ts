import './guidebook.css';
import { sfx } from './sfx';
import { createPageTurner } from './pageturn';
import { MANEUVER_RANK, RANKS, insigniaSvg, titleCase } from './ranks';
import { orders } from './orders';
import { service, stats } from './shift';
import type { Pattern } from './faults';
import { bus, el } from './utils';
import { isEditingLayout } from './layout';
import { portraitSvg } from './crew-portraits';
import { horizonSvg } from './horizon';
import { chapters, locations, type Chapter, type Entry, type Figure, type TracePattern } from './guidebook-content';

/* -------------------------------------------------------------------------- */
/*  Inline markup → HTML                                                      */
/* -------------------------------------------------------------------------- */

function esc(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
}

/**
 * [CONTROL] → control chip, {INSTRUMENT} → instrument chip, *x* → red emphasis.
 * With `locate`, every control/instrument gets a clickable location tag
 * ("right panel › SUBSYSTEMS") so it can be found on the console.
 */
function rich(text: string, locate = false): string {
  const where = (name: string) => {
    const loc = locations[name];
    if (!locate || !loc) return '';
    return `<span class="g-where" role="link" tabindex="0" data-locate="${esc(name)}" title="Show on the console">${esc(loc)}</span>`;
  };
  return esc(text)
    .replace(/\[([^\]]+)\]/g, (_, n: string) => `<span class="g-ctl">${n}</span>${where(n)}`)
    .replace(/\{([^}]+)\}/g, (_, n: string) => `<span class="g-ins">${n}</span>${where(n)}`)
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')
    // this shift's watch orders (orders.ts), filled in and kept current by fillOrders()
    .replace(/%code%/g, '<em class="g-order" data-order="code"></em>')
    .replace(/%coolant%/g, `<span class="g-ctl g-order" data-order="coolant"></span>${locate ? '<span class="g-where" role="link" tabindex="0" data-locate="" data-order-locate="coolant" title="Show on the console">SUBSYSTEMS</span>' : ''}`);
}

/** Write the current watch orders into every placeholder (and point the location tags at the right switch). */
function fillOrders(root: ParentNode) {
  root.querySelectorAll<HTMLElement>('[data-order]').forEach((n) => { n.textContent = n.dataset.order === 'code' ? orders.code() : orders.coolant(); });
  root.querySelectorAll<HTMLElement>('[data-order-locate]').forEach((n) => { n.dataset.locate = orders.coolant(); });
}

/** Mark the rank the operator wears on the ladder (IV-1), and colour in the ones below it. */
function fillRank(root: ParentNode) {
  const mine = service.filedRank();
  root.querySelectorAll<HTMLElement>('.g-rank[data-rank]').forEach((n) => {
    const i = Number(n.dataset.rank);
    n.classList.toggle('mine', i === mine);
    n.classList.toggle('held', i < mine);
    if (i === mine) n.setAttribute('aria-current', 'true'); else n.removeAttribute('aria-current');
  });
}

/** Personal best for a fault, as written into its manual entry. */
function bestLine(p: Pattern): string {
  const solved = stats.faults().filter((f) => f.name === p && f.outcome === 'resolved');
  if (!solved.length) return 'Best: not cleared yet';
  const b = solved.reduce((x, y) => (y.ms < x.ms || (y.ms === x.ms && y.mistakes < x.mistakes) ? y : x));
  const errs = b.mistakes === 0 ? 'no errors' : `${b.mistakes} ${b.mistakes === 1 ? 'error' : 'errors'}`;
  return `Best: ${Math.round(b.ms / 1000)} s, ${errs}${b.memory ? ', from memory' : ''}`;
}
function fillBests(root: ParentNode) {
  root.querySelectorAll<HTMLElement>('[data-best]').forEach((n) => { n.textContent = bestLine(n.dataset.best as Pattern); });
}

/* -------------------------------------------------------------------------- */
/*  Figures                                                                   */
/* -------------------------------------------------------------------------- */

/** Deterministic pseudo-noise so figures look identical on every render. */
function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647 - 0.5;
  };
}

function tracePoints(pattern: TracePattern): string {
  const n = 90;
  const rnd = seeded(pattern.length * 977 + 13);
  const ys: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    let y = 0.5;
    switch (pattern) {
      case 'nominal':
        y = 0.5 + Math.sin(t * 7) * 0.08 + Math.sin(t * 17) * 0.04 + rnd() * 0.05;
        break;
      case 'sawtooth':
        y = 0.25 + ((t * 4) % 1) * 0.5 + rnd() * 0.03;
        break;
      case 'flatline':
        y = t < 0.32 ? 0.5 + Math.sin(t * 30) * 0.06 + rnd() * 0.05 : 0.38;
        break;
      case 'spikes': {
        y = 0.35 + rnd() * 0.04;
        const k = i % 30;
        if (k === 9 || k === 12 || k === 14) y = 0.88 + rnd() * 0.06;
        break;
      }
      case 'growing-oscillation':
        y = 0.5 + Math.sin(t * Math.PI * 9) * (0.03 + t * 0.38) + rnd() * 0.02;
        break;
      case 'slow-drift':
        y = 0.78 - t * 0.6 + Math.sin(t * 22) * 0.03 + rnd() * 0.03;
        break;
      case 'stairs':
        y = 0.2 + Math.floor(t * 5) * 0.14 + rnd() * 0.02;
        break;
    }
    ys.push(Math.max(0.04, Math.min(0.96, y)));
  }
  return ys.map((y, i) => `${((i / (n - 1)) * 240 + 10).toFixed(1)},${(84 - y * 72).toFixed(1)}`).join(' ');
}

function traceFigure(pattern: TracePattern): string {
  const pts = tracePoints(pattern);
  return `
    <div class="g-photo">
      <span class="g-corner tl"></span><span class="g-corner tr"></span>
      <span class="g-corner bl"></span><span class="g-corner br"></span>
      <svg viewBox="0 0 260 96" class="g-trace" aria-hidden="true">
        <rect x="0" y="0" width="260" height="96" rx="4" class="g-trace-bg"/>
        <path class="g-trace-grid" d="M10 24H250 M10 48H250 M10 72H250 M50 6V90 M100 6V90 M150 6V90 M200 6V90"/>
        <polyline class="g-trace-glow" points="${pts}"/>
        <polyline class="g-trace-line" pathLength="1" points="${pts}"/>
      </svg>
    </div>`;
}

/** Engraved-plate style gauge: ink on parchment, red arc hatched. */
function gaugeFigure(label: string, value: number, redline: number, max = 100, below = false): string {
  const cx = 100, cy = 92, r = 70;
  const polar = (v: number, rr: number) => {
    const a = Math.PI + (v / max) * Math.PI;
    return [cx + Math.cos(a) * rr, cy + Math.sin(a) * rr];
  };
  const ticks: string[] = [];
  for (let i = 0; i <= 20; i++) {
    const v = (max * i) / 20;
    const [x1, y1] = polar(v, r);
    const [x2, y2] = polar(v, i % 5 === 0 ? r - 12 : r - 7);
    ticks.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="${i % 5 === 0 ? 'maj' : ''}"/>`);
  }
  const [rx1, ry1] = polar(below ? 0 : redline, r + 6);
  const [rx2, ry2] = polar(below ? redline : max, r + 6);
  const [nx, ny] = polar(value, r - 16);
  const danger = below ? value <= redline : value >= redline;
  return `
    <svg viewBox="0 0 200 116" class="g-gauge ${danger ? 'danger' : ''}" aria-hidden="true">
      <path class="g-gauge-face" d="M${cx - r - 10} ${cy} A ${r + 10} ${r + 10} 0 0 1 ${cx + r + 10} ${cy} Z"/>
      <path class="g-gauge-red" d="M${rx1} ${ry1} A ${r + 6} ${r + 6} 0 0 1 ${rx2} ${ry2}"/>
      <g class="g-gauge-ticks">${ticks.join('')}</g>
      <line class="g-gauge-needle" x1="${cx}" y1="${cy}" x2="${nx}" y2="${ny}"/>
      <circle cx="${cx}" cy="${cy}" r="5" class="g-gauge-hub"/>
      <text x="${cx}" y="${cy + 18}" class="g-gauge-label">${esc(label)}</text>
    </svg>`;
}

function ledsFigure(leds: Extract<Figure, { kind: 'leds' }>['leds']): string {
  const colors = { red: '#c8321f', amber: '#d98a1c', green: '#3f8a4c', blue: '#2f6a9a' };
  const w = leds.length * 60;
  const cells = leds.map((l, i) => {
    const x = 30 + i * 60;
    const rays = l.blink
      ? Array.from({ length: 8 }, (_, k) => {
          const a = (k / 8) * Math.PI * 2;
          return `<line x1="${x + Math.cos(a) * 15}" y1="${30 + Math.sin(a) * 15}" x2="${x + Math.cos(a) * 21}" y2="${30 + Math.sin(a) * 21}"/>`;
        }).join('')
      : '';
    return `
      <g class="g-led ${l.blink ? 'blink-' + l.blink : ''}">
        <g class="g-led-rays">${rays}</g>
        <circle cx="${x}" cy="30" r="10" fill="${colors[l.color]}"/>
        <circle cx="${x - 3}" cy="27" r="3" fill="rgba(255,255,255,.5)"/>
        <text x="${x}" y="58">${esc(l.label)}</text>
      </g>`;
  }).join('');
  return `<svg viewBox="0 0 ${w} 66" class="g-leds" aria-hidden="true">${cells}</svg>`;
}

/** The SIGNAL module in trouble: frequency, strength with its bars, and a dark LOCK lamp. */
function receiverFigure(mhz: string, signal: number): string {
  const bars = Array.from({ length: 10 }, (_, i) => {
    const h = 5 + i * 2.2;
    return `<rect x="${196 + i * 5}" y="${50 - h}" width="3.6" height="${h}" fill="${i < Math.round(signal / 10) ? '#ffb33d' : '#4a3216'}"/>`;
  }).join('');
  return `
    <div class="g-photo">
      <svg viewBox="0 0 260 96" class="g-receiver" aria-hidden="true">
        <rect width="260" height="96" rx="4" fill="#2a3335"/>
        <g fill="#120d08" stroke="#050707"><rect x="10" y="20" width="132" height="38" rx="3"/><rect x="150" y="20" width="100" height="38" rx="3"/></g>
        <g fill="#d5dacf" font-size="8" font-weight="700" letter-spacing="1"><text x="10" y="14">FREQUENCY MHz</text><text x="150" y="14">SIGNAL %</text></g>
        <g fill="#ff6a4a" font-family="'DSEG7 Classic', monospace" font-size="22" font-weight="700"><text x="76" y="47" text-anchor="middle">${esc(mhz)}</text><text x="158" y="47">${String(signal).padStart(2, '0')}</text></g>
        ${bars}
        <circle cx="106" cy="77" r="6" fill="#33260f" stroke="#0a0d0e" stroke-width="1.5"/>
        <text x="118" y="81" fill="#d5dacf" font-size="10" font-weight="700" letter-spacing="1">LOCK</text>
      </svg>
    </div>`;
}

/** The PLANETARY VIEW with the ship caught in a well: her orbit, the burn window, and the ship about to reach it. */
function orbitFigure(): string {
  const cx = 130, cy = 54, rx = 82, ry = 24, r = 36;
  const at = (deg: number) => { const a = (deg * Math.PI) / 180; return `${(cx + rx * Math.cos(a)).toFixed(1)} ${(cy + ry * Math.sin(a)).toFixed(1)}`; };
  const [sx, sy] = at(-52).split(' ');
  return `
    <div class="g-photo">
      <span class="g-corner tl"></span><span class="g-corner tr"></span>
      <span class="g-corner bl"></span><span class="g-corner br"></span>
      <svg viewBox="0 0 260 120" class="g-radar" aria-hidden="true">
        <rect width="260" height="120" rx="4" fill="#0a1a15"/>
        <g transform="rotate(-14 ${cx} ${cy})" fill="none">
          <path d="M${at(180)}A${rx} ${ry} 0 0 1 ${at(0)}" stroke="#ff6a4a" stroke-width="1.4" stroke-dasharray="2 3" opacity="0.7"/>
          <g stroke="#83d7a2"><circle cx="${cx}" cy="${cy}" r="${r}" fill="#17443f"/><ellipse cx="${cx}" cy="${cy}" rx="${r}" ry="11" opacity="0.5"/><ellipse cx="${cx}" cy="${cy}" rx="14" ry="${r}" opacity="0.5"/></g>
          <path d="M${at(0)}A${rx} ${ry} 0 0 1 ${at(180)}" stroke="#ff6a4a" stroke-width="1.6"/>
          <path d="M${at(-28)}A${rx} ${ry} 0 0 1 ${at(28)}" stroke="#ffc44d" stroke-opacity="0.65" stroke-width="6" stroke-linecap="round"/>
          <circle cx="${sx}" cy="${sy}" r="3.6" fill="#fff" stroke="#ff6a4a" stroke-width="1.4"/>
        </g>
        <text x="12" y="16" fill="#ff8a6a" font-size="9" font-weight="700" letter-spacing="1">ALT 63 %</text>
        <text x="250" y="16" text-anchor="end" fill="#ffc44d" font-size="8" font-weight="700" letter-spacing="1">BURN WINDOW</text>
      </svg>
    </div>`;
}

/** Radar screen "photographed" for the manual: rings, sweep wedge, contacts. */
let radarFigs = 0;
function radarFigure(contacts: Extract<Figure, { kind: 'radar' }>['contacts']): string {
  const cx = 130, cy = 60, r = 50;
  const sweep = 30; // degrees, clockwise from north
  // ids of its own: the book holds several radar figures (and measures copies of pages), and a
  // shared gradient id makes a figure fill from another copy's gradient, or from none at all
  const uid = `gr${++radarFigs}`;
  const pt = (deg: number, rr: number) => {
    const a = (deg * Math.PI) / 180;
    return [cx + Math.sin(a) * rr, cy - Math.cos(a) * rr];
  };
  const [sx, sy] = pt(sweep, r);
  const [wx, wy] = pt(sweep - 40, r);
  const blips = contacts.map((c) => {
    const [x, y] = pt(c.angle, c.range * r);
    if (c.hostile) {
      const vx = (cx - x) * 0.35, vy = (cy - y) * 0.35;
      return `<g class="g-radar-hostile" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})">
        <line x1="0" y1="0" x2="${vx.toFixed(1)}" y2="${vy.toFixed(1)}"/>
        <circle r="3.4"/>
        <path d="M-9 -5V-9H-5 M5 -9H9V-5 M9 5V9H5 M-5 9H-9V5"/>
      </g>`;
    }
    return `<circle class="g-radar-blip ${c.lit ? 'lit' : ''}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${c.lit ? 3.2 : 2.2}"/>`;
  }).join('');
  return `
    <div class="g-photo">
      <span class="g-corner tl"></span><span class="g-corner tr"></span>
      <span class="g-corner bl"></span><span class="g-corner br"></span>
      <svg viewBox="0 0 260 120" class="g-radar" aria-hidden="true">
        <defs>
          <radialGradient id="${uid}Glow" cx="50%" cy="50%" r="60%">
            <stop offset="0%" stop-color="#173d2b"/><stop offset="100%" stop-color="#06100c"/>
          </radialGradient>
          <linearGradient id="${uid}Wedge" x1="${wx}" y1="${wy}" x2="${sx}" y2="${sy}" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="rgba(101,242,160,0)"/><stop offset="100%" stop-color="rgba(101,242,160,.35)"/>
          </linearGradient>
        </defs>
        <rect width="260" height="120" rx="4" fill="url(#${uid}Glow)"/>
        <g class="g-radar-grid">
          <circle cx="${cx}" cy="${cy}" r="${r / 3}"/><circle cx="${cx}" cy="${cy}" r="${(2 * r) / 3}"/><circle cx="${cx}" cy="${cy}" r="${r}"/>
          <path d="M${cx - r - 8} ${cy}H${cx + r + 8} M${cx} ${cy - r - 6}V${cy + r + 6}"/>
        </g>
        <path class="g-radar-wedge" d="M${cx} ${cy} L${wx.toFixed(1)} ${wy.toFixed(1)} A ${r} ${r} 0 0 1 ${sx.toFixed(1)} ${sy.toFixed(1)} Z" fill="url(#${uid}Wedge)"/>
        <line class="g-radar-arm" x1="${cx}" y1="${cy}" x2="${sx.toFixed(1)}" y2="${sy.toFixed(1)}"/>
        ${blips}
        <circle cx="${cx}" cy="${cy}" r="2" class="g-radar-center"/>
        <text x="14" y="18" class="g-radar-label">ACTIVE RADAR</text>
        <text x="246" y="18" class="g-radar-label lit" text-anchor="end">CONTACT</text>
        <path class="g-radar-ann" d="M${(pt(38, 0.72 * r)[0] + 6).toFixed(1)} ${(pt(38, 0.72 * r)[1] - 4).toFixed(1)} L222 40"/>
      </svg>
    </div>`;
}

/** Each fault type's entry in the manual, for the clearance table. */
const FAULT_ENTRY: Record<Pattern, { code: string; title: string; id: string }> = {
  sawtooth: { code: 'II-1', title: 'Sawtooth', id: 'trace-sawtooth' },
  flatline: { code: 'II-2', title: 'Flatline', id: 'trace-flatline' },
  drift: { code: 'II-3', title: 'Pressure Bleed', id: 'trace-drift' },
  spikes: { code: 'II-4', title: 'Hull Strike', id: 'trace-spikes' },
  carrier: { code: 'II-6', title: 'Carrier Slip', id: 'carrier-slip' },
  oscillation: { code: 'II-7', title: 'Resonance', id: 'trace-oscillation' },
  overheat: { code: 'II-8', title: 'Core Overheat', id: 'core-overheat' },
  radiation: { code: 'II-9', title: 'Radiation', id: 'radiation' },
  collision: { code: 'II-10', title: 'Collision', id: 'collision' },
  gravity: { code: 'II-11', title: 'Gravity Well', id: 'gravity-well' },
};

/** The other way round: manual entry id → fault type. */
const ENTRY_FAULT: Record<string, Pattern> = Object.fromEntries(Object.entries(FAULT_ENTRY).map(([p, f]) => [f.id, p as Pattern]));

function ranksFigure(): string {
  const rows = RANKS.map((r, i) => {
    const clears = i === MANEUVER_RANK
      ? '<button type="button" class="g-rank-fault" data-entry-goto="takeoff-landing"><span class="g-code">II-5</span> Takeoff &amp; Landing</button>'
      : r.unlocks.length
      ? r.unlocks.map((p) => `<button type="button" class="g-rank-fault" data-entry-goto="${FAULT_ENTRY[p].id}"><span class="g-code">${FAULT_ENTRY[p].code}</span> ${esc(FAULT_ENTRY[p].title)}</button>`).join('')
      : `<span class="g-rank-none">${i === RANKS.length - 1 ? 'the top of the ladder' : 'no new fault'}</span>`;
    // crew, petty officers, officers, command: each has its own colour of patch
    const branch = i < 4 ? 'crew' : i < 7 ? 'petty' : i < RANKS.length - 1 ? 'officer' : 'command';
    return `<li class="g-rank ${branch}" data-rank="${i}">
      <span class="g-rank-ins">${insigniaSvg(i)}</span>
      <span class="g-rank-title">${esc(titleCase(r.title))}</span>
      <span class="g-rank-clears">${clears}</span>
      <span class="g-rank-pts">${r.xp.toLocaleString('en-US')}<i>pts</i></span>
      <span class="g-rank-you">you are here</span>
    </li>`;
  }).join('');
  return `<div class="g-ladder">
    <div class="g-ladder-head"><span>Order of Rank</span></div>
    <ol class="g-ranks">${rows}</ol>
  </div>`;
}

function renderFigure(f: Figure): string {
  let art = '';
  if (f.kind === 'trace') art = traceFigure(f.pattern);
  else if (f.kind === 'gauge') art = gaugeFigure(f.label, f.value, f.redline, f.max, f.below);
  else if (f.kind === 'radar') art = radarFigure(f.contacts);
  else if (f.kind === 'horizon') art = `<div class="g-photo g-horizon-card">${f.views.map((v) => `<span class="g-horizon">${horizonSvg(v.pitch, v.bank)}<b>${esc(v.label)}</b></span>`).join('')}</div>`;
  else if (f.kind === 'receiver') art = receiverFigure(f.mhz, f.signal);
  else if (f.kind === 'orbit') art = orbitFigure();
  else if (f.kind === 'ranks') art = ranksFigure();
  else if (f.kind === 'crew') art = `<div class="g-photo g-crew-card">${[['okafor', 'Opr. Okafor', 'Pilot'], ['holt', 'Capt. Holt', 'Shipmaster'], ['rios', 'Chief Ríos', 'Science Dept.']]
    .map(([id, n, r]) => `<span class="g-crew">${portraitSvg(id as any, 'g-crew-face')}<b>${n}</b><em>${r}</em></span>`).join('')}</div>`;
  else if (f.kind === 'grime') art = `<div class="g-photo g-grime-card">
      <div class="g-grime-panel">
        <span class="g-grime-gauge"><i></i></span>
        <span class="crew-mark scorch g-grime-scorch"></span>
        <span class="crew-mark coffee g-grime-coffee"></span>
        <span class="g-grime-wipe">WIPE</span>
        <span class="g-grime-cursor">➤</span>
        <span class="g-grime-note"><span class="cn-tape"></span>Sorry. Spiked the bus. Reset it. · H.</span>
      </div>
    </div>`;
  else art = ledsFigure(f.leds);
  return `<figure class="g-fig g-fig-${f.kind}">${art}<figcaption>${rich(f.caption)}</figcaption></figure>`;
}


/* -------------------------------------------------------------------------- */
/*  Content → blocks                                                          */
/*  The book has no scrolling: content is cut into small blocks which are     */
/*  then flowed into fixed-size pages (see paginate()).                       */
/* -------------------------------------------------------------------------- */

interface Block {
  html: string;
  cls?: string;
  keep?: boolean;        // keep with the next block (headings)
  entry?: string;        // entry id, for highlight/jump
  flourish?: boolean;    // decorative separator, hidden at page edges
  breakBefore?: boolean; // always start a new page here
}

interface Group {
  tab: string;
  tint: string;
  title: string;
  blocks: Block[];
}

const SEVERITY_LABEL = { advisory: 'ADVISORY', caution: 'CAUTION', critical: 'CRITICAL' } as const;
const KIND_GLYPH = { button: '◉', switch: '⏻', lever: '⇕', knob: '◔', key: '⚿', selector: '☰' } as const;

function entryBlocks(e: Entry): Block[] {
  const sev = e.severity ? `sev-${e.severity}` : '';
  const stamp = e.severity ? `<span class="g-stamp sev-${e.severity}">${SEVERITY_LABEL[e.severity]}</span>` : '';
  const out: Block[] = [
    {
      cls: 'g-entry-head', keep: true, entry: e.id,
      html: `<span class="g-code">${e.code}</span><h3>${esc(e.title)}</h3>${stamp}`,
    },
    { entry: e.id, keep: true, html: `<h4>${e.heading ?? (e.steps ? 'Symptoms' : 'Reading')}</h4>` },
    // One block per item, so a long entry can continue on the next page between items.
    ...e.symptoms.map((s) => ({ entry: e.id, html: `<ul class="g-symptoms"><li>${rich(s, true)}</li></ul>` })),
  ];
  if (e.figure) out.push({ entry: e.id, html: renderFigure(e.figure) });
  const steps = (list: string[]) => list.forEach((s, i) => out.push({
    entry: e.id, cls: sev,
    // the step counter carries on across blocks (and pages)
    html: `<ol class="g-steps" style="counter-reset: step ${i}"><li>${rich(s, true)}</li></ol>`,
  }));
  const never = (text: string) => out.push({ entry: e.id, cls: 'g-never', html: `<span class="g-never-mark">✕</span><span>${rich(text, true)}</span>` });
  if (e.steps?.length) {
    out.push({ entry: e.id, keep: true, html: '<h4>Procedure</h4>' });
    steps(e.steps);
  }
  e.procedures?.forEach((p, i) => {
    out.push({ entry: e.id, keep: true, breakBefore: i > 0, html: `<h4 data-proc="${p.id}">Procedure: ${esc(p.title)}</h4>` });
    steps(p.steps);
    if (p.never) never(p.never);
  });
  if (e.never) never(e.never);
  if (e.note) out.push({ entry: e.id, cls: 'g-note', html: rich(e.note, true) });
  // the operator's personal best, pencilled under the entry
  const p = ENTRY_FAULT[e.id];
  if (p) out.push({ entry: e.id, cls: 'g-best', html: `<span data-best="${p}">${esc(bestLine(p))}</span>` });
  return out;
}

function chapterGroup(c: Chapter): Group {
  const blocks: Block[] = [
    {
      cls: 'g-chapter-head', keep: true,
      html: `<span class="g-chapter-num" style="--tint:${c.tint}">Chapter ${c.numeral}</span>
             <h2>${esc(c.title)}</h2><div class="g-rule"><span></span>✦<span></span></div>`,
    },
    { cls: 'g-intro', html: rich(c.intro) },
  ];
  if (c.entries?.length) {
    const rows = c.entries.map((e) => `
      <li><button type="button" class="g-toc-row g-sum-row" data-entry-goto="${e.id}">
        <span class="g-sum-code">${e.code}</span>
        <span class="g-toc-title">${esc(e.title)}</span>
        ${e.severity ? `<span class="g-sum-sev sev-${e.severity}" title="${SEVERITY_LABEL[e.severity]}"></span>` : ''}
        <span class="g-toc-dots"></span>
        <span class="g-toc-page" data-entry-page="${e.id}">·</span>
      </button></li>`).join('');
    blocks.push({ cls: 'g-summary', html: `<h4>In this chapter</h4><ol class="g-toc g-sum">${rows}</ol>` });
  }
  c.entries?.forEach((e, i) => {
    const eb = entryBlocks(e);
    // Each entry opens a fresh page; it may run on over several pages, but
    // never shares one with another entry (the next one breaks again).
    if (c.pagePerEntry) eb[0].breakBefore = true;
    else if (i > 0) blocks.push({ cls: 'g-flourish', flourish: true, html: '❦' });
    blocks.push(...eb);
  });
  c.glossary?.forEach((g) => blocks.push({
    cls: 'g-gl-row',
    html: `<div class="g-gl-name"><span class="g-gl-glyph" title="${g.kind}">${KIND_GLYPH[g.kind]}</span><span class="g-ctl">${esc(g.name)}</span></div>
           <div>${rich(g.text)}${locations[g.name] ? `<div class="g-gl-where" data-name="${esc(g.name)}">${esc(locations[g.name])}</div>` : ''}</div>`,
  }));
  return { tab: c.tab, tint: c.tint, title: `${c.numeral}. ${c.title}`, blocks };
}

function contentsGroup(): Group {
  // one block per row, so the list can run on from the title page
  const rows = chapters.map((c, i) => `
    <li><button type="button" class="g-toc-row" data-goto="${i + 1}">
      <span class="g-toc-num">${c.numeral}.</span>
      <span class="g-toc-title">${esc(c.title)}</span>
      <span class="g-toc-dots"></span>
      <span class="g-toc-page" data-group="${i + 1}">·</span>
    </button></li>`);
  return {
    tab: 'INDEX', tint: '#5a4630', title: 'Contents',
    blocks: [
      {
        cls: 'g-title-plate',
        html: `<div class="g-plate-ornament">◈</div>
               <div class="g-plate-kicker">ATLAS-VII Command Console</div>
               <h1>Operator's Manual</h1>
               <div class="g-plate-rev">Revision VII · Restricted Distribution</div>`,
      },
      {
        cls: 'g-orders',
        html: `<div class="g-orders-head">WATCH ORDERS<span>change every shift</span></div>
          <div class="g-orders-row"><span>Relink code (II-2)</span><span class="g-toc-dots"></span><em data-order="code"></em></div>
          <div class="g-orders-row"><span>Core coolant loop (II-8)</span><span class="g-toc-dots"></span><em data-order="coolant"></em></div>`,
      },
      { keep: true, html: '<h4>Contents</h4>' },
      ...rows.map((row, i) => ({ html: `<ol class="g-toc${i < rows.length - 1 ? ' g-toc-part' : ''}">${row}</ol>` })),
      { keep: true, html: '<h4>How to read this manual</h4>' },
      {
        html: `<div class="g-legend">
            <div class="g-legend-row"><span class="g-ctl">MAIN</span><span>A control you operate: button, lever, switch or knob.</span></div>
            <div class="g-legend-row"><span class="g-ins">CORE TEMP</span><span>An instrument you read: gauge, display or lamp.</span></div>
            <div class="g-legend-row stamps">
              <span class="g-stamp sev-advisory">ADVISORY</span>
              <span class="g-stamp sev-caution">CAUTION</span>
              <span class="g-stamp sev-critical">CRITICAL</span>
            </div>
            <p class="g-legend-note">Critical procedures must begin <em>immediately</em>. Cautions allow a moment to confirm the reading first.</p>
          </div>`,
      },
      {
        html: `<h4>Finding a control</h4>
          <p class="g-legend-note">Every control in a procedure names the console section it sits in, as <span class="g-ctl">MAIN</span><span class="g-where">THROTTLES</span>. Click the name and the book steps aside to show you where it is.</p>`,
      },
      { cls: 'g-note', html: 'Drag a page corner to turn it, or use the wheel. If you are reading this mid-alarm, you are already late!' },
    ],
  };
}


/* -------------------------------------------------------------------------- */
/*  Component                                                                 */
/* -------------------------------------------------------------------------- */

export interface Guidebook {
  root: HTMLElement;
  /** Open the manual, at an entry if given; `part` (a selector) picks the page of it that holds that part. */
  open(entryId?: string, part?: string): void;
  close(): void;
  toggle(): void;
  isOpen(): boolean;
}

export function createGuidebook(): Guidebook {
  const groups: Group[] = [contentsGroup(), ...chapters.map(chapterGroup)];

  /* Build every block's DOM once; pagination just moves these nodes around. */
  const groupNodes = groups.map((g, gi) => g.blocks.map((b) => {
    const node = el('div', { class: `g-blk ${b.cls ?? ''}` });
    node.innerHTML = b.html;
    if (b.keep) node.dataset.keep = '1';
    if (b.entry) node.dataset.entry = b.entry;
    if (b.flourish) node.dataset.flourish = '1';
    if (b.breakBefore) node.dataset.break = '1';
    node.dataset.group = String(gi);
    return node;
  }));
  // live text: this shift's watch orders and the operator's personal bests
  const allNodes = groupNodes.flat();
  const refreshLive = () => allNodes.forEach((n) => { fillOrders(n); fillBests(n); fillRank(n); });
  refreshLive();
  bus.on((e) => { if (e.type === 'orders' || e.type === 'stats' || e.type === 'rank-filed') refreshLive(); });

  /* ---- static structure ----------------------------------------------- */
  const root = el('aside', { class: 'guide-drawer', ariaLabel: "Operator's manual" } as any);
  root.setAttribute('aria-hidden', 'true');
  const tray = el('div', { class: 'guide-tray' });
  const book = el('div', { class: 'guide-book' });
  const rings = el('div', { class: 'guide-rings', ariaHidden: 'true' } as any);
  for (let i = 0; i < 5; i++) rings.append(el('span', { class: 'guide-ring' }));

  const stack = el('div', { class: 'guide-stack' });
  // the page curl; `pages`/`current` are declared below and read only once a turn starts
  const turner = createPageTurner({
    stack,
    count: () => pages.length,
    sheet: (i) => pages[i].sheet,
    current: () => current,
    commit: (i) => { current = i; showOnly(i); },
  });
  const [underShade] = turner.layers;
  const goto = (i: number, after?: () => void) => turner.goto(i, after);
  const cancelTurn = () => turner.cancel();

  const makeSheet = (title: string) => {
    const sheet = el('div', { class: 'guide-sheet' });
    const running = el('div', { class: 'guide-running' });
    running.innerHTML = `<span>ATLAS-VII · Operator's Manual</span><span>${esc(title)}</span>`;
    const body = el('div', { class: 'guide-body' });
    const foot = el('div', { class: 'guide-foot' });
    sheet.append(running, body, foot);
    return { sheet, body, foot };
  };
  const measure = makeSheet('Measure'); // real title: header height must match the pages
  measure.foot.textContent = '— 0 —'; // same for the footer
  measure.sheet.classList.add('measure');

  const prevBtn = el('button', { class: 'guide-nav prev', type: 'button', ariaLabel: 'Previous page', textContent: '‹' } as any);
  const nextBtn = el('button', { class: 'guide-nav next', type: 'button', ariaLabel: 'Next page', textContent: '›' } as any);
  stack.append(measure.sheet, ...turner.layers, prevBtn, nextBtn);
  prevBtn.addEventListener('click', () => goto(current - 1));
  nextBtn.addEventListener('click', () => goto(current + 1));

  const tabs = el('nav', { class: 'guide-tabs' });
  const tabEls = groups.map((g, gi) => {
    const t = el('button', { class: 'guide-tab', type: 'button' });
    t.style.setProperty('--tint', g.tint);
    t.append(el('span', { textContent: g.tab }));
    t.addEventListener('click', () => goto(groupStart[gi]));
    tabs.append(t);
    return t;
  });

  // Shrink the tab column to fit the book's height (more chapters, short screens).
  const fitTabs = () => {
    const avail = tabs.clientHeight;
    if (!avail) return;
    tabs.style.setProperty('--tab-s', '1');
    const natural = tabs.scrollHeight;
    tabs.style.setProperty('--tab-s', String(natural > avail ? Math.max(0.5, (avail / natural) * 0.98) : 1));
  };
  new ResizeObserver(fitTabs).observe(tabs);
  document.fonts?.ready.then(fitTabs);

  book.append(rings, stack, tabs);
  tray.append(book);

  const handle = el('button', { class: 'guide-handle', type: 'button', ariaLabel: "Toggle operator's manual (M)" } as any);
  handle.append(
    el('span', { class: 'guide-handle-label', textContent: 'MANUAL' }),
    el('span', { class: 'guide-handle-key', textContent: 'M' }),
  );
  root.append(tray, handle);

  groupNodes[0].forEach((n) => n.querySelectorAll<HTMLButtonElement>('[data-goto]').forEach((b) =>
    b.addEventListener('click', () => goto(groupStart[Number(b.dataset.goto)])),
  ));
  // Location hints: close the book and spotlight the control on the console.
  groupNodes.flat().forEach((n) => n.querySelectorAll<HTMLElement>('[data-locate]').forEach((a) => {
    const go = (ev: Event) => {
      ev.preventDefault();
      ev.stopPropagation();
      bus.emit({ type: 'locate', source: a.dataset.locate!, value: a.textContent ?? '' });
    };
    a.addEventListener('click', go);
    a.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') go(ev); });
  }));
  groupNodes.flat().forEach((n) => n.querySelectorAll<HTMLButtonElement>('[data-entry-goto]').forEach((b) =>
    b.addEventListener('click', () => jumpToEntry(b.dataset.entryGoto!)),
  ));
  const entryPage = (id: string) => pages.findIndex((p) => p.sheet.querySelector(`.g-blk[data-entry="${id}"]`));
  function jumpToEntry(id: string, part?: string) {
    const at = part ? pages.findIndex((p) => p.sheet.querySelector(`.g-blk[data-entry="${id}"] ${part}, .g-blk[data-entry="${id}"]${part}`)) : -1;
    const pi = at >= 0 ? at : entryPage(id);
    if (pi >= 0) goto(pi, () => highlight(id));
  }

  /* ---- pagination ------------------------------------------------------ */
  let pages: { sheet: HTMLElement; group: number }[] = [];
  let groupStart: number[] = groups.map(() => 0);
  let current = 0;
  let lastSize = '';

  const overflowing = () => measure.body.scrollHeight > measure.body.clientHeight + 1;

  function paginate() {
    const size = `${stack.clientWidth}x${stack.clientHeight}`;
    if (!stack.clientWidth || !stack.clientHeight || size === lastSize) return;
    lastSize = size;
    cancelTurn();
    // Remember which block the reader was looking at.
    const anchor = pages[current]?.sheet.querySelector<HTMLElement>('.g-blk:not([data-flourish])');

    const layout: { group: number; nodes: HTMLElement[] }[] = [];
    groupNodes.forEach((nodes, gi) => {
      let cur: HTMLElement[] = [];
      const flush = (list: HTMLElement[]) => { if (list.length) layout.push({ group: gi, nodes: list }); };
      measure.body.replaceChildren();
      for (let k = 0; k < nodes.length; k++) {
        const node = nodes[k];
        node.style.display = '';
        if (node.dataset.break && cur.length) {
          flush(cur);
          cur = [];
          measure.body.replaceChildren();
        }
        measure.body.append(node);
        if (!overflowing()) { cur.push(node); continue; }
        node.remove();
        if (!cur.length) {            // a single block taller than a page
          flush([node]);
          measure.body.replaceChildren();
          continue;
        }
        // Headings never end a page: carry them over with the block that follows.
        const carry: HTMLElement[] = [];
        while (cur.length > 1 && cur[cur.length - 1].dataset.keep) carry.unshift(cur.pop()!);
        flush(cur);
        cur = [...carry, node];
        measure.body.replaceChildren(...cur);
        if (overflowing()) { flush(cur); cur = []; measure.body.replaceChildren(); }
      }
      flush(cur);
    });
    measure.body.replaceChildren();

    pages.forEach((p) => p.sheet.remove());
    pages = layout.map((pg, i) => {
      const s = makeSheet(groups[pg.group].title);
      // Ornaments look odd at the top or bottom of a page.
      pg.nodes.forEach((n, j) => {
        if (n.dataset.flourish && (j === 0 || j === pg.nodes.length - 1)) n.style.display = 'none';
      });
      s.body.append(...pg.nodes);
      // An entry carried over from the previous page says so in the running head.
      const first = pg.nodes[0];
      if (first?.dataset.entry && !first.classList.contains('g-entry-head')) {
        const code = groupNodes[pg.group].find((n) => n.dataset.entry === first.dataset.entry)?.querySelector('.g-code')?.textContent;
        if (code) s.sheet.querySelector('.guide-running span:last-child')!.textContent += ` · ${code} cont.`;
      }
      s.foot.textContent = `— ${i + 1} —`;
      s.sheet.classList.toggle('oversize', pg.nodes.length === 1 && s.body.scrollHeight > s.body.clientHeight);
      stack.insertBefore(s.sheet, underShade);
      return { sheet: s.sheet, group: pg.group };
    });
    groupStart = groups.map((_, gi) => pages.findIndex((p) => p.group === gi));
    stack.querySelectorAll<HTMLElement>('.g-toc-page[data-group]').forEach((t) => {
      t.textContent = String(groupStart[Number(t.dataset.group)] + 1);
    });
    stack.querySelectorAll<HTMLElement>('.g-toc-page[data-entry-page]').forEach((t) => {
      t.textContent = String(entryPage(t.dataset.entryPage!) + 1);
    });
    const anchorPage = anchor ? pages.findIndex((p) => p.sheet.contains(anchor)) : -1;
    current = Math.max(0, Math.min(pages.length - 1, anchorPage >= 0 ? anchorPage : current));
    showOnly(current);
  }

  function showOnly(i: number) {
    pages.forEach((p, j) => {
      p.sheet.style.display = j === i ? '' : 'none';
      p.sheet.style.clipPath = '';
      p.sheet.style.zIndex = '';
    });
    prevBtn.disabled = i === 0;
    nextBtn.disabled = i === pages.length - 1;
    const g = pages[i]?.group ?? 0;
    tabEls.forEach((t, gi) => t.classList.toggle('active', gi === g));
  }

  new ResizeObserver(() => paginate()).observe(stack);
  // Manual text size changed in settings: reflow every page.
  bus.on((e) => {
    if (e.type === 'guide-text') { lastSize = ''; paginate(); }
  });
  void document.fonts?.ready.then(() => { lastSize = ''; paginate(); });

  /* ---- entry highlight -------------------------------------------------- */
  const highlight = (entryId: string) => {
    const nodes = [...stack.querySelectorAll<HTMLElement>(`.g-blk[data-entry="${entryId}"]`)];
    nodes.forEach((n, i) => {
      n.classList.remove('flagged');
      void n.offsetWidth;
      n.style.setProperty('--flag-delay', `${i * 90}ms`);
      n.classList.add('flagged');
    });
  };

  /* ---- open / close ------------------------------------------------------ */
  let opened = false;
  let settleTimer: number | undefined;

  const setOpen = (v: boolean) => {
    if (v && isEditingLayout()) return;   // edit mode: the manual stays put away
    if (v === opened) return;
    opened = v;
    root.classList.toggle('open', v);
    root.setAttribute('aria-hidden', String(!v));
    document.body.classList.toggle('manual-open', v);   // radio calls move to the right, off the book
    book.classList.remove('jostle-in', 'jostle-out');
    void book.offsetWidth;
    book.classList.add(v ? 'jostle-in' : 'jostle-out');
    sfx.slide(v);
    window.clearTimeout(settleTimer);
    settleTimer = window.setTimeout(() => sfx.clunk(), v ? 430 : 300);
    if (!v) cancelTurn();
    bus.emit({ type: 'guidebook', source: 'guidebook', value: v });
  };

  handle.addEventListener('click', () => setOpen(!opened));

  window.addEventListener('keydown', (e) => {
    const typing = (e.target as HTMLElement)?.closest?.('input, textarea, [contenteditable]');
    if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'm' || e.key === 'M') setOpen(!opened);
    else if (e.key === 'Escape' && opened) setOpen(false);
    else if (opened && (e.key === '[' || e.key === 'PageUp')) goto(current - 1);
    else if (opened && (e.key === ']' || e.key === 'PageDown')) goto(current + 1);
  });

  return {
    root,
    open(entryId?: string, part?: string) {
      setOpen(true);
      if (!entryId) return;
      paginate();
      jumpToEntry(entryId, part);
    },
    close: () => setOpen(false),
    toggle: () => setOpen(!opened),
    isOpen: () => opened,
  };
}
