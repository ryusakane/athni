#!/usr/bin/env python3
"""Build the NAIA or NJCAA (junior college) golf school list from Wikipedia + each school's own sites.

NAIA's school search is an embedded app and NJCAA's site is built in the browser, so the member lists
come from Wikipedia (CC BY-SA 4.0): "List of NAIA institutions" and "List of NJCAA Division I/II/III
schools". For each school: its official website (the article's infobox) → the "Athletics" link on
that site → the athletics site's menu → men's/women's golf (same check as schools_ncaacom.py).

Writes collect/schools-<naia|njcaa>.json (same shape as schools.json) and
collect/schools-<naia|njcaa>-checked.json (every school, with what was found, for review).

Run: python3 data/colleges/collect/schools_wiki.py naia|njcaa
"""
import concurrent.futures as cf
import json
import os
import re
import sys
from urllib.parse import quote, urljoin, urlsplit

import discover
import fetch
import schools_ncaacom as sn
from schools import slugify

HERE = os.path.dirname(os.path.abspath(__file__))
LISTS = {
    "naia": ["List_of_NAIA_institutions"],
    "njcaa": ["List_of_NJCAA_Division_I_schools", "List_of_NJCAA_Division_II_schools", "List_of_NJCAA_Division_III_schools"],
}
STATES = {
    "Alabama": "AL", "Alaska": "AK", "Arizona": "AZ", "Arkansas": "AR", "California": "CA", "Colorado": "CO",
    "Connecticut": "CT", "Delaware": "DE", "Florida": "FL", "Georgia": "GA", "Hawaii": "HI", "Idaho": "ID",
    "Illinois": "IL", "Indiana": "IN", "Iowa": "IA", "Kansas": "KS", "Kentucky": "KY", "Louisiana": "LA", "Maine": "ME",
    "Maryland": "MD", "Massachusetts": "MA", "Michigan": "MI", "Minnesota": "MN", "Mississippi": "MS", "Missouri": "MO",
    "Montana": "MT", "Nebraska": "NE", "Nevada": "NV", "New Hampshire": "NH", "New Jersey": "NJ", "New Mexico": "NM",
    "New York": "NY", "North Carolina": "NC", "North Dakota": "ND", "Ohio": "OH", "Oklahoma": "OK", "Oregon": "OR",
    "Pennsylvania": "PA", "Rhode Island": "RI", "South Carolina": "SC", "South Dakota": "SD", "Tennessee": "TN",
    "Texas": "TX", "Utah": "UT", "Vermont": "VT", "Virginia": "VA", "Washington": "WA", "West Virginia": "WV",
    "Wisconsin": "WI", "Wyoming": "WY", "District of Columbia": "DC", "Puerto Rico": "PR", "British Columbia": "BC",
}


def wiki_raw(title):
    _, status, text = fetch.get("https://en.wikipedia.org/wiki/" + quote(title.replace(" ", "_"), safe="_():,'&!-.") + "?action=raw")
    return text if status == 200 else ""


def link(cell):
    """'[[Bethel College (Kansas)|Bethel College (KS)]]' → ('Bethel College (Kansas)', 'Bethel College (KS)')."""
    m = re.search(r"\[\[([^\]|#]+)(?:\|([^\]]+))?\]\]", cell)
    return (m.group(1).strip(), (m.group(2) or m.group(1)).strip()) if m else (None, re.sub(r"\{\{[^}]*\}\}|'''", "", cell).strip())


def plain(cell):
    cell = re.sub(r"\{\{sort\|[^|]*\|(.*?)\}\}", r"\1", cell)
    cell = re.sub(r"\[\[(?:[^\]|]*\|)?([^\]]+)\]\]", r"\1", cell)
    return re.sub(r"<[^>]+>|\{\{[^}]*\}\}|'''|''|\*", "", cell).strip()


def naia_members():
    t = wiki_raw(LISTS["naia"][0])
    out = []
    for row in t.split("\n|-")[1:]:
        m = re.search(r"!\s*scope=row\s*\|\s*(.+)", row)
        if not m:
            continue
        lines = row[m.end():].strip().splitlines()
        cells = [c for c in re.split(r"\s*\|\|\s*", lines[0].lstrip("| ")) if c is not None] if lines else []
        article, name = link(re.sub(r"\{\{sort\|[^|]*\|(.*)\}\}", r"\1", m.group(1)))
        if not article or len(cells) < 5:
            continue
        out.append({"article": article, "name": plain(name), "nickname": plain(cells[0]), "city": plain(cells[1]),
                    "state": STATES.get(plain(cells[2]), plain(cells[2])), "conference": plain(cells[4]),
                    "list": LISTS["naia"][0]})
    return out


def njcaa_members():
    out = []
    for page in LISTS["njcaa"]:
        state = None
        for line in wiki_raw(page).splitlines():
            h = re.match(r"^===\s*(.+?)\s*===", line)
            if h:
                state = STATES.get(plain(h.group(1)), plain(h.group(1)))
                continue
            m = re.match(r"^\*\s*\[\[([^\]|#]+)(?:\|([^\]]+))?\]\]\s*(.*?)\s+in\s+(.+)$", line)
            if m:
                out.append({"article": m.group(1).strip(), "name": plain(m.group(2) or m.group(1)), "nickname": plain(m.group(3)),
                            "city": plain(m.group(4)), "state": state, "conference": None,
                            "njcaa_division": {"I": "NJCAA D1", "II": "NJCAA D2", "III": "NJCAA D3"}[page.split("_")[4]],
                            "list": page})
    # a school can be listed in more than one division (its teams play in different ones)
    seen, rows = set(), []
    for r in out:
        if r["article"] not in seen:
            seen.add(r["article"])
            rows.append(r)
    return rows


