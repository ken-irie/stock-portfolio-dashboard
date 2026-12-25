# デザイン刷新（明るいカラフル） Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans（このセッションで直接実装する）。

**Goal:** 画面を、明るい背景・丸角・紫基調の家計アプリ風にする。

**Architecture:** 構造と機能は変えず、`style.css` とJSに直接書かれた色を差し替える。`#summary` だけ画面上部へ移す。

**Tech Stack:** 素のHTML / CSS / JavaScript（ライブラリ・ビルド手順の追加なし）

**Spec:** `docs/superpowers/specs/2026-12-25-colorful-restyle-design.md`

## Global Constraints

- 色: 背景 `#eef0fb` / カード `#fff` / 文字 `#23254a` / 補助 `#7b7e9e` / 線 `#e8e9f4` / 基調 `#5b5bf0` / 益 `#0e9463` / 損 `#dd3355`
- フォント: `"M PLUS Rounded 1c"`
- 機能、データ、保存先は変えない。データを消す操作はしない
- CSS/JSを変えたら `?v=20261225a` にする

## Review Focus

- 明るい背景で文字が消えないこと（JSに直書きの白っぽい色）
- 約1000px幅で金額と銘柄名が切れないこと
- スマホ幅（375px）で横スクロールが出ないこと
- データ未読み込み時の表示が読めること
- 暗い色の残り（ツールチップ、モーダル、子の行、日付選択）がないこと

## Task 1: CSSとHTML
- [ ] `style.css` を上の色で書き直す（セレクタは維持）
- [ ] `portfolio_app.html`: `#summary` を `.sec-head` の直後へ移し、フォントと `?v=` を更新する

## Task 2: JSとログイン画面の色
- [ ] `app.js` / `assets.js`: パレット、SVGの文字・軸・線の色を明るい背景向けにする
- [ ] `worker/login.html` を同じ色にする

## Task 3: 確認
- [ ] `test/assets.test.html` と `test/supabase.test.html` が通ること
- [ ] PC幅・約1000px・375px で3タブ、ツリーマップ、ツールチップ、貼り付けモーダルを表示して確認する
