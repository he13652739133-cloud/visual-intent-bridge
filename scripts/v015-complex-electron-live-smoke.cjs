const { _electron: electron } = require('playwright')
const fs = require('node:fs')

async function main() {
  const app = await electron.launch({ args: ['.'] })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(24000)
    await page.waitForLoadState('domcontentloaded')
    await page.getByLabel('切换 AI 面板').click()
    await page.locator('.ai-provider-box select').nth(1).selectOption('fast')

    const prompt = [
      '用R生成一张适合论文的事件研究系数图。',
      '相对时期 event_time = -5,-4,-3,-2,0,1,2,3,4,5；-1为省略的参考期。',
      '系数 = -0.06,-0.04,-0.03,-0.01,0.02,0.05,0.09,0.12,0.15,0.17；',
      '标准误 = 0.035,0.032,0.03,0.028,0.027,0.03,0.034,0.038,0.041,0.045。',
      '画点估计和95%置信区间，y=0灰色虚线，x=-1灰色参考线；使用克制的学术蓝色；白底；',
      '不要在图内写图号、Figure、整图标题或数据标签，图注放论文正文。横轴写“相对政策发生期”，纵轴写“估计系数”。',
      '如果本机有ggplot2和svglite就使用它们，输出SVG并自动加载。',
    ].join('')
    const started = Date.now()
    await page.locator('.prompt-box textarea').fill(prompt)
    await page.locator('.prompt-box button').click()
    await page.waitForSelector('.ai-proposal-card')
    const proposal = await page.locator('.ai-proposal-card').textContent()
    await page.getByRole('button', { name: '确认生成并加载' }).click()
    await page.waitForFunction(() => {
      const text = Array.from(document.querySelectorAll('.message.assistant p')).map((node) => node.textContent || '').join('\n')
      return text.includes('图已经生成并加载到右侧画布')
    }, null, { timeout: 24000 })

    const allMessages = await page.locator('.message.assistant p').allTextContents()
    const finalMessage = allMessages[allMessages.length - 1] || ''
    const pathMatch = finalMessage.match(/SVG：([^\r\n]+)/)
    const outputPath = pathMatch?.[1]?.trim()
    if (!outputPath || !fs.existsSync(outputPath)) throw new Error(`generated SVG path missing: ${finalMessage}`)
    const svg = fs.readFileSync(outputPath, 'utf8')
    const scriptPath = finalMessage.match(/脚本：([^\r\n]+)/)?.[1]?.trim()
    const code = scriptPath && fs.existsSync(scriptPath) ? fs.readFileSync(scriptPath, 'utf8') : ''
    const textPayload = Array.from(svg.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/gi)).map((match) => match[1].replace(/<[^>]+>/g, '')).join(' | ')
    const backgroundCount = await page.locator('[data-vib-role="background"]').count()
    const badBackgrounds = await page.locator('[data-vib-role="background"]:not([data-locked="true"])').count()
    const dataObjects = await page.locator('[data-vib-role="data"]').count()
    const objectCount = await page.locator('[data-vib-object]').count()

    // Continue the closed loop: select one data mark/series and let real AI restyle it.
    const dataTarget = page.locator('[data-vib-role="data"]').first()
    const dataBox = await dataTarget.boundingBox()
    if (!dataBox) throw new Error('no selectable data mark')
    await page.mouse.click(dataBox.x + dataBox.width / 2, dataBox.y + dataBox.height / 2)
    await page.locator('.selection-toolbar-trigger').hover()
    await page.locator('.selection-toolbar').getByRole('button', { name: '问 AI' }).click()
    await page.locator('.prompt-box textarea').fill('把当前选中的数据系列改成深红色 #9b2c2c，线宽设为2，不改位置。')
    await page.locator('.prompt-box button').click()
    await page.waitForSelector('.ai-proposal-card')
    const editProposal = await page.locator('.ai-proposal-card').textContent()
    await page.getByRole('button', { name: '应用到当前选择' }).click()
    await page.waitForTimeout(350)
    const selectedStyles = await page.locator('[data-vib-role="data"][data-selected="true"]').evaluateAll((nodes) => nodes.map((wrapper) => {
      const shape = wrapper.querySelector('path,circle,line,polyline,polygon,ellipse')
      return shape ? { stroke: shape.style.stroke, fill: shape.style.fill, width: shape.style.strokeWidth } : null
    }).filter(Boolean))

    const result = {
      elapsedMs: Date.now() - started,
      proposal,
      outputPath,
      scriptPath,
      usesSvglite: /svglite/i.test(code),
      usesGgplot2: /ggplot2/i.test(code),
      rawHasText: /<text\b/i.test(svg),
      textPayload,
      hasForbiddenFigureTitle: /Figure\s*\d|图\s*\d|事件研究系数图/i.test(textPayload),
      backgroundCount,
      badBackgrounds,
      dataObjects,
      objectCount,
      editProposal,
      selectedStyles,
    }
    const restyled = selectedStyles.some((style) =>
      ['#9b2c2c', 'rgb(155, 44, 44)'].includes(style.stroke) || ['#9b2c2c', 'rgb(155, 44, 44)'].includes(style.fill)
    )
    result.passed = Boolean(
      result.usesSvglite && result.usesGgplot2 && result.rawHasText && !result.hasForbiddenFigureTitle &&
      backgroundCount >= 1 && badBackgrounds === 0 && dataObjects > 0 && objectCount > 20 &&
      editProposal?.includes('深红') && restyled
    )
    console.log(JSON.stringify(result, null, 2))
    if (!result.passed) process.exitCode = 1
  } finally {
    await app.close()
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
