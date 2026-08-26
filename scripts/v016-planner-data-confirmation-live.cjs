const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { _electron: electron } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const FIXTURE_DIR = path.join(ROOT, 'demo', 'output', 'v016-planner-confirm-data')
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
  await page.waitForTimeout(200)
  return page.locator('.message.assistant').last().innerText()
}

function extractPath(text, label) {
  const match = String(text || '').match(new RegExp(`${label}：([^\\n]+)`))
  return match?.[1]?.trim() || ''
}

async function main() {
  fs.mkdirSync(FIXTURE_DIR, { recursive: true })
  fs.writeFileSync(DIRTY_CSV, 'x,y\n1,2\n2,4\n2,4\n3,\n4,8\n5,10\n', 'utf8')
  const originalHash = sha256(DIRTY_CSV)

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

    await nextOpenFile(app, DIRTY_CSV)
    await send(page, '换一份数据')
    const dataBefore = await page.locator('.data-preview-card').innerText().catch(() => '')

    const planReply = await send(page, '先给我一个清洗方案：去掉缺失行和重复行，先别执行，等我说可以再做')
    const pendingAfterPlan = await page.locator('.ai-proposal-card').count()
    const dataAfterPlan = await page.locator('.data-preview-card').innerText().catch(() => '')
    const hashAfterPlan = sha256(DIRTY_CSV)

    const confirmReply = await send(page, '可以')
    const pendingAfterConfirm = await page.locator('.ai-proposal-card').count()
    const cleanedPath = extractPath(confirmReply, '数据')
    const cleanedExists = Boolean(cleanedPath && fs.existsSync(cleanedPath))
    const cleanedText = cleanedExists ? fs.readFileSync(cleanedPath, 'utf8') : ''
    const dataAfterConfirm = await page.locator('.data-preview-card').innerText().catch(() => '')
    const originalHashAfter = sha256(DIRTY_CSV)

    const lines = cleanedText.trim().split(/\r?\n/).filter(Boolean)
    const result = {
      deepseekModel: ds.model,
      originalDataMounted: /1\s+2/.test(dataBefore) && /3/.test(dataBefore),
      firstTurnPreparedPendingTransform: pendingAfterPlan === 1,
      firstTurnDidNotChangeMountedData: dataAfterPlan === dataBefore,
      firstTurnDidNotTouchOriginal: hashAfterPlan === originalHash,
      confirmationClearedPending: pendingAfterConfirm === 0,
      confirmationProducedRealWorkCopy: cleanedExists,
      cleanedCopyHasFourRows: lines.length === 5,
      cleanedCopyRemovedMissingAndDuplicate: /1,2/.test(cleanedText) && /2,4/.test(cleanedText) && /4,8/.test(cleanedText) && /5,10/.test(cleanedText) && !/3,/.test(cleanedText),
      mountedDataSwitchedAfterConfirm: dataAfterConfirm !== dataBefore && !/3\s*$/.test(dataAfterConfirm),
      originalFileStillUnchanged: originalHashAfter === originalHash,
      excerpts: {
        planReply: planReply.slice(0, 1000),
        confirmReply: confirmReply.slice(0, 1400),
        dataBefore: dataBefore.slice(0, 900),
        dataAfterPlan: dataAfterPlan.slice(0, 900),
        dataAfterConfirm: dataAfterConfirm.slice(0, 900),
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
