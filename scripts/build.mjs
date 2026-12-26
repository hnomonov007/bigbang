// BIGBANG build: src/ -> www/ (sayt va APK uchun)
// Muhit o'zgaruvchilari (GitHub Actions secrets): SUPABASE_PROJECT_REF, SUPABASE_ANON_KEY
import { build } from "esbuild";
import { mkdirSync, copyFileSync, existsSync, writeFileSync } from "node:fs";
import { rmSync } from "node:fs";
rmSync("www", { recursive: true, force: true });
mkdirSync("www", { recursive: true });
copyFileSync("src/index.html", "www/index.html");
if (existsSync("assets/icon.png")) copyFileSync("assets/icon.png", "www/icon.png");
for (const n of [180, 192, 512]) copyFileSync(`assets/icon-${n}.png`, `www/icon-${n}.png`);
copyFileSync("src/manifest.webmanifest", "www/manifest.webmanifest");
const ref = (process.env.SUPABASE_PROJECT_REF || "").trim();
const cfg = {
  url: ref ? `https://${ref}.supabase.co` : "",
  key: (process.env.SUPABASE_ANON_KEY || "").trim(),
  site: (process.env.SITE_URL || "").trim(),
};
writeFileSync("www/config.js", "window.BB_CONFIG=" + JSON.stringify(cfg) + ";\n");
await build({
  entryPoints: ["src/app.js"], bundle: true, format: "iife", platform: "browser",
  target: ["es2020"], minify: true, outfile: "www/app.bundle.js",
});
// Shriftlar ilova ichida: internetsiz ham, Google bloklangan joyda ham ishlaydi
await build({
  entryPoints: ["src/fonts.css"], bundle: true, minify: true, outfile: "www/fonts.css",
  loader: { ".woff2": "file" }, assetNames: "fonts/[name]-[hash]",
});
console.log("www/ tayyor", cfg.url ? "(server: " + cfg.url + ")" : "(server sozlanmagan: demo rejim)");
