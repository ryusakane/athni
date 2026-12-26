"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import type { Locale } from "@/i18n/config";
import { getAdminDictionary, type AdminDictionary } from "@/i18n/admin";
import { authEnabled, getSupabase } from "@/lib/supabase/client";
import { useAccount } from "@/components/account/use-account";
import { buttonClass, Field, Input, Notice, PasswordInput, secondaryButtonClass } from "@/components/account/ui";

// Staff review screen. Everything is read and decided through the admin_* functions of
// supabase/migrations/0021_admin_review.sql, which check that the caller is an admin.

type Tab = "claims" | "requests" | "coaches";
type Which = "pending" | "done";

type Person = {
  id: string;
  email: string | null;
  display_name: string;
  name_ja: string | null;
  name_en: string | null;
  name_kana: string | null;
  graduation_year: number | null;
  birth_date?: string | null;
  country: string | null;
  prefecture: string | null;
  school_name: string | null;
};

type Claim = {
  id: string;
  status: string;
  source: string;
  note: string | null;
  evidence_url: string | null;
  reviewer_note: string | null;
  reviewed_at: string | null;
  created_at: string;
  student: Person;
  player: {
    id: string;
    name_ja: string;
    name_en: string | null;
    name_kana: string | null;
    gender: string;
    graduation_year: number | null;
    prefecture: string | null;
    school_ja: string | null;
    results: number;
  };
  excluded: { result_id: string; tournament: string; start_date: string; position: number | null; total_score: number | null }[];
  others: { claim_id: string; status: string; display_name: string; email: string | null }[];
};

type ResultRequest = {
  id: string;
  status: string;
  tournament_name: string;
  start_date: string | null;
  venue: string | null;
  position: string | null;
  scores: string | null;
  source_url: string | null;
  note: string | null;
  reviewer_note: string | null;
  reviewed_at: string | null;
  created_at: string;
  student: Person;
  players: { id: string; name_ja: string; status: string }[];
};

type Coach = {
  user_id: string;
  status: string;
  method: string | null;
  verified_at: string | null;
  college_name: string | null;
  title: string | null;
  display_name: string;
  email: string | null;
  email_confirmed: boolean;
  created_at: string;
  invited_by: string | null;
  domain_matches: { name: string; title: string | null; email: string }[];
  last_note: string | null;
};

type Counts = { claims: number; result_requests: number; coaches: number };

const fmtDate = (value: string | null | undefined) => (value ? value.slice(0, 10) : "");

