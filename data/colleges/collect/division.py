"""Which division a collect/ script works on: ATHNI_DIVISION=d1 (default), d2, d3, naia or njcaa.

D1's school list is schools.json (from the NCAA Directory, schools.py); D2/D3 lists are
schools-d2.json / schools-d3.json (from NCAA.com, schools_ncaacom.py); NAIA and NJCAA (junior colleges)
are schools-naia.json / schools-njcaa.json (from Wikipedia's member lists, schools_wiki.py). sites/, history/ and alumni/
hold every division (slugs are unique across divisions); raw/<division>/ is written per division.
"""
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
DIV = os.environ.get("ATHNI_DIVISION", "d1").lower()
DIVISIONS = ("d1", "d2", "d3", "naia", "njcaa")
assert DIV in DIVISIONS, DIV
LABEL = DIV.upper()  # D1, D2, D3, NAIA, NJCAA (build_colleges.py's divisions)


def schools_path(div=DIV):
    return os.path.join(HERE, "schools.json" if div == "d1" else f"schools-{div}.json")


def schools(div=DIV):
    with open(schools_path(div), encoding="utf-8") as fh:
        return json.load(fh)
