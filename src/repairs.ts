/**
 * REPAIRS drawer: damage control, off shift.
 *
 * Every place has a job of its own: WELD for the hull, BOLT-DOWN for the
 * flight deck, REWIRE for the command deck, CALIBRATE for the sensor bay. Each
 * one is a small skill game in its own file (repair-*.ts) and scores a quality
 * from 0 to 1, which restores the place in proportion. Each job uses up parts (credits), paid when the work
 * starts. Locked while a shift runs.
 *
 * Stranded in port with no fuel and no money, there is one more place to work: the FUEL STILL
 * (repair-still.ts), which makes fuel for nothing but time.
 */
import { bus, el } from './utils';
import { WORK_ICONS } from './icons';
import { sfx } from './sfx';
import { createSideDrawer } from './sidedrawer';
import { formatCredits, hull, isShiftRunning, wallet } from './shift';
import { H, MAX_RESTORE, W, plateTexture, rand, type Input, type Job, type JobCtx, type JobFactory } from './repair-common';
import { weldJob } from './repair-weld';
import { boltJob } from './repair-bolts';
import { wireJob } from './repair-wire';
import { scopeJob } from './repair-scope';
import { BATCH_FUEL, stillJob } from './repair-still';
import { brewFuel, dockedAt, fuel } from './campaign';
import { CREW, crew, repairStation, type CrewId } from './crew';

/** A crew station is smaller than the hull: the same job restores more of it. */
const STATION_SCALE = 3;

type Place = 'atlas' | CrewId | 'still';
/** The job each place needs. */
const JOBS: Record<Place, JobFactory> = { atlas: weldJob, okafor: boltJob, holt: wireJob, rios: scopeJob, still: stillJob };

/** The repair job in progress, if any (for the CREW board's ship status). */
let status: { title: string; target: string; detail: string } | null = null;
export const repairStatus = () => status;

