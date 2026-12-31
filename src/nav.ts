/**
 * NAV drawer: the Corvane Sector and the Directorate's campaign in it
 * (campaign.ts). On top, the four regimes and how many planets each holds;
 * then the sector chart (sectorchart.ts) with every planet in its regime's
 * colour, the fleets and the ATLAS-VII; the ship's course and Command's
 * orders; and, while docked, the port card:
 *
 *  - the market board: buy and sell prices (with the regime's terms), the
 *    best price you know of elsewhere, shortages and contraband
 *  - the hold: a few slots, each lot's condition, upgrades at Directorate ports
 *  - plant the flag: win the planet over by aid or by force, with what it needs
 *  - lanes out: plot the next lane (also by clicking a neighbouring planet)
 *
 * Sector dispatches (captures, shortages, rebellions) are listed at the bottom.
 */
import { bus, el } from './utils';
import { sfx } from './sfx';
import { createSideDrawer } from './sidedrawer';
import { formatCredits, hull, isShiftRunning, stats, wallet } from './shift';
import {
  SLOT_UNITS, UPGRADES, adriftState, bestKnownSale, buy, buyFuel, buyUpgrade, fuel, campaign, colonize, colonizeTerms, condFactor, deliverOrder,
  ALLY_REL, abandonRescue, chooseRoute, routeOptions, answerDistress, detourState, distressCall, rescueTerms,
  AI_WATCH_S, dockedAt, dump, helmState, startJourney, heldOf, holdUnits, laneRival, newCampaign, plotCourse, regionOf, shipRegion, quote, reverseCourse, roomFor, sell, shipPosition, shipRival, type How,
} from './campaign';
import { OPEN_SPACE, chartSvg } from './sectorchart';
import { GOOD_COLOR, goodIcon, sectionIcon, type SectionIcon } from './icons';
import { emblemSvg, leaderSvg } from './leaders';
import { CW, CH, FLEET, lenText, GOODS, OURS, PLANETS, REGIMES, REGIONS, good, isFragile, isPatrol, laneBetween, neighbours, planet, regime, type GoodId, type PlanetId } from './sector';

const fmtNum = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, ''));
function fmtWatches(n: number): string {
  const r = Math.ceil(Math.max(0, n) * 4 - 1e-6) / 4;
  return `${fmtNum(r)} watch${r === 1 ? '' : 'es'}`;
}
/** Landed (or never left), but still on watch: the planet the ship lies at, closed to you until the shift ends. */
const waitingIn = (): PlanetId | null => (isShiftRunning() ? shipPosition().at : null);

const btn = (text: string, onClick: () => void, cls = '', disabled = false, title = '') => {
  const b = el('button', { class: `nv-btn ${cls}`, type: 'button', textContent: text, disabled, title });
  b.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
  return b;
};
const ownerTag = (id: PlanetId) => {
  const o = campaign.planet(id).owner;
  const t = el('span', { class: 'nv-owner', textContent: o ? regime(o).short : 'INDEPENDENT' });
  t.style.setProperty('--rc', o ? regime(o).rgb : '139, 145, 152');
  return t;
};

const pct = (n: number) => `${Math.round(n)} %`;
/** The tank as a bar, with a mark where a trip's need reaches. */
const fuelBar = (need = 0) => {
  const left = fuel.get();
  const fill = el('span', { class: 'nv-fuel-fill' });
  fill.style.width = `${left}%`;
  const mark = el('span', { class: 'nv-fuel-need', title: `This trip needs ${pct(need)}` });
  mark.style.left = `${Math.min(100, need)}%`;
  return el('span', { class: `nv-fuel-bar${left <= 20 || need > left + 0.5 ? ' low' : ''}` }, [fill, ...(need ? [mark] : [])]);
};
const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

const ico = (html: string, cls = '') => Object.assign(el('span', { class: `nv-ico ${cls}` }), { innerHTML: html });
/** A section heading with its icon, a title and a small note on the right. */
const boxHead = (icon: SectionIcon, title: string, sub = '') => el('div', { class: 'nv-box-h' }, [
  el('span', { class: 'nv-box-t' }, [ico(sectionIcon(icon)), el('span', { textContent: title })]),
  ...(sub ? [el('span', { class: 'nv-box-s', textContent: sub })] : []),
]);
/** A good's icon on a little tile in its colour. */
const goodTile = (g: GoodId, cls = '') => {
  const t = ico(goodIcon(g), `nv-gtile ${cls}`);
  t.style.setProperty('--gc', GOOD_COLOR[g]);
  return t;
};

