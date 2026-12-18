import './guidebook.css';
import { sfx } from './sfx';
import { bus, el } from './utils';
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
    .replace(/\*([^*]+)\*/g, '<em>$1</em>');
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
function gaugeFigure(label: string, value: number, redline: number, max = 100): string {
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
  const [rx1, ry1] = polar(redline, r + 6);
  const [rx2, ry2] = polar(max, r + 6);
  const [nx, ny] = polar(value, r - 16);
  const danger = value >= redline;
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

/** Radar screen "photographed" for the manual: rings, sweep wedge, contacts. */
function radarFigure(contacts: Extract<Figure, { kind: 'radar' }>['contacts']): string {
  const cx = 130, cy = 60, r = 50;
  const sweep = 30; // degrees, clockwise from north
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
          <radialGradient id="gRadarGlow" cx="50%" cy="50%" r="60%">
            <stop offset="0%" stop-color="#173d2b"/><stop offset="100%" stop-color="#06100c"/>
          </radialGradient>
          <linearGradient id="gRadarWedge" x1="${wx}" y1="${wy}" x2="${sx}" y2="${sy}" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="rgba(101,242,160,0)"/><stop offset="100%" stop-color="rgba(101,242,160,.35)"/>
          </linearGradient>
        </defs>
        <rect width="260" height="120" rx="4" fill="url(#gRadarGlow)"/>
        <g class="g-radar-grid">
          <circle cx="${cx}" cy="${cy}" r="${r / 3}"/><circle cx="${cx}" cy="${cy}" r="${(2 * r) / 3}"/><circle cx="${cx}" cy="${cy}" r="${r}"/>
          <path d="M${cx - r - 8} ${cy}H${cx + r + 8} M${cx} ${cy - r - 6}V${cy + r + 6}"/>
        </g>
        <path class="g-radar-wedge" d="M${cx} ${cy} L${wx.toFixed(1)} ${wy.toFixed(1)} A ${r} ${r} 0 0 1 ${sx.toFixed(1)} ${sy.toFixed(1)} Z" fill="url(#gRadarWedge)"/>
        <line class="g-radar-arm" x1="${cx}" y1="${cy}" x2="${sx.toFixed(1)}" y2="${sy.toFixed(1)}"/>
        ${blips}
        <circle cx="${cx}" cy="${cy}" r="2" class="g-radar-center"/>
        <text x="14" y="18" class="g-radar-label">ACTIVE RADAR</text>
        <text x="246" y="18" class="g-radar-label lit" text-anchor="end">CONTACT</text>
        <path class="g-radar-ann" d="M${(pt(38, 0.72 * r)[0] + 6).toFixed(1)} ${(pt(38, 0.72 * r)[1] - 4).toFixed(1)} L222 40"/>
      </svg>
    </div>`;
}

function renderFigure(f: Figure): string {
  let art = '';
  if (f.kind === 'trace') art = traceFigure(f.pattern);
  else if (f.kind === 'gauge') art = gaugeFigure(f.label, f.value, f.redline, f.max);
  else if (f.kind === 'radar') art = radarFigure(f.contacts);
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
    { entry: e.id, keep: true, html: `<h4>${e.steps ? 'Symptoms' : 'Reading'}</h4>` },
    // One block per item, so a long entry can continue on the next page between items.
    ...e.symptoms.map((s) => ({ entry: e.id, html: `<ul class="g-symptoms"><li>${rich(s, true)}</li></ul>` })),
  ];
  if (e.figure) out.push({ entry: e.id, html: renderFigure(e.figure) });
  if (e.steps?.length) {
    out.push({ entry: e.id, keep: true, html: '<h4>Procedure</h4>' });
    e.steps.forEach((s, i) => out.push({
      entry: e.id, cls: sev,
      // the step counter carries on across blocks (and pages)
      html: `<ol class="g-steps" style="counter-reset: step ${i}"><li>${rich(s, true)}</li></ol>`,
    }));
  }
  if (e.never) out.push({ entry: e.id, cls: 'g-never', html: `<span class="g-never-mark">✕</span><span>${rich(e.never, true)}</span>` });
  if (e.note) out.push({ entry: e.id, cls: 'g-note', html: rich(e.note, true) });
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
  const rows = chapters.map((c, i) => `
    <li><button type="button" class="g-toc-row" data-goto="${i + 1}">
      <span class="g-toc-num">${c.numeral}.</span>
      <span class="g-toc-title">${esc(c.title)}</span>
      <span class="g-toc-dots"></span>
      <span class="g-toc-page" data-group="${i + 1}">·</span>
    </button></li>`).join('');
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
      { html: `<h4>Contents</h4><ol class="g-toc">${rows}</ol>` },
      {
        html: `<h4>How to read this manual</h4>
          <div class="g-legend">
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
/*  Page-fold geometry                                                        */
/*  A page corner C is pulled to point P. The fold line is the perpendicular  */
/*  bisector of C–P. The part of the page on C's side is lifted and mirrored  */
/*  across the fold (showing the paper's back); the page beneath shows there. */
/* -------------------------------------------------------------------------- */

type Pt = { x: number; y: number };

/** Sutherland–Hodgman: keep the part of `poly` where f(p) >= 0. */
function clipHalf(poly: Pt[], f: (p: Pt) => number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const fa = f(a);
    const fb = f(b);
    if (fa >= 0) out.push(a);
    if ((fa >= 0) !== (fb >= 0)) {
      const t = fa / (fa - fb);
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  return out;
}

const polyCss = (p: Pt[]) =>
  p.length < 3 ? 'polygon(0 0, 0 0, 0 0)' : `polygon(${p.map((q) => `${q.x.toFixed(2)}px ${q.y.toFixed(2)}px`).join(',')})`;

/** A linear-gradient whose axis is the fold normal; offsets are px from the fold line. */
function foldGradient(W: number, H: number, M: Pt, n: Pt, stops: [number, string][]): string {
  const theta = Math.atan2(n.x, -n.y);
  const L = Math.abs(W * Math.sin(theta)) + Math.abs(H * Math.cos(theta));
  const s0 = (M.x - W / 2) * n.x + (M.y - H / 2) * n.y + L / 2;
  return `linear-gradient(${theta}rad, ${stops.map(([o, c]) => `${c} ${(s0 + o).toFixed(1)}px`).join(', ')})`;
}

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/* -------------------------------------------------------------------------- */
/*  Component                                                                 */
/* -------------------------------------------------------------------------- */

export interface Guidebook {
  root: HTMLElement;
  open(entryId?: string): void;
  close(): void;
  toggle(): void;
  isOpen(): boolean;
}

interface Turn {
  dir: 1 | -1;
  to: number;
  front: HTMLElement;   // the leaf that moves
  under: HTMLElement;   // the page revealed beneath it
  cy: number;           // y of the corner being pulled (0 = top, H = bottom)
  P: Pt;
  mode: 'peek' | 'drag' | 'anim';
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

  /* ---- static structure ----------------------------------------------- */
  const root = el('aside', { class: 'guide-drawer', ariaLabel: "Operator's manual" } as any);
  root.setAttribute('aria-hidden', 'true');
  const tray = el('div', { class: 'guide-tray' });
  const book = el('div', { class: 'guide-book' });
  const rings = el('div', { class: 'guide-rings', ariaHidden: 'true' } as any);
  for (let i = 0; i < 5; i++) rings.append(el('span', { class: 'guide-ring' }));

  const stack = el('div', { class: 'guide-stack' });
  const underShade = el('div', { class: 'guide-under-shade' });
  const backWrap = el('div', { class: 'guide-back-wrap' });
  const back = el('div', { class: 'guide-back' });
  const backShade = el('div', { class: 'guide-back-shade' });
  back.append(backShade);
  backWrap.append(back);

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
  stack.append(measure.sheet, underShade, backWrap, prevBtn, nextBtn);

  const tabs = el('nav', { class: 'guide-tabs' });
  const tabEls = groups.map((g, gi) => {
    const t = el('button', { class: 'guide-tab', type: 'button' });
    t.style.setProperty('--tint', g.tint);
    t.append(el('span', { textContent: g.tab }));
    t.addEventListener('click', () => goto(groupStart[gi]));
    tabs.append(t);
    return t;
  });

  book.append(rings, stack, tabs);
  tray.append(book);

  const handle = el('button', { class: 'guide-handle', type: 'button', ariaLabel: "Toggle operator's manual (M)" } as any);
  handle.append(
    el('span', { class: 'guide-handle-icon', innerHTML: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6.5C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5z"/><path d="M12 6.5v13"/></svg>' }),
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
  function jumpToEntry(id: string) {
    const pi = entryPage(id);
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
    underShade.style.display = 'none';
    backWrap.style.display = 'none';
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

  /* ---- page turning ---------------------------------------------------- */
  let turn: Turn | null = null;
  let raf = 0;
  let pendingAfter: (() => void) | undefined;

  const dims = () => ({ W: stack.clientWidth, H: stack.clientHeight });
  /** P for progress 0 (current page flat) and 1 (target page flat). */
  const restP = (t: Turn, s: 0 | 1): Pt => {
    const { W } = dims();
    const flat = (t.dir === 1) === (s === 0); // front leaf lying flat on the right
    return { x: flat ? W : -W, y: t.cy };
  };
  const progress = (t: Turn) => {
    const { W } = dims();
    return t.dir === 1 ? (W - t.P.x) / (2 * W) : (t.P.x + W) / (2 * W);
  };

  function render() {
    if (!turn) return;
    const { W, H } = dims();
    const C = { x: W, y: turn.cy };
    const P = turn.P;
    // The leaf is bound at the spine: the corner can't travel further than
    // the page width from its spine point, nor the diagonal from the other one.
    const B1 = { x: 0, y: turn.cy };
    const B2 = { x: 0, y: turn.cy === 0 ? H : 0 };
    const D = Math.hypot(W, H);
    for (const [B, r] of [[B1, W], [B2, D]] as [Pt, number][]) {
      const d = Math.hypot(P.x - B.x, P.y - B.y);
      if (d > r) { P.x = B.x + ((P.x - B.x) * r) / d; P.y = B.y + ((P.y - B.y) * r) / d; }
    }

    const dx = C.x - P.x;
    const dy = C.y - P.y;
    const len = Math.hypot(dx, dy);
    if (len < 0.5) {
      turn.front.style.clipPath = '';
      underShade.style.display = 'none';
      backWrap.style.display = 'none';
      return;
    }
    const n = { x: dx / len, y: dy / len };
    const M = { x: (C.x + P.x) / 2, y: (C.y + P.y) / 2 };
    const side = (p: Pt) => (p.x - M.x) * n.x + (p.y - M.y) * n.y;
    const rect = [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }];
    const frontPoly = clipHalf(rect, (p) => -side(p));
    const flapPoly = clipHalf(rect, side);

    turn.front.style.clipPath = polyCss(frontPoly);
    underShade.style.display = 'block';
    backWrap.style.display = 'block';
    underShade.style.clipPath = polyCss(flapPoly);
    back.style.clipPath = polyCss(flapPoly);

    // Reflection across the fold line: X' = X - 2((X - M)·n) n
    const md = M.x * n.x + M.y * n.y;
    back.style.transform = `matrix(${1 - 2 * n.x * n.x}, ${-2 * n.x * n.y}, ${-2 * n.x * n.y}, ${1 - 2 * n.y * n.y}, ${2 * md * n.x}, ${2 * md * n.y})`;

    // Shadows fade in as the leaf lifts and out as it lands.
    const lift = Math.min(1, len / 60, (2 * W - len) / 60 + 0.15);
    const k = Math.max(0, lift);
    underShade.style.background = foldGradient(W, H, M, n, [
      [0, `rgba(35, 18, 4, ${0.5 * k})`],
      [10, `rgba(35, 18, 4, ${0.28 * k})`],
      [Math.min(70, len / 2 + 10), 'rgba(35, 18, 4, 0)'],
    ]);
    backShade.style.background = foldGradient(W, H, M, n, [
      [0, `rgba(70, 40, 10, ${0.35 * k})`],
      [6, `rgba(255, 248, 225, ${0.35 * k})`],
      [Math.max(30, len * 0.35), 'rgba(255, 248, 225, 0)'],
      [Math.max(60, len / 2), `rgba(70, 40, 10, ${0.18 * k})`],
    ]);
    backWrap.style.filter = `drop-shadow(${(-4 * k).toFixed(1)}px 2px ${(10 * k).toFixed(1)}px rgba(25, 12, 2, ${0.45 * k}))`;
  }

  function beginTurn(dir: 1 | -1, to: number, cy: number, mode: Turn['mode']): Turn {
    const from = current;
    const front = pages[dir === 1 ? from : to].sheet;
    const under = pages[dir === 1 ? to : from].sheet;
    pages.forEach((p) => { p.sheet.style.display = 'none'; });
    under.style.display = '';
    under.style.zIndex = '1';
    front.style.display = '';
    front.style.zIndex = '3';
    turn = { dir, to, front, under, cy, P: { x: 0, y: cy }, mode };
    turn.P = restP(turn, 0);
    render();
    return turn;
  }

  function endTurn(completed: boolean) {
    if (!turn) return;
    const done = turn;
    turn = null;
    cancelAnimationFrame(raf);
    if (completed) current = done.to;
    showOnly(current);
    const cb = pendingAfter;
    pendingAfter = undefined;
    if (completed) cb?.();
  }

  function cancelTurn() {
    if (turn) endTurn(false);
  }

  /** Tween the corner to `to`, arcing it upwards like a hand lifting the page. */
  function tween(to: Pt, ms: number, done: () => void) {
    if (!turn) return;
    cancelAnimationFrame(raf);
    const t = turn;
    const from = { ...t.P };
    const { W, H } = dims();
    const arc = H * 0.09 * Math.min(1, Math.abs(to.x - from.x) / (2 * W)) * (t.cy === 0 ? 1 : -1);
    const t0 = performance.now();
    const frame = (now: number) => {
      if (turn !== t) return;
      const p = Math.min(1, (now - t0) / ms);
      const e = easeInOut(p);
      t.P = { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e + Math.sin(Math.PI * e) * arc };
      render();
      if (p < 1) raf = requestAnimationFrame(frame);
      else done();
    };
    raf = requestAnimationFrame(frame);
  }

  function goto(i: number, after?: () => void) {
    i = Math.max(0, Math.min(pages.length - 1, i));
    if (turn?.mode === 'anim' || turn?.mode === 'drag') return;
    cancelTurn();
    if (i === current) { after?.(); return; }
    const t = beginTurn(i > current ? 1 : -1, i, dims().H, 'anim');
    pendingAfter = after;
    sfx.page();
    tween(restP(t, 1), 430, () => endTurn(true));
  }

  prevBtn.addEventListener('click', () => goto(current - 1));
  nextBtn.addEventListener('click', () => goto(current + 1));

  /* ---- corner peek + drag to turn -------------------------------------- */
  const local = (e: PointerEvent | WheelEvent): Pt => {
    const r = stack.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const CORNER = 72;
  const inCorner = (p: Pt) => {
    const { W, H } = dims();
    return p.x > W - CORNER && p.x <= W && p.y > H - CORNER && p.y <= H;
  };

  let peekTarget: Pt = { x: 0, y: 0 };
  const peekLoop = () => {
    if (!turn || turn.mode !== 'peek') return;
    turn.P.x += (peekTarget.x - turn.P.x) * 0.2;
    turn.P.y += (peekTarget.y - turn.P.y) * 0.2;
    render();
    raf = requestAnimationFrame(peekLoop);
  };
  const setPeekTarget = (p: Pt) => {
    const { W, H } = dims();
    peekTarget = { x: Math.max(W - 120, Math.min(W - 26, p.x - 8)), y: Math.max(H - 110, Math.min(H - 18, p.y - 8)) };
  };
  const endPeek = () => {
    if (turn?.mode !== 'peek') return;
    const t = turn;
    t.mode = 'anim';
    tween(restP(t, 0), 160, () => endTurn(false));
  };

  let drag: null | {
    sx: number; sy: number; id: number; started: boolean; base: Pt;
    vx: number; lx: number; lt: number;
  } = null;

  stack.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || turn?.mode === 'anim') return;
    if ((e.target as HTMLElement).closest('.guide-nav')) return;
    drag = { sx: e.clientX, sy: e.clientY, id: e.pointerId, started: false, base: { x: 0, y: 0 }, vx: 0, lx: e.clientX, lt: performance.now() };
  });

  stack.addEventListener('pointermove', (e) => {
    const p = local(e);
    if (!drag) {
      // Hovering the lower outer corner lifts it slightly, inviting a drag.
      const corner = inCorner(p) && current < pages.length - 1;
      stack.classList.toggle('corner-hover', corner);
      if (corner && !turn) {
        beginTurn(1, current + 1, dims().H, 'peek');
        setPeekTarget(p);
        raf = requestAnimationFrame(peekLoop);
      } else if (corner && turn?.mode === 'peek') setPeekTarget(p);
      else if (!corner) endPeek();
      return;
    }
    const dx = e.clientX - drag.sx;
    const dy = e.clientY - drag.sy;
    if (!drag.started) {
      if (Math.abs(dx) < 6) return;
      const dir: 1 | -1 = dx < 0 ? 1 : -1;
      const to = current + dir;
      if (to < 0 || to >= pages.length) return;
      if (turn?.mode === 'peek' && dir === 1) {
        cancelAnimationFrame(raf);
        turn.mode = 'drag';
      } else {
        cancelTurn();
        const { H } = dims();
        beginTurn(dir, to, local(e).y < H * 0.35 ? 0 : H, 'drag');
      }
      drag.started = true;
      drag.base = { ...turn!.P };
      drag.sx = e.clientX;
      drag.sy = e.clientY;
      stack.setPointerCapture(drag.id);
      stack.classList.add('dragging');
      sfx.page();
      return;
    }
    if (!turn) return;
    const now = performance.now();
    drag.vx = (e.clientX - drag.lx) / Math.max(1, now - drag.lt);
    drag.lx = e.clientX;
    drag.lt = now;
    turn.P = { x: drag.base.x + dx * 1.6, y: drag.base.y + dy * 0.35 };
    // Lift the corner in an arc as it travels, like a hand curling the leaf over.
    const s = Math.max(0, Math.min(1, progress(turn)));
    turn.P.y += Math.sin(Math.PI * s) * dims().H * 0.07 * (turn.cy === 0 ? 1 : -1);
    render();
  });

  const release = () => {
    if (!drag) return;
    const d = drag;
    drag = null;
    stack.classList.remove('dragging');
    if (!d.started || !turn) return;
    const t = turn;
    t.mode = 'anim';
    // A flick in the turning direction completes the turn even if short.
    const flick = d.vx * -t.dir > 0.5;
    const complete = progress(t) > 0.3 || (flick && progress(t) > 0.04);
    const s = complete ? 1 : 0;
    const remaining = Math.abs((complete ? 1 : 0) - progress(t));
    if (complete) sfx.page();
    tween(restP(t, s), 120 + 280 * remaining, () => endTurn(complete));
  };
  stack.addEventListener('pointerup', release);
  stack.addEventListener('pointercancel', release);
  stack.addEventListener('pointerleave', () => {
    stack.classList.remove('corner-hover');
    if (!drag) endPeek();
  });

  let wheelAcc = 0;
  let wheelTimer: number | undefined;
  stack.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (turn?.mode === 'anim' || turn?.mode === 'drag') return;
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    wheelAcc += delta;
    window.clearTimeout(wheelTimer);
    wheelTimer = window.setTimeout(() => { wheelAcc = 0; }, 200);
    if (Math.abs(wheelAcc) > 40) {
      goto(current + Math.sign(wheelAcc));
      wheelAcc = 0;
    }
  }, { passive: false });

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
    if (v === opened) return;
    opened = v;
    root.classList.toggle('open', v);
    root.setAttribute('aria-hidden', String(!v));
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
    open(entryId?: string) {
      setOpen(true);
      if (!entryId) return;
      paginate();
      jumpToEntry(entryId);
    },
    close: () => setOpen(false),
    toggle: () => setOpen(!opened),
    isOpen: () => opened,
  };
}
