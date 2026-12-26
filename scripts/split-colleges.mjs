// Writes public/college-data/<slug>.json (one file per college, shared by both languages) from
// src/data/colleges.json, so /[lang]/college/?id=<slug> is a single static page however many
// colleges there are (Cloudflare's free plan caps a deploy at 20,000 files). Runs before
// `next build` and `next dev`; the output is not committed.
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const root = path.dirname(path.dirname(new URL(import.meta.url).pathname));
const out = path.join(root, "public", "college-data");
const { colleges, generated_at } = JSON.parse(await readFile(path.join(root, "src", "data", "colleges.json"), "utf8"));
const names = Object.fromEntries(colleges.map((c) => [c.slug, c.short_name ?? c.name_en]));

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
for (const college of colleges) {
  // Short names of the colleges former players transferred to, for the links on the page.
  const linked = new Set(college.programs.flatMap((p) => p.former_players.map((f) => f.transferred_to)).filter(Boolean));
  const transferNames = Object.fromEntries([...linked].map((slug) => [slug, names[slug] ?? slug]));
  await writeFile(path.join(out, `${college.slug}.json`), JSON.stringify({ generated_at, college, names: transferNames }));
}
console.log(`college-data: ${colleges.length} files`);
