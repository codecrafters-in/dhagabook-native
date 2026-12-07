"""Load docs/sprints.md into the Odoo PMS as project "Dhagabook Native".
Usage: PMS_KEY=... python3 -I scripts/pms_load.py docs/sprints.md [--dry-run]
Idempotent: skips tasks whose name already exists in the project. Key is read from env only."""
import datetime, html, json, os, re, sys, time, urllib.error, urllib.request

URL, DB, USER = "https://codecrafters-pms.odoo.com", "codecrafters-pms", "s1.jaimin@gmail.com"
KEY = os.environ["PMS_KEY"]
DRY = "--dry-run" in sys.argv
START = datetime.date(2026, 12, 7)
DESIGN = "https://claude.ai/artifact/7Xx2jTWVYi7rfhHAzi46ip"
PLAN = "https://claude.ai/artifact/V1dHhwqw8yufmcobzJsori"
STAGES = ["Backlog", "To Do", "In Progress", "Review", "Testing", "UAT", "Done"]

def rpc(service, method, *args):
    r = urllib.request.Request(URL + "/jsonrpc", json.dumps({"jsonrpc": "2.0", "method": "call", "params": {"service": service, "method": method, "args": args}, "id": 1}).encode(), {"Content-Type": "application/json"})
    for attempt in range(6):
        try: d = json.load(urllib.request.urlopen(r, timeout=60)); break
        except urllib.error.HTTPError as e:
            if e.code < 500 or attempt == 5: raise
            time.sleep(3 * (attempt + 1))
    if "error" in d: raise Exception(d["error"].get("data", {}).get("message", d["error"]))
    return d["result"]
uid = rpc("common", "login", DB, USER, KEY)
def x(m, meth, a, kw=None): return rpc("object", "execute_kw", DB, uid, KEY, m, meth, a, kw or {})

def esc(t):
    t = html.escape(t, quote=False)
    t = re.sub(r"`([^`]+)`", r"<code>\1</code>", t)
    return re.sub(r"\*\*([^*]+)\*\*", r"<b>\1</b>", t)

def parse(md):
    sprints = []
    for sec in re.split(r"\n(?=## )", md):
        m = re.match(r"## (S(\d+)) · (.*)", sec)
        if not m: continue
        s = {"code": m.group(1), "n": int(m.group(2)), "name": m.group(3).strip(), "goal": "", "stories": [], "bul": {}, "para": []}
        hdr = None
        for l in sec.split("\n")[1:]:
            if l.startswith("**Goal:**"): s["goal"] = l[9:].strip()
            elif l.startswith("|"):
                cells = [c.strip() for c in l.strip().strip("|").split("|")]
                if set("".join(cells)) <= set("-: "): continue
                if hdr is None: hdr = cells
                else: s["stories"].append(dict(zip(hdr, cells)))
            elif l.startswith("- **"):
                k = re.match(r"- \*\*([^:*]+):?\*\*:?\s*(.*)", l)
                s["bul"][k.group(1).strip()] = k.group(2)
            elif l.strip() and not l.startswith("**Goal"): s["para"].append(l.strip())
        sprints.append(s)
    return sprints

created = {"project": 0, "task": 0, "skip": 0}
def get_or_create(model, domain, vals):
    ids = x(model, "search", [domain], {"limit": 1})
    if ids: created["skip"] += 1; return ids[0]
    if DRY: print("  [dry] create", model, vals.get("name")); return -1
    return x(model, "create", [vals])

tag_cache = {}
def tag(name):
    if name not in tag_cache:
        tag_cache[name] = get_or_create("project.tags", [["name", "=", name]], {"name": name}) if not DRY else -1
    return tag_cache[name]

