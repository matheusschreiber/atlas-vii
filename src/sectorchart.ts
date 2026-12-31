/**
 * The sector chart: every planet tinted with the regime it supports, the
 * lanes (rival space dashed in the rival's colour), the fleets where they are
 * and where they are heading, and the ATLAS-VII. Used by the NAV drawer and,
 * small and still, by the campaign's ending screen.
 */
import { adriftState, campaign, detourState, routeOptions, dockedAt, laneRival, moverSpot, shipPosition } from './campaign';
import { driftTrack } from './adrift';
import {
  CH, CW, FLEET, LANES, PLANETS, REGIMES, along, laneBetween, laneCurve, lenText, neighbours, qPath, regime, seeded, split,
  isPatrol, type Planet, type PlanetId,
} from './sector';

function glyph(w: Planet, i: number): string {
  const { x, y } = w;
  switch (w.kind) {
    case 'yard': return `<g class="nv-g"><rect x="${x - 9}" y="${y - 9}" width="18" height="18" rx="2" class="nv-metal"/><path d="M${x - 15} ${y}h30M${x} ${y - 15}v30" class="nv-line"/></g>`;
    case 'station': return `<g class="nv-g"><circle cx="${x}" cy="${y}" r="13" class="nv-ring"/><circle cx="${x}" cy="${y}" r="5" class="nv-metal"/><path d="M${x - 13} ${y}h26" class="nv-line"/></g>`;
    case 'belt': {
      const r = seeded(i * 97 + 5);
      let s = '<g class="nv-g">';
      for (let k = 0; k < 26; k++) {
        const a = r() * Math.PI * 2, d = 6 + r() * 22;
        s += `<circle cx="${(x + Math.cos(a) * d * 1.5).toFixed(1)}" cy="${(y + Math.sin(a) * d * 0.6).toFixed(1)}" r="${(0.8 + r() * 2.2).toFixed(1)}" class="nv-rock"/>`;
      }
      return s + '</g>';
    }
    case 'giant': return `<g class="nv-g"><ellipse cx="${x}" cy="${y}" rx="34" ry="8" class="nv-ring back"/><circle cx="${x}" cy="${y}" r="20" fill="url(#nvGiant)"/><path d="M${x - 19} ${y - 5}h38M${x - 20} ${y + 3}h40M${x - 16} ${y + 10}h32" class="nv-band"/><path d="M${x - 34} ${y} a34 8 0 0 0 68 0" class="nv-ring"/></g>`;
    case 'relay': return `<g class="nv-g"><path d="M${x} ${y - 14}L${x + 9} ${y}L${x} ${y + 14}L${x - 9} ${y}Z" class="nv-metal"/><path d="M${x} ${y - 14}v-10" class="nv-line"/><circle cx="${x}" cy="${y - 26}" r="2.5" class="nv-blink"/></g>`;
    case 'nebula': return `<g class="nv-g"><ellipse cx="${x}" cy="${y}" rx="48" ry="28" fill="url(#nvNebula)"/><ellipse cx="${x + 14}" cy="${y - 7}" rx="26" ry="15" fill="url(#nvNebula)"/><circle cx="${x}" cy="${y}" r="3" class="nv-metal"/></g>`;
    case 'outpost': return `<g class="nv-g"><circle cx="${x}" cy="${y}" r="14" fill="url(#nvMoon)"/><path d="M${x - 7} ${y + 2}a4 4 0 0 1 8 0zM${x + 1} ${y + 5}a3 3 0 0 1 6 0z" class="nv-dome"/></g>`;
    case 'planet': return `<g class="nv-g"><circle cx="${x}" cy="${y}" r="17" fill="url(#nvPl-${w.id})"/><circle cx="${x}" cy="${y}" r="22" class="nv-halo"/></g>`;
    case 'fortress': return `<g class="nv-g"><circle cx="${x}" cy="${y}" r="15" fill="url(#nvMoon)"/><path d="M${x - 22} ${y - 9}l8 3M${x + 22} ${y - 9}l-8 3M${x - 22} ${y + 9}l8 -3M${x + 22} ${y + 9}l-8 -3" class="nv-line"/><rect x="${x - 5}" y="${y - 5}" width="10" height="10" class="nv-metal"/></g>`;
    case 'foundry': return `<g class="nv-g"><circle cx="${x}" cy="${y}" r="16" fill="url(#nvFoundry)"/><path d="M${x - 6} ${y - 3}v-12M${x + 2} ${y - 3}v-15" class="nv-smoke"/></g>`;
  }
}

