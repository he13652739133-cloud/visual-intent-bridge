/// <reference types="vite/client" />

type ToolInfo = {
  id: string
  name: string
  executable: string | null
  available: boolean
  version?: string | null
}

type AiProviderStatus = {
  provider: 'deepseek' | 'ark'
  label: string
  baseUrl: string
  model: string
  configured: boolean
}

interface Window {
  vib?: {
    openSvg: () => Promise<{ filePath: string; content: string } | null>
    readSvgPath: (filePath: string) => Promise<{ filePath: string; content: string }>
    openJson: (payload?: { title?: string; buttonLabel?: string }) => Promise<{ filePath: string; content: string } | null>
    openReferenceImage: () => Promise<{ filePath: string; name: string } | null>
    saveSvg: (payload: { content: string; defaultPath?: string }) => Promise<string | null>
    saveJson: (payload: { content: string; defaultPath?: string; title?: string; buttonLabel?: string }) => Promise<string | null>
    replayR: (payload: {
      sourceSvgPath: string
      intent: import('./lib/visualIntent').VisualIntentDocument
      intentPath?: string
      outputPath?: string
    }) => Promise<{ code: number; stdout: string; stderr: string; sourcePath: string; intentPath: string; outputPath: string }>
    discoverTools: () => Promise<ToolInfo[]>
    checkPackages: (payload: { backend: 'r' | 'python'; packages: string[] }) => Promise<Record<string, boolean>>
    installPackages: (payload: { backend: 'r' | 'python'; packages: string[] }) => Promise<{ code: number; stdout: string; stderr: string }>
    readPreferences: () => Promise<{ version: number; rules: import('./lib/visualIntent').PreferenceRule[] }>
    writePreferences: (payload: { rules: import('./lib/visualIntent').PreferenceRule[] }) => Promise<{ version: number; rules: import('./lib/visualIntent').PreferenceRule[] }>
    visionStatus: () => Promise<{ configured: boolean; provider?: string; baseUrl: string; model: string; duhaiInstalled?: boolean; paddleConfigured?: boolean; qwenConfigured?: boolean }>
    inspectReferenceImage: (payload: { filePath: string; prompt?: string }) => Promise<{ provider: string; model: string; observation: string; elapsedMs: number }>
    aiStatus: () => Promise<{ defaultProvider: string; providers: AiProviderStatus[] }>
    chatAI: (payload: { provider: string; messages: { role: string; content: string }[]; maxTokens?: number; temperature?: number; jsonMode?: boolean; thinking?: 'enabled' | 'disabled' }) => Promise<{ provider: string; model: string; content: string; usage?: unknown; finishReason?: string; thinking?: string }>
    testAI: (payload: { provider: string }) => Promise<{ provider: string; model: string; content: string; usage?: unknown }>
    askDeepSeek: (payload: { messages: { role: string; content: string }[] }) => Promise<string>
    runGeneratedFigure: (payload: { backend: 'r' | 'python'; code: string; filename?: string; title?: string }) => Promise<{ code: number; stdout: string; stderr: string; backend: string; outputPath: string; scriptPath: string; jobDir: string; content: string }>
    runTool: (payload: { executable: string; args?: string[]; cwd?: string }) => Promise<{ code: number; stdout: string; stderr: string }>
  }
}
