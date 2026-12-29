/**
 * The ATLAS-VII in 3D for the CREW drawer: a small flat-shaded model drawn on
 * a 2D canvas (no WebGL, no library: ~500 polygons, painter's sort), with the
 * crew's heads over it. Whoever has the console sits in the control room at
 * the bow; the others wander between spots aboard (one is on the spinning
 * habitat ring). Drag to turn the ship.
 *
 * It only draws while the drawer is open (start/stop), at ~30 fps.
 */
import { el } from './utils';
import { CREW, crew, crewActivity, crewHelp, helpTargetName, type CrewId } from './crew';
import { isShiftRunning } from './shift';
import { portraitSvg } from './crew-portraits';

type V = [number, number, number];
type RGB = [number, number, number];
interface Face { pts: V[]; n: V; c: V; color: RGB; glow: boolean; group: number; bias: number }
interface Sprite { p: V; r: number; color: string; group: number; blink?: number }

/* ---- vector bits ---- */
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V): V => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const centroid = (ps: V[]): V => { const c: V = [0, 0, 0]; for (const p of ps) { c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; } return [c[0] / ps.length, c[1] / ps.length, c[2] / ps.length]; };
const rotX = (p: V, a: number): V => { const c = Math.cos(a), s = Math.sin(a); return [p[0], p[1] * c - p[2] * s, p[1] * s + p[2] * c]; };

/* ---- the model (x: bow +, y: up, z: starboard) ---- */
const faces: Face[] = [];
const sprites: Sprite[] = [];
const RING_X = -0.3, RING_R = 1.95;

/** Add a polygon; its normal is turned to point away from `ref` (inside the part). */
function face(pts: V[], color: RGB, ref: V, o: { glow?: boolean; group?: number; bias?: number } = {}) {
  const c = centroid(pts);
  let n = norm(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])));
  if (dot(n, sub(c, ref)) < 0) n = [-n[0], -n[1], -n[2]];
  faces.push({ pts, n, c, color, glow: o.glow ?? false, group: o.group ?? 0, bias: o.bias ?? 0 });
}

interface Sec { x: number; ry: number; rz: number; y?: number; z?: number }
/** A tube through elliptical sections along x, mapped by `map` (for parts that point elsewhere). */
function loft(secs: Sec[], n: number, color: (i: number, k: number) => RGB, o: { map?: (p: V) => V; capStart?: RGB; capEnd?: RGB; glowEnd?: boolean; group?: number; phase?: number } = {}) {
  const map = o.map ?? ((p: V) => p);
  const ring = (s: Sec) => Array.from({ length: n }, (_, k) => {
    const a = ((k + (o.phase ?? 0.5)) / n) * Math.PI * 2;
    return map([s.x, (s.y ?? 0) + Math.sin(a) * s.ry, (s.z ?? 0) + Math.cos(a) * s.rz]);
  });
  const rings = secs.map(ring);
  const axis = (s: Sec) => map([s.x, s.y ?? 0, s.z ?? 0]);
  for (let i = 0; i < secs.length - 1; i++) {
    const ref = map([(secs[i].x + secs[i + 1].x) / 2, ((secs[i].y ?? 0) + (secs[i + 1].y ?? 0)) / 2, ((secs[i].z ?? 0) + (secs[i + 1].z ?? 0)) / 2]);
    for (let k = 0; k < n; k++) {
      const k2 = (k + 1) % n;
      face([rings[i][k], rings[i][k2], rings[i + 1][k2], rings[i + 1][k]], color(i, k), ref, { group: o.group });
    }
  }
  const last = secs.length - 1;
  if (o.capStart) face([...rings[0]].reverse(), o.capStart, axis(secs[1]), { group: o.group });
  if (o.capEnd) face(rings[last], o.capEnd, axis(secs[last - 1]), { glow: o.glowEnd, group: o.group });
}

