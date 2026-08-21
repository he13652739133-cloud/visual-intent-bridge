const { chromium } = require('playwright')

async function main() {
  const mockSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 260"><rect width="400" height="260" fill="#fff"/><g id="box"><rect x="80" y="70" width="140" height="90" fill="#fff" stroke="#333"/></g></svg>`
  const browser = await chromium.launch({ headless: false })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await page.addInitScript(({ mockSvg }) => {
    window.__replayCalls = 0
    window.vib = {
      openSvg: async () => ({ filePath: 'D:/mock-selected-ai.svg', content: mockSvg }),
      discoverTools: async () => [{ id: 'r', name: 'R', available: true, executable: 'Rscript' }],
      aiStatus: async () => ({
        defaultProvider: 'deepseek',
        providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock-model', configured: true }],
      }),
      chatAI: async () => ({
        provider: 'deepseek',
        model: 'mock-model',
        content: JSON.stringify({
          summary: '把当前选择改成圆形、向右移动 20，并让 R 重新出图。',
          actions: [{ op: 'shape', shape: 'circle' }, { op: 'move', dx: 20, dy: 0 }, { op: 'replay-r' }],
        }),
      }),
      testAI: async () => ({ provider: 'deepseek', model: 'mock-model', content: 'OK' }),
      replayR: async () => {
        window.__replayCalls += 1
        return { code: 0, stdout: 'ok', stderr: '', sourcePath: 'D:/mock-selected-ai.svg', intentPath: 'D:/mock.json', outputPath: 'D:/mock_layout.svg' }
      },
    }
  }, { mockSvg })
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /打开图/ }).click()
  await page.waitForSelector('[data-vib-object="obj-1"]')

  const target = page.locator('[data-vib-object="obj-1"]')
  const box = await target.boundingBox()
  if (!box) throw new Error('target missing')
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  const before = await target.getAttribute('transform')
  await page.getByRole('button', { name: '问 AI' }).click()
  await page.locator('.prompt-box textarea').fill('把这个框变成圆形，向右移动20，然后让R重新出图')
  await page.locator('.prompt-box button').click()
  await page.waitForSelector('.ai-proposal-card')
  const proposalText = await page.locator('.ai-proposal-card').textContent()
  await page.getByRole('button', { name: '应用到当前选择' }).click()
  await page.waitForTimeout(650)
  const after = await target.getAttribute('transform')
  const geometry = await target.locator('rect').evaluate((node) => ({
    width: node.getAttribute('width'),
    height: node.getAttribute('height'),
    rx: node.getAttribute('rx'),
    ry: node.getAttribute('ry'),
  }))
  const replayCalls = await page.evaluate(() => window.__replayCalls || 0)

  const result = {
    proposalText,
    before,
    after,
    geometry,
    replayCalls,
    passed: Boolean(
      proposalText?.includes('圆形') &&
      before !== after &&
      geometry.width === geometry.height &&
      Number(geometry.rx) > 0 &&
      replayCalls === 1
    ),
  }
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

