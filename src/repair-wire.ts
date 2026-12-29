/**
 * Repair job for the COMMAND DECK: REWIRE. Six cables have come off the captain's switchboard. Drag
 * each plug to the socket with the same letter. The board is still powered, so every socket goes live
 * and dead in turn: its lamp is red while it is live, and the ring round it runs down to the change.
 * Let go while it is dead. Plug into a live one and the cable is scorched; into the wrong one and the
 * board shorts. The plug heats up in your hand, so you cannot wait for ever either.
 */
import { sfx } from './sfx';
import {
  H, MAX_RESTORE, clamp, drawSparks, rand, spawnSpark, stepSparks,
  type Job, type JobCtx, type Pt, type Spark,
} from './repair-common';

const MARKS: [string, string][] = [['A', '#ff7a5c'], ['B', '#ffc04a'], ['C', '#6fe0a0'], ['D', '#62b8ff'], ['E', '#c79bff'], ['F', '#f0ead8']];
const N = MARKS.length;
const LX = 92, RX = 500;                  // the cable glands and the sockets
const rowY = (i: number) => 66 + i * 42;
const GRAB = 20;                          // how near a plug or a socket counts
const HOLD_S = 5;                         // seconds before a plug is too hot to hold
const SHORT_PENALTY = 0.08;
const SCORCHED = 0.3;                     // what a cable plugged in live is worth

interface Cable { mark: number; row: number; plug: Pt; q: number | null }
interface Socket { mark: number; live: boolean; left: number; span: number }

