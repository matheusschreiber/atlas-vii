/**
 * Phones and tablets cannot play: the console needs a wide screen, a mouse and a keyboard.
 * Judged by the main pointer, not the window's width, so a small window on a computer is fine,
 * and so are a laptop with a touch screen and a tablet with a mouse or trackpad.
 */
const coarse = matchMedia('(pointer: coarse)');
const anyFine = matchMedia('(any-pointer: fine)');
const PHONE_PX = 600;   // shorter side of the screen: some phones claim a fine pointer (a stylus)

export const isMobile = () => coarse.matches && (!anyFine.matches || Math.min(screen.width, screen.height) < PHONE_PX);

/** Calls back when a mouse is plugged in or taken away. */
export function onPointerChange(cb: () => void) {
  coarse.addEventListener('change', cb);
  anyFine.addEventListener('change', cb);
}