/** An axis-aligned box (centre, half sizes), optionally mapped. */
function box(c: V, h: V, color: RGB, o: { map?: (p: V) => V; group?: number; top?: RGB } = {}) {
  const map = o.map ?? ((p: V) => p);
  const P = (sx: number, sy: number, sz: number) => map([c[0] + sx * h[0], c[1] + sy * h[1], c[2] + sz * h[2]]);
  const ref = map(c);
  const g = { group: o.group };
  face([P(-1, -1, -1), P(1, -1, -1), P(1, 1, -1), P(-1, 1, -1)], color, ref, g);
  face([P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1)], color, ref, g);
  face([P(-1, 1, -1), P(1, 1, -1), P(1, 1, 1), P(-1, 1, 1)], o.top ?? color, ref, g);
  face([P(-1, -1, -1), P(1, -1, -1), P(1, -1, 1), P(-1, -1, 1)], color, ref, g);
  face([P(-1, -1, -1), P(-1, 1, -1), P(-1, 1, 1), P(-1, -1, 1)], color, ref, g);
  face([P(1, -1, -1), P(1, 1, -1), P(1, 1, 1), P(1, -1, 1)], color, ref, g);
}

const WHITE: RGB = [222, 226, 228], PANEL: RGB = [196, 203, 208], STEEL: RGB = [112, 122, 134], DARK: RGB = [58, 64, 74];
const ORANGE: RGB = [236, 128, 52], GLASS: RGB = [70, 190, 225], WARM: RGB = [255, 214, 140];

const HULL: Sec[] = [
  { x: -4.6, ry: 0.55, rz: 0.6 }, { x: -4.25, ry: 0.82, rz: 0.88 }, { x: -3.0, ry: 0.92, rz: 0.96 },
  { x: -1.2, ry: 0.86, rz: 0.9 }, { x: 0.8, ry: 0.86, rz: 0.9 }, { x: 2.4, ry: 0.78, rz: 0.82 },
  { x: 3.4, ry: 0.6, rz: 0.64, y: 0.04 }, { x: 4.25, ry: 0.34, rz: 0.36, y: 0.1 }, { x: 4.85, ry: 0.08, rz: 0.08, y: 0.13 },
];
function hullAt(x: number): Sec {
  for (let i = 0; i < HULL.length - 1; i++) {
    const a = HULL[i], b = HULL[i + 1];
    if (x >= a.x && x <= b.x) { const t = (x - a.x) / (b.x - a.x); return { x, ry: a.ry + (b.ry - a.ry) * t, rz: a.rz + (b.rz - a.rz) * t, y: (a.y ?? 0) + ((b.y ?? 0) - (a.y ?? 0)) * t }; }
  }
  return HULL[0];
}

