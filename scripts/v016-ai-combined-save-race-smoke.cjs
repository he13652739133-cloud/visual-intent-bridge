const { chromium } = require('playwright')
const fs = require('node:fs')

const OLD = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 300"><rect width="500" height="300" fill="#fff"/><text x="30" y="35">Old chart</text><circle cx="130" cy="150" r="8" fill="#4477AA"/></svg>`
const NEW = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 300"><rect width="500" height="300" fill="#fff"/><text x="30" y="35">New chart</text><circle cx="210" cy="150" r="8" fill="#EE6677"/><circle cx="270" cy="120" r="8" fill="#4477AA"/></svg>`

async function setup(browser, mode) {
  const page = await browser.newPage({ viewport:{ width:1450, height:900 } })
  page.setDefaultTimeout(15000)
  await page.addInitScript(({ OLD, NEW, mode }) => {
    window.__saved = null
    window.__runs = 0
    window.__replayPayload = null
    window.vib = {
      openSvg: async () => ({ filePath:'D:/mock/old.svg', content:OLD }),
      saveJson: async (payload) => { window.__saved = payload.content; return 'D:/mock/combined.vib-project.json' },
      replayR: async (payload) => { window.__replayPayload = payload; return { code:0, stdout:'ok', stderr:'', sourcePath:payload.sourceSvgPath, intentPath:'D:/mock/intent.json', outputPath:'D:/mock/replay.svg' } },
      readDataTablePath: async (filePath) => {
        await new Promise((resolve) => setTimeout(resolve, 450))
        return { filePath, name:'generated.csv', columns:['x','y'], rows:[[1,2],[2,3]], rowCount:2, sampled:false, stats:[{name:'x',type:'number'},{name:'y',type:'number'}] }
      },
      discoverTools: async () => [{ id:'python', name:'Python', executable:'python', available:true, version:'3.x' }],
      aiStatus: async () => ({ defaultProvider:'deepseek', providers:[{ provider:'deepseek', label:'DeepSeek', baseUrl:'mock', model:'mock', configured:true }] }),
      checkPackages: async () => ({}),
      readPreferences: async () => ({ version:1, rules:[] }),
      writePreferences: async (p) => p,
      readConversation: async () => ({ version:1, messages:[] }),
      writeConversation: async (p) => ({ version:1, ...p }),
      visionStatus: async () => ({ configured:false, baseUrl:'', model:'' }),
      chatAI: async () => mode === 'move-save'
        ? ({ provider:'deepseek', model:'mock', content:JSON.stringify({ reply:'移动并保存。', actions:[{type:'move',dx:10,dy:0},{type:'save-project'}] }) })
        : mode === 'move-replay'
          ? ({ provider:'deepseek', model:'mock', content:JSON.stringify({ reply:'移动并R出图。', actions:[{type:'move',dx:10,dy:0},{type:'replay-r'}] }) })
        : mode === 'generate-template'
          ? ({ provider:'deepseek', model:'mock', content:JSON.stringify({ reply:'生成并做成模板。', actions:[{type:'generate-figure',backend:'python',filename:'new.svg',code:'print("new-code")'},{type:'save-template'}] }) })
          : mode === 'generate-data-save'
            ? ({ provider:'deepseek', model:'mock', content:JSON.stringify({ reply:'生成数据图并保存。', actions:[{type:'generate-figure',backend:'python',filename:'new.svg',code:'print("new-data-code")'},{type:'save-project'}] }) })
            : mode === 'generate-fail-template'
              ? ({ provider:'deepseek', model:'mock', content:JSON.stringify({ reply:'生成失败测试并做成模板。', actions:[{type:'generate-figure',backend:'python',filename:'failed.svg',code:'print("fail")'},{type:'save-template'}] }) })
              : mode === 'generate-fail-save'
                ? ({ provider:'deepseek', model:'mock', content:JSON.stringify({ reply:'生成失败测试并保存。', actions:[{type:'generate-figure',backend:'python',filename:'failed.svg',code:'print("fail")'},{type:'save-project'}] }) })
            : ({ provider:'deepseek', model:'mock', content:JSON.stringify({ reply:'生成并保存。', actions:[{type:'generate-figure',backend:'python',filename:'new.svg',code:'print("new-code")'},{type:'save-project'}] }) }),
      runGeneratedFigure: async (payload) => {
        window.__runs += 1
        if (mode === 'generate-fail-save' || mode === 'generate-fail-template') return { code:1, stdout:'', stderr:'mock generation failure', backend:'python', outputPath:'', scriptPath:'', jobDir:'D:/mock', content:'', executedCode:payload.code }
        return { code:0, stdout:'', stderr:'', backend:'python', outputPath:'D:/mock/new.svg', scriptPath:'D:/mock/new.py', dataPath: mode === 'generate-data-save' ? 'D:/mock/generated.csv' : undefined, jobDir:'D:/mock', content:NEW, executedCode:payload.code }
      },
    }
  }, { OLD, NEW, mode })
  await page.goto('http://127.0.0.1:5173/', { waitUntil:'networkidle' })
  await page.getByRole('button', { name:/打开图/ }).click()
  await page.getByLabel('切换 AI 面板').click()
  return page
}

