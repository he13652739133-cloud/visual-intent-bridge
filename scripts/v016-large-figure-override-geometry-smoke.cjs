const { chromium } = require('playwright')
const fs = require('node:fs')

function svgFor(count = 5000) {
  const cols = 100, gap = 7, w = 760, h = Math.ceil(count / cols) * gap + 100
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#fff"/><text x="24" y="28" font-family="Arial" font-size="18">Geometry override</text>`]
  for (let i = 0; i < count; i++) {
    const x = 35 + (i % cols) * gap
    const y = 55 + Math.floor(i / cols) * gap
    parts.push(`<rect${i === 10 ? ' id="geometry-target"' : ''} x="${x}" y="${y}" width="4" height="6" fill="#4477AA"/>`)
  }
  parts.push('</svg>')
  return parts.join('')
}

function installApi({ svg, savedProject }) {
  window.__savedProject = savedProject || null
  window.__savedSvg = null
  window.vib = {
    openSvg: async () => ({ filePath:'D:/mock/geometry-override.svg', content:svg }),
    openJson: async () => window.__savedProject ? ({ filePath:'D:/mock/geometry-override.vib-project.json', content:window.__savedProject }) : null,
    saveJson: async (payload) => { window.__savedProject = payload.content; return 'D:/mock/geometry-override.vib-project.json' },
    saveSvg: async (payload) => { window.__savedSvg = payload.content; return 'D:/mock/geometry-override-export.svg' },
    discoverTools: async () => [],
    checkPackages: async () => ({ svglite:true, ggplot2:true }),
    aiStatus: async () => ({ defaultProvider:'deepseek', providers:[{ provider:'deepseek', label:'DeepSeek', baseUrl:'mock', model:'mock', configured:true }] }),
    readPreferences: async () => ({ version:1, rules:[] }),
    writePreferences: async (payload) => payload,
    readConversation: async () => ({ version:1, messages:[] }),
    writeConversation: async (payload) => ({ version:1, ...payload }),
    visionStatus: async () => ({ configured:false, baseUrl:'', model:'' }),
    chatAI: async () => ({
      provider:'deepseek', model:'mock',
      content:JSON.stringify({ reply:'把当前矩形改成圆形。', actions:[{ type:'shape', shape:'circle' }] }),
    }),
  }
}

