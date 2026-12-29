/**
 * Repair job for the FLIGHT DECK: BOLT-DOWN. A thruster mount has shaken loose, held by eight
 * loose bolts stamped with a star sequence. Tighten them in that order: hold
 * the mouse on a bolt and the wrench ratchets, faster the longer you hold.
 * Let go inside the bolt's green torque band to lock it (dead centre is best).
 * Go past the band and the thread strips. Let go short and you can top it up,
 * but every fresh pull breaks the bolt free with a kick.
 * A bolt out of sequence warps the patch.
 */
import { sfx } from './sfx';
import {
  H, MAX_RESTORE, clamp, drawSparks, rand, rivet, spawnSpark, stencil, stepSparks,
  type Job, type JobCtx, type Pt, type Spark,
} from './repair-common';

const N = 8;
const STAR = [0, 4, 2, 6, 1, 5, 3, 7];  // tightening sequence over the positions
const HB = 5;                            // half-width of the torque band
const GRAB = 16;                         // how close to a bolt a click must land
const WARP_PENALTY = 0.08;               // seal quality lost per out-of-order bolt
const CX = 210, CY = H / 2;              // patch centre
const GX = 478, GY = H / 2, GR = 84;     // torque gauge

const SWING = 0.42;                      // rad either side of rest the wrench swings
const PULL = 0.68;                       // share of a stroke that turns the bolt; the rest is the ratchet going back

interface Bolt extends Pt {
  turn: number;           // how far round the head has been turned, rad
  order: number;          // 1-based place in the sequence
  target: number;         // centre of its torque band
  torque: number;
  state: 'loose' | 'locked' | 'stripped';
  q: number;
  flash: number;          // red flash after an out-of-order grab
}

