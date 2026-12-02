#!/usr/bin/env python3
"""Relyk Chains: an offline dependency planner.

Runs with the Python 3 standard library only (3.8 or newer). No packages to
install and no internet needed. Data lives in one SQLite file.

    python3 server.py                 # http://127.0.0.1:8080
    python3 server.py --port 9000 --data /srv/planner-data
    python3 server.py --host 0.0.0.0  # let other machines on the network in
    python3 server.py --open          # also open it in the default browser
    python3 server.py --integrations  # allow live links to Jira (the only outside calls it ever makes)

Environment variables PLANNER_HOST, PLANNER_PORT, PLANNER_DATA,
PLANNER_COALESCE_SECONDS, PLANNER_BACKUPS, PLANNER_INTEGRATIONS=1 and
PLANNER_INTEGRATIONS_ADMIN_TOKEN do the same (the Docker image
uses them). They and the planner.db file name keep the app's old name on
purpose, so existing installs and scripts carry on working.
"""
import argparse
import base64
import hashlib
import hmac
import http.client
import ipaddress
import json
import mimetypes
import os
import re
import socket
import sqlite3
import ssl
import sys
import threading
import time
import urllib.error
import urllib.request
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, quote, unquote, urlencode, urlparse

VERSION = "1.0.0"
ROOT = os.path.dirname(os.path.abspath(__file__))
STATIC = os.path.join(ROOT, "static")
MAX_BODY = 25 * 1024 * 1024
LOCK = threading.Lock()

SCHEMA = """
CREATE TABLE IF NOT EXISTS plans(
  id TEXT PRIMARY KEY, name TEXT NOT NULL, created REAL, updated REAL,
  updated_by TEXT, rev INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS versions(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  plan_id TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  rev INTEGER, ts REAL, user TEXT, note TEXT, nchanges INTEGER DEFAULT 0,
  data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ix_versions_plan ON versions(plan_id, id);
CREATE TABLE IF NOT EXISTS changes(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  plan_id TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  rev INTEGER, ts REAL, user TEXT, item_id TEXT, item_type TEXT,
  item_name TEXT, field TEXT, old TEXT, new TEXT);
CREATE INDEX IF NOT EXISTS ix_changes_plan ON changes(plan_id, id);
CREATE INDEX IF NOT EXISTS ix_changes_item ON changes(plan_id, item_id, id);
"""

CFG = {"data": None, "coalesce": 120, "allowed": set(), "any_host": False, "backups": 14, "csp": None,
       "integrations": False, "admin_token": "", "admin_from": "", "pull_timeout": 120, "sync_gap": 30}
WRITE_METHODS = ("POST", "PUT", "PATCH", "DELETE")
# Plan keys that are only how one viewer looks at the plan; changing them alone is not an edit.
VIEW_KEYS = ("view", "relOpen", "msCollapsed", "extCollapsed", "relCollapsed", "tl", "sample")
BACKUP_RE = re.compile(r"^planner-\d{4}-\d{2}-\d{2}\.db$")


def db():
    con = sqlite3.connect(os.path.join(CFG["data"], "planner.db"), timeout=30)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys=ON")
    return con


def init_db():
    os.makedirs(CFG["data"], exist_ok=True)
    with db() as con:
        con.execute("PRAGMA journal_mode=WAL")
        con.executescript(SCHEMA)
        con.executescript(INT_SCHEMA)
        # When a version row was first made, so autosave merging can't slide forever.
        if "created" not in [c[1] for c in con.execute("PRAGMA table_info(versions)")]:
            con.execute("ALTER TABLE versions ADD COLUMN created REAL")


# ------------------------------------------------------------------- backups

def backup_now(today=None):
    """Copy planner.db to backups/planner-YYYY-MM-DD.db unless today's exists, then keep the newest N."""
    keep = CFG["backups"]
    if keep <= 0:
        return None
    folder = os.path.join(CFG["data"], "backups")
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, "planner-%s.db" % (today or time.strftime("%Y-%m-%d")))
    if not os.path.exists(path):
        tmp = path + ".part"
        src, dst = db(), sqlite3.connect(tmp)
        try:
            src.backup(dst)
        finally:
            dst.close()
            src.close()
        os.replace(tmp, path)
    # The date in the name sorts lexically, so the newest come first.
    names = sorted((n for n in os.listdir(folder) if BACKUP_RE.match(n)), reverse=True)
    for n in names[keep:]:
        os.remove(os.path.join(folder, n))
    return path


def backup_safely():
    try:
        backup_now()
    except Exception as e:  # a failed backup must never stop the server
        sys.stderr.write("backup failed: %r\n" % e)


def backup_loop():
    while True:
        time.sleep(3600)
        backup_safely()


# ---------------------------------------------------------------- validation

def _scalar(v):
    return v is None or (isinstance(v, (str, int, float)) and not isinstance(v, bool))


def check_plan(d):
    """Raise ValueError unless d has the shape diff() and storage rely on."""
    if not isinstance(d, dict):
        raise ValueError("Plan data must be an object")
    if not isinstance(d.get("title", ""), (str, type(None))):
        raise ValueError("Plan title must be text")
    for key in ("items", "releases"):
        if key in d and not isinstance(d[key], list):
            raise ValueError("Plan %s must be a list" % key)
    for i in d.get("items", []):
        if not isinstance(i, dict):
            raise ValueError("Each item must be an object")
        for f in ("id", "type", "parent", "rel", "status"):
            if not _scalar(i.get(f)):
                raise ValueError("Item %s must be text" % f)
        deps = i.get("deps", [])
        if not isinstance(deps, list):
            raise ValueError("Item links must be a list")
        for dep in deps:
            if not isinstance(dep, dict) or not _scalar(dep.get("id")):
                raise ValueError("Each link must be an object with an id")
            lag = dep.get("lag")
            if lag is not None and (isinstance(lag, bool) or not isinstance(lag, (int, float))):
                raise ValueError("Link lag must be a number")
    for r in d.get("releases", []):
        if not isinstance(r, dict) or not _scalar(r.get("id")):
            raise ValueError("Each release must be an object with an id")
    return d


def _text(v, what):
    if v is not None and not isinstance(v, str):
        raise ValueError("%s must be text" % what)
    return v


# ---------------------------------------------------------------- change log

ITEM_FIELDS = [
    ("name", "Name"), ("key", "Ticket key"), ("url", "Link override"), ("parent", "Parent"),
    ("owner", "Owner"), ("team", "Team"), ("status", "Status"),
    ("startBy", "Start by"), ("due", "Due"), ("startedOn", "Started"),
    ("doneOn", "Done"), ("blocker", "External blocker"), ("rel", "Release"),
    ("earliest", "Pinned step"), ("gate", "Pinned gate"), ("target", "Target"), ("ref", "Their ticket"),
    ("color", "Color"), ("notes", "Notes"),
]
REL_FIELDS = [("name", "Name"), ("target", "Target"), ("status", "Status"),
              ("due", "Due"), ("gate", "Pinned gate"), ("notes", "Notes")]
STATUS = {"todo": "Not started", "doing": "In progress", "done": "Done", "blocked": "Blocked",
          "pending": "Not delivered", "committed": "Committed", "atrisk": "At risk", "delivered": "Delivered",
          "planned": "Planned", "active": "In progress", "released": "Released"}
KIND = {"obj": "objective", "feat": "feature", "task": "task",
        "ms": "milestone", "ext": "external"}


def _s(v):
    if v is None:
        return ""
    if isinstance(v, (dict, list)):
        return json.dumps(v, sort_keys=True)
    return str(v)


def _clip(v, n=600):
    v = _s(v)
    return v if len(v) <= n else v[: n - 1] + "…"


def diff(old, new):
    """Return a list of (item_id, item_type, item_name, field, old, new)."""
    old = old or {}
    out = []
    oi = {i["id"]: i for i in old.get("items", []) if isinstance(i, dict) and "id" in i}
    ni = {i["id"]: i for i in new.get("items", []) if isinstance(i, dict) and "id" in i}
    names = {k: v.get("name", "") for k, v in oi.items()}
    names.update({k: v.get("name", "") for k, v in ni.items()})
    rels = {r.get("id"): r.get("name", "") for r in old.get("releases", []) + new.get("releases", []) if isinstance(r, dict)}

    def show(field, v):
        if field == "status":
            return STATUS.get(v, _s(v))
        if field == "parent":
            return names.get(v, "") if v else ""
        if field == "rel":
            return "None" if v == "-" else rels.get(v, "") if v else ""
        return _s(v)

    def dep_txt(d):
        lag = d.get("lag") or 0
        lag_s = (("+" if lag > 0 else "-") + str(abs(lag))) if lag else ""
        return "%s %s%s%s" % (names.get(d.get("id"), "?"), d.get("type", "FS"), lag_s,
                             " blocked" if d.get("st") == "blocked" else "")

    if _s(old.get("title")) != _s(new.get("title")) and old:
        out.append(("plan", "plan", new.get("title", ""), "Plan name", old.get("title", ""), new.get("title", "")))
    # Map layout settings (planner issue #53): each step's own width, the task box width and what task boxes show.
    ttl = new.get("title", "")
    ow, nw = old.get("stepW"), new.get("stepW")
    ow, nw = (ow if isinstance(ow, dict) else {}), (nw if isinstance(nw, dict) else {})
    px = lambda v: "%spx" % v if v else "default"
    for k in sorted(set(ow) | set(nw), key=lambda k: (len(str(k)), str(k))):
        if _s(ow.get(k)) != _s(nw.get(k)):
            out.append(("plan", "plan", ttl, "Step %s width" % k, px(ow.get(k)), px(nw.get(k))))
    if _s(old.get("taskW")) != _s(new.get("taskW")):
        tw = lambda v: "%spx" % v if v else "Fill the step"
        out.append(("plan", "plan", ttl, "Task box width", tw(old.get("taskW")), tw(new.get("taskW"))))
    if (old.get("taskLabel") == "key") != (new.get("taskLabel") == "key"):
        tl = lambda v: "Ticket key only" if v == "key" else "ID and name"
        out.append(("plan", "plan", ttl, "Task box shows", tl(old.get("taskLabel")), tl(new.get("taskLabel"))))
    # Live sync link (optional `sync`: {int, scope}): which integration and which issues the plan follows.
    link = lambda d: "%s: %s" % (d["int"], d.get("scope", "")) if isinstance(d, dict) and d.get("int") else ""
    if link(old.get("sync")) != link(new.get("sync")):
        out.append(("plan", "plan", ttl, "Live sync", link(old.get("sync")), link(new.get("sync"))))
    # Plan settings that change what every reader sees: where ticket links point, how ids show, the as-of date.
    if _s(old.get("ticketUrl")) != _s(new.get("ticketUrl")):
        out.append(("plan", "plan", ttl, "Ticket link address", _s(old.get("ticketUrl")), _s(new.get("ticketUrl"))))
    if (old.get("itemIds") == "key") != (new.get("itemIds") == "key"):
        ids = lambda v: "Ticket keys" if v == "key" else "Outline numbers"
        out.append(("plan", "plan", ttl, "Item IDs", ids(old.get("itemIds")), ids(new.get("itemIds"))))
    oc, nc = old.get("cal"), new.get("cal")
    oa = _s((oc if isinstance(oc, dict) else {}).get("asof"))
    na = _s((nc if isinstance(nc, dict) else {}).get("asof"))
    if oa != na:
        out.append(("plan", "plan", ttl, "As-of date", oa, na))
    # Priority order (planner issue #73): at most one line per save. One task moved, ranked or taken off the list
    # shows on that task ("Priority 3 → 2"); anything more is one plan line with the old and new order.
    pc = _prio_change(_prio(old, oi, ni), _prio(new, ni, ni), ni, ttl)
    if pc:
        out.append(pc)

    for iid, it in ni.items():
        kind = KIND.get(it.get("type"), it.get("type", ""))
        if iid not in oi:
            out.append((iid, kind, it.get("name", ""), "Created", "", it.get("name", "")))
            continue
        was = oi[iid]
        for f, label in ITEM_FIELDS:
            a, b = was.get(f), it.get(f)
            if _s(a) != _s(b) and not (a in (None, "") and b in (None, "")):
                out.append((iid, kind, it.get("name", ""), label, show(f, a), show(f, b)))
        od = {d.get("id"): d for d in was.get("deps", []) if isinstance(d, dict)}
        nd = {d.get("id"): d for d in it.get("deps", []) if isinstance(d, dict)}
        for did, d in nd.items():
            if did not in od:
                out.append((iid, kind, it.get("name", ""), "Link added", "", dep_txt(d)))
            elif json.dumps(od[did], sort_keys=True) != json.dumps(d, sort_keys=True):
                # Only the line's hand nudge on the map changed (planner issue #36): say so, not "Link changed".
                if _no_nudge(od[did]) == _no_nudge(d):
                    out.append((iid, kind, it.get("name", ""), "Line position", dep_txt(d) + _pos(od[did]), dep_txt(d) + _pos(d)))
                else:
                    out.append((iid, kind, it.get("name", ""), "Link changed", dep_txt(od[did]) + _note(od[did]), dep_txt(d) + _note(d)))
        for did, d in od.items():
            if did not in nd:
                out.append((iid, kind, it.get("name", ""), "Link removed", dep_txt(d), ""))
    for iid, it in oi.items():
        if iid not in ni:
            out.append((iid, KIND.get(it.get("type"), ""), it.get("name", ""), "Deleted", it.get("name", ""), ""))

    orl = {r.get("id"): r for r in old.get("releases", []) if isinstance(r, dict)}
    nrl = {r.get("id"): r for r in new.get("releases", []) if isinstance(r, dict)}
    for rid, r in nrl.items():
        if rid not in orl:
            out.append((rid, "release", r.get("name", ""), "Created", "", r.get("name", "")))
            continue
        for f, label in REL_FIELDS:
            if _s(orl[rid].get(f)) != _s(r.get(f)):
                out.append((rid, "release", r.get("name", ""), label, _s(orl[rid].get(f)), _s(r.get(f))))
    for rid, r in orl.items():
        if rid not in nrl:
            out.append((rid, "release", r.get("name", ""), "Deleted", r.get("name", ""), ""))
    return out


