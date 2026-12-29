/**
 * Guidebook content. Pure data, so game situations can reference entries by
 * id (e.g. an alarm can call guidebook.open('core-overheat')).
 *
 * Inline markup supported in text fields:
 *   [MAIN]      → control chip (a button / lever / switch name)
 *   {CORE TEMP} → instrument chip (a gauge / display / LED name)
 *   *text*      → emphasis (red ink)
 *
 * NOTE: procedures here are a first draft to shape the book's layout. They will
 * be rewritten once the situation/consequence system is designed.
 */

export type Severity = 'advisory' | 'caution' | 'critical';

export type TracePattern =
  | 'nominal'
  | 'sawtooth'
  | 'flatline'
  | 'spikes'
  | 'growing-oscillation'
  | 'slow-drift'
  | 'stairs';

export type Figure =
  | { kind: 'trace'; pattern: TracePattern; caption: string }
  | { kind: 'gauge'; label: string; value: number; redline: number; caption: string; max?: number; below?: boolean /* red under the redline */ }
  | { kind: 'radar'; contacts: { angle: number; range: number; lit?: boolean; hostile?: boolean }[]; caption: string }
  | { kind: 'leds'; leds: { label: string; color: 'red' | 'amber' | 'green' | 'blue'; blink?: 'slow' | 'fast' }[]; caption: string }
  | { kind: 'horizon'; views: { label: string; pitch: number; bank: number }[]; caption: string }
  | { kind: 'receiver'; mhz: string; signal: number; caption: string }
  | { kind: 'orbit'; caption: string }
  | { kind: 'ranks'; caption: string }
  | { kind: 'crew'; caption: string }
  | { kind: 'grime'; caption: string };

export interface Entry {
  id: string;
  code: string;          // e.g. "II-9"
  title: string;
  severity?: Severity;
  heading?: string;      // over the symptoms, when "Symptoms" does not suit
  symptoms: string[];
  figure?: Figure;
  steps?: string[];
  /** Instead of `steps`, when an entry covers several procedures: each opens a page of its own after the first. */
  procedures?: { id: string; title: string; steps: string[]; never?: string }[];
  never?: string;        // "Do not" note
  note?: string;         // marginal note
}

export interface Glossary {
  name: string;
  kind: 'button' | 'switch' | 'lever' | 'knob' | 'key' | 'selector';
  text: string;
}

export interface Chapter {
  id: string;
  numeral: string;
  title: string;
  tab: string;           // short label on the index tab
  tint: string;          // tab color
  intro: string;
  entries?: Entry[];
  glossary?: Glossary[];
  pagePerEntry?: boolean; // start every entry on a fresh page
}

