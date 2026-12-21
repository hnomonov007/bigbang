// BIGBANG: login (Supabase Auth) va server bilan aloqa.
// esbuild bu faylni www/app.bundle.js ga yig'adi va window.BB ni beradi.
// Sozlama www/config.js dan keladi (GitHub Actions yig'ishda yozadi).
import { createClient } from "@supabase/supabase-js";

const cfg = window.BB_CONFIG || {};
const ready = !!(cfg.url && cfg.key);
const sb = ready
  ? createClient(cfg.url, cfg.key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } })
  : null;
const API = ready ? cfg.url.replace(/\/$/, "") + "/functions/v1/api" : "";

async function headers() {
  const h = { apikey: cfg.key };
  const { data } = await sb.auth.getSession();
  h.authorization = "Bearer " + (data.session?.access_token || cfg.key);
  return h;
}

async function get(path) {
  const r = await fetch(API + path, { headers: await headers() });
  if (!r.ok) throw new Error("api " + r.status);
  return r.json();
}

// ask({question, chart, lang, history, web}, onText) -> {text, sources}
async function ask(body, onText) {
  const r = await fetch(API + "/ai", {
    method: "POST",
    headers: { ...(await headers()), "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) {
    let code = "api_error";
    try { code = (await r.json()).error || code; } catch {}
    throw Object.assign(new Error(code), { code });
  }
  const rd = r.body.getReader(), dec = new TextDecoder();
  let raw = "";
  for (;;) {
    const { value, done } = await rd.read();
    if (done) break;
    raw += dec.decode(value, { stream: true });
    const cut = raw.search(/[\u0000\u0001]/);
    onText?.(cut < 0 ? raw : raw.slice(0, cut));
  }
  const iErr = raw.indexOf("\u0001");
  if (iErr >= 0 && !raw.slice(0, iErr).trim()) {
    const code = raw.slice(iErr + 1).trim();
    throw Object.assign(new Error(code), { code });
  }
  const iSrc = raw.indexOf("\u0000");
  let sources = [];
  if (iSrc >= 0) { try { sources = JSON.parse(raw.slice(iSrc + 1).replace(/\u0001.*$/s, "")); } catch {} }
  const text = raw.slice(0, Math.min(...[iSrc, iErr].filter((i) => i >= 0), raw.length));
  return { text: text.trim(), sources };
}

window.BB = {
  ready, sb, ask,
  quotes: () => get("/quotes"),
  bars: (sym, tf) => get(`/bars?sym=${encodeURIComponent(sym)}&tf=${tf}`),
  siteUrl: cfg.site || location.origin + location.pathname,
};
window.dispatchEvent(new Event("bb-ready"));
