/**
 * Page curl shared by the books (the manual and the stats logbook): a leaf
 * turns over by its corner, can be peeked at by hovering the lower corner,
 * dragged and flicked, or turned with the wheel and buttons.
 */
import { sfx } from './sfx';

/* -------------------------------------------------------------------------- */
/*  Page-fold geometry                                                        */
/*  A page corner C is pulled to point P. The fold line is the perpendicular  */
/*  bisector of C–P. The part of the page on C's side is lifted and mirrored  */
/*  across the fold (showing the paper's back); the page beneath shows there. */
/* -------------------------------------------------------------------------- */

type Pt = { x: number; y: number };

/** Sutherland–Hodgman: keep the part of `poly` where f(p) >= 0. */
function clipHalf(poly: Pt[], f: (p: Pt) => number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const fa = f(a);
    const fb = f(b);
    if (fa >= 0) out.push(a);
    if ((fa >= 0) !== (fb >= 0)) {
      const t = fa / (fa - fb);
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  return out;
}

const polyCss = (p: Pt[]) =>
  p.length < 3 ? 'polygon(0 0, 0 0, 0 0)' : `polygon(${p.map((q) => `${q.x.toFixed(2)}px ${q.y.toFixed(2)}px`).join(',')})`;

/** A linear-gradient whose axis is the fold normal; offsets are px from the fold line. */
function foldGradient(W: number, H: number, M: Pt, n: Pt, stops: [number, string][]): string {
  const theta = Math.atan2(n.x, -n.y);
  const L = Math.abs(W * Math.sin(theta)) + Math.abs(H * Math.cos(theta));
  const s0 = (M.x - W / 2) * n.x + (M.y - H / 2) * n.y + L / 2;
  return `linear-gradient(${theta}rad, ${stops.map(([o, c]) => `${c} ${(s0 + o).toFixed(1)}px`).join(', ')})`;
}

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

interface Turn {
  dir: 1 | -1;
  to: number;
  front: HTMLElement;   // the leaf that moves
  under: HTMLElement;   // the page revealed beneath it
  cy: number;           // y of the corner being pulled (0 = top, H = bottom)
  P: Pt;
  mode: 'peek' | 'drag' | 'anim';
}

export interface PageTurnerOptions {
  /** The positioned box the pages fill; it gets the drag, peek and wheel listeners. */
  stack: HTMLElement;
  count(): number;
  sheet(i: number): HTMLElement;
  current(): number;
  /** Make page i the current one and show only it (called at the end of every turn). */
  commit(i: number): void;
  /** Pointer-downs inside these never start a drag (buttons). */
  ignoreDrag?: string;
  /** The wheel scrolls these lists instead of turning, until they reach their end. */
  scrollable?: string;
}

export interface PageTurner {
  /** The shading and the lifted leaf's back: append them to the stack, after the pages. */
  layers: HTMLElement[];
  goto(i: number, after?: () => void): void;
  cancel(): void;
}

export function createPageTurner(o: PageTurnerOptions): PageTurner {
  const stack = o.stack;
  const underShade = document.createElement('div');
  underShade.className = 'guide-under-shade';
  const backWrap = document.createElement('div');
  backWrap.className = 'guide-back-wrap';
  const back = document.createElement('div');
  back.className = 'guide-back';
  const backShade = document.createElement('div');
  backShade.className = 'guide-back-shade';
  back.append(backShade);
  backWrap.append(back);
  let turn: Turn | null = null;
  let raf = 0;
  let pendingAfter: (() => void) | undefined;

  const dims = () => ({ W: stack.clientWidth, H: stack.clientHeight });
  /** P for progress 0 (current page flat) and 1 (target page flat). */
  const restP = (t: Turn, s: 0 | 1): Pt => {
    const { W } = dims();
    const flat = (t.dir === 1) === (s === 0); // front leaf lying flat on the right
    return { x: flat ? W : -W, y: t.cy };
  };
  const progress = (t: Turn) => {
    const { W } = dims();
    return t.dir === 1 ? (W - t.P.x) / (2 * W) : (t.P.x + W) / (2 * W);
  };

  function render() {
    if (!turn) return;
    const { W, H } = dims();
    const C = { x: W, y: turn.cy };
    const P = turn.P;
    // The leaf is bound at the spine: the corner can't travel further than
    // the page width from its spine point, nor the diagonal from the other one.
    const B1 = { x: 0, y: turn.cy };
    const B2 = { x: 0, y: turn.cy === 0 ? H : 0 };
    const D = Math.hypot(W, H);
    for (const [B, r] of [[B1, W], [B2, D]] as [Pt, number][]) {
      const d = Math.hypot(P.x - B.x, P.y - B.y);
      if (d > r) { P.x = B.x + ((P.x - B.x) * r) / d; P.y = B.y + ((P.y - B.y) * r) / d; }
    }

    const dx = C.x - P.x;
    const dy = C.y - P.y;
    const len = Math.hypot(dx, dy);
    if (len < 0.5) {
      turn.front.style.clipPath = '';
      underShade.style.display = 'none';
      backWrap.style.display = 'none';
      return;
    }
    const n = { x: dx / len, y: dy / len };
    const M = { x: (C.x + P.x) / 2, y: (C.y + P.y) / 2 };
    const side = (p: Pt) => (p.x - M.x) * n.x + (p.y - M.y) * n.y;
    const rect = [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }];
    const frontPoly = clipHalf(rect, (p) => -side(p));
    const flapPoly = clipHalf(rect, side);

    turn.front.style.clipPath = polyCss(frontPoly);
    underShade.style.display = 'block';
    backWrap.style.display = 'block';
    underShade.style.clipPath = polyCss(flapPoly);
    back.style.clipPath = polyCss(flapPoly);

    // Reflection across the fold line: X' = X - 2((X - M)·n) n
    const md = M.x * n.x + M.y * n.y;
    back.style.transform = `matrix(${1 - 2 * n.x * n.x}, ${-2 * n.x * n.y}, ${-2 * n.x * n.y}, ${1 - 2 * n.y * n.y}, ${2 * md * n.x}, ${2 * md * n.y})`;

    // Shadows fade in as the leaf lifts and out as it lands.
    const lift = Math.min(1, len / 60, (2 * W - len) / 60 + 0.15);
    const k = Math.max(0, lift);
    underShade.style.background = foldGradient(W, H, M, n, [
      [0, `rgba(35, 18, 4, ${0.5 * k})`],
      [10, `rgba(35, 18, 4, ${0.28 * k})`],
      [Math.min(70, len / 2 + 10), 'rgba(35, 18, 4, 0)'],
    ]);
    backShade.style.background = foldGradient(W, H, M, n, [
      [0, `rgba(70, 40, 10, ${0.35 * k})`],
      [6, `rgba(255, 248, 225, ${0.35 * k})`],
      [Math.max(30, len * 0.35), 'rgba(255, 248, 225, 0)'],
      [Math.max(60, len / 2), `rgba(70, 40, 10, ${0.18 * k})`],
    ]);
    backWrap.style.filter = `drop-shadow(${(-4 * k).toFixed(1)}px 2px ${(10 * k).toFixed(1)}px rgba(25, 12, 2, ${0.45 * k}))`;
  }

  function beginTurn(dir: 1 | -1, to: number, cy: number, mode: Turn['mode']): Turn {
    const from = o.current();
    const front = o.sheet(dir === 1 ? from : to);
    const under = o.sheet(dir === 1 ? to : from);
    for (let i = 0; i < o.count(); i++) o.sheet(i).style.display = 'none';
    under.style.display = '';
    under.style.zIndex = '1';
    front.style.display = '';
    front.style.zIndex = '3';
    turn = { dir, to, front, under, cy, P: { x: 0, y: cy }, mode };
    turn.P = restP(turn, 0);
    render();
    return turn;
  }

  function endTurn(completed: boolean) {
    if (!turn) return;
    const done = turn;
    turn = null;
    cancelAnimationFrame(raf);
    o.commit(completed ? done.to : o.current());
    done.front.style.clipPath = '';
    underShade.style.display = 'none';
    backWrap.style.display = 'none';
    const cb = pendingAfter;
    pendingAfter = undefined;
    if (completed) cb?.();
  }

  function cancelTurn() {
    if (turn) endTurn(false);
  }

  /** Tween the corner to `to`, arcing it upwards like a hand lifting the page. */
  function tween(to: Pt, ms: number, done: () => void) {
    if (!turn) return;
    cancelAnimationFrame(raf);
    const t = turn;
    const from = { ...t.P };
    const { W, H } = dims();
    const arc = H * 0.09 * Math.min(1, Math.abs(to.x - from.x) / (2 * W)) * (t.cy === 0 ? 1 : -1);
    const t0 = performance.now();
    const frame = (now: number) => {
      if (turn !== t) return;
      const p = Math.min(1, (now - t0) / ms);
      const e = easeInOut(p);
      t.P = { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e + Math.sin(Math.PI * e) * arc };
      render();
      if (p < 1) raf = requestAnimationFrame(frame);
      else done();
    };
    raf = requestAnimationFrame(frame);
  }

  function goto(i: number, after?: () => void) {
    i = Math.max(0, Math.min(o.count() - 1, i));
    if (turn?.mode === 'anim' || turn?.mode === 'drag') return;
    cancelTurn();
    if (i === o.current()) { after?.(); return; }
    const t = beginTurn(i > o.current() ? 1 : -1, i, dims().H, 'anim');
    pendingAfter = after;
    sfx.page();
    tween(restP(t, 1), 430, () => endTurn(true));
  }


  /* ---- corner peek + drag to turn -------------------------------------- */
  const local = (e: PointerEvent | WheelEvent): Pt => {
    const r = stack.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const CORNER = 72;
  const inCorner = (p: Pt) => {
    const { W, H } = dims();
    return p.x > W - CORNER && p.x <= W && p.y > H - CORNER && p.y <= H;
  };

  let peekTarget: Pt = { x: 0, y: 0 };
  const peekLoop = () => {
    if (!turn || turn.mode !== 'peek') return;
    turn.P.x += (peekTarget.x - turn.P.x) * 0.2;
    turn.P.y += (peekTarget.y - turn.P.y) * 0.2;
    render();
    raf = requestAnimationFrame(peekLoop);
  };
  const setPeekTarget = (p: Pt) => {
    const { W, H } = dims();
    peekTarget = { x: Math.max(W - 120, Math.min(W - 26, p.x - 8)), y: Math.max(H - 110, Math.min(H - 18, p.y - 8)) };
  };
  const endPeek = () => {
    if (turn?.mode !== 'peek') return;
    const t = turn;
    t.mode = 'anim';
    tween(restP(t, 0), 160, () => endTurn(false));
  };

  let drag: null | {
    sx: number; sy: number; id: number; started: boolean; base: Pt;
    vx: number; lx: number; lt: number;
  } = null;

  stack.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || turn?.mode === 'anim') return;
    if ((e.target as HTMLElement).closest(o.ignoreDrag ?? '.guide-nav')) return;
    drag = { sx: e.clientX, sy: e.clientY, id: e.pointerId, started: false, base: { x: 0, y: 0 }, vx: 0, lx: e.clientX, lt: performance.now() };
  });

  stack.addEventListener('pointermove', (e) => {
    const p = local(e);
    if (!drag) {
      // Hovering the lower outer corner lifts it slightly, inviting a drag.
      const corner = inCorner(p) && o.current() < o.count() - 1;
      stack.classList.toggle('corner-hover', corner);
      if (corner && !turn) {
        beginTurn(1, o.current() + 1, dims().H, 'peek');
        setPeekTarget(p);
        raf = requestAnimationFrame(peekLoop);
      } else if (corner && turn?.mode === 'peek') setPeekTarget(p);
      else if (!corner) endPeek();
      return;
    }
    const dx = e.clientX - drag.sx;
    const dy = e.clientY - drag.sy;
    if (!drag.started) {
      if (Math.abs(dx) < 6) return;
      const dir: 1 | -1 = dx < 0 ? 1 : -1;
      const to = o.current() + dir;
      if (to < 0 || to >= o.count()) return;
      if (turn?.mode === 'peek' && dir === 1) {
        cancelAnimationFrame(raf);
        turn.mode = 'drag';
      } else {
        cancelTurn();
        const { H } = dims();
        beginTurn(dir, to, local(e).y < H * 0.35 ? 0 : H, 'drag');
      }
      drag.started = true;
      drag.base = { ...turn!.P };
      drag.sx = e.clientX;
      drag.sy = e.clientY;
      stack.setPointerCapture(drag.id);
      stack.classList.add('dragging');
      sfx.page();
      return;
    }
    if (!turn) return;
    const now = performance.now();
    drag.vx = (e.clientX - drag.lx) / Math.max(1, now - drag.lt);
    drag.lx = e.clientX;
    drag.lt = now;
    turn.P = { x: drag.base.x + dx * 1.6, y: drag.base.y + dy * 0.35 };
    // Lift the corner in an arc as it travels, like a hand curling the leaf over.
    const s = Math.max(0, Math.min(1, progress(turn)));
    turn.P.y += Math.sin(Math.PI * s) * dims().H * 0.07 * (turn.cy === 0 ? 1 : -1);
    render();
  });

  const release = () => {
    if (!drag) return;
    const d = drag;
    drag = null;
    stack.classList.remove('dragging');
    if (!d.started || !turn) return;
    const t = turn;
    t.mode = 'anim';
    // A flick in the turning direction completes the turn even if short.
    const flick = d.vx * -t.dir > 0.5;
    const complete = progress(t) > 0.3 || (flick && progress(t) > 0.04);
    const s = complete ? 1 : 0;
    const remaining = Math.abs((complete ? 1 : 0) - progress(t));
    if (complete) sfx.page();
    tween(restP(t, s), 120 + 280 * remaining, () => endTurn(complete));
  };
  stack.addEventListener('pointerup', release);
  stack.addEventListener('pointercancel', release);
  stack.addEventListener('pointerleave', () => {
    stack.classList.remove('corner-hover');
    if (!drag) endPeek();
  });

  let wheelAcc = 0;
  let wheelTimer: number | undefined;
  stack.addEventListener('wheel', (e) => {
    // over a scrolling list, the wheel scrolls it; it turns the page only past the list's end
    const sc = o.scrollable ? (e.target as HTMLElement).closest<HTMLElement>(o.scrollable) : null;
    if (sc && sc.scrollHeight > sc.clientHeight + 1 && Math.abs(e.deltaY) >= Math.abs(e.deltaX)) {
      const atEnd = e.deltaY > 0 ? sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 1 : sc.scrollTop <= 0;
      if (!atEnd) { wheelAcc = 0; return; }
    }
    e.preventDefault();
    if (turn?.mode === 'anim' || turn?.mode === 'drag') return;
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    wheelAcc += delta;
    window.clearTimeout(wheelTimer);
    wheelTimer = window.setTimeout(() => { wheelAcc = 0; }, 200);
    if (Math.abs(wheelAcc) > 40) {
      goto(o.current() + Math.sign(wheelAcc));
      wheelAcc = 0;
    }
  }, { passive: false });


  return { layers: [underShade, backWrap], goto, cancel: cancelTurn };
}