export function boltJob(ctx: JobCtx): Job {
  const bolts: Bolt[] = Array.from({ length: N }, (_, i) => {
    const a = -Math.PI / 2 + (i / N) * Math.PI * 2;
    return { x: CX + Math.cos(a) * 98, y: CY + Math.sin(a) * 66, order: 0, turn: rand(0, 1), target: rand(52, 82), torque: 0, state: 'loose', q: 0, flash: 0 };
  });
  STAR.forEach((pos, k) => { bolts[pos].order = k + 1; });
  // the breach under the patch
  const hole: Pt[] = Array.from({ length: 22 }, (_, i) => {
    const a = (i / 22) * Math.PI * 2;
    return { x: CX + Math.cos(a) * rand(52, 72), y: CY + Math.sin(a) * rand(30, 46) };
  });

  let next = 1;                  // the order number due next
  let held: Bolt | null = null;
  let holdT = 0;
  let wobble = 1;
  // the wrench: it hangs from the cursor and drops onto the bolt you hold
  const wrench = { x: CX, y: CY, ang: 0, show: 0 };
  let stroke = 0;                // 0 … 1 through one swing
  let needle = 0;                // what the gauge shows, following the torque
  let band = 66;                 // where its green band is, sliding over to the next bolt's
  let warps = 0;
  let warpTilt = 0;
  let last: Bolt | null = null;  // the bolt the gauge is showing
  let note = '';
  let noteT = 0;
  const sparks: Spark[] = [];

  const active = () => bolts.find((b) => b.order === next) ?? null;
  /** The bolt the gauge reads: the one in the wrench, else the one that is due, else the last one. */
  const onGauge = () => held ?? active() ?? last;
  const lo = (b: Bolt) => b.target - HB;
  const hi = (b: Bolt) => b.target + HB;
  const settled = () => bolts.filter((b) => b.state !== 'loose');
  const quality = () => {
    const s = settled();
    if (!s.length) return 0;
    return clamp(s.reduce((a, b) => a + b.q, 0) / s.length - warps * WARP_PENALTY, 0, 1);
  };

  /** Where the wrench is in its swing, −1 … 1: a steady pull, then a quick, soft return. */
  const swingAt = (k: number) => (k < PULL ? -Math.cos((k / PULL) * Math.PI) : Math.cos(((k - PULL) / (1 - PULL)) * Math.PI));

  const say = (text: string) => { note = text; noteT = 1.4; };

  const lock = (b: Bolt) => {
    b.state = 'locked';
    b.q = 1 - 0.4 * Math.abs(b.torque - b.target) / HB;
    sfx.latch();
    say(Math.abs(b.torque - b.target) < 1.5 ? 'SPOT ON' : 'LOCKED');
    advance();
  };
  const strip = (b: Bolt) => {
    b.state = 'stripped';
    b.q = 0;
    held = null;
    sfx.burnThrough();
    ctx.shake(0.6);
    for (let i = 0; i < 18; i++) spawnSpark(sparks, b.x, b.y, 1.2);
    say('THREAD STRIPPED');
    advance();
  };
  const advance = () => {
    next++;
    if (next > N) {
      job.done = true;
      const q = quality();
      const stripped = bolts.filter((b) => b.state === 'stripped').length;
      const v = q >= 0.9 ? 'TIGHT SEAL' : q >= 0.7 ? 'GOOD SEAL' : q >= 0.45 ? 'LEAKY SEAL' : 'BOTCHED MOUNT';
      ctx.finish(q, v, `SEAL ${Math.round(q * 100)}%${stripped ? ` · ${stripped} STRIPPED` : ''}${warps ? ` · ${warps} WARP${warps > 1 ? 'S' : ''}` : ''}`);
    }
  };

  const job: Job = {
    title: 'BOLT-DOWN',
    label: `THRUSTER MOUNT ${Math.floor(rand(1, 9))}`,
    partName: 'bolt set',
    cost: 12,
    cursor: 'none',
    paid: false,
    started: false,
    done: false,
    tips: [
      'Tighten the bolts in the stamped order, 1 to 8. Out of order warps the mount.',
      'Hold on a bolt to ratchet it. Let go inside the green band on the gauge.',
      'Past the band the thread strips. Short of it, pull again, but each pull kicks.',
      `A perfect seal restores ${MAX_RESTORE * 3}% of the flight deck.`,
    ],

    update(dt, _now, inp) {
      const cur = inp.cursor;
      if (inp.pressed && cur && !job.done) {
        const b = bolts.find((x) => Math.hypot(x.x - cur.x, x.y - cur.y) <= GRAB);
        if (b && b.state === 'loose') {
          if (b.order !== next) {
            warps++;
            warpTilt += rand(-1, 1) > 0 ? 1.6 : -1.6;
            b.flash = 1;
            sfx.warn();
            ctx.shake(0.35);
            say(`OUT OF SEQUENCE · BOLT ${next} IS NEXT`);
          } else if (job.paid || ctx.pay()) {
            job.paid = true;
            job.started = true;
            held = b; last = b;
            holdT = 0;
            stroke = 0.12;
            // breaking the bolt free: the first pull bites, later pulls kick harder
            b.torque += b.torque > 0 ? rand(4, 9) : rand(1, 3);
            sfx.clunk();
          }
        }
      }
      if (held) {
        const b = held;
        const away = !cur || Math.hypot(b.x - cur.x, b.y - cur.y) > GRAB * 2.2;
        if (!inp.down || away) {
          held = null;
          if (b.torque > hi(b)) strip(b);
          else if (b.torque >= lo(b)) lock(b);
          else sfx.tick();
        } else {
          holdT += dt;
          wobble += (rand(0.6, 1.5) - wobble) * Math.min(1, dt * 6);
          b.torque += (10 + 55 * Math.pow(holdT, 1.4)) * wobble * dt;
          // pull, then click back for the next bite: the head turns only with the pull
          const was = stroke;
          stroke += dt * Math.min(2.6, 1.5 + holdT * 0.6);
          b.turn += SWING * (swingAt(Math.min(stroke, PULL)) - swingAt(Math.min(was, PULL)));
          if (was < PULL && stroke >= PULL) sfx.tick();
          if (stroke >= 1) stroke -= 1;
          if (b.torque > hi(b)) strip(b);
        }
      }
      const to = held ?? cur;
      if (to && !job.done) {
        const k = 1 - Math.exp(-dt * (held ? 28 : 22));
        if (wrench.show < 0.05) { wrench.x = to.x; wrench.y = to.y; }
        wrench.x += (to.x - wrench.x) * k; wrench.y += (to.y - wrench.y) * k;
        // the handle points away from the middle of the mount, clear of the other bolts
        const want = Math.atan2(to.y - CY, to.x - CX) + (held ? SWING * swingAt(stroke) : 0);
        const off = Math.atan2(Math.sin(want - wrench.ang), Math.cos(want - wrench.ang));
        wrench.ang += off * (1 - Math.exp(-dt * (held ? 30 : 9)));
      }
      wrench.show += ((to && !job.done ? 1 : 0) - wrench.show) * (1 - Math.exp(-dt * 14));
      const dial = onGauge();
      needle += ((dial?.torque ?? 0) - needle) * (1 - Math.exp(-dt * (held ? 30 : 8)));
      if (dial) band += (dial.target - band) * (1 - Math.exp(-dt * 10));
      for (const b of bolts) b.flash = Math.max(0, b.flash - dt * 2);
      noteT = Math.max(0, noteT - dt);
      stepSparks(sparks, dt);
    },

    draw(g, now) {
      stencil(g, job.label);
      const lift = 1 - settled().length / N;

      // the breach
      g.fillStyle = '#060707';
      g.beginPath(); hole.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath(); g.fill();
      g.strokeStyle = 'rgba(140,90,50,0.5)'; g.lineWidth = 2; g.stroke();

      // the patch plate (lifted until bolted, tilted by warps)
      g.save();
      g.translate(CX, CY);
      g.rotate((warpTilt * Math.PI) / 180);
      g.shadowColor = 'rgba(0,0,0,0.6)';
      g.shadowBlur = 6 + 14 * lift;
      g.shadowOffsetX = 2 + 6 * lift; g.shadowOffsetY = 3 + 8 * lift;
      const pg = g.createLinearGradient(-140, -100, 140, 100);
      pg.addColorStop(0, '#8b9396'); pg.addColorStop(0.5, '#6e7679'); pg.addColorStop(1, '#565d60');
      g.fillStyle = pg;
      g.beginPath(); g.roundRect(-140, -100, 280, 200, 16); g.fill();
      g.shadowColor = 'transparent';
      g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 1;
      g.beginPath(); g.roundRect(-136.5, -96.5, 273, 193, 13); g.stroke();
      g.fillStyle = 'rgba(30,24,16,0.35)';
      g.font = '600 11px "Special Elite", monospace';
      g.textAlign = 'center';
      g.fillText('THRUSTER MOUNT', 0, -3);
      g.fillText('TIGHTEN IN ORDER', 0, 13);
      g.textAlign = 'start';
      g.restore();

      // bolts
      const due = active();
      for (const b of bolts) {
        const out = Math.atan2(b.y - CY, b.x - CX);
        // stamped order number
        g.fillStyle = b === due && !job.done ? '#ffd27a' : 'rgba(240,232,210,0.75)';
        g.font = '12px "Special Elite", monospace';
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(String(b.order), b.x + Math.cos(out) * 24, b.y + Math.sin(out) * 24);
        // washer + hex head, turned by its torque
        rivet(g, b.x, b.y, 12);
        g.save();
        g.translate(b.x, b.y);
        g.rotate(b.turn);
        g.fillStyle = b.state === 'stripped' ? '#3c3634' : '#a4abae';
        g.strokeStyle = '#2a2f31'; g.lineWidth = 1.2;
        g.beginPath();
        for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; g[k ? 'lineTo' : 'moveTo'](Math.cos(a) * 8.5, Math.sin(a) * 8.5); }
        g.closePath(); g.fill(); g.stroke();
        g.restore();
        if (b.state === 'locked') {
          // torque witness mark across head and plate
          g.strokeStyle = b.q > 0.85 ? '#f2c14e' : '#d98b3a'; g.lineWidth = 2.5;
          g.beginPath(); g.moveTo(b.x - Math.cos(out) * 4, b.y - Math.sin(out) * 4); g.lineTo(b.x + Math.cos(out) * 15, b.y + Math.sin(out) * 15); g.stroke();
        }
        if (b.state === 'stripped') {
          g.strokeStyle = '#e0533a'; g.lineWidth = 2;
          g.beginPath(); g.moveTo(b.x - 6, b.y - 6); g.lineTo(b.x + 6, b.y + 6); g.moveTo(b.x + 6, b.y - 6); g.lineTo(b.x - 6, b.y + 6); g.stroke();
        }
        if (b === due && !job.done && b !== held) {
          const pulse = 0.5 + 0.5 * Math.sin(now / 220);
          g.strokeStyle = `rgba(255,190,70,${0.4 + 0.5 * pulse})`; g.lineWidth = 2;
          g.beginPath(); g.arc(b.x, b.y, 15 + 3 * pulse, 0, Math.PI * 2); g.stroke();
        }
        if (b.flash > 0) {
          g.strokeStyle = `rgba(255,80,50,${b.flash})`; g.lineWidth = 3;
          g.beginPath(); g.arc(b.x, b.y, 16, 0, Math.PI * 2); g.stroke();
        }
      }
      g.textAlign = 'start'; g.textBaseline = 'alphabetic';

      drawGauge(g, needle, band, onGauge(), now);
      if (wrench.show > 0.02) drawWrench(g, wrench, Boolean(held));

      drawSparks(g, sparks);

      // a short call-out
      if (noteT > 0) {
        g.globalAlpha = Math.min(1, noteT * 2);
        g.fillStyle = note.startsWith('OUT') || note.startsWith('THREAD') ? '#ff8a6a' : '#7fe0a8';
        g.font = '13px "Special Elite", monospace'; g.textAlign = 'center';
        g.fillText(note, CX, 36);
        g.textAlign = 'start'; g.globalAlpha = 1;
      }

    },

    hud() {
      const b = held ?? active();
      const t = b?.torque ?? 0;
      const inBand = b ? t >= lo(b) && t <= hi(b) : false;
      const state: [string, 'ok' | 'warn' | 'off'] = job.done ? ['SEALED', 'ok'] : !held ? ['WRENCH OFF', 'off'] : inBand ? ['RELEASE!', 'ok'] : ['TIGHTENING', 'warn'];

      return {
        meter: 'TORQUE',
        fill: t / 100,
        level: !b ? 'ok' : t > hi(b) - 1.5 ? 'danger' : inBand ? 'ok' : t > lo(b) - 12 ? 'warn' : 'ok',
        state,
        stats: [
          ['BOLTS', `${settled().length}/${N}`],
          ['SEAL', settled().length ? `${Math.round(quality() * 100)}%` : '—'],
        ],
      };
    },
  };
  return job;
}

