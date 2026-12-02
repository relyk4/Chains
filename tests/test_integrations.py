"""Integration tests: server.py against fake trackers on localhost. Standard library only.

    python3 -m unittest discover -s tests -v

A stdlib http.server stands in for Jira. It records every request, so a test can check that nothing went out.
"""
import base64
import json
import shutil
import sqlite3
import ssl
import os
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

from test_server import ROOT, start_server, stop_server

TOKEN = "s3cret-token-never-echoed"
ADM = "adm-test-token"
TLS_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "tls")
CAT = {"To Do": "new", "In Progress": "indeterminate", "Done": "done"}


def jira_issues():
    return {
        "INI-1": dict(summary="Customer self-service", type="Initiative", status="To Do"),
        "PLAT-10": dict(summary="Account portal", type="Epic", status="In Progress", parent="INI-1", fix="R1"),
        "PLAT-11": dict(summary="Login page", type="Story", status="Done", parent="PLAT-10", assignee="Priya Shah",
                        due="2027-01-15", start="2027-01-05", blocks=["PLAT-12"], labels=["web"], resolved="2027-01-14T10:00:00.000+0000"),
        "PLAT-12": dict(summary="Profile page", type="Story", status="In Progress", parent="PLAT-10", assignee="Sam Lee"),
        "PLAT-13": dict(summary="Audit log", type="Task", status="To Do"),
        # Outside the allow-list: the fake ignores JQL, so the server's own filter must drop it.
        "SECRET-1": dict(summary="Not for this plan", type="Task", status="To Do"),
    }


class Fake:
    """A fake Jira: issues in memory, every request logged as (method, path, headers, body)."""

    def __init__(self, tls=False):
        self.issues = jira_issues()
        self.reqs = []
        self.made = 0
        self.delay = 0
        fake = self

        class H(BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def reply(self, code, obj=None):
                raw = json.dumps(obj).encode() if obj is not None else b""
                self.send_response(code)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)

            def any(self, method):
                time.sleep(fake.delay)
                n = int(self.headers.get("Content-Length") or 0)
                body = json.loads(self.rfile.read(n) or b"null") if n else None
                fake.reqs.append((method, self.path, dict(self.headers), body))
                auth = self.headers.get("Authorization", "")
                ok = auth in ("Basic " + base64.b64encode(("pm@example.mil:" + TOKEN).encode()).decode(), "Bearer " + TOKEN)
                if not ok:
                    return self.reply(401, {"errorMessages": ["You are not authenticated"]})
                code, obj = fake.route(method, urlparse(self.path), body)
                self.reply(code, obj)

            def do_GET(self):
                self.any("GET")

            def do_POST(self):
                self.any("POST")

            def do_PUT(self):
                self.any("PUT")

        self.srv = ThreadingHTTPServer(("127.0.0.1", 0), H)
        if tls:  # signed by tests/tls/ca.pem, which the server under test trusts through SSL_CERT_FILE
            ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            ctx.load_cert_chain(os.path.join(TLS_DIR, "fake.pem"), os.path.join(TLS_DIR, "fake.key"))
            self.srv.socket = ctx.wrap_socket(self.srv.socket, server_side=True)
        self.url = "%s://127.0.0.1:%d" % ("https" if tls else "http", self.srv.server_address[1])
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()

    def close(self):
        self.srv.shutdown()
        self.srv.server_close()

    def writes(self):
        return [r for r in self.reqs if r[0] != "GET"]

    def issue(self, k):
        i = self.issues[k]
        f = {"summary": i["summary"], "issuetype": {"name": i["type"]},
             "status": {"name": i["status"], "statusCategory": {"key": CAT[i["status"]]}},
             "assignee": {"displayName": i["assignee"]} if i.get("assignee") else None,
             "duedate": i.get("due"), "labels": i.get("labels", []),
             "fixVersions": [{"name": i["fix"]}] if i.get("fix") else [],
             "resolutiondate": i.get("resolved"), "customfield_10015": i.get("start"),
             "issuelinks": [{"type": {"name": "Blocks", "outward": "blocks"}, "outwardIssue": {"key": b}} for b in i.get("blocks", [])]}
        if i.get("parent"):
            f["parent"] = {"key": i["parent"]}
        return {"key": k, "fields": f}

    def route(self, method, u, body):
        q = {k: v[-1] for k, v in parse_qs(u.query).items()}
        p = u.path.split("/")[3:]  # after /rest/api
        ver, p = p[0], p[1:]
        keys = sorted(self.issues)
        if p == ["myself"]:
            return 200, {"displayName": "Fake Admin"}
        if p == ["search"] and ver == "2":
            at = int(q.get("startAt", 0))
            return 200, {"startAt": at, "maxResults": 2, "total": len(keys), "issues": [self.issue(k) for k in keys[at:at + 2]]}
        if p == ["search", "jql"] and ver == "3":
            at = int(q.get("nextPageToken", 0))
            nxt = at + 2
            return 200, {"issues": [self.issue(k) for k in keys[at:nxt]], "isLast": nxt >= len(keys),
                         **({"nextPageToken": str(nxt)} if nxt < len(keys) else {})}
        if p == ["user", "search"]:
            who = q.get("query") or q.get("username") or ""
            return 200, [{"accountId": "acc-" + who, "name": who.lower().replace(" ", ""), "displayName": who}]
        if p[:1] == ["issue"] and len(p) >= 2:
            k = p[1]
            if k not in self.issues:
                return 404, {"errorMessages": ["Issue does not exist"]}
            i = self.issues[k]
            if p[2:] == ["transitions"] and method == "GET":
                return 200, {"transitions": [{"id": str(n), "name": s, "to": {"statusCategory": {"key": CAT[s]}}}
                                             for n, s in enumerate(CAT, 11)]}
            if p[2:] == ["transitions"] and method == "POST":
                i["status"] = list(CAT)[int(body["transition"]["id"]) - 11]
                return 204, None
            if p[2:] == ["assignee"] and method == "PUT":
                v = body.get("accountId") or body.get("name")
                i["assignee"] = v[4:] if v and v.startswith("acc-") else v
                return 204, None
            if len(p) == 2 and method == "PUT":
                i["due"] = body["fields"]["duedate"]
                return 204, None
        if p == ["issueLink"] and method == "POST":
            self.issues[body["inwardIssue"]["key"]].setdefault("blocks", []).append(body["outwardIssue"]["key"])
            return 201, None
        if p == ["issue"] and method == "POST":
            self.made += 1
            k = "PLAT-%d" % (100 + self.made)
            self.issues[k] = dict(summary=body["fields"]["summary"], type="Task", status="To Do", due=body["fields"].get("duedate"))
            return 201, {"key": k}
        return 404, {"errorMessages": ["No route " + u.path]}


