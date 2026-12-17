/**
 * Remembers control positions across reloads. Everything lives in one JSON
 * object in localStorage; writes are debounced and flushed on page hide.
 */

const KEY = 'atlas-vii:controls:v1';

let data: Record<string, unknown> = {};
try {
  data = JSON.parse(localStorage.getItem(KEY) || '{}') ?? {};
} catch {
  data = {};
}

let timer: number | undefined;
const flush = () => {
  window.clearTimeout(timer);
  timer = undefined;
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    /* storage full or blocked: the panel still works, it just forgets */
  }
};
window.addEventListener('pagehide', flush);

export const persist = {
  get<T>(key: string, fallback: T): T {
    return key in data ? (data[key] as T) : fallback;
  },
  has(key: string): boolean {
    return key in data;
  },
  set(key: string, value: unknown) {
    data[key] = value;
    window.clearTimeout(timer);
    timer = window.setTimeout(flush, 150);
  },
  /** Forget everything (used by the panel reset). */
  clear() {
    data = {};
    flush();
  },
};
