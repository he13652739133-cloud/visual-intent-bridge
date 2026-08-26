const { chromium } = require('playwright')
const fs = require('node:fs')

function svgFor(count = 5000) {
  const cols = 100, gap = 6, w = 680, h = Math.ceil(count / cols) * gap + 90
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#fff"/><text x="24" y="28" font-family="Arial" font-size="18">Template isolation</text>`]
  for (let i = 0; i < count; i++) {
    const x = 35 + (i % cols) * gap
    const y = 55 + Math.floor(i / cols) * gap
    const id = i === 10 ? 'override-point' : i === 11 ? 'detached-point' : ''
    parts.push(`<circle${id ? ` id="${id}"` : ''} cx="${x}" cy="${y}" r="1.6" fill="#4477AA"/>`)
  }
  parts.push('</svg>')
  return parts.join('')
}

function apiInit({ svg, template }) {
  window.__savedTemplate = template || null
  window.vib = {
    openSvg: async () => ({ filePath:'D:/mock/template-isolation.svg', content:svg }),
    openJson: async () => window.__savedTemplate ? ({ filePath:'D:/mock/template-isolation.vib-template.json', content:window.__savedTemplate }) : null,
    saveJson: async (payload) => { window.__savedTemplate = payload.content; return 'D:/mock/template-isolation.vib-template.json' },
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
}

async function center(locator) {
  const box = await locator.boundingBox()
  if (!box) throw new Error('missing element box')
  return { x:box.x + box.width / 2, y:box.y + box.height / 2 }
}

async function detach(page, pointId) {
  const point = page.locator(`#${pointId}`)
  const owner = await point.getAttribute('data-vib-owner')
  const sourceIndex = await point.getAttribute('data-vib-source-index')
  const p = await center(point)
  await page.mouse.click(p.x, p.y, { button:'right' })
  await page.waitForSelector('.canvas-context-menu')
  await page.getByRole('button', { name:'单独编辑这个点' }).click()
  const soloId = `obj-${sourceIndex}-solo`
  await page.waitForFunction((soloId) => Boolean(document.querySelector(`[data-vib-object="${soloId}"]`)), soloId)
  return { owner, sourceIndex, soloId }
}

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless:true, executablePath:fs.existsSync(edge) ? edge : undefined })
  const svg = svgFor()
  const page = await browser.newPage({ viewport:{ width:1600, height:960 } })
  page.setDefaultTimeout(30000)
  await page.addInitScript(apiInit, { svg, template:null })
  await page.goto('http://127.0.0.1:5173/', { waitUntil:'networkidle' })
  await page.getByRole('button', { name:/打开图/ }).click()
  await page.waitForFunction(() => document.querySelectorAll('[data-vib-owner]').length === 5000)

  const override = await detach(page, 'override-point')
  const overrideSolo = page.locator(`[data-vib-object="${override.soloId}"]`)
  const overridePoint = await center(overrideSolo)
  await page.mouse.click(overridePoint.x, overridePoint.y)
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(320)
  const selection = await page.locator('.selection-box').boundingBox()
  if (!selection) throw new Error('missing override selection')
  await page.mouse.click(selection.x + selection.width / 2, selection.y + selection.height / 2, { button:'right' })
  await page.getByRole('button', { name:'收回这个元素（保留修改）' }).click()
  await page.waitForFunction((soloId) => !document.querySelector(`[data-vib-object="${soloId}"]`), override.soloId)
  const sparseTransformBeforeTemplate = await page.locator('#override-point').getAttribute('transform')

  const detached = await detach(page, 'detached-point')
  await page.getByRole('button', { name:/做成模板/ }).click()
  await page.waitForFunction(() => Boolean(window.__savedTemplate))
  const templateContent = await page.evaluate(() => window.__savedTemplate)
  const template = JSON.parse(templateContent)
  const templateOwner = template.objects.find((object) => object.id === override.owner)
  const templateHasDetached = template.objects.some((object) => object.aggregateKind === 'detached-member')
  const templateHasOverrides = template.objects.some((object) => object.memberOverrides && Object.keys(object.memberOverrides).length)
  const templateOwnerRestoredCount = templateOwner?.aggregateCount
  const templateOwnerContainsDetachedIndex = templateOwner?.sourceIndices?.includes(Number(detached.sourceIndex))

  await page.close()
  const page2 = await browser.newPage({ viewport:{ width:1600, height:960 } })
  page2.setDefaultTimeout(30000)
  await page2.addInitScript(apiInit, { svg, template:templateContent })
  await page2.goto('http://127.0.0.1:5173/', { waitUntil:'networkidle' })
  await page2.getByRole('button', { name:/打开图/ }).click()
  await page2.waitForFunction(() => document.querySelectorAll('[data-vib-owner]').length === 5000)
  await page2.getByRole('button', { name:/套用模板/ }).click()
  await page2.waitForTimeout(150)
  const appliedDetachedCount = await page2.locator('.vib-detached-member').count()
  const appliedOverrideTransform = await page2.locator('#override-point').getAttribute('transform')
  const appliedDetachedStillOwned = await page2.locator('#detached-point').getAttribute('data-vib-owner')

  const result = {
    sparseTransformBeforeTemplate,
    templateHasDetached,
    templateHasOverrides,
    templateOwnerRestoredCount,
    templateOwnerContainsDetachedIndex,
    appliedDetachedCount,
    appliedOverrideTransform,
    appliedDetachedStillOwned: Boolean(appliedDetachedStillOwned),
  }
  result.passed = /matrix\(1 0 0 1 1 0\)/.test(sparseTransformBeforeTemplate || '')
    && !templateHasDetached && !templateHasOverrides
    && templateOwnerRestoredCount === 800 && templateOwnerContainsDetachedIndex
    && appliedDetachedCount === 0 && !appliedOverrideTransform && Boolean(appliedDetachedStillOwned)
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
