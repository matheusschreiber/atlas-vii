/**
 * Repair job: WELD. Hold the torch on the end of the bead and drag it along
 * the crack. Torch speed decides the weld:
 *   too slow  → the plate heats up; at full heat it burns through (a hole,
 *               that stretch of seam counts for nothing);
 *   too fast  → a thin, cold joint that holds badly;
 *   steady    → a clean bead.
 * Leaving the seam only scorches the plate.
 */
import { sfx } from './sfx';
import {
  H, MAX_RESTORE, W, clamp, drawSparks, plateLabel, rand, spawnSpark, stencil, stepSparks,
  type Job, type JobCtx, type Pt, type Spark,
} from './repair-common';

const TOL = 12;                    // how far off the crack the arc still catches
const AHEAD = 38;                  // how far past the bead end the arc can grab
const V_SLOW = 45;                 // units / s: slower than this heats the plate
const V_FAST = 190;                // faster than this leaves a cold joint
const BURN_LEN = 14;               // seam lost to a burn-through

type Kind = 'good' | 'hot' | 'cold' | 'burn';
interface Sample { s0: number; s1: number; q: number; kind: Kind; t: number }
interface Crack {
  pts: Pt[];
  cum: number[];
  total: number;
  branches: { at: number; pts: Pt[] }[];
}

function newCrack(): Crack {
  const flip = Math.random() < 0.5;
  const pts: Pt[] = [];
  let x = W * 0.1, y = rand(H * 0.3, H * 0.7), dir = rand(-0.5, 0.5);
  pts.push({ x, y });
  while (x < W * 0.9) {
    dir = clamp(dir + rand(-0.7, 0.7), -1.1, 1.1);
    const step = rand(16, 30);
    x += step * Math.cos(dir) * 0.85 + 4;
    y = clamp(y + step * Math.sin(dir), H * 0.14, H * 0.86);
    pts.push({ x: Math.min(x, W * 0.9), y });
  }
  if (flip) for (const p of pts) p.x = W - p.x;
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  const branches: Crack['branches'] = [];
  for (let i = 2; i < pts.length - 2; i++) {
    if (Math.random() > 0.3) continue;
    const a = rand(0, Math.PI * 2);
    let bx = pts[i].x, by = pts[i].y;
    const br: Pt[] = [{ x: bx, y: by }];
    for (let k = 0; k < 3; k++) { bx += Math.cos(a + rand(-0.6, 0.6)) * rand(6, 12); by += Math.sin(a + rand(-0.6, 0.6)) * rand(6, 12); br.push({ x: bx, y: by }); }
    branches.push({ at: i, pts: br });
  }
  return { pts, cum, total: cum[cum.length - 1], branches };
}

