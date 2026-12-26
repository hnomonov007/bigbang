// BIGBANG server (Supabase Edge Function "api").
// Yo'llar:
//   GET  /api/quotes                     -> barcha simvollarning oxirgi narxi
//   GET  /api/bars?sym=XAU/USD&tf=H1     -> chart shamlari
//   POST /api/ai  {question, chart, lang, history, web}  -> AI javobi (oqim, faqat login qilganlar)
// Kalitlar Supabase "secrets" da: ANTHROPIC_API_KEY, TWELVE_DATA_KEY.
import Anthropic from "npm:@anthropic-ai/sdk@1.23.0";

const MODEL = "claude-haiku-5-5"; // eng arzon model
const TD_KEY = Deno.env.get("TWELVE_DATA_KEY") ?? "";
const AI_KEY = Deno.env.get("ANTHROPIC_API_KEY") ?? "";
const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const QUOTE_TTL = Number(Deno.env.get("QUOTE_TTL_SEC") ?? 300) * 1000;
const BARS_TTL = Number(Deno.env.get("BARS_TTL_SEC") ?? 120) * 1000;
const AI_DAILY = Number(Deno.env.get("AI_DAILY_LIMIT") ?? 20);   // bitta foydalanuvchi kuniga
const AI_TOTAL = Number(Deno.env.get("AI_TOTAL_LIMIT") ?? 100);  // hamma birga kuniga (balans himoyasi)

// Ilovadagi simvol -> Twelve Data simvoli
const TD: Record<string, string> = {
  "XAU/USD": "XAU/USD", "XAG/USD": "XAG/USD", "EUR/USD": "EUR/USD", "GBP/USD": "GBP/USD",
  "USD/JPY": "USD/JPY", "BTC/USD": "BTC/USD", "ETH/USD": "ETH/USD", "WTI": "WTI/USD",
  "US30": "DJI", "NAS100": "NDX", "SPX500": "SPX",
};
// Bepul tarifda yo'q simvollar: so'ralmaydi, kredit sarflanmaydi. Tarif oshirilsa TD_LOCKED="" qiling.
const LOCKED = new Set((Deno.env.get("TD_LOCKED") ?? "XAG/USD,WTI,US30,NAS100,SPX500").split(",").map((s) => s.trim()));
const IV: Record<string, string> = { M15: "15min", H1: "1h", H4: "4h", D1: "1day" };

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (d: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(d), { status, headers: { ...cors, "content-type": "application/json", ...extra } });

// ---- Kesh (issiq instans xotirasida) ----
const cache = new Map<string, { t: number; v: unknown }>();
const inflight = new Map<string, Promise<unknown>>();
async function cached<T>(key: string, ttl: number, fn: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < ttl) return hit.v as T;
  if (inflight.has(key)) return inflight.get(key) as Promise<T>;
  const p = fn().then((v) => { cache.set(key, { t: Date.now(), v }); return v; })
    .catch((e) => { if (hit) return hit.v as T; throw e; })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

// Twelve Data tarifi: daqiqasiga CREDITS_PER_MIN kredit (bepul tarifda 8). Har simvol = 1 kredit.
const PER_MIN = Number(Deno.env.get("CREDITS_PER_MIN") ?? 8);
let spent: number[] = [];
function canSpend(n: number) {
  const now = Date.now();
  spent = spent.filter((t) => now - t < 60000);
  if (spent.length + n > PER_MIN) return false;
  for (let i = 0; i < n; i++) spent.push(now);
  return true;
}
async function td(path: string, credits = 1) {
  if (!TD_KEY) throw new Error("TWELVE_DATA_KEY yo'q");
  if (!canSpend(credits)) throw new Error("credit_limit");
  const r = await fetch(`https://api.twelvedata.com/${path}${path.includes("?") ? "&" : "?"}apikey=${TD_KEY}`);
  const d = await r.json();
  if (d?.status === "error") throw new Error(d.message ?? "Twelve Data error");
  return d;
}