def _prio(d, items, keep):
    """A plan's priority list: task ids in rank order, each once, leaving out tasks not in `keep` (deleted ones)."""
    v = d.get("prio")
    out, seen = [], set()
    for i in v if isinstance(v, list) else []:
        if isinstance(i, str) and i not in seen and i in keep and items.get(i, {}).get("type") == "task":
            seen.add(i)
            out.append(i)
    return out


def _prio_change(a, b, items, ttl):
    """The change-log row for priority list a becoming b, or None when it's the same."""
    if a == b:
        return None
    n = min(len(a), len(b))
    lo = 0
    while lo < n and a[lo] == b[lo]:
        lo += 1
    hi = 0
    while hi < n - lo and a[-1 - hi] == b[-1 - hi]:
        hi += 1
    # A task whose move alone explains the change (two neighbours swapping give two: the larger move, then the one
    # that went up, wins). Ranks are 1-based; a task off the list counts as after the end.
    cands = [t for t in dict.fromkeys(a[lo:len(a) - hi] + b[lo:len(b) - hi])
             if [x for x in a if x != t] == [x for x in b if x != t]]
    pos = lambda l, t: l.index(t) if t in l else len(l)
    if cands:
        t = max(cands, key=lambda t: (abs(pos(a, t) - pos(b, t)), pos(a, t) > pos(b, t)))
        rank = lambda l: str(l.index(t) + 1) if t in l else "Not prioritized"
        return (t, KIND["task"], items[t].get("name", ""), "Priority", rank(a), rank(b))
    lbl = lambda t: str(items[t].get("key") or "").strip() or items[t].get("name", "")
    top = lambda l: ", ".join("%d %s" % (i + 1, lbl(t)) for i, t in enumerate(l)) or "None"
    return ("plan", "plan", ttl, "Priority order", top(a), top(b))


def _note(d):
    return " (%s)" % d["note"] if d.get("note") else ""


def _no_nudge(d):
    return {k: v for k, v in d.items() if k != "nudge"}


def _pos(d):
    return ", adjusted" if d.get("nudge") else ", automatic"


# ------------------------------------------------------------------- storage

def plan_row(r, with_data=False):
    p = {"id": r["id"], "name": r["name"], "created": r["created"], "updated": r["updated"],
         "updated_by": r["updated_by"], "rev": r["rev"], "archived": bool(r["archived"])}
    if with_data:
        p["data"] = json.loads(r["data"])
    return p


def create_plan(con, name, data, user):
    pid = uuid.uuid4().hex[:12]
    now = time.time()
    data = data if isinstance(data, dict) else {}
    data["title"] = (name or data.get("title") or "Untitled plan")[:200]
    blob = json.dumps(data, separators=(",", ":"))
    con.execute("INSERT INTO plans(id,name,created,updated,updated_by,rev,archived,data) VALUES(?,?,?,?,?,1,0,?)",
                (pid, data["title"], now, now, user, blob))
    con.execute("INSERT INTO versions(plan_id,rev,ts,user,note,nchanges,data,created) VALUES(?,?,?,?,?,?,?,?)",
                (pid, 1, now, user, "Created", 0, blob, now))
    con.execute("INSERT INTO changes(plan_id,rev,ts,user,item_id,item_type,item_name,field,old,new) VALUES(?,?,?,?,?,?,?,?,?,?)",
                (pid, 1, now, user, "plan", "plan", data["title"], "Plan created", "", data["title"]))
    return pid


def save_plan(con, pid, data, user, note=None, force_version=False):
    r = con.execute("SELECT * FROM plans WHERE id=?", (pid,)).fetchone()
    old = json.loads(r["data"])
    rev = r["rev"] + 1
    now = time.time()
    changes = diff(old, data)
    blob = json.dumps(data, separators=(",", ":"))
    name = (data.get("title") or r["name"] or "Untitled plan")[:200]
    con.execute("UPDATE plans SET name=?,updated=?,updated_by=?,rev=?,data=? WHERE id=?",
                (name, now, user, rev, blob, pid))
    con.executemany(
        "INSERT INTO changes(plan_id,rev,ts,user,item_id,item_type,item_name,field,old,new) VALUES(?,?,?,?,?,?,?,?,?,?)",
        [(pid, rev, now, user, c[0], c[1], _clip(c[2], 200), c[3], _clip(c[4]), _clip(c[5])) for c in changes])
    last = con.execute("SELECT * FROM versions WHERE plan_id=? ORDER BY id DESC LIMIT 1", (pid,)).fetchone()
    # The window runs from when the merged version was created (rows from before the column fall back to ts),
    # so a long session still leaves a restore point every `coalesce` seconds.
    if (not force_version and not note and last is not None and not last["note"]
            and last["user"] == user and now - (last["created"] or last["ts"]) < CFG["coalesce"]):
        con.execute("UPDATE versions SET rev=?,ts=?,nchanges=nchanges+?,data=?,created=COALESCE(created,ts) WHERE id=?",
                    (rev, now, len(changes), blob, last["id"]))
    else:
        con.execute("INSERT INTO versions(plan_id,rev,ts,user,note,nchanges,data,created) VALUES(?,?,?,?,?,?,?,?)",
                    (pid, rev, now, user, note, len(changes), blob, now))
    return rev, now, len(changes)


# -------------------------------------------------------------- integrations
# Live links to issue trackers (Jira; more providers register in INT_KINDS). Nothing here opens a connection unless
# the server was started with --integrations (CFG["integrations"]); _http() checks it again on every call. Each
# provider has one row in `integrations` (its kind is its id). Tokens stay in that table: int_public() never returns
# them, only has_token. Pulls are cached per (provider, scope) in int_pulls so every browser sees the same result.

class IntError(Exception):
    """A provider call failed; the message is safe to show (it never holds the token)."""


INT_KINDS = {}
# Settings a provider row keeps besides its token. All optional except base_url (required to turn it on).
INT_CFG = ("deployment", "base_url", "email", "start_field", "epic_field", "project", "issue_type", "ca_file",
           "insecure", "allow", "allow_http")
# On-premises transport options. A cloud deployment never uses them; they stay stored for switching back.
INT_ONPREM = ("ca_file", "insecure", "allow_http")
INT_MAX = 2000                 # issues per pull, so one huge scope can't fill the database
INT_PAGES = 40                 # pages per provider loop, whatever the replies say
INT_BODY = 20 * 1024 * 1024    # largest provider reply read
INT_INTERVALS = (0, 5, 15, 30, 60, 240, 1440)   # minutes between background pulls; 0 = off
INT_SCOPES = 50                # distinct scopes per integration that plans may follow
INT_POLLED = {}                # kind -> time of the last background pull
INT_RUNNING = set()            # (kind, scope) pulls in progress: one at a time each
INT_MANUAL = {}                # (kind, scope) -> time of the last manual sync
INT_GUARD = threading.Lock()   # guards INT_RUNNING and INT_MANUAL
CTRL_RE = re.compile(r"[\x00-\x1f\x7f]")


class _SameHostRedirect(urllib.request.HTTPRedirectHandler):
    """Follow a redirect only on the same scheme and host, so the token is never sent anywhere else."""
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        a, b = urlparse(req.full_url), urlparse(newurl)
        if (a.scheme, a.netloc) != (b.scheme, b.netloc):
            raise IntError("The server redirected to another address (%s); set the base URL to that address" % b.netloc)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def _err_text(raw):
    """A short message from a provider's error body (Jira errorMessages/errors, GitHub/GitLab message)."""
    try:
        j = json.loads(raw)
    except ValueError:
        return re.sub(r"\s+", " ", raw)[:200]
    if isinstance(j, dict):
        parts = list(j.get("errorMessages") or [])
        for k in ("errors", "message", "error"):
            v = j.get(k)
            if isinstance(v, dict):
                parts += ["%s: %s" % kv for kv in v.items()]
            elif isinstance(v, list):
                parts += [str(x) for x in v]
            elif v:
                parts.append(str(v))
        if parts:
            return "; ".join(parts)[:300]
    return str(j)[:200]


