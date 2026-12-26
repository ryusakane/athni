"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { Locale } from "@/i18n/config";
import { getAccountDictionary } from "@/i18n/account";
import { getMessagesDictionary, type NotificationRow } from "@/i18n/messages";
import { getRoadmapDictionary, type StepKey } from "@/i18n/roadmap";
import { getSupabase } from "@/lib/supabase/client";
import type { Role } from "@/lib/supabase/account-types";
import { Shell } from "./signup-form";
import { Notice, Section, secondaryButtonClass } from "./ui";
import { useAccount } from "./use-account";

// Notifications (0020_messages_notifications.sql): messages, coach profile views, review
// decisions and roadmap reminders. Also the email on/off switch and, for students and parents,
// the colleges whose coaches viewed the profile.

export function NotificationsApp({ lang }: { lang: Locale }) {
  const t = getAccountDictionary(lang);
  const m = getMessagesDictionary(lang);
  const account = useAccount();

  if (account.status === "disabled") return <Shell title={m.notificationsTitle}><Notice>{t.notConfigured}</Notice></Shell>;
  if (account.status === "loading") return <Shell title={m.notificationsTitle}>{m.loading}</Shell>;
  if (account.status !== "signedIn" || !account.profile) {
    return (
      <Shell title={m.notificationsTitle}>
        <Notice>
          {t.account.needLogin}{" "}
          <Link href={`/${lang}/login/`} className="underline">
            {t.nav.login}
          </Link>
        </Notice>
      </Shell>
    );
  }
  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <Link href={`/${lang}/account/`} className="text-sm text-foreground/70 hover:underline">
        {m.back}
      </Link>
      <h1 className="mt-2 text-3xl font-bold tracking-tight">{m.notificationsTitle}</h1>
      <div className="mt-8 space-y-6">
        <NotificationList lang={lang} role={account.profile.role} />
        {(account.profile.role === "student" || account.profile.role === "parent") && (
          <ProfileViews lang={lang} me={account.profile.id} role={account.profile.role} />
        )}
        <EmailSetting lang={lang} me={account.profile.id} />
      </div>
    </div>
  );
}

// Where a notification leads on the site.
export function notificationHref(lang: Locale, n: NotificationRow) {
  const child = n.about_student ? `student=${n.about_student}` : "";
  const q = (...parts: string[]) => {
    const query = parts.filter(Boolean).join("&");
    return query ? `?${query}` : "";
  };
  switch (n.kind) {
    case "message":
      return `/${lang}/account/messages/${q(`c=${n.data.conversation_id}`, child)}`;
    case "claim_decided":
    case "request_decided":
      return `/${lang}/account/golf/${q(child)}`;
    case "roadmap_due":
      return `/${lang}/account/roadmap/${q(child)}`;
    default:
      return null;
  }
}

