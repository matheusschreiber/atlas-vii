/**
 * Workspaces: three slots that each keep one arrangement of the dashboard.
 * Their miniatures sit above the tiles in edit mode. Click a miniature to put
 * its arrangement on the dashboard; SAVE stores the current one in the slot.
 */
import { bus, el } from './utils';
import { persist } from './persist';
import { sfx } from './sfx';
import { applyLayout, currentLayout, readLayout, type Item } from './layout';

const KEY = 'ui:workspaces';
const SLOTS = 3;
const COLS = 24;
/** Miniature units per grid column (a row is 1): about the shape of a cell on a wide screen. */
const COL_W = 2.2;
/** How long REPLACE? waits for its second click. */
const CONFIRM_MS = 3000;

const read = (slot: number): Item[] | null => {
  const all = persist.get<unknown>(KEY, null);
  const saved = Array.isArray(all) ? all[slot] : null;
  return Array.isArray(saved) ? readLayout(saved) : null;
};

const write = (slot: number, list: Item[]) => {
  const all = persist.get<unknown>(KEY, null);
  persist.set(KEY, Array.from({ length: SLOTS }, (_, i) => (i === slot ? list : (Array.isArray(all) && all[i]) || null)));
};

const same = (a: Item[], b: Item[]) =>
  a.length === b.length && a.every((i) => b.some((j) => i.id === j.id && i.x === j.x && i.y === j.y && i.w === j.w && i.h === j.h));

function miniature(list: Item[]): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  const rows = Math.max(...list.map((i) => i.y + i.h));
  svg.setAttribute('viewBox', `0 0 ${COLS * COL_W} ${rows}`);
  svg.setAttribute('aria-hidden', 'true');
  for (const i of list) {
    const r = document.createElementNS(NS, 'rect');
    r.setAttribute('x', String(i.x * COL_W + 0.2));
    r.setAttribute('y', String(i.y + 0.2));
    r.setAttribute('width', String(i.w * COL_W - 0.4));
    r.setAttribute('height', String(i.h - 0.4));
    svg.append(r);
  }
  return svg;
}

function createSlot(slot: number): { root: HTMLElement; refresh: () => void } {
  const name = `WORKSPACE ${slot + 1}`;
  const thumb = el('button', { class: 'wk-thumb', type: 'button' });
  const saveBtn = el('button', { class: 'lb-btn', type: 'button' });
  const root = el('div', { class: 'wk-slot' }, [
    thumb,
    el('div', { class: 'wk-foot' }, [el('span', { class: 'wk-name', textContent: name }), saveBtn]),
  ]);
  let confirmTimer: number | undefined;

  const refresh = () => {
    window.clearTimeout(confirmTimer);
    confirmTimer = undefined;
    const saved = read(slot);
    const active = saved !== null && same(saved, currentLayout());
    root.classList.toggle('empty', !saved);
    root.classList.toggle('active', active);
    thumb.replaceChildren(saved ? miniature(saved) : 'EMPTY');
    thumb.title = saved ? `Load ${name}` : `Save the current layout as ${name}`;
    thumb.ariaLabel = thumb.title;
    saveBtn.classList.remove('confirm');
    saveBtn.textContent = active ? 'SAVED' : 'SAVE';
    saveBtn.ariaLabel = active ? `${name} is saved` : `Save the current layout as ${name}`;
    saveBtn.disabled = active;
  };

  const store = () => {
    write(slot, currentLayout());
    sfx.clunk();
    refreshAll();
  };

  thumb.addEventListener('click', () => {
    const saved = read(slot);
    if (!saved) { store(); return; }
    applyLayout(saved);   // emits 'layout', which refreshes the slots
    sfx.clunk();
  });
  saveBtn.addEventListener('click', () => {
    if (!read(slot) || confirmTimer !== undefined) { store(); return; }
    // the slot holds another arrangement: ask for a second click before replacing it
    saveBtn.textContent = 'REPLACE?';
    saveBtn.ariaLabel = `Replace ${name} with the current layout?`;
    saveBtn.classList.add('confirm');
    confirmTimer = window.setTimeout(refresh, CONFIRM_MS);
    sfx.tick();
  });
  return { root, refresh };
}

let refreshAll = () => {};

/** The row of miniatures, shown only in edit mode (style.css). */
export function createWorkspaceBar(): HTMLElement {
  const slots = Array.from({ length: SLOTS }, (_, i) => createSlot(i));
  refreshAll = () => slots.forEach((s) => s.refresh());
  bus.on((e) => { if (e.type === 'layout' || e.type === 'layout-edit') refreshAll(); });
  refreshAll();
  return el('div', { class: 'workspace-bar', role: 'group', ariaLabel: 'Saved workspaces' } as any, slots.map((s) => s.root));
}