def _http(cfg, method, url, headers=None, body=None):
    """One provider call. Returns the decoded JSON reply (None when empty) or raises IntError.

    cfg["_deadline"] (set by int_pull) bounds the whole pull, not just each socket operation."""
    if not CFG["integrations"]:
        raise IntError("Integrations are off on this server")
    host = urlparse(url).netloc
    if not url.startswith("https:") and not cfg.get("allow_http"):
        raise IntError("Only https:// addresses are allowed for %s" % host)
    deadline = cfg.get("_deadline")
    left = lambda: deadline - time.time() if deadline else 30
    if left() <= 0:
        raise IntError("%s took longer than the server allows for one sync" % host)
    handlers = [_SameHostRedirect()]
    if url.startswith("https:"):
        try:
            ctx = ssl.create_default_context(cafile=cfg.get("ca_file") or None)
        except (OSError, ssl.SSLError):
            raise IntError("Could not read the CA bundle %s" % cfg.get("ca_file"))
        if cfg.get("insecure"):
            ctx.check_hostname = False
            ctx.verify_mode = ssl.CERT_NONE
        handlers.append(urllib.request.HTTPSHandler(context=ctx))
    h = {"Accept": "application/json", "User-Agent": "Relyk-Chains/" + VERSION}
    h.update(headers or {})
    data = None
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        h["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=h, method=method)
    try:
        with urllib.request.build_opener(*handlers).open(req, timeout=max(1, min(30, left()))) as r:
            # Read in chunks so a server that trickles bytes still hits the deadline.
            chunks, n = [], 0
            while n <= INT_BODY:
                if left() <= 0:
                    raise IntError("%s took longer than the server allows for one sync" % host)
                c = r.read(65536)
                if not c:
                    break
                chunks.append(c)
                n += len(c)
            raw = b"".join(chunks)
    except urllib.error.HTTPError as e:
        raw = e.read(4000).decode("utf-8", "replace")
        hint = {401: " (check the token)", 403: " (the token lacks permission)", 404: " (check the base URL)"}.get(e.code, "")
        raise IntError("%s answered %d%s: %s" % (host, e.code, hint, _err_text(raw)))
    except IntError:
        raise
    except urllib.error.URLError as e:
        # Only the OS's own wording: exception text from header handling can quote the request.
        why = e.reason.strerror if isinstance(e.reason, OSError) and e.reason.strerror else "connection failed"
        raise IntError("Could not reach %s: %s" % (host, why))
    except socket.timeout:
        raise IntError(("%s took longer than the server allows for one sync" if left() <= 1 else "%s did not answer in time") % host)
    except (OSError, ValueError, http.client.HTTPException):
        raise IntError("Could not reach %s: connection or request failed" % host)
    if len(raw) > INT_BODY:
        raise IntError("%s sent a reply larger than %d MB" % (host, INT_BODY // 1048576))
    if not raw.strip():
        return None
    try:
        return json.loads(raw.decode("utf-8"))
    except ValueError:
        raise IntError("%s did not answer with JSON; check the base URL" % host)


def _allow(cfg):
    """The admin's allow-list for this integration: project keys (Jira) or owner/repo and group prefixes."""
    return [a for a in re.split(r"[\s,]+", cfg.get("allow") or "") if a]


def _need_allow(cfg, label):
    if not _allow(cfg):
        raise IntError("No projects are allowed for %s yet. An admin sets them in Settings > Integrations." % label)


def _day(v):
    v = v if isinstance(v, str) else ""
    return v[:10] if re.match(r"^\d{4}-\d{2}-\d{2}", v) else ""


def _rec(**kw):
    """A normalized issue: the one shape every provider returns and the page turns into import rows."""
    r = {"key": "", "url": "", "title": "", "type": "", "status": "", "status_category": "todo", "assignee": "",
         "due": "", "start": "", "done": "", "parent_key": "", "blocks": [], "labels": [], "release": ""}
    r.update(kw)
    return r


class Jira:
    """Jira Cloud (email + API token, REST v3) or Data Center / Server (personal access token as a bearer token, v2).

    Scope: a JQL query. REST v2 search pages with startAt; v3 uses /search/jql with nextPageToken.
    Field mapping matches the Jira CSV import (static/js/import.js, IFIELDS)."""
    kind, label = "jira", "Jira"
    scope_hint = "JQL, e.g. project = PLAT ORDER BY rank"
    # Deployment tabs ("cloud" first); cloud_base None means the admin types the cloud site's own address.
    deployments = (("cloud", "Cloud"), ("server", "Data Center/Server"))
    cloud_base = None
    cloud_hosts = ("atlassian.net",)
    # Settings its card shows, and the card's wording per deployment tab.
    fields = INT_CFG
    hints = {"cloud_url": "https://your-site.atlassian.net", "cloud_say": "Your Jira Cloud site's https:// address.",
             "cloud_token_label": "API token", "cloud_token": "An Atlassian API token made by the account with that email.",
             "base_url": "https://jira.example.mil", "base_say": "Your Jira's own https:// address.",
             "token_label": "Personal access token", "token": "A Data Center or Server personal access token.",
             "project": "PLAT", "allow_label": "Projects plans may follow", "allow": "PLAT, OPS",
             "allow_say": "Project keys, separated by commas."}
    CAT = {"new": "todo", "indeterminate": "doing", "done": "done"}
    # Plan status to Jira status category, for pushes. Blocked has no category, so it is never pushed.
    PUSH_CAT = {"todo": "new", "doing": "indeterminate", "done": "done"}
    KEY_RE = re.compile(r"^[A-Za-z][A-Za-z0-9_]*-\d+$")

    @staticmethod
    def effective(c):
        c["api_version"] = "3" if c["deployment"] == "cloud" else "2"
        if c["deployment"] == "server":
            c["email"] = ""

    @classmethod
    def key_ok(cls, cfg, key):
        """The key is a Jira issue in a project the admin allows now."""
        return bool(cls.KEY_RE.match(key or "")) and key.rsplit("-", 1)[0].upper() in {a.upper() for a in _allow(cfg)}

    @staticmethod
    def owns(cfg):
        """Plan fields Jira is the source of truth for: a sync overwrites them, even with a blank."""
        return ["name", "status", "owner", "due"] + (["startBy"] if cfg.get("start_field") else [])

    @staticmethod
    def _auth(cfg):
        tok = cfg.get("token") or ""
        if cfg.get("email"):
            return {"Authorization": "Basic " + base64.b64encode(("%s:%s" % (cfg["email"], tok)).encode()).decode()}
        return {"Authorization": "Bearer " + tok}

    @classmethod
    def _call(cls, cfg, method, path, body=None, ver=None):
        url = "%s/rest/api/%s/%s" % (cfg["base_url"].rstrip("/"), ver or cfg.get("api_version") or "2", path)
        return _http(cfg, method, url, cls._auth(cfg), body)

    @classmethod
    def test(cls, cfg):
        me = cls._call(cfg, "GET", "myself") or {}
        return "Connected as %s" % (me.get("displayName") or me.get("name") or me.get("emailAddress") or "unknown user")

    @classmethod
    def jql(cls, cfg, scope):
        """The editor's JQL inside the admin's project allow-list: project in (…) AND (<jql>) ORDER BY …"""
        _need_allow(cfg, cls.label)
        keys = [a.upper() for a in _allow(cfg)]
        if not all(re.match(r"^[A-Z][A-Z0-9_]{0,49}$", k) for k in keys):
            raise IntError("Allowed Jira projects must be project keys, like PLAT")
        s = scope.strip()
        m = re.search(r"\s*\border\s+by\s+[\w\s,.\-\"']+$", s, re.I)
        order = m.group(0).strip() if m else ""
        s = s[:m.start()].strip() if m else s
        # Parentheses must balance outside quotes, or "x) OR (project = OTHER" would step out of the allow-list.
        depth, quote_ch, esc_next = 0, None, False
        for ch in s:
            if esc_next:
                esc_next = False
            elif ch == "\\":
                esc_next = True
            elif quote_ch:
                quote_ch = None if ch == quote_ch else quote_ch
            elif ch in "\"'":
                quote_ch = ch
            elif ch == "(":
                depth += 1
            elif ch == ")":
                depth -= 1
                if depth < 0:
                    break
        if depth or quote_ch:
            raise IntError("The JQL has unbalanced brackets or quotes")
        q = "project in (%s)" % ", ".join(keys) + (" AND (%s)" % s if s else "")
        return (q + " " + order).strip(), set(keys)

    @classmethod
    def pull(cls, cfg, scope):
        jql, keys = cls.jql(cfg, scope)
        fields = ["summary", "issuetype", "status", "assignee", "duedate", "parent", "issuelinks", "labels",
                  "fixVersions", "resolutiondate"] + [cfg[f] for f in ("start_field", "epic_field") if cfg.get(f)]
        issues, ver = [], str(cfg.get("api_version") or "2")
        q = {"jql": jql, "fields": ",".join(fields), "maxResults": 100}
        for _ in range(INT_PAGES):
            if len(issues) >= INT_MAX:
                break
            if ver == "3":
                page = cls._call(cfg, "GET", "search/jql?" + urlencode(q)) or {}
            else:
                page = cls._call(cfg, "GET", "search?" + urlencode(dict(q, startAt=len(issues)))) or {}
            if not isinstance(page, dict):
                raise IntError("Jira answered the search with something other than a result page")
            got = page.get("issues") if isinstance(page.get("issues"), list) else []
            issues += got
            if ver == "3":
                if page.get("isLast", True) or not page.get("nextPageToken") or not got:
                    break
                q["nextPageToken"] = str(page["nextPageToken"])
            elif not got or len(issues) >= (page.get("total") if isinstance(page.get("total"), int) else 0):
                break
        base = cfg["base_url"].rstrip("/")
        # Only issues from allowed projects, whatever the search returned.
        return [cls._norm(cfg, base, i) for i in issues[:INT_MAX] if isinstance(i, dict) and isinstance(i.get("key"), str)
                and i["key"].split("-")[0].upper() in keys]

    @classmethod
    def _norm(cls, cfg, base, i):
        f = i.get("fields") or {}
        st = f.get("status") or {}
        name = lambda v: (v or {}).get("name", "") if isinstance(v, dict) else ""
        epic = f.get(cfg.get("epic_field")) if cfg.get("epic_field") else None
        blocks = [l["outwardIssue"]["key"] for l in f.get("issuelinks") or []
                  if isinstance(l, dict) and (name(l.get("type")).lower() == "blocks"
                                              or (l.get("type") or {}).get("outward", "").lower() == "blocks")
                  and isinstance(l.get("outwardIssue"), dict) and l["outwardIssue"].get("key")]
        vers = [name(v) for v in f.get("fixVersions") or [] if name(v)]
        return _rec(key=i["key"], url="%s/browse/%s" % (base, i["key"]), title=f.get("summary") or "",
                    type=name(f.get("issuetype")), status=st.get("name", ""),
                    status_category=cls.CAT.get((st.get("statusCategory") or {}).get("key"), "todo"),
                    assignee=(f.get("assignee") or {}).get("displayName", "") if f.get("assignee") else "",
                    due=_day(f.get("duedate")), start=_day(f.get(cfg.get("start_field"))) if cfg.get("start_field") else "",
                    done=_day(f.get("resolutiondate")),
                    parent_key=(f.get("parent") or {}).get("key", "") or (epic if isinstance(epic, str) else ""),
                    blocks=blocks, labels=[str(x) for x in f.get("labels") or []], release=vers[0] if vers else "")

    @classmethod
    def _user(cls, cfg, who):
        """Jira user to assign: Cloud wants an accountId, Data Center a user name. Exact display name wins."""
        cloud = bool(cfg.get("email"))
        found = cls._call(cfg, "GET", "user/search?" + urlencode({"query" if cloud else "username": who}),
                          ver="3" if cloud else "2") or []
        exact = [u for u in found if str(u.get("displayName", "")).lower() == who.lower()]
        pick = exact or (found if len(found) == 1 else [])
        if not pick:
            raise IntError("No single Jira user matches \"%s\"" % who)
        return {"accountId": pick[0]["accountId"]} if cloud else {"name": pick[0]["name"]}

    @classmethod
    def push(cls, cfg, ch):
        """Apply one item's changes. Returns [(field, ok, error)]."""
        key, out = ch["key"], []
        if not cls.KEY_RE.match(key):
            return [("key", False, "%s is not a Jira key" % key)]
        k = quote(key)

        def step(field, fn):
            try:
                fn()
                out.append((field, True, ""))
            except IntError as e:
                out.append((field, False, str(e)))

        if "status" in ch:
            def tr():
                want = cls.PUSH_CAT.get(ch["status"])
                if not want:
                    raise IntError("Blocked has no Jira status category; change it in Jira")
                ts = (cls._call(cfg, "GET", "issue/%s/transitions" % k) or {}).get("transitions") or []
                t = [t for t in ts if ((t.get("to") or {}).get("statusCategory") or {}).get("key") == want]
                if not t:
                    raise IntError("No transition from its current status leads to %s" % ch["status"])
                cls._call(cfg, "POST", "issue/%s/transitions" % k, {"transition": {"id": t[0]["id"]}})
            step("status", tr)
        if "assignee" in ch:
            who = (ch["assignee"] or "").strip()
            step("assignee", lambda: cls._call(cfg, "PUT", "issue/%s/assignee" % k,
                                               cls._user(cfg, who) if who else
                                               ({"accountId": None} if cfg.get("email") else {"name": None})))
        if "due" in ch:
            step("due", lambda: cls._call(cfg, "PUT", "issue/%s" % k, {"fields": {"duedate": ch["due"] or None}}))
        for other in ch.get("blocks") or []:
            if not cls.KEY_RE.match(other):
                out.append(("blocks", False, "%s is not a Jira key" % other))
                continue
            # Jira's create-link call reads "inwardIssue blocks outwardIssue" for the Blocks type.
            step("blocks %s" % other, lambda o=other: cls._call(cfg, "POST", "issueLink", {
                "type": {"name": "Blocks"}, "inwardIssue": {"key": key}, "outwardIssue": {"key": o}}))
        return out

    @classmethod
    def create(cls, cfg, it):
        if not cfg.get("project"):
            raise IntError("Set the project key for new issues in Settings > Integrations > Jira")
        if cfg["project"].upper() not in [a.upper() for a in _allow(cfg)]:
            raise IntError("The project for new issues must be one of the allowed projects")
        f = {"project": {"key": cfg["project"]}, "summary": it.get("title") or "Untitled",
             "issuetype": {"name": cfg.get("issue_type") or "Task"}}
        if _day(it.get("due")):
            f["duedate"] = _day(it["due"])
        r = cls._call(cfg, "POST", "issue", {"fields": f}) or {}
        if not r.get("key"):
            raise IntError("Jira did not return the new issue's key")
        return r["key"], "%s/browse/%s" % (cfg["base_url"].rstrip("/"), r["key"])


INT_KINDS["jira"] = Jira


def _git_path(p, what):
    """A safe group/project path: word segments only, never "." or "..", and nothing URL-special."""
    segs = p.strip("/").split("/")
    if len(segs) < 2 or any(not re.match(r"^[\w.\-]{1,100}$", s) or s in (".", "..") for s in segs):
        raise IntError("Enter a %s path, like %s, optionally followed by milestone:Name" % what)
    return "/".join(segs)


def _git_allowed(cfg, path, label):
    """The path is one of the admin's allowed owner/repo entries, or inside an allowed group prefix."""
    _need_allow(cfg, label)
    low = path.lower()
    if not any(low == a.lower().strip("/") or low.startswith(a.lower().strip("/") + "/") for a in _allow(cfg)):
        raise IntError("%s is not in the projects an admin allowed for %s" % (path, label))
    return path


def _ref_scope(scope, what):
    """Split "owner/repo milestone:Name" into (path, milestone or "")."""
    m = re.match(r"^(\S+)(?:\s+milestone:\s*(.+))?$", scope.strip())
    if not m:
        raise IntError("Enter a %s path, like %s, optionally followed by milestone:Name" % what)
    return _git_path(m.group(1), what), (m.group(2) or "").strip()


def _ref_key(key):
    """"group/project#12" -> ("group/project", "12"), or None for anything else (".." segments included)."""
    m = re.match(r"^([\w.\-]+(?:/[\w.\-]+)+)#(\d{1,9})$", key or "")
    if not m or any(s in (".", "..") for s in m.group(1).split("/")):
        return None
    return m.group(1), m.group(2)


def _git_key_ok(cfg, key):
    """An owner/repo#n key whose repository the admin allows now."""
    ref = _ref_key(key)
    try:
        return bool(ref) and bool(_git_allowed(cfg, ref[0], "this tracker"))
    except IntError:
        return False


def _num(v):
    if isinstance(v, bool) or not isinstance(v, int):
        raise IntError("The tracker sent an issue without a usable number")
    return v


def _git_cat(state, labels):
    if state == "closed":
        return "done"
    return "doing" if any(re.search(r"progress|doing", l, re.I) for l in labels) else "todo"


class GitHub:
    """GitHub or GitHub Enterprise Server, REST v3 with a token. Scope: owner/repo, optionally milestone:Title.

    Milestones become releases; an issue with sub-issues becomes a feature over them. Keys are owner/repo#n."""
    kind, label = "github", "GitHub"
    scope_hint = "owner/repo, optionally milestone:Title"
    # GitHub.com's API address is fixed; Enterprise Server is the admin's own, with the on-premises options.
    deployments = (("cloud", "GitHub.com"), ("server", "Enterprise Server"))
    cloud_base = "https://api.github.com"
    cloud_hosts = ("api.github.com", "github.com")
    fields = ("base_url", "project", "ca_file", "insecure", "allow", "allow_http")
    hints = {"cloud_say": "Fixed for GitHub.com. The server only calls it because it was started with --integrations.",
             "cloud_token_label": "Token", "cloud_token": "A GitHub.com personal access token with issues read (and write, to send changes).",
             "base_url": "https://github.example.mil/api/v3", "base_say": "Your Enterprise Server's REST API address, https://<host>/api/v3.",
             "token_label": "Token", "token": "A personal access token with issues read (and write, to send changes).",
             "project": "owner/repo", "allow_label": "Repositories plans may follow", "allow": "acme/shop, acme",
             "allow_say": "owner/repo entries, or an owner to allow all its repositories, separated by commas."}

    @staticmethod
    def key_ok(cfg, key):
        return _git_key_ok(cfg, key)

    @staticmethod
    def owns(cfg):
        return ["name", "status", "owner"]

    @staticmethod
    def _call(cfg, method, path, body=None):
        return _http(cfg, method, cfg["base_url"].rstrip("/") + "/" + path,
                     {"Authorization": "Bearer " + (cfg.get("token") or ""), "Accept": "application/vnd.github+json",
                      "X-GitHub-Api-Version": "2022-11-28"}, body)

    @classmethod
    def test(cls, cfg):
        return "Connected as %s" % ((cls._call(cfg, "GET", "user") or {}).get("login") or "unknown user")

    @classmethod
    def pull(cls, cfg, scope):
        repo, ms = _ref_scope(scope, ("repository", "owner/repo"))
        _git_allowed(cfg, repo, cls.label)
        q = {"state": "all", "per_page": 100}
        if ms:
            all_ms = cls._call(cfg, "GET", "repos/%s/milestones?state=all&per_page=100" % repo) or []
            hit = [m for m in all_ms if isinstance(m, dict) and m.get("title") == ms]
            if not hit:
                raise IntError("No milestone called %s in %s" % (ms, repo))
            q["milestone"] = _num(hit[0].get("number"))
        issues = []
        for page in range(1, INT_PAGES + 1):
            got = cls._call(cfg, "GET", "repos/%s/issues?%s" % (repo, urlencode(dict(q, page=page)))) or []
            if not isinstance(got, list):
                raise IntError("GitHub answered with something other than a list of issues")
            issues += [i for i in got if isinstance(i, dict) and "pull_request" not in i]
            if len(got) < 100 or len(issues) >= INT_MAX:
                break
        recs = {}
        for i in issues[:INT_MAX]:
            labels = [l.get("name", "") if isinstance(l, dict) else str(l) for l in i.get("labels") or []]
            key = "%s#%d" % (repo, _num(i.get("number")))
            recs[key] = _rec(key=key, url=i.get("html_url") or "", title=i.get("title") or "", type="Issue",
                             status=i.get("state", ""), status_category=_git_cat(i.get("state"), labels),
                             assignee=(i.get("assignee") or {}).get("login", "") if i.get("assignee") else "",
                             due="", done=_day(i.get("closed_at")), labels=labels,
                             release=(i.get("milestone") or {}).get("title", "") if i.get("milestone") else "")
        # Sub-issues, only for issues that say they have some (one call each).
        for i in issues[:INT_MAX]:
            if ((i.get("sub_issues_summary") or {}).get("total") or 0) > 0:
                key = "%s#%d" % (repo, i["number"])
                recs[key]["type"] = "Epic"
                for s in cls._call(cfg, "GET", "repos/%s/issues/%d/sub_issues?per_page=100" % (repo, i["number"])) or []:
                    sk = "%s#%s" % (repo, s.get("number") if isinstance(s, dict) else "")
                    if sk in recs:
                        recs[sk]["parent_key"] = key
        return list(recs.values())

    @classmethod
    def push(cls, cfg, ch):
        ref = _ref_key(ch["key"])
        if not ref:
            return [("key", False, "%s is not a GitHub issue reference" % ch["key"])]
        path, out = "repos/%s/issues/%s" % ref, []

        def step(field, fn):
            try:
                fn()
                out.append((field, True, ""))
            except IntError as e:
                out.append((field, False, str(e)))

        if "status" in ch:
            def st():
                if ch["status"] not in ("todo", "doing", "done"):
                    raise IntError("GitHub issues are only open or closed")
                cls._call(cfg, "PATCH", path, {"state": "closed" if ch["status"] == "done" else "open"})
            step("status", st)
        if "assignee" in ch:
            who = (ch["assignee"] or "").strip()
            step("assignee", lambda: cls._call(cfg, "PATCH", path, {"assignees": [who] if who else []}))
        if "due" in ch:
            out.append(("due", False, "GitHub issues have no due date"))
        for other in ch.get("blocks") or []:
            out.append(("blocks %s" % other, False, "Blocks links aren't sent to GitHub"))
        return out

    @classmethod
    def create(cls, cfg, it):
        if not re.match(r"^[\w.\-]+/[\w.\-]+$", cfg.get("project") or "") or ".." in cfg["project"].split("/"):
            raise IntError("Set the repository for new issues (owner/repo) in Settings > Integrations > GitHub")
        _git_allowed(cfg, cfg["project"], cls.label)
        r = cls._call(cfg, "POST", "repos/%s/issues" % cfg["project"], {"title": it.get("title") or "Untitled"}) or {}
        if not r.get("number"):
            raise IntError("GitHub did not return the new issue's number")
        return "%s#%d" % (cfg["project"], r["number"]), r.get("html_url") or ""


class GitLab:
    """GitLab self-managed or gitlab.com, REST v4 with a PRIVATE-TOKEN. Scope: group/project, optionally
    milestone:Title. Epics (Premium) become features over their issues; "blocks" issue links become links.
    Keys are group/project#iid; epics are group&iid."""
    kind, label = "gitlab", "GitLab"
    scope_hint = "group/project, optionally milestone:Title"
    deployments = (("cloud", "GitLab.com"), ("server", "Self-managed"))
    cloud_base = "https://gitlab.com"
    cloud_hosts = ("gitlab.com",)
    fields = ("base_url", "project", "ca_file", "insecure", "allow", "allow_http")
    hints = {"cloud_say": "Fixed for GitLab.com. The server only calls it because it was started with --integrations.",
             "cloud_token_label": "Access token",
             "cloud_token": "A GitLab.com personal, group or project access token with the api scope (read_api is enough to read).",
             "base_url": "https://gitlab.example.mil", "base_say": "Your GitLab's own https:// address, without /api/v4.",
             "token_label": "Access token",
             "token": "A personal, group or project access token with the api scope (read_api is enough to read).",
             "project": "group/project", "allow_label": "Projects plans may follow", "allow": "acme/shop, acme",
             "allow_say": "group/project entries, or a group to allow all its projects, separated by commas."}

    @staticmethod
    def key_ok(cfg, key):
        return _git_key_ok(cfg, key)

    @staticmethod
    def owns(cfg):
        return ["name", "status", "owner", "due"]

    @staticmethod
    def _call(cfg, method, path, body=None):
        return _http(cfg, method, cfg["base_url"].rstrip("/") + "/api/v4/" + path,
                     {"PRIVATE-TOKEN": cfg.get("token") or ""}, body)

    @classmethod
    def test(cls, cfg):
        me = cls._call(cfg, "GET", "user") or {}
        return "Connected as %s" % (me.get("name") or me.get("username") or "unknown user")

    @staticmethod
    def _key(i):
        m = re.search(r"/([^/]+(?:/[^/]+)*)/-/(?:issues|work_items)/(\d+)", urlparse(i.get("web_url") or "").path)
        return "%s#%s" % (m.group(1), m.group(2)) if m else ""

    @classmethod
    def pull(cls, cfg, scope):
        proj, ms = _ref_scope(scope, ("project", "group/project"))
        _git_allowed(cfg, proj, cls.label)
        pq = quote(proj, safe="")
        q = {"scope": "all", "per_page": 100}
        if ms:
            q["milestone"] = ms
        issues = []
        for page in range(1, INT_PAGES + 1):
            got = cls._call(cfg, "GET", "projects/%s/issues?%s" % (pq, urlencode(dict(q, page=page)))) or []
            if not isinstance(got, list):
                raise IntError("GitLab answered with something other than a list of issues")
            issues += [i for i in got if isinstance(i, dict)]
            if len(got) < 100 or len(issues) >= INT_MAX:
                break
        recs, epics = [], {}
        for i in issues[:INT_MAX]:
            key = cls._key(i)
            if not key:
                continue
            labels = [str(l) for l in i.get("labels") or []]
            ep = i.get("epic") or {}
            ek = "%s&%d" % (re.sub(r"/[^/]+$", "", proj), _num(ep["iid"])) if ep.get("iid") else ""
            if ek:
                epics[ek] = ep
            blocks = []
            for l in cls._call(cfg, "GET", "projects/%s/issues/%d/links" % (pq, _num(i.get("iid")))) or []:
                if isinstance(l, dict) and l.get("link_type") == "blocks" and cls._key(l):
                    blocks.append(cls._key(l))
            a = i.get("assignees") or ([i["assignee"]] if i.get("assignee") else [])
            recs.append(_rec(key=key, url=i.get("web_url") or "", title=i.get("title") or "", type=i.get("issue_type") or "issue",
                             status=i.get("state", ""), status_category=_git_cat(i.get("state"), labels),
                             assignee=(a[0] or {}).get("name", "") if a else "", due=_day(i.get("due_date")),
                             done=_day(i.get("closed_at")), parent_key=ek, blocks=blocks, labels=labels,
                             release=(i.get("milestone") or {}).get("title", "") if i.get("milestone") else ""))
        for ek, ep in epics.items():
            full = {}
            if isinstance(ep.get("group_id"), int):
                try:
                    full = cls._call(cfg, "GET", "groups/%s/epics/%s" % (ep["group_id"], ep["iid"])) or {}
                except IntError:
                    full = {}  # epics need Premium; without them the issues still come in, ungrouped
            recs.append(_rec(key=ek, url=full.get("web_url") or ep.get("url") or "", title=full.get("title") or ep.get("title") or ek,
                             type="Epic", status=full.get("state", ""), status_category=_git_cat(full.get("state"), []),
                             due=_day(full.get("due_date"))))
        return recs

    @classmethod
    def _user(cls, cfg, who):
        found = cls._call(cfg, "GET", "users?" + urlencode({"search": who})) or []
        exact = [u for u in found if who.lower() in (str(u.get("name", "")).lower(), str(u.get("username", "")).lower())]
        pick = exact or (found if len(found) == 1 else [])
        if not pick:
            raise IntError("No single GitLab user matches \"%s\"" % who)
        return pick[0]["id"]

    @classmethod
    def push(cls, cfg, ch):
        ref = _ref_key(ch["key"])
        if not ref:
            return [("key", False, "%s is not a GitLab issue reference" % ch["key"])]
        path, out = "projects/%s/issues/%s" % (quote(ref[0], safe=""), ref[1]), []

        def step(field, fn):
            try:
                fn()
                out.append((field, True, ""))
            except IntError as e:
                out.append((field, False, str(e)))

        if "status" in ch:
            def st():
                if ch["status"] not in ("todo", "doing", "done"):
                    raise IntError("GitLab issues are only open or closed")
                cls._call(cfg, "PUT", path, {"state_event": "close" if ch["status"] == "done" else "reopen"})
            step("status", st)
        if "assignee" in ch:
            who = (ch["assignee"] or "").strip()
            step("assignee", lambda: cls._call(cfg, "PUT", path, {"assignee_ids": [cls._user(cfg, who)] if who else []}))
        if "due" in ch:
            step("due", lambda: cls._call(cfg, "PUT", path, {"due_date": ch["due"] or None}))
        for other in ch.get("blocks") or []:
            o = _ref_key(other)
            if not o:
                out.append(("blocks %s" % other, False, "%s is not a GitLab issue reference" % other))
                continue
            step("blocks %s" % other, lambda o=o: cls._call(cfg, "POST", path + "/links", {
                "target_project_id": o[0], "target_issue_iid": o[1], "link_type": "blocks"}))
        return out

    @classmethod
    def create(cls, cfg, it):
        if not _ref_key((cfg.get("project") or "") + "#1"):
            raise IntError("Set the project for new issues (group/project) in Settings > Integrations > GitLab")
        _git_allowed(cfg, cfg["project"], cls.label)
        body = {"title": it.get("title") or "Untitled"}
        if _day(it.get("due")):
            body["due_date"] = _day(it["due"])
        r = cls._call(cfg, "POST", "projects/%s/issues" % quote(cfg["project"], safe=""), body) or {}
        key = cls._key(r)
        if not key:
            raise IntError("GitLab did not return the new issue")
        return key, r.get("web_url") or ""


INT_KINDS["github"] = GitHub
INT_KINDS["gitlab"] = GitLab


INT_SCHEMA = """
CREATE TABLE IF NOT EXISTS integrations(
  id TEXT PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 0, can_write INTEGER NOT NULL DEFAULT 0,
  can_create INTEGER NOT NULL DEFAULT 0, interval INTEGER NOT NULL DEFAULT 0, cfg TEXT NOT NULL DEFAULT '{}',
  token TEXT NOT NULL DEFAULT '', updated REAL, updated_by TEXT, tested TEXT);
CREATE TABLE IF NOT EXISTS int_pulls(
  int_id TEXT NOT NULL, scope TEXT NOT NULL, ts REAL, records TEXT, error TEXT, error_ts REAL,
  PRIMARY KEY(int_id, scope));
CREATE TABLE IF NOT EXISTS int_follow(
  int_id TEXT NOT NULL, scope TEXT NOT NULL, first_ts REAL NOT NULL, PRIMARY KEY(int_id, scope));
"""


def int_row(con, kind):
    return con.execute("SELECT * FROM integrations WHERE id=?", (kind,)).fetchone()


def int_deployment(kind, cfg):
    """"cloud" or "server": the stored choice or, for settings saved before there was one, a guess from the base URL."""
    d = cfg.get("deployment")
    if d in ("cloud", "server"):
        return d
    host = (urlparse(cfg.get("base_url") or "").hostname or "").lower()
    return "cloud" if not host or any(host == h or host.endswith("." + h) for h in INT_KINDS[kind].cloud_hosts) else "server"


def int_effective(kind, cfg):
    """The settings provider calls use: only the chosen deployment's, so on-premises options never reach a cloud."""
    p, c = INT_KINDS[kind], dict(cfg)
    c["deployment"] = int_deployment(kind, c)
    if c["deployment"] == "cloud":
        c.update(ca_file="", insecure=False, allow_http=False)
        if p.cloud_base:
            c["base_url"] = p.cloud_base
    if hasattr(p, "effective"):
        p.effective(c)
    return c


def int_cfg(r):
    """Settings plus token, for provider calls only."""
    c = int_effective(r["id"], json.loads(r["cfg"] or "{}"))
    c["token"] = r["token"] or ""
    return c


def int_public(kind, r):
    """What the browser may see: never the token itself. Stored values of the other deployment are kept and shown."""
    p = INT_KINDS[kind]
    c = json.loads(r["cfg"]) if r else {}
    out = {"kind": kind, "label": p.label, "scope_hint": p.scope_hint, "fields": list(p.fields), "hints": p.hints,
           "enabled": bool(r and r["enabled"]),
           "can_write": bool(r and r["can_write"]), "can_create": bool(r and r["can_create"]),
           "interval": r["interval"] if r else 0, "has_token": bool(r and r["token"]),
           "updated": r["updated"] if r else None, "updated_by": r["updated_by"] if r else None,
           "tested": json.loads(r["tested"]) if r and r["tested"] else None,
           "deployments": [list(d) for d in p.deployments], "cloud_base": p.cloud_base}
    for k in INT_CFG:
        out[k] = c.get(k, False if k in ("insecure", "allow_http") else "")
    out["deployment"] = int_deployment(kind, c)
    return out


def int_settings(kind, old, b):
    """Validated settings from a PUT body, on top of the stored ones. Returns (cfg, new token or None, moved), where
    moved says the address calls go to changed scheme or host, so a stored token must not follow it there."""
    p = INT_KINDS[kind]
    cfg = dict(old)
    for k in INT_CFG:
        if k in b:
            v = b[k]
            if k in ("insecure", "allow_http"):
                cfg[k] = bool(v)
            else:
                cfg[k] = _text(v, k).strip()[:2000] if v is not None else ""
    cfg["allow"] = " ".join(_allow(cfg))
    if "deployment" not in b:
        # Kept if stored; rows saved before deployments existed, and callers that don't say, get it from the base URL.
        cfg["deployment"] = int_deployment(kind, cfg)
    if cfg["deployment"] not in ("cloud", "server"):
        raise ValueError("Deployment must be cloud or server")
    if cfg["deployment"] == "cloud" and any(b.get(k) for k in INT_ONPREM):
        raise ValueError("%s always uses checked https. A CA bundle, self-signed certificates and plain http are only for %s."
                         % (p.deployments[0][1] if p.cloud_base else "%s %s" % (p.label, p.deployments[0][1]), p.deployments[1][1]))
    eff = int_effective(kind, cfg)
    u = urlparse(eff.get("base_url", ""))
    if eff.get("base_url") and (u.scheme not in ("http", "https") or not u.netloc or u.query or u.fragment):
        raise ValueError("The base URL must be an https:// address, like https://jira.example.mil")
    if u.scheme == "http" and not eff.get("allow_http"):
        raise ValueError("The base URL must start with https://. Plain http:// can only be allowed for %s, in a test setup."
                         % p.deployments[1][1])
    if eff.get("ca_file") and not os.path.isfile(eff["ca_file"]):
        raise ValueError("No CA bundle at that path on the server")
    if CTRL_RE.search(cfg.get("email") or ""):
        raise ValueError("The email can't contain line breaks or control characters")
    tok = _text(b.get("token"), "Token")
    tok = tok.strip() if tok and tok.strip() else None
    if tok and CTRL_RE.search(tok):
        raise ValueError("The token can't contain line breaks or control characters")
    ob = int_effective(kind, old).get("base_url", "")
    o = urlparse(ob)
    moved = bool(ob) and (o.scheme, o.netloc.lower()) != (u.scheme, u.netloc.lower())
    return cfg, tok, moved


def int_state(con, kind, scope):
    r = int_row(con, kind)
    c = con.execute("SELECT * FROM int_pulls WHERE int_id=? AND scope=?", (kind, scope)).fetchone()
    p = INT_KINDS[kind]
    return {"int": kind, "label": p.label, "scope": scope, "enabled": bool(r and r["enabled"]),
            "can_write": bool(r and r["can_write"]), "can_create": bool(r and r["can_create"]),
            "owns": p.owns(int_cfg(r)) if r else [], "ts": c["ts"] if c else None,
            "records": json.loads(c["records"]) if c and c["records"] else None,
            "error": c["error"] if c else None, "error_ts": c["error_ts"] if c else None}


def int_pull(kind, scope, manual=False):
    """Pull one scope now and cache the result or the error. Network work happens outside LOCK.

    One pull per (kind, scope) runs at a time, and a manual one waits CFG["sync_gap"] seconds after the last.
    Returns "done", "running" (another pull is under way) or "recent" (a manual sync just ran)."""
    key = (kind, scope)
    with INT_GUARD:
        if key in INT_RUNNING:
            return "running"
        if manual and time.time() - INT_MANUAL.get(key, 0) < CFG["sync_gap"]:
            return "recent"
        INT_RUNNING.add(key)
        if manual:
            INT_MANUAL[key] = time.time()
    try:
        with LOCK:
            con = db()
            try:
                r = int_row(con, kind)
            finally:
                con.close()
        recs, err = None, None
        if not r or not r["enabled"]:
            err = "%s is turned off in Settings > Integrations" % INT_KINDS[kind].label
        else:
            cfg = int_cfg(r)
            cfg["_deadline"] = time.time() + CFG["pull_timeout"]
            try:
                recs = INT_KINDS[kind].pull(cfg, scope)
            except IntError as e:
                err = str(e)
            except Exception as e:  # a malformed reply: cache a plain message, log only its type
                sys.stderr.write("integration %s: unexpected reply (%s)\n" % (kind, type(e).__name__))
                err = "%s sent a reply the server could not read" % INT_KINDS[kind].label
        now = time.time()
        with LOCK:
            con = db()
            try:
                with con:
                    if recs is not None:
                        con.execute("INSERT OR REPLACE INTO int_pulls(int_id,scope,ts,records,error,error_ts) VALUES(?,?,?,?,NULL,NULL)",
                                    (kind, scope, now, json.dumps(recs, separators=(",", ":"))))
                    else:
                        con.execute("INSERT INTO int_pulls(int_id,scope,error,error_ts) VALUES(?,?,?,?) "
                                    "ON CONFLICT(int_id,scope) DO UPDATE SET error=excluded.error,error_ts=excluded.error_ts",
                                    (kind, scope, err, now))
            finally:
                con.close()
    finally:
        with INT_GUARD:
            INT_RUNNING.discard(key)
    if err:
        raise IntError(err)
    return "done"


def int_links(con):
    """kind -> the scopes open plans follow, at most INT_SCOPES each (the rest are never pulled).

    First come, first served: a scope keeps its slot (int_follow) while any plan links it, and a scope
    first linked past the cap gets none until another is dropped by every plan."""
    out = {}
    for r in con.execute("SELECT data FROM plans WHERE archived=0"):
        try:
            s = json.loads(r["data"]).get("sync")
        except ValueError:
            continue
        if isinstance(s, dict) and s.get("int") in INT_KINDS and isinstance(s.get("scope"), str) and s["scope"].strip():
            out.setdefault(s["int"], set()).add(s["scope"])
    have = {}
    for f in con.execute("SELECT int_id,scope FROM int_follow ORDER BY first_ts, scope").fetchall():
        if f["scope"] in out.get(f["int_id"], ()):
            have.setdefault(f["int_id"], []).append(f["scope"])
        else:
            con.execute("DELETE FROM int_follow WHERE int_id=? AND scope=?", (f["int_id"], f["scope"]))
    now = time.time()
    for k, ss in out.items():
        got = have.setdefault(k, [])
        for s in sorted(ss - set(got)):
            if len(got) >= INT_SCOPES:
                break
            con.execute("INSERT INTO int_follow(int_id,scope,first_ts) VALUES(?,?,?)", (k, s, now))
            got.append(s)
    return {k: v for k, v in have.items() if v}


def int_prune(con, links):
    """Drop cached pulls no open plan follows any more."""
    keep = {(k, s) for k, ss in links.items() for s in ss}
    gone = [(r["int_id"], r["scope"]) for r in con.execute("SELECT int_id,scope FROM int_pulls") if (r["int_id"], r["scope"]) not in keep]
    con.executemany("DELETE FROM int_pulls WHERE int_id=? AND scope=?", gone)


def poll_once(now=None):
    """Background pull for every provider whose interval has passed, for each scope a plan links to."""
    now = now or time.time()
    with LOCK:
        con = db()
        try:
            with con:
                due = [r["id"] for r in con.execute("SELECT id,interval FROM integrations WHERE enabled=1 AND interval>0")
                       if r["id"] in INT_KINDS and now - INT_POLLED.get(r["id"], 0) >= r["interval"] * 60]
                links = int_links(con) if due else {}
                if due:
                    int_prune(con, links)
        finally:
            con.close()
    for kind in due:
        INT_POLLED[kind] = now
        for scope in links.get(kind, []):
            try:  # one failing scope must not stop the others
                int_pull(kind, scope)
            except Exception as e:
                sys.stderr.write("integration %s: %s\n" % (kind, e if isinstance(e, IntError) else type(e).__name__))


def poll_loop():
    while True:
        time.sleep(20)
        try:
            poll_once()
        except Exception as e:  # a failed poll must never stop the server
            sys.stderr.write("integration poll failed: %r\n" % e)


# -------------------------------------------------------------------- server

def inline_script_csp():
    """CSP for the page; hashes index.html's inline scripts (the theme-before-paint one) so they still run."""
    try:
        with open(os.path.join(STATIC, "index.html"), encoding="utf-8", newline="") as fh:
            html = fh.read()
    except OSError:
        html = ""
    hashes = ["'sha256-%s'" % base64.b64encode(hashlib.sha256(m.encode("utf-8")).digest()).decode("ascii")
              for m in re.findall(r"<script(?![^>]*\bsrc=)[^>]*>(.*?)</script>", html, re.S | re.I)]
    # Inline style attributes are used throughout the page, so styles stay 'unsafe-inline'.
    return ("default-src 'self'; script-src 'self' %s; style-src 'self' 'unsafe-inline'; "
            "img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; "
            "form-action 'none'; frame-ancestors 'none'" % " ".join(hashes)).replace("  ", " ")


def _ip_literal(name):
    try:
        ipaddress.ip_address(name)
        return True
    except ValueError:
        return False


def _name_ok(name):
    """A host name this server answers to. DNS rebinding needs a DNS name, so IP literals are always fine."""
    return bool(name) and (name == "localhost" or _ip_literal(name) or name in CFG["allowed"])


def _view_strip(d):
    out = {k: v for k, v in d.items() if k not in VIEW_KEYS}
    if isinstance(out.get("items"), list):
        out["items"] = [{k: v for k, v in i.items() if k != "collapsed"} if isinstance(i, dict) else i for i in out["items"]]
    return out


def _view_merge(stored, new):
    """The stored plan with only the view state taken from new."""
    for k in VIEW_KEYS:
        if k in new:
            stored[k] = new[k]
        else:
            stored.pop(k, None)
    col = {i.get("id"): i["collapsed"] for i in new.get("items", []) if "collapsed" in i}
    for i in stored.get("items", []):
        if isinstance(i, dict):
            if i.get("id") in col:
                i["collapsed"] = col[i.get("id")]
            else:
                i.pop("collapsed", None)
    return stored


def _rev(v):
    if isinstance(v, bool) or not isinstance(v, int):
        raise ValueError("base_rev must be a whole number")
    return v


class Api(BaseHTTPRequestHandler):
    server_version = "Relyk-Chains/" + VERSION
    protocol_version = "HTTP/1.1"
    # A stalled client must not hold a worker thread (or, before this, the lock) forever.
    timeout = 30

    def log_message(self, fmt, *args):
        if os.environ.get("PLANNER_QUIET"):
            return
        sys.stderr.write("%s %s\n" % (time.strftime("%H:%M:%S"), fmt % args))

    # helpers
    def user(self):
        u = unquote(self.headers.get("X-User", "") or "").strip()
        return (u or "unknown")[:80]

    def send_bytes(self, code, data, ctype, cache="no-store"):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", cache)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", CFG["csp"] or inline_script_csp())
        if self.close_connection:
            self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(data)

    def send_json(self, obj, code=200):
        self.send_bytes(code, json.dumps(obj).encode("utf-8"), "application/json; charset=utf-8")

    def fail(self, code, msg, close=False, **extra):
        # close: the request body (if any) was not read, so the connection can't be reused.
        if close:
            self.close_connection = True
        self.send_json(dict(error=msg, **extra), code)

    def read_body(self):
        try:
            n = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            raise ValueError("Bad Content-Length")
        if n < 0:
            raise ValueError("Bad Content-Length")
        if n > MAX_BODY:
            raise ValueError("Request is too large")
        raw = self.rfile.read(n) if n else b""
        b = json.loads(raw.decode("utf-8") or "{}")
        if not isinstance(b, dict):
            raise ValueError("Body must be a JSON object")
        return b

    def serve_static(self, path):
        rel = path.lstrip("/") or "index.html"
        full = os.path.realpath(os.path.join(STATIC, rel))
        if not full.startswith(os.path.realpath(STATIC) + os.sep) or not os.path.isfile(full):
            full = os.path.join(STATIC, "index.html") if "." not in os.path.basename(rel) else None
        if not full or not os.path.isfile(full):
            return self.fail(404, "Not found")
        with open(full, "rb") as fh:
            data = fh.read()
        ctype = mimetypes.guess_type(full)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript", "application/json"):
            ctype += "; charset=utf-8"
        self.send_bytes(200, data, ctype, "no-cache")

    def blocked(self, method):
        """Return (code, message) when the request must be refused before anything is read."""
        host = self.headers.get("Host")
        # A Host we don't answer to is a DNS-rebinding page reaching us under its own name.
        try:
            if host is not None and not CFG["any_host"] and not _name_ok(urlparse("//" + host.strip()).hostname):
                return 403, "Host not allowed"
            if method in WRITE_METHODS:
                origin = self.headers.get("Origin")
                if origin is not None:
                    o = urlparse(origin.strip())
                    same = host is not None and o.netloc.lower() == host.strip().lower()
                    if origin.strip() == "null" or not (same or _name_ok(o.hostname)):
                        return 403, "Cross-site request refused"
        except ValueError:  # urlparse refuses malformed bracketed hosts
            return 403, "Host not allowed"
        if method in WRITE_METHODS:
            if self.headers.get_content_type() != "application/json":
                return 415, "Send Content-Type: application/json"
        return None

    # routing
    def handle_any(self, method):
        url = urlparse(self.path)
        q = {k: v[-1] for k, v in parse_qs(url.query).items()}
        parts = [p for p in url.path.split("/") if p]
        stop = self.blocked(method)
        if stop:
            return self.fail(*stop, close=True)
        if not parts or parts[0] != "api":
            if method != "GET":
                return self.fail(405, "Method not allowed", close=True)
            return self.serve_static(url.path)
        # Read the body before taking the lock, and answer after releasing it, so one slow
        # client can't stall everyone.
        try:
            b = self.read_body() if method in WRITE_METHODS else {}
        except json.JSONDecodeError:
            return self.fail(400, "Body is not valid JSON", close=True)
        except RecursionError:
            return self.fail(400, "Body is nested too deeply", close=True)
        except (ValueError, UnicodeDecodeError) as e:
            return self.fail(400, str(e), close=True)
        try:
            # Integration calls wait on outside servers, so they take LOCK only around their own reads and writes.
            if parts[1:2] == ["integrations"] or (len(parts) == 4 and parts[1] == "plans" and parts[3] in ("sync", "push")):
                res = self.route_int(method, parts[1:], q, b)
            else:
                with LOCK:
                    con = db()
                    try:
                        with con:
                            res = self.route(method, parts[1:], q, b, con)
                    finally:
                        con.close()
        except ValueError as e:
            res = {"error": str(e)}, 400
        except Exception as e:  # keep the server up; details go to the log, not the client
            self.log_message("error: %r", e)
            res = {"error": "Server error"}, 500
        self.send_json(res[0], res[1])

    def route(self, method, p, q, b, con):
        """Return (body, status). Runs inside the transaction; the caller sends after commit."""
        user = self.user()
        err = lambda code, msg, **extra: (dict(error=msg, **extra), code)
        if p == ["health"]:
            return {"ok": True, "version": VERSION}, 200
        if p == ["plans"] and method == "GET":
            arch = q.get("archived") == "1"
            rows = con.execute("SELECT * FROM plans WHERE archived=? ORDER BY updated DESC", (1 if arch else 0,)).fetchall()
            return [plan_row(r) for r in rows], 200
        if p == ["plans"] and method == "POST":
            data = b.get("data")
            if data is not None:
                check_plan(data)
            name = _text(b.get("name"), "Plan name")
            if b.get("copy_from"):
                src = con.execute("SELECT data,name FROM plans WHERE id=?", (_text(b["copy_from"], "copy_from"),)).fetchone()
                if not src:
                    return err(404, "Plan to copy not found")
                data = json.loads(src["data"])
                data.pop("sample", None)
                if not name:
                    name = "Copy of " + src["name"]
            pid = create_plan(con, name, data, user)
            return plan_row(con.execute("SELECT * FROM plans WHERE id=?", (pid,)).fetchone(), True), 201
        if p == ["export"]:
            rows = con.execute("SELECT * FROM plans ORDER BY name").fetchall()
            return {"exported": time.time(), "version": VERSION, "plans": [plan_row(r, True) for r in rows]}, 200
        if len(p) >= 2 and p[0] == "plans":
            pid = p[1]
            r = con.execute("SELECT * FROM plans WHERE id=?", (pid,)).fetchone()
            if not r:
                return err(404, "Plan not found")
            rest = p[2:]
            if not rest:
                if method == "GET":
                    return plan_row(r, True), 200
                if method == "PUT":
                    if not isinstance(b.get("data"), dict):
                        return err(400, "Missing plan data")
                    data = check_plan(b["data"])
                    note = _text(b.get("note"), "Note")
                    # Only view state (tab, collapsed rows, timeline) changed: keep it, but it is not an edit, so
                    # no new rev, no version and no conflict for whoever is really editing.
                    base = _rev(b["base_rev"]) if "base_rev" in b else r["rev"]
                    stored = json.loads(r["data"])
                    if not note and _view_strip(stored) == _view_strip(data):
                        blob = json.dumps(_view_merge(stored, data), separators=(",", ":"))
                        con.execute("UPDATE plans SET data=? WHERE id=?", (blob, pid))
                        # A stale client gets its own base_rev back, so its next real save still conflicts.
                        return {"rev": base, "updated": r["updated"], "unchanged": True}, 200
                    if base != r["rev"] and not b.get("force"):
                        return err(409, "conflict", rev=r["rev"], updated=r["updated"], updated_by=r["updated_by"])
                    rev, ts, n = save_plan(con, pid, data, user, note)
                    return {"rev": rev, "updated": ts, "changes": n}, 200
                if method == "PATCH":
                    if "archived" in b:
                        con.execute("UPDATE plans SET archived=? WHERE id=?", (1 if b["archived"] else 0, pid))
                        con.execute("INSERT INTO changes(plan_id,rev,ts,user,item_id,item_type,item_name,field,old,new) VALUES(?,?,?,?,?,?,?,?,?,?)",
                                    (pid, r["rev"], time.time(), user, "plan", "plan", r["name"], "Archived" if b["archived"] else "Restored from archive", "", ""))
                    if b.get("name"):
                        data = json.loads(r["data"])
                        data["title"] = str(b["name"])[:200]
                        save_plan(con, pid, data, user)
                    return plan_row(con.execute("SELECT * FROM plans WHERE id=?", (pid,)).fetchone()), 200
                if method == "DELETE":
                    if not r["archived"]:
                        return err(400, "Archive a plan before deleting it")
                    con.execute("DELETE FROM plans WHERE id=?", (pid,))
                    return {"deleted": pid}, 200
            if rest == ["versions"] and method == "GET":
                lim = max(1, min(int(q.get("limit", 200)), 2000))
                rows = con.execute("SELECT id,rev,ts,user,note,nchanges FROM versions WHERE plan_id=? ORDER BY id DESC LIMIT ?", (pid, lim)).fetchall()
                return [dict(x) for x in rows], 200
            if rest == ["versions"] and method == "POST":
                # Snapshotting the stored copy is only right if the client is looking at it.
                if "base_rev" in b and _rev(b["base_rev"]) != r["rev"]:
                    return err(409, "conflict", rev=r["rev"], updated=r["updated"], updated_by=r["updated_by"])
                note = (_text(b.get("note"), "Note") or "Saved version").strip()[:200] or "Saved version"
                rev, ts, n = save_plan(con, pid, json.loads(r["data"]), user, note=note, force_version=True)
                return {"rev": rev, "updated": ts}, 200
            if len(rest) == 2 and rest[0] == "versions" and method == "GET":
                v = con.execute("SELECT * FROM versions WHERE plan_id=? AND id=?", (pid, rest[1])).fetchone()
                if not v:
                    return err(404, "Version not found")
                d = dict(v)
                d.pop("created", None)
                d["data"] = json.loads(v["data"])
                return d, 200
            if rest == ["restore"] and method == "POST":
                v = con.execute("SELECT * FROM versions WHERE plan_id=? AND id=?", (pid, b.get("version_id"))).fetchone()
                if not v:
                    return err(404, "Version not found")
                note = "Restored version from %s" % time.strftime("%b %d %H:%M", time.localtime(v["ts"]))
                rev, ts, n = save_plan(con, pid, json.loads(v["data"]), user, note=note, force_version=True)
                return {"rev": rev, "updated": ts, "changes": n, "data": json.loads(v["data"])}, 200
            if rest == ["changes"] and method == "GET":
                lim = max(1, min(int(q.get("limit", 300)), 5000))
                sql = "SELECT * FROM changes WHERE plan_id=?"
                args = [pid]
                if q.get("item"):
                    sql += " AND item_id=?"
                    args.append(q["item"])
                if q.get("before"):
                    sql += " AND id<?"
                    args.append(int(q["before"]))
                sql += " ORDER BY id DESC LIMIT ?"
                args.append(lim)
                return [dict(x) for x in con.execute(sql, args).fetchall()], 200
        return err(404, "Unknown endpoint")

    # ------------------------------------------------------------ integrations
    def admin_ok(self):
        # main() refuses --integrations without an admin token, so there is always one to match.
        t = CFG["admin_token"]
        # Surrounding spaces are a copy-and-paste slip, never part of a token (main() strips the server's copy too).
        got = (self.headers.get("X-Admin-Token") or "").strip()
        return bool(t) and hmac.compare_digest(got.encode("utf-8"), t.encode("utf-8"))

    def route_int(self, method, p, q, b):
        """Integration endpoints. Returns (body, status); provider calls run without LOCK."""
        user = self.user()
        err = lambda code, msg, **extra: (dict(error=msg, **extra), code)

        def tx(fn):
            with LOCK:
                con = db()
                try:
                    with con:
                        return fn(con)
                finally:
                    con.close()

        if p == ["integrations"] and method == "GET":
            items = tx(lambda con: [int_public(k, int_row(con, k)) for k in INT_KINDS]) if CFG["integrations"] else []
            # admin_from says where whoever runs the server set the token, so a wrong one can be checked there.
            return {"enabled": CFG["integrations"], "admin": bool(CFG["admin_token"]), "admin_ok": self.admin_ok(),
                    "admin_from": CFG["admin_from"], "items": items}, 200
        if not CFG["integrations"]:
            return err(403, "Integrations are off on this server. Start it with --integrations to turn them on.")
        if p[0] == "integrations":
            prov = INT_KINDS.get(p[1]) if len(p) > 1 else None
            if not prov or len(p) > 3:
                return err(404, "Unknown integration")
            kind = p[1]
            if len(p) == 2 and method == "PUT":
                if not self.admin_ok():
                    return err(403, "Changing integrations needs the admin token", admin=True)

                def put(con):
                    r = int_row(con, kind)
                    cfg, tok, moved = int_settings(kind, json.loads(r["cfg"]) if r else {}, b)
                    # A stored token never follows the base URL to another scheme or host.
                    keep = (r["token"] if r else "") if not moved and not b.get("clear_token") else ""
                    token = tok if tok is not None else keep
                    on = bool(b["enabled"]) if "enabled" in b else bool(r and r["enabled"])
                    can_w = bool(b["can_write"]) if "can_write" in b else bool(r and r["can_write"])
                    can_c = can_w and (bool(b["can_create"]) if "can_create" in b else bool(r and r["can_create"]))
                    iv = b.get("interval", r["interval"] if r else 0)
                    if iv not in INT_INTERVALS:
                        raise ValueError("Check every must be one of %s minutes" % ", ".join(map(str, INT_INTERVALS)))
                    eff = int_effective(kind, cfg)
                    if on and not eff.get("base_url"):
                        raise ValueError("Enter the base URL before turning %s on" % prov.label)
                    if on and kind == "jira" and eff["deployment"] == "cloud" and not eff.get("email"):
                        raise ValueError("Enter the email of the Jira Cloud account the API token belongs to")
                    con.execute("INSERT OR REPLACE INTO integrations(id,enabled,can_write,can_create,interval,cfg,token,updated,updated_by,tested) "
                                "VALUES(?,?,?,?,?,?,?,?,?,?)",
                                (kind, int(on), int(can_w), int(can_c), iv, json.dumps(cfg), token, time.time(), user,
                                 r["tested"] if r else None))
                    return int_public(kind, int_row(con, kind))
                return tx(put), 200
            if p[2:] == ["test"] and method == "POST":
                r = tx(lambda con: int_row(con, kind))
                # Off means no calls at all, a test included; the settings stay saved.
                if not r or not r["enabled"]:
                    return err(409, "Turn %s on first: the server makes no calls for an integration that is off." % prov.label)
                try:
                    cfg = int_cfg(r)
                    cfg["_deadline"] = time.time() + 30
                    res = {"ok": True, "message": prov.test(cfg), "ts": time.time()}
                except IntError as e:
                    res = {"ok": False, "message": str(e), "ts": time.time()}
                tx(lambda con: con.execute("UPDATE integrations SET tested=? WHERE id=?", (json.dumps(res), kind)))
                return res, 200
            return err(404, "Unknown endpoint")
        # /plans/{id}/sync and /plans/{id}/push: the plan's link is its optional `sync` field {int, scope}.
        pid = p[1]
        r = tx(lambda con: con.execute("SELECT data,rev FROM plans WHERE id=?", (pid,)).fetchone())
        if not r:
            return err(404, "Plan not found")
        link = json.loads(r["data"]).get("sync")
        kind = link.get("int") if isinstance(link, dict) else None
        scope = link.get("scope") if isinstance(link, dict) and isinstance(link.get("scope"), str) else ""
        if kind not in INT_KINDS:
            return err(400, "This plan isn't linked to an integration. Link it in Plan settings.")
        prov = INT_KINDS[kind]
        if p[2] == "sync" and method == "GET":
            return tx(lambda con: int_state(con, kind, scope)), 200
        if p[2] == "sync" and method == "POST":
            if not scope.strip():
                return err(400, "Enter which issues to follow in Plan settings > Live sync.")
            def links(con):
                ls = int_links(con)
                int_prune(con, ls)
                return ls
            if scope not in tx(links).get(kind, []):
                return err(409, "Plans already follow %d different %s scopes, the most the server pulls. Reuse one of them." % (INT_SCOPES, prov.label))
            try:
                how = int_pull(kind, scope, manual=True)
            except IntError as e:
                return dict(tx(lambda con: int_state(con, kind, scope)), error=str(e)), 502
            st = tx(lambda con: int_state(con, kind, scope))
            if how == "running":
                return dict(st, running=True), 202
            if how == "recent":
                return dict(st, error="Synced moments ago. Try again in half a minute."), 429
            return st, 200
        if p[2] == "push" and method == "POST":
            row = tx(lambda con: int_row(con, kind))
            if not row or not row["enabled"]:
                return err(409, "%s is turned off in Settings > Integrations" % prov.label)
            if not row["can_write"]:
                return err(403, "%s is read only. An admin can allow writing in Settings > Integrations." % prov.label)
            changes, create = b.get("changes") or [], b.get("create") or []
            if not isinstance(changes, list) or not isinstance(create, list):
                raise ValueError("changes and create must be lists")
            if create and not row["can_create"]:
                return err(403, "Creating %s issues is off. An admin can allow it in Settings > Integrations." % prov.label)
            cfg = int_cfg(row)
            cfg["_deadline"] = time.time() + CFG["pull_timeout"]
            items = {i.get("id"): i for i in json.loads(r["data"]).get("items", []) if isinstance(i, dict)}
            cached = tx(lambda con: int_state(con, kind, scope))["records"]
            if cached is None:
                return err(409, "Sync this plan first, so there is something to compare with")
            # Writes go only to issues this plan's own (allow-listed) scope returned, under the plan item's own key,
            # and only while the admin still allows their project.
            was = {str(x.get("key", "")).lower(): x for x in cached}
            WAS = {"status": "status", "assignee": "assignee", "due": "due"}
            results, created, log, todo, make = [], [], [], [], []
            for ch in changes:
                if not isinstance(ch, dict) or ch.get("item_id") not in items:
                    raise ValueError("Each change needs the item_id of an item in this plan")
                it = items[ch["item_id"]]
                old = was.get(str(it.get("key") or "").strip().lower())
                if not old:
                    raise ValueError("%s is not an issue this plan's last sync returned" % (str(it.get("key") or "").strip() or "That item"))
                if not prov.key_ok(cfg, old["key"]):
                    raise ValueError("%s is outside the projects an admin allows now" % old["key"])
                ch = {k: v for k, v in ch.items() if k in ("status", "assignee", "due", "blocks")}
                ch["key"] = old["key"]
                for k in ("status", "assignee", "due"):
                    if k in ch:
                        _text(ch[k], k)
                if "blocks" in ch:
                    if not (isinstance(ch["blocks"], list) and all(isinstance(x, str) for x in ch["blocks"])):
                        raise ValueError("blocks must be a list of keys")
                    if any(x.strip().lower() not in was for x in ch["blocks"]):
                        raise ValueError("Blocks links can only point at issues this plan's last sync returned")
                    if not all(prov.key_ok(cfg, was[x.strip().lower()]["key"]) for x in ch["blocks"]):
                        raise ValueError("Blocks links can only point at projects an admin allows now")
                    ch["blocks"] = [was[x.strip().lower()]["key"] for x in ch["blocks"]]
                todo.append((it, old, ch))
            for c in create:
                if not isinstance(c, dict) or c.get("item_id") not in items:
                    raise ValueError("Each new issue needs the item_id of an item in this plan")
                if str(items[c["item_id"]].get("key") or "").strip():
                    raise ValueError("%s already has a ticket key" % items[c["item_id"]].get("name", "That item"))
                make.append(items[c["item_id"]])
            # Everything is checked before the first call out, so a bad request sends nothing.
            for it, old, ch in todo:
                for field, ok, msg in prov.push(cfg, ch):
                    results.append({"item_id": it.get("id"), "key": ch["key"], "field": field, "ok": ok, "error": msg})
                    if ok:
                        f = field.split(" ")[0]
                        new = (STATUS.get(ch[f], ch[f]) if f == "status" else ch.get(f)) if f != "blocks" else "blocks " + field.split(" ", 1)[1]
                        log.append((it, "Sent to %s: %s" % (prov.label, f.capitalize()), _s(old.get(WAS.get(f), "")) if f != "blocks" else "", _s(new)))
            for it in make:
                c = {"item_id": it.get("id")}
                try:
                    key, url = prov.create(cfg, {"title": it.get("name", ""), "due": it.get("due", "")})
                    created.append({"item_id": c["item_id"], "key": key, "url": url})
                    log.append((it, "Created in %s" % prov.label, "", key))
                except IntError as e:
                    results.append({"item_id": c["item_id"], "key": "", "field": "create", "ok": False, "error": str(e)})
            now = time.time()
            # Every successful write is in the plan's change log, under the person who sent it.
            tx(lambda con: con.executemany(
                "INSERT INTO changes(plan_id,rev,ts,user,item_id,item_type,item_name,field,old,new) VALUES(?,?,?,?,?,?,?,?,?,?)",
                [(pid, r["rev"], now, user, it.get("id"), KIND.get(it.get("type"), ""), _clip(it.get("name", ""), 200),
                  f, _clip(o), _clip(n)) for it, f, o, n in log]))
            return {"results": results, "created": created, "sent": len(log)}, 200
        return err(404, "Unknown endpoint")

    def do_GET(self):
        self.handle_any("GET")

    def do_POST(self):
        self.handle_any("POST")

    def do_PUT(self):
        self.handle_any("PUT")

    def do_PATCH(self):
        self.handle_any("PATCH")

    def do_DELETE(self):
        self.handle_any("DELETE")


def main():
    ap = argparse.ArgumentParser(description="Relyk Chains: offline dependency planner")
    ap.add_argument("--host", default=os.environ.get("PLANNER_HOST", "127.0.0.1"),
                    help="Address to listen on. 127.0.0.1 keeps it to this machine; 0.0.0.0 opens it to the network.")
    ap.add_argument("--port", type=int, default=int(os.environ.get("PLANNER_PORT", "8080")))
    ap.add_argument("--data", default=os.environ.get("PLANNER_DATA", os.path.join(ROOT, "data")),
                    help="Folder for planner.db")
    ap.add_argument("--coalesce", type=int, default=int(os.environ.get("PLANNER_COALESCE_SECONDS", "120")),
                    help="Seconds within which one person's autosaves merge into one version")
    ap.add_argument("--backups", type=int, default=int(os.environ.get("PLANNER_BACKUPS", "14")),
                    help="Daily copies of planner.db to keep in <data>/backups (0 turns backups off)")
    ap.add_argument("--allowed-hosts", default=os.environ.get("PLANNER_ALLOWED_HOSTS", ""),
                    help="Comma list of extra host names the server answers to (e.g. behind a proxy); * allows any")
    ap.add_argument("--open", action="store_true", help="Open the app in the default browser once it is running")
    ap.add_argument("--integrations", action="store_true", default=os.environ.get("PLANNER_INTEGRATIONS") == "1",
                    help="Allow live links to Jira and other trackers. Off by default: without it the server makes no outside calls")
    ap.add_argument("--integrations-admin-token", default=os.environ.get("PLANNER_INTEGRATIONS_ADMIN_TOKEN", ""),
                    help="Required with --integrations: changing integration settings (and turning on writing) needs this token")
    ap.add_argument("--integrations-pull-timeout", type=int, default=int(os.environ.get("PLANNER_INTEGRATIONS_PULL_TIMEOUT", "120")),
                    help="Seconds one sync may take in total before the server gives up on it")
    ap.add_argument("--integrations-sync-gap", type=int, default=int(os.environ.get("PLANNER_INTEGRATIONS_SYNC_GAP", "30")),
                    help="Seconds between two manual syncs of the same issues")
    a = ap.parse_args()
    CFG["data"] = os.path.abspath(a.data)
    CFG["coalesce"] = a.coalesce
    extra = {h.strip().lower() for h in a.allowed_hosts.split(",") if h.strip()}
    CFG["any_host"] = "*" in extra
    CFG["allowed"] = (extra - {"*"}) | {socket.gethostname().lower(), socket.getfqdn().lower()}
    CFG["backups"] = a.backups
    CFG["csp"] = inline_script_csp()
    CFG["integrations"] = a.integrations
    CFG["admin_token"] = a.integrations_admin_token.strip()
    flag = any(x == "--integrations-admin-token" or x.startswith("--integrations-admin-token=") for x in sys.argv[1:])
    CFG["admin_from"] = "flag" if flag else "env" if CFG["admin_token"] else ""
    CFG["pull_timeout"] = max(5, a.integrations_pull_timeout)
    CFG["sync_gap"] = max(0, a.integrations_sync_gap)
    if a.integrations and len(CFG["admin_token"]) < 8:
        sys.exit("--integrations needs --integrations-admin-token (or PLANNER_INTEGRATIONS_ADMIN_TOKEN) of at least "
                 "8 characters: without it anyone who can open the app could point the server at another address "
                 "or turn writing on.")
    init_db()
    if a.backups > 0:
        backup_safely()
        threading.Thread(target=backup_loop, name="backups", daemon=True).start()
    if a.integrations:
        threading.Thread(target=poll_loop, name="integrations", daemon=True).start()
    # Pin these: on Windows the registry can map them to text/plain, and
    # browsers refuse a stylesheet served as text/plain.
    mimetypes.add_type("application/javascript", ".js")
    mimetypes.add_type("text/css", ".css")
    srv = ThreadingHTTPServer((a.host, a.port), Api)
    shown = "localhost" if a.host in ("127.0.0.1", "0.0.0.0") else a.host
    print("Relyk Chains %s running at http://%s:%d  (data: %s)" % (VERSION, shown, a.port, CFG["data"]), flush=True)
    print("Press Ctrl+C to stop.", flush=True)
    if a.open:
        import webbrowser
        webbrowser.open("http://%s:%d/" % (shown, a.port))
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()


if __name__ == "__main__":
    main()