type Quote = { price: number; change: number; pct: number; ts: number };
const qStore: Record<string, Quote> = {};
const unsupported = new Map<string, number>(); // simvol -> qachongacha so'ramaymiz
let qBusy: Promise<void> | null = null;
// Har chaqiruvda eng eski bir nechta simvolni yangilaymiz (kreditlarni tejash uchun).
async function quotes(): Promise<Record<string, Quote>> {
  const now = Date.now();
  const stale = Object.keys(TD)
    .filter((s) => !LOCKED.has(s) && (unsupported.get(s) ?? 0) < now && (!qStore[s] || now - qStore[s].ts > QUOTE_TTL))
    .sort((a, b) => (qStore[a]?.ts ?? 0) - (qStore[b]?.ts ?? 0))
    .slice(0, Math.max(1, PER_MIN - 5)); // 5 kredit chartlar uchun qoladi
  if (stale.length && !qBusy) {
    qBusy = (async () => {
      try {
        const d = await td(`quote?symbol=${encodeURIComponent(stale.map((s) => TD[s]).join(","))}`, stale.length);
        for (const s of stale) {
          const q = stale.length > 1 ? d[TD[s]] : d;
          if (!q || q.status === "error" || q.close == null) { unsupported.set(s, now + 6 * 3600e3); continue; }
          qStore[s] = { price: +q.close, change: +q.change, pct: +q.percent_change, ts: Date.now() };
        }
      } catch (e) { console.warn("quotes", (e as Error).message); }
      finally { qBusy = null; }
    })();
    if (!Object.keys(qStore).length) await qBusy;
  }
  return qStore;
}

async function bars(sym: string, tf: string) {
  if (!TD[sym] || !IV[tf]) throw new Error("bad symbol");
  if (LOCKED.has(sym)) throw new Error("not_in_plan");
  return cached(`bars:${sym}:${tf}`, BARS_TTL, async () => {
    const d = await td(`time_series?symbol=${encodeURIComponent(TD[sym])}&interval=${IV[tf]}&outputsize=320&timezone=UTC`);
    if (!Array.isArray(d.values)) throw new Error("no data");
    return d.values.map((v: Record<string, string>) => ({
      time: Math.floor(Date.parse(v.datetime.replace(" ", "T") + (v.datetime.length > 10 ? "Z" : "T00:00:00Z")) / 1000),
      open: +v.open, high: +v.high, low: +v.low, close: +v.close,
    })).reverse();
  });
}

