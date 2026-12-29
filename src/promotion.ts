/**
 * Promotion ceremony (rewards todo, section 9). Once the shift report that
 * brought a promotion is closed (and no shift is running), the Captain comes
 * on the radio, and a signed commission certificate is laid on the desk:
 * the new rank, its insignia in a wax seal, the new pay grade, the bounty
 * paid and what it clears. FILE IN LOGBOOK slides it into the STATS drawer;
 * only then is the old insignia on the rank label swapped for the new one
 * and the RESTRICTED plates unbolted (clearance.ts listens for 'rank-filed').
 *
 * A promotion not filed yet (the page was closed mid-ceremony) is held on
 * the next visit.
 */
import { bus, el } from './utils';
import { sfx } from './sfx';
import { DELEGATE_RANK, MANEUVER_RANK, RANKS, insigniaSvg, listTiles, titleCase, unlocksAt } from './ranks';
import { formatCredits, info, isShiftRunning, service } from './shift';
import { crewRadio } from './feedback';
import { emblemSvg } from './leaders';

export const CAPTAIN = 'CAPT. A. MAREN';

const CAPTAIN_LINES: Record<number, string> = {
  1: 'Operator. You have kept my ship in one piece long enough. You are an Operator now: your commission is on your desk.',
  2: 'Good work at that console. Technician, effective now. Sign for it and file it.',
  3: 'Engineer. The crew trusts your hands on that panel, and so do I. Your papers are on the desk.',
  4: 'Chief. Not many make it this far on the ATLAS-VII. The commission is yours: wear it well.',
  5: 'Bosun. You know every bolt on this ship, and which ones lie. Your papers are on the desk.',
  6: 'Quartermaster. When the crew is in doubt, they look at you now. Your commission is on the desk.',
  7: 'Officer. The Director signed this one personally. Your commission is on the desk.',
  8: 'Lieutenant. The crew salutes you now, so stand up straight. The bridge is yours when I am off it.',
  9: 'Captain. The ship is getting crowded with those, so mind whose chair you sit in. One step left, and you know which.',
  10: 'Commander. There is nothing more I can teach you. It has been an honour. Your commission is on the desk.',
};

const dateText = (at: number | null) => at == null ? 'on record' : new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

/** The certificate itself; also used, small, in the logbook. */
export function certificate(rank: number, at: number | null, shiftNo: number | null): HTMLElement {
  const r = RANKS[rank];
  const seal = el('span', { class: 'cm-seal' });
  seal.innerHTML = insigniaSvg(rank);
  const u = unlocksAt(rank);
  const perks: string[] = [
    `Pay grade ×${r.pay.toFixed(2)}: tribute and Command’s order rewards pay more.`,
    `Commission bounty of ${formatCredits(r.bounty)}, paid.`,
  ];
  if (u.faults.length) perks.push(`Cleared for ${u.faults.map((n) => `${info(n).code} ${info(n).label.toLowerCase()}`).join(', ')}.`);
  if (u.tiles.length) perks.push(`The ${listTiles(u.tiles)} panel${u.tiles.length > 1 ? 's are' : ' is'} unbolted.`);
  if (rank === MANEUVER_RANK) perks.push('Takeoffs and landings (II-5) are yours to fly.');
  if (rank === DELEGATE_RANK) perks.push('You may delegate takeoffs and landings to the crew.');
  return el('div', { class: 'cm-cert' }, [
    el('div', { class: 'cm-line', textContent: 'THE DIRECTORATE · FLEET SERVICE · ATLAS-VII' }),
    Object.assign(el('span', { class: 'cm-emblem' }), { innerHTML: emblemSvg('directorate') }),
    el('div', { class: 'cm-title', textContent: 'Commission' }),
    el('p', { class: 'cm-text', textContent: 'By order of the Captain, in the name of the Director, the operator of the ATLAS-VII is hereby promoted to the rank of' }),
    el('div', { class: 'cm-rank', textContent: titleCase(r.title) }),
    seal,
    el('ul', { class: 'cm-perks' }, perks.map((p) => el('li', { textContent: p }))),
    el('div', { class: 'cm-foot' }, [
      el('span', { class: 'cm-given', textContent: `Given aboard${shiftNo ? `, watch Nº ${String(shiftNo).padStart(3, '0')}` : ''} · ${dateText(at)}` }),
      el('span', { class: 'cm-sign' }, [el('span', { class: 'cm-sig', textContent: 'A. Maren' }), el('span', { class: 'cm-sig-k', textContent: 'CAPTAIN' })]),
    ]),
    el('span', { class: 'cm-motto', textContent: 'Order. Supply. Unity.' }),
  ]);
}

export function initPromotion() {
  let open = false;

  function ceremony() {
    if (open) return;
    const rank = service.rank();
    if (rank <= service.filedRank()) return;
    // wait for the report to close and the console to be free
    if (document.querySelector('.shift-report') || isShiftRunning()) { window.setTimeout(ceremony, 700); return; }
    open = true;
    const c = service.commissions().find((x) => x.rank === rank);
    sfx.promotion();
    crewRadio(CAPTAIN, 120, CAPTAIN_LINES[rank] ?? 'Congratulations. Your commission is on the desk.', 'good', { role: 'Captain · ATLAS-VII', to: 'OPERATOR', channel: 'general' });

    const overlay = el('div', { class: 'cm-overlay' });
    const cert = certificate(rank, c?.at ?? Date.now(), c?.shiftNo ?? null);
    const file = el('button', { class: 'sr-btn cm-file', type: 'button', textContent: 'FILE IN LOGBOOK' });
    const card = el('div', { class: 'cm-card', role: 'dialog', ariaLabel: 'Commission certificate' } as any, [cert, file]);
    overlay.append(card);
    document.body.append(overlay);
    window.setTimeout(() => sfx.clunk(), 650);   // the seal lands
    file.focus();

    const done = () => {
      if (file.disabled) return;
      file.disabled = true;
      window.removeEventListener('keydown', onKey, true);
      sfx.page();
      // slide it into the STATS drawer's handle
      const to = document.querySelector('.side-drawer.stats .side-handle')?.getBoundingClientRect();
      const from = card.getBoundingClientRect();
      if (to) {
        const dx = to.left + to.width / 2 - (from.left + from.width / 2);
        const dy = to.top + to.height / 2 - (from.top + from.height / 2);
        card.style.setProperty('--dx', `${dx}px`);
        card.style.setProperty('--dy', `${dy}px`);
      }
      overlay.classList.add('filing');
      window.setTimeout(() => {
        overlay.remove();
        open = false;
        service.fileCommission(rank);
        // more than one rank in one go is filed as the highest
        ceremony();
      }, 750);
    };
    // the button, a click beside the certificate, Escape or Enter: all of them file it
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' && e.key !== 'Enter') return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) done();
    };
    window.addEventListener('keydown', onKey, true);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) done(); });
    file.addEventListener('click', done);
  }

  bus.on((e) => { if (e.type === 'rank') window.setTimeout(ceremony, 600); });
  window.setTimeout(ceremony, 1500);   // a promotion left unfiled last visit
}
