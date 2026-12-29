/**
 * The FUEL STILL: the way out for a captain with no fuel and no money. Scrap, coolant and a flame
 * make something that burns. Two hands on it at once: left and right sets the MIX, holding the
 * button feeds the FLAME. Fuel only drips while both sit in the green spot, and the spot wanders.
 * Too hot and the still boils over, spilling some of the batch.
 *
 * It is slow on purpose, and skill does not make it faster: a batch always takes BATCH_S, and a
 * perfect one is BATCH_FUEL % of the tank. Buying fuel must always be the better idea.
 */
import { sfx } from './sfx';
import { H, clamp, drawSparks, rand, spawnSpark, stepSparks, type Job, type JobCtx, type Spark } from './repair-common';

export const BATCH_S = 75;
export const BATCH_FUEL = 5;

const X0 = 62, Y0 = 44, CW = 296, CH = 236;   // the chart: mix across, flame up
const BOIL = 0.93;                            // over this it boils over
const SPOT = 0.15;                            // radius of the green spot
const FX = 478, FY = 212, FR = 58;            // the flask

export function stillJob(ctx: JobCtx): Job {
  let mix = 0.5, heat = 0.1, rise = 0;
  let t = 0;            // seconds into the batch
  let got = 0;          // 0 … 1 of a perfect batch
  let spills = 0;
  let near = 0;         // how good the brew is right now, 0 … 1
  let drip = 0, tick = 0, noteT = 0;
  const drops: { y: number; v: number }[] = [];
  const bubbles = Array.from({ length: 16 }, () => ({ x: rand(-1, 1), y: Math.random(), r: rand(1.5, 4), v: rand(0.3, 0.9) }));
  const sparks: Spark[] = [];
  const p1 = rand(0, 6), p2 = rand(0, 6);

  /** Where the spot is: it wanders, a little livelier as the batch goes on. */
  const spot = () => {
    const s = t * (0.8 + 0.4 * (t / BATCH_S));
    return {
      x: 0.5 + 0.24 * Math.sin(s * 0.31 + p1) + 0.1 * Math.sin(s * 0.83 + p2),
      y: 0.48 + 0.18 * Math.sin(s * 0.37 + p2) + 0.08 * Math.sin(s * 0.97 + p1),
    };
  };
  const px = (m: number) => X0 + m * CW, py = (h: number) => Y0 + (1 - h) * CH;

  const job: Job = {
    title: 'FUEL STILL',
    label: 'NOT REGULATION',
    partName: 'scrap',
    cost: 0,
    cursor: 'crosshair',
    paid: false,
    started: false,
    done: false,
    tips: [
      'Move left and right to set the mix. Hold the button to feed the flame, let go to cool it.',
      'Keep the marker in the green spot. Fuel only drips while it is inside, and the spot wanders.',
      'Into the red and it boils over: some of the batch is lost.',
      `A batch takes ${BATCH_S} seconds and makes ${BATCH_FUEL} % of the tank at best. Buying fuel is much faster.`,
    ],

    update(dt, _now, inp) {
      if (inp.pressed && !job.started) { job.started = job.paid = true; sfx.clunk(); }
      if (!job.started || job.done) { near = 0; return; }
      t += dt;
      if (inp.cursor) mix += (clamp((inp.cursor.x - X0) / CW, 0, 1) - mix) * Math.min(1, dt * 3.5);
      // the flame has some weight to it: it keeps climbing a moment after you let go
      rise += ((inp.down ? 0.34 : -0.26) - rise) * Math.min(1, dt * 3);
      heat = clamp(heat + rise * dt, 0, 1);
      if (heat <= 0) rise = Math.max(0, rise);

      const s = spot();
      const d = Math.hypot(mix - s.x, heat - s.y) / SPOT;
      near = clamp((1 - d) * 2.5, 0, 1);   // full in the middle, falling off at the rim
      got = Math.min(1, got + (near * dt) / BATCH_S);
      drip += near * dt;
      if (drip > 0.7) { drip = 0; drops.push({ y: 0, v: 0 }); sfx.tick(); }

      if (heat > BOIL) {
        spills++;
        got *= 0.8;
        heat = 0.5; rise = -0.3; noteT = 1.6;
        sfx.burnThrough();
        ctx.shake(0.7);
        for (let i = 0; i < 24; i++) spawnSpark(sparks, FX, FY - FR - 20, 1.1);
      } else if (heat > BOIL - 0.12 && (tick += dt) > 0.4) { tick = 0; sfx.sputter(); }

      for (const o of drops) { o.v += 500 * dt; o.y += o.v * dt; }
      while (drops.length && drops[0].y > 90) drops.shift();
      for (const b of bubbles) { b.y += b.v * dt * (0.2 + heat * 1.4); if (b.y > 1) { b.y = 0; b.x = rand(-1, 1); } }
      noteT = Math.max(0, noteT - dt);
      stepSparks(sparks, dt);

      if (t >= BATCH_S) {
        job.done = true;
        const v = got >= 0.85 ? 'CLEAN BURN' : got >= 0.6 ? 'IT WILL BURN' : got >= 0.3 ? 'THIN STUFF' : 'MOSTLY WATER';
        ctx.finish(got, v, `PURITY ${Math.round(got * 100)}%${spills ? ` · ${spills} SPILL${spills > 1 ? 'S' : ''}` : ''}`);
      }
    },

    draw(g, now, inp) {
      // the chart
      g.fillStyle = '#0a1210'; g.strokeStyle = '#7b8386'; g.lineWidth = 3;
      g.beginPath(); g.roundRect(X0 - 6, Y0 - 6, CW + 12, CH + 12, 6); g.fill(); g.stroke();
      g.save();
      g.beginPath(); g.rect(X0, Y0, CW, CH); g.clip();
      g.strokeStyle = 'rgba(120,255,170,0.09)'; g.lineWidth = 1;
      for (let i = 1; i < 8; i++) { g.beginPath(); g.moveTo(px(i / 8), Y0); g.lineTo(px(i / 8), Y0 + CH); g.moveTo(X0, py(i / 8)); g.lineTo(X0 + CW, py(i / 8)); g.stroke(); }
      g.fillStyle = `rgba(224,83,58,${heat > BOIL - 0.12 ? 0.45 + 0.2 * Math.sin(now / 70) : 0.3})`;
      g.fillRect(X0, Y0, CW, (1 - BOIL) * CH);
      const s = spot(), sx = px(s.x), sy = py(s.y);
      const glow = g.createRadialGradient(sx, sy, 0, sx, sy, SPOT * CW);
      glow.addColorStop(0, `rgba(85,224,154,${0.45 + 0.35 * near})`); glow.addColorStop(0.6, 'rgba(85,224,154,0.22)'); glow.addColorStop(1, 'rgba(85,224,154,0.04)');
      g.fillStyle = glow; g.strokeStyle = 'rgba(85,224,154,0.8)'; g.lineWidth = 1.5;
      g.beginPath(); g.ellipse(sx, sy, SPOT * CW, SPOT * CH, 0, 0, Math.PI * 2); g.fill(); g.stroke();
      // the brew: a cross-hair on the mix and the flame
      const mx = px(mix), my = py(heat);
      g.strokeStyle = 'rgba(255,190,90,0.35)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(mx, Y0); g.lineTo(mx, Y0 + CH); g.moveTo(X0, my); g.lineTo(X0 + CW, my); g.stroke();
      g.fillStyle = near > 0 ? '#d9ffe9' : '#ffb45a'; g.shadowColor = near > 0 ? '#55e09a' : '#ff8a2a'; g.shadowBlur = 12;
      g.beginPath(); g.arc(mx, my, 6.5, 0, Math.PI * 2); g.fill();
      g.restore();
      g.fillStyle = '#c9cfd0'; g.font = '10px "Special Elite", monospace'; g.textAlign = 'center';
      g.fillText('COOLANT  ◂  MIX  ▸  SCRAP', X0 + CW / 2, Y0 + CH + 22);
      g.save(); g.translate(X0 - 16, Y0 + CH / 2); g.rotate(-Math.PI / 2); g.fillText('FLAME', 0, 0); g.restore();

      // the pipe, the drops and the flask
      g.strokeStyle = '#2a2f31'; g.lineWidth = 13; g.lineJoin = 'round';
      const pipe = () => { g.beginPath(); g.moveTo(X0 + CW + 6, 74); g.lineTo(FX, 74); g.lineTo(FX, 98); g.stroke(); };
      pipe(); g.strokeStyle = '#b0713c'; g.lineWidth = 9; pipe(); g.strokeStyle = 'rgba(255,225,180,0.4)'; g.lineWidth = 2; pipe();
      g.fillStyle = '#ffb14a';
      for (const o of drops) { g.beginPath(); g.ellipse(FX, 102 + o.y, 2.6, 4, 0, 0, Math.PI * 2); g.fill(); }
      const flask = () => { g.beginPath(); g.moveTo(FX - 14, 128); g.lineTo(FX - 14, FY - 56); g.arc(FX, FY, FR, -Math.PI / 2 - 0.25, -Math.PI / 2 + 0.25, true); g.lineTo(FX + 14, 128); };
      g.save(); flask(); g.closePath(); g.fillStyle = 'rgba(10,16,16,0.6)'; g.fill(); g.clip();
      const top = FY + FR - got * FR * 1.75;
      const lg = g.createLinearGradient(0, top, 0, FY + FR);
      lg.addColorStop(0, '#ffc56b'); lg.addColorStop(1, '#b8590f');
      g.fillStyle = lg; g.fillRect(FX - FR, top, FR * 2, FR * 2);
      g.fillStyle = 'rgba(255,240,200,0.45)';
      for (const b of bubbles) { const y = FY + FR - b.y * FR * 1.75; if (y > top + 3) { g.beginPath(); g.arc(FX + b.x * FR * 0.7, y, b.r, 0, Math.PI * 2); g.fill(); } }
      g.restore();
      flask(); g.strokeStyle = 'rgba(210,235,235,0.75)'; g.lineWidth = 2.5; g.stroke();
      // the burner
      if (job.started && !job.done) {
        const f = (inp.down ? 1 : 0.35) * (8 + heat * 10) * (0.85 + 0.15 * Math.sin(now / 45));
        g.fillStyle = 'rgba(255,140,40,0.85)';
        for (const x of [-16, 0, 16]) { g.beginPath(); g.moveTo(FX + x - 6, FY + FR + 24); g.quadraticCurveTo(FX + x, FY + FR + 24 - f * 2, FX + x + 6, FY + FR + 24); g.fill(); }
      }
      g.fillStyle = '#2a2f31'; g.fillRect(FX - 34, FY + FR + 23, 68, 7);
      drawSparks(g, sparks);

      if (noteT > 0 || !job.started) {
        g.font = '13px "Special Elite", monospace';
        g.globalAlpha = noteT > 0 ? Math.min(1, noteT * 2) : 1;
        g.fillStyle = noteT > 0 ? '#ff8a6a' : '#ffd27a';
        g.fillText(noteT > 0 ? 'BOILED OVER' : 'HOLD TO LIGHT THE FLAME', X0 + CW / 2, noteT > 0 ? H / 2 - 60 : Y0 + CH - 3);
        g.globalAlpha = 1;
      }
      g.textAlign = 'start';
    },

    hud(inp) {
      const left = Math.max(0, Math.ceil(BATCH_S - t));
      return {
        meter: 'FLAME',
        fill: heat,
        level: heat > BOIL - 0.12 ? 'danger' : 'ok',
        state: job.done ? ['BATCH DONE', 'ok'] : !job.started ? ['UNLIT', 'off'] : near > 0 ? ['DRIPPING', 'ok'] : heat > BOIL - 0.12 ? ['TOO HOT', 'warn'] : [inp.down ? 'HEATING' : 'COOLING', 'off'],
        stats: [['LEFT', `${left}s`], ['FUEL', `+${(got * BATCH_FUEL).toFixed(1)}%`]],
      };
    },
  };
  return job;
}