// Only open links that are plain web addresses (the values come from users).
const safeUrl = (value: string | null) => (value && /^https?:\/\//i.test(value) ? value : null);

export function AdminApp({ lang }: { lang: Locale }) {
  const t = getAdminDictionary(lang);
  const account = useAccount();
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const userId = account.status === "signedIn" ? account.session.user.id : null;

  useEffect(() => {
    if (!userId) return;
    let live = true;
    getSupabase()
      .rpc("am_i_admin")
      .then(({ data }) => {
        if (live) setIsAdmin(data === true);
      });
    return () => {
      live = false;
    };
  }, [userId]);

  if (!authEnabled || account.status === "disabled") return <Frame t={t}><Notice>{t.notConfigured}</Notice></Frame>;
  if (account.status === "loading") return <Frame t={t}>{t.loading}</Frame>;
  if (account.status !== "signedIn") return <AdminLogin t={t} lang={lang} />;
  if (isAdmin === null) return <Frame t={t}>{t.loading}</Frame>;

  const logout = async () => {
    await getSupabase().auth.signOut();
    setIsAdmin(null);
  };
  const who = (
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-foreground/60">
      <span>{t.signedInAs(account.session.user.email ?? "")}</span>
      <button type="button" onClick={logout} className={secondaryButtonClass}>
        {t.logout}
      </button>
    </div>
  );

  if (!isAdmin) {
    return (
      <Frame t={t}>
        <div className="space-y-4">
          <Notice tone="error">{t.notAdmin}</Notice>
          {who}
        </div>
      </Frame>
    );
  }
  return (
    <Frame t={t} wide>
      {who}
      <p className="mt-2 text-sm text-foreground/70">{t.lead}</p>
      <Queues t={t} lang={lang} />
    </Frame>
  );
}

function Frame({ t, wide, children }: { t: AdminDictionary; wide?: boolean; children: ReactNode }) {
  return (
    <div className={`mx-auto px-4 py-12 ${wide ? "max-w-5xl" : "max-w-3xl"}`}>
      <h1 className="text-3xl font-bold tracking-tight">{t.title}</h1>
      <div className="mt-6">{children}</div>
    </div>
  );
}

function AdminLogin({ t, lang }: { t: AdminDictionary; lang: Locale }) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    setPending(true);
    setMessage(null);
    const supabase = getSupabase();
    if (mode === "login") {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      setPending(false);
      if (error) setMessage({ tone: "error", text: t.login.failed });
      return;
    }
    // handle_new_user() accepts role 'admin' only for emails on private.admin_emails.
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: `${window.location.origin}/${lang}/admin/`,
        data: { role: "admin", display_name: String(form.get("name") ?? "").trim(), locale: lang },
      },
    });
    setPending(false);
    // An existing email comes back without identities and without an error.
    if (error || !data.user || data.user.identities?.length === 0) {
      setMessage({ tone: "error", text: t.login.signupFailed });
    } else {
      setMessage({ tone: "success", text: t.login.checkEmail(email) });
    }
  }

  return (
    <Frame t={t}>
      <h2 className="text-lg font-semibold">{mode === "login" ? t.login.title : t.login.signupTitle}</h2>
      {mode === "signup" && <p className="mt-1 text-sm text-foreground/70">{t.login.signupLead}</p>}
      <form onSubmit={onSubmit} className="mt-4 max-w-md space-y-4">
        {mode === "signup" && (
          <Field label={t.login.name}>
            <Input name="name" required autoComplete="name" />
          </Field>
        )}
        <Field label={t.login.email}>
          <Input name="email" type="email" required autoComplete="email" />
        </Field>
        <Field label={t.login.password}>
          <PasswordInput
            name="password"
            required
            minLength={mode === "signup" ? 8 : undefined}
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            showLabel={t.login.showPassword}
            hideLabel={t.login.hidePassword}
          />
        </Field>
        {message && <Notice tone={message.tone}>{message.text}</Notice>}
        <div className="flex flex-wrap items-center gap-4">
          <button type="submit" disabled={pending} className={buttonClass}>
            {mode === "login" ? t.login.submit : t.login.signupSubmit}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode(mode === "login" ? "signup" : "login");
              setMessage(null);
            }}
            className="text-sm underline"
          >
            {mode === "login" ? t.login.toSignup : t.login.toLogin}
          </button>
        </div>
      </form>
    </Frame>
  );
}

const listFn: Record<Tab, string> = {
  claims: "admin_list_claims",
  requests: "admin_list_result_requests",
  coaches: "admin_list_coaches",
};

