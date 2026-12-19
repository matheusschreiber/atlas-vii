/**
 * CREW WATCH screen: a green phosphor display that shows who has the
 * console right now, how long their watch has left, what they are working on
 * and who is next. On your shift it shows you and the shift clock.
 *
 * It runs off the emergency bus, so it stays lit while the cabin is dark
 * (which is exactly when the crew has the watch).
 */
import { cabinPower, el } from './utils';
import { info, isShiftRunning, shiftTimeLeft } from './shift';
import { activeFaults } from './faults';
import { WATCH_MS, crew, crewActivity, crewInfo } from './crew';
import { repairStatus } from './repairs';
import { refitTiles } from './layout';

const mmss = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
/** A text progress bar, e.g. ▰▰▰▰▱▱▱▱. */
const blocks = (f: number, n = 14) => { const k = Math.round(Math.max(0, Math.min(1, f)) * n); return '▰'.repeat(k) + '▱'.repeat(n - k); };

export function crewWatchScreen(): HTMLElement {
  const head = el('div', { class: 'ws-row ws-head' });
  const who = el('div', { class: 'ws-who' });
  const where = el('div', { class: 'ws-where' });
  const timeBar = el('div', { class: 'ws-row ws-bar' });
  const now = el('div', { class: 'ws-now' });
  const nowBar = el('div', { class: 'ws-row ws-bar ws-nowbar' });
  const next = el('div', { class: 'ws-row ws-next' });
  const screen = el('div', { class: 'watch-screen fill-tile', role: 'status', ariaLive: 'off' } as any, [head, who, where, timeBar, now, nowBar, next]);

  // a short, wide tile lays the screen out in columns instead of one tall stack
  const watchShape = () => {
    const tile = screen.closest<HTMLElement>('.tile');
    if (!tile || !tile.clientHeight) return;
    const shape = tile.clientWidth / tile.clientHeight > 2 ? 'wide' : 'tall';
    if (screen.dataset.layout !== shape) { screen.dataset.layout = shape; refitTiles(); }
  };
  queueMicrotask(() => {
    const tile = screen.closest<HTMLElement>('.tile');
    if (tile) new ResizeObserver(watchShape).observe(tile);
    watchShape();
  });

  const set = (node: HTMLElement, text: string) => { if (node.textContent !== text) node.textContent = text; };

  function paint() {
    const onShift = isShiftRunning();
    const act = crewActivity();
    let state = 'ok';
    if (onShift) {
      const left = shiftTimeLeft();
      set(head, `● ON WATCH        SHIFT ${mmss(left)}`);
      set(who, 'YOU');
      set(where, 'OPERATOR · MAIN CONSOLE');
      set(timeBar, blocks(1 - left / (5 * 60 * 1000)));
      const f = activeFaults()[0];
      if (f) { const fi = info(f); set(now, `NOW ▸ SOLVING ${fi.label} · ${fi.code}`); state = fi.severity === 'critical' ? 'bad' : 'warn'; }
      else set(now, 'NOW ▸ STANDING BY');
      set(nowBar, '');
      set(next, `NEXT ▸ ${crewInfo(act.who).call}`);
    } else {
      const c = crewInfo(act.who);
      set(head, `● ON WATCH        LEFT ${mmss(act.watchLeft)}`);
      set(who, c.call);
      set(where, `${c.role.toUpperCase()} · ${c.station}`);
      set(timeBar, blocks(1 - act.watchLeft / WATCH_MS));
      const a = act.activity;
      const rep = repairStatus();
      if (cabinPower.on && activeFaults().length) {
        const fi = info(activeFaults()[0]);
        set(now, `NOW ▸ TRAINING: ${fi.label}`); set(nowBar, ''); state = 'warn';
      } else if (a.kind === 'situation') {
        set(now, `NOW ▸ SOLVING ${a.fault.label} · ${a.fault.code} · ${Math.round((a.total - a.left) / 1000)}s`);
        set(nowBar, blocks(1 - a.left / a.total));
        state = a.fault.severity === 'critical' ? 'bad' : 'warn';
      } else if (a.kind === 'repair') {
        set(now, 'NOW ▸ PATCHING A HULL SEAM');
        set(nowBar, blocks(1 - a.left / a.total));
        state = 'info';
      } else if (rep) {
        set(now, `NOW ▸ YOU: ${rep.title} · ${rep.target}`); set(nowBar, ''); state = 'info';
      } else {
        const left = crew.leftover();
        set(now, left ? `NOW ▸ ALL QUIET · ${info(left.fault).label} WAITS FOR YOU` : 'NOW ▸ ALL QUIET');
        set(nowBar, '');
      }
      set(next, `NEXT ▸ ${crewInfo(act.next).call}`);
    }
    screen.dataset.state = state;
  }
  paint();
  window.setInterval(paint, 500);
  return screen;
}
