/**
 * Dashboard layout, Grafana style: every console section is a tile on a
 * 24-column grid. In edit mode tiles can be dragged anywhere and resized from
 * their bottom-right corner; other tiles move out of the way and float up to
 * close gaps. A tile's controls scale to fill it. The arrangement is saved.
 */
import { bus } from './utils';
import { persist } from './persist';
import { sfx } from './sfx';

const KEY = 'ui:dash';
const COLS = 24;
const ROW = 20; // px per grid row
const GAP = 8;  // px between cells (matches .dash gap)
const MIN_W = 2;
const MIN_H = 2;
/** How far a tile's contents may shrink or grow to fill it. */
const SCALE = { min: 0.3, max: 2.4 };

export interface Item { id: string; x: number; y: number; w: number; h: number }

/** Default arrangement: the classic three columns. */
const DEFAULTS: Item[] = [
  { id: 'BAND SELECT', x: 0, y: 0, w: 6, h: 6 },
  { id: 'TUNING', x: 0, y: 6, w: 6, h: 7 },
  { id: 'SIGNAL', x: 0, y: 13, w: 6, h: 6 },
  { id: 'MODES', x: 0, y: 19, w: 6, h: 8 },
  { id: 'GAUGES', x: 6, y: 0, w: 11, h: 7 },
  { id: 'CREW WATCH', x: 6, y: 7, w: 11, h: 4 },
  { id: 'THROTTLES', x: 6, y: 11, w: 5, h: 8 },
  { id: 'MASTER', x: 11, y: 11, w: 6, h: 8 },
  { id: 'PLANETARY VIEW', x: 6, y: 19, w: 4, h: 8 },
  { id: 'FLIGHT MODE', x: 10, y: 19, w: 3, h: 8 },
  { id: 'RADAR', x: 13, y: 19, w: 4, h: 8 },
  { id: 'SUBSYSTEMS', x: 17, y: 0, w: 7, h: 6 },
  { id: 'KEYPAD', x: 17, y: 6, w: 4, h: 10 },
  { id: 'AUX LINK', x: 21, y: 6, w: 3, h: 10 },
  { id: 'STATUS', x: 17, y: 16, w: 7, h: 3 },
  { id: 'SIGNAL TRACE', x: 17, y: 19, w: 7, h: 8 },
  { id: 'RADIO LOG', x: 0, y: 27, w: 10, h: 11 },
  { id: 'HORIZON', x: 10, y: 27, w: 5, h: 11 },
];

let dash: HTMLElement;
let items: Item[] = [];
const tiles = new Map<string, HTMLElement>();
let editing = false;

/* ---- grid maths --------------------------------------------------------- */

const overlaps = (a: Item, b: Item) =>
  a.id !== b.id && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * Float every tile up as far as it goes. `fixedId` (the tile being dragged or
 * resized) keeps its place and the others flow around it.
 */
function compact(list: Item[], fixedId?: string): Item[] {
  const all = list.map((i) => ({ ...i }));
  const fixed = all.find((i) => i.id === fixedId);
  const rest = all.filter((i) => i !== fixed).sort((a, b) => a.y - b.y || a.x - b.x);
  const placed: Item[] = fixed ? [fixed] : [];
  for (const it of rest) {
    while (it.y > 0 && !placed.some((p) => overlaps({ ...it, y: it.y - 1 }, p))) it.y--;
    let hit: Item | undefined;
    while ((hit = placed.find((p) => overlaps(it, p)))) it.y = hit.y + hit.h;
    placed.push(it);
  }
  return all;
}

const cell = () => ({ col: (dash.clientWidth + GAP) / COLS, row: ROW + GAP });

/* ---- rendering ---------------------------------------------------------- */

function place(el: HTMLElement, it: Item) {
  el.style.gridColumn = `${it.x + 1} / span ${it.w}`;
  el.style.gridRow = `${it.y + 1} / span ${it.h}`;
}

function render(skip?: string) {
  for (const it of items) {
    const t = tiles.get(it.id);
    if (t && it.id !== skip) place(t, it);
  }
}

/** Scale a tile's contents to the largest size that still fits inside it. */
/**
 * [data-balance] grids (the MODES keys) pick the column count whose cells best
 * match the keys' shape (data-aspect, width/height) in this tile, using only
 * counts that leave every row full: 8 keys → 1, 2, 4 or 8 columns.
 */
