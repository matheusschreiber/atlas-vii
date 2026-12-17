/* Top-bar settings popup: sound, volume, console zoom, manual text size, effects. */
import { sfx, setMuted, setVolume } from './sfx';
import { bus, el, setRipplesEnabled } from './utils';
import { persist } from './persist';
import { isEditingLayout, setEditingLayout, resetLayout } from './layout';

const ZOOM = { min: 0.7, max: 1.5, step: 0.1 };
const TEXT = { min: 0.8, max: 1.4, step: 0.1 };

const DEFAULTS = {
  'sound:muted': false,
  'sound:volume': 1,
  'ui:zoom': 1,
  'ui:guideText': 1,
  'ui:scanlines': true,
  'ui:ripples': true,
};
type Key = keyof typeof DEFAULTS;

const get = <K extends Key>(k: K): (typeof DEFAULTS)[K] => persist.get(k, DEFAULTS[k]);
const round = (v: number) => Math.round(v * 100) / 100;
const clamp = (v: number, r: { min: number; max: number }) => round(Math.min(r.max, Math.max(r.min, v)));
const pct = (v: number) => `${Math.round(v * 100)}%`;

/** Push the stored settings into the page. */
function apply() {
  setMuted(get('sound:muted'));
  setVolume(get('sound:volume'));
  const app = document.querySelector<HTMLElement>('#app');
  if (app) app.style.zoom = String(get('ui:zoom'));
  document.documentElement.style.setProperty('--guide-text', String(get('ui:guideText')));
  document.body.classList.toggle('no-scanlines', !get('ui:scanlines'));
  setRipplesEnabled(get('ui:ripples'));
}

export function createSettingsMenu(): HTMLElement {
  apply();

  const root = el('div', { class: 'fault-menu settings-menu' });
  const toggleBtn = el('button', {
    class: 'chip-btn settings-btn', type: 'button', ariaHasPopup: 'dialog', ariaLabel: 'Settings', title: 'Settings',
  } as any);
  toggleBtn.innerHTML = '<span class="st-gear">⚙</span> SETTINGS <span class="fm-caret">▾</span>';
  const panel = el('div', { class: 'fault-menu-panel settings-panel', role: 'dialog', ariaLabel: 'Settings' } as any);
  panel.append(el('div', { class: 'fm-caption', textContent: 'Console settings · saved on this device' }));

  const row = (label: string, ...ctl: HTMLElement[]) => {
    const r = el('div', { class: 'st-row' }, [el('span', { class: 'st-label', textContent: label })]);
    r.append(el('div', { class: 'st-ctl' }, ctl));
    panel.append(r);
    return r;
  };

  /** ON/OFF switch bound to a boolean setting. */
  const onOff = (key: 'sound:muted' | 'ui:scanlines' | 'ui:ripples', inverted = false) => {
    const b = el('button', { class: 'st-switch', type: 'button', role: 'switch' } as any);
    const isOn = () => (inverted ? !get(key) : get(key));
    const paint = () => {
      b.textContent = isOn() ? 'ON' : 'OFF';
      b.classList.toggle('on', isOn());
      b.setAttribute('aria-checked', String(isOn()));
    };
    b.addEventListener('click', () => {
      persist.set(key, !get(key));
      apply();
      paint();
      onChange();
      sfx.tick();
    });
    painters.push(paint);
    return b;
  };

  /** − value + stepper bound to a numeric setting. */
  const stepper = (key: 'ui:zoom' | 'ui:guideText', range: { min: number; max: number; step: number }, after?: () => void) => {
    const minus = el('button', { class: 'st-step', type: 'button', textContent: '−', ariaLabel: 'Decrease' } as any);
    const val = el('span', { class: 'st-val' });
    const plus = el('button', { class: 'st-step', type: 'button', textContent: '+', ariaLabel: 'Increase' } as any);
    const paint = () => {
      const v = get(key);
      val.textContent = pct(v);
      minus.disabled = v <= range.min;
      plus.disabled = v >= range.max;
    };
    const bump = (d: number) => {
      persist.set(key, clamp(get(key) + d, range));
      apply();
      paint();
      after?.();
      sfx.tick();
    };
    minus.addEventListener('click', () => bump(-range.step));
    plus.addEventListener('click', () => bump(range.step));
    painters.push(paint);
    return [minus, val, plus];
  };

  const painters: (() => void)[] = [];

  row('SOUND', onOff('sound:muted', true));

  const vol = el('input', { class: 'st-range', type: 'range', min: '0', max: '100', step: '5', ariaLabel: 'Volume' } as any);
  const volVal = el('span', { class: 'st-val' });
  const volRow = row('VOLUME', vol, volVal);
  const paintVol = () => {
    vol.value = String(Math.round(get('sound:volume') * 100));
    volVal.textContent = pct(get('sound:volume'));
    volRow.classList.toggle('disabled', get('sound:muted'));
    vol.disabled = get('sound:muted');
  };
  vol.addEventListener('input', () => {
    persist.set('sound:volume', Number(vol.value) / 100);
    apply();
    paintVol();
  });
  vol.addEventListener('change', () => sfx.beep()); // preview at the new level
  painters.push(paintVol);
  const onChange = () => paintVol();

  row('CONSOLE ZOOM', ...stepper('ui:zoom', ZOOM));
  row('MANUAL TEXT', ...stepper('ui:guideText', TEXT, () => bus.emit({ type: 'guide-text', source: 'settings' })));
  const editBtn = el('button', { class: 'st-switch st-wide', type: 'button' });
  const paintEdit = () => {
    editBtn.textContent = isEditingLayout() ? 'EDITING' : 'EDIT';
    editBtn.classList.toggle('on', isEditingLayout());
  };
  editBtn.addEventListener('click', () => {
    setEditingLayout(!isEditingLayout());
    sfx.tick();
    if (isEditingLayout()) setOpen(false); // get the menu out of the way
  });
  bus.on((e) => { if (e.type === 'layout-edit') paintEdit(); });
  painters.push(paintEdit);
  const resetLayoutBtn = el('button', { class: 'st-switch st-wide', type: 'button', textContent: 'RESET', title: 'Restore the original layout' });
  resetLayoutBtn.addEventListener('click', () => { resetLayout(); sfx.clunk(); });
  row('LAYOUT', editBtn, resetLayoutBtn);
  row('SCANLINES', onOff('ui:scanlines'));
  row('CLICK RIPPLES', onOff('ui:ripples'));

  const reset = el('button', { class: 'st-reset', type: 'button', textContent: 'RESET TO DEFAULTS' });
  reset.addEventListener('click', () => {
    (Object.keys(DEFAULTS) as Key[]).forEach((k) => persist.set(k, DEFAULTS[k]));
    apply();
    painters.forEach((p) => p());
    bus.emit({ type: 'guide-text', source: 'settings' });
    sfx.tick();
  });
  panel.append(reset);
  painters.forEach((p) => p());

  root.append(toggleBtn, panel);

  const setOpen = (open: boolean) => {
    root.classList.toggle('open', open);
    toggleBtn.setAttribute('aria-expanded', String(open));
    if (open) document.querySelectorAll('.fault-menu.open').forEach((m) => { if (m !== root) m.classList.remove('open'); });
  };
  toggleBtn.addEventListener('click', (ev) => { ev.stopPropagation(); setOpen(!root.classList.contains('open')); });
  document.addEventListener('pointerdown', (ev) => { if (!root.contains(ev.target as Node)) setOpen(false); });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') setOpen(false); });
  return root;
}
