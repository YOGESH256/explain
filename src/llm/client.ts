/** Minimal LLM client interface so the generator is testable without network. */
export interface LlmClient {
  name: string
  complete(system: string, user: string, opts?: { json?: boolean; temperature?: number }): Promise<string>
}

const LLM_TIMEOUT_MS = Number(process.env.EXPLAIN_LLM_TIMEOUT_MS ?? 120_000)
/** fetch with a deadline and up to `retries` retries on 429, 5xx and network errors (exponential backoff). */
export async function fetchWithRetry(fetchFn: typeof fetch, url: string, init: RequestInit, retries = 2, timeoutMs = LLM_TIMEOUT_MS): Promise<Response> {
  let lastErr: unknown
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), timeoutMs)
    try {
      const res = await fetchFn(url, { ...init, signal: ctl.signal })
      if ((res.status === 429 || res.status >= 500) && attempt < retries) { lastErr = new Error(`HTTP ${res.status}`); await res.text().catch(() => {}) }
      else return res
    } catch (e) {
      lastErr = (e as Error).name === 'AbortError' ? new Error(`request timed out after ${timeoutMs / 1000}s`) : e
      if (attempt >= retries) throw lastErr
    } finally { clearTimeout(timer) }
    await new Promise((r) => setTimeout(r, 500 * 2 ** attempt))
  }
  throw lastErr
}

/** One line a person can act on when the provider refuses the key; the raw response body adds nothing. */
const keyRejected = (provider: string, status: number, envName: string, where: string) =>
  `${provider} rejected the API key (HTTP ${status}). Check ${envName} in .env; create or renew a key at ${where}`

/** Google Gemini via the REST API. Key from GEMINI_API_KEY or GOOGLE_API_KEY. No SDK. */
export function geminiClient(apiKey: string, model = process.env.GEMINI_MODEL ?? 'gemini-2.5-flash', fetchFn: typeof fetch = fetch): LlmClient {
  return {
    name: `gemini:${model}`,
    async complete(system, user, opts = {}) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`
      const body = {
        system_instruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: { temperature: opts.temperature ?? 0.6, responseMimeType: opts.json ? 'application/json' : 'text/plain' },
      }
      const res = await fetchWithRetry(fetchFn, url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey }, body: JSON.stringify(body) })
      if (res.status === 401 || res.status === 403 || (res.status === 400 && /API key not valid/i.test(await res.clone().text()))) throw new Error(keyRejected('gemini', res.status, 'GEMINI_API_KEY', 'aistudio.google.com/apikey'))
      if (!res.ok) throw new Error(`gemini ${model}: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`)
      const data: any = await res.json()
      const text = data.candidates?.[0]?.content?.parts?.map((p: any) => p.text ?? '').join('') ?? ''
      if (!text) throw new Error(`gemini ${model}: empty response (${data.candidates?.[0]?.finishReason ?? 'no candidates'})`)
      return text
    },
  }
}

/** OpenRouter (OpenAI-compatible chat completions). Any model id from openrouter.ai/models. */
export function openRouterClient(apiKey: string, model = process.env.OPENROUTER_MODEL ?? 'google/gemini-2.5-flash', fetchFn: typeof fetch = fetch): LlmClient {
  return {
    name: `openrouter:${model}`,
    async complete(system, user, opts = {}) {
      const body: any = {
        model, temperature: opts.temperature ?? 0.6,
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      }
      if (opts.json) body.response_format = { type: 'json_object' }
      const res = await fetchWithRetry(fetchFn, 'https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}`, 'HTTP-Referer': 'https://github.com/explain', 'X-Title': 'explain' }, body: JSON.stringify(body),
      })
      if (res.status === 401 || res.status === 403) throw new Error(keyRejected('openrouter', res.status, 'OPENROUTER_API_KEY', 'openrouter.ai/keys'))
      if (!res.ok) throw new Error(`openrouter ${model}: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`)
      const data: any = await res.json()
      if (data.error) throw new Error(`openrouter ${model}: ${data.error.message ?? JSON.stringify(data.error)}`)
      const text = data.choices?.[0]?.message?.content ?? ''
      if (!text) throw new Error(`openrouter ${model}: empty response (${data.choices?.[0]?.finish_reason ?? 'no choices'})`)
      return text
    },
  }
}

/** Pick a client from the environment: OPENROUTER_API_KEY first, then GEMINI_API_KEY / GOOGLE_API_KEY. */
export function clientFromEnv(): LlmClient {
  if (process.env.OPENROUTER_API_KEY) return openRouterClient(process.env.OPENROUTER_API_KEY)
  const key = process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY
  if (key) return geminiClient(key)
  throw new Error('set OPENROUTER_API_KEY (openrouter.ai) or GEMINI_API_KEY (Google AI Studio) in .env or the shell to use `explain gen` / `explain make`')
}
