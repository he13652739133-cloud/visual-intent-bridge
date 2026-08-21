# Golden Product Scenarios

These are not generic UI tests. They encode the original product pain that motivated Visual Intent Bridge. A release that passes unit tests but fails these scenarios is not a successful release.

## G1 — Stop describing “a little left”

**Starting state**

An AI/code-generated SVG figure has a legend in an unsatisfactory position.

**User action**

1. Click the legend as a real object/group.
2. Drag it to the desired position.
3. Resize it slightly.

**Expected system behavior**

- no natural-language coordinate description is required;
- the edit is captured as structured geometry changes;
- undo/redo works;
- the result can be saved as visual-intent data, not only a raster screenshot.

**Product principle tested**

> Editing is prompting.

## G2 — Copy layout, not data

**Starting state**

Figure A and Figure B are two maps with different data/color content but the same intended layout grammar.

**User action**

1. Adjust Figure B until satisfied.
2. Choose `Apply layout to Figure A`.

**Expected system behavior**

- map bounds/layout transfer;
- legend position/size transfer;
- inset position/size transfer;
- spacing/alignment transfer;
- Figure A's data, fills, labels/content remain its own.

**Product principle tested**

> Data ≠ style ≠ layout.

## G3 — Round trip to source tool

**Starting state**

An SVG was generated from R, Python, or another source tool.

**User action**

1. Make visual layout edits.
2. Save the visual intent.
3. Request regeneration.

**Expected system behavior**

- edit intent can be replayed against source output;
- source data/code remains authoritative;
- final output is regenerated rather than flattened into a dead screenshot.

**Product principle tested**

> Direct manipulation can become reproducible code-side intent.

## G4 — AI proposes, user confirms

**Starting state**

Several labels overlap or a composition has obvious spacing problems.

**User action**

Ask AI: “帮我把这些标签排开，但不要改变数据和配色。”

**Expected system behavior**

- AI receives structured canvas/selection context;
- AI returns a structured edit proposal;
- proposed changes are previewable/explainable;
- no destructive canvas change is applied silently in v0.1;
- user confirms before application.

**Product principle tested**

> AI is a collaborator, not an invisible mouse.

## G5 — Preference from repeated behavior

**Starting state**

The user repeatedly places map legends in a similar lower-right region and uses similar relative sizing.

**Expected later-stage behavior**

The system should eventually be able to surface something like:

> 检测到你多次将地图图例放在右下区域，并缩小到相近比例。是否保存为“论文地图”模板？

For v0.1, full automatic inference is not required, but edit history must preserve enough structured information to make this possible later.

**Product principle tested**

> Repeated edits should become reusable preference, not repeated labor.

## G6 — Local scientific tool awareness

**Starting state**

The user's machine has some subset of R, Python, MATLAB, Node, LaTeX, etc.

**Expected system behavior**

- safely detect available tool installations;
- show availability/version/path;
- do not execute model-generated arbitrary shell commands automatically;
- invoke only explicit, allowlisted adapters.

**Product principle tested**

> The desktop app is a visual orchestration layer over mature local tools, not a replacement for them.

## G7 — Provider neutrality

**Starting state**

DeepSeek and Volcano Ark credentials are both configured.

**Expected system behavior**

- switching providers does not change canvas code;
- provider-specific request/response details stay behind an adapter;
- failed provider calls do not corrupt the current edit session;
- API keys never enter exported project/layout files.

**Product principle tested**

> The product is not a thin wrapper around one model vendor.

## Definition of a convincing v0.1 demo

A convincing first public demo should visibly show, in one continuous workflow:

1. open/import a real code-generated SVG;
2. select and drag a problematic visual element;
3. resize/group/align one or more real SVG objects;
4. save the resulting structured intent;
5. reuse layout on a second related figure without replacing its data;
6. ask AI for one structured improvement suggestion;
7. confirm the suggestion;
8. export/regenerate the final SVG.

If the demo only shows “chat with AI → AI creates SVG”, it does **not** demonstrate the project's core idea.