export function weldJob(ctx: JobCtx): Job {
  const c = newCrack();
  let progress = 0;
  let heat = 0;
  let speed = 0;
  let onSeam = false;
  let lastHiss = 0;
  const samples: Sample[] = [];
  const burns: (Pt & { t: number })[] = [];
  const scorch: (Pt & { r: number })[] = [];
  const sparks: Spark[] = [];

  /** Point and unit tangent at arc length s. */
  const at = (s: number) => {
    s = clamp(s, 0, c.total);
    let i = 1;
    while (i < c.cum.length - 1 && c.cum[i] < s) i++;
    const a = c.pts[i - 1], b = c.pts[i];
    const len = c.cum[i] - c.cum[i - 1] || 1;
    const t = (s - c.cum[i - 1]) / len;
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, tx: (b.x - a.x) / len, ty: (b.y - a.y) / len };
  };

  /** Nearest point on the crack to p, looking only near the bead end. */
  const project = (p: Pt) => {
    let best: { s: number; d: number } | null = null;
    for (let i = 1; i < c.pts.length; i++) {
      if (c.cum[i] < progress - 20 || c.cum[i - 1] > progress + AHEAD) continue;
      const a = c.pts[i - 1], b = c.pts[i];
      const dx = b.x - a.x, dy = b.y - a.y;
      const len2 = dx * dx + dy * dy || 1;
      const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / len2, 0, 1);
      const s = c.cum[i - 1] + t * Math.sqrt(len2);
      if (s < progress - 20 || s > progress + AHEAD) continue;
      const d = Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
      if (!best || d < best.d) best = { s, d };
    }
    return best;
  };

  const quality = () => {
    let sum = 0;
    for (const smp of samples) sum += smp.q * (smp.s1 - smp.s0);
    return c.total ? clamp(sum / c.total, 0, 1) : 0;
  };

  const burnThrough = () => {
    const p = at(progress);
    burns.push({ x: p.x, y: p.y, t: performance.now() });
    const from = Math.max(0, progress - BURN_LEN);
    for (const smp of samples) if (smp.s1 > from) { smp.q = 0; smp.kind = 'burn'; }
    heat = 0.45;
    ctx.shake(1);
    sfx.burnThrough();
    for (let i = 0; i < 30; i++) spawnSpark(sparks, p.x, p.y, 2.2);
  };

  const beadColor = (kind: Kind, age: number) => {
    const k = clamp(age / 2.4, 0, 1);
    const cool = kind === 'hot' ? [92, 96, 140] : kind === 'cold' ? [120, 124, 126] : [150, 155, 158];
    const hot = [255, 236, 170], mid = [255, 120, 30];
    const [a, b, t] = k < 0.3 ? [hot, mid, k / 0.3] : [mid, cool, (k - 0.3) / 0.7];
    return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(',')})`;
  };

  const strokeSpan = (g: CanvasRenderingContext2D, s0: number, s1: number) => {
    g.beginPath();
    const p0 = at(s0); g.moveTo(p0.x, p0.y);
    for (let i = 0; i < c.pts.length; i++) if (c.cum[i] > s0 && c.cum[i] < s1) g.lineTo(c.pts[i].x, c.pts[i].y);
    const p1 = at(s1); g.lineTo(p1.x, p1.y);
    g.stroke();
  };

  const job: Job = {
    title: 'WELD',
    label: plateLabel(),
    partName: 'filler rod',
    cost: 12,
    cursor: 'none',
    paid: false,
    started: false,
    done: false,
    tips: [
      'Hold the torch on the glowing ring and trace the crack to the cross.',
      'Too slow and the plate overheats. At full heat it burns through.',
      'Too fast leaves a thin cold joint that barely holds.',
      `A perfect seam restores ${MAX_RESTORE}% of the hull, ${MAX_RESTORE * 3}% of a crew station.`,
    ],

    update(dt, now, inp) {
      onSeam = false;
      const cur = inp.cursor;
      if (inp.down && cur && !job.done) {
        const pr = project(cur);
        if (pr && pr.d <= TOL) {
          if (!job.paid) { if (!ctx.pay()) return; job.paid = true; }
          onSeam = true;
          const ds = Math.max(0, pr.s - progress);
          speed += (ds / dt - speed) * Math.min(1, dt * 7);
          const kind: Kind = speed < V_SLOW ? 'hot' : speed > V_FAST ? 'cold' : 'good';
          if (kind === 'hot') heat += dt * (0.12 + 1.05 * (1 - speed / V_SLOW));
          else heat -= dt * (kind === 'cold' ? 0.5 : 0.25);
          heat = clamp(heat, 0, 1);
          if (ds > 0) {
            job.started = true;
            const q = kind === 'good' ? 1 : kind === 'hot' ? 1 - 0.55 * heat : clamp((V_FAST / speed) * 0.75, 0.15, 0.75);
            const last = samples[samples.length - 1];
            if (last && last.kind === kind && Math.abs(last.q - q) < 0.08 && last.s1 === progress) last.s1 = pr.s;
            else samples.push({ s0: progress, s1: pr.s, q, kind, t: now });
            progress = pr.s;
          }
          if (heat >= 1) burnThrough();
          const p = at(progress);
          for (let i = 0; i < (kind === 'hot' ? 3 : 2); i++) spawnSpark(sparks, p.x, p.y, kind === 'cold' ? 1.3 : 0.9);
          if (now - lastHiss > 70) { lastHiss = now; sfx.sizzle(0.4 + heat * 0.6); }
          if (progress >= c.total - 1.5) {
            job.done = true;
            const q = quality();
            const v = q >= 0.9 ? 'PERFECT BEAD' : q >= 0.7 ? 'GOOD WELD' : q >= 0.45 ? 'ROUGH WELD' : 'BOTCHED SEAM';
            ctx.finish(q, v, `WELD ${Math.round(q * 100)}%${burns.length ? ` · ${burns.length} BURN${burns.length > 1 ? 'S' : ''}` : ''}`);
          }
        } else {
          speed *= 0.8;
          heat = clamp(heat - dt * 0.4, 0, 1);
          if (Math.random() < dt * 25) scorch.push({ x: cur.x + rand(-3, 3), y: cur.y + rand(-3, 3), r: rand(3, 7) });
          if (scorch.length > 400) scorch.shift();
          if (Math.random() < 0.5) spawnSpark(sparks, cur.x, cur.y, 0.5);
          if (now - lastHiss > 90) { lastHiss = now; sfx.sputter(); }
        }
      } else {
        speed *= 0.85;
        heat = clamp(heat - dt * 0.5, 0, 1);
      }
      stepSparks(sparks, dt);
    },

    draw(g, now, inp) {
      const cur = inp.cursor;
      g.lineCap = 'round'; g.lineJoin = 'round';
      stencil(g, job.label);

      for (const s of scorch) {
        const rg = g.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.r);
        rg.addColorStop(0, 'rgba(20,14,8,0.35)'); rg.addColorStop(1, 'rgba(20,14,8,0)');
        g.fillStyle = rg; g.fillRect(s.x - s.r, s.y - s.r, s.r * 2, s.r * 2);
      }

      // the crack
      g.strokeStyle = 'rgba(255,255,255,0.18)'; g.lineWidth = 4;
      g.save(); g.translate(0.8, 1.2); strokeSpan(g, progress, c.total); g.restore();
      g.strokeStyle = '#0c0e0f'; g.lineWidth = 3;
      strokeSpan(g, progress, c.total);
      g.lineWidth = 1; g.strokeStyle = 'rgba(10,12,13,0.8)';
      for (const br of c.branches) {
        if (c.cum[br.at] < progress) continue;
        g.beginPath(); g.moveTo(br.pts[0].x, br.pts[0].y); for (const p of br.pts) g.lineTo(p.x, p.y); g.stroke();
      }

      // heat bloom around the bead end
      if (progress > 0 && heat > 0.02) {
        const p = at(progress), r = 14 + 26 * heat;
        const rg = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
        rg.addColorStop(0, `rgba(255,${Math.round(150 - 100 * heat)},40,${0.25 + 0.45 * heat})`); rg.addColorStop(1, 'rgba(255,60,20,0)');
        g.fillStyle = rg; g.fillRect(p.x - r, p.y - r, r * 2, r * 2);
      }

      // the bead
      for (const smp of samples) {
        const age = (now - smp.t) / 1000;
        if (smp.kind === 'burn') { g.strokeStyle = '#2b2522'; g.lineWidth = 8; strokeSpan(g, smp.s0, smp.s1); continue; }
        g.lineWidth = smp.kind === 'hot' ? 10 : smp.kind === 'cold' ? 4 : 7.5;
        g.strokeStyle = 'rgba(0,0,0,0.45)';
        g.save(); g.translate(0.6, 1.4); strokeSpan(g, smp.s0, smp.s1); g.restore();
        g.strokeStyle = beadColor(smp.kind, age);
        if (smp.kind === 'cold') g.setLineDash([5, 4]);
        strokeSpan(g, smp.s0, smp.s1);
        g.setLineDash([]);
        if (smp.kind !== 'cold') {
          g.strokeStyle = age < 0.8 ? 'rgba(255,255,220,0.5)' : 'rgba(255,255,255,0.22)';
          g.lineWidth = 1;
          for (let s = Math.ceil(smp.s0 / 3.5) * 3.5; s < smp.s1; s += 3.5) {
            const p = at(s), hw = smp.kind === 'hot' ? 4 : 3;
            g.beginPath();
            g.moveTo(p.x - p.ty * hw - p.tx * 1.5, p.y + p.tx * hw - p.ty * 1.5);
            g.quadraticCurveTo(p.x + p.tx * 1.5, p.y + p.ty * 1.5, p.x + p.ty * hw - p.tx * 1.5, p.y - p.tx * hw - p.ty * 1.5);
            g.stroke();
          }
        }
      }

      // burn-through holes
      for (const b of burns) {
        const age = (now - b.t) / 1000;
        g.fillStyle = '#050403'; g.beginPath(); g.arc(b.x, b.y, 6, 0, Math.PI * 2); g.fill();
        const glow = clamp(1 - age / 3, 0, 1);
        g.strokeStyle = `rgba(${Math.round(90 + 165 * glow)},${Math.round(60 + 60 * glow)},40,0.9)`;
        g.lineWidth = 2.5; g.beginPath(); g.arc(b.x, b.y, 7.5, 0, Math.PI * 2); g.stroke();
      }

      // markers: where to weld from, and the end of the crack
      if (!job.done) {
        const p = at(progress), pulse = 0.5 + 0.5 * Math.sin(now / 220);
        if (!inp.down) {
          g.strokeStyle = `rgba(255,190,70,${0.45 + 0.45 * pulse})`; g.lineWidth = 2;
          g.beginPath(); g.arc(p.x, p.y, 10 + 4 * pulse, 0, Math.PI * 2); g.stroke();
          if (progress === 0) {
            g.fillStyle = 'rgba(255,200,90,0.9)'; g.font = '11px "Special Elite", monospace';
            g.fillText('START', p.x - 18, p.y - 18);
          }
        }
        const e = c.pts[c.pts.length - 1];
        g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 1.5;
        g.beginPath(); g.moveTo(e.x - 5, e.y - 5); g.lineTo(e.x + 5, e.y + 5); g.moveTo(e.x + 5, e.y - 5); g.lineTo(e.x - 5, e.y + 5); g.stroke();
      }

      drawSparks(g, sparks);
      // the arc itself
      if (inp.down && cur && !job.done) {
        g.globalCompositeOperation = 'lighter';
        const p = onSeam ? at(progress) : cur;
        const r = onSeam ? rand(20, 28) : rand(8, 12);
        const rg = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
        rg.addColorStop(0, 'rgba(255,255,255,1)'); rg.addColorStop(0.25, onSeam ? 'rgba(190,220,255,0.85)' : 'rgba(255,190,120,0.7)'); rg.addColorStop(1, 'rgba(120,160,255,0)');
        g.fillStyle = rg; g.fillRect(p.x - r, p.y - r, r * 2, r * 2);
        g.globalCompositeOperation = 'source-over';
      }

      // torch reticle
      if (cur && !job.done) {
        g.strokeStyle = inp.down ? 'rgba(255,255,255,0.25)' : 'rgba(255,255,255,0.7)';
        g.lineWidth = 1;
        g.beginPath(); g.arc(cur.x, cur.y, TOL, 0, Math.PI * 2);
        g.moveTo(cur.x - TOL - 4, cur.y); g.lineTo(cur.x - TOL + 3, cur.y);
        g.moveTo(cur.x + TOL - 3, cur.y); g.lineTo(cur.x + TOL + 4, cur.y);
        g.stroke();
      }
    },

    hud(inp) {
      const state: [string, 'ok' | 'warn' | 'off'] = job.done ? ['SEALED', 'ok'] : !inp.down ? ['TORCH OFF', 'off'] : !onSeam ? ['OFF SEAM', 'warn']
        : speed < V_SLOW ? ['TOO SLOW', 'warn'] : speed > V_FAST ? ['TOO FAST', 'warn'] : ['STEADY', 'ok'];
      return {
        meter: 'PLATE HEAT',
        fill: heat,
        level: heat > 0.75 ? 'danger' : heat > 0.45 ? 'warn' : 'ok',
        state,
        stats: [
          ['SEAM', `${Math.round((progress / c.total) * 100)}%`],
          ['WELD', progress > 0 ? `${Math.round((quality() * c.total / Math.max(1, progress)) * 100)}%` : '—'],
        ],
      };
    },
  };
  return job;
}
