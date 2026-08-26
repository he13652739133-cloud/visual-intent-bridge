'use strict'

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value))
}

function scoreVisionComplexity(input = {}, options = {}) {
  const taskKind = options.taskKind === 'review' || options.taskKind === 'same-type' ? options.taskKind : 'style'
  const metrics = {
    sourceKind: input.sourceKind === 'raster' ? 'raster' : 'svg',
    width: Number(input.width) || 0,
    height: Number(input.height) || 0,
    primitiveCount: Number(input.primitiveCount) || 0,
    textCount: Number(input.textCount) || 0,
    minTextPer1000: Number.isFinite(Number(input.minTextPer1000)) ? Number(input.minTextPer1000) : null,
    medianTextPer1000: Number.isFinite(Number(input.medianTextPer1000)) ? Number(input.medianTextPer1000) : null,
    smallTextFraction: clamp(Number(input.smallTextFraction) || 0, 0, 1),
    panelCandidateCount: Number(input.panelCandidateCount) || 0,
    panelLabelCount: Number(input.panelLabelCount) || 0,
    imageCount: Number(input.imageCount) || 0,
    clipPathCount: Number(input.clipPathCount) || 0,
    pathCount: Number(input.pathCount) || 0,
    useCount: Number(input.useCount) || 0,
    regionConfidence: input.regionConfidence === 'high' || input.regionConfidence === 'medium' ? input.regionConfidence : 'low',
    nativeTextComplete: Boolean(input.deterministicTextFacts?.complete) && Number(input.deterministicTextFacts?.capturedCount || 0) >= Number(input.textCount || 0),
    nativeTextCapturedCount: Number(input.deterministicTextFacts?.capturedCount) || 0,
  }

  let risk = 0
  const reasons = []
  const add = (points, code, detail) => {
    risk += points
    reasons.push({ code, points, detail })
  }

  if (metrics.sourceKind === 'raster') {
    add(12, 'raster-source', '栅格图缺少可直接利用的 SVG DOM / bbox 结构。')
    const pixels = metrics.width * metrics.height
    if (pixels >= 4_000_000 || Math.max(metrics.width, metrics.height) >= 2600) {
      add(22, 'large-raster', '高分辨率栅格科研图缩小后可能损失小字和细线。')
    } else if (pixels >= 1_500_000 || Math.max(metrics.width, metrics.height) >= 1700) {
      add(12, 'medium-raster', '栅格图尺寸较大，可能需要高分辨率复核。')
    }
    const aspect = Math.max(metrics.width, metrics.height) / Math.max(1, Math.min(metrics.width, metrics.height))
    if (aspect >= 2.5) add(10, 'extreme-aspect', '超宽/超高画布容易在整体缩放时压缩局部细节。')
  }

  const panelCount = Math.max(metrics.panelCandidateCount, metrics.panelLabelCount)
  if (metrics.sourceKind === 'raster' && taskKind === 'same-type' && panelCount >= 4) add(24, 'raster-structure-risk', '同图型结构迁移依赖栅格多面板结构，白缝分区只能作为候选，需高分辨率视觉确认。')
  if (panelCount >= 7) add(28, 'many-panels', `${panelCount} 个候选面板，整图一次观察容易稀释局部细节。`)
  else if (panelCount >= 5) add(22, 'multi-panel', `${panelCount} 个候选面板，建议分区复核。`)
  else if (panelCount >= 3) add(10, 'few-panels', `${panelCount} 个候选面板，可考虑局部裁切。`)

  if (metrics.minTextPer1000 !== null) {
    if (metrics.minTextPer1000 < 13) add(28, 'tiny-text', `最小文字归一字号 ${metrics.minTextPer1000.toFixed(1)}/1000，属于高风险小字。`)
    else if (metrics.minTextPer1000 < 18) add(16, 'small-text', `最小文字归一字号 ${metrics.minTextPer1000.toFixed(1)}/1000，可能需要局部放大。`)
  }

  if (metrics.smallTextFraction >= 0.4) add(18, 'dense-small-text', `${Math.round(metrics.smallTextFraction * 100)}% 文字属于小字号。`)
  else if (metrics.smallTextFraction >= 0.2) add(9, 'some-small-text', `${Math.round(metrics.smallTextFraction * 100)}% 文字属于小字号。`)

  if (metrics.textCount >= 120) add(14, 'very-text-dense', `${metrics.textCount} 个文字节点，标签密度很高。`)
  else if (metrics.textCount >= 60) add(7, 'text-dense', `${metrics.textCount} 个文字节点，存在较多标签。`)

  if (metrics.imageCount > 0 && metrics.primitiveCount >= 80) add(16, 'mixed-raster-vector', '同图混合位图/显微图与统计矢量元素。')
  else if (metrics.imageCount >= 2) add(10, 'multiple-images', `包含 ${metrics.imageCount} 个嵌入图像区域。`)
  else if (metrics.imageCount === 1 && metrics.primitiveCount < 24 && taskKind === 'review') add(22, 'image-dominant-review', '最终质检主要依赖单个栅格/显微图区域，缺少可由 SVG DOM 直接核验的内部细节。')

  if (metrics.primitiveCount >= 20_000) add(8, 'extreme-primitives', `${metrics.primitiveCount} 个 SVG 图元；整体风格可快速看，但局部点位不能只依赖整图视觉。`)
  else if (metrics.primitiveCount >= 4_000) add(4, 'many-primitives', `${metrics.primitiveCount} 个 SVG 图元。`)

  if (taskKind === 'review') add(8, 'precision-review', '最终视觉质检更看重小字、端帽、细线与局部一致性。')
  else if (taskKind === 'same-type') add(4, 'same-type-detail', '同图型迁移需要保留更多结构与标注细节。')

  const normalizedRisk = clamp(Math.round(risk), 0, 100)
  const hasUsefulRegions = metrics.panelCandidateCount >= 2
    && metrics.panelCandidateCount <= 10
    && (metrics.sourceKind === 'svg' ? metrics.regionConfidence !== 'low' : metrics.regionConfidence === 'high')
  const hasSmallTextRisk = reasons.some((item) => item.code === 'tiny-text' || item.code === 'dense-small-text' || item.code === 'small-text')
  const extremeTinyText = metrics.minTextPer1000 !== null && metrics.minTextPer1000 < 11
  const extremeLabelDensity = metrics.textCount >= 60 && metrics.smallTextFraction >= 0.65
  const multiPanelCropOpportunity = hasUsefulRegions && Math.max(metrics.panelCandidateCount, metrics.panelLabelCount) >= 3
  const exactTextCropRescue = metrics.sourceKind === 'svg' && metrics.nativeTextComplete && multiPanelCropOpportunity

  let recommendedRoute = 'deepseek'
  if (multiPanelCropOpportunity && normalizedRisk >= 10 && (normalizedRisk < 68 || exactTextCropRescue)) recommendedRoute = 'deepseek-crops'
  if (reasons.some((item) => item.code === 'raster-structure-risk')) recommendedRoute = 'qwen'
  else if (normalizedRisk >= 72 && !exactTextCropRescue) recommendedRoute = 'qwen'
  else if ((extremeTinyText || extremeLabelDensity) && hasSmallTextRisk && !hasUsefulRegions) recommendedRoute = 'qwen'
  else if (reasons.some((item) => item.code === 'image-dominant-review')) recommendedRoute = 'qwen'
  else if (normalizedRisk >= 58 && !hasUsefulRegions) recommendedRoute = 'qwen'

  return {
    taskKind,
    version: 'vib-vision-router/v0.1',
    riskScore: normalizedRisk,
    recommendedRoute,
    reasons: reasons.sort((a, b) => b.points - a.points),
    metrics,
    hasUsefulRegions,
  }
}

