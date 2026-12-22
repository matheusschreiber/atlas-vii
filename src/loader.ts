/**
 * Boot screen: the markup (shared by the landing page and game.html) and the
 * hand-off between them. Styles live in loader.css.
 */

const STARTED_KEY = 'atlas-boot-started';
const MIN_SHOW_MS = 1600;   // the boot screen stays up at least this long, counted from PLAY NOW

const DIAL_TICKS = Array.from({ length: 13 }, (_, i) => {
  const a = ((-120 + i * 20) - 90) * (Math.PI / 180);
  const r1 = i % 2 ? 70 : 66;
  return `<line x1="${(100 + Math.cos(a) * r1).toFixed(1)}" y1="${(100 + Math.sin(a) * r1).toFixed(1)}" x2="${(100 + Math.cos(a) * 78).toFixed(1)}" y2="${(100 + Math.sin(a) * 78).toFixed(1)}" stroke="${i >= 11 ? '#ff3b30' : '#e8c179'}" stroke-width="${i % 2 ? 1.5 : 3}"/>`;
}).join('');

export const BOOT_MARKUP = `
<div class="boot-inner">
  <svg class="boot-dial" viewBox="0 0 200 200" aria-hidden="true">
    <defs>
      <radialGradient id="bd-face" cx="50%" cy="40%" r="65%"><stop offset="0" stop-color="#2a2418"/><stop offset="1" stop-color="#0d0b08"/></radialGradient>
      <linearGradient id="bd-rim" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e8c179"/><stop offset=".5" stop-color="#8a611f"/><stop offset="1" stop-color="#e8c179"/></linearGradient>
    </defs>
    <circle cx="100" cy="100" r="96" fill="url(#bd-rim)"/>
    <circle cx="100" cy="100" r="88" fill="url(#bd-face)" stroke="#1a1207" stroke-width="2"/>
    <path d="M${(100 + Math.cos((100 - 90) * Math.PI / 180) * 74).toFixed(1)} ${(100 + Math.sin((100 - 90) * Math.PI / 180) * 74).toFixed(1)} A74 74 0 0 1 ${(100 + Math.cos((120 - 90) * Math.PI / 180) * 74).toFixed(1)} ${(100 + Math.sin((120 - 90) * Math.PI / 180) * 74).toFixed(1)}" fill="none" stroke="#ff3b30" stroke-width="6" opacity=".7"/>
    ${DIAL_TICKS}
    <text x="100" y="140" text-anchor="middle" font-family="Special Elite, monospace" font-size="11" fill="#8f7c56" letter-spacing="2">CORE</text>
    <circle class="bd-lamp" cx="100" cy="62" r="4" fill="#ff9d2e"/>
    <g class="bd-needle"><path d="M100 100 L97 104 L100 30 L103 104Z" fill="#ff3b30"/></g>
    <circle cx="100" cy="100" r="9" fill="url(#bd-rim)" stroke="#1a1207"/>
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
  boot.classList.add('is-done');
  await new Promise((r) => setTimeout(r, 450));
  boot.classList.add('is-gone');
  setTimeout(() => boot.remove(), 600);
}

function elapsedSinceStart(): number {
  try {
    const t = Number(sessionStorage.getItem(STARTED_KEY));
    const d = Date.now() - t;
    return t && d > 0 && d < 15000 ? d : 0;
  } catch { return 0; }
}
