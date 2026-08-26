const fs = require('node:fs/promises')
const path = require('node:path')
const crypto = require('node:crypto')

async function hashFile(filePath) {
  const buffer = await fs.readFile(filePath)
  return crypto.createHash('sha256').update(buffer).digest('hex')
}

function normalizeArtifactKind(kind) {
  return ['data', 'analysis', 'figure'].includes(String(kind)) ? String(kind) : 'analysis'
}

async function artifactRef(kind, filePath, extra = {}) {
  const stat = await fs.stat(filePath)
  if (!stat.isFile()) throw new Error(`artifact 不是文件：${filePath}`)
  const sha256 = await hashFile(filePath)
  const normalizedKind = normalizeArtifactKind(kind)
  return {
    id: `${normalizedKind}:${sha256.slice(0, 20)}`,
    kind: normalizedKind,
    sha256,
    name: path.basename(filePath),
    extension: path.extname(filePath).toLowerCase(),
    size: stat.size,
    ...extra,
  }
}

function uniqueArtifactRefs(refs) {
  const seen = new Set()
  return (refs || []).filter((ref) => {
    if (!ref?.id || seen.has(ref.id)) return false
    seen.add(ref.id)
    return true
  })
}

function safeRunFileStem(runId) {
  return String(runId || '')
    .replace(/^run:/, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120) || 'unknown-run'
}

function buildRunEdges(steps) {
  const producers = new Map()
  for (const step of steps) {
    for (const artifact of step.produces || []) {
      if (artifact?.id) producers.set(artifact.id, step.stepId || step.operation)
    }
  }
  const edges = []
  for (const step of steps) {
    for (const artifact of step.consumes || []) {
      const fromStep = producers.get(artifact?.id)
      if (!fromStep) continue
      edges.push({ artifactId: artifact.id, fromStep, toStep: step.stepId || step.operation })
    }
  }
  return edges
}

async function updateRunLedger(jobDir, manifest, manifestPath) {
  if (!manifest?.runId) return undefined
  const outcomeRoot = path.dirname(jobDir)
  const runsDir = path.join(outcomeRoot, '.runs')
  await fs.mkdir(runsDir, { recursive: true })
  const ledgerPath = path.join(runsDir, `${safeRunFileStem(manifest.runId)}.json`)
  let existing = null
  try {
    existing = JSON.parse(await fs.readFile(ledgerPath, 'utf8'))
  } catch {}
  const previousSteps = existing?.runId === manifest.runId && Array.isArray(existing.steps) ? existing.steps : []
  const step = {
    stepId: manifest.stepId || manifest.operation,
    operation: manifest.operation,
    recordedAt: manifest.createdAt,
    manifest: path.relative(outcomeRoot, manifestPath).replace(/\\/g, '/'),
    consumes: uniqueArtifactRefs(manifest.consumes),
    produces: uniqueArtifactRefs(manifest.produces),
    semanticContract: manifest.semanticContract,
    figureSpec: manifest.figureSpec,
    intentResolution: manifest.intentResolution,
    emitterId: manifest.emitterId,
    verification: manifest.verification,
    modelSpec: manifest.modelSpec,
  }
  const steps = [
    ...previousSteps.filter((item) => !(item?.stepId === step.stepId && item?.operation === step.operation)),
    step,
  ]
  const ledger = {
    version: 'vib-workflow-run/v0.1',
    runId: manifest.runId,
    createdAt: existing?.createdAt || manifest.createdAt,
    updatedAt: new Date().toISOString(),
    steps,
    edges: buildRunEdges(steps),
  }
  await fs.writeFile(ledgerPath, JSON.stringify(ledger, null, 2), 'utf8')
  return ledgerPath
}

async function writeArtifactManifest(jobDir, payload) {
  const manifest = {
    version: 'vib-artifact-graph/v0.1',
    createdAt: new Date().toISOString(),
    runId: payload?.executionContext?.runId ? String(payload.executionContext.runId) : undefined,
    stepId: payload?.executionContext?.stepId ? String(payload.executionContext.stepId) : undefined,
    operation: String(payload?.operation || 'unknown'),
    consumes: uniqueArtifactRefs(payload?.consumes),
    produces: uniqueArtifactRefs(payload?.produces),
    semanticContract: payload?.semanticContract || undefined,
    figureSpec: payload?.figureSpec || undefined,
    intentResolution: payload?.intentResolution || undefined,
    emitterId: payload?.emitterId || undefined,
    verification: payload?.verification || undefined,
    modelSpec: payload?.modelSpec || undefined,
  }
  const manifestPath = path.join(jobDir, 'artifact-manifest.json')
  await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2), 'utf8')
  const runLedgerPath = await updateRunLedger(jobDir, manifest, manifestPath)
  return { manifest, manifestPath, runLedgerPath }
}

module.exports = {
  artifactRef,
  uniqueArtifactRefs,
  writeArtifactManifest,
}
