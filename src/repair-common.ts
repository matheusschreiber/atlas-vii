/** Shared pieces for the REPAIRS drawer's jobs (repairs.ts). */

export const W = 600, H = 340;            // the plate, in canvas units
export const MAX_RESTORE = 4;             // hull % for a perfect job

export interface Pt { x: number; y: number }
export const rand = (a: number, b: number) => a + Math.random() * (b - a);
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** What the drawer feeds a job every frame. */
export interface Input {
  down: boolean;
  cursor: Pt | null;
  pressed: boolean;     // the button went down this frame
  released: boolean;    // the button came up this frame
}

/** What a job can ask of the drawer. */
export interface JobCtx {
  /** Take the job's parts cost from the wallet; false if it can't be paid. */
  pay(): boolean;
  /** The job is over: q (0..1) sets the hull restored. */
  finish(q: number, verdict: string, note: string): void;
  shake(amount?: number): void;
}

export interface Hud {
  meter: string;                              // label of the bar
  fill: number;                               // 0..1
  level: 'ok' | 'warn' | 'danger';
  state: [string, 'ok' | 'warn' | 'off'];
  stats: [string, string][];                  // two small readouts
}

export interface Job {
  title: string;                // e.g. 'WELD'
  label: string;                // stencil on the plate
  partName: string;             // 'filler rod'
  cost: number;
  tips: string[];
  cursor: string;               // CSS cursor over the canvas
  paid: boolean;
  started: boolean;             // work has begun (no skipping)
  done: boolean;
  update(dt: number, now: number, inp: Input): void;
  draw(g: CanvasRenderingContext2D, now: number, inp: Input): void;
  hud(inp: Input): Hud;
}

export type JobFactory = (ctx: JobCtx) => Job;

/** A plate number for the stencil. */
export function plateLabel(): string {
  const frame = ['3', '4', '7', '9', '12', '15'][Math.floor(Math.random() * 6)];
  return `FRAME ${frame} · PLATE ${String.fromCharCode(65 + Math.floor(Math.random() * 8))}${Math.floor(rand(1, 9))}`;
}

/** Brushed, riveted steel; drawn once and shared by every job. */
export function plateTexture(dpr: number): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = W * dpr; cv.height = H * dpr;
  const g = cv.getContext('2d')!;
  g.scale(dpr, dpr);
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#5f676a'); bg.addColorStop(0.5, '#4a5154'); bg.addColorStop(1, '#3a4043');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 900; i++) {
    g.strokeStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},${rand(0.02, 0.06)})`;
    g.lineWidth = rand(0.4, 1);
    const y = rand(0, H), x = rand(-40, W);
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + rand(30, 140), y + rand(-0.6, 0.6)); g.stroke();
  }
  for (let i = 0; i < 14; i++) {
    const x = rand(0, W), y = rand(0, H), r = rand(20, 70);
    const rg = g.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, `rgba(30,20,10,${rand(0.08, 0.18)})`); rg.addColorStop(1, 'rgba(30,20,10,0)');
    g.fillStyle = rg; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  g.strokeStyle = 'rgba(0,0,0,0.55)'; g.lineWidth = 2;
  g.strokeRect(14, 14, W - 28, H - 28);
  g.strokeStyle = 'rgba(255,255,255,0.12)'; g.lineWidth = 1;
  g.strokeRect(16, 16, W - 32, H - 32);
  for (let x = 30; x <= W - 30; x += 38) { rivet(g, x, 26); rivet(g, x, H - 26); }
  for (let y = 64; y <= H - 64; y += 38) { rivet(g, 26, y); rivet(g, W - 26, y); }
  return cv;
}

export function rivet(g: CanvasRenderingContext2D, x: number, y: number, r = 4) {
  const rg = g.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.12, x, y, r * 1.1);
  rg.addColorStop(0, '#c9cfd0'); rg.addColorStop(0.5, '#7b8386'); rg.addColorStop(1, '#2a2f31');
  g.fillStyle = rg; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
}

/** Plate stencil text. */
export function stencil(g: CanvasRenderingContext2D, text: string) {
  g.fillStyle = 'rgba(230,220,190,0.13)';
  g.font = '600 13px "Special Elite", monospace';
  g.fillText(text, 34, H - 40);
}

/** Simple spark particles. */
export interface Spark { x: number; y: number; vx: number; vy: number; life: number; max: number }
export function spawnSpark(list: Spark[], x: number, y: number, power = 1) {
  const a = rand(0, Math.PI * 2), v = rand(40, 220) * power;
  list.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, life: 0, max: rand(0.25, 0.7) });
}
export function stepSparks(list: Spark[], dt: number) {
  for (const s of list) { s.life += dt; s.vy += 420 * dt; s.x += s.vx * dt; s.y += s.vy * dt; }
  for (let i = list.length - 1; i >= 0; i--) if (list[i].life > list[i].max) list.splice(i, 1);
}
export function drawSparks(g: CanvasRenderingContext2D, list: Spark[]) {
  g.globalCompositeOperation = 'lighter';
  for (const s of list) {
    const k = 1 - s.life / s.max;
    g.strokeStyle = `rgba(255,${Math.round(170 + 80 * k)},${Math.round(80 * k)},${k})`;
    g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(s.x, s.y); g.lineTo(s.x - s.vx * 0.02, s.y - s.vy * 0.02); g.stroke();
  }
  g.globalCompositeOperation = 'source-over';
}
