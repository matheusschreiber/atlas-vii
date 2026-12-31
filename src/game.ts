/**
 * Entry of the game page. On a phone or tablet the boot screen becomes a notice and the console
 * is never loaded; anywhere else it starts as usual.
 */
import { isMobile, onPointerChange } from './device';

if (isMobile()) {
  const boot = document.getElementById('boot')!;
  boot.classList.add('is-blocked');
  boot.innerHTML = `
<main class="boot-inner">
  <div class="boot-title">ATLAS-VII</div>
  <div class="boot-stamp">Computer required</div>
  <p class="boot-text">This console has too many levers for a touch screen. Open this page on a computer, with a mouse and a keyboard, to take your watch.</p>
  <a class="boot-back" href="/">Back to the home page</a>
</main>`;
  onPointerChange(() => { if (!isMobile()) location.reload(); });   // a mouse was connected
} else {
  void import('./main');
}
