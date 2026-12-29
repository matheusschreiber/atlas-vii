/**
 * STATS drawer: the service record, a leather logbook of five ruled pages
 * that turn like the manual's: 1 overall standing (rank, a points-per-shift
 * chart and grouped totals), 2 a summary (form and a
 * record per fault type), 3 the shifts, 4 the faults (both scroll),
 * 5 the ledger: every credit in and out, and the profit of each trade run.
 */
import { bus, el } from './utils';
import { createSideDrawer } from './sidedrawer';
import { CATALOG, formatCredits, hull, info, service, stats, wallet, type FaultLog, type ShiftLog } from './shift';
import { RANKS, insigniaSvg, requiredRank, ribbonsInBand, titleCase } from './ranks';
import { createPageTurner } from './pageturn';
import { campaign, type LedgerEntry } from './campaign';
import { good, planet } from './sector';

const secs = (ms: number) => `${Math.round(ms / 1000)} s`;
const mmss = (ms: number) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

/** "14:32" today, "3 Dec 14:32" on other days. */
function when(at: number): string {
  const d = new Date(at);
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return hm;
  return `${d.getDate()} ${d.toLocaleString('en-US', { month: 'short' })} ${hm}`;
}

const cell = (text: string, cls = '') => el('td', { className: cls, textContent: text });
const gradeCell = (g: string | null) => {
  const td = el('td', { className: 'st-c' });
  td.append(el('span', { className: `st-grade g-${g && g !== '—' ? g : 'none'}`, textContent: g ?? '✕' }));
  return td;
};

function table(head: string[], rows: HTMLTableRowElement[], empty: string): HTMLElement {
  if (!rows.length) return el('div', { class: 'st-empty', textContent: empty });
  const t = el('table', { class: 'st-table' });
  const tr = el('tr');
  head.forEach((h, i) => tr.append(el('th', { textContent: h, className: i === 2 ? 'st-c' : i > 2 ? 'st-r' : '' })));
  t.append(el('thead', {}, [tr]), el('tbody', {}, rows));
  return el('div', { class: 'st-scroll' }, [t]);
}

function shiftRows(list: readonly ShiftLog[]): HTMLTableRowElement[] {
  return list.map((s) => {
    const tr = el('tr', { className: s.failed ? 'failed' : s.early ? 'early' : '' });
    const hullNote = s.hullStart != null && s.hullEnd != null ? ` · hull ${s.hullStart.toFixed(0)}% → ${s.hullEnd.toFixed(0)}% after repairs` : '';
    tr.title = `${s.pay ? `Fault pay ${formatCredits(s.basePay)} + grade bonus ${formatCredits(s.bonusPay)}` : `${s.points ?? 0} service points`}${s.failed ? ' · HULL BREACH, shift failed' : s.early ? ' · stood down early' : ''}${hullNote}`;
    tr.append(
      cell(`Nº ${String(s.shiftNo).padStart(3, '0')}`),
      cell(when(s.at), 'st-dim'),
      gradeCell(s.grade),
      cell(`${s.resolved}/${s.total}`, 'st-r'),
      cell(String(s.mistakes), `st-r${s.mistakes ? ' st-bad' : ''}`),
      cell(s.bestStreak ? `${s.bestStreak}×` : '—', `st-r${(s.bestStreak ?? 0) >= 3 ? ' st-pay' : ''}`),
      cell(s.avgResponseMs == null ? '—' : secs(s.avgResponseMs), 'st-r'),
      cell(s.failed ? 'breach' : `−${Number(s.damage).toFixed(1)}%`, `st-r${s.failed || s.damage >= 25 ? ' st-bad' : ''}`),
      cell(mmss(s.durationMs) + (s.early ? '*' : ''), 'st-r st-dim'),
      cell(s.points != null ? `+${s.points}` : '—', 'st-r st-pay'),
    );
    return tr;
  });
}

