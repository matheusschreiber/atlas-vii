/**
 * RADIO LOG: every call that goes out over the ship's radio, kept on a green
 * phosphor screen with channel filters: the crew, general ship traffic, the
 * Director's office, and outside stations (the rival regimes).
 *
 * The log lives here; feedback.ts's crewRadio() writes every call into it.
 */
import { bus, el } from './utils';

export type RadioChannel = 'crew' | 'general' | 'command' | 'outside';
export interface RadioEntry { at: number; name: string; text: string; tone: 'good' | 'warn' | 'bad' | 'info'; channel: RadioChannel; color?: string; to?: string; who?: string }

const KEY = 'atlas-vii:radio-log:v1';
const MAX = 150;
let log: RadioEntry[] = [];
try { log = JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { log = []; }
let saveTimer: number | undefined;
const save = () => { window.clearTimeout(saveTimer); saveTimer = window.setTimeout(() => localStorage.setItem(KEY, JSON.stringify(log)), 400); };

/** Put a call in the log (newest first). */
export function logRadio(e: Omit<RadioEntry, 'at'>) {
  log.unshift({ ...e, at: Date.now() });
  if (log.length > MAX) log.length = MAX;
  save();
  bus.emit({ type: 'radio-log', source: e.channel });
}

const CHANNELS: { id: RadioChannel | 'all'; label: string; title: string }[] = [
  { id: 'all', label: 'ALL', title: 'Every call' },
  { id: 'crew', label: 'CREW', title: 'Okafor, Holt, Ríos: the intercom' },
  { id: 'general', label: 'GENERAL', title: 'Ship traffic: the captain and the ship' },
  { id: 'command', label: 'DIRECTOR', title: 'Directorate Command and the Director' },
  { id: 'outside', label: 'OUTSIDE', title: 'Foreign stations: the rival regimes' },
];
const TAG: Record<RadioChannel, string> = { crew: 'ICM', general: 'GEN', command: 'DIR', outside: 'EXT' };

const hhmm = (t: number) => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

export function radioLogScreen(): HTMLElement {
  let filter: RadioChannel | 'all' = 'all';
  let who: string | null = null;              // one speaker only (click a name)
  const seen: Record<string, number> = {};    // per channel: newest entry seen, for the NEW lamps
  const markSeen = () => { const now = Date.now(); for (const c of CHANNELS) if (c.id === filter || filter === 'all') seen[c.id] = now; };

  const chips = new Map<string, HTMLButtonElement>();
  const bar = el('div', { class: 'rl-chips' });
  for (const c of CHANNELS) {
    const b = el('button', { class: `rl-chip ch-${c.id}`, type: 'button', title: c.title }, [el('span', { class: 'rl-lamp' }), el('span', { textContent: c.label })]) as HTMLButtonElement;
    b.addEventListener('click', () => { filter = c.id; who = null; markSeen(); paint(); });
    chips.set(c.id, b);
    bar.append(b);
  }
  const count = el('span', { class: 'rl-count' });
  const whoChip = el('button', { class: 'rl-who', type: 'button', title: 'Show every speaker again' }) as HTMLButtonElement;
  whoChip.addEventListener('click', () => { who = null; paint(); });
  const list = el('div', { class: 'rl-list' });
  const screen = el('div', { class: 'rl-screen' }, [el('div', { class: 'rl-status' }, [el('span', { class: 'rl-rx', textContent: '● RX' }), whoChip, count]), list]);
  const root = el('div', { class: 'radio-log fill-tile', dataset: { fit: 'width', fitWidth: '300' } }, [bar, screen]);

  function paint() {
    for (const [id, b] of chips) {
      b.classList.toggle('on', id === filter);
      const fresh = log.some((e) => (id === 'all' || e.channel === id) && e.at > (seen[id] ?? 0));
      b.classList.toggle('new', fresh && id !== filter && filter !== 'all');
    }
    const rows = log.filter((e) => (filter === 'all' || e.channel === filter) && (!who || e.name === who));
    whoChip.hidden = !who;
    whoChip.textContent = who ? `${who} ✕` : '';
    count.textContent = `${rows.length} CALL${rows.length === 1 ? '' : 'S'}`;
    const now = Date.now();
    list.replaceChildren(...(rows.length ? rows.slice(0, 80).map((e) => {
      const name = el('button', { class: 'rl-name', type: 'button', textContent: e.name, title: `Only ${e.name}` });
      name.style.setProperty('--sc', e.color ?? 'rgb(var(--rl))');
      name.addEventListener('click', () => { who = e.name; paint(); });
      return el('div', { class: `rl-row tone-${e.tone} ch-${e.channel}${now - e.at < 5000 ? ' fresh' : ''}` }, [
        el('span', { class: 'rl-meta' }, [
          el('span', { class: 'rl-time', textContent: hhmm(e.at) }),
          el('span', { class: 'rl-tag', textContent: TAG[e.channel] }),
          name,
          ...(e.to ? [el('span', { class: 'rl-to', textContent: `▸ ${e.to}` })] : []),
        ]),
        el('span', { class: 'rl-text', textContent: e.text }),
      ]);
    }) : [el('div', { class: 'rl-empty', textContent: '— NO TRAFFIC ON THIS CHANNEL —' })]));
  }
  markSeen();
  paint();
  bus.on((e) => {
    if (e.type !== 'radio-log') return;
    if (filter === 'all' || e.source === filter) markSeen();
    paint();
    list.scrollTop = 0;
  });
  return root;
}
