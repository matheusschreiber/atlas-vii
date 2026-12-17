import { sfx } from './sfx';

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> & { class?: string; dataset?: Record<string, string> } = {},
  children: (Node | string)[] = []
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  const { class: cls, dataset, ...rest } = props as any;
  if (cls) node.className = cls;
  if (dataset) for (const k in dataset) node.dataset[k] = dataset[k];
  Object.assign(node, rest);
  for (const c of children) node.append(c);
  return node;
}

let ripplesEnabled = true;
export function setRipplesEnabled(v: boolean) {
  ripplesEnabled = v;
}

/** Spawns a floating ripple/particle at pointer position inside an element. */
export function ripple(host: HTMLElement, ev: PointerEvent | MouseEvent, color = 'currentColor') {
  if (!ripplesEnabled) return;
  const rect = host.getBoundingClientRect();
  const x = ev.clientX - rect.left;
  const y = ev.clientY - rect.top;
  const r = el('span', { class: 'ripple' });
  r.style.left = `${x}px`;
  r.style.top = `${y}px`;
  r.style.setProperty('--ripple-color', color);
  host.appendChild(r);
  r.addEventListener('animationend', () => r.remove());
}

/** Flashes a small floating readout label above an element. */
export function popLabel(host: HTMLElement, text: string) {
  const rect = host.getBoundingClientRect();
  const p = el('div', { class: 'floating-label', textContent: text });
  p.style.left = `${rect.left + rect.width / 2}px`;
  p.style.top = `${rect.top}px`;
  document.body.appendChild(p);
  p.addEventListener('animationend', () => p.remove());
}



// Central bus so widgets can react to each other later.
type BusEvt = { type: string; source: string; value?: unknown };
const listeners: ((e: BusEvt) => void)[] = [];
export const bus = {
  emit(e: BusEvt) {
    for (const l of listeners) l(e);
  },
  on(cb: (e: BusEvt) => void) {
    listeners.push(cb);
  },
};

/** Play tick sound with slight pitch variance for repeated interactions. */
export function playTick() {
  sfx.tick();
}
