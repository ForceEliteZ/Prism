export const PROVIDERS = {
  ollama: {
    label: "Ollama",
    kind: "local",
    api: "openai",
    baseUrl: "http://localhost:11434/v1",
    auth: "none",
    defaultModel: "llama3.2:3b",
    help: "Install Ollama, then run `ollama pull llama3.2:3b`. The smaller llama3.2:1b model is faster but less reliable at grouping tabs.",
  },
  lmstudio: {
    label: "LM Studio",
    kind: "local",
    api: "openai",
    baseUrl: "http://localhost:1234/v1",
    auth: "none",
    defaultModel: "",
    help: "Start the LM Studio local server.",
  },
  custom: {
    label: "Custom (OpenAI-compatible)",
    kind: "auto",
    api: "openai",
    baseUrl: "http://localhost:8080/v1",
    auth: "optional-key",
    defaultModel: "",
    help: "Any server that speaks the OpenAI chat API, such as llama.cpp or vLLM.",
  },
  openrouter: {
    label: "OpenRouter",
    kind: "cloud",
    api: "openai",
    baseUrl: "https://openrouter.ai/api/v1",
    auth: "oauth",
    defaultModel: "openai/gpt-4o-mini",
    help: "Sign in with your OpenRouter account to use hundreds of models.",
  },
  openai: {
    label: "OpenAI",
    kind: "cloud",
    api: "openai",
    baseUrl: "https://api.openai.com/v1",
    auth: "key",
    defaultModel: "gpt-4o-mini",
    help: "Paste an API key from platform.openai.com.",
  },
  anthropic: {
    label: "Anthropic (Claude)",
    kind: "cloud",
    api: "anthropic",
    baseUrl: "https://api.anthropic.com/v1",
    auth: "key",
    defaultModel: "claude-3-5-haiku-latest",
    help: "Paste an API key from console.anthropic.com.",
  },
  gemini: {
    label: "Google Gemini",
    kind: "cloud",
    api: "openai",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    auth: "key",
    defaultModel: "gemini-2.0-flash",
    help: "Paste an API key from aistudio.google.com.",
  },
};

export function isLocalUrl(url) {
  let host;
  try {
    host = new URL(url).hostname.replace(/^\[|\]$/g, "");
  } catch {
    return false;
  }
  if (host === "localhost" || host === "::1" || host.endsWith(".local") || host.endsWith(".localhost")) return true;
  const m = host.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}

/** Resolves the provider the user picked for the active mode into a concrete request config. */
export function resolveProvider(settings) {
  const id = settings.mode === "cloud" ? settings.cloudProvider : settings.localProvider;
  const def = PROVIDERS[id];
  if (!def) throw new Error(`Unknown AI provider "${id}"`);
  const saved = settings.providers?.[id] ?? {};
  const baseUrl = (saved.baseUrl || def.baseUrl).replace(/\/+$/, "");
  // A "local" engine pointed at a remote address is treated as cloud, so consent and the blocklist still apply.
  const kind = def.kind === "cloud" ? "cloud" : isLocalUrl(baseUrl) ? "local" : "cloud";
  return {
    id,
    label: def.label,
    kind,
    api: def.api,
    baseUrl,
    apiKey: saved.apiKey || "",
    model: saved.model || def.defaultModel,
  };
}

function headersFor(p) {
  const h = { "Content-Type": "application/json" };
  if (p.api === "anthropic") {
    h["x-api-key"] = p.apiKey;
    h["anthropic-version"] = "2023-06-01";
    h["anthropic-dangerous-direct-browser-access"] = "true";
  } else if (p.apiKey) {
    h.Authorization = `Bearer ${p.apiKey}`;
  }
  if (p.id === "openrouter") h["X-Title"] = "Prism Browser";
  return h;
}

export function buildRequest(p, messages, { stream = false, maxTokens = 1024, temperature } = {}) {
  if (!p.model) throw new Error(`Pick a model for ${p.label} in Settings.`);
  if (p.api === "anthropic") {
    const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
    return {
      url: `${p.baseUrl}/messages`,
      init: {
        method: "POST",
        headers: headersFor(p),
        body: JSON.stringify({
          model: p.model,
          max_tokens: maxTokens,
          stream,
          ...(temperature !== undefined ? { temperature } : {}),
          ...(system ? { system } : {}),
          messages: messages.filter((m) => m.role !== "system"),
        }),
      },
    };
  }
  return {
    url: `${p.baseUrl}/chat/completions`,
    init: {
      method: "POST",
      headers: headersFor(p),
      body: JSON.stringify({
        model: p.model,
        messages,
        stream,
        max_tokens: maxTokens,
        ...(temperature !== undefined ? { temperature } : {}),
      }),
    },
  };
}

export function deltaFromEvent(api, data) {
  if (api === "anthropic") {
    return data.type === "content_block_delta" ? data.delta?.text ?? "" : "";
  }
  return data.choices?.[0]?.delta?.content ?? "";
}

export function textFromResponse(api, data) {
  if (api === "anthropic") return (data.content ?? []).map((c) => c.text ?? "").join("");
  return data.choices?.[0]?.message?.content ?? "";
}

async function ensureOk(res, p) {
  if (res.ok) return;
  let detail = "";
  try {
    const body = await res.json();
    detail = body.error?.message || body.error || body.message || "";
  } catch {}
  if (res.status === 401 || res.status === 403) {
    throw new Error(`${p.label} rejected the credentials (${res.status}). Check your sign-in or API key in Settings.`);
  }
  throw new Error(`${p.label} returned ${res.status}${detail ? `: ${detail}` : ""}`);
}

function connectionError(p, err) {
  if (err.name === "AbortError") return err;
  const hint = p.kind === "local" ? ` Is it running at ${p.baseUrl}?` : "";
  return new Error(`Couldn't reach ${p.label}.${hint}`);
}

export async function* streamChat(p, messages, { signal, fetchImpl = fetch } = {}) {
  const { url, init } = buildRequest(p, messages, { stream: true });
  let res;
  try {
    res = await fetchImpl(url, { ...init, signal });
  } catch (err) {
    throw connectionError(p, err);
  }
  await ensureOk(res, p);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (payload === "[DONE]") return;
      try {
        const text = deltaFromEvent(p.api, JSON.parse(payload));
        if (text) yield text;
      } catch {}
    }
  }
}

export async function complete(p, messages, { signal, maxTokens, temperature, fetchImpl = fetch } = {}) {
  const { url, init } = buildRequest(p, messages, { stream: false, maxTokens, temperature });
  let res;
  try {
    res = await fetchImpl(url, { ...init, signal });
  } catch (err) {
    throw connectionError(p, err);
  }
  await ensureOk(res, p);
  return textFromResponse(p.api, await res.json());
}

export async function listModels(p, { fetchImpl = fetch } = {}) {
  let res;
  try {
    res = await fetchImpl(`${p.baseUrl}/models`, { headers: headersFor(p) });
  } catch (err) {
    throw connectionError(p, err);
  }
  await ensureOk(res, p);
  const data = await res.json();
  return (data.data ?? data.models ?? [])
    .map((m) => (m.id ?? m.name ?? "").replace(/^models\//, ""))
    .filter(Boolean)
    .sort();
}
