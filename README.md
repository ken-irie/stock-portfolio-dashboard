# 資産ポートフォリオ ダッシュボード

SBI証券・楽天証券の保有証券CSVを読み込んで、資産ポートフォリオを可視化するローカルWebアプリです。
**ビルド・サーバー不要で動作します。Supabaseを設定しない限り、データはブラウザの外に一切送信されません。**

## ファイル構成

| ファイル | 内容 |
|---------|------|
| `portfolio_app.html` | 画面の骨組み |
| `style.css` | スタイル |
| `app.js` | ロジック（CSVパース・チャート描画・資産推移） |
| `sectors.js` | 銘柄のセクター分類 |
| `supabase.js` | Supabaseへの保存・読み込み（任意） |
| `supabase-config.js` | Supabaseの接続情報（任意・git管理外） |

同じフォルダに置いて使います。Supabase連携を使わない場合は最初の4ファイルだけで動きます。

## 使い方

1. リポジトリをクローン（またはZIPでダウンロード）し、`portfolio_app.html` をブラウザで開く（ダブルクリックでOK。サーバー不要）
2. 証券会社のサイトから保有証券一覧のCSVをダウンロードする
   - SBI証券: 口座管理 → 保有証券一覧 → CSVダウンロード
   - SBI証券（外国株）: 外国株式の保有証券一覧
   - 楽天証券: 保有商品一覧 → CSVで保存
3. 右上の「CSV読込」からCSVを選択（複数同時選択可）

## 主な機能

