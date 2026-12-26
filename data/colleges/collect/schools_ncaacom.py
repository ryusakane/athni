#!/usr/bin/env python3
"""Build the D2 or D3 golf school list from NCAA.com school pages + each athletics site.

The NCAA Directory API that schools.py uses refuses requests from cloud servers, so for D2/D3 the list
comes from NCAA.com instead:
  1. NCAA.com school index (all NCAA members) → each school's NCAA.com page:
     division, city/state, conference, nickname and the official athletics site.
  2. Each D2/D3 school's athletics site home page → whether it lists men's and/or women's golf.
Writes collect/schools-<division>.json (same shape as schools.json) and
collect/schools-<division>-checked.json (every school checked, with what was found, for review).

Run: python3 data/colleges/collect/schools_ncaacom.py d2|d3
"""
import concurrent.futures as cf
import html as htmllib
import json
import os
import re
import sys
from urllib.parse import urlsplit

import discover
import fetch
import names
from schools import ALIASES, slugify

HERE = os.path.dirname(os.path.abspath(__file__))
INDEX = "https://www.ncaa.com/schools-index/{}"
PAGE = "https://www.ncaa.com/schools/{}"
DIVISIONS = {"d2": "Division II", "d3": "Division III"}


def text(s):
    return re.sub(r"\s+", " ", htmllib.unescape(re.sub(r"<[^>]+>", " ", s))).strip()


def index():
    """[(ncaa.com slug, short name, official name)] for every NCAA member listed on NCAA.com."""
    out, page = [], 0
    while True:
        _, status, t = fetch.get(INDEX.format(page))
        if status == 404 and page:
            return out
        assert status == 200, (page, status)
        rows = re.findall(r"<tr>(.*?)</tr>", t, re.S)
        found = 0
        for r in rows:
            cells = re.findall(r"<td>(.*?)</td>", r, re.S)
            m = re.search(r'href="/schools/([^"]+)"', r)
            if m and len(cells) >= 3:
                out.append((m.group(1), text(cells[1]), text(cells[2])))
                found += 1
        if not found:
            return out
        page += 1


def school_page(ncaa_slug):
    url = PAGE.format(ncaa_slug)
    _, status, t = fetch.get(url)
    if status != 200:
        return {"ncaa_url": url, "status": status}
    loc = re.search(r'class="division-location">(.*?)</div>', t, re.S)
    loc = text(loc.group(1)) if loc else ""
    div, _, place = loc.partition(" - ")
    city, _, state = place.rpartition(", ")
    details = dict((text(a), text(b)) for a, b in re.findall(r"<dt>(.*?)</dt>\s*<dd>(.*?)</dd>", t, re.S))
    links = re.search(r'class="school-links"(.*?)</ul>', t, re.S)
    web = None
    for href in re.findall(r'href="([^"]+)"', links.group(1) if links else ""):
        if not re.search(r"(twitter|x|facebook|instagram|youtube|tiktok)\.com", href):
            web = fetch.norm_url(href)
            break
    name = re.search(r'<h1 class="school-name">(.*?)</h1>', t, re.S)
    return {"ncaa_url": url, "status": status, "division": div.strip(), "city": city.strip() or None,
            "state": state.strip() or None, "conference": details.get("Conference"),
            "nickname": details.get("Nickname"), "name": text(name.group(1)) if name else None, "athletics_url": web}


