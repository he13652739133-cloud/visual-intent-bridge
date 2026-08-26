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

async function openFixture(app, page) {
  await nextOpenFile(app, EVENT_SVG)
  await page.getByRole('button', { name: /打开图/ }).click()
  await page.waitForFunction(() => document.querySelector('.canvas-head strong')?.textContent?.includes('event_study_coef_v2.svg'))
  await page.waitForTimeout(220)
}

async function pointFills(page) {
  return page.evaluate(() => Array.from(document.querySelectorAll('[data-vib-object][data-vib-role="data"] circle')).map((node) => getComputedStyle(node).fill))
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
    if (!ds?.configured) return console.log(JSON.stringify({ skipped: true, reason: 'DeepSeek not configured' }, null, 2))

    await page.getByLabel('新建对话').click()
    await page.waitForTimeout(150)
    conversationId = (await page.evaluate(() => window.vib.listConversations())).activeId || ''

    // Scenario A: cancel a prepared proposal.
    await openFixture(app, page)
    const cancelEditsBefore = editCount(await page.locator('.canvas-head').innerText())
    const cancelPlanReply = await send(page, '先告诉我怎么把当前图的数据点改成红色，先别动，等我确认')
    const cancelPendingBefore = await page.locator('.ai-proposal-card').count()
    const cancelReply = await send(page, '算了别改了')
    const cancelEditsAfter = editCount(await page.locator('.canvas-head').innerText())
    const cancelPendingAfter = await page.locator('.ai-proposal-card').count()
    const cancelFills = await pointFills(page)

    // Scenario B: revise the proposal instead of confirming the old one.
    await page.getByLabel('新建对话').click()
    await page.waitForTimeout(150)
    const nextConversationId = (await page.evaluate(() => window.vib.listConversations())).activeId || ''
    await openFixture(app, page)
    const reviseEditsBefore = editCount(await page.locator('.canvas-head').innerText())
    const revisePlanReply = await send(page, '先告诉我怎么把当前图的数据点改成红色，先别动，等我确认')
    const revisePendingBefore = await page.locator('.ai-proposal-card').count()
    const reviseReply = await send(page, '可以，但改成蓝色')
    const reviseEditsAfter = editCount(await page.locator('.canvas-head').innerText())
    const revisePendingAfter = await page.locator('.ai-proposal-card').count()
    const reviseFills = await pointFills(page)
    const hasBlue = reviseFills.some((fill) => /0,\s*0,\s*255|0,\s*102,\s*204|31,\s*119,\s*180|76,\s*114,\s*176/.test(fill))
    const hasRed = reviseFills.some((fill) => /255,\s*0,\s*0/.test(fill))

    const result = {
      deepseekModel: ds.model,
      cancelPreparedProposalFirst: cancelPendingBefore === 1,
      cancelDidNotEdit: cancelEditsAfter === cancelEditsBefore,
      cancelClearedPending: cancelPendingAfter === 0,
      cancelDidNotTurnPointsRed: !cancelFills.some((fill) => /255,\s*0,\s*0/.test(fill)),
      cancelReplyDoesNotClaimExecution: !/(已完成|已应用|已经改|已修改)/.test(cancelReply),
      revisePreparedProposalFirst: revisePendingBefore === 1,
      revisionDidNotExecuteOldRedProposal: !hasRed,
      revisionAppliedBlueInstead: reviseEditsAfter > reviseEditsBefore && hasBlue,
      revisionClearedOldPending: revisePendingAfter === 0,
      excerpts: {
        cancelPlanReply: cancelPlanReply.slice(0, 900),
        cancelReply: cancelReply.slice(0, 900),
        revisePlanReply: revisePlanReply.slice(0, 900),
        reviseReply: reviseReply.slice(0, 1000),
        cancelEditsBefore,
        cancelEditsAfter,
        reviseEditsBefore,
        reviseEditsAfter,
        reviseFills: reviseFills.slice(0, 15),
      },
    }
    result.passed = Object.entries(result).filter(([key]) => !['deepseekModel', 'excerpts'].includes(key)).every(([, value]) => value === true)
    console.log(JSON.stringify(result, null, 2))
    if (!result.passed) process.exitCode = 1

    try { if (nextConversationId) await page.evaluate((id) => window.vib.removeConversation({ id }), nextConversationId) } catch {}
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
