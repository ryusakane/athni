#!/usr/bin/env python3
"""After schools_ncaacom.py changes slugs: move sites/ and history/ files to the new slugs.

Run: python3 data/colleges/collect/rename_slugs.py <old schools-dN.json> <new schools-dN.json>
Matches schools by their NCAA.com slug. Prints each move.
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))


def main(old_path, new_path):
    old = {x["ncaa_slug"]: x["slug"] for x in json.load(open(old_path, encoding="utf-8"))}
    new = {x["ncaa_slug"]: x["slug"] for x in json.load(open(new_path, encoding="utf-8"))}
    for folder in ("sites", "history"):
        moves = [(o, new[k]) for k, o in old.items() if k in new and new[k] != o
                 and os.path.exists(os.path.join(HERE, folder, o + ".json"))]
        for o, n in moves:  # two steps, in case slugs swap
            os.rename(os.path.join(HERE, folder, o + ".json"), os.path.join(HERE, folder, n + ".json.tmp"))
        for o, n in moves:
            path = os.path.join(HERE, folder, n + ".json")
            os.rename(path + ".tmp", path)
            rec = json.load(open(path, encoding="utf-8"))
            rec["slug"] = n
            with open(path, "w", encoding="utf-8") as fh:
                json.dump(rec, fh, ensure_ascii=False, indent=1)
                fh.write("\n")
            print(folder, o, "->", n)


if __name__ == "__main__":
    main(*sys.argv[1:3])
