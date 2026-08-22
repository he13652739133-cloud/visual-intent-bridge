const { _electron: electron } = require('playwright')

async function main() {
  const app = await electron.launch({ args: ['.'] })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(20000)
    await page.waitForLoadState('domcontentloaded')
    await page.getByRole('button', { name: '切换 AI 面板' }).click()
    await page.locator('.ai-provider-box select').nth(1).selectOption('fast')
    await page.locator('.prompt-box textarea').fill('用R生成一张简洁的学术折线图，横轴1到5，纵轴数据为2,5,3,7,6。')
    const started = Date.now()
    await page.locator('.prompt-box button').click()
    await page.waitForSelector('.ai-proposal-card')
    const reply = await page.locator('.message.assistant').last().textContent()
    const proposal = await page.locator('.ai-proposal-card').textContent()
    await page.getByRole('button', { name: '确认生成并加载' }).click()
    await page.waitForTimeout(9000)
    const canvasTitle = await page.locator('.canvas-head strong').textContent()
    const messageText = await page.locator('.message.assistant').last().textContent()
    const allMessages = await page.locator('.message.assistant').allTextContents()
    const objectCount = await page.locator('[data-vib-object]').count()
    const elapsedMs = Date.now() - started
    const result = {
      reply,
      proposal,
      canvasTitle,
      objectCount,
      elapsedMs,
      messageText,
      allMessages,
      passed: Boolean(
        reply?.trim() &&
        proposal?.includes('outcome') &&
        canvasTitle?.toLowerCase().endsWith('.svg') &&
        objectCount > 0 &&
        messageText?.includes('SVG：') &&
        messageText?.includes('脚本：')
      ),
    }
    console.log(JSON.stringify(result, null, 2))
    if (!result.passed) process.exitCode = 1
  } finally {
    await app.close()
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