function faultRows(list: readonly FaultLog[]): HTMLTableRowElement[] {
  return list.map((f) => {
    const fi = info(f.name);
    const tr = el('tr', { className: `sev-${fi.severity}${f.outcome === 'unresolved' ? ' failed' : ''}` });
    tr.append(
      cell(fi.code, 'st-dim'),
      cell(fi.label, 'st-name'),
      gradeCell(f.grade),
      cell(f.mode === 'shift' ? 'SHIFT' : 'TRAINING', 'st-r st-mode'),
      cell(String(f.mistakes), `st-r${f.mistakes ? ' st-bad' : ''}`),
      cell(f.outcome === 'resolved' ? secs(f.ms) : 'unsolved', `st-r${f.outcome === 'unresolved' ? ' st-bad' : ''}`),
      cell(when(f.at), 'st-r st-dim'),
      cell(f.mode === 'shift' ? (f.pay ? `+${formatCredits(f.pay)}` : '—') : '—', 'st-r st-pay'),
    );
    return tr;
  });
}

const GRADE_ORDER = ['S', 'A', 'B', 'C', 'D', 'F'];

/* ---- page 5: the ledger ---------------------------------------------------------- */
const LEDGER_KIND: Record<LedgerEntry['kind'], string> = {
  buy: 'BOUGHT', sell: 'SOLD', black: 'BLACK MKT', seized: 'SEIZED', fine: 'FINE', tribute: 'TRIBUTE',
  colonize: 'FLAG', order: 'ORDERS', upgrade: 'UPGRADE', fuel: 'FUEL', grant: 'GRANT',
};
function ledgerPage(): HTMLElement[] {
  const list = campaign.ledger();
  if (!list.length) return [el('div', { class: 'st-empty', textContent: 'No credits in or out yet. Buy something cheap at a port (NAV · N) and sell it where it is wanted.' })];
  // profit per run (a run: from one departure to the next)
  const runs = new Map<number, { run: number; spent: number; took: number; profit: number; from: string; to: string }>();
  for (const e of [...list].reverse()) {
    if (e.kind !== 'buy' && e.kind !== 'sell' && e.kind !== 'black') continue;
    const r = runs.get(e.run) ?? { run: e.run, spent: 0, took: 0, profit: 0, from: '', to: '' };
    if (e.kind === 'buy') { r.spent -= e.amount; if (!r.from && e.planet) r.from = planet(e.planet).name; }
    else { r.took += e.amount; r.profit += e.profit ?? 0; if (e.planet) r.to = planet(e.planet).name; }
    runs.set(e.run, r);
  }
  const runRows = [...runs.values()].filter((r) => r.took > 0).reverse().slice(0, 8);
  const trade = list.filter((e) => e.kind === 'sell' || e.kind === 'black');
  const profit = trade.reduce((a, e) => a + (e.profit ?? 0), 0);
  const tribute = list.filter((e) => e.kind === 'tribute').reduce((a, e) => a + e.amount, 0);
  const orders = list.filter((e) => e.kind === 'order').reduce((a, e) => a + e.amount, 0);
  const lost = list.filter((e) => e.kind === 'seized' || e.kind === 'fine').reduce((a, e) => a - e.amount, 0);
  const out: HTMLElement[] = [
    el('div', { class: 'st-remarks' }, [
      el('p', { textContent: `Trade profit ${formatCredits(profit)} on ${trade.length} sale${trade.length === 1 ? '' : 's'} · tribute ${formatCredits(tribute)} · orders ${formatCredits(orders)}${lost ? ` · lost to customs ${formatCredits(lost)}` : ''}.` }),
    ]),
  ];
  if (runRows.length) {
    const t = el('table', { class: 'st-table st-runs' });
    const tr = el('tr');
    ['RUN', 'BOUGHT AT', 'SOLD AT', 'SPENT', 'TOOK', 'PROFIT'].forEach((h, i) => tr.append(el('th', { textContent: h, className: i >= 3 ? 'st-r' : '' })));
    t.append(el('thead', {}, [tr]), el('tbody', {}, runRows.map((r) => {
      const row = el('tr');
      row.append(cell(`Nº ${r.run}`), cell(r.from || '—', 'st-dim'), cell(r.to || '—', 'st-dim'), cell(formatCredits(r.spent), 'st-r'), cell(formatCredits(r.took), 'st-r'), cell(`${r.profit >= 0 ? '+' : '−'}${formatCredits(Math.abs(r.profit))}`, `st-r ${r.profit >= 0 ? 'st-pay' : 'st-bad'}`));
      return row;
    })));
    out.push(el('div', { class: 'st-runs-wrap' }, [el('h4', { class: 'st-group-h', textContent: 'Profit per run' }), t]));
  }
  const rows = list.map((e) => {
    const tr = el('tr', { className: e.amount < 0 ? 'out' : 'in' });
    tr.title = e.note ?? '';
    tr.append(
      cell(when(e.at), 'st-dim'),
      cell(LEDGER_KIND[e.kind], 'st-mode'),
      cell(e.good ? `${e.qty ?? ''} ${good(e.good).name.toLowerCase()}`.trim() : e.note ?? '', 'st-name'),
      cell(e.planet ? planet(e.planet).name : '—', 'st-dim'),
      cell(e.profit != null ? `${e.profit >= 0 ? '+' : '−'}${formatCredits(Math.abs(e.profit))}` : '', `st-r ${(e.profit ?? 0) >= 0 ? 'st-pay' : 'st-bad'}`),
      cell(`${e.amount >= 0 ? '+' : '−'}${formatCredits(Math.abs(e.amount))}`, `st-r ${e.amount >= 0 ? 'st-pay' : 'st-bad'}`),
    );
    return tr;
  });
  const t = el('table', { class: 'st-table st-ledger' });
  const tr = el('tr');
  ['WHEN', 'ENTRY', 'WHAT', 'WHERE', 'PROFIT', 'CREDITS'].forEach((h, i) => tr.append(el('th', { textContent: h, className: i >= 4 ? 'st-r' : '' })));
  t.append(el('thead', {}, [tr]), el('tbody', {}, rows));
  out.push(el('div', { class: 'st-scroll' }, [t]));
  return out;
}

