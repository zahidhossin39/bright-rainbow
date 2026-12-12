<div align="center">
  <img src="assets/logo.svg" alt="Bright Rainbow logo" width="72" />

  <h1>Bright Rainbow</h1>

  <p><strong>A playful plugin for Google Antigravity.</strong><br />
  A slingshot effort picker, a live context and usage HUD, a cat that lives on your composer, and ink koi swimming behind the page.</p>

  <p>
    <a href="https://zaidhossain.com/">
      <img src="https://img.shields.io/badge/website-zaidhossain.com-00677f?style=flat-square" alt="Website" />
    </a>
    <a href="LICENSE">
      <img src="https://img.shields.io/badge/license-MIT-4c626b?style=flat-square" alt="MIT License" />
    </a>
    <img src="https://img.shields.io/badge/Antigravity-2.38%20%C2%B7%202.39-585b7c?style=flat-square" alt="Antigravity 2.38 and 2.39" />
    <img src="https://img.shields.io/badge/Node-%E2%89%A5%2022-355f6e?style=flat-square" alt="Node 22 or newer" />
    <img src="https://img.shields.io/badge/dependencies-zero-2f6f4f?style=flat-square" alt="Zero dependencies" />
    <img src="https://img.shields.io/badge/tests-76%20checks-2f6f4f?style=flat-square" alt="76 end-to-end checks" />
  </p>

  <p>
    <a href="https://zaidhossain.com/">Website</a> ·
    <a href="#install">Install</a> ·
    <a href="#features">Features</a> ·
    <a href="#the-cat">The cat</a> ·
    <a href="#how-it-works">How it works</a> ·
    <a href="#develop">Develop</a> ·
    <a href="#credits">Credits</a>
  </p>

  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset=".github/assets/hero.png" />
    <img src=".github/assets/hero.gif" alt="Antigravity with Bright Rainbow: two ink koi swim behind the page while a small black cat strolls along the top of the composer; the composer shows the Main Agent chip, the context gauge and the 5h and weekly limit cells." width="100%" />
  </picture>

  <sub>Recorded live in Antigravity (Solarized theme). Your chats and side panels stay exactly as they are; the plugin only adds to the page.</sub>
</div>

---

## Install

You need [Antigravity](https://antigravity.google/) with the `agy` command, and Node 22 or newer.

```powershell
git clone https://github.com/zahidhossin39/bright-rainbow.git
cd bright-rainbow
node daemon/main.mjs --install
```

This validates and installs the plugin with `agy plugin install`, then adds `--remote-debugging-port=0` to your Antigravity shortcuts. Open Antigravity the usual way and everything appears.

<details>
<summary><b>What happens if Antigravity starts without the flag</b></summary>

If a launch comes up without the flag (taskbar pin, Start search, auto-update relaunch), the sidecar notices within a couple of seconds and asks: **"Reopen Antigravity now with the plugin turned on?"** You only answer this once. After a Yes, it's remembered (`"autoRelaunch": true`) and later flagless launches reopen automatically with no box; set it to `false` to be asked again. On Yes, a small helper (`daemon/relaunch-helper.ps1`, started outside Antigravity's process tree) closes the windows normally, as if you clicked X, and reopens the app with the flag. It never force-kills: if the app won't close (for example, an unsaved-changes dialog), it gives up and tells you. The sidecar also adds the flag back to shortcuts each time it starts, because app updates can rewrite them.

To turn the prompt off, create `%LOCALAPPDATA%\bright-rainbow\settings.json` with `{"relaunchPrompt": false}`.
</details>

