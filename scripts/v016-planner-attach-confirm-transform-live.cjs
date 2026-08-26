const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { _electron: electron } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const FIXTURE_DIR = path.join(ROOT, 'demo', 'output', 'v016-planner-attach-confirm-transform')
const OLD_CSV = path.join(FIXTURE_DIR, 'old_xy.csv')
const DIRTY_CSV = path.join(FIXTURE_DIR, 'dirty_xy.csv')

function sha256(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex')
}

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

function extractPath(text, label) {
  const match = String(text || '').match(new RegExp(`(?:^|\\n)${label}：([A-Za-z]:\\\\[^\\n]+)`, 'm'))
  return match?.[1]?.trim() || ''
}

async function main() {
  fs.mkdirSync(FIXTURE_DIR, { recursive: true })
  fs.writeFileSync(OLD_CSV, 'x,y\n10,20\n20,40\n30,60\n', 'utf8')
  fs.writeFileSync(DIRTY_CSV, 'x,y\n1,2\n2,4\n2,4\n3,\n4,8\n5,10\n', 'utf8')
  const dirtyHash = sha256(DIRTY_CSV)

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
    await page.evaluate(() => {
      const original = window.vib.chatAI.bind(window.vib)
      window.__vibChatCount = 0
      window.vib.chatAI = async (...args) => {
        window.__vibChatCount += 1
        return original(...args)
      }
    })

    await page.getByLabel('新建对话').click()
    await page.waitForTimeout(120)
    conversationId = (await page.evaluate(() => window.vib.listConversations())).activeId || ''

    await nextOpenFile(app, OLD_CSV)
    await send(page, '换一份数据')
    const oldCard = await page.locator('.data-preview-card').innerText().catch(() => '')

    await nextOpenFile(app, DIRTY_CSV)
    const planReply = await send(page, '换个表，先给我一个去重清洗方案，等我确认再做')
    const pendingAfterPlan = await page.locator('.ai-proposal-card').count()
    const dirtyCardAfterPlan = await page.locator('.data-preview-card').innerText().catch(() => '')
    const hashAfterPlan = sha256(DIRTY_CSV)
    const chatCallsBeforeConfirm = await page.evaluate(() => window.__vibChatCount)

    const confirmReply = await send(page, '可以')
    const pendingAfterConfirm = await page.locator('.ai-proposal-card').count()
    const chatCallsAfterConfirm = await page.evaluate(() => window.__vibChatCount)
    const cleanedPath = extractPath(confirmReply, '数据')
    const cleanedExists = Boolean(cleanedPath && fs.existsSync(cleanedPath))
    const cleanedText = cleanedExists ? fs.readFileSync(cleanedPath, 'utf8') : ''
    const cleanCard = await page.locator('.data-preview-card').innerText().catch(() => '')
    const hashAfterConfirm = sha256(DIRTY_CSV)

    const result = {
      deepseekModel: ds.model,
      oldDataWasMountedFirst: /10\s+20/.test(oldCard) && /30\s+60/.test(oldCard),
      firstTurnReallySwitchedToNewDirtyTable: dirtyCardAfterPlan !== oldCard && /1\s+2/.test(dirtyCardAfterPlan) && /3/.test(dirtyCardAfterPlan),
      firstTurnPreparedPendingTransform: pendingAfterPlan === 1,
      firstTurnDidNotCleanYet: /2\s+4/.test(dirtyCardAfterPlan) && /3/.test(dirtyCardAfterPlan),
      firstTurnDidNotTouchOriginal: hashAfterPlan === dirtyHash,
      confirmationClearedPending: pendingAfterConfirm === 0,
      confirmationDidNotCallAiAgain: chatCallsAfterConfirm === chatCallsBeforeConfirm,
      confirmationProducedRealWorkCopy: cleanedExists,
      cleanedCopyRemovedMissingAndDuplicate: /1,2/.test(cleanedText) && /2,4/.test(cleanedText) && /4,8/.test(cleanedText) && /5,10/.test(cleanedText) && !/3,/.test(cleanedText) && cleanedText.trim().split(/\r?\n/).length === 5,
      mountedDataSwitchedToCleanedCopy: cleanCard !== dirtyCardAfterPlan && !/3\s*$/.test(cleanCard),
      originalDirtyFileStillUnchanged: hashAfterConfirm === dirtyHash,
      excerpts: {
        planReply: planReply.slice(0, 1200),
        confirmReply: confirmReply.slice(0, 1400),
        oldCard: oldCard.slice(0, 700),
        dirtyCardAfterPlan: dirtyCardAfterPlan.slice(0, 900),
        cleanCard: cleanCard.slice(0, 900),
        chatCallsBeforeConfirm,
        chatCallsAfterConfirm,
        cleanedPath,
        cleanedText,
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
