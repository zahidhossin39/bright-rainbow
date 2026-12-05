# Prototype

A web replica of Antigravity's home screen, used to design plugin UI before it ships into `client/`.

```powershell
python -m http.server 5178 --bind 127.0.0.1 --directory prototype
```

Then open http://127.0.0.1:5178. Pages opened straight from disk (`file://`) don't run the scripts in some viewers, so use the server.

- `slingshot.js`: the effort game ("Grit" the ember, wooden slingshot, one tower per effort level). It has no dependencies, so it can move into `client/` with only the React bridge added.
- `hud.js`: context-window gauge (uses each model's own limit) and usage-limit cells/tanks with pace forecast.
- `app.js`: replica wiring (models on top, effort game at the bottom, Main Agent picker in the composer, lab panel).
- The **Prototype lab** panel (top right) toggles sound, shake, slow-mo, hit-stop and the aim guide, and adjusts gravity. Use it to try options before they're built in.
- Debug handle: `window.__proto` (`game`, `settings`, `MODELS`).
