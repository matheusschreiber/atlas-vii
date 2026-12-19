/**
 * CREW drawer (right edge, key C), updated live while open:
 *  1. a row of three cards, one per crew member: portrait (with a speech
 *     bubble when they talk to whoever has the console), trust, station
 *     condition, rest and what they need right now;
 *  2. the ship's status: who is in control and for how long, hull integrity,
 *     and what is going on (a situation, a repair, all quiet), with a deck
 *     map of the stations;
 *  3. the log of the crew watches since your last shift.
 */
import { bus, cabinPower, el } from './utils';
import { createSideDrawer } from './sidedrawer';
import { formatCredits, hull, info, isShiftRunning, shiftTimeLeft, wallet } from './shift';
import { activeFaults, type Pattern } from './faults';
import { CREW, cheerButton, crew, crewActivity, crewBubbles, crewInfo, payRequest, trustLabel, type CrewId, type CrewInfo } from './crew';
import { portraitSvg } from './crew-portraits';
import { repairStatus } from './repairs';

/** Deck map of the ATLAS-VII (side view, bow to the right) with each crew station. */
const STATIONS: Record<CrewId, string> = {
  okafor: 'M150 34 L176 40 Q190 50 176 60 L150 66 Z',                                  // flight deck, the bow
  rios: 'M96 30 L150 34 L150 66 L96 70 Z M118 30 L118 18 M110 14 Q118 4 126 14 Z',     // sensor bay, amidships
  holt: 'M44 34 L96 30 L96 70 L44 66 Z',                                               // engine room, aft
};
const level = (pct: number) => (pct >= 70 ? 'ok' : pct >= 40 ? 'warn' : 'bad');

function deckSvg(inControl: CrewId | null): string {
  const secs = (Object.keys(STATIONS) as CrewId[]).map((k) => {
    const s = crew.state(k);
    return `<path d="${STATIONS[k]}" class="cb-sec ${s.away ? 'dim' : level(s.condition)}${k === inControl ? ' active' : ''}"/>`;
  }).join('');
  return `<svg viewBox="0 0 200 100" class="cb-ship" aria-hidden="true">
    <path d="M0 50 H200" class="cb-axis"/>
    <path d="M44 38 L22 34 L14 44 L14 56 L22 66 L44 62 Z" class="cb-sec dim"/>
    <path d="M18 44 L4 40 M18 56 L4 60" class="cb-axis"/>
    <path d="M44 30 L150 30 L178 38 Q194 50 178 62 L150 70 L44 70 Z" class="cb-hullline ${level(hull.get())}"/>
    ${secs}
    ${[60, 78, 108, 136].map((x) => `<circle cx="${x}" cy="50" r="3" class="cb-port"/>`).join('')}
    <text x="70" y="88" text-anchor="middle" class="cb-deck-lbl">ENGINE</text>
    <text x="123" y="88" text-anchor="middle" class="cb-deck-lbl">SENSORS</text>
    <text x="168" y="88" text-anchor="middle" class="cb-deck-lbl">FLIGHT</text>
  </svg>`;
}

