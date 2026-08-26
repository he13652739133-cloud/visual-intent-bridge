const { chromium } = require('playwright')
const fs = require('node:fs')

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 420">
  <rect x="-20" y="-20" width="640" height="460" fill="#fff"/>
  <text x="35" y="38" font-family="Arial" font-size="22">Layout Test</text>
  <rect x="90" y="95" width="56" height="38" fill="#4f74d0"/>
  <rect x="250" y="205" width="70" height="44" fill="#6d8fda"/>
  <rect x="430" y="320" width="62" height="40" fill="#a8c7f0"/>
</svg>`

async function clickObject(page, id, ctrl = false) {
  const box = await page.locator(`[data-vib-object="${id}"]`).boundingBox()
  if (!box) throw new Error(`${id} missing`)
  if (ctrl) await page.keyboard.down('Control')
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  if (ctrl) await page.keyboard.up('Control')
  await page.waitForTimeout(60)
}

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport: { width: 1450, height: 900 } })
  await page.addInitScript(({ SVG }) => {
    window.vib = {
      openSvg: async () => ({ filePath: 'D:/mock/ai-layout.svg', content: SVG }),
      discoverTools: async () => [],
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock', configured: true }] }),
      checkPackages: async () => ({ svglite: true, ggplot2: true }),
      readPreferences: async () => ({ version: 1, rules: [] }),
      visionStatus: async () => ({ configured: false, baseUrl: '', model: '' }),
      chatAI: async () => ({
        provider: 'deepseek', model: 'mock', thinking: 'disabled',
        content: JSON.stringify({
          reply: '把这三个对象左对齐、纵向等距、置顶并组合。',
          actions: [
            { type: 'align', kind: 'left' },
            { type: 'distribute', axis: 'vertical' },
            { type: 'z-order', kind: 'front' },
            { type: 'group' },
          ],
        }),
      }),
    }
  }, { SVG })
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /打开图/ }).click()
  await page.waitForSelector('[data-vib-object="obj-4"]')

  await clickObject(page, 'obj-2')
  await clickObject(page, 'obj-3', true)
  await clickObject(page, 'obj-4', true)
  await page.locator('.selection-toolbar-trigger').hover()
  await page.locator('.selection-toolbar').getByRole('button', { name: '问 AI' }).click()
  await page.locator('.prompt-box textarea').fill('这三个帮我左对齐、纵向等距、置顶并组合')
  await page.locator('.prompt-box button').click()
  await page.waitForSelector('.ai-proposal-card')
  const proposal = await page.locator('.ai-proposal-card').textContent()
  await page.getByRole('button', { name: '应用到当前选择' }).click()
  await page.waitForTimeout(180)

  const boxes = await Promise.all(['obj-2', 'obj-3', 'obj-4'].map(async (id) => {
    const box = await page.locator(`[data-vib-object="${id}"]`).boundingBox()
    if (!box) throw new Error(`${id} bbox missing after AI layout`)
    return box
  }))
  const xSpread = Math.max(...boxes.map((box) => box.x)) - Math.min(...boxes.map((box) => box.x))
  const sorted = [...boxes].sort((a, b) => a.y - b.y)
  const gap1 = sorted[1].y - (sorted[0].y + sorted[0].height)
  const gap2 = sorted[2].y - (sorted[1].y + sorted[1].height)
  const groupChips = await page.locator('.layer-list .group-chip').count()
  const selectedCount = await page.locator('[data-vib-object][data-selected="true"]').count()
  const lastThree = await page.locator('.svg-stage [data-vib-object]').evaluateAll((nodes) => nodes.slice(-3).map((node) => node.getAttribute('data-vib-object')))
  const result = {
    proposal,
    xSpread,
    gaps: [gap1, gap2],
    groupChips,
    selectedCount,
    lastThree,
  }
  result.passed = Boolean(
    proposal?.includes('4 个动作') &&
    xSpread < 1.5 && Math.abs(gap1 - gap2) < 1.5 &&
    groupChips >= 3 && selectedCount === 3 &&
    ['obj-2', 'obj-3', 'obj-4'].every((id) => lastThree.includes(id))
  )
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
