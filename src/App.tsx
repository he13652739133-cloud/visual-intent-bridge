import { useEffect, useMemo, useState } from 'react'
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignLeft,
  AlignRight,
  Bot,
  Braces,
  Download,
  Eye,
  EyeOff,
  FolderOpen,
  Group,
  Lock,
  Maximize2,
  Focus,
  PanelLeft,
  PanelRight,
  Save,
  Sparkles,
  Ungroup,
  Unlock,
  Wrench,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import VisualCanvas from './components/VisualCanvas'
import type { CanvasCommand } from './components/VisualCanvas'
import type { Bounds, IntentEdit, IntentObject, VisualIntentDocument, VisualIntentTemplate } from './lib/visualIntent'
import { applyTemplate, createEmptyIntent, createTemplate, matrixToString, selectedMatrices } from './lib/visualIntent'
import logoUrl from '../logo.jpg'

const DEMO_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 640">
  <rect width="960" height="640" fill="#ffffff"/>
  <g id="chart-title"><text x="70" y="74" font-family="Segoe UI, sans-serif" font-size="28" font-weight="600" fill="#111">Visual Intent Bridge</text><text x="70" y="106" font-family="Segoe UI, sans-serif" font-size="16" fill="#737373">Stop describing “a little left”. Just move it.</text></g>
  <g id="plot"><rect x="70" y="160" width="610" height="360" rx="14" fill="#f8f8f8" stroke="#e5e5e5"/><path d="M120 450 C210 420 245 330 330 350 S470 230 620 220" fill="none" stroke="#4f74d0" stroke-width="6"/><circle cx="120" cy="450" r="8" fill="#4f74d0"/><circle cx="330" cy="350" r="8" fill="#4f74d0"/><circle cx="620" cy="220" r="8" fill="#4f74d0"/></g>
  <g id="legend"><rect x="716" y="190" width="170" height="116" rx="12" fill="#ffffff" stroke="#e5e5e5"/><circle cx="744" cy="225" r="7" fill="#4f74d0"/><text x="765" y="231" font-family="Segoe UI, sans-serif" font-size="15" fill="#222">AI output</text><text x="738" y="272" font-family="Segoe UI, sans-serif" font-size="13" fill="#737373">Drag me directly</text></g>
  <g id="note"><rect x="716" y="342" width="170" height="132" rx="12" fill="#fff8f5" stroke="#f2d7ca"/><text x="738" y="378" font-family="Segoe UI, sans-serif" font-size="14" font-weight="600" fill="#7b3215">Editing = Prompting</text><text x="738" y="406" font-family="Segoe UI, sans-serif" font-size="12" fill="#6c4d41">Your edits become</text><text x="738" y="428" font-family="Segoe UI, sans-serif" font-size="12" fill="#6c4d41">structured intent.</text></g>
