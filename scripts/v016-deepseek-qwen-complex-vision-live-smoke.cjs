const fs = require('node:fs')
const path = require('node:path')

function loadEnv(root) {
  const env = { ...process.env }
  const file = path.join(root, '.env.local')
  if (!fs.existsSync(file)) return env
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const at = line.indexOf('=')
    if (at <= 0) continue
    const key = line.slice(0, at).trim()
    let value = line.slice(at + 1).trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1)
    env[key] = value
  }
  return env
}

function endpoint(base) {
  const clean = String(base || '').replace(/\/+$/, '')
  return clean.endsWith('/chat/completions') ? clean : `${clean}/chat/completions`
}

async function ask({ name, key, base, model, imagePath, deepseek = false }) {
  const image = fs.readFileSync(imagePath).toString('base64')
  const prompt = `这是一张真实生物医学多面板科研图。只根据图片本身识别，不推断论文结论。只返回 JSON：
{"panel_letters":[],"panel_count":0,"A":{"type":"","visible_labels":[]},"B":{"type":"","subpanels":0,"visible_titles":[]},"C":{"type":"","visible_titles":[],"has_arrows":false},"D":{"type":"","visible_titles":[],"has_arrows":false},"small_text_or_labels_seen":[],"uncertain":[]}
重点：A-D 面板；A 是否是带多个细胞簇文字标签的 UMAP；B 是否包含两个并排 feature UMAP、能否读到 ND / HFHGF Diet；C/D 是否为荧光显微图、能否读到 WT-ND / WT-HFHGF、是否有白色箭头。看不清就放 uncertain，不要猜。`
  const started = Date.now()
  const res = await fetch(endpoint(base), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content: [
        { type: 'text', text: prompt },
        { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${image}`, ...(deepseek ? { detail: 'original' } : {}) } },
      ] }],
      response_format: { type: 'json_object' },
      max_tokens: 1800,
      stream: false,
      ...(deepseek ? { thinking: { type: 'disabled' } } : {}),
    }),
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`${name} HTTP ${res.status}: ${text.slice(0, 800)}`)
  const json = JSON.parse(text)
  const content = json.choices?.[0]?.message?.content || '{}'
  return { name, model, elapsedMs: Date.now() - started, usage: json.usage, data: JSON.parse(content) }
}

function norm(value) { return JSON.stringify(value || '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, ' ') }

async function main() {
  const root = path.resolve(__dirname, '..')
  const env = loadEnv(root)
  const imagePath = path.join(root, 'demo', 'output', 'v016-complex-biology-python-live', 'pmc-single-cell-reference.jpg')
  if (!fs.existsSync(imagePath)) throw new Error(`missing reference ${imagePath}`)
  const [qwen, deepseek] = await Promise.all([
    ask({ name: 'Qwen3-VL-Plus', key: env.DASHSCOPE_API_KEY, base: env.VISION_BASE_URL || 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: /^qwen/i.test(env.VISION_MODEL || '') ? env.VISION_MODEL : 'qwen3-vl-plus', imagePath }),
    ask({ name: 'DeepSeek-V4-Flash-Vision-Exp', key: env.DEEPSEEK_API_KEY, base: env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com', model: 'deepseek-v4-flash-vision-exp', imagePath, deepseek: true }),
  ])
  const qwenLetters = (qwen.data.panel_letters || []).map((v) => String(v).toUpperCase())
  const deepseekLetters = (deepseek.data.panel_letters || []).map((v) => String(v).toUpperCase())
  const agreement = {
    bothSeeSixPanels: Number(qwen.data.panel_count) === 6 && Number(deepseek.data.panel_count) === 6,
    bothSeeABCD: ['A', 'B', 'C', 'D'].every((letter) => qwenLetters.includes(letter) && deepseekLetters.includes(letter)),
    bothSeeAasUmap: /umap/.test(norm(qwen.data.A?.type)) && /umap/.test(norm(deepseek.data.A?.type)),
    bothSeeBasUmap: /umap/.test(norm(qwen.data.B?.type)) && /umap/.test(norm(deepseek.data.B?.type)),
    qwenSmallLabelCount: Array.isArray(qwen.data.small_text_or_labels_seen) ? qwen.data.small_text_or_labels_seen.length : 0,
    deepseekSmallLabelCount: Array.isArray(deepseek.data.small_text_or_labels_seen) ? deepseek.data.small_text_or_labels_seen.length : 0,
  }
  const result = {
    note: 'Comparison-only benchmark. The local A-F reference is not the unrelated A-D Figure 8 found during web lookup, so no external ground-truth accuracy score is assigned.',
    agreement,
    qwen,
    deepseek,
  }
  result.passed = agreement.bothSeeSixPanels && agreement.bothSeeABCD && agreement.bothSeeAasUmap && agreement.bothSeeBasUmap
  const out = path.join(root, 'demo', 'output', 'v016-deepseek-qwen-complex-vision-live.json')
  fs.writeFileSync(out, JSON.stringify(result, null, 2), 'utf8')
  console.log(JSON.stringify(result, null, 2))
  if (!result.passed) process.exitCode = 1
}

main().catch((error) => { console.error(error); process.exit(1) })
