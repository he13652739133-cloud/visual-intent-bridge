# Visual Intent Bridge v0.1.6

v0.1.6 focuses on turning VIB from an editable SVG prototype into a traceable local research-figure workflow. Direct manipulation remains authoritative, while AI planning, local analysis, result rendering, provenance, and validation now have explicit boundaries.

## Highlights

- **Direct editing feels closer to a normal graphics editor.** Text can be edited in place, dense points and thin lines have dedicated hit logic, series can be split for point-level editing, and users can insert text, shapes, lines, and arrows.
- **Large scientific figures stay editable.** Large Figure Mode preserves every SVG primitive while representing dense series as data layers. Users can drill into one point or a nearby subset, edit them independently, reattach them with sparse overrides, save/reopen projects, and export the final SVG.
- **Data and analysis are first-class artifacts.** CSV/XLSX files are handled as local working copies; R, Python, and Stata can execute real analyses; transform, analysis, and figure steps are connected through content-addressed artifact manifests and run-level ledgers.
- **Result figures do not silently recompute statistics.** Coefficient, forest, event-study, descriptive-summary, and fixed-effect-trend figures use render-only FigureSpecs and deterministic renderers when the requested visual structure is fully locked.
- **Semantic ambiguity is handled before execution.** Intent Grill, Semantic Contract, FigureSpec, and executor-side validators distinguish semantic completeness from execution readiness and fail closed when a renderer tries to change the statistical meaning.
- **AI orchestration is provider-agnostic.** Planner/action-graph logic is separated from provider transport; DeepSeek/Ark/OpenAI-compatible text backends and DeepSeek/Qwen vision routes can share the same VIB semantic validation layer.
- **Reference-image workflows are safer.** Style-only mode uses a filtered style capsule, visual review can compare reference and target observations, and automatic repair only replaces the current figure when the re-review shows a meaningful improvement.
- **Workspace semantics are clearer.** Conversations are user-managed and local; projects, templates, preferences, data lineage, and conversations no longer share the same persistence semantics. Lab Glass is now the fixed UI baseline.

## Release QA

The release candidate was validated with the existing scientific-figure stress corpus plus a final real Electron handtest. The final handtest opened and edited a real event-study SVG, exercised inline text editing, pointer drag and Undo, saved/reopened a project, opened a 5,000-primitive Large Figure and drilled into a single point, then mounted a real `x/y` CSV, ran local OLS, and rendered a coefficient figure from the resulting analysis artifact without re-estimation.

The repository now uses five focused product demos under `docs/assets/demo-*.gif`: direct editing, selection-aware AI, the analysis-to-figure loop, layout-template transfer, and Large Figure drilldown. Each demo is recorded from the real Electron app and rendered as a separate short story instead of one release-QA montage.

## Media

- [Product website](https://he13652739133-cloud.github.io/visual-intent-bridge/)
- [23-second overview video](https://github.com/he13652739133-cloud/visual-intent-bridge/releases/download/v0.1.6/vib-overview-wechat.mp4)
- Individual MP4 demos are attached to this release alongside the GIF versions for easier sharing in chat apps and presentations.

## Known boundaries

- VIB is an orchestration and editing layer, not a replacement for R, Python, Stata, MATLAB, Illustrator, or Figma.
- MATLAB does not yet have the same complete generation/round-trip path as R/Python.
- Large Figure Mode intentionally manages dense primitives through data-layer proxies; users drill down when they need point-level control.
- Vision quality still depends on the configured provider and the density of labels/lines in the source figure; the router keeps Qwen/crop fallbacks for high-risk cases.
- Project reopening currently does not restore every recent analysis/pending Intent Grill session across application restarts.

## Upgrade notes

No migration command is required. Existing SVG files remain normal SVG. Existing `.vib-project.json`, templates, and local preferences continue to use the same local-file workflow; v0.1.6 adds richer workspace/provenance fields when new projects and outcomes are created.
