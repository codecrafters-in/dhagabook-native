"""Build docs/qa/register.json (every test case, UAT scenario and automated test) from docs/sprints.md.
Run: python3 scripts/build_register.py   (CI fails if the committed file is stale)"""
import json, re, sys

md = open("docs/sprints.md").read()
LABEL = {"TC": "Test case", "UAT": "UAT", "AT": "Automated"}
KEY = {"TC": "TC", "UAT": "UAT", "Automated": "AT"}
cases = []
for sec in re.split(r"\n(?=## )", md):
    m = re.match(r"## (S\d+) · (.*)", sec)
    if not m: continue
    code, name = m.group(1), m.group(2).strip()
    for line in sec.split("\n"):
        b = re.match(r"- \*\*(TC|UAT|Automated):\*\*\s*(.*)", line)
        if not b: continue
        body = b.group(2)
        for cm in re.finditer(r"(S\d+-(?:TC|UAT|AT)-\d+)\s+(.*?)(?=\s+S\d+-(?:TC|UAT|AT)-\d+\s|$)", body):
            cid, title = cm.group(1), cm.group(2).strip().rstrip(".")
            typ = cid.split("-")[1]
            cases.append({"id": cid, "sprint": code, "sprintName": name, "type": typ, "label": LABEL[typ], "title": re.sub(r"`", "", title)})
ids = [c["id"] for c in cases]
dups = {i for i in ids if ids.count(i) > 1}
if dups: sys.exit(f"duplicate case ids: {sorted(dups)}")
json.dump({"cases": cases}, open("docs/qa/register.json", "w"), indent=1, ensure_ascii=False)
open("docs/qa/register.json", "a").write("\n")
from collections import Counter
print(len(cases), "cases", dict(Counter(c["type"] for c in cases)))
