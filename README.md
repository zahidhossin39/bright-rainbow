# Bright Rainbow

Antigravity plugin with exactly three features:

1. **Slingshot thinking-effort slider** inside the built-in Model Selector panel (pull back, aim, release; or click a label / use arrow keys).
2. **5-hour quota chip** (`5h 49%`) in the composer footer.
3. **Weekly quota chip** (`Wk 53%`) in the composer footer. Hover a chip to see the reset countdown, click it for a card with every quota group and a pace hint.

## How it works

- `sidecars/daemon/sidecar.json`: Antigravity starts and supervises `daemon/main.mjs`, a Node script with no dependencies (Node ≥ 22).
- The daemon reads `%APPDATA%\Antigravity\DevToolsActivePort`, connects to the app over **loopback-only** CDP, finds the main workbench window and injects one self-contained script. It injects again when the page reloads and reconnects when the app restarts.
- `client/` is the injected UI: plain DOM + SVG inside Shadow DOM, with no frameworks, `innerHTML`, `eval` or network calls.
  - Effort: reads `effortIndex` / `selectedModel` from the model selector's React props once each time the panel opens, then commits through the raw `setSelectedModel` when the shot lands, so the menu stays open.
  - Quota: calls the app's own in-renderer `retrieveUserQuotaSummary()`. It polls every 30 s and pauses while the window is hidden or not focused.
- Performance: nothing animates while the slider is idle. Aiming redraws only on pointer events, and `requestAnimationFrame` runs only during flight and impact. The tick that keeps both features mounted runs every 1.5 s and costs two `querySelector` calls.

## Install

```powershell
node daemon/main.mjs --install
```

This validates and installs the plugin with `agy plugin install`, then adds `--remote-debugging-port=0` to your Antigravity shortcuts. **Fully quit Antigravity and relaunch it from its shortcut.**

> Security note: `--remote-debugging-port=0` opens a DevTools port on 127.0.0.1. Any program already running as you on this PC could use that port to control Antigravity. The uninstall below removes the flag.

## Uninstall

```powershell
node daemon/main.mjs --uninstall
```

This removes the injected UI from open windows, strips the flag from your shortcuts and runs `agy plugin uninstall bright-rainbow`.

## Develop

```powershell
npm test                 # e2e: headless Chrome + mock workbench + the real daemon (34 checks)
npm run dev              # live inject into running Antigravity, hot-reload on client/ edits
npm run state            # print injected state from the running app
npm run remove           # tear down the injected UI
```

## Limits

- It depends on Antigravity's internal DOM and React props (checked against 2.38.0). If a future update renames them, the features hide themselves instead of throwing errors.
- The native effort submenu is left in place. The slider sits beside it rather than replacing it.
- Models without effort tiers show a locked "Fixed" slider. Orchestrator planner effort isn't supported yet.
