const { app, BrowserWindow, dialog, ipcMain } = require('electron')
const path = require('node:path')
const fs = require('node:fs/promises')
const os = require('node:os')
const { spawn } = require('node:child_process')

const DEV_URL = 'http://127.0.0.1:5173'
const PROJECT_ROOT = path.join(__dirname, '..')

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

function runChild(executable, args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args || [], {
      cwd: cwd || process.cwd(),
      windowsHide: true,
      shell: false,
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
  const perform = async (maxTokens) => {
    const response = await fetch(chatEndpoint(config.baseUrl), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: options.model || config.model,
        messages,
        temperature: options.temperature ?? 0.2,
        max_tokens: maxTokens,
        stream: false,
        ...(options.jsonMode ? { response_format: { type: 'json_object' } } : {}),
      }),
    })
    const text = await response.text()
    if (!response.ok) throw new Error(`${config.label} HTTP ${response.status}: ${text.slice(0, 500)}`)
    return JSON.parse(text)
  }
  const initialMaxTokens = options.maxTokens ?? (options.jsonMode ? 1200 : 700)
  let json = await perform(initialMaxTokens)
  let content = json.choices?.[0]?.message?.content || ''
  if (!content.trim() && json.choices?.[0]?.finish_reason === 'length') {
    json = await perform(Math.max(initialMaxTokens * 2, 1800))
    content = json.choices?.[0]?.message?.content || ''
  }
  return {
    provider: config.provider,
    model: options.model || config.model,
    content,
    usage: json.usage,
    finishReason: json.choices?.[0]?.finish_reason,
  }
}

async function discoverTools() {
  const home = os.homedir()
  const checks = [
    {
      id: 'python',
      name: 'Python',
      pathNames: ['python', 'py'],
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

  const tools = []
  for (const check of checks) {
    const executable = await findExecutable(check.candidates, check.pathNames)
    const version = executable ? await runVersion(executable, check.versionArgs) : null
    tools.push({ ...check, executable, version, available: Boolean(executable) })
  }
  return tools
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

ipcMain.handle('tools:discover', discoverTools)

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
  const tools = await discoverTools()
  const r = tools.find((tool) => tool.id === 'r' && tool.executable)
  if (!r) throw new Error('未发现 Rscript，无法执行 R replay')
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
