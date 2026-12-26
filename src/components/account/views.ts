import type { Locale } from "@/i18n/config";

// The student area is split into a home with an entry for each page.
export type AccountView = "home" | "roadmap" | "golf" | "school" | "settings" | "resume";
export const subViews = ["roadmap", "golf", "school", "settings", "resume"] as const;

// Which page each section of the student area lives on (sections keep their anchor ids).
export const sectionView = {
  targets: "roadmap",
  golf: "golf",
  videos: "golf",
  results: "golf",
  academics: "school",
  tests: "school",
  documents: "school",
  sharing: "settings",
  profile: "settings",
  resume: "resume",
} as const satisfies Record<string, AccountView>;

export type SectionId = keyof typeof sectionView;

// A parent views a child's pages with ?student=<id>.
export function accountHref(lang: Locale, view: AccountView, studentId?: string, hash?: string) {
  const path = view === "home" ? `/${lang}/account/` : `/${lang}/account/${view}/`;
  return `${path}${studentId ? `?student=${studentId}` : ""}${hash ? `#${hash}` : ""}`;
}
