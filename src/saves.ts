/**
 * SAVES: the top bar's button and its rack of three saved games (saveslots.ts keeps them). The game
 * saves itself as it is played; here you start a new one, change to another, or throw one away.
 * None of that during a shift, which would be lost.
 */
import { bus, el } from './utils';
import { sfx } from './sfx';
import { SAVE_SLOTS, activeSlot, deleteSlot, loadSlot, swapFailed, newGame, peekLive, peekSlot } from './saveslots';
import { formatCredits, isShiftRunning } from './shift';
import { RANKS, rankIndex } from './ranks';
import { OURS, PLANETS } from './sector';

const SURE_MS = 4000;
const nameOf = (id: unknown) => PLANETS.find((p) => p.id === id)?.name ?? '?';

function where(ship: any): string {
  if (!ship) return nameOf('atlas');
  if (ship.at) return `in port at ${nameOf(ship.at)}`;
  return ship.drift ? 'adrift, out of fuel' : `bound for ${nameOf(ship.to)}`;
}
function ago(at: number): string {
  const min = Math.floor((Date.now() - at) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  if (min < 24 * 60) return `${Math.floor(min / 60)} h ago`;
  return new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** A button that destroys a game: the first press only asks. */
function sureButton(text: string, sure: string, act: () => void): HTMLButtonElement {
  const b = el('button', { class: 'sv-btn danger', type: 'button', textContent: text }) as HTMLButtonElement;
  let timer = 0;
  b.addEventListener('click', () => {
    if (timer) { window.clearTimeout(timer); act(); return; }
    sfx.warn();
    b.textContent = sure;
    b.classList.add('sure');
    timer = window.setTimeout(() => { timer = 0; b.textContent = text; b.classList.remove('sure'); }, SURE_MS);
  });
  return b;
}

let overlay: HTMLElement | null = null;
let repaint: (() => void) | null = null;   // while it is open
bus.on((e) => { if (e.type === 'shift') repaint?.(); });
function open(message?: string) {
  if (overlay) return;
  const rack = el('div', { class: 'sv-rack' });
  const note = el('div', { class: 'sv-note' });
  const close = el('button', { class: 'sv-close', type: 'button', textContent: 'CLOSE' });
  const root = el('div', { class: 'sv-overlay' }, [
    el('div', { class: 'sv-panel', role: 'dialog', ariaLabel: 'Saved games', ariaModal: 'true' } as any, [
      el('div', { class: 'sv-head' }, [
        el('span', { class: 'sv-title', textContent: 'SAVED GAMES' }),
        el('span', { class: 'sv-sub', textContent: 'The game saves itself as you play, in this browser only.' }),
        close,
      ]),
      rack, note,
    ]),
  ]);
  overlay = root;

  const leave = (ok: boolean) => { if (ok) { root.classList.add('leaving'); note.textContent = 'CHANGING GAME…'; } else note.textContent = 'This browser would not save the change.'; };
  function card(n: number): HTMLElement {
    const here = n === activeSlot;
    const waiting = here ? null : peekSlot(n);
    const game = here ? peekLive() : waiting;
    const plate = (state: string) => el('div', { class: 'sv-plate' }, [el('span', { class: 'sv-n', textContent: `SAVE ${n}` }), el('span', { class: 'sv-state', textContent: state })]);
    const locked = isShiftRunning();
    const button = (text: string, act: () => void) => {
      const b = el('button', { class: 'sv-btn go', type: 'button', textContent: text });
      b.addEventListener('click', act);
      return b;
    };
    const keys: HTMLButtonElement[] = [];
    let body: HTMLElement;
    if (!game) {
      body = el('div', { class: 'sv-blank' }, [el('b', { textContent: 'EMPTY' }), el('span', { textContent: 'Start again as a Cadet' })]);
      keys.push(button('▶ NEW GAME', () => { sfx.clunk(); leave(newGame(n)); }));
    } else {
      const { career, campaign } = game;
      const held = campaign ? PLANETS.filter((p) => campaign.planets?.[p.id]?.owner === OURS).length : PLANETS.filter((p) => p.owner === OURS).length;
      const row = (k: string, v: string) => [el('dt', { textContent: k }), el('dd', { textContent: v })];
      body = el('div', { class: 'sv-paper' }, [
        el('div', { class: 'sv-rank', textContent: RANKS[rankIndex(career?.xp ?? 0)].title }),
        el('div', { class: 'sv-where', textContent: where(campaign?.ship) }),
        el('dl', {}, [
          ...row('Campaign', `Nº ${campaign?.no ?? 1}${campaign?.over ? (campaign.over.won ? ' · won' : ' · lost') : ''}`),
          ...row('Planets', `${held} of ${PLANETS.length}`),
          ...row('Credits', formatCredits(career?.credits ?? 0)),
          ...row('Shifts', String(career?.shifts ?? 0)),
          ...row('Hull', `${Math.round(career?.hull ?? 100)} %`),
        ]),
      ]);
      if (here) keys.push(sureButton('START OVER', 'SURE? THIS GAME IS LOST', () => leave(newGame(n))));
      else keys.push(
        button('▶ LOAD', () => { sfx.clunk(); leave(loadSlot(n)); }),
        sureButton('DELETE', 'SURE? DELETE', () => { sfx.plateDrop(); deleteSlot(n); paint(); }),
      );
    }
    for (const b of keys) b.disabled = locked;
    return el('div', { class: `sv-card${here ? ' here' : ''}${game ? '' : ' empty'}` }, [
      plate(here ? 'PLAYING' : waiting ? ago(waiting.at) : 'FREE'), body, el('div', { class: 'sv-keys' }, keys),
    ]);
  }
  function paint() {
    const cards = Array.from({ length: SAVE_SLOTS }, (_, i) => card(i + 1));
    rack.replaceChildren(...cards);
    note.textContent = isShiftRunning() ? 'Finish your shift first: changing game would lose it.'
      : cards.some((c) => c.classList.contains('empty')) ? 'Starting or loading a game keeps the one you are playing in its slot.'
      : 'All three slots are in use. Delete one to start a new game beside the others.';
  }

  const shut = () => { window.removeEventListener('keydown', onKey, true); repaint = null; overlay = null; root.remove(); opener?.focus(); };
  const opener = document.activeElement as HTMLElement | null;
  const onKey = (e: KeyboardEvent) => {
    e.stopImmediatePropagation();   // the console's hotkeys rest while this is open
    if (e.key === 'Escape') { shut(); return; }
    if (e.key !== 'Tab') return;
    // Tab goes round the panel's own buttons
    const list = [...root.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
    const k = list.indexOf(document.activeElement as HTMLButtonElement);
    e.preventDefault();
    list[(k + (e.shiftKey ? -1 : 1) + list.length) % list.length].focus();
  };
  repaint = paint;
  window.addEventListener('keydown', onKey, true);
  close.addEventListener('click', () => { sfx.tick(); shut(); });
  root.addEventListener('click', (e) => { if (e.target === root) shut(); });
  paint();
  if (message) note.textContent = message;
  document.body.append(root);
  close.focus();
}

/** The top bar's SAVES button. */
export function createSavesButton(): HTMLElement {
  const b = el('button', { class: 'chip-btn saves-btn', type: 'button', title: 'Saved games: start a new one, or load another' }, [
    el('span', { textContent: 'SAVES' }), el('b', { textContent: String(activeSlot) }),
  ]);
  b.addEventListener('click', () => { sfx.tick(); open(); });
  if (swapFailed) window.setTimeout(() => open('The browser’s storage is full, so the game was not changed. Yours is safe.'), 2500);
  return b;
}