/** Page 2: recent form, a few handwritten remarks, and the record per fault type. */
function summary(shifts: readonly ShiftLog[], faults: readonly FaultLog[]): HTMLElement[] {
  const out: HTMLElement[] = [];
  const recent = shifts.slice(0, 5);
  const form = el('div', { class: 'st-form' }, [el('span', { class: 'st-form-k', textContent: 'LAST SHIFTS' })]);
  if (recent.length) for (const x of [...recent].reverse()) form.append(el('span', { className: `st-grade g-${x.grade && x.grade !== '—' ? x.grade : 'none'}`, textContent: x.grade ?? '✕' }));
  else form.append(el('span', { class: 'st-note-inline', textContent: 'none yet' }));
  out.push(form);

  // per fault type, from the log
  const rows = CATALOG.map((f) => {
    const mine = faults.filter((x) => x.name === f.name);
    const solved = mine.filter((x) => x.outcome === 'resolved');
    const best = solved.reduce<FaultLog | null>((b, x) => (!b || x.ms < b.ms ? x : b), null);
    const bestGrade = solved.map((x) => x.grade!).sort((a, b) => GRADE_ORDER.indexOf(a) - GRADE_ORDER.indexOf(b))[0] ?? null;
    const errs = mine.length ? mine.reduce((sum, x) => sum + x.mistakes, 0) / mine.length : 0;
    return { f, seen: mine.length, solved: solved.length, failed: mine.length - solved.length, best, bestGrade, errs, locked: requiredRank(f.name) > service.rank() };
  });

  // remarks, in the operator's own hand
  const seen = rows.filter((r) => r.seen);
  const remarks: string[] = [];
  if (seen.length) {
    const most = [...seen].sort((a, b) => b.seen - a.seen)[0];
    remarks.push(`Most frequent trouble: ${most.f.label.toLowerCase()} (${most.seen}×).`);
    const tough = [...seen].sort((a, b) => b.errs - a.errs)[0];
    if (tough.errs > 0) remarks.push(`Toughest so far: ${tough.f.label.toLowerCase()}, ${tough.errs.toFixed(1)} errors on average.`);
    const fast = seen.filter((r) => r.best).sort((a, b) => a.best!.ms - b.best!.ms)[0];
    if (fast) remarks.push(`Quickest fix: ${fast.f.label.toLowerCase()} in ${secs(fast.best!.ms)}.`);
  } else remarks.push('Nothing logged yet. Start a shift, or practise from the Dev Controls tab.');
  const next = RANKS[service.rank() + 1];
  if (next) remarks.push(`${(next.xp - service.xp()).toLocaleString('en-US')} more service points to ${titleCase(next.title)}.`);
  out.push(el('div', { class: 'st-remarks' }, remarks.map((r) => el('p', { textContent: r }))));

  const t = el('table', { class: 'st-table st-types' });
  const tr = el('tr');
  ['CODE', 'FAULT', 'CLEARED', 'BEST', 'GRADE', 'AVG ERR'].forEach((h, i) => tr.append(el('th', { textContent: h, className: i >= 2 ? 'st-r' : '' })));
  t.append(el('thead', {}, [tr]));
  const tb = el('tbody');
  for (const r of rows) {
    const row = el('tr', { className: `sev-${r.f.severity}${r.locked ? ' locked' : ''}` });
    row.append(cell(r.f.code, 'st-dim'), cell(r.f.label, 'st-name'));
    if (r.locked) {
      const td = cell(`locked · ${titleCase(RANKS[requiredRank(r.f.name)].title)}`, 'st-r st-dim');
      td.colSpan = 4;
      row.append(td);
    } else {
      row.append(
        cell(r.seen ? `${r.solved}/${r.seen}` : '—', `st-r${r.failed ? ' st-bad' : ''}`),
        cell(r.best ? secs(r.best.ms) : '—', 'st-r'),
        r.seen ? gradeCell(r.bestGrade) : cell('—', 'st-c'),
        cell(r.seen ? r.errs.toFixed(1) : '—', `st-r${r.errs >= 2 ? ' st-bad' : ''}`),
      );
    }
    tb.append(row);
  }
  t.append(tb);
  out.push(el('div', { class: 'st-scroll' }, [t]));
  return out;
}

