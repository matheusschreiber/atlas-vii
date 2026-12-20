/**
 * CREW drawer (right edge, key C), updated live while open:
 *  1. a row of three cards, one per crew member: portrait (with a speech
 *     bubble when they talk to whoever has the console), trust, station
 *     condition, rest and what they need right now;
 *  2. the ship in 3D (see ship3d.ts), with whoever has the console in the
 *     control room and the others about the ship.
 */
import { bus, el } from './utils';
import { createSideDrawer } from './sidedrawer';
import { formatCredits, hull, isShiftRunning, wallet } from './shift';
import { CREW, HELP_COST, askForHelp, shiftHelpRest, shiftHelpsBy, sendToSleep, sleepBlock, wakeUp, crew, crewActivity, crewBubbles, crewHelp, helpTargetName, helpTargets, payRequest, trustLabel, type CrewId, type CrewInfo } from './crew';
import { portraitSvg } from './crew-portraits';
import { createShipView } from './ship3d';

const level = (pct: number) => (pct >= 70 ? 'ok' : pct >= 40 ? 'warn' : 'bad');

function bar(label: string, pct: number, kind = '') {
  const fill = el('span', { class: 'cb-fill' });
  fill.style.width = `${Math.max(0, Math.min(100, pct))}%`;
  const b = el('span', { class: `cb-bar ${kind}` }, [fill]);
  b.dataset.level = level(pct);
  return el('div', { class: 'cb-stat' }, [el('span', { class: 'cb-lbl', textContent: label }), b, el('span', { class: 'cb-val', textContent: `${Math.round(pct)}%` })]);
}