function NotificationList({ lang, role }: { lang: Locale; role: Role }) {
  const m = getMessagesDictionary(lang);
  const r = getRoadmapDictionary(lang);
  const [rows, setRows] = useState<NotificationRow[] | null>(null);

  const load = useCallback(async () => {
    const { data } = await getSupabase()
      .from("notifications")
      .select("id, kind, data, about_student, read_at, created_at")
      .order("created_at", { ascending: false })
      .limit(100);
    setRows((data ?? []) as NotificationRow[]);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    load();
  }, [load]);

  async function markAll() {
    await getSupabase().rpc("mark_notifications_read", {});
    load();
  }

  if (!rows) return <p className="text-sm">{m.loading}</p>;
  const unread = rows.some((n) => !n.read_at);
  return (
    <Section title={m.notificationsTitle}>
      {rows.length === 0 ? (
        <p className="text-sm text-foreground/70">{m.noNotifications}</p>
      ) : (
        <ul className="divide-y divide-black/5 text-sm dark:divide-white/10">
          {rows.map((n) => {
            const href = notificationHref(lang, n);
            const step = n.kind === "roadmap_due" ? r.steps[n.data.step as StepKey]?.title : null;
            const text = m.notification(n, role === "parent", step ?? "");
            return (
              <li key={n.id} className="flex items-start justify-between gap-4 py-3">
                <div>
                  <p className={n.read_at ? "text-foreground/70" : "font-semibold"}>
                    {!n.read_at && <span className="mr-2 inline-block h-2 w-2 rounded-full bg-blue-600 align-middle" aria-hidden="true" />}
                    {text}
                  </p>
                  <p className="text-xs text-foreground/50">{m.dateTime(n.created_at)}</p>
                </div>
                {href && (
                  <Link
                    href={href}
                    onClick={() => getSupabase().rpc("mark_notifications_read", { ids: [n.id] })}
                    className="shrink-0 text-xs underline"
                  >
                    {m.open}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {unread && (
        <button type="button" onClick={markAll} className={secondaryButtonClass}>
          {m.markAllRead}
        </button>
      )}
    </Section>
  );
}

type ViewRow = { college: string; college_ja: string | null; last_viewed: string; days: number };

function ProfileViews({ lang, me, role }: { lang: Locale; me: string; role: "student" | "parent" }) {
  const m = getMessagesDictionary(lang);
  const [groups, setGroups] = useState<{ name: string | null; rows: ViewRow[] }[] | null>(null);

  useEffect(() => {
    (async () => {
      const supabase = getSupabase();
      if (role === "student") {
        const { data } = await supabase.rpc("my_profile_views", {});
        setGroups([{ name: null, rows: (data ?? []) as ViewRow[] }]);
        return;
      }
      const { data: links } = await supabase.from("guardian_links").select("student_id").eq("parent_id", me);
      const ids = (links ?? []).map((l) => l.student_id as string);
      const { data: names } = ids.length ? await supabase.from("profiles").select("id, display_name").in("id", ids) : { data: [] };
      const nameOf = new Map((names ?? []).map((p) => [p.id as string, p.display_name as string]));
      const out = await Promise.all(
        ids.map(async (id) => {
          const { data } = await supabase.rpc("my_profile_views", { for_student: id });
          return { name: nameOf.get(id) ?? "", rows: (data ?? []) as ViewRow[] };
        }),
      );
      setGroups(out);
    })();
  }, [me, role]);

  if (!groups || groups.length === 0) return null;
  return (
    <Section title={m.views}>
      {groups.map((g, i) => (
        <div key={i} className="space-y-2">
          {g.name && <h3 className="text-sm font-semibold">{g.name}</h3>}
          {g.rows.length === 0 ? (
            <p className="text-sm text-foreground/70">{m.viewsNone}</p>
          ) : (
            <ul className="divide-y divide-black/5 text-sm dark:divide-white/10">
              {g.rows.map((v) => (
                <li key={v.college} className="flex justify-between gap-4 py-2">
                  <span className="font-medium">{(lang === "ja" ? v.college_ja : null) || v.college}</span>
                  <span className="text-foreground/60">{m.viewsLine(m.date(v.last_viewed), v.days)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </Section>
  );
}

function EmailSetting({ lang, me }: { lang: Locale; me: string }) {
  const m = getMessagesDictionary(lang);
  const [on, setOn] = useState<boolean | null>(null);

  useEffect(() => {
    getSupabase()
      .from("profiles")
      .select("email_notifications")
      .eq("id", me)
      .single()
      .then(({ data }) => setOn(Boolean(data?.email_notifications)));
  }, [me]);

  async function toggle(next: boolean) {
    setOn(next);
    const { error } = await getSupabase().from("profiles").update({ email_notifications: next }).eq("id", me);
    if (error) setOn(!next);
  }

  if (on === null) return null;
  return (
    <Section title={m.emailSetting}>
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" checked={on} onChange={(e) => toggle(e.target.checked)} className="mt-1" />
        <span>
          <span className="block font-medium">{m.emailSetting}</span>
          <span className="block text-xs text-foreground/60">{m.emailSettingHint}</span>
        </span>
      </label>
    </Section>
  );
}

// Two links at the top of the account home with the count of unread notifications.
export function InboxLinks({ lang, studentQuery = "" }: { lang: Locale; studentQuery?: string }) {
  const m = getMessagesDictionary(lang);
  const [counts, setCounts] = useState<{ messages: number; other: number } | null>(null);

  useEffect(() => {
    getSupabase()
      .from("notifications")
      .select("kind")
      .is("read_at", null)
      .limit(500)
      .then(({ data }) => {
        const rows = (data ?? []) as { kind: string }[];
        const messages = rows.filter((r) => r.kind === "message").length;
        setCounts({ messages, other: rows.length - messages });
      });
  }, []);

  const tile = (href: string, title: string, n: number | undefined) => (
    <Link
      href={href}
      className="flex items-center justify-between rounded-lg border border-black/10 px-4 py-3 text-sm transition hover:border-foreground/40 dark:border-white/10"
    >
      <span className="font-semibold">{title}</span>
      <span className={n ? "rounded bg-blue-600 px-1.5 py-0.5 text-xs text-white" : "text-xs text-foreground/50"}>
        {n === undefined ? "" : m.newCount(n)}
      </span>
    </Link>
  );

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {tile(`/${lang}/account/messages/${studentQuery}`, m.inboxMessages, counts?.messages)}
      {tile(`/${lang}/account/notifications/`, m.inboxNotifications, counts?.other)}
    </div>
  );
}
