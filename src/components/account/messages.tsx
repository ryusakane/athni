"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { Locale } from "@/i18n/config";
import { getAccountDictionary } from "@/i18n/account";
import { getMessagesDictionary } from "@/i18n/messages";
import { getSupabase } from "@/lib/supabase/client";
import type { Role } from "@/lib/supabase/account-types";
import { Shell } from "./signup-form";
import { buttonClass, inputClass, Notice, secondaryButtonClass } from "./ui";
import { useAccount } from "./use-account";

// Messages between college coaches and students (0020_messages_notifications.sql).
// ?c=<conversation> opens one; ?to=<student> starts one (coach); ?student=<id> is a parent's child.

type CoachCard = { coach_id: string; name: string | null; title: string | null; college: string | null; college_ja: string | null };
type StudentCard = { student_id: string; name: string; name_en: string | null; graduation_year: number | null; school: string | null };

type Conversation = {
  id: string;
  coach: CoachCard;
  student: StudentCard;
  started_by: "coach" | "student";
  blocked: boolean;
  last_message_at: string;
  last_body: string | null;
  last_sender_role: "coach" | "student" | null;
  unread: number;
  contact_from: string | null;
};

type Message = { id: string; sender_id: string; sender_role: "coach" | "student"; body: string; created_at: string };

type Target = { student_info: StudentCard; contact_from: string | null; visible: boolean; conversation_id: string | null; blocked: boolean };

function useParams() {
  const [params, setParams] = useState<URLSearchParams | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- window is browser-only
    setParams(new URLSearchParams(window.location.search));
  }, []);
  return params;
}

const today = () => new Date().toISOString().slice(0, 10);

export function MessagesApp({ lang }: { lang: Locale }) {
  const t = getAccountDictionary(lang);
  const m = getMessagesDictionary(lang);
  const account = useAccount();
  const params = useParams();

  if (account.status === "disabled") return <Shell title={m.messagesTitle}><Notice>{t.notConfigured}</Notice></Shell>;
  if (account.status === "loading" || !params) return <Shell title={m.messagesTitle}>{m.loading}</Shell>;
  if (account.status !== "signedIn" || !account.profile) {
    return (
      <Shell title={m.messagesTitle}>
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
    <Inbox
      lang={lang}
      me={account.profile.id}
      role={account.profile.role}
      initialConversation={params.get("c")}
      to={params.get("to")}
      childParam={params.get("student")}
    />
  );
}

function Inbox({
  lang,
  me,
  role,
  initialConversation,
  to,
  childParam,
}: {
  lang: Locale;
  me: string;
  role: Role;
  initialConversation: string | null;
  to: string | null;
  childParam: string | null;
}) {
  const m = getMessagesDictionary(lang);
  const [list, setList] = useState<Conversation[] | null>(null);
  const [open, setOpen] = useState<string | null>(initialConversation);
  const [composing, setComposing] = useState(Boolean(to));
  const [child, setChild] = useState<string | null>(childParam);
  const parent = role === "parent";
  const childQuery = parent && child ? `student=${child}` : "";

  const load = useCallback(async () => {
    const supabase = getSupabase();
    let student = child;
    // A parent's email link may carry only the conversation.
    if (parent && !student && initialConversation) {
      const { data } = await supabase.from("conversations").select("student_id").eq("id", initialConversation).maybeSingle();
      student = (data?.student_id as string | undefined) ?? null;
      if (student) setChild(student);
    }
    if (parent && !student) {
      const { data } = await supabase.from("guardian_links").select("student_id").eq("parent_id", me).limit(1);
      student = (data?.[0]?.student_id as string | undefined) ?? null;
      if (student) setChild(student);
    }
    if (parent && !student) {
      setList([]);
      return;
    }
    const { data } = await supabase.rpc("my_conversations", parent ? { for_student: student } : {});
    setList((data ?? []) as Conversation[]);
  }, [child, initialConversation, me, parent]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    load();
    const timer = setInterval(load, 30000);
    return () => clearInterval(timer);
  }, [load]);

  const select = useCallback(
    (id: string | null) => {
      setOpen(id);
      setComposing(false);
      const query = [id ? `c=${id}` : "", childQuery].filter(Boolean).join("&");
      window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
    },
    [childQuery],
  );

  const current = list?.find((c) => c.id === open) ?? null;

  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <Link href={`/${lang}/account/${parent && child ? `?student=${child}` : ""}`} className="text-sm text-foreground/70 hover:underline">
        {m.back}
      </Link>
      <h1 className="mt-2 text-3xl font-bold tracking-tight">{m.messagesTitle}</h1>
      {parent && <p className="mt-2 text-sm text-foreground/70">{m.parentLead} {m.parentReadOnly}</p>}

      <div className="mt-8 space-y-6">
        {composing && role === "coach" && to && (
          <CoachCompose lang={lang} student={to} onSent={(id) => { load(); select(id); }} onOpen={select} />
        )}
        {composing && role === "student" && (
          <StudentCompose lang={lang} onSent={(id) => { load(); select(id); }} />
        )}

        {open && current ? (
          <Thread lang={lang} me={me} role={role} conversation={current} onBack={() => select(null)} onChange={load} />
        ) : open && list === null ? (
          <p className="text-sm">{m.loading}</p>
        ) : (
          !composing && (
            <>
              {role === "student" && (
                <button type="button" className={buttonClass} onClick={() => setComposing(true)}>
                  {m.newMessage}
                </button>
              )}
              <ConversationList lang={lang} role={role} list={list} onSelect={select} />
            </>
          )
        )}
      </div>
    </div>
  );
}

