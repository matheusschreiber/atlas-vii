/**
 * CONTACT: when the ATLAS-VII passes another ship on her lane, a tab lights up on the right edge.
 * Open it for the other ship's colours and two orders: ATTACK or WAVE (campaign.ts decides what
 * happens). The tab goes away when the ship has passed, or a little after you have dealt with it.
 */
import { bus, el } from './utils';
import { sfx } from './sfx';
import { hull } from './shift';
import { ATTACK_HULL, attackContact, campaign, canWinFight, currentContact, waveContact } from './campaign';
import { emblemSvg, leaderSvg } from './leaders';
import { OURS, regime } from './sector';

export function initContact() {
  const tab = el('button', { class: 'contact-tab', type: 'button', hidden: true, ariaLabel: 'Ship contact' } as any, [
    el('span', { class: 'ct-lamp' }),
    el('span', { class: 'ct-label', textContent: 'CONTACT' }),
  ]) as HTMLButtonElement;
  const panel = el('div', { class: 'contact-panel', role: 'dialog', ariaLabel: 'Ship contact' } as any);
  document.body.append(tab, panel);

  let open = false;
  const setOpen = (v: boolean) => {
    open = v;
    panel.classList.toggle('open', v);
    tab.classList.toggle('open', v);
    if (v) { bus.emit({ type: 'edge-panel', source: 'contact' }); paint(); }
  };
  tab.addEventListener('click', () => { sfx.tick(); setOpen(!open); });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open) setOpen(false); });

  function paint() {
    const c = currentContact();
    tab.hidden = !c;
    if (!c) { setOpen(false); panel.replaceChildren(); return; }
    const rg = regime(c.regime);
    const ours = c.regime === OURS;
    tab.style.setProperty('--ct', rg.color);
    tab.classList.toggle('hostile', !ours && !c.result);
    panel.style.setProperty('--ct', rg.color);

    const face = el('span', { class: 'ct-face' });
    face.innerHTML = leaderSvg(c.regime, 'ct-face-svg', true);
    const flag = el('span', { class: 'ct-flag' });
    flag.innerHTML = emblemSvg(c.regime);
    const rel = campaign.relation(c.regime);

    const head = el('div', { class: 'ct-head' }, [
      face,
      el('div', { class: 'ct-id' }, [
        el('span', { class: 'ct-kind', textContent: ours ? 'FRIENDLY · DIRECTORATE NAVY' : `${rg.short} WARSHIP · ON YOUR LANE` }),
        el('span', { class: 'ct-name' }, [flag, el('span', { textContent: c.name })]),
        el('span', { class: 'ct-rel', textContent: ours ? `${rg.leader}’s navy` : `${rg.name} · relations ${rel > 0 ? '+' : ''}${rel}` }),
      ]),
    ]);
    if (c.result) {
      panel.replaceChildren(head, el('div', { class: `ct-result tone-${c.tone}`, textContent: c.result }));
      return;
    }
    const strong = canWinFight();
    const attack = el('button', { class: `ct-btn attack${strong ? '' : ' risky'}`, type: 'button', disabled: ours } as any, [
      el('span', { class: 'ct-btn-t', textContent: 'ATTACK' }),
      el('span', { class: 'ct-btn-s', textContent: ours ? 'a Directorate ship: that is mutiny' : strong ? 'hull strong enough: she goes down' : `hull under ${ATTACK_HULL}%: you will be shut down` }),
    ]);
    const wave = el('button', { class: 'ct-btn wave', type: 'button' }, [
      el('span', { class: 'ct-btn-t', textContent: ours ? 'SALUTE' : 'WAVE' }),
      el('span', { class: 'ct-btn-s', textContent: ours ? 'show the flag' : 'friendly colours · relations up' }),
    ]);
    attack.addEventListener('click', () => attackContact());
    wave.addEventListener('click', () => { sfx.tick(); waveContact(); });
    panel.replaceChildren(
      head,
      el('div', { class: 'ct-hull' }, [
        el('span', { textContent: 'YOUR HULL' }),
        el('b', { className: strong ? 'ok' : 'bad', textContent: `${Math.round(hull.get())}%` }),
        el('span', { class: 'ct-need', textContent: `${ATTACK_HULL}% to win a fight` }),
      ]),
      el('div', { class: 'ct-btns' }, [attack, wave]),
    );
  }

  bus.on((e) => {
    if (e.type === 'edge-panel' && e.source !== 'contact' && open) setOpen(false);
    if (e.type === 'contact') {
      paint();
      if (e.source === 'new') { tab.classList.remove('pop'); void tab.offsetWidth; tab.classList.add('pop'); }
    } else if (e.type === 'hull' && open) paint();
  });
  paint();
}
