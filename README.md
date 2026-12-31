<div align="center">

# ◈ ATLAS-VII · Command Console

**Every needle tells a story. *Keep her flying.***

A dieselpunk starship console you actually operate, in your browser.

![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-646CFF?style=flat-square&logo=vite&logoColor=white)
![Web Audio](https://img.shields.io/badge/Web%20Audio-b8863f?style=flat-square)
![No install](https://img.shields.io/badge/runs%20in%20the%20browser-3ddc6a?style=flat-square)

<img src="public/screenshots/console.webp" alt="The ATLAS-VII command console" width="860" />

</div>

---

You are the operator at the console of a brass-and-steel starship: switches, levers, keys and gauges, a field manual in the drawer, and a crew who trust you to know which one to pull when the core starts to cook.

## ⚙ What's aboard

|  |  |
|---|---|
| 🎛 **A console you operate** | Throttles, guarded switches, knobs, an ignition key and a keypad, each with weight and sound. Rearrange the modules to make the deck your own, and keep up to three workspaces. |
| 📕 **The field manual** | An illustrated guidebook with turning pages and index tabs. Your best friend at 2 a.m. |
| 🚨 **Ten ways to go wrong** | Sawtooth pressure, flatline, slow pressure drift, hull strikes, resonance, core overheat, radiation, collision, a slipping radio carrier and a gravity well, each with its own tell and procedure. |
| 🎖 **Cadet to Commander** | Earn service points across eleven ranks; promotions unlock panels, harder faults and better pay. |
| 🔧 **Hands-on repairs** | Torque bolts in order and run a clean weld bead between shifts. |
| 🗺 **A sector at stake** | Plot lanes, trade eight goods, meet ships on the lane, and win planets for the Directorate by aid or by force. |

## ⌨ At the console

| Key | Opens | Key | Opens |
|:---:|---|:---:|---|
| <kbd>M</kbd> | Field manual | <kbd>S</kbd> | Stats & service record |
| <kbd>N</kbd> | NAV chart, port & market | <kbd>C</kbd> | Crew |
| <kbd>R</kbd> | Repairs (off shift) | <kbd>D</kbd> | Dev controls (only with `npm run dev`) |
| <kbd>E</kbd> | Edit the layout | <kbd>[</kbd> <kbd>]</kbd> | Turn manual pages |
| <kbd>Space</kbd> | Start the shift; twice to end it (or a trigger) | <kbd>W</kbd> | Workspaces (while editing) |

## 🚀 Run it

```bash
npm install
npm run dev       # http://localhost:5173 · the game lives at /game
npm run build     # type-check and build to dist/
npm run preview   # serve the build
```

Progress is saved in your browser's local storage: nothing to sign up for, nothing leaves your machine.

## 🗂 Layout

```
index.html          landing page  (/)
game.html           the console   (/game)
src/main.ts         console entry: panels, widgets, drawers
src/faults.ts       the ten faults and their procedures
src/shift.ts        shifts, grading, hull, reports
src/campaign.ts     the sector: trade, fleets, contacts, planets
src/landing/        landing page script & styles
src/loader.*        boot screen shared by both pages
public/             screenshots and the hero trailer
```

## ✦ Credits

Design, code & writing by **Matheus Schreiber**.
Typefaces: Cinzel (Natanael Gama), IM Fell (Igino Marini), Special Elite (Astigmatic), Caveat (Impallari Type).
Special thanks to Claude for code infrastructure and to GPT for imagery and portraits.

<div align="center"><sub>Order. Supply. Unity.</sub></div>