async function testMoveSave(browser) {
  const page = await setup(browser, 'move-save')
  const circle = page.locator('[data-vib-object] circle').first()
  const box = await circle.boundingBox()
  if (!box) throw new Error('circle missing')
  await page.mouse.click(box.x + box.width/2, box.y + box.height/2)
  const id = await page.locator('[data-vib-object][data-selected="true"]').getAttribute('data-vib-object')
  await page.locator('.prompt-box textarea').fill('移动并保存')
  await page.locator('.prompt-box button').click()
  await page.waitForSelector('.ai-proposal-card')
  await page.getByRole('button', { name:'确认执行' }).click()
  await page.waitForFunction(() => Boolean(window.__saved))
  const saved = JSON.parse(await page.evaluate(() => window.__saved))
  const object = saved.objects.find((o) => o.id === id)
  const conversation = (saved.conversation?.messages || []).map((m) => m.content)
  const conversationHasApplied = conversation.some((text) => String(text).includes('已应用：'))
  const hasMoveEdit = saved.edits.some((edit) => edit.action === 'move' && edit.objectIds.includes(id) && edit.before?.[id]?.e === 0 && edit.after?.[id]?.e === 10)
  const result = { matrixE: object?.matrix?.e, conversationHasApplied, hasMoveEdit, passed: object?.matrix?.e === 10 && conversationHasApplied && hasMoveEdit }
  await page.close()
  return result
}

async function testLockedMoveSave(browser) {
  const page = await setup(browser, 'move-save')
  const circle = page.locator('[data-vib-object] circle').first()
  const box = await circle.boundingBox()
  if (!box) throw new Error('circle missing')
  await page.mouse.click(box.x + box.width/2, box.y + box.height/2)
  const id = await page.locator('[data-vib-object][data-selected="true"]').getAttribute('data-vib-object')
  await page.getByLabel('切换属性面板').click()
  await page.getByTitle('锁定').click()
  await page.waitForTimeout(120)
  await page.locator('.prompt-box textarea').fill('移动并保存')
  await page.locator('.prompt-box button').click()
  await page.waitForSelector('.ai-proposal-card')
  await page.getByRole('button', { name:'确认执行' }).click()
  await page.waitForFunction(() => Boolean(window.__saved))
  const saved = JSON.parse(await page.evaluate(() => window.__saved))
  const object = saved.objects.find((o) => o.id === id)
  const moveEdits = saved.edits.filter((edit) => edit.action === 'move' && edit.objectIds.includes(id))
  const conversation = (saved.conversation?.messages || []).map((m) => String(m.content))
  const falselyClaimsApplied = conversation.some((text) => text.includes('已应用：移动并保存'))
  const result = { matrixE: object?.matrix?.e, moveEdits:moveEdits.length, falselyClaimsApplied }
  result.passed = result.matrixE === 0 && result.moveEdits === 0 && !falselyClaimsApplied
  await page.close()
  return result
}

async function testGenerateSave(browser) {
  const page = await setup(browser, 'generate-save')
  await page.locator('.prompt-box textarea').fill('生成并保存新图')
  await page.locator('.prompt-box button').click()
  await page.waitForSelector('.ai-proposal-card')
  const confirm = page.getByRole('button', { name:/确认生成并加载|确认执行/ }).first()
  await confirm.click()
  await page.waitForFunction(() => Boolean(window.__saved))
  const saved = JSON.parse(await page.evaluate(() => window.__saved))
  const runs = await page.evaluate(() => window.__runs)
  const texts = saved.objects.map((o) => o.textContent).filter(Boolean)
  const conversation = (saved.conversation?.messages || []).map((m) => m.content)
  const result = {
    runs,
    sourcePath: saved.source?.filePath,
    texts,
    generationCode: saved.workspace?.generation?.code,
    conversationHasLoadResult: conversation.some((text) => String(text).includes('图已经生成并加载到右侧画布')),
  }
  result.passed = runs === 1 && result.sourcePath === 'D:/mock/new.svg' && texts.includes('New chart') && !texts.includes('Old chart') && result.generationCode === 'print("new-code")' && result.conversationHasLoadResult
  await page.close()
  return result
}

