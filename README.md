# Visual Intent Bridge

**Directly edit code-generated scientific SVGs.**

Visual Intent Bridge is a Windows-first desktop editor for figures made with R, Python and other code-based tools. Open an SVG, click the real objects, move or restyle them like a normal graphics editor, then keep those edits structured enough to reuse, replay or hand back to AI/code.

> 少说几遍“再往左一点”。能直接拖，就直接拖。

<p align="center">
  <img src="docs/assets/v016-demo.gif" alt="Visual Intent Bridge demo" width="1200" />
</p>

## Features

- **Edit real SVG objects** — move, resize, align, restyle, reorder and edit text in place.
- **Selection-aware AI** — select a point, line, label or group and ask AI to modify that exact target instead of regenerating the whole figure.
- **Data → analysis → figure** — attach CSV/XLSX, run local R/Python/Stata analysis, and render result figures from saved analysis artifacts.
- **Large figures stay editable** — dense 20k–100k primitive SVGs use lightweight data layers; drill into one point or a local region when you need fine control.
- **Reuse layout without replacing data** — save a project, turn a layout into a template, and apply it to a related figure while keeping the new figure's own data and labels.
- **Reference and review** — use a reference figure for visual style, then run visual review before replacing the current result.

Direct manipulation is the source of truth. If you drag a label, recolor a series or move a panel, VIB treats that edit as the current state instead of silently redrawing an older version over it.

## Quick start

Requirements: Windows, Node.js and npm.

Clone the repository and run:

```bash
npm install
npm run dev
```

On Windows you can also double-click:

```text
启动VisualIntentBridge.bat
```

Then open any SVG, or start with:

```text
demo/assets/fig3b.svg
```

AI and vision providers are optional. Keys can be configured inside the app or through a local `.env.local`; that file is ignored by Git.

## A typical workflow

```text
CSV / XLSX / existing SVG
        ↓
R / Python / Stata / AI
        ↓
      SVG
        ↓
direct manipulation on canvas
        ↓
structured edits / project / template
        ↓
replay, regenerate or export
```

For result figures such as coefficient plots, forest plots and event studies, VIB keeps analysis and rendering separate: the statistics are produced first, then the figure reads those saved results instead of quietly estimating another model inside the plotting step.

## Large Figure Mode

Large scientific SVGs are not rasterized or flattened. The original primitives remain in the SVG, while VIB manages dense data marks through aggregate layers for performance.

You can still:

- edit a whole dense series at once;
- right-click and edit one individual point;
- expand the nearest 20 or 100 marks;
- keep local edits when reattaching them to the data layer;
- save/reopen the project and export the final SVG.

## Projects, templates and preferences

These are intentionally separate:

- **Project** — continue editing the same figure later.
- **Template** — transfer layout to a structurally related figure.
- **Preference** — reusable visual rules learned from repeated, user-confirmed edits.

Templates transfer layout; they do not replace the target figure's own data or text.

## Local tools

VIB is an orchestration and editing layer, not a replacement for scientific software.

Current local integrations include:

- R
- Python
- Stata
- local SVG replay/export
- DeepSeek / Ark / OpenAI-compatible text providers
- DeepSeek Vision / Qwen vision routing

R and Python have the most complete figure-generation workflow today. MATLAB detection exists, but its generation/round-trip path is not yet at the same level.

## Current boundaries

- Windows-first and SVG-first.
- Cross-figure template matching works best for related figures with similar structure.
- Very complex SVGs may still need manual semantic grouping.
- Recent analysis state and unfinished intent sessions are not fully restored across every application restart yet.
- Vision quality depends on the configured provider and the density of the source figure.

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

Most regression scripts live under `scripts/v016-*.cjs`. Some `*-live-*` scripts call configured model APIs or local R/Python/Stata installations, so they are intentionally not bundled into one automatic command.
