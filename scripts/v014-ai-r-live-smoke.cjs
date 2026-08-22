const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

function loadEnv(filePath) {
  const env = { ...process.env }
  if (!fs.existsSync(filePath)) return env
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq <= 0) continue
    const key = trimmed.slice(0, eq).trim()
    const value = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '')
    if (key) env[key] = value
  }
  return env
}

async function main() {
  const root = path.resolve(__dirname, '..')
  const env = loadEnv(path.join(root, '.env.local'))
  const key = env.DEEPSEEK_API_KEY
  if (!key || /^paste_/i.test(key)) throw new Error('DEEPSEEK_API_KEY 未配置')
  const base = (env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').replace(/\/+$/, '')
  const model = env.DEEPSEEK_MODEL || 'deepseek-v4-flash'
  const started = Date.now()
  const response = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      thinking: { type: 'disabled' },
      response_format: { type: 'json_object' },
      max_tokens: 1400,
      messages: [
        {
          role: 'system',
          content: 'Return valid json only. Format: {"reply":"中文说明","actions":[{"type":"generate-figure","backend":"r","filename":"live-trend.svg","code":"完整R代码"}]}. Use base R only. The R code must save the final SVG to Sys.getenv("VIB_OUTPUT_PATH").',
        },
        { role: 'user', content: '用R生成一张简洁的学术折线图，横轴1到5，纵轴数据为2,5,3,7,6。' },
      ],
    }),
  })
  const raw = await response.text()
  if (!response.ok) throw new Error(`DeepSeek HTTP ${response.status}: ${raw.slice(0, 400)}`)
  const json = JSON.parse(raw)
  const content = json.choices?.[0]?.message?.content || ''
  if (!content.trim()) throw new Error('DeepSeek content 为空')
  const plan = JSON.parse(content)
  const action = (plan.actions || []).find((item) => item.type === 'generate-figure' && item.backend === 'r')
  if (!action?.code) throw new Error(`没有拿到R生成动作: ${content.slice(0, 500)}`)

  const outDir = path.join(root, 'demo', 'output', 'v014-ai-r-live')
  fs.mkdirSync(outDir, { recursive: true })
  const scriptPath = path.join(outDir, 'deepseek-figure.R')
  const outputPath = path.join(outDir, 'deepseek-live.svg')
  fs.writeFileSync(scriptPath, action.code, 'utf8')
  const rscript = 'C:\\Program Files\\R\\R-4.5.1\\bin\\Rscript.exe'
  const run = spawnSync(rscript, [scriptPath], {
    cwd: outDir,
    env: { ...process.env, VIB_OUTPUT_PATH: outputPath, VIB_OUTCOME_DIR: outDir },
    encoding: 'utf8',
    windowsHide: true,
  })
  const svg = fs.existsSync(outputPath) ? fs.readFileSync(outputPath, 'utf8') : ''
  const result = {
    model,
    elapsedMs: Date.now() - started,
    reply: plan.reply,
    finishReason: json.choices?.[0]?.finish_reason,
    rCode: run.status,
    svg: /<svg[\s>]/i.test(svg),
    outputPath,
  }
  result.passed = Boolean(result.reply && run.status === 0 && result.svg)
  console.log(JSON.stringify(result, null, 2))
  if (!result.passed) {
    console.error(run.stderr || run.stdout)
    process.exit(1)
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

