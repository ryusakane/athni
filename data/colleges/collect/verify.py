#!/usr/bin/env python3
"""Double-check collected college data against its sources. Writes data/colleges/VERIFY-<division>.md.

Checks, for every program in raw/<division>/:
  1. Every roster player's name and every coach's name/email/phone appears on the page it was taken
     from (the saved copy in .cache/): catches parser mix-ups (wrong column, another team's staff).
  2. Values are well-formed: class year, ISO country code, email/phone shape, one gender per program,
     no player listed twice.
  3. A fresh re-fetch of a random sample of roster pages, parsed again, gives the same player list
     (catches stale or mis-cached pages).
  4. Team counts against the NCAA's own sport-sponsorship totals, and every team in the GCAA poll
     for the division is matched to a collected school.

Run: ATHNI_DIVISION=d2 python3 data/colleges/collect/verify.py [sample size, default 40]
"""
import glob
import html as htmllib
import json
import os
import random
import re
import sys
import unicodedata

import division
import fetch
import parse

HERE = os.path.dirname(os.path.abspath(__file__))
COLLEGES = os.path.dirname(HERE)
RAW = os.path.join(COLLEGES, "raw", division.DIV)
# NCAA "Membership Composition and Sport Sponsorship" (projected 2025-26, as of 2025-09):
# https://www.ncaa.org/about-us/membership-directory/membership-composition-and-sport-sponsorship/
NCAA_TOTALS = {"d1": {"male": 312, "female": 291}, "d2": {"male": 205, "female": 192}, "d3": {"male": 294, "female": 253}}
CLASS = {"FR", "SO", "JR", "SR", "GR", None}


def flat(s):
    s = unicodedata.normalize("NFKD", htmllib.unescape(s or "")).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9@.]", "", s.lower())


def page_text(url, cache):
    if url not in cache:
        try:
            _, status, text = fetch.get(url)
        except fetch.Blocked:
            status, text = None, ""
        cache[url] = flat(text.replace("\\u0027", "'").replace("\\/", "/")) if status == 200 else None
    return cache[url]


def on_page(value, text):
    """A name is on the page if its letters appear in order, or its first and last name both appear."""
    v = flat(value)
    if not v or v in text:
        return True
    parts = [flat(p) for p in re.split(r"[\s,]+", value) if len(flat(p)) > 1]
    return len(parts) >= 2 and parts[0] in text and parts[-1] in text


