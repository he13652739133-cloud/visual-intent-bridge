const { app, BrowserWindow, dialog, ipcMain } = require('electron')
const path = require('node:path')
const fs = require('node:fs/promises')
const os = require('node:os')
const { spawn } = require('node:child_process')

const DEV_URL = 'http://127.0.0.1:5173'
const PROJECT_ROOT = path.join(__dirname, '..')
const PREFERENCES_PATH = path.join(PROJECT_ROOT, 'preferences', 'user-preferences.json')

function createWindow() {
  const win = new BrowserWindow({
    width: 1500,
    height: 940,
    minWidth: 1120,
    minHeight: 720,
    backgroundColor: '#f5f5f5',
    title: 'Visual Intent Bridge',
    icon: path.join(PROJECT_ROOT, 'logo.jpg'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  })

  if (!app.isPackaged) win.loadURL(DEV_URL)
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
}

async function findOnPath(names) {
  for (const name of names) {
    try {
      const result = await runChild('where.exe', [name])
      if (result.code === 0) {
        const found = result.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)[0]
        if (found) return found
      }
    } catch {}
  }
  return null
}

async function findExecutable(candidates, pathNames = []) {
  const pathMatch = await findOnPath(pathNames)
  if (pathMatch) return pathMatch
  for (const candidate of candidates) {
    try {
      await fs.access(candidate)
      return candidate
    } catch {}
  }
  return null
}

function runVersion(executable, args) {
  return new Promise((resolve) => {
    const child = spawn(executable, args, { windowsHide: true, shell: false })
    let stdout = ''
    let stderr = ''
    child.stdout?.on('data', (d) => (stdout += d.toString()))
    child.stderr?.on('data', (d) => (stderr += d.toString()))
    child.on('error', () => resolve(null))
    child.on('close', () => resolve((stdout || stderr).split(/\r?\n/)[0] || null))
  })
}

function runChild(executable, args, cwd, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args || [], {
      cwd: cwd || process.cwd(),
      windowsHide: true,
      shell: false,
      env: options.env || process.env,
    })
    let stdout = ''
    let stderr = ''
    child.stdout?.on('data', (d) => (stdout += d.toString()))
    child.stderr?.on('data', (d) => (stderr += d.toString()))
    child.on('error', reject)
    child.on('close', (code) => resolve({ code, stdout, stderr }))
  })
}

async function loadLocalEnv() {
  const envPath = path.join(PROJECT_ROOT, '.env.local')
  const out = { ...process.env }
  try {
    const text = await fs.readFile(envPath, 'utf8')
    text.split(/\r?\n/).forEach((line) => {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('#')) return
      const eq = trimmed.indexOf('=')
      if (eq <= 0) return
      const key = trimmed.slice(0, eq).trim()
      const value = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '')
      if (key && out[key] === undefined) out[key] = value
    })
  } catch {}
  return out
}

function providerConfig(env, provider) {
  const cleanValue = (value) => {
    const text = (value || '').trim()
    if (!text || /^paste_/i.test(text) || /your_?/i.test(text) || /^<.*>$/.test(text)) return ''
    return text
  }
  if (provider === 'ark') {
    return {
      provider: 'ark',
      label: 'Volcano Ark / Doubao',
      apiKey: cleanValue(env.ARK_API_KEY || env.VOLCANO_ARK_API_KEY),
      baseUrl: cleanValue(env.ARK_BASE_URL) || 'https://ark.cn-beijing.volces.com/api/v3',
      model: cleanValue(env.ARK_MODEL) || 'doubao-seed-2-0-pro-260215',
    }
  }
  return {
    provider: 'deepseek',
    label: 'DeepSeek',
    apiKey: cleanValue(env.DEEPSEEK_API_KEY),
    baseUrl: cleanValue(env.DEEPSEEK_BASE_URL) || 'https://api.deepseek.com',
    model: cleanValue(env.DEEPSEEK_MODEL) || 'deepseek-v4-flash',
  }
}

function chatEndpoint(baseUrl) {
  const clean = baseUrl.replace(/\/+$/, '')
  return clean.endsWith('/chat/completions') ? clean : `${clean}/chat/completions`
}

