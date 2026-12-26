// Emails the notifications the site has queued (table notifications, migration
// 0020_messages_notifications.sql). Called every 5 minutes by pg_cron (private.kick_email_sender)
// with the vault token in the x-notify-token header; the token is checked in the database.
//
// Mail goes out through Google Workspace SMTP (smtp.gmail.com:465; Edge Functions block ports
// 25 and 587) as noreply@athtouni.com. Secrets (Supabase → Edge Functions → Secrets):
//   SMTP_PASSWORD  app password of the Workspace account that has the noreply@ alias (required)
//   SMTP_USER      that account (default ryu@athtouni.com)
//   SMTP_FROM      sender (default "AthNi <noreply@athtouni.com>")
// Until SMTP_PASSWORD is set nothing is sent and notifications stay on the site only.
// Message text is never put in an email (parents get these too); the email links to the site.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@6";

type Row = {
  id: string;
  email: string;
  locale: "en" | "ja";
  role: "student" | "parent" | "coach" | "hs_coach";
  kind: "message" | "profile_view" | "claim_decided" | "request_decided" | "coach_verification" | "roadmap_due";
  data: Record<string, string | number | null>;
};

const SITE = "https://athtouni.com";

const stepTitles: Record<string, { en: string; ja: string }> = {
  goal: { en: "Decide when and where you want to play", ja: "いつ、どのレベルでプレーしたいか決める" },
  grades: { en: "Keep your school grades up", ja: "学校の成績を保つ" },
  english: { en: "Study English and take a test", ja: "英語を勉強して、テストを受ける" },
  results: { en: "Play tournaments and build a record", ja: "大会に出て、記録を残す" },
  ncaa: { en: "Register with the NCAA Eligibility Center", ja: "NCAA Eligibility Center に登録する" },
  profile: { en: "Finish your AthNi profile and show it to coaches", ja: "AthNi のプロフィールを仕上げて、コーチに公開する" },
  video: { en: "Make a swing video", ja: "スイング動画を作る" },
  list: { en: "Make a list of colleges", ja: "志望校リストを作る" },
  contact: { en: "Contact coaches", ja: "コーチに連絡する" },
  visits: { en: "Visit colleges or meet online", ja: "大学を訪問する、またはオンラインで話す" },
  tests: { en: "Take the SAT or ACT if your colleges need it", ja: "必要なら SAT か ACT を受ける" },
  offer: { en: "Get an offer", ja: "オファーをもらう" },
  commit: { en: "Choose your college and sign", ja: "進学先を決めて署名する" },
  apply: { en: "Apply for admission", ja: "大学に出願する" },
  i20: { en: "Get your Form I-20", ja: "I-20 を受け取る" },
  visa: { en: "Get your F-1 student visa", ja: "F-1 学生ビザを取る" },
  documents: { en: "Send final documents to the NCAA", ja: "最終書類を NCAA に送る" },
  arrive: { en: "Move to the US and start college", ja: "渡米して入学する" },
};

const s = (v: unknown) => (v == null ? "" : String(v));

