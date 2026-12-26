"""Roster and coaching-staff parsers for athletics sites (WMT Digital / Nuxt, Sidearm, plain tables)."""
import html as htmllib
import re

from bs4 import BeautifulSoup

import geo
import nuxt

CLASS = [
    (r"^(r-?|rs-?|redshirt\s*)?(fr|freshman|first[- ]year|1st( year)?|fy)\.?$", "FR"),
    (r"^(r-?|rs-?|redshirt\s*)?(so|soph|sophomore|second[- ]year|2nd( year)?)\.?$", "SO"),
    (r"^(r-?|rs-?|redshirt\s*)?(jr|junior|third[- ]year|3rd( year)?)\.?$", "JR"),
    (r"^(r-?|rs-?|redshirt\s*)?(sr|senior|fourth[- ]year|4th( year)?)\.?$", "SR"),
    (r"^(r-?|rs-?|redshirt\s*)?(gr|grad|graduate|graduate student|5th|fifth[- ]year|5th[- ]year|5th year|6th year|super senior|gs|g|graduate student-athlete|grad student)\.?$", "GR"),
]
COACH_TITLE = re.compile(r"coach|director of (golf )?operations|golf operations|director of golf|head|assistant|volunteer", re.I)
NOT_COACH = re.compile(r"trainer|strength|performance|dietitian|dietician|manager|sport administrator|therap|sports medicine|athletic training|athletic medicine|development|business|cabinet|ambassador|coordinator|supervisor|chief|faculty|scholar|eligibility|productions|athletics director|director of athletic|associate athletic|physician|oversight|content|p\.a\.s\.s|student-athlete experience|student assistant|communications|nutrition|academic|equipment|sport psych|psycholog|athletic director|\bAD\b|sports information|video|creative|media|marketing|ticket|compliance|administrat", re.I)


def class_year(s):
    if not s:
        return None, False
    t = re.sub(r"\s+", " ", str(s)).strip().lower().replace("–", "-")
    t = t.replace("redshirt-", "redshirt ")
    for rx, code in CLASS:
        m = re.match(rx, t)
        if m:
            return code, bool(m.group(1))
    return None, False


def clean(s):
    if s is None:
        return None
    s = re.sub(r"\s+", " ", htmllib.unescape(str(s))).strip()
    return s or None


def player(name, cy, hometown=None, prev=None, high_school=None, major=None):
    code, rs = class_year(cy)
    hometown = clean(hometown)
    out = {"name": clean(name), "class_year": code, "redshirt": rs, "hometown": hometown,
           "country": geo.country(hometown), "previous_school": clean(prev) or clean(high_school),
           "class_raw": clean(cy)}
    if clean(major):
        out["major"] = clean(major)
    return out


def is_coach(title, kind=None):
    title = title or ""
    if NOT_COACH.search(title) and not re.search(r"golf operations|director of operations", title, re.I):
        return False
    if kind in ("coach", "coaching_staff", "coaches"):
        return True
    return bool(COACH_TITLE.search(title)) and not NOT_COACH.search(title)


# --- WMT Digital (Nuxt) ------------------------------------------------------------------------

def _season_key(s):
    m = re.search(r"(\d{4})", s or "")
    return int(m.group(1)) if m else 0


