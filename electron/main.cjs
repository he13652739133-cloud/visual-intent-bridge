const { app, BrowserWindow, dialog, ipcMain, nativeImage, shell } = require('electron')
const path = require('node:path')
const fs = require('node:fs/promises')
const os = require('node:os')
const { spawn } = require('node:child_process')
const { scoreVisionComplexity, chooseAvailableVisionRoute } = require('./vision-router.cjs')
const { providerConfig, listProviderConfigs, callProvider, chatEndpoint } = require('./llm-provider-registry.cjs')
const { artifactRef, writeArtifactManifest } = require('./artifact-registry.cjs')
const { normalizeFigureSpec, validateFigurePayloadAgainstSpec, validateFigureCodeAgainstSpec, validateFigurePostconditions } = require('./figure-spec-validator.cjs')

const DEV_URL = 'http://127.0.0.1:5173'
const PROJECT_ROOT = path.join(__dirname, '..')
const PREFERENCES_PATH = path.join(PROJECT_ROOT, 'preferences', 'user-preferences.json')
const UI_STATE_PATH = path.join(PROJECT_ROOT, 'preferences', 'ui-state.json')
const CONVERSATION_PATH = path.join(PROJECT_ROOT, 'conversations', 'current.json')
const CONVERSATION_STORE_PATH = path.join(PROJECT_ROOT, 'conversations', 'store.json')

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
    const childEnv = { ...(options.env || process.env) }
    if (/^python(?:\.exe)?$/i.test(path.basename(String(executable || '')))) {
      childEnv.PYTHONIOENCODING = 'utf-8'
      childEnv.PYTHONUTF8 = '1'
    }
    const child = spawn(executable, args || [], {
      cwd: cwd || process.cwd(),
      windowsHide: true,
      shell: false,
      env: childEnv,
    })
    let stdout = ''
    let stderr = ''
    let settled = false
    const timeoutMs = Number(options.timeoutMs || 0)
    const finish = (fn, value) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      fn(value)
    }
    const timer = timeoutMs > 0 ? setTimeout(() => {
      try { child.kill() } catch {}
      finish(reject, new Error(`本地进程运行超过 ${Math.round(timeoutMs / 1000)} 秒，已停止。请检查代码是否卡住或等待交互输入。`))
    }, timeoutMs) : null
    child.stdout?.on('data', (d) => (stdout += d.toString()))
    child.stderr?.on('data', (d) => (stderr += d.toString()))
    child.on('error', (error) => finish(reject, error))
    child.on('close', (code) => finish(resolve, { code, stdout, stderr }))
  })
}

async function prepareSheetContract(jobDir, sheetName, backend) {
  const normalized = String(sheetName || '')
  if (!normalized) return { env: {}, codePrefix: '' }
  const sheetFile = path.join(jobDir, 'data-sheet.txt')
  await fs.writeFile(sheetFile, normalized, 'utf8')
  const codePrefix = backend === 'r'
    ? `.__vib_sheet_file <- Sys.getenv("VIB_DATA_SHEET_FILE")\nif (nzchar(.__vib_sheet_file) && file.exists(.__vib_sheet_file)) {\n  .__vib_sheet <- readLines(.__vib_sheet_file, encoding="UTF-8", warn=FALSE, n=1)\n  if (length(.__vib_sheet)) Sys.setenv(VIB_DATA_SHEET=.__vib_sheet[[1]])\n}\n`
    : ''
  return {
    env: {
      VIB_DATA_SHEET: normalized,
      VIB_DATA_SHEET_FILE: sheetFile,
    },
    codePrefix,
  }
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
      if (key) out[key] = value
    })
  } catch {}
  return out
}

async function setLocalEnvValues(values) {
  const envPath = path.join(PROJECT_ROOT, '.env.local')
  let lines = []
  try {
    lines = (await fs.readFile(envPath, 'utf8')).split(/\r?\n/)
  } catch {}
  const allowed = new Set([
    'AI_PROVIDER',
    'DEEPSEEK_API_KEY', 'DEEPSEEK_MODEL', 'DEEPSEEK_BASE_URL',
    'ARK_API_KEY', 'ARK_MODEL', 'ARK_BASE_URL',
    'OPENAI_API_KEY', 'OPENAI_MODEL', 'OPENAI_BASE_URL',
    'DASHSCOPE_API_KEY', 'VISION_MODEL', 'VISION_BASE_URL',
  ])
  for (const [key, raw] of Object.entries(values || {})) {
    if (!allowed.has(key)) continue
    const value = String(raw || '').trim()
    const index = lines.findIndex((line) => line.trim().startsWith(`${key}=`))
    if (!value) {
      if (index >= 0) lines.splice(index, 1)
      continue
    }
    const next = `${key}=${JSON.stringify(value)}`
    if (index >= 0) lines[index] = next
    else lines.push(next)
  }
  await fs.writeFile(envPath, `${lines.filter((line, index, all) => line.trim() || index < all.length - 1).join('\n').replace(/\n+$/, '')}\n`, 'utf8')
}

async function callChatProvider(provider, messages, options = {}) {
  const env = await loadLocalEnv()
  const config = providerConfig(env, provider || env.AI_PROVIDER || 'deepseek')
  return callProvider(config, messages, options)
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
      id: 'stata',
      name: 'Stata',
      pathNames: ['StataMP-64', 'StataSE-64', 'StataBE-64', 'StataMP', 'StataSE', 'Stata'],
      candidates: [
        'C:/Program Files/Stata19/StataMP-64.exe',
        'C:/Program Files/Stata19/StataSE-64.exe',
        'C:/Program Files/Stata19/StataBE-64.exe',
        'C:/Program Files/Stata18/StataMP-64.exe',
        'C:/Program Files/Stata18/StataSE-64.exe',
        'C:/Program Files/Stata18/StataBE-64.exe',
        'C:/Program Files/Stata17/StataMP-64.exe',
        'C:/Program Files/Stata17/StataSE-64.exe',
        'C:/Program Files/Stata17/StataBE-64.exe',
      ],
      versionArgs: [],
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
  const version = executable && withVersion && Array.isArray(check.versionArgs) && check.versionArgs.length
    ? await runVersion(executable, check.versionArgs)
    : null
  return { ...check, executable, version, available: Boolean(executable) }
}

