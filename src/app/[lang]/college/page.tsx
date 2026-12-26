import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CollegeView } from "@/components/colleges/college-view";
import { hasLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

// One static page for every college: the slug comes from ?id= and the college's file loads in the
// browser, so adding colleges (D2, D3, ...) does not add pages to the export.

export async function generateMetadata({
  params,
}: PageProps<"/[lang]/college">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  return { title: getDictionary(lang).colleges.title };
}

export default async function Page({ params }: PageProps<"/[lang]/college">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <CollegeView lang={lang} />;
}