export const chapters: Chapter[] = [
  {
    id: 'instruments',
    numeral: 'I',
    title: 'Reading the Instruments',
    tab: 'GAUGES',
    pagePerEntry: true,
    tint: '#7c5a2a',
    intro:
      'Every needle on this console tells a story. Learn the *normal* posture of each instrument first: you cannot recognise trouble if you do not know what calm looks like.',
    entries: [
      {
        id: 'gauge-thrust',
        code: 'I-1',
        title: 'Thrust',
        symptoms: [
          'Follows the [MAIN] throttle with a short lag.',
          'Nominal band: *20 – 70 %*. Sustained readings past the red arc strain the core.',
        ],
        figure: { kind: 'gauge', label: 'THRUST', value: 48, redline: 85, caption: 'Fig. 1: Nominal cruise posture.' },
      },
      {
        id: 'gauge-horizon',
        code: 'I-2',
        title: 'Artificial Horizon',
        heading: 'Reading',
        symptoms: [
          'The amber wings on {HORIZON} are *your ship*. Blue above, brown below. The ladder counts degrees of nose up or down; the white pointer shows the bank on the ring.',
          'A slow sway of a few degrees is normal. A red *OFF* flag means the module has no power.',
          'She never holds her trim. Nose and wings *drift* slowly off level, then change direction. No lever setting stays right for long. In port she sits level.',
          'The *HORIZON* lamp in the STATUS module watches it for you: green is level, *amber* is off level, *red* is far off. On red a low two-note *alarm* sounds and a red light pulses round the {HORIZON} until you trim her; the *CREW WATCH* screen warns you too.',
          'Past about *15°* of nose or *24°* of bank she *strains*: the alarm doubles, the crew shout, and after *4 s* on shift the hull wears about *7 %* a minute. While a fault runs, the strain costs nothing.',
          'It works *off shift* too: the crew keeps her level. She goes back to your levers when your shift starts.',
          '[AUTOPILOT] holds her level for you, but burns more *fuel* (I-5). When you release it she goes back to where the levers point. Without fuel she tumbles, and no lever will stop it.',
          '*Safe mode* (Dev Controls tab) stops the drift. *MISALIGN HORIZON*, in the same tab, throws her off level for practice.',
        ],
        figure: {
          kind: 'horizon',
          views: [
            { label: 'MAIN 60', pitch: 12, bank: 0 },
            { label: 'RCS 60', pitch: -12, bank: 0 },
            { label: 'MIX 85', pitch: 0, bank: -21 },
            { label: 'AUX 70', pitch: 0, bank: 21 },
          ],
          caption: 'Fig. 1b: Nose up, nose down, banked left, banked right.',
        },
        steps: [
          'Push [MAIN] up to *raise the nose*. Push [RCS] up to *lower it*. They pull equally hard: with no drift, the nose is level when both read the *same*.',
          'Raise [MIX] above *50* to bank *left*. Below *50* she leans right.',
          'Raise [AUX] to bank *right*.',
          'With no drift, the wings are level at [MIX] *50* and [AUX] *0*. Every *2* points of [AUX] cancel *1* point of [MIX] above 50.',
          'Look back at {HORIZON} often. When the wings leave the horizon line and stay off it, trim them back with small corrections.',
        ],
        never: 'Do not chase the horizon during a fault. The procedure decides where the levers go.',
        note: 'She answers slowly. Move a lever, wait two seconds, then correct.',
      },
      {
        id: 'gauge-temp',
        code: 'I-3',
        title: 'Core Temperature',
        symptoms: [
          'Rises with thrust, falls slowly when thrust is reduced.',
          'Nominal band: *40 – 120°*. The needle should never rest in the red arc.',
        ],
        figure: { kind: 'gauge', label: 'CORE TEMP', value: 96, redline: 160, max: 200, caption: 'Fig. 2: Warm but healthy core.' },
      },
      {
        id: 'gauge-power',
        code: 'I-4',
        title: 'Power Bus',
        symptoms: [
          'Holds near *92 %* with a gentle wobble once online.',
          'A dead-still needle is as suspicious as a wild one.',
        ],
      },
      {
        id: 'gauge-fuel',
        code: 'I-5',
        title: 'Fuel Reserve',
        heading: 'Reading',
        symptoms: [
          'The {FUEL} gauge shows what is left in the tank. Only *sailing* burns it: every watch of lane takes *30 %*, on your shift or the crew’s. In port it holds still. The gauge reads on when you are off shift. The red zone starts at *20 %*.',
          'The *START PLOTTED JOURNEY* button on the NAV chart shows what the trip needs and what you have. It turns *red* when the tank will not get you there.',
          '[AUTOPILOT] keeps the {HORIZON} level by itself, whatever the levers say, but burns *half as much again*: *45 %* a watch. It only counts while it is engaged: the gauge then flashes *BURN ×1.5*.',
          'If the fuel will not last to port, the crew warn you and the *CREW WATCH* screen reads *FUEL SHORT*. Releasing [AUTOPILOT] may be enough.',
          'Out of fuel under way, a friendly ship may come to your *rescue*, if one is near (VI-2b).',
          'The *FUEL* lamp in the STATUS module: *green* is fine, *amber* (LOW) is in the red zone or not enough to reach port, *red* (EMPTY) is a dry tank.',
        ],
        figure: { kind: 'gauge', label: 'FUEL', value: 14, redline: 20, below: true, caption: 'Fig. 2a: In the red. One more watch is out of reach.' },
        steps: [
          'In port, open NAV and find the *FUEL DEPOT* on the port card. That is the only place to buy it.',
          'Plot your course first: *ENOUGH FOR* buys what the trip takes by hand and *5 %* to spare. *FILL UP* buys a full tank.',
          'Compare prices. Fuel is cheap where it is *made here* on the market board, dear where it is *wanted*.',
          'Engage [AUTOPILOT] only with fuel to spare. It is worth it when a fault needs both hands.',
          'No money and nothing to sell? The *FUEL STILL* in the *REPAIRS* drawer makes fuel for free, but very slowly (III-3).',
        ],
        never: 'Never leave port on less than the button asks for.',
      },
      {
        id: 'gauge-radar',
        code: 'I-6',
        title: 'Active Radar',
        symptoms: [
          'A sweep arm turns clockwise, about one turn every fifteen seconds. Each contact lights up as the arm passes it, and {RADAR STATUS} flashes *CONTACT*.',
          'Nominal picture: *four* steady contacts at fixed bearings. A contact that moves, appears or vanishes between sweeps deserves attention.',
          'The radar is switched with its own [RADAR PWR] switch. When off, the screen reads *NO SIGNAL* and {RADAR STATUS} shows *OFFLINE*.',
        ],
        figure: {
          kind: 'radar',
          contacts: [
            { angle: 38, range: 0.72, lit: true },
            { angle: 126, range: 0.78 },
            { angle: 214, range: 0.7 },
            { angle: 302, range: 0.72 },
          ],
          caption: 'Fig. 2b: Normal sweep, one contact lit.',
        },
        note: 'Running dark? Switch the radar off. An active sweep can be seen from far away.',
      },
      {
        id: 'console-cleaning',
        code: 'I-7',
        title: 'Keeping the Console Clean',
        symptoms: [
          'When a crew member botches a fault on their watch, the console shows it: a *scorch mark* where something arced, a *coffee ring* where somebody set a mug down in the panic, a *taped note* with their excuse.',
          'The marks do no harm to the ship, but they sit right over the instruments. A scorch across a gauge face is a needle you might misread.',
        ],
        figure: { kind: 'grime', caption: 'Fig. 2c: A scorched panel, a coffee ring, and the WIPE tab.' },
        steps: [
          'Bring the pointer over the *scorch mark* or *coffee ring*. A small [WIPE] tab appears beside it.',
          'Click [WIPE]. The mark is rubbed off the panel for good.',
          'For a *taped note*, read it first (it may tell you what they left half done), then click the note to peel it off.',
          'Clean up between watches. The panel holds up to *twelve* marks and *four* notes, so the oldest go first once it fills.',
        ],
        never: 'Do not wipe a panel in the middle of a fault. Clean up when the trace is calm.',
        note: 'Fewer marks means a steadier crew. Keep them rested and trusting you (chapter V), and they slip less.',
      },
    ],
  },
  {
    id: 'tasks',
    numeral: 'II',
    title: 'Tasks',
    tab: 'TASKS',
    pagePerEntry: true,
    tint: '#2f5a46',
    intro:
      'The {SIGNAL TRACE} screen draws the ship\'s heartbeat. Most faults announce themselves here *before* any gauge moves: match the shape, then follow the procedure. Five more (II-6, II-8 to II-11) show on the *gauges, lamps and displays* instead. *Takeoff and landing* (II-5) are not faults: they begin and end every journey. When a red lamp lights, do not think: *act*. Work each procedure in order. Skipping steps is the most common cause of console loss.',
    entries: [
      {
        id: 'trace-nominal',
        code: 'II-0',
        title: 'Nominal Trace',
        severity: 'advisory',
        symptoms: ['{SIGNAL TRACE} plots the *hull pressure*, in kPa. A gently wandering line with fine grain. No repeating shape.'],
        figure: { kind: 'trace', pattern: 'nominal', caption: 'Fig. 3: All is well. Carry on.' },
      },
      {
        id: 'trace-sawtooth',
        code: 'II-1',
        title: 'Sawtooth: Pressure Cycling',
        severity: 'caution',
        symptoms: [
          'Slow climbs that end in sharp drops, repeating at a steady rhythm.',
          '{STATUS} reads *PRESSURE*.',
        ],
        figure: { kind: 'trace', pattern: 'sawtooth', caption: 'Fig. 4: Regular climb-and-drop.' },
        steps: [
          'Ease [MIX] down to below *30*. The teeth shrink and {STATUS} reads *MIX OK*.',
          'Only then, engage [AUTOPILOT] to hold attitude. The trace settles.',
          'Keep [AUTOPILOT] engaged for three clean cycles. {STATUS} counts them: *HOLD 1/3*, *2/3*, *3/3*, then *NOMINAL*.',
        ],
        never: 'Do not touch [MAIN] while the sawtooth persists. Each nudge makes the teeth taller and faster.',
        note: 'Autopilot engaged too early just fights the pressure. Release it, lower the mix, then engage again. Three mistakes and it goes critical!',
      },
      {
        id: 'trace-flatline',
        code: 'II-2',
        title: 'Flatline: Sensor Dropout',
        severity: 'caution',
        symptoms: [
          'The trace goes perfectly flat. No grain, no wander.',
          '{SIGNAL %} drops to *00* and {STATUS} reads *NO SIGNAL*.',
        ],
        figure: { kind: 'trace', pattern: 'flatline', caption: 'Fig. 5: Dead-flat signal.' },
        steps: [
          'Set [BAND] to *SATCOM*. {STATUS} reads *SATCOM*.',
          'Press [DECODE], then [RELAY]. The relay tries to relink: {STATUS} counts down *RELINK 10*.',
          'If the trace has not returned when the countdown ends ({STATUS} reads *NO LINK*), key the relink code for this shift, %code%, on the [KEYPAD] and press [SEND]. It changes every shift (see the *Watch Orders* slip at the front).',
        ],
        never: 'Never engage [RELAY] before [DECODE]. An undecoded relay floods the bus.',
        note: 'Do not send the code while the relay is still counting down, and never change band mid-procedure. Each mistake sinks the line further. Three and it goes critical!',
      },
      {
        id: 'trace-drift',
        code: 'II-3',
        title: 'Slow Drift: Pressure Bleed',
        severity: 'caution',
        symptoms: [
          'The line keeps its texture but sinks steadily and never recovers.',
          '{STATUS} reads *DRIFT*. The secondary bus has lost calibration.',
        ],
        figure: { kind: 'trace', pattern: 'slow-drift', caption: 'Fig. 6: Steady loss of pressure.' },
        steps: [
          'Turn the [IGNITION] key back to *ACC* to put the main bus on standby.',
          'Crank [AUX IGNITION] all the way to *START*. Hands off both keys while {STATUS} counts *RECAL 3* down.',
          'When {STATUS} reads *RECAL OK*, turn [IGNITION] back to *ON*.',
        ],
        never: 'Never crank the main [IGNITION] to START during a drift. A cold restart counts as a mistake.',
        note: 'Click a key to turn it clockwise, right-click to turn it back, or click a position name to go straight there. If the line hits the floor, that is a mistake too.',
      },
      {
        id: 'trace-spikes',
        code: 'II-4',
        title: 'Spike Bursts: Hull Strike',
        severity: 'critical',
        symptoms: [
          'Tall, narrow spikes in clusters over a calm line. The console shudders with every strike.',
          '{HULL} lamp flashes red and {STATUS} reads *BREACH*.',
        ],
        figure: { kind: 'trace', pattern: 'spikes', caption: 'Fig. 7: Clustered spikes over a calm line.' },
        steps: [
          'Raise [SHIELDS] immediately.',
          'Pull [MAIN] to *0*.',
          'Engage [PRIORITY] to route reserve power to the hull plating.',
          'Hold [BOOST] for *three seconds* ({STATUS} counts *BOOST 1/3* to *3/3*) to clear the debris field. The spikes stop.',
          'Raise [RCS] to *50* or above to steady the ship.',
          'Engage [TRACK] to run a hull scan. Touch *nothing* until {STATUS} has counted *SCAN 5* down to the end.',
        ],
        never: 'Never engage [CLOAK] during a hull strike. It drops the shields and you start over.',
        note: 'Every fifteen seconds without progress costs hull plating, and that counts as a mistake. Be quick, but stay in order!',
      },
      {
        id: 'takeoff-landing',
        code: 'II-5',
        title: 'Takeoff & Landing',
        heading: 'When',
        symptoms: [
          'Not a fault: these two begin and end every journey. You fly them from *Chief*; below that *Captain Holt* or *Chief Ríos* does it in under *5 s*, or a harbour pilot if both are asleep. From *Officer* you can also *DELEGATE* one to them.',
          'Press *START PLOTTED JOURNEY* on the NAV chart and a *TAKEOFF* tab lights up on the right edge. The journey begins once she is up.',
          'At *100 %* she holds off the planet and the tab reads *LANDING*. The journey ends once she is down.',
        ],
        procedures: [
          {
            id: 'takeoff',
            title: 'Takeoff',
            steps: [
              'Press *START TAKEOFF*. Everything starts at *0*, with [FLIGHT MODE] on *LANDING*. Turn [IGNITION] to *START*.',
              'Switch on [LIFE SUPP].',
              'Raise [SHIELDS].',
              'Turn [RF GAIN] up to *50* or above, to hear the tower.',
              'Bring [MIX] to about *50* (*40* to *60*).',
              'Raise [MAIN] to *70* or above.',
              'Set [FLIGHT MODE] to *LAUNCH*.',
              'Hold [BOOST] while {STATUS} counts *BURN 3* down. Let go at *EASE OFF*.',
              'Bring [MAIN] back to *40* or below.',
              'Set [FLIGHT MODE] to *CRUISE*. {STATUS} reads *AIRBORNE*.',
            ],
            never: 'Never let go of [BOOST], move [MAIN], [MIX] or [RF GAIN] off their marks, or switch [LIFE SUPP] or [SHIELDS] off during the burn. It has to be held again from 3.',
          },
          {
            id: 'landing',
            title: 'Landing',
            steps: [
              'Press *START LANDING*. Cut [MAIN] to *20* or below.',
              'Set [FLIGHT MODE] to *REENTRY*.',
              'Raise [RCS] to *60* or above to brake the descent.',
              'Set [FLIGHT MODE] to *LANDING*. Hands off the levers while {STATUS} counts *DOWN 3*.',
              'Ease [RCS] back to *30* or below.',
              'Turn [IGNITION] to *OFF*.',
              'Turn everything else off: every lever and knob to *0*, every key released, every switch down, [AUX IGNITION] to *OFF*. {STATUS} counts what is left and *CREW WATCH* names it.',
            ],
            never: 'Never touch [BOOST] or cut [IGNITION] in the air.',
          },
        ],
        note: 'No faults break out while you fly either one. A bounce sends you back to REENTRY: just pick LANDING again.',
      },
      {
        id: 'carrier-slip',
        code: 'II-6',
        title: 'Carrier Slip',
        severity: 'caution',
        symptoms: [
          '{FREQUENCY} slides off *118.500* and turns red, {SIGNAL %} drops and the *LOCK* lamp goes dark.',
          '{STATUS} reads *OFF FREQ*. The receiver has lost the ship’s carrier.',
        ],
        figure: { kind: 'receiver', mhz: '118.365', signal: 14, caption: 'Fig. 8: Off frequency, signal nearly gone.' },
        steps: [
          'Turn [FINE TUNE] until {FREQUENCY} is back on *118.500*, give or take *0.010*. {STATUS} reads *WEAK*.',
          'Turn [RF GAIN] until {SIGNAL %} reads *80* or more. {STATUS} reads *CARRIER*.',
          'Engage [TRACK]. The *LOCK* lamp flashes and {STATUS} counts *LOCK 3* down. Hands off both knobs.',
        ],
        never: 'Never engage [TRACK] before {STATUS} reads *CARRIER*.',
        note: 'Too much gain drowns the carrier in noise: if the signal falls, turn back. 25 seconds without progress is a mistake.',
      },
      {
        id: 'trace-oscillation',
        code: 'II-7',
        title: 'Resonance: Growing Oscillation',
        severity: 'critical',
        symptoms: [
          'A wave whose swings grow wider every cycle, half-buried in static.',
          '{STATUS} reads *RESONANT*.',
        ],
        figure: { kind: 'trace', pattern: 'growing-oscillation', caption: 'Fig. 9: Each swing larger than the last.' },
        steps: [
          'Engage [NARROW] to filter the static. The wave becomes clean.',
          'Pull [AUX] to *0* to unload the frame.',
          'Turn [FINE TUNE] slowly *against* the swing. The wave narrows as you close in. Stop when {STATUS} reads *TUNED*, then leave it alone.',
          'Switch [GRAV GEN] *off*. {STATUS} counts *DAMP 3* down to the end.',
          'Only when {STATUS} reads *RESTART*, switch [GRAV GEN] back *on*.',
          'Set [FLIGHT MODE] to *ORBIT* to settle the frame.',
        ],
        never: 'Never touch [MAIN] or [BOOST] while the frame resonates. Thrust feeds the swing.',
        note: 'If the wave gets wider, you are turning the wrong way! Resonance left alone for fifteen seconds counts as a mistake.',
      },
      {
        id: 'core-overheat',
        code: 'II-8',
        title: 'Core Overheat',
        severity: 'critical',
        symptoms: [
          '{CORE TEMP} needle climbs into the red arc.',
          '{TEMP} lamp flashes red and {STATUS} reads *OVERHEAT*.',
        ],
        figure: { kind: 'gauge', label: 'CORE TEMP', value: 176, redline: 160, max: 200, caption: 'Fig. 10: Needle in the red. Act now.' },
        steps: [
          'Pull [MAIN] below *40*.',
          'Lean [MIX] to *20* or below.',
          'Switch %coolant% *off* to divert its coolant to the core. Which subsystem shares the core loop changes every shift (see the *Watch Orders*). The needle starts to fall.',
          'Wait. {STATUS} counts the core down (*COOL 154*…) until {CORE TEMP} is below *120°*.',
          'Switch %coolant% back *on*.',
          'Restore [MIX] to between *40* and *60*.',
        ],
        never: 'Never press [BOOST] during an overheat. It throws more heat at the core.',
        note: 'Loop back on too early and the coolant goes with it! Six seconds near the top of the dial costs core plating.',
      },
      {
        id: 'radiation',
        code: 'II-9',
        title: 'Radiation Alarm',
        severity: 'critical',
        symptoms: [
          'The {RAD} lamp, normally green, flashes rapidly red.',
          '{STATUS} reads *RAD ALARM*. A radiation storm is passing the ship.',
        ],
        figure: {
          kind: 'leds',
          leds: [
            { label: 'HULL', color: 'green' },
            { label: 'TEMP', color: 'green' },
            { label: 'RAD', color: 'red', blink: 'fast' },
          ],
          caption: 'Fig. 11: RAD lamp in fast flash.',
        },
        steps: [
          'Confirm [LIFE SUPP] is *ON*.',
          'Press [ABORT] to seal the bulkheads.',
          'Turn [RF GAIN] down to *10* or below to protect the receivers.',
          'Shelter. {STATUS} counts *STORM 8* down while the storm passes. The {RAD} lamp returns to green.',
          'Release [ABORT] to open the bulkheads.',
          'Turn [RF GAIN] back up to *50* or above.',
        ],
        never: 'Never press [HAIL] during a storm. Transmitting through it doubles the dose and keeps you sheltered longer.',
        note: 'Open bulkheads soak up a dose every ten seconds, so seal them fast! Opening them mid-storm starts you over.',
      },
      {
        id: 'collision',
        code: 'II-10',
        title: 'Collision Course',
        severity: 'critical',
        symptoms: [
          'A red contact with a heading line closes in on the centre of the {RADAR}.',
          '{RADAR STATUS} and {STATUS} read *COLLISION*. If the radar is dark, you will only feel the impact.',
        ],
        figure: {
          kind: 'radar',
          contacts: [
            { angle: 40, range: 0.7 },
            { angle: 210, range: 0.85 },
            { angle: 330, range: 0.55, hostile: true },
          ],
          caption: 'Fig. 12: Contact in the upper half: dive under it.',
        },
        steps: [
          'If the radar is dark, switch [RADAR PWR] on. Already running? Go straight to the next step.',
          'Engage [SCAN] to lock the contact. Brackets close around it.',
          'Disengage [AUTOPILOT] to take manual control.',
          'Raise [RCS] to *80* or above for the manoeuvring thrusters.',
          'Read the {RADAR}: contact in the *upper half*, set [FLIGHT MODE] to *REENTRY* to dive under it. Contact in the *lower half*, set *ORBIT* to climb over it. {STATUS} counts *PASS 4* down.',
          'When {STATUS} reads *CLEAR*, engage [AUTOPILOT] to resume course.',
        ],
        never: 'Never press [BOOST] with a contact closing. It drives you straight at it.',
        note: 'The wrong way brings it closer! If it reaches the centre, the hull takes the hit and a new contact appears from another side.',
      },
      {
        id: 'gravity-well',
        code: 'II-11',
        title: 'Gravity Well',
        severity: 'critical',
        symptoms: [
          '{STATUS} reads *GRAVITY*: a planet has caught her.',
          'Only that planet shows a sinking *red orbit* in the {PLANETARY VIEW}.',
        ],
        figure: { kind: 'orbit', caption: 'Fig. 13: The ship nearing her burn window.' },
        steps: [
          'Page [PLANET] until the red orbit shows. View dark? Switch [GLOBE PWR] on.',
          'Set [FLIGHT MODE] to *ORBIT*, then raise [MAIN] to *50* or above.',
          'Press [BOOST] while the *burn window* is green. *Three* burns: it swaps sides after each.',
          'When {STATUS} reads *ESCAPE*, set [FLIGHT MODE] to *CRUISE*.',
        ],
        never: 'Never set [FLIGHT MODE] to *REENTRY* in a well.',
        note: 'Watch ALT: at 0 % she hits the air! A burn off the window costs height.',
      },
    ],
  },
  {
    id: 'integrity',
    numeral: 'III',
    title: 'Hull Integrity',
    tab: 'INTEGRITY',
    tint: '#4f4a72',
    intro: 'The ship remembers every shift. Slow hands, wrong controls and faults left burning all wear the hull down, and the damage *carries over* to the next watch. Keep it high: at *0 %* the hull breaches and the shift is lost.',
    entries: [
      {
        id: 'integrity-meter',
        code: 'III-1',
        title: 'Reading the Meter',
        symptoms: [
          'The *INTEGRITY* meter in the top bar shows the hull from *0* to *100 %*. A new ship starts at *100 %*.',
          'The {HULL} lamp on the console follows it: *green* at 70 % and above, *amber* (slow flash) below 70 %, *red* (fast flash) below 35 %.',
          'The lamp also flashes red while debris is striking the hull (see *II-4*), whatever the meter reads.',
        ],
        figure: {
          kind: 'leds',
          leds: [
            { label: '≥ 70%', color: 'green' },
            { label: '< 70%', color: 'amber', blink: 'slow' },
            { label: '< 35%', color: 'red', blink: 'fast' },
          ],
          caption: 'Fig. 14: The HULL lamp at each band.',
        },
        note: 'The meter jolts on every real hit. Watch it during a fault: it tells you how much your hesitation costs.',
      },
      {
        id: 'integrity-wear',
        code: 'III-2',
        title: 'What Wears the Hull',
        symptoms: [
          '*Slow response.* Every fault has a grace time: *15 s* for a caution, *10 s* for a critical. After that the hull wears steadily until it is cleared: about *3 %* a minute for a caution, *7 %* for a critical. A fault gone CRITICAL wears *twice* as fast.',
          '*Mistakes.* Every wrong control costs *1 %* on a caution, *2.5 %* on a critical. The mistake that tips a fault into CRITICAL, and every one after it, costs *3 %* more.',
          '*Faults left burning.* Anything still open when the shift ends costs *3 %* (caution) or *6 %* (critical).',
          '*Flying way off level.* See *I-2*: about *7 %* a minute until the wings are back near the line.',
          'Your first two shifts are a grace period: all hull damage is *halved*.',
          'Training runs from the Dev Controls tab never touch the hull.',
        ],
        never: 'Do not stand down early to dodge a fault. It still burns, still costs hull, and early shifts get no repairs.',
      },
      {
        id: 'integrity-repairs',
        code: 'III-3',
        title: 'Repairs',
        symptoms: [
          'Every shift you see through to the end buys *routine repairs*: *+8 %*.',
          'A *clean* shift (every fault cleared, not one mistake) buys *+20 %*.',
          'Standing down early buys *nothing*.',
          'Between shifts, patch the hull yourself: open the *REPAIRS* drawer on the right edge (key *R*). Every place has its own job. Each uses parts, *$12*, paid when the work starts. A perfect job restores *4 %* of the hull or *12 %* of a crew station, a rough one less.',
          '*Weld*, for the *hull*. Hold the torch on the glowing ring and trace the crack to the cross. Move *steadily*: too slow and the plate burns through, too fast leaves a thin *cold joint*.',
          '*Bolt-down*, for the *flight deck*. Tighten the thruster mount’s bolts in their stamped order, *1 to 8*. Hold a bolt to ratchet it and let go inside the green band on the torque gauge. Past the band the thread strips. A bolt out of order warps the mount.',
          '*Rewire*, for the *command deck*. Drag each plug to the socket with the same letter, and let go while its lamp is *dark*. Plugged in live, the cable is scorched; in the wrong socket, the board shorts.',
          '*Calibrate*, for the *sensor bay*. Sweep the scope for four hidden stars: the pings quicken as you get near. Hold the button on each one to take a fix, before the beam’s charge runs out.',
          '*Fuel still.* It opens in port, only when the tank will not reach the nearest planet and you cannot pay for the rest. Move left and right to set the *mix*, hold to feed the *flame*, and stay in the wandering green spot: fuel drips only there. Too hot and it *boils over*. A batch takes *75 seconds* and makes *5 %* of the tank at best.',
          'The hull never goes above *100 %*. The shift report shows the damage taken and the hull before and after repairs.',
        ],
        never: 'Repair crews stand down while a shift runs. The REPAIRS drawer is locked on shift.',
        note: 'A clean shift repairs more than a messy shift can usually break. A run of clean watches is the way back from a battered hull.',
      },
      {
        id: 'integrity-breach',
        code: 'III-4',
        title: 'Hull Breach',
        severity: 'critical',
        symptoms: [
          'At *0 %* the klaxon sounds, the console browns out and goes dark, and the shift *fails* on the spot.',
          'A failed shift banks only *half* its service points (see *IV-2*).',
          'Before the next watch the yard makes an *emergency patch*: the hull goes back to *50 %*, no more.',
        ],
        never: 'Do not start a shift below *35 %* and play loose. One critical left too long can finish the hull.',
      },
    ],
  },
  {
    id: 'ranks',
    numeral: 'IV',
    title: 'Ranks & Clearance',
    tab: 'RANKS',
    tint: '#6b5a2a',
    intro: 'Every operator starts as a *Cadet*. Good shifts earn *service points*; enough points earn a promotion, and each rank is cleared for more of the faults in this manual. Your current rank is the label bolted under the ATLAS-VII nameplate.',
    entries: [
      {
        id: 'rank-ladder',
        code: 'IV-1',
        title: 'The Ranks',
        symptoms: [
          'Eleven ranks, from *Cadet* to *Commander*. Each shows the points it needs and the task it clears. The ranks you have held are in colour, and yours is marked in red.',
        ],
        figure: { kind: 'ranks', caption: 'Fig. 15: The order of rank. Click a task to read its entry.' },
      },
      {
        id: 'rank-points',
        code: 'IV-2',
        title: 'Service Points',
        symptoms: [
          'Every fault you clear on shift scores points: about *160* for a caution and *320* for a critical.',
          'A quick fix scores up to half as much again. Every wrong control costs *50*.',
          'A clean streak multiplies the score, up to *2×*. One mistake breaks the streak.',
          'Clear a fault *from memory*, without opening this manual while it runs, and it scores a quarter more.',
          'A failed shift (hull breach) banks only *half* its points. Unsolved faults score nothing.',
          'Training runs from the Dev Controls tab score no points. *END TRIGGER*, in place of *START SHIFT*, stops one.',
        ],
        note: 'Your points and the bar to your next rank are shown on the shift report and on the first page of the Stats book.',
      },
      {
        id: 'rank-clearance',
        code: 'IV-3',
        title: 'Clearance',
        symptoms: [
          'Only faults your rank is cleared for can break out during a shift, and only *under way*. Nothing breaks out in port.',
          'A *Cadet* is cleared for one fault, the *Sawtooth* (II-1), and only for the panels it needs: {SIGNAL TRACE}, *CREW WATCH*, *THROTTLES* and *MASTER*.',
          'Every other console section is bolted shut behind a *RESTRICTED* plate that names the rank it needs.',
          'On promotion the bolts come out and the plates drop away. The newly cleared faults can occur from the next shift.',
          'From *Chief* the takeoffs and landings (II-5) are yours to fly, and from *Officer* you may delegate them. The crew need the rank too: *Captain Holt* or *Chief Ríos* flies, never Operator Okafor.',
          'In the Dev Controls tab, faults above your clearance are padlocked.',
        ],
        never: 'Do not study only the faults you have already met. Read the entries for your next rank *before* the promotion.',
      },
      {
        id: 'rank-pay',
        code: 'IV-4',
        title: 'Promotions & Pay',
        symptoms: [
          'Watches draw *no pay* in Directorate service: money comes from trade (chapter VI). Every rank has a *pay grade* that multiplies your planets’ *tribute* and Command’s *order rewards*, from *×1.00* as a Cadet to *×2.00* as a Commander.',
          'A promotion pays a one-off *commission bounty*, from *$150* for Operator to *$4,000* for Commander.',
          'After the report, the *Captain* calls you on the radio and lays your *commission* on the desk. *FILE IN LOGBOOK* to wear the new insignia and unbolt the newly cleared panels.',
          'On the way to each rank you earn a *ribbon* at every quarter: *25 %*, *50 %* and *75 %*. Each pays a small bonus and inks a tick on your rank label.',
          'Your ribbons and filed commissions are kept on the first page of the Stats book.',
        ],
        note: 'A higher rank does not make a watch pay, but it makes every planet you hold worth more to you.',
      },
    ],
  },
  {
    id: 'crew',
    numeral: 'V',
    title: 'The Crew',
    tab: 'CREW',
    tint: '#6e3f3a',
    intro: 'You are not alone aboard the ATLAS-VII. Three officers share the ship with you, each running a station. While you are off shift *they* stand the watch. Look after them and they look after you. Open the *CREW* drawer on the right edge (key *C*) to see them.',
    entries: [
      {
        id: 'crew-roster',
        code: 'V-1',
        title: 'Who Is Aboard',
        symptoms: [
          '*Operator Imani Okafor*, pilot, *FLIGHT DECK*. Cocky and fast. On watch she clears faults quickly but *slips* now and then, more often when tired.',
          '*Captain Bram Holt*, shipmaster, *COMMAND DECK*. Gruff and practical. Slow and steady on watch: patches the hull between faults and spends parts doing it. Tired, he can *doze off* mid-job.',
          '*Chief Sefa Ríos*, scientist, *SENSOR BAY*. Curious and nervous. Careful with cautions and logs survey data that pays, but often *freezes* on a critical and leaves it for you.',
        ],
        figure: { kind: 'crew', caption: 'Fig. 16: The crew of the ATLAS-VII.' },
      },
      {
        id: 'crew-watch',
        code: 'V-2',
        title: 'Crew Watches',
        symptoms: [
          'Off shift, with the cabin dark, one officer has the console for *5 minutes*, then hands over to the next: Okafor, Holt, Ríos, and round again.',
          'The *CREW WATCH* screen on the console shows who has it, the time left, what they are working on and who is next. It runs off the emergency bus and stays lit in the dark. Its {STATUS} line carries the ship’s messages: every procedure is read off it.',
          'Faults still break out on their watch while she is under way. A glow over the module shows where they are working. Slips leave *scorch marks*, *coffee rings* and *taped notes* on the console. Click a note to peel it off.',
          'Their work can wear or patch the hull, earn or spend credits, and leave a *half-done fault* that opens your next shift.',
          'When your shift starts a *WATCH HANDOVER* slip sums up what happened while you were away.',
          'Their watches *never* move the ship. Only your shifts advance the route on the NAV chart.',
        ],
        note: 'Watch the screen before you start a shift: if it says a fault waits for you, be ready for it the moment the lights come up.',
      },
      {
        id: 'crew-cheer',
        code: 'V-3',
        title: 'Cheering Them On',
        symptoms: [
          'While an officer works a situation, press *📣 CHEER* on the glow over the module or in the CREW drawer.',
          'Each cheer makes them work *faster* (Holt most of all) and *steadier*: Okafor slips less, Holt stays awake, and Ríos may find her nerve and finish a critical she would have frozen on.',
          'Each cheer earns a little trust and rest. Only *three* cheers count per situation.',
        ],
        never: 'Do not shout over them. A fourth cheer only breaks their concentration.',
      },
      {
        id: 'crew-trust',
        code: 'V-4',
        title: 'Trust, Rest & Stations',
        symptoms: [
          '*Trust* runs from *COLD* through *WARY* and *FRIENDLY* to *TRUSTED* (60 and up). Cold officers are curt and never help.',
          '*Rest* drops with every fault they work on watch and comes back *+15* for each shift you stand. Tired officers (below about a third) slip more.',
          'Press *☾ SEND TO BED* on an officer\'s card to let them sleep it off: rest refills in about *4 minutes* from empty, on shift or off, and they wake on their own when fully rested.',
          'Asleep they are out of reach: no radio, no requests, no help and no watches. The watch passes to the next officer awake, and their requests wait for them.',
          '*WAKE UP* gets them back early, but costs *8 trust*. Someone always has to stay up for the watch, and an officer busy with a repair finishes it first.',
          '*Station* condition is the state of their part of the ship. Your bad shifts knock it about; a hull breach hits it hard.',
          'Each officer asks one thing at a time: credits for a part, a weld on their station, or a watch flown a certain way (*clean*, *from memory*, or *quiet*: under 5 % hull damage). It lapses after *3 shifts*.',
          'A favour granted earns trust (+12 to +15). A request left to lapse costs *10*. Finishing a fault an officer left you earns *10*.',
          'Patch a station from the REPAIRS drawer: choose it at the top of the drawer.',
        ],
      },
      {
        id: 'crew-help',
        code: 'V-5',
        title: 'What Trusted Crew Do for You',
        symptoms: [
          '*Okafor* banks the ship clear of the first critical *mistake* hit of a shift. Her flight deck takes the knock instead.',
          '*Holt* reads you the margin note the first time a fault escalates.',
          '*Ríos* calls out a critical the moment it hits: its manual code and the first step.',
          'Their voices come over the radio, bottom left, with the speaker\'s face and who they are talking to. The *AUDIO* and *NOTIFICATIONS* keys on the RADIO LOG mute the voices and the pop-ups; the log still keeps every call.',
        ],
        never: 'Do not let an officer\'s trust bottom out. At the next port they leave the ship, and only come back one port later, wary and with their trust reset low.',
      },
      {
        id: 'crew-ask',
        code: 'V-6',
        title: 'Asking for Help',
        symptoms: [
          '*On shift*, each officer\'s card in the CREW drawer shows *ASK FOR HELP* in place of their requests.',
          'Asked, they go off to *patch the hull*: about *20 s* when rested, up to about *33 s* when tired. The card counts down, and on the ship view they walk out to the hull.',
          'When they finish they radio in and integrity rises by about *3 to 6 %*: more when they are rested and trust you. You can ask as often as you like, any awake officer, one job at a time each: but every ask tires them (*12* rest, then *6* more each time you go back to the same officer that shift).',
          '*Off shift*, send any officer who is not on watch to repair a part of the ship: pick the *HULL* or a *station* under *ASK TO REPAIR* and press *ASK*. Each job uses a part (*$12*).',
          'An off-shift job takes about *40 to 60 s* and restores about *2 to 3.5 %* hull or *6 to 10 %* of a station. Your own work in the REPAIRS drawer does more; theirs leaves you free. One job at a time per officer.',
          'Every job costs them some *rest*. A *cold* officer, or one nearly out of rest, says no. A refusal costs nothing: try again later.',
          'Shift help still under way when your shift ends is lost. An off-shift job still under way when you start a shift is called off and its part refunded.',
        ],
        note: 'Ask early on shift, and pick a rested officer who trusts you. A patch that lands while faults are still wearing the hull can keep a bad shift from becoming a breach.',
      },
    ],
  },
  {
    id: 'directorate',
    numeral: 'VI',
    title: 'The Directorate',
    tab: 'REGIME',
    tint: '#7a2a24',
    intro: 'The ATLAS-VII flies for *the Directorate*. Three rival dictatorships want the same sixteen planets of the Corvane Sector. Every port you land on can be brought under the Directorate’s banner. Open the *NAV* drawer on the right edge (key *N*) for the sector chart, the market and your orders.',
    entries: [
      {
        id: 'regime-rivals',
        code: 'VI-1',
        title: 'The Regimes',
        symptoms: [
          '*The Directorate* (red): Director Ilse Varga. Order. Supply. Unity. Its planets trade with you about *5 %* in your favour.',
          '*The Iron Junta* (olive): Marshal Corvin Drach. Military, aggressive, fast to take planets. A *15 %* tariff; *luxuries* are contraband.',
          '*The Lumen Synod* (violet): Hierarch Oriel Vance. Slow to convert a planet, slow to lose one. *Refuses to trade* with the Directorate; *arms* are contraband.',
          '*The Halvard Cartel* (cyan): Chairwoman Sela Morrow. Fast ships, buys big worlds quickly. A *25 %* tariff on everything.',
          'Every planet on the chart wears its regime’s colour; the arc around it is its *loyalty*. A planet whose ring flickers between two colours is being *pressed* by another regime’s ship.',
        ],
        note: 'The chart moves on its own: rival fleets fly their lanes while you play, at full speed on shift and slower off it. It stands still while you are away from the console.',
      },
      {
        id: 'regime-sailing',
        code: 'VI-2',
        title: 'Plotting a Course',
        symptoms: [
          'In port, click a neighbouring planet on the chart (or pick a lane under *LANES OUT*) to plot the next lane. The number on a lane is how many watches it takes.',
          'Then press *START PLOTTED JOURNEY* on the chart. The journey begins with the *takeoff* and ends with the *landing* (II-5): you fly them from *Chief*, the crew does below that. On your shift she sails at full speed: a full watch moves the ship *1* watch along, a clean one *1¼*, standing down early the share served, a failed one nothing.',
          'Every watch of lane burns *30 %* of the tank. The button shows what the trip needs; buy fuel at the *FUEL DEPOT* before you leave (I-5).',
          'Off shift the crew keeps her sailing at a *third* of your pace (one watch of lane every 15 minutes at the console). At *100 %* she holds off the planet until she is landed. They never leave on their own: leaving port is always your order.',
          'Under way, between shifts, *COME ABOUT* turns the ship back.',
        ],
        never: 'Do not start a shift without a course plotted unless you mean to hold at port: the ship will not move, and with no faults to clear the watch scores nothing.',
      },
      {
        id: 'regime-regions',
        code: 'VI-2a',
        title: 'Know Your Waters',
        symptoms: [
          'Most watches are calm. When trouble comes, it is often the *place* that brings it.',
          '*Asteroid belts*: hull strikes and collisions. *Gas giants*: radiation, heat in the core and gravity wells. *Nebulae*: drift and resonance.',
          '*Relays* and *fortified moons* flood the bands: dropouts and carrier slips. *Frontier moons* bring pressure swings. *Foundry worlds* overheat the core.',
          'Busy *stations* and *yards* bring traffic. *Settled worlds* are calm, and the middle of a long lane (1½ watches or more), *deep space*, is the quietest place there is.',
          'The crew calls out the place as you enter it, and again when its trouble breaks out. The shift report lists the waters you crossed.',
        ],
        note: 'Read the chapter for the place you are sailing into before the watch, not during it.',
      },
      {
        id: 'regime-rescue',
        code: 'VI-2b',
        title: 'Distress Calls',
        symptoms: [
          'Run dry and your distress call goes out by itself. If a *Directorate* ship is near, or one of a regime at *+30* relations or better, it leaves its lane to bring you fuel. It calls on the radio, and you can watch it come on the NAV chart.',
          'It gives you enough to reach port. The levers wake up and she flies back to her lane. With nobody near, she drifts until a port’s tugs catch her, and it may not be the port you were bound for.',
          'Other ships run dry too. A call comes over the radio, and *SOS* flashes over the ship on the chart. Tugs reach her after *12 minutes*.',
        ],
        steps: [
          'Click the drifting ship on the chart. Her card shows how far she is and the fuel it takes.',
          'Press *GO AND HELP HER*. From port you take off first (II-5). The ship leaves her lane, flies over and gives her *20 %* of your tank.',
          'She then waits there for a *new route*. Click one of the lit planets, or pick one beside the chart: each shows the fuel it takes. *TURN BACK*, on the way out, calls the rescue off and takes her back to her lane.',
        ],
        note: 'Helping another regime’s ship raises relations by *20*. A Directorate ship only thanks you.',
        never: 'Do not give away the fuel you need yourself. The card warns you when you would not make port.',
      },
      {
        id: 'regime-contested',
        code: 'VI-3',
        title: 'Contested Space',
        severity: 'caution',
        symptoms: [
          'A lane touching a rival’s planet runs through *their space* (dashed in their colour). It is often the short way to their worlds.',
          'On a watch there, faults come *faster*, and ambushes (*COLLISION*) and jamming (*FLATLINE*, *CARRIER SLIP*) are far more likely.',
          'Patrols may board you and seize *contraband*. A *failed* watch in rival space costs the Directorate a planet.',
        ],
        never: 'Do not fly contested lanes on a weak hull.',
      },
      {
        id: 'regime-trade',
        code: 'VI-4',
        title: 'Trade',
        symptoms: [
          'Each planet sells some goods cheaply (▼) and pays well for others (▲). Buy where it is cheap, sell where it is wanted.',
          'Every unit you sell drives the local price down, and every unit you buy drives it up. Prices also drift between watches, and *shortages* spike them.',
          'The hold has *4 slots* of *10 units*. Directorate ports sell an *expanded hold* and *cold storage* for fragile goods.',
          'Hull hits on shift damage the cargo, a breach badly. *Fragile* goods (medicine, luxuries) pay most and suffer most. Damaged goods sell for less.',
          'The market board shows the best sale price you know of elsewhere. Hold *Halcyon Relay* and you hear every market in the sector.',
        ],
        note: 'Every purchase, sale and fine is kept in the ledger, the last page of the Stats book, with the profit of each run.',
      },
      {
        id: 'regime-contraband',
        code: 'VI-5',
        title: 'Contraband',
        severity: 'caution',
        symptoms: [
          'Goods a regime bans can only be sold in its space on the *black market* (✶), for about twice what they are worth.',
          'Their customs search the hold when you dock, and their patrols board you on their lanes. What they find is *seized*, with a fine.',
        ],
        never: 'Do not let Captain Holt find out you are smuggling.',
      },
      {
        id: 'regime-contact',
        code: 'VI-5a',
        title: 'Ships in the Lane',
        symptoms: [
          'Sailing a lane, you may come within hailing range of another ship on it. Every regime has war fleets, which take planets, and *patrols*, which only fly the lanes. The pilot calls it out and a *CONTACT* tab lights up on the right edge.',
          '*WAVE*: friendly colours. Relations with that government rise (*+8*). *ATTACK*: with the hull at *70 %* or better she goes down, for a few points of hull. Under *70 %* she outguns you: every system shuts down. On shift the watch fails; off shift the engines stay dead for four minutes.',
          'Relations run from *−100* to *+100* and show on the regime cards in NAV. Friends charge less tariff and search your hold less; enemies charge more and search harder. The Synod trades with you at *+50*.',
          'Directorate ships can only be saluted. Firing on your own navy is mutiny.',
        ],
        never: 'Never pick a fight with a damaged hull. Weld first (REPAIRS), shoot later.',
      },
      {
        id: 'regime-colonize',
        code: 'VI-6',
        title: 'Planting the Flag',
        symptoms: [
          'Docked at a planet that is not the Directorate’s, *PLANT THE FLAG* wins it over.',
          '*By aid*: dearer, and it needs two officers who trust you (*40+*). The planet joins willingly (loyalty *72*).',
          '*By force*: cheaper, and two officers who are not cold will do, but it costs hull, needs *40 %* of it to start, and the planet resents you (loyalty *38*).',
          'Either way it needs *supplies* (credits). Aid also needs a good record (your last watch not failed, or the last three for a rival’s planet); force does not care what your record says. A rival’s planet costs more, the more loyal it is.',
          'Operator Okafor loves the glory, Captain Holt just wants the ship in one piece, Chief Ríos is uneasy about all of it. Their trust follows how you do it.',
        ],
      },
      {
        id: 'regime-holding',
        code: 'VI-7',
        title: 'Holding Planets',
        symptoms: [
          'Every *3* watches, the Directorate’s planets pay *tribute*: credits, and parts that patch a little hull.',
          'Loyalty slips a little every watch, faster on planets you have not visited, and faster still on those taken by force. Docking there shows the flag.',
          'At zero loyalty a planet *rebels*. A rival ship pressing on it wears loyalty down until it changes hands.',
          'Command sends *orders*: take a planet before a rival does, a supply run, or a garrison drop. They pay well, and lapse if left too long.',
        ],
        never: 'Do not let the Directorate fall to a single planet. When every rival has fallen, the sector is yours.',
      },
    ],
  },
  {
    id: 'controls',
    numeral: 'VII',
    title: 'Control Reference',
    tab: 'CONTROLS',
    tint: '#33506e',
    intro: 'A short description of each major control on the console. If you are unsure what something does, *do not press it to find out*.',
    glossary: [
      { name: 'MAIN', kind: 'lever', text: 'Primary throttle. Drives thrust and heat, and raises the nose.' },
      { name: 'AUX', kind: 'lever', text: 'Auxiliary lift. Counteracts pressure bleed. Banks the ship right.' },
      { name: 'RCS', kind: 'lever', text: 'Reaction control thrusters. Steady the ship after a hull strike, and lower the nose.' },
      { name: 'MIX', kind: 'lever', text: 'Fuel/oxidiser ratio. High mix means more pressure. Above 50 banks the ship left, below 50 right.' },
      { name: 'BOOST', kind: 'button', text: 'Momentary surge. Hold to fire. Generates heavy heat.' },
      { name: 'ABORT', kind: 'button', text: 'Latching. Seals the bulkheads and halts non-essential systems.' },
      { name: 'AUTOPILOT', kind: 'button', text: 'Latching. Keeps the horizon level by itself and dampens trace noise. Burns fuel half as fast again (I-5).' },
      { name: 'SHIELDS', kind: 'switch', text: 'Deflector field. Some shifts it shares the core coolant loop (see the Watch Orders).' },
      { name: 'GRAV GEN', kind: 'switch', text: 'Gravity generator. Cycling it resets resonant loads.' },
      { name: 'FINE TUNE', kind: 'knob', text: 'Phase trim. Used to cancel oscillations.' },
      { name: 'FLIGHT MODE', kind: 'selector', text: 'Phase of flight. LAUNCH lifts her off, LANDING sets her down.' },
      { name: 'BAND', kind: 'selector', text: 'Radio band. SATCOM reaches the relay satellites.' },
      { name: 'IGNITION', kind: 'key', text: 'Main bus key: OFF, ACC (standby), ON, START (springs back to ON). Click to turn clockwise, right-click to turn back, or click a position name.' },
      { name: 'AUX IGNITION', kind: 'key', text: 'Secondary bus key. Cranking it to START restarts the bus and recalibrates the sensors.' },
    ],
  },
];

