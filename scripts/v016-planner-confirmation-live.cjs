const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const EVENT_SVG = path.join(ROOT, 'outcome', '2026-08-22_07-09-46-814_event_study_coef_v2', 'event_study_coef_v2.svg')

async function nextOpenFile(app, filePath) {
  await app.evaluate(({ dialog }, target) => {
    const original = dialog.showOpenDialog
    dialog.showOpenDialog = async () => {
      dialog.showOpenDialog = original
      return { canceled: false, filePaths: [target] }
    }
  }, filePath)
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
  await page.waitForTimeout(180)
  return page.locator('.message.assistant').last().innerText()
}

function editCount(text) {
  const match = String(text || '').match(/(\d+)\s*次结构化修改/)
  return match ? Number(match[1]) : 0
}

async function main() {
  if (!fs.existsSync(EVENT_SVG)) throw new Error('missing event-study fixture')
  const app = await electron.launch({ args: ['.'], cwd: ROOT })
  let conversationId = ''
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(30000)
    await page.waitForLoadState('domcontentloaded')
    if (!(await page.getByLabel('新建对话').isVisible())) {
      await page.getByLabel('切换 AI 面板').click()
      await page.waitForTimeout(120)
    }
    const status = await page.evaluate(() => window.vib.aiStatus())
    const ds = status.providers.find((p) => p.provider === 'deepseek')
    await page.evaluate(() => {
      const original = window.vib.chatAI.bind(window.vib)
      window.__vibChatCount = 0
      window.vib.chatAI = async (...args) => {
        window.__vibChatCount += 1
        return original(...args)
      }
    })
    if (!ds?.configured) return console.log(JSON.stringify({ skipped: true, reason: 'DeepSeek not configured' }, null, 2))
    await page.getByLabel('新建对话').click()
    await page.waitForTimeout(150)
    conversationId = (await page.evaluate(() => window.vib.listConversations())).activeId || ''

    await nextOpenFile(app, EVENT_SVG)
    await page.getByRole('button', { name: /打开图/ }).click()
    await page.waitForFunction(() => document.querySelector('.canvas-head strong')?.textContent?.includes('event_study_coef_v2.svg'))
    const editsBefore = editCount(await page.locator('.canvas-head').innerText())

    const planReply = await send(page, '先告诉我你准备怎么把当前图的数据点改成红色，先别动，等我说可以再改')
    const editsAfterPlan = editCount(await page.locator('.canvas-head').innerText())
    const pendingAfterPlan = await page.locator('.ai-proposal-card').count()
    const chatCallsBeforeConfirm = await page.evaluate(() => window.__vibChatCount)

    const confirmReply = await send(page, '可以')
    const editsAfterConfirm = editCount(await page.locator('.canvas-head').innerText())
    const pendingAfterConfirm = await page.locator('.ai-proposal-card').count()
    const chatCallsAfterConfirm = await page.evaluate(() => window.__vibChatCount)

    const result = {
      deepseekModel: ds.model,
      firstTurnDidNotEdit: editsAfterPlan === editsBefore,
      firstTurnPreparedPendingActions: pendingAfterPlan === 1,
      confirmationActuallyEdited: editsAfterConfirm > editsAfterPlan,
      pendingClearedAfterConfirm: pendingAfterConfirm === 0,
      confirmationDidNotCallAiAgain: chatCallsAfterConfirm === chatCallsBeforeConfirm,
      confirmationLooksLikeExecutionNotAnotherPlan: /已按刚才确认的方案|已完成|已应用/.test(confirmReply),
      excerpts: { planReply: planReply.slice(0, 1200), confirmReply: confirmReply.slice(0, 1000), editsBefore, editsAfterPlan, editsAfterConfirm, chatCallsBeforeConfirm, chatCallsAfterConfirm },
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
