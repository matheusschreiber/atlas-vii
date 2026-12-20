/**
 * Makes a running fault impossible to miss. Every fault gets a pulsing edge
 * vignette (amber for cautions, red for criticals) and a banner under the top
 * bar showing its name and current step. On top of that each fault has its
 * own signature effect:
 *
 *   sawtooth     pressure thumps: the console lurches on every tooth
 *   flatline     signal glitches: static over the screens, tearing jolts
 *   spikes       (impact shudder already lives in main.ts)
 *   oscillation  the console sways, as wide as the resonance has grown
 *   drift        the console slowly lists to one side and back
 *   overheat     heat haze: orange glow and shimmer, stronger as the core heats
 *   radiation    green grain and a Geiger counter crackle
 *   fuel         the fuel instruments glow; fuel fumes leak up as smoke
 *   collision    the beacon bulb by the gauges lights up and sweeps red light
 *                around the room from where it sits; a proximity beeper
 *
 * Motion effects are skipped for people who ask for reduced motion.
 */
import { bus, el } from './utils';
import { sfx } from './sfx';
import { core, radarThreat, traceFault, type Pattern } from './faults';
import { info } from './shift';

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

export function initFaultFx() {
  const layer = el('div', { class: 'fault-fx', ariaHidden: 'true' } as any);
  const vignette = el('div', { class: 'ffx-vignette' });
  const scene = el('div', { class: 'ffx-scene' });       // per-fault overlay (static, beacon, haze…)
  const banner = el('div', { class: 'ffx-banner' });
  const bSev = el('span', { class: 'ffx-sev' });
  const bName = el('span', { class: 'ffx-name' });
  const bStep = el('span', { class: 'ffx-step' });
  banner.append(el('span', { class: 'ffx-icon', textContent: '⚠' }), bSev, bName, bStep);
  layer.append(vignette, scene, banner);
  document.body.append(layer);

  const consoleEl = () => document.querySelector<HTMLElement>('.console');
  let current: Pattern | null = null;
  let level = 0;
  let timer: number | undefined;

  const clearMotion = () => {
    const c = consoleEl();
    if (c) c.style.removeProperty('--sway');
  };

  const pulse = (cls: string, ms: number) => {
    const c = consoleEl();
    if (!c || reduceMotion.matches) return;
    c.classList.remove(cls);
    void c.offsetWidth;
    c.classList.add(cls);
    window.setTimeout(() => c.classList.remove(cls), ms);
  };

  /** Repeating effect at a random interval between lo and hi ms. */
  const every = (lo: number, hi: number, fn: () => void) => {
    const go = () => { fn(); timer = window.setTimeout(go, lo + Math.random() * (hi - lo)); };
    timer = window.setTimeout(go, lo * 0.5);
  };

  const fuelTargets = () => [...document.querySelectorAll<HTMLElement>('.gauge, .seg-display')]
    .filter((g) => /FUEL/.test(g.querySelector('.gauge-label, .seg-label')?.textContent ?? ''));

  /** One rising puff of fuel smoke; it removes itself when it fades out. */
  const puff = () => {
    if (reduceMotion.matches) return;
    const p = el('div', { class: 'ffx-smoke' });
    const size = 140 + Math.random() * 180;
    p.style.left = `${Math.random() * 100}%`;
    p.style.width = p.style.height = `${size}px`;
    p.style.setProperty('--dx', `${Math.round((Math.random() - 0.5) * 160)}px`);
    p.style.setProperty('--rot', `${Math.round((Math.random() - 0.5) * 120)}deg`);
    p.style.animationDuration = `${5 + Math.random() * 3}s`;
    p.addEventListener('animationend', () => p.remove());
    scene.append(p);
  };

  function start(name: Pattern) {
    stop();
    current = name;
    level = 0;
    const f = info(name);
    document.body.classList.add('ffx-on', `ffx-${f.severity}`, `ffx-${name}`);
    bSev.textContent = f.severity === 'critical' ? 'CRITICAL' : 'CAUTION';
    bName.textContent = `${f.code} · ${f.label}`;
    bStep.textContent = '';
    scene.replaceChildren();

    switch (name) {
      case 'sawtooth':
        // one lurch per tooth of the trace
        every(1400, 1900, () => pulse('ffx-thump', 450));
        break;
      case 'flatline':
        scene.append(el('div', { class: 'ffx-static' }));
        every(1200, 3200, () => pulse('ffx-glitch', 260));
        break;
      case 'oscillation': {
        // the sway is a CSS animation (.ffx-oscillation .console); here we only
        // widen it as the resonance grows, a few times a second
        let shown = '';
        const widen = () => {
          const amp = Math.min(1, traceFault.amp / 0.46);
          const px = (Math.round((2 + amp * 9 * (1 + level * 0.25)) * 2) / 2).toFixed(1);
          if (px !== shown) { shown = px; consoleEl()?.style.setProperty('--sway', px); }
          timer = window.setTimeout(widen, 300);
        };
        widen();
        break;
      }
      case 'drift':
        // the list itself is a CSS animation (.ffx-drift .console)
        break;
      case 'overheat': {
        scene.append(el('div', { class: 'ffx-haze' }));
        // 0 at 120°, 1 at 190° and above; stepped so the glow only repaints when it changes
        let shown = '';
        const heat = () => {
          const k = (Math.round(Math.max(0, Math.min(1, (core.temp - 120) / 70)) * 10) / 10).toFixed(1);
          if (k !== shown) { shown = k; layer.style.setProperty('--heat', k); }
          timer = window.setTimeout(heat, 400);
        };
        heat();
        break;
      }
      case 'radiation':
        scene.append(el('div', { class: 'ffx-grain' }));
        // Geiger counter: clicks in bursts, faster with every mistake
        every(60, 420, () => { if (Math.random() < 0.7 + level * 0.1) sfx.geiger(); });
        break;
      case 'fuel':
        fuelTargets().forEach((t) => t.classList.add('ffx-target'));
        scene.append(el('div', { class: 'ffx-fumes' }));
        // smoke puffs drift up from below the console, thicker with every mistake
        every(500, 1300, () => {
          const n = 1 + (Math.random() < 0.25 * level ? 1 : 0);
          for (let i = 0; i < n; i++) puff();
        });
        break;
      case 'collision': {
        const beam = el('div', { class: 'ffx-beacon' });
        scene.append(beam);
        // the sweep turns around the beacon bulb; follow it as the console moves or resizes
        const aim = () => {
          if (current !== 'collision') return;
          const b = document.querySelector('.beacon-bulb .beacon-dome')?.getBoundingClientRect();
          if (b && b.width) {
            beam.style.setProperty('--bx', `${Math.round(b.left + b.width / 2)}px`);
            beam.style.setProperty('--by', `${Math.round(b.top + b.height / 2)}px`);
          }
          window.setTimeout(aim, 250);
        };
        aim();
        // proximity beeper: the closer the contact, the faster it beeps
        const beep = () => {
          if (current !== 'collision') return;
          const r = radarThreat.active ? Math.max(0.05, radarThreat.range) : 1;
          if (radarThreat.active && radarThreat.label !== 'EVADING') sfx.ping(1400 - r * 500);
          timer = window.setTimeout(beep, 180 + r * 900);
        };
        timer = window.setTimeout(beep, 400);
        break;
      }
    }
  }

  function stop() {
    if (!current) return;
    document.body.classList.remove('ffx-on', 'ffx-caution', 'ffx-critical', 'ffx-escalated', `ffx-${current}`);
    window.clearTimeout(timer);
    clearMotion();
    document.querySelectorAll('.ffx-target').forEach((t) => t.classList.remove('ffx-target'));
    scene.replaceChildren();
    current = null;
  }

  bus.on((e) => {
    if (e.type === 'fault-started') start(e.source as Pattern);
    else if (e.type === 'fault-ended' && e.source === current) stop();
    else if (e.type === 'fault-escalated' && e.source === current) {
      level = Number(e.value);
      document.body.classList.toggle('ffx-escalated', level >= 3);
      pulse('ffx-jolt', 380);   // every mistake lands with a jolt
    } else if (e.type === 'status' && current) {
      bStep.textContent = e.value ? String(e.value) : '';
    }
  });
}
