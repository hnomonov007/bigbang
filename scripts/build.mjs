// BIGBANG build: src/ -> www/ (sayt va APK uchun)
import { build } from "esbuild";
import { mkdirSync, copyFileSync, existsSync } from "node:fs";
mkdirSync("www", { recursive: true });
copyFileSync("src/index.html", "www/index.html");
if (existsSync("assets/icon.png")) copyFileSync("assets/icon.png", "www/icon.png");
await build({
  entryPoints: ["src/ai.js"], bundle: true, format: "iife", platform: "browser",
  target: ["es2020"], minify: true, outfile: "www/ai.bundle.js",
});
console.log("www/ tayyor");
