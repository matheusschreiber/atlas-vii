/**
 * Landing page: hero instrument art, regime emblems, screenshot fallbacks,
 * scroll reveals, and PLAY NOW → boot screen → /game.
 */
import '../analytics';
import './landing.css';
import '../loader.css';
import { bootInto, clearBoot } from '../loader';
import { isMobile } from '../device';
import { emblemSvg } from '../leaders';
import type { RegimeId } from '../sector';

const GAME_URL = '/game';
const $ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector<T>(sel);
const $$ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => [...root.querySelectorAll<T>(sel)];

/* ---- PLAY NOW --------------------------------------------------------------- */

let prefetched = false;
function prefetchGame() {
  if (prefetched) return;
  prefetched = true;
  const link = Object.assign(document.createElement('link'), { rel: 'prefetch', href: GAME_URL });
  document.head.append(link);
}

for (const a of $$<HTMLAnchorElement>('[data-play]')) {
  a.addEventListener('pointerenter', prefetchGame);
  a.addEventListener('focus', prefetchGame);
  a.addEventListener('click', (e) => {
    // let new-tab / modified clicks behave like a normal link
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (isMobile()) return;   // straight to the notice on the game page, no boot screen
    e.preventDefault();
    bootInto(GAME_URL);
  });
}
// Coming back with the browser's back button (bfcache): the boot screen is still up.
window.addEventListener('pageshow', (e) => { if (e.persisted) clearBoot(); });

/* ---- emblems ------------------------------------------------------------------ */

for (const el of $$('[data-emblem]')) el.innerHTML = emblemSvg(el.dataset.emblem as RegimeId);
for (const el of $$('[data-year]')) el.textContent = String(new Date().getFullYear());

/* ---- hero monitor: a video player in the NAV chart's housing -------------------------- */

const monitor = $('[data-monitor]');
const video = $<HTMLVideoElement>('[data-monitor] video');
if (monitor && video) {
  const ICON = {
    play: '<svg viewBox="0 0 16 16"><path d="M4.5 2.5v11l9-5.5z" fill="currentColor"/></svg>',
    pause: '<svg viewBox="0 0 16 16"><path d="M3.5 2.5h3v11h-3zM9.5 2.5h3v11h-3z" fill="currentColor"/></svg>',
    muted: '<svg viewBox="0 0 16 16"><path d="M2 6h3l4-3.5v11L5 10H2z" fill="currentColor"/><path d="M11 5.5l4 5M15 5.5l-4 5" stroke="currentColor" stroke-width="1.6"/></svg>',
    sound: '<svg viewBox="0 0 16 16"><path d="M2 6h3l4-3.5v11L5 10H2z" fill="currentColor"/><path d="M11 5.5q2 2.5 0 5M13 3.5q4 4.5 0 9" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>',
    full: '<svg viewBox="0 0 16 16"><path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
  };
  const key = (k: string) => $<HTMLButtonElement>(`[data-video="${k}"]`, monitor)!;
  const track = key('seek');
  const fill = $('i', track)!;
  const osd = $('[data-osd]', monitor)!;
  let ready = false;
  let userPaused = matchMedia('(prefers-reduced-motion: reduce)').matches;   // reduced motion: wait for a press

  const sync = () => {
    const playing = ready && !video.paused;
    key('play').innerHTML = playing ? ICON.pause : ICON.play;
    key('play').setAttribute('aria-label', playing ? 'Pause video' : 'Play video');
    key('mute').innerHTML = video.muted ? ICON.muted : ICON.sound;
    key('mute').setAttribute('aria-label', video.muted ? 'Turn sound on' : 'Mute');
    monitor.classList.toggle('is-playing', playing);
    osd.textContent = !ready ? 'STANDBY' : playing ? 'LIVE · DECK CAM' : 'PAUSED';
  };
  key('full').innerHTML = ICON.full;
  sync();

  // The video starts loading while the page is still parsing, and this module runs after that:
  // its first frame may already be in (readyState ≥ 2), in which case 'loadeddata' has been and gone.
  const onReady = () => {
    if (ready) return;
    ready = true;
    monitor.classList.add('has-video');
    if (!userPaused) video.play().catch(() => sync());
    sync();
  };
  if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) onReady();
  else for (const ev of ['loadeddata', 'canplay']) video.addEventListener(ev, onReady, { once: true });
  for (const ev of ['play', 'pause', 'volumechange']) video.addEventListener(ev, sync);
  video.addEventListener('timeupdate', () => {
    const p = video.duration ? video.currentTime / video.duration : 0;
    fill.style.transform = `scaleX(${p})`;
    track.setAttribute('aria-valuenow', String(Math.round(p * 100)));
  });

  // no footage yet: a press makes the tube flicker "NO SIGNAL" instead of doing nothing
  const noSignal = () => {
    osd.textContent = 'NO SIGNAL';
    monitor.classList.remove('is-static'); void monitor.offsetWidth; monitor.classList.add('is-static');
    setTimeout(() => { monitor.classList.remove('is-static'); sync(); }, 900);
  };
  const toggle = () => {
    if (!ready) return noSignal();
    if (video.paused) { userPaused = false; video.play().catch(() => {}); } else { userPaused = true; video.pause(); }
  };
  key('play').addEventListener('click', toggle);
  key('play-big').addEventListener('click', toggle);
  video.addEventListener('click', toggle);
  key('mute').addEventListener('click', () => { if (!ready) return noSignal(); video.muted = !video.muted; });
  key('full').addEventListener('click', () => {
    if (!ready) return noSignal();
    const v = video as HTMLVideoElement & { webkitEnterFullscreen?: () => void };
    if (v.requestFullscreen) v.requestFullscreen().catch(() => {}); else v.webkitEnterFullscreen?.();
  });
  const seek = (clientX: number) => {
    if (!ready || !video.duration) return;
    const r = track.getBoundingClientRect();
    video.currentTime = Math.min(1, Math.max(0, (clientX - r.left) / r.width)) * video.duration;
  };
  track.addEventListener('pointerdown', (e) => { seek(e.clientX); track.setPointerCapture(e.pointerId); });
  track.addEventListener('pointermove', (e) => { if (track.hasPointerCapture(e.pointerId)) seek(e.clientX); });
  track.addEventListener('keydown', (e) => {
    if (!ready) return;
    if (e.key === 'ArrowRight') video.currentTime = Math.min(video.duration, video.currentTime + 5);
    if (e.key === 'ArrowLeft') video.currentTime = Math.max(0, video.currentTime - 5);
  });

  // only play while the hero is on screen
  new IntersectionObserver(([e]) => {
    if (!ready || userPaused) return;
    if (e.isIntersecting) video.play().catch(() => {}); else video.pause();
  }, { threshold: 0.25 }).observe(monitor);
}

