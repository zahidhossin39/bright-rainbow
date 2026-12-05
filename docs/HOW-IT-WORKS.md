# How Bright Rainbow works (and how to build the next one)

Notes for future me: everything learned building an Antigravity UI plugin that injects into the live app, on Windows. Checked against Antigravity 2.38.0 (Electron), December 2026.

## 1. The big picture

```
Antigravity.exe --remote-debugging-port=0      (flag is REQUIRED, see section 3)
   │  writes %APPDATA%\Antigravity\DevToolsActivePort  (port + ws path)
   │
   ├─ starts our sidecar (plugin.json → sidecars/daemon/sidecar.json)
   │     daemon/main.mjs  (plain Node, zero deps)
   │        reads DevToolsActivePort → connects CDP on 127.0.0.1 only
   │        finds the workbench window → injects client/*.js (one IIFE)
   │        re-injects on reload, reconnects on app restart
   │
   └─ the injected UI (Shadow DOM, no innerHTML/eval) reads the app's own
      React props / in-renderer clients to drive the slider and quota chips
```

There's no official UI-extension API. The trick is: **the app's own debug port + a sidecar that the app itself starts**.

## 2. Plugin registration

- Plugins are registered in `~/.gemini/config/config.json` → `"plugins"` (there is no plugins.json).
- `agy plugin validate --strict <dir>`, `agy plugin install <dir>`, `agy plugin uninstall <name>`.
- Install **copies** the plugin to `~/.gemini/config/plugins/<name>/`. The sidecar runs from that copy, not the repo.
- Sidecar: `sidecars/<x>/sidecar.json` with `command`, `args` (relative to the sidecar dir), `restart_policy: "always"`. Antigravity runs it with its own exe in node mode (`Antigravity.exe --import=...sidecar_sdk... main.mjs`).

**Gotchas**
- Never uninstall/reinstall while Antigravity is open: the running sidecar locks the folder, uninstall half-completes (files and config entry gone, folder left), install then fails "Access is denied". Quit the app first. For a quick code update while it runs, copying single changed files into the installed copy works.
- `execFileSync('agy', args, { shell: true })` on Windows doesn't quote args, so paths with spaces break. Quote them yourself.
- `agy plugin install` can fail once with a transient "Access is denied" on rename (antivirus scanning the temp copy). Retry once.

## 3. The debug flag: the hard part

Antigravity only opens its debug port when `--remote-debugging-port=0` is on **its command line**. I read the app's startup code (`resources/app.asar` → `dist/main.js`): it only calls `app.commandLine.hasSwitch('remote-debugging-port')`. There is no setting, env var or argv.json that turns it on. When launched without it, the app even deletes a stale `DevToolsActivePort` file.

So every way of opening the app must pass the flag:

| Launch path | Where it lives | Handled by |
|---|---|---|
| Start Menu | `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Antigravity.lnk` | shortcut patch |
| **Taskbar pin** | `%APPDATA%\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar\Antigravity.lnk` (**hidden folder**) | shortcut patch (needs `-Force`) |
| Desktop / Start pins | Desktop folders, `User Pinned\StartMenu`, `ImplicitAppShortcuts` | shortcut patch |
| `antigravity://` link opening a closed app | `HKCU\Software\Classes\antigravity\shell\open\command` | relaunch fallback (the app rewrites this key on every start, so patching is pointless) |
| Auto-update relaunch | installer may rewrite shortcuts | sidecar re-patches shortcuts each start + fallback |

### The bug that made it "need a restart every time"
The taskbar pin lives in a **hidden** folder (`Quick Launch\User Pinned`). `Get-ChildItem -Recurse` skips hidden folders unless you add `-Force`, so the installer patched the Start Menu shortcut but never the taskbar pin. It looked like "Windows ignores shortcut arguments". It doesn't: the pin simply had none.

**Lesson:** when hunting `.lnk` files, always use `Get-ChildItem -Recurse -Force`, and check `User Pinned\TaskBar` explicitly. To inspect a shortcut:
```powershell
$l = (New-Object -ComObject WScript.Shell).CreateShortcut("<path>.lnk"); $l.TargetPath; $l.Arguments
```
Saving through `WScript.Shell` keeps the shortcut's AppUserModelID (`electron.app.Antigravity`), so the pin still groups with the running window.

Only touch shortcuts whose target matches `\antigravity\Antigravity.exe`. The **Antigravity IDE** is a separate app and must be left alone.

### Safety net: one-click → automatic relaunch
The sidecar starts even on a flagless launch, so it can fix things (`daemon/relaunch.mjs`):
1. Find the main process: `Antigravity.exe` whose command line has neither `--type=` (renderer/GPU) nor `--import=` (sidecars).
2. If its command line lacks the flag: the first time, show a Yes/No box (`WScript.Shell.Popup`, flags 4+32+4096 = Yes/No, question icon, topmost).
3. On Yes, save `{"autoRelaunch": true}` in `%LOCALAPPDATA%\bright-rainbow\settings.json`. Later bare launches relaunch with no box.
4. The relaunch is done by `daemon/relaunch-helper.ps1`, **started through WMI** (`Win32_Process.Create`) so it isn't a child of Antigravity and survives the app closing. It calls `CloseMainWindow()` in a loop (polite, like clicking X), waits for exit, never force-kills, waits for the single-instance lock to be released, then starts the exe with the flag.
5. It remembers each launch (`pid@startTime` in `prompted.json`), so one launch is never handled twice.

With the taskbar pin fixed, this fallback should almost never run.