/** The owner's ring round a planet; flickering between colours while it is contested. */
function ownerRing(p: Planet): string {
  const ps = campaign.planet(p.id);
  const col = ps.owner ? regime(ps.owner).color : '#8b9198';
  const pressers = campaign.fleet().filter((m) => m.at === p.id && !m.aside && !isPatrol(m.id) && m.regime !== ps.owner);
  const r = p.kind === 'nebula' ? 34 : p.kind === 'giant' ? 28 : p.kind === 'belt' ? 30 : 25;
  const dash = ps.owner ? '' : ' stroke-dasharray="3 4"';
  let s = `<circle cx="${p.x}" cy="${p.y}" r="${r}" class="nv-own" stroke="${col}"${dash}>`;
  if (pressers.length) s += `<animate attributeName="stroke" values="${col};${regime(pressers[0].regime).color};${col}" dur="1.1s" repeatCount="indefinite"/>`;
  s += '</circle>';
  // loyalty as an arc just outside the ring
  const L = Math.max(0, Math.min(100, ps.loyalty));
  const R = r + 4, circ = 2 * Math.PI * R;
  s += `<circle cx="${p.x}" cy="${p.y}" r="${R}" class="nv-loy" stroke="${col}" stroke-dasharray="${((L / 100) * circ).toFixed(1)} ${circ.toFixed(1)}" transform="rotate(-90 ${p.x} ${p.y})"/>`;
  if (REGIMES.some((g) => g.capital === p.id) && ps.owner === REGIMES.find((g) => g.capital === p.id)!.id) {
    s += `<path d="M${p.x} ${p.y - r - 14}l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z" fill="${col}" class="nv-cap"/>`;
  }
  return s;
}

/** How far the drawn space runs on past the sector's edges. */
export const OPEN_SPACE = 1000;
/** Grown about its own middle as the chart is zoomed far out (nav.ts sets --nvp), so it stays readable. */
const grow = (x: number, y: number) => `style="transform: translate(${x}px, ${y}px) scale(var(--nvp, 1)) translate(${-x}px, ${-y}px)"`;

/** Ships are small, so they grow faster than the planets do (--nvs). */
const SHIP_GROW = 'style="transform: scale(var(--nvs, 1))"';

export interface ChartOpts { interactive?: boolean; hover?: PlanetId | null }

