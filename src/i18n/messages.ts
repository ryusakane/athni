import type { Locale } from "./config";

// Strings for messages between coaches and students, and for notifications
// (supabase/migrations/0020_messages_notifications.sql). Kept apart from account.ts so this
// work and other account work don't edit the same file.

export type NotificationKind =
  | "message"
  | "profile_view"
  | "claim_decided"
  | "request_decided"
  | "coach_verification"
  | "roadmap_due";

export type NotificationRow = {
  id: string;
  kind: NotificationKind;
  data: Record<string, string | number | null>;
  about_student: string | null;
  read_at: string | null;
  created_at: string;
};

const s = (v: unknown) => (v == null ? "" : String(v));

const en = {
  messagesTitle: "Messages",
  notificationsTitle: "Notifications",
  back: "← My account",
  backToList: "← All messages",
  loading: "Loading…",
  none: "No messages yet.",
  noneStudent:
    "No messages yet. Coaches who see your profile can write to you from June 15 after your sophomore year. You can write to a coach any time.",
  newMessage: "New message",
  chooseCoach: "Coach",
  chooseCoachPlaceholder: "Choose a coach",
  noCoaches: "No verified coaches on AthNi yet.",
  coachesNote: "Only coaches AthNi has verified are listed.",
  write: "Write a message",
  send: "Send",
  sending: "Sending…",
  you: "You",
  unread: (n: number) => `${n} unread`,
  parentReadOnly: "Parents can read these messages. Only your child and the coach write in them.",
  parentLead: "Messages between your child and college coaches.",
  block: "Block this coach",
  unblock: "Unblock",
  blockedNotice: "This coach is blocked and cannot write here.",
  blockedCoach: "This student has blocked messages from you.",
  blockConfirm: "Block this coach? They will no longer be able to write to you.",
  privateNote: "Messages are private between you and the coach. Linked parents can read them.",
  contactFrom: (date: string) =>
    `NCAA rules: you can write to this student from ${date} (June 15 after their sophomore year).`,
  contactOpen: "NCAA rules: contact is open for this student (after June 15 of their sophomore year).",
  messageStudent: "Message",
  studentNotFound: "This student is not showing their profile to coaches.",
  errors: {
    not_verified: "Only verified coaches can send messages.",
    not_visible: "This student is not showing their profile to coaches.",
    too_early: (date: string) => `NCAA rules: you can write to this student from ${date}.`,
    no_grad_year: "This student has not entered a graduation year, so the NCAA contact date is unknown.",
    blocked: "This student has blocked messages from you.",
    not_allowed: "You can't send this message.",
    empty_or_long: "Write between 1 and 5,000 characters.",
  },
  // Notifications page
  markAllRead: "Mark all as read",
  noNotifications: "No notifications yet.",
  open: "Open",
  emailSetting: "Email me when I get a notification",
  emailSettingHint: "Messages, coach profile views, review results and roadmap reminders. The message text is not put in the email.",
  views: "Colleges whose coaches viewed the profile",
  viewsNone: "No coach has viewed the profile yet.",
  viewsLine: (date: string, days: number) => `Last ${date}${days > 1 ? ` · ${days} days` : ""}`,
  inboxMessages: "Messages",
  inboxNotifications: "Notifications",
  newCount: (n: number) => (n > 0 ? `${n} new` : "No new"),
  date: (iso: string) => new Date(iso).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" }),
  dateTime: (iso: string) =>
    new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }),
  notification: (n: NotificationRow, parent: boolean, step = ""): string => {
    const d = n.data;
    const child = parent && d.student ? s(d.student) : "";
    const college = s(d.college);
    switch (n.kind) {
      case "message":
        return d.sender_role === "coach"
          ? `${child ? `${child}: ` : ""}New message from ${s(d.from)} (${college})${Number(d.count) > 1 ? ` · ${d.count}` : ""}`
          : parent
            ? `${child} wrote to the coach at ${college}`
            : `New message from ${s(d.from)}${Number(d.count) > 1 ? ` · ${d.count}` : ""}`;
      case "profile_view":
        return `A coach from ${college} viewed ${child ? `${child}'s` : "your"} profile`;
      case "claim_decided":
        return `${child ? `${child}: ` : ""}"This is me" claim (${s(d.player)}) ${d.status === "approved" ? "approved" : "not approved"}${d.note ? ` · ${s(d.note)}` : ""}`;
      case "request_decided":
        return `${child ? `${child}: ` : ""}Tournament request (${s(d.tournament)}) ${d.status === "added" ? "added" : "not approved"}${d.note ? ` · ${s(d.note)}` : ""}`;
      case "coach_verification":
        return d.status === "verified" ? "Your coach account is verified" : "We could not verify your coach account";
      case "roadmap_due":
        return `${child ? `${child}: ` : ""}Roadmap: "${step}" is due by ${new Date(s(d.due)).toLocaleDateString("en-US", { year: "numeric", month: "long", timeZone: "UTC" })}`;
    }
  },
};

type MessagesDictionary = typeof en;