(function build() {
  // main hull: steel engine section aft, white panels, an orange band behind the bow
  loft(HULL, 12, (i, k) => (i <= 1 ? STEEL : i === 5 ? (k % 6 === 5 || k % 6 === 0 ? ORANGE : WHITE) : (i + k) % 2 ? WHITE : PANEL), { capStart: DARK });

  // control room: a glass canopy on top of the bow, lit from inside
  loft([
    { x: 2.0, ry: 0.05, rz: 0.36, y: 0.7 }, { x: 2.5, ry: 0.34, rz: 0.44, y: 0.68 },
    { x: 3.3, ry: 0.26, rz: 0.34, y: 0.56 }, { x: 3.8, ry: 0.04, rz: 0.12, y: 0.42 },
  ], 10, (i) => (i === 1 ? GLASS : [52, 150, 190]));

  // a row of lit windows down each side
  for (let x = -2.6; x <= 2.0; x += 0.42) {
    const s = hullAt(x), y = (s.y ?? 0) + 0.18;
    for (const side of [1, -1]) {
      const z = side * s.rz * Math.sqrt(1 - (0.18 / s.ry) ** 2) * 1.015;
      face([[x - 0.1, y - 0.06, z], [x + 0.1, y - 0.06, z], [x + 0.1, y + 0.06, z], [x - 0.1, y + 0.06, z]], WARM, [x, y, 0], { glow: true, bias: -0.06 });
    }
  }

  // engines: three bells at the stern, glowing inside
  const bells: [number, number][] = [[0.32, 0], [-0.26, 0.36], [-0.26, -0.36]];
  for (const [y, z] of bells) {
    loft([{ x: -4.5, ry: 0.2, rz: 0.2, y, z }, { x: -5.0, ry: 0.26, rz: 0.26, y, z }, { x: -5.45, ry: 0.36, rz: 0.36, y, z }], 10,
      (i, k) => (i === 0 ? DARK : k % 2 ? STEEL : [92, 100, 112]), { capEnd: [120, 200, 255], glowEnd: true });
    sprites.push({ p: [-5.6, y, z], r: 0.75, color: '120, 190, 255', group: 0 });
  }

  // radiator fins aft
  for (const side of [1, -1]) {
    box([-3.0, 0, side * 1.55], [0.75, 0.035, 0.65], [64, 74, 90], { top: [80, 96, 118] });
    box([-3.0, 0, side * 2.22], [0.78, 0.06, 0.04], ORANGE);
    sprites.push({ p: [-3.0, 0.08, side * 2.28], r: 0.12, color: side > 0 ? '80, 255, 140' : '255, 70, 60', group: 0, blink: side > 0 ? 0 : 0.5 });
  }

  // cargo pods under the belly
  const cargo: RGB[] = [[214, 118, 48], [60, 150, 150], [150, 158, 80]];
  cargo.forEach((col, i) => box([-1.7 + i * 0.85, -0.98, 0], [0.36, 0.22, 0.42], col, { top: PANEL }));

  // sensor mast and dish amidships
  box([1.0, 1.15, 0], [0.07, 0.4, 0.07], STEEL);
  // the dish's axis points up, tipped toward the bow
  const ta = 0.4, sa = Math.sin(ta), ca = Math.cos(ta);
  const up = ([x, y, z]: V): V => [1.0 + x * sa + y * ca, 1.55 + x * ca - y * sa, z];
  loft([{ x: 0, ry: 0.05, rz: 0.05 }, { x: 0.12, ry: 0.42, rz: 0.42 }, { x: 0.16, ry: 0.46, rz: 0.46 }], 12, (i) => (i ? WHITE : PANEL), { map: up, capEnd: [170, 180, 188] });
  sprites.push({ p: [1.0, 1.62, 0], r: 0.1, color: '255, 255, 255', group: 0, blink: 0.25 });

  // habitat ring and spokes: they turn (group 1)
  const segs = 24, tube = 0.2;
  const ringPt = (a: number, dy: number, dr: number): V => [RING_X + dy, Math.sin(a) * (RING_R + dr), Math.cos(a) * (RING_R + dr)];
  for (let s = 0; s < segs; s++) {
    const a0 = (s / segs) * Math.PI * 2, a1 = ((s + 1) / segs) * Math.PI * 2;
    const quad = (dy0: number, dr0: number, dy1: number, dr1: number) => [ringPt(a0, dy0, dr0), ringPt(a1, dy0, dr0), ringPt(a1, dy1, dr1), ringPt(a0, dy1, dr1)];
    const ref = ringPt((a0 + a1) / 2, 0, 0);
    const lit = s % 3 === 0;
    face(quad(-tube, tube, tube, tube), s % 2 ? WHITE : PANEL, ref, { group: 1 });                    // outer
    face(quad(-tube, -tube, tube, -tube), STEEL, ref, { group: 1 });                                   // inner
    face(quad(-tube, -tube, -tube, tube), lit ? WARM : PANEL, ref, { group: 1, glow: lit });          // aft side
    face(quad(tube, -tube, tube, tube), lit ? WARM : PANEL, ref, { group: 1, glow: lit });            // fore side
  }
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2;
    box([0, 0, 0], [0.07, 0.07, 1], STEEL, { group: 1, map: ([x, y, z]) => { const r = 1.35 + z * 0.55; return [RING_X + x, Math.sin(a) * r + Math.cos(a) * y, Math.cos(a) * r - Math.sin(a) * y]; } });
  }
})();

/* ---- where the crew can be ---- */
interface Spot { id: string; label: string; at: (ring: number) => V }
const fixed = (p: V) => () => p;
const SPOTS: Spot[] = [
  { id: 'bridge', label: 'CONTROL ROOM', at: fixed([2.85, 0.98, 0]) },
  { id: 'command', label: 'COMMAND DECK', at: fixed([-0.9, 1.0, 0]) },
  { id: 'engine', label: 'ENGINE ROOM', at: fixed([-3.9, 0.95, 0]) },
  { id: 'sensors', label: 'SENSOR BAY', at: fixed([0.7, 0.9, 0]) },
  { id: 'galley', label: 'GALLEY', at: fixed([-1.9, 0.9, 0]) },
  { id: 'cargo', label: 'CARGO HOLD', at: fixed([-0.85, -1.15, 0.45]) },
  { id: 'airlock', label: 'AIRLOCK', at: fixed([1.9, 0.1, 0.85]) },
  { id: 'flight', label: 'FLIGHT DECK', at: fixed([3.45, 0.5, 0.55]) },
  { id: 'patch-okafor', label: 'PATCHING THE HULL', at: fixed([2.0, -0.3, 0.85]) },
  { id: 'patch-holt', label: 'PATCHING THE HULL', at: fixed([-2.4, -0.4, 1.0]) },
  { id: 'patch-rios', label: 'PATCHING THE HULL', at: fixed([0.2, -0.35, 1.0]) },
  { id: 'bunks', label: 'BUNKS', at: fixed([-2.0, 0.3, -0.92]) },
  { id: 'quarters', label: 'YOUR QUARTERS', at: fixed([-1.0, 0.25, -0.92]) },
  { id: 'fins', label: 'RADIATOR WALK', at: fixed([-3.0, 0.1, -1.8]) },
  { id: 'ring', label: 'HAB RING', at: (r) => rotX([RING_X, 0, RING_R + 0.22], r) },
];
const spot = (id: string) => SPOTS.find((s) => s.id === id)!;
const HOME: Record<CrewId, string> = { okafor: 'airlock', holt: 'command', rios: 'sensors' };
/** Where each station is repaired. */
const STATION_SPOT: Record<CrewId, string> = { okafor: 'flight', holt: 'command', rios: 'sensors' };