export function chartSvg(o: ChartOpts = {}): string {
  const r = seeded(1234);
  let stars = '';
  for (let k = 0; k < 560; k++) {
    const big = r() < 0.08;
    stars += `<circle cx="${(r() * CW).toFixed(1)}" cy="${(r() * CH).toFixed(1)}" r="${big ? (1 + r()).toFixed(1) : (0.3 + r() * 0.7).toFixed(1)}" opacity="${(0.25 + r() * 0.6).toFixed(2)}" class="nv-star${big ? ' big' : ''}"/>`;
  }
  let grid = '';
  // the grid runs on past the sector's edge, into the open space around it
  const M = OPEN_SPACE;
  for (let x = -M; x < CW + M; x += 50) if (x) grid += `<path d="M${x} ${-M}V${CH + M}" class="nv-grid${x % 250 ? '' : ' major'}${x < 0 || x > CW ? ' out' : ''}"/>`;
  for (let y = -M; y < CH + M; y += 50) if (y) grid += `<path d="M${-M} ${y}H${CW + M}" class="nv-grid${y % 250 ? '' : ' major'}${y < 0 || y > CH ? ' out' : ''}"/>`;
  // a few faint stars out there too
  const r2 = seeded(777);
  for (let k = 0; k < 260; k++) {
    const x = -M + r2() * (CW + 2 * M), y = -M + r2() * (CH + 2 * M);
    if (x > 0 && x < CW && y > 0 && y < CH) continue;
    stars += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(0.3 + r2() * 0.6).toFixed(1)}" opacity="${(0.15 + r2() * 0.4).toFixed(2)}" class="nv-star"/>`;
  }

  // territory: a soft glow in the owner's colour under every held planet
  let territory = '';
  for (const p of PLANETS) {
    const owner = campaign.planet(p.id).owner;
    if (owner) territory += `<circle cx="${p.x}" cy="${p.y}" r="${60 + p.size * 12}" fill="url(#nvT-${owner})"/>`;
  }

  const pos = shipPosition();
  const lost = adriftState();   // out of fuel: off her lane
  const detour = detourState();   // off it under power, to or from a rescue
  const docked = dockedAt();
  const course = campaign.ship().course;
  const choices = new Set<PlanetId>(docked ? neighbours(docked) : routeOptions().map((r) => r.to));

  let lanes = '';
  for (const l of LANES) {
    const c = laneCurve(l.a, l.b);
    const rival = laneRival(l.a, l.b);
    const oa = campaign.planet(l.a).owner, ob = campaign.planet(l.b).owner;
    const mine = (pos.from === l.a && pos.to === l.b) || (pos.from === l.b && pos.to === l.a);
    const plotted = docked && course && ((l.a === docked && l.b === course) || (l.b === docked && l.a === course));
    const option = docked && (l.a === docked || l.b === docked);
    const tint = rival ? regime(rival).color : oa && oa === ob ? regime(oa).color : '';
    const cls = `nv-lane${rival ? ' rival' : ''}${option ? ' option' : ''}${plotted ? ' plotted' : ''}`;
    lanes += `<path d="${qPath(c)}" class="${cls}"${tint ? ` style="--lc:${tint}"` : ''}/>`;
    if (mine && !pos.at) {
      // measured from where she sailed from (a lane's curve runs one fixed way, whichever way she flies it)
      const t = Math.max(0, Math.min(1, pos.progress / pos.len));
      const [a, b] = split(laneCurve(pos.from!, pos.to!), t);
      if (detour?.leg !== 'hold') lanes += `<path d="${qPath(a)}" class="nv-route done"/>${lost ? '' : `<path d="${qPath(b)}" class="nv-route ahead next"/>`}`;
    }
    // watches on every lane; bright on the ones you could take from here
    const mid = along(c, 0.5);
    lanes += `<text x="${mid.x.toFixed(1)}" y="${(mid.y - 5).toFixed(1)}" text-anchor="middle" class="nv-lane-len${option || mine ? '' : ' dim'}">${lenText(l.len)}w</text>`;
  }

  if (lost) lanes += `<path d="${driftTrack(lost.drift)}" class="nv-drift"/><path d="M${lost.drift.x - 5} ${lost.drift.y - 5}l10 10m0 -10l-10 10" class="nv-drift-x"/><text x="${lost.drift.x.toFixed(1)}" y="${(lost.drift.y - 10).toFixed(1)}" text-anchor="middle" class="nv-drift-t">FUEL OUT</text>`;

  // the way she is flying off her lane, and the way a ship is coming to help her
  const helper = lost?.helper ? campaign.fleet().find((m) => m.id === lost.helper!.id) : null;
  const seg = (a: { x: number; y: number }, b: { x: number; y: number }, cls: string) => `<path d="M${a.x.toFixed(1)} ${a.y.toFixed(1)}L${b.x.toFixed(1)} ${b.y.toFixed(1)}" class="nv-rescue ${cls}"/>`;
  if (detour) lanes += seg(detour, detour.goal, detour.leg);
  if (helper && lost) lanes += seg(moverSpot(helper), lost, 'help');

  // fleets: their lanes, where they are heading, and who they are pressing
  let fleets = '';
  const atPlanet = new Map<PlanetId, number>();
  for (const m of campaign.fleet()) {
    const rg = regime(m.regime);
    let x: number, y: number, ang = 0, title: string;
    let tag = '';
    if (m.drift || m.aside) {
      ({ x, y, ang } = moverSpot(m));
      const helping = m === helper;
      title = `${shipName(m.id)} · ${rg.short} · ${m.drift ? 'out of fuel, calling for help' : helping ? 'coming to help' : 'heading back'}`;
      if (m.drift) tag = `<circle r="9" class="nv-sos-ring"><animate attributeName="r" values="11;28" dur="1.4s" repeatCount="indefinite"/><animate attributeName="opacity" values="1;0" dur="1.4s" repeatCount="indefinite"/></circle><text y="-17" text-anchor="middle" class="nv-sos-t">SOS · ${shipName(m.id)}</text>`;
      else if (helping) tag = `<text y="27" text-anchor="middle" class="nv-help-t">${shipName(m.id)} · COMING TO HELP</text>`;
    } else if (m.at) {
      const k = atPlanet.get(m.at) ?? 0;
      atPlanet.set(m.at, k + 1);
      const P = PLANETS.find((p) => p.id === m.at)!;
      const a = -2.2 + k * 0.9;
      x = P.x + Math.cos(a) * 36; y = P.y + Math.sin(a) * 36;
      ang = (a * 180) / Math.PI + 180;
      const own = isPatrol(m.id) || campaign.planet(m.at).owner === m.regime;   // a patrol only calls there
      title = own ? `${shipName(m.id)} · ${rg.short} · in port at ${P.name}` : `${shipName(m.id)} · ${rg.short} · pressing ${P.name} (loyalty ${Math.round(campaign.planet(m.at).loyalty)} %)`;
      if (!own) fleets += `<text x="${x.toFixed(1)}" y="${(y - 14).toFixed(1)}" text-anchor="middle" class="nv-taking" style="fill:${rg.color}">TAKING</text>`;
    } else {
      const lane = laneBetween(m.from!, m.to!)!;
      const c = laneCurve(m.from!, m.to!);
      const at = along(c, Math.min(1, m.progress / lane.len));
      x = at.x; y = at.y; ang = at.ang;
      const ahead = split(c, Math.min(1, m.progress / lane.len))[1];
      fleets += `<path d="${qPath(ahead)}" class="nv-fleet-path" style="stroke:${rg.color}"/>`;
      title = `${shipName(m.id)} · ${rg.short} · bound for ${PLANETS.find((p) => p.id === m.to)!.name}`;
    }
    fleets += `<g class="nv-fleet${m.drift ? ' sos' : ''}" data-ship="${m.id}" data-x="${x.toFixed(1)}" data-y="${y.toFixed(1)}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})"><g ${SHIP_GROW}><circle r="15" class="nv-hit"/>${o.interactive ? '' : `<title>${title}</title>`}<path d="M12 0L-8 -8L-4 0L-8 8Z" transform="rotate(${ang.toFixed(1)})" style="fill:${rg.color}"/>${tag}</g></g>`;
  }

  // the ATLAS-VII
  let ship = '';
  {
    let x: number, y: number, ang = 0;
    if (pos.at) {
      const P = PLANETS.find((p) => p.id === pos.at)!;
      x = P.x + 30; y = P.y + 22; ang = -30;
    } else if (lost) {
      ({ x, y, ang } = lost);
    } else if (detour) {
      ({ x, y, ang } = detour);
    } else {
      const at = along(laneCurve(pos.from!, pos.to!), Math.min(1, pos.progress / pos.len));
      x = at.x; y = at.y; ang = at.ang;
    }
    ship = `<g class="nv-ship${lost ? ' lost' : ''}" data-ship="atlas" data-x="${x.toFixed(1)}" data-y="${y.toFixed(1)}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})">
      <g ${SHIP_GROW}><circle r="18" class="nv-hit"/>
      <circle r="10" class="nv-pulse"><animate attributeName="r" values="11;30" dur="2s" repeatCount="indefinite"/><animate attributeName="opacity" values="0.9;0" dur="2s" repeatCount="indefinite"/></circle>
      <path d="M14 0L-9.5 -9.5L-5 0L-9.5 9.5Z" transform="rotate(${ang.toFixed(1)})" class="nv-shipmark"/>
      <text ${pos.at ? 'x="19" y="3"' : 'y="-18" text-anchor="middle"'} class="nv-here">ATLAS-VII${lost ? ' · ADRIFT' : ''}</text></g>
    </g>`;
  }

  let pins = '';
  PLANETS.forEach((p, k) => {
    const ps = campaign.planet(p.id);
    const below = p.y < CH - 80 && p.id !== 'kestrel';   // Atlas Yards is just under Kestrel
    const ly = below ? p.y + 46 : p.y - 46;
    const cls = `nv-pin${choices.has(p.id) ? ' choice' : ''}${course === p.id ? ' plotted' : ''}${docked === p.id ? ' docked' : ''}${o.hover === p.id ? ' hover' : ''}`;
    pins += `<g class="${cls}" data-id="${p.id}" ${grow(p.x, p.y)}${o.interactive ? ' tabindex="0"' : ''}>
      <circle cx="${p.x}" cy="${p.y}" r="40" class="nv-hit"/>
      ${ownerRing(p)}
      ${glyph(p, k)}
      <text x="${p.x}" y="${ly}" text-anchor="middle" class="nv-name${below ? ' below' : ''}">${p.name}</text>
      <text x="${p.x}" y="${ly + 14}" text-anchor="middle" class="nv-kind" style="fill:${ps.owner ? regime(ps.owner).color : '#8b9198'}">${ps.owner ? regime(ps.owner).short : 'INDEPENDENT'} · ${Math.round(ps.loyalty)}%</text>
    </g>`;
  });

  const tints = PLANETS.filter((p) => p.tint).map((p) => `<radialGradient id="nvPl-${p.id}" cx="35%" cy="30%" r="75%"><stop offset="0" stop-color="${p.tint![0]}"/><stop offset="0.55" stop-color="${p.tint![1]}"/><stop offset="1" stop-color="${p.tint![2]}"/></radialGradient>`).join('');
  const terr = REGIMES.map((g) => `<radialGradient id="nvT-${g.id}"><stop offset="0" stop-color="${g.color}" stop-opacity="0.22"/><stop offset="0.7" stop-color="${g.color}" stop-opacity="0.07"/><stop offset="1" stop-color="${g.color}" stop-opacity="0"/></radialGradient>`).join('');

  return `<svg viewBox="0 0 ${CW} ${CH}" class="nv-svg" role="img" aria-label="Chart of the Corvane Sector">
    <defs>
      <radialGradient id="nvGiant" cx="35%" cy="30%" r="75%"><stop offset="0" stop-color="#f3d39a"/><stop offset="0.55" stop-color="#c0814a"/><stop offset="1" stop-color="#5a3420"/></radialGradient>
      <radialGradient id="nvMoon" cx="35%" cy="30%" r="75%"><stop offset="0" stop-color="#e8eef2"/><stop offset="0.6" stop-color="#8b98a2"/><stop offset="1" stop-color="#2d3640"/></radialGradient>
      <radialGradient id="nvFoundry" cx="35%" cy="30%" r="75%"><stop offset="0" stop-color="#f0b27a"/><stop offset="0.55" stop-color="#8a5a3a"/><stop offset="1" stop-color="#2a1a12"/></radialGradient>
      <radialGradient id="nvNebula"><stop offset="0" stop-color="#b65fd0" stop-opacity="0.45"/><stop offset="0.6" stop-color="#5a3c9a" stop-opacity="0.18"/><stop offset="1" stop-color="#2a1d55" stop-opacity="0"/></radialGradient>
      ${tints}${terr}
    </defs>
    <rect x="${-M}" y="${-M}" width="${CW + 2 * M}" height="${CH + 2 * M}" class="nv-bg out"/>
    <rect width="${CW}" height="${CH}" class="nv-bg"/>
    <rect width="${CW}" height="${CH}" class="nv-edge"/>
    ${grid}${stars}${territory}
    ${lanes}
    ${pins}
    ${fleets}
    ${ship}
  </svg>`;
}

const shipName = (id: string) => FLEET.find((f) => f.id === id)?.name ?? id.toUpperCase();