def main():
    sprints = parse(open(sys.argv[1]).read())
    pid = get_or_create("project.project", [["name", "=", "Dhagabook Native"]], {"name": "Dhagabook Native", "description":
        f'<p>Standalone multi-tenant replacement for the Odoo Dhagabook (Next.js + NestJS + PostgreSQL with row-level security + Expo).</p><p><b>Documents</b></p><ul><li>Sprint, test case and UAT plan: <a href="{PLAN}" target="_blank">Dhagabook Native: Sprints, Test Cases, UAT</a></li><li>Design: <a href="{DESIGN}" target="_blank">Dhagabook Textile Business App canvas</a> (web + mobile M_* screens)</li></ul><p><b>Repo:</b> ~/Projects/dhagabook-native · sprints are 2 weeks from 7 Dec 2026. Each sprint task holds its stories; test cases, UAT and automated tests are sub-tasks tagged Test case / UAT / Automated.</p>'})
    print("project", pid, "(user id", uid, ")")
    stage = {}
    for i, sname in enumerate(STAGES):
        ids = x("project.task.type", "search", [[["name", "=", sname], ["project_ids", "in", [pid]]]]) if pid > 0 else []
        stage[sname] = ids[0] if ids else (-1 if DRY else x("project.task.type", "create", [{"name": sname, "sequence": i, "project_ids": [(4, pid)]}]))
    def task(name, desc, parent=None, tags=(), st="Backlog", deadline=None):
        vals = {"name": name, "project_id": pid, "description": desc, "stage_id": stage[st], "tag_ids": [(6, 0, [tag(t) for t in tags])]}
        if parent: vals["parent_id"] = parent
        if deadline: vals["date_deadline"] = deadline.isoformat()
        dom = [["name", "=", name], ["project_id", "=", pid]] + ([["parent_id", "=", parent]] if parent else [])
        before = created["skip"]; tid = get_or_create("project.task", dom, vals)
        if created["skip"] == before: created["task"] += 1
        return tid
    phase = task("Phase 1 · Dhagabook Native (Next.js + NestJS + PostgreSQL + Expo)",
        f'<p><b>Goal:</b> replace Odoo for Dhagabook with a standalone app: sign up, create a team, all data shared inside the team and isolated from other teams.</p><p><b>Plan:</b> <a href="{PLAN}" target="_blank">Sprints, test cases, UAT</a> · <b>Design:</b> <a href="{DESIGN}" target="_blank">Design canvas</a></p><p><b>Definition of Done (every story):</b> code merged, unit + integration tests, Playwright test if UI, cross-tenant test if it touches team data, UAT scenario written, CI green.</p>', tags=["Development"])
    for s in sprints:
        start = START + datetime.timedelta(days=14 * s["n"]); end = start + datetime.timedelta(days=11)
        st = "To Do" if s["n"] == 0 else "Backlog"
        tg = [f"Sprint {s['n']}"]
        goal = s["goal"] or " ".join(s["para"])
        sid = task(f"{s['code']} · {s['name']}",
            f'<p><b>Sprint goal:</b> {esc(goal)}</p><p><b>Dates:</b> {start:%d %b} – {end:%d %b %Y}. Demo and review on the last day.</p><p><b>Plan:</b> <a href="{PLAN}#{s["code"].lower()}" target="_blank">Sprint plan, test cases and UAT</a> · <b>Design:</b> <a href="{DESIGN}" target="_blank">Design canvas</a></p>'
            + ("<p><b>Stories:</b></p><ul>" + "".join(f"<li>{esc(list(r.values())[0])}</li>" for r in s["stories"]) + "</ul>" if s["stories"] else ""),
            parent=phase, tags=tg, st=st, deadline=end)
        for r in s["stories"]:
            vals = list(r.items())
            name = vals[0][1]
            body = "".join(f"<p><b>{esc(k)}:</b> {esc(v)}</p>" for k, v in vals[1:])
            body += f'<p><b>Plan:</b> <a href="{PLAN}#{s["code"].lower()}" target="_blank">{s["code"]} in the sprint plan</a> · <b>Design:</b> <a href="{DESIGN}" target="_blank">Design canvas</a></p>'
            task(name, body, parent=sid, tags=tg, st=st, deadline=end)
        for key, label, tgs in [("TC", "Test cases (manual)", ["Test case"]), ("UAT", "UAT scenarios", ["UAT"]), ("Automated", "Automated tests", ["Automated"])]:
            if key in s["bul"]:
                task(f"{s['code']} {label}", f'<p>{esc(s["bul"][key])}</p><p>Mark each ID Pass or Fail in the sprint QA guide when run. Sign-off on UAT moves this task to Done.</p><p><b>Plan:</b> <a href="{PLAN}#{s["code"].lower()}" target="_blank">{s["code"]}</a></p>', parent=sid, tags=tg + tgs, st=st, deadline=end)
        if "Targets (proposed)" in s["bul"]:
            task(f"{s['code']} Performance targets", f'<p>{esc(s["bul"]["Targets (proposed)"])}</p>', parent=sid, tags=tg + ["Performance"], st=st, deadline=end)
    epics = {
        "Epic · Security testing": "Cross-tenant auto suite, permission matrix, ZAP baseline, semgrep, gitleaks, dependency scan, pen-test checklist before launch.",
        "Epic · Performance": "Skeletons, WebP/AVIF, dedupe, debounce, keyset pagination, CDN, queue, N+1 guard, compression, Redis, indexes, pooling, virtualised lists, lazy images, self-hosted fonts, budgets enforced in CI.",
        "Epic · CI/CD": "PR pipeline, nightly pipeline (ZAP, k6, Lighthouse), deploy to Hostinger with migrate, health check and rollback, EAS mobile builds.",
        "Epic · Observability": "OpenTelemetry traces, web-vitals real-user monitoring, Sentry, slow-query log, alerts.",
        "Epic · UAT programme": "UAT scripts per sprint, sign-off per sprint, final UAT with real shop owners, parity check against Odoo Dhagabook.",
    }
    for n, d in epics.items():
        task(n, f"<p>{esc(d)}</p><p><b>Plan:</b> <a href=\"{PLAN}\" target=\"_blank\">Sprint plan</a></p>", parent=phase, tags=["Security" if "Security" in n else "Performance" if "Perf" in n else "Development"])
    print(created)
main()
