/**
 * Left-edge pull-out trays (DEV CONTROLS, STATS), styled like the manual's
 * drawer and sharing its handle look. Only one drawer is open at a time:
 * opening one closes the others and the manual, and tucks their handles away.
 */
import { bus, el } from './utils';
import { sfx } from './sfx';
import { isEditingLayout } from './layout';

export interface SideDrawer {
  root: HTMLElement;
  tray: HTMLElement;
  setOpen(open: boolean): void;
  isOpen(): boolean;
}

export function createSideDrawer(o: {
  id: string;            // also the modifier class (.side-drawer.<id>)
  label: string;         // handle text
  key: string;           // keyboard shortcut (single letter)
  ariaLabel: string;
  side?: 'left' | 'right'; // which screen edge it slides from (default left)
  onOpen?: () => void;
}): SideDrawer {
  const root = el('aside', { class: `side-drawer ${o.id}${o.side === 'right' ? ' right' : ''}`, ariaLabel: o.ariaLabel } as any);
  root.setAttribute('aria-hidden', 'true');
  const tray = el('div', { class: 'side-tray' });
  const handle = el('button', { class: 'side-handle', type: 'button', ariaLabel: `Toggle ${o.ariaLabel.toLowerCase()} (${o.key})` } as any);
  handle.append(
    el('span', { class: 'guide-handle-label', textContent: o.label }),
    el('span', { class: 'guide-handle-key', textContent: o.key }),
  );
  root.append(tray, handle);

  let opened = false;
  // Shut away: once the drawer has slid off screen its contents stop rendering and animating
  // (they would otherwise keep costing frames while nobody can see them).
  let shutTimer = 0;
  root.classList.add('shut');
  const setOpen = (v: boolean) => {
    if (v === opened) return;
    if (v && isEditingLayout()) return;   // edit mode: tabs are put away so the tiles' edges stay reachable
    opened = v;
    window.clearTimeout(shutTimer);
    if (v) root.classList.remove('shut');
    else shutTimer = window.setTimeout(() => { if (!opened) root.classList.add('shut'); }, 600);
    root.classList.toggle('open', v);
    root.setAttribute('aria-hidden', String(!v));
    sfx.slide(v);
    if (v) o.onOpen?.();
    bus.emit({ type: 'side-drawer', source: o.id, value: v });
  };
  handle.addEventListener('click', () => setOpen(!opened));

  bus.on((e) => {
    // The manual or another drawer opened: get out of its way.
    const other = (e.type === 'guidebook') || (e.type === 'side-drawer' && e.source !== o.id);
    if (!other) return;
    if (e.value) setOpen(false);
    root.classList.toggle('tucked', Boolean(e.value));
  });
  window.addEventListener('keydown', (e) => {
    const typing = (e.target as HTMLElement)?.closest?.('input, textarea, [contenteditable]');
    if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key.toLowerCase() === o.key.toLowerCase()) setOpen(!opened);
    else if (e.key === 'Escape' && opened) setOpen(false);
  });

  return { root, tray, setOpen, isOpen: () => opened };
}
