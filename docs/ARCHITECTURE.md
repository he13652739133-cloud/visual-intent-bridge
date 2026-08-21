# Architecture

Visual Intent Bridge v0.1 is a local desktop tool.

## Process Split

- `electron/main.cjs`: file dialogs, local tool discovery, R replay, and AI provider calls. API keys stay here.
- `electron/preload.cjs`: narrow IPC bridge exposed as `window.vib`.
- `src/App.tsx`: three-column workbench state, commands, inspector, AI panel, template UI.
- `src/components/VisualCanvas.tsx`: real SVG DOM editing, rendered-bounds geometry, selection, resize, pan/zoom, undo/redo, and canvas commands.
- `src/lib/visualIntent.ts`: Visual Intent IR types and template matching helpers.
- `adapters/r/replay_layout.R`: source SVG + Visual Intent JSON -> replayed layout SVG.

## Product Boundary

The renderer is not the final scientific renderer. It is an intent capture layer. The source SVG content remains authoritative; layout edits are stored as transforms, visibility, lock state, and group metadata.

## Data Flow

```text
Open SVG
  -> wrap top-level visual SVG children with data-vib-object
  -> user edits real DOM
  -> IntentEdit diff records action/objectIds/matrix/bounds
  -> save Visual Intent JSON
  -> R adapter replays JSON onto original SVG
  -> output *_layout.svg
```

## Geometry Rule

Interactive selection, alignment, distribution, and resize use rendered SVG geometry through `getBoundingClientRect()`, `getBBox()`, and SVG CTM conversion. `matrix.e/f` is not used as the sole geometry truth.

## AI Rule

AI can read selection, recent edit diffs, and local tool status. It can explain or suggest; v0.1 does not let AI directly mutate the canvas without user confirmation.