/* ---- "your post" cards: an engraved drawing of each card's subject ------------------ */

const STEP_ART: Record<string, string> = {
  // a dial with its warm band and a needle resting in it
  gauge: `<path d="M20 120 A80 80 0 0 1 180 120"/><path d="M38 120 A62 62 0 0 1 162 120" stroke-dasharray="2 9"/>
    <path d="M148 64 A80 80 0 0 1 180 120" stroke-width="7" opacity=".55"/>
    ${Array.from({ length: 11 }, (_, i) => { const a = Math.PI + (i / 10) * Math.PI; return `<path d="M${(100 + Math.cos(a) * 80).toFixed(1)} ${(120 + Math.sin(a) * 80).toFixed(1)} L${(100 + Math.cos(a) * (i % 5 ? 70 : 64)).toFixed(1)} ${(120 + Math.sin(a) * (i % 5 ? 70 : 64)).toFixed(1)}"/>`; }).join('')}
    <path d="M100 120 L62 66" stroke-width="3"/><circle cx="100" cy="120" r="7"/>`,
  // a scope grid with a sawtooth running across it
  trace: `<rect x="14" y="30" width="172" height="110" rx="6"/>
    <path d="M14 58h172M14 85h172M14 112h172M57 30v110M100 30v110M143 30v110" opacity=".45" stroke-dasharray="2 5"/>
    <path d="M20 95 L44 70 L44 100 L68 75 L68 105 L92 80 L92 110 L116 85 L116 92 Q130 80 144 92 T172 92" stroke-width="2.5"/>`,
  // a riveted hull plate with a welded seam
  hull: `<rect x="20" y="24" width="160" height="116" rx="4"/>
    ${[36, 68, 100, 132, 164].map((x) => `<circle cx="${x}" cy="38" r="3.5"/><circle cx="${x}" cy="126" r="3.5"/>`).join('')}
    <circle cx="34" cy="82" r="3.5"/><circle cx="166" cy="82" r="3.5"/>
    <path d="M44 96 L70 88 L84 100 L104 78 L122 86 L150 70" stroke-width="2.5" stroke-dasharray="7 4"/>`,
};
for (const li of $$('[data-step-art]')) {
  const art = document.createElement('span');
  art.className = 'step-art';
  art.setAttribute('aria-hidden', 'true');
  art.innerHTML = `<svg viewBox="0 0 200 160" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${STEP_ART[li.dataset.stepArt!] ?? ''}</svg>`;
  li.prepend(art);
}

/* ---- feature icons ------------------------------------------------------------ */

const ICONS: Record<string, string> = {
  lever: '<path d="M14 40h20M24 40V18"/><circle cx="24" cy="12" r="6"/><path d="M10 40h28v4H10z"/>',
  book: '<path d="M8 10c6-2 12-2 16 2v28c-4-4-10-4-16-2zM40 10c-6-2-12-2-16 2v28c4-4 10-4 16-2z"/><path d="M28 18h8M28 24h8M12 18h8"/>',
  trace: '<path d="M4 28h8l3-12 5 22 5-26 4 16h5l3-6 3 6h4"/>',
  rank: '<path d="M12 8h24l-4 10H16zM16 18l8 8 8-8"/><circle cx="24" cy="34" r="8"/><path d="M24 29l1.5 3 3.3.5-2.4 2.3.6 3.2-3-1.6-3 1.6.6-3.2-2.4-2.3 3.3-.5z"/>',
  wrench: '<path d="M30 8a9 9 0 0 0-8 12L8 34l6 6 14-14a9 9 0 0 0 12-8l-6 4-5-1-1-5z"/>',
  chart: '<circle cx="10" cy="36" r="4"/><circle cx="24" cy="14" r="4"/><circle cx="38" cy="30" r="4"/><path d="M13 33l9-16M27 16l9 11" stroke-dasharray="3 3"/>',
};
for (const el of $$('[data-icon]')) {
  el.innerHTML = `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[el.dataset.icon!] ?? ''}</svg>`;
}

