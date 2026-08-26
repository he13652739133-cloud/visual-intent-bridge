const { chromium } = require('playwright')
const fs = require('node:fs')

function svgFor(count = 5000) {
  const cols = 100, gap = 6, w = 680, h = Math.ceil(count / cols) * gap + 90
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#fff"/><text x="24" y="28" font-family="Arial" font-size="18">Reattach guards</text>`]
  for (let i = 0; i < count; i++) {
    const x = 35 + (i % cols) * gap
    const y = 55 + Math.floor(i / cols) * gap
    const id = i === 10 ? 'locked-point' : i === 11 ? 'z-point' : i === 12 ? 'normal-point' : ''
    parts.push(`<circle${id ? ` id="${id}"` : ''} cx="${x}" cy="${y}" r="1.6" fill="#4477AA"/>`)
  }
  parts.push('</svg>')
  return parts.join('')
}

async function center(locator) {
  const box = await locator.boundingBox()
  if (!box) throw new Error('missing box')
  return { x:box.x + box.width / 2, y:box.y + box.height / 2 }
}

async function detach(page, pointId) {
  const point = page.locator(`#${pointId}`)
  const sourceIndex = await point.getAttribute('data-vib-source-index')
  const owner = await point.getAttribute('data-vib-owner')
  const p = await center(point)
  await page.mouse.click(p.x, p.y, { button:'right' })
  await page.waitForSelector('.canvas-context-menu')
  await page.getByRole('button', { name:'单独编辑这个点' }).click()
  const soloId = `obj-${sourceIndex}-solo`
  await page.waitForFunction((soloId) => Boolean(document.querySelector(`[data-vib-object="${soloId}"]`)), soloId)
  return { soloId, sourceIndex, owner }
}

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless:true, executablePath:fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport:{ width:1600, height:960 } })
  page.setDefaultTimeout(30000)
  await page.addInitScript((svg) => {
    window.__savedProject = null
    window.vib = {
      openSvg: async () => ({ filePath:'D:/mock/reattach-guards.svg', content:svg }),
      saveJson: async (payload) => { window.__savedProject = payload.content; return 'D:/mock/reattach-guards.vib-project.json' },
      discoverTools: async () => [],
      checkPackages: async () => ({ svglite:true, ggplot2:true }),
      aiStatus: async () => ({ defaultProvider:'deepseek', providers:[{ provider:'deepseek', label:'DeepSeek', baseUrl:'mock', model:'mock', configured:true }] }),
      readPreferences: async () => ({ version:1, rules:[] }),
      writePreferences: async (payload) => payload,
      readConversation: async () => ({ version:1, messages:[] }),
      writeConversation: async (payload) => ({ version:1, ...payload }),
      visionStatus: async () => ({ configured:false, baseUrl:'', model:'' }),
      chatAI: async () => ({ provider:'deepseek', model:'mock', content:JSON.stringify({ reply:'ok', actions:[] }) }),
    }
  }, svgFor())

  await page.goto('http://127.0.0.1:5173/', { waitUntil:'networkidle' })
  await page.getByRole('button', { name:/打开图/ }).click()
  await page.waitForFunction(() => document.querySelectorAll('[data-vib-owner]').length === 5000)
  await page.getByLabel('切换属性面板').click()

  const locked = await detach(page, 'locked-point')
  await page.getByTitle('锁定').click()
  await page.waitForFunction((soloId) => document.querySelector(`[data-vib-object="${soloId}"]`)?.getAttribute('data-locked') === 'true', locked.soloId)

  const zed = await detach(page, 'z-point')
  await page.getByTitle('置顶').click()
  await page.waitForTimeout(100)

  const normal = await detach(page, 'normal-point')
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(320)
  const normalSolo = page.locator(`[data-vib-object="${normal.soloId}"]`)
  const normalPoint = await center(normalSolo)
  await page.mouse.click(normalPoint.x, normalPoint.y, { button:'right' })
  await page.waitForSelector('.canvas-context-menu')
  const guardedBulk = page.getByRole('button', { name:'收回可收回对象（保留修改）' })
  const guardNotice = page.getByRole('button', { name:/2 个锁定\/独立层级对象保持展开/ })
  const guardedBulkVisible = await guardedBulk.isVisible()
  const guardNoticeVisible = await guardNotice.isVisible()
  await guardedBulk.click()
  await page.waitForFunction((soloId) => !document.querySelector(`[data-vib-object="${soloId}"]`), normal.soloId)

  const lockedStillDetached = await page.locator(`[data-vib-object="${locked.soloId}"]`).count()
  const zStillDetached = await page.locator(`[data-vib-object="${zed.soloId}"]`).count()
  const normalStillDetached = await page.locator(`[data-vib-object="${normal.soloId}"]`).count()
  const normalOwned = await page.locator(`#normal-point[data-vib-owner="${normal.owner}"]`).count()
  const normalTransform = await page.locator('#normal-point').getAttribute('transform')

  await page.getByRole('button', { name:/保存项目/ }).click()
  await page.waitForFunction(() => Boolean(window.__savedProject))
  const saved = JSON.parse(await page.evaluate(() => window.__savedProject))
  const savedLocked = saved.objects.find((object) => object.id === locked.soloId)
  const savedZ = saved.objects.find((object) => object.id === zed.soloId)
  const savedNormal = saved.objects.find((object) => object.id === normal.soloId)
  const savedOwner = saved.objects.find((object) => object.id === normal.owner)
  const normalOverride = savedOwner?.memberOverrides?.[String(normal.sourceIndex)]

  const result = {
    guardedBulkVisible,
    guardNoticeVisible,
    lockedStillDetached,
    zStillDetached,
    normalStillDetached,
    normalOwned,
    normalTransform,
    savedLocked: Boolean(savedLocked?.locked && savedLocked.aggregateKind === 'detached-member'),
    savedZ: Boolean(savedZ?.aggregateKind === 'detached-member' && savedZ.stackOrder !== savedZ.sourceIndex),
    savedNormalAbsent: savedNormal === undefined,
    normalOverrideRecorded: normalOverride?.matrix?.e === 1,
  }
  result.passed = guardedBulkVisible && guardNoticeVisible && lockedStillDetached === 1 && zStillDetached === 1
    && normalStillDetached === 0 && normalOwned === 1 && /matrix\(1 0 0 1 1 0\)/.test(normalTransform || '')
    && result.savedLocked && result.savedZ && result.savedNormalAbsent && result.normalOverrideRecorded
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
