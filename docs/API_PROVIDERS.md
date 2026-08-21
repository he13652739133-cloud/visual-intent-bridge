# AI Provider Setup

Visual Intent Bridge treats model vendors as interchangeable providers. The renderer UI should not contain vendor-specific request code. Provider calls belong in the Electron main process and are exposed to the renderer only through a narrow IPC/preload API.

## Security rule

- Put real keys in `.env.local` only.
- `.env.local` is already ignored by Git.
- Never expose provider keys through `window`, React state, browser localStorage, logs, exported layout JSON, screenshots, or Git commits.
- The Electron renderer must ask the main process to call a provider; it must not call vendor endpoints directly.

## DeepSeek

Official OpenAI-compatible base URL:

```text
https://api.deepseek.com
```

Recommended current model names for this project:

```text
deepseek-v4-flash
deepseek-v4-pro
```

The historical aliases `deepseek-chat` and `deepseek-reasoner` are deprecated, so new code should not depend on them.

Create `D:\VisualIntentBridge\.env.local`:

```env
AI_PROVIDER=deepseek
DEEPSEEK_API_KEY=your_key_here
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_MODEL=deepseek-v4-flash
```

For the first product version, `deepseek-v4-flash` is the sensible default for interactive edit assistance. `deepseek-v4-pro` can be exposed as a slower/high-reasoning option later.

## Volcano Engine Ark / Doubao

Official Ark OpenAI-compatible base URL used by the current documentation:

```text
https://ark.cn-beijing.volces.com/api/v3
```

Create/update `.env.local`:

```env
AI_PROVIDER=ark
ARK_API_KEY=your_key_here
ARK_BASE_URL=https://ark.cn-beijing.volces.com/api/v3
ARK_MODEL=copy_the_model_id_from_ark_console
```

Do not hard-code one Doubao model globally. Ark model availability and IDs can differ by account/region/product. The app should let the user enter or choose an Ark model ID and persist only the model ID, never the API key, in ordinary app preferences.

The current official Ark documentation identifies the Doubao Seed 2.0 family as including Pro, Lite, Mini and Code variants. For normal online-inference Chat Completions, current documented model IDs include versioned names such as:

```text
doubao-seed-2-0-pro-260215
doubao-seed-2-0-lite-260215
doubao-seed-2-0-mini-260215
```

For this project, test `doubao-seed-2-0-pro-260215` first because the AI layer is mainly used for structured intent understanding and tool-aware reasoning. If the account has not activated that model, let the user choose another available model rather than silently cycling through many paid requests.

Important: Volcano Engine's **Coding Plan** is a different product. It uses a different base URL and unversioned model names. Visual Intent Bridge v0.1 should use the ordinary Ark online-inference API unless the user explicitly switches to Coding Plan.

## Unified provider contract

Renderer-facing code should depend on one neutral contract rather than DeepSeek/Ark SDK objects:

```ts
export type ProviderId = 'deepseek' | 'ark';

export interface ModelRequest {
  provider: ProviderId;
  model?: string;
  system?: string;
  messages: Array<{
    role: 'user' | 'assistant';
    content: string;
  }>;
  context?: {
    selectedObjectIds?: string[];
    visualIntent?: unknown;
    editDiff?: unknown;
    toolInventory?: unknown;
  };
}

export interface ModelResponse {
  provider: ProviderId;
  model: string;
  text: string;
  reasoningSummary?: string;
  toolCalls?: Array<{
    name: string;
    arguments: unknown;
  }>;
  rawUsage?: {
    inputTokens?: number;
    outputTokens?: number;
  };
}
```

Provider modules can then implement something like:

```text
src/electron/providers/deepseek.ts
src/electron/providers/ark.ts
src/electron/providers/index.ts
```

The exact folder can change, but the separation should remain.

## v0.1 behavior

The first working version only needs four provider features:

1. test connection;
2. send chat/context request;
3. return structured JSON suggestions for visual edits;
4. report a readable error without leaking the API key.

Do not make model providers execute arbitrary shell commands. Local R/Python/MATLAB execution is a separate trusted-tool layer with an explicit allowlist.

## Recommended UI

Settings → AI Providers:

- provider dropdown: DeepSeek / Volcano Ark;
- model text field;
- connection status;
- `Test connection` button;
- masked API key field only if/when we add secure local key storage.

For v0.1 development, `.env.local` is sufficient and safer than building key-management UI prematurely.

## Why both providers matter

DeepSeek gives us a simple OpenAI-compatible baseline and is suitable for fast interaction. Ark is strategically useful because it provides a broader model/tool ecosystem and official function/tool-calling support. Supporting both early forces the architecture to stay provider-neutral instead of accidentally becoming a DeepSeek-specific app.

