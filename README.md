# BIGBANG — Market Intelligence

Savdo (trading) ilovasi: Markets, Charts, AI tahlil, Iqtisodiy kalendar, Profil.
Signal qoidasi: avval trend aniqlanadi, keyin Fibonacci (golden pocket 50–61.8%).

## Qanday ishlaydi
- **Sayt** va **Android APK** bir xil koddan (`src/index.html`) yasaladi.
- Har safar `main` ga kod yuklansa, GitHub avtomatik:
  1. APK yasaydi va **Releases** bo'limiga qo'yadi (`BIGBANG.apk`);
  2. saytni **GitHub Pages** ga chiqaradi.

## Server (Supabase): login, AI va jonli narxlar
Kalitlar ilova ichida emas, serverda saqlanadi. Foydalanuvchi hech qanday kalit kiritmaydi.

GitHub → Settings → Secrets and variables → Actions → **New repository secret** orqali qo'shiladi:

| Secret | Qayerdan olinadi |
|---|---|
| `SUPABASE_PROJECT_REF` | Supabase loyiha manzilidagi kod: `https://<REF>.supabase.co` |
| `SUPABASE_ANON_KEY` | Supabase → Project Settings → API Keys → publishable (anon) key |
| `SUPABASE_ACCESS_TOKEN` | supabase.com/dashboard/account/tokens → Generate new token |
| `ANTHROPIC_API_KEY` | platform.claude.com → API keys |
| `TWELVE_DATA_KEY` | twelvedata.com → API keys |

Keyin Actions → "Build APK + Site" → **Run workflow**. Server, sayt va APK avtomatik yangilanadi.

- Kripto (BTC, ETH) Binance spot'dan; kumush va neft Binance fyuchersdan (`FUT` belgisi); oltin va valyutalar server orqali Twelve Data'dan, limit tugasa Binance fyuchersdan.
- US30, NAS100, SPX500 uchun bepul jonli manba yo'q, ilova taxminiy narx ko'rsatmaydi.
- Bepul Twelve Data tarifi daqiqasiga 8 so'rov beradi, server keshlab ishlatadi.
- AI: har bir foydalanuvchiga kuniga 20 ta, hammaga birga 100 ta savol (Supabase secrets: `AI_DAILY_LIMIT`, `AI_TOTAL_LIMIT`).

## Ishlab chiquvchi uchun
```
npm ci
npm run build      # www/ papkani yasaydi
npm run serve      # lokal ko'rish
```
