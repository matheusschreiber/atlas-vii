/**
 * Leader portraits for the four regimes: flat, two-tone busts on a sunburst,
 * in the style of the regimes' own propaganda posters. Inline SVG, viewBox
 * 200 × 200, so the NAV chart, the radio and the ending screen size them
 * alike. `bare` drops the frame, for round crops like the radio's face.
 */
import { regime, type RegimeId } from './sector';

const BUSTS: Record<RegimeId, (c: string) => string> = {
  // the Director: severe bob, round glasses, high collar
  directorate: (c) => `
    <path d="M38 200 Q40 150 76 140 L124 140 Q160 150 162 200Z" fill="#2a2a30"/>
    <path d="M78 140 L100 176 L122 140 L116 132 L84 132Z" fill="${c}"/>
    <path d="M86 118 h28 v24 h-28z" fill="#d9b49a"/>
    <ellipse cx="100" cy="92" rx="29" ry="36" fill="#e6c2a6"/>
    <path d="M70 98 Q64 52 100 50 Q136 52 130 98 L126 104 Q126 70 100 66 Q76 68 74 104Z" fill="#1b1b1f"/>
    <circle cx="88" cy="94" r="8" fill="none" stroke="#111" stroke-width="2.5"/><circle cx="112" cy="94" r="8" fill="none" stroke="#111" stroke-width="2.5"/>
    <path d="M96 94 h8" stroke="#111" stroke-width="2"/>
    <path d="M92 114 h16" stroke="#8a4a3a" stroke-width="2.5" stroke-linecap="round"/>
    <circle cx="100" cy="160" r="6" fill="#f2d27a"/>`,
  // the Marshal: peaked cap, moustache, epaulettes
  junta: (c) => `
    <path d="M34 200 Q36 148 76 138 L124 138 Q164 148 166 200Z" fill="#3c4426"/>
    <path d="M36 158 h30 v10 h-32z M134 158 h30 l2 10 h-32z" fill="#e2c35a"/>
    <path d="M84 116 h32 v26 h-32z" fill="#b88b6a"/>
    <ellipse cx="100" cy="94" rx="31" ry="35" fill="#cf9f7c"/>
    <path d="M82 110 Q100 102 118 110 Q112 116 100 113 Q88 116 82 110Z" fill="#3a2a1e"/>
    <path d="M86 92 h10 M104 92 h10" stroke="#2a1d14" stroke-width="3" stroke-linecap="round"/>
    <path d="M62 74 Q100 40 138 74 L134 80 L66 80Z" fill="#4a5530"/>
    <path d="M60 80 h80 l-8 8 h-64z" fill="#1d2214"/>
    <circle cx="100" cy="62" r="7" fill="${c}" stroke="#e2c35a" stroke-width="2"/>
    <path d="M96 150 h8 v20 h-8z" fill="${c}"/>`,
  // the Hierarch: tall hood with a sun sigil, white robes
  synod: (c) => `
    <path d="M36 200 Q40 140 70 128 L130 128 Q160 140 164 200Z" fill="#efe8f6"/>
    <path d="M96 140 h8 v60 h-8z" fill="${c}"/>
    <path d="M60 120 Q56 40 100 22 Q144 40 140 120 Q128 132 100 134 Q72 132 60 120Z" fill="#f6f1fb"/>
    <ellipse cx="100" cy="98" rx="24" ry="30" fill="#d8b89e"/>
    <path d="M78 96 Q78 70 100 66 Q122 70 122 96 Q118 80 100 78 Q82 80 78 96Z" fill="#cdbfdc"/>
    <path d="M88 98 q5 -3 10 0 M102 98 q5 -3 10 0" stroke="#3a2a40" stroke-width="2.2" fill="none" stroke-linecap="round"/>
    <path d="M94 114 q6 3 12 0" stroke="#7a4f5a" stroke-width="2" fill="none" stroke-linecap="round"/>
    <circle cx="100" cy="46" r="9" fill="${c}"/>
    <path d="M100 30 v-6 M100 62 v6 M84 46 h-6 M116 46 h6 M89 35 l-4 -4 M111 35 l4 -4 M89 57 l-4 4 M111 57 l4 4" stroke="${c}" stroke-width="2.5" stroke-linecap="round"/>`,
  // the Chairwoman: swept hair, sharp lapels, a pearl
  cartel: (c) => `
    <path d="M36 200 Q38 150 76 140 L124 140 Q162 150 164 200Z" fill="#1d2a33"/>
    <path d="M78 140 L100 190 L122 140 L112 138 L100 168 L88 138Z" fill="#f2f2ee"/>
    <path d="M97 150 h6 v36 h-6z" fill="${c}"/>
    <path d="M86 116 h28 v26 h-28z" fill="#a8714f"/>
    <ellipse cx="100" cy="92" rx="28" ry="35" fill="#b9805c"/>
    <path d="M70 104 Q62 46 108 50 Q142 56 134 96 Q128 70 110 68 Q90 66 84 80 Q76 88 76 108Z" fill="#c9c5c0"/>
    <path d="M86 94 q5 -3 10 0 M104 94 q5 -3 10 0" stroke="#24160e" stroke-width="2.5" fill="none" stroke-linecap="round"/>
    <path d="M92 112 q8 4 16 -1" stroke="#6e2f2a" stroke-width="2.5" fill="none" stroke-linecap="round"/>
    <circle cx="128" cy="108" r="3.5" fill="#fff8e6"/>`,
};

