/**
 * The end of a Directorate campaign: the sector is ours (every rival regime
 * has fallen), or the Directorate has fallen (down to one planet or none).
 * A dossier is laid on the desk with the final chart of the sector, the
 * campaign in numbers, how the planets were won (aid or force), the crew who
 * stayed, and an epilogue that depends on all of it. NEW CAMPAIGN starts the
 * sector over; rank, credits, the hold's upgrades and the crew carry on.
 */
import { bus, el } from './utils';
import { sfx } from './sfx';
import { CREW, crew, trustLabel } from './crew';
import { campaign, markEndingShown, newCampaign } from './campaign';
import { chartSvg } from './sectorchart';
import { leaderSvg } from './leaders';
import { OURS, PLANETS, REGIMES, regime } from './sector';
import { formatCredits, isShiftRunning, service } from './shift';
import { RANKS, titleCase } from './ranks';

function epilogue(won: boolean, force: number, aid: number): string {
  const total = force + aid;
  const hard = total > 0 && force / total >= 0.6;
  const soft = total > 0 && aid / total >= 0.6;
  if (won) {
    if (hard) return 'The sector is the Directorate’s. Garrisons stand on every world you took, and the posters go up faster than they are torn down. The people obey. They do not forget.';
    if (soft) return 'The sector is the Directorate’s. On the worlds you won, they still talk about the grain ships and the medicine crates. For now, the banner flies willingly.';
    return 'The sector is the Directorate’s, won with bread on some worlds and guns on others. The Director calls it unity. History will call it something else.';
  }
  if (hard) return 'The Directorate has fallen. The worlds you took by force were the first to turn, and they turned fast. The ATLAS-VII flies on, under no one’s banner.';
  return 'The Directorate has fallen. Its flags come down one planet at a time. The ATLAS-VII is a ship without a regime now, and her crew start to wonder what that makes them.';
}

function show() {
  const over = campaign.over();
  if (!over || document.querySelector('.cp-ending')) return;
  if (isShiftRunning() || document.querySelector('.shift-report, .cm-overlay')) { window.setTimeout(show, 1500); return; }
  const t = campaign.totals();
  const ours = campaign.held(OURS);
  const days = Math.max(1, Math.round((Date.now() - t.started) / 86400000));
  sfx.promotion();

  const map = el('div', { class: 'cp-map' });
  map.innerHTML = chartSvg();
  const face = el('span', { class: 'cp-face' });
  face.innerHTML = leaderSvg(OURS, 'cp-face-svg');
  const fact = (k: string, v: string) => el('div', { class: 'cp-fact' }, [el('span', { class: 'cp-fact-v', textContent: v }), el('span', { class: 'cp-fact-k', textContent: k })]);
  const crewList = el('ul', { class: 'cp-crew' }, CREW.map((c) => {
    const st = crew.state(c.id);
    return el('li', { className: st.away ? 'away' : '' }, [
      el('span', { textContent: c.name }),
      el('span', { class: 'cp-crew-s', textContent: st.away ? `left the ship at ${st.awayAt ?? 'a port'}` : `stayed aboard · ${trustLabel(st.trust).label.toLowerCase()}` }),
    ]);
  }));
  const regimes = el('div', { class: 'cp-regimes' }, REGIMES.map((r) => {
    const n = campaign.held(r.id);
    const s = el('span', { class: `cp-rg${n ? '' : ' fallen'}`, textContent: `${r.short} ${n ? `${n}` : '✕'}` });
    s.style.setProperty('--rc', r.rgb);
    return s;
  }));

  const again = el('button', { class: 'sr-btn sr-again', type: 'button', textContent: '▶ NEW CAMPAIGN' });
  const close = el('button', { class: 'sr-btn sr-close', type: 'button', textContent: 'CLOSE' });
  const card = el('div', { class: `cp-card ${over.won ? 'won' : 'lost'}`, role: 'dialog', ariaLabel: 'Campaign over' } as any, [
    el('div', { class: 'cp-head' }, [
      face,
      el('div', {}, [
        el('div', { class: 'cp-kicker', textContent: `${regime(OURS).name} · CAMPAIGN Nº ${campaign.no()} · THE CORVANE SECTOR` }),
        el('div', { class: 'cp-title', textContent: over.won ? 'The Sector Is Ours' : 'The Directorate Has Fallen' }),
        el('div', { class: 'cp-sub', textContent: over.won ? `Every rival regime has fallen. ${titleCase(RANKS[service.rank()].title)} of the ATLAS-VII, the Director thanks you.` : 'Too many planets lost. Command has gone silent.' }),
      ]),
      el('span', { class: 'cp-stamp', textContent: over.won ? 'VICTORY' : 'FALLEN' }),
    ]),
    map,
    regimes,
    el('div', { class: 'cp-facts' }, [
      fact('PLANETS HELD', `${ours} / ${PLANETS.length}`),
      fact('WON BY AID', String(t.wonAid)),
      fact('TAKEN BY FORCE', String(t.wonForce)),
      fact('LOST', String(t.lost)),
      fact('ORDERS CARRIED OUT', `${t.ordersDone}`),
      fact('TRIBUTE', formatCredits(t.tribute)),
      fact('WATCHES STOOD', String(t.shifts)),
      fact('DAYS', String(days)),
    ]),
    el('p', { class: 'cp-epilogue', textContent: epilogue(over.won, t.wonForce, t.wonAid) }),
    el('div', { class: 'cp-crew-h', textContent: 'THE CREW' }),
    crewList,
    el('div', { class: 'sr-actions' }, [close, again]),
  ]);
  const overlay = el('div', { class: 'cp-ending' }, [card]);
  document.body.append(overlay);
  markEndingShown();
  const dismiss = () => { overlay.classList.add('closing'); window.setTimeout(() => overlay.remove(), 200); };
  close.addEventListener('click', () => { sfx.tick(); dismiss(); });
  again.addEventListener('click', () => { dismiss(); newCampaign(); });
  again.focus();
}

export function initEnding() {
  bus.on((e) => { if (e.type === 'campaign-over') window.setTimeout(show, 1200); });
  const over = campaign.over();
  if (over && !over.shown) window.setTimeout(show, 2500);
}