/* ---- screenshots: a placeholder plate until the real picture is in public/screenshots ---- */

for (const img of $$<HTMLImageElement>('.shot img')) {
  const fig = img.closest('.shot')!;
  const missing = () => fig.classList.add('is-missing');
  if (img.complete && img.naturalWidth === 0) missing();
  else img.addEventListener('error', missing, { once: true });
}

/* ---- gallery lightbox: click a screenshot to see it full size ----------------------- */

const shots = $$<HTMLElement>('.shot, .fault-card');
let lightbox: HTMLElement | null = null;
let shown = 0;
const viewable = () => shots.filter((f) => !f.classList.contains('is-missing'));

function showShot(i: number) {
  const list = viewable();
  if (!lightbox || !list.length) return;
  shown = (i + list.length) % list.length;
  const fig = list[shown];
  const img = $<HTMLImageElement>('img', fig)!;
  const big = $<HTMLImageElement>('.lb-img', lightbox)!;
  big.src = img.currentSrc || img.src;
  big.alt = img.alt;
  const cap = $('.lb-caption', lightbox)!;
  if (fig.dataset.caption) cap.textContent = fig.dataset.caption;
  else cap.innerHTML = $('figcaption', fig)?.innerHTML ?? '';
  $('.lb-count', lightbox)!.textContent = `${shown + 1} / ${list.length}`;
}

function openLightbox(fig: HTMLElement) {
  if (!lightbox) {
    lightbox = document.createElement('div');
    lightbox.className = 'lightbox';
    lightbox.setAttribute('role', 'dialog');
    lightbox.setAttribute('aria-modal', 'true');
    lightbox.setAttribute('aria-label', 'Screenshot viewer');
    lightbox.innerHTML = `
      <figure class="lb-frame"><img class="lb-img" alt="" /><figcaption><span class="lb-caption"></span><span class="lb-count"></span></figcaption></figure>
      <button type="button" class="lb-btn lb-prev" aria-label="Previous screenshot"></button>
      <button type="button" class="lb-btn lb-next" aria-label="Next screenshot"></button>
      <button type="button" class="lb-btn lb-close" aria-label="Close"></button>`;
    lightbox.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('.lb-prev')) showShot(shown - 1);
      else if (t.closest('.lb-next')) showShot(shown + 1);
      else if (!t.closest('.lb-img')) closeLightbox();     // backdrop, caption or ✕
    });
    document.body.append(lightbox);
  }
  showShot(viewable().indexOf(fig));
  document.documentElement.classList.add('lb-lock');
  requestAnimationFrame(() => lightbox!.classList.add('is-open'));
  $<HTMLButtonElement>('.lb-close', lightbox)!.focus({ preventScroll: true });
}

function closeLightbox() {
  if (!lightbox?.classList.contains('is-open')) return;
  lightbox.classList.remove('is-open');
  document.documentElement.classList.remove('lb-lock');
}

for (const fig of shots) {
  const img = $<HTMLImageElement>('img', fig)!;
  img.tabIndex = 0;
  img.setAttribute('role', 'button');
  img.addEventListener('click', () => { if (!fig.classList.contains('is-missing')) openLightbox(fig); });
  img.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); img.click(); } });
}
addEventListener('keydown', (e) => {
  if (!lightbox?.classList.contains('is-open')) return;
  if (e.key === 'Escape') closeLightbox();
  else if (e.key === 'ArrowLeft') showShot(shown - 1);
  else if (e.key === 'ArrowRight') showShot(shown + 1);
});

/* ---- nav: solid once scrolled ------------------------------------------------- */

const nav = $('.nav')!;
const onScroll = () => nav.classList.toggle('is-solid', scrollY > 24);
addEventListener('scroll', onScroll, { passive: true });
onScroll();

/* ---- reveal on scroll -------------------------------------------------------- */

const revealables = $$('.section-head, .steps li, .fault-card, .faults-more, .shot, .feature, .crew-card, .regime, .paper-stack, .cta-inner');
if ('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  revealables.forEach((el) => el.classList.add('reveal'));
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      const el = e.target as HTMLElement;
      const siblings = [...(el.parentElement?.children ?? [])].filter((c) => c.classList.contains('reveal'));
      el.style.transitionDelay = `${Math.min(siblings.indexOf(el), 5) * 70}ms`;
      el.classList.add('is-in');
      setTimeout(() => { el.style.transitionDelay = ''; }, 1200);   // so hover effects are not delayed
      io.unobserve(el);
    }
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
  revealables.forEach((el) => io.observe(el));
}