def parse_wmt(text, gender, season=None):
    data = nuxt.decode(text)
    if data is None:
        return None
    rosters = {}
    for o in nuxt.walk(data):
        if isinstance(o.get("player"), dict) and "class_level" in o and o.get("roster_id"):
            rosters.setdefault(str(o["roster_id"]), {"players": [], "staff": [], "season": None, "sport": None})["players"].append(o)
        elif isinstance(o.get("staff_member"), dict) and o.get("roster_id") and "type" in o:
            rosters.setdefault(str(o["roster_id"]), {"players": [], "staff": [], "season": None, "sport": None})["staff"].append(o)
    for o in nuxt.walk(data):
        rid = str(o.get("id")) if o.get("id") is not None else None
        if rid in rosters and isinstance(o.get("season"), dict) and "sport_id" in o:
            m = re.search(r"(20\d\d)[-–/]?(?:20)?(\d\d)", o["season"].get("name") or "")
            rosters[rid]["season"] = f"{m.group(1)}-{m.group(2)}" if m else o["season"].get("name")
            sp = o.get("sport")
            rosters[rid]["sport"] = sp.get("name") if isinstance(sp, dict) else o.get("name")
    if not rosters:
        return None
    golf = [r for r in rosters.values() if "golf" in (r["sport"] or "golf").lower()]
    pool = golf or list(rosters.values())
    if season:
        pool = [r for r in pool if r["season"] == season]
        if not pool:
            return None
    best = max(pool, key=lambda r: (_season_key(r["season"]), len(r["players"])))
    players, seen = [], set()
    for o in best["players"]:
        p = o["player"]
        name = p.get("full_name") or f"{p.get('first_name', '')} {p.get('last_name', '')}"
        if name in seen:
            continue
        seen.add(name)
        cl = o.get("class_level")
        cy = cl.get("name") if isinstance(cl, dict) else None
        players.append(player(name, cy, p.get("hometown"), p.get("previous_school"), p.get("high_school"),
                              o.get("major") or p.get("major")))
    staff, seen = [], set()
    for o in sorted(best["staff"], key=lambda o: int(o.get("order") or 0)):
        m = o["staff_member"]
        name = clean(m.get("full_name") or f"{m.get('first_name', '')} {m.get('last_name', '')}")
        title = clean(o.get("position") or m.get("position"))
        if name in seen or not is_coach(title, o.get("type")):
            continue
        seen.add(name)
        staff.append({"name": name, "title": title, "email": clean(o.get("email") or m.get("email")),
                      "phone": clean(o.get("phone") or m.get("phone"))})
    return {"season": best["season"], "players": players, "coaches": staff, "parser": "wmt"}


# --- Sidearm (classic list markup) -------------------------------------------------------------

def _txt(el, sel):
    x = el.select_one(sel)
    return clean(x.get_text(" ", strip=True)) if x else None


def parse_sidearm(text, gender):
    if "sidearm-roster-player" not in text:
        return None  # skip building the soup (slow on big pages)
    soup = BeautifulSoup(text, "lxml")
    items = soup.select("li.sidearm-roster-player")
    if not items:
        return None
    players = []
    for it in items:
        name = _txt(it, ".sidearm-roster-player-name h3") or _txt(it, ".sidearm-roster-player-name")
        name = re.sub(r"^\d+\s+", "", name or "")
        cy = _txt(it, ".sidearm-roster-player-academic-year")
        home = _txt(it, ".sidearm-roster-player-hometown")
        hs = _txt(it, ".sidearm-roster-player-highschool")
        prev = _txt(it, ".sidearm-roster-player-previous-school")
        major = _txt(it, ".sidearm-roster-player-major")
        players.append(player(name, cy, home, prev, hs, major))
    coaches = []
    for it in soup.select("li.sidearm-roster-coach, .sidearm-roster-coaches tr"):
        name = _txt(it, ".sidearm-roster-coach-name") or _txt(it, "th a") or _txt(it, "td a")
        title = _txt(it, ".sidearm-roster-coach-title") or _txt(it, "td:nth-of-type(2)")
        email = next((a["href"][7:].split("?")[0] for a in it.select('a[href^="mailto:"]')), None)
        phone = next((clean(a.get_text()) for a in it.select('a[href^="tel:"]')), None) or _txt(it, ".sidearm-roster-coach-phone")
        if name and is_coach(title, "coach"):
            coaches.append({"name": name, "title": title, "email": email, "phone": phone})
    season = None
    sel = soup.select_one("#ddl_past_rosters option[selected], select option[selected]")
    # "2026-27" or "2026-2027" (the old pattern read the latter as "2026-20")
    m = re.search(r"(20\d\d)[-–](?:20)?(\d\d)(?!\d)", clean(sel.get_text()) if sel else "") or \
        re.search(r"(20\d\d)[-–](?:20)?(\d\d)\s+[^<]{0,40}Roster", text)
    if m:
        season = f"{m.group(1)}-{m.group(2)}"
    return {"season": season, "players": players, "coaches": coaches, "parser": "sidearm"}


# --- Plain tables (fallback) ------------------------------------------------------------------