export function wireJob(ctx: JobCtx): Job {
  const shuffled = () => MARKS.map((_, i) => i).sort(() => Math.random() - 0.5);
  const home = (row: number): Pt => ({ x: LX + 62, y: rowY(row) });
  const cables: Cable[] = shuffled().map((mark, row) => ({ mark, row, plug: home(row), q: null }));
  const span = (live: boolean) => {
    const done = cables.filter((c) => c.q !== null).length / N;   // the fewer left, the shorter the safe gaps
    return live ? rand(1.1, 1.9) : rand(1.0, 1.5) - 0.45 * done;
  };
  const sockets: Socket[] = shuffled().map((mark) => { const live = Math.random() < 0.5, s = span(live); return { mark, live, span: s, left: rand(0.3, 1) * s }; });

  let held: Cable | null = null;
  let heat = 0, shorts = 0, note = '', noteT = 0, noteBad = false;
  const sparks: Spark[] = [];
  const settled = () => cables.filter((c) => c.q !== null);
  const quality = () => {
    const s = settled();
    return s.length ? clamp(s.reduce((a, c) => a + c.q!, 0) / s.length - shorts * SHORT_PENALTY, 0, 1) : 0;
  };
  const say = (text: string, bad = false) => { note = text; noteBad = bad; noteT = 1.3; };
  const zap = (p: Pt, n: number) => { for (let i = 0; i < n; i++) spawnSpark(sparks, p.x, p.y, 1.1); };

  const drop = (c: Cable) => {
    held = null;
    const i = sockets.findIndex((_, k) => Math.hypot(c.plug.x - RX, c.plug.y - rowY(k)) <= GRAB);
    if (i < 0) { sfx.tick(); return; }
    const s = sockets[i];
    if (s.mark !== c.mark) {
      if (cables.some((o) => o.q !== null && o.mark === s.mark)) { sfx.tick(); return; }   // taken: it just does not go in
      shorts++;
      zap(c.plug, 16);
      sfx.warn(); ctx.shake(0.4);
      say(`WRONG SOCKET · LOOK FOR ${MARKS[c.mark][0]}`, true);
      return;
    }
    c.plug = { x: RX, y: rowY(i) };
    if (s.live) { c.q = SCORCHED; zap(c.plug, 24); sfx.burnThrough(); ctx.shake(0.6); say('LIVE! CABLE SCORCHED', true); } else { c.q = 1; sfx.latch(); say('CONNECTED'); }
    if (settled().length === N) {
      job.done = true;
      const q = quality(), burnt = cables.filter((o) => o.q! < 1).length;
      const v = q >= 0.9 ? 'BOARD GREEN' : q >= 0.7 ? 'GOOD WIRING' : q >= 0.45 ? 'IT WORKS, MOSTLY' : 'RAT’S NEST';
      ctx.finish(q, v, `WIRING ${Math.round(q * 100)}%${burnt ? ` · ${burnt} SCORCHED` : ''}${shorts ? ` · ${shorts} SHORT${shorts > 1 ? 'S' : ''}` : ''}`);
    }
  };

  const job: Job = {
    title: 'REWIRE',
    label: `SWITCHBOARD ${['A', 'B', 'C', 'D'][Math.floor(Math.random() * 4)]}${Math.floor(rand(1, 9))}`,
    partName: 'cable set',
    cost: 12,
    cursor: 'grab',
    paid: false,
    started: false,
    done: false,
    tips: [
      'Drag each plug to the socket with the same letter.',
      'Let go only while the socket’s lamp is dark. The ring round it runs down to the next change.',
      'Plug into a red one and the cable is scorched. The wrong socket shorts the board.',
      'The plug heats up in your hand. Too hot and you drop it.',
      `A perfect board restores ${MAX_RESTORE * 3}% of the command deck.`,
    ],

    update(dt, _now, inp) {
      const cur = inp.cursor;
      if (inp.pressed && cur && !job.done && !held) {
        const c = cables.find((o) => o.q === null && Math.hypot(o.plug.x - cur.x, o.plug.y - cur.y) <= GRAB);
        if (c && (job.paid || ctx.pay())) { job.paid = job.started = true; held = c; heat = 0; sfx.clunk(); }
      }
      if (held) {
        if (cur) held.plug = { x: clamp(cur.x, 40, 560), y: clamp(cur.y, 40, H - 40) };
        heat += dt / HOLD_S;
        if (!inp.down) drop(held);
        else if (heat >= 1) { zap(held.plug, 8); held = null; sfx.sputter(); say('TOO HOT TO HOLD', true); }
      } else {
        heat = Math.max(0, heat - dt * 1.5);
        // a loose plug swings back to its place
        for (const c of cables) if (c.q === null) { const h = home(c.row), k = 1 - Math.exp(-dt * 7); c.plug = { x: c.plug.x + (h.x - c.plug.x) * k, y: c.plug.y + (h.y - c.plug.y) * k }; }
      }
      if (!job.done) for (const s of sockets) if ((s.left -= dt) <= 0) { s.live = !s.live; s.span = s.left = span(s.live); }
      noteT = Math.max(0, noteT - dt);
      stepSparks(sparks, dt);
    },

    draw(g) {
      // the open switchboard
      g.fillStyle = '#151b1d'; g.strokeStyle = '#7b8386'; g.lineWidth = 3;
      g.beginPath(); g.roundRect(48, 40, 504, 262, 8); g.fill(); g.stroke();
      g.strokeStyle = 'rgba(176,113,60,0.28)'; g.lineWidth = 3;   // copper tracks behind the sockets
      for (let i = 0; i < N; i++) { g.beginPath(); g.moveTo(RX, rowY(i)); g.lineTo(RX - 46, rowY(i)); g.lineTo(RX - 58, rowY(i) + (i < N / 2 ? 14 : -14)); g.lineTo(RX - 58, 171); g.stroke(); }
      g.font = '600 13px "Special Elite", monospace'; g.textBaseline = 'middle'; g.textAlign = 'center';

      sockets.forEach((s, i) => {
        const y = rowY(i), wired = cables.find((c) => c.q !== null && c.mark === s.mark);
        g.fillStyle = '#2a3235'; g.beginPath(); g.arc(RX, y, 14, 0, Math.PI * 2); g.fill();
        g.strokeStyle = MARKS[s.mark][1]; g.lineWidth = 2.5; g.stroke();
        g.fillStyle = '#050707'; g.beginPath(); g.arc(RX, y, 7, 0, Math.PI * 2); g.fill();
        if (!wired) { g.fillStyle = MARKS[s.mark][1]; g.fillText(MARKS[s.mark][0], RX - 25, y + 1); }
        // its lamp, and the time to the next change
        const lx = RX + 31, live = s.live && !wired && !job.done;
        g.fillStyle = wired ? (wired.q! < 1 ? '#8a5a2a' : '#55e09a') : live ? '#ff4a32' : '#20282a';
        g.shadowColor = live ? '#ff4a32' : '#55e09a'; g.shadowBlur = live || (wired && wired.q! >= 1) ? 12 : 0;
        g.beginPath(); g.arc(lx, y, 5.5, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
        if (!wired) {
          g.strokeStyle = live ? 'rgba(255,110,84,0.75)' : 'rgba(127,224,168,0.8)'; g.lineWidth = 2.5;
          g.beginPath(); g.arc(lx, y, 10, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(s.left / s.span, 0, 1)); g.stroke();
        }
      });

      // the cables, the one in hand on top
      for (const c of [...cables].sort((a, b) => Number(a === held) - Number(b === held))) {
        const y = rowY(c.row), p = c.plug, sag = Math.min(16 + Math.abs(p.x - LX) * 0.12, (292 - Math.max(y, p.y)) * 1.3),   // never off the board
           colour = MARKS[c.mark][1];
        const path = () => { g.beginPath(); g.moveTo(LX, y); g.bezierCurveTo(LX + (p.x - LX) * 0.4, y + sag, p.x - (p.x - LX) * 0.4, p.y + sag, p.x - 12, p.y); g.stroke(); };
        g.lineCap = 'round';
        g.strokeStyle = 'rgba(0,0,0,0.6)'; g.lineWidth = 9; path();
        g.strokeStyle = c.q !== null && c.q < 1 ? '#5b4636' : colour; g.lineWidth = 5; path();
        g.strokeStyle = 'rgba(255,255,255,0.3)'; g.lineWidth = 1.2; path();
        g.lineCap = 'butt';
        g.fillStyle = '#3a4346'; g.strokeStyle = '#0a0d0e'; g.lineWidth = 1.5;
        g.beginPath(); g.roundRect(LX - 22, y - 11, 24, 22, 4); g.fill(); g.stroke();
        // the plug: a metal pin and a grip with its letter
        g.fillStyle = '#c9cfd0'; g.fillRect(p.x + 4, p.y - 3, 11, 6);
        g.fillStyle = c === held && heat > 0.6 ? '#ff9a5c' : colour;
        g.beginPath(); g.roundRect(p.x - 15, p.y - 10, 21, 20, 4); g.fill(); g.stroke();
        g.fillStyle = '#14100c'; g.fillText(MARKS[c.mark][0], p.x - 4.5, p.y + 1);
      }
      drawSparks(g, sparks);
      if (noteT > 0 || !job.started) {
        g.globalAlpha = noteT > 0 ? Math.min(1, noteT * 2) : 1;
        g.fillStyle = noteT <= 0 ? '#ffd27a' : noteBad ? '#ff8a6a' : '#7fe0a8';
        g.fillText(noteT > 0 ? note : 'DRAG A PLUG TO ITS SOCKET', 300, 54);
        g.globalAlpha = 1;
      }
      g.textAlign = 'start'; g.textBaseline = 'alphabetic';
    },

    hud() {
      return {
        meter: 'PLUG HEAT',
        fill: heat,
        level: heat > 0.75 ? 'danger' : heat > 0.5 ? 'warn' : 'ok',
        state: job.done ? ['WIRED', 'ok'] : held ? ['IN HAND', heat > 0.6 ? 'warn' : 'ok'] : ['HANDS FREE', 'off'],
        stats: [['CABLES', `${settled().length}/${N}`], ['WIRING', settled().length ? `${Math.round(quality() * 100)}%` : '—']],
      };
    },
  };
  return job;
}
