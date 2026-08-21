# Demo

## Assets

- `demo/assets/fig3a.svg`
- `demo/assets/fig3b.svg`

These are local copies of the validated R-generated SVG figure workflow used as the v0.1 reference case.

## Manual Demo

1. Run `npm run dev`.
2. Click `打开 SVG` and open `demo/assets/fig3b.svg`.
3. Select a legend or map object, drag it, and resize with a corner handle.
4. Multi-select objects with Ctrl/Shift or marquee.
5. Use inspector controls for align, distribute, group, lock, hide, and layer ordering.
6. Click `保存意图` to save a `visual-intent/v0.1` JSON file.
7. Click `R 重放` to generate `*_layout.svg` beside the source SVG.
8. Click `保存模板` to save a layout template.
9. Open `demo/assets/fig3a.svg`, click `应用模板`, review the match report, then confirm.

## Automated Checkpoints

- `node scripts/checkpoint-a-smoke.cjs`: launch renderer and test selection, move, resize, undo/redo, marquee, pan, zoom, fit.
- `node scripts/checkpoint-b-smoke.cjs`: test XYWH, align, distribute, grouping, group undo/redo, lock/hide/show, layer search, z-order.
- `node scripts/checkpoint-c-smoke.cjs`: run R replay on `fig3a.svg` with generated Visual Intent JSON.
- `node scripts/checkpoint-d-smoke.cjs`: apply Fig3B-style layout to Fig3A and verify Fig3A content remains intact.
- `node scripts/checkpoint-e-smoke.cjs`: launch Electron and verify AI provider status without exposing secrets.
- `node scripts/checkpoint-e-live-smoke.cjs`: optional minimal live AI connection test for configured providers.