def website(article):
    t = wiki_raw(article)
    if t.lstrip().upper().startswith("#REDIRECT"):
        m = re.search(r"\[\[([^\]|#]+)", t)
        t = wiki_raw(m.group(1)) if m else ""
    m = re.search(r"\|\s*website\s*=\s*(.+)", t)
    u = None
    if m:
        u = re.search(r"(https?://[^\s|}\]]+)", m.group(1)) or re.search(r"\{\{URL\|([^|}]+)", m.group(1), re.I)
        u = u and u.group(1)
    if not u or re.search(r"nces\.ed\.gov|archive\.org|usnews|wikipedia", u):
        # {{Official URL}} or a value from Wikidata: read the rendered infobox instead
        _, status, html = fetch.get("https://en.wikipedia.org/wiki/" + quote(article.replace(" ", "_"), safe="_():,'&!-."))
        m = re.search(r'>Website</th>\s*<td[^>]*>.*?href="(https?://[^"]+)"', html or "", re.S) if status == 200 else None
        u = m.group(1) if m else None
    if not u or re.search(r"nces\.ed\.gov|archive\.org|usnews|wikipedia", u):
        return None
    return fetch.norm_url(u.split("?")[0].split("#")[0])


def athletics_site(site):
    """The 'Athletics' link on the school's home page (often its own domain, e.g. gosaints.com)."""
    if not site:
        return None, None
    try:
        final, status, html = fetch.get(site)
    except fetch.Blocked:
        return None, "robots-disallowed"
    if status != 200:
        return None, status
    best = None
    for href, text in re.findall(r'<a\s[^>]*href="([^"#]+)"[^>]*>(.*?)</a>', html, re.S | re.I):
        label = re.sub(r"<[^>]+>|\s+", " ", text).strip().lower()
        url = urljoin(final, href.replace("&amp;", "&"))
        if not url.startswith("http"):
            continue
        score = 3 if label in ("athletics", "go athletics", "varsity athletics") else 2 if "athletics" in label else \
            1 if re.search(r"athletic", href, re.I) else 0
        if score and (best is None or score > best[0]):
            best = (score, url)
    if not best:
        return None, "no athletics link"
    return fetch.norm_url(best[1].split("?")[0]), 200


def check(member):
    site = website(member["article"])
    ath, how = athletics_site(site)
    genders, golf, home = sn.golf_genders(ath) if ath else ([], {}, how)
    return dict(member, website_url=site, athletics_url=ath, genders=genders, golf=golf, home_status=home)


def main():
    division = sys.argv[1]
    members = naia_members() if division == "naia" else njcaa_members()
    print(len(members), division, "members", flush=True)
    with cf.ThreadPoolExecutor(int(os.environ.get("ATHNI_WORKERS", "8"))) as ex:
        checked = list(ex.map(check, members))
    others = sn.other_divisions(division)
    taken = {n.lower() for x in others.values() for n in (x["short_name"], x["name_en"])}
    rows = []
    for c in checked:
        if not c["genders"]:
            continue
        short = sn.short_name(c["name"])
        if short.lower() in taken or any(r["short_name"].lower() == short.lower() for r in rows):
            short = f"{short} ({c['state']})" if c["state"] else c["name"]
        slug = slugify(short)
        while slug in others or any(r["slug"] == slug for r in rows):
            slug += "-" + division
        rows.append({
            "slug": slug, "name_en": c["name"], "short_name": short, "aliases": [], "conference": c["conference"],
            "city": c["city"], "state": c["state"], "nickname": c["nickname"] or None, "website_url": c["website_url"],
            "athletics_url": c["athletics_url"], "genders": c["genders"], "golf_urls": c["golf"],
            "njcaa_division": c.get("njcaa_division"),
            "sources": ["https://en.wikipedia.org/wiki/" + c["list"], "https://en.wikipedia.org/wiki/" + quote(c["article"].replace(" ", "_"))],
        })
    rows.sort(key=lambda r: r["slug"])
    with open(os.path.join(HERE, f"schools-{division}.json"), "w", encoding="utf-8") as fh:
        json.dump(rows, fh, ensure_ascii=False, indent=1)
        fh.write("\n")
    with open(os.path.join(HERE, f"schools-{division}-checked.json"), "w", encoding="utf-8") as fh:
        json.dump(sorted(checked, key=lambda c: c["name"]), fh, ensure_ascii=False, indent=1)
        fh.write("\n")
    print(len(rows), division, "schools with golf;", sum("male" in r["genders"] for r in rows), "men's,",
          sum("female" in r["genders"] for r in rows), "women's;",
          sum(1 for c in checked if c["home_status"] != 200), "without a reachable athletics site")


if __name__ == "__main__":
    main()
