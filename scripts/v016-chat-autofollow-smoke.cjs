const { chromium } = require('playwright')
const fs = require('node:fs')

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport: { width: 1400, height: 860 } })
  page.setDefaultTimeout(12000)

  const history = Array.from({ length: 26 }, (_, index) => ({
    role: index % 2 ? 'assistant' : 'user',
    content: `${index + 1}. ${'历史消息 '.repeat(8)}`,
  }))

  await page.addInitScript(({ history }) => {
    window.vib = {
      discoverTools: async () => [],
      checkPackages: async () => ({ svglite: true, ggplot2: true }),
      readPreferences: async () => ({ version: 1, rules: [] }),
      writePreferences: async (payload) => payload,
      visionStatus: async () => ({ configured: false, baseUrl: '', model: '' }),
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock', configured: true }] }),
      listConversations: async () => ({ activeId: 'autofollow', conversations: [{ id: 'autofollow', title: 'Auto follow', folder: '', updatedAt: new Date().toISOString(), messageCount: history.length }] }),
      readConversation: async () => ({ id: 'autofollow', title: 'Auto follow', folder: '', version: 1, messages: history }),
      writeConversation: async (payload) => ({ version: 1, ...payload }),
      chatAI: async (payload) => {
        const system = String(payload.messages?.[0]?.content || '')
        if (payload.jsonSchemaName === 'vib_task_plan' || system.includes('Visual Intent Bridge 的 Planner')) {
          return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ intent: 'chat', confidence: 0.98, goal: '回复用户', steps: [{ type: 'chat' }], constraints: { reestimate: 'allow', preserveCanvas: true, mutateOriginalData: false, useRecentAnalysis: false, useCurrentData: false, requireConfirmation: false } }) }
        }
        await new Promise((resolve) => setTimeout(resolve, 650))
        return { provider: 'deepseek', model: 'mock', thinking: 'disabled', content: JSON.stringify({ reply: `这是新回复。${'自动跟随测试内容。'.repeat(36)}`, actions: [] }) }
      },
    }
  }, { history })

  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.getByLabel('切换 AI 面板').click()
  const list = page.locator('.message-list')
  await page.waitForTimeout(250)

  const initial = await list.evaluate((node) => ({ distance: node.scrollHeight - node.scrollTop - node.clientHeight, scrollTop: node.scrollTop, scrollHeight: node.scrollHeight }))

  const input = page.locator('.prompt-box textarea')
  await input.fill('给我一个长一点的回复')
  await page.locator('.prompt-send').click()
  await page.waitForTimeout(180)
  await list.evaluate((node) => { node.scrollTop = 0; node.dispatchEvent(new Event('scroll', { bubbles: true })) })
  await page.waitForFunction(() => document.querySelectorAll('.message.assistant').length >= 14, null, { timeout: 10000 })
  await page.waitForTimeout(180)
  const stayedUp = await list.evaluate((node) => ({ scrollTop: node.scrollTop, distance: node.scrollHeight - node.scrollTop - node.clientHeight }))

  await list.evaluate((node) => { node.scrollTop = node.scrollHeight; node.dispatchEvent(new Event('scroll', { bubbles: true })) })
  await input.fill('再回复一次')
  await page.locator('.prompt-send').click()
  await page.waitForTimeout(900)
  const followed = await list.evaluate((node) => ({ distance: node.scrollHeight - node.scrollTop - node.clientHeight, scrollTop: node.scrollTop, scrollHeight: node.scrollHeight }))

  const result = {
    initialAutoBottom: initial.distance <= 72,
    userScrollUpPreserved: stayedUp.scrollTop <= 8 && stayedUp.distance > 72,
    laterAutoFollowRestored: followed.distance <= 72,
    initial,
    stayedUp,
    followed,
  }
  result.passed = result.initialAutoBottom && result.userScrollUpPreserved && result.laterAutoFollowRestored
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