export function createStatsBoard(): HTMLElement {
  const d = createSideDrawer({
    id: 'stats', label: 'STATS', key: 'S', ariaLabel: 'Statistics board',
    onOpen: () => render(),
  });

  // four ruled pages stacked in a leather cover, turned with the manual's page curl
  const PAGES = [
    { key: 'overview', title: 'Service Record', sub: 'Operator’s log · overall standing', tab: 'RECORD' },
    { key: 'summary', title: 'Summary', sub: 'Recent form and your record on each fault', tab: 'SUMMARY' },
    { key: 'shifts', title: 'Shifts', sub: 'Every watch you stood · newest first', tab: 'SHIFTS' },
    { key: 'faults', title: 'Faults', sub: 'Every fault you cleared or lost · newest first', tab: 'FAULTS' },
    { key: 'ledger', title: 'Ledger', sub: 'Every credit in and out · the trade log', tab: 'LEDGER' },
  ] as const;
  let current = 0;
  const stack = el('div', { class: 'guide-stack st-leaves' });
  const bodies: HTMLElement[] = [];
  const leaves = PAGES.map((p, i) => {
    const body = el('div', { class: `st-leaf-body st-${p.key}` });
    bodies.push(body);
    return el('section', { class: 'st-page st-leaf', ariaLabel: p.title } as any, [
      el('div', { class: 'side-head' }, [
        el('span', { class: 'side-title', textContent: p.title }),
        el('span', { class: 'side-sub', textContent: p.sub }),
      ]),
      body,
      el('div', { class: 'st-foot' }, [el('span', { class: 'st-folio', textContent: `— ${i + 1} —` })]),
    ]);
  });
  const turner = createPageTurner({
    stack,
    count: () => leaves.length,
    sheet: (i) => leaves[i],
    current: () => current,
    commit: (i) => { current = i; showOnly(i); },
    ignoreDrag: 'button',
    scrollable: '.st-scroll',
  });
  // the arrows sit above every page (like the manual's), so a lifted corner never covers them
  const prev = el('button', { class: 'st-turn prev', type: 'button', ariaLabel: 'Previous page', textContent: '‹' } as any);
  const next = el('button', { class: 'st-turn next', type: 'button', ariaLabel: 'Next page', textContent: '›' } as any);
  prev.addEventListener('click', () => turner.goto(current - 1));
  next.addEventListener('click', () => turner.goto(current + 1));
  stack.append(...leaves, ...turner.layers, prev, next);
  const tabs = PAGES.map((p, i) => {
    const b = el('button', { class: 'st-index', type: 'button', textContent: p.tab });
    b.addEventListener('click', () => turner.goto(i));
    return b;
  });
  d.tray.classList.add('st-tray');
  // the manual's binder rings down the spine
  const rings = el('div', { class: 'guide-rings', ariaHidden: 'true' } as any);
  for (let i = 0; i < 5; i++) rings.append(el('span', { class: 'guide-ring' }));
  d.tray.append(el('div', { class: 'st-book' }, [rings, stack, el('div', { class: 'st-indexes' }, tabs)]));

  function showOnly(i: number) {
    leaves.forEach((l, j) => {
      l.style.display = j === i ? '' : 'none';
      l.style.clipPath = '';
      l.style.zIndex = '';
      l.inert = j !== i;
    });
    tabs.forEach((t, j) => t.classList.toggle('active', j === i));
    prev.disabled = i === 0;
    next.disabled = i === leaves.length - 1;
  }
  window.addEventListener('keydown', (e) => {
    if (!d.isOpen() || (e.target as HTMLElement)?.closest?.('input, textarea')) return;
    if (e.key === 'ArrowRight' || e.key === ']' || e.key === 'PageDown') turner.goto(current + 1);
    if (e.key === 'ArrowLeft' || e.key === '[' || e.key === 'PageUp') turner.goto(current - 1);
  });

  const tile = (label: string, value: string | HTMLElement, cls = '') =>
    el('div', { class: `st-tile ${cls}` }, [
      typeof value === 'string' ? el('span', { class: 'st-tile-v', textContent: value }) : value,
      el('span', { class: 'st-tile-k', textContent: label }),
    ]);
  const group = (title: string, tiles: HTMLElement[]) =>
    el('section', { class: 'st-group' }, [el('h4', { class: 'st-group-h', textContent: title }), el('div', { class: 'st-group-grid' }, tiles)]);

  /** Rank plate: clearance, points and how far to the next clearance. */
  function rankCard(): HTMLElement {
    const r = service.filedRank();
    const xp = service.xp();
    const cur = RANKS[r];
    const nxt = RANKS[r + 1];
    const pct = nxt ? Math.max(0, Math.min(100, ((xp - cur.xp) / (nxt.xp - cur.xp)) * 100)) : 100;
    const fill = el('span', { class: 'st-xp-fill' });
    fill.style.width = `${pct}%`;
    return el('div', { class: 'st-rank' }, [
      el('span', { class: 'st-rank-k', textContent: 'CLEARANCE' }),
      el('span', { class: 'st-rank-v', textContent: titleCase(cur.title) }),
      el('div', { class: 'st-xp' }, [el('span', { class: 'st-xp-bar' }, [fill])]),
      el('span', { class: 'st-xp-note', textContent: service.rank() > r
        ? `${xp.toLocaleString('en-US')} service points · promotion waiting: see the Captain`
        : nxt
          ? `${xp.toLocaleString('en-US')} / ${nxt.xp.toLocaleString('en-US')} service points · next: ${titleCase(nxt.title)} · pay grade ×${cur.pay.toFixed(2)}`
          : `${xp.toLocaleString('en-US')} service points · highest clearance · pay grade ×${cur.pay.toFixed(2)}` }),
    ]);
  }

  /** Ribbons toward the next rank, and the commissions filed so far (small seals). */
  function honours(): HTMLElement {
    const r = service.filedRank();
    const held = service.rank() > r ? 3 : ribbonsInBand(service.xp());
    const ribbons = el('div', { class: 'st-ribbons' }, [
      el('span', { class: 'st-hon-k', textContent: 'RIBBONS' }),
      ...([1, 2, 3] as const).map((q) => el('span', { className: `ribbon q${q}${q <= held ? '' : ' empty'}`, title: `${q * 25}% of the way to the next rank` })),
    ]);
    // one place for every rank above Cadet: sealed once commissioned, an empty ring until then
    const filed = new Map(service.commissions().filter((c) => c.rank <= r).map((c) => [c.rank, c]));
    const places = RANKS.slice(1).map((k, n) => {
      const rank = n + 1;
      const c = filed.get(rank);
      const name = titleCase(k.title);
      const day = (o: Intl.DateTimeFormatOptions) => (c?.at ? new Date(c.at).toLocaleDateString('en-GB', o) : '');
      const seal = el('span', { class: 'cm-seal small' });
      seal.innerHTML = insigniaSvg(rank);
      const title = c
        ? `Commissioned ${name}${c.shiftNo ? ` on watch Nº ${String(c.shiftNo).padStart(3, '0')}` : ''}${c.at ? ` · ${day({ day: 'numeric', month: 'short', year: 'numeric' })}` : ''}`
        : `${name}: ${k.xp.toLocaleString('en-US')} service points`;
      return el('div', { class: `st-comm${c ? '' : ' open'}`, title }, [
        seal,
        el('span', { class: 'st-comm-t', textContent: name }),
        el('span', { class: 'st-comm-d', textContent: c ? day({ day: 'numeric', month: 'short' }) || 'on record' : `${k.xp.toLocaleString('en-US')} pts` }),
      ]);
    });
    return el('div', { class: 'st-honours' }, [
      ribbons,
      el('div', { class: 'st-comm-head' }, [
        el('span', { class: 'st-hon-k', textContent: 'COMMISSIONS' }),
        el('span', { class: 'st-comm-n', textContent: `${filed.size} of ${places.length}` }),
      ]),
      el('div', { class: 'st-commissions' }, places),
    ]);
  }

  /** Bar chart, inked on the page: service points for each of the last shifts, oldest on the left. */
  function payChart(shifts: readonly ShiftLog[]): HTMLElement {
    const N = 12;
    const list = shifts.slice(0, N).reverse().map((x) => ({ ...x, pay: x.points ?? 0 }));
    const head = el('div', { class: 'st-chart-head' }, [
      el('span', { class: 'st-chart-t', textContent: 'Service points per shift' }),
      el('span', { class: 'st-chart-s', textContent: list.length ? `last ${list.length}` : '' }),
    ]);
    if (!list.length) return el('div', { class: 'st-chart' }, [head, el('div', { class: 'st-chart-empty', textContent: 'Your first shift will be charted here.' })]);
    const max = Math.max(1, ...list.map((x) => x.pay));
    const avg = list.reduce((a, x) => a + x.pay, 0) / list.length;
    const plot = el('div', { class: 'st-plot' });
    const avgLine = el('div', { class: 'st-avg' }, [el('span', { textContent: `avg ${Math.round(avg)}` })]);
    avgLine.style.bottom = `${(avg / max) * 100}%`;
    plot.append(avgLine);
    const labels = el('div', { class: 'st-xlabels' });
    for (const [i, x] of list.entries()) {
      const bar = el('div', { class: `st-bar${x.failed ? ' failed' : ''}${x.pay === max ? ' top' : ''}` });
      bar.style.height = `${Math.max(2, (x.pay / max) * 100)}%`;
      bar.style.setProperty('--i', String(i));
      bar.title = `Shift Nº ${String(x.shiftNo).padStart(3, '0')} · ${when(x.at)} · grade ${x.grade ?? '—'} · ${x.pay} service points${x.failed ? ' · hull breach' : ''}`;
      bar.append(el('span', { class: 'st-bar-v', textContent: x.failed ? 'breach' : String(x.pay) }));
      plot.append(el('div', { class: 'st-col' }, [bar]));
      labels.append(el('div', { class: 'st-xl' }, [
        el('span', { className: `st-grade g-${x.grade && x.grade !== '—' ? x.grade : 'none'}`, textContent: x.grade ?? '✕' }),
        el('span', { class: 'st-xl-n', textContent: `${x.shiftNo}` }),
      ]));
    }
    return el('div', { class: 'st-chart' }, [head, plot, labels]);
  }

  function render() {
    const shifts = stats.shifts();
    const faults = stats.faults();
    const solved = faults.filter((f) => f.outcome === 'resolved');
    const avg = solved.length ? solved.reduce((s, f) => s + f.ms, 0) / solved.length : null;
    const errors = faults.reduce((s, f) => s + f.mistakes, 0);
    const clean = solved.filter((f) => f.mistakes === 0).length;
    const h = hull.get();
    // keep each page's scroll position across live refreshes
    const keep = bodies.map((b) => b.querySelector('.st-scroll')?.scrollTop ?? 0);

    const hullFill = el('span', { class: 'st-hull-fill' });
    hullFill.style.width = `${Math.max(0, Math.min(100, h))}%`;
    const hullV = el('span', { class: 'st-tile-v' }, [
      document.createTextNode(`${h.toFixed(1)}%`),
      el('span', { class: 'st-hull' }, [hullFill]),
    ]);
    const best = stats.bestGrade();
    const bestV = best
      ? el('span', { class: 'st-tile-v' }, [el('span', { className: `st-grade big g-${best}`, textContent: best })])
      : '—';
    bodies[0].replaceChildren(el('div', { class: 'st-scroll st-over' }, [
      rankCard(),
      honours(),
      payChart(shifts),
      el('div', { class: 'st-groups' }, [
        group('Ship & purse', [
          tile('HULL', hullV, h >= 70 ? 'st-money' : h >= 35 ? '' : 'st-warn'),
          tile('BALANCE', formatCredits(wallet.get()), 'st-money'),
        ]),
        group('Watches', [
          tile('SHIFTS', String(stats.shiftsWorked())),
          tile('FAILED', String(stats.shiftsFailed()), stats.shiftsFailed() ? 'st-warn' : ''),
          tile('BEST GRADE', bestV),
          tile('LONGEST STREAK', stats.longestStreak() ? `${stats.longestStreak()}×` : '—'),
        ]),
        group('Faults', [
          tile('SOLVED', String(solved.length)),
          tile('CLEAN', solved.length ? `${Math.round((clean / solved.length) * 100)}%` : '—'),
          tile('AVG TIME', avg == null ? '—' : secs(avg)),
          tile('ERRORS', String(errors), errors ? 'st-warn' : ''),
        ]),
      ]),
    ]));
    bodies[1].replaceChildren(...summary(shifts, faults));
    bodies[2].replaceChildren(table(['SHIFT', 'WHEN', 'GRADE', 'SOLVED', 'ERRORS', 'STREAK', 'AVG', 'HULL', 'LENGTH', 'POINTS'], shiftRows(shifts), 'No shifts yet. Press Start Shift in the top bar.'));
    bodies[3].replaceChildren(table(['CODE', 'FAULT', 'GRADE', 'MODE', 'ERRORS', 'TIME', 'WHEN', 'PAY'], faultRows(faults), 'No faults cleared yet.'));
    bodies[4].replaceChildren(...ledgerPage());
    bodies.forEach((b, i) => { const sc = b.querySelector('.st-scroll'); if (sc) sc.scrollTop = keep[i]; });
  }

  // keep it live while it is open
  bus.on((e) => { if ((e.type === 'stats' || e.type === 'wallet' || e.type === 'hull' || e.type === 'xp' || e.type === 'rank-filed' || e.type === 'ledger') && d.isOpen()) render(); });
  showOnly(current);
  render();
  return d.root;
}