HEAD = {"name": re.compile(r"^(full )?name$|^player$", re.I), "class": re.compile(r"^(cl\.?|class|yr\.?|year|academic year|elig\.?)$", re.I),
        "hometown": re.compile(r"hometown", re.I), "prev": re.compile(r"previous school|last school|prev\.? school|transfer", re.I),
        "hs": re.compile(r"high school|^hs$", re.I), "major": re.compile(r"^(academic )?major$", re.I),
        "title": re.compile(r"^(title|position)$", re.I), "email": re.compile(r"e-?mail", re.I), "phone": re.compile(r"phone", re.I)}


def parse_tables(text, gender):
    soup = BeautifulSoup(text, "lxml")
    players, coaches = [], []
    for table in soup.select("table"):
        heads = [clean(th.get_text(" ", strip=True)) or "" for th in table.select("thead th")] or \
                [clean(c.get_text(" ", strip=True)) or "" for c in (table.select_one("tr") or soup.new_tag("tr")).find_all(["th", "td"])]
        col = {}
        for k, rx in HEAD.items():
            for i, h in enumerate(heads):
                if rx.search(h) and k not in col:
                    col[k] = i
        if "name" not in col:
            continue
        for tr in table.select("tbody tr") or table.select("tr")[1:]:
            cells = tr.find_all(["td", "th"])
            if len(cells) < len(heads) - 1:
                continue
            # a leading header cell with no body cell under it (e.g. "Coaching Staff") shifts columns by one
            shift = len(heads) - len(cells) if len(cells) < len(heads) else 0
            get = lambda k: clean(cells[col[k] - shift].get_text(" ", strip=True)) if k in col and 0 <= col[k] - shift < len(cells) else None
            if not get("name"):
                continue
            if "class" in col or "hometown" in col:
                home, prev, hs = get("hometown"), get("prev"), get("hs")
                if home and "/" in heads[col["hometown"]]:
                    # "Hometown / High School (Previous School)" in one column
                    parts = [p.strip() for p in home.split(" / ", 1)]
                    home = parts[0]
                    school = parts[1] if len(parts) > 1 else None
                    prev = prev if col.get("prev") != col["hometown"] else school
                    hs = hs if col.get("hs") != col["hometown"] else school
                players.append(player(get("name"), get("class"), home, prev, hs, get("major")))
            elif "title" in col:
                email = next((a["href"][7:].split("?")[0] for a in tr.select('a[href^="mailto:"]')), None)
                if is_coach(get("title")):
                    coaches.append({"name": get("name"), "title": get("title"), "email": email or get("email"), "phone": get("phone")})
    if not players and not coaches:
        return None
    return {"season": None, "players": players, "coaches": coaches, "parser": "table"}


CARD_LABELS = {"Academic Year": "class", "Class": "class", "Hometown": "hometown", "Last School": "prev",
               "Previous School": "prev", "High School": "hs", "Major": "major"}


def parse_cards(text, gender):
    """Sidearm person cards (list view): name in h3, labelled stats ("Academic Year 3rd", "Hometown ...")."""
    soup = BeautifulSoup(text, "lxml")
    players, seen = [], set()
    for card in soup.select(".s-person-card"):
        h = card.select_one("h3")
        name = clean(h.get_text(" ", strip=True)) if h else None
        if not name or name in seen:
            continue  # the page renders each card twice (list and grid view)
        vals = {}
        for lab in card.select(".sr-only"):
            k = CARD_LABELS.get(clean(lab.get_text(" ", strip=True)) or "")
            if k and lab.parent:
                vals[k] = clean(lab.parent.get_text(" ", strip=True)[len(lab.get_text(" ", strip=True)):])
        if "class" not in vals and "hometown" not in vals:
            continue  # a staff card
        seen.add(name)
        players.append(player(name, vals.get("class"), vals.get("hometown"),
                              vals.get("prev"), vals.get("hs"), vals.get("major")))
    if not players:
        return None
    return {"season": None, "players": players, "coaches": [], "parser": "cards"}