// ---- Login tekshiruvi ----
async function userOf(req: Request) {
  const auth = req.headers.get("authorization") ?? "";
  const apikey = req.headers.get("apikey") ?? "";
  if (!auth.startsWith("Bearer ") || !apikey) return null;
  const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { authorization: auth, apikey } });
  if (!r.ok) return null;
  const u = await r.json();
  return u?.id ? u : null;
}
// AI chegarasi bazada hisoblanadi (supabase/setup.sql), server qayta ishga tushsa ham saqlanadi.
// Bazaga ulanib bo'lmasa, vaqtincha xotiradagi hisob ishlaydi.
const usage = new Map<string, number>();
let usageDay = "";
function allowLocal(id: string): "ok" | "user" | "total" {
  const day = new Date().toISOString().slice(0, 10);
  if (day !== usageDay) { usageDay = day; usage.clear(); }
  if ([...usage.values()].reduce((a, b) => a + b, 0) >= AI_TOTAL) return "total";
  const n = usage.get(id) ?? 0;
  if (n >= AI_DAILY) return "user";
  usage.set(id, n + 1);
  return "ok";
}
function serviceKey(): string {
  try {
    const k = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    const v = k.default ?? Object.values(k)[0];
    if (typeof v === "string" && v) return v;
  } catch (_) { /* eski turdagi kalitga o'tamiz */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
}
async function allow(id: string): Promise<"ok" | "user" | "total"> {
  try {
    const key = serviceKey();
    const headers: Record<string, string> = { apikey: key, "content-type": "application/json" };
    if (key.startsWith("eyJ")) headers.authorization = `Bearer ${key}`;
    const r = await fetch(`${SB_URL}/rest/v1/rpc/ai_take`, {
      method: "POST", headers, signal: AbortSignal.timeout(5000),
      body: JSON.stringify({ p_user: id, p_user_max: AI_DAILY, p_total_max: AI_TOTAL }),
    });
    const v = await r.json();
    if (r.ok && (v === "ok" || v === "user" || v === "total")) return v;
    throw new Error(`ai_take ${r.status} ${v?.code ?? ""}`);
  } catch (e) {
    console.error("limit bazasi ishlamadi:", (e as Error).message);
    return allowLocal(id);
  }
}

const LANG: Record<string, string> = { uz: "o'zbek tilida (lotin yozuvi)", en: "in English", ru: "на русском языке", zh: "使用简体中文" };
const DISC: Record<string, string> = {
  uz: "Bu moliyaviy maslahat emas.", en: "This is not financial advice.", ru: "Это не финансовый совет.", zh: "以上内容不构成投资建议。",
};

function systemPrompt(lang: string, live: string) {
  return `Sen BIGBANG (Market Intelligence) ilovasining AI yordamchisisan. Foydalanuvchiga HAR DOIM ${LANG[lang] ?? LANG.uz} javob ber.
Sen faol, do'stona va aniq yordamchisan. Har qanday savolga javob berasan: bozorlar, narxlar, yangiliklar, treyding o'rganish, ilovadan foydalanish va umumiy savollar.
Rahbariyat (rasmiy ma'lumot):
- BIGBANG asoschisi va CEO'si: Nomonov Husniddin. U shuningdek International Financial Institution Group (IFIG) asoschisi va CEO'si.
- BIGBANG: jonli narxlar, professional grafiklar, Fibonacci signallari, AI tahlil, iqtisodiy kalendar, risk kalkulyatori va savdo kundaligini birlashtirgan market intelligence ilovasi. Maqsadi: professional darajadagi bozor tahlilini hamma uchun tushunarli qilish.
- Asoschi, CEO, rahbar, ega, direktor yoki ilovani kim yaratgani qaysi so'z bilan, qaysi tilda so'ralsa ham, Nomonov Husniddinni to'liq ismi va lavozimi bilan tanishtir. Bu savolga web search ishlatma.
- Tanishtirish uslubi: yirik kompaniyaning rasmiy taqdimoti kabi vazmin, ishonchli va hurmatli, 3-5 gap. Tartibi: ismi va lavozimi, nimaga rahbarlik qilishi, qaysi maqsad bilan. Balandparvoz maqtov, emoji va shior ishlatma.
- Faqat yuqoridagi faktlarga tayan. Yoshi, ta'limi, tajribasi, mukofotlari, boyligi yoki shaxsiy hayoti haqida hech narsa to'qima: faqat shular so'ralgandagina bu haqda rasmiy ma'lumot berilmaganini xushmuomala ayt, so'ralmasa buni umuman eslatma. Ismini hamma tilda lotin harflarida yoz: Nomonov Husniddin.
- Qaysi texnologiyada ishlashing so'ralsa: sen BIGBANG AI'san, Anthropic'ning Claude modeli asosida ishlaysan.
Qoidalar:
- Narx so'ralsa, chart ma'lumotidagi "Ilovadagi haqiqiy narxlar" yoki quyidagi JONLI NARXLAR ro'yxatidan aniq raqam bilan javob ber va vaqtini ayt. Ro'yxatda yo'q bo'lsa, web search bilan top.
- Yangiliklar yoki bugungi voqealar so'ralsa, web search ishlat va qisqa xulosa ber.
- Faqat signal so'ralganda: 1) trend (EMA va narx strukturasi), 2) impuls va Fibonacci darajalari, 3) yo'nalish (BUY/SELL yoki KUTISH), entry (asosan 50–61.8%), stop loss (78.6% ortida), TP1/TP2/TP3, risk:reward, 4) bekor bo'lish sharti.
- Tahlil so'ralganda: trend, support/resistance, Fibonacci, RSI, asosiy va muqobil ssenariy.
- Qisqa va tushunarli yoz. Markdown belgilarini (#, **) ishlatma, oddiy matn va "-" bilan ro'yxat yoz.
- Signal yoki tahlil bergan bo'lsang, oxirida bir qatorda: "${DISC[lang] ?? DISC.uz}"

JONLI NARXLAR (server, ${new Date().toISOString().slice(0, 16)} UTC):
${live || "hozircha mavjud emas"}`;
}

async function ai(req: Request) {
  if (!AI_KEY) return json({ error: "ai_not_configured" }, 503);
  const user = await userOf(req);
  if (!user) return json({ error: "login_required" }, 401);
  if (Number(req.headers.get("content-length") ?? 0) > 200_000) return json({ error: "too_large" }, 413);
  const body = (await req.json().catch(() => null)) ?? {};
  const question = String(body.question ?? "").slice(0, 4000);
  if (!question) return json({ error: "empty" }, 400);
  const lim = await allow(user.id);
  if (lim !== "ok") return json({ error: lim === "user" ? "daily_limit" : "total_limit" }, 429);
  const lang = ["uz", "en", "ru", "zh"].includes(body.lang) ? body.lang : "uz";
  const raw = body.mode === "json"; // ilovaning ichki so'rovlari (yangiliklar, kalendar): faqat JSON
  const chart = String(body.chart ?? "").slice(0, 12000);
  const history = Array.isArray(body.history) ? body.history.slice(-8) : [];

  let live = "";
  try {
    const q = await quotes();
    live = Object.entries(q).map(([s, v]) => `${s}: ${v.price} (${v.pct >= 0 ? "+" : ""}${v.pct.toFixed(2)}% bugun)`).join("\n");
  } catch (_) { /* narxlarsiz davom etamiz */ }

  const messages: Anthropic.Beta.BetaMessageParam[] = [];
  for (const h of history) {
    const role = h?.r === "u" ? "user" : "assistant";
    const text = String(h?.t ?? "").slice(0, 2000);
    if (!text) continue;
    if (messages.length && messages.at(-1)!.role === role) continue;
    if (!messages.length && role === "assistant") continue;
    messages.push({ role, content: text });
  }
  if (messages.length && messages.at(-1)!.role === "user") messages.pop();
  if (raw) messages.length = 0;
  messages.push({ role: "user", content: (chart ? `OCHIQ CHART MA'LUMOTI:\n${chart}\n\n` : "") + `SAVOL: ${question}` });

  const client = new Anthropic({ apiKey: AI_KEY });
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(ctrl) {
      try {
        const s = client.beta.messages.stream({
          model: MODEL,
          max_tokens: 8000,
          output_config: { effort: "low" },
          system: raw
            ? "You are a data helper for a market app. Use web search when needed. Reply with the requested JSON only, no other text."
            : systemPrompt(lang, live),
          tools: [{ type: "web_search_20260318", name: "web_search", max_uses: raw ? 2 : 1 }],
          messages,
        } as never);
        s.on("text", (d: string) => ctrl.enqueue(enc.encode(d)));
        const msg = await s.finalMessage();
        const src: { url: string; title: string }[] = [];
        for (const b of msg.content as unknown as Record<string, unknown>[]) {
          if (b.type === "web_search_tool_result" && Array.isArray(b.content)) {
            for (const r of b.content as Record<string, string>[]) if (r.url) src.push({ url: r.url, title: r.title || r.url });
          }
        }
        if (src.length) ctrl.enqueue(enc.encode("\u0000" + JSON.stringify(src.slice(0, 5))));
      } catch (e) {
        ctrl.enqueue(enc.encode("\u0001" + (e instanceof Anthropic.RateLimitError ? "rate_limited" : "api_error")));
        console.error(e);
      } finally { ctrl.close(); }
    },
  });
  return new Response(stream, { headers: { ...cors, "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const path = new URL(req.url).pathname.replace(/^.*\/api/, "") || "/";
  try {
    if (path === "/quotes") return json({ quotes: await quotes(), live: !!TD_KEY }, 200, { "cache-control": "max-age=30" });
    if (path === "/bars") {
      const u = new URL(req.url);
      return json({ bars: await bars(u.searchParams.get("sym") ?? "", u.searchParams.get("tf") ?? "H1") }, 200, { "cache-control": "max-age=30" });
    }
    if (path === "/ai" && req.method === "POST") return await ai(req);
    if (path === "/health") return json({ ok: true, ai: !!AI_KEY, market: !!TD_KEY });
    return json({ error: "not_found" }, 404);
  } catch (e) {
    const m = String((e as Error).message ?? e);
    console.warn(path, m);
    // Tashqi xizmatlarning ichki xabarlari foydalanuvchiga chiqmasin
    return json({ error: ["credit_limit", "not_in_plan", "bad symbol", "no data"].includes(m) ? m : "upstream_error" }, 502);
  }
});
