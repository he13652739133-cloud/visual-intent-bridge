const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const root = path.resolve(__dirname, '..')
const { pathToFileURL } = require('node:url')
const sourceA = path.join(root, 'demo', 'assets', 'fig3a.svg')
const sourceB = path.join(root, 'demo', 'assets', 'fig3b.svg')
const intentPath = path.join(root, 'demo', 'output', 'checkpoint-d-fig3a-from-fig3b-template.json')
const outputSvg = path.join(root, 'demo', 'output', 'fig3a_from_fig3b_template_layout.svg')
const adapter = path.join(root, 'adapters', 'r', 'replay_layout.R')

function findRscript() {
  const candidates = [
    'C:\\Program Files\\R\\R-4.5.1\\bin\\Rscript.exe',
    'C:\\Program Files\\R\\R-4.5.1\\bin\\x64\\Rscript.exe',
  ]
  for (const candidate of candidates) if (fs.existsSync(candidate)) return candidate
  const where = spawnSync('where.exe', ['Rscript'], { encoding: 'utf8' })
  if (where.status === 0) {
    const found = where.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)[0]
    if (found) return found
  }
  throw new Error('Rscript not found')
}

function object(id, sourceIndex, matrix, extra = {}) {
  return {
    id,
    sourceIndex,
    label: `visual-${sourceIndex}`,
    tag: 'g',
    matrix,
    hidden: false,
    locked: false,
    bounds: { x: 0, y: 0, width: 1, height: 1 },
    ...extra,
  }
}

function uniqueChunk(needleSource, otherSource) {
  for (let i = 0; i < needleSource.length - 120; i += 997) {
    const chunk = needleSource.slice(i, i + 120).trim()
    if (chunk.length > 80 && !otherSource.includes(chunk)) return chunk
  }
  throw new Error('Could not find unique SVG chunk')
}

function normalizeXmlText(text) {
  return text.replace(/\s+/g, ' ').trim()
}

async function main() {
  const { applyTemplate, identityMatrix } = await import(pathToFileURL(path.join(root, 'src', 'lib', 'visualIntent.ts')).href)
  const targetObjects = [
    object('fig3a-0', 0, identityMatrix()),
    object('fig3a-1', 1, identityMatrix()),
    object('fig3a-2', 2, identityMatrix()),
  ]
  const template = {
    schema: 'visual-intent-template/v0.1',
    name: 'Fig3B Layout Template',
    savedAt: new Date().toISOString(),
    objects: [
      object('fig3b-0', 0, { a: 1, b: 0, c: 0, d: 1, e: 84, f: -22 }, { groupId: 'map-layout' }),
      object('fig3b-1', 1, { a: 1.12, b: 0, c: 0, d: 1.12, e: -18, f: 33 }, { groupId: 'map-layout', locked: true }),
      object('fig3b-2', 2, { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }, { hidden: true }),
    ],
    preferences: [],
  }
  const applied = applyTemplate(targetObjects, template)
  const intent = {
    schema: 'visual-intent/v0.1',
    source: { kind: 'svg', filePath: sourceA, importedAt: new Date().toISOString() },
    objects: applied.objects,
    edits: [{ id: crypto.randomUUID(), at: new Date().toISOString(), action: 'template-apply', objectIds: applied.report.copied.map((item) => item.objectId), meta: { report: applied.report } }],
    preferences: [],
  }

  fs.mkdirSync(path.dirname(intentPath), { recursive: true })
  fs.writeFileSync(intentPath, JSON.stringify(intent, null, 2), 'utf8')

  const rscript = findRscript()
  const run = spawnSync(rscript, [adapter, sourceA, intentPath, outputSvg], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
  })
  const fig3a = normalizeXmlText(fs.readFileSync(sourceA, 'utf8'))
  const fig3b = normalizeXmlText(fs.readFileSync(sourceB, 'utf8'))
  const output = fs.existsSync(outputSvg) ? normalizeXmlText(fs.readFileSync(outputSvg, 'utf8')) : ''
  const aOnly = uniqueChunk(fig3a, fig3b)
  const bOnly = uniqueChunk(fig3b, fig3a)

  const result = {
    report: applied.report,
    rscript,
    code: run.status,
    stdout: run.stdout,
    stderr: run.stderr,
    outputSvg,
    hasOutput: fs.existsSync(outputSvg),
    hasTemplateTransform: output.includes('matrix(1 0 0 1 84 -22)'),
    hasAOnlyContent: output.includes(aOnly),
    excludesBOnlyContent: !output.includes(bOnly),
    keptATextColorData: output.includes(aOnly) && !output.includes(bOnly),
    rebuiltGroup:
      Boolean(applied.objects[0].groupId) &&
      applied.objects[0].groupId === applied.objects[1].groupId,
    copiedHiddenState: applied.objects[2].hidden === true,
  }
  result.passed =
    result.report.matched === 3 &&
    result.report.unmatched.length === 0 &&
    result.report.ambiguous.length === 0 &&
    result.report.groupsRebuilt === 1 &&
    result.report.hiddenApplied === 1 &&
    result.rebuiltGroup &&
    result.copiedHiddenState &&
    result.code === 0 &&
    result.hasOutput &&
    result.hasTemplateTransform &&
    result.keptATextColorData

  console.log(JSON.stringify(result, null, 2))
  if (!result.passed) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
