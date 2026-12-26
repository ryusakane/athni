# 取り込んだスキル（Claude Code が作業内容に合わせて自動で読み込みます）

各フォルダの `SKILL.md` の `description` に「いつ使うか」が書いてあり、Claude はそれを見て必要なときだけ中身を読みます。
外部リポジトリからそのままコピーしたものです。更新するときは取得元の同じフォルダを丸ごと差し替え、下の表のコミットを書き換えてください。

| スキル | 用途 | 取得元（コミット） | ライセンス |
|---|---|---|---|
| supabase | Supabase 全般（Auth、RLS、Edge Functions、CLI、MCP、障害調査） | supabase/agent-skills (c9be0e9) | MIT |
| supabase-postgres-best-practices | テーブル・マイグレーション・RLS・インデックス・SQL を書くとき | supabase/agent-skills (c9be0e9) | MIT |
| workers-best-practices | Cloudflare Worker のコードや設定を書く・見直すとき | cloudflare/skills (632f781) | Apache-2.0 |
| wrangler | wrangler コマンドでの開発・デプロイ・トラブル対応 | cloudflare/skills (632f781) | Apache-2.0 |
| react-best-practices | React / Next.js のページ・データ取得・性能 | vercel-labs/agent-skills (18e8440) | MIT（取得元 README 記載） |
| web-design-guidelines | UI・アクセシビリティの見直し | vercel-labs/agent-skills (18e8440) | MIT（取得元 README 記載） |
| frontend-design | 新しい画面のデザインを作る・作り直すとき | anthropics/skills (719bc4d) | Apache-2.0（LICENSE.txt） |
| webapp-testing | Playwright で画面を動かして確認・スクリーンショット | anthropics/skills (719bc4d) | Apache-2.0（LICENSE.txt） |
| stripe-best-practices | Stripe 決済（Checkout、サブスク、Webhook）を作るとき | stripe/ai (335fe82) | MIT |

取り込まなかったもの:
- `cloudflare/skills` の nextjs-on-cloudflare: vinext への移行を勧める内容で、今の静的アセット配信の構成と合わないため。
- Obscura（h4ckf0r0day/obscura）: Rust 製ヘッドレスブラウザ。データ収集はすでに Playwright と ryu の Mac で行っており、検出回避（stealth）機能はサイト規約上使わない方針のため。
