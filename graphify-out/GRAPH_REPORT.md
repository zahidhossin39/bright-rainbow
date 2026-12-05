# Graph Report - bright-rainbow  (2026-12-05)

## Corpus Check
- Corpus is ~13,380 words - fits in a single context window. You may not need a graph.

## Summary
- 153 nodes · 239 edges · 15 communities (8 shown, 7 thin omitted)
- Extraction: 95% EXTRACTED · 5% INFERRED · 0% AMBIGUOUS · INFERRED: 13 edges (avg confidence: 0.87)
- Token cost: 88,547 input · 0 output

## Community Hubs (Navigation)
- Daemon & Injector
- Relaunch Decision Logic
- CDP Target Filter & Tests
- Package Scripts
- E2E Test Harness
- Debug-Flag Architecture Docs
- Installer & Shortcut Patching
- Payload Builder
- CDP Client
- Relaunch Helper & Fallback
- Client Core Namespace
- Quota Chips
- Effort Slider

## God Nodes (most connected - your core abstractions)
1. `Cdp` - 10 edges
2. `Injector` - 10 edges
3. `connect()` - 10 edges
4. `scripts` - 10 edges
5. `main()` - 9 edges
6. `runForever()` - 8 edges
7. `oneShot()` - 6 edges
8. `shortcuts()` - 5 edges
9. `log()` - 5 edges
10. `buildPayload()` - 5 edges

## Surprising Connections (you probably didn't know these)
- `Bright Rainbow Logo (three rainbow arcs)` --semantically_similar_to--> `Slingshot Thinking-Effort Slider`  [INFERRED] [semantically similar]
  assets/logo.svg → README.md
- `CDP Connection & Injection Rule` --references--> `Injector`  [EXTRACTED]
  docs/HOW-IT-WORKS.md → daemon/main.mjs
- `Reopen-with-flag Prompt (autoRelaunch)` --semantically_similar_to--> `Automatic Relaunch Fallback`  [INFERRED] [semantically similar]
  README.md → docs/HOW-IT-WORKS.md
- `No-animation-at-idle Performance` --semantically_similar_to--> `Client Safety/Speed Rules (Shadow DOM, no innerHTML)`  [INFERRED] [semantically similar]
  README.md → docs/HOW-IT-WORKS.md
- `Fake effortIndex / setSelectedModel Fibers` --conceptually_related_to--> `Slingshot Thinking-Effort Slider`  [INFERRED]
  tests/mock-workbench.html → README.md

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Debug-flag launch-path fixes** — docs_how_it_works_remote_debugging_flag, docs_how_it_works_shortcut_patch, docs_how_it_works_hidden_taskbar_pin_bug, docs_how_it_works_relaunch_fallback, daemon_relaunch, daemon_relaunch_helper_ps1_daemon_relaunch_helper [EXTRACTED 1.00]
- **Sidecar CDP injection pipeline** — daemon_main, daemon_main_injector, daemon_cdp, docs_how_it_works_cdp_injection, docs_how_it_works_react_fiber_walk [INFERRED 0.85]
- **E2E testing against mock workbench** — tests_e2e, tests_mock_workbench_page, tests_mock_workbench_fake_effort_index, tests_mock_workbench_fake_quota_client [INFERRED 0.85]

## Communities (15 total, 7 thin omitted)

### Community 0 - "Daemon & Injector"
Cohesion: 0.25
Nodes (12): devToolsPortFile(), readDevToolsPort(), args, connect(), Injector, log(), main(), oneShot() (+4 more)

### Community 1 - "Relaunch Decision Logic"
Cohesion: 0.14
Nodes (14): ask(), findMainProcess(), HERE, maybeOfferRelaunch(), HELPER, PROMPTED, promptEnabled(), ps() (+6 more)

### Community 2 - "CDP Target Filter & Tests"
Cohesion: 0.13
Nodes (8): isWorkbenchTarget(), calls, dir, same, args(), pinned, ps(), root

### Community 3 - "Package Scripts"
Cohesion: 0.11
Nodes (17): description, engines, node, name, private, scripts, dev, inject (+9 more)

### Community 4 - "E2E Test Harness"
Cohesion: 0.12
Nodes (12): browser, BROWSERS, daemon, devtools, exe, HERE, html, OUT (+4 more)

### Community 5 - "Debug-Flag Architecture Docs"
Cohesion: 0.15
Nodes (5): Bright Rainbow Logo (three rainbow arcs), How Bright Rainbow Works, retrieveUserQuotaSummary(), Bright Rainbow Plugin, Mock Workbench Page

### Community 6 - "Installer & Shortcut Patching"
Cohesion: 0.44
Nodes (8): agy(), install(), linuxShortcuts(), PS_SHORTCUTS, say(), shortcuts(), uninstall(), windowsShortcuts()

### Community 7 - "Payload Builder"
Cohesion: 0.22
Nodes (6): CLIENT_DIR, REMOVE_SCRIPT, ROOT, SCRIPTS, STATE_SCRIPT, STYLES

## Knowledge Gaps
- **2 isolated node(s):** `obsidian-prism (inspiration)`, `Bright Rainbow Logo (three rainbow arcs)`
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 76 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **7 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Cdp` connect `CDP Client` to `Daemon & Injector`, `CDP Target Filter & Tests`, `E2E Test Harness`?**
  _High betweenness centrality (0.071) - this node is a cross-community bridge._
- **Are the 2 inferred relationships involving `connect()` (e.g. with `.open()` and `.start()`) actually correct?**
  _`connect()` has 2 INFERRED edges - model-reasoned connections that need verification._
- **What connects `obsidian-prism (inspiration)`, `Bright Rainbow Logo (three rainbow arcs)` to the rest of the system?**
  _2 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Relaunch Decision Logic` be split into smaller, more focused modules?**
  _Cohesion score 0.14210526315789473 - nodes in this community are weakly interconnected._
- **Why does `Automatic Relaunch Fallback` connect `Relaunch Helper & Fallback` to `Relaunch Decision Logic`?**
  _High betweenness centrality (0.053) - this node is a cross-community bridge._
- **Should `CDP Target Filter & Tests` be split into smaller, more focused modules?**
  _Cohesion score 0.13450292397660818 - nodes in this community are weakly interconnected._
- **Why does `Injector` connect `Daemon & Injector` to `Client Rules & Checklist`?**
  _High betweenness centrality (0.052) - this node is a cross-community bridge._