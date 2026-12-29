/**
 * Line icons for the NAV drawer: one per trade good (with its colour) and one
 * per section of the port card. 24 × 24, drawn in currentColor, so CSS sets
 * the colour.
 */
import type { GoodId } from './sector';

const svg = (body: string, cls = '') =>
  `<svg viewBox="0 0 24 24" class="ico ${cls}" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

/** One per flight phase, for the FLIGHT MODE buttons. */
export const FLIGHT_ICONS: Record<string, string> = {
  LAUNCH: svg('<path d="M12 16.5V4M7 9l5-5 5 5M5 20.5h14"/>'),
  ORBIT: svg('<circle cx="12" cy="12" r="3.6"/><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(-30 12 12)"/>'),
  CRUISE: svg('<path d="M3 12h17M14 6l6 6-6 6M3 7h5M3 17h5"/>'),
  REENTRY: svg('<path d="M12 2.5v11M7.5 9l4.5 4.5L16.5 9M3 20.5c5-4.5 13-4.5 18 0"/>'),
  LANDING: svg('<path d="M12 3.5V16M7 11l5 5 5-5M5 20.5h14"/>'),
};

/** For the keys on the takeoff and landing panel. */
export const KEY_ICONS = {
  crew: svg('<circle cx="12" cy="8" r="3.8"/><path d="M4.5 20.5c.6-4.400 3.600-6.500 7.500-6.500s6.900 2.100 7.500 6.500"/>'),
  stop: svg('<path d="M6.500 6.500l11 11M17.500 6.500l-11 11"/>'),
};

/** Where the REPAIRS drawer can work: the hull, a crew member's station, or the fuel still. */
export const WORK_ICONS = {
  atlas: svg('<path d="M12 2.800c3 2.600 4.300 6 4.300 9.700v4.700H7.700v-4.700c0-3.700 1.300-7.100 4.300-9.700z"/><path d="M7.700 12.500L4 16.500v3l3.700-2.300M16.300 12.500l3.700 4v3l-3.700-2.300M10.300 20.800h3.400"/><circle cx="12" cy="10" r="1.700"/>'),
  okafor: svg('<circle cx="12" cy="5.800" r="2.800"/><path d="M12 8.600V16M6 20.500c0-2.700 2.300-4.500 6-4.500s6 1.800 6 4.500zM16.500 12.500h3"/>'),
  holt: svg('<path d="M12 3.500l2.500 5.300 5.800.7-4.300 4 1.200 5.700-5.200-2.900-5.200 2.900L8 13.500l-4.300-4 5.800-.7z"/>'),
  rios: svg('<path d="M4.500 9.500a8 8 0 0 0 10 10z"/><path d="M9.800 14.200l4.700-4.700M12.500 20.200V22M8.500 22h8"/><circle cx="15.300" cy="8.700" r="1.300"/><path d="M15 4.200a5 5 0 0 1 4.800 4.800"/>'),
  still: svg('<path d="M9.500 3.500h5M10.300 3.500v6l-5 8.300c-.8 1.400 0 2.700 1.600 2.700h10.200c1.600 0 2.400-1.300 1.600-2.700l-5-8.300v-6"/><path d="M7.800 15h8.400"/>'),
};

const GOOD_ICONS: Record<GoodId, string> = {
  ore: '<path d="M4 15 L7.5 7 L15 4.5 L20 10.5 L17.5 19 L9 20.5 Z"/><path d="M7.5 7 L12 12 L20 10.5 M12 12 L9 20.5"/>',
  water: '<path d="M12 3 C12 3 5.5 10.5 5.5 15 a6.5 6.5 0 0 0 13 0 C18.5 10.5 12 3 12 3Z"/><path d="M9 15.5a3 3 0 0 0 3 3"/>',
  fuel: '<path d="M6 6.5h8l4 4V21H6z"/><path d="M14 6.5V3h-4v3.5"/><path d="M12 11.5c-1.8 2-2.6 3.3-2.6 4.6a2.6 2.6 0 0 0 5.2 0c0-1.3-.8-2.6-2.6-4.6z"/>',
  food: '<path d="M12 21V7"/><path d="M12 8c-3 0-4-3-4-5 2 0 4 1 4 5zM12 8c3 0 4-3 4-5-2 0-4 1-4 5z"/><path d="M12 13c-3 0-4-2.5-4-4.5 2 0 4 1 4 4.5zM12 13c3 0 4-2.5 4-4.5-2 0-4 1-4 4.5z"/><path d="M12 18c-3 0-4-2.5-4-4.5 2 0 4 1 4 4.5zM12 18c3 0 4-2.5 4-4.5-2 0-4 1-4 4.5z"/>',
  machinery: '<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="6.5"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
  arms: '<path d="M9 21V10.5c0-3 1.4-6 3-7.5 1.6 1.5 3 4.5 3 7.5V21z"/><path d="M9 14.5h6M9 18h6"/>',
  medicine: '<rect x="4" y="6.5" width="16" height="13" rx="2"/><path d="M9 6.5V4h6v2.5"/><path d="M12 9.5v7M8.5 13h7"/>',
  luxuries: '<path d="M6.5 4h11l3.5 5-9 11.5L3 9z"/><path d="M3 9h18M8 9l4 11.5L16 9M9.5 4L8 9M14.5 4L16 9"/>',
};
export const GOOD_COLOR: Record<GoodId, string> = {
  ore: '#b7a58f', water: '#5fb7e8', fuel: '#ff9a3c', food: '#d9c35a',
  machinery: '#a9bccb', arms: '#d9735f', medicine: '#7fe0a6', luxuries: '#d29bff',
};
export const goodIcon = (id: GoodId, cls = '') => svg(GOOD_ICONS[id], cls);

const SECTION_ICONS = {
  market: '<path d="M3 9.5l2-5.5h14l2 5.5"/><path d="M3 9.5a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/><path d="M5 12.5V20h14v-7.5"/><path d="M10 20v-4.5h4V20"/>',
  hold: '<path d="M3 8l9-4 9 4v9l-9 4-9-4z"/><path d="M3 8l9 4 9-4M12 12v9"/><path d="M7.5 6l9 4"/>',
  flag: '<path d="M5 21V3.5"/><path d="M5 4h12.5l-3 4 3 4H5"/>',
  planet: '<circle cx="12" cy="12" r="6"/><ellipse cx="12" cy="12" rx="10.5" ry="3.5" transform="rotate(-20 12 12)"/>',
  lanes: '<circle cx="5.5" cy="18.5" r="2"/><circle cx="18.5" cy="5.5" r="2"/><path d="M7.5 18.5h5.5a3 3 0 0 0 0-6h-2a3 3 0 0 1 0-6h5.5"/>',
  dispatches: '<path d="M12 12.5V21"/><circle cx="12" cy="10.5" r="2"/><path d="M8 6.5a5.5 5.5 0 0 0 0 8M16 6.5a5.5 5.5 0 0 1 0 8M5 3.5a10 10 0 0 0 0 14M19 3.5a10 10 0 0 1 0 14"/>',
  course: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2"/>',
  orders: '<rect x="3" y="5.5" width="18" height="13.5" rx="1"/><path d="M3 6.5l9 6.5 9-6.5"/>',
  upgrade: '<path d="M12 18V5M6.5 10.5L12 5l5.5 5.5"/><path d="M5 21h14"/>',
  aid: '<path d="M12 20s-7.5-4.5-7.5-10.2A4.2 4.2 0 0 1 12 7.2a4.2 4.2 0 0 1 7.5 2.6C19.5 15.5 12 20 12 20z"/>',
  force: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>',
  buy: '<path d="M12 4v12M7 11l5 5 5-5"/><path d="M5 20h14"/>',
  sell: '<path d="M12 20V8M7 13l5-5 5 5"/><path d="M5 4h14"/>',
  locate: '<circle cx="12" cy="12" r="7"/><path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4"/><path d="M14.6 12l-4.4-2.4.9 2.4-.9 2.4z" fill="currentColor"/>',
  fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/><path d="M4 4l5 5M20 4l-5 5M4 20l5-5M20 20l-5-5"/>',
  coin: '<circle cx="12" cy="12" r="8.5"/><path d="M14.8 9.2c-.6-.9-1.6-1.4-2.8-1.4-1.7 0-2.9.9-2.9 2.1 0 2.9 5.8 1.4 5.8 4.3 0 1.3-1.3 2.1-2.9 2.1-1.3 0-2.4-.6-2.9-1.5M12 6v1.8M12 16.3V18"/>',
} as const;
export type SectionIcon = keyof typeof SECTION_ICONS;
export const sectionIcon = (id: SectionIcon, cls = '') => svg(SECTION_ICONS[id], cls);
