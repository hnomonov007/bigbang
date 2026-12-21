# BIGBANG — Market Intelligence

Savdo (trading) ilovasi: Markets, Charts, AI tahlil, Iqtisodiy kalendar, Profil.
Signal qoidasi: avval trend aniqlanadi, keyin Fibonacci (golden pocket 50–61.8%).

## Qanday ishlaydi
- **Sayt** va **Android APK** bir xil koddan (`src/index.html`) yasaladi.
- Har safar `main` ga kod yuklansa, GitHub avtomatik:
  1. APK yasaydi va **Releases** bo'limiga qo'yadi (`BIGBANG.apk`);
  2. saytni **GitHub Pages** ga chiqaradi.

## Jonli narxlar
- BTC/USD, ETH/USD — Binance'dan, kalit kerak emas.
- Oltin, forex, indekslar — Twelve Data (bepul kalit: twelvedata.com).
  Kalitni ilovada **Profil → Sozlamalar → Jonli ma'lumotlar va AI** ga kiriting.

## AI
- Claude API kalitini (console.anthropic.com) o'sha joyga kiritsangiz, to'liq AI tahlil ishlaydi.
- Kalitsiz ham oddiy qoidaga asoslangan tahlil (trend + Fibonacci) ishlaydi.
- Kalitlar faqat sizning qurilmangizda saqlanadi.

## Ishlab chiquvchi uchun
```
npm ci
npm run build      # www/ papkani yasaydi
npm run serve      # lokal ko'rish
```
