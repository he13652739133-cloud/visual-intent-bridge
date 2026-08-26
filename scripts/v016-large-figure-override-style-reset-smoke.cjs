const { chromium } = require('playwright')
const fs = require('node:fs')

function svgFor(count = 5000) {
  const cols = 100, gap = 6, w = 680, h = Math.ceil(count / cols) * gap + 90
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#fff"/><text x="24" y="28" font-family="Arial" font-size="18">Override reset</text>`]
  for (let i = 0; i < count; i++) {
    const x = 35 + (i % cols) * gap
    const y = 55 + Math.floor(i / cols) * gap
    const id = i === 10 ? 'target-point' : i === 11 ? 'hidden-point' : i === 12 ? 'helper-point' : ''
    parts.push(`<circle${id ? ` id="${id}"` : ''} cx="${x}" cy="${y}" r="1.6" fill="#4477AA"/>`)
  }
  parts.push('</svg>')
  return parts.join('')
}

function mockApi(savedContent) {
  return ({ svg, savedContent }) => {
    window.__savedProject = savedContent || null
    window.__savedSvg = null
    window.vib = {
      openSvg: async () => ({ filePath:'D:/mock/override-reset.svg', content:svg }),
      openJson: async () => window.__savedProject ? ({ filePath:'D:/mock/override-reset.vib-project.json', content:window.__savedProject }) : null,
      saveJson: async (payload) => { window.__savedProject = payload.content; return 'D:/mock/override-reset.vib-project.json' },
      saveSvg: async (payload) => { window.__savedSvg = payload.content; return 'D:/mock/override-reset-export.svg' },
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
}

async function center(locator) {
  const box = await locator.boundingBox()
  if (!box) throw new Error('missing element box')
  return { x:box.x + box.width / 2, y:box.y + box.height / 2 }
}

async function detachPoint(page, id) {
  const point = page.locator(`#${id}`)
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
  const svg = svgFor()
  const page = await browser.newPage({ viewport:{ width:1600, height:960 } })
  page.setDefaultTimeout(30000)
  await page.addInitScript(mockApi(null), { svg, savedContent:null })
  await page.goto('http://127.0.0.1:5173/', { waitUntil:'networkidle' })
  await page.getByRole('button', { name:/打开图/ }).click()
  await page.waitForFunction(() => document.querySelectorAll('[data-vib-owner]').length === 5000)

  const target = page.locator('#target-point')
  const targetOwner = await target.getAttribute('data-vib-owner')
  if (!targetOwner) throw new Error('missing target owner')
  const targetPoint = await center(target)
  await page.mouse.click(targetPoint.x, targetPoint.y)
  if (!(await page.locator('.inspector-panel').isVisible())) await page.getByLabel('切换属性面板').click()
  await page.locator('.style-controls input[type="color"]').nth(1).fill('#cc3344')
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#target-point')).fill.includes('204, 51, 68'))
  const layerStyledRed = await page.locator(`[data-vib-owner="${targetOwner}"]`).nth(20).evaluate((node) => getComputedStyle(node).fill)

  const detachedTarget = await detachPoint(page, 'target-point')
  await page.getByRole('button', { name:/恢复原图样式/ }).click()
  const targetSolo = page.locator(`[data-vib-object="${detachedTarget.soloId}"] #target-point`)
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#target-point')).fill.includes('68, 119, 170'))
  const targetResetBlue = await targetSolo.evaluate((node) => getComputedStyle(node).fill)

  const detachedHidden = await detachPoint(page, 'hidden-point')
  await page.keyboard.press('Delete')
  await page.waitForFunction((soloId) => document.querySelector(`[data-vib-object="${soloId}"]`)?.getAttribute('data-hidden') === 'true', detachedHidden.soloId)

  const detachedHelper = await detachPoint(page, 'helper-point')
  const helperSolo = page.locator(`[data-vib-object="${detachedHelper.soloId}"]`)
  const helperPoint = await center(helperSolo)
  await page.mouse.click(helperPoint.x, helperPoint.y, { button:'right' })
  await page.waitForSelector('.canvas-context-menu')
  await page.getByRole('button', { name:'收回全部已展开对象（保留修改）' }).click()
  await page.waitForFunction(() => document.querySelectorAll('.vib-detached-member').length === 0)

  const reattachedTargetFill = await page.locator('#target-point').evaluate((node) => getComputedStyle(node).fill)
  const reattachedHiddenDisplay = await page.locator('#hidden-point').evaluate((node) => getComputedStyle(node).display)
  const reattachedHelperFill = await page.locator('#helper-point').evaluate((node) => getComputedStyle(node).fill)
  await page.locator('.style-controls input[type="color"]').nth(1).fill('#22aa66')
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#helper-point')).fill.includes('34, 170, 102'))
  const targetAfterLayerRestyle = await page.locator('#target-point').evaluate((node) => getComputedStyle(node).fill)
  const hiddenAfterLayerRestyle = await page.locator('#hidden-point').evaluate((node) => getComputedStyle(node).display)
  const helperAfterLayerRestyle = await page.locator('#helper-point').evaluate((node) => getComputedStyle(node).fill)

  await page.getByRole('button', { name:/导出/ }).click()
  await page.waitForFunction(() => Boolean(window.__savedSvg))
  const exportState = await page.evaluate(() => {
    const doc = new DOMParser().parseFromString(window.__savedSvg, 'image/svg+xml')
    const target = doc.querySelector('#target-point')
    const hidden = doc.querySelector('#hidden-point')
    const helper = doc.querySelector('#helper-point')
    return {
      targetInlineFill: target?.style.fill || '',
      targetFillAttr: target?.getAttribute('fill') || '',
      hiddenDisplay: hidden?.getAttribute('display') || '',
      helperInlineFill: helper?.style.fill || '',
    }
  })

  await page.getByRole('button', { name:/保存项目/ }).click()
  await page.waitForFunction(() => Boolean(window.__savedProject))
  const savedContent = await page.evaluate(() => window.__savedProject)
  const saved = JSON.parse(savedContent)
  const savedOwner = saved.objects.find((object) => object.id === targetOwner)
  const targetOverride = savedOwner?.memberOverrides?.[String(detachedTarget.sourceIndex)]
  const hiddenOverride = savedOwner?.memberOverrides?.[String(detachedHidden.sourceIndex)]
  const helperOverride = savedOwner?.memberOverrides?.[String(detachedHelper.sourceIndex)]

  await page.close()
  const page2 = await browser.newPage({ viewport:{ width:1600, height:960 } })
  page2.setDefaultTimeout(30000)
  await page2.addInitScript(mockApi(savedContent), { svg, savedContent })
  await page2.goto('http://127.0.0.1:5173/', { waitUntil:'networkidle' })
  await page2.getByRole('button', { name:/打开图/ }).click()
  await page2.waitForFunction(() => document.querySelectorAll('[data-vib-owner]').length === 5000)
  await page2.getByRole('button', { name:/打开项目/ }).click()
  await page2.waitForTimeout(150)
  const restoredTargetFill = await page2.locator('#target-point').evaluate((node) => getComputedStyle(node).fill)
  const restoredHiddenDisplay = await page2.locator('#hidden-point').evaluate((node) => getComputedStyle(node).display)
  const restoredHelperFill = await page2.locator('#helper-point').evaluate((node) => getComputedStyle(node).fill)

  const result = {
    layerStyledRed,
    targetResetBlue,
    reattachedTargetFill,
    reattachedHiddenDisplay,
    reattachedHelperFill,
    targetResetRecorded: targetOverride?.styleReset?.includes('fill') === true && !targetOverride?.style?.fill,
    hiddenRecorded: hiddenOverride?.hidden === true,
    helperHasNoOverride: helperOverride === undefined,
    exportTargetUsesOriginalFill: !exportState.targetInlineFill && exportState.targetFillAttr === '#4477AA',
    exportHiddenPreserved: exportState.hiddenDisplay === 'none',
    exportHelperInheritsLayer: /#22aa66|rgb\(34,\s*170,\s*102\)/i.test(exportState.helperInlineFill),
    targetAfterLayerRestyle,
    hiddenAfterLayerRestyle,
    helperAfterLayerRestyle,
    restoredTargetFill,
    restoredHiddenDisplay,
    restoredHelperFill,
  }
  result.passed = /204, 51, 68/.test(layerStyledRed)
    && /68, 119, 170/.test(targetResetBlue)
    && /68, 119, 170/.test(reattachedTargetFill)
    && reattachedHiddenDisplay === 'none'
    && /204, 51, 68/.test(reattachedHelperFill)
    && /68, 119, 170/.test(targetAfterLayerRestyle) && hiddenAfterLayerRestyle === 'none' && /34, 170, 102/.test(helperAfterLayerRestyle)
    && result.targetResetRecorded && result.hiddenRecorded && result.helperHasNoOverride
    && result.exportTargetUsesOriginalFill && result.exportHiddenPreserved && result.exportHelperInheritsLayer
    && /68, 119, 170/.test(restoredTargetFill) && restoredHiddenDisplay === 'none' && /34, 170, 102/.test(restoredHelperFill)
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