export function createRepairsDrawer(): HTMLElement {
  let opened = false;
  const d = createSideDrawer({
    id: 'repairs', label: 'REPAIRS', key: 'R', ariaLabel: 'Hull repairs', side: 'right',
    onOpen: () => { opened = true; refresh(); loop(); },
  });
  bus.on((e) => { if (e.type === 'side-drawer' && e.source === 'repairs' && !e.value) opened = false; });

  d.tray.classList.add('rp-tray');
  d.tray.append(el('div', { class: 'side-head' }, [
    el('span', { class: 'side-title', textContent: 'DAMAGE CONTROL' }),
    el('span', { class: 'side-sub', textContent: 'Patch the hull between shifts. Every job done well puts integrity back.' }),
  ]));

  const jobName = el('span', { class: 'rp-job' });
  const plateName = el('span', { class: 'rp-plate-name' });
  const hullVal = el('span', { class: 'rp-hull' });
  // where the work goes: the ship's hull, a crew member's station, or the fuel still
  let place: Place = 'atlas';
  const targets = el('div', { class: 'rp-targets' });
  const level = (p: Place) => (p === 'atlas' ? hull.get() : p === 'still' ? fuel.get() : crew.state(p).condition);
  const nameOf = (p: Place) => (p === 'atlas' ? 'HULL' : p === 'still' ? 'FUEL STILL' : CREW.find((c) => c.id === p)!.station);
  const placeName = () => (place === 'still' ? 'TANK' : nameOf(place));
  function paintTargets() {
    const busy = job.started && !job.done;
    /** One place to work: its icon, its name, and how it is holding up. */
    const card = (p: Place) => {
      const pic = el('span', { class: 'rp-target-icon' });
      pic.innerHTML = WORK_ICONS[p];
      const lv = level(p), on = p === place;
      const fill = el('span', { class: 'rp-target-fill' });
      fill.style.width = `${Math.max(0, Math.min(100, lv))}%`;
      const b = el('button', { class: `rp-target${on ? ' on' : ''}${p === 'still' && fuel.stranded() ? ' still' : ''}`, type: 'button' }, [
        pic,
        el('span', { class: 'rp-target-name', textContent: nameOf(p) }),
        el('span', { class: 'rp-target-pct', textContent: `${Math.floor(lv)}%` }),
        el('span', { class: 'rp-target-bar' }, [fill]),
      ]);
      b.dataset.level = lv >= 70 ? 'good' : lv >= 35 ? 'worn' : 'bad';
      b.setAttribute('aria-pressed', String(on));
      b.disabled = busy;
      b.addEventListener('click', () => goTo(p));
      return b;
    };
    // the still is always on show, so you know it is there; it lights up when you need it, and says why when it is shut
    targets.replaceChildren(...(['atlas', ...crew.present().map((c) => c.id), 'still'] as Place[]).map(card));
  }
  const canvas = el('canvas', { class: 'rp-canvas' });
  const stamp = el('div', { class: 'rp-stamp' });
  const msgText = el('span', { class: 'rp-tag' });
  const msg = el('div', { class: 'rp-msg' }, [msgText]);
  const lock = el('div', { class: 'rp-lock' }, [el('span', { class: 'rp-tag', textContent: 'LOCKED · ON SHIFT' })]);
  const stage = el('div', { class: 'rp-stage' }, [canvas, stamp, msg, lock]);

  const meterLbl = el('span', { class: 'rp-lbl' });
  const meterFill = el('span', { class: 'rp-heat-fill' });
  const meter = el('span', { class: 'rp-heat' }, [meterFill]);
  const stateLamp = el('span', { class: 'rp-speed' });
  const statLbl = [el('span', { class: 'rp-lbl' }), el('span', { class: 'rp-lbl' })];
  const statVal = [el('span', { class: 'rp-num' }), el('span', { class: 'rp-num' })];
  const partsInfo = el('span', { class: 'rp-rod' });
  const nextBtn = el('button', { class: 'rp-btn', type: 'button' });
  // how it is done, on a work order taped under the plate
  const tips = el('ul', { class: 'rp-tips' });
  const orderTitle = el('span', { class: 'rp-order-title' });
  const order = el('div', { class: 'rp-order' }, [el('span', { class: 'cn-tape' }), el('div', { class: 'rp-order-head' }, [el('span', { textContent: 'Work order' }), orderTitle]), tips]);

  d.tray.append(
    targets,
    el('div', { class: 'rp-bench' }, [
      el('div', { class: 'rp-bar' }, [el('span', { class: 'rp-bar-job' }, [jobName, plateName]), hullVal]),
      stage,
      el('div', { class: 'rp-hud' }, [
        el('div', { class: 'rp-cell rp-heat-cell' }, [meterLbl, stateLamp, meter]),
        el('div', { class: 'rp-cell' }, [statLbl[0], statVal[0]]),
        el('div', { class: 'rp-cell' }, [statLbl[1], statVal[1]]),
      ]),
    ]),
    el('div', { class: 'rp-foot' }, [partsInfo, nextBtn]),
    order,
  );

  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = W * dpr; canvas.height = H * dpr;
  const g = canvas.getContext('2d')!;
  const plate = plateTexture(dpr);

  const inp: Input = { down: false, cursor: null, pressed: false, released: false };
  let shake = 0;

  const ctx: JobCtx = {
    pay() {
      if (wallet.spend(job.cost, 'repairs')) { queueMicrotask(refresh); return true; }
      inp.down = false;
      refresh();
      return false;
    },
    finish(q, verdict, note) {
      inp.down = false;
      let gain = BATCH_FUEL * q;
      if (place === 'still') brewFuel(gain);
      else gain = place === 'atlas' ? hull.repair(MAX_RESTORE * q, 'repair') : repairStation(place, MAX_RESTORE * STATION_SCALE * q);
      stamp.innerHTML = '';
      stamp.append(
        el('span', { class: 'rp-stamp-title', textContent: verdict }),
        el('span', { class: 'rp-stamp-sub', textContent: `${note} · +${gain.toFixed(1)}% ${placeName()}` }),
      );
      stamp.dataset.grade = q >= 0.7 ? 'good' : q >= 0.45 ? 'rough' : 'bad';
      stamp.classList.add('show');
      sfx.seamDone();
      refresh();
    },
    shake(n = 1) { shake = Math.max(shake, n); },
  };

  let job: Job = JOBS[place](ctx);
  const bench: Partial<Record<Place, Job>> = {};   // jobs not begun yet wait where you left them
  const goTo = (p: Place) => {
    if (job.started && !job.done) return;
    if (p !== place) {
      if (job.done) delete bench[place]; else bench[place] = job;
      place = p;
      job = bench[p] ??= JOBS[p](ctx);
      stamp.classList.remove('show');
    }
    refresh();
  };
  const nextJob = () => {
    job = JOBS[place](ctx);
    stamp.classList.remove('show');
    refresh();
  };

  const toPlate = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  };
  canvas.addEventListener('pointerdown', (e) => {
    inp.cursor = toPlate(e);
    if (blockReason()) return;
    inp.down = true; inp.pressed = true;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => { inp.cursor = toPlate(e); });
  const up = () => { if (inp.down) inp.released = true; inp.down = false; };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('pointerleave', () => { if (!inp.down) inp.cursor = null; });
  nextBtn.addEventListener('click', nextJob);

  /** Why work can't go on right now, or '' if it can. */
  function blockReason(): string {
    if (isShiftRunning()) return 'shift';
    if (job.done) return 'done';
    if (place === 'still') {
      if (!dockedAt()) return 'THE STILL ONLY RUNS IN PORT';
      if (job.started || fuel.stranded()) return '';
      return fuel.get() >= fuel.least() ? 'STILL SHUT · ENOUGH FUEL TO LEAVE PORT' : 'STILL SHUT · YOU CAN PAY FOR FUEL IN NAV';
    }
    if (!job.paid && level(place) >= 100) return `${placeName()} SOUND · NOTHING TO REPAIR`;
    if (!job.paid && wallet.get() < job.cost) return `NO ${job.partName.toUpperCase()} · ${formatCredits(job.cost)} NEEDED`;
    return '';
  }

  function refresh() {
    // whoever ran this station has left the ship
    if (place !== 'atlas' && place !== 'still' && !(job.started && !job.done) && !crew.present().some((c) => c.id === place)) { goTo('atlas'); return; }
    const atStill = place === 'still';
    const reason = blockReason();
    d.root.classList.toggle('rp-locked', reason === 'shift');
    msgText.textContent = reason && reason !== 'shift' && reason !== 'done' ? reason : '';
    msg.classList.toggle('show', Boolean(msgText.textContent));
    jobName.textContent = job.title;
    orderTitle.textContent = job.title.toLowerCase();
    plateName.textContent = job.label;
    const goal = atStill ? fuel.stranded() : 0;
    hullVal.textContent = atStill ? `TANK ${fuel.get().toFixed(1)}%${goal ? ` OF ${Math.ceil(goal)}% NEEDED` : ''}` : `${placeName()} ${level(place).toFixed(1)}%`;
    paintTargets();
    partsInfo.textContent = atStill ? 'Costs nothing but time' : job.paid ? `${job.partName[0].toUpperCase()}${job.partName.slice(1)} in use` : `${job.partName[0].toUpperCase()}${job.partName.slice(1)} ${formatCredits(job.cost)} · balance ${formatCredits(wallet.get())}`;
    nextBtn.disabled = !job.done;
    nextBtn.textContent = job.done ? (atStill ? 'NEXT BATCH' : 'NEXT JOB') : job.started ? 'JOB RUNNING' : 'NOT STARTED';
    nextBtn.style.visibility = job.started ? '' : 'hidden';   // nothing to press until there is a job behind you
    canvas.style.cursor = job.cursor;
    if (tips.dataset.job !== job.title) {
      tips.dataset.job = job.title;
      tips.replaceChildren(...job.tips.map((t) => el('li', { textContent: t })), ...(job.cost ? [el('li', { textContent: `Each job uses one ${job.partName} (${formatCredits(job.cost)}).` })] : []));
    }
  }
  bus.on((e) => { if (opened && (e.type === 'hull' || e.type === 'wallet' || e.type === 'crew' || e.type === 'campaign')) refresh(); });
  // a crew card's REPAIR button: open on their station
  bus.on((e) => {
    if (e.type !== 'repairs-open') return;
    d.setOpen(true);
    goTo(e.value as Place);
  });
  new MutationObserver(() => { if (isShiftRunning()) inp.down = false; refresh(); }).observe(document.body, { attributes: true, attributeFilter: ['class'] });

  function paintHud() {
    const h = job.hud(inp);
    if (meterLbl.textContent !== h.meter) meterLbl.textContent = h.meter;
    meterFill.style.width = `${Math.max(0, Math.min(1, h.fill)) * 100}%`;
    meter.dataset.level = h.level;
    if (stateLamp.textContent !== h.state[0]) stateLamp.textContent = h.state[0];
    stateLamp.dataset.state = h.state[1];
    h.stats.forEach(([l, v], i) => {
      if (statLbl[i].textContent !== l) statLbl[i].textContent = l;
      if (statVal[i].textContent !== v) statVal[i].textContent = v;
    });
  }

  function draw(now: number) {
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (shake > 0) g.translate(rand(-4, 4) * shake, rand(-4, 4) * shake);
    g.drawImage(plate, 0, 0, W, H);
    job.draw(g, now, inp);
  }

  let last = 0;
  let raf = 0;
  function loop() {
    cancelAnimationFrame(raf);
    last = performance.now();
    const frame = (now: number) => {
      if (!opened) { inp.down = false; status = null; return; }
      const dt = Math.min(0.05, (now - last) / 1000) || 0.016;
      last = now;
      if (isShiftRunning()) inp.down = false;
      const idle = !job.started;
      // nothing moves on during a shift, and the still's clock also stops whenever you can't work it
      const stop = blockReason();
      if (stop !== 'shift' && (place !== 'still' || !stop)) job.update(dt, now, inp);
      if (idle && job.started) refresh();   // no skipping or walking off from here
      inp.pressed = false; inp.released = false;
      shake = Math.max(0, shake - dt * 3);
      draw(now);
      paintHud();
      const st = job.hud(inp).stats[0];
      status = job.started && !job.done ? { title: job.title, target: placeName(), detail: `${st[0]} ${st[1]}` } : null;
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
  }

  refresh();
  draw(performance.now());
  return d.root;
}