interface Walker { id: CrewId; from: string; to: string; t0: number; dur: number; idleUntil: number; head: HTMLElement; tag: HTMLElement }

/* ---- the view ---- */
export interface ShipView { root: HTMLElement; start(): void; stop(): void; sync(): void }

export function createShipView(): ShipView {
  const root = el('div', { class: 's3' });
  const canvas = el('canvas', { class: 's3-canvas' }) as HTMLCanvasElement;
  const layer = el('div', { class: 's3-layer' });
  // you: a marker, not a face. At the console on shift, in your quarters off it
  const youTag = el('span', { class: 's3-tag' });
  const you = el('div', { class: 's3-you' }, [el('span', { class: 's3-you-mark' }), el('span', { class: 's3-you-name', textContent: 'YOU' }), youTag]);
  const hint = el('div', { class: 's3-hint', textContent: 'drag to turn' });
  root.append(canvas, layer, hint);
  const ctx = canvas.getContext('2d')!;
  let W = 0, H = 0, dpr = 1;
  let stars: HTMLCanvasElement | null = null;

  const walkers = new Map<CrewId, Walker>();
  for (const c of CREW) {
    const head = el('div', { class: 's3-head' });
    head.style.setProperty('--cc', c.color);
    const face = el('div', { class: 's3-face' });
    face.innerHTML = portraitSvg(c.id, 's3-img', true);
    const tag = el('span', { class: 's3-tag' });
    head.append(face, el('span', { class: 's3-name', textContent: c.call }), tag);
    layer.append(head);
    walkers.set(c.id, { id: c.id, from: HOME[c.id], to: HOME[c.id], t0: 0, dur: 0, idleUntil: 0, head, tag });
  }
  layer.append(you);

  let inControl: CrewId | null = null;
  let onShift = false;
  function sync() {
    onShift = isShiftRunning();
    inControl = onShift ? null : crewActivity().who;
    for (const w of walkers.values()) {
      const away = crew.state(w.id).away;
      w.head.hidden = away;
      w.head.classList.toggle('asleep', Boolean(crew.state(w.id).asleep));
      w.head.classList.toggle('control', w.id === inControl);
    }
    you.classList.toggle('control', onShift);
    youTag.textContent = onShift ? 'CONTROL ROOM · IN CONTROL' : 'YOUR QUARTERS · OFF WATCH';
  }

  /* camera: drag to turn */
  let yaw = 0.5, pitch = 0.3, drag: { x: number; y: number; yaw: number; pitch: number } | null = null;
  canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, yaw, pitch }; canvas.setPointerCapture(e.pointerId); root.classList.add('dragging'); });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    yaw = drag.yaw - (e.clientX - drag.x) * 0.01;
    pitch = Math.max(-0.2, Math.min(1.1, drag.pitch + (e.clientY - drag.y) * 0.006));
  });
  const endDrag = () => { drag = null; root.classList.remove('dragging'); };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  function resize() {
    const r = root.getBoundingClientRect();
    if (!r.width) return;
    dpr = Math.min(1.5, window.devicePixelRatio || 1);
    W = r.width; H = r.height;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    // the star field is drawn once per size
    stars = document.createElement('canvas');
    stars.width = canvas.width; stars.height = canvas.height;
    const s = stars.getContext('2d')!;
    let seed = 77;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 160; i++) {
      s.globalAlpha = 0.2 + rnd() * 0.7;
      s.fillStyle = rnd() < 0.15 ? '#ffd9a8' : '#cfe4ff';
      const z = (rnd() < 0.08 ? 1.6 : 0.8) * dpr;
      s.fillRect(rnd() * stars.width, rnd() * stars.height, z, z);
    }
  }
  const ro = new ResizeObserver(resize);
  ro.observe(root);

  // per-frame scratch
  type Item = { d: number; f?: Face; s?: Sprite; pts?: number[]; sx?: number; sy?: number; sr?: number };
  let raf = 0, last = 0;
  const t00 = performance.now();

  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    if (now - last < 32 || !W) return;   // ~30 fps is plenty
    last = now;
    const t = (now - t00) / 1000;
    const ringA = t * 0.18;
    const yw = yaw + (drag ? 0 : Math.sin(t * 0.13) * 0.3);
    const cy = Math.cos(yw), sy = Math.sin(yw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const bob = Math.sin(t * 0.7) * 0.06;
    const D = 15;
    const scale = Math.min(W / 12.2, H / 5.6) * dpr;
    const f = scale * D, ox = (W * dpr) / 2 + scale * 0.25, oy = (H * dpr) / 2 + scale * 0.1;

    const view = (p: V): V => {
      const x1 = p[0] * cy - p[2] * sy, z1 = p[0] * sy + p[2] * cy, y0 = p[1] + bob;
      return [x1, y0 * cp - z1 * sp, z1 * cp + y0 * sp];
    };
    const viewN = (n: V): V => {
      const x1 = n[0] * cy - n[2] * sy, z1 = n[0] * sy + n[2] * cy;
      return [x1, n[1] * cp - z1 * sp, z1 * cp + n[1] * sp];
    };
    const proj = (v: V): [number, number, number] => { const d = D - v[2]; return [ox + (f * v[0]) / d, oy - (f * v[1]) / d, d]; };
    const L = norm([-0.45, 0.75, 0.55]);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#05080e';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (stars) {
      const shift = ((((yw * 60 * dpr) % canvas.width) + canvas.width) % canvas.width);
      ctx.drawImage(stars, shift, 0); ctx.drawImage(stars, shift - canvas.width, 0);
    }

    const items: Item[] = [];
    for (const fc of faces) {
      const ring = fc.group === 1;
      const c = view(ring ? rotX(fc.c, ringA) : fc.c);
      const n = viewN(ring ? rotX(fc.n, ringA) : fc.n);
      if (dot(n, [-c[0], -c[1], D - c[2]]) <= 0) continue;   // facing away
      const pts: number[] = [];
      for (const p of fc.pts) { const q = proj(view(ring ? rotX(p, ringA) : p)); pts.push(q[0], q[1]); }
      items.push({ d: D - c[2] + fc.bias, f: { ...fc, n }, pts });
    }
    for (const s of sprites) {
      const v = view(s.p), q = proj(v);
      items.push({ d: q[2] - 0.3, s, sx: q[0], sy: q[1], sr: (f * s.r) / q[2] });
    }
    items.sort((a, b) => b.d - a.d);

    for (const it of items) {
      if (it.f) {
        const fc = it.f, pts = it.pts!;
        let r: number, g: number, b: number;
        if (fc.glow) {
          const k = 0.9 + Math.sin(t * 2 + pts[0] * 0.01) * 0.1;
          [r, g, b] = [fc.color[0] * k, fc.color[1] * k, fc.color[2] * k];
        } else {
          const lit = 0.32 + 0.68 * Math.max(0, dot(fc.n, L));
          const rim = Math.pow(1 - Math.abs(fc.n[2]), 3) * 0.5;
          r = fc.color[0] * lit + 40 * rim; g = fc.color[1] * lit + 80 * rim; b = fc.color[2] * lit + 120 * rim;
        }
        const col = `rgb(${r | 0},${g | 0},${b | 0})`;
        ctx.beginPath();
        ctx.moveTo(pts[0], pts[1]);
        for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
        ctx.closePath();
        ctx.fillStyle = col; ctx.strokeStyle = col; ctx.lineWidth = 0.8;
        ctx.fill(); ctx.stroke();
      } else if (it.s) {
        const s = it.s;
        let a = 0.85;
        if (s.blink != null) { const ph = (t * 0.8 + s.blink) % 1; a = ph < 0.15 ? 1 : 0.12; }
        else a = 0.75 + Math.sin(t * 9 + s.p[1] * 5) * 0.1;
        const grd = ctx.createRadialGradient(it.sx!, it.sy!, 0, it.sx!, it.sy!, it.sr!);
        grd.addColorStop(0, `rgba(${s.color},${a})`);
        grd.addColorStop(0.35, `rgba(${s.color},${a * 0.35})`);
        grd.addColorStop(1, `rgba(${s.color},0)`);
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = grd;
        ctx.fillRect(it.sx! - it.sr!, it.sy! - it.sr!, it.sr! * 2, it.sr! * 2);
        ctx.globalCompositeOperation = 'source-over';
      }
    }

    // the crew: heads over their spots
    const centreDepth = D - view([0, 0, 0])[2];
    const place = (elx: HTMLElement, p: V, lift: number) => {
      const v = view(p), q = proj(v);
      const behind = q[2] > centreDepth + 0.35;
      elx.style.transform = `translate(${(q[0] / dpr).toFixed(1)}px, ${(q[1] / dpr - lift).toFixed(1)}px)`;
      elx.classList.toggle('behind', behind);
      elx.style.zIndex = String(1000 - Math.round(q[2] * 20));
    };
    for (const w of walkers.values()) {
      if (w.head.hidden) continue;
      let p: V, label: string, walking = false;
      if (w.id === inControl) {
        w.from = w.to = 'bridge'; w.dur = 0;
        p = spot('bridge').at(ringA); label = 'CONTROL ROOM · IN CONTROL';
      } else {
        if (w.to === 'bridge' && w.from === 'bridge') w.to = HOME[w.id];   // handed over: off to their station
        // asked for help: off to the part, and stay there until done
        const job = crewHelp(w.id);
        const asleep = w.head.classList.contains('asleep');
        if (asleep) {
          if (w.to !== 'bunks') { w.from = w.to; w.to = 'bunks'; w.t0 = now; w.dur = 3000; }
          w.idleUntil = now + 2000;
        } else if (job?.working) {
          const pt = job.target === 'hull' ? `patch-${w.id}` : STATION_SPOT[job.target];
          if (w.to !== pt) { w.from = w.to; w.to = pt; w.t0 = now; w.dur = 3000; }
          w.idleUntil = now + 2000;
        }
        const k = w.dur ? Math.min(1, (now - w.t0) / w.dur) : 1;
        if (k >= 1 && w.from !== w.to) { w.from = w.to; w.idleUntil = now + 5000 + Math.random() * 9000; }
        if (k >= 1 && now >= w.idleUntil) {
          const taken = new Set([...walkers.values()].flatMap((o) => (o === w ? [] : [o.to])));
          const options = SPOTS.filter((s) => s.id !== 'bridge' && s.id !== 'quarters' && s.id !== 'bunks' && !s.id.startsWith('patch') && s.id !== w.from && !taken.has(s.id));
          const next = options[Math.floor(Math.random() * options.length)];
          if (next) {
            const a = spot(w.from).at(ringA), b = next.at(ringA);
            w.to = next.id; w.t0 = now; w.dur = Math.max(3000, Math.hypot(...sub(a, b)) * 1300);
          }
        }
        const kk = w.dur ? Math.min(1, (now - w.t0) / w.dur) : 1;
        const a = spot(w.from).at(ringA), b = spot(w.to).at(ringA);
        const e = kk < 0.5 ? 2 * kk * kk : 1 - (-2 * kk + 2) ** 2 / 2;
        p = [a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e, a[2] + (b[2] - a[2]) * e];
        walking = w.from !== w.to && kk < 1;
        label = walking ? `→ ${spot(w.to).label}` : asleep ? 'ASLEEP · ZZZ' : job?.working ? `REPAIRING ${helpTargetName(job.target)}` : spot(w.from).label;
      }
      w.head.classList.toggle('walking', walking);
      if (w.tag.textContent !== label) w.tag.textContent = label;
      place(w.head, p, walking ? Math.abs(Math.sin(t * 7)) * 3 : 0);
    }
    place(you, spot(onShift ? 'bridge' : 'quarters').at(ringA), 0);
  }

  return {
    root,
    sync,
    start() { if (!raf) { sync(); resize(); last = 0; raf = requestAnimationFrame(frame); } },
    stop() { cancelAnimationFrame(raf); raf = 0; },
  };
}