function bar(label: string, pct: number, kind = '') {
  const fill = el('span', { class: 'cb-fill' });
  fill.style.width = `${Math.max(0, Math.min(100, pct))}%`;
  const b = el('span', { class: `cb-bar ${kind}` }, [fill]);
  b.dataset.level = level(pct);
  return el('div', { class: 'cb-stat' }, [el('span', { class: 'cb-lbl', textContent: label }), b, el('span', { class: 'cb-val', textContent: `${Math.round(pct)}%` })]);
}
const mmss = (ms: number) => { const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export function createCrewBoard(): HTMLElement {
  const d = createSideDrawer({
    id: 'crew', label: 'CREW', key: 'C', ariaLabel: 'Crew', side: 'right',
    onOpen: () => { renderCards(); renderStatus(); renderLog(); start(); },
  });
  d.tray.classList.add('cb-tray');
  const cards = el('div', { class: 'cb-cards' });
  const status = el('section', { class: 'cb-status-panel' });
  const log = el('section', { class: 'cb-watch' });
  d.tray.append(
    el('div', { class: 'side-head' }, [
      el('span', { class: 'side-title', textContent: 'CREW' }),
      el('span', { class: 'side-sub', textContent: 'Three crew members share the ATLAS-VII with you. Help them and they will help you.' }),
    ]),
    cards,
    status,
    log,
  );

  /* ---- the three cards ---- */
  const bubbleEls = new Map<CrewId, HTMLElement>();
  function card(c: CrewInfo): HTMLElement {
    const s = crew.state(c.id);
    const t = trustLabel(s.trust);
    const act = crewActivity();
    const inControl = !isShiftRunning() && act.who === c.id;
    const root = el('article', { class: `cb-card${s.away ? ' away' : ''}${inControl ? ' in-control' : ''}` });
    root.style.setProperty('--cc', c.color);
    root.title = `${c.watchStyle}\n${c.helps}`;

    const speech = el('div', { class: 'cb-bubble' });
    bubbleEls.set(c.id, speech);
    const face = el('div', { class: 'cb-portrait' });
    face.innerHTML = portraitSvg(c.id, 'cb-face');

    const req = el('div', { class: 'cb-req' });
    if (s.away) {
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
        ...(inControl && !s.away ? [el('span', { class: 'cb-onwatch', textContent: 'IN CONTROL' })] : []),
      ]),
      el('span', { class: 'cb-name', textContent: c.name }),
      el('span', { class: 'cb-role', textContent: `${c.role} · ${c.station}` }),
      el('span', { class: `cb-trust tone-${t.tone}`, textContent: t.label }),
      el('div', { class: 'cb-stats' }, [bar('STATION', s.condition), bar('REST', s.rest), bar('TRUST', s.trust, 'trust')]),
      req,
    );
    return root;
  }
  function renderCards() {
    bubbleEls.clear();
    cards.replaceChildren(...CREW.map(card));
    paintBubbles();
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

  /* ---- ship status (live) ---- */
  const faultSince = new Map<Pattern, number>();
  bus.on((e) => {
    if (e.type === 'fault-started') faultSince.set(e.source as Pattern, performance.now());
    if (e.type === 'fault-ended') faultSince.delete(e.source as Pattern);
  });
  let lastLevelKey = '';
  function renderStatus() {
    const onShift = isShiftRunning();
    const act = crewActivity();
    const controller = onShift ? null : crewInfo(act.who);
    const h = hull.get();
    const faults = activeFaults();

    // what is going on
    type Row = { kind: string; tone: string; title: string; detail: string; progress?: number; cheer?: boolean };
    const rows: Row[] = [];
    if (onShift || cabinPower.on) {
      for (const f of faults) {
        const fi = info(f);
        const since = faultSince.get(f);
        rows.push({
          kind: onShift ? 'SITUATION' : 'TRAINING', tone: fi.severity === 'critical' ? 'bad' : 'warn',
          title: `${fi.label} · ${fi.code}`, detail: `${fi.severity.toUpperCase()} · YOU${since ? ` · ${Math.round((performance.now() - since) / 1000)} s` : ''}`,
        });
      }
    } else {
      const a = act.activity;
      if (a.kind === 'situation') {
        rows.push({ kind: 'SITUATION', tone: a.fault.severity === 'critical' ? 'bad' : 'warn', title: `${a.fault.label} · ${a.fault.code}`,
          detail: `${a.fault.severity.toUpperCase()} · ${controller!.call} working on it · ${Math.round((a.total - a.left) / 1000)} s${a.cheers ? ` · cheered ×${a.cheers}` : ''}`, progress: 1 - a.left / a.total, cheer: true });
      } else if (a.kind === 'repair') {
        rows.push({ kind: 'REPAIR', tone: 'info', title: 'HULL SEAM', detail: `${controller!.call} patching it`, progress: 1 - a.left / a.total });
      }
    }
    const rep = repairStatus();
    if (rep) rows.push({ kind: 'REPAIR', tone: 'info', title: `${rep.title} · ${rep.target}`, detail: `YOU · ${rep.detail}` });
    const left = crew.leftover();
    if (left && !onShift) rows.push({ kind: 'WAITING', tone: 'warn', title: info(left.fault).label, detail: `left half-done by ${crewInfo(left.who).call} · opens your next shift` });
    if (!rows.length) rows.push({ kind: 'NOMINAL', tone: 'ok', title: onShift ? 'All systems steady' : 'All quiet', detail: onShift ? 'on shift' : `${controller!.call} has the console` });

    const fill = el('span', { class: 'cb-fill' });
    fill.style.width = `${h}%`;
    const integ = el('span', { class: 'cb-bar big' }, [fill]);
    integ.dataset.level = level(h);
    const deck = el('div', { class: 'cb-shipbox' });
    deck.innerHTML = deckSvg(controller?.id ?? null);

    status.replaceChildren(
      el('div', { class: 'cb-sec-head', textContent: 'SHIP STATUS · LIVE' }),
      el('div', { class: 'cb-status-grid' }, [
        el('div', { class: 'cb-status-main' }, [
          el('div', { class: 'cb-control' }, [
            el('span', { class: 'cb-lbl', textContent: 'IN CONTROL' }),
            el('span', { class: 'cb-control-who', textContent: controller ? controller.call : 'YOU' }),
            el('span', { class: 'cb-control-time', textContent: onShift ? `shift ends in ${mmss(shiftTimeLeft())}` : `watch ends in ${mmss(act.watchLeft)} · next: ${crewInfo(act.next).call}` }),
          ]),
          el('div', { class: 'cb-integ' }, [el('span', { class: 'cb-lbl', textContent: 'INTEGRITY' }), integ, el('span', { class: 'cb-integ-val', textContent: `${h.toFixed(1)}%` })]),
          ...rows.map((r) => {
            const row = el('div', { class: `cb-sit tone-${r.tone}` }, [
              el('span', { class: 'cb-sit-kind', textContent: r.kind }),
              el('span', { class: 'cb-sit-title', textContent: r.title }),
              el('span', { class: 'cb-sit-detail', textContent: r.detail }),
            ]);
            if (r.progress != null) {
              const p = el('span', { class: 'cb-sit-prog' }, [el('span', {})]);
              (p.firstChild as HTMLElement).style.width = `${Math.round(r.progress * 100)}%`;
              row.append(p);
            }
            if (r.cheer) row.append(cheerButton('cb-cheer'));
            return row;
          }),
        ]),
        deck,
      ]),
    );
    if (controller) status.style.setProperty('--cc', controller.color); else status.style.removeProperty('--cc');
    // the cards mark who is in control: refresh them when that changes
    const key = `${onShift}|${act.who}`;
    if (key !== lastLevelKey) { lastLevelKey = key; renderCards(); }
  }

  /* ---- watch log ---- */
  function renderLog() {
    const w = crew.watch();
    log.replaceChildren(
      el('div', { class: 'cb-sec-head', textContent: 'CREW WATCH LOG · since your last shift' }),
      w.events.length
        ? el('ol', { class: 'cb-log' }, [...w.events].reverse().slice(0, 14).map((e) => el('li', { className: `tone-${e.tone}${e.handover ? ' cb-log-handover' : ''}` }, [
          el('span', { class: 'cb-log-t', textContent: new Date(e.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) }),
          el('span', { class: 'cb-log-who', textContent: e.handover ? '⇄' : crewInfo(e.who).initials }),
          el('span', { textContent: e.text + (e.hull ? ` · ${e.hull > 0 ? '+' : ''}${e.hull.toFixed(1)}% hull` : '') + (e.credits ? ` · ${e.credits > 0 ? '+' : '−'}$${Math.abs(e.credits)}` : '') }),
        ])))
        : el('div', { class: 'cb-watch-sub', textContent: 'Quiet so far.' }),
    );
  }

  let timer: number | undefined;
  function start() {
    window.clearInterval(timer);
    timer = window.setInterval(() => {
      if (!d.isOpen()) { window.clearInterval(timer); return; }
      renderStatus();
      paintBubbles();
    }, 500);
  }

  bus.on((e) => {
    if (!d.isOpen()) return;
    if (e.type === 'crew' || e.type === 'wallet') { renderCards(); renderLog(); }
    if (e.type === 'crew-bubble') paintBubbles();
    if (e.type === 'hull' || e.type === 'fault-started' || e.type === 'fault-ended') renderStatus();
  });
  renderCards();
  renderStatus();
  renderLog();
  return d.root;
}