def linked_plan(scope="project = PLAT"):
    return {"title": "Synced", "releases": [], "sync": {"int": "jira", "scope": scope}, "items": [
        {"id": "o1", "type": "obj", "parent": None, "name": "Obj", "deps": []},
        {"id": "f1", "type": "feat", "parent": "o1", "name": "Feat", "deps": []},
        {"id": "t1", "type": "task", "parent": "f1", "name": "Login page", "key": "PLAT-11", "status": "doing",
         "owner": "Ana", "due": "2027-02-01", "deps": []},
        {"id": "t2", "type": "task", "parent": "f1", "name": "Profile page", "key": "PLAT-12", "status": "todo",
         "deps": [{"id": "t3", "type": "FS"}]},
        {"id": "t3", "type": "task", "parent": "f1", "name": "Audit log", "key": "PLAT-13", "status": "todo", "deps": []},
        {"id": "t4", "type": "task", "parent": "f1", "name": "New work", "key": "", "status": "todo", "due": "2027-03-03", "deps": []},
    ]}


class Base(unittest.TestCase):
    ARGS = ("--integrations", "--integrations-admin-token", ADM, "--integrations-sync-gap", "0")
    ENV = None
    TLS = False

    @classmethod
    def setUpClass(cls):
        cls.fake = Fake(cls.TLS)
        cls.tmp = tempfile.mkdtemp(prefix="planner-int-")
        cls.proc, cls.port = start_server(cls.tmp, *cls.ARGS, env=cls.ENV)

    @classmethod
    def tearDownClass(cls):
        stop_server(cls.proc)
        cls.fake.close()
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def setUp(self):
        self.fake.issues = jira_issues()
        self.fake.reqs.clear()

    def call(self, method, path, body=None, headers=None):
        h = {"Content-Type": "application/json", "X-User": "Tester", "X-Admin-Token": ADM}
        h.update(headers or {})
        req = urllib.request.Request("http://127.0.0.1:%d%s" % (self.port, path), method=method, headers=h,
                                     data=json.dumps(body).encode() if body is not None else None)
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                raw = r.read()
                return r.status, json.loads(raw), raw
        except urllib.error.HTTPError as e:
            raw = e.read()
            return e.code, json.loads(raw), raw

    def setup_jira(self, **kw):
        # Data Center by default: the fake speaks plain http, which only an on-premises deployment may use.
        body = dict(enabled=True, deployment="server", base_url=self.fake.url, token=TOKEN, start_field="customfield_10015",
                    allow="PLAT, INI", allow_http=True)
        body.update(kw)
        code, j, _ = self.call("PUT", "/api/integrations/jira", body)
        self.assertEqual(code, 200, j)
        return j

    def new_plan(self, data=None):
        code, p, _ = self.call("POST", "/api/plans", {"name": "Synced", "data": data or linked_plan()})
        self.assertEqual(code, 201)
        return p["id"]


class IntegrationsOffTest(Base):
    ARGS = ()

    def test_flag_off_means_no_outbound_call(self):
        code, j, _ = self.call("GET", "/api/integrations")
        self.assertEqual((code, j["enabled"], j["items"]), (200, False, []))
        code, j, _ = self.call("PUT", "/api/integrations/jira", {"enabled": True, "base_url": self.fake.url, "token": TOKEN})
        self.assertEqual(code, 403)
        pid = self.new_plan()
        for method, path in (("POST", "sync"), ("GET", "sync"), ("POST", "push")):
            code, j, _ = self.call(method, "/api/plans/%s/%s" % (pid, path), {} if method == "POST" else None)
            self.assertEqual(code, 403, path)
            self.assertIn("--integrations", j["error"])
        self.assertEqual(self.fake.reqs, [])