/** A chromed ratchet: a ring head you can see the bolt through, a tapered shaft and a knurled grip. */
function drawWrench(g: CanvasRenderingContext2D, w: { x: number; y: number; ang: number; show: number }, on: boolean) {
  g.save();
  g.globalAlpha = w.show;
  g.translate(w.x, w.y);
  g.rotate(w.ang);
  // lifted off the plate it throws a longer shadow
  g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = on ? 5 : 11; g.shadowOffsetX = on ? 2 : 5; g.shadowOffsetY = on ? 3 : 9;
  const steel = g.createLinearGradient(0, -8, 0, 8);
  steel.addColorStop(0, '#f2f5f5'); steel.addColorStop(0.35, '#b9c1c3'); steel.addColorStop(0.55, '#7e888b'); steel.addColorStop(1, '#4d565a');
  g.fillStyle = steel;
  // head, neck and shaft are one piece, with the ring cut out of it
  g.beginPath();
  g.moveTo(11, -11.5);
  g.bezierCurveTo(19, -8, 24, -4.5, 34, -4);
  g.lineTo(62, -4); g.lineTo(62, 4); g.lineTo(34, 4);
  g.bezierCurveTo(24, 4.5, 19, 8, 11, 11.5);
  g.arc(0, 0, 16, Math.atan2(11.5, 11), Math.atan2(-11.5, 11) + Math.PI * 2);
  g.closePath();
  g.moveTo(10.5, 0); g.arc(0, 0, 10.5, 0, Math.PI * 2, true);
  g.fill('evenodd');
  g.shadowColor = 'transparent';
  g.strokeStyle = 'rgba(20,25,27,0.75)'; g.lineWidth = 1; g.stroke();
  // the ratchet's teeth inside the ring
  g.strokeStyle = 'rgba(25,30,32,0.8)'; g.lineWidth = 1.6; g.setLineDash([1.6, 2.6]);
  g.beginPath(); g.arc(0, 0, 11.3, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
  g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 1;
  g.beginPath(); g.arc(0, 0, 14.3, Math.PI * 1.05, Math.PI * 1.75); g.stroke();
  g.beginPath(); g.moveTo(32, -2.4); g.lineTo(60, -2.4); g.stroke();
  // the grip
  const grip = g.createLinearGradient(0, -7, 0, 7);
  grip.addColorStop(0, '#56423a'); grip.addColorStop(0.3, '#c2452c'); grip.addColorStop(0.6, '#96301d'); grip.addColorStop(1, '#48150c');
  g.fillStyle = grip; g.strokeStyle = 'rgba(20,8,5,0.8)';
  g.beginPath(); g.roundRect(58, -6.5, 42, 13, 5); g.fill(); g.stroke();
  g.strokeStyle = 'rgba(30,8,4,0.55)'; g.lineWidth = 1.2;
  for (let x = 66; x <= 90; x += 4) { g.beginPath(); g.moveTo(x, -5); g.lineTo(x, 5); g.stroke(); }
  g.fillStyle = steel; g.beginPath(); g.roundRect(56, -7, 4.5, 14, 1.5); g.fill();
  g.restore();
}

/** The torque gauge: a cream dial like the ones on the console, with the bolt's green band painted on. */
function drawGauge(g: CanvasRenderingContext2D, value: number, band: number, bolt: Bolt | null, now: number) {
  const ang = (v: number) => Math.PI * 0.75 + (clamp(v, 0, 100) / 100) * Math.PI * 1.5;
  const at = (v: number, r: number): [number, number] => [Math.cos(ang(v)) * r, Math.sin(ang(v)) * r];
  const disc = (r: number, fill: string | CanvasGradient) => { g.fillStyle = fill; g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill(); };
  const ring = (from: number, to: number, r: number, w: number, c: string) => { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.arc(0, 0, r, ang(from), ang(to)); g.stroke(); };
  g.save();
  g.translate(GX, GY);
  // the case: a dark flange and a polished bezel
  g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = 14; g.shadowOffsetY = 5;
  disc(GR + 6, '#1b2123');
  g.shadowColor = 'transparent';
  const bezel = g.createLinearGradient(-GR, -GR, GR, GR);
  bezel.addColorStop(0, '#e4e8e8'); bezel.addColorStop(0.35, '#8d9699'); bezel.addColorStop(0.65, '#454d50'); bezel.addColorStop(1, '#a5adaf');
  disc(GR + 3, bezel);
  disc(GR - 4, '#15191a');
  const face = g.createRadialGradient(-14, -22, 6, 0, 0, GR);
  face.addColorStop(0, '#efe8cf'); face.addColorStop(0.7, '#d8cfb2'); face.addColorStop(1, '#a59c81');
  disc(GR - 6, face);

  // the scale: one thin track, green where the bolt wants to be, red past it
  const R = GR - 14, loose = bolt?.state === 'loose', inBand = loose && Math.abs(value - band) <= HB;
  ring(0, 100, R, 7, 'rgba(60,50,35,0.16)');
  if (loose) {
    ring(band + HB, 100, R, 7, '#c4442e');
    ring(band - HB, band + HB, R, 9, '#2c9a5e');
    // let go now: the band lights up
    if (inBand) ring(band - HB, band + HB, R, 6, `rgba(150,255,190,${0.75 + 0.25 * Math.sin(now / 80)})`);
  }
  g.strokeStyle = '#2b241a';
  for (let v = 0; v <= 100; v += 5) {
    const big = v % 20 === 0;
    g.lineWidth = big ? 2 : 1;
    g.beginPath(); g.moveTo(...at(v, R - 5)); g.lineTo(...at(v, R - (big ? 13 : v % 10 ? 8 : 10))); g.stroke();
  }
  g.fillStyle = '#2b241a'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '600 10px "Special Elite", monospace';
  for (let v = 0; v <= 100; v += 20) { const [x, y] = at(v, R - 22); g.fillText(String(v), x, y + 1); }
  g.font = '8px "Special Elite", monospace'; g.fillStyle = 'rgba(43,36,26,0.75)';
  g.fillText('TORQUE', 0, -22);

  // which bolt, and its torque, in a little window
  g.fillStyle = '#12181a'; g.strokeStyle = '#6d6650'; g.lineWidth = 1;
  g.beginPath(); g.roundRect(-25, 34, 50, 19, 3); g.fill(); g.stroke();
  g.fillStyle = inBand ? '#7fffb4' : '#ffc46a'; g.font = '600 12px "Special Elite", monospace';
  g.fillText(value.toFixed(0), 0, 45);
  g.fillStyle = 'rgba(43,36,26,0.85)'; g.font = '8.5px "Special Elite", monospace';
  g.fillText(bolt ? `BOLT ${bolt.order}` : '', 0, 63);

  // the needle, with a counterweight and its shadow on the dial
  const pointer = (c: string, dx: number, dy: number) => {
    g.save(); g.translate(dx, dy); g.rotate(ang(value));
    g.fillStyle = c;
    g.beginPath(); g.moveTo(R - 3, 0); g.lineTo(0, 3.2); g.lineTo(-15, 4.2); g.lineTo(-15, -4.2); g.lineTo(0, -3.2); g.closePath(); g.fill();
    g.restore();
  };
  pointer('rgba(30,20,8,0.28)', 2, 4);
  pointer('#b8321c', 0, 0);
  const hub = g.createRadialGradient(-2, -3, 1, 0, 0, 8);
  hub.addColorStop(0, '#8b9497'); hub.addColorStop(1, '#1c2224');
  disc(7.5, hub);
  // glass
  const glass = g.createLinearGradient(0, -GR, 0, 4);
  glass.addColorStop(0, 'rgba(255,255,255,0.34)'); glass.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = glass; g.beginPath(); g.ellipse(0, -GR * 0.42, GR * 0.72, GR * 0.44, 0, 0, Math.PI * 2); g.fill();
  g.restore();
}