export function createNavDrawer(): HTMLElement {
  const d = createSideDrawer({
    id: 'nav', label: 'NAV', key: 'N', ariaLabel: 'Navigation chart', side: 'right',
    onOpen: () => { campaign.seen(); paintHandle(); renderAll(); if (!centred) window.setTimeout(() => { centred = true; centreOnShip(true); }, 50); },
  });
  d.tray.classList.add('nv-tray');
  d.tray.append(el('div', { class: 'side-head' }, [
    el('span', { class: 'side-title', textContent: 'ASTROGATION · THE CORVANE SECTOR' }),
    el('span', { class: 'side-sub', textContent: 'ATLAS-VII · Directorate fleet · bring the sector under the Directorate’s banner, planet by planet' }),
  ]));
  const regimes = el('div', { class: 'nv-regimes' });
  const stage = el('div', { class: 'nv-stage' });
  const host = el('div', { class: 'nv-host' });
  const card = el('div', { class: 'nv-card' });
  const legend = el('div', { class: 'nv-legend-h' }, [
    el('span', {}, [el('i', { class: 'lg-lane' }), document.createTextNode('Lane (held)')]),
    el('span', {}, [el('i', { class: 'lg-rival' }), document.createTextNode('Rival space: contested')]),
    el('span', {}, [el('i', { class: 'lg-fleet' }), document.createTextNode('Fleet ship · ring: loyalty · 3w: watches')]),
  ]);
  const zoomBtn = (text: string, title: string, f: () => void, icon?: SectionIcon) => {
    const b = el('button', { class: 'nv-zoom', type: 'button', textContent: text, title, ariaLabel: title } as any);
    if (icon) b.innerHTML = sectionIcon(icon);
    b.addEventListener('click', (e) => { e.stopPropagation(); f(); });
    b.addEventListener('pointerdown', (e) => e.stopPropagation());
    return b;
  };
  const controls = el('div', { class: 'nv-zooms' }, [
    zoomBtn('+', 'Zoom in', () => zoomAt(0.8, 0.5, 0.5)),
    zoomBtn('−', 'Zoom out', () => zoomAt(1.25, 0.5, 0.5)),
    zoomBtn('', 'Centre on the ATLAS-VII', () => centreOnShip(), 'locate'),
    zoomBtn('', 'Show the whole sector', () => { target.w = MAX_W; target.x = (CW - MAX_W) / 2; target.y = (CH - MAX_W * ASPECT) / 2; glide(); }, 'fit'),
  ]);
  // the chart is shown on a monitor: a bezel with screws, a recessed curved screen, a chin with its keys
  // a course plotted in port: the order to cast off, right on the chart
  const departBtn = el('button', { class: 'nv-depart', type: 'button', hidden: true } as any) as HTMLButtonElement;
  departBtn.addEventListener('pointerdown', (e) => e.stopPropagation());   // not a drag of the chart
  departBtn.addEventListener('click', (e) => { e.stopPropagation(); if (helmState()) bus.emit({ type: 'helm', source: 'open' }); else if (startJourney()) centreOnShip(); });
  const paintDepart = () => {
    const at = dockedAt(), to = campaign.ship().course;
    const lane = at && to ? laneBetween(at, to) : null;
    departBtn.hidden = !lane;
    const helm = helmState();
    const closed = helm ? null : waitingIn();
    departBtn.classList.toggle('waiting', Boolean(helm));
    departBtn.classList.toggle('closed', Boolean(closed));
    const need = lane ? fuel.need(lane.len) : 0, tank = fuel.get(), empty = tank < 1;
    departBtn.disabled = Boolean(closed) || Boolean(lane && !helm && empty);
    // ordered: waiting for the takeoff, or for the landing at the other end
    if (helm) {
      departBtn.hidden = false;
      departBtn.classList.remove('bad');
      const up = helm.kind === 'takeoff';
      departBtn.replaceChildren(
        el('span', { class: 'nv-depart-go', textContent: helm.crew ? `${helm.crew.name} ${up ? 'IS TAKING OFF' : 'IS LANDING HER'}` : `AWAITING ${up ? 'TAKEOFF' : 'LANDING'}` }),
        el('span', { class: 'nv-depart-to', textContent: helm.crew ? `about ${Math.ceil(helm.crew.left / 1000)} s` : `yours to fly: open the ${up ? 'TAKEOFF' : 'LANDING'} tab` }),
      );
      return;
    }
    // a ship has been helped: she waits for a new route
    if (detourState()?.leg === 'hold') {
      departBtn.hidden = false; departBtn.disabled = true;
      departBtn.classList.remove('bad');
      departBtn.classList.add('closed');
      departBtn.replaceChildren(
        el('span', { class: 'nv-depart-go', textContent: 'CHOOSE A NEW ROUTE' }),
        el('span', { class: 'nv-depart-to', textContent: 'click one of the lit planets' }),
      );
      return;
    }
    // in port on watch: say why nothing on the planet can be touched yet
    if (closed) {
      departBtn.hidden = false;
      departBtn.classList.remove('bad');
      departBtn.replaceChildren(
        el('span', { class: 'nv-depart-go', textContent: `IN PORT AT ${planet(closed).name}` }),
        el('span', { class: 'nv-depart-to', textContent: 'finish your shift to go ashore' }),
      );
      return;
    }
    if (!lane) return;
    const rival = laneRival(at!, to!);
    departBtn.replaceChildren(
      el('span', { class: 'nv-depart-go', textContent: empty ? 'NO FUEL IN THE TANK' : '▶ START PLOTTED JOURNEY' }),
      el('span', { class: 'nv-depart-to', textContent: `${planet(to!).name} · ${lenText(lane.len)} watch${lane.len === 1 ? '' : 'es'}${rival ? ` · contested (${regime(rival).short})` : ''}` }),
      el('span', { class: 'nv-depart-to nv-depart-fuel', textContent: `FUEL NEEDED ${pct(need)} · TANK ${pct(tank)}` }),
      el('span', { class: 'nv-depart-to', textContent: tank < need ? 'not enough: refuel first' : `${pct(fuel.need(lane.len, true))} on autopilot` }),
    );
    departBtn.classList.toggle('bad', Boolean(rival) || tank < need);
  };
  stage.append(host, el('div', { class: 'nv-crt-scan' }), el('div', { class: 'nv-crt-glass' }), legend, departBtn);
  // the hover card floats above everything on screen, so the monitor's edge never cuts it off
  card.classList.add('nv-card-float');
  document.body.append(card);
  bus.on((e) => { if (e.type === 'side-drawer' && e.source === 'nav' && !e.value) { hovered = null; pinned = null; hoveredShip = null; pinnedShip = null; card.classList.remove('show'); } });
  window.addEventListener('resize', () => placeCard());
  document.addEventListener('scroll', () => placeCard(), { passive: true, capture: true });   // the drawer scrolling moves the chart
  const led = el('span', { class: 'nv-mon-led' });
  const monitor = el('div', { class: 'nv-monitor' }, [
    ...['tl', 'tr', 'bl', 'br'].map((k) => el('span', { class: `nv-mon-screw ${k}` })),
    el('div', { class: 'nv-mon-well' }, [stage]),
    el('div', { class: 'nv-mon-chin' }, [
      el('span', { class: 'nv-mon-plate' }, [el('span', { class: 'nv-mon-brand', textContent: 'ASTROGATION' }), el('span', { class: 'nv-mon-model', textContent: 'CHART DISPLAY · MK IV' })]),
      controls,
      led,
    ]),
  ]);
  const course = el('div', { class: 'nv-cell nv-leg-cell' });
  const orders = el('div', { class: 'nv-cell nv-orders' });
  const port = el('section', { class: 'nv-port' });
  const news = el('section', { class: 'nv-news' });
  // under way the hold and the dispatches sit side by side; in port the port card takes the full width
  const bottom = el('div', { class: 'nv-bottom' }, [port, news]);
  d.tray.append(
    // the chart on the left half; the regimes, the course and the orders beside it
    el('div', { class: 'nv-top' }, [monitor, el('div', { class: 'nv-side' }, [regimes, course, orders])]),
    bottom,
    el('div', { class: 'nv-foot', textContent: 'The ship sails while you stand watch: a full watch moves her 1 watch along her lane, a clean one 1¼, standing down early the share served, a failed one nothing. The sector does not wait: rival fleets move on their own while you play, faster while you are on shift.' }),
  );

  const paintHandle = () => d.root.classList.toggle('active', campaign.unseen());

  /* ---- regimes --------------------------------------------------------------------- */
  function renderRegimes() {
    regimes.replaceChildren(...REGIMES.map((r) => {
      const held = campaign.held(r.id);
      const face = el('span', { class: 'nv-rg-face' });
      face.innerHTML = leaderSvg(r.id, 'nv-rg-svg');
      const c = el('div', { class: `nv-rg${r.id === OURS ? ' ours' : ''}${held ? '' : ' fallen'}`, title: `${r.name} · ${r.style} · led by ${r.leader} · “${r.motto}”${r.bans.length ? ` · bans ${r.bans.map((g) => good(g).name.toLowerCase()).join(', ')}` : ''}${r.refuses ? ' · will not trade with the Directorate' : r.tariff ? ` · ${Math.round(r.tariff * 100)} % tariff` : ''}` }, [
        face,
        el('span', { class: 'nv-rg-body' }, [
          el('span', { class: 'nv-rg-name', textContent: r.name }),
          el('span', { class: 'nv-rg-lead', textContent: `${r.leader} · ${r.style}` }),
          ...(r.id === OURS ? [] : [(() => {
            const v = campaign.relation(r.id);
            return el('span', { class: `nv-rg-rel ${v > 0 ? 'up' : v < 0 ? 'down' : ''}`, title: 'Relations with the ATLAS-VII: wave at their ships to improve them, attack to wreck them. Good relations cut tariffs and searches.', textContent: `relations ${v > 0 ? '+' : ''}${v}` });
          })()]),
          el('span', { class: 'nv-rg-bar' }, PLANETS.map((_, k) => el('i', { class: k < held ? 'on' : '' }))),
        ]),
        el('span', { class: 'nv-rg-n', textContent: held ? String(held) : 'FALLEN' }),
      ]);
      c.style.setProperty('--rc', r.rgb);
      return c;
    }));
  }

  /* ---- the chart: a window onto the sector, dragged and zoomed ------------------------- */
  const ASPECT = 1.2;                        // the stage is 5:6: half the drawer's width, the old height
  const MIN_W = 380;
  const MAX_W = CW + 240;                    // the whole sector, rim to rim
  const FAR_W = CH / ASPECT;                 // from here out, names and planets grow to stay readable
  const OVERSCROLL = 260;                     // how far past the edge of the sector you can pan (sector units)
  const view = { x: 0, y: 0, w: 640 };
  const vh = () => view.w * ASPECT;
  /** Where the view is heading: zooming and the buttons ease the view towards it. */
  const target = { ...view };
  type View = typeof view;
  function clampView(v: View = view) {
    v.w = Math.max(MIN_W, Math.min(MAX_W, v.w));
    // some slack past the sector's edges, so panning runs out into open space instead of stopping dead
    const padX = Math.min(OPEN_SPACE, Math.max(OVERSCROLL, v.w * 0.45)), padY = Math.min(OPEN_SPACE, Math.max(OVERSCROLL, v.w * ASPECT * 0.45));
    v.x = Math.max(-padX, Math.min(CW - v.w + padX, v.x));
    v.y = Math.max(-padY, Math.min(CH - v.w * ASPECT + padY, v.y));
  }
  // while the chart moves, the costly glows and filters are dropped (they come back when it stops)
  let movingTimer = 0;
  function moving() {
    if (!stage.classList.contains('moving')) stage.classList.add('moving');
    window.clearTimeout(movingTimer);
    movingTimer = window.setTimeout(() => stage.classList.remove('moving'), 180);
  }
  function applyView() {
    moving();
    const svg = host.querySelector('svg');
    svg?.setAttribute('viewBox', `${view.x.toFixed(2)} ${view.y.toFixed(2)} ${view.w.toFixed(2)} ${vh().toFixed(2)}`);
    const far = Math.max(0, Math.min(1, (view.w - FAR_W) / (MAX_W - FAR_W)));
    svg?.style.setProperty('--nvp', (1 + far * 0.6).toFixed(2));    // planets and ships
    svg?.style.setProperty('--nvs', (1 + far * 2).toFixed(2));      // ships
    svg?.style.setProperty('--nvt', (1 + far * 1.4).toFixed(2));    // names, on top of that
    svg?.classList.toggle('far', far > 0.45);                       // the small print goes
    placeCard();
  }
  /** Jump straight there (dragging, first open): the target follows. */
  function snap() { clampView(); Object.assign(target, view); applyView(); }
  // ease the view towards the target, frame by frame, until it is there
  let anim = 0, lastFrame = 0;
  function frame(now: number) {
    const dt = Math.min(0.05, (now - (lastFrame || now)) / 1000);
    lastFrame = now;
    const k = 1 - Math.exp(-dt * 11);
    view.x += (target.x - view.x) * k;
    view.y += (target.y - view.y) * k;
    view.w += (target.w - view.w) * k;
    const done = Math.abs(target.x - view.x) < 0.3 && Math.abs(target.y - view.y) < 0.3 && Math.abs(target.w - view.w) < 0.3;
    if (done) Object.assign(view, target);
    applyView();
    anim = done ? 0 : requestAnimationFrame(frame);
  }
  function glide() { clampView(target); if (!anim) { lastFrame = 0; anim = requestAnimationFrame(frame); } }
  function stopGlide() { if (anim) cancelAnimationFrame(anim); anim = 0; }
  function centreOn(x: number, y: number, instant = false) {
    target.x = x - target.w / 2; target.y = y - (target.w * ASPECT) / 2;
    if (instant) { stopGlide(); clampView(target); Object.assign(view, target); applyView(); } else glide();
  }
  function centreOnShip(instant = false) {
    const pos = shipPosition();
    const lost = adriftState() ?? detourState();
    if (lost) { centreOn(lost.x, lost.y, instant); return; }
    const a = planet((pos.at ?? pos.from)!), b = pos.at ? a : planet(pos.to!);
    const t = pos.at ? 0 : pos.progress / pos.len;
    centreOn(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, instant);
  }
  /** Zoom the target by a factor, keeping the point at (fx, fy) of the stage (0..1) where it is. */
  function zoomAt(k: number, fx: number, fy: number) {
    const px = target.x + fx * target.w, py = target.y + fy * target.w * ASPECT;
    target.w = Math.max(MIN_W, Math.min(MAX_W, target.w * k));
    target.x = px - fx * target.w; target.y = py - fy * target.w * ASPECT;
    glide();
  }
  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = stage.getBoundingClientRect();
    // how far the wheel or trackpad moved, in pixels: a notch is a gentle step, a trackpad glides
    const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
    const k = Math.exp(Math.max(-60, Math.min(60, dy)) * 0.0016);
    zoomAt(k, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  }, { passive: false });
  // dragging: a press that moves more than a few pixels pans instead of clicking
  let drag: { px: number; py: number; vx: number; vy: number; moved: boolean } | null = null;
  let swallowClick = false;
  stage.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    stopGlide();
    clampView();
    drag = { px: e.clientX, py: e.clientY, vx: view.x, vy: view.y, moved: false };
  });
  window.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.px, dy = e.clientY - drag.py;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    if (!drag.moved) { drag.moved = true; stage.classList.add('dragging'); }
    const k = view.w / stage.clientWidth;
    view.x = drag.vx - dx * k; view.y = drag.vy - dy * k;
    snap();
  });
  window.addEventListener('pointerup', () => {
    if (!drag) return;
    if (drag.moved) { swallowClick = true; window.setTimeout(() => { swallowClick = false; }, 0); }
    drag = null;
    stage.classList.remove('dragging');
  });
  let centred = false;

  let pinned: PlanetId | null = null;
  let hovered: PlanetId | null = null;
  function showCard(id: PlanetId | null) {
    if (!id) { card.classList.remove('show'); return; }
    const p = planet(id);
    const ps = campaign.planet(id);
    const bans = ps.owner ? regime(ps.owner).bans : [];   // set by whoever holds the planet now
    const here = shipPosition().at;
    const lane = here && here !== id ? laneBetween(here, id) : null;
    const fleets = campaign.fleet().filter((m) => !m.aside && !m.drift && (m.at === id || m.to === id));
    const lines: HTMLElement[] = [
      el('div', { class: 'nv-card-kind', textContent: p.kindLabel.toUpperCase() }),
      el('div', { class: 'nv-card-name', textContent: p.name }),
      el('div', { class: 'nv-card-own' }, [ownerTag(id), el('span', { textContent: ` loyalty ${Math.round(ps.loyalty)} %${ps.wonBy ? ` · won by ${ps.wonBy}` : ''}` })]),
      el('p', { class: 'nv-card-text', textContent: p.text }),
      el('dl', {}, [
        el('dt', { textContent: 'Sells cheap' }), el('dd', { textContent: p.produces.map((g) => good(g).name.toLowerCase()).join(', ') || '—' }),
        el('dt', { textContent: 'Pays well for' }), el('dd', { textContent: p.demands.map((g) => good(g).name.toLowerCase()).join(', ') || '—' }),
        el('dt', { textContent: 'Banned items' }), el('dd', { className: bans.length ? 'hz' : '', textContent: bans.map((g) => good(g).name.toLowerCase()).join(', ') || 'none' }),
        el('dt', { textContent: 'Space' }), el('dd', { className: Object.keys(regionOf(id).faults).length ? 'hz' : 'calm', textContent: regionOf(id).hazards }),
      ]),
    ];
    if (fleets.length) lines.push(el('div', { class: 'nv-card-fleet', textContent: fleets.map((m) => `${regime(m.regime).short}: ${m.at === id ? (isPatrol(m.id) || campaign.planet(id).owner === m.regime ? 'in port' : 'pressing') : 'inbound'}`).join(' · ') }));
    const route = routeOptions().find((r) => r.to === id);
    const status = id === here ? (dockedAt() ? 'You are docked here' : waitingIn() ? 'In port here · finish your shift to go ashore' : 'The ATLAS-VII is here') : lane ? `${lenText(lane.len)} watch${lane.len === 1 ? '' : 'es'} from here${laneRival(here!, id) ? ` · contested (${regime(laneRival(here!, id)!).short})` : ''}${dockedAt() ? ' · click to plot' : ''}` : route ? `Click to set course · ${pct(route.fuel)} of the tank${route.short ? ' · not enough fuel' : ''}${route.rival ? ` · contested (${regime(route.rival).short})` : ''}` : 'No direct lane from here';
    lines.push(el('div', { class: 'nv-card-status', textContent: status }));
    card.replaceChildren(...lines);
    card.dataset.id = id;
    delete card.dataset.ship;
    card.classList.remove('ship-card', 'pinned');
    card.classList.add('show');
    placeCard();
  }

  /* ---- ships on the chart: a card for each fleet ship, and for the ATLAS-VII ---- */
  let hoveredShip: string | null = null;
  let pinnedShip: string | null = null;      // a drifting ship that was clicked: her card stays, with its button
  let pressing = false;                      // the card's button is being pressed: leave it be until it is let go
  card.addEventListener('pointerdown', () => { pressing = true; });
  window.addEventListener('pointerup', () => { window.setTimeout(() => { pressing = false; }, 0); });
  /** With the pointer on nothing: the card that was pinned, if any. */
  const restCard = () => { if (pinnedShip) showShipCard(pinnedShip); else showCard(hovered ?? pinned); };
  /** Sector-seconds as on-shift minutes (sector time runs at full speed on shift, slower off it). */
  const mins = (sec: number) => (sec < 60 ? 'under a minute' : `~${Math.round(sec / 60)} min`);
  function showShipCard(sid: string) {
    const lines: HTMLElement[] = sid === 'atlas' ? atlasLines() : fleetLines(sid);
    if (pinnedShip === sid && distressCall()?.id !== sid) pinnedShip = null;   // helped, or towed in
    if (!lines.length) { hoveredShip = null; pinnedShip = null; showCard(pinned); return; }
    if (pressing && card.dataset.ship === sid) return;
    card.replaceChildren(...lines);
    card.dataset.ship = sid;
    delete card.dataset.id;
    card.classList.add('show', 'ship-card');
    card.classList.toggle('pinned', pinnedShip === sid);
    placeCard();
  }
  function fleetLines(sid: string): HTMLElement[] {
    const m = campaign.fleet().find((f) => f.id === sid);
    const f = FLEET.find((x) => x.id === sid);
    if (!m || !f) return [];
    const rg = regime(m.regime);
    const friendly = m.regime === OURS;
    const flag = el('span', { class: 'nv-sc-flag' });
    flag.innerHTML = emblemSvg(m.regime);
    const dl: HTMLElement[] = [
      el('dt', { textContent: 'Flag' }), el('dd', { textContent: `${rg.name} · ${rg.style.toLowerCase()}` }),
      el('dt', { textContent: 'Home port' }), el('dd', { textContent: planet(f.home).name }),
      el('dt', { textContent: 'Speed' }), el('dd', { textContent: rg.speed > 1.05 ? 'fast' : rg.speed < 0.95 ? 'slow' : 'standard' }),
      ...(friendly ? [] : [el('dt', { textContent: 'Relations' }), el('dd', { textContent: `${campaign.relation(m.regime) > 0 ? '+' : ''}${campaign.relation(m.regime)}` })]),
    ];
    let status = '';
    let threat = '';
    if (m.drift) return wreckLines(sid, rg.color, [
      el('div', { class: 'nv-card-kind', textContent: `DISTRESS CALL · ${rg.short}` }),
      el('div', { class: 'nv-card-name nv-sc-name' }, [flag, el('span', { textContent: f.name })]),
    ], friendly ? null : campaign.relation(m.regime));
    if (m.aside) {
      const h = adriftState()?.helper;
      const ours = h?.id === m.id;
      dl.push(el('dt', { textContent: 'Doing' }), el('dd', { class: 'calm', textContent: ours ? 'bringing you fuel' : 'heading back after a rescue' }));
      card.style.setProperty('--sc', rg.color);
      return [
        el('div', { class: 'nv-card-kind', textContent: ours ? `COMING TO HELP · ${rg.short}` : `${rg.short} VESSEL` }),
        el('div', { class: 'nv-card-name nv-sc-name' }, [flag, el('span', { textContent: f.name })]),
        el('dl', {}, dl),
        ...(ours ? [el('div', { class: 'nv-card-status', textContent: `Alongside in about ${mmss(h!.leftMs)}` })] : []),
      ];
    }
    if (m.at) {
      const ps = campaign.planet(m.at);
      if (isPatrol(sid) || ps.owner === m.regime) {
        dl.push(el('dt', { textContent: 'Doing' }), el('dd', { textContent: `in port at ${planet(m.at).name}` }));
        status = `Sails again in ${mins(Math.max(0, m.dwell))}`;
      } else {
        const defended = campaign.fleet().some((x) => !x.aside && !isPatrol(x.id) && x.at === m.at && x.regime === ps.owner) || (ps.owner === OURS && dockedAt() === m.at);
        const rate = rg.press * (m.regime === 'cartel' && planet(m.at).size === 3 ? 1.5 : 1) * (defended ? 0.4 : 1);
        dl.push(el('dt', { textContent: 'Doing' }), el('dd', { class: 'hz', textContent: `pressing ${planet(m.at).name} · loyalty ${Math.round(ps.loyalty)} %` }));
        status = `${planet(m.at).name} falls in ${mins(ps.loyalty / rate)}${defended ? ' (defended: slowed)' : ''}`;
        if (ps.owner === OURS) threat = `Taking one of ours! Dock at ${planet(m.at).name} to defend it.`;
      }
    } else {
      const lane = laneBetween(m.from!, m.to!)!;
      const frac = Math.min(1, m.progress / lane.len);
      dl.push(el('dt', { textContent: 'Course' }), el('dd', { textContent: `${planet(m.from!).name} → ${planet(m.to!).name} · ${Math.round(frac * 100)} %` }));
      status = `Arrives at ${planet(m.to!).name} in ${mins(((lane.len - m.progress) * AI_WATCH_S) / rg.speed)}`;
      const dest = campaign.planet(m.to!);
      if (!friendly && !isPatrol(sid) && dest.owner === OURS) threat = `Bound for ${planet(m.to!).name}, one of ours.`;
      const pos = shipPosition();
      if (!pos.at && ((pos.from === m.from && pos.to === m.to) || (pos.from === m.to && pos.to === m.from))) threat = threat || (friendly ? 'Sharing your lane.' : 'On your lane!');
    }
    const out = [
      el('div', { class: 'nv-card-kind', textContent: friendly ? 'FRIENDLY · DIRECTORATE NAVY' : `${isPatrol(sid) ? 'PATROL' : 'HOSTILE'} · ${rg.short} WARSHIP` }),
      el('div', { class: 'nv-card-name nv-sc-name' }, [flag, el('span', { textContent: f.name })]),
      el('dl', {}, dl),
    ];
    if (threat) out.push(el('div', { class: 'nv-sc-threat', textContent: threat }));
    out.push(el('div', { class: 'nv-card-status', textContent: `${status} · times on shift` }));
    card.style.setProperty('--sc', rg.color);
    return out;
  }
  /** A ship out of fuel: what helping her takes, and the order to go. */
  function wreckLines(sid: string, colour: string, head: HTMLElement[], rel: number | null): HTMLElement[] {
    const t = rescueTerms(sid)!, call = distressCall()!;
    const under = detourState()?.id === sid;
    card.style.setProperty('--sc', colour);
    const out = [...head, el('dl', {}, [
      el('dt', { textContent: 'Doing' }), el('dd', { class: 'hz', textContent: 'adrift, out of fuel' }),
      el('dt', { textContent: 'Tugs in' }), el('dd', { textContent: mmss(call.leftMs) }),
      ...(under ? [] : [
        el('dt', { textContent: 'Reach her' }), el('dd', { className: t.ms > call.leftMs ? 'hz' : '', textContent: `about ${mmss(t.ms)}` }),
        el('dt', { textContent: 'Fuel' }), el('dd', { className: t.why === 'Not enough fuel' ? 'hz' : '', textContent: `${pct(t.fly)} to fly · ${pct(t.share)} for her · you have ${pct(fuel.get())}` }),
      ]),
      ...(rel === null ? [] : [el('dt', { textContent: 'Relations' }), el('dd', { textContent: `${rel > 0 ? '+' : ''}${rel} · helping raises them${rel < ALLY_REL ? `; from +${ALLY_REL} their ships help you too` : ''}` })]),
    ])];
    if (!t.why && t.short) out.push(el('div', { class: 'nv-sc-threat', textContent: 'You would not have enough left to make port.' }));
    if (!t.why && t.lane && t.lane !== campaign.ship().course) out.push(el('div', { class: 'nv-card-status', textContent: `She is nearest to the lane to ${planet(t.lane).name}: that will be your course.` }));
    if (pinnedShip === sid && !under) out.push(btn(t.why ? t.why.toUpperCase() : t.lane ? 'TAKE OFF AND HELP HER' : 'GO AND HELP HER', () => {
      if (!answerDistress(sid)) return;
      pinnedShip = null; hoveredShip = null; showCard(null);
      centreOnShip();
    }, 'big aid nv-sos-go', Boolean(t.why)));
    else out.push(el('div', { class: 'nv-card-status', textContent: under ? 'We are on our way to her' : 'Click her to help' }));
    return out;
  }
  function atlasLines(): HTMLElement[] {
    const pos = shipPosition();
    const rg = shipRegion();
    const R = REGIONS[rg.id];
    const rival = shipRival();
    const plotted = campaign.ship().course;
    const lost = adriftState();
    const away = detourState();
    const flag = el('span', { class: 'nv-sc-flag' });
    flag.innerHTML = emblemSvg(OURS);
    const where = lost ? 'adrift, off her lane' : away ? away.leg === 'hold' ? 'holding in open space' : away.leg === 'out' ? 'off her lane, on a rescue' : 'on the way to her lane' : pos.at
      ? `${dockedAt() || waitingIn() ? 'docked at' : 'holding at'} ${planet(pos.at).name}`
      : `${planet(pos.from!).name} → ${planet(pos.to!).name} · ${Math.round((pos.progress / pos.len) * 100)} %`;
    const dl: HTMLElement[] = [
      el('dt', { textContent: 'Position' }), el('dd', { textContent: where }),
      el('dt', { textContent: 'Hull' }), el('dd', { className: hull.get() < 50 ? 'hz' : '', textContent: `${Math.round(hull.get())} %` }),
      el('dt', { textContent: 'Fuel' }), el('dd', { className: fuel.get() <= 20 || fuel.toGo() > fuel.get() + 0.5 ? 'hz' : '', textContent: pos.at || lost ? pct(fuel.get()) : `${pct(fuel.get())} · ${pct(fuel.toGo())} to port` }),
      el('dt', { textContent: 'Hold' }), el('dd', { textContent: `${holdUnits()} / ${campaign.slots() * SLOT_UNITS} units` }),
      el('dt', { textContent: 'Waters' }), el('dd', { className: Object.keys(R.faults).length ? 'hz' : 'calm', textContent: `${rg.id === 'deep' ? 'deep space' : R.label.toLowerCase()} · ${R.hazards.toLowerCase()}` }),
    ];
    if (rival) dl.push(el('dt', { textContent: 'Space' }), el('dd', { className: 'hz', textContent: `contested · ${regime(rival).short}` }));
    const status = lost?.helper ? `${lost.helper.name} is bringing fuel: alongside in about ${mmss(lost.helper.leftMs)}` : away ? (away.leg === 'hold' ? 'Holding: choose a new route on the chart' : away.leg === 'out' ? `Alongside ${away.name} in about ${mmss(away.leftMs)}` : `Back on her lane in about ${mmss(away.leftMs)}`) : lost ? `No throttle: a port’s tugs will catch her in about ${mmss(lost.leftMs)}` : pos.at
      ? (plotted ? `Course plotted for ${planet(plotted).name}: press START PLOTTED JOURNEY to cast off` : 'No course plotted')
      : `${(pos.len - pos.progress).toFixed(1)} watches to go · ${isShiftRunning() ? 'full speed (your shift)' : 'crew pace'}`;
    card.style.setProperty('--sc', regime(OURS).color);
    return [
      el('div', { class: 'nv-card-kind', textContent: 'YOUR SHIP · DIRECTORATE FLEET SERVICE' }),
      el('div', { class: 'nv-card-name nv-sc-name' }, [flag, el('span', { textContent: 'ATLAS-VII' })]),
      el('dl', {}, dl),
      el('div', { class: 'nv-card-status', textContent: status }),
    ];
  }
  /** Keep the card beside its planet as the chart moves under it. */
  function placeCard() {
    const id = card.dataset.id as PlanetId | undefined;
    const sid = card.dataset.ship;
    if ((!id && !sid) || !card.classList.contains('show')) return;
    const r = stage.getBoundingClientRect();
    let p: { x: number; y: number };
    if (sid) {
      const g = host.querySelector<SVGGElement>(`[data-ship="${sid}"]`);
      if (!g) { card.style.visibility = 'hidden'; return; }
      p = { x: Number(g.dataset.x), y: Number(g.dataset.y) };
    } else p = planet(id!);
    const fx = (p.x - view.x) / view.w, fy = (p.y - view.y) / vh();
    // off the chart, or the drawer shut: no card
    if (!d.isOpen() || !r.width || fx < 0 || fx > 1 || fy < 0 || fy > 1) { card.style.visibility = 'hidden'; return; }
    card.style.visibility = '';
    const px = r.left + fx * r.width, py = r.top + fy * r.height;
    const w = card.offsetWidth, h = card.offsetHeight;
    const gap = 26, m = 8;
    // to the right of the planet if it fits, otherwise to the left; kept inside the window
    let x = px + gap;
    if (x + w > window.innerWidth - m) x = px - gap - w;
    x = Math.max(m, Math.min(window.innerWidth - m - w, x));
    let y = py - h * 0.25;
    y = Math.max(m, Math.min(window.innerHeight - m - h, y));
    card.style.left = `${x}px`;
    card.style.top = `${y}px`;
  }
  function renderChart() {
    if (drag?.moved) return;   // not while the chart is in your hand
    host.innerHTML = chartSvg({ interactive: true, hover: hovered });
    if (!d.isOpen()) host.querySelector('svg')?.pauseAnimations();   // shut away: its SVG animations wait
    if (!centred && stage.clientWidth) { centred = true; centreOnShip(true); }
    applyView();
    if (hoveredShip) showShipCard(hoveredShip); else restCard();
    host.querySelectorAll<SVGGElement>('[data-ship]').forEach((g) => {
      const sid = g.dataset.ship!;
      g.addEventListener('mouseenter', () => { hoveredShip = sid; showShipCard(sid); });
      g.addEventListener('mouseleave', () => { hoveredShip = null; restCard(); });
      if (g.classList.contains('sos')) g.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!swallowClick) callCard(sid);
      });
    });
    stage.querySelectorAll<SVGGElement>('.nv-pin').forEach((pin) => {
      const id = pin.dataset.id as PlanetId;
      pin.addEventListener('mouseenter', () => { hovered = id; showCard(id); });
      pin.addEventListener('mouseleave', () => { hovered = null; restCard(); });
      pin.addEventListener('focus', () => showCard(id));
      pin.addEventListener('blur', () => showCard(pinned));
      pin.addEventListener('click', (e) => {
        e.stopPropagation();
        if (swallowClick) return;
        // docked: clicking a neighbour plots the lane to it
        const at = dockedAt();
        if (at && neighbours(at).includes(id)) { plotCourse(id); return; }
        // helped a ship: a lit planet is the new route
        if (routeOptions().some((r) => r.to === id)) { chooseRoute(id); return; }
        pinnedShip = null;
        pinned = pinned === id ? null : id;
        showCard(pinned ?? id);
      });
    });
  }
  /** Open a drifting ship's card, to stay. */
  function callCard(sid: string) { sfx.tick(); pinned = null; pinnedShip = sid; showShipCard(sid); }
  stage.addEventListener('click', () => { if (swallowClick) return; pinned = null; pinnedShip = null; showCard(null); });

  /* ---- course and orders ---------------------------------------------------------------- */
  function renderCourse() {
    const pos = shipPosition();
    const docked = dockedAt();
    const fill = el('span', { class: 'nv-leg-fill' });
    const parts: (HTMLElement | null)[] = [];
    const lost = adriftState();
    const away = detourState();
    const tripNeed = pos.at ? (campaign.ship().course ? fuel.need(laneBetween(pos.at, campaign.ship().course!)!.len) : 0) : fuel.toGo();
    if (lost) {
      parts.push(el('div', { class: 'nv-leg' }, [ico(sectionIcon('course')), el('span', { textContent: 'ADRIFT · OUT OF FUEL' })]));
      fill.style.width = `${(lost.drift.t / lost.drift.total) * 100}%`;
      parts.push(el('span', { class: 'nv-leg-bar' }, [fill]));
      parts.push(el('div', { class: 'nv-eta bad', textContent: lost.helper ? `${lost.helper.name} IS COMING WITH FUEL · ${mmss(lost.helper.leftMs)}` : `THROTTLES DEAD · ${lost.port ? `DRIFTING TOWARDS ${planet(lost.port).name}` : 'SOME PORT WILL CATCH HER'} · ABOUT ${mmss(lost.leftMs)}` }));
    } else if (away?.leg === 'hold') {
      parts.push(el('div', { class: 'nv-leg' }, [ico(sectionIcon('course')), el('span', { textContent: 'CHOOSE A NEW ROUTE' })]));
      parts.push(el('div', { class: 'nv-row nv-routes' }, routeOptions().map((r) => btn(`${planet(r.to).name} · ${pct(r.fuel)}`, () => chooseRoute(r.to), 'small', false,
        `${pct(r.fuel)} of the tank${r.short ? ': more than you have' : ''}${r.rival ? ` · contested (${regime(r.rival).short})` : ''}`)).map((b, k) => { b.classList.toggle('short', routeOptions()[k].short); return b; })));
      parts.push(el('div', { class: 'nv-eta', textContent: 'SHE HOLDS HERE UNTIL YOU PICK ONE · % IS THE FUEL IT TAKES' }));
    } else if (away) {
      parts.push(el('div', { class: 'nv-leg' }, [ico(sectionIcon('course')), el('span', { textContent: away.leg === 'out' ? `TO THE RESCUE OF ${away.name}` : 'BACK TO HER LANE' })]));
      parts.push(el('div', { class: 'nv-eta', textContent: away.leg === 'out' ? `ALONGSIDE IN ABOUT ${mmss(away.leftMs)}` : `ON THE LANE TO ${planet(pos.to!).name} IN ABOUT ${mmss(away.leftMs)}` }));
      if (away.leg === 'out') parts.push(el('div', { class: 'nv-row' }, [btn('TURN BACK', () => abandonRescue(), 'small', false, 'Leave her to the tugs and return to the lane')]));
    } else if (pos.at) {
      const plotted = campaign.ship().course;
      parts.push(el('div', { class: 'nv-leg' }, [ico(sectionIcon('course')), el('span', { textContent: docked || waitingIn() ? `DOCKED AT ${planet(pos.at).name}` : `HOLDING AT ${planet(pos.at).name}` })]));
      fill.style.width = '0%';
      parts.push(el('span', { class: 'nv-leg-bar' }, [fill]));
      parts.push(el('div', { class: 'nv-eta', textContent: waitingIn() && !helmState()
        ? 'FINISH YOUR SHIFT TO GO ASHORE'
        : plotted
        ? helmState() ? `BOUND FOR ${planet(plotted).name} · WAITING FOR THE TAKEOFF` : `COURSE PLOTTED: ${planet(plotted).name} · ${lenText(laneBetween(pos.at, plotted)!.len)} WATCH${laneBetween(pos.at, plotted)!.len === 1 ? '' : 'ES'}${laneRival(pos.at, plotted) ? ` · CONTESTED (${regime(laneRival(pos.at, plotted)!).short})` : ''} · PRESS START PLOTTED JOURNEY ON THE CHART`
        : 'NO COURSE PLOTTED · CLICK A NEIGHBOURING PLANET, OR PICK A LANE BELOW' }));
    } else {
      const rival = shipRival();
      parts.push(el('div', { class: 'nv-leg' }, [ico(sectionIcon('course')), el('span', { textContent: `${planet(pos.from!).name} → ${planet(pos.to!).name}` })]));
      fill.style.width = `${(pos.progress / pos.len) * 100}%`;
      parts.push(el('span', { class: 'nv-leg-bar' }, [fill]));
      parts.push(el('div', { class: `nv-eta${rival ? ' bad' : ''}`, textContent: helmState() ? `OFF ${planet(pos.to!).name} · WAITING TO LAND` : `ARRIVAL IN ${fmtWatches(pos.len - pos.progress).toUpperCase()}${rival ? ` · ${regime(rival).short} SPACE: AMBUSHES & JAMMING` : ''}` }));
      if (!isShiftRunning()) parts.push(el('div', { class: 'nv-row' }, [btn('COME ABOUT', () => reverseCourse(), 'small', false, `Turn back to ${planet(pos.from!).name}`)]));
    }
    const call = distressCall();
    if (call && away?.id !== call.id) parts.push(el('div', { class: 'nv-sos' }, [
      el('span', { textContent: `SOS · ${call.name} (${regime(call.regime).short}) IS OUT OF FUEL · TUGS IN ${mmss(call.leftMs)}` }),
      btn('SHOW', () => { centreOn(call.x, call.y, true); callCard(call.id); }, 'small', false, 'Find her on the chart'),
    ]));
    parts.push(el('div', { class: 'nv-fuel' }, [
      ico(goodIcon('fuel')), fuelBar(tripNeed),
      el('span', { class: 'nv-fuel-v', textContent: tripNeed ? `${pct(fuel.get())} · needs ${pct(tripNeed)}${!pos.at && fuel.autopilot() ? ' on autopilot' : ''}` : pct(fuel.get()) }),
    ]));
    const rg = shipRegion();
    const R = REGIONS[rg.id];
    parts.push(el('div', { class: `nv-region${Object.keys(R.faults).length ? ' hz' : ''}`, textContent: `${rg.id === 'deep' ? 'DEEP SPACE' : R.label.toUpperCase()} · ${R.hazards}` }));
    course.replaceChildren(...parts.filter(Boolean) as HTMLElement[]);
  }
  function renderOrders() {
    const o = campaign.order();
    const face = el('span', { class: 'nv-ord-face' });
    face.innerHTML = leaderSvg(OURS, 'nv-ord-svg', true);
    const left = o ? o.due - stats.shiftsWorked() : 0;
    const t = campaign.totals();
    const over = campaign.over();
    if (over) {
      orders.replaceChildren(
        el('div', { class: 'nv-ord-head' }, [face, el('span', { class: 'nv-lbl', textContent: over.won ? 'CAMPAIGN WON' : 'CAMPAIGN LOST' })]),
        el('div', { class: 'nv-ord-text', textContent: over.won ? 'The sector is the Directorate’s. Command has a new sector in mind.' : 'The Directorate has fallen. A new government wants ships.' }),
        el('div', { class: 'nv-row' }, [btn('▶ NEW CAMPAIGN', () => newCampaign(), 'small')]),
      );
      return;
    }
    orders.replaceChildren(
      el('div', { class: 'nv-ord-head' }, [face, el('span', { class: 'nv-lbl' }, [ico(sectionIcon('orders')), document.createTextNode('ORDERS FROM COMMAND')])]),
      el('div', { class: 'nv-ord-text', textContent: o ? o.text : 'No orders. Command will be in touch.' }),
      el('div', { class: 'nv-ord-meta', textContent: o
        ? `Reward ${formatCredits(o.reward)} · ${left > 0 ? `${left} shift${left === 1 ? '' : 's'} left` : 'due this shift'}${o.kind === 'supply' ? ` · in the hold: ${heldOf(o.good!)} / ${o.qty}` : ''}`
        : `${t.ordersDone} carried out · ${t.ordersFailed} failed` }),
    );
  }

  /* ---- port card ------------------------------------------------------------------------ */
  function marketBoard(at: PlanetId): HTMLElement {
    const P = planet(at);
    const money = (v: number) => formatCredits(Math.round(v));
    const signed = (v: number) => `${v >= 0 ? '+' : '−'}${formatCredits(Math.abs(Math.round(v)))}`;
    let cargoWorth = 0, cargoPaid = 0, cargoUnsellable = 0;
    const rows = GOODS.map((g) => {
      const q = quote(at, g.id);
      const held = heldOf(g.id);
      const short = campaign.shortages().some((x) => x.planet === at && x.good === g.id);
      const made = P.produces.includes(g.id), wanted = P.demands.includes(g.id);
      const lots = campaign.hold().filter((l) => l.good === g.id).sort((a, b) => b.cond - a.cond);
      const lot = lots[0];
      const sellNow = q.sell == null ? null : lot ? Math.round(q.sell * condFactor(lot.cond)) : q.sell;
      // what you hold: what it cost you, and what it would fetch here (each lot at its own condition)
      const paid = lots.reduce((a, l) => a + l.cost, 0);
      const avgPaid = held ? paid / held : 0;
      const worth = q.sell == null ? 0 : lots.reduce((a, l) => a + Math.round(q.sell! * condFactor(l.cond)) * l.qty, 0);
      if (held) { cargoPaid += paid; if (q.sell != null) cargoWorth += worth; else cargoUnsellable += held; }

      const tags: HTMLElement[] = [];
      if (made) tags.push(el('span', { class: 'nv-tag cheap', textContent: 'made here' }));
      if (wanted) tags.push(el('span', { class: 'nv-tag dear', textContent: 'wanted' }));
      if (short) tags.push(el('span', { class: 'nv-tag short', textContent: 'shortage' }));
      if (q.banned) tags.push(el('span', { class: 'nv-tag contra', textContent: 'contraband' }));
      if (isFragile(g.id)) tags.push(el('span', { class: 'nv-tag frag', textContent: 'fragile' }));

      const cell = (cls: string, big: string, small = '', tone = '') =>
        el('div', { class: `nv-mc ${cls}${tone ? ` ${tone}` : ''}` }, [
          el('span', { class: 'nv-mc-v', textContent: big }),
          ...(small ? [el('span', { class: 'nv-mc-n', textContent: small })] : []),
        ]);

      // the profit column: what you would make per unit selling here now, or, if you hold none, a trade idea
      let profit: HTMLElement;
      if (held && sellNow != null) {
        const per = sellNow - avgPaid;
        const all = worth - paid;
        const pct = avgPaid ? Math.round((per / avgPaid) * 100) : 0;
        profit = cell('profit', `${signed(per)} /u`, `${pct >= 0 ? '+' : ''}${pct}% · all: ${signed(all)}`, per > 0.5 ? 'up' : per < -0.5 ? 'down' : 'even');
      } else if (held) {
        profit = cell('profit', 'can’t sell', 'not bought here', 'down');
      } else {
        const best = q.buy != null ? bestKnownSale(g.id, at) : null;
        const gain = best ? best.price - q.buy! : 0;
        profit = gain > 0
          ? cell('profit idea', `${signed(gain)} /u`, `sell at ${titleName(planet(best!.planet).name)}`)
          : cell('profit empty', '—');
      }

      const canBuy = q.buy != null && wallet.get() >= q.buy && roomFor(g.id) > 0;
      const canSell = q.sell != null && held > 0;
      const row = el('div', { class: `nv-mk-row${q.banned ? ' banned' : ''}${short ? ' short' : ''}${held ? ' held' : ''}`, title: q.why ?? '' }, [
        el('div', { class: 'nv-mk-good' }, [
          goodTile(g.id),
          el('div', { class: 'nv-mk-name' }, [el('span', { class: 'nv-mk-g', textContent: g.name }), el('span', { class: 'nv-mk-tags' }, tags)]),
        ]),
        cell('pay', q.buy == null ? '—' : money(q.buy), made ? 'cheap here' : '', made ? 'good' : ''),
        cell('get', sellNow == null ? '—' : money(sellNow), q.black ? 'black market ✶' : lot && lot.cond < 99 ? `at ${Math.round(lot.cond)}% cond.` : wanted || short ? 'pays well' : '', wanted || short || q.black ? 'good' : ''),
        held ? cell('stock', `${held} u`, `paid ${money(avgPaid)} each`) : cell('stock empty', '—'),
        profit,
        el('div', { class: 'nv-mk-act' }, [
          el('span', { class: 'nv-seg buy' }, [
            btn('BUY', () => buy(g.id, 1), 'seg', !canBuy, q.buy != null ? `Buy one for ${money(q.buy)}` : 'Not for sale here'),
            btn('×5', () => buy(g.id, 5), 'seg', !canBuy, 'Buy up to five'),
          ]),
          el('span', { class: 'nv-seg sell' }, [
            btn('SELL', () => sell(g.id, 1), 'seg', !canSell, sellNow != null ? `Sell one for ${money(sellNow)}` : 'They will not buy it here'),
            btn('ALL', () => sell(g.id, held), 'seg', !canSell, canSell ? `Sell all ${held} for about ${money(worth)}` : 'Nothing to sell'),
          ]),
        ]),
      ]);
      row.style.setProperty('--gc', GOOD_COLOR[g.id]);
      return row;
    });
    const o = campaign.planet(at).owner;
    const terms = o === OURS ? 'Directorate port: about 5 % better prices, both ways.'
      : !o ? 'Independent port: plain market prices.'
        : regime(o).refuses ? `${regime(o).name} will not trade with the Directorate. Only the black market buys (✶), and only contraband.`
          : `${regime(o).adj} port: a ${Math.round(regime(o).tariff * 100)} % tariff on everything.${regime(o).bans.length ? ` ${regime(o).bans.map((g) => good(g).name.toLowerCase()).join(', ')} is contraband here: black market (✶) only.` : ''}`;
    const head = el('div', { class: 'nv-mk-row nv-mk-head' }, [
      el('span', { textContent: 'GOOD' }),
      el('span', { textContent: 'YOU PAY', title: 'What one unit costs you here' }),
      el('span', { textContent: 'YOU GET', title: 'What they pay you for one unit (for your best lot, by its condition)' }),
      el('span', { textContent: 'IN HOLD', title: 'Units you carry, and what you paid for each on average' }),
      el('span', { textContent: 'PROFIT', title: 'Selling here now, per unit and for all you hold. If you hold none: the best known resale elsewhere.' }),
      el('span', { textContent: 'ACTIONS', title: 'Buy one or five; sell one or all you hold' }),
    ]);
    // the whole hold, sold here and now
    const net = cargoWorth - cargoPaid;
    const summary = holdUnits()
      ? el('div', { class: `nv-mk-sum ${net >= 0 ? 'up' : 'down'}` }, [
        el('span', { class: 'nv-mk-sum-k', textContent: 'YOUR CARGO, SOLD HERE' }),
        el('span', { textContent: `paid ${money(cargoPaid)}` }),
        el('span', { class: 'nv-mk-arrow', textContent: '→' }),
        el('span', { textContent: `fetches ≈ ${money(cargoWorth)}` }),
        el('b', { textContent: `${signed(net)}` }),
        ...(cargoUnsellable ? [el('span', { class: 'nv-mk-sum-n', textContent: `(${cargoUnsellable} u they won’t buy)` })] : []),
      ])
      : null;
    return el('div', { class: 'nv-box nv-market-box' }, [
      boxHead('market', 'MARKET BOARD', 'prices per unit'),
      el('div', { class: 'nv-terms' }, [ico(sectionIcon('coin')), el('span', { textContent: `${terms} Funds: ${formatCredits(wallet.get())}.` })]),
      ...(summary ? [summary] : []),
      el('div', { class: 'nv-mk' }, [head, ...rows]),
      el('div', { class: 'nv-mk-foot', textContent: 'Each sale nudges the price down a little and each purchase nudges it up, so “all” totals are approximate.' }),
    ]);
  }
  const titleName = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();

  /** The pump: fuel for the ship herself, never out of the hold. */
  function fuelBox(at: PlanetId): HTMLElement {
    const left = fuel.get(), price = fuel.price(at), to = campaign.ship().course;
    const need = to ? fuel.need(laneBetween(at, to)!.len) : 0;
    const enough = Math.min(100, need + 5);
    const cost = (level: number) => Math.ceil(Math.max(0, level - left) * price);
    const broke = wallet.get() < price;
    const stranded = fuel.stranded();
    return el('div', { class: 'nv-box nv-fuel-box' }, [
      boxHead('buy', 'FUEL DEPOT', `${formatCredits(price * 10)} for 10 % of the tank`),
      el('div', { class: 'nv-fuel' }, [fuelBar(need), el('span', { class: 'nv-fuel-v', textContent: `${pct(left)}${to ? ` · ${planet(to).name} needs ${pct(need)}` : ''}` })]),
      el('div', { class: 'nv-row' }, [
        btn(`+10 % · ${formatCredits(cost(Math.min(100, left + 10)))}`, () => buyFuel(left + 10), '', left > 99.9 || broke),
        ...(to && left < enough - 0.1 ? [btn(`ENOUGH FOR ${planet(to).name} · ${formatCredits(cost(enough))}`, () => buyFuel(enough), 'aid', broke, `Up to ${pct(enough)}: what the trip takes by hand and a little to spare`)] : []),
        btn(left > 99.9 ? 'TANK FULL' : !broke && wallet.get() < cost(100) ? `ALL I CAN AFFORD · ${formatCredits(wallet.get())}` : `FILL UP · ${formatCredits(cost(100))}`, () => buyFuel(100), '', left > 99.9 || broke),
        ...(stranded ? [btn('NO MONEY? MAKE YOUR OWN', () => bus.emit({ type: 'repairs-open', source: 'nav', value: 'still' }), 'aid', false, `Opens the FUEL STILL in the REPAIRS drawer: slow, but free, until the tank holds ${pct(stranded)}`)] : []),
      ]),
    ]);
  }

  function holdBox(at: PlanetId | null): HTMLElement {
    const slots = el('div', { class: 'nv-slots' });
    const hold = campaign.hold();
    for (let k = 0; k < campaign.slots(); k++) {
      const l = hold[k];
      if (!l) { slots.append(el('div', { class: 'nv-slot empty' }, [ico(sectionIcon('hold')), el('span', { textContent: 'EMPTY' })])); continue; }
      const bar = el('span', { class: 'nv-cond-fill' });
      bar.style.width = `${l.cond}%`;
      const s = el('div', { class: `nv-slot${l.cond < 50 ? ' bad' : ''}`, title: `${l.qty} ${good(l.good).name.toLowerCase()} · condition ${Math.round(l.cond)} % · paid ${formatCredits(l.cost)} for these` }, [
        goodTile(l.good, 'small'),
        el('span', { class: 'nv-slot-g', textContent: good(l.good).name }),
        el('span', { class: 'nv-slot-q', textContent: `${l.qty} / ${SLOT_UNITS}` }),
        el('span', { class: 'nv-cond' }, [bar]),
        el('span', { class: 'nv-slot-c', textContent: `${Math.round(l.cond)} %${isFragile(l.good) ? ' · fragile' : ''}` }),
      ]);
      if (at) s.append(btn('✕', () => dump(k), 'tiny', false, 'Jettison this lot'));
      s.style.setProperty('--gc', GOOD_COLOR[l.good]);
      slots.append(s);
    }
    const box = el('div', { class: 'nv-box nv-hold' }, [
      boxHead('hold', 'THE HOLD', `${campaign.hold().length} / ${campaign.slots()} slots of ${SLOT_UNITS}${campaign.cold() ? ' · cold storage' : ''}`),
      slots,
    ]);
    if (at && campaign.planet(at).owner === OURS) {
      const ups = el('div', { class: 'nv-ups' });
      if (campaign.slots() < 6) ups.append(btn(`${UPGRADES.hold.label} · ${formatCredits(UPGRADES.hold.cost)}`, () => buyUpgrade('hold'), 'small', wallet.get() < UPGRADES.hold.cost, UPGRADES.hold.text));
      if (!campaign.cold()) ups.append(btn(`${UPGRADES.cold.label} · ${formatCredits(UPGRADES.cold.cost)}`, () => buyUpgrade('cold'), 'small', wallet.get() < UPGRADES.cold.cost, UPGRADES.cold.text));
      if (ups.childElementCount) box.append(el('span', { class: 'nv-lbl nv-ups-h' }, [ico(sectionIcon('upgrade')), document.createTextNode('YARD UPGRADES')]), ups);
    }
    return box;
  }

  function colonyBox(at: PlanetId): HTMLElement {
    const ps = campaign.planet(at);
    const box = el('div', { class: 'nv-box nv-colony' });
    const o = campaign.order();
    if (ps.owner === OURS) {
      box.append(boxHead('planet', 'DIRECTORATE PLANET', ps.wonBy ? `won by ${ps.wonBy}` : 'held since before your time'));
      box.append(el('p', { class: 'nv-colony-t', textContent: `Loyalty ${Math.round(ps.loyalty)} %. Docking here shows the flag (+18). Planets you leave alone for long lose loyalty faster${ps.wonBy === 'force' ? ', and one taken by force faster still' : ''}; at zero they rebel. Every 3 shifts the Directorate’s planets pay tribute.` }));
      if (o?.kind === 'supply' && o.planet === at) {
        const have = heldOf(o.good!);
        box.append(btn(`DELIVER ${o.qty} ${good(o.good!).name} · ${formatCredits(o.reward)}`, () => deliverOrder(), 'big', have < o.qty!, have < o.qty! ? `You hold ${have} of ${o.qty}` : 'Hand over the supply run'));
      }
      return box;
    }
    box.append(boxHead('flag', 'PLANT THE FLAG', ps.owner ? `held by ${regime(ps.owner).name} · loyalty ${Math.round(ps.loyalty)} %` : `independent · loyalty to itself ${Math.round(ps.loyalty)} %`));
    const opt = (how: How, title: string, text: string) => {
      const t = colonizeTerms(at, how);
      return el('div', { class: `nv-opt ${how}` }, [
        el('div', { class: 'nv-opt-h' }, [ico(sectionIcon(how)), el('span', { textContent: title })]),
        el('p', { class: 'nv-opt-t', textContent: text }),
        el('ul', { class: 'nv-needs' }, t.needs.map((n) => el('li', { className: n.met ? 'met' : '', textContent: n.text }))),
        btn(`${how === 'aid' ? 'SEND AID' : 'SEND THE GARRISON'} · ${formatCredits(t.cost)}`, () => colonize(at, how), `big ${how}`, !t.ok),
      ]);
    };
    box.append(el('div', { class: 'nv-opts' }, [
      opt('aid', 'BY AID', 'Food, medicine and promises. Dearer, but the planet joins willingly (loyalty 72) and Chief Ríos approves.'),
      opt('force', 'BY FORCE', 'A garrison and the guns to back it. Cheaper, but costs hull and leaves the planet resentful (loyalty 38). Operator Okafor loves it; Chief Ríos will not.'),
    ]));
    return box;
  }

  function lanesBox(at: PlanetId): HTMLElement {
    const plotted = campaign.ship().course;
    const rows = neighbours(at).map((n) => {
      const lane = laneBetween(at, n)!;
      const rival = laneRival(at, n);
      const o = campaign.order();
      return el('div', { class: `nv-lane-row${plotted === n ? ' on' : ''}` }, [
        el('span', { class: 'nv-lane-n', textContent: planet(n).name }),
        ownerTag(n),
        el('span', { class: 'nv-lane-w', textContent: `${lenText(lane.len)} watch${lane.len === 1 ? '' : 'es'}`, title: `Burns ${pct(fuel.need(lane.len))} of the tank` }),
        el('span', { class: `nv-lane-hz${Object.keys(regionOf(n).faults).length ? ' hz' : ''}`, textContent: regionOf(n).hazards, title: lane.len >= 1.5 ? 'Deep, quiet space mid-lane' : '' }),
        el('span', { class: `nv-lane-r${rival ? ' bad' : ''}`, textContent: rival ? `CONTESTED · ${regime(rival).short}` : 'quiet' }),
        el('span', { class: 'nv-lane-o', textContent: o?.planet === n ? '★ ORDERS' : '' }),
        btn(plotted === n ? 'PLOTTED ✓' : 'PLOT', () => plotCourse(n), `small${plotted === n ? ' on' : ''}`),
      ]);
    });
    return el('div', { class: 'nv-box nv-lanes' }, [
      boxHead('lanes', 'LANES OUT', 'contested lanes run through a rival’s space: more faults, ambushes and patrols, but the short way to their planets'),
      ...rows,
    ]);
  }

  function renderPort() {
    const pos = shipPosition();
    const closed = waitingIn();
    const at = dockedAt() ?? closed;
    if (!at) {
      // under way: just the hold
      port.className = 'nv-port underway';
      port.replaceChildren(holdBox(null));
      port.hidden = !campaign.hold().length && !pos.from;
      bottom.classList.toggle('pair', !port.hidden);
      return;
    }
    const P = planet(at);
    const ps = campaign.planet(at);
    port.className = `nv-port${closed ? ' closed' : ''}`;
    port.hidden = false;
    bottom.classList.remove('pair');
    port.style.setProperty('--pc', ps.owner ? regime(ps.owner).rgb : '139, 145, 152');
    const lead = el('span', { class: 'nv-port-face' });
    if (ps.owner) lead.innerHTML = leaderSvg(ps.owner, 'nv-port-svg');
    else lead.innerHTML = '';
    const loy = el('span', { class: 'nv-loy-fill' });
    loy.style.width = `${ps.loyalty}%`;
    port.replaceChildren(
      el('div', { class: 'nv-port-top' }, [
        ...(ps.owner ? [lead] : []),
        el('div', { class: 'nv-port-id' }, [
          el('div', { class: 'nv-port-head' }, [
            el('span', { class: 'nv-port-badge', textContent: 'IN PORT' }),
            el('span', { class: 'nv-port-kind', textContent: P.kindLabel.toUpperCase() }),
          ]),
          el('div', { class: 'nv-port-name', textContent: P.name }),
          el('p', { class: 'nv-port-text', textContent: P.text }),
          el('div', { class: 'nv-port-flag' }, [
            ...(ps.owner ? [Object.assign(el('span', { class: 'nv-flag' }), { innerHTML: emblemSvg(ps.owner) })] : []),
            el('span', { class: 'nv-port-v', textContent: ps.owner ? `${regime(ps.owner).name} · ${regime(ps.owner).leader} · “${regime(ps.owner).motto}”` : 'Independent: belongs to nobody, yet' }),
          ]),
          el('div', { class: 'nv-loy' }, [el('span', { class: 'nv-lbl', textContent: `LOYALTY ${Math.round(ps.loyalty)} %` }), el('span', { class: 'nv-loy-bar' }, [loy])]),
        ]),
      ]),
      ...(closed ? [
        el('div', { class: 'nv-port-wait', role: 'status' } as any, [
          el('b', { textContent: 'You are still on watch' }),
          el('span', { textContent: 'The market, the fuel depot, the colony office and the lanes out open when your shift ends.' }),
        ]),
        holdBox(null),
      ] : [
        fuelBox(at),
        el('div', { class: 'nv-port-grid' }, [marketBoard(at), el('div', { class: 'nv-port-side' }, [holdBox(at), colonyBox(at)])]),
        lanesBox(at),
      ]),
    );
  }

  function renderNews() {
    const list = campaign.dispatches().slice(0, 10);
    news.replaceChildren(
      boxHead('dispatches', 'SECTOR DISPATCHES', 'what the relays picked up'),
      ...(list.length ? list.map((x) => {
        const row = el('div', { class: `nv-news-row tone-${x.tone}` }, [
          el('span', { class: 'nv-news-t', textContent: new Date(x.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) }),
          el('span', { textContent: x.text }),
        ]);
        if (x.regime) row.style.setProperty('--rc', regime(x.regime).rgb);
        return row;
      }) : [el('div', { class: 'nv-news-row', textContent: 'Quiet on the relays.' })]),
    );
  }

  function renderPanel() { paintDepart(); renderRegimes(); renderCourse(); renderOrders(); renderPort(); renderNews(); }
  function renderAll() { renderChart(); renderPanel(); }

  // the sector moves on its own: redraw the chart every few seconds while it is open
  let ticks = 0;
  bus.on((e) => {
    if (e.type === 'side-drawer' && e.source === 'nav') {
      // the chart's SVG animations (the ship's ping, contested rings) stop while the drawer is shut
      const svg = host.querySelector('svg');
      if (svg) { if (e.value) svg.unpauseAnimations(); else svg.pauseAnimations(); }
    }
    if (e.type === 'contact' && d.isOpen()) renderPanel();
    if (e.type === 'campaign-tick') {
      const lost = Boolean(adriftState() || (detourState() && detourState()!.leg !== 'hold'));   // off her lane: watch her go
      if (d.isOpen() && (++ticks % 3 === 0 || lost)) { renderChart(); if (isShiftRunning() || lost || distressCall()) renderCourse(); }
      return;
    }
    if (e.type === 'campaign') {
      paintHandle();
      if (d.isOpen()) { campaign.seen(); renderAll(); }
      return;
    }
    if (e.type === 'hull' && isShiftRunning()) return;
    if (e.type === 'shift' || e.type === 'crew' || e.type === 'wallet' || e.type === 'hull') {
      paintHandle();
      if (d.isOpen()) { if (e.type === 'shift') renderAll(); else renderPanel(); }
    }
  });

  paintHandle();
  renderAll();
  return d.root;
}