async function center(locator) {
  const box = await locator.boundingBox()
  if (!box) throw new Error('missing box')
  return { x:box.x + box.width / 2, y:box.y + box.height / 2 }
}

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless:true, executablePath:fs.existsSync(edge) ? edge : undefined })
  const svg = svgFor()
  const page = await browser.newPage({ viewport:{ width:1600, height:960 } })
  page.setDefaultTimeout(30000)
  await page.addInitScript(installApi, { svg, savedProject:null })
  await page.goto('http://127.0.0.1:5173/', { waitUntil:'networkidle' })
  await page.getByRole('button', { name:/打开图/ }).click()
  await page.waitForFunction(() => document.querySelectorAll('[data-vib-owner]').length === 5000)

  const target = page.locator('#geometry-target')
  const owner = await target.getAttribute('data-vib-owner')
  const sourceIndex = await target.getAttribute('data-vib-source-index')
  if (!owner || sourceIndex === null) throw new Error('missing geometry target provenance')
  const targetPoint = await center(target)
  await page.mouse.click(targetPoint.x, targetPoint.y, { button:'right' })
  await page.waitForSelector('.canvas-context-menu')
  await page.getByRole('button', { name:/单独编辑这个/ }).click()
  const soloId = `obj-${sourceIndex}-solo`
  await page.waitForFunction((soloId) => Boolean(document.querySelector(`[data-vib-object="${soloId}"]`)), soloId)

  await page.getByLabel('切换 AI 面板').click()
  await page.locator('.prompt-box textarea').fill('把这个矩形变成圆形')
  await page.locator('.prompt-box button').click()
  await page.waitForSelector('.ai-proposal-card')
  await page.getByRole('button', { name:/应用到当前选择|确认执行/ }).first().click()
  await page.waitForFunction(() => document.querySelector('#geometry-target')?.getAttribute('rx') === '2')
  const soloGeometry = await target.evaluate((node) => ({
    x:node.getAttribute('x'), y:node.getAttribute('y'), width:node.getAttribute('width'), height:node.getAttribute('height'), rx:node.getAttribute('rx'), ry:node.getAttribute('ry'),
  }))

  const selection = await page.locator('.selection-box').boundingBox()
  if (!selection) throw new Error('missing geometry selection')
  await page.mouse.click(selection.x + selection.width / 2, selection.y + selection.height / 2, { button:'right' })
  await page.getByRole('button', { name:'收回这个元素（保留修改）' }).click()
  await page.waitForFunction((soloId) => !document.querySelector(`[data-vib-object="${soloId}"]`), soloId)
  const reattachedGeometry = await target.evaluate((node) => ({
    x:node.getAttribute('x'), y:node.getAttribute('y'), width:node.getAttribute('width'), height:node.getAttribute('height'), rx:node.getAttribute('rx'), ry:node.getAttribute('ry'), owner:node.getAttribute('data-vib-owner'),
  }))

  await page.getByRole('button', { name:/导出/ }).click()
  await page.waitForFunction(() => Boolean(window.__savedSvg))
  const exportedGeometry = await page.evaluate(() => {
    const doc = new DOMParser().parseFromString(window.__savedSvg, 'image/svg+xml')
    const node = doc.querySelector('#geometry-target')
    return node ? { x:node.getAttribute('x'), y:node.getAttribute('y'), width:node.getAttribute('width'), height:node.getAttribute('height'), rx:node.getAttribute('rx'), ry:node.getAttribute('ry') } : null
  })

  await page.getByRole('button', { name:/保存项目/ }).click()
  await page.waitForFunction(() => Boolean(window.__savedProject))
  const savedContent = await page.evaluate(() => window.__savedProject)
  const saved = JSON.parse(savedContent)
  const savedOwner = saved.objects.find((object) => object.id === owner)
  const savedOverride = savedOwner?.memberOverrides?.[String(sourceIndex)]

  await page.close()
  const page2 = await browser.newPage({ viewport:{ width:1600, height:960 } })
  page2.setDefaultTimeout(30000)
  await page2.addInitScript(installApi, { svg, savedProject:savedContent })
  await page2.goto('http://127.0.0.1:5173/', { waitUntil:'networkidle' })
  await page2.getByRole('button', { name:/打开图/ }).click()
  await page2.waitForFunction(() => document.querySelectorAll('[data-vib-owner]').length === 5000)
  await page2.getByRole('button', { name:/打开项目/ }).click()
  await page2.waitForTimeout(150)
  const restoredGeometry = await page2.locator('#geometry-target').evaluate((node) => ({
    x:node.getAttribute('x'), y:node.getAttribute('y'), width:node.getAttribute('width'), height:node.getAttribute('height'), rx:node.getAttribute('rx'), ry:node.getAttribute('ry'), owner:node.getAttribute('data-vib-owner'),
  }))
  const restoredPoint = await center(page2.locator('#geometry-target'))
  await page2.mouse.click(restoredPoint.x, restoredPoint.y, { button:'right' })
  await page2.getByRole('button', { name:/单独编辑这个/ }).click()
  await page2.waitForFunction((soloId) => Boolean(document.querySelector(`[data-vib-object="${soloId}"]`)), soloId)
  const redetachedGeometry = await page2.locator('#geometry-target').evaluate((node) => ({
    width:node.getAttribute('width'), height:node.getAttribute('height'), rx:node.getAttribute('rx'), ry:node.getAttribute('ry'),
  }))

  const isCircleRect = (state) => state?.width === '4' && state?.height === '4' && state?.rx === '2' && state?.ry === '2'
  const result = {
    soloGeometry,
    reattachedGeometry,
    exportedGeometry,
    overrideGeometryRecorded: savedOverride?.geometry?.type === 'circle' && savedOverride?.bounds?.width === 4 && savedOverride?.bounds?.height === 6,
    restoredGeometry,
    redetachedGeometry,
  }
  result.passed = isCircleRect(soloGeometry) && isCircleRect(reattachedGeometry) && reattachedGeometry.owner === owner
    && isCircleRect(exportedGeometry) && result.overrideGeometryRecorded
    && isCircleRect(restoredGeometry) && restoredGeometry.owner === owner && isCircleRect(redetachedGeometry)
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
