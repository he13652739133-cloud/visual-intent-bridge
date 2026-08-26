const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

function main() {
  const root = path.resolve(__dirname, '..')
  const outDir = path.join(root, 'demo', 'output', 'v016-text-r-replay')
  fs.mkdirSync(outDir, { recursive: true })
  const sourcePath = path.join(outDir, 'source.svg')
  const intentPath = path.join(outDir, 'intent.json')
  const outputPath = path.join(outDir, 'replayed.svg')
  fs.writeFileSync(sourcePath, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 240"><rect width="400" height="240" fill="#fff"/><text id="chart-title" x="80" y="42" font-family="Arial" font-size="20">Old title</text><path d="M40 180 L160 100 L320 140" fill="none" stroke="#4f74d0"/></svg>`, 'utf8')
  const intent = {
    schema: 'visual-intent/v0.1',
    source: { kind: 'svg', filePath: sourcePath, importedAt: new Date().toISOString() },
    objects: [{
      id: 'obj-title', sourceIndex: 1, sourceId: 'chart-title', label: 'chart-title', tag: 'text',
      matrix: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }, hidden: false, locked: false,
      bounds: { x: 80, y: 20, width: 100, height: 24 }, textMode: 'text', textContent: 'Edited through R replay', textEdited: true,
    }],
    edits: [], preferences: [],
  }
  fs.writeFileSync(intentPath, JSON.stringify(intent, null, 2), 'utf8')
  const rscript = 'C:\\Program Files\\R\\R-4.5.1\\bin\\Rscript.exe'
  const adapter = path.join(root, 'adapters', 'r', 'replay_layout.R')
  const run = spawnSync(rscript, [adapter, sourcePath, intentPath, outputPath], { cwd: root, encoding: 'utf8', windowsHide: true })
  const replayed = fs.existsSync(outputPath) ? fs.readFileSync(outputPath, 'utf8') : ''
  const result = {
    rCode: run.status,
    outputExists: fs.existsSync(outputPath),
    textReplayed: replayed.includes('Edited through R replay'),
    oldTextRemoved: !replayed.includes('Old title'),
    stdout: run.stdout.trim(),
  }
  result.passed = result.rCode === 0 && result.outputExists && result.textReplayed && result.oldTextRemoved
  console.log(JSON.stringify(result, null, 2))
  if (!result.passed) process.exit(1)
}

try { main() } catch (error) { console.error(error); process.exit(1) }
