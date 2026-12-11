# Bright Rainbow

Antigravity plugin that adds a game-like effort picker, a live usage HUD, a small cat on the composer and ink koi swimming in the background.

## Features

- **Ember slingshot effort picker:** sits at the bottom of the model menu. Pull the ember back, aim and release at one of the towers (Low, Med, High, XHigh); the tower you hit becomes the thinking effort. The dotted aim guide shows where the shot will land, and that is exactly what gets picked. A full pull reaches XHigh. You can also click a label or use the arrow keys. Five aimed direct hits in a row turn the ember gold.
- **Settings gear** in the Thinking effort header (Antigravity's own settings icon): Sound, Calm (no shake or sound, fewer effects, slower koi), Koi, Cat (Off / Black / White) and Aim guide (Short / Full / Off). Settings, and where the cat sits, survive quitting and reopening Antigravity: the daemon keeps them in `%LOCALAPPDATA%\bright-rainbow\ui-state.json` (the page's own storage starts empty on every launch, because its address changes).
- **Usage HUD** in the composer, next to Turbo:
  - **Context gauge:** the conversation's token use against the point where Antigravity compacts it. Click it for the full picture, all read from Antigravity's own model list (nothing hardcoded, so new models show their own numbers):
    - **In use:** tokens and %.
    - **Compacts at:** Antigravity's working limit for this model (for example 512K for Gemini 4, 256K for Claude). When the conversation reaches it, older steps are summarised and usage drops.
    - **Model max:** what the model itself can take (for example 1M), and its longest reply.
    - **Last compacted:** when it last happened and how far usage dropped (or "Earlier in this conversation" when Antigravity reports it).
    - A breakdown: System, Tools, Skills & agents, Conversation (new kinds of context show under their own name).
  - **5h and Wk limit cells:** fill to the remaining quota. Hover for the % left and reset time; click for tank cards with a pace forecast.
- **Main Agent chip:** moved out of the model menu into the composer, with Antigravity's own agent icon. Lists your enabled agents and switches using Antigravity's own selector.
- **Fits any width:** the model selector is never squeezed out. As the composer narrows, the agent chip moves to a strip just above the composer, then the HUD goes compact, then moves up too. Widen it again and everything goes back.
- **Tidier model menu:** View Usage, Main Agent and the upgrade banner are hidden (they come back when the plugin is removed).

## Koi background

Two ink-brush koi swim behind the main panel: one solid, one outlined, like yin and yang. They sit behind the page content, so text stays on top and clicks pass straight through.

- **They really swim.** Each fish is drawn live, not played from an image: a chain of joints follows the head and a wave travels down the body, so they bend into turns, glide, and trail their fins.
- **They wander everywhere**, sometimes off one edge and back in from another. Every so often the two circle each other into a yin-yang, then drift apart.
- **They're shy.** Move the pointer close and the fish darts away.
- **Colours follow the theme:** pale ink on the dark theme, dark ink on the light one. They are fainter inside a conversation than on the home screen.
- **Cost:** about 30 frames a second, and only the small area around each fish is redrawn (about 0.2 ms per frame on the test machine). The animation stops completely while the window is hidden or not focused, and with "reduce motion" turned on in the OS the fish are drawn once and stay still. Turn it off with **Koi** in the gear menu.

## The cat

Soot (black) or Snow (white, blue eyes) sits on the top edge of the composer. Pick the coat in the gear menu.

**Moves like a cat.** It has a real skeleton: body, head, tail and four legs posed every frame. The legs follow a gait cycle driven by distance travelled, so a planted paw stays put while the body moves over it (no sliding feet). It walks when strolling, trots, and gallops when it sprints, picking the gait from its speed; it speeds up and slows down smoothly, stops exactly where it meant to, and brakes before turning around. Every so often it strolls along the edge, sometimes pausing halfway to look around, then sits facing the way it went. It walks around anything standing on the edge (workspace chips, the agent strip) so it never blocks a click. In between it stretches, licks a paw, looks around, swishes its tail, twitches an ear, and yawns before napping. If you hover near it for a while it gives you a slow blink.

**Pick it up.** Drag it and it hangs by the scruff, swinging with how you move it. Let go near the composer's top edge and it jumps or drops back home; let go anywhere else and it lands right there and lives there (it strolls around its new spot). The spot is saved.

**Reacts to you.** It watches your pointer, perks up while you type ("…" if you type for a long time), hops with a ♪ when you send a message, flinches at big slingshot hits, gets worried when a limit drops under 15%, and falls asleep after 30 s of quiet (move the pointer near it to wake it).

**Click it for emotes:**

