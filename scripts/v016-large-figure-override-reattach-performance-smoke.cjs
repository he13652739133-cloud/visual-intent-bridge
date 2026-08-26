const { chromium } = require('playwright')
const fs = require('node:fs')

function svgFor(count) {
  const cols = 250, gap = 4, w = 1080, h = Math.ceil(count / cols) * gap + 90
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#fff"/><text x="24" y="28" font-family="Arial" font-size="18">Reattach ${count}</text>`]
  for (let i = 0; i < count; i++) {
    const x = 35 + (i % cols) * gap
    const y = 55 + Math.floor(i / cols) * gap
    parts.push(`<circle cx="${x}" cy="${y}" r="1.2" fill="#4477AA"/>`)
  }
  parts.push('</svg>')
  return parts.join('')
}

async function runCase(browser, count) {
  const page = await browser.newPage({ viewport:{ width:1600, height:960 } })
  page.setDefaultTimeout(60000)
  await page.addInitScript(({ svg }) => {
    window.__savedProject = null
    window.vib = {
      openSvg: async () => ({ filePath:'D:/mock/reattach-perf.svg', content:svg }),
      saveJson: async (payload) => { window.__savedProject = payload.content; return 'D:/mock/reattach-perf.vib-project.json' },
      discoverTools: async () => [],
      checkPackages: async () => ({ svglite:true, ggplot2:true }),
      aiStatus: async () => ({ defaultProvider:'deepseek', providers:[{ provider:'deepseek', label:'DeepSeek', baseUrl:'mock', model:'mock', configured:true }] }),
      readPreferences: async () => ({ version:1, rules:[] }),
      writePreferences: async (p) => p,
      readConversation: async () => ({ version:1, messages:[] }),
      writeConversation: async (p) => ({ version:1, ...p }),
      visionStatus: async () => ({ configured:false, baseUrl:'', model:'' }),
      chatAI: async () => ({ provider:'deepseek', model:'mock', content:JSON.stringify({ reply:'ok', actions:[] }) }),
    }
  }, { svg:svgFor(count) })

  await page.goto('http://127.0.0.1:5173/', { waitUntil:'networkidle' })
  const openStarted = Date.now()
  await page.getByRole('button', { name:/打开图/ }).click()
  await page.waitForFunction((expected) => document.querySelectorAll('[data-vib-owner]').length === expected, count)
  const openMs = Date.now() - openStarted
  const initialObjectCount = await page.locator('[data-vib-object]').count()

  const anchorInfo = await page.locator('[data-vib-owner]').evaluateAll((nodes) => {
    const scroll = document.querySelector('.canvas-scroll')
    if (!scroll) return null
    const canvasRect = scroll.getBoundingClientRect()
    for (const node of nodes) {
      const rect = node.getBoundingClientRect()
      const x = rect.left + rect.width / 2
      const y = rect.top + rect.height / 2
      if (x >= canvasRect.left + 20 && x <= canvasRect.right - 20 && y >= canvasRect.top + 20 && y <= canvasRect.bottom - 20) {
        return { owner:node.getAttribute('data-vib-owner'), sourceIndex:node.getAttribute('data-vib-source-index'), x, y }
      }
    }
    return null
  })
  if (!anchorInfo?.owner || anchorInfo.sourceIndex === null) throw new Error(`missing visible ${count} anchor`)
  const sourceIndex = anchorInfo.sourceIndex
  await page.mouse.click(anchorInfo.x, anchorInfo.y, { button:'right' })
  await page.waitForSelector('.canvas-context-menu')
  const expand100Button = page.locator('.canvas-context-menu button').filter({ hasText:/展开附近.*100/ }).first()
  if (!(await expand100Button.count())) throw new Error(`missing ${count} expand100 action: ${await page.locator('.canvas-context-menu').textContent()}`)
  await expand100Button.click()
  await page.waitForFunction(() => document.querySelectorAll('.vib-detached-member').length === 100)
  const expandedObjectCount = await page.locator('[data-vib-object]').count()
  const anchorSolo = page.locator(`[data-vib-object="obj-${sourceIndex}-solo"]`)
  const anchorCircle = anchorSolo.locator('circle')
  const anchorBox = await anchorCircle.boundingBox()
  if (!anchorBox) throw new Error(`missing ${count} detached anchor`)
  await page.mouse.click(anchorBox.x + anchorBox.width/2, anchorBox.y + anchorBox.height/2)
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(320)

  const selection = await page.locator('.selection-box').boundingBox()
  if (!selection) throw new Error(`missing ${count} selection before bulk reattach`)
  await page.mouse.click(selection.x + selection.width/2, selection.y + selection.height/2, { button:'right' })
  const bulkButton = page.getByRole('button', { name:'收回全部已展开对象（保留修改）' })
  const bulkVisible = await bulkButton.isVisible()
  const reattachStarted = Date.now()
  await bulkButton.click()
  await page.waitForFunction(() => document.querySelectorAll('.vib-detached-member').length === 0)
  const reattachMs = Date.now() - reattachStarted

  const finalObjectCount = await page.locator('[data-vib-object]').count()
  const aggregateTotal = await page.locator('[data-vib-object][data-vib-aggregate-count]').evaluateAll((nodes) => nodes.reduce((sum, node) => sum + Number(node.getAttribute('data-vib-aggregate-count') || 0), 0))
  const restoredMember = page.locator(`[data-vib-owner][data-vib-source-index="${sourceIndex}"]`)
  const anchorTransform = await restoredMember.getAttribute('transform')

  await page.getByRole('button', { name:/保存项目/ }).click()
  await page.waitForFunction(() => Boolean(window.__savedProject))
  const saved = JSON.parse(await page.evaluate(() => window.__savedProject))
  const overrideEntries = saved.objects
    .filter((object) => object.aggregateKind === 'data-layer' && object.memberOverrides)
    .flatMap((object) => Object.entries(object.memberOverrides || {}))

  const result = {
    count,
    openMs,
    initialObjectCount,
    expandedObjectCount,
    bulkVisible,
    reattachMs,
    finalObjectCount,
    aggregateTotal,
    anchorTransform,
    sparseOverrideCount: overrideEntries.length,
  }
  result.passed = bulkVisible && expandedObjectCount === initialObjectCount + 100 && finalObjectCount === initialObjectCount
    && aggregateTotal === count && /matrix\(1 0 0 1 1 0\)/.test(anchorTransform || '') && overrideEntries.length === 1
  await page.close()
  return result
}

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless:true, executablePath:fs.existsSync(edge) ? edge : undefined })
  const results = []
  for (const count of [20000, 100000]) results.push(await runCase(browser, count))
  const output = { results, passed:results.every((item) => item.passed) }
  console.log(JSON.stringify(output, null, 2))
  await browser.close()
  if (!output.passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
