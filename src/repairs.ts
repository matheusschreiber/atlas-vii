/**
 * REPAIRS drawer: damage control, off shift.
 *
 * A hull plate fills the tray with one repair job on it. Jobs take turns
 * (WELD, then BOLT-DOWN, then WELD …); each one is a small skill game in its
 * own file (repair-*.ts) and scores a quality from 0 to 1, which restores
 * hull in proportion. Each job uses up parts (credits), paid when the work
 * starts. Locked while a shift runs.
 *
 * Stranded in port with no fuel and no money, there is one more place to work: the FUEL STILL
 * (repair-still.ts), which makes fuel for nothing but time.
 */
import { bus, el } from './utils';
import { sfx } from './sfx';
import { createSideDrawer } from './sidedrawer';
import { formatCredits, hull, isShiftRunning, wallet } from './shift';
import { H, MAX_RESTORE, W, plateTexture, rand, type Input, type Job, type JobCtx, type JobFactory } from './repair-common';
import { weldJob } from './repair-weld';
import { boltJob } from './repair-bolts';
import { BATCH_FUEL, stillJob } from './repair-still';
import { brewFuel, dockedAt, fuel } from './campaign';
import { CREW, crew, repairStation, type CrewId } from './crew';

/** A crew station is smaller than the hull: the same job restores more of it. */
const STATION_SCALE = 3;

