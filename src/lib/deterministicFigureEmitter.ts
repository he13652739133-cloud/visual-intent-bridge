import type { FigureSpec } from './figureSpec'

export type DeterministicFigureEmission = {
  backend: 'python'
  filename: string
  title: string
  code: string
  emitterId: string
}

function resultTableInputEnv(spec: FigureSpec) {
  if (spec.source === 'analysis-artifact') return 'VIB_ANALYSIS_CSV'
  if (spec.source === 'current-data' || spec.source === 'synthetic') return 'VIB_DATA_PATH'
  return ''
}

function hasUnsupportedCustomization(text: string) {
  const compact = text.replace(/\s+/g, '').toLowerCase()
  return /(标题|title|颜色|配色|红色|蓝色|绿色|黑色|灰色|字体|字号|线宽|点大小|marker|风格|样式|参考图|图例|legend|网格|边框|透明|横轴|纵轴|x轴|y轴|轴标题|标签|只画|只保留|排除|不画|隐藏|截距|常数项|intercept|排序|按.*排序)/i.test(compact)
}

export function canUseDeterministicFigureEmitter(input: {
  spec?: FigureSpec
  userText?: string
  hasReferenceContext?: boolean
}) {
  const spec = input.spec
  if (!spec || spec.renderMode !== 'render-only' || spec.titlePolicy !== 'forbid') return false
  if (!['coefficient', 'forest', 'event-study', 'fixed-effect-trend', 'descriptive-summary'].includes(spec.kind)) return false
  if (!resultTableInputEnv(spec)) return false
  if (input.hasReferenceContext) return false
  if (input.userText && hasUnsupportedCustomization(input.userText)) return false
  if (spec.kind === 'forest' && (!spec.effectScale || !spec.referenceLine)) return false
  if (spec.kind === 'event-study' && !spec.referencePeriod) return false
  return true
}

function commonPythonPrelude(spec: FigureSpec) {
  const inputEnv = resultTableInputEnv(spec)
  if (!inputEnv) throw new Error('Deterministic emitter requires data or analysis artifact input')
  const requiredColumns = spec.requiredColumns || []
  return [
    '# VIB deterministic emitter v0.1',
    'import os',
    'import re',
    'import numpy as np',
    'import pandas as pd',
    'import matplotlib as mpl',
    "mpl.use('Agg')",
    "mpl.rcParams['svg.fonttype'] = 'none'",
    'import matplotlib.pyplot as plt',
    '',
    `input_path = os.environ['${inputEnv}']`,
    'df = pd.read_csv(input_path)',
    `required = ${JSON.stringify(requiredColumns)}`,
    'missing = [name for name in required if name not in df.columns]',
    "if missing: raise ValueError('Missing required result columns: ' + ', '.join(missing))",
    "df = df[required].copy() if required else df.copy()",
    '',
  ]
}

function emitHorizontalResultPlot(spec: FigureSpec, kind: 'coefficient' | 'forest') {
  const nullValue = spec.referenceLine?.value
  if (!Number.isFinite(nullValue)) throw new Error(`${kind} requires a finite reference line`)
  const ratio = spec.effectScale === 'ratio'
  const label = ratio ? 'Ratio estimate (95% CI)' : kind === 'coefficient' ? 'Coefficient estimate (95% CI)' : 'Effect estimate (95% CI)'
  const code = [
    ...commonPythonPrelude(spec),
    "df['term'] = df['term'].astype(str)",
    "for name in ['estimate', 'ci_low', 'ci_high']:",
    "    df[name] = pd.to_numeric(df[name], errors='coerce')",
    "if df[['estimate','ci_low','ci_high']].isna().any().any(): raise ValueError('Result table contains non-numeric estimate/CI values')",
    "if ((df['ci_low'] > df['estimate']) | (df['estimate'] > df['ci_high'])).any(): raise ValueError('CI bounds must contain estimate')",
    "df = df.reset_index(drop=True)",
    "y = np.arange(len(df))",
    "estimate = df['estimate'].to_numpy(dtype=float)",
    "ci_low = df['ci_low'].to_numpy(dtype=float)",
    "ci_high = df['ci_high'].to_numpy(dtype=float)",
    ratio ? "if (df[['estimate','ci_low','ci_high']] <= 0).any().any(): raise ValueError('Ratio-scale estimates and CI bounds must be > 0')" : '',
    "fig_height = max(3.2, min(12.0, 1.6 + 0.42 * len(df)))",
    "fig, ax = plt.subplots(figsize=(7.2, fig_height))",
    "ax.errorbar(estimate, y, xerr=[estimate-ci_low, ci_high-estimate], fmt='o', capsize=3, linewidth=1.2, markersize=5)",
    `ax.axvline(x=${nullValue}, linestyle='--', linewidth=1)`,
    "ax.set_yticks(y)",
    "ax.set_yticklabels(df['term'].tolist())",
    "ax.invert_yaxis()",
    ratio ? "ax.set_xscale('log')" : '',
    `ax.set_xlabel(${JSON.stringify(label)})`,
    "ax.grid(axis='x', linestyle=':', alpha=0.35)",
    "fig.tight_layout()",
    "fig.savefig(os.environ['VIB_OUTPUT_PATH'], format='svg', bbox_inches='tight')",
    "plt.close(fig)",
  ].filter(Boolean).join('\n')
  return {
    backend: 'python' as const,
    filename: kind === 'coefficient' ? 'coefficient.svg' : 'forest.svg',
    title: kind === 'coefficient' ? '系数图' : '森林图',
    code,
    emitterId: `vib-deterministic-${kind}/v0.1`,
  }
}