| Emote | What happens |
| --- | --- |
| ♥ Pet | Hearts; pet a few times for a ♪ and a purr. Seven quick pets and it gets grumpy for a moment. |
| Butterfly | A butterfly wanders in on its own flight path. The cat watches, stalks low and slow toward it, wiggles its hips, and leaps at where the butterfly *will* be. It usually dodges ("?"); sometimes it settles on the cat's head before flying off. |
| Yarn ball | A ball rolls in with real physics (gravity, bounces, spin, friction). The cat runs it down and bats it, chases it again (hooking it back when it's near a wall), and finally pounces and pins it. |
| Laser dot | A red dot darts around (a hand holding a pointer trembles). Pupils go wide; the cat sprints after it, brakes and turns when it doubles back, rears up to bat at it when it's on the wall, then wiggles and pounces and looks under its paws when it vanishes. |
| Fish snack | A fish drops in and bounces. The cat trots over, lowers its head, eats it in three bites, then sits and licks its lips. |

It costs nothing while idle: no animation loop, just one 1-second timer. Frames run only while it is doing something, and each emote cleans up after itself.

## How it works

- `sidecars/daemon/sidecar.json`: Antigravity starts and supervises `daemon/main.mjs`, a Node script with no dependencies (Node ≥ 22).
- The daemon reads `%APPDATA%\Antigravity\DevToolsActivePort`, connects to the app over **loopback-only** CDP, finds the main workbench window and injects one self-contained script. It injects again when the page reloads and reconnects when the app restarts.
- `client/` is the injected UI: plain DOM + SVG inside Shadow DOM, with no frameworks, `innerHTML`, `eval` or network calls.
  - Effort: reads `effortIndex` / `selectedModel` from the model selector's React props once each time the panel opens, then commits through the raw `setSelectedModel` when the shot lands, so the menu stays open.
  - Quota: calls the app's own in-renderer `retrieveUserQuotaSummary()`. It polls every 30 s and pauses while the window is hidden or not focused.
- Performance: nothing animates while the slider or the cat is idle (the koi background is the one continuous animation; see above for its cost and how to turn it off). Aiming redraws only on pointer events, and `requestAnimationFrame` runs only during flight and impact. The tick that keeps both features mounted runs every 1.5 s and costs two `querySelector` calls.

## Install

```powershell
node daemon/main.mjs --install
```

This validates and installs the plugin with `agy plugin install`, then adds `--remote-debugging-port=0` to your Antigravity shortcuts.

After that, open Antigravity the usual way. If a launch comes up without the flag (taskbar pin, Start search, auto-update relaunch), the sidecar notices within a couple of seconds and asks: **"Reopen Antigravity now with the plugin turned on?"** You only answer this once. After a Yes, it's remembered (`"autoRelaunch": true`) and later flagless launches reopen automatically with no box; set it to `false` to be asked again. On Yes, a small helper (`daemon/relaunch-helper.ps1`, started outside Antigravity's process tree) closes the windows normally, as if you clicked X, and reopens the app with the flag. It never force-kills: if the app won't close (for example, an unsaved-changes dialog), it gives up and tells you. The sidecar also adds the flag back to shortcuts each time it starts, because app updates can rewrite them.

To turn the prompt off, create `%LOCALAPPDATA%\bright-rainbow\settings.json` with `{"relaunchPrompt": false}`.

> Security note: `--remote-debugging-port=0` opens a DevTools port on 127.0.0.1. Any program already running as you on this PC could use that port to control Antigravity. The uninstall below removes the flag.

## Uninstall

```powershell
node daemon/main.mjs --uninstall
```

This removes the injected UI from open windows, strips the flag from your shortcuts and runs `agy plugin uninstall bright-rainbow`.

## Develop

```powershell
npm test                 # e2e: headless Chrome + mock workbench + the real daemon (75 checks, including Antigravity 2.39 data shapes, narrow layouts, a paw-skating check and drag-and-drop)
npm run dev              # live inject into running Antigravity, hot-reload on client/ edits
npm run state            # print injected state from the running app
npm run remove           # tear down the injected UI
node tools/eval.mjs "<js>"   # run an expression in the live window (debugging)
node tools/shot.mjs out.png # screenshot the live window
node tools/click.mjs x y     # real mouse click in the live window
```

## Limits

- It depends on Antigravity's internal DOM and React props (checked against 2.38.0 and 2.39.0; 2.39 moved the quota, agent and context data, and both layouts are supported). If a future update renames them, the features hide themselves instead of throwing errors.
- The native effort submenu is left in place. The slider sits beside it rather than replacing it.
- Models without effort tiers show a locked "Fixed" slider. Orchestrator planner effort isn't supported yet.

## Deep dive

See [docs/HOW-IT-WORKS.md](docs/HOW-IT-WORKS.md) for the full architecture, the debug-flag launch problem and how it was solved, and a checklist for building the next plugin like this.

## License

MIT. See [LICENSE](LICENSE). Not affiliated with Google or Antigravity.
