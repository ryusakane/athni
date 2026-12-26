import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NotificationsApp } from "@/components/account/notifications";
import { hasLocale } from "@/i18n/config";
import { getMessagesDictionary } from "@/i18n/messages";

export async function generateMetadata({
  params,
}: PageProps<"/[lang]/account/notifications">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  return { title: getMessagesDictionary(lang).notificationsTitle, robots: { index: false } };
}

export default async function Page({ params }: PageProps<"/[lang]/account/notifications">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <NotificationsApp lang={lang} />;
}
