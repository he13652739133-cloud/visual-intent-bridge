const { chromium } = require('playwright')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

async function main() {
  const root = path.resolve(__dirname, '..')
  const outDir = path.join(root, 'demo', 'output', 'v015-svglite-r-replay')
  fs.mkdirSync(outDir, { recursive: true })
  const source = path.join(outDir, 'svglite-source.svg')
  const sourceScript = path.join(outDir, 'make-source.R')
  fs.writeFileSync(sourceScript, `
library(svglite)
library(ggplot2)
p <- ggplot(data.frame(x=1:4,y=c(1,3,2,5)), aes(x,y)) +
  geom_line(colour='#4f74d0', linewidth=0.9) +
  geom_point(colour='#4f74d0', size=2.5) +
  labs(x='Period', y='Estimate') +
  theme_minimal(base_size=12)
svglite(Sys.getenv('VIB_OUTPUT_PATH'), width=6, height=4)
print(p)
dev.off()
`, 'utf8')
  const rscript = 'C:\\Program Files\\R\\R-4.5.1\\bin\\Rscript.exe'
  const generated = spawnSync(rscript, [sourceScript], {
    cwd: outDir,
    env: { ...process.env, VIB_OUTPUT_PATH: source },
    encoding: 'utf8',
    windowsHide: true,
  })
  if (generated.status !== 0 || !fs.existsSync(source)) {
    throw new Error(`svglite source generation failed (status=${generated.status})\nSTDERR:${generated.stderr || ''}\nSTDOUT:${generated.stdout || ''}`)
  }
  const svgText = fs.readFileSync(source, 'utf8')

  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport: { width: 1500, height: 940 } })
  await page.addInitScript(({ svgText, source }) => {
    window.__savedIntent = null
    window.vib = {
      openSvg: async () => ({ filePath: source, content: svgText }),
      saveJson: async (payload) => { window.__savedIntent = payload.content; return 'D:/mock/svglite-project.vib-project.json' },
      discoverTools: async () => [],
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [] }),
      checkPackages: async () => ({ svglite: true, ggplot2: true }),
      readPreferences: async () => ({ version: 1, rules: [] }),
      visionStatus: async () => ({ configured: false, baseUrl: '', model: '' }),
    }
  }, { svgText, source })
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /打开图/ }).click()
  await page.waitForSelector('[data-vib-object]')
  await page.getByLabel('切换属性面板').click()

  const liveText = page.locator('[data-vib-object]').filter({ has: page.locator('text') }).first()
  const objectId = await liveText.getAttribute('data-vib-object')
  if (!objectId) throw new Error('No editable live text found')
  const box = await liveText.boundingBox()
  if (!box) throw new Error('Live text has no bbox')
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await page.waitForTimeout(80)
  await page.locator('.style-controls select').selectOption('Arial')
  await page.locator('.style-controls input[type="number"]').first().fill('18')
  await page.locator('.style-controls input[type="color"]').first().fill('#cc2200')
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(100)
  await page.getByRole('button', { name: /保存项目/ }).click()
  await page.waitForTimeout(100)
  const intentText = await page.evaluate(() => window.__savedIntent)
  await browser.close()
  if (!intentText) throw new Error('Project intent was not saved')

  const intentPath = path.join(outDir, 'svglite-intent.json')
  const output = path.join(outDir, 'svglite-replayed.svg')
  fs.writeFileSync(intentPath, intentText, 'utf8')
  const run = spawnSync(rscript, [path.join(root, 'adapters', 'r', 'replay_layout.R'), source, intentPath, output], {
    cwd: outDir,
    encoding: 'utf8',
    windowsHide: true,
  })
  const replayed = fs.existsSync(output) ? fs.readFileSync(output, 'utf8') : ''
  const result = {
    rCode: run.status,
    sourceHasText: /<text\b/i.test(svgText),
    objectId,
    savedHasSourcePath: JSON.parse(intentText).objects.some((object) => object.id === objectId && Array.isArray(object.sourcePath) && object.sourcePath.length > 1),
    replayHasArial: /font-family="Arial"/i.test(replayed),
    replayHasSize18: /font-size="18"/i.test(replayed),
    replayHasRed: /fill="#cc2200"/i.test(replayed),
    replayHasMove: /transform="matrix\([^)]*\s1\s0\)"/i.test(replayed) || replayed.includes('data-vib-object'),
    adapterApplied: /applied:\s*[1-9]/i.test(run.stdout || ''),
    adapterUnmatchedZero: /unmatched:\s*0/i.test(run.stdout || ''),
  }
  result.passed = result.rCode === 0 && result.sourceHasText && result.savedHasSourcePath && result.replayHasArial && result.replayHasSize18 && result.replayHasRed && result.adapterApplied && result.adapterUnmatchedZero
  console.log(JSON.stringify(result, null, 2))
  if (!result.passed) {
    console.error(run.stderr || run.stdout)
    process.exit(1)
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
