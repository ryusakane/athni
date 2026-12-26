#!/usr/bin/env python3
"""Unpack the bundle mac_collect.py made on ryu's Mac (parts sent back as messages) into collect/.

Run: python3 data/colleges/collect/mac_import.py part-01.txt part-02.txt ...   (or a folder of parts)
Each part starts with "ATHNI-BUNDLE i/n". Checks every part is there, then extracts
schools-<division>-mac.json, ncaa-directory-<division>.json, sites/*.json and history/*.json.
Afterwards re-run schools_ncaacom.py for the division (it adds the Mac rows) and merge.py.
"""
import base64
import io
import os
import sys
import tarfile

HERE = os.path.dirname(os.path.abspath(__file__))


def main(args):
    paths = []
    for a in args:
        paths += sorted(os.path.join(a, f) for f in os.listdir(a)) if os.path.isdir(a) else [a]
    parts = {}
    for p in paths:
        head, _, body = open(p).read().strip().partition("\n")
        _, pos = head.split()
        i, n = map(int, pos.split("/"))
        parts[i] = body.strip()
    assert sorted(parts) == list(range(1, n + 1)), f"missing parts: {set(range(1, n + 1)) - set(parts)}"
    data = base64.b64decode("".join(parts[i] for i in range(1, n + 1)))
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as tar:
        names = tar.getnames()
        assert all(not os.path.isabs(x) and ".." not in x.split("/") for x in names), names
        tar.extractall(HERE, filter="data")
    print(len(names), "files extracted")


if __name__ == "__main__":
    main(sys.argv[1:])
