const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const OLD_SVG = path.join(ROOT, 'outcome', '2026-08-22_07-09-46-814_event_study_coef_v2', 'event_study_coef_v2.svg')
const NEW_SVG = path.join(ROOT, 'outcome', '2026-08-24_19-15-21-807_simple_scatter', 'simple_scatter.svg')
const NEW_DATA = path.join(ROOT, 'outcome', '2026-08-24_18-59-18-162_synthetic_xy', 'synthetic_xy.csv')

async function queueOpenFiles(app, filePaths) {
  await app.evaluate(({ dialog }, files) => {
    const original = dialog.showOpenDialog
    let index = 0
    dialog.showOpenDialog = async () => {
      const filePath = files[index++]
      if (index >= files.length) dialog.showOpenDialog = original
      if (!filePath) return { canceled: true, filePaths: [] }
      return { canceled: false, filePaths: [filePath] }
    }
  }, filePaths)
}

async function nextOpenFile(app, filePath) {
  await queueOpenFiles(app, [filePath])
}

async function waitIdle(page, timeout = 300000) {
  await page.waitForFunction(() => document.querySelector('.prompt-send span')?.textContent?.trim() === '发送', null, { timeout })
}

async function send(page, text, timeout = 300000) {
  const before = await page.locator('.message.assistant').count()
  await page.locator('.prompt-box textarea').fill(text)
  await page.locator('.prompt-send').click()
  await page.waitForFunction((count) => document.querySelectorAll('.message.assistant').length > count, before, { timeout })
  await waitIdle(page, timeout)
  await page.waitForTimeout(220)
  return page.locator('.message.assistant').last().innerText()
}

function editCount(text) {
  const match = String(text || '').match(/(\d+)\s*次结构化修改/)
  return match ? Number(match[1]) : 0
}

async function canvasName(page) {
  return (await page.locator('.canvas-head strong').innerText()).trim()
}

async function main() {
  for (const file of [OLD_SVG, NEW_SVG, NEW_DATA]) if (!fs.existsSync(file)) throw new Error(`missing fixture: ${file}`)
  const app = await electron.launch({ args: ['.'], cwd: ROOT })
  let conversationId = ''
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(30000)
    await page.waitForLoadState('domcontentloaded')
    if (!(await page.getByLabel('新建对话').isVisible())) {
      await page.getByLabel('切换 AI 面板').click()
      await page.waitForTimeout(100)
    }
    const status = await page.evaluate(() => window.vib.aiStatus())
    const ds = status.providers.find((p) => p.provider === 'deepseek')
    if (!ds?.configured) return console.log(JSON.stringify({ skipped: true, reason: 'DeepSeek not configured' }, null, 2))

    await page.getByLabel('新建对话').click()
    await page.waitForTimeout(120)
    conversationId = (await page.evaluate(() => window.vib.listConversations())).activeId || ''

    await nextOpenFile(app, OLD_SVG)
    await page.getByRole('button', { name: /打开图/ }).click()
    await page.waitForFunction(() => document.querySelector('.canvas-head strong')?.textContent?.includes('event_study_coef_v2.svg'))
    const oldCanvas = await canvasName(page)

    await queueOpenFiles(app, [NEW_SVG, NEW_DATA])
    const reply = await send(page, '先打开另一张 SVG，再换一份数据，然后做描述统计，不要再改这张新图')

    const finalCanvas = await canvasName(page)
    const finalEdits = editCount(await page.locator('.canvas-head').innerText())
    const dataCard = await page.locator('.data-preview-card').innerText().catch(() => '')
    const analysisCard = await page.locator('.analysis-result-card').innerText().catch(() => '')

    const result = {
      deepseekModel: ds.model,
      startedFromOldCanvas: oldCanvas === path.basename(OLD_SVG),
      switchedToNewCanvasFirst: finalCanvas === path.basename(NEW_SVG),
      newCanvasWasNotEditedAfterOpen: finalEdits === 0,
      switchedToNewDataSecond: /\bx\b/i.test(dataCard) && /\by\b/i.test(dataCard) && !/数据来源：中经数据/.test(dataCard),
      analysisCompletedOnNewData: /descriptive|描述统计/i.test(analysisCard) && /x/i.test(analysisCard) && /y/i.test(analysisCard) && /100/.test(analysisCard),
      noExecutionFailure: !/失败|没有执行|未执行/.test(reply),
      excerpts: {
        reply: reply.slice(0, 1600),
        finalCanvas,
        finalEdits,
        dataCard: dataCard.slice(0, 1200),
        analysisCard: analysisCard.slice(0, 1400),
      },
    }
    result.passed = Object.entries(result).filter(([key]) => !['deepseekModel', 'excerpts'].includes(key)).every(([, value]) => value === true)
    console.log(JSON.stringify(result, null, 2))
    if (!result.passed) process.exitCode = 1
  } finally {
    try {
      if (conversationId) {
        const page = await app.firstWindow()
        await page.evaluate((id) => window.vib.removeConversation({ id }), conversationId).catch(() => {})
      }
    } catch {}
    await app.close()
  }
}

main().catch((error) => { console.error(error); process.exit(1) })
