"""Tiny markdown -> HTML for docs/sprints.md (headings, tables, bullets, bold, code, hr)."""
import html, re, sys

def inline(t):
    t = html.escape(t, quote=False)
    t = re.sub(r"`([^`]+)`", r"<code>\1</code>", t)
    t = re.sub(r"\*\*([^*]+)\*\*", r"<b>\1</b>", t)
    return t

def convert(md):
    out, lines, i = [], md.split("\n"), 0
    while i < len(lines):
        l = lines[i]
        if l.startswith("|"):
            rows = []
            while i < len(lines) and lines[i].startswith("|"):
                rows.append([c.strip() for c in lines[i].strip().strip("|").split("|")]); i += 1
            rows = [r for r in rows if not set("".join(r)) <= set("-: ")]
            h, b = rows[0], rows[1:]
            out.append("<table><thead><tr>" + "".join(f"<th>{inline(c)}</th>" for c in h) + "</tr></thead><tbody>" +
                       "".join("<tr>" + "".join(f"<td>{inline(c)}</td>" for c in r) + "</tr>" for r in b) + "</tbody></table>")
            continue
        m = re.match(r"(#{1,3}) (.*)", l)
        if m:
            n = len(m.group(1)); txt = m.group(2)
            slug = re.sub(r"[^a-z0-9]+", "-", txt.lower()).strip("-")
            out.append(f'<h{n} id="{slug}">{inline(txt)}</h{n}>')
        elif l.startswith("- "):
            items = []
            while i < len(lines) and lines[i].startswith("- "):
                items.append(inline(lines[i][2:])); i += 1
            out.append("<ul>" + "".join(f"<li>{x}</li>" for x in items) + "</ul>"); continue
        elif l.strip() == "---": out.append("<hr>")
        elif l.strip(): out.append(f"<p>{inline(l)}</p>")
        i += 1
    return "\n".join(out)

CSS = """body{font:15px/1.55 system-ui,sans-serif;max-width:1080px;margin:0 auto;padding:24px;color:#1f2430;background:#fff}
h1{font-size:26px}h2{margin-top:36px;padding-top:12px;border-top:1px solid #e3e6ee;font-size:20px}h3{font-size:16px}
table{border-collapse:collapse;width:100%;margin:12px 0;font-size:13.5px}th,td{border:1px solid #e3e6ee;padding:6px 9px;text-align:left;vertical-align:top}th{background:#f4f6fb}
code{background:#f1f3f8;padding:1px 5px;border-radius:4px;font-size:12.5px}ul{padding-left:20px}li{margin:4px 0}hr{border:0;border-top:1px solid #e3e6ee;margin:28px 0}
nav{position:sticky;top:0;background:#fff;padding:8px 0;border-bottom:1px solid #e3e6ee;font-size:13px}nav a{margin-right:10px;color:#3355cc;text-decoration:none}
@media(prefers-color-scheme:dark){body{background:#16181f;color:#e6e8ef}th{background:#20232d}th,td,h2,hr,nav{border-color:#343846}code{background:#262a36}nav{background:#16181f}nav a{color:#8fa6ff}}"""

if __name__ == "__main__":
    md = open(sys.argv[1]).read()
    body = convert(md)
    nav = "".join(f'<a href="#{m}">{m.split("-")[0].upper()}</a>' for m in re.findall(r'<h2 id="(s\d+[^"]*)"', body))
    open(sys.argv[2], "w").write(f'<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Dhagabook Native: Sprints, tests and UAT</title><style>{CSS}</style></head><body><nav>{nav}</nav>{body}</body></html>')