def golf_genders(athletics_url):
    """Which golf teams the athletics site lists: (genders, {gender: golf_url}, home status)."""
    if not athletics_url:
        return [], {}, None
    try:
        final, status, html = fetch.get(athletics_url)
    except fetch.Blocked:
        return [], {}, "robots-disallowed"
    if status != 200:
        return [], {}, "bot-wall" if fetch.is_bot_wall(status, html) else status
    ls = discover.links(html, final)
    found = {}
    for g, rx in (("male", discover.MEN), ("female", discover.WOMEN)):
        roots = sorted({r for r in (discover.sport_root(l, g) for l in ls if rx.search(l)) if r}, key=len)
        if roots:
            found[g] = roots[0]
    if not found:
        # one golf team listed as /sports/golf: the team page says whose it is
        single = sorted({r for r in (discover.sport_root(l, "male") for l in ls
                                      if re.search(r"/sports?/golf\b", l)) if r}, key=len)
        if single:
            try:
                f2, s2, h2 = fetch.get(single[0])
            except fetch.Blocked:
                s2, h2 = None, ""
            title = (re.search(r"<title>(.*?)</title>", h2 or "", re.S | re.I) or [None, ""])[1].lower() if s2 == 200 else ""
            if "women" in title:
                found["female"] = single[0]
            elif "men" in title:
                found["male"] = single[0]
            else:
                found["unknown"] = single[0]
    return [g for g in ("male", "female") if g in found], found, status


def main():
    division = sys.argv[1]
    want = DIVISIONS[division]
    members = index()
    print(len(members), "NCAA.com schools", flush=True)
    pages = {}
    with cf.ThreadPoolExecutor(4) as ex:  # all on ncaa.com: fetch.py spaces them out per host anyway
        for (slug, short, official), p in zip(members, ex.map(lambda m: school_page(m[0]), members)):
            pages[slug] = dict(p, short=short, official=official)
    mine = {k: v for k, v in pages.items() if v.get("division") == want}
    print(len(mine), want, "schools", flush=True)
    d1 = {}
    for path in [os.path.join(HERE, f) for f in os.listdir(HERE) if re.match(r"schools(-d\d)?\.json$", f)]:
        if not path.endswith(f"schools-{division}.json"):
            for s in json.load(open(path, encoding="utf-8")):
                d1[s["slug"]] = s
    checked, rows = [], []
    with cf.ThreadPoolExecutor(int(os.environ.get("ATHNI_WORKERS", "8"))) as ex:
        items = sorted(mine.items())
        for (ncaa_slug, p), (genders, golf, home) in zip(items, ex.map(lambda kv: golf_genders(kv[1]["athletics_url"]), items)):
            name = p["official"] or p["name"]
            short = names.short(name) if p["short"] == name else p["short"]
            checked.append({"ncaa_slug": ncaa_slug, "name_en": name, "short_name": short, "athletics_url": p.get("athletics_url"),
                            "home_status": home, "golf": golf, "ncaa_status": p["status"]})
            if not genders:
                continue
            slug = slugify(short)
            if slug in d1:
                slug = f"{slug}-{(p['state'] or division).lower()}"
            rows.append({
                "ncaa_slug": ncaa_slug, "slug": slug, "name_en": name, "short_name": short,
                "aliases": sorted(set(ALIASES.get(short, [])) | ({p["short"]} - {short})),
                "conference": p["conference"], "city": p["city"], "state": p["state"], "nickname": p["nickname"],
                "website_url": None, "athletics_url": p["athletics_url"], "genders": genders,
                "golf_urls": golf, "sources": [p["ncaa_url"]],
            })
    rows.sort(key=lambda s: s["slug"])
    dupes = {s["slug"] for s in rows if sum(r["slug"] == s["slug"] for r in rows) > 1}
    for s in rows:
        if s["slug"] in dupes:
            s["slug"] = f"{s['slug']}-{(s['state'] or '').lower()}"
    with open(os.path.join(HERE, f"schools-{division}.json"), "w", encoding="utf-8") as fh:
        json.dump(rows, fh, ensure_ascii=False, indent=1)
        fh.write("\n")
    with open(os.path.join(HERE, f"schools-{division}-checked.json"), "w", encoding="utf-8") as fh:
        json.dump(sorted(checked, key=lambda c: c["ncaa_slug"]), fh, ensure_ascii=False, indent=1)
        fh.write("\n")
    print(len(rows), want, "schools with golf;", sum("male" in s["genders"] for s in rows), "men's,",
          sum("female" in s["genders"] for s in rows), "women's;",
          sum(1 for c in checked if c["home_status"] != 200), "athletics sites unreachable")


if __name__ == "__main__":
    main()