The idea came from reading [RMvdesi/obsidian-prism](https://github.com/RMvdesi/obsidian-prism) (`installer/watcher`, `installer/common/CdpClient.cs`): shortcut patching + a watcher that offers a relaunch. That repo is GPL-3.0, so I reimplemented the idea rather than copying code. Our version needs no separate always-on watcher because the sidecar already runs on bare launches.

## 4. CDP connection

- Connect to the **browser-level** websocket from `DevToolsActivePort` (loopback only, refuse anything else).
- `Target.setDiscoverTargets` → for each page `Target.attachToTarget {flatten: true}` → `Runtime.enable`.
- Inject on `Runtime.executionContextCreated` where `auxData.isDefault && frameId === targetId`. That covers first load **and** every reload.
- Plus a `Target.getTargets` rescan every 5s, for windows whose title arrives late.
- Workbench page: URL `https://127.0.0.1:<port>/c/...` and title ending " - Antigravity" (not `vscode-file://`). Skip devtools, about:, chrome-extension:, launchpad, etc.
- The port file can be stale after a crash: treat ECONNREFUSED as "not running" and retry with backoff.

## 5. Finding the app's internals

From the DOM element, walk the React fiber (`__reactFiber$...` key) up through `.return`, reading `memoizedProps`:
- Model selector: `[data-testid=model-selector-trigger]`. Ancestors carry `effortIndex: Map<base, Map<tier, option>>`, `selectedModel`, `setSelectedModel`, `setIsOpen`. The **innermost** `setSelectedModel` also closes the menu; the **outermost** is the raw setter (use that one to keep the menu open). Tiers are low/medium/high/xhigh.
- Quota: BFS from the root `__reactContainer$` for an object with `retrieveUserQuotaSummary()`. The response's `groups[].buckets[]` have `window: '5h'|'weekly'`, `remaining.value` (a fraction) and `resetTime.seconds`.
- Composer footer: `.agy-composer-footer` / `[data-testid=input-box-bottom-toolbar]`. Skip the home screen (`.agy-home`).
- Theme: body classes `theme-dark dark`.
- Panel: `[data-testid=model-selector-panel]`.

How I found these: connect to the live app over CDP and run probe scripts with `Runtime.evaluate` (see `tests/` and the probes in section 8). To read the app's own code, extract `resources/app.asar`: the header is JSON at offset 16 (size at byte 12), and file data starts at `8 + uint32@4`.

## 6. Client rules that kept it fast and safe

- One idempotent IIFE; `VERSION` = hash of the client files. If an old version is present, destroy it and replace.
- Shadow DOM hosts plus constructable stylesheets: no style leaks either way.
- No `innerHTML`, `eval` or `new Function` (the e2e test greps for them).
- Nothing animates at idle; `requestAnimationFrame` runs only during flight/impact.
- Polls pause while the window is hidden or blurred.
- `stopPropagation` on our events so the host menu doesn't react.
- `window.__brightRainbow` exposes `destroy()`, `state()` and `debug` for testing.
- If the internals aren't found, hide; never throw.

## 7. Testing

- `npm test` runs:
  - `tests/e2e.mjs`: a mock workbench with fake React fibers, headless **Chrome** (`--disable-extensions`), and the real daemon. 34 checks.
  - `tests/relaunch-logic.test.mjs`: the decision table for the relaunch fallback, with faked process/prompt/spawn.
  - `tests/shortcuts.test.mjs`: patching a pin inside a hidden folder, AppUserModelID kept, other apps untouched, undo.
- `npm run test:relaunch-helper`: runs the real helper on Character Map through WMI.
- Headless **Edge** on this PC opens unrelated pages (sync dialog, vpchar.com), so use Chrome for CDP tests.
- Live checks: `npm run state` prints the injected state from the running app; `npm run dev` hot-reloads `client/`.
- Env switches for tests: `BR_DEVTOOLS_FILE`, `BR_NO_RELAUNCH_PROMPT=1`, `BR_NO_SHORTCUT_FIX=1`, `BR_SHORTCUT_DIRS`, `BR_STATE_DIR`, `BR_MOCK_PROMPT`.

## 8. Checklist for the next plugin like this

1. Scaffold: `plugin.json` + `sidecars/<x>/sidecar.json` → a zero-dependency Node daemon. Validate with `agy plugin validate --strict`.
2. Copy the CDP layer (`daemon/cdp.mjs`, the `Injector` in `daemon/main.mjs`) and the injection rule from section 4.
3. Probe the live app (started with the flag) to find the DOM hooks and React props you need. Write them down.
4. Build the UI in Shadow DOM, following the rules in section 6.
5. Build a mock page with fake fibers and an e2e test **before** touching the live app.
6. Installer: patch **every** `.lnk` for the exe (`-Force`, including `User Pinned\TaskBar`) and re-patch on each sidecar start.
7. Keep the relaunch fallback (`relaunch.mjs` + `relaunch-helper.ps1`) for the launch paths you can't patch.
8. Quit the app before `agy plugin install`.
9. Live check with `npm run state`, then click the **taskbar** icon and confirm the main process command line contains the flag:
   ```powershell
   Get-CimInstance Win32_Process -Filter "Name='Antigravity.exe'" | ? { $_.CommandLine -notmatch '--type=|--import=' } | select CommandLine
   ```

## Security note
`--remote-debugging-port=0` opens a debug port on 127.0.0.1. Any program already running as you could control the app through it. `node daemon/main.mjs --uninstall` strips the flag from every shortcut, including pins.