class JiraTest(Base):
    def test_token_is_stored_but_never_echoed(self):
        j = self.setup_jira()
        self.assertTrue(j["has_token"])
        self.assertNotIn("token", j)
        for path in ("/api/integrations", "/api/export"):
            code, _, raw = self.call("GET", path)
            self.assertEqual(code, 200)
            self.assertNotIn(TOKEN.encode(), raw)
        # Saving other settings keeps the token; a blank token field doesn't wipe it.
        j = self.setup_jira(token="", interval=15)
        self.assertTrue(j["has_token"])
        self.assertEqual(j["interval"], 15)
        con = sqlite3.connect(os.path.join(self.tmp, "planner.db"))
        self.assertEqual(con.execute("SELECT token FROM integrations WHERE id='jira'").fetchone()[0], TOKEN)
        con.close()
        # A failing call's message doesn't carry it either.
        self.setup_jira(token="wrong")
        code, j, raw = self.call("POST", "/api/integrations/jira/test")
        self.assertFalse(j["ok"])
        self.assertIn("401", j["message"])
        self.assertNotIn(b"wrong", raw)
        self.setup_jira()

    def test_settings_are_validated(self):
        for bad in ({"base_url": "ftp://jira"}, {"base_url": "jira.example"}, {"interval": 7},
                    {"deployment": "moon"}, {"ca_file": "/nope/ca.pem"}, {"enabled": True, "base_url": ""},
                    {"base_url": "http://jira.example", "allow_http": False},
                    {"token": "abc\r\nX-Evil: 1"}, {"email": "pm@exa\nmple.mil"}):
            code, j, _ = self.call("PUT", "/api/integrations/jira", bad)
            self.assertEqual(code, 400, bad)
        code, _, _ = self.call("PUT", "/api/integrations/nope", {})
        self.assertEqual(code, 404)

    def test_data_center_sends_a_bearer_token_and_ignores_an_email(self):
        self.setup_jira(email="pm@example.mil")
        code, j, _ = self.call("POST", "/api/integrations/jira/test")
        self.assertEqual((code, j["ok"], j["message"]), (200, True, "Connected as Fake Admin"))
        self.assertEqual(self.fake.reqs[-1][2]["Authorization"], "Bearer " + TOKEN)
        self.assertEqual(self.fake.reqs[-1][1], "/rest/api/2/myself")
        code, j, _ = self.call("GET", "/api/integrations")
        self.assertTrue(j["items"][0]["tested"]["ok"])

    def test_moving_the_base_url_drops_the_token(self):
        self.setup_jira()
        # Same host, new path: the token stays.
        j = self.setup_jira(token="", base_url=self.fake.url + "/jira")
        self.assertTrue(j["has_token"])
        # Another host (or scheme) without a new token: the stored one is gone, so it can't be sent there.
        code, j, _ = self.call("PUT", "/api/integrations/jira", {"base_url": "https://evil.example"})
        self.assertEqual((code, j["has_token"]), (200, False))
        self.assertEqual(self.call("POST", "/api/integrations/jira/test")[1]["ok"], False)
        self.assertEqual([r for r in self.fake.reqs if "evil" in r[1]], [])
        # Another host with a new token in the same request keeps that one.
        self.assertTrue(self.setup_jira()["has_token"])

    def test_scope_is_held_to_the_allow_list(self):
        self.setup_jira(allow="")
        pid = self.new_plan(linked_plan("project = PLAT AND allow = 1"))
        code, st, _ = self.call("POST", "/api/plans/%s/sync" % pid)
        self.assertEqual(code, 502)
        self.assertIn("No projects are allowed", st["error"])
        self.assertEqual(self.fake.reqs, [])
        self.setup_jira()
        code, st, _ = self.call("POST", "/api/plans/%s/sync" % pid)
        self.assertEqual(code, 200, st)
        jql = parse_qs(urlparse(self.fake.reqs[0][1]).query)["jql"][0]
        self.assertEqual(jql, "project in (PLAT, INI) AND (project = PLAT AND allow = 1)")
        self.assertNotIn("SECRET-1", [r["key"] for r in st["records"]])
        # ORDER BY stays at the end; a bracket that would close the wrapper is refused before anything goes out.
        pid = self.new_plan(linked_plan("status = Done ORDER BY rank"))
        self.call("POST", "/api/plans/%s/sync" % pid)
        self.assertEqual(parse_qs(urlparse(self.fake.reqs[-3][1]).query)["jql"][0], "project in (PLAT, INI) AND (status = Done) ORDER BY rank")
        self.fake.reqs.clear()
        for bad in ("x) OR (project = SECRET", "summary ~ \"a) OR (b"):
            code, st, _ = self.call("POST", "/api/plans/%s/sync" % self.new_plan(linked_plan(bad)))
            self.assertEqual(code, 502, bad)
        self.assertEqual(self.fake.reqs, [])

    def test_push_only_reaches_issues_the_plans_scope_returned(self):
        self.setup_jira(can_write=True)
        data = linked_plan("push = 1")
        data["items"].append({"id": "t9", "type": "task", "parent": "f1", "name": "Elsewhere", "key": "SECRET-1", "deps": []})
        pid = self.new_plan(data)
        self.assertEqual(self.call("POST", "/api/plans/%s/push" % pid, {"changes": [{"item_id": "t1", "due": "2027-01-01"}]})[0], 409)
        self.call("POST", "/api/plans/%s/sync" % pid)
        self.fake.reqs.clear()
        for bad in ({"changes": [{"item_id": "t9", "due": "2027-01-01"}]},
                    {"changes": [{"item_id": "t1", "blocks": ["SECRET-1"]}]},
                    {"changes": [{"item_id": "t1", "due": "2027-01-01"}, {"item_id": "t9", "due": "2027-01-01"}]}):
            code, j, _ = self.call("POST", "/api/plans/%s/push" % pid, bad)
            self.assertEqual(code, 400, bad)
        self.assertEqual(self.fake.writes(), [])
        # A key in the request is ignored: the plan item's own key decides where the write goes.
        code, j, _ = self.call("POST", "/api/plans/%s/push" % pid, {"changes": [{"item_id": "t1", "key": "SECRET-1", "due": "2027-01-02"}]})
        self.assertEqual(code, 200, j)
        self.assertEqual([r[1] for r in self.fake.writes()], ["/rest/api/2/issue/PLAT-11"])
        self.assertNotIn("due", self.fake.issues["SECRET-1"])
        self.setup_jira(can_write=False)

    def test_scopes_are_capped_and_stale_cache_is_pruned(self):
        self.setup_jira()
        pid = self.new_plan(linked_plan("prune = 1"))
        self.assertEqual(self.call("POST", "/api/plans/%s/sync" % pid)[0], 200)
        code, p, _ = self.call("GET", "/api/plans/%s" % pid)
        p["data"]["sync"]["scope"] = "prune = 2"
        self.call("PUT", "/api/plans/%s" % pid, {"data": p["data"], "base_rev": p["rev"]})
        self.assertEqual(self.call("POST", "/api/plans/%s/sync" % pid)[0], 200)
        con = sqlite3.connect(os.path.join(self.tmp, "planner.db"))
        scopes = {r[0] for r in con.execute("SELECT scope FROM int_pulls")}
        con.close()
        self.assertIn("prune = 2", scopes)
        self.assertNotIn("prune = 1", scopes)
        # More than 50 different scopes: the ones sorting past the 50th are never pulled.
        for n in range(55):
            self.new_plan(linked_plan("zz cap %02d" % n))
        self.fake.reqs.clear()
        code, j, _ = self.call("POST", "/api/plans/%s/sync" % self.new_plan(linked_plan("zz cap 99")))
        self.assertEqual(code, 409)
        self.assertIn("50", j["error"])
        self.assertEqual(self.fake.reqs, [])
        # First come, first served: a scope sorting first but linked last doesn't push out one already followed.
        self.assertEqual(self.call("POST", "/api/plans/%s/sync" % self.new_plan(linked_plan("aaa late")))[0], 409)
        self.assertEqual(self.call("POST", "/api/plans/%s/sync" % pid)[0], 200)
        con = sqlite3.connect(os.path.join(self.tmp, "planner.db"))
        self.assertIn("prune = 2", {r[0] for r in con.execute("SELECT scope FROM int_pulls")})
        con.close()

    def test_an_empty_scope_asks_which_issues_before_the_cap(self):
        self.setup_jira()
        code, j, _ = self.call("POST", "/api/plans/%s/sync" % self.new_plan(linked_plan("   ")))
        self.assertEqual(code, 400)
        self.assertIn("Enter which issues to follow", j["error"])

    def test_push_rechecks_the_current_allow_list(self):
        self.setup_jira(can_write=True)
        pid = self.new_plan(linked_plan("project = PLAT"))
        self.assertEqual(self.call("POST", "/api/plans/%s/sync" % pid)[0], 200)
        self.setup_jira(can_write=True, allow="INI")
        self.fake.reqs.clear()
        code, j, _ = self.call("POST", "/api/plans/%s/push" % pid, {"changes": [{"item_id": "t1", "status": "done"}]})
        self.assertEqual(code, 400, j)
        self.assertIn("allows now", j["error"])
        self.assertEqual(self.fake.writes(), [])
        self.setup_jira(can_write=False)

    def check_records(self, recs):
        by = {r["key"]: r for r in recs}
        self.assertEqual(sorted(by), ["INI-1", "PLAT-10", "PLAT-11", "PLAT-12", "PLAT-13"])
        r = by["PLAT-11"]
        self.assertEqual((r["title"], r["type"], r["status_category"], r["assignee"], r["due"], r["start"], r["done"],
                          r["parent_key"], r["blocks"], r["labels"], r["url"]),
                         ("Login page", "Story", "done", "Priya Shah", "2027-01-15", "2027-01-05", "2027-01-14",
                          "PLAT-10", ["PLAT-12"], ["web"], self.fake.url + "/browse/PLAT-11"))
        self.assertEqual((by["PLAT-10"]["release"], by["PLAT-10"]["parent_key"], by["PLAT-12"]["status_category"]),
                         ("R1", "INI-1", "doing"))

    def test_pull_maps_issues_and_pages_v2(self):
        self.setup_jira()
        pid = self.new_plan(linked_plan("project = PLAT AND fresh = 1"))
        code, st, _ = self.call("GET", "/api/plans/%s/sync" % pid)
        self.assertEqual((code, st["records"], st["ts"]), (200, None, None))
        self.fake.reqs.clear()
        code, st, _ = self.call("POST", "/api/plans/%s/sync" % pid)
        self.assertEqual(code, 200, st)
        self.check_records(st["records"])
        self.assertEqual(len(self.fake.reqs), 3)  # five issues, two a page
        self.assertIn("/rest/api/2/search?jql=project", self.fake.reqs[0][1])
        self.assertEqual(st["owns"], ["name", "status", "owner", "due", "startBy"])
        self.assertFalse(st["can_write"])
        # The cached pull is what every browser reads, without another call out.
        self.fake.reqs.clear()
        code, st, _ = self.call("GET", "/api/plans/%s/sync" % pid)
        self.check_records(st["records"])
        self.assertEqual(self.fake.reqs, [])

    def test_pull_error_is_reported_and_keeps_the_last_good_pull(self):
        self.setup_jira()
        pid = self.new_plan()
        self.assertEqual(self.call("POST", "/api/plans/%s/sync" % pid)[0], 200)
        self.setup_jira(token="wrong")
        code, st, _ = self.call("POST", "/api/plans/%s/sync" % pid)
        self.assertEqual(code, 502)
        self.assertIn("401", st["error"])
        self.check_records(st["records"])
        self.setup_jira()

    def test_read_only_blocks_push(self):
        self.setup_jira(can_write=False)
        pid = self.new_plan()
        code, j, _ = self.call("POST", "/api/plans/%s/push" % pid, {"changes": [{"item_id": "t1", "key": "PLAT-11", "due": "2027-02-01"}]})
        self.assertEqual(code, 403)
        self.assertIn("read only", j["error"])
        self.assertEqual(self.fake.writes(), [])
        # Create needs its own switch on top of writing.
        self.setup_jira(can_write=True, can_create=False)
        code, j, _ = self.call("POST", "/api/plans/%s/push" % pid, {"create": [{"item_id": "t4"}]})
        self.assertEqual(code, 403)
        self.assertEqual(self.fake.writes(), [])
        self.setup_jira(can_write=False)

    def test_write_path_pushes_and_logs_who_did_it(self):
        self.setup_jira(can_write=True, can_create=True, project="PLAT")
        pid = self.new_plan()
        self.call("POST", "/api/plans/%s/sync" % pid)
        code, j, _ = self.call("POST", "/api/plans/%s/push" % pid, {
            "changes": [{"item_id": "t1", "key": "PLAT-11", "status": "doing", "assignee": "Ana", "due": "2027-02-01"},
                        {"item_id": "t3", "key": "PLAT-13", "blocks": ["PLAT-12"]},
                        {"item_id": "t2", "key": "PLAT-12", "status": "blocked"}],
            "create": [{"item_id": "t4"}]})
        self.assertEqual(code, 200, j)
        i = self.fake.issues
        # Data Center assigns by user name (the fake's is the lower-cased display name).
        self.assertEqual((i["PLAT-11"]["status"], i["PLAT-11"]["assignee"], i["PLAT-11"]["due"], i["PLAT-13"]["blocks"]),
                         ("In Progress", "ana", "2027-02-01", ["PLAT-12"]))
        self.assertEqual(j["created"], [{"item_id": "t4", "key": "PLAT-101", "url": self.fake.url + "/browse/PLAT-101"}])
        self.assertEqual((i["PLAT-101"]["summary"], i["PLAT-101"]["due"]), ("New work", "2027-03-03"))
        bad = [r for r in j["results"] if not r["ok"]]
        self.assertEqual([(r["key"], r["field"]) for r in bad], [("PLAT-12", "status")])
        self.assertEqual(j["sent"], 5)
        code, log, _ = self.call("GET", "/api/plans/%s/changes" % pid)
        sent = {(c["item_id"], c["field"], c["old"], c["new"], c["user"]) for c in log if c["field"].startswith(("Sent", "Created in"))}
        self.assertEqual(sent, {("t1", "Sent to Jira: Status", "Done", "In progress", "Tester"),
                                ("t1", "Sent to Jira: Assignee", "Priya Shah", "Ana", "Tester"),
                                ("t1", "Sent to Jira: Due", "2027-01-15", "2027-02-01", "Tester"),
                                ("t3", "Sent to Jira: Blocks", "", "blocks PLAT-12", "Tester"),
                                ("t4", "Created in Jira", "", "PLAT-101", "Tester")})
        self.setup_jira(can_write=False)

    def test_push_refuses_items_not_in_the_plan(self):
        self.setup_jira(can_write=True)
        pid = self.new_plan()
        code, _, _ = self.call("POST", "/api/plans/%s/push" % pid, {"changes": [{"item_id": "zz", "key": "PLAT-11", "due": ""}]})
        self.assertEqual(code, 400)
        self.assertEqual(self.fake.writes(), [])
        self.setup_jira(can_write=False)

    def test_unlinked_plan_is_400(self):
        code, p, _ = self.call("POST", "/api/plans", {"name": "Plain", "data": {"title": "Plain", "items": []}})
        self.assertEqual(self.call("POST", "/api/plans/%s/sync" % p["id"], {})[0], 400)

    def test_sync_link_is_in_the_change_log(self):
        pid = self.new_plan()
        code, p, _ = self.call("GET", "/api/plans/%s" % pid)
        d = p["data"]
        d["sync"] = {"int": "jira", "scope": "project = OPS"}
        self.call("PUT", "/api/plans/%s" % pid, {"data": d, "base_rev": p["rev"]})
        code, log, _ = self.call("GET", "/api/plans/%s/changes" % pid)
        self.assertEqual((log[0]["field"], log[0]["old"], log[0]["new"]), ("Live sync", "jira: project = PLAT", "jira: project = OPS"))


