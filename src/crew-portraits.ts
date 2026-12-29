/**
 * Crew portraits: painted busts (src/assets/crew) shown in a riveted brass
 * frame. Returned as inline SVG (viewBox 200 × 200) so every place that
 * shows a portrait (CREW drawer, radio, manual) sizes it the same way.
 * Each portrait gets its own id prefix so several can share a page.
 */
import type { CrewId } from './crew';
import okaforImg from './assets/crew/okafor.jpg';
import holtImg from './assets/crew/holt.jpg';
import riosImg from './assets/crew/rios.jpg';

const IMAGES: Record<CrewId, string> = { okafor: okaforImg, holt: holtImg, rios: riosImg };
const ALT: Record<CrewId, string> = { okafor: 'Operator Imani Okafor', holt: 'Captain Bram Holt', rios: 'Chief Sefa Ríos' };

/**
 * The portrait in its brass frame; `bare` gives just the picture, edge to edge,
 * for round crops like the radio's face (no square frame peeking inside the circle).
 */
export function portraitSvg(id: CrewId, cls = '', bare = false): string {
  if (bare) return `<svg viewBox="0 0 200 200" class="${cls}" role="img" aria-label="${ALT[id]}"><image href="${IMAGES[id]}" x="0" y="0" width="200" height="200" preserveAspectRatio="xMidYMid slice"/></svg>`;
  const p = `pt-${id}-${Math.random().toString(36).slice(2, 7)}`;
  return `<svg viewBox="0 0 200 200" class="${cls}" role="img" aria-label="${ALT[id]}">
    <defs>
      <linearGradient id="${p}-brass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f6dc93"/><stop offset="0.5" stop-color="#b8862e"/><stop offset="1" stop-color="#5e3f10"/></linearGradient>
      <clipPath id="${p}-clip"><rect x="10" y="10" width="180" height="180" rx="12"/></clipPath>
      <radialGradient id="${p}-vig" cx="50%" cy="45%" r="72%"><stop offset="0.65" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.35"/></radialGradient>
    </defs>
    <rect x="2" y="2" width="196" height="196" rx="18" fill="url(#${p}-brass)" stroke="#3b2a0c" stroke-width="3"/>
    <g clip-path="url(#${p}-clip)">
      <rect x="10" y="10" width="180" height="180" fill="#cfc6b8"/>
      <image href="${IMAGES[id]}" x="10" y="10" width="180" height="180" preserveAspectRatio="xMidYMid slice"/>
      <rect x="10" y="10" width="180" height="180" fill="url(#${p}-vig)"/>
    </g>
    <rect x="10" y="10" width="180" height="180" rx="12" fill="none" stroke="#3b2a0c" stroke-width="2.5"/>
    ${[[10, 10], [190, 10], [10, 190], [190, 190]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="5" fill="url(#${p}-brass)" stroke="#3b2a0c" stroke-width="1.2"/>`).join('')}
  </svg>`;
}