const ja: MessagesDictionary = {
  messagesTitle: "メッセージ",
  notificationsTitle: "お知らせ",
  back: "← マイページ",
  backToList: "← メッセージ一覧",
  loading: "読み込み中…",
  none: "まだメッセージはありません。",
  noneStudent:
    "まだメッセージはありません。プロフィールを見たコーチは、10年生（日本の高校1年生）が終わった6月15日から連絡できます。あなたからはいつでもコーチに送れます。",
  newMessage: "新しいメッセージ",
  chooseCoach: "コーチ",
  chooseCoachPlaceholder: "コーチを選ぶ",
  noCoaches: "AthNi で認証済みのコーチはまだいません。",
  coachesNote: "AthNi が確認した（認証済みの）コーチだけが表示されます。",
  write: "メッセージを書く",
  send: "送信",
  sending: "送信中…",
  you: "あなた",
  unread: (n: number) => `未読 ${n}`,
  parentReadOnly: "保護者はメッセージを読めます。書けるのはお子さまとコーチだけです。",
  parentLead: "お子さまと大学コーチのメッセージです。",
  block: "このコーチをブロック",
  unblock: "ブロックを解除",
  blockedNotice: "このコーチはブロック中で、ここに書けません。",
  blockedCoach: "この生徒はあなたからのメッセージをブロックしています。",
  blockConfirm: "このコーチをブロックしますか？ コーチはあなたにメッセージを送れなくなります。",
  privateNote: "メッセージはあなたとコーチの1対1です。連携した保護者も読めます。",
  contactFrom: (date: string) => `NCAA の規則により、この生徒には ${date} から送れます（10年生が終わった6月15日）。`,
  contactOpen: "NCAA の規則上、この生徒には連絡できます（10年生が終わった6月15日以降）。",
  messageStudent: "メッセージ",
  studentNotFound: "この生徒はコーチにプロフィールを公開していません。",
  errors: {
    not_verified: "メッセージを送れるのは認証済みのコーチだけです。",
    not_visible: "この生徒はコーチにプロフィールを公開していません。",
    too_early: (date: string) => `NCAA の規則により、この生徒には ${date} から送れます。`,
    no_grad_year: "この生徒は卒業年を入れていないため、NCAA の連絡解禁日がわかりません。",
    blocked: "この生徒はあなたからのメッセージをブロックしています。",
    not_allowed: "このメッセージは送れません。",
    empty_or_long: "1〜5,000文字で書いてください。",
  },
  markAllRead: "すべて既読にする",
  noNotifications: "お知らせはまだありません。",
  open: "開く",
  emailSetting: "お知らせをメールでも受け取る",
  emailSettingHint: "メッセージ、コーチのプロフィール閲覧、申請の結果、ロードマップの期限。メッセージの本文はメールに入りません。",
  views: "プロフィールを見たコーチの大学",
  viewsNone: "まだコーチはプロフィールを見ていません。",
  viewsLine: (date: string, days: number) => `最終 ${date}${days > 1 ? ` · ${days}日` : ""}`,
  inboxMessages: "メッセージ",
  inboxNotifications: "お知らせ",
  newCount: (n: number) => (n > 0 ? `新着 ${n}件` : "新着なし"),
  date: (iso: string) => new Date(iso).toLocaleDateString("ja-JP", { year: "numeric", month: "long", day: "numeric" }),
  dateTime: (iso: string) =>
    new Date(iso).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }),
  notification: (n: NotificationRow, parent: boolean, step = ""): string => {
    const d = n.data;
    const child = parent && d.student ? `${s(d.student)}さん` : "";
    const college = s(d.college_ja) || s(d.college);
    switch (n.kind) {
      case "message":
        return d.sender_role === "coach"
          ? `${child ? `${child}に` : ""}${college}の${s(d.from)}コーチからメッセージ${Number(d.count) > 1 ? `（${d.count}件）` : ""}`
          : parent
            ? `${child}が${college}のコーチにメッセージを送りました`
            : `${s(d.from)}さんからメッセージ${Number(d.count) > 1 ? `（${d.count}件）` : ""}`;
      case "profile_view":
        return `${college}のコーチが${child ? `${child}の` : ""}プロフィールを見ました`;
      case "claim_decided":
        return `${child ? `${child}の` : ""}「これは自分です」の申請（${s(d.player)}）が${d.status === "approved" ? "承認されました" : "承認されませんでした"}${d.note ? `（${s(d.note)}）` : ""}`;
      case "request_decided":
        return `${child ? `${child}の` : ""}大会成績の申請（${s(d.tournament)}）${d.status === "added" ? "を追加しました" : "は承認されませんでした"}${d.note ? `（${s(d.note)}）` : ""}`;
      case "coach_verification":
        return d.status === "verified" ? "コーチアカウントが認証されました" : "コーチアカウントを認証できませんでした";
      case "roadmap_due": {
        const due = new Date(s(d.due));
        return `${child ? `${child}の` : ""}ロードマップ「${step}」の目安は${due.getUTCFullYear()}年${due.getUTCMonth() + 1}月です`;
      }
    }
  },
};

const dictionaries: Record<Locale, MessagesDictionary> = { en, ja };

export const getMessagesDictionary = (locale: Locale) => dictionaries[locale];