function chooseAvailableVisionRoute(score, availability = {}, options = {}) {
  const requested = options.requested || 'auto'
  const deepseek = Boolean(availability.deepseek)
  const qwen = Boolean(availability.qwen)
  const custom = Boolean(availability.custom)

  if (requested === 'deepseek') {
    if (!deepseek) throw new Error('DeepSeek Vision 未配置')
    return { provider: 'deepseek', strategy: 'single', reason: '用户明确指定 DeepSeek Vision。' }
  }
  if (requested === 'qwen') {
    if (!qwen) throw new Error('Qwen Vision 未配置')
    return { provider: 'qwen', strategy: 'single', reason: '用户明确指定 Qwen Vision。' }
  }
  if (requested === 'custom') {
    if (!custom) throw new Error('自定义视觉模型未配置')
    return { provider: 'custom', strategy: 'single', reason: '用户明确指定自定义视觉模型。' }
  }

  if (score.recommendedRoute === 'deepseek-crops' && deepseek) {
    return { provider: 'deepseek', strategy: 'overview+crops', reason: '复杂度中等且 SVG 有高置信度面板区域，优先用 DeepSeek 分区观察。' }
  }
  if (score.recommendedRoute === 'qwen' && qwen) {
    return { provider: 'qwen', strategy: 'single', reason: '小字/复杂混排风险较高，自动升级 Qwen 精细视觉。' }
  }
  if (deepseek) {
    return { provider: 'deepseek', strategy: 'single', reason: score.recommendedRoute === 'qwen' ? 'Qwen 未配置，降级使用 DeepSeek。' : '复杂度适合 DeepSeek 快速视觉。' }
  }
  if (qwen) return { provider: 'qwen', strategy: 'single', reason: 'DeepSeek Vision 未配置，使用 Qwen。' }
  if (custom) return { provider: 'custom', strategy: 'single', reason: '仅检测到自定义视觉模型。' }
  return { provider: null, strategy: 'none', reason: '没有已配置的视觉模型。' }
}

module.exports = {
  scoreVisionComplexity,
  chooseAvailableVisionRoute,
}
