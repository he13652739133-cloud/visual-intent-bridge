# Demo / 演示

## Assets

- `demo/assets/fig3a.svg`
- `demo/assets/fig3b.svg`

These are local copies of the validated R-generated SVG figure workflow used as the v0.1 reference case.

## 手动演示

1. Run `npm run dev`.
2. Click `打开图` and open `demo/assets/fig3b.svg`.
3. Select a legend or map object, drag it, and resize with a corner handle.
4. Multi-select objects with Ctrl/Shift or marquee.
5. Use inspector controls for align, distribute, group, lock, hide, layer ordering, font and color.
6. Click `保存调整` to save a `visual-intent/v0.1` JSON file.
7. Click `R 出图` to generate `*_layout.svg` beside the source SVG.
8. Click `保存版式` to save a layout template. The Windows save dialog shows where it will be stored.
9. Open `demo/assets/fig3a.svg`, click `套用版式`, choose the template file, review the match report, then confirm.
10. Try `Ctrl + mouse wheel`, `Ctrl+G`, `Ctrl+Shift+G`, `Ctrl+A`, `Alt+F10`, and `H`.

## Automated Checkpoints

- `node scripts/checkpoint-a-smoke.cjs`: launch renderer and test selection, move, resize, undo/redo, marquee, pan, zoom, fit.
- `node scripts/checkpoint-b-smoke.cjs`: test XYWH, align, distribute, grouping, group undo/redo, lock/hide/show, layer search, z-order.
- `node scripts/checkpoint-c-smoke.cjs`: run R replay on `fig3a.svg` with generated Visual Intent JSON.
- `node scripts/checkpoint-d-smoke.cjs`: apply Fig3B-style layout to Fig3A and verify Fig3A content remains intact.
- `node scripts/checkpoint-e-smoke.cjs`: launch Electron and verify AI provider status without exposing secrets.
- `node scripts/checkpoint-e-live-smoke.cjs`: optional minimal live AI connection test for configured providers.
