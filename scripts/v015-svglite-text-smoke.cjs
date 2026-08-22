const { chromium } = require('playwright')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

async function main() {
  const root = path.resolve(__dirname, '..')
  const outDir = path.join(root, 'demo', 'output', 'v015-svglite-text')
  fs.mkdirSync(outDir, { recursive: true })
  const scriptPath = path.join(outDir, 'figure.R')
  const svgPath = path.join(outDir, 'svglite-editable.svg')
  fs.writeFileSync(scriptPath, `
library(ggplot2)
library(svglite)
d <- data.frame(x=1:5, y=c(2,5,3,7,6))
p <- ggplot(d, aes(x, y)) +
  geom_line(color="#4F74D0", linewidth=0.9) +
  geom_point(color="#4F74D0", size=2.4) +
  labs(x="Period", y="Estimate") +
  theme_minimal(base_size=12) +
  theme(plot.title=element_blank())
svglite(Sys.getenv("VIB_OUTPUT_PATH"), width=6, height=4)
print(p)
dev.off()
`, 'utf8')
  const rscript = 'C:\\Program Files\\R\\R-4.5.1\\bin\\Rscript.exe'
  const run = spawnSync(rscript, [scriptPath], {
    cwd: outDir,
    env: { ...process.env, VIB_OUTPUT_PATH: svgPath },
    encoding: 'utf8',
    windowsHide: true,
  })
  if (run.status !== 0) throw new Error(run.stderr || run.stdout || 'R failed')
  const svgText = fs.readFileSync(svgPath, 'utf8')
  if (!/<text[\s>]/i.test(svgText)) throw new Error('svglite output did not preserve text elements')

  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport: { width: 1450, height: 900 } })
  page.setDefaultTimeout(7000)
  await page.addInitScript(({ svgText, svgPath }) => {
    window.vib = {
      openSvg: async () => ({ filePath: svgPath, content: svgText }),
      discoverTools: async () => [],
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [] }),
      checkPackages: async () => ({ svglite: true, ggplot2: true }),
      readPreferences: async () => ({ version: 1, rules: [] }),
      visionStatus: async () => ({ configured: false, baseUrl: '', model: '' }),
    }
  }, { svgText, svgPath })
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /打开图/ }).click()
  await page.waitForSelector('[data-vib-object] text')

  const textObjectId = await page.locator('[data-vib-object] text').first().evaluate((node) => node.closest('[data-vib-object]')?.getAttribute('data-vib-object'))
  if (!textObjectId) throw new Error('editable text wrapper missing')
  const wrapper = page.locator(`[data-vib-object="${textObjectId}"]`)
  const box = await wrapper.boundingBox()
  if (!box) throw new Error('editable text bbox missing')
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await page.getByLabel('切换属性面板').click()
  const fontSelect = page.locator('.style-controls select').first()
  const fontInput = page.locator('.style-controls input[type="number"]').first()
  const colorInput = page.locator('.style-controls input[type="color"]').first()
  const fontDisabled = await fontSelect.isDisabled()
  const sizeDisabled = await fontInput.isDisabled()
  await fontSelect.selectOption('Arial')
  await fontInput.fill('18')
  await colorInput.fill('#cc2200')
  await page.waitForTimeout(120)
  const style = await wrapper.locator('text').first().evaluate((node) => ({
    family: node.style.fontFamily,
    size: node.style.fontSize,
    fill: node.style.fill,
  }))
  const glyphNoteCount = await page.locator('.text-edit-note').count()

  const result = {
    rCode: run.status,
    rawHasText: /<text[\s>]/i.test(svgText),
    objectCount: await page.locator('[data-vib-object]').count(),
    textObjectId,
    fontDisabled,
    sizeDisabled,
    style,
    glyphNoteCount,
  }
  result.passed = Boolean(
    run.status === 0 && result.rawHasText && result.objectCount > 10 &&
    !fontDisabled && !sizeDisabled && glyphNoteCount === 0 &&
    style.family.includes('Arial') && style.size === '18px' && ['#cc2200', 'rgb(204, 34, 0)'].includes(style.fill)
  )
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
