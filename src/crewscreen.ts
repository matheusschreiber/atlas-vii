/**
 * CREW WATCH screen: a green phosphor display that shows who has the
 * console right now, how long their watch has left, what they are working on,
 * the ship's STATUS messages (every fault procedure is read off them), and
 * how far the ship is from her destination. On your shift it shows you and
 * the shift clock. (Who is next on watch is on the CREW tab.) While the ship
 * is far off level the voyage readout turns into a red HORIZON warning; out of fuel, into a red
 * ADRIFT one with the time until a port catches her.
 *
 * It runs off the emergency bus, so it stays lit while the cabin is dark
 * (which is exactly when the crew has the watch).
 */
import { bus, cabinPower, el } from './utils';
import { SHIFT_LENGTH_MS, info, isInPort, isShiftRunning, shiftTimeLeft } from './shift';
import { activeFaults } from './faults';
import { WATCH_MS, crew, crewActivity, crewInfo } from './crew';
import { repairStatus } from './repairs';
import { refitTiles } from './layout';
import { MANEUVER_STEPS, currentManeuver } from './maneuver';
import { AUTOPILOT_BURN, CREW_SAIL_S, adriftState, campaign, detourState, fuel, helmState, shipPosition } from './campaign';
import { laneBetween, planet } from './sector';

const mmss = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
/** A text progress bar, e.g. ▰▰▰▰▱▱▱▱. */
const blocks = (f: number, n = 14) => { const k = Math.round(Math.max(0, Math.min(1, f)) * n); return '▰'.repeat(k) + '▱'.repeat(n - k); };

/**
 * How long until `left` watches of lane are flown: on your shift at full speed (a watch of lane per
 * 5 minutes, and on into overtime for as long as you stay on watch); off shift at the crew's pace.
 */
function etaMs(left: number, onShift: boolean): number {
  return left * (onShift ? SHIFT_LENGTH_MS : CREW_SAIL_S * 1000);
}