function otherName(lang: Locale, role: Role, c: Conversation) {
  const college = (lang === "ja" ? c.coach.college_ja : null) || c.coach.college || "";
  const coach = [c.coach.name, college].filter(Boolean).join(" · ");
  if (role === "coach") return c.student.name_en || c.student.name;
  if (role === "parent") return `${c.student.name} ↔ ${coach}`;
  return coach;
}

function ConversationList({
  lang,
  role,
  list,
  onSelect,
}: {
  lang: Locale;
  role: Role;
  list: Conversation[] | null;
  onSelect: (id: string) => void;
}) {
  const m = getMessagesDictionary(lang);
  if (!list) return <p className="text-sm">{m.loading}</p>;
  if (list.length === 0) return <p className="text-sm text-foreground/70">{role === "student" ? m.noneStudent : m.none}</p>;
  return (
    <ul className="divide-y divide-black/5 rounded-lg border border-black/10 dark:divide-white/10 dark:border-white/10">
      {list.map((c) => (
        <li key={c.id}>
          <button type="button" onClick={() => onSelect(c.id)} className="block w-full px-4 py-3 text-left hover:bg-foreground/[0.03]">
            <span className="flex items-center justify-between gap-3">
              <span className={`text-sm ${c.unread > 0 ? "font-semibold" : "font-medium"}`}>{otherName(lang, role, c)}</span>
              <span className="shrink-0 text-xs text-foreground/60">
                {c.unread > 0 && <span className="mr-2 rounded bg-blue-600 px-1.5 py-0.5 text-white">{m.unread(c.unread)}</span>}
                {m.dateTime(c.last_message_at)}
              </span>
            </span>
            {c.last_body && <span className="mt-1 block truncate text-sm text-foreground/60">{c.last_body}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}

function errorText(lang: Locale, message: string) {
  const e = getMessagesDictionary(lang).errors;
  const [code, arg] = message.split(":");
  if (code === "too_early") return e.too_early(arg ? getMessagesDictionary(lang).date(arg) : "");
  return code in e ? (e[code as keyof typeof e] as string) : message;
}

function Composer({ lang, onSend, disabled }: { lang: Locale; onSend: (body: string) => Promise<string | null>; disabled?: boolean }) {
  const m = getMessagesDictionary(lang);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formEl = event.currentTarget;
    const body = String(new FormData(formEl).get("body") ?? "").trim();
    if (!body) return;
    setBusy(true);
    const err = await onSend(body);
    setBusy(false);
    setError(err ? errorText(lang, err) : null);
    if (!err) formEl.reset();
  }

  return (
    <form onSubmit={submit} className="space-y-2">
      <label className="block text-sm">
        <span className="mb-1 block font-medium">{m.write}</span>
        <textarea name="body" rows={4} maxLength={5000} required disabled={disabled || busy} className={inputClass} />
      </label>
      {error && <Notice tone="error">{error}</Notice>}
      <button type="submit" className={buttonClass} disabled={disabled || busy}>
        {busy ? m.sending : m.send}
      </button>
    </form>
  );
}

function Thread({
  lang,
  me,
  role,
  conversation,
  onBack,
  onChange,
}: {
  lang: Locale;
  me: string;
  role: Role;
  conversation: Conversation;
  onBack: () => void;
  onChange: () => void;
}) {
  const m = getMessagesDictionary(lang);
  const [messages, setMessages] = useState<Message[] | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const id = conversation.id;

  const load = useCallback(async () => {
    const supabase = getSupabase();
    const { data } = await supabase
      .from("messages")
      .select("id, sender_id, sender_role, body, created_at")
      .eq("conversation_id", id)
      .order("created_at");
    setMessages((data ?? []) as Message[]);
    await supabase.rpc("mark_conversation_read", { conv: id });
  }, [id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    load();
    const timer = setInterval(load, 15000);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "nearest" });
  }, [messages?.length]);

  async function send(body: string) {
    const to = role === "coach" ? conversation.student.student_id : conversation.coach.coach_id;
    const { error } = await getSupabase().rpc("send_message", { to_user: to, body });
    if (error) return error.message;
    await load();
    onChange();
    return null;
  }

  async function setBlocked(blocked: boolean) {
    if (blocked && !window.confirm(m.blockConfirm)) return;
    await getSupabase().rpc("set_conversation_blocked", { conv: id, blocked });
    onChange();
  }

  const coachTooEarly = role === "coach" && conversation.contact_from != null && conversation.contact_from > today();
  const sideName = (msg: Message) => {
    if (msg.sender_id === me) return m.you;
    if (msg.sender_role === "coach") return conversation.coach.name ?? "Coach";
    return conversation.student.name_en && lang === "en" ? conversation.student.name_en : conversation.student.name;
  };

  return (
    <section className="space-y-4">
      <button type="button" onClick={onBack} className="text-sm text-foreground/70 hover:underline">
        {m.backToList}
      </button>
      <div>
        <h2 className="text-lg font-semibold">{otherName(lang, role, conversation)}</h2>
        {conversation.coach.title && role !== "coach" && <p className="text-sm text-foreground/60">{conversation.coach.title}</p>}
        {role === "coach" && (
          <p className="text-sm text-foreground/60">
            {[conversation.student.school, conversation.student.graduation_year && `Class of ${conversation.student.graduation_year}`]
              .filter(Boolean)
              .join(" · ")}
          </p>
        )}
        <p className="mt-1 text-xs text-foreground/50">{m.privateNote}</p>
      </div>

      <div className="max-h-[60vh] space-y-3 overflow-y-auto rounded-lg border border-black/10 p-4 dark:border-white/10">
        {!messages ? (
          <p className="text-sm">{m.loading}</p>
        ) : (
          messages.map((msg) => {
            const mine = msg.sender_id === me;
            return (
              <div key={msg.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[85%] rounded-lg px-3 py-2 text-sm ${mine ? "bg-foreground text-background" : "bg-foreground/5"}`}>
                  <p className="whitespace-pre-wrap break-words">{msg.body}</p>
                  <p className={`mt-1 text-[11px] ${mine ? "text-background/70" : "text-foreground/50"}`}>
                    {sideName(msg)} · {m.dateTime(msg.created_at)}
                  </p>
                </div>
              </div>
            );
          })
        )}
        <div ref={bottom} />
      </div>

      {role === "parent" && <Notice>{m.parentReadOnly}</Notice>}
      {conversation.blocked && <Notice tone="error">{role === "coach" ? m.blockedCoach : m.blockedNotice}</Notice>}
      {role === "coach" && conversation.contact_from && (
        <Notice tone={coachTooEarly ? "error" : "info"}>
          {coachTooEarly ? m.contactFrom(m.date(conversation.contact_from)) : m.contactOpen}
        </Notice>
      )}
      {(role === "student" || role === "coach") && (
        <Composer lang={lang} onSend={send} disabled={(role === "coach" && (conversation.blocked || coachTooEarly))} />
      )}
      {(role === "student" || role === "parent") && (
        <button type="button" onClick={() => setBlocked(!conversation.blocked)} className={secondaryButtonClass}>
          {conversation.blocked ? m.unblock : m.block}
        </button>
      )}
    </section>
  );
}

// A coach starts a conversation from the student list (?to=<student>).
function CoachCompose({
  lang,
  student,
  onSent,
  onOpen,
}: {
  lang: Locale;
  student: string;
  onSent: (conversation: string) => void;
  onOpen: (conversation: string) => void;
}) {
  const m = getMessagesDictionary(lang);
  const [target, setTarget] = useState<Target | null | undefined>(undefined);

  useEffect(() => {
    getSupabase()
      .rpc("message_target", { student })
      .then(({ data }) => {
        const row = ((data ?? []) as Target[])[0] ?? null;
        setTarget(row);
        if (row?.conversation_id) onOpen(row.conversation_id);
      });
  }, [student, onOpen]);

  if (target === undefined) return <p className="text-sm">{m.loading}</p>;
  if (target === null) return <Notice tone="error">{m.studentNotFound}</Notice>;
  if (target.conversation_id) return null;

  const tooEarly = target.contact_from != null && target.contact_from > today();
  return (
    <section className="space-y-4 rounded-lg border border-black/10 p-5 dark:border-white/10">
      <h2 className="text-lg font-semibold">
        {target.student_info.name_en || target.student_info.name}
        {target.student_info.graduation_year && (
          <span className="text-sm font-normal text-foreground/60"> · Class of {target.student_info.graduation_year}</span>
        )}
      </h2>
      {target.contact_from ? (
        <Notice tone={tooEarly ? "error" : "info"}>{tooEarly ? m.contactFrom(m.date(target.contact_from)) : m.contactOpen}</Notice>
      ) : (
        <Notice tone="error">{m.errors.no_grad_year}</Notice>
      )}
      <p className="text-xs text-foreground/50">{m.privateNote}</p>
      <Composer
        lang={lang}
        disabled={tooEarly || !target.contact_from}
        onSend={async (body) => {
          const { data, error } = await getSupabase().rpc("send_message", { to_user: student, body });
          if (error) return error.message;
          onSent(data as string);
          return null;
        }}
      />
    </section>
  );
}

// A student writes to a verified coach (any time, NCAA rules allow it).
function StudentCompose({ lang, onSent }: { lang: Locale; onSent: (conversation: string) => void }) {
  const m = getMessagesDictionary(lang);
  const [coaches, setCoaches] = useState<CoachCard[] | null>(null);
  const [coach, setCoach] = useState("");

  useEffect(() => {
    getSupabase()
      .rpc("message_coaches")
      .then(({ data }) => setCoaches(((data ?? []) as { coach: CoachCard }[]).map((r) => r.coach)));
  }, []);

  if (!coaches) return <p className="text-sm">{m.loading}</p>;
  return (
    <section className="space-y-4 rounded-lg border border-black/10 p-5 dark:border-white/10">
      <h2 className="text-lg font-semibold">{m.newMessage}</h2>
      {coaches.length === 0 ? (
        <Notice>{m.noCoaches}</Notice>
      ) : (
        <>
          <label className="block text-sm">
            <span className="mb-1 block font-medium">{m.chooseCoach}</span>
            <select value={coach} onChange={(e) => setCoach(e.target.value)} className={inputClass}>
              <option value="">{m.chooseCoachPlaceholder}</option>
              {coaches.map((c) => (
                <option key={c.coach_id} value={c.coach_id}>
                  {[(lang === "ja" ? c.college_ja : null) || c.college, c.name, c.title].filter(Boolean).join(" · ")}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-xs text-foreground/60">{m.coachesNote}</span>
          </label>
          <p className="text-xs text-foreground/50">{m.privateNote}</p>
          <Composer
            lang={lang}
            disabled={!coach}
            onSend={async (body) => {
              const { data, error } = await getSupabase().rpc("send_message", { to_user: coach, body });
              if (error) return error.message;
              onSent(data as string);
              return null;
            }}
          />
        </>
      )}
    </section>
  );
}
