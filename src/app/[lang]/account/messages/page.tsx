import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MessagesApp } from "@/components/account/messages";
import { hasLocale } from "@/i18n/config";
import { getMessagesDictionary } from "@/i18n/messages";

export async function generateMetadata({
  params,
}: PageProps<"/[lang]/account/messages">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  return { title: getMessagesDictionary(lang).messagesTitle, robots: { index: false } };
}

export default async function Page({ params }: PageProps<"/[lang]/account/messages">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <MessagesApp lang={lang} />;
}
