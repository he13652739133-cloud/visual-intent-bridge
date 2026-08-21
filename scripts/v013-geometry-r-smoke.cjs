const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const root = path.resolve(__dirname, '..')
const outDir = path.join(root, 'demo', 'output')
fs.mkdirSync(outDir, { recursive: true })
const source = path.join(outDir, 'geometry-source.svg')
const intent = path.join(outDir, 'geometry-intent.json')
const output = path.join(outDir, 'geometry-output.svg')

fs.writeFileSync(source, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 220"><g id="frame"><path fill="none" stroke="#222" d="M 50 40 L 210 40 L 210 160 L 50 160 Z"/></g></svg>`, 'utf8')
fs.writeFileSync(intent, JSON.stringify({
  schema: 'visual-intent/v0.1',
  source: { kind: 'svg', filePath: source, importedAt: new Date().toISOString() },
  objects: [{
    id: 'obj-0',
    sourceIndex: 0,
    sourceId: 'frame',
    label: 'frame',
    tag: 'g',
    matrix: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
    hidden: false,
    locked: false,
    bounds: { x: 50, y: 40, width: 160, height: 120 },
    geometry: { type: 'circle' },
  }],
  edits: [],
  preferences: [],
}, null, 2), 'utf8')

const candidates = [
  'C:\\Program Files\\R\\R-4.5.1\\bin\\Rscript.exe',
  'C:\\Program Files\\R\\R-4.5.1\\bin\\x64\\Rscript.exe',
]
const rscript = candidates.find(fs.existsSync)
if (!rscript) throw new Error('Rscript not found')
const run = spawnSync(rscript, [path.join(root, 'adapters', 'r', 'replay_layout.R'), source, intent, output], { encoding: 'utf8' })
const text = fs.existsSync(output) ? fs.readFileSync(output, 'utf8') : ''
const result = {
  code: run.status,
  stdout: run.stdout,
  stderr: run.stderr,
  hasOutput: fs.existsSync(output),
  hasCircleMarker: text.includes('data-vib-geometry="circle"'),
  hasArc: /A\s+60\s+60\s+0\s+1\s+0/.test(text),
}
result.passed = result.code === 0 && result.hasOutput && result.hasCircleMarker && result.hasArc
console.log(JSON.stringify(result, null, 2))
if (!result.passed) process.exit(1)

