const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron } = require('playwright')

function parseJson(raw) {
  const text = String(raw || '').trim()
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
  let candidate = fenced?.[1]?.trim() || text
  const first = candidate.indexOf('{')
  const last = candidate.lastIndexOf('}')
  if (first >= 0 && last > first) candidate = candidate.slice(first, last + 1)
  return JSON.parse(candidate)
}

const PROMPT = '只提取这张科研图的跨图型视觉风格，禁止输出或暗示面板数量、行列网格、具体图型名称、数据结构、变量名、基因/样本/地区名、坐标轴语义、显微图数量或面板内容。只返回合法JSON，不要Markdown：{"palette":["可见的主要离散颜色或色系"],"continuousScales":["连续色阶"],"fontFamily":"字体族或最接近的通用字体","fontHierarchy":"字号与字重层级","panelLabelStyle":"面板字母的位置/字号/字重风格，不得出现具体面板数量","axisAndTickStyle":"轴线刻度的通用视觉风格","lineAndPointStyle":"线/点/误差元素的通用粗细与克制程度，不得提具体图型","lineType":"主要数据线与参考线常见线型，如solid/dashed/dotted；看不清写空","lineWidth":"主要数据线常见视觉线宽，可给近似pt/px范围；看不清写空","pointSize":"主要点标记常见视觉尺寸；无点或看不清写空","errorbarStyle":"误差/置信区间元素的线型、粗细、方向与端帽风格；不存在写空","errorbarColor":"误差/置信区间常见颜色；不存在写空","capWidth":"误差棒端帽的相对长度或近似宽度；不存在写空","tickColor":"坐标轴刻度文字主色；看不清写空","tickSize":"坐标轴刻度文字近似字号或相对层级；看不清写空","gridStyle":"网格总体风格","gridMajorStyle":"主网格颜色、线型、粗细；无则写空","gridMinorStyle":"次网格颜色、线型、粗细；无则明确写none","borderAndBackground":"边框与背景","borderStyle":"绘图区/面板边框颜色、线型、粗细；无则写none","numericLabelFormat":"数值刻度常见格式，如整数/1位小数/2位小数/百分比/科学计数法；看不清写空","spacingAndWhitespace":"留白与间距节奏，不得写行列数量","margins":"画布四周与绘图区的相对边距风格或近似比例，不得推断具体面板结构","legendAndColorbarStyle":"图例/色条的通用组织方式，不得写具体内容标签","emphasisStyle":"强调方式","informationDensity":"整体信息密度与视觉节奏"}。如果某项看不清就写空字符串或空数组。'

function normalized(value) {
  return JSON.stringify(value || '').toLowerCase()
}

function rgbFromHex(hex) {
  const clean = String(hex || '').replace('#', '')
  if (!/^[0-9a-f]{6}$/i.test(clean)) return ''
  return `rgb(${parseInt(clean.slice(0, 2), 16)}, ${parseInt(clean.slice(2, 4), 16)}, ${parseInt(clean.slice(4, 6), 16)})`.toLowerCase()
}

function capture(source, pattern, fallback = '') {
  const match = source.match(pattern)
  return match?.[1] || fallback
}

