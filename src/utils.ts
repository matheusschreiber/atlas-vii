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
/** Cabin power (cabin.ts): while it is off, module loops stop updating. */
export const cabinPower = { on: false };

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