function Queues({ t, lang }: { t: AdminDictionary; lang: Locale }) {
  const [tab, setTab] = useState<Tab>("claims");
  const [which, setWhich] = useState<Which>("pending");
  // Rows are kept with the queue they came from, so a tab switch never shows one queue's rows
  // in another queue's cards before the new list arrives.
  const [loaded, setLoaded] = useState<{ key: string; rows: unknown[] } | null>(null);
  const key = `${tab}:${which}`;
  const rows = loaded?.key === key ? loaded.rows : null;
  const [counts, setCounts] = useState<Counts | null>(null);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    const supabase = getSupabase();
    const [list, count] = await Promise.all([
      supabase.rpc(listFn[tab], { which }),
      supabase.rpc("admin_pending_counts"),
    ]);
    setError(Boolean(list.error || count.error));
    setLoaded({ key: `${tab}:${which}`, rows: (list.data as unknown[] | null) ?? [] });
    if (count.data) setCounts(count.data as Counts);
  }, [tab, which]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set after the fetch resolves
    load();
  }, [load]);

  const countOf: Record<Tab, number | undefined> = {
    claims: counts?.claims,
    requests: counts?.result_requests,
    coaches: counts?.coaches,
  };

  return (
    <div className="mt-6">
      <div role="tablist" className="flex flex-wrap gap-2 border-b border-black/10 dark:border-white/10">
        {(Object.keys(listFn) as Tab[]).map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${
              tab === key ? "border-foreground" : "border-transparent text-foreground/60 hover:text-foreground"
            }`}
          >
            {t.tabs[key]}
            {countOf[key] ? (
              <span className="ml-2 rounded-full bg-red-600 px-2 py-0.5 text-xs text-white">{countOf[key]}</span>
            ) : null}
          </button>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          {(["pending", "done"] as Which[]).map((w) => (
            <button
              key={w}
              type="button"
              aria-pressed={which === w}
              onClick={() => setWhich(w)}
              className={`${secondaryButtonClass} ${which === w ? "bg-foreground/10 font-medium" : ""}`}
            >
              {t.which[w]}
            </button>
          ))}
        </div>
        <button type="button" onClick={load} className={secondaryButtonClass}>
          {t.refresh}
        </button>
      </div>
      <div className="mt-4 space-y-4">
        {error && <Notice tone="error">{t.error}</Notice>}
        {rows === null ? (
          <p className="text-sm">{t.loading}</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-foreground/60">{t.empty}</p>
        ) : tab === "claims" ? (
          (rows as Claim[]).map((row) => <ClaimCard key={row.id} t={t} lang={lang} row={row} onDone={load} />)
        ) : tab === "requests" ? (
          (rows as ResultRequest[]).map((row) => <RequestCard key={row.id} t={t} lang={lang} row={row} onDone={load} />)
        ) : (
          (rows as Coach[]).map((row) => <CoachCard key={row.user_id} t={t} row={row} onDone={load} />)
        )}
      </div>
    </div>
  );
}

// ---- Cards ---------------------------------------------------------------------------------

function Card({ children }: { children: ReactNode }) {
  return <article className="rounded-lg border border-black/10 p-5 dark:border-white/10">{children}</article>;
}

function StatusBadge({ t, status }: { t: AdminDictionary; status: string }) {
  const color =
    status === "pending"
      ? "bg-yellow-500/15 text-yellow-800 dark:text-yellow-300"
      : status === "rejected"
        ? "bg-red-500/10 text-red-700 dark:text-red-300"
        : "bg-green-500/10 text-green-800 dark:text-green-300";
  return <span className={`rounded px-2 py-0.5 text-xs font-medium ${color}`}>{t.status[status] ?? status}</span>;
}

function Facts({ items }: { items: [string, ReactNode][] }) {
  const shown = items.filter(([, v]) => v !== null && v !== undefined && v !== "");
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
      {shown.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-foreground/60">{k}</dt>
          <dd className="break-words">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="break-all underline">
      {children}
    </a>
  );
}

function personFacts(lang: Locale, p: Person): [string, ReactNode][] {
  const ja = lang === "ja";
  return [
    [ja ? "名前" : "Name", [p.name_ja || p.display_name, p.name_kana, p.name_en].filter(Boolean).join(" / ")],
    [ja ? "メール" : "Email", p.email],
    [ja ? "高校" : "High school", p.school_name],
    [ja ? "都道府県" : "Prefecture / state", [p.prefecture, p.country].filter(Boolean).join(", ")],
    [ja ? "卒業年" : "Graduation", p.graduation_year],
    [ja ? "生年月日" : "Date of birth", p.birth_date ?? null],
  ];
}

// Note box and the decision buttons shared by the three cards.
function Decide({
  t,
  status,
  options,
  initialNote,
  noteLabel,
  onDecide,
}: {
  t: AdminDictionary;
  noteLabel?: string;
  status: string;
  options: { decision: string; label: string; tone?: "primary" | "danger" }[];
  initialNote?: string | null;
  onDecide: (decision: string, note: string) => Promise<string | null>;
}) {
  const [note, setNote] = useState(initialNote ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const choices = status === "pending" ? options : [...options.filter((o) => o.decision !== status), { decision: "pending", label: t.backToPending }];

  async function run(decision: string) {
    setBusy(true);
    setError(null);
    const message = await onDecide(decision, note);
    setBusy(false);
    if (message) setError(message);
  }

  return (
    <div className="mt-4 space-y-3 border-t border-black/10 pt-4 dark:border-white/10">
      <Field label={noteLabel ?? t.noteLabel}>
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={2}
          className="w-full rounded-md border border-black/15 bg-background px-3 py-2 text-sm outline-none focus:border-foreground/60 dark:border-white/20"
        />
      </Field>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex flex-wrap gap-2">
        {choices.map((o) => (
          <button
            key={o.decision}
            type="button"
            disabled={busy}
            onClick={() => run(o.decision)}
            className={
              o.tone === "primary"
                ? buttonClass
                : o.tone === "danger"
                  ? `${secondaryButtonClass} border-red-500/40 text-red-700 dark:text-red-300`
                  : secondaryButtonClass
            }
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

async function decide(fn: string, args: Record<string, string>, t: AdminDictionary, onDone: () => void) {
  const { error } = await getSupabase().rpc(fn, args);
  if (error) return `${t.error} (${error.message})`;
  onDone();
  return null;
}

function ClaimCard({ t, lang, row, onDone }: { t: AdminDictionary; lang: Locale; row: Claim; onDone: () => void }) {
  const evidence = safeUrl(row.evidence_url);
  const p = row.player;
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3">
        <StatusBadge t={t} status={row.status} />
        <span className="text-sm text-foreground/60">
          {t.submitted(fmtDate(row.created_at))}
          {row.reviewed_at && ` · ${t.decided(fmtDate(row.reviewed_at))}`}
        </span>
        <span className="text-xs text-foreground/60">{t.claims.source[row.source] ?? row.source}</span>
      </div>
      <div className="mt-4 grid gap-6 md:grid-cols-2">
        <div>
          <h3 className="mb-2 text-sm font-semibold">{t.claims.student}</h3>
          <Facts items={personFacts(lang, row.student)} />
        </div>
        <div>
          <h3 className="mb-2 text-sm font-semibold">{t.claims.record}</h3>
          <Facts
            items={[
              [lang === "ja" ? "名前" : "Name", [p.name_ja, p.name_kana, p.name_en].filter(Boolean).join(" / ")],
              [lang === "ja" ? "高校" : "High school", p.school_ja],
              [lang === "ja" ? "都道府県" : "Prefecture", p.prefecture],
              [lang === "ja" ? "卒業年" : "Graduation", p.graduation_year],
              [lang === "ja" ? "成績" : "Results", t.claims.results(p.results)],
            ]}
          />
          <Link href={`/${lang}/player/?id=${p.id}`} target="_blank" className="mt-2 inline-block text-sm underline">
            {t.claims.openRecord}
          </Link>
        </div>
      </div>
      <div className="mt-4 space-y-2 text-sm">
        <p>
          <span className="text-foreground/60">{t.claims.evidence}: </span>
          {evidence ? <ExternalLink href={evidence}>{evidence}</ExternalLink> : t.claims.noEvidence}
        </p>
        {row.note && (
          <p>
            <span className="text-foreground/60">{t.claims.userNote}: </span>
            {row.note}
          </p>
        )}
        {row.excluded.length > 0 && (
          <div className="rounded-md bg-yellow-500/10 px-3 py-2">
            <p>{t.claims.excluded(row.excluded.length)}</p>
            <ul className="mt-1 list-disc pl-5">
              {row.excluded.map((e) => (
                <li key={e.result_id}>
                  {fmtDate(e.start_date)} {e.tournament}
                  {e.position != null && ` · ${e.position}${lang === "ja" ? "位" : ""}`}
                  {e.total_score != null && ` · ${e.total_score}`}
                </li>
              ))}
            </ul>
          </div>
        )}
        {row.others.length > 0 && (
          <div className="rounded-md bg-red-500/10 px-3 py-2">
            <p>{t.claims.others}</p>
            <ul className="mt-1 list-disc pl-5">
              {row.others.map((o) => (
                <li key={o.claim_id}>
                  {o.display_name} ({o.email}) · {t.status[o.status] ?? o.status}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <Decide
        key={row.status}
        t={t}
        status={row.status}
        initialNote={row.reviewer_note}
        options={[
          { decision: "approved", label: t.claims.approve, tone: "primary" },
          { decision: "rejected", label: t.claims.reject, tone: "danger" },
        ]}
        onDecide={(decision, note) => decide("admin_decide_claim", { claim: row.id, decision, note }, t, onDone)}
      />
    </Card>
  );
}

function RequestCard({ t, lang, row, onDone }: { t: AdminDictionary; lang: Locale; row: ResultRequest; onDone: () => void }) {
  const source = safeUrl(row.source_url);
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3">
        <StatusBadge t={t} status={row.status} />
        <span className="text-sm text-foreground/60">
          {t.submitted(fmtDate(row.created_at))}
          {row.reviewed_at && ` · ${t.decided(fmtDate(row.reviewed_at))}`}
        </span>
      </div>
      <div className="mt-4 grid gap-6 md:grid-cols-2">
        <div>
          <h3 className="mb-2 text-sm font-semibold">{t.requests.tournament}</h3>
          <Facts
            items={[
              [t.requests.tournament, row.tournament_name],
              [t.requests.date, row.start_date],
              [t.requests.venue, row.venue],
              [t.requests.position, row.position],
              [t.requests.scores, row.scores],
              [t.requests.source, source ? <ExternalLink href={source}>{source}</ExternalLink> : t.requests.noSource],
              [t.requests.userNote, row.note],
            ]}
          />
        </div>
        <div>
          <h3 className="mb-2 text-sm font-semibold">{t.claims.student}</h3>
          <Facts items={personFacts(lang, row.student)} />
          <p className="mt-3 text-sm text-foreground/60">{row.players.length ? t.requests.linked : t.requests.noLinked}</p>
          <ul className="mt-1 list-disc pl-5 text-sm">
            {row.players.map((pl) => (
              <li key={pl.id}>
                <Link href={`/${lang}/player/?id=${pl.id}`} target="_blank" className="underline">
                  {pl.name_ja}
                </Link>{" "}
                · {t.status[pl.status] ?? pl.status}
              </li>
            ))}
          </ul>
        </div>
      </div>
      {row.status === "pending" && <p className="mt-4 text-xs text-foreground/60">{t.requests.howTo}</p>}
      <Decide
        key={row.status}
        t={t}
        status={row.status}
        initialNote={row.reviewer_note}
        options={[
          { decision: "added", label: t.requests.markAdded, tone: "primary" },
          { decision: "rejected", label: t.requests.reject, tone: "danger" },
        ]}
        onDecide={(decision, note) =>
          decide("admin_decide_result_request", { request: row.id, decision, note }, t, onDone)
        }
      />
    </Card>
  );
}

function CoachCard({ t, row, onDone }: { t: AdminDictionary; row: Coach; onDone: () => void }) {
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3">
        <StatusBadge t={t} status={row.status} />
        <span className="text-sm text-foreground/60">
          {t.submitted(fmtDate(row.created_at))}
          {row.verified_at && ` · ${t.decided(fmtDate(row.verified_at))}`}
        </span>
        {row.method && <span className="text-xs text-foreground/60">{t.coaches.method[row.method] ?? row.method}</span>}
        {row.invited_by && <span className="text-xs text-foreground/60">{t.coaches.invitedBy(row.invited_by)}</span>}
      </div>
      <div className="mt-4">
        <Facts
          items={[
            ["", <span key="n" className="font-medium">{row.display_name}</span>],
            [t.coaches.college, row.college_name],
            [t.coaches.titleLabel, row.title],
            [t.coaches.email, `${row.email ?? ""} (${row.email_confirmed ? t.coaches.confirmed : t.coaches.notConfirmed})`],
            [t.coaches.lastNote, row.last_note],
          ]}
        />
      </div>
      <div className="mt-4 text-sm">
        {row.domain_matches.length ? (
          <>
            <p className="text-foreground/60">{t.coaches.domainMatches}</p>
            <ul className="mt-1 list-disc pl-5">
              {row.domain_matches.map((m) => (
                <li key={m.email}>
                  {m.name}
                  {m.title && ` · ${m.title}`} · {m.email}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <Notice>{t.coaches.noDomainMatches}</Notice>
        )}
      </div>
      <Decide
        key={row.status}
        t={t}
        status={row.status}
        noteLabel={t.coaches.noteLabel}
        options={[
          { decision: "verified", label: t.coaches.verify, tone: "primary" },
          { decision: "rejected", label: t.coaches.reject, tone: "danger" },
        ]}
        onDecide={(decision, note) => decide("admin_decide_coach", { coach: row.user_id, decision, note }, t, onDone)}
      />
    </Card>
  );
}