const JOBS: { title: string; make: JobFactory }[] = [
  { title: 'WELD', make: weldJob },
  { title: 'BOLT-DOWN', make: boltJob },
];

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
  // where the work goes: the ship's hull, or a crew member's station
  let target: 'atlas' | CrewId = 'atlas';
  const targets = el('div', { class: 'rp-targets' });
  const targetHull = () => (target === 'atlas' ? hull.get() : crew.state(target).condition);
  const targetName = () => (atStill ? 'TANK' : target === 'atlas' ? 'HULL' : CREW.find((c) => c.id === target)!.station);
  function paintTargets() {
    const opts: ('atlas' | CrewId)[] = ['atlas', ...crew.present().map((c) => c.id)];
    if (target !== 'atlas' && !opts.includes(target)) target = 'atlas';
    targets.replaceChildren(el('span', { class: 'rp-lbl', textContent: 'WORKING ON' }), ...opts.map((t) => {
      const b = el('button', { class: `rp-target${t === target && !atStill ? ' on' : ''}`, type: 'button', textContent: t === 'atlas' ? 'HULL' : CREW.find((c) => c.id === t)!.station });
      b.disabled = job.started && !job.done;
      b.addEventListener('click', () => { leaveStill(); target = t; refresh(); });
      return b;
    }));
    // always on show, so you know it is there; it lights up when you need it, and says why when it is shut
    const b = el('button', { class: `rp-target${fuel.stranded() ? ' still' : ''}${atStill ? ' on' : ''}`, type: 'button', textContent: 'FUEL STILL' });
    b.disabled = job.started && !job.done;
    b.addEventListener('click', openStill);
    targets.append(b);
  }
  const canvas = el('canvas', { class: 'rp-canvas' });
  const stamp = el('div', { class: 'rp-stamp' });
  const msg = el('div', { class: 'rp-msg' });
  const lock = el('div', { class: 'rp-lock', textContent: 'LOCKED · ON SHIFT' });
  const stage = el('div', { class: 'rp-stage' }, [canvas, stamp, msg, lock]);

  const meterLbl = el('span', { class: 'rp-lbl' });
  const meterFill = el('span', { class: 'rp-heat-fill' });
  const meter = el('span', { class: 'rp-heat' }, [meterFill]);
  const stateLamp = el('span', { class: 'rp-speed' });
  const statLbl = [el('span', { class: 'rp-lbl' }), el('span', { class: 'rp-lbl' })];
  const statVal = [el('span', { class: 'rp-num' }), el('span', { class: 'rp-num' })];
  const partsInfo = el('span', { class: 'rp-rod' });
  const nextBtn = el('button', { class: 'rp-btn', type: 'button' });
  const tips = el('ul', { class: 'rp-tips' });

  d.tray.append(
    targets,
    el('div', { class: 'rp-bar' }, [el('span', {}, [jobName, plateName]), hullVal]),
    stage,
    el('div', { class: 'rp-hud' }, [
      el('div', { class: 'rp-cell rp-heat-cell' }, [meterLbl, meter, stateLamp]),
      el('div', { class: 'rp-cell' }, [statLbl[0], statVal[0]]),
      el('div', { class: 'rp-cell' }, [statLbl[1], statVal[1]]),
    ]),
    el('div', { class: 'rp-foot' }, [partsInfo, nextBtn]),
    tips,
  );

  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = W * dpr; canvas.height = H * dpr;
  const g = canvas.getContext('2d')!;
  const plate = plateTexture(dpr);

  const inp: Input = { down: false, cursor: null, pressed: false, released: false };
  let shake = 0;
  let jobIx = 0;

  const ctx: JobCtx = {
    pay() {
      if (wallet.spend(job.cost, 'repairs')) { queueMicrotask(refresh); return true; }
      inp.down = false;
      refresh();
      return false;
    },
    finish(q, verdict, note) {
      inp.down = false;
      const made = BATCH_FUEL * q;
      if (atStill) brewFuel(made);
      const restored = atStill ? 0 : target === 'atlas' ? hull.repair(MAX_RESTORE * q, 'repair') : repairStation(target, MAX_RESTORE * STATION_SCALE * q);
      stamp.innerHTML = '';
      stamp.append(
        el('span', { class: 'rp-stamp-title', textContent: verdict }),
        el('span', { class: 'rp-stamp-sub', textContent: `${note} · +${(atStill ? made : restored).toFixed(1)}% ${targetName()}` }),
      );
      stamp.dataset.grade = q >= 0.7 ? 'good' : q >= 0.45 ? 'rough' : 'bad';
      stamp.classList.add('show');
      sfx.seamDone();
      refresh();
    },
    shake(n = 1) { shake = Math.max(shake, n); },
  };

  let job: Job = JOBS[jobIx].make(ctx);
  // the still: the repair job on the plate waits until you come back from it
  let atStill = false;
  let parked: Job | null = null;
  const openStill = () => {
    if (atStill || (job.started && !job.done)) return;
    if (job.done) nextJob();
    parked = job;
    atStill = true;
    job = stillJob(ctx);
    refresh();
  };
  const leaveStill = () => {
    if (!atStill) return;
    atStill = false;
    job = parked!;
    parked = null;
    stamp.classList.remove('show');
  };
  const nextJob = () => {
    if (atStill) {
      if (job.done && fuel.stranded()) { job = stillJob(ctx); stamp.classList.remove('show'); } else leaveStill();
      refresh();
      return;
    }
    jobIx = (jobIx + 1) % JOBS.length;
    job = JOBS[jobIx].make(ctx);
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
    if (atStill) {
      if (!dockedAt()) return 'THE STILL ONLY RUNS IN PORT';
      if (job.started || fuel.stranded()) return '';
      return fuel.get() >= fuel.least() ? 'STILL SHUT · ENOUGH FUEL TO LEAVE PORT' : 'STILL SHUT · YOU CAN PAY FOR FUEL IN NAV';
    }
    if (!job.paid && targetHull() >= 100) return `${targetName()} SOUND · NOTHING TO REPAIR`;
    if (!job.paid && wallet.get() < job.cost) return `NO ${job.partName.toUpperCase()} · ${formatCredits(job.cost)} NEEDED`;
    return '';
  }

  function refresh() {
    const reason = blockReason();
    d.root.classList.toggle('rp-locked', reason === 'shift');
    msg.textContent = reason && reason !== 'shift' && reason !== 'done' ? reason : '';
    msg.classList.toggle('show', Boolean(msg.textContent));
    jobName.textContent = `${job.title} · `;
    plateName.textContent = job.label;
    const goal = atStill ? fuel.stranded() : 0;
    hullVal.textContent = atStill ? `TANK ${fuel.get().toFixed(1)}%${goal ? ` OF ${Math.ceil(goal)}% NEEDED` : ''}` : `${targetName()} ${targetHull().toFixed(1)}%`;
    paintTargets();
    partsInfo.textContent = atStill ? 'Costs nothing but time' : job.paid ? `${job.partName[0].toUpperCase()}${job.partName.slice(1)} in use` : `${job.partName[0].toUpperCase()}${job.partName.slice(1)} ${formatCredits(job.cost)} · balance ${formatCredits(wallet.get())}`;
    const upcoming = JOBS[(jobIx + 1) % JOBS.length].title;
    nextBtn.disabled = !job.done && job.started;
    nextBtn.textContent = job.done ? `NEXT JOB · ${upcoming}` : `SKIP TO ${upcoming}`;
    if (atStill) nextBtn.textContent = job.done && goal ? 'NEXT BATCH' : job.started && !job.done ? 'BATCH RUNNING' : 'BACK TO REPAIRS';
    canvas.style.cursor = job.cursor;
    if (tips.dataset.job !== job.label) {
      tips.dataset.job = job.label;
      tips.replaceChildren(...job.tips.map((t) => el('li', { textContent: t })), ...(job.cost ? [el('li', { textContent: `Each job uses one ${job.partName} (${formatCredits(job.cost)}).` })] : []));
    }
  }
  bus.on((e) => { if (opened && (e.type === 'hull' || e.type === 'wallet' || e.type === 'crew' || e.type === 'campaign')) refresh(); });
  // a crew card's REPAIR button: open on their station
  bus.on((e) => {
    if (e.type !== 'repairs-open') return;
    if (e.value === 'still') openStill();
    else if (!(job.started && !job.done)) { leaveStill(); target = e.value as CrewId; }
    d.setOpen(true);
    refresh();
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
      if (!atStill || !blockReason()) job.update(dt, now, inp);   // the still's clock stops while you can't work it
      if (idle && job.started) refresh();   // no skipping or walking off from here
      inp.pressed = false; inp.released = false;
      shake = Math.max(0, shake - dt * 3);
      draw(now);
      paintHud();
      const st = job.hud(inp).stats[0];
      status = job.started && !job.done ? { title: job.title, target: targetName(), detail: `${st[0]} ${st[1]}` } : null;
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
  }

  refresh();
  draw(performance.now());
  return d.root;
}
