const { chromium } = require('playwright')
const fs = require('node:fs')

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 260"><rect width="420" height="260" fill="#fff"/><circle cx="140" cy="140" r="8" fill="#4477AA"/></svg>`

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless:true, executablePath:fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport:{ width:1450, height:900 } })
  page.setDefaultTimeout(15000)
  page.on('dialog', async (dialog) => dialog.accept())
  await page.addInitScript((svg) => {
    window.__template = null
    window.__project = null
    window.__replay = null
    window.vib = {
      openSvg: async () => ({ filePath:'D:/mock/flush.svg', content:svg }),
      saveJson: async (payload) => {
        if (String(payload.title || '').includes('模板')) window.__template = payload.content
        else window.__project = payload.content
        return String(payload.title || '').includes('模板') ? 'D:/mock/flush.vib-template.json' : 'D:/mock/flush.vib-project.json'
      },
      openJson: async ({ title }) => String(title || '').includes('版式模板') && window.__template ? ({ filePath:'D:/mock/flush.vib-template.json', content:window.__template }) : null,
      replayR: async (payload) => { window.__replay = payload; return { code:0, stdout:'ok', stderr:'', sourcePath:'D:/mock/flush.svg', intentPath:'D:/mock/intent.json', outputPath:'D:/mock/replay.svg' } },
      discoverTools: async () => [{ id:'r', name:'Rscript', executable:'Rscript', available:true, version:'4.x' }],
      aiStatus: async () => ({ defaultProvider:'deepseek', providers:[{ provider:'deepseek', label:'DeepSeek', baseUrl:'mock', model:'mock', configured:true }] }),
      checkPackages: async () => ({ svglite:true, ggplot2:true }),
      readPreferences: async () => ({ version:1, rules:[] }),
      writePreferences: async (p) => p,
      readConversation: async () => ({ version:1, messages:[] }),
      writeConversation: async (p) => ({ version:1, ...p }),
      visionStatus: async () => ({ configured:false, baseUrl:'', model:'' }),
    }
  }, SVG)
  await page.goto('http://127.0.0.1:5173/', { waitUntil:'networkidle' })
  await page.getByRole('button', { name:/打开图/ }).click()
  const circle = page.locator('[data-vib-object] circle').first()
  const box = await circle.boundingBox()
  if (!box) throw new Error('circle not found')
  await page.mouse.click(box.x + box.width/2, box.y + box.height/2)
  const objectId = await page.locator('[data-vib-object][data-selected="true"]').getAttribute('data-vib-object')
  if (!objectId) throw new Error('selection missing')

  // Pending nudge #1: save template before the 260ms batch timer naturally flushes.
  await page.keyboard.press('ArrowRight')
  await page.getByRole('button', { name:/做成模板/ }).click()
  await page.waitForFunction(() => Boolean(window.__template))
  const template = JSON.parse(await page.evaluate(() => window.__template))
  const templateObject = template.objects.find((o) => o.id === objectId)
  const templateGotLatest = templateObject?.matrix?.e === 1

  // Pending nudge #2: replay immediately must see e=2.
  await page.keyboard.press('ArrowRight')
  await page.getByRole('button', { name:/R 出图/ }).click()
  await page.waitForFunction(() => Boolean(window.__replay))
  const replay = await page.evaluate(() => window.__replay)
  const replayObject = replay.intent?.objects?.find((o) => o.id === objectId)
  const replayGotLatest = replayObject?.matrix?.e === 2

  // Pending nudge #3: apply the template immediately. The template-apply edit.before
  // must capture e=3 even though the template itself moves the object back to e=1.
  await page.keyboard.press('ArrowRight')
  await page.getByRole('button', { name:/套用模板/ }).click()
  await page.waitForTimeout(150)
  await page.getByRole('button', { name:/保存项目/ }).click()
  await page.waitForFunction(() => Boolean(window.__project))
  const project = JSON.parse(await page.evaluate(() => window.__project))
  const templateApply = [...project.edits].reverse().find((edit) => edit.action === 'template-apply')
  const beforeMatrix = templateApply?.before?.[objectId]
  const currentObject = project.objects.find((o) => o.id === objectId)
  const templateApplyBeforeLatest = beforeMatrix?.e === 3
  const templateApplied = currentObject?.matrix?.e === 1

  const result = { templateGotLatest, replayGotLatest, templateApplyBeforeLatest, templateApplied }
  result.passed = Object.values(result).every(Boolean)
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