function emitDescriptiveSummary(spec: FigureSpec) {
  const code = [
    ...commonPythonPrelude(spec),
    "df['variable'] = df['variable'].astype(str)",
    "for name in ['n_valid', 'missing', 'mean', 'std', 'min', 'p25', 'p50', 'p75', 'max']:",
    "    df[name] = pd.to_numeric(df[name], errors='coerce')",
    "if df[['mean','std','min','p25','p50','p75','max']].isna().any().any(): raise ValueError('Descriptive result table contains non-numeric summary values')",
    "if (df['std'] < 0).any(): raise ValueError('Standard deviation must be non-negative')",
    "if ((df['min'] > df['p25']) | (df['p25'] > df['p50']) | (df['p50'] > df['p75']) | (df['p75'] > df['max'])).any(): raise ValueError('Descriptive quantiles must satisfy min <= p25 <= p50 <= p75 <= max')",
    "df = df.reset_index(drop=True)",
    "y = np.arange(len(df))",
    "mean_value = df['mean'].to_numpy(dtype=float)",
    "sd_value = df['std'].to_numpy(dtype=float)",
    "fig_height = max(3.2, min(12.0, 1.6 + 0.45 * len(df)))",
    "fig, ax = plt.subplots(figsize=(8.0, fig_height))",
    "ax.hlines(y, df['min'], df['max'], linewidth=1.0, alpha=0.45)",
    "ax.hlines(y, df['p25'], df['p75'], linewidth=5.0, alpha=0.5)",
    "ax.scatter(df['p50'], y, marker='|', s=120, linewidths=1.5, label='Median')",
    "ax.errorbar(mean_value, y, xerr=sd_value, fmt='o', capsize=3, linewidth=1.2, markersize=5, label='Mean ± SD')",
    "ax.set_yticks(y)",
    "ax.set_yticklabels(df['variable'].astype(str).tolist())",
    "ax.invert_yaxis()",
    "ax.set_xlabel('Value')",
    "ax.grid(axis='x', linestyle=':', alpha=0.3)",
    "ax.legend(frameon=False)",
    "fig.tight_layout()",
    "fig.savefig(os.environ['VIB_OUTPUT_PATH'], format='svg', bbox_inches='tight')",
    "plt.close(fig)",
  ].join('\n')
  return {
    backend: 'python' as const,
    filename: 'descriptive_summary.svg',
    title: '描述统计摘要图',
    code,
    emitterId: 'vib-deterministic-descriptive-summary/v0.1',
  }
}

function emitFixedEffectTrend(spec: FigureSpec) {
  const code = [
    ...commonPythonPrelude(spec),
    "df['term'] = df['term'].astype(str)",
    "for name in ['estimate', 'ci_low', 'ci_high']:",
    "    df[name] = pd.to_numeric(df[name], errors='coerce')",
    "if df[['estimate','ci_low','ci_high']].isna().any().any(): raise ValueError('Fixed-effect result table contains non-numeric estimate/CI values')",
    "if ((df['ci_low'] > df['estimate']) | (df['estimate'] > df['ci_high'])).any(): raise ValueError('CI bounds must contain estimate')",
    "rows = df[df['term'].str.match(r'^(?:year|年份|年度):', case=False, na=False)].copy()",
    "if rows.empty: raise ValueError('No year fixed-effect coefficient rows found')",
    "rows['period_label'] = rows['term'].str.split(':', n=1).str[1]",
    'def sort_key(value):',
    '    text = str(value).strip()',
    '    try: return (0, float(text))',
    '    except ValueError: return (1, text)',
    "rows = rows.sort_values('period_label', key=lambda series: series.map(sort_key)).reset_index(drop=True)",
    "x = np.arange(len(rows))",
    "estimate = rows['estimate'].to_numpy(dtype=float)",
    "ci_low = rows['ci_low'].to_numpy(dtype=float)",
    "ci_high = rows['ci_high'].to_numpy(dtype=float)",
    "fig, ax = plt.subplots(figsize=(8.0, 4.8))",
    "ax.errorbar(x, estimate, yerr=[estimate-ci_low, ci_high-estimate], fmt='o-', capsize=3, linewidth=1.3, markersize=4.5)",
    "ax.axhline(y=0, linestyle='--', linewidth=1)",
    "ax.set_xticks(x)",
    "ax.set_xticklabels(rows['period_label'].astype(str).tolist(), rotation=45, ha='right')",
    "ax.set_xlabel('Year')",
    "ax.set_ylabel('Fixed-effect estimate (95% CI)')",
    "ax.grid(axis='y', linestyle=':', alpha=0.35)",
    "fig.tight_layout()",
    "fig.savefig(os.environ['VIB_OUTPUT_PATH'], format='svg', bbox_inches='tight')",
    "plt.close(fig)",
  ].join('\n')
  return {
    backend: 'python' as const,
    filename: 'fixed_effect_trend.svg',
    title: '年份固定效应系数趋势图',
    code,
    emitterId: 'vib-deterministic-fixed-effect-trend/v0.1',
  }
}

