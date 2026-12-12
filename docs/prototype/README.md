# Prototype

A web replica of Antigravity's home screen, used to design plugin UI before it ships into `client/`.

```powershell
python -m http.server 5178 --bind 127.0.0.1 --directory docs/prototype
```

Then open http://127.0.0.1:5178. Pages opened straight from disk (`file://`) don't run the scripts in some viewers, so use the server.

- `slingshot.js`: the effort game ("Grit" the ember, wooden slingshot, one tower per effort level). It has no dependencies, so it can move into `client/` with only the React bridge added.
- `hud.js`: context-window gauge (uses each model's own limit) and usage-limit cells/tanks with pace forecast.
- `cat.js`: Soot, a vector cat on the composer that reacts to shots, typing, low limits and resets. Click to pet, drag to move.
- `app.js`: replica wiring (models on top, effort game at the bottom, Main Agent picker in the composer, lab panel).
- The **Prototype lab** panel (top right) toggles sound, shake, slow-mo, hit-stop, calm mode, the cat and the aim guide, adjusts gravity, and has test buttons (limit reset, golden ember). Use it to try options before they're built in.
- Debug handle: `window.__proto` (`game`, `settings`, `MODELS`).

## Easter egg

Five aimed direct hits in a row (drag-and-release shots only, not label clicks) turn the ember gold until you miss.