export function createCrewBoard(): HTMLElement {
  const d = createSideDrawer({
    id: 'crew', label: 'CREW', key: 'C', ariaLabel: 'Crew', side: 'right',
    onOpen: () => { renderCards(); ship.start(); start(); },
  });
  d.tray.classList.add('cb-tray');
  const cards = el('div', { class: 'cb-cards' });
  const ship = createShipView();
  d.tray.append(
    el('div', { class: 'side-head' }, [
      el('span', { class: 'side-title', textContent: 'CREW' }),
      el('span', { class: 'side-sub', textContent: 'Three crew members share the ATLAS-VII with you. Help them and they will help you.' }),
    ]),
    cards,
    el('section', { class: 'cb-shipview' }, [
      el('div', { class: 'cb-sec-head', textContent: 'ABOARD THE ATLAS-VII · LIVE' }),
      ship.root,
    ]),
  );

  /* ---- the three cards ---- */
  const bubbleEls = new Map<CrewId, HTMLElement>();
  /** When the next crew member takes the watch (on the card of whoever it is). */
  const nextWhen = el('span', { class: 'cb-nextwhen' });
  const mmss = (ms: number) => { const t = Math.max(0, Math.ceil(ms / 1000)); return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
  function paintNext() {
    const text = isShiftRunning() ? 'after your shift' : `in ${mmss(crewActivity().watchLeft)}`;
    if (nextWhen.textContent !== text) nextWhen.textContent = text;
  }
  function card(c: CrewInfo): HTMLElement {
    const s = crew.state(c.id);
    const t = trustLabel(s.trust);
    const act = crewActivity();
    const inControl = !isShiftRunning() && act.who === c.id;
    const root = el('article', { class: `cb-card${s.away ? ' away' : ''}${s.asleep && !s.away ? ' asleep' : ''}${inControl ? ' in-control' : ''}` });
    root.style.setProperty('--cc', c.color);
    root.title = `${c.watchStyle}\n${c.helps}`;

    const speech = el('div', { class: 'cb-bubble' });
    bubbleEls.set(c.id, speech);
    const face = el('div', { class: 'cb-portrait' });
    face.innerHTML = portraitSvg(c.id, 'cb-face');


    const req = el('div', { class: 'cb-req' });
    if (s.asleep && !s.away) {
      // asleep: out of reach until they wake (or you wake them)
      const mins = Math.ceil(((100 - s.rest) / 0.4) / 60);
      req.append(
        el('span', { class: 'cb-req-head', textContent: 'ASLEEP' }),
        el('span', { class: 'cb-req-text dim', textContent: `Resting in their bunk. Up on their own in about ${mins} min.` }),
      );
      const b = el('button', { class: 'cb-btn cb-wake', type: 'button', textContent: 'WAKE UP · −TRUST' });
      b.addEventListener('click', () => { wakeUp(c.id); renderCards(); });
      req.append(b);
    } else if (isShiftRunning() && !s.away) {
      // on shift: no favours to do, but you can ask them for a hand with the hull
      const h = crewHelp(c.id);
      const done = shiftHelpsBy(c.id);
      if (h?.working) {
        const fill = el('span', {});
        const txt = el('span', { class: 'cb-req-text' });
        helpEls.set(c.id, { fill, txt });
        req.append(el('span', { class: 'cb-req-head', textContent: done.times ? `PATCHING THE HULL · #${done.times + 1}` : 'PATCHING THE HULL' }), txt, el('span', { class: 'cb-help-prog' }, [fill]));
      } else {
        const cost = shiftHelpRest(c.id);
        const tired = s.rest < Math.max(15, cost);
        req.append(
          el('span', { class: 'cb-req-head', textContent: done.times ? `HELPED ${done.times}× THIS SHIFT` : 'ON SHIFT' }),
          el('span', { class: 'cb-req-text dim', textContent: done.times
            ? `Last patch ${done.last > 0 ? `+${done.last.toFixed(1)}% hull` : 'found nothing to fix'}. Again costs ${cost} rest.`
            : `Ask them to patch the hull. Costs ${cost} rest, more each time you ask.` }),
        );
        const b = el('button', { class: 'cb-btn cb-help', type: 'button', textContent: tired ? 'TOO TIRED' : done.times ? 'ASK AGAIN' : 'ASK FOR HELP' }) as HTMLButtonElement;
        b.disabled = tired || hull.get() >= 99.95;
        b.addEventListener('click', () => { askForHelp(c.id); renderCards(); });
        req.append(b);
      }
    } else if (s.away) {
      req.append(el('span', { class: 'cb-req-text dim', textContent: `Left the ship at ${s.awayAt ?? 'the last port'}.` }));
    } else if (s.request) {
      const r = s.request;
      const left = Math.max(0, r.expires - crew.shiftsSeen());
      req.append(
        el('span', { class: 'cb-req-head', textContent: `NEEDS · ${left} watch${left === 1 ? '' : 'es'} left` }),
        el('span', { class: 'cb-req-text', textContent: `“${r.text}”` }),
      );
      if (r.kind === 'credits' && r.cost) {
        const b = el('button', { class: 'cb-btn', type: 'button', textContent: `SEND ${formatCredits(r.cost)}` });
        b.disabled = wallet.get() < r.cost;
        if (b.disabled) b.title = `You have ${formatCredits(wallet.get())}`;
        b.addEventListener('click', () => { if (payRequest(c.id)) renderCards(); });
        req.append(b);
      } else if (r.kind === 'repair') {
        const b = el('button', { class: 'cb-btn', type: 'button', textContent: `REPAIR ${c.station}` });
        b.addEventListener('click', () => bus.emit({ type: 'repairs-open', source: 'crew', value: c.id }));
        req.append(b);
      } else {
        req.append(el('span', { class: 'cb-req-hint', textContent: 'Checked at the end of your next shift.' }));
      }
    } else {
      req.append(el('span', { class: 'cb-req-text dim', textContent: 'Nothing right now.' }));
    }

    root.append(
      el('div', { class: 'cb-photo' }, [speech, face,
        ...(s.asleep && !s.away ? [el('span', { class: 'cb-zzz', textContent: 'z z z' })] : []),
        ...(inControl && !s.away ? [el('span', { class: 'cb-onwatch', textContent: 'IN CONTROL' })] : []),
        ...(act.next === c.id && !inControl && !s.away ? [el('span', { class: 'cb-nextwatch' }, [el('span', { textContent: 'NEXT ON WATCH' }), nextWhen])] : []),
      ]),
      el('span', { class: 'cb-name', textContent: c.name }),
      el('span', { class: 'cb-role', textContent: `${c.role} · ${c.station}` }),
      el('span', { class: `cb-trust tone-${t.tone}`, textContent: t.label }),
      el('div', { class: 'cb-stats' }, [bar('STATION', s.condition), bar('REST', s.rest), bar('TRUST', s.trust, 'trust')]),
      req,
    );
    if (!isShiftRunning() && !s.away && !s.asleep) root.append(jobRow(c));
    if (!s.away && !s.asleep) {
      const why = sleepBlock(c.id);
      const b = el('button', { class: 'cb-btn cb-sleep', type: 'button', textContent: '☾ SEND TO BED' }) as HTMLButtonElement;
      b.disabled = Boolean(why);
      b.addEventListener('click', () => { sendToSleep(c.id); renderCards(); });
      root.append(el('div', { class: 'cb-bed' }, [b, ...(why ? [el('span', { class: 'cb-req-hint', textContent: why })] : [])]));
    }
    return root;
  }

  /* off shift: send an officer to repair a part of the ship */
  const picked = new Map<CrewId, string>();
  function jobRow(c: CrewInfo): HTMLElement {
    const row = el('div', { class: 'cb-job' });
    const h = crewHelp(c.id);
    if (h?.working) {
      const fill = el('span', {});
      const txt = el('span', { class: 'cb-req-text' });
      helpEls.set(c.id, { fill, txt });
      row.append(el('span', { class: 'cb-req-head', textContent: `REPAIRING ${helpTargetName(h.target)}` }), txt, el('span', { class: 'cb-help-prog' }, [fill]));
      return row;
    }
    if (crewActivity().who === c.id) {
      row.append(el('span', { class: 'cb-req-text dim', textContent: 'On watch: free for repairs after their turn.' }));
      return row;
    }
    const targets = helpTargets();
    if (!targets.length) {
      row.append(el('span', { class: 'cb-req-text dim', textContent: 'Ship sound: nothing to repair.' }));
      return row;
    }
    const sel = el('select', { class: 'cb-job-sel' }) as HTMLSelectElement;
    const pct = (t: string) => (t === 'hull' ? hull.get() : crew.state(t as CrewId).condition);
    for (const t of targets) sel.append(el('option', { value: t, textContent: `${helpTargetName(t)} · ${Math.round(pct(t))}%` }));
    const want = picked.get(c.id) ?? (targets.includes(c.id) ? c.id : targets[0]);
    if (targets.includes(want as never)) sel.value = want;
    sel.addEventListener('change', () => picked.set(c.id, sel.value));
    const b = el('button', { class: 'cb-btn cb-help', type: 'button', textContent: `ASK · ${formatCredits(HELP_COST)}` }) as HTMLButtonElement;
    b.disabled = wallet.get() < HELP_COST;
    b.title = b.disabled ? `Each job uses a part (${formatCredits(HELP_COST)}); you have ${formatCredits(wallet.get())}` : 'Uses one part; it tires them';
    b.addEventListener('click', () => { if (askForHelp(c.id, sel.value as never)) picked.delete(c.id); renderCards(); });
    row.append(el('span', { class: 'cb-req-head', textContent: 'ASK TO REPAIR' }), el('div', { class: 'cb-job-pick' }, [sel, b]));
    return row;
  }
  const helpEls = new Map<CrewId, { fill: HTMLElement; txt: HTMLElement }>();
  function paintHelp() {
    for (const [id, e] of helpEls) {
      const h = crewHelp(id);
      if (!h?.working) continue;
      e.fill.style.width = `${Math.round((1 - h.left / h.total) * 100)}%`;
      e.txt.textContent = `Back in ${Math.ceil(h.left / 1000)} s`;
    }
  }
  function renderCards() {
    bubbleEls.clear();
    helpEls.clear();
    cards.replaceChildren(...CREW.map(card));
    paintBubbles();
    paintHelp();
  }
  function paintBubbles() {
    const live = crewBubbles();
    for (const [id, elB] of bubbleEls) {
      const b = live.get(id);
      const text = b?.text ?? '';
      if (elB.textContent !== text) {
        elB.textContent = text;
        if (text) { elB.classList.remove('pop'); void elB.offsetWidth; elB.classList.add('pop'); }
      }
      elB.classList.toggle('show', Boolean(text));
    }
  }

  /* ---- who is in control: the cards mark it, refresh them when it changes ---- */
  let lastLevelKey = '';
  function checkControl() {
    const key = `${isShiftRunning()}|${crewActivity().who}|${crewActivity().next}`;
    if (key !== lastLevelKey) { lastLevelKey = key; renderCards(); }
  }

  let timer: number | undefined;
  function start() {
    window.clearInterval(timer);
    timer = window.setInterval(() => {
      if (!d.isOpen()) { window.clearInterval(timer); ship.stop(); return; }
      checkControl();
      paintNext();
      paintHelp();
      ship.sync();
      paintBubbles();
    }, 500);
  }

  bus.on((e) => {
    if (!d.isOpen()) return;
    if (e.type === 'crew' || e.type === 'wallet' || (e.type === 'hull' && !isShiftRunning())) renderCards();
    if (e.type === 'crew-bubble') paintBubbles();
    if (e.type === 'crew' || e.type === 'shift') ship.sync();
  });
  renderCards();
  paintNext();
  return d.root;
}
