import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminApp } from "@/components/admin/admin-app";
import { getAdminDictionary } from "@/i18n/admin";
import { hasLocale } from "@/i18n/config";

export async function generateMetadata({ params }: PageProps<"/[lang]/admin">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  return { title: getAdminDictionary(lang).title, robots: { index: false, follow: false } };
}

// Staff review screen. The page is public like every static page; the data behind it is
// only returned to admins (supabase/migrations/0021_admin_review.sql).
export default async function AdminPage({ params }: PageProps<"/[lang]/admin">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <AdminApp lang={lang} />;
}
