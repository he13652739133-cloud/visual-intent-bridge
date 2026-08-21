const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const root = path.resolve(__dirname, '..')
const sourceSvg = path.join(root, 'demo', 'assets', 'fig3a.svg')
const intentPath = path.join(root, 'demo', 'output', 'checkpoint-c-intent.json')
const outputSvg = path.join(root, 'demo', 'output', 'fig3a_checkpoint_c_layout.svg')
const adapter = path.join(root, 'adapters', 'r', 'replay_layout.R')

function findRscript() {
  const candidates = [
    'C:\\Program Files\\R\\R-4.5.1\\bin\\Rscript.exe',
    'C:\\Program Files\\R\\R-4.5.1\\bin\\x64\\Rscript.exe',
  ]
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate
  }
  const where = spawnSync('where.exe', ['Rscript'], { encoding: 'utf8' })
  if (where.status === 0) {
    const found = where.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)[0]
    if (found) return found
  }
  throw new Error('Rscript not found')
}

fs.mkdirSync(path.dirname(intentPath), { recursive: true })
const intent = {
  schema: 'visual-intent/v0.1',
  source: { kind: 'svg', filePath: sourceSvg, importedAt: new Date().toISOString() },
  objects: [
    {
      id: 'obj-0',
      sourceIndex: 0,
      label: 'First visual object',
      tag: 'g',
      matrix: { a: 1, b: 0, c: 0, d: 1, e: 42, f: -18 },
      hidden: false,
      locked: false,
      bounds: { x: 0, y: 0, width: 1, height: 1 },
    },
    {
      id: 'obj-1',
      sourceIndex: 1,
      label: 'Second visual object hidden',
      tag: 'g',
      matrix: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
      hidden: true,
      locked: true,
      groupId: 'checkpoint-c-group',
      bounds: { x: 0, y: 0, width: 1, height: 1 },
    },
  ],
  edits: [],
  preferences: [],
}
fs.writeFileSync(intentPath, JSON.stringify(intent, null, 2), 'utf8')

const rscript = findRscript()
const run = spawnSync(rscript, [adapter, sourceSvg, intentPath, outputSvg], {
  cwd: root,
  encoding: 'utf8',
  maxBuffer: 20 * 1024 * 1024,
})
const output = fs.existsSync(outputSvg) ? fs.readFileSync(outputSvg, 'utf8') : ''
const result = {
  rscript,
  code: run.status,
  stdout: run.stdout,
  stderr: run.stderr,
  outputSvg,
  hasOutput: fs.existsSync(outputSvg),
  hasTransform: output.includes('matrix(1 0 0 1 42 -18)'),
  hasHidden: output.includes('display=\"none\"'),
  hasGroupMetadata: output.includes('data-vib-group=\"checkpoint-c-group\"'),
  looksLikeSvg: output.includes('<svg') && output.includes('</svg>'),
}
result.passed = result.code === 0 && result.hasOutput && result.hasTransform && result.hasHidden && result.hasGroupMetadata && result.looksLikeSvg
console.log(JSON.stringify(result, null, 2))
if (!result.passed) process.exit(1)