def by_gender(players, text, gender):
    """Some schools list men and women on one golf roster page; Sidearm's JSON-LD marks each person's
    gender ("M"/"F"). When both appear, keep only this team's players."""
    marks = {}
    for m in re.finditer(r'"@type":"Person"[^{}]*?(?:\{[^{}]*\}[^{}]*?)?"name":"([^"]+)","gender":"([MF])"', text):
        marks[re.sub(r"[^a-z]", "", m.group(1).lower())] = m.group(2)
    if len(set(marks.values())) < 2:
        return players
    want = "F" if gender == "female" else "M"
    return [p for p in players if marks.get(re.sub(r"[^a-z]", "", p["name"].lower()), want) == want]


def parse_roster(text, gender, season=None):
    """season ("2016-17") keeps a WMT page to that season's roster instead of the newest one."""
    found = []
    for fn in (parse_wmt, parse_sidearm, parse_tables, parse_cards):
        try:
            r = fn(text, gender, season) if fn is parse_wmt else fn(text, gender)
        except Exception as e:  # keep going with the next parser
            r = None
        if r and r["players"]:
            r["players"] = by_gender(r["players"], text, gender)
            if not r["players"]:
                continue
            if not r["coaches"]:
                # players from cards, coaches from a staff table on the same page
                r["coaches"] = next((x["coaches"] for x in found if x["coaches"]), [])
            return r
        if r:
            found.append(r)
    # coaches only (no roster published yet)
    return next((x for x in found if x["coaches"]), None)


# --- Staff directory (emails / phones for golf staff) ----------------------------------------

def parse_staff_directory(text, gender):
    """Rows under a golf heading in a staff directory table: name, title, email, phone."""
    soup = BeautifulSoup(text, "lxml")
    want = re.compile(r"women'?s golf|w\.? ?golf|golf,? women" if gender == "female" else r"(?<!wo)men'?s golf|m\.? ?golf|golf,? men(?!'?s,? wo)", re.I)
    either = re.compile(r"golf", re.I)
    out = []
    for table in soup.select("table"):
        section = None
        for tr in table.select("tr"):
            cells = tr.find_all(["td", "th"])
            texts = [clean(c.get_text(" ", strip=True)) or "" for c in cells]
            mail = next((a["href"][7:].split("?")[0].strip() for a in tr.select('a[href^="mailto:"]')), None)
            if not mail:
                # Sidearm writes the shown address with a small script (firstHalf + "@" + secondHalf)
                m = re.search(r'firstHalf\s*=\s*"([^"@\s]+)"[^<]*?secondHalf\s*=\s*"([^"@\s]+)"', str(tr))
                mail = f"{m.group(1)}@{m.group(2)}" if m else None
            if (len(cells) == 1 or tr.get("class") and any("category" in c or "header" in c for c in tr.get("class"))) and not mail:
                section = texts[0] if texts else None
                continue
            if not section or not either.search(section):
                continue
            if "women" in section.lower() and gender == "male" or ("men" in section.lower() and "women" not in section.lower() and gender == "female"):
                continue
            tel = next((clean(a.get_text()) for a in tr.select('a[href^="tel:"]')), None)
            if not tel:
                tel = next((t for t in texts if re.fullmatch(r"\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}( ext\.? ?\d+)?", t)), None)
            name = texts[0] if texts else None
            title = texts[1] if len(texts) > 1 else None
            if name:
                out.append({"name": name, "title": title, "email": mail, "phone": tel})
    if not out:
        out = _staff_groups(text, gender)
    return out


def _staff_groups(text, gender):
    """Sidearm Nuxt staff directory: {groupName: "Men's Golf", groupItems: [{firstName, title, emailUsername, ...}]}."""
    data = nuxt.decode(text)
    if data is None:
        return []
    want = "women's golf" if gender == "female" else "men's golf"
    out, seen = [], set()
    for o in nuxt.walk(data):
        if (o.get("groupName") or "").lower() != want or not isinstance(o.get("groupItems"), list):
            continue
        for m in o["groupItems"]:
            if not isinstance(m, dict):
                continue
            name = clean(f"{m.get('firstName') or ''} {m.get('lastName') or ''}")
            if not name or name in seen:
                continue
            seen.add(name)
            email = clean(m.get("email")) or (f"{m['emailUsername']}@{m['emailDomain']}" if m.get("emailUsername") and m.get("emailDomain") else None)
            out.append({"name": name, "title": clean(m.get("title")), "email": email, "phone": clean(m.get("phone"))})
    return out