async function callChatProvider(provider, messages, options = {}) {
  const env = await loadLocalEnv()
  const config = providerConfig(env, provider || env.AI_PROVIDER || 'deepseek')
  if (!config.apiKey) throw new Error(`${config.label} API key 未配置`)
  const perform = async (maxTokens, jsonMode = Boolean(options.jsonMode)) => {
    const thinking = options.thinking === 'enabled' ? 'enabled' : 'disabled'
    const body = {
      model: options.model || config.model,
      messages,
      max_tokens: maxTokens,
      stream: false,
      ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
      ...(config.provider === 'deepseek' ? { thinking: { type: thinking } } : {}),
    }
    if (!(config.provider === 'deepseek' && thinking === 'enabled')) {
      body.temperature = options.temperature ?? 0.2
    }
    const response = await fetch(chatEndpoint(config.baseUrl), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify(body),
    })
    const text = await response.text()
    if (!response.ok) throw new Error(`${config.label} HTTP ${response.status}: ${text.slice(0, 500)}`)
    return JSON.parse(text)
  }
  const initialMaxTokens = options.maxTokens ?? (options.jsonMode ? 1200 : 700)
  let json = await perform(initialMaxTokens)
  let content = json.choices?.[0]?.message?.content || ''
  if (!content.trim()) {
    json = await perform(Math.max(initialMaxTokens * 2, 1800))
    content = json.choices?.[0]?.message?.content || ''
  }
  if (!content.trim() && options.jsonMode) {
    json = await perform(Math.max(initialMaxTokens * 2, 1800), false)
    content = json.choices?.[0]?.message?.content || ''
  }
  return {
    provider: config.provider,
    model: options.model || config.model,
    content,
    usage: json.usage,
    finishReason: json.choices?.[0]?.finish_reason,
    thinking: options.thinking === 'enabled' ? 'enabled' : 'disabled',
  }
}

function safeStem(value) {
  return String(value || 'figure')
    .replace(/\.svg$/i, '')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64) || 'figure'
}

function toolChecks() {
  const home = os.homedir()
  return [
    {
      id: 'python',
      name: 'Python',
      pathNames: ['py', 'python'],
      candidates: [
        path.join(home, 'AppData/Local/Programs/Python/Python313/python.exe'),
        'C:/Python313/python.exe',
      ],
      versionArgs: ['--version'],
    },
    {
      id: 'r',
      name: 'R',
      pathNames: ['Rscript'],
      candidates: [
        'C:/Program Files/R/R-4.5.1/bin/Rscript.exe',
        'C:/Program Files/R/R-4.5.1/bin/x64/Rscript.exe',
      ],
      versionArgs: ['--version'],
    },
    {
      id: 'matlab',
      name: 'MATLAB',
      pathNames: ['matlab'],
      candidates: ['D:/matlab/bin/matlab.exe', 'C:/Program Files/MATLAB/R2026a/bin/matlab.exe'],
      versionArgs: ['-batch', 'disp(version)'],
    },
    {
      id: 'node',
      name: 'Node.js',
      pathNames: ['node'],
      candidates: ['C:/Program Files/nodejs/node.exe'],
      versionArgs: ['--version'],
    },
    {
      id: 'git',
      name: 'Git',
      pathNames: ['git'],
      candidates: ['C:/Program Files/Git/bin/git.exe', 'C:/Program Files/Git/cmd/git.exe'],
      versionArgs: ['--version'],
    },
  ]
}

async function discoverTool(id, withVersion = true) {
  const check = toolChecks().find((item) => item.id === id)
  if (!check) return null
  const executable = await findExecutable(check.candidates, check.pathNames)
  const version = executable && withVersion ? await runVersion(executable, check.versionArgs) : null
  return { ...check, executable, version, available: Boolean(executable) }
}

async function runGeneratedFigure(payload) {
  const backend = payload?.backend === 'python' ? 'python' : 'r'
  const code = String(payload?.code || '')
  if (!code.trim()) throw new Error('AI 没有提供可执行的绘图代码')
  const tool = await discoverTool(backend, false)
  if (!tool?.executable) throw new Error(`本机未发现 ${backend === 'r' ? 'R' : 'Python'}`)

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').replace('Z', '')
  const stem = safeStem(payload?.filename || payload?.title || 'ai-figure')
  const jobDir = path.join(PROJECT_ROOT, 'outcome', `${stamp}_${stem}`)
  await fs.mkdir(jobDir, { recursive: true })
  const outputPath = path.join(jobDir, `${stem}.svg`)
  const scriptPath = path.join(jobDir, backend === 'r' ? 'figure.R' : 'figure.py')
  await fs.writeFile(scriptPath, code, 'utf8')
  const env = { ...process.env, VIB_OUTPUT_PATH: outputPath, VIB_OUTCOME_DIR: jobDir }
  const result = await runChild(tool.executable, [scriptPath], jobDir, { env })
  let content = ''
  try {
    content = await fs.readFile(outputPath, 'utf8')
  } catch {
    throw new Error(`${backend === 'r' ? 'R' : 'Python'} 已运行，但没有生成 SVG。\n${result.stderr || result.stdout}`)
  }
  if (!/<svg[\s>]/i.test(content)) throw new Error('生成文件不是有效 SVG')
  return { ...result, backend, outputPath, scriptPath, jobDir, content }
}

