/**
 * Repair job for the SENSOR BAY: CALIBRATE. The dish has lost its reference stars. Sweep the scope: the
 * static thins, the bars climb and the pings quicken near a star. Hold the button on it to take a fix.
 * The dish is heavy and trails behind the hand, the star drifts, and the beam runs on a charge that only
 * lasts for so long, so hold it only when you are sure.
 */
import { sfx } from './sfx';
import { MAX_RESTORE, clamp, rand, type Job, type JobCtx, type Pt } from './repair-common';

const STARS = 4;
const SX = 50, SY = 42, SW = 350, SH = 256;     // the scope
const REACH = 190;                              // how far off a star is first picked up
const LOCK = 26;                                // the beam has to be this close
const FIX_S = 1.5;                              // seconds on it for a fix
const DRAIN = 8.5;                              // % of the charge a second the beam takes

export function scopeJob(ctx: JobCtx): Job {
  const dish: Pt = { x: SX + SW / 2, y: SY + SH / 2 };
  let star: Pt = { x: 0, y: 0 }, base: Pt = { x: 0, y: 0 };
  let t = 0, fix = 0, aim = 0, charge = 100, pingIn = 0, beam = false, flash = 0;
  const fixes: { at: Pt; q: number }[] = [];

  /** The next star, well away from where the dish points now. */
  const place = () => {
    do base = { x: rand(SX + 40, SX + SW - 40), y: rand(SY + 40, SY + SH - 40) };
    while (Math.hypot(base.x - dish.x, base.y - dish.y) < 110);
    star = { ...base }; fix = aim = 0;
  };
  place();
  const dist = () => Math.hypot(star.x - dish.x, star.y - dish.y);
  const signal = () => Math.pow(clamp(1 - dist() / REACH, 0, 1), 1.4);
  const quality = () => fixes.reduce((a, f) => a + f.q, 0) / STARS;
  const end = () => {
    job.done = true;
    beam = false;
    flash = 0;
    const q = clamp(quality(), 0, 1);
    const v = fixes.length < STARS ? (fixes.length ? 'HALF BLIND' : 'LOST IN SPACE') : q >= 0.88 ? 'PIN SHARP' : q >= 0.7 ? 'GOOD FIX' : 'BLURRED';
    ctx.finish(q, v, `ACCURACY ${Math.round(q * 100)}% · ${fixes.length}/${STARS} STARS`);
  };

  const job: Job = {
    title: 'CALIBRATE',
    label: `DISH ${Math.floor(rand(1, 5))} · SECTOR ${Math.floor(rand(10, 99))}`,
    partName: 'charge cell',
    cost: 12,
    cursor: 'crosshair',
    paid: false,
    started: false,
    done: false,
    tips: [
      'Sweep the scope to find each hidden star. The signal climbs and the pings quicken as you get near.',
      'Hold the button on the star to take a fix. The closer to its centre, the better.',
      'The dish is heavy and trails behind you, and the stars drift. Lead them a little.',
      'The beam drains the charge cell while you hold it. When it is flat, the job is over.',
      `A perfect set of ${STARS} stars restores ${MAX_RESTORE * 3}% of the sensor bay.`,
    ],

    update(dt, _now, inp) {
      if (job.done) return;
      if (inp.pressed && !job.started && ctx.pay()) { job.paid = job.started = true; sfx.clunk(); }
      const k = 1 - Math.exp(-dt * 4.5);
      if (inp.cursor) {
        dish.x += (clamp(inp.cursor.x, SX, SX + SW) - dish.x) * k;
        dish.y += (clamp(inp.cursor.y, SY, SY + SH) - dish.y) * k;
      }
      if (!job.started) return;
      t += dt;
      flash = Math.max(0, flash - dt * 2);
      star = { x: base.x + 20 * Math.sin(t * 0.7 + fixes.length), y: base.y + 15 * Math.sin(t * 0.93 + 2 * fixes.length) };
      const s = signal(), d = dist();
      if ((pingIn -= dt) <= 0) { pingIn = 1.15 - s * 1.0; if (s > 0.02) sfx.ping(620 + s * 900); }
      beam = inp.down;
      if (beam) charge = Math.max(0, charge - DRAIN * dt);
      if (beam && d <= LOCK) {
        fix += dt / FIX_S;
        aim += (1 - 0.6 * (d / LOCK)) * (dt / FIX_S);
        if (fix >= 1) {
          // a hand that stays within a few units of the centre gets the full mark
          fixes.push({ at: { ...star }, q: clamp((aim / fix) * 1.12, 0, 1) });
          flash = 1;
          sfx.latch();
          if (fixes.length === STARS) { end(); return; }
          place();
        }
      } else if (fix > 0) { const was = fix; fix = Math.max(0, fix - dt * 0.8); aim *= fix / was; }
      if (charge <= 0) { sfx.sputter(); end(); }
    },

    draw(g, now) {
      const s = job.started && !job.done ? signal() : 0;
      g.save();
      g.beginPath(); g.roundRect(SX, SY, SW, SH, 10); g.clip();
      g.fillStyle = '#04110d'; g.fillRect(SX, SY, SW, SH);
      g.strokeStyle = 'rgba(113,255,174,0.1)'; g.lineWidth = 1;
      for (let x = SX + 35; x < SX + SW; x += 35) { g.beginPath(); g.moveTo(x, SY); g.lineTo(x, SY + SH); g.stroke(); }
      for (let y = SY + 32; y < SY + SH; y += 32) { g.beginPath(); g.moveTo(SX, y); g.lineTo(SX + SW, y); g.stroke(); }
      // the stars already fixed, joined up like a chart
      g.strokeStyle = 'rgba(150,215,255,0.4)'; g.beginPath(); fixes.forEach((f, i) => (i ? g.lineTo(f.at.x, f.at.y) : g.moveTo(f.at.x, f.at.y))); g.stroke();
      const twinkle = (p: Pt, r: number, a: number, c: string) => {
        g.strokeStyle = `rgba(${c},${a})`; g.fillStyle = `rgba(${c},${a})`; g.lineWidth = 1.4;
        g.beginPath(); g.moveTo(p.x - r * 2.6, p.y); g.lineTo(p.x + r * 2.6, p.y); g.moveTo(p.x, p.y - r * 2.6); g.lineTo(p.x, p.y + r * 2.6); g.stroke();
        g.beginPath(); g.arc(p.x, p.y, r, 0, Math.PI * 2); g.fill();
      };
      for (const f of fixes) twinkle(f.at, 3, 0.9, '150,215,255');
      // the hidden one shows only through thin static
      const seen = job.started && !job.done ? clamp(1 - (dist() - 14) / 52, 0, 1) : 0;
      if (seen > 0) twinkle(star, 4 + Math.sin(now / 130), seen, '235,255,240');
      // static
      const grains = job.done ? 40 : Math.round(330 * (1 - s * 0.85));
      for (let i = 0; i < grains; i++) { g.fillStyle = `rgba(150,255,200,${Math.random() * 0.4})`; g.fillRect(rand(SX, SX + SW), rand(SY, SY + SH), rand(1, 3), 1.2); }
      // the dish
      if (!job.done) {
        const c = beam ? (dist() <= LOCK ? '127,255,180' : '255,150,90') : '255,200,110';
        if (beam) { const b = g.createRadialGradient(dish.x, dish.y, 0, dish.x, dish.y, LOCK * 1.5); b.addColorStop(0, `rgba(${c},0.35)`); b.addColorStop(1, `rgba(${c},0)`); g.fillStyle = b; g.fillRect(SX, SY, SW, SH); }
        g.strokeStyle = `rgba(${c},0.9)`; g.lineWidth = 1.6;
        g.beginPath(); g.arc(dish.x, dish.y, LOCK, 0, Math.PI * 2); g.stroke();
        for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { g.beginPath(); g.moveTo(dish.x + x * (LOCK - 6), dish.y + y * (LOCK - 6)); g.lineTo(dish.x + x * (LOCK + 8), dish.y + y * (LOCK + 8)); g.stroke(); }
        if (fix > 0) { g.strokeStyle = '#7fffb4'; g.lineWidth = 4; g.beginPath(); g.arc(dish.x, dish.y, LOCK + 13, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, fix)); g.stroke(); }
      }
      if (flash > 0) { g.fillStyle = `rgba(150,215,255,${flash * 0.25})`; g.fillRect(SX, SY, SW, SH); }
      g.restore();
      g.strokeStyle = '#7b8386'; g.lineWidth = 4; g.beginPath(); g.roundRect(SX, SY, SW, SH, 10); g.stroke();

      // beside it: the signal, and the stars still to find
      g.fillStyle = '#151b1d'; g.strokeStyle = '#7b8386'; g.lineWidth = 2.5;
      g.beginPath(); g.roundRect(424, SY, 126, SH, 8); g.fill(); g.stroke();
      g.textAlign = 'center'; g.font = '11px "Special Elite", monospace'; g.fillStyle = '#9fb0a8';
      g.fillText('SIGNAL', 487, SY + 24);
      const lit = Math.round(s * 10);
      for (let i = 0; i < 10; i++) { g.fillStyle = i < lit ? (i > 7 ? '#7fffb4' : i > 4 ? '#ffd27a' : '#d98b3a') : '#252d2f'; g.fillRect(458, SY + 150 - i * 12, 58, 8); }
      g.fillStyle = '#9fb0a8'; g.fillText('STARS', 487, SY + 188);
      for (let i = 0; i < STARS; i++) {
        g.beginPath(); g.arc(451 + i * 24, SY + 212, 7, 0, Math.PI * 2);
        g.fillStyle = i < fixes.length ? (fixes[i].q >= 0.8 ? '#96d7ff' : '#d98b3a') : '#0a0f0f'; g.fill(); g.strokeStyle = '#59656a'; g.lineWidth = 1.5; g.stroke();
      }
      if (!job.started) { g.font = '13px "Special Elite", monospace'; g.fillStyle = '#ffd27a'; g.fillText('CLICK TO POWER THE DISH', SX + SW / 2, SY + 26); }
      g.textAlign = 'start';
    },

    hud() {
      const on = beam && dist() <= LOCK;
      return {
        meter: 'BEAM CHARGE',
        fill: charge / 100,
        level: charge < 20 ? 'danger' : charge < 40 ? 'warn' : 'ok',
        state: job.done ? ['CALIBRATED', 'ok'] : !job.started ? ['DISH OFF', 'off'] : on ? ['TAKING FIX', 'ok'] : beam ? ['NOTHING THERE', 'warn'] : ['SWEEPING', 'off'],
        stats: [['STARS', `${fixes.length}/${STARS}`], ['ACCURACY', fixes.length ? `${Math.round((fixes.reduce((a, f) => a + f.q, 0) / fixes.length) * 100)}%` : '—']],
      };
    },
  };
  return job;
}