function svgStableIds(svgContent) {
  const ids = new Set()
  const text = String(svgContent || '')
  for (const match of text.matchAll(/\bid\s*=\s*(["'])(.*?)\1/gi)) {
    const value = String(match[2] || '').trim()
    if (value) ids.add(value)
  }
  for (const match of text.matchAll(/\bdata-vib-lineage\s*=\s*(["'])(.*?)\1/gi)) {
    String(match[2] || '').split(/\s+/).map((value) => value.trim()).filter(Boolean).forEach((value) => ids.add(value))
  }
  return ids
}

function validateLineageSourceIds(rawLineage, svgContent) {
  if (!rawLineage || typeof rawLineage !== 'object' || !Array.isArray(rawLineage.bindings)) return rawLineage || undefined
  const actualIds = svgStableIds(svgContent)
  return {
    ...rawLineage,
    bindings: rawLineage.bindings.map((binding) => {
      if (!binding || typeof binding !== 'object') return binding
      const sourceIds = Array.isArray(binding.sourceIds)
        ? Array.from(new Set(binding.sourceIds.map((value) => String(value || '').trim()).filter((value) => value && actualIds.has(value))))
        : []
      const sourceIdPrefixes = Array.isArray(binding.sourceIdPrefixes)
        ? Array.from(new Set(binding.sourceIdPrefixes
            .map((value) => String(value || '').trim())
            .filter((prefix) => prefix && Array.from(actualIds).some((actualId) => actualId.startsWith(prefix)))))
        : []
      const next = { ...binding }
      if (sourceIds.length) next.sourceIds = sourceIds
      else delete next.sourceIds
      if (sourceIdPrefixes.length) next.sourceIdPrefixes = sourceIdPrefixes
      else delete next.sourceIdPrefixes
      return next
    }),
  }
}

async function runGeneratedFigure(payload) {
  const backend = payload?.backend === 'python' ? 'python' : 'r'
  const code = String(payload?.code || '')
  if (!code.trim()) throw new Error('AI 没有提供可执行的绘图代码')
  const explicitFigureSpec = payload?.figureSpec !== undefined && payload?.figureSpec !== null
  let figureSpec = explicitFigureSpec ? normalizeFigureSpec(payload.figureSpec) : undefined
  if (explicitFigureSpec && !figureSpec) throw new Error('FigureSpec 无效，已阻止执行')
  if (!figureSpec) {
    const semanticKind = String(payload?.semanticContract?.kind || 'unknown')
    const readsAnalysis = /VIB_ANALYSIS_(?:CSV|TEXT|JSON|DIR)/.test(code)
    const readsData = /VIB_DATA_PATH/.test(code)
    figureSpec = normalizeFigureSpec({
      kind: semanticKind,
      source: readsAnalysis ? 'analysis-artifact' : readsData ? 'current-data' : 'self-contained',
      titlePolicy: 'allow-explicit',
      evidence: ['executor-legacy-derived'],
    })
  }
  const knownEmitterKinds = new Map([
    ['vib-deterministic-coefficient/v0.1', 'coefficient'],
    ['vib-deterministic-forest/v0.1', 'forest'],
    ['vib-deterministic-event-study/v0.1', 'event-study'],
    ['vib-deterministic-fixed-effect-trend/v0.1', 'fixed-effect-trend'],
    ['vib-deterministic-descriptive-summary/v0.1', 'descriptive-summary'],
  ])
  const emitterIdRaw = typeof payload?.emitterId === 'string' ? payload.emitterId.trim() : ''
  let emitterId
  if (emitterIdRaw) {
    const expectedKind = knownEmitterKinds.get(emitterIdRaw)
    if (!expectedKind) throw new Error('Deterministic emitterId 无效，已阻止执行')
    if (figureSpec?.kind !== expectedKind) throw new Error(`Deterministic emitterId 与 FigureSpec.kind 不一致：${emitterIdRaw} != ${figureSpec?.kind || 'unknown'}`)
    if (!/# VIB deterministic emitter v0\.1/.test(code)) throw new Error('Deterministic emitter provenance marker 缺失，已阻止执行')
    emitterId = emitterIdRaw
  }
  const figureSpecPayloadValidation = validateFigurePayloadAgainstSpec({
    spec: figureSpec,
    hasDataPath: Boolean(payload?.dataPath),
    analysisArtifactCount: Array.isArray(payload?.analysisArtifacts) ? payload.analysisArtifacts.length : 0,
  })
  if (!figureSpecPayloadValidation.ok) throw new Error(`FigureSpec 输入依赖校验失败：${figureSpecPayloadValidation.issues.join('；')}`)
  const figureSpecValidation = validateFigureCodeAgainstSpec({ backend, code, spec: figureSpec })
  if (!figureSpecValidation.ok) throw new Error(`FigureSpec 执行前校验失败：${figureSpecValidation.issues.join('；')}`)
  const tool = await discoverTool(backend, false)
  if (!tool?.executable) throw new Error(`本机未发现 ${backend === 'r' ? 'R' : 'Python'}`)

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').replace('Z', '')
  const stem = safeStem(payload?.filename || payload?.title || 'ai-figure')
  const jobDir = path.join(PROJECT_ROOT, 'outcome', `${stamp}_${stem}`)
  await fs.mkdir(jobDir, { recursive: true })
  const outputPath = path.join(jobDir, `${stem}.svg`)
  const scriptPath = path.join(jobDir, backend === 'r' ? 'figure.R' : 'figure.py')
  let bundledDataPath = ''
  if (payload?.dataPath) {
    const sourceDataPath = String(payload.dataPath)
    const ext = path.extname(sourceDataPath).toLowerCase()
    bundledDataPath = path.join(jobDir, `source-data${ext || '.dat'}`)
    await fs.copyFile(sourceDataPath, bundledDataPath)
  }
  let bundledAnalysisDir = ''
  const bundledAnalysisArtifacts = []
  if (Array.isArray(payload?.analysisArtifacts) && payload.analysisArtifacts.length) {
    bundledAnalysisDir = path.join(jobDir, 'analysis')
    await fs.mkdir(bundledAnalysisDir, { recursive: true })
    for (const artifact of payload.analysisArtifacts) {
      const sourcePath = String(artifact?.path || '')
      if (!sourcePath) continue
      const name = path.basename(String(artifact?.name || sourcePath))
      if (!name) continue
      try {
        const stat = await fs.stat(sourcePath)
        if (!stat.isFile() || stat.size <= 0) continue
        const targetPath = path.join(bundledAnalysisDir, name)
        await fs.copyFile(sourcePath, targetPath)
        bundledAnalysisArtifacts.push({ name, path: targetPath, extension: path.extname(name).toLowerCase(), size: stat.size })
      } catch {}
    }
    if (payload?.analysisMetaPath) {
      try {
        const analysisMetaPath = String(payload.analysisMetaPath)
        const stat = await fs.stat(analysisMetaPath)
        if (stat.isFile() && stat.size > 0) await fs.copyFile(analysisMetaPath, path.join(bundledAnalysisDir, 'analysis-meta.json'))
      } catch {}
    }
    if (!bundledAnalysisArtifacts.length) bundledAnalysisDir = ''
  }
  const sheetContract = await prepareSheetContract(jobDir, payload?.dataSheet, backend)
  const baseExecutedCode = backend === 'python' && /(?:matplotlib|pyplot|plt\.)/i.test(code) && !/svg\.fonttype/i.test(code)
    ? `import matplotlib as mpl\nmpl.rcParams['svg.fonttype'] = 'none'\n${code}`
    : code
  const executedCode = `${sheetContract.codePrefix}${baseExecutedCode}`
  await fs.writeFile(scriptPath, executedCode, 'utf8')
  const env = {
    ...process.env,
    VIB_OUTPUT_PATH: outputPath,
    VIB_OUTCOME_DIR: jobDir,
    ...(bundledDataPath ? { VIB_DATA_PATH: bundledDataPath } : {}),
    ...sheetContract.env,
    ...(bundledAnalysisDir ? { VIB_ANALYSIS_DIR: bundledAnalysisDir } : {}),
    ...(bundledAnalysisArtifacts.some((artifact) => artifact.name === 'analysis-summary.txt') ? { VIB_ANALYSIS_TEXT: path.join(bundledAnalysisDir, 'analysis-summary.txt') } : {}),
    ...(bundledAnalysisArtifacts.some((artifact) => artifact.name === 'analysis-table.csv') ? { VIB_ANALYSIS_CSV: path.join(bundledAnalysisDir, 'analysis-table.csv') } : {}),
    ...(bundledAnalysisArtifacts.some((artifact) => artifact.name === 'analysis-result.json') ? { VIB_ANALYSIS_JSON: path.join(bundledAnalysisDir, 'analysis-result.json') } : {}),
  }
  const result = await runChild(tool.executable, [scriptPath], jobDir, { env, timeoutMs: 180000 })
  let content = ''
  try {
    content = await fs.readFile(outputPath, 'utf8')
  } catch {
    throw new Error(`${backend === 'r' ? 'R' : 'Python'} 已运行，但没有生成 SVG。\n${result.stderr || result.stdout}`)
  }
  if (!/<svg[\s>]/i.test(content)) throw new Error('生成文件不是有效 SVG')
  let analysisCsvColumns = []
  let analysisRows = []
  const analysisCsvArtifact = bundledAnalysisArtifacts.find((artifact) => artifact.name === 'analysis-table.csv')
  if (analysisCsvArtifact) {
    try {
      const rows = parseCsvRows(await fs.readFile(analysisCsvArtifact.path, 'utf8'), 20002)
      analysisCsvColumns = rows[0] || []
      analysisRows = rows.slice(1)
    } catch {}
  }
  let dataArtifactColumns = []
  let dataArtifactRows = []
  if ((figureSpec?.referencePeriod || figureSpec?.requiredColumns?.length) && bundledDataPath) {
    try {
      if (path.extname(bundledDataPath).toLowerCase() === '.csv') {
        const rows = parseCsvRows(await fs.readFile(bundledDataPath, 'utf8'), 20002)
        dataArtifactColumns = rows[0] || []
        dataArtifactRows = rows.slice(1)
      } else if (path.extname(bundledDataPath).toLowerCase() === '.xlsx') {
        const preview = await readDataTablePath(bundledDataPath, String(payload?.dataSheet || ''))
        dataArtifactColumns = preview.columns || []
        dataArtifactRows = preview.rows || []
      }
    } catch {}
  }
  const figureSpecPostcondition = validateFigurePostconditions({
    spec: figureSpec,
    analysisCsvColumns,
    analysisRows,
    dataColumns: dataArtifactColumns,
    dataRows: dataArtifactRows,
    svgContent: content,
  })
  if (!figureSpecPostcondition.ok) {
    await fs.unlink(outputPath).catch(() => {})
    throw new Error(`FigureSpec 运行后验收失败：${figureSpecPostcondition.issues.join('；')}`)
  }
  const executionVerification = {
    version: 'vib-execution-verification/v0.1',
    status: 'passed',
    checks: {
      figureSpecNormalized: Boolean(figureSpec),
      inputDependencies: true,
      staticCodeContract: true,
      validSvg: true,
      runtimePostconditions: true,
    },
    inputFacts: {
      dataArtifactIncluded: Boolean(bundledDataPath),
      analysisArtifactCount: bundledAnalysisArtifacts.length,
      analysisTableColumns: analysisCsvColumns.slice(0, 40),
      dataTableColumns: dataArtifactColumns.slice(0, 40),
    },
  }
  const dataLineage = validateLineageSourceIds(payload?.dataLineage, content)
  const semanticRaw = payload?.semanticContract && typeof payload.semanticContract === 'object' ? payload.semanticContract : null
  const semanticKinds = new Set(['dendrogram', 'hierarchy-tree', 'scatter', 'line', 'bar', 'heatmap', 'boxplot', 'violin', 'forest', 'coefficient', 'event-study', 'fixed-effect-trend', 'descriptive-summary', 'unknown'])
  const semanticShapes = new Set(['numeric-matrix', 'hierarchy', 'xy', 'category-value', 'tabular', 'analysis-table', 'unknown'])
  const semanticContract = semanticRaw && semanticKinds.has(String(semanticRaw.kind)) && semanticShapes.has(String(semanticRaw.dataShape))
    ? {
        version: 'vib-semantic-contract/v0.1',
        kind: String(semanticRaw.kind),
        confidence: Math.max(0, Math.min(1, Number(semanticRaw.confidence) || 0)),
        requiresData: Boolean(semanticRaw.requiresData),
        dataShape: String(semanticRaw.dataShape),
        ...(String(semanticRaw.requiredComputation || '') === 'hierarchical-clustering' ? { requiredComputation: 'hierarchical-clustering' } : {}),
        evidence: Array.isArray(semanticRaw.evidence) ? semanticRaw.evidence.slice(0, 12).map((item) => String(item).slice(0, 120)) : [],
      }
    : undefined
  const intentRaw = payload?.intentResolution && typeof payload.intentResolution === 'object' ? payload.intentResolution : null
  const allowedIntentGaps = new Set(['figure-kind', 'forest-effect-scale', 'event-reference-period', 'data-source'])
  const intentResolution = intentRaw && String(intentRaw.method) === 'semantic-gap-grill' && Array.isArray(intentRaw.decisions)
    ? {
        version: 'vib-intent-resolution/v0.1',
        method: 'semantic-gap-grill',
        completeness: Math.max(0, Math.min(1, Number(intentRaw.completeness) || 0)),
        decisions: intentRaw.decisions.slice(0, 12)
          .map((decision) => ({ gap: String(decision?.gap || ''), resolvedValue: String(decision?.resolvedValue || '').slice(0, 120) }))
          .filter((decision) => allowedIntentGaps.has(decision.gap) && decision.resolvedValue),
      }
    : undefined
  const consumedArtifacts = []
  if (bundledDataPath) consumedArtifacts.push(await artifactRef('data', bundledDataPath, { role: 'figure-input-data' }))
  for (const artifact of bundledAnalysisArtifacts) {
    consumedArtifacts.push(await artifactRef('analysis', artifact.path, { role: 'figure-input-analysis' }))
  }
  const figureArtifact = await artifactRef('figure', outputPath, {
    role: 'figure-output',
    semanticKind: semanticContract?.kind || 'unknown',
  })
  const { manifest: artifactGraph, manifestPath, runLedgerPath } = await writeArtifactManifest(jobDir, {
    operation: 'generate-figure',
    executionContext: payload?.executionContext,
    consumes: consumedArtifacts,
    produces: [figureArtifact],
    semanticContract,
    figureSpec,
    intentResolution,
    emitterId,
    verification: executionVerification,
  })
  const metaPath = path.join(jobDir, 'figure-meta.json')
  const meta = {
    version: 1,
    createdAt: new Date().toISOString(),
    backend,
    outputFile: path.basename(outputPath),
    scriptFile: path.basename(scriptPath),
    dataLineage,
    semanticContract,
    figureSpec,
    intentResolution,
    emitterId,
    executionVerification,
    artifactGraph,
    data: bundledDataPath ? {
      included: true,
      bundledFile: path.basename(bundledDataPath),
      sourceName: path.basename(String(payload.dataPath)),
      sheetName: payload?.dataSheet ? String(payload.dataSheet) : '',
    } : { included: false },
    analysis: bundledAnalysisDir ? {
      included: true,
      directory: path.basename(bundledAnalysisDir),
      artifacts: bundledAnalysisArtifacts.map((artifact) => ({ name: artifact.name, extension: artifact.extension, size: artifact.size })),
    } : { included: false },
  }
  await fs.writeFile(metaPath, JSON.stringify(meta, null, 2), 'utf8')
  return { ...result, backend, outputPath, scriptPath, jobDir, content, executedCode, dataPath: bundledDataPath || undefined, dataSheet: payload?.dataSheet ? String(payload.dataSheet) : undefined, dataLineage, semanticContract, figureSpec, intentResolution, emitterId, executionVerification, metaPath, manifestPath, runLedgerPath, artifactGraph, figureArtifact, analysisDir: bundledAnalysisDir || undefined, analysisArtifacts: bundledAnalysisArtifacts }
}

async function runDataTransform(payload) {
  const backend = payload?.backend === 'r' ? 'r' : 'python'
  const code = String(payload?.code || '')
  const dataMode = String(payload?.dataMode || '').toLowerCase() === 'synthetic' ? 'synthetic' : 'attached'
  const sourceDataPath = String(payload?.dataPath || '')
  if (!code.trim()) throw new Error('AI 没有提供可执行的数据变换代码')
  if (dataMode === 'attached' && !sourceDataPath) throw new Error('没有挂载可变换的数据文件')
  const inputExt = sourceDataPath ? path.extname(sourceDataPath).toLowerCase() : ''
  if (dataMode === 'attached' && !['.csv', '.xlsx'].includes(inputExt)) throw new Error('当前数据变换只支持 CSV / XLSX')
  const tool = await discoverTool(backend, false)
  if (!tool?.executable) throw new Error(`本机未发现 ${backend === 'r' ? 'R' : 'Python'}`)

  const requestedFormat = String(payload?.outputFormat || '').toLowerCase()
  const outputExt = requestedFormat === 'xlsx' ? '.xlsx' : requestedFormat === 'csv' ? '.csv' : (inputExt || '.csv')
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').replace('Z', '')
  const requestedName = String(payload?.filename || payload?.title || 'transformed-data')
  const stem = safeStem(path.basename(requestedName, path.extname(requestedName))) || 'transformed-data'
  const jobDir = path.join(PROJECT_ROOT, 'outcome', `${stamp}_${stem}`)
  await fs.mkdir(jobDir, { recursive: true })
  const inputPath = dataMode === 'attached' ? path.join(jobDir, `source-data${inputExt}`) : ''
  const outputPath = path.join(jobDir, `${stem}${outputExt}`)
  const scriptPath = path.join(jobDir, backend === 'r' ? 'transform.R' : 'transform.py')
  if (dataMode === 'attached') await fs.copyFile(sourceDataPath, inputPath)
  const sheetContract = await prepareSheetContract(jobDir, payload?.dataSheet, backend)
  await fs.writeFile(scriptPath, `${sheetContract.codePrefix}${code}`, 'utf8')
  const env = {
    ...process.env,
    VIB_DATA_MODE: dataMode,
    VIB_DATA_PATH: inputPath,
    VIB_OUTPUT_DATA_PATH: outputPath,
    VIB_OUTCOME_DIR: jobDir,
    ...sheetContract.env,
  }
  const result = await runChild(tool.executable, [scriptPath], jobDir, { env, timeoutMs: 300000 })
  if (result.code !== 0) throw new Error(`${backend === 'r' ? 'R' : 'Python'} 数据变换失败：${result.stderr || result.stdout}`)
  try {
    const stat = await fs.stat(outputPath)
    if (!stat.isFile() || stat.size <= 0) throw new Error('empty')
  } catch {
    throw new Error(`${backend === 'r' ? 'R' : 'Python'} 已运行，但没有生成数据文件。\n${result.stderr || result.stdout}`)
  }
  const preview = await readDataTablePath(outputPath, outputExt === '.xlsx' ? String(payload?.outputSheet || payload?.dataSheet || '') : '')
  const consumedArtifacts = inputPath ? [await artifactRef('data', inputPath, { role: 'transform-input' })] : []
  const outputArtifact = await artifactRef('data', outputPath, {
    role: dataMode === 'synthetic' ? 'synthetic-data-output' : 'transform-output',
    rowCount: preview.rowCount,
    columns: preview.columns,
  })
  const { manifest: artifactGraph, manifestPath, runLedgerPath } = await writeArtifactManifest(jobDir, {
    operation: dataMode === 'synthetic' ? 'synthetic-data' : 'transform-data',
    executionContext: payload?.executionContext,
    consumes: consumedArtifacts,
    produces: [outputArtifact],
  })
  const metaPath = path.join(jobDir, 'data-transform-meta.json')
  const meta = {
    version: 1,
    createdAt: new Date().toISOString(),
    backend,
    dataMode,
    sourceName: sourceDataPath ? path.basename(sourceDataPath) : '',
    inputCopy: inputPath ? path.basename(inputPath) : '',
    outputFile: path.basename(outputPath),
    scriptFile: path.basename(scriptPath),
    sourceSheet: payload?.dataSheet ? String(payload.dataSheet) : '',
    outputSheet: preview.sheetName || '',
    rowCount: preview.rowCount,
    columns: preview.columns,
    artifactGraph,
  }
  await fs.writeFile(metaPath, JSON.stringify(meta, null, 2), 'utf8')
  return { ...result, backend, dataMode, inputPath: inputPath || undefined, outputPath, scriptPath, jobDir, metaPath, manifestPath, runLedgerPath, artifactGraph, outputArtifact, preview }
}

async function runAnalysis(payload) {
  const backend = ['r', 'python', 'stata'].includes(String(payload?.backend || '').toLowerCase())
    ? String(payload.backend).toLowerCase()
    : 'python'
  const code = String(payload?.code || '')
  const dataMode = String(payload?.dataMode || '').toLowerCase() === 'synthetic' ? 'synthetic' : 'attached'
  const sourceDataPath = String(payload?.dataPath || '')
  if (!code.trim()) throw new Error('AI 没有提供可执行的分析代码')
  if (dataMode === 'attached' && !sourceDataPath) throw new Error('没有挂载可分析的数据文件')
  const inputExt = sourceDataPath ? path.extname(sourceDataPath).toLowerCase() : ''
  if (dataMode === 'attached' && !['.csv', '.xlsx'].includes(inputExt)) throw new Error('当前分析输入先支持 CSV / XLSX')
  const tool = await discoverTool(backend, false)
  if (!tool?.executable) throw new Error(`本机未发现 ${backend === 'r' ? 'R' : backend === 'stata' ? 'Stata' : 'Python'}`)

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').replace('Z', '')
  const stem = safeStem(payload?.title || payload?.analysisKind || 'analysis')
  const jobDir = path.join(PROJECT_ROOT, 'outcome', `${stamp}_${stem}`)
  await fs.mkdir(jobDir, { recursive: true })
  const inputPath = dataMode === 'attached' ? path.join(jobDir, `source-data${inputExt}`) : ''
  if (dataMode === 'attached') await fs.copyFile(sourceDataPath, inputPath)
  const scriptExt = backend === 'r' ? '.R' : backend === 'stata' ? '.do' : '.py'
  const scriptPath = path.join(jobDir, `analysis${scriptExt}`)
  const sheetContract = await prepareSheetContract(jobDir, payload?.dataSheet, backend)
  await fs.writeFile(scriptPath, `${sheetContract.codePrefix}${code}`, 'utf8')
  const summaryPath = path.join(jobDir, 'analysis-summary.txt')
  const tablePath = path.join(jobDir, 'analysis-table.csv')
  const jsonPath = path.join(jobDir, 'analysis-result.json')
  const syntheticDataPath = dataMode === 'synthetic' ? path.join(jobDir, 'synthetic-data.csv') : ''
  const env = {
    ...process.env,
    VIB_DATA_MODE: dataMode,
    VIB_DATA_PATH: inputPath,
    VIB_ANALYSIS_DIR: jobDir,
    VIB_OUTPUT_TEXT: summaryPath,
    VIB_OUTPUT_CSV: tablePath,
    VIB_OUTPUT_JSON: jsonPath,
    ...(syntheticDataPath ? { VIB_SYNTHETIC_DATA_PATH: syntheticDataPath } : {}),
    ...sheetContract.env,
  }
  const args = backend === 'stata' ? ['/e', 'do', scriptPath] : [scriptPath]
  const result = await runChild(tool.executable, args, jobDir, { env, timeoutMs: 300000 })
  if (result.code !== 0) throw new Error(`${backend === 'r' ? 'R' : backend === 'stata' ? 'Stata' : 'Python'} 分析失败：${result.stderr || result.stdout}`)
  if (backend === 'stata') {
    const logPath = path.join(jobDir, 'analysis.log')
    try {
      const logText = await fs.readFile(logPath, 'utf8')
      if (/\br\([1-9]\d*\);/.test(logText)) {
        throw new Error(`Stata 分析失败：\n${logText.slice(-8000)}`)
      }
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('Stata 分析失败：')) throw error
    }
  }
  if (dataMode === 'synthetic') {
    try {
      const stat = await fs.stat(syntheticDataPath)
      if (!stat.isFile() || stat.size <= 0) throw new Error('empty')
    } catch {
      throw new Error(`${backend === 'r' ? 'R' : backend === 'stata' ? 'Stata' : 'Python'} 已运行，但 synthetic 分析没有写出 VIB_SYNTHETIC_DATA_PATH。模拟数据必须真实落盘，不能只返回一张回归表。`)
    }
  }

  const entries = await fs.readdir(jobDir, { withFileTypes: true })
  const excluded = new Set([...(inputPath ? [path.basename(inputPath)] : []), path.basename(scriptPath), 'analysis-meta.json', 'data-sheet.txt', ...(backend === 'stata' ? ['analysis.log'] : [])])
  const artifacts = []
  for (const entry of entries) {
    if (!entry.isFile() || excluded.has(entry.name)) continue
    const artifactPath = path.join(jobDir, entry.name)
    const stat = await fs.stat(artifactPath)
    if (stat.size <= 0) continue
    const extension = path.extname(entry.name).toLowerCase()
    let preview = ''
    if (['.txt', '.csv', '.json', '.md', '.log'].includes(extension)) {
      try {
        const text = await fs.readFile(artifactPath, 'utf8')
        preview = text.slice(0, 12000)
      } catch {}
    }
    artifacts.push({ name: entry.name, path: artifactPath, extension, size: stat.size, preview })
  }
  if (!artifacts.length) {
    throw new Error(`${backend === 'r' ? 'R' : backend === 'stata' ? 'Stata' : 'Python'} 已运行，但没有生成任何分析 artifact。请至少写 VIB_OUTPUT_TEXT、VIB_OUTPUT_CSV、VIB_OUTPUT_JSON 之一。`)
  }
  const consumedArtifacts = inputPath ? [await artifactRef('data', inputPath, { role: 'analysis-input' })] : []
  const producedArtifacts = []
  for (const artifact of artifacts) {
    const isSyntheticDataArtifact = Boolean(syntheticDataPath && path.resolve(artifact.path) === path.resolve(syntheticDataPath))
    producedArtifacts.push(await artifactRef(isSyntheticDataArtifact ? 'data' : 'analysis', artifact.path, {
      role: isSyntheticDataArtifact ? 'synthetic-analysis-data' : 'analysis-output',
    }))
  }
  const { manifest: artifactGraph, manifestPath, runLedgerPath } = await writeArtifactManifest(jobDir, {
    operation: 'run-analysis',
    executionContext: payload?.executionContext,
    consumes: consumedArtifacts,
    produces: producedArtifacts,
    modelSpec: payload?.modelSpec && typeof payload.modelSpec === 'object' ? payload.modelSpec : undefined,
  })
  const metaPath = path.join(jobDir, 'analysis-meta.json')
  const meta = {
    version: 1,
    createdAt: new Date().toISOString(),
    backend,
    analysisKind: String(payload?.analysisKind || 'custom'),
    dataMode,
    modelSpec: payload?.modelSpec && typeof payload.modelSpec === 'object' ? payload.modelSpec : undefined,
    title: String(payload?.title || ''),
    sourceName: sourceDataPath ? path.basename(sourceDataPath) : '',
    inputCopy: inputPath ? path.basename(inputPath) : '',
    syntheticDataFile: syntheticDataPath && artifacts.some((artifact) => artifact.path === syntheticDataPath) ? path.basename(syntheticDataPath) : '',
    sourceSheet: payload?.dataSheet ? String(payload.dataSheet) : '',
    scriptFile: path.basename(scriptPath),
    artifacts: artifacts.map((artifact) => ({ name: artifact.name, extension: artifact.extension, size: artifact.size })),
    artifactGraph,
  }
  await fs.writeFile(metaPath, JSON.stringify(meta, null, 2), 'utf8')
  return { ...result, backend, dataMode, inputPath: inputPath || undefined, syntheticDataPath: syntheticDataPath && artifacts.some((artifact) => artifact.path === syntheticDataPath) ? syntheticDataPath : undefined, scriptPath, jobDir, metaPath, manifestPath, runLedgerPath, artifacts, artifactGraph, producedArtifacts, modelSpec: meta.modelSpec }
}

async function exportAnalysisArtifacts(payload) {
  const outcomeRoot = path.resolve(PROJECT_ROOT, 'outcome')
  const artifacts = Array.isArray(payload?.artifacts) ? payload.artifacts : []
  const sources = []
  for (const artifact of artifacts) {
    const sourcePath = path.resolve(String(artifact?.path || ''))
    if (!sourcePath.startsWith(`${outcomeRoot}${path.sep}`)) continue
    try {
      const stat = await fs.stat(sourcePath)
      if (stat.isFile() && stat.size > 0) sources.push({ sourcePath, name: path.basename(sourcePath) })
    } catch {}
  }
  const metaPath = String(payload?.metaPath || '').trim()
  if (metaPath) {
    const resolvedMeta = path.resolve(metaPath)
    if (resolvedMeta.startsWith(`${outcomeRoot}${path.sep}`)) {
      try {
        const stat = await fs.stat(resolvedMeta)
        if (stat.isFile() && stat.size > 0) sources.push({ sourcePath: resolvedMeta, name: 'analysis-meta.json' })
      } catch {}
    }
  }
  if (!sources.length) throw new Error('当前分析没有可导出的 outcome 产物')

  const result = await dialog.showOpenDialog({
    title: '选择分析结果导出目录',
    defaultPath: await lastDialogPath(),
    properties: ['openDirectory', 'createDirectory'],
  })
  if (result.canceled || !result.filePaths[0]) return null
  const parentDir = result.filePaths[0]
  const stem = safeStem(payload?.title || 'analysis-results') || 'analysis-results'
  let targetDir = path.join(parentDir, stem)
  try {
    await fs.access(targetDir)
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').replace('Z', '')
    targetDir = path.join(parentDir, `${stem}_${stamp}`)
  } catch {}
  await fs.mkdir(targetDir, { recursive: true })
  const copied = []
  for (const source of sources) {
    const targetPath = path.join(targetDir, source.name)
    await fs.copyFile(source.sourcePath, targetPath)
    copied.push(targetPath)
  }
  await rememberDialogDirectory(targetDir)
  return { directory: targetDir, files: copied }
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

function sanitizeConversationMessages(messages) {
  return Array.isArray(messages)
    ? messages.filter((item) => item && (item.role === 'user' || item.role === 'assistant') && typeof item.content === 'string').slice(-1000)
    : []
}

function createConversationRecord(payload = {}) {
  const now = new Date().toISOString()
  return {
    id: typeof payload.id === 'string' && payload.id ? payload.id : `chat-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    title: typeof payload.title === 'string' && payload.title.trim() ? payload.title.trim().slice(0, 80) : '新对话',
    folder: typeof payload.folder === 'string' ? payload.folder.trim().slice(0, 80) : '',
    messages: sanitizeConversationMessages(payload.messages),
    filePath: typeof payload.filePath === 'string' ? payload.filePath : undefined,
    createdAt: typeof payload.createdAt === 'string' ? payload.createdAt : now,
    updatedAt: typeof payload.updatedAt === 'string' ? payload.updatedAt : now,
  }
}

function autoConversationTitle(messages) {
  const firstUser = sanitizeConversationMessages(messages).find((item) => item.role === 'user')?.content?.replace(/\s+/g, ' ').trim()
  if (!firstUser) return '新对话'
  return firstUser.length > 32 ? `${firstUser.slice(0, 32)}…` : firstUser
}

async function loadConversationCollection() {
  try {
    const parsed = JSON.parse(await fs.readFile(CONVERSATION_STORE_PATH, 'utf8'))
    const conversations = Array.isArray(parsed?.conversations) ? parsed.conversations.map((item) => createConversationRecord(item)) : []
    if (conversations.length) {
      const activeId = conversations.some((item) => item.id === parsed?.activeId) ? parsed.activeId : conversations[0].id
      return { version: 2, activeId, conversations }
    }
  } catch {}
  try {
    const legacy = JSON.parse(await fs.readFile(CONVERSATION_PATH, 'utf8'))
    const migrated = createConversationRecord({
      title: autoConversationTitle(legacy?.messages),
      messages: legacy?.messages,
      filePath: legacy?.filePath,
      updatedAt: legacy?.updatedAt,
    })
    return { version: 2, activeId: migrated.id, conversations: [migrated] }
  } catch {
    const initial = createConversationRecord()
    return { version: 2, activeId: initial.id, conversations: [initial] }
  }
}

async function persistConversationCollection(collection) {
  await fs.mkdir(path.dirname(CONVERSATION_STORE_PATH), { recursive: true })
  await fs.writeFile(CONVERSATION_STORE_PATH, JSON.stringify(collection, null, 2), 'utf8')
  return collection
}

async function listConversationStore() {
  const collection = await loadConversationCollection()
  return {
    version: 2,
    activeId: collection.activeId,
    conversations: collection.conversations
      .map(({ id, title, folder, filePath, createdAt, updatedAt, messages }) => ({ id, title, folder, filePath, createdAt, updatedAt, messageCount: messages.length }))
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))),
  }
}

async function readConversationStore(payload = {}) {
  const collection = await loadConversationCollection()
  const requestedId = typeof payload?.id === 'string' ? payload.id : collection.activeId
  const conversation = collection.conversations.find((item) => item.id === requestedId) || collection.conversations[0]
  if (!conversation) return { version: 2, id: '', title: '新对话', folder: '', messages: [] }
  if (conversation.id !== collection.activeId) {
    collection.activeId = conversation.id
    await persistConversationCollection(collection)
  }
  return { version: 2, ...conversation }
}

async function createConversationStore(payload = {}) {
  const collection = await loadConversationCollection()
  const conversation = createConversationRecord(payload)
  collection.conversations.push(conversation)
  collection.activeId = conversation.id
  await persistConversationCollection(collection)
  return { version: 2, ...conversation }
}

async function updateConversationMeta(payload = {}) {
  const collection = await loadConversationCollection()
  const conversation = collection.conversations.find((item) => item.id === payload?.id)
  if (!conversation) throw new Error('找不到这条对话')
  if (typeof payload.title === 'string' && payload.title.trim()) conversation.title = payload.title.trim().slice(0, 80)
  if (typeof payload.folder === 'string') conversation.folder = payload.folder.trim().slice(0, 80)
  conversation.updatedAt = new Date().toISOString()
  await persistConversationCollection(collection)
  return { version: 2, ...conversation }
}

async function removeConversationStore(payload = {}) {
  const collection = await loadConversationCollection()
  if (collection.conversations.length <= 1) return { removed: false, reason: '至少保留一条对话', ...(await listConversationStore()) }
  const next = collection.conversations.filter((item) => item.id !== payload?.id)
  if (next.length === collection.conversations.length) return { removed: false, ...(await listConversationStore()) }
  collection.conversations = next
  if (!next.some((item) => item.id === collection.activeId)) collection.activeId = next[0].id
  await persistConversationCollection(collection)
  return { removed: true, ...(await listConversationStore()) }
}

async function writeConversationStore(payload) {
  const collection = await loadConversationCollection()
  let conversation = collection.conversations.find((item) => item.id === payload?.id)
  if (!conversation) {
    conversation = createConversationRecord({ id: payload?.id, title: payload?.title, folder: payload?.folder })
    collection.conversations.push(conversation)
  }
  const messages = sanitizeConversationMessages(payload?.messages)
  conversation.messages = messages
  conversation.filePath = typeof payload?.filePath === 'string' ? payload.filePath : undefined
  conversation.updatedAt = typeof payload?.updatedAt === 'string' ? payload.updatedAt : new Date().toISOString()
  if ((!conversation.title || conversation.title === '新对话') && messages.some((item) => item.role === 'user')) conversation.title = autoConversationTitle(messages)
  if (typeof payload?.title === 'string' && payload.title.trim()) conversation.title = payload.title.trim().slice(0, 80)
  if (typeof payload?.folder === 'string') conversation.folder = payload.folder.trim().slice(0, 80)
  collection.activeId = conversation.id
  await persistConversationCollection(collection)
  return { version: 2, ...conversation }
}

async function readUiState() {
  try {
    const parsed = JSON.parse(await fs.readFile(UI_STATE_PATH, 'utf8'))
    return { lastDirectory: typeof parsed?.lastDirectory === 'string' ? parsed.lastDirectory : '' }
  } catch {
    return { lastDirectory: '' }
  }
}

async function rememberDialogDirectory(filePath) {
  if (!filePath) return
  const lastDirectory = path.dirname(filePath)
  await fs.mkdir(path.dirname(UI_STATE_PATH), { recursive: true })
  await fs.writeFile(UI_STATE_PATH, JSON.stringify({ lastDirectory }, null, 2), 'utf8')
}

async function lastDialogPath(filename) {
  if (filename && path.isAbsolute(filename)) return filename
  const state = await readUiState()
  return state.lastDirectory ? path.join(state.lastDirectory, filename || '') : (filename || undefined)
}

async function visionConfig() {
  const env = await loadLocalEnv()
  const explicitKey = (env.VISION_API_KEY || '').trim()
  const explicitBase = (env.VISION_BASE_URL || '').trim()
  const explicitModel = (env.VISION_MODEL || '').trim()
  const dashscopeKey = (env.DASHSCOPE_API_KEY || '').trim()
  const deepseekAi = providerConfig(env, 'deepseek')
  const custom = explicitKey && explicitBase && explicitModel
    ? { provider: 'custom', apiKey: explicitKey, baseUrl: explicitBase, model: explicitModel }
    : null
  const qwen = dashscopeKey
    ? {
        provider: 'qwen',
        apiKey: dashscopeKey,
        baseUrl: explicitBase && !custom ? explicitBase : 'https://dashscope.aliyuncs.com/compatible-mode/v1',
        model: explicitModel && !custom ? explicitModel : 'qwen3-vl-plus',
      }
    : null
  const deepseek = deepseekAi.apiKey
    ? {
        provider: 'deepseek',
        apiKey: deepseekAi.apiKey,
        baseUrl: deepseekAi.baseUrl,
        model: (env.DEEPSEEK_VISION_MODEL || 'deepseek-v4-flash-vision-exp').trim() || 'deepseek-v4-flash-vision-exp',
      }
    : null
  const generic = custom || qwen || deepseek
  const duhaiRoot = (env.DUHAI_VISION_ROOT || path.join(os.homedir(), '.agents', 'skills', 'duhai-vision')).trim()
  const paddleScript = path.join(duhaiRoot, 'scripts', 'paddle_extract.py')
  let duhaiInstalled = false
  try {
    await fs.access(paddleScript)
    duhaiInstalled = true
  } catch {}
  return {
    generic,
    custom,
    qwen,
    deepseek,
    duhaiRoot,
    paddleScript,
    duhaiInstalled,
    paddleConfigured: duhaiInstalled && Boolean((env.PADDLEOCR_ACCESS_TOKEN || '').trim()),
    qwenConfigured: Boolean(qwen),
    deepseekVisionConfigured: Boolean(deepseek),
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

function expandVisionRegion(region, width, height, ratio = 0.08) {
  const padX = Math.max(8, region.width * ratio)
  const padY = Math.max(8, region.height * ratio)
  const x = Math.max(0, region.x - padX)
  const y = Math.max(0, region.y - padY)
  const right = Math.min(width, region.x + region.width + padX)
  const bottom = Math.min(height, region.y + region.height + padY)
  return { x, y, width: Math.max(1, right - x), height: Math.max(1, bottom - y) }
}

async function analyzeSvgVisionMarkup(svgContent) {
  const text = String(svgContent || '')
  if (!/<svg[\s>]/i.test(text)) throw new Error('不是有效 SVG')
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const htmlPath = path.join(app.getPath('temp'), `vib-vision-analyze-${stamp}.html`)
  await fs.writeFile(htmlPath, `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;background:#fff}svg{display:block}</style></head><body>${text}</body></html>`, 'utf8')
  const win = new BrowserWindow({ show: false, width: 1400, height: 1000, webPreferences: { offscreen: true, sandbox: true } })
  try {
    await win.loadFile(htmlPath)
    const metrics = await win.webContents.executeJavaScript(`(() => {
      const svg = document.querySelector('svg'); if (!svg) throw new Error('missing svg');
      const vb = svg.viewBox && svg.viewBox.baseVal;
      const width = (vb && vb.width) || (svg.width && svg.width.baseVal.value) || svg.getBoundingClientRect().width || 1;
      const height = (vb && vb.height) || (svg.height && svg.height.baseVal.value) || svg.getBoundingClientRect().height || 1;
      const minDim = Math.max(1, Math.min(width, height));
      const texts = Array.from(svg.querySelectorAll('text'));
      const measured = texts.map((node) => {
        const raw = Number.parseFloat(getComputedStyle(node).fontSize || node.getAttribute('font-size') || '0');
        let box = null; try { const b = node.getBBox(); box = {x:b.x,y:b.y,width:b.width,height:b.height}; } catch {}
        return { text:(node.textContent || '').trim(), raw, box, normalized:Number.isFinite(raw) && raw > 0 ? raw / minDim * 1000 : null };
      });
      const sizes = measured.map((item) => item.normalized).filter((value) => value !== null).sort((a,b) => a-b);
      const rawSizes = measured.map((item) => item.raw).filter((value) => Number.isFinite(value) && value > 0).sort((a,b) => a-b);
      const medianFont = rawSizes.length ? rawSizes[Math.floor(rawSizes.length/2)] : 0;
      const smallText = sizes.filter((value) => value < 20).length;
      const panelLabels = measured.filter((item) => item.box && /^[A-H]$/.test(item.text) && medianFont && (item.box.x <= width*0.22 || item.box.y <= height*0.18) && item.raw >= medianFont*1.15).length;
      const axes = Array.from(svg.querySelectorAll('g[id^="axes_"]')).map((group) => { try { const b=group.getBBox(); return {x:b.x,y:b.y,width:b.width,height:b.height}; } catch { return null; } }).filter((box) => box && box.width*box.height > width*height*0.02);
      const clips = Array.from(svg.querySelectorAll('clipPath rect')).map((rect) => ({x:Number(rect.getAttribute('x')||0),y:Number(rect.getAttribute('y')||0),width:Number(rect.getAttribute('width')||0),height:Number(rect.getAttribute('height')||0)})).filter((box) => { const ar=box.width*box.height/Math.max(1,width*height); return ar>=0.025 && ar<=0.62 && box.width>=width*0.14 && box.height>=height*0.12; }).filter((box,index,all) => all.findIndex((other) => Math.abs(other.x-box.x)<0.5 && Math.abs(other.y-box.y)<0.5 && Math.abs(other.width-box.width)<0.5 && Math.abs(other.height-box.height)<0.5)===index);
      const leaves = clips.filter((box,index,all) => !all.some((other,otherIndex) => { if(index===otherIndex) return false; const a=box.width*box.height, oa=other.width*other.height; if(!(oa<a*0.86)) return false; const l=Math.max(box.x,other.x), t=Math.max(box.y,other.y), r=Math.min(box.x+box.width,other.x+other.width), b=Math.min(box.y+box.height,other.y+other.height); const overlap=Math.max(0,r-l)*Math.max(0,b-t); return overlap/Math.max(1,oa)>=0.92; }));
      const regions = axes.length>=2 ? axes : (leaves.length>=2 && leaves.length<=10 ? leaves : []);
      const tally=(map,value)=>{ if(!value||value==='none'||value==='rgba(0, 0, 0, 0)')return; map.set(value,(map.get(value)||0)+1); };
      const top=(map,limit=8)=>Array.from(map.entries()).sort((a,b)=>b[1]-a[1]).slice(0,limit).map(([value,count])=>({value,count}));
      const strokeColors=new Map(), fillColors=new Map(), strokeWidths=new Map(), dashPatterns=new Map(), fontFamilies=new Map(), fontSizes=new Map(), textColors=new Map();
      const circleRadii=new Map(), circleRadiiPer1000=new Map(), horizontalSegmentLengths=new Map(), horizontalSegmentLengthsPer1000=new Map(), verticalSegmentLengths=new Map(), verticalSegmentLengthsPer1000=new Map();
      const styleNodes=Array.from(svg.querySelectorAll('path,rect,circle,ellipse,line,polyline,polygon,use')).slice(0,4000);
      const geomValue=(value)=>Number.isFinite(value)&&value>0?Number(value.toFixed(2)):null;
      const tallyGeom=(map,value,suffix='px')=>{ const rounded=geomValue(value); if(rounded!==null) tally(map,String(rounded)+suffix); };
      for(const node of styleNodes){
        const s=getComputedStyle(node); tally(strokeColors,s.stroke); tally(fillColors,s.fill); tally(strokeWidths,s.strokeWidth); tally(dashPatterns,s.strokeDasharray);
        const tag=node.tagName.toLowerCase();
        if(tag==='circle'){
          const radius=Number(node.getAttribute('r')||node.r?.baseVal?.value||0);
          tallyGeom(circleRadii,radius); tallyGeom(circleRadiiPer1000,radius/minDim*1000,'/1000');
        }
        let x1=null,y1=null,x2=null,y2=null;
        if(tag==='line'){
          x1=Number(node.getAttribute('x1')||0); y1=Number(node.getAttribute('y1')||0); x2=Number(node.getAttribute('x2')||0); y2=Number(node.getAttribute('y2')||0);
        } else if(tag==='polyline' && node.points?.numberOfItems===2){
          const a=node.points.getItem(0), b=node.points.getItem(1); x1=a.x; y1=a.y; x2=b.x; y2=b.y;
        }
        if([x1,y1,x2,y2].every(Number.isFinite)){
          const dx=Math.abs(x2-x1), dy=Math.abs(y2-y1);
          if(dy<=0.5 && dx>0 && dx<=width*0.12){ tallyGeom(horizontalSegmentLengths,dx); tallyGeom(horizontalSegmentLengthsPer1000,dx/minDim*1000,'/1000'); }
          if(dx<=0.5 && dy>0 && dy<=height*0.12){ tallyGeom(verticalSegmentLengths,dy); tallyGeom(verticalSegmentLengthsPer1000,dy/minDim*1000,'/1000'); }
        }
      }
      for(const node of texts.slice(0,1200)){ const s=getComputedStyle(node); tally(fontFamilies,s.fontFamily); tally(fontSizes,s.fontSize); tally(textColors,s.fill||s.color); }
      // Whole-canvas whitespace is intentionally not inferred here. Browser layout/bbox reads can be
      // expensive on large scientific SVGs, and plot.margin/source units cannot be recovered reliably
      // from final SVG geometry. Keep margins as Vision/source evidence rather than fake precision.
      const contentBounds=null, outerWhitespace=null;
      const decimals=new Map();
      for(const item of measured){ const value=item.text.replace(/,/g,'').trim(); if(/^[-+]?\\d+(?:\\.\\d+)?%?$/.test(value)){ const core=value.replace('%',''); const dot=core.indexOf('.'); const digits=dot>=0?core.length-dot-1:0; tally(decimals,String(digits)); } }
      const deterministicStyleFacts={sampledPrimitiveStyles:Math.min(styleNodes.length,4000), sampledTextStyles:Math.min(texts.length,1200), strokeColors:top(strokeColors), fillColors:top(fillColors), strokeWidths:top(strokeWidths), dashPatterns:top(dashPatterns), fontFamilies:top(fontFamilies), fontSizes:top(fontSizes), textColors:top(textColors), numericDecimalDigits:top(decimals,4), circleRadii:top(circleRadii,8), circleRadiiPer1000:top(circleRadiiPer1000,8), horizontalSegmentLengths:top(horizontalSegmentLengths,8), horizontalSegmentLengthsPer1000:top(horizontalSegmentLengthsPer1000,8), verticalSegmentLengths:top(verticalSegmentLengths,8), verticalSegmentLengthsPer1000:top(verticalSegmentLengthsPer1000,8), contentBounds, outerWhitespace};
      const nativeTextEntries=measured.filter((item)=>item.text).slice(0,200).map((item)=>({text:item.text,fontSize:item.raw||null,x:item.box?.x??null,y:item.box?.y??null}));
      const deterministicTextFacts={textCount:texts.length,capturedCount:nativeTextEntries.length,complete:texts.length<=200,entries:nativeTextEntries};
      return { sourceKind:'svg', width, height, primitiveCount:svg.querySelectorAll('path,rect,circle,ellipse,line,polyline,polygon,use,image').length, textCount:texts.length, minTextPer1000:sizes[0]??null, medianTextPer1000:sizes.length?sizes[Math.floor(sizes.length/2)]:null, smallTextFraction:sizes.length?smallText/sizes.length:0, panelCandidateCount:regions.length||panelLabels, panelLabelCount:panelLabels, imageCount:svg.querySelectorAll('image').length, clipPathCount:svg.querySelectorAll('clipPath').length, pathCount:svg.querySelectorAll('path').length, useCount:svg.querySelectorAll('use').length, regionConfidence:axes.length>=2?'high':(leaves.length>=2&&leaves.length<=10?'medium':(panelLabels>=2?'medium':'low')), regions, deterministicStyleFacts, deterministicTextFacts };
    })()`)
    return { ...metrics, regions: (metrics.regions || []).map((region) => expandVisionRegion(region, metrics.width, metrics.height)) }
  } finally {
    win.destroy()
    await fs.unlink(htmlPath).catch(() => {})
  }
}

function findRasterSegments(occupancy, contentStart, contentEnd, minSegment) {
  const threshold = 0.018
  const minGap = Math.max(2, Math.round(occupancy.length * 0.008))
  const gutters = []
  let start = null
  for (let index = contentStart + 1; index < contentEnd; index += 1) {
    if (occupancy[index] <= threshold) {
      if (start === null) start = index
    } else if (start !== null) {
      if (index - start >= minGap) gutters.push([start, index - 1])
      start = null
    }
  }
  if (start !== null && contentEnd - start >= minGap) gutters.push([start, contentEnd - 1])
  const splits = gutters.map(([a, b]) => Math.round((a + b) / 2))
  const edges = [contentStart, ...splits, contentEnd]
  const segments = []
  for (let index = 0; index < edges.length - 1; index += 1) {
    const a = edges[index]
    const b = edges[index + 1]
    if (b - a >= minSegment) segments.push([a, b])
  }
  return { segments, gutters }
}

async function analyzeRasterVisionFile(filePath) {
  const original = nativeImage.createFromPath(filePath)
  if (original.isEmpty()) throw new Error('无法读取参考图片')
  const originalSize = original.getSize()
  const scale = Math.min(1, 700 / Math.max(originalSize.width, originalSize.height))
  const width = Math.max(1, Math.round(originalSize.width * scale))
  const height = Math.max(1, Math.round(originalSize.height * scale))
  const image = scale < 1 ? original.resize({ width, height, quality: 'good' }) : original
  const size = image.getSize()
  const bitmap = image.toBitmap()
  const rowInk = new Array(size.height).fill(0)
  const colInk = new Array(size.width).fill(0)
  const mask = new Uint8Array(size.width * size.height)
  let inkCount = 0
  for (let y = 0; y < size.height; y += 1) {
    for (let x = 0; x < size.width; x += 1) {
      const offset = (y * size.width + x) * 4
      const nonWhite = bitmap[offset] < 244 || bitmap[offset + 1] < 244 || bitmap[offset + 2] < 244
      if (!nonWhite) continue
      mask[y * size.width + x] = 1
      rowInk[y] += 1
      colInk[x] += 1
      inkCount += 1
    }
  }
  for (let y = 0; y < size.height; y += 1) rowInk[y] /= Math.max(1, size.width)
  for (let x = 0; x < size.width; x += 1) colInk[x] /= Math.max(1, size.height)
  const firstRow = rowInk.findIndex((value) => value > 0.008)
  const lastRowFromEnd = [...rowInk].reverse().findIndex((value) => value > 0.008)
  const firstCol = colInk.findIndex((value) => value > 0.008)
  const lastColFromEnd = [...colInk].reverse().findIndex((value) => value > 0.008)
  const contentTop = firstRow >= 0 ? firstRow : 0
  const contentBottom = lastRowFromEnd >= 0 ? size.height - 1 - lastRowFromEnd : size.height - 1
  const contentLeft = firstCol >= 0 ? firstCol : 0
  const contentRight = lastColFromEnd >= 0 ? size.width - 1 - lastColFromEnd : size.width - 1
  const rows = findRasterSegments(rowInk, contentTop, contentBottom, Math.round(size.height * 0.14))
  const cols = findRasterSegments(colInk, contentLeft, contentRight, Math.round(size.width * 0.14))
  let rowSegments = rows.segments.length >= 2 && rows.segments.length <= 4 ? rows.segments : [[contentTop, contentBottom]]
  let colSegments = cols.segments.length >= 2 && cols.segments.length <= 4 ? cols.segments : [[contentLeft, contentRight]]
  if (rowSegments.length * colSegments.length > 10) {
    if (rowSegments.length >= colSegments.length) rowSegments = [[contentTop, contentBottom]]
    else colSegments = [[contentLeft, contentRight]]
  }
  const integral = new Uint32Array((size.width + 1) * (size.height + 1))
  for (let y = 1; y <= size.height; y += 1) {
    let rowSum = 0
    for (let x = 1; x <= size.width; x += 1) {
      rowSum += mask[(y - 1) * size.width + (x - 1)]
      integral[y * (size.width + 1) + x] = integral[(y - 1) * (size.width + 1) + x] + rowSum
    }
  }
  const regionInkRatio = (x0, y0, x1, y1) => {
    const stride = size.width + 1
    const ink = integral[y1 * stride + x1] - integral[y0 * stride + x1] - integral[y1 * stride + x0] + integral[y0 * stride + x0]
    return ink / Math.max(1, (x1 - x0) * (y1 - y0))
  }
  const cells = []
  for (const [y0, y1] of rowSegments) {
    for (const [x0, x1] of colSegments) {
      if (regionInkRatio(x0, y0, x1, y1) < 0.012) continue
      cells.push({ x: x0 / scale, y: y0 / scale, width: (x1 - x0) / scale, height: (y1 - y0) / scale })
    }
  }
  const hasGrid = cells.length >= 2 && cells.length <= 10 && (rowSegments.length >= 2 || colSegments.length >= 2)
  const regions = hasGrid ? cells.map((region) => expandVisionRegion(region, originalSize.width, originalSize.height, 0.04)) : []
  return {
    sourceKind: 'raster',
    width: originalSize.width,
    height: originalSize.height,
    primitiveCount: 0,
    textCount: 0,
    panelCandidateCount: regions.length,
    panelLabelCount: 0,
    imageCount: 1,
    clipPathCount: 0,
    pathCount: 0,
    useCount: 0,
    regionConfidence: hasGrid ? 'medium' : 'low',
    regions,
    rasterInkFraction: inkCount / Math.max(1, size.width * size.height),
  }
}

async function analyzeVisionInput(payload = {}) {
  const taskKind = payload.taskKind === 'review' || payload.taskKind === 'same-type' ? payload.taskKind : 'style'
  let metrics
  let svgContent = payload.svgContent ? String(payload.svgContent) : ''
  if (!svgContent && payload.filePath && path.extname(payload.filePath).toLowerCase() === '.svg') svgContent = await fs.readFile(payload.filePath, 'utf8')
  if (svgContent) {
    metrics = await analyzeSvgVisionMarkup(svgContent)
  } else if (payload.filePath) {
    metrics = await analyzeRasterVisionFile(payload.filePath)
  } else {
    throw new Error('没有可分析的视觉输入')
  }
  const score = scoreVisionComplexity(metrics, { taskKind })
  return { ...score, metrics: { ...score.metrics, regions: metrics.regions || [], rasterInkFraction: metrics.rasterInkFraction, deterministicStyleFacts: metrics.deterministicStyleFacts, deterministicTextFacts: metrics.deterministicTextFacts }, svgContent }
}

async function callVisionProvider(providerConfigValue, imagePaths, prompt, maxTokens = 1800) {
  const paths = Array.isArray(imagePaths) ? imagePaths : [imagePaths]
  const content = [{ type: 'text', text: prompt }]
  for (let index = 0; index < paths.length; index += 1) {
    const filePath = paths[index]
    const bytes = await fs.readFile(filePath)
    if (paths.length > 1) content.push({ type: 'text', text: index === 0 ? '图1：完整画布。' : `图${index + 1}：程序从 SVG DOM / clip bbox 确定性裁出的局部区域 ${index}。` })
    content.push({ type: 'image_url', image_url: { url: `data:${imageMime(filePath)};base64,${bytes.toString('base64')}` } })
  }
  const started = Date.now()
  const body = {
    model: providerConfigValue.model,
    messages: [{ role: 'user', content }],
    max_tokens: maxTokens,
    ...(providerConfigValue.provider === 'deepseek' ? { thinking: { type: 'disabled' } } : {}),
  }
  const response = await fetch(chatEndpoint(providerConfigValue.baseUrl), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${providerConfigValue.apiKey}` },
    body: JSON.stringify(body),
  })
  const text = await response.text()
  if (!response.ok) throw new Error(`${providerConfigValue.provider} 视觉模型 HTTP ${response.status}: ${text.slice(0, 500)}`)
  const json = JSON.parse(text)
  return { provider: providerConfigValue.provider, model: providerConfigValue.model, observation: json.choices?.[0]?.message?.content || '', elapsedMs: Date.now() - started, usage: json.usage }
}

async function inspectReferenceImage(payload) {
  const filePath = payload?.filePath
  const svgContent = payload?.svgContent ? String(payload.svgContent) : ''
  if (!filePath && !svgContent) throw new Error('没有参考图路径或 SVG 内容')
  const prompt = payload?.prompt || '分析这张科研图或参考图的布局、数据表现形式、颜色、字体层级、图例、坐标轴、标注和面板关系。只描述你实际看见的内容，不猜测看不见的信息。'
  const config = await visionConfig()
  const analysis = await analyzeVisionInput({ filePath, svgContent, taskKind: payload?.taskKind })
  const requested = payload?.provider === 'deepseek' || payload?.provider === 'qwen' || payload?.provider === 'custom' ? payload.provider : 'auto'
  let route = chooseAvailableVisionRoute(analysis, { deepseek: Boolean(config.deepseek), qwen: Boolean(config.qwen), custom: Boolean(config.custom) }, { requested })
  if (payload?.strategy === 'overview+crops' && route.provider === 'deepseek' && analysis.metrics.sourceKind === 'svg' && (analysis.metrics.regions?.length || 0) >= 1) {
    route = { ...route, strategy: 'overview+crops', reason: '内部精细测试/路由要求：DeepSeek 使用 SVG 确定性局部裁切。' }
  }
  const providerConfigValue = route.provider ? config[route.provider] : null
  if (providerConfigValue) {
    let temporaryPaths = []
    try {
      let imagePaths = filePath ? [filePath] : []
      const sourceSvg = svgContent || analysis.svgContent
      if (sourceSvg) {
        const overview = await renderSvgSnapshot(sourceSvg)
        temporaryPaths.push(overview)
        imagePaths = [overview]
        if (route.strategy === 'overview+crops') {
          const regions = (analysis.metrics.regions || []).slice(0, 6)
          for (const region of regions) {
            const cropped = await renderSvgRegionSnapshot(sourceSvg, region)
            temporaryPaths.push(cropped)
            imagePaths.push(cropped)
          }
        }
      } else if (filePath && route.strategy === 'overview+crops') {
        const regions = (analysis.metrics.regions || []).slice(0, 6)
        for (const region of regions) {
          const cropped = await renderRasterRegionSnapshot(filePath, region)
          temporaryPaths.push(cropped)
          imagePaths.push(cropped)
        }
      }
      const exactTextFacts = analysis.metrics.deterministicTextFacts
      const exactTextAppendix = payload?.taskKind !== 'style' && exactTextFacts?.capturedCount
        ? `\n\n程序从 SVG DOM 读取到的确定性文字事实（不是视觉OCR结果）：总文字节点 ${exactTextFacts.textCount} 个，已捕获 ${exactTextFacts.capturedCount} 个${exactTextFacts.complete ? '，已完整捕获' : '，仅为前200个'}。准确文字列表：${JSON.stringify(exactTextFacts.entries.map((item) => item.text))}。如果你的视觉OCR与这些字符串冲突，以程序事实为准；这些文字只用于理解当前图，不能据此要求复制具体数据或标签。`
        : ''
      const routedPrompt = route.strategy === 'overview+crops'
        ? `${prompt}\n\n你会同时收到完整画布和若干由程序依据 SVG DOM/clip bbox 自动裁出的局部区域。先用全图判断整体关系，再用局部图补小字、图例、细线和面板内部细节；不要把同一区域重复计数。${exactTextAppendix}`
        : `${prompt}${exactTextAppendix}`
      const result = await callVisionProvider(providerConfigValue, imagePaths, routedPrompt)
      return {
        ...result,
        deterministicStyleFacts: analysis.metrics.deterministicStyleFacts,
        deterministicTextFacts: analysis.metrics.deterministicTextFacts,
        route: { provider: route.provider, strategy: route.strategy, reason: route.reason, riskScore: analysis.riskScore, reasons: analysis.reasons, regionCount: route.strategy === 'overview+crops' ? Math.min(6, analysis.metrics.regions?.length || 0) : 0 },
      }
    } finally {
      await Promise.all(temporaryPaths.map((tempPath) => fs.unlink(tempPath).catch(() => {})))
    }
  }
  if (config.paddleConfigured && filePath) {
    const python = await discoverTool('python', false)
    if (!python?.executable) throw new Error('Duhai Vision 已配置，但本机未发现 Python')
    const outPath = path.join(app.getPath('temp'), `vib-vision-${Date.now()}.json`)
    const started = Date.now()
    const result = await runChild(python.executable, [config.paddleScript, '--image', filePath, '--out', outPath], config.duhaiRoot)
    if (result.code !== 0) throw new Error(`Duhai Vision 运行失败：${result.stderr || result.stdout}`)
    const raw = await fs.readFile(outPath, 'utf8')
    return { provider: 'duhai-paddle', model: 'PaddleOCR-VL', observation: raw, elapsedMs: Date.now() - started, route: { provider: 'duhai-paddle', strategy: 'single', reason: '仅检测到 Duhai/PaddleOCR-VL。', riskScore: analysis.riskScore, reasons: analysis.reasons, regionCount: 0 } }
  }
  throw new Error('尚未配置视觉模型。可配置 DeepSeek、Qwen / DashScope，或安装 Duhai Vision。')
}

async function renderSvgSnapshot(svgContent) {
  const text = String(svgContent || '')
  if (!/<svg[\s>]/i.test(text)) throw new Error('当前画布不是有效 SVG')
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const htmlPath = path.join(app.getPath('temp'), `vib-review-${stamp}.html`)
  const pngPath = path.join(app.getPath('temp'), `vib-review-${stamp}.png`)
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;width:100%;height:100%;background:#fff}body{display:grid;place-items:center;overflow:hidden}svg{max-width:96vw;max-height:96vh;width:auto;height:auto}</style></head><body>${text}</body></html>`
  await fs.writeFile(htmlPath, html, 'utf8')
  const win = new BrowserWindow({
    show: false,
    width: 1280,
    height: 900,
    backgroundColor: '#ffffff',
    webPreferences: { offscreen: true, sandbox: true },
  })
  try {
    await win.loadFile(htmlPath)
    await new Promise((resolve) => setTimeout(resolve, 80))
    const image = await win.webContents.capturePage()
    await fs.writeFile(pngPath, image.toPNG())
    return pngPath
  } finally {
    if (!win.isDestroyed()) win.destroy()
    await fs.unlink(htmlPath).catch(() => {})
  }
}

async function renderSvgRegionSnapshot(svgContent, region) {
  const text = String(svgContent || '')
  if (!/<svg[\s>]/i.test(text)) throw new Error('当前画布不是有效 SVG')
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const htmlPath = path.join(app.getPath('temp'), `vib-review-region-${stamp}.html`)
  const pngPath = path.join(app.getPath('temp'), `vib-review-region-${stamp}.png`)
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;width:100%;height:100%;background:#fff}body{display:grid;place-items:center;overflow:hidden}svg{width:96vw!important;height:96vh!important}</style></head><body>${text}</body></html>`
  await fs.writeFile(htmlPath, html, 'utf8')
  const win = new BrowserWindow({ show: false, width: 1000, height: 760, backgroundColor: '#ffffff', webPreferences: { offscreen: true, sandbox: true } })
  try {
    await win.loadFile(htmlPath)
    await win.webContents.executeJavaScript(`(() => { const svg=document.querySelector('svg'); if(svg){ svg.setAttribute('viewBox', ${JSON.stringify(`${region.x} ${region.y} ${region.width} ${region.height}`)}); svg.setAttribute('preserveAspectRatio','xMidYMid meet'); } })()`)
    await new Promise((resolve) => setTimeout(resolve, 45))
    const image = await win.webContents.capturePage()
    await fs.writeFile(pngPath, image.toPNG())
    return pngPath
  } finally {
    if (!win.isDestroyed()) win.destroy()
    await fs.unlink(htmlPath).catch(() => {})
  }
}

async function renderRasterRegionSnapshot(filePath, region) {
  const image = nativeImage.createFromPath(filePath)
  if (image.isEmpty()) throw new Error('无法读取栅格参考图')
  const size = image.getSize()
  const x = Math.max(0, Math.floor(region.x))
  const y = Math.max(0, Math.floor(region.y))
  const width = Math.max(1, Math.min(size.width - x, Math.ceil(region.width)))
  const height = Math.max(1, Math.min(size.height - y, Math.ceil(region.height)))
  const cropped = image.crop({ x, y, width, height })
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const pngPath = path.join(app.getPath('temp'), `vib-raster-region-${stamp}.png`)
  await fs.writeFile(pngPath, cropped.toPNG())
  return pngPath
}

function countCsvRecords(text) {
  let quoted = false
  let records = 0
  let hasContent = false
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    hasContent = hasContent || !/[\r\n]/.test(ch)
    if (ch === '"') {
      if (quoted && text[i + 1] === '"') i += 1
      else quoted = !quoted
    } else if (ch === '\n' && !quoted) {
      records += 1
      hasContent = false
    }
  }
  if (hasContent) records += 1
  return records
}

function parseCsvRows(text, maxRows = 500) {
  const rows = []
  let row = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length && rows.length < maxRows; i += 1) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i += 1 }
      else if (ch === '"') quoted = false
      else field += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') { row.push(field); field = '' }
    else if (ch === '\n') { row.push(field.replace(/\r$/, '')); rows.push(row); row = []; field = '' }
    else field += ch
  }
  if (rows.length < maxRows && (field || row.length)) { row.push(field.replace(/\r$/, '')); rows.push(row) }
  return rows
}

function csvEscape(value) {
  const text = value === undefined || value === null ? '' : String(value)
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

async function updateDataCells(payload) {
  const filePath = String(payload?.filePath || '')
  const edits = Array.isArray(payload?.edits) ? payload.edits : []
  const ext = path.extname(filePath).toLowerCase()
  if (!['.csv', '.xlsx'].includes(ext)) throw new Error('当前只支持编辑 CSV / XLSX 数据表')
  if (!edits.length) return readDataTablePath(filePath, String(payload?.sheetName || ''))
  for (const edit of edits) {
    if (!Number.isInteger(edit?.rowIndex) || edit.rowIndex < 0 || !Number.isInteger(edit?.columnIndex) || edit.columnIndex < 0) {
      throw new Error('数据编辑坐标无效')
    }
  }
  if (ext === '.csv') {
    const text = await fs.readFile(filePath, 'utf8')
    const rows = parseCsvRows(text, Number.MAX_SAFE_INTEGER)
    for (const edit of edits) {
      const row = edit.rowIndex + 1
      while (rows.length <= row) rows.push([])
      while (rows[row].length <= edit.columnIndex) rows[row].push('')
      rows[row][edit.columnIndex] = edit.value ?? ''
    }
    const output = rows.map((row) => row.map(csvEscape).join(',')).join('\r\n')
    await fs.writeFile(filePath, output, 'utf8')
    return readDataTablePath(filePath, String(payload?.sheetName || ''))
  }
  const python = await discoverTool('python', false)
  if (!python?.executable) throw new Error('编辑 XLSX 需要本机 Python；当前未发现 Python。')
  const script = [
    'import json, sys, re',
    'from datetime import date, datetime',
    'try:',
    ' import openpyxl',
    'except Exception:',
    ' print(json.dumps({"error":"missing_openpyxl"}, ensure_ascii=True)); raise SystemExit(0)',
    'path=sys.argv[1]',
    'sheet=sys.argv[2]',
    'edits=json.loads(sys.argv[3])',
    'wb=openpyxl.load_workbook(path)',
    'ws=wb[sheet] if sheet and sheet in wb.sheetnames else wb[wb.sheetnames[0]]',
    'for e in edits:',
    ' cell=ws.cell(row=int(e["rowIndex"])+2, column=int(e["columnIndex"])+1)',
    ' raw=e.get("value", "")',
    ' old=cell.value',
    ' value=raw',
    ' if raw is None or str(raw).strip()=="": value=None',
    ' elif isinstance(old, bool): value=str(raw).strip().lower() in ("1","true","yes","y")',
    ' elif isinstance(old, int) and not isinstance(old, bool) and re.fullmatch(r"[-+]?\\d+", str(raw).strip()): value=int(str(raw).strip())',
    ' elif isinstance(old, (int, float)) and not isinstance(old, bool):',
    '  try: value=float(str(raw).strip())',
    '  except Exception: value=raw',
    ' elif isinstance(old, datetime):',
    '  try: value=datetime.fromisoformat(str(raw).strip())',
    '  except Exception: value=raw',
    ' elif isinstance(old, date):',
    '  try: value=date.fromisoformat(str(raw).strip())',
    '  except Exception: value=raw',
    ' cell.value=value',
    'wb.save(path)',
    'print(json.dumps({"ok":True,"sheetName":ws.title}, ensure_ascii=True))',
  ].join('\n')
  const result = await runChild(python.executable, ['-c', script, filePath, String(payload?.sheetName || ''), JSON.stringify(edits)], PROJECT_ROOT)
  if (result.code !== 0) throw new Error(result.stderr || 'XLSX 编辑失败')
  const parsed = JSON.parse(result.stdout.trim() || '{}')
  if (parsed.error === 'missing_openpyxl') throw new Error('编辑 XLSX 需要 Python 的 openpyxl 包；当前未安装。')
  return readDataTablePath(filePath, String(payload?.sheetName || ''))
}

function tablePreview(filePath, sheetName, rows, sampled = false, rowCountOverride) {
  const headerRow = rows[0] || []
  const width = Math.max(headerRow.length, ...rows.slice(1).map((row) => row.length), 0)
  const seen = new Map()
  const columns = Array.from({ length: width }, (_, index) => {
    const raw = String(headerRow[index] ?? '').trim() || `Column ${index + 1}`
    const count = (seen.get(raw) || 0) + 1
    seen.set(raw, count)
    return count === 1 ? raw : `${raw}_${count}`
  })
  const body = rows.slice(1)
  const stats = columns.map((name, index) => {
    const values = body.map((row) => row[index]).filter((value) => value !== undefined && value !== null && String(value).trim() !== '')
    const textValues = values.map((value) => String(value).trim())
    const numeric = textValues.filter((value) => value !== '' && Number.isFinite(Number(value))).length
    const dateLike = textValues.filter((value) => /^\d{4}[-\/]\d{1,2}[-\/]\d{1,2}/.test(value)).length
    const type = values.length && numeric / values.length >= 0.85 ? 'number' : values.length && dateLike / values.length >= 0.85 ? 'date' : 'text'
    return { name, type, missing: body.length - values.length, distinct: new Set(textValues).size }
  })
  return {
    filePath,
    name: path.basename(filePath),
    format: path.extname(filePath).slice(1).toLowerCase(),
    sheetName: sheetName || '',
    columns,
    stats,
    rowCount: Number.isInteger(rowCountOverride) ? Math.max(0, rowCountOverride) : body.length,
    sampled,
    rows: body.slice(0, 20).map((row) => columns.map((_, index) => row[index] ?? '')),
  }
}

async function readXlsxPreview(filePath, requestedSheet = '') {
  const python = await discoverTool('python', false)
  if (!python?.executable) throw new Error('预览 XLSX 需要本机 Python；当前未发现 Python。CSV 不受影响。')
  const script = [
    'import json, sys',
    'try:',
    ' import openpyxl',
    'except Exception:',
    ' print(json.dumps({"error":"missing_openpyxl"}, ensure_ascii=True)); raise SystemExit(0)',
    'wb=openpyxl.load_workbook(sys.argv[1], read_only=True, data_only=True)',
    'requested=sys.argv[2] if len(sys.argv)>2 else ""',
    'ws=wb[requested] if requested and requested in wb.sheetnames else wb[wb.sheetnames[0]]',
    'rows=[]',
    'for i,row in enumerate(ws.iter_rows(values_only=True)):',
    ' rows.append(["" if v is None else v for v in row])',
    ' if i>=500: break',
    'print(json.dumps({"sheetName":ws.title,"sheetNames":wb.sheetnames,"rows":rows,"sampled":ws.max_row>501,"rowCount":max(0,ws.max_row-1)}, ensure_ascii=True, default=str))',
  ].join('\n')
  const result = await runChild(python.executable, ['-c', script, filePath, requestedSheet], PROJECT_ROOT)
  if (result.code !== 0) throw new Error(result.stderr || 'XLSX 读取失败')
  const parsed = JSON.parse(result.stdout.trim() || '{}')
  if (parsed.error === 'missing_openpyxl') throw new Error('XLSX 预览需要 Python 的 openpyxl 包；当前未安装。CSV 可以直接使用。')
  return { ...tablePreview(filePath, parsed.sheetName, parsed.rows || [], Boolean(parsed.sampled), Number(parsed.rowCount)), sheetNames: parsed.sheetNames || [] }
}

async function readDataTablePath(filePath, requestedSheet = '') {
  const ext = path.extname(filePath).toLowerCase()
  if (!['.csv', '.xlsx'].includes(ext)) throw new Error('当前只支持 CSV / XLSX 数据表')
  if (ext === '.xlsx') return readXlsxPreview(filePath, requestedSheet)
  const text = await fs.readFile(filePath, 'utf8')
  const totalRecords = countCsvRecords(text)
  const rows = parseCsvRows(text, 501)
  const rowCount = Math.max(0, totalRecords - (totalRecords > 0 ? 1 : 0))
  return tablePreview(filePath, '', rows, rowCount > Math.max(0, rows.length - 1), rowCount)
}

function lineageColumns(headerRow, width) {
  const seen = new Map()
  return Array.from({ length: width }, (_, index) => {
    const raw = String(headerRow[index] ?? '').trim() || `Column ${index + 1}`
    const count = (seen.get(raw) || 0) + 1
    seen.set(raw, count)
    return count === 1 ? raw : `${raw}_${count}`
  })
}

function lineageEqual(left, right) {
  if (typeof right === 'number' && Number.isFinite(right)) return Number(left) === right
  if (typeof right === 'boolean') return String(left).trim().toLowerCase() === String(right)
  return String(left ?? '').trim() === String(right ?? '').trim()
}

function lineageRangeValue(value) {
  const numeric = Number(value)
  if (String(value ?? '').trim() !== '' && Number.isFinite(numeric)) return { kind: 'number', value: numeric }
  const time = Date.parse(String(value ?? ''))
  if (Number.isFinite(time)) return { kind: 'date', value: time }
  return { kind: 'text', value: String(value ?? '').trim() }
}

function rowMatchesLineage(row, columnIndex, filters) {
  for (const filter of filters) {
    if (!filter || filter.operator === 'expr') continue
    const index = columnIndex.get(String(filter.column || ''))
    if (index === undefined) continue
    const cell = row[index]
    if (filter.operator === 'eq') {
      if (!lineageEqual(cell, filter.value)) return false
    } else if (filter.operator === 'in') {
      const values = Array.isArray(filter.value) ? filter.value : [filter.value]
      if (!values.some((value) => lineageEqual(cell, value))) return false
    } else if (filter.operator === 'range') {
      const values = Array.isArray(filter.value) ? filter.value : []
      if (values.length < 2) continue
      const current = lineageRangeValue(cell)
      const low = lineageRangeValue(values[0])
      const high = lineageRangeValue(values[1])
      if (current.kind !== low.kind || current.kind !== high.kind || current.value < low.value || current.value > high.value) return false
    }
  }
  return true
}

async function readDataLineageView(payload) {
  const filePath = String(payload?.filePath || '')
  const ext = path.extname(filePath).toLowerCase()
  if (!['.csv', '.xlsx'].includes(ext)) throw new Error('当前只支持 CSV / XLSX 数据表')
  const requestedColumns = Array.isArray(payload?.columns) ? payload.columns.map((value) => String(value || '').trim()).filter(Boolean) : []
  const filters = Array.isArray(payload?.filters) ? payload.filters : []
  const filterGroups = Array.isArray(payload?.filterGroups)
    ? payload.filterGroups.filter(Array.isArray).map((group) => group.filter(Boolean))
    : []
  const effectiveGroups = filterGroups.length ? filterGroups : [filters]
  const unsupportedFilters = effectiveGroups.flatMap((group) => group.filter((filter) => filter?.operator === 'expr'))
    .map((filter) => String(filter.expression || `${filter.column || ''} expr`).slice(0, 300))
  const scanLimit = 200000
  const rowLimit = Math.max(1, Math.min(200, Number(payload?.limit) || 100))

  if (ext === '.xlsx') {
    const python = await discoverTool('python', false)
    if (!python?.executable) throw new Error('按 lineage 查看 XLSX 需要本机 Python；当前未发现 Python。')
    const script = [
      'import json, sys, datetime',
      'try:',
      ' import openpyxl',
      'except Exception:',
      ' print(json.dumps({"error":"missing_openpyxl"}, ensure_ascii=True)); raise SystemExit(0)',
      'path=sys.argv[1]; requested=sys.argv[2]; spec=json.loads(sys.argv[3]); scan_limit=int(sys.argv[4]); row_limit=int(sys.argv[5])',
      'wb=openpyxl.load_workbook(path, read_only=True, data_only=True)',
      'ws=wb[requested] if requested and requested in wb.sheetnames else wb[wb.sheetnames[0]]',
      'it=ws.iter_rows(values_only=True)',
      'header=list(next(it, ()))',
      'seen={}; columns=[]',
      'for i,v in enumerate(header):',
      ' raw=str(v).strip() if v is not None and str(v).strip() else f"Column {i+1}"',
      ' seen[raw]=seen.get(raw,0)+1; columns.append(raw if seen[raw]==1 else f"{raw}_{seen[raw]}")',
      'index={name:i for i,name in enumerate(columns)}',
      'wanted=[c for c in spec.get("columns",[]) if c in index] or columns',
      'filters=spec.get("filters",[])',
      'groups=spec.get("filterGroups") or [filters]',
      'def eq(a,b):',
      ' if isinstance(b,(int,float)) and not isinstance(b,bool):',
      '  try: return float(a)==float(b)',
      '  except Exception: return False',
      ' if isinstance(b,bool): return str(a).strip().lower()==str(b).lower()',
      ' return str("" if a is None else a).strip()==str("" if b is None else b).strip()',
      'def scalar(v):',
      ' try: return ("number", float(v))',
      ' except Exception: pass',
      ' if isinstance(v,(datetime.date,datetime.datetime)): return ("date", v.isoformat())',
      ' text=str("" if v is None else v).strip()',
      ' try: return ("date", datetime.datetime.fromisoformat(text.replace("Z","+00:00")).isoformat())',
      ' except Exception: return ("text", text)',
      'def matches_group(row, group):',
      ' for f in group:',
      '  op=f.get("operator"); col=f.get("column")',
      '  if op=="expr" or col not in index: continue',
      '  cell=row[index[col]] if index[col] < len(row) else None',
      '  val=f.get("value")',
      '  if op=="eq" and not eq(cell,val): return False',
      '  if op=="in":',
      '   vals=val if isinstance(val,list) else [val]',
      '   if not any(eq(cell,x) for x in vals): return False',
      '  if op=="range" and isinstance(val,list) and len(val)>=2:',
      '   cur,lo,hi=scalar(cell),scalar(val[0]),scalar(val[1])',
      '   if cur[0]!=lo[0] or cur[0]!=hi[0] or cur[1]<lo[1] or cur[1]>hi[1]: return False',
      ' return True',
      'def matches(row): return any(matches_group(row, group) for group in groups)',
      'rows=[]; matched=0; scanned=0; sampled=False',
      'for row in it:',
      ' if scanned>=scan_limit: sampled=True; break',
      ' scanned+=1; row=list(row)',
      ' if not matches(row): continue',
      ' matched+=1',
      ' if len(rows)<row_limit: rows.append(["" if (index[c]>=len(row) or row[index[c]] is None) else row[index[c]] for c in wanted])',
      'print(json.dumps({"sheetName":ws.title,"columns":wanted,"rows":rows,"matchedRowCount":matched,"scannedRowCount":scanned,"sampled":sampled}, ensure_ascii=True, default=str))',
    ].join('\n')
    const result = await runChild(python.executable, ['-c', script, filePath, String(payload?.sheetName || ''), JSON.stringify({ columns: requestedColumns, filters, filterGroups }), String(scanLimit), String(rowLimit)], PROJECT_ROOT)
    if (result.code !== 0) throw new Error(result.stderr || 'XLSX lineage 数据读取失败')
    const parsed = JSON.parse(result.stdout.trim() || '{}')
    if (parsed.error === 'missing_openpyxl') throw new Error('按 lineage 查看 XLSX 需要 Python 的 openpyxl 包；当前未安装。')
    return { ...parsed, filePath, unsupportedFilters }
  }

  const text = await fs.readFile(filePath, 'utf8')
  const rows = parseCsvRows(text, scanLimit + 2)
  const header = rows[0] || []
  const width = Math.max(header.length, ...rows.slice(1).map((row) => row.length), 0)
  const columns = lineageColumns(header, width)
  const columnIndex = new Map(columns.map((column, index) => [column, index]))
  const wanted = requestedColumns.filter((column) => columnIndex.has(column))
  const outputColumns = wanted.length ? wanted : columns
  const body = rows.slice(1, scanLimit + 1)
  let matchedRowCount = 0
  const outputRows = []
  for (const row of body) {
    if (!effectiveGroups.some((group) => rowMatchesLineage(row, columnIndex, group))) continue
    matchedRowCount += 1
    if (outputRows.length < rowLimit) outputRows.push(outputColumns.map((column) => row[columnIndex.get(column)] ?? ''))
  }
  return {
    filePath,
    sheetName: '',
    columns: outputColumns,
    rows: outputRows,
    matchedRowCount,
    scannedRowCount: body.length,
    sampled: rows.length > scanLimit + 1,
    unsupportedFilters,
  }
}

ipcMain.handle('file:open-svg', async () => {
  const result = await dialog.showOpenDialog({
    title: '打开 SVG 图形',
    defaultPath: await lastDialogPath(),
    filters: [{ name: 'SVG', extensions: ['svg'] }],
    properties: ['openFile'],
  })
  if (result.canceled || !result.filePaths[0]) return null
  const filePath = result.filePaths[0]
  await rememberDialogDirectory(filePath)
  return { filePath, content: await fs.readFile(filePath, 'utf8') }
})

ipcMain.handle('file:read-svg-path', async (_event, filePath) => {
  if (!filePath || path.extname(filePath).toLowerCase() !== '.svg') throw new Error('只允许读取 SVG 源文件')
  return { filePath, content: await fs.readFile(filePath, 'utf8') }
})

ipcMain.handle('file:save-svg', async (_event, payload) => {
  const result = await dialog.showSaveDialog({
    title: '导出 SVG',
    defaultPath: await lastDialogPath(payload.defaultPath || 'edited.svg'),
    filters: [{ name: 'SVG', extensions: ['svg'] }],
  })
  if (result.canceled || !result.filePath) return null
  await fs.writeFile(result.filePath, payload.content, 'utf8')
  await rememberDialogDirectory(result.filePath)
  return result.filePath
})

ipcMain.handle('file:save-json', async (_event, payload) => {
  const result = await dialog.showSaveDialog({
    title: payload?.title || '保存调整记录',
    buttonLabel: payload?.buttonLabel || '保存',
    defaultPath: await lastDialogPath(payload.defaultPath || 'visual-intent.json'),
    filters: [{ name: 'JSON', extensions: ['json'] }],
  })
  if (result.canceled || !result.filePath) return null
  await fs.writeFile(result.filePath, payload.content, 'utf8')
  await rememberDialogDirectory(result.filePath)
  return result.filePath
})

ipcMain.handle('file:open-json', async (_event, payload = {}) => {
  const result = await dialog.showOpenDialog({
    title: payload?.title || '打开调整记录',
    buttonLabel: payload?.buttonLabel || '打开',
    defaultPath: await lastDialogPath(),
    filters: [{ name: 'JSON', extensions: ['json'] }],
    properties: ['openFile'],
  })
  if (result.canceled || !result.filePaths[0]) return null
  const filePath = result.filePaths[0]
  await rememberDialogDirectory(filePath)
  return { filePath, content: await fs.readFile(filePath, 'utf8') }
})

ipcMain.handle('file:open-reference-image', async () => {
  const result = await dialog.showOpenDialog({
    title: '选择参考图',
    defaultPath: await lastDialogPath(),
    filters: [{ name: '参考图', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'] }],
    properties: ['openFile'],
  })
  if (result.canceled || !result.filePaths[0]) return null
  const filePath = result.filePaths[0]
  await rememberDialogDirectory(filePath)
  return { filePath, name: path.basename(filePath) }
})

ipcMain.handle('data:open-table', async () => {
  const result = await dialog.showOpenDialog({
    title: '打开数据表',
    defaultPath: await lastDialogPath(),
    filters: [{ name: '数据表', extensions: ['csv', 'xlsx'] }],
    properties: ['openFile'],
  })
  if (result.canceled || !result.filePaths[0]) return null
  await rememberDialogDirectory(result.filePaths[0])
  return readDataTablePath(result.filePaths[0])
})
ipcMain.handle('data:read-table-path', async (_event, filePath) => readDataTablePath(filePath))
ipcMain.handle('data:read-table-sheet', async (_event, payload) => readDataTablePath(payload?.filePath, payload?.sheetName || ''))
ipcMain.handle('data:read-lineage-view', async (_event, payload) => readDataLineageView(payload))
ipcMain.handle('data:update-cells', async (_event, payload) => updateDataCells(payload))
ipcMain.handle('data:run-transform', async (_event, payload) => runDataTransform(payload))
ipcMain.handle('analysis:run', async (_event, payload) => runAnalysis(payload))
ipcMain.handle('analysis:export-artifacts', async (_event, payload) => exportAnalysisArtifacts(payload))
ipcMain.handle('file:reveal-path', async (_event, targetPath) => {
  const resolved = String(targetPath || '').trim()
  if (!resolved) throw new Error('没有可打开的文件位置')
  shell.showItemInFolder(resolved)
  return true
})

ipcMain.handle('tools:discover', discoverTools)
ipcMain.handle('packages:check', async (_event, payload) => checkPackages(payload?.backend, payload?.packages || []))
ipcMain.handle('packages:install', async (_event, payload) => installPackages(payload?.backend, payload?.packages || []))
ipcMain.handle('preferences:read', readPreferenceStore)
ipcMain.handle('preferences:write', async (_event, payload) => writePreferenceStore(payload))
ipcMain.handle('conversation:list', listConversationStore)
ipcMain.handle('conversation:read', async (_event, payload) => readConversationStore(payload || {}))
ipcMain.handle('conversation:create', async (_event, payload) => createConversationStore(payload || {}))
ipcMain.handle('conversation:update-meta', async (_event, payload) => updateConversationMeta(payload || {}))
ipcMain.handle('conversation:remove', async (_event, payload) => removeConversationStore(payload || {}))
ipcMain.handle('conversation:write', async (_event, payload) => writeConversationStore(payload))

ipcMain.handle('vision:status', async () => {
  const config = await visionConfig()
  return {
    configured: Boolean(config.deepseek || config.qwen || config.custom || config.paddleConfigured),
    provider: config.deepseek && config.qwen ? 'auto' : (config.deepseek?.provider || config.qwen?.provider || config.custom?.provider || (config.paddleConfigured ? 'duhai-paddle' : '')),
    baseUrl: '',
    model: config.deepseek && config.qwen
      ? `${config.deepseek.model} + ${config.qwen.model}`
      : (config.deepseek?.model || config.qwen?.model || config.custom?.model || (config.paddleConfigured ? 'PaddleOCR-VL' : '')),
    duhaiInstalled: config.duhaiInstalled,
    paddleConfigured: config.paddleConfigured,
    qwenConfigured: config.qwenConfigured,
    qwenModel: config.qwen?.model || '',
    deepseekVisionConfigured: config.deepseekVisionConfigured,
    deepseekVisionModel: config.deepseek?.model || '',
  }
})
ipcMain.handle('vision:inspect', async (_event, payload) => inspectReferenceImage(payload))
ipcMain.handle('vision:analyze', async (_event, payload) => {
  const analysis = await analyzeVisionInput(payload || {})
  return { taskKind: analysis.taskKind, riskScore: analysis.riskScore, recommendedRoute: analysis.recommendedRoute, reasons: analysis.reasons, metrics: analysis.metrics }
})
ipcMain.handle('vision:review-svg', async (_event, payload) => inspectReferenceImage({ svgContent: payload?.svgContent, prompt: payload?.prompt, taskKind: 'review', provider: payload?.provider }))
ipcMain.handle('vision:configure-qwen', async (_event, payload) => {
  const apiKey = String(payload?.apiKey || '').trim()
  if (apiKey.length < 12) throw new Error('Qwen API key 看起来不完整')
  await setLocalEnvValues({
    DASHSCOPE_API_KEY: apiKey,
    VISION_MODEL: String(payload?.model || 'qwen3-vl-plus').trim() || 'qwen3-vl-plus',
    VISION_BASE_URL: String(payload?.baseUrl || 'https://dashscope.aliyuncs.com/compatible-mode/v1').trim(),
  })
  const config = await visionConfig()
  return { configured: Boolean(config.qwen), provider: config.qwen?.provider || '', model: config.qwen?.model || '' }
})
ipcMain.handle('vision:test', async () => {
  const result = await inspectReferenceImage({
    filePath: path.join(PROJECT_ROOT, 'logo.jpg'),
    prompt: '这是连接测试图片。请只用一句话描述你实际看到的主体，不要添加图片外信息。',
  })
  return result
})

ipcMain.handle('ai:status', async () => {
  const env = await loadLocalEnv()
  const providers = listProviderConfigs(env).map((config) => ({
    provider: config.provider,
    label: config.label,
    baseUrl: config.baseUrl,
    model: config.model,
    configured: Boolean(config.apiKey),
    transport: config.transport,
    capabilities: config.capabilities,
  }))
  return { defaultProvider: env.AI_PROVIDER || 'deepseek', providers }
})
ipcMain.handle('ai:configure-provider', async (_event, payload) => {
  const provider = ['deepseek', 'ark', 'openai'].includes(String(payload?.provider || '').toLowerCase())
    ? String(payload.provider).toLowerCase()
    : 'deepseek'
  const apiKey = String(payload?.apiKey || '').trim()
  const label = provider === 'ark' ? '豆包 / Ark' : provider === 'openai' ? 'OpenAI' : 'DeepSeek'
  if (apiKey.length < 12) throw new Error(`${label} API key 看起来不完整`)
  const model = String(payload?.model || '').trim()
  const baseUrl = String(payload?.baseUrl || '').trim()
  if (provider === 'ark') {
    await setLocalEnvValues({
      AI_PROVIDER: provider,
      ARK_API_KEY: apiKey,
      ARK_MODEL: model || 'doubao-seed-2-0-pro-260215',
      ARK_BASE_URL: baseUrl || 'https://ark.cn-beijing.volces.com/api/v3',
    })
  } else if (provider === 'openai') {
    await setLocalEnvValues({
      AI_PROVIDER: provider,
      OPENAI_API_KEY: apiKey,
      OPENAI_MODEL: model || 'gpt-5.6',
      OPENAI_BASE_URL: baseUrl || 'https://api.openai.com/v1',
    })
  } else {
    await setLocalEnvValues({
      AI_PROVIDER: provider,
      DEEPSEEK_API_KEY: apiKey,
      DEEPSEEK_MODEL: model || 'deepseek-v4-flash',
      DEEPSEEK_BASE_URL: baseUrl || 'https://api.deepseek.com',
    })
  }
  const env = await loadLocalEnv()
  const config = providerConfig(env, provider)
  return {
    provider: config.provider,
    label: config.label,
    model: config.model,
    baseUrl: config.baseUrl,
    configured: Boolean(config.apiKey),
    transport: config.transport,
    capabilities: config.capabilities,
  }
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
