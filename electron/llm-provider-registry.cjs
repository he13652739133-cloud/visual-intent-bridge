function cleanValue(value) {
  const text = String(value || '').trim()
  if (!text || /^paste_/i.test(text) || /your_?/i.test(text) || /^<.*>$/.test(text)) return ''
  return text
}

const PROVIDERS = {
  deepseek: {
    provider: 'deepseek',
    label: 'DeepSeek',
    transport: 'chat-completions',
    apiKeyKeys: ['DEEPSEEK_API_KEY'],
    baseUrlKey: 'DEEPSEEK_BASE_URL',
    modelKey: 'DEEPSEEK_MODEL',
    defaultBaseUrl: 'https://api.deepseek.com',
    defaultModel: 'deepseek-v4-flash',
    capabilities: { jsonObject: true, jsonSchema: false, thinkingControl: true },
  },
  ark: {
    provider: 'ark',
    label: 'Volcano Ark / Doubao',
    transport: 'chat-completions',
    apiKeyKeys: ['ARK_API_KEY', 'VOLCANO_ARK_API_KEY'],
    baseUrlKey: 'ARK_BASE_URL',
    modelKey: 'ARK_MODEL',
    defaultBaseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    defaultModel: 'doubao-seed-2-0-pro-260215',
    capabilities: { jsonObject: true, jsonSchema: false, thinkingControl: false },
  },
  openai: {
    provider: 'openai',
    label: 'OpenAI',
    transport: 'responses',
    apiKeyKeys: ['OPENAI_API_KEY'],
    baseUrlKey: 'OPENAI_BASE_URL',
    modelKey: 'OPENAI_MODEL',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-5.6',
    capabilities: { jsonObject: true, jsonSchema: true, thinkingControl: false },
  },
}

function providerDefinition(provider) {
  return PROVIDERS[provider] || PROVIDERS.deepseek
}

function providerConfig(env, provider) {
  const definition = providerDefinition(provider)
  const apiKey = definition.apiKeyKeys.map((key) => cleanValue(env[key])).find(Boolean) || ''
  return {
    ...definition,
    apiKey,
    baseUrl: cleanValue(env[definition.baseUrlKey]) || definition.defaultBaseUrl,
    model: cleanValue(env[definition.modelKey]) || definition.defaultModel,
  }
}

function listProviderConfigs(env) {
  return Object.keys(PROVIDERS).map((provider) => providerConfig(env, provider))
}

function chatEndpoint(baseUrl) {
  const clean = String(baseUrl || '').replace(/\/+$/, '')
  return clean.endsWith('/chat/completions') ? clean : `${clean}/chat/completions`
}

function responsesEndpoint(baseUrl) {
  const clean = String(baseUrl || '').replace(/\/+$/, '')
  return clean.endsWith('/responses') ? clean : `${clean}/responses`
}

function extractResponsesText(json) {
  if (typeof json?.output_text === 'string' && json.output_text.trim()) return json.output_text
  const pieces = []
  for (const item of Array.isArray(json?.output) ? json.output : []) {
    for (const content of Array.isArray(item?.content) ? item.content : []) {
      if (typeof content?.text === 'string') pieces.push(content.text)
    }
  }
  return pieces.join('\n').trim()
}

async function fetchJson(config, endpoint, body, timeoutMs) {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), timeoutMs)
  let response
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    })
  } catch (error) {
    if (controller.signal.aborted) throw new Error(`${config.label} 请求超过 ${Math.round(timeoutMs / 1000)} 秒，已停止等待。请重试；VIB 不会把超时当成已生成。`)
    throw error
  } finally {
    clearTimeout(timeout)
  }
  const text = await response.text()
  if (!response.ok) throw new Error(`${config.label} HTTP ${response.status}: ${text.slice(0, 500)}`)
  return JSON.parse(text)
}

function ensureJsonModeMessages(messages, jsonMode) {
  if (!jsonMode) return messages
  const hasLowercaseJsonToken = messages.some((message) => String(message?.content || '').includes('json'))
  if (hasLowercaseJsonToken) return messages
  return [
    { role: 'system', content: 'Return exactly one valid json object.' },
    ...messages,
  ]
}

async function performChatCompletion(config, messages, options, maxTokens, jsonMode) {
  const thinking = options.thinking === 'enabled' ? 'enabled' : 'disabled'
  const normalizedMessages = ensureJsonModeMessages(messages, jsonMode)
  const body = {
    model: options.model || config.model,
    messages: normalizedMessages,
    max_tokens: maxTokens,
    stream: false,
    ...(jsonMode && config.capabilities.jsonObject ? { response_format: { type: 'json_object' } } : {}),
    ...(config.provider === 'deepseek' ? { thinking: { type: thinking } } : {}),
  }
  if (!(config.provider === 'deepseek' && thinking === 'enabled')) body.temperature = options.temperature ?? 0.2
  const json = await fetchJson(config, chatEndpoint(config.baseUrl), body, Number(options.timeoutMs || 75000))
  return {
    json,
    content: json.choices?.[0]?.message?.content || '',
    finishReason: json.choices?.[0]?.finish_reason,
  }
}

async function performResponses(config, messages, options, maxTokens, jsonMode) {
  const format = options.jsonSchema && config.capabilities.jsonSchema
    ? { type: 'json_schema', name: options.jsonSchemaName || 'vib_response', schema: options.jsonSchema, strict: true }
    : jsonMode && config.capabilities.jsonObject
      ? { type: 'json_object' }
      : undefined
  const body = {
    model: options.model || config.model,
    input: messages,
    max_output_tokens: maxTokens,
    ...(format ? { text: { format } } : {}),
  }
  const json = await fetchJson(config, responsesEndpoint(config.baseUrl), body, Number(options.timeoutMs || 75000))
  return {
    json,
    content: extractResponsesText(json),
    finishReason: json.status || json.incomplete_details?.reason,
  }
}

async function callProvider(config, messages, options = {}) {
  if (!config.apiKey) throw new Error(`${config.label} API key 未配置`)
  const initialMaxTokens = options.maxTokens ?? (options.jsonMode ? 1200 : 700)
  const perform = (maxTokens, jsonMode = Boolean(options.jsonMode)) => config.transport === 'responses'
    ? performResponses(config, messages, options, maxTokens, jsonMode)
    : performChatCompletion(config, messages, options, maxTokens, jsonMode)

  let result = await perform(initialMaxTokens)
  if (!String(result.content || '').trim()) result = await perform(Math.max(initialMaxTokens * 2, 1800))
  if (!String(result.content || '').trim() && options.jsonMode) result = await perform(Math.max(initialMaxTokens * 2, 1800), false)

  return {
    provider: config.provider,
    model: options.model || config.model,
    content: result.content || '',
    usage: result.json?.usage,
    finishReason: result.finishReason,
    thinking: options.thinking === 'enabled' ? 'enabled' : 'disabled',
  }
}

module.exports = {
  providerConfig,
  listProviderConfigs,
  callProvider,
  chatEndpoint,
}
