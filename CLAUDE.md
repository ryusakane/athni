@AGENTS.md

# AthNi

`docs/overview.md` はサービス・サイト構成・データ・アカウントと本人確認・運営作業の全体説明です。
ページ、データ、DB（`supabase/migrations/`）、アカウントの権限、運用ルールを変えるPRでは、同じPRで `docs/overview.md` の該当箇所と「最終更新」を更新してください。

## スキルの使い分け

`.claude/skills/` のスキルは作業内容に合わせて自動で読み込まれます（一覧と取得元は `.claude/skills/README.md`）。
- DB・SQL・マイグレーション・RLS: `supabase-postgres-best-practices`。Supabase の Auth・Edge Functions・障害調査: `supabase`
- ページや React の実装: `react-best-practices`。新しい画面のデザイン: `frontend-design`。UI の見直し: `web-design-guidelines`
- 画面の動作確認やスクリーンショット: `webapp-testing`
- Worker（`worker/`、`wrangler.jsonc`）: `workers-best-practices`、`wrangler`
- 決済: `stripe-best-practices`

スキルの勧めでも、次は ryu の判断なしに行わないでください: vinext・OpenNext・`cf` CLI への移行、Vercel など別ホスティングへの移行、有料プランや有料サービスの追加（費用は最小限の方針）。
