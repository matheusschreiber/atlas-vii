/**
 * RADIO LOG: every call that goes out over the ship's radio, kept on a green
 * phosphor screen with channel filters: the crew, general ship traffic, the
 * Director's office, and outside stations (the rival regimes).
 *
 * The log lives here; feedback.ts's crewRadio() writes every call into it.
 * Two keys beside the channels mute the radio's voices and its pop-up calls; the log keeps every call either way.
 */
import { bus, el } from './utils';
import { persist } from './persist';
import { sfx } from './sfx';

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

/** What the operator has muted; feedback.ts reads it for every call. 'radio-mute' on the bus says when it changes. */
export const radioMute = {
  audio: persist.get<boolean>('radio:mute-audio', false),
  popups: persist.get<boolean>('radio:mute-popups', false),
};

const ICON = {
  audio: '<path d="M3 9.5v5h3.5L11 18.500V5.500L6.5 9.500Z"/><path class="rl-on" d="M14.5 9a4.2 4.2 0 0 1 0 6M17.3 6.300a8 8 0 0 1 0 11.4"/><path class="rl-off" d="M15 9.500l5 5m0-5l-5 5"/>',
  popups: '<path d="M4 5h16v11H11l-4 3.500V16H4Z"/><path class="rl-on" d="M8 9h8M8 12h5"/><path class="rl-off" d="M9.5 8l5 5m0-5l-5 5"/>',
};

function muteKey(what: 'audio' | 'popups', label: string, about: string): HTMLElement {
  const icon = el('span', { class: 'rl-mute-icon' });
  icon.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[what]}</svg>`;
  const b = el('button', { class: 'rl-chip rl-mute', type: 'button' }, [icon, el('span', { class: 'rl-mute-label', textContent: label })]);
  const paint = () => {
    const off = radioMute[what];
    b.classList.toggle('muted', off);
    b.setAttribute('aria-pressed', String(off));
    b.setAttribute('aria-label', `Mute radio ${label.toLowerCase()}`);
    b.title = off ? `${about}: muted. Click to turn on` : `${about}: on. Click to mute; calls still reach this log`;
  };
  b.addEventListener('click', () => {
    radioMute[what] = !radioMute[what];
    persist.set(`radio:mute-${what}`, radioMute[what]);
    if (radioMute[what]) sfx.toggleOff(); else sfx.toggleOn();
    paint();
    bus.emit({ type: 'radio-mute', source: what, value: radioMute[what] });
  });
  paint();
  return b;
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
  bar.append(el('div', { class: 'rl-mutes' }, [
    muteKey('audio', 'AUDIO', 'Radio voices'),
    muteKey('popups', 'NOTIFICATIONS', 'Radio calls popping up on screen'),
  ]));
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