async function discoverTools() {
  const tools = []
  for (const check of toolChecks()) {
    const discovered = await discoverTool(check.id, true)
    if (discovered) tools.push(discovered)
  }
  return tools
}

function safePackageName(value) {
  const name = String(value || '').trim()
  return /^[A-Za-z0-9._-]+$/.test(name) ? name : ''
}

async function checkPackages(backend, packages) {
  const id = backend === 'python' ? 'python' : 'r'
  const tool = await discoverTool(id, false)
  if (!tool?.executable) throw new Error(`本机未发现 ${id === 'r' ? 'R' : 'Python'}`)
  const result = {}
  for (const raw of packages || []) {
    const name = safePackageName(raw)
    if (!name) continue
    if (id === 'r') {
      const code = `cat(if (requireNamespace("${name}", quietly=TRUE)) "1" else "0")`
      const probe = await runChild(tool.executable, ['-e', code], PROJECT_ROOT)
      result[name] = probe.code === 0 && probe.stdout.trim().endsWith('1')
    } else {
      const code = `import importlib.util; print('1' if importlib.util.find_spec('${name}') else '0')`
      const probe = await runChild(tool.executable, ['-c', code], PROJECT_ROOT)
      result[name] = probe.code === 0 && probe.stdout.trim().endsWith('1')
    }
  }
  return result
}

async function installPackages(backend, packages) {
  const id = backend === 'python' ? 'python' : 'r'
  const tool = await discoverTool(id, false)
  if (!tool?.executable) throw new Error(`本机未发现 ${id === 'r' ? 'R' : 'Python'}`)
  const names = (packages || []).map(safePackageName).filter(Boolean)
  if (!names.length) throw new Error('没有可安装的合法包名')
  if (id === 'r') {
    const quoted = names.map((name) => `"${name}"`).join(',')
    return runChild(tool.executable, ['-e', `install.packages(c(${quoted}), repos="https://cloud.r-project.org")`], PROJECT_ROOT)
  }
  return runChild(tool.executable, ['-m', 'pip', 'install', ...names], PROJECT_ROOT)
}

async function readPreferenceStore() {
  try {
    const parsed = JSON.parse(await fs.readFile(PREFERENCES_PATH, 'utf8'))
    return { version: 1, rules: Array.isArray(parsed?.rules) ? parsed.rules : [] }
  } catch {
    return { version: 1, rules: [] }
  }
}

async function writePreferenceStore(payload) {
  const store = { version: 1, rules: Array.isArray(payload?.rules) ? payload.rules : [] }
  await fs.mkdir(path.dirname(PREFERENCES_PATH), { recursive: true })
  await fs.writeFile(PREFERENCES_PATH, JSON.stringify(store, null, 2), 'utf8')
  return store
}

async function visionConfig() {
  const env = await loadLocalEnv()
  const explicitKey = (env.VISION_API_KEY || '').trim()
  const explicitBase = (env.VISION_BASE_URL || '').trim()
  const explicitModel = (env.VISION_MODEL || '').trim()
  const dashscopeKey = (env.DASHSCOPE_API_KEY || '').trim()
  const generic = explicitKey && explicitBase && explicitModel
    ? { provider: 'custom', apiKey: explicitKey, baseUrl: explicitBase, model: explicitModel }
    : dashscopeKey
      ? { provider: 'qwen', apiKey: dashscopeKey, baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: explicitModel || 'qwen3-vl-plus' }
      : null
  const duhaiRoot = (env.DUHAI_VISION_ROOT || path.join(os.homedir(), '.agents', 'skills', 'duhai-vision')).trim()
  const paddleScript = path.join(duhaiRoot, 'scripts', 'paddle_extract.py')
  let duhaiInstalled = false
  try {
    await fs.access(paddleScript)
    duhaiInstalled = true
  } catch {}
  return {
    generic,
    duhaiRoot,
    paddleScript,
    duhaiInstalled,
    paddleConfigured: duhaiInstalled && Boolean((env.PADDLEOCR_ACCESS_TOKEN || '').trim()),
    qwenConfigured: Boolean(dashscopeKey),
  }
}