function balance(body: HTMLElement, W: number, H: number) {
  body.querySelectorAll<HTMLElement>('[data-balance]').forEach((g) => {
    const n = g.children.length;
    const want = Number(g.dataset.aspect) || 1.4;
    const h = Math.max(1, H - 28); // less the section title
    let best = 1, err = Infinity;
    for (let c = 1; c <= n; c++) {
      if (n % c) continue;
      const e = Math.abs(Math.log((W / c) / (h / (n / c)) / want));
      if (e < err) { err = e; best = c; }
    }
    g.style.setProperty('--cols', String(best));
    g.dataset.shape = best === 1 ? 'column' : best === n ? 'row' : 'grid';
    g.style.setProperty('--rows', String(n / best));
  });
}

/** The size each tile's contents were last fitted to: a tile that kept its size needs no new fit. */
const fitted = new WeakMap<HTMLElement, string>();

function fit(tile: HTMLElement) {
  const body = tile.querySelector<HTMLElement>(':scope > .panel-section');
  if (!body) return;
  const cs = getComputedStyle(tile);
  const W = tile.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const H = tile.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  if (W <= 0 || H <= 0) return;
  const size = `${W}x${H}`;
  if (fitted.get(tile) === size) return;
  fitted.set(tile, size);
  balance(body, W, H);
  // Sections marked data-fit="width" (scrolling lists, like the radio log) take their zoom from the
  // tile's width alone and fill its height exactly: their content scrolls instead of shrinking.
  const byWidth = body.querySelector<HTMLElement>(':scope > [data-fit="width"]');
  if (byWidth) {
    const natural = Number(byWidth.dataset.fitWidth) || 280;
    const s = Math.max(0.75, Math.min(1.7, W / natural));
    body.style.zoom = String(s);
    body.style.setProperty('--tile-zoom', String(s));
    body.style.width = `${W / s}px`;
    body.style.minHeight = '';
    body.style.height = `${H / s}px`;
    return;
  }
  body.style.height = '';
  // Sections marked .fill-tile stretch to the tile's full height once scaled.
  const stretch = body.querySelector(':scope > .fill-tile') !== null;
  body.style.minHeight = '';
  const fits = (s: number) => {
    body.style.zoom = String(s);
    body.style.setProperty('--tile-zoom', String(s)); // lets titles undo the zoom (style.css)
    body.style.width = `${W / s}px`;
    return body.getBoundingClientRect().height <= H + 0.5 && body.scrollWidth <= body.clientWidth + 1;
  };
  let lo = SCALE.min;
  let hi = SCALE.max;
  if (fits(hi)) lo = hi;
  else {
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) lo = mid; else hi = mid;
    }
    fits(lo);
  }
  if (stretch) body.style.minHeight = `${H / lo}px`;
}

let fitQueued = 0;
function fitAll() {
  if (editing) return;   // tiles are blueprint cards (see .edit-layout): nothing to measure until edit mode ends
  cancelAnimationFrame(fitQueued);
  // a tile still waking is fitted when its turn comes
  fitQueued = requestAnimationFrame(() => tiles.forEach((t) => { if (!t.classList.contains('waking')) fit(t); }));
}

/** Fit every tile again, even those that kept their size: what is inside them changed. */
function refitAll() {
  tiles.forEach((t) => fitted.delete(t));
  fitAll();
}

/* Leaving edit mode, the modules come back a few per frame (left to right, top to bottom) instead
   of all in one: rendering and fitting every one of them at once froze the screen. */
const WAKE_PER_FRAME = 2;
const WAKE_BUDGET_MS = 5;
let wakeQueued = 0;

function wakeTiles() {
  const queue = [...items].sort((a, b) => a.y - b.y || a.x - b.x).map((i) => tiles.get(i.id)!);
  queue.forEach((t) => t.classList.add('waking'));
  const step = () => {
    const t0 = performance.now();
    for (let n = 0; n < WAKE_PER_FRAME && queue.length && performance.now() - t0 < WAKE_BUDGET_MS; n++) {
      const t = queue.shift()!;
      t.classList.remove('waking');
      fit(t);
    }
    if (queue.length) wakeQueued = requestAnimationFrame(step);
  };
  wakeQueued = requestAnimationFrame(step);
}

function stopWaking() {
  cancelAnimationFrame(wakeQueued);
  tiles.forEach((t) => t.classList.remove('waking'));
}

function save() {
  persist.set(KEY, items);
  bus.emit({ type: 'layout', source: 'layout' });
}

/* ---- arrangements ------------------------------------------------------- */

