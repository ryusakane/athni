import { readFile } from "node:fs/promises";
import path from "node:path";
import { cache } from "react";
import type { CollegeDataset } from "./types";

// The list page reads the bundled JSON at build time (data/scripts/build_colleges.py). The college
// page (/[lang]/college/?id=) loads its one college in the browser from public/college-data/<slug>.json,
// which scripts/split-colleges.mjs writes from the same JSON before each build.

const load = cache(async (): Promise<CollegeDataset> => {
  const file = path.join(process.cwd(), "src", "data", "colleges.json");
  return JSON.parse(await readFile(file, "utf8"));
});

export * from "./summary";

export async function listColleges() {
  const { colleges, generated_at } = await load();
  return { colleges, generatedAt: generated_at };
}