class FakeGit:
    """Fake GitHub (/repos/…, /user) and GitLab (/api/v4/…) on one port; every request logged."""

    def __init__(self):
        self.reqs = []
        self.reset()
        fake = self

        class H(BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def any(self, method):
                n = int(self.headers.get("Content-Length") or 0)
                body = json.loads(self.rfile.read(n)) if n else None
                fake.reqs.append((method, self.path, dict(self.headers), body))
                gl = self.path.startswith("/api/v4/")
                ok = (self.headers.get("PRIVATE-TOKEN") == TOKEN) if gl else (self.headers.get("Authorization") == "Bearer " + TOKEN)
                code, obj = (fake.gitlab if gl else fake.github)(method, urlparse(self.path), body) if ok else (401, {"message": "Bad credentials"})
                raw = json.dumps(obj).encode()
                self.send_response(code)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)

            def do_GET(self):
                self.any("GET")

            def do_POST(self):
                self.any("POST")

            def do_PUT(self):
                self.any("PUT")

            def do_PATCH(self):
                self.any("PATCH")

        self.srv = ThreadingHTTPServer(("127.0.0.1", 0), H)
        self.url = "http://127.0.0.1:%d" % self.srv.server_address[1]
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()

    def reset(self):
        ms = {"number": 3, "title": "v1.0"}
        self.gh = {
            1: dict(number=1, title="Checkout epic", state="open", labels=[], milestone=ms, sub_issues_summary={"total": 2}),
            2: dict(number=2, title="Cart page", state="open", labels=[{"name": "in progress"}], assignee={"login": "kim"}, milestone=ms),
            3: dict(number=3, title="Pay button", state="closed", labels=[], closed_at="2027-02-02T00:00:00Z", milestone=ms),
            4: dict(number=4, title="A pull request", state="open", labels=[], pull_request={}),
            5: dict(number=5, title="Other milestone", state="open", labels=[], milestone={"number": 9, "title": "v2"}),
        }
        web = lambda n: "https://gl.example/acme/shop/-/issues/%d" % n
        self.gl = {
            7: dict(iid=7, title="Search", state="opened", labels=["Doing"], assignees=[{"name": "Lee Park"}], due_date="2027-03-01",
                    milestone={"title": "M1"}, epic={"iid": 2, "group_id": 55, "title": "Discovery"}, web_url=web(7), issue_type="issue"),
            8: dict(iid=8, title="Filters", state="closed", labels=[], closed_at="2027-03-05T00:00:00Z", web_url=web(8), issue_type="issue",
                    epic={"iid": 2, "group_id": 55, "title": "Discovery"}),
        }
        self.gl_links = {7: [dict(iid=8, link_type="blocks", web_url=web(8))]}

    def close(self):
        self.srv.shutdown()
        self.srv.server_close()

    def writes(self):
        return [r for r in self.reqs if r[0] != "GET"]

    def github(self, method, u, body):
        q = {k: v[-1] for k, v in parse_qs(u.query).items()}
        p = u.path.strip("/").split("/")
        if p == ["user"]:
            return 200, {"login": "octo-admin"}
        if p[:3] != ["repos", "acme", "shop"]:
            return 404, {"message": "Not Found"}
        p = p[3:]
        url = lambda n: "https://gh.example/acme/shop/issues/%d" % n
        if p == ["milestones"]:
            return 200, [{"number": 3, "title": "v1.0"}, {"number": 9, "title": "v2"}]
        if p == ["issues"] and method == "GET":
            out = [dict(i, html_url=url(i["number"])) for i in self.gh.values()
                   if "milestone" not in q or (i.get("milestone") or {}).get("number") == int(q["milestone"])]
            return 200, out if q.get("page", "1") == "1" else []
        if p == ["issues"] and method == "POST":
            n = max(self.gh) + 1
            self.gh[n] = dict(number=n, title=body["title"], state="open", labels=[])
            return 201, {"number": n, "html_url": url(n)}
        if len(p) == 3 and p[2] == "sub_issues":
            return 200, [self.gh[2], self.gh[3]] if p[1] == "1" else []
        if len(p) == 2 and method == "PATCH":
            i = self.gh[int(p[1])]
            if "state" in body:
                i["state"] = body["state"]
            if "assignees" in body:
                i["assignee"] = {"login": body["assignees"][0]} if body["assignees"] else None
            return 200, i
        return 404, {"message": "Not Found"}

    def gitlab(self, method, u, body):
        q = {k: v[-1] for k, v in parse_qs(u.query).items()}
        path = u.path[len("/api/v4/"):]
        if path == "user":
            return 200, {"name": "GL Admin", "username": "gladmin"}
        if path == "groups/55/epics/2":
            return 200, {"iid": 2, "title": "Discovery", "state": "opened", "web_url": "https://gl.example/groups/acme/-/epics/2"}
        if path == "users":
            return 200, [{"id": 31, "name": "Ana Ruiz", "username": "ana"}] if "ana" in q.get("search", "").lower() else []
        pre = "projects/acme%2Fshop/issues"
        if not u.path.startswith("/api/v4/" + pre):
            return 404, {"message": "404 Project Not Found"}
        rest = path[len(pre):].strip("/").split("/") if path != pre else []
        if not rest and method == "GET":
            out = [i for i in self.gl.values() if "milestone" not in q or (i.get("milestone") or {}).get("title") == q["milestone"]]
            return 200, out if q.get("page", "1") == "1" else []
        if not rest and method == "POST":
            n = max(self.gl) + 1
            self.gl[n] = dict(iid=n, title=body["title"], state="opened", due_date=body.get("due_date"),
                              web_url="https://gl.example/acme/shop/-/issues/%d" % n, labels=[])
            return 201, self.gl[n]
        n = int(rest[0])
        if rest[1:] == ["links"] and method == "GET":
            return 200, self.gl_links.get(n, [])
        if rest[1:] == ["links"] and method == "POST":
            self.gl_links.setdefault(n, []).append(dict(iid=int(body["target_issue_iid"]), link_type=body["link_type"],
                                                        web_url="https://gl.example/%s/-/issues/%s" % (body["target_project_id"], body["target_issue_iid"])))
            return 201, {}
        if not rest[1:] and method == "PUT":
            i = self.gl[n]
            if "state_event" in body:
                i["state"] = "closed" if body["state_event"] == "close" else "opened"
            if "assignee_ids" in body:
                i["assignee_ids"] = body["assignee_ids"]
            if "due_date" in body:
                i["due_date"] = body["due_date"]
            return 200, i
        return 404, {"message": "404 Not Found"}


