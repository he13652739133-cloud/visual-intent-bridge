const { chromium } = require('playwright')
const fs = require('node:fs')

const OUTPUT = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 240"><rect width="400" height="240" fill="#fff"/><text x="30" y="40">Lineage figure</text><g id="vib-series-east"><path d="M60 180 L160 120 L260 80" fill="none" stroke="#4477AA" stroke-width="2"/></g><g id="vib-series-west"><path d="M60 195 L160 150 L260 110" fill="none" stroke="#AA7744" stroke-width="2"/></g><rect id="vib-bars-east-0" x="290" y="130" width="18" height="55" fill="#55AA77"/><rect id="vib-bars-east-1" x="316" y="105" width="18" height="80" fill="#55AA77"/></svg>`

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport: { width: 1450, height: 900 } })
  page.setDefaultTimeout(15000)

  await page.addInitScript(({ OUTPUT }) => {
    window.__runPayloads = []
    window.__lineagePayloads = []
    window.__savedProject = null
    const preview = (filePath) => ({
      filePath,
      name: filePath.split('/').pop(),
      format: 'csv',
      columns: ['year', 'region', 'value'],
      stats: [
        { name: 'year', type: 'number', missing: 0, distinct: 3 },
        { name: 'region', type: 'text', missing: 0, distinct: 2 },
        { name: 'value', type: 'number', missing: 0, distinct: 3 },
      ],
      rowCount: 3,
      sampled: false,
      rows: [[2020, 'East', 1.2], [2021, 'West', 2.5], [2022, 'East', 3.1]],
    })
    window.vib = {
      discoverTools: async () => [{ id: 'python', name: 'Python', executable: 'python', available: true, version: '3.x' }],
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock', configured: true }] }),
      checkPackages: async () => ({}),
      installPackages: async () => ({ code: 0, stdout: '', stderr: '' }),
      readPreferences: async () => ({ version: 1, rules: [] }),
      writePreferences: async (payload) => ({ version: 1, ...payload }),
      readConversation: async () => ({ version: 1, messages: [] }),
      writeConversation: async (payload) => ({ version: 1, ...payload }),
      visionStatus: async () => ({ configured: false, baseUrl: '', model: '' }),
      openDataTable: async () => preview('D:/private/research/data.csv'),
      readDataTablePath: async (filePath) => preview(filePath),
      readDataLineageView: async (payload) => {
        window.__lineagePayloads.push(payload)
        const sourceRows = [[2020, 'East', 1.2], [2021, 'West', 2.5], [2022, 'East', 3.1]]
        const sourceColumns = ['year', 'region', 'value']
        const groups = payload.filterGroups?.length ? payload.filterGroups : [payload.filters || []]
        const matched = sourceRows.filter((row) => groups.some((group) => group.every((filter) => {
          if (filter.operator !== 'eq') return true
          const index = sourceColumns.indexOf(filter.column)
          return index < 0 || String(row[index]) === String(filter.value)
        })))
        return {
          filePath: payload.filePath,
          columns: payload.columns,
          rows: matched.map((row) => payload.columns.map((column) => row[sourceColumns.indexOf(column)])),
          matchedRowCount: matched.length,
          scannedRowCount: 3,
          sampled: false,
          unsupportedFilters: [],
        }
      },
      saveJson: async (payload) => {
        window.__savedProject = payload.content
        return 'D:/mock/lineage.vib-project.json'
      },
      chatAI: async () => ({
        provider: 'deepseek',
        model: 'mock',
        content: JSON.stringify({
          reply: '生成带显式数据关系的图并保存。',
          actions: [
            {
              type: 'generate-figure',
              backend: 'python',
              filename: 'lineage.svg',
              code: 'import os\npath=os.environ["VIB_DATA_PATH"]\n# read full data here\n',
              dataLineage: {
                schema: 'vib-data-lineage/v0.1',
                bindings: [
                  {
                    id: 'main', scope: 'figure', label: '主图',
                    columns: ['year', 'value', 'ghost'],
                    encodings: { x: 'year', y: 'value', color: 'region', size: 'ghost' },
                  },
                  {
                    id: 'east', scope: 'series', label: 'East 系列',
                    columns: ['year', 'value', 'region'],
                    sourceIds: ['vib-series-east'],
                    filters: [
                      { column: 'region', operator: 'eq', value: 'East' },
                      { column: 'ghost', operator: 'eq', value: 'bad' },
                    ],
                  },
                  {
                    id: 'west', scope: 'series', label: 'West 系列',
                    columns: ['year', 'value', 'region'],
                    sourceIds: ['vib-series-west'],
                    filters: [{ column: 'region', operator: 'eq', value: 'West' }],
                  },
                  {
                    id: 'east-bars', scope: 'series', label: 'East 柱组',
                    columns: ['year', 'value', 'region'],
                    sourceIdPrefixes: ['vib-bars-east-'],
                    filters: [{ column: 'region', operator: 'eq', value: 'East' }],
                  },
                  { id: 'bad', scope: 'series', label: '错误系列', columns: ['ghost'] },
                ],
              },
            },
            { type: 'save-project' },
          ],
        }),
      }),
      runGeneratedFigure: async (payload) => {
        window.__runPayloads.push(payload)
        return {
          code: 0, stdout: '', stderr: '', backend: 'python',
          outputPath: 'D:/mock/lineage.svg', scriptPath: 'D:/mock/figure.py', jobDir: 'D:/mock',
          content: OUTPUT, executedCode: payload.code, dataPath: 'D:/mock/source-data.csv',
          dataLineage: payload.dataLineage, metaPath: 'D:/mock/figure-meta.json',
        }
      },
    }
  }, { OUTPUT })

  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.getByLabel('切换 AI 面板').click()
  await page.getByRole('button', { name: '数据' }).click()
  await page.waitForSelector('.data-preview-summary')
  await page.locator('.prompt-box textarea').fill('生成并保存数据图')
  await page.locator('.prompt-box button').click()
  await page.waitForSelector('.ai-proposal-card')
  await page.getByRole('button', { name: /确认生成并加载|确认执行/ }).first().click()
  await page.waitForFunction(() => Boolean(window.__savedProject), null, { timeout: 20000 })
  await page.waitForSelector('.data-lineage-card')

  const run = await page.evaluate(() => window.__runPayloads[0])
  const lineageText = await page.locator('.data-lineage-card').textContent()
  const saved = JSON.parse(await page.evaluate(() => window.__savedProject))
  const runBindings = run.dataLineage?.bindings || []
  const savedBindings = saved.workspace?.generation?.dataLineage?.bindings || []
  const allRunColumns = JSON.stringify(runBindings)

  const eastPoint = await page.locator('[data-vib-object] path').first().evaluate((node) => {
    const path = node
    const point = path.getPointAtLength(path.getTotalLength() / 2)
    const ctm = path.getScreenCTM()
    if (!ctm) return null
    return { x: point.x * ctm.a + point.y * ctm.c + ctm.e, y: point.x * ctm.b + point.y * ctm.d + ctm.f }
  })
  if (!eastPoint) throw new Error('missing east series path')
  await page.mouse.click(eastPoint.x, eastPoint.y)
  await page.waitForFunction(() => document.querySelector('.data-lineage-head span')?.textContent?.includes('当前选择'))
  const selectedLineageText = await page.locator('.data-lineage-card').textContent()
  const selectedId = await page.locator('[data-vib-object][data-selected="true"]').getAttribute('data-vib-object')
  const hitPoint = await page.locator(`[data-vib-hit-target="${selectedId}"] path`).evaluate((node) => {
    const path = node
    const point = path.getPointAtLength(path.getTotalLength() / 2)
    const ctm = path.getScreenCTM()
    if (!ctm) return null
    return { x: point.x * ctm.a + point.y * ctm.c + ctm.e, y: point.x * ctm.b + point.y * ctm.d + ctm.f }
  })
  if (!hitPoint) throw new Error('missing selected series hit proxy geometry')
  await page.mouse.click(hitPoint.x, hitPoint.y, { button: 'right' })
  await page.waitForSelector('.canvas-context-menu')
  await page.getByRole('button', { name: '查看关联数据' }).click()
  await page.waitForFunction(() => (window.__lineagePayloads || []).length === 1)
  await page.waitForFunction(() => document.querySelector('.data-lineage-card')?.textContent?.includes('匹配 2 行'))
  const focusedTableText = await page.locator('.data-preview-scroll').textContent()
  const lineagePayload = await page.evaluate(() => window.__lineagePayloads[0])

  const westPoint = await page.locator('[data-vib-object] path').nth(1).evaluate((node) => {
    const path = node
    const point = path.getPointAtLength(path.getTotalLength() / 2)
    const ctm = path.getScreenCTM()
    if (!ctm) return null
    return { x: point.x * ctm.a + point.y * ctm.c + ctm.e, y: point.x * ctm.b + point.y * ctm.d + ctm.f }
  })
  if (!westPoint) throw new Error('missing west series path')
  await page.keyboard.down('Control')
  await page.mouse.click(westPoint.x, westPoint.y)
  await page.keyboard.up('Control')
  await page.waitForFunction(() => document.querySelector('.data-lineage-card')?.textContent?.includes('East 系列') && document.querySelector('.data-lineage-card')?.textContent?.includes('West 系列'))
  const multiSelectionBox = await page.locator('.selection-box').boundingBox()
  if (!multiSelectionBox) throw new Error('missing multi-selection box')
  await page.mouse.click(multiSelectionBox.x + multiSelectionBox.width / 2, multiSelectionBox.y + multiSelectionBox.height / 2, { button: 'right' })
  await page.waitForSelector('.canvas-context-menu')
  await page.getByRole('button', { name: '查看关联数据' }).click()
  await page.waitForFunction(() => (window.__lineagePayloads || []).length === 2)
  const multiPayload = await page.evaluate(() => window.__lineagePayloads[1])
  await page.waitForFunction(() => document.querySelector('.data-lineage-card')?.textContent?.includes('匹配 3 行'))
  const multiTableText = await page.locator('.data-preview-scroll').textContent()

  const eastBar = page.locator('#vib-bars-east-0')
  const eastBarBox = await eastBar.boundingBox()
  if (!eastBarBox) throw new Error('missing prefix-bound east bar')
  await page.mouse.click(eastBarBox.x + eastBarBox.width / 2, eastBarBox.y + eastBarBox.height / 2)
  await page.waitForFunction(() => document.querySelector('.data-lineage-card')?.textContent?.includes('East 柱组'))
  const prefixSelectedText = await page.locator('.data-lineage-card').textContent()
  await page.mouse.click(eastBarBox.x + eastBarBox.width / 2, eastBarBox.y + eastBarBox.height / 2, { button: 'right' })
  await page.waitForSelector('.canvas-context-menu')
  await page.getByRole('button', { name: '查看关联数据' }).click()
  await page.waitForFunction(() => (window.__lineagePayloads || []).length === 3)
  const prefixPayload = await page.evaluate(() => window.__lineagePayloads[2])

  const result = {
    validBindingsKept: runBindings.length === 4 && runBindings.some((binding) => binding.id === 'main') && runBindings.some((binding) => binding.id === 'east') && runBindings.some((binding) => binding.id === 'west') && runBindings.some((binding) => binding.id === 'east-bars'),
    invalidColumnRemoved: !allRunColumns.includes('ghost'),
    validEncodingKept: runBindings.find((binding) => binding.id === 'main')?.encodings?.x === 'year'
      && runBindings.find((binding) => binding.id === 'main')?.encodings?.y === 'value'
      && runBindings.find((binding) => binding.id === 'main')?.encodings?.color === 'region',
    filterKept: runBindings.find((binding) => binding.id === 'east')?.filters?.[0]?.column === 'region',
    sourceIdsPreserved: runBindings.find((binding) => binding.id === 'east')?.sourceIds?.[0] === 'vib-series-east' && runBindings.find((binding) => binding.id === 'west')?.sourceIds?.[0] === 'vib-series-west',
    prefixPreserved: runBindings.find((binding) => binding.id === 'east-bars')?.sourceIdPrefixes?.[0] === 'vib-bars-east-',
    uiShowsLineage: Boolean(lineageText?.includes('图形 ↔ 数据关系') && lineageText.includes('主图') && lineageText.includes('East 系列') && lineageText.includes('West 系列') && !lineageText.includes('ghost')),
    selectionNarrowsLineage: Boolean(selectedLineageText?.includes('当前选择') && selectedLineageText.includes('East 系列') && !selectedLineageText.includes('West 系列') && !selectedLineageText.includes('主图')),
    rightClickRequestsFocusedRows: JSON.stringify(lineagePayload.columns) === JSON.stringify(['year','value','region']) && lineagePayload.filterGroups?.[0]?.[0]?.column === 'region' && lineagePayload.filterGroups?.[0]?.[0]?.value === 'East',
    focusedTableHidesOtherSeries: Boolean(focusedTableText?.includes('East') && focusedTableText.includes('2022') && !focusedTableText.includes('West')),
    multiSeriesUsesOrGroups: multiPayload.filterGroups?.length === 2 && new Set(multiPayload.filterGroups.map((group) => group?.[0]?.value)).has('East') && new Set(multiPayload.filterGroups.map((group) => group?.[0]?.value)).has('West'),
    multiSeriesShowsUnionRows: Boolean(multiTableText?.includes('East') && multiTableText?.includes('West') && multiTableText?.includes('2021')),
    prefixSelectionNarrowsLineage: Boolean(prefixSelectedText?.includes('East 柱组') && !prefixSelectedText.includes('West 系列') && !prefixSelectedText.includes('主图')),
    prefixRightClickLoadsRows: prefixPayload.filterGroups?.[0]?.[0]?.column === 'region' && prefixPayload.filterGroups?.[0]?.[0]?.value === 'East',
    projectPersistsLineage: JSON.stringify(savedBindings) === JSON.stringify(runBindings),
  }
  result.passed = Object.values(result).every(Boolean)
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
