/**
 * Boot screen: the markup (shared by the landing page and game.html) and the
 * hand-off between them. Styles live in loader.css.
 */

const STARTED_KEY = 'atlas-boot-started';
const MIN_SHOW_MS = 1600;   // the boot screen stays up at least this long, counted from PLAY NOW

/* Dial geometry: 200x200 face, 0..100 swept over -120..120 degrees (0 = straight up). */
const polar = (deg: number, r: number): string => {
  const a = (deg - 90) * (Math.PI / 180);
  return `${(100 + Math.cos(a) * r).toFixed(2)} ${(100 + Math.sin(a) * r).toFixed(2)}`;
};
const arc = (from: number, to: number, r: number): string =>
  `M${polar(from, r)} A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${polar(to, r)}`;

const DIAL_TICKS = [
  { cls: 'minor', r: 67, on: (i: number) => i % 5 !== 0 },
  { cls: 'mid', r: 65, on: (i: number) => i % 5 === 0 && i % 10 !== 0 },
  { cls: 'major', r: 62, on: (i: number) => i % 10 === 0 },
].map(({ cls, r, on }) => {
  const d = Array.from({ length: 51 }, (_, i) => i).filter(on)
    .map((i) => `M${polar(-120 + i * 4.8, r)} L${polar(-120 + i * 4.8, 71)}`).join('');
  return `<path class="bd-tick-${cls}" d="${d}"/>`;
}).join('');

const DIAL_NUMERALS = [0, 20, 40, 60, 80, 100].map((n) => {
  const [x, y] = polar(-120 + n * 2.4, 51).split(' ');
  return `<text class="bd-num" x="${x}" y="${y}" dy="3.5">${n}</text>`;
}).join('');

const DIAL_SCREWS = [45, 135, 225, 315].map((deg) => {
  const [x, y] = polar(deg, 91.5).split(' ');
  return `<g transform="translate(${x} ${y}) rotate(${deg * 1.7})"><circle r="3" fill="url(#bd-cap)" stroke="#1a1207" stroke-width=".7"/><path d="M-2 0H2" stroke="#1a1207" stroke-width=".9"/></g>`;
}).join('');

const NEEDLE = 'M98.6 122 L97.4 100 L99.4 34 L100 30 L100.6 34 L102.6 100 L101.4 122Z';

export const BOOT_MARKUP = `
<div class="boot-inner">
  <svg class="boot-dial" viewBox="0 0 200 200" aria-hidden="true">
    <defs>
      <radialGradient id="bd-face" cx="50%" cy="36%" r="70%"><stop offset="0" stop-color="#2e2719"/><stop offset=".6" stop-color="#17130c"/><stop offset="1" stop-color="#090806"/></radialGradient>
      <linearGradient id="bd-rim" x1=".15" y1="0" x2=".85" y2="1"><stop offset="0" stop-color="#f3d9a0"/><stop offset=".22" stop-color="#b8863f"/><stop offset=".5" stop-color="#6d4b19"/><stop offset=".78" stop-color="#a97a37"/><stop offset="1" stop-color="#4a3413"/></linearGradient>
      <linearGradient id="bd-lip" x1=".15" y1="0" x2=".85" y2="1"><stop offset="0" stop-color="#2c1e0a"/><stop offset=".55" stop-color="#8a611f"/><stop offset="1" stop-color="#e8c179"/></linearGradient>
      <radialGradient id="bd-cap" cx="36%" cy="30%" r="75%"><stop offset="0" stop-color="#f7e2b0"/><stop offset=".45" stop-color="#b8863f"/><stop offset="1" stop-color="#4a3413"/></radialGradient>
      <linearGradient id="bd-glass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".13"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
    </defs>
    <circle cx="100" cy="100" r="98" fill="url(#bd-rim)" stroke="#1a1207"/>
    <circle cx="100" cy="100" r="85.5" fill="url(#bd-lip)" stroke="#1a1207"/>
    <circle cx="100" cy="100" r="82" fill="url(#bd-face)" stroke="#050403" stroke-width="2"/>
    ${DIAL_SCREWS}
    <path class="bd-track" d="${arc(-120, 120, 75.5)}"/>
    <path class="bd-ready" d="${arc(96, 120, 75.5)}"/>
    <path class="bd-fill" pathLength="100" d="${arc(-120, 120, 75.5)}"/>
    ${DIAL_TICKS}
    ${DIAL_NUMERALS}
    <text class="bd-name" x="100" y="78">CORE</text>
    <circle cx="100" cy="146" r="7" fill="url(#bd-lip)" stroke="#050403"/>
    <circle cx="100" cy="146" r="4.8" fill="#241505"/>
    <circle class="bd-lamp" cx="100" cy="146" r="4.8"/>
    <g transform="translate(1.5 3)" opacity=".45"><path class="bd-needle" d="${NEEDLE}" fill="#000"/></g>
    <path class="bd-needle" d="${NEEDLE}" fill="#f0e6c8"/>
    <circle cx="100" cy="100" r="9.5" fill="url(#bd-cap)" stroke="#1a1207"/>
    <circle cx="100" cy="100" r="3" fill="#2c1e0a"/>
    <path d="M24 92 A77 77 0 0 1 176 92 Q100 62 24 92Z" fill="url(#bd-glass)"/>
  </svg>
  <div class="boot-title">ATLAS-VII</div>
  <div class="boot-bar"><i></i></div>
  <div class="boot-status" role="status" aria-live="polite">
    <span>Priming the core</span>
    <span>Warming the valve tubes</span>
    <span>Calibrating the gauges</span>
    <span>Signing the shift log</span>
    <span>Console ready</span>
  </div>
  <div class="boot-hint">The manual is in the drawer. Read it.</div>
</div>`;