class GitTest(Base):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.git = FakeGit()

    @classmethod
    def tearDownClass(cls):
        cls.git.close()
        super().tearDownClass()

    def setUp(self):
        self.git.reset()
        self.git.reqs.clear()

    def setup_git(self, kind, **kw):
        body = dict(enabled=True, deployment="server", base_url=self.git.url, token=TOKEN, allow_http=True, allow="acme")
        body.update(kw)
        code, j, _ = self.call("PUT", "/api/integrations/" + kind, body)
        self.assertEqual(code, 200, j)
        self.assertNotIn("token", j)
        return j

    def plan_for(self, kind, scope):
        code, p, _ = self.call("POST", "/api/plans", {"name": kind, "data": {"title": kind, "sync": {"int": kind, "scope": scope}, "items": [
            {"id": "o1", "type": "obj", "parent": None, "name": "O", "deps": []},
            {"id": "f1", "type": "feat", "parent": "o1", "name": "F", "deps": []},
            {"id": "t1", "type": "task", "parent": "f1", "name": "Cart", "key": "acme/shop#2", "status": "done", "owner": "", "deps": []},
            {"id": "t7", "type": "task", "parent": "f1", "name": "Search", "key": "acme/shop#7", "status": "done", "owner": "Ana Ruiz",
             "due": "2027-04-04", "deps": []},
            {"id": "t9", "type": "task", "parent": "f1", "name": "Brand new", "key": "", "status": "todo", "deps": []}]}})
        return p["id"]

    def test_github_test_and_pull_maps_milestone_sub_issues_and_skips_pull_requests(self):
        self.setup_git("github")
        code, j, _ = self.call("POST", "/api/integrations/github/test")
        self.assertEqual((j["ok"], j["message"]), (True, "Connected as octo-admin"))
        pid = self.plan_for("github", "acme/shop milestone:v1.0")
        code, st, _ = self.call("POST", "/api/plans/%s/sync" % pid)
        self.assertEqual(code, 200, st)
        by = {r["key"]: r for r in st["records"]}
        self.assertEqual(sorted(by), ["acme/shop#1", "acme/shop#2", "acme/shop#3"])
        self.assertEqual((by["acme/shop#1"]["type"], by["acme/shop#2"]["parent_key"], by["acme/shop#3"]["parent_key"]),
                         ("Epic", "acme/shop#1", "acme/shop#1"))
        self.assertEqual((by["acme/shop#2"]["status_category"], by["acme/shop#2"]["assignee"], by["acme/shop#3"]["status_category"],
                          by["acme/shop#3"]["done"], by["acme/shop#2"]["release"], by["acme/shop#2"]["url"]),
                         ("doing", "kim", "done", "2027-02-02", "v1.0", "https://gh.example/acme/shop/issues/2"))
        self.assertIn("milestone=3", [r[1] for r in self.git.reqs if "/issues?" in r[1]][0])
        code, st, _ = self.call("POST", "/api/plans/%s/sync" % self.plan_for("github", "acme/shop milestone:nope"))
        self.assertEqual(code, 502)
        self.assertIn("No milestone called nope", st["error"])

    def test_github_read_only_then_write(self):
        self.setup_git("github", can_write=False)
        pid = self.plan_for("github", "acme/shop")
        self.call("POST", "/api/plans/%s/sync" % pid)
        self.assertEqual(self.call("POST", "/api/plans/%s/push" % pid, {"changes": [{"item_id": "t1", "key": "acme/shop#2", "status": "done"}]})[0], 403)
        self.assertEqual(self.git.writes(), [])
        self.setup_git("github", can_write=True, can_create=True, project="acme/shop")
        code, j, _ = self.call("POST", "/api/plans/%s/push" % pid, {
            "changes": [{"item_id": "t1", "key": "acme/shop#2", "status": "done", "assignee": "", "due": "2027-01-01"}], "create": [{"item_id": "t9"}]})
        self.assertEqual(code, 200, j)
        self.assertEqual((self.git.gh[2]["state"], self.git.gh[2]["assignee"]), ("closed", None))
        self.assertEqual(j["created"][0]["key"], "acme/shop#6")
        self.assertEqual([(r["field"], r["ok"]) for r in j["results"]], [("status", True), ("assignee", True), ("due", False)])
        self.setup_git("github", can_write=False)

    def test_gitlab_pull_maps_epics_links_and_due(self):
        self.setup_git("gitlab")
        code, j, _ = self.call("POST", "/api/integrations/gitlab/test")
        self.assertEqual((j["ok"], j["message"]), (True, "Connected as GL Admin"))
        pid = self.plan_for("gitlab", "acme/shop")
        code, st, _ = self.call("POST", "/api/plans/%s/sync" % pid)
        self.assertEqual(code, 200, st)
        by = {r["key"]: r for r in st["records"]}
        self.assertEqual(sorted(by), ["acme&2", "acme/shop#7", "acme/shop#8"])
        r = by["acme/shop#7"]
        self.assertEqual((r["status_category"], r["assignee"], r["due"], r["release"], r["parent_key"], r["blocks"]),
                         ("doing", "Lee Park", "2027-03-01", "M1", "acme&2", ["acme/shop#8"]))
        self.assertEqual((by["acme&2"]["type"], by["acme&2"]["title"], by["acme/shop#8"]["status_category"]), ("Epic", "Discovery", "done"))
        self.assertTrue(all(r[2].get("Private-Token") == TOKEN or r[2].get("PRIVATE-TOKEN") == TOKEN for r in self.git.reqs))
        self.assertEqual(st["owns"], ["name", "status", "owner", "due"])

    def test_gitlab_write_path(self):
        self.setup_git("gitlab", can_write=True, can_create=True, project="acme/shop")
        pid = self.plan_for("gitlab", "acme/shop")
        self.call("POST", "/api/plans/%s/sync" % pid)
        code, j, _ = self.call("POST", "/api/plans/%s/push" % pid, {
            "changes": [{"item_id": "t7", "key": "acme/shop#7", "status": "done", "assignee": "Ana Ruiz", "due": "2027-04-04",
                         "blocks": ["acme/shop#8"]}], "create": [{"item_id": "t9"}]})
        self.assertEqual(code, 200, j)
        self.assertTrue(all(r["ok"] for r in j["results"]), j["results"])
        i = self.git.gl[7]
        self.assertEqual((i["state"], i["assignee_ids"], i["due_date"]), ("closed", [31], "2027-04-04"))
        self.assertEqual(self.git.gl_links[7][-1]["iid"], 8)
        self.assertEqual(j["created"][0]["key"], "acme/shop#9")
        code, log, _ = self.call("GET", "/api/plans/%s/changes" % pid)
        self.assertIn(("t7", "Sent to GitLab: Status", "Tester"), {(c["item_id"], c["field"], c["user"]) for c in log})
        self.setup_git("gitlab", can_write=False)

    def test_repositories_are_held_to_the_allow_list_and_paths_stay_inside(self):
        self.setup_git("github", allow="acme/web, other")
        for scope in ("acme/shop", "acme/web/../shop", "acme/./web", "acme/web?x=1", "acme/web#1", "acme%2Fshop/x"):
            code, st, _ = self.call("POST", "/api/plans/%s/sync" % self.plan_for("github", scope))
            self.assertIn(code, (400, 502), (scope, st))
        self.setup_git("github", allow="ACME")
        self.assertEqual(self.call("POST", "/api/plans/%s/sync" % self.plan_for("github", "acme/shop"))[0], 200)
        self.setup_git("github", allow="acm")
        self.assertNotEqual(self.call("POST", "/api/plans/%s/sync" % self.plan_for("github", "acme/shop"))[0], 200)
        self.assertFalse([r for r in self.git.reqs if ".." in r[1] or "/acme/web" in r[1]])

    def test_gitlab_push_rechecks_the_current_allow_list(self):
        self.setup_git("gitlab", can_write=True)
        pid = self.plan_for("gitlab", "acme/shop")
        self.assertEqual(self.call("POST", "/api/plans/%s/sync" % pid)[0], 200)
        self.setup_git("gitlab", can_write=True, allow="acme/other")
        code, j, _ = self.call("POST", "/api/plans/%s/push" % pid, {"changes": [{"item_id": "t7", "status": "done"}]})
        self.assertEqual(code, 400, j)
        self.assertIn("allows now", j["error"])
        self.assertEqual(self.git.writes(), [])
        self.setup_git("gitlab", can_write=False)

    def test_github_com_and_gitlab_com_use_their_fixed_address_and_refuse_on_premises_options(self):
        for kind, base, label in (("github", "https://api.github.com", "GitHub.com"), ("gitlab", "https://gitlab.com", "GitLab.com")):
            self.setup_git(kind, insecure=True)
            code, j, _ = self.call("PUT", "/api/integrations/" + kind, {"deployment": "cloud", "allow_http": True})
            self.assertEqual(code, 400)
            self.assertIn("%s always uses checked https" % label, j["error"])
            # The fixed address isn't the saved one, so the saved token stays behind; the on-premises values are kept.
            code, j, _ = self.call("PUT", "/api/integrations/" + kind, {"deployment": "cloud", "base_url": "https://elsewhere.example"})
            self.assertEqual((code, j["deployment"], j["cloud_base"], j["has_token"]), (200, "cloud", base, False), j)
            self.assertEqual((j["base_url"], j["insecure"], j["allow_http"]), ("https://elsewhere.example", True, True))
            self.assertEqual([d[1] for d in j["deployments"]][0], label)
            # Older settings pointing at the cloud address pick the cloud tab.
            con = sqlite3.connect(os.path.join(self.tmp, "planner.db"))
            with con:
                con.execute("UPDATE integrations SET cfg=? WHERE id=?", (json.dumps({"base_url": base + "/"}), kind))
            con.close()
            self.assertEqual({i["kind"]: i for i in self.call("GET", "/api/integrations")[1]["items"]}[kind]["deployment"], "cloud")
            self.assertEqual(self.setup_git(kind)["deployment"], "server")
        self.assertEqual(self.git.reqs, [])


