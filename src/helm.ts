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
import { FLIGHT_ICONS, KEY_ICONS } from './icons';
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
  else setConsole({ 'ign:IGNITION': 2, 'lever:MIX': 50, 'lever:MAIN': 30, 'lever:RCS': 20, 'radio:FLIGHT MODE': 2, 'tog:LIFE SUPP': true, 'tog:SHIELDS': true, 'tog:GRAV GEN': true, 'knob:RF GAIN': 62 });
}

/* The flight path on the panel's screen: a curve off the ground (takeoff) or down to it (landing), 300 × 118. */
type Pt = [number, number];
const PATH: Record<Maneuver, [Pt, Pt, Pt]> = {
  takeoff: [[34, 88], [165, 90], [274, 20]],
  landing: [[26, 20], [135, 90], [266, 88]],
};
/** How far along the curve she is on each step: the first ones of a takeoff and the last of a landing are on the ground. */
const ALONG: Record<Maneuver, number[]> = {
  takeoff: [0, 0, 0, 0, 0, 0, 0, 0.12, 0.6, 0.85],
  landing: [0, 0.25, 0.5, 0.8, 1, 1, 1],
};
const STARS: Pt[] = [[18, 58], [62, 14], [97, 47], [128, 26], [158, 60], [186, 12], [214, 40], [246, 62], [284, 34]];
const mix = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

function flightPath(kind: Maneuver): { svg: HTMLElement; place(t: number): void } {
  const [a, b, c] = PATH[kind];
  const port = kind === 'takeoff' ? a : c;
  const svg = el('span', { class: 'hm-scene' });
  svg.innerHTML = `<svg viewBox="0 0 300 118" aria-hidden="true">
    ${STARS.map(([x, y]) => `<circle class="hm-star" cx="${x}" cy="${y}" r="0.7"/>`).join('')}
    <circle class="hm-air" cx="${port[0]}" cy="394" r="316"/><circle class="hm-ground" cx="${port[0]}" cy="394" r="300"/>
    <path class="hm-pad" d="M${port[0] - 13} 94h26"/>
    <path class="hm-plan" d="M${a}Q${b} ${c}"/><path class="hm-flown"/>
    <path class="hm-ship" d="M8 0L-6 5L-3 0L-6 -5Z"/>
  </svg>`;
  const flown = svg.querySelector('.hm-flown')!, ship = svg.querySelector('.hm-ship')!;
  return {
    svg,
    place(t) {
      const p = mix(a, b, t), q = mix(b, c, t), at = mix(p, q, t);
      flown.setAttribute('d', `M${a}Q${p} ${at}`);
      ship.setAttribute('transform', `translate(${at}) rotate(${(Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI})`);
    },
  };
}