/**
 * Which console section (tile) each control / instrument lives in. Shown as a
 * small location tag the first time an entry mentions it, and in the glossary.
 * Names match the titles printed on the tiles; tiles can be moved, so these
 * never say where on screen.
 */
const at = (where: string, names: string[]) => Object.fromEntries(names.map((n) => [n, where]));
export const locations: Record<string, string> = {
  ...at('BAND SELECT', ['BAND']),
  ...at('TUNING', ['VOLUME', 'SQUELCH', 'FINE TUNE', 'RF GAIN']),
  ...at('SIGNAL', ['FREQUENCY', 'SIGNAL %']),
  ...at('MODES', ['SCAN', 'HAIL', 'JAM', 'RELAY', 'TRACK', 'DECODE', 'PRIORITY', 'NARROW']),
  ...at('GAUGES', ['THRUST', 'CORE TEMP', 'POWER', 'FUEL']),
  ...at('CREW WATCH', ['STATUS']),
  ...at('THROTTLES', ['MAIN', 'AUX', 'RCS', 'MIX']),
  ...at('MASTER', ['IGNITION', 'AUX IGNITION', 'BOOST', 'ABORT', 'AUTOPILOT']),
  ...at('FLIGHT MODE', ['FLIGHT MODE']),
  ...at('HORIZON', ['HORIZON']),
  ...at('RADAR', ['RADAR']),
  ...at('RADAR › header', ['RADAR PWR', 'RADAR STATUS']),
  ...at('PLANETARY VIEW', ['PLANETARY VIEW', 'PLANET']),
  ...at('PLANETARY VIEW › header', ['GLOBE PWR']),
  ...at('SUBSYSTEMS', ['LIFE SUPP', 'SHIELDS', 'CLOAK', 'GRAV GEN', 'NAV LIGHT']),
  ...at('KEYPAD', ['KEYPAD', 'SEND']),
  ...at('STATUS lamps', ['HULL', 'TEMP', 'RAD']),
  ...at('SIGNAL TRACE', ['SIGNAL TRACE']),
};