> **Security note:** `--remote-debugging-port=0` opens a DevTools port on 127.0.0.1. Any program already running as you on this PC could use that port to control Antigravity. [Uninstall](#uninstall) removes the flag.

---

## Features

### Ember slingshot effort picker

<table>
  <tr>
    <td width="50%" valign="top">
      <img src=".github/assets/effort.gif" alt="The effort game at the bottom of the model menu: the ember is pulled back, the aim guide arcs toward the XHigh tower, the shot flies and knocks the tower, and the header reads Extra High." width="100%" />
    </td>
    <td width="50%" valign="top">
      <img src=".github/assets/settings.png" alt="The settings panel opened from the gear: Sound, Calm and Koi toggles, Cat set to Off, Black or White, and Aim guide set to Short, Full or Off." width="100%" />
    </td>
  </tr>
</table>

Sits at the bottom of the model menu. Pull the ember back, aim, and release at one of the towers (Low, Med, High, XHigh): the tower you hit becomes the thinking effort. The dotted aim guide shows where the shot will land, and that is exactly what gets picked. A full pull reaches XHigh. You can also click a label or use the arrow keys. Five aimed direct hits in a row turn the ember gold.

The **gear** (Antigravity's own settings icon) holds Sound, Calm (no shake or sound, fewer effects, slower koi), Koi, Cat (Off / Black / White) and Aim guide (Short / Full / Off). Settings, and where the cat sits, **survive quitting and reopening Antigravity**: the daemon keeps them in `%LOCALAPPDATA%\bright-rainbow\ui-state.json` (the page's own storage starts empty on every launch, because its address changes).

### Context and usage HUD

<table>
  <tr>
    <td width="50%" valign="top">
      <img src=".github/assets/context-card.png" alt="Context window card: 60% used, 306K of 512K tokens; Compacts at 512K with 206K to go; Model max 1M with replies up to 262K; Last compacted: not yet; a breakdown bar for System, Tools, Skills and agents, and Conversation." width="100%" />
    </td>
    <td width="50%" valign="top">
      <img src=".github/assets/limits-card.png" alt="Usage limits card with two tanks: 5-hour at 96% and Weekly at 61%, each with a reset countdown, a pace marker and an On pace label, plus a forecast line." width="100%" />
    </td>
  </tr>
</table>

Lives in the composer, next to Turbo.

- **Context gauge:** the conversation's token use against the point where Antigravity compacts it. Click it for the full picture, all read from Antigravity's own model list, so nothing is hardcoded and new models show their own numbers:
  - **In use:** tokens and %.
  - **Compacts at:** Antigravity's working limit for this model (for example 512K for Gemini 4, 256K for Claude). When the conversation reaches it, older steps are summarised and usage drops.
  - **Model max:** what the model itself can take (for example 1M), and its longest reply.
  - **Last compacted:** when it last happened and how far usage dropped.
  - A breakdown: System, Tools, Skills & agents, Conversation. New kinds of context show under their own name.
- **5h and Wk limit cells:** fill to the remaining quota. Hover for the % left and reset time; click for tank cards with a pace forecast. Model groups (Gemini, Claude and GPT) get their own tabs.
- **Main Agent chip:** moved out of the model menu into the composer, with Antigravity's own agent icon. Lists your enabled agents and switches using Antigravity's own selector.
- **Tidier model menu:** View Usage, Main Agent and the upgrade banner are hidden (they come back when the plugin is removed).

### Fits any width

<img src=".github/assets/narrow.png" alt="A narrow window: the Main Agent chip and the compact HUD sit in a strip above the composer, and the model selector keeps its full name, Gemini 4 Neon Extra High." width="100%" />

The model selector is never squeezed out. As the composer narrows, the agent chip moves to a strip just above it, then the HUD goes compact, then moves up too. Widen the window again and everything goes back.

### Koi background

Two ink-brush koi swim behind the main panel (you can see them in the recording at the top): one solid, one outlined, like yin and yang. They sit behind the page content, so text stays on top and clicks pass straight through.

- **They really swim.** Each fish is drawn live, not played from an image: a chain of joints follows the head and a wave travels down the body, so they bend into turns, glide, and trail their fins.
- **They wander everywhere**, sometimes off one edge and back in from another. Every so often the two circle each other into a yin-yang, then drift apart.
- **They're shy.** Move the pointer close and the fish darts away.
- **Colours follow the theme:** pale ink on dark themes, dark ink on light ones. They are fainter inside a conversation than on the home screen.
- **Cost:** about 30 frames a second, and only the small area around each fish is redrawn (about 0.2 ms per frame on the test machine). The animation stops completely while the window is hidden or not focused, and with "reduce motion" turned on in the OS the fish are drawn once and stay still. Turn it off with **Koi** in the gear menu.

---

## The cat

Soot (black) or Snow (white, blue eyes) sits on the top edge of the composer. Pick the coat in the gear menu.

**Moves like a cat.** It has a real skeleton: body, head, tail and four legs, posed every frame. The legs follow a gait cycle driven by distance travelled, so a planted paw stays put while the body moves over it (no sliding feet). It walks when strolling, trots, and gallops when it sprints, picking the gait from its speed. It speeds up and slows down smoothly, stops exactly where it meant to, and brakes before turning around. Every so often it strolls along the edge, sometimes pausing halfway to look around, then sits facing the way it went. It walks around anything standing on the edge (workspace chips, the agent strip) so it never blocks a click. In between it stretches, licks a paw, looks around, swishes its tail, twitches an ear, and yawns before napping. Hover near it for a while and it gives you a slow blink.

**Reacts to you.** It watches your pointer, perks up while you type ("…" if you type for a long time), hops with a ♪ when you send a message, flinches at big slingshot hits, gets worried when a limit drops under 15%, and falls asleep after 30 s of quiet (move the pointer near it to wake it).

### Click it for emotes

**Laser dot.** The dot darts around (a hand holding a pointer trembles). Pupils go wide; the cat sprints after it, brakes and turns when it doubles back, rears up to bat at it when it's on the wall, then wiggles, pounces, and looks under its paws when it vanishes.

<img src=".github/assets/cat-laser.gif" alt="The cat sprinting after a red laser dot along the top of the composer, turning when the dot doubles back." width="100%" />

**Yarn ball.** The ball rolls in with real physics (gravity, bounces, spin, friction). The cat runs it down and bats it, chases it again (hooking it back when it's near a wall), and finally pounces and pins it.

<img src=".github/assets/cat-yarn.gif" alt="The cat chasing and batting a pink ball of yarn, then pouncing on it and sitting happily." width="100%" />

**Butterfly.** A butterfly wanders in on its own flight path. The cat watches, stalks low and slow toward it, wiggles its hips, and leaps at where the butterfly *will* be. It usually dodges ("?"); sometimes it settles on the cat's head before flying off.

<img src=".github/assets/cat-butterfly.gif" alt="The cat stalking a butterfly in a low crouch and leaping at it; the butterfly dodges, and later lands on the cat's head." width="100%" />

**Fish snack.** A fish drops in and bounces. The cat trots over, lowers its head, eats it in three bites, then sits and licks its lips.

<img src=".github/assets/cat-snack.gif" alt="A fish drops onto the composer edge; the cat trots over, eats it in three bites and sits with a heart." width="100%" />

**♥ Pet.** Hearts; pet a few times for a ♪ and a purr. Seven quick pets and it gets grumpy for a moment.

### Pick it up and put it anywhere

<img src=".github/assets/cat-drag.gif" alt="The cat is picked up from the composer, hangs by the scruff while carried, and lands upright on its feet in the middle of the page." width="60%" />

Drag it and it hangs by the scruff, swinging with how you move it. Let go near the composer's top edge and it jumps or drops back home; let go anywhere else and it lands right there and lives there (it strolls around its new spot). The spot is saved.

It costs nothing while idle: no animation loop, just one 1-second timer. Frames run only while it is doing something, and each emote cleans up after itself.

---

## How it works

```
Antigravity ──starts──▶ sidecars/daemon/sidecar.json ──▶ daemon/main.mjs (Node, no dependencies)
                                                          │  loopback-only CDP (127.0.0.1)
                                                          ▼
                              main workbench window ◀── injects client/ as one self-contained script
```

- **The daemon** reads `%APPDATA%\Antigravity\DevToolsActivePort`, connects over loopback-only CDP, finds the main workbench window and injects one script. It injects again when the page reloads, reconnects when the app restarts, and keeps your settings in a small state file.
- **`client/`** is the injected UI: plain DOM + SVG inside Shadow DOM, with no frameworks, `innerHTML`, `eval` or network calls.
  - **Effort:** reads `effortIndex` / `selectedModel` from the model selector's React props each time the panel opens, then commits through the raw `setSelectedModel` when the shot lands, so the menu stays open.
  - **Quota and model limits:** call the app's own in-renderer services (`retrieveUserQuotaSummary()`, `getAvailableModels()`). Quota polls every 30 s and pauses while the window is hidden or not focused.
- **Performance:** nothing animates while the slider or the cat is idle (the koi are the one continuous animation; see above for their cost and how to turn them off). Aiming redraws only on pointer events, and `requestAnimationFrame` runs only during flight, impact and the cat's actions. The tick that keeps everything mounted runs every 1.5 s.

For the full architecture, the debug-flag launch problem and how it was solved, and a checklist for building the next plugin like this, see [docs/HOW-IT-WORKS.md](docs/HOW-IT-WORKS.md).

### Project layout

```
assets/            plugin logo (used by Antigravity's plugin manager)
client/            the injected UI: effort game, HUD, cat, koi (plain JS + CSS)
daemon/            the Node sidecar: CDP connection, injection, install/uninstall, state file
sidecars/daemon/   sidecar.json, how Antigravity starts the daemon
tests/             end-to-end tests: headless Chrome + a mock workbench + the real daemon
tools/             dev helpers for the live app (eval, screenshot, click, frames)
docs/              HOW-IT-WORKS.md, and prototype/ (the web replica used to design the UI)
.github/assets/    screenshots and recordings used in this README
```

---

## Uninstall

```powershell
node daemon/main.mjs --uninstall
```

This removes the injected UI from open windows, strips the flag from your shortcuts and runs `agy plugin uninstall bright-rainbow`.

---

## Develop

```powershell
npm test                     # e2e: headless Chrome + mock workbench + the real daemon (76 checks)
npm run dev                  # live inject into running Antigravity, hot-reload on client/ edits
npm run state                # print injected state from the running app
npm run remove               # tear down the injected UI
node tools/eval.mjs "<js>"   # run an expression in the live window (debugging)
node tools/shot.mjs out.png  # screenshot the live window
node tools/click.mjs x y     # real mouse click in the live window
```

The tests cover Antigravity 2.38 and 2.39 data shapes, narrow layouts, settings surviving a restart, a check that the cat's planted paws never slide, drag-and-drop, and every emote.

## Limits

- It depends on Antigravity's internal DOM and React props (checked against 2.38.0 and 2.39.0; 2.39 moved the quota, agent and context data, and both layouts are supported). If a future update renames them, the features hide themselves instead of throwing errors.
- The native effort submenu is left in place. The slider sits beside it rather than replacing it.
- Models without effort tiers show a locked "Fixed" slider. Orchestrator planner effort isn't supported yet.

---

## Credits

| Collaborator | Role | Links |
|---|---|---|
| **Zaid Hossain** | Owner. Idea, design and engineering | [ZaidHossain.Com](https://zaidhossain.com) · [@zahidhossin39](https://github.com/zahidhossin39) |

> **Ownership & Rights:** Project rights, copyright, and license are held by **Zaid Hossain ([ZaidHossain.Com](https://zaidhossain.com))**, released under the MIT License. Not affiliated with Google or Antigravity.

## License

[MIT License](LICENSE) — Copyright (c) 2026 Zaid Hossain (ZaidHossain.Com)