export function initHelm() {
  const label = el('span', { class: 'ct-label' });
  const tabIcon = el('span', { class: 'hm-tab-icon' });
  const tab = el('button', { class: 'contact-tab helm-tab', type: 'button', hidden: true } as any, [tabIcon, label]) as HTMLButtonElement;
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

  /** A console key: a small lit window with its icon, then what it does. `go` is the green one, the rest are plain. */
  const button = (cls: 'go' | 'crew' | 'stop', icon: string, title: string, sub: string, go: () => void, disabled = false) => {
    const lit = el('span', { class: 'hm-key-icon' });
    lit.innerHTML = icon;
    const b = el('button', { class: `hm-key ${cls}`, type: 'button', disabled }, [lit, el('span', { class: 'hm-key-text' }, [
      el('span', { class: 'hm-key-t', textContent: title }),
      el('span', { class: 'hm-key-s', textContent: sub }),
    ])]);
    b.addEventListener('click', go);
    return b;
  };
  /** The panel's nameplate: which one it is, and a note on the right. */
  const head = (kind: Maneuver, note = '') => el('div', { class: 'hm-head' }, [
    el('span', { class: 'hm-title', textContent: NAME[kind] }),
    el('span', { class: 'hm-note', textContent: note }),
  ]);

  let along = 0;                       // where the ship is drawn on the path
  let goal = 0;
  let scene: { kind: Maneuver; place(t: number): void } | null = null;
  let gliding = 0;
  const glide = () => {
    along = Math.abs(goal - along) < 0.004 ? goal : along + (goal - along) * 0.1;
    scene?.place(along);
    gliding = along === goal ? 0 : requestAnimationFrame(glide);
  };
  const flyTo = (t: number) => { goal = t; if (!gliding) glide(); };
  /** The green screen: the flight path with the ship on it, two lines of text and the route. */
  const screen = (kind: Maneuver, t: number, small: string, big: string, due: ReturnType<typeof helmState>, bigCls = '') => {
    const { svg, place } = flightPath(kind);
    if (scene?.kind !== kind || t < along) along = t;   // another flight, or a step undone: no gliding backwards
    scene = { kind, place };
    place(along);
    flyTo(t);
    return el('div', { class: `hm-screen ${kind}` }, [
      svg,
      el('div', { class: 'hm-read' }, [el('span', { class: 'hm-small', textContent: small }), el('b', { class: `hm-big ${bigCls}`, textContent: big })]),
      ...(due ? [el('div', { class: 'hm-route' }, [el('span', { textContent: planet(due.from).name }), el('i'), el('span', { textContent: planet(due.to).name })])] : []),
    ]);
  };

  let key = '';
  function paint() {
    const flying = currentManeuver();
    const due = helmState();
    const kind = flying?.kind ?? due?.kind ?? result?.kind;
    tab.hidden = !kind;
    if (!kind) { setOpen(false); key = ''; return; }
    if (label.textContent !== NAME[kind]) {
      label.textContent = NAME[kind];
      tabIcon.innerHTML = FLIGHT_ICONS[kind === 'takeoff' ? 'LAUNCH' : 'LANDING'];
    }
    tab.setAttribute('aria-label', `${NAME[kind]}: open the helm`);
    tab.classList.toggle('hostile', Boolean(due && !due.crew && !flying));   // blinks while it waits for you
    if (due?.crew) last = { kind: due.kind, by: due.crew.name };

    // rebuild only when what it says changes: the countdown moves on its own
    const now = JSON.stringify([flying, due && { ...due, crew: due.crew?.name }, result, isFaultActive()]);
    if (now !== key) { key = now; build(kind, flying, due); }
    const left = panel.querySelector<HTMLElement>('.hm-left');
    if (left && due?.crew) {
      left.textContent = `${Math.ceil(due.crew.left / 1000)} s`;
      flyTo(1 - due.crew.left / due.crew.total);
    }
  }
  function build(kind: Maneuver, flying: ReturnType<typeof currentManeuver>, due: ReturnType<typeof helmState>) {
    if (flying) {
      const steps = MANEUVER_STEPS[kind];
      const lamps = el('div', { class: 'hm-steps' }, Array.from({ length: steps }, (_, i) =>
        el('span', { class: i < flying.step ? 'done' : i === flying.step ? 'now' : '' })));
      panel.replaceChildren(
        head(kind, flying.training ? 'Training' : flying.mistakes ? `${flying.mistakes} ${flying.mistakes === 1 ? 'mistake' : 'mistakes'}` : ''),
        screen(kind, ALONG[kind][flying.step] ?? 1, `STEP ${flying.step + 1} OF ${steps}`, flying.label, due),
        lamps,
        ...(flying.training ? [el('p', { class: 'hm-text', textContent: `Nothing moves on the chart. ${flying.mistakes} ${flying.mistakes === 1 ? 'mistake' : 'mistakes'} so far.` })] : []),
        ...(flying.left.length ? [el('p', { class: 'hm-text' }, [el('span', { textContent: 'Still on: ' }), el('b', { textContent: flying.left.join(' · ') })])] : []),
        button('stop', KEY_ICONS.stop, 'CALL OFF', 'start again when ready', () => { sfx.tick(); abortManeuver(); }),
      );
    } else if (due?.crew) {
      panel.replaceChildren(
        head(kind, canFly() ? 'Delegated' : ''),
        screen(kind, 1 - due.crew.left / due.crew.total, `${due.crew.name} HAS THE HELM`, '', due, 'hm-left'),
        ...(canFly() ? [] : [el('p', { class: 'hm-text', textContent: `The crew flies the ${kind}. It is yours to fly from Chief.` })]),
      );
    } else if (due) {
      const blocked = due.adrift ? 'engines dead: wait for them' : isFaultActive() ? 'clear the fault first' : '';
      const go = button('go', FLIGHT_ICONS[kind === 'takeoff' ? 'LAUNCH' : 'LANDING'], `START ${NAME[kind]}`, blocked || (kind === 'takeoff' ? 'the journey begins once you are up' : 'the journey ends once you are down'),
        () => { closeDrawers(); setOpen(false); flyManeuver(kind); }, Boolean(blocked));
      panel.replaceChildren(
        head(kind),
        screen(kind, 0, kind === 'takeoff' ? 'IN PORT' : 'HOLDING OFF THE PORT', kind === 'takeoff' ? 'READY TO LEAVE' : 'READY TO LAND', due),
        go,
        ...(canDelegate() ? [button('crew', KEY_ICONS.crew, 'DELEGATE', blocked || (helmsman() ? `${helmsman()} flies it, in under 5 s` : 'no Chief or above is awake to fly it'),
          () => { sfx.tick(); delegateManeuver(); }, Boolean(blocked) || !helmsman())] : []),
      );
    } else if (result) {
      panel.replaceChildren(head(kind), screen(kind, 1, 'COMPLETE', kind === 'takeoff' ? 'AIRBORNE' : 'DOWN', null), el('p', { class: 'hm-text', textContent: result.text }));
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
