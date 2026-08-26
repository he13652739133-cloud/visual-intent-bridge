const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

function findRscript() {
  const candidates = [
    'C:\\Program Files\\R\\R-4.5.1\\bin\\Rscript.exe',
    'C:\\Program Files\\R\\R-4.5.1\\bin\\x64\\Rscript.exe',
  ]
  for (const candidate of candidates) if (fs.existsSync(candidate)) return candidate
  const found = spawnSync('where.exe', ['Rscript'], { encoding: 'utf8' })
  const first = String(found.stdout || '').split(/\r?\n/).map((line) => line.trim()).find(Boolean)
  if (first) return first
  throw new Error('Rscript not found')
}

function main() {
  const root = path.resolve(__dirname, '..')
  const outDir = path.join(root, 'demo', 'output', 'v016-synthetic-r-replay')
  fs.mkdirSync(outDir, { recursive: true })
  const sourcePath = path.join(outDir, 'source.svg')
  const intentPath = path.join(outDir, 'intent.json')
  const outputPath = path.join(outDir, 'replayed.svg')
  fs.writeFileSync(sourcePath, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 320"><rect width="500" height="320" fill="#fff"/><path id="main-line" d="M50 250 L180 180 L320 110 L450 80" fill="none" stroke="#4f74d0" stroke-width="2"/></svg>`, 'utf8')
  const identity = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }
  const objects = [
    {
      id: 'user-text-1', sourceIndex: -1, label: '用户文字', tag: 'text', matrix: identity, hidden: false, locked: false,
      bounds: { x: 120, y: 45, width: 120, height: 25 }, textContent: 'R replay 注释', textMode: 'text', textEdited: true,
      style: { fontFamily: 'Arial', fontSize: 18, textColor: '#8B0000' }, interactionRole: 'text', semanticRole: '用户文字',
      synthetic: { kind: 'text', x: 120, y: 65, text: 'R replay 注释' },
    },
    {
      id: 'user-rect-1', sourceIndex: -1, label: '用户矩形', tag: 'rect', matrix: identity, hidden: false, locked: false,
      bounds: { x: 80, y: 90, width: 100, height: 55 }, textContent: '形状内文字', textMode: 'text', textEdited: true,
      style: { fill: '#ffffff', stroke: '#333333', strokeWidth: 2, fontFamily: 'Arial', fontSize: 14, textColor: '#222222' },
      interactionRole: 'other', semanticRole: '用户形状', synthetic: { kind: 'rect', x: 80, y: 90, width: 100, height: 55, text: '形状内文字' },
    },
    {
      id: 'user-round-rect-1', sourceIndex: -1, label: '用户圆角矩形', tag: 'rect', matrix: identity, hidden: false, locked: false,
      bounds: { x: 195, y: 78, width: 95, height: 48 }, style: { fill: '#ffffff', stroke: '#333333', strokeWidth: 1.5 },
      interactionRole: 'other', semanticRole: '用户形状', synthetic: { kind: 'round-rect', x: 195, y: 78, width: 95, height: 48 },
    },
    {
      id: 'user-ellipse-1', sourceIndex: -1, label: '用户椭圆', tag: 'ellipse', matrix: { ...identity, e: 10, f: 5 }, hidden: false, locked: false,
      bounds: { x: 300, y: 105, width: 90, height: 54 }, style: { fill: '#ffffff', stroke: '#333333', strokeWidth: 1.5 },
      interactionRole: 'other', semanticRole: '用户形状', synthetic: { kind: 'ellipse', x: 300, y: 105, width: 90, height: 54 },
    },
    {
      id: 'user-triangle-1', sourceIndex: -1, label: '用户三角形', tag: 'polygon', matrix: identity, hidden: false, locked: false,
      bounds: { x: 80, y: 165, width: 70, height: 55 }, style: { fill: '#ffffff', stroke: '#333333', strokeWidth: 1.5 },
      interactionRole: 'other', semanticRole: '用户形状', synthetic: { kind: 'triangle', x: 80, y: 165, width: 70, height: 55 },
    },
    {
      id: 'user-diamond-1', sourceIndex: -1, label: '用户菱形', tag: 'polygon', matrix: identity, hidden: false, locked: false,
      bounds: { x: 175, y: 165, width: 70, height: 55 }, style: { fill: '#ffffff', stroke: '#333333', strokeWidth: 1.5 },
      interactionRole: 'other', semanticRole: '用户形状', synthetic: { kind: 'diamond', x: 175, y: 165, width: 70, height: 55 },
    },
    {
      id: 'user-line-1', sourceIndex: -1, label: '用户直线', tag: 'line', matrix: identity, hidden: false, locked: false,
      bounds: { x: 110, y: 240, width: 120, height: 1 }, style: { fill: 'none', stroke: '#8B0000', strokeWidth: 2.5 },
      interactionRole: 'other', semanticRole: '用户形状', synthetic: { kind: 'line', x: 110, y: 240, width: 120, height: 0 },
    },
    {
      id: 'user-arrow-1', sourceIndex: -1, label: '用户箭头', tag: 'path', matrix: identity, hidden: false, locked: false,
      bounds: { x: 265, y: 240, width: 125, height: 35 }, style: { fill: 'none', stroke: '#8B0000', strokeWidth: 2.5 },
      interactionRole: 'other', semanticRole: '用户形状', synthetic: { kind: 'arrow', x: 265, y: 240, width: 125, height: 35 },
    },
  ]
  const intent = {
    schema: 'visual-intent/v0.1',
    source: { kind: 'svg', filePath: sourcePath, importedAt: new Date().toISOString() },
    objects,
    edits: [], preferences: [],
  }
  fs.writeFileSync(intentPath, JSON.stringify(intent, null, 2), 'utf8')
  const run = spawnSync(findRscript(), [path.join(root, 'adapters', 'r', 'replay_layout.R'), sourcePath, intentPath, outputPath], { cwd: root, encoding: 'utf8', windowsHide: true })
  const replayed = fs.existsSync(outputPath) ? fs.readFileSync(outputPath, 'utf8') : ''
  const result = {
    rCode: run.status,
    outputExists: fs.existsSync(outputPath),
    text: replayed.includes('R replay 注释'),
    rect: replayed.includes('data-vib-object="user-rect-1"'),
    shapeText: replayed.includes('形状内文字') && replayed.includes('data-vib-shape-text="true"'),
    roundRect: replayed.includes('data-vib-object="user-round-rect-1"') && /rx=/.test(replayed),
    ellipse: replayed.includes('data-vib-object="user-ellipse-1"'),
    triangle: replayed.includes('data-vib-object="user-triangle-1"'),
    diamond: replayed.includes('data-vib-object="user-diamond-1"'),
    line: replayed.includes('data-vib-object="user-line-1"'),
    arrow: replayed.includes('data-vib-object="user-arrow-1"'),
    transformPreserved: replayed.includes('matrix(1 0 0 1 10 5)'),
    unmatchedZero: /unmatched:\s*0/.test(String(run.stdout || '')),
    stdout: String(run.stdout || '').trim(),
    stderr: String(run.stderr || '').trim(),
  }
  result.passed = result.rCode === 0 && result.outputExists && result.text && result.rect && result.shapeText && result.roundRect && result.ellipse && result.triangle && result.diamond && result.line && result.arrow && result.transformPreserved && result.unmatchedZero
  console.log(JSON.stringify(result, null, 2))
  if (!result.passed) process.exit(1)
}

try { main() } catch (error) { console.error(error); process.exit(1) }