export function leaderSvg(id: RegimeId, cls = '', bare = false): string {
  const r = regime(id);
  const p = `ld-${id}-${Math.random().toString(36).slice(2, 7)}`;
  let rays = '';
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    rays += `<path d="M100 96 L${(100 + Math.cos(a - 0.09) * 190).toFixed(1)} ${(96 + Math.sin(a - 0.09) * 190).toFixed(1)} L${(100 + Math.cos(a + 0.09) * 190).toFixed(1)} ${(96 + Math.sin(a + 0.09) * 190).toFixed(1)}Z"/>`;
  }
  const inner = `
    <rect width="200" height="200" fill="${r.color}"/>
    <g fill="rgba(0,0,0,0.18)">${rays}</g>
    <circle cx="100" cy="96" r="70" fill="rgba(255,255,255,0.12)"/>
    ${BUSTS[id](r.color)}`;
  if (bare) return `<svg viewBox="0 0 200 200" class="${cls}" role="img" aria-label="${r.leader}">${inner}</svg>`;
  return `<svg viewBox="0 0 200 200" class="${cls}" role="img" aria-label="${r.leader}">
    <defs><clipPath id="${p}-c"><rect x="8" y="8" width="184" height="184" rx="8"/></clipPath></defs>
    <rect x="1" y="1" width="198" height="198" rx="12" fill="#151515" stroke="${r.color}" stroke-width="2"/>
    <g clip-path="url(#${p}-c)">${inner}</g>
  </svg>`;
}

/** The regime's flag: a field in its colour with its emblem. Small, for the chart and cards. */
export function emblemSvg(id: RegimeId, cls = ''): string {
  const r = regime(id);
  const mark: Record<RegimeId, string> = {
    directorate: '<path d="M12 4 L19 12 L12 20 L5 12Z" fill="none" stroke="#fff3d6" stroke-width="2"/><circle cx="12" cy="12" r="2.4" fill="#fff3d6"/>',
    junta: '<path d="M5 17 L12 6 L19 17Z" fill="none" stroke="#f2f0d8" stroke-width="2"/><path d="M8 13h8" stroke="#f2f0d8" stroke-width="2"/>',
    synod: '<circle cx="12" cy="12" r="3.4" fill="#fbf6ff"/><path d="M12 4v3M12 17v3M4 12h3M17 12h3M6.5 6.5l2 2M15.5 15.5l2 2M6.5 17.5l2-2M15.5 8.5l2-2" stroke="#fbf6ff" stroke-width="1.6" stroke-linecap="round"/>',
    cartel: '<circle cx="12" cy="12" r="6.5" fill="none" stroke="#eafcff" stroke-width="2"/><path d="M12 7v10M9.5 9.5h4a1.6 1.6 0 0 1 0 3.2h-3a1.6 1.6 0 0 0 0 3.2h4" fill="none" stroke="#eafcff" stroke-width="1.5"/>',
  };
  return `<svg viewBox="0 0 24 24" class="${cls}" aria-hidden="true"><rect x="1" y="1" width="22" height="22" rx="3" fill="${r.color}" stroke="rgba(0,0,0,0.5)"/>${mark[id]}</svg>`;
}