/** Turn a stored arrangement into one entry per tile, bringing older saves up to date. */
function restore(saved: unknown): Item[] {
  const known = new Map((Array.isArray(saved) ? (saved as Item[]) : []).map((i) => [i.id, i]));
  // Layouts saved before NAVIGATION was split: share its old spot between the three new tiles.
  const nav = known.get('NAVIGATION');
  if (nav && !known.has('RADAR')) {
    const third = Math.max(MIN_W, Math.floor(nav.w / 3));
    known.set('PLANETARY VIEW', { id: 'PLANETARY VIEW', x: nav.x, y: nav.y, w: third, h: nav.h });
    known.set('FLIGHT MODE', { id: 'FLIGHT MODE', x: nav.x + third, y: nav.y, w: nav.w - 2 * third, h: nav.h });
    known.set('RADAR', { id: 'RADAR', x: nav.x + nav.w - third, y: nav.y, w: third, h: nav.h });
  }
  // Layouts saved before KEYPAD was split: AUX LINK takes the right part of its spot.
  const kp = known.get('KEYPAD');
  if (kp && !known.has('AUX LINK')) {
    const left = Math.max(MIN_W, Math.round(kp.w * 0.57));
    known.set('KEYPAD', { ...kp, w: left });
    known.set('AUX LINK', { id: 'AUX LINK', x: kp.x + left, y: kp.y, w: Math.max(MIN_W, kp.w - left), h: kp.h });
  }
  // CHANNEL SELECT became the CREW WATCH screen: it keeps the same spot.
  const chan = known.get('CHANNEL SELECT');
  if (chan && !known.has('CREW WATCH')) known.set('CREW WATCH', { ...chan, id: 'CREW WATCH' });
  // Layouts saved before SELECTORS was split: share its old spot between BAND and the CREW WATCH screen.
  const sel = known.get('SELECTORS');
  if (sel && !known.has('BAND SELECT')) {
    const half = Math.max(MIN_W, Math.floor(sel.w / 2));
    known.set('BAND SELECT', { id: 'BAND SELECT', x: sel.x, y: sel.y, w: half, h: sel.h });
    known.set('CREW WATCH', { id: 'CREW WATCH', x: sel.x + half, y: sel.y, w: Math.max(MIN_W, sel.w - half), h: sel.h });
  }
  // Saved positions where there are any; new tiles (or a first visit) get the defaults.
  return [...tiles.keys()].map((id) => {
    const it = known.get(id) ?? DEFAULTS.find((d) => d.id === id) ?? { id, x: 0, y: 999, w: 6, h: 6 };
    const w = Math.max(MIN_W, Math.min(COLS, it.w));
    return { id, w, h: Math.max(MIN_H, it.h), x: Math.max(0, Math.min(COLS - w, it.x)), y: Math.max(0, it.y) };
  });
}

/** A copy of the arrangement on the dashboard. */
export function currentLayout(): Item[] {
  return items.map((i) => ({ ...i }));
}

/** A stored arrangement as it would look on the dashboard now (gaps the player left are kept). */
export function readLayout(saved: unknown): Item[] {
  const list = restore(saved);
  return list.some((a) => list.some((b) => overlaps(a, b))) ? compact(list) : list;
}

/** Put a stored arrangement on the dashboard. */
export function applyLayout(saved: unknown) {
  items = readLayout(saved);
  render();
  fitAll();
  save();
}

/* ---- setup -------------------------------------------------------------- */

/** Turn every `.panel-section` into a tile of `container` and restore the saved arrangement. */
export function initLayout(container: HTMLElement, sections: HTMLElement[]) {
  dash = container;
  dash.classList.add('dash');
  for (const s of sections) {
    const id = s.dataset.sectionId!;
    const tile = document.createElement('section');
    tile.className = 'panel tile';
    tile.dataset.tileId = id;
    const tag = document.createElement('span');
    tag.className = 'tile-tag';
    tag.textContent = id;
    const grip = document.createElement('span');
    grip.className = 'tile-resize';
    grip.title = 'Drag to resize';
    tile.append(s, tag, grip);
    dash.append(tile);
    tiles.set(id, tile);
    tile.addEventListener('pointerdown', (e) => startGesture(e, tile, e.target === grip ? 'resize' : 'move'));
  }

  items = readLayout(persist.get<unknown>(KEY, null));
  render();

  new ResizeObserver(fitAll).observe(dash);
  void document.fonts?.ready.then(refitAll);
}

