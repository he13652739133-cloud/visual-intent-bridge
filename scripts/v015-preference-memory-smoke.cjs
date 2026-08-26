const { chromium } = require('playwright')
const fs = require('node:fs')

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 400">
  <rect x="-20" y="-20" width="640" height="440" fill="#ffffff"/>
  <text id="main-title" x="210" y="42" font-family="Arial" font-size="26" fill="#111">Figure 1 Trend</text>
  <path d="M80 310 L180 230 L290 260 L410 145 L520 190" fill="none" stroke="#4f74d0" stroke-width="3"/>
</svg>`

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport: { width: 1450, height: 900 } })
  await page.addInitScript(({ SVG }) => {
    window.__preferenceWrites = []
    window.__chatCalls = []
    window.__saveCalls = []
    window.confirm = () => true
    window.vib = {
      openSvg: async () => ({ filePath: 'D:/mock/preference.svg', content: SVG }),
      discoverTools: async () => [],
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock', configured: true }] }),
      checkPackages: async () => ({ svglite: true, ggplot2: true }),
      readPreferences: async () => ({ version: 1, rules: [] }),
      writePreferences: async (payload) => {
        window.__preferenceWrites.push(JSON.parse(JSON.stringify(payload)))
        return { version: 1, rules: payload.rules || [] }
      },
      visionStatus: async () => ({ configured: false, baseUrl: '', model: '' }),
      saveJson: async (payload) => {
        window.__saveCalls.push(payload)
        return `D:/mock/${payload.defaultPath}`
      },
      chatAI: async (payload) => {
        window.__chatCalls.push(payload)
        const system = String(payload.messages?.[0]?.content || '')
        if (system.includes('视觉编辑行为')) {
          return { provider: 'deepseek', model: 'mock', content: '{"rules":[]}', thinking: 'disabled' }
        }
        return {
          provider: 'deepseek', model: 'mock', thinking: 'disabled',
          content: JSON.stringify({ reply: '收到，我会遵循已经保存的科研图偏好。', actions: [] }),
        }
      },
      testAI: async () => ({ provider: 'deepseek', model: 'mock', content: 'OK' }),
    }
  }, { SVG })
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /打开图/ }).click()
  await page.waitForSelector('[data-vib-object="obj-2"]')

  // Title should be recognized semantically after measuring.
  const title = page.locator('[data-vib-object="obj-1"]')
  const titleBox = await title.boundingBox()
  if (!titleBox) throw new Error('title missing')
  await page.mouse.click(titleBox.x + titleBox.width / 2, titleBox.y + titleBox.height / 2)
  await page.keyboard.press('Delete')
  await page.waitForTimeout(120)
  const titleHidden = await title.getAttribute('data-hidden')

  // First normal project save proposes a non-blocking preference card; the user explicitly accepts it.
  await page.getByRole('button', { name: '保存项目' }).click()
  await page.waitForSelector('.preference-suggestion-card', { timeout: 5000 })
  await page.getByRole('button', { name: '保存偏好' }).click()
  await page.waitForFunction(() => (window.__preferenceWrites || []).length >= 1, null, { timeout: 5000 })
  const firstWrite = await page.evaluate(() => window.__preferenceWrites[0])

  // Saving the exact same edit again must NOT fake extra evidence.
  await page.getByRole('button', { name: '保存项目' }).click()
  await page.waitForTimeout(250)
  const writesAfterDuplicateSave = await page.evaluate(() => (window.__preferenceWrites || []).length)

  // A genuinely new repeat of the same behavior should strengthen the same rule.
  await page.getByLabel('切换属性面板').click()
  const hiddenTitleLayer = page.locator('.layer-list button').filter({ hasText: '[隐藏] main-title' }).first()
  await hiddenTitleLayer.click()
  await page.getByTitle('显示').click()
  await page.waitForTimeout(100)
  const titleBox2 = await title.boundingBox()
  if (!titleBox2) throw new Error('restored title missing')
  await page.mouse.click(titleBox2.x + titleBox2.width / 2, titleBox2.y + titleBox2.height / 2)
  await page.keyboard.press('Delete')
  await page.waitForTimeout(100)
  await page.getByRole('button', { name: '保存项目' }).click()
  await page.waitForFunction(() => (window.__preferenceWrites || []).length >= 2, null, { timeout: 5000 })
  const secondWrite = await page.evaluate(() => window.__preferenceWrites[1])

  // The next AI turn must receive the saved rule regardless of model provider.
  if (!(await page.locator('.prompt-box textarea').isVisible())) await page.getByLabel('切换 AI 面板').click()
  await page.locator('.prompt-box textarea').fill('再生成一张科研折线图')
  await page.locator('.prompt-box button').click()
  await page.waitForFunction(() => (window.__chatCalls || []).some((call) => String(call.messages?.[0]?.content || '').includes('科研绘图协作助手')))
  const normalCall = await page.evaluate(() => (window.__chatCalls || []).find((call) => String(call.messages?.[0]?.content || '').includes('科研绘图协作助手')))
  const combinedContext = (normalCall?.messages || []).map((m) => String(m.content || '')).join('\n')

  if (!(await page.locator('.preference-panel').isVisible().catch(() => false))) await page.getByRole('button', { name: '偏好' }).click()
  const preferencePanelText = await page.locator('.preference-panel').textContent()

  const firstRule = firstWrite?.rules?.find((rule) => String(rule.label).includes('不放图内标题'))
  const secondRule = secondWrite?.rules?.find((rule) => String(rule.label).includes('不放图内标题'))
  const result = {
    titleHidden,
    firstRule,
    secondRule,
    firstRuleCount: firstWrite?.rules?.length || 0,
    secondRuleCount: secondWrite?.rules?.length || 0,
    writesAfterDuplicateSave,
    contextHasPreference: combinedContext.includes('科研图默认不在图内放 Figure/图号或整图标题'),
    systemHasDefaultNoTitle: combinedContext.includes('默认不要在图内写“图1 / Figure 1 / Line Plot / 整图标题”'),
    preferencePanelText,
    blockingPreferenceConfirmRemoved: await page.locator('.preference-suggestion-card').count() === 0,
  }
  result.passed = Boolean(
    titleHidden === 'true' &&
    firstRule && secondRule &&
    result.firstRuleCount === 1 && result.secondRuleCount === 1 &&
    writesAfterDuplicateSave === 1 &&
    secondRule.confidence > firstRule.confidence &&
    result.contextHasPreference && result.systemHasDefaultNoTitle &&
    preferencePanelText?.includes('科研图不放图内标题') && preferencePanelText?.includes('84%') &&
    result.blockingPreferenceConfirmRemoved
  )
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
