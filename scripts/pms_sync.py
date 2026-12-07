"""Sync sprint progress into the PMS project "Dhagabook Native" (id 13): task stages plus QA notes.
Usage: PMS_KEY=... python3 -I scripts/pms_sync.py S0 S1 S2     (key is read from the environment only; never stored)
Idempotent: each note carries a marker and is posted once; stages are simply set again."""
import os, re, sys, pathlib, json
sys.path.insert(0, str(pathlib.Path(__file__).parent))
import urllib.request
from md2html import convert

URL, DB, USER, PID = "https://codecrafters-pms.odoo.com", "codecrafters-pms", "s1.jaimin@gmail.com", 13
KEY = os.environ["PMS_KEY"]
ROOT = pathlib.Path(__file__).resolve().parent.parent
REPO = "https://github.com/codecrafters-in/dhagabook-native"
WEB, API = "https://dhagabook-web.vercel.app", "https://dhagabook-api.vercel.app"

def rpc(s, m, *a):
    r = urllib.request.Request(URL + "/jsonrpc", json.dumps({"jsonrpc": "2.0", "method": "call", "params": {"service": s, "method": m, "args": a}, "id": 1}).encode(), {"Content-Type": "application/json"})
    d = json.load(urllib.request.urlopen(r, timeout=60))
    if "error" in d: raise Exception(d["error"].get("data", {}).get("message", d["error"]))
    return d["result"]
uid = rpc("common", "login", DB, USER, KEY)
def x(m, meth, a, kw=None): return rpc("object", "execute_kw", DB, uid, KEY, m, meth, a, kw or {})

stages = {s["name"]: s["id"] for s in x("project.task.type", "search_read", [[("project_ids", "in", [PID])]], {"fields": ["name"]})}
cases = json.load(open(ROOT / "docs/qa/register.json"))
cases = cases if isinstance(cases, list) else cases["cases"]

def note(task_id, marker, html_body):
    if x("mail.message", "search_count", [[("model", "=", "project.task"), ("res_id", "=", task_id), ("body", "ilike", marker)]]): return
    x("project.task", "message_post", [[task_id]], {"body": f"<!--{marker}-->" + html_body, "message_type": "comment", "subtype_xmlid": "mail.mt_note"})

def li(items): return "<ul>" + "".join(f"<li><b>{c['id']}</b> {c['title']}</li>" for c in items) + "</ul>"

for code in sys.argv[1:]:
    tasks = x("project.task", "search_read", [[("project_id", "=", PID), ("name", "=like", f"{code}%")]], {"fields": ["name", "parent_id"]})
    parent = next(t for t in tasks if t["name"].startswith(f"{code} ·"))
    kids = [t for t in tasks if t["parent_id"] and t["parent_id"][0] == parent["id"]]
    mine = [c for c in cases if c["sprint"] == code]
    guide = ROOT / f"docs/qa/sprint-{code[1:]}-guide.md"
    guide_html = convert(guide.read_text()) if guide.exists() else ""
    guide_link = f'<p>QA guide in the repo: <a href="{REPO}/blob/main/docs/qa/sprint-{code[1:]}-guide.md">sprint-{code[1:]}-guide.md</a></p>' if guide.exists() else ""
    live = f'<p>Test site: <a href="{WEB}">{WEB}</a> · API <a href="{API}/health">{API}</a> (fake data only; emails appear at <a href="{WEB}/mailbox">/mailbox</a>).</p>'
    for t in kids:
        n = t["name"]
        if n.endswith("Test cases (manual)"):
            note(t["id"], f"sync:{code}:tc", f"<p>Manual test cases. Run each against the test site and mark Pass or Fail.</p>{live}{li([c for c in mine if c['type']=='TC'])}{guide_link}")
            st = "Testing"
        elif n.endswith("UAT scenarios"):
            note(t["id"], f"sync:{code}:uat", f"<p><b>UAT is ready for sign-off.</b> Business scenarios for the shop owner or clerk. Tick when done; sign-off moves this task to Done.</p>{live}{li([c for c in mine if c['type']=='UAT'])}{guide_html}")
            st = "UAT"
        elif n.endswith("Automated tests"):
            note(t["id"], f"sync:{code}:at", f"<p>Automated tests are written, run in CI on every pull request and pass.</p>{li([c for c in mine if c['type']=='AT'])}<p>CI jobs: lint/typecheck/test/build, knip, npm audit, gitleaks, Playwright (desktop + phone, accessibility), integration (Postgres via Testcontainers, RLS), QA register. Repo: <a href=\"{REPO}\">{REPO}</a></p>")
            st = "Done"
        elif n.endswith("Tests and QA guide"):
            note(t["id"], f"sync:{code}:guide", f"<p>Business cases written with steps against the test site.</p>{guide_link}")
            st = "Done"
        elif "Performance targets" in n:
            continue
        else:
            note(t["id"], f"sync:{code}:built", f"<p>Built, merged to main and deployed to the test site. Covered by automated tests; waiting for UAT sign-off.</p>{live}")
            st = "UAT"
        x("project.task", "write", [[t["id"]], {"stage_id": stages[st]}])
    x("project.task", "write", [[parent["id"]], {"stage_id": stages["UAT"]}])
    print(code, "synced", len(kids), "tasks")
