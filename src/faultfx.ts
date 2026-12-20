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

  /* One-shot lurches. The console only moves (transform, on the compositor);
     the light change is a flash overlay fading in and out. Filtering or
     clipping the whole console here repainted all of it on every pulse. */
  const flash = el('div', { class: 'ffx-flash' });
  layer.append(flash);
  const PULSES = {
    thump: {
      ms: 450, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)',
      move: [
        { transform: 'none' },
        { transform: 'translateY(3px) scale(0.996)', offset: 0.18 },
        { transform: 'translateY(-1px) scale(1.001)', offset: 0.6 },
        { transform: 'none' },
      ],
      flash: { background: '#000', peak: 0.15, at: 0.18 },
    },
    jolt: {
      ms: 380, easing: 'cubic-bezier(0.3, 0.6, 0.4, 1)',
      move: [
        { transform: 'none' },
        { transform: 'translate(5px, -1px) rotate(0.2deg)', offset: 0.2 },
        { transform: 'translate(-4px, 1px) rotate(-0.12deg)', offset: 0.45 },
        { transform: 'translate(2px, 0)', offset: 0.7 },
        { transform: 'none' },
      ],
      flash: { background: '#fff', peak: 0.12, at: 0.2 },
    },
    glitch: {
      ms: 260, easing: 'steps(2)',
      move: [
        { transform: 'translateX(-6px) skewX(1.5deg)' },
        { transform: 'translateX(5px)' },
        { transform: 'none' },
      ],
      flash: { background: 'linear-gradient(180deg, transparent 10%, rgba(60, 255, 220, 0.16) 10% 45%, transparent 45% 52%, rgba(255, 60, 200, 0.14) 52% 88%, transparent 88%)', peak: 1, at: 0 },
    },
  } satisfies Record<string, { ms: number; easing: string; move: Keyframe[]; flash: { background: string; peak: number; at: number } }>;
  const pulse = (kind: keyof typeof PULSES) => {
    const c = consoleEl();
    if (!c || reduceMotion.matches) return;
    const p = PULSES[kind];
    c.animate(p.move, { duration: p.ms, easing: p.easing });
    flash.style.background = p.flash.background;
    flash.animate(
      [{ opacity: p.flash.at ? 0 : p.flash.peak }, { opacity: p.flash.peak, offset: p.flash.at || 0.01 }, { opacity: 0 }],
      { duration: p.ms, easing: kind === 'glitch' ? 'steps(2)' : 'ease-out' },
    );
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
        every(1400, 1900, () => pulse('thump'));
        break;
      case 'flatline':
        scene.append(el('div', { class: 'ffx-static' }));
        every(1200, 3200, () => pulse('glitch'));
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
      pulse('jolt');   // every mistake lands with a jolt
    } else if (e.type === 'status' && current) {
      bStep.textContent = e.value ? String(e.value) : '';
    }
  });
}
