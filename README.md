# Visual Intent Bridge

## The missing return path from manual figure edits back to AI and code.

R, Python or AI generates the plot. You polish it by hand. Normally, that is where the pipeline breaks.

Visual Intent Bridge keeps those manual edits in the workflow: open the real SVG, move objects, edit text, select a series, then let AI / R / Python continue from the figure you actually changed.

```text
AI / R / Python → editable SVG → direct edit → structured intent → AI / R / Python
```

**Editing is prompting.** Point at the thing you mean, change it directly, and keep going.

[Website](https://he13652739133-cloud.github.io/visual-intent-bridge/) · [v0.1.6 Release](https://github.com/he13652739133-cloud/visual-intent-bridge/releases/tag/v0.1.6) · [23s overview video](https://github.com/he13652739133-cloud/visual-intent-bridge/releases/download/v0.1.6/vib-overview-wechat.mp4)

## See the loop

### 1. Edit the result directly

Click the real SVG objects, move them, edit text in place, resize, align, recolor and reorder — without flattening the figure into an image.

<p align="center">
  <img src="docs/assets/demo-direct-edit.gif" alt="Direct scientific SVG editing" width="1100" />
</p>

### 2. Point first. Then ask AI.

Select the exact point, line, label or group you mean. AI receives that selection as context and applies a local delta instead of regenerating the whole figure.

<p align="center">
  <img src="docs/assets/demo-selection-ai.gif" alt="Selection-aware AI editing" width="1100" />
</p>

### 3. Data → analysis → result figure → edit

Attach CSV/XLSX, run real local R/Python/Stata analysis, render from the saved analysis artifact, then keep editing the SVG. Result renderers do not silently fit another model behind your back.

<p align="center">
  <img src="docs/assets/demo-analysis-loop.gif" alt="Data analysis to editable result figure" width="1100" />
</p>

### 4. Move the layout once. Reuse it on the next figure.

Save a layout as a template and apply it to a related figure. VIB transfers layout and grouping while keeping the target figure's own data, text and visual content.

<p align="center">
  <img src="docs/assets/demo-template-transfer.gif" alt="Layout template transfer" width="1100" />
</p>

## What is different here?

### The canvas is not the end of the pipeline

Traditional workflows look like this:

```text
code / AI → figure → manual polish → dead end
```

VIB adds the missing return path:

```text
code / AI → figure → direct edit → structured intent → code / AI → ...
```

That is the core of the project. The editor, AI planner, analysis runtime, templates and provenance system all exist to keep that loop intact.

### Direct manipulation is authoritative

If you drag a label 20 px to the right, that new position is the current truth. A later “make it cleaner” request should refine that state, not regenerate the old plot and wipe the edit.

### AI has an execution boundary

VIB separates planning, local execution and validation. High-risk result figures use explicit semantic contracts / FigureSpecs, local analysis artifacts and deterministic validation before an SVG is accepted.

For developers, the execution path is roughly:

```text
User intent
   ↓
Planner / semantic gaps
   ↓
locked semantic contract
   ↓
R / Python / Stata / canvas action
   ↓
artifact + validation
   ↓
editable SVG + provenance
```

## Built for scientific figures

- **Real SVG, not screenshots.** Text and vector marks remain editable whenever the source SVG exposes them.
- **Analysis and rendering stay separate.** Coefficient, forest, event-study, descriptive-summary and fixed-effect-trend result figures can render from frozen result tables.
- **Local-first data flow.** Full CSV/XLSX stays local; model context only gets compact summaries/samples. Working copies are stored with the outcome bundle.
- **R / Python / Stata.** VIB orchestrates the tools researchers already use instead of replacing them with a new statistics engine.
- **Reference-image review.** A vision layer can extract style/structure facts, feed a filtered style capsule to the drawing agent, and re-review a candidate before replacing the canvas.

### Dense figures are an extra, not the main idea

Large Figure Mode is there so the same workflow does not collapse on 20k–100k SVG primitives. Dense marks are managed through lightweight data layers while the underlying SVG remains intact; drill into one point or a local neighborhood only when needed.

<p align="center">
  <img src="docs/assets/demo-large-figure.gif" alt="Large Figure Mode point drilldown" width="1000" />
</p>

## Quick start

Requirements: **Windows, Node.js, npm**.

```bash
git clone https://github.com/he13652739133-cloud/visual-intent-bridge.git
cd visual-intent-bridge
npm install
npm run dev
```

Or on Windows, double-click:

```text
启动VisualIntentBridge.bat
```

Try the included SVG pair:

```text
demo/assets/fig3a.svg
demo/assets/fig3b.svg
```

AI/vision providers are optional. Keys can be configured inside the app or in a local `.env.local` file, which is ignored by Git.

## Projects, templates and preferences

These are deliberately different:

- **Project** — continue editing the same figure later.
- **Template** — transfer layout to a structurally related figure.
- **Preference** — reusable visual rules learned from repeated, user-confirmed edits.

Templates transfer layout. They do **not** replace the target figure's data or labels.

## Current boundaries

- Windows-first and SVG-first.
- Cross-figure template matching works best on related figures with similar structure.
- R/Python generation paths are more complete than MATLAB today.
- Recent analysis state and unfinished intent sessions are not fully restored across every app restart yet.
- Vision quality still depends on the configured model and the density of the source figure.

## Docs

- [v0.1.6 release notes](docs/RELEASE_NOTES_V016.md)
- [Semantic execution architecture](docs/SEMANTIC_EXECUTION_ARCHITECTURE_V016.md)
- [Data round-trip](docs/DATA_ROUNDTRIP_V016.md)
- [Scientific figure stress matrix](docs/SCIENTIFIC_FIGURE_STRESS_MATRIX_V016.md)
- [Vision adapter](docs/VISION_ADAPTER_PLAN.md)

## Development

```bash
npm run lint
npm run build
```

Most regression scripts live under `scripts/v016-*.cjs`. Some `*-live-*` scripts call configured model APIs or local R/Python/Stata installations and are intentionally not bundled into one automatic command.