async function testMoveReplay(browser) {
  const page = await setup(browser, 'move-replay')
  const circle = page.locator('[data-vib-object] circle').first()
  const box = await circle.boundingBox()
  if (!box) throw new Error('circle missing')
  await page.mouse.click(box.x + box.width/2, box.y + box.height/2)
  const id = await page.locator('[data-vib-object][data-selected="true"]').getAttribute('data-vib-object')
  await page.locator('.prompt-box textarea').fill('移动并R出图')
  await page.locator('.prompt-box button').click()
  await page.waitForSelector('.ai-proposal-card')
  await page.getByRole('button', { name:'应用到当前选择' }).click()
  await page.waitForFunction(() => Boolean(window.__replayPayload))
  const payload = await page.evaluate(() => window.__replayPayload)
  const object = payload.intent.objects.find((o) => o.id === id)
  const hasMoveEdit = payload.intent.edits.some((edit) => edit.action === 'move' && edit.objectIds.includes(id))
  const result = { matrixE: object?.matrix?.e, hasMoveEdit, sourcePath: payload.sourceSvgPath }
  result.passed = result.matrixE === 10 && hasMoveEdit && result.sourcePath === 'D:/mock/old.svg'
  await page.close()
  return result
}

async function testGenerateDataSave(browser) {
  const page = await setup(browser, 'generate-data-save')
  await page.locator('.prompt-box textarea').fill('生成数据图并保存')
  await page.locator('.prompt-box button').click()
  await page.waitForSelector('.ai-proposal-card')
  await page.getByRole('button', { name:/确认生成并加载|确认执行/ }).first().click()
  await page.waitForFunction(() => Boolean(window.__saved), null, { timeout: 20000 })
  const saved = JSON.parse(await page.evaluate(() => window.__saved))
  const result = {
    sourcePath: saved.source?.filePath,
    generationCode: saved.workspace?.generation?.code,
    texts: saved.objects.map((o) => o.textContent).filter(Boolean),
  }
  result.passed = result.sourcePath === 'D:/mock/new.svg' && result.generationCode === 'print("new-data-code")' && result.texts.includes('New chart')
  await page.close()
  return result
}

async function testGenerateTemplate(browser) {
  const page = await setup(browser, 'generate-template')
  await page.locator('.prompt-box textarea').fill('生成并做成模板')
  await page.locator('.prompt-box button').click()
  await page.waitForSelector('.ai-proposal-card')
  const confirm = page.getByRole('button', { name:/确认生成并加载|确认执行/ }).first()
  await confirm.click()
  await page.waitForFunction(() => Boolean(window.__saved))
  const saved = JSON.parse(await page.evaluate(() => window.__saved))
  const runs = await page.evaluate(() => window.__runs)
  const texts = saved.objects.map((o) => o.textContent).filter(Boolean)
  const result = {
    runs,
    schema: saved.schema,
    sourcePath: saved.source?.filePath,
    texts,
    name: saved.name,
  }
  result.passed = runs === 1 && result.schema === 'visual-intent-template/v0.1' && result.sourcePath === 'D:/mock/new.svg' && texts.includes('New chart') && !texts.includes('Old chart') && /new_版式/.test(result.name || '')
  await page.close()
  return result
}

async function testFailedGenerationDoesNotPersist(browser, mode) {
  const page = await setup(browser, mode)
  await page.locator('.prompt-box textarea').fill(mode === 'generate-fail-template' ? '生成失败并做成模板' : '生成失败并保存项目')
  await page.locator('.prompt-box button').click()
  await page.waitForSelector('.ai-proposal-card')
  await page.getByRole('button', { name:/确认生成并加载|确认执行/ }).first().click()
  await page.waitForFunction(() => document.body.innerText.includes('本地出图失败'), null, { timeout:20000 })
  await page.waitForTimeout(300)
  const saved = await page.evaluate(() => window.__saved)
  const runs = await page.evaluate(() => window.__runs)
  const result = { runs, persistedOldState: Boolean(saved), passed: !saved && runs >= 1 }
  await page.close()
  return result
}

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless:true, executablePath:fs.existsSync(edge) ? edge : undefined })
  const result = {
    moveSave:await testMoveSave(browser),
    lockedMoveSave:await testLockedMoveSave(browser),
    moveReplay:await testMoveReplay(browser),
    generateSave:await testGenerateSave(browser),
    generateDataSave:await testGenerateDataSave(browser),
    generateTemplate:await testGenerateTemplate(browser),
    failedGenerateSave:await testFailedGenerationDoesNotPersist(browser, 'generate-fail-save'),
    failedGenerateTemplate:await testFailedGenerationDoesNotPersist(browser, 'generate-fail-template'),
  }
  result.passed = Object.values(result).every((item) => typeof item !== 'object' || item.passed !== false)
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
