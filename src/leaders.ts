/**
 * Leader portraits for the four regimes: painted busts (src/assets/leaders),
 * as inline SVG (viewBox 200 × 200) so the NAV chart, the radio and the ending
 * screen size them alike. `bare` drops the frame, for round crops like the
 * radio's face.
 */
import { regime, type RegimeId } from './sector';
import directorateImg from './assets/leaders/directorate.jpg';
import juntaImg from './assets/leaders/junta.jpg';
import synodImg from './assets/leaders/synod.jpg';
import cartelImg from './assets/leaders/cartel.jpg';

const IMAGES: Record<RegimeId, string> = { directorate: directorateImg, junta: juntaImg, synod: synodImg, cartel: cartelImg };

export function leaderSvg(id: RegimeId, cls = '', bare = false): string {
  const r = regime(id);
  if (bare) return `<svg viewBox="0 0 200 200" class="${cls}" role="img" aria-label="${r.leader}"><image href="${IMAGES[id]}" x="0" y="0" width="200" height="200" preserveAspectRatio="xMidYMid slice"/></svg>`;
  const p = `ld-${id}-${Math.random().toString(36).slice(2, 7)}`;
  return `<svg viewBox="0 0 200 200" class="${cls}" role="img" aria-label="${r.leader}">
    <defs>
      <clipPath id="${p}-c"><rect x="8" y="8" width="184" height="184" rx="8"/></clipPath>
      <radialGradient id="${p}-vig" cx="50%" cy="45%" r="72%"><stop offset="0.65" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.35"/></radialGradient>
    </defs>
    <rect x="1" y="1" width="198" height="198" rx="12" fill="#151515" stroke="${r.color}" stroke-width="2"/>
    <g clip-path="url(#${p}-c)">
      <rect x="8" y="8" width="184" height="184" fill="${r.color}"/>
      <image href="${IMAGES[id]}" x="8" y="8" width="184" height="184" preserveAspectRatio="xMidYMid slice"/>
      <rect x="8" y="8" width="184" height="184" fill="url(#${p}-vig)"/>
    </g>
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
