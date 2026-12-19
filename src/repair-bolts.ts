/**
 * Repair job: BOLT-DOWN. A patch plate sits over a hull breach, held by eight
 * loose bolts stamped with a star sequence. Tighten them in that order: hold
 * the mouse on a bolt and the wrench ratchets, faster the longer you hold.
 * Let go inside the bolt's green torque band to lock it (dead centre is best).
 * Go past the band and the thread strips. Let go short and you can top it up,
 * but every fresh pull breaks the bolt free with a kick.
 * A bolt out of sequence warps the patch.
 */
import { sfx } from './sfx';
import {
  H, MAX_RESTORE, clamp, drawSparks, plateLabel, rand, rivet, spawnSpark, stencil, stepSparks,
  type Job, type JobCtx, type Pt, type Spark,
} from './repair-common';

const N = 8;
const STAR = [0, 4, 2, 6, 1, 5, 3, 7];  // tightening sequence over the positions
const HB = 5;                            // half-width of the torque band
const GRAB = 16;                         // how close to a bolt a click must land
const WARP_PENALTY = 0.08;               // seal quality lost per out-of-order bolt
const CX = 210, CY = H / 2;              // patch centre
const GX = 478, GY = H / 2, GR = 84;     // torque gauge

interface Bolt extends Pt {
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
    return { x: CX + Math.cos(a) * 98, y: CY + Math.sin(a) * 66, order: 0, target: rand(52, 82), torque: 0, state: 'loose', q: 0, flash: 0 };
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
  let ratchet = 0;
  let warps = 0;
  let warpTilt = 0;
  let last: Bolt | null = null;  // the bolt the gauge is showing
  let note = '';
  let noteT = 0;
  const sparks: Spark[] = [];

  const active = () => bolts.find((b) => b.order === next) ?? null;
  const lo = (b: Bolt) => b.target - HB;
  const hi = (b: Bolt) => b.target + HB;
  const settled = () => bolts.filter((b) => b.state !== 'loose');
  const quality = () => {
    const s = settled();
    if (!s.length) return 0;
    return clamp(s.reduce((a, b) => a + b.q, 0) / s.length - warps * WARP_PENALTY, 0, 1);
  };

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
      const v = q >= 0.9 ? 'TIGHT SEAL' : q >= 0.7 ? 'GOOD SEAL' : q >= 0.45 ? 'LEAKY SEAL' : 'BOTCHED PATCH';
      ctx.finish(q, v, `SEAL ${Math.round(q * 100)}%${stripped ? ` · ${stripped} STRIPPED` : ''}${warps ? ` · ${warps} WARP${warps > 1 ? 'S' : ''}` : ''}`);
    }
  };

  const job: Job = {
    title: 'BOLT-DOWN',
    label: plateLabel(),
    partName: 'patch kit',
    cost: 12,
    cursor: 'pointer',
    paid: false,
    started: false,
    done: false,
    tips: [
      'Tighten the bolts in the stamped order, 1 to 8. Out of order warps the patch.',
      'Hold on a bolt to ratchet it. Let go inside the green band on the gauge.',
      'Past the band the thread strips. Short of it, pull again, but each pull kicks.',
      `A perfect seal restores ${MAX_RESTORE}% of the hull, ${MAX_RESTORE * 3}% of a crew station.`,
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
          ratchet += (10 + 55 * Math.pow(holdT, 1.4)) * dt;
          if (ratchet > 6) { ratchet = 0; sfx.tick(); }
          if (b.torque > hi(b)) strip(b);
        }
      }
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
      const pg = g.createLinearGradient(-125, -88, 125, 88);
      pg.addColorStop(0, '#8b9396'); pg.addColorStop(0.5, '#6e7679'); pg.addColorStop(1, '#565d60');
      g.fillStyle = pg;
      g.beginPath(); g.roundRect(-125, -88, 250, 176, 14); g.fill();
      g.shadowColor = 'transparent';
      g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 1;
      g.beginPath(); g.roundRect(-122, -85, 244, 170, 12); g.stroke();
      g.fillStyle = 'rgba(30,24,16,0.35)';
      g.font = '600 11px "Special Elite", monospace';
      g.fillText('PATCH · TORQUE IN SEQUENCE', -88, 6);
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
        g.rotate(b.torque * 0.11);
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

      // the wrench on the held bolt, swinging with each ratchet stroke
      if (held) {
        const out = Math.atan2(held.y - CY, held.x - CX);
        const swing = ((held.torque * 0.09) % 0.5) - 0.25;
        g.save();
        g.translate(held.x, held.y);
        g.rotate(out + swing);
        g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = 6; g.shadowOffsetY = 3;
        const wg = g.createLinearGradient(0, -6, 0, 6);
        wg.addColorStop(0, '#d9dee0'); wg.addColorStop(0.5, '#9aa2a5'); wg.addColorStop(1, '#5e6669');
        g.fillStyle = wg;
        g.beginPath(); g.roundRect(8, -5, 78, 10, 4); g.fill();
        g.beginPath(); g.arc(0, 0, 13, 0, Math.PI * 2); g.arc(0, 0, 8, 0, Math.PI * 2, true); g.fill();
        g.restore();
      }

      // torque gauge
      const shown = held ?? (due && due.torque > 0 ? due : last) ?? due;
      const ang = (v: number) => Math.PI * 0.75 + (clamp(v, 0, 100) / 100) * Math.PI * 1.5;
      g.fillStyle = '#121617';
      g.beginPath(); g.arc(GX, GY, GR, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#7b8386'; g.lineWidth = 4; g.stroke();
      if (shown && shown.state === 'loose') {
        g.strokeStyle = 'rgba(85,224,154,0.85)'; g.lineWidth = 10;
        g.beginPath(); g.arc(GX, GY, GR - 14, ang(lo(shown)), ang(hi(shown))); g.stroke();
        g.strokeStyle = 'rgba(224,83,58,0.7)';
        g.beginPath(); g.arc(GX, GY, GR - 14, ang(hi(shown)), ang(100)); g.stroke();
      }
      g.strokeStyle = '#c9cfd0'; g.lineWidth = 1.2;
      g.fillStyle = '#9fb0a8'; g.font = '9px "Special Elite", monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
      for (let v = 0; v <= 100; v += 10) {
        const a = ang(v), r0 = GR - 6, r1 = v % 50 ? GR - 12 : GR - 18;
        g.beginPath(); g.moveTo(GX + Math.cos(a) * r0, GY + Math.sin(a) * r0); g.lineTo(GX + Math.cos(a) * r1, GY + Math.sin(a) * r1); g.stroke();
        if (v % 20 === 0) g.fillText(String(v), GX + Math.cos(a) * (GR - 28), GY + Math.sin(a) * (GR - 28));
      }
      g.fillText('TORQUE', GX, GY + 30);
      g.fillStyle = '#f0c27a'; g.font = '14px "Special Elite", monospace';
      g.fillText(shown ? `B${shown.order} · ${shown.torque.toFixed(0)}` : '—', GX, GY + 48);
      const na = ang(shown?.torque ?? 0);
      g.strokeStyle = '#ff6a3a'; g.lineWidth = 2.5;
      g.beginPath(); g.moveTo(GX, GY); g.lineTo(GX + Math.cos(na) * (GR - 10), GY + Math.sin(na) * (GR - 10)); g.stroke();
      rivet(g, GX, GY, 5);
      g.textAlign = 'start'; g.textBaseline = 'alphabetic';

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
