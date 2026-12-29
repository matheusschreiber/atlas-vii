/**
 * HELM: the tab for a takeoff or a landing (manual II-5). It lights up on the right edge,
 * like CONTACT, when a journey is ordered (START TAKEOFF) or the ship reaches the end of her lane
 * (START LANDING), and shows how far along the procedure is. Below the rank for it, it shows
 * which officer is flying instead, and for how long; from Officer up you can DELEGATE it to them. campaign.ts decides when one is due,
 * maneuver.ts is the procedure.
 */
import { bus, el } from './utils';
import { sfx } from './sfx';
import { readConsole, restoreControls, setConsole, shutDownConsole, type ConsoleState } from './cabin';
import { persist } from './persist';
import { isFaultActive } from './faults';
import { FLIGHT_ICONS } from './icons';
import { canDelegate, canFly, completeManeuver, delegateManeuver, helmState, helmsman } from './campaign';
import { MANEUVER_STEPS, abortManeuver, currentManeuver, startManeuver, type Maneuver } from './maneuver';
import { planet } from './sector';

const NAME: Record<Maneuver, string> = { takeoff: 'TAKEOFF', landing: 'LANDING' };

/* Practice leaves the console as it found it: the positions are kept (across a reload too) and put back. */
const KEPT = 'helm:practice';
let putBackTimer: number | undefined;
function putBack() {
  window.clearTimeout(putBackTimer);
  const kept = persist.get<ConsoleState | null>(KEPT, null);
  if (!kept) return;
  persist.set(KEPT, null);
  setConsole(kept);
}
/** Stop any practice run and give the console back (before something else sets the controls). */
export function endPractice() {
  if (currentManeuver()?.training) abortManeuver();
  putBack();
}

/** Fly one. A takeoff starts from a ship that is shut down: everything at 0, FLIGHT MODE on LANDING. */
export function flyManeuver(kind: Maneuver, training = false) {
  endPractice();
  restoreControls();   // the lights were out: controls back to their places first
  if (training) persist.set(KEPT, readConsole());
  if (kind === 'takeoff') shutDownConsole();
  startManeuver(kind, training);
}
/** An officer has flown it: they leave the console the way you would have. */
function crewConsole(kind: Maneuver) {
  if (kind === 'landing') shutDownConsole();
  else setConsole({ 'ign:IGNITION': 2, 'lever:MIX': 50, 'lever:MAIN': 30, 'lever:RCS': 20, 'radio:FLIGHT MODE': 2, 'tog:LIFE SUPP': true, 'tog:GRAV GEN': true });
}