export function resetLayout() {
  items = compact(DEFAULTS.filter((d) => tiles.has(d.id)).map((d) => ({ ...d })));
  render();
  persist.set(KEY, null);
  bus.emit({ type: 'layout', source: 'layout' });
  fitAll();
}

/** Fit every tile's contents again (a tile switched its inner layout). */
export function refitTiles() {
  refitAll();
}

export function isEditingLayout() {
  return editing;
}

let banner: HTMLElement | null = null;
function editBanner(): HTMLElement {
  if (banner) return banner;
  banner = document.createElement('div');
  banner.className = 'layout-banner';
  banner.innerHTML = `<span class="lb-dot"></span><span class="lb-text">EDIT LAYOUT · drag a tile to move it, drag its corner to resize</span>`;
  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = 'lb-btn';
  reset.textContent = 'RESET';
  reset.addEventListener('click', () => { resetLayout(); sfx.clunk(); });
  const done = document.createElement('button');
  done.type = 'button';
  done.className = 'lb-btn lb-done';
  done.textContent = 'DONE';
  done.addEventListener('click', () => { setEditingLayout(false); sfx.tick(); });
  banner.append(reset, done);
  document.body.append(banner);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && editing) setEditingLayout(false); });
  return banner;
}

export function setEditingLayout(on: boolean) {
  if (on === editing) return;
  editing = on;
  cancelAnimationFrame(fitQueued);
  if (on) stopWaking(); else wakeTiles();
  editBanner().classList.toggle('show', on);
  document.body.classList.toggle('edit-layout', on);
  bus.emit({ type: 'layout-edit', source: 'layout', value: on });
}

/* ---- move / resize ------------------------------------------------------ */

function startGesture(e: PointerEvent, tile: HTMLElement, mode: 'move' | 'resize') {
  if (!editing || e.button !== 0) return;
  e.preventDefault();
  const id = tile.dataset.tileId!;
  const start = { ...items.find((i) => i.id === id)! };
  const { col, row } = cell();
  const x0 = e.clientX;
  const y0 = e.clientY;
  let current = start;
  // Every step rearranges the tiles from where they stood when the gesture began, not from the last
  // step: a tile pushed aside goes back to its place once the dragged one moves off it.
  const base = items;

  tile.setPointerCapture(e.pointerId);
  tile.classList.add(mode === 'move' ? 'dragging' : 'resizing');
  document.body.classList.add('dash-gesture');
  // Hold the dash at its current height while tiles shuffle: if it grew and shrank
  // with every step, the whole console (and the page behind it) would repaint each time.
  dash.style.height = `${dash.offsetHeight}px`;
  const ghost = document.createElement('div');
  ghost.className = 'dash-placeholder';
  place(ghost, start);
  dash.append(ghost);
  sfx.latch();

  const onMove = (ev: PointerEvent) => {
    const dx = ev.clientX - x0;
    const dy = ev.clientY - y0;
    let next: Item;
    if (mode === 'move') {
      tile.style.transform = `translate(${dx}px, ${dy}px)`;
      next = {
        ...start,
        x: Math.max(0, Math.min(COLS - start.w, Math.round(start.x + dx / col))),
        y: Math.max(0, Math.round(start.y + dy / row)),
      };
    } else {
      next = {
        ...start,
        w: Math.max(MIN_W, Math.min(COLS - start.x, Math.round(start.w + dx / col))),
        h: Math.max(MIN_H, Math.round(start.h + dy / row)),
      };
    }
    if (next.x === current.x && next.y === current.y && next.w === current.w && next.h === current.h) return;
    current = next;
    const home = next.x === start.x && next.y === start.y && next.w === start.w && next.h === start.h;
    items = home ? base : compact(base.map((i) => (i.id === id ? next : i)), id);
    place(ghost, items.find((i) => i.id === id)!);
    if (mode === 'move') {
      render(id); // the dragged tile follows the pointer instead
    } else {
      render(); // contents are hidden in edit mode: they are fitted once when it ends
    }
    sfx.tick();
  };

  const onUp = () => {
    tile.removeEventListener('pointermove', onMove);
    tile.removeEventListener('pointerup', onUp);
    tile.removeEventListener('pointercancel', onUp);
    tile.classList.remove('dragging', 'resizing');
    document.body.classList.remove('dash-gesture');
    dash.style.height = '';
    tile.style.transform = '';
    ghost.remove();
    render();
    fitAll();
    save();
    sfx.clunk();
  };
  tile.addEventListener('pointermove', onMove);
  tile.addEventListener('pointerup', onUp);
  tile.addEventListener('pointercancel', onUp);
}
