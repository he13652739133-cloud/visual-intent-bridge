# Visual Intent Bridge

> Editing is prompting. Stop describing "a little left". Just move it.

Visual Intent Bridge is a Windows-first Electron prototype for editing real SVG output from scientific/code graphics workflows. The user directly manipulates SVG objects; the app records those actions as `visual-intent/v0.1` edit diffs that can be replayed back onto the original SVG with local tools.

## What v0.1 Does

- Opens local SVG files in a desktop Electron app.
- Selects real SVG DOM objects, including Ctrl/Shift multi-select and marquee select.
- Moves, resizes with 8 handles, pans, zooms, fits to window, and supports undo/redo.
- Provides PPT/Figma-like inspector controls: XYWH, align, distribute, group/ungroup, lock/unlock, hide/show, layer search, and z-order.
- Saves and imports Visual Intent JSON.
- Replays Visual Intent JSON onto the original SVG through `adapters/r/replay_layout.R`.
- Saves and applies layout-only templates with a pre-apply report.
- Integrates DeepSeek and Volcano Ark/Doubao chat providers from Electron main process only.
- Discovers local R, Python, MATLAB, Node.js, and Git.

## Run

```bash
npm install
npm run dev
```

For a production renderer build:

```bash
npm run build
```

## AI Setup

Copy `.env.example` to `.env.local`. Do not commit `.env.local`.

```env
AI_PROVIDER=deepseek
DEEPSEEK_API_KEY=
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_MODEL=deepseek-v4-flash

ARK_API_KEY=
ARK_BASE_URL=https://ark.cn-beijing.volces.com/api/v3
ARK_MODEL=doubao-seed-2-0-pro-260215
```

Keys are read only by `electron/main.cjs`; the renderer receives only provider status, model name, and response text.

## Demo Assets

Demo SVGs copied from the validated research figure workflow are in:

- `demo/assets/fig3a.svg`
- `demo/assets/fig3b.svg`

Generated smoke outputs are written to `demo/output/`.

## Validation

```bash
npm run lint
npm run build
node scripts/checkpoint-a-smoke.cjs
node scripts/checkpoint-b-smoke.cjs
node scripts/checkpoint-c-smoke.cjs
node scripts/checkpoint-d-smoke.cjs
node scripts/checkpoint-e-smoke.cjs
node scripts/checkpoint-e-live-smoke.cjs
```

The live AI smoke sends one minimal request per configured provider. If a provider key is absent or invalid, the result is reported without printing secrets.
