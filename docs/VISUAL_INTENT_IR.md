# Visual Intent IR v0.1

The Visual Intent IR answers one question reliably:

> What did the user change, and on which SVG objects?

## Document

```ts
type VisualIntentDocument = {
  schema: 'visual-intent/v0.1'
  source: {
    kind: 'svg'
    filePath?: string
    importedAt: string
  }
  objects: IntentObject[]
  edits: IntentEdit[]
  preferences: PreferenceRule[]
}
```

## Object

Each editable object corresponds to a top-level visual SVG child wrapped in the live DOM.

```ts
type IntentObject = {
  id: string
  sourceIndex: number
  sourceId?: string
  label: string
  tag: string
  matrix: Matrix6
  hidden: boolean
  locked: boolean
  groupId?: string
  bounds: Bounds
}
```

`sourceId` is preferred when available. `sourceIndex` remains only a fallback for matching and replay.

## Edit

```ts
type IntentEdit = {
  id: string
  at: string
  action: 'move' | 'resize' | 'align' | 'distribute' | 'group' | 'ungroup' | 'hide' | 'show' | 'lock' | 'unlock' | 'z-order' | 'template-apply'
  objectIds: string[]
  before?: Record<string, Matrix6>
  after?: Record<string, Matrix6>
  beforeBounds?: Record<string, Bounds>
  afterBounds?: Record<string, Bounds>
  meta?: Record<string, unknown>
}
```

Drag and resize are committed once per completed action, not once per pointer frame.

## Template

Templates copy layout only:

- transform matrix
- hidden/locked state
- group relationship

Templates do not copy SVG path data, fill/stroke, text, or underlying plotted data. Apply reports include matched, unmatched, ambiguous, and copied objects before user confirmation.