// Subject, body lines and the page to open, in the recipient's language.
function compose(row: Row): { subject: string; lines: string[]; path: string } {
  const ja = row.locale === "ja";
  const d = row.data;
  const parent = row.role === "parent";
  const child = parent && d.student ? (ja ? `${s(d.student)}さん` : s(d.student)) : "";
  const college = ja ? s(d.college_ja) || s(d.college) : s(d.college);
  const studentQuery = parent && d.student_id ? `?student=${s(d.student_id)}` : "";

  switch (row.kind) {
    case "message": {
      const fromCoach = d.sender_role === "coach";
      const who = fromCoach
        ? ja ? `${college}の${s(d.from)}コーチ` : `${s(d.from)} (${college})`
        : s(d.from);
      const count = Number(d.count ?? 1);
      const path = `/${row.locale}/account/messages/?c=${s(d.conversation_id)}${parent && d.student_id ? `&student=${s(d.student_id)}` : ""}`;
      if (ja) {
        const many = count > 1 ? `（${count}件）` : "";
        const line = !parent
          ? `${who}から新しいメッセージが届いています${many}。`
          : fromCoach
            ? `${child}に${who}から新しいメッセージが届いています${many}。`
            : `${child}が${college}のコーチにメッセージを送りました${many}。`;
        return { subject: parent && !fromCoach ? `${child}が${college}のコーチにメッセージを送りました` : `${who}から新しいメッセージ`, lines: [line, "AthNi にログインして読んでください。"], path };
      }
      const many = count > 1 ? ` (${count})` : "";
      const line = !parent
        ? `You have a new message from ${who}${many}.`
        : fromCoach
          ? `${child} has a new message from ${who}${many}.`
          : `${child} sent a message to the coach at ${college}${many}.`;
      return { subject: parent && !fromCoach ? `${child} wrote to the coach at ${college}` : `New message from ${who}`, lines: [line, "Log in to AthNi to read it."], path };
    }
    case "profile_view":
      return ja
        ? {
            subject: `${college}のコーチが${parent ? `${child}の` : ""}プロフィールを見ました`,
            lines: [`${college}のコーチが${parent ? `${child}の` : ""}プロフィールを見ました。`, "志望校リストに入っていなければ、追加して連絡してみましょう。"],
            path: `/${row.locale}/account/notifications/`,
          }
        : {
            subject: `A coach from ${college} viewed ${parent ? `${child}'s` : "your"} profile`,
            lines: [`A coach from ${college} viewed ${parent ? `${child}'s` : "your"} profile.`, "If the college is not on your list yet, add it and write to the coach."],
            path: `/${row.locale}/account/notifications/`,
          };
    case "claim_decided": {
      const ok = d.status === "approved";
      const note = s(d.note);
      return ja
        ? {
            subject: ok ? "成績の申請が承認されました" : "成績の申請が承認されませんでした",
            lines: [
              `${child ? `${child}の` : ""}「これは自分です」の申請（${s(d.player)}）が${ok ? "承認され、成績がプロフィールに付きました" : "承認されませんでした"}。`,
              ...(note ? [`運営から: ${note}`] : []),
            ],
            path: `/${row.locale}/account/golf/${studentQuery}`,
          }
        : {
            subject: ok ? "Your results claim was approved" : "Your results claim was not approved",
            lines: [
              `${child ? `${child}'s` : "Your"} "This is me" claim (${s(d.player)}) was ${ok ? "approved; the results are now on the profile" : "not approved"}.`,
              ...(note ? [`Note from AthNi: ${note}`] : []),
            ],
            path: `/${row.locale}/account/golf/${studentQuery}`,
          };
    }
    case "request_decided": {
      const ok = d.status === "added";
      const note = s(d.note);
      return ja
        ? {
            subject: ok ? "大会成績を追加しました" : "大会成績の申請が承認されませんでした",
            lines: [
              `${child ? `${child}の` : ""}申請（${s(d.tournament)}）${ok ? "の大会成績を追加しました" : "は承認されませんでした"}。`,
              ...(note ? [`運営から: ${note}`] : []),
            ],
            path: `/${row.locale}/account/golf/${studentQuery}`,
          }
        : {
            subject: ok ? "Your tournament result was added" : "Your tournament request was not approved",
            lines: [
              `${child ? `${child}'s` : "Your"} request (${s(d.tournament)}) was ${ok ? "added" : "not approved"}.`,
              ...(note ? [`Note from AthNi: ${note}`] : []),
            ],
            path: `/${row.locale}/account/golf/${studentQuery}`,
          };
    }
    case "coach_verification": {
      const ok = d.status === "verified";
      return ja
        ? {
            subject: ok ? "コーチアカウントが認証されました" : "コーチアカウントを認証できませんでした",
            lines: [ok ? "公開している生徒のプロフィールを見て、メッセージを送れるようになりました。" : "お心当たりがない場合は info@athtouni.com にご連絡ください。"],
            path: `/${row.locale}/account/`,
          }
        : {
            subject: ok ? "Your coach account is verified" : "We could not verify your coach account",
            lines: [ok ? "You can now see students who show their profile to coaches and send them messages." : "If you think this is a mistake, write to info@athtouni.com."],
            path: `/${row.locale}/account/`,
          };
    }
    case "roadmap_due": {
      const title = stepTitles[s(d.step)]?.[row.locale] ?? s(d.step);
      const due = new Date(s(d.due));
      const when = ja ? `${due.getUTCFullYear()}年${due.getUTCMonth() + 1}月` : due.toLocaleDateString("en-US", { year: "numeric", month: "long", timeZone: "UTC" });
      return ja
        ? {
            subject: `ロードマップ: 「${title}」の目安は${when}です`,
            lines: [`${child ? `${child}の` : ""}ロードマップの「${title}」は、${when}までが目安です。`, "終わっていたら、ロードマップで「完了にする」を押してください。"],
            path: `/${row.locale}/account/roadmap/${studentQuery}`,
          }
        : {
            subject: `Roadmap: "${title}" is due by ${when}`,
            lines: [`${child ? `${child}'s` : "Your"} roadmap step "${title}" is due by ${when}.`, "If it is done, mark it done on the roadmap."],
            path: `/${row.locale}/account/roadmap/${studentQuery}`,
          };
    }
  }
}

function render(row: Row) {
  const { subject, lines, path } = compose(row);
  const ja = row.locale === "ja";
  const url = `${SITE}${path}`;
  const footer = ja
    ? "このメールは AthNi の通知です。お知らせのページでメール通知を止められます。"
    : "This is a notification from AthNi. You can turn email notifications off on the notifications page.";
  const settings = `${SITE}/${row.locale}/account/notifications/`;
  const text = [...lines, "", url, "", "—", footer, settings].join("\n");
  const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const html = `<div style="font-family:sans-serif;font-size:15px;line-height:1.6;color:#111">
${lines.map((l) => `<p>${esc(l)}</p>`).join("\n")}
<p><a href="${esc(url)}" style="display:inline-block;background:#111;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">${ja ? "AthNi で開く" : "Open AthNi"}</a></p>
<p style="color:#666;font-size:12px">${esc(footer)}<br><a href="${esc(settings)}" style="color:#666">${esc(settings)}</a></p>
</div>`;
  return { subject: `[AthNi] ${subject}`, text, html };
}

Deno.serve(async (req) => {
  const token = req.headers.get("x-notify-token") ?? "";
  const password = Deno.env.get("SMTP_PASSWORD");
  if (!token) return new Response("missing token", { status: 401 });
  if (!password) return Response.json({ sent: 0, note: "SMTP_PASSWORD not set" });

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
  const { data, error } = await db.rpc("take_notification_emails", { token, max_rows: 50 });
  if (error) return new Response(error.message, { status: 403 });
  const rows = (data ?? []) as Row[];
  if (rows.length === 0) return Response.json({ sent: 0 });

  const transport = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user: Deno.env.get("SMTP_USER") ?? "ryu@athtouni.com", pass: password },
  });
  const from = Deno.env.get("SMTP_FROM") ?? "AthNi <noreply@athtouni.com>";

  const sent: string[] = [];
  const failed: string[] = [];
  for (const row of rows) {
    try {
      await transport.sendMail({ from, to: row.email, ...render(row) });
      sent.push(row.id);
    } catch (e) {
      console.error("send failed", row.id, e instanceof Error ? e.message : e);
      failed.push(row.id);
    }
  }
  await db.rpc("finish_notification_emails", { token, sent, failed });
  return Response.json({ sent: sent.length, failed: failed.length });
});
