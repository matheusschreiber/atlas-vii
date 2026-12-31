/**
 * Clearance UI (progression, see ranks.ts):
 *  - rank insignia beside the ATLAS-VII brand, with progress to the next rank
 *    and its three milestone ribbons; a promotion swaps the insignia once its
 *    commission is filed (promotion.ts). A click opens the manual at the ranks
 *  - RESTRICTED cover plates bolted over the tiles the operator is not
 *    cleared for yet; a promotion unbolts them once its commission is filed
 *  - training triggers for faults above the operator's rank are locked
 */
import { bus, el } from './utils';
import { sfx } from './sfx';
import { RANKS, insigniaSvg, requiredRank, ribbonsInBand, tileRank } from './ranks';
import { service } from './shift';
import type { Pattern } from './faults';

export function createRankBadge(onClick: () => void): HTMLElement {
  const badge = el('button', { class: 'rank-badge', type: 'button' });
  badge.addEventListener('click', onClick);
  const icon = el('span', { class: 'rb-icon' });
  const name = el('span', { class: 'rb-name' });
  const fill = el('span', { class: 'rb-fill' });
  // a tick at each quarter: inked once its ribbon is earned
  const ticks = [1, 2, 3].map((q) => { const t = el('span', { class: 'rb-tick' }); t.style.left = `${q * 25}%`; return t; });
  // a typed paper label screwed to the panel: stamped insignia, typed rank, progress in ink
  badge.append(
    el('span', { class: 'rb-screw' }),
    icon,
    el('span', { class: 'rb-text' }, [
      el('span', { class: 'rb-k', textContent: 'CLEARANCE' }),
      name,
      el('span', { class: 'rb-bar' }, [fill, ...ticks]),
    ]),
    el('span', { class: 'rb-screw' }),
  );
  const paint = () => {
    const xp = service.xp();
    const i = service.filedRank();          // the insignia worn: a promotion shows once it is filed
    const pending = service.rank() > i;
    const next = RANKS[i + 1];
    icon.innerHTML = insigniaSvg(i);
    name.textContent = RANKS[i].title;
    fill.style.width = next && !pending ? `${Math.min(100, ((xp - RANKS[i].xp) / (next.xp - RANKS[i].xp)) * 100)}%` : '100%';
    const held = pending ? 3 : ribbonsInBand(xp);
    ticks.forEach((t, k) => t.classList.toggle('on', k < held));
    badge.dataset.rank = String(i);
    badge.title = `${RANKS[i].title} · pay grade ×${RANKS[i].pay.toFixed(2)} · ${xp.toLocaleString('en-US')} service points`
      + (pending ? ' · promotion waiting: see the Captain' : next ? ` · ${(next.xp - xp).toLocaleString('en-US')} more to ${next.title} · ${held}/3 ribbons` : ' · highest clearance')
      + ' · click for the ranks in the manual';
    badge.setAttribute('aria-label', `Clearance: ${RANKS[i].title}. Open the ranks in the manual`);
  };
  bus.on((e) => {
    if (e.type === 'xp') paint();
    if (e.type === 'ribbon') { badge.classList.remove('ribboned'); void badge.offsetWidth; badge.classList.add('ribboned'); }
    if (e.type === 'rank-filed') {
      // the old insignia comes off, the new one is stamped on
      icon.classList.add('swap-out');
      window.setTimeout(() => {
        paint();
        icon.classList.remove('swap-out');
        icon.classList.add('swap-in');
        badge.classList.remove('promoted'); void badge.offsetWidth; badge.classList.add('promoted');
        sfx.clunk();
        window.setTimeout(() => icon.classList.remove('swap-in'), 700);
      }, 450);
    }
  });
  paint();
  return badge;
}

/* ---- restricted tiles --------------------------------------------------------- */

function plate(rankNeeded: number): HTMLElement {
  return el('div', { class: 'restricted-plate', role: 'note', ariaLabel: `Restricted: needs ${RANKS[rankNeeded].title} clearance` } as any, [
    el('span', { class: 'rp-bolt tl' }), el('span', { class: 'rp-bolt tr' }),
    el('span', { class: 'rp-bolt bl' }), el('span', { class: 'rp-bolt br' }),
    el('span', { class: 'rp-body' }, [
      el('span', { class: 'rp-stencil', textContent: 'RESTRICTED' }),
      el('span', { class: 'rp-note', textContent: `CLEARANCE · ${RANKS[rankNeeded].title}` }),
    ]),
  ]);
}

/** Unscrew the four bolts one by one, then let the plate drop away. */
function unbolt(p: HTMLElement, delay: number) {
  window.setTimeout(() => {
    if (!p.isConnected) return;   // bolted shut again meanwhile
    const bolts = [...p.querySelectorAll<HTMLElement>('.rp-bolt')];
    bolts.forEach((b, k) => window.setTimeout(() => { b.classList.add('out'); sfx.ratchet(); }, k * 260));
    window.setTimeout(() => {
      p.classList.add('drop');
      sfx.plateDrop();
      window.setTimeout(() => p.remove(), 950);
    }, bolts.length * 260 + 250);
  }, delay);
}

export function initClearance() {
  const tiles = () => [...document.querySelectorAll<HTMLElement>('.dash > .tile[data-tile-id]')];
  let shownRank = service.filedRank();

  // bolt a plate over every tile above the current clearance
  for (const t of tiles()) {
    const need = tileRank(t.dataset.tileId!);
    if (need > shownRank) { t.classList.add('restricted'); t.append(plate(need)); }
  }

  // training triggers: locked above the operator's rank
  const lockTriggers = () => {
    const r = service.rank();
    document.querySelectorAll<HTMLButtonElement>('.fault-item[data-fault]').forEach((b) => {
      const need = requiredRank(b.dataset.fault as Pattern);
      const locked = need > r;
      b.disabled = locked;
      b.classList.toggle('locked', locked);
      b.dataset.clearance = locked ? RANKS[need].title : '';
      b.title = locked ? `Needs ${RANKS[need].title} clearance` : '';
    });
  };
  lockTriggers();

  // a promotion: unbolt the newly cleared tiles once the report is out of the way
  // (a lower rank, from DEV CONTROLS, bolts them shut again)
  const reveal = () => {
    const r = service.filedRank();
    if (r === shownRank) return;
    const lower = r < shownRank;
    shownRank = r;
    if (lower) {
      for (const t of tiles()) {
        const need = tileRank(t.dataset.tileId!);
        if (need <= r || t.classList.contains('restricted')) continue;
        t.querySelector(':scope > .restricted-plate')?.remove();   // one still dropping away
        t.classList.add('restricted');
        t.append(plate(need));
      }
      return;
    }
    let delay = 500;
    for (const t of tiles()) {
      const p = t.querySelector<HTMLElement>(':scope > .restricted-plate');
      if (!p || !t.classList.contains('restricted') || tileRank(t.dataset.tileId!) > r) continue;
      t.classList.remove('restricted');
      unbolt(p, delay);
      delay += 1700;
    }
  };
  bus.on((e) => { if (e.type === 'rank-filed') { lockTriggers(); window.setTimeout(reveal, 900); } });
}
