// 公開用のファイルだけを dist/ にコピーする。
// プロジェクト直下には保有明細のCSVや接続情報があるため、フォルダごと公開しない。
import { rmSync, mkdirSync, copyFileSync, cpSync, existsSync } from "node:fs";

const FILES = {
  "portfolio_app.html": "index.html",
  "style.css": "style.css",
  "sectors.js": "sectors.js",
  "assets.js": "assets.js",
  "supabase.js": "supabase.js",
  "app.js": "app.js",
  "worker/login.html": "login.html",
  "icon/favicon.ico": "icon/favicon.ico",
  "icon/mark.png": "icon/mark.png",
};

rmSync("dist", { recursive: true, force: true });
mkdirSync("dist/icon", { recursive: true });
for (const [from, to] of Object.entries(FILES)) copyFileSync(from, "dist/" + to);
// 銘柄ロゴ（任意）。logos/ は保有銘柄が分かるのでGitには入れない
if (existsSync("logos")) cpSync("logos", "dist/logos", { recursive: true });
console.log("dist/ に " + Object.keys(FILES).length + " ファイルをコピーしました");