export function initHelm() {
  const label = el('span', { class: 'ct-label' });
  const tab = el('button', { class: 'contact-tab helm-tab', type: 'button', hidden: true } as any, [el('span', { class: 'ct-lamp' }), label]) as HTMLButtonElement;
  const panel = el('div', { class: 'contact-panel helm-panel', role: 'dialog', ariaLabel: 'Takeoff and landing' } as any);
  document.body.append(tab, panel);

  let open = false;
  let result: { kind: Maneuver; text: string } | null = null;   // how it went, for a few seconds
  let resultTimer: number | undefined;
  let last: { kind: Maneuver; by: string } | null = null;       // the crew member flying, for the result

  const setOpen = (v: boolean) => {
    if (v === open) return;
    open = v;
    panel.classList.toggle('open', v);
    tab.classList.toggle('open', v);
    if (v) bus.emit({ type: 'edge-panel', source: 'helm' });
  };
  tab.addEventListener('click', () => { sfx.tick(); setOpen(!open); paint(); });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open) setOpen(false); });

  const button = (cls: string, title: string, sub: string, go: () => void, disabled = false) => {
    const b = el('button', { class: `ct-btn ${cls}`, type: 'button', disabled }, [
      el('span', { class: 'ct-btn-t', textContent: title }),
      el('span', { class: 'ct-btn-s', textContent: sub }),
    ]);
    b.addEventListener('click', go);
    return b;
  };
  const head = (kind: Maneuver, over: string, title: string, sub: string) => {
    const icon = el('span', { class: 'hm-icon' });
    icon.innerHTML = FLIGHT_ICONS[kind === 'takeoff' ? 'LAUNCH' : 'LANDING'];
    return el('div', { class: 'ct-head' }, [icon, el('div', { class: 'ct-id' }, [
      el('span', { class: 'ct-kind', textContent: over }),
      el('span', { class: 'ct-name', textContent: title }),
      el('span', { class: 'ct-rel', textContent: sub }),
    ])]);
  };

  let key = '';
  function paint() {
    const flying = currentManeuver();
    const due = helmState();
    const kind = flying?.kind ?? due?.kind ?? result?.kind;
    tab.hidden = !kind;
    if (!kind) { setOpen(false); key = ''; return; }
    label.textContent = NAME[kind];
    tab.setAttribute('aria-label', `${NAME[kind]}: open the helm`);
    tab.classList.toggle('hostile', Boolean(due && !due.crew && !flying));   // blinks while it waits for you
    if (due?.crew) last = { kind: due.kind, by: due.crew.name };

    // rebuild only when what it says changes: the countdown moves on its own
    const now = JSON.stringify([flying, due && { ...due, crew: due.crew?.name }, result, isFaultActive()]);
    if (now !== key) { key = now; build(kind, flying, due); }
    const left = panel.querySelector<HTMLElement>('.hm-left');
    if (left && due?.crew) {
      left.textContent = `${Math.ceil(due.crew.left / 1000)} s`;
      panel.querySelector<HTMLElement>('.hm-fill')!.style.width = `${(1 - due.crew.left / due.crew.total) * 100}%`;
    }
  }
  function build(kind: Maneuver, flying: ReturnType<typeof currentManeuver>, due: ReturnType<typeof helmState>) {
    const route = due ? `${planet(due.from).name} → ${planet(due.to).name}` : '';
    if (flying) {
      const dots = el('div', { class: 'hm-steps' }, Array.from({ length: MANEUVER_STEPS[kind] }, (_, i) =>
        el('span', { class: i < flying.step ? 'done' : i === flying.step ? 'now' : '' })));
      panel.replaceChildren(
        head(kind, flying.training ? 'TRAINING · NOTHING MOVES ON THE CHART' : route, NAME[kind], `Step ${flying.step + 1} of ${MANEUVER_STEPS[kind]} · ${flying.mistakes} ${flying.mistakes === 1 ? 'mistake' : 'mistakes'}`),
        dots,
        el('div', { class: 'ct-hull' }, [el('span', { textContent: 'STATUS' }), el('b', { className: 'ok', textContent: flying.label })]),
        ...(flying.left.length ? [el('div', { class: 'hm-left-on' }, [el('span', { textContent: 'STILL ON' }), el('b', { textContent: flying.left.join(' · ') })])] : []),
        button('plain', 'CALL OFF', 'start again when ready', () => { sfx.tick(); abortManeuver(); }),
      );
    } else if (due?.crew) {
      panel.replaceChildren(
        head(kind, route, due.crew.name, canFly() ? `is flying the ${kind} on your orders` : `is flying the ${kind}: you are cleared for it from Chief`),
        el('div', { class: 'ct-hull hm-count' }, [el('span', { class: 'hm-bar' }, [el('span', { class: 'hm-fill' })]), el('b', { className: 'ok hm-left' })]),
      );
    } else if (due) {
      const blocked = due.adrift ? 'engines dead: wait for them' : isFaultActive() ? 'clear the fault first' : '';
      const go = button('wave', `START ${NAME[kind]}`, blocked || (kind === 'takeoff' ? 'the journey begins once you are up' : 'the journey ends once you are down'),
        () => { closeDrawers(); setOpen(false); flyManeuver(kind); }, Boolean(blocked));
      panel.replaceChildren(
        head(kind, route, kind === 'takeoff' ? 'READY TO LEAVE' : 'READY TO LAND', kind === 'takeoff' ? `In port at ${planet(due.from).name}` : `Holding off ${planet(due.to).name}`),
        go,
        ...(canDelegate() ? [button('plain', 'DELEGATE', blocked || (helmsman() ? `${helmsman()} flies it, in under 5 s` : 'nobody is awake to fly it'),
          () => { sfx.tick(); delegateManeuver(); }, Boolean(blocked) || !helmsman())] : []),
      );
    } else if (result) {
      panel.replaceChildren(head(kind, 'DONE', NAME[kind], ''), el('div', { class: 'ct-result tone-good', textContent: result.text }));
    }
  }
  function showResult(kind: Maneuver, text: string) {
    result = { kind, text };
    window.clearTimeout(resultTimer);
    resultTimer = window.setTimeout(() => { result = null; paint(); }, 4000);
  }
  /** Put any open drawer and the manual away, so the console is in view. */
  function closeDrawers() {
    bus.emit({ type: 'side-drawer', source: 'helm', value: true });
    bus.emit({ type: 'side-drawer', source: 'helm', value: false });
  }

  let mistakes = 0;
  bus.on((e) => {
    if (e.type === 'edge-panel' && e.source !== 'helm') { setOpen(false); return; }
    if (e.type === 'helm') {
      if (e.source === 'open') { setOpen(true); paint(); return; }
      if (e.value === 'due') {
        result = null;
        tab.classList.remove('pop'); void tab.offsetWidth; tab.classList.add('pop');
        // a departure you have just ordered opens its panel; a landing waits for you to look up
        if (helmState()?.kind === 'takeoff') setOpen(true);
      }
      if (e.value === 'flown' && last) { crewConsole(last.kind); showResult(last.kind, `${last.by} flew the ${last.kind}.`); last = null; }
      // the voyage no longer waits for it (she came about, or the departure was put off)
      const m = currentManeuver();
      if (m && !m.training && !helmState()) abortManeuver();
      paint();
    } else if (e.type === 'maneuver') {
      const kind = e.source as Maneuver;
      if (e.value === 'started') mistakes = 0;
      else if (e.value === 'mistake') mistakes++;
      else if (e.value === 'done' || e.value === 'drilled') {
        last = null;
        const how = mistakes ? `with ${mistakes} ${mistakes === 1 ? 'mistake' : 'mistakes'}` : 'without a mistake';
        showResult(kind, e.value === 'drilled' ? `Training ${kind} flown ${how}.` : `${kind === 'takeoff' ? 'Airborne' : 'Landed'} ${how}.`);
        if (kind === 'landing') shutDownConsole();   // the rest with it: the band selector, knobs behind a bolted plate, a lever a hair off 0
        if (e.value === 'done') completeManeuver(kind);
        // practice: a moment to see how she was left, then the console is yours again (before the lights go out)
        else putBackTimer = window.setTimeout(putBack, 3500);
      } else if (e.value === 'aborted') putBack();
      paint();
    } else if (e.type === 'fault-started' || e.type === 'fault-ended') paint();
  });
  putBack();   // the page was reloaded during practice
  window.setInterval(() => { if (!tab.hidden || helmState()) paint(); }, 250);
  paint();
}