class AdminTokenTest(Base):
    def test_integrations_need_an_admin_token_to_start(self):
        import subprocess
        import sys
        r = subprocess.run([sys.executable, os.path.join(ROOT, "server.py"), "--port", "0", "--data", self.tmp, "--integrations"],
                           capture_output=True, text=True, timeout=20, env=dict(os.environ, PLANNER_INTEGRATIONS_ADMIN_TOKEN=""))
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("--integrations-admin-token", r.stderr)

    def test_settings_need_the_admin_token(self):
        code, j, _ = self.call("GET", "/api/integrations", headers={"X-Admin-Token": ""})
        self.assertEqual((j["admin"], j["admin_ok"]), (True, False))
        code, j, _ = self.call("PUT", "/api/integrations/jira", {"enabled": True, "base_url": self.fake.url, "can_write": True},
                               {"X-Admin-Token": ""})
        self.assertEqual((code, j.get("admin")), (403, True))
        code, j, _ = self.call("PUT", "/api/integrations/jira", {"base_url": self.fake.url}, {"X-Admin-Token": "nope"})
        self.assertEqual(code, 403)
        self.setup_jira()
        self.assertTrue(self.call("GET", "/api/integrations")[1]["admin_ok"])
        # Syncing is for everyone: it only reads.
        pid = self.new_plan()
        self.assertEqual(self.call("POST", "/api/plans/%s/sync" % pid, headers={"X-Admin-Token": ""})[0], 200)


