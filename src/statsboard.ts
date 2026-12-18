/**
 * STATS drawer: the service record. Career totals up top, then the recent
 * shifts and the recently solved faults, each in its own table.
 */
import { bus, el } from './utils';
import { createSideDrawer } from './sidedrawer';
import { formatCredits, hull, info, service, stats, wallet, type FaultLog, type ShiftLog } from './shift';
import { RANKS, titleCase } from './ranks';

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
    tr.title = `Fault pay ${formatCredits(s.basePay)} + grade bonus ${formatCredits(s.bonusPay)}${s.failed ? ' · HULL BREACH, shift failed' : s.early ? ' · stood down early' : ''}${hullNote}`;
    tr.append(
      cell(`Nº ${String(s.shiftNo).padStart(3, '0')}`),
      cell(when(s.at), 'st-dim'),
      gradeCell(s.grade),
      cell(`${s.resolved}/${s.total}`, 'st-r'),
      cell(String(s.mistakes), `st-r${s.mistakes ? ' st-bad' : ''}`),
      cell(s.bestStreak ? `${s.bestStreak}×` : '—', `st-r${(s.bestStreak ?? 0) >= 3 ? ' st-pay' : ''}`),
      cell(s.avgResponseMs == null ? '—' : secs(s.avgResponseMs), 'st-r'),
      cell(s.failed ? 'BREACH' : `−${Number(s.damage).toFixed(1)}%`, `st-r${s.failed || s.damage >= 25 ? ' st-bad' : ''}`),
      cell(mmss(s.durationMs) + (s.early ? '*' : ''), 'st-r st-dim'),
      cell(formatCredits(s.pay), 'st-r st-pay'),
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
      cell(f.outcome === 'resolved' ? secs(f.ms) : 'UNSOLVED', `st-r${f.outcome === 'unresolved' ? ' st-bad' : ''}`),
      cell(when(f.at), 'st-r st-dim'),
      cell(f.mode === 'shift' ? (f.pay ? `+${formatCredits(f.pay)}` : '—') : '—', 'st-r st-pay'),
    );
    return tr;
  });
}

export function createStatsBoard(): HTMLElement {
  let view: 'shifts' | 'faults' = 'shifts';
  const d = createSideDrawer({
    id: 'stats', label: 'STATS', key: 'S', ariaLabel: 'Statistics board',
    icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h16"/><path d="M7 20v-6"/><path d="M12 20V8"/><path d="M17 20v-10"/></svg>',
    onOpen: () => render(),
  });

  const head = el('div', { class: 'side-head' }, [
    el('span', { class: 'side-title', textContent: 'Service Record' }),
    el('span', { class: 'side-sub', textContent: 'Operator’s log of shifts worked and faults cleared · newest first' }),
  ]);
  const totals = el('div', { class: 'st-totals' });
  const tabShifts = el('button', { class: 'st-tab', type: 'button' });
  const tabFaults = el('button', { class: 'st-tab', type: 'button' });
  const tabs = el('div', { class: 'st-tabs', role: 'tablist' } as any, [tabShifts, tabFaults]);
  const body = el('div', { class: 'st-body' });
  // a leather logbook with one ruled ledger page, like the manual
  const page = el('div', { class: 'st-page' }, [head, totals, tabs, body]);
  d.tray.classList.add('st-tray');
  d.tray.append(el('div', { class: 'st-book' }, [page]));

  tabShifts.addEventListener('click', () => { view = 'shifts'; render(); });
  tabFaults.addEventListener('click', () => { view = 'faults'; render(); });

  const tile = (label: string, value: string, cls = '') =>
    el('div', { class: `st-tile ${cls}` }, [el('span', { class: 'st-tile-v', textContent: value }), el('span', { class: 'st-tile-k', textContent: label })]);

  function render() {
    const shifts = stats.shifts();
    const faults = stats.faults();
    const solved = faults.filter((f) => f.outcome === 'resolved');
    const avg = solved.length ? solved.reduce((s, f) => s + f.ms, 0) / solved.length : null;
    const errors = faults.reduce((s, f) => s + f.mistakes, 0);
    const clean = solved.filter((f) => f.mistakes === 0).length;

    const h = hull.get();
    totals.replaceChildren(
      tile('CLEARANCE', titleCase(RANKS[service.rank()].title)),
      tile('SERVICE POINTS', service.xp().toLocaleString('en-US')),
      tile('HULL INTEGRITY', `${h.toFixed(1)}%`, h >= 70 ? 'st-money' : h >= 35 ? '' : 'st-warn'),
      tile('BALANCE', formatCredits(wallet.get()), 'st-money'),
      tile('SHIFTS', String(stats.shiftsWorked())),
      tile('SHIFTS FAILED', String(stats.shiftsFailed()), stats.shiftsFailed() ? 'st-warn' : ''),
      tile('BEST GRADE', stats.bestGrade() ?? '—'),
      tile('LONGEST STREAK', stats.longestStreak() ? `${stats.longestStreak()}× CLEAN` : '—'),
      tile('FAULTS SOLVED', String(solved.length)),
      tile('CLEAN FIXES', solved.length ? `${Math.round((clean / solved.length) * 100)}%` : '—'),
      tile('AVG TIME', avg == null ? '—' : secs(avg)),
      tile('ERRORS', String(errors), errors ? 'st-warn' : ''),
    );

    tabShifts.textContent = `SHIFTS · ${shifts.length}`;
    tabFaults.textContent = `FAULTS · ${faults.length}`;
    tabShifts.classList.toggle('active', view === 'shifts');
    tabFaults.classList.toggle('active', view === 'faults');
    tabShifts.setAttribute('aria-selected', String(view === 'shifts'));
    tabFaults.setAttribute('aria-selected', String(view === 'faults'));

    body.replaceChildren(view === 'shifts'
      ? table(['SHIFT', 'WHEN', 'GRADE', 'SOLVED', 'ERRORS', 'STREAK', 'AVG', 'HULL', 'LENGTH', 'PAY'], shiftRows(shifts), 'No shifts yet. Press START SHIFT in the top bar.')
      : table(['CODE', 'FAULT', 'GRADE', 'MODE', 'ERRORS', 'TIME', 'WHEN', 'PAY'], faultRows(faults), 'No faults cleared yet.'));
  }

  // keep it live while it is open
  bus.on((e) => { if ((e.type === 'stats' || e.type === 'wallet' || e.type === 'hull' || e.type === 'xp') && d.isOpen()) render(); });
  render();
  return d.root;
}
