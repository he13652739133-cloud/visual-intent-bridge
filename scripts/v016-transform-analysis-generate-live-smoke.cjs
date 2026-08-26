const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { _electron: electron } = require('playwright')

async function main() {
  const root = path.resolve(__dirname, '..')
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vib-t-a-g-'))
  const sourcePath = path.join(tempDir, 'source.csv')
  fs.writeFileSync(sourcePath, 'id,value\n1,10\n2,20\n3,30\n', 'utf8')
  const runId = `run:tag-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`

  const app = await electron.launch({ args: ['.'], cwd: root })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')

    const transformCode = [
      'import csv, os',
      'src=os.environ["VIB_DATA_PATH"]',
      'out=os.environ["VIB_OUTPUT_DATA_PATH"]',
      'with open(src, newline="", encoding="utf-8") as f:',
      ' rows=list(csv.DictReader(f))',
      'for r in rows: r["value"] = str(float(r["value"]) * 2)',
      'with open(out,"w",newline="",encoding="utf-8") as f:',
      ' w=csv.DictWriter(f,fieldnames=["id","value"]); w.writeheader(); w.writerows(rows)',
    ].join('\n')
    const transformed = await page.evaluate(({ sourcePath, transformCode, runId }) => window.vib.runDataTransform({
      backend: 'python', dataPath: sourcePath, filename: 'transformed.csv', outputFormat: 'csv', code: transformCode,
      executionContext: { runId, stepId: 'transform-data' },
    }), { sourcePath, transformCode, runId })

    const analysisCode = [
      'import csv, json, os',
      'src=os.environ["VIB_DATA_PATH"]',
      'out_csv=os.environ["VIB_OUTPUT_CSV"]',
      'out_json=os.environ["VIB_OUTPUT_JSON"]',
      'with open(src,newline="",encoding="utf-8") as f: vals=[float(r["value"]) for r in csv.DictReader(f)]',
      'mean=sum(vals)/len(vals)',
      'with open(out_csv,"w",encoding="utf-8") as f: f.write("metric,value\\nmean,%s\\n" % mean)',
      'with open(out_json,"w",encoding="utf-8") as f: json.dump({"mean":mean},f)',
    ].join('\n')
    const analysis = await page.evaluate(({ dataPath, analysisCode, runId }) => window.vib.runAnalysis({
      backend: 'python', dataPath, analysisKind: 'descriptive', title: 'tag-analysis', code: analysisCode,
      executionContext: { runId, stepId: 'run-analysis' },
    }), { dataPath: transformed.outputPath, analysisCode, runId })

    const generationCode = [
      'import csv, html, os',
      'analysis_csv=os.environ["VIB_ANALYSIS_CSV"]',
      'out=os.environ["VIB_OUTPUT_PATH"]',
      'with open(analysis_csv,newline="",encoding="utf-8") as f: rows=list(csv.DictReader(f))',
      'value=rows[0]["value"]',
      'svg=f\'<svg xmlns="http://www.w3.org/2000/svg" width="320" height="160"><text x="20" y="80" font-size="20">mean={html.escape(value)}</text></svg>\'',
      'with open(out,"w",encoding="utf-8") as f: f.write(svg)',
    ].join('\n')
    const generated = await page.evaluate(({ generationCode, dataPath, artifacts, metaPath, runId }) => window.vib.runGeneratedFigure({
      backend: 'python', code: generationCode, filename: 'analysis-result.svg', dataPath,
      analysisArtifacts: artifacts, analysisMetaPath: metaPath,
      executionContext: { runId, stepId: 'figure-from-analysis' },
    }), { generationCode, dataPath: transformed.outputPath, artifacts: analysis.artifacts, metaPath: analysis.metaPath, runId })

    const meta = JSON.parse(fs.readFileSync(generated.metaPath, 'utf8'))
    const analysisCsv = generated.analysisArtifacts.find((artifact) => artifact.name === 'analysis-table.csv')
    const transformOutputId = transformed.outputArtifact?.id
    const analysisInputIds = new Set((analysis.artifactGraph?.consumes || []).map((artifact) => artifact.id))
    const analysisOutputIds = new Set((analysis.artifactGraph?.produces || []).filter((artifact) => artifact.kind === 'analysis').map((artifact) => artifact.id))
    const figureInputIds = new Set((generated.artifactGraph?.consumes || []).map((artifact) => artifact.id))
    const runLedger = generated.runLedgerPath && fs.existsSync(generated.runLedgerPath)
      ? JSON.parse(fs.readFileSync(generated.runLedgerPath, 'utf8'))
      : null
    const runSteps = new Set((runLedger?.steps || []).map((step) => step.stepId))
    const runEdges = runLedger?.edges || []
    const result = {
      transformedValuePresent: fs.readFileSync(transformed.outputPath, 'utf8').includes('1,20.0'),
      analysisUsedTransformedData: analysis.artifacts.some((artifact) => artifact.preview && artifact.preview.includes('mean,40')),
      generationUsedAnalysisArtifact: generated.content.includes('mean=40'),
      analysisBundledIntoFigureOutcome: Boolean(generated.analysisDir && analysisCsv && fs.existsSync(analysisCsv.path)),
      analysisMetaBundled: Boolean(generated.analysisDir && fs.existsSync(path.join(generated.analysisDir, 'analysis-meta.json'))),
      figureMetaTracksAnalysis: meta.analysis?.included === true && meta.analysis.artifacts.some((artifact) => artifact.name === 'analysis-table.csv'),
      dataBundledIntoFigureOutcome: Boolean(generated.dataPath && fs.existsSync(generated.dataPath)),
      transformArtifactFeedsAnalysis: Boolean(transformOutputId && analysisInputIds.has(transformOutputId)),
      transformArtifactAlsoFeedsFigure: Boolean(transformOutputId && figureInputIds.has(transformOutputId)),
      analysisArtifactsFeedFigure: analysisOutputIds.size > 0 && Array.from(analysisOutputIds).every((id) => figureInputIds.has(id)),
      artifactManifestPersisted: Boolean(transformed.manifestPath && analysis.manifestPath && generated.manifestPath
        && fs.existsSync(transformed.manifestPath) && fs.existsSync(analysis.manifestPath) && fs.existsSync(generated.manifestPath)),
      workflowRunIdentityStable: transformed.artifactGraph?.runId === runId && analysis.artifactGraph?.runId === runId && generated.artifactGraph?.runId === runId,
      runLedgerPersisted: Boolean(generated.runLedgerPath && fs.existsSync(generated.runLedgerPath) && runLedger?.runId === runId),
      runLedgerHasAllSteps: ['transform-data', 'run-analysis', 'figure-from-analysis'].every((stepId) => runSteps.has(stepId)),
      runLedgerConnectsTransformToAnalysis: Boolean(transformOutputId && runEdges.some((edge) => edge.artifactId === transformOutputId && edge.fromStep === 'transform-data' && edge.toStep === 'run-analysis')),
      runLedgerConnectsAnalysisToFigure: analysisOutputIds.size > 0 && Array.from(analysisOutputIds).every((id) => runEdges.some((edge) => edge.artifactId === id && edge.fromStep === 'run-analysis' && edge.toStep === 'figure-from-analysis')),
    }
    result.passed = Object.values(result).every(Boolean)
    console.log(JSON.stringify(result, null, 2))
    if (!result.passed) process.exitCode = 1
  } finally {
    await app.close()
    fs.rmSync(tempDir, { recursive: true, force: true })
  }
}

main().catch((error) => { console.error(error); process.exit(1) })