class SyncLimitsTest(Base):
    ARGS = ("--integrations", "--integrations-admin-token", ADM, "--integrations-pull-timeout", "5")

    def test_manual_sync_is_rate_limited_single_flight_and_bounded(self):
        self.setup_jira()
        pid = self.new_plan(linked_plan("limits = 1"))
        self.assertEqual(self.call("POST", "/api/plans/%s/sync" % pid)[0], 200)
        code, st, _ = self.call("POST", "/api/plans/%s/sync" % pid)
        self.assertEqual(code, 429)
        self.assertIsNotNone(st["records"])
        self.fake.reqs.clear()
        # A slow tracker: three pages at 2.2s each pass the 5s limit; a second sync meanwhile doesn't start another.
        self.fake.delay = 2.2
        pid = self.new_plan(linked_plan("limits = 2"))
        out = {}
        t = threading.Thread(target=lambda: out.update(first=self.call("POST", "/api/plans/%s/sync" % pid)))
        t.start()
        time.sleep(0.8)
        code, st, _ = self.call("POST", "/api/plans/%s/sync" % pid)
        self.assertEqual((code, st.get("running")), (202, True))
        t.join(30)
        self.fake.delay = 0
        code, st, _ = out["first"]
        self.assertEqual(code, 502)
        self.assertIn("longer than the server allows", st["error"])
        self.assertLessEqual(len(self.fake.reqs), 3)


