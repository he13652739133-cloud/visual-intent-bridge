const { chromium } = require('playwright')
const fs = require('node:fs')

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420">
  <defs><clipPath id="clip-a"><rect x="40" y="30" width="260" height="190"/></clipPath></defs>
  <rect width="640" height="420" style="fill:#ffffff"/>
  <g transform="translate(55 38)" style="fill:#4C72B0;stroke:#263238;stroke-width:2">
    <g transform="scale(1.25)" clip-path="url(#clip-a)">
      <circle id="nested-point" cx="120" cy="90" r="14"/>
      <text id="nested-label" x="150" y="95" style="font-size:18px;font-family:Arial">Nested point</text>
    </g>
  </g>
</svg>`

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport: { width: 1500, height: 940 } })
  page.setDefaultTimeout(10000)
  await page.addInitScript(({ SVG }) => {
    window.__savedProject = null
    window.__savedSvg = ''
    window.__openCount = 0
    window.__conversation = { id: 'chat-1', title: 'Duplicate', folder: '', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), messages: [] }
    window.vib = {
      openSvg: async () => { window.__openCount += 1; return { filePath: 'D:/mock/nested.svg', content: SVG } },
      readSvgPath: async (filePath) => ({ filePath, content: SVG }),
      discoverTools: async () => [],
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock', configured: true }] }),
      checkPackages: async () => ({ svglite: true, ggplot2: true }),
      visionStatus: async () => ({ configured: false, baseUrl: '', model: '' }),
      readPreferences: async () => ({ version: 1, rules: [] }),
      writePreferences: async (payload) => ({ version: 1, rules: payload.rules || [] }),
      listConversations: async () => ({ version: 2, activeId: 'chat-1', conversations: [{ id: 'chat-1', title: 'Duplicate', folder: '', createdAt: window.__conversation.createdAt, updatedAt: window.__conversation.updatedAt, messageCount: window.__conversation.messages.length }] }),
      readConversation: async () => ({ version: 2, ...JSON.parse(JSON.stringify(window.__conversation)) }),
      writeConversation: async (payload) => { window.__conversation = { ...window.__conversation, ...JSON.parse(JSON.stringify(payload)) }; return { version: 2, ...window.__conversation } },
      saveJson: async (payload) => { window.__savedProject = payload; return 'D:/mock/duplicate.vib-project.json' },
      openJson: async () => window.__savedProject ? { filePath: 'D:/mock/duplicate.vib-project.json', content: window.__savedProject.content } : null,
      saveSvg: async (payload) => { window.__savedSvg = payload.content; return 'D:/mock/duplicate-export.svg' },
      chatAI: async () => ({ provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '收到。', actions: [] }) }),
      testAI: async () => ({ provider: 'deepseek', model: 'mock', content: 'OK' }),
    }
  }, { SVG })

  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /打开图/ }).click()
  await page.waitForSelector('#nested-point')
  const source = page.locator('[data-vib-object]').filter({ has: page.locator('#nested-point') }).first()
  const sourceId = await source.getAttribute('data-vib-object')
  const sourceBox = await source.boundingBox()
  if (!sourceId || !sourceBox) throw new Error('nested source missing')
  await page.mouse.click(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2)
  await page.waitForTimeout(80)
  const selectedBeforeDuplicate = await page.locator('[data-selected="true"]').count()
  const beforeCount = await page.locator('[data-vib-object]').count()
  await page.getByLabel('对象快捷操作').click()
  await page.getByRole('button', { name: '复制', exact: true }).click()
  await page.waitForTimeout(140)
  const afterCount = await page.locator('[data-vib-object]').count()
  const clone = page.locator('[data-vib-synthetic="true"]').last()
  const cloneBox = await clone.boundingBox()
  const cloneFacts = await clone.evaluate((wrapper) => {
    const circle = wrapper.querySelector('circle')
    const groups = [...wrapper.querySelectorAll('g')]
    return {
      synthetic: wrapper.getAttribute('data-vib-synthetic'),
      fill: circle ? getComputedStyle(circle).fill : '',
      stroke: circle ? getComputedStyle(circle).stroke : '',
      hasTranslateAncestor: groups.some((g) => /translate\(55[ ,]38\)/.test(g.getAttribute('transform') || '')),
      hasScaleAncestor: groups.some((g) => /scale\(1\.25\)/.test(g.getAttribute('transform') || '')),
      hasClip: groups.some((g) => (g.getAttribute('clip-path') || '').includes('#clip-a')),
    }
  })
  if (!cloneBox) throw new Error('clone box missing')
  const screenOffset = { x: cloneBox.x - sourceBox.x, y: cloneBox.y - sourceBox.y }

  await page.getByRole('button', { name: '保存项目' }).click()
  await page.waitForFunction(() => Boolean(window.__savedProject))
  const persisted = await page.evaluate(() => {
    const parsed = JSON.parse(window.__savedProject.content)
    const clone = parsed.objects.find((o) => o.synthetic?.kind === 'clone')
    return clone ? {
      kind: clone.synthetic.kind,
      sourceIndex: clone.sourceIndex,
      hasMarkup: Boolean(clone.synthetic.markup),
      lineageCount: (clone.lineageSourceIds || []).length,
      sourceId: clone.sourceId || null,
    } : null
  })

  await page.getByRole('button', { name: '导出图' }).click()
  await page.waitForFunction(() => Boolean(window.__savedSvg))
  const exportedCloneCount = await page.evaluate(() => (String(window.__savedSvg).match(/data-vib-user-object/g) || []).length)

  await page.keyboard.press('Control+z')
  await page.waitForTimeout(100)
  const afterUndo = await page.locator('[data-vib-synthetic="true"]').count()
  await page.keyboard.press('Control+y')
  await page.waitForTimeout(100)
  const afterRedo = await page.locator('[data-vib-synthetic="true"]').count()

  await page.getByRole('button', { name: '打开项目' }).click()
  await page.waitForTimeout(180)
  const afterProjectRestore = await page.locator('[data-vib-synthetic="true"]').count()
  const restoredFill = await page.locator('[data-vib-synthetic="true"]').last().locator('circle').evaluate((node) => getComputedStyle(node).fill)

  const sourceAfterRestore = page.locator('[data-vib-object]').filter({ has: page.locator('#nested-point') }).first()
  const sourceAfterRestoreBox = await sourceAfterRestore.boundingBox()
  if (!sourceAfterRestoreBox) throw new Error('restored source missing')
  await page.mouse.click(sourceAfterRestoreBox.x + sourceAfterRestoreBox.width / 2, sourceAfterRestoreBox.y + sourceAfterRestoreBox.height / 2)
  const beforeShortcutDuplicate = await page.locator('[data-vib-synthetic="true"]').count()
  await page.keyboard.press('Control+d')
  await page.waitForTimeout(120)
  const afterShortcutDuplicate = await page.locator('[data-vib-synthetic="true"]').count()
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(100)
  const afterShortcutUndo = await page.locator('[data-vib-synthetic="true"]').count()

  const result = {
    selectedBeforeDuplicate,
    beforeCount,
    afterCount,
    cloneFacts,
    screenOffset,
    persisted,
    exportedCloneCount,
    afterUndo,
    afterRedo,
    afterProjectRestore,
    restoredFill,
    beforeShortcutDuplicate,
    afterShortcutDuplicate,
    afterShortcutUndo,
  }
  result.passed = Boolean(
    selectedBeforeDuplicate === 1 && afterCount === beforeCount + 1 && cloneFacts.synthetic === 'true' &&
    /76,\s*114,\s*176/.test(cloneFacts.fill) && cloneFacts.hasTranslateAncestor && cloneFacts.hasScaleAncestor && cloneFacts.hasClip &&
    screenOffset.x > 5 && screenOffset.y > 5 && screenOffset.x < 30 && screenOffset.y < 30 &&
    persisted?.kind === 'clone' && persisted.sourceIndex === -1 && persisted.hasMarkup && persisted.lineageCount === 0 && persisted.sourceId === null &&
    exportedCloneCount >= 1 && afterUndo === 0 && afterRedo === 1 && afterProjectRestore === 1 && /76,\s*114,\s*176/.test(restoredFill) &&
    afterShortcutDuplicate === beforeShortcutDuplicate + 1 && afterShortcutUndo === beforeShortcutDuplicate
  )
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
