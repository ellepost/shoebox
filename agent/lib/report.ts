import type { ClientState } from "./store";

const csvCell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;

/** Accountant query sheet: one row per item and per decision. */
export function renderQuerySheet(s: ClientState): string {
  const rows = [["ref", "item", "type", "status", "question / requirement", "suggested treatment", "resolution", "note"]];
  for (const i of s.items) {
    const d = s.decisions.filter((x) => x.item_id === i.id).at(-1);
    rows.push([i.id, i.description, i.type, i.status, d?.question ?? i.verification_rule, d?.suggested_treatment ?? "", d ? `${d.id} ${d.status}` : "", i.note ?? ""]);
  }
  return rows.map((r) => r.map(csvCell).join(",")).join("\n") + "\n";
}

export function renderMemo(s: ClientState): string {
  const cleared = s.items.filter((i) => i.status === "cleared");
  const open = s.items.filter((i) => i.status !== "cleared");
  const lines = [
    `# File memo: ${s.name}, year ended ${s.fiscalYearEnd}`,
    "",
    `Prepared by Shoebox on ${new Date().toISOString().slice(0, 10)}. ${cleared.length} of ${s.items.length} items cleared.`,
    "",
    "## Decisions",
    ...(s.decisions.length ? s.decisions.map((d) => `- ${d.id} (${d.item_id}): ${d.question} Suggested: ${d.suggested_treatment}. ${d.status.toUpperCase()}${d.note ? `: ${d.note}` : ""}`) : ["- None."]),
    "",
    "## Cleared",
    ...(cleared.length ? cleared.map((i) => `- ${i.description}${i.note ? `: ${i.note}` : ""}`) : ["- None yet."]),
    "",
    "## Still outstanding",
    ...(open.length ? open.map((i) => `- ${i.description} (${i.status})`) : ["- Nothing outstanding."]),
    "",
  ];
  return lines.join("\n");
}

export function renderStatusPage(): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Shoebox status</title>
<style>
:root{--bg:#f7f5f0;--card:#fff;--ink:#1d1b16;--muted:#6b665c;--open:#d8d3c7;--review:#f2b84b;--clear:#3f9b6b;--line:#e7e2d8}
*{box-sizing:border-box}body{margin:0;font:15px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:var(--bg);color:var(--ink)}
main{max-width:980px;margin:0 auto;padding:28px 18px}h1{font-size:26px;margin:0}h2{font-size:15px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);margin:0 0 10px}
.sub{color:var(--muted);margin-top:4px}.grid{display:grid;grid-template-columns:1.3fr 1fr;gap:16px;margin-top:18px}@media(max-width:760px){.grid{grid-template-columns:1fr}}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px}.bar{height:12px;background:var(--open);border-radius:99px;overflow:hidden;margin:14px 0 6px;display:flex}
.bar span{display:block;height:100%;transition:width .4s}.chip{display:inline-block;font-size:12px;font-weight:600;padding:2px 9px;border-radius:99px}
.open{background:var(--open)}.needs_review{background:var(--review)}.cleared{background:var(--clear);color:#fff}.pending{background:var(--review)}.approved{background:var(--clear);color:#fff}.rejected{background:#c8553d;color:#fff}
.item{display:flex;justify-content:space-between;gap:10px;padding:8px 0;border-top:1px solid var(--line)}.item:first-of-type{border-top:0}.note{color:var(--muted);font-size:13px}
.ev{font-size:13px;padding:6px 0;border-top:1px solid var(--line)}.ev:first-of-type{border-top:0}.ev b{font-weight:600}.t{color:var(--muted);font-variant-numeric:tabular-nums}
a{color:inherit}.links{font-size:13px;margin-top:10px}
</style></head><body><main>
<h1 id="name">Shoebox</h1><div class="sub" id="sub">Loading…</div>
<div class="card" style="margin-top:16px"><div class="bar" id="bar"></div><div class="sub" id="progress"></div>
<div class="links"><a href="/eve/v1/shoebox/query-sheet.csv">Query sheet (CSV)</a> · <a href="/eve/v1/shoebox/memo.md">File memo</a></div></div>
<div class="grid"><div class="card"><h2>Documents</h2><div id="items"></div></div>
<div><div class="card"><h2>Decisions</h2><div id="decisions"></div></div>
<div class="card" style="margin-top:16px"><h2>Recent activity</h2><div id="events"></div></div></div></div>
</main><script>
const esc=s=>String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const label={open:"open",needs_review:"needs review",cleared:"cleared",pending:"pending",approved:"approved",rejected:"rejected"};
async function tick(){try{const r=await fetch("/eve/v1/shoebox/state.json",{cache:"no-store"});const s=await r.json();
document.getElementById("name").textContent=s.name;document.getElementById("sub").textContent="Fiscal year end "+s.fiscalYearEnd+" · updates every 3s";
const n=s.items.length,c=s.items.filter(i=>i.status==="cleared").length,v=s.items.filter(i=>i.status==="needs_review").length;
document.getElementById("bar").innerHTML='<span style="width:'+(c/n*100)+'%;background:var(--clear)"></span><span style="width:'+(v/n*100)+'%;background:var(--review)"></span>';
document.getElementById("progress").textContent=c+" of "+n+" cleared · "+v+" waiting on the accountant";
document.getElementById("items").innerHTML=s.items.map(i=>'<div class="item"><div>'+esc(i.description)+(i.note?'<div class="note">'+esc(i.note)+'</div>':'')+'</div><div><span class="chip '+i.status+'">'+label[i.status]+'</span></div></div>').join("");
document.getElementById("decisions").innerHTML=s.decisions.length?s.decisions.map(d=>'<div class="item"><div><b>'+d.id+'</b> '+esc(d.question)+'<div class="note">Suggested: '+esc(d.suggested_treatment)+(d.note?' · '+esc(d.note):'')+'</div></div><div><span class="chip '+d.status+'">'+label[d.status]+'</span></div></div>').join(""):'<div class="note">No decisions yet.</div>';
document.getElementById("events").innerHTML=s.events.length?s.events.slice(0,15).map(e=>'<div class="ev"><span class="t">'+new Date(e.at).toLocaleTimeString()+'</span> <b>'+esc(e.actor)+'</b> '+esc(e.action.replace(/_/g," "))+' · '+esc(e.detail)+'</div>').join(""):'<div class="note">Nothing yet.</div>';
}catch(e){document.getElementById("sub").textContent="Couldn't load status, retrying…"}}
tick();setInterval(tick,3000);
</script></body></html>`;
}
