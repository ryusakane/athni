"""Which NCAA division a collect/ script works on: ATHNI_DIVISION=d1 (default), d2 or d3.

D1's school list is schools.json (from the NCAA Directory, schools.py); D2/D3 lists are
schools-d2.json / schools-d3.json (from NCAA.com, schools_ncaacom.py). sites/, history/ and alumni/
hold every division (slugs are unique across divisions); raw/<division>/ is written per division.
"""
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
DIV = os.environ.get("ATHNI_DIVISION", "d1").lower()
assert DIV in ("d1", "d2", "d3"), DIV
LABEL = DIV.upper()


def schools_path(div=DIV):
    return os.path.join(HERE, "schools.json" if div == "d1" else f"schools-{div}.json")


def schools(div=DIV):
    with open(schools_path(div), encoding="utf-8") as fh:
        return json.load(fh)