def main():
    sample = int(sys.argv[1]) if len(sys.argv) > 1 else 40
    colleges = [json.load(open(p, encoding="utf-8")) for p in sorted(glob.glob(os.path.join(RAW, "*.json")))]
    cache, problems = {}, []
    n = {"players": 0, "players_ok": 0, "coaches": 0, "coaches_ok": 0, "emails": 0, "emails_ok": 0}
    for c in colleges:
        for p in c["programs"]:
            where = f"{c['slug']} ({p['gender']})"
            src = p.get("roster_source_url")
            text = page_text(src, cache) if src else None
            seen = set()
            for r in p["roster"]:
                n["players"] += 1
                if r["class_year"] not in CLASS:
                    problems.append(f"{where}: class year {r['class_year']!r} for {r['name']}")
                if r.get("country") and not re.fullmatch(r"[A-Z]{2}", r["country"]):
                    problems.append(f"{where}: country {r['country']!r} for {r['name']}")
                if flat(r["name"]) in seen:
                    problems.append(f"{where}: {r['name']} listed twice")
                seen.add(flat(r["name"]))
                if text is None or on_page(r["name"], text):
                    n["players_ok"] += text is not None
                else:
                    problems.append(f"{where}: player {r['name']!r} not found on {src}")
            if text is None and p["roster"]:
                problems.append(f"{where}: roster source page not in cache ({src}), names not re-checked")
            for co in p["coaches"]:
                n["coaches"] += 1
                ctext = page_text(co["source_url"], cache) if co.get("source_url") else None
                if ctext is not None and on_page(co["name"], ctext):
                    n["coaches_ok"] += 1
                elif ctext is not None:
                    problems.append(f"{where}: coach {co['name']!r} not found on {co['source_url']}")
                if co.get("email"):
                    n["emails"] += 1
                    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[a-z]{2,}", co["email"], re.I):
                        problems.append(f"{where}: malformed email {co['email']!r}")
                    pages = [co.get("source_url"), *(co.get("field_sources") or {}).values(), p.get("coaches_url")]
                    local, _, domain = flat(co["email"]).partition("@")
                    # shown whole, or as the two halves Sidearm's script joins
                    if any((t := page_text(u, cache)) and (flat(co["email"]) in t or (local in t and domain in t))
                           for u in pages if u):
                        n["emails_ok"] += 1
                    else:
                        problems.append(f"{where}: email {co['email']!r} for {co['name']} not found on its source page")
                digits = re.sub(r"\D", "", re.split(r"ext|x\b|/|\(|cell|c:", co.get("phone") or "", flags=re.I)[0])
                if co.get("phone") and len(digits) not in (0, 7, 10, 11):
                    problems.append(f"{where}: odd phone {co['phone']!r} for {co['name']}")

    # men's and women's teams of one school must not be the same list (a women's page read as the men's)
    for c in colleges:
        rosters = {p["gender"]: {flat(r["name"]) for r in p["roster"]} for p in c["programs"] if p["roster"]}
        if len(rosters) == 2 and len(rosters["male"] & rosters["female"]) >= max(2, len(rosters["male"]) // 2):
            problems.append(f"{c['slug']}: men's and women's rosters are mostly the same players")

    stale = [f"{c['slug']} ({p['gender']}): roster season {p['roster_season']}" for c in colleges for p in c["programs"]
             if p["roster"] and p.get("roster_season") and p["roster_season"] < "2025-26"]

    # 3. fresh re-fetch of a sample of roster pages
    random.seed(42)
    progs = [(c, p) for c in colleges for p in c["programs"] if p["roster"] and p.get("roster_source_url")]
    refetch = {"checked": 0, "same": 0, "changed": [], "failed": []}
    for c, p in random.sample(progs, min(sample, len(progs))):
        _, status, text = fetch.get(p["roster_source_url"], refresh=True)
        r = parse.parse_roster(text, p["gender"]) if status == 200 else None
        if not r:
            refetch["failed"].append(f"{c['slug']} ({p['gender']}): HTTP {status}")
            continue
        refetch["checked"] += 1
        old, new = {flat(x["name"]) for x in p["roster"]}, {flat(x["name"]) for x in r["players"]}
        if old == new:
            refetch["same"] += 1
        else:
            refetch["changed"].append(f"{c['slug']} ({p['gender']}): {len(old - new)} gone, {len(new - old)} new "
                                      f"(e.g. {sorted(new - old)[:2]} {sorted(old - new)[:2]})")

    # 4. counts and poll coverage
    teams = {g: sum(1 for c in colleges for p in c["programs"] if p["gender"] == g) for g in ("male", "female")}
    issues = open(os.path.join(COLLEGES, "ISSUES.md"), encoding="utf-8").read()
    unmatched = []
    for block in issues.split("\n## "):
        head, _, body = block.partition("\n")
        if f"-{division.DIV}-" in head and "unmatched" in head:
            unmatched += [f"{head.split(':')[0]}: {l[2:]}" for l in body.splitlines() if l.startswith("- ")]
    lines = [f"# {division.LABEL} data check (generated by collect/verify.py)", "",
             (f"- Schools: {len(colleges)}; teams: men {teams['male']} / NCAA total {NCAA_TOTALS[division.DIV]['male']}, "
              f"women {teams['female']} / NCAA total {NCAA_TOTALS[division.DIV]['female']} "
              "(NCAA projected 2025-26 sport sponsorship)." if division.DIV in NCAA_TOTALS else
              f"- Schools: {len(colleges)}; teams: men {teams['male']}, women {teams['female']} "
              "(no official team total to compare; members whose sites block the cloud are still missing)."),
             f"- Roster players found on their source page: {n['players_ok']} / {n['players']}",
             f"- Coaches found on their source page: {n['coaches_ok']} / {n['coaches']}",
             f"- Coach emails found on a source page: {n['emails_ok']} / {n['emails']}",
             f"- Fresh re-fetch of {refetch['checked']} random roster pages: {refetch['same']} identical, "
             f"{len(refetch['changed'])} changed, {len(refetch['failed'])} could not be re-read.",
             f"- Ranking teams not matched to a school: {len(unmatched)}", ""]
    for title, rows in (("Re-fetch differences", refetch["changed"]), ("Re-fetch failures", refetch["failed"]),
                        ("Unmatched ranking teams", unmatched), ("Problems", problems),
                        ("Rosters older than this season or last (site not updated, or team dropped)", stale)):
        if rows:
            lines += [f"## {title} ({len(rows)})", "", *[f"- {r}" for r in rows], ""]
    out = os.path.join(COLLEGES, f"VERIFY-{division.DIV}.md")
    with open(out, "w", encoding="utf-8") as fh:
        fh.write("\n".join(lines))
    print("\n".join(lines[:9]))


if __name__ == "__main__":
    main()