export function crewWatchScreen(): HTMLElement {
  const head = el('div', { class: 'ws-row ws-head' });
  const who = el('div', { class: 'ws-who' });
  const where = el('div', { class: 'ws-where' });
  const timeBar = el('div', { class: 'ws-row ws-bar' });
  const statusText = el('span', { class: 'ws-status-text', textContent: 'STANDBY' });
  const status = el('div', { class: 'ws-status', ariaLive: 'polite' } as any, [el('span', { class: 'ws-status-label', textContent: 'STATUS' }), statusText]);
  const now = el('div', { class: 'ws-now' });
  const nowBar = el('div', { class: 'ws-row ws-bar ws-nowbar' });
  // the voyage: a little route drawing (origin ── ship ── destination) and a readout under it
  const vFrom = el('span', { class: 'wsv-end from' });
  const vTo = el('span', { class: 'wsv-end to' });
  const vDone = el('span', { class: 'wsv-done' });
  const vShip = el('span', { class: 'wsv-ship', textContent: '▶' });
  const vTrack = el('span', { class: 'wsv-track' }, [vDone, vShip]);
  const vInfo = el('div', { class: 'wsv-info' });
  const voyage = el('div', { class: 'ws-voyage' }, [el('div', { class: 'wsv-route' }, [vFrom, vTrack, vTo]), vInfo]);
  const screen = el('div', { class: 'watch-screen fill-tile', role: 'status', ariaLive: 'off' } as any, [head, who, where, timeBar, status, now, nowBar, voyage]);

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

  // what the ship says of herself (ONLINE, or a boot step), under any message from a running fault
  let ship = 'STANDBY';
  let message: string | null = null;
  const paintStatus = () => {
    const adrift = !message && Boolean(adriftState());   // a fault's own message comes first: its procedure is read off it
    set(statusText, cabinPower.on ? message ?? (adrift ? 'ADRIFT' : ship) : 'STANDBY');
    status.classList.toggle('fault-msg', cabinPower.on && (adrift || (!!message && message !== 'NOMINAL')));
  };
  bus.on((e) => {
    if (e.type === 'ship-status') ship = String(e.value);
    else if (e.type === 'status') message = e.value as string | null;
    else return;
    paintStatus();
  });

  // far off level: the voyage box says so instead of the ETA, so nothing moves and STATUS stays readable
  let horizon: '' | 'far' | 'strain' = '';
  bus.on((e) => {
    if (e.type !== 'horizon-alert') return;
    horizon = e.value as typeof horizon;
    paint();
  });

  function paint() {
    paintStatus();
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
      else set(now, isInPort() ? 'NOW ▸ IN PORT · NO TASKS' : 'NOW ▸ STANDING BY');
      set(nowBar, '');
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
    }
    // how close the ship is to where she is going (the crew sails her slower than you do)
    const pos = shipPosition();
    const short = (id: Parameters<typeof planet>[0]) => planet(id).name.toUpperCase();
    const lost = adriftState();
    if (lost) {
      // the warning covers the route: she is not on it any more
      voyage.dataset.mode = 'port';
      set(vInfo, lost.helper ? `ADRIFT · HELP IN ${mmss(lost.helper.leftMs)}` : `⚠ NO FUEL · ADRIFT ${mmss(lost.leftMs)}`);
      if (state === 'ok') {
        set(now, `NOW ▸ ${lost.helper ? `${lost.helper.name} IS BRINGING FUEL` : lost.port ? `DRIFTING TOWARDS ${short(lost.port)}` : 'DRIFTING OFF COURSE'}`);
        state = 'bad';
      }
    } else if (pos.at) {
      const c = campaign.ship().course;
      const lane = c ? laneBetween(pos.at, c) : null;
      set(vFrom, `◉ ${short(pos.at)}`);
      set(vTo, c ? `${short(c)} ○` : '· · ·');
      vDone.style.width = '0%'; vShip.style.left = '0%';
      voyage.dataset.mode = 'port';
      set(vInfo, c && lane ? `IN PORT · ${mmss(etaMs(lane.len, onShift))} OF LANE · AWAITING DEPARTURE` : 'IN PORT · NO COURSE PLOTTED');
    } else {
      const f = Math.max(0, Math.min(1, pos.progress / pos.len));
      const left = Math.max(0, pos.len - pos.progress);
      set(vFrom, `○ ${short(pos.from!)}`);
      set(vTo, `${short(pos.to!)} ◉`);
      vDone.style.width = `${f * 100}%`; vShip.style.left = `${f * 100}%`;
      voyage.dataset.mode = onShift ? 'you' : 'crew';
      const pct = `${Math.round(f * 100)}%`;
      const away = detourState();
      if (away) set(vInfo, away.leg === 'hold' ? 'HOLDING · CHOOSE A ROUTE IN NAV' : away.leg === 'out' ? `HELPING ${away.name} · ${mmss(away.leftMs)}` : `BACK TO HER LANE · ${mmss(away.leftMs)}`);
      else set(vInfo, left < 0.02 ? `${pct} · ARRIVING` : `${pct} · ETA ${mmss(etaMs(left, onShift))} · ${fuel.toGo() > fuel.get() + 0.5 ? '⚠ FUEL SHORT' : fuel.thirsty() ? `AUTOPILOT: FUEL ×${AUTOPILOT_BURN}` : onShift ? 'FULL SPEED' : 'CREW PACE'}`);
    }
    // a takeoff or landing: who has it, and how long the crew needs (or which step you are on)
    const helm = helmState(), flying = currentManeuver();
    if (flying?.left.length) set(vInfo, `STILL ON · ${flying.left.slice(0, 2).join(', ')}${flying.left.length > 2 ? ` +${flying.left.length - 2}` : ''}`);
    else if (flying) set(vInfo, `${flying.training ? 'TRAINING ' : ''}${flying.kind.toUpperCase()} · STEP ${flying.step + 1} OF ${MANEUVER_STEPS[flying.kind]}`);
    else if (helm?.crew) set(vInfo, `${helm.crew.name} · ${helm.kind === 'takeoff' ? 'TAKING OFF' : 'LANDING'} · ${Math.ceil(helm.crew.left / 1000)} S`);
    else if (helm) set(vInfo, helm.kind === 'takeoff' ? 'READY FOR TAKEOFF · YOU HAVE THE HELM' : `100% · HOLDING OFF ${short(helm.to)} · YOURS TO LAND`);
    if (flying && onShift) set(now, `NOW ▸ ${flying.kind === 'takeoff' ? 'TAKING OFF' : 'LANDING'} · II-5`);
    voyage.classList.toggle('helm', Boolean(flying || helm));
    if (horizon) set(vInfo, horizon === 'strain' ? '⚠ HORIZON CRITICAL' : '⚠ HORIZON OFF LEVEL');
    const warning = horizon || (lost ? 'adrift' : '');
    if (warning) screen.dataset.warning = warning; else delete screen.dataset.warning;
    screen.dataset.state = state;
  }
  bus.on((e) => { if (e.type === 'helm' || e.type === 'maneuver' || e.type === 'campaign') paint(); });
  paint();
  window.setInterval(paint, 500);
  return screen;
}