function deriveGroundTruth(source, svgText) {
  const numericLabels = [...svgText.matchAll(/<text[^>]*>([-+]?\d+\.\d+)<\/text>/g)].map((match) => match[1])
  const decimalDigits = numericLabels.length ? Math.max(...numericLabels.map((value) => value.split('.')[1]?.length || 0)) : 0
  return {
    lineColor: capture(source, /geom_line\(color\s*=\s*["']([^"']+)/),
    lineWidth: capture(source, /geom_line\([^\n]*linewidth\s*=\s*([\d.]+)/),
    pointColor: capture(source, /geom_point\(color\s*=\s*["']([^"']+)/),
    pointSize: capture(source, /geom_point\([^\n]*size\s*=\s*([\d.]+)/),
    errorbarColor: capture(source, /geom_errorbar\([^\n]*color\s*=\s*["']([^"']+)/),
    capWidth: capture(source, /geom_errorbar\([^\n]*?(?:^|[, (])width\s*=\s*([\d.]+)/),
    referenceLineType: capture(source, /geom_[hv]line\([^\n]*linetype\s*=\s*["']([^"']+)/),
    referenceColor: capture(source, /geom_[hv]line\([^\n]*color\s*=\s*["']([^"']+)/),
    tickColor: capture(source, /axis\.text\s*=\s*element_text\(color\s*=\s*["']([^"']+)/),
    tickSize: capture(source, /axis\.text\s*=\s*element_text\([^\n]*size\s*=\s*([\d.]+)/),
    gridMajorColor: capture(source, /panel\.grid\.major\s*=\s*element_line\(color\s*=\s*["']([^"']+)/),
    gridMajorWidth: capture(source, /panel\.grid\.major\s*=\s*element_line\([^\n]*linewidth\s*=\s*([\d.]+)/),
    minorGridNone: /panel\.grid\.minor\s*=\s*element_blank\(\)/.test(source),
    borderColor: capture(source, /panel\.border\s*=\s*element_rect\([^\n]*color\s*=\s*["']([^"']+)/),
    borderWidth: capture(source, /panel\.border\s*=\s*element_rect\([^\n]*linewidth\s*=\s*([\d.]+)/),
    margins: capture(source, /plot\.margin\s*=\s*margin\(([^)]+)\)/).replace(/\s+/g, ''),
    numericDecimals: decimalDigits,
  }
}

function mostCommonRounded(values) {
  const counts = new Map()
  for (const raw of values) {
    const value = Number(raw)
    if (!Number.isFinite(value) || value <= 0) continue
    const rounded = Number(value.toFixed(2))
    counts.set(rounded, (counts.get(rounded) || 0) + 1)
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0] || [null, 0]
}

function deriveRenderedGeometryTruth(svgText) {
  const viewBox = svgText.match(/viewBox=['"]\s*([\d.+-]+)\s+([\d.+-]+)\s+([\d.+-]+)\s+([\d.+-]+)\s*['"]/i)
  const width = Number(viewBox?.[3]) || 1
  const height = Number(viewBox?.[4]) || 1
  const minDim = Math.max(1, Math.min(width, height))
  const circleRadii = [...svgText.matchAll(/<circle[^>]*\sr=['"]([\d.]+)['"]/gi)].map((match) => Number(match[1]))
  const horizontalSegments = []
  for (const match of svgText.matchAll(/<polyline[^>]*points=['"]([^'"]+)['"]/gi)) {
    const nums = String(match[1]).match(/[-+]?\d+(?:\.\d+)?/g)?.map(Number) || []
    if (nums.length !== 4 || !nums.every(Number.isFinite)) continue
    const [x1, y1, x2, y2] = nums
    const dx = Math.abs(x2 - x1)
    const dy = Math.abs(y2 - y1)
    if (dy <= 0.5 && dx > 0 && dx <= width * 0.12) horizontalSegments.push(dx)
  }
  const [circleRadius, circleCount] = mostCommonRounded(circleRadii)
  const [shortHorizontalLength, shortHorizontalCount] = mostCommonRounded(horizontalSegments)
  return {
    circleRadius,
    circleCount,
    circleRadiusPer1000: circleRadius ? Number((circleRadius / minDim * 1000).toFixed(2)) : null,
    shortHorizontalLength,
    shortHorizontalCount,
    shortHorizontalPer1000: shortHorizontalLength ? Number((shortHorizontalLength / minDim * 1000).toFixed(2)) : null,
  }
}

function includesColor(value, hex) {
  const text = normalized(value)
  const clean = String(hex || '').toLowerCase()
  return Boolean(clean) && (text.includes(clean) || text.includes(rgbFromHex(clean)) || (clean === '#3b64a5' && /blue|蓝/.test(text)) || (clean === '#8b0000' && /dark.?red|深红|暗红/.test(text)) || (clean === '#333333' && /dark.?gray|dark.?grey|深灰|黑/.test(text)) || (clean === '#eeeeee' && /light.?gray|light.?grey|浅灰|淡灰/.test(text)))
}

function approximateNumber(value, expected, tolerance = 0.25) {
  const text = normalized(value)
  const found = [...text.matchAll(/\d+(?:\.\d+)?/g)].map((match) => Number(match[0])).filter(Number.isFinite)
  return found.some((number) => Math.abs(number - Number(expected)) <= tolerance)
}

function scoreVision(data, truth) {
  const checks = {
    lineColor: includesColor([data.palette, data.lineAndPointStyle, data.lineType], truth.lineColor),
    lineWidth: approximateNumber(data.lineWidth || data.lineAndPointStyle, truth.lineWidth, 0.25),
    pointSize: approximateNumber(data.pointSize || data.lineAndPointStyle, truth.pointSize, 0.5),
    referenceDashed: new RegExp(truth.referenceLineType || 'dashed', 'i').test(normalized([data.lineType, data.axisAndTickStyle, data.gridStyle])),
    errorbarColor: includesColor([data.errorbarColor, data.errorbarStyle], truth.errorbarColor),
    capWidth: approximateNumber([data.capWidth, data.errorbarStyle], truth.capWidth, 0.08),
    tickColor: includesColor([data.tickColor, data.axisAndTickStyle], truth.tickColor),
    tickSize: approximateNumber([data.tickSize, data.axisAndTickStyle], truth.tickSize, 1.5),
    gridMajorColor: includesColor([data.gridMajorStyle, data.gridStyle], truth.gridMajorColor),
    minorGridNone: truth.minorGridNone ? /none|无|没有|blank/.test(normalized(data.gridMinorStyle)) : true,
    borderColor: includesColor([data.borderStyle, data.borderAndBackground], truth.borderColor),
    margins: truth.margins ? truth.margins.split(',').every((value) => normalized(data.margins).includes(value)) : true,
    numericDecimals: truth.numericDecimals ? new RegExp(`${truth.numericDecimals}\\s*(?:位|decimal)|${truth.numericDecimals} decimals|0\\.${'0'.repeat(truth.numericDecimals)}`, 'i').test(normalized(data.numericLabelFormat)) : true,
  }
  return { checks, score: Object.values(checks).filter(Boolean).length, total: Object.keys(checks).length }
}

function exactFactValues(facts, key) {
  return (facts?.[key] || []).map((item) => String(item.value || '').toLowerCase())
}

function scoreRenderedGeometry(facts, truth) {
  const values = (key) => (facts?.[key] || []).map((item) => ({ value: Number.parseFloat(String(item.value || '')), count: Number(item.count) || 0 }))
  const has = (key, expected, count, tolerance = 0.05) => values(key).some((item) => Number.isFinite(item.value) && Math.abs(item.value - Number(expected)) <= tolerance && item.count >= Math.min(2, Number(count) || 0))
  const checks = {
    circleRadius: truth.circleRadius === null ? true : has('circleRadii', truth.circleRadius, truth.circleCount),
    circleRadiusPer1000: truth.circleRadiusPer1000 === null ? true : has('circleRadiiPer1000', truth.circleRadiusPer1000, truth.circleCount, 0.12),
    shortHorizontalLength: truth.shortHorizontalLength === null ? true : has('horizontalSegmentLengths', truth.shortHorizontalLength, truth.shortHorizontalCount),
    shortHorizontalPer1000: truth.shortHorizontalPer1000 === null ? true : has('horizontalSegmentLengthsPer1000', truth.shortHorizontalPer1000, truth.shortHorizontalCount, 0.2),
    marginsNotFaked: facts?.contentBounds === null && facts?.outerWhitespace === null,
  }
  return { checks, score: Object.values(checks).filter(Boolean).length, total: Object.keys(checks).length }
}

function scoreHybrid(data, truth, facts) {
  const vision = scoreVision(data, truth)
  const checks = { ...vision.checks }
  const strokeColors = exactFactValues(facts, 'strokeColors')
  const textColors = exactFactValues(facts, 'textColors')
  const dashPatterns = exactFactValues(facts, 'dashPatterns')
  const fontSizes = exactFactValues(facts, 'fontSizes')
  const decimals = exactFactValues(facts, 'numericDecimalDigits')
  const hasExactColor = (values, hex) => values.includes(rgbFromHex(hex)) || values.includes(String(hex).toLowerCase())
  // These fields are objective SVG facts. Exact-fact evidence may rescue Vision misses,
  // but role-specific geometry such as cap width / margin remains Vision/source responsibility.
  checks.lineColor ||= hasExactColor(strokeColors, truth.lineColor)
  checks.referenceDashed ||= dashPatterns.some((value) => value !== 'none' && value !== '0px')
  checks.errorbarColor ||= hasExactColor(strokeColors, truth.errorbarColor)
  checks.tickColor ||= hasExactColor(textColors, truth.tickColor)
  checks.tickSize ||= fontSizes.some((value) => Math.abs(parseFloat(value) - Number(truth.tickSize)) <= 0.2)
  checks.gridMajorColor ||= hasExactColor(strokeColors, truth.gridMajorColor)
  checks.borderColor ||= hasExactColor(strokeColors, truth.borderColor)
  checks.numericDecimals ||= decimals.includes(String(truth.numericDecimals))
  return { checks, score: Object.values(checks).filter(Boolean).length, total: Object.keys(checks).length }
}

async function main() {
  const root = path.resolve(__dirname, '..')
  const referenceDir = path.join(root, 'outcome', '2026-08-22_07-09-46-814_event_study_coef_v2')
  const referencePath = path.join(referenceDir, 'event_study_coef_v2.svg')
  const sourcePath = path.join(referenceDir, 'figure.R')
  const referenceSvg = fs.readFileSync(referencePath, 'utf8')
  const truth = deriveGroundTruth(fs.readFileSync(sourcePath, 'utf8'), referenceSvg)
  const renderedGeometryTruth = deriveRenderedGeometryTruth(referenceSvg)
  const app = await electron.launch({ args: ['.'], cwd: root })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    const status = await page.evaluate(() => window.vib.visionStatus())
    const providers = ['deepseek', 'qwen'].filter((provider) => provider === 'deepseek' ? status.deepseekVisionConfigured : status.qwenConfigured)
    const results = []
    for (const provider of providers) {
      const result = await page.evaluate(({ referencePath, provider, prompt }) => window.vib.inspectReferenceImage({ filePath: referencePath, provider, taskKind: 'style', prompt }), { referencePath, provider, prompt: PROMPT })
      let data = null
      let parseError = null
      try { data = parseJson(result.observation) } catch (error) { parseError = String(error) }
      const visionOnly = data ? scoreVision(data, truth) : { score: 0, total: 13, checks: {} }
      const hybrid = data ? scoreHybrid(data, truth, result.deterministicStyleFacts) : { score: 0, total: 13, checks: {} }
      const renderedGeometry = scoreRenderedGeometry(result.deterministicStyleFacts, renderedGeometryTruth)
      results.push({ provider, model: result.model, elapsedMs: result.elapsedMs, usage: result.usage, data, parseError, visionOnly, hybrid, renderedGeometry, deterministicStyleFacts: result.deterministicStyleFacts })
      console.log(provider, `vision=${visionOnly.score}/${visionOnly.total}`, `hybrid=${hybrid.score}/${hybrid.total}`, `geometry=${renderedGeometry.score}/${renderedGeometry.total}`, `${result.elapsedMs}ms`)
    }
    const passed = results.length > 0 && results.every((item) => !item.parseError && item.data && item.hybrid.score >= item.visionOnly.score && item.hybrid.score >= 9 && item.renderedGeometry.score === item.renderedGeometry.total)
    console.log(JSON.stringify({ passed, truth, renderedGeometryTruth, status, results }, null, 2))
    if (!passed) process.exitCode = 1
  } finally {
    await app.close()
  }
}

main().catch((error) => { console.error(error); process.exit(1) })