- **ドーナツチャート / ツリーマップ** — 評価額ベースの構成比を表示。スライスにホバーで詳細（評価額・構成比・保有数量・損益）
- **グルーピング** — 個別 / 証券会社 / セクター / 景気影響 / 口座 の軸で集計。クリックで内訳にドリルダウン
- **銘柄の自動合算** — 同じ銘柄を複数の証券会社で保有している場合は1つにまとめて表示（表記ゆれも吸収）
- **フィルター・並び替え** — 日本株 / 米国株 / 投信の絞り込み、金額 / 損益 / 名前での並び替え
- **[その他]集約スライダー** — 構成比の小さい銘柄をまとめて見やすく
- **証券の評価額推移グラフ** — CSVを読み込むたびにブラウザ(localStorage)へ自動記録し、証券の評価額と元本の推移を折れ線で表示。期間切替・ホバーで日別詳細（預金なども含めた全体は「資産全体」で見る）
- **資産全体（月次資産Excel）** — 「資産Excel」から月次資産のExcel（`〇〇〇〇年度　資産` シート）を読み込むと、預金・仮想通貨・企業DC・ポケカなども含めた資産全体を月ごとの積み上げ棒グラフで表示する。金額はExcelの値をそのまま使う（CSVは使わない）ので、総資産はExcelの「合計」行と一致する。最後の記録日より後にCSVを読み込んでいれば、Excelの最新月の楽天・SBIの証券だけをそのCSVの値に差し替えた「暫定」の棒を右端に薄く出す（米ドル現金はExcelの預金側で管理するので、CSVからは取り込まない）
- **Supabase連携（任意）** — 資産推移と保有明細をDBにも保存し、起動時に推移を読み戻す。設定しなければ従来通りブラウザ内で完結（[詳細](#supabase連携任意)）

## 銘柄ロゴ（任意）

`logos/` フォルダに `<証券コード>.png`（例: `1234.png`、`ABCD.png`）を置くと、保有銘柄一覧にロゴが出ます。
画像がない銘柄は色の丸のままです。投資信託と債券は対象外です。
ファイル名から保有銘柄が分かるため、`logos/` はGitに含めません。公開版にはビルド時にコピーされます。

## 対応CSV形式

| 種別 | 判定方法 | 文字コード |
|------|---------|-----------|
| SBI証券（国内株・投信） | 保有証券一覧のCSV | Shift-JIS / UTF-8 自動判定 |
| SBI証券（外国株） | 外国株式保有一覧のCSV | 同上 |
| 楽天証券 | 保有商品詳細のCSV | 同上 |

- 記録の基準日はファイル名の日付（例: `SBI_20260628.csv` → 2026/06/28）から自動取得します
- 同じ種別のCSVを読み込み直すと最新の内容に置き換わります（二重計上しません）

## Supabase連携（任意）

資産推移と保有明細をSupabase（PostgreSQL）に保存すると、ブラウザのデータを消しても記録が残り、別のPCからも同じ推移を見られます。設定しなければ従来通りブラウザ内だけで完結します。

### セットアップ

1. [Supabase](https://supabase.com/) でプロジェクトを作成する
2. SQL Editor で以下を実行する

```sql
create table snapshots (
  snapshot_date  date primary key,
  total_value    numeric not null,
  total_cost     numeric not null,
  holdings_count integer not null default 0,
  updated_at     timestamptz not null default now()
);

create table holdings (
  id            bigint generated always as identity primary key,
  snapshot_date date not null references snapshots(snapshot_date) on delete cascade,
  name          text   not null,
  code          text,
  broker        text,
  acct          text,
  cat           text,
  qty           numeric,
  value         numeric not null,
  cost          numeric not null
);

create index holdings_date_idx on holdings (snapshot_date);

create table monthly_assets (
  record_date date    not null,
  kind        text    not null,
  item        text    not null,
  amount      numeric not null,
  primary key (record_date, kind, item)
);

alter table snapshots      enable row level security;
alter table holdings       enable row level security;
alter table monthly_assets enable row level security;

create policy "anon all" on snapshots      for all to anon using (true) with check (true);
create policy "anon all" on holdings       for all to anon using (true) with check (true);
create policy "anon all" on monthly_assets for all to anon using (true) with check (true);
```

3. Project Settings → API から Project URL と anon public key をコピーする
4. `supabase-config.example.js` を `supabase-config.js` にコピーし、値を貼り付ける
5. `portfolio_app.html` を開き、証券の評価額推移カードに `DB同期済` と出れば接続完了

### 挙動

- CSVを読み込むたびに、その日のスナップショット（日付・資産残高・元本）と保有明細の全銘柄が保存されます。同じ日付を読み直すと上書きされます
- 起動時にDBから資産推移を読み戻し、**最新日のポートフォリオを表示します**。CSVを読み込まなくても前回の内容が見られます
- セクション見出しの日付セレクタで、過去の日付のポートフォリオに切り替えられます
- 金額は記録されているが保有明細が無い日は、セレクタに「（明細なし）」と表示されます。Supabaseに接続する前に記録した日や、CSVを残さず取り込んだ日が該当します
- 「履歴クリア」はSupabaseの記録も削除します

### 注意

`supabase-config.js` は `.gitignore` 対象です。**このファイルをコミットしないでください。** 認証を使わない構成のため、anonキーが漏れると誰でもデータを読み書きできます。別のPCで使うときは手動でファイルを配置してください。

## 公開（Cloudflare Workers・任意）

パスワード付きでWebに公開できます。Supabaseへの読み書きはWorkerが中継するため、接続キーはブラウザに渡りません。公開されるのは `worker/build.mjs` が `dist/` にコピーする画面用ファイルだけで、CSVや `supabase-config.js` は含まれません。

初回だけ、次の手順で準備します。

```
npm install
npx wrangler login
npx wrangler secret put APP_PASSWORD
npx wrangler secret put SUPABASE_URL
npx wrangler secret put SUPABASE_KEY
```

- `APP_PASSWORD`: ログイン用のパスワード。総当たりされても破られないよう長めにする
- `SUPABASE_URL` / `SUPABASE_KEY`: `supabase-config.js` の `url` / `key` と同じ値

デプロイは `npm run cf:deploy` です。完了すると https://stock-portfolio.card-lab.workers.dev で公開されます。

ローカルで確認するときは、同じ3項目を `.dev.vars` に書いてから `npm run cf:dev` を実行し、http://localhost:8787 を開きます。`.dev.vars` はGit管理外です。

## プライバシー

- Supabaseを設定しない場合、すべての処理はブラウザ内で完結します。外部サーバーへの通信は行いません（Webフォントの読み込みを除く）
- Supabaseを設定した場合のみ、資産推移と保有明細が自分のSupabaseプロジェクトへ送信されます
- 資産推移の記録はブラウザのlocalStorageに保存されます。「履歴クリア」ボタンでいつでも削除できます
- 保有明細CSVなどの個人データは `.gitignore` によりリポジトリへコミットされない設定になっています
