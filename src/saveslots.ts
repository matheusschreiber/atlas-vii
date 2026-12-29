/**
 * Three saved games. The game being played lives in the keys the modules write to (GAME_KEYS); the
 * others wait, whole, each in a key of its own. Changing game only leaves a request and reloads: the swap
 * is made here, at the start of the next page, before any module has read a key. The page that is
 * closing can so write its last changes without touching the wrong game.
 *
 * Must stay the first import of main.ts, and import nothing from the game.
 */
const GAME_KEYS = ['atlas-vii:career:v1', 'atlas-vii:campaign:v1', 'atlas-vii:crew:v1', 'atlas-vii:controls:v1', 'atlas-vii:radio-log:v1'];
const CONTROLS = 'atlas-vii:controls:v1';
/** In CONTROLS, but the player's rather than the game's: the console layout and the radio's mutes. They follow into every game. */
const PREFS = ['ui:dash', 'ui:workspaces', 'radio:mute-audio', 'radio:mute-popups'];
const INDEX = 'atlas-vii:saves:v1';
const slotKey = (n: number) => `atlas-vii:save-slot:${n}:v1`;
export const SAVE_SLOTS = 3;

type Game = Record<string, string>;                      // key → what was in it
interface Waiting { at: number; game: Game }
interface Index { active: number; stamp: number /* changes with every swap */; request?: { to: number; fresh: boolean } }

const parse = <T,>(text: string | null | undefined): T | null => { try { return JSON.parse(text ?? 'null') as T | null; } catch { return null; } };
const validSlot = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= SAVE_SLOTS;
function readIndex(): Index {
  const i = parse<Index>(localStorage.getItem(INDEX));
  return i && validSlot(i.active) ? i : { active: 1, stamp: 0 };
}
const writeIndex = (i: Index) => localStorage.setItem(INDEX, JSON.stringify(i));
function readLive(): Game {
  const g: Game = {};
  for (const k of GAME_KEYS) { const v = localStorage.getItem(k); if (v !== null) g[k] = v; }
  return g;
}
function writeLive(g: Game) {
  for (const k of GAME_KEYS) if (k in g) localStorage.setItem(k, g[k]); else localStorage.removeItem(k);
}
function readWaiting(n: number): Waiting | null {
  const w = parse<Waiting>(localStorage.getItem(slotKey(n)));
  return w && w.game && typeof w.game === 'object' ? w : null;
}

/** Make the change asked for before the reload. If anything fails, the game that was being played stays. */
function swap() {
  const index = readIndex(), ask = index.request;
  if (!ask) return;
  delete index.request;
  writeIndex(index);            // asked once: a failure is not tried again at every start
  if (!validSlot(ask.to)) return;
  const live = readLive();
  const next = ask.fresh ? {} : readWaiting(ask.to)?.game;
  if (!next) return;
  const mine = parse<Record<string, unknown>>(live[CONTROLS]) ?? {};
  const controls = parse<Record<string, unknown>>(next[CONTROLS]) ?? {};
  for (const k of PREFS) if (k in mine) controls[k] = mine[k]; else delete controls[k];
  const over = ask.to === index.active;    // starting this one over: the old game is let go
  try {
    if (!over) localStorage.setItem(slotKey(index.active), JSON.stringify({ at: Date.now(), game: live } satisfies Waiting));
    writeLive({ ...next, [CONTROLS]: JSON.stringify(controls) });
    writeIndex({ active: ask.to, stamp: Date.now() });
  } catch (e) {
    // no room left: everything back as it was
    writeLive(live);
    if (!over) localStorage.removeItem(slotKey(index.active));
    throw e;
  }
  localStorage.removeItem(slotKey(ask.to));
}
/** The change asked for could not be made: no room in the browser's storage. */
export let swapFailed = false;
try { swap(); } catch (e) { swapFailed = true; console.warn('The saved game could not be changed', e); }

const started = (() => { try { return readIndex(); } catch { return { active: 1, stamp: 0 }; } })();
// the game was changed in another tab: this one must not go on writing the old game over it
window.addEventListener('storage', (e) => {
  if (e.key !== INDEX) return;
  const i = parse<Index>(e.newValue);
  if (i && !i.request && i.stamp !== started.stamp) location.reload();
});

function request(to: number, fresh: boolean): boolean {
  try { writeIndex({ ...readIndex(), request: { to, fresh } }); } catch { return false; }
  location.reload();
  return true;
}
/** The slot being played. */
export const activeSlot = started.active;
/** Carry on with a waiting game. The present one waits in its slot. */
export const loadSlot = (n: number) => n !== activeSlot && readWaiting(n) !== null && request(n, false);
/** A new game in an empty slot (the present one waits), or in the present slot (the present one is lost). */
export const newGame = (n: number) => (n === activeSlot || readWaiting(n) === null) && request(n, true);
export function deleteSlot(n: number) { if (n !== activeSlot) localStorage.removeItem(slotKey(n)); }

/** A waiting game, for its card; null for an empty slot. */
export function peekSlot(n: number): { at: number; career: any; campaign: any } | null {
  const w = readWaiting(n);
  return w && { at: w.at, career: parse(w.game[GAME_KEYS[0]]), campaign: parse(w.game[GAME_KEYS[1]]) };
}
/** The game being played, as last written. */
export const peekLive = (): { career: any; campaign: any } => ({ career: parse(localStorage.getItem(GAME_KEYS[0])), campaign: parse(localStorage.getItem(GAME_KEYS[1])) });