function imageMime(filePath) {
  const ext = path.extname(filePath).toLowerCase()
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg'
  if (ext === '.webp') return 'image/webp'
  if (ext === '.gif') return 'image/gif'
  if (ext === '.svg') return 'image/svg+xml'
  return 'image/png'
}

async function inspectReferenceImage(payload) {
  const filePath = payload?.filePath
  if (!filePath) throw new Error('没有参考图路径')
  const prompt = payload?.prompt || '分析这张科研图或参考图的布局、数据表现形式、颜色、字体层级、图例、坐标轴、标注和面板关系。只描述你实际看见的内容，不猜测看不见的信息。'
  const config = await visionConfig()
  if (config.generic) {
    const bytes = await fs.readFile(filePath)
    const dataUrl = `data:${imageMime(filePath)};base64,${bytes.toString('base64')}`
    const endpoint = chatEndpoint(config.generic.baseUrl)
    const started = Date.now()
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.generic.apiKey}` },
      body: JSON.stringify({
        model: config.generic.model,
        messages: [{
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            { type: 'image_url', image_url: { url: dataUrl } },
          ],
        }],
        max_tokens: 1800,
      }),
    })
    const text = await response.text()
    if (!response.ok) throw new Error(`视觉模型 HTTP ${response.status}: ${text.slice(0, 500)}`)
    const json = JSON.parse(text)
    return {
      provider: config.generic.provider,
      model: config.generic.model,
      observation: json.choices?.[0]?.message?.content || '',
      elapsedMs: Date.now() - started,
    }
  }
  if (config.paddleConfigured) {
    const python = await discoverTool('python', false)
    if (!python?.executable) throw new Error('Duhai Vision 已配置，但本机未发现 Python')
    const outPath = path.join(app.getPath('temp'), `vib-vision-${Date.now()}.json`)
    const started = Date.now()
    const result = await runChild(python.executable, [config.paddleScript, '--image', filePath, '--out', outPath], config.duhaiRoot)
    if (result.code !== 0) throw new Error(`Duhai Vision 运行失败：${result.stderr || result.stdout}`)
    const raw = await fs.readFile(outPath, 'utf8')
    return { provider: 'duhai-paddle', model: 'PaddleOCR-VL', observation: raw, elapsedMs: Date.now() - started }
  }
  throw new Error('尚未配置视觉模型。可稍后配置 DASHSCOPE_API_KEY（Qwen）或安装/配置 Duhai Vision。')
}

ipcMain.handle('file:open-svg', async () => {
  const result = await dialog.showOpenDialog({
    title: '打开 SVG 图形',
    filters: [{ name: 'SVG', extensions: ['svg'] }],
    properties: ['openFile'],
  })
  if (result.canceled || !result.filePaths[0]) return null
  const filePath = result.filePaths[0]
  return { filePath, content: await fs.readFile(filePath, 'utf8') }
})

ipcMain.handle('file:read-svg-path', async (_event, filePath) => {
  if (!filePath || path.extname(filePath).toLowerCase() !== '.svg') throw new Error('只允许读取 SVG 源文件')
  return { filePath, content: await fs.readFile(filePath, 'utf8') }
})

ipcMain.handle('file:save-svg', async (_event, payload) => {
  const result = await dialog.showSaveDialog({
    title: '导出 SVG',
    defaultPath: payload.defaultPath || 'edited.svg',
    filters: [{ name: 'SVG', extensions: ['svg'] }],
  })
  if (result.canceled || !result.filePath) return null
  await fs.writeFile(result.filePath, payload.content, 'utf8')
  return result.filePath
})

ipcMain.handle('file:save-json', async (_event, payload) => {
  const result = await dialog.showSaveDialog({
    title: payload?.title || '保存调整记录',
    buttonLabel: payload?.buttonLabel || '保存',
    defaultPath: payload.defaultPath || 'visual-intent.json',
    filters: [{ name: 'JSON', extensions: ['json'] }],
  })
  if (result.canceled || !result.filePath) return null
  await fs.writeFile(result.filePath, payload.content, 'utf8')
  return result.filePath
})

ipcMain.handle('file:open-json', async (_event, payload = {}) => {
  const result = await dialog.showOpenDialog({
    title: payload?.title || '打开调整记录',
    buttonLabel: payload?.buttonLabel || '打开',
    filters: [{ name: 'JSON', extensions: ['json'] }],
    properties: ['openFile'],
  })
  if (result.canceled || !result.filePaths[0]) return null
  const filePath = result.filePaths[0]
  return { filePath, content: await fs.readFile(filePath, 'utf8') }
})

ipcMain.handle('file:open-reference-image', async () => {
  const result = await dialog.showOpenDialog({
    title: '选择参考图',
    filters: [{ name: '参考图', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'] }],
    properties: ['openFile'],
  })
  if (result.canceled || !result.filePaths[0]) return null
  const filePath = result.filePaths[0]
  return { filePath, name: path.basename(filePath) }
})

ipcMain.handle('tools:discover', discoverTools)
ipcMain.handle('packages:check', async (_event, payload) => checkPackages(payload?.backend, payload?.packages || []))
ipcMain.handle('packages:install', async (_event, payload) => installPackages(payload?.backend, payload?.packages || []))
ipcMain.handle('preferences:read', readPreferenceStore)
ipcMain.handle('preferences:write', async (_event, payload) => writePreferenceStore(payload))

ipcMain.handle('vision:status', async () => {
  const config = await visionConfig()
  return {
    configured: Boolean(config.generic || config.paddleConfigured),
    provider: config.generic?.provider || (config.paddleConfigured ? 'duhai-paddle' : ''),
    baseUrl: config.generic?.baseUrl || '',
    model: config.generic?.model || (config.paddleConfigured ? 'PaddleOCR-VL' : ''),
    duhaiInstalled: config.duhaiInstalled,
    paddleConfigured: config.paddleConfigured,
    qwenConfigured: config.qwenConfigured,
  }
})
ipcMain.handle('vision:inspect', async (_event, payload) => inspectReferenceImage(payload))

ipcMain.handle('ai:status', async () => {
  const env = await loadLocalEnv()
  const providers = ['deepseek', 'ark'].map((provider) => {
    const config = providerConfig(env, provider)
    return {
      provider: config.provider,
      label: config.label,
      baseUrl: config.baseUrl,
      model: config.model,
      configured: Boolean(config.apiKey),
    }
  })
  return { defaultProvider: env.AI_PROVIDER || 'deepseek', providers }
})

ipcMain.handle('intent:replay-r', async (_event, payload) => {
  if (!payload?.sourceSvgPath) throw new Error('缺少 sourceSvgPath')
  if (!payload?.intent) throw new Error('缺少 Visual Intent')
  const r = await discoverTool('r', false)
  if (!r?.executable) throw new Error('未发现 Rscript，无法执行 R replay')
  const sourceSvgPath = payload.sourceSvgPath
  const sourceDir = path.dirname(sourceSvgPath)
  const sourceBase = path.basename(sourceSvgPath, path.extname(sourceSvgPath))
  const outputPath = payload.outputPath || path.join(sourceDir, `${sourceBase}_layout.svg`)
  const intentPath = payload.intentPath || path.join(app.getPath('temp'), `visual-intent-${Date.now()}.json`)
  await fs.writeFile(intentPath, JSON.stringify(payload.intent, null, 2), 'utf8')
  const adapterPath = path.join(PROJECT_ROOT, 'adapters', 'r', 'replay_layout.R')
  const result = await runChild(r.executable, [adapterPath, sourceSvgPath, intentPath, outputPath], PROJECT_ROOT)
  return { ...result, sourcePath: sourceSvgPath, intentPath, outputPath }
})

ipcMain.handle('ai:chat', async (_event, payload) => {
  return callChatProvider(payload?.provider, payload?.messages || [], payload || {})
})

ipcMain.handle('ai:test', async (_event, payload) => {
  return callChatProvider(payload?.provider, [{ role: 'user', content: 'Reply with OK.' }], { maxTokens: 64, temperature: 0 })
})

ipcMain.handle('ai:deepseek', async (_event, payload) => {
  const result = await callChatProvider('deepseek', payload?.messages || [], payload || {})
  return result.content
})

ipcMain.handle('figure:run-generated', async (_event, payload) => {
  return runGeneratedFigure(payload)
})

ipcMain.handle('tools:run', async (_event, payload) => {
  return runChild(payload.executable, payload.args || [], payload.cwd || process.cwd())
})

app.whenReady().then(() => {
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
