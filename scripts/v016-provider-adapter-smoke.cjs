const assert = require('node:assert/strict')
const { providerConfig, listProviderConfigs, callProvider } = require('../electron/llm-provider-registry.cjs')

async function main() {
  const env = {
    DEEPSEEK_API_KEY: 'deepseek-test-key-1234567890',
    DEEPSEEK_MODEL: 'deepseek-test',
    OPENAI_API_KEY: 'openai-test-key-1234567890',
    OPENAI_MODEL: 'gpt-test',
  }
  const configs = listProviderConfigs(env)
  assert.equal(configs.some((item) => item.provider === 'deepseek'), true)
  assert.equal(configs.some((item) => item.provider === 'ark'), true)
  assert.equal(configs.some((item) => item.provider === 'openai'), true)
  assert.equal(providerConfig(env, 'openai').transport, 'responses')
  assert.equal(providerConfig(env, 'openai').capabilities.jsonSchema, true)

  const calls = []
  const originalFetch = global.fetch
  global.fetch = async (url, options) => {
    const body = JSON.parse(options.body)
    calls.push({ url: String(url), body })
    if (String(url).endsWith('/responses')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          status: 'completed',
          output: [{ type: 'message', content: [{ type: 'output_text', text: '{"reply":"openai-ok","actions":[]}' }] }],
          usage: { input_tokens: 1, output_tokens: 1 },
        }),
      }
    }
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({
        choices: [{ message: { content: '{"reply":"deepseek-ok","actions":[]}' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 1, completion_tokens: 1 },
      }),
    }
  }

  try {
    const deepseek = await callProvider(providerConfig(env, 'deepseek'), [{ role: 'user', content: 'test' }], { jsonMode: true, maxTokens: 100 })
    const openai = await callProvider(providerConfig(env, 'openai'), [{ role: 'user', content: 'test' }], { jsonMode: true, maxTokens: 100 })
    await callProvider(providerConfig(env, 'openai'), [{ role: 'user', content: 'schema-test' }], {
      jsonMode: true,
      maxTokens: 100,
      jsonSchemaName: 'vib_test',
      jsonSchema: { type: 'object', additionalProperties: false, properties: { ok: { type: 'boolean' } }, required: ['ok'] },
    })
    assert.match(deepseek.content, /deepseek-ok/)
    assert.match(openai.content, /openai-ok/)
    assert.equal(calls[0].url.endsWith('/chat/completions'), true)
    assert.equal(calls[0].body.response_format.type, 'json_object')
    assert.equal(calls[0].body.messages.some((message) => String(message.content || '').includes('json')), true)
    assert.equal(calls[1].url.endsWith('/responses'), true)
    assert.equal(Array.isArray(calls[1].body.input), true)
    assert.equal(calls[1].body.text.format.type, 'json_object')
    assert.equal(calls[2].body.text.format.type, 'json_schema')
    assert.equal(calls[2].body.text.format.strict, true)
    assert.equal(calls[2].body.text.format.name, 'vib_test')
  } finally {
    global.fetch = originalFetch
  }

  console.log(JSON.stringify({ passed: true, providers: configs.map((item) => ({ provider: item.provider, transport: item.transport, capabilities: item.capabilities })) }, null, 2))
}

main().catch((error) => { console.error(error); process.exit(1) })
