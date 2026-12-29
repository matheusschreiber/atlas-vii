/* Find a control on the console by the name the manual uses, and spotlight it. */
import { el } from './utils';

/** Widget roots, outermost decorative wrappers first. */
const ROOTS = '.mb-korry, .mb-dome, .push-btn, .toggle, .knob, .lever, .radio-group, .ignition, .gauge, .seg-display, .led-cell';
/** Elements that carry a widget's printed name. */
const LABELS = '.legend, .toggle-label, .knob-label, .lever-label, .rg-label, .gauge-label, .seg-label, .ig-label span, .led-label';
/** Names that aren't printed on a widget. */
const ALIASES: Record<string, string> = {
  'RADAR PWR': '.radar-power',
  'GLOBE PWR': '.globe-power',
  'RADAR STATUS': '.radar-status',
  RADAR: '.radar-display',
  'PLANETARY VIEW': '.globe-display',
  PLANET: '.globe-selector',
  HORIZON: '.horizon-display',
  STATUS: '.ws-status',
};

const norm = (s: string | null | undefined) => (s ?? '').trim().toUpperCase();

function findDivider(text: string): HTMLElement | null {
  const label = [...document.querySelectorAll<HTMLElement>('.console .div-label')].find((d) => norm(d.textContent) === norm(text));
  return (label?.closest('.divider') as HTMLElement | null) ?? label ?? null;
}

/** The console element for a manual name; falls back to the section named in `location`. */
export function findControl(name: string, location = ''): { target: HTMLElement; section?: HTMLElement } | null {
  const console = document.querySelector('.console');
  if (!console) return null;
  if (ALIASES[name]) {
    const t = console.querySelector<HTMLElement>(ALIASES[name]);
    if (t) return { target: t };
  }
  const labels = [...console.querySelectorAll<HTMLElement>(LABELS)];
  const want = norm(name);
  // exact name first; then a printed label with a unit after it ("FREQUENCY MHz")
  const label =
    labels.find((l) => norm(l.textContent) === want) ??
    labels.find((l) => norm(l.textContent).startsWith(`${want} `));
  const root = label?.closest<HTMLElement>(ROOTS);
  if (root) {
    // the master bay wraps its buttons in a bezel: highlight the whole bezel
    const wrap = root.parentElement?.closest<HTMLElement>('.mb-korry, .mb-dome');
    return { target: wrap ?? root };
  }
  // A section heading (KEYPAD, SIGNAL TRACE) or the last part of the location.
  const div = findDivider(name) ?? findDivider(location.split('›').pop()?.split(',')[0] ?? '');
  if (div) {
    const next = div.nextElementSibling as HTMLElement | null;
    return { target: next ?? div, section: div };
  }
  return null;
}

let active: { dismiss: () => void } | null = null;

/** Dim the console around `target` with a pulsing ring; fades after a few seconds or on any click. */
export function spotlight(target: HTMLElement, label: string, extra?: HTMLElement) {
  active?.dismiss();
  target.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });

  const layer = el('div', { class: 'spotlight' });
  const ring = el('div', { class: 'spot-ring' });
  const tag = el('div', { class: 'spot-tag', textContent: label });
  ring.append(tag);
  layer.append(ring);
  document.body.append(layer);

  const PAD = 8;
  let raf = 0;
  const follow = () => {
    const a = target.getBoundingClientRect();
    let { left, top, right, bottom } = a;
    if (extra) {
      const b = extra.getBoundingClientRect();
      left = Math.min(left, b.left); top = Math.min(top, b.top);
      right = Math.max(right, b.right); bottom = Math.max(bottom, b.bottom);
    }
    ring.style.left = `${left - PAD}px`;
    ring.style.top = `${top - PAD}px`;
    ring.style.width = `${right - left + PAD * 2}px`;
    ring.style.height = `${bottom - top + PAD * 2}px`;
    tag.classList.toggle('below', top < 60);
    raf = requestAnimationFrame(follow);
  };
  follow();
  requestAnimationFrame(() => layer.classList.add('in'));

  let done = false;
  const dismiss = () => {
    if (done) return;
    done = true;
    window.clearTimeout(timer);
    window.removeEventListener('pointerdown', dismiss, true);
    window.removeEventListener('keydown', dismiss, true);
    layer.classList.remove('in');
    layer.classList.add('out');
    window.setTimeout(() => { cancelAnimationFrame(raf); layer.remove(); }, 650);
    if (active?.dismiss === dismiss) active = null;
  };
  const timer = window.setTimeout(dismiss, 4500);
  // Clicks pass through (the layer ignores the pointer), so the highlighted
  // control can be used right away; any click also ends the spotlight.
  window.setTimeout(() => {
    if (done) return;
    window.addEventListener('pointerdown', dismiss, true);
    window.addEventListener('keydown', dismiss, true);
  }, 250);
  active = { dismiss };
}

