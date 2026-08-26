const { chromium } = require('playwright')
const fs = require('node:fs')

function svgFor(count = 5000) {
  const cols = 250, gap = 4, w = 1080, h = Math.ceil(count / cols) * gap + 90
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#fff"/><text x="24" y="28" font-family="Arial" font-size="18">Multi owner reattach</text>`]
  for (let i = 0; i < count; i++) {
    const x = 35 + (i % cols) * gap
    const y = 55 + Math.floor(i / cols) * gap
    const id = i === 799 ? 'boundary-left' : i === 800 ? 'boundary-right' : ''
    parts.push(`<circle${id ? ` id="${id}"` : ''} cx="${x}" cy="${y}" r="1.2" fill="#4477AA"/>`)
  }
  parts.push('</svg>')
  return parts.join('')
}

async function center(locator) {
  const box = await locator.boundingBox()
  if (!box) throw new Error('missing box')
  return { x:box.x + box.width / 2, y:box.y + box.height / 2 }
}

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless:true, executablePath:fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport:{ width:1600, height:960 } })
  page.setDefaultTimeout(30000)
  await page.addInitScript((svg) => {
    window.__savedProject = null
    window.vib = {
      openSvg: async () => ({ filePath:'D:/mock/multiowner.svg', content:svg }),
      saveJson: async (payload) => { window.__savedProject = payload.content; return 'D:/mock/multiowner.vib-project.json' },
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
  const left = page.locator('#boundary-left')
  const right = page.locator('#boundary-right')
  const leftOwner = await left.getAttribute('data-vib-owner')
  const rightOwner = await right.getAttribute('data-vib-owner')
  const leftIndex = await left.getAttribute('data-vib-source-index')
  const rightIndex = await right.getAttribute('data-vib-source-index')
  if (!leftOwner || !rightOwner || leftIndex === null || rightIndex === null || leftOwner === rightOwner) throw new Error('fixture did not cross aggregate owners')

  const p = await center(left)
  await page.mouse.click(p.x, p.y, { button:'right' })
  await page.waitForSelector('.canvas-context-menu')
  await page.getByRole('button', { name:/展开附近 100 个/ }).click()
  await page.waitForFunction(() => document.querySelectorAll('.vib-detached-member').length === 100)
  const leftSoloId = `obj-${leftIndex}-solo`
  const rightSoloId = `obj-${rightIndex}-solo`
  const bothBoundaryDetached = await page.locator(`[data-vib-object="${leftSoloId}"], [data-vib-object="${rightSoloId}"]`).count()
  const leftCountAfterExpand = Number(await page.locator(`[data-vib-object="${leftOwner}"]`).getAttribute('data-vib-aggregate-count'))
  const rightCountAfterExpand = Number(await page.locator(`[data-vib-object="${rightOwner}"]`).getAttribute('data-vib-aggregate-count'))

  const leftSolo = page.locator(`[data-vib-object="${leftSoloId}"]`)
  const leftPoint = await center(leftSolo)
  await page.mouse.click(leftPoint.x, leftPoint.y)
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(320)
  const rightSolo = page.locator(`[data-vib-object="${rightSoloId}"]`)
  const rightPoint = await center(rightSolo)
  const leftPointBeforeRightClick = await center(leftSolo)
  const nearestDomDetachedAtRightClick = await page.evaluate(({ x, y }) => {
    return Array.from(document.querySelectorAll('.vib-detached-member'))
      .map((node) => {
        const box = node.getBoundingClientRect()
        return {
          id: node.getAttribute('data-vib-object'),
          tag: node.firstElementChild?.tagName?.toLowerCase() || '',
          locked: node.getAttribute('data-locked'),
          hidden: node.getAttribute('data-hidden'),
          distance: Math.hypot(x - (box.left + box.width / 2), y - (box.top + box.height / 2)),
        }
      })
      .sort((a, b) => a.distance - b.distance)
      .slice(0, 3)
  }, rightPoint)
  await page.mouse.click(rightPoint.x, rightPoint.y)
  const selectedAfterRightClick = await page.locator('[data-vib-object][data-selected="true"]').getAttribute('data-vib-object')
  await page.keyboard.press('ArrowDown')
  await page.waitForTimeout(320)

  const selection = await page.locator('.selection-box').boundingBox()
  if (!selection) throw new Error('missing selection before multi-owner reattach')
  await page.mouse.click(selection.x + selection.width / 2, selection.y + selection.height / 2, { button:'right' })
  await page.getByRole('button', { name:'收回全部已展开对象（保留修改）' }).click()
  await page.waitForFunction(() => document.querySelectorAll('.vib-detached-member').length === 0)
  const leftTransform = await page.locator('#boundary-left').getAttribute('transform')
  const rightTransform = await page.locator('#boundary-right').getAttribute('transform')
  const leftRestoredCount = Number(await page.locator(`[data-vib-object="${leftOwner}"]`).getAttribute('data-vib-aggregate-count'))
  const rightRestoredCount = Number(await page.locator(`[data-vib-object="${rightOwner}"]`).getAttribute('data-vib-aggregate-count'))

  await page.keyboard.press('Control+z')
  await page.waitForFunction(() => document.querySelectorAll('.vib-detached-member').length === 100)
  const undoLeftTransform = await page.locator(`[data-vib-object="${leftSoloId}"]`).getAttribute('transform')
  const undoRightTransform = await page.locator(`[data-vib-object="${rightSoloId}"]`).getAttribute('transform')
  await page.keyboard.press('Control+y')
  await page.waitForFunction(() => document.querySelectorAll('.vib-detached-member').length === 0)
  const redoLeftTransform = await page.locator('#boundary-left').getAttribute('transform')
  const redoRightTransform = await page.locator('#boundary-right').getAttribute('transform')

  await page.getByRole('button', { name:/保存项目/ }).click()
  await page.waitForFunction(() => Boolean(window.__savedProject))
  const saved = JSON.parse(await page.evaluate(() => window.__savedProject))
  const savedLeftOwner = saved.objects.find((object) => object.id === leftOwner)
  const savedRightOwner = saved.objects.find((object) => object.id === rightOwner)
  const leftOverride = savedLeftOwner?.memberOverrides?.[String(leftIndex)]
  const rightOverride = savedRightOwner?.memberOverrides?.[String(rightIndex)]

  const result = {
    leftOwner,
    rightOwner,
    bothBoundaryDetached,
    leftCountAfterExpand,
    rightCountAfterExpand,
    leftPointBeforeRightClick,
    rightPoint,
    nearestDomDetachedAtRightClick,
    selectedAfterRightClick,
    screenDistanceAtRightClick: Math.hypot(leftPointBeforeRightClick.x - rightPoint.x, leftPointBeforeRightClick.y - rightPoint.y),
    leftTransform,
    rightTransform,
    leftRestoredCount,
    rightRestoredCount,
    undoLeftTransform,
    undoRightTransform,
    redoLeftTransform,
    redoRightTransform,
    leftOverride,
    rightOverride,
    leftOverrideRecorded: leftOverride?.matrix?.e === 1 && leftOverride?.matrix?.f === 0,
    rightOverrideRecorded: rightOverride?.matrix?.e === 0 && rightOverride?.matrix?.f === 1,
  }
  result.passed = bothBoundaryDetached === 2 && leftCountAfterExpand < 800 && rightCountAfterExpand < 800
    && /matrix\(1 0 0 1 1 0\)/.test(leftTransform || '') && /matrix\(1 0 0 1 0 1\)/.test(rightTransform || '')
    && leftRestoredCount === 800 && rightRestoredCount === 800
    && /matrix\(1 0 0 1 1 0\)/.test(undoLeftTransform || '') && /matrix\(1 0 0 1 0 1\)/.test(undoRightTransform || '')
    && /matrix\(1 0 0 1 1 0\)/.test(redoLeftTransform || '') && /matrix\(1 0 0 1 0 1\)/.test(redoRightTransform || '')
    && result.leftOverrideRecorded && result.rightOverrideRecorded
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
