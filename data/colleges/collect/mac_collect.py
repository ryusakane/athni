#!/usr/bin/env python3
"""Run on ryu's Mac: collect the D2/D3 schools whose athletics sites refuse requests from cloud servers.

Many athletics sites (behind CloudFront/Imperva) block data-center IPs, so the cloud run of
schools_ncaacom.py could not tell whether they have golf teams. From a home connection they answer
normally. This script, for each division given:
  1. Reads schools-<division>-checked.json (from the cloud run) and, for every school whose
     athletics site was unreachable, checks its golf teams (same code as the cloud run).
  2. Collects those teams' current roster/coaches/socials (collect_sites.py) and past seasons
     (history.py) into sites/ and history/.
  3. Saves the NCAA Directory golf sponsorship lists for the division (the NCAA's own list, which
     also refuses cloud requests) for the double-check in verify.py.
  4. Packs everything into mac-bundle/part-NN.txt (base64 of a .tar.gz, under 60 KB each), so the
     parts can be sent back as messages; mac_import.py unpacks them in the cloud checkout.

Run: python3 data/colleges/collect/mac_collect.py d2 d3
Same AthniDataBot user agent, robots.txt and per-host delay as every other collect script.
"""
import base64
import concurrent.futures as cf
import io
import json
import os
import sys
import tarfile

import collect_sites
import fetch
import history
import schools_ncaacom as sn

HERE = os.path.dirname(os.path.abspath(__file__))
DIRECTORY = "https://web3.ncaa.org/directory/api/directory/memberList?type=12&division={}&sportCode={}"
KEEP = ["orgId", "nameOfficial", "conferenceName", "athleticWebUrl", "webSiteUrl"]


def directory(division):
    roman = {"d2": "II", "d3": "III"}[division]
    out = {}
    for code in ("MGO", "WGO"):
        _, status, text = fetch.get(DIRECTORY.format(roman, code), refresh=True)
        out[code] = [{k: d.get(k) for k in KEEP} | {"state": (d.get("memberOrgAddress") or {}).get("state")}
                     for d in json.loads(text)] if status == 200 else {"status": status}
    return out


def main(divisions):
    files = []
    for division in divisions:
        checked = json.load(open(os.path.join(HERE, f"schools-{division}-checked.json"), encoding="utf-8"))
        current = json.load(open(os.path.join(HERE, f"schools-{division}.json"), encoding="utf-8"))
        d1 = sn.other_divisions(division) | {s["slug"]: s for s in current}
        taken = {n.lower() for x in d1.values() for n in (x["short_name"], x["name_en"])}
        todo = [c for c in checked if not str(c["home_status"]).startswith("200") and c["page"].get("athletics_url")]
        print(division, len(todo), "schools to check", flush=True)
        with cf.ThreadPoolExecutor(8) as ex:
            found = list(ex.map(lambda c: sn.golf_genders(c["page"]["athletics_url"]), todo))
        rows = []
        for c, (genders, golf, home) in zip(todo, found):
            print(f"  {c['ncaa_slug']}: {home} {genders}", flush=True)
            row = sn.school_row(c["ncaa_slug"], c["page"], genders, golf, taken, d1, division)
            if row:
                row["mac_home_status"] = home
                rows.append(row)
                d1[row["slug"]] = row
        path = os.path.join(HERE, f"schools-{division}-mac.json")
        with open(path, "w", encoding="utf-8") as fh:
            json.dump(rows, fh, ensure_ascii=False, indent=1)
        files.append(path)
        with cf.ThreadPoolExecutor(8) as ex:
            for line in ex.map(collect_sites.collect, rows):
                print("  sites", line, flush=True)
        site_paths = [os.path.join(HERE, "sites", r["slug"] + ".json") for r in rows]
        with cf.ThreadPoolExecutor(8) as ex:
            for line in ex.map(history.collect, site_paths):
                print("  history", line, flush=True)
        files += site_paths + [os.path.join(HERE, "history", r["slug"] + ".json") for r in rows]
        dpath = os.path.join(HERE, f"ncaa-directory-{division}.json")
        with open(dpath, "w", encoding="utf-8") as fh:
            json.dump(directory(division), fh, ensure_ascii=False, indent=1)
        files.append(dpath)
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as tar:
        for f in files:
            if os.path.exists(f):
                tar.add(f, arcname=os.path.relpath(f, HERE))
    data = base64.b64encode(buf.getvalue()).decode()
    out = os.path.join(HERE, "mac-bundle")
    os.makedirs(out, exist_ok=True)
    for old in os.listdir(out):
        os.remove(os.path.join(out, old))
    size = 60000
    parts = [data[i:i + size] for i in range(0, len(data), size)]
    for i, part in enumerate(parts, 1):
        with open(os.path.join(out, f"part-{i:02d}.txt"), "w") as fh:
            fh.write(f"ATHNI-BUNDLE {i}/{len(parts)}\n{part}\n")
    print(f"{len(files)} files -> {len(parts)} parts in {out}")


if __name__ == "__main__":
    main(sys.argv[1:] or ["d2", "d3"])