function emitEventStudy(spec: FigureSpec) {
  const reference = Number(spec.referencePeriod)
  if (!Number.isFinite(reference)) throw new Error('event-study deterministic emitter requires a numeric reference period')
  const code = [
    ...commonPythonPrelude(spec),
    "df['term'] = df['term'].astype(str)",
    "for name in ['estimate', 'ci_low', 'ci_high']:",
    "    df[name] = pd.to_numeric(df[name], errors='coerce')",
    "if df[['estimate','ci_low','ci_high']].isna().any().any(): raise ValueError('Result table contains non-numeric estimate/CI values')",
    "if ((df['ci_low'] > df['estimate']) | (df['estimate'] > df['ci_high'])).any(): raise ValueError('CI bounds must contain estimate')",
    'def parse_period(value):',
    '    text = str(value).strip().replace("−", "-").replace("–", "-").replace("—", "-")',
    '    try: return float(text)',
    '    except ValueError: pass',
    '    match = re.search(r"(-?\\d+(?:\\.\\d+)?)\\s*$", text)',
    "    if not match: raise ValueError(f'Cannot parse event period from term={value!r}')",
    '    return float(match.group(1))',
    "df['period'] = df['term'].map(parse_period)",
    "if df['period'].duplicated().any(): raise ValueError('Event-study result table contains duplicate periods')",
    "df = df.sort_values('period').reset_index(drop=True)",
    `reference_period = ${reference}`,
    "ref = df[np.isclose(df['period'], reference_period)]",
    "if ref.empty: raise ValueError('Reference period missing from event-study result table')",
    "ref_row = ref.iloc[0]",
    "if not (abs(float(ref_row['estimate'])) <= 1e-12 and abs(float(ref_row['ci_low'])) <= 1e-12 and abs(float(ref_row['ci_high'])) <= 1e-12): raise ValueError('Reference period must be explicitly normalized to estimate=ci_low=ci_high=0')",
    "period = df['period'].to_numpy(dtype=float)",
    "estimate = df['estimate'].to_numpy(dtype=float)",
    "ci_low = df['ci_low'].to_numpy(dtype=float)",
    "ci_high = df['ci_high'].to_numpy(dtype=float)",
    "fig, ax = plt.subplots(figsize=(8.0, 5.0))",
    "ax.errorbar(period, estimate, yerr=[estimate-ci_low, ci_high-estimate], fmt='o-', capsize=3, linewidth=1.2, markersize=4.5)",
    "ax.axhline(y=0, linestyle='--', linewidth=1)",
    "ax.axvline(x=reference_period, linestyle=':', linewidth=1)",
    "ax.set_xticks(period)",
    "ax.set_xticklabels([str(int(v)) if float(v).is_integer() else str(v) for v in period])",
    "ax.set_xlabel('Event time')",
    "ax.set_ylabel('Estimate (95% CI)')",
    "ylim = ax.get_ylim()",
    "ax.text(reference_period, ylim[1], f'Reference period {int(reference_period) if float(reference_period).is_integer() else reference_period}', ha='center', va='top', fontsize=9)",
    "ax.grid(axis='y', linestyle=':', alpha=0.35)",
    "fig.tight_layout()",
    "fig.savefig(os.environ['VIB_OUTPUT_PATH'], format='svg', bbox_inches='tight')",
    "plt.close(fig)",
  ].join('\n')
  return {
    backend: 'python' as const,
    filename: 'event_study.svg',
    title: '事件研究图',
    code,
    emitterId: 'vib-deterministic-event-study/v0.1',
  }
}

export function emitDeterministicFigure(spec: FigureSpec): DeterministicFigureEmission | null {
  if (!canUseDeterministicFigureEmitter({ spec })) return null
  if (spec.kind === 'coefficient') return emitHorizontalResultPlot(spec, 'coefficient')
  if (spec.kind === 'forest') return emitHorizontalResultPlot(spec, 'forest')
  if (spec.kind === 'descriptive-summary') return emitDescriptiveSummary(spec)
  if (spec.kind === 'fixed-effect-trend') return emitFixedEffectTrend(spec)
  if (spec.kind === 'event-study') return emitEventStudy(spec)
  return null
}