/** Landing page: show the boot screen, then go to the game once it has faded in. */
export function bootInto(href: string): void {
  if (document.querySelector('.boot')) return;
  const boot = document.createElement('div');
  boot.className = 'boot is-entering';
  boot.innerHTML = BOOT_MARKUP;
  document.body.append(boot);
  try { sessionStorage.setItem(STARTED_KEY, String(Date.now())); } catch { /* private mode */ }
  requestAnimationFrame(() => requestAnimationFrame(() => boot.classList.remove('is-entering')));
  setTimeout(() => { location.href = href; }, 650);
}

/** Landing page, back/forward cache: drop a boot screen left over from leaving. */
export function clearBoot(): void {
  document.querySelectorAll('.boot').forEach((b) => b.remove());
}

/** Game page: the console is built; finish the boot screen and fade it away. */
export async function dismissBoot(): Promise<void> {
  const boot = document.getElementById('boot');
  if (!boot) return;
  const elapsed = elapsedSinceStart() || performance.now();
  try { sessionStorage.removeItem(STARTED_KEY); } catch { /* ignore */ }
  await Promise.race([document.fonts?.ready, new Promise((r) => setTimeout(r, 2500))]);
  const wait = Math.max(0, MIN_SHOW_MS - elapsed);
  await new Promise((r) => setTimeout(r, wait));
  finishBoot(boot);
  await new Promise((r) => setTimeout(r, 450));
  boot.classList.add('is-gone');
  setTimeout(() => boot.remove(), 600);
}

/** Run the gauge and bar on to full from wherever their animations have got to, without a jump. */
function finishBoot(boot: HTMLElement): void {
  const moving = [...boot.querySelectorAll<SVGElement | HTMLElement>('.bd-needle, .bd-fill, .boot-bar > i')];
  const now = moving.map((n) => {
    const cs = getComputedStyle(n);
    const m = new DOMMatrix(cs.transform);
    return n.matches('.bd-needle')
      ? { transform: `rotate(${Math.atan2(m.b, m.a) * 180 / Math.PI}deg)` }
      : n.matches('.bd-fill') ? { strokeDashoffset: cs.strokeDashoffset } : { transform: `scaleX(${m.a})` };
  });
  moving.forEach((n, i) => { n.style.animation = 'none'; Object.assign(n.style, now[i]); });
  void boot.offsetWidth;
  boot.classList.add('is-done');
  moving.forEach((n) => { n.style.transform = ''; n.style.strokeDashoffset = ''; });
}

function elapsedSinceStart(): number {
  try {
    const t = Number(sessionStorage.getItem(STARTED_KEY));
    const d = Date.now() - t;
    return t && d > 0 && d < 15000 ? d : 0;
  } catch { return 0; }
}
