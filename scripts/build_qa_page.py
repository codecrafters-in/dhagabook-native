"""Build the QA/UAT runner page from docs/qa/register.json. Usage: python3 scripts/build_qa_page.py OUT.html
Results (Pass / Fail / Blocked + note + who + when) are stored per case in the artifact's shared db at results/<caseId>."""
import json, sys
reg = json.load(open("docs/qa/register.json"))
data = json.dumps(reg["cases"], ensure_ascii=False).replace("<", "\\u003c")
PAGE = r'''<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Dhagabook Native: QA and UAT runner</title>
<style>
:root{--bg:#F4F8F5;--s:#fff;--t:#16302A;--m:#52695F;--b:#DCE8E1;--p:#0B6B52;--pt:#E6F2EC;--ok:#0B6B52;--bad:#B3364C;--blk:#9A6A00}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--t);font:14px/1.5 Inter,system-ui,sans-serif}
header{position:sticky;top:0;z-index:5;background:var(--s);border-bottom:1px solid var(--b);padding:12px 20px}
h1{font-size:18px;margin:0 0 8px}.row{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
select,input,button{font:inherit;padding:6px 10px;border:1px solid var(--b);border-radius:8px;background:var(--s);color:var(--t)}
button{cursor:pointer}button:hover{background:var(--pt)}
.sum{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}.chip{padding:3px 10px;border-radius:99px;background:var(--pt);font-size:12px;font-weight:600}
main{max-width:1000px;margin:0 auto;padding:16px 20px 80px}h2{font-size:16px;margin:24px 0 8px}
.bar{height:6px;background:var(--b);border-radius:9px;overflow:hidden;display:flex}.bar i{display:block;height:100%}
.case{background:var(--s);border:1px solid var(--b);border-radius:12px;padding:10px 12px;margin:8px 0;display:grid;grid-template-columns:96px 1fr auto;gap:10px;align-items:start}
.id{font-weight:700;font-variant-numeric:tabular-nums}.tag{font-size:11px;color:var(--m)}
.btns{display:flex;gap:6px}.btns button{padding:4px 10px;font-weight:600}
.btns button.on.pass{background:var(--ok);color:#fff;border-color:var(--ok)}.btns button.on.fail{background:var(--bad);color:#fff;border-color:var(--bad)}.btns button.on.blocked{background:var(--blk);color:#fff;border-color:var(--blk)}
.note{grid-column:2/4;display:flex;gap:6px}.note input{flex:1}.meta{font-size:12px;color:var(--m)}
.warn{background:#FCE8DB;color:#8A4B2A;padding:8px 12px;border-radius:8px;margin:12px 0;display:none}
@media(max-width:640px){.case{grid-template-columns:1fr}.note{grid-column:1}}
</style></head><body>
<header><h1>Dhagabook Native: QA and UAT runner</h1>
<div class="row"><label>Your name <input id="who" placeholder="e.g. Jaimin" size="14"></label>
<select id="sprint"></select><select id="type"><option value="">All types</option><option>Test case</option><option>UAT</option><option>Automated</option></select>
<select id="status"><option value="">Any status</option><option value="none">Not run</option><option>Pass</option><option>Fail</option><option>Blocked</option></select>
<input id="q" placeholder="Search" size="16"><button id="copy">Copy report</button></div><div class="sum" id="sum"></div></header>
<main><div class="warn" id="warn">Results cannot be saved in this view (not signed in or storage not available). You can still read the cases.</div><div id="list"></div></main>
<script>
const CASES=__DATA__;
const $=s=>document.querySelector(s);const results={};let db=null,uid=null;
const who=$("#who");try{who.value=localStorage.getItem("qa-who")||""}catch(e){}who.oninput=()=>{try{localStorage.setItem("qa-who",who.value)}catch(e){}};
const sprints=[...new Map(CASES.map(c=>[c.sprint,c.sprint+" · "+c.sprintName])).entries()];
$("#sprint").innerHTML='<option value="">All sprints</option>'+sprints.map(([k,v])=>`<option value="${k}">${v.replace(/&/g,"&amp;").replace(/</g,"&lt;")}</option>`).join("");
for(const id of["sprint","type","status","q"])$("#"+id).oninput=render;
function esc(t){const d=document.createElement("div");d.textContent=t;return d.innerHTML}
function visible(c){const r=results[c.id],st=r?r.status:"none";
 return(!$("#sprint").value||c.sprint===$("#sprint").value)&&(!$("#type").value||c.label===$("#type").value)&&(!$("#status").value||st===$("#status").value)&&(!$("#q").value||(c.id+" "+c.title).toLowerCase().includes($("#q").value.toLowerCase()))}
function render(){const cs=CASES.filter(visible);const by={};cs.forEach(c=>(by[c.sprint]=by[c.sprint]||[]).push(c));
 let html="";for(const [sp,list] of Object.entries(by)){const n=k=>list.filter(c=>(results[c.id]||{}).status===k).length;const t=list.length;
  html+=`<h2>${esc(sp+" · "+list[0].sprintName)} <span class="tag">${n("Pass")} pass, ${n("Fail")} fail, ${n("Blocked")} blocked, ${t-n("Pass")-n("Fail")-n("Blocked")} not run</span></h2><div class="bar"><i style="width:${n("Pass")/t*100}%;background:var(--ok)"></i><i style="width:${n("Fail")/t*100}%;background:var(--bad)"></i><i style="width:${n("Blocked")/t*100}%;background:var(--blk)"></i></div>`;
  for(const c of list){const r=results[c.id]||{};html+=`<div class="case" data-id="${c.id}"><div><div class="id">${c.id}</div><div class="tag">${c.label}</div></div><div>${esc(c.title)}<div class="meta">${r.status?esc(r.status+" by "+(r.by||"?")+" on "+new Date(r.at).toLocaleString()):"Not run"}</div></div><div class="btns">${["Pass","Fail","Blocked"].map(s=>`<button class="${s.toLowerCase()}${r.status===s?" on":""}" data-s="${s}">${s}</button>`).join("")}</div><div class="note"><input placeholder="Note (what you saw, bug link)" value="${esc(r.note||"").replace(/"/g,"&quot;")}"><button data-save>Save note</button></div></div>`}}
 $("#list").innerHTML=html||"<p>No cases match.</p>";
 const all=CASES,p=all.filter(c=>(results[c.id]||{}).status==="Pass").length,f=all.filter(c=>(results[c.id]||{}).status==="Fail").length;
 $("#sum").innerHTML=`<span class="chip">${all.length} cases</span><span class="chip">${p} pass</span><span class="chip">${f} fail</span><span class="chip">${all.length-p-f} open</span>`}
async function save(id,patch){const r={...(results[id]||{}),...patch,by:who.value||"anonymous",at:new Date().toISOString()};
 if(!r.status)r.status="Blocked";results[id]=r;render();
 if(db)try{await db.doc("results/"+id).set(r)}catch(e){$("#warn").style.display="block"}else $("#warn").style.display="block"}
$("#list").onclick=e=>{const row=e.target.closest(".case");if(!row)return;const id=row.dataset.id;
 if(e.target.dataset.s)save(id,{status:e.target.dataset.s,note:row.querySelector("input").value});
 else if("save"in e.target.dataset){if(!(results[id]||{}).status){alert("Pick Pass, Fail or Blocked first.");return}save(id,{note:row.querySelector("input").value})}};
$("#copy").onclick=async()=>{const lines=CASES.map(c=>{const r=results[c.id]||{};return`${c.id}\t${r.status||"Not run"}\t${r.by||""}\t${(r.note||"").replace(/\s+/g," ")}`});
 try{await navigator.clipboard.writeText("ID\tStatus\tBy\tNote\n"+lines.join("\n"));$("#copy").textContent="Copied"}catch(e){prompt("Copy:",lines.join("\n"))}setTimeout(()=>$("#copy").textContent="Copy report",1500)};
render();
(async()=>{try{const c=window.claude&&await window.claude.use("db");if(!c)throw 0;db=c;
 const load=s=>{s.docs.forEach(d=>{if(d.exists)results[d.id]=d.data()});render()};
 const t=setTimeout(()=>{$("#warn").style.display="block"},10000);
 db.collection("results").onSnapshot(s=>{clearTimeout(t);load(s)},()=>{clearTimeout(t);$("#warn").style.display="block"})}catch(e){$("#warn").style.display="block"}})();
</script></body></html>'''
open(sys.argv[1], "w").write(PAGE.replace("__DATA__", data))
print("wrote", sys.argv[1])
