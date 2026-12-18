/**
 * Clearance UI (progression, see ranks.ts):
 *  - rank insignia beside the ATLAS-VII brand, with progress to the next rank
 *  - RESTRICTED cover plates bolted over the tiles the operator is not
 *    cleared for yet; a promotion unbolts them (once the report is closed)
 *  - training triggers for faults above the operator's rank are locked
 */
import { bus, el } from './utils';
import { sfx } from './sfx';
import { RANKS, rankIndex, requiredRank, tileRank } from './ranks';
import { service } from './shift';
import type { Pattern } from './faults';

/* ---- insignia -------------------------------------------------------------- */

/** Sleeve insignia: a bar for cadets, then chevrons, a rocker for chiefs, a star for commanders. */
function insigniaSvg(i: number): string {
  const chevron = (y: number) => `<path d="M5 ${y + 5} L12 ${y} L19 ${y + 5}"/>`;
  let body = '';
  if (i === 0) body = '<path d="M6 12h12"/>';
  else if (i <= 3) for (let k = 0; k < i; k++) body += chevron(5 + k * 5 + (3 - i) * 2.5);
  else if (i === 4) body = chevron(3) + chevron(8) + chevron(13) + '<path d="M5 18 Q12 23 19 18"/>';
  else body = '<path class="ins-star" d="M12 3.5l2.5 5.3 5.8.7-4.3 4 1.1 5.7L12 16.4l-5.1 2.8 1.1-5.7-4.3-4 5.8-.7z"/>';
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
}

export function createRankBadge(): HTMLElement {
  const badge = el('div', { class: 'rank-badge' });
  const icon = el('span', { class: 'rb-icon' });
  const name = el('span', { class: 'rb-name' });
  const fill = el('span', { class: 'rb-fill' });
  // a typed paper label screwed to the panel: stamped insignia, typed rank, progress in ink
  badge.append(
    el('span', { class: 'rb-screw' }),
    icon,
    el('span', { class: 'rb-text' }, [
      el('span', { class: 'rb-k', textContent: 'CLEARANCE' }),
      name,
      el('span', { class: 'rb-bar' }, [fill]),
    ]),
    el('span', { class: 'rb-screw' }),
  );
  const paint = () => {
    const xp = service.xp();
    const i = rankIndex(xp);
    const next = RANKS[i + 1];
    icon.innerHTML = insigniaSvg(i);
    name.textContent = RANKS[i].title;
    fill.style.width = next ? `${Math.min(100, ((xp - RANKS[i].xp) / (next.xp - RANKS[i].xp)) * 100)}%` : '100%';
    badge.dataset.rank = String(i);
    badge.title = `${RANKS[i].title} · ${xp.toLocaleString('en-US')} service points`
      + (next ? ` · ${(next.xp - xp).toLocaleString('en-US')} more to ${next.title}` : ' · highest clearance');
  };
  bus.on((e) => {
    if (e.type === 'xp') paint();
    if (e.type === 'rank') { badge.classList.remove('promoted'); void badge.offsetWidth; badge.classList.add('promoted'); }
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
      el('span', { class: 'rp-stamp', textContent: 'RESTRICTED' }),
      el('span', { class: 'rp-note', textContent: `CLEARANCE · ${RANKS[rankNeeded].title}` }),
    ]),
  ]);
}

/** Unscrew the four bolts one by one, then let the plate drop away. */
function unbolt(p: HTMLElement, delay: number) {
  window.setTimeout(() => {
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
  let shownRank = service.rank();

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
  const reveal = () => {
    const r = service.rank();
    if (r <= shownRank) return;
    if (document.querySelector('.shift-report')) { window.setTimeout(reveal, 400); return; }
    shownRank = r;
    let delay = 500;
    for (const t of tiles()) {
      const p = t.querySelector<HTMLElement>(':scope > .restricted-plate');
      if (!p || tileRank(t.dataset.tileId!) > r) continue;
      t.classList.remove('restricted');
      unbolt(p, delay);
      delay += 1700;
    }
    lockTriggers();
  };
  bus.on((e) => { if (e.type === 'rank') { sfx.promotion(); window.setTimeout(reveal, 600); } });
}