class OffTest(Base):
    def test_off_keeps_every_value_and_makes_no_calls(self):
        on = self.setup_jira(can_write=True, interval=15, insecure=True, epic_field="customfield_10014")
        pid = self.new_plan(linked_plan("off = 1"))
        self.assertEqual(self.call("POST", "/api/plans/%s/sync" % pid)[0], 200)
        self.fake.reqs.clear()
        code, off, _ = self.call("PUT", "/api/integrations/jira", {"enabled": False})
        self.assertEqual(code, 200, off)
        keep = lambda j: {k: v for k, v in j.items() if k not in ("enabled", "updated", "updated_by")}
        self.assertEqual(keep(off), keep(on))
        self.assertTrue(off["has_token"])
        # Off: no sync, send or test goes out; a cached pull stays readable.
        self.assertEqual(self.call("POST", "/api/plans/%s/sync" % pid)[0], 502)
        self.assertEqual(self.call("POST", "/api/plans/%s/push" % pid, {"changes": [{"item_id": "t1", "status": "done"}]})[0], 409)
        code, j, _ = self.call("POST", "/api/integrations/jira/test")
        self.assertEqual(code, 409)
        self.assertIn("Turn Jira on first", j["error"])
        self.assertIsNotNone(self.call("GET", "/api/plans/%s/sync" % pid)[1]["records"])
        self.assertEqual(self.fake.reqs, [])
        # On again: the same settings and token, and calls work.
        code, back, _ = self.call("PUT", "/api/integrations/jira", {"enabled": True})
        self.assertEqual(keep(back), keep(on))
        self.assertTrue(self.call("POST", "/api/integrations/jira/test")[1]["ok"])


class DeploymentTest(Base):
    def test_deployment_is_kept_and_guessed_for_older_settings(self):
        self.setup_jira()
        con = sqlite3.connect(os.path.join(self.tmp, "planner.db"))
        with con:
            for base, want in (("", "cloud"), ("https://acme.atlassian.net", "cloud"), ("https://jira.example.mil", "server")):
                con.execute("UPDATE integrations SET cfg=? WHERE id='jira'", (json.dumps({"base_url": base}),))
                con.commit()
                j = self.call("GET", "/api/integrations")[1]["items"][0]
                self.assertEqual((j["deployment"], j["deployments"][0]), (want, ["cloud", "Cloud"]), base)
        con.close()

    def test_cloud_refuses_on_premises_options_but_keeps_them_for_switching_back(self):
        self.setup_jira(insecure=True, ca_file=os.path.join(TLS_DIR, "ca.pem"))
        for bad in ({"deployment": "cloud", "insecure": True}, {"deployment": "cloud", "allow_http": True},
                    {"deployment": "cloud", "ca_file": os.path.join(TLS_DIR, "ca.pem")}):
            code, j, _ = self.call("PUT", "/api/integrations/jira", bad)
            self.assertEqual(code, 400, bad)
            self.assertIn("only for Data Center/Server", j["error"])
        # The stored allow_http doesn't carry over: the fake's http:// address is refused for Cloud.
        code, j, _ = self.call("PUT", "/api/integrations/jira", {"deployment": "cloud", "email": "pm@example.mil"})
        self.assertEqual(code, 400)
        self.assertIn("https://", j["error"])
        code, j, _ = self.call("PUT", "/api/integrations/jira", {"deployment": "cloud", "base_url": "https://acme.atlassian.net",
                                                                 "email": "pm@example.mil"})
        self.assertEqual((code, j["deployment"], j["insecure"], j["allow_http"]), (200, "cloud", True, True), j)
        code, j, _ = self.call("PUT", "/api/integrations/jira", {"deployment": "cloud", "email": ""})
        self.assertEqual(code, 400)
        self.assertIn("email", j["error"])
        j = self.setup_jira()
        self.assertEqual((j["deployment"], j["insecure"], j["email"]), ("server", True, "pm@example.mil"))


class CloudTest(Base):
    """Jira Cloud against a fake on https, trusted through SSL_CERT_FILE like any system CA."""
    TLS = True
    ENV = {"SSL_CERT_FILE": os.path.join(TLS_DIR, "ca.pem")}

    def test_cloud_sends_basic_auth_and_pages_v3(self):
        j = self.setup_jira(deployment="cloud", email="pm@example.mil", allow_http=False)
        self.assertEqual(j["deployment"], "cloud")
        code, j, _ = self.call("POST", "/api/integrations/jira/test")
        self.assertEqual((code, j["ok"]), (200, True), j)
        self.assertTrue(self.fake.reqs[-1][2]["Authorization"].startswith("Basic "))
        self.assertEqual(self.fake.reqs[-1][1], "/rest/api/3/myself")
        pid = self.new_plan(linked_plan("project = PLAT"))
        self.fake.reqs.clear()
        code, st, _ = self.call("POST", "/api/plans/%s/sync" % pid)
        self.assertEqual(code, 200, st)
        self.assertEqual(len(self.fake.reqs), 3)  # five issues, two a page
        self.assertTrue(all("/rest/api/3/search/jql" in r[1] for r in self.fake.reqs))


class AdminTokenSourceTest(unittest.TestCase):
    """The owner's unlock failed with a token that differed from the server's only in case, and nothing said where the
    real one lives. GET now reports whether it came from the environment or the start command, for the page to say."""

    def test_environment_token_unlocks_exactly(self):
        tmp = tempfile.mkdtemp(prefix="planner-int-")
        # As a service file or `$(cat file)` may pass it: a trailing newline is not part of the token.
        proc, port = start_server(tmp, env={"PLANNER_INTEGRATIONS": "1", "PLANNER_INTEGRATIONS_ADMIN_TOKEN": "z5kLry-Env-Token\n"})
        try:
            def get(tok):
                req = urllib.request.Request("http://127.0.0.1:%d/api/integrations" % port, headers={"X-Admin-Token": tok})
                with urllib.request.urlopen(req, timeout=10) as r:
                    return json.loads(r.read())
            j = get("z5kLry-Env-Token")
            self.assertEqual((j["enabled"], j["admin"], j["admin_ok"], j["admin_from"]), (True, True, True, "env"))
            self.assertTrue(get("  z5kLry-Env-Token \t")["admin_ok"])
            self.assertFalse(get("Z5kLry-Env-Token")["admin_ok"])
        finally:
            stop_server(proc)
            shutil.rmtree(tmp, ignore_errors=True)

    def test_flag_token_says_so(self):
        tmp = tempfile.mkdtemp(prefix="planner-int-")
        proc, port = start_server(tmp, "--integrations", "--integrations-admin-token=flag-token-123")
        try:
            with urllib.request.urlopen("http://127.0.0.1:%d/api/integrations" % port, timeout=10) as r:
                j = json.loads(r.read())
            self.assertEqual((j["admin_ok"], j["admin_from"]), (False, "flag"))
        finally:
            stop_server(proc)
            shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
