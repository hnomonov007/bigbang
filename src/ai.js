// BIGBANG AI: Claude API bilan ishlash (foydalanuvchining o'z kaliti bilan).
// esbuild bu faylni www/ai.bundle.js ga yig'adi va window.BBAI ni beradi.
import Anthropic from "@anthropic-ai/sdk";

const MODEL = "claude-opus-5-5";

function client(apiKey) {
  // Kalit faqat shu qurilmada saqlanadi va to'g'ridan-to'g'ri Anthropic API'ga yuboriladi.
  return new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
}

function textOf(message) {
  return message.content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("")
    .trim();
}

function sourcesOf(message) {
  const out = [];
  for (const b of message.content) {
    if (b.type === "web_search_tool_result" && Array.isArray(b.content)) {
      for (const r of b.content) {
        if (r.type === "web_search_result" && r.url) out.push({ url: r.url, title: r.title || r.url });
      }
    }
  }
  return out;
}

function request(prompt, webSearch, maxTokens) {
  return {
    model: MODEL,
    max_tokens: maxTokens,
    output_config: { effort: "medium" },
    // Xavfsizlik filtri so'rovni rad etsa, server o'zi mos modelga o'tadi.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    ...(webSearch ? { tools: [{ type: "web_search_20260318", name: "web_search", max_uses: 5 }] } : {}),
    messages: [{ role: "user", content: prompt }],
  };
}

function errorFrom(e) {
  if (e instanceof Anthropic.RateLimitError) return Object.assign(new Error(e.message), { code: "rate_limited" });
  if (e instanceof Anthropic.AuthenticationError) return Object.assign(new Error("API key is invalid"), { code: "bad_key" });
  if (e instanceof Anthropic.APIError) return Object.assign(new Error(e.message), { code: "api_error" });
  return e;
}

// sample(prompt, {onText, webSearch}) -> {text, sources}
export function makeSample(apiKey) {
  const c = client(apiKey);
  async function sample(prompt, opts = {}) {
    try {
      const stream = c.beta.messages.stream(request(prompt, !!opts.webSearch, 64000));
      let acc = "";
      stream.on("text", (delta) => {
        acc += delta;
        opts.onText?.({ text: acc, delta });
      });
      const msg = await stream.finalMessage();
      if (msg.stop_reason === "refusal") return { text: "—", sources: [] };
      return { text: textOf(msg), sources: sourcesOf(msg) };
    } catch (e) {
      throw errorFrom(e);
    }
  }
  // sample.json(prompt, {webSearch}) -> parsed JSON value
  sample.json = async (prompt, opts = {}) => {
    const r = await sample(prompt + "\n\nReply with the JSON only, no other text.", { webSearch: opts.webSearch });
    const m = r.text.match(/[\[{][\s\S]*[\]}]/);
    if (!m) throw new Error("No JSON in reply");
    return JSON.parse(m[0]);
  };
  return sample;
}

window.BBAI = { makeSample, MODEL };