</svg>`

type Message = { role: 'user' | 'assistant'; content: string }
type CanvasCommandInput = CanvasCommand extends infer Command
  ? Command extends { id: number }
    ? Omit<Command, 'id'>
    : never
  : never

export default function App() {
  const [svgText, setSvgText] = useState(DEMO_SVG)
  const [filePath, setFilePath] = useState<string | undefined>()
  const [objects, setObjects] = useState<IntentObject[]>([])
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [selectionMetrics, setSelectionMetrics] = useState<Bounds | null>(null)
  const [command, setCommand] = useState<CanvasCommand | undefined>()
  const [keepRatio, setKeepRatio] = useState(false)
  const [layerQuery, setLayerQuery] = useState('')
  const [intent, setIntent] = useState<VisualIntentDocument>(() => createEmptyIntent())
  const [zoom, setZoom] = useState(0.92)
  const [fitSignal, setFitSignal] = useState(0)
  const [tools, setTools] = useState<ToolInfo[]>([])
  const [aiStatus, setAiStatus] = useState<AiProviderStatus[]>([])
  const [aiProvider, setAiProvider] = useState<'deepseek' | 'ark'>('deepseek')
  const [messages, setMessages] = useState<Message[]>([
    { role: 'assistant', content: '我是视觉协作助手。你可以先拖动画布里的对象，再让我分析你刚才真正改了什么。' },
  ])
  const [prompt, setPrompt] = useState('')
  const [asking, setAsking] = useState(false)
  const [aiOpen, setAiOpen] = useState(true)
  const [inspectorOpen, setInspectorOpen] = useState(true)
  const [focusMode, setFocusMode] = useState(false)
  const selectedObjects = useMemo(() => objects.filter((object) => selectedIds.includes(object.id)), [objects, selectedIds])

  useEffect(() => {
    window.vib?.discoverTools?.().then(setTools).catch(() => setTools([]))
    window.vib?.aiStatus?.().then((status) => {
      setAiStatus(status.providers)
      if (status.defaultProvider === 'ark' || status.defaultProvider === 'deepseek') setAiProvider(status.defaultProvider)
    }).catch(() => setAiStatus([]))
  }, [])

  useEffect(() => {
    setIntent((current) => ({ ...current, objects }))
  }, [objects])

  useEffect(() => {
    function handleViewShortcut(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null
      const tag = target?.tagName
      if (target?.isContentEditable || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (event.key === 'Escape' && focusMode) {
        setFocusMode(false)
        return
      }
      if (event.key.toLowerCase() === 'h') {
        setFocusMode((value) => !value)
        event.preventDefault()
      }
    }
    window.addEventListener('keydown', handleViewShortcut)
    return () => window.removeEventListener('keydown', handleViewShortcut)
  }, [focusMode])

  async function openSvg() {
    if (!window.vib) return
    const result = await window.vib.openSvg()
    if (!result) return
    setSvgText(result.content)
    setFilePath(result.filePath)
    setIntent(createEmptyIntent(result.filePath))
    setSelectedIds([])
  }

  function addEdit(edit: IntentEdit) {
    setIntent((current) => ({ ...current, edits: [...current.edits, edit] }))
  }

  function issueCommand(next: CanvasCommandInput) {
    setCommand({ ...next, id: Date.now() + Math.random() })
  }

  function updateBox(bounds: Partial<Bounds>) {
    if (!selectionMetrics) return
    issueCommand({ type: 'set-bounds', bounds, keepRatio })
  }

  async function saveIntent() {
    if (!window.vib) return
    await window.vib.saveJson({
      content: JSON.stringify({ ...intent, objects }, null, 2),
      defaultPath: 'visual-intent.json',
    })
  }

  async function openIntent() {
    if (!window.vib) return
    const result = await window.vib.openJson()
    if (!result) return
    const loaded = JSON.parse(result.content) as VisualIntentDocument
    if (loaded.schema !== 'visual-intent/v0.1') throw new Error('不支持的 Visual Intent schema')
    setIntent(loaded)
    issueCommand({ type: 'apply-intent', objects: loaded.objects })
    setMessages((current) => [...current, { role: 'assistant', content: `已导入 Visual Intent：${result.filePath}` }])
  }

  async function replayWithR() {
    if (!window.vib) return
    if (!filePath) {
      setMessages((current) => [...current, { role: 'assistant', content: '请先打开本地 SVG，再执行 R replay。内置演示图没有源文件路径。' }])
      return
    }
    const result = await window.vib.replayR({ sourceSvgPath: filePath, intent: { ...intent, objects } })
    const status = result.code === 0 ? 'R replay 完成' : 'R replay 失败'
    setMessages((current) => [...current, {
      role: 'assistant',
      content: `${status}\nsource: ${result.sourcePath}\nintent: ${result.intentPath}\noutput: ${result.outputPath}\n${result.stderr || result.stdout}`,
    }])
  }

  async function saveTemplate() {
    if (!window.vib) return
    const name = window.prompt('模板名称', 'Academic Map Layout 01')
    if (!name?.trim()) return
    const template = createTemplate(name.trim(), { ...intent, objects }, objects)
    await window.vib.saveJson({
      content: JSON.stringify(template, null, 2),
      defaultPath: `${name.trim().replace(/[^\w.-]+/g, '_')}.visual-template.json`,
    })
  }

  async function openTemplate() {
    if (!window.vib) return
    const result = await window.vib.openJson()
    if (!result) return
    const template = JSON.parse(result.content) as VisualIntentTemplate
    if (template.schema !== 'visual-intent-template/v0.1') throw new Error('不支持的 Visual Intent Template schema')
    const beforeIds = objects.map((object) => object.id)
    const before = selectedMatrices(objects, beforeIds)
    const applied = applyTemplate(objects, template)
    const lines = [
      `模板：${applied.report.templateName}`,
      `matched: ${applied.report.matched}`,
      `unmatched: ${applied.report.unmatched.length}`,
      `ambiguous: ${applied.report.ambiguous.length}`,
      `将修改：${applied.report.copied.map((item) => item.objectId).join(', ') || 'none'}`,
    ]
    if (!window.confirm(`${lines.join('\n')}\n\n确认只应用 layout，不复制源内容/颜色/文本？`)) return
    issueCommand({ type: 'apply-intent', objects: applied.objects })
    const changedIds = applied.report.copied.map((item) => item.objectId)
    addEdit({
      id: crypto.randomUUID(),
      at: new Date().toISOString(),
      action: 'template-apply',
      objectIds: changedIds,
      before,
      after: selectedMatrices(applied.objects, beforeIds),
      meta: { report: applied.report, templatePath: result.filePath },
    })
    setMessages((current) => [...current, { role: 'assistant', content: `模板已应用。\n${lines.join('\n')}` }])
  }

  async function exportSvg() {
    if (!window.vib) return
    const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml')
    const root = doc.documentElement
    const visual = Array.from(root.children).filter((node) => !['defs', 'title', 'desc', 'metadata'].includes(node.tagName.toLowerCase()))
    visual.forEach((node, i) => {
      const object = objects[i]
      if (!object) return
      const wrapper = doc.createElementNS('http://www.w3.org/2000/svg', 'g')
      wrapper.setAttribute('transform', matrixToString(object.matrix))
      if (object.hidden) wrapper.setAttribute('display', 'none')
      node.replaceWith(wrapper)
      wrapper.appendChild(node)
    })
    await window.vib.saveSvg({ content: new XMLSerializer().serializeToString(root), defaultPath: 'edited.svg' })
  }

  async function askAi() {
    if (!prompt.trim() || asking) return
    if (!window.vib) return
    const userMessage: Message = { role: 'user', content: prompt.trim() }
    const context = `\n\nCurrent canvas context:\n- selected objects: ${selectedObjects.map((o) => o.label).join(', ') || 'none'}\n- edit count: ${intent.edits.length}\n- recent edits: ${JSON.stringify(intent.edits.slice(-6))}\n- available local tools: ${tools.filter((t) => t.available).map((t) => t.name).join(', ')}`
    const nextMessages = [...messages, userMessage]
    setMessages(nextMessages)
    setPrompt('')
    setAsking(true)
    try {
      const result = await window.vib.chatAI({
        provider: aiProvider,
        messages: [
          { role: 'system', content: 'You are the Visual Intent Bridge assistant. Help the user reason about visual layout edits. Treat direct manipulation as authoritative feedback. Be concise. Do not invent edits that the user did not make.' },
          ...nextMessages.map((m) => ({ role: m.role, content: m.content })),
          { role: 'user', content: context },
        ],
      })
      setMessages((current) => [...current, { role: 'assistant', content: result.content }])
    } catch (error) {
      setMessages((current) => [...current, { role: 'assistant', content: `API尚未连接：${error instanceof Error ? error.message : String(error)}` }])
    } finally {
      setAsking(false)
    }
  }

  async function testAiConnection() {
    if (!window.vib) return
    setAsking(true)
    try {
      const result = await window.vib.testAI({ provider: aiProvider })
      setMessages((current) => [...current, { role: 'assistant', content: `${aiProvider} 连接测试成功：${result.content || 'OK'} (${result.model})` }])
    } catch (error) {
      setMessages((current) => [...current, { role: 'assistant', content: `${aiProvider} 连接测试失败：${error instanceof Error ? error.message : String(error)}` }])
    } finally {
      setAsking(false)
    }
  }

  const activeAi = aiStatus.find((provider) => provider.provider === aiProvider)

  return (
    <div className={`app-shell${focusMode ? ' focus-mode' : ''}`}>
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark"><img src={logoUrl} alt="Visual Intent Bridge logo" /></div>
          <div><strong>Visual Intent Bridge</strong><span>v0.1 prototype</span></div>
        </div>
        <div className="toolbar">
          <button onClick={openSvg}><FolderOpen size={16} /> 打开 SVG</button>
          <button onClick={saveIntent}><Save size={16} /> 保存意图</button>
          <button onClick={openIntent}><Braces size={16} /> 导入意图</button>
          <button onClick={saveTemplate}><Save size={16} /> 保存模板</button>
          <button onClick={openTemplate}><Braces size={16} /> 应用模板</button>
          <button onClick={replayWithR}><Wrench size={16} /> R 重放</button>
          <button onClick={exportSvg}><Download size={16} /> 导出 SVG</button>
          <span className="toolbar-separator" />
          <button title="缩小" aria-label="缩小" onClick={() => setZoom((v) => Math.max(0.2, v - 0.1))}><ZoomOut size={16} /></button>
          <span className="zoom-readout">{Math.round(zoom * 100)}%</span>
          <button title="放大" aria-label="放大" onClick={() => setZoom((v) => Math.min(3, v + 0.1))}><ZoomIn size={16} /></button>
          <button title="适合窗口" aria-label="适合窗口" onClick={() => setFitSignal((value) => value + 1)}><Maximize2 size={16} /></button>
          <span className="toolbar-separator" />
          <button className={aiOpen ? 'view-toggle active' : 'view-toggle'} title="切换 AI 面板" aria-label="切换 AI 面板" onClick={() => setAiOpen((value) => !value)}><PanelLeft size={16} /> AI</button>
          <button className={inspectorOpen ? 'view-toggle active' : 'view-toggle'} title="切换属性面板" aria-label="切换属性面板" onClick={() => setInspectorOpen((value) => !value)}><PanelRight size={16} /> 属性</button>
          <button className="view-toggle" title="专注模式（H）" aria-label="专注模式" onClick={() => setFocusMode(true)}><Focus size={16} /> 专注</button>
        </div>
      </header>

      <main className={`workspace-grid${!aiOpen || focusMode ? ' ai-collapsed' : ''}${!inspectorOpen || focusMode ? ' inspector-collapsed' : ''}`}>
        <aside className={`ai-panel${!aiOpen || focusMode ? ' panel-hidden' : ''}`}>
          <div className="panel-heading"><Bot size={17} /><span>AI 协作</span></div>
          <div className="ai-provider-box">
            <label>
              <span>Provider</span>
              <select value={aiProvider} onChange={(event) => setAiProvider(event.target.value as 'deepseek' | 'ark')}>
                <option value="deepseek">DeepSeek</option>
                <option value="ark">Ark / Doubao</option>
              </select>
            </label>
            <div className="provider-status">
              <strong>{activeAi?.configured ? '已配置' : '未配置'}</strong>
              <span>{activeAi?.model || 'model 未知'}</span>
            </div>
            <button onClick={testAiConnection} disabled={asking || !activeAi?.configured}>Test connection</button>
          </div>
          <div className="message-list">
            {messages.map((message, i) => (
              <div key={i} className={`message ${message.role}`}>
                <span>{message.role === 'assistant' ? 'AI' : '你'}</span>
                <p>{message.content}</p>
              </div>
            ))}
          </div>
          <div className="prompt-box">
            <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="例如：分析我刚才为什么把图例拖到这里…" onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); askAi() } }} />
            <button onClick={askAi} disabled={asking || !prompt.trim()}><Sparkles size={16} />{asking ? '思考中' : '发送'}</button>
          </div>
        </aside>

        <section className="canvas-panel">
          <div className="canvas-head">
            <div><strong>{filePath ? filePath.split(/[\\/]/).pop() : '内置演示图'}</strong><span>{objects.length} 个可编辑对象 · {intent.edits.length} 次结构化修改</span></div>
            <span className="status-dot"><i /> Direct manipulation active</span>
          </div>
          <VisualCanvas
            svgText={svgText}
            filePath={filePath}
            selectedIds={selectedIds}
            onSelectionChange={setSelectedIds}
            onObjectsChange={setObjects}
            onSelectionMetricsChange={setSelectionMetrics}
            onEdit={addEdit}
            zoom={zoom}
            onZoomChange={setZoom}
            fitSignal={fitSignal}
            command={command}
            intent={intent}
          />
        </section>

        <aside className={`inspector-panel${!inspectorOpen || focusMode ? ' panel-hidden' : ''}`}>
          <div className="panel-heading"><Braces size={17} /><span>Visual Intent</span></div>
          <section className="inspector-section">
            <div className="section-title">位置 / 大小</div>
            <div className="metric-grid">
              {(['x', 'y', 'width', 'height'] as const).map((key) => (
                <label key={key}>
                  <span>{key === 'width' ? 'W' : key === 'height' ? 'H' : key.toUpperCase()}</span>
                  <input
                    type="number"
                    step="1"
                    disabled={!selectionMetrics}
                    value={selectionMetrics ? Number(selectionMetrics[key].toFixed(1)) : ''}
                    onChange={(event) => {
                      const value = Number.parseFloat(event.target.value)
                      if (Number.isFinite(value)) updateBox({ [key]: value })
                    }}
                  />
                </label>
              ))}
            </div>
            <label className="inline-check">
              <input type="checkbox" checked={keepRatio} onChange={(event) => setKeepRatio(event.target.checked)} />
              <span>锁定比例</span>
            </label>
            <div className="selection-summary">
              {selectedObjects.length ? selectedObjects.map((o) => <div key={o.id}><strong>{o.label}</strong><code>{o.hidden ? 'hidden' : 'visible'} · {o.locked ? 'locked' : 'editable'}{o.groupId ? ` · ${o.groupId}` : ''}</code></div>) : <p>点击图中的真实SVG对象进行选择。Ctrl / Shift 多选。</p>}
            </div>
          </section>

          <section className="inspector-section">
            <div className="section-title">对齐 / 等距</div>
            <div className="button-grid">
              <button title="左对齐" onClick={() => issueCommand({ type: 'align', kind: 'left' })}><AlignLeft size={16} /></button>
              <button title="水平中心" onClick={() => issueCommand({ type: 'align', kind: 'cx' })}><AlignCenterHorizontal size={16} /></button>
              <button title="右对齐" onClick={() => issueCommand({ type: 'align', kind: 'right' })}><AlignRight size={16} /></button>
              <button title="顶对齐" onClick={() => issueCommand({ type: 'align', kind: 'top' })}>Top</button>
              <button title="垂直中心" onClick={() => issueCommand({ type: 'align', kind: 'cy' })}><AlignCenterVertical size={16} /></button>
              <button title="底对齐" onClick={() => issueCommand({ type: 'align', kind: 'bottom' })}>Bottom</button>
              <button title="水平等距" onClick={() => issueCommand({ type: 'distribute', axis: 'horizontal' })}>H Dist</button>
              <button title="垂直等距" onClick={() => issueCommand({ type: 'distribute', axis: 'vertical' })}>V Dist</button>
            </div>
          </section>

          <section className="inspector-section">
            <div className="section-title">分组 / 状态 / 层级</div>
            <div className="button-grid">
              <button title="成组" onClick={() => issueCommand({ type: 'group' })}><Group size={16} /></button>
              <button title="解组" onClick={() => issueCommand({ type: 'ungroup' })}><Ungroup size={16} /></button>
              <button title="锁定" onClick={() => issueCommand({ type: 'lock' })}><Lock size={16} /></button>
              <button title="解锁" onClick={() => issueCommand({ type: 'unlock' })}><Unlock size={16} /></button>
              <button title="隐藏" onClick={() => issueCommand({ type: 'hide' })}><EyeOff size={16} /></button>
              <button title="显示" onClick={() => issueCommand({ type: 'show' })}><Eye size={16} /></button>
              <button title="上移一层" onClick={() => issueCommand({ type: 'z-order', kind: 'forward' })}>Up</button>
              <button title="下移一层" onClick={() => issueCommand({ type: 'z-order', kind: 'backward' })}>Down</button>
              <button title="置顶" onClick={() => issueCommand({ type: 'z-order', kind: 'front' })}>Front</button>
              <button title="置底" onClick={() => issueCommand({ type: 'z-order', kind: 'back' })}>Back</button>
            </div>
          </section>

          <section className="inspector-section layer-section">
            <div className="section-title">图层 <span>{objects.length}</span></div>
            <input
              className="layer-search"
              value={layerQuery}
              onChange={(event) => setLayerQuery(event.target.value)}
              placeholder="搜索图层"
            />
            <div className="layer-list">
              {[...objects].reverse().filter((object) => {
                const query = layerQuery.trim().toLowerCase()
                return !query || object.label.toLowerCase().includes(query) || object.tag.toLowerCase().includes(query) || object.id.toLowerCase().includes(query)
              }).map((object) => (
                <button key={object.id} className={selectedIds.includes(object.id) ? 'active' : ''} onClick={(e) => setSelectedIds(e.ctrlKey || e.shiftKey ? Array.from(new Set([...selectedIds, object.id])) : [object.id])}>
                  <span className="layer-type">{object.tag}</span>
                  <span className="layer-name">{object.hidden ? '[hidden] ' : ''}{object.locked ? '[locked] ' : ''}{object.label}</span>
                  {object.groupId && <span className="group-chip">G</span>}
                </button>
              ))}
            </div>
          </section>

          <section className="inspector-section">
            <div className="section-title">Edit Diff <span>{intent.edits.length}</span></div>
            <div className="edit-list">
              {intent.edits.slice(-5).reverse().map((edit) => (
                <div key={edit.id}>
                  <strong>{edit.action}</strong>
                  <span>{edit.objectIds.join(', ')}</span>
                </div>
              ))}
              {!intent.edits.length && <p>直接编辑画布后会在这里记录结构化修改。</p>}
            </div>
          </section>

          <section className="inspector-section tools-section">
            <div className="section-title"><Wrench size={14} /> 本机工具</div>
            <div className="tool-list">
              {tools.map((tool) => <div key={tool.id}><i className={tool.available ? 'ok' : ''} /><span>{tool.name}</span><small>{tool.available ? '已发现' : '未发现'}</small></div>)}
            </div>
          </section>
        </aside>
      </main>
      {focusMode && <button className="focus-exit" onClick={() => setFocusMode(false)} title="退出专注模式（H / Esc）">H / Esc　退出专注</button>}
    </div>
  )
}
